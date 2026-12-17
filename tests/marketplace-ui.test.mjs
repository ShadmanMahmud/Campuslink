// Mounted local UI + contract regressions. No network, credentials or hosted writes.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import React,{act} from 'react'
import {Window} from 'happy-dom'
import {MemoryRouter,Routes,Route,useLocation} from 'react-router-dom'
import {frontendLoader} from './helpers/frontendLoader.mjs'
const window=new Window({url:'http://localhost'})
for(const n of ['window','document','Node','HTMLElement','HTMLInputElement','HTMLTextAreaElement','HTMLSelectElement','Event','MouseEvent','KeyboardEvent','FormData','File'])Object.defineProperty(globalThis,n,{value:n==='window'?window:window[n],configurable:true})
globalThis.IS_REACT_ACT_ENVIRONMENT=true
const {createRoot}=await import('react-dom/client')
let nextUrl=0;const revoked=[]
URL.createObjectURL=()=>`blob:marketplace-${++nextUrl}`;URL.revokeObjectURL=url=>revoked.push(url)
const seller='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222'
const listingRevision='33333333-3333-4333-8333-333333333333'
const row={id,listing_revision:listingRevision,seller_id:seller,title:'Campus textbook',description:'A useful textbook for students.',price:15,is_negotiable:true,category:'Textbooks',item_condition:'Good',status:'Available',image_paths:[`${seller}/book.jpg`,`${seller}/second.jpg`],created_at:'2026-12-01T00:00:00Z'}
let releaseSuggestion,slowSuggestion=false,finishCreate
let listing={...row},hasNext=true,allowed=true,fail=false,confirm=false,peerPhoto
const calls=[];window.confirm=()=>confirm
globalThis.__market={
 searchDelay:1,calls,
 async readPeer(photoListing){calls.push(['peer-avatar',photoListing]);return peerPhoto},
 async browseListings(filters){calls.push(['browse',filters]);if(fail)throw Error('private error');return {items:listing?[listing]:[],hasNext}},
 async getMarketplaceSellers(){return [{id:seller,fullName:'Student Seller',university:"Taylor's University"}]},
 async getSeller(){return {fullName:'Student Seller',university:"Taylor's University"}},
 async suggestListingTitles(term,category){calls.push(['suggest',term,category]);if(slowSuggestion)return new Promise(resolve=>{releaseSuggestion=()=>resolve(['Late suggestion'])});return ['Campus textbook','Campus notebook']},
 safePhotoPaths(owner,paths){return paths??[]},
 async getListing(key,signal,owner){calls.push(['get',key,owner]);return owner && !allowed?null:listing},
 async updateListing(user,key,fields){calls.push(['update',user,key.id,fields]);if(!allowed)throw Error('denied');listing={...listing,...fields};return listing},
 async createListing(user,fields,files,onPhotoUploaded){calls.push(['create',user,fields,files]);if(fail)throw Error('uncertain');await new Promise(resolve=>{finishCreate=resolve});onPhotoUploaded(files.length);return id},
 async listingAction(user,current,action,confirmed){calls.push(['action',user,current.id,action,confirmed]);if(!allowed)throw Error('denied');
   listing=action==='archive'?{...listing,owner_archived_at:'2026-12-01T00:00:00Z',trade_open:false}:action==='restore'?{...listing,owner_archived_at:null,trade_open:true}:{...listing,status:action};return current.id},
 async meetupLocations(){return []},
 async sellingNotice(){return null},
 photos:{async download(){return {data:new File(['jpeg'],'book.jpg',{type:'image/jpeg'}),error:null}}}
}
const compile=frontendLoader({
 '/lib/protectedFiles.ts': `export async function readProtectedFile(_bucket,path){ return (await globalThis.__market.photos.download(path)).data }`,
 '/messaging/messagingApi.ts':'export async function messagesRpc(name,args){return globalThis.__marketReport(name,args)}',
 '/messaging/MessageAction.tsx':'export default function MessageAction(){return null}',
 '/photos/identityPhotoApi.ts':'export const showMarketplacePeerAvatars=true;export const readMarketplacePeerAvatar=globalThis.__market.readPeer',
 '/marketplace/marketplaceApi.ts':`const api=globalThis.__market;export const {searchDelay,browseListings,getMarketplaceSellers,getSeller,suggestListingTitles,safePhotoPaths,getListing,updateListing,createListing,listingAction,meetupLocations,sellingNotice,photos}=api`,
})
const {default:Marketplace}=await import(await compile('src/marketplace/Marketplace.tsx'))
const host=document.createElement('div');document.body.append(host);let root
const button=name=>[...host.querySelectorAll('button')].find(el=>(el.getAttribute('aria-label')??el.textContent)===name)
async function settle(){for(let i=0;i<4;i++)await act(async()=>new Promise(r=>setImmediate(r)));await act(async()=>new Promise(r=>setTimeout(r,15)))}
function Path(){const l=useLocation();return React.createElement('output',{'data-path':true},l.pathname+l.search)}
async function mount(path,user=seller){if(root)await act(async()=>root.unmount());root=createRoot(host);await act(async()=>root.render(React.createElement(MemoryRouter,{initialEntries:[path]},React.createElement(React.Fragment,null,React.createElement(Path),React.createElement(Routes,null,React.createElement(Route,{path:'/marketplace/*',element:React.createElement(Marketplace,{userId:user,key:user})}))))));await settle()}
async function click(el){assert.ok(el);await act(async()=>el.click());await settle()}
async function value(el,next){assert.ok(el);await act(async()=>{const proto=el.tagName==='SELECT'?window.HTMLSelectElement.prototype:el.tagName==='TEXTAREA'?window.HTMLTextAreaElement.prototype:window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,next);el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}))});await settle()}
await mount('/marketplace');assert.equal(host.querySelectorAll('h1').length,1);assert.ok(host.textContent.includes('Student Seller'));assert.ok(host.querySelector(`a[href="/marketplace/${id}"]`));assert.ok(host.textContent.includes('RM'));assert.ok(button('Next'))
assert.equal(button('Search listings').textContent,'')
assert.ok(button('Search listings').querySelector('svg'))
const defaultFilters=[...host.querySelectorAll('.marketplace-filters select')]
assert.deepEqual(defaultFilters.map(select=>select.getAttribute('aria-label')),['Category','Sort by','Campus meetup location'])
assert.deepEqual(defaultFilters.map(select=>select.selectedOptions[0].textContent),['Category','Sort by','Meetup location'])
assert.equal(host.querySelector('.marketplace-filters > label'),null)
assert.equal(host.querySelector('[role=combobox]'),null);await click(button('Search listings'));const search=host.querySelector('[role=combobox]');assert.equal(document.activeElement,search);await value(search,'camp');assert.ok(host.querySelector('[role=listbox]'));await act(async()=>search.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true})));assert.ok(search.getAttribute('aria-activedescendant'));await act(async()=>search.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));await settle();assert.ok(host.querySelector('[data-path]').textContent.includes('q=Campus+textbook'))
await click(button('Close search'));assert.equal(host.querySelector('[role=combobox]'),null);assert.ok(host.querySelector('.activity-search-dot'));assert.ok(host.textContent.includes('Search filter active: Campus textbook'));assert.equal(document.activeElement,button('Search listings'))
await click(button('Search listings'));assert.equal(host.querySelector('[role=combobox]').value,'Campus textbook');await act(async()=>host.querySelector('[role=combobox]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));assert.equal(host.querySelector('[role=combobox]'),null);assert.equal(button('Search listings').getAttribute('aria-expanded'),'false')
await click(button('Search listings'));await click(button('Clear search'));assert.equal(host.querySelector('[role=combobox]').value,'');assert.ok(!host.querySelector('[data-path]').textContent.includes('q='));await click(button('Close search'))
await click(button('Search listings'));slowSuggestion=true;await value(host.querySelector('[role=combobox]'),'slow');assert.equal(typeof releaseSuggestion,'function');await click(button('Close search'));slowSuggestion=false;await act(async()=>releaseSuggestion());await settle();assert.equal(host.querySelector('[role=listbox]'),null);assert.ok(!host.textContent.includes('Late suggestion'));await click(button('Search listings'));await click(button('Clear search'));await click(button('Close search'))
const responsiveCss=await readFile('src/marketplace/marketplace.css','utf8');assert.match(responsiveCss,/container: marketplace \/ inline-size/);assert.match(responsiveCss,/repeat\(2, minmax\(0, 1fr\)\)/);assert.ok(host.querySelector('.marketplace-banner svg[aria-hidden="true"]'));assert.equal(host.querySelector('.marketplace-create').textContent,'Sell an Item');assert.equal(host.querySelector('.listing-seller .cl-visual-avatar').textContent,'SS');assert.equal(host.querySelector('.listing-status').dataset.status,'Available')
const selects=host.querySelectorAll('.marketplace-filters select');await value(selects[0],'Textbooks');await value(host.querySelectorAll('.marketplace-filters select')[1],'low');assert.equal(calls.filter(c=>c[0]==='browse').at(-1)[1].sort,'low');await click(button('Next'));assert.equal(calls.filter(c=>c[0]==='browse').at(-1)[1].page,1)
await click(button('Search listings'))
const expandedField=host.querySelector('.marketplace-search-field')
assert.ok(expandedField.querySelector('.marketplace-search-glyph[aria-hidden="true"]'))
assert.ok(expandedField.contains(button('Close search')))
await act(async()=>{button('Close search').focus();button('Close search').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))})
assert.equal(host.querySelector('.marketplace-search-field'),null)
assert.equal(document.activeElement,button('Search listings'))
assert.deepEqual([...host.querySelectorAll('.marketplace-filters select')].map(select=>select.value),['Textbooks','low',''])
await click(button('Clear filters'));assert.equal(host.querySelector('[data-path]').textContent,'/marketplace');assert.equal(button('Clear filters'),undefined)
hasNext=false;await mount('/marketplace');assert.equal(host.querySelector('nav[aria-label="Listing pages"]'),null)
await mount('/marketplace/mine');await click(host.querySelector('summary'));assert.ok(host.querySelector(`a[href="/marketplace/${id}/edit"]`));await act(async()=>host.querySelector('summary').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));assert.equal(host.querySelector('details').open,false);assert.equal(document.activeElement,host.querySelector('summary'))
await click(button('Archive listing'));assert.ok(!calls.some(c=>c[0]==='action'));await click(button('Cancel'));await click(button('Mark as Reserved'));assert.equal(calls.filter(c=>c[0]==='action').at(-1)[3],'Reserved')
await click(button('Mark as Sold'));assert.equal(calls.filter(c=>c[0]==='action').at(-1)[3],'Reserved');await click(button('Mark Sold'));assert.deepEqual(calls.filter(c=>c[0]==='action').at(-1).slice(3),['Sold',true]);assert.equal(button('Mark as Available'),undefined)
await click(button('Archive listing'));await click(button('Archive'));assert.equal(calls.filter(c=>c[0]==='action').at(-1)[3],'archive');assert.ok(host.textContent.includes('Archived'));assert.ok(host.textContent.includes('Campus textbook'));listing={...row};confirm=false
await mount(`/marketplace/${id}`);await click(button('Next photo'));assert.ok(host.textContent.includes('2 / 2'));await click(button('Previous photo'));assert.ok(host.textContent.includes("Taylor's University"));assert.equal(host.querySelectorAll(`a[href="/marketplace/${id}/edit"]`).length,1);assert.ok(host.querySelector('.listing-detail-heading summary'));assert.ok(!button('Delete listing'));await click(host.querySelector('summary'));assert.equal(host.querySelector('details').open,true);await act(async()=>document.body.dispatchEvent(new window.Event('pointerdown',{bubbles:true})));assert.equal(host.querySelector('details').open,false);await click(host.querySelector('summary'));await act(async()=>host.querySelector('summary').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));assert.equal(document.activeElement,host.querySelector('summary'));assert.equal(host.querySelector('details').open,false);await click(host.querySelector('summary'));await click(host.querySelector(`a[href="/marketplace/${id}/edit"]`));assert.ok(host.querySelector('[data-path]').textContent.endsWith('/edit'));await mount(`/marketplace/${id}`,'other');assert.equal(host.querySelector('summary'),null);assert.ok(!host.querySelector(`a[href="/marketplace/${id}/edit"]`))
allowed=false;await mount(`/marketplace/${id}/edit`);assert.equal(host.querySelector('form'),null);allowed=true
peerPhoto=new Blob(['fixture'],{type:'image/webp'})
await mount(`/marketplace/${id}`,'other')
assert.deepEqual(calls.filter(call=>call[0]==='peer-avatar').at(-1),['peer-avatar',id])
const peerUrl=host.querySelector('.listing-seller img').src
peerPhoto=undefined
await act(async()=>window.dispatchEvent(new Event('focus')))
await settle()
assert.equal(host.querySelector('.listing-seller img'),null)
assert.equal(host.querySelector('.listing-seller .cl-visual-avatar').textContent,'SS')
assert.ok(revoked.includes(peerUrl))
assert.ok(host.querySelector('.listing-detail-heading h1'))
await mount(`/marketplace/${id}`,seller)
assert.equal(host.querySelector('.listing-seller img'),null)
assert.ok(revoked.includes(peerUrl))
peerPhoto=undefined
await mount('/marketplace/new');let form=host.querySelector('form');assert.deepEqual(new Set([...form.querySelectorAll('legend')].map(el=>el.textContent)),new Set(['Product photos','Product information','Pricing','Meetup & Payment']));const title=form.querySelector('[name=title]');await value(title,'Textbook bundle');await value(form.querySelector('[name=description]'),'Useful books in good condition.');await value(form.querySelector('[name=price]'),'20');await value(form.querySelector('[name=category]'),'Textbooks');await value(form.querySelector('[name=condition]'),'Good')
const input=form.querySelector('[name=photos]')
const photo=name=>new File(['jpeg'],name,{type:'image/jpeg',lastModified:100})
const choose=async (field,files)=>{
  field.files=files
  await act(async()=>field.dispatchEvent(new Event('change',{bubbles:true})))
  await settle()
}
const captions=()=>[...host.querySelectorAll('.listing-preview-grid figcaption')].map(caption=>caption.textContent)
const photoStatus=()=>host.querySelector('.listing-editor-section [role=status]').textContent
assert.equal(input.multiple,true)
assert.match(photoStatus(),/0\/5/)
await choose(input,[photo('front.jpg')])
assert.deepEqual(captions(),['Cover · front.jpg'])
const originalPreview=host.querySelector('.listing-preview-grid img').src
await choose(input,[photo('side.jpg'),photo('back.jpg')])
assert.deepEqual(captions(),['Cover · front.jpg','side.jpg','back.jpg'])
assert.equal(host.querySelector('.listing-preview-grid img').src,originalPreview)
assert.match(photoStatus(),/3\/5/)
await choose(input,[photo('front.jpg'),photo('detail.jpg'),photo('detail.jpg')])
assert.deepEqual(captions(),['Cover · front.jpg','side.jpg','back.jpg','detail.jpg'])
assert.match(photoStatus(),/4\/5.*Duplicate photos were skipped/)
await choose(input,[photo('label.jpg'),photo('extra.jpg')])
assert.match(host.querySelector('[role=alert]').textContent,/add 1 more photo \(maximum 5\)/)
assert.equal(captions().length,4)
await choose(input,[photo('label.jpg')])
assert.match(photoStatus(),/5\/5/)
await choose(input,[photo('label.jpg')])
assert.equal(host.querySelector('[role=alert]'),null)
assert.match(photoStatus(),/5\/5.*Duplicate photos were skipped/)
await choose(input,[photo('extra.jpg')])
assert.match(host.querySelector('[role=alert]').textContent,/5-photo limit/)
assert.equal(captions().length,5)
await click(button('Remove front.jpg'))
assert.ok(revoked.includes(originalPreview))
assert.deepEqual(captions(),['Cover · side.jpg','back.jpg','detail.jpg','label.jpg'])
await choose(input,[new File(['gif'],'invalid.gif',{type:'image/gif'})])
assert.match(host.querySelector('[role=alert]').textContent,/Choose JPEG, PNG, or WebP/)
assert.equal(captions().length,4)
await choose(input,[photo('extra.jpg')])
assert.match(photoStatus(),/5\/5/)
assert.equal(host.querySelector('[role=alert]'),null)
const unload=new Event('beforeunload',{cancelable:true});window.dispatchEvent(unload);assert.equal(unload.defaultPrevented,true);await click(button('Cancel'));assert.equal(title.value,'Textbook bundle')
await act(async()=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle();assert.equal(calls.filter(c=>c[0]==='create').at(-1)[1],seller);assert.deepEqual(calls.filter(c=>c[0]==='create').at(-1)[3].map(file=>file.name),['side.jpg','back.jpg','detail.jpg','label.jpg','extra.jpg']);assert.match(host.querySelector('.listing-save-progress').textContent,/Uploading photos · 0 of 5/);assert.equal(host.querySelector('progress').max,5);assert.equal(host.querySelector('[type=submit]').disabled,true)
await act(async()=>finishCreate());await settle();assert.ok(host.querySelector('[data-path]').textContent.includes('/marketplace/mine'));assert.ok(revoked.length)
await mount(`/marketplace/${id}/edit`);assert.ok(host.querySelector('[type=file]'));assert.ok(button('Remove saved photo 1'));await value(host.querySelector('[name=title]'),'Updated textbook');await act(async()=>host.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle();assert.equal(calls.filter(c=>c[0]==='update').at(-1)[3].title,'Updated textbook')
fail=true;await mount('/marketplace');assert.ok(host.querySelector('[role=alert]'));assert.ok(!host.textContent.includes('private error'));fail=false
await mount('/marketplace/new');let invalidTitle=host.querySelector('[name=title]');await act(async()=>invalidTitle.dispatchEvent(new Event('invalid',{bubbles:false})));assert.equal(invalidTitle.getAttribute('aria-invalid'),'true');assert.ok(document.getElementById('listing-error-title'));await value(invalidTitle,'Valid title');assert.equal(invalidTitle.getAttribute('aria-invalid'),'false')
const photoField=host.querySelector('[name=photos]');await choose(photoField,Array.from({length:6},(_,index)=>photo(`photo-${index}.jpg`)));assert.match(host.querySelector('[role=alert]').textContent,/maximum 5/);assert.equal(host.querySelector('.listing-preview-grid'),null)
listing={...row,status:'Sold',trade_open:false};await mount('/marketplace/'+id+'/edit');assert.match(host.textContent,/retained as a record of the sale/);assert.equal(host.querySelector('form'),null)
listing={...row,owner_archived_at:'2026-12-01T00:00:00Z',trade_open:false};await mount('/marketplace/'+id+'/edit');assert.match(host.textContent,/Update campus meetup/);assert.equal(host.querySelector('[name=title]'),null);assert.equal(host.querySelector('[type=file]'),null)
listing={...row,moderation_state:'blocked',trade_open:false};await mount('/marketplace/'+id+'/edit');assert.match(host.textContent,/under administrative moderation/);assert.equal(host.querySelector('form'),null)
listing={...row,moderation_state:'blocked',trade_open:false,can_fix_moderated_meetup:true,meetup_policy_version:1,
  meetup_location_id:'disabled-location',meetup_acknowledged:true}
await mount('/marketplace/'+id+'/edit')
assert.match(host.textContent,/listing stays unavailable/)
assert.match(host.textContent,/previous meetup location is no longer approved/)
assert.equal(host.querySelector('[name=meetup_acknowledged]').checked,false)
assert.equal(host.querySelector('[name=title]'),null)
assert.equal(host.querySelector('[type=file]'),null)
await value(host.querySelector('select'),'other')
await value(host.querySelector('[name=meetup_other]'),'Synthetic public campus entrance')
await click(host.querySelector('[name=meetup_custom_declared]'))
await click(host.querySelector('[name=meetup_acknowledged]'))
await act(async()=>host.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})))
await settle()
assert.deepEqual(calls.filter(c=>c[0]==='update').at(-1)[3],{meetup_location_id:null,
  meetup_other:'Synthetic public campus entrance',meetup_instructions:null,meetup_acknowledged:true,meetup_custom_declared:true})
