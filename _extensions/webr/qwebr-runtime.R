# What quarto-webr adds to R: one hidden object with everything the page calls.
# It is attached under a name of its own, the way editors add their tools, so
# readers don't meet it in `ls()` and `rm()` doesn't reach it.
attach(list(.qwebr = local({

  # Plots, help pages and widgets --------------------------------------------

  # webR hands these over apart from the text. So a mark in the output says where
  # one belongs, which `qwebrSortOutput()` in the page takes out again.

  # Function to count the plots that webR keeps
  count_plots <- function() length(webr::canvas_cache())

  # Function to do `work` while everything that shows up leaves its mark
  with_marks <- function(work) {
    # Not `stderr()`, which the reader's code may send somewhere else
    con <- getConnection(sink.number("message"))
    mark <- function(what, count) {
      try(cat("\002qwebr:", what, ":", count, "\003\n", sep = "", file = con), silent = TRUE)
    }

    # Plots say how many there are so far, as not every drawing is a new one.
    before <- count_plots()
    new_page <- function(...) mark("plot", count_plots() - before)
    hooks <- c("plot.new", "grid.newpage")
    for (hook in hooks) setHook(hook, new_page)
    on.exit(for (hook in hooks) {
      setHook(hook, Filter(function(f) !identical(f, new_page), getHook(hook)), "replace")
    })

    shows <- lapply(c(pager = "pager", viewer = "viewer"), function(what) {
      show <- getOption(what)
      if (is.function(show)) function(...) { mark(what, 1); show(...) }
    })
    shows <- Filter(is.function, shows)
    old <- options(shows)
    on.exit(for (what in names(shows)) {
      if (identical(getOption(what), shows[[what]])) options(old[what])
    }, add = TRUE)

    force(work)
  }

  # Cells --------------------------------------------------------------------

  # Function to run the code of a cell and tell whether it was interrupted. That
  # way, an interrupt doesn't take along what the code has printed and plotted.
  run <- function(code) {
    with_marks(tryCatch({
      # The call webR itself makes to print each result
      withAutoprint(parse(text = code), local = globalenv(), echo = FALSE, evaluated = TRUE)
      FALSE
    }, interrupt = function(cnd) TRUE))
  }

  environment()
}, envir = new.env(parent = baseenv()))), name = "tools:quarto-webr", warn.conflicts = FALSE)
