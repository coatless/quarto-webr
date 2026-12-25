// Define a global storage and retrieval solution ----

// Everything that has run in R, as { label, code, hidden, part, date, number, context,
// id, target, result }, with { restart, date } where R was restarted. `part` says that
// it was only some of the cell's code, `target` is where the cell is on the page, and
// `result` stays empty until the run is over. `slider` says that one started it.
globalThis.qwebrRCommandHistory = [];

// Setup and output cells run by themselves, which the numbers leave out.
const qwebrUnnumbered = { setup: 'Setup', output: 'Output' };

// Stands in for the code of cells with `history: false`
const qwebrHiddenCode = 'The code of this cell is hidden.';

// Function to name a cell: its label, or "cell 3" if the author gave it none
globalThis.qwebrCellName = function(label, id = '') {
    return (label || `cell ${id}`).replace(/^unnamed-chunk-(\d+)$/, 'cell $1');
}

// Function to add an entry, also to the window if that is open
function qwebrAddToHistory(entry) {
    qwebrRCommandHistory.push(entry);
    if (qwebrHistoryList?.isConnected && qwebrHistoryList.closest('[open]')) qwebrShowEntry(entry);
    return entry;
}

// Function to note a run that has just started. Returns its entry.
globalThis.qwebrLogRun = function(options, code, { id = null, number = null, part = false, slider = false, date = new Date() } = {}) {
    const hidden = String(options.history) === 'false';
    return qwebrAddToHistory({
        label: options.label, code: hidden ? '' : code, hidden, part, slider, date, number,
        context: options.context,
        id,
        target: id === null ? null : `qwebr-insertion-location-${id}`,
        result: null,
    });
}

// Function to let a run take the place of the last one, if that also came from a slider
// of this cell. Returns its entry, or null.
globalThis.qwebrLogAgain = function(id, code) {
    const entry = qwebrRCommandHistory.at(-1);
    if (!entry?.slider || entry.id !== id) return null;
    Object.assign(entry, { code: entry.hidden ? '' : code, date: new Date(), result: null });
    const { element } = entry;
    if (element) element.replaceWith(qwebrEntryElement(entry));
    return entry;
}

// Function to note how a run went once it is over
globalThis.qwebrFinishRun = function(entry, result) {
    entry.result = result;
    if (entry.element) qwebrShowResult(entry);
}

// Function to note that the variables are gone, and that the numbers start again
globalThis.qwebrLogRestart = function(date = new Date()) {
    const last = qwebrRCommandHistory.at(-1);
    if (last && !last.restart) qwebrAddToHistory({ restart: true, date });
}

// Function to retrieve the command history. RStudio shows each line that ends
// with "----" in the outline of a script.
globalThis.qwebrFormatRHistory = function() {
   return qwebrRCommandHistory
    .map(({ restart, label, code, hidden, date, number, context, result }) => {
        const at = date.toLocaleString();
        if (restart) return `# R restarted, ${at} ----`;
        const kind = number ? `Run ${number}` : qwebrUnnumbered[context] ?? 'Run';
        const end = result?.stopped ? ', stopped' : result?.error ? ', ended with an error' : '';
        return `# ${kind}: ${qwebrCellName(label)}, ${at}${end} ----\n${hidden ? `# ${qwebrHiddenCode}` : code}`;
    })
    .join("\n\n");
}

// Function to format the current date and time to
// a string with the format YYYY-MM-DD-HH-MM-SS
function formatDateTime() {
    const now = new Date();

    const year = now.getFullYear();
    const day = String(now.getDate()).padStart(2, '0');
    const month = String(now.getMonth() + 1).padStart(2, '0'); // Months are zero-based
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    const seconds = String(now.getSeconds()).padStart(2, '0');

    return `${year}-${month}-${day}-${hours}-${minutes}-${seconds}`;
}


