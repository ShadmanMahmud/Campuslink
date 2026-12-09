import { useCallback, useRef, useState } from 'react'
import useAsyncLoad from '../lib/useAsyncLoad'
import { ClubLoadError } from './ClubComponents'
import { searchClubMembers, type ClubMember } from './membershipApi'

function memberLabel(member: ClubMember) {
  return member.full_name?.trim() || 'Name unavailable'
}

export default function ClubMemberSearch({ clubId, revision, busy, canManage, select }: {
  clubId: string
  revision: number
  busy: boolean
  canManage: boolean
  select: (memberId: string | null) => void
}) {
  const [mode, setMode] = useState<'name' | 'student_id'>('name')
  const [input, setInput] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [retry, setRetry] = useState(0)
  const suggestions = useRef<HTMLUListElement>(null)
  const term = input.trim()
  const query = mode === 'name' ? (term.length >= 3 ? term : '') : submitted
  const load = useCallback((signal: AbortSignal) => query
    ? searchClubMembers(clubId, query, mode, signal)
    : Promise.resolve([]), [clubId, query, mode])
  const result = useAsyncLoad(load, 'Could not search club members.', revision + retry, mode === 'name' ? 275 : 0)
  const matches = result?.data ?? []
  const selectable = mode === 'name' ? matches.filter((member) =>
    matches.filter((other) => memberLabel(other).toLowerCase() === memberLabel(member).toLowerCase()).length === 1) : matches
  const selected = matches.find((member) => member.member_uuid === selectedId)

  function clear() {
    setSubmitted('')
    setSelectedId('')
    select(null)
  }

  return (
    <section className="clubs-management" aria-label="Search current members">
      <form className="clubs-form auth-form" onSubmit={(event) => {
        event.preventDefault()
        if (mode === 'student_id' && term && !busy) {
          setSelectedId('')
          setSubmitted(term)
          setRetry((value) => value + 1)
        }
      }}>
        <label>Search by
          <select disabled={busy} value={mode} onChange={(event) => {
            setMode(event.target.value === 'student_id' ? 'student_id' : 'name')
            setInput('')
            clear()
          }}>
            <option value="name">Student Name</option>
            {canManage && <option value="student_id">Student ID</option>}
          </select>
        </label>
        <label>{mode === 'name' ? 'Enter at least 3 characters of a name' : 'Enter the exact Student ID'}
          <input type="search" autoComplete="off" maxLength={120} disabled={busy} value={input} onChange={(event) => {
            setInput(event.target.value)
            clear()
          }} onKeyDown={(event) => {
            const first = suggestions.current?.querySelector('button')
            if (event.key === 'ArrowDown' && first) {
              event.preventDefault()
              first.focus()
            }
          }} />
        </label>
        {mode === 'student_id' && <button className="clubs-secondary" type="submit" disabled={busy || !term}>Search Student ID</button>}
      </form>
      {query && !result && <p role="status">Searching members…</p>}
      {query && result?.error && <ClubLoadError message={result.error} retry={() => setRetry((value) => value + 1)} />}
      {query && result?.data && !matches.length && <p role="status">{mode === 'student_id' ? 'No unique eligible member found.' : 'No current members match that name.'}</p>}
      {query && selectable.length < matches.length && <p role="status">For members with the same name, search by exact Student ID.</p>}
      {query && selectable.length > 0 && (
        <ul className="clubs-history" ref={suggestions} aria-label="Matching members" onKeyDown={(event) => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
          const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
          const next = event.key === 'ArrowUp' ? index - 1 : index + 1
          if (buttons[next]) { event.preventDefault(); buttons[next].focus() }
        }}>
          {selectable.map((member) => (
            <li key={member.member_uuid}>
              <button type="button" className="clubs-secondary" disabled={busy}
                aria-pressed={selectedId === member.member_uuid}
                onClick={() => {
                  setSelectedId(member.member_uuid)
                  select(member.member_uuid)
                  if (mode === 'student_id') setInput('')
                }}>
                {memberLabel(member)} · {member.position_label}
              </button>
            </li>
          ))}
        </ul>
      )}
      {selected && (
        <div className="clubs-actions">
          <p>Selected member <strong>{memberLabel(selected)}</strong> · {selected.position_label}</p>
          <button type="button" className="clubs-secondary" onClick={() => { setInput(''); clear() }}>Clear selection</button>
        </div>
      )}
    </section>
  )
}
