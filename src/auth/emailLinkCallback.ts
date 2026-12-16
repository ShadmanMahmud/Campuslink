const proofPattern = /^[A-Za-z0-9_-]{20,256}$/
const callbackKeys = ['signup_token', 'administrator_invite_token', 'administrator_resend_token'] as const
export type EmailLink = { type: 'signup' | 'invite' | 'recovery'; token: string | null; invitationId: string | null }

export function readEmailLink(path: string, search: string, hash: string): EmailLink | null {
  const fragment = new URLSearchParams(hash.slice(1))
  const keys = callbackKeys.filter(key => fragment.has(key))
  if (!keys.length || (path !== '/login' && path !== '/admin/accept')) return null
  const key = keys[0]
  const values = fragment.getAll(key)
  const token = keys.length === 1 && values.length === 1 && proofPattern.test(values[0]) ? values[0] : null
  if (path === '/login') return { type: 'signup', token: key === 'signup_token' ? token : null, invitationId: null }
  const invitationId = new URLSearchParams(search).get('invitation')
  return { type: key === 'administrator_resend_token' ? 'recovery' : 'invite',
    token: key !== 'signup_token' && invitationId ? token : null, invitationId }
}

export function cleanEmailLinkHash(hash: string) {
  const fragment = new URLSearchParams(hash.slice(1))
  callbackKeys.forEach(key => fragment.delete(key))
  return fragment.toString()
}
