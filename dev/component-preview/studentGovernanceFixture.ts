import type { AdministratorAppeal, Notice, StudentAppeal, StudentOverview } from '../../src/governance/governanceApi'

const id = (n: number) => `11770000-0000-4000-8000-${String(n).padStart(12,'0')}`
export const governanceStudent = id(1)
const caseId = id(21)
const stamp = '2026-12-15T02:10:00Z'
const expiry = '2027-01-15T02:10:00Z'
const auditBase = {module:'student_governance', entity_type:'student_account', entity_id:governanceStudent,
  entity_name:'Jamie Demo', recorded_at:stamp, reason:'Synthetic decision made after the review.', page_offset:0,
  reverses_id:null, reversal_id:null}
const auditRows = [
  {...auditBase, id:id(71), action:'account_reinstated', actor_name:'Riley Demo', actor_authority:'super_administrator',
    protected:true, reverses_id:id(70), before:{status:'Suspended'}, after:{status:'Active'}},
  {...auditBase, id:id(70), action:'account_suspended', actor_name:'Riley Demo', actor_authority:'super_administrator',
    protected:true, reversal_id:id(71), before:{status:'Active'}, after:{status:'Suspended'}},
  {...auditBase, id:id(72), action:'warning_issued', actor_name:'Morgan Demo', actor_authority:'administrator',
    protected:false, before:{warning:'None'}, after:{warning:'Issued'}},
]

export function governancePreviewPath(surface: string | null) {
  if (surface === 'student-record') return `/clubs/admin/students/${governanceStudent}`
  if (surface === 'review') return '/clubs/admin/reports/appeals'
  if (surface === 'case') return `/clubs/admin/reports/${caseId}`
  if (surface === 'audit') return '/clubs/admin/audit'
  if (surface === 'administrators') return '/clubs/admin/administrators'
  if (surface === 'my-reports') return '/events/my-reports'
  if (surface === 'restricted') return '/clubs/mine'
  return '/events/notices'
}

