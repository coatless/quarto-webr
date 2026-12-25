import { test, expect } from '@playwright/test'
import path from 'node:path'
import { startServer } from '../_harness/serve.js'
import { renderFixture } from '../_harness/render.js'

let server
let baseURL

test.beforeAll(async () => {
  renderFixture('basic-cell')
  renderFixture('run-all')
  renderFixture('output-order')
  renderFixture('variables')
  renderFixture('environments')
  renderFixture('data-frames')
  renderFixture('early-runs')
  renderFixture('exercise')
  renderFixture('slides', 'revealjs')
  renderFixture('slide-plots', 'revealjs')
  renderFixture('dashboard', 'dashboard')
  renderFixture('meta-base-url')
  renderFixture('load-on-demand')
  renderFixture('load-on-demand-auto')
  renderFixture('load-on-demand-autorun')
  const started = await startServer(path.resolve('tests/_fixtures'))
  server = started.server
  // The server binds 127.0.0.1, so address it directly: `localhost` can resolve
  // to ::1 first and fail to connect.
  baseURL = `http://127.0.0.1:${started.port}`
})

/** Wait for R. Cells can be run before that, but then they wait. */
const ready = (page) => expect(page.locator('.qwebr-panel > h2')).toHaveAttribute('data-phase', 'ready')

test.afterAll(async () => {
  await new Promise((resolve) => server.close(resolve))
})

test('webR boots and executes a cell', async ({ page }) => {
  await page.goto(`${baseURL}/basic-cell.html`)

  // Readers don't have to wait until webR has booted. The cell does.
  await page.locator('#qwebr-button-run-1').click()

  await expect(page.locator('#qwebr-output-code-area-1')).toContainText('[1] 2', {
    timeout: 60000,
  })
})

test('cells that a reader starts early wait for R, and for what the page runs by itself', async ({ page }) => {
  let letGo
  const readerIsDone = new Promise((resolve) => { letGo = resolve })
  await page.route('**/webr.mjs', async (route) => { await readerIsDone; await route.continue() })
  await page.goto(`${baseURL}/early-runs.html`)
  for (const cell of [1, 4]) await page.locator(`#qwebr-button-run-${cell}`).click()
  await expect(page.locator('.qwebr-panel-status')).toHaveText('Loading R… 3 waiting')
  await expect(page.locator('#qwebr-interactive-area-1 .qwebr-activity-message')).toHaveText('Loading R… Runs when ready.')
  await page.locator('#qwebr-button-stop-4').click()
  await expect(page.locator('#qwebr-cell-status-4')).toHaveText('Not run', { timeout: 1000 })
  letGo()
  await expect(page.locator('#qwebr-output-code-area-1')).toHaveText('[1] "setup"        "autorun"      "the reader\'s"')
  await expect(page.locator('#qwebr-interactive-area-3 .qwebr-run-number')).toHaveText('Run [1]')
  await expect(page.locator('#qwebr-output-code-area-4')).toHaveText('')
})

test.describe('with load-on-demand', () => {
  /** Count what the page fetches of webR. */
  const watchDownloads = (page) => {
    const seen = []
    page.on('request', (request) => { if (/webr\.mjs|R\.wasm/.test(request.url())) seen.push(request.url()) })
    return seen
  }
  const waits = async (page) => {
    await expect(page.locator('.qwebr-panel > h2')).toHaveAttribute('data-phase', 'idle')
    await expect(page.locator('.qwebr-panel-status')).toHaveText('Loads when you run code')
  }

  test('R loads with the first run, after which setup cells come first', async ({ page }) => {
    const downloads = watchDownloads(page)
    await page.goto(`${baseURL}/load-on-demand.html`)
    await waits(page)
    await expect(page.locator('#qwebr-interactive-area-2')).not.toHaveAttribute('data-starting')
    await page.waitForLoadState('networkidle')
    expect(downloads).toEqual([])
    // The setup cell has nothing to say yet, and later the cell that runs says it.
    const setup = page.locator('#qwebr-non-interactive-loading-container-1')
    await expect(setup).toBeHidden()

    await page.locator('#qwebr-button-run-2').click()
    await expect(page.locator('.qwebr-panel > h2')).toHaveAttribute('data-phase', 'starting')
    await expect(setup).toBeHidden()
    await expect(page.locator('#qwebr-output-code-area-2')).toHaveText('[1] 42')
    await ready(page)
    expect(downloads.length).toBeGreaterThan(0)
  })

  test('a click into the code is enough to load R', async ({ page }) => {
    await page.goto(`${baseURL}/load-on-demand.html`)
    await waits(page)
    await page.locator('#qwebr-editor-3 .view-lines').click()
    await ready(page)
    await expect(page.locator('#qwebr-output-code-area-3')).toHaveText('')
  })

  test('by default R waits while every cell is hidden', async ({ page }) => {
    await page.goto(`${baseURL}/load-on-demand-auto.html`)
    await waits(page)
    await page.evaluate(() => { document.getElementById('closed').hidden = false })
    await page.locator('#qwebr-button-run-1').click()
    await expect(page.locator('#qwebr-output-code-area-1')).toHaveText('[1] 2')
  })

  test("R doesn't wait on a page with a cell that runs by itself", async ({ page }) => {
    await page.goto(`${baseURL}/load-on-demand-autorun.html`)
    await expect(page.locator('#qwebr-output-code-area-1')).toHaveText('[1] 2')
  })
})

