-- PROPOSED additive read correction. Do not execute automatically.
-- Migration 003 is deployed and remains unchanged. The old read RPC retains
-- its first-request/response contract for existing clients.
-- This queue partitions the same authoritative cases BEFORE pagination:
-- all actionable initial/revised requests, versus nonactionable history.
-- No write RPC, approval requirement, role grant or RLS policy is changed.
begin;
set local lock_timeout='5s';
create function public.get_admin_club_event_review_queue(p_tab text default 'pending_approvals',p_club_id uuid default null,
 p_search text default '',p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform campuslink_private.require_university_moderator();
 perform campuslink_private.moderation_page(p_limit,p_offset);
 if p_tab is null or p_tab not in ('pending_approvals','review_history') or char_length(coalesce(p_search,''))>160 then
   raise exception using errcode='22023',message='Invalid review filters.';
 end if;
 return query with cases as materialized (
   select 'initial'::text kind,r.id case_id,p.id plan_id,e.id event_id,c.id club_id,c.name club_name,r.title,
     r.id revision_id,r.submitted_at recorded_at,r.starts_at,r.ends_at,coalesce(r.requested_venue,v.name,r.external_location) location,
     coalesce(nullif(btrim(lp.full_name),''),'Name unavailable') leader_name,h.decision,h.reason,h.reviewed_at,
     coalesce(h.reviewer_name_snapshot,'Name unavailable') administrator_name,
     exists(select 1 from public.club_event_revisions earlier where earlier.plan_id=p.id and earlier.revision_number<r.revision_number
       and campuslink_private.official_event_revision(earlier.id)) is_response,
     p.status='arrangements' and e.id is null and c.status='active' and c.leader_id=r.leader_id_snapshot
       and c.leadership_revision=r.leadership_revision and campuslink_private.is_verified_student(c.leader_id)
       and d.submitted_revision_id=r.id and d.submitted_plan_version=p.version and h.id is null and r.starts_at>statement_timestamp() actionable
   from public.club_event_revisions r join public.club_event_plans p on p.id=r.plan_id join public.clubs c on c.id=p.club_id
     left join public.club_events e on e.plan_id=p.id left join public.club_event_arrangement_drafts d on d.plan_id=p.id
     left join public.club_event_reviews h on h.revision_id=r.id left join public.profiles lp on lp.id=c.leader_id
     left join public.club_event_venues v on v.id=r.venue_id
   where r.campus_kind='on_campus' and campuslink_private.official_event_revision(r.id)
     and not exists(select 1 from public.club_event_change_requests q where q.revision_id=r.id)
     -- Venue resolution creates a second official revision, not a second case.
     and not exists(select 1 from public.club_event_audit a where a.plan_id=p.id and a.action='reviewed'
       and a.after_data->>'resolved_revision_id'=r.id::text)
   union all
   select 'revision',q.id,p.id,e.id,c.id,c.name,r.title,r.id,q.requested_at,r.starts_at,r.ends_at,
     coalesce(v.name,r.external_location),coalesce(nullif(btrim(lp.full_name),''),'Name unavailable'),
     h.decision,h.reason,h.reviewed_at,coalesce(h.reviewer_name_snapshot,'Name unavailable'),true,
     q.requires_administrator and q.expected_event_version=e.version and q.base_revision_id=e.effective_revision_id
       and c.status='active' and c.leader_id=r.leader_id_snapshot and c.leadership_revision=r.leadership_revision
       and campuslink_private.is_verified_student(c.leader_id) and h.id is null and er.starts_at>statement_timestamp()
       and r.starts_at>statement_timestamp() and campuslink_private.event_participation_state(e.id,statement_timestamp()) in ('active','frozen')
       and r.capacity>=campuslink_private.event_occupied(e.id,statement_timestamp())
       and ((not exists(select 1 from public.club_event_invitations i where i.event_id=e.id)
         and not exists(select 1 from public.club_event_registrations g where g.event_id=e.id))
         or row(r.audience,r.registration_mode,r.fee_myr) is not distinct from row(er.audience,er.registration_mode,er.fee_myr))
       and (r.campus_kind<>'on_campus' or exists(select 1 from public.club_event_venues v where v.id=r.venue_id and v.enabled and (v.capacity is null or r.capacity<=v.capacity)))
       and (r.campus_kind<>'on_campus' or not exists(select 1 from public.club_event_reservations b where b.venue_id=r.venue_id and b.state='active' and b.event_id<>e.id and b.starts_at<r.ends_at and b.ends_at>r.starts_at))
   from public.club_event_change_requests q join public.club_events e on e.id=q.event_id
     join public.club_event_plans p on p.id=e.plan_id join public.clubs c on c.id=e.club_id
     join public.club_event_revisions r on r.id=q.revision_id join public.club_event_revisions er on er.id=e.effective_revision_id
     left join public.club_event_reviews h on h.revision_id=r.id left join public.profiles lp on lp.id=c.leader_id
     left join public.club_event_venues v on v.id=r.venue_id
   where q.requires_administrator
   union all
   select 'cancellation',e.id,p.id,e.id,c.id,c.name,r.title,r.id,
     coalesce(e.cancelled_at,campuslink_private.event_cancellation_due(e,statement_timestamp())),r.starts_at,r.ends_at,
     coalesce(v.name,r.external_location),coalesce(nullif(btrim(lp.full_name),''),'Name unavailable'),'cancelled',
     coalesce(e.cancellation_reason,'Lifecycle cancellation deadline reached.'),e.cancelled_at,
     coalesce((select nullif(btrim(ap.full_name),'') from public.profiles ap where ap.id=e.cancellation_actor_id),
       case when e.cancelled_by_system or e.cancelled_at is null then 'System' else 'Name unavailable' end),true,false
   from public.club_events e join public.club_event_plans p on p.id=e.plan_id join public.clubs c on c.id=e.club_id
     join public.club_event_revisions r on r.id=e.effective_revision_id left join public.profiles lp on lp.id=c.leader_id
     left join public.club_event_venues v on v.id=r.venue_id
   where campuslink_private.event_participation_state(e.id,statement_timestamp())='cancelled'
 ) select jsonb_build_object('kind',x.kind,'case_id',x.case_id,'plan_id',x.plan_id,'event_id',x.event_id,'club_id',x.club_id,
   'club_name',x.club_name,'title',x.title,'revision_id',x.revision_id,'recorded_at',x.recorded_at,
   'starts_at',x.starts_at,'ends_at',x.ends_at,'location',x.location,'leader_name',x.leader_name,
   'decision',x.decision,'reason',x.reason,'reviewed_at',x.reviewed_at,'administrator_name',x.administrator_name,
   'actionable',coalesce(x.actionable,false),'is_response',x.is_response)
 from cases x where (p_club_id is null or x.club_id=p_club_id)
   and ((p_tab='pending_approvals' and coalesce(x.actionable,false))
     or (p_tab='review_history' and not coalesce(x.actionable,false)))
   and strpos(lower(x.title),lower(btrim(coalesce(p_search,''))))>0
 order by coalesce(x.actionable,false) desc,x.recorded_at desc,x.kind,x.case_id desc limit p_limit offset p_offset;
end $$;

revoke all on function public.get_admin_club_event_review_queue(text,uuid,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.get_admin_club_event_review_queue(text,uuid,text,integer,integer) to authenticated;
notify pgrst,'reload schema';
commit;
