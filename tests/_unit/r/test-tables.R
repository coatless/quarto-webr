# The part of a table that the page gets, as named pieces
part_of <- function(value, start = 0, ...) {
  assign("shown", value, globalenv())
  withr::defer(rm("shown", envir = globalenv()))
  found <- .qwebr$look_into("shown", list(), start, "", ...)
  expect_equal(found[1:2], c("table", "shown"))
  part <- found[-(1:2)]
  numbers <- as.integer(part[3:7])
  rows <- numbers[4]
  columns <- numbers[5]
  rest <- part[-(1:7)]
  cells <- rest[-seq_len(2 * columns + rows)]
  how <- cells[-seq_len(rows * columns)]
  list(
    type = part[1], size = part[2], numbers = numbers,
    names = rest[seq_len(columns)], types = rest[columns + seq_len(columns)],
    labels = rest[2 * columns + seq_len(rows)],
    cells = matrix(cells[seq_len(rows * columns)], nrow = rows),
    # The code for the order, then what the code for rows, values and columns is made of
    order = how[1], row = how[1 + seq_len(rows)],
    before = how[1 + rows + seq_len(columns)], after = how[1 + rows + columns + seq_len(columns)],
    around = how[1 + rows + 2 * columns + 1:2], columns = how[3 + rows + 2 * columns + seq_len(columns)],
    refs = how[3 + rows + 3 * columns + seq_len(columns)], call = how[4 + rows + 4 * columns]
  )
}

value_code <- function(part, i, j) paste0(part$before[j], part$row[i], part$after[j])
row_code <- function(part, i) paste0(part$around[1], part$row[i], part$around[2])

test_that("a data frame comes with its names, types and rows", {
  part <- part_of(head(mtcars[, 1:2], 2))
  expect_equal(part$type, "data.frame")
  expect_equal(part$size, "2 rows \u00d7 2 columns")
  expect_equal(part$numbers, c(2, 2, 0, 2, 2))
  expect_equal(part$names, c("mpg", "cyl"))
  expect_equal(part$types, c("numeric", "numeric"))
  expect_equal(part$labels, c("Mazda RX4", "Mazda RX4 Wag"))
  expect_equal(part$cells, matrix(c("21", "21", "6", "6"), 2))
})

test_that("cells show as R prints them", {
  part <- part_of(data.frame(
    n = c(1.5, NA), t = c("a <b>", NA), f = factor(c("low", NA)), d = as.Date(c("2026-12-24", NA)),
    l = I(list(1:2, mtcars)), x = c(strrep("x", 300), "")
  ))
  expect_equal(part$types, c("numeric", "character", "factor", "Date", "AsIs", "character"))
  expect_equal(part$cells[1, 1:5], c("1.5", "a <b>", "low", "2026-12-24", "c(1, 2)"))
  expect_equal(part$cells[2, 1:5], c("NA", "NA", "NA", "NA", "<data.frame>"))
  expect_equal(nchar(part$cells[1, 6]), 200)
})

test_that("long and wide tables come in parts", {
  long <- data.frame(n = 1:250)
  expect_equal(part_of(long)$numbers, c(250, 1, 0, 100, 1))
  last <- part_of(long, 200)
  expect_equal(last$numbers, c(250, 1, 200, 50, 1))
  expect_equal(last$labels[1], "201")
  expect_equal(last$cells[1], "201")
  # The page may ask for rows that are gone by now.
  expect_equal(part_of(long, 900)$numbers[3], 200)
  expect_equal(part_of(long, 199)$numbers[3], 100)
  expect_equal(part_of(as.data.frame(matrix(0, 1, 300)))$numbers, c(1, 300, 0, 1, 100))
})

