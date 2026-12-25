// Supported Evaluation Types for Context
globalThis.EvalTypes = Object.freeze({
  Interactive: 'interactive',
  Setup: 'setup',
  Output: 'output',
});

// Function that obtains the font size for a given element 
globalThis.qwebrCurrentFontSizeOnElement = function(element, cssProperty = 'font-size') {

  const currentFontSize = parseFloat(
    window
    .getComputedStyle(element)
    .getPropertyValue(cssProperty)
  );
  
  return currentFontSize;
}

// Function to determine font scaling
globalThis.qwebrScaledFontSize = function(div, qwebrOptions) {
  // Determine if we should compute font-size using RevealJS's `--r-main-font-size` 
  // or if we can directly use the document's `font-size`.
  const cssProperty = document.body.classList.contains('reveal') ? 
    "--r-main-font-size" : "font-size";
  
  // Get the current font size on the div element
  const elementFontSize = qwebrCurrentFontSizeOnElement(div, cssProperty);

  // Determine the scaled font size value
  const scaledFontSize = ((qwebrOptions['editor-font-scale'] ?? 1) * elementFontSize) ?? 17.5;

  return scaledFontSize;
}


// Function to describe how long something took: "12 ms", "3.4 s", "2 min 5 s"
globalThis.qwebrFormatDuration = function(ms) {
  if (Math.round(ms) < 100) return `${Math.round(ms)} ms`;
  if (Math.round(ms / 100) < 600) return `${(ms / 1000).toFixed(1)} s`;
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

// Cells quicker than this never show that they were busy.
globalThis.qwebrActivityDelay = 400;

const qwebrActivityMessages = { queued: 'Queued', running: 'Running', waiting: 'Waiting for your answer' };

// The timers of each busy cell, by its id
const qwebrActivityTimers = new Map();

// Function to say under the code what a cell is doing. Until R has loaded, that is
// what the page is doing about it.
function qwebrDescribeActivity(cell) {
  const { phase } = cell.dataset;
  const message = cell.querySelector('.qwebr-activity-message');
  if (phase !== 'queued' || qwebrPanel.phase !== 'starting') {
    message.textContent = qwebrActivityMessages[phase];
    return;
  }
  const next = document.createElement('small');
  next.textContent = 'Runs when ready.';
  message.replaceChildren(qwebrPanel.message, ' ', next);
}

// Function to pass on the news from R's start to the cells
globalThis.qwebrUpdateCells = function() {
  document.querySelectorAll('.qwebr-interactive-area').forEach((cell) => {
    qwebrUpdateRunButtons(cell);
    if (cell.dataset.phase === 'queued') qwebrDescribeActivity(cell);
  });
}

// Function to show what an interactive cell is doing. While it is "queued", "running"
// or "waiting" for an answer, a line under the code says so. After that, a note in the toolbar
// says how it went: "done", "error", "stopped", or "skipped" if it never got
// its turn.
globalThis.qwebrShowCellPhase = function(id, phase, ms = 0) {
  const cell = document.getElementById(`qwebr-interactive-area-${id}`);
  if (!cell) return;
  cell.dataset.phase = phase;
  const busy = phase in qwebrActivityMessages;
  // Quick runs would make the buttons blink while a slider moves.
  if (!busy || phase === 'waiting') cell.removeAttribute('data-quiet');
  const quiet = cell.hasAttribute('data-quiet');
  qwebrUpdateRunButtons(cell);

  const activity = cell.querySelector('.qwebr-activity');
  const time = cell.querySelector('.qwebr-activity-time');
  const status = cell.querySelector('.qwebr-cell-status');
  const timers = qwebrActivityTimers.get(id) ?? {};
  clearInterval(timers.tick);
  if (!quiet) status.replaceChildren();
  time.textContent = '';

  if (busy) {
    qwebrDescribeActivity(cell);
    cell.querySelector('.qwebr-button-stop').title = qwebrStopTitle(phase);
    timers.show ??= setTimeout(() => {
      activity.hidden = false;
      if (!cell.hasAttribute('data-quiet')) return;
      cell.removeAttribute('data-quiet');
      status.replaceChildren();
      qwebrUpdateRunButtons(cell);
    }, phase === 'waiting' ? 0 : qwebrActivityDelay);
    if (phase === 'waiting') {
      activity.hidden = false;
      timers.before = Date.now() - timers.start;
    }
    if (phase === 'running') {
      // Waiting for an answer doesn't count.
      timers.start = Date.now() - (timers.before ?? 0);
      timers.tick = setInterval(() => {
        const seconds = Math.floor((Date.now() - timers.start) / 1000);
        if (seconds >= 1) time.textContent = `${seconds} s`;
      }, 250);
    }
    qwebrActivityTimers.set(id, timers);
    return;
  }

  clearTimeout(timers.show);
  qwebrActivityTimers.delete(id);
  // Stop goes away, so the keyboard moves on to Run.
  if (phase === 'skipped' && activity.contains(document.activeElement)) {
    cell.querySelector('.qwebr-button-run').focus({ preventScroll: true });
  }
  activity.hidden = true;
  qwebrFillStatus(status, phase, ms);
}

// Function to say how a run went, in a cell's toolbar or in the history
globalThis.qwebrFillStatus = function(status, phase, ms = 0) {
  status.replaceChildren();
  if (phase === 'done') {
    const prefix = document.createElement('span');
    prefix.className = 'qwebr-visually-hidden';
    prefix.textContent = 'Done in ';
    status.append(qwebrIcon('check'), prefix, qwebrFormatDuration(ms));
  } else if (phase === 'error') {
    status.append(qwebrIcon('xmark'), 'Error');
  } else if (phase === 'stopped') {
    status.append('Stopped');
  } else if (phase === 'skipped') {
    status.append('Not run');
  }
}

// How many runs of interactive cells there have been since R started
let qwebrRunCount = 0;

// Function to number a run of an interactive cell, as Jupyter does. Returns
// the number, or null for other cells.
globalThis.qwebrNumberRun = function(id) {
  const runNumber = document.querySelector(`#qwebr-interactive-area-${id} .qwebr-run-number`);
  if (!runNumber) return null;
  qwebrRunCount += 1;
  const prefix = document.createElement('span');
  prefix.className = 'qwebr-visually-hidden';
  prefix.textContent = 'Run ';
  runNumber.title = `Run ${qwebrRunCount} since R started`;
  runNumber.replaceChildren(prefix, `[${qwebrRunCount}]`);
  return qwebrRunCount;
}

// Function to start counting anew. A restart clears the variables that the
// numbered runs left behind.
globalThis.qwebrClearRunNumbers = function() {
  qwebrRunCount = 0;
  document.querySelectorAll('.qwebr-run-number').forEach((runNumber) => {
    runNumber.replaceChildren();
    runNumber.title = '';
  });
}

// Function to tell R and Python cells apart. By default only pages that have both
// show the logo.
function qwebrLanguageLogo() {
  const choice = globalThis.qwebrShowLanguageLogo;
  const hasPython = Boolean(document.querySelector('[id^="qpyodide-insertion-location-"]'));
  if (choice === 'false' || (choice !== 'true' && !hasPython)) return [];
  const logo = document.createElement('span');
  logo.className = 'qwebr-language';
  logo.title = 'R';
  logo.setAttribute('role', 'img');
  logo.setAttribute('aria-label', 'R');
  logo.append(qwebrIcon('r-project'));
  return [logo];
}

// Function to say what Stop would do
function qwebrStopTitle(phase) {
  if (phase === 'queued') return 'Take this cell out of the queue';
  if (phase === 'waiting') return 'Stop';
  return globalThis.qwebrCanInterrupt?.() ? 'Stop' : 'Stop (restarts R and clears variables)';
}

// Function to say which sides hide part of a wide table or of long code, so that
// they can look like it
globalThis.qwebrMarkHiddenSides = function(holder) {
  const mark = () => {
    const { scrollLeft, scrollWidth, clientWidth } = holder;
    const hidden = scrollWidth - clientWidth;
    holder.classList.toggle('qwebr-more-left', scrollLeft > 1);
    holder.classList.toggle('qwebr-more-right', hidden - scrollLeft > 1);
    // Lets keyboard users scroll it.
    if (hidden > 1) holder.tabIndex = 0;
    else holder.removeAttribute('tabindex');
  };
  holder.addEventListener('scroll', mark, { passive: true });
  if (globalThis.ResizeObserver) new ResizeObserver(mark).observe(holder);
}

// Function to create a toolbar button
function qwebrToolbarButton(name, qwebrCounter, title, ...contents) {
  const button = document.createElement('button');
  button.className = `qwebr-button qwebr-button-${name}`;
  button.type = 'button';
  button.id = `qwebr-button-${name}-${qwebrCounter}`;
  button.title = title;
  button.append(...contents);
  return button;
}

// What a cell says as long as it shows what its reader wrote on an earlier visit
const qwebrRestoredNote = 'Showing your saved edits';

// Function to get the place where a reader's browser keeps their edits to a cell, by
// page and label
function qwebrSavedEditKey({ id, options }) {
  const page = location.pathname.replace(/\/index\.html$/, '/');
  return `quarto-webr:${page}:${options.label || `cell-${id}`}`;
}

// Function to tell whether the reader's edits to a cell are kept
function qwebrSavesEdits({ options }) {
  return options.context === EvalTypes.Interactive && options['save-edits'] !== 'false' && String(options['read-only']) !== 'true';
}

// Function to compare code. Running the last line adds an empty one below it, which is
// not an edit.
function qwebrIsSameCode(one, other) {
  const plain = (code) => code.replace(/\r\n/g, '\n').trimEnd();
  return plain(one) === plain(other);
}

// Function to get the edits that the reader's browser has kept, or null. The author's
// code is kept along with them: once that changes, the edits don't fit anymore.
function qwebrSavedEdit(cellData) {
  if (!qwebrSavesEdits(cellData)) return null;
  try {
    const saved = JSON.parse(localStorage.getItem(qwebrSavedEditKey(cellData)));
    return saved && saved.original === cellData.code && typeof saved.code === 'string' ? saved.code : null;
  } catch {
    return null;
  }
}

// Function to forget the edits that the reader's browser has kept
globalThis.qwebrForgetEdit = function(cellData) {
  try {
    localStorage.removeItem(qwebrSavedEditKey(cellData));
  } catch {
    // Then it has none.
  }
}

// Function to get the code that a cell shows
globalThis.qwebrCodeOf = function(cellData) {
  const editor = globalThis.qwebrEditorInstances?.[cellData.id];
  return editor ? editor.getValue() : cellData.draft ?? qwebrSavedEdit(cellData) ?? cellData.code;
}

// Function to keep track of what the reader makes of a cell's code: whether there is
// something to go back to, and what to show on the next visit
globalThis.qwebrFollowEdits = function(cellData) {
  const cell = document.getElementById(`qwebr-interactive-area-${cellData.id}`);
  const status = cell.querySelector('.qwebr-cell-status');
  const code = qwebrCodeOf(cellData);
  const original = qwebrIsSameCode(code, cellData.code);
  cell.querySelector('.qwebr-button-reset').hidden = original;
  // Only pages with sliders have this function.
  globalThis.qwebrShowSliders?.(cellData, code);
  globalThis.qwebrExpandedView?.update();
  if (original && status.textContent === qwebrRestoredNote) status.textContent = '';
  if (!qwebrSavesEdits(cellData)) return;
  try {
    const key = qwebrSavedEditKey(cellData);
    if (original) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify({ original: cellData.code, code }));
  } catch {
    // Browsers can block or fill up their storage. Then there is nothing next time.
  }
}

