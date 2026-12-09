import { array, boolean, id, integer, nullable, object, oneOf, text, timestamp, version } from './contracts'
import { eventRpc, pageArgs, type Page } from './eventRpc'
import { getVenues } from './eventArrangementsApi'
import { venueId, venueSchema } from './eventTypes'
import { venueBuffersUnavailable } from './venueBuffersApi'
export const policySchema=object({timezone:oneOf('Asia/Kuala_Lumpur'),opens:oneOf('08:00'),closes:oneOf('24:00'),enforced:boolean})
export async function getVenueDirectory(search:string,page:Page,signal?:AbortSignal){
 try{return{rows:await eventRpc('get_admin_university_venues',{p_search:search.trim(),...pageArgs(page)},array(venueSchema),signal),searchSupported:true}}
 catch(e){if(!venueBuffersUnavailable(e))throw e;if(search.trim())return{rows:[],searchSupported:false};return{rows:await getVenues(true,page,signal),searchSupported:false}}
}
export async function getVenueDetail(raw:string,signal?:AbortSignal){
 const key=venueId(raw)
 try{return await eventRpc('get_admin_university_venue',{p_venue_id:key},object({venue:venueSchema,policy:policySchema}),signal)}
 catch(e){if(!venueBuffersUnavailable(e))throw e}
 // Compatibility ID lookup through existing administrator-authorized pages;
 // never used to simulate directory search or client-side pagination.
 for(let offset=0;offset<=1_000_000;offset+=50){const rows=await getVenues(true,{limit:50,offset},signal);const venue=rows.find(v=>v.venue_id===key);if(venue)return{venue,policy:null};if(rows.length<50)break}
 throw{code:'PT409'}
}
export const calendarEntrySchema=object({kind:oneOf('booking','request','preparation','cleanup'),entry_id:id('entry'),booking_id:nullable(id('booking')),event_id:nullable(id('event')),revision_id:id('revision'),title:text,club_name:text,starts_at:timestamp,ends_at:timestamp,state:oneOf('active','released','superseded','pending')})
export type VenueCalendarEntry=ReturnType<typeof calendarEntrySchema>
export async function getVenueCalendar(venue:string,start:string,end:string,history:boolean,page:Page,signal?:AbortSignal){
 try{return await eventRpc('get_admin_venue_calendar',{p_venue_id:venueId(venue),p_from:start,p_to:end,p_history:history,...pageArgs(page)},array(calendarEntrySchema),signal)}catch(e){if(venueBuffersUnavailable(e))return null;throw e}
}
export const bookingDetailSchema=object({booking_id:id('booking'),event_id:id('event'),plan_id:id('plan'),revision_id:id('revision'),venue_id:venueId,title:text,club_name:text,venue_name:text,starts_at:timestamp,ends_at:timestamp,state:oneOf('active','released','superseded'),preparation_minutes:integer,cleanup_minutes:integer,capacity:version,expected_attendance:version,within_hours:boolean})
export async function getVenueBooking(raw:string,signal?:AbortSignal){try{return await eventRpc('get_admin_venue_booking',{p_booking_id:id('booking')(raw)},bookingDetailSchema,signal)}catch(e){if(venueBuffersUnavailable(e))return null;throw e}}
export async function getHoursConflicts(venue:string,page:Page,signal?:AbortSignal){try{return await eventRpc('get_admin_venue_hours_conflicts',{p_venue_id:venueId(venue),...pageArgs(page)},array(bookingDetailSchema),signal)}catch(e){if(venueBuffersUnavailable(e))return null;throw e}}
const optionSchema=object({venue_id:venueId,name:text,capacity:nullable(version),preparation_minutes:integer,cleanup_minutes:integer,available:boolean,policy_enforced:boolean})
export async function getVenueOptions(revision:string,start:string,end:string,selected:string|null,page:Page,signal?:AbortSignal){
 try{return await eventRpc('get_admin_venue_options',{p_revision_id:id('revision')(revision),p_starts_at:start,p_ends_at:end,p_venue_id:selected?venueId(selected):null,...pageArgs(page)},array(optionSchema),signal)}catch(e){if(venueBuffersUnavailable(e))return null;throw e}
}
export function validSuggestion(value:unknown,user:string,revision:string,planVersion:number){
 if(!value||typeof value!=='object')return null
 try{const v=object({actor:id('user'),revision:id('revision'),planVersion:version,venue:venueId,start:timestamp,end:timestamp})(value);return v.actor===user&&v.revision===revision&&v.planVersion===planVersion&&Date.parse(v.end)>Date.parse(v.start)?v:null}catch{return null}
}

const unresolvedVenueRequestSchema=object({
 kind:oneOf('unresolved_request'),assignment_state:oneOf('unassigned'),
 revision_id:id('revision'),plan_id:id('plan'),plan_version:version,
 requested_venue:text,title:text,club_name:text,starts_at:timestamp,ends_at:timestamp,
 submitted_at:timestamp,expected_attendance:version,capacity:version,state:oneOf('pending'),
})
export async function getUnassignedVenueRequests(start:string,end:string,search:string,page:Page,signal?:AbortSignal){
 try{return await eventRpc('get_admin_unresolved_venue_requests',{
   p_from:start,p_to:end,p_search:search.trim(),...pageArgs(page),
 },array(unresolvedVenueRequestSchema),signal)}
 catch(error){if(venueBuffersUnavailable(error))return null;throw error}
}
