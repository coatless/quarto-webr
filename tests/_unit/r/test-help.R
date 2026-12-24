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
