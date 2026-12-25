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

  /** The variables or items that R describes with `many` fields each, as objects. */
  function readList(fields, many) {
    const list = [];
    for (let i = 0; i < fields.length; i += many) {
      const [name, type, value, opens, envir] = fields.slice(i, i + many);
      list.push({ name, type, value, ...(opens && { opens }), ...(envir && { envir }) });
    }
    return list;
  }

  /** What `part_of_table()` in R returns, as an object. */
  function readTable(fields) {
    const [type, size] = fields;
    const [rows, columns, start, count, width] = fields.slice(2, 7).map(Number);
    let next = 7;
    const take = (many) => fields.slice(next, (next += many));
    return { type, size, rows, columns, start, count, width, names: take(width), types: take(width), labels: take(count), cells: take(count * width) };
  }

  /** What `look_into()` in R returns, as an object, or null if there is nothing to show. */
  function readPart([opens, code, ...fields]) {
    if (!opens) return null;
    if (opens === 'table') return { code, ...readTable(fields) };
    const [type, size] = fields;
    const [rows, start, count] = fields.slice(2, 5).map(Number);
    return { code, type, size, rows, start, count, items: readList(fields.slice(5), 4) };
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
        if (fields) this.emit('variables', readList(fields, 5));
      } finally {
        this.asking = false;
      }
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
      // Which rows or items these are, and buttons for the others.
      this.pages = element('div', 'qwebr-table-pages');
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
    showTitle(name, detail) {
      this.back.title = this.outer.length ? `Back to ${this.outer.at(-1).code}` : this.backLabel;
      this.back.setAttribute('aria-label', this.back.title);
      this.title(name, name ? [name, ...(detail ? [' ', element('small', '', detail)] : [])] : []);
      this.pages.replaceChildren();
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

    /** Let the titles of a table sort it by their column: up, down, then as it was. */
    addSorting(titles, names) {
      titles.forEach((title, column) => {
        const name = names[column];
        const button = element('button', 'qwebr-table-sort');
        button.type = 'button';
        button.title = `Sort by ${name}`;
        button.setAttribute('aria-label', button.title);
        button.append(...title.childNodes);
        button.addEventListener('click', () => {
          const { sort } = this.opened;
          if (sort?.column !== column) this.opened.sort = { column, name, down: false };
          else this.opened.sort = sort.down ? undefined : { ...sort, down: true };
          this.requestPart(0);
        });
        title.replaceChildren(button);
        const { sort } = this.opened;
        if (sort?.column === column) title.setAttribute('aria-sort', sort.down ? 'descending' : 'ascending');
      });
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
          this.showTitle(code, `${this.kindOf(part)}, ${size}`);
          const { scrollTop, scrollLeft } = this.list;
          this.list.replaceChildren(items ? this.itemsOf(part) : this.rowsOf(part));
          this.list.scrollTop = scrolled ?? (again && !turned ? scrollTop : 0);
          this.list.scrollLeft = again ? scrollLeft : 0;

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
      if (part.rows > 1) this.addSorting([...holder.querySelectorAll('thead th')].slice(-part.width || Infinity), part.names);
      return holder;
    }

    /** The items of a list, which look like the variables. */
    itemsOf({ items, start }) {
      return this.tableOf(items.map((item, i) => this.row(item, false, () => this.openItem(item, start + i + 1))));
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
      this.dialog.header.after(this.list);
      this.dialog.actions.prepend(this.pages);
      this.root = this.dialog.element;
      this.home = this.dialog.closer;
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
      this.back.remove();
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
      this.root.append(this.list, this.pages, this.closer);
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
