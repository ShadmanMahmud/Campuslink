import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Window} from 'happy-dom'
import React,{act} from 'react'
import {MemoryRouter,Routes,Route} from 'react-router-dom'
import {frontendLoader} from './helpers/frontendLoader.mjs'
const window=new Window({url:'http://localhost'})
for(const name of ['window','document','HTMLElement','Event','MouseEvent'])Object.defineProperty(globalThis,name,{value:name==='window'?window:window[name],configurable:true})
globalThis.IS_REACT_ACT_ENVIRONMENT=true
const {createRoot}=await import('react-dom/client')
const compile=frontendLoader({'/clubs/clubCommunicationApi.ts':'export const useClubMemberNavigation=()=>false;','/clubs/clubsApi.ts':"export async function getClub(){return {name:'Science Club'}}"})
const {default:Navigation}=await import(await compile('src/clubs/ClubActivityNavigation.tsx'))
const {individualClubId}=await import(await compile('src/clubs/clubRoute.ts'))
const club='11111111-1111-4111-8111-111111111111'
const host=document.createElement('div');document.body.append(host);let root
for(const suffix of ['','/about','/events','/posts','/event-proposals','/officers','/event-plans/plan/arrangements']){
 if(root)await act(async()=>root.unmount());root=createRoot(host)
 await act(async()=>root.render(React.createElement(MemoryRouter,{initialEntries:[`/clubs/${club}${suffix}`]},React.createElement(Navigation))))
 await act(async()=>{await new Promise(r=>setImmediate(r))})
 const links=[...host.querySelectorAll('nav[aria-label="Club sections"] a')]
 assert.deepEqual(links.map(a=>a.textContent),['Club Home','Announcements','Events','About'])
 assert.deepEqual(links.map(a=>a.getAttribute('href')),[`/clubs/${club}`,`/clubs/${club}/posts`,`/clubs/${club}/events`,`/clubs/${club}/about`])
 assert.equal(host.querySelector('nav[aria-label="Breadcrumb"]').textContent.includes('Science Club'),suffix !== '' && suffix !== '/about')
 assert.ok(!host.textContent.includes('Event Proposal'))
}
for(const path of ['/clubs','/clubs/mine','/clubs/events','/clubs/admin','/clubs/invitations'])assert.equal(individualClubId(path),null)
await act(async()=>root.unmount())
globalThis.__clubUiReact=React
let allowed=true
 globalThis.__clubUiRead=async()=>allowed?{id:club,name:'Science Club',description:'Club description',status:'active',leader_id:'leader',leaderName:'Club Leader Name',created_at:'2026-11-01T00:00:00Z'}:null
const homeCompile=frontendLoader({
 '/lib/supabase.ts':"export const supabase={rpc(){return {abortSignal(){return this},then(a){return Promise.resolve({data:null,error:{code:'42501'}}).then(a)}}}}",
 '/clubs/clubsApi.ts':`export const clubsPageSize=10;export const getClub=(...args)=>globalThis.__clubUiRead(...args);${['dismissClubApplication','getActiveClubs','getClubInactiveNotice','getLedClubs','getMyApplications','submitClubApplication','withdrawClubApplication'].map(n=>'export async function '+n+'(){return []}').join('')}`,
 '/clubs/ClubMembership.tsx':`export function JoinedClubs(){return null}export function ClubMembership(){return globalThis.__clubUiReact.createElement('p',null,'Authorized membership tools')}`,
 '/clubs/ClubPosts.tsx':`export function PostsFeed(){return globalThis.__clubUiReact.createElement('p',null,'Authorized announcement feed')}`,
 '/clubs/events/EventDiscoveryPage.tsx':`export default function Discovery(){return globalThis.__clubUiReact.createElement('p',null,'Authorized Event discovery')}`,
})
const {ClubDetails}=await import(await homeCompile('src/clubs/ClubStudentPages.tsx'))
async function clubPage(about=false,user='student'){
 root=createRoot(host)
 await act(async()=>root.render(React.createElement(MemoryRouter,{initialEntries:[`/clubs/${club}`]},React.createElement(Routes,null,React.createElement(Route,{path:'/clubs/:clubId',element:React.createElement(ClubDetails,{userId:user,about})})))))
 await act(async()=>{await new Promise(r=>setImmediate(r))})
}
await clubPage();assert.ok(host.textContent.includes('Authorized Event discovery'));assert.ok(host.textContent.includes('Authorized announcement feed'));assert.ok(!host.textContent.includes('Authorized membership tools'));await act(async()=>root.unmount())
await clubPage(true);assert.ok(host.textContent.includes('Authorized membership tools'));assert.ok(host.textContent.includes('Club Leader Name'));assert.ok(!host.textContent.includes('Authorized announcement feed'));await act(async()=>root.unmount())
allowed=false;await clubPage(false,'another-student');assert.ok(!host.textContent.includes('Club description'));assert.ok(!host.textContent.includes('Authorized announcement feed'));await act(async()=>root.unmount())
const detail=await readFile('src/clubs/ClubStudentPages.tsx','utf8')
assert.ok(detail.includes('!about &&'));assert.ok(detail.includes('<EventDiscoveryPage'));assert.ok(detail.includes('<PostsFeed embedded'))
const membership=await readFile('src/clubs/ClubMembership.tsx','utf8')
assert.ok(membership.includes('term.expires_at'));assert.ok(membership.includes('permissions?.can_post'))
const form=await readFile('src/clubs/events/ArrangementForm.tsx','utf8')
assert.ok(form.includes('Search venues'));assert.ok(form.includes('No university venues are loaded'))
assert.ok(form.includes('step="60"'));assert.ok(!form.includes('step="0.001"'))
console.log('PASS Club breadcrumb, Home/About routes, global separation, authorized feed reuse, membership dates, venue and minute input structure')
