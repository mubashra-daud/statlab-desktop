#!/usr/bin/env Rscript
# ==============================================================================
# StatLab R Statistical Engine
# 100% Native R Precision Statistical Analysis & Visual Diagnostics Backend
# ==============================================================================

args <- commandArgs(trailingOnly = TRUE)
if (length(args) < 2) {
  stop("Usage: Rscript statlab_engine.R <request.json> <response.json>")
}

req_path <- args[1]
res_path <- args[2]

# Locate sibling json_codec.R
script_arg <- grep("^--file=", commandArgs(trailingOnly = FALSE), value = TRUE)
script_dir <- if (length(script_arg) > 0) {
  dirname(normalizePath(sub("^--file=", "", script_arg[1])))
} else {
  getwd()
}
source(file.path(script_dir, "json_codec.R"))

r_version_str <- paste0(R.version$major, ".", R.version$minor)
collected_warnings <- character(0)

# Safe single-line R string literal for generated scripts (avoids 60-char deparse wrap)
qstr <- function(s) {
  paste(deparse(as.character(s), width.cutoff = 500L), collapse = "")
}

# Fast dataset reader with UTF-8 BOM stripping & CSV/TSV auto-detection
load_dataset <- function(file_path) {
  if (requireNamespace("data.table", quietly = TRUE)) {
    dt <- data.table::fread(
      file_path,
      data.table = FALSE,
      check.names = FALSE,
      encoding = "UTF-8",
      na.strings = c("", "NA", "NaN", "null", "NULL")
    )
    if (ncol(dt) > 0L) {
      names(dt)[1] <- sub("^\ufeff", "", names(dt)[1])
    }
    return(dt)
  }

  # Detect UTF-8 BOM and delimiter from first line
  con <- file(file_path, open = "rb")
  raw_head <- readBin(con, what = "raw", n = 3L)
  close(con)
  has_bom <- length(raw_head) == 3L && identical(raw_head, as.raw(c(0xef, 0xbb, 0xbf)))
  enc <- if (has_bom) "UTF-8-BOM" else "UTF-8"

  first_line <- readLines(file_path, n = 1L, warn = FALSE, encoding = "UTF-8")
  sep_char <- if (length(first_line) == 1L &&
                  lengths(regmatches(first_line, gregexpr("\t", first_line, fixed = TRUE))) >
                  lengths(regmatches(first_line, gregexpr(",", first_line, fixed = TRUE)))) {
    "\t"
  } else {
    ","
  }

  df <- utils::read.delim(
    file_path,
    sep = sep_char,
    header = TRUE,
    check.names = FALSE,
    stringsAsFactors = FALSE,
    fileEncoding = enc,
    na.strings = c("", "NA", "NaN", "null", "NULL")
  )
  if (ncol(df) > 0L) {
    names(df)[1] <- sub("^\ufeff", "", names(df)[1])
  }
  df
}

# Helper: safe numeric extraction
get_numeric_col <- function(df, col_name) {
  if (!(col_name %in% names(df))) stop(sprintf("Column '%s' not found in dataset.", col_name))
  suppressWarnings(as.numeric(df[[col_name]]))
}

# Helper: backtick-quote column name for R formulas
bt <- function(col_name) {
  if (grepl("`", col_name, fixed = TRUE)) {
    stop(sprintf("Column name '%s' contains backtick characters unsupported in R formulas.", col_name))
  }
  paste0("`", col_name, "`")
}

# Helper: sample indices deterministically if vector exceeds max_n
sample_indices <- function(n, max_n = 12000L) {
  if (n <= max_n) return(seq_len(n))
  as.integer(round(seq(1, n, length.out = max_n)))
}

# Helper: Anderson-Darling normality test (Stephens 1986; valid with estimated mu, sigma)
anderson_darling_norm <- function(x) {
  x <- sort(x[is.finite(x)])
  n <- length(x)
  if (n < 8L) return(list(statistic = NA_real_, pValue = NA_real_, note = "Requires n >= 8"))
  s <- stats::sd(x)
  if (!is.finite(s) || s == 0) return(list(statistic = NA_real_, pValue = NA_real_, note = "Zero variance"))

  z <- (x - mean(x)) / s
  logp1 <- stats::pnorm(z, log.p = TRUE)
  logp2 <- stats::pnorm(-rev(z), log.p = TRUE)
  # Guard against -Inf in extreme tails (> 38 SD)
  logp1[!is.finite(logp1)] <- -745
  logp2[!is.finite(logp2)] <- -745
  h <- (2 * seq_len(n) - 1) * (logp1 + logp2)
  a2 <- -n - mean(h)
  aa <- a2 * (1 + 0.75 / n + 2.25 / (n^2))

  pval <- if (aa < 0.2) {
    1 - exp(-13.436 + 101.14 * aa - 223.73 * aa^2)
  } else if (aa < 0.34) {
    1 - exp(-8.318 + 42.796 * aa - 59.938 * aa^2)
  } else if (aa < 0.6) {
    exp(0.9177 - 4.279 * aa - 1.38 * aa^2)
  } else if (aa < 10) {
    exp(1.2937 - 5.709 * aa + 0.0186 * aa^2)
  } else {
    3.7e-24
  }
  pval <- min(1, max(0, pval))
  list(statistic = a2, adjustedStatistic = aa, pValue = pval, note = "Stephens (1986) composite normality test")
}

# Helper: 5-number boxplot stats + outliers (sampled)
boxplot_summary <- function(x) {
  x <- x[is.finite(x)]
  if (length(x) == 0L) {
    return(list(n = 0L, stats = statlab_as_array(rep(NA_real_, 5)), mean = NA_real_, sd = NA_real_, outliers = statlab_as_array(numeric(0))))
  }
  bp <- grDevices::boxplot.stats(x)
  out_pts <- bp$out
  if (length(out_pts) > 400L) {
    out_pts <- out_pts[sample_indices(length(out_pts), 400L)]
  }
  list(
    n = length(x),
    stats = statlab_as_array(as.numeric(bp$stats)),
    mean = mean(x),
    sd = if (length(x) > 1L) stats::sd(x) else NA_real_,
    se = if (length(x) > 1L) stats::sd(x) / sqrt(length(x)) else NA_real_,
    iqr = stats::IQR(x),
    outliers = statlab_as_array(as.numeric(out_pts))
  )
}

