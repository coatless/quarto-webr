// Slides don't scroll. So plots take the room that is left on theirs: below the code, or
// next to it if that makes them larger. What still doesn't fit scrolls inside the cell.
(function () {
  // How much of a slide stays free below everything, and how far plots are apart
  const margin = 18;
  const gap = 12;
  // Smaller plots are hard to read, and shorter text or cells hard to scroll.
  const smallestPlot = 240;
  const smallestText = 80;
  const smallestCell = 160;
  // How much of a cell the code takes at least and at most with plots next to it
  const narrowest = 0.36;
  const widest = 0.58;

  // Function to find the largest plots, compared to how large they are, that fit into a
  // room. Those that follow each other without text in between are a figure, and share
  // its rows.
  function scaleFor(room, { width, height, figures }) {
    let best = 0;
    for (let columns = 1; columns <= Math.max(...figures); columns++) {
      const rows = figures.reduce((sum, plots) => sum + Math.ceil(plots / columns), 0);
      best = Math.max(best, Math.min(
        (room.width - gap * (columns - 1)) / (columns * width),
        (room.height - gap * (rows - figures.length)) / (rows * height)
      ));
    }
    return best;
  }

  // Function to choose where plots go, out of the room `below` the code and the one
  // `beside` it, if there is any. All of them are as large, and `figures` has the number
  // of plots in each figure.
  globalThis.qwebrArrangePlots = function ({ below, beside, ...plots }) {
    const stacked = Math.min(1, scaleFor(below, plots));
    const next = beside ? Math.min(1, scaleFor(beside, plots)) : 0;
    const isBeside = next > stacked * 1.1;
    const { width } = isBeside ? beside : below;
    const smallest = Math.min(smallestPlot, width) / plots.width;
    return { beside: isBeside, scale: Math.min(1, Math.max(smallest, isBeside ? next : stacked)) };
  };

  // Function to find where something starts, counted from the top of its slide. Slides that
  // are on their way in are moved and turned, which this doesn't notice.
  function startOf(node, slide) {
    let start = 0;
    for (let at = node; at && at !== slide; at = at.offsetParent) start += at.offsetTop;
    return start;
  }

  const endOf = (node, slide) => startOf(node, slide) + node.offsetHeight;

  // Function to find where a cell ends, with everything that comes after it on the slide
  function endWithRest(cell, slide) {
    let end = endOf(cell, slide);
    for (let at = cell; at !== slide; at = at.parentElement) {
      for (let next = at.nextElementSibling; next; next = next.nextElementSibling) {
        if (!next.offsetHeight || ['absolute', 'fixed'].includes(getComputedStyle(next).position)) continue;
        // Columns are next to each other, not below.
        if (startOf(next, slide) >= endOf(at, slide) - 1) end = Math.max(end, endOf(next, slide));
      }
    }
    return end;
  }

  // Function to find how high the things on a slide can be. Phones show a deck as one
  // long page, with room below each slide. Notes at the bottom of a slide keep theirs.
  function heightOf(slide) {
    let height = Reveal.getComputedSlideSize().height;
    const page = slide.closest('.scroll-page-sticky');
    if (page) {
      const { top, width } = slide.getBoundingClientRect();
      height = (page.getBoundingClientRect().bottom - top) / (width / slide.offsetWidth);
    }
    for (const note of slide.querySelectorAll(':scope > aside:not(.notes)')) {
      if (note.offsetHeight && getComputedStyle(note).position === 'absolute') height = Math.min(height, note.offsetTop);
    }
    return height - margin;
  }

  // Function to find how wide the code of a cell and the text below it are
  function textWidth(cell, editor) {
    const font = editor?.getOption(monaco.editor.EditorOption.fontInfo);
    const texts = [...cell.querySelectorAll('.qwebr-console-area .qwebr-output-code-area pre')].map((pre) => pre.textContent);
    const lines = [editor?.getValue() ?? cell.querySelector('.qwebr-editor')?.textContent ?? '', ...texts].flatMap((text) => text.split('\n'));
    const longest = Math.max(...lines.map((line) => line.length)) * (font?.typicalHalfwidthCharacterWidth ?? gap);
    // With room for the line numbers, and a scroll bar on the other side
    return longest + (editor?.getLayoutInfo().contentLeft ?? 40) + 28;
  }

  // How large the author wants each plot to be
  const wanted = new WeakMap();

  // Function to give plots a size in pixels, or without one that which the author wants
  function resize(plots, size) {
    for (const plot of plots) {
      const canvas = plot.querySelector('canvas');
      if (!wanted.has(plot)) wanted.set(plot, [plot.style.width, canvas.style.height]);
      const [width, height] = wanted.get(plot);
      plot.style.width = size ? `${Math.floor(size.width)}px` : width;
      canvas.style.height = size && height ? `${Math.floor(size.height)}px` : height;
    }
  }

  // Function to say how a cell is laid out: with classes from the style sheet, or as on a page
  function shapeCell(cell, ...names) {
    cell.classList.remove('qwebr-beside', 'qwebr-text-scrolls', 'qwebr-cell-scrolls');
    cell.classList.add(...names);
    // Otherwise the editor only notices later, and may then need more lines.
    globalThis.qwebrEditorInstances?.[cell.id.split('-').at(-1)]?.layout();
  }

  // Cells to look at again once their slide shows
  const waiting = new Set();

  // Function to fit a cell on its slide. Pages scroll, so there is nothing to do there,
  // as on slides that the author lets scroll.
  globalThis.qwebrFitCell = function (cell) {
    const slide = cell?.closest('.reveal .slides section');
    if (!slide) return;
    waiting.delete(cell);
    // One that fills the window has the room it needs.
    if (cell.matches('.qwebr-expanded')) {
      shapeCell(cell);
      resize([...cell.querySelectorAll('.qwebr-canvas-image-plot')]);
      return;
    }
    if (!globalThis.Reveal?.isReady?.() || !cell.offsetHeight) {
      waiting.add(cell);
      return;
    }
    if (['auto', 'scroll'].includes(getComputedStyle(slide).overflowY)) {
      qwebrFitHelp(cell);
      return;
    }

    fit(cell, slide, heightOf(slide));
    // The slide is centered around what was on it before.
    if (slide.matches('.center') || Reveal.getConfig().center) Reveal.layout();
  };

  // Function to fit a cell into the height that there is on its slide
  function fit(cell, slide, height) {
    const plots = [...cell.querySelectorAll('.qwebr-canvas-image-plot:not(.qwebr-plot-other)')];
    const editor = globalThis.qwebrEditorInstances?.[cell.id.split('-').at(-1)];
    const code = cell.querySelector('.qwebr-console-area');
    const text = cell.querySelector('.qwebr-output-code-area');
    const graphs = cell.querySelector('.qwebr-output-graph-area');
    const missing = () => endWithRest(cell, slide) - height;
    const shape = (...names) => shapeCell(cell, ...names);

    shape();
    resize(plots);
    qwebrFitHelp(cell, () => -missing());
    if (missing() <= 0) return;

    let beside = false;
    if (plots.length) {
      const figures = [...cell.querySelectorAll('.qwebr-canvas-image')];
      const { width, paddingLeft, paddingRight, boxSizing } = getComputedStyle(figures[0]);
      const size = { width: Math.max(...plots.map((plot) => plot.offsetWidth)), height: Math.max(...plots.map((plot) => plot.offsetHeight)) };

      // See how much room everything else takes. A caption is a gap away from its plots.
      plots.forEach((plot) => { plot.hidden = true; });
      const captions = gap * cell.querySelectorAll('.qwebr-canvas-image figcaption').length;
      const below = { width: parseFloat(width) - (boxSizing === 'border-box' ? parseFloat(paddingLeft) + parseFloat(paddingRight) : 0), height: -missing() - captions };
      const codeWidth = code && Math.min(cell.clientWidth * widest, Math.max(cell.clientWidth * narrowest, textWidth(cell, editor)));
      let next = null;
      if (code) {
        const after = endWithRest(cell, slide) - endOf(graphs, slide);
        const room = height - after - startOf(code, slide);
        // Text between the plots scrolls along with them, so it gets half of that at most.
        next = { width: cell.clientWidth - codeWidth - 2 * gap - 2, height: room - captions - Math.min(graphs.offsetHeight, room / 2) };
      }
      plots.forEach((plot) => { plot.hidden = false; });

      const inFigures = figures.map((figure) => figure.querySelectorAll('.qwebr-canvas-image-plot:not(.qwebr-plot-other)').length);
      const arranged = qwebrArrangePlots({ ...size, figures: inFigures, below, beside: next });
      ({ beside } = arranged);
      cell.style.setProperty('--qwebr-code-width', `${Math.floor(codeWidth)}px`);
      if (beside) shape('qwebr-beside');
      if (arranged.scale < 1) resize(plots, { width: size.width * arranged.scale, height: size.height * arranged.scale });
    }

    const over = missing();
    if (over <= 0) return;
    // The code stays in view while the output scrolls, if there is room for both.
    const fixed = startOf(text, slide) - (code ? startOf(code, slide) : 0);
    const room = (beside ? code.offsetHeight : text.offsetHeight) - over;
    const enough = Math.min(smallestText, text.offsetHeight) + (beside ? fixed : 0);
    const scrolls = (beside || !plots.length) && room >= enough;
    cell.style.setProperty('--qwebr-room', `${Math.floor(scrolls ? room : Math.max(smallestCell, cell.offsetHeight - over))}px`);
    shape(...(scrolls ? [...(beside ? ['qwebr-beside'] : []), 'qwebr-text-scrolls'] : ['qwebr-cell-scrolls']));
  }

  // Cells can run while another slide shows.
  const fitWaiting = () => [...waiting].forEach((cell) => qwebrFitCell(cell));
  document.addEventListener('ready', fitWaiting);
  document.addEventListener('slidechanged', fitWaiting);
})();
