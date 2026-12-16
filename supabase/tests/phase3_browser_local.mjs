import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { createServer } from 'vite'

// A loopback-only bridge for the three-container Auth fixture. GoTrue handles
// real mail and MFA, and RPCs execute in PostgreSQL under verified local JWTs.
export async function exerciseBrowserAuth({ origin, authUrl, signingSecret, sql, quote, invitationLink, makeRecoveryLink, totp }) {
  const requests = []
  const rpcArgs = {
    campuslink_student_domains: [],
    campuslink_account_context: [],
    campuslink_admin_recovery_reference: [],
    get_my_clubs_admin_status: [],
    campuslink_claim_administrator_setup: ['p_id', 'p_proof'],
    campuslink_resume_administrator_setup: [],
    campuslink_activate_administrator: ['p_id', 'p_proof', 'p_name'],
  }
  const app = await createServer({
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(origin),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify('sb_publishable_localfixture'),
      'import.meta.env.VITE_GOVERNANCE_ACCOUNTS': JSON.stringify('true'),
      'import.meta.env.VITE_AUTH_EMAIL_CODES': JSON.stringify('false'),
    },
    server: { host: '127.0.0.1', port: Number(new URL(origin).port), strictPort: true, watch: { ignored: ['**/temp/**'] } },
    plugins: [{
      name: 'isolated-auth-bridge',
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          const target = new URL(req.url ?? '/', origin)
          if (!target.pathname.startsWith('/auth/v1/') && !target.pathname.startsWith('/rest/v1/rpc/')) return next()
          res.on('finish', () => requests.push([req.method, target.pathname.replace(/\/factors\/.+/, '/factors/:id'), res.statusCode]))
          res.setHeader('Cache-Control', 'no-store')
          res.setHeader('Content-Type', 'application/json')
          try {
            const body = []
            for await (const chunk of req) body.push(chunk)
            const token = req.headers.authorization?.replace(/^Bearer /, '')
            if (target.pathname.startsWith('/auth/v1/')) {
              const path = target.pathname.slice('/auth/v1'.length)
              const provider = await fetch(authUrl + path + target.search, {
                method: req.method, headers: { 'Content-Type': 'application/json',
                  ...(token?.startsWith('ey') ? { Authorization: 'Bearer ' + token } : {}) },
                body: body.length ? Buffer.concat(body) : undefined, redirect: 'manual',
              })
              res.statusCode = provider.status
              res.end(await provider.text())
              return
            }
            const name = target.pathname.split('/').at(-1)
            if (!Object.hasOwn(rpcArgs, name)) { res.statusCode = 404; res.end('{}'); return }
            let role = 'anon', claims = '{}'
            if (name !== 'campuslink_student_domains') {
              const [header, payload, signature] = (token ?? '').split('.')
              if (!header || !payload || !signature) { res.statusCode = 401; res.end('{}'); return }
              const expected = createHmac('sha256', signingSecret).update(header + '.' + payload).digest()
              const actual = Buffer.from(signature, 'base64url')
              claims = Buffer.from(payload, 'base64url').toString()
              const parsed = JSON.parse(claims)
              if (actual.length !== expected.length || !timingSafeEqual(actual, expected) ||
                  parsed.role !== 'authenticated' || parsed.exp <= Date.now() / 1000) {
                res.statusCode = 401; res.end('{}'); return
              }
              role = 'authenticated'
            }
            const args = JSON.parse(Buffer.concat(body).toString() || '{}')
            const parameters = rpcArgs[name].map(key => args[key] == null ? 'null' : quote(String(args[key]))).join(',')
            const output = sql('set role ' + role + '; set request.jwt.claims=' + quote(claims) +
              '; select to_jsonb(public.' + name + '(' + parameters + '));')
            res.end(output || 'null')
          } catch {
            res.statusCode = 400
            res.end(JSON.stringify({ message: 'Local test request rejected' }))
          }
        })
      },
    }],
  })
  const folder = await mkdtemp(join(tmpdir(), 'campuslink-phase3-auth-edge-'))
  const output = 'temp/governance-phase3-verified-browser'
  await mkdir(output, { recursive: true })
  await app.listen()
  const browser = spawn(process.env.CAMPUSLINK_TEST_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
    '--headless=new', '--disable-gpu', '--no-proxy-server', '--disable-features=HttpsUpgrades',
    '--remote-debugging-port=0', '--no-first-run', '--disable-extensions', '--user-data-dir=' + folder, 'about:blank',
  ], { windowsHide: true, stdio: 'ignore' })
  let socket
  try {
    let port = ''
    for (let attempt = 0; attempt < 110 && !port; attempt++) {
      port = await readFile(join(folder, 'DevToolsActivePort'), 'utf8').then(text => text.split('\n')[0], () => '')
      if (!port) await sleep(100)
    }
    assert.ok(port, 'Headless Edge did not start')
    const pages = await fetch('http://127.0.0.1:' + port + '/json/list').then(response => response.json())
    socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true })
      socket.addEventListener('error', reject, { once: true })
    })
    let nextId = 0
    const pending = new Map()
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data)
      pending.get(message.id)?.(message)
    })
    function send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++nextId
        const timeout = setTimeout(() => reject(new Error('Browser operation timed out: ' + method)), 25000)
        pending.set(id, message => {
          clearTimeout(timeout)
          pending.delete(id)
          if (message.error) reject(new Error('Browser operation failed: ' + method))
          else resolve(message.result)
        })
        socket.send(JSON.stringify({ id, method, params }))
      })
    }
    async function evaluate(expression) {
      const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (response.exceptionDetails) throw new Error('Could not interact with the rendered test interface.')
      return response.result.value
    }
    async function until(expression, label) {
      for (let attempt = 0; attempt < 160; attempt++) {
        const result = await evaluate(expression).catch(() => false)
        if (result) return result
        await sleep(100)
      }
      const state = await evaluate('({path:location.pathname, heading:document.querySelector("h1")?.textContent, alert:document.querySelector("[role=alert]")?.textContent})').catch(() => null)
      throw new Error('Browser did not reach ' + label + ' ' + JSON.stringify({ state, requests: requests.slice(-15) }))
    }
    const contains = text => 'document.body?.innerText.includes(' + JSON.stringify(text) + ')'
    async function submit(fields) {
      await evaluate('(() => { const form=document.querySelector("form"); for (const [name,value] of Object.entries(' +
        JSON.stringify(fields) + ')) form.elements.namedItem(name).value=value; form.requestSubmit() })()')
    }
    async function snapshot(filename) {
      const { data } = await send('Page.captureScreenshot', { format: 'png' })
      await writeFile(output + '/' + filename, Buffer.from(data, 'base64'))
    }
    await send('Page.enable')
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    await send('Page.addScriptToEvaluateOnNewDocument', { source: 'if(location.origin===' + JSON.stringify(origin) +
      ') localStorage.setItem("campuslink.appearance.v1","light")' })
    await send('Page.navigate', { url: invitationLink })
    await until('document.querySelector("input[name=fullName]") && !location.search.includes("proof=")', 'claimed invitation and scrubbed callback URL')
    await snapshot('setup-light-1440.png')
    const password = crypto.randomUUID()
    await submit({ fullName: 'Browser Fixture Administrator', password, confirmPassword: password })
    await until(contains('Verify an authenticator to activate'), 'password setup')
    await send('Page.reload')
    await until(contains('Your password is saved.'), 'same-session setup after refresh')
    await submit({ fullName: 'Browser Fixture Administrator' })
    await until(contains('Set up authenticator'), 'authenticator enrollment')
    await evaluate('[...document.querySelectorAll("button")].find(button=>button.textContent==="Set up authenticator").click()')
    const secret = await until('document.querySelector(".administrator-setup-key")?.textContent', 'TOTP enrollment')
    await submit({ code: totp(secret) })
    await until(contains('Your account is ready.'), 'activation')
    assert.equal(await evaluate('location.search.includes("proof=")'), false)
    await send('Page.reload')
    await until(contains('Your account is ready.'), 'activated account after refresh')
    await send('Page.navigate', { url: origin + '/clubs/admin/security' })
    await until(contains('Add backup authenticator'), 'authorized backup enrollment')
    await evaluate('[...document.querySelectorAll("button")].find(button=>button.textContent==="Add backup authenticator").click()')
    const backupSecret = await until('document.querySelector(".administrator-setup-key")?.textContent', 'local backup enrollment')
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false })
    await evaluate('localStorage.setItem("campuslink.appearance.v1","dark")')
    await send('Page.addScriptToEvaluateOnNewDocument', { source: 'if(location.origin===' + JSON.stringify(origin) +
      ') localStorage.setItem("campuslink.appearance.v1","dark")' })
    await submit({ code: totp(backupSecret) })
    await until(contains('Check recovery status'), 'backup recovery instructions after verification remounts the account guard')
    await send('Page.reload')
    await until(contains('Check recovery status'), 'fresh backup recovery instructions after reload')
    await snapshot('backup-recovery-dark-390.png')
    assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'), false)
    await evaluate('localStorage.clear(); sessionStorage.clear()')
    await send('Page.navigate', { url: await makeRecoveryLink() })
    await until('document.querySelector("input[name=confirmPassword]") && location.pathname==="/reset-password"', 'administrator password recovery form')
    const newPassword = crypto.randomUUID()
    await submit({ password: newPassword, confirmPassword: newPassword })
    await until(contains('Verify your authenticator') + ' && !!document.querySelector("input[name=code]")', 'provider-required recovery MFA')
    await snapshot('password-recovery-dark-390.png')
    await sleep(30000 - Date.now() % 30000 + 1100)
    await submit({ code: totp(secret) })
    await until('!!document.querySelector("input[name=confirmPassword]")', 'password form after MFA')
    await submit({ password: newPassword, confirmPassword: newPassword })
    await until(contains('Password updated'), 'saved administrator password')
    await evaluate('[...document.querySelectorAll("button")].find(button=>button.textContent==="Return to sign in").click()')
    await until('location.pathname==="/login" && !!document.querySelector("input[name=email]")', 'login after reset')
    await submit({ email: 'browser-admin@example.invalid', password: newPassword })
    await until(contains('Verify administrator access'), 'MFA still required after password recovery')
    assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'), false)
    console.log('PASS real Headless Edge onboarding and recovery: GoTrue callback, TOTP activation, password reset, and owner-assisted backup recovery instructions after remount and reload')
  } finally {
    socket?.close()
    browser.kill()
    await app.close()
  }
}
