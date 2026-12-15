import type { Message, Thread } from '../../src/messaging/messagingApi'

export const batchListingId = '18200000-0000-4000-8000-000000000021'
const moderationCase = '18200000-0000-4000-8000-000000000022'
const moderationReport = '18200000-0000-4000-8000-000000000023'
const forumQuestion = '18200000-0000-4000-8000-000000000024'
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
    'admin-reports':'/clubs/admin/messages?view=reports','admin-students':'/clubs/admin/students',
    'admin-student':'/clubs/admin/students/'+studentId,'admin-new-seller':'/clubs/admin/students/'+otherThread,
    'admin-marketplace':'/clubs/admin/marketplace/'+batchListingId,
    'admin-marketplace-remediation':'/clubs/admin/marketplace/'+batchListingId,
    'admin-cases':'/clubs/admin/reports','admin-investigation':'/clubs/admin/reports/'+moderationCase,
    'admin-late-report':'/clubs/admin/reports/'+moderationCase,
    'forum-report':'/academic-forums/question/'+forumQuestion,
    'admin-audit':'/clubs/admin/audit','announcement-editor':'/clubs/admin/university-announcements/new',
    busy:'/',quiet:'/',
  }
  return paths[params.get('surface')??'']??'/messages'
}

export function batch2Responses(params:URLSearchParams,club:string,actor:string) {
  const surface=params.get('surface')
  const quiet=surface==='quiet'
  const active=['member','members','group','busy'].includes(surface??'')
  const moderator=/^admin-|^announcement-editor$/.test(surface??'')
  let newSellerReason=''
  const lateReport=surface==='admin-late-report'
  let caseStatus=lateReport?'dismissed':'pending'
  let awaitingEvidence=lateReport?1:0
  let evidenceOpened=false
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
  const students=[
    {id:studentId,name:'Maya Chen',student_id:'SYN-104',course:'Data Science',university:'Taylor’s University',
      email:'fixture104@sd.taylors.edu.my',account_state:'verified',can_message:true},
    {id:otherThread,name:'Amir Rahman',student_id:'SYN-218',course:'Computer Science',account_state:'verified',can_message:true},
    {id:batchPrivateId,name:'Hana Tan',student_id:'SYN-502',course:null,account_state:'incomplete',can_message:false},
    {id:adminThread,name:'Ravi Lim',student_id:null,course:null,account_state:'unverified',can_message:false},
  ]
  const contact={id:studentId,name:'Nadia Lim',role:'Club Leader',can_message:true}
  const caseRow={id:moderationCase,title:'Scientific calculator',status:caseStatus,target_kind:'message',
    updated_at:moment(20),created_at:moment(22),student:'Maya Chen',report_count:1,reviewer_name:null}
  const question={id:forumQuestion,title:'Understanding the chain rule',moduleCode:'MATH-101',moduleName:'Calculus',
    body:'Can someone explain how to choose the inner function when taking a derivative?',author:'Maya Chen',
    date:moment(180),editedAt:null,archivedAt:null,replyCount:0,canEdit:false,own:false,canReply:true,version:1}
  const ok=(data:unknown)=>({data,error:null})
  const err=(code:string)=>({data:null,error:{code}})
  return (name:string,args:Record<string,unknown>)=>{
    switch(name) {
      case 'list_moderation_cases':return moderator?ok({cases:[{...caseRow,status:caseStatus,awaiting_evidence:awaitingEvidence}].filter(row=>
        (!args.p_status||row.status===args.p_status) && (!args.p_awaiting || row.awaiting_evidence>0)),counts:{[caseStatus]:1},reviewers:[]}):err('42501')
      case 'read_moderation_case':return moderator&&args.p_case===moderationCase?ok({
        id:moderationCase,kind:'message',title:caseRow.title,status:caseStatus,revision:moderationCase,
        report_count:1,student:'Maya Chen',student_id:studentId,protected:lateReport,can_override:false,target:'4',scope:batchListingId,
        awaiting_evidence:awaitingEvidence,marketplace:null,
        reports:[{id:moderationReport,reason:'Suspicious Payment Request',recorded_at:moment(22),has_snapshot:true,awaiting_review:awaitingEvidence>0}],
        related:[],decisions:[],current:{version:2,removed:'deleted'},forum_participation:null,
      }):err('42501')
      case 'read_moderation_evidence':
        if(!moderator||args.p_case!==moderationCase||args.p_report!==moderationReport) return err('42501')
        evidenceOpened=true
        return ok({
        reason:'Suspicious Payment Request',date:moment(22),explanation:'The seller asked me to transfer a deposit before seeing the item.',
        captured:null,listing:{title:'Scientific calculator',description:'Working calculator with a protective case.',status:'Available'},
        listing_evidence_source:lateReport?'current_listing':null,listing_recorded_at:lateReport?moment(24):null,
        conversation:{message:{id:'4',version:1,participant_role:lateReport?'reported_participant':null,body:'Could you transfer a deposit before we meet?'},support:[
          {id:'3',version:1,participant_role:lateReport?'reporting_participant':null,body:'I can inspect it when we meet on campus.'}]},image_paths:[],seller:studentId,
      })
      case 'decide_moderation_case':
        if(!moderator||args.p_case!==moderationCase) return err('42501')
        if(args.p_action==='acknowledge_evidence') {
          if(!evidenceOpened) return err('PT422')
          awaitingEvidence=0
          return ok(moderationCase)
        }
        caseStatus=args.p_action==='dismiss'?'dismissed':args.p_action==='resolve'?'resolved':'under_review'
        return ok(moderationCase)
      case 'submit_moderation_report':return moderator?err('42501'):ok(moderationReport)
      case 'forum_safety_status':return moderator?err('42501'):ok({restricted:false,expires_at:null})
      case 'read_academic_question':return args.p_id===forumQuestion?ok({question,replies:[],focused:null,archive:null}):err('42501')
      case 'list_academic_modules':return surface==='forum-report'?ok([{moduleCode:question.moduleCode,moduleName:question.moduleName}]):undefined
      case 'campuslink_student_domains':return ok(['sd.taylors.edu.my'])
      case 'get_my_clubs_admin_status':return ok(moderator)
      case 'campuslink_admin_students':return moderator?ok(students.filter(row=>!args.p_id || row.id===args.p_id)
        .filter(row=>(!args.p_course||row.course===args.p_course)&&((row.name??'').toLowerCase().includes(String(args.p_search??'').toLowerCase())||row.student_id===args.p_search))
        .map(row=>({...row,email:args.p_id?row.email:null}))):err('42501')
      case 'campuslink_admin_programmes':return moderator?ok(['Computer Science','Data Science']):err('42501')
      case 'campuslink_admin_marketplace':return moderator?ok([{id:batchListingId,title:'Scientific calculator',seller_id:studentId,seller_name:'Maya Chen',
        status:'Available',price:55,category:'Electronics',item_condition:'Good',created_at:moment(250),
        description:args.p_id?'Programmable scientific calculator with protective case. All keys and the display are working. Local pickup on campus.':null,
        image_paths:[studentId+'/calculator.png']} ]):err('42501')
      case 'marketplace_admin_listing_state':return moderator?ok({seller:studentId,
        moderation:surface==='admin-marketplace-remediation'?'blocked':'clear',sale_status:'Available',
        revision:batchListingId,protected:surface==='admin-marketplace-remediation',can_override:false,restricted:false,
        meetup_ready:surface!=='admin-marketplace-remediation',meetup:'Synthetic campus entrance'}):err('42501')
      case 'marketplace_admin_seller_state':
        if (!moderator) return err('42501')
        if (args.p_seller===otherThread) return ok({decision:newSellerReason?otherThread:null,restricted:Boolean(newSellerReason),
          restricted_since:newSellerReason?moment(0):null,expires_at:null,protected:false,can_override:false,
          history:newSellerReason?[{id:otherThread,action:'selling_restricted',recorded_at:moment(0),reason:newSellerReason}]:[]})
        return ok({decision:batchListingId,restricted:true,restricted_since:moment(120),
        expires_at:null,protected:true,can_override:false,history:[{id:batchListingId,action:'selling_restricted',recorded_at:moment(120),
          expires_at:null,protected:true,actor_name:'Aisha Tan',reason:'Synthetic Marketplace policy decision.'}]})
      case 'marketplace_selling_decision':
        if (!moderator || args.p_seller!==otherThread) return err('42501')
        newSellerReason=args.p_restrict?String(args.p_reason):''
        return ok(otherThread)
      case 'marketplace_listing_decisions':return moderator?ok([{id:batchListingId,action:'selling_restricted',recorded_at:moment(120),
        expires_at:null,protected:true,reason:'Synthetic Marketplace policy decision.'}]):err('42501')
      case 'marketplace_listing_history':return moderator?ok([{recorded_at:moment(120),details:{title:'Synthetic calculator',
        status:'Available',meetup_location_name:'Synthetic campus entrance'},image_paths:[]} ]):err('42501')
      case 'marketplace_meetup_locations':return moderator?ok([{id:batchListingId,name:'Synthetic campus entrance',version:1,enabled:true}]):ok([])
      case 'campuslink_admin_audit':return moderator?ok([
        {key:'audit-synthetic-1',category:'Announcements',action:'University announcement updated',entity:'Library study spaces during assessment week',
          actor:'Aisha Tan',recorded_at:moment(120),outcome:'Published',destination:'/clubs/admin/university-announcements/'+published[0].id},
        {key:'audit-synthetic-2',category:'Events',action:'Event revision published',entity:'Trail Skills Workshop',actor:'Nadia Lim',
          recorded_at:moment(190),outcome:'Revision activated',destination:'/clubs/admin/events'},
        {key:'audit-synthetic-3',category:'Leadership',action:'Leadership nomination',entity:'Campus Hiking Club',actor:'Aisha Tan',
          recorded_at:moment(230),outcome:'Accepted',destination:'/clubs/admin/clubs'}
      ].filter(row=>!args.p_category || row.category===args.p_category)):err('42501')
      case 'campuslink_club_message_targets':return ok((args.p_members as string[]).filter(id=>id.endsWith('000002')||id.endsWith('000003')))
      case 'campuslink_home_club_posts':return ok(quiet?[]:[{post_id:batchPrivateId,club_id:club,title:'Saturday trail briefing',
        body:'Bring water and meet at the Student Centre before the practice walk.',club_name:'Campus Hiking Club',created_at:moment(140)}])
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
      case 'get_my_club_leadership_invitations':return quiet?ok([]):undefined
      case 'get_my_club_event_notifications':return quiet?ok([]):surface==='busy'?ok([{
        notification_id:otherThread,event_id:adminThread,status:'cancelled',notice:'The field briefing was cancelled.',
        effective_at:moment(12_000),event:{current_status_unavailable:false,event_id:adminThread,club_id:club,club_name:'Campus Hiking Club',
          title:'November field briefing',status:'cancelled',essential_only:true,historical_details_unavailable:true},
      }]):undefined
      case 'discover_club_events':return quiet?ok([]):undefined
      case 'list_academic_questions':return surface==='forum-report'?ok([question]):quiet?ok([]):undefined
      default:return undefined
    }
  }
}
