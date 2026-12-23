import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { loadBrowserScript } from '../../_harness/load-globals.js'

const initialization = readFileSync('_extensions/webr/qwebr-cell-initialization.js', 'utf8')

describe('cells that run before R has loaded', () => {
  let ctx, ran, loaded
  const $ = (selector) => ctx.document.querySelector(selector)
  const text = (selector) => $(selector).textContent.replace(/\s+/g, ' ').trim()
  const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
  const cell = (id) => `#qwebr-interactive-area-${id}`
  const phase = (id) => $(cell(id)).dataset.phase
  const activity = (id) => text(`${cell(id)} .qwebr-activity-message`)
  const press = (id, name = 'run') => $(`#qwebr-button-${name}-${id}`).click()
  const link = (name) => [...ctx.document.querySelectorAll('.qwebr-panel a[role="button"]')].find((each) => each.textContent === name && !each.hidden)

  /** A page whose cells have these options, with an R that loads once the test says so. */
  const load = async (...cells) => {
    ran = []
    const details = cells.map((options, index) => ({ id: index + 1, code: `code ${index + 1}`, options: { context: 'interactive', label: `cell-${index + 1}`, ...options } }))
    const scripts = ['qwebr-document-status.js', 'qwebr-document-dialog.js', 'qwebr-document-variables.js', 'qwebr-document-history.js', 'qwebr-document-panel.js', 'qwebr-cell-elements.js', 'qwebr-compute-engine.js', 'qwebr-monaco-editor-element.js']
    ctx = loadBrowserScript(scripts, `<main id="quarto-document-content"><header id="title-block-header"></header>${details.map(({ id }) => `<div id="qwebr-insertion-location-${id}"></div>`).join('')}</main>`, {
      OffscreenCanvas: class {},
      TextDecoder,
      qwebrShowStartupMessage: null,
      qwebrShowHeaderMessage: false,
      qwebrCellDetails: details,
      qwebrStarted: false,
      crossOriginIsolated: false,
      // The editors take their time too.
      require: () => {},
    })
    ctx.qwebrActivityDelay = 0
    ctx.qwebrPanelDelay = 0
    ctx.mainWebR = { init: async () => {}, flush: async () => [] }
    ctx.mainWebRCodeShelter = { captureR: async (code) => { ran.push(code.match(/code \d/)[0]); await wait(2); return { output: [], images: [] } }, purge() {} }
    ctx.qwebrRunSetupCell = async ({ code }) => { ran.push(code) }
    ctx.qwebrInstance = new Promise((resolve, reject) => { loaded = { resolve, reject } })
    // The page stays, which it finds out before it has any cells.
    ctx.qwebrSetInteractiveButtonState('')
    ctx.failed = null
    ctx.eval(initialization.replace(/throw error;/, 'globalThis.failed = error;'))
    await wait()
  }

  it('wait for it, and say what it is doing', async () => {
    await load({})
    const run = $('#qwebr-button-run-1')
    expect(text(`${cell(1)} .qwebr-editor-toolbar-left-buttons`)).toBe('Run')
    // It looks like it takes a while, but can be pressed.
    expect([run.disabled, run.title, $(cell(1)).hasAttribute('data-starting')]).toEqual([false, 'Runs when R is ready', true])
    press(1)
    await wait(5)
    expect([phase(1), $('#qwebr-button-run-1').disabled]).toEqual(['queued', true])
    expect($(`${cell(1)} .qwebr-activity`).hidden).toBe(false)
    expect(activity(1)).toBe('Loading R… Runs when ready.')
    expect(text('.qwebr-panel-status')).toBe('Loading R… 1 waiting')
    ctx.qwebrUpdateStatusHeader('Installing dplyr (1 of 1)')
    expect(activity(1)).toBe('Installing dplyr (1 of 1) Runs when ready.')
    expect(ran).toEqual([])
    loaded.resolve()
    await vi.waitFor(() => expect(phase(1)).toBe('done'))
    expect(ran).toEqual(['code 1'])
    expect([run.disabled, run.title, $(cell(1)).hasAttribute('data-starting')]).toEqual([false, 'Run code (Shift + Enter)', false])
    ctx.qwebrUpdateStatusHeader('Restarting R…')
    expect([run.title, $(cell(1)).hasAttribute('data-starting')]).toEqual(['Runs when R is ready', true])
    ctx.qwebrMarkReady()
    expect(text('.qwebr-panel-status')).toBe('Ready')
  })

  it('come after everything that the page runs by itself', async () => {
    await load({}, { context: 'setup' }, { autorun: 'true' }, {})
    press(4)
    press(1)
    loaded.resolve()
    await vi.waitFor(() => expect(phase(1)).toBe('done'))
    expect(ran).toEqual(['code 2', 'code 3', 'code 4', 'code 1'])
  })

  it('include those that run by themselves, which can be stopped too', async () => {
    await load({ autorun: 'true' }, { autorun: 'true' })
    expect([1, 2].map(phase)).toEqual(['queued', 'queued'])
    expect($('#qwebr-button-run-1').disabled).toBe(true)
    $('#qwebr-button-stop-1').focus()
    press(1, 'stop')
    expect([phase(1), text(`${cell(1)} .qwebr-cell-status`)]).toEqual(['skipped', 'Not run'])
    expect(ctx.document.activeElement.id).toBe('qwebr-button-run-1')
    loaded.resolve()
    await vi.waitFor(() => expect(phase(2)).toBe('done'))
    expect(ran).toEqual(['code 2'])
  })

  it('can be all of them, and all can be stopped', async () => {
    await load({}, {})
    link('Run all cells').click()
    await wait(5)
    expect([1, 2].map(phase)).toEqual(['queued', 'queued'])
    expect(text('.qwebr-panel-status')).toBe('Loading R… 2 waiting')
    link('Stop all cells').click()
    await wait(5)
    expect([1, 2].map(phase)).toEqual(['skipped', 'skipped'])
    link('Run all cells').click()
    await wait(5)
    // Only this one, although it is the first in line.
    press(1, 'stop')
    loaded.resolve()
    await vi.waitFor(() => expect(phase(2)).toBe('done'))
    expect(ran).toEqual(['code 2'])
  })

  it('give up if R cannot load', async () => {
    await load({}, { autorun: 'true' })
    press(1)
    loaded.reject(new Error('offline'))
    await vi.waitFor(() => expect(ctx.failed).not.toBe(null))
    await wait(5)
    expect([1, 2].map(phase)).toEqual(['skipped', 'skipped'])
    expect(text(`${cell(1)} .qwebr-cell-loading`)).toBe("R couldn't start")
    expect([1, 2].map((id) => $(`#qwebr-button-run-${id}`).disabled)).toEqual([true, true])
    expect(link('Run all cells').getAttribute('aria-disabled')).toBe('true')
    expect($(cell(1)).hasAttribute('data-starting')).toBe(false)
  })

  it('give up if a setup cell fails', async () => {
    await load({}, { context: 'setup' })
    ctx.qwebrRunSetupCell = async () => { throw new Error('no') }
    press(1)
    loaded.resolve()
    await vi.waitFor(() => expect(phase(1)).toBe('skipped'))
    expect($('#qwebr-button-run-1').disabled).toBe(true)
    expect(ran).toEqual([])
  })

  it('leave the other cells free while one of them runs', async () => {
    await load({}, {})
    loaded.resolve()
    await wait(5)
    press(1)
    await wait()
    expect([1, 2].map((id) => $(`#qwebr-button-run-${id}`).disabled)).toEqual([true, false])
    press(2)
    expect([phase(2), activity(2)]).toEqual(['queued', 'Queued'])
    await vi.waitFor(() => expect(phase(2)).toBe('done'))
    expect(ran).toEqual(['code 1', 'code 2'])
  })
})