test('the status indicator reaches ready', async ({ page }) => {
  await page.goto(`${baseURL}/basic-cell.html`)
  await expect(page.locator('#qwebr-status-message-text')).toHaveText(/Ready/, {
    timeout: 120000,
  })
})

test('Run all stops at an error, on a page that is always dark', async ({ page }) => {
  await page.goto(`${baseURL}/run-all.html`)
  const runAll = page.getByRole('button', { name: 'Run all cells' })
  await expect(runAll).not.toHaveAttribute('aria-disabled', 'true', { timeout: 120000 })
  await runAll.click()

  await expect(page.locator('.qwebr-panel-note')).toHaveText('Stopped at an error in fails')
  await expect(page.locator('#qwebr-output-code-area-1')).toContainText('[1] 42')
  await expect(page.locator('#qwebr-output-code-area-2')).toContainText('Error: boom')
  await expect(page.locator('#qwebr-output-code-area-3')).toHaveText('')
  await expect(page.locator('#TOC .qwebr-toc-mark')).toHaveCount(3)
  await expect(page.locator('#TOC a[href="#never-runs"] .qwebr-toc-mark')).toHaveAttribute('aria-label', 'Not run yet')
  await expect(page.locator('#TOC a[href="#fails"] .qwebr-toc-mark')).toHaveAttribute('aria-label', 'Error')

  // Dark text on a dark page can't be read.
  await expect(page.locator('.qwebr-output-code-stdout').first()).toHaveCSS('color', 'rgb(238, 238, 238)', { timeout: 5000 })

  await page.getByRole('button', { name: 'View history' }).click()
  const history = page.getByRole('dialog', { name: 'R history' })
  await expect(history.locator('.qwebr-history-label')).toHaveText(['works', 'fails'])
  await expect(history.locator('.qwebr-run-number')).toHaveText(['Run [1]', 'Run [2]'])
  await expect(history.locator('.qwebr-cell-status')).toHaveText([/^Done in /, 'Error'])
  await expect(history.locator('.qwebr-code-comment')).toHaveText('# a comment')
  await page.keyboard.press('Escape')
  await expect(history).toBeHidden()
})

test('slides have the links and a mark for each cell in the menu, and a history window in their fonts', async ({ page }) => {
  await page.goto(`${baseURL}/slides.html`)
  await expect(page.locator('[data-panel="Slides"] .qwebr-toc-mark').first()).toHaveAttribute('data-phase', 'idle')
  await expect(page.locator('#qwebr-status-message-text')).toHaveText('R is ready', { timeout: 120000 })
  await page.locator('#qwebr-run-all').evaluate((link) => link.click())
  await expect(page.locator('#qwebr-output-code-area-1')).toContainText('[1] 2')

  await page.locator('#qwebrRHistoryButton').evaluate((link) => link.click())
  const dialog = page.locator('#qwebr-history-dialog')
  const slideFont = await page.locator('.reveal').evaluate((node) => getComputedStyle(node).fontFamily)
  await expect(dialog.locator('h2')).toHaveCSS('font-family', slideFont, { timeout: 5000 })
  await expect(dialog.locator('pre')).toHaveCSS('font-family', /mono/i, { timeout: 5000 })
  expect(await page.locator('.qwebr-icon').evaluateAll((icons) => icons.filter((icon) => !getComputedStyle(icon).maskImage.startsWith('url')).map((icon) => icon.dataset.icon)), 'every icon has a shape').toEqual([])
})

test('every slide says what R is doing until it is ready', async ({ page }) => {
  let download
  const held = new Promise((resolve) => { download = resolve })
  await page.route('**/webr.mjs', async (route) => {
    await held
    await route.continue()
  })
  await page.goto(`${baseURL}/slides.html`, { waitUntil: 'commit' })
  await page.waitForFunction(() => globalThis.Reveal?.isReady?.())
  const message = page.locator('.qwebr-toast')
  for (const slide of [0, 1]) {
    await page.evaluate((index) => globalThis.Reveal.slide(index), slide)
    await expect(message).toContainText('Loading R…')
    await expect(message).toBeInViewport({ ratio: 1 })
  }
  download()
  await expect(message).toContainText('R is ready', { timeout: 120000 })

  await message.getByRole('button', { name: 'menu under Tools' }).click()
  await expect(page.locator('#qwebr-restart')).toBeInViewport({ ratio: 1 })
  await expect(message).toBeHidden()
})

