import { validateConcept } from './proposalValidation'
import { venueId, type ArrangementsInput, type ConceptInput, type EventPlan } from './eventTypes'
import type { getArrangements } from './eventArrangementsApi'
import { withinVenueHours } from './venueOperatingHours'

export type ArrangementFields = ConceptInput & {
  startsLocal: string; endsLocal: string; venue: string; location: string
  attendance: string; capacity: string
  requestedVenue?: string; venueRequests?: boolean; originalStartsAt?: string; originalEndsAt?: string
}
// Malaysia has a fixed UTC+08:00 offset. Never parse datetime-local in the
// browser's own timezone. Round-trip validation also rejects invalid dates.
export function malaysiaInput(timestamp: string) {
  const local = new Date(new Date(timestamp).getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 23)
  return local.endsWith(':00.000') ? local.slice(0, 16) : local.endsWith('.000') ? local.slice(0, 19) : local
}
export function malaysiaTimestamp(local: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/.test(local)) return null
  const [whole, fraction = ''] = local.split('.')
  const canonical = `${whole.length === 16 ? whole + ':00' : whole}.${fraction.padEnd(3, '0')}`
  const date = new Date(`${canonical}+08:00`)
  if (!Number.isFinite(date.getTime()) || new Date(date.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 23) !== canonical) return null
  return date.toISOString()
}
export function planConcept(plan: EventPlan): ConceptInput {
  return { title: plan.title, description: plan.description, audience: plan.audience,
    campusKind: plan.campus_kind, registrationMode: plan.registration_mode, feeMyr: plan.fee_myr }
}
export function arrangementFields(data: Awaited<ReturnType<typeof getArrangements>>): ArrangementFields {
  const draft = data.draft
  return {
    ...planConcept(data.plan),
    ...(draft ? { title: draft.title, description: draft.description, audience: draft.audience,
      campusKind: draft.campus_kind, registrationMode: draft.registration_mode, feeMyr: draft.fee_myr } : {}),
    startsLocal: draft ? malaysiaInput(draft.starts_at) : '', endsLocal: draft ? malaysiaInput(draft.ends_at) : '',
    requestedVenue: draft?.requested_venue ?? '', venue: draft?.venue_id ?? '', location: draft?.external_location ?? '',
    attendance: draft ? String(draft.expected_attendance) : '', capacity: draft ? String(draft.capacity) : '',
    originalStartsAt: draft?.starts_at, originalEndsAt: draft?.ends_at,
  }
}
export function arrangementErrors(fields: ArrangementFields) {
  const start = malaysiaTimestamp(fields.startsLocal), end = malaysiaTimestamp(fields.endsLocal)
  const count = (value: string) => /^\d+$/.test(value) && Number(value) > 0 && Number(value) <= 2147483647
  return { ...validateConcept(fields),
    schedule: !start || !end || end <= start ? 'Enter a valid start and later end time in Malaysia time.' : fields.campusKind==='on_campus'&&!withinVenueHours(start,end,0,0)?'University venue use must fit 08:00–midnight Malaysia time. Preparation and cleanup are checked at approval.':'',
    location: fields.campusKind === 'on_campus' ? (fields.venueRequests ? (!fields.requestedVenue?.trim() && !fields.venue ? 'Enter the requested university venue.' : '') : (!fields.venue ? 'Select a university venue.' : ''))
      : (!fields.location.trim() || fields.location.trim().length > 1000 ? 'Enter an off-campus location of 1–1,000 characters.' : ''),
    attendance: !count(fields.attendance) ? 'Expected attendance must be a positive whole number.' : '',
    capacity: !count(fields.capacity) || Number(fields.capacity) < Number(fields.attendance) ? 'Maximum capacity must be a positive whole number, at least the expected attendance.' : '',
  }
}
export function arrangementInput(fields: ArrangementFields): ArrangementsInput {
  if (Object.values(arrangementErrors(fields)).some(Boolean)) throw { code: 'EVENT_INPUT' }
  return { title: fields.title.trim(), description: fields.description.trim(), audience: fields.audience,
    campusKind: fields.campusKind, registrationMode: fields.registrationMode, feeMyr: fields.feeMyr,
    // Keep the exact original SQL timestamp, including microseconds, if the
    // visible time was not edited. A body-only edit must not reschedule an Event.
    startsAt: fields.originalStartsAt && malaysiaInput(fields.originalStartsAt) === fields.startsLocal ? fields.originalStartsAt : malaysiaTimestamp(fields.startsLocal)!,
    endsAt: fields.originalEndsAt && malaysiaInput(fields.originalEndsAt) === fields.endsLocal ? fields.originalEndsAt : malaysiaTimestamp(fields.endsLocal)!,
    ...(fields.venueRequests ? { requestedVenue: fields.campusKind === 'on_campus' ? fields.requestedVenue?.trim() || null : null } : {}),
    venueId: fields.campusKind === 'on_campus' && fields.venue ? venueId(fields.venue) : null,
    externalLocation: fields.campusKind === 'off_campus' ? fields.location.trim() : null,
    expectedAttendance: Number(fields.attendance), capacity: Number(fields.capacity) }
}
