-- Disposable local PostgreSQL regression only. Never run on hosted Supabase.
begin;
create schema venue_creation_test;
create function venue_creation_test.fail_insert() returns trigger language plpgsql set search_path='' as $$
begin
 if (tg_table_name='club_event_venue_buffer_settings' and current_setting('test.fail_venue_buffer',true)='true')
 or (tg_table_name='club_event_venue_audit' and current_setting('test.fail_venue_audit',true)='true') then
   raise exception using errcode='23514',message='Controlled local venue insert failure';
 end if;
 return new;
end $$;
create trigger test_venue_buffer_failure before insert on public.club_event_venue_buffer_settings
 for each row execute function venue_creation_test.fail_insert();
create trigger test_venue_audit_failure before insert on public.club_event_venue_audit
 for each row execute function venue_creation_test.fail_insert();
do $$
declare admin uuid:=gen_random_uuid(); student uuid:=gen_random_uuid(); v uuid; total bigint; buffers bigint; audits bigint;
begin
 insert into auth.users(id,email,email_confirmed_at) values
 (admin,'venue-create-admin@sd.taylors.edu.my',now()),(student,'venue-create-student@sd.taylors.edu.my',now());
 insert into public.profiles(id,full_name) values(admin,'Venue Test Administrator'),(student,'Venue Test Student');
 insert into campuslink_private.platform_administrators(user_id) values(admin);
 assert (select p.prosecdef and p.proowner=c.relowner and not c.relforcerowsecurity
   from pg_proc p cross join pg_class c where p.oid='campuslink_private.initialize_venue_buffers()'::regprocedure
     and c.oid='public.club_event_venue_buffer_settings'::regclass), 'Trusted initialization owner must retain internal table access';
 perform set_config('request.jwt.claim.sub',admin::text,true);
 set local role authenticated;
 assert not has_table_privilege(current_user,'public.club_event_venue_buffer_settings','INSERT');
 v:=public.save_club_event_venue(null,null,'Creation regression LT20',120,true,null,'Facilities inventory authorized');
 reset role;
 assert (select name='Creation regression LT20' and capacity=120 and enabled and version=1 from public.club_event_venues where id=v);
 assert (select preparation_minutes=0 and cleanup_minutes=0 from public.club_event_venue_buffer_settings where venue_id=v);
 assert (select count(*)=1 from public.club_event_venue_audit where venue_id=v and actor_id=admin and reason='Facilities inventory authorized');
 set local role authenticated;
 perform public.save_club_event_venue(v,1,'Creation regression LT20',null,false,null,'Capacity not confirmed; disable requests');
 reset role;
 assert (select capacity is null and not enabled and version=2 from public.club_event_venues where id=v);
 assert (select count(*)=1 from public.club_event_venue_buffer_settings where venue_id=v);
 select count(*) into total from public.club_event_venues;
 select count(*) into buffers from public.club_event_venue_buffer_settings;
 select count(*) into audits from public.club_event_venue_audit;
 -- A trigger failure and a later audit failure must both roll back the whole
 -- operation, including initialization. The RPC must propagate the error.
 perform set_config('test.fail_venue_buffer','true',true);
 set local role authenticated;
 begin perform public.save_club_event_venue(null,null,'Must roll back buffer failure',null,true,null,'Real test reason');raise exception 'Buffer failure swallowed';exception when check_violation then null;end;
 reset role;
 perform set_config('test.fail_venue_buffer','false',true);
 perform set_config('test.fail_venue_audit','true',true);
 set local role authenticated;
 begin perform public.save_club_event_venue(null,null,'Must roll back audit failure',20,true,null,'Real test reason');raise exception 'Audit failure swallowed';exception when check_violation then null;end;
 reset role;
 perform set_config('test.fail_venue_audit','false',true);
 assert (select count(*)=total from public.club_event_venues);
 assert (select count(*)=buffers from public.club_event_venue_buffer_settings);
 assert (select count(*)=audits from public.club_event_venue_audit);
 perform set_config('request.jwt.claim.sub',student::text,true);
 set local role authenticated;
 begin perform public.save_club_event_venue(null,null,'Unauthorized',20,true,null,'Unauthorized attempt');raise exception 'Student created venue';exception when insufficient_privilege then null;end;
 begin insert into public.club_event_venue_buffer_settings values(gen_random_uuid(),0,0);raise exception 'Direct buffer writes allowed';exception when insufficient_privilege then null;end;
 reset role;
 assert (select count(*)=total from public.club_event_venues);
end $$;
rollback;