test('every plot can be downloaded, and none covers the next cell of a dashboard', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 700 })
  await page.goto(`${baseURL}/dashboard.html`)
  const run = page.locator('.qwebr-button-run')
  await expect(run.first()).toBeEnabled({ timeout: 120000 })
  await run.first().click()
  await expect(page.locator('.qwebr-cell-status').first()).toHaveText(/^Done in /)

  const plots = page.locator('.qwebr-canvas-image-plot')
  await expect(plots).toHaveCount(2, { timeout: 5000 })
  await plots.nth(1).hover()
  const download = page.waitForEvent('download')
  await plots.nth(1).getByRole('button', { name: 'Download image' }).click()
  expect((await download).suggestedFilename()).toBe('two-plots-2.png')

  const bottom = (box) => box.y + box.height
  expect((await page.locator('#qwebr-interactive-area-2').boundingBox()).y)
    .toBeGreaterThanOrEqual(bottom(await plots.nth(1).boundingBox()))
})

test('a phone shows the whole error and all of a plot', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 })
  await page.goto(`${baseURL}/dashboard.html`)
  const run = page.locator('.qwebr-button-run')
  for (const cell of [0, 1]) {
    await expect(run.nth(cell)).toBeEnabled({ timeout: 120000 })
    await run.nth(cell).click()
  }
  const error = page.locator('.qwebr-output-error pre')
  await expect(error).toContainText('of a phone')
  expect(await error.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0)
  const plot = await page.locator('.qwebr-canvas-image-plot').first().boundingBox()
  expect(plot.x + plot.width).toBeLessThanOrEqual(390)
  // A note is calmer than an error.
  await expect(page.locator('.qwebr-output-code-message')).not.toHaveCSS('color', await error.evaluate((node) => getComputedStyle(node).color), { timeout: 5000 })
})

test('a cell shows its text, plots and widgets in the order of the code', async ({ page }) => {
  await page.goto(`${baseURL}/output-order.html`)
  await ready(page)
  /** What a cell shows from top to bottom. */
  const shown = async (id) => {
    await page.locator(`#qwebr-button-run-${id}`).click()
    await expect(page.locator(`#qwebr-cell-status-${id}`)).toHaveText(/Done|Error/)
    return page.locator(`#qwebr-interactive-area-${id} :is(.qwebr-output-code-area code, .qwebr-canvas-image-plot canvas, iframe)`).evaluateAll((nodes) => nodes
      .map((node) => ({ CANVAS: '(plot)', IFRAME: '(widget)' })[node.tagName] ?? node.textContent.trim()).filter(Boolean))
  }

  const model = await shown(1)
  expect(model.slice(0, 4)).toEqual(['[1] "Hi"', '(plot)', 'Call:', 'lm(formula = mpg ~ wt, data = mtcars)'])
  expect(model.at(-5)).toMatch(/^F-statistic/)
  expect(model.slice(-4)).toEqual(Array(4).fill('(plot)'))

  expect(await shown(2)).toEqual(['[1] 1', '(plot)', '[1] 2', '(plot)', '(plot)', 'Kept 1 line', '(plot)', 'Warning in eval(ei, envir) : careful', '(plot)', '(widget)', 'Hooks: 1 1', 'Error: boom'])
  // Only the hooks of the current run are there, and nothing among the variables.
  expect(await shown(3)).toEqual(['Hooks: 1 1 file i model text'])
})

test('output that is HTML becomes part of the page', async ({ page }) => {
  await page.goto(`${baseURL}/output-order.html`)
  await ready(page)
  await page.locator('#qwebr-button-run-4').click()
  await expect(page.locator('#qwebr-cell-status-4')).toHaveText(/Done/)
  const output = page.locator('#qwebr-interactive-area-4 .qwebr-output-code-area')
  // Lines that belong together stay together, and look like the text of the page.
  await expect(output.locator('ul > li')).toHaveText(['one', 'two'])
  const font = (locator) => locator.evaluate((node) => getComputedStyle(node).fontFamily)
  expect(await font(output.locator('em'))).toBe(await font(page.locator('body')))
  // Messages are still text, at their place in the output.
  await expect(output.locator('pre')).toHaveText('Not <b>bold</b>')
  expect(await output.locator('ul, pre, p').evaluateAll((nodes) => nodes.map((node) => node.tagName))).toEqual(['UL', 'PRE', 'P'])
})

test('a stuck download of webR is started again', async ({ browser }) => {
  // Playwright doesn't see what goes through a service worker.
  const page = await browser.newPage({ serviceWorkers: 'block' })
  let requests = 0
  await page.route('**/R.wasm', (route) => {
    requests += 1
    if (requests > 1) route.continue()
  })
  await page.addInitScript(() => { globalThis.qwebrPatience = 3000 })
  await page.goto(`${baseURL}/basic-cell.html`)
  await expect(page.locator('#qwebr-status-message-text')).toHaveText(/The connection seems slow/)
  await ready(page)
  // The one that got stuck, the one over another connection, and the one that made it
  expect(requests).toBeGreaterThanOrEqual(3)
  await page.locator('#qwebr-button-run-1').click()
  await expect(page.locator('#qwebr-output-code-area-1')).toContainText('[1] 2')
  await page.close()
})

