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
    tables: [],
    requestTable(table) { this.tables.push(table) },
  }
}

describe('the R variables window', () => {
  let ctx
  let engine
  let view

  beforeEach(() => {
    ctx = loadBrowserScript(['qwebr-document-dialog.js', 'qwebr-document-variables.js'])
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
    const DF = { name: 'df', type: 'data.frame', value: '250 rows × 2 columns', table: true, envir: 'ex01' }
    const LIST = [int('x', 1), DF]
    const part = (start, count, more = {}) => ({
      type: 'data.frame', size: '250 rows × 2 columns', rows: 250, columns: 2, width: 2, start, count,
      names: ['n', 't'], types: ['numeric', 'character'], labels: [`${start + 1}`, `${start + 2}`], cells: ['1', '2', 'a', '<b>'],
      ...more,
    })
    const answer = (table, { envir = 'ex01', name = 'df' } = {}) => engine.emit('table', { view: engine.tables.at(-1).view, envir, name, table })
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
      expect(engine.tables).toEqual([])
      rows()[3].lastChild.click()
      expect(engine.tables).toEqual([{ view: view.id, envir: 'ex01', name: 'df', start: 0 }])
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
      expect(engine.tables.at(-1)).toMatchObject({ envir: 'ex01', name: 'df', start: 100 })
      answer(part(100, 100))
      expect(position()).toBe('Rows 101 to 200 of 250')
      button('Next rows').click()
      answer(part(200, 50))
      expect(position()).toBe('Rows 201 to 250 of 250')
      expect(button('Next rows').disabled).toBe(true)
      button('Previous rows').click()
      expect(engine.tables.at(-1).start, 'R finds the part with this row').toBe(199)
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
      expect(engine.tables.at(-1), 'from the first row').toMatchObject({ start: 0, sort: { column: 1, down: false } })
      answer(part(0, 100))
      expect(sorted()).toEqual([null, null, 'ascending'])
      expect(ctx.document.activeElement, 'to press it again').toBe(button('Sort by t'))
      button('Next rows').click()
      expect(engine.tables.at(-1), 'the others stay sorted').toMatchObject({ start: 100, sort: { column: 1, down: false } })
      answer(part(100, 100))
      engine.emit('ran')
      expect(engine.tables.at(-1)).toMatchObject({ start: 100, sort: { column: 1, down: false } })
      button('Sort by t').click()
      answer(part(0, 100))
      expect(engine.tables.at(-1).sort).toMatchObject({ column: 1, down: true })
      expect(sorted()).toEqual([null, null, 'descending'])
      button('Sort by n').click()
      expect(engine.tables.at(-1).sort).toMatchObject({ column: 0, down: false })
      answer(part(0, 100))
      for (const _ of [1, 2]) button('Sort by n').click()
      answer(part(0, 100))
      expect(engine.tables.at(-1).sort).toBe(undefined)
      expect(sorted()).toEqual([null, null, null])
    })

    it('forgets the order once another column is in that place', () => {
      open()
      button('Sort by t').click()
      answer(part(0, 100))
      engine.emit('ran')
      const before = engine.tables.length
      answer(part(0, 100, { names: ['n', 'other'] }))
      expect(engine.tables, 'asks again').toHaveLength(before + 1)
      expect(engine.tables.at(-1).sort).toBe(undefined)
      answer(part(0, 100, { names: ['n', 'other'] }))
      expect(engine.tables).toHaveLength(before + 1)
      button('Back to all variables').click()
      button('View df in ex01').click()
      expect(engine.tables.at(-1).sort).toBe(undefined)
    })

    it('follows the cells, and goes back once the table is gone', () => {
      open()
      const before = engine.requests
      engine.emit('ran')
      expect(engine.tables).toHaveLength(2)
      expect(engine.requests, 'so that the list is ready too').toBe(before + 1)
      engine.emit('variables', [int('x', 2), DF])
      expect(heading(), 'the list waits').toMatch(/^df/)
      answer(part(0, 7, { size: '7 rows × 2 columns' }))
      expect(heading()).toContain('7 rows')
      engine.emit('table', { view: engine.tables.at(-1).view, envir: undefined, name: 'df', table: part(0, 9) })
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
      expect(engine.tables).toHaveLength(1)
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
    source.on('table', (answer) => heard.push(answer))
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
    expect(heard).toEqual([[{ name: 'a', type: 'numeric', value: '1' }, { name: 'cars', type: 'data.frame', value: '50 rows × 2 columns', table: true, envir: 'ex01' }]])
    source.requestVariables()
    expect(calls).toHaveLength(2)
  })

  it('gets the rows of a table, column by column', async () => {
    source.emit('ready')
    source.requestTable({ view: 7, name: 'a "b"', start: 100 })
    expect(calls[0].code).toBe('.qwebr$table_part("a \\"b\\"", 100, "")')
    calls[0].resolve(['data.frame', '102 rows × 2 columns', '102', '2', '100', '2', '2', 'n', 't', 'numeric', 'character', '101', '102', '1', '2', 'x', 'y'])
    await settle()
    expect(heard).toEqual([{ view: 7, name: 'a "b"', table: {
      type: 'data.frame', size: '102 rows × 2 columns', rows: 102, columns: 2, start: 100, count: 2, width: 2,
      names: ['n', 't'], types: ['numeric', 'character'], labels: ['101', '102'], cells: ['1', '2', 'x', 'y'],
    } }])
    source.requestTable({ view: 7, name: 'gone', start: 0, sort: { column: 1, down: true } })
    expect(calls[1].code).toBe('.qwebr$table_part("gone", 0, "", 2, TRUE)')
    calls[1].resolve([])
    source.requestTable({ view: 7, name: 'odd', start: 0 })
    calls[2].reject(new Error('no'))
    await settle()
    expect(heard.slice(1).map(({ table }) => table)).toEqual([null, { error: 'no' }])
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
  const table = (name, envir) => ({ name, type: 'data.frame', value: '3 rows × 2 columns', table: true, ...(envir ? { envir } : {}) })
  const part = {
    type: 'data.frame', size: '3 rows × 2 columns', rows: 1, columns: 1, width: 1, start: 0, count: 1, names: ['n'], types: ['numeric'], labels: ['1'], cells: ['1'],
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
    expect(engine.tables).toEqual([{ view: view.id, envir: 'ex01', name: 'fruit', start: 0 }])
    engine.emit('table', { view: view.id, envir: 'ex01', name: 'fruit', table: part })
    expect(view.root.querySelector('.qwebr-cell-variables-title').textContent).toBe('fruit data.frame, 3 rows × 2 columns')
    expect(ctx.document.activeElement).toBe(button('Back to the variables'))
    press('Escape')
    expect(view.root.querySelector('.qwebr-cell-variables-title')).toBe(null)
    expect(ctx.document.activeElement).toBe(button('View fruit'))
    button('View prices').click()
    expect(engine.tables.at(-1)).toEqual({ view: view.id, envir: undefined, name: 'prices', start: 0 })
  })

  it('leave the tables of other lists alone', () => {
    const other = new ctx.QwebrVariablesWindow(engine)
    other.open()
    engine.emit('variables', [table('fruit', 'ex01')])
    for (const each of [button('View fruit'), other.list.querySelector('button')]) each.click()
    engine.emit('table', { view: view.id, envir: 'ex01', name: 'fruit', table: part })
    expect(view.root.querySelector('.qwebr-table')).not.toBe(null)
    expect(other.list.querySelector('.qwebr-table')).toBe(null)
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