# Helper: kernel density curve points
density_curve <- function(x, n_pts = 128L) {
  x <- x[is.finite(x)]
  if (length(x) < 3L || stats::sd(x) == 0) {
    return(list(x = statlab_as_array(numeric(0)), y = statlab_as_array(numeric(0))))
  }
  d <- stats::density(x, n = n_pts)
  list(x = statlab_as_array(as.numeric(d$x)), y = statlab_as_array(as.numeric(d$y)))
}

# Helper: skewness (adjusted Fisher-Pearson G1) & excess kurtosis (G2)
calc_moments <- function(x) {
  n <- length(x)
  if (n < 4L || stats::sd(x) == 0) return(list(skewness = NA_real_, kurtosis = NA_real_))
  m <- mean(x)
  s <- stats::sd(x)
  z <- (x - m) / s
  g1 <- (n / ((n - 1) * (n - 2))) * sum(z^3)
  g2 <- ((n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3))) * sum(z^4) - (3 * (n - 1)^2) / ((n - 2) * (n - 3))
  list(skewness = g1, kurtosis = g2)
}

# ==============================================================================
# 1. DESCRIPTIVE STATISTICS & DISTRIBUTION PROFILING
# ==============================================================================
run_descriptive <- function(df, params) {
  col <- as.character(params$column)
  bins <- if (!is.null(params$bins)) max(5L, min(200L, as.integer(params$bins))) else 30L
  x_raw <- get_numeric_col(df, col)
  n_total <- length(x_raw)
  x <- x_raw[is.finite(x_raw)]
  n <- length(x)
  if (n < 2L) stop(sprintf("Column '%s' has fewer than 2 valid numeric observations.", col))

  m <- mean(x)
  s <- stats::sd(x)
  se <- s / sqrt(n)
  t_crit <- stats::qt(0.975, df = n - 1)
  qs <- stats::quantile(x, probs = c(0, 0.05, 0.25, 0.5, 0.75, 0.95, 1.0), names = FALSE)
  mom <- calc_moments(x)

  h <- graphics::hist(x, breaks = bins, plot = FALSE)
  dens <- density_curve(x, 128L)

  shapiro_res <- NULL
  if (n >= 3L && n <= 5000L && s > 0) {
    sw <- stats::shapiro.test(x)
    shapiro_res <- list(statistic = unname(sw$statistic), pValue = sw$p.value, note = NULL)
  } else if (n > 5000L && s > 0) {
    set.seed(42)
    sw <- stats::shapiro.test(sample(x, 5000L))
    shapiro_res <- list(statistic = unname(sw$statistic), pValue = sw$p.value, note = "Computed on deterministic 5,000-row subsample (Shapiro-Wilk limit)")
  }

  r_script <- paste(
    sprintf("# Descriptive Statistics & Distribution Analysis for '%s'", col),
    sprintf("x <- na.omit(as.numeric(df[[%s]]))", qstr(col)),
    "summary(x)",
    "c(n = length(x), mean = mean(x), sd = sd(x), var = var(x), median = median(x), IQR = IQR(x), mad = mad(x))",
    "quantile(x, probs = c(0, 0.05, 0.25, 0.5, 0.75, 0.95, 1.0))",
    sprintf("hist(x, breaks = %d, probability = TRUE); lines(density(x), col = 'steelblue', lwd = 2)", bins),
    if (n <= 5000L) "shapiro.test(x)" else "set.seed(42); shapiro.test(sample(x, 5000))",
    sep = "\n"
  )

  list(
    rScript = r_script,
    data = list(
      column = col,
      n = n,
      missing = n_total - n,
      mean = m,
      sd = s,
      variance = stats::var(x),
      se = se,
      ci95Lower = m - t_crit * se,
      ci95Upper = m + t_crit * se,
      median = stats::median(x),
      iqr = stats::IQR(x),
      mad = stats::mad(x),
      min = qs[1],
      p05 = qs[2],
      q1 = qs[3],
      q3 = qs[5],
      p95 = qs[6],
      max = qs[7],
      skewness = mom$skewness,
      kurtosis = mom$kurtosis,
      shapiro = shapiro_res,
      histogram = list(
        breaks = statlab_as_array(as.numeric(h$breaks)),
        mids = statlab_as_array(as.numeric(h$mids)),
        counts = statlab_as_array(as.numeric(h$counts)),
        density = statlab_as_array(as.numeric(h$density))
      ),
      kde = dens,
      boxplot = boxplot_summary(x)
    )
  )
}

# ==============================================================================
# 2. TWO-SAMPLE T-TEST (WELCH / STUDENT)
# ==============================================================================
run_ttest <- function(df, params) {
  y_col <- as.character(params$numericCol)
  g_col <- as.character(params$groupCol)
  group_a <- as.character(params$groupA)
  group_b <- as.character(params$groupB)
  var_equal <- isTRUE(params$varEqual)
  alternative <- if (!is.null(params$alternative)) as.character(params$alternative) else "two.sided"
  alpha <- if (!is.null(params$alpha)) as.numeric(params$alpha) else 0.05

  if (!(g_col %in% names(df))) stop(sprintf("Grouping column '%s' not found in dataset.", g_col))
  if (group_a == group_b) stop("Group A and Group B must be distinct levels.")

  y <- get_numeric_col(df, y_col)
  g <- as.character(df[[g_col]])
  # Guard !is.na(g) so NA group labels never pollute xa/xb via R NA-indexing
  xa <- y[!is.na(g) & g == group_a & is.finite(y)]
  xb <- y[!is.na(g) & g == group_b & is.finite(y)]
  if (length(xa) < 2L || length(xb) < 2L) {
    stop("Each selected group must contain at least 2 valid numeric observations.")
  }

  tt <- stats::t.test(xa, xb, var.equal = var_equal, alternative = alternative, conf.level = 1 - alpha)
  n1 <- length(xa); n2 <- length(xb)
  s_pooled <- sqrt(((n1 - 1) * stats::var(xa) + (n2 - 1) * stats::var(xb)) / (n1 + n2 - 2))
  cohens_d <- if (is.finite(s_pooled) && s_pooled > 0) (mean(xa) - mean(xb)) / s_pooled else NA_real_
  hedges_g <- if (!is.na(cohens_d)) cohens_d * (1 - 3 / (4 * (n1 + n2) - 9)) else NA_real_

  r_script <- paste(
    sprintf("# %s Two-Sample t-test", if (var_equal) "Student's" else "Welch's"),
    sprintf("g <- as.character(df[[%s]]); y <- as.numeric(df[[%s]])", qstr(g_col), qstr(y_col)),
    sprintf("x_a <- y[!is.na(g) & g == %s & is.finite(y)]", qstr(group_a)),
    sprintf("x_b <- y[!is.na(g) & g == %s & is.finite(y)]", qstr(group_b)),
    sprintf("t.test(x_a, x_b, var.equal = %s, alternative = %s, conf.level = %.4f)",
            if (var_equal) "TRUE" else "FALSE", qstr(alternative), 1 - alpha),
    sep = "\n"
  )

  list(
    rScript = r_script,
    data = list(
      method = tt$method,
      numericCol = y_col,
      groupCol = g_col,
      groupA = group_a,
      groupB = group_b,
      statistic = unname(tt$statistic),
      df = unname(tt$parameter),
      pValue = tt$p.value,
      confInt = statlab_as_array(as.numeric(tt$conf.int)),
      confLevel = 1 - alpha,
      meanDiff = mean(xa) - mean(xb),
      cohensD = cohens_d,
      hedgesG = hedges_g,
      alternative = alternative,
      groups = statlab_as_array(list(
        list(name = group_a, boxplot = boxplot_summary(xa), kde = density_curve(xa, 100L)),
        list(name = group_b, boxplot = boxplot_summary(xb), kde = density_curve(xb, 100L))
      ))
    )
  )
}

