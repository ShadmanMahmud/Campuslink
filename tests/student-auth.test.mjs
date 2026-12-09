import assert from 'node:assert/strict'
import { test } from 'node:test'
import React, { act } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { Window } from 'happy-dom'
import { frontendLoader } from './helpers/frontendLoader.mjs'

const window = new Window({ url: 'http://localhost' })
for (const key of ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'Event', 'FormData']) {
  Object.defineProperty(globalThis, key, { value: key === 'window' ? window : window[key], configurable: true })
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const calls = []
let login = async () => ({ error: null })
let signup = async () => ({ data: { session: null }, error: null })
globalThis.__studentAuthFixture = {
  signInWithPassword: payload => { calls.push(['login', payload]); return login() },
  signUp: payload => { calls.push(['signup', payload]); return signup() },
  signOut: async payload => { calls.push(['signout', payload]) },
}
const compile = frontendLoader({
  '/lib/supabase.ts': 'export const supabase = { auth: globalThis.__studentAuthFixture }',
})
const { default: AuthPage } = await import(await compile('src/auth/AuthPage.tsx'))
const { createRoot } = await import('react-dom/client')
const host = document.body.appendChild(document.createElement('div'))
const root = createRoot(host)
const h = React.createElement
const mount = path => act(async () => root.render(h(MemoryRouter, { key: path, initialEntries: [path] },
  h(Routes, null,
    h(Route, { path: '/login', element: h(AuthPage, { key: 'login', mode: 'login' }) }),
    h(Route, { path: '/signup', element: h(AuthPage, { key: 'signup', mode: 'signup' }) }),
  ))))
const field = name => host.querySelector(`[name="${name}"]`)
const set = (name, value) => { field(name).value = value }
const submit = () => act(async () => host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
const alarm = () => host.querySelector('[role="alert"]')

test('Student auth preserves university validation, confirmation and the password credential contracts', async () => {
  try {
    await mount('/login?error=access_denied')
    assert.match(alarm().textContent, /verification link is invalid or expired/)
    assert.equal(alarm().querySelector('a').getAttribute('href'), '/signup')
    await mount('/login#error=access_denied')
    assert.match(alarm().textContent, /verification link is invalid or expired/)
    await mount('/login')
    assert.match(host.textContent, /verified Taylor’s University students only/)
    assert.equal(field('password').autocomplete, 'current-password')
    await act(async () => host.querySelector('[aria-label="Show password"]').click())
    assert.equal(field('password').type, 'text')
    await act(async () => host.querySelector('[aria-label="Hide password"]').click())
    assert.equal(field('password').type, 'password')
    for (const email of ['student@example.invalid', 'student@sd.taylors.edu.my.example.invalid', 'one@two@sd.taylors.edu.my']) {
      set('email', email)
      await submit()
      assert.match(alarm().textContent, /@sd\.taylors\.edu\.my/)
      assert.equal(field('email').getAttribute('aria-invalid'), 'true')
      assert.equal(document.activeElement, field('email'))
    }
    assert.equal(calls.length, 0)
    set('email', '  FiXtUrE@SD.TAYLORS.EDU.MY  ')
    await submit()
    assert.match(alarm().textContent, /Enter your password/)
    assert.equal(document.activeElement, field('password'))
    const password = ' local fixture value '
    set('password', password)
    let finishLogin
    login = () => new Promise(resolve => { finishLogin = resolve })
    await submit()
    assert.deepEqual(calls, [['login', { email: 'fixture@sd.taylors.edu.my', password }]])
    assert.equal(host.querySelector('form').getAttribute('aria-busy'), 'true')
    assert.equal(host.querySelector('[type=submit]').disabled, true)
    await submit()
    assert.equal(calls.length, 1)
    await act(async () => finishLogin({ error: { code: 'email_not_confirmed' } }))
    assert.match(alarm().textContent, /Verify your student email/)
    assert.equal(host.querySelector('[type=submit]').disabled, false)
    login = async () => ({ error: { code: 'invalid_credentials' } })
    await submit()
    assert.match(alarm().textContent, /email or password is incorrect/)
    login = async () => { throw Error('fixture offline') }
    await submit()
    assert.match(alarm().textContent, /Check your connection/)
    login = async () => ({ error: null })
    await submit()
    assert.equal(alarm(), null)

    await act(async () => host.querySelector('.student-auth-switch a').click())
    assert.match(host.querySelector('h1').textContent, /Create your account/)
    assert.equal(field('password').value, '')
    assert.equal(field('confirmPassword').autocomplete, 'new-password')
    await act(async () => host.querySelector('[aria-label="Show password confirmation"]').click())
    assert.equal(field('confirmPassword').type, 'text')
    assert.equal(field('password').type, 'password')
    set('email', 'fixture@sd.taylors.edu.my')
    set('password', password)
    set('confirmPassword', 'does not match')
    const beforeSignup = calls.length
    await submit()
    assert.match(alarm().textContent, /passwords do not match/)
    assert.equal(document.activeElement, field('confirmPassword'))
    assert.equal(calls.length, beforeSignup)
    set('confirmPassword', password)
    signup = async () => ({ data: { session: null }, error: { code: 'weak_password' } })
    await submit()
    assert.match(alarm().textContent, /password requirements/)
    signup = async () => ({ data: { session: {} }, error: null })
    await submit()
    assert.deepEqual(calls.at(-1), ['signout', { scope: 'local' }])
    assert.match(alarm().textContent, /Email verification is unavailable/)
    signup = async () => ({ data: { session: null }, error: null })
    await submit()
    assert.deepEqual(calls.at(-1), ['signup', {
      email: 'fixture@sd.taylors.edu.my', password,
      options: { emailRedirectTo: 'http://localhost/login' },
    }])
    assert.equal(host.querySelector('form'), null)
    assert.match(document.activeElement.textContent, /Check your student inbox/)
    assert.match(host.querySelector('[role="status"]').textContent, /confirm your account before logging in/)
    await act(async () => host.querySelector('.student-auth-confirmation a').click())
    assert.equal(host.querySelector('h1').textContent, 'Log in')
    assert.equal(field('password').value, '')
  } finally {
    await act(async () => root.unmount())
    await window.happyDOM.abort()
  }
})
