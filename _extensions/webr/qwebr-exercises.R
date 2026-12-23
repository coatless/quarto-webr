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
  # have defined, unless it is to `go_on` where its last run ended.
  attempt <- function(code, label, envir = "", inherit = TRUE, go_on = FALSE) {
    env <- environment_for(envir)
    key <- paste(envir, label)
    if (!identical(env, globalenv()) && !go_on) start_over(env, key)
    before <- snapshot(env)
    on.exit(remember(env, key, before))
    run(code, envir, inherit)
  }
}, envir = .qwebr)
