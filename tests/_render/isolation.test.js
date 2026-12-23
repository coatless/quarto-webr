import { describe, it, expect, afterEach } from 'vitest'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'

const MARK = '<meta name="quarto-isolation"'

describe('webr.cross-origin-isolation', () => {
  let folder

  // Other tests render into the fixtures' own folder at the same time, and
  // leave the service worker's file there.
  const render = (name) => {
    folder = mkdtempSync(path.join(tmpdir(), 'qwebr-'))
    cpSync(`tests/_fixtures/${name}.qmd`, path.join(folder, 'page.qmd'))
    symlinkSync(path.resolve('_extensions'), path.join(folder, '_extensions'))
    const { stderr } = spawnSync('quarto', ['render', 'page.qmd', '--to', 'html'], { cwd: folder, encoding: 'utf8' })
    return {
      html: readFileSync(path.join(folder, 'page.html'), 'utf8'),
      hasWorker: existsSync(path.join(folder, 'qwebr-isolation-worker.js')),
      stderr,
    }
  }

  afterEach(() => rmSync(folder, { recursive: true, force: true }))

  it('by default marks the page and puts the service worker beside it', () => {
    const { html, hasWorker } = render('basic-cell')
    const mark = html.indexOf(`${MARK} content="auto">`)
    expect(mark).toBeGreaterThan(0)
    expect(mark, 'the service worker reads the page up to the mark').toBeLessThan(html.indexOf('.qwebr-interactive-area'))
    expect(html).toContain('globalThis.qwebrIsolationWorker = "./qwebr-isolation-worker.js"')
    expect(hasWorker).toBe(true)
  })

  it('true says so in the mark, whatever the channel', () => {
    expect(render('isolation-true').html).toContain(`${MARK} content="true">`)
  })

  // Isolation would switch R from the channel its author chose to another.
  it.each(['isolation-false', 'isolation-one-file', 'isolation-post-message'])('%s has neither the mark nor the file', (name) => {
    const { html, hasWorker } = render(name)
    expect(html).not.toContain(MARK)
    expect(html).toContain('globalThis.qwebrIsolationWorker = null')
    expect(hasWorker).toBe(false)
  })

  // Quarto would embed the icons in a form that browsers can't read.
  it('a page that is a single file links to the icons', () => {
    const { html } = render('isolation-one-file')
    expect(html).toMatch(/<link [^>]*href="https:[^"]*font-awesome[^"]*all\.min\.css"/)
    expect(html).not.toContain('@font-face{font-family:"Font Awesome')
  })

  it('warns about an unknown value and goes on with auto', () => {
    const { html, stderr } = render('isolation-unknown')
    expect(stderr).toContain('cross-origin-isolation: maybe')
    expect(html).toContain(`${MARK} content="auto">`)
  })
})
