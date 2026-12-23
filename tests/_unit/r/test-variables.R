# How the list shows one value: its type, then a short version of it
listed <- function(value) unname(.qwebr$describe(value))

test_that("short values show in full", {
  expect_equal(listed(42), c("numeric", "42"))
  expect_equal(listed(3L), c("integer", "3"))
  expect_equal(listed(c(3, 5.25, 8)), c("numeric", "3, 5.25, 8"))
  expect_equal(listed(c(TRUE, NA)), c("logical", "TRUE, NA"))
  expect_equal(listed("a \"b\"\n"), c("character", '"a \\"b\\"\\n"'))
  expect_equal(listed(c(a = 1, b = 2)), c("numeric", "a = 1, b = 2"))
  expect_equal(listed(NULL), c("NULL", ""))
  expect_equal(listed(character()), c("character", "empty"))
  expect_equal(listed(1/3), c("numeric", "0.3333333"))
  expect_equal(listed(1i), c("complex", "0+1i"))
  expect_equal(listed(c(1e10, 1)), c("numeric", "1e+10, 1"))
})

test_that("long values are cut off, with how many there are", {
  expect_equal(listed(1:100), c("integer", "100 values: 1, 2, 3, 4, 5, 6, ..."))
  expect_equal(listed(1:7), c("integer", "7 values: 1, 2, 3, 4, 5, 6, ..."))
  expect_equal(listed(1:6), c("integer", "1, 2, 3, 4, 5, 6"))
  long <- listed(strrep("x", 1e6))
  expect_equal(long[2], paste0('"', strrep("x", 76), '..."'))
  expect_lte(nchar(listed(rep(strrep("x", 50), 6))[2]), 124)
})

test_that("factors and dates look like themselves", {
  expect_equal(listed(factor(c("low", "high"))), c("factor", "low, high"))
  expect_equal(listed(factor(rep("low", 9))), c("factor", "9 values: low, low, low, low, low, low, ..."))
  expect_equal(listed(as.Date("2026-12-24")), c("Date", "2026-12-24"))
  expect_equal(listed(as.POSIXct(0, tz = "UTC"))[1], "POSIXct")
  expect_equal(listed(as.difftime(2, units = "hours")), c("difftime", "2 hours"))
})

test_that("tables and matrices show their size", {
  expect_equal(listed(mtcars), c("data.frame", "32 rows \u00d7 11 columns"))
  expect_equal(listed(data.frame(a = 1)), c("data.frame", "1 row \u00d7 1 column"))
  expect_equal(listed(structure(list(a = 1), class = c("tbl_df", "tbl", "data.frame"), row.names = 1L)), c("tibble", "1 row \u00d7 1 column"))
  expect_equal(listed(matrix(1:6, 2)), c("matrix", "2 rows \u00d7 3 columns"))
  expect_equal(listed(array(1, c(2, 3, 4))), c("array", "2 \u00d7 3 \u00d7 4"))
})

test_that("lists say what is in them, and functions how to call them", {
  expect_equal(listed(list()), c("list", "empty"))
  expect_equal(listed(list(a = 1, b = "x")), c("list", 'a = 1, b = "x"'))
  expect_equal(listed(list(1, mtcars, mean)), c("list", "1, <data.frame>, <function>"))
  expect_equal(listed(as.list(1:9)), c("list", "9 items: 1, 2, 3, 4, 5, 6, ..."))
  expect_equal(listed(function(x, y = 2, ...) x), c("function", "(x, y = 2, ...)"))
  expect_equal(listed(function() 1), c("function", "()"))
  expect_equal(listed(sum), c("function", "(..., na.rm = FALSE)"))
})

test_that("models show their call, and code shows itself", {
  expect_equal(listed(lm(mpg ~ wt, data = mtcars)), c("lm", "lm(formula = mpg ~ wt, data = mtcars)"))
  expect_equal(listed(y ~ x + 1), c("formula", "y ~ x + 1"))
  expect_equal(listed(quote(a + b)), c("call", "a + b"))
  expect_equal(listed(quote(a)), c("name", "a"))
  expect_equal(listed(new.env()), c("environment", ""))
})

test_that("a value that cannot be shown still has its type", {
  local_mocked_s3 <- structure(list(1), class = "awkward")
  registerS3method("length", "awkward", function(x) stop("no"), envir = baseenv())
  registerS3method("format", "awkward", function(x, ...) stop("no"), envir = baseenv())
  expect_equal(listed(local_mocked_s3)[1], "awkward")
})

test_that("the variables come by name, without hidden ones", {
  withr::defer(rm("b", "A", ".secret", "live", "broken", envir = globalenv()))
  assign("b", 1:2, globalenv())
  assign("A", mtcars, globalenv())
  assign(".secret", 1, globalenv())
  calls <- new.env()
  calls$count <- 0
  makeActiveBinding("live", function() { calls$count <- calls$count + 1; 5 }, globalenv())
  delayedAssign("broken", stop("no"), assign.env = globalenv())
  found <- matrix(.qwebr$variables(), nrow = 5)
  found <- found[, found[1, ] %in% c("b", "A", ".secret", "live", "broken")]
  expect_equal(found[1, ], c("A", "b", "broken", "live"))
  expect_equal(found[2, ], c("data.frame", "integer", "", "active binding"))
  expect_equal(found[3, ], c("32 rows \u00d7 11 columns", "1, 2", "", ""))
  expect_equal(found[4, ], c("table", "", "", ""))
  # Code behind a variable may do anything, so it only runs when the reader asks.
  expect_equal(calls$count, 0)
})

test_that("looking changes nothing", {
  withr::local_seed(1)
  before <- get(".Random.seed", globalenv())
  expect_silent(.qwebr$variables())
  expect_identical(get(".Random.seed", globalenv()), before)
})
