// Declare startupMessageQWebR globally
globalThis.qwebrStartupMessage = document.createElement("p");

// The message in the corner of the slides, if the document has any
let qwebrToast = null;

// Long enough to read that R is ready, and where the tools are
const qwebrToastDuration = 6000;

// Verify if OffScreenCanvas is supported
globalThis.qwebrOffScreenCanvasSupport = function() {
  return typeof OffscreenCanvas !== 'undefined'
}

// Whether cells can run, now or once R has loaded. They can't on a page that is
// about to reload, nor if R couldn't start.
globalThis.qwebrCellsCanRun = false;

// Function to let a cell run, unless it does already or waits for its turn. Until R
// has loaded, the cell looks like that will take a while.
globalThis.qwebrUpdateRunButtons = function(cell) {
  const busy = ["queued", "running", "waiting"].includes(cell.dataset.phase) && !cell.hasAttribute("data-quiet");
  const starting = globalThis.qwebrPanel?.phase === "starting";
  cell.toggleAttribute("data-starting", starting);
  cell.querySelectorAll(".qwebr-button-run, .qwebr-button-check").forEach((btn) => {
    btn.disabled = busy || !qwebrCellsCanRun;
    btn.dataset.title ??= btn.title;
    btn.title = starting ? "Runs when R is ready" : btn.dataset.title;
  });
}

// Function to let cells run, or to say next to their buttons why they can't
globalThis.qwebrSetInteractiveButtonState = function(message, enableCodeButton = true) {
  qwebrCellsCanRun = enableCodeButton;
  document.querySelectorAll(".qwebr-interactive-area").forEach(qwebrUpdateRunButtons);
  document.querySelectorAll(".qwebr-cell-loading").forEach((elem) => {
    elem.textContent = message;
  });
}

// Function to update the status message in non-interactive cells
globalThis.qwebrUpdateStatusMessage = function(message) {
  document.querySelectorAll(".qwebr-status-text.qwebr-cell-needs-evaluation").forEach((elem) => {
    elem.innerText = message;
  });
}

// Function to update the status message. The phase, one of "idle", "starting", "ready"
// and "failed", decides what the dot in front of it looks like.
globalThis.qwebrUpdateStatusHeader = function(message, phase = "starting") {
  const mark = document.createElement("span");
  mark.className = "qwebr-mark";
  mark.setAttribute("aria-hidden", "true");
  const [headline, detail] = qwebrToast ? qwebrToastText(message, phase) : [message];
  qwebrStartupMessage.dataset.phase = phase;
  qwebrStartupMessage.replaceChildren(mark, ` ${headline}`);
  qwebrToast?.update(phase, detail);
  globalThis.qwebrPanel?.progress(message, phase);
}

// Function to release the document status as ready
globalThis.qwebrMarkReady = function() {
  qwebrUpdateStatusHeader("Ready", "ready");
}

// Function to return true if element is found, false if not
globalThis.qwebrCheckHTMLElementExists = function(selector) {
  const element = document.querySelector(selector);
  return !!element;
}

// Function that detects whether reveal.js slides are present
globalThis.qwebrIsRevealJS = function() {
  // If the '.reveal .slides' selector exists, RevealJS is likely present
  return qwebrCheckHTMLElementExists('.reveal .slides');
}

// Function to split a status message into a headline and what goes below it
function qwebrToastText(message, phase) {
  if (phase === "ready") return ["R is ready", ""];
  if (phase === "failed") return [message, "Reload the page to try again."];
  const [headline, ...rest] = message.split(". ");
  return [headline, rest.join(". ")];
}

function qwebrToastButton(label, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
}

