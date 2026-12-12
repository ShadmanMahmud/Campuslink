import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, GraduationCap, Mail, ShoppingBag, UsersRound } from 'lucide-react'
import { loadStudentProfileName } from './studentProfile'
import { discoverEvents, getMyEvents, getMyEventInvitations } from '../clubs/events/eventParticipationApi'
import { getEventNotifications } from '../clubs/events/eventLifecycleApi'
import { eventLink, statusLabels } from '../clubs/events/studentEventPresentation'
import { getInvitations } from '../clubs/invitationsApi'
import { getOfficerAppointments } from '../clubs/officersApi'
import { getLeadershipInvitations } from '../clubs/leadershipInvitationsApi'
import { getMyTerms } from '../clubs/membershipApi'
import { loadPosts } from '../clubs/postsApi'
import useEventRead from '../clubs/events/useEventRead'
import { EventPhotos } from '../clubs/events/EventPhotos'
import { EditorialHeader, VisualCard } from '../ui/EditorialLayout'
import { EditorialMedia, VisualAvatar } from '../ui/VisualMedia'
import { ResultState } from '../ui/InteractionControls'
import { listAnnouncements } from '../announcements/universityAnnouncementsApi'
import { listForumQuestions } from '../forums/forumApi'
import { browseListings, safePhotoPaths } from '../marketplace/marketplaceApi'
import ListingPhoto from '../marketplace/ListingPhoto'
import { formatPrice } from '../marketplace/listing'
import './student-home.css'

const zone = 'Asia/Kuala_Lumpur'
const schedule = new Intl.DateTimeFormat('en-MY',{timeZone:zone,dateStyle:'medium',timeStyle:'short'})
const page={limit:12}
const stamp=(value:string)=>schedule.format(new Date(value))
const shortcutItems=[
  {to:'/marketplace',label:'Marketplace',Icon:ShoppingBag},{to:'/clubs',label:'Clubs & Societies',Icon:UsersRound},
  {to:'/events',label:'Campus Activity',Icon:CalendarDays},{to:'/academic-forums',label:'Academic Forums',Icon:GraduationCap},
]
type Entry={id:string;to:string;title:string;description?:ReactNode;meta?:string;image?:ReactNode}
type Invitation=Entry&{expires:number}
type Read<T>={data?:T;error?:string}|undefined

function Entries({rows,images=false}:{rows:Entry[];images?:boolean}) {
  return <ul className={images?'home-activity-items home-with-media':'home-activity-items'}>{rows.map(row=>
    <li key={row.id}><Link to={row.to}>
      {row.image}
      <span className="home-activity-copy">{row.meta&&<small>{row.meta}</small>}<strong>{row.title}</strong>
        {row.description&&<span>{row.description}</span>}</span>
    </Link></li>)}</ul>
}
function Activity({title,rows,images,wide=false,link,lane}:{title:string;rows:Entry[];images?:boolean;wide?:boolean;link?:string;lane?:'main'|'side'}) {
  if(!rows.length) return null
  const content = <VisualCard title={title} wide={wide}>
    <Entries rows={rows} images={images} />
    {link && <Link className="cl-button" data-variant="ghost" to={link}>View all</Link>}
  </VisualCard>
  return lane ? <div className={'home-lane-'+lane}>{content}</div> : content
}
function HomeReadState({reads,retry}:{reads:Read<unknown>[];retry:()=>void}) {
  return <>{reads.some(result=>result?.error) &&
    <ResultState kind="error" className="student-home-state" retry={retry}>Some campus activity could not be loaded.</ResultState>}
    {reads.some(result=>!result)&&<span role="status" className="activity-sr-only">Loading campus activity…</span>}</>
}

