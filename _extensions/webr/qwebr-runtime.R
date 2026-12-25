# What quarto-webr adds to R: one hidden object with everything the page calls.
# It is attached under a name of its own, the way editors add their tools, so
# readers don't meet it in `ls()` and `rm()` doesn't reach it.
attach(list(.qwebr = local({

  # Plots, help pages and widgets --------------------------------------------

  # webR hands these over apart from the text. So a mark in the output says where
  # one belongs, which `qwebrSortOutput()` in the page takes out again.

  # Function to count the plots that webR keeps
  count_plots <- function() length(webr::canvas_cache())

  # Where the marks go
  marks <- NULL

  # Function to leave a mark
  mark <- function(what, count) {
    try(cat("\002qwebr:", what, ":", count, "\003\n", sep = "", file = marks), silent = TRUE)
  }

  # Function to do `work` while everything that shows up leaves its mark
  with_marks <- function(work) {
    # Not `stderr()`, which the reader's code may send somewhere else
    marks <<- getConnection(sink.number("message"))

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

  # Function to replace a function of R's own, so that all code finds the new one
  replace_function <- function(name, value, env) {
    unlockBinding(name, env)
    assign(name, value, env)
    lockBinding(name, env)
  }

  # Function to leave out the packages that have no help on a topic. Their lists of
  # topics come with R, while the help of each is a download of its own.
  with_topic <- function(topic, paths) {
    has <- function(path) {
      topics <- file.path(path, "Meta", "Rd.rds")
      !file.exists(topics) || topic %in% unlist(readRDS(topics)$Aliases)
    }
    paths[vapply(paths, has, NA)]
  }

  # Function to have `?` and `help()` search no other packages
  search_less_help <- function() {
    search <- utils:::index.search
    replace_function("index.search", function(topic, paths, ...) search(topic, with_topic(topic, paths), ...), asNamespace("utils"))
  }

  # Function to get a help page as HTML, as the pager only gets its text. It is empty
  # if there is none, and has formulas that need no script.
  help_page <- function(topic, package) {
    tryCatch({
      file <- utils::help((topic), package = (package), help_type = "text")
      if (!length(file)) return("")
      page <- utils:::.getHelpFile(file)
      paste(utils::capture.output(tools::Rd2HTML(page, texmath = "")), collapse = "\n")
    }, error = function(e) "")
  }

  # Environments -------------------------------------------------------------

  # The environments that cells asked for with the `envir` option, by name
  environments <- new.env(parent = emptyenv())

  # Function to find the environment for a cell's `envir` option
  environment_for <- function(name = "") {
    if (name %in% c("", "global")) return(globalenv())
    if (is.null(environments[[name]])) assign(name, new_environment(), environments)
    environments[[name]]
  }

  # Function to make an environment to run code in
  new_environment <- function() {
    env <- new.env(parent = globalenv())
    # Classes and generics go where R finds this name, not to the shared variables.
    assign(".packageName", ".GlobalEnv", env)
    env
  }

  # Cells --------------------------------------------------------------------

  # Function to do what R does at its prompt: evaluate each expression in turn and
  # print what it gives, unless that is invisible or nothing is to `show`. Returns
  # the last value and whether it is visible.
  evaluate <- function(exprs, envir, inherit = TRUE, show = TRUE) {
    shown <- list(value = NULL, visible = FALSE)
    # The name `ei` shows in warnings, where readers of R's own know it from.
    for (ei in exprs) {
      # Packages are attached right behind the shared variables. So what comes
      # next to an environment that can't see those may change on the way.
      if (!identical(envir, globalenv()) && !is.na(inherit)) {
        parent.env(envir) <- if (inherit) globalenv() else parent.env(globalenv())
      }
      shown <- withVisible(eval(ei, envir))
      if (!shown$visible || !show) next
      # From inside the environment, where the reader's own methods are
      call <- if (isS4(shown$value)) quote(methods::show(value)) else quote(base::print(value))
      if (show_table(shown$value) || show_html(shown$value)) {
        if (!is.null(copy)) {
          text <- utils::capture.output(eval(call, list(value = shown$value), envir))
          # `cat()` and `writeLines()` would write to the page as well.
          writeBin(charToRaw(paste0(enc2utf8(text), "\n", collapse = "")), copy)
        }
      } else {
        eval(call, list(value = shown$value), envir)
      }
    }
    invisible(shown)
  }

  # Data frames in the output ------------------------------------------------

  # How the run in progress shows data frames, after Quarto's `df-print`, and what the
  # page needs for each that it has shown as a table. The same for results in HTML.
  showing <- list(df_print = "default", tables = list(), html = list())

  # Where a copy of the output goes, which has the text of these too
  copy <- NULL

  # Data frames of these classes print without any words of their own. Others do have
  # some, such as the result of `anova()`.
  plain_frames <- c("data.frame", "tbl_df", "tbl", "grouped_df", "rowwise_df", "spec_tbl_df", "data.table")

  # The most rows of one that the page gets
  frame_rows <- 1000

  # Function to have the page show a value as a table. Tells whether it does, as the
  # value has to print otherwise.
  show_table <- function(value) {
    if (!showing$df_print %in% c("kable", "paged")) return(FALSE)
    if (!is.data.frame(value) || !length(value) || !all(class(value) %in% plain_frames)) return(FALSE)
    # The reader's code may send its output elsewhere.
    if (sink.number() != asking$depth) return(FALSE)
    tryCatch({
      # The package's own way to be silent after `:=`
      if (inherits(value, "data.table") && !utils::getFromNamespace("shouldPrint", "data.table")(value)) return(TRUE)
      count <- length(showing$tables) + 1
      showing$tables[[count]] <<- part_of_table(value, 0, frame_rows)
      mark("table", count)
      TRUE
    }, error = function(cnd) FALSE)
  }

  # Function to hand over the table with that number, once
  shown_table <- function(number) {
    if (number > length(showing$tables)) return(character())
    fields <- showing$tables[[number]]
    showing$tables[[number]] <<- character()
    fields
  }

  # HTML in the output -------------------------------------------------------

  # Function to have the page show a value that is made for one, such as a {gt} table
  # or a widget. Tells whether it does, as the value has to print otherwise.
  show_html <- function(value) {
    if (is.null(oldClass(value)) || sink.number() != asking$depth) return(FALSE)
    tryCatch({
      html <- html_of(value)
      if (is.null(html)) return(FALSE)
      count <- length(showing$html) + 1
      showing$html[[count]] <<- html
      mark("html", count)
      TRUE
    }, error = function(cnd) FALSE)
  }

  # Function to hand over the HTML with that number, once
  shown_html <- function(number) {
    if (number > length(showing$html)) return(character())
    html <- showing$html[[number]]
    showing$html[[number]] <<- character()
    html
  }

  # Function to get the HTML of a value after how to show it: a plain "table" in the
  # looks of the page's own, a "part" of the page, or a "page" of its own for what
  # comes with scripts. Nothing for values that aren't made for a page.
  html_of <- function(value) {
    if (inherits(value, "knitr_kable")) {
      html <- switch(attr(value, "format"), html = paste(value, collapse = "\n"), pipe = pipe_table(value))
      # {kableExtra} brings looks of its own.
      return(if (!is.null(html)) c(if (inherits(value, "kableExtra")) "part" else "table", html))
    }
    if (inherits(value, "tinytable")) return(c("page", tinytable::save_tt(value, "html")))
    if (inherits(value, "flextable")) value <- flextable::htmltools_value(value)
    # A widget that doesn't say how wide it is would be 960 pixels, however wide the cell is.
    if (inherits(value, "htmlwidget") && is.null(value$sizingPolicy$defaultWidth)) value$sizingPolicy$defaultWidth <- "100%"
    if (inherits(value, c("gt_tbl", "gt_group", "htmlwidget"))) value <- htmltools::as.tags(value)
    if (!inherits(value, c("shiny.tag", "shiny.tag.list", "html"))) return(NULL)

    tags <- htmltools::renderTags(value)
    needs <- lapply(htmltools::resolveDependencies(tags$dependencies), read_dependency)
    head <- paste(c(unlist(needs), if (nzchar(tags$head)) tags$head), collapse = "\n")
    if (!grepl("<script", paste(head, tags$html))) return(c("part", paste0(head, if (nzchar(head)) "\n", tags$html)))
    # The body ends the head. Shiny adds its scripts to a page before the first end tag
    # of a head that it finds, so there can be none in here.
    c("page", paste0("<!DOCTYPE html><html><head><meta charset=\"utf-8\">", head, "<body>", tags$html, "</body></html>"))
  }

  # Function to write an HTML element. This code is in a script of the page, which the
  # end tag of a script would end if it were written out here.
  html_tag <- function(name, text = "", attributes = "") {
    paste0("<", name, attributes, ">", gsub(paste0("</", name), paste0("<\\/", name), text, fixed = TRUE), "</", name, ">")
  }

  # Function to get the styles and scripts of a dependency as HTML. The page can't
  # read R's files.
  read_dependency <- function(dependency) {
    folder <- dependency$src$file
    if (!is.null(folder) && !is.null(dependency$package)) folder <- system.file(folder, package = dependency$package)
    files <- function(part) unlist(lapply(dependency[[part]], function(file) if (is.list(file)) file$src else file))
    read <- function(file) paste(readLines(file.path(folder, file), warn = FALSE, encoding = "UTF-8"), collapse = "\n")
    style <- function(file) html_tag("style", read(file))
    script <- function(file) html_tag("script", read(file))
    if (is.null(folder)) {
      url <- function(file) paste0(dependency$src$href, "/", file)
      style <- function(file) sprintf("<link rel=\"stylesheet\" href=\"%s\">", url(file))
      script <- function(file) html_tag("script", attributes = sprintf(" src=\"%s\"", url(file)))
    }
    c(vapply(files("stylesheet"), style, ""), vapply(files("script"), script, ""), dependency$head)
  }

  # Function to turn the table that `knitr::kable()` writes as text into HTML
  pipe_table <- function(lines) {
    escape <- function(text) gsub("<", "&lt;", gsub("&(?!#124;)", "&amp;", text, perl = TRUE), fixed = TRUE)
    title <- sub("^Table: ", "", grep("^Table: ", lines, value = TRUE))
    rows <- strsplit(gsub("^[|]|[|]$", "", grep("^[|]", lines, value = TRUE)), "|", fixed = TRUE)
    align <- ifelse(grepl("^:.*:$", rows[[2]]), "center", ifelse(grepl(":$", rows[[2]]), "right", ""))
    cells <- function(row, tag) {
      row <- gsub("&#124;", "|", escape(trimws(row)), fixed = TRUE)
      paste0("<", tag, ifelse(align == "", "", sprintf(" style=\"text-align: %s;\"", align)), ">", row, "</", tag, ">", collapse = "")
    }
    paste0(
      "<table>", if (length(title)) paste0("<caption>", escape(title[1]), "</caption>"),
      "<thead><tr>", cells(rows[[1]], "th"), "</tr></thead>",
      "<tbody>", paste0("<tr>", vapply(rows[-(1:2)], cells, "", tag = "td"), "</tr>", collapse = ""), "</tbody></table>"
    )
  }

  # Questions ----------------------------------------------------------------

  # Where the run in progress prints, what readers have answered in it so far, and the
  # answers to give instead of asking anyone
  asking <- list(depth = 0, answers = character(), replay = NULL)

  # What follows a question in the output. The page puts the answer there.
  ask_mark <- "\002qwebr:ask:1\003"

  # Function to write text as JavaScript
  in_js <- function(text) {
    codes <- utf8ToInt(iconv(enc2utf8(text), "UTF-8", "UTF-8", sub = "?"))
    special <- codes < 32L | codes %in% c(34L, 92L, 0x2028L, 0x2029L)
    letters <- intToUtf8(codes, multiple = TRUE)
    letters[special] <- sprintf("\\u%04x", codes[special])
    paste0('"', paste(letters, collapse = ""), '"')
  }

  # Function to get what webR has kept of the run's output so far, as `eval_r()` of the
  # webr package has it. The lines are of R's internal kind of text, which only
  # `deparse()` can read.
  heard_by_webr <- function() {
    as_text <- function(x) if (is.character(x)) x else paste(deparse(x), collapse = "")
    for (frame in sys.frames()) {
      out <- get0("out", frame, inherits = FALSE)
      if (!is.list(out) || !all(c("stdout", "stderr", "vec", "n") %in% names(out))) next
      return(lapply(utils::head(out$vec, out$n), function(line) list(type = line$type, data = as_text(line$data))))
    }
    list()
  }

  # Function to have the page ask the reader, below the `output` so far. The answer
  # comes after a letter. Without one, the reader has stopped the code.
  ask_page <- function(question, output) {
    lines <- Filter(function(line) line$type %in% c("stdout", "stderr"), output)
    part <- function(name) in_js(paste(vapply(lines, function(line) line[[name]], ""), collapse = "\n"))
    reply <- webr::eval_js(paste0("qwebrAsk(", in_js(question), ", ", part("type"), ", ", part("data"), ")"), await = TRUE)
    Encoding(reply) <- "UTF-8"
    reply
  }

  # Function to ask a question. Returns nothing if there is nobody to answer it.
  ask <- function(question) {
    replay <- asking$replay
    # The reader's code may send its output elsewhere.
    visible <- sink.number() == asking$depth
    if (visible) cat(question, if (is.null(replay)) ask_mark, if (is.null(replay)) "\n", sep = "")
    if (is.null(replay)) {
      reply <- tryCatch(ask_page(question, if (visible) heard_by_webr() else list()), error = function(cnd) "nobody")
      if (reply == "") stop(structure(class = c("interrupt", "condition"), list(message = "", call = NULL)))
      answer <- if (startsWith(reply, "a")) substring(reply, 2)
    } else {
      if (!length(replay)) stop("Code that runs out of sight can't ask questions.", call. = FALSE)
      answer <- replay[1]
      asking$replay <<- replay[-1]
    }
    if (visible) cat(answer, "\n", sep = "")
    asking$answers <<- c(asking$answers, answer)
    answer
  }

  # Function to take the place of R's own, which has nobody to ask
  readline <- function(prompt = "") {
    answer <- ask(paste(as.character(prompt), collapse = ""))
    if (is.null(answer)) {
      message("Questions can't be answered here, so `readline()` returns an empty text.")
      return("")
    }
    gsub("^[ \t]+|[ \t]+$", "", answer)
  }

  # Function to take the place of R's own, which refuses if there is nobody to ask
  menu <- function(choices, graphics = FALSE, title = NULL) {
    choices <- as.character(choices)
    if (length(title) && nzchar(title[1])) cat(title[1], "\n")
    cat("", paste0(format(seq_along(choices)), ": ", choices), "", sep = "\n")
    repeat {
      answer <- ask("Selection: ")
      if (is.null(answer)) stop("Questions can't be answered here, but `menu()` needs an answer.")
      answer <- trimws(answer)
      chosen <- if (grepl("^[0-9]+$", answer)) as.integer(answer) else match(answer, choices)
      if (!is.na(chosen) && chosen <= length(choices)) return(chosen)
      cat("Enter an item from the menu, or 0 to exit\n")
    }
  }

  # Function to put these two where all code finds them
  ask_readers <- function() {
    replace_function("readline", readline, baseenv())
    replace_function("menu", menu, asNamespace("utils"))
    replace_function("menu", menu, as.environment("package:utils"))
  }

  # Function to run the code of a setup cell
  set_up <- function(code, envir = "", inherit = TRUE) {
    evaluate(parse(text = code), environment_for(envir), inherit, show = FALSE)
    invisible()
  }

  # Function to run the code of a cell and tell whether it was interrupted. That
  # way, an interrupt doesn't take along what the code has printed and plotted.
  # An environment of its own reads the shared one, unless it doesn't `inherit`.
  # What there is to do first goes into `start`, and code that gets to its end leaves
  # its last value to `done`.
  run <- function(code, envir = "", inherit = TRUE, df_print = "default", start = function() NULL, done = identity) {
    asking <<- list(depth = sink.number(), answers = character(), replay = NULL)
    showing <<- list(df_print = df_print, tables = list(), html = list())
    tryCatch({
      start()
      with_marks(done(evaluate(parse(text = code), environment_for(envir), inherit)))
      FALSE
    }, interrupt = function(cnd) TRUE)
  }

  # Variables ----------------------------------------------------------------

  # How many values the list shows of a variable, and how much of their text
  most_values <- 6
  most_text <- 80
  most_width <- 120

  # Function to put text on one line of at most `width` characters
  shorten <- function(text, width) {
    text <- gsub("[[:space:]]+", " ", paste(text, collapse = " "))
    if (nchar(text) > width) paste0(substr(text, 1, width - 3), "...") else text
  }

  # Function to name the type of a value
  type_of <- function(value) {
    type <- class(value)[1]
    if (type == "tbl_df") "tibble" else type
  }

  # Function to tell values that are worth listing one by one
  is_plain <- function(value) {
    is.atomic(value) || inherits(value, "POSIXt") || (is.list(value) && !is.object(value))
  }

  # Function to show the elements of a vector or list, each as short text
  show_each <- function(value) {
    if (is.factor(value)) return(as.character(value))
    vapply(seq_along(value), function(i) {
      if (is.list(value) && !inherits(value, "POSIXt")) return(show_nested(value[[i]]))
      one <- value[i]
      if (!is.character(one) || is.object(one) || is.na(one)) return(format(one)[1])
      if (nchar(one) >= most_text) one <- paste0(substr(one, 1, most_text - 4), "...")
      encodeString(one, quote = "\"")
    }, "")
  }

  # Function to show a value inside a list. Large ones only say what they are.
  show_nested <- function(value) {
    if (is.null(value)) return("NULL")
    few <- is.atomic(value) && is.null(dim(value)) && length(value) %in% 1:3
    if (!few) return(paste0("<", type_of(value), ">"))
    shown <- show_each(value)
    if (length(shown) == 1) shown else paste0("c(", paste(shown, collapse = ", "), ")")
  }

  # Function to show a vector or list by its first elements
  show_values <- function(value) {
    count <- length(value)
    if (is.null(value)) return("")
    if (!count) return("empty")
    first <- value[seq_len(min(count, most_values))]
    shown <- show_each(first)
    named <- !is.null(names(first)) & nzchar(as.character(names(first)))
    if (length(named)) shown <- paste0(ifelse(named, paste(names(first), "= "), ""), shown)
    text <- paste(shown, collapse = ", ")
    if (count <= most_values) return(text)
    paste0(count, if (is.list(value)) " items: " else " values: ", text, ", ...")
  }

  # Function to show the size of a table, matrix or array
  show_size <- function(size) {
    if (length(size) != 2) return(paste(size, collapse = " \u00d7 "))
    paste(size, paste0(c("row", "column"), ifelse(size == 1, "", "s")), collapse = " \u00d7 ")
  }

  # Function to show how much is in a list
  show_count <- function(count) paste(count, if (count == 1) "item" else "items")

  # Function to show with which arguments to call a function
  show_arguments <- function(f) {
    lines <- deparse(args(f))
    sub("^function ", "", trimws(shorten(lines[-length(lines)], Inf)))
  }

  # Function to show a value of any kind on one line
  show_value <- function(value) {
    if (is.function(value)) return(show_arguments(value))
    if (is.language(value)) return(deparse(value))
    if (length(dim(value)) > 1) return(show_size(dim(value)))
    if (is_plain(value)) return(show_values(value))
    if (!is.list(value)) return("")
    # Most models keep the call that made them.
    items <- unclass(value)
    if (is.call(items[["call"]])) deparse(items[["call"]]) else show_count(length(items))
  }

  # Function to describe a value by its type and a short version of it
  describe <- function(value) {
    text <- tryCatch(show_value(value), error = function(cnd) "")
    c(type = type_of(value), value = shorten(text, most_width))
  }

  # Function to tell how the page can open a value: as a "table", which long
  # vectors are too, as the "items" of a list, or not at all
  opens_as <- function(value) {
    if (is_table(value)) return("table")
    if (is.list(value) && !inherits(value, "POSIXt")) return(if (length(unclass(value))) "items" else "")
    is_vector <- (is.atomic(value) || inherits(value, "POSIXt")) && length(dim(value)) < 2
    if (is_vector && length(value) > most_values) "table" else ""
  }

  # Function to get what a list of values says about one: its type, a short
  # version of it and how it opens
  summarize <- function(value) c(describe(value), opens_as(value))

  # Function to list what the cells have defined. For each variable there are
  # its name, type and value, how the page can open it, and the name of its
  # environment if it isn't a shared one.
  variables <- function() {
    list_in <- function(env, envir) {
      names <- ls(env)
      lapply(names[order(tolower(names), names)], function(name) {
        # Looking at one of these would run code.
        if (bindingIsActive(as.name(name), env)) return(c(name, "active binding", "", "", envir))
        tryCatch(suppressWarnings(c(name, summarize(get(name, env)), envir)), error = function(cnd) c(name, "", "", "", envir))
      })
    }
    own <- lapply(ls(environments, all.names = TRUE), function(envir) list_in(environments[[envir]], envir))
    as.character(unlist(c(list_in(globalenv(), ""), own)))
  }

  # Function to get the code for item `i` of a list that `code` stands for
  code_of_item <- function(code, items, i) {
    name <- names(items)[i]
    if (length(name) && name %in% names(items)[-i]) name <- ""
    if (length(name) && !is.na(name) && nzchar(name)) {
      paste0(code, "$", deparse(as.name(name), backtick = TRUE))
    } else {
      paste0(code, "[[", i, "]]")
    }
  }

  # Function to get what the numbers in `path` lead to in a variable, and the code
  # for it. The value is NULL if it is gone.
  find_part <- function(name, path, envir) {
    env <- environment_for(envir)
    value <- if (name %in% ls(env, all.names = TRUE) && !bindingIsActive(as.name(name), env)) get(name, env)
    code <- deparse(as.name(name), backtick = TRUE)
    for (i in path) {
      if (opens_as(value) != "items") return(NULL)
      items <- unclass(value)
      if (i > length(items)) return(NULL)
      code <- code_of_item(code, items, i)
      value <- .subset2(items, i)
    }
    list(value = value, code = code)
  }

  # Function to get an open table as text that spreadsheets take, with a tab between
  # cells, in the order of the column `by` if it isn't 0. Gaps stay empty. With the
  # numbers of some `rows`, in that order, or of some `columns`, only those are in it.
  copy_table <- function(name, path = list(), envir = "", by = 0, down = FALSE, rows = list(), columns = list()) {
    value <- find_part(name, path, envir)$value
    if (opens_as(value) != "table") return(character())
    is_vector <- !is_table(value)
    size <- if (is_vector) c(length(value), 1) else dim(value)
    is_part <- length(rows) + length(columns) > 0
    titled <- !is_vector && !length(rows)
    shown <- if (length(rows)) unlist(rows) else seq_len(size[1])
    shown <- rows_in_order(value, shown, by, down, size[2])
    chosen <- if (length(columns)) unlist(columns) else seq_len(size[2])
    columns <- lapply(chosen, function(i) {
      column <- column_of(value, i)
      if (length(dim(column)) > 1) return(rep(show_nested(column), length(shown)))
      column <- column[shown]
      text <- if (is.list(column) && !inherits(column, "POSIXt")) vapply(column, show_nested, "") else as.character(column)
      ifelse(is.na(text), "", gsub("[\t\r\n]+", " ", text))
    })
    # Row names that only count the rows are left out.
    labels <- if (is_vector) names(value) else if (is.data.frame(value)) attr(value, "row.names") else rownames(value)
    names <- names_of_columns(value)
    titles <- if (is.null(names)) as.character(chosen) else names[chosen]
    if (is.character(labels) && !is_part) {
      columns <- c(list(labels[shown]), columns)
      titles <- c("", titles)
    }
    paste(c(if (titled) paste(titles, collapse = "\t"), do.call(paste, c(unname(columns), sep = "\t"))), collapse = "\n")
  }

  # Function to open a variable, or what is in it. The numbers in `path` lead
  # there: list(2, 1) is the first item of the second one. The page gets the part
  # that has the row or item `start`, counted from 0, and the rows of a table in
  # the order of the column `by` if it isn't 0. Before that come how it opens and
  # the code for it. There is nothing if it is gone or doesn't open any more.
  look_into <- function(name, path = list(), start = 0, envir = "", by = 0, down = FALSE) {
    found <- find_part(name, path, envir)
    value <- found$value
    code <- found$code
    kind <- opens_as(value)
    part <- switch(kind,
      table = part_of_table(value, start, table_rows, by, down, code),
      items = part_of_list(unclass(value), type_of(value), start, code)
    )
    if (is.null(part)) character() else c(kind, code, part)
  }

  # Function to get up to 100 items of a list. First come its type and size, how
  # many items it has, the first one and how many follow, then for each its name,
  # what `summarize()` says and the code for it.
  part_of_list <- function(items, type, start, code) {
    size <- length(items)
    start <- first_of(start, size, table_rows)
    shown <- start + seq_len(min(table_rows, size - start))
    parts <- lapply(shown, function(i) {
      name <- names(items)[i]
      if (is.null(name) || is.na(name) || !nzchar(name)) name <- paste0("[[", i, "]]")
      about <- tryCatch(suppressWarnings(summarize(.subset2(items, i))), error = function(cnd) c("", "", ""))
      c(name, about, code_of_item(code, items, i))
    })
    as.character(c(type, show_count(size), size, start, length(shown), unlist(parts)))
  }

  # Tables -------------------------------------------------------------------

  # How much of a table the page gets at a time
  table_rows <- 100
  table_columns <- 100
  table_text <- 200

  # Function to tell which values the page can show as a table
  is_table <- function(value) is.data.frame(value) || (is.matrix(value) && !is.list(value))

  # Function to show the cells of a column as text, numbers with the same decimals
  show_column <- function(column) {
    text <- if (is.list(column)) {
      vapply(column, show_nested, "")
    } else if (is.character(column) || is.factor(column)) {
      as.character(column)
    } else {
      trimws(format(column))
    }
    text <- ifelse(is.na(text), "NA", text)
    ifelse(nchar(text) > table_text, paste0(substr(text, 1, table_text - 3), "..."), text)
  }

  # Function to get a column of a table, which is all of a vector
  column_of <- function(value, i) {
    if (is.data.frame(value)) return(.subset2(value, i))
    if (is.matrix(value)) return(value[, i])
    if (inherits(value, "table")) as.vector(value) else value
  }

  # Function to put the rows of a column in order, up or `down`, gaps last
  order_of <- function(column, down) {
    if (is.list(column) && !inherits(column, "POSIXt")) column <- show_column(column)
    if (!is.character(column)) return(order(column, decreasing = down))
    order(tolower(column), column, decreasing = down)
  }

  # Function to put `rows` of a table with `columns` columns in the order of the
  # column `by`, if there is such a column. One that is a table itself has no order.
  rows_in_order <- function(value, rows, by, down, columns) {
    if (!by %in% seq_len(columns)) return(rows)
    sorted <- column_of(value, by)
    if (length(dim(sorted)) < 2) order_of(sorted, down)[rows] else rows
  }

  # Function to find where the part starts that has the row `start`
  first_of <- function(start, rows, most) min(max(start, 0), max(rows - 1, 0)) %/% most * most

  # Function to get the part of a table, or of a vector as a table with one
  # column, that has the row `start`, up to `most` rows.
  # First come its type, size, rows, columns, first row, and how many rows and
  # columns follow. Then the names and types of these columns, the names of the
  # rows and the cells, column by column. With the `code` for the table, the code
  # for its order, values, rows and columns comes last.
  part_of_table <- function(value, start, most, by = 0, down = FALSE, code = NULL) {
    is_vector <- !is_table(value)
    size <- if (is_vector) c(length(value), 1) else dim(value)
    start <- first_of(start, size[1], most)
    if (!by %in% seq_len(size[2])) by <- 0
    rows <- rows_in_order(value, start + seq_len(min(most, size[1] - start)), by, down, size[2])
    # By column, as each kind of data frame has its own idea of `[`
    columns <- lapply(seq_len(min(table_columns, size[2])), function(i) {
      column <- column_of(value, i)
      if (length(dim(column)) > 1) rep(list(column), length(rows)) else column[rows]
    })
    names <- if (is_vector) "value" else names_of_columns(value)[seq_along(columns)]
    if (is.null(names)) names <- as.character(seq_along(columns))
    labels <- if (is_vector) names(value) else if (is.data.frame(value)) row.names(value) else rownames(value)
    labels <- if (is.null(labels)) as.character(rows) else labels[rows]

    as.character(c(
      type_of(value), if (is_vector) paste(size[1], "values") else show_size(size), size, start, length(rows), length(columns),
      names, vapply(columns, type_of, ""), labels, unlist(lapply(columns, show_column)),
      if (!is.null(code)) {
        c(
          code_of_order(value, code, by, down), code_of_values(value, code, rows, length(columns)),
          code_around_row(value, code), code_of_columns(value, code, by, down, length(columns)),
          name_or_number(names_of_columns(value), seq_along(columns)), order_call(value, code, by, down)
        )
      }
    ))
  }

  # Function to get the names of the columns, if there are any. A vector has no
  # columns, and neither has a table of counts by one variable.
  names_of_columns <- function(value) if (is_table(value)) colnames(value)

  # Function to get the code for a column of the table or vector that `code` stands for
  code_of_column <- function(value, code, i) {
    if (is.data.frame(value)) return(code_of_item(code, unclass(value), i))
    if (is.matrix(value)) paste0(code, "[, ", name_or_number(colnames(value), i), "]") else code
  }

  # Function to get the names of rows or columns as code, or their numbers where
  # names don't tell them apart
  name_or_number <- function(names, i) {
    if (is.null(names) || anyNA(names) || anyDuplicated(names) || !all(nzchar(names))) return(as.character(i))
    encodeString(names[i], quote = '"')
  }

  # Function to get the call that gives the order of the column `by`, or nothing
  order_call <- function(value, code, by, down) {
    if (by < 1) return("")
    column <- column_of(value, by)
    if (is.list(column) || length(dim(column)) > 1) return("")
    key <- code_of_column(value, code, by)
    if (is.character(column)) {
      # Upper and lower case mix in what the page shows. Leave that out if the order is the same.
      shown <- order_of(column, down)
      if (!identical(order(column, decreasing = down), shown)) {
        mixed <- paste0("tolower(", key, ")")
        key <- if (identical(order(tolower(column), decreasing = down), shown)) mixed else paste0(mixed, ", ", key)
      }
    }
    paste0("order(", key, if (down) ", decreasing = TRUE", ")")
  }

  # Function to get the code that puts a table in the order of a column, or nothing
  code_of_order <- function(value, code, by, down) {
    if (!is_table(value)) return(if (by < 1) "" else code_of_columns(value, code, by, down, 1))
    call <- order_call(value, code, by, down)
    # A data frame with one column would turn into a vector.
    if (nzchar(call)) paste0(code, "[", call, ", ", if (ncol(value) == 1) ", drop = FALSE", "]") else ""
  }

  # Function to get the code for each column, in the order of the column `by`
  code_of_columns <- function(value, code, by, down, columns) {
    call <- order_call(value, code, by, down)
    vapply(seq_len(columns), function(i) {
      key <- code_of_column(value, code, i)
      if (by < 1) return(key)
      if (!nzchar(call)) return(key)
      column <- column_of(value, i)
      if (i == by && !is.character(column) && !anyNA(column)) {
        paste0("sort(", key, if (down) ", decreasing = TRUE", ")")
      } else if (is.matrix(value) || length(dim(column)) > 1) {
        paste0(code, "[", call, ", ", name_or_number(colnames(value), i), "]")
      } else {
        paste0(key, "[", call, "]")
      }
    }, "")
  }

  # Function to get what comes before and after a row in the code for it, or
  # nothing for a vector
  code_around_row <- function(value, code) {
    if (!is_table(value)) return(c("", ""))
    c(paste0(code, "["), if (ncol(value) == 1) ", , drop = FALSE]" else ", ]")
  }

  # Function to get what the code for a value is made of: the row in it for each of
  # `rows`, then what comes before and after that for each column
  code_of_values <- function(value, code, rows, columns) {
    # There may be no rows.
    is_name <- function(row) isTRUE(startsWith(row[1], '"'))
    i <- seq_len(columns)
    if (!is_table(value)) {
      row <- name_or_number(names(value), rows)
      around <- if (is_name(row)) c("[[", "]]") else c("[", "]")
      return(c(row, paste0(code, around[1]), around[2]))
    }
    # Row names that only count the rows have a negative number here.
    named <- if (is.data.frame(value)) .row_names_info(value) > 0 else !is.null(rownames(value))
    row <- name_or_number(if (named) rownames(value), rows)
    # Kinds of data frames differ in what `[row, column]` gives, so that is only for
    # row names, and for a column that is a table itself.
    by_name <- if (is.data.frame(value) && !is_name(row)) {
      vapply(i, function(i) length(dim(column_of(value, i))) < 2, NA)
    } else {
      rep(FALSE, columns)
    }
    before <- ifelse(by_name, vapply(i, function(i) code_of_column(value, code, i), ""), code)
    after <- ifelse(by_name, "]", paste0(", ", name_or_number(colnames(value), i), "]"))
    c(row, paste0(before, "["), after)
  }

  environment()
}, envir = new.env(parent = baseenv()))), name = "tools:quarto-webr", warn.conflicts = FALSE)
