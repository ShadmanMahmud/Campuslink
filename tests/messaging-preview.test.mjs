import assert from 'node:assert/strict'
import test from 'node:test'
import { admin, messagingFixture, student } from '../dev/component-preview/messaging/fixtures.ts'
import {
  apply, canHide, canOpen, canSend, canStart, membershipContacts, moderationThread, quoted, readThread, reportTarget, summary, unreadCount,
} from '../dev/component-preview/messaging/model.ts'

const find = (state, id) => state.threads.find(thread => thread.id === id)
const clubScope = club => ({ kind: 'club', club })
const send = (state, actor, command) => apply(state, actor, { type: 'send', id: 'new-message', body: 'Synthetic reply', ...command }).state

test('member, leader and officer recipients are scoped to active club roles', () => {
  const state = messagingFixture(null)
  assert(canStart(state, student, 'maya', clubScope('debate')))
  assert(canStart(state, student, 'imran', clubScope('debate')))
  assert(!canStart(state, student, 'jamie', clubScope('debate')))
  assert(canStart(state, student, 'jamie', clubScope('coding')))
  assert(canStart(state, student, 'dev', clubScope('coding')))
  assert(canStart(state, student, 'sofia', clubScope('volunteer')))
  assert(!canStart(state, student, 'dev', clubScope('volunteer')))
  assert(!canStart(state, student, student, clubScope('coding')))
  assert.throws(() => apply(state, student, { type: 'start', target: 'jamie', scope: clubScope('debate') }), /cannot start/)
  assert.equal(apply(state, student, { type: 'start', target: 'maya', scope: clubScope('debate') }).threadId, 'debate-personal')
})

test('prospective members reach only invitation-authorized club representatives', () => {
  const state = messagingFixture(null)
  const group = find(state, 'design-group')
  assert.deepEqual(membershipContacts(state, 'design', student).map(item => item.id), ['sofia'])
  assert.deepEqual(membershipContacts(state, 'film', student), [])
  assert(!canOpen(state, student, group))
  assert.throws(() => send(state, student, { thread: group.id }), /access/)
  const scope = { kind: 'membership', club: 'design' }
  assert.throws(() => apply(state, student, { type: 'start', target: 'maya', scope }), /cannot start/)
  assert(apply(state, student, { type: 'start', target: 'sofia', scope }).threadId)
})

test('joining, leaving, expiry and rejoining are evaluated on every group read and write', () => {
  for (const scenario of ['expired', 'removed']) {
    const state = messagingFixture(scenario)
    assert.deepEqual(readThread(state, student, find(state, 'debate-group')), [])
    assert.throws(() => send(state, student, { thread: 'debate-group' }), /access/)
    assert(canOpen(state, student, find(state, 'debate-personal')))
    assert(!canSend(state, student, find(state, 'debate-personal')))
  }
  for (const scenario of ['joined', 'rejoined', 'renewed']) {
    const state = messagingFixture(scenario)
    assert.deepEqual(readThread(state, student, find(state, 'debate-group')).map(item => item.id), ['debate-3', 'debate-4'])
    assert.throws(() => send(state, student, { thread: 'debate-group', replyTo: 'old-debate' }), /no longer available/)
    const posted = send(state, student, { thread: 'debate-group' })
    assert.equal(readThread(posted, student, find(posted, 'debate-group')).at(-1).author, student)
  }
  const revoked = messagingFixture('revoked')
  assert(canOpen(revoked, student, find(revoked, 'volunteer-personal')))
  assert.throws(() => send(revoked, student, { thread: 'volunteer-personal' }), /read-only/)
  assert.throws(() => apply(revoked, student, { type: 'edit', thread: 'volunteer-personal', id: 'volunteer-personal-1', body: 'changed' }), /read-only/)
  assert(!canHide(revoked, student, find(revoked, 'volunteer-group')))
})

test('authorized official and Marketplace conversations preserve identity and listing boundaries', () => {
  const state = messagingFixture(null)
  const official = { kind: 'official' }
  assert(!canStart(state, student, admin, official))
  assert(canStart(state, admin, student, official))
  assert(canStart(state, admin, 'dev', official))
  assert(canSend(state, student, find(state, 'university')))
  assert.equal(send(state, student, { thread: 'university' }).threads[0].messages.at(-1).author, student)
  assert(!canOpen(state, admin, find(state, 'listing-headphones')))
  for (const listing of state.listings) {
    const scope = { kind: 'marketplace', listing: listing.id }
    assert(!canStart(state, student, 'maya', scope))
    const next = apply(state, student, { type: 'start', target: listing.seller, scope })
    assert.deepEqual(find(next.state, next.threadId).scope, scope)
  }
})