// The message in the corner of a deck, whichever slide is showing. It leaves
// once R is ready.
class QwebrToast {
  constructor(deck, lines) {
    this.timer = null;
    this.starting = false;
    this.waiting = false;
    this.ready = false;
    this.needless = false;
    this.hint = null;
    this.root = document.createElement("div");
    this.root.className = "qwebr-toast";

    this.detail = document.createElement("p");
    this.detail.setAttribute("aria-live", "polite");
    this.detail.hidden = true;

    this.body = document.createElement("div");
    const [headline, ...rest] = lines;
    this.body.append(headline, this.detail, ...rest);

    const closer = qwebrToastButton("×", () => this.hide());
    closer.setAttribute("aria-label", "Close");

    // Slides move on at the space bar, and would leave the button unpressed.
    this.root.addEventListener("keydown", (event) => {
      if (event.key === " " || event.key === "Enter") event.stopPropagation();
    });

    this.root.append(this.body, closer);

    // The corner is shared with quarto-pyodide, which adds its own message.
    let corner = deck.querySelector(":scope > .quarto-startup-messages");
    if (!corner) {
      corner = document.createElement("div");
      corner.className = "quarto-startup-messages";
      deck.append(corner);
    }
    corner.append(this.root);
  }

  addHint(openTools, before, place) {
    this.hint = document.createElement("p");
    this.hint.className = "qwebr-toast-hint";
    const link = qwebrToastButton(place, (event) => {
      // Tools that close on a click elsewhere would close again.
      event.stopPropagation();
      this.hide();
      openTools();
    });
    this.hint.append("Find variables, history and restart ", before, link, ".");
    this.body.append(this.hint);
  }

  // Once closed, it stays away until R starts anew or can't start.
  update(phase, detail) {
    clearTimeout(this.timer);
    this.detail.textContent = detail;
    this.detail.hidden = !detail;
    const starting = phase === "starting";
    const failed = phase === "failed";
    if (failed || (starting && !this.starting)) {
      // The reader has seen it, or has something more important to read.
      if (failed || (this.root.hidden && !this.waiting)) this.hint?.remove();
      this.root.hidden = false;
      // The run that made R load says so before R starts to.
      if (!this.waiting) this.needless = false;
    }
    this.starting = starting;
    this.waiting = phase === "idle";
    // Nothing happens until the reader runs something.
    if (this.waiting) this.root.hidden = true;
    this.ready = phase === "ready";
    if (this.ready) this.leave();
  }

  // The reader knows that code can run, and the message would cover the output.
  dismiss() {
    this.needless = true;
    if (this.ready) this.hide();
  }

  // Go away in a moment, but not from under the reader's pointer.
  leave() {
    if (this.needless) return this.hide();
    this.timer = setTimeout(() => {
      if (this.root.matches(":hover, :focus-within")) this.leave();
      else this.hide();
    }, qwebrToastDuration);
  }

  hide() {
    clearTimeout(this.timer);
    this.root.hidden = true;
    // Otherwise the next key would still be for its button.
    if (this.root.contains(document.activeElement)) document.activeElement.blur();
  }
}

// Function for the panel to say where the deck has tools for R
globalThis.qwebrOfferTools = function(openTools, before = "in the ", place = "menu under Tools") {
  qwebrToast?.addHint(openTools, before, place);
}

// Function for cells to say that the reader runs one
globalThis.qwebrRunStarted = function() {
  qwebrToast?.dismiss();
}

function qwebrPlaceMessageContents(content, html_location = "title-block-header", revealjs_location = "title-slide") {

  // Get references to header elements
  const headerHTML = document.getElementById(html_location);
  const headerRevealJS = document.getElementById(revealjs_location);

  // Determine where to insert the quartoTitleMeta element
  if (headerHTML || headerRevealJS) {
    // Append to the existing "title-block-header" element or "title-slide" div
    (headerHTML || headerRevealJS).appendChild(content);
  } else {
    // If neither headerHTML nor headerRevealJS is found, insert after "webr-monaco-editor-init" script
    const monacoScript = document.getElementById("qwebr-monaco-editor-init");
    const header = document.createElement("header");
    header.setAttribute("id", "title-block-header");
    header.appendChild(content);
    monacoScript.after(header);
  }
}



