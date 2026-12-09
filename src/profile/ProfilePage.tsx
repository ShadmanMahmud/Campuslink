import { useEffect, useState } from 'react'
import { loadStudentProfile, saveStudentProfile } from './studentProfile'
import { StudentProfileView } from './StudentProfileView'

export default function ProfilePage({ userId, onSaved }: { userId: string; onSaved?: () => void }) {
  const [profile, setProfile] = useState<Awaited<ReturnType<typeof loadStudentProfile>> | null>(null)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    loadStudentProfile(userId, controller.signal).then(result => {
      if (!controller.signal.aborted) setProfile(result)
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setLoadError(error instanceof Error ? error.message : 'Could not load your profile. Please try again.')
      }
    })
    return () => controller.abort()
  }, [userId, attempt])

  const current = profile?.id === userId ? profile : null
  return <StudentProfileView key={userId} profile={current} loadError={loadError} retry={() => {
    setLoadError('')
    setAttempt(value => value + 1)
  }} saveDetails={async details => {
    if (!current) return
    const saved = await saveStudentProfile(current.id, details)
    setProfile({ ...current, ...saved })
    onSaved?.()
  }} />
}