// Function to get the code that an exercise starts from, which runs out of sight
globalThis.qwebrSetupOf = function(id) {
  const cell = qwebrCellDetails.find((each) => each.id === id);
  return (cell?.setup ?? []).map(({ code }) => code);
}

// Function to add a button for the variables of the cell, if they aren't shared by
// all. It opens a list of them.
function qwebrEnvironmentTag(qwebrCounter, qwebrOptions) {
  const { envir } = qwebrOptions;
  if (!envir || envir === 'global') return {};
  const title = `This cell keeps its variables in the environment “${envir}”. Click to view them.`;
  const tag = qwebrToolbarButton('envir', qwebrCounter, title, qwebrIcon('table'));
  tag.setAttribute('aria-label', `Environment ${envir}`);
  return { tag, variables: qwebrListVariables({ id: qwebrCounter, options: qwebrOptions }, { id: `qwebr-variables-${qwebrCounter}`, tag }) };
}

// Function to list the variables that the code of a cell can use. `tag` is the button
// that opens the list.
globalThis.qwebrListVariables = function({ id: qwebrCounter, options }, { id, tag }) {
  const { envir = 'global', inherit } = options;
  const variables = new QwebrCellVariables(qwebrVariables, {
    id, tag,
    envir: envir === 'global' ? '' : envir,
    inherit: inherit !== 'false',
    prepared: qwebrSetupOf(qwebrCounter).length > 0,
  });
  if (String(options['read-only']) !== 'true') {
    // The editor may still be loading.
    variables.adder = () => qwebrEditorInstances[qwebrCounter] && { add: (code) => qwebrAddCode(qwebrCounter, code) };
  }
  return variables;
}

