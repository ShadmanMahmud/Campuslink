-- MANUAL READ-ONLY DIAGNOSTIC. This is not a migration and has not been executed.
-- Run as the project owner in Supabase SQL Editor, as one complete transaction.
-- Application data, policies, grants, tables and functions are not modified.
-- Part 2 deliberately simulates the current verified leader's documented Storage
-- request context. It does NOT reveal what the real HTTP request supplied.
-- All role/JWT/operation settings are transaction-local and rolled back.

begin read only;
set local statement_timeout = '15s';

-- Owner view: existence alone does not establish a current, readable object version.
select i.id as image_id,
  p.is_deleted as post_deleted,
  o.id is not null as storage_record_exists,
  to_jsonb(o)->>'archived_at' as storage_archived_at,
  to_jsonb(o)->>'is_delete_marker' as storage_delete_marker,
  to_jsonb(o)->>'version' as storage_version,
  o.metadata->>'size' as storage_size,
  o.metadata->>'mimetype' as storage_mime_type
from public.club_post_images i
join public.club_posts p on p.id = i.post_id
left join storage.objects o on o.bucket_id = 'club-post-images' and o.name = i.path
where p.id = 'bce43b29-2261-471a-9616-e5e1916e5de6'
order by i.id;

do $$
declare test_actor uuid;
begin
  select c.leader_id into test_actor
  from public.clubs c join public.club_posts p on p.club_id = c.id
  where p.id = 'bce43b29-2261-471a-9616-e5e1916e5de6';
  if test_actor is null or not campuslink_private.is_verified_student(test_actor) then
    raise exception 'A current verified leader is required for this diagnostic. No changes were made.';
  end if;
  perform set_config('request.jwt.claim.sub', test_actor::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub',test_actor,'role','authenticated')::text, true);
  perform set_config('storage.operation', 'storage.object.get_authenticated', true);
  perform set_config('request.method', 'GET', true);
end;
$$;

set local role authenticated;
set local row_security = on;

select current_user as effective_database_role,
  auth.uid() is not null as authenticated_subject_present,
  pg_has_role(current_user, 'anon', 'member') as inherits_anon_role,
  storage.operation() as simulated_storage_operation,
  storage.allow_only_operation('object.get_authenticated') as download_operation_matches;

with images as materialized (
  select * from public.get_club_post_images(array['bce43b29-2261-471a-9616-e5e1916e5de6'::uuid])
)
select image.image_id,
  public.club_post_image_access(image.path, 'read') as image_audience_check,
  exists (
    select 1 from storage.objects o
    where o.bucket_id = 'club-post-images' and o.name = image.path
  ) as storage_row_visible_with_rls
from images image
order by image.image_id;

rollback;
