// The R links in the right margin: what R is doing across the whole page, and
// the controls that act on all of it. Each section's cells are marked in the
// table of contents. On slides all of this is in the menu: the controls among
// its tools, and the marks in its list of slides. Slides without a menu have a
// button in its place that opens the controls.

// Don't show the page as busy for cells that finish at once.
globalThis.qwebrPanelDelay = 400;

// What one cell is enough for to mark its section in the table of contents, most
// urgent first.
const qwebrMarkTitles = {
  waiting: 'Waiting for your answer',
  running: 'Running',
  queued: 'Queued',
  error: 'Error',
  wrong: 'Not correct yet',
};

// Function to say what is left to do in a section, whose mark is a ring until then
function qwebrWhyUnfinished(marks) {
  if (!marks.some(Boolean)) return 'Not run yet';
  return marks.every((mark) => mark === 'unchecked' || mark === 'done') ? 'Not checked yet' : 'Not finished';
}

// In the margin, the icons are like those of the other links there. In the menu of
// slides, they are as heavy as the letters of the other tools.
const qwebrMarginIcons = { run: 'page-run', stop: 'page-stop', variables: 'page-variables', history: 'page-history', restart: 'page-restart' };
const qwebrSlideIcons = { run: 'play', stop: 'stop', variables: 'table', history: 'clock-rotate-left', restart: 'rotate-right' };

// An action that looks like the links Quarto puts in the margin.
function qwebrActionLink(id, iconName, label, title, onClick) {
  const link = qwebrElement('a');
  link.href = '#';
  link.id = id;
  link.title = title;
  link.setAttribute('role', 'button');
  const icon = qwebrIcon(iconName);
  // Quarto's class for the icons of its links, which keeps them apart from the text
  icon.classList.add('bi');
  link.append(icon, label);
  link.addEventListener('click', (event) => {
    event.preventDefault();
    onClick();
  });
  // Buttons answer to the space bar, which scrolls the page from a link.
  link.addEventListener('keydown', (event) => {
    if (event.key !== ' ') return;
    event.preventDefault();
    link.click();
  });
  return link;
}

function qwebrDisable(link, disabled) {
  if (disabled) link.setAttribute('aria-disabled', 'true');
  else link.removeAttribute('aria-disabled');
}

// The right margin, which Quarto leaves out of pages that have nothing in it.
function qwebrMarginSidebar() {
  let sidebar = document.getElementById('quarto-margin-sidebar');
  if (sidebar) {
    // Quarto puts an empty sidebar underneath the text, where it can't be clicked:
    // https://github.com/quarto-dev/quarto-cli/commit/f0c53a1ffcaa1de4eccbf07803b096898248adcc
    sidebar.classList.remove('zindex-bottom');
    return sidebar;
  }
  sidebar = qwebrElement('div', 'sidebar margin-sidebar');
  sidebar.id = 'quarto-margin-sidebar';
  sidebar.style.top = '0px';
  sidebar.style.maxHeight = 'calc(0px + 100vh)';
  const content = document.getElementById('quarto-document-content');
  if (content) {
    // A full-width page would run its text underneath the links, and Quarto
    // folds the margin away as long as anything reaches into it.
    for (const wide of document.querySelectorAll('main.column-page, #title-block-header .column-page')) {
      wide.classList.replace('column-page', 'column-page-left');
    }
    content.before(sidebar);
  } else {
    document.body.appendChild(sidebar);
  }
  return sidebar;
}

function qwebrLinkList(groups) {
  const list = qwebrElement('ul');
  for (const links of groups) {
    const item = qwebrElement('li');
    item.append(...links);
    list.append(item);
  }
  return list;
}

// Function to add the controls to the menu of slides. Tells whether there is one.
function qwebrAddToRevealMenu(status, links) {
  const list = document.querySelector('div[data-panel="Custom0"] > ul.slide-menu-items');
  // With `menu: false`, Quarto has a menu that only opens at a key.
  if (!list || !document.querySelector('.slide-menu-button')) return false;
  const last = list.querySelector('li.slide-tool-item:last-child');
  let next = last ? parseInt(last.dataset.item, 10) + 1 : 0;
  const menu = () => globalThis.Reveal?.getPlugin?.('menu');
  const heading = qwebrElement('li', 'qwebr-menu-status');
  heading.append(...status);
  list.append(heading);
  for (const link of links) {
    const item = qwebrElement('li', 'slide-tool-item');
    item.dataset.item = String(next++);
    // The box that shows the shortcut of the other tools.
    const box = qwebrElement('kbd');
    box.append(link.querySelector('i'));
    link.prepend(box, ' ');
    link.addEventListener('click', () => menu()?.closeMenu?.());
    item.append(link);
    list.append(item);
  }

  // The message that R is starting leads here. The tools of the deck come first.
  const panel = list.parentElement;
  qwebrOfferTools(() => {
    menu()?.openPanel?.(null, panel.dataset.panel);
    panel.scrollTop += heading.getBoundingClientRect().top - panel.getBoundingClientRect().top;
  });
  return true;
}

