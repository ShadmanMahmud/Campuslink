import { supabase } from './supabase'

export async function readProtectedFile(bucket: string, path: string, signal: AbortSignal) {
  // Existing builds can use the legacy route until the hosted worker is
  // installed. The enabled path never retries through direct Storage.
  if (import.meta.env?.VITE_PROTECTED_FILE_DELIVERY !== 'true') {
    const { data, error } = await supabase.storage.from(bucket).download(path, undefined, { signal, cache: 'no-store' })
    if (error) throw error
    return data
  }
  const { data, error } = await supabase.auth.getSession()
  if (error || !data.session) throw new Error('Sign in to view this file.')
  const response = await fetch(new URL('/functions/v1/protected-file', import.meta.env?.VITE_SUPABASE_URL), {
    method: 'POST',
    headers: {
      apikey: import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${data.session.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ bucket, path }),
    cache: 'no-store',
    redirect: 'error',
    signal,
  })
  if (!response.ok) {
    throw Object.assign(new Error('File unavailable.'), { statusCode: String(response.status) })
  }
  return response.blob()
}