export default function StudentHome({userId}:{userId:string}) {
  const [revision,refresh]=useState(0)
  const [now,setNow]=useState(()=>new Date())
  const nameLoad=useCallback((signal:AbortSignal)=>loadStudentProfileName(userId,signal),[userId])
  const clubInviteLoad=useCallback((signal:AbortSignal)=>getInvitations(userId,0,signal),[userId])
  const name=useEventRead(userId,nameLoad,revision,0,true)
  const registered=useEventRead(userId,confirmed,revision,0,true)
  const eventInvites=useEventRead(userId,invited,revision,0,true)
  const clubInvites=useEventRead(userId,clubInviteLoad,revision,0,true)
  const officerInvites=useEventRead(userId,officerAppointments,revision,0,true)
  const leaderInvites=useEventRead(userId,leadership,revision,0,true)
  const updates=useEventRead(userId,notifications,revision,0,true)
  const ongoing=useEventRead(userId,happeningNow,revision,0,true)
  const upcoming=useEventRead(userId,upcomingEvents,revision,0,true)
  const university=useEventRead(userId,announcements,revision,0,true)
  const posts=useEventRead(userId,clubPosts,revision,0,true)
  const forum=useEventRead(userId,recentQuestions,revision,0,true)
  const marketplace=useEventRead(userId,recentListings,revision,0,true)
  useEffect(()=>{
    function revalidate() {if(!document.hidden) {setNow(new Date());refresh(value=>value+1)}}
    const timer=window.setInterval(revalidate,60_000)
    window.addEventListener('focus',revalidate)
    document.addEventListener('visibilitychange',revalidate)
    return ()=>{window.clearInterval(timer);window.removeEventListener('focus',revalidate);document.removeEventListener('visibilitychange',revalidate)}
  },[])
  const hour=Number(new Intl.DateTimeFormat('en',{timeZone:zone,hour:'2-digit',hourCycle:'h23'}).format(now))
  const first=name?.data?.trim().split(/\s+/)[0]
  const greeting='Good '+(hour<12?'morning':hour<18?'afternoon':'evening')+(first?', '+first:'')
  const attention:Invitation[]=[]
  for(const invite of eventInvites?.data??[]) if(invite.can_respond&&Date.parse(invite.expires_at)>now.getTime()) attention.push({
    id:invite.invitation_id,to:'/clubs/invitations#event-invitations',title:invite.event.title,meta:'Event invitation',description:'Respond by '+stamp(invite.expires_at),expires:Date.parse(invite.expires_at),
  })
  for(const invite of clubInvites?.data?.invitations??[]) if(invite.status==='pending'&&invite.clubs?.status==='active'&&Date.parse(invite.expires_at)>now.getTime()) attention.push({
    id:invite.id,to:'/clubs/invitations#club-invitations',title:invite.clubs.name,meta:'Membership invitation',description:'Respond by '+stamp(invite.expires_at),expires:Date.parse(invite.expires_at),
  })
  for(const invite of leaderInvites?.data??[]) if(invite.status==='pending'&&Date.parse(invite.expires_at)>now.getTime()) attention.push({
    id:invite.invitation_id,to:'/clubs/invitations#leadership-invitations',title:invite.club_name,meta:'Leadership invitation',description:'Respond by '+stamp(invite.expires_at),expires:Date.parse(invite.expires_at),
  })
  for(const invite of officerInvites?.data??[]) if(invite.status==='pending') attention.push({
    id:invite.appointment_id,to:'/clubs/invitations#officer-invitations',title:invite.club_name,
    meta:'Officer invitation',description:invite.title,expires:Number.POSITIVE_INFINITY,
  })
  const myUpdates=new Map<string,Entry>()
  for(const update of (updates?.data??[]).toSorted((a,b)=>Date.parse(b.effective_at)-Date.parse(a.effective_at))) {
    const event=update.event
    const key=event.current_status_unavailable?update.notification_id:event.event_id
    if(myUpdates.has(key))continue
    myUpdates.set(key,{id:update.notification_id,title:event.title,
      to:event.current_status_unavailable?'/clubs/event-updates':eventLink(event),
      meta:stamp(update.effective_at),description:update.notice})
  }
  const upcomingRows=new Map<string,Entry>()
  for(const {registration_status,event} of registered?.data??[]) if(registration_status==='confirmed'&&event.status==='active'&&
    !event.historical_details_unavailable&&!event.essential_only&&event.club_status==='active'&&Date.parse(event.starts_at)>now.getTime()) {
    upcomingRows.set(event.event_id,eventEntry(event,'Confirmed · '))
  }
  for(const event of upcoming?.data??[]) if(event.effective_status==='active'&&Date.parse(event.starts_at)>Date.parse(event.server_now)&&!upcomingRows.has(event.event_id)) {
    upcomingRows.set(event.event_id,eventEntry(event))
  }
  const ongoingRows=(ongoing?.data??[]).filter(event=>event.effective_status==='started').slice(0,3).map(event=>eventEntry(event,statusLabels.started+' · '))
  const officialRows=(university?.data??[]).map(row=>({id:row.id,to:'/announcements/'+row.id,title:row.title,meta:'University Administration · '+stamp(row.published_at??row.created_at),description:row.body}))
  const clubRows=(posts?.data??[]).map(post=>({id:post.post_id,to:'/clubs/'+post.club_id+'/posts/'+post.post_id,title:post.title,meta:post.club_name+' · '+stamp(post.created_at),description:post.body}))
  const forumRows=(forum?.data??[]).slice(0,3).map(row=>({id:row.id,to:'/academic-forums/question/'+row.id,title:row.title,meta:row.moduleCode,
    description:<span className="home-forum-author"><VisualAvatar name={row.author} />{row.author} · {stamp(row.date)} · {row.replyCount} {row.replyCount===1?'reply':'replies'}</span>}))
  const marketRows=(marketplace?.data?.items??[]).flatMap(row=>{
    const path=safePhotoPaths(row.seller_id,row.image_paths)[0]
    return path?[{id:row.id,title:row.title,to:'/marketplace/'+row.id,description:formatPrice(row.price),image:<ListingPhoto path={path} alt="" />}]:[]
  }).slice(0,3)
  const nextEvents=[...upcomingRows.values()].slice(0,3)
  const left=ongoingRows.length>0||clubRows.length>0
  const right=officialRows.length>0||nextEvents.length>0||forumRows.length>0
  return <main className="container student-home dynamic-home">
    <EditorialHeader title={greeting} supporting="See what’s happening around campus." metadata={now.toLocaleDateString('en-MY',{timeZone:zone,dateStyle:'full'})} media={<EditorialMedia />} />
    {attention.length>0&&<VisualCard wide title="Requires your attention" icon={<Mail size={18} aria-hidden="true" />}>
      <Entries rows={attention.toSorted((a,b)=>a.expires-b.expires).slice(0,5)} />
    </VisualCard>}
    <Activity title="My Event updates" rows={[...myUpdates.values()].slice(0,3)} wide link="/clubs/event-updates" />
    <HomeReadState reads={[registered,eventInvites,clubInvites,leaderInvites,officerInvites,updates,ongoing,upcoming,university,posts,forum,marketplace]} retry={()=>refresh(value=>value+1)} />
    <div className="home-activity-layout" data-columns={left&&right}>
      <Activity title="Happening now" rows={ongoingRows} images lane="main" />
      <Activity title="Official announcements" rows={officialRows} link="/announcements" lane="side" />
      <Activity title="From your clubs" rows={clubRows} lane="main" />
      <Activity title="Upcoming Events" rows={nextEvents} images lane="side" />
      <Activity title="Academic Forums" rows={forumRows} lane="side" />
    </div>
    <Activity title="Marketplace" rows={marketRows} wide images />
    <nav aria-label="Campus discovery" className="home-shortcuts">{shortcutItems.map(({to,label,Icon})=>
      <Link key={to} className="cl-button" data-variant="ghost" to={to}><Icon size={17} aria-hidden="true" />{label}</Link>)}</nav>
  </main>
}

