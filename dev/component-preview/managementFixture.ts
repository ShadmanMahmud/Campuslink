import { eventFixtureId } from './studentEventFixture'

type Row = Record<string, unknown>
const id = (n: number) => '11700000-0000-4000-8000-' + String(n).padStart(12, '0')
const student = id(1), hiking = id(12), makers = id(11), visitor = id(13)
const date = '2026-12-13T04:00:00Z'
const after = '2026-12-13T06:00:00Z'
const live = eventFixtureId(6)
const draftId = eventFixtureId(101)
const approvalId = eventFixtureId(102)
const conceptId = eventFixtureId(105)
const revisionId = eventFixtureId(110)
const attendanceId = eventFixtureId(113)

export function managementPreviewPath(surface: string | null) {
  const root = '/clubs/' + hiking
  const maker = '/clubs/' + makers
  const views: Record<string, string> = {
    overview: root + '/manage',
    officer: maker + '/manage',
    restricted: '/clubs/' + visitor + '/manage/members',
    members: root + '/manage/members',
    'member-details': root + '/manage/members/' + id(4),
    restrictions: root + '/manage/members?view=restrictions',
    invitations: root + '/invitations',
    'pending-invitations': root + '/invitations/pending',
    officers: root + '/officers',
    appointment: root + '/officers?action=appoint',
    events: root + '/my-events?tab=published',
    proposals: maker + '/event-proposals',
    'create-proposal': maker + '/event-proposals/new',
    'leader-plan': root + '/event-plans/new',
    'pending-approval': root + '/my-events?tab=pending_approval',
    arrangements: root + '/event-plans/' + draftId + '/arrangements',
    'event-details': root + '/events/' + eventFixtureId(1) + '/manage',
    participants: root + '/events/' + eventFixtureId(1) + '/manage?tab=participation',
    attendance: maker + '/events/' + live + '/manage?tab=participation',
    posts: root + '/manage/posts',
    'post-edit': root + '/manage/posts/' + id(121),
    'create-post': root + '/manage/posts?action=create',
    settings: root + '/settings',
    messages: root + '/manage/messages',
  }
  return views[surface ?? 'overview'] ?? views.overview
}

