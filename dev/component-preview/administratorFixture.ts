type Row = Record<string, unknown>
const makeId = (n: number) => '81200000-0000-4000-8000-' + String(n).padStart(12, '0')
export const reviewIds = { application: makeId(1), club: makeId(11), venue: makeId(31), plan: makeId(41), event: makeId(51), revision: makeId(66), request: makeId(71), post: makeId(81) }
const { club, venue, plan, event, revision, request, post, application } = reviewIds
const root = '/clubs/admin'
const stamp = '2026-12-09T04:00:00Z'
const relative = (days: number, hours: number) => {
  const date = new Date()
  date.setUTCHours(hours, 0, 0, 0)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString()
}
const starts = relative(1, 2), ends = relative(1, 4), leader = makeId(91)
const states = ['active', 'started', 'frozen', 'completed', 'cancelled'] as const
export function adminPreviewPath(surface: string | null) {
  const paths: Record<string, string> = {
    overview: root, students: root + '/students', 'student-detail': root + '/students/aisha',
    clubs: root + '/clubs?tab=manage-clubs', applications: root + '/clubs?tab=pending-applications',
    'application-review': root + '/clubs?tab=pending-applications&application=' + application,
    'application-history': root + '/clubs?tab=application-history',
    'club-inspection': root + '/clubs?tab=manage-clubs&club=' + club,
    leadership: root + '/clubs?tab=manage-clubs&club=' + makeId(12),
    events: root + '/events', reviews: root + '/events/reviews', 'review-detail': root + '/events/reviews?revision=' + revision,
    'review-history': root + '/events/reviews?tab=review-history', 'event-revision': root + '/events/requests/' + request,
    'event-inspection': root + '/events/plans/' + plan,
    'event-frozen': root + '/events/plans/' + makeId(43), 'event-cancelled': root + '/events/plans/' + makeId(45),
    venues: root + '/event-venues/all', 'venue-detail': root + '/event-venues/' + venue,
    'venue-calendar': root + '/event-venues/' + venue + '/bookings', 'venue-create': root + '/event-venues/new',
    marketplace: root + '/marketplace', 'listing-detail': root + '/marketplace/drawing',
    forums: root + '/academic-forums', 'forum-archived': root + '/academic-forums/question/archived-notes',
    messages: root + '/messages', 'official-chat': root + '/messages/chat/university',
    'message-student': root + '/messages/new?student=aisha', reports: root + '/messages/reports',
    groups: root + '/messages/moderation/debate', announcements: root + '/university-announcements',
    moderation: root + '/announcements', 'club-post': root + '/announcements/' + post,
    audit: root + '/audit', student: '/',
  }
  return paths[surface ?? ''] ?? root
}
export function createAdminFixture(scenario: string) {
  let allowed = ['administrator', 'revoked', 'empty', 'loading', 'error'].includes(scenario)
  const empty = scenario === 'empty'
  const clubs: Row[] = [
    { id: club, name: 'Design & Makers Society', description: 'Workshops and open studio sessions.', status: 'active', leader_id: leader },
    { id: makeId(12), name: 'Campus Hiking Club', description: 'Trail skills and outings.', status: 'active', leader_id: null },
    { id: makeId(13), name: 'Debating Society', description: 'Weekly practice debates.', status: 'suspended', leader_id: leader },
  ].map(row => ({ ...row, created_at: stamp, leadership_revision: makeId(101) }))
  const applications: Row[] = [
    { id: application, name: 'Campus Zine Collective', description: 'Create a student-led publication workshop and a shared print archive.', status: 'pending' },
    { id: makeId(2), name: 'Student Astronomy Society', description: 'Organize observation nights and introductory astronomy sessions.', status: 'pending' },
    { id: makeId(3), name: 'Campus Language Exchange', description: 'Pair students for language practice.', status: 'approved' },
    { id: makeId(4), name: 'Sustainable Craft Circle', description: 'Share repair and craft techniques.', status: 'rejected' },
  ].map(row => ({ id: row.id, applicant_id: makeId(92), name: row.name, description: row.description, status: row.status, submitted_at: stamp,
    withdrawn_at: null, reviewed_at: row.status === 'pending' ? null : stamp, rejection_reason: row.status === 'rejected' ? 'A faculty contact is required.' : null }))
  const venues = [
    { venue_id: venue, name: 'University Seminar Hall', capacity: 80, enabled: true },
    { venue_id: makeId(32), name: 'Student Centre Workshop', capacity: 32, enabled: true },
    { venue_id: makeId(33), name: 'Lakeside Lecture Theatre', capacity: 120, enabled: false },
  ].map(row => ({ ...row, version: 1, availability_source: 'manual', availability_reference: 'Synthetic facilities record' }))
  const concept = { title: 'Open Studio Showcase', description: 'A fictional studio demonstration and student portfolio session.', audience: 'club',
    campus_kind: 'on_campus', registration_mode: 'open', fee_myr: 0 }
  const schedule = { starts_at: starts, ends_at: ends, venue_id: venue, external_location: null, expected_attendance: 30, capacity: 48 }
  const revisionRow = (number = 0) => ({ id: makeId(61 + number), plan_id: makeId(41 + number), revision_number: 1,
    base_revision_id: null, ...concept, ...schedule, submitted_at: stamp })
  const lifecycle = (number: number) => states[number] ?? 'active'
  const initialPlan = makeId(46)
  const proposedRevision = makeId(67)
  const effectiveRevision = makeId(61)
  const publishedPlan = (number: number) => ({
    id: makeId(41 + number), club_id: club, ...concept, status: 'published', origin: 'leader', version: 3, created_at: stamp,
    updated_at: stamp, closed_at: stamp, proposer_name_snapshot: 'Aisha Tan', concept_decision: 'accepted',
    concept_leader_name_snapshot: 'Aisha Tan', concept_decided_at: stamp, concept_rejection_reason: null,
  })
  const publishedEvent = (number: number) => ({
    id: makeId(51 + number), plan_id: makeId(41 + number), club_id: club, effective_revision_id: makeId(61 + number), version: 5,
    status: lifecycle(number) === 'cancelled' ? 'cancelled' : lifecycle(number) === 'completed' ? 'completed' : 'published',
    published_at: stamp, frozen_at: lifecycle(number) === 'frozen' ? stamp : null,
    freeze_cancellation_at: lifecycle(number) === 'frozen' ? starts : null, cancelled_at: lifecycle(number) === 'cancelled' ? stamp : null,
    cancelled_by_system: false, cancellation_reason: lifecycle(number) === 'cancelled' ? 'Synthetic venue closure' : null, inactive_club_deadline: null,
  })
  const submission = { ...revisionRow(5), id:revision,plan_id:initialPlan,title:'Campus Illustration Showcase' }
  let review: Row | null = null
  const history = (decision: string, reason: unknown) => ({
    revision_id: revision, decision, reason, reviewer_name_snapshot: 'Nadia Rahman', reviewed_at: stamp,
    availability_checked_at: decision === 'approved' ? stamp : null, availability_reference: decision === 'approved' ? 'Facilities preview' : null,
    alternative_venue_id: null, alternative_starts_at: null, alternative_ends_at: null,
  })
  const postRow = { post_id: post, club_id: club, club_name: String(clubs[0].name), club_status: 'active',
    title: 'Student studio workshop notice', author_name: 'Amir Rahman', visibility: 'officers', is_archived: false, is_deleted: false,
    version: 1, created_at: stamp, updated_at: stamp }
  const postHistory: Row[] = []
  const nominations: Row[] = [
    { invitation_id:makeId(125),club_name:clubs[1].name,status:'pending',issued_at:stamp,expires_at:relative(5,4),
      nominee_name:'Kavya Raman',administrator_name:'Nadia Rahman',outgoing_leader_name:'Aisha Tan',decided_at:null,
      reason:'Leadership succession review',external_authorization:'Synthetic student affairs record',cancellation_reason:null },
    { invitation_id:makeId(126),club_name:clubs[1].name,status:'accepted',issued_at:stamp,expires_at:relative(-1,4),
      nominee_name:'Aisha Tan',administrator_name:'Nadia Rahman',outgoing_leader_name:'Maya Wong',decided_at:stamp,
      reason:'Previous leadership transition',external_authorization:'Synthetic roster record',cancellation_reason:null },
  ]
  const caseRow = (kind: string, args: Row, number: number, decision: string | null) => ({
    kind, case_id: kind === 'revision' ? request : makeId(75 + number), plan_id: number === 0 ? initialPlan : kind === 'revision' ? plan : makeId(41 + number),
    event_id: kind === 'initial' ? null : makeId(51 + number), club_id: club, club_name: clubs[0].name,
    title: number === 0 ? submission.title : ['','Evening Illustration Workshop','Student Portfolio Clinic','Campus Safety Briefing'][number] ?? concept.title,
    revision_id: number === 0 ? revision : kind === 'revision' ? proposedRevision : makeId(61 + number), recorded_at: stamp, starts_at: starts, ends_at: ends, location: venues[0].name,
    leader_name: 'Aisha Tan', decision, reason: decision ? 'Synthetic review decision' : null, reviewed_at: decision ? stamp : null,
    administrator_name: 'Nadia Rahman', actionable: args.p_tab === 'pending_approvals' && !decision, is_response: kind === 'revision',
  })
  const numberFrom = (value: unknown, offset: number) => Math.max(0, Number(String(value).slice(-2)) - offset || 0)
  const matches = (value: unknown, args: Row) => String(value).toLowerCase().includes(String(args.p_search ?? '').toLowerCase())
  const paginate = <T>(rows: T[], args: Row) => empty ? [] : rows.slice(Number(args.p_offset ?? 0), Number(args.p_offset ?? 0) + Number(args.p_limit ?? 50))

  function privateRpc(name: string) {
    return /^get_admin_|^review_club_|^save_club_event_venue|^search_club_leader|^change_club_status|^nominate_club|^cancel_club_leadership_nomination|^moderate_club_post/.test(name) ||
      ['get_club_event_submission', 'get_club_event_review_queue', 'get_pending_club_event_revisions', 'get_club_event_lifecycle', 'get_club_event_review_display', 'get_club_post_moderation_history', 'get_club_event_venue_buffers', 'get_club_leadership_nominations', 'get_club_leadership_nomination_audit', 'get_club_leadership_history'].includes(name)
  }
  function rpc(name: string, a: Row): unknown {
    switch (name) {
      case 'get_my_clubs_admin_status': return allowed
      case 'get_club_leader_names': return (a.p_club_ids as string[]).map(club_id => ({ club_id, leader_name: 'Aisha Tan' }))
      case 'get_admin_event_administration_version': return 1
      case 'get_admin_club_event_review_queue': {
        const rows = a.p_tab === 'review_history'
          ? [caseRow('initial', a, 1, 'approved'), caseRow('initial', a, 2, 'rejected'), caseRow('cancellation', a, 3, 'cancelled')]
          : [...(review ? [] : [caseRow('initial', a, 0, null)]), caseRow('revision', a, 1, null)]
        return paginate(rows.filter(row => matches(row.title, a)), a)
      }
      case 'get_club_event_submission': return { revision: a.p_revision_id===revision?submission:revisionRow(numberFrom(a.p_revision_id,61)),
        review, plan_id: a.p_revision_id===revision?initialPlan:makeId(41+numberFrom(a.p_revision_id,61)), plan_version: 3,
        origin: 'leader', proposer_name: 'Aisha Tan', is_current_submission: !review }
      case 'get_club_event_review_queue': return review ? [] : [{ ...schedule, revision_id:revision,plan_id:initialPlan,plan_version:3,
        club_id:club,club_name:clubs[0].name,title:submission.title,submitted_at:stamp,venue_name:venues[0].name,venue_capacity:80,can_review:true }]
      case 'get_club_event_review_display': return (a.p_revision_ids as string[]).map(id => ({
        revision: { ...revisionRow(numberFrom(id,61)), id }, club_name: clubs[0].name, original_venue_name: venues[0].name,
        alternative_venue_name: null, review: id === revision ? review : { ...history(id.endsWith('62') ? 'approved' : 'rejected','Synthetic review'), revision_id: id },
        reviewer_name: 'Nadia Rahman',
      }))
      case 'get_admin_club_event_revision_images': return []
      case 'review_club_event_arrangements': review = history(String(a.p_decision), a.p_reason); return event
      case 'get_admin_published_club_events': {
        const labels = ['Open Studio Showcase', 'Sketchbook Exchange', 'Volunteer Briefing', 'Campus Print Workshop']
        return paginate(labels.map((title, index) => ({
          ...concept, ...schedule, title, event_id: makeId(51 + index), plan_id: makeId(41 + index), club_id: club, club_name: clubs[0].name, club_status: 'active',
          location: venues[0].name, effective_status: lifecycle(index), published_at: stamp, event_version: 5, effective_revision_id: makeId(61 + index),
        })).filter(row => matches(row.title,a) && (!a.p_category || a.p_category === 'all' ||
          ({ upcoming:'active', ongoing:'started', frozen:'frozen', completed:'completed' } as Record<string,string>)[String(a.p_category)] === row.effective_status)), a)
      }
      case 'get_admin_published_club_event': case 'get_admin_club_event_plan': {
        const n = numberFrom(a.p_plan_id,41)
        if (a.p_plan_id===initialPlan) return { plan:{ ...publishedPlan(n), title:submission.title, status:'arrangements', closed_at:null },
          club_name:clubs[0].name,club_status:'active',draft:null,event:null,effective_status:null }
        return { plan: publishedPlan(n), club_name: clubs[0].name, club_status: 'active', draft: null, event: publishedEvent(n), effective_status: lifecycle(n) }
      }
      case 'get_admin_club_event_revisions': {
        const n = numberFrom(a.p_plan_id,41)
        return [{ revision: revisionRow(n), review: { ...history('approved','Synthetic facilities verification'), revision_id: makeId(61+n) }, is_effective: true, booking: null }]
      }
      case 'get_admin_club_event_audit': return []
      case 'get_club_event_capabilities': return {
        event_id:a.p_event_id,effective_status:lifecycle(numberFrom(a.p_event_id,51)),server_now:stamp,
        registration_id:null,registration_status:null,confirmed_registration_id:null,pending_invitation_id:null,
        pending_invitation_expires_at:null,invitation_milliseconds_remaining:null,is_current_leader:false,is_current_organizer:false,
        can_register:false,can_respond:false,can_withdraw:false,can_invite:false,can_view_participants:false,can_view_invitations:false,
        can_manage_participants:false,can_cancel_invitations:false,can_edit_arrangements:false,can_cancel_event:false,
      }
      case 'get_club_event_revision_requests': case 'get_club_event_status_history': return []
      case 'get_club_event_cancellation_snapshot': return lifecycle(numberFrom(a.p_event_id, 51)) === 'cancelled' ? paginate([
        { category: 'confirmed_participant', effective_at: stamp, name: 'Maya Wong', issuer_name: null, invitation_issued_at: null, invitation_expires_at: null },
        { category: 'pending_invitee', effective_at: stamp, name: 'Alex Wong', issuer_name: 'Nadia Lim', invitation_issued_at: stamp, invitation_expires_at: starts },
      ], a) : []
      case 'get_club_event_lifecycle': {
        const n = numberFrom(a.p_event_id,51)
        return { event_id: makeId(51+n), version: 5, club_status:'active',status:lifecycle(n),
          frozen_at: lifecycle(n)==='frozen'?stamp:null,freeze_deadline:lifecycle(n)==='frozen'?starts:null,inactive_club_deadline:null,
          effective_cancelled_at:lifecycle(n)==='cancelled'?stamp:null, arrangements: revisionRow(n), can_admin_cancel: lifecycle(n)==='frozen' }
      }
      case 'get_pending_club_event_revisions': return [{ request_id: request, event_id: event, plan_id: plan, club_id: club, club_name: clubs[0].name,
        event_title: concept.title, revision_id: proposedRevision, base_revision_id: effectiveRevision, expected_event_version: 5, event_version: 5,
        requested_at: stamp, reason: 'Use the accessible entrance on the revised schedule.', effective_status: 'active',
        requires_external_availability_verification: true, requires_frozen_reschedule_authorization: false,
        revision: { ...revisionRow(), id:proposedRevision, base_revision_id:effectiveRevision, revision_number:2, starts_at:relative(2,2), ends_at:relative(2,4) },
        venue_name: venues[0].name, venue_capacity: 80, occupied: 12, venue_enabled: true, has_booking_conflict: false, server_now: stamp }]
      case 'get_admin_university_venues': case 'get_club_event_venues': return paginate(venues.filter(row => matches(row.name,a)),a)
      case 'get_admin_university_venue': return { venue: venues.find(row => row.venue_id === a.p_venue_id) ?? venues[0], policy: { timezone:'Asia/Kuala_Lumpur',opens:'08:00',closes:'24:00',enforced:true } }
      case 'get_admin_venue_calendar': return empty ? [] : [{ kind:'booking', entry_id:makeId(111), booking_id:makeId(111), event_id:event,
        revision_id:revision,title:concept.title,club_name:clubs[0].name,starts_at:starts,ends_at:ends,state:'active' }]
      case 'get_club_event_venue_buffers': return [{ venue_id:a.p_venue_id,venue_version:1,configured:true,preparation_minutes:20,cleanup_minutes:15 }]
      case 'get_admin_venue_hours_conflicts': case 'get_admin_unresolved_venue_requests': return []
      case 'save_club_event_venue': {
        const newId = typeof a.p_venue_id === 'string' ? a.p_venue_id : makeId(34)
        const existing = venues.find(row=>row.venue_id===newId)
        const record = { ...venues[0], venue_id:newId,name:String(a.p_name),capacity:Number(a.p_capacity),enabled:!!a.p_enabled }
        if(existing) Object.assign(existing,record); else venues.push(record)
        return newId
      }
      case 'get_admin_club_posts': return paginate([postRow].filter(row => matches(row.title,a) &&
        (!a.p_state || a.p_state==='all' || a.p_state===(row.is_archived?'archived':'unarchived'))),a)
      case 'get_admin_club_post': return { ...postRow,body:'Use the workshop entrance for this week’s preparation session.',images:[],like_count:2,comment_count:1 }
      case 'get_admin_club_post_comments': return [{ comment_id:makeId(121),author_name:'Maya Wong',body:'Can volunteers use the side entrance?',created_at:stamp,is_deleted:false,deleted_at:null }]
      case 'get_club_post_moderation_history': return postHistory
      case 'moderate_club_post': {
        postRow.is_archived=!!a.p_archive
        const previous=postRow.version++
        postHistory.unshift({ action:postRow.is_archived?'archived':'unarchived',reason:a.p_reason,administrator_name:'Nadia Rahman',
          previous_version:previous,new_version:postRow.version,recorded_at:stamp })
        return { post_id:post,is_archived:postRow.is_archived,version:postRow.version }
      }
      case 'review_club_application': {
        const row=applications.find(record=>record.id===a.p_application_id)
        if(row) Object.assign(row,{status:a.p_decision,reviewed_at:stamp,rejection_reason:a.p_reason})
        return null
      }
      case 'get_admin_club_application_history': return paginate(applications.filter(row => row.status!=='pending' && (!a.p_decision || row.status===a.p_decision) && matches(row.name,a)).map(row=>({ ...row, application_id:row.id,
        decision:row.status,applicant_name:'Maya Wong',administrator_name:'Nadia Rahman',club_id:row.status==='approved'?club:null,club_name:row.status==='approved'?clubs[0].name:null })),a)
      case 'get_club_leadership_nominations': return paginate(nominations.filter(() => a.p_club_id===makeId(12)),a)
      case 'get_club_leadership_nomination_audit': return [{ event_type:'nominated', actor_name:'Nadia Rahman', recorded_at:stamp }]
      case 'cancel_club_leadership_nomination': {
        const candidate=nominations.find(row=>row.invitation_id===a.p_invitation_id && row.status==='pending')
        if(candidate) Object.assign(candidate,{status:'cancelled',cancellation_reason:a.p_reason,decided_at:stamp})
        return 'cancelled'
      }
      case 'get_club_leadership_history': return []
      case 'get_my_club_officer_permissions': return [{ can_post:['officer','combined'].includes(scenario),manage_members:scenario==='combined',manage_invitations:scenario==='combined' }]
      default: return undefined
    }
  }
  return {
    allowed: () => allowed, revoke: () => { allowed = false },
    table: (name: string) => name === 'clubs' ? empty ? [] : clubs.filter(row => allowed || row.status === 'active') :
      name === 'club_applications' ? allowed && !empty ? applications : [] : name === 'profiles' ?
      [{ id: '11700000-0000-4000-8000-000000000001', full_name: allowed ? 'Nadia Rahman' : 'Aisha Tan' }] : undefined,
    rpc, privateRpc,
  }
}
