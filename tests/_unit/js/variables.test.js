import { describe, it, expect, beforeEach } from 'vitest'
import { loadBrowserScript } from '../../_harness/load-globals.js'

const int = (name, value) => ({ name, type: 'numeric', value: String(value) })

function makeEngine() {
  const listeners = {}
  return {
    state: 'ready',
    requests: 0,
    on(event, handler) { (listeners[event] ??= []).push(handler); return this },
    emit(event, ...args) { for (const handler of listeners[event] ?? []) handler(...args) },
    requestVariables() { this.requests += 1 },
    parts: [],
    requestPart(part) { this.parts.push(part) },
  }
}

describe('the R variables window', () => {
  let ctx
  let engine
  let view

  beforeEach(() => {
    ctx = loadBrowserScript(['qwebr-document-dialog.js', 'qwebr-document-variables.js'])
    ctx.qwebrCellFor = () => undefined
    engine = makeEngine()
    view = new ctx.QwebrVariablesWindow(engine)
  })

  const $ = (selector) => ctx.document.querySelector(selector)
  const rows = () => [...ctx.document.querySelectorAll('#qwebr-variables tbody tr')]
  const table = () => rows().map((row) => [...row.children].map((cell) => cell.textContent))
  const note = () => $('#qwebr-variables p')?.textContent

  it('asks R only while it is open', () => {
    expect($('#qwebr-variables')).toBe(null)
    engine.emit('ran')
    expect(engine.requests).toBe(0)
    view.open()
    expect(engine.requests).toBe(1)
    engine.emit('ran')
    expect(engine.requests).toBe(2)
    view.close()
    expect($('#qwebr-variables')).toBe(null)
    engine.emit('ran')
    expect(engine.requests).toBe(2)
    view.open()
    engine.emit('ran')
    expect(engine.requests, 'opened twice, asked once each').toBe(4)
  })

  it('shows name, type and value', () => {
    view.open()
    engine.emit('variables', [int('a', 1), { name: 'df', type: 'data.frame', value: '344 rows × 8 columns' }])
    expect($('#qwebr-variables h2').textContent).toBe('R variables')
    expect(table()).toEqual([['a', 'numeric', '1'], ['df', 'data.frame', '344 rows × 8 columns']])
    expect(rows()[1].lastChild.title, 'long values are cut off').toBe('344 rows × 8 columns')
  })

  it('marks what the last run changed', () => {
    view.open()
    const changed = () => rows().filter((row) => row.classList.contains('qwebr-changed')).map((row) => row.firstChild.textContent)
    engine.emit('variables', [int('a', 1), int('b', 1)])
    expect(changed(), 'nothing is news when it opens').toEqual([])
    engine.emit('variables', [int('a', 2), int('b', 1), int('c', 1)])
    expect(changed()).toEqual(['a', 'c'])
  })

  it('lists each environment under its name, once a page has any', () => {
    const headings = () => [...ctx.document.querySelectorAll('#qwebr-variables th[scope="rowgroup"]')].map((title) => title.textContent)
    view.open()
    engine.emit('variables', [int('x', 1)])
    expect(headings()).toEqual([])
    engine.emit('variables', [int('x', 1), { ...int('x', 5), envir: 'exercise-1' }, { ...int('y', 6), envir: 'exercise-1' }])
    expect(table()).toEqual([['global'], ['x', 'numeric', '1'], ['exercise-1'], ['x', 'numeric', '5'], ['y', 'numeric', '6']])
    expect(headings()).toEqual(['global', 'exercise-1'])
    const changed = () => rows().map((row) => row.classList.contains('qwebr-changed'))
    engine.emit('variables', [int('x', 1), { ...int('x', 7), envir: 'exercise-1' }, { ...int('y', 6), envir: 'exercise-1' }])
    expect(changed(), 'only the x of the exercise').toEqual([false, false, false, true, false])
    engine.emit('variables', [{ ...int('x', 7), envir: 'exercise-1' }])
    expect(headings(), 'says where they are').toEqual(['exercise-1'])
  })

  it('lists the environments in the order of the page', () => {
    view.environments = ['ex01', 'ex02', 'ex03']
    view.open()
    engine.emit('variables', [int('x', 1), { ...int('b', 3), envir: 'ex03' }, { ...int('a', 2), envir: 'ex01' }])
    expect(table(), 'without the empty one').toEqual([['global'], ['x', 'numeric', '1'], ['ex01'], ['a', 'numeric', '2'], ['ex03'], ['b', 'numeric', '3']])
  })

  it('keeps its marks when another list on the page asks as well', () => {
    view.open()
    engine.emit('variables', [int('a', 1)])
    engine.emit('variables', [int('a', 2)])
    engine.emit('variables', [int('a', 2)])
    expect(rows()[0].className).toBe('qwebr-changed')
  })

  it('says why it is empty', () => {
    engine.state = 'starting'
    view.open()
    expect(note()).toBe('R is starting.')
    engine.state = 'ready'
    engine.emit('ready')
    expect(engine.requests).toBe(2)
    engine.emit('variables', [])
    expect(note()).toBe('No variables yet. Run a cell that creates some.')
    engine.emit('variables', [int('a', 1)])
    expect(note()).toBe(undefined)
    // The engine says so while it still counts as ready.
    engine.emit('restarting')
    expect(table()).toEqual([])
    expect(note()).toBe('R is starting.')
    engine.emit('fatal')
    expect(note()).toBe("R couldn't start.")
    view.close()
    engine.state = 'failed'
    view.open()
    expect(note()).toBe("R couldn't start.")
  })

  describe('opening a table', () => {
    const DF = { name: 'df', type: 'data.frame', value: '250 rows × 2 columns', opens: 'table', envir: 'ex01' }
    const LIST = [int('x', 1), DF]
    const part = (start, count, more = {}) => ({
      code: 'df', type: 'data.frame', size: '250 rows × 2 columns', rows: 250, columns: 2, width: 2, start, count,
      names: ['n', 't'], types: ['numeric', 'character'], labels: [`${start + 1}`, `${start + 2}`], cells: ['1', '2', 'a', '<b>'],
      order: '', at: { row: [`${start + 1}`, `${start + 2}`], before: ['', ''], after: ['', ''], around: ['df[', ', ]'], columns: ['df$n', 'df$t'], names: ['"n"', '"t"'], order: '' },
      ...more,
    })
    const answer = (table, { envir = 'ex01', name = 'df', path = engine.parts.at(-1).path } = {}) => engine.emit('part', { view: engine.parts.at(-1).view, envir, name, path, part: table })
    const heading = () => $('#qwebr-variables h2').textContent
    const button = (label) => $(`#qwebr-variables button[aria-label="${label}"]`)
    const open = (table = part(0, 100)) => {
      view.open()
      engine.emit('variables', LIST)
      button('View df in ex01').focus()
      button('View df in ex01').click()
      answer(table)
    }

    it('is offered for tables alone, on the whole row', () => {
      view.open()
      engine.emit('variables', LIST)
      expect([...ctx.document.querySelectorAll('tbody button')].map((each) => each.textContent)).toEqual(['df'])
      rows()[1].click()
      expect(engine.parts).toEqual([])
      rows()[3].lastChild.click()
      expect(engine.parts).toEqual([{ view: view.id, envir: 'ex01', name: 'df', path: [], start: 0 }])
      expect(heading(), 'the list stays until the table is there').toBe('R variables')
    })

    it('takes the place of the list', () => {
      open()
      expect(heading()).toBe('df data.frame in ex01, 250 rows × 2 columns')
      expect([...ctx.document.querySelectorAll('.qwebr-table thead th')].map((title) => title.textContent)).toEqual(['', 'nnumeric', 'tcharacter'])
      expect(table(), 'row by row, and only text').toEqual([['1', '1', 'a'], ['2', '2', '<b>']])
      expect(ctx.document.activeElement).toBe(button('Back to all variables'))
      button('Back to all variables').click()
      expect(heading()).toBe('R variables')
      expect(table()).toHaveLength(4)
      expect(ctx.document.activeElement).toBe(button('View df in ex01'))
      expect(button('Back to all variables')).toBe(null)
      expect($('#qwebr-variables').getAttribute('aria-labelledby')).toBe($('#qwebr-variables h2').id)
    })

    it('goes through a long one in parts', () => {
      open()
      const position = () => $('.qwebr-table-position').textContent
      expect(position()).toBe('Rows 1 to 100 of 250')
      expect(button('Previous rows').disabled).toBe(true)
      button('Next rows').click()
      expect(engine.parts.at(-1)).toMatchObject({ envir: 'ex01', name: 'df', start: 100 })
      answer(part(100, 100))
      expect(position()).toBe('Rows 101 to 200 of 250')
      button('Next rows').click()
      answer(part(200, 50))
      expect(position()).toBe('Rows 201 to 250 of 250')
      expect(button('Next rows').disabled).toBe(true)
      button('Previous rows').click()
      expect(engine.parts.at(-1).start, 'R finds the part with this row').toBe(199)
      answer(part(0, 3, { rows: 3 }))
      expect($('.qwebr-table-position'), 'all of it is there').toBe(null)
      answer(part(0, 3, { rows: 3, columns: 1000, width: 100 }))
      expect(position()).toBe('First 100 of 1,000 columns')
    })

    it('sorts by a column: up, down, then as it was', () => {
      open()
      const sorted = () => [...ctx.document.querySelectorAll('.qwebr-table thead th')].map((title) => title.getAttribute('aria-sort'))
      button('Next rows').click()
      answer(part(100, 100))
      expect(sorted()).toEqual([null, null, null])
      button('Sort by t').focus()
      button('Sort by t').click()
      expect(engine.parts.at(-1), 'from the first row').toMatchObject({ start: 0, sort: { column: 1, down: false } })
      answer(part(0, 100))
      expect(sorted()).toEqual([null, null, 'ascending'])
      expect(ctx.document.activeElement, 'to press it again').toBe(button('Sort by t'))
      button('Next rows').click()
      expect(engine.parts.at(-1), 'the others stay sorted').toMatchObject({ start: 100, sort: { column: 1, down: false } })
      answer(part(100, 100))
      engine.emit('ran')
      expect(engine.parts.at(-1)).toMatchObject({ start: 100, sort: { column: 1, down: false } })
      button('Sort by t').click()
      answer(part(0, 100))
      expect(engine.parts.at(-1).sort).toMatchObject({ column: 1, down: true })
      expect(sorted()).toEqual([null, null, 'descending'])
      button('Sort by n').click()
      expect(engine.parts.at(-1).sort).toMatchObject({ column: 0, down: false })
      answer(part(0, 100))
      for (const _ of [1, 2]) button('Sort by n').click()
      answer(part(0, 100))
      expect(engine.parts.at(-1).sort).toBe(undefined)
      expect(sorted()).toEqual([null, null, null])
    })

    it('forgets the order once another column is in that place', () => {
      open()
      button('Sort by t').click()
      answer(part(0, 100))
      engine.emit('ran')
      const before = engine.parts.length
      answer(part(0, 100, { names: ['n', 'other'] }))
      expect(engine.parts, 'asks again').toHaveLength(before + 1)
      expect(engine.parts.at(-1).sort).toBe(undefined)
      answer(part(0, 100, { names: ['n', 'other'] }))
      expect(engine.parts).toHaveLength(before + 1)
      button('Back to all variables').click()
      button('View df in ex01').click()
      expect(engine.parts.at(-1).sort).toBe(undefined)
    })

    it('follows the cells, and goes back once the table is gone', () => {
      open()
      const before = engine.requests
      engine.emit('ran')
      expect(engine.parts).toHaveLength(2)
      expect(engine.requests, 'so that the list is ready too').toBe(before + 1)
      engine.emit('variables', [int('x', 2), DF])
      expect(heading(), 'the list waits').toMatch(/^df/)
      answer(part(0, 7, { size: '7 rows × 2 columns' }))
      expect(heading()).toContain('7 rows')
      engine.emit('part', { view: engine.parts.at(-1).view, envir: undefined, name: 'df', path: [], part: part(0, 9) })
      expect(heading(), 'another variable of that name').toContain('7 rows')
      answer(null)
      expect(heading()).toBe('R variables')
      expect(rows()[1].classList.contains('qwebr-changed'), 'x has changed since the list was open').toBe(true)
    })

    it('ends when R restarts', () => {
      open()
      engine.emit('restarting')
      expect(heading()).toBe('R variables')
      expect(note()).toBe('R is starting.')
      engine.emit('ran')
      expect(engine.parts).toHaveLength(1)
    })

    it('says when it has to wait, or cannot show it', () => {
      view.open()
      engine.emit('variables', LIST)
      engine.active = {}
      button('View df in ex01').click()
      expect(note()).toBe('Waiting for the running cell.')
      expect(button('Back to all variables')).not.toBe(null)
      answer({ error: 'no' })
      expect(note()).toBe("R couldn't show this one. no")
    })

    it('starts at the top, and the list is where it was afterwards', () => {
      const list = () => $('.qwebr-variables-list')
      view.open()
      engine.emit('variables', LIST)
      list().scrollTop = 80
      button('View df in ex01').click()
      answer(part(0, 100))
      expect(list().scrollTop).toBe(0)
      Object.assign(list(), { scrollTop: 50, scrollLeft: 30 })
      answer(part(0, 100))
      expect([list().scrollTop, list().scrollLeft], 'after another run').toEqual([50, 30])
      answer(part(100, 100))
      expect([list().scrollTop, list().scrollLeft], 'the next rows').toEqual([0, 30])
      button('Back to all variables').click()
      expect(list().scrollTop).toBe(80)
    })

    describe('opening a list', () => {
      const FIT = { name: 'fit', type: 'lm', value: 'lm(dist ~ speed)', opens: 'items' }
      const items = (more = {}) => ({
        code: 'fit', type: 'lm', size: '2 items', rows: 2, start: 0, count: 2, items: [int('rank', 2), { name: 'model', type: 'data.frame', value: '32 rows × 2 columns', opens: 'table' }], ...more,
      })
      const model = (more) => part(0, 32, { code: 'fit$model', size: '32 rows × 2 columns', rows: 32, ...more })
      const reply = (part, more = {}) => engine.emit('part', { ...engine.parts.at(-1), ...more, part })
      const openFit = (list = items()) => {
        view.open()
        engine.emit('variables', [FIT])
        button('View fit').focus()
        button('View fit').click()
        reply(list)
      }

      it('shows its items like the variables', () => {
        openFit()
        expect(engine.parts).toEqual([{ view: view.id, envir: undefined, name: 'fit', path: [], start: 0 }])
        expect(heading()).toBe('fit lm, 2 items')
        expect(table()).toEqual([['rank', 'numeric', '2'], ['model', 'data.frame', '32 rows × 2 columns']])
        rows()[0].click()
        expect(engine.parts, 'opens nothing').toHaveLength(1)
        expect($('.qwebr-table-position')).toBe(null)
      })

      it('opens what is in it, and goes back one step at a time', () => {
        openFit()
        $('.qwebr-variables-list').scrollTop = 40
        button('View model').focus()
        rows()[1].lastChild.click()
        expect(engine.parts.at(-1)).toEqual({ view: view.id, envir: undefined, name: 'fit', path: [2], start: 0 })
        reply(items(), { path: [] })
        expect(heading(), 'an answer that comes late').toMatch(/^fit lm/)
        reply(model())
        expect(heading()).toBe('fit$model data.frame, 32 rows × 2 columns')
        expect($('.qwebr-variables-list').scrollTop).toBe(0)
        expect(ctx.document.activeElement).toBe(button('Back to fit'))
        button('Back to fit').click()
        expect(engine.parts.at(-1)).toMatchObject({ name: 'fit', path: [], start: 0 })
        reply(items())
        expect(heading()).toBe('fit lm, 2 items')
        expect($('.qwebr-variables-list').scrollTop).toBe(40)
        expect(ctx.document.activeElement).toBe(button('View model'))
        button('Back to all variables').click()
        expect(heading()).toBe('R variables')
        expect(ctx.document.activeElement).toBe(button('View fit'))
      })

      it('goes through a long one in parts, and opens the right item', () => {
        openFit(items({ rows: 250, count: 100 }))
        expect($('.qwebr-table-position').textContent).toBe('Items 1 to 100 of 250')
        button('Next items').click()
        reply(items({ rows: 250, start: 100, count: 100 }))
        button('View model').click()
        expect(engine.parts.at(-1).path).toEqual([102])
        reply(model())
        button('Back to fit').click()
        expect(engine.parts.at(-1), 'where the reader was').toMatchObject({ path: [], start: 100 })
      })

      it('goes back to the variables once it is gone, or R restarts', () => {
        openFit()
        button('View model').click()
        reply(model())
        engine.emit('ran')
        expect(engine.parts.at(-1).path).toEqual([2])
        reply(null)
        expect(heading()).toBe('R variables')
        button('View fit').click()
        reply(items())
        button('Back to all variables').click()
        expect(heading()).toBe('R variables')
        button('View fit').click()
        reply(items())
        button('View model').click()
        engine.emit('restarting')
        expect(note()).toBe('R is starting.')
      })

      it('Escape goes back one step', () => {
        openFit()
        button('View model').click()
        reply(model())
        const escape = () => ctx.document.activeElement.dispatchEvent(new ctx.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
        escape()
        reply(items())
        expect(heading()).toMatch(/^fit lm/)
        escape()
        expect(heading()).toBe('R variables')
      })

      it('says when it has to wait', () => {
        openFit()
        engine.active = {}
        button('View model').click()
        expect(note()).toBe('Waiting for the running cell.')
        button('Back to fit').click()
        expect(note()).toBe('Waiting for the running cell.')
        expect(engine.parts.at(-1).path).toEqual([])
      })
    })

    it('opens with the focus on the cross, and leaves it there', async () => {
      const { closer, header } = view.dialog
      // Browsers take the focus away from what leaves the page, even for a moment.
      const removed = []
      new ctx.MutationObserver((moves) => removed.push(...moves.flatMap(({ removedNodes }) => [...removedNodes]))).observe(header, { childList: true })
      open()
      button('Back to all variables').click()
      await new Promise((resolve) => setTimeout(resolve))
      expect(removed.length).toBeGreaterThan(0)
      expect(removed).not.toContain(closer)
    })

    it('Escape goes back first', () => {
      open()
      const escape = () => ctx.document.activeElement.dispatchEvent(new ctx.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      escape()
      expect(heading()).toBe('R variables')
      escape()
      expect($('#qwebr-variables')).toBe(null)
    })
  })
})

describe('asking R for its variables', () => {
  let ctx
  let source
  let calls
  let heard

  beforeEach(() => {
    ctx = loadBrowserScript(['qwebr-document-dialog.js', 'qwebr-document-variables.js', 'qwebr-compute-engine.js'])
    source = ctx.qwebrVariables
    calls = []
    heard = []
    ctx.qwebrIsBusy = () => false
    ctx.qwebrRunHidden = (task) => task()
    ctx.mainWebR = { evalRRaw: (code, as) => new Promise((resolve, reject) => calls.push({ code, as, resolve, reject })) }
    source.on('variables', (variables) => heard.push(variables))
    source.on('part', (answer) => heard.push(answer))
  })
  const settle = () => new Promise((resolve) => setTimeout(resolve))

  it('waits until R is ready, and asks once at a time', async () => {
    source.requestVariables()
    expect(calls).toEqual([])
    source.emit('ready')
    source.requestVariables()
    source.requestVariables()
    expect(calls).toMatchObject([{ code: '.qwebr$variables()', as: 'string[]' }])
    calls[0].resolve(['a', 'numeric', '1', '', '', 'cars', 'data.frame', '50 rows × 2 columns', 'table', 'ex01'])
    await settle()
    expect(heard).toEqual([[{ name: 'a', type: 'numeric', value: '1' }, { name: 'cars', type: 'data.frame', value: '50 rows × 2 columns', opens: 'table', envir: 'ex01' }]])
    source.requestVariables()
    expect(calls).toHaveLength(2)
  })

  it('gets the rows of a table, column by column', async () => {
    source.emit('ready')
    source.requestPart({ view: 7, name: 'a "b"', path: [], start: 100 })
    expect(calls[0].code).toBe('.qwebr$look_into("a \\"b\\"", list(), 100, "")')
    calls[0].resolve(['table', '`a "b"`', 'data.frame', '102 rows × 2 columns', '102', '2', '100', '2', '2', 'n', 't', 'numeric', 'character', '101', '102', '1', '2', 'x', 'y', 'sorted',
      '101', '102', 'a$n[', 'a$t[', ']', ']', 'a[', ', ]', 'a$n', 'a$t', '"n"', '"t"', 'order(a$n)'])
    await settle()
    expect(heard).toEqual([{ view: 7, name: 'a "b"', path: [], part: {
      code: '`a "b"`', type: 'data.frame', size: '102 rows × 2 columns', rows: 102, columns: 2, start: 100, count: 2, width: 2,
      names: ['n', 't'], types: ['numeric', 'character'], labels: ['101', '102'], cells: ['1', '2', 'x', 'y'], order: 'sorted',
      at: { row: ['101', '102'], before: ['a$n[', 'a$t['], after: [']', ']'], around: ['a[', ', ]'], columns: ['a$n', 'a$t'], names: ['"n"', '"t"'], order: 'order(a$n)' },
    } }])
    source.requestPart({ view: 7, name: 'gone', path: [2, 1], start: 0, sort: { column: 1, down: true } })
    expect(calls[1].code).toBe('.qwebr$look_into("gone", list(2, 1), 0, "", 2, TRUE)')
    calls[1].resolve([])
    source.requestPart({ view: 7, name: 'odd', path: [], start: 0 })
    calls[2].reject(new Error('no'))
    await settle()
    expect(heard.slice(1).map(({ part }) => part)).toEqual([null, { error: 'no' }])
  })

  it('gets the items of a list, one by one', async () => {
    source.emit('ready')
    source.requestPart({ view: 7, name: 'fit', path: [], start: 0 })
    calls[0].resolve(['items', 'fit', 'lm', '2 items', '2', '0', '2', 'rank', 'integer', '2', '', 'fit$rank', 'model', 'data.frame', '32 rows × 2 columns', 'table', 'fit$model'])
    await settle()
    expect(heard[0].part).toEqual({
      code: 'fit', type: 'lm', size: '2 items', rows: 2, start: 0, count: 2,
      items: [{ name: 'rank', type: 'integer', value: '2', code: 'fit$rank' }, { name: 'model', type: 'data.frame', value: '32 rows × 2 columns', opens: 'table', code: 'fit$model' }],
    })
  })

  it('copies all of a table, or some rows and columns of it', async () => {
    source.emit('ready')
    const all = source.copyTable({ name: 'cars', path: [], copied: [] })
    expect(calls[0].code).toBe('.qwebr$copy_table("cars", list(), "", 0, FALSE)')
    calls[0].resolve(['a\tb'])
    expect(await all).toBe('a\tb')
    const some = source.copyTable({ envir: 'ex01', name: 'fit', path: [2], sort: { column: 1, down: true }, copied: [[3, 4], [1]] })
    await settle()
    expect(calls[1].code).toBe('.qwebr$copy_table("fit", list(2), "ex01", 2, TRUE, list(3, 4), list(1))')
    calls[1].resolve([])
    expect(await some, 'one that is gone').toBe('')
  })

  it('does not wait for a webR that was replaced', async () => {
    source.emit('ready')
    source.requestVariables()
    source.emit('restarting')
    await settle()
    expect([source.state, heard]).toEqual(['starting', []])
    source.emit('ready')
    source.requestVariables()
    expect(calls).toHaveLength(2)
  })
})

describe('the variables inside a cell', () => {
  const EMPTY = 'No variables yet. Run code that creates some.'
  const table = (name, envir) => ({ name, type: 'data.frame', value: '3 rows × 2 columns', opens: 'table', ...(envir ? { envir } : {}) })
  const part = {
    code: 'fruit', type: 'data.frame', size: '3 rows × 2 columns', rows: 1, columns: 1, width: 1, start: 0, count: 1, names: ['n'], types: ['numeric'], labels: ['1'], cells: ['1'],
    order: '', at: { row: ['1'], before: [''], after: [''], around: ['fruit[', ', ]'], columns: ['fruit$n'], names: ['"n"'], order: '' },
  }
  let ctx
  let engine
  let tag
  let view

  beforeEach(() => {
    ctx = loadBrowserScript(['qwebr-document-dialog.js', 'qwebr-document-variables.js'], '<button id="tag">ex01</button>')
    engine = makeEngine()
    tag = ctx.document.getElementById('tag')
    view = new ctx.QwebrCellVariables(engine, { id: 'v1', envir: 'ex01', tag })
    tag.after(view.root)
    tag.focus()
    tag.click()
  })

  const rows = () => [...view.root.querySelectorAll('tbody tr')].map((row) => [...row.children].map((cell) => cell.textContent))
  const lines = () => [...view.root.querySelectorAll('p')].map((line) => line.textContent)
  const button = (label) => view.root.querySelector(`button[aria-label="${label}"]`)
  const press = (key, target = ctx.document.activeElement) => target.dispatchEvent(new ctx.KeyboardEvent('keydown', { key, bubbles: true }))

  it('say that a setup has some ready', () => {
    engine.emit('variables', [])
    expect(lines()).toEqual([EMPTY])
    const other = new ctx.QwebrCellVariables(makeEngine(), { id: 'v2', envir: 'ex01', tag, prepared: true })
    expect(other.contents([], new Set())[0].textContent).toBe('No variables yet. Some are ready for you once you run the code.')
  })

  it('open and close with the name of the environment', () => {
    expect(view.root.hidden).toBe(false)
    expect(view.root.getAttribute('aria-label')).toBe('Variables in ex01')
    expect(tag.getAttribute('aria-expanded')).toBe('true')
    expect(tag.getAttribute('aria-controls')).toBe('v1')
    expect(ctx.document.activeElement, 'the reader stays where they are').toBe(tag)
    expect(engine.requests).toBe(1)
    tag.click()
    expect(view.root.hidden).toBe(true)
    expect(tag.getAttribute('aria-expanded')).toBe('false')
    engine.emit('ran')
    expect(engine.requests, 'closed').toBe(1)
  })

  it('are those of that environment, then the names it can also use', () => {
    engine.emit('variables', [table('prices'), int('total', 1), int('x', 1), { ...int('x', 5), envir: 'ex01' }, { ...int('y', 6), envir: 'ex02' }])
    expect(rows()).toEqual([['x', 'numeric', '5']])
    expect(lines()).toEqual(['In ex01', 'Also available: prices, total'])
    engine.emit('variables', [{ ...int('x', 5), envir: 'ex01' }])
    expect(lines()).toEqual(['In ex01'])
    view.inherit = false
    engine.emit('variables', [int('total', 1), { ...int('x', 5), envir: 'ex01' }])
    expect(lines(), 'a clean environment can use no others').toEqual(['In ex01'])
  })

  it('say so when there are none yet', () => {
    engine.emit('variables', [])
    expect(lines()).toEqual([EMPTY])
    engine.emit('variables', [int('total', 1)])
    expect(lines()).toEqual([EMPTY, 'Also available: total'])
    expect(rows()).toEqual([])
    engine.emit('restarting')
    expect(lines()).toEqual(['R is starting.'])
  })

  it('open tables in the same place, their own and the shared ones', () => {
    engine.emit('variables', [table('prices'), table('fruit', 'ex01')])
    button('View fruit').focus()
    button('View fruit').click()
    expect(engine.parts).toEqual([{ view: view.id, envir: 'ex01', name: 'fruit', path: [], start: 0 }])
    engine.emit('part', { view: view.id, envir: 'ex01', name: 'fruit', path: [], part })
    expect(view.root.querySelector('.qwebr-cell-variables-title').textContent).toBe('fruit data.frame, 3 rows × 2 columns')
    expect(ctx.document.activeElement).toBe(button('Back to the variables'))
    press('Escape')
    expect(view.root.querySelector('.qwebr-cell-variables-title')).toBe(null)
    expect(ctx.document.activeElement).toBe(button('View fruit'))
    button('View prices').click()
    expect(engine.parts.at(-1)).toEqual({ view: view.id, envir: undefined, name: 'prices', path: [], start: 0 })
  })

  it('open lists in the same place, without the names of the columns', () => {
    engine.emit('variables', [{ name: 'fit', type: 'lm', value: '', opens: 'items', envir: 'ex01' }])
    button('View fit').click()
    engine.emit('part', { view: view.id, envir: 'ex01', name: 'fit', path: [], part: { code: 'fit', type: 'lm', size: '1 item', rows: 1, start: 0, count: 1, items: [int('rank', 2)] } })
    expect(rows()).toEqual([['rank', 'numeric', '2']])
    expect(view.root.querySelector('thead').className).toBe('qwebr-visually-hidden')
    press('Escape', view.list)
    expect(rows()).toEqual([['fit', 'lm', '']])
  })

  it('leave the tables of other lists alone', () => {
    const other = new ctx.QwebrVariablesWindow(engine)
    other.open()
    engine.emit('variables', [table('fruit', 'ex01')])
    for (const each of [button('View fruit'), other.list.querySelector('button')]) each.click()
    engine.emit('part', { view: view.id, envir: 'ex01', name: 'fruit', path: [], part })
    expect(view.root.querySelector('.qwebr-table')).not.toBe(null)
    expect(other.list.querySelector('.qwebr-table')).toBe(null)
  })

  it('close with a cross', () => {
    const closer = view.root.querySelector('[aria-label="Close the variables"]')
    closer.focus()
    closer.click()
    expect(view.root.hidden).toBe(true)
    expect(ctx.document.activeElement).toBe(tag)
  })

  it('keep their keys from the slides, and close on Escape', () => {
    const keys = []
    ctx.document.addEventListener('keydown', ({ key }) => keys.push(key))
    view.list.focus()
    press('ArrowRight')
    press('Escape')
    expect(keys).toEqual([])
    expect(view.root.hidden).toBe(true)
    expect(ctx.document.activeElement).toBe(tag)
  })
})

describe('selecting in a table', () => {
  const AT = { row: ['1', '2', '3'], before: ['cars$n[', 'cars$t['], after: [']', ']'], around: ['cars[', ', ]'], columns: ['cars$n', 'cars$t'], names: ['"n"', '"t"'], order: '' }
  const PART = {
    code: 'cars', type: 'data.frame', size: '3 rows × 2 columns', rows: 3, columns: 2, width: 2, start: 0, count: 3,
    names: ['n', 't'], types: ['numeric', 'character'], labels: ['1', '2', '3'], cells: ['1', '2', '3', 'a', 'b', 'c'], order: '', at: AT,
  }
  let ctx
  let engine
  let view
  let copied

  beforeEach(() => {
    copied = []
    ctx = loadBrowserScript(['qwebr-document-dialog.js', 'qwebr-document-variables.js'], '<button id="tag">ex01</button>')
    Object.defineProperty(ctx.navigator, 'clipboard', { value: { writeText: async (text) => { copied.push(text) } }, configurable: true })
    engine = { ...makeEngine(), copies: [], copyTable: async (opened) => { engine.copies.push(opened); return 'the values' } }
    const tag = ctx.document.getElementById('tag')
    view = new ctx.QwebrCellVariables(engine, { id: 'v1', envir: 'ex01', tag })
    tag.after(view.root)
    tag.click()
    engine.emit('variables', [{ name: 'cars', type: 'table', value: '', opens: 'table', envir: 'ex01' }])
    button('View cars').click()
    answer()
  })

  const $$ = (selector) => [...view.root.querySelectorAll(selector)]
  const button = (label) => view.root.querySelector(`button[aria-label="${label}"]`)
  const answer = (more = {}) => engine.emit('part', { view: view.id, envir: 'ex01', name: 'cars', path: [], part: { ...PART, ...more } })
  const line = () => view.root.querySelector('.qwebr-variables-code')
  const code = () => button('Copy code')?.title.split('\n')[1]
  const about = () => line().firstChild.textContent
  const name = (column) => $$('.qwebr-table-name')[column]
  const cell = (row, column) => $$('tbody tr')[row].querySelectorAll('td')[column]
  const label = (row) => $$('tbody tr')[row].querySelector('th')
  const marked = () => $$('tbody td.qwebr-selected').map((each) => each.textContent).join('')
  const click = (node, options = {}) => node.dispatchEvent(new ctx.MouseEvent('click', { bubbles: true, ...options }))
  const point = (type, node, pointerType = 'mouse') => node.dispatchEvent(Object.assign(new ctx.MouseEvent(type, { bubbles: true, buttons: 1 }), { pointerType }))
  const settle = () => new Promise((resolve) => setTimeout(resolve))

  it('starts with a hint, and no code', () => {
    expect(line().hidden).toBe(false)
    expect(line().textContent).toBe('Select something to get its code')
    expect(marked()).toBe('')
  })

  it('a click on a name adds a column, and a second one takes it back', () => {
    click(name(1))
    expect(code()).toBe('cars$t')
    expect(marked()).toBe('abc')
    expect(name(1).getAttribute('aria-pressed')).toBe('true')
    click(name(0))
    expect(code()).toBe('cars[, c("n", "t")]')
    click(name(1))
    expect(code()).toBe('cars$n')
    click(name(0))
    expect(code()).toBe(undefined)
    expect(marked()).toBe('')
  })

  it('rows work the same, and go together with columns', () => {
    click(label(0))
    click(label(2))
    expect(code()).toBe('cars[c(1, 3), ]')
    expect(marked()).toBe('1a3c')
    click(name(1))
    expect(code()).toBe('cars$t[c(1, 3)]')
    expect(marked()).toBe('ac')
    click(label(0))
    click(label(2))
    click(label(0))
    click(label(2), { shiftKey: true })
    expect(marked(), 'the Shift key adds all in between').toBe('abc')
  })

  it('a click on a value takes only that, and a second one takes it back', () => {
    click(name(0))
    click(cell(1, 1))
    expect(code()).toBe('cars$t[2]')
    expect(marked()).toBe('b')
    expect(name(0).getAttribute('aria-pressed')).toBe('false')
    click(cell(1, 1))
    expect(code()).toBe(undefined)
  })

  it('says how much is selected, and leaves the code to the buttons', () => {
    click(name(1))
    expect(about()).toBe('1 column')
    click(label(0))
    click(label(2))
    expect(about()).toBe('2 rows, 1 column')
    click(cell(1, 1))
    expect(about()).toBe('1 value')
    click(cell(0, 0), { shiftKey: true })
    expect(about()).toBe('4 values')
    expect(line().textContent).toBe('4 valuesCopy code')
  })

  it('selects several values with the Shift key, or by dragging', () => {
    click(cell(1, 1))
    click(cell(0, 0), { shiftKey: true })
    expect(code()).toBe('cars[1:2, c("n", "t")]')
    expect(marked()).toBe('1a2b')
    point('pointerdown', cell(1, 0))
    point('pointerover', cell(2, 0))
    point('pointerover', cell(2, 1))
    click(cell(2, 1))
    expect(marked(), 'the click that ends it does nothing').toBe('2b3c')
    point('pointerdown', cell(0, 0), 'touch')
    point('pointerover', cell(1, 0), 'touch')
    expect(marked(), 'a finger scrolls').toBe('2b3c')
  })

  it('stays selected as cells run, unless the column has changed', () => {
    click(name(1))
    answer()
    expect(marked()).toBe('abc')
    answer({ names: ['n', 'other'] })
    expect(marked()).toBe('')
  })

  it('copies the values, or only the selected ones', async () => {
    button('Copy values').click()
    await settle()
    expect(copied).toEqual(['the values'])
    expect(engine.copies.at(-1)).toMatchObject({ name: 'cars', path: [], copied: [] })
    click(label(2))
    click(name(1))
    button('Copy values').click()
    expect(engine.copies.at(-1)).toMatchObject({ copied: [[3], [2]] })
  })

  it('offers the code to copy, and to add to the cell', async () => {
    const buttons = () => [...line().querySelectorAll('button')].map((each) => each.textContent)
    click(name(1))
    expect(buttons(), 'with no cell to add it to').toEqual(['Copy code'])
    const added = []
    view.adder = () => ({ add: (text) => added.push(text) })
    click(label(0))
    expect(buttons()).toEqual(['Code', 'Copy code'])
    line().querySelectorAll('button')[0].click()
    expect(added).toEqual([code()])
    button('Copy code').click()
    await settle()
    expect(copied).toEqual([code()])
  })

  it('offers the code for the order it is in', () => {
    click(button('Sort by t'))
    expect(engine.parts.at(-1).sort).toEqual({ column: 1, name: 't', down: false })
    answer({ order: 'cars[order(cars$t), ]', at: { ...AT, order: 'order(cars$t)', columns: ['cars$n[order(cars$t)]', 'sort(cars$t)'] } })
    expect(code()).toBe('cars[order(cars$t), ]')
    expect(about()).toBe('Sorted by t')
    click(name(0))
    expect(code()).toBe('cars$n[order(cars$t)]')
  })

  it('offers the code for an item that does not open', () => {
    button('Back to the variables').click()
    engine.emit('variables', [{ name: 'fit', type: 'list', value: '', opens: 'items', envir: 'ex01' }])
    button('View fit').click()
    engine.emit('part', { view: view.id, envir: 'ex01', name: 'fit', path: [], part: { code: 'fit', type: 'list', size: '2 items', rows: 2, start: 0, count: 2, items: [{ ...int('a', 1), code: 'the first' }, { ...int('b', 2), code: 'the second' }] } })
    expect(line().hidden).toBe(true)
    click($$('tbody tr')[1])
    expect(code()).toBe('the second')
    expect(about()).toBe('b')
    click($$('tbody tr')[0])
    expect(code()).toBe('the first')
    click($$('tbody tr')[0])
    expect(line().hidden).toBe(true)
  })
})