test_that("a column sorts all rows, which keep their names", {
  long <- data.frame(n = c(3, 1, NA, 2), t = c("b", "C", "a", NA), row.names = c("w", "x", "y", "z"))
  expect_equal(part_of(long, 0, 1)$labels, c("x", "z", "w", "y"))
  expect_equal(part_of(long, 0, 1, TRUE)$labels, c("w", "z", "x", "y"))
  # Upper and lower case together
  expect_equal(part_of(long, 0, 2)$labels, c("y", "w", "x", "z"))
  expect_equal(part_of(long, 0, 2, TRUE)$labels, c("x", "w", "y", "z"))
  many <- part_of(data.frame(n = 250:1), 100, 1)
  expect_equal(c(many$cells[1], many$labels[1]), c("101", "150"))
})

test_that("each kind of column sorts by its values", {
  mixed <- data.frame(
    f = factor(c("low", "high", "mid"), c("low", "mid", "high")), d = as.Date(c("2026-12-24", "2025-01-01", "2026-02-03")),
    l = I(list("b", 1:20, "a")), b = c(TRUE, FALSE, TRUE)
  )
  mixed$time <- as.POSIXlt(mixed$d)
  order_of <- function(by) as.integer(part_of(mixed, 0, by)$labels)
  expect_equal(lapply(1:4, order_of), list(c(1, 3, 2), c(2, 3, 1), c(3, 1, 2), c(2, 1, 3)))
  # The rows of a table in a table all look the same.
  mixed$inner <- mtcars[1:3, 1:2]
  expect_equal(order_of(6), 1:3)
  # A column that is gone by now
  expect_equal(order_of(9), 1:3)
  expect_equal(part_of(matrix(c(2, 1, 3, 4), 2), 0, 1)$cells[, 2], c("4", "3"))
  expect_equal(part_of(matrix(c(2, 1), dimnames = list(c("r", "s"), "c")), 0, 1)$labels, c("s", "r"))
})

test_that("matrices open too, with numbers where they have no names", {
  part <- part_of(matrix(c(1, 2, 3, 4.5), 2))
  expect_equal(part$type, "matrix")
  expect_equal(part$names, c("1", "2"))
  expect_equal(part$labels, c("1", "2"))
  expect_equal(part$cells[, 2], c("3.0", "4.5"))
  expect_equal(part_of(matrix("a", dimnames = list("r", "c")))$names, "c")
})

test_that("empty tables and tables in tables do no harm", {
  expect_equal(part_of(data.frame())$numbers, c(0, 0, 0, 0, 0))
  expect_equal(part_of(mtcars[0, 1:2])$names, c("mpg", "cyl"))
  nested <- data.frame(a = 1:2)
  nested$b <- mtcars[1:2, 1:2]
  expect_equal(part_of(nested)$cells[, 2], c("<data.frame>", "<data.frame>"))
})

test_that("there is nothing for what is gone or no table", {
  expect_equal(.qwebr$look_into("shown"), character())
  assign("shown", 1, globalenv())
  withr::defer(rm("shown", envir = globalenv()))
  expect_equal(.qwebr$look_into("shown"), character())
  expect_equal(.qwebr$look_into("mtcars"), character())
})

test_that("a data frame comes with the code for what is in it", {
  part <- part_of(cars)
  expect_equal(c(part$order, part$call), c("", ""))
  expect_equal(value_code(part, 3, 2), "shown$dist[3]")
  expect_equal(row_code(part, 3), "shown[3, ]")
  expect_equal(part$columns, c("shown$speed", "shown$dist"))
  expect_equal(part$refs, c('"speed"', '"dist"'))
  sorted <- part_of(cars, 0, 2, TRUE)
  expect_equal(sorted$order, "shown[order(shown$dist, decreasing = TRUE), ]")
  expect_equal(sorted$columns, c("shown$speed[order(shown$dist, decreasing = TRUE)]", "sort(shown$dist, decreasing = TRUE)"))
  expect_equal(value_code(sorted, 1, 1), "shown$speed[49]")
  named <- part_of(mtcars)
  expect_equal(value_code(named, 1, 2), 'shown["Mazda RX4", "cyl"]')
  expect_equal(row_code(named, 1), 'shown["Mazda RX4", ]')
  expect_equal(row_code(part_of(data.frame(a = 1:2)), 2), "shown[2, , drop = FALSE]")
})