function qwebrOffScreenCanvasSupportWarningMessage() {
  
  // Verify canvas is supported.
  if(qwebrOffScreenCanvasSupport()) return;

  // Create the main container div
  var calloutContainer = document.createElement('div');
  calloutContainer.classList.add('callout', 'callout-style-default', 'callout-warning', 'callout-titled');

  // Create the header div
  var headerDiv = document.createElement('div');
  headerDiv.classList.add('callout-header', 'd-flex', 'align-content-center');

  // Create the icon container div
  var iconContainer = document.createElement('div');
  iconContainer.classList.add('callout-icon-container');

  // Create the icon element
  var iconElement = document.createElement('i');
  iconElement.classList.add('callout-icon');

  // Append the icon element to the icon container
  iconContainer.appendChild(iconElement);

  // Create the title container div
  var titleContainer = document.createElement('div');
  titleContainer.classList.add('callout-title-container', 'flex-fill');
  titleContainer.innerText = 'Warning: Web Browser Does Not Support Graphing!';

  // Append the icon container and title container to the header div
  headerDiv.appendChild(iconContainer);
  headerDiv.appendChild(titleContainer);

  // Create the body container div
  var bodyContainer = document.createElement('div');
  bodyContainer.classList.add('callout-body-container', 'callout-body');

  // Create the paragraph element for the body content
  var paragraphElement = document.createElement('p');
  paragraphElement.innerHTML = 'This web browser does not have support for displaying graphs through the <code>quarto-webr</code> extension since it lacks an <code>OffScreenCanvas</code>. Please upgrade your web browser to one that supports <code>OffScreenCanvas</code>.';

  // Append the paragraph element to the body container
  bodyContainer.appendChild(paragraphElement);

  // Append the header div and body container to the main container div
  calloutContainer.appendChild(headerDiv);
  calloutContainer.appendChild(bodyContainer);

  // Append the main container div to the document depending on format
  qwebrPlaceMessageContents(calloutContainer, "title-block-header"); 

}


// Function that attaches the document status message and diagnostics
function displayStartupMessage(showStartupMessage, showHeaderMessage) {
  if (showStartupMessage === false) {
    return;
  }

  qwebrStartupMessage.setAttribute("id", "qwebr-status-message-text");
  // Add `aria-live` to auto-announce the startup status to screen readers
  qwebrStartupMessage.setAttribute("aria-live", "assertive");
  const lines = [qwebrStartupMessage];

  // Add a status indicator for COOP and COEP Headers if needed
  if (showHeaderMessage) {
    const crossOriginMessage = document.createElement("p");
    crossOriginMessage.innerText = `${crossOriginIsolated ? '🟢' : '🟡'} COOP & COEP Headers`;
    crossOriginMessage.setAttribute("id", "qwebr-coop-coep-header");
    lines.push(crossOriginMessage);
  }

  // Slides show it in the corner, whichever slide the reader is on
  if (qwebrIsRevealJS()) {
    qwebrToast = new QwebrToast(document.querySelector(".reveal"), lines);
    qwebrUpdateStatusHeader("Loading R…");
    return;
  }

  // Create the outermost div element for metadata
  const quartoTitleMeta = document.createElement("div");
  quartoTitleMeta.classList.add("quarto-title-meta");

  // Unless the document asks for the message, it's for screens too narrow for
  // the margin, which says the same.
  if (showStartupMessage === null) {
    quartoTitleMeta.classList.add("qwebr-narrow-only");
  }

  // Create the first inner div element
  const firstInnerDiv = document.createElement("div");
  firstInnerDiv.setAttribute("id", "qwebr-status-message-area");

  // Create the second inner div element for "WebR Status" heading and contents
  const secondInnerDiv = document.createElement("div");
  secondInnerDiv.setAttribute("id", "qwebr-status-message-title");
  secondInnerDiv.classList.add("quarto-title-meta-heading");
  secondInnerDiv.textContent = "WebR Status";

  // Create another inner div for contents
  const secondInnerDivContents = document.createElement("div");
  secondInnerDivContents.setAttribute("id", "qwebr-status-message-body");
  secondInnerDivContents.classList.add("quarto-title-meta-contents");

  // Describe the WebR state
  qwebrUpdateStatusHeader("Loading R…");
  secondInnerDivContents.append(...lines);

  // Combine the inner divs and contents
  firstInnerDiv.appendChild(secondInnerDiv);
  firstInnerDiv.appendChild(secondInnerDivContents);
  quartoTitleMeta.appendChild(firstInnerDiv);

  // Place message on webpage
  qwebrPlaceMessageContents(quartoTitleMeta); 
}

displayStartupMessage(qwebrShowStartupMessage, qwebrShowHeaderMessage);
qwebrOffScreenCanvasSupportWarningMessage();