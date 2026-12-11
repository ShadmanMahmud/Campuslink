import { forumAdmin, forumQuestions, forumStudent } from './forumFixture'
import { questionMatches, updateForum, type Author, type Draft, type ForumCommand, type Question, type Reply } from './forumModel'

type Args = Record<string,unknown>
type RequestResult = { data: unknown; error: {code:string} | null }
type FixtureUser = { id:string; email:string; email_confirmed_at:string }
const uuid = (sequence:number) => '17200000-0000-4000-8000-' + String(sequence).padStart(12,'0')
const demoStudent = { ...forumStudent,id:uuid(900) }
const demoModerator = { ...forumAdmin,id:uuid(902) }
const demoSecond = { id:uuid(901),name:'Maya Chen',programme:'Data Science',role:'student' as const }
const demoUser = (actor:Author): FixtureUser => ({id:actor.id,email:`fixture${actor.id.slice(-3)}@sd.taylors.edu.my`,email_confirmed_at:'2026-12-01T00:00:00Z'})
const questionIds = new Map(forumQuestions.map((question,index)=>[question.id,uuid(index+1)]))
const replyIds = new Map(forumQuestions.flatMap(row=>row.replies).map((reply,index)=>[reply.id,uuid(index+100)]))
const author = (writer:Author)=>writer.id===forumStudent.id?demoStudent:writer.id===forumAdmin.id?demoModerator:writer.name===demoSecond.name?demoSecond:writer
const initial = forumQuestions.map((question,index)=>({
  ...question,id:questionIds.get(question.id)!,author:author(question.author),
  date:new Date(Date.now()-(index+1)*3600000).toISOString(),
  replies:question.replies.map((reply,position)=>({...reply,id:replyIds.get(reply.id)!,questionId:questionIds.get(question.id)!,
    parentId:reply.parentId ? replyIds.get(reply.parentId)! : null,author:author(reply.author),
    date:new Date(Date.now()-(index+1)*3600000+(position+1)*60000).toISOString()})),
  archive:question.archive ? {...question.archive,administrator:demoModerator} : undefined,
}))

export function completionPreviewPath(surface:string|null, question:string|null) {
  const studentBase = '/academic-forums', adminBase = '/clubs/admin/academic-forums'
  const id = question || uuid(1)
  const entries:Record<string,string> = {
    login:'/login', recovery:'/forgot-password', onboarding:'/complete-profile', forum:studentBase,
    thread:`${studentBase}/question/${id}`, create:`${studentBase}/new`, edit:`${studentBase}/question/${id}/edit`,
    moderation:adminBase, 'moderation-record':`${adminBase}/question/${id}`,
  }
  return entries[surface ?? ''] ?? studentBase
}