# ==============================================================================
# 3. WILCOXON / MANN-WHITNEY U TEST
# ==============================================================================
run_wilcoxon <- function(df, params) {
  y_col <- as.character(params$numericCol)
  g_col <- as.character(params$groupCol)
  group_a <- as.character(params$groupA)
  group_b <- as.character(params$groupB)
  alternative <- if (!is.null(params$alternative)) as.character(params$alternative) else "two.sided"
  alpha <- if (!is.null(params$alpha)) as.numeric(params$alpha) else 0.05

  if (!(g_col %in% names(df))) stop(sprintf("Grouping column '%s' not found in dataset.", g_col))
  if (group_a == group_b) stop("Group A and Group B must be distinct levels.")

  y <- get_numeric_col(df, y_col)
  g <- as.character(df[[g_col]])
  xa <- y[!is.na(g) & g == group_a & is.finite(y)]
  xb <- y[!is.na(g) & g == group_b & is.finite(y)]
  if (length(xa) < 2L || length(xb) < 2L) {
    stop("Each selected group must contain at least 2 valid numeric observations.")
  }

  wt <- stats::wilcox.test(xa, xb, alternative = alternative, conf.int = TRUE, conf.level = 1 - alpha)
  w_stat <- unname(wt$statistic)
  n1 <- as.numeric(length(xa)); n2 <- as.numeric(length(xb))
  rank_biserial <- (2 * w_stat) / (n1 * n2) - 1

  r_script <- paste(
    "# Wilcoxon Rank-Sum (Mann-Whitney U) Test",
    sprintf("g <- as.character(df[[%s]]); y <- as.numeric(df[[%s]])", qstr(g_col), qstr(y_col)),
    sprintf("x_a <- y[!is.na(g) & g == %s & is.finite(y)]", qstr(group_a)),
    sprintf("x_b <- y[!is.na(g) & g == %s & is.finite(y)]", qstr(group_b)),
    sprintf("wilcox.test(x_a, x_b, alternative = %s, conf.int = TRUE, conf.level = %.4f)", qstr(alternative), 1 - alpha),
    sep = "\n"
  )

  list(
    rScript = r_script,
    data = list(
      method = wt$method,
      numericCol = y_col,
      groupCol = g_col,
      groupA = group_a,
      groupB = group_b,
      statistic = w_stat,
      pValue = wt$p.value,
      locationShift = if (!is.null(wt$estimate)) unname(wt$estimate) else NA_real_,
      confInt = if (!is.null(wt$conf.int)) statlab_as_array(as.numeric(wt$conf.int)) else statlab_as_array(c(NA_real_, NA_real_)),
      confLevel = 1 - alpha,
      rankBiserial = rank_biserial,
      medianDiff = stats::median(xa) - stats::median(xb),
      groups = statlab_as_array(list(
        list(name = group_a, boxplot = boxplot_summary(xa), kde = density_curve(xa, 100L)),
        list(name = group_b, boxplot = boxplot_summary(xb), kde = density_curve(xb, 100L))
      ))
    )
  )
}