// The cell that the reader clicked or typed in last
let qwebrLastCell = null;
for (const event of ['focusin', 'pointerdown']) {
  document.addEventListener(event, ({ target }) => { qwebrLastCell = target.closest?.('.qwebr-interactive-area') ?? qwebrLastCell; });
}

// Function to tell whether code can go to a cell: it has an editor that the reader may
// type in, and isn't in a tab, a callout or a panelize block that shows something else.
globalThis.qwebrTakesCode = function ({ id, options }) {
  if (!globalThis.qwebrEditorInstances?.[id] || String(options['read-only']) === 'true') return false;
  return !document.getElementById(`qwebr-interactive-area-${id}`).closest('[hidden]:not(section), .tab-pane:not(.active), .collapse:not(.show)');
};

// Function to find the cell that code for variables in `envir` goes to from the
// window: the one used last, or the closest one to the middle of the screen.
globalThis.qwebrCellFor = function (envir = 'global') {
  const cells = qwebrCellDetails.filter((cell) => {
    if (!qwebrTakesCode(cell)) return false;
    const own = cell.options.envir || 'global';
    return own === envir || (envir === 'global' && cell.options.inherit !== 'false');
  }).map(({ id, options }) => ({ id, options, area: document.getElementById(`qwebr-interactive-area-${id}`) }));
  const away = ({ area }) => {
    const { top, bottom } = area.getBoundingClientRect();
    // Those on other slides have no place.
    return area.offsetWidth ? Math.abs((top + bottom - innerHeight) / 2) : Infinity;
  };
  const found = cells.find(({ area }) => area === qwebrLastCell) ?? cells.sort((one, other) => away(one) - away(other))[0];
  return found && { id: found.id, area: found.area, name: qwebrCellName(found.options.label, found.id) };
}