// Function to add a button to slides that opens `panel`. It is where the button of
// the menu would be. Returns the button's name, which says what R is doing.
function qwebrAddSlideButton(panel, mark) {
  const deck = document.querySelector('.reveal');
  // The corner is shared with quarto-pyodide, which adds its own button.
  let corner = deck.querySelector(':scope > .quarto-slide-buttons');
  if (!corner) {
    corner = qwebrElement('div', 'quarto-slide-buttons');
    deck.append(corner);
  }
  const root = qwebrElement('details', 'qwebr-slide-button');
  const button = qwebrElement('summary');
  const name = qwebrElement('span', 'qwebr-visually-hidden');
  button.append(qwebrIcon('r-project'), name, mark);
  root.append(button, panel);
  corner.append(root);

  // After a click, the keys are for the slides again.
  const close = (clicked) => {
    root.open = false;
    if (clicked) document.activeElement?.blur();
    else button.focus({ preventScroll: true });
  };
  button.addEventListener('click', (event) => {
    if (root.open && event.detail) button.blur();
  });
  // Close after a choice, so the slide behind it is visible again.
  panel.addEventListener('click', (event) => {
    if (event.target.closest('a[href]')) close(event.detail > 0);
  });
  root.addEventListener('keydown', (event) => {
    if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
    if (event.key !== 'Escape' || !root.open) return;
    event.stopPropagation();
    close(false);
  });
  document.addEventListener('click', (event) => {
    if (!root.contains(event.target)) root.open = false;
  });

  qwebrOfferTools(() => { root.open = true; }, 'at the ', 'bottom left');
  return name;
}

class QwebrPanel {
  constructor(cellDetails) {
    // Setup and output cells run by themselves, so only interactive ones count.
    this.cells = cellDetails
      .filter((cell) => cell.options.context === 'interactive')
      .map(({ id, code, options, solution, checks }) => ({ id, code, options, checkable: (solution ?? checks) !== undefined, result: '', verdict: null, element: document.getElementById(`qwebr-insertion-location-${id}`) }));
    this.running = null;
    // Whether the running cell waits for an answer
    this.waiting = false;
    // What Run all has yet to run
    this.queue = [];
    // The cells that run by themselves when the page starts, as long as they haven't
    this.first = [];
    // The cell whose error ended the last Run all.
    this.stoppedAt = null;
    this.phase = 'starting';
    this.message = 'Loading R…';
    this.busyTimer = null;
    this.showBusy = false;
    this.marks = new Map();
    // The menu's list of slides, on slides.
    this.slides = null;
    // The name of the button that slides without a menu have.
    this.buttonName = null;
  }

  /** The cells that wait for their turn. */
  get inLine() {
    const ids = globalThis.qwebrWaitingCells?.() ?? [];
    return this.cells.filter((cell) => cell !== this.running && (this.queue.includes(cell) || this.first.includes(cell) || ids.includes(cell.id)));
  }

  get busy() {
    return this.running !== null || this.inLine.length > 0;
  }

