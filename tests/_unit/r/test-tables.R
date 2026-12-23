# The part of a table that the page gets, as named pieces
part_of <- function(value, start = 0) {
  assign("shown", value, globalenv())
  withr::defer(rm("shown", envir = globalenv()))
  part <- .qwebr$table_part("shown", start)
  numbers <- as.integer(part[3:7])
  rows <- numbers[4]
  columns <- numbers[5]
  rest <- part[-(1:7)]
  list(
    type = part[1], size = part[2], numbers = numbers,
    names = rest[seq_len(columns)], types = rest[columns + seq_len(columns)],
    labels = rest[2 * columns + seq_len(rows)],
    cells = matrix(rest[-seq_len(2 * columns + rows)], nrow = rows)
  )
}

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
  expect_equal(.qwebr$table_part("shown"), character())
  assign("shown", 1, globalenv())
  withr::defer(rm("shown", envir = globalenv()))
  expect_equal(.qwebr$table_part("shown"), character())
  expect_equal(.qwebr$table_part("mtcars"), character())
})
