# StatLab R - Hardened RFC 8259 Zero-Dependency JSON Codec
# Uses jsonlite if installed; pure base-R RFC 8259 implementation otherwise.

.statlab_has_jsonlite <- requireNamespace("jsonlite", quietly = TRUE)

statlab_escape_str <- function(s) {
  s <- enc2utf8(as.character(s))
  s <- gsub("\\", "\\\\", s, fixed = TRUE)
  s <- gsub("\"", "\\\"", s, fixed = TRUE)
  s <- gsub("\n", "\\n", s, fixed = TRUE)
  s <- gsub("\r", "\\r", s, fixed = TRUE)
  s <- gsub("\t", "\\t", s, fixed = TRUE)
  s <- gsub("\b", "\\b", s, fixed = TRUE)
  s <- gsub("\f", "\\f", s, fixed = TRUE)
  # Escape all remaining ASCII control characters U+0000..U+001F per RFC 8259
  if (grepl("[\\x00-\\x1f]", s, perl = TRUE)) {
    raw_bytes <- charToRaw(s)
    ctrl_idx <- which(as.integer(raw_bytes) < 32L)
    if (length(ctrl_idx) > 0L) {
      # Process single-byte ASCII controls safely without splitting multi-byte UTF-8
      parts <- vector("list", length(raw_bytes))
      for (i in seq_along(raw_bytes)) {
        b <- as.integer(raw_bytes[i])
        if (b < 32L) {
          parts[[i]] <- charToRaw(sprintf("\\u%04x", b))
        } else {
          parts[[i]] <- raw_bytes[i]
        }
      }
      s <- rawToChar(unlist(parts, use.names = FALSE))
      Encoding(s) <- "UTF-8"
    }
  }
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
    if (n == 0L) return("[]")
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
    if (n == 0L) return("[]")
    rows <- vapply(seq_len(n), function(i) {
      statlab_to_json_base(statlab_as_array(as.vector(x[i, ])))
    }, character(1))
    return(paste0("[", paste(rows, collapse = ","), "]"))
  }

  if (is.list(x)) {
    if (length(x) == 0L) {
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
  if (n == 0L) return("[]")

  encode_scalar <- function(val) {
    if (is.na(val)) return("null")
    if (is.logical(val)) return(if (val) "true" else "false")
    if (is.numeric(val) || is.integer(val)) {
      if (!is.finite(val)) return("null")
      # 17 significant digits guarantees exact IEEE 754 binary64 round-trip precision
      return(sprintf("%.17g", as.numeric(val)))
    }
    statlab_escape_str(as.character(val))
  }

  if (n == 1L && !force_arr) {
    return(encode_scalar(x[1]))
  }

  items <- vapply(seq_len(n), function(i) encode_scalar(x[i]), character(1))
  paste0("[", paste(items, collapse = ","), "]")
}

statlab_to_json <- function(x) {
  if (.statlab_has_jsonlite) {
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
    return(enc2utf8(as.character(jsonlite::toJSON(
      clean_for_jl(x),
      auto_unbox = TRUE,
      digits = 17,
      na = "null",
      null = "null",
      force = TRUE
    ))))
  }
  enc2utf8(statlab_to_json_base(x))
}

# Strict RFC 8259 O(N) recursive-descent JSON parser in pure base R
statlab_from_json_base <- function(txt) {
  txt <- enc2utf8(as.character(txt))
  if (startsWith(txt, "\ufeff")) {
    txt <- substring(txt, 2L)
  }
  chars <- strsplit(txt, "", fixed = TRUE)[[1]]
  n <- length(chars)
  pos <- 1L

  skip_ws <- function() {
    while (pos <= n && chars[pos] %in% c(" ", "\t", "\r", "\n")) {
      pos <<- pos + 1L
    }
  }

  match_literal <- function(lit) {
    k <- nchar(lit)
    if (pos + k - 1L > n) return(FALSE)
    paste0(chars[pos:(pos + k - 1L)], collapse = "") == lit
  }

  read_hex4 <- function(start_pos) {
    if (start_pos + 3L > n) stop("Truncated \\uXXXX escape in JSON string")
    hex <- paste0(chars[start_pos:(start_pos + 3L)], collapse = "")
    if (!grepl("^[0-9a-fA-F]{4}$", hex)) {
      stop(sprintf("Invalid \\uXXXX escape '\\u%s' at position %d", hex, start_pos))
    }
    strtoi(hex, base = 16L)
  }

  parse_string <- function() {
    if (pos > n || chars[pos] != "\"") {
      stop(sprintf("Expected '\"' at position %d", pos))
    }
    pos <<- pos + 1L # skip opening quote
    cap <- 64L
    buf <- character(cap)
    bi <- 0L
    push_ch <- function(val) {
      bi <<- bi + 1L
      if (bi > cap) {
        cap <<- cap * 2L
        length(buf) <<- cap
      }
      buf[bi] <<- val
    }

    while (pos <= n) {
      ch <- chars[pos]
      if (ch == "\"") {
        pos <<- pos + 1L
        if (bi == 0L) return("")
        return(paste0(buf[seq_len(bi)], collapse = ""))
      }
      if (ch == "\\") {
        pos <<- pos + 1L
        if (pos > n) stop("Unterminated escape sequence in JSON string")
        esc <- chars[pos]
        if (esc == "n") push_ch("\n")
        else if (esc == "r") push_ch("\r")
        else if (esc == "t") push_ch("\t")
        else if (esc == "b") push_ch("\b")
        else if (esc == "f") push_ch("\f")
        else if (esc == "\"" || esc == "\\" || esc == "/") push_ch(esc)
        else if (esc == "u") {
          cp <- read_hex4(pos + 1L)
          pos <<- pos + 4L
          # Handle UTF-16 surrogate pairs (U+D800..U+DBFF followed by U+DC00..U+DFFF)
          if (cp >= 0xD800L && cp <= 0xDBFFL) {
            if (pos + 2L <= n && chars[pos + 1L] == "\\" && chars[pos + 2L] == "u") {
              lo <- read_hex4(pos + 3L)
              if (lo >= 0xDC00L && lo <= 0xDFFFL) {
                pos <<- pos + 6L
                cp <- 0x10000L + (cp - 0xD800L) * 1024L + (lo - 0xDC00L)
              } else {
                stop(sprintf("Invalid low surrogate at position %d", pos))
              }
            } else {
              stop(sprintf("Unpaired high surrogate at position %d", pos))
            }
          } else if (cp >= 0xDC00L && cp <= 0xDFFFL) {
            stop(sprintf("Unexpected lone low surrogate at position %d", pos))
          }
          push_ch(intToUtf8(cp))
        } else {
          stop(sprintf("Invalid JSON escape '\\%s' at position %d", esc, pos))
        }
      } else {
        if (utf8ToInt(ch)[1] < 32L) {
          stop(sprintf("Unescaped control character in JSON string at position %d", pos))
        }
        push_ch(ch)
      }
      pos <<- pos + 1L
    }
    stop("Unterminated JSON string")
  }

  parse_number <- function() {
    start <- pos
    while (pos <= n && grepl("^[0-9eE.+\\-]$", chars[pos])) {
      pos <<- pos + 1L
    }
    if (pos == start) {
      stop(sprintf("Unexpected token '%s' at position %d", chars[pos], pos))
    }
    tok <- paste0(chars[start:(pos - 1L)], collapse = "")
    if (!grepl("^-?(0|[1-9][0-9]*)(\\.[0-9]+)?([eE][+-]?[0-9]+)?$", tok)) {
      stop(sprintf("Invalid JSON number '%s' at position %d", tok, start))
    }
    val <- as.numeric(tok)
    if (is.na(val)) stop(sprintf("Failed to parse JSON number '%s'", tok))
    val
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
    if (ch == "t") {
      if (!match_literal("true")) stop(sprintf("Invalid literal at position %d", pos))
      pos <<- pos + 4L
      return(TRUE)
    }
    if (ch == "f") {
      if (!match_literal("false")) stop(sprintf("Invalid literal at position %d", pos))
      pos <<- pos + 5L
      return(FALSE)
    }
    if (ch == "n") {
      if (!match_literal("null")) stop(sprintf("Invalid literal at position %d", pos))
      pos <<- pos + 4L
      return(NULL)
    }
    parse_number()
  }

  out <- parse_value()
  skip_ws()
  if (pos <= n) {
    stop(sprintf("Unexpected trailing token '%s' at position %d", chars[pos], pos))
  }
  out
}

statlab_from_json <- function(txt) {
  if (.statlab_has_jsonlite) {
    return(jsonlite::fromJSON(txt, simplifyVector = FALSE))
  }
  statlab_from_json_base(txt)
}
