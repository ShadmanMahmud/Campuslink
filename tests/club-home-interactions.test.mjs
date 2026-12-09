import assert from 'node:assert/strict'
import React, { act } from 'react'
import { Window } from 'happy-dom'
import { MemoryRouter } from 'react-router-dom'
import { frontendLoader } from './helpers/frontendLoader.mjs'
const window = new Window({ url: 'http://localhost' })
for (const name of ['window','document','HTMLElement','HTMLInputElement','HTMLTextAreaElement','Event','MouseEvent']) Object.defineProperty(globalThis,name,{value:name==='window'?window:window[name],configurable:true})
globalThis.IS_REACT_ACT_ENVIRONMENT=true
const {createRoot}=await import('react-dom/client')
const student='11111111-1111-4111-8111-111111111111', club='22222222-2222-4222-8222-222222222222', post='33333333-3333-4333-8333-333333333333', plan='44444444-4444-4444-8444-444444444444'
const calls=[],uploads=[],deleted=[],urls=[],revoked=[]
let adminAllowed=false,revisionReadMissing=false,uploadError=false
let role='leader',reaction=null,enabled=true,enhanced=true,denied=false,failWrite=false,comments=[],photos=[],counter=0
window.confirm=()=>true
URL.createObjectURL=()=>{const url='blob:home-'+urls.length;urls.push(url);return url}
URL.revokeObjectURL=url=>revoked.push(url)
function payload(name,args){
 if(name==='get_my_clubs_admin_status')return adminAllowed
 if(name==='get_admin_club_event_revision_images'){if(!adminAllowed)throw{code:'42501'};if(revisionReadMissing)throw{code:'PGRST202'};return photos}
 if(name==='get_club_event_proposals'){if(role==='member')throw{code:'42501'};return []}
 if(denied)throw{code:'42501'}
 if(name==='get_club_post')return [{post_id:post,club_id:club,title:'Announcement',like_count:reaction==='like'?1:0,comment_count:comments.length,liked_by_me:reaction==='like'}]
 if(name==='get_club_post_actions')return[{post_id:post,can_engage:true}]
 if(name==='get_club_post_interactions'){if(!enhanced)throw{code:'PGRST202'};return{comments_enabled:enabled,can_engage:true,like_count:reaction==='like'?1:0,dislike_count:reaction==='dislike'?1:0,comment_count:comments.length,reaction}}
 if(name==='set_club_post_reaction'){if(failWrite)throw{code:'FETCH_ERROR'};reaction=args.p_reaction;return null}
 if(name==='like_club_post'){reaction='like';return true}
 if(name==='unlike_club_post'){reaction=null;return true}
 if(name==='get_club_post_thread')return comments.filter(c=>c.parent===args.p_parent_comment_id).slice(args.p_offset,args.p_offset+args.p_limit)
 if(name==='get_club_post_comments')return comments
 if(name==='get_club_comment_actions')return []
 if(name==='comment_on_club_post'||name==='reply_to_club_post_comment'){
   if(!enabled)throw{code:'42501'}
   comments.push({comment_id:'comment-'+comments.length,author_name:'Student Name',body:args.p_body,created_at:'2026-11-27T00:00:00Z',parent:args.p_parent_comment_id??null,can_delete:true});return 'comment-new'
 }
 if(name==='delete_club_post_comment'){comments=comments.filter(c=>c.comment_id!==args.p_comment_id);return true}
 if(name==='save_club_event_arrangements_request'||name==='save_club_event_arrangements_media')return 4
 if(name==='review_club_event_venue_request')return '66666666-6666-4666-8666-666666666666'
 if(name==='revise_published_club_event_media')return{status:'awaiting_administrator',request_id:'77777777-7777-4777-8777-777777777777',version:4}
 if(name==='get_club_event_media_features')return true
 if(name==='get_club_event_images')return photos
 if(name==='reserve_club_event_image'){const id=`55555555-5555-4555-8555-${String(++counter).padStart(12,'0')}`;return[{image_id:id,path:plan+'/'+id+'.png'}]}
 if(name==='get_club_event_image_cleanup')return []
 throw Error('Unexpected mock RPC '+name)
}
globalThis.__homeClient={rpc(name,args){calls.push({name,args});const run=async()=>{try{return{data:payload(name,args),error:null}}catch(error){return{data:null,error}}};return{abortSignal(){return this},then(a,b){return run().then(a,b)}}},storage:{from(bucket){assert.equal(bucket,'club-event-images');return{async upload(path,file,options){uploads.push({path,file,options});return{data:uploadError?null:{path},error:uploadError?{code:'UPLOAD_FAILED',status:403,message:'private server detail'}:null}},async download(){return{data:new Blob([new Uint8Array([255,216,255])],{type:'image/jpeg'}),error:null}},async remove(paths){deleted.push(...paths);return{error:null}}}}}}
const compile=frontendLoader({'/lib/supabase.ts':'export const supabase=globalThis.__homeClient'})
const {default:Interactions}=await import(await compile('src/clubs/AnnouncementInteractions.tsx'))
const {default:Actions}=await import(await compile('src/clubs/ClubHomeEventActions.tsx'))
const {default:PhotoEditor,EventPhotos,AdminRevisionPhotos}=await import(await compile('src/clubs/events/EventPhotos.tsx'))
const {default:VenueForm}=await import(await compile('src/clubs/events/ArrangementForm.tsx'))
const {arrangementInput}=await import(await compile('src/clubs/events/arrangementPresentation.ts'))
const {photoFailure,photoSaveFailure}=await import(await compile('src/clubs/events/eventPhotoErrors.ts'))
assert.equal(photoFailure('reservation',{code:'42501',message:'secret'}).photoStage,'reservation')
assert.ok(!photoFailure('reservation',{code:'42501',message:'secret'}).message.includes('secret'))
assert.equal(photoSaveFailure({code:'PT422',message:'An image upload could not be verified.'}).photoStage,'metadata')
assert.equal(photoSaveFailure({code:'PT409'}).code,'PT409')
assert.equal(photoFailure('download',{statusCode:'404',message:'private/path'}).storageStatus,404)
assert.ok(!photoFailure('download',{statusCode:'404',message:'private/path'}).message.includes('private/path'))
const host=document.createElement('div');document.body.append(host);let root
async function settle(){for(let i=0;i<5;i++)await act(async()=>{await new Promise(r=>setImmediate(r))})}
async function mount(Component,props){if(root)await act(async()=>root.unmount());root=createRoot(host);await act(async()=>root.render(React.createElement(MemoryRouter,null,React.createElement(Component,props))));await settle()}
async function click(label){const button=[...host.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')??b.textContent)===label);assert.ok(button,label);assert.ok(!button.disabled,label+' enabled');await act(async()=>button.click());await settle()}
async function input(label,value){const el=[...host.querySelectorAll('label')].find(x=>x.textContent.startsWith(label))?.querySelector('input,textarea');assert.ok(el,label);await act(async()=>{Object.getOwnPropertyDescriptor(el.tagName==='TEXTAREA'?window.HTMLTextAreaElement.prototype:window.HTMLInputElement.prototype,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}))});await settle()}
await mount(Actions,{clubId:club,leaderId:student,active:true,userId:student});assert.equal(host.querySelector('a')?.getAttribute('aria-label'),'Create Event');assert.equal(host.querySelector('a').getAttribute('href'),`/clubs/${club}/event-plans/new`)
role='officer';await mount(Actions,{clubId:club,leaderId:'other',active:true,userId:student});assert.equal(host.querySelector('a')?.getAttribute('aria-label'),'Propose Event')
role='member';await mount(Actions,{clubId:club,leaderId:'other',active:true,userId:student});assert.ok(!host.querySelector('a'))
role='officer';await mount(Actions,{clubId:club,leaderId:null,active:true,userId:student});assert.ok(!host.querySelector('a'))
await mount(Interactions,{postId:post});await click('Like');assert.equal(reaction,'like');await click('Dislike');assert.equal(reaction,'dislike');await click('Dislike');assert.equal(reaction,null)
await click('Comment');await input('Write a comment','When does it start?');await click('Post Comment');assert.ok(host.textContent.includes('When does it start?'))
await click('Replies');await input('Write a reply','Monday');await click('Send Reply');assert.ok(host.textContent.includes('Monday'));await click('Replies');await click('Replies');assert.ok(host.textContent.includes('Monday'))
enabled=false;await mount(Interactions,{postId:post});assert.ok(host.textContent.includes('Comments are turned off'));await click('Comment');assert.ok(!host.querySelector('textarea'));assert.ok(host.textContent.includes('When does it start?'));await click('Like');assert.equal(reaction,'like')
enabled=true;enhanced=false;await mount(Interactions,{postId:post});assert.ok(!host.querySelector('button[aria-label="Dislike"]'));await click('Like');assert.equal(reaction,null)
enhanced=true;failWrite=true;await mount(Interactions,{postId:post});await click('Like');assert.ok(host.textContent.includes('Check the refreshed reaction'));assert.ok([...host.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Like').disabled);failWrite=false
denied=true;await mount(Interactions,{postId:post});assert.ok(!host.querySelector('textarea'));assert.ok(!host.textContent.includes('When does it start?'));denied=false
let photoDirty=0;const prepare=React.createRef();await mount(PhotoEditor,{planId:plan,prepare,onDirty:()=>{photoDirty++}});assert.ok(host.textContent.includes('0 of 5'))
const png=name=>new File([new Uint8Array([137,80,78,71,13,10,26,10])],name,{type:'image/png'})
async function select(files){const el=host.querySelector('input[type="file"]');Object.defineProperty(el,'files',{value:files,configurable:true});await act(async()=>el.dispatchEvent(new Event('change',{bubbles:true})));await settle()}
await select([png('cover.png'),png('extra.png')]);assert.ok(host.textContent.includes('2 of 5'));assert.equal(host.querySelectorAll('img').length,2)
const dirtyBeforeOrder=photoDirty;await act(async()=>[...host.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Move photo later'&&!b.disabled).click());await settle();assert.equal(photoDirty,dirtyBeforeOrder+1,'Moving later invalidates unchanged draft submission');await act(async()=>[...host.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Move photo earlier'&&!b.disabled).click());await settle();
const coverButtons=[...host.querySelectorAll('button')].filter(b=>(b.getAttribute('aria-label')??b.textContent)==='Use as cover');await act(async()=>coverButtons[1].click());await settle();const reordered=await prepare.current();assert.ok(uploads.at(-1).path.includes(reordered[0]),'Chosen additional photo becomes cover');
await click('Remove selected photo');assert.ok(host.textContent.includes('1 of 5'));const imageIds=await prepare.current();assert.equal(imageIds.length,1);assert.equal(uploads[0].options.upsert,false)
await select([new File(['bad'],'invalid.png',{type:'image/png'})]);assert.ok(host.textContent.includes('does not match'));assert.ok(host.textContent.includes('1 of 5'))
await select([png('temporary-cover.png')]);await act(async()=>[...host.querySelectorAll('button')].filter(b=>(b.getAttribute('aria-label')??b.textContent)==='Use as cover').at(-1).click());await settle();await act(async()=>[...host.querySelectorAll('button')].filter(b=>(b.getAttribute('aria-label')??b.textContent)==='Remove selected photo').at(-1).click());await settle();assert.ok([...host.querySelectorAll('small')].some(s=>s.textContent.includes('Cover photo')),'Removing the chosen cover restores the first photo indicator');
uploadError=true;const cleanups=calls.filter(c=>c.name==='get_club_event_image_cleanup').length;await assert.rejects(prepare.current(),e=>e.photoStage==='upload' && e.code==='UPLOAD_FAILED' && e.message.includes('HTTP 403') && !e.message.includes('private server detail'));assert.ok(calls.filter(c=>c.name==='get_club_event_image_cleanup').length>cleanups,'Failed uploads trigger safe cleanup');uploadError=false;assert.equal((await prepare.current()).length,1,'Selected files can be retried after failure');
photos=[{image_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',path:'saved-a',mime_type:'image/jpeg',position:0},{image_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',path:'saved-b',mime_type:'image/jpeg',position:1}];
await mount(PhotoEditor,{planId:plan,prepare});await select([png('between-saved.png')]);
await act(async()=>[...host.querySelectorAll('button')].filter(b=>(b.getAttribute('aria-label')??b.textContent)==='Move photo earlier').at(-1).click());await settle();
const mixedOrder=await prepare.current();assert.equal(mixedOrder[0],photos[0].image_id);assert.equal(mixedOrder[2],photos[1].image_id);assert.ok(uploads.at(-1).path.includes(mixedOrder[1]),'New photo can be reordered between saved photos');
await act(async()=>[...host.querySelectorAll('button')].filter(b=>(b.getAttribute('aria-label')??b.textContent)==='Use as cover').at(-1).click());await settle();assert.equal((await prepare.current())[0],photos[1].image_id,'Reordered saved photo can become cover');
await mount(PhotoEditor,{planId:plan,prepare,published:true});const uploadsBeforeUnchanged=uploads.length;const authorizedPrepare=prepare.current;assert.equal(await authorizedPrepare(),undefined,'Unchanged published photos inherit the base revision');assert.equal(uploads.length,uploadsBeforeUnchanged);await act(async()=>root.render(React.createElement(PhotoEditor,{planId:plan,prepare,published:true,revalidating:true})));await settle();await assert.rejects(prepare.current(),e=>e.code==='PHOTO_REVALIDATING');assert.equal(await authorizedPrepare(),undefined,'Captured authorized snapshot remains stable; caller must separately recheck Event authority/version');photos=[];
const before=revoked.length;await mount(Interactions,{postId:post});assert.ok(revoked.length>before,'Revoke preview URLs on navigation/account change')
photos=[{image_id:'55555555-5555-4555-8555-555555555555',path:'private-path',mime_type:'image/jpeg',position:0}]
await mount(EventPhotos,{eventId:'66666666-6666-4666-8666-666666666666',coverOnly:true});assert.equal(host.querySelectorAll('img').length,1)
denied=true;await mount(EventPhotos,{eventId:'66666666-6666-4666-8666-666666666666'});assert.ok(!host.querySelector('img'));denied=false
adminAllowed=true;const readsBefore=calls.length
const exactRevision='88888888-8888-4888-8888-888888888888'
await mount(AdminRevisionPhotos,{userId:student,revisionId:exactRevision,initiallyOpen:true});assert.equal(host.querySelectorAll('img').length,1);assert.equal(calls.findLast(c=>c.name==='get_admin_club_event_revision_images').args.p_revision_id,exactRevision)
assert.ok(!calls.slice(readsBefore).some(c=>c.name==='get_club_event_images'),'Admin revision inspection uses the exact-revision RPC only')
const adminRevokedBefore=revoked.length;adminAllowed=false;await act(async()=>window.dispatchEvent(new Event('focus')));await settle();assert.ok(!host.querySelector('img'));assert.ok(revoked.length>adminRevokedBefore,'Revocation releases administrator image URLs')
await mount(AdminRevisionPhotos,{userId:'77777777-7777-4777-8777-777777777777',revisionId:exactRevision,initiallyOpen:true});assert.ok(!host.querySelector('img'),'Account switch cannot retain private revision photos')
adminAllowed=true;revisionReadMissing=true;await mount(AdminRevisionPhotos,{userId:student,revisionId:exactRevision,initiallyOpen:true});assert.ok(!host.querySelector('img'));assert.ok(host.textContent.includes('schema cache'));revisionReadMissing=false
const defaults={title:'Venue request',description:'Event description',audience:'public',campusKind:'on_campus',registrationMode:'open',feeMyr:0,startsLocal:'2027-12-01T14:30',endsLocal:'2027-12-01T16:30',venue:'',location:'',attendance:'10',capacity:'20',venueRequests:true,requestedVenue:''}
let saved
function Form(){const[fields,setFields]=React.useState(defaults);return React.createElement(VenueForm,{fields,change:setFields,venues:[],busy:false,cancel(){},save(){saved=arrangementInput(fields)}})}
await mount(Form);await input('Requested University Venue','LT21');await act(async()=>host.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));assert.equal(saved.requestedVenue,'LT21');assert.equal(saved.venueId,null);assert.equal(saved.startsAt,'2027-12-01T06:30:00.000Z')
const arrangementsApi=await import(await compile('src/clubs/events/eventArrangementsApi.ts'))
const lifecycleApi=await import(await compile('src/clubs/events/eventLifecycleApi.ts'))
await arrangementsApi.saveArrangements(plan,2,saved)
assert.equal(calls.at(-1).name,'save_club_event_arrangements_request');assert.equal(calls.at(-1).args.p_requested_venue,'LT21')
await arrangementsApi.saveArrangements(plan,2,{...saved,imageIds:[]})
assert.equal(calls.at(-1).name,'save_club_event_arrangements_media');assert.deepEqual(calls.at(-1).args.p_image_ids,[])
await arrangementsApi.reviewArrangements('88888888-8888-4888-8888-888888888888',3,{decision:'approved',reason:'Verified',resolvedVenueId:'99999999-9999-4999-8999-999999999999',availabilityConfirmed:true,availabilityReference:'Facilities'})
assert.equal(calls.at(-1).name,'review_club_event_venue_request');assert.equal(calls.at(-1).args.p_availability_confirmed,true)
await lifecycleApi.reviseEvent('66666666-6666-4666-8666-666666666666',3,{...saved,imageIds:[]},'Remove photos')
assert.equal(calls.at(-1).name,'revise_published_club_event_media');assert.ok(!('p_freeze_deadline' in calls.at(-1).args))
await act(async()=>root.unmount())
console.log('PASS Club Home role actions, inline reactions/comments/replies, disabling, missing RPCs, uncertain writes, image selection/validation/privacy, venue requests (mocked APIs)')