test_that("other tables and vectors come with theirs", {
  plain <- part_of(matrix(1:4, 2), 0, 1, TRUE)
  expect_equal(value_code(plain, 1, 2), "shown[2, 2]")
  expect_equal(plain$order, "shown[order(shown[, 1], decreasing = TRUE), ]")
  # Names that don't tell columns apart
  twice <- data.frame(1:2, 3:4)
  names(twice) <- c("a", "a")
  expect_equal(part_of(twice)$columns, c("shown[[1]]", "shown[[2]]"))
  odd <- part_of(data.frame(`my col` = 1:2, check.names = FALSE))
  expect_equal(c(odd$columns, odd$refs), c("shown$`my col`", '"my col"'))
  values <- part_of(c(5, 3, 9, 1, 7, 2, 8), 0, 1)
  expect_equal(values$order, "sort(shown)")
  expect_equal(value_code(values, 1, 1), "shown[4]")
  expect_equal(value_code(part_of(table(letters)), 2, 1), 'shown[["b"]]')
})

test_that("the code gives what the table shows", {
  gaps <- data.frame(n = c(3, NA, 1, 3), t = c("b", "A", NA, "a"), row.names = c("w", "x", "y", "z"))
  named <- matrix(c(3, 1, 2, 6, 5, 4), 3, dimnames = list(c("x", "y", "z"), c("p", "q")))
  for (value in list(cars, iris, gaps, named, unname(named))) {
    column <- function(from, j) if (is.data.frame(from)) from[[j]] else from[, j]
    assign("shown", value, globalenv())
    for (by in seq_len(ncol(value))) for (down in c(FALSE, TRUE)) {
      part <- part_of(value, 0, by, down)
      assign("shown", value, globalenv())
      run <- function(code) eval(parse(text = code), globalenv())
      rows <- seq_along(part$row)
      for (j in seq_len(ncol(value))) {
        shown <- part$cells[, j]
        expect_equal(.qwebr$show_column(unname(column(run(part$order), j)))[rows], shown)
        # Sorting a column alone leaves its gaps out.
        expect_equal(.qwebr$show_column(unname(run(part$columns[j])))[rows], shown)
        expect_equal(unname(run(value_code(part, 1, j))), unname(column(run(part$order), j)[1]))
        expect_equal(unname(run(row_code(part, 1))[[j]]), unname(column(run(part$order), j)[1]))
      }
    }
  }
  rm("shown", envir = globalenv())
})

test_that("tables copy as spreadsheets take them", {
  copy <- function(value, ...) {
    assign("shown", value, globalenv())
    withr::defer(rm("shown", envir = globalenv()))
    .qwebr$copy_table("shown", ...)
  }
  plain <- data.frame(n = c(3, 2), t = c("x\ty\nz", NA))
  expect_equal(copy(plain), "n\tt\n3\tx y z\n2\t")
  expect_equal(copy(plain, by = 1), "n\tt\n2\t\n3\tx y z")
  expect_equal(copy(plain, columns = list(1)), "n\n3\n2")
  expect_equal(copy(plain, rows = list(2)), "2\t")
  expect_equal(copy(plain, by = 1, rows = list(1), columns = list(1)), "2")
  # Row names only come along if they say something.
  expect_equal(copy(mtcars[1:2, 1:2]), "\tmpg\tcyl\nMazda RX4\t21\t6\nMazda RX4 Wag\t21\t6")
  expect_equal(copy(matrix(1:4, 2)), "1\t2\n1\t3\n2\t4")
  expect_equal(copy(c(5, 3, 9, 1, 7, 2, 8), rows = list(1, 2)), "5\n3")
  expect_equal(copy(table(c("b", letters[1:7]))), "a\t1\nb\t2\nc\t1\nd\t1\ne\t1\nf\t1\ng\t1")
  expect_equal(copy(mtcars[0, 1:2]), "\tmpg\tcyl")
  expect_equal(copy(1), character())
  expect_equal(.qwebr$copy_table("gone"), character())
})
