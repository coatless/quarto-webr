// Sliders ----

// Readers change a number in the code of a cell by dragging. The code is all there is
// to a slider. It looks for its number there, and writes it back there, so readers can
// go on editing everything.

// Text, quoted names and comments, which can say `breaks = 20` without setting anything
const qwebrAsides = /[rR]("|')(-*)(?:\([\s\S]*?\)|\[[\s\S]*?\]|\{[\s\S]*?\})\2\1|"(?:\\[\s\S]|[^"\\])*"?|'(?:\\[\s\S]|[^'\\])*'?|`[^`]*`?|#.*/g;
const qwebrNumberPattern = '-?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?';

// Function to find the first number that the code gives to `name`, and where it is.
// Returns null if there is none.
globalThis.qwebrFindNumber = function(code, name) {
  const text = code.replace(qwebrAsides, (aside) => ' '.repeat(aside.length));
  const match = new RegExp(`(?:^|[^\\w.$@])${name.replaceAll('.', '\\.')}\\s*(?:=|<<?-)\\s*(${qwebrNumberPattern})(?=L?(?![\\w.]))`).exec(text);
  if (!match) return null;
  const end = match.index + match[0].length;
  return { start: end - match[1].length, end, value: Number(match[1]) };
}

// Function to say how far a slider goes at a time: a round number, about a hundredth
// of the way
globalThis.qwebrStepFor = function({ min, max, step }) {
  if (step) return step;
  if (Number.isInteger(min) && Number.isInteger(max)) return 1;
  const least = (max - min) / 100;
  const power = Math.floor(Math.log10(least));
  const digit = [1, 2, 5, 10].find((each) => each >= Number((least / 10 ** power).toPrecision(6)));
  return Number(`${digit}e${power}`);
}

// What updates the sliders of each cell, by its id
const qwebrSliderRows = new Map();

// Function to let sliders follow the code of their cell
globalThis.qwebrShowSliders = function({ id }, code) {
  qwebrSliderRows.get(id)?.forEach((show) => show(code));
}

// Function to put `text` in the place of a part of a cell's code, without going there.
// This also works for code that readers can't edit.
function qwebrReplacePart(cellData, { start, end }, text) {
  const editor = globalThis.qwebrEditorInstances?.[cellData.id];
  if (editor) {
    const model = editor.getModel();
    const [from, to] = [model.getPositionAt(start), model.getPositionAt(end)];
    const range = { startLineNumber: from.lineNumber, startColumn: from.column, endLineNumber: to.lineNumber, endColumn: to.column };
    model.pushEditOperations([], [{ range, text }], () => null);
    return;
  }
  const code = qwebrCodeOf(cellData);
  cellData.draft = code.slice(0, start) + text + code.slice(end);
  const placeholder = document.querySelector(`#qwebr-editor-${cellData.id} .qwebr-editor-placeholder`);
  if (placeholder) placeholder.textContent = cellData.draft;
  qwebrFollowEdits(cellData);
}

// Function to create the sliders of a cell, in the order of its options
globalThis.qwebrCreateSliders = function(cellData) {
  const root = document.createElement('div');
  root.className = 'qwebr-sliders';
  // Dragging one on a phone would turn the slide.
  root.dataset.preventSwipe = '';

  // Undo takes back all of a drag at once.
  const markStep = () => globalThis.qwebrEditorInstances?.[cellData.id]?.getModel().pushStackElement();

  // Only the last move waits while a run goes on.
  let running = false;
  let moved = false;
  const latestCode = () => {
    moved = false;
    return qwebrCodeOf(cellData);
  };
  const run = async () => {
    moved = true;
    if (running) return;
    running = true;
    try {
      let stopped = false;
      while (moved && !stopped) {
        ({ stopped } = await qwebrExecuteCode(latestCode, cellData.id, cellData.options, { slider: true }));
      }
    } finally {
      running = false;
    }
  };

  const rows = cellData.sliders.map((slider, index) => {
    const { name, min, max } = slider;
    const step = qwebrStepFor(slider);
    const places = Math.max(...[min, step].map((number) => (String(number).split('.')[1] ?? '').length));
    const row = document.createElement('div');
    row.className = 'qwebr-slider';
    const input = Object.assign(document.createElement('input'), {
      type: 'range', id: `qwebr-slider-${cellData.id}-${index + 1}`, min, max, step
    });
    const label = Object.assign(document.createElement('label'), { htmlFor: input.id, textContent: name });
    // Screen readers get the value from the slider itself.
    const value = document.createElement('output');
    value.setAttribute('aria-hidden', 'true');
    // Room for any of its numbers, so the slider doesn't move under the pointer
    value.style.minWidth = `${Math.max(...[min, max].map((number) => number.toFixed(places).length))}ch`;
    const note = Object.assign(document.createElement('p'), { className: 'qwebr-slider-note', hidden: true });
    const code = document.createElement('code');
    code.textContent = `${name} =`;
    note.append('The slider needs ', code, ' and a number in the code.');

    let moving = false;
    input.addEventListener('input', () => {
      const place = qwebrFindNumber(qwebrCodeOf(cellData), name);
      if (!place) return;
      if (!moving) markStep();
      moving = true;
      qwebrReplacePart(cellData, place, Number(input.value).toFixed(places));
      run();
    });
    input.addEventListener('change', () => {
      moving = false;
      markStep();
    });
    row.append(label, input, value);
    root.append(row, note);

    return (current) => {
      const place = qwebrFindNumber(current, name);
      input.disabled = !place;
      note.hidden = Boolean(place);
      value.textContent = place ? current.slice(place.start, place.end) : '';
      if (place) input.value = place.value;
    };
  });

  qwebrSliderRows.set(cellData.id, rows);
  qwebrShowSliders(cellData, qwebrCodeOf(cellData));
  return root;
}
