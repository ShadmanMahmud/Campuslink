-- Manual removal of temporary diagnostics after collecting one failing GET.
-- Restores exactly the original image SELECT policies; does not change RLS scope.
-- Execute separately after the diagnostic migration and one captured request.
-- Remove instrumentation before applying any later corrective policy migration.
begin;
set local lock_timeout = '5s';
alter policy club_post_images_read on storage.objects
using(bucket_id = 'club-post-images'
  and storage.allow_only_operation('object.get_authenticated')
  and public.club_post_image_access(name, 'read'));
alter policy club_post_images_read_guard on storage.objects
using(bucket_id <> 'club-post-images'
  or (storage.allow_only_operation('object.get_authenticated') and public.club_post_image_access(name, 'read'))
  or (storage.allow_any_operation(array['object.delete','object.delete_many']) and public.club_post_image_access(name, 'delete')));
-- No CASCADE: unexpected dependencies cause a rollback instead of being removed.
drop function if exists public.diagnose_club_post_image_read(text,text);
notify pgrst, 'reload schema';
commit;
