import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'

const FOLDER = new URL('../../../_extensions/webr/', import.meta.url)
const read = (type) => readdirSync(FOLDER).filter((name) => name.endsWith(type)).map((name) => readFileSync(new URL(name, FOLDER), 'utf8')).join('\n')

describe('the style sheets', () => {
  it('only use properties that something sets, or say what to use instead', () => {
    const css = read('.css')
    // Style sheets set them with a colon, and scripts by their name in quotes.
    const isSet = (name) => css.includes(`${name}:`) || new RegExp(`['"\`]${name}['"\`]`).test(read('.js'))
    const used = new Set([...css.matchAll(/var\((--qwebr-[\w-]+)\)/g)].map(([, name]) => name))
    expect(used.size).toBeGreaterThan(10)
    expect([...used].filter((name) => !isSet(name))).toEqual([])
  })
  it('find slides without the class that Quarto 2 leaves out', () => {
    expect(read('.css').match(/.*\.slide(?![\w-]).*/g)).toBe(null)
  })
})
