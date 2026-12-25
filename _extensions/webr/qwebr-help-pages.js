// Help pages. R shows them as text, which can be longer than ten slides. Here they get
// their sections back: tabs on slides, and parts to unfold on pages. If a cell only shows
// help, it opens there. Next to other results it is one line, which opens it in place, or
// in a window where there is no room for that.
(function () {
  const icon = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M1 2.8c.9-.4 2-.6 3.2-.6 1.4 0 2.7.3 3.8 1v10.6c-1.1-.7-2.4-1-3.8-1-1.2 0-2.3.2-3.2.6zM15 2.8c-.9-.4-2-.6-3.2-.6-1 0-1.9.2-2.7.5v10.5c.8-.3 1.7-.4 2.7-.4 1.2 0 2.3.2 3.2.6z"/></svg>';

  // What readers look for first
  const first = ['Description', 'Usage'];
  // How many arguments a page shows without unfolding them, also on a phone
  const fewArguments = 6;
  const fewOnPhones = 1;
  const phone = '(max-width: 480px)';
  // How high tabs are, if there is room, on slides that scroll and at least
  const highest = 330;
  const lowest = 120;

  let count = 0;

  function element(tag, className, ...contents) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...contents);
    return node;
  }

  // Function to take out of a part of a page what could run or change the document
  function clean(part) {
    part.querySelectorAll('script, style, link, iframe, object, embed').forEach((node) => node.remove());
    for (const node of part.querySelectorAll('*')) {
      const href = node.localName === 'a' && /^https?:/.test(node.getAttribute('href')) ? node.getAttribute('href') : null;
      for (const { name } of [...node.attributes]) {
        if (!['colspan', 'rowspan'].includes(name)) node.removeAttribute(name);
      }
      if (href) Object.assign(node, { href, target: '_blank', rel: 'noopener' });
      // Links to other help pages lead nowhere from here.
      else if (node.localName === 'a') node.replaceWith(...node.childNodes);
    }
    return part;
  }

  // Function to make a list out of the table of arguments, which narrow cells can stack
  function argumentList(table) {
    return element('dl', '', ...[...table.rows].map(({ cells: [name, text] }) => element('div', '',
      element('dt', '', ...name.childNodes), element('dd', '', ...(text?.childNodes ?? [])))));
  }

  // Function to read the title and the sections of a page in HTML
  function parse(html) {
    const page = new DOMParser().parseFromString(html, 'text/html');
    const main = clean(page.querySelector('main') ?? page.querySelector('.container') ?? page.body);
    const sections = [];
    for (const node of [...main.childNodes]) {
      if (node.nodeName === 'H3') sections.push({ name: node.textContent.trim(), nodes: [] });
      else sections.at(-1)?.nodes.push(document.importNode(node, true));
    }
    for (const section of sections) {
      const table = section.name === 'Arguments' && section.nodes.find((node) => node.nodeName === 'TABLE');
      if (table) section.nodes = section.nodes.map((node) => (node === table ? argumentList(table) : node));
    }
    return { title: main.querySelector('h2')?.textContent.trim() ?? '', sections };
  }

  // Function to read the page that R showed as `text`. There is none for files, and
  // for pages that R can't find again: those stay text.
  globalThis.qwebrReadHelp = async function (text) {
    const [, topic, source] = text.match(/^(\S+)\s+package:(\S+)\s+R Documentation/) ?? [];
    if (!topic) return null;
    try {
      const { title, sections } = parse(await mainWebR.evalRString(qwebrCallR('help_page', topic, source)));
      return title && sections.length ? { title, topic, source, sections } : null;
    } catch {
      return null;
    }
  };

  const withTitle = ({ name, nodes }) => [element('h5', '', name), ...nodes];

  // Function to lay out sections one below the other, with most of them folded
  function foldable(sections) {
    const few = globalThis.matchMedia?.(phone).matches ? fewOnPhones : fewArguments;
    const isShown = ({ name, nodes }) => first.includes(name)
      || (name === 'Arguments' && nodes.reduce((sum, node) => sum + (node.nodeName === 'DL' ? node.children.length : 0), 0) <= few);
    return sections.flatMap((section) => (isShown(section)
      ? withTitle(section)
      : [element('details', '', element('summary', '', section.name), ...section.nodes)]));
  }

  // Function to lay out sections as tabs
  function tabbed(sections, id) {
    const isFirst = ({ name }) => first.includes(name);
    const parts = [{ name: 'Overview', nodes: sections.filter(isFirst).flatMap(withTitle) }, ...sections.filter((section) => !isFirst(section))]
      .filter(({ nodes }) => nodes.length);
    const list = element('div', 'qwebr-doc-tabs');
    list.setAttribute('role', 'tablist');
    const panel = element('div', 'qwebr-doc-panel');
    panel.id = `${id}-panel`;
    panel.tabIndex = 0;
    panel.setAttribute('role', 'tabpanel');

    let current = 0;
    const pick = (index) => {
      current = index;
      [...list.children].forEach((tab, i) => {
        tab.setAttribute('aria-selected', String(i === index));
        tab.tabIndex = i === index ? 0 : -1;
      });
      panel.setAttribute('aria-labelledby', list.children[index].id);
      panel.replaceChildren(...parts[index].nodes);
      panel.scrollTop = 0;
    };
    parts.forEach(({ name }, i) => {
      const tab = element('button', '', name);
      tab.type = 'button';
      tab.id = `${id}-tab-${i + 1}`;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', panel.id);
      tab.addEventListener('click', () => pick(i));
      list.append(tab);
    });
    list.addEventListener('keydown', (event) => {
      const next = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: parts.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      pick((next + parts.length) % parts.length);
      list.children[current].focus();
    });
    pick(0);

    // All tabs are as high as the longest, so that nothing moves from one to the next.
    levels.set(panel, (room) => {
      const [shown, top] = [current, panel.scrollTop];
      panel.style.height = '';
      const heights = parts.map((_, i) => { pick(i); return panel.scrollHeight; });
      pick(shown);
      panel.scrollTop = top;
      panel.style.height = `${Math.min(Math.max(...heights) + 2, room)}px`;
    });
    return [list, panel];
  }
  const levels = new WeakMap();

  // Function to give the open help in a cell its height, out of the room that
  // `measure` finds for it while it takes none itself
  globalThis.qwebrFitHelp = function (cell, measure = () => highest) {
    const panel = cell.querySelector('.qwebr-doc:not([hidden]) > .qwebr-doc-panel');
    if (!panel) return;
    panel.style.height = '0px';
    levels.get(panel)(Math.max(lowest, measure()));
  };

  // Function to open help in a window. It goes back to its place afterwards.
  function openWindow({ title, topic, source }, body, opener) {
    const dialog = new QwebrDialog('qwebr-help-window', '');
    dialog.heading.append(title, ' ', element('code', '', topic), ' ', element('small', '', source));
    dialog.element.classList.add('qwebr-doc-window');

    // The help is long, so the button to close it is at the top, and leaves the focus to the tabs.
    dialog.closer.className = 'qwebr-doc-close';
    dialog.closer.textContent = '×';
    dialog.closer.setAttribute('aria-label', 'Close');
    dialog.closer.autofocus = false;
    dialog.header.append(dialog.closer);
    dialog.actions.replaceWith(body);

    dialog.element.addEventListener('click', (event) => {
      const { left, right, top, bottom } = dialog.element.getBoundingClientRect();
      const isInside = event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom;
      if (event.target === dialog.element && !isInside) dialog.close();
    });
    dialog.onClose = () => opener.focus();
    // As large as the slides are, which this isn't one of
    const scale = globalThis.Reveal?.getScale?.() ?? 1;
    dialog.element.style.fontSize = `${Math.max(16, Math.min(28, 20 * scale))}px`;
    dialog.open();
    body.querySelector('[role=tab]')?.focus();
  }

  // Function to lay out a help page: `open` from the start, or only its title. It goes
  // on a `slide` or on a page, or into a `window` that its title opens.
  globalThis.qwebrHelpPage = function (help, { open = false, slide = false, window = false } = {}) {
    count += 1;
    const id = `qwebr-doc-${count}`;
    const body = element('div', 'qwebr-doc', ...(slide ? tabbed(help.sections, id) : foldable(help.sections)));
    body.id = id;
    // Keys are for the help, not for the slides or the page. A window sees to that itself.
    if (!window) body.addEventListener('keydown', (event) => event.stopPropagation());

    const say = element('span', 'qwebr-doc-toggle', 'Show help');
    const row = element('button', 'qwebr-doc-row');
    row.type = 'button';
    row.innerHTML = icon;
    row.append(element('strong', '', help.title), ' ', element('code', '', help.topic), ' ', element('span', 'qwebr-doc-source', help.source), ' ', say);
    // Slides would move on at the space bar.
    row.addEventListener('keydown', (event) => {
      if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
    });

    const item = element('div', 'qwebr-doc-item', row);
    if (window) {
      row.setAttribute('aria-haspopup', 'dialog');
      row.addEventListener('click', () => openWindow(help, body, row));
      return item;
    }
    const show = (isOpen) => {
      body.hidden = !isOpen;
      row.setAttribute('aria-expanded', String(isOpen));
      say.innerHTML = isOpen ? '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>' : 'Show help';
      row.title = isOpen ? 'Close the help' : '';
    };
    row.setAttribute('aria-controls', id);
    row.addEventListener('click', () => {
      show(body.hidden);
      globalThis.qwebrFitCell?.(item.closest('.qwebr-interactive-area, .qwebr-noninteractive-area'));
    });
    item.append(body);
    show(open);
    return item;
  };
})();
