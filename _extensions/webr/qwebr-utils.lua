--- Pure helpers for the quarto-webr filter.
---
--- This module deliberately references no `quarto` and no `pandoc` global so
--- that the test harness can load it directly. Anything format-dependent is
--- passed in as a parameter by webr.lua.
local M = {}

--- Options for one webR cell: the defaults, overridden by `webr.cell-options`
--- and then by the cell's `#|` lines. Values read from a document are strings,
--- so only an untouched numeric default is still a number. Unknown keys pass
--- through.
---@class QwebrCellOptions: { [string]: string|number }
---@field context string `interactive`, `setup` or `output`
---@field warning string
---@field message string
---@field results string
---@field output string
---@field comment string
---@field label string
---@field autorun string `true` or `false`; empty until `resolveCellDefaults` fills it in
---@field envir string The environment that keeps the cell's variables; empty or `global` for the shared one
---@field inherit string `false` if that environment can't read the shared variables
---@field exercise string `true` or `false`; empty until webr.lua finds out
---@field check string `false` if readers can't check their answer
---@field ["builds-on"] string The label of the cell that the exercise starts from
---@field ["df-print"] string How data frames show: as tables with `kable` and `paged`; empty for what the document says
---@field ["row-numbers"] string `true` or `false`; empty for tables to leave out numbers that only count their rows
---@field ["column-types"] string `true` or `false`; empty for only `paged` to have them
---@field ["read-only"] string
---@field ["save-edits"] string `false` if the reader's browser doesn't keep their edits
---@field history string `false` if the history doesn't show the cell's code
---@field classes string
---@field dpi integer|string
---@field ["fig-cap"] string
---@field ["fig-alt"] string
---@field ["fig-width"] integer|string
---@field ["fig-height"] integer|string
---@field ["out-width"] string
---@field ["out-height"] string
---@field ["editor-font-scale"] string
---@field ["editor-max-height"] string
---@field ["editor-quick-suggestions"] string
---@field ["editor-word-wrap"] string

--- Check if variable missing or an empty string
---@param s pandoc.MetaValue|nil
---@return boolean
function M.isVariableEmpty(s)
  return s == nil or s == ''
end

--- Check if variable is present
---@param s pandoc.MetaValue|nil
---@return boolean
function M.isVariablePopulated(s)
  return not M.isVariableEmpty(s)
end

--- Copy the top level value and its direct children
---@generic T
---@param original T
---@return T
function M.shallowcopy(original)
  if type(original) == 'table' then
    local copy = {}
    for key, value in pairs(original) do
      copy[key] = value
    end
    return copy
  else
    return original
  end
end

--- Build the versioned webR base URL.
---@param base string
---@param version string A webR version such as `0.6.0`, or `latest`
---@return string
function M.buildBaseUrl(base, version)
  if version == "latest" then
    return base .. "latest/"
  end
  return base .. "v" .. version .. "/"
end