  mount() {
    const slides = qwebrIsRevealJS();
    this.icons = slides ? qwebrSlideIcons : qwebrMarginIcons;
    this.variables = new QwebrVariablesWindow(qwebrVariables);
    this.variables.environments = [...new Set(qwebrCellDetails.map(({ options }) => options.envir).filter((envir) => envir && envir !== 'global'))];
    const variables = qwebrActionLink('qwebr-view-variables', this.icons.variables, 'View variables', 'View R variables', () => this.variables.open());
    const history = qwebrActionLink('qwebrRHistoryButton', this.icons.history, 'View history', 'View R history', () => qwebrOpenHistory());
    this.restartLink = qwebrActionLink('qwebr-restart', this.icons.restart, 'Restart', 'Restart R (clears variables)', () => {
      if (this.phase === 'ready') qwebrRestartR();
    });
    this.runLink = qwebrActionLink('qwebr-run-all', this.icons.run, 'Run all cells', 'Run every R cell in order', () => {
      // On slides the menu numbers its items, so this one does both.
      if (!this.stopLink && this.runLink.hasAttribute('data-stops')) this.stopAll();
      else this.runAll();
    });

    this.heading = qwebrElement(slides ? 'span' : 'h2', '', 'R');
    const mark = qwebrElement('span', 'qwebr-mark');
    mark.setAttribute('aria-hidden', 'true');
    this.heading.append(mark);

    // One line that is always there, so the links below it stay put.
    this.status = qwebrElement(slides ? 'span' : 'div', 'qwebr-panel-status');
    this.headline = qwebrElement('a');
    this.gap = document.createTextNode('');
    this.note = qwebrElement('span', 'qwebr-panel-note');
    this.status.append(this.headline, this.gap, this.note);

    if (slides) {
      const links = [...(this.cells.length ? [this.runLink] : []), variables, history, this.restartLink];
      // quarto-pyodide marks the button too, so R's mark keeps its state to itself.
      this.menuMark = qwebrElement('span', 'qwebr-menu-mark');
      this.menuMark.append(qwebrElement('span', 'qwebr-mark'));
      const addToMenu = () => {
        if (qwebrAddToRevealMenu([this.heading, ' ', this.status], links)) {
          document.querySelector('.slide-menu-button').append(this.menuMark);
          this.slides = document.querySelector('div[data-panel="Slides"]');
        } else {
          this.icons = qwebrMarginIcons;
          for (const link of links) {
            const icon = link.querySelector('i');
            const [use] = Object.entries(qwebrSlideIcons).find(([, name]) => name === icon.dataset.icon);
            icon.dataset.icon = this.icons[use];
          }
          const panel = qwebrElement('div', 'quarto-code-links qwebr-panel');
          panel.append(this.status, qwebrLinkList(links.map((link) => [link])));
          this.buttonName = qwebrAddSlideButton(panel, this.menuMark);
        }
        this.update();
      };
      const Reveal = globalThis.Reveal;
      if (Reveal && typeof Reveal.isReady === 'function' && !Reveal.isReady()) Reveal.on('ready', addToMenu);
      else addToMenu();
      return;
    }

    // Quarto's class for lists of links lets the page's theme style them.
    const root = qwebrElement('div', 'quarto-code-links qwebr-panel');
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', 'R');

    this.stopLink = qwebrActionLink('qwebr-stop-all', this.icons.stop, 'Stop all cells', 'Stop the running cell and empty the queue', () => this.stopAll());
    this.stopLink.hidden = true;
    const list = qwebrLinkList([...(this.cells.length ? [[this.runLink, this.stopLink]] : []), [variables], [history], [this.restartLink]]);
    root.append(this.heading, this.status, list);
    qwebrMarginSidebar().append(root);

    // Quarto folds and unfolds entries as the reader scrolls.
    const contents = document.getElementById('TOC');
    if (contents) {
      new MutationObserver(() => this.markContents()).observe(contents, { attributes: true, attributeFilter: ['class'], subtree: true });
    }
    this.update();
  }

  /** Put the cells in line that run by themselves. */
  lineUp() {
    this.first = this.cells.filter(({ options }) => options.autorun === 'true');
    for (const { id } of this.first) qwebrShowCellPhase(id, 'queued');
    this.update();
  }

  /** It is such a cell's turn. Tells whether the reader still wants it to run. */
  isNext(id) {
    const waits = this.first.some((cell) => cell.id === id);
    this.first = this.first.filter((cell) => cell.id !== id);
    return waits;
  }

  /** Startup news: `phase` is idle, starting, ready or failed. */
  progress(message, phase) {
    this.message = message;
    this.phase = phase;
    if (phase === 'idle' || phase === 'starting') qwebrVariables.state = phase;
    this.update();
    globalThis.qwebrUpdateCells?.();
    if (phase === 'ready') qwebrVariables.emit('ready');
    if (phase === 'failed') qwebrVariables.emit('fatal');
  }

  started(id) {
    this.stoppedAt = null;
    this.running = this.cells.find((cell) => cell.id === id) ?? null;
    qwebrShowCellPhase(id, 'running');
    this.update();
  }

  /** R asks the reader a question in this cell, or has got the answer. */
  asks(id, waiting) {
    this.waiting = waiting;
    qwebrShowCellPhase(id, waiting ? 'waiting' : 'running');
    this.update();
  }

