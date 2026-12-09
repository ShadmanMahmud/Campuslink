-- TEMPORARY DIAGNOSTICS ONLY. This is not an image-download fix.
-- Review before manual application. No change to the existing allow/deny logic.
-- Apply as the trusted project owner, as with the existing image migration.
-- After one failing GET, inspect Postgres logs for the message prefix below.
-- Never log object paths, JWTs, API keys, email addresses or account UUIDs.
-- Remove instrumentation using the companion diagnostics removal script.
-- Ordinary PostgREST RPC GET/POST calls cannot enable logging: their trusted
-- request.path is an RPC route, not one of the exact Storage GET routes below.
begin;
set local lock_timeout = '5s';

do $$ begin
  if to_regprocedure('public.club_post_image_access(text,text)') is null
    or to_regprocedure('storage.operation()') is null
    or to_regprocedure('storage.allow_only_operation(text)') is null then
    raise exception 'Required existing image access and Storage operation helpers are missing.';
  end if;
  if not exists(select 1 from pg_catalog.pg_policy
    where polrelid = 'storage.objects'::regclass and polname = 'club_post_images_read' and polcmd = 'r' and polpermissive)
    or not exists(select 1 from pg_catalog.pg_policy
    where polrelid = 'storage.objects'::regclass and polname = 'club_post_images_read_guard' and polcmd = 'r' and not polpermissive) then
    raise exception 'The expected existing image SELECT policies were not found. Review before applying.';
  end if;
end $$;

create function public.diagnose_club_post_image_read(p_bucket_id text, p_path text)
returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  target_post uuid;
  metadata_found boolean;
  verified boolean;
  operation_matches boolean;
  parent_readable boolean;
  image_readable boolean;
  allowed boolean;
  log_storage_get boolean;
begin
  if p_bucket_id is distinct from 'club-post-images' then return false; end if;
  select image.post_id into target_post
  from public.club_post_images as image where image.path = p_path;
  metadata_found := found;
  verified := coalesce(campuslink_private.is_verified_student(), false);
  operation_matches := coalesce(storage.allow_only_operation('object.get_authenticated'), false);
  parent_readable := coalesce(campuslink_private.can_read_club_post(target_post, auth.uid(), statement_timestamp()), false);
  image_readable := coalesce(public.club_post_image_access(p_path, 'read'), false);
  -- Exactly the previous SELECT gate, with NULL normalized to denied.
  allowed := operation_matches and image_readable;

  -- Method/path are transaction-local values supplied by the API server.
  -- Do not inspect request headers or trust caller-supplied RPC arguments as
  -- proof of the request origin. Reserved image paths contain UUIDs and an
  -- extension, so these exact comparisons require no URL decoding.
  log_storage_get := coalesce(
    current_setting('request.method', true) = 'GET'
    and split_part(current_setting('request.path', true), '?', 1) in (
      '/object/club-post-images/' || p_path,
      '/object/authenticated/club-post-images/' || p_path,
      '/storage/v1/object/club-post-images/' || p_path,
      '/storage/v1/object/authenticated/club-post-images/' || p_path
    ), false
  );
  -- Deliberately do not require operation_matches to log: a missing/wrong
  -- operation is one of the failures this temporary instrumentation diagnoses.
  if log_storage_get then
    raise log 'CampusLink club image read context: %', jsonb_build_object(
    -- current_user inside SECURITY DEFINER would be the function owner.
    -- The role GUC preserves the SET ROLE value supplied by Storage.
    'request_database_role', case
      when current_setting('role', true) in ('authenticated','anon','service_role','postgres','supabase_admin','supabase_storage_admin','none')
        then current_setting('role', true) else '<other>' end,
    'jwt_role', case
      when auth.role() in ('authenticated','anon','service_role') then auth.role() else '<other-or-unset>' end,
    'subject_present', auth.uid() is not null,
    'storage_operation', case
      when coalesce(storage.operation(), '') = '' then '<unset>'
      when storage.operation() ~ '^(storage[.])?[a-z_]+([.][a-z_]+){1,4}$'
        and char_length(storage.operation()) <= 100 then storage.operation()
      else '<unexpected>' end,
    'request_method', 'GET',
    'verified_student', verified,
    'image_metadata_found', metadata_found,
    'parent_readable', parent_readable,
    'operation_matches', operation_matches,
    'image_readable', image_readable,
    'read_allowed', allowed
    );
  end if;
  return allowed;
end;
$$;
revoke all on function public.diagnose_club_post_image_read(text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.diagnose_club_post_image_read(text,text) to authenticated;

-- Roles, permissive/restrictive behavior, and all other policies stay unchanged.
alter policy club_post_images_read on storage.objects
using(bucket_id = 'club-post-images' and public.diagnose_club_post_image_read(bucket_id, name));
alter policy club_post_images_read_guard on storage.objects
using(bucket_id <> 'club-post-images'
  or public.diagnose_club_post_image_read(bucket_id, name)
  or (storage.allow_any_operation(array['object.delete','object.delete_many'])
    and public.club_post_image_access(name, 'delete')));

notify pgrst, 'reload schema';
commit;
