import MessageAction from '../messaging/MessageAction'
import { useConfirmation } from '../ui/useConfirmation'
import { RefreshCw, UserMinus, Contact } from 'lucide-react'
import { ContextMenu, type ContextAction } from '../ui/ContextMenu'
import { VisualAvatar } from '../ui/VisualMedia'
import { IconButton } from '../ui/CompactControls'
import { ManagementPages } from './ClubManagementControls'
import { useCallback, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import useAsyncLoad from '../lib/useAsyncLoad'
import { ClubDateTime, ClubLoadError } from './ClubComponents'
import { Feedback } from './ClubMembership'
import ClubMemberSearch from './ClubMemberSearch'
import useMembershipAction from './useMembershipAction'
import useClubRefresh from './useClubRefresh'
import { clubsPageSize, getClub } from './clubsApi'
import { getMembership, getRestrictions, membershipAction } from './membershipApi'
import { getOfficerPermissions, getRoleDirectory, permissionDescription, requireOfficerPermission, type DirectoryRole, type RoleMember } from './officersApi'

const memberGroups = [['leader', 'Club Leader'], ['officer', 'Club Officers'], ['member', 'Regular Members']] as const

function MemberDetails({ clubId, memberId, path }: { clubId: string; memberId: string; path: string }) {
  const focus = useClubRefresh()
  const load = useCallback(async (signal: AbortSignal) => {
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(memberId)) return null
    const groups = await Promise.all(memberGroups.map(([role]) => getRoleDirectory(clubId, role, true, 0, memberId, signal)))
    return groups.flat().find(member => member.member_uuid === memberId) ?? null
  }, [clubId, memberId])
  const result = useAsyncLoad(load, 'Could not load this member’s details.', focus.revision)
  const member = result?.data
  return <section className="club-member-details" aria-label="Member details">
    <Link to={path}>Back to members</Link>
    {!result && <p role="status">Loading member details…</p>}
    {result?.error && <ClubLoadError message={result.error} retry={focus.refresh} />}
    {result && !result.error && !member && <p>This member is unavailable in this club.</p>}
    {member && <>
      <header className="student-club-identity-row"><VisualAvatar name={member.full_name} /><div>
        <h3>{member.full_name || 'Name unavailable'}</h3><p>{member.position_label}</p>
      </div></header>
      <dl><dt>Joined</dt><dd>{member.joined_at ? <ClubDateTime value={member.joined_at} /> : 'No recorded join date'}</dd>
        {member.role_kind === 'leader' && <><dt>Permissions</dt><dd>Full club management authority</dd></>}
        {member.role_kind === 'officer' && member.manage_members !== null && <><dt>Permissions</dt>
          <dd>{permissionDescription(Boolean(member.manage_invitations), member.manage_members)}
            {member.can_post === false && ' · Management and posting paused during leadership vacancy'}</dd></>}
      </dl>
    </>}
  </section>
}

function MemberGroup({ clubId, role, label, latest, selectedId, revision, busy, remove, path, actor, representative, management, hasLeader }: {
  clubId: string; role: DirectoryRole; label: string; latest: boolean; selectedId: string | null
  revision: number; busy: boolean; path: string; actor: string; representative: boolean; management: boolean; hasLeader: boolean; remove: (member: RoleMember) => void
}) {
  const [page, setPage] = useState(0)
  const [retry, setRetry] = useState(0)
  const load = useCallback((signal: AbortSignal) => getRoleDirectory(clubId, role, latest, page, selectedId, signal),
    [clubId, role, latest, page, selectedId])
  const result = useAsyncLoad(load, 'Could not load this directory section. Check your membership and the officer interface database update.', revision + retry)
  return (
    <section className="clubs-management club-member-group" aria-label={label}>
      <h3>{label}</h3>
      {!result && <p role="status">Loading members…</p>}
      {result?.error && <ClubLoadError message={result.error} retry={() => setRetry((value) => value + 1)} />}
      {result?.data && <>
        {!result.data.length && <p>No members on this page{selectedId ? ' match the selected student' : ''}.</p>}
        <ul className="clubs-member-list">
          {result.data.slice(0, clubsPageSize).map((member) => {
            const name = member.full_name || 'Name unavailable'
            const actions: ContextAction[] = [{ label: 'View Details', to: path + '/' + member.member_uuid, icon: <Contact size={16} aria-hidden="true" /> }]
            if (member.can_remove) actions.push({ label: 'Remove ' + name, destructive: true, disabled: busy,
              run: () => remove(member), icon: <UserMinus size={16} aria-hidden="true" /> })
            return <li className="clubs-member-row" key={member.member_uuid}>
              <div className="student-club-identity-row">
                <VisualAvatar name={member.full_name} />
                <div className="clubs-member-identity"><strong>{name}</strong><small>{member.position_label}</small></div>
              </div>
              <div className="clubs-actions">{member.member_uuid!==actor && (representative || member.role_kind==='leader' || (hasLeader && member.role_kind==='officer')) && <MessageAction kind="club" subject={clubId} contact={member.member_uuid} scope={management?'club':'student'} iconOnly label={'Message '+name} />}<ContextMenu label={`Actions for ${name}`} actions={actions} /></div>
            </li>
          })}
        </ul>
        <ManagementPages page={page} count={result.data.length} disabled={busy} onPage={setPage} />
      </>}
    </section>
  )
}

