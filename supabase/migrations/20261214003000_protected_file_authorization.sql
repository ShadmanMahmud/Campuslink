begin;
set local lock_timeout = '5s';

-- Separate resource authorization from the provider operation checks. The
-- Storage wrappers keep their existing operation restrictions and share the
-- exact same resource decisions with file delivery.


create function campuslink_private.identity_photo_readable(p_bucket text,p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select from campuslink_private.identity_photo_assets a
    join campuslink_private.identity_photo_slots s on s.active_asset_id=a.id
    where a.bucket=p_bucket and a.canonical_path=p_path and a.state='validated'
      and campuslink_private.identity_photo_can_read(a.kind,a.subject_id)
  );
$$;

create or replace function public.identity_photo_object_access(p_bucket text,p_path text,p_action text)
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
    storage.allow_any_operation(array['object.get_authenticated','object.get_authenticated_info']) and campuslink_private.identity_photo_readable(p_bucket,p_path)
  else false end
$$;

create function campuslink_private.marketplace_peer_avatar_readable(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from campuslink_private.identity_photo_assets a
      join campuslink_private.identity_photo_slots s on s.active_asset_id=a.id
      where a.bucket='student-avatars' and a.kind='student_avatar' and a.state='validated'
        and a.canonical_path=p_path and campuslink_private.marketplace_peer_avatar_visible(a.subject_id));
$$;

create or replace function campuslink_private.marketplace_peer_avatar_object(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select storage.allow_any_operation(array['object.get_authenticated','object.get_authenticated_info']) and campuslink_private.marketplace_peer_avatar_readable(p_path);
$$;

create function campuslink_private.additional_peer_avatar_readable(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from campuslink_private.identity_photo_assets a
      join campuslink_private.identity_photo_slots s on s.active_asset_id=a.id
      where a.bucket='student-avatars' and a.kind='student_avatar' and a.state='validated'
        and a.canonical_path=p_path and a.subject_id<>auth.uid()
        and (exists(select from campuslink_private.peer_avatar_consents p
          where p.student_id=a.subject_id and p.feature='clubs'
            and (exists(select from public.clubs c where c.status='active'
              and campuslink_private.club_peer_avatar_access(c.id,a.subject_id))
            or exists(select from public.club_posts cp where cp.author_id=a.subject_id and not cp.is_deleted
              and campuslink_private.club_post_peer_avatar_access(a.subject_id,cp.id))))
        or exists(select from campuslink_private.peer_avatar_consents p
          where p.student_id=a.subject_id and p.feature='messaging'
            and exists(select from campuslink_private.messages m
              join campuslink_private.message_threads t on t.id=m.thread_id
              where m.author=a.subject_id and m.removed is null
                and (campuslink_private.message_peer_avatar_access(t,m,'student',null)
                  or campuslink_private.message_peer_avatar_access(t,m,'club',t.subject))))))
$$;

create or replace function campuslink_private.additional_peer_avatar_object(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select storage.allow_any_operation(array['object.get_authenticated','object.get_authenticated_info']) and campuslink_private.additional_peer_avatar_readable(p_path);
$$;

create function campuslink_private.club_payment_proof_readable(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select campuslink_private.is_verified_student() and exists(
    select from campuslink_private.club_payment_proofs p
    join public.club_membership_invitations i on i.id=p.invitation_id
    join public.clubs c on c.id=i.club_id
    where p.object_path=p_path and p.deleted_at is null and i.status='pending'
      and i.expires_at>statement_timestamp() and c.status='active'
      and (i.recipient_id=auth.uid() or c.leader_id=auth.uid())
      and p.state in ('submitted','accepted')
  );
$$;

create or replace function campuslink_private.club_payment_object_access(p_path text,p_upload boolean)
returns boolean language sql stable security definer set search_path='' as $$
  select case when p_upload is not true then
    storage.allow_any_operation(array['object.get_authenticated','object.get_authenticated_info']) and campuslink_private.club_payment_proof_readable(p_path)
  else campuslink_private.is_verified_student() and exists(
    select from campuslink_private.club_payment_proofs p join public.club_membership_invitations i on i.id=p.invitation_id
      join public.clubs c on c.id=i.club_id
    where p.object_path=p_path and p.deleted_at is null and i.status='pending' and i.expires_at>statement_timestamp()
      and c.status='active' and storage.allow_only_operation('object.upload')
      and i.recipient_id=auth.uid() and p.state='reserved'
      and p.created_at>statement_timestamp()-interval '15 minutes' and campuslink_private.club_payment_proof_required(i)
  ) end
$$;

revoke all on function campuslink_private.identity_photo_readable(text,text),
  campuslink_private.marketplace_peer_avatar_readable(text),
  campuslink_private.additional_peer_avatar_readable(text),
  campuslink_private.club_payment_proof_readable(text)
from public, anon, authenticated, service_role;

-- Return authorization only. The worker separately authenticates the caller
-- and fetches bytes using trusted credentials.

create function public.can_deliver_protected_file(p_bucket text, p_path text)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_path is null or length(p_path) not between 1 and 512
    or not exists (
      select from auth.sessions s
      where s.id::text = auth.jwt()->>'session_id'
        and s.user_id = auth.uid()
        and (s.not_after is null or s.not_after > statement_timestamp())
    )
    or not campuslink_private.student_request_allowed() then
    return false;
  end if;

  return exists (
    select from storage.objects o
    join storage.buckets b on b.id = o.bucket_id
    where o.bucket_id = p_bucket and o.name = p_path and not b.public
      and to_jsonb(o)->>'archived_at' is null
      and coalesce(to_jsonb(o)->>'is_delete_marker', 'false') = 'false'
      and case p_bucket
        when 'marketplace-images' then
          campuslink_private.marketplace_image_read(o.name, coalesce(o.owner_id, o.owner::text), o.created_at)
        when 'club-post-images' then public.club_post_image_access(o.name, 'read')
        when 'club-event-images' then public.club_event_image_access(o.name, 'read')
        when 'club-membership-proofs' then campuslink_private.club_payment_proof_readable(o.name)
        when 'club-avatars' then campuslink_private.identity_photo_readable(o.bucket_id, o.name)
        when 'club-covers' then campuslink_private.identity_photo_readable(o.bucket_id, o.name)
        when 'student-avatars' then campuslink_private.identity_photo_readable(o.bucket_id, o.name)
          or campuslink_private.marketplace_peer_avatar_readable(o.name)
          or campuslink_private.additional_peer_avatar_readable(o.name)
        else false
      end
  );
end;
$$;

revoke all on function public.can_deliver_protected_file(text, text) from public, anon, authenticated, service_role;
grant execute on function public.can_deliver_protected_file(text, text) to authenticated;

commit;
