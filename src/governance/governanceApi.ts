import { messagesRpc } from '../messaging/messagingApi'
import type { ReportKind } from '../moderation/reportingModel'

export const governancePageSize = 30
export const moderationCasesPath = '/clubs/admin/reports'
export const appealsPath = moderationCasesPath + '/appeals'
export const restrictedAccountPath = '/account/restricted'

export type Restriction = { active: boolean; expires: string | null; decision: string }
type AdministrativeRestriction = Restriction & { started: string | null; protected: boolean }
export type AppealStatus = 'submitted' | 'under_review' | 'accepted' | 'denied' | 'superseded'
export type CaseStatus = 'pending' | 'under_review' | 'resolved' | 'dismissed'
export type Notice = { decision_id: string; action: string; scope: string; explanation: string; issued_at: string;
  expires_at: string | null; next_step: string; can_appeal: boolean; appeal_id: string | null;
  affected_content: { kind: 'listing' | 'thread' | 'reply'; id: string; label: string } | null }
export type StudentGovernance = { suspended: boolean; suspension: (Restriction & { explanation: string; next_step: string }) | null;
  selling: Restriction | null; forum: Restriction | null; notifications: Notice[] }
export type StudentReport = { id: string; content_type: ReportKind; reason: string; submitted_at: string; status: CaseStatus | 'awaiting_review' }
export type StudentAppeal = { id: string; decision: string; action: string; explanation: string; evidence_note: string;
  status: AppealStatus; submitted_at: string; outcome: string | null }
export type AdministratorAppeal = Omit<StudentAppeal, 'outcome'> & { student: string; student_name: string | null;
  revision: string; eligible: boolean; protected: boolean; decision_actor: string | null;
  student_outcome: string | null; case: string | null; evidence_report: string | null;
  original?: {recorded_at: string; authority: string; student_explanation: string; expires_at: string | null; listing: string | null; question: string | null} }
export type AppealAction = 'review' | 'accept' | 'deny' | 'supersede'
export type StudentRecord = { id: string; name: string | null; student_id: string | null; course: string | null;
  university: string | null; email: string | null; account_state: 'verified' | 'incomplete' | 'unverified' | 'suspended'; can_message: boolean }
export type StudentDecision = { id: string; action: string; module: string; entity_id: string; entity_type: string;
  actor_name: string | null; actor_authority: string; reason: string | null; protected: boolean; recorded_at: string;
  investigation_id: string | null; reverses_id: string | null; reversed_by: string | null }
export type StudentOverview = { account: StudentRecord; restrictions: Record<'account' | 'marketplace' | 'forum', AdministrativeRestriction | null>;
  permissions: { campuslink: boolean; marketplace_selling: boolean; forum_participation: boolean };
  cases: { id: string; title: string; target_kind: ReportKind; status: CaseStatus; updated_at: string; report_count: number;
    finding: 'allegation' | 'confirmed_violation' | 'dismissed' }[]; decisions: StudentDecision[] }

export const appealStatuses: Record<AppealStatus,string> = {
  submitted: 'Submitted', under_review: 'Under review', accepted: 'Accepted', denied: 'Denied', superseded: 'Decision superseded',
}
export const caseStatuses: Record<CaseStatus,string> = {
  pending: 'Pending', under_review: 'Under review', resolved: 'Resolved', dismissed: 'Dismissed',
}
export const contentTypes: Record<ReportKind,string> = {
  listing: 'Marketplace listing', conversation: 'Marketplace conversation', message: 'Marketplace message', question: 'Forum thread', reply: 'Forum reply',
}
const labels: Record<string,string> = {
  student_suspended: 'Account suspended', student_reinstated: 'Account reinstated', warning_issued: 'Official warning',
  warning_withdrawn: 'Warning withdrawn', selling_restricted: 'Marketplace selling restricted', selling_restored: 'Marketplace selling restored',
  participation_restricted: 'Forum participation restricted', participation_restored: 'Forum participation restored',
  listing_archived: 'Marketplace listing archived', listing_blocked: 'Marketplace listing blocked', listing_moderation_cleared: 'Listing moderation cleared',
  archived: 'Forum thread archived', thread_restored: 'Forum thread restored', thread_locked: 'Forum replies locked', thread_unlocked: 'Forum replies unlocked',
  reply_hidden: 'Forum reply hidden', reply_restored: 'Forum reply restored', student_violation_confirmed: 'Violation confirmed',
  student_violation_withdrawn: 'Finding withdrawn', appeal_superseded: 'Appeal closed after decision changed',
}
export function governanceLabel(action: string) {
  return labels[action] ?? (action.charAt(0).toUpperCase() + action.slice(1)).replaceAll('_', ' ')
}
const dateFormat = new Intl.DateTimeFormat('en-MY', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kuala_Lumpur' })
export const governanceDate = (value: string) => dateFormat.format(new Date(value))
export const governanceConflict = (error: unknown) => !!error && typeof error === 'object' && 'code' in error && error.code === 'PT409'
export function governanceError(error: unknown) {
  if (governanceConflict(error)) return 'The decision changed. Refresh the record before trying again.'
  const code = error && typeof error === 'object' && 'code' in error ? error.code : null
  const detail = error && typeof error === 'object' && 'message' in error ? error.message : null
  if (code === '42501') return 'Your account cannot take this action. A different reviewer or the Super Administrator may be required.'
  if (code === 'PT422') {
    if (detail === 'Review the outstanding evidence before recording a finding.') return 'Review newly received evidence and refresh before continuing.'
    if (detail === 'The recorded campus meetup location is no longer approved.' ||
      detail === 'Set a campus meetup location and acknowledge transaction safety before restoring.') {
      return 'Listing restoration requires an approved campus meetup location and current safety acknowledgement.'
    }
    return 'The current record does not meet the requirements for this action.'
  }
  if (code === '22023') return 'Check the information entered and try again.'
  return 'CampusLink could not confirm the request. Refresh before trying again.'
}

export const readStudentGovernance = (page: number, signal: AbortSignal) =>
  messagesRpc<StudentGovernance>('read_my_student_governance', {p_offset: page * governancePageSize}, signal)
export const readStudentReports = (page: number, signal: AbortSignal) =>
  messagesRpc<StudentReport[]>('list_my_governance_reports', {p_offset: page * governancePageSize}, signal)
export const readStudentAppeals = (page: number, signal: AbortSignal) =>
  messagesRpc<StudentAppeal[]>('list_my_student_appeals', {p_offset: page * governancePageSize}, signal)
