test_that("a help page comes as HTML, with formulas that need no script", {
  page <- .qwebr$help_page("lm", "stats")
  expect_length(page, 1)
  expect_match(page, "<h2>Fitting Linear Models</h2>", fixed = TRUE)
  expect_match(page, "<h3>Arguments</h3>", fixed = TRUE)
  expect_no_match(page, "katex", fixed = TRUE)
  expect_match(.qwebr$help_page("Normal", "stats"), "<i>&mu;</i>", fixed = TRUE)
})

test_that("the names of topics can be anything", {
  expect_match(.qwebr$help_page("[", "base"), "<h2>Extract or Replace Parts of an Object</h2>", fixed = TRUE)
  expect_match(.qwebr$help_page("if", "base"), "<h2>Control Flow</h2>", fixed = TRUE)
})

test_that("a page that isn't there is empty", {
  expect_equal(.qwebr$help_page("nonesuch", "stats"), "")
  expect_equal(.qwebr$help_page("lm", "nonesuch"), "")
})

test_that("R searches only packages that have the topic", {
  packages <- path.package(c("stats", "graphics", "utils", "base"))
  with_topic <- function(topic) basename(.qwebr$with_topic(topic, packages))
  expect_equal(with_topic("lm"), "stats")
  expect_equal(with_topic("plot"), c("graphics", "base"))
  expect_equal(with_topic("%in%"), "base")
  expect_equal(with_topic("nonesuch"), character())
})

test_that("a package without a list of topics is searched", {
  package <- withr::local_tempdir()
  expect_equal(.qwebr$with_topic("lm", package), package)
})

test_that("help finds the same pages as before", {
  find <- function() lapply(c("lm", "plot", "[", "%in%", "nonesuch"), function(topic) as.character(utils::help((topic))))
  own <- utils:::index.search
  before <- find()
  .qwebr$search_less_help()
  withr::defer(.qwebr$replace_function("index.search", own, asNamespace("utils")))
  expect_false(identical(utils:::index.search, own))
  expect_equal(find(), before)
  expect_equal(lengths(before), c(1, 2, 1, 1, 0))
})