test('cells show and run their code without the editor', async ({ browser }) => {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  await page.route(/monaco-editor/, (route) => route.abort())
  await page.goto(`${baseURL}/basic-cell.html`)
  await expect(page.locator('#qwebr-editor-1')).toHaveText('1 + 1')
  await page.locator('#qwebr-button-run-1').click()
  await expect(page.locator('#qwebr-output-code-area-1')).toContainText('[1] 2')
  await page.close()
})

test('all of webR comes from the address in the document', async ({ browser }) => {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  const own = []
  // This page asks for a copy of webR on another server.
  await page.route('https://cdn.example.test/webr-mirror/**', (route) => {
    const file = route.request().url().split('/webr-mirror/')[1]
    own.push(file)
    // Routes don't see where a redirect leads.
    return route.fulfill({ status: 302, headers: { location: `https://webr.r-wasm.org/v0.6.1/${file}`, 'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin' } })
  })
  const others = []
  await page.route('https://webr.r-wasm.org/**', (route) => { others.push(route.request().url()); return route.abort() })
  await page.goto(`${baseURL}/meta-base-url.html`)
  await ready(page)
  expect(own).toEqual(expect.arrayContaining(['webr.mjs', 'webr-worker.js', 'R.wasm']))
  expect(others).toEqual([])
  await page.close()
})

test('data frames show as tables where the document or the cell says so', async ({ page }) => {
  await page.goto(`${baseURL}/data-frames.html`)
  await ready(page)
  const output = (id) => page.locator(`#qwebr-output-code-area-${id}`)
  for (const id of [1, 2, 3]) await page.locator(`#qwebr-button-run-${id}`).click()

  await expect(output(1)).toHaveText(/^Cars[\s\S]*Mazda RX4[\s\S]*Rows 1 to 10 of 32[\s\S]*Done$/)
  await expect(output(1).locator('tbody tr')).toHaveCount(10)
  await output(1).getByRole('button', { name: 'Next rows' }).click()
  await expect(output(1).locator('tbody th').first()).toHaveText('Merc 280C')
  await expect(output(2).locator('table')).toHaveText(/^mpgcyldisp\s*Mazda RX4/)

  // Every other row has a stripe, row names included, and authors choose the colors.
  await page.addStyleTag({ content: 'html body { --qwebr-table-header-bg: rgb(1, 2, 3); --qwebr-table-stripe: rgb(4, 5, 6) }' })
  await expect(output(2).locator('thead th').first()).toHaveCSS('background-color', 'rgb(1, 2, 3)')
  await expect(output(2).locator('tbody th').nth(0)).toHaveCSS('background-image', 'none')
  await expect(output(2).locator('tbody th').nth(1)).toHaveCSS('background-image', /rgb\(4, 5, 6\)/)
  await expect(output(3)).toHaveText(/^\s*a\s+1 1$/)
})