// Function to convert document title with datetime to a safe filename
function safeFileName() {
    // Get the current page title
    let pageTitle = document.title;

    // Combine the current page title with the current date and time
    let pageNameWithDateTime = `Rhistory-${pageTitle}-${formatDateTime()}`;

    // Replace unsafe characters with safe alternatives
    let safeFilename = pageNameWithDateTime.replace(/[\\/:\*\?! "<>\|]/g, '-');

    return safeFilename;
}


// Function to download list contents as text file
function downloadRHistory() {
    // Get the current page title + datetime and use it as the filename
    const filename = `${safeFileName()}.R`;

    // Get the text contents of the R History list
    const text = qwebrFormatRHistory();

    // Create a new Blob object with the text contents
    const blob = new Blob([text], { type: 'text/plain' });
  
    // Create a new anchor element for the download
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = URL.createObjectURL(blob);
    a.download = filename;

    // Append the anchor to the body, click it, and remove it
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
}

// The history window ----

// Monaco token types that get a colour, named after their first part.
const qwebrColouredTokens = ['keyword', 'constant', 'string', 'comment', 'number', 'tag'];

// Function to colour the R code in `pre` as the cell editors do. It only wraps
// the text in spans, so it still copies exactly. Without Monaco the code stays plain.
async function qwebrColourCode(pre, code) {
    try {
        await new Promise((resolve, reject) => require(['vs/editor/editor.main'], resolve, reject));
        // `tokenize` needs the R grammar, which `colorize` waits for.
        await monaco.editor.colorize('', 'r', {});
        const lines = code.split('\n');
        const parts = monaco.editor.tokenize(code, 'r').flatMap((tokens, n) => {
            const spans = tokens.map(({ offset, type }, i) => {
                const text = lines[n].slice(offset, tokens[i + 1]?.offset);
                const kind = type.split('.')[0];
                if (!qwebrColouredTokens.includes(kind)) return text;
                const span = document.createElement('span');
                span.className = `qwebr-code-${kind}`;
                span.textContent = text;
                return span;
            });
            return n ? ['\n', ...spans] : spans;
        });
        pre.replaceChildren(...parts);
    } catch {
        pre.textContent = code;
    }
}

// The entries in the window, from the first time it opens
let qwebrHistoryList = null;

// Function to create an element with text or other elements in it
globalThis.qwebrElement = function(tag, className, ...contents) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.append(...contents);
    return element;
}

function qwebrTimeElement(date) {
    const time = qwebrElement('time', '', date.toLocaleTimeString());
    time.dateTime = date.toISOString();
    time.title = date.toLocaleString();
    return time;
}

// Function to create a button that copies the code of a run
function qwebrCopyRunButton({ number, code }) {
    const button = qwebrElement('button', 'qwebr-button qwebr-button-copy', qwebrIcon('copy'));
    button.type = 'button';
    button.title = 'Copy code';
    button.setAttribute('aria-label', number ? `Copy the code of run ${number}` : 'Copy code');
    let timer = null;
    button.addEventListener('click', () => {
        navigator.clipboard?.writeText(code).then(() => {
            button.replaceChildren(qwebrIcon('check'));
            clearTimeout(timer);
            timer = setTimeout(() => button.replaceChildren(qwebrIcon('copy')), 2000);
        }, () => {});
    });
    return button;
}

// Function to create a button that puts the code of a run back into its cell. Runs of
// only a part of the code have none, as the rest would be gone.
function qwebrReuseRunButton({ id, code, hidden, part, number }) {
    const cell = id !== null && !hidden && !part && qwebrCellDetails.find((each) => each.id === id);
    if (!cell || !qwebrTakesCode(cell)) return [];
    const button = qwebrElement('button', 'qwebr-button qwebr-button-reuse', qwebrIcon('reply'), qwebrElement('span', '', 'Reuse'));
    button.type = 'button';
    button.title = `Put this code back into “${qwebrCellName(cell.options.label, id)}”`;
    button.setAttribute('aria-label', `Reuse the code of run ${number}`);
    button.addEventListener('click', () => {
        qwebrHistoryDialog.close();
        globalThis.qwebrExpandedView?.follow(id);
        qwebrReplaceCode(id, code);
    });
    return [button];
}

// Function to say in the window how a run went. Hidden cells leave it out.
function qwebrShowResult({ element, number, result }) {
    const status = element.querySelector('.qwebr-cell-status');
    const phase = !result ? 'running' : result.stopped ? 'stopped' : result.error ? 'error' : 'done';
    element.dataset.phase = phase;
    if (result) qwebrFillStatus(status, phase, result.ms);
    else if (number) status.textContent = 'Running';
}

// Function to show one entry: what ran and how it went, above its code
function qwebrEntryElement(entry) {
    const { restart, id, label, code, hidden, date, number, context, target } = entry;
    if (restart) return qwebrElement('div', 'qwebr-history-restart', 'R restarted ', qwebrTimeElement(date));

    const kind = qwebrElement('span', 'qwebr-run-number');
    if (number) kind.append(qwebrElement('span', 'qwebr-visually-hidden', 'Run '), `[${number}]`);
    else {
        kind.classList.add('qwebr-history-context');
        kind.append(qwebrUnnumbered[context] ?? '');
    }

    const name = qwebrElement('span', 'qwebr-history-label');
    if (target && document.getElementById(target)) {
        const link = qwebrElement('a', '', qwebrCellName(label));
        link.href = `#${target}`;
        link.title = 'Go to this cell';
        link.addEventListener('click', (event) => {
            qwebrHistoryDialog.close();
            if (globalThis.qwebrExpandedView?.follow(id)) event.preventDefault();
        });
        name.append(link);
    } else {
        name.append(qwebrCellName(label));
    }

    const pre = hidden ? qwebrElement('p', 'qwebr-history-hidden', qwebrHiddenCode) : qwebrElement('pre', '', code);
    if (!hidden) {
        qwebrColourCode(pre, code);
        qwebrMarkHiddenSides(pre);
    }
    entry.element = qwebrElement('section', 'qwebr-history-run',
        qwebrElement('header', '', kind, name, qwebrElement('span', 'qwebr-cell-status'), qwebrTimeElement(date), ...qwebrReuseRunButton(entry), ...(hidden ? [] : [qwebrCopyRunButton(entry)])),
        pre
    );
    qwebrShowResult(entry);
    return entry.element;
}

// Function to add an entry to the open window
function qwebrShowEntry(entry) {
    const list = qwebrHistoryList;
    const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    list.append(qwebrEntryElement(entry));
    // Keep following the latest run, unless the reader has scrolled up.
    if (atEnd) list.scrollTop = list.scrollHeight;
    const count = qwebrRCommandHistory.filter(({ restart }) => !restart).length;
    qwebrHistoryDialog.heading.replaceChildren('R history ', qwebrElement('small', '', count === 1 ? '1 run' : `${count} runs`));
}

// The window, from the first time it opens
let qwebrHistoryDialog = null;

// Function to open the window with everything that has run so far
globalThis.qwebrOpenHistory = function() {
    qwebrHistoryDialog ??= new QwebrDialog('qwebr-history-dialog', 'R history');
    const { element, header, heading, closer } = qwebrHistoryDialog;
    heading.textContent = 'R history';

    const list = qwebrElement('div', 'qwebr-history-list');
    if (qwebrRCommandHistory.length) {
        // Lets keyboard users scroll it.
        list.tabIndex = 0;
        list.setAttribute('role', 'region');
        list.setAttribute('aria-labelledby', heading.id);
    } else {
        list.append(qwebrElement('p', '', 'No code has been run yet.'));
    }

    const download = qwebrElement('button', 'qwebr-button qwebr-dialog-action', qwebrIcon('download'), 'Download .R');
    download.type = 'button';
    download.title = 'Download all of this code as an R script';
    download.addEventListener('click', downloadRHistory);
    header.replaceChildren(heading, ...(qwebrRCommandHistory.length ? [download] : []), closer);

    element.replaceChildren(header, list);
    qwebrHistoryList = list;
    qwebrRCommandHistory.forEach(qwebrShowEntry);
    qwebrHistoryDialog.open();
    // The latest run is what people usually come for.
    list.scrollTop = list.scrollHeight;
}
