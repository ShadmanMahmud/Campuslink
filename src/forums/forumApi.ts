import { array, boolean, id, integer, nullable, object, optional, text, timestamp, version } from '../clubs/events/contracts'
import { eventRpc } from '../clubs/events/eventRpc'
import type { Draft } from './forumModel'

export const questionId = id('academic-question')
export const replyId = id('academic-reply')
const moduleRecord = { moduleCode: text, moduleName: text }
const question = object({
  ...moduleRecord, id: questionId, title: text, body: text, author: text, date: timestamp, editedAt: nullable(timestamp),
  archivedAt: nullable(timestamp), replyCount: integer, canEdit: boolean, version,
  lockedAt: optional(nullable(timestamp)), removedAt: optional(nullable(timestamp)), own: optional(boolean), canReply: optional(boolean),
  ownReply: optional(replyId), ownReplyExcerpt: optional(text), ownReplyDate: optional(timestamp),
})
const reply = object({
  id: replyId, parentId: nullable(replyId), ordinal: version, author: text, date: timestamp, editedAt: nullable(timestamp),
  body: text, canEdit: boolean, version, own: optional(boolean),
  hiddenAt: optional(nullable(timestamp)), removedAt: optional(nullable(timestamp)),
})
const questionDetail = nullable(object({
  question, replies: array(reply), focused: nullable(reply),
  archive: nullable(object({ moderator: text, reason: text, date: timestamp })),
}))
export type ForumQuestion = ReturnType<typeof question>
export type ForumReply = ReturnType<typeof reply>
export type ForumTab = 'all' | 'questions' | 'replies'
export type ForumFilters = { tab: ForumTab; search: string; module: string; course: string; status: 'all' | 'active' | 'archived'; sort: 'recent' | 'replies' }
export const forumPageSize = 20
export const replyPageSize = 40
export const listForumQuestions = (admin: boolean, filters: ForumFilters, page: number, signal: AbortSignal) =>
  eventRpc('list_academic_questions', {
    p_admin: admin, p_tab: filters.tab, p_search: filters.search, p_module: filters.module,
    p_course: filters.course, p_status: filters.status, p_sort: filters.sort,
    p_offset: page * forumPageSize, p_limit: forumPageSize + 1,
  }, array(question), signal)
export const listForumModules = (admin: boolean, signal: AbortSignal) =>
  eventRpc('list_academic_modules', { p_admin: admin }, array(object(moduleRecord)), signal)
export const readForumQuestion = (key: string, admin: boolean, after: number, focused: string | null, signal: AbortSignal) =>
  eventRpc('read_academic_question', { p_id: questionId(key), p_admin: admin, p_after: after,
    p_limit: replyPageSize + 1, p_focus: focused === null ? null : replyId(focused) }, questionDetail, signal)

export function saveForumQuestion(key: string, draft: Draft, expected?: number) {
  return eventRpc('write_academic_forum', {
    p_action: expected === undefined ? 'create' : 'edit', p_question: questionId(key), p_expected_version: expected ?? null,
    p_title: draft.title, p_module: draft.moduleCode, p_course: draft.moduleName, p_body: draft.body,
  }, questionId)
}
export function saveForumReply(question: string, key: string, body: string, parent: string | null, expected?: number) {
  return eventRpc('write_academic_forum', {
    p_action: expected === undefined ? 'reply' : 'edit_reply', p_question: questionId(question), p_reply: replyId(key),
    p_parent: parent === null ? null : replyId(parent), p_body: body, p_expected_version: expected ?? null,
  }, replyId)
}
export const archiveForumQuestion = (key: string, expected: number, reason: string) =>
  eventRpc('write_academic_forum', { p_action: 'archive', p_question: questionId(key), p_expected_version: expected, p_body: reason }, questionId)

export const removeForumContent = (question: string, expected: number, reply?:string) =>
  eventRpc('write_academic_forum', {p_action:reply?'remove_reply':'remove_thread',
    p_question:questionId(question),p_reply:reply?replyId(reply):null,p_expected_version:expected}, text)

export const forumSafety = (signal:AbortSignal) => eventRpc('forum_safety_status',{},
  object({restricted:boolean,expires_at:nullable(timestamp)}),signal)

export function forumError(cause: unknown) {
  const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : ''
  if (code === 'PGRST202' || code === '42883') return 'Academic Forums are awaiting deployment.'
  if (code === '42501' || code === 'PGRST301' || code === 'PGRST303') return 'Your account does not have access to this action.'
  if (code === '22023') return 'Check the supplied information and try again.'
  if (code === 'PT409') return 'This discussion changed. Reload it and check before trying again.'
  return 'CampusLink could not confirm this request. Check your connection and try again.'
}
