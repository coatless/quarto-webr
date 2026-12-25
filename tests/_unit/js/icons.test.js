import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const FOLDER = path.resolve(import.meta.dirname, '../../../_extensions/webr')
const read = (file) => fs.readFileSync(path.join(FOLDER, file), 'utf8')

describe('the icons', () => {
  it('have a drawing for every name that the scripts use', () => {
    const drawn = [...read('qwebr-icons.css').matchAll(/\[data-icon="([a-z-]+)"\]/g)].map(([, name]) => name)
    const used = fs.readdirSync(FOLDER).filter((file) => /^qwebr-.*\.js$/.test(file)).flatMap((file) =>
      // qwebrIcon('name'), dataset.icon = 'name', and tables such as ICONS = { hint: 'name' }
      [...read(file).matchAll(/icon\('[a-z-]+'|dataset\.icon = [^;\n]+|icons = \{[^}]+\}|(?:link|tool)\([^,()]+, '[a-z-]+'/gi)].flatMap(([code]) => {
        const names = [...code.matchAll(/'([a-z-]+)'/g)].map(([, name]) => name)
        return /^(link|tool)/i.test(code) ? names.slice(-1) : names
      }))
    expect(used.length).toBeGreaterThan(10)
    expect([...new Set(used)].filter((name) => !drawn.includes(name))).toEqual([])
  })
})
