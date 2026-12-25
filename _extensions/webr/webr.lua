-----
---- Setup variables for default initialization

--- Define a variable to check if webR is present.
---@type boolean
local missingWebRCell = true

--- Define a variable to check if webR was initialized for the page
---@type boolean
local hasDoneWebRSetup = false

---- Setup default initialization values
--- Default values taken from:
--- https://docs.r-wasm.org/webr/latest/api/js/interfaces/WebR.WebROptions.html

--- Define a base compatibile version
---@type string
local baseVersionWebR = "0.6.1"

--- Define where webR can be found
---@type string
local baseUrl = "https://webr.r-wasm.org/"

--- Define a custom location for webR, set by the `base-url` option
---@type string|nil
local customBaseUrl = nil

--- Define the webR communication protocol
---@type string
local channelType = "ChannelType.Automatic"

--- Define user directory
---@type string
local homeDir = "/home/web_user"

--- Define whether a startup message should be displayed. Left alone, it only
--- shows where the page has no margin for the status.
---@type string
local showStartUpMessage = "null"

--- Define whether header type messages should be displayed
---@type string
local showHeaderMessage = "false"

--- Whether a service worker makes the page cross-origin isolated: `auto` if
--- nothing on the page would suffer, `true` even then, or `false`.
---@type string
local crossOriginIsolation = "auto"

--- The service worker's file. Quarto copies it to the root of the website, or
--- next to a document on its own, so that it may handle every page there.
---@type string
local isolationWorkerFile = "qwebr-isolation-worker.js"

--- Whether cells show the logo of their language: `auto` on pages that have both
--- R and Python cells, `true` on every page, or `false`.
---@type string
local showLanguageLogo = "auto"

--- When the page loads R: `auto` waits for the reader as long as every cell is
--- hidden, `true` waits on any page, and `false` loads R along with the page.
---@type string
local loadOnDemand = "auto"

-- Whether readers can let a cell fill the window
local hasExpandedView = true

--- Define a default repository URL
---@type string
local defaultRepoURL = "'https://repo.r-wasm.org/'"

--- Define possible repo URLs
---@type string
local rPackageRepoURLS = defaultRepoURL

--- Define an empty string if no packages need to be installed.
---@type string
local installRPackagesList = "''"

--- Define whether R packages should automatically be loaded
---@type string
local autoloadRPackages = "true"

-----
---- Types shared by the functions below

--- Where Quarto can include text in the page
---@alias IncludeLocation 'in-header'|'before-body'|'after-body'

--- The kind of HTML element that wraps included content
---@alias HtmlTag 'js'|'css'|'r'

--- One webR cell, as the page's scripts receive it
---@class QwebrCellData
---@field id integer Position of the cell in the document, starting at 1
---@field code string Cell code without the `#|` option lines
---@field options QwebrCellOptions

-----

---- Setup variables for tracking number of code cells

--- Define a counter variable
---@type integer
local qwebrCounter = 0

--- Initialize a table to store the CodeBlock elements
---@type QwebrCellData[]
local qwebrCapturedCodeBlocks = {}

local utils = require("qwebr-utils")

--- The labels of the page's exercises. Hints and solutions can come before their
--- exercise, so a first pass over the page finds them.
---@type table<string, boolean>
local exercises = {}

--- Whether a cell shows data frames as tables
---@type boolean
local hasTables = false

-- Whether a cell on the page has sliders
local hasSliders = false

--- What answers are checked with, by the label of the exercise: the code of its
--- solution, the author's own code, and common wrong answers
---@type table<string, string>
local solutions = {}
---@type table<string, string>
local checks = {}
---@type table<string, { number: integer, code: string, message: string }[]>
local mistakes = {}

--- What to say to readers whose answer is correct, by the label of the exercise
---@type table<string, string>
local praises = {}

--- The exercises whose solution readers can't open, by their labels
---@type table<string, boolean>
local concealed = {}

