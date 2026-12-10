export type Person = { id: string; name: string; role: 'student' | 'administrator'; studentId?: string }
export type Club = { id: string; name: string; approved: boolean; joining: 'open' | 'invitation' }
export type Term = { student: string; club: string; began: number; ends?: number; role: 'Member' | 'Leader' | 'Officer'; invite?: boolean; moderate?: boolean }
export type Listing = { id: string; title: string; seller: string; price: number; status: 'Available' | 'Reserved' | 'Sold'; photo: 'headphones' | 'book' | 'lamp' }
export type Scope = { kind: 'official' } | { kind: 'club' | 'membership' | 'group'; club: string } | { kind: 'marketplace'; listing: string }
export type ImageKey = 'study-notes' | 'headphones' | 'book' | 'lamp'
export type Message = {
  id: string; author: string; at: number; body: string; image?: ImageKey; replyTo?: string; edited?: boolean
  role?: Term['role']; removal?: { kind: 'deleted' } | { kind: 'moderated'; actor: string; reason: string; at: number }
}
export type Thread = { id: string; scope: Scope; participants: string[]; messages: Message[] }
export type Access = { actor: string; club: string; reason: string; at: number }
export type Report = { id: string; actor: string; thread: string; message: string; reason: string; explanation: string; at: number }
export type State = {
  people: Person[]; clubs: Club[]; terms: Term[]; listings: Listing[]; threads: Thread[]
  access: Access[]; reports: Report[]; lastSeen: Record<string, number>; now: number
}

export const person = (state: State, id: string) => state.people.find(item => item.id === id)
export const club = (state: State, id: string) => state.clubs.find(item => item.id === id && item.approved)
export const listing = (state: State, id: string) => state.listings.find(item => item.id === id)
export const moderator = (state: State, actor: string) => person(state, actor)?.role === 'administrator'
export const activeTerm = (state: State, actor: string, clubId: string) => state.terms.find(term =>
  term.student === actor && term.club === clubId && !!club(state, clubId) &&
  term.began <= state.now && (term.ends === undefined || state.now < term.ends),
)
const officer = (term?: Term) => term?.role === 'Leader' || term?.role === 'Officer'
export const isStudent = (state: State, id: string) => person(state, id)?.role === 'student'

export function membershipContacts(state: State, clubId: string, actor: string) {
  if (!isStudent(state, actor) || club(state, clubId)?.joining !== 'invitation' || activeTerm(state, actor, clubId)) return []
  return state.people.filter(candidate => candidate.id !== actor && isStudent(state, candidate.id) &&
    officer(activeTerm(state, candidate.id, clubId)) && !!activeTerm(state, candidate.id, clubId)?.invite)
}

export function canStart(state: State, actor: string, target: string, scope: Scope): boolean {
  if (actor === target || !person(state, actor) || !person(state, target)) return false
  if (scope.kind === 'official') return moderator(state, actor) && isStudent(state, target)
  if (!isStudent(state, actor) || !isStudent(state, target)) return false
  if (scope.kind === 'membership') return membershipContacts(state, scope.club, actor).some(p => p.id === target)
  if (scope.kind === 'club') {
    const left = activeTerm(state, actor, scope.club), right = activeTerm(state, target, scope.club)
    return Boolean(left && right && (officer(left) || officer(right)))
  }
  if (scope.kind === 'marketplace') return listing(state, scope.listing)?.seller === target
  return false
}

export function canOpen(state: State, actor: string, thread: Thread): boolean {
  if (!person(state, actor)) return false
  if (thread.scope.kind === 'group') return isStudent(state, actor) && !!activeTerm(state, actor, thread.scope.club)
  return thread.participants.includes(actor)
}

export function canSend(state: State, actor: string, thread: Thread) {
  if (!canOpen(state, actor, thread)) return false
  const { scope, participants } = thread
  if (scope.kind === 'group') return true
  const target = participants.find(id => actor !== id)
  if (!target) return false
  if (scope.kind === 'official') return moderator(state, actor)
    ? isStudent(state, target) : isStudent(state, actor) && moderator(state, target)
  return canStart(state, actor, target, scope) || canStart(state, target, actor, scope)
}

export function canHide(state: State, actor: string, thread: Thread) {
  if (thread.scope.kind !== 'group') return false
  const term = activeTerm(state, actor, thread.scope.club)
  return isStudent(state, actor) && (term?.role === 'Leader' || (term?.role === 'Officer' && !!term.moderate))
}

export function readThread(state: State, actor: string, thread: Thread): Message[] {
  if (!canOpen(state, actor, thread)) return []
  if (thread.scope.kind !== 'group') return thread.messages
  const term = activeTerm(state, actor, thread.scope.club)
  return term ? thread.messages.filter(message => message.at >= term.began && message.at <= state.now) : []
}

export function moderationThread(state: State, actor: string, clubId: string) {
  if (!moderator(state, actor) || !state.access.some(entry => entry.actor === actor && entry.club === clubId)) return undefined
  return state.threads.find(thread => thread.scope.kind === 'group' && thread.scope.club === clubId)
}

export const placeholder = (message: Message) => message.removal?.kind === 'deleted' ? 'This message was deleted.' :
  message.removal?.kind === 'moderated' ? 'Message removed by a moderator.' : ''
export const summary = (message: Message) => placeholder(message) || message.body || (message.image ? 'Image attachment' : '')
export const quoted = (messages: Message[], id?: string) => id ? messages.find(item => item.id === id && !item.removal) : undefined