# ==============================================================================
# 4. ONE-WAY ANOVA + TUKEY HSD POST-HOC
# ==============================================================================
run_anova <- function(df, params) {
  y_col <- as.character(params$numericCol)
  g_col <- as.character(params$groupCol)
  alpha <- if (!is.null(params$alpha)) as.numeric(params$alpha) else 0.05

  if (!(g_col %in% names(df))) stop(sprintf("Grouping column '%s' not found in dataset.", g_col))
  y <- get_numeric_col(df, y_col)
  g <- as.factor(df[[g_col]])
  keep <- is.finite(y) & !is.na(g) & nzchar(as.character(g))
  sub_df <- data.frame(y = y[keep], g = droplevels(g[keep]))
  lvls <- levels(sub_df$g)
  if (length(lvls) < 2L) stop("Grouping column must have at least 2 distinct non-empty levels.")

  fit <- stats::aov(y ~ g, data = sub_df)
  sm <- summary(fit)[[1]]
  ss_between <- sm$`Sum Sq`[1]
  ss_within <- sm$`Sum Sq`[2]
  ss_total <- ss_between + ss_within
  df_between <- sm$Df[1]
  df_within <- sm$Df[2]
  ms_between <- sm$`Mean Sq`[1]
  ms_within <- sm$`Mean Sq`[2]
  f_val <- sm$`F value`[1]
  p_val <- sm$`Pr(>F)`[1]

  eta_sq <- if (ss_total > 0) ss_between / ss_total else NA_real_
  omega_sq <- if ((ss_total + ms_within) > 0) max(0, (ss_between - df_between * ms_within) / (ss_total + ms_within)) else NA_real_

  bartlett <- tryCatch({
    bt_res <- stats::bartlett.test(y ~ g, data = sub_df)
    list(statistic = unname(bt_res$statistic), df = unname(bt_res$parameter), pValue = bt_res$p.value)
  }, error = function(e) NULL)

  tukey <- stats::TukeyHSD(fit, conf.level = 1 - alpha)$g
  tukey_rows <- lapply(seq_len(nrow(tukey)), function(i) {
    list(
      comparison = rownames(tukey)[i],
      diff = unname(tukey[i, "diff"]),
      lwr = unname(tukey[i, "lwr"]),
      upr = unname(tukey[i, "upr"]),
      pAdj = unname(tukey[i, "p adj"])
    )
  })

  group_stats <- lapply(lvls, function(lv) {
    vals <- sub_df$y[sub_df$g == lv]
    bp <- boxplot_summary(vals)
    t_crit <- if (length(vals) > 1L) stats::qt(1 - alpha / 2, df = length(vals) - 1) else NA_real_
    list(
      name = lv,
      n = bp$n,
      mean = bp$mean,
      sd = bp$sd,
      se = bp$se,
      ciLower = if (!is.na(t_crit)) bp$mean - t_crit * bp$se else NA_real_,
      ciUpper = if (!is.na(t_crit)) bp$mean + t_crit * bp$se else NA_real_,
      boxplot = bp
    )
  })

  r_script <- paste(
    "# One-Way ANOVA & Tukey HSD Post-Hoc Test",
    sprintf("sub_df <- na.omit(data.frame(y = as.numeric(df[[%s]]), g = as.factor(df[[%s]])))", qstr(y_col), qstr(g_col)),
    "fit <- aov(y ~ g, data = sub_df)",
    "summary(fit)",
    sprintf("TukeyHSD(fit, conf.level = %.4f)", 1 - alpha),
    "bartlett.test(y ~ g, data = sub_df)",
    sep = "\n"
  )

  list(
    rScript = r_script,
    data = list(
      numericCol = y_col,
      groupCol = g_col,
      fStatistic = f_val,
      pValue = p_val,
      etaSquared = eta_sq,
      omegaSquared = omega_sq,
      bartlett = bartlett,
      anovaTable = statlab_as_array(list(
        list(source = g_col, df = df_between, sumSq = ss_between, meanSq = ms_between, fValue = f_val, pValue = p_val),
        list(source = "Residuals", df = df_within, sumSq = ss_within, meanSq = ms_within, fValue = NULL, pValue = NULL)
      )),
      tukey = statlab_as_array(tukey_rows),
      groups = statlab_as_array(group_stats)
    )
  )
}

# ==============================================================================
# 5. CHI-SQUARE TEST OF INDEPENDENCE
# ==============================================================================
run_chisq <- function(df, params) {
  row_col <- as.character(params$rowCol)
  col_col <- as.character(params$colCol)
  correct <- if (!is.null(params$correct)) isTRUE(params$correct) else TRUE

  if (!(row_col %in% names(df))) stop(sprintf("Column '%s' not found in dataset.", row_col))
  if (!(col_col %in% names(df))) stop(sprintf("Column '%s' not found in dataset.", col_col))

  r_vals <- as.character(df[[row_col]])
  c_vals <- as.character(df[[col_col]])
  keep <- !is.na(r_vals) & !is.na(c_vals) & nzchar(r_vals) & nzchar(c_vals)
  tbl <- table(r_vals[keep], c_vals[keep])
  if (nrow(tbl) < 2L || ncol(tbl) < 2L) {
    stop("Both categorical variables must have at least 2 distinct categories.")
  }

  cs <- stats::chisq.test(tbl, correct = correct)
  n_tot <- sum(tbl)
  k_min <- min(nrow(tbl), ncol(tbl))
  cramers_v <- sqrt(unname(cs$statistic) / (n_tot * (k_min - 1)))

  r_script <- paste(
    "# Pearson's Chi-Square Test of Independence",
    sprintf("tbl <- table(df[[%s]], df[[%s]])", qstr(row_col), qstr(col_col)),
    sprintf("res <- chisq.test(tbl, correct = %s)", if (correct) "TRUE" else "FALSE"),
    "res",
    "res$expected",
    "res$stdres",
    sep = "\n"
  )

  list(
    rScript = r_script,
    data = list(
      method = cs$method,
      rowCol = row_col,
      colCol = col_col,
      statistic = unname(cs$statistic),
      df = unname(cs$parameter),
      pValue = cs$p.value,
      cramersV = cramers_v,
      n = n_tot,
      rowLabels = statlab_as_array(rownames(tbl)),
      colLabels = statlab_as_array(colnames(tbl)),
      observed = unname(as.matrix(tbl)),
      expected = unname(as.matrix(cs$expected)),
      stdResiduals = unname(as.matrix(cs$stdres))
    )
  )
}

# ==============================================================================
# 6. NORMALITY & Q-Q DIAGNOSTIC SUITE (Shapiro-Wilk + Anderson-Darling)
# ==============================================================================
run_normality <- function(df, params) {
  col <- as.character(params$column)
  x <- get_numeric_col(df, col)
  x <- x[is.finite(x)]
  n <- length(x)
  if (n < 5L) stop("At least 5 valid numeric observations are required.")

  m <- mean(x)
  s <- stats::sd(x)
  if (s == 0) stop("Column has zero variance.")

  # Shapiro-Wilk
  if (n <= 5000L) {
    sw <- stats::shapiro.test(x)
    sw_note <- NULL
  } else {
    set.seed(42)
    sw <- stats::shapiro.test(sample(x, 5000L))
    sw_note <- "Evaluated on deterministic 5,000-row sample (R shapiro.test ceiling)"
  }

  # Anderson-Darling composite normality test (Stephens 1986, valid with estimated mu, sigma)
  ad <- anderson_darling_norm(x)

  # Q-Q coordinates with 95% normal confidence envelope
  qq <- stats::qqnorm(x, plot.it = FALSE)
  ord <- order(qq$x)
  theo <- qq$x[ord]
  samp <- qq$y[ord]
  probs <- stats::ppoints(n)
  q_samp <- stats::quantile(x, c(0.25, 0.75), names = FALSE)
  q_theo <- stats::qnorm(c(0.25, 0.75))
  slope <- diff(q_samp) / diff(q_theo)
  intercept <- q_samp[1] - slope * q_theo[1]
  se_qq <- (slope / stats::dnorm(theo)) * sqrt(probs * (1 - probs) / n)
  z95 <- stats::qnorm(0.975)
  line_y <- intercept + slope * theo
  upper_y <- line_y + z95 * se_qq
  lower_y <- line_y - z95 * se_qq

  idx <- sample_indices(n, 4000L)
  h <- graphics::hist(x, breaks = 35, plot = FALSE)
  dens <- density_curve(x, 128L)
  norm_y <- stats::dnorm(dens$x, mean = m, sd = s)
  mom <- calc_moments(x)

  r_script <- paste(
    sprintf("# Normality & Q-Q Diagnostics for '%s'", col),
    sprintf("x <- na.omit(as.numeric(df[[%s]]))", qstr(col)),
    if (n <= 5000L) "shapiro.test(x)" else "set.seed(42); shapiro.test(sample(x, 5000))",
    "# Anderson-Darling composite normality statistic (Stephens 1986)",
    "z <- (sort(x) - mean(x)) / sd(x)",
    "n <- length(z); A2 <- -n - mean((2 * seq_len(n) - 1) * (pnorm(z, log.p = TRUE) + pnorm(-rev(z), log.p = TRUE)))",
    "qqnorm(x); qqline(x, col = 'tomato', lwd = 2)",
    sep = "\n"
  )

  list(
    rScript = r_script,
    data = list(
      column = col,
      n = n,
      mean = m,
      sd = s,
      skewness = mom$skewness,
      kurtosis = mom$kurtosis,
      shapiro = list(statistic = unname(sw$statistic), pValue = sw$p.value, note = sw_note),
      andersonDarling = ad,
      qq = list(
        theoretical = statlab_as_array(as.numeric(theo[idx])),
        sample = statlab_as_array(as.numeric(samp[idx])),
        line = statlab_as_array(as.numeric(line_y[idx])),
        lower95 = statlab_as_array(as.numeric(lower_y[idx])),
        upper95 = statlab_as_array(as.numeric(upper_y[idx]))
      ),
      histogram = list(
        mids = statlab_as_array(as.numeric(h$mids)),
        density = statlab_as_array(as.numeric(h$density))
      ),
      kde = dens,
      normalCurve = list(x = dens$x, y = statlab_as_array(as.numeric(norm_y)))
    )
  )
}