test('the variables follow the cells, and data frames open', async ({ page }) => {
  await page.goto(`${baseURL}/variables.html`)
  const run = async (id) => {
    await page.locator(`#qwebr-button-run-${id}`).click()
    await expect(page.locator(`#qwebr-cell-status-${id}`)).toHaveText(/^Done/)
  }
  await ready(page)
  await run(1)
  await page.getByRole('button', { name: 'View variables' }).click()
  const dialog = page.getByRole('dialog', { name: 'R variables' })
  const rows = dialog.locator('tbody tr')
  await expect(rows).toHaveText([
    /^carsdata\.frame256 rows × 3 columns$/, /^fitlmlm\(formula = mpg ~ cyl, data = cars\)$/, /^greetfunction\(name, loud = FALSE\)$/, /^pricesnumeric3, 5\.25, 8$/,
  ])

  await dialog.getByRole('button', { name: 'View cars' }).click()
  const table = page.getByRole('dialog', { name: /^cars data\.frame, 256 rows/ })
  await expect(table.locator('thead th')).toHaveText(['', 'mpgnumeric', 'cylnumeric', 'dispnumeric'])
  await expect(table.locator('tbody tr').first()).toHaveText('Mazda RX421.06160.0')
  const sort = table.getByRole('button', { name: 'Sort by mpg' })
  await sort.click()
  await expect(table.locator('tbody tr').first()).toHaveText(/^Cadillac Fleetwood10\.4/)
  await sort.click()
  await expect(table.locator('tbody tr').first()).toHaveText(/^Toyota Corolla33\.9/)
  const code = table.getByRole('button', { name: 'Copy code' })
  await table.getByRole('button', { name: 'Select mpg' }).click()
  await expect(code).toHaveAttribute('title', /sort\(cars\$mpg, decreasing = TRUE\)/)
  await table.locator('tbody tr').first().locator('td').nth(1).click()
  await expect(code).toHaveAttribute('title', /cars\["Toyota Corolla", "cyl"\]/)
  await table.getByRole('button', { name: 'Next rows' }).click()
  await expect(table.locator('.qwebr-table-position')).toHaveText('Rows 101 to 200 of 256')

  // A model is a list, and what is in it opens too.
  await page.keyboard.press('Escape')
  await dialog.getByRole('button', { name: 'View fit' }).click()
  await expect(page.locator('.qwebr-dialog h2')).toHaveText('fit lm, 12 items')
  await expect(page.locator('.qwebr-dialog tbody tr').first()).toHaveText(/^coefficientsnumeric\(Intercept\) = 37\.\d+, cyl = -2\.\d+$/)
  await page.getByRole('button', { name: 'View model' }).click()
  await expect(page.locator('.qwebr-dialog h2')).toHaveText('fit$model data.frame, 256 rows × 2 columns')
  await page.getByRole('button', { name: 'Back to fit' }).click()
  await page.getByRole('button', { name: 'View residuals' }).click()
  await expect(page.locator('.qwebr-dialog h2')).toHaveText('fit$residuals numeric, 256 values')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await dialog.getByRole('button', { name: 'View cars' }).click()

  // The page behind the window still works, here through its own code.
  await page.evaluate(() => document.querySelector('#qwebr-button-run-2').click())
  await expect(page.locator('.qwebr-dialog h2')).toHaveText('cars data.frame, 2 rows × 3 columns')
  await page.keyboard.press('Escape')
  await expect(rows.last()).toHaveText('pricesnumeric6, 10.5, 16')
  await page.keyboard.press('Escape')
  await expect(page.locator('.qwebr-dialog')).toHaveCount(0)
})

test('buttons stay inside narrow cells', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 })
  await page.goto(`${baseURL}/environments.html`)
  await ready(page)
  const cells = page.locator('.qwebr-interactive-area')
  const tagged = cells.nth(1)
  for (const cell of [cells.first(), tagged]) {
    await cell.locator('.qwebr-button-run').click()
    await expect(cell.locator('.qwebr-cell-status')).toHaveText(/Done/)
  }
  await tagged.locator('.view-line').last().click()
  await page.keyboard.type(' # changed')
  const reset = tagged.locator('.qwebr-button-reset')
  await expect(reset.locator('span')).toBeVisible()
  // As long as they get.
  await tagged.evaluate((cell) => {
    cell.querySelector('.qwebr-run-number').lastChild.data = '[128]'
    cell.querySelector('.qwebr-cell-status').lastChild.data = '1 min 12 s'
  })
  const header = () => tagged.locator('.qwebr-editor-toolbar').evaluate((toolbar) => {
    const edge = toolbar.getBoundingClientRect().right
    const status = toolbar.querySelector('.qwebr-cell-status')
    const time = document.createRange()
    time.selectNodeContents(status.lastChild)
    const [text, room] = [time.getBoundingClientRect(), status.getBoundingClientRect()]
    return {
      beyondTheEdge: [...toolbar.querySelectorAll('button')].filter((button) => button.getBoundingClientRect().right > edge).map((button) => button.id),
      time: text.top >= room.bottom ? 'left out' : text.right <= room.right + 1 ? 'shown' : 'cut off',
      rows: new Set([...toolbar.querySelectorAll('button')].filter((button) => button.offsetWidth).map((button) => Math.round(button.getBoundingClientRect().bottom / 8))).size,
    }
  })
  expect(await header()).toEqual({ beyondTheEdge: [], time: 'shown', rows: 1 })
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await header(), `${width} pixels`).toEqual({ beyondTheEdge: [], time: 'left out', rows: 1 })
    await expect(reset.locator('span')).toBeHidden()
    await expect(tagged.getByRole('button', { name: 'Reset code' })).toBeVisible()
  }
})

test('cells keep their variables to those that name the same environment', async ({ page }) => {
  await page.goto(`${baseURL}/environments.html`)
  const run = async (id) => {
    await page.locator(`#qwebr-button-run-${id}`).click()
    await expect(page.locator(`#qwebr-cell-status-${id}`)).toHaveText(/^(Done|Error)/)
  }
  const cell = (id) => page.locator(`#qwebr-interactive-area-${id}`)
  const list = (id) => cell(id).getByRole('group', { name: 'Variables in ' })
  const output = (id) => page.locator(`#qwebr-output-code-area-${id}`)
  await ready(page)
  await expect(page.locator('.qwebr-button-envir')).toHaveText(['', '', ''])
  await cell(4).getByRole('button', { name: 'Environment exercise-1' }).click()
  await expect(list(4)).toContainText('In exercise-1')
  await expect(list(4).locator('tbody tr')).toHaveText(['openingnumeric10'])
  await run(2)
  await expect(list(4)).toContainText('Also available: x')
  await run(3)
  await expect(list(4).locator('tbody tr')).toHaveText(['openingnumeric10', 'show_itfunction()', 'xnumeric11'])
  await expect(list(4)).not.toContainText('Also available')
  await run(4)
  await expect(output(4)).toHaveText('[1] 11')
  await run(5)
  await expect(output(5)).toHaveText('[1] 1 0')
  await run(6)
  await expect(output(6)).toContainText("object 'x' not found")

  await page.getByRole('button', { name: 'View variables' }).click()
  await expect(page.getByRole('dialog', { name: 'R variables' }).locator('tbody tr')).toHaveText([
    'global', 'xnumeric1', 'exercise-1', 'openingnumeric10', 'show_itfunction()', 'xnumeric11',
  ])
})

