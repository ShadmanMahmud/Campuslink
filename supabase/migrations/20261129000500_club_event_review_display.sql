-- PROPOSED read-only enrichment. Review manually; no approval/write RPC changes.
begin;
set local lock_timeout='5s';
create function public.get_club_event_review_display(p_revision_ids uuid[])
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
declare administrator boolean;
begin
 if not campuslink_private.is_verified_student() then
   raise exception using errcode='42501',message='Verified student access required.';
 end if;
 if p_revision_ids is null or cardinality(p_revision_ids)>50 or coalesce(array_ndims(p_revision_ids),1)<>1 then
   raise exception using errcode='22023',message='Provide at most 50 revisions.';
 end if;
 if array_position(p_revision_ids,null) is not null then
   raise exception using errcode='22023',message='Revision IDs must not be null.';
 end if;
 -- Empty verified requests disclose nothing and have no record authorization.
 if cardinality(p_revision_ids)=0 then return;end if;
 administrator:=campuslink_private.is_platform_administrator();
 -- Administrators see only official submissions, never unpublished private
 -- proposals/drafts, including dual-role administrator/Leader accounts.
 -- Non-administrator current Leaders retain own active-club plan access.
 if exists(select 1 from unnest(p_revision_ids) requested(id) where not exists(
   select 1 from public.club_event_revisions r join public.club_event_plans p on p.id=r.plan_id
   join public.clubs c on c.id=p.club_id where r.id=requested.id and
   ((not administrator and c.leader_id=auth.uid() and c.status='active') or
    (administrator and campuslink_private.official_event_revision(r.id))))) then
   raise exception using errcode='42501',message='Review record unavailable.';
 end if;
 -- Explicit contract allowlists: future columns must never become public just
 -- because they were added to either underlying table.
 return query select jsonb_build_object('revision',jsonb_build_object(
   'id',r.id,'plan_id',r.plan_id,'revision_number',r.revision_number,'base_revision_id',r.base_revision_id,
   'title',r.title,'description',r.description,'audience',r.audience,'campus_kind',r.campus_kind,
   'venue_id',r.venue_id,'requested_venue',r.requested_venue,'external_location',r.external_location,
   'starts_at',r.starts_at,'ends_at',r.ends_at,'expected_attendance',r.expected_attendance,'capacity',r.capacity,
   'registration_mode',r.registration_mode,'fee_myr',r.fee_myr,'submitted_at',r.submitted_at),
   'club_name',c.name,'original_venue_name',coalesce(v.name,r.requested_venue,r.external_location),
   'alternative_venue_name',av.name,
   'review',case when h.id is null then null else jsonb_build_object(
     'revision_id',h.revision_id,'decision',h.decision,'reviewer_name_snapshot',h.reviewer_name_snapshot,
     'reason',h.reason,'alternative_venue_id',h.alternative_venue_id,
     'alternative_starts_at',h.alternative_starts_at,'alternative_ends_at',h.alternative_ends_at,
     'reviewed_at',h.reviewed_at) end,
   'reviewer_name',coalesce(nullif(btrim(h.reviewer_name_snapshot),''),'University Administrator'))
 from public.club_event_revisions r join public.club_event_plans p on p.id=r.plan_id
 join public.clubs c on c.id=p.club_id left join public.club_event_reviews h on h.revision_id=r.id
 left join public.club_event_venues v on v.id=r.venue_id
 left join public.club_event_venues av on av.id=h.alternative_venue_id
 where r.id=any(p_revision_ids) order by r.submitted_at desc,r.id;
end $$;
revoke all on function public.get_club_event_review_display(uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.get_club_event_review_display(uuid[]) to authenticated;
notify pgrst,'reload schema';
commit;