# ==============================================================================
# 7. CORRELATION MATRIX (PEARSON / SPEARMAN / KENDALL) + EXACT P-VALUES
# ==============================================================================
run_correlation <- function(df, params) {
  cols <- unlist(params$columns)
  method <- if (!is.null(params$method)) as.character(params$method) else "pearson"
  if (!(method %in% c("pearson", "spearman", "kendall"))) {
    stop(sprintf("Invalid correlation method '%s'.", method))
  }
  if (length(cols) < 2L) stop("Select at least 2 numeric columns for correlation analysis.")

  mat <- do.call(cbind, lapply(cols, function(c) get_numeric_col(df, c)))
  colnames(mat) <- cols
  k <- ncol(mat)

  cor_mat <- stats::cor(mat, use = "pairwise.complete.obs", method = method)
  p_mat <- matrix(0, nrow = k, ncol = k)
  n_mat <- matrix(0L, nrow = k, ncol = k)

  for (i in seq_len(k)) {
    for (j in seq_len(k)) {
      ok <- is.finite(mat[, i]) & is.finite(mat[, j])
      n_mat[i, j] <- sum(ok)
      if (i == j) {
        p_mat[i, j] <- 0
      } else if (i < j && sum(ok) >= 3L) {
        ct <- tryCatch(stats::cor.test(mat[ok, i], mat[ok, j], method = method), error = function(e) NULL)
        pv <- if (!is.null(ct)) ct$p.value else NA_real_
        p_mat[i, j] <- pv
        p_mat[j, i] <- pv
      } else if (i < j) {
        p_mat[i, j] <- NA_real_
        p_mat[j, i] <- NA_real_
      }
    }
  }

  r_script <- paste(
    sprintf("# %s Correlation Matrix with Exact Pairwise p-values", tools::toTitleCase(method)),
    sprintf("cols <- c(%s)", paste(vapply(cols, qstr, character(1)), collapse = ", ")),
    "mat <- as.matrix(df[, cols, drop = FALSE])",
    sprintf("cor(mat, use = 'pairwise.complete.obs', method = %s)", qstr(method)),
    sep = "\n"
  )

  list(
    rScript = r_script,
    data = list(
      method = method,
      columns = statlab_as_array(as.character(cols)),
      matrix = unname(cor_mat),
      pValues = unname(p_mat),
      sampleSizes = unname(n_mat)
    )
  )
}

