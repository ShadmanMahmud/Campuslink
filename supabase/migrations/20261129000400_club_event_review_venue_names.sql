-- PROPOSED: manual review/installation only. No historical records are changed.
begin;
set local lock_timeout='5s';
create function public.get_club_event_review_venue_names(p_plan_id uuid,p_revision_ids uuid[])
returns table(revision_id uuid,venue_name text)
language plpgsql stable security definer set search_path='' as $$
begin
 -- Reuse the exact current verified Leader / active club arrangements boundary.
 -- Administrator status alone does not confer this Leader-only access.
 perform public.get_club_event_arrangements(p_plan_id);
 if p_revision_ids is null or cardinality(p_revision_ids)>50
   or array_position(p_revision_ids,null) is not null then
   raise exception using errcode='22023',message='Provide at most 50 review revisions.';
 end if;
 return query select r.id,v.name
 from public.club_event_revisions r
 join public.club_event_reviews h on h.revision_id=r.id
 join public.club_event_venues v on v.id=h.alternative_venue_id
 where r.plan_id=p_plan_id and r.id=any(p_revision_ids)
 order by r.id;
 -- Disabled venues are intentionally included only through this plan's recorded
 -- suggestions. No capacity, enabled state, references or unrelated venues leak.
end $$;
revoke all on function public.get_club_event_review_venue_names(uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.get_club_event_review_venue_names(uuid,uuid[]) to authenticated;
notify pgrst,'reload schema';
commit;
