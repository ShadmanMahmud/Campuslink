import type { Message, Thread } from '../../src/messaging/messagingApi'

export const batchListingId = '18200000-0000-4000-8000-000000000021'
export const batchPrivateId = '18200000-0000-4000-8000-000000000001'
const adminThread = '18200000-0000-4000-8000-000000000002'
const otherThread = '18200000-0000-4000-8000-000000000003'
const studentId = '18200000-0000-4000-8000-000000000005'
const moment = (minutes: number) => new Date(Date.now()-minutes*60_000).toISOString()

export function batch2Path(params:URLSearchParams,club:string) {
  const paths:Record<string,string> = {
    inbox:'/messages',conversation:'/messages?thread='+batchPrivateId,group:'/messages?thread='+club,
    visitor:'/clubs/'+club,contacts:'/clubs/'+club,member:'/clubs/'+club,members:'/clubs/'+club+'/members',
    'admin-inbox':'/clubs/admin/messages','admin-compose':'/clubs/admin/messages',
    'admin-reports':'/clubs/admin/messages?view=reports','announcement-editor':'/clubs/admin/university-announcements/new',
    busy:'/',quiet:'/',
  }
  return paths[params.get('surface')??'']??'/messages'
}

export function batch2Responses(params:URLSearchParams,club:string,actor:string) {
  const surface=params.get('surface')
  const quiet=surface==='quiet'
  const active=['member','members','group','busy'].includes(surface??'')
  const moderator=/^admin-|^announcement-editor$/.test(surface??'')
  const group:Thread={id:club,kind:'group',subject:club,name:'Campus Hiking Club',context:'Campus Hiking Club',activity:moment(5),latest:'The route map is ready for Saturday.',unread:true}
  const privateThread:Thread={id:batchPrivateId,kind:'marketplace',subject:batchListingId,name:'Maya Chen',context:'Scientific calculator',listing_status:'Available',
    price:55,seller:studentId,cover_path:studentId+'/calculator.png',activity:moment(22),latest:'I can bring it to the library tomorrow.',unread:true}
  const official:Thread={id:adminThread,kind:'university',subject:studentId,name:moderator?'Aisha Tan':'University Administration',activity:moment(50),latest:'The library seminar registration is open.',unread:moderator}
  const clubThread:Thread={id:otherThread,kind:'membership',subject:club,name:'Nadia Lim',context:'Campus Hiking Club',activity:moment(65),latest:'Happy to share the participation schedule.',unread:false}
  const threads=[...(active?[group]:[]),privateThread,official,clubThread]
  const message=(id:number, author:string, own:boolean, body:string, unread=false):Message=>
    ({id:String(id),author,own,body,unread,created:moment(26-id),version:1,edited:false,removed:null,has_quote:false})
  const rows:Record<string,Message[]> = {
    [batchPrivateId]:[message(1,'Aisha Tan',true,'Hi Maya, is the calculator still available?'),message(2,'Maya Chen',false,'Yes, it’s available. All of the original functions work.'),
      message(3,'Aisha Tan',true,'Thanks! I’ll be near the library tomorrow afternoon.'),message(4,'Maya Chen',false,'I can bring it to the library tomorrow.',true)],
    [club]:[
      {...message(5,'Nadia Lim',false,'We’ll meet at the Student Centre for the practice walk.'),author_role:'Club Leader'},
      {...message(6,'Amir Rahman',false,'The route map is ready for Saturday.',true),author_role:'Secretary',
        has_quote:true,quote:{author:'Nadia Lim',body:'We’ll meet at the Student Centre for the practice walk.',removed:null}},
    ],
    [adminThread]:[message(7,'University Administration',true,'The library seminar registration is open.')],
    [otherThread]:[message(8,'Nadia Lim',false,'Happy to share the participation schedule.')],
  }
  const published=[{id:'18200000-0000-4000-8000-000000000006',title:'Library study spaces during assessment week',status:'published',
    body:'Additional group study spaces are available at the library this week. Reserve a room through the library booking system.',version:1,created_at:moment(120),published_at:moment(120)}]
  const contact={id:studentId,name:'Nadia Lim',role:'Club Leader',can_message:true}
  const ok=(data:unknown)=>({data,error:null})
  const err=(code:string)=>({data:null,error:{code}})
  return (name:string,args:Record<string,unknown>)=>{
    switch(name) {
      case 'get_my_clubs_admin_status':return ok(moderator)
      case 'campuslink_message_inbox': {
        const list=args.p_scope==='administrator'?[official]:args.p_scope==='club'?[group,clubThread]:threads
        const matches=list.filter(t=>String(args.p_filter)==='unread'?t.unread:true)
          .filter(t=>(t.name+' '+(t.context??'')).toLowerCase().includes(String(args.p_search??'').toLowerCase()))
        return ok({threads:matches,unread:list.some(t=>t.unread)})
      }
      case 'campuslink_message_history': {
        const thread=threads.find(t=>t.id===args.p_thread)
        if(!thread)return err('42501')
        return ok({thread,messages:rows[thread.id],first_unread:rows[thread.id].find(row=>row.unread)?.id,
          can_write:true,can_moderate:false,earlier:false,later:false})
      }
      case 'open_campuslink_message':return ok(args.p_kind==='university'?adminThread:args.p_kind==='membership'?otherThread:batchPrivateId)
      case 'campuslink_message_mutation': {
        const thread=threads.find(t=>t.id===args.p_thread)
        if(!thread)return err('42501')
        if(args.p_action==='read'){
          for(const row of rows[thread.id]) if((args.p_seen as string[])?.includes(row.id))row.unread=false
          thread.unread=rows[thread.id].some(row=>row.unread)
        } else if(args.p_action==='send'){
          const body=String(args.p_body),all=rows[thread.id]
          if(!all.some(row=>row.own&&row.body===body)) all.push({...message(100+all.length,'Aisha Tan',true,body),created:new Date().toISOString()})
          thread.latest=body
        }
        return ok('1')
      }
      case 'lookup_official_message_students':return ok([{id:studentId,name:'Maya Chen',student_id:'SYN-104',course:'Data Science'}])
      case 'campuslink_message_reports':return ok([{id:'report-one',created_at:moment(160),reason:'Unwanted contact',explanation:'Synthetic report for reviewer evidence.',body:'Reported message example',kind:'marketplace'}])
      case 'campuslink_club_summaries':return ok((args.p_clubs as string[]).map(id=>({club_id:id,member_count:28,
        mode:id===club?'restricted':'open',fee_myr:id===club?15:0,duration_months:id===club?6:null,active_member:active&&id===club,
        representative:false,group_unread:active&&group.unread})))
      case 'campuslink_club_contacts':return ok(args.p_for_invitation?[contact]:[{...contact,can_message:active}])
      case 'list_university_announcements':return ok(quiet?[]:published)
      case 'save_university_announcement':return ok(args.p_id)
      case 'get_my_club_officer_permissions':return ok([{manage_members:false,manage_invitations:false,can_post:false}])
      case 'get_my_club_membership_terms':return quiet||!active?ok([]):ok([{id:actor,club_id:club,student_id:actor,
        started_at:moment(9000),expires_at:null,ended_at:null,clubs:{id:club,status:'active',name:group.name}}])
      case 'get_my_club_event_invitations':
      case 'get_my_club_events':
      case 'get_club_event_images':return ok([])
      case 'get_my_club_officer_appointments':
      case 'get_my_club_leadership_invitations':
      case 'get_my_club_event_notifications':
      case 'discover_club_events':return quiet?ok([]):undefined
      case 'list_academic_questions':return quiet?ok([]):undefined
      default:return undefined
    }
  }
}
