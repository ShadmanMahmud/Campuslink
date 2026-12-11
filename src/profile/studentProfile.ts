import { supabase } from '../lib/supabase'
import { isStudentEmail } from '../auth/studentEmail'

const profileFields = 'full_name, course'
const university = "Taylor's University"

type ProfileDetails = {
  full_name: string | null
  course: string | null
}

export function profileIsComplete(details: ProfileDetails | null | undefined) {
  return Boolean(details?.full_name?.trim() && details.course?.trim())
}

export async function loadStudentProfileCompletion(id: string, signal: AbortSignal) {
  return profileIsComplete(await findProfile(id, signal))
}

async function findProfile(id: string, signal: AbortSignal) {
  const { data, error } = await supabase
    .from('profiles')
    .select(profileFields)
    .eq('id', id)
    .abortSignal(signal)
    .maybeSingle()

  if (error) throw error
  return data
}

// The account menu uses the same current-student scope as the Profile page.
export async function loadStudentProfileName(id: string, signal: AbortSignal) {
  const { data, error } = await supabase.from('profiles').select('full_name').eq('id', id).abortSignal(signal).maybeSingle()
  if (error) throw error
  return data?.full_name?.trim() || null
}

export async function loadStudentProfile(expectedId: string, signal: AbortSignal) {
  const { data: { user }, error } = await supabase.auth.getUser()
  signal.throwIfAborted()
  if (error || !user || user.id !== expectedId) {
    throw new Error('Could not verify your session. Log in again and retry.')
  }

  const email = user.email
  if (!email || !isStudentEmail(email) || !user.email_confirmed_at) {
    throw new Error('Verify your Taylor’s student email to access your profile.')
  }

  const identity = {
    id: user.id,
    email,
    university,
    student_id: email.slice(0, email.lastIndexOf('@')),
  }

  let details = await findProfile(user.id, signal)
  signal.throwIfAborted()
  if (!details) {
    const { data, error } = await supabase
      .from('profiles')
      .insert({ ...identity, full_name: '', course: '' })
      .select(profileFields)
      .abortSignal(signal)
      .single()

    // Another tab may have created this student's profile after our first read.
    if (error?.code === '23505') {
      details = await findProfile(user.id, signal)
    } else if (error) {
      throw error
    } else {
      details = data
    }

    if (!details) throw new Error('Could not load the newly created profile. Please retry.')
  }

  return { ...identity, ...details }
}

export async function saveStudentProfile(id: string, details: ProfileDetails) {
  const { data, error } = await supabase
    .from('profiles')
    .update(details)
    .eq('id', id)
    .select(profileFields)
    .single()

  if (error) throw error
  return data
}
