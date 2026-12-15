export const studentSuspensionEvent = 'campuslink:student-suspension'

export function reportStudentSuspension(error: {code?: string; message?: string}) {
  if (error.code === '42501' && error.message === 'Student account participation is suspended.' && typeof window !== 'undefined') {
    window.dispatchEvent(new Event(studentSuspensionEvent))
  }
}

export const governanceFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init)
  if (response.status === 403) {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (/\/rest\/v1(?:\/|\?|$)/.test(url)) {
      // Keep the original body available to Supabase and preserve other denials.
      void response.clone().json().then(error => {
        if (error && typeof error === 'object') reportStudentSuspension(error)
      }).catch(() => undefined)
    }
  }
  return response
}
