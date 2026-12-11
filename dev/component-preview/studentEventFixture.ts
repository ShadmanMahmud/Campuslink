export const eventFixtureId = (n: number) => '73100000-0000-4000-8000-' + String(n).padStart(12, '0')
type Args = Record<string, unknown>
type EssentialEvent = {
  event_id: string; club_id: string; club_name: string; title: string; status: string; essential_only: boolean
  starts_at: string; ends_at: string; location: string; fee_myr: number; club_status: string
  frozen_at: string | null; effective_cancelled_at: string | null
}

export function eventFixture(hiking: string, makers: string, history: EssentialEvent, issued: string) {
  const now = Date.now()
  const at = (days: number, hours = 0) => new Date(now + days * 86400000 + hours * 3600000).toISOString()
  const entries = [
    { id: 1, title: 'Trail Skills Workshop', club: hiking, clubName: 'Campus Hiking Club', venue: 'Student Centre', days: 4, fee: 0, status: 'active' },
    { id: 2, title: 'Print and Zine Studio', club: makers, clubName: 'Design & Makers Society', venue: 'Design Studio 2', days: 7, fee: 12, status: 'active' },
    { id: 3, title: 'Campus Nature Walk and Student Wildlife Observation Workshop', club: hiking, clubName: 'Campus Hiking Club', venue: 'Lakeside Promenade, North Entrance and Outdoor Learning Pavilion', days: 9, fee: 0, status: 'active' },
    { id: 4, title: 'Prototyping Open House', club: makers, clubName: 'Design & Makers Society', venue: 'Workshop Atrium', days: -1, fee: 0, status: 'completed' },
    { id: 5, title: 'Evening Trail Briefing', club: hiking, clubName: 'Campus Hiking Club', venue: 'Student Centre', days: 3, fee: 0, status: 'frozen' },
    { id: 6, title: 'Sketchbook Exchange', club: makers, clubName: 'Design & Makers Society', venue: 'Library Studio', days: 0, fee: 0, status: 'started' },
    { id: 7, title: 'Materials Lab Orientation', club: makers, clubName: 'Design & Makers Society', venue: 'Materials Lab', days: 0, fee: 0, status: 'active' },
  ].map(entry => ({
    event_id: eventFixtureId(entry.id), title: entry.title, club_id: entry.club, club_name: entry.clubName,
    location: entry.venue, starts_at: at(entry.days), ends_at: at(entry.days, 2), fee_myr: entry.fee,
    status: entry.status, effective_status: entry.status, essential_only: false, club_status: 'active',
    frozen_at: entry.status === 'frozen' ? issued : null, effective_cancelled_at: null, server_now: at(0),
    capacity: 24, occupied: 8, available_places: 16, campus_kind: 'on_campus', audience: 'public',
    registration_mode: entry.id === 2 ? 'invitation_only' : 'open',
    description: entry.id === 1
      ? 'Practice trail planning, map reading and group safety with the Campus Hiking Club. Bring a notebook and comfortable shoes. Materials are provided.'
      : 'Spend an afternoon learning together with other students. Materials are provided.',
  }))
  const inviteId = eventFixtureId(31)
  const registrationId = eventFixtureId(32)
  const historicalRegistrationId = eventFixtureId(33)
  const ongoingRegistrationId = eventFixtureId(40)
  const invitedRegistrationId = eventFixtureId(35)
  let invitationStatus = 'pending'
  let registrationStatus: string | null = null
  const artistEvent = entries[1]
  const previousInvitations = [
    { event: entries[5], status: 'accepted' },
    { event: entries[2], status: 'declined' },
    { event: entries[3], status: 'expired' },
  ].map((row, index) => ({ ...row, invitation_id: eventFixtureId(36 + index), issuer_name: 'Nadia Lim',
    issued_at: issued, expires_at: at(-2), offered_fee_myr: row.event.fee_myr, can_respond: false }))

  return {
    discover_club_events: (args: Args) => {
      const visible = entries.filter(event => {
        if (args.p_club_id && event.club_id !== args.p_club_id) return false
        if (!event.title.toLowerCase().includes(String(args.p_search ?? '').toLowerCase())) return false
        const awaiting = event.status === 'active' && event.starts_at <= event.server_now
        if (args.p_period === 'started') return event.status === 'started' || awaiting
        if (args.p_period === 'upcoming') return event.status === 'active' && !awaiting
        return event.status === args.p_period
      })
      if (args.p_sort === 'latest') visible.reverse()
      return visible.slice(Number(args.p_offset), Number(args.p_offset) + Number(args.p_limit))
    },
    get_club_event_participation_details: (args: Args) => entries.find(event => event.event_id === args.p_event_id) ??
      (args.p_event_id === history.event_id ? { ...history, status: 'cancelled' } : null),
    get_club_event_capabilities: (args: Args) => {
      const event = entries.find(item => item.event_id === args.p_event_id)
      const pending = event === artistEvent && invitationStatus === 'pending'
      const historical = args.p_event_id === history.event_id
      const ongoing = event === entries[5]
      const mine = historical || ongoing ? 'confirmed' : event === entries[0] ? registrationStatus : null
      const ownId = historical ? historicalRegistrationId : ongoing ? ongoingRegistrationId : registrationId
      return {
        event_id: args.p_event_id, effective_status: event?.status ?? 'cancelled', server_now: at(0),
        registration_id: mine ? ownId : null, registration_status: mine || null,
        confirmed_registration_id: !historical && mine === 'confirmed' ? ownId : null,
        attendance: ongoing ? 'attended' : null,
        pending_invitation_id: pending ? inviteId : null, pending_invitation_expires_at: pending ? at(2) : null,
        invitation_milliseconds_remaining: pending ? 172800000 : null,
        is_current_leader: false, is_current_organizer: false,
        registration_open: event?.status === 'active' && event.starts_at > event.server_now && event !== entries[2],
        can_register: event === entries[0] && mine !== 'confirmed', can_respond: pending, can_withdraw: event === entries[0] && mine === 'confirmed',
        can_invite: false, can_view_participants: false, can_view_invitations: false, can_manage_participants: false,
        can_cancel_invitations: false, can_edit_arrangements: false, can_cancel_event: false,
      }
    },
    get_my_club_events: () => [
      { registration_id: historicalRegistrationId, registration_status: 'confirmed', confirmed_at: issued, ended_at: null,
        event: { ...history, starts_at: at(-1), ends_at: at(-1, 2), status: 'cancelled' }, can_withdraw: false },
      { registration_id: eventFixtureId(34), registration_status: 'confirmed', confirmed_at: issued, ended_at: null,
        event: entries[3], can_withdraw: false, attendance: 'attended' },
      { registration_id: eventFixtureId(39), registration_status: 'confirmed', confirmed_at: issued, ended_at: null,
        event: entries[2], can_withdraw: false },
      { registration_id: ongoingRegistrationId, registration_status: 'confirmed', confirmed_at: issued, ended_at: null,
        event: entries[5], can_withdraw: false, attendance: 'attended' },
      ...(registrationStatus ? [{ registration_id: registrationId, registration_status: registrationStatus, confirmed_at: at(0),
        ended_at: null, event: entries[0], can_withdraw: registrationStatus === 'confirmed' }] : []),
      ...(invitationStatus === 'accepted' ? [{ registration_id: invitedRegistrationId, registration_status: 'confirmed', confirmed_at: at(0),
        ended_at: null, event: artistEvent, can_withdraw: false }] : []),
    ],
    get_my_club_event_invitations: () => [{ invitation_id: inviteId, event: artistEvent, status: invitationStatus,
      issuer_name: 'Nadia Lim', issued_at: issued, expires_at: at(2), offered_fee_myr: artistEvent.fee_myr, can_respond: invitationStatus === 'pending' },
      ...previousInvitations],
    register_for_club_event: () => { registrationStatus = 'confirmed'; return { status: 'confirmed', registration_id: registrationId } },
    cancel_club_event_registration: () => { registrationStatus = 'cancelled'; return { status: 'cancelled', registration_id: registrationId } },
    respond_to_club_event_invitation: (args: Args) => {
      if (args.p_response === 'accept') {
        invitationStatus = 'accepted'
        return { status: 'confirmed', registration_id: invitedRegistrationId }
      }
      invitationStatus = 'declined'
      return { status: 'declined' }
    },
    get_club_event_images: (args: Args) => {
      const paths = args.p_event_id === entries[0].event_id ? ['event-preview-one', 'event-preview-two']
        : args.p_event_id === artistEvent.event_id ? ['event-preview-three'] : []
      return paths.map((path, position) => ({ image_id: eventFixtureId(40 + position), path, mime_type: 'image/png', position }))
    },
  } satisfies Record<string, (args: Args) => unknown>
}
