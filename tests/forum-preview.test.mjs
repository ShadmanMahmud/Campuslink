import assert from 'node:assert/strict'
import test from 'node:test'
import { forumAdmin, forumQuestions, forumStudent } from '../dev/component-preview/forumFixture.ts'
import { questionMatches, threadOrder, updateForum } from '../dev/component-preview/forumModel.ts'

const date = '2026-12-10T08:00:00Z'
const base = 'research-sample'
const own = 'literature-notes'
const archived = 'archived-notes'
const draft = { title: ' Comparing interview methods ', body: ' How do I choose a method? ', moduleCode: ' res204 ', moduleName: ' Qualitative Research Methods ' }

test('accepts free-entry module values, normalizes codes, and searches all required fields', () => {
  const first = updateForum(forumQuestions, forumStudent, { type: 'create', id: 'existing', draft }, date)
  const next = updateForum(first, forumStudent, { type: 'create', id: 'new', draft: { ...draft, moduleCode: ' new902 ', moduleName: 'Learning Sciences' } }, date)
  assert.equal(first[0].moduleCode, 'RES204')
  assert.equal(next[0].moduleCode, 'NEW902')
  assert.equal(first[0].moduleName, 'Qualitative Research Methods')
  for (const term of ['cOmPaRiNg', 'CHOOSE A METHOD', 'new902', 'LEARNING sciences']) assert(questionMatches(next[0], term, '', ''))
  assert(questionMatches(first[0], '', ' res204 ', 'qualitative research methods'))
  assert(!questionMatches(first[0], '', 'STA102', ''))
  assert.throws(() => updateForum(next, forumStudent, { type: 'create', id: 'invalid', draft: { ...draft, moduleName: ' ' } }, date), /Enter a course/)
})

test('supports long threads, retains parent links and rejects cross-question parenting', () => {
  let data = forumQuestions
  for (let index = 0; index < 50; index++) {
    data = updateForum(data, forumStudent, { type: 'post-reply', id: base, parentId: index ? 'nested-' + (index - 1) : null, replyId: 'nested-' + index, body: 'Example reply' }, date)
  }
  const ordered = threadOrder(data.find(question => question.id === base))
  const last = ordered.find(item => item.reply.id === 'nested-49')
  assert.equal(last.depth, 49)
  assert.equal(last.parent.id, 'nested-48')
  assert.equal(last.reply.questionId, base)
  assert.throws(() => updateForum(data, forumStudent, { type: 'post-reply', id: base, parentId: 'critique-focus', replyId: 'forged', body: 'Bad parent' }, date), /Parent reply unavailable/)
})

test('edits only own active content and retains reply parent and original timestamps', () => {
  const editQuestion = { type: 'edit-question', id: own, draft }
  const editReply = { type: 'edit-reply', id: base, replyId: 'sample-perspectives', body: 'Follow-up revised.' }
  const data = updateForum(updateForum(forumQuestions, forumStudent, editQuestion, date), forumStudent, editReply, date)
  assert.equal(data.find(question => question.id === own).editedAt, date)
  const edited = data[0].replies.find(reply => reply.id === 'sample-perspectives')
  assert.equal(edited.parentId, 'sample-scope')
  assert.equal(edited.date, forumQuestions[0].replies[1].date)
  assert.equal(edited.editedAt, date)
  assert.throws(() => updateForum(forumQuestions, forumStudent, { ...editQuestion, id: base }, date), /Only the author/)
  assert.throws(() => updateForum(forumQuestions, forumStudent, { ...editReply, replyId: 'sample-scope' }, date), /Only the author/)
  assert.throws(() => updateForum(forumQuestions, forumAdmin, editQuestion, date), /Only students/)
})

test('archives only with a moderator and reason, preserves content, rejects direct mutations', () => {
  const archive = { type: 'archive', id: base, reason: ' Historical module discussion ' }
  assert.throws(() => updateForum(forumQuestions, forumStudent, archive, date), /administrator/)
  assert.throws(() => updateForum(forumQuestions, forumAdmin, { ...archive, reason: ' ' }, date), /reason/)
  const next = updateForum(forumQuestions, forumAdmin, archive, date)
  assert.deepEqual(next[0].archive, { administrator: forumAdmin, date, reason: 'Historical module discussion' })
  assert.equal(next[0].replies, forumQuestions[0].replies)
  assert(questionMatches(next[0], 'RES204', '', ''))
  const commands = [
    { type: 'edit-question', id: archived, draft },
    { type: 'post-reply', id: archived, parentId: null, replyId: 'new', body: 'Direct reply' },
    { type: 'post-reply', id: archived, parentId: 'guide-reply', replyId: 'new', body: 'Nested reply' },
    { type: 'edit-reply', id: archived, replyId: 'guide-reply', body: 'Edit attempt' },
  ]
  for (const command of commands) assert.throws(() => updateForum(next, forumStudent, command, date), /archived and read-only/)
  assert.throws(() => updateForum(next, forumAdmin, archive, date), /archived and read-only/)
})
