shared <- function(code) listen(.qwebr$run(code))$lines
attempt <- function(code, setup, label = "ex01", envir = label, inherit = TRUE, ...) {
  listen(.qwebr$attempt(code, label, envir, inherit, ..., setup = as.list(setup)))$lines
}
judged <- function(code, solution, setup, ...) {
  listen(.qwebr$attempt(code, "ex01", "ex01", TRUE, FALSE, TRUE, as.list(setup)))
  .qwebr$judge(solution, ...)[1]
}
# Counts how often a setup runs. The option outlives the environments.
count_runs <- function(setup) paste0("options(ran = getOption('ran') + 1); ", setup)

test_that("an exercise starts from what its setup defines, every time", {
  forget_later()
  setup <- c("prices <- c(tea = 3)\nprint('hidden')\nplot(1)\nmessage('psst')", "prices[['cake']] <- 5\ntotal <- function() sum(prices)")
  for (i in 1:2) expect_equal(attempt("prices[['soup']] <- 8; total()", setup), "[1] 16")
  expect_equal(attempt("total()", setup), "[1] 8")
  expect_equal(ls(globalenv()), character())
})

test_that("a setup runs again only if its result could differ", {
  forget_later()
  withr::local_options(ran = 0)
  runs <- function(code, setup) { attempt(code, count_runs(setup)); getOption("ran") }
  expect_equal(runs("x", "x <- list(1, y ~ z); f <- function() x; g <- sum"), 1)
  expect_equal(runs("x", "x <- list(1, y ~ z); f <- function() x; g <- sum"), 1)
  expect_equal(runs("x", "x <- 2"), 2)
  expect_equal(runs("x", "x <- new.env()"), 3)
  expect_equal(runs("x", "x <- new.env()"), 4)
  shared("n <- 1")
  expect_equal(runs("x", "x <- n"), 5)
  expect_equal(runs("x", "x <- n"), 6)
})

test_that("a setup can use the variables of other cells", {
  forget_later()
  shared("n <- 1")
  expect_equal(attempt("m", "m <- n + 1; n <- 10"), "[1] 2")
  shared("n <- 5")
  expect_equal(attempt("m", "m <- n + 1; n <- 10"), "[1] 6")
  expect_equal(shared("n"), "[1] 5")
  expect_error(attempt("m", "m <- n", inherit = FALSE), "object 'n' not found\n\nYour code hasn't run yet: the setup")
})

test_that("a setup that fails says so, and the reader's code waits", {
  forget_later()
  expect_error(attempt("cat('ran')", "x <- 1; stop('broken')"), "^broken\n\nYour code hasn't run yet.*run those first\\.$")
  expect_error(attempt("1", "x <- ("), "unexpected end of input.*Your code hasn't run yet")
  expect_equal(listen(.qwebr$judge("1"))$value, character())
})

test_that("a part of the code starts from the setup once", {
  forget_later()
  expect_equal(attempt("x <- x + 1; x", "x <- 1", go_on = TRUE), "[1] 2")
  expect_equal(attempt("x <- x + 1; x", "x <- 1", go_on = TRUE), "[1] 3")
  expect_equal(attempt("x", "x <- 1"), "[1] 1")
})

test_that("a seed in the setup gives the same numbers each time", {
  forget_later()
  seeded <- "set.seed(1); data <- rnorm(5)"
  first <- attempt("rnorm(1)", seeded)
  expect_equal(attempt("rnorm(1)", seeded), first)
  expect_false(identical(attempt("rnorm(1)", "data <- rnorm(5)"), attempt("rnorm(1)", "data <- rnorm(5)")))
  expect_equal(judged("mean(data) + rnorm(1)", "rnorm(1) + mean(data)", seeded), "yes")
})

test_that("the solution and the checks start from the setup too", {
  forget_later()
  setup <- "prices <- c(3, 5)\ntotal <- function() sum(prices)"
  expect_equal(judged("prices <- c(prices, 8); total()", "prices[3] <- 8; total()", setup), "yes")
  expect_equal(judged("prices[3] <- 9; total()", "prices[3] <- 8; total()", setup), "no")
  expect_equal(judged("prices[3] <- 8", NULL, setup, checks = "total() == 16"), "yes")
  # What changes in place is made anew for each of them.
  counter <- "counter <- new.env(); counter$n <- 0; count <- function() { counter$n <- counter$n + 1; counter$n }"
  for (i in 1:2) expect_equal(judged("count(); count()", "count()\ncount()", counter), "yes")
  expect_equal(judged("count()", "count(); count()", counter), "no")
})
