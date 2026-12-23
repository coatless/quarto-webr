# What the page hears about an answer: "yes", or "no" and why
judged <- function(code, solution = NULL, ..., envir = "ex01", inherit = TRUE) {
  listen(.qwebr$attempt(code, "ex01", envir, inherit, FALSE, TRUE))
  heard <- listen(.qwebr$judge(solution, ...))
  expect_equal(heard$lines, character())
  why <- heard$value[-1]
  if (any(why != "")) why[why != ""] else heard$value[1]
}

test_that("the last value counts, however the code gets there", {
  forget_later()
  expect_equal(judged("total <- 0\nfor (p in c(3, 5)) total <- total + p\ntotal", "sum(3, 5)"), "yes")
  expect_equal(judged("7", "8"), "Your answer doesn't match the solution.")
  expect_equal(judged("8L", "8"), "yes")
  expect_equal(judged("0.1 + 0.2", "0.3"), "yes")
  expect_equal(judged("c(1, NA)", "c(1, NA)"), "yes")
  expect_equal(judged("c(1, 2)", "c(1, NA)"), "Your answer doesn't match the solution.")
  expect_equal(judged("Inf", "Inf"), "yes")
  expect_equal(judged("total <- 8", "8"), "Your code doesn't show an answer. Put it on the last line.")
  expect_equal(judged("print(8)", "8"), "yes")
  expect_equal(judged("print(9)", "8"), "What your code prints doesn't match the solution.")
})

test_that("a wrong answer hears how it differs", {
  forget_later()
  expect_equal(judged("'8'", "8"), "Your answer is of type `character`, but it should be `numeric`.")
  expect_equal(judged("1:2", "1:3"), "Your answer has 2 values, but it should have 3 values.")
  expect_equal(judged("1", "1:3"), "Your answer has 1 value, but it should have 3 values.")
  expect_equal(judged("list(1)", "list(1, 2)"), "Your answer has 1 item, but it should have 2 items.")
  expect_equal(judged("'hello  World'", "'Hello world'"), "Almost. Check the spaces and capital letters.")
  expect_equal(judged("head(mtcars, 2)", "head(mtcars, 3)"), "Your answer has 2 rows \u00d7 11 columns, but it should have 3 rows \u00d7 11 columns.")
  expect_equal(judged("mtcars[1:2, 1:2]", "mtcars[1:2, 2:1]"), "Your answer doesn't have the right columns.")
})

test_that("names matter only if the solution has some", {
  forget_later()
  expect_equal(judged("c(a = 1, b = 2)", "c(1, 2)"), "yes")
  expect_equal(judged("c(1, 2)", "c(a = 1, b = 2)"), "Your answer has the right values, but not the right names.")
  expect_equal(judged("matrix(1:4, 2, dimnames = list(NULL, c('a', 'b')))", "matrix(1:4, 2)"), "yes")
  expect_equal(judged("table(g = c('a', 'b', 'a'))", "table(c('a', 'b', 'a'))"), "yes")
})

test_that("tables compare by their values", {
  forget_later()
  expect_equal(judged("subset(iris, Species == 'virginica')", "x <- iris[iris$Species == 'virginica', ]; rownames(x) <- NULL; x"), "yes")
  expect_equal(judged("structure(data.frame(a = 1), class = c('tbl_df', 'tbl', 'data.frame'))", "data.frame(a = 1)"), "yes")
  expect_equal(judged("mtcars[1:2, ]", "mtcars[2:3, ]"), "Your answer doesn't match the solution.")
  expect_equal(judged("data.frame(a = 'x')", "data.frame(a = factor('x'))"), "Your answer doesn't match the solution.")
})

test_that("other kinds of values compare too", {
  forget_later()
  same <- function(mine, right) expect_equal(judged(mine, right), "yes")
  other <- function(mine, right) expect_equal(judged(mine, right), "Your answer doesn't match the solution.")
  same("as.Date('2026-12-24')", "as.Date('2026-12-23') + 1")
  other("as.Date('2026-12-25')", "as.Date('2026-12-24')")
  same("factor(c('a', 'b'))", "as.factor(c('a', 'b'))")
  other("factor(c('a', 'b'), levels = c('b', 'a'))", "factor(c('a', 'b'))")
  same("lm(mpg ~ wt, mtcars)", "cars <- mtcars; lm(mpg ~ wt, data = cars)")
  other("lm(mpg ~ cyl, mtcars)", "lm(mpg ~ wt, mtcars)")
  same("y ~ x", "as.formula('y ~ x')")
  same("list(a = 1, b = 'x')", "list(a = 1L, b = 'x')")
  same("NULL", "invisible(1); NULL")
  other("as.difftime(1, units = 'hours')", "as.difftime(1, units = 'mins')")
})

