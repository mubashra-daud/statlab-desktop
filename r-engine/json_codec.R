# StatLab R - Zero-dependency JSON Codec (uses jsonlite if installed, base R fallback)

.statlab_has_jsonlite <- requireNamespace("jsonlite", quietly = TRUE)

statlab_escape_str <- function(s) {
  s <- gsub("\\", "\\\\", s, fixed = TRUE)
  s <- gsub("\"", "\\\"", s, fixed = TRUE)
  s <- gsub("\n", "\\n", s, fixed = TRUE)
  s <- gsub("\r", "\\r", s, fixed = TRUE)
  s <- gsub("\t", "\\t", s, fixed = TRUE)
  s <- gsub("\b", "\\b", s, fixed = TRUE)
  s <- gsub("\f", "\\f", s, fixed = TRUE)
  paste0("\"", s, "\"")
}

statlab_as_array <- function(x) {
  class(x) <- unique(c("statlab_array", class(x)))
  x
}

statlab_to_json_base <- function(x) {
  if (is.null(x)) return("null")

  force_arr <- inherits(x, "statlab_array")
  if (force_arr) {
    class(x) <- setdiff(class(x), "statlab_array")
  }

  if (is.data.frame(x)) {
    n <- nrow(x)
    if (n == 0) return("[]")
    cols <- names(x)
    rows <- vapply(seq_len(n), function(i) {
      pairs <- vapply(cols, function(col) {
        paste0(statlab_escape_str(col), ":", statlab_to_json_base(x[[col]][[i]]))
      }, character(1))
      paste0("{", paste(pairs, collapse = ","), "}")
    }, character(1))
    return(paste0("[", paste(rows, collapse = ","), "]"))
  }

  if (is.matrix(x)) {
    n <- nrow(x)
    if (n == 0) return("[]")
    rows <- vapply(seq_len(n), function(i) {
      statlab_to_json_base(statlab_as_array(as.vector(x[i, ])))
    }, character(1))
    return(paste0("[", paste(rows, collapse = ","), "]"))
  }

  if (is.list(x)) {
    if (length(x) == 0) {
      if (!is.null(names(x)) && !force_arr) return("{}")
      return("[]")
    }
    nms <- names(x)
    if (!is.null(nms) && !force_arr) {
      pairs <- vapply(seq_along(x), function(i) {
        key <- if (nzchar(nms[i])) nms[i] else as.character(i)
        paste0(statlab_escape_str(key), ":", statlab_to_json_base(x[[i]]))
      }, character(1))
      return(paste0("{", paste(pairs, collapse = ","), "}"))
    } else {
      items <- vapply(x, statlab_to_json_base, character(1))
      return(paste0("[", paste(items, collapse = ","), "]"))
    }
  }

  if (is.factor(x)) x <- as.character(x)

  n <- length(x)
  if (n == 0) return("[]")

  encode_scalar <- function(val) {
    if (is.na(val)) return("null")
    if (is.logical(val)) return(if (val) "true" else "false")
    if (is.numeric(val) || is.integer(val)) {
      if (!is.finite(val)) return("null")
      return(sprintf("%.15g", as.numeric(val)))
    }
    statlab_escape_str(as.character(val))
  }

  if (n == 1 && !force_arr) {
    return(encode_scalar(x[1]))
  }

  items <- vapply(seq_len(n), function(i) encode_scalar(x[i]), character(1))
  paste0("[", paste(items, collapse = ","), "]")
}

statlab_to_json <- function(x) {
  if (.statlab_has_jsonlite) {
    # Strip custom class before delegating to jsonlite while preserving arrays
    clean_for_jl <- function(obj) {
      if (inherits(obj, "statlab_array")) {
        class(obj) <- setdiff(class(obj), "statlab_array")
        return(I(clean_for_jl(obj)))
      }
      if (is.list(obj) && !is.data.frame(obj)) {
        return(lapply(obj, clean_for_jl))
      }
      obj
    }
    return(as.character(jsonlite::toJSON(
      clean_for_jl(x),
      auto_unbox = TRUE,
      digits = 15,
      na = "null",
      null = "null",
      force = TRUE
    )))
  }
  statlab_to_json_base(x)
}

