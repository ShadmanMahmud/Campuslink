import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { Window } from 'happy-dom'
import React, { act, useState } from 'react'
import { MemoryRouter, NavLink } from 'react-router-dom'
import { frontendLoader } from './helpers/frontendLoader.mjs'

const window = new Window({ url: 'http://localhost' })
for (const name of ['window', 'document', 'HTMLElement', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent', 'HTMLTextAreaElement']) {
  Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true })
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const { createRoot } = await import('react-dom/client')
const compile = frontendLoader()
const { ContextMenu } = await import(await compile('src/ui/ContextMenu.tsx'))
const { ActionButton, StatusBadge, ResultState, TabNavigation, SegmentedControl } = await import(await compile('src/ui/InteractionControls.tsx'))
const { Toast } = await import(await compile('src/ui/Toast.tsx'))
const { useConfirmation } = await import(await compile('src/ui/useConfirmation.tsx'))
const { nextOptionIndex } = await import(await compile('src/ui/optionNavigation.ts'))
const h = React.createElement

test('shared menu, action confirmation, toast and accessible control patterns', async () => {
  let calls = 0
  let resolve
  function Fixture() {
    const confirmation = useConfirmation()
    const [notice, setNotice] = useState('')
    const [view, setView] = useState('pending')
    return h('main', null,
      h(TabNavigation, { 'aria-label': 'Preview navigation' }, h(NavLink, { to: '/', end: true }, 'Overview'), h(NavLink, { to: '/history' }, 'History')),
      h(SegmentedControl, { label: 'Status', value: view, options: [{ value: 'pending', label: 'Pending' }, { value: 'ready', label: 'Ready' }], change: setView }),
      h(StatusBadge, { state: view, tone: 'warning' }, view),
      h(ActionButton, { pending: true }, 'Save'),
      h(ResultState, { kind: 'loading' }, 'Loading…'),
      h(ContextMenu, { label: 'Item actions', actions: [
        { label: 'Disabled action', disabled: true, disabledReason: 'Already reviewed.', run() { throw Error('disabled') } },
        { label: 'View details', to: '/history' },
        { label: 'Remove item', destructive: true, separator: true, run: () => void confirmation.confirm({
          title: 'Remove this item?', description: 'The record is retained in history.', requiredReason: 'Reason', confirmLabel: 'Remove', destructive: true,
        }, async reason => {
          assert.equal(reason, 'Duplicate entry')
          calls++
          await new Promise(done => { resolve = done })
          setNotice('Item removed.')
        }) },
      ] }),
      confirmation.dialog,
      h(Toast, { message: notice, dismiss: () => setNotice('') }))
  }

  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const button = text => [...host.querySelectorAll('button')].find(node => node.textContent.trim() === text)
  const fire = (target, key, options) => act(async () => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })))
  const click = target => act(async () => target.click())
  const dialog = () => host.querySelector('dialog')
  try {
    await act(async () => root.render(h(MemoryRouter, null, h(Fixture))))
    const nav = host.querySelector('nav[aria-label="Preview navigation"]')
    assert.equal(nav.querySelector('a[aria-current="page"]').textContent, 'Overview')
    assert.equal(host.querySelector('[data-kind=loading] [role=status]').textContent, 'Loading…')
    assert.ok(button('Processing…').disabled)
    await click(host.querySelectorAll('input[type=radio]')[1])
    assert.equal(host.querySelector('.cl-status').textContent, 'ready')

    const trigger = host.querySelector('summary')
    await click(trigger)
    assert.ok(host.querySelector('details').open)
    assert.ok(button('Disabled action').disabled)
    const action = button('Remove item')
    assert.equal(action.dataset.destructive, 'true')
    await fire(trigger, 'ArrowDown')
    assert.equal(document.activeElement.textContent, 'View details')
    await fire(document.activeElement, 'ArrowDown')
    assert.equal(document.activeElement, action)
    await fire(action, 'Escape')
    assert.equal(host.querySelector('details').open, false)
    assert.equal(document.activeElement, trigger)
    await click(trigger)
    await act(async () => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })))
    assert.equal(host.querySelector('details').open, false)

    await click(trigger)
    await click(action)
    assert.ok(dialog().open)
    assert.equal(document.activeElement.textContent, 'Cancel')
    dialog().querySelector('textarea').focus()
    await fire(document.activeElement, 'Tab', { shiftKey: true })
    assert.equal(document.activeElement, button('Remove'))
    await click(button('Remove'))
    assert.equal(calls, 0)
    assert.match(dialog().textContent, /Enter a reason/)
    const reason = dialog().querySelector('textarea')
    assert.equal(document.activeElement, reason)
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(reason, 'Duplicate entry')
      reason.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(button('Remove'))
    const pending = dialog().querySelector('button[aria-busy=true]')
    assert.ok(pending.disabled)
    await click(pending)
    await fire(dialog(), 'Escape')
    await click(dialog())
    assert.equal(calls, 1)
    assert.ok(dialog().open)
    assert.equal(host.querySelector('.cl-toast'), null)
    await act(async () => resolve())
    assert.equal(dialog(), null)
    assert.equal(document.activeElement, trigger)
    assert.equal(host.querySelectorAll('.cl-toast').length, 1)
    assert.equal(host.querySelector('.cl-toast [role=status]').textContent, 'Item removed.')
    await click(host.querySelector('[aria-label="Dismiss notification"]'))
    assert.equal(host.querySelector('.cl-toast'), null)
  } finally {
    await act(async () => root.unmount())
    await window.happyDOM.abort()
  }
})

test('autocomplete navigation, theme and mobile styles use shared conventions', () => {
  assert.equal(nextOptionIndex(-1, 3, -1), 2)
  assert.equal(nextOptionIndex(2, 3, 1), 0)
  assert.equal(nextOptionIndex(0, 3, -1), 2)
  assert.equal(nextOptionIndex(0, 0, 1), -1)
  const css = readFileSync('src/ui/interactions.css', 'utf8')
  assert.match(css, /@media \(max-width: 40rem\)/)
  assert.match(css, /safe-area-inset-bottom/)
  assert.match(css, /var\(--cl-elevated\)/)
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i)
  assert.match(readFileSync('src/ui/toast.css', 'utf8'), /var\(--cl-mobile-nav-height\)/)
})

test('component preview uses production components and is absent from the app entry', () => {
  const preview = readFileSync('dev/component-preview/main.tsx', 'utf8')
  assert.match(preview, /import.meta.env.DEV/)
  assert.match(preview, /import.meta.env.MODE === 'component-preview'/)
  assert.match(preview, /src\/ui\/ContextMenu/)
  assert.doesNotMatch(preview, /supabase|fetch\(/i)
  assert.doesNotMatch(readFileSync('src/main.tsx', 'utf8'), /component-preview/)
  const config = readFileSync('vite.component-preview.config.ts', 'utf8')
  assert.match(config, /command !== 'serve'/)
  // CI may run frontend tests before building. The sandbox test run after build
  // checks the compiled CampusLink assets as well.
  let assets
  try { assets = readdirSync('dist/assets') } catch { return }
  for (const file of assets.filter(file => file.endsWith('.js'))) {
    assert.doesNotMatch(readFileSync('dist/assets/' + file, 'utf8'), /Preview item removed|Remove this preview item|Student Makers Showcase/)
  }
})