--- Wrap each value in single quotes and join with ", ".
--- `extra` is appended verbatim (it is expected to be pre-quoted).
---@param values string[]
---@param extra? string
---@return string
function M.quoteAndJoin(values, extra)
  local out = {}
  for _, value in ipairs(values) do
    out[#out + 1] = "'" .. value .. "'"
  end
  if extra then
    out[#out + 1] = extra
  end
  return table.concat(out, ", ")
end

--- Replace keywords given by {{ WORD }}
---@param contents string
---@param substitutions table<string, string> Replacement text for each WORD
---@return string
function M.substituteInFile(contents, substitutions)
  return (contents:gsub("{{%s*(.-)%s*}}", substitutions))
end

--- Make JSON safe to place inside an inline <script> element.
--- `<` only appears inside JSON strings, so `\u003c` keeps the data identical
--- while cell code such as `</script>` or `<!-- <script>` can no longer end
--- the element early or switch the HTML parser into a script-escape state.
---@param json string
---@return string
function M.escapeForInlineScript(json)
  return (json:gsub("<", "\\u003c"))
end

--- Make code safe to place between HTML tags.
---@param text string
---@return string
function M.escapeForHtml(text)
  return (text:gsub("[&<>]", { ["&"] = "&amp;", ["<"] = "&lt;", [">"] = "&gt;" }))
end

--- Escape text for an HTML attribute in double quotes.
---@param text string
---@return string
function M.escapeForAttribute(text)
  return (M.escapeForHtml(text):gsub('"', "&quot;"))
end

--- Remove lines with only whitespace until the first non-whitespace character.
---@param codeLines string[] Modified in place
---@return string[]
function M.removeEmptyLinesUntilContent(codeLines)
  while codeLines[1] and string.match(codeLines[1], "^%s*$") do
    table.remove(codeLines, 1)
  end
  return codeLines
end

--- Join lines of code without the empty ones at the end.
---@param codeLines string[]
---@return string
function M.joinCode(codeLines)
  return (table.concat(codeLines, "\n"):gsub("%s+$", ""))
end

--- Build a fresh table of cell-option defaults.
--- `isRevealJS` is passed in because webr.lua owns the Quarto coupling.
---@param isRevealJS boolean
---@return QwebrCellOptions
function M.buildDefaultCellOptions(isRevealJS)
  return {
    ["context"] = "interactive",
    ["warning"] = "true",
    ["message"] = "true",
    ["results"] = "markup",
    ["output"] = "true",
    ["comment"] = "",
    ["df-print"] = "",
    ["row-numbers"] = "",
    ["column-types"] = "",
    ["label"] = "",
    ["envir"] = "",
    ["inherit"] = "true",
    ["exercise"] = "",
    ["check"] = "true",
    ["reveal-solution"] = "true",
    ["builds-on"] = "",
    ["autorun"] = "",
    ["read-only"] = "false",
    ["save-edits"] = "true",
    ["history"] = "true",
    ["classes"] = "",
    ["dpi"] = 72,
    ["fig-cap"] = "",
    ["fig-alt"] = "",
    ["fig-width"] = 7,
    ["fig-height"] = 5,
    ["out-width"] = "700px",
    ["out-height"] = "",
    ["editor-font-scale"] = isRevealJS and "0.5" or "1",
    ["editor-max-height"] = "",
    ["editor-quick-suggestions"] = "true",
    ["editor-word-wrap"] = "true"
  }
end

--- Check whether the output format can host webR cells: HTML that runs
--- JavaScript, or Markdown. EPUB counts as "html" but runs no scripts, so it
--- keeps the plain code block.
--- `isFormat` is passed in (quarto.doc.is_format) because webr.lua owns the Quarto coupling.
---@param isFormat fun(name: string): boolean
---@return boolean
function M.isWebRFormat(isFormat)
  return isFormat("html:js") or isFormat("markdown")
end

--- Convert the communication channel meta option into a WebROptions.channelType
--- The filter stringifies metadata, so the integer forms arrive as "0", "1" and "3".
---@param input string|integer A channel name such as `post-message`, or 0, 1 or 3
---@return string
function M.convertMetaChannelTypeToWebROption(input)
  local conditions = {
    ["automatic"] = "ChannelType.Automatic",
    [0] = "ChannelType.Automatic",
    ["shared-array-buffer"] = "ChannelType.SharedArrayBuffer",
    [1] = "ChannelType.SharedArrayBuffer",
    ["post-message"] = "ChannelType.PostMessage",
    [3] = "ChannelType.PostMessage",
  }
  return conditions[input] or conditions[tonumber(input)] or "ChannelType.Automatic"
end

--- Merge local cell options over a defaults table.
--- A matched pair of surrounding quotes is removed; quotes inside the value stay.
---@param defaults QwebrCellOptions
---@param localOptions table<string, string>
---@return QwebrCellOptions
function M.mergeCellOptions(defaults, localOptions)
  local mergedOptions = M.shallowcopy(defaults)
  for key, value in pairs(localOptions) do
    if type(value) == "string" then
      local double, single = value:match('^"(.*)"$'), value:match("^'(.*)'$")
      -- As in YAML, `\"` is a quote inside double quotes and `''` one inside single quotes.
      if double then
        value = double:gsub('\\(["\\])', "%1")
      elseif single then
        value = single:gsub("''", "'")
      end
    end
    mergedOptions[key] = value
  end
  return mergedOptions
end

--- Fill in the defaults that depend on the cell: its label, whether it runs on
--- its own, and an environment of its own if it is an exercise or starts clean.
---@param options QwebrCellOptions
---@param counter integer
---@param dfPrint string? What the document says about data frames
---@return QwebrCellOptions
function M.resolveCellDefaults(options, counter, dfPrint)
  local resolved = M.shallowcopy(options)
  if M.isVariableEmpty(resolved["label"]) then
    resolved["label"] = "unnamed-chunk-" .. counter
  end
  if M.isVariableEmpty(resolved["autorun"]) then
    resolved["autorun"] = resolved["context"] == "interactive" and "false" or "true"
  end
  if M.isVariableEmpty(resolved["df-print"]) then
    resolved["df-print"] = dfPrint or "default"
  end
  local alone = resolved["exercise"] == "true" or resolved["inherit"] == "false"
  if alone and M.isVariableEmpty(resolved["envir"]) then
    resolved["envir"] = resolved["label"]
  end
  return resolved
end

--- Extract Quarto code cell options from the block's text.
---@param block { text: string } A pandoc.CodeBlock, or any table with its text
---@param defaults QwebrCellOptions
---@return string[] code The code lines without `#|` option lines
---@return QwebrCellOptions options
---@return { name: string, range: string }[] sliders What is indented below `sliders`
function M.extractCodeBlockOptions(block, defaults)
  local code = block.text
  local cellOptions, sliders = {}, {}
  local newCodeLines = {}
  -- How far `sliders` is indented, while what follows belongs to it
  local slidersAt = nil

  for line in code:gmatch("([^\r\n]*)[\r\n]?") do
    local indent, key, value = line:match("^#|(%s*)(.-):%s*(.-)%s*$")
    if key and slidersAt and #indent > slidersAt then
      sliders[#sliders + 1] = { name = key, range = value }
    elseif key then
      slidersAt = key == "sliders" and #indent or nil
      if not slidersAt then cellOptions[key] = value end
    else
      table.insert(newCodeLines, line)
    end
  end

  cellOptions = M.mergeCellOptions(defaults, cellOptions)
  local restructuredCodeCell = M.removeEmptyLinesUntilContent(newCodeLines)

  return restructuredCodeCell, cellOptions, sliders
end

--- Read what the author says about a slider: `[lowest, highest]`, or with a step.
---@param name string What the code calls the number
---@param range string
---@return { name: string, min: number, max: number, step: number? }? slider Nil if it makes no sense
function M.parseSlider(name, range)
  local inside = range:match("^%[([^%]]*)%]%s*$") or range:match("^%[([^%]]*)%]%s+#")
  if not inside or not name:match("^[%w_.]+$") then return nil end
  local numbers = {}
  for part in (inside .. ","):gmatch("([^,]*),") do
    local number = tonumber(part)
    if not number then return nil end
    numbers[#numbers + 1] = number
  end
  local min, max, step = table.unpack(numbers)
  if #numbers < 2 or #numbers > 3 or min >= max or (step and step <= 0) then return nil end
  return { name = name, min = min, max = max, step = step }
end

--- Whether the code gives a number to a name, roughly. The page looks closer.
---@param code string
---@param name string
---@return boolean
function M.setsNumber(code, name)
  local start = "%f[%w_.]" .. name:gsub("%.", "%%.") .. "%s*"
  for _, sign in ipairs({ "=", "<%-", "<<%-" }) do
    if code:find(start .. sign .. "%s*%-?%.?%d") then return true end
  end
  return false
end

--- What a label such as `ex01-hint`, `ex01-hint-2`, `ex01-solution`, `ex01-check`,
--- `ex01-mistake` or `ex01-setup` belongs to.
---@param label string
---@param exercises table<string, boolean> The labels of the page's exercises
---@return { exercise: string, kind: string, number: string }? help Nil unless it names an exercise
function M.helpFor(label, exercises)
  local patterns = {
    "^(.+)%-(hint)$", "^(.+)%-(hint)%-(%d+)$", "^(.+)%-(solution)$", "^(.+)%-(check)$",
    "^(.+)%-(mistake)$", "^(.+)%-(mistake)%-(%d+)$", "^(.+)%-(setup)$",
  }
  for _, pattern in ipairs(patterns) do
    local exercise, kind, number = label:match(pattern)
    if exercise and exercises[exercise] then
      return { exercise = exercise, kind = kind, number = number or "" }
    end
  end
  return nil
end

--- Whether a cell may be an exercise: readers run it, and the author doesn't say no.
---@param options QwebrCellOptions
---@return boolean
local function mayBeExercise(options)
  return options["context"] == "interactive" and options["exercise"] ~= "false"
end

--- The labels of the page's exercises: cells that say so or build on others, and cells that a hint, a
--- solution, a check or a mistake is named after. Names such as `plot-setup` are too
--- common to tell.
---@param cells QwebrCellOptions[] The options of every cell
---@param ids string[] The ids of every div
---@return table<string, boolean>
function M.findExercises(cells, ids)
  local candidates, exercises = {}, {}
  for _, options in ipairs(cells) do
    if mayBeExercise(options) then
      candidates[options["label"]] = true
      if options["exercise"] == "true" or not M.isVariableEmpty(options["builds-on"]) then
        exercises[options["label"]] = true
      end
    end
  end
  local names = { table.unpack(ids) }
  for _, options in ipairs(cells) do names[#names + 1] = options["label"] end
  for _, name in ipairs(names) do
    local help = M.helpFor(name, candidates)
    if help and help.kind ~= "setup" then exercises[help.exercise] = true end
  end
  return exercises
end

--- Whether a cell is one of the page's exercises.
---@param options QwebrCellOptions
---@param exercises table<string, boolean> What `findExercises` found
---@return boolean
function M.isExercise(options, exercises)
  if not mayBeExercise(options) then return false end
  return options["exercise"] == "true" or (options["label"] ~= "" and exercises[options["label"]] == true)
end

--- What `startOf` needs to know about a cell
---@class QwebrStartingPoint
---@field code string
---@field exercise boolean?
---@field setup string? Code that prepares the exercise
---@field solution string?
---@field buildsOn string? The label of the cell it starts from

--- The code that an exercise starts from, in order: that of the cell it builds
--- on, which may build on others itself, then its own setup.
---@param label string
---@param cells table<string, QwebrStartingPoint> Every cell, by its label
---@return { label: string, code: string }[] pieces
---@return string? problem What to tell the author
function M.startOf(label, cells)
  local pieces, seen, problem = {}, {}, nil
  local function add(name)
    local cell = cells[name]
    local base = cell.buildsOn
    seen[name] = true
    if M.isVariableEmpty(base) then
      base = nil
    elseif not cells[base] then
      problem = "The exercise `" .. name .. "` builds on `" .. base .. "`, but no cell has that label."
    elseif seen[base] then
      problem = "The exercise `" .. name .. "` builds on `" .. base .. "`, which builds on `" .. name .. "` itself."
    else
      add(base)
      if not cells[base].exercise then
        pieces[#pieces + 1] = { label = base, code = cells[base].code }
      elseif cells[base].solution then
        pieces[#pieces + 1] = { label = base .. "-solution", code = cells[base].solution }
      else
        problem = "The exercise `" .. name .. "` builds on `" .. base .. "`, which has no solution with code."
      end
    end
    if cell.setup then pieces[#pieces + 1] = { label = name .. "-setup", code = cell.setup } end
  end
  add(label)
  return pieces, problem
end

--- Whether the page is rendered with its resources inside it. Only the record
--- Quarto keeps of the render says so.
---@param infoPath string|nil The file `QUARTO_EXECUTE_INFO` names
---@param decode fun(json: string, maybeNull: boolean): any A JSON decoder
---@return boolean
function M.isSingleFile(infoPath, decode)
  local file = infoPath and io.open(infoPath, "r")
  if not file then return false end
  local read, info = pcall(decode, file:read("a"), false)
  file:close()
  local settings = read and type(info) == "table" and info.format and info.format.pandoc or {}
  return settings["embed-resources"] == true or settings["self-contained"] == true
end

return M