export function createPrototypeCompletionFixture(params:URLSearchParams) {
  const surface=params.get('surface')
  const moderator=surface==='moderation'||surface==='moderation-record'
  const actor=moderator?demoModerator:params.get('student')==='b'?demoSecond:demoStudent
  let user:FixtureUser|null=surface==='login'||surface==='recovery'?null:demoUser(actor)
  let profile={id:actor.id,full_name:surface==='onboarding'?'':actor.name,course:surface==='onboarding'?'':actor.programme}
  const subscriptions=new Set<(event:string,session:{user:FixtureUser}|null)=>void>()
  const cacheKey='campuslink-completion-fixture-v1'
  let state:{questions:Question[];versions:Record<string,number>;ordinals:Record<string,number>}
  const fallback={questions:initial,versions:{},ordinals:Object.fromEntries([...replyIds.values()].map((id,index)=>[id,index+1]))}
  try { state=JSON.parse(sessionStorage.getItem(cacheKey) ?? 'null') ?? fallback }
  catch { state=fallback }
  const result=(data:unknown):RequestResult=>({data,error:null})
  const reject=(code:string):RequestResult=>({data:null,error:{code}})
  function changeSession(event:string,next:FixtureUser|null) {
    user=next
    for(const notify of subscriptions) notify(event,user ? {user} : null)
  }
  function rpc(name:string,args:Args):RequestResult|undefined {
    if (name==='get_my_clubs_admin_status') return result(moderator && !!user)
    if (!['list_academic_questions','list_academic_modules','read_academic_question','write_academic_forum'].includes(name)) return undefined
    const admin = args.p_admin===true || args.p_action==='archive'
    if (!user || (admin ? !moderator : !profile.full_name || !profile.course)) return reject('42501')
    const q=state.questions.find(row=>row.id===(args.p_id ?? args.p_question))
    const version=(id:string)=>state.versions[id]??1
    const question=(row:Question)=>({id:row.id,title:row.title,moduleCode:row.moduleCode,moduleName:row.moduleName,body:row.body,
      author:row.author.name,date:row.date,editedAt:row.editedAt??null,archivedAt:row.archive?.date??null,
      version:version(row.id),replyCount:row.replies.length,canEdit:!admin&&!row.archive&&row.author.id===actor.id})
    const reply=(row:Reply)=>({id:row.id,parentId:row.parentId,ordinal:state.ordinals[row.id],author:row.author.name,date:row.date,
      body:row.body,editedAt:row.editedAt??null,version:version(row.id),canEdit:!admin&&!q?.archive&&row.author.id===actor.id})
    if (name==='list_academic_modules') return result([...new Map(state.questions.map(row=>[
      row.moduleCode+row.moduleName.toLocaleLowerCase(),{moduleCode:row.moduleCode,moduleName:row.moduleName},
    ])).values()])
    if (name==='list_academic_questions') {
      const term=String(args.p_search ?? ''), module=String(args.p_module ?? ''), course=String(args.p_course ?? '')
      const rows=state.questions.filter(row=>(args.p_tab!=='questions'||row.author.id===actor.id)
        && (args.p_status==='all'||Boolean(row.archive)===(args.p_status==='archived'))
        && (questionMatches(row,term,module,course)||(admin&&row.author.name.toLocaleLowerCase().includes(term.toLocaleLowerCase())&&questionMatches(row,'',module,course))))
        .sort((left,right)=>(args.p_sort==='replies'?right.replies.length-left.replies.length:0)||Date.parse(right.date)-Date.parse(left.date))
      const view=rows.flatMap(row=>args.p_tab==='replies' ? row.replies.filter(reply=>reply.author.id===actor.id).map(reply=>({
        ...question(row),ownReply:reply.id,ownReplyExcerpt:reply.body,ownReplyDate:reply.date,
      })) : [question(row)])
      return result(view.slice(Number(args.p_offset),Number(args.p_offset)+Number(args.p_limit)))
    }
    if (name==='read_academic_question') {
      if (!q) return result(null)
      const focused=q.replies.find(row=>row.id===args.p_focus)
      return result({question:question(q),replies:q.replies.map(reply).filter(row=>row.ordinal>Number(args.p_after)).slice(0,Number(args.p_limit)),
        focused:focused?reply(focused):null,archive:admin&&q.archive?{moderator:q.archive.administrator.name,reason:q.archive.reason,date:q.archive.date}:null})
    }
    const id=String(args.p_question), replyId=String(args.p_reply), body=String(args.p_body??'')
    const draft:Draft={title:String(args.p_title??''),moduleCode:String(args.p_module??''),moduleName:String(args.p_course??''),body}
    let command:ForumCommand
    switch (args.p_action) {
      case 'create': command={type:'create',id,draft};break
      case 'edit': command={type:'edit-question',id,draft};break
      case 'reply': command={type:'post-reply',id,replyId,parentId:args.p_parent ? String(args.p_parent):null,body};break
      case 'edit_reply': command={type:'edit-reply',id,replyId,body};break
      case 'archive': command={type:'archive',id,reason:body};break
      default:return reject('22023')
    }
    const edited=command.type==='edit-reply'?replyId:id
    if (typeof args.p_expected_version==='number' && args.p_expected_version!==version(edited)) return reject('PT409')
    try {
      state.questions=updateForum(state.questions,actor,command,new Date().toISOString())
      if (command.type==='post-reply') state.ordinals[replyId]=Math.max(0,...Object.values(state.ordinals))+1
      if (typeof args.p_expected_version==='number') state.versions[edited]=version(edited)+1
      sessionStorage.setItem(cacheKey,JSON.stringify(state))
      return result(command.type==='post-reply'||command.type==='edit-reply'?replyId:id)
    } catch { return reject(q?.archive?'PT409':'42501') }
  }
  return {
    rpc,
    profile:()=>profile,
    saveProfile:(values:Args)=>{profile={...profile,full_name:String(values.full_name),course:String(values.course)};return profile},
    auth:{
      onAuthStateChange(callback:(event:string,session:{user:FixtureUser}|null)=>void){
        subscriptions.add(callback);queueMicrotask(()=>callback('INITIAL_SESSION',user?{user}:null))
        return {data:{subscription:{unsubscribe:()=>subscriptions.delete(callback)}}}
      },
      getUser:async()=>({data:{user},error:null}),
      signOut:async()=>{changeSession('SIGNED_OUT',null);return {error:null}},
      signInWithPassword:async()=>{changeSession('SIGNED_IN',demoUser(actor));return {error:null}},
      signUp:async()=>({data:{session:null},error:null}),
      resetPasswordForEmail:async()=>({error:null}),
    },
  }
}
