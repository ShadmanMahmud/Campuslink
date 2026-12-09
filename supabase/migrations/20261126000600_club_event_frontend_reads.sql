-- Frontend integration Stage 0: read-only Event APIs. Manual owner application.
-- Additive only: no existing RPC, policy, grant, or production row is changed.
begin;
set local lock_timeout='5s';
create index club_event_discovery_dates on public.club_event_revisions(starts_at,id);
create index club_event_change_event_page on public.club_event_change_requests(event_id,requested_at desc,id desc);

create function public.discover_club_events(p_club_id uuid default null,p_search text default '',
  p_period text default 'upcoming',p_sort text default 'soonest',p_limit integer default 20,p_offset integer default 0)
returns table(event_id uuid,club_id uuid,club_name text,title text,starts_at timestamptz,ends_at timestamptz,
  campus_kind text,location text,audience text,registration_mode text,fee_myr numeric,capacity integer,
  occupied bigint,available_places bigint,effective_status text,server_now timestamptz)
language plpgsql stable security definer set search_path='' as $$
declare at_time timestamptz:=statement_timestamp();
begin
  if not campuslink_private.is_verified_student() then raise exception using errcode='42501',message='Verified student access required.'; end if;
  perform campuslink_private.moderation_page(p_limit,p_offset);
  if p_period is null or p_period not in ('upcoming','started','completed') or p_sort is null or p_sort not in ('soonest','latest')
    or char_length(coalesce(p_search,''))>160 then raise exception using errcode='22023',message='Invalid Event discovery filters.'; end if;
  return query
  with authorized as materialized (
    select e.id,e.club_id,c.name,r.title,r.starts_at,r.ends_at,r.campus_kind,r.venue_id,r.external_location,
      r.audience,r.registration_mode,r.fee_myr,r.capacity,campuslink_private.event_participation_state(e.id,at_time) state
    from public.club_events e join public.clubs c on c.id=e.club_id join public.club_event_revisions r on r.id=e.effective_revision_id
    where c.status='active' and e.status in ('published','completed') and e.frozen_at is null
      and (p_club_id is null or c.id=p_club_id)
      and campuslink_private.event_recipient_eligible(e.id,auth.uid(),at_time)
  ), page as materialized (
    select a.* from authorized a where a.state=case p_period when 'upcoming' then 'active' else p_period end
      and strpos(lower(a.title),lower(btrim(coalesce(p_search,''))))>0
    order by case when p_sort='soonest' then a.starts_at end asc,
      case when p_sort='latest' then a.starts_at end desc,
      case when p_sort='soonest' then a.id end asc,case when p_sort='latest' then a.id end desc
    limit p_limit offset p_offset
  )
  select a.id,a.club_id,a.name,a.title,a.starts_at,a.ends_at,a.campus_kind,
    coalesce(a.external_location,(select v.name from public.club_event_venues v where v.id=a.venue_id)),
    a.audience,a.registration_mode,a.fee_myr,a.capacity,n.occupied,
    greatest(a.capacity::bigint-n.occupied,0::bigint),a.state,at_time
  from page a cross join lateral (select campuslink_private.event_occupied(a.id,at_time) occupied) n
  order by case when p_sort='soonest' then a.starts_at end asc,
    case when p_sort='latest' then a.starts_at end desc,
    case when p_sort='soonest' then a.id end asc,case when p_sort='latest' then a.id end desc;
end;
$$;

create function public.search_club_event_invite_candidates(p_event_id uuid,p_search text,p_mode text default 'name',p_limit integer default 10)
returns table(student_uuid uuid,display_name text,ambiguous_name boolean,has_confirmed_registration boolean,
  has_pending_invitation boolean,can_invite boolean)
language plpgsql stable security definer set search_path='' as $$
declare e public.club_events%rowtype; query_text text; at_time timestamptz:=statement_timestamp();
begin
  select * into e from public.club_events where id=p_event_id;
  if not found then raise exception using errcode='42501',message='Event organizer access denied.'; end if;
  -- This read helper checks verified Event roles, active club and pre-start,
  -- unfrozen effective state; it does not use membership-management permissions.
  perform campuslink_private.require_event_organizer(e,true,at_time);
  query_text:=lower(regexp_replace(p_search,'^[[:space:]]+|[[:space:]]+$','','g'));
  if p_mode is null or p_mode not in ('name','student_id') or query_text is null
    or char_length(query_text) not between 1 and 120 or (p_mode='name' and char_length(query_text)<3)
    or p_limit is null or p_limit not between 1 and 20 then
    raise exception using errcode='22023',message='Enter at least three name characters or an exact Student ID, with a valid result limit.';
  end if;
  if campuslink_private.event_occupied(e.id,at_time)>=(select r.capacity from public.club_event_revisions r where r.id=e.effective_revision_id) then
    raise exception using errcode='PT409',message='This Event has no available places.';
  end if;
  return query
  with id_matches as materialized (
    -- Count BEFORE eligibility: an unverified/ineligible duplicate is still
    -- ambiguous. Never identify which account or profile caused ambiguity.
    select p.id from public.profiles p where p_mode='student_id'
      and lower(regexp_replace(p.student_id,'^[[:space:]]+|[[:space:]]+$','','g'))=query_text limit 2
  ), eligible as materialized (
    select p.id,coalesce(nullif(btrim(p.full_name),''),'Name unavailable') name
    from public.profiles p where campuslink_private.event_recipient_eligible(e.id,p.id,at_time)
      and ((p_mode='name' and strpos(lower(coalesce(p.full_name,'')),query_text)>0)
        or (p_mode='student_id' and (select count(*) from id_matches)=1 and p.id in (select m.id from id_matches m)))
  ), candidates as (
    select p.*,count(*) over(partition by lower(p.name))>1 duplicate,
      exists(select 1 from public.club_event_registrations r where r.event_id=e.id and r.student_id=p.id and r.status='confirmed') confirmed,
      exists(select 1 from public.club_event_invitations i where i.event_id=e.id and i.recipient_id=p.id
        and campuslink_private.event_invitation_valid(i,at_time)) pending
    from eligible p
  )
  select p.id,p.name,p.duplicate,p.confirmed,p.pending,not p.confirmed and not p.pending
  from candidates p order by lower(p.name),p.id limit p_limit;