export function createManagementFixture(scenario: string | null) {
  const startedAt = new Date(Date.now() - 3600000).toISOString()
  const server = new Date().toISOString()
  const expiry = new Date(Date.now() + 3 * 86400000).toISOString()
  const leadHiking = scenario !== 'limited' && scenario !== 'officer'
  const leaderByClub = (clubId: string) => clubId === hiking && leadHiking ? student : id(2)
  const active = (clubId: unknown) => clubId === hiking || clubId === makers
  const leader = (clubId: unknown) => clubId === hiking && leadHiking
  const permitted = (clubId: unknown) => active(clubId) && scenario !== 'denied'
  const delegated = (clubId: unknown) => permitted(clubId) && (leader(clubId) || scenario !== 'limited')
  const appointments: Row[] = [
    { appointment_id: id(130), student_uuid: id(3), full_name: 'Amir Rahman', title: 'Secretary', status: 'accepted', manage_members: false, manage_invitations: true, appointed_at: date, eligible_now: true },
    { appointment_id: id(131), student_uuid: id(5), full_name: 'Kavya Raman', title: 'Treasurer', status: 'pending', manage_members: false, manage_invitations: false, appointed_at: date, eligible_now: true },
  ]
  let permissions = { attendance: true, walk_ins: false, proposal: true, invitations: true, withdrawal: false, removal: false }
  const memberRows: Row[] = [
    { member_uuid: leadHiking ? student : id(2), full_name: leadHiking ? 'Aisha Tan' : 'Nadia Lim', position_label: 'Club Leader', role_kind: 'leader' },
    { member_uuid: id(3), full_name: 'Amir Rahman', position_label: 'Secretary', role_kind: 'officer' },
    { member_uuid: id(4), full_name: 'Maya Wong', position_label: 'Member', role_kind: 'member' },
    { member_uuid: id(5), full_name: 'Kavya Raman', position_label: 'Member', role_kind: 'member' },
  ]
  const offers: Row[] = [
    { invitation_id: id(136), recipient_name: 'Alex Wong', purpose: 'join', duration_months: 6, issuer_name: 'Aisha Tan', can_cancel: true, expires_at: expiry, milliseconds_until_expiry: 259200000 },
    { invitation_id: id(137), recipient_name: 'Jun Lee', purpose: 'renew', duration_months: 6, issuer_name: 'Amir Rahman', can_cancel: true, expires_at: expiry, milliseconds_until_expiry: 259200000 },
  ]
  let restricted = true, checked = false, removed = false
  const syntheticPost = {
    post_id: id(121), club_id: hiking, club_name: 'Campus Hiking Club', author_name: 'Aisha Tan',
    title: 'Trail briefing and equipment checklist', body: 'Meet at the Student Centre for a route briefing before the weekend walk.',
    visibility: 'club', created_at: date, updated_at: date, is_edited: false, version: 1, like_count: 2, comment_count: 0, liked_by_me: false,
  }
  const posts: Row[] = [syntheticPost, { ...syntheticPost, post_id: id(122), title: 'Volunteer sign-up for the weekend walk', author_name: 'Amir Rahman', visibility: 'officers' }]
  const concept = { title: 'Campus Trail Navigation', description: 'Practise navigation and read maps in a supervised campus workshop.',
    audience: 'club', campus_kind: 'on_campus', registration_mode: 'open', fee_myr: 0 }
  const schedule = { starts_at: date, ends_at: after, venue_id: eventFixtureId(144), external_location: null, expected_attendance: 18, capacity: 24 }
  const workingPlan: Row = {
    id: draftId, club_id: hiking, ...concept, status: 'arrangements', origin: 'leader', version: 1, created_at: date, updated_at: date,
    closed_at: null, proposer_name_snapshot: 'Aisha Tan', concept_decision: 'accepted', concept_leader_name_snapshot: 'Aisha Tan',
    concept_decided_at: date, concept_rejection_reason: null,
  }
  const draft: Row = { plan_id: draftId, ...concept, ...schedule, submitted_revision_id: null, submitted_plan_version: null, updated_at: date }
  const revision = { id: revisionId, plan_id: draftId, revision_number: 1, base_revision_id: null, ...concept, ...schedule, submitted_at: date }
  const proposal: Row = {
    proposal_id: conceptId, club_id: makers, proposer_name: 'Aisha Tan', ...concept, title: 'Student Maker Showcase',
    status: 'pending_concept', version: 1, created_at: date, updated_at: date, closed_at: null, concept_decision: null,
    deciding_leader_name: null, decided_at: null, rejection_reason: null, can_edit: true, can_cancel: true, can_review: false,
  }

  const dashboard = (tab: string, plan: string, title: string, event: string | null, status: string | null) => ({
    plan_id: plan, event_id: event, category: tab, title, effective_status: status, origin: 'leader', proposer_name: 'Aisha Tan',
    plan_status: event ? 'published' : 'arrangements', plan_version: 1, event_version: event ? 1 : null,
    starts_at: date, ends_at: after, campus_kind: 'on_campus', location: 'Student Centre',
    created_at: date, updated_at: date, server_now: server,
    submitted_revision_id: tab === 'pending_approval' ? revisionId : null, submitted_at: tab === 'pending_approval' ? date : null,
    initial_decision: event ? 'approved' : null, initial_reason: null, submission_current: tab === 'pending_approval',
    revision_request_id: null, requested_revision_id: null, revision_requested_at: null, revision_decision: null, revision_reason: null,
    revision_pending: false, revision_attention_current: false, revision_state: 'none', pending_revision: null,
    effective_revision_id: event ? revisionId : null,
  })
  function capabilities(eventId: unknown) {
    const ongoing = eventId === live
    const organizer = scenario !== 'limited' && scenario !== 'denied'
    return { event_id: eventId, effective_status: ongoing ? 'started' : 'active', server_now: server,
      registration_id: null, registration_status: null, confirmed_registration_id: null, pending_invitation_id: null,
      pending_invitation_expires_at: null, invitation_milliseconds_remaining: null, is_current_leader: !ongoing && leadHiking,
      is_current_organizer: organizer, registration_open: true, can_register: false, can_respond: false, can_withdraw: false,
      can_invite: organizer && !ongoing, can_view_participants: organizer, can_view_invitations: organizer,
      can_manage_participants: organizer, can_cancel_invitations: organizer, can_edit_arrangements: !ongoing && leadHiking, can_cancel_event: !ongoing && leadHiking }
  }

  const errorFor = (name: string, a: Row) => {
    if (name === 'get_club_leader_names' && scenario === 'error') return { code: 'PREVIEW_CONNECTION' }
    if (name === 'get_club_event_proposals' && !delegated(a.p_club_id)) return { code: '42501' }
    return null
  }

  function rpc(name: string, a: Row): { data: unknown } | undefined {
    const result = (data: unknown) => ({ data })
    switch (name) {
      case 'get_my_clubs_admin_status': return result(scenario === 'administrator')
      case 'get_club_leader_names': return result((a.p_club_ids as string[]).map(club_id => ({ club_id, leader_name: leaderByClub(club_id) === student ? 'Aisha Tan' : 'Nadia Lim' })))
      case 'get_my_club_officer_permissions': return result([{ manage_members: delegated(a.p_club_id), manage_invitations: delegated(a.p_club_id),
        can_post: permitted(a.p_club_id) }])
      case 'get_my_club_officer_appointments': return result(Number(a.p_offset) ? [] : [
        { appointment_id: id(141), club_id: makers, club_name: 'Design & Makers Society', title: 'Secretary', status: 'accepted', manage_members: scenario !== 'limited', manage_invitations: true, appointed_at: date },
        ...(!leadHiking ? [{ appointment_id: id(142), club_id: hiking, club_name: 'Campus Hiking Club', title: 'Officer', status: 'accepted', manage_members: scenario !== 'limited', manage_invitations: scenario !== 'limited', appointed_at: date }] : []),
      ])
      case 'get_my_club_membership_terms': return result((a.p_club_id ? [a.p_club_id] : [hiking, makers]).filter(active).map(club_id =>
        ({ id: id(147), club_id, started_at: date, expires_at: expiry, ended_at: null, end_reason: null, as_of: server })))
      case 'get_club_member_role_directory': return result(active(a.p_club_id) && !Number(a.p_offset) ? memberRows.filter(row =>
        row.role_kind === a.p_role && (!a.p_member_id || row.member_uuid === a.p_member_id)).map(row =>
        ({ ...row, joined_at: date, can_post: row.role_kind !== 'member', can_remove: delegated(a.p_club_id) && row.role_kind === 'member',
          manage_members: false, manage_invitations: row.role_kind === 'officer' })) : [])
      case 'search_club_members': return result(memberRows.filter(row => String(row.full_name).toLowerCase().includes(String(a.p_search).toLowerCase())))
      case 'get_club_rejoin_restrictions_with_actor': return result(restricted ? [{ student_uuid: id(138), full_name: 'Samir Tan', imposed_by_name: 'Aisha Tan', can_lift: true }] : [])
      case 'lift_club_rejoin_restriction': restricted = false; return result(null)
      case 'remove_club_member': memberRows.splice(memberRows.findIndex(row => row.member_uuid === a.p_student_id), 1); return result(null)
      case 'get_club_pending_invitation_offers_with_issuer': return result(a.p_club_id === hiking && delegated(hiking) && !Number(a.p_offset) ? offers : [])
      case 'search_club_invite_candidates_with_restrictions': return result(String(a.p_search).toLowerCase().includes('alex')
        ? [{ student_uuid: id(91), display_name: 'Alex Wong', restricted: false, ambiguous_name: false }] : [])
      case 'get_club_invitation_eligibility': return result([{ membership_status: 'not_a_member', purpose: 'join' }])
      case 'issue_club_membership_invitation': offers.push({ ...offers[0], invitation_id: id(139), recipient_name: 'Alex Wong' }); return result(null)
      case 'cancel_club_membership_invitation': offers.splice(offers.findIndex(row => row.invitation_id === a.p_invitation_id), 1); return result('cancelled')
      case 'get_club_officer_management_by_status': return result(leader(a.p_club_id) ? appointments.filter(row => row.status === a.p_status) : [])
      case 'search_club_officer_candidates': return result([{ member_uuid: id(4), full_name: 'Maya Wong', position_label: 'Member', ambiguous_name: false }])
      case 'appoint_club_officer': appointments.push({ ...appointments[1], appointment_id: id(143), full_name: 'Maya Wong', title: a.p_title }); return result(id(143))
      case 'set_club_officer_permissions': {
        const officer = appointments.find(row => row.appointment_id === a.p_appointment_id)
        if (officer) Object.assign(officer, { manage_members: a.p_manage_members, manage_invitations: a.p_manage_invitations })
        return result(null)
      }
      case 'get_club_event_officer_permissions': return result(permissions)
      case 'set_club_event_permission_flags':
        permissions = { attendance: !!a.p_attendance, walk_ins: !!a.p_walk_ins, proposal: !!a.p_proposal, invitations: !!a.p_invitations, withdrawal: !!a.p_withdrawal, removal: !!a.p_removal }
        return result(null)
      case 'get_club_leader_event_dashboard': {
        if (!leader(a.p_club_id) || scenario === 'empty') return result([])
        if (a.p_tab === 'published') return result([
          dashboard('published', eventFixtureId(100), 'Trail Skills Workshop', eventFixtureId(1), 'active'),
          dashboard('published', eventFixtureId(104), 'Campus Nature Walk', eventFixtureId(3), 'active'),
        ].filter(row => row.title.toLowerCase().includes(String(a.p_search ?? '').toLowerCase())))
        if (a.p_tab === 'pending_approval') return result([dashboard('pending_approval', approvalId, 'Map Reading Clinic', null, null)])
        if (a.p_tab === 'drafts') return result([dashboard('drafts', draftId, String(workingPlan.title), null, null)])
        if (a.p_tab === 'history') return result([dashboard('history', eventFixtureId(106), 'Weekend Orientation Walk', eventFixtureId(1), 'completed')])
        return result([])
      }
      case 'get_club_event_proposals': return result(a.p_club_id === makers && (!a.p_status || a.p_status === 'pending_concept') ? [proposal] : [])
      case 'get_club_event_proposal': return result(a.p_proposal_id === conceptId ? [proposal] : [])
      case 'submit_club_event_proposal': Object.assign(proposal, { title: a.p_title, description: a.p_description }); return result(conceptId)
      case 'create_leader_event_plan': Object.assign(workingPlan, { title: a.p_title, description: a.p_description }); return result(draftId)
      case 'get_club_event_arrangements': return result({ plan: { ...workingPlan, id: a.p_plan_id }, draft: { ...draft, plan_id: a.p_plan_id }, event_id: null })
      case 'get_club_event_venues': return result([{ venue_id: schedule.venue_id, name: 'Student Centre', capacity: 30, enabled: true, version: 1, availability_source: 'manual', availability_reference: null }])
      case 'get_club_event_capabilities': return result(capabilities(a.p_event_id))
      case 'get_club_event_lifecycle': return result({ event_id: a.p_event_id, version: 1, club_status: 'active',
        status: a.p_event_id === live ? 'started' : 'active', frozen_at: null, freeze_deadline: null, inactive_club_deadline: null,
        effective_cancelled_at: null, arrangements: revision, can_admin_cancel: false, can_resume: false })
      case 'get_club_event_execution': return result({ version: 1, started_at: a.p_event_id === live ? startedAt : null, completed_at: null,
        start_available_at: date, registration_open: true, attendance_open: a.p_event_id === live, attendance_tracked: a.p_event_id === live,
        can_start: false, can_control: false, can_check_in: scenario !== 'limited', can_correct: false,
        can_search_attendance: scenario !== 'limited', can_walk_in: a.p_event_id === live && scenario !== 'limited',
        invitation_only: false, fee_myr: 0, confirmed: 2, occupied: 3, walk_ins: 0, checked_in: checked ? 1 : 0, historical_attendees: checked ? 1 : 0 })
      case 'get_club_event_participants': return result(removed ? [] : [{ registration_id: attendanceId, name: 'Maya Wong', confirmed_at: date, can_remove: true }])
      case 'search_club_event_participants': return result(removed ? [] : [{ registration_id: attendanceId, name: 'Maya Wong', confirmed_at: date, can_remove: true }])
      case 'get_club_event_invitations': return result([{ invitation_id: eventFixtureId(116), recipient_name: 'Kavya Raman', issuer_name: 'Aisha Tan',
        issued_at: date, expires_at: expiry, offered_fee_myr: 0, status: 'pending', can_cancel: true }])
      case 'search_club_event_execution_people': return result([{ person_id: attendanceId, display_name: 'Maya Wong', checked_in: checked }])
      case 'record_club_event_attendance': checked = true; return result(null)
      case 'remove_club_event_participant': removed = true; return result({ status: 'removed' })
      case 'get_my_club_post_tools': return result(permitted(a.p_club_id))
      case 'search_club_posts_feed': return result(posts.filter(row => row.club_id === a.p_club_id && String(row.title).toLowerCase().includes(String(a.p_search ?? '').toLowerCase())))
      case 'get_club_post': return result(posts.filter(row => row.post_id === a.p_post_id))
      case 'get_my_club_authored_posts': return result(posts.filter(row => row.author_name === 'Aisha Tan'))
      case 'get_club_post_actions': return result(posts.map(row => ({ post_id: row.post_id, can_edit: true, can_delete: true, can_engage: true })))
      case 'get_club_post_authors': return result([{ author_id: student, full_name: 'Aisha Tan', position_label: 'Club Leader' }])
      case 'get_club_post_images': return result([])
      case 'get_club_announcement_features': return result(true)
      case 'edit_club_announcement': case 'edit_club_post_with_images': {
        const post = posts.find(item => item.post_id === a.p_post_id)
        if (post) Object.assign(post, { title: a.p_title, body: a.p_body, visibility: a.p_visibility, is_edited: true })
        return result(2)
      }
      case 'create_club_announcement': case 'create_club_post': case 'create_club_post_with_images': case 'create_club_post_with_images_and_comments':
        posts.unshift({ ...syntheticPost, post_id: id(126), title: a.p_title, body: a.p_body, visibility: a.p_visibility }); return result(id(126))
      default: return undefined
    }
  }
  return { leaderByClub, errorFor, rpc }
}