function eventEntry(event:{event_id:string;club_id:string;title:string;club_name:string;location:string;starts_at:string},prefix=''):Entry {
  return {id:event.event_id,to:'/clubs/'+event.club_id+'/events/'+event.event_id,title:event.title,meta:prefix+stamp(event.starts_at),
    description:event.club_name+' · '+event.location,image:<EventPhotos eventId={event.event_id} coverOnly editorial omitEmpty />}
}
const confirmed=(signal:AbortSignal)=>getMyEvents(page,signal)
const invited=(signal:AbortSignal)=>getMyEventInvitations(page,signal)
const officerAppointments=(signal:AbortSignal)=>getOfficerAppointments(0,signal)
const leadership=(signal:AbortSignal)=>getLeadershipInvitations(0,signal)
const notifications=(signal:AbortSignal)=>getEventNotifications(page,signal)
const happeningNow=(signal:AbortSignal)=>discoverEvents({period:'started'},page,signal)
const upcomingEvents=(signal:AbortSignal)=>discoverEvents({period:'upcoming'},page,signal)
const announcements=(signal:AbortSignal)=>listAnnouncements(signal,false,3)
const recentQuestions=(signal:AbortSignal)=>listForumQuestions(false,{tab:'all',search:'',module:'',course:'',status:'active',sort:'recent'},0,signal)
const recentListings=(signal:AbortSignal)=>browseListings({page:0,status:'Available'},signal)
async function clubPosts(signal:AbortSignal) {
  const membership=await getMyTerms(0,false,signal)
  const ids=[...new Set(membership.terms.filter(term=>term.clubs?.status==='active'
    && Date.parse(term.started_at)<=membership.asOf && (!term.expires_at || Date.parse(term.expires_at)>membership.asOf)
    && (!term.ended_at || Date.parse(term.ended_at)>membership.asOf)).map(term=>term.club_id))].slice(0,3)
  const joined=await Promise.all(ids.map(id=>loadPosts(id,0,signal)))
  return joined.flat().toSorted((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)).slice(0,3)
}
