-- Correct the operation mismatch confirmed by the hosted Storage diagnostics.
-- Run after the Club Post Images foundation. No upload/delete policies change.
-- Do not run the old diagnostic-removal script after applying this correction:
-- that script intentionally restores the older, incomplete read allowlist.
begin;
set local lock_timeout = '5s';

do $$ begin
  if to_regprocedure('storage.allow_any_operation(text[])') is null
    or to_regprocedure('public.club_post_image_access(text,text)') is null then
    raise exception 'Required Storage operation and club image authorization helpers are missing.';
  end if;
  if not exists(select 1 from pg_catalog.pg_policy
    where polrelid = 'storage.objects'::regclass and polname = 'club_post_images_read'
      and polcmd = 'r' and polpermissive)
    or not exists(select 1 from pg_catalog.pg_policy
    where polrelid = 'storage.objects'::regclass and polname = 'club_post_images_read_guard'
      and polcmd = 'r' and not polpermissive) then
    raise exception 'Expected club image SELECT policies are missing. Review before applying.';
  end if;
end $$;

-- Content GET plus authenticated metadata GET/HEAD used by Storage versions.
-- Every operation still requires the current parent-post audience check.
alter policy club_post_images_read on storage.objects
using (
  bucket_id = 'club-post-images'
  and storage.allow_any_operation(array[
    'object.get_authenticated',
    'object.get_authenticated_info',
    'object.head_authenticated_info'
  ])
  and public.club_post_image_access(name, 'read')
);

-- Update the restrictive guard as well; a permissive policy alone is not enough.
-- The unrelated-bucket bypass and existing cleanup branch are unchanged.
alter policy club_post_images_read_guard on storage.objects
using (
  bucket_id <> 'club-post-images'
  or (
    storage.allow_any_operation(array[
      'object.get_authenticated',
      'object.get_authenticated_info',
      'object.head_authenticated_info'
    ])
    and public.club_post_image_access(name, 'read')
  )
  or (
    storage.allow_any_operation(array['object.delete','object.delete_many'])
    and public.club_post_image_access(name, 'delete')
  )
);

-- Already absent in the live project after manual diagnostic removal.
-- Also retire it during a complete migration replay. No CASCADE.
drop function if exists public.diagnose_club_post_image_read(text,text);

notify pgrst, 'reload schema';
commit;