test_that("printed text and assignments count where there is no value", {
  forget_later()
  expect_equal(judged("cat('Hi\\n')", "cat('Hi  \\n')"), "yes")
  expect_equal(judged("cat('hi')", "cat('Hi\\n')"), "Almost. Check the spaces and capital letters.")
  expect_equal(judged("x <- 1", "cat('Hi')"), "Your code doesn't print anything.")
  expect_equal(judged("total <- 3 + 5", "total <- 8"), "yes")
  expect_equal(judged("total <- 3", "total <- 8"), "`total` doesn't match the solution.")
  expect_equal(judged("totl <- 8", "total <- 8"), "Your code doesn't define `total`.")
  expect_equal(judged("x <- c(b = 1)", "x <- 1; names(x) <- 'a'"), "`x` has the right values, but not the right names.")
})

test_that("some answers cannot be compared, unless the code is the same", {
  forget_later()
  unknown <- "This answer can't be checked automatically. Compare it with the solution."
  expect_equal(judged("function(x) x", "function(x) x + 0"), unknown)
  expect_equal(judged("f <- function(x) x", "f <- function(x) x + 0"), unknown)
  expect_equal(judged("new.env()", "new.env( )"), "yes")
  expect_equal(judged("plot(1:3)", "plot(1:4)"), unknown)
  expect_equal(judged("plot(1:3)", "plot( 1:3 ) # the same"), "yes")
  expect_equal(judged("1", "stop('oops')"), c(unknown, "oops"))
})

test_that("both start from the same variables and random numbers", {
  forget_later()
  listen(.qwebr$run("prices <- c(3, 5)"))
  expect_equal(judged("prices <- c(prices, 8); sum(prices)", "sum(prices, 8)"), "yes")
  expect_equal(judged("x <- rnorm(3); x", "rnorm(3)"), "yes")
  expect_equal(judged("rnorm(3)", "rnorm(3) + 1"), "Your answer doesn't match the solution.")
  expect_error(judged("prices", "prices + 1", inherit = FALSE), "not found")
  expect_equal(.qwebr$judge("1"), character())
})

test_that("a check in the shared variables starts over as well", {
  forget_later()
  listen(.qwebr$run("n <- 1"))
  for (i in 1:2) expect_equal(judged("n <- n + 1; n", "2", envir = "global"), "yes")
})

test_that("a common mistake is recognized", {
  forget_later()
  mistaken <- function(code) {
    listen(.qwebr$attempt(code, "ex01", "ex01", TRUE, FALSE, TRUE))
    .qwebr$judge("sum(1:3)", NULL, list("stop('broken')", "0", "length(1:3)"))[c(1, 4)]
  }
  expect_equal(mistaken("3"), c("no", "3"))
  expect_equal(mistaken("x <- 0; x"), c("no", "2"))
  expect_equal(mistaken("5"), c("no", ""))
  expect_equal(mistaken("6"), c("yes", ""))
})

test_that("the author's own check decides", {
  forget_later()
  twice <- "twice <- function(x) 2 * x"
  check <- 'stopifnot("Try `twice(2)`." = twice(2) == 4)'
  expect_equal(judged(twice, checks = check), "yes")
  expect_equal(judged("twice <- function(x) x", checks = check), "Try `twice(2)`.")
  expect_equal(judged("twice <- function(x) stop('mine')", checks = check), "Your code stops with an error when it is checked: `mine`.")
  expect_equal(judged("NULL", checks = check)[1], "Your code doesn't define `twice`.")
  expect_equal(judged("1", checks = "stop('Think again.')"), "Think again.")
  expect_equal(judged("1", checks = "ask <- function(ok) if (!ok) stop('Not that.')\nask(result == 2)"), "Not that.")
  expect_equal(judged("1", checks = "log('a')")[1], "The check stopped with an error: `non-numeric argument to mathematical function`.")
})

test_that("a check can use the result, the output and the code", {
  forget_later()
  expect_equal(judged("cat('hi'); 5", checks = "result == 5 && grepl('hi', output) && grepl('cat', user_code)"), "yes")
  expect_equal(judged("5", checks = ".result == 6"), "no")
  expect_equal(judged("result <- 5", checks = "result == 5"), "yes")
  expect_equal(judged("5", checks = "list(correct = TRUE, message = 'Well done.')"), "Well done.")
  expect_equal(judged("5", checks = "if (result < 6) 'Too low.'"), "Too low.")
  expect_equal(judged("7", checks = "if (result < 6) 'Too low.'"), "yes")
})

test_that("nothing of a check stays behind", {
  forget_later()
  before <- grDevices::dev.list()
  judged("a <- 1; a", "b <- 1; plot(b); 1")
  expect_equal(grDevices::dev.list(), before)
  expect_equal(ls(.qwebr$environment_for("ex01")), "a")
  expect_equal(ls(globalenv()), character())
  expect_equal(sink.number(), 0)
})
