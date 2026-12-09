begin;
set local lock_timeout = '5s';
-- These operation-scoped helpers are required to separate deletion from downloads.
do $$ begin
  if to_regprocedure('storage.allow_only_operation(text)') is null
    or to_regprocedure('storage.allow_any_operation(text[])') is null then
    raise exception 'This migration requires the current Supabase Storage operation helpers. Review the Storage version before applying.';
  end if;
end $$;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('club-post-images', 'club-post-images', false, 5242880, array['image/jpeg','image/png','image/webp']);

create table public.club_post_images (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id),
  post_id uuid references public.club_posts(id),
  uploader_id uuid not null,
  path text not null unique,
  mime_type text not null check(mime_type in ('image/jpeg','image/png','image/webp')),
  created_at timestamptz not null default clock_timestamp(),
  detached_at timestamptz,
  cleanup_by uuid,
  position integer not null default 0 check(position between 0 and 4),
  check(post_id is null or detached_at is null)
);
create index club_post_images_post on public.club_post_images(post_id) where post_id is not null;
create index club_post_images_pending on public.club_post_images(uploader_id, created_at) where post_id is null;
alter table public.club_post_images enable row level security;
revoke all on public.club_post_images from public, anon, authenticated, service_role;

-- Boolean-only Storage policy helper. Paths are looked up, never trusted or cast.
create function public.club_post_image_access(p_path text, p_action text)
returns boolean language sql stable security definer set search_path = '' as $$
  select campuslink_private.is_verified_student() and exists (
    select 1 from public.club_post_images as image
    left join public.club_posts as post on post.id = image.post_id
    left join public.clubs as club on club.id = image.club_id
    where image.path = p_path and case p_action
      when 'read' then image.post_id is not null
        and campuslink_private.can_read_club_post(image.post_id, auth.uid(), statement_timestamp())
      when 'upload' then image.post_id is null and image.detached_at is null
        and image.uploader_id = auth.uid() and image.created_at > statement_timestamp() - interval '1 hour'
        and campuslink_private.has_club_management_permission(image.club_id, auth.uid(), 'post_public', statement_timestamp())
      when 'delete' then
        (image.post_id is null and image.detached_at is not null and (image.uploader_id = auth.uid() or image.cleanup_by = auth.uid()
          or club.leader_id = auth.uid() or campuslink_private.is_platform_administrator()))
        or (post.is_deleted and (image.uploader_id = auth.uid() or post.author_id = auth.uid()
          or club.leader_id = auth.uid() or campuslink_private.is_platform_administrator()))
      else false end
  );
$$;
-- Restrictive guards also apply if older project-wide permissive policies exist.
create policy club_post_images_read on storage.objects for select to authenticated
using(bucket_id = 'club-post-images' and storage.allow_only_operation('object.get_authenticated') and public.club_post_image_access(name, 'read'));
create policy club_post_images_read_guard on storage.objects as restrictive for select to authenticated
using(bucket_id <> 'club-post-images' or (storage.allow_only_operation('object.get_authenticated') and public.club_post_image_access(name, 'read')) or (storage.allow_any_operation(array['object.delete','object.delete_many']) and public.club_post_image_access(name, 'delete')));
-- Delete requires SELECT in Storage; only cleanup-authorized metadata may also be selected.
create policy club_post_images_cleanup_select on storage.objects for select to authenticated
using(bucket_id = 'club-post-images' and storage.allow_any_operation(array['object.delete','object.delete_many']) and public.club_post_image_access(name, 'delete'));
create policy club_post_images_upload on storage.objects for insert to authenticated
with check(bucket_id = 'club-post-images' and storage.allow_only_operation('object.upload') and public.club_post_image_access(name, 'upload'));
create policy club_post_images_upload_guard on storage.objects as restrictive for insert to authenticated
with check(bucket_id <> 'club-post-images' or (storage.allow_only_operation('object.upload') and public.club_post_image_access(name, 'upload')));
create policy club_post_images_delete on storage.objects for delete to authenticated
using(bucket_id = 'club-post-images' and storage.allow_any_operation(array['object.delete','object.delete_many']) and public.club_post_image_access(name, 'delete'));
create policy club_post_images_delete_guard on storage.objects as restrictive for delete to authenticated
using(bucket_id <> 'club-post-images' or (storage.allow_any_operation(array['object.delete','object.delete_many']) and public.club_post_image_access(name, 'delete')));
create policy club_post_images_no_replace on storage.objects as restrictive for update to authenticated
using(bucket_id <> 'club-post-images') with check(bucket_id <> 'club-post-images');
create policy club_post_images_no_anon on storage.objects as restrictive for all to anon
using(bucket_id <> 'club-post-images') with check(bucket_id <> 'club-post-images');

