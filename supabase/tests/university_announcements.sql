begin;
do $$
declare
  admin uuid := gen_random_uuid();
  student uuid := gen_random_uuid();
  item uuid := gen_random_uuid();
begin
  insert into auth.users values(admin,'fixture-admin@sd.taylors.edu.my',clock_timestamp()),(student,'fixture-user@sd.taylors.edu.my',clock_timestamp());
  insert into public.profiles(id,full_name,course) values(admin,'Fixture Admin','Computing'),(student,'Fixture Student','Computing');
  insert into campuslink_private.platform_administrators(user_id) values(admin);
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert public.save_university_announcement(item,0,'draft','Sample title','Sample body')=item;
  assert public.save_university_announcement(item,0,'draft','Sample title','Sample body')=item;
  perform set_config('request.jwt.claim.sub',student::text,true);
  assert not exists(select from public.list_university_announcements(false,item));
  begin
    perform public.save_university_announcement(item,1,'publish','Sample title','Sample body');
    raise exception 'Unauthorized publishing accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform public.save_university_announcement(item,1,'publish','Sample title','Sample body');
  begin
    perform public.save_university_announcement(item,1,'draft','Other title','Other body');
    raise exception 'Stale version accepted';
  exception when sqlstate 'PT409' then null; end;
  perform set_config('request.jwt.claim.sub',student::text,true);
  assert exists(select from public.list_university_announcements(false,item) where published_at is not null);
  perform set_config('request.jwt.claim.sub',admin::text,true);
  perform public.save_university_announcement(item,2,'archive',p_reason=>'Superseded');
  assert (select count(*)=3 from campuslink_private.university_announcement_audit where announcement_id=item);
  perform set_config('request.jwt.claim.sub',student::text,true);
  assert not exists(select from public.list_university_announcements(false,item));
end;
$$;
rollback;
