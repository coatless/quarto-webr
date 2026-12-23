test_that("results print by themselves, and assignments do not", {
  withr::defer(rm("prices", envir = globalenv()))
  heard <- listen(.qwebr$run("prices <- c(3, 5)\nprices\ninvisible(4)"))
  expect_equal(heard$lines, "[1] 3 5")
  expect_false(heard$value)
  expect_equal(get("prices", globalenv()), c(3, 5))
})

test_that("plots leave a mark where they start", {
  heard <- listen(.qwebr$run('print("Hi")\nplot(1:3)\nprint("Mid")\nlines(1:3)\ngrid::grid.newpage()\nprint("End")'))
  expect_equal(heard$lines, c('[1] "Hi"', "plot:1", '[1] "Mid"', "plot:2", '[1] "End"'))
})

test_that("two plots side by side count as one", {
  heard <- listen(.qwebr$run("par(mfrow = c(1, 2))\nplot(1)\nplot(2)\nplot(3)"))
  expect_equal(heard$lines, c("plot:1", "plot:1", "plot:2"))
})

test_that("marks stay out of what the code captures", {
  withr::defer(rm("kept", envir = globalenv()))
  heard <- listen(.qwebr$run('kept <- capture.output({ print("a"); plot(1); cat("b\\n", file = stderr()) })\nkept'))
  expect_equal(heard$lines, c("plot:1", "b", '[1] "[1] \\"a\\""'))
})

test_that("help pages and widgets leave a mark, and still show", {
  shown <- new.env()
  withr::local_options(viewer = function(url, ...) shown$url <- url, pager = NULL)
  viewer <- getOption("viewer")
  heard <- listen(.qwebr$run('getOption("viewer")("map.html")\ncat("Done\\n")'))
  expect_equal(heard$lines[c(1, length(heard$lines))], c("viewer:1", "Done"))
  expect_equal(shown$url, "map.html")
  expect_identical(getOption("viewer"), viewer)
})

test_that("a run leaves only what the code itself changed", {
  withr::local_options(viewer = NULL)
  withr::defer(setHook("plot.new", NULL, "replace"))
  try(listen(.qwebr$run("stop('no')")), silent = TRUE)
  expect_length(getHook("plot.new"), 0)
  listen(.qwebr$run('setHook("plot.new", function() NULL); options(viewer = identity)'))
  expect_length(getHook("plot.new"), 1)
  expect_identical(getOption("viewer"), identity)
})

test_that("an interrupt keeps what came before it", {
  heard <- listen(.qwebr$run('print("a")\nsignalCondition(structure(class = c("interrupt", "condition"), list()))\nprint("b")'))
  expect_true(heard$value)
  expect_equal(heard$lines, '[1] "a"')
})

test_that("the reader's own functions do not get in the way", {
  withr::defer(rm("cat", "options", "length", envir = globalenv()))
  heard <- listen(.qwebr$run('cat <- options <- length <- function(...) stop("mine")\nplot(1)\nprint("fine")'))
  expect_equal(heard$lines, c("plot:1", '[1] "fine"'))
})

test_that("nothing of it shows among the reader's variables", {
  expect_true("tools:quarto-webr" %in% search())
  expect_false(".qwebr" %in% ls(globalenv(), all.names = TRUE))
  expect_equal(ls("tools:quarto-webr"), character())
})
