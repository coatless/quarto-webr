# What the page gets when a reader opens a list, as named pieces
look_at <- function(value, path = list(), ...) {
  assign("shown", value, globalenv())
  withr::defer(rm("shown", envir = globalenv()))
  found <- .qwebr$look_into("shown", path, ...)
  if (!length(found) || found[1] != "items") return(found)
  items <- matrix(found[-(1:7)], nrow = 5)
  list(
    code = found[2], type = found[3], size = found[4], numbers = as.integer(found[5:7]),
    names = items[1, ], types = items[2, ], values = items[3, ], opens = items[4, ], codes = items[5, ]
  )
}

test_that("a list comes with its items", {
  items <- look_at(list(a = 1:3, 2, "b c" = list(TRUE), d = head(mtcars), f = function(x) x, none = NULL))
  expect_equal(items$code, "shown")
  expect_equal(c(items$type, items$size), c("list", "6 items"))
  expect_equal(items$numbers, c(6, 0, 6))
  expect_equal(items$names, c("a", "[[2]]", "b c", "d", "f", "none"))
  expect_equal(items$types, c("integer", "numeric", "list", "data.frame", "function", "NULL"))
  expect_equal(items$values, c("1, 2, 3", "2", "TRUE", "6 rows \u00d7 11 columns", "(x)", ""))
  expect_equal(items$opens, c("", "", "items", "table", "", ""))
  expect_equal(items$codes, c("shown$a", "shown[[2]]", "shown$`b c`", "shown$d", "shown$f", "shown$none"))
})

test_that("the items of a list open too, and say how to get them", {
  nested <- list(a = list(1, list(deep = 5)), "b c" = mtcars)
  expect_equal(look_at(nested, list(1))$code, "shown$a")
  deep <- look_at(nested, list(1, 2))
  expect_equal(deep$code, "shown$a[[2]]")
  expect_equal(c(deep$names, deep$values), c("deep", "5"))
  expect_equal(look_at(nested, list(2))[1:3], c("table", "shown$`b c`", "data.frame"))
  expect_equal(look_at(nested, list(2), 0, "", 1)[2], "shown$`b c`")
})

test_that("models are lists", {
  fit <- lm(mpg ~ cyl, mtcars)
  items <- look_at(fit)
  expect_equal(items$type, "lm")
  expect_equal(items$names[1:2], c("coefficients", "residuals"))
  # One without a call says how much is in it.
  expect_equal(items$values[items$names == "qr"], "5 items")
  expect_equal(look_at(fit, list(which(items$names == "model")))[2:3], c("shown$model", "data.frame"))
})

test_that("a long vector opens as a table with one column", {
  expect_equal(look_at(1:6), character())
  long <- look_at(c(a = 3, b = 1, 5:9), list(), 0, "", 1)
  expect_equal(long[1:9], c("table", "shown", "numeric", "7 values", "7", "1", "0", "7", "1"))
  expect_equal(long[10:18], c("value", "numeric", "b", "a", "", "", "", "", ""))
  expect_equal(long[19:20], c("1", "3"))
  expect_equal(look_at(letters)[12:14], c("1", "2", "3"))
  expect_equal(look_at(factor(letters))[3], "factor")
  expect_equal(look_at(as.Date("2026-12-24") + 0:9)[22], "2026-12-24")
  counts <- look_at(table(letters))
  expect_equal(counts[c(3, 12)], c("table", "a"))
})

test_that("a long list comes in parts", {
  items <- look_at(as.list(1:250), list(), 120)
  expect_equal(items$numbers, c(250, 100, 100))
  expect_equal(c(items$names[1], items$values[1]), c("[[101]]", "101"))
  expect_equal(look_at(as.list(1:250), list(), 900)$numbers, c(250, 200, 50))
})

test_that("there is nothing for what is gone or can't open", {
  expect_equal(look_at(list(1), list(4)), character())
  expect_equal(look_at(list(1), list(1)), character())
  expect_equal(look_at(list(1), list(1, 1)), character())
  expect_equal(look_at(list()), character())
  expect_equal(look_at(as.POSIXlt(Sys.time())), character())
  expect_equal(look_at(quote(x + y)), character())
  expect_equal(look_at(new.env()), character())
})

test_that("odd items do no harm", {
  odd <- list(structure(list(), class = "broken"), quote(expr = ), as.name("x"))
  assign("length.broken", function(x) stop("no"), globalenv())
  withr::defer(rm("length.broken", envir = globalenv()))
  expect_equal(look_at(odd)$types[c(1, 3)], c("broken", "name"))
})