# Pure base-R recursive-descent JSON parser for request payloads
statlab_from_json_base <- function(txt) {
  chars <- strsplit(txt, "", fixed = TRUE)[[1]]
  n <- length(chars)
  pos <- 1L

  skip_ws <- function() {
    while (pos <= n && chars[pos] %in% c(" ", "\t", "\r", "\n")) {
      pos <<- pos + 1L
    }
  }

  parse_string <- function() {
    pos <<- pos + 1L # skip opening quote
    out <- character(0)
    while (pos <= n) {
      ch <- chars[pos]
      if (ch == "\"") {
        pos <<- pos + 1L
        return(paste0(out, collapse = ""))
      }
      if (ch == "\\") {
        pos <<- pos + 1L
        esc <- chars[pos]
        if (esc == "n") out <- c(out, "\n")
        else if (esc == "r") out <- c(out, "\r")
        else if (esc == "t") out <- c(out, "\t")
        else if (esc == "b") out <- c(out, "\b")
        else if (esc == "f") out <- c(out, "\f")
        else if (esc == "u") {
          hex <- paste0(chars[(pos + 1L):(pos + 4L)], collapse = "")
          pos <<- pos + 4L
          out <- c(out, intToUtf8(strtoi(hex, base = 16L)))
        } else {
          out <- c(out, esc)
        }
      } else {
        out <- c(out, ch)
      }
      pos <<- pos + 1L
    }
    stop("Unterminated JSON string")
  }

  parse_number <- function() {
    start <- pos
    if (pos <= n && chars[pos] == "-") pos <<- pos + 1L
    while (pos <= n && grepl("[0-9eE.+\\-]", chars[pos])) {
      pos <<- pos + 1L
    }
    as.numeric(paste0(chars[start:(pos - 1L)], collapse = ""))
  }

  parse_array <- function() {
    pos <<- pos + 1L # skip [
    skip_ws()
    res <- list()
    if (pos <= n && chars[pos] == "]") {
      pos <<- pos + 1L
      return(res)
    }
    idx <- 1L
    repeat {
      skip_ws()
      res[[idx]] <- parse_value()
      idx <- idx + 1L
      skip_ws()
      if (pos <= n && chars[pos] == ",") {
        pos <<- pos + 1L
      } else if (pos <= n && chars[pos] == "]") {
        pos <<- pos + 1L
        break
      } else {
        stop(sprintf("Expected ',' or ']' at position %d", pos))
      }
    }
    res
  }

  parse_object <- function() {
    pos <<- pos + 1L # skip {
    skip_ws()
    res <- list()
    if (pos <= n && chars[pos] == "}") {
      pos <<- pos + 1L
      return(res)
    }
    repeat {
      skip_ws()
      key <- parse_string()
      skip_ws()
      if (pos > n || chars[pos] != ":") stop(sprintf("Expected ':' at position %d", pos))
      pos <<- pos + 1L
      skip_ws()
      res[[key]] <- parse_value()
      skip_ws()
      if (pos <= n && chars[pos] == ",") {
        pos <<- pos + 1L
      } else if (pos <= n && chars[pos] == "}") {
        pos <<- pos + 1L
        break
      } else {
        stop(sprintf("Expected ',' or '}' at position %d", pos))
      }
    }
    res
  }

  parse_value <- function() {
    skip_ws()
    if (pos > n) stop("Unexpected end of JSON input")
    ch <- chars[pos]
    if (ch == "{") return(parse_object())
    if (ch == "[") return(parse_array())
    if (ch == "\"") return(parse_string())
    if (ch == "t") { pos <<- pos + 4L; return(TRUE) }
    if (ch == "f") { pos <<- pos + 5L; return(FALSE) }
    if (ch == "n") { pos <<- pos + 4L; return(NULL) }
    parse_number()
  }

  parse_value()
}

statlab_from_json <- function(txt) {
  if (.statlab_has_jsonlite) {
    return(jsonlite::fromJSON(txt, simplifyVector = FALSE))
  }
  statlab_from_json_base(txt)
}
