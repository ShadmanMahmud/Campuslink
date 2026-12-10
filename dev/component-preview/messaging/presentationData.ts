import { club, listing, person, type Command, type ImageKey, type State, type Thread } from './model'

export type Mutate = (command: Command) => string | undefined

export function threadIdentity(state: State, actor: string, thread: Thread) {
  const { scope } = thread
  const peer = person(state, thread.participants.find(id => id !== actor) ?? '')?.name ?? 'Conversation'
  if (scope.kind === 'official') return {
    name: person(state, actor)?.role === 'administrator' ? peer : 'University Administration',
    detail: 'Official university communication', tone: 'official' as const,
  }
  if (scope.kind === 'group') return { name: club(state, scope.club)?.name ?? 'Club', detail: 'Official club group', tone: 'group' as const }
  if (scope.kind === 'marketplace') return { name: peer, detail: listing(state, scope.listing)?.title ?? 'Marketplace listing', tone: 'marketplace' as const }
  return { name: peer, detail: (club(state, scope.club)?.name ?? 'Club') + (scope.kind === 'membership' ? ' · Membership' : ''), tone: 'club' as const }
}

const labels: Record<ImageKey, string> = {
  'study-notes': 'Debate practice notes',
  headphones: 'Wireless headphones',
  book: 'Design fundamentals book',
  lamp: 'Adjustable study lamp',
}
export const sampleImages: ImageKey[] = ['study-notes', 'headphones', 'book']

export function imageLabel(key: ImageKey) { return labels[key] }

export const campusDay = (at: number) => Math.floor((at + 8 * 60 * 60 * 1000) / 86_400_000)
