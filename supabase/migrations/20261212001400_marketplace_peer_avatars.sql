-- Optional photo follow-up after the separate identity-photo rollout and the
-- fourteen reviewed prototype migrations. Never included in their manifest.
begin;
set local lock_timeout='5s';

create function campuslink_private.marketplace_peer_avatar_visible(p_seller uuid)
returns boolean language sql stable set search_path='' as $$
  select coalesce(p_seller<>auth.uid(),false)
    and (select campuslink_private.marketplace_eligible())
    and campuslink_private.is_verified_student(p_seller)
    and exists(select from campuslink_private.identity_photo_preferences p
      where p.student_id=p_seller and p.allow_feature_display)
    and exists(select from public.marketplace_listings l where l.seller_id=p_seller);
$$;
revoke all on function campuslink_private.marketplace_peer_avatar_visible(uuid)
  from public,anon,authenticated,service_role;

create function public.get_marketplace_listing_avatar(p_listing_id uuid)
returns text language sql stable security definer set search_path='' as $$
  select a.canonical_path
  from public.marketplace_listings l
  join campuslink_private.identity_photo_slots s on s.kind='student_avatar' and s.subject_id=l.seller_id
  join campuslink_private.identity_photo_assets a on a.id=s.active_asset_id
  where l.id=p_listing_id and a.state='validated' and a.bucket='student-avatars'
    and campuslink_private.marketplace_peer_avatar_visible(l.seller_id);
$$;
revoke all on function public.get_marketplace_listing_avatar(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_marketplace_listing_avatar(uuid) to authenticated;

-- Keep the generic photo RPC self-only. Recheck the present Marketplace
-- authorization and owner opt-in on every authenticated object retrieval.
create function campuslink_private.marketplace_peer_avatar_object(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select storage.allow_any_operation(array['object.get_authenticated','object.get_authenticated_info'])
    and exists(select from campuslink_private.identity_photo_assets a
      join campuslink_private.identity_photo_slots s on s.active_asset_id=a.id
      where a.bucket='student-avatars' and a.kind='student_avatar' and a.state='validated'
        and a.canonical_path=p_path and campuslink_private.marketplace_peer_avatar_visible(a.subject_id));
$$;
revoke all on function campuslink_private.marketplace_peer_avatar_object(text) from public,anon,authenticated,service_role;
grant execute on function campuslink_private.marketplace_peer_avatar_object(text) to authenticated;

create policy marketplace_peer_avatar_read on storage.objects for select to authenticated using(
  bucket_id='student-avatars' and campuslink_private.marketplace_peer_avatar_object(name));
alter policy identity_photo_read_guard on storage.objects to authenticated using(
  bucket_id not in ('student-avatars','club-avatars','club-covers')
    or public.identity_photo_object_access(bucket_id,name,'read')
    or (bucket_id='student-avatars' and campuslink_private.marketplace_peer_avatar_object(name)));

commit;