  finished(id, error, ms, stopped = false, verdict = null) {
    this.waiting = false;
    const cell = this.cells.find((each) => each.id === id);
    const phase = error ? 'error' : stopped ? 'stopped' : 'done';
    if (cell) Object.assign(cell, { result: phase, verdict });
    if (this.running === cell) this.running = null;
    qwebrShowCellPhase(id, phase, ms);
    this.update();
    qwebrVariables.emit('ran');
  }

  /** R lost its variables, so no section counts as done any more. */
  restarting() {
    for (const cell of this.cells) if (cell.result === 'done') cell.result = '';
    this.update();
    qwebrVariables.emit('restarting');
  }

  /** Take a cell out of the line, unless R's own has it. Tells whether it was waiting here. */
  withdraw(id) {
    const cell = [...this.queue, ...this.first].find((each) => each.id === id);
    if (!cell) return false;
    this.queue = this.queue.filter((each) => each !== cell);
    this.first = this.first.filter((each) => each !== cell);
    qwebrShowCellPhase(id, 'skipped');
    this.update();
    return true;
  }

  stopAll() {
    for (const cell of [...this.queue, ...this.first]) this.withdraw(cell.id);
    qwebrStopAll();
  }

  /** Run what is in each editor, in order, ending at the first that fails or is stopped. */
  async runAll(cells = this.cells) {
    if (this.phase === 'failed' || this.busy) return;
    this.queue = [...cells];
    for (const cell of this.queue) qwebrShowCellPhase(cell.id, 'queued');
    while (this.queue.length) {
      const cell = this.queue.shift();
      let error = true, stopped = false, withdrawn = false;
      try {
        ({ error, stopped, withdrawn = false } = await qwebrExecuteCode(qwebrCodeOf(cell), cell.id, cell.options));
      } finally {
        // Also when webR itself fails, which throws.
        // Taking one cell out of the line doesn't end the rest.
        if (error || (stopped && !withdrawn)) {
          for (const other of this.queue) qwebrShowCellPhase(other.id, 'skipped');
          this.queue = [];
          if (error) this.stoppedAt = cell;
          this.update();
        }
      }
    }
  }

  phaseOf(cell) {
    if (cell === this.running) return this.waiting ? 'waiting' : 'running';
    return this.inLine.includes(cell) ? 'queued' : cell.result;
  }

  /** What a cell adds to the mark of its section. */
  markOf(cell) {
    const phase = this.phaseOf(cell);
    if (phase !== 'done' || !cell.checkable) return phase;
    // That the code of an exercise ran says nothing about the answer.
    if (!cell.verdict) return 'unchecked';
    return cell.verdict.correct === false ? 'wrong' : 'done';
  }

  update() {
    this.noticeBusy();
    const blocked = this.phase === 'failed' || this.busy;
    const stops = this.busy && this.showBusy;
    this.runLink.toggleAttribute('data-stops', stops);
    qwebrDisable(this.runLink, blocked && !stops);
    qwebrDisable(this.restartLink, this.phase !== 'ready');
    if (this.stopLink) {
      // One replaces the other, so the reader's focus moves along with it.
      const [shown, gone] = stops ? [this.stopLink, this.runLink] : [this.runLink, this.stopLink];
      const hadFocus = document.activeElement === gone;
      shown.hidden = false;
      gone.hidden = true;
      if (hadFocus) shown.focus({ preventScroll: true });
    } else {
      this.runLink.querySelector('i').dataset.icon = stops ? this.icons.stop : this.icons.run;
      this.runLink.lastChild.data = stops ? 'Stop all cells' : 'Run all cells';
    }

    // While R starts, its own news comes first.
    const cell = this.phase === 'ready' && this.showBusy ? this.running : null;
    const phase = cell ? this.phaseOf(cell) : this.phase;
    this.heading.dataset.phase = phase;
    this.heading.title = phase === 'ready' ? 'Ready' : '';
    if (this.menuMark) this.menuMark.dataset.phase = phase;
    const name = cell && qwebrCellName(cell.options.label, cell.id);
    this.headline.textContent = !cell ? this.message : this.waiting ? `${name.replace(/^cell /, 'Cell ')} needs an answer` : `Running ${name}`;
    if (this.buttonName) this.buttonName.textContent = phase === 'ready' ? 'R is ready' : this.headline.textContent;
    if (cell) this.headline.href = `#${cell.element.id}`;
    else this.headline.removeAttribute('href');
    // While busy, the note finishes the sentence. Otherwise it stands alone.
    this.gap.data = cell ? '' : ' ';
    this.note.replaceChildren(...this.noteFor(cell));
    // News takes the place of "Ready", which the dot says too.
    this.headline.classList.toggle('qwebr-visually-hidden', phase === 'ready' && this.note.textContent !== '');
    this.markContents();
    globalThis.qwebrExpandedView?.update();
  }

