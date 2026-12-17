begin;
set local lock_timeout = '5s';

-- Install after the delivery worker and the frontend using it are ready.
-- Storage needs SELECT to locate rows during existing Event/Post deletion.
-- Their existing restrictive policies still decide which rows may be removed.
create policy campuslink_protected_file_client_read on storage.objects
as restrictive for select to anon, authenticated using (
  bucket_id not in ('marketplace-images', 'club-post-images', 'club-event-images',
    'club-membership-proofs', 'student-avatars', 'club-avatars', 'club-covers')
  or (
    bucket_id in ('club-post-images', 'club-event-images')
    and storage.allow_any_operation(array['object.delete', 'object.delete_many'])
  )
);

-- Keep standard authenticated upload and deny signed upload reservation routes.
-- Existing bucket policies continue to enforce the reservation and uploader.
create policy campuslink_protected_file_client_upload on storage.objects
as restrictive for insert to anon, authenticated with check (
  bucket_id not in ('marketplace-images', 'club-post-images', 'club-event-images',
    'club-membership-proofs', 'student-avatars', 'club-avatars', 'club-covers')
  or (current_user = 'authenticated' and storage.allow_only_operation('object.upload'))
);

commit;