# ==============================================================================
# 8. MULTIPLE LINEAR REGRESSION (OLS) + 4-PANEL VISUAL DIAGNOSTICS
# ==============================================================================
run_lm <- function(df, params) {
  y_col <- as.character(params$responseCol)
  x_cols <- unlist(params$predictorCols)
  alpha <- if (!is.null(params$alpha)) as.numeric(params$alpha) else 0.05
  if (length(x_cols) < 1L) stop("Select at least 1 predictor column.")

  needed <- unique(c(y_col, x_cols))
  missing_cols <- setdiff(needed, names(df))
  if (length(missing_cols) > 0L) {
    stop(sprintf("Columns not found in dataset: %s", paste(missing_cols, collapse = ", ")))
  }

  sub_df <- df[, needed, drop = FALSE]
  sub_df[[y_col]] <- get_numeric_col(sub_df, y_col)
  for (xc in x_cols) {
    if (is.character(sub_df[[xc]])) sub_df[[xc]] <- as.factor(sub_df[[xc]])
  }
  sub_df <- stats::na.omit(sub_df)
  for (xc in x_cols) {
    if (is.factor(sub_df[[xc]])) {
      sub_df[[xc]] <- droplevels(sub_df[[xc]])
      if (nlevels(sub_df[[xc]]) < 2L) {
        stop(sprintf("Categorical predictor '%s' has fewer than 2 levels after removing missing rows.", xc))
      }
    }
  }
  n_obs <- nrow(sub_df)
  if (n_obs < length(x_cols) + 3L) stop("Not enough complete observations to fit linear model.")

  rhs <- paste(vapply(x_cols, bt, character(1)), collapse = " + ")
  fml_str <- paste0(bt(y_col), " ~ ", rhs)
  fit <- stats::lm(stats::as.formula(fml_str), data = sub_df)
  sm <- summary(fit)
  ci <- stats::confint(fit, level = 1 - alpha)
  coef_mat <- sm$coefficients

  # Compute exact VIF for numeric predictors when >= 2 numeric predictors exist
  num_preds <- x_cols[vapply(x_cols, function(c) is.numeric(sub_df[[c]]), logical(1))]
  vif_map <- list()
  if (length(num_preds) >= 2L) {
    for (p in num_preds) {
      others <- setdiff(num_preds, p)
      f_vif <- stats::as.formula(paste0(bt(p), " ~ ", paste(vapply(others, bt, character(1)), collapse = " + ")))
      r2_j <- summary(stats::lm(f_vif, data = sub_df))$r.squared
      vif_map[[p]] <- if (is.finite(r2_j) && r2_j < 0.999999) 1 / (1 - r2_j) else Inf
    }
  }

  term_names <- rownames(coef_mat)
  coef_rows <- lapply(seq_len(nrow(coef_mat)), function(i) {
    tn <- term_names[i]
    clean_tn <- gsub("^`|`$", "", tn)
    ci_row <- if (tn %in% rownames(ci)) ci[tn, ] else c(NA_real_, NA_real_)
    list(
      term = clean_tn,
      estimate = unname(coef_mat[i, "Estimate"]),
      stdError = unname(coef_mat[i, "Std. Error"]),
      tValue = unname(coef_mat[i, "t value"]),
      pValue = unname(coef_mat[i, "Pr(>|t|)"]),
      ciLower = unname(ci_row[1]),
      ciUpper = unname(ci_row[2]),
      vif = if (!is.null(vif_map[[clean_tn]])) vif_map[[clean_tn]] else NULL
    )
  })

  f_stat <- if (!is.null(sm$fstatistic)) unname(sm$fstatistic["value"]) else NA_real_
  f_df1 <- if (!is.null(sm$fstatistic)) unname(sm$fstatistic["numdf"]) else NA_real_
  f_df2 <- if (!is.null(sm$fstatistic)) unname(sm$fstatistic["dendf"]) else NA_real_
  f_pval <- if (!is.na(f_stat)) stats::pf(f_stat, f_df1, f_df2, lower.tail = FALSE) else NA_real_

  fitted_vals <- as.numeric(stats::fitted(fit))
  resid_vals <- as.numeric(stats::residuals(fit))
  std_resid <- as.numeric(stats::rstandard(fit))
  cooks_d <- as.numeric(stats::cooks.distance(fit))
  actual_vals <- as.numeric(sub_df[[y_col]])

  idx <- sample_indices(n_obs, 8000L)
  f_sub <- fitted_vals[idx]
  r_sub <- resid_vals[idx]
  a_sub <- actual_vals[idx]
  sr_sub <- std_resid[idx]
  sr_finite <- sr_sub[is.finite(sr_sub)]

  safe_lowess <- function(xv, yv) {
    ok <- is.finite(xv) & is.finite(yv)
    if (sum(ok) < 3L || length(unique(xv[ok])) < 2L) {
      return(list(x = statlab_as_array(numeric(0)), y = statlab_as_array(numeric(0))))
    }
    lw <- stats::lowess(xv[ok], yv[ok], f = 0.5)
    li <- sample_indices(length(lw$x), 120L)
    list(x = statlab_as_array(as.numeric(lw$x[li])), y = statlab_as_array(as.numeric(lw$y[li])))
  }

  lw_rvf <- safe_lowess(f_sub, r_sub)

  ok_sl <- is.finite(sr_sub) & is.finite(f_sub)
  sqrt_sr <- sqrt(abs(sr_sub[ok_sl]))
  f_sl <- f_sub[ok_sl]
  lw_sl <- safe_lowess(f_sl, sqrt_sr)

  if (length(sr_finite) >= 3L) {
    qq_sr <- stats::qqnorm(sr_finite, plot.it = FALSE)
    ord_qq <- order(qq_sr$x)
    qq_idx <- sample_indices(length(ord_qq), 3000L)
    qq_theo <- as.numeric(qq_sr$x[ord_qq][qq_idx])
    qq_samp <- as.numeric(qq_sr$y[ord_qq][qq_idx])
  } else {
    qq_theo <- numeric(0)
    qq_samp <- numeric(0)
  }

  cooks_clean <- ifelse(is.finite(cooks_d), cooks_d, 0)
  top_k <- min(15L, n_obs)
  top_ord <- order(cooks_clean, decreasing = TRUE)[seq_len(top_k)]
  top_cooks <- lapply(top_ord, function(i) {
    list(rowIndex = i, cooksD = cooks_clean[i], fitted = fitted_vals[i], residual = resid_vals[i])
  })

  r_script <- paste(
    "# Multiple Linear Regression (OLS) & Diagnostics",
    sprintf("fit <- lm(%s, data = df)", fml_str),
    "summary(fit)",
    sprintf("confint(fit, level = %.4f)", 1 - alpha),
    "c(AIC = AIC(fit), BIC = BIC(fit))",
    "par(mfrow = c(2, 2)); plot(fit)",
    sep = "\n"
  )

  list(
    rScript = r_script,
    data = list(
      formula = fml_str,
      n = n_obs,
      rSquared = sm$r.squared,
      adjRSquared = sm$adj.r.squared,
      sigma = sm$sigma,
      fStatistic = f_stat,
      fDf1 = f_df1,
      fDf2 = f_df2,
      fPValue = f_pval,
      aic = stats::AIC(fit),
      bic = stats::BIC(fit),
      confLevel = 1 - alpha,
      coefficients = statlab_as_array(coef_rows),
      diagnostics = list(
        sampled = n_obs > length(idx),
        actualVsFitted = list(
          actual = statlab_as_array(a_sub),
          fitted = statlab_as_array(f_sub)
        ),
        residualsVsFitted = list(
          fitted = statlab_as_array(f_sub),
          residuals = statlab_as_array(r_sub),
          lowessX = lw_rvf$x,
          lowessY = lw_rvf$y
        ),
        qqResiduals = list(
          theoretical = statlab_as_array(qq_theo),
          sample = statlab_as_array(qq_samp)
        ),
        scaleLocation = list(
          fitted = statlab_as_array(f_sl),
          sqrtStdResid = statlab_as_array(sqrt_sr),
          lowessX = lw_sl$x,
          lowessY = lw_sl$y
        ),
        cooksThreshold = 4 / n_obs,
        topCooks = statlab_as_array(top_cooks)
      )
    )
  )
}

