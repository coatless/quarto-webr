// Exercises: the hints and the solution that belong to a cell. The filter leaves
// them in the page as closed <details>, which open without scripts too. Here they
// move into the cell, behind buttons in its toolbar.
(function () {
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
    const text = element('span');
    button.append(icon, text);
    button.addEventListener('click', onClick);
    return {
      button,
      say(label, open) {
        text.textContent = label;
        button.setAttribute('aria-expanded', String(open));
      },
    };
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
    const text = element('span', '', title);
    heading.append(text);
    part.append(heading, ...bodies);
    return { part, heading, text };
  }

  /** A button that opens and closes `part`. */
  function helpToggle(kind, name, part, help) {
    const toggle = helpButton(kind, help, () => {
      part.hidden = !part.hidden;
      say();
    });
    const say = () => toggle.say(part.hidden ? name : `Hide ${name.toLowerCase()}`, !part.hidden);
    say();
    return toggle.button;
  }

  /** Hints show one at a time, so that readers can stop at the first that helps. */
  function addHints(sources, help) {
    const hints = sources.map(helpBody);
    const { part, heading, text } = helpPart('Hint', hints);
    help.append(part);
    if (hints.length > 1) {
      let current = 0;
      const steps = [
        ['Previous', -1],
        ['Next', 1],
      ].map(([label, by]) => {
        const button = element('button', 'qwebr-button qwebr-button-step', label);
        button.type = 'button';
        button.setAttribute('aria-label', `${label} hint`);
        const possible = () => Boolean(hints[current + by]);
        button.addEventListener('click', () => {
          if (possible()) current += by;
          show();
        });
        return { button, possible };
      });
      const show = () => {
        text.textContent = `Hint ${current + 1} of ${hints.length}`;
        part.setAttribute('aria-label', text.textContent);
        hints.forEach((hint, index) => {
          hint.hidden = index !== current;
        });
        // Not `disabled`: a button that has the focus would lose it.
        for (const { button, possible } of steps) button.setAttribute('aria-disabled', String(!possible()));
      };
      show();
      heading.append(...steps.map(({ button }) => button));
    }
    return helpToggle('hint', 'Hint', part, help);
  }

  function addSolution(sources, help) {
    const { part } = helpPart('Solution', sources.map(helpBody));
    help.append(part);
    return helpToggle('solution', 'Solution', part, help);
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
    cell.querySelector('.qwebr-editor').after(help);
  };
})();
