import assert from 'node:assert/strict'
import { test } from 'node:test'
import React, { act } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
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
const authModules = {
  '/lib/supabase.ts': 'export const supabase = { auth: globalThis.__studentAuthFixture, rpc: (...args) => globalThis.__studentAuthRpc(...args) }',
}
const compile = frontendLoader(authModules)
const compileGovernance = frontendLoader({
  ...authModules,
  '/workspaces/WorkspaceLayout.tsx': 'export default function WorkspaceLayout({children}) { return children }',
  '/clubs/Clubs.tsx': 'export default function Clubs() { return "Administrator workspace fixture" }',
}, { VITE_GOVERNANCE_ACCOUNTS: 'true' })
const { default: App } = await import(await compileGovernance('src/App.tsx'))
const { default: AuthPage } = await import(await compile('src/auth/AuthPage.tsx'))
const { StudentAuth } = await import(await compile('src/auth/StudentAuth.tsx'))
const { readAccountContext } = await import(await compile('src/auth/accountContext.ts'))
const { isStudentEmail } = await import(await compile('src/auth/studentEmail.ts'))
const { ForgotPassword, ResetPassword, EmailCode } = await import(await compile('src/auth/AuthRecovery.tsx'))
const { EmailLinkConfirmation } = await import(await compile('src/auth/EmailLinkConfirmation.tsx'))
const { cleanEmailLinkHash, readEmailLink } = await import(await compile('src/auth/emailLinkCallback.ts'))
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