end;
$$;

create function public.get_club_event_capabilities(p_event_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.club_events%rowtype; c public.clubs%rowtype; r public.club_event_revisions%rowtype;
  reg public.club_event_registrations%rowtype; offer public.club_event_invitations%rowtype;
  at_time timestamptz:=statement_timestamp(); state text; eligible boolean; organizer boolean; leader boolean;
  occupied bigint; organization_open boolean; confirmed boolean; has_offer boolean;
begin
  if not campuslink_private.is_verified_student() then raise exception using errcode='42501',message='Event access denied.'; end if;
  select * into e from public.club_events where id=p_event_id;
  if not found then raise exception using errcode='42501',message='Event access denied.'; end if;
  select * into strict c from public.clubs where id=e.club_id;
  select * into strict r from public.club_event_revisions where id=e.effective_revision_id;
  -- Administrators and inactive-club current Leaders already have lifecycle
  -- inspection rights. Other callers must pass existing full/essential reads.
  if not campuslink_private.is_platform_administrator() and c.leader_id is distinct from auth.uid() then
    perform campuslink_private.event_participation_details(e.id);
  end if;
  state:=campuslink_private.event_participation_state(e.id,at_time);
  eligible:=campuslink_private.event_recipient_eligible(e.id,auth.uid(),at_time);
  leader:=coalesce(c.leader_id=auth.uid(),false);
  organizer:=c.status='active' and campuslink_private.club_event_role_eligible(c.id,auth.uid(),at_time);
  organization_open:=organizer and state='active' and r.starts_at>at_time;
  select * into reg from public.club_event_registrations v where v.event_id=e.id and v.student_id=auth.uid()
    order by (v.status='confirmed') desc,v.confirmed_at desc,v.id desc limit 1;
  confirmed:=coalesce(reg.status='confirmed',false);
  select * into offer from public.club_event_invitations i where i.event_id=e.id and i.recipient_id=auth.uid()
    and campuslink_private.event_invitation_valid(i,at_time) order by i.issued_at desc,i.id desc limit 1;
  has_offer:=offer.id is not null;
  occupied:=campuslink_private.event_occupied(e.id,at_time);
  return jsonb_build_object('event_id',e.id,'effective_status',state,'server_now',at_time,
    'registration_id',reg.id,'registration_status',reg.status,'confirmed_registration_id',case when confirmed then reg.id end,
    'pending_invitation_id',offer.id,'pending_invitation_expires_at',offer.expires_at,
    'invitation_milliseconds_remaining',case when has_offer then greatest(0::bigint,floor(extract(epoch from (offer.expires_at-at_time))*1000)::bigint) end,
    'is_current_leader',leader,'is_current_organizer',organizer,
    -- An existing valid offer already reserves its place: open registration can
    -- convert it even when the last place is reserved, just like Phase 4 writes.
    'can_register',coalesce(c.status='active' and state='active' and r.starts_at>at_time and eligible and not confirmed
      and r.registration_mode='open' and r.fee_myr=0 and (has_offer or occupied<r.capacity),false),
    'can_respond',has_offer,'can_withdraw',coalesce(confirmed and state in ('active','frozen') and r.starts_at>at_time,false),
    'can_invite',coalesce(organization_open and occupied<r.capacity,false),
    'can_view_participants',organizer,'can_view_invitations',organizer,'can_manage_participants',organization_open,
    -- General organizer workflow only; invitation-level can_cancel and issuer/
    -- current-Leader checks in cancel_club_event_invitation remain authoritative.
    'can_cancel_invitations',organization_open,
    -- Includes proposing frozen revisions, NOT bypassing administrator approval
    -- or changing the fixed freeze deadline directly.
    'can_edit_arrangements',coalesce(leader and c.status='active' and e.status='published'
      and state in ('active','frozen') and r.starts_at>at_time,false),
    -- Phase 5 intentionally permits current-Leader cancellation during an ongoing
    -- Event, but not after effective completion/cancellation. Do not narrow it.
    'can_cancel_event',coalesce(leader and c.status='active' and e.status='published' and state in ('active','frozen','started'),false));
end;
$$;

create function public.get_pending_club_event_revisions(p_club_id uuid default null,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
declare at_time timestamptz:=statement_timestamp();
begin
  perform campuslink_private.require_university_moderator();
  perform campuslink_private.moderation_page(p_limit,p_offset);
  return query
  with actionable as materialized (
    select q.*,e.plan_id,e.club_id,e.version event_version,c.name club_name,old_r.title event_title,
      r.starts_at,r.ends_at,r.venue_id,r.campus_kind,r.capacity,r.leader_id_snapshot,r.leadership_revision,
      campuslink_private.event_participation_state(e.id,at_time) state,
      e.frozen_at is not null and row(r.starts_at,r.ends_at,r.campus_kind,r.venue_id)
        is distinct from row(old_r.starts_at,old_r.ends_at,old_r.campus_kind,old_r.venue_id) frozen_reschedule
    from public.club_event_change_requests q join public.club_events e on e.id=q.event_id
      join public.clubs c on c.id=e.club_id join public.club_event_revisions r on r.id=q.revision_id
      join public.club_event_revisions old_r on old_r.id=e.effective_revision_id
    where q.requires_administrator and e.status='published' and c.status='active'
      and (p_club_id is null or c.id=p_club_id)
      and q.expected_event_version=e.version and q.base_revision_id=e.effective_revision_id and r.plan_id=e.plan_id
      and c.leader_id=r.leader_id_snapshot and c.leadership_revision=r.leadership_revision
      and campuslink_private.is_verified_student(c.leader_id)
      and not exists(select 1 from public.club_event_reviews h where h.revision_id=q.revision_id)
      and campuslink_private.event_participation_state(e.id,at_time) in ('active','frozen')
      and old_r.starts_at>at_time and r.starts_at>at_time
      -- Match approval preconditions, not merely the ability to reject a
      -- request. All checks precede pagination and remain snapshot hints.
      and r.capacity>=campuslink_private.event_occupied(e.id,at_time)
      and ((not exists(select 1 from public.club_event_invitations i where i.event_id=e.id)
        and not exists(select 1 from public.club_event_registrations g where g.event_id=e.id))
        or row(r.audience,r.registration_mode,r.fee_myr)
          is not distinct from row(old_r.audience,old_r.registration_mode,old_r.fee_myr))
      and (r.campus_kind<>'on_campus' or exists(select 1 from public.club_event_venues v
        where v.id=r.venue_id and v.enabled and (v.capacity is null or r.capacity<=v.capacity)))
      and (r.campus_kind<>'on_campus' or not exists(select 1 from public.club_event_reservations b
        where b.venue_id=r.venue_id and b.state='active' and b.event_id<>e.id
          and b.starts_at<r.ends_at and b.ends_at>r.starts_at))
  ), page as materialized (
    select q.* from actionable q order by q.requested_at,q.id limit p_limit offset p_offset
  )
  select jsonb_build_object('request_id',q.id,'event_id',q.event_id,'plan_id',q.plan_id,'club_id',q.club_id,'club_name',q.club_name,
    'event_title',q.event_title,'revision_id',q.revision_id,'base_revision_id',q.base_revision_id,
    'expected_event_version',q.expected_event_version,'event_version',q.event_version,'requested_at',q.requested_at,
    'reason',q.reason,'effective_status',q.state,'requires_external_availability_verification',q.campus_kind='on_campus',
    'requires_frozen_reschedule_authorization',q.frozen_reschedule,
    'revision',to_jsonb(r)-'submitted_by'-'leader_id_snapshot'-'leadership_revision',
    'venue_name',v.name,'venue_capacity',v.capacity,
    'occupied',campuslink_private.event_occupied(q.event_id,at_time),
    'venue_enabled',v.enabled,'has_booking_conflict',case when q.campus_kind='on_campus' then exists(
      select 1 from public.club_event_reservations b where b.venue_id=q.venue_id and b.state='active' and b.event_id<>q.event_id
        and b.starts_at<q.ends_at and b.ends_at>q.starts_at) else false end,'server_now',at_time)
  from page q join public.club_event_revisions r on r.id=q.revision_id left join public.club_event_venues v on v.id=q.venue_id
  order by q.requested_at,q.id;
end;
$$;

revoke all on function public.discover_club_events(uuid,text,text,text,integer,integer),
  public.search_club_event_invite_candidates(uuid,text,text,integer),public.get_club_event_capabilities(uuid),
  public.get_pending_club_event_revisions(uuid,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.discover_club_events(uuid,text,text,text,integer,integer),
  public.search_club_event_invite_candidates(uuid,text,text,integer),public.get_club_event_capabilities(uuid),
  public.get_pending_club_event_revisions(uuid,integer,integer) to authenticated;
notify pgrst,'reload schema';
commit;
