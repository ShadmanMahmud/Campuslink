import { eventFixtureId } from './studentEventFixture'
import { createRoleReview, eventFlags } from './managementRoleReview'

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

export function managementPreviewPath(surface: string | null, club?: string | null) {
  const root = '/clubs/' + (club && /^[a-e]$/.test(club) ? id(({ a: 12, b: 11, c: 13, d: 14, e: 15 })[club] ?? 12) : hiking)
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
    'proposal-details': maker + '/event-proposals/' + conceptId,
    'leader-plan': root + '/event-plans/new',
    'pending-approval': root + '/my-events?tab=pending_approval',
    drafts: root + '/my-events?tab=drafts',
    'event-attention': root + '/my-events?tab=needs_attention',
    'event-history': root + '/my-events?tab=history',
    arrangements: root + '/event-plans/' + draftId + '/arrangements',
    'approval-history': root + '/event-plans/' + draftId + '/arrangements/history',
    'event-details': root + '/events/' + eventFixtureId(1) + '/manage',
    participants: root + '/events/' + eventFixtureId(1) + '/manage?tab=participation',
    attendance: maker + '/events/' + live + '/manage?tab=attendance',
    'attendance-completed': maker + '/events/' + eventFixtureId(4) + '/manage?tab=attendance',
    posts: root + '/manage/posts',
    'post-edit': root + '/manage/posts/' + id(121),
    'create-post': root + '/manage/posts?action=create',
    settings: root + '/settings',
    messages: root + '/manage/messages',
    home: root,
    about: root + '/about',
    directory: root + '/members',
    'student-events': root + '/events',
    'student-event': root + '/events/' + (root.endsWith(hiking) ? eventFixtureId(1) : live),
    'student-invitations': '/clubs/invitations',
    'student-officer-invitations': '/clubs/invitations#officer-invitations',
    'student-clubs': '/clubs/mine',
    'event-tools': root + '/manage/events',
    'event-participation': root + '/events/' + (root.endsWith(hiking) ? eventFixtureId(1) : root.endsWith(visitor) ? eventFixtureId(160) : live) + '/manage?tab=participation',
    'cross-club-event': root + '/events/' + eventFixtureId(6) + '/manage',
    'upcoming-participation': root + '/events/' + (root.endsWith(hiking) ? eventFixtureId(1) : eventFixtureId(2)) + '/manage?tab=participation',
  }
  return views[surface ?? 'overview'] ?? views.overview
}