export function createStudentGovernanceFixture(params: URLSearchParams) {
  const surface = params.get('surface')
  const administrator = ['student-record','review','case','audit','administrators'].includes(surface ?? '')
  const superAdministrator = params.get('role') === 'super'
  const userId = administrator ? id(superAdministrator ? 3 : 2) : governanceStudent
  const shortExpiry = params.has('short') ? Date.now() + 3000 : null
  const suspensionExpiry = shortExpiry ? new Date(shortExpiry).toISOString() : expiry
  const initialSession = {user: {id: userId,email:'governance.fixture@example.test',email_confirmed_at:stamp}}
  type Session = typeof initialSession
  let session: Session | null = initialSession
  let suspended = surface === 'restricted' || surface === 'student-record'
  let suspensionDecision = id(10)
  let forumRestricted = true
  let forumDecision = id(11)
  let sellingRestricted = false
  let sellingDecision: string | null = null
  let warningRecorded = false
  let findingRecorded = false
  let appeals: StudentAppeal[] = [{id:id(31),decision:id(11),action:'participation_restricted',status:'denied',
    explanation:'I asked for a review of the Forum restriction.',evidence_note:'',submitted_at:stamp,outcome:'The restriction remains in effect until the stated date.'}]
  let adminAppeals: AdministratorAppeal[] = [
    {id:id(30),student:governanceStudent,student_name:'Jamie Demo',decision:id(10),action:'student_suspended',status:'submitted',
      revision:id(32),eligible:true,protected:true,decision_actor:'Riley Demo',student_outcome:null,case:null,evidence_report:null,
      explanation:'I’d like a review of the suspension after correcting my earlier conduct.',evidence_note:'I withdrew the duplicate posts.',submitted_at:stamp},
    {id:id(31),student:governanceStudent,student_name:'Jamie Demo',decision:id(11),action:'participation_restricted',status:'under_review',
      revision:id(33),eligible:false,protected:false,decision_actor:'Morgan Demo',student_outcome:null,case:caseId,evidence_report:null,
      explanation:'I believe the Forum restriction was applied to the wrong discussion.',evidence_note:'',submitted_at:stamp,
      original:{recorded_at:stamp,authority:'administrator',student_explanation:'Forum posting was limited after repeated duplicate posts.',expires_at:expiry,listing:null,question:id(20)}},
  ]
  let contextError = false
  window.addEventListener('campuslink:preview-student-status', event => {
    const state = (event as CustomEvent<string>).detail
    suspended = state === 'suspended'
    contextError = state === 'unavailable'
  })
  const listeners = new Set<(event:string,session:Session|null)=>void>()
  const auth = {
    onAuthStateChange(listener:(event:string,session:Session|null)=>void) {
      listeners.add(listener)
      queueMicrotask(()=>listener('INITIAL_SESSION',session))
      return {data:{subscription:{unsubscribe:()=>listeners.delete(listener)}}}
    },
    async signOut() {session=null; listeners.forEach(listener=>listener('SIGNED_OUT',null)); return {error:null}},
  }
  const account = (): StudentOverview['account'] => ({id:governanceStudent,name:'Jamie Demo',student_id:'DEMO-041',course:'Computer Science',
    university:'Taylor’s University',email:'student.governance@example.test',account_state:suspended?'suspended':'verified',can_message:false})
  const overview = (): StudentOverview => ({account:account(),permissions:{campuslink:!suspended,marketplace_selling:!suspended&&!sellingRestricted,
    forum_participation:!suspended&&!forumRestricted},restrictions:{
    account:{active:suspended,expires:suspended?expiry:null,started:stamp,decision:suspensionDecision,protected:false},
    marketplace:sellingDecision?{active:sellingRestricted,expires:null,started:stamp,decision:sellingDecision,protected:false}:null,
    forum:{active:forumRestricted,expires:expiry,started:stamp,decision:forumDecision,protected:false}},
    cases:[{id:caseId,title:'Repeated posts in a study thread',target_kind:'question',status:'resolved',updated_at:stamp,report_count:2,
      finding:findingRecorded?'confirmed_violation':'allegation'},
    {id:id(22),title:'Workshop equipment listing',target_kind:'listing',status:'dismissed',updated_at:stamp,report_count:1,finding:'dismissed'}],
    decisions:[{id:id(12),action:'warning_issued',module:'student_governance',entity_id:governanceStudent,entity_type:'student_account',
      actor_name:'Morgan Demo',actor_authority:'administrator',reason:warningRecorded?'New synthetic confidential reason':'Synthetic confidential note for administrative review.',
      protected:false,recorded_at:stamp,investigation_id:caseId,reverses_id:null,reversed_by:null}]
  })
  function notices() {
    const appeal = appeals.find(row=>row.decision===suspensionDecision)
    const warningAppeal = appeals.find(row=>row.decision===id(12))
    const common = {issued_at:stamp,next_step:'Review this decision and check whether an appeal is available.'}
    const rows:Notice[] = [{...common,decision_id:id(12),action:'warning_issued',scope:'warning',explanation:'Please avoid reposting the same question in several discussions.',
      expires_at:null,can_appeal:!warningAppeal,appeal_id:warningAppeal?.id??null,affected_content:{id:id(20),kind:'thread',label:'Design Studio study group'}},
    {...common,decision_id:forumDecision,action:'participation_restricted',scope:'forums',explanation:'Forum posting is restricted until the stated date.',
      expires_at:expiry,can_appeal:false,appeal_id:id(31),affected_content:{id:id(20),kind:'reply',label:'Reply: Is the studio open on Friday?'}}]
    if (suspended) rows.unshift({...common,decision_id:suspensionDecision,action:'student_suspended',scope:'account',
      explanation:'Ordinary CampusLink access is temporarily suspended.',expires_at:suspensionExpiry,can_appeal:!appeal,
      appeal_id:appeal?.id??null,affected_content:null})
    return {suspended,suspension:suspended?{active:true,expires:suspensionExpiry,decision:suspensionDecision,explanation:rows[0].explanation,next_step:common.next_step}:null,
      selling:null,forum:{active:forumRestricted,expires:expiry,decision:forumDecision},notifications:rows}
  }
  const profile = () => ({id:governanceStudent,full_name:'Jamie Demo',course:'Computer Science',email:'student.governance@example.test'})
  const ok = (data:unknown) => ({data,error:null})
  const failure = (code:string,message = 'Synthetic fixture failure') => ({data:null,error:{code,message}})
  function rpc(name:string, args:Record<string,unknown>) {
    switch(name) {
      case 'campuslink_account_context':
        if (shortExpiry && Date.now() >= shortExpiry) suspended=false
        return contextError ? failure('NETWORK') : ok(administrator
        ? {category:'administrative', state:'active',authority:superAdministrator?'super_administrator':'administrator',name:'Riley Demo'}
        : {category:'student',state:suspended?'suspended':'active',authority:null,name:null})
      case 'get_my_clubs_admin_status': return ok(administrator)
      case 'campuslink_student_domains': return ok(['sd.taylors.edu.my'])
      case 'campuslink_message_inbox': return ok({threads:[],unread:false})
      case 'campuslink_administrative_decisions':
        if (!administrator || (!superAdministrator && !args.p_history)) return failure('42501')
        return ok(auditRows.filter(row => (!args.p_history || row.entity_id === args.p_entity_id) &&
          (args.p_protected == null || row.protected === args.p_protected) &&
          (!args.p_search || row.entity_name.toLowerCase().includes(String(args.p_search).toLowerCase()))))
      case 'campuslink_audit_filter_options': return superAdministrator ? ok({actors:[{value:id(3),label:'Riley Demo'}],
        authorities:['super_administrator','administrator'], modules:['student_governance'],
        actions:auditRows.map(row=>row.action),entityTypes:['student_account']}) : failure('42501')
      case 'campuslink_admin_account_counts': return superAdministrator ? ok({active:1,pending:1,suspended:1}) : failure('42501')
      case 'campuslink_admin_accounts': return superAdministrator ? ok([
        {id:id(3),name:'Riley Demo',email:'riley.admin@example.test',authority:'super_administrator',status:'active',delivery:'',expires_at:''},
        {id:id(4),name:'Morgan Demo',email:'morgan.admin@example.test',authority:'administrator',status:'pending',delivery:'sent',expires_at:expiry},
        {id:id(5),name:'Avery Demo',email:'avery.admin@example.test',authority:'administrator',status:'suspended',delivery:'',expires_at:''},
      ].filter(row=>!args.p_status || row.status===args.p_status)) : failure('42501')
      case 'campuslink_admin_students': return ok([account()])
      case 'campuslink_admin_student_governance': return administrator ? ok(overview()) : failure('42501')
      case 'read_my_student_governance': return administrator ? failure('42501') : ok(notices())
      case 'list_my_student_appeals': return ok(appeals)
      case 'list_my_governance_reports': return suspended ? failure('42501') : ok([
        {id:id(41),reason:'Spam',content_type:'question',status:'awaiting_review',submitted_at:stamp},
        {id:id(42),reason:'Misleading information',content_type:'listing',status:'dismissed',submitted_at:stamp}])
      case 'submit_student_appeal': {
        const notice = notices().notifications.find(row => row.decision_id===args.p_decision)
        if (!notice?.can_appeal) return failure('PT409')
        const next = id(50+appeals.length)
        appeals = [{id:next,decision:notice.decision_id,action:notice.action,explanation:String(args.p_explanation),
          evidence_note:String(args.p_evidence_note),status:'submitted',submitted_at:stamp,outcome:null},...appeals]
        return ok(next)
      }
      case 'campuslink_admin_student_appeals': return administrator ? ok(adminAppeals.filter(row=>(!args.p_student || row.student===args.p_student) &&
        (!args.p_status || row.status===args.p_status))) : failure('42501')
      case 'decide_student_appeal': {
        const row = adminAppeals.find(value=>value.id===args.p_appeal)
        if (!row || args.p_revision!==row.revision) return failure('PT409')
        if (!administrator || (row.protected && args.p_action!=='review' && !superAdministrator)) return failure('42501')
        const status = args.p_action==='review'?'under_review':args.p_action==='accept'?'accepted':args.p_action==='deny'?'denied':'superseded'
        adminAppeals = adminAppeals.map(value=>value.id===row.id?{...value,status,revision:id(34),student_outcome:String(args.p_student_outcome??'')}:value)
        return ok(id(35))
      }
      case 'decide_student_account':
        if (args.p_expected!==suspensionDecision) return failure('PT409')
        if (args.p_action==='warn') warningRecorded=true
        else {suspended=args.p_action==='suspend'; suspensionDecision=id(13)}
        return ok(id(13))
      case 'decide_forum_participation': if (args.p_revision!==forumDecision) return failure('PT409'); forumRestricted=args.p_action==='restrict'; forumDecision=id(15); return ok(forumDecision)
      case 'marketplace_selling_decision': if (args.p_expected!==sellingDecision) return failure('PT409'); sellingRestricted=args.p_restrict===true; sellingDecision=id(14); return ok(sellingDecision)
      case 'list_moderation_cases': return ok({cases:[],counts:{},reviewers:[]})
      case 'read_moderation_case': return ok({id:caseId,kind:'question',title:'Repeated posts in a study thread',status:'resolved',revision:id(23),
        student:'Jamie Demo',student_id:governanceStudent,protected:false,can_override:superAdministrator,target:id(20),scope:id(20),reports:[],related:[],
        awaiting_evidence:0,marketplace:null,forum_participation:null,current:{title:'Design Studio study group',body:'Synthetic discussion content.'},
        decisions:[{id:id(24),action:'case_resolved',entity_type:'moderation_case',recorded_at:stamp,actor_name:'Riley Demo',actor_authority:'administrator',
          investigation_id:caseId,after_values:{},protected:false,reverses_id:null},...(findingRecorded?[{id:id(25),action:'student_violation_confirmed',
          entity_type:'moderation_case',recorded_at:stamp,actor_name:'Riley Demo',actor_authority:'administrator',investigation_id:caseId,
          after_values:{case_outcome:id(24)},protected:false,reverses_id:null}]:[])]})
      case 'confirm_student_case_violation': findingRecorded=true; return ok(id(25))
      default: return undefined
    }
  }
  return {auth, profile, rpc}
}