  noteFor(cell) {
    const waiting = this.inLine.length;
    if (cell) return waiting ? [`, ${waiting} waiting`] : [];
    if (waiting && this.showBusy) return [`${waiting} waiting`];
    if (!this.stoppedAt || this.busy) return [];
    const link = qwebrElement('a', '', qwebrCellName(this.stoppedAt.options.label, this.stoppedAt.id));
    link.href = `#${this.stoppedAt.element.id}`;
    return ['Stopped at an error in ', link];
  }

  /** Show that R is busy only once it has been for a moment. */
  noticeBusy() {
    if (!this.busy) {
      clearTimeout(this.busyTimer);
      this.busyTimer = null;
      this.showBusy = false;
    } else if (!qwebrPanelDelay || this.waiting) {
      this.showBusy = true;
    } else if (!this.showBusy && this.busyTimer === null) {
      this.busyTimer = setTimeout(() => {
        this.busyTimer = null;
        this.showBusy = true;
        this.update();
      }, qwebrPanelDelay);
    }
  }

  /** The entry for the closest section around `cell` that the table of contents lists and shows. */
  entryFor(cell) {
    if (this.slides) {
      const slide = cell.element?.closest('.slides section');
      if (!slide) return null;
      const { h, v = 0 } = globalThis.Reveal.getIndices(slide);
      return this.slides.querySelector(`li[data-slide-h="${h}"][data-slide-v="${v}"] .slide-menu-item-title`);
    }
    let section = cell.element?.closest('section[id]');
    while (section) {
      const entry = [...document.querySelectorAll('#TOC a')]
        .find((link) => [link.getAttribute('href'), link.dataset.scrollTarget].includes(`#${section.id}`));
      if (entry && !entry.closest('ul.collapse')) return entry;
      section = section.parentElement?.closest('section[id]');
    }
    return null;
  }

  markContents() {
    const sections = new Map();
    for (const cell of this.cells) {
      const entry = this.entryFor(cell);
      if (entry) sections.set(entry, [...(sections.get(entry) || []), cell]);
    }
    for (const [entry, mark] of this.marks) {
      if (sections.has(entry)) continue;
      mark.remove();
      this.marks.delete(entry);
    }
    for (const [entry, cells] of sections) {
      let mark = this.marks.get(entry);
      if (!mark) {
        mark = qwebrElement('span', 'qwebr-toc-mark');
        mark.setAttribute('role', 'img');
        entry.append(mark);
        this.marks.set(entry, mark);
      }
      this.showMark(mark, cells);
    }
  }

  /** Let a mark say how far these cells are. */
  showMark(mark, cells) {
    const list = cells.map((cell) => this.markOf(cell));
    const active = Object.keys(qwebrMarkTitles).find((name) => list.includes(name));
    const finished = list.every((each) => each === 'done');
    mark.dataset.phase = active ?? (finished ? 'done' : 'idle');
    mark.title = qwebrMarkTitles[active] ?? (finished ? 'Done' : qwebrWhyUnfinished(list));
    mark.setAttribute('aria-label', mark.title);
  }

  /** Remember the code that a cell is about to run. */
  noteCode(id) {
    const cell = this.cells.find((each) => each.id === id);
    if (cell) cell.ranCode = qwebrCodeOf(cell);
  }

  /** Whether a cell shows what came out of other code than it has now. */
  isEdited(cell) {
    return ['done', 'error', 'stopped'].includes(this.phaseOf(cell)) && cell.ranCode !== qwebrCodeOf(cell);
  }
}

globalThis.qwebrPanel = new QwebrPanel(qwebrCellDetails);
qwebrPanel.mount();

// The compute engine reports every run here.
globalThis.qwebrCellStarted = (id) => qwebrPanel.started(id);
globalThis.qwebrCellWaiting = (id, waiting) => qwebrPanel.asks(id, waiting);
globalThis.qwebrCellFinished = (id, error = false, ms = 0, stopped = false, verdict = null) => qwebrPanel.finished(id, error, ms, stopped, verdict);