function MemberDirectory({ clubId, canManage, showRestrictions, path, actor, representative, management, hasLeader }: {
  clubId: string; canManage: boolean; showRestrictions: boolean; path: string; actor: string; representative: boolean; management: boolean; hasLeader: boolean
}) {
  const [restrictions, setRestrictions] = useState(showRestrictions && canManage)
  const [latest, setLatest] = useState(true)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [page, setPage] = useState(0)
  const action = useMembershipAction()
  const confirmation = useConfirmation()
  const focus = useClubRefresh()
  const revision = action.revision + focus.revision
  const loadRestrictions = useCallback((signal: AbortSignal) => restrictions && canManage
    ? getRestrictions(clubId, page, signal) : Promise.resolve([]), [clubId, page, restrictions, canManage])
  const result = useAsyncLoad(loadRestrictions, 'Could not load rejoin restrictions. Current member management permission is required.', revision)
  function remove(member: RoleMember) {
    if (!member.can_remove || action.busy) return
    void confirmation.confirm({ title:'Remove member', confirmLabel:'Confirm Remove Member', destructive:true,
      description:<><strong>{member.full_name || 'Name unavailable'}</strong><p>This student will lose club membership and cannot rejoin until an authorized manager lifts the restriction.</p></>,
    }, () => action.run(async () => {
      await requireOfficerPermission(clubId, 'manage_members')
      await membershipAction('remove_club_member', clubId, member.member_uuid)
      setSelectedId(null)
    }, 'Member removed and rejoining blocked.'))
  }
  return <>
    {confirmation.dialog}
    <Feedback {...action.feedback} />
    <div className="clubs-actions">
      <button type="button" className="clubs-secondary" aria-pressed={!restrictions} onClick={() => setRestrictions(false)}>Current members</button>
      {canManage && <button type="button" className="clubs-secondary" aria-pressed={restrictions} onClick={() => { setRestrictions(true); setPage(0) }}>Rejoin Restrictions</button>}
      <IconButton label="Refresh members" disabled={action.busy} onClick={focus.refresh}><RefreshCw size={18} aria-hidden="true" /></IconButton>
    </div>
    {restrictions && canManage ? <>
      {!result && <p role="status">Loading restrictions…</p>}
      {result?.error && <ClubLoadError message={result.error} retry={focus.refresh} />}
      {result?.data && <>
        {!result.data.length && <p>No restrictions on this page.</p>}
        <ul className="clubs-member-list">
          {result.data.slice(0, clubsPageSize).map((member) => (
            <li className="clubs-member-row" key={member.member_uuid}>
              <div className="clubs-member-identity">
                <strong>{member.full_name || 'Name unavailable'}</strong>
                <small>Imposed by {member.imposed_by_name || 'Name unavailable'}</small>
              </div>
              {member.can_lift && <button type="button" className="clubs-secondary" disabled={action.busy} onClick={() => {
                if (action.busy) return
                void confirmation.confirm({ title:'Lift rejoin restriction', confirmLabel:'Confirm Lift Restriction', description:<><strong>{member.full_name || 'Name unavailable'}</strong><p>Restriction imposed by {member.imposed_by_name || 'Name unavailable'}. Lifting it permits eligible rejoining; it does not restore membership.</p></> }, () => action.run(async () => {
                  await requireOfficerPermission(clubId, 'manage_members')
                  await membershipAction('lift_club_rejoin_restriction', clubId, member.member_uuid)
                  setPage(0)
                }, 'Rejoin restriction lifted.'))
              }}>Lift restriction</button>}
            </li>
          ))}
        </ul>
        <ManagementPages page={page} count={result.data.length} disabled={action.busy} onPage={setPage} />
      </>}
    </> : <>
      <div className="club-directory-toolbar">
        <select aria-label="Sort by join date within each section" value={latest ? 'latest' : 'earliest'} disabled={action.busy} onChange={(event) => setLatest(event.target.value === 'latest')}>
          <option value="latest">Latest Joined First</option><option value="earliest">Earliest Joined First</option>
        </select>
        <ClubMemberSearch key={canManage ? 'management' : 'readonly'} clubId={clubId} revision={revision} busy={action.busy} canManage={canManage} select={setSelectedId} />
      </div>
      <div className="club-member-groups">{memberGroups.map(([role, label]) => (
        <MemberGroup key={role + ':' + latest + ':' + selectedId} {...{ clubId, role, label, latest, selectedId, revision, remove, path, actor, representative, management, hasLeader }} busy={action.busy} />
      ))}</div>
    </>}
  </>
}

export default function ClubMembers({ userId, management = false }: { userId: string; management?: boolean }) {
  const { clubId = '', memberId } = useParams()
  const path = '/clubs/' + clubId + (management ? '/manage/members' : '/members')
  const [searchParams] = useSearchParams()
  const focus = useClubRefresh()
  const load = useCallback(async (signal: AbortSignal) => {
    const [club, membership, permissions] = await Promise.all([
      getClub(clubId, signal), getMembership(clubId, userId, signal), getOfficerPermissions(clubId, signal),
    ])
    return { club, membership, permissions }
  }, [clubId, userId])
  const result = useAsyncLoad(load, 'Could not load member access.', focus.revision)
  if (!result) return <p role="status">Checking member access…</p>
  if (result.error) return <ClubLoadError message={result.error} retry={focus.refresh} />
  const { club, membership, permissions } = result.data!
  if (!club || club.status !== 'active' || membership.restricted || (club.leader_id !== userId && !membership.term)) {
    return <p role="alert">Current membership in an active club is required. <Link to="/clubs/mine">My Clubs</Link></p>
  }
  return (
    <section className="section-card clubs-card club-management-surface student-club-members">
      <h2>{club.name} members</h2>
      {memberId ? <MemberDetails clubId={clubId} memberId={memberId} path={path} /> :
        <MemberDirectory key={String(permissions.manage_members)} clubId={clubId} path={path} canManage={permissions.manage_members} actor={userId} representative={permissions.can_post} management={management} hasLeader={!!club.leader_id}
          showRestrictions={searchParams.get('view') === 'restrictions'} />}
    </section>
  )
}
