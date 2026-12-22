// Function to verify a given JavaScript Object is empty
globalThis.qwebrIsObjectEmpty = function (arr) {
    return Object.keys(arr).length === 0;
}

// Global version of the Escape HTML function that converts HTML
// characters to their HTML entities.
globalThis.qwebrEscapeHTMLCharacters = function(unsafe) {
    return unsafe
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
};

// Passthrough results
globalThis.qwebrIdentity = function(x) {
    return x;
};

// Append a comment
globalThis.qwebrPrefixComment = function(x, comment) {
    return `${comment}${x}`;
};

// Function to store the code in the history
globalThis.qwebrLogCodeToHistory = function(codeToRun, options) {
    qwebrRCommandHistory.push({ label: options.label, code: codeToRun, date: new Date() });
};

// Function to sort R's output lines into "stdout", "message", "warning" and
// "error". R prints all but the first kind to the same place.
globalThis.qwebrSortOutput = function(events) {
    let warning = "";
    const lines = events
        .filter(({ type }) => type === "stdout" || type === "stderr")
        .map(({ type, data }) => {
            if (type === "stdout") {
                warning = "";
                return { type, data, kind: "stdout" };
            }
            if (/^Warning messages?:/.test(data)) {
                // R held these back until the code ended, so only they follow.
                warning = "rest";
            } else if (/^Warning(:| in )/.test(data)) {
                warning = "indented";
            } else if (warning === "indented" && !/^\s/.test(data)) {
                warning = "";
            }
            return { type, data, kind: warning ? "warning" : "message" };
        });

    // An error ends the code, so nothing else is printed after it.
    const end = lines.findLastIndex(({ type }) => type === "stdout") + 1;
    const start = lines.findIndex(({ data }, n) => n >= end && /^Error(:| in )/.test(data));
    if (start !== -1) lines.slice(start).forEach((line) => { line.kind = "error"; });
    return lines;
};

// Function to show lines of output, without a gap if there are none
function qwebrOutputBlock(html, fontSize) {
    const pre = document.createElement("pre");
    const div = document.createElement("div");
    div.innerHTML = html;
    pre.style.fontSize = `${fontSize}px`;
    pre.appendChild(div);
    return pre;
}

const qwebrDownloadIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false"><path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5"/><path d="M7.646 11.854a.5.5 0 0 0 .708 0l3-3a.5.5 0 0 0-.708-.708L8.5 10.293V1.5a.5.5 0 0 0-1 0v8.793L5.354 8.146a.5.5 0 1 0-.708.708z"/></svg>`;

// Function to show one plot with a button that downloads it
function qwebrPlot(img, index, options, defaultWidth) {
    const label = options["label"] || "plot";
    const plot = document.createElement("div");
    plot.className = "qwebr-canvas-image-plot";
    plot.style.width = options["out-width"] || defaultWidth;

    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    if (options["out-height"]) {
        canvas.style.height = options["out-height"];
    }
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", options["fig-alt"] || options["fig-cap"] || `Plot ${index} from ${label}`);
    canvas.getContext("2d").drawImage(img, 0, 0, img.width, img.height);

    const downloadButton = document.createElement("button");
    downloadButton.type = "button";
    downloadButton.className = "qwebr-canvas-image-download-btn";
    downloadButton.title = "Download image";
    downloadButton.setAttribute("aria-label", "Download image");
    downloadButton.innerHTML = qwebrDownloadIcon;
    downloadButton.addEventListener("click", () => {
        const link = document.createElement("a");
        link.href = canvas.toDataURL("image/png");
        link.download = `${label}-${index}.png`;
        link.click();
    });

    plot.append(canvas, downloadButton);
    return plot;
}

// Function to parse the pager results
globalThis.qwebrParseTypePager = async function (msg) {

    // Split out the event data
    const { path, title, deleteFile } = msg.data;

    // Process the pager data by reading the information from disk
    const paged_data = await mainWebR.FS.readFile(path).then((data) => {
        // Obtain the file content
        let content = new TextDecoder().decode(data);

        // Remove excessive backspace characters until none remain
        while(content.match(/.[\b]/)){
            content = content.replace(/.[\b]/g, '');
        }

        // Returned cleaned data
        return content;
    });

    // Unlink file if needed
    if (deleteFile) {
        await mainWebR.FS.unlink(path);
    }

    // Return extracted data with spaces
    return paged_data;
};


// Function to parse the browse results
globalThis.qwebrParseTypeBrowse = async function (msg) {

    // msg.type === "browse"
    const path = msg.data.url;

    // Process the browse data by reading the information from disk
    const browse_data = await mainWebR.FS.readFile(path).then((data) => {
        // Obtain the file content
        let content = new TextDecoder().decode(data);

        return content;
    });

    // Return extracted data as-is
    return browse_data;
};

// Function to run the code using webR and parse the output
globalThis.qwebrComputeEngine = async function(
    codeToRun,
    elements,
    options) {

    // Call into the R compute engine that persists within the document scope.
    // To be prepared for all scenarios, the following happens:
    // 1. We setup a canvas device to write to by making a namespace call into the {webr} package
    // 2. We use values inside of the options array to set the figure size.
    // 3. We capture the output stream information (STDOUT and STERR)
    // 4. We disable the current device's image creation.
    // 5. Piece-wise parse the results into the different output areas

    // Create a pager variable for help/file contents
    let pager = [];

    // Handle how output is processed
    let showMarkup = options.results === "markup" && options.output !== "asis";
    let processOutput;

    if (showMarkup) {
        processOutput = qwebrEscapeHTMLCharacters;
    } else {
        processOutput = qwebrIdentity;
    }

    // ----
    // Convert from Inches to Pixels by using DPI (dots per inch)
    // for bitmap devices (dpi * inches = pixels)
    let fig_width = options["fig-width"] * options["dpi"];
    let fig_height = options["fig-height"] * options["dpi"];

    // Initialize webR
    await mainWebR.init();

    // Configure capture output
    let captureOutputOptions = {
        withAutoprint: true,
        captureStreams: true,
        captureConditions: false,
        // env: webR.objs.emptyEnv, // maintain a global environment for webR v0.2.0
    };

    // Determine if the browser supports OffScreen
    if (qwebrOffScreenCanvasSupport()) {
        // Mirror default options of webr::canvas()
        // with changes to figure height and width.
        captureOutputOptions.captureGraphics = {
            width: fig_width,
            height: fig_height,
            bg: "white", // default: transparent
            pointsize: 12,
            capture: true
        };
    }  else {
        // Disable generating graphics
        captureOutputOptions.captureGraphics = false;
    }

    // Store the code to run in history
    qwebrLogCodeToHistory(codeToRun, options);

    // Setup a webR canvas by making a namespace call into the {webr} package
    // Evaluate the R code
    // Remove the active canvas silently
    const start = performance.now();
    const result = await mainWebRCodeShelter.captureR(
        `${codeToRun}`,
        captureOutputOptions
    );
    const ms = performance.now() - start;

    // An R error doesn't throw here. R only prints it.
    const lines = qwebrSortOutput(result.output);
    const error = lines.some(({ kind }) => kind === "error");

    // -----

    // Start attempting to parse the result data
    processResultOutput:try {

        // Avoid running through output processing
        if (options.results === "hide" || options.output === "false") {
            break processResultOutput;
        }

        // Require both `warning` and `message` to be true to display either.
        // Errors always show: code that fails in silence helps nobody.
        const showConditions = options.warning === "true" && options.message === "true";
        const toHTML = ({ type, data, kind }, index) => {
            const className = `qwebr-output-code-${type}`;
            const kindClass = type === "stderr" ? ` qwebr-output-code-${kind}` : "";
            const outputResult = qwebrPrefixComment(processOutput(data), options.comment);
            return `<code id="${className}-editor-${elements.id}-result-${index + 1}" class="${className}${kindClass}">${outputResult}</code>`;
        };
        const shown = lines.filter(({ kind }) => kind === "stdout" || kind === "error" || showConditions);
        const out = shown.filter(({ kind }) => kind !== "error").map(toHTML).join("\n");
        const errorOut = shown.filter(({ kind }) => kind === "error").map(toHTML).join("\n");


        // Clean the state
        // We're now able to process pager events.
        // As a result, we cannot maintain a true 1-to-1 output order
        // without individually feeding each line
        const msgs = await mainWebR.flush();

        // Use `map` to process the filtered "pager" events asynchronously
        const pager = [];
        const browse = [];

        await Promise.all(
            msgs.map(
                async (msg) => {

                    const msgType = msg.type || "unknown";

                    switch(msgType) {
                        case 'pager':
                            const pager_data = await qwebrParseTypePager(msg);
                            pager.push(pager_data);
                            break;
                        case 'browse':
                            const browse_data = await qwebrParseTypeBrowse(msg);
                            browse.push(browse_data);
                            break;
                    }
                    return;
                }
            )
        );

        // Nullify the output area of content
        elements.outputCodeDiv.innerHTML = "";
        elements.outputGraphDiv.innerHTML = "";

        // Match the size of Quarto's own code blocks, or that of the editor on slides
        const fontSize = qwebrScaledFontSize(elements.outputCodeDiv, options)
            * (document.body.classList.contains("reveal") ? 1 : 0.875);

        if (/\S/.test(out)) {
            elements.outputCodeDiv.appendChild(qwebrOutputBlock(out, fontSize));
        }

        if (errorOut) {
            const errorDiv = document.createElement("div");
            errorDiv.className = "qwebr-output-error";
            errorDiv.appendChild(qwebrOutputBlock(errorOut, fontSize));
            elements.outputCodeDiv.appendChild(errorDiv);
        }

        // Determine if we have graphs to display
        if (result.images.length > 0) {

            // Create figure element
            const figureElement = document.createElement("figure");
            figureElement.className = "qwebr-canvas-image";

            // Place each rendered graphic onto a canvas element
            result.images.forEach((img, index) => {
                figureElement.appendChild(qwebrPlot(img, index + 1, options, `${fig_width}px`));
            });

            if (options['fig-cap']) {
                // Create figcaption element
                const figcaptionElement = document.createElement('figcaption');
                figcaptionElement.textContent = options['fig-cap'];
                // Append figcaption to figure
                figureElement.appendChild(figcaptionElement);
            }

            elements.outputGraphDiv.appendChild(figureElement);

        }

        // Display the pager data
        if (pager.length > 0) {
            // Use the `pre` element to preserve whitespace.
            pager.forEach((paged_data, index) => {
                const pre_pager = document.createElement("pre");
                pre_pager.innerText = paged_data;
                pre_pager.classList.add("qwebr-output-code-pager");
                pre_pager.setAttribute("id", `qwebr-output-code-pager-editor-${elements.id}-result-${index + 1}`);
                elements.outputCodeDiv.appendChild(pre_pager);
            });
        }

        // Display the browse data
        if (browse.length > 0) {
            // Use the `pre` element to preserve whitespace.
            browse.forEach((browse_data, index) => {
                const iframe_browse = document.createElement('iframe');
                iframe_browse.classList.add("qwebr-output-code-browse");
                iframe_browse.setAttribute("id", `qwebr-output-code-browse-editor-${elements.id}-result-${index + 1}`);
                iframe_browse.style.width = "100%";
                iframe_browse.style.minHeight = "500px";
                elements.outputCodeDiv.appendChild(iframe_browse);

                iframe_browse.contentWindow.document.open();
                iframe_browse.contentWindow.document.write(browse_data);
                iframe_browse.contentWindow.document.close();
            });
        }
    } finally {
        // Clean up the remaining code
        mainWebRCodeShelter.purge();
    }

    return { error, ms };
};

// The runs that have not finished, and the last of them
let qwebrUnfinishedRuns = 0;
let qwebrLastRun = Promise.resolve();

// Function to execute the code (accepts code as an argument). Tells whether it
// ended with an R error. R does one thing at a time, and the keyboard can start
// a cell during another run, so this one may have to wait.
globalThis.qwebrExecuteCode = async function (codeToRun, id, options = {}) {
    const start = () => qwebrRunCode(codeToRun, id, options);
    let run;
    if (qwebrUnfinishedRuns++ === 0) {
        run = start();
    } else {
        if (document.getElementById(`qwebr-interactive-area-${id}`)?.dataset.phase !== "running") {
            qwebrShowCellPhase(id, "queued");
        }
        run = qwebrLastRun.then(start);
    }
    qwebrLastRun = run.catch(() => {}).then(() => { qwebrUnfinishedRuns--; });
    return run;
}

// Function to execute the code once it is its turn
async function qwebrRunCode(
    codeToRun,
    id,
    options = {}) {

    // If options are not passed, we fall back on the bare minimum to handle the computation
    if (qwebrIsObjectEmpty(options)) {
        options = {
            "context": "interactive",
            "fig-width": 7, "fig-height": 5,
            "out-width": "700px", "out-height": "",
            "dpi": 72,
            "results": "markup",
            "warning": "true", "message": "true",
        };
    }

    // Next, we access the compute areas values
    const elements = {
        runButton: document.getElementById(`qwebr-button-run-${id}`),
        outputCodeDiv: document.getElementById(`qwebr-output-code-area-${id}`),
        outputGraphDiv: document.getElementById(`qwebr-output-graph-area-${id}`),
        id: id,
    }

    // A disabled button loses the keyboard
    const hadFocus = elements.runButton !== null && document.activeElement === elements.runButton;

    // Disallowing execution of other code cells
    document.querySelectorAll(".qwebr-button-run").forEach((btn) => {
        btn.disabled = true;
    });

    // Evaluate the code and parse the output into the document
    qwebrCellStarted(id);
    let error = true, ms = 0;
    try {
        ({ error, ms } = await qwebrComputeEngine(codeToRun, elements, options));
    } finally {
        // Switch to allowing execution of code
        document.querySelectorAll(".qwebr-button-run").forEach((btn) => {
            btn.disabled = false;
        });
        if (hadFocus && document.activeElement === document.body) {
            elements.runButton.focus({ preventScroll: true });
        }
        qwebrCellFinished(id, error, ms);
    }
    return { error };
}