test('messages preserve reply links, allow owner changes and redact removed content everywhere', () => {
  const id = 'listing-headphones'
  const state = send(messagingFixture(null), student, { thread: id, replyTo: 'sale-2', image: 'study-notes' })
  const thread = find(state, id)
  assert.equal(thread.messages.at(-1).image, 'study-notes')
  assert.equal(quoted(thread.messages, thread.messages.at(-1).replyTo).id, 'sale-2')
  assert.throws(() => apply(state, student, { type: 'edit', thread: id, id: 'sale-2', body: 'wrong owner' }), /author/)
  assert.throws(() => apply(state, student, { type: 'delete', thread: id, id: 'sale-2' }), /author/)
  assert.throws(() => send(state, student, { thread: id, replyTo: 'uni-1' }), /no longer available/)
  const edited = apply(state, student, { type: 'edit', thread: id, id: 'new-message', body: 'Revised note' }).state
  assert(find(edited, id).messages.at(-1).edited)
  const deleted = apply(edited, 'jamie', { type: 'delete', thread: id, id: 'sale-2' }).state
  const visible = readThread(deleted, student, find(deleted, id))
  const target = visible.find(message => message.id === 'sale-2')
  assert.equal(target.body, '')
  assert.equal(target.image, undefined)
  assert.equal(summary(target), 'This message was deleted.')
  assert.equal(visible.at(-1).replyTo, 'sale-2')
  assert.equal(quoted(visible, 'sale-2'), undefined)
  const twice = send(state, student, { thread: id, image: 'study-notes', replyTo: 'sale-2' })
  assert.equal(find(twice, id).messages.filter(message => message.id === 'new-message').length, 1)
})

test('group moderation and private reports require separate authority and preserve scoped records', () => {
  const state = messagingFixture(null)
  const hide = { type: 'hide', thread: 'volunteer-group', id: 'volunteer-2', reason: 'Off-topic content' }
  assert.throws(() => apply(state, 'sofia', hide), /cannot moderate/)
  assert.throws(() => apply(state, admin, hide), /access/)
  assert.throws(() => apply(messagingFixture('revoked'), student, hide), /cannot moderate/)
  const moderated = apply(state, student, hide).state
  const removed = find(moderated, hide.thread).messages.find(item => item.id === hide.id)
  assert.deepEqual(removed.removal, { kind: 'moderated', actor: student, reason: 'Off-topic content', at: moderated.now })
  assert.equal(summary(removed), 'Message removed by a moderator.')
  assert.equal(removed.body, '')
  assert.equal(moderationThread(state, admin, 'volunteer'), undefined)
  assert.throws(() => apply(state, student, { type: 'moderation-access', club: 'volunteer', reason: 'guess' }), /Administrator/)
  assert.throws(() => apply(state, admin, { type: 'moderation-access', club: 'volunteer', reason: ' ' }), /reason/)
  const audited = apply(moderated, admin, { type: 'moderation-access', club: 'volunteer', reason: 'Review alleged abuse' }).state
  assert.equal(moderationThread(audited, admin, 'volunteer').id, 'volunteer-group')
  assert.equal(moderationThread(audited, admin, 'debate'), undefined)
  assert.equal(audited.access[0].actor, admin)
  const report = { type: 'report', thread: 'listing-headphones', id: 'sale-2', reason: 'Harassment', explanation: 'Reported exchange' }
  const reported = apply(audited, student, report).state
  assert.equal(reportTarget(reported, admin, reported.reports.at(-1)).id, 'sale-2')
  assert.equal(reportTarget(reported, 'maya', reported.reports.at(-1)), undefined)
  assert(!canOpen(reported, admin, find(reported, 'listing-headphones')))
  assert.throws(() => apply(reported, student, report), /already reported/)
  assert.throws(() => apply(reported, student, { ...report, thread: 'debate-group', id: 'debate-1' }), /cannot be reported/)
})

test('inbox unread counts are recipient-local', () => {
  const state = messagingFixture(null)
  const thread = find(state, 'university')
  assert(unreadCount(state, student, thread) > 0)
  const before = unreadCount(state, admin, thread)
  const next = apply(state, student, { type: 'seen', thread: 'university' }).state
  assert.equal(unreadCount(next, student, thread), 0)
  assert.equal(unreadCount(next, admin, thread), before)
})
