# Run code and get what the page gets for each result that shows as HTML: how to
# show it, and the HTML
run <- function(code) listen(.qwebr$run(code))$lines
shown <- function(i = 1) .qwebr$shown_html(i)

test_that("a kable shows as a table", {
  forget_later()
  lines <- c("", "", "Table: Two & more", "", "|name  |  n|", "|:-----|--:|", "|a < b |  1|", "|c&#124;d |  2|")
  assign("k", structure(lines, class = "knitr_kable", format = "pipe"), globalenv())
  expect_equal(run("cat('one\n'); k; 'end'"), c("one", "html:1", '[1] "end"'))
  expect_equal(shown(), c("table", paste0(
    "<table><caption>Two &amp; more</caption><thead><tr><th>name</th><th style=\"text-align: right;\">n</th></tr></thead>",
    "<tbody><tr><td>a &lt; b</td><td style=\"text-align: right;\">1</td></tr>",
    "<tr><td>c|d</td><td style=\"text-align: right;\">2</td></tr></tbody></table>"
  )))
  expect_equal(shown(), character(), "nobody asks twice")
})

test_that("a kable of knitr's does so too, and one in HTML stays as it is", {
  skip_if_not_installed("knitr")
  forget_later()
  expect_equal(run("knitr::kable(head(mtcars[1:2], 2))"), "html:1")
  expect_match(shown()[2], "<th></th><th style=\"text-align: right;\">mpg</th>", fixed = TRUE)
  run("knitr::kable(data.frame(a = 1), format = 'html')")
  expect_match(shown()[2], "^<table>")
  expect_match(run("knitr::kable(data.frame(a = 1), format = 'latex')"), "tabular", all = FALSE)
})

test_that("the R code doesn't end the script that it is in", {
  for (file in list.files(test_path("../../../_extensions/webr"), "[.]R$", full.names = TRUE)) {
    expect_no_match(readLines(file), "</script", fixed = TRUE)
  }
})

test_that("tags show on the page itself unless they need scripts", {
  skip_if_not_installed("htmltools")
  forget_later()
  expect_equal(run("htmltools::HTML('<b>bold</b>')"), "html:1")
  expect_equal(shown(), c("part", "<b>bold</b>"))
  run("htmltools::tags$b('bold')")
  expect_equal(shown(), c("part", "<b>bold</b>"))
  run("htmltools::tagList(htmltools::tags$p('a'), htmltools::tags$script('let b = 1'))")
  page <- shown()
  expect_equal(page[1], "page")
  expect_match(page[2], "^<!DOCTYPE html>.*<p>a</p>.*let b = 1")
})

test_that("what a value depends on comes along", {
  skip_if_not_installed("htmltools")
  forget_later()
  folder <- withr::local_tempdir()
  writeLines("b { color: red }", file.path(folder, "a.css"))
  writeLines("let c = '</script>'", file.path(folder, "a.js"))
  needs <- function(...) htmltools::attachDependencies(htmltools::tags$b("x"), htmltools::htmlDependency("a", "1", folder, ...))
  assign("styled", needs(stylesheet = "a.css"), globalenv())
  assign("scripted", needs(stylesheet = "a.css", script = "a.js"), globalenv())
  run("styled; scripted")
  expect_equal(shown(1), c("part", "<style>b { color: red }</style>\n<b>x</b>"))
  expect_equal(shown(2)[1], "page")
  run("scripted")
  expect_match(shown()[2], "<script>let c = '<\\/script>'</script>", fixed = TRUE)
})

test_that("gt tables show on the page, and widgets in a page of their own", {
  skip_if_not_installed("gt")
  skip_if_not_installed("DT")
  forget_later()
  expect_equal(run("gt::gt(data.frame(a = 1:2)); DT::datatable(data.frame(a = 1:2))"), c("html:1", "html:2"))
  expect_equal(shown(1)[1], "part")
  page <- shown(2)
  expect_equal(page[1], "page")
  expect_match(page[2], "class=\"datatables html-widget")
  expect_match(page[2], "HTMLWidgets.widget", fixed = TRUE)
})

test_that("a widget is as wide as its cell unless it has a width of its own", {
  skip_if_not_installed("htmlwidgets")
  forget_later()
  run("htmlwidgets::createWidget('chart', list(), package = 'htmlwidgets')")
  expect_match(shown()[2], "width:100%;height:500px", fixed = TRUE)
  run("htmlwidgets::createWidget('chart', list(), width = 300, package = 'htmlwidgets')")
  expect_match(shown()[2], "width:300px", fixed = TRUE)
})

test_that("what goes elsewhere, or can't become HTML, prints", {
  forget_later()
  file <- withr::local_tempfile()
  assign("k", structure(c("|a |", "|:--|", "|1 |"), class = "knitr_kable", format = "pipe"), globalenv())
  registerS3method("print", "knitr_kable", function(x, ...) cat(x, sep = "\n"))
  run(sprintf("sink('%s'); k; sink()", file))
  expect_equal(readLines(file), c("|a |", "|:--|", "|1 |"))
  registerS3method("print", "gt_tbl", function(x, ...) cat("as text\n"))
  expect_equal(run("structure(list(), class = 'gt_tbl')"), "as text")
})