test('Student email matches only exact domains from the policy list', () => {
  const domains = ['sd.taylors.edu.my', 'lab.taylors.edu.my']
  assert.equal(isStudentEmail('fixture@LAB.TAYLORS.EDU.MY', domains), true)
  assert.equal(isStudentEmail('fixture@lab.taylors.edu.my'), false)
  for (const email of ['fixture@lab.taylors.edu.my.example.invalid', 'fixture@child.lab.taylors.edu.my', 'two@names@lab.taylors.edu.my']) {
    assert.equal(isStudentEmail(email, domains), false)
  }
})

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
    assert.equal(host.querySelector('h1').textContent, 'Welcome back')
    assert.equal(field('password').value, '')

    const identity = { id:'student-fixture', email:'fixture@sd.taylors.edu.my', email_confirmed_at:'2026-12-11T00:00:00Z' }
    let verified = null
    let rejected = true
    Object.assign(globalThis.__studentAuthFixture,{
      verifyOtp: async payload=>{ calls.push(['verify',payload]); return rejected ? {data:{},error:{code:'otp_expired'}} :
        {data:{session:{user:identity},user:identity},error:null} },
      resetPasswordForEmail: async (email,options)=>{calls.push(['recover',{email,options}]);return {error:null}},
      getUser: async()=>({data:{user:identity},error:null}),
      updateUser: async payload=>{calls.push(['update',payload]);return {error:null}},
    })
    const mountFlow = (key,element,path='/')=>act(async()=>root.render(h(MemoryRouter,{key,initialEntries:[path]},element)))
    await mountFlow('verify',h(EmailCode,{email:identity.email,changeEmail:()=>{},onVerified:id=>{verified=id}}))
    assert.ok(host.textContent.includes('f•••@sd.taylors.edu.my'))
    assert.ok(!host.textContent.includes(identity.email))
    set('code','123456');await submit();assert.match(alarm().textContent,/invalid or expired/)
    assert.equal(verified,null)
    rejected=false;await submit()
    assert.equal(verified,identity.id)
    assert.equal(calls.at(-1)[1].type,'email')
    await mountFlow('forgot',h(ForgotPassword,{onVerified:()=>{}}))
    set('email','student@example.invalid');await submit();assert.ok(alarm())
    set('email',identity.email);await submit()
    assert.equal(calls.at(-1)[1].options.redirectTo,'http://localhost/reset-password')
    const resetProps = {recoveryUser:null,signedInUser:identity.id,onVerified:id=>{verified=id},clearRecovery:()=>{}}
    await mountFlow('unauthorized-reset',h(ResetPassword,resetProps))
    assert.equal(host.querySelector('form'),null)
    const fixtureToken = 'synthetic-recovery-proof-123'
    const recoveryPath = '/reset-password#recovery_token=' + fixtureToken
    function RecoveryLocation() {
      return h('output', {'data-recovery-hash':useLocation().hash})
    }
    verified=null
    rejected=true
    const beforePreview = calls.length
    await mountFlow('expired-reset-link',h(React.Fragment,null,h(ResetPassword,resetProps),h(RecoveryLocation)),recoveryPath)
    assert.equal(calls.length,beforePreview)
    assert.equal(host.querySelector('[data-recovery-hash]').dataset.recoveryHash,'')
    assert.equal(host.querySelector('form'),null)
    await act(async()=>host.querySelector('button').click())
    assert.deepEqual(calls.at(-1),['verify',{token_hash:fixtureToken,type:'recovery'}])
    assert.match(alarm().textContent,/reset link is invalid or expired/)
    assert.equal(verified,null)
    rejected=false
    await mountFlow('fresh-reset-link',h(ResetPassword,resetProps),recoveryPath)
    await act(async()=>host.querySelector('button').click())
    assert.equal(verified,identity.id)
    await mountFlow('authorized-reset',h(ResetPassword,{...resetProps,recoveryUser:identity.id}))
    set('password','new fixture password');set('confirmPassword','other');await submit()
    assert.match(alarm().textContent,/matching passwords/)
    set('confirmPassword','new fixture password');await submit()
    assert.deepEqual(calls.at(-1),['update',{password:'new fixture password'}])
    assert.equal(host.querySelector('h1').textContent,'Password updated')

    await mountFlow('shared-login',h(StudentAuth,{mode:'login',sharedLogin:true,auth:globalThis.__studentAuthFixture}))
    set('email','Staff@example.invalid');set('password',password);await submit()
    assert.deepEqual(calls.at(-1),['login',{email:'staff@example.invalid',password}])
    await mountFlow('shared-signup',h(StudentAuth,{mode:'signup',sharedLogin:true,auth:globalThis.__studentAuthFixture}))
    const previousCalls = calls.length
    set('email','staff@example.invalid');set('password',password);set('confirmPassword',password);await submit()
    assert.match(alarm().textContent, /@sd\.taylors\.edu\.my/)
    assert.equal(calls.length,previousCalls)
    await mountFlow('shared-recovery',h(ForgotPassword,{sharedLogin:true,onVerified:()=>{}}))
    set('email','staff@example.invalid');await submit()
    assert.equal(calls.at(-1)[1].email,'staff@example.invalid')

    const signupHash = '#signup_token=' + fixtureToken
    const signupLink = readEmailLink('/login','',signupHash)
    assert.equal(cleanEmailLinkHash(signupHash),'')
    assert.equal(readEmailLink('/login','',signupHash + '&signup_token=' + fixtureToken).token,null)
    assert.equal(readEmailLink('/reset-password','',signupHash),null)
    let confirmed = 0
    const confirmationProps = {studentDomains:['sd.taylors.edu.my'],onVerified:()=>confirmed++}
    const beforeSignupPreview = calls.length
    await mountFlow('signup-link',h(EmailLinkConfirmation,{...confirmationProps,link:signupLink}))
    assert.equal(calls.length,beforeSignupPreview)
    await act(async()=>host.querySelector('button').click())
    assert.deepEqual(calls.at(-1),['verify',{token_hash:fixtureToken,type:'signup'}])
    assert.equal(confirmed,1)

    const invitation = readEmailLink('/admin/accept','?invitation=synthetic-invitation',
      '#administrator_invite_token=' + fixtureToken)
    await mountFlow('unbound-invitation',h(EmailLinkConfirmation,{...confirmationProps,link:invitation}))
    await act(async()=>host.querySelector('button').click())
    assert.deepEqual(calls.at(-1),['signout',{scope:'local'}])
    assert.equal(confirmed,1)
    const invitedIdentity = {...identity,app_metadata:{campuslink_super_setup:'synthetic-invitation'}}
    globalThis.__studentAuthFixture.verifyOtp = async payload=>{
      calls.push(['verify',payload])
      return {data:{session:{user:invitedIdentity},user:invitedIdentity},error:null}
    }
    const resend = readEmailLink('/admin/accept','?invitation=synthetic-invitation',
      '#administrator_resend_token=' + fixtureToken)
    await mountFlow('bound-invitation-resend',h(EmailLinkConfirmation,{...confirmationProps,link:resend}))
    await act(async()=>host.querySelector('button').click())
    assert.deepEqual(calls.at(-1),['verify',{token_hash:fixtureToken,type:'recovery'}])
    assert.equal(confirmed,2)
  } finally {
    await act(async () => root.unmount())
    await window.happyDOM.abort()
  }
})

