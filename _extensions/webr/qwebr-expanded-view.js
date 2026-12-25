// The expanded view. A cell fills the window, with its output next to its code and its
// variables below that. A list and arrows lead to the other cells of the page. Phones have
// the output below the code, and the list and the variables come up from below.
(function () {
  const PHONE = '(max-width: 43rem)';
  // Narrower screens start without the variables, so the code has all the height.
  const ROOMY = 1000;
  // How many pixels the divider leaves to the code and to the output
  const NARROWEST = 260;
  // How far down a reader drags what came up from below to put it away
  const FAR = 60;
  // Which cells to run, from the one that shows
  const WAYS = [
    { name: 'Above', icon: 'page-up', title: 'Run the cells above, then this one', from: (cells, at) => cells.slice(0, at + 1) },
    { name: 'All', title: 'Run all cells', from: (cells) => cells },
    { name: 'Below', icon: 'page-down', title: 'Run this cell, then those below', from: (cells, at) => cells.slice(at) },
  ];

  // What R's cells and its panel have for the view
  const idOf = (cell) => Number(cell.id.split('-').pop());
  const dataOf = (cell) => qwebrPanel.cells.find(({ id }) => id === idOf(cell));
  const cellOf = (id) => document.getElementById(`qwebr-interactive-area-${id}`);
  const page = {
    restartTitle: 'Restart R (clears variables)',
    historyTitle: 'View R history',
    idOf,
    cells: () => [...document.querySelectorAll('.qwebr-interactive-area')],
    outputOf: (cell) => cell.querySelector('.qwebr-output-code-area'),
    editorOf: (cell) => qwebrEditorInstances[idOf(cell)],
    textSize: (cell) => qwebrScaledFontSize(cell.querySelector('.qwebr-editor'), dataOf(cell).options),
    codeOf: (cell) => qwebrCodeOf(dataOf(cell)),
    isEdited: (cell) => qwebrPanel.isEdited(dataOf(cell)),
    showMark: (mark, cell) => qwebrPanel.showMark(mark, [dataOf(cell)]),
    listVariables: (cell, id, tag) => qwebrListVariables(dataOf(cell), { id, tag }),
    fit: (cell) => globalThis.qwebrFitCell?.(cell),
    get isReady() { return qwebrPanel.phase === 'ready'; },
    get isBusy() { return qwebrPanel.busy && qwebrPanel.showBusy; },
    /** Whether several cells can run now */
    get canRun() { return qwebrPanel.phase !== 'failed' && !qwebrPanel.busy; },
    run: (cells) => qwebrPanel.runAll(cells.map(dataOf)),
    /** The cell that runs, waits for an answer or ended the others, and how many are in line */
    get news() {
      const { busy, showBusy, running, waiting, inLine, stoppedAt } = qwebrPanel;
      const about = busy ? showBusy && running : stoppedAt;
      if (!about) return null;
      return { cell: cellOf(about.id), phase: !busy ? 'error' : waiting ? 'waiting' : 'running', inLine: inLine.length };
    },
    restart: () => qwebrRestartR(),
    stop: () => qwebrPanel.stopAll(),
    openHistory: () => qwebrOpenHistory(),
    /** A slide has to show for its cells to. */
    showSlide(cell) {
      const slide = cell.closest('.reveal .slides section');
      if (!slide || slide === Reveal.getCurrentSlide()) return;
      const { h, v } = Reveal.getIndices(slide);
      Reveal.slide(h, v);
    },
  };

  function element(tag, className = '', ...contents) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...contents);
    return node;
  }

  function button(className, title, onClick, ...contents) {
    const node = element('button', `qwebr-button ${className}`, ...contents);
    node.type = 'button';
    node.title = title;
    node.addEventListener('click', onClick);
    return node;
  }

  /** A button whose icon says what it does. */
  function iconButton(className, title, icon, onClick) {
    const node = button(className, title, onClick, qwebrIcon(icon));
    node.setAttribute('aria-label', title);
    return node;
  }

  const onSlides = () => document.querySelector('.reveal .slides') !== null;

  /** Whether the page shows the cell, rather than another tab or a closed callout. */
  const canShow = (cell) => !cell.closest('[hidden]:not(section), .tab-pane:not(.active), .collapse:not(.show)');

  /** The closest heading above the cell */
  function nameOf(cell) {
    for (let section = cell.closest('section'); section; section = section.parentElement.closest('section')) {
      const heading = section.querySelector(':scope > :is(h1, h2, h3, h4, h5, h6)');
      if (heading) return heading.textContent.trim();
    }
    return '';
  }

  /** The buttons, sliders, the code, and what the cell says about it, which all come before the output */
  function partsAbove(output, cell) {
    const around = [...output.parentElement.children];
    const nodes = new Set([...cell.querySelectorAll('.qwebr-editor-toolbar, .qwebr-sliders'), ...around.slice(0, around.indexOf(output))]);
    return [...nodes].filter((node) => !node.matches('.qwebr-cell-variables, .qwebr-menu'));
  }

  /** What an exercise asks: copies of the text between it and the heading or the cell above */
  function questionOf(cell) {
    let at = cell;
    while (!at.parentElement.matches('section, main, .slides, body')) at = at.parentElement;
    const texts = [];
    for (let node = at.previousElementSibling; node; node = node.previousElementSibling) {
      if (node.matches('h1, h2, h3, h4, h5, h6, section, header') || node.matches('.qwebr-interactive-area') || node.querySelector('.qwebr-interactive-area')) break;
      if (node.textContent.trim() || node.querySelector('img, svg')) texts.unshift(node.cloneNode(true));
    }
    // The page has these already.
    for (const text of texts) {
      for (const node of [text, ...text.querySelectorAll('[id]')]) node.removeAttribute('id');
    }
    return texts;
  }

  /** Keep the keyboard and screen readers in the cell. Returns what the page has to get back. */
  function setAside(cell) {
    const aside = [];
    for (let at = cell; at !== document.body; at = at.parentElement) {
      for (const other of at.parentElement.children) {
        // The history opens on top, and the editor speaks through its own container.
        if (other === at || other.inert || other.matches('script, style, dialog, .monaco-aria-container')) continue;
        other.inert = true;
        aside.push(other);
      }
    }
    return aside;
  }

  class ExpandedView {
    constructor() {
      this.cell = null;
      this.cells = [];
      this.phone = matchMedia(PHONE);
      this.phone.addEventListener('change', () => { if (this.cell) this.layout(); });
      // What is open on a wide screen. It stays that way from cell to cell.
      const isRoomy = innerWidth >= ROOMY && !onSlides();
      this.shown = { cells: isRoomy, code: true, variables: isRoomy, output: true };
      // What has come up from below on a phone
      this.sheet = '';
      // How wide the reader made the code
      this.split = null;
      this.lists = new Map();
      this.items = [];
      this.moved = [];
      this.aside = [];
      this.isFullScreen = false;
      this.build();

      this.onKey = (event) => this.handleKey(event);
      this.onPress = (event) => {
        if (event.target.closest('.qwebr-button-check')) this.isCheck = true;
      };
      this.keepKey = (event) => event.stopPropagation();
      // A button that gets disabled loses the focus, and keys go to the page then.
      addEventListener('keydown', (event) => {
        if (!this.cell || event.target !== document.body) return;
        event.stopPropagation();
        this.handleKey(event);
      }, true);
      document.addEventListener('fullscreenchange', () => {
        if (!this.isFullScreen || document.fullscreenElement) return;
        this.isFullScreen = false;
        // Browsers leave the full screen at Esc, which a reader may have meant for the editor.
        if (this.cell && !document.activeElement?.closest('.monaco-editor')) this.close();
      });
      // The deck may move on by itself or from another window.
      document.addEventListener('slidechanged', () => {
        if (this.cell && !this.cell.closest('section.present')) this.close();
      });
    }

    build() {
      this.back = iconButton('qwebr-view-arrow qwebr-view-back', 'Previous cell', 'chevron-left', () => this.go(-1));
      this.forth = iconButton('qwebr-view-arrow qwebr-view-forth', 'Next cell', 'chevron-right', () => this.go(1));
      this.place = element('span', 'qwebr-view-place');
      this.steps = element('div', 'qwebr-view-steps', this.back, this.place, this.forth);
      this.name = element('strong', 'qwebr-view-name');

      this.restart = button('qwebr-view-restart', page.restartTitle, () => page.restart(), qwebrIcon('page-restart'), 'Restart');
      this.stop = button('qwebr-view-stop', 'Stop the running cell, and those that wait', () => page.stop(), qwebrIcon('page-stop'), 'Stop');
      const history = button('', page.historyTitle, () => page.openHistory(), qwebrIcon('page-history'), 'History');
      this.session = element('div', 'qwebr-view-session', history, this.restart, this.stop);

      this.see = iconButton('qwebr-view-see', 'Show the variables', 'table', () => this.openSheet('variables', this.see));
      this.overview = iconButton('qwebr-view-overview', 'Show the cells', 'list', () => this.openSheet('cells', this.overview));
      const leave = qwebrCloseButton('Back to the page', () => this.close());
      leave.title = 'Back to the page (Esc)';
      this.bar = element('div', 'qwebr-view-bar', this.overview, this.steps, this.name, this.session, this.see, leave);

      this.folds = {};
      this.list = element('div', 'qwebr-view-body');
      this.cellsPart = this.part('cells', 'Cells', this.list);
      this.list.before(this.buildRuns());
      this.buildMenu();
      this.buildNews();
      this.since = element('span', 'qwebr-view-since', 'Edited');
      this.since.title = 'The code changed since it ran';
      this.code = element('div', 'qwebr-view-body');
      this.question = element('div', 'qwebr-view-question');
      this.nextName = element('span', 'qwebr-view-next-name');
      this.next = button('qwebr-view-next', '', () => this.choose(this.cells[this.cells.indexOf(this.cell) + 1]), element('span', '', 'Next', this.nextName), qwebrIcon('chevron-right'));
      this.helps = element('div', 'qwebr-view-helps');
      this.said = element('div', 'qwebr-view-said', this.helps);
      this.helps.addEventListener('click', (event) => {
        const isOpen = event.target.closest('.qwebr-button-help[aria-expanded="true"]');
        if (isOpen) this.cell.querySelector('.qwebr-help').scrollIntoView({ block: 'nearest' });
      });
      this.variables = element('div', 'qwebr-view-body');
      this.variablesPart = this.part('variables', 'Variables', this.variables);
      this.left = element('div', 'qwebr-view-left', this.part('code', 'Code', this.code), this.variablesPart);
      this.outputHead = this.head('output', 'Output');
      this.empty = element('p', 'qwebr-view-empty', 'Run the code to see its output here.');
      this.divider = this.buildDivider();
      this.shade = element('div', 'qwebr-view-shade');
      this.shade.addEventListener('click', () => this.closeSheet());
    }

    /** The heading of a part, which opens and closes it. On phones, some have a cross instead. */
    head(name, title) {
      const fold = button('qwebr-view-fold', '', () => this.setShown(name, !this.shown[name]), element('span', '', title), qwebrIcon('chevron-down'));
      this.folds[name] = fold;
      const head = element('div', `qwebr-view-head qwebr-view-head-${name}`, fold);
      head.setAttribute('role', 'heading');
      head.setAttribute('aria-level', '2');
      return head;
    }

    part(name, title, body) {
      const head = this.head(name, title);
      // Decks take every `section` for a slide.
      const part = element('div', `qwebr-view-part qwebr-view-${name}`, head, body);
      part.setAttribute('role', 'region');
      part.setAttribute('aria-label', title);
      if (name !== 'code') this.makeSheet(part, head, title);
      return part;
    }

    /** Let a part go away with a cross or a swipe down, for phones. */
    makeSheet(part, head, title) {
      head.append(qwebrCloseButton(`Close the ${title.toLowerCase()}`, () => this.closeSheet()));
      let from = null;
      const moved = (event) => Math.max(0, event.clientY - from);
      head.addEventListener('pointerdown', (event) => {
        if (!this.phone.matches || event.target.closest('.qwebr-close')) return;
        from = event.clientY;
        head.setPointerCapture(event.pointerId);
      });
      head.addEventListener('pointermove', (event) => {
        if (from !== null) part.style.translate = `0 ${moved(event)}px`;
      });
      for (const end of ['pointerup', 'pointercancel']) {
        head.addEventListener(end, (event) => {
          if (from === null) return;
          const isFar = end === 'pointerup' && moved(event) > FAR;
          from = null;
          part.style.translate = '';
          if (isFar) this.closeSheet();
        });
      }
    }

    buildDivider() {
      const divider = element('div', 'qwebr-view-divider');
      divider.tabIndex = 0;
      divider.title = 'Drag to resize, double-click to reset';
      divider.setAttribute('role', 'separator');
      divider.setAttribute('aria-orientation', 'vertical');
      divider.setAttribute('aria-label', 'Width of the code');
      divider.addEventListener('pointerdown', (event) => {
        divider.setPointerCapture(event.pointerId);
        event.preventDefault();
      });
      divider.addEventListener('pointermove', (event) => {
        if (divider.hasPointerCapture(event.pointerId)) this.resize(event.clientX);
      });
      divider.addEventListener('dblclick', () => this.resize(null));
      divider.addEventListener('keydown', (event) => {
        const step = { ArrowLeft: -40, ArrowRight: 40 }[event.key];
        if (!step) return;
        event.preventDefault();
        this.resize(this.left.getBoundingClientRect().right + step);
      });
      return divider;
    }

    /** Put the divider at `x`, or back to where it starts. */
    resize(x) {
      const start = this.left.getBoundingClientRect().left;
      this.split = x === null ? null : Math.max(NARROWEST, Math.min(innerWidth - NARROWEST, x) - start);
      this.layout();
    }

    /** Let the cell fill the window. With `outputOnly`, that is for what it shows. */
    async open(cell, { outputOnly = false } = {}) {
      if (this.cell) this.leave();
      else if (onSlides()) await this.fillScreen();
      // The output alone has no list next to it, but the next cell gets it back.
      this.hadList = outputOnly && this.shown.cells;
      if (outputOnly) this.shown.cells = false;
      Object.assign(this.shown, { code: !outputOnly, output: true });
      const { scrollX, scrollY } = globalThis;
      this.from = { cell, scrollX, scrollY, focus: document.activeElement };
      this.enter(cell);
      cell.focus({ preventScroll: true });
      if (outputOnly && this.phone.matches) this.outputHead.scrollIntoView();
    }

    /** Slides get the whole screen, if the browser and what the deck is part of allow it. */
    async fillScreen() {
      if (document.fullscreenElement || !document.documentElement.requestFullscreen) return;
      try {
        await document.documentElement.requestFullscreen();
        this.isFullScreen = true;
        // Chrome can leave Esc to the page.
        await navigator.keyboard?.lock?.(['Escape']);
      } catch {
        // The window has to do.
      }
    }

    close() {
      const { cell, from } = this;
      this.leave();
      this.sheet = '';
      if (this.hadList) this.shown.cells = true;
      if (this.isFullScreen) {
        this.isFullScreen = false;
        navigator.keyboard?.unlock?.();
        // The slide gets its size back after that.
        document.exitFullscreen().then(() => setTimeout(() => page.fit(cell), 150), () => {});
      }
      if (!onSlides()) {
        let { scrollX: left, scrollY: top } = from;
        if (cell !== from.cell) {
          // Also a cell that is taller than the window shows from its top, below some of the text before it.
          const box = cell.getBoundingClientRect();
          top = scrollY + box.top - Math.max((innerHeight - box.height) / 2, innerHeight * 0.3);
        }
        scrollTo({ left, top, behavior: 'instant' });
      }
      // On phones, the button may be in the menu of an exercise.
      const buttons = [from.focus, ...cell.querySelectorAll('.qwebr-button-expand, .qwebr-button-more')].filter((each) => cell.contains(each) && each !== cell);
      const shown = buttons.find((each) => each.offsetWidth) ?? buttons[0];
      shown.focus({ preventScroll: true });
    }

    /** Show another cell instead of the one that is open. */
    move(cell) {
      this.leave();
      this.enter(cell);
    }

    go(step) {
      const cell = this.cells[this.cells.indexOf(this.cell) + step];
      if (!cell) return;
      this.move(cell);
      const arrow = step < 0 ? this.back : this.forth;
      arrow.focus({ preventScroll: true });
    }

    /** Buttons above the list that run several cells */
    buildRuns() {
      this.runs = WAYS.map(({ name, icon, title }, i) => {
        const node = button('', title, () => this.run(i), ...(icon ? [qwebrIcon(icon)] : []), name);
        node.setAttribute('aria-label', `Run ${name.toLowerCase()}`);
        return node;
      });
      const root = element('div', 'qwebr-view-runs', qwebrIcon('play'), ...this.runs);
      root.setAttribute('role', 'group');
      root.setAttribute('aria-label', 'Run several cells');
      return root;
    }

    /** The same in a menu next to Run, which says how many cells that is */
    buildMenu() {
      this.offers = WAYS.map(({ name, icon, title }, i) => {
        const sign = element('span', 'qwebr-view-way', ...(icon ? [qwebrIcon(icon)] : []));
        const node = button('', title, () => this.run(i), sign, element('span', '', name), element('span', 'qwebr-view-many'));
        node.setAttribute('role', 'menuitem');
        return node;
      });
      const menu = element('div', 'qwebr-view-menu', ...this.offers);
      menu.popover = 'auto';
      menu.setAttribute('role', 'menu');
      this.menu = menu;
      this.more = iconButton('qwebr-view-more', 'Run other cells', 'chevron-down', () => {});
      this.more.setAttribute('aria-haspopup', 'menu');
      menu.addEventListener('toggle', ({ newState }) => {
        this.more.setAttribute('aria-expanded', String(newState === 'open'));
        if (newState !== 'open') return;
        const { left, bottom } = this.more.previousElementSibling.getBoundingClientRect();
        menu.style.left = `${left}px`;
        menu.style.top = `${bottom + 4}px`;
        this.offers.find((offer) => !offer.ariaDisabled)?.focus({ preventScroll: true });
      });
      menu.addEventListener('keydown', (event) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const at = this.offers.indexOf(document.activeElement);
        this.offers[(at + step + this.offers.length) % this.offers.length].focus();
      });
    }

    /** What another cell does, below the code */
    buildNews() {
      const spinner = element('span', 'qwebr-icon-spinner');
      spinner.setAttribute('aria-hidden', 'true');
      this.says = element('span', 'qwebr-view-says');
      this.halt = button('qwebr-view-halt', 'Stop the running cell, and those that wait', () => page.stop(), qwebrIcon('stop'), 'Stop');
      this.show = button('qwebr-view-show', 'Go to that cell', () => this.showOther(), 'Show it');
      this.news = element('div', 'qwebr-view-news', spinner, this.says, this.halt, this.show);
      this.news.setAttribute('role', 'status');
    }

    showOther() {
      const { cell } = page.news;
      this.move(cell);
      // It may ask for something.
      const next = page.outputOf(cell).querySelector('input:enabled') ?? cell;
      next.focus({ preventScroll: true });
    }

    /** Run the cells of one of the `WAYS`. */
    run(i) {
      const cells = this.ways[i];
      if (this.menu.offsetWidth) this.menu.hidePopover();
      if (cells.length < 2 || !page.canRun) return;
      this.closeSheet();
      page.run(cells);
    }

    updateRuns() {
      const { canRun } = page;
      // Not `disabled`: a button that has the focus would lose it.
      const turn = (node, isOn) => {
        if (isOn) node.removeAttribute('aria-disabled');
        else node.setAttribute('aria-disabled', 'true');
      };
      this.ways.forEach((cells, i) => {
        for (const node of [this.runs[i], this.offers[i]]) turn(node, canRun && cells.length > 1);
      });
      turn(this.more, canRun);
      this.more.popoverTargetElement = canRun ? this.menu : null;
    }

    updateNews() {
      const { news } = page;
      const isElsewhere = Boolean(news) && news.cell !== this.cell;
      this.news.hidden = !isElsewhere;
      if (!isElsewhere) return;
      const { cell, phase, inLine } = news;
      const words = { running: 'Running', waiting: 'Waiting for an answer in', error: 'Stopped at an error in' };
      const text = `${words[phase]} “${nameOf(cell) || 'another cell'}”${inLine > 0 ? `, ${inLine} waiting` : ''}`;
      // Screen readers would read it out each time.
      if (this.says.textContent !== text) this.says.textContent = text;
      this.news.dataset.phase = phase;
      this.halt.hidden = phase === 'error';
      this.show.hidden = phase === 'running' || !canShow(cell);
    }

    /** Go to a cell of the list, which has the focus on wide screens, and goes away on phones. */
    choose(cell) {
      this.sheet = '';
      if (cell === this.cell) this.layout();
      else this.move(cell);
      const next = this.phone.matches ? cell : this.itemOf(cell).button;
      next.focus({ preventScroll: true });
    }

    itemOf(cell) {
      return this.items.find((item) => item.cell === cell);
    }

    /** The entry of a cell in the list */
    makeItem(cell, title) {
      const item = { cell, title, mark: element('span', 'qwebr-toc-mark'), code: element('code') };
      item.mark.setAttribute('role', 'img');
      item.edited = element('span', 'qwebr-view-edited', 'edited');
      item.button = element('button', 'qwebr-view-cell', item.mark, element('span', 'qwebr-view-cell-name', title), item.edited, item.code);
      item.button.type = 'button';
      if (cell === this.cell) item.button.setAttribute('aria-current', 'true');
      item.button.addEventListener('click', () => this.choose(cell));
      return item;
    }

    /** Say how far each cell is, and whose code has changed since it ran. */
    updateList() {
      for (const { cell, title, button: entry, mark, edited, code } of this.items) {
        const isEdited = page.isEdited(cell);
        page.showMark(mark, cell);
        edited.hidden = !isEdited;
        entry.toggleAttribute('data-edited', isEdited);
        entry.title = isEdited ? `${title} (edited since it ran)` : title;
        code.textContent = page.codeOf(cell).split('\n').find((line) => line.trim()) ?? '';
        if (cell === this.cell) this.since.hidden = !isEdited;
      }
    }

    /** Go to a cell that the history names, if the view is open. Tells whether the view shows it. */
    follow(id) {
      if (!this.cell) return false;
      const cell = this.cells.find((each) => page.idOf(each) === id);
      if (!cell) this.close();
      else if (cell !== this.cell) this.move(cell);
      return Boolean(cell);
    }

    enter(cell) {
      this.cell = cell;
      this.cells = page.cells().filter(canShow);
      this.phase = cell.dataset.phase;
      page.showSlide(cell);
      const name = nameOf(cell);
      const at = this.cells.indexOf(cell);
      this.name.textContent = name;
      this.name.title = name;
      this.place.textContent = `${at + 1} of ${this.cells.length}`;
      this.steps.hidden = this.cells.length < 2;
      this.point(this.back, 'Previous cell', this.cells[at - 1]);
      this.point(this.forth, 'Next cell', this.cells[at + 1]);
      const { scrollTop } = this.list;
      this.items = this.cells.map((each, i) => this.makeItem(each, nameOf(each) || `Cell ${i + 1}`));
      this.list.replaceChildren(...this.items.map((item) => item.button));
      this.ways = WAYS.map(({ from }) => from(this.cells, at));
      this.offers.forEach((offer, i) => {
        const many = `${this.ways[i].length} ${this.ways[i].length === 1 ? 'cell' : 'cells'}`;
        offer.lastChild.textContent = many;
        offer.setAttribute('aria-label', `Run ${WAYS[i].name.toLowerCase()}, ${many}`);
      });

      this.pageSize = page.textSize(cell);
      this.editor = null;
      // Everything above the output goes to the left. The output stays where it is, as
      // widgets start again when they move.
      const output = page.outputOf(cell);
      this.moved = [];
      for (const node of partsAbove(output, cell)) this.take(node, this.code);
      cell.prepend(this.bar, this.cellsPart, this.left, this.divider);
      this.arrangeExercise(cell, this.cells[at + 1]);
      cell.querySelector('.qwebr-cell-status').after(this.since);
      cell.querySelector('.qwebr-button-run').after(this.more);
      this.more.hidden = this.cells.length < 2;
      cell.querySelector('.qwebr-activity').after(this.news);
      // The menu of an exercise doesn't list those that are `hidden`.
      this.own = [...cell.querySelectorAll('.qwebr-button-envir, .qwebr-button-expand')];
      for (const each of this.own) each.hidden = true;
      output.before(this.outputHead, this.empty);
      cell.append(this.shade, this.menu);
      this.shared = this.listOf(cell);
      this.variables.replaceChildren(this.shared.root);
      this.folds.variables.setAttribute('aria-controls', this.shared.root.id);

      this.aside = setAside(cell);
      cell.classList.add('qwebr-expanded');
      cell.style.setProperty('--qwebr-view-text', `${this.textSize}px`);
      cell.setAttribute('role', 'dialog');
      cell.setAttribute('aria-modal', 'true');
      cell.setAttribute('aria-label', name || `Cell ${this.place.textContent}`);
      // Clicks next to the buttons keep the focus in here, and don't turn slides on phones.
      cell.tabIndex = -1;
      cell.dataset.preventSwipe = '';
      cell.addEventListener('keydown', this.onKey, true);
      cell.addEventListener('keydown', this.keepKey);
      cell.addEventListener('click', this.onPress, true);
      cell.popover = 'manual';
      cell.showPopover();
      this.layout();
      this.update();
      // The list stays where it was.
      this.list.scrollTop = scrollTop;
      this.items[at]?.button.scrollIntoView({ block: 'nearest' });
      page.fit(cell);
    }

    /** Put a part of the cell somewhere else until the view goes away. */
    take(node, to) {
      const mark = document.createComment('');
      node.replaceWith(mark);
      to.append(node);
      this.moved.push([mark, node]);
    }

    /**
     * An exercise has what it asks above the code. The verdict, the buttons for the
     * hint and the solution, and the way on are below it, and what these show below them.
     */
    arrangeExercise(cell, next) {
      this.isCheck = false;
      const verdict = cell.querySelector('.qwebr-verdict');
      const helps = [...cell.querySelectorAll('.qwebr-button-help')];
      if (!verdict && !helps.length) return;
      this.question.replaceChildren(...questionOf(cell));
      if (this.question.firstChild) this.code.prepend(this.question);
      cell.querySelector('.qwebr-editor').after(this.said);
      if (verdict) this.take(verdict, this.said);
      this.said.append(this.helps);
      for (const node of helps) this.take(node, this.helps);
      if (!verdict || !next) return;
      const name = nameOf(next);
      this.nextName.textContent = name && `: ${name}`;
      this.next.title = `Go to the next cell${name && `: ${name}`}`;
      this.helps.append(this.next);
    }

    leave() {
      const { cell } = this;
      this.cell = null;
      this.shared.setOpen(false);
      cell.hidePopover();
      cell.removeEventListener('keydown', this.onKey, true);
      cell.removeEventListener('keydown', this.keepKey);
      cell.removeEventListener('click', this.onPress, true);
      for (const name of ['popover', 'role', 'aria-modal', 'aria-label', 'tabindex', 'data-prevent-swipe', 'data-closed', 'data-sheet']) cell.removeAttribute(name);
      for (const name of ['--qwebr-view-text', '--qwebr-view-split']) cell.style.removeProperty(name);
      if (!cell.getAttribute('style')) cell.removeAttribute('style');
      cell.classList.remove('qwebr-expanded');
      // Some have moved twice.
      for (const [mark, node] of this.moved.reverse()) mark.replaceWith(node);
      for (const node of [this.bar, this.cellsPart, this.left, this.divider, this.question, this.said, this.next, this.since, this.more, this.news, this.outputHead, this.empty, this.shade, this.menu]) node.remove();
      for (const node of this.aside) node.inert = false;
      for (const each of this.own) each.hidden = false;
      const editor = page.editorOf(cell);
      editor?.updateOptions({ fontSize: this.pageSize });
      editor?.layout();
      page.fit(cell);
    }

    /** Say where an arrow leads. */
    point(arrow, title, cell) {
      const name = cell && nameOf(cell);
      arrow.title = name ? `${title}: ${name}` : title;
      arrow.setAttribute('aria-label', arrow.title);
      arrow.toggleAttribute('data-end', !cell);
      if (cell) arrow.removeAttribute('aria-disabled');
      else arrow.setAttribute('aria-disabled', 'true');
    }

    /** The variables that the code of the cell can use */
    listOf(cell) {
      if (!this.lists.has(cell)) {
        const list = page.listVariables(cell, `${cell.id}-variables`, element('button'));
        // The heading opens it here.
        list.home = this.folds.variables;
        list.toggle = () => (this.phone.matches ? this.closeSheet() : this.setShown('variables', false));
        const { adder } = list;
        // On a phone, the list covers the code that gets a line.
        if (adder) list.adder = () => {
          const added = adder();
          return added && { add: (code) => { this.closeSheet(); added.add(code); } };
        };
        this.lists.set(cell, list);
      }
      return this.lists.get(cell);
    }

    /** How large the code and the output are, in pixels. Slides are for a whole room. */
    get textSize() {
      if (onSlides()) return Math.max(15, Math.min(28, innerWidth * 0.0155));
      const root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      return Math.max(0.9 * root, Math.min(18, innerWidth * 0.0115));
    }

    setShown(name, isShown) {
      this.shown[name] = isShown;
      // Without both the code and the output, there would be nothing to see.
      const other = { code: 'output', output: 'code' }[name];
      if (other && !isShown) this.shown[other] = true;
      this.layout();
    }

    openSheet(name, opener) {
      this.sheet = name;
      this.opener = opener;
      this.layout();
      const first = name === 'cells' ? this.itemOf(this.cell).button : this.variablesPart.querySelector('.qwebr-close');
      first.focus({ preventScroll: true });
    }

    closeSheet() {
      if (!this.sheet) return;
      this.sheet = '';
      this.layout();
      this.opener.focus({ preventScroll: true });
    }

    layout() {
      const { cell, shown, split } = this;
      const isPhone = this.phone.matches;
      this.shared.setOpen(isPhone ? this.sheet === 'variables' : shown.code && shown.variables);
      // Each part closes in the direction of its arrow.
      const icons = { cells: ['chevron-left', 'chevron-right'], code: ['chevron-left', 'chevron-right'], variables: ['chevron-down', 'chevron-up'], output: ['chevron-right', 'chevron-left'] };
      for (const [name, fold] of Object.entries(this.folds)) {
        fold.disabled = isPhone;
        fold.title = isPhone ? '' : `${shown[name] ? 'Close' : 'Open'} this part`;
        fold.setAttribute('aria-expanded', String(isPhone || shown[name]));
        fold.querySelector('i').dataset.icon = icons[name][shown[name] ? 0 : 1];
      }
      cell.dataset.closed = isPhone ? '' : Object.keys(shown).filter((name) => !shown[name]).join(' ');
      cell.dataset.sheet = isPhone ? this.sheet : '';
      // Phones have no room for these in the bar, and need the list for them.
      this.cellsPart.hidden = !isPhone && this.cells.length < 2;
      const home = isPhone ? this.cellsPart : this.bar;
      // Moving it would take the focus from its buttons.
      if (this.session.parentElement !== home) home.insertBefore(this.session, isPhone ? null : this.see);
      if (split) cell.style.setProperty('--qwebr-view-split', `${split}px`);
      else cell.style.removeProperty('--qwebr-view-split');
      page.editorOf(cell)?.layout();
    }

    /** Hear that the cells or what runs them have news. */
    update() {
      const { cell, restart, stop } = this;
      if (!cell) return;
      const focused = document.activeElement;
      const { isBusy } = page;
      restart.disabled = !page.isReady;
      // One takes the place of the other, and gets the focus along with it.
      restart.hidden = isBusy;
      stop.hidden = !isBusy;
      if (focused === restart && isBusy) stop.focus({ preventScroll: true });
      if (focused === stop && !isBusy) restart.focus({ preventScroll: true });

      // The editor may only get ready after the view has opened.
      const editor = page.editorOf(cell);
      if (editor && editor !== this.editor) {
        this.editor = editor;
        editor.updateOptions({ fontSize: this.textSize });
      }

      this.updateList();
      this.updateRuns();
      this.updateNews();
      const { phase } = cell.dataset;
      // The verdict on an exercise shows without the output.
      const isNews = phase !== this.phase && (phase === 'error' || (phase === 'running' && !this.isCheck));
      this.phase = phase;
      if (['done', 'error', 'stopped'].includes(phase)) this.isCheck = false;
      if (isNews && !this.shown.output) this.setShown('output', true);
    }

    handleKey(event) {
      if (event.key !== 'Escape') return;
      const { target } = event;
      // The browser closes an open menu.
      if ([...this.cell.querySelectorAll('.qwebr-menu, .qwebr-view-menu')].some((menu) => menu.offsetWidth)) return;
      if (target.closest('.monaco-editor')) {
        // The editor closes its suggestions first. Then the keyboard can leave it.
        if (this.cell.querySelector(':is(.suggest-widget, .find-widget, .parameter-hints-widget).visible')) return;
        event.stopPropagation();
        const next = this.cell.querySelector('.qwebr-button-run:enabled') ?? this.cell;
        next.focus({ preventScroll: true });
        return;
      }
      // The list goes back from an open variable by itself, and then closes.
      if (target.closest('.qwebr-cell-variables')) return;
      event.stopPropagation();
      event.preventDefault();
      if (this.sheet) this.closeSheet();
      else this.close();
    }
  }

  let view = null;

  /** Open a cell. With `outputOnly`, that is to look at what it shows. */
  const open = (cell, options) => (view ??= new ExpandedView()).open(cell, options);

  /** The button for a cell that is about to be on the page. Browsers without popovers have none. */
  globalThis.qwebrExpandButton = function (cell) {
    if (!HTMLElement.prototype.showPopover) return [];
    const expand = iconButton('qwebr-button-expand', 'Expand', 'page-expand', () => open(cell));
    expand.title = 'Fill the window with this cell';
    return [expand];
  };

  /** The button for a plot, to look at the output alone. */
  globalThis.qwebrEnlargeButton = function () {
    if (!HTMLElement.prototype.showPopover) return [];
    const enlarge = iconButton('', 'Enlarge', 'page-expand', async () => {
      await open(enlarge.closest('.qwebr-interactive-area'), { outputOnly: true });
      // With the small plots below it
      const plots = enlarge.closest('.qwebr-canvas-image') ?? enlarge.parentElement;
      plots.scrollIntoView({ block: 'nearest' });
    });
    enlarge.className = 'qwebr-plot-enlarge';
    enlarge.title = 'Fill the window with the output';
    return [enlarge];
  };

  globalThis.qwebrExpandedView = {
    open,
    follow: (id) => view?.follow(id) ?? false,
    update: () => view?.update(),
  };
})();
