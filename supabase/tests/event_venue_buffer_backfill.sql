-- Local harness fixture created BEFORE Migration 004, using actual approval
-- RPCs. Deliberately committed only in the disposable in-memory database.
begin;
create temporary table event_buffer_backfill_fixture(venue_id uuid,event_id uuid,reservation_id uuid,booking_before jsonb);
do $$
declare leader uuid:=gen_random_uuid(); admin uuid:=gen_random_uuid(); app uuid; club uuid;
 venue uuid; plan uuid; revision uuid; event uuid; v bigint; stamp timestamptz:=now()+interval '365 days';
begin
 insert into auth.users(id,email,email_confirmed_at) values
 (leader,'buffer-backfill-leader@sd.taylors.edu.my',now()),(admin,'buffer-backfill-admin@sd.taylors.edu.my',now());
 insert into public.profiles(id,full_name) values(leader,'Backfill Leader'),(admin,'Backfill Administrator');
 insert into campuslink_private.platform_administrators(user_id) values(admin);
 insert into public.club_applications(applicant_id,name,description,status,reviewed_by,reviewed_at)
 values(leader,'Backfill Club','Local fixture','approved',admin,now()) returning id into app;
 insert into public.clubs(application_id,leader_id,name,description)
 values(app,leader,'Backfill Club','Local fixture') returning id into club;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 venue:=public.save_club_event_venue(null,null,'Pre-migration venue',20,true,null,'Local backfill fixture');
 perform set_config('request.jwt.claim.sub',leader::text,true);
 plan:=public.create_leader_event_plan(club,'Existing approved booking','Body','public','on_campus','open',0);
 v:=public.save_club_event_arrangements(plan,1,'Existing approved booking','Body','public','on_campus',stamp,stamp+interval '1 hour',venue,null,5,10,'open',0);
 revision:=public.submit_club_event_arrangements(plan,v);select version into v from public.club_event_plans where id=plan;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 event:=public.review_club_event_arrangements(revision,v,'approved','Local approval','External verification fixture',true);
 insert into event_buffer_backfill_fixture select venue,event,r.id,to_jsonb(r) from public.club_event_reservations r where r.event_id=event;
end $$;
commit;
