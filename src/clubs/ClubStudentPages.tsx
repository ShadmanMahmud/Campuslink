import { CompactSearch, CompactToolbar } from '../ui/CompactControls'
import { ManagementPages } from './ClubManagementControls'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import ClubHomeEventActions from './ClubHomeEventActions'
import EventDiscoveryPage from './events/EventDiscoveryPage'
import { PostsFeed } from './ClubPosts'
import useAsyncLoad from '../lib/useAsyncLoad'
import { ApplicationCard, ClubDateTime, ClubLoadError, ClubPageControls } from './ClubComponents'
import { ClubMembership, JoinedClubs } from './ClubMembership'
import {
  clubsPageSize, dismissClubApplication, getActiveClubs, getClub, getClubInactiveNotice, getLedClubs,
  getMyApplications, submitClubApplication, withdrawClubApplication, type Club, type ClubApplication,
} from './clubsApi'

const clubDate = new Intl.DateTimeFormat('en-MY', { dateStyle: 'medium', timeZone: 'Asia/Kuala_Lumpur' })

function ClubGrid({ loadPage, emptyMessage, showStatus = false }: {
  loadPage: (page: number, signal: AbortSignal) => Promise<Club[]>
  emptyMessage: string
  showStatus?: boolean
}) {
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const load = useCallback((signal: AbortSignal) => loadPage(page, signal), [loadPage, page])
  const result = useAsyncLoad(load, 'Could not load clubs.', revision, 275)
  return (
    <>
      {!result && <p role="status">Loading clubs…</p>}
      {result?.error && <ClubLoadError message={result.error} retry={() => setRevision((value) => value + 1)} />}
      {result?.data && (
        <>
          {result.data.length === 0 ? <p>{page === 0 ? emptyMessage : 'There are no clubs on this page.'}</p> : (
            <div className="section-grid clubs-grid">
              {result.data.slice(0, clubsPageSize).map((club) => (
                <article className="section-card clubs-card" key={club.id}>
                  <div className="clubs-card-heading">
                    <h3><Link to={`/clubs/${club.id}`}>{club.name}</Link></h3>
                    {showStatus && <><span className="clubs-status">Club Leader</span><span className="clubs-status" data-status={club.status}>{club.status}</span></>}
                  </div>
                  <p className="clubs-description club-directory-preview">{club.description}</p>
                </article>
              ))}
            </div>
          )}
          <ManagementPages page={page} count={result.data.length} onPage={setPage} />
        </>
      )}
    </>
  )
}

export function ExploreClubs() {
  const [search, setSearch] = useState('')
  const loadPage = useCallback((page: number, signal: AbortSignal) => getActiveClubs(page, signal, search), [search])
  return (
    <section className="club-student-list" aria-labelledby="clubs-explore-title">
      <h2 id="clubs-explore-title">Explore Clubs</h2>
      <CompactToolbar aria-label="Club search"><CompactSearch label="Search clubs by name" value={search} change={value => setSearch(value.slice(0,120))} /></CompactToolbar>
      <ClubGrid key={search} loadPage={loadPage} emptyMessage={search.trim() ? 'No clubs match your search. Try another name.' : 'There are no active clubs yet.'} />
    </section>
  )
}

export function MyClubs({ userId }: { userId: string }) {
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1)
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])

  const loadPage = useCallback((page: number, signal: AbortSignal) => getLedClubs(userId, page, signal), [userId])
  return (
    <section className="club-student-list" aria-labelledby="my-clubs-title">
      <h2 id="my-clubs-title">My Clubs</h2>
      <section aria-labelledby="led-clubs-title">
        <h3 id="led-clubs-title">Clubs you lead</h3>
        <ClubGrid key={revision} loadPage={loadPage} emptyMessage="You don’t lead any clubs yet." showStatus />
      </section>
      <JoinedClubs key={revision} userId={userId} />
    </section>
  )
}

function InactiveClubNotice({ clubId, status, refreshClub }: {
  clubId: string
  status: 'suspended' | 'archived'
  refreshClub: () => void
}) {
  const [revision, setRevision] = useState(0)
  const load = useCallback((signal: AbortSignal) => getClubInactiveNotice(clubId, signal), [clubId])
  const result = useAsyncLoad(load, 'Could not load the student-facing explanation.', revision)
  const notice = result?.data?.unavailable === false ? result.data.notice : null

  return (
    <section className="clubs-management" aria-labelledby="club-notice-title">
      <h3 id="club-notice-title">{status === 'suspended' ? 'Club suspended' : 'Club archived'}</h3>
      {!result && <p role="status">Loading the student-facing explanation…</p>}
      {result?.error && <ClubLoadError message={result.error} retry={() => setRevision((value) => value + 1)} />}
      {result?.data?.unavailable && <p>Student-facing explanations are unavailable until the club database update is applied.</p>}
      {result?.data?.unavailable === false && (
        notice?.status && notice.status !== status ? (
          <ClubLoadError message="The club’s status has changed." retry={refreshClub} />
        ) : (
          <>
            <p className="clubs-description">{notice?.student_notice ?? 'No student-facing reason has been published.'}</p>
            {notice?.effective_at && <p>Effective <ClubDateTime value={notice.effective_at} /></p>}
          </>
        )
      )}
    </section>
  )
}

