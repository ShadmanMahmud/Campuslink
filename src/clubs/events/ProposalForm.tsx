import usePlanningDraftGuard, { discardPlanningDraft } from './usePlanningDraftGuard'
import { useId, useState, type FormEvent } from 'react'
import { ActionButton } from '../../ui/InteractionControls'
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
  const errorId = useId()
  function fieldError(field: keyof typeof errors) {
    const invalid = attempted && Boolean(errors[field])
    return { 'aria-invalid': invalid || undefined, 'aria-describedby': invalid ? errorId + field : undefined }
  }
  function message(field: keyof typeof errors) {
    return attempted && errors[field] && <small id={errorId + field} className="auth-error" role="alert">{errors[field]}</small>
  }
  function submit(event: FormEvent) {
    event.preventDefault(); setAttempted(true)
    if (!Object.values(errors).some(Boolean)) save({ ...input, title: input.title.trim(), description: input.description.trim() })
  }
  return <form className="auth-form event-concept-form" onChangeCapture={onDirty} onInvalidCapture={() => setAttempted(true)} onSubmit={submit}>
    <p className="planning-helper">A concept does not publish an Event, reserve a university venue or create registrations.</p>
    <fieldset disabled={busy} className="proposal-fields">
      <fieldset className="arrangement-group event-form-overview"><legend>Event information</legend>
      <label>Title<input required maxLength={160} value={input.title} onChange={e => setInput({ ...input, title: e.target.value })} {...fieldError('title')} />{message('title')}</label>
      <label>Description<textarea required maxLength={10000} rows={3} value={input.description} onChange={e => setInput({ ...input, description: e.target.value })} {...fieldError('description')} />{message('description')}</label>
      </fieldset>
      <fieldset className="arrangement-group"><legend>Audience and location</legend>
      <label>Audience<select value={input.audience} onChange={e => setInput({ ...input, audience: e.target.value as ConceptInput['audience'] })}><option value="public">Public</option><option value="club">Club members</option><option value="officers">Officers and Leader</option></select></label>
      <label>Campus classification<select value={input.campusKind} onChange={e => setInput({ ...input, campusKind: e.target.value as ConceptInput['campusKind'] })}><option value="off_campus">Off-campus</option><option value="on_campus">On-campus</option></select></label>
      </fieldset>
      <fieldset className="arrangement-group"><legend>Admission</legend>
      <label>Registration mode<select value={input.registrationMode} onChange={e => setInput({ ...input, registrationMode: e.target.value as ConceptInput['registrationMode'] })}><option value="open">Open registration</option><option value="invitation_only">Invitation-only</option></select></label>
      <label>Informational fee (RM)<input {...fieldError('fee')} type="number" required min="0" max="99999999.99" step="0.01" value={Number.isNaN(input.feeMyr) ? '' : input.feeMyr} onChange={e => setInput({ ...input, feeMyr: e.target.value === '' ? NaN : Number(e.target.value) })} />{message('fee')}</label>
      </fieldset>
      <div className="clubs-actions"><ActionButton variant="primary" type="submit">{submitLabel}</ActionButton><ActionButton variant="ghost" onClick={() => { if (!dirty || discardPlanningDraft()) cancel() }}>Cancel</ActionButton></div>
    </fieldset>
  </form>
}
