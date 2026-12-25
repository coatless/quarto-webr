import { describe, it, expect, beforeEach } from 'vitest'
import { loadBrowserScript } from '../../_harness/load-globals.js'

const help = (exercise, kind, text, number = '') =>
  `<details class="qwebr-help-source" data-exercise="${exercise}" data-kind="${kind}" data-number="${number}"><summary>x</summary><p>${text}</p></details>`

describe('exercises', () => {
  let ctx
  let cell
  let closed

  const load = (bodyHtml) => {
    closed = []
    ctx = loadBrowserScript(['qwebr-document-dialog.js', 'qwebr-exercises.js'], bodyHtml)
    // jsdom has no popovers.
    ctx.HTMLElement.prototype.togglePopover = () => {}
    ctx.HTMLElement.prototype.hidePopover = function hidePopover() { closed.push(this.className) }
    const { document } = ctx
    const element = document.createElement('div')
    element.innerHTML = '<div class="qwebr-editor-toolbar-right-buttons"><button class="qwebr-button qwebr-button-envir"><i></i></button><button class="qwebr-button qwebr-button-reset"><i></i><span>Reset</span></button><button class="qwebr-button qwebr-button-copy"><i></i></button></div><div class="qwebr-editor"></div><div class="qwebr-output"></div>'
    cell = { element, editorArea: element.querySelector('.qwebr-editor') }
    ctx.qwebrAddHelp(element, 3, 'ex01')
  }

  const button = (kind) => cell.element.querySelector(`.qwebr-button-${kind}`)
  const step = (name) => cell.element.querySelector(`.qwebr-help button[aria-label="${name} hint"]`)
  // Each open part of the help: its title, then the text it shows.
  const shown = () => [...cell.element.querySelectorAll('.qwebr-help > :not([hidden])')]
    .map((part) => [part.getAttribute('aria-label'), ...[...part.querySelectorAll('p')]
      .filter((text) => !text.closest('[hidden]')).map((text) => text.textContent)])

  beforeEach(() => load([
    help('ex01', 'solution', 'the answer'),
    help('ex01', 'hint', 'second', 2),
    help('ex01', 'hint', 'first', 1),
    help('ex02', 'hint', 'of another exercise'),
  ].join('')))

  it('takes what belongs to the exercise out of the page', () => {
    expect([...ctx.document.querySelectorAll('.qwebr-help-source')].map((source) => source.dataset.exercise)).toEqual(['ex02'])
    expect(shown()).toEqual([])
  })

  it('puts the buttons before Reset and the help under the code', () => {
    const toolbar = cell.element.querySelector('.qwebr-editor-toolbar-right-buttons')
    expect([...toolbar.children].map((each) => each.className.split('-').at(-1))).toEqual(['envir', 'hint', 'solution', 'reset', 'copy', 'more'])
    expect(cell.editorArea.nextElementSibling.className).toBe('qwebr-help')
  })

  // In revealjs every <section> is a slide.
  it('adds no sections', () => {
    expect(cell.element.querySelector('section')).toBe(null)
  })

  it('shows and hides the hints with one button, which keeps its name', () => {
    const hint = button('hint')
    const press = () => { hint.click(); return [hint.textContent.trim(), hint.getAttribute('aria-expanded')] }
    expect(hint.getAttribute('aria-expanded')).toBe('false')
    expect(press()).toEqual(['Hint', 'true'])
    expect(shown()).toEqual([['Hint 1 of 2', 'first']])
    expect(press(), 'without having seen the next one').toEqual(['Hint', 'false'])
    expect(shown()).toEqual([])
  })

  it('goes from hint to hint and back, one at a time', () => {
    button('hint').click()
    const ends = () => ['Previous', 'Next'].map((name) => step(name).getAttribute('aria-disabled'))
    expect(ends()).toEqual(['true', 'false'])
    step('Next').click()
    expect(shown()).toEqual([['Hint 2 of 2', 'second']])
    expect(cell.element.querySelector('[role="group"]').getAttribute('aria-label')).toBe('Hint 2 of 2')
    expect(ends()).toEqual(['false', 'true'])
    step('Next').click()
    expect(shown(), 'there is no third').toEqual([['Hint 2 of 2', 'second']])
    button('hint').click()
    button('hint').click()
    expect(shown(), 'opens where the reader left off').toEqual([['Hint 2 of 2', 'second']])
    step('Previous').click()
    expect(shown()).toEqual([['Hint 1 of 2', 'first']])
    expect(cell.element.querySelector('.qwebr-help-title').textContent, 'with arrows around the numbers').toBe('Hint 1 of 2')
  })

  it('has a cross to close each part, which goes back to its button', () => {
    ctx.document.body.append(cell.element)
    for (const kind of ['hint', 'solution']) {
      button(kind).click()
      cell.element.querySelector(`[aria-label="Close the ${kind}"]`).click()
      expect(shown()).toEqual([])
      expect(button(kind).getAttribute('aria-expanded')).toBe('false')
      expect(ctx.document.activeElement).toBe(button(kind))
    }
  })

  describe('the menu of narrow cells', () => {
    const menu = () => cell.element.querySelector('.qwebr-menu')
    const items = () => [...menu().children]
    const toggle = (type, newState) => menu().dispatchEvent(Object.assign(new ctx.Event(type), { newState }))
    const open = () => { toggle('beforetoggle', 'open'); toggle('toggle', 'open') }

    beforeEach(() => ctx.document.body.append(cell.element))

    it('lists the buttons that have no room, the help first', () => {
      open()
      expect(items().map((item) => item.textContent)).toEqual(['Hint', 'Solution', 'Variables', 'Reset code', 'Copy code'])
      expect(button('more').getAttribute('aria-expanded')).toBe('true')
      expect(ctx.document.activeElement).toBe(items()[0])
      toggle('toggle', 'closed')
      expect(button('more').getAttribute('aria-expanded')).toBe('false')
    })

    it('leaves out what does not apply', () => {
      button('reset').hidden = true
      Object.defineProperty(button('copy'), 'offsetWidth', { value: 30 })
      open()
      expect(items().map((item) => item.textContent)).toEqual(['Hint', 'Solution', 'Variables'])
    })

    it('presses the buttons, and shows which ones are pressed', () => {
      open()
      items()[1].click()
      expect(shown()).toEqual([['Solution', 'the answer']])
      expect(closed).toEqual(['qwebr-menu'])
      open()
      expect(items().map((item) => item.getAttribute('aria-expanded'))).toEqual([null, 'true', null, null, null])
    })

    it('says that it copied before it closes', () => {
      open()
      items().at(-1).click()
      expect(items().at(-1).textContent).toBe('Copied')
      expect(closed).toEqual([])
    })

    it('closes when its button scrolls away, not before', () => {
      let top = 100
      button('more').getBoundingClientRect = () => ({ top, bottom: top + 30, right: 300 })
      const scroll = (to) => { top = to; ctx.dispatchEvent(new ctx.Event('scroll')); return closed.length }
      expect(scroll(80), 'while it is closed').toBe(0)
      open()
      expect(scroll(80)).toBe(0)
      expect(scroll(60)).toBe(1)
    })

    it('goes through its items with the arrow keys', () => {
      open()
      const press = (key) => ctx.document.activeElement.dispatchEvent(new ctx.KeyboardEvent('keydown', { key, bubbles: true }))
      press('ArrowDown')
      expect(ctx.document.activeElement).toBe(items()[1])
      press('ArrowUp')
      press('ArrowUp')
      expect(ctx.document.activeElement).toBe(items().at(-1))
    })
  })

  it('shows the solution apart from the hints', () => {
    button('solution').click()
    expect(shown()).toEqual([['Solution', 'the answer']])
    expect(button('solution').getAttribute('aria-expanded')).toBe('true')
    button('hint').click()
    expect(shown()).toEqual([['Hint 1 of 2', 'first'], ['Solution', 'the answer']])
    button('solution').click()
    expect(shown()).toEqual([['Hint 1 of 2', 'first']])
    expect(button('solution').getAttribute('aria-expanded')).toBe('false')
  })

  it('does not number a hint that is alone', () => {
    load(help('ex01', 'hint', 'only'))
    expect(button('solution')).toBe(null)
    button('hint').click()
    expect(shown()).toEqual([['Hint', 'only']])
    expect(step('Next'), 'and has nowhere to go').toBe(null)
  })

  it('leaves an exercise without help as it is', () => {
    load(help('ex02', 'hint', 'of another exercise'))
    expect(cell.element.querySelector('.qwebr-help')).toBe(null)
    expect(cell.element.querySelectorAll('button')).toHaveLength(3)
  })

  describe('checking the answer', () => {
    let runs
    const $ = (selector) => ctx.document.querySelector(selector)
    const verdict = () => $('.qwebr-verdict')

    const loadCheck = (data, more = '') => {
      ctx = loadBrowserScript(['qwebr-document-dialog.js', 'qwebr-cell-elements.js', 'qwebr-exercises.js'], `<div id="cell"><button class="qwebr-button-run"></button><span></span><div class="qwebr-console-area"><div class="qwebr-editor"></div><div class="qwebr-help"></div></div><div class="qwebr-output-graph-area"></div>${more}</div>`)
      runs = []
      ctx.qwebrExecuteCode = (...args) => runs.push(args)
      ctx.qwebrEditorInstances = []
      ctx.qwebrAddCheck($('#cell'), { id: 3, code: 'total', options: { label: 'ex01' }, ...data })
    }
    const say = (result) => { ctx.qwebrShowVerdict(3, result); return [verdict().hidden, verdict().dataset.verdict, verdict().textContent] }

    it('has a button next to Run that runs what is in the editor against the solution', () => {
      loadCheck({ solution: '6' })
      const check = $('.qwebr-button-run + .qwebr-button-check')
      expect(check.textContent).toBe('Check')
      check.click()
      ctx.qwebrEditorInstances[3] = { getValue: () => 'edited' }
      check.click()
      expect(runs).toEqual(['total', 'edited'].map((code) => [code, 3, { label: 'ex01' }, { check: true }]))
    })

    it('says how it went right under the code, above the help', () => {
      loadCheck({ solution: '6' })
      expect($('.qwebr-editor').nextElementSibling).toBe(verdict())
      expect(verdict().nextElementSibling).toBe($('.qwebr-help'))
      expect(verdict().hidden).toBe(true)
      expect(say({ correct: true, message: '' })).toEqual([false, 'correct', 'Correct!'])
      expect(say({ correct: false, message: "Your code doesn't define `a<b>`." })).toEqual([false, 'wrong', "Not yet. Your code doesn't define a<b>."])
      expect(verdict().querySelector('code').textContent, 'code looks like code').toBe('a<b>')
      expect(say({ correct: null, message: 'No idea.' })).toEqual([false, 'unknown', 'No idea.'])
      expect(say(null)[0]).toBe(true)
    })

    it('keeps its place while another check runs, so that nothing jumps', () => {
      loadCheck({ solution: '6' })
      const hold = () => { ctx.qwebrShowVerdict(3, null, { hold: true }); return [verdict().hidden, verdict().hasAttribute('data-held')] }
      expect(hold(), 'without anything to hold').toEqual([true, false])
      say({ correct: false, message: '' })
      expect(hold()).toEqual([false, true])
      expect(say({ correct: true, message: '' })).toEqual([false, 'correct', 'Correct!'])
      expect(verdict().hasAttribute('data-held')).toBe(false)
      hold()
      expect(say(null)[0], 'as when the code fails').toBe(true)
    })

    it('has the words of the author for a common mistake', () => {
      loadCheck({ solution: '6', mistakes: [{ code: '1', message: 'One.' }, { code: '2', message: 'Use <strong>both</strong> <code>a&lt;b&gt;</code>.' }] })
      expect(say({ correct: false, message: '', mistake: 1 })).toEqual([false, 'wrong', 'Not yet. Use both a<b>.'])
      expect(verdict().querySelector('p > strong + strong').textContent).toBe('both')
    })

    it('has the words of the author for a correct answer, unless the check has some', () => {
      loadCheck({ solution: '6', message: 'All <strong>three</strong>.' })
      expect(say({ correct: true, message: '' })).toEqual([false, 'correct', 'Correct! All three.'])
      expect(verdict().querySelector('p > strong + strong').textContent).toBe('three')
      expect(say({ correct: true, message: 'Own.' })[2]).toBe('Correct! Own.')
      expect(say({ correct: false, message: 'Own.' })[2]).toBe('Not yet. Own.')
    })

    it('sends readers to the solution if it cannot compare, and there is one to see', () => {
      const unsure = { correct: null, message: "This answer can't be checked automatically." }
      loadCheck({ solution: 'plot(1)' })
      expect(say(unsure)[2]).toBe(unsure.message)
      loadCheck({ solution: 'plot(1)' }, '<button class="qwebr-button-solution"></button>')
      expect(say(unsure)[2]).toBe(`${unsure.message} Compare it with the solution.`)
      loadCheck({ checks: 'oops' }, '<button class="qwebr-button-solution"></button>')
      expect(say({ ...unsure, message: 'The check stopped.' })[2]).toBe('The check stopped.')
    })

    it('tells the author, not the reader, when the solution fails', () => {
      loadCheck({ solution: 'stop("oops")' })
      const warnings = []
      ctx.window.console.warn = (...args) => warnings.push(args.join(' '))
      expect(say({ correct: null, message: 'No idea.', detail: 'oops' })[2]).toBe('No idea.')
      expect(warnings).toEqual([expect.stringMatching(/ex01[^]*oops/)])
    })

    it('is there for a check of the author too, but not without either', () => {
      loadCheck({ checks: 'result == 6' })
      expect($('.qwebr-button-check')).not.toBe(null)
      loadCheck({})
      expect([$('.qwebr-button-check'), verdict()]).toEqual([null, null])
      ctx.qwebrShowVerdict(3, null)
    })
  })
})