export function ClubDetails({ userId, about = false }: { userId: string; about?: boolean }) {
  const { clubId = '' } = useParams()
  return <ClubDetailsContent key={`${userId}:${clubId}:${about}`} userId={userId} about={about} />
}
function ClubDetailsContent({ userId, about }: { userId: string; about: boolean }) {
  const { clubId = '' } = useParams()
  const [revision, setRevision] = useState(0)
  const load = useCallback((signal: AbortSignal) => getClub(clubId, signal), [clubId])
  const result = useAsyncLoad(load, 'Could not load this club.', revision)
  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1)
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])

  if (!result) return <p role="status">Loading club…</p>
  if (result.error) return <ClubLoadError message={result.error} retry={() => setRevision((value) => value + 1)} />
  if (!result.data) return <p>This club is unavailable or you don’t have access to it. <Link to="/clubs/mine">My Clubs</Link> · <Link to="/clubs">Explore Clubs</Link></p>

  const club = result.data
  const isLeader = club.leader_id === userId
  return (
    <article className={about ? 'section-card clubs-card club-management-surface club-about' : 'section-card clubs-card club-home'}>
      <div className="clubs-card-heading">
        <h2>{club.name}</h2>
        <span className="clubs-status" data-status={club.status}>{club.status}</span>
      </div>
      {about && <>
      <p className="club-about-summary">{club.description.length > 240 ? club.description.slice(0,240) + '…' : club.description}</p>
      {!club.leader_id && <div className="club-active-warning"><strong>Leadership Vacant</strong><p>A pending nomination grants leadership only after acceptance. Existing memberships keep their terms.</p></div>}
 {club.status !== 'active' && (
        <InactiveClubNotice
          key={`${club.id}:${club.status}`}
          clubId={club.id}
          status={club.status}
          refreshClub={() => setRevision((value) => value + 1)}
        />
      )}
      <ClubMembership club={club} userId={userId} isLeader={isLeader} />
      <details className="club-details"><summary>Club Details</summary>
        {club.leader_id && <p>Club leader <strong>{club.leaderName ?? 'Name unavailable'}</strong></p>}
        {club.description.length > 240 && <p className="clubs-description">{club.description}</p>}
        <p>Created <time dateTime={club.created_at}>{clubDate.format(new Date(club.created_at))}</time></p>
      </details>

      </>}
      {!about && <><p className="club-home-description">{club.description}</p><ClubHomeEventActions clubId={club.id} leaderId={club.leader_id} active={club.status === 'active'} userId={userId} /><EventDiscoveryPage userId={userId} embedded /><section aria-label="Recent Club Announcements"><PostsFeed embedded /></section></>}
    </article>
  )
}

