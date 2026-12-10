import { useState } from 'react'
import { ArrowLeft, ArrowUpRight, LockKeyhole, MessageCircle, ShieldCheck } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { CompactSearch } from '../../../src/ui/CompactControls'
import { ActionButton, ResultState, StatusBadge } from '../../../src/ui/InteractionControls'
import { useConfirmation } from '../../../src/ui/useConfirmation'
import { MessageRows } from './Conversation'
import { MessageImage } from './MessageImage'
import { adminInbox, inbox } from './fixtures'
import {
  activeTerm, canOpen, canStart, club, listing, membershipContacts, moderationThread, person, reportTarget, summary,
  type State, type Scope,
} from './model'
import { ClubMark, Identity, ListingContext, MessageTime } from './presentation'
import type { Mutate } from './presentationData'

type Start = (target: string, scope: Scope) => void

export function Directory({ state, actor, id, start }: { state: State; actor: string; id?: string; start: Start }) {
  const [query, setQuery] = useState('')
  const record = id && club(state, id)
  const current = record ? activeTerm(state, actor, record.id) : undefined
  if (!record || !current) return <>
    <h2>Clubs</h2>
    <div className="msg-directory">{state.clubs.filter(item => activeTerm(state, actor, item.id)).map(item =>
      <Link key={item.id} className="msg-directory-row" to={inbox + '/clubs/' + item.id}><ClubMark /><span><strong>{item.name}</strong><small>{activeTerm(state, actor, item.id)?.role}</small></span><ArrowUpRight size={16} /></Link>)}</div>
    <h3>Find a membership contact</h3>
    <div className="msg-directory">{state.clubs.filter(item => item.joining === 'invitation' && !activeTerm(state, actor, item.id)).map(item =>
      <Link key={item.id} className="msg-directory-row" to={inbox + '/club/' + item.id}><ClubMark /><span><strong>{item.name}</strong><small>Membership contacts</small></span><ArrowUpRight size={16} /></Link>)}</div>
  </>
  const scope = { kind: 'club' as const, club: record.id }
  const group = state.threads.find(thread => thread.scope.kind === 'group' && thread.scope.club === record.id)
  const recipients = state.people.filter(candidate => canStart(state, actor, candidate.id, scope) &&
    candidate.name.toLowerCase().includes(query.trim().toLowerCase()))
  return <>
    <Link className="msg-inline" to={inbox + '/clubs'}><ArrowLeft size={15} />All clubs</Link>
    <Identity name={record.name} detail={current.role} tone="group" heading />
    {group && canOpen(state, actor, group) && <Link className="msg-directory-row msg-group-link" to={inbox + '/chat/' + group.id}>
      <MessageCircle size={19} /><span><strong>Official club group</strong><small>{record.name}</small></span><ArrowUpRight size={16} /></Link>}
    <div className="msg-section-head"><h3>Eligible contacts</h3><CompactSearch value={query} change={setQuery} label="Search club contacts" /></div>
    {recipients.length ? <div className="msg-directory">{recipients.map(recipient =>
      <div className="msg-directory-row" key={recipient.id}>
        <Identity name={recipient.name} detail={activeTerm(state, recipient.id, record.id)?.role ?? ''} />
        <ActionButton onClick={() => start(recipient.id, scope)} aria-label={'Message ' + recipient.name}>Message</ActionButton>
      </div>)}</div> : <ResultState kind="empty">{query ? 'No contacts match your search.' : 'No eligible contacts are available.'}</ResultState>}
  </>
}

