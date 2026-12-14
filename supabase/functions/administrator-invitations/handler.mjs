const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const hex = value => [...new Uint8Array(value)].map(byte => byte.toString(16).padStart(2, '0')).join('')

export async function handleAdministratorInvitation(request, config, transport = fetch) {
  let origin
  try {
    const target = new URL(config.origin)
    if (target.origin !== config.origin || (target.protocol !== 'https:' &&
      !(target.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(target.hostname)))) {
      throw new Error('Invalid callback origin')
    }
    origin = target.origin
  } catch {
    return new Response(null, { status: 503 })
  }
  const headers = { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin', 'Cache-Control': 'no-store',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS' }
  const reply = (value, status) => Response.json(value, { status, headers })
  if (request.headers.get('Origin') !== origin) return reply({ error: 'Invalid request origin.' }, 403)
  if (request.method === 'OPTIONS') return new Response(null, { headers })
  if (request.method !== 'POST') return reply({ error: 'Invalid request method.' }, 405)
  const token = request.headers.get('Authorization')
  if (!token?.startsWith('Bearer ') || !config.apiUrl || !config.publicKey || !config.serviceKey) {
    return reply({ error: 'Invitation service unavailable.' }, 401)
  }
  let payload
  try { payload = await request.json() }
  catch { return reply({ error: 'Invalid invitation request.' }, 400) }
  const action = payload?.action
  if (!['invite', 'resend'].includes(action) ||
      (action === 'resend' && !uuid.test(payload.id)) ||
      (action === 'invite' && (typeof payload.name !== 'string' || typeof payload.email !== 'string' ||
        payload.name.length > 120 || payload.email.length > 254))) {
    return reply({ error: 'Invalid invitation request.' }, 400)
  }
  const rpc = (name, data, privileged = false) => transport(new URL('/rest/v1/rpc/' + name, config.apiUrl), {
    method: 'POST', headers: { apikey: privileged ? config.serviceKey : config.publicKey,
      Authorization: privileged ? 'Bearer ' + config.serviceKey : token, 'Content-Type': 'application/json' },
    body: JSON.stringify(data), signal: AbortSignal.timeout(8000),
  })
  const authAdmin = (path, data, redirect) => {
    const url = new URL('/auth/v1/' + path, config.apiUrl)
    if (redirect) url.searchParams.set('redirect_to', redirect)
    return transport(url, {
      method: 'POST', headers: { apikey: config.serviceKey, Authorization: 'Bearer ' + config.serviceKey,
        'Content-Type': 'application/json' }, body: JSON.stringify(data), signal: AbortSignal.timeout(8000),
    })
  }

  let ticket
  let delivered = false
  try {
    const proof = hex(crypto.getRandomValues(new Uint8Array(32)))
    const digest = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(proof)))
    const prepared = await rpc('campuslink_prepare_admin_invitation', {
      p_id: action === 'invite' ? crypto.randomUUID() : payload.id,
      p_action: action, p_email: payload.email ?? null, p_name: payload.name ?? null, p_digest: digest,
    })
    if (!prepared.ok) {
      const issue = await prepared.json().catch(() => null)
      const messages = {
        '42501': [403, 'Verify your Super Administrator access.'],
        '22023': [400, 'Enter a valid name and email address.'],
        PT409: [409, 'This address already has an account or invitation.'],
        PT429: [429, 'Wait one minute before resending.'],
      }
      const [status, error] = messages[issue?.code] ?? [503, 'Could not prepare the invitation.']
      return reply({ error }, status)
    }
    ticket = await prepared.json()
    if (!ticket.user_id) {
      const created = await authAdmin('admin/users', {
        id: ticket.id, email: ticket.email, email_confirm: false, app_metadata: { campuslink_admin_invitation: ticket.id },
      })
      if (!created.ok) throw new Error('Provisioning unavailable')
    }
    const target = await rpc('campuslink_admin_delivery_target', { p_id: ticket.id, p_generation: ticket.generation })
    if (!target.ok) throw new Error('Invitation unavailable')
    const { email, confirmed } = await target.json()
    const redirect = new URL('/admin/accept', origin)
    redirect.searchParams.set('invitation', ticket.id)
    redirect.searchParams.set('proof', proof)
    const mail = await authAdmin(confirmed ? 'recover' : 'invite', { email }, redirect.href)
    delivered = mail.ok
  } catch {
    // Provider responses, credentials, and invitation proofs stay server-side.
  }
  if (!ticket) return reply({ error: 'Could not prepare the invitation.' }, 503)
  try {
    const recorded = await rpc('campuslink_record_admin_delivery', {
      p_id: ticket.id, p_generation: ticket.generation, p_delivered: delivered,
    }, true)
    if (!recorded.ok) return reply({ error: 'Delivery status is uncertain. Refresh before resending.' }, 503)
  } catch {
    return reply({ error: 'Delivery status is uncertain. Refresh before resending.' }, 503)
  }
  if (!delivered) return reply({ error: 'Delivery was not confirmed. Review the pending invitation before resending.' }, 502)
  return reply({ id: ticket.id }, 200)
}
