source(test_path("../../../_extensions/webr/qwebr-runtime.R"))
source(test_path("../../../_extensions/webr/qwebr-exercises.R"))

# Outside of webR, count the pages of whatever device is open.
pages <- new.env()
pages$count <- 0
for (hook in c("before.plot.new", "before.grid.newpage")) {
  setHook(hook, function(...) if (is.null(par("page")) || par("page")) pages$count <- pages$count + 1)
}
.qwebr$count_plots <- function() pages$count

# Forget all variables after the test
forget_later <- function(frame = parent.frame()) {
  withr::defer({
    rm(list = ls(.qwebr$environments), envir = .qwebr$environments)
    rm(list = ls(globalenv()), envir = globalenv())
    .qwebr$replaced <- list()
    .qwebr$prepared <- list()
    .qwebr$begun <- character()
  }, frame)
}

# Everything R prints while it evaluates `work`, in order, and the value of that
listen <- function(work) {
  con <- textConnection(NULL, "w", local = TRUE)
  depth <- sink.number()
  sink(con)
  sink(con, type = "message")
  withr::defer({
    while (sink.number() > depth) sink()
    sink(type = "message")
    close(con)
  })
  withr::local_pdf(NULL)
  withr::local_options(warn = 1)
  value <- withVisible(work)$value
  list(value = value, lines = gsub("\002qwebr:|\003", "", textConnectionValue(con)))
}
