export const forumReasons = [
  'Harassment or bullying', 'Suspected academic misconduct', 'Inappropriate content',
  'Unauthorized disclosure of personal information', 'Spam', 'Deliberately misleading content', 'Other',
] as const

export const marketplaceReasons = [
  'Suspected counterfeit products', 'Scam or fraud', 'Misleading information', 'Prohibited items',
  'Harassment', 'Spam', 'Unsafe Meetup Arrangement', 'Suspicious Payment Request', 'Other',
] as const

export type ReportKind = 'listing' | 'conversation' | 'message' | 'question' | 'reply'
type SupportingMessage = { id: string; version: number; body?: string | null; author: string }
export type ReportTarget = {
  kind: ReportKind
  scope: string
  item?: string
  revision?: string
  excerpt?: string | null
  messages?: SupportingMessage[]
}

export function reportError(error:unknown) {
  const code = error && typeof error==='object' && 'code' in error ? error.code : ''
  const detail = error && typeof error==='object' && 'message' in error ? error.message : ''
  if (code==='PT409') return detail==='You already reported this content.' ? detail : 'This record changed. Refresh it before trying again.'
  if (code==='PT429') return 'You’ve reached the report limit. Try again later.'
  if (code==='42501') return 'This action is unavailable for your account or this record.'
  if (code==='22023') return 'Check the supplied information and try again.'
  return 'CampusLink could not confirm the request. Try again.'
}
