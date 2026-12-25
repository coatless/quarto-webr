local tap = require("tap")
local utils = require("qwebr-utils")

-- buildDefaultCellOptions
local defaults = utils.buildDefaultCellOptions(false)
tap.eq(defaults["context"], "interactive", "defaults: context")
tap.eq(defaults["fig-alt"], "", "defaults: no description for plots")
tap.eq(defaults["editor-font-scale"], "1", "defaults: font scale for html")
tap.eq(utils.buildDefaultCellOptions(true)["editor-font-scale"], "0.5",
       "defaults: font scale for revealjs")
local first = utils.buildDefaultCellOptions(false)
first["context"] = "mutated"
tap.eq(utils.buildDefaultCellOptions(false)["context"], "interactive",
       "defaults: each call returns a fresh table")

-- convertMetaChannelTypeToWebROption
tap.eq(utils.convertMetaChannelTypeToWebROption("automatic"), "ChannelType.Automatic", "channel: automatic")
tap.eq(utils.convertMetaChannelTypeToWebROption("shared-array-buffer"), "ChannelType.SharedArrayBuffer", "channel: sab")
tap.eq(utils.convertMetaChannelTypeToWebROption("service-worker"), "ChannelType.Automatic", "channel: sw, which webR no longer has")
tap.eq(utils.convertMetaChannelTypeToWebROption("post-message"), "ChannelType.PostMessage", "channel: postmessage")
tap.eq(utils.convertMetaChannelTypeToWebROption(0), "ChannelType.Automatic", "channel: integer 0")
tap.eq(utils.convertMetaChannelTypeToWebROption(3), "ChannelType.PostMessage", "channel: integer 3")
tap.eq(utils.convertMetaChannelTypeToWebROption("nonsense"), "ChannelType.Automatic", "channel: unknown falls back")
-- Spec 9.2: the filter stringifies metadata, so `channel-type: 3` and
-- `channel-type: '3'` both arrive as the string "3".
tap.eq(utils.convertMetaChannelTypeToWebROption("0"), "ChannelType.Automatic", "channel: string '0'")
tap.eq(utils.convertMetaChannelTypeToWebROption("1"), "ChannelType.SharedArrayBuffer", "channel: string '1'")
tap.eq(utils.convertMetaChannelTypeToWebROption("2"), "ChannelType.Automatic", "channel: string '2', which was sw")
tap.eq(utils.convertMetaChannelTypeToWebROption("3"), "ChannelType.PostMessage", "channel: string '3'")
tap.eq(utils.convertMetaChannelTypeToWebROption("4"), "ChannelType.Automatic", "channel: unknown number falls back")

-- mergeCellOptions
local merged = utils.mergeCellOptions({ context = "interactive", dpi = 72 }, { context = "setup" })
tap.eq(merged["context"], "setup", "merge: local overrides default")
tap.eq(merged["dpi"], 72, "merge: untouched default survives")
tap.eq(utils.mergeCellOptions({ a = 1 }, { unknown = "x" })["unknown"], "x",
       "merge: unknown keys pass through")
-- Spec 9.1: only a matched pair of surrounding quotes is removed.
tap.eq(utils.mergeCellOptions({}, { label = '"quoted"' })["label"], "quoted",
       "merge: surrounding double quotes are stripped")
tap.eq(utils.mergeCellOptions({}, { label = "'quoted'" })["label"], "quoted",
       "merge: surrounding single quotes are stripped")
tap.eq(utils.mergeCellOptions({}, { label = "It's here" })["label"], "It's here",
       "merge: interior apostrophe is kept")
tap.eq(utils.mergeCellOptions({}, { ["fig-cap"] = "\"Tukey's test\"" })["fig-cap"], "Tukey's test",
       "merge: apostrophe inside a double-quoted value is kept")
tap.eq(utils.mergeCellOptions({}, { ["fig-cap"] = "'Say \"hi\"'" })["fig-cap"], 'Say "hi"',
       "merge: double quotes inside a single-quoted value are kept")
