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
    return options
  end
  local cells = {
    interactive({ label = "ex01" }), interactive({ label = "ex01-hint-1" }), interactive({ label = "ex01-solution" }),
    interactive({ label = "prose" }),
    interactive({ label = "clamp" }), interactive({ label = "clamp-check" }),
    interactive({ label = "fit" }), interactive({ label = "fit-setup" }),
    interactive({ label = "alone", exercise = "true" }),
    interactive({ label = "plot", exercise = "false" }), interactive({ label = "plot-hint" }),
    interactive({ label = "ex02" }), interactive({ label = "ex020-hint" }),
    interactive({ label = "data", context = "setup" }), interactive({ label = "data-hint" }),
    interactive({ label = "" }), interactive({ label = "-hint" }),
  }
  tap.eq(utils.findExercises(cells, { "prose-solution", "nothing-solution", "" }),
         { ex01 = true, prose = true, clamp = true, alone = true },
         "exercises: cells that help is named after, or that say so")
  tap.eq(utils.findExercises({ interactive({ label = "", exercise = "true" }) }, {}), { [""] = true },
         "exercises: one without a label counts too, as the page needs its scripts")

  local exercises = { ex01 = true, [""] = true }
  local isExercise = function(options) return utils.isExercise(interactive(options), exercises) end
  tap.eq({ isExercise({ label = "ex01" }), isExercise({ label = "ex02" }), isExercise({ label = "ex02", exercise = "true" }) },
         { true, false, true }, "exercises: found by label or option")
  tap.eq({ isExercise({ label = "ex01", exercise = "false" }), isExercise({ label = "ex01", context = "setup" }), isExercise({ label = "" }) },
         { false, false, false }, "exercises: not against the author's word, nor others without a label")
end
