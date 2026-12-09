import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import React,{act,useState}from'react'
import{Window}from'happy-dom'
import{MemoryRouter,Routes,Route,useLocation}from'react-router-dom'
import{frontendLoader}from'./helpers/frontendLoader.mjs'
const window=new Window({url:'http://localhost'})
for(const k of ['window','document','HTMLElement','HTMLInputElement','HTMLTextAreaElement','Event','MouseEvent','KeyboardEvent','CustomEvent'])Object.defineProperty(globalThis,k,{value:k==='window'?window:window[k],configurable:true})
globalThis.IS_REACT_ACT_ENVIRONMENT=true
const{createRoot}=await import('react-dom/client')
const club='11111111-1111-4111-8111-111111111111',post='22222222-2222-4222-8222-222222222222',comment='33333333-3333-4333-8333-333333333333',at='2026-11-29T02:00:00Z'
let reaction=null,comments=[],engage=true,canEdit=true,canDelete=true,hidden=false,failComment=false,confirms=true,enhanced=true
const calls=[];window.confirm=()=>confirms
const row=()=>({post_id:post,club_id:club,club_name:'Example Club',author_name:'Post Author',title:'Creative campus',body:'Bring your ideas.\nDetails at https://taylors.edu.my',visibility:'public',created_at:at,updated_at:at,is_edited:false,version:1,like_count:reaction==='like'?1:0,comment_count:comments.length,liked_by_me:reaction==='like'})
globalThis.__activityClient={rpc(name,args){calls.push({name,args});return{abortSignal(){return this},then(a,b){return(async()=>{
 if(name==='get_public_club_posts')return{data:hidden?[]:[row()],error:null}
 if(name==='get_club_post')return{data:hidden?[]:[row()],error:null}
 if(name==='get_club_post_interactions'){if(hidden)return{data:null,error:{code:'42501'}};if(!enhanced)return{data:null,error:{code:'PGRST202'}};return{data:{comments_enabled:true,can_engage:engage,like_count:reaction==='like'?1:0,dislike_count:reaction==='dislike'?1:0,comment_count:comments.length,reaction},error:null}}
 if(name==='set_club_post_reaction'){assert.ok(engage);reaction=args.p_reaction;return{data:null,error:null}}
 if(name==='get_club_post_actions')return{data:[{post_id:post,can_edit:canEdit,can_delete:canDelete,can_engage:engage}],error:null}
 if(name==='get_club_post_thread')return{data:args.p_parent_comment_id?[]:comments,error:null}
 if(name==='get_club_post_comments')return{data:comments,error:null}
 if(name==='get_club_comment_actions')return{data:comments.map(c=>({comment_id:c.comment_id,can_delete:c.can_delete})),error:null}
 if(name==='comment_on_club_post'){if(failComment)return{data:null,error:{code:'NETWORK'}};assert.ok(engage);comments.push({comment_id:comment,author_name:'Student',body:args.p_body,created_at:at,can_delete:true});return{data:comment,error:null}}
 if(name==='delete_club_post_comment'){assert.equal(args.p_comment_id,comment);comments=[];return{data:null,error:null}}
 if(name==='delete_club_post'){hidden=true;return{data:null,error:null}}
 if(name==='get_club_post_images'||name==='get_club_post_image_cleanup')return{data:[],error:null}
 throw Error(name)
 })().then(a,b)}}}}
