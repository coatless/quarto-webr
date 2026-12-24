// Data frames as tables in the output of a cell. Only pages whose `df-print` asks for
// them have this.
(function () {
  const { element, iconButton, count, readTable, tableElement } = qwebrTableParts;
  const PAGE_ROWS = 10;
  const NUMBERS = ['integer', 'numeric', 'integer64'];
  // As tibbles have them. The full names would make most columns wider.
  const SHORT_TYPES = {
    numeric: 'dbl', integer: 'int', integer64: 'int64', character: 'chr', factor: 'fct', ordered: 'ord',
    logical: 'lgl', complex: 'cpl', Date: 'date', POSIXct: 'dttm', difftime: 'drtn',
  };

  /** Say which sides hide part of a wide table, so that they can look like it. */
  function markHiddenSides(holder) {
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

  /** The rows of `table` from `start` on. */
  function slice(table, start) {
    const cells = table.names.flatMap((_, column) => {
      const first = column * table.count + start;
      return table.cells.slice(first, Math.min(first + PAGE_ROWS, (column + 1) * table.count));
    });
    return { ...table, cells, labels: table.labels.slice(start, start + PAGE_ROWS) };
  }

  /** Function to show what `shown_table()` in R returns, all at once or in pages, as the cell's `options` say */
  globalThis.qwebrOutputTable = function (fields, options) {
    const table = readTable(fields);
    const root = element('div', 'qwebr-output-table');
    if (!table) return root;
    const { rows, columns, width, labels, types } = table;
    const many = table.count;
    const paged = options['df-print'] === 'paged';
    const typed = options['column-types'] ? String(options['column-types']) === 'true' : paged;
    // Numbers that only count the rows say nothing. Names always show.
    const numbers = String(options['row-numbers'] ?? '');
    const labeled = numbers === 'true' || labels.some((label, i) => (numbers === 'false' ? !/^\d+$/.test(label) : label !== String(i + 1)));
    const holder = element('div', 'qwebr-output-table-holder');
    const pages = element('div', 'qwebr-table-pages');
    const position = element('span', 'qwebr-table-position');

    const show = (part) => {
      const node = tableElement({ ...part, types: types.map((type) => SHORT_TYPES[type] ?? type) }, { labeled, typed });
      for (const line of node.rows) {
        types.forEach((type, i) => { if (NUMBERS.includes(type)) line.cells[i + Number(labeled)].className = 'qwebr-number'; });
      }
      holder.replaceChildren(node);
    };

    let text = '';
    const turnTo = (start) => {
      show(slice(table, start));
      const total = many < rows ? `the first ${count(many)}, out of ${count(rows)}` : count(rows);
      text = `Rows ${count(start + 1)} to ${count(Math.min(start + PAGE_ROWS, many))} of ${total}`;
      return start;
    };
    if (paged && many > PAGE_ROWS) {
      let start = turnTo(0);
      const turn = (icon, label, by) => iconButton(icon, label, () => {
        // The buttons stay where they are, even below fewer rows.
        holder.style.minHeight ||= `${holder.offsetHeight}px`;
        start = turnTo(start + by);
        update();
      });
      const previous = turn('fa-chevron-left', 'Previous rows', -PAGE_ROWS);
      const next = turn('fa-chevron-right', 'Next rows', PAGE_ROWS);
      const update = () => {
        position.textContent = text;
        previous.disabled = start === 0;
        next.disabled = start + PAGE_ROWS >= many;
      };
      update();
      position.setAttribute('aria-live', 'polite');
      pages.append(position, previous, next);
    } else {
      show(table);
      const notes = [];
      if (!rows) notes.push('0 rows');
      else if (many < rows) notes.push(`First ${count(many)} of ${count(rows)} rows`);
      if (width < columns) notes.push(`${notes.length ? 'f' : 'F'}irst ${count(width)} of ${count(columns)} columns`);
      position.textContent = notes.join(', ');
      if (notes.length) pages.append(position);
    }

    root.append(holder);
    if (pages.childNodes.length) root.append(pages);
    markHiddenSides(holder);
    return root;
  };
})();
