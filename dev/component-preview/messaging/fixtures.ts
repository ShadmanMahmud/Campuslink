import type { Club, Listing, Message, Person, State, Term, Thread } from './model'

export const student = 'aisha'
export const admin = 'nadia'
export const inbox = '/messages'
export const adminInbox = '/admin/messages'
const date = (day: number, hour: number, minute = 0) => Date.UTC(2026, 11, day, hour - 8, minute)
const now = date(10, 16)
const people: Person[] = [
  { id: student, name: 'Aisha Tan', role: 'student', studentId: 'CL-SYN-1042' },
  { id: 'maya', name: 'Maya Chen', role: 'student', studentId: 'CL-SYN-1058' },
  { id: 'jamie', name: 'Jamie Lee', role: 'student', studentId: 'CL-SYN-2064' },
  { id: 'imran', name: 'Imran Aziz', role: 'student', studentId: 'CL-SYN-3046' },
  { id: 'sofia', name: 'Sofia Lim', role: 'student', studentId: 'CL-SYN-5100' },
  { id: 'dev', name: 'Dev Rao', role: 'student', studentId: 'CL-SYN-6034' },
  { id: admin, name: 'Nadia Rahman', role: 'administrator' },
]
const clubs: Club[] = [
  { id: 'debate', name: 'Debate Society', approved: true, joining: 'open' },
  { id: 'coding', name: 'Coding Collective', approved: true, joining: 'open' },
  { id: 'volunteer', name: 'Campus Volunteers', approved: true, joining: 'open' },
  { id: 'design', name: 'Design Society', approved: true, joining: 'invitation' },
  { id: 'film', name: 'Film Society', approved: true, joining: 'invitation' },
]
const term = (who: string, club: string, role: Term['role'], flags: Partial<Term> = {}): Term =>
  ({ student: who, club, role, began: date(1, 9), ...flags })
const terms: Term[] = [
  term(student, 'debate', 'Member', { began: date(8, 9), ends: date(16, 9) }),
  term('maya', 'debate', 'Leader', { invite: true }),
  term('imran', 'debate', 'Officer', { moderate: true }),
  term('jamie', 'debate', 'Member'),
  term(student, 'coding', 'Leader', { invite: true }),
  term('jamie', 'coding', 'Officer', { moderate: true }),
  term('dev', 'coding', 'Member'),
  term(student, 'volunteer', 'Officer', { moderate: true }),
  term('imran', 'volunteer', 'Leader'),
  term('sofia', 'volunteer', 'Member'),
  term('sofia', 'design', 'Leader', { invite: true }),
  term('maya', 'design', 'Officer'),
  term('jamie', 'film', 'Officer'),
]
const listings: Listing[] = [
  { id: 'headphones', title: 'Wireless headphones', seller: 'jamie', price: 85, status: 'Available', photo: 'headphones' },
  { id: 'design-book', title: 'Design fundamentals', seller: 'sofia', price: 32, status: 'Reserved', photo: 'book' },
  { id: 'study-lamp', title: 'Adjustable study lamp', seller: 'dev', price: 45, status: 'Sold', photo: 'lamp' },
]
const msg = (id: string, author: string, day: number, hour: number, body: string, options: Partial<Message> = {}): Message =>
  ({ id, author, at: date(day, hour), body, ...options })
