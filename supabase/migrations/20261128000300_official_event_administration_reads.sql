-- PROPOSED: official Event reads. Independent review/manual coordinated rollout.
-- Tightens administrator inspection; does not change club roles or write RPCs.
begin;
set local lock_timeout='5s';

create function campuslink_private.official_event_revision(p_revision uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.club_event_revisions r where r.id=p_revision and (
   exists(select 1 from public.club_events e where e.effective_revision_id=r.id)
   or exists(select 1 from public.club_event_change_requests q where q.revision_id=r.id)
   or exists(select 1 from public.club_event_reviews h where h.revision_id=r.id)
   or exists(select 1 from public.club_event_audit a where a.plan_id=r.plan_id and a.action='submitted'
     and a.after_data->'revision'->>'id'=r.id::text)));
$$;

create function public.get_admin_published_club_events(p_club_id uuid default null,p_category text default 'all',
 p_search text default '',p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform campuslink_private.require_university_moderator();
 perform campuslink_private.moderation_page(p_limit,p_offset);
 if p_category is null or p_category not in ('all','upcoming','ongoing','completed','frozen') or char_length(coalesce(p_search,''))>160 then
   raise exception using errcode='22023',message='Invalid published Event filters.';
 end if;
 return query with official as materialized (
   select e.*,r.title,r.description,r.starts_at,r.ends_at,r.audience,r.campus_kind,r.registration_mode,r.fee_myr,
     r.expected_attendance,r.capacity,coalesce(v.name,r.external_location) location,c.name club_name,c.status club_status,
     campuslink_private.event_participation_state(e.id,statement_timestamp()) effective_status
   from public.club_events e join public.club_event_revisions r on r.id=e.effective_revision_id
     join public.clubs c on c.id=e.club_id left join public.club_event_venues v on v.id=r.venue_id
   where p_club_id is null or e.club_id=p_club_id
 ) select jsonb_build_object('event_id',o.id,'plan_id',o.plan_id,'club_id',o.club_id,'club_name',o.club_name,
   'club_status',o.club_status,'title',o.title,'description',o.description,'starts_at',o.starts_at,'ends_at',o.ends_at,
   'location',o.location,'campus_kind',o.campus_kind,'audience',o.audience,'registration_mode',o.registration_mode,
   'fee_myr',o.fee_myr,'expected_attendance',o.expected_attendance,'capacity',o.capacity,
   'effective_status',o.effective_status,'published_at',o.published_at,'event_version',o.version,
   'effective_revision_id',o.effective_revision_id)
 from official o where o.effective_status<>'cancelled'
   and (p_category='all' or o.effective_status=case p_category when 'upcoming' then 'active' when 'ongoing' then 'started' else p_category end)
   and strpos(lower(o.title),lower(btrim(coalesce(p_search,''))))>0
 order by o.published_at desc,o.id desc limit p_limit offset p_offset;
end $$;

-- Unified official review ledger. Current unreviewed responses sort ahead of
-- decided history before pagination. No per-administrator unread/seen claims.
create function public.get_admin_club_event_review_cases(p_tab text default 'new_requests',p_club_id uuid default null,
 p_search text default '',p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform campuslink_private.require_university_moderator();
 perform campuslink_private.moderation_page(p_limit,p_offset);
 if p_tab is null or p_tab not in ('new_requests','responses') or char_length(coalesce(p_search,''))>160 then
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
   and ((p_tab='new_requests' and x.kind='initial' and not x.is_response and x.actionable)
     or (p_tab='responses' and (x.is_response or x.decision is not null or not coalesce(x.actionable,false))))
   and strpos(lower(x.title),lower(btrim(coalesce(p_search,''))))>0
 order by coalesce(x.actionable,false) desc,x.recorded_at desc,x.kind,x.case_id desc limit p_limit offset p_offset;
end $$;

create function public.get_admin_published_club_event(p_plan_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare p public.club_event_plans; r public.club_event_revisions; e public.club_events;
begin
 perform campuslink_private.require_university_moderator();
 select * into e from public.club_events where plan_id=p_plan_id;
 if e.id is null then
   raise exception using errcode='42501',message='Published Event record required.';
 end if;
 -- Inspection follows the exact effective foreign key, never the newest
 -- submitted/proposed revision or a mutable arrangement draft.
 select * into strict p from public.club_event_plans where id=e.plan_id;
 select * into strict r from public.club_event_revisions where id=e.effective_revision_id and plan_id=e.plan_id;
 return jsonb_build_object('plan',(to_jsonb(p)-'proposer_id'-'concept_decided_by') || jsonb_build_object(
   'title',r.title,'description',r.description,'audience',r.audience,'campus_kind',r.campus_kind,
   'registration_mode',r.registration_mode,'fee_myr',r.fee_myr,'concept_decision',null,
   'concept_leader_name_snapshot',null,'concept_decided_at',null,'concept_rejection_reason',null),
   'club_name',(select name from public.clubs where id=p.club_id),'club_status',(select status from public.clubs where id=p.club_id),
   'draft',null,'event',to_jsonb(e)-'cancellation_actor_id'-'lifecycle_authorization_id',
   'effective_status',campuslink_private.event_participation_state(e.id,statement_timestamp()),
   'effective_arrangements',to_jsonb(r)-'submitted_by'-'leader_id_snapshot'-'leadership_revision');
end $$;

create function public.get_admin_event_administration_version() returns integer
language plpgsql stable security definer set search_path='' as $$
begin perform campuslink_private.require_university_moderator(); return 1; end $$;

-- Existing direct read signatures remain but can no longer disclose concepts
-- or mutable drafts. Official submitted arrangements remain reviewable.
create or replace function public.get_admin_club_event_plan(p_plan_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare p public.club_event_plans; r public.club_event_revisions; e public.club_events;
begin
 perform campuslink_private.require_university_moderator();
 select * into p from public.club_event_plans where id=p_plan_id;
 select * into e from public.club_events where plan_id=p_plan_id;
 if e.id is not null then
   select * into r from public.club_event_revisions where id=e.effective_revision_id and plan_id=p_plan_id;
 else
   select x.* into r from public.club_event_revisions x where x.plan_id=p_plan_id and campuslink_private.official_event_revision(x.id)
     order by x.revision_number desc,x.id desc limit 1;
 end if;
 if r.id is null then raise exception using errcode='42501',message='Official submission or published Event required.'; end if;
 return jsonb_build_object('plan',(to_jsonb(p)-'proposer_id'-'concept_decided_by') || jsonb_build_object(
   'title',r.title,'description',r.description,'audience',r.audience,'campus_kind',r.campus_kind,
   'registration_mode',r.registration_mode,'fee_myr',r.fee_myr,'concept_decision',null,
   'concept_leader_name_snapshot',null,'concept_decided_at',null,'concept_rejection_reason',null),
   'club_name',(select name from public.clubs where id=p.club_id),'club_status',(select status from public.clubs where id=p.club_id),
   'draft',null,'event',case when e.id is not null then to_jsonb(e)-'cancellation_actor_id'-'lifecycle_authorization_id' end,
   'effective_status',case when e.id is not null then campuslink_private.event_participation_state(e.id,statement_timestamp()) end);
end $$;

create or replace function public.get_admin_club_event_revisions(p_plan_id uuid,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform campuslink_private.require_university_moderator(); perform campuslink_private.moderation_page(p_limit,p_offset);
 return query select jsonb_build_object('revision',to_jsonb(r)-'submitted_by'-'leader_id_snapshot'-'leadership_revision',
   'review',(select to_jsonb(h)-'reviewer_id' from public.club_event_reviews h where h.revision_id=r.id),
   'is_effective',exists(select 1 from public.club_events e where e.effective_revision_id=r.id),
   'booking',(select jsonb_build_object('state',b.state,'starts_at',b.starts_at,'ends_at',b.ends_at,'closed_at',b.closed_at)
     from public.club_event_reservations b where b.revision_id=r.id order by b.created_at desc,b.id desc limit 1))
 from public.club_event_revisions r where r.plan_id=p_plan_id and campuslink_private.official_event_revision(r.id)
 order by r.revision_number desc,r.id desc limit p_limit offset p_offset;
end $$;

create or replace function public.get_admin_club_event_audit(p_plan_id uuid,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform campuslink_private.require_university_moderator(); perform campuslink_private.moderation_page(p_limit,p_offset);
 return query select jsonb_build_object('action',a.action,'actor_name',coalesce(a.actor_name_snapshot,'Name unavailable'),
   'actor_is_system',a.actor_is_system,'reason',a.reason,'recorded_at',a.recorded_at)
 from public.club_event_audit a where a.plan_id=p_plan_id
   and (a.event_id is not null or a.action in ('submitted','reviewed','published'))
   and exists(select 1 from public.club_event_revisions r where r.plan_id=p_plan_id and campuslink_private.official_event_revision(r.id))
 order by a.recorded_at desc,a.id desc limit p_limit offset p_offset;
end $$;

-- Administrator Storage reads are limited to official revision attachments.
-- Actual Club Leaders retain their independent private-draft access.
create or replace function public.club_event_image_access(p_path text,p_action text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare i public.club_event_images; leader boolean; a timestamptz:=statement_timestamp();
begin
 if not campuslink_private.is_verified_student() or p_action is null or p_action not in ('read','upload','delete') then return false; end if;
 select * into i from public.club_event_images where path=p_path;
 if not found then return false; end if;
 if i.retired_at is not null and p_action<>'delete' then return false; end if;
 leader:=exists(select 1 from public.club_event_plans p join public.clubs c on c.id=p.club_id
   where p.id=i.plan_id and c.leader_id=auth.uid() and c.status='active');
 if p_action='upload' then
   return leader and i.uploader_id=auth.uid() and i.created_at>a-interval '1 hour'
     and (exists(select 1 from public.club_event_plans where id=i.plan_id and status='arrangements')
       or exists(select 1 from public.club_events e join public.club_event_revisions r on r.id=e.effective_revision_id where e.plan_id=i.plan_id and e.status='published' and r.starts_at>a and campuslink_private.event_participation_state(e.id,a)<>'cancelled'));
 elsif p_action='delete' then
   return i.retired_at is not null and (leader or i.uploader_id=auth.uid() or campuslink_private.is_platform_administrator())
     and not exists(select 1 from public.club_event_revision_images where image_id=i.id)
     and not exists(select 1 from public.club_event_arrangement_drafts where photo_ids @> array[i.id]);
 elsif p_action<>'read' then return false; end if;
 if campuslink_private.is_platform_administrator() and exists(
   select 1 from public.club_event_revision_images x where x.image_id=i.id
     and campuslink_private.official_event_revision(x.revision_id)) then return true; end if;
 if leader and (not exists(select 1 from public.club_events where plan_id=i.plan_id)
   or exists(select 1 from public.club_events e where e.plan_id=i.plan_id and campuslink_private.event_participation_state(e.id,a)<>'cancelled')) then return true; end if;
 return exists(select 1 from public.club_event_revision_images x join public.club_events e on e.effective_revision_id=x.revision_id
   join public.clubs c on c.id=e.club_id
   where x.image_id=i.id and c.status='active'
   and campuslink_private.event_participation_state(e.id,a)<>'cancelled'
   and ((e.frozen_at is null and campuslink_private.event_recipient_eligible(e.id,auth.uid(),a))
     or campuslink_private.club_event_role_eligible(c.id,auth.uid(),a)));
end $$;

-- Retire the broad concepts/drafts listing; retain the explicit official audit
-- detail functions above for submitted cases and published/cancelled history.
revoke execute on function public.get_admin_club_events(uuid,text,text,integer,integer) from public,anon,authenticated,service_role;
revoke all on function campuslink_private.official_event_revision(uuid) from public,anon,authenticated,service_role;
revoke all on function public.get_admin_published_club_events(uuid,text,text,integer,integer),
 public.get_admin_club_event_review_cases(text,uuid,text,integer,integer),public.get_admin_published_club_event(uuid),
 public.get_admin_event_administration_version() from public,anon,authenticated,service_role;
grant execute on function public.get_admin_published_club_events(uuid,text,text,integer,integer),
 public.get_admin_club_event_review_cases(text,uuid,text,integer,integer),public.get_admin_published_club_event(uuid),
 public.get_admin_event_administration_version() to authenticated;
notify pgrst,'reload schema';
commit;