test('an exercise has hints and a solution, and starts over with every run', async ({ page }) => {
  await page.goto(`${baseURL}/exercise.html`)
  const cell = page.locator('#qwebr-interactive-area-2')
  const run = async (id) => {
    await page.locator(`#qwebr-button-run-${id}`).click()
    await expect(page.locator(`#qwebr-cell-status-${id}`)).toHaveText(/^Done/)
  }
  await expect(page.locator('.qwebr-help-source')).toHaveCount(0)
  await cell.getByRole('button', { name: 'Hint', exact: true }).click()
  await expect(cell.getByRole('group', { name: 'Hint 1 of 2' })).toContainText('Which function adds up a vector?')
  await cell.getByRole('button', { name: 'Next hint' }).click()
  await expect(cell.getByRole('group', { name: 'Hint 2 of 2' })).toContainText('total <- sum(...)')
  await cell.getByRole('button', { name: 'Close the hint' }).click()
  await cell.getByRole('button', { name: 'Solution' }).click()
  await expect(cell.getByRole('group', { name: 'Solution' })).toContainText('total <- sum(c(prices, 8))')

  await ready(page)
  await run(1)
  for (let i = 0; i < 2; i += 1) {
    await run(2)
    await expect(page.locator('#qwebr-output-code-area-2')).toHaveText('[1] 3 5 8')
  }
})

