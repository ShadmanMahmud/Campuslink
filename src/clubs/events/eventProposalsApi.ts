import { array, id, version } from './contracts'
import { eventRpc, pageArgs, type Page } from './eventRpc'
import { planId, proposalHistorySchema, proposalSchema, type ConceptInput, type PlanId, type PlanStatus } from './eventTypes'

export const conceptArgs = (input: ConceptInput) => ({ p_title: input.title, p_description: input.description, p_audience: input.audience, p_campus_kind: input.campusKind, p_registration_mode: input.registrationMode, p_fee_myr: input.feeMyr })
export const getProposals = (club: string, status: PlanStatus | null = 'pending_concept', page?: Page, signal?: AbortSignal) =>
  eventRpc('get_club_event_proposals', { p_club_id: id('club')(club), p_status: status, ...pageArgs(page) }, array(proposalSchema), signal)
export const getProposal = (plan: PlanId, signal?: AbortSignal) => eventRpc('get_club_event_proposal', { p_proposal_id: plan }, array(proposalSchema), signal)
export const getProposalHistory = (plan: PlanId, page?: Page, signal?: AbortSignal) => eventRpc('get_club_event_proposal_history', { p_proposal_id: plan, ...pageArgs(page) }, array(proposalHistorySchema), signal)
export const submitProposal = (club: string, input: ConceptInput) => eventRpc('submit_club_event_proposal', { p_club_id: id('club')(club), ...conceptArgs(input) }, planId)
export const editProposal = (plan: PlanId, expectedVersion: number, input: ConceptInput) => eventRpc('edit_club_event_proposal', { p_proposal_id: plan, p_expected_version: version(expectedVersion), ...conceptArgs(input) }, version)
export const cancelProposal = (plan: PlanId, expectedVersion: number, reason: string) => eventRpc('cancel_club_event_proposal', { p_proposal_id: plan, p_expected_version: version(expectedVersion), p_reason: reason }, version)
export const reviewProposal = (plan: PlanId, expectedVersion: number, decision: 'accept' | 'reject', reason: string | null) => eventRpc('review_club_event_proposal', { p_proposal_id: plan, p_expected_version: version(expectedVersion), p_decision: decision, p_reason: reason }, version)
