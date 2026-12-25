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

// Append a comment
globalThis.qwebrPrefixComment = function(x, comment) {
    return `${comment}${x}`;
};

// Function to write a value as R code. Its strings know the escapes of JSON.
function qwebrValueInR(value) {
    if (value === undefined || value === null) return "NULL";
    if (Array.isArray(value)) return `list(${value.map(qwebrValueInR).join(", ")})`;
    if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
    return JSON.stringify(value);
}

// Function to write a call of one of the functions in qwebr-runtime.R
globalThis.qwebrCallR = function(name, ...values) {
    return `.qwebr$${name}(${values.map(qwebrValueInR).join(", ")})`;
}

// Where the code of a cell runs: the name of its environment, and whether that
// can read the shared one
globalThis.qwebrPlaceOf = function({ envir = "", inherit = "true" }) {
    return [envir, inherit !== "false"];
}

// Function to write the call that runs the code of a cell. An exercise starts
// over each time, unless only a part of its code is to run. R remembers what a
// `check` needs.
function qwebrRunCall(code, options, { id, part = false, check = false }) {
    // Data frames print as text unless the author wants tables.
    const dfPrint = ["kable", "paged"].includes(options["df-print"]) ? [options["df-print"]] : [];
    if (options.exercise !== "true") return qwebrCallR("run", code, ...qwebrPlaceOf(options), ...dfPrint);
    return qwebrCallR("attempt", code, options.label, ...qwebrPlaceOf(options), part, check, qwebrSetupOf(id), ...dfPrint);
}

// webR hands over plots, help pages and widgets apart from the text, and so do we with
// data frames that show as tables. So R leaves a mark in its output where one
// belongs, see `with_marks()` in qwebr-runtime.R. For plots and tables, it tells how
// many there are so far.
const qwebrMark = /\u0002qwebr:(plot|pager|viewer|table|html):(\d+)\u0003/;

// Function to make a line of their own out of the marks in the output
function qwebrSplitMarks(events) {
    return events.flatMap((event) => {
        const mark = event.type === "stderr" && event.data.match(qwebrMark);
        if (!mark) return [event];
        const line = { type: "mark", kind: mark[1], count: Number(mark[2]) };
        // Text that waited for the rest of its line
        return mark.index ? [{ ...event, data: event.data.slice(0, mark.index) }, line] : [line];
    });
}

// What R writes after a question, see `ask()` in qwebr-runtime.R
const qwebrAskMark = "\u0002qwebr:ask:1\u0003";

// Function to put each answer next to its question. R prints it on the line below.
function qwebrJoinAnswers(events) {
    const joined = [];
    for (const event of events) {
        const last = joined.at(-1);
        if (event.type === "stdout" && event.data.endsWith(qwebrAskMark)) {
            joined.push({ ...event, data: event.data.slice(0, -qwebrAskMark.length), asks: true });
        } else if (event.type === "stdout" && last?.asks && last.answer === undefined) {
            last.answer = event.data;
        } else {
            joined.push(event);
        }
    }
    return joined;
}

