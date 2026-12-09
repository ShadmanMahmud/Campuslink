import { useCallback } from 'react'
import useClubRefresh from '../useClubRefresh'
import { array, boolean, id, number, invalid, nullable, object, oneOf, text, timestamp, version } from './contracts'
import { eventRpc, pageArgs, type Page } from './eventRpc'
import { adminPlanSchema } from './moderationApi'
import { eventId, planId, revisionId } from './eventTypes'
import { useAdminEventRead } from './useAdminEvent'
export async function getOfficialAdministrationVersion(signal?: AbortSignal) {
  try { return await eventRpc('get_admin_event_administration_version', {}, value => value === 1 ? 1 : invalid(), signal) }
  catch (error) { if (error && typeof error === 'object' && 'code' in error && ['PGRST202','42883'].includes(String(error.code))) return 0; throw error }
}
export function useOfficialAdministration(userId: string) {
  const focus = useClubRefresh()
  const load = useCallback((signal: AbortSignal) => getOfficialAdministrationVersion(signal), [])
  // Retain only the same-account API-version flag during revalidation. It is not authorization.
  // Each private read/write still verifies administrator access; confirmed failure drops this flag.
  return useAdminEventRead(userId, load, focus.revision, 0, true)
}
export type InspectionCategory = 'all' | 'upcoming' | 'ongoing' | 'completed' | 'frozen'
const officialEventSchema = object({ event_id: eventId, plan_id: planId, club_id: id('club'),club_name:text,club_status:oneOf('active','suspended','archived'),
  title:text,description:text,starts_at:timestamp,ends_at:timestamp,location:nullable(text),campus_kind:oneOf('on_campus','off_campus'),
  audience:oneOf('public','club','officers'),registration_mode:oneOf('open','invitation_only'),fee_myr:number,
  expected_attendance:version,capacity:version,effective_status:oneOf('active','started','completed','frozen'),published_at:timestamp,event_version:version,effective_revision_id:revisionId })
export const getOfficialEvents = (category: InspectionCategory, club: string | null, search: string, page?: Page, signal?: AbortSignal) => eventRpc('get_admin_published_club_events', {
  p_category:category,p_club_id:club,p_search:search.trim(),...pageArgs(page),
}, array(officialEventSchema),signal)
export const getOfficialEvent = (plan: string,signal?:AbortSignal)=>eventRpc('get_admin_published_club_event',{p_plan_id:planId(plan)},value=>{
  const data=adminPlanSchema(value);if(!data.event||data.draft||data.plan.id!==plan)invalid();return data
},signal)
const caseSchema=object({kind:oneOf('initial','revision','cancellation'),case_id:id('case'),plan_id:planId,event_id:nullable(eventId),club_id:id('club'),club_name:text,
  title:text,revision_id:revisionId,recorded_at:timestamp,starts_at:timestamp,ends_at:timestamp,location:nullable(text),leader_name:text,
  decision:nullable(oneOf('approved','rejected','changes_requested','cancelled')),reason:nullable(text),reviewed_at:nullable(timestamp),administrator_name:text,
  actionable:boolean,is_response:boolean})
export const getOfficialReviewCases = (tab:'new_requests'|'responses',page?:Page,signal?:AbortSignal)=>eventRpc('get_admin_club_event_review_cases',{
  p_tab:tab,p_club_id:null,p_search:'',...pageArgs(page),
},array(caseSchema),signal)
export async function getReviewQueue(tab: 'pending_approvals' | 'review_history', page?: Page, signal?: AbortSignal, filters: {search?:string} = {}) {
  try {
    return await eventRpc('get_admin_club_event_review_queue', { p_tab: tab, p_club_id: null, p_search: filters.search?.trim() ?? '', ...pageArgs(page) }, array(caseSchema), signal)
  } catch (cause) {
    if (cause && typeof cause === 'object' && 'code' in cause && ['PGRST202','42883'].includes(String(cause.code))) return null
    throw cause
  }
}
