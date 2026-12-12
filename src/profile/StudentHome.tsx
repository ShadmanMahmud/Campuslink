import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock, CalendarDays, CircleAlert, GraduationCap, Megaphone, Radio, Mail, ShoppingBag, UsersRound } from 'lucide-react'
import { loadStudentProfileName } from './studentProfile'
import { discoverEvents, getMyEvents, getMyEventInvitations } from '../clubs/events/eventParticipationApi'
import { getLatestEventNotifications } from '../clubs/events/eventLifecycleApi'
import { statusLabels } from '../clubs/events/studentEventPresentation'
import { getInvitations } from '../clubs/invitationsApi'
import { getOfficerAppointments } from '../clubs/officersApi'
import { getLeadershipInvitations } from '../clubs/leadershipInvitationsApi'
import { rpc, type Post } from '../clubs/postsApi'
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
type PersonalEntry=Entry&{warning?:boolean}
const recent=new Intl.RelativeTimeFormat('en-MY',{numeric:'auto'})
const freshTime=(value:string,now:Date)=>{
  const mins=Math.floor((now.getTime()-Date.parse(value))/60_000)
  return mins>=0&&mins<60?recent.format(-mins,'minute'):mins>=60&&mins<1440?recent.format(-Math.floor(mins/60),'hour'):stamp(value)
}
const windowDays=Number(import.meta.env?.VITE_HOME_EVENT_NOTICE_DAYS)||7
const updateLabels={active:'Event active',frozen:'Event frozen',resumed:'Event resumed',cancelled:'Event cancelled',completed:'Event completed',arrangements_changed:'Event arrangements changed',club_paused:'Club activity paused',club_resumed:'Club activity resumed',venue_reclaimed:'Venue no longer reserved'}
type Read<T>={data?:T;error?:string}|undefined

function Entries({rows,images=false}:{rows:Entry[];images?:boolean}) {
  return <ul className={images?'home-activity-items home-with-media':'home-activity-items'}>{rows.map(row=>
    <li key={row.id}><Link to={row.to}>
      {row.image}
      <span className="home-activity-copy">{row.meta&&<small>{row.meta}</small>}<strong>{row.title}</strong>
        {row.description&&<span>{row.description}</span>}</span>
    </Link></li>)}</ul>
}
function PersonalRows({title,rows,updates=false}:{title:string;rows:PersonalEntry[];updates?:boolean}) {
  if(!rows.length) return null
  return <section className="home-personal"><header><h2>{title}</h2>
    {updates&&<Link className="cl-button" data-variant="ghost" to="/clubs/event-updates">View all</Link>}</header>
    <ul>{rows.map(row=>{
      const Icon=updates?(row.warning?CircleAlert:CalendarClock):Mail
      return <li key={row.id}><Link to={row.to}>
        <span className="home-personal-icon" data-warning={row.warning}><Icon size={18} aria-hidden="true" /></span>
        <span><strong>{row.meta}</strong><small>{row.title}</small></span>
        <small className="home-personal-deadline">{row.description}</small>
      </Link></li>
    })}</ul>
  </section>
}