export function MembershipPage({ state, actor, id, start }: { state: State; actor: string; id?: string; start: Start }) {
  const record = id && club(state, id)
  if (!record) return <ResultState kind="error">Club unavailable.</ResultState>
  const contacts = membershipContacts(state, record.id, actor)
  return <>
    <Link className="msg-inline" to={inbox + '/clubs'}><ArrowLeft size={15} />Club contacts</Link>
    <header className="msg-context-banner">
      <ClubMark /><h2>{record.name}</h2><p>{record.joining === 'invitation' ? 'Invitation-based membership' : 'Open membership'}</p>
    </header>
    <section aria-labelledby="membership-contacts"><h3 id="membership-contacts">Membership Contacts</h3>
      {contacts.length ? <div className="msg-directory">{contacts.map(contact => <div className="msg-directory-row" key={contact.id}>
        <Identity name={contact.name} detail={activeTerm(state, contact.id, record.id)?.role ?? ''} />
        <ActionButton onClick={() => start(contact.id, { kind: 'membership', club: record.id })} aria-label={'Message ' + contact.name}>Message</ActionButton>
      </div>)}</div> : <ResultState kind="empty">No authorized membership contact is currently available.</ResultState>}
    </section>
  </>
}

export function MarketplacePage({ state, actor, id, start }: { state: State; actor: string; id?: string; start: Start }) {
  const item = id && listing(state, id)
  if (id && !item) return <ResultState kind="error">Listing unavailable.</ResultState>
  if (item) {
    const scope = { kind: 'marketplace' as const, listing: item.id }
    const existing = state.threads.find(thread => thread.scope.kind === 'marketplace' && thread.scope.listing === item.id && canOpen(state, actor, thread))
    return <>
      <Link className="msg-inline" to={inbox + '/marketplace'}><ArrowLeft size={15} />Marketplace messages</Link>
      <h2>Listing details</h2>
      <ListingContext listing={item} />
      <div className="msg-section-head">
        <Identity name={person(state, item.seller)?.name ?? 'Seller'} detail="Listing seller" />
        {existing ? <Link className="msg-link-primary" to={inbox + '/chat/' + existing.id}>Open conversation</Link> :
          canStart(state, actor, item.seller, scope) && <ActionButton variant="primary" onClick={() => start(item.seller, scope)}>Message seller</ActionButton>}
      </div>
    </>
  }
  return <>
    <h2>Marketplace</h2>
    <div className="msg-directory">{state.listings.map(record => <Link key={record.id} className="msg-listing-link" to={inbox + '/listing/' + record.id}>
      <ListingContext listing={record} compact /><ArrowUpRight size={16} />
    </Link>)}</div>
  </>
}

export function AdminCompose({ state, actor, start }: { state: State; actor: string; start: Start }) {
  const [params] = useSearchParams()
  const [query, setQuery] = useState(() => person(state, params.get('student') ?? '')?.name ?? '')
  const term = query.trim().toLowerCase()
  const recipients = term ? state.people.filter(candidate => canStart(state, actor, candidate.id, { kind: 'official' }) &&
    (candidate.name.toLowerCase().includes(term) || candidate.studentId?.toLowerCase().includes(term))) : []
  return <>
    <h2>New Message</h2>
    <label className="msg-lookup">Student name or Student ID<input type="search" value={query} placeholder="Search student directory"
      onChange={event => setQuery(event.target.value)} /></label>
    {recipients.length ? <div className="msg-directory">{recipients.map(candidate =>
      <div key={candidate.id} className="msg-directory-row"><Identity name={candidate.name} detail={candidate.studentId ?? ''} />
        <ActionButton variant="primary" onClick={() => start(candidate.id, { kind: 'official' })}>Start conversation</ActionButton></div>)}</div> :
      <ResultState kind="empty">{term ? 'No students match this search.' : 'Enter a student name or Student ID.'}</ResultState>}
  </>
}

