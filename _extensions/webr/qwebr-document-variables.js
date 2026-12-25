// The variables: lists of what the reader's code has defined, which can show what
// is in one of them instead: the rows of a table or the items of a list. They
// follow along as cells run.
(function () {
  const COLUMNS = ['Name', 'Type', 'Value'];

  const EMPTY = 'No variables yet. Run a cell that creates some.';
  const EMPTY_CELL = 'No variables yet. Run code that creates some.';
  const EMPTY_PREPARED = 'No variables yet. Some are ready for you once you run the code.';
  const STARTING = 'R is starting.';
  const UNUSED = 'R loads when you run code.';
  const FAILED = "R couldn't start.";
  const WAITING = 'Waiting for the running cell.';
  const TITLE = 'R variables';

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function iconButton(icon, label, onClick) {
    const button = element('button', 'qwebr-button');
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    const picture = element('i', `fa-solid ${icon}`);
    picture.setAttribute('aria-hidden', 'true');
    button.append(picture);
    button.addEventListener('click', onClick);
    return button;
  }

  const count = (number) => number.toLocaleString('en');
  const amount = (number, thing) => (number ? `${count(number)} ${thing}${number === 1 ? '' : 's'}` : '');
  const inEnvir = ({ envir }) => (envir ? ` in ${envir}` : '');
  const keyOf = ({ envir = '', name }) => JSON.stringify([envir, name]);

  /** The part of a table that R sent, as a table for the page. */
  function tableElement({ names, types, labels, cells }, { labeled = true, typed = true } = {}) {
    const table = element('table', labeled ? 'qwebr-table-labeled' : '');
    const titles = element('tr');
    if (labeled) titles.append(element('th'));
    names.forEach((name, i) => {
      const title = element('th', '', name);
      title.scope = 'col';
      if (typed) title.append(element('small', '', types[i]));
      titles.append(title);
    });
    const head = element('thead');
    head.append(titles);
    const body = element('tbody');
    labels.forEach((label, row) => {
      const line = element('tr');
      const title = element('th', '', label);
      title.scope = 'row';
      // R sends the cells column by column.
      line.append(...(labeled ? [title] : []), ...names.map((_, column) => element('td', '', cells[column * labels.length + row])));
      body.append(line);
    });
    table.append(head, body);
    return table;
  }

  /** The variables or items that R describes with five fields each, as objects. `last` names the fifth. */
  function readList(fields, last) {
    const list = [];
    for (let i = 0; i < fields.length; i += 5) {
      const [name, type, value, opens, more] = fields.slice(i, i + 5);
      list.push({ name, type, value, ...(opens && { opens }), ...(more && { [last]: more }) });
    }
    return list;
  }

  /** What `part_of_table()` in R returns, as an object. */
  function readTable(fields) {
    const [type, size] = fields;
    const [rows, columns, start, count, width] = fields.slice(2, 7).map(Number);
    let next = 7;
    const take = (many) => fields.slice(next, (next += many));
    return { type, size, rows, columns, start, count, width, names: take(width), types: take(width), labels: take(count), cells: take(count * width), order: take(1)[0], at: { row: take(count), before: take(width), after: take(width), around: take(2), columns: take(width), names: take(width), order: take(1)[0] } };
  }

  /** The code for rows and columns of a table, by their numbers on show. None of one kind stands for all of them. */
  function codeOfSelection({ code, at }, rows, columns) {
    const several = (refs) => {
      const isRange = refs.every((ref, i) => Number(ref) === Number(refs[0]) + i);
      return refs.length === 1 ? refs[0] : isRange ? `${refs[0]}:${refs.at(-1)}` : `c(${refs.join(', ')})`;
    };
    const chosen = rows.length && several(rows.map((row) => at.row[row]));
    const named = columns.length > 1 && several(columns.map((column) => at.names[column]));
    // A vector has no rows of its own, and [[ ]] is for one value.
    if (!at.around[0]) return rows.length > 1 ? `${code}[${chosen}]` : rows.length ? at.before[0] + chosen + at.after[0] : '';
    if (!columns.length) return rows.length ? at.around[0] + chosen + at.around[1] : '';
    if (named) return `${code}[${chosen || at.order}, ${named}]`;
    return rows.length ? at.before[columns[0]] + chosen + at.after[columns[0]] : at.columns[columns[0]];
  }

  /** What `look_into()` in R returns, as an object, or null if there is nothing to show. */
  function readPart([opens, code, ...fields]) {
    if (!opens) return null;
    if (opens === 'table') return { code, ...readTable(fields) };
    const [type, size] = fields;
    const [rows, start, count] = fields.slice(2, 5).map(Number);
    return { code, type, size, rows, start, count, items: readList(fields.slice(5), 'code') };
  }

  /** Stands between the lists and R: asks once R has time, and passes on what happens on the page. */
  class VariablesSource {
    constructor() {
      this.state = 'starting';
      this.listeners = {};
      this.asking = false;
      this.expect();
    }

    /** A webR that gets replaced never answers, so this ends the wait for it. */
    expect() {
      this.lost = new Promise((resolve) => {
        this.lose = () => resolve(null);
      });
    }

    /** Whether a cell is running, which R has to finish first. */
    get active() {
      return qwebrIsBusy();
    }

    on(event, handler) {
      (this.listeners[event] ??= []).push(handler);
    }

    emit(event, ...news) {
      this.state = { ready: 'ready', fatal: 'failed', restarting: 'starting' }[event] ?? this.state;
      if (event === 'restarting') {
        this.lose();
        this.expect();
      }
      for (const handler of this.listeners[event] ?? []) handler(...news);
    }

    /** Call a function of ours in R, once it is its turn. Null if R was replaced. */
    async ask(code) {
      let fields = null;
      await qwebrRunHidden(async () => {
        fields = await Promise.race([mainWebR.evalRRaw(code, 'string[]'), this.lost]);
      });
      return fields;
    }

    async requestVariables() {
      // One that waits will see all that ran before it.
      if (this.state !== 'ready' || this.asking) return;
      this.asking = true;
      try {
        const fields = await this.ask(qwebrCallR('variables'));
        if (fields) this.emit('variables', readList(fields, 'envir'));
      } finally {
        this.asking = false;
      }
    }

    /** An open table with all its rows, or what is selected in it, as text for a spreadsheet. */
    async copyTable({ envir, name, path, sort, copied }) {
      const { column = -1, down = false } = sort ?? {};
      const [text = ''] = (await this.ask(qwebrCallR('copy_table', name, path, envir ?? '', column + 1, down, ...copied))) ?? [];
      return text;
    }

    async requestPart({ view, envir, name, path, start, sort }) {
      if (this.state !== 'ready') return;
      let part;
      try {
        const fields = await this.ask(qwebrCallR('look_into', name, path, start, envir ?? '', ...(sort ? [sort.column + 1, sort.down] : [])));
        if (!fields) return;
        part = readPart(fields);
      } catch (error) {
        part = { error: error.message };
      }
      this.emit('part', { view, envir, name, path, part });
    }
  }

  /** Put text that is still on its way on the clipboard, and say on the button that it is there. */
  async function copyFrom(button, text) {
    const icon = button.querySelector('i');
    // Safari only lets a page copy right after a click, so it gets the promise.
    if (globalThis.ClipboardItem && navigator.clipboard.write) {
      const blob = Promise.resolve(text).then((words) => new Blob([words], { type: 'text/plain' }));
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
    } else await navigator.clipboard.writeText(await text);
    icon.className = 'fa-solid fa-check';
    setTimeout(() => { icon.className = 'fa-regular fa-copy'; }, 2000);
  }

  // What a table in the output of a cell is made of, too
  globalThis.qwebrTableParts = { element, iconButton, count, readTable, tableElement };

  let lastId = 0;

  /**
   * A list of variables. Each kind says what it lists (`contents`) and where
   * titles go (`title`), and has a `root` and a button to give the focus to if
   * nothing else is left (`home`).
   */
  class VariablesView {
    constructor(engine, backLabel) {
      this.engine = engine;
      // Answers about what is open come back with this.
      this.id = ++lastId;
      this.following = false;
      // What the list shows, by name. Null until R has answered.
      this.shown = null;
      // The variables as R last listed them.
      this.latest = [];
      // What is open instead of the list: {envir, name, path, start, sort}. The
      // numbers in `path` lead to an item of the variable, counted from 1. `sort`
      // has the number and name of a column, and whether it goes `down`.
      this.opened = null;
      // The lists that it is in, from the variable on.
      this.outer = [];
      // Which one the page shows, as the answer may take a while.
      this.place = null;

      this.backLabel = backLabel;
      this.back = iconButton('fa-chevron-left', backLabel, () => this.goBack());
      this.list = element('div', 'qwebr-variables-list');
      // Lets keyboard users scroll it.
      this.list.tabIndex = 0;
      this.list.addEventListener('blur', () => this.list.classList.remove('qwebr-by-mouse'));
      // Which rows or items these are, and buttons for the others.
      this.pages = element('div', 'qwebr-table-pages');
      // The R code for what is open, in the order it is in, or for the value picked in it.
      this.code = element('div', 'qwebr-variables-code');
      this.code.hidden = true;
    }

    start() {
      this.follow();
      this.showTitle();
      this.refresh();
    }

    forget() {
      this.shown = null;
      this.opened = null;
      this.outer = [];
    }

    /** What the button that opens a variable is called. */
    viewLabel({ name }) {
      return `View ${name}`;
    }

    /** Name what is open, or go back to the title of the list. */
    showTitle(name, kind, size) {
      this.back.title = this.outer.length ? `Back to ${this.outer.at(-1).code}` : this.backLabel;
      this.back.setAttribute('aria-label', this.back.title);
      const parts = [name];
      if (kind) {
        // Phones only have room for the size.
        const detail = element('small');
        detail.append(element('span', 'qwebr-variables-type', `${kind}, `), size);
        parts.push(' ', detail);
      }
      this.title(name, name ? parts : []);
      this.pages.replaceChildren();
      this.showCode('');
    }

    /** Do `work`, which may replace the button that has the focus. */
    keepFocus(work, otherwise = this.home) {
      const label = this.root.contains(document.activeElement) && document.activeElement.getAttribute('aria-label');
      work();
      if (label === false || this.root.contains(document.activeElement)) return;
      const same = [...this.root.querySelectorAll('button:enabled')].find((button) => button.getAttribute('aria-label') === label);
      const next = same ?? (typeof otherwise === 'function' ? otherwise() : otherwise);
      next.focus({ preventScroll: true });
    }

    follow() {
      if (this.following) return;
      this.following = true;
      const whenOpen =
        (work) =>
        (...args) => {
          if (this.isOpen) work(...args);
        };
      const refresh = whenOpen(() => this.refresh());
      for (const event of ['ran', 'ready']) this.engine.on(event, refresh);
      const lost = (reason) =>
        whenOpen(() => {
          this.latest = [];
          if (this.opened) this.backToList();
          this.explain(reason);
        });
      this.engine.on('restarting', lost(STARTING));
      this.engine.on('fatal', lost(FAILED));
      this.engine.on(
        'variables',
        whenOpen((variables) => {
          // Another list on the page may have asked. That is no news here.
          const same = this.shown && JSON.stringify(variables) === JSON.stringify(this.latest);
          this.latest = variables;
          if (!this.opened && !same) this.keepFocus(() => this.show(variables));
        }),
      );
      this.engine.on(
        'part',
        whenOpen(({ view, envir, name, path, part }) => {
          if (view !== this.id || name !== this.opened?.name || envir !== this.opened.envir) return;
          if (String(path) !== String(this.opened.path)) return;
          if (part) this.showPart(part);
          else this.backToList();
        }),
      );
    }

    refresh() {
      // Once R is ready, the list takes the place of this at once.
      if (this.shown === null && !this.opened) {
        this.explain({ ready: this.engine.active ? WAITING : '', failed: FAILED, idle: UNUSED }[this.engine.state] ?? STARTING);
      }
      this.engine.requestVariables();
      if (this.opened) this.requestPart(this.opened.start);
    }

    requestPart(start) {
      const { envir, name, path, sort } = this.opened;
      this.engine.requestPart({ view: this.id, envir, name, path, start, sort });
    }

    /** Give the titles of a table a button that selects their column, and one that sorts by it: up, down, then as it was. */
    addTitles(titles, names, { isVector, rows }) {
      titles.forEach((title, column) => {
        const name = names[column];
        const { sort } = this.opened;
        const isSorted = sort?.column === column;
        const label = element('button', 'qwebr-table-name');
        label.type = 'button';
        label.title = `Select ${name}`;
        label.setAttribute('aria-label', label.title);
        label.append(...title.childNodes);
        const button = element('button', 'qwebr-table-sort');
        button.type = 'button';
        button.title = `Sort by ${name}`;
        button.setAttribute('aria-label', button.title);
        button.innerHTML = '<svg viewBox="0 0 10 16" aria-hidden="true"><path d="M5 2.5L8.5 6.5h-7z"/><path d="M5 13.5L1.5 9.5h7z"/></svg>';
        button.addEventListener('click', () => {
          // Not `sort`: a second click may come before the answer to the first one.
          const now = this.opened.sort;
          this.opened.sort = now?.column !== column ? { column, name, down: false } : now.down ? undefined : { ...now, down: true };
          this.requestPart(0);
        });
        // All of a vector is what is open already.
        const parts = element('div', 'qwebr-table-title');
        parts.append(...(isVector ? label.childNodes : [label]), ...(rows > 1 ? [button] : []));
        title.replaceChildren(parts);
        if (isSorted) title.setAttribute('aria-sort', sort.down ? 'descending' : 'ascending');
      });
    }

    /** A button that copies the text that `getText` returns, or will return. */
    copyButton(label, getText) {
      const button = iconButton('fa-copy', label, () => copyFrom(button, getText()));
      button.firstChild.className = 'fa-regular fa-copy';
      button.append(element('span', '', label));
      return button;
    }

    /** Offer the code for what is on show, to copy or to add to a cell, and say in a few words what it is for. */
    showCode(code, about = '') {
      this.code.hidden = !code && !about;
      this.code.replaceChildren(element('span', 'qwebr-variables-about', about));
      if (!code) return;
      // The function that adds code, and the name of the cell if that isn't plain to see
      const { add, name } = this.adder?.() ?? {};
      const copy = this.copyButton('Copy code', () => code);
      if (add) {
        const button = iconButton('fa-plus', name ? `Add this code to “${name}”` : 'Add this code to the cell', () => add(code));
        button.append(element('span', '', 'Code'));
        this.code.append(button);
      }
      this.code.append(copy);
      // The code itself could take a lot of room.
      for (const button of this.code.querySelectorAll('button')) button.title += `\n${code}`;
    }

    /**
     * Let the reader select in a table as in a spreadsheet: a value, or whole
     * rows and columns with a click on their names, each of which adds one or
     * takes it back. The Shift key and dragging select all in between.
     */
    addSelecting(holder, part) {
      const { at, names, code, order, start } = part;
      const [table, button] = [holder.querySelector('table'), this.copyTable];
      const body = table.tBodies[0];
      const titles = [...table.tHead.querySelectorAll('.qwebr-table-name')];
      const otherwise = order || (this.opened.path.length ? code : '');
      const { selection } = this.opened;
      // The code may have changed the table since.
      let rows = new Set((selection?.rows ?? []).map((row) => at.row.indexOf(row)).filter((row) => row >= 0));
      let columns = new Set((selection?.columns ?? []).filter(({ name, column }) => names[column] === name).map(({ column }) => column));
      // Whether these are values, not whole rows or columns
      let values = selection?.values && rows.size > 0 && columns.size > 0;
      if (selection?.values && !values) rows = columns = new Set();
      // Where Shift and dragging start
      let from = null;

      const sorted = (set) => [...set].sort((one, other) => one - other);
      const show = () => {
        const some = rows.size + columns.size > 0;
        [...body.rows].forEach((line, row) => {
          const inRow = some && (!rows.size || rows.has(row));
          line.cells[0].classList.toggle('qwebr-selected', !values && rows.has(row));
          [...line.cells].slice(1).forEach((cell, column) => cell.classList.toggle('qwebr-selected', inRow && (!columns.size || columns.has(column))));
        });
        titles.forEach((title, column) => {
          const isOn = !values && columns.has(column);
          title.setAttribute('aria-pressed', String(isOn));
          title.closest('th').classList.toggle('qwebr-selected', isOn);
        });
        table.classList.toggle('qwebr-one-value', values && rows.size === 1 && columns.size === 1);
        const chosen = { rows: sorted(rows), columns: sorted(columns) };
        this.opened.selection = some ? { values, rows: chosen.rows.map((row) => at.row[row]), columns: chosen.columns.map((column) => ({ name: names[column], column })) } : undefined;
        // What the button above copies, by number in the order on show
        this.opened.copied = some ? [chosen.rows.map((row) => start + row + 1), chosen.columns.map((column) => column + 1)] : [];
        button.title = some ? 'Copy the selected values, to paste into a spreadsheet' : 'Copy all values, to paste into a spreadsheet';
        const { sort } = this.opened;
        const about = values ? amount(rows.size * columns.size, 'value') : [amount(rows.size, 'row'), amount(columns.size, 'column')].filter(Boolean).join(', ');
        this.showCode(codeOfSelection(part, chosen.rows, chosen.columns) || otherwise, about || (sort ? `Sorted by ${sort.name}` : 'Select something to get its code'));
      };
      const between = (one, other) => Array.from({ length: Math.abs(one - other) + 1 }, (_, i) => Math.min(one, other) + i);

      const selectValues = (row, column, isMore) => {
        const isSame = values && rows.size === 1 && columns.size === 1 && rows.has(row) && columns.has(column);
        if (!isMore || from?.row === undefined || from.column === undefined) from = { row, column };
        values = isMore || !isSame;
        rows = new Set(values ? between(from.row, row) : []);
        columns = new Set(values ? between(from.column, column) : []);
        show();
      };
      const selectWhole = (kind, number, isMore) => {
        if (values) rows = columns = new Set();
        const now = new Set(kind === 'row' ? rows : columns);
        if (isMore && from?.[kind] !== undefined) between(from[kind], number).forEach((each) => now.add(each));
        else if (!now.delete(number)) now.add(number);
        from = { [kind]: number };
        values = false;
        if (kind === 'row') rows = now;
        else columns = now;
        show();
      };

      const placeOf = ({ target }) => {
        const cell = target.closest?.('tbody > tr > *');
        return cell && { row: cell.parentElement.sectionRowIndex, column: cell.cellIndex - 1 };
      };
      // The value where the mouse went down, and whether it has left that since
      let pressed = null;
      let isDragged = false;
      // The list gets the focus, but with the Shift key browsers would show a ring for that.
      body.addEventListener('mousedown', (event) => {
        event.preventDefault();
        this.list.classList.add('qwebr-by-mouse');
        this.list.focus({ preventScroll: true });
      });
      body.addEventListener('pointerdown', (event) => {
        const place = placeOf(event);
        // A finger that moves scrolls.
        pressed = event.pointerType === 'mouse' && place?.column >= 0 && !event.shiftKey ? place : null;
        isDragged = false;
      });
      body.addEventListener('pointerover', (event) => {
        const place = placeOf(event);
        if (!pressed || event.buttons !== 1 || !(place?.column >= 0)) return;
        isDragged ||= place.row !== pressed.row || place.column !== pressed.column;
        if (!isDragged) return;
        from = pressed;
        selectValues(place.row, place.column, true);
      });
      body.addEventListener('click', (event) => {
        const place = placeOf(event);
        if (!place || isDragged) return;
        // The only column of a vector has no name to click.
        if (place.column < 0 && titles.length) selectWhole('row', place.row, event.shiftKey);
        else selectValues(place.row, Math.max(place.column, 0), event.shiftKey);
      });
      titles.forEach((title, column) => title.addEventListener('click', (event) => selectWhole('column', column, event.shiftKey)));
      show();
    }

    /** Open a variable. */
    openVariable({ envir, name }) {
      this.scrolled = this.list.scrollTop;
      this.lookAt({ envir, name, path: [], start: 0 });
    }

    /** Open an item of the list that is open, by its number. */
    openItem(item, number) {
      const { envir, name, path } = this.opened;
      this.outer.push({ ...this.opened, scrolled: this.list.scrollTop, left: this.viewLabel(item) });
      this.lookAt({ envir, name, path: [...path, number], start: 0 });
    }

    /** One step back: to the list that has the open item, or to the variables. */
    goBack() {
      if (this.outer.length) this.lookAt(this.outer.pop());
      else this.backToList();
    }

    /** Ask for what is to open. */
    lookAt(opened) {
      this.opened = opened;
      // What the page shows stays until the answer is there, which takes a
      // moment only unless a cell is running.
      if (this.engine.active) {
        this.keepFocus(() => {
          this.showTitle(opened.name);
          this.explain(WAITING);
        }, this.back);
      }
      this.requestPart(opened.start);
    }

    /** Back to the variables. */
    backToList() {
      const label = this.viewLabel(this.opened);
      this.opened = null;
      this.outer = [];
      this.keepFocus(
        () => {
          this.showTitle();
          this.show(this.latest);
          this.list.scrollTop = this.scrolled;
        },
        () => this.buttonFor(label) ?? this.home,
      );
    }

    /** The button in the list that is called `label`. */
    buttonFor(label) {
      return [...this.list.querySelectorAll('button')].find((button) => button.getAttribute('aria-label') === label);
    }

    showPart(part) {
      const { name, path, sort, scrolled, left } = this.opened;
      if (sort && !part.error && part.names?.[sort.column] !== sort.name) {
        // The code has made another table, which has something else there.
        this.opened.sort = undefined;
        this.requestPart(0);
        return;
      }
      this.keepFocus(
        () => {
          if (part.error) {
            this.showTitle(name);
            this.explain(`R couldn't show this one. ${part.error}`);
            return;
          }
          const { code, size, rows, start, count: many, columns, width, items } = part;
          const again = this.place === String(path);
          const turned = start !== this.opened.start;
          this.place = String(path);
          Object.assign(this.opened, { code, start, scrolled: undefined, left: undefined });
          this.showTitle(code, this.kindOf(part), size);
          const { scrollTop, scrollLeft } = this.list;
          this.list.replaceChildren(items ? this.itemsOf(part) : this.rowsOf(part));
          this.list.scrollTop = scrolled ?? (again && !turned ? scrollTop : 0);
          this.list.scrollLeft = again ? scrollLeft : 0;
          if (items) this.showCode(path.length ? code : '');
          else {
            this.copyTable = this.copyButton('Copy values', () => this.engine.copyTable(this.opened));
            this.copyTable.classList.add('qwebr-variables-copy');
            this.back.parentElement.children[1].after(this.copyTable);
            this.addSelecting(this.list, part);
          }

          const parts = [];
          const things = items ? 'items' : 'rows';
          if (many < rows) parts.push(`${things} ${count(start + 1)} to ${count(start + many)} of ${count(rows)}`);
          if (width < columns) parts.push(`first ${count(width)} of ${count(columns)} columns`);
          if (!parts.length) return;
          const text = parts.join(', ');
          this.pages.append(element('span', 'qwebr-table-position', text[0].toUpperCase() + text.slice(1)));
          if (many === rows) return;
          const turn = (icon, label, to) => {
            const button = iconButton(icon, `${label} ${things}`, () => this.requestPart(to));
            button.disabled = to < 0 || to >= rows;
            return button;
          };
          this.pages.append(turn('fa-chevron-left', 'Previous', start - 1), turn('fa-chevron-right', 'Next', start + many));
        },
        () => (left && this.buttonFor(left)) ?? this.back,
      );
    }

    /** The rows of a table. */
    rowsOf(part) {
      const holder = element('div', 'qwebr-table');
      holder.append(tableElement(part));
      this.addTitles([...holder.querySelectorAll('thead th')].slice(-part.width || Infinity), part.names, { isVector: !part.at.around[0], rows: part.rows });
      return holder;
    }

    /** The items of a list, which look like the variables. */
    itemsOf({ items, start, code }) {
      const rows = items.map((item, i) => {
        const row = this.row(item, false, () => this.openItem(item, start + i + 1));
        // One that doesn't open shows its code instead, until the next click.
        if (!item.opens) {
          row.addEventListener('click', () => {
            if (String(getSelection())) return;
            const isPicked = row.classList.toggle('qwebr-picked');
            for (const other of rows) if (other !== row) other.classList.remove('qwebr-picked');
            this.showCode(isPicked ? item.code : this.opened.path.length ? code : '', isPicked ? item.name : '');
          });
        }
        return row;
      });
      return this.tableOf(rows);
    }

    /** What the title of an open variable says it is. */
    kindOf({ type }) {
      return type;
    }

    /** Say why nothing is listed. */
    explain(text) {
      this.shown = null;
      this.place = null;
      this.list.replaceChildren(element('p', '', text));
    }

    show(variables) {
      const before = this.shown;
      this.shown = new Map(variables.map((variable) => [keyOf(variable), `${variable.type} ${variable.value}`]));
      const changed = (variable) => before !== null && before.get(keyOf(variable)) !== this.shown.get(keyOf(variable));
      this.place = null;
      this.list.replaceChildren(...this.contents(variables, changed));
    }

    /** A table of variables with these rows. */
    tableOf(rows) {
      const table = element('table', 'qwebr-variables-table');
      const widths = element('colgroup');
      widths.append(...COLUMNS.map(() => element('col')));
      const head = element('thead');
      const titles = element('tr');
      for (const column of COLUMNS) {
        const title = element('th', '', column);
        title.scope = 'col';
        titles.append(title);
      }
      head.append(titles);
      const body = element('tbody');
      body.append(...rows);
      table.append(widths, head, body);
      return table;
    }

    /** One line of the list, and what a click on it does if it opens. */
    row(variable, changed, open = () => this.openVariable(variable)) {
      const { name, type, value } = variable;
      const row = element('tr', changed ? 'qwebr-changed' : '');
      const title = element('th', '', name);
      title.scope = 'row';
      const text = element('td', '', value);
      // Long values are cut off.
      for (const [cell, full] of [
        [title, name],
        [text, value],
      ])
        cell.title = full;
      if (variable.opens) {
        title.replaceChildren(this.link(variable));
        row.classList.add('qwebr-variables-link');
        row.addEventListener('click', open);
      }
      row.append(title, element('td', '', type), text);
      return row;
    }

    link(variable) {
      const link = element('button', '', variable.name);
      link.type = 'button';
      link.setAttribute('aria-label', this.viewLabel(variable));
      return link;
    }
  }

  /** The variables of the whole page, in a window. */
  class VariablesWindow extends VariablesView {
    constructor(engine) {
      super(engine, 'Back to all variables');
      // The environments of the page's cells, in order.
      this.environments = [];
      this.dialog = new QwebrDialog('qwebr-variables', TITLE);
      this.dialog.onClose = () => this.forget();
      this.dialog.onEscape = () => {
        if (!this.opened) return false;
        this.goBack();
        return true;
      };
      this.dialog.header.after(this.list, this.code);
      this.dialog.actions.prepend(this.pages);
      this.root = this.dialog.element;
      this.home = this.dialog.closer;
      this.adder = () => {
        const cell = qwebrCellFor(this.opened.envir);
        return cell && { name: cell.name, add: (code) => {
          this.close();
          const slide = cell.area.closest('.reveal .slides section');
          if (slide) {
            const { h, v } = Reveal.getIndices(slide);
            Reveal.slide(h, v);
          } else cell.area.scrollIntoView({ block: 'center' });
          qwebrAddCode(cell.id, code);
        } };
      };
    }

    get isOpen() {
      return this.root.isConnected;
    }

    open() {
      if (this.isOpen) return;
      this.dialog.open();
      this.start();
    }

    close() {
      this.dialog.close();
    }

    title(opened, nodes) {
      const { heading } = this.dialog;
      heading.replaceChildren(...(opened ? nodes : [TITLE]));
      // Not the cross, which would lose the focus.
      for (const button of [this.back, this.copyTable]) button?.remove();
      if (opened) heading.before(this.back);
    }

    viewLabel(variable) {
      return super.viewLabel(variable) + inEnvir(variable);
    }

    kindOf(part) {
      return super.kindOf(part) + inEnvir(this.opened);
    }

    /** By environment, the shared one first and the others in the order of the page. */
    contents(variables, changed) {
      if (!variables.length) return [element('p', '', EMPTY)];
      const groups = new Map([['global', []], ...this.environments.map((envir) => [envir, []])]);
      for (const variable of variables) {
        const { envir = 'global' } = variable;
        if (!groups.has(envir)) groups.set(envir, []);
        groups.get(envir).push(variable);
      }
      const used = [...groups].filter(([, members]) => members.length);
      // Name the environments only on pages that have some.
      const named = used.length > 1 || used[0][0] !== 'global';
      return [
        this.tableOf(
          used.flatMap(([envir, members]) => {
            const rows = members.map((variable) => this.row(variable, changed(variable)));
            if (!named) return rows;
            const heading = element('th', '', envir);
            heading.scope = 'rowgroup';
            heading.colSpan = COLUMNS.length;
            const row = element('tr');
            row.append(heading);
            return [row, ...rows];
          }),
        ),
      ];
    }
  }

  /** The variables of one environment, inside a cell that uses it. The button `tag` opens and closes them. */
  class CellVariables extends VariablesView {
    constructor(engine, { id, envir, tag, inherit = true, prepared = false }) {
      super(engine, 'Back to the variables');
      this.envir = envir;
      // Whether the cell can use the variables that others share.
      this.inherit = inherit;
      // Whether the exercise has a setup, which runs only with the reader's code.
      this.prepared = prepared;
      this.home = tag;
      this.root = element('div', 'qwebr-cell-variables');
      this.root.id = id;
      this.root.hidden = true;
      this.root.setAttribute('role', 'group');
      this.root.setAttribute('aria-label', `Variables in ${envir}`);
      this.closer = qwebrCloseButton('Close the variables', () => this.toggle());
      this.closer.classList.add('qwebr-variables-close');
      this.root.append(this.list, this.code, this.pages, this.closer);
      this.root.addEventListener('keydown', (event) => {
        // The arrow keys scroll in here, and must not turn a slide as well.
        event.stopPropagation();
        if (event.key !== 'Escape') return;
        if (this.opened) this.goBack();
        else this.toggle();
      });
      tag.setAttribute('aria-controls', id);
      tag.setAttribute('aria-expanded', 'false');
      tag.addEventListener('click', () => this.toggle());
    }

    get isOpen() {
      return !this.root.hidden;
    }

    toggle() {
      const hadFocus = this.root.contains(document.activeElement);
      this.root.hidden = this.isOpen;
      this.home.setAttribute('aria-expanded', String(this.isOpen));
      if (this.isOpen) {
        this.start();
        return;
      }
      this.forget();
      if (hadFocus) this.home.focus({ preventScroll: true });
    }

    /** Only an open variable has a title. The list names its environment itself. */
    title(opened, nodes) {
      this.header?.remove();
      if (!opened) return;
      this.header = element('div', 'qwebr-cell-variables-header');
      const title = element('div', 'qwebr-cell-variables-title');
      title.append(...nodes);
      this.header.append(this.back, title);
      this.root.prepend(this.header);
    }

    /** What the columns are goes without saying in here. */
    tableOf(rows) {
      const table = super.tableOf(rows);
      table.tHead.className = 'qwebr-visually-hidden';
      return table;
    }

    /** What the environment has, then the shared variables that the cell can use too. */
    contents(variables, changed) {
      const own = variables.filter(({ envir }) => envir === this.envir);
      const names = new Set(own.map(({ name }) => name));
      const shared = this.inherit ? variables.filter(({ envir, name }) => !envir && !names.has(name)) : [];
      const nodes = [
        own.length ? this.tableOf(own.map((variable) => this.row(variable, changed(variable)))) : element('p', '', this.prepared ? EMPTY_PREPARED : EMPTY_CELL),
      ];
      if (own.length) {
        const line = element('p', 'qwebr-variables-envir', 'In ');
        line.append(element('span', '', this.envir));
        nodes.unshift(line);
      }
      if (shared.length) {
        const line = element('p', 'qwebr-variables-shared', 'Also available: ');
        shared.forEach((variable, index) => {
          if (index) line.append(', ');
          const name = variable.opens ? this.link(variable) : element('span', '', variable.name);
          name.title = `${variable.type} ${variable.value}`;
          if (variable.opens) name.addEventListener('click', () => this.openVariable(variable));
          line.append(name);
        });
        nodes.push(line);
      }
      return nodes;
    }
  }

  // The page reports here, and the panel opens the window.
  globalThis.qwebrVariables = new VariablesSource();
  globalThis.QwebrVariablesWindow = VariablesWindow;
  globalThis.QwebrCellVariables = CellVariables;
})();
