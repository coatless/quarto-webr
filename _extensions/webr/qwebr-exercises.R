# What quarto-webr adds to R on pages with exercises. It goes next to the functions
# in qwebr-runtime.R.
local({

  # A fresh start for each run -----------------------------------------------

  # What the runs of each exercise have put into its environment: for each name
  # what was there before, and what the exercise left. An empty list stands for
  # nothing, and any other holds the value.
  replaced <- list()

  # Function to list the variables of an environment by name, each in a list
  snapshot <- function(env) {
    names <- setdiff(ls(env, all.names = TRUE), c(".packageName", ".Random.seed"))
    # Looking at an active binding would run code.
    names <- Filter(function(name) !bindingIsActive(as.name(name), env), names)
    sapply(names, function(name) tryCatch(list(get(name, env)), error = function(cnd) list()), simplify = FALSE)
  }

  # Function to look up a name in a list that may not have it
  value_in <- function(values, name) if (name %in% names(values)) values[[name]] else list()

  # Function to note what a run has changed since `before`
  remember <- function(env, key, before) {
    after <- snapshot(env)
    changes <- replaced[[key]]
    for (name in union(names(before), names(after))) {
      old <- value_in(before, name)
      new <- value_in(after, name)
      if (identical(old, new)) next
      known <- value_in(changes, name)
      if (length(known) && identical(known$left, old)) old <- known$old
      changes[[name]] <- list(old = old, left = new)
    }
    replaced[[key]] <<- changes
  }

  # Function to undo what earlier runs of the exercise defined, such as `sum <- 0`
  start_over <- function(env, key) {
    now <- snapshot(env)
    changes <- replaced[[key]]
    for (name in names(changes)) {
      # Unless another cell has changed it since
      if (!identical(value_in(now, name), changes[[name]]$left)) next
      old <- changes[[name]]$old
      if (length(old)) assign(name, old[[1]], env) else suppressWarnings(rm(list = name, envir = env))
    }
    replaced[[key]] <<- NULL
  }

  # Function to run the code of the exercise `label`. It starts from what other cells
  # have defined, unless it is to `go_on` where its last run ended. Afterwards,
  # `judge()` can `check` the answer.
  attempt <- function(code, label, envir = "", inherit = TRUE, go_on = FALSE, check = FALSE) {
    env <- environment_for(envir)
    key <- paste(envir, label)
    if (check || !identical(env, globalenv()) && !go_on) start_over(env, key)
    before <- snapshot(env)
    on.exit(remember(env, key, before))
    last_attempt <<- NULL
    if (!check) return(run(code, envir, inherit))
    seed <- random_state()
    with_copy(function(heard) run(code, envir, inherit, done = function(last) {
      last_attempt <<- c(last, printed = heard(), list(code = code, env = env, inherit = inherit, before = before, seed = seed))
    }))
  }

  # Comparing answers --------------------------------------------------------

  # Function to give up on a comparison. Some values are only equal to themselves,
  # such as a plot.
  cannot_compare <- function() {
    stop(structure(class = c("qwebr_cannot_compare", "error", "condition"), list(message = "no way to compare", call = NULL)))
  }

  # How far apart two numbers may be and still count as the same
  relative_tolerance <- 1e-8
  absolute_tolerance <- 1e-12

  # What the attributes of a value say about how it was made, not what it is
  unimportant <- c(".Environment", "srcref", "srcfile", "wholeSrcref", "names", "dim", "dimnames", "row.names", "class", "groups", "tzone")

  # Function to name the kind of a value, for those that may stand in for each other
  kind_of <- function(value) {
    if (is.data.frame(value)) return("data.frame")
    if (is.numeric(value) && !is.object(value)) return("numeric")
    type_of(value)
  }

  # Function to compare names, which only matter if the solution has some
  same_names <- function(mine, right) is.null(right) || identical(as.character(mine), as.character(right))

  # Function to compare the elements of two vectors, give or take rounding
  same_elements <- function(mine, right) {
    if (length(mine) != length(right)) return(FALSE)
    mine <- as.vector(mine)
    right <- as.vector(right)
    if (is.numeric(right) || is.complex(right)) {
      close <- abs(mine - right) <= relative_tolerance * abs(right) + absolute_tolerance
      close <- (is.na(mine) & is.na(right)) | (!is.na(close) & close) | (!is.na(mine) & !is.na(right) & mine == right)
      return(all(close))
    }
    identical(is.na(mine), is.na(right)) && all(mine == right, na.rm = TRUE)
  }

  # Function to compare two data frames, whichever package made them
  same_table <- function(mine, right) {
    if (!identical(dim(mine), dim(right)) || !identical(names(mine), names(right))) return(FALSE)
    # Numbers for the rows depend on how the rows were chosen.
    labels <- lapply(list(mine, right), function(table) attr(table, "row.names"))
    if (all(vapply(labels, is.character, NA)) && !identical(labels[[1]], labels[[2]])) return(FALSE)
    all(vapply(seq_along(right), function(i) same(.subset2(mine, i), .subset2(right, i)), NA))
  }

  # Function to tell whether two values are the same as far as a reader would care
  same <- function(mine, right) {
    if (identical(mine, right)) return(TRUE)
    if (is.function(right)) {
      alike <- is.function(mine) && identical(formals(mine), formals(right)) &&
        identical(utils::removeSource(as_closure(mine)), utils::removeSource(as_closure(right)), ignore.environment = TRUE, ignore.bytecode = TRUE)
      return(alike || cannot_compare())
    }
    if (kind_of(mine) != kind_of(right)) return(FALSE)
    if (is.null(right)) return(TRUE)
    if (is.data.frame(right)) return(same_table(mine, right))
    if (is.language(right)) return(identical(deparse(mine), deparse(right)))
    if (is.environment(right) || typeof(right) %in% c("externalptr", "weakref", "bytecode")) cannot_compare()
    if (is.factor(right)) return(identical(levels(mine), levels(right)) && same_elements(as.character(mine), as.character(right)))

    if (!identical(dim(mine), dim(right)) || !same_names(names(mine), names(right))) return(FALSE)
    if (!is.null(dimnames(right)) && !identical(unname(dimnames(mine)), unname(dimnames(right)))) return(FALSE)
    if (is.list(right)) {
      # The call that made a model shows how the reader got there.
      keep <- if (is.object(right)) !names(right) %in% c("call", "data.name") else TRUE
      if (is.null(names(right)) || !is.object(right)) keep <- rep(TRUE, length(right))
      mine_items <- unclass(mine)
      right_items <- unclass(right)
      if (length(mine_items) != length(right_items)) return(FALSE)
      if (!all(vapply(which(keep), function(i) same(mine_items[[i]], right_items[[i]]), NA))) return(FALSE)
    } else if (is.atomic(right)) {
      if (!same_elements(unclass(mine), unclass(right))) return(FALSE)
    }
    # What is left, such as the units of a time difference or the slots of an object
    more <- setdiff(names(attributes(right)), unimportant)
    all(vapply(more, function(name) same(attr(mine, name, exact = TRUE), attr(right, name, exact = TRUE)), NA))
  }

  # Function to have a closure to compare, as `sum` and its like aren't one
  as_closure <- function(f) if (is.primitive(f)) function(...) NULL else f

  # Function to say how much there is of a value
  size_of <- function(value) {
    if (length(dim(value)) > 1) return(show_size(dim(value)))
    count <- length(value)
    paste0(count, if (is.list(value)) " item" else " value", if (count == 1) "" else "s")
  }

  # Function to compare text without spaces and capital letters
  squash <- function(text) tolower(gsub("[[:space:]]+", "", paste(text, collapse = "\n")))

  almost <- "Almost. Check the spaces and capital letters."

  # Function to say how a wrong value differs from the right one, without giving it away
  difference <- function(mine, right, subject) {
    if (kind_of(mine) != kind_of(right)) {
      return(paste0(subject, " is of type `", type_of(mine), "`, but it should be `", type_of(right), "`."))
    }
    if (is.character(right) && identical(squash(mine), squash(right))) return(almost)
    if (size_of(mine) != size_of(right)) {
      return(paste0(subject, " has ", size_of(mine), ", but it should have ", size_of(right), "."))
    }
    if (is.data.frame(right) && !identical(names(mine), names(right))) {
      return(paste(subject, "doesn't have the right columns."))
    }
    bare <- function(value) if (is.atomic(value) && !is.object(value)) as.vector(value)
    if (is.atomic(right) && !is.object(right) && same(unname(bare(mine)), unname(bare(right)))) {
      return(paste(subject, "has the right values, but not the right names."))
    }
    paste(subject, "doesn't match the solution.")
  }

  # Checking an exercise -----------------------------------------------------

  unchecked <- "This answer can't be checked automatically. Compare it with the solution."

  # What the last run of an exercise came to, if it is to be checked
  last_attempt <- NULL

  # Function to do `work` while `heard()` keeps a copy of what it prints
  with_copy <- function(work, split = TRUE) {
    con <- rawConnection(raw(), "w")
    depth <- sink.number()
    sink(con, split = split)
    on.exit({
      while (sink.number() > depth) sink()
      close(con)
    })
    heard <- function() {
      text <- rawToChar(rawConnectionValue(con))
      Encoding(text) <- "UTF-8"
      text
    }
    work(heard)
  }

  # Function to get the state of the random numbers, which makes it one if there is none
  random_state <- function() {
    if (!exists(".Random.seed", globalenv(), inherits = FALSE)) stats::runif(1)
    get(".Random.seed", globalenv(), inherits = FALSE)
  }

  # Function to make an environment that starts where the reader's code did
  same_start <- function(from) {
    env <- new.env(parent = globalenv())
    assign(".packageName", ".GlobalEnv", env)
    for (name in names(from$before)) {
      value <- from$before[[name]]
      if (!length(value)) next
      # Functions from there use the variables next to them.
      if (is.function(value[[1]]) && identical(environment(value[[1]]), from$env)) environment(value[[1]]) <- env
      assign(name, value[[1]], env)
    }
    env
  }

  # Function to run code of the author's without a trace on the page. It draws the
  # same random numbers as the reader's code did.
  out_of_sight <- function(code, env, from) {
    now <- random_state()
    device <- grDevices::dev.cur()
    grDevices::pdf(NULL)
    on.exit({
      grDevices::dev.off()
      if (device > 1) grDevices::dev.set(device)
      assign(".Random.seed", now, globalenv())
    })
    assign(".Random.seed", from$seed, globalenv())
    with_copy(split = FALSE, function(heard) {
      last <- suppressWarnings(suppressMessages(evaluate(parse(text = code, keep.source = FALSE), env, from$inherit)))
      c(last, printed = heard())
    })
  }

  # Function to find the variable that the last assignment in the code changes. It
  # holds the answer of code that shows nothing.
  answer_name <- function(exprs) {
    for (expr in rev(as.list(exprs))) {
      if (!is.call(expr) || !deparse(expr[[1]])[1] %in% c("<-", "=", "<<-")) next
      # A function has to be called to see what it does.
      if (is.call(expr[[3]]) && identical(expr[[3]][[1]], quote(`function`))) cannot_compare()
      target <- expr[[2]]
      while (is.call(target)) target <- target[[2]]
      return(as.character(target))
    }
    cannot_compare()
  }

  # Function to show a value the way the page does
  printed_value <- function(value) with_copy(split = FALSE, function(heard) { print(value); heard() })

  # Function to compare printed text without what nobody sees
  same_text <- function(mine, right) {
    tidy <- function(text) gsub("^\n+|\n+$", "", gsub("[ \t]+(\n|$)", "\\1", text))
    tidy(mine) == tidy(right)
  }

  # Function to say how the reader's answer differs from what the author's `code`
  # gives. Nothing if it is the same.
  compare <- function(code) {
    from <- last_attempt
    exprs <- parse(text = code, keep.source = FALSE)
    if (identical(as.list(parse(text = from$code, keep.source = FALSE)), as.list(exprs))) return(NULL)
    env <- same_start(from)
    right <- out_of_sight(code, env, from)

    if (right$visible) {
      if (from$visible) {
        return(if (!same(from$value, right$value)) difference(from$value, right$value, "Your answer"))
      }
      if (squash(from$printed) == "") return("Your code doesn't show an answer. Put it on the last line.")
      return(misprint(from$printed, printed_value(right$value)))
    }
    if (squash(right$printed) != "") {
      if (squash(from$printed) == "") return("Your code doesn't print anything.")
      return(misprint(from$printed, right$printed))
    }
    name <- answer_name(exprs)
    if (!exists(name, from$env, inherits = FALSE)) return(paste0("Your code doesn't define `", name, "`."))
    mine <- get(name, from$env)
    right <- get(name, env)
    if (!same(mine, right)) difference(mine, right, paste0("`", name, "`"))
  }

  # Function to compare what two pieces of code print
  misprint <- function(mine, right) {
    if (same_text(mine, right)) return(NULL)
    if (squash(mine) == squash(right)) almost else "What your code prints doesn't match the solution."
  }

  # Function to let the author's code decide. It sees what the reader's code has left.
  examine <- function(checks) {
    from <- last_attempt
    env <- new.env(parent = from$env)
    given <- list(result = if (from$visible) from$value, output = from$printed, user_code = from$code)
    # Without a last value, `result` may be a variable of the reader's.
    if (!from$visible && exists("result", from$env, inherits = FALSE)) given$result <- NULL
    for (name in names(given)) {
      assign(name, given[[name]], env)
      # As learnr and quarto-live call them
      assign(paste0(".", name), given[[name]], env)
    }

    origin <- NULL
    outcome <- tryCatch(
      withCallingHandlers(out_of_sight(checks, env, c(from[c("seed")], inherit = NA)), error = function(cnd) {
        if (is.null(origin)) origin <<- whose_error(lapply(seq_len(sys.nframe()), sys.function), from$env, env)
      }),
      error = identity
    )
    if (inherits(outcome, "error")) {
      message <- conditionMessage(outcome)
      if (origin == "check") return(verdict(FALSE, message))
      missing <- regmatches(message, regexec("object '(.+)' not found|could not find function \"(.+)\"", message))[[1]]
      quoted <- paste0("`", gsub("`", "'", message), "`")
      if (origin == "reader") return(verdict(FALSE, paste0("Your code stops with an error when it is checked: ", quoted, ".")))
      if (length(missing)) return(verdict(FALSE, paste0("Your code doesn't define `", paste(missing[-1], collapse = ""), "`."), message))
      return(verdict(NA, paste0("The check stopped with an error: ", quoted, "."), message))
    }
    value <- outcome$value
    if (is.list(value) && "correct" %in% names(value)) return(verdict(isTRUE(value$correct), as.character(c(value$message, ""))[1]))
    if (is.character(value) && outcome$visible) return(verdict(FALSE, paste(value, collapse = " ")))
    verdict(!is.logical(value) || isTRUE(all(value)))
  }

  # Function to tell who stopped a check: the author on purpose, a function of the
  # `reader`'s, or neither
  whose_error <- function(functions, reader, author) {
    if (any(vapply(functions, function(f) identical(environment(f), reader), NA))) return("reader")
    stops <- which(vapply(functions, identical, NA, base::stop))
    if (!length(stops)) return("")
    caller <- functions[[max(stops) - 1]]
    # Code outside of any function runs in R's internal version of `eval()`.
    if (is.primitive(caller) || identical(caller, base::stopifnot) || identical(environment(caller), author)) "check" else ""
  }

  # Function to pass a verdict on to the page: whether the answer is correct, if that
  # can be told, what to say, details for the author, and which mistake it is
  verdict <- function(correct, message = "", detail = "", mistake = "") {
    c(if (is.na(correct)) "" else if (correct) "yes" else "no", message, detail, mistake)
  }

  # Function to tell whether the last attempt is correct. The author's `checks` decide,
  # or else the `solution`. A wrong answer may be one of the `mistakes`.
  judge <- function(solution = NULL, checks = NULL, mistakes = list()) {
    if (is.null(last_attempt)) return(character())
    if (!is.null(checks)) return(examine(checks))
    wrong <- tryCatch(compare(solution), qwebr_cannot_compare = identity, error = identity)
    if (inherits(wrong, "error")) {
      return(verdict(NA, unchecked, if (!inherits(wrong, "qwebr_cannot_compare")) conditionMessage(wrong) else ""))
    }
    if (is.null(wrong)) return(verdict(TRUE))
    detail <- ""
    for (i in seq_along(mistakes)) {
      found <- tryCatch(is.null(compare(mistakes[[i]])), qwebr_cannot_compare = function(cnd) FALSE, error = identity)
      if (isTRUE(found)) return(verdict(FALSE, wrong, detail, i))
      if (inherits(found, "error")) detail <- conditionMessage(found)
    }
    verdict(FALSE, wrong, detail)
  }
}, envir = .qwebr)
