import { TabNavigation } from '../ui/InteractionControls'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import useAsyncLoad from '../lib/useAsyncLoad'
import { ApplicationCard, ClubLoadError, ClubPageControls } from './ClubComponents'
import { clubsPageSize, getPendingApplications, reviewClubApplication, type ClubApplication } from './clubsApi'
import ManageClubs from './ManageClubs'
import ClubApplicationHistory from './ClubApplicationHistory'

let queueSubscriptionId = 0

export default function ClubsAdmin({ recheckAccess }: { recheckAccess: () => void }) {
  const location = useLocation()
  const tabs = [['pending-applications', 'Pending Applications'], ['manage-clubs', 'Manage Clubs'], ['application-history', 'Application History']] as const
  const params = new URLSearchParams(location.search)
  const requested = params.get('tab')
  const tab = tabs.find(([value]) => value === requested)?.[0] ?? (location.hash === '#manage-clubs' ? 'manage-clubs' : 'pending-applications')
  function destination(value: string) {
    const next = new URLSearchParams(location.search); next.set('tab', value)
    return { pathname: location.pathname, search: `?${next}`, hash: '' }
  }
  return <section aria-label="Club Administration">
    <h1>Club Administration</h1>
    <TabNavigation className="clubs-nav club-admin-tabs" aria-label="Club Administration categories">{tabs.map(([value, label]) => <Link key={value} to={destination(value)} aria-current={tab === value ? 'page' : undefined}>{label}</Link>)}</TabNavigation>
    {tab === 'pending-applications' ? <PendingApplications recheckAccess={recheckAccess} /> : tab === 'manage-clubs' ? <ManageClubs recheckAccess={recheckAccess} /> : <ClubApplicationHistory recheckAccess={recheckAccess} />}
  </section>
}

function PendingApplications({ recheckAccess }: { recheckAccess: () => void }) {
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [busyId, setBusyId] = useState('')
  const [rejectingId, setRejectingId] = useState('')
  const [rejectionReason, setRejectionReason] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const load = useCallback((signal: AbortSignal) => getPendingApplications(page, signal), [page])
  const result = useAsyncLoad(load, 'Could not load the review queue.', revision)

  useEffect(() => {
    const reloadQueue = () => setRevision((value) => value + 1)
    const channel = supabase.channel(`club-application-withdrawals-${++queueSubscriptionId}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'club_applications',
        filter: 'status=eq.withdrawn',
      }, reloadQueue)
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') reloadQueue()
      })

    window.addEventListener('focus', reloadQueue)
    return () => {
      window.removeEventListener('focus', reloadQueue)
      void supabase.removeChannel(channel)
    }
  }, [])

  function refresh() {
    setRejectingId('')
    setRevision((value) => value + 1)
  }

  async function review(application: ClubApplication, decision: 'approved' | 'rejected', reason: string | null) {
    if (busyId) return
    setError('')
    setNotice('')
    setBusyId(application.id)

    try {
      const failure = await reviewClubApplication(application.id, decision, reason)
      if (failure?.code === '42501') {
        recheckAccess()
        return
      }
      if (failure?.code === 'P0002') {
        setError('This application is no longer pending. The queue has been refreshed.')
        refresh()
        return
      }
      if (failure?.code === '22023' && decision === 'approved') {
        setError('Approval was declined. Check that the applicant still has a verified Taylor’s account.')
        return
      }
      if (failure) throw failure

      setNotice(decision === 'approved' ? 'Club approved and added to the directory.' : 'Application rejected.')
      if (page > 0 && result?.data?.length === 1) setPage(page - 1)
      refresh()
    } catch {
      setError('Could not confirm the decision. Refresh the queue before trying again.')
    } finally {
      setBusyId('')
    }
  }

  function submitRejection(event: FormEvent<HTMLFormElement>, application: ClubApplication) {
    event.preventDefault()
    const reason = rejectionReason.trim()
    if (!reason || reason.length > 1000) {
      setNotice('')
      setError('Enter a rejection reason of 1–1,000 characters.')
      return
    }
    void review(application, 'rejected', reason)
  }

  return (
    <>
      <section aria-label="Pending Applications">
        <div className="clubs-actions">
          <button className="clubs-secondary" type="button" onClick={refresh} disabled={!result || Boolean(busyId)}>Refresh Queue</button>
        </div>
        {!result && <p role="status">Loading the review queue…</p>}
        {result?.error && <ClubLoadError message={result.error} retry={refresh} />}
        {error && <p className="auth-error" role="alert">{error}</p>}
        {notice && <p className="profile-success" role="status">{notice}</p>}
        {result?.data && (
          <>
            {result.data.length === 0 ? <p>{page === 0 ? 'There are no pending applications.' : 'There are no pending applications on this page.'}</p> : (
              <div className="clubs-list">
                {result.data.slice(0, clubsPageSize).map((application) => (
                  <ApplicationCard key={application.id} application={application}>
                    {rejectingId === application.id ? (
                      <form className="auth-form clubs-form" onSubmit={(event) => submitRejection(event, application)}>
                        <label>Rejection reason
                          <textarea
                            name="reason"
                            rows={3}
                            required
                            maxLength={1000}
                            value={rejectionReason}
                            onChange={(event) => setRejectionReason(event.target.value)}
                            disabled={Boolean(busyId)}
                          />
                        </label>
                        <div className="clubs-actions">
                          <button className="auth-button" type="submit" disabled={Boolean(busyId)}>Confirm rejection</button>
                          <button className="clubs-secondary" type="button" disabled={Boolean(busyId)} onClick={() => setRejectingId('')}>Cancel</button>
                        </div>
                      </form>
                    ) : (
                      <div className="clubs-actions">
                        <button className="auth-button" type="button" disabled={Boolean(busyId)} onClick={() => void review(application, 'approved', null)}>Approve</button>
                        <button className="clubs-secondary" type="button" disabled={Boolean(busyId)} onClick={() => {
                          setError('')
                          setNotice('')
                          setRejectionReason('')
                          setRejectingId(application.id)
                        }}>Reject</button>
                      </div>
                    )}
                    {busyId === application.id && <p role="status">Saving decision…</p>}
                  </ApplicationCard>
                ))}
              </div>
            )}
            <ClubPageControls page={page} count={result.data.length} disabled={Boolean(busyId)} onPage={setPage} />
          </>
        )}
      </section>
    </>
  )
}
