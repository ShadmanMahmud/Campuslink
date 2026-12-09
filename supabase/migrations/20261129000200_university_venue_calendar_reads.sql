-- PROPOSED. Independent review/manual execution only.
begin;
set local lock_timeout='5s';
create function campuslink_private.venue_window_within_hours(p_start timestamptz,p_end timestamptz,p_prepare integer,p_cleanup integer)
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce(isfinite(p_start) and isfinite(p_end) and p_prepare between 0 and 1440 and p_cleanup between 0 and 1440
   and p_end>p_start
   and (p_start-p_prepare*interval '1 minute') at time zone 'Asia/Kuala_Lumpur'
     >= date_trunc('day',(p_start-p_prepare*interval '1 minute') at time zone 'Asia/Kuala_Lumpur')+interval '8 hours'
   and (p_end+p_cleanup*interval '1 minute') at time zone 'Asia/Kuala_Lumpur'
     <= date_trunc('day',(p_start-p_prepare*interval '1 minute') at time zone 'Asia/Kuala_Lumpur')+interval '1 day',false);
$$;
create function public.get_university_venue_policy() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform campuslink_private.require_university_moderator();
 return jsonb_build_object('timezone','Asia/Kuala_Lumpur','opens','08:00','closes','24:00','enforced',false);
end $$;
create function public.get_admin_university_venues(p_search text default '',p_limit integer default 20,p_offset integer default 0)
returns table(venue_id uuid,name text,capacity integer,enabled boolean,version bigint,availability_source text,availability_reference text)
language plpgsql stable security definer set search_path='' as $$
begin
 perform campuslink_private.require_university_moderator();perform campuslink_private.moderation_page(p_limit,p_offset);
 if p_search is null or char_length(p_search)>160 then raise exception using errcode='22023',message='Invalid venue search.';end if;
 return query select v.id,v.name,v.capacity,v.enabled,v.version,v.availability_source,v.availability_reference
 from public.club_event_venues v where strpos(lower(v.name),lower(btrim(p_search)))>0 order by v.name,v.id limit p_limit offset p_offset;
