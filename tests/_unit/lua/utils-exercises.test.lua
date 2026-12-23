local tap = require("tap")
local utils = require("qwebr-utils")

tap.eq(utils.escapeForAttribute('say "<hi>"'), "say &quot;&lt;hi&gt;&quot;", "escape: safe inside an attribute")
tap.eq(utils.joinCode({ "a", "", "b", "  ", "" }), "a\n\nb", "code: without empty lines at the end")

-- helpFor
do
  local exercises = { ex01 = true, ["ex-hint"] = true }
  tap.eq(utils.helpFor("ex01-hint", exercises), { exercise = "ex01", kind = "hint", number = "" }, "help: a hint")
  tap.eq(utils.helpFor("ex01-hint-12", exercises), { exercise = "ex01", kind = "hint", number = "12" }, "help: a numbered hint")
  tap.eq(utils.helpFor("ex01-solution", exercises), { exercise = "ex01", kind = "solution", number = "" }, "help: a solution")
  tap.eq(utils.helpFor("ex01-check", exercises), { exercise = "ex01", kind = "check", number = "" }, "help: a check")
  tap.eq(utils.helpFor("ex01-mistake", exercises), { exercise = "ex01", kind = "mistake", number = "" }, "help: a mistake")
  tap.eq(utils.helpFor("ex01-mistake-2", exercises), { exercise = "ex01", kind = "mistake", number = "2" }, "help: a numbered mistake")
  tap.eq(utils.helpFor("ex01-setup", exercises), { exercise = "ex01", kind = "setup", number = "" }, "help: a setup")
  tap.eq(utils.helpFor("ex-hint-hint", exercises), { exercise = "ex-hint", kind = "hint", number = "" }, "help: the exercise may be called hint")
  for _, label in ipairs({ "ex01", "ex02-hint", "ex01-hints", "ex01-solution-2", "ex01-check-1", "ex01-setup-1", "hint", "" }) do
    tap.eq(utils.helpFor(label, exercises), nil, "help: not " .. label)
  end
end

-- findExercises
do
  local interactive = function(options)
    options.context = options.context or "interactive"
    options.exercise = options.exercise or ""
    options["builds-on"] = options["builds-on"] or ""
    return options
  end
  local cells = {
    interactive({ label = "ex01" }), interactive({ label = "ex01-hint-1" }), interactive({ label = "ex01-solution" }),
    interactive({ label = "prose" }),
    interactive({ label = "clamp" }), interactive({ label = "clamp-check" }),
    interactive({ label = "fit" }), interactive({ label = "fit-setup" }),
    interactive({ label = "next", ["builds-on"] = "fit" }),
    interactive({ label = "alone", exercise = "true" }),
    interactive({ label = "plot", exercise = "false" }), interactive({ label = "plot-hint" }),
    interactive({ label = "ex02" }), interactive({ label = "ex020-hint" }),
    interactive({ label = "data", context = "setup" }), interactive({ label = "data-hint" }),
    interactive({ label = "" }), interactive({ label = "-hint" }),
  }
  tap.eq(utils.findExercises(cells, { "prose-solution", "nothing-solution", "" }),
         { ex01 = true, prose = true, clamp = true, next = true, alone = true },
         "exercises: cells that help is named after, that say so, or that build on others")
  tap.eq(utils.findExercises({ interactive({ label = "", exercise = "true" }) }, {}), { [""] = true },
         "exercises: one without a label counts too, as the page needs its scripts")

  local exercises = { ex01 = true, [""] = true }
  local isExercise = function(options) return utils.isExercise(interactive(options), exercises) end
  tap.eq({ isExercise({ label = "ex01" }), isExercise({ label = "ex02" }), isExercise({ label = "ex02", exercise = "true" }) },
         { true, false, true }, "exercises: found by label or option")
  tap.eq({ isExercise({ label = "ex01", exercise = "false" }), isExercise({ label = "ex01", context = "setup" }), isExercise({ label = "" }) },
         { false, false, false }, "exercises: not against the author's word, nor others without a label")
end

-- startOf
do
  local cells = {
    load = { code = "prices <- 3" },
    ex01 = { exercise = true, code = "?", setup = "a = 1", solution = "b = a" },
    ex02 = { exercise = true, code = "?", solution = "c = b", buildsOn = "ex01" },
    ex03 = { exercise = true, code = "?", setup = "d = 1", buildsOn = "ex02" },
    ex04 = { exercise = true, code = "?", solution = "e = d", buildsOn = "ex03" },
    ex05 = { exercise = true, code = "?", buildsOn = "ex04" },
    ex06 = { exercise = true, code = "?", buildsOn = "load" },
    lost = { exercise = true, code = "?", setup = "e = 1", buildsOn = "nowhere" },
    left = { exercise = true, code = "?", solution = "l", buildsOn = "right" },
    right = { exercise = true, code = "?", solution = "r", buildsOn = "left" },
  }
  local start = function(label)
    local pieces, problem = utils.startOf(label, cells)
    local shown = {}
    for i, piece in ipairs(pieces) do shown[i] = piece.label .. ": " .. piece.code end
    return { table.concat(shown, ", "), problem }
  end
  tap.eq(start("load"), { "" }, "start: nothing")
  tap.eq(start("ex01"), { "ex01-setup: a = 1" }, "start: its setup")
  tap.eq(start("ex03"), { "ex01-setup: a = 1, ex01-solution: b = a, ex02-solution: c = b, ex03-setup: d = 1" }, "start: a chain, then its setup")
  tap.eq(start("ex06"), { "load: prices <- 3" }, "start: another cell")
  tap.eq(start("ex04"), { "ex01-setup: a = 1, ex01-solution: b = a, ex02-solution: c = b, ex03-setup: d = 1",
                          "The exercise `ex04` builds on `ex03`, which has no solution with code." }, "start: no solution to build on")
  tap.eq(start("ex05")[2], start("ex04")[2], "start: the same problem further down")
  tap.eq(start("lost"), { "lost-setup: e = 1", "The exercise `lost` builds on `nowhere`, but no cell has that label." }, "start: no such cell")
  tap.eq(start("left"), { "right-solution: r", "The exercise `right` builds on `left`, which builds on `right` itself." }, "start: a circle")
end