export function unreadCount(state: State, actor: string, thread: Thread) {
  const seen = state.lastSeen[actor + '/' + thread.id] ?? 0
  return readThread(state, actor, thread).filter(message => message.at > seen && message.author !== actor && !message.removal).length
}

export function reportTarget(state: State, actor: string, report: Report) {
  if (!moderator(state, actor)) return undefined
  return state.threads.find(thread => thread.id === report.thread && thread.scope.kind !== 'group')
    ?.messages.find(message => message.id === report.message)
}

export type Command =
  | { type: 'start'; target: string; scope: Scope }
  | { type: 'send'; thread: string; id: string; body: string; image?: ImageKey; replyTo?: string }
  | { type: 'edit'; thread: string; id: string; body: string }
  | { type: 'delete'; thread: string; id: string }
  | { type: 'hide'; thread: string; id: string; reason: string }
  | { type: 'report'; thread: string; id: string; reason: string; explanation: string }
  | { type: 'moderation-access'; club: string; reason: string }
  | { type: 'seen'; thread: string }

const sameScope = (left: Scope, right: Scope) => JSON.stringify(left) === JSON.stringify(right)
const requiredReason = (input: string) => {
  const value = input.trim()
  if (!value || value.length > 2000) throw Error('Enter a reason of up to 2,000 characters.')
  return value
}

export function apply(state: State, actor: string, command: Command): { state: State; threadId?: string } {
  if (!person(state, actor)) throw Error('This preview account is unavailable.')
  const at = state.now + 1
  const update = (patch: Partial<State>, threadId?: string) => ({ state: { ...state, now: at, ...patch }, threadId })
  if (command.type === 'moderation-access') {
    if (!moderator(state, actor) || !club(state, command.club)) throw Error('Administrator moderation access is required.')
    return update({ access: [...state.access, { actor, club: command.club, reason: requiredReason(command.reason), at }] })
  }
  if (command.type === 'start') {
    if (!canStart(state, actor, command.target, command.scope)) throw Error('This account cannot start that conversation.')
    const participants = [actor, command.target].sort()
    const existing = state.threads.find(thread => sameScope(thread.scope, command.scope) &&
      thread.participants.length === 2 && participants.every(id => thread.participants.includes(id)))
    if (existing) return { state, threadId: existing.id }
    const thread: Thread = { id: 'chat-' + at, participants, scope: command.scope, messages: [] }
    return update({ threads: [...state.threads, thread] }, thread.id)
  }
  const thread = state.threads.find(item => item.id === command.thread)
  if (!thread || !canOpen(state, actor, thread)) throw Error('You no longer have access to this conversation.')
  if (command.type === 'seen') return update({ lastSeen: { ...state.lastSeen, [actor + '/' + thread.id]: state.now } })
  const visible = readThread(state, actor, thread)
  const replace = (messages: Message[]) => update({ threads: state.threads.map(item => item.id === thread.id ? { ...thread, messages } : item) })
  if (command.type === 'send') {
    if (!canSend(state, actor, thread)) throw Error('This conversation is read-only.')
    const body = command.body.trim()
    if ((!body && !command.image) || body.length > 2000) throw Error('Enter text or choose an image.')
    if (command.replyTo && !quoted(visible, command.replyTo)) throw Error('The quoted message is no longer available.')
    if (command.image && !['headphones', 'book', 'lamp', 'study-notes'].includes(command.image)) throw Error('Choose a sample image.')
    const existing = thread.messages.find(message => message.id === command.id)
    if (existing) {
      if (existing.author === actor && !existing.removal && existing.body === body && existing.image === command.image && existing.replyTo === command.replyTo) return { state }
      throw Error('This message reference is already in use.')
    }
    const role = thread.scope.kind === 'group' ? activeTerm(state, actor, thread.scope.club)?.role : undefined
    return replace([...thread.messages, { id: command.id, author: actor, at, body, image: command.image, replyTo: command.replyTo, role }])
  }
  const message = visible.find(item => item.id === command.id)
  if (!message || message.removal) throw Error('This message is unavailable.')
  if (command.type === 'report') {
    if (!isStudent(state, actor) || thread.scope.kind === 'group' || message.author === actor) throw Error('This message cannot be reported here.')
    if (state.reports.some(report => report.actor === actor && report.message === message.id && report.thread === thread.id)) throw Error('You already reported this message.')
    if (command.explanation.length > 2000) throw Error('Use at most 2,000 characters for the explanation.')
    return update({ reports: [...state.reports, { id: 'report-' + at, actor, thread: thread.id, message: message.id, reason: requiredReason(command.reason), explanation: command.explanation.trim(), at }] })
  }
  if (command.type === 'hide') {
    if (!canHide(state, actor, thread)) throw Error('This account cannot moderate the group.')
    const removal = { kind: 'moderated' as const, actor, reason: requiredReason(command.reason), at }
    return replace(thread.messages.map(item => item.id === message.id ? { ...item, body: '', image: undefined, removal } : item))
  }
  if (message.author !== actor) throw Error('Only the author can change this message.')
  if (!canSend(state, actor, thread)) throw Error('This conversation is read-only.')
  if (command.type === 'delete') return replace(thread.messages.map(item => item.id === message.id ? { ...item, body: '', image: undefined, removal: { kind: 'deleted' } } : item))
  const body = command.body.trim()
  if ((!body && !message.image) || body.length > 2000) throw Error('Enter a message of up to 2,000 characters.')
  return replace(thread.messages.map(item => item.id === message.id ? { ...item, body, edited: true } : item))
}
