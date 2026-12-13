-- Hold peer-avatar access until live Storage revocation has been verified.
-- Retain all existing consent settings and the owner's photo access.
begin;

create policy identity_photo_owner_only_rollout_hold
  on storage.objects as restrictive for select to authenticated
  using (
    bucket_id is distinct from 'student-avatars'
    or public.identity_photo_object_access(bucket_id, name, 'read')
  );

revoke execute on function public.get_marketplace_listing_avatar(uuid),
  public.get_club_member_avatar(uuid, uuid),
  public.get_club_post_author_avatar(uuid),
  public.get_conversation_message_avatars(text, uuid, uuid, bigint[]),
  public.set_my_avatar_feature_visibility(boolean),
  public.set_my_peer_avatar_consent(text, boolean)
  from authenticated;

commit;