function Activity({title,rows,images,wide=false,link,lane,icon}:{title:string;icon?:ReactNode;rows:Entry[];images?:boolean;wide?:boolean;link?:string;lane?:'main'|'side'}) {
  if(!rows.length) return null
  const content = <VisualCard title={title} wide={wide} icon={icon}>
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
  const currentUpdates:PersonalEntry[]=[]
  for(const update of updates?.data??[]) {
    const event=update.event
    if (currentUpdates.some(row=>row.id===update.event_id)) continue
    const currentWarning=event.current_status_unavailable ? null :
      event.status==='cancelled'?'cancelled':
        event.status==='frozen'?(update.status==='venue_reclaimed'?'venue_reclaimed':'frozen'):
          update.status==='club_paused'&&'club_status' in event&&event.club_status!=='active'?'club_paused':null
    const warning=currentWarning!==null
    const recentChange=Date.parse(update.effective_at)>=now.getTime()-Math.max(1,windowDays)*86_400_000
    if (!warning&&!recentChange) continue
    if (!event.current_status_unavailable &&
        ((update.status==='frozen'&&event.status!=='frozen')||(update.status==='cancelled'&&event.status!=='cancelled'))) continue
    currentUpdates.push({id:update.event_id,title:event.title,meta:updateLabels[currentWarning??update.status],warning,
      to:'/clubs/event-updates',description:<time dateTime={update.effective_at} title={stamp(update.effective_at)}>{freshTime(update.effective_at,now)}</time>})
  }
  currentUpdates.sort((a,b)=>Number(b.warning)-Number(a.warning))
  const upcomingRows=new Map<string,Entry>()
  for(const {registration_status,event} of registered?.data??[]) if(registration_status==='confirmed'&&event.status==='active'&&
    !event.historical_details_unavailable&&!event.essential_only&&event.club_status==='active'&&Date.parse(event.starts_at)>now.getTime()) {
    upcomingRows.set(event.event_id,eventEntry(event,'Confirmed · '))
  }
  for(const event of upcoming?.data??[]) if(event.effective_status==='active'&&Date.parse(event.starts_at)>Date.parse(event.server_now)&&!upcomingRows.has(event.event_id)) {
    upcomingRows.set(event.event_id,eventEntry(event))
  }
  const ongoingRows=(ongoing?.data??[]).filter(event=>event.effective_status==='started').slice(0,3).map(event=>eventEntry(event,statusLabels.started+' · '))
  const officialRows=(university?.data??[]).map(row=>({id:row.id,to:'/announcements/'+row.id,title:row.title,meta:'University Administration · '+freshTime(row.published_at??row.created_at,now),description:row.body}))
  const clubRows=(posts?.data??[]).map(post=>({id:post.post_id,to:'/clubs/'+post.club_id+'/posts/'+post.post_id,title:post.title,meta:post.club_name+' · '+freshTime(post.created_at,now),description:post.body}))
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
    <PersonalRows title="Requires your attention" rows={attention.toSorted((a,b)=>a.expires-b.expires).slice(0,4)} />
    <PersonalRows title="My Event updates" rows={currentUpdates.slice(0,3)} updates />
    <HomeReadState reads={[registered,eventInvites,clubInvites,leaderInvites,officerInvites,updates,ongoing,upcoming,university,posts,forum,marketplace]} retry={()=>refresh(value=>value+1)} />
    <div className="home-activity-layout" data-columns={left&&right}>
      <Activity title="Happening now" icon={<Radio size={18} aria-hidden="true" />} rows={ongoingRows} images lane="main" />
      <Activity title="Official announcements" icon={<Megaphone size={17} aria-hidden="true" />} rows={officialRows} link="/announcements" lane="side" />
      <Activity title="From your clubs" rows={clubRows} lane="main" />
      <Activity title="Upcoming Events" icon={<CalendarDays size={17} aria-hidden="true" />} rows={nextEvents} images lane="side" />
      <Activity title="Academic Forums" icon={<GraduationCap size={18} aria-hidden="true" />} rows={forumRows} lane="side" />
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
const notifications=getLatestEventNotifications
const happeningNow=(signal:AbortSignal)=>discoverEvents({period:'started'},page,signal)
const upcomingEvents=(signal:AbortSignal)=>discoverEvents({period:'upcoming'},page,signal)
const announcements=(signal:AbortSignal)=>listAnnouncements(signal,false,3)
const recentQuestions=(signal:AbortSignal)=>listForumQuestions(false,{tab:'all',search:'',module:'',course:'',status:'active',sort:'recent'},0,signal)
const recentListings=(signal:AbortSignal)=>browseListings({page:0,status:'Available'},signal)
const clubPosts=(signal:AbortSignal)=>rpc<Post[]>('campuslink_home_club_posts',{},signal)
