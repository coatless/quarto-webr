import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const FIXTURE_DIR = path.resolve('tests/_fixtures')

/** Render a fixture and return its HTML, and what Quarto said meanwhile. */
export function renderFixtureWithLog(name, format = 'html') {
  const { status, stdout, stderr } = spawnSync('quarto', ['render', `${name}.qmd`, '--to', format], {
    cwd: FIXTURE_DIR,
    encoding: 'utf8',
  })
  if (status !== 0) throw new Error(`quarto render ${name}.qmd failed:\n${stderr}`)
  return { html: readFileSync(path.join(FIXTURE_DIR, `${name}.html`), 'utf8'), log: `${stdout}\n${stderr}` }
}

/** Render a fixture and return its HTML. */
export function renderFixture(name, format = 'html') {
  return renderFixtureWithLog(name, format).html
}

/**
 * Replace concrete webR versions with a placeholder.
 * The release bot rewrites this string; asserting on it directly would fail
 * every automated version-bump PR.
 */
export function normalizeVersion(html) {
  return html.replace(/v\d+\.\d+\.\d+/g, 'vX.Y.Z')
}