const threads: Thread[] = [
  { id: 'university', scope: { kind: 'official' }, participants: [admin, student], messages: [
    msg('uni-1', admin, 10, 9, 'Hi Aisha, we’ve reviewed your venue booking enquiry. You can collect the updated access form from Student Services.'),
    msg('uni-2', student, 10, 10, 'Thank you. Can I collect it Thursday afternoon?'),
    msg('uni-3', admin, 10, 11, 'Yes, the counter is open until 4:30 pm. Please bring your student card.'),
  ] },
  { id: 'debate-group', scope: { kind: 'group', club: 'debate' }, participants: [], messages: [
    msg('old-debate', 'maya', 6, 10, 'Earlier committee planning before Aisha joined.', { role: 'Leader' }),
    msg('debate-1', 'maya', 9, 11, 'The practice round is in Seminar Room 2 this Friday at 3 pm. Bring one motion you’d like to practise.', { role: 'Leader' }),
    msg('debate-2', 'imran', 9, 13, 'I’ve shared a prompt sheet below. We’ll spend the first ten minutes on rebuttals.', { role: 'Officer', image: 'study-notes' }),
    msg('debate-3', student, 10, 10, 'Can we leave a few minutes for feedback after the second round?', { role: 'Member', replyTo: 'debate-1' }),
    msg('debate-4', 'maya', 10, 11, 'Yes. I’ll keep the second round short so everyone gets feedback.', { role: 'Leader' }),
  ] },
  { id: 'debate-personal', scope: { kind: 'club', club: 'debate' }, participants: [student, 'maya'], messages: [
    msg('personal-1', 'maya', 8, 11, 'Would you like to try chairing a practice round next week?'),
    msg('personal-2', student, 8, 12, 'Yes. Could you send the order of speakers when it’s ready?', { edited: true }),
    msg('personal-3', 'maya', 9, 12, 'Of course. I’ve added a short example to the practice notes.', { replyTo: 'personal-2' }),
    msg('personal-4', student, 9, 13, '', { removal: { kind: 'deleted' } }),
    msg('personal-5', 'maya', 9, 14, 'We can confirm the timing before Friday.', { replyTo: 'personal-4' }),
  ] },
  { id: 'coding-group', scope: { kind: 'group', club: 'coding' }, participants: [], messages: [
    msg('coding-1', 'jamie', 9, 15, 'The lab is booked for Saturday. Bring the code example you want to walk through.', { role: 'Officer' }),
    msg('coding-2', 'dev', 10, 13, 'I’ll bring the example from last week’s workshop.', { role: 'Member' }),
  ] },
  { id: 'volunteer-group', scope: { kind: 'group', club: 'volunteer' }, participants: [], messages: [
    msg('volunteer-1', 'imran', 9, 15, 'Sign-in for the food drive starts at 8:30 am in the foyer.', { role: 'Leader' }),
    msg('volunteer-2', 'sofia', 10, 13, 'I added an off-topic post to the group for moderation practice.', { role: 'Member' }),
    msg('volunteer-3', 'imran', 10, 14, '', { role: 'Leader', removal: { kind: 'moderated', actor: student, reason: 'Removed an off-topic link.', at: date(10, 15) } }),
  ] },
  { id: 'design-group', scope: { kind: 'group', club: 'design' }, participants: [], messages: [] },
  { id: 'film-group', scope: { kind: 'group', club: 'film' }, participants: [], messages: [] },
  { id: 'listing-headphones', scope: { kind: 'marketplace', listing: 'headphones' }, participants: [student, 'jamie'], messages: [
    msg('sale-1', student, 9, 10, 'Hi Jamie, are the headphones still available?'),
    msg('sale-2', 'jamie', 9, 11, 'Yes. They come with the original travel case.', { image: 'headphones' }),
    msg('sale-3', 'jamie', 10, 12, 'I can meet near the library entrance tomorrow afternoon.'),
  ] },
  { id: 'listing-lamp', scope: { kind: 'marketplace', listing: 'study-lamp' }, participants: [student, 'dev'], messages: [
    msg('lamp-1', 'dev', 9, 13, 'The lamp has been sold. Thanks for checking.'),
  ] },
  { id: 'volunteer-personal', scope: { kind: 'club', club: 'volunteer' }, participants: [student, 'sofia'], messages: [
    msg('volunteer-personal-1', student, 8, 11, 'Can you confirm how many people are on the morning shift?'),
    msg('volunteer-personal-2', 'sofia', 9, 12, 'We have six people confirmed for the morning.'),
  ] },
]

export function messagingFixture(scenario: string | null): State {
  let current = terms.map(item => ({ ...item }))
  if (scenario === 'expired' || scenario === 'removed') current = current.map(item =>
    item.student === student && item.club === 'debate' ? { ...item, ends: date(10, scenario === 'expired' ? 9 : 10) } : item)
  if (scenario === 'joined') current = current.map(item =>
    item.student === student && item.club === 'debate' ? { ...item, began: date(10, 8) } : item)
  if (scenario === 'rejoined' || scenario === 'renewed') {
    current = current.map(item => item.student === student && item.club === 'debate' ? { ...item, ends: date(9, 12) } : item)
    current.push(term(student, 'debate', 'Member', { began: date(10, 8), ends: date(18, 9) }))
  }
  if (scenario === 'revoked') current = current.map(item =>
    item.student === student && item.club === 'volunteer' ? { ...item, role: 'Member', moderate: false } : item)
  return {
    people, clubs, terms: current, now, listings,
    threads: scenario === 'empty' ? threads.filter(thread => thread.scope.kind === 'group').map(thread => ({ ...thread, messages: [] })) : threads,
    lastSeen: { 'aisha/debate-personal': date(9, 16), 'aisha/debate-group': date(10, 10), 'aisha/volunteer-personal': date(10, 8) },
    access: scenario === 'audit' ? [{ actor: admin, club: 'debate', reason: 'Review a report about group conduct.', at: date(10, 13) }] : [],
    reports: [{ id: 'sample-report', actor: student, thread: 'listing-headphones', message: 'sale-3', reason: 'Unwanted contact',
      explanation: 'The recipient asked the seller to stop sending meeting requests.', at: date(10, 14) }],
  }
}

const surfaces: Record<string, string> = {
  inbox, official: inbox + '/chat/university', group: inbox + '/chat/debate-group', personal: inbox + '/chat/debate-personal',
  club: inbox + '/clubs/debate', leader: inbox + '/clubs/coding', officer: inbox + '/clubs/volunteer',
  'group-moderation': inbox + '/chat/volunteer-group', revoked: inbox + '/chat/volunteer-personal',
  membership: inbox + '/club/design', unavailable: inbox + '/club/film',
  marketplace: inbox + '/marketplace', listing: inbox + '/listing/headphones', reserved: inbox + '/listing/design-book', sold: inbox + '/listing/study-lamp',
  'marketplace-thread': inbox + '/chat/listing-headphones', denied: inbox + '/chat/debate-group',
  admin: adminInbox, 'admin-official': adminInbox + '/chat/university', 'admin-new': adminInbox + '/new',
  'admin-groups': adminInbox + '/moderation', 'admin-audit': adminInbox + '/moderation/debate',
  'admin-reports': adminInbox + '/reports', 'admin-volunteer': adminInbox + '/moderation/volunteer',
}

export function messagingPreviewPath(surface: string | null) { return surfaces[surface ?? ''] ?? inbox }