test('the history puts earlier code back into its cell', async ({ page }) => {
  await page.goto(`${baseURL}/basic-cell.html`)
  const cell = page.locator('.qwebr-interactive-area').first()
  const code = cell.locator('.view-lines')
  await expect(code).toHaveText(/1.\+.1/)
  await cell.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(cell).toHaveAttribute('data-phase', 'done', { timeout: 90_000 })
  await code.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('2 * 3')
  await page.getByRole('button', { name: 'View history' }).click()
  await page.getByRole('button', { name: 'Reuse the code of run 1' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(code).toHaveText(/1.\+.1/)
  await page.keyboard.press('ControlOrMeta+Z')
  await expect(code).toHaveText(/2.\*.3/)
})

test('edits survive a reload until Reset', async ({ page }) => {
  const cell = page.locator('#qwebr-interactive-area-1')
  const visit = async () => {
    await page.goto(`${baseURL}/exercise.html`)
    await expect(cell.locator('.view-line').first()).toBeVisible()
  }
  await visit()
  await cell.locator('.view-line').first().click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('prices <- 40')
  await visit()
  await expect(cell.locator('.qwebr-cell-status')).toHaveText('Showing your saved edits')
  await expect(cell.locator('.view-line')).toHaveText('prices <- 40')
  await cell.getByRole('button', { name: 'Reset code' }).click()
  await expect(cell.locator('.qwebr-cell-status')).toHaveText('')
  await visit()
  await expect(cell.locator('.view-line').first()).not.toHaveText('prices <- 40')
  await expect(cell.getByRole('button', { name: 'Reset code' })).toBeHidden()
})

test('Check compares an answer with the solution', async ({ page }) => {
  await page.goto(`${baseURL}/exercise.html`)
  await ready(page)
  await page.locator('#qwebr-button-run-1').click()
  await expect(page.locator('#qwebr-cell-status-1')).toHaveText(/^Done/)
  const check = async (id, code, verdict) => {
    const cell = page.locator(`#qwebr-interactive-area-${id}`)
    await page.evaluate(([n, text]) => qwebrEditorInstances[n].setValue(text), [id, code])
    await cell.getByRole('button', { name: 'Check' }).click()
    await expect(cell.locator('.qwebr-verdict')).toHaveText(verdict)
  }
  await check(2, 'prices', 'Not yet. Your answer has 2 values, but it should have 1 value.')
  await check(2, 'total <- 0; for (p in c(prices, 8)) total <- total + p; plot(prices); total', 'Correct!')
  await expect(page.locator('#qwebr-interactive-area-2 .qwebr-canvas-image-plot')).toHaveCount(1)
  await check(2, '0', 'Not yet. That is nothing: add up prices.')
  await check(5, 'one <- function() { plot(1); 1 }; one()', 'Correct!')
  await check(8, 'twice <- function(x) x', 'Not yet. Try twice(2).')
  await check(8, 'twice <- function(x) x + x', 'Correct! Twice as much.')
  // A solution that takes back what the reader sees would be worse than none.
  await page.locator('#qwebr-button-run-1').click()
  await expect(page.locator('#qwebr-output-code-area-1')).toHaveText('')
  await expect(page.locator('#qwebr-button-check-9')).toHaveCount(0)
})

test('an exercise starts from its setup', async ({ page }) => {
  await page.goto(`${baseURL}/exercise.html`)
  const cell = page.locator('#qwebr-interactive-area-10')
  await ready(page)
  await cell.getByRole('button', { name: 'Environment ex05' }).click()
  await expect(cell.locator('.qwebr-cell-variables')).toContainText('Some are ready for you once you run the code.')
  for (let i = 0; i < 2; i += 1) {
    await page.locator('#qwebr-button-run-10').click()
    await expect(page.locator('#qwebr-output-code-area-10')).toHaveText('[1] 8')
  }
  await expect(cell.locator('.qwebr-cell-variables')).toContainText('stock')
  await cell.getByRole('button', { name: 'Check' }).click()
  await expect(cell.locator('.qwebr-verdict')).toHaveText("Not yet. Your answer doesn't match the solution.")
  await page.evaluate(() => qwebrEditorInstances[10].setValue('stock["cake"] <- 6\ntotal()'))
  await cell.getByRole('button', { name: 'Check' }).click()
  await expect(cell.locator('.qwebr-verdict')).toHaveText('Correct!')
})

test('an exercise goes on where another one ends', async ({ page }) => {
  await page.goto(`${baseURL}/exercise.html`)
  await page.locator('#qwebr-button-run-11').click({ timeout: 120000 })
  await expect(page.locator('#qwebr-output-code-area-11')).toHaveText(/tea cake\s+3 {4}6/)
  await expect(page.locator('#qwebr-cell-status-10'), 'nobody ran that one').toHaveText('')
})

test('a button looks the same after a tap', async ({ browser }) => {
  const phone = await browser.newContext({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true })
  const page = await phone.newPage()
  await page.goto(`${baseURL}/exercise.html`)
  await ready(page)
  for (const button of [page.locator('.qwebr-button-run').first(), page.locator('.qwebr-button-check').first()]) {
    const look = () => button.evaluate((each) => {
      const { backgroundColor, borderColor } = getComputedStyle(each)
      return each.disabled ? 'disabled' : `${backgroundColor}, ${borderColor}`
    })
    const before = await look()
    await button.tap()
    await expect.poll(look, { timeout: 20000 }).toBe(before)
  }
  await phone.close()
})

test('suggestions show while typing, and in full around a line of code', async ({ page }) => {
  await page.goto(`${baseURL}/exercise.html`)
  await ready(page)
  const cell = page.locator('#qwebr-interactive-area-1')
  await cell.locator('.view-line').last().click()
  await page.keyboard.press('End')
  await page.keyboard.type(', suggest_a, suggest_b, suggest_c, sugg')
  const list = cell.locator('.suggest-widget.visible')
  await expect(list.locator('.monaco-list-row')).toHaveCount(3, { timeout: 10000 })
  // Where the list is, and which of its rows are on top there.
  const look = () => list.evaluate((each) => [Math.round(each.getBoundingClientRect().top), ...[...each.querySelectorAll('.monaco-list-row')].map((row) => {
    const { left, top, width, height } = row.getBoundingClientRect()
    return row.contains(document.elementFromPoint(left + width / 3, top + height / 2))
  })])
  await expect.poll(async () => {
    const before = await look()
    await page.waitForTimeout(300)
    const after = await look()
    return String(before) === String(after) && after.slice(1)
  }, { message: 'every row is in sight', timeout: 10000 }).toEqual([true, true, true])

  // The keys do what they do without the list, unless a suggestion adds to the word.
  const code = () => page.evaluate(() => globalThis.qwebrEditorInstances[1].getValue().split('\n').at(-1))
  await page.keyboard.type('est_b')
  await expect(list).toBeVisible()
  await page.keyboard.press('Enter')
  await page.keyboard.type('sugg')
  await expect(list).toBeVisible()
  expect(await code()).toBe('sugg')
  await page.keyboard.press('Shift+Enter')
  await expect(page.locator('#qwebr-cell-status-1')).toHaveText(/Done|Error/)
  await expect(list).toBeHidden({ timeout: 5000 })
  expect(await code()).toBe('sugg')
})

test.describe('on a slide', () => {
  /** Go to a slide, run its cell if it has a button, and tell where everything is, in the slide's own pixels. */
  const show = async (page, number, { run = true } = {}) => {
    await page.evaluate((index) => globalThis.Reveal.slide(index), number)
    const slide = page.locator('.slides section').nth(number)
    if (run) {
      await slide.locator('.qwebr-button-run').click()
      await expect(slide.locator('.qwebr-cell-status')).toHaveText(/Done|Error/)
    }
    // Slides move in.
    await page.waitForTimeout(900)
    return slide.evaluate((section) => {
      const scale = section.getBoundingClientRect().width / section.offsetWidth
      const top = (section.closest('.scroll-page') ?? document.querySelector('.slides')).getBoundingClientRect().top
      const at = (node) => {
        const box = node.getBoundingClientRect()
        return { left: box.left / scale, right: box.right / scale, top: (box.top - top) / scale, bottom: (box.bottom - top) / scale, width: box.width / scale }
      }
      const cell = section.querySelector('.qwebr-interactive-area, .qwebr-noninteractive-area')
      const text = cell.querySelector('.qwebr-output-code-area')
      return {
        top: at(section.querySelector('h2')).top,
        bottom: Math.max(...[...section.children].map((node) => at(node).bottom)),
        code: cell.querySelector('.qwebr-editor') && at(cell.querySelector('.qwebr-editor')),
        plots: [...cell.querySelectorAll('.qwebr-canvas-image-plot > canvas')].filter((plot) => plot.offsetWidth).map(at),
        scrolls: text.scrollHeight > text.clientHeight + 1,
      }
    })
  }
  const deckHeight = 700

  test('plots take the room next to the code, or share a row', async ({ page }) => {
    await page.setViewportSize({ width: 1050, height: 700 })
    await page.goto(`${baseURL}/slide-plots.html`)
    const message = page.locator('.qwebr-toast')
    await expect(message).toContainText('R is ready')

    // The message would cover the plot.
    const one = await show(page, 1)
    await expect(message).toBeHidden({ timeout: 1000 })
    expect(one.plots[0].left).toBeGreaterThanOrEqual(one.code.right)
    expect(one.plots[0].width).toBeGreaterThan(450)
    expect(one.bottom).toBeLessThanOrEqual(deckHeight)
    expect(await show(page, 1)).toEqual(one)

    // Without a plot, the code has the whole width again.
    await page.evaluate(() => globalThis.qwebrEditorInstances[1].setValue('fit'))
    expect((await show(page, 1)).code.width).toBeGreaterThan(900)

    const two = await show(page, 2)
    expect(two.plots.map(({ top }) => Math.round(top))).toEqual(Array(2).fill(Math.round(two.plots[0].top)))
    expect(two.plots[0].width).toBeGreaterThan(400)
    expect(two.bottom).toBeLessThanOrEqual(deckHeight)

    const hidden = await show(page, 6, { run: false })
    expect(hidden.plots).toHaveLength(2)
    expect(hidden.bottom).toBeLessThanOrEqual(deckHeight)

    const many = await show(page, 7)
    expect(many.plots).toHaveLength(1)
    expect(many.plots[0].width).toBeGreaterThan(450)
    expect(many.bottom).toBeLessThanOrEqual(deckHeight)
    const small = page.locator('.slides section').nth(7).getByRole('button', { name: /^Show plot/ })
    await expect(small).toHaveCount(4)
    await small.nth(2).click()
    await expect(small.nth(2)).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.slides section').nth(7).locator('.qwebr-canvas-image-plot > canvas:visible')).toHaveAttribute('aria-label', /3 from/)
  })

  test('long text scrolls in the cell, and nothing is left out', async ({ page }) => {
    await page.setViewportSize({ width: 1050, height: 700 })
    await page.goto(`${baseURL}/slide-plots.html`)
    await expect(page.locator('#qwebr-status-message-text')).toHaveText('R is ready')

    const long = await show(page, 3)
    expect(long.scrolls).toBe(true)
    expect(long.plots[0].width).toBeGreaterThan(350)
    expect(long.plots[0].bottom).toBeLessThanOrEqual(deckHeight)
    expect(long.bottom).toBeLessThanOrEqual(deckHeight)

    // The slide scrolls, so the plot can be as large as the author wants it.
    expect((await show(page, 4)).plots[0].width).toBeCloseTo(700, -1)

    const middle = await show(page, 5)
    expect(middle.plots[0].width).toBeGreaterThan(450)
    expect(middle.top).toBeGreaterThanOrEqual(0)
    expect(middle.bottom).toBeLessThanOrEqual(deckHeight)
  })

  test('a phone keeps plots large, as there is room below the slide', async ({ browser }) => {
    const phone = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true })
    const page = await phone.newPage()
    await page.goto(`${baseURL}/slide-plots.html`)
    await expect(page.locator('#qwebr-status-message-text')).toHaveText('R is ready')
    const one = await show(page, 1)
    expect(one.plots[0].width).toBeCloseTo(700, -1)
    const long = await show(page, 3)
    const pageHeight = await page.evaluate(() => innerHeight / globalThis.Reveal.getScale())
    expect(long.bottom).toBeLessThanOrEqual(pageHeight)
    await phone.close()
  })
})