// Function to add a line at the end of a cell's code
globalThis.qwebrAddCode = function (qwebrCounter, code) {
  const model = qwebrEditorInstances[qwebrCounter].getModel();
  const { endLineNumber, endColumn } = model.getFullModelRange();
  const range = { startLineNumber: endLineNumber, startColumn: endColumn, endLineNumber, endColumn };
  qwebrEditCode(qwebrCounter, range, (model.getLineContent(endLineNumber).trim() ? '\n' : '') + code);
};

// Function to put other code in the place of a cell's, and to go there
globalThis.qwebrReplaceCode = function (qwebrCounter, code) {
  const place = document.getElementById(`qwebr-editor-${qwebrCounter}`);
  const slide = place.closest('.reveal .slides section');
  if (slide) {
    const { h, v } = Reveal.getIndices(slide);
    Reveal.slide(h, v);
  } else {
    place.scrollIntoView({ block: 'center' });
  }
  qwebrEditCode(qwebrCounter, qwebrEditorInstances[qwebrCounter].getModel().getFullModelRange(), code);
};

// Function to change a cell's code, which Undo takes back, and to go on typing at its end
function qwebrEditCode(qwebrCounter, range, text) {
  const editor = qwebrEditorInstances[qwebrCounter];
  const model = editor.getModel();
  editor.pushUndoStop();
  editor.executeEdits('quarto-webr', [{ range, text }]);
  editor.pushUndoStop();
  editor.setPosition({ lineNumber: model.getLineCount(), column: model.getLineMaxColumn(model.getLineCount()) });
  editor.revealLine(model.getLineCount());
  editor.focus();
}

