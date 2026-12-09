import usePlanningDraftGuard, { discardPlanningDraft } from './usePlanningDraftGuard'
import { useState, type FormEvent } from 'react'
import type { ConceptInput } from './eventTypes'

import { validateConcept } from './proposalValidation'
export default function ProposalForm({ initial, busy, save, cancel, submitLabel = 'Save Proposal', onDirty, saving, draft, onInputChange, guard = true }: { initial: ConceptInput; busy: boolean; save: (input: ConceptInput) => void; cancel: () => void; submitLabel?: string; onDirty?: () => void; saving?: boolean; draft?: ConceptInput; onInputChange?: (input: ConceptInput) => void; guard?: boolean }) {
  const [local, setLocal] = useState(initial)
  const input = draft ?? local
  const setInput = (next: ConceptInput) => { setLocal(next); onInputChange?.(next) }
  const dirty = JSON.stringify(input) !== JSON.stringify(initial)
  usePlanningDraftGuard(guard && dirty, guard && (saving ?? busy))
  const [attempted, setAttempted] = useState(false)
  const errors = validateConcept(input)
  function submit(event: FormEvent) {
    event.preventDefault(); setAttempted(true)
    if (!Object.values(errors).some(Boolean)) save({ ...input, title: input.title.trim(), description: input.description.trim() })
  }
  return <form className="auth-form event-concept-form" onChangeCapture={onDirty} onInvalidCapture={() => setAttempted(true)} onSubmit={submit}>
    <p>A concept does not publish an Event, reserve a university venue or create registrations.</p>
    <fieldset disabled={busy} className="proposal-fields">
      <label>Title<input required maxLength={160} value={input.title} onChange={e => setInput({ ...input, title: e.target.value })} aria-invalid={attempted && !!errors.title} /></label>
      {attempted && errors.title && <p role="alert">{errors.title}</p>}
      <label>Description<textarea required maxLength={10000} rows={4} value={input.description} onChange={e => setInput({ ...input, description: e.target.value })} aria-invalid={attempted && !!errors.description} /></label>
      {attempted && errors.description && <p role="alert">{errors.description}</p>}
      <label>Audience<select value={input.audience} onChange={e => setInput({ ...input, audience: e.target.value as ConceptInput['audience'] })}><option value="public">Public</option><option value="club">Club members</option><option value="officers">Officers and Leader</option></select></label>
      <label>Campus classification<select value={input.campusKind} onChange={e => setInput({ ...input, campusKind: e.target.value as ConceptInput['campusKind'] })}><option value="off_campus">Off-campus</option><option value="on_campus">On-campus</option></select></label>
      <label>Registration mode<select value={input.registrationMode} onChange={e => setInput({ ...input, registrationMode: e.target.value as ConceptInput['registrationMode'] })}><option value="open">Open registration</option><option value="invitation_only">Invitation-only</option></select></label>
      <label>Informational fee (RM)<input type="number" required min="0" max="99999999.99" step="0.01" value={Number.isNaN(input.feeMyr) ? '' : input.feeMyr} onChange={e => setInput({ ...input, feeMyr: e.target.value === '' ? NaN : Number(e.target.value) })} /></label>
      {attempted && errors.fee && <p role="alert">{errors.fee}</p>}
      <div className="clubs-actions"><button className="auth-button" type="submit">{submitLabel}</button><button className="clubs-secondary" type="button" onClick={() => { if (!dirty || discardPlanningDraft()) cancel() }}>Cancel</button></div>
    </fieldset>
  </form>
}
