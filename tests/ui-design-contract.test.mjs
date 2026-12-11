import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const source = path => readFile(new URL('../' + path, import.meta.url), 'utf8')

test('Midnight Blue tokens, control dimensions and semantic colours match the UI contract', async () => {
  const [tokens, interactions] = await Promise.all([source('src/ui/tokens.css'), source('src/ui/interactions.css')])
  const [light, dark] = tokens.split(':root[data-theme="dark"]')
  const palette = block => Object.fromEntries([...block.matchAll(/--cl-(background|surface|surface-secondary|primary|text):\s*(#[0-9a-f]+);/gi)]
    .map(([, key, value]) => [key, value.toLowerCase()]))
  assert.deepEqual(palette(light), { background: '#f8fafc', surface: '#ffffff', 'surface-secondary': '#f1f5f9', primary: '#2563eb', text: '#0f172a' })
  assert.deepEqual(palette(dark), { background: '#0f172a', surface: '#111827', 'surface-secondary': '#1e293b', primary: '#3b82f6', text: '#f8fafc' })
  const sizes = Object.fromEntries([...light.matchAll(/--cl-(control-height|touch-target|icon-size):\s*(\d+)px;/g)]
    .map(([, key, value]) => [key, Number(value)]))
  assert.ok(sizes['control-height'] >= 32 && sizes['control-height'] <= 36)
  assert.ok(sizes['touch-target'] >= 44)
  assert.ok(sizes['icon-size'] >= 16 && sizes['icon-size'] <= 20)
  for (const tone of ['success', 'warning', 'error']) {
    assert.match(interactions, new RegExp(`\\.cl-status\\[data-tone="${tone}"\\]\\s*\\{[^}]*var\\(--cl-${tone}-bg\\)[^}]*var\\(--cl-${tone}\\)`))
  }
})

test('Shared action, tab and record hover rules keep link affordances without decorative underlines', async () => {
  const paths = ['src/ui/controls.css', 'src/ui/interactions.css', 'src/ui/management-record.css', 'src/clubs/events/event-management.css']
  for (const path of paths) {
    const css = await source(path)
    for (const [rule] of css.matchAll(/[^{}]*:hover[^{}]*\{[^{}]*\}/g)) {
      assert.doesNotMatch(rule, /text-decoration(?:-line)?\s*:\s*underline/, path)
    }
  }
  const shared = await source('src/ui/interactions.css')
  const activeTab = shared.match(/\.cl-tabs a\[aria-current="page"\]\s*\{([^}]*)\}/)?.[1]
  assert.ok(activeTab)
  assert.doesNotMatch(activeTab, /border-bottom|box-shadow/)
})
