shared <- function(code) listen(.qwebr$run(code))$lines
attempt <- function(code, label = "ex01", envir = label, ...) listen(.qwebr$attempt(code, label, envir, ...))$lines
left_in <- function(envir) ls(.qwebr$environment_for(envir), all.names = TRUE, pattern = "^[^.]")

test_that("every run of an exercise starts over", {
  forget_later()
  shared("prices <- c(3, 5)")
  expect_equal(attempt("prices <- c(prices, 8); prices"), "[1] 3 5 8")
  expect_equal(attempt("prices <- c(prices, 8); prices"), "[1] 3 5 8")
  expect_equal(shared("prices"), "[1] 3 5")
  attempt("sum <- 0")
  expect_equal(attempt("sum(prices)"), "[1] 8")
  expect_equal(left_in("ex01"), character())
})

test_that("a part of the code goes on where the last run ended", {
  forget_later()
  attempt("x <- 1", go_on = TRUE)
  expect_equal(attempt("x <- x + 1; x", go_on = TRUE), "[1] 2")
  expect_equal(attempt("x", go_on = TRUE), "[1] 2")
  expect_equal(attempt("exists('x')"), "[1] FALSE")
})

test_that("exercises that share an environment only take back what is theirs", {
  forget_later()
  attempt("total <- 1; mine <- 1", "a", "shop")
  attempt("total <- total + 1; more <- 1", "b", "shop")
  expect_equal(attempt("total <- total + 1; total", "b", "shop"), "[1] 2")
  expect_equal(left_in("shop"), c("mine", "total"))
  # The other one has changed `total` since.
  expect_equal(attempt("mine <- 2; total", "a", "shop"), "[1] 2")
})

test_that("an exercise can share the variables of the page", {
  forget_later()
  attempt("n <- 1", envir = "global")
  expect_equal(attempt("n <- n + 1; n", envir = "global"), "[1] 2")
  expect_equal(shared("n"), "[1] 2")
})

test_that("a failing run is taken back too", {
  forget_later()
  expect_error(attempt("broken <- 1; stop('no')"), "no")
  expect_equal(left_in("ex01"), "broken")
  attempt("NULL")
  expect_equal(left_in("ex01"), character())
})

test_that("odd variables do no harm", {
  forget_later()
  expect_equal(attempt("nothing <- NULL; makeActiveBinding('now', function() stop('ran'), environment()); .hidden <- 1; is.null(nothing)"), "[1] TRUE")
  expect_equal(attempt("c(exists('nothing'), exists('.hidden'))"), "[1] FALSE FALSE")
})
