import { CompactSearch, CompactToolbar } from '../ui/CompactControls'
import { ResultState } from '../ui/InteractionControls'
import { BentoGrid } from '../ui/EditorialLayout'
import { Settings } from 'lucide-react'
import { VisualAvatar } from '../ui/VisualMedia'
import { readManagementAccess } from './clubManagementAccess'
import { ManagementPages } from './ClubManagementControls'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import EventDiscoveryPage from './events/EventDiscoveryPage'
import { PostsFeed } from './ClubPosts'
import useAsyncLoad from '../lib/useAsyncLoad'
import { ApplicationCard, ClubDateTime, ClubLoadError, ClubPageControls } from './ClubComponents'
import { ClubAboutContacts, ClubCommunication } from './ClubCommunication'
import { clubJoiningLabel, clubSummaries } from './clubCommunicationApi'
import { ClubMembership, JoinedClubs } from './ClubMembership'
import { ClubDiscoveryBanner, StudentClubCard, StudentClubHero } from './StudentClubVisuals'
import {
  clubsPageSize, dismissClubApplication, getActiveClubs, getClub, getClubInactiveNotice, getLedClubs,
  getMyApplications, submitClubApplication, withdrawClubApplication, type Club, type ClubApplication,
} from './clubsApi'

const clubDate = new Intl.DateTimeFormat('en-MY', { dateStyle: 'medium', timeZone: 'Asia/Kuala_Lumpur' })

function ClubGrid({ loadPage, emptyMessage, userId, showStatus = false }: {
  loadPage: (page: number, signal: AbortSignal) => Promise<Club[]>
  emptyMessage: string
  userId: string
  showStatus?: boolean
}) {
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const load = useCallback(async (signal: AbortSignal) => {
    const clubs = await loadPage(page,signal)
    const summaries = await clubSummaries(clubs.map(club=>club.id),signal).catch(()=>[])
    return clubs.map(club=>({club,summary:summaries.find(record=>record.club_id===club.id)}))
  }, [loadPage, page])
  const result = useAsyncLoad(load, 'Could not load clubs.', revision, 275)
  return (
    <>
      {!result && <ResultState kind="loading">Loading clubs…</ResultState>}
      {result?.error && <ResultState kind="error" retry={() => setRevision((value) => value + 1)}>{result.error}</ResultState>}
      {result?.data && (
        <>
          {result.data.length === 0 ? <ResultState kind="empty">{page === 0 ? emptyMessage : 'There are no clubs on this page.'}</ResultState> : (
            <div className="student-club-grid">
              {result.data.slice(0, clubsPageSize).map(({club,summary}) => (
                <StudentClubCard key={club.id} club={club} userId={userId} led={showStatus} membership={summary ? clubJoiningLabel(summary)+' · '+summary.member_count+' members' : undefined} />
              ))}
            </div>
          )}
          <ManagementPages page={page} count={result.data.length} onPage={setPage} />
        </>
      )}
    </>
  )
}

