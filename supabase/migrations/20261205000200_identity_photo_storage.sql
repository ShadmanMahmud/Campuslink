begin;
set local lock_timeout = '5s';
do $$
begin
  if to_regprocedure('storage.allow_only_operation(text)') is null
    or to_regprocedure('storage.allow_any_operation(text[])') is null
    or (select count(*) from pg_class
      where oid in ('storage.objects'::regclass,'storage.buckets'::regclass) and relrowsecurity) <> 2 then
    raise exception 'Identity photo policies require operation-aware Storage RLS.';
  end if;
  if exists(select 1 from storage.buckets where id in ('student-avatars','club-avatars','club-covers')
    or name in ('student-avatars','club-avatars','club-covers')) then
    raise exception 'Identity photo bucket already exists; review it before proceeding.';
  end if;
end $$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
select bucket,bucket,false,max_bytes,array['image/jpeg','image/png','image/webp']
from (values ('student-avatars',524288),('club-avatars',524288),('club-covers',2097152)) b(bucket,max_bytes);

create function public.identity_photo_object_access(p_bucket text,p_path text,p_action text)
returns boolean language sql stable security definer set search_path='' as $$
  select case p_action when 'upload' then
    storage.allow_only_operation('object.upload') and
    exists (select 1 from campuslink_private.identity_photo_assets a
      join campuslink_private.identity_photo_slots s on (s.kind,s.subject_id)=(a.kind,a.subject_id)
      where a.bucket=p_bucket and a.staged_path=p_path and a.actor_id=auth.uid()
        and a.state='reserved' and a.expires_at>statement_timestamp() and s.version=a.expected_version
        and exists(select 1 from campuslink_private.identity_photo_rollout where uploads_enabled)
        and (a.kind='student_avatar' or exists(select 1 from public.clubs c where c.id=a.subject_id and c.leadership_revision=a.leadership_revision))
        and campuslink_private.identity_photo_can_manage(a.kind,a.subject_id,auth.uid(),statement_timestamp()))
  when 'read' then
    storage.allow_any_operation(array['object.get_authenticated','object.get_authenticated_info']) and
    exists (select 1 from campuslink_private.identity_photo_assets a
      join campuslink_private.identity_photo_slots s on s.active_asset_id=a.id
      where a.bucket=p_bucket and a.canonical_path=p_path and a.state='validated'
        and campuslink_private.identity_photo_can_read(a.kind,a.subject_id))
  else false end
$$;
revoke all on function public.identity_photo_object_access(text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.identity_photo_object_access(text,text,text) to authenticated;

create policy identity_photo_read on storage.objects for select to authenticated using(
  bucket_id in ('student-avatars','club-avatars','club-covers') and public.identity_photo_object_access(bucket_id,name,'read'));
create policy identity_photo_read_guard on storage.objects as restrictive for select to authenticated using(
  bucket_id not in ('student-avatars','club-avatars','club-covers') or public.identity_photo_object_access(bucket_id,name,'read'));
create policy identity_photo_upload on storage.objects for insert to authenticated with check(
  bucket_id in ('student-avatars','club-avatars','club-covers') and public.identity_photo_object_access(bucket_id,name,'upload'));
create policy identity_photo_upload_guard on storage.objects as restrictive for insert to authenticated with check(
  bucket_id not in ('student-avatars','club-avatars','club-covers') or public.identity_photo_object_access(bucket_id,name,'upload'));
create policy identity_photo_no_update on storage.objects as restrictive for update to authenticated
  using(bucket_id not in ('student-avatars','club-avatars','club-covers'))
  with check(bucket_id not in ('student-avatars','club-avatars','club-covers'));
create policy identity_photo_no_delete on storage.objects as restrictive for delete to authenticated
  using(bucket_id not in ('student-avatars','club-avatars','club-covers'));
create policy identity_photo_no_anon on storage.objects as restrictive for all to anon
  using(bucket_id not in ('student-avatars','club-avatars','club-covers'))
  with check(bucket_id not in ('student-avatars','club-avatars','club-covers'));
-- Prevent client bucket administration even if an unrelated broad policy is added.
create policy identity_photo_bucket_admin_guard on storage.buckets as restrictive for all to anon,authenticated
  using(id not in ('student-avatars','club-avatars','club-covers'))
  with check(id not in ('student-avatars','club-avatars','club-covers'));
commit;
