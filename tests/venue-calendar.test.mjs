import assert from 'node:assert/strict'
import React,{act} from 'react'
import {Window} from 'happy-dom'
import {MemoryRouter,Routes,Route} from 'react-router-dom'
import {frontendLoader} from './helpers/frontendLoader.mjs'
const window=new Window({url:'http://localhost'})
for(const key of ['window','document','HTMLElement','HTMLInputElement','HTMLSelectElement','Event','MouseEvent','CustomEvent'])Object.defineProperty(globalThis,key,{value:key==='window'?window:window[key],configurable:true})
globalThis.IS_REACT_ACT_ENVIRONMENT=true
const{createRoot}=await import('react-dom/client')
const timers=new Set();let tick=0;window.setInterval=()=>{timers.add(++tick);return tick};window.clearInterval=id=>timers.delete(id)
const user='11111111-1111-4111-8111-111111111111',venue='22222222-2222-4222-8222-222222222222',booking='33333333-3333-4333-8333-333333333333',rev='44444444-4444-4444-8444-444444444444',plan='55555555-5555-4555-8555-555555555555'
const base='/clubs/admin/event-venues',calls=[]
let allowed=true,missing=false,network=false,mode='normal'
const v={venue_id:venue,name:'LT20',capacity:100,enabled:true,version:4,availability_source:'manual',availability_reference:null}
const policy={timezone:'Asia/Kuala_Lumpur',opens:'08:00',closes:'24:00',enforced:true}
globalThis.__calendarRole=async()=>{if(network)throw{code:'NETWORK'};return allowed}
globalThis.__calendarClient={rpc(name,args){calls.push({name,args});return{abortSignal(){return this},async then(a){
 if(!allowed)return a({data:null,error:{code:'42501'}})
 if(missing)return a({data:null,error:{code:'PGRST202'}})
 let data
 if(name==='get_admin_unresolved_venue_requests'){
  if(mode==='unassigned_error')return a({data:null,error:{code:'42501'}})
  data=mode==='unassigned_empty'?[]:Array.from({length:mode==='unassigned_many'?11:1},(_,n)=>({kind:'unresolved_request',assignment_state:'unassigned',revision_id:n?('44444444-4444-4444-8444-'+String(n).padStart(12,'0')):rev,plan_id:plan,plan_version:3,requested_venue:'LT20',title:'Private typed request',club_name:'Test Club',starts_at:args.p_from,ends_at:new Date(Date.parse(args.p_from)+3600000).toISOString(),submitted_at:'2026-11-29T01:00:00Z',capacity:80,expected_attendance:70,state:'pending'}))
 }
 else if(name==='get_admin_university_venues')data=args.p_search&&!v.name.toLowerCase().includes(args.p_search.toLowerCase())?[]:[v]
 else if(name==='get_admin_university_venue')data={venue:v,policy}
 else if(name==='get_club_event_venue_buffers')data=[{venue_id:venue,venue_version:4,configured:true,preparation_minutes:30,cleanup_minutes:60}]
 else if(name==='get_admin_venue_hours_conflicts')data=[]
 else if(name==='get_admin_venue_calendar')data=(args.p_history?['booking']:['booking','preparation','cleanup','request']).map((kind,n)=>({kind,entry_id:kind==='request'?rev:booking,booking_id:kind==='request'?null:booking,event_id:kind==='request'?null:plan,revision_id:rev,title:'Leadership Forum',club_name:'Test Club',starts_at:new Date(Date.parse(args.p_from)+(600+n*70)*60000).toISOString(),ends_at:new Date(Date.parse(args.p_from)+(650+n*70)*60000).toISOString(),state:kind==='request'?'pending':args.p_history?'released':'active'}))
 else if(name==='get_admin_venue_booking')data={booking_id:booking,event_id:plan,plan_id:plan,revision_id:rev,venue_id:venue,title:'Leadership Forum',club_name:'Test Club',venue_name:'LT20',starts_at:'2030-01-02T02:00:00Z',ends_at:'2030-01-02T03:00:00Z',state:'active',preparation_minutes:30,cleanup_minutes:60,capacity:80,expected_attendance:70,within_hours:true}
 else if(name==='get_admin_venue_options')data=[{venue_id:venue,name:'LT20',capacity:100,preparation_minutes:30,cleanup_minutes:60,available:mode!=='conflict',policy_enforced:mode!=='policy_missing'}]
 else if(name==='get_club_event_submission')data={revision:{id:rev,plan_id:plan,revision_number:1,base_revision_id:null,title:'Leadership Forum',description:'A forum for student leaders',audience:'club',campus_kind:'on_campus',registration_mode:'open',fee_myr:0,venue_id:venue,external_location:null,starts_at:'2030-01-02T02:00:00Z',ends_at:'2030-01-02T03:00:00Z',expected_attendance:70,capacity:80,submitted_at:'2026-11-29T01:00:00Z'},review:null,plan_id:plan,plan_version:3,origin:'leader',proposer_name:'Leader',is_current_submission:true}
 else throw Error(name)
 if(name==='get_admin_venue_options'&&mode==='calendar_navigation')data.push({...data[0],venue_id:'66666666-6666-4666-8666-666666666666',name:'LT21'})
 return a({data,error:null})
}}}}
const compile=frontendLoader({'/lib/supabase.ts':'export const supabase=globalThis.__calendarClient','/clubs/clubsApi.ts':'export const clubsPageSize=20;export const getClubsAdminStatus=()=>globalThis.__calendarRole()'})
const{default:Venues}=await import(await compile('src/clubs/events/AdminEventVenues.tsx'))
const{default:Alternative}=await import(await compile('src/clubs/events/VenueAlternativePage.tsx'))
const dates=await import(await compile('src/clubs/events/venueCalendarDates.ts'))
const api=await import(await compile('src/clubs/events/venueCalendarApi.ts'))
const {useAdminEventRead,useAdminEventWrite}=await import(await compile('src/clubs/events/useAdminEvent.ts'))
assert.equal(dates.withinVenueHours('2030-01-01T00:00Z','2030-01-01T02:00Z',0,0),true)
assert.equal(dates.withinVenueHours('2030-01-01T00:00Z','2030-01-01T02:00Z',1,0),false)
assert.equal(dates.withinVenueHours('2030-01-01T14:00Z','2030-01-01T16:00Z',0,0),true)
assert.equal(dates.withinVenueHours('2030-01-01T14:00Z','2030-01-01T16:00Z',0,1),false)
assert.equal(dates.withinVenueHours('2030-01-01T15:00Z','2030-01-01T17:00Z',0,0),false)
assert.equal(dates.calendarRange('2030-02-02','month').days.length,42)
assert.equal(dates.calendarRange('2030-02-02','week').days.length,7)
const host=document.createElement('div');document.body.append(host);let root
async function settle(){await act(async()=>{await new Promise(r=>setTimeout(r,300))});for(let i=0;i<4;i++)await act(async()=>{await new Promise(r=>setImmediate(r))})}
function Probe(){const[revision,setRevision]=React.useState(0);const read=useAdminEventRead(user,React.useCallback(async()=>{if(mode==='record_denied')throw{code:'42501'};return'Protected record'},[]),revision);const write=useAdminEventWrite(()=>setRevision(n=>n+1));return React.createElement('div',null,read?.error??read?.data??'Loading',React.createElement('button',{onClick:()=>write.run(async()=>{throw{code:'42501'}},()=>{})},'Attempt review'),write.error,write.revoked?'REVOKED':'NOT REVOKED')}
async function mount(path){if(root)await act(async()=>root.unmount());root=createRoot(host);await act(async()=>root.render(React.createElement(MemoryRouter,{initialEntries:[path]},React.createElement(Routes,null,...['','/all','/new','/unassigned','/:venueId','/:venueId/edit','/:venueId/scheduling','/:venueId/bookings','/:venueId/bookings/:bookingId','/:venueId/bookings/history'].map(s=>React.createElement(Route,{key:s,path:base+s,element:React.createElement(Venues,{userId:user})})),React.createElement(Route,{path:'/alternative/:revisionId',element:React.createElement(Alternative,{userId:user})}),React.createElement(Route,{path:'/probe',element:React.createElement(Probe)})))));await settle()}
async function click(text){const el=[...host.querySelectorAll('button,a')].find(e=>(e.getAttribute('aria-label')||e.textContent)===text);assert.ok(el,text);await act(async()=>el.click());await settle()}
await mount(base);assert.ok(host.querySelector('.admin-venue-directory .management-record-summary'));assert.ok(!host.querySelector('form'));assert.ok(!calls.some(c=>c.name==='get_admin_venue_calendar'))
assert.ok(!host.textContent.includes('View All Venues'));assert.ok(host.textContent.includes('LT20'));const search=host.querySelector('input[type=search]');await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(search,'lt');search.dispatchEvent(new Event('input',{bubbles:true}))});await settle();assert.equal(calls.filter(c=>c.name==='get_admin_university_venues').at(-1).args.p_search,'lt')
await click('Unassigned Venue Requests');assert.ok(host.textContent.includes('Private typed request'));assert.ok(host.textContent.includes('Unassigned'));assert.ok(host.textContent.includes('do not reserve capacity'));assert.equal(host.querySelector('a[href*="reviews?revision="]')?.getAttribute('href'),'/clubs/admin/events/reviews?revision='+rev);assert.ok(!host.textContent.includes(rev));
async function input(label,value){const node=[...host.querySelectorAll('label')].find(l=>l.textContent.includes(label))?.querySelector('input');assert.ok(node,label);await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}))});await settle()}
await input('Search requested venue','lT20');assert.equal(calls.filter(c=>c.name==='get_admin_unresolved_venue_requests').at(-1).args.p_search,'lT20');
await input('From date','2030-01-01');await input('Through date','2030-01-07');let request=calls.filter(c=>c.name==='get_admin_unresolved_venue_requests').at(-1);assert.equal(request.args.p_from,'2029-12-31T16:00:00.000Z');assert.equal(request.args.p_to,'2030-01-07T16:00:00.000Z');assert.equal(request.args.p_limit,11);
const previous=calls.length;await input('Through date','2030-03-01');assert.ok(host.textContent.includes('up to 42 days'));assert.equal(calls.length,previous);assert.ok(!host.textContent.includes('Private typed request'));
mode='unassigned_many';await mount(base+'/unassigned');await click('Next');assert.equal(calls.filter(c=>c.name==='get_admin_unresolved_venue_requests').at(-1).args.p_offset,10);await input('Search requested venue','LT');assert.equal(calls.filter(c=>c.name==='get_admin_unresolved_venue_requests').at(-1).args.p_offset,0);await click('Refresh Requests');
mode='unassigned_empty';await mount(base+'/unassigned');assert.ok(host.textContent.includes('No pending unassigned venue requests'));
missing=true;await mount(base+'/unassigned');assert.ok(host.textContent.includes('unavailable until'));assert.ok(!host.textContent.includes('Private typed request'));missing=false;
mode='unassigned_error';await mount(base+'/unassigned');assert.ok(host.querySelector('[role=alert]'));assert.ok(!host.textContent.includes('Private typed request'));mode='normal';
await mount(base+'/'+venue);assert.ok(host.textContent.includes('Preparation 30 minutes'));assert.ok(host.textContent.includes('08:00–midnight'));assert.ok(!host.querySelector('form'))
await click('View Bookings');assert.ok(host.querySelector('.venue-timetable'));assert.ok(host.textContent.includes('Pending request'));assert.ok(host.textContent.includes('not verified university availability'));assert.ok(calls.some(c=>c.name==='get_admin_venue_calendar'&&!c.args.p_history))
await click('Next calendar period');await click('Today');const select=host.querySelector('select');await act(async()=>{select.value='month';select.dispatchEvent(new Event('change',{bubbles:true}))});await settle();assert.equal(host.querySelectorAll('[role=gridcell]').length,42)
await mount(base+'/'+venue+'/bookings/'+booking);assert.ok(host.textContent.includes('Leadership Forum'));assert.ok(!host.textContent.includes(booking));assert.equal([...host.querySelectorAll('a')].find(a=>a.textContent==='Manage Event')?.getAttribute('href'),`/clubs/admin/events/plans/${plan}`);assert.ok(host.textContent.includes('Booking active'))
await mount(base+'/'+venue+'/bookings/history');assert.ok(calls.some(c=>c.name==='get_admin_venue_calendar'&&c.args.p_history))
missing=true;await mount(base+'/'+venue+'/bookings');assert.ok(!host.querySelector('.venue-timetable'));missing=false
await mount('/alternative/'+rev);assert.ok(host.textContent.includes('Required capacity: 80'));assert.ok([...host.querySelectorAll('button')].some(b=>b.textContent==='Use alternative'&&!b.disabled));mode='policy_missing';await mount('/alternative/'+rev);assert.ok([...host.querySelectorAll('button')].find(b=>b.textContent==='Use alternative').disabled)
mode='calendar_navigation';await mount('/alternative/'+rev);
const calendarSelect=()=>host.querySelector('.venue-calendar-toolbar select');
const selectedCalendarDate=()=>host.querySelector('.venue-calendar-toolbar input[type=date]').value;
async function view(value){await act(async()=>{calendarSelect().value=value;calendarSelect().dispatchEvent(new Event('change',{bubbles:true}))});await settle()}
await input('Alternative start','2027-01-01T00:30');await input('Alternative end','2027-01-01T02:00');
await view('day');await click('Inspect Calendar');assert.equal(selectedCalendarDate(),'2027-01-01');assert.equal(calendarSelect().value,'day');
let calendarRequest=calls.filter(c=>c.name==='get_admin_venue_calendar').at(-1);assert.equal(calendarRequest.args.p_venue_id,venue);assert.equal(calendarRequest.args.p_from,'2026-12-31T16:00:00.000Z');assert.equal(calendarRequest.args.p_to,'2027-01-01T16:00:00.000Z');
const beforeRepeat=calls.filter(c=>c.name==='get_admin_venue_calendar').length;await click('Inspect Calendar');assert.ok(calls.filter(c=>c.name==='get_admin_venue_calendar').length>beforeRepeat,'Repeated inspection refreshes the same venue/date');
await view('month');const secondInspect=[...host.querySelectorAll('.venue-directory article')].find(a=>a.textContent.includes('LT21')).querySelector('button');await act(async()=>secondInspect.click());await settle();assert.equal(calendarSelect().value,'month');assert.equal(selectedCalendarDate(),'2027-01-01');assert.equal(calls.filter(c=>c.name==='get_admin_venue_calendar').at(-1).args.p_venue_id,'66666666-6666-4666-8666-666666666666');
await view('week');await input('Alternative start','2027-01-15T09:00');await input('Alternative end','2027-01-15T10:00');await click('Inspect Calendar');assert.equal(calendarSelect().value,'week');assert.equal(selectedCalendarDate(),'2027-01-15');assert.equal(calls.filter(c=>c.name==='get_admin_venue_calendar').at(-1).args.p_from,'2027-01-10T16:00:00.000Z');
mode='normal';
mode='record_denied';await mount('/probe');assert.ok(host.textContent.includes('denied for this record'));assert.ok(host.textContent.includes('NOT REVOKED'));await click('Attempt review');assert.ok(host.textContent.includes('NOT REVOKED'))
mode='normal';network=true;await mount('/probe');assert.ok(!host.textContent.includes('REVOKEDREVOKED'));assert.ok(!host.textContent.includes('Protected record'));network=false
allowed=false;await mount(base+'/unassigned');assert.ok(!host.textContent.includes('Private typed request'));assert.ok(!host.querySelector('a[href*="reviews?revision="]'));await mount(base);assert.ok(!host.querySelector('.venue-landing-actions'));assert.ok(!host.textContent.includes('LT20'));allowed=true
assert.ok(!calls.some(c=>/review_club_event|register|issue_|save_/.test(c.name)))
assert.equal(api.validSuggestion({actor:user,revision:rev,planVersion:3,venue,start:'2030-01-02T02:00Z',end:'2030-01-02T03:00Z'},user,rev,4),null)
await act(async()=>root.unmount());assert.equal(timers.size,0);window.happyDOM.abort()
console.log('PASS routed venue management, authoritative calendar/options, unassigned inbox filters/pagination/review links, KL boundaries, missing dependencies, resource denial and network recovery')