export function ExploreClubs({ userId }: { userId: string }) {
  const [search, setSearch] = useState('')
  const loadPage = useCallback((page: number, signal: AbortSignal) => getActiveClubs(page, signal, search), [search])
  return (
    <section className="club-student-list" aria-labelledby="clubs-explore-title">
      <ClubDiscoveryBanner />
      <CompactToolbar className="student-club-search" aria-label="Club search"><CompactSearch label="Search clubs by name" value={search} change={value => setSearch(value.slice(0,120))} /></CompactToolbar>
      <ClubGrid key={search} userId={userId} loadPage={loadPage} emptyMessage={search.trim() ? 'No clubs match your search. Try another name.' : 'There are no active clubs yet.'} />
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
      <header className="student-club-section-heading"><h2 id="my-clubs-title">My Clubs</h2><Link to="/clubs" className="student-club-text-link">Explore Clubs</Link></header>
      <section aria-labelledby="led-clubs-title">
        <h3 id="led-clubs-title">Clubs you lead</h3>
        <ClubGrid key={revision} userId={userId} loadPage={loadPage} emptyMessage="You don’t lead any clubs yet." showStatus />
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
  // Returning from a native photo picker can focus the window. Keep this Club
  // mounted through that recheck so the selected file and editor survive.
  const result = useAsyncLoad(load, 'Could not load this club.', revision, 0, undefined, true, false)
  const active = result?.data?.status === 'active'
  const loadManagement = useCallback((signal: AbortSignal) => active ? readManagementAccess(clubId, userId, signal) : Promise.resolve(null), [active, clubId, userId])
  const management = useAsyncLoad(loadManagement, 'Management access unavailable.', revision)
  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1)
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])

  if (!result) return <ResultState kind="loading">Loading club…</ResultState>
  if (result.error) return <ResultState kind="error" retry={() => setRevision((value) => value + 1)}>{result.error}</ResultState>
  if (!result.data) return <section aria-label="Club unavailable">
    <ResultState kind="error">This club is unavailable or you don’t have access to it.</ResultState>
    <div className="clubs-actions"><Link className="cl-button" to="/clubs/mine">My Clubs</Link><Link className="cl-button" data-variant="ghost" to="/clubs">Explore Clubs</Link></div>
  </section>

  const club = result.data
  const isLeader = club.leader_id === userId
  const leaderIdentity = <div className="student-club-identity-row">
    <VisualAvatar name={club.leaderName} />
    <div><strong>{club.leader_id ? club.leaderName ?? 'Name unavailable' : 'Leadership vacant'}</strong>
      <div className="student-club-meta">Club Leader · Founded <time dateTime={club.created_at}>{clubDate.format(new Date(club.created_at))}</time></div>
    </div>
  </div>
  return (
    <article className={`student-club-page ${about ? 'club-management-surface club-about' : 'club-home'}`}>
      <StudentClubHero club={club} userId={userId} membership={active ? <ClubCommunication clubId={club.id} /> : undefined} />
      {about && club.status !== 'active' && (
        <InactiveClubNotice
          key={`${club.id}:${club.status}`}
          clubId={club.id}
          status={club.status}
          refreshClub={() => setRevision((value) => value + 1)}
        />
      )}
      <section className="student-club-leadership" aria-label="Club leadership">
        {active && about ? <ClubAboutContacts clubId={club.id} fallback={leaderIdentity} /> : leaderIdentity}
        {management?.data && <Link className="cl-button" data-variant="primary" to={`/clubs/${club.id}/manage`}><Settings size={16} aria-hidden="true" />Open Club Management</Link>}
          {about && !club.leader_id && <p>A pending nomination grants leadership only after acceptance. Existing memberships keep their terms.</p>}
      </section>
      <BentoGrid>
        {about && <ClubMembership club={club} userId={userId} isLeader={isLeader} />}
        {!about && <div data-wide className="student-club-activity">
          <EventDiscoveryPage userId={userId} />
          <section aria-label="Recent Club Announcements"><PostsFeed embedded /></section>
        </div>}
      </BentoGrid>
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
    <div className="clubs-columns club-management-surface club-applications student-club-applications">
      <section className="section-card clubs-form-card" aria-labelledby="clubs-submit-title">
        <h2 id="clubs-submit-title">Apply to create a club</h2>
        <p className="student-club-meta">The university reviews new club applications before a club appears in the directory.</p>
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
        {!result && <ResultState kind="loading">Loading your applications…</ResultState>}
        {result?.error && <ClubLoadError message={result.error} retry={() => setRevision((value) => value + 1)} />}
        {result?.data && (
          <>
            {result.data.length === 0 ? <ResultState kind="empty">{page === 0 ? 'You have no visible club applications.' : 'There are no applications on this page.'}</ResultState> : (
              <div className="clubs-list">
                {result.data.slice(0, clubsPageSize).map((application) => (
                  <ApplicationCard key={application.id} application={application} student>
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