tap.eq(utils.mergeCellOptions({}, { label = "\"mismatched'" })["label"], "\"mismatched'",
       "merge: mismatched quotes are left alone")
tap.eq(utils.mergeCellOptions({}, { label = '"' })["label"], '"',
       "merge: a lone quote is left alone")

-- resolveCellDefaults
local function resolve(options, counter)
  local cell = { context = "interactive", label = "", autorun = "", envir = "", inherit = "true" }
  for key, value in pairs(options) do cell[key] = value end
  return utils.resolveCellDefaults(cell, counter or 1)
end
tap.eq(resolve({}, 4)["label"], "unnamed-chunk-4", "defaults: a label from the position")
tap.eq(resolve({})["autorun"], "false", "defaults: interactive cells wait for the reader")
tap.eq(resolve({ context = "setup" })["autorun"], "true", "defaults: other cells run by themselves")
tap.eq(resolve({ autorun = "true" })["autorun"], "true", "defaults: the author's choice stays")
tap.eq(resolve({})["envir"], "", "defaults: cells share their variables")
tap.eq(resolve({ label = "clean", inherit = "false" })["envir"], "clean", "defaults: a clean cell has an environment of its own")
tap.eq(resolve({ inherit = "false", envir = "shop" })["envir"], "shop", "defaults: clean cells can share one")
local quoted = function(value) return utils.mergeCellOptions({}, { message = value })["message"] end
tap.eq(quoted([["Say \"hi\" to `a\\b`."]]), [[Say "hi" to `a\b`.]], "merge: escapes in double quotes")
tap.eq(quoted([['It''s "two".']]), [[It's "two".]], "merge: escapes in single quotes")
tap.eq(resolve({ label = "ex01", exercise = "true" })["envir"], "ex01", "defaults: an exercise has an environment of its own")
tap.eq(resolve({ label = "ex01", exercise = "true", envir = "global" })["envir"], "global", "defaults: unless it shares one")

-- extractCodeBlockOptions
local code, options = utils.extractCodeBlockOptions(
  { text = "#| context: setup\n#| autorun: false\n1 + 1" }, defaults)
tap.eq(options["context"], "setup", "extract: parses an option")
tap.eq(options["autorun"], "false", "extract: parses a second option")
tap.eq(code[1], "1 + 1", "extract: option lines removed from code")

tap.eq(select(2, utils.extractCodeBlockOptions({ text = "#|context: setup\n1" }, defaults))["context"],
       "setup", "extract: no space after #| still parses")

tap.eq(select(2, utils.extractCodeBlockOptions(
         { text = "#| base-url: https://webr.r-wasm.org/v0.6.0/\n1" }, defaults))["base-url"],
       "https://webr.r-wasm.org/v0.6.0/", "extract: colons inside values survive")

local keptCode = utils.extractCodeBlockOptions({ text = "# a normal comment\n1 + 1" }, defaults)
tap.eq(keptCode[1], "# a normal comment", "extract: ordinary comments stay in the code")

-- KNOWN BUG (spec 9.3): the `([^\r\n]*)[\r\n]?` gmatch matches the empty string
-- between a CR and its LF, so every CRLF pair emits a spurious blank line.
-- `removeEmptyLinesUntilContent` hides it at the top of a cell but not in the
-- middle. Recorded, not fixed.
local lfCode = utils.extractCodeBlockOptions({ text = "1 + 1\n2 + 2" }, defaults)
tap.eq(lfCode, { "1 + 1", "2 + 2" }, "extract: LF separates lines cleanly")
local crlfCode = utils.extractCodeBlockOptions({ text = "1 + 1\r\n2 + 2" }, defaults)
tap.eq(crlfCode, { "1 + 1", "", "2 + 2" },
       "extract: KNOWN BUG CRLF injects a blank line between every pair of lines")
-- The leading-blank stripper masks the same bug when the CRLF follows an
-- option line, which is why this only shows up mid-cell.
local crlfAfterOption = utils.extractCodeBlockOptions({ text = "#| context: setup\r\n1 + 1" }, defaults)
tap.eq(crlfAfterOption, { "1 + 1" },
       "extract: CRLF after an option line is masked by the blank-line stripper")

local blanks = utils.extractCodeBlockOptions({ text = "#| context: setup\n\n\n1 + 1" }, defaults)
tap.eq(blanks[1], "1 + 1", "extract: leading blank lines are stripped")

tap.eq(select(2, utils.extractCodeBlockOptions({ text = "1 + 1" }, defaults))["context"],
       "interactive", "extract: defaults apply when no options given")

-- sliders
do
  local text = "#| label: wait\n#| sliders:\n#|   n.breaks: [5, 50]\n#|   cex: [0.5, 4, 0.1]\n#| autorun: true\nhist(breaks = 20, cex = 1)"
  local lines, options, sliders = utils.extractCodeBlockOptions({ text = text }, defaults)
  tap.eq(lines, { "hist(breaks = 20, cex = 1)" }, "sliders: their lines aren't code")
  tap.eq(sliders, { { name = "n.breaks", range = "[5, 50]" }, { name = "cex", range = "[0.5, 4, 0.1]" } }, "sliders: in the author's order")
  tap.eq({ options.label, options.autorun, options.cex, options.sliders }, { "wait", "true", nil, nil }, "sliders: apart from the options around them")
  tap.eq(select(3, utils.extractCodeBlockOptions({ text = "#| label: x\nx <- 1" }, defaults)), {}, "sliders: none")
end
tap.eq(utils.parseSlider("n.breaks", "[5, 50]"), { name = "n.breaks", min = 5, max = 50 }, "slider: lowest and highest")
tap.eq(utils.parseSlider("cex", "[ -0.5,4 , 0.1 ]  # size"), { name = "cex", min = -0.5, max = 4, step = 0.1 }, "slider: with a step")
for _, range in ipairs({ "", "50", "[5]", "[50, 5]", "[5, 5]", "[5, 50, 0]", "[5, 50, -1]", "[a, b]", "[1, 2, 3, 4]" }) do
  tap.eq(utils.parseSlider("breaks", range), nil, "slider: not " .. range)
end
tap.eq(utils.parseSlider("a b", "[1, 2]"), nil, "slider: not a name")
for _, sets in ipairs({ "hist(x, breaks = 20)", "breaks <- 20", "breaks<<-20L", "breaks = -.5" }) do
  tap.eq(utils.setsNumber(sets, "breaks"), true, "slider: " .. sets)
end
tap.eq(utils.setsNumber("n.max <- 1", "n.max"), true, "slider: a name with a dot")
tap.eq(utils.setsNumber("nxmax <- 1", "n.max"), false, "slider: only that name")
tap.eq(utils.setsNumber("hist(x, nbreaks = 20, breaks = n, breaks == 3, breaks < -3)", "breaks"), false, "slider: the code has no number for it")

-- isWebRFormat: stand-ins for quarto.doc.is_format, using what Quarto 1.10
-- reports for each output format
local function formatAnswers(answers)
  return function(name) return answers[name] == true end
end
tap.eq(utils.isWebRFormat(formatAnswers({ html = true, ["html:js"] = true })), true,
       "format: html hosts webR cells")
tap.eq(utils.isWebRFormat(formatAnswers({ html = true, ["html:js"] = true, revealjs = true })), true,
       "format: revealjs hosts webR cells")
tap.eq(utils.isWebRFormat(formatAnswers({ html = true, ["html:js"] = true, dashboard = true })), true,
       "format: dashboard hosts webR cells")
tap.eq(utils.isWebRFormat(formatAnswers({ markdown = true })), true,
       "format: markdown hosts webR cells")
tap.eq(utils.isWebRFormat(formatAnswers({ html = true, epub = true })), false,
       "format: epub is html without JavaScript, so it keeps the code block")
tap.eq(utils.isWebRFormat(formatAnswers({})), false,
       "format: typst and pdf keep the code block")
