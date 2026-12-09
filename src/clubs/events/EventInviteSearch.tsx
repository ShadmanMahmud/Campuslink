import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { nextOptionIndex } from '../../ui/optionNavigation'
import { invitationExpiryOptions, searchEventCandidates, type InvitationExpiry } from './eventParticipationApi'
import { malaysiaTimestamp } from './arrangementPresentation'
import type { EventId, StudentId } from './eventTypes'
import useEventRead from './useEventRead'
import { authorizationLost, eventErrorCode } from './eventErrors'

export type EventCandidateSelection = { student: StudentId; name: string; query: string; mode: 'name' | 'student_id' }
export default function EventInviteSearch({ userId, event, busy, send, unavailable }: { userId: string; event: EventId; busy: boolean; send: (selection: EventCandidateSelection, expiry: InvitationExpiry, custom: string | null) => void; unavailable: (denied: boolean) => void }) {
  const [query, setQuery] = useState(''), [mode, setMode] = useState<'name' | 'student_id'>('name')
  const [exact, setExact] = useState(''), [open, setOpen] = useState(false), [active, setActive] = useState(-1)
  const [expiry, setExpiry] = useState<InvitationExpiry>('12h')
  const [custom, setCustom] = useState('')
  const customTimestamp = expiry === 'custom' ? malaysiaTimestamp(custom) : null
  const [selected, setSelected] = useState<EventCandidateSelection | null>(null)
  const area = useRef<HTMLDivElement>(null), listId = useId()
  const term = mode === 'name' ? query.trim() : exact
  const load = useCallback(async (signal: AbortSignal) => {
    try { return term && (mode === 'student_id' || term.length >= 3) ? await searchEventCandidates(event, term, mode, 20, signal) : [] }
    catch (failure) {
      if (!signal.aborted && (authorizationLost(failure) || ['PT409', 'PT422'].includes(eventErrorCode(failure)))) unavailable(authorizationLost(failure))
      throw failure
    }
  }, [event, mode, term, unavailable])
  const read = useEventRead(userId, load, 0, mode === 'name' ? 275 : 0)
  const candidates = read?.data ?? []
  useEffect(() => {
    const outside = (e: PointerEvent) => { if (!area.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [])
  function reset() { setSelected(null); setActive(-1); setExact(''); setOpen(true) }
  function choose(index: number) {
    const row = candidates[index]
    if (!row || !row.can_invite || row.has_confirmed_registration || row.has_pending_invitation || row.ambiguous_name) return
    setSelected({ student: row.student_uuid, name: row.display_name || 'Name unavailable', query: term, mode }); setOpen(false); setActive(-1)
  }
  return <section className="clubs-card" aria-label="Invite an Event participant"><h3>Send Event Invitation</h3><p>Invitations are account-bound and reserve a place until expiry. They cannot extend past the approved Event end.</p>
    <div ref={area} className="event-invite-search"><label>Student search mode<select disabled={busy} value={mode} onChange={e => { setMode(e.target.value as typeof mode); setQuery(''); reset() }}><option value="name">Student Name</option><option value="student_id">Student ID (exact)</option></select></label>
      <label>Find an eligible student<input disabled={busy} maxLength={120} role="combobox" aria-autocomplete="list" aria-expanded={open && !!term} aria-controls={listId} aria-activedescendant={open && candidates[active] ? `${listId}-${active}` : undefined} value={query} onFocus={() => setOpen(true)} onChange={e => { setQuery(e.target.value); reset() }} onKeyDown={e => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') { setOpen(false); setActive(-1) }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); if (candidates.length) setActive(value => nextOptionIndex(value, candidates.length, e.key === 'ArrowDown' ? 1 : -1)) }
        if (e.key === 'Enter') { e.preventDefault(); if (open && active >= 0) choose(active); else if (mode === 'student_id') { setExact(query.trim()); setSelected(null); setOpen(true) } }
      }} /></label>
      {mode === 'student_id' && <button disabled={busy || !query.trim()} onClick={() => { setExact(query.trim()); setSelected(null); setOpen(true); setActive(-1) }}>Find Exact Student ID</button>}
      {mode === 'name' && query.trim().length < 3 && <p>Type at least 3 name characters.</p>}
      {open && term && <>
        {!read && <p role="status">Searching eligible students…</p>}{read?.error && <p role="alert">{read.error}</p>}
        {read?.data?.length === 0 && <p>No unique eligible student found. Check the exact Student ID if using that mode.</p>}
        <ul id={listId} role="listbox" aria-label="Eligible Event invitation candidates">{candidates.map((row, index) => <li key={row.student_uuid} id={`${listId}-${index}`} role="option" aria-selected={index === active} aria-disabled={!row.can_invite || row.ambiguous_name} onMouseDown={e => e.preventDefault()} onClick={() => !busy && choose(index)}><button type="button" tabIndex={-1} disabled={busy || !row.can_invite || row.ambiguous_name || row.has_confirmed_registration || row.has_pending_invitation} onClick={() => choose(index)}>{row.display_name || 'Name unavailable'}</button>{row.has_confirmed_registration ? ' — Already confirmed' : row.has_pending_invitation ? ' — Invitation already pending' : row.ambiguous_name ? ' — Duplicate name: use exact Student ID to confirm identity' : !row.can_invite ? ' — Not available for invitation' : ''}</li>)}</ul>
      </>}
    </div>
    {selected && <p>Selected student: <strong>{selected.name}</strong></p>}
    {selected && <div className="clubs-actions">
      <label>Invitation expiry<select value={expiry} disabled={busy} onChange={e => setExpiry(e.target.value as InvitationExpiry)}>
        {Object.entries(invitationExpiryOptions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      {expiry === 'custom' && <label>Expires at (Malaysia time)<input type="datetime-local" value={custom} disabled={busy} onChange={e => setCustom(e.target.value)} /></label>}
    </div>}
    <button className="auth-button" disabled={busy || !selected || !!read?.error || !read?.data || (expiry === 'custom' && !customTimestamp)} onClick={() => selected && send(selected, expiry, customTimestamp)}>Send Event Invitation</button>
  </section>
}
