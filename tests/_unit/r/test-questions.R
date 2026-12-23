# Stand in for readers who give these answers, and note what they saw
readers_answer <- function(..., frame = parent.frame()) {
  answers <- c(...)
  seen <- new.env()
  own <- list(readline = base::readline, menu = utils::menu, ask_page = .qwebr$ask_page)
  .qwebr$ask_page <- function(question, output) {
    seen$questions <- c(seen$questions, question)
    seen$output <- output
    answers[length(seen$questions)]
  }
  .qwebr$ask_readers()
  withr::defer({
    readline <- .qwebr$readline
    menu <- .qwebr$menu
    .qwebr$readline <- own$readline
    .qwebr$menu <- own$menu
    .qwebr$ask_readers()
    .qwebr$readline <- readline
    .qwebr$menu <- menu
    .qwebr$ask_page <- own$ask_page
  }, frame)
  seen
}
run <- function(code, ...) listen(.qwebr$run(code, ...))
judged <- function(code, solution, ...) {
  listen(.qwebr$attempt(code, "ex01", "ex01", TRUE, FALSE, TRUE))
  .qwebr$judge(solution, ...)
}

test_that("readline() asks the reader, and leaves both the question and the answer", {
  forget_later()
  seen <- readers_answer("a Ada ", "a")
  expect_equal(run("name <- readline('Name? ')\ncat('Hi,', name, '\\n')")$lines, c("Name? ask:1", " Ada ", "Hi, Ada "))
  expect_equal(run("base::readline()")$lines, c("ask:1", "", '[1] ""'))
  expect_equal(seen$questions, c("Name? ", ""))
})

test_that("menu() asks until it gets an item, by number or by name", {
  forget_later()
  readers_answer("a3", "atea", "a2", "a0")
  menu <- c("", "1: tea", "2: cake", "", "Selection: ask:1")
  expect_equal(
    run("menu(c('tea', 'cake'), title = 'Which?')")$lines,
    c("Which? ", menu, "3", "Enter an item from the menu, or 0 to exit", "Selection: ask:1", "tea", "[1] 1")
  )
  expect_equal(run("utils::menu(c('tea', 'cake'))")$lines, c(menu, "2", "[1] 2"))
  expect_equal(run("menu(c('tea', 'cake'))")$lines, c(menu, "0", "[1] 0"))
})

test_that("a reader who stops the code instead interrupts it", {
  forget_later()
  readers_answer("", "")
  expect_true(run("x <- 1\nreadline('Name? ')\nx <- 2")$value)
  expect_equal(get("x", globalenv()), 1)
  expect_equal(tail(run("tryCatch(readline(), interrupt = function(cnd) 'caught')")$lines, 1), '[1] "caught"')
})

test_that("without anyone to ask, readline() returns nothing and menu() fails", {
  forget_later()
  readers_answer(rep("nobody", 2))
  expect_message(lines <- run("readline('Name? ')")$lines, "Questions can't be answered here", fixed = TRUE)
  expect_equal(lines, c("Name? ask:1", "", '[1] ""'))
  expect_error(run("menu('tea')"), "`menu()` needs an answer", fixed = TRUE)
})

test_that("a question whose output goes elsewhere leaves nothing on the page", {
  forget_later()
  seen <- readers_answer("aAda")
  expect_equal(run("x <- capture.output(name <- readline('Name? '))\nc(x, name)")$lines, '[1] "Ada"')
  expect_equal(list(seen$questions, seen$output), list("Name? ", list()))
})

test_that("the page gets what webR has kept so far, whatever kind of text it is", {
  out <- list(stdout = 1, stderr = 2, n = 2L, vec = list(
    list(type = "stdout", data = 'say "hi" \\'),
    list(type = "stderr", data = as.name("note")),
    NULL
  ))
  expect_equal(.qwebr$heard_by_webr(), list(list(type = "stdout", data = 'say "hi" \\'), list(type = "stderr", data = "note")))
})

test_that("any text makes it into JavaScript", {
  expect_equal(.qwebr$in_js('a "b" \\ \n</script> é'), '"a \\u0022b\\u0022 \\u005c \\u000a</script> é"')
  expect_equal(.qwebr$in_js(""), '""')
})

test_that("a solution gets the answers that the reader's code got", {
  forget_later()
  readers_answer("a4", "a4", "a4")
  code <- "x <- as.numeric(readline('Number? ')); x * 2"
  expect_equal(judged(code, "2 * as.numeric(readline('A number, please: '))")[1], "yes")
  expect_equal(judged(code, "3 * as.numeric(readline())")[1], "no")
  twice <- judged(code, "as.numeric(readline()) + as.numeric(readline())")
  expect_equal(twice[1], "")
  expect_match(twice[3], "Code that runs out of sight can't ask questions.", fixed = TRUE)
})

test_that("a check sees the output without the marks, and a setup can't ask", {
  forget_later()
  readers_answer("aAda")
  listen(.qwebr$attempt("cat('Hi', readline('Name? '))", "ex01", "ex01", TRUE, FALSE, TRUE))
  expect_equal(.qwebr$last_attempt$printed, "Name? Ada\nHi Ada")
  expect_error(listen(.qwebr$attempt("1", "ex02", "ex02", TRUE, FALSE, FALSE, list("readline()"))), "can't ask questions")
})