test('Account context accepts only consistent server classifications', async () => {
  const signal = new AbortController().signal
  let response
  globalThis.__studentAuthRpc = name => {
    assert.equal(name,'campuslink_account_context')
    return { abortSignal: async value => {
      assert.equal(value,signal)
      return {data:response,error:null}
    } }
  }
  response = {category:'administrative',state:'active',authority:'super_administrator',name:'Fixture Operator'}
  assert.deepEqual(await readAccountContext(signal), response)
  response = {category:'administrative',state:'suspended',authority:null,name:'Fixture Operator'}
  assert.deepEqual(await readAccountContext(signal), response)
  for(const invalid of [
    null,
    {category:'student',state:'active',authority:'administrator'},
    {category:'administrative',state:'pending',authority:'administrator',name:'Fixture Operator'},
    {category:'administrative',state:'active',authority:'legacy_administrator',name:'Fixture Operator'},
  ]) {
    response = invalid
    await assert.rejects(readAccountContext(signal),/could not verify the account type/i)
  }
})

test('Administrator backup recovery survives the account guard remount and preserves primary-factor access', async () => {
  const appRoot = createRoot(host)
  const session = { user: { id: 'synthetic-administrator' } }
  const reference = { account: session.user.id, session: 'synthetic-fresh-backup-session' }
  let notify, finishVerify, verifiedFactor
  const settle = async () => {
    for (let i = 0; i < 6; i++) await act(async () => { await new Promise(resolve => setImmediate(resolve)) })
  }
  globalThis.__studentAuthFixture.onAuthStateChange = callback => {
    notify = callback
    callback('INITIAL_SESSION', session)
    return { data: { subscription: { unsubscribe() {} } } }
  }
  globalThis.__studentAuthFixture.mfa = {
    listFactors: async () => ({ data: { totp: [{id:'primary'}, {id:'backup'}] }, error: null }),
    challengeAndVerify: ({ factorId, code }) => {
      if (code !== '123456') return Promise.resolve({ error: new Error('Invalid code') })
      verifiedFactor = factorId
      notify('MFA_CHALLENGE_VERIFIED', { ...session })
      return new Promise(resolve => { finishVerify = () => resolve({ error: null }) })
    },
  }
  globalThis.__studentAuthFixture.refreshSession = async () => {
    notify('TOKEN_REFRESHED', { ...session })
    return { error: null }
  }
  globalThis.__studentAuthRpc = name => {
    const data = name === 'campuslink_account_context'
      ? { category:'administrative', state:verifiedFactor === 'primary' ? 'active' : 'mfa_required',
        authority: verifiedFactor === 'primary' ? 'super_administrator' : null, name:null }
      : name === 'campuslink_admin_recovery_reference' && verifiedFactor === 'backup' ? reference : null
    return { abortSignal: async () => ({ data, error:null }) }
  }
  const mountApp = key => act(async () => appRoot.render(h(MemoryRouter,
    { key, initialEntries:['/clubs/admin'] }, h(App))))
  const select = factor => act(async () => {
    const input = host.querySelector('select')
    input.value = factor
    input.dispatchEvent(new Event('change', { bubbles:true }))
  })
  try {
    await mountApp('initial')
    await settle()
    assert.match(host.textContent, /Verify administrator access/)
    assert.doesNotMatch(host.textContent, /Backup authenticator verified/)
    await select('backup')
    set('code','000000')
    await submit()
    assert.match(host.textContent, /The code could not be verified/)
    assert.doesNotMatch(host.textContent, /Backup authenticator verified/)
    set('code','123456')
    const originalForm = host.querySelector('form')
    await submit()
    await settle()
    assert.notEqual(host.querySelector('form'), originalForm)
    assert.match(host.textContent, /Backup authenticator verified/)
    assert.match(host.textContent, /synthetic-fresh-backup-session/)
    assert.doesNotMatch(host.textContent, /Administrator workspace fixture/)
    await act(async () => finishVerify())
    await settle()

    await mountApp('reloaded')
    await settle()
    assert.match(host.textContent, /Backup authenticator verified/)
    const check = [...host.querySelectorAll('button')].find(button => button.textContent === 'Check recovery status')
    await act(async () => check.click())
    await settle()
    assert.match(host.textContent, /Backup authenticator verified/)
    assert.doesNotMatch(host.textContent, /Administrator workspace fixture/)

    await select('primary')
    set('code','123456')
    await submit()
    await act(async () => finishVerify())
    await settle()
    assert.match(host.textContent, /Administrator workspace fixture/)
    assert.doesNotMatch(host.textContent, /Backup authenticator verified|synthetic-fresh-backup-session/)
  } finally {
    await act(async () => appRoot.unmount())
  }
})