export function createManagementFixture(scenario: string | null) {
  const review = createRoleReview(scenario ?? '')
  const startedAt = new Date(Date.now() - 3600000).toISOString()
  const server = new Date().toISOString()
  const membershipStarted = new Date(Date.now() - 30 * 86400000).toISOString()
  const expiry = new Date(Date.now() + 3 * 86400000).toISOString()
  const leadHiking = scenario !== 'limited' && scenario !== 'officer'
  const leader = (clubId: unknown) => review ? review.isLeader(clubId) : clubId === hiking && leadHiking
  const leaderByClub = (clubId: string) => leader(clubId) ? student : id(2)
  const active = (clubId: unknown) => review ? review.active(clubId) : clubId === hiking || clubId === makers
  const permitted = (clubId: unknown) => active(clubId) && scenario !== 'denied'
  const delegated = (clubId: unknown) => permitted(clubId) && (leader(clubId) || scenario !== 'limited')
  const appointments: Row[] = [
    { appointment_id: id(130), club_id: hiking, student_uuid: id(3), full_name: 'Amir Rahman', title: 'Secretary', status: 'accepted', manage_members: false, manage_invitations: true, appointed_at: date, eligible_now: true },
    { appointment_id: id(131), club_id: hiking, student_uuid: id(5), full_name: 'Kavya Raman', title: 'Treasurer', status: 'pending', manage_members: false, manage_invitations: false, appointed_at: date, eligible_now: true },
    { appointment_id: id(132), club_id: hiking, student_uuid: id(6), full_name: 'Jun Lee', title: 'Activities Coordinator', status: 'accepted', manage_members: true, manage_invitations: false, appointed_at: date, eligible_now: true },
  ]
  const eventPermissions = new Map([
    [id(130), { attendance: true, walk_ins: false, proposal: false, invitations: false, withdrawal: false, removal: false }],
    [id(132), { attendance: false, walk_ins: false, proposal: true, invitations: true, withdrawal: false, removal: false }],
  ])
  const acceptedAppointment = (args: Row) => appointments.find(row =>
    row.appointment_id === args.p_appointment_id && row.club_id === args.p_club_id && row.status === 'accepted')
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
  let eventOfferOpen = true, walkInRecorded = false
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
  const suggestedVenue = eventFixtureId(145)
  const feedback = scenario === 'batch2-feedback' ? {
    revision_id: revisionId, decision: 'changes_requested', reviewer_name_snapshot: 'Nadia Lim', reviewed_at: date,
    reason: 'The Student Centre is booked. Use the Workshop Studio and start an hour later.',
    availability_checked_at: null, availability_reference: null, alternative_venue_id: suggestedVenue,
    alternative_starts_at: '2026-12-13T05:00:00Z', alternative_ends_at: '2026-12-13T07:00:00Z',
  } : null
  if (feedback) Object.assign(draft, { submitted_revision_id: revisionId, submitted_plan_version: 1 })
  let submission = feedback ? { revision, review: feedback as typeof feedback | null, plan_id: draftId, plan_version: 1, origin: 'leader', proposer_name:'Aisha Tan', is_current_submission: true } : null
  const proposal: Row = {
    proposal_id: conceptId, club_id: makers, proposer_name: 'Aisha Tan', ...concept, title: 'Student Maker Showcase',
    status: 'pending_concept', version: 1, created_at: date, updated_at: date, closed_at: null, concept_decision: null,
    deciding_leader_name: null, decided_at: null, rejection_reason: null, can_edit: true, can_cancel: true, can_review: false,
  }
  const proposalHistory: Row[] = [{ action: 'concept_created', actor_name: 'Amir Rahman', recorded_at: date, reason: null, previous_version: null, resulting_version: 1 }]
  const planningArgs = (a: Row) => Object.fromEntries(Object.entries(a).filter(([key]) => !['p_plan_id','p_expected_version','p_image_ids'].includes(key)).map(([key,value]) => [key.slice(2),value]))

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

  const extraEvent = eventFixtureId(160)
  const clubForEvent = (event: unknown) => event === extraEvent ? visitor :
    [2, 4, 6, 7].some(n => event === eventFixtureId(n)) ? makers : hiking
  const lifecycle = (event: unknown) => [live, extraEvent].includes(String(event)) ? 'started' :
    event === eventFixtureId(4) ? 'completed' : event === eventFixtureId(5) ? 'frozen' : 'active'
  const extraEventDetails = {
    event_id: extraEvent, title: 'Student Debate Practice', club_id: visitor, club_name: 'Debating Society',
    status: 'started', effective_status: 'started', registration_mode: 'open', club_status: 'active',
    location: 'Student Centre', starts_at: startedAt, ends_at: expiry, fee_myr: 0, capacity: 24, occupied: 2, available_places: 22,
    essential_only: false, campus_kind: 'on_campus', audience: 'public', description: 'Synthetic practice session.',
    frozen_at: null, effective_cancelled_at: null, server_now: server,
  }
  const manageInvites = (club: unknown) => review ? review.invitations(club) : delegated(club)
  const manageMembers = (club: unknown) => review ? review.members(club) : delegated(club)
  const postTools = (club: unknown) => review ? leader(club) || review.isOfficer(club) : permitted(club)
  const readablePost = (row: Row) => !review || (review.active(row.club_id) && (
    row.visibility === 'public' || (row.visibility === 'club' && review.current(row.club_id)) || postTools(row.club_id)))

  const errorFor = (name: string, a: Row) => {
    if (['set_club_officer_permissions', 'get_club_event_officer_permissions', 'set_club_event_permission_flags'].includes(name)) {
      if (!leader(a.p_club_id)) return { code: '42501' }
      if (name !== 'get_club_event_officer_permissions' && !acceptedAppointment(a)?.eligible_now) return { code: 'PT409' }
    }
    if (review) {
      const club = a.p_club_id ?? (a.p_proposal_id === conceptId ? makers : clubForEvent(a.p_event_id))
      const eventState = lifecycle(a.p_event_id)
      const open = eventState === 'started' || eventState === 'active'
      const event = (flag: typeof eventFlags[number]) => review.event(club, flag)
      const rule: Record<string, boolean> = {
        get_club_event_proposals: event('proposal'), get_club_event_proposal: event('proposal'),
        submit_club_event_proposal: event('proposal'),
        get_club_event_execution: leader(club) || eventFlags.slice(1).some(event),
        get_club_event_execution_history: event('attendance'),
        get_club_event_attendance_roster: event('attendance'),
        get_club_event_participants: event('removal'), search_club_event_participants: event('removal'),
        get_club_event_invitations: event('invitations') || event('withdrawal'),
        search_club_event_invite_candidates: event('invitations') && open,
        issue_club_event_invitation: event('invitations') && open,
        issue_club_event_invitation_with_expiry: event('invitations') && open,
        cancel_club_event_invitation: review.event(makers, 'withdrawal') && eventOfferOpen && a.p_invitation_id === eventFixtureId(116),
        remove_club_event_participant: review.event(makers, 'removal') && !removed && a.p_registration_id === attendanceId,
        search_club_event_execution_people: a.p_walk_in ? event('walk_ins') && open && a.p_event_id !== eventFixtureId(2) : event('attendance'),
        register_club_event_walk_in: event('walk_ins') && open && a.p_event_id !== eventFixtureId(2) && a.p_consent === true && (!a.p_check_in || event('attendance')),
        record_club_event_attendance: event('attendance') && eventState === 'started' && (!a.p_correction_reason || leader(club)),
        control_club_event_execution: leader(club),
        get_club_rejoin_restrictions_with_actor: manageMembers(club),
        search_club_members: review.current(club),
        remove_club_member: manageMembers(club),
        lift_club_rejoin_restriction: manageMembers(club),
        get_club_pending_invitation_offers_with_issuer: manageInvites(club),
        search_club_invite_candidates_with_restrictions: manageInvites(club),
        get_club_invitation_eligibility: manageInvites(club),
        issue_club_membership_invitation: manageInvites(club),
        cancel_club_membership_invitation: manageInvites(club),
        get_club_officer_management_by_status: leader(club), search_club_officer_candidates: leader(club),
        appoint_club_officer: leader(club), dismiss_club_officer: leader(club), set_club_officer_permissions: leader(club),
        get_club_event_officer_permissions: leader(club), set_club_event_permission_flags: leader(club),
        set_club_membership_settings: leader(club), create_leader_event_plan: leader(club),
        create_club_announcement: postTools(club), create_club_post: postTools(club), create_club_post_with_images: postTools(club),
      }
      if (Object.hasOwn(rule, name)) return rule[name] ? null : { code: '42501' }
    }
    if (name === 'get_club_leader_names' && scenario === 'error') return { code: 'PREVIEW_CONNECTION' }
    if (name === 'get_club_event_proposals' && !delegated(a.p_club_id)) return { code: '42501' }
    return null
  }

  function rpc(name: string, a: Row, fallback?: () => unknown): { data: unknown } | undefined {
    const result = (data: unknown) => ({ data })
    if (review) {
      const club = a.p_club_id ?? clubForEvent(a.p_event_id)
      const event = (flag: typeof eventFlags[number]) => review.event(club, flag)
      const state = lifecycle(a.p_event_id)
      const commenced = state === 'started'
      const completed = state === 'completed'
      const hasCheckIn = checked || completed
      const open = (state === 'active' || commenced) && a.p_event_id !== eventFixtureId(7) && review.active(club)
      const attend = event('attendance')
      const own = (a.p_club_id ? [a.p_club_id] : [hiking, makers, visitor, id(14), id(15)]) as string[]
      switch (name) {
        case 'get_my_club_officer_permissions': return result([{ manage_members: manageMembers(club), manage_invitations: manageInvites(club), can_post: postTools(club) }])
        case 'get_my_club_officer_appointments': return result(Number(a.p_offset) ? [] : own.flatMap(clubId => {
          const status = review.raw(clubId).appointment
          return status ? [{ appointment_id: id(500 + Number(clubId.slice(-2))), club_id: clubId,
            club_name: clubId === hiking ? 'Campus Hiking Club' : clubId === makers ? 'Design & Makers Society' : 'Debating Society',
            title: 'Officer', status, manage_members: manageMembers(clubId), manage_invitations: manageInvites(clubId), appointed_at: membershipStarted }] : []
        }))
        case 'get_my_club_membership_terms': return result(own.filter(clubId => a.p_history ? ['expired','removed'].includes(review.raw(clubId).membership) :
          ['active','suspended'].includes(review.raw(clubId).membership)).map(club_id => ({
          id: id(520 + Number(club_id.slice(-2))), club_id, started_at: membershipStarted, expires_at: review.raw(club_id).membership === 'expired' ? startedAt : expiry,
          ended_at: review.raw(club_id).membership === 'removed' ? startedAt : null, end_reason: review.raw(club_id).membership === 'removed' ? 'removed' : null, as_of: server,
        })))
        case 'respond_to_club_officer_appointment': {
          const targetClub = id(Number(String(a.p_appointment_id).slice(-2)))
          const status = a.p_response === 'accept' ? 'accepted' : 'declined'
          if (review.current(targetClub) && review.raw(targetClub).appointment === 'pending') review.set(targetClub, { role: status === 'accepted' ? 'officer' : 'member', appointment: status })
          return result(review.raw(targetClub).appointment)
        }
        case 'join_open_club': if (club !== hiking && review.active(club)) review.set(club, { role: 'member', membership: 'active' }); return result(null)
        case 'leave_club': if (!leader(club)) review.set(club, { role: 'visitor', membership: 'none' }); return result(null)
        case 'get_club_event_participation_details': return result(a.p_event_id === extraEvent ? extraEventDetails : fallback?.())
        case 'discover_club_events': return result(club === visitor && a.p_period === 'started' && !a.p_offset
          ? [extraEventDetails].filter(row => row.title.toLowerCase().includes(String(a.p_search ?? '').toLowerCase())) : fallback?.() ?? [])
        case 'get_club_event_capabilities': return result({ ...(fallback?.() as Row), event_id: a.p_event_id, effective_status: state,
          is_current_leader: leader(club), is_current_organizer: eventFlags.slice(1).some(event),
          can_invite: event('invitations') && open, can_view_invitations: event('invitations') || event('withdrawal'),
          can_cancel_invitations: event('withdrawal') && state === 'active', can_view_participants: event('removal'),
          can_manage_participants: event('removal') && state === 'active', can_edit_arrangements: leader(club) && state === 'active', can_cancel_event: leader(club),
        })
        case 'get_club_event_execution': return result({ version: 1, started_at: commenced || completed ? startedAt : null, completed_at: null, start_available_at: date,
          registration_open: open, attendance_open: commenced, attendance_tracked: attend ? commenced || completed : null,
          can_start: leader(club) && state === 'active', can_control: leader(club) && commenced,
          can_check_in: attend && commenced, can_correct: leader(club) && commenced, can_search_attendance: attend,
          can_walk_in: event('walk_ins') && open && a.p_event_id !== eventFixtureId(2),
          invitation_only: a.p_event_id === eventFixtureId(2), fee_myr: 0, confirmed: 2 + Number(walkInRecorded), occupied: 3,
          walk_ins: leader(club) ? 1 + Number(walkInRecorded) : null, checked_in: attend ? 1 + Number(hasCheckIn) : null, historical_attendees: attend ? 1 + Number(hasCheckIn) : null,
        })
        case 'get_club_event_execution_history': return result(a.p_offset ? [] : [
          ...(hasCheckIn ? [{ action: 'check_in', recorded_at: completed ? startedAt : server, actor: 'Aisha Tan', participant: 'Maya Wong', reason: null, settings: null }] : []),
          { action: 'check_in', recorded_at: startedAt, actor: 'Aisha Tan', participant: 'Alex Wong', reason: null, settings: null },
        ])
        case 'get_club_event_attendance_roster': {
          const q = String(a.p_search ?? '').toLowerCase()
          const rows = [
            { registration_id: attendanceId, display_name: 'Maya Wong', checked_in: hasCheckIn, checked_in_at: hasCheckIn ? startedAt : null, walk_in: false },
            { registration_id: eventFixtureId(114), display_name: 'Alex Wong', checked_in: true, checked_in_at: startedAt, walk_in: true },
          ]
          return result(rows.filter((row,index) => (!q || (a.p_exact ? q === `preview00${index + 1}` : row.display_name.toLowerCase().includes(q)))
            && (a.p_filter === 'all' || row.checked_in === (a.p_filter === 'checked_in'))
            && (!a.p_after || row.registration_id > String(a.p_after))).slice(0,Number(a.p_limit)))
        }
        case 'register_club_event_walk_in': walkInRecorded = true; if (a.p_check_in) checked = true; return result(null)
        case 'search_club_event_execution_people': {
          const name = a.p_walk_in ? 'Alex Wong' : 'Maya Wong'
          const hit = a.p_exact ? a.p_search === 'PREVIEW001' : name.toLowerCase().includes(String(a.p_search ?? '').toLowerCase())
          return result(hit ? [{ person_id: attendanceId, display_name: name, checked_in: !a.p_walk_in && hasCheckIn }] : [])
        }
        case 'search_club_event_invite_candidates': return result([{ student_uuid: id(91), display_name: 'Alex Wong', can_invite: true, ambiguous_name: false, has_pending_invitation: false, has_confirmed_registration: false }])
        case 'issue_club_event_invitation': case 'issue_club_event_invitation_with_expiry': eventOfferOpen = true; return result(eventFixtureId(116))
        case 'cancel_club_event_invitation': eventOfferOpen = false; return result({ status: 'cancelled' })
        case 'get_club_event_invitations': return result([{ invitation_id: eventFixtureId(116), recipient_name: 'Kavya Raman', issuer_name: 'Aisha Tan',
          issued_at: date, expires_at: expiry, offered_fee_myr: 0, status: eventOfferOpen ? 'pending' : 'cancelled', can_cancel: eventOfferOpen && event('withdrawal') && state === 'active' }])
        case 'get_my_club_post_tools': return result(postTools(club))
        case 'get_club_member_role_directory': if (!review.current(club)) return result([]); break
      }
    }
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
        ({ ...row, joined_at: date, can_post: row.role_kind !== 'member', can_remove: manageMembers(a.p_club_id) && row.role_kind === 'member',
          manage_members: false, manage_invitations: row.role_kind === 'officer' })) : [])
      case 'search_club_members': return result(memberRows.filter(row => String(row.full_name).toLowerCase().includes(String(a.p_search).toLowerCase())))
      case 'get_club_rejoin_restrictions_with_actor': return result(restricted ? [{ student_uuid: id(138), full_name: 'Samir Tan', imposed_by_name: 'Aisha Tan', can_lift: true }] : [])
      case 'lift_club_rejoin_restriction': restricted = false; return result(null)
      case 'remove_club_member': memberRows.splice(memberRows.findIndex(row => row.member_uuid === a.p_student_id), 1); return result(null)
      case 'get_club_pending_invitation_offers_with_issuer': return result(a.p_club_id === hiking && manageInvites(hiking) && !Number(a.p_offset) ? offers : [])
      case 'search_club_invite_candidates_with_restrictions': return result(String(a.p_search).toLowerCase().includes('alex')
        ? [{ student_uuid: id(91), display_name: 'Alex Wong', restricted: false, ambiguous_name: false }] : [])
      case 'get_club_invitation_eligibility': return result([{ membership_status: 'not_a_member', purpose: 'join' }])
      case 'issue_club_membership_invitation': offers.push({ ...offers[0], invitation_id: id(139), recipient_name: 'Alex Wong' }); return result(null)
      case 'cancel_club_membership_invitation': offers.splice(offers.findIndex(row => row.invitation_id === a.p_invitation_id), 1); return result('cancelled')
      case 'get_club_officer_management_by_status': return result(leader(a.p_club_id) ? appointments.filter(row => row.club_id === a.p_club_id && row.status === a.p_status) : [])
      case 'search_club_officer_candidates': return result([{ member_uuid: id(4), full_name: 'Maya Wong', position_label: 'Member', ambiguous_name: false }])
      case 'appoint_club_officer': appointments.push({ ...appointments[1], appointment_id: id(143), club_id: a.p_club_id, full_name: 'Maya Wong', title: a.p_title }); return result(id(143))
      case 'set_club_officer_permissions':
      case 'get_club_event_officer_permissions':
      case 'set_club_event_permission_flags': {
        const officer = acceptedAppointment(a)
        if (name === 'get_club_event_officer_permissions') return result(officer ? eventPermissions.get(String(officer.appointment_id)) ?? null : null)
        if (!officer) return result(null)
        if (name === 'set_club_officer_permissions') {
          Object.assign(officer, { manage_members: a.p_manage_members, manage_invitations: a.p_manage_invitations })
        } else {
          eventPermissions.set(String(officer.appointment_id), { attendance: !!a.p_attendance, walk_ins: !!a.p_walk_ins, proposal: !!a.p_proposal,
            invitations: !!a.p_invitations, withdrawal: !!a.p_withdrawal, removal: !!a.p_removal })
        }
        return result(null)
      }
      case 'get_club_leader_event_dashboard': {
        if (!leader(a.p_club_id) || scenario === 'empty') return result([])
        if (a.p_tab === 'published') return result([
          dashboard('published', eventFixtureId(100), 'Trail Skills Workshop', eventFixtureId(1), 'active'),
          dashboard('published', eventFixtureId(104), 'Campus Nature Walk', eventFixtureId(3), 'active'),
        ].filter(row => row.title.toLowerCase().includes(String(a.p_search ?? '').toLowerCase())))
        if (a.p_tab === 'pending_approval') return result([dashboard('pending_approval', approvalId, 'Map Reading Clinic', null, null),
          ...(submission?.is_current_submission && !submission.review ? [dashboard('pending_approval',draftId,String(workingPlan.title),null,null)] : [])])
        if (a.p_tab === 'drafts') return result([dashboard('drafts', draftId, String(workingPlan.title), null, null)])
        if (a.p_tab === 'history') return result([dashboard('history', eventFixtureId(106), 'Weekend Orientation Walk', eventFixtureId(1), 'completed'),
          dashboard('history',eventFixtureId(109),'Riverside Skills Walk',eventFixtureId(8),'cancelled')])
        if (a.p_tab === 'needs_attention' && submission?.review) return result([{...dashboard('needs_attention',draftId,String(workingPlan.title),null,null), submitted_revision_id:revisionId, initial_decision:'changes_requested', initial_reason:submission.review.reason}])
        return result([])
      }
      case 'get_club_event_proposals': return result(a.p_club_id === makers && (!a.p_status || a.p_status === proposal.status)
        ? [{ ...proposal, proposer_name: leader(makers) ? 'Amir Rahman' : proposal.proposer_name }] : [])
      case 'get_club_event_proposal': return result(a.p_proposal_id === conceptId ? [{ ...proposal, proposer_name: leader(makers) ? 'Amir Rahman' : proposal.proposer_name,
        can_review: leader(makers) && proposal.status === 'pending_concept',
        can_edit: !leader(makers) && proposal.status === 'pending_concept',
        can_cancel: !leader(makers) && proposal.status === 'pending_concept' }] : [])
      case 'get_club_event_proposal_history': return result(a.p_offset ? [] : proposalHistory)
      case 'submit_club_event_proposal': Object.assign(proposal, { title: a.p_title, description: a.p_description }); return result(conceptId)
      case 'review_club_event_proposal': {
        const accepted = a.p_decision === 'accept'
        Object.assign(proposal, { status:accepted ? 'arrangements' : 'rejected', version:2, decided_at:date, concept_decision:accepted?'accepted':'rejected', deciding_leader_name:'Aisha Tan', rejection_reason:accepted?null:a.p_reason })
        proposalHistory.unshift({ action:accepted?'concept_accepted':'concept_rejected', actor_name:'Aisha Tan', recorded_at:date, reason:a.p_reason, previous_version:1, resulting_version:2 })
        return result(2)
      }
      case 'create_leader_event_plan': Object.assign(workingPlan, planningArgs(a), { club_id: a.p_club_id }); return result(draftId)
      case 'get_club_event_arrangements': {
        const fromProposal = a.p_plan_id === conceptId
        return result({ plan: { ...workingPlan, ...(fromProposal ? { ...proposal, club_id:makers, origin:'officer', proposer_name_snapshot:'Amir Rahman' } : {}), id: a.p_plan_id },
          draft: { ...draft, plan_id: a.p_plan_id }, event_id: null })
      }
      case 'save_club_event_arrangements': case 'save_club_event_arrangements_request': case 'save_club_event_arrangements_media': {
        const version = Number(a.p_expected_version) + 1
        const fields = planningArgs(a)
        Object.assign(workingPlan,fields,{version})
        if (a.p_plan_id === conceptId) Object.assign(proposal,fields,{version})
        Object.assign(draft,fields,{ submitted_revision_id:null, submitted_plan_version:null })
        if (submission) submission.is_current_submission = false
        return result(version)
      }
      case 'submit_club_event_arrangements': {
        const version = Number(a.p_expected_version) + 1
        Object.assign(workingPlan,{version})
        Object.assign(draft,{submitted_revision_id:revisionId,submitted_plan_version:version})
        submission = { revision:{...revision,...draft,plan_id:String(a.p_plan_id),revision_number:2}, review:null, plan_id:String(a.p_plan_id), plan_version:version,origin:'leader',proposer_name:'Aisha Tan',is_current_submission:true }
        return result(revisionId)
      }
      case 'get_club_event_submission': return result(submission)
      case 'get_club_event_submissions': return result(submission && a.p_plan_id === submission.plan_id && !a.p_offset ? [submission] : [])
      case 'get_club_event_review_venue_names': return result([{revision_id:revisionId,venue_name:'Workshop Studio'}])
      case 'get_club_event_review_display': return result(submission ? [{revision:submission.revision,club_name:'Campus Hiking Club',original_venue_name:'Student Centre',alternative_venue_name:'Workshop Studio',review:submission.review,reviewer_name:'Nadia Lim'}] : [])
      case 'get_club_event_media_features': return result(true)
      case 'get_club_event_images': if (a.p_plan_id) return result([{image_id: eventFixtureId(151),path:'event-preview-one',mime_type:'image/png',position:0}]); return undefined
      case 'get_club_event_venues': return result([[schedule.venue_id,'Student Centre'],[suggestedVenue,'Workshop Studio']].map(([venue_id,name]) => ({ venue_id, name, capacity: 30, enabled: true, version: 1, availability_source: 'manual', availability_reference: null })))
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
      case 'search_club_posts_feed': return result(posts.filter(row => readablePost(row) && row.club_id === a.p_club_id && String(row.title).toLowerCase().includes(String(a.p_search ?? '').toLowerCase())))
      case 'get_club_post': return result(posts.filter(row => readablePost(row) && row.post_id === a.p_post_id))
      case 'get_my_club_authored_posts': return result(posts.filter(row => row.author_name === 'Aisha Tan'))
      case 'get_club_post_actions': return result(posts.filter(readablePost).map(row => ({
        post_id: row.post_id, can_edit: postTools(row.club_id) && row.author_name === 'Aisha Tan',
        can_delete: postTools(row.club_id) && row.author_name === 'Aisha Tan', can_engage: true,
      })))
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
  return { leaderByClub, errorFor, rpc, review }
}