// Function that dispatches the creation request
globalThis.qwebrCreateHTMLElement = function (
  cellData
) {

  // Extract key components
  const evalType = cellData.options.context;
  const qwebrCounter = cellData.id;

  // We make an assumption that insertion points are defined by the Lua filter as:
  // qwebr-insertion-location-{qwebrCounter} 
  const elementLocator = document.getElementById(`qwebr-insertion-location-${qwebrCounter}`);

  // Figure out the routine to use to insert the element.
  let qwebrElement;
  switch ( evalType ) {
    case EvalTypes.Interactive:
      qwebrElement = qwebrCreateInteractiveElement(qwebrCounter, cellData.options);
      // Only pages with exercises have these functions.
      if (cellData.options.exercise === 'true') {
        qwebrAddHelp(qwebrElement, qwebrCounter, cellData.options.label);
        qwebrAddCheck(qwebrElement, cellData);
      }
      if (cellData.sliders?.length) qwebrElement.querySelector('.qwebr-console-area').before(qwebrCreateSliders(cellData));
      qwebrUpdateRunButtons(qwebrElement);
      break;
    case EvalTypes.Output: 
      qwebrElement = qwebrCreateNonInteractiveOutputElement(qwebrCounter, cellData.options);
      break;
    case EvalTypes.Setup: 
      qwebrElement = qwebrCreateNonInteractiveSetupElement(qwebrCounter, cellData.options);
      break;
    default: 
      qwebrElement = document.createElement('div');
      qwebrElement.textContent = 'Error creating `quarto-webr` element';
  }

  if (qwebrSavedEdit(cellData) !== null) {
    qwebrElement.querySelector('.qwebr-cell-status').textContent = qwebrRestoredNote;
    qwebrElement.querySelector('.qwebr-button-reset').hidden = false;
  }

  // Insert the dynamically generated object at the document location.
  elementLocator.appendChild(qwebrElement);
};