create function public.reserve_club_post_image(p_club_id uuid, p_mime_type text)
returns table(image_id uuid, path text)
language plpgsql security definer set search_path = '' as $$
declare image public.club_post_images%rowtype;
begin
  perform campuslink_private.lock_club_for_membership(p_club_id, false, true);
  if not campuslink_private.has_club_management_permission(p_club_id, auth.uid(), 'post_public', clock_timestamp()) then
    raise exception using errcode = '42501', message = 'Image upload access denied.';
  end if;
  if p_mime_type is null or p_mime_type not in ('image/jpeg','image/png','image/webp') then
    raise exception using errcode = '22023', message = 'Choose JPEG, PNG or WebP images.';
  end if;
  if (select count(*) from public.club_post_images where club_id = p_club_id and uploader_id = auth.uid() and post_id is null
      and detached_at is null and created_at > clock_timestamp() - interval '1 hour') >= 20 then
    raise exception using errcode = 'PT422', message = 'Clean up unfinished uploads before trying again.';
  end if;
  image.id := gen_random_uuid();
  insert into public.club_post_images(id, club_id, uploader_id, path, mime_type)
  values(image.id, p_club_id, auth.uid(), auth.uid()::text || '/' || image.id::text ||
    case p_mime_type when 'image/jpeg' then '.jpg' when 'image/png' then '.png' else '.webp' end, p_mime_type)
  returning * into image;
  return query select image.id, image.path;
end;
$$;

create function public.get_club_post_images(p_post_ids uuid[])
returns table(image_id uuid, post_id uuid, path text)
language sql stable security definer set search_path = '' as $$
  select image.id, image.post_id, image.path from public.club_post_images as image
  where cardinality(p_post_ids) between 1 and 20 and image.post_id = any(p_post_ids)
    and campuslink_private.can_read_club_post(image.post_id, auth.uid(), statement_timestamp())
  order by image.post_id, image.position, image.id;
$$;

-- Called only by the atomic save wrappers, after club -> post locks.
create function campuslink_private.set_club_post_images(p_post_id uuid, p_image_ids uuid[])
returns void language plpgsql security invoker set search_path = '' as $$
declare post public.club_posts%rowtype; image public.club_post_images%rowtype; image_id uuid; ordinal integer := 0;
begin
  select * into strict post from public.club_posts where id = p_post_id for update;
  if p_image_ids is null or cardinality(p_image_ids) > 5
    or cardinality(p_image_ids) <> (select count(distinct id) from unnest(p_image_ids) as id) then
    raise exception using errcode = '22023', message = 'Choose up to five distinct images.';
  end if;
  foreach image_id in array p_image_ids loop
    select * into image from public.club_post_images where id = image_id for update;
    if not found or image.club_id <> post.club_id or image.detached_at is not null
      or (image.post_id is distinct from post.id and not (image.post_id is null and image.uploader_id = auth.uid()
        and image.created_at > clock_timestamp() - interval '1 hour')) then
      raise exception using errcode = '42501', message = 'Image attachment access denied.';
    end if;
    if not exists(select 1 from storage.objects where bucket_id = 'club-post-images' and name = image.path
      and metadata->>'mimetype' = image.mime_type and (metadata->>'size')::bigint between 1 and 5242880) then
      raise exception using errcode = '22023', message = 'An image upload is missing or invalid.';
    end if;
    ordinal := ordinal + 1;
  end loop;
  update public.club_post_images set post_id = null, detached_at = clock_timestamp(), cleanup_by = auth.uid()
  where post_id = post.id and not(id = any(p_image_ids));
  update public.club_post_images as attachment set post_id = post.id, position = selected.ordinality - 1
  from unnest(p_image_ids) with ordinality as selected(id, ordinality) where attachment.id = selected.id;
