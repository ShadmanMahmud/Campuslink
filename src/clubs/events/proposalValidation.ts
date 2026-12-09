import type { ConceptInput } from './eventTypes'
export const emptyConcept: ConceptInput = { title: '', description: '', audience: 'public', campusKind: 'off_campus', registrationMode: 'open', feeMyr: 0 }
export function validateConcept(input: ConceptInput) {
  return {
    title: !input.title.trim() || input.title.trim().length > 160 ? 'Enter a title of 1–160 characters.' : '',
    description: !input.description.trim() || input.description.trim().length > 10000 ? 'Enter a description of 1–10,000 characters.' : '',
    fee: !Number.isFinite(input.feeMyr) || input.feeMyr < 0 || input.feeMyr > 99999999.99 || Math.abs(input.feeMyr * 100 - Math.round(input.feeMyr * 100)) > 0.000001 ? 'Enter a nonnegative fee with at most two decimal places.' : '',
  }
}