# ==============================================================================
# 9. LOGISTIC REGRESSION (GLM BINOMIAL) + ROC / AUC + CONFUSION MATRIX
# ==============================================================================
run_glm_logistic <- function(df, params) {
  y_col <- as.character(params$responseCol)
  x_cols <- unlist(params$predictorCols)
  threshold <- if (!is.null(params$threshold)) as.numeric(params$threshold) else 0.5
  alpha <- if (!is.null(params$alpha)) as.numeric(params$alpha) else 0.05
  if (length(x_cols) < 1L) stop("Select at least 1 predictor column.")

  needed <- unique(c(y_col, x_cols))
  missing_cols <- setdiff(needed, names(df))
  if (length(missing_cols) > 0L) {
    stop(sprintf("Columns not found in dataset: %s", paste(missing_cols, collapse = ", ")))
  }

  sub_df <- df[, needed, drop = FALSE]
  sub_df <- stats::na.omit(sub_df)

  y_raw <- sub_df[[y_col]]
  uniq_y <- sort(unique(as.character(y_raw)))
  if (length(uniq_y) != 2L) {
    stop(sprintf("Logistic regression requires a binary response with exactly 2 unique values (found %d).", length(uniq_y)))
  }
  pos_class <- uniq_y[2]
  neg_class <- uniq_y[1]
  sub_df[[y_col]] <- as.integer(as.character(y_raw) == pos_class)

  for (xc in x_cols) {
    if (is.character(sub_df[[xc]])) {
      sub_df[[xc]] <- droplevels(as.factor(sub_df[[xc]]))
      if (nlevels(sub_df[[xc]]) < 2L) {
        stop(sprintf("Categorical predictor '%s' has fewer than 2 levels after removing missing rows.", xc))
      }
    }
  }

  rhs <- paste(vapply(x_cols, bt, character(1)), collapse = " + ")
  fml_str <- paste0(bt(y_col), " ~ ", rhs)
  fit <- stats::glm(stats::as.formula(fml_str), data = sub_df, family = stats::binomial(link = "logit"))
  sm <- summary(fit)
  coef_mat <- sm$coefficients
  z_crit <- stats::qnorm(1 - alpha / 2)

  term_names <- rownames(coef_mat)
  coef_rows <- lapply(seq_len(nrow(coef_mat)), function(i) {
    est <- unname(coef_mat[i, "Estimate"])
    se <- unname(coef_mat[i, "Std. Error"])
    list(
      term = gsub("^`|`$", "", term_names[i]),
      estimate = est,
      stdError = se,
      zValue = unname(coef_mat[i, "z value"]),
      pValue = unname(coef_mat[i, "Pr(>|z|)"]),
      oddsRatio = exp(est),
      orLower = exp(est - z_crit * se),
      orUpper = exp(est + z_crit * se)
    )
  })

  probs <- as.numeric(stats::fitted(fit))
  y_true <- sub_df[[y_col]]
  preds <- as.integer(probs >= threshold)

  tp <- sum(preds == 1L & y_true == 1L)
  tn <- sum(preds == 0L & y_true == 0L)
  fp <- sum(preds == 1L & y_true == 0L)
  fn <- sum(preds == 0L & y_true == 1L)
  n_obs <- length(y_true)

  accuracy <- (tp + tn) / n_obs
  sensitivity <- if ((tp + fn) > 0L) tp / (tp + fn) else NA_real_
  specificity <- if ((tn + fp) > 0L) tn / (tn + fp) else NA_real_
  precision <- if ((tp + fp) > 0L) tp / (tp + fp) else NA_real_
  f1 <- if (!is.na(precision) && !is.na(sensitivity) && (precision + sensitivity) > 0) {
    2 * precision * sensitivity / (precision + sensitivity)
  } else NA_real_

  ord <- order(probs, decreasing = TRUE)
  y_ord <- y_true[ord]
  n_pos <- sum(y_ord == 1L)
  n_neg <- sum(y_ord == 0L)
  tpr_all <- c(0, cumsum(y_ord == 1L) / n_pos)
  fpr_all <- c(0, cumsum(y_ord == 0L) / n_neg)
  auc <- sum(diff(fpr_all) * (tpr_all[-1] + tpr_all[-length(tpr_all)]) / 2)

  roc_idx <- sample_indices(length(fpr_all), 250L)

  r_script <- paste(
    "# Binary Logistic Regression (GLM Binomial)",
    "model_df <- df",
    sprintf("model_df[[%s]] <- as.integer(as.character(model_df[[%s]]) == %s)", qstr(y_col), qstr(y_col), qstr(pos_class)),
    sprintf("fit <- glm(%s, data = model_df, family = binomial(link = 'logit'))", fml_str),
    "summary(fit)",
    "exp(coef(fit)) # Odds Ratios",
    sprintf("table(Predicted = fitted(fit) >= %.2f, Actual = fit$y)", threshold),
    sep = "\n"
  )

  list(
    rScript = r_script,
    data = list(
      formula = fml_str,
      positiveClass = pos_class,
      negativeClass = neg_class,
      n = n_obs,
      aic = fit$aic,
      nullDeviance = fit$null.deviance,
      residualDeviance = fit$deviance,
      mcfaddenR2 = if (fit$null.deviance > 0) 1 - (fit$deviance / fit$null.deviance) else NA_real_,
      threshold = threshold,
      auc = auc,
      accuracy = accuracy,
      sensitivity = sensitivity,
      specificity = specificity,
      precision = precision,
      f1 = f1,
      confusionMatrix = list(tp = tp, tn = tn, fp = fp, fn = fn),
      coefficients = statlab_as_array(coef_rows),
      roc = list(
        fpr = statlab_as_array(as.numeric(fpr_all[roc_idx])),
        tpr = statlab_as_array(as.numeric(tpr_all[roc_idx]))
      )
    )
  )
}

