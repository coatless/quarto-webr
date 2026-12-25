// Exercises: the hints and the solution that belong to a cell. The filter leaves
// them in the page as closed <details>, which open without scripts too. Here they
// move into the cell, behind buttons in its toolbar. What checks an answer, the
// solution or the author's own code, comes with the cell's data.
(function () {
  const TITLES = { hint: 'Hint', solution: 'Solution' };
  const ICONS = { hint: 'fa-regular fa-lightbulb', solution: 'fa-solid fa-key' };

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /** A button that opens and closes part of the help. */
  function helpButton(kind, help, onClick) {
    const button = element('button', `qwebr-button qwebr-button-help qwebr-button-${kind}`);
    button.type = 'button';
    button.setAttribute('aria-controls', help.id);
    const icon = element('i', ICONS[kind]);
    icon.setAttribute('aria-hidden', 'true');
    button.append(icon, element('span', '', TITLES[kind]));
    button.addEventListener('click', onClick);
    return button;
  }

  /** One hint or solution, as it was in the page. */
  function helpBody(source) {
    const body = element('div', 'qwebr-help-body');
    source.querySelector('summary')?.remove();
    body.append(...source.childNodes);
    return body;
  }

  /** A titled box of help. Not a <section>, which revealjs takes for a slide. */
  function helpPart(title, bodies) {
    const part = element('div', 'qwebr-help-part');
    part.setAttribute('role', 'group');
    part.setAttribute('aria-label', title);
    part.hidden = true;
    const heading = element('div', 'qwebr-help-title');
    heading.append(element('span', '', title));
    part.append(heading, ...bodies);
    return { part, heading };
  }

  /** A small button with a drawing, for the title of a part */
  function iconButton(kind, label, path, onClick) {
    const button = element('button', `qwebr-button qwebr-button-${kind}`);
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.innerHTML = `<svg class="qwebr-drawing" viewBox="0 0 16 16" aria-hidden="true"><path d="${path}"/></svg>`;
    button.addEventListener('click', onClick);
    return button;
  }

  /** A button that opens and closes `part`, which also has one to close it. */
  function helpToggle(kind, { part, heading }, help) {
    const show = (open) => {
      part.hidden = !open;
      button.setAttribute('aria-expanded', String(open));
    };
    const button = helpButton(kind, help, () => show(part.hidden));
    heading.append(iconButton('close', `Close the ${kind}`, 'M4 4l8 8M12 4l-8 8', () => {
      show(false);
      button.focus();
    }));
    show(false);
    return button;
  }

  /** Hints show one at a time, so that readers can stop at the first that helps. */
  function addHints(sources, help) {
    const hints = sources.map(helpBody);
    const made = helpPart('Hint', hints);
    const { part, heading } = made;
    help.append(part);
    if (hints.length > 1) {
      let current = 0;
      const steps = [
        ['Previous', -1, 'M10 3L5 8l5 5'],
        ['Next', 1, 'M6 3l5 5-5 5'],
      ].map(([label, by, path]) => {
        const possible = () => Boolean(hints[current + by]);
        const button = iconButton('step', `${label} hint`, path, () => {
          if (possible()) current += by;
          show();
        });
        return { button, possible };
      });
      const place = element('span', 'qwebr-help-place');
      const show = () => {
        place.textContent = `${current + 1} of ${hints.length}`;
        part.setAttribute('aria-label', `Hint ${place.textContent}`);
        hints.forEach((hint, index) => {
          hint.hidden = index !== current;
        });
        // Not `disabled`: a button that has the focus would lose it.
        for (const { button, possible } of steps) button.setAttribute('aria-disabled', String(!possible()));
      };
      show();
      heading.append(steps[0].button, ' ', place, steps[1].button);
    }
    return helpToggle('hint', made, help);
  }

  function addSolution(sources, help) {
    const made = helpPart('Solution', sources.map(helpBody));
    help.append(made.part);
    return helpToggle('solution', made, help);
  }

  // What the buttons in the menu are called, if they don't say so themselves
  const NAMES = { envir: 'Variables', reset: 'Reset code', copy: 'Copy code' };

  /**
   * Narrow cells have no room for all buttons of an exercise. There, those on the
   * right go into a menu, which presses the real ones.
   */
  function addMenu(cell, buttons) {
    // Without it, the buttons wrap.
    if (!HTMLElement.prototype.togglePopover) return;
    const menu = element('div', 'qwebr-menu');
    menu.popover = 'auto';
    menu.setAttribute('role', 'menu');
    const more = iconButton('more', 'More', 'M3 8h.01M8 8h.01M13 8h.01', () => {});
    more.setAttribute('aria-haspopup', 'menu');
    more.popoverTargetElement = menu;
    // Outside of the buttons, as those are what the menu lists
    cell.append(menu);
    buttons.append(more);

    const itemFor = (button) => {
      const kind = [...button.classList].map((name) => name.replace('qwebr-button-', '')).find((name) => name in NAMES);
      const item = element('button', 'qwebr-button');
      item.type = 'button';
      item.setAttribute('role', 'menuitem');
      const name = element('span', '', NAMES[kind] ?? (button.textContent.trim() || button.title));
      item.append(button.querySelector('i, svg').cloneNode(true), name);
      if (button.getAttribute('aria-expanded') === 'true') item.setAttribute('aria-expanded', 'true');
      item.addEventListener('click', () => {
        if (kind !== 'copy') menu.hidePopover();
        button.click();
        if (kind !== 'copy') return;
        name.textContent = 'Copied';
        setTimeout(() => menu.hidePopover(), 900);
      });
      return item;
    };
    menu.addEventListener('beforetoggle', ({ newState }) => {
      if (newState !== 'open') return;
      const hidden = [...buttons.children].filter((button) => button !== more && !button.hidden && !button.offsetWidth);
      const isHelp = (button) => button.matches('.qwebr-button-help');
      menu.replaceChildren(...[...hidden.filter(isHelp), ...hidden.filter((button) => !isHelp(button))].map(itemFor));
    });
    let place;
    menu.addEventListener('toggle', ({ newState }) => {
      more.setAttribute('aria-expanded', String(newState === 'open'));
      if (newState !== 'open') return;
      // Below the button, or above it at the bottom of the screen
      const { top, bottom, right } = more.getBoundingClientRect();
      place = top;
      const { offsetWidth, offsetHeight } = menu;
      const below = bottom + 4 + offsetHeight <= innerHeight;
      menu.style.top = `${below ? bottom + 4 : Math.max(4, top - 4 - offsetHeight)}px`;
      menu.style.left = `${Math.max(4, right - offsetWidth)}px`;
      menu.querySelector('button')?.focus({ preventScroll: true });
    });
    menu.addEventListener('keydown', (event) => {
      event.stopPropagation();
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const items = [...menu.children];
      items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
    });
    // It would stay where it is while its button moves away.
    addEventListener('scroll', () => {
      if (more.getAttribute('aria-expanded') === 'true' && more.getBoundingClientRect().top !== place) menu.hidePopover();
    }, { capture: true, passive: true });
  }

  /** Give the exercise in `cell` the hints and the solution that name it. */
  globalThis.qwebrAddHelp = function (cell, id, label) {
    const sources = [...document.querySelectorAll('.qwebr-help-source')].filter((source) => source.dataset.exercise === label);
    if (!sources.length) return;
    const of = (kind) => sources.filter((source) => source.dataset.kind === kind);
    const hints = of('hint').sort((a, b) => Number(a.dataset.number) - Number(b.dataset.number));
    const solutions = of('solution');

    const help = element('div', 'qwebr-help');
    help.id = `qwebr-help-${id}`;
    help.setAttribute('aria-live', 'polite');
    const buttons = [];
    if (hints.length) buttons.push(addHints(hints, help));
    if (solutions.length) buttons.push(addSolution(solutions, help));
    for (const source of sources) source.remove();

    cell.querySelector('.qwebr-button-reset').before(...buttons);
    addMenu(cell, buttons[0].parentElement);
    cell.querySelector('.qwebr-editor').after(help);
  };

  const VERDICTS = {
    correct: { title: 'Correct!', icon: 'fa-solid fa-circle-check' },
    wrong: { title: 'Not yet.', icon: 'fa-solid fa-circle-xmark' },
    unknown: { title: '', icon: 'fa-solid fa-circle-info' },
  };

  // The exercises that can be checked, by the id of their cell
  const checked = new Map();

  /** Plain text in which `backticks` mark code. */
  function withCode(text) {
    return text.split('`').map((piece, index) => (index % 2 ? element('code', '', piece) : piece));
  }

  /** Let readers find out whether their answer is correct. */
  globalThis.qwebrAddCheck = function (cell, cellData) {
    const { id, options, solution, checks, message: praise, mistakes = [] } = cellData;
    if (solution === undefined && checks === undefined) return;
    const button = element('button', 'qwebr-button qwebr-button-check');
    button.type = 'button';
    button.id = `qwebr-button-check-${id}`;
    button.title = 'Run the code and check the answer';
    const icon = element('i', 'fa-regular fa-circle-check');
    icon.setAttribute('aria-hidden', 'true');
    button.append(icon, element('span', '', 'Check'));
    button.addEventListener('click', () => {
      qwebrExecuteCode(qwebrCodeOf(cellData), id, options, { check: true });
    });
    cell.querySelector('.qwebr-button-run').after(button);

    // In the page from the start, as screen readers only follow what they know.
    const verdict = element('div', 'qwebr-verdict');
    verdict.setAttribute('role', 'status');
    verdict.hidden = true;
    cell.querySelector('.qwebr-editor').after(verdict);
    const canCompare = checks === undefined && cell.querySelector('.qwebr-button-solution') !== null;
    checked.set(id, { label: options.label, verdict, solution, checks, praise, mistakes, canCompare });
  };

  /** Ask R about the answer that has just run. Null if it stopped with an error. */
  globalThis.qwebrJudge = async function (id) {
    const { solution, checks, mistakes } = checked.get(id);
    const call = qwebrCallR('judge', solution, checks, mistakes.map(({ code }) => code));
    const answer = await mainWebRCodeShelter.evalR(call);
    const [correct, message, detail, mistake] = await answer.toArray();
    if (correct === undefined) return null;
    return { correct: { yes: true, no: false }[correct] ?? null, message, detail, mistake: mistake ? Number(mistake) - 1 : null };
  };

  /** Say under the code how the answer compares, or clear that away. With `hold` its place stays. */
  globalThis.qwebrShowVerdict = function (id, result, { hold = false } = {}) {
    if (!checked.has(id)) return;
    const { label, verdict, praise, mistakes, canCompare } = checked.get(id);
    const held = !result && hold && !verdict.hidden;
    verdict.toggleAttribute('data-held', held);
    if (held) return;
    verdict.hidden = !result;
    verdict.replaceChildren();
    if (!result) return;
    const { correct, message, detail, mistake } = result;
    const kind = { true: 'correct', false: 'wrong' }[correct] ?? 'unknown';
    // What the author has written for this case, in HTML
    const words = kind === 'correct' && !message ? praise : mistakes[mistake]?.message;
    const { title, icon: iconClass } = VERDICTS[kind];
    verdict.dataset.verdict = kind;
    const mark = element('i', iconClass);
    mark.setAttribute('aria-hidden', 'true');
    // A paragraph, as Quarto only styles code well inside one.
    const text = element('p');
    if (title) text.append(element('strong', '', title), message || words ? ' ' : '');
    if (words) text.insertAdjacentHTML('beforeend', words);
    else text.append(...withCode(message));
    if (kind === 'unknown' && canCompare) text.append(' Compare it with the solution.');
    verdict.append(mark, text);
    if (detail) console.warn(`quarto-webr: code that checks ${label} stopped with an error.\n${detail}`);
  };
})();
