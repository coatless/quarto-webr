import { test, expect } from '@playwright/test'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { startServer } from '../_harness/serve.js'
import { renderFixture } from '../_harness/render.js'

// A host that sends no isolation headers, like GitHub Pages
let server
let baseURL

test.beforeAll(async () => {
  for (const name of ['stop', 'embed', 'isolation-false', 'isolation-one-file']) renderFixture(name)
  renderFixture('slides', 'revealjs')
  const started = await startServer(path.resolve('tests/_fixtures'), { isolated: false })
  server = started.server
  baseURL = `http://127.0.0.1:${started.port}`
})

test.afterAll(() => server.close())

const isolated = (page) => page.evaluate(() => globalThis.crossOriginIsolated)
const cameFrom = (page) => page.evaluate(() => performance.getEntriesByType('navigation')[0].type)

async function open(page, name) {
  await page.goto(`${baseURL}/${name}.html`)
  await expect(page.locator('.qwebr-button-run').first()).toBeEnabled()
}

test('Stop keeps the variables, after one reload on the first visit', async ({ page }) => {
  await open(page, 'stop')
  expect(await isolated(page)).toBe(true)
  expect(await cameFrom(page)).toBe('reload')

  const status = (id) => page.locator(`#qwebr-cell-status-${id}`)
  await page.locator('#qwebr-button-run-2').click()
  await expect(status(2)).toHaveText(/^Done/)
  await page.locator('#qwebr-button-run-3').click()
  await page.locator('#qwebr-button-stop-3').click()
  await expect(status(3)).toHaveText('Stopped', { timeout: 3000 })
  await page.locator('#qwebr-button-run-4').click()
  await expect(page.locator('#qwebr-output-code-area-4')).toHaveText('[1] 1 1')

  await open(page, 'stop')
  expect(await isolated(page)).toBe(true)
  expect(await cameFrom(page), 'the second visit needs no reload').toBe('navigate')

  await open(page, 'isolation-false')
  expect(await isolated(page), 'this one turns it off').toBe(false)
})

test('a page that embeds another one is left alone, so the embedded page loads', async ({ page }) => {
  await open(page, 'embed')
  expect(await isolated(page)).toBe(false)
  expect(await cameFrom(page)).toBe('navigate')
  await expect(page.frameLocator('#embedded').locator('h1')).toBeVisible()
})

test('the speaker view of an isolated deck shows its slides', async ({ page }) => {
  await open(page, 'slides')
  expect(await isolated(page)).toBe(true)
  const [notes] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('s')])
  await expect(notes.frameLocator('#current-slide iframe').locator('.reveal .slides')).toBeAttached()
})

test('a document opened from disk runs R', { tag: '@every-browser' }, async ({ page }) => {
  await page.goto(pathToFileURL(path.resolve('tests/_fixtures/isolation-one-file.html')).href)
  await page.locator('#qwebr-button-run-1').click()
  await expect(page.locator('#qwebr-output-code-area-1')).toHaveText('[1] 2')
})