# ==============================================================================
# 10. PRINCIPAL COMPONENT ANALYSIS (PCA)
# ==============================================================================
run_pca <- function(df, params) {
  cols <- unlist(params$columns)
  group_col <- if (!is.null(params$groupCol) && nzchar(as.character(params$groupCol))) as.character(params$groupCol) else NULL
  scale_vars <- if (!is.null(params$scale)) isTRUE(params$scale) else TRUE
  if (length(cols) < 2L) stop("Select at least 2 numeric variables for PCA.")

  mat <- do.call(cbind, lapply(cols, function(c) get_numeric_col(df, c)))
  colnames(mat) <- cols
  ok <- apply(mat, 1, function(r) all(is.finite(r)))
  mat <- mat[ok, , drop = FALSE]
  if (nrow(mat) < 3L) stop("At least 3 complete rows are required for PCA.")

  if (scale_vars) {
    sds <- apply(mat, 2, stats::sd)
    const_cols <- cols[!is.finite(sds) | sds == 0]
    if (length(const_cols) > 0L) {
      stop(sprintf("Cannot standardize constant/zero-variance column(s) in PCA: %s", paste(const_cols, collapse = ", ")))
    }
  }

  groups <- if (!is.null(group_col) && group_col %in% names(df)) as.character(df[[group_col]][ok]) else NULL

  pca <- stats::prcomp(mat, center = TRUE, scale. = scale_vars)
  eig <- pca$sdev^2
  tot_eig <- sum(eig)
  prop_var <- if (tot_eig > 0) eig / tot_eig else rep(0, length(eig))
  cum_var <- cumsum(prop_var)

  comp_names <- colnames(pca$rotation)
  scree <- lapply(seq_along(eig), function(i) {
    list(
      component = comp_names[i],
      eigenvalue = eig[i],
      propVariance = prop_var[i],
      cumVariance = cum_var[i]
    )
  })

  n_load <- min(5L, ncol(pca$rotation))
  loadings <- lapply(seq_len(nrow(pca$rotation)), function(i) {
    row_obj <- list(variable = rownames(pca$rotation)[i])
    for (j in seq_len(n_load)) {
      row_obj[[comp_names[j]]] <- unname(pca$rotation[i, j])
    }
    row_obj
  })

  idx <- sample_indices(nrow(pca$x), 15000L)
  scores_pc1 <- as.numeric(pca$x[idx, 1])
  scores_pc2 <- as.numeric(pca$x[idx, 2])
  score_groups <- if (!is.null(groups)) statlab_as_array(groups[idx]) else NULL

  r_script <- paste(
    "# Principal Component Analysis (PCA)",
    sprintf("cols <- c(%s)", paste(vapply(cols, qstr, character(1)), collapse = ", ")),
    "mat <- na.omit(df[, cols, drop = FALSE])",
    sprintf("pca <- prcomp(mat, center = TRUE, scale. = %s)", if (scale_vars) "TRUE" else "FALSE"),
    "summary(pca)",
    "pca$rotation",
    sep = "\n"
  )

  list(
    rScript = r_script,
    data = list(
      n = nrow(mat),
      sampled = nrow(mat) > length(idx),
      scaled = scale_vars,
      components = statlab_as_array(comp_names[seq_len(n_load)]),
      scree = statlab_as_array(scree),
      loadings = statlab_as_array(loadings),
      scores = list(
        pc1 = statlab_as_array(scores_pc1),
        pc2 = statlab_as_array(scores_pc2),
        groups = score_groups,
        uniqueGroups = if (!is.null(groups)) statlab_as_array(sort(unique(groups))) else statlab_as_array(character(0))
      )
    )
  )
}

# ==============================================================================
# 11. CUSTOM R SCRIPT RUNNER (with active dataset bound to `df`)
# ==============================================================================
run_custom_r <- function(df, params) {
  code <- as.character(params$code)
  if (!nzchar(trimws(code))) stop("R code cannot be empty.")

  env <- new.env(parent = globalenv())
  env$df <- df

  output_lines <- utils::capture.output({
    exprs <- parse(text = code)
    last_val <- NULL
    for (e in exprs) {
      vis <- withVisible(eval(e, envir = env))
      if (vis$visible) {
        print(vis$value)
      }
      last_val <- vis$value
    }
  })

  created_names <- setdiff(ls(envir = env), "df")
  env_objects <- lapply(created_names, function(nm) {
    obj <- get(nm, envir = env)
    dims <- if (!is.null(dim(obj))) paste(dim(obj), collapse = " x ") else as.character(length(obj))
    list(name = nm, class = paste(class(obj), collapse = ", "), size = dims)
  })

  list(
    rScript = code,
    data = list(
      stdout = paste(output_lines, collapse = "\n"),
      lineCount = length(output_lines),
      objects = statlab_as_array(env_objects)
    )
  )
}

# ==============================================================================
# MAIN DISPATCHER
# ==============================================================================
t0 <- proc.time()[["elapsed"]]
response <- tryCatch({
  req_txt <- paste(readLines(req_path, warn = FALSE, encoding = "UTF-8"), collapse = "\n")
  req <- statlab_from_json(req_txt)

  analysis <- as.character(req$analysis)
  file_path <- if (!is.null(req$filePath)) as.character(req$filePath) else ""
  params <- if (!is.null(req$params)) req$params else list()

  df <- if (nzchar(file_path) && file.exists(file_path)) load_dataset(file_path) else data.frame()

  res <- withCallingHandlers({
    switch(
      analysis,
      descriptive = run_descriptive(df, params),
      ttest = run_ttest(df, params),
      wilcoxon = run_wilcoxon(df, params),
      anova = run_anova(df, params),
      chisq = run_chisq(df, params),
      normality = run_normality(df, params),
      correlation = run_correlation(df, params),
      lm = run_lm(df, params),
      glm_logistic = run_glm_logistic(df, params),
      pca = run_pca(df, params),
      custom_r = run_custom_r(df, params),
      stop(sprintf("Unsupported analysis type: '%s'", analysis))
    )
  }, warning = function(w) {
    collected_warnings <<- c(collected_warnings, conditionMessage(w))
    invokeRestart("muffleWarning")
  })

  elapsed_ms <- round((proc.time()[["elapsed"]] - t0) * 1000)
  list(
    ok = TRUE,
    analysis = analysis,
    durationMs = elapsed_ms,
    rVersion = r_version_str,
    rScript = res$rScript,
    data = res$data,
    warnings = statlab_as_array(unique(collected_warnings))
  )
}, error = function(e) {
  elapsed_ms <- round((proc.time()[["elapsed"]] - t0) * 1000)
  list(
    ok = FALSE,
    analysis = if (exists("req") && !is.null(req$analysis)) as.character(req$analysis) else "unknown",
    durationMs = elapsed_ms,
    rVersion = r_version_str,
    rScript = "",
    error = conditionMessage(e),
    warnings = statlab_as_array(unique(collected_warnings))
  )
})

# Write strictly UTF-8 encoded JSON bytes regardless of host Windows/Unix locale
out_json <- enc2utf8(statlab_to_json(response))
out_con <- file(res_path, open = "wb")
writeBin(charToRaw(out_json), out_con)
close(out_con)
