// Define a global storage and retrieval solution ----

// Store commands executed in R, as { label, code, date }
globalThis.qwebrRCommandHistory = [];

// Function to retrieve the command history
globalThis.qwebrFormatRHistory = function() {
   return qwebrRCommandHistory
    .map(({ label, code, date }) => `# Ran code in ${label} at ${date.toLocaleString()} ----\n${code}`)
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

// Function to show one run: the cell and time above its code
function qwebrHistoryRun({ label, code, date }) {
    const run = document.createElement('section');
    run.className = 'qwebr-history-run';

    const header = document.createElement('header');
    const name = document.createElement('span');
    name.className = 'qwebr-history-label';
    name.textContent = label;
    const time = document.createElement('time');
    time.dateTime = date.toISOString();
    time.title = date.toLocaleString();
    time.textContent = date.toLocaleTimeString();
    header.append(name, time);

    const pre = document.createElement('pre');
    pre.textContent = code;
    qwebrColourCode(pre, code);

    run.append(header, pre);
    return run;
}

// Function to create a button for the bottom of the window
function qwebrHistoryButton(className, text, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `btn ${className}`;
    button.textContent = text;
    button.addEventListener('click', onClick);
    return button;
}

// Function to open the window with everything that has run so far
globalThis.qwebrOpenHistory = function() {
    let dialog = document.getElementById('qwebr-history-dialog');
    if (!dialog) {
        dialog = document.createElement('dialog');
        dialog.id = 'qwebr-history-dialog';
        dialog.className = 'qwebr-dialog';
        dialog.setAttribute('aria-labelledby', 'qwebr-history-dialog-title');
        document.body.appendChild(dialog);
    }

    const heading = document.createElement('h2');
    heading.id = 'qwebr-history-dialog-title';
    heading.textContent = 'R history';

    const list = document.createElement('div');
    list.className = 'qwebr-history-list';
    list.append(...qwebrRCommandHistory.map(qwebrHistoryRun));
    if (qwebrRCommandHistory.length) {
        // Lets keyboard users scroll it.
        list.tabIndex = 0;
        list.setAttribute('role', 'region');
        list.setAttribute('aria-labelledby', heading.id);
    } else {
        const empty = document.createElement('p');
        empty.textContent = 'No code has been run yet.';
        list.append(empty);
    }

    const actions = document.createElement('div');
    actions.className = 'qwebr-dialog-actions';
    const download = qwebrHistoryButton('btn-primary', 'Download .R', downloadRHistory);
    download.disabled = !qwebrRCommandHistory.length;
    const close = qwebrHistoryButton('btn-secondary', 'Close', () => {
        if (typeof dialog.close === 'function') dialog.close();
        else dialog.removeAttribute('open');
    });
    // Otherwise the list, which comes first, opens with a focus ring.
    close.autofocus = true;
    actions.append(download, close);

    dialog.replaceChildren(heading, list, actions);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    // The latest run is what people usually come for.
    list.scrollTop = list.scrollHeight;
}
