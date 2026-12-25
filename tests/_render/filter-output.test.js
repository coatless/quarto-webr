import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { load } from 'cheerio'
import { renderFixture, renderFixtureWithLog, normalizeVersion } from '../_harness/render.js'

describe('basic cell', () => {
  let html
  let $
  beforeAll(() => {
    html = renderFixture('basic-cell')
    $ = load(html)
  })

  it('emits exactly one insertion point', () => {
    expect($('[id^="qwebr-insertion-location-"]')).toHaveLength(1)
  })

  it('emits exactly one noscript fallback', () => {
    expect($('noscript')).toHaveLength(1)
  })

  it('ends its head only once, as that is where Shiny adds its scripts', () => {
    expect(html.split('</head>')).toHaveLength(2)
  })

  it('has room for the links in the margin, although nothing else is there', () => {
    expect(html).toContain('<script>document.body.classList.remove("fullcontent")</script>')
  })

  it('shows its text without waiting for another server', () => {
    const waits = $('head').find('link[rel="stylesheet"], script[src]').toArray().map(({ attribs }) => attribs.href ?? attribs.src)
    expect(waits.filter((address) => /^(https?:)?\/\//.test(address))).toEqual([])
  })

  it('brings the editor after the text, as Quarto 2 leaves out what comes before slides', () => {
    for (const page of [html, renderFixture('slides', 'revealjs')]) {
      const places = ['id="qwebr-insertion-location-1"', '/min/vs/loader.js', 'globalThis.qwebrCreateMonacoEditorInstance = ', 'qwebrCreateHTMLElement(entry)'].map((text) => page.lastIndexOf(text))
      expect(places).toEqual([...places].sort((one, other) => one - other))
      expect(places[0]).toBeGreaterThan(0)
    }
  })

  it('points at the versioned webR base URL', () => {
    expect(normalizeVersion(html)).toContain('https://webr.r-wasm.org/vX.Y.Z/')
  })
})

describe('multiple cells', () => {
  let $
  beforeAll(() => {
    $ = load(renderFixture('multiple-cells'))
  })

  it('emits one insertion point per cell', () => {
    expect($('[id^="qwebr-insertion-location-"]')).toHaveLength(3)
  })

  it('emits one noscript fallback per cell', () => {
    expect($('noscript')).toHaveLength(3)
  })

  it('numbers the insertion points consecutively', () => {
    const ids = $('[id^="qwebr-insertion-location-"]')
      .map((_, el) => Number($(el).attr('id').replace('qwebr-insertion-location-', '')))
      .get()
    expect(ids).toStrictEqual([...ids].sort((a, b) => a - b))
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('environments', () => {
  it('gives a clean cell one of its own, and points out a contradiction', () => {
    const { html, log } = renderFixtureWithLog('environments')
    expect(html).toMatch(/"envir":"clean"[^}]*"label":"clean"|"label":"clean"[^}]*"envir":"clean"/)
    expect(log).toContain("The cell `contradiction` can't have both `inherit: false` and `envir: global`.")
  })
})

describe('sliders', () => {
  it('go with their cell, and the author hears about those that can\'t work', () => {
    const { html, log } = renderFixtureWithLog('sliders')
    const [dots, slow, , odd] = JSON.parse(html.match(/qwebrCellDetails\s*=\s*(\[.*\]);?\n/)[1])
    expect(dots.sliders).toEqual([{ name: 'n', min: 1, max: 20 }, { name: 'gap', min: 0, max: 1, step: 0.25 }])
    expect(dots.options).not.toHaveProperty('n')
    expect(dots.code).toBe('n <- 3\ngap = 0.5\ncat(strrep(".", n), gap)')
    expect(slow.sliders).toHaveLength(1)
    expect(odd.sliders).toEqual([{ name: 'cex', min: 1, max: 9 }])
    expect(log).toContain('The slider `breaks` of the cell `odd` needs its lowest and highest number, such as `breaks: [5, 50]`.')
    expect(log).toContain('The slider `cex` of the cell `odd` needs `cex = ` or `cex <- ` and a number in the code.')
    expect(log).not.toContain('`dots`')
    expect(html).toContain('qwebrCreateSliders = ')
    expect(renderFixture('basic-cell')).not.toContain('qwebrCreateSliders = ')
  })
})

describe('exercises', () => {
  let $
  let cells
  let log
  beforeAll(() => {
    const { html, log: said } = renderFixtureWithLog('exercise')
    log = said
    $ = load(html)
    cells = JSON.parse(html.match(/qwebrCellDetails\s*=\s*(\[.*\]);?\n/)[1])
  })

  it('makes one of the cell that help is named after, unless the cell says no', () => {
    expect(cells.map(({ id, options }) => [id, options.label, options.exercise, options.envir])).toEqual([
      [1, 'unnamed-chunk-1', 'false', ''], [2, 'ex01', 'true', 'ex01'], [3, 'shared', 'true', 'global'], [4, 'other-hint', 'false', ''],
      [5, 'ex02', 'true', 'ex02'], [6, 'plot', 'false', ''], [7, 'plot-hint', 'false', ''],
      [8, 'ex03', 'true', 'ex03'], [9, 'ex04', 'true', 'ex04'],
      [10, 'ex05', 'true', 'ex05'], [11, 'ex06', 'true', 'ex06'], [12, 'ex07', 'true', 'ex07'],
      [13, 'ex08', 'true', 'ex08'],
    ])
  })

  it('keeps the help on the page, closed, for the exercise', () => {
    const sources = $('details.qwebr-help-source')
    expect(sources.toArray().map((source) => {
      const { exercise, kind, number } = $(source).data()
      return [exercise, kind, String(number), $(source).find('summary').text(), $(source).attr('open')]
    })).toEqual([
      ['ex01', 'hint', '2', 'Hint', undefined],
      ['ex01', 'hint', '1', 'Hint', undefined],
      ['ex01', 'solution', '', 'Solution', undefined],
      ['ex02', 'solution', '', 'Solution', undefined],
      ['ex04', 'solution', '', 'Solution', undefined],
      ['ex05', 'solution', '', 'Solution', undefined],
    ])
    expect(sources.eq(0).find('code.sourceCode.r').text().trim()).toBe('total <- sum(...)')
    expect(sources.eq(1).find('strong').text()).toBe('function')
    expect(sources.text()).not.toContain('#|')
  })

  it('hands a check the code of the solution, unless readers are not to check', () => {
    expect(cells.map(({ solution }) => solution)).toEqual([
      undefined, 'total <- sum(c(prices, 8))\ntotal', undefined, undefined, 'one <- function() 1\n\none()', undefined, undefined, undefined, undefined, 'stock[["cake"]] <- 6\ntotal()', undefined, undefined, 'sum(1, 2, 3)',
    ])
  })

  it('says so when there is nothing to build on', () => {
    expect(log).toContain('The exercise `ex07` builds on `nowhere`, but no cell has that label.')
  })

  it('keeps what prepares an exercise off the page', () => {
    const setup = { label: 'ex05-setup', code: 'stock <- c(tea = 3)\ncat("hidden")\ntotal <- function() sum(stock)' }
    expect(cells.map((cell) => cell.setup).filter(Boolean)).toEqual([
      [setup],
      [setup, { label: 'ex05-solution', code: 'stock[["cake"]] <- 6\ntotal()' }],
    ])
    expect($('main').text()).not.toContain('c(tea = 3)')
  })

  it("keeps the author's own check and common mistakes off the page", () => {
    expect(cells.map(({ checks }) => checks).filter(Boolean)).toEqual(['stopifnot("Try `twice(2)`." = twice(2) == 4)'])
    expect(cells.map(({ mistakes }) => mistakes).filter(Boolean)).toEqual([[
      { code: '0', message: 'That is <strong>nothing</strong>: add up <code>prices</code>.' },
      { code: 'length(prices)', message: 'That is how many there are, not their “sum”.' },
    ]])
    expect($('main').text()).not.toMatch(/stopifnot|That is/)
  })

  it('has what to say about a correct answer, in Markdown', () => {
    expect(cells.map(({ options, message }) => [options.label, message]).filter(([, message]) => message)).toEqual([
      ['ex03', 'Twice as much.'], ['ex08', 'All <strong>three</strong> make <code>6</code>.'],
    ])
  })

  it('keeps a solution off the page that readers are not to see', () => {
    expect($('[data-exercise="ex08"]')).toHaveLength(0)
    expect($('main').text()).not.toMatch(/sum\(1, 2, 3\)|All three/)
  })

  it('leaves names that belong to no exercise as they are', () => {
    expect($('#other-solution').text().trim()).toBe('Just a div.')
    expect($('#other-solution').closest('details')).toHaveLength(0)
  })

  it('adds what they need to pages that have some, and to no others', () => {
    const plain = load(renderFixture('basic-cell'))
    for (const file of ['qwebr-exercises.R', 'qwebr-exercises.css', 'qwebr-exercises.js']) {
      const start = readFileSync(`_extensions/webr/${file}`, 'utf8').trim().slice(0, 150)
      expect([file, $('head').html().includes(start), plain('head').html().includes(start)]).toEqual([file, true, false])
    }
  })
})

describe('the expanded view', () => {
  it('is on every page with a cell to edit, unless the author turns it off', () => {
    const has = (name) => ['qwebrExpandButton = ', '.qwebr-expanded {'].map((part) => renderFixture(name).includes(part))
    expect(has('basic-cell')).toEqual([true, true])
    expect(has('no-expanded-view')).toEqual([false, false])
    expect(has('only-output')).toEqual([false, false])
  })
})

describe('slides', () => {
  it('get what fits plots on them, which pages have no use for', () => {
    const has = (html) => [html.includes('qwebrArrangePlots = '), html.includes('.qwebr-beside > *')]
    expect([has(renderFixture('slides', 'revealjs')), has(renderFixture('basic-cell'))]).toEqual([[true, true], [false, false]])
  })
})

describe('cell options', () => {
  let html
  beforeAll(() => {
    html = renderFixture('cell-options')
  })

  it('carries the declared context into the emitted config', () => {
    expect(html).toContain('"context":"setup"')
  })

  it('follows the document in how data frames show, unless the cell has its own way', () => {
    const page = renderFixture('data-frames')
    expect([...page.matchAll(/"df-print":"(\w+)"/g)].map(([, value]) => value)).toEqual(['paged', 'kable', 'default'])
    expect(page).toContain('qwebrOutputTable = ')
    expect(html, 'only where there are tables').not.toContain('qwebrOutputTable = ')
  })

  it('carries the declared autorun value into the emitted config', () => {
    expect(html).toContain('"autorun":"true"')
  })

  it('carries the declared read-only value into the emitted config', () => {
    expect(html).toContain('"read-only":"true"')
  })

  it('does not leak option comment lines into the rendered code', () => {
    expect(html).not.toContain('#| context: setup')
  })
})

describe('document metadata', () => {
  let html
  beforeAll(() => {
    html = renderFixture('doc-metadata')
  })

  it('carries channel-type into the emitted config', () => {
    expect(html).toContain('ChannelType.PostMessage')
  })

  it('carries home-dir into the emitted config', () => {
    expect(html).toContain('/home/rstudio')
  })

  it('quotes the package list', () => {
    expect(html).toContain("'ggplot2'")
  })
})

describe('cell code holding HTML tags', () => {
  let html
  beforeAll(() => {
    html = renderFixture('script-tag-in-code')
  })

  it('keeps every cell intact in the emitted JSON', () => {
    const match = html.match(/globalThis\.qwebrCellDetails = (.*);$/m)
    expect(match).not.toBeNull()
    expect(JSON.parse(match[1]).map((cell) => cell.code)).toStrictEqual([
      'cat("before </script> after")\ncat("<!-- <script>")',
      'secret <- 42',
    ])
  })

  it('keeps the cell data inside a single script element', () => {
    const $ = load(html)
    const holders = $('script').filter((_, el) => $(el).html().includes('globalThis.qwebrCellDetails'))
    expect(holders).toHaveLength(1)
    expect(holders.html()).toContain('globalThis.qwebrCellDetails')
    expect(holders.html()).toMatch(/"context":"setup"/)
  })
})
