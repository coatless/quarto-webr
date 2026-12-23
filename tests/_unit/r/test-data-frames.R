# Run code that shows data frames as `df_print` says
run <- function(code, df_print = "kable") listen(.qwebr$run(code, df_print = df_print))$lines
# One of the tables that the page gets: its size, and its cells row by row
table_shown <- function(i) {
  part <- .qwebr$shown_table(i)
  if (!length(part)) return(NULL)
  rows <- as.integer(part[6])
  columns <- as.integer(part[7])
  list(size = as.integer(part[3:4]), rows = rows, cells = matrix(tail(part, rows * columns), rows))
}

test_that("data frames print as text unless the author wants tables", {
  forget_later()
  code <- "data.frame(a = 1:2)"
  for (df_print in c("default", "tibble")) expect_equal(run(code, df_print), c("  a", "1 1", "2 2"))
  for (df_print in c("kable", "paged")) expect_equal(run(code, df_print), "table:1")
})

test_that("tables keep their place in the output, and what was in them at the time", {
  forget_later()
  lines <- run("cat('one\n'); d <- data.frame(a = 1:2, b = c('x', 'y')); d\nplot(1)\nd$a <- 0\nd\n'end'")
  expect_equal(lines, c("one", "table:1", "plot:1", "table:2", '[1] "end"'))
  expect_equal(table_shown(1), list(size = c(2L, 2L), rows = 2L, cells = matrix(c("1", "2", "x", "y"), 2)))
  expect_null(table_shown(1), "nobody asks twice")
  expect_equal(table_shown(2)$cells[, 1], c("0", "0"))
  run("1")
  expect_null(table_shown(2))
})

test_that("only data frames without words of their own become tables", {
  forget_later()
  expect_match(run("anova(lm(mpg ~ wt, mtcars))")[1], "Analysis of Variance Table")
  expect_equal(run("data.frame()"), "data frame with 0 columns and 0 rows")
  expect_equal(run("print(data.frame(a = 1))"), c("  a", "1 1"))
  expect_equal(run("matrix(1:2, 1)"), c("     [,1] [,2]", "[1,]    1    2"))
  expect_equal(run("invisible(mtcars)"), character())
})

test_that("tibbles and data tables are data frames too", {
  skip_if_not_installed("tibble")
  skip_if_not_installed("data.table")
  forget_later()
  expect_equal(run("tibble::tibble(a = 1:2)"), "table:1")
  # What changes a table in place is silent.
  lines <- run("d <- data.table::data.table(a = 1:2); d[, b := 3L]; d; d[a > 1]")
  expect_equal(lines, c("table:1", "table:2"))
  expect_equal(table_shown(2)$cells, matrix(c("2", "3"), 1))
})

test_that("long tables end somewhere", {
  forget_later()
  run("data.frame(a = 1:5000)")
  long <- table_shown(1)
  expect_equal(list(long$size, long$rows, tail(long$cells, 1)[1]), list(c(5000L, 1L), 1000L, "1000"))
})

test_that("a data frame that goes elsewhere, or that nothing can format, is text", {
  forget_later()
  file <- withr::local_tempfile()
  run(sprintf("sink('%s'); data.frame(a = 1); sink()", file))
  expect_equal(readLines(file), c("  a", "1 1"))
  registerS3method("[", "qwebr_odd", function(x, ...) stop("no"))
  code <- "d <- data.frame(a = 1); class(d$a) <- 'qwebr_odd'\nprint.data.frame <- function(x) cat('as text\\n'); d"
  expect_equal(run(code), "as text")
})

test_that("checks read tables as text, and leave none on the page", {
  forget_later()
  attempt <- function(code) listen(.qwebr$attempt(code, "ex01", "ex01", TRUE, FALSE, TRUE, list(), "kable"))$lines
  expect_equal(attempt("data.frame(a = 1)\ncat('done\n')"), c("table:1", "done"))
  expect_equal(.qwebr$last_attempt$printed, "  a\n1 1\ndone\n")
  expect_equal(.qwebr$judge("data.frame(a = 1); cat('done\n')")[1], "yes")
  expect_equal(.qwebr$judge("data.frame(a = 2); cat('done\n')")[1], "no")
  expect_equal(table_shown(1)$cells[1], "1")
})