// Function to sort R's output lines into "stdout", "message", "warning" and
// "error". R prints all but the first kind to the same place.
globalThis.qwebrSortOutput = function(events) {
    let warning = "";
    const lines = qwebrSplitMarks(qwebrJoinAnswers(events))
        .filter(({ type }) => type === "stdout" || type === "stderr" || type === "mark")
        .map((event) => {
            const { type, data } = event;
            if (type === "mark") return event;
            if (type === "stdout") {
                warning = "";
                return { ...event, kind: "stdout" };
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
    if (start !== -1) lines.slice(start).filter(({ type }) => type !== "mark").forEach((line) => { line.kind = "error"; });
    return lines;
};

// Function to pick the lines of output to show. Both `warning` and `message` have to
// be true to display either. Errors always show: code that fails in silence helps
// nobody.
function qwebrShownLines(lines, options) {
    const showConditions = options.warning === "true" && options.message === "true";
    return lines.filter(({ type, kind }) => type !== "stderr" || kind === "error" || showConditions);
}

// Function to write what the reader answered as HTML
const qwebrAnswerHTML = ({ answer }) => answer === undefined ? "" : `<span class="qwebr-output-answer">${qwebrEscapeHTMLCharacters(answer)}</span>`;

// Function to write one line of output as HTML
function qwebrLineToHTML(line, index, id, options) {
    const { type, data, kind } = line;
    const className = `qwebr-output-code-${type}`;
    const kindClass = type === "stderr" ? ` qwebr-output-code-${kind}` : "";
    return `<code id="${className}-editor-${id}-result-${index + 1}" class="${className}${kindClass}">${qwebrPrefixComment(qwebrEscapeHTMLCharacters(data), options.comment)}${qwebrAnswerHTML(line)}</code>`;
}

// Function to match the size of Quarto's own code blocks, or that of the editor on slides
function qwebrOutputFontSize(area, options) {
    return qwebrScaledFontSize(area, options) * (document.body.classList.contains("reveal") ? 1 : 0.875);
}

// Function to show lines of output, without a gap if there are none
function qwebrOutputBlock(html, fontSize) {
    const pre = document.createElement("pre");
    const div = document.createElement("div");
    div.innerHTML = html;
    pre.style.fontSize = `${fontSize}px`;
    pre.appendChild(div);
    return pre;
}

// Function to show lines of output that follow each other, each with its number. What
// R printed is part of the page with `asis`, and a block of code otherwise.
function qwebrTextBlocks(lines, id, options, fontSize) {
    const asis = options.results === "asis" || options.output === "asis";
    const blocks = [];
    for (const [line, index] of lines) {
        const kind = line.kind === "error" ? "error" : asis && line.type === "stdout" ? "asis" : "text";
        const html = kind === "asis" ? line.data + qwebrAnswerHTML(line) : qwebrLineToHTML(line, index, id, options);
        if (blocks.at(-1)?.kind === kind) blocks.at(-1).html += `\n${html}`;
        else blocks.push({ kind, html });
    }
    return blocks.filter(({ html }) => /\S/.test(html)).map(({ kind, html }) => {
        if (kind === "asis") return qwebrHTML("part", html);
        const block = qwebrOutputBlock(html, fontSize);
        if (kind !== "error") return block;
        const error = document.createElement("div");
        error.className = "qwebr-output-error";
        error.append(block);
        return error;
    });
}

const qwebrDownloadIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false"><path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5"/><path d="M7.646 11.854a.5.5 0 0 0 .708 0l3-3a.5.5 0 0 0-.708-.708L8.5 10.293V1.5a.5.5 0 0 0-1 0v8.793L5.354 8.146a.5.5 0 1 0-.708.708z"/></svg>`;

// Function to show one plot with a button that downloads it
function qwebrPlot(img, index, options, defaultWidth, canEnlarge) {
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

    // Authors can leave the expanded view out of the page.
    const enlargeButton = canEnlarge ? globalThis.qwebrEnlargeButton?.() ?? [] : [];
    plot.append(canvas, ...enlargeButton, downloadButton);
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

// Function to show what `shown_html()` in R returns. Widgets and other HTML with
// scripts get a frame, which is as high as what is in it.
function qwebrHTML(kind, code, area) {
    const node = document.createElement(kind === "page" ? "iframe" : "div");
    if (kind === "page") {
        node.className = "qwebr-output-widget";
        const font = getComputedStyle(area.closest(".qwebr-interactive-area, .qwebr-noninteractive-area") ?? area).fontFamily.replaceAll("<", "");
        node.srcdoc = code.replace("<head>", () => `<head><style>body { margin: 0; padding: 4px; font-family: ${font}; }</style>`);
        node.addEventListener("load", () => {
            const body = node.contentDocument.body;
            const fit = () => { node.style.height = `${Math.ceil(Math.max(body.scrollHeight, body.getBoundingClientRect().height))}px`; };
            fit();
            globalThis.qwebrFitCell?.(node.closest(".qwebr-interactive-area"));
            const { ResizeObserver } = node.contentWindow;
            if (ResizeObserver) new ResizeObserver(fit).observe(body);
        });
    } else if (kind === "table") {
        node.className = "qwebr-output-table";
        node.innerHTML = `<div class="qwebr-output-table-holder">${code}</div>`;
    } else {
        node.className = "qwebr-output-html";
        node.innerHTML = code;
    }
    return node;
}

// Function to run the code using webR and parse the output
globalThis.qwebrComputeEngine = async function(
    codeToRun,
    elements,
    options,
    run = {}) {

    // Call into the R compute engine that persists within the document scope.
    // To be prepared for all scenarios, the following happens:
    // 1. We setup a canvas device to write to by making a namespace call into the {webr} package
    // 2. We use values inside of the options array to set the figure size.
    // 3. We capture the output stream information (STDOUT and STERR)
    // 4. We disable the current device's image creation.
    // 5. Piece-wise parse the results into the different output areas

    // ----
    // Convert from Inches to Pixels by using DPI (dots per inch)
    // for bitmap devices (dpi * inches = pixels)
    let fig_width = options["fig-width"] * options["dpi"];
    let fig_height = options["fig-height"] * options["dpi"];

    // Initialize webR
    await mainWebR.init();

    // Configure capture output
    let captureOutputOptions = {
        withAutoprint: false, // done in `.qwebr$run()`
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

    // Setup a webR canvas by making a namespace call into the {webr} package
    // Evaluate the R code
    // Remove the active canvas silently
    const start = performance.now();
    let end = start;
    let verdict = null;
    let result = { output: [], images: [] };
    let stopped = run.asked !== undefined;
    if (!stopped) {
        run.evaluating = true;
        try {
            result = await mainWebRCodeShelter.captureR(
                qwebrRunCall(`${codeToRun}`, options, run),
                captureOutputOptions
            );
            end = performance.now();
            if (run.check && run.asked === undefined) verdict = await qwebrJudge(elements.id);
        } catch (error) {
            // Interrupted just outside the reader's code
            if (run.asked === undefined) throw error;
            stopped = true;
        } finally {
            run.evaluating = false;
            run.ended = true;
        }
        if (run.asked !== undefined) {
            await qwebrClearInterrupt();
            stopped ||= await result.result.toBoolean();
        }
    }
    const ms = end - start - (run.waited ?? 0);
    if (stopped) verdict = null;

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

        const shown = qwebrShownLines(lines, options);

        // Read the help pages and widgets, in the order R showed them
        const messages = await mainWebR.flush();
        const read = (type, parse) => Promise.all(messages.filter((msg) => msg.type === type).map(parse));
        const [pager, viewer] = await Promise.all([read("pager", qwebrParseTypePager), read("browse", qwebrParseTypeBrowse)]);
        const help = await Promise.all(pager.map((text) => qwebrReadHelp(text)));
        const isOnlyHelp = pager.length === 1 && !viewer.length && !result.images.length && !stopped
            && shown.every(({ type, kind }) => type === "mark" && kind === "pager");

        // Read the data frames that show as tables, and results in HTML
        const tables = [];
        const html = [];
        for (const { type, kind, count } of shown) {
            if (type !== "mark") continue;
            if (kind === "table") tables.push(await mainWebR.evalRRaw(qwebrCallR("shown_table", count), "string[]"));
            if (kind === "html") html.push(await mainWebR.evalRRaw(qwebrCallR("shown_html", count), "string[]"));
        }

        // Nullify the output area of content
        elements.outputCodeDiv.replaceChildren();
        elements.outputGraphDiv.replaceChildren();

        const fontSize = qwebrOutputFontSize(elements.outputCodeDiv, options);

        // Everything up to the first plot goes to the code area, and the rest to
        // the graph area, where text has code areas of its own.
        let area = elements.outputCodeDiv;
        const addText = (node) => {
            if (!area) {
                area = document.createElement("div");
                area.className = "qwebr-output-code-area";
                elements.outputGraphDiv.append(area);
            }
            area.append(node);
        };

        // Lines and plots wait here until something else follows them.
        let text = [];
        const endText = () => {
            qwebrTextBlocks(text, elements.id, options, fontSize).forEach(addText);
            text = [];
        };
        // Cells that the page runs by itself come with the options of plain output.
        const canEnlarge = Boolean(elements.outputGraphDiv.closest(".qwebr-interactive-area"));
        let figure = null;
        let plots = 0;
        const addPlots = (count) => {
            if (count <= plots) return;
            endText();
            if (!figure) {
                figure = document.createElement("figure");
                figure.className = "qwebr-canvas-image";
                elements.outputGraphDiv.append(figure);
                area = null;
            }
            for (const img of result.images.slice(plots, count)) {
                plots += 1;
                figure.append(qwebrPlot(img, plots, options, `${fig_width}px`, canEnlarge));
            }
        };
        const addPager = (data, index) => {
            if (help[index]) {
                const slide = Boolean(elements.outputCodeDiv.closest(".reveal .slides"));
                // Phones show a deck as one long page, where help would take too much of it.
                const window = slide && (!isOnlyHelp || Boolean(document.querySelector(".reveal-scroll")));
                addText(qwebrHelpPage(help[index], { slide, window, open: isOnlyHelp }));
                return;
            }
            const pre = document.createElement("pre");
            pre.id = `qwebr-output-code-pager-editor-${elements.id}-result-${index + 1}`;
            pre.className = "qwebr-output-code-pager";
            pre.textContent = data;
            addText(pre);
        };
        const addViewer = (data, index) => {
            const iframe = document.createElement("iframe");
            iframe.id = `qwebr-output-code-browse-editor-${elements.id}-result-${index + 1}`;
            iframe.className = "qwebr-output-code-browse";
            iframe.style.width = "100%";
            iframe.style.minHeight = "500px";
            addText(iframe);
            iframe.contentWindow.document.open();
            iframe.contentWindow.document.write(data);
            iframe.contentWindow.document.close();
        };
        const addTable = (fields) => {
            const table = qwebrOutputTable(fields, options);
            table.style.fontSize = `${fontSize}px`;
            addText(table);
        };
        const others = {
            pager: { data: pager, add: addPager, next: 0 },
            viewer: { data: viewer, add: addViewer, next: 0 },
            table: { data: tables, add: addTable, next: 0 },
            html: { data: html, add: ([kind, code]) => code && addText(qwebrHTML(kind, code, elements.outputCodeDiv)), next: 0 }
        };
        const addOther = (kind) => {
            const other = others[kind];
            if (other.next >= other.data.length) return;
            endText();
            figure = null;
            other.add(other.data[other.next], other.next);
            other.next += 1;
        };

        shown.forEach((line, index) => {
            if (line.type === "mark") {
                if (line.kind === "plot") addPlots(Math.min(line.count, result.images.length));
                else addOther(line.kind);
                return;
            }
            figure = null;
            text.push([line, index]);
        });
        endText();

        // What R left no mark for, such as a drawing on the first page of {grid}
        addPlots(result.images.length);
        for (const kind of ["pager", "viewer"]) {
            while (others[kind].next < others[kind].data.length) addOther(kind);
        }

        if (stopped) {
            addText(qwebrNotice("Execution interrupted."));
        }

        const figures = [...elements.outputGraphDiv.querySelectorAll(":scope > figure")];
        for (const each of figures) qwebrGroupPlots(each);
        const lastFigure = figures.at(-1);
        if (lastFigure && options["fig-cap"]) {
            const caption = document.createElement("figcaption");
            caption.textContent = options["fig-cap"];
            lastFigure.append(caption);
        }
    } finally {
        // Clean up the remaining code
        mainWebRCodeShelter.purge();
    }

    return { error: error && !stopped, stopped, ms, verdict };
};

// Function to use up an interrupt that reached R after the code had ended. R
// would drop the next thing it is asked to do, and never answer.
async function qwebrClearInterrupt() {
    const nothing = mainWebR.evalRVoid("NULL").catch(() => {});
    await Promise.race([nothing, new Promise((resolve) => setTimeout(resolve, 250))]);
}

// Function to build the line in which a reader answers a question of R's
function qwebrAnswerForm(id, question, onAnswer) {
    const line = document.createElement("div");
    line.className = "qwebr-output-input";
    const form = document.createElement("form");
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "text";
    box.id = `qwebr-output-input-${id}`;
    box.autocomplete = "off";
    box.spellcheck = false;
    box.setAttribute("autocapitalize", "off");
    if (!question.trim()) box.setAttribute("aria-label", "Input for R");
    label.htmlFor = box.id;
    label.textContent = question;
    const button = document.createElement("button");
    button.type = "submit";
    button.textContent = "Enter";
    const field = document.createElement("div");
    field.className = "qwebr-output-input-field";
    field.append(box, button);
    form.append(label, field);
    form.addEventListener("submit", (event) => {
        event.preventDefault();
        onAnswer(box.value);
    });
    line.append(form);
    return { line, box };
}

// Function that R calls to ask the reader a question, and then waits for. The output
// so far comes as lines, with the type of each. The answer starts with an "a". No
// answer at all stops the code, and "nobody" means that there is no cell to ask in.
globalThis.qwebrAsk = function (question, types, text) {
    const run = qwebrActiveRun;
    const cell = run && run.id !== null && document.getElementById(`qwebr-interactive-area-${run.id}`);
    if (!cell) return "nobody";
    if (run.asked !== undefined) return "";

    const data = text.split("\n");
    const lines = qwebrSortOutput(types ? types.split("\n").map((type, index) => ({ type, data: data[index] })) : []);
    // Text that waited for the rest of its line is part of the question.
    const asked = lines.at(-1)?.asks ? lines.pop().data : question;
    const area = document.getElementById(`qwebr-output-code-area-${run.id}`);
    const fontSize = qwebrOutputFontSize(area, run.options);
    const shown = qwebrShownLines(lines, run.options).filter(({ type }) => type !== "mark");
    const soFar = qwebrTextBlocks(shown.map((line, index) => [line, index]), run.id, run.options, fontSize);

    return new Promise((resolve) => {
        const start = performance.now();
        run.answer = (given) => {
            run.answer = null;
            run.waited = (run.waited ?? 0) + performance.now() - start;
            // The box takes the keyboard with it when it goes.
            run.keepFocus ||= line.contains(document.activeElement);
            line.replaceChildren(asked);
            qwebrCellWaiting(run.id, false);
            resolve(given === null ? "" : `a${given}`);
        };
        const { line, box } = qwebrAnswerForm(run.id, asked, (given) => run.answer?.(given));
        line.style.fontSize = `${fontSize}px`;
        document.getElementById(`qwebr-output-graph-area-${run.id}`).replaceChildren();
        area.replaceChildren(...soFar, line);
        qwebrCellWaiting(run.id, true);
        globalThis.qwebrFitCell?.(cell);

        // Go to the box, unless the reader is busy elsewhere on the page.
        const active = document.activeElement;
        if (active && !active.contains(cell) && !cell.contains(active)) return;
        box.focus({ preventScroll: true });
        // The question can be below the fold, under a long cell. Slides stay put:
        // scrolling inside one shifts the whole deck.
        const { top, bottom } = cell.getBoundingClientRect();
        if (bottom > 0 && top < window.innerHeight && !cell.closest(".reveal")) line.scrollIntoView?.({ block: "nearest" });
    });
};

// Function to say in a cell's output why there isn't more of it
function qwebrNotice(text) {
    const notice = document.createElement("div");
    notice.className = "qwebr-output-notice";
    notice.textContent = text;
    return notice;
}

// Whether R can be interrupted, which takes a cross-origin isolated page.
// Elsewhere the only way to stop it is to restart it.
globalThis.qwebrCanInterrupt = () => globalThis.crossOriginIsolated === true;

// R does one thing at a time, and the keyboard can start a cell during another
// run. So every run waits here for its turn.
const qwebrWaiting = [];
let qwebrActiveRun = null;
let qwebrIsWorking = false;

// Function to list the cells whose code waits for its turn, by their ids
globalThis.qwebrWaitingCells = () => qwebrWaiting.map(({ id }) => id);

// Function to do everything that waits, in order. What the page runs by itself
// when it starts comes before anything that its reader runs.
async function qwebrWork() {
    if (qwebrIsWorking) return;
    qwebrIsWorking = true;
    try {
        await globalThis.qwebrInstance;
        while (qwebrWaiting.length) {
            if (await globalThis.qwebrRestarting === false) {
                qwebrWithdraw([...qwebrWaiting]);
                break;
            }
            const next = qwebrWaiting.findIndex((run) => run.startup || globalThis.qwebrStarted !== false);
            // Taken out of the queue in the meantime, or too early
            if (next === -1) break;
            const [run] = qwebrWaiting.splice(next, 1);
            qwebrActiveRun = run;
            await run.start(run).then(run.resolve, run.reject);
            qwebrActiveRun = null;
        }
    } catch {
        // webR didn't load, which the page says already.
        qwebrWithdraw([...qwebrWaiting]);
    } finally {
        qwebrIsWorking = false;
    }
}

// Function to go on with what the reader runs, once the page is done with its own code
globalThis.qwebrBegin = function () {
    globalThis.qwebrStarted = true;
    qwebrWork();
}

// Whether a cell is running
globalThis.qwebrIsBusy = () => qwebrActiveRun !== null && qwebrActiveRun.id !== null;

function qwebrEnqueue(run) {
    // On some pages R only loads for this.
    globalThis.qwebrUse?.();
    return new Promise((resolve, reject) => {
        qwebrWaiting.push(Object.assign(run, { resolve, reject }));
        qwebrWork();
    });
}

// Function to run a task without a cell to show for it, once it is its turn
globalThis.qwebrRunHidden = (task, { startup = false } = {}) => qwebrEnqueue({ id: null, startup, start: task });

// Function to execute the code (accepts code as an argument) once it is its
// turn. Tells whether it ended with an R error, and whether it was stopped. Say so
// if it is only a `part` of the cell's code, if it is an answer to `check`, if the page
// runs it by itself at its `startup`, or if a `slider` moved. Sliders pass a function
// that gets the code once it is its turn.
globalThis.qwebrExecuteCode = async function (codeToRun, id, options = {}, { part = false, check = false, startup = false, slider = false } = {}) {
    const cell = document.getElementById(`qwebr-interactive-area-${id}`);
    // A disabled button loses the keyboard, which it gets back in the end.
    const pressed = [`qwebr-button-run-${id}`, `qwebr-button-check-${id}`].includes(document.activeElement?.id) ? document.activeElement : null;
    if (!["running", "waiting"].includes(cell?.dataset.phase)) {
        if (slider) cell.dataset.quiet = "";
        qwebrShowCellPhase(id, "queued");
    }
    if (!startup) qwebrRunStarted();
    qwebrPanel.noteCode(id);
    const done = qwebrEnqueue({ id, part, check, startup, pressed, slider, start: (run) => qwebrRunCode(codeToRun, id, options, run) });
    qwebrPanel.update();
    return done;
}

// Function to take runs out of the queue
function qwebrWithdraw(runs) {
    for (const run of runs) {
        const place = qwebrWaiting.indexOf(run);
        if (place === -1) continue;
        qwebrWaiting.splice(place, 1);
        if (qwebrActiveRun?.id !== run.id) qwebrShowCellPhase(run.id, "skipped");
        run.resolve({ error: false, stopped: true, withdrawn: true });
    }
    qwebrPanel.update();
}

// Function to end the run in progress. Code that R can't leave, such as one
// long calculation, takes a second try.
function qwebrStopActiveRun() {
    const run = qwebrActiveRun;
    if (!run?.restart || run.ended) return;
    // R waits for the reader, so it hears of this at once.
    if (run.answer) {
        run.asked = Date.now();
        run.answer(null);
        return;
    }
    // The second click of a double click doesn't count.
    if (run.asked !== undefined && Date.now() - run.asked < 500) return;
    if (!qwebrCanInterrupt() || run.asked !== undefined) {
        run.restart();
        return;
    }
    run.asked = Date.now();
    if (run.evaluating) mainWebR.interrupt();
}

// Function behind a cell's Stop button
globalThis.qwebrStopCell = function (id) {
    qwebrWithdraw(qwebrWaiting.filter((run) => run.id === id));
    if (qwebrActiveRun?.id === id) qwebrStopActiveRun();
}

// Function to stop everything. What waits goes first, so that nothing starts
// in place of the run that ends.
globalThis.qwebrStopAll = function () {
    qwebrWithdraw(qwebrWaiting.filter((run) => run.id !== null));
    qwebrStopActiveRun();
}

// Function to restart R, whether or not it is busy
globalThis.qwebrRestartR = function () {
    if (qwebrActiveRun?.restart && !qwebrActiveRun.ended) qwebrActiveRun.restart();
    else qwebrRestart();
}

// Function to execute the code once it is its turn
async function qwebrRunCode(
    codeToRun,
    id,
    options,
    run) {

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

    run.options = options;

    if (run.slider) {
        codeToRun = codeToRun();
        qwebrPanel.noteCode(id);
    }

    // Next, we access the compute areas values
    const elements = {
        runButton: document.getElementById(`qwebr-button-run-${id}`),
        outputCodeDiv: document.getElementById(`qwebr-output-code-area-${id}`),
        outputGraphDiv: document.getElementById(`qwebr-output-graph-area-${id}`),
        id: id,
    }

    // Stop loses the keyboard as well, once it is gone.
    const stopButton = document.getElementById(`qwebr-button-stop-${id}`);
    let hadFocus = run.pressed !== null;

    // Evaluate the code and parse the output into the document
    // Moves of a slider in a row count as one run.
    const entry = (run.slider && qwebrLogAgain(id, codeToRun))
        || qwebrLogRun(options, codeToRun, { id, number: qwebrNumberRun(id), part: run.part, slider: run.slider });
    qwebrCellStarted(id);
    globalThis.qwebrShowVerdict?.(id, null, { hold: run.check });
    // A webR that gets replaced never answers, so the restart ends the run.
    const restarted = new Promise((resolve) => {
        run.restart = () => {
            run.ended = true;
            qwebrRestart();
            elements.outputGraphDiv.replaceChildren();
            elements.outputCodeDiv.replaceChildren(qwebrNotice(
                "Stopped. R was restarted, so variables from earlier cells were cleared. Setup cells were run again."
            ));
            resolve({ error: false, stopped: true, ms: 0 });
        };
    });
    let error = true, stopped = false, ms = 0, verdict = null;
    try {
        ({ error, stopped, ms, verdict = null } = await Promise.race([
            qwebrComputeEngine(codeToRun, elements, options, run),
            restarted
        ]));
    } finally {
        hadFocus ||= run.keepFocus || (stopButton !== null && document.activeElement === stopButton);
        qwebrFinishRun(entry, { error, stopped, ms });
        qwebrCellFinished(id, error, ms, stopped, verdict);
        globalThis.qwebrShowVerdict?.(id, verdict);
        globalThis.qwebrFitCell?.(document.getElementById(`qwebr-interactive-area-${id}`));
        if (hadFocus && [document.body, stopButton].includes(document.activeElement)) {
            (run.pressed ?? elements.runButton).focus({ preventScroll: true });
        }
    }
    return { error, stopped };
}