end $$;
create function public.get_admin_university_venue(p_venue_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v public.club_event_venues;
begin
 perform campuslink_private.require_university_moderator();
 select * into v from public.club_event_venues where id=p_venue_id;
 if not found then raise exception using errcode='PT409',message='Venue no longer exists.';end if;
 return jsonb_build_object('venue',jsonb_build_object('venue_id',v.id,'name',v.name,'capacity',v.capacity,'enabled',v.enabled,
   'version',v.version,'availability_source',v.availability_source,'availability_reference',v.availability_reference),
   'policy',public.get_university_venue_policy());
end $$;
create function public.get_admin_venue_calendar(p_venue_id uuid,p_from timestamptz,p_to timestamptz,
 p_history boolean default false,p_limit integer default 50,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform campuslink_private.require_university_moderator();perform campuslink_private.moderation_page(p_limit,p_offset);
 if p_venue_id is null or p_history is null or p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
   or p_to<=p_from or p_to-p_from>interval '42 days' then raise exception using errcode='22023',message='Choose a calendar range of at most 42 days.';end if;
 return query with bookings as (
   select b.*,r.title,c.name club_name from public.club_event_reservations b join public.club_event_revisions r on r.id=b.revision_id
   join public.club_events e on e.id=b.event_id join public.clubs c on c.id=e.club_id
   where b.venue_id=p_venue_id and ((not p_history and (b.state='active' or exists(select 1 from public.club_event_venue_buffer_holds hold where hold.reservation_id=b.id))) or (p_history and b.state<>'active'))
 ), entries as (
   select 'booking'::text kind,b.id entry_id,b.id booking_id,b.event_id,b.revision_id,b.title,b.club_name,b.starts_at,b.ends_at,b.state from bookings b
   union all select 'preparation',b.id,b.id,b.event_id,b.revision_id,b.title,b.club_name,b.starts_at-b.preparation_minutes*interval '1 minute',b.starts_at,b.state
     from bookings b where b.preparation_minutes>0 and not p_history
   union all select 'cleanup',b.id,b.id,b.event_id,b.revision_id,b.title,b.club_name,b.ends_at,b.ends_at+b.cleanup_minutes*interval '1 minute',b.state
     from bookings b where b.cleanup_minutes>0 and not p_history
   union all
   select 'request',r.id,null::uuid,null::uuid,r.id,r.title,c.name,r.starts_at,r.ends_at,'pending'
   from public.club_event_arrangement_drafts d join public.club_event_plans p on p.id=d.plan_id
   join public.club_event_revisions r on r.id=d.submitted_revision_id join public.clubs c on c.id=p.club_id
   where not p_history and r.venue_id=p_venue_id and p.status='arrangements' and c.status='active' and c.leader_id=r.leader_id_snapshot
   and c.leadership_revision=r.leadership_revision and campuslink_private.is_verified_student(c.leader_id)
   and d.submitted_plan_version=p.version and not exists(select 1 from public.club_events e where e.plan_id=p.id)
   and not exists(select 1 from public.club_event_reviews h where h.revision_id=r.id)
   union all
   select 'request',q.id,null::uuid,e.id,r.id,r.title,c.name,r.starts_at,r.ends_at,'pending'
   from public.club_event_change_requests q join public.club_events e on e.id=q.event_id
   join public.club_event_revisions r on r.id=q.revision_id join public.clubs c on c.id=e.club_id
   where not p_history and r.venue_id=p_venue_id and q.requires_administrator and e.status='published' and q.expected_event_version=e.version
   and q.base_revision_id=e.effective_revision_id and c.status='active' and c.leader_id=r.leader_id_snapshot
   and c.leadership_revision=r.leadership_revision and campuslink_private.is_verified_student(c.leader_id)
   and campuslink_private.event_participation_state(e.id,statement_timestamp()) in ('active','frozen')
   and not exists(select 1 from public.club_event_reviews h where h.revision_id=r.id)
 ) select jsonb_build_object('kind',x.kind,'entry_id',x.entry_id,'booking_id',x.booking_id,'event_id',x.event_id,'revision_id',x.revision_id,
   'title',x.title,'club_name',x.club_name,'starts_at',x.starts_at,'ends_at',x.ends_at,'state',x.state)
 from entries x where x.starts_at<p_to and x.ends_at>p_from order by x.starts_at,x.kind,x.entry_id limit p_limit offset p_offset;
end $$;
-- Typed requests have no registered venue assignment. Keep them out of a
-- venue-specific occupancy grid, but expose an independently paginated inbox.
-- Search is literal request text, NOT venue resolution or availability.
create function public.get_admin_unresolved_venue_requests(p_from timestamptz,p_to timestamptz,
 p_search text default '',p_limit integer default 50,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform campuslink_private.require_university_moderator();perform campuslink_private.moderation_page(p_limit,p_offset);
 if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
   or p_to<=p_from or p_to-p_from>interval '42 days' or p_search is null or char_length(p_search)>300 then
   raise exception using errcode='22023',message='Choose a range of at most 42 days and valid requested-venue search.';end if;
 return query select jsonb_build_object('kind','unresolved_request','assignment_state','unassigned',
   'revision_id',r.id,'plan_id',p.id,'plan_version',p.version,'venue_id',null,'booking_id',null,
   'requested_venue',r.requested_venue,'title',r.title,'club_name',c.name,
   'starts_at',r.starts_at,'ends_at',r.ends_at,'submitted_at',r.submitted_at,
   'expected_attendance',r.expected_attendance,'capacity',r.capacity,'state','pending')
 from public.club_event_arrangement_drafts d join public.club_event_plans p on p.id=d.plan_id
 join public.club_event_revisions r on r.id=d.submitted_revision_id join public.clubs c on c.id=p.club_id
 where r.campus_kind='on_campus' and r.venue_id is null and r.requested_venue is not null
   and p.status='arrangements' and c.status='active' and c.leader_id=r.leader_id_snapshot
   and c.leadership_revision=r.leadership_revision and campuslink_private.is_verified_student(c.leader_id)
   and d.submitted_plan_version=p.version and not exists(select 1 from public.club_events e where e.plan_id=p.id)
   and not exists(select 1 from public.club_event_reviews h where h.revision_id=r.id)
   and r.starts_at<p_to and r.ends_at>p_from
   and strpos(lower(r.requested_venue),lower(btrim(p_search)))>0
 order by r.starts_at,r.submitted_at,r.id limit p_limit offset p_offset;
end $$;
create function public.get_admin_venue_booking(p_booking_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform campuslink_private.require_university_moderator();
 select jsonb_build_object('booking_id',b.id,'event_id',b.event_id,'plan_id',b.plan_id,'revision_id',b.revision_id,'venue_id',b.venue_id,
   'title',r.title,'club_name',c.name,'venue_name',v.name,'starts_at',b.starts_at,'ends_at',b.ends_at,'state',b.state,
   'preparation_minutes',b.preparation_minutes,'cleanup_minutes',b.cleanup_minutes,'capacity',r.capacity,'expected_attendance',r.expected_attendance,
   'within_hours',campuslink_private.venue_window_within_hours(b.starts_at,b.ends_at,b.preparation_minutes,b.cleanup_minutes)) into result
 from public.club_event_reservations b join public.club_event_revisions r on r.id=b.revision_id
 join public.club_events e on e.id=b.event_id join public.clubs c on c.id=e.club_id join public.club_event_venues v on v.id=b.venue_id where b.id=p_booking_id;
 if result is null then raise exception using errcode='PT409',message='Booking no longer available.';end if;
 return result;
end $$;
create function public.get_admin_venue_options(p_revision_id uuid,p_starts_at timestamptz,p_ends_at timestamptz,
 p_venue_id uuid default null,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
declare r public.club_event_revisions;
begin
 perform campuslink_private.require_university_moderator();perform campuslink_private.moderation_page(p_limit,p_offset);
 select * into r from public.club_event_revisions where id=p_revision_id;
 if r.id is null or not exists(select 1 from public.club_event_arrangement_drafts d join public.club_event_plans p on p.id=d.plan_id
   join public.clubs c on c.id=p.club_id where d.submitted_revision_id=r.id and d.submitted_plan_version=p.version
   and p.status='arrangements' and c.status='active' and c.leader_id=r.leader_id_snapshot and c.leadership_revision=r.leadership_revision
   and campuslink_private.is_verified_student(c.leader_id) and not exists(select 1 from public.club_event_reviews h where h.revision_id=r.id)) then
   raise exception using errcode='PT409',message='Submission changed. Return to the review queue.';end if;
 if p_starts_at is null or p_ends_at is null or not isfinite(p_starts_at) or not isfinite(p_ends_at)
   or p_starts_at<=statement_timestamp() or p_ends_at<=p_starts_at then raise exception using errcode='22023',message='Choose a future ordered schedule.';end if;
 return query select jsonb_build_object('venue_id',v.id,'name',v.name,'capacity',v.capacity,'preparation_minutes',coalesce(s.preparation_minutes,0),
 'cleanup_minutes',coalesce(s.cleanup_minutes,0),'available', (public.get_university_venue_policy()->>'enforced')::boolean
   and campuslink_private.venue_window_within_hours(p_starts_at,p_ends_at,coalesce(s.preparation_minutes,0),coalesce(s.cleanup_minutes,0))
   and not exists(select 1 from public.club_event_venue_buffer_holds h where h.venue_id=v.id
     and campuslink_private.venue_buffer_window(h.starts_at,h.ends_at,h.preparation_minutes,h.cleanup_minutes)
       && campuslink_private.venue_buffer_window(p_starts_at,p_ends_at,coalesce(s.preparation_minutes,0),coalesce(s.cleanup_minutes,0))),
 'policy_enforced',(public.get_university_venue_policy()->>'enforced')::boolean)
 from public.club_event_venues v left join public.club_event_venue_buffer_settings s on s.venue_id=v.id
 where v.enabled and (v.capacity is null or v.capacity>=r.capacity) and (p_venue_id is null or v.id=p_venue_id)
 order by v.name,v.id limit p_limit offset p_offset;
end $$;
revoke all on function campuslink_private.venue_window_within_hours(timestamptz,timestamptz,integer,integer) from public,anon,authenticated,service_role;
revoke all on function public.get_university_venue_policy(),public.get_admin_university_venues(text,integer,integer),public.get_admin_university_venue(uuid),
 public.get_admin_venue_calendar(uuid,timestamptz,timestamptz,boolean,integer,integer),public.get_admin_venue_booking(uuid),
 public.get_admin_unresolved_venue_requests(timestamptz,timestamptz,text,integer,integer),
 public.get_admin_venue_options(uuid,timestamptz,timestamptz,uuid,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.get_university_venue_policy(),public.get_admin_university_venues(text,integer,integer),public.get_admin_university_venue(uuid),
 public.get_admin_venue_calendar(uuid,timestamptz,timestamptz,boolean,integer,integer),public.get_admin_venue_booking(uuid),
 public.get_admin_unresolved_venue_requests(timestamptz,timestamptz,text,integer,integer),
 public.get_admin_venue_options(uuid,timestamptz,timestamptz,uuid,integer,integer) to authenticated;
notify pgrst,'reload schema';
commit;
