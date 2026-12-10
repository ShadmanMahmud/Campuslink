import assert from 'node:assert/strict'
import { test } from 'node:test'
import React, { act } from 'react'
import { Window } from 'happy-dom'
import { frontendLoader } from './helpers/frontendLoader.mjs'

test('Isolated onboarding enforces required fields and handles verification and recovery failures', async () => {
  const window = new Window({ url: 'http://localhost' })
  for (const key of ['window', 'document', 'Event', 'FormData']) {
    Object.defineProperty(globalThis, key, { value: key === 'window' ? window : window[key], configurable: true })
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const compile = frontendLoader({})
  const { OnboardingPreview } = await import(await compile('dev/component-preview/OnboardingPreview.tsx'))
  const { createRoot } = await import('react-dom/client')
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const mount = fixture => act(async () => root.render(React.createElement(OnboardingPreview, {
    key: fixture, params: new URLSearchParams({ fixture, theme: 'dark' }),
  })))
  const set = (name, value) => { host.querySelector(`input[name="${name}"]`).value = value }
  const click = text => act(async () => {
    const button = [...host.querySelectorAll('button')].find(item => item.textContent === text)
    assert.ok(button, text)
    button.click()
  })
  const submit = () => act(async () => host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  const check = pattern => assert.match(host.textContent, pattern)
  try {
    await mount('incorrect')
    set('code', '123456')
    await submit()
    check(/code is incorrect/)
    set('code', '482613')
    await submit()
    check(/Email verified/)
    await click('Complete profile')
    await click('Try opening Campus Home')
    check(/Complete your profile before opening/)
    set('name', ' ')
    set('programme', ' ')
    await submit()
    check(/Enter a full name and course/)
    assert.equal(document.documentElement.dataset.theme, 'dark')

    await mount('recovery')
    await click('Forgot password?')
    set('email', 'demo@sd.taylors.edu.my')
    await submit()
    check(/If the address is eligible/)
    set('code', '482613')
    await submit()
    check(/Choose a new password/)
    set('password', 'Local-only test passphrase')
    set('confirmation', 'A different value')
    await submit()
    check(/both passwords match/)

    await mount('recovery-expired')
    set('code', '482613')
    await submit()
    check(/code expired/)
    await click('Resend code')
    assert.equal([...host.querySelectorAll('button')].find(item => item.textContent === 'Resend code').disabled, true)
    await submit()
    check(/Choose a new password/)
  } finally {
    await act(async () => root.unmount())
    await window.close()
  }
})
