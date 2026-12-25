import { describe, it, expect, beforeAll } from 'vitest'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { renderFixture, renderFixtureWithLog } from '../_harness/render.js'

const FIXTURE_DIR = path.resolve('tests/_fixtures')

// The version the fixtures pin. Deliberately implausible as a real webR
// release so it can never collide with whatever the release bot writes into
// `baseVersionWebR`. Nothing here asserts the *embedded* version: that string
// is rewritten on every bump PR.
const PINNED_VERSION = '9.8.7'
const PINNED_BASE_URL = 'https://cdn.example.test/webr-mirror/'

// Every versioned webR base URL the document ended up pointing at.
const versionedBaseUrls = (html) => [
  ...new Set(html.match(/https:\/\/webr\.r-wasm\.org\/v\d+\.\d+\.\d+\//g) ?? []),
]

/**
 * Render a fixture and hand back stderr alongside the HTML.
 * `renderFixture` swallows stderr, and the both-options-set warning is only
 * observable there, so this one path needs its own runner.
 */
function renderCapturingStderr(name) {
  const result = spawnSync('quarto', ['render', `${name}.qmd`, '--to', 'html'], {
    cwd: FIXTURE_DIR,
    encoding: 'utf8',
  })
  if (result.status !== 0) {
    throw new Error(`quarto render ${name}.qmd failed:\n${result.stderr}`)
  }
  return {
    html: readFileSync(path.join(FIXTURE_DIR, `${name}.html`), 'utf8'),
    stderr: result.stderr,
  }
}

describe('webr.version', () => {
  let html
  beforeAll(() => {
    html = renderFixture('meta-version')
  })

  it('loads webR from the version named in the document', () => {
    expect(html).toContain(`"baseUrl": "https://webr.r-wasm.org/v${PINNED_VERSION}/"`)
  })

  it('replaces the embedded version rather than adding to it', () => {
    expect(versionedBaseUrls(html)).toStrictEqual([
      `https://webr.r-wasm.org/v${PINNED_VERSION}/`,
    ])
  })

  // Not about the version: this catches a change to `version` that disturbs
  // other settings.
  it('setting a version does not disturb the channel type', () => {
    expect(html).toContain('"channelType": "ChannelType.Automatic"')
  })
})

describe('webr.base-url', () => {
  let html
  beforeAll(() => {
    html = renderFixture('meta-base-url')
  })

  it('loads webR from the base URL named in the document, verbatim', () => {
    expect(html).toContain(`"baseUrl": "${PINNED_BASE_URL}"`)
  })

  it('stops pointing at the default webR host entirely', () => {
    expect(versionedBaseUrls(html)).toStrictEqual([])
  })
})

describe('webr.version and webr.base-url together', () => {
  let html
  let stderr
  let controlStderr
  beforeAll(() => {
    ;({ html, stderr } = renderCapturingStderr('meta-version-and-base-url'))
    ;({ stderr: controlStderr } = renderCapturingStderr('meta-base-url'))
  })

  it('warns that both were specified', () => {
    expect(stderr).toContain('Please do not specify both `base-url` and `version`')
  })

  it('does not warn when only base-url is specified', () => {
    expect(controlStderr).not.toContain('Please do not specify both')
  })

  it('lets base-url win', () => {
    expect(html).toContain(`"baseUrl": "${PINNED_BASE_URL}"`)
  })

  it('discards the version', () => {
    expect(html).not.toContain(PINNED_VERSION)
    expect(versionedBaseUrls(html)).toStrictEqual([])
  })
})

describe('webr.channel-type as a number', () => {
  let html
  beforeAll(() => {
    html = renderFixture('meta-channel-number')
  })

  // The documented numeric form. The filter stringifies metadata, so the YAML
  // integer reaches the lookup as the string "3".
  it('maps 3 to the post-message channel type', () => {
    expect(html).toContain('"channelType": "ChannelType.PostMessage"')
  })
})

describe('webr.channel-type: service-worker', () => {
  let html, log
  beforeAll(() => {
    ({ html, log } = renderFixtureWithLog('meta-service-worker'))
  })

  it('says that webR no longer has it, and lets webR choose', () => {
    expect(html).toContain('"channelType": "ChannelType.Automatic"')
    expect(log).toContain('webR no longer has the `service-worker` channel. Using `automatic`.')
  })

  it('does without service-worker-url', () => {
    expect(html).not.toContain('serviceWorkerUrl')
    expect(log).toContain('webR no longer uses `service-worker-url`. Leave it out.')
  })
})