// Function that setups the interactive element creation
globalThis.qwebrCreateInteractiveElement = function (qwebrCounter, qwebrOptions) {

  // Create main div element
  var mainDiv = document.createElement('div');
  mainDiv.id = 'qwebr-interactive-area-' + qwebrCounter;
  mainDiv.className = `qwebr-interactive-area`;
  if (qwebrOptions.classes) {
    mainDiv.className += " " + qwebrOptions.classes
  }

  // Add a unique cell identifier that users can customize
  if (qwebrOptions.label) {
    mainDiv.setAttribute('data-id', qwebrOptions.label);
  }

  // Create toolbar div
  var toolbarDiv = document.createElement('div');
  toolbarDiv.className = 'qwebr-editor-toolbar';
  toolbarDiv.id = 'qwebr-editor-toolbar-' + qwebrCounter;

  // Create a div to hold the left buttons
  var leftButtonsDiv = document.createElement('div');
  leftButtonsDiv.className = 'qwebr-editor-toolbar-left-buttons';

  // Create a div to hold the right buttons
  var rightButtonsDiv = document.createElement('div');
  rightButtonsDiv.className = 'qwebr-editor-toolbar-right-buttons';

  // Create Run button
  var runCodeButton = qwebrToolbarButton('run', qwebrCounter, 'Run code (Shift + Enter)', qwebrIcon('play'), 'Run');

  // Number the last run
  var runNumberSpan = document.createElement('span');
  runNumberSpan.className = 'qwebr-run-number';

  // Say why the cell can't run, if R couldn't start
  var loadingSpan = document.createElement('span');
  loadingSpan.className = 'qwebr-cell-loading';

  // Say how the last run went
  var statusSpan = document.createElement('span');
  statusSpan.id = 'qwebr-cell-status-' + qwebrCounter;
  statusSpan.className = 'qwebr-cell-status';
  statusSpan.setAttribute('aria-live', 'polite');

  // Create Reset button, which shows once the code has changed
  const resetText = document.createElement('span');
  resetText.textContent = 'Reset';
  var resetButton = qwebrToolbarButton('reset', qwebrCounter, 'Go back to the original code', qwebrIcon('rotate-left'), resetText);
  resetButton.setAttribute('aria-label', 'Reset code');
  resetButton.hidden = true;

  // Create Copy button
  var copyButton = qwebrToolbarButton('copy', qwebrCounter, 'Copy code', qwebrIcon('copy'));
  copyButton.setAttribute('aria-label', 'Copy code');

  // Keep everything about running on the left, and about the code on the right
  leftButtonsDiv.append(...qwebrLanguageLogo(), runCodeButton, runNumberSpan, loadingSpan, statusSpan);
  const { tag, variables } = qwebrEnvironmentTag(qwebrCounter, qwebrOptions);
  // Authors can leave the expanded view out of the page.
  const expandButton = globalThis.qwebrExpandButton?.(mainDiv) ?? [];
  rightButtonsDiv.append(...(tag ? [tag] : []), resetButton, copyButton, ...expandButton);

  // Create console area div
  var consoleAreaDiv = document.createElement('div');
  consoleAreaDiv.id = 'qwebr-console-area-' + qwebrCounter;
  consoleAreaDiv.className = 'qwebr-console-area';

  // Create editor div
  var editorDiv = document.createElement('div');
  editorDiv.id = 'qwebr-editor-' + qwebrCounter;
  editorDiv.className = 'qwebr-editor';

  // Create the line that says what a busy cell is doing
  var activityDiv = document.createElement('div');
  activityDiv.className = 'qwebr-activity';
  activityDiv.hidden = true;
  var spinnerSpan = document.createElement('span');
  spinnerSpan.className = 'qwebr-icon-spinner';
  spinnerSpan.setAttribute('aria-hidden', 'true');
  var messageSpan = document.createElement('span');
  messageSpan.className = 'qwebr-activity-message';
  messageSpan.setAttribute('aria-live', 'polite');
  // Apart from the message, so screen readers don't read out every second
  var timeSpan = document.createElement('span');
  timeSpan.className = 'qwebr-activity-time';
  // Create Stop button, which is there only while there is something to stop
  var stopButton = qwebrToolbarButton('stop', qwebrCounter, 'Stop', qwebrIcon('stop'), 'Stop');
  stopButton.addEventListener('click', () => {
    if (!qwebrPanel.withdraw(qwebrCounter)) qwebrStopCell(qwebrCounter);
  });
  activityDiv.append(spinnerSpan, messageSpan, ' ', timeSpan, ' ', stopButton);

  // Create output code area div
  var outputCodeAreaDiv = document.createElement('div');
  outputCodeAreaDiv.id = 'qwebr-output-code-area-' + qwebrCounter;
  outputCodeAreaDiv.className = 'qwebr-output-code-area';
  outputCodeAreaDiv.setAttribute('aria-live', 'polite');

  // Create output graph area div
  var outputGraphAreaDiv = document.createElement('div');
  outputGraphAreaDiv.id = 'qwebr-output-graph-area-' + qwebrCounter;
  outputGraphAreaDiv.className = 'qwebr-output-graph-area';

  // Append buttons to the toolbar
  toolbarDiv.appendChild(leftButtonsDiv);
  toolbarDiv.appendChild(rightButtonsDiv);

  // Append all elements to the main div
  mainDiv.appendChild(toolbarDiv);
  if (variables) mainDiv.appendChild(variables.root);
  consoleAreaDiv.appendChild(editorDiv);
  consoleAreaDiv.appendChild(activityDiv);
  consoleAreaDiv.appendChild(outputCodeAreaDiv);
  mainDiv.appendChild(consoleAreaDiv);
  mainDiv.appendChild(outputGraphAreaDiv);

  return mainDiv;
}

