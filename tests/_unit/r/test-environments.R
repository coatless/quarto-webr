# Run code in an environment of that name, and forget all variables after the test
in_place <- function(name, code, inherit = TRUE, frame = parent.frame()) {
  withr::defer({
    rm(list = ls(.qwebr$environments), envir = .qwebr$environments)
    rm(list = ls(globalenv()), envir = globalenv())
  }, frame)
  listen(.qwebr$run(code, name, inherit))$lines
}

test_that("an environment keeps its variables, and reads the shared ones", {
  in_place("", "x <- 1; y <- 2")
  expect_equal(in_place("one", "x <- x + y; x"), "[1] 3")
  expect_equal(in_place("one", "x"), "[1] 3")
  expect_equal(in_place("two", "x"), "[1] 1")
  expect_equal(in_place("global", "x"), "[1] 1")
})

test_that("functions find the variables next to them", {
  expect_equal(in_place("one", "n <- 0; up <- function() assign('n', n + 1, inherits = TRUE); up(); up(); n"), "[1] 2")
  expect_false(exists("n", globalenv(), inherits = FALSE))
})

test_that("a clean one knows the packages, but not the shared variables", {
  in_place("", "x <- 1")
  expect_error(in_place("clean", "x", inherit = FALSE), "object 'x' not found")
  expect_equal(in_place("clean", "median(1:3)", inherit = FALSE), "[1] 2")
  withr::defer(try(detach("package:tools"), silent = TRUE))
  expect_equal(in_place("clean", "library(tools)\ntoTitleCase('hi you')", inherit = FALSE), '[1] "Hi you"')
  # Whether it may read them can change from cell to cell.
  expect_equal(in_place("clean", "x"), "[1] 1")
})

test_that("methods and classes work in there", {
  s3 <- "print.fruit <- function(x, ...) cat('<fruit>\\n'); structure(1, class = 'fruit')"
  expect_equal(in_place("one", s3), "<fruit>")
  s4 <- "setClass('Shop', representation(n = 'numeric')); setMethod('show', 'Shop', function(object) cat('Shop', object@n, '\\n')); new('Shop', n = 2)"
  expect_equal(in_place("one", s4), "Shop 2 ")
  expect_equal(in_place("clean", s4, inherit = FALSE), "Shop 2 ")
  expect_length(ls(globalenv(), all.names = TRUE, pattern = "^\\.__"), 0)
})

test_that("setup cells prepare one without a word", {
  expect_equal(listen(.qwebr$set_up("start <- 10; start", "one"))$lines, character())
  expect_equal(in_place("one", "start"), "[1] 10")
})

test_that("the list says which environment a variable is in", {
  in_place("", "x <- 1")
  in_place("one", "x <- 5; cars <- mtcars[1:2, 1:2]")
  found <- matrix(.qwebr$variables(), nrow = 5)
  expect_equal(found[1, ], c("x", "cars", "x"))
  expect_equal(found[3, ], c("1", "2 rows \u00d7 2 columns", "5"))
  expect_equal(found[5, ], c("", "one", "one"))
  expect_equal(.qwebr$table_part("cars", 0, "one")[1:2], c("data.frame", "2 rows \u00d7 2 columns"))
  expect_equal(.qwebr$table_part("cars", 0), character())
})
