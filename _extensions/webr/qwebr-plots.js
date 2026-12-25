// Three or more plots in a row would fill several screens. So one of them shows, with
// small copies below it to choose from.
const qwebrPlotsAtOnce = 2;

// Function to make a small copy of a plot, which doesn't change when the plot is resized
function qwebrSmallPlot(canvas) {
  const copy = document.createElement('canvas');
  // Sharp on every screen at the width that they have in the style sheet
  copy.width = 240;
  copy.height = Math.round(copy.width * canvas.height / canvas.width);
  const context = copy.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.drawImage(canvas, 0, 0, copy.width, copy.height);
  return copy;
}

// Function to show one plot of a figure at a time, if it has many
globalThis.qwebrGroupPlots = function (figure) {
  const cell = figure.closest('.qwebr-interactive-area');
  const plots = [...figure.children];
  // Without an editor, output should look like the rest of the page.
  if (!cell || plots.length <= qwebrPlotsAtOnce) return;

  const strip = document.createElement('div');
  strip.className = 'qwebr-plot-strip';
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', 'Plots');
  const choose = (chosen) => plots.forEach((plot, i) => {
    plot.classList.toggle('qwebr-plot-other', i !== chosen);
    strip.children[i].setAttribute('aria-pressed', i === chosen);
  });
  strip.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
    // On slides, these keys would go to another one.
    event.stopPropagation();
    event.preventDefault();
    const next = strip.children[[...strip.children].indexOf(event.target) + step];
    next?.focus();
    next?.click();
  });
  plots.forEach((plot, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = `Show plot ${i + 1} of ${plots.length}`;
    button.setAttribute('aria-label', button.title);
    button.append(qwebrSmallPlot(plot.querySelector('canvas')));
    button.addEventListener('click', () => {
      choose(i);
      // It may need more or less room on a slide.
      globalThis.qwebrFitCell?.(cell);
    });
    strip.append(button);
  });
  figure.append(strip);
  choose(0);
};