export function ClubApplications({ userId }: { userId: string }) {
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string,string>>({})
  const [applicationDirty, setApplicationDirty] = useState(false)
  const [notice, setNotice] = useState('')
  const [busyId, setBusyId] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionNotice, setActionNotice] = useState('')
  const load = useCallback((signal: AbortSignal) => getMyApplications(userId, page, signal), [userId, page])
  const result = useAsyncLoad(load, 'Could not load your club applications.', revision)

  async function changeApplication(application: ClubApplication) {
    if (busyId || saving) return

    const withdrawing = application.status === 'pending'
    if (withdrawing && !window.confirm(`Withdraw your request for “${application.name}”? It will leave the administrator’s review queue.`)) return

    setBusyId(application.id)
    setActionError('')
    setActionNotice('')
    try {
      const failure = withdrawing
        ? await withdrawClubApplication(application.id)
        : await dismissClubApplication(application.id)
      if (withdrawing && failure?.code === 'P0002') {
        setActionError('This request is no longer pending. An administrator may have already approved or rejected it. Check the updated status below.')
        return
      }
      if (failure) throw failure

      setActionNotice(withdrawing ? 'Request withdrawn.' : 'Application removed from My Applications.')
      if (!withdrawing && page > 0 && result?.data?.length === 1) setPage(page - 1)
    } catch {
      setActionError(withdrawing
        ? 'Could not confirm withdrawal. Check the updated status before trying again.'
        : 'Could not confirm removal. Check the updated list before trying again.')
    } finally {
      setRevision((value) => value + 1)
      setBusyId('')
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || busyId) return

    const form = event.currentTarget
    const fields = new FormData(form)
    const name = String(fields.get('name') ?? '').trim()
    const description = String(fields.get('description') ?? '').trim()
    setError('')
    setNotice('')
    const invalid: Record<string,string> = {}
    if (name.length < 3 || name.length > 120) invalid.name = 'Enter 3–120 characters.'
    if (description.length < 10 || description.length > 3000) invalid.description = 'Enter 10–3,000 characters.'
    setFieldErrors(invalid)
    if (Object.keys(invalid).length) {
      setError('Enter a club name of 3–120 characters and a description of 10–3,000 characters.')
      return
    }

    setSaving(true)
    try {
      await submitClubApplication(name, description)
      form.reset(); setApplicationDirty(false)
      setNotice('Application submitted for review.')
      setPage(0)
      setRevision((value) => value + 1)
    } catch {
      setError('Could not confirm submission. Check your applications before trying again.')
      setPage(0)
      setRevision((value) => value + 1)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="clubs-columns club-management-surface club-applications">
      <section className="section-card clubs-form-card" aria-labelledby="clubs-submit-title">
        <h2 id="clubs-submit-title">Apply to create a club</h2>
        <form className="auth-form clubs-form" onSubmit={submit} onInvalidCapture={event => { const field=event.target as HTMLInputElement;setFieldErrors(current=>({...current,[field.name]:field.validationMessage})) }} onInput={event => { setApplicationDirty(true); const field=event.target as HTMLInputElement;setFieldErrors(current=>({...current,[field.name]:''})) }}>
          <label>Club name
            <input name="name" required minLength={3} maxLength={120} disabled={saving} aria-invalid={!!fieldErrors.name} aria-describedby={fieldErrors.name ? 'club-application-name-error' : undefined} />{fieldErrors.name && <small className="auth-error" id="club-application-name-error">{fieldErrors.name}</small>}
          </label>
          <label>Description
            <textarea name="description" required minLength={10} maxLength={3000} rows={4} disabled={saving} aria-invalid={!!fieldErrors.description} aria-describedby={fieldErrors.description ? 'club-application-description-error' : undefined} />{fieldErrors.description && <small className="auth-error" id="club-application-description-error">{fieldErrors.description}</small>}
          </label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          {notice && <p className="profile-success" role="status">{notice}</p>}
          <div className="clubs-actions"><button className="auth-button" type="submit" disabled={saving || Boolean(busyId)}>{saving ? 'Submitting…' : 'Submit application'}</button><button type="button" className="clubs-secondary" disabled={saving || Boolean(busyId)} onClick={event => { if (!applicationDirty || window.confirm('Discard this application draft?')) { event.currentTarget.form?.reset(); setApplicationDirty(false); setFieldErrors({}); setError(''); setNotice('') } }}>Cancel</button></div>
        </form>
      </section>

      <section aria-labelledby="clubs-applications-title">
        <h2 id="clubs-applications-title">My Applications</h2>
        {actionError && <p className="auth-error" role="alert">{actionError}</p>}
        {actionNotice && <p className="profile-success" role="status">{actionNotice}</p>}
        {!result && <p role="status">Loading your applications…</p>}
        {result?.error && <ClubLoadError message={result.error} retry={() => setRevision((value) => value + 1)} />}
        {result?.data && (
          <>
            {result.data.length === 0 ? <p>{page === 0 ? 'You have no visible club applications.' : 'There are no applications on this page.'}</p> : (
              <div className="clubs-list">
                {result.data.slice(0, clubsPageSize).map((application) => (
                  <ApplicationCard key={application.id} application={application}>
                    <div className="clubs-actions">
                      <button
                        className="clubs-secondary"
                        type="button"
                        disabled={saving || Boolean(busyId)}
                        onClick={() => void changeApplication(application)}
                      >
                        {busyId === application.id
                          ? application.status === 'pending' ? 'Withdrawing…' : 'Removing…'
                          : application.status === 'pending' ? 'Withdraw Request' : 'Remove from My Applications'}
                      </button>
                    </div>
                  </ApplicationCard>
                ))}
              </div>
            )}
            <ClubPageControls page={page} count={result.data.length} disabled={saving || Boolean(busyId)} onPage={setPage} />
          </>
        )}
      </section>
    </div>
  )
}
