import { useConfirmation } from '../ui/useConfirmation'
import { ArrowLeft } from 'lucide-react'
import { useCallback, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import useAsyncLoad from '../lib/useAsyncLoad'
import { ClubLoadError } from './ClubComponents'
import { getClub } from './clubsApi'
import { ClubJoinApprovals, Feedback, SettingsForm } from './ClubMembership'
import { ManageInvitations } from './ClubInvitations'
import { getMembership, saveSettings, joinPolicyLabels } from './membershipApi'
import { getOfficerPermissions } from './officersApi'
import useClubRefresh from './useClubRefresh'
import useMembershipAction from './useMembershipAction'
import { ClubPaymentProofQueue } from './ClubPaymentProofs'
import { showClubPaymentProofs } from './paymentProofApi'

export default function ClubManagementPage({ userId, kind, preview }: { userId: string; kind: 'settings' | 'invitations'; preview?: ReactNode }) {
  const { clubId = '' } = useParams()
  const navigate = useNavigate()
  const focus = useClubRefresh()
  const action = useMembershipAction()
  const confirmation = useConfirmation()
  const load = useCallback(async (signal: AbortSignal) => {
    const [club, membership, permissions] = await Promise.all([
      getClub(clubId, signal), getMembership(clubId, userId, signal), getOfficerPermissions(clubId, signal),
    ])
    return { club, settings: membership.settings, permissions }
  }, [clubId, userId])
  const result = useAsyncLoad(load, 'Could not load club management access.', focus.revision + action.revision,
    0, undefined, kind === 'invitations', false)
  if (!result) return <p role="status">Checking club access…</p>
  if (result.error) return <ClubLoadError message={result.error} retry={focus.refresh} />
  const { club, settings, permissions } = result.data!
  const allowed = club?.status === 'active' && (kind === 'settings'
    ? club.leader_id === userId
    : permissions.manage_invitations && settings?.mode === 'restricted')
  if (!allowed || !club) return <p role="alert">This management page is unavailable for this club or account. <Link to={'/clubs/' + clubId}>Back to club</Link></p>
  return (
    <section className={`section-card clubs-card club-management-surface${kind === 'invitations' ? ' club-invitation-management' : ''}`}>
      {kind === 'settings' && <Link className="cl-button" data-variant="ghost" to={'/clubs/' + clubId}><ArrowLeft size={16} aria-hidden="true" />Back to club details</Link>}
      <h2>{kind === 'settings' ? 'Club Settings' : 'Manage Invitations'}</h2>
      {kind === 'settings' && <section className="management-section" aria-labelledby="club-general-title">
        <h3 id="club-general-title">General information</h3><dl className="management-settings-facts">
          <div><dt>Club name</dt><dd>{club.name}</dd></div><div><dt>Description</dt><dd>{club.description}</dd></div>
        </dl></section>}
      {confirmation.dialog}
      <Feedback {...action.feedback} />
      {kind === 'settings' ? (
        <section className="management-section" aria-labelledby="club-membership-settings"><h3 id="club-membership-settings">Membership Settings</h3><SettingsForm settings={settings} busy={action.busy} cancel={() => navigate('/clubs/' + clubId)}
          save={(value) => {
            const save = () => action.run(async () => {
            const current = await getClub(clubId, new AbortController().signal)
            if (current?.leader_id !== userId || current.status !== 'active') throw { code: '42501' }
            await saveSettings(clubId, value)
          }, 'Membership settings saved.')
            const changed = value.mode !== settings?.mode || value.policy !== settings?.policy || value.duration_months !== settings?.duration_months || Number(value.fee_myr) !== Number(settings?.fee_myr)
            if (changed) void confirmation.confirm({ title:'Change membership settings', confirmLabel:'Save Membership Settings', description:<><p>{value.mode === 'open' ? 'Open membership with no expiration.' : `${value.policy ? joinPolicyLabels[value.policy] : 'Restricted membership'} · ${value.duration_months} months · RM ${Number(value.fee_myr).toFixed(2)}.`}</p><p>Existing membership terms keep their original dates.</p></> }, save)
            else void save()
          }} /></section>
      ) : settings?.duration_months != null && (
        <>
          {showClubPaymentProofs && club.leader_id === userId && <ClubPaymentProofQueue clubId={clubId} />}
          {club.leader_id === userId && (settings.policy === 'request_approval' || settings.policy === 'officer_approval') &&
            <ClubJoinApprovals key={`approvals-${settings.policy}`} clubId={clubId} policy={settings.policy} fee={settings.fee_myr} />}
          <ManageInvitations key={`invitations-${settings.policy ?? 'restricted'}`} clubId={clubId} duration={settings.duration_months} fee={settings.fee_myr}
            isLeader={club.leader_id === userId} policy={settings.policy} />
        </>
      )}
      {kind === 'settings' && preview}
    </section>
  )
}
