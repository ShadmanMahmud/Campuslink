-- Separate photo rollout dependency. Excluded from the prototype's 14-file installation.
begin;

create function public.get_my_identity_photo_validation_state(p_asset_id uuid)
returns text language sql stable security definer set search_path='' as $$
  select a.state
  from campuslink_private.identity_photo_assets a
  where a.id=p_asset_id and a.actor_id=auth.uid()
    and a.state in ('reserved','validated') and a.expires_at>statement_timestamp()
    and exists(select from campuslink_private.identity_photo_rollout where uploads_enabled)
    and campuslink_private.identity_photo_can_manage(a.kind,a.subject_id,auth.uid(),statement_timestamp())
    and (a.kind='student_avatar' or exists(select from public.clubs c
      where c.id=a.subject_id and c.leadership_revision=a.leadership_revision));
$$;
revoke all on function public.get_my_identity_photo_validation_state(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.get_my_identity_photo_validation_state(uuid) to authenticated;

commit;