listing={...row,historical_snapshot:true,trade_open:false,status:'Sold'};await mount('/marketplace/'+id,'buyer');assert.match(host.textContent,/retained when your conversation opened/)
let reportCall
globalThis.__marketReport=async(name,args)=>{reportCall={name,args};throw {code:'PT409',message:'You already reported this content.'}}
await click(button('Report listing'))
await value(host.querySelector('dialog select'),'Suspicious Payment Request')
await value(host.querySelector('dialog textarea'),'Synthetic explanation')
await act(async()=>host.querySelector('dialog form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle()
assert.equal(reportCall.name,'submit_moderation_report')
assert.equal(reportCall.args.p_kind,'listing')
assert.equal(reportCall.args.p_scope,id)
assert.equal(reportCall.args.p_reason,'Suspicious Payment Request')
assert.match(host.querySelector('dialog [role=alert]').textContent,/already reported/)
await act(async()=>root.unmount());await window.happyDOM.abort()
// Real API code against a transport mock: preserve seller projection and owner filters.
let verified=true;const queryCalls=[]
globalThis.__marketContract={storage:{from(){return {}}},auth:{async getUser(){return {data:{user:{id:seller,email:'student@sd.taylors.edu.my',email_confirmed_at:verified?'confirmed':null}},error:null}}},rpc(name,args){if(name==='edit_marketplace_listing'){queryCalls.push(['edit-rpc',args]);return Promise.resolve({data:row,error:null})}if(name==='marketplace_listing_action'){queryCalls.push(['listing-action',args]);return Promise.resolve({data:id,error:null})}if(name==='browse_marketplace_listings'){queryCalls.push(['browse-rpc',args]);return {async abortSignal(){return {data:[],error:null}}}}assert.equal(name,'get_marketplace_sellers_for_listings');assert.deepEqual(args,{p_listings:[id]});return {async abortSignal(){return {data:[{id:seller,full_name:' Student Seller ',university:"Taylor's University",email:'never expose'}],error:null}}}},from(name){assert.equal(name,'marketplace_listings');const query={};for(const method of ['select','eq','ilike','order','range','update','delete'])query[method]=(...args)=>{queryCalls.push([method,...args]);return query};query.single=async()=>({data:{...row,image_paths:[]},error:null});query.abortSignal=async()=>({data:[],error:null});return query}}
const apiCompile=frontendLoader({'/lib/supabase.ts':'export const supabase=globalThis.__marketContract'})
const actual=await import(await apiCompile('src/marketplace/marketplaceApi.ts'))
const signal=new AbortController().signal
assert.deepEqual(await actual.getMarketplaceSellers([id,id],signal),[{id:seller,fullName:'Student Seller',university:"Taylor's University"}])
await actual.browseListings({search:'Book',category:'Textbooks',sort:'low',page:2},signal);assert.deepEqual(queryCalls.at(-1),['browse-rpc',{p_search:'Book',p_category:'Textbooks',p_sort:'low',p_location:null,p_offset:48}])
assert.equal((await actual.getSeller(id,seller,signal)).id,seller)
assert.deepEqual(await actual.getMarketplaceSellers(['invalid'],signal),[])
queryCalls.length=0;await actual.updateListing(seller,row,{title:'Revised title'});assert.deepEqual(queryCalls,[['edit-rpc',{p_id:id,p_revision:listingRevision,p_patch:{title:'Revised title'}}]]);queryCalls.length=0;verified=false;await assert.rejects(actual.updateListing(seller,row,{title:'Revised title'}),/verify your student session/);await assert.rejects(actual.listingAction(seller,row,'archive'),/verify your student session/);assert.equal(queryCalls.length,0)

const uploads=[]
let mutationResult, createPayload, uploadFailure
const marketContract=globalThis.__marketContract
marketContract.storage.from=()=>({
  async upload(path,_file,options){uploads.push({path,options});return {error:uploadFailure}},
  async remove(){assert.fail('The browser must not remove Marketplace objects')},
})
const fromMarketplace=marketContract.from
marketContract.from=name=>{
  const query=fromMarketplace(name)
  query.insert=payload=>{createPayload=payload;return query}
  query.single=async()=>mutationResult
  return query
}
const hardenedCompile=frontendLoader({
  '/lib/supabase.ts':'export const supabase=globalThis.__marketContract',
  '/profile/studentProfile.ts':'export async function loadStudentProfile(id){return {id}}',
})
const hardened=await import(await hardenedCompile('src/marketplace/marketplaceApi.ts'))
const fields={title:'Lab workbook',description:'Useful workbook',price:12,is_negotiable:false,category:'Textbooks',item_condition:'Good'}
mutationResult={data:{id},error:null,status:201}
assert.equal(await hardened.createListing(seller,fields,[photo('cover.jpg')]),id)
assert.equal(Object.hasOwn(createPayload,'status'),false)
assert.deepEqual(createPayload.image_paths,[uploads[0].path])
assert.equal(uploads[0].options.upsert,false)
mutationResult={data:null,error:{code:'PGRST116'},status:503}
await assert.rejects(hardened.createListing(seller,fields,[photo('cover.jpg')]),/Check My Listings/)
uploadFailure={statusCode:'409'}
await assert.rejects(hardened.createListing(seller,fields,[photo('cover.jpg')]),/Could not upload/)
verified=true
mutationResult={data:{id},error:null,status:200}
assert.equal(await hardened.listingAction(seller,row,'archive'),id)
assert.equal(queryCalls.at(-1)[1].p_action,'archive')
assert.equal(queryCalls.at(-1)[1].p_revision,listingRevision)
assert.equal(queryCalls.some(call=>call[0]==='delete'),false)
console.log('PASS Marketplace browse/search keyboard/filter/paging, seller display, owner controls, Sold/archive confirmation, create/edit/photo previews, dirty cancel/reload, errors and privacy (mocked APIs)')