export function AdminGroups({ state, actor, id, mutate, base = adminInbox }: { state: State; actor: string; id?: string; mutate: Mutate; base?: string }) {
  const { confirm, dialog } = useConfirmation()
  const group = id && club(state, id)
  const thread = group && moderationThread(state, actor, group.id)
  const history = state.access.filter(access => access.actor === actor && access.club === id)
  function open(clubId: string) {
    void confirm({ title: 'Access official club group?', description: 'Your identity, the club, the reason and the access time will be recorded.',
      confirmLabel: 'Record access', requiredReason: 'Access reason' }, async reason => {
      mutate({ type: 'moderation-access', club: clubId, reason: reason ?? '' })
    })
  }

  if (!group) return <>
    <h2>Group moderation</h2>
    <div className="msg-directory">{state.clubs.filter(record => record.approved).map(record =>
      <Link key={record.id} className="msg-directory-row" to={base + '/moderation/' + record.id}>
        <ClubMark /><span><strong>{record.name}</strong><small>Official club group</small></span><ArrowUpRight size={16} />
      </Link>)}</div>
  </>
  const hidden = thread ? thread.messages.filter(message => message.removal?.kind === 'moderated') : []
  return <>
    <Link to={base + '/moderation'} className="msg-inline"><ArrowLeft size={15} />All club groups</Link>
    <Identity name={group.name} detail="Administrator moderation access" tone="group" heading />
    {!thread ? <div className="msg-policy"><LockKeyhole size={20} /><div><strong>Access requires a moderation reason</strong><p>Group history opens after you record the reason for this review.</p></div>
      <ActionButton variant="primary" onClick={() => open(group.id)}>Request access</ActionButton></div> : <>
      <div className="msg-policy"><ShieldCheck size={20} /><div><strong>Moderation access recorded</strong><p>Read-only group history</p></div></div>
      <h3>Access history</h3>
      <ul className="msg-audit">{history.map(record => <li key={record.at}><strong>{person(state, record.actor)?.name} · {group.name}</strong>
        <p>{record.reason}</p><small><MessageTime date={record.at} day /> · <MessageTime date={record.at} /> MYT</small></li>)}</ul>
      {hidden.length > 0 && <><h3>Group moderation history</h3><ul className="msg-audit">{hidden.map(message => {
        const record = message.removal
        return record?.kind === 'moderated' && <li key={message.id}><strong>{person(state, record.actor)?.name}</strong><p>{record.reason}</p>
          <small><MessageTime date={record.at} day /> · <MessageTime date={record.at} /> MYT</small></li>
      })}</ul></>}
      <MessageRows state={state} actor={actor} messages={thread.messages} group />
    </>}
    {dialog}
  </>
}

export function AdminReports({ state, actor }: { state: State; actor: string }) {
  const [selected, setSelected] = useState<string>()
  const report = state.reports.find(item => item.id === selected)
  const target = report ? reportTarget(state, actor, report) : undefined
  return <>
    <h2>Private message reports</h2>
    <p className="msg-meta">Review the reported message and the information supplied by the reporter.</p>
    {!state.reports.length ? <ResultState kind="empty">No reports to review.</ResultState> : <div className="msg-directory">
      {state.reports.map(item => <button className="msg-directory-row" type="button" key={item.id} onClick={() => setSelected(item.id)} aria-pressed={selected === item.id}>
        <span><strong>{item.reason}</strong><small>{person(state, item.actor)?.name} · <MessageTime date={item.at} day /></small></span><StatusBadge state="submitted">Submitted</StatusBadge>
      </button>)}
    </div>}
    {report && <section className="msg-report-detail" aria-label="Report details">
      <h3>Report details</h3>
      <dl><div><dt>Reported by</dt><dd>{person(state, report.actor)?.name}</dd></div>
        <div><dt>Reason</dt><dd>{report.reason}</dd></div>
        {report.explanation && <div><dt>Supporting explanation</dt><dd>{report.explanation}</dd></div>}
        <div><dt>Reported message</dt><dd>{target ? summary(target) : 'Message unavailable.'}
          {target?.image && !target.removal && <MessageImage image={target.image} />}</dd></div>
        {target && <div><dt>Author</dt><dd>{person(state, target.author)?.name} · <MessageTime date={target.at} day /> · <MessageTime date={target.at} /></dd></div>}
      </dl>
    </section>}
  </>
}