--- The code that prepares each exercise, by the label of the exercise
---@type table<string, string>
local setups = {}

--- Initialize a table that contains the default cell-level options
--- Mutable: document metadata (webr.cell-options) overwrites entries in place.
local qwebRDefaultCellOptions = utils.buildDefaultCellOptions(quarto.doc.is_format("revealjs"))

-----
---- Process initialization

--- Read every entry of a `webr:` list option as a string
---@param value table
---@return string[]
local function stringifyEach(value)
  local strings = {}
  for _, entry in pairs(value) do
    strings[#strings + 1] = pandoc.utils.stringify(entry)
  end
  return strings
end

--- Read an option that is `auto`, `true` or `false`. Anything else gets a
--- warning and counts as `auto`.
---@param key string
---@param value pandoc.MetaValue
---@return string
local function autoOrSwitch(key, value)
  local choice = pandoc.utils.stringify(value)
  if choice == "auto" or choice == "true" or choice == "false" then
    return choice
  end
  quarto.log.warning("The webR option `" .. key .. ": " .. choice .. "` is not one of `auto`, `true` or `false`. Using `auto`.")
  return "auto"
end

--- Each option of the `webr` key in the YAML frontmatter, e.g.
---
--- ```yaml
--- ----
--- webr:
---   base-url: https://webr.r-wasm.org/[version]
---   channel-type: post-message
--- ----
--- ```
---
--- with the function that applies it. Options are applied in this order, so
--- `show-header-message` can switch on the startup message after
--- `show-startup-message` is read.
---@type { key: string, apply: fun(value: pandoc.MetaValue, webr: table) }[]
local webrOptions = {
  -- Allow modification of code cells global defaults 
  { key = "cell-options",
    ---@param value table
    apply = function(value)
      for index, option in pairs(value) do
        qwebRDefaultCellOptions[index] = pandoc.utils.stringify(option)
      end
    end },
  
  -- The version number used to access the webr.mjs on the baseURL 
  -- https://webr.r-wasm.org/v[version]/webr.mjs
  -- Documentation:
  -- https://docs.r-wasm.org/webr/latest/api/js/interfaces/WebR.WebROptions.html#baseurl
  { key = "version", apply = function(value)
    baseVersionWebR = pandoc.utils.stringify(value)
  end },

  -- The base URL used for downloading R WebAssembly binaries, which replaces
  -- the versioned default.
  -- https://webr.r-wasm.org/[version]/webr.mjs
  -- Documentation:
  -- https://docs.r-wasm.org/webr/latest/api/js/interfaces/WebR.WebROptions.html#baseurl
  { key = "base-url", apply = function(value, webr)
    customBaseUrl = pandoc.utils.stringify(value)
    if utils.isVariablePopulated(webr["version"]) then
      quarto.log.warning("Please do not specify both `base-url` and `version`. Using the `base-url` value to obtain webR.")
    end 
  end },

  -- The communication channel mode webR uses to connect R with the web browser 
  -- Default: "ChannelType.Automatic"
  -- Documentation:
  -- https://docs.r-wasm.org/webr/latest/api/js/interfaces/WebR.WebROptions.html#channeltype
  { key = "channel-type", apply = function(value)
    local channel = pandoc.utils.stringify(value)
    channelType = utils.convertMetaChannelTypeToWebROption(channel)
    if channel == "service-worker" or channel == "2" then
      quarto.log.warning("webR no longer has the `service-worker` channel. Using `automatic`.")
    end
  end },

  -- Where webR used to find the files of its service worker
  { key = "service-worker-url", apply = function()
    quarto.log.warning("webR no longer uses `service-worker-url`. Leave it out.")
  end },

  -- The WebAssembly user's home directory and initial working directory. Default: '/home/web_user'
  -- Documentation:
  -- https://docs.r-wasm.org/webr/latest/api/js/interfaces/WebR.WebROptions.html#homedir
  { key = "home-dir", apply = function(value)
    homeDir = pandoc.utils.stringify(value)
  end },

  -- Display a startup message indicating the webR state at the top of the document.
  { key = "show-startup-message", apply = function(value)
    showStartUpMessage = pandoc.utils.stringify(value)
  end },

  -- Display a header message, which needs the startup message.
  { key = "show-header-message", apply = function(value)
    showHeaderMessage = pandoc.utils.stringify(value)
    if showHeaderMessage == "true" then
      showStartUpMessage = "true"
    end
  end },

  -- Let Stop interrupt R on hosts that can't send the headers it needs.
  { key = "cross-origin-isolation", apply = function(value)
    crossOriginIsolation = autoOrSwitch("cross-origin-isolation", value)
  end },

  -- Mark R cells with a logo.
  { key = "show-language-logo", apply = function(value)
    showLanguageLogo = autoOrSwitch("show-language-logo", value)
  end },

  -- Load R once a reader uses it.
  { key = "load-on-demand", apply = function(value)
    loadOnDemand = autoOrSwitch("load-on-demand", value)
  end },

  -- Let readers fill the window with a cell.
  { key = "expanded-view", apply = function(value)
    hasExpandedView = pandoc.utils.stringify(value) ~= "false"
  end },

  -- Search these repositories for packages, ahead of the default one.
  { key = "repos",
    ---@param value table
    apply = function(value)
      rPackageRepoURLS = utils.quoteAndJoin(stringifyEach(value), defaultRepoURL)
    end },

  -- Attempt to install different packages, and decide whether to load them.
  { key = "packages",
    ---@param value table
    ---@param webr table
    apply = function(value, webr)
      installRPackagesList = utils.quoteAndJoin(stringifyEach(value))

      if utils.isVariablePopulated(webr["autoload-packages"]) then
        autoloadRPackages = pandoc.utils.stringify(webr["autoload-packages"])
      end
    end },
}

-- What the document's `df-print` says, once a cell needs to know
local documentDfPrint

--- Parse the different webr options set in the YAML frontmatter.
---@param meta pandoc.Meta
---@return pandoc.Meta
local function setWebRInitializationOptions(meta)
  -- Quarto 2 has this among the document's options.
  if meta["df-print"] then documentDfPrint = pandoc.utils.stringify(meta["df-print"]) end

  -- Retrieve the webr options from meta. Without them, the defaults apply.
  local webr = meta.webr
  if type(webr) == "table" then
    for _, option in ipairs(webrOptions) do
      if utils.isVariablePopulated(webr[option.key]) then
        option.apply(webr[option.key], webr)
      end
    end
  end

  baseUrl = customBaseUrl or utils.buildBaseUrl(baseUrl, baseVersionWebR)
  
  return meta
end


--- Obtain the contents in a template file
---@param template string
---@return string
local function readTemplateFile(template)
  -- Establish a hardcoded path to where the .html partial resides
  -- Note, this should be at the same level as the lua filter.
  -- This is crazy fragile since Lua lacks a directory representation (!?!?)
  -- https://quarto.org/docs/extensions/lua-api.html#includes
  local path = quarto.utils.resolve_path(template) 

  -- Let's hopefully read the template file... 

  -- Open the template file, and stop the render if that fails. Quarto's
  -- error() only logs, and every caller needs the contents.
  local file = assert(io.open(path, "r"),
          "\nWe were unable to read the template file `" .. template .. "` from the extension directory.\n\n" ..
          "Double check that the extension is fully available by comparing the \n" ..
          "`_extensions/coatless/webr` directory with the main repository:\n" ..
          "https://github.com/coatless/quarto-webr/tree/main/_extensions/webr\n\n" ..
          "You may need to modify `.gitignore` to allow the extension files using:\n" ..
          "!_extensions/*/*/*\n")

  -- *a or *all reads the whole file
  local content = file:read "*a" 

  -- Close the file
  file:close()

  -- Return contents
  return content
end

-----

--- Whether the page gets the service worker that isolates it. A page that
--- carries its resources is meant to be a single file, and an isolated page
--- would not use the other channels.
---@return boolean
local function usesIsolationWorker()
  if crossOriginIsolation == "false" or utils.isSingleFile(os.getenv("QUARTO_EXECUTE_INFO"), pandoc.json.decode) then
    return false
  end
  return crossOriginIsolation == "true"
    or channelType == "ChannelType.Automatic"
    or channelType == "ChannelType.SharedArrayBuffer"
end

--- Pass document-level data into the header to initialize the document.
---@return string
local function initializationWebRDocumentSettings()

  -- Setup different WebR specific initialization variables
  local substitutions = {
    ["SHOWSTARTUPMESSAGE"] = showStartUpMessage, -- tostring()
    ["SHOWHEADERMESSAGE"] = showHeaderMessage,
    ["SHOWLANGUAGELOGO"] = showLanguageLogo,
    ["LOADONDEMAND"] = loadOnDemand,
    ["BASEURL"] = baseUrl, 
    ["CHANNELTYPE"] = channelType,
    ["HOMEDIR"] = homeDir,
    ["ISOLATIONWORKER"] = usesIsolationWorker()
      and quarto.json.encode((quarto.project.offset or ".") .. "/" .. isolationWorkerFile)
      or "null",
    ["INSTALLRPACKAGESLIST"] = installRPackagesList,
    ["AUTOLOADRPACKAGES"] = autoloadRPackages,
    ["RPACKAGEREPOURLS"] = rPackageRepoURLS,
    ["QWEBRCELLDETAILS"] = utils.escapeForInlineScript(quarto.json.encode(qwebrCapturedCodeBlocks))
  }
  
  -- Make sure we perform a copy
  local initializationTemplate = readTemplateFile("qwebr-document-settings.js")

  -- Make the necessary substitutions
  return utils.substituteInFile(initializationTemplate, substitutions)
end

--- Opening and closing HTML tags for JS or CSS content
---@type table<HtmlTag, { opening: string, closing: string }>
local htmlTags = {
  js = { opening = "<script type=\"module\">\n", closing = "\n</script>" },
  css = { opening = "<style type=\"text/css\">\n", closing = "\n</style>" },
  -- Not for the browser to run, but for the page to hand to R
  r = { opening = "<script type=\"text/x-r\" class=\"qwebr-r-source\">\n", closing = "\n</script>" }
}

---- Custom functions to include values into Quarto
---- https://quarto.org/docs/extensions/lua-api.html#includes

---Place text content into an appropriate HTML element
---for the content.
---@param location IncludeLocation
---@param text string
---@param tag HtmlTag
local function includeTextInHTMLTag(location, text, tag)

  -- Insert the text into the document using the correct opening and closing tags
  local htmlTag = htmlTags[tag]
  quarto.doc.include_text(location, htmlTag.opening .. text .. htmlTag.closing)

end

---Read information from a template file and place it into the appropriate HTML element
---for the content.
---@param location IncludeLocation
---@param file string
---@param tag HtmlTag
local function includeFileInHTMLTag(location, file, tag)
  includeTextInHTMLTag(location, readTemplateFile(file), tag)
end

--- Put the service worker next to the pages. Quarto 2 doesn't do that for a
--- dependency yet, so there we copy the file ourselves.
--- https://github.com/quarto-dev/q2/issues/1505
local function provideIsolationWorker()
  if quarto.version[1] < 2 then
    quarto.doc.add_html_dependency({
      name = "qwebr-isolation-worker",
      serviceworkers = { isolationWorkerFile }
    })
    return
  end
  local folder = quarto.project.output_directory
  pandoc.system.make_directory(folder, true)
  local copy = assert(io.open(pandoc.path.join({ folder, isolationWorkerFile }), "w"))
  copy:write(readTemplateFile(isolationWorkerFile))
  copy:close()
end

--- Whether the page has a cell that readers can edit
---@return boolean
local function hasInteractiveCells()
  for _, cell in ipairs(qwebrCapturedCodeBlocks) do
    if cell.options["context"] == "interactive" then return true end
  end
  return false
end

--- Setup WebR's pre-requisites once per document.
local function ensureWebRSetup()
  
  -- If we've included the initialization, then bail.
  if hasDoneWebRSetup then
    return
  end
  
  -- Otherwise, let's include the initialization script _once_
  hasDoneWebRSetup = true

  -- The service worker looks for this mark, so it comes before the scripts.
  if usesIsolationWorker() then
    quarto.doc.include_text("in-header", '<meta name="quarto-isolation" content="' .. crossOriginIsolation .. '">')
    provideIsolationWorker()
  end

  -- Insert the extension styling for defined elements
  includeFileInHTMLTag("in-header", "qwebr-styling.css", "css")
  includeFileInHTMLTag("in-header", "qwebr-icons.css", "css")

  -- Insert the customized startup procedure
  includeTextInHTMLTag("in-header", initializationWebRDocumentSettings(), "js")

  -- Insert JS routine to add document status header
  includeFileInHTMLTag("in-header", "qwebr-document-status.js", "js")

  -- Insert the windows in the middle of the page
  includeFileInHTMLTag("in-header", "qwebr-document-dialog.js", "js")

  -- Insert the list of variables
  includeFileInHTMLTag("in-header", "qwebr-document-variables.js", "js")

  -- Insert the document history script
  includeFileInHTMLTag("in-header", "qwebr-document-history.js", "js")

  -- Insert the R links for the margin
  includeFileInHTMLTag("in-header", "qwebr-document-panel.js", "js")

  -- Insert the layout of help pages
  includeFileInHTMLTag("in-header", "qwebr-help-pages.css", "css")
  includeFileInHTMLTag("in-header", "qwebr-help-pages.js", "js")

  -- Insert the extension element creation scripts
  includeFileInHTMLTag("in-header", "qwebr-cell-elements.js", "js")

  -- Insert what lets a cell fill the window
  if hasExpandedView and hasInteractiveCells() then
    includeFileInHTMLTag("in-header", "qwebr-expanded-view.css", "css")
    includeFileInHTMLTag("in-header", "qwebr-expanded-view.js", "js")
  end

  -- Insert the routine that lets R be interrupted on any host
  includeFileInHTMLTag("in-header", "qwebr-isolation.js", "js")

  -- Insert the R code that the page calls
  includeFileInHTMLTag("in-header", "qwebr-runtime.R", "r")

  -- Insert what only exercises need
  if next(exercises) then
    includeFileInHTMLTag("in-header", "qwebr-exercises.R", "r")
    includeFileInHTMLTag("in-header", "qwebr-exercises.css", "css")
    includeFileInHTMLTag("in-header", "qwebr-exercises.js", "js")
  end

  -- Insert what only cells with sliders need
  if hasSliders then
    includeFileInHTMLTag("in-header", "qwebr-sliders.css", "css")
    includeFileInHTMLTag("in-header", "qwebr-sliders.js", "js")
  end

  -- Insert what only data frames that show as tables need
  if hasTables then
    includeFileInHTMLTag("in-header", "qwebr-output-tables.js", "js")
  end

  -- Insert what fits plots and long output on slides
  if quarto.doc.is_format("revealjs") then
    includeFileInHTMLTag("in-header", "qwebr-slide-layout.css", "css")
    includeFileInHTMLTag("in-header", "qwebr-slide-layout.js", "js")
  end

  -- Insert JS routine to bring webR online
  includeFileInHTMLTag("in-header", "qwebr-document-engine-initialization.js", "js")

  -- Insert the choice between several plots
  includeFileInHTMLTag("in-header", "qwebr-plots.js", "js")

  -- Insert the extension computational engine that calls webR
  includeFileInHTMLTag("in-header", "qwebr-compute-engine.js", "js")

  -- Quarto leaves almost no right margin on a page with nothing to put there, and it
  -- can't know about the links for R. Ask for the usual margin before the page is first
  -- drawn, so the text doesn't move.
  quarto.doc.include_text("before-body", '<script>document.body.classList.remove("fullcontent")</script>')

  -- Insert the monaco editor initialization. All that the cells need comes after
  -- them, as Quarto 2 leaves out what a filter puts before slides.
  quarto.doc.include_text("after-body", readTemplateFile("qwebr-monaco-editor-init.html"))

  includeFileInHTMLTag("after-body", "qwebr-theme-switch.js", "js")

  -- Insert the extension styling for defined elements
  includeFileInHTMLTag("after-body", "qwebr-monaco-editor-element.js", "js")

  -- Create the cells
  includeFileInHTMLTag("after-body", "qwebr-cell-initialization.js", "js")

end

---Design an HTML Element location in the document using the current cell ID. 
---@param counter integer
---@return string
local function qwebrJSCellInsertionCode(counter)
  local insertionLocation = '<div id="qwebr-insertion-location-' .. counter ..'"></div>\n'
  local noscriptWarning = '<noscript>Please enable JavaScript to experience the dynamic code cell content on this page.</noscript>'
  return insertionLocation .. noscriptWarning
end 

--- Whether the block is a webR cell that the document can run
---@param el pandoc.CodeBlock
---@return boolean
local function isWebRCell(el)
  if not (el.attr and utils.isWebRFormat(quarto.doc.is_format)) then
    return false
  end
  -- The original compute cell type is `{webr}`, which knitr turns into `webr`, as
  -- it dislikes custom engines. The newer `{webr-r}` lets a cell run in the editor
  -- views of VS Code and RStudio, c.f.
  -- https://github.com/quarto-dev/quarto-cli/discussions/4761#discussioncomment-5336636
  local classes = el.attr.classes
  return classes:includes("{webr}") or classes:includes("webr") or classes:includes("{webr-r}")
end

--- Find the exercises on the page, before anything on it changes.
---@param doc pandoc.Pandoc
local function findExercises(doc)
  local cells, ids = {}, {}
  doc:walk({
    CodeBlock = function(el)
      if not isWebRCell(el) then return end
      local _, options = utils.extractCodeBlockOptions(el, qwebRDefaultCellOptions)
      cells[#cells + 1] = options
      if options["reveal-solution"] == "false" then concealed[options["label"]] = true end
    end,
    Div = function(el) ids[#ids + 1] = el.identifier end,
  })
  exercises = utils.findExercises(cells, ids)
end

--- Close up a hint or a solution until the page moves it into its exercise.
---@param help { exercise: string, kind: string, number: string }
---@param content pandoc.Block
---@return pandoc.Block[]
local function helpBlocks(help, content)
  local open = string.format(
    '<details class="qwebr-help-source" data-exercise="%s" data-kind="%s" data-number="%s"><summary>%s</summary>',
    utils.escapeForAttribute(help.exercise), help.kind, help.number, help.kind == "hint" and "Hint" or "Solution")
  return { pandoc.RawBlock("html", open), content, pandoc.RawBlock("html", "</details>") }
end

--- A hint or a solution in prose: `::: {#ex01-hint}`
---@param el pandoc.Div
---@return pandoc.Block[]?
local function enableHelpDiv(el)
  local help = utils.helpFor(el.identifier, exercises)
  if not help or (help.kind ~= "hint" and help.kind ~= "solution") then return nil end
  if help.kind == "solution" then
    -- The R code in it, which can come in pieces with text in between
    local pieces = {}
    el:walk({ CodeBlock = function(block)
      if block.classes:includes("r") then pieces[#pieces + 1] = block.text end
    end })
    if #pieces > 0 then solutions[help.exercise] = table.concat(pieces, "\n\n") end
    if concealed[help.exercise] then return {} end
  end
  return helpBlocks(help, el)
end

--- The `message` of a cell, which is Markdown, as HTML
---@param options QwebrCellOptions
---@return string?
local function messageOf(options)
  local message = options["message"]
  -- In other cells, this option shows or hides what the code says.
  if not message or message == "true" or message == "false" then return nil end
  local blocks = pandoc.read(message, "markdown").blocks
  if #blocks == 0 then return nil end
  return (pandoc.write(pandoc.Pandoc({ pandoc.Plain(pandoc.utils.blocks_to_inlines(blocks)) }), "html"))
end

--- Note a common mistake
---@param help { exercise: string, kind: string, number: string }
---@param code string
---@param options QwebrCellOptions
local function collectMistake(help, code, options)
  local message = messageOf(options)
  if not message then
    quarto.log.warning("The cell `" .. options["label"] .. "` needs a `message` for readers who make this mistake.")
    return
  end
  local known = mistakes[help.exercise] or {}
  mistakes[help.exercise] = known
  known[#known + 1] = {
    number = tonumber(help.number) or 0,
    code = code,
    message = message,
  }
end

--- The mistakes for one exercise, in the order of their numbers
---@param label string
---@return { code: string, message: string }[]?
local function mistakesFor(label)
  local known = mistakes[label]
  if not known then return nil end
  table.sort(known, function(a, b) return a.number < b.number end)
  local sorted = {}
  for i, mistake in ipairs(known) do sorted[i] = { code = mistake.code, message = mistake.message } end
  return sorted
end

--- Find out how the document shows data frames. Quarto 1 keeps `df-print` to itself and
--- the engine, so this reads what it has told the engine.
---@return string
local function dfPrintOfDocument()
  if documentDfPrint then return documentDfPrint end
  documentDfPrint = "default"
  local file = io.open(os.getenv("QUARTO_EXECUTE_INFO") or "", "r")
  if file then
    local read, info = pcall(quarto.json.decode, file:read("a"))
    file:close()
    local execute = read and type(info) == "table" and info.format and info.format.execute
    if execute and execute["df-print"] then documentDfPrint = tostring(execute["df-print"]) end
  end
  return documentDfPrint
end

--- The sliders of a cell. Tells the author about those that can't work.
---@param sliders { name: string, range: string }[]
---@param code string
---@param options QwebrCellOptions
---@return { name: string, min: number, max: number, step: number? }[]?
local function slidersFor(sliders, code, options)
  if options["context"] ~= "interactive" then return nil end
  local found = {}
  for _, slider in ipairs(sliders) do
    local name, cell = slider.name, " of the cell `" .. options["label"] .. "`"
    local parsed = utils.parseSlider(name, slider.range)
    if not parsed then
      quarto.log.warning("The slider `" .. name .. "`" .. cell .. " needs its lowest and highest number, such as `" .. name .. ": [5, 50]`.")
    else
      if not utils.setsNumber(code, name) then
        quarto.log.warning("The slider `" .. name .. "`" .. cell .. " needs `" .. name .. " = ` or `" .. name .. " <- ` and a number in the code.")
      end
      found[#found + 1] = parsed
    end
  end
  hasSliders = hasSliders or #found > 0
  return #found > 0 and found or nil
end

--- Replace the code cell with a webR-powered cell
---@param el pandoc.CodeBlock
---@return pandoc.Block|pandoc.Block[]
local function enableWebRCodeCell(el)
  if not isWebRCell(el) then
    return el
  end

  -- Convert webr-specific option commands into attributes
  local cellCode, cellOptions, sliders = utils.extractCodeBlockOptions(el, qwebRDefaultCellOptions)
  local help = utils.helpFor(cellOptions["label"], exercises)
  if help then
    local text = utils.joinCode(cellCode)
    if help.kind == "check" then
      checks[help.exercise] = text
      praises[help.exercise] = messageOf(cellOptions) or praises[help.exercise]
      return {}
    end
    if help.kind == "setup" then
      setups[help.exercise] = text
      return {}
    end
    if help.kind == "mistake" then
      collectMistake(help, text, cellOptions)
      return {}
    end
    if help.kind == "solution" then
      solutions[help.exercise] = text
      praises[help.exercise] = praises[help.exercise] or messageOf(cellOptions)
      if concealed[help.exercise] then return {} end
    end
    return helpBlocks(help, pandoc.CodeBlock(text, { class = "r" }))
  end

  -- We detected a webR cell
  missingWebRCell = false
  
  -- Modify the counter variable each time this is run to create
  -- unique code cells
  qwebrCounter = qwebrCounter + 1

  cellOptions["exercise"] = tostring(utils.isExercise(cellOptions, exercises))
  cellOptions = utils.resolveCellDefaults(cellOptions, qwebrCounter, dfPrintOfDocument())
  if cellOptions["df-print"] == "kable" or cellOptions["df-print"] == "paged" then hasTables = true end
  if cellOptions["inherit"] == "false" and cellOptions["envir"] == "global" then
    quarto.log.warning("The cell `" .. cellOptions["label"] .. "` can't have both `inherit: false` and `envir: global`. Leave out one of them.")
  end

  -- Store the cell in the global table, with the codeblock text excluding
  -- the special comments.
  local code = table.concat(cellCode, '\n')
  table.insert(qwebrCapturedCodeBlocks, {
    id = qwebrCounter,
    code = code,
    options = cellOptions,
    sliders = slidersFor(sliders, code, cellOptions)
  })

  -- Return an insertion point inside the document. Plain is what pandoc
  -- would wrap a bare RawInline in; a RawBlock changes dashboard layout.
  return pandoc.Plain({ pandoc.RawInline('html', qwebrJSCellInsertionCode(qwebrCounter)) })
end

---Add webR setup into the Quarto document if cell is detected
---@param doc pandoc.Pandoc
---@return pandoc.Pandoc
local function stitchDocument(doc)

  -- Do not attach webR as the page lacks any active webR cells
  if missingWebRCell then 
    return doc
  end

  -- Hand each exercise what it starts from, and what its answer is checked with
  local starts, problems = {}, {}
  for _, cell in ipairs(qwebrCapturedCodeBlocks) do
    local label, exercise = cell.options["label"], cell.options["exercise"] == "true"
    starts[label] = starts[label] or {
      code = cell.code,
      exercise = exercise,
      setup = exercise and setups[label] or nil,
      solution = solutions[label],
      buildsOn = exercise and cell.options["builds-on"] or nil,
    }
  end
  for _, cell in ipairs(qwebrCapturedCodeBlocks) do
    local options = cell.options
    if options["exercise"] == "true" then
      local pieces, problem = utils.startOf(options["label"], starts)
      if #pieces > 0 then cell.setup = pieces end
      -- Every exercise further down the chain has the same one.
      if problem and not problems[problem] then
        quarto.log.warning(problem)
        problems[problem] = true
      end
    end
    if options["exercise"] == "true" and options["check"] ~= "false" then
      cell.checks = checks[options["label"]]
      cell.message = praises[options["label"]]
      if not cell.checks then cell.solution = solutions[options["label"]] end
      -- An answer is only a mistake once the solution says that it is wrong.
      if cell.solution then cell.mistakes = mistakesFor(options["label"]) end
    end
  end

  -- Make sure we've initialized the code block
  ensureWebRSetup()

  return doc
end

return {
  {
    Meta = setWebRInitializationOptions
  }, 
  {
    Pandoc = findExercises
  },
  {
    CodeBlock = enableWebRCodeCell,
    Div = enableHelpDiv
  }, 
  {
    Pandoc = stitchDocument
  }
}