end;
$$;

create function public.create_club_post_with_images(p_club_id uuid, p_title text, p_body text, p_visibility text, p_image_ids uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare post_id uuid;
begin
  post_id := public.create_club_post(p_club_id, p_title, p_body, p_visibility);
  perform campuslink_private.set_club_post_images(post_id, p_image_ids);
  return post_id;
end;
$$;
create function public.edit_club_post_with_images(p_post_id uuid, p_expected_version bigint, p_title text, p_body text, p_visibility text, p_image_ids uuid[])
returns bigint language plpgsql security definer set search_path = '' as $$
declare version bigint;
begin
  version := public.edit_club_post(p_post_id, p_expected_version, p_title, p_body, p_visibility);
  perform campuslink_private.set_club_post_images(p_post_id, p_image_ids);
  return version;
end;
$$;

-- Browser cleanup uses the Storage API, never SQL deletion of Storage objects.
-- This read is independent of publishing authority and undeleted authored posts.
-- It returns only a boolean: no orphan paths or inactive-club metadata leak.
create function public.has_club_post_image_cleanup(p_club_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select campuslink_private.is_verified_student() and exists (
    select 1 from public.club_post_images as image join public.clubs as club on club.id = image.club_id
    where image.club_id = p_club_id
      and (public.club_post_image_access(image.path, 'delete')
        or (image.post_id is null and image.detached_at is null
          and image.created_at <= statement_timestamp() - interval '1 hour'
          and (image.uploader_id = auth.uid() or club.leader_id = auth.uid() or campuslink_private.is_platform_administrator())))
      and exists(select 1 from storage.objects as object where object.bucket_id = 'club-post-images' and object.name = image.path)
  );
$$;
create function public.abandon_club_post_images(p_club_id uuid, p_image_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform campuslink_private.lock_club_for_membership(p_club_id, false, false);
  if cardinality(p_image_ids) > 20 then raise exception using errcode = '22023', message = 'Too many images.'; end if;
  update public.club_post_images set detached_at = clock_timestamp(), cleanup_by = auth.uid()
  where club_id = p_club_id and uploader_id = auth.uid() and post_id is null and id = any(p_image_ids);
end;
$$;
create function public.get_my_club_image_cleanup(p_club_id uuid)
returns table(path text) language plpgsql security definer set search_path = '' as $$
begin
  perform campuslink_private.lock_club_for_membership(p_club_id, false, false);
  update public.club_post_images set detached_at = clock_timestamp(), cleanup_by = auth.uid()
  where club_id = p_club_id and post_id is null
    and (uploader_id = auth.uid() or campuslink_private.is_platform_administrator()
      or exists(select 1 from public.clubs as club where club.id = p_club_id and club.leader_id = auth.uid()))
    and detached_at is null and created_at <= clock_timestamp() - interval '1 hour';
  return query select image.path from public.club_post_images as image where image.club_id = p_club_id
    and public.club_post_image_access(image.path, 'delete')
    and exists(select 1 from storage.objects as object where object.bucket_id = 'club-post-images' and object.name = image.path)
  order by image.created_at, image.id limit 100;
end;
$$;
revoke all on function campuslink_private.set_club_post_images(uuid, uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.club_post_image_access(text,text), public.reserve_club_post_image(uuid,text),
  public.get_club_post_images(uuid[]), public.create_club_post_with_images(uuid,text,text,text,uuid[]),
  public.edit_club_post_with_images(uuid,bigint,text,text,text,uuid[]), public.get_my_club_image_cleanup(uuid),
  public.abandon_club_post_images(uuid,uuid[]), public.has_club_post_image_cleanup(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.club_post_image_access(text,text), public.reserve_club_post_image(uuid,text),
  public.get_club_post_images(uuid[]), public.create_club_post_with_images(uuid,text,text,text,uuid[]),
  public.edit_club_post_with_images(uuid,bigint,text,text,text,uuid[]), public.get_my_club_image_cleanup(uuid),
  public.abandon_club_post_images(uuid,uuid[]), public.has_club_post_image_cleanup(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