const compile=frontendLoader({'/lib/supabase.ts':'export const supabase=globalThis.__activityClient'})
const{PostsFeed,PostDetails}=await import(await compile('src/clubs/ClubPosts.tsx'))
const{default:AuthoredActions}=await import(await compile('src/clubs/AuthoredPostActions.tsx'))
const{CompactSearch,CompactPages,IconButton,CompactToolbar}=await import(await compile('src/clubs/ActivityControls.tsx'))
const host=document.createElement('div');document.body.append(host);let root
const button=label=>[...host.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')??b.textContent)===label)
async function settle(){for(let i=0;i<6;i++)await act(async()=>new Promise(r=>setImmediate(r)))}
async function mount(child,path='/events/announcements'){if(root)await act(async()=>root.unmount());root=createRoot(host);await act(async()=>root.render(React.createElement(MemoryRouter,{initialEntries:[path]},child)));await settle();await act(async()=>new Promise(r=>setTimeout(r,300)));await settle()}
async function click(label){const b=button(label);assert.ok(b,label);assert.ok(!b.disabled,label);await act(async()=>b.click());await settle()}
async function input(el,value){await act(async()=>{Object.getOwnPropertyDescriptor(el.tagName==='TEXTAREA'?window.HTMLTextAreaElement.prototype:window.HTMLInputElement.prototype,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}))});await settle()}
function Controls(){const[value,change]=useState(''),[page,setPage]=useState(0);return React.createElement('div',null,React.createElement(CompactSearch,{label:'Search titles',value,change}),React.createElement(CompactPages,{page,more:page===0,change:setPage}),React.createElement('output',null,value))}
await mount(React.createElement(Controls));assert.equal(host.querySelector('input'),null);await click('Search titles');let search=host.querySelector('input');assert.equal(document.activeElement,search);await input(search,'campus');await act(async()=>search.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));assert.equal(host.querySelector('input'),null);assert.equal(document.activeElement,button('Search titles'));assert.ok(host.textContent.includes('Search filter active: campus'));await click('Search titles');assert.equal(host.querySelector('input').value,'campus');await click('Clear search');assert.equal(host.querySelector('input').value,'');await click('Close search');await click('Next');assert.equal(button('Next').disabled,true);assert.equal(button('Previous').disabled,false)
await mount(React.createElement(CompactPages,{page:0,more:false,change(){}}));assert.equal(host.querySelector('nav'),null)
const tokenCss=await readFile('src/ui/tokens.css','utf8'),controlCss=await readFile('src/ui/controls.css','utf8')
assert.ok(/--cl-control-height:\s*34px/.test(tokenCss));assert.ok(/--cl-touch-target:\s*44px/.test(tokenCss));assert.ok(/--cl-icon-size:\s*18px/.test(tokenCss));assert.ok(!/^\s*(button|input|select|body|main)\s*[{,]/m.test(controlCss));assert.ok(controlCss.includes('.event-student-page .cl-toolbar .cl-icon-button'));assert.ok(controlCss.includes(':focus-visible'));assert.ok(controlCss.includes('@media (max-width:40rem)'))
// Batch 1: compatible exports, disabled actions, busy pagination and toolbar semantics.
const shared=await import(await compile('src/ui/CompactControls.tsx'))
assert.equal(shared.IconButton,IconButton);assert.equal(shared.CompactSearch,CompactSearch);assert.equal(shared.CompactPages,CompactPages)
let presses=0
await mount(React.createElement(CompactToolbar,{'aria-label':'Pilot controls'},React.createElement(IconButton,{label:'Refresh pilot',disabled:true,onClick(){presses++}},'R')))
assert.ok(host.querySelector('.cl-toolbar[aria-label="Pilot controls"]'));assert.ok(button('Refresh pilot').classList.contains('cl-icon-button'));assert.equal(button('Refresh pilot').title,'Refresh pilot');await act(async()=>button('Refresh pilot').click());assert.equal(presses,0)
await mount(React.createElement(CompactPages,{page:1,more:true,busy:true,change(){presses++}}));assert.equal(button('Previous').disabled,true);assert.equal(button('Next').disabled,true)
await mount(React.createElement(CompactPages,{page:1,more:false,change(){}}));assert.equal(button('Previous').disabled,false);assert.equal(button('Next').disabled,true)
function Path(){return React.createElement('output',{'data-path':true},useLocation().pathname)}
await mount(React.createElement(React.Fragment,null,React.createElement(Path),React.createElement(AuthoredActions,{clubId:club,postId:post,canEdit:true,busy:false,remove(){}})))
await act(async()=>host.querySelector('summary').click());await click('Edit Post');assert.equal(host.querySelector('[data-path]').textContent,`/clubs/${club}/posts/${post}`)
await mount(React.createElement(AuthoredActions,{clubId:club,postId:post,canEdit:false,busy:true,remove(){throw Error('Busy delete must not run')}}));assert.ok(!button('Edit Post'));assert.equal(button('Delete Post').disabled,true)
const feed=()=>React.createElement(React.Fragment,null,React.createElement(Path),React.createElement(PostsFeed,{events:true,embedded:true}))
await mount(feed());assert.equal(host.querySelector('a[href$="/posts/'+post+'"]').getAttribute('href'),`/clubs/${club}/posts/${post}`);assert.ok(!host.textContent.includes('Open post'));assert.equal(calls.filter(c=>c.name==='get_club_post_thread').length,0);assert.ok(host.querySelector('a[href="https://taylors.edu.my/"][rel="noopener noreferrer"]'));assert.ok(!host.querySelector('.activity-pages'))
await click('Like');assert.equal(reaction,'like');assert.equal(button('Like').getAttribute('aria-pressed'),'true');await click('Dislike');assert.equal(reaction,'dislike');assert.equal(button('Dislike').getAttribute('aria-pressed'),'true');await click('Dislike');assert.equal(reaction,null);assert.equal(host.querySelector('[data-path]').textContent,'/events/announcements')
assert.equal(host.querySelector('textarea').parentElement.parentElement.parentElement.hidden,true);await click('Comment');assert.equal(button('Comment').getAttribute('aria-expanded'),'true');let composer=host.querySelector('textarea');assert.equal(document.activeElement,composer);assert.equal(button('Post Comment').disabled,true);await input(composer,'A feed comment');await click('Post Comment');assert.equal(comments.length,1);assert.equal(composer.value,'');assert.equal(host.querySelector('button[aria-label="Comment"] .activity-count').textContent,'1');assert.equal(calls.filter(c=>c.name==='get_club_post_thread').length,0);assert.equal(host.querySelector('[data-path]').textContent,'/events/announcements')
await input(composer,'Keep this draft');await click('Comment');assert.equal(button('Comment').getAttribute('aria-expanded'),'false');await click('Comment');assert.equal(host.querySelector('textarea').value,'Keep this draft');assert.ok(host.querySelector('a[href$="#comments"]'));failComment=true;await click('Post Comment');assert.equal(composer.value,'Keep this draft');assert.ok(host.querySelector('[role="alert"]'));assert.equal(button('Post Comment').disabled,true);const writes=calls.filter(c=>c.name==='comment_on_club_post').length;await act(async()=>window.dispatchEvent(new Event('focus')));await settle();assert.equal(host.querySelector('textarea').value,'Keep this draft');assert.equal(calls.filter(c=>c.name==='comment_on_club_post').length,writes);failComment=false;await click('Reload interactions');assert.equal(host.querySelector('textarea').value,'Keep this draft')
engage=false;await act(async()=>window.dispatchEvent(new Event('focus')));await settle();assert.equal(host.querySelector('textarea'),null);assert.equal(button('Like').disabled,true);assert.ok(host.querySelector('a[href$="#comments"]'),'Read-only students retain full discussion navigation');engage=true
const detail=()=>React.createElement(Routes,null,React.createElement(Route,{path:'/clubs/:clubId/posts/:postId',element:React.createElement(PostDetails)}))
await mount(detail(),`/clubs/${club}/posts/${post}#comments`);assert.ok(host.querySelector('summary[aria-label="More options"]'));assert.equal(host.querySelectorAll('nav[aria-label="Comment pages"]').length,0);assert.ok(host.textContent.includes('A feed comment'));assert.equal(host.querySelectorAll('button[aria-label="Delete comment"]').length,1)
confirms=false;await click('Delete comment');assert.equal(comments.length,1);confirms=true;await click('Delete comment');assert.equal(comments.length,0);assert.ok(host.textContent.includes('No comments yet.'))
await act(async()=>host.querySelector('summary').click());assert.equal(host.querySelector('details').open,true);await act(async()=>host.querySelector('summary').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));assert.equal(host.querySelector('details').open,false)
canEdit=false;canDelete=true;await mount(detail(),`/clubs/${club}/posts/${post}`);assert.ok(!button('Edit Post'));assert.ok(button('Delete Post'));confirms=false;await act(async()=>host.querySelector('summary').click());await click('Delete Post');assert.equal(hidden,false);confirms=true;await act(async()=>host.querySelector('summary').click());await click('Delete Post');assert.equal(hidden,true);assert.ok(host.textContent.includes('no longer have access'));assert.equal(host.querySelector('.post-body'),null)
hidden=false;enhanced=false;await mount(feed());assert.ok(!button('Dislike'));assert.ok(host.textContent.includes('Dislikes and replies are unavailable'));hidden=true;await act(async()=>window.dispatchEvent(new Event('focus')));await settle();await act(async()=>new Promise(r=>setTimeout(r,310)));await settle();assert.ok(!host.textContent.includes('Creative campus'));assert.equal(host.querySelector('textarea'),null)
await act(async()=>root.unmount());window.happyDOM.abort()
console.log('PASS compact search/focus/filter retention, paging, social feed links, real reaction contracts, inline comments/counts, draft persistence, permissions, menus, deletion confirmation and hidden content clearing (mocked APIs)')
