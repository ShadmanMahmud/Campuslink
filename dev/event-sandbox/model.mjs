export const start = Date.parse('2026-12-12T16:00:00+08:00')
export const minute = 60_000
export const people = [
  { id: 'DEMO-101', name: 'Avery Lim' }, { id: 'DEMO-102', name: 'Riley Tan' },
  { id: 'DEMO-103', name: 'Casey Wong' }, { id: 'DEMO-104', name: 'Jamie Lee' },
  { id: 'DEMO-105', name: 'Sky Ng' },
]
export const roles = ['Club Leader', 'Attendance-only Officer', 'Walk-in-only Officer', 'Officer with both permissions',
  'Officer without execution permissions', 'Ordinary Student', 'Registered Participant', 'University Administrator', 'Proposal Officer', 'Invitation Officer', 'Invitation Withdrawal Officer', 'Participant Removal Officer']
export const scenarios = ['Free open registration', 'Paid open registration', 'Invitation-only', 'Full capacity',
  'Attendance disabled', 'Attendance active', 'Attendance paused', 'Cancellation', 'Venue reclamation']
export function fixture(scenario = scenarios[0]) {
  const commenced = scenario.startsWith('Attendance')
  return { scenario, now: commenced ? start + 30 * minute : start - 1440 * minute, starts: start, ends: start + 180 * minute,
    started: commenced ? start : null, completed: null, cancelled: null, frozen: null, deadline: null,
    registration: true, attendance: scenario === 'Attendance active', tracked: ['Attendance active','Attendance paused'].includes(scenario),
    venue: 'Studio A', preparation: 30, reclaimed: false, proposal: null, capacity: scenario === 'Full capacity' ? 2 : 5,
    fee: scenario === 'Paid open registration' ? 15 : 0, invitationOnly: scenario === 'Invitation-only',
    participants: [{ ...people[0], source: 'Self-service', checked: false }],
    invitations: [{ ...people[2], issued: start - 1440 * minute, expires: scenario === 'Full capacity' ? start : start - 720 * minute, issuer: roles[0] }],
    registrationHistory: [], revisionPending: false, superseded: false, history: [], notices: [] }
}
export function view(e, role) {
  const status = e.cancelled !== null || (e.deadline !== null && e.now >= e.deadline) ? 'Cancelled'
    : e.completed !== null || e.now >= e.ends ? 'Completed' : e.frozen !== null ? 'Frozen'
      : e.started !== null ? 'Ongoing' : e.now >= e.starts ? 'Awaiting commencement' : 'Upcoming'
  const live = !['Frozen','Cancelled','Completed'].includes(status)
  const leader = role === roles[0]
  const admin = role === roles[7]
  const attendance = leader || role === roles[1] || role === roles[3]
  const walkIn = leader || role === roles[2] || role === roles[3]
  const occupied = e.participants.length + e.invitations.filter(i => e.now < i.expires).length
  const propose = role === roles[8]
  const invite = leader || role === roles[9]
  const withdrawInvite = leader || role === roles[10]
  const remove = leader || role === roles[11]
  return { status, live, leader, admin, attendance, walkIn, occupied, propose, invite, withdrawInvite, remove,
    organizer: leader || attendance || walkIn || invite || withdrawInvite || remove,
    registrationOpen: live && e.registration && (e.started !== null || e.now < e.starts),
    canWithdraw: !['Completed','Cancelled'].includes(status) && e.started === null && e.now < e.starts,
    canManageRoster: live && e.started === null && e.now < e.starts,
    canStart: leader && live && e.started === null && e.now >= e.starts - Math.min(30,e.preparation) * minute,
    canControl: leader && live && e.started !== null,
    canCheck: attendance && live && e.started !== null && e.attendance }
}
export function search(e, role, query, exact, walking) {
  const v = view(e,role)
  const term = query.trim().toLowerCase()
  if ((walking ? !v.walkIn || !v.registrationOpen || e.invitationOnly : !v.attendance) || term.length < (exact ? 1 : 3)) return []
  return (walking ? people.filter(p => !e.participants.some(r => r.id === p.id)) : e.participants)
    .filter(p => exact ? p.id.toLowerCase() === term : p.name.toLowerCase().includes(term))
}
export function apply(e, role, action, input = {}) {
  const v = view(e,role)
  const denied = message => { throw Error(message) }
  const record = (changes, label, notice = false) => ({ ...e, ...changes,
    history: [{ label, role, at: e.now }, ...e.history],
    notices: notice ? [makeNotice(e,label), ...e.notices] : e.notices })
  const operational = () => { if (!v.live) denied('This Event cannot operate now.') }
  const student = role === roles[5] || role === roles[6]
  if (action === 'start' && v.canStart) return record({started:e.now,registration:input.registration,attendance:input.attendance,tracked:input.attendance,revisionPending:false,superseded:e.revisionPending},'Event commenced')
  if (action === 'settings' && v.canControl) return record({ ...input, tracked:e.tracked || input.attendance === true },
    input.registration !== undefined ? (input.registration ? 'Registration reopened' : 'Registration closed') : (input.attendance ? 'Attendance enabled' : 'Attendance paused'))
  if (action === 'complete' && v.canControl) return record({completed:e.now,registration:false,attendance:false,invitations:[]},'Completed early',true)
  if (action === 'freeze' && v.admin && v.live) return record({frozen:e.now,deadline:e.started === null ? e.starts : e.ends,
    ...(e.started !== null && {registration:false,attendance:false})},`University freeze: ${input.reason}`,true)
  if (action === 'invite' && (v.invite) && v.registrationOpen) {
    const recipient = people.find(p => p.id === input.id)
    if (!recipient || e.participants.some(p => p.id === input.id) || e.invitations.some(i => i.id === input.id && e.now < i.expires))
      denied('Already registered or invited.')
    if (v.occupied >= e.capacity) denied('Capacity is full.')
    const presets = { '12h': Math.min(e.now+720*minute,e.ends), '24h': Math.min(e.now+1440*minute,e.ends),
      '48h': Math.min(e.now+2880*minute,e.ends), start:e.starts, end:e.ends, custom:input.custom }
    const expires = presets[input.expiry ?? '12h']
    if (!Number.isFinite(expires) || expires<=e.now || expires>e.ends) denied('Invalid invitation expiry.')
    return record({invitations:[...e.invitations.filter(i => i.id !== input.id),{...recipient,issued:e.now,expires,issuer:role}]}, 'Invitation issued')
  }
  if (action === 'resume' && v.admin && v.status === 'Frozen' && !e.reclaimed) return record({frozen:null,deadline:null},'Event resumed',true)
  if (action === 'reclaim' && v.admin && v.status === 'Frozen' && !e.reclaimed && e.started === null)
    return record({reclaimed:true},`Venue reclaimed: ${input.reason}`,true)
  if (action === 'propose' && v.leader && v.status === 'Frozen' && e.reclaimed && e.started === null)
    return record({proposal:'Studio B'},'Replacement submitted')
  if (action === 'approve' && v.admin && v.status === 'Frozen' && e.proposal && e.started === null && input.verified)
    return record({venue:e.proposal,reclaimed:false,proposal:null},'Replacement approved. Awaiting university administrator resumption.',true)
  if (action === 'cancel' && (v.leader || v.admin) && !['Completed','Cancelled'].includes(v.status))
    return record({cancelled:e.now,registration:false,attendance:false,invitations:[]},`Event cancelled: ${input.reason}`,true)
  if (action === 'withdraw' && student && v.canWithdraw) {
    const id = role === roles[6] ? people[0].id : people[2].id
    const previous=e.participants.find(p=>p.id===id)
    if (!previous) denied('No confirmed registration.')
    return record({participants:e.participants.filter(p=>p.id!==id),registrationHistory:[...e.registrationHistory,previous]},'Registration withdrawn')
  }
  if (action === 'decline' && student) {
    const id=role===roles[6]?people[0].id:people[2].id
    if (['Completed','Cancelled'].includes(v.status) || !e.invitations.some(p=>p.id===id && e.now<p.expires)) denied('No valid invitation.')
    return record({invitations:e.invitations.filter(p=>p.id!==id)},'Invitation declined')
  }
  if (action === 'withdraw_invitation' && v.withdrawInvite && v.canManageRoster) {
    const row=e.invitations.find(i=>i.id===input.id && e.now<i.expires)
    if (!row || (!v.leader && row.issuer!==role)) denied('Only the issuer or Leader may withdraw the invitation.')
    return record({invitations:e.invitations.filter(p=>p!==row)},'Invitation withdrawn')
  }
  if (action === 'remove' && v.remove && v.canManageRoster && input.reason?.trim()) {
    const row=e.participants.find(p=>p.id===input.id)
    if (!row) denied('Select a confirmed participant.')
    return record({participants:e.participants.filter(p=>p!==row),registrationHistory:[...e.registrationHistory,row]},'Participant removed')
  }
  if (action === 'submit_revision' && v.leader && v.canManageRoster) return record({revisionPending:true},'Revision submitted')
  if (['register','accept','walk'].includes(action)) {
    operational()
    if (!v.registrationOpen) denied('Registration is closed.')
    if (action === 'walk' ? !v.walkIn || !input.consent || e.invitationOnly : !student) denied('This admission is unavailable.')
    if (action === 'register' && e.invitationOnly) denied('Use the authorized admission process.')
    if (student && input.id !== (role === roles[6] ? people[0].id : people[2].id)) denied('Invitations are bound to the recipient account.')
    const person = people.find(p => p.id === input.id)
    const offer = e.invitations.find(p => p.id === input.id && e.now < p.expires)
    if (!person || (action === 'accept' && !offer) || (action === 'walk' && offer)) denied('A valid student selection or invitation is required.')
    if (e.participants.some(p => p.id === input.id)) denied('Already registered.')
    if (v.occupied >= e.capacity && !offer) denied('Capacity is full.')
    if (input.check && (action !== 'walk' || !v.canCheck)) denied('Attendance permission or session unavailable.')
    return record({participants:[...e.participants,{...person,source:action==='walk'?'Walk-in':'Student',checked:!!input.check, corrected:false}],
      invitations:e.invitations.filter(i => i.id !== input.id)},`${person.name} registered${input.check ? ' and checked in' : ''}`)
  }
  if (action === 'check' || action === 'correct') {
    operational()
    if (action === 'check' ? !v.canCheck : !v.leader || !input.reason?.trim()) denied('Attendance action unavailable.')
    const person = e.participants.find(p => p.id === input.id)
    if (!person || person.checked === (action === 'check')) denied('Attendance has already been recorded or corrected.')
    return record({participants:e.participants.map(p => p===person ? {...p,checked:action==='check',corrected:action==='correct'} : p)},
      action === 'check' ? `${person.name} checked in` : `Corrected ${person.name}: ${input.reason}`)
  }
  return denied('Action unavailable for this role or Event state.')
}

export function makeNotice(e,label,at=e.now) {
  return { label,at, recipients:[...new Set([...e.participants.map(p=>p.id),...e.invitations.filter(i=>i.issued<=at && at<i.expires).map(i=>i.id)])] }
}
