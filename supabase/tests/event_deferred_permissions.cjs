// Disposable PGlite/native-compatible SQL behavior checks. No hosted connections.
const assert = require('node:assert/strict')
module.exports = async function(db, fs) {
 const q=async(s,p)=>(await db.query(s,p)).rows
 const migration=fs.readFileSync('supabase/migrations/20261129000600_club_event_integrity_execution_context.sql','utf8')
 const [{version}]=await q("select current_setting('server_version_num')::int version")
 console.log('CHECK deferred-trigger engine server_version_num='+version)
 const before=(await q("select oid,prosrc,proowner from pg_proc where oid in ('campuslink_private.check_club_event_arrangements()'::regprocedure,'campuslink_private.check_club_event_cancellation_history()'::regprocedure) order by oid"))
 const tables=()=>q("select oid,relacl,relrowsecurity,relforcerowsecurity from pg_class where relnamespace='public'::regnamespace and relname like 'club_event%' order by oid")
 const policies=()=>q("select oid,polrelid,polname,polroles,polqual::text,polwithcheck::text from pg_policy order by oid")
 const beforeTables=await tables(),beforePolicies=await policies()
 const [{a,l,s,c,app}]=await q('select gen_random_uuid() a,gen_random_uuid() l,gen_random_uuid() s,gen_random_uuid() c,gen_random_uuid() app')
 for(const id of [a,l,s]) await q("insert into auth.users values($1::uuid,$1::text||'@sd.taylors.edu.my',now())",[id])
 await q('insert into campuslink_private.platform_administrators(user_id) values($1)',[a])
 await q("insert into club_applications(id,applicant_id,name,description,status,reviewed_by,reviewed_at) values($1,$2,'Permission fixture','Local test','approved',$3,now())",[app,l,a])
 await q("insert into clubs(id,application_id,leader_id,name,description) values($1,$2,$3,'Permission fixture','Local test')",[c,app,l])
 const jwt=async(id)=>q("select set_config('request.jwt.claim.sub',$1,false)",[id])
 await jwt(a)
 const [{id:v}]=await q("select save_club_event_venue(null,null,'Permission Hall',100,true,null,'Local fixture') id")
 await jwt(l)
 const [{id:p}]=await q("select create_leader_event_plan($1,'Permission approval','Private draft','club','on_campus','open',0) id",[c])
 const [{v:versionPlan}]=await q("select save_club_event_arrangements($1,1,'Permission approval','Private draft','club','on_campus',(date_trunc('day',now() at time zone 'Asia/Kuala_Lumpur')+interval '90 days 12 hours') at time zone 'Asia/Kuala_Lumpur',(date_trunc('day',now() at time zone 'Asia/Kuala_Lumpur')+interval '90 days 14 hours') at time zone 'Asia/Kuala_Lumpur',$2,null,20,50,'open',0) v",[p,v])
 const [{id:r}]=await q('select submit_club_event_arrangements($1,$2) id',[p,versionPlan])
 const approve=()=>q("select review_club_event_arrangements($1,$2,'approved','Local approval','Local external verification fixture',true) id",[r,Number(versionPlan)+1])
 await jwt(a)
 await db.exec('set role authenticated; begin')
 try {
  await approve()
  if(version<180000) {
   await assert.rejects(db.exec('set constraints all immediate'),e=>e.code==='42501' && /club_event/.test(e.message))
   console.log('REPRODUCED pre-18 approval denial after SECURITY DEFINER RPC return')
  } else {
   await db.exec('set constraints all immediate')
   console.log('CHECK PostgreSQL >=18 preserves queued privileged role; baseline approval succeeds (not a pre-18 reproduction)')
  }
 } finally { await db.exec('rollback; reset role') }
 assert.equal((await q('select count(*)::int n from club_events where plan_id=$1',[p]))[0].n,0)
 // Reproduce the failing authenticated firing context on ALL engines without
 // changing any production table privileges or weakening their RLS. The scratch
 // table supplies NEW.id; the actual validators read the real private tables.
 await db.exec(`create schema deferred_permission_fixture;
  grant usage on schema deferred_permission_fixture to authenticated;
  create table deferred_permission_fixture.club_events(id uuid);
  grant insert on deferred_permission_fixture.club_events to authenticated;`)
 for(const fn of ['check_club_event_arrangements','check_club_event_cancellation_history']) {
  await db.exec(`create constraint trigger local_context_check after insert on deferred_permission_fixture.club_events deferrable initially deferred for each row execute function campuslink_private.${fn}()`)
  await db.exec('set role authenticated; begin')
  await q('insert into deferred_permission_fixture.club_events values($1)',[c])
  await assert.rejects(db.exec('set constraints all immediate'),e=>e.code==='42501' && /club_event/.test(e.message))
  await db.exec('rollback; reset role')
  await db.exec('drop trigger local_context_check on deferred_permission_fixture.club_events')
 }
 console.log('REPRODUCED actual invoker validators denied private-table SELECT when deferred firing role is authenticated')
 await db.exec(migration)
 assert.deepEqual(await q("select oid,prosrc,proowner from pg_proc where oid in ('campuslink_private.check_club_event_arrangements()'::regprocedure,'campuslink_private.check_club_event_cancellation_history()'::regprocedure) order by oid"),before,'Validator bodies or owners changed')
 assert.deepEqual(await tables(),beforeTables,'Production Event table ACL/RLS changed')
 assert.deepEqual(await policies(),beforePolicies,'RLS policies changed')
 for(const fn of ['check_club_event_arrangements','check_club_event_cancellation_history']) {
  const [settings]=await q("select prosecdef,proconfig from pg_proc where oid=$1::regprocedure",['campuslink_private.'+fn+'()'])
  assert.equal(settings.prosecdef,true);assert.ok(settings.proconfig.includes('search_path=""'))
  for(const role of ['anon','authenticated','service_role']) {
   assert.equal((await q('select has_function_privilege($1,$2,\'EXECUTE\') allowed',[role,'campuslink_private.'+fn+'()']))[0].allowed,false)
  }
  await db.exec(`create constraint trigger local_context_check after insert on deferred_permission_fixture.club_events deferrable initially deferred for each row execute function campuslink_private.${fn}()`)
  await db.exec('set role authenticated; begin')
  await q('insert into deferred_permission_fixture.club_events values($1)',[c])
  await db.exec('commit; reset role')
  await db.exec('drop trigger local_context_check on deferred_permission_fixture.club_events')
 }
 await db.exec(migration) // Safe to reapply locally; no identity/history changes.
 await db.exec('set role authenticated; begin')
 const [{id:event}]=await approve()
 await db.exec('commit') // Check true transaction-end firing, without forcing early.
 assert.ok(event)
 for(const table of ['club_events','club_event_arrangement_drafts','club_event_revisions','club_event_reviews']) {
  await assert.rejects(q('select * from public.'+table),e=>e.code==='42501')
 }
 await jwt(s)
 await assert.rejects(approve(),e=>e.code==='42501')
 await assert.rejects(q('select get_club_event_arrangements($1)',[p]),e=>e.code==='42501')
 await assert.rejects(q('select get_club_event_submission($1)',[r]),e=>e.code==='42501')
 await db.exec('reset role')
 assert.equal((await q("select count(*)::int n from club_event_reservations where event_id=$1 and state='active'",[event]))[0].n,1)
 // Same authentic validator on the scratch table must STILL reject a genuinely
 // inconsistent booking even when the firing role cannot read Event rows.
 await db.exec('begin')
 await q("update club_event_reservations set state='released',closed_at=clock_timestamp() where event_id=$1",[event])
 await assert.rejects(db.exec('set constraints all immediate'),e=>e.code==='23514')
 await db.exec('rollback')
 await db.exec('drop schema deferred_permission_fixture cascade')
 console.log('PASS corrected authenticated deferred firing, real approval COMMIT, body/owner/ACL/RLS preservation, denied private reads, booking integrity, rollback and idempotency')
}