// Function that adds output structure for non-interactive output
globalThis.qwebrCreateNonInteractiveOutputElement = function(qwebrCounter, qwebrOptions) {
  // Create main div element
  var mainDiv = document.createElement('div');
  mainDiv.id = 'qwebr-noninteractive-area-' + qwebrCounter;
  mainDiv.className = `qwebr-noninteractive-area`;
  if (qwebrOptions.classes) {
    mainDiv.className += " " + qwebrOptions.classes
  }
  
  // Add a unique cell identifier that users can customize
  if (qwebrOptions.label) {
    mainDiv.setAttribute('data-id', qwebrOptions.label);
  }
  
  // Create a status container div
  var statusContainer = createLoadingContainer(qwebrCounter);

  // Create output code area div
  var outputCodeAreaDiv = document.createElement('div');
  outputCodeAreaDiv.id = 'qwebr-output-code-area-' + qwebrCounter;
  outputCodeAreaDiv.className = 'qwebr-output-code-area';
  outputCodeAreaDiv.setAttribute('aria-live', 'polite');

  // Create output graph area div
  var outputGraphAreaDiv = document.createElement('div');
  outputGraphAreaDiv.id = 'qwebr-output-graph-area-' + qwebrCounter;
  outputGraphAreaDiv.className = 'qwebr-output-graph-area';

  // Append all elements to the main div
  mainDiv.appendChild(statusContainer);
  mainDiv.appendChild(outputCodeAreaDiv);
  mainDiv.appendChild(outputGraphAreaDiv);

  return mainDiv;
};

// Function that adds a stub in the page to indicate a setup cell was used.
globalThis.qwebrCreateNonInteractiveSetupElement = function(qwebrCounter, qwebrOptions) {
  // Create main div element
  var mainDiv = document.createElement('div');
  mainDiv.id = `qwebr-noninteractive-setup-area-${qwebrCounter}`;
  mainDiv.className = `qwebr-noninteractive-setup-area`;
  if (qwebrOptions.classes) {
    mainDiv.className += " " + qwebrOptions.classes
  }


  // Add a unique cell identifier that users can customize
  if (qwebrOptions.label) {
    mainDiv.setAttribute('data-id', qwebrOptions.label);
  }

  // Create a status container div
  var statusContainer = createLoadingContainer(qwebrCounter);

  // Append status onto the main div
  mainDiv.appendChild(statusContainer);

  return mainDiv;
}


// Function to create loading container with specified ID
globalThis.createLoadingContainer = function(qwebrCounter) {

  // Create a status container
  const container = document.createElement('div');
  container.id = `qwebr-non-interactive-loading-container-${qwebrCounter}`;
  container.className = 'qwebr-non-interactive-loading-container qwebr-cell-needs-evaluation';
  // On a page that waits for a reader, the cell they run says what it waits for.
  container.hidden = globalThis.qwebrWaits === true;

  // Create an R project logo to indicate its a code space
  const rProjectIcon = qwebrIcon('r-project');
  rProjectIcon.classList.add('qwebr-r-project-logo');

  // Setup a loading icon
  const spinnerIcon = document.createElement('span');
  spinnerIcon.className = 'qwebr-icon-spinner';
  spinnerIcon.setAttribute('aria-hidden', 'true');

  // Add a section for status text
  const statusText = document.createElement('p');
  statusText.id = `qwebr-status-text-${qwebrCounter}`;
  statusText.className = `qwebr-status-text qwebr-cell-needs-evaluation`;
  statusText.textContent = 'Loading R…';

  // Incorporate an inner container
  const innerContainer = document.createElement('div');

  // Append elements to the inner container
  innerContainer.appendChild(spinnerIcon);
  innerContainer.appendChild(statusText);

  // Append elements to the main container
  container.appendChild(rProjectIcon);
  container.appendChild(innerContainer);

  return container;
}