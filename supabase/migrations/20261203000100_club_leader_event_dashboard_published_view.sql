-- PROPOSED / UNAPPLIED. Read filtering only: no tables, lifecycle writes or privilege changes.
-- Requires 20261129000700_club_event_cancellation_requests.sql.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $precondition$
BEGIN
  IF to_regprocedure('public.get_club_leader_event_dashboard(uuid,text,text,integer,integer)') IS NULL THEN
    RAISE EXCEPTION 'Install the existing Leader dashboard/cancellation-request RPC before this read correction.';
  END IF;
END;
$precondition$;
-- CREATE OR REPLACE preserves the existing function owner and ACL. No GRANT/REVOKE changes.
create or replace function public.get_club_leader_event_dashboard(
  p_club_id uuid, p_tab text default 'drafts', p_search text default '',
  p_limit integer default 20, p_offset integer default 0
) returns setof jsonb
language plpgsql stable security definer set search_path = '' as $$
declare at_time timestamptz := statement_timestamp();
begin
  -- Administrator status and Officer permissions confer no access here.
  if not campuslink_private.is_verified_student() or not exists (
    select 1 from public.clubs c where c.id=p_club_id
      and c.status='active' and c.leader_id=auth.uid()
  ) then
    raise exception using errcode='42501', message='Leader Event dashboard access denied.';
  end if;
  perform campuslink_private.moderation_page(p_limit,p_offset);
  if p_tab is null or p_tab not in ('drafts','pending_approval','published','needs_attention','history')
    or char_length(coalesce(p_search,''))>160 then
    raise exception using errcode='22023', message='Invalid dashboard filters.';
  end if;
  return query
  with source as materialized (
    select p.id plan_id,p.origin,p.status plan_status,p.version plan_version,p.created_at,p.updated_at,
      coalesce(p.proposer_name_snapshot,'Name unavailable') proposer_name,
      e.id event_id,e.version event_version,e.effective_revision_id,
      case when e.id is not null then campuslink_private.event_participation_state(e.id,at_time) end effective_status,
      -- Published fields always come from the effective revision, never rr/sr.
      coalesce(case when e.id is not null then er.title else d.title end,p.title,'Untitled Event') title,
      case when e.id is not null then er.starts_at else d.starts_at end starts_at,
      case when e.id is not null then er.ends_at else d.ends_at end ends_at,
      case when e.id is not null then er.campus_kind else coalesce(d.campus_kind,p.campus_kind) end campus_kind,
      case when e.id is not null then coalesce(ev.name,er.external_location)
        else coalesce(d.requested_venue,dv.name,d.external_location) end location,
      cr.id cancellation_request_id,cr.reason cancellation_request_reason,cr.requested_at cancellation_requested_at,
      coalesce(cr.administrator_name_snapshot,'Name unavailable') cancellation_administrator_name,
      cr.id is not null and campuslink_private.event_participation_state(e.id,at_time) in ('active','started','frozen') cancellation_request_pending,
      d.submitted_revision_id,sr.submitted_at,
      ir.decision initial_decision,ir.reason initial_reason,
      p.status='arrangements' and e.id is null and sr.campus_kind='on_campus'
        and d.submitted_revision_id is not null and d.submitted_plan_version=p.version
        and sr.leader_id_snapshot=c.leader_id and sr.leadership_revision=c.leadership_revision
        and sr.starts_at>at_time submission_current,
      q.id request_id,q.revision_id requested_revision_id,q.requested_at,
      rr.title requested_title,rr.starts_at requested_starts_at,rr.ends_at requested_ends_at,
      rr.campus_kind requested_campus_kind,coalesce(rv.name,rr.external_location) requested_location,
      qr.decision revision_decision,qr.reason revision_reason,
      q.expected_event_version=e.version and q.base_revision_id=e.effective_revision_id
        and rr.plan_id=p.id and rr.base_revision_id=q.base_revision_id
        and rr.leader_id_snapshot=c.leader_id and rr.leadership_revision=c.leadership_revision
        and q.requires_administrator and qr.id is null
        and e.status='published' and er.starts_at>at_time and rr.starts_at>at_time
        and campuslink_private.event_participation_state(e.id,at_time) in ('active','frozen') revision_pending,
      -- A negative review increments e.version once. Any subsequent lifecycle
      -- version change makes that decision historical, even on the same basis.
      q.expected_event_version+1=e.version and q.base_revision_id=e.effective_revision_id
        and rr.plan_id=p.id and rr.base_revision_id=q.base_revision_id
        and rr.leader_id_snapshot=c.leader_id and rr.leadership_revision=c.leadership_revision
        and q.requires_administrator and qr.decision in ('rejected','changes_requested')
        and e.status='published' and er.starts_at>at_time
        and campuslink_private.event_participation_state(e.id,at_time) in ('active','frozen') revision_attention_current
    from public.club_event_plans p join public.clubs c on c.id=p.club_id
    left join public.club_event_arrangement_drafts d on d.plan_id=p.id
    left join public.club_event_revisions sr on sr.id=d.submitted_revision_id
    left join public.club_event_reviews ir on ir.revision_id=sr.id
    left join public.club_events e on e.plan_id=p.id
    left join public.club_event_cancellation_requests cr on cr.event_id=e.id
    left join public.club_event_revisions er on er.id=e.effective_revision_id
    left join public.club_event_venues ev on ev.id=er.venue_id
    left join public.club_event_venues dv on dv.id=d.venue_id
    left join lateral (
      select x.* from public.club_event_change_requests x where x.event_id=e.id
      -- Mutation RPCs allocate monotonically increasing expected versions while
      -- holding the Event lock. Timestamps can tie within one transaction.
      order by x.expected_event_version desc,x.requested_at desc,x.id desc limit 1
    ) q on true
    left join public.club_event_revisions rr on rr.id=q.revision_id
    left join public.club_event_reviews qr on qr.revision_id=q.revision_id
    left join public.club_event_venues rv on rv.id=rr.venue_id
    where p.club_id=p_club_id and p.status<>'pending_concept'
  ), classified as materialized (
    select s.*,case
      when event_id is not null and effective_status in ('cancelled','completed') then 'history'
      when event_id is null and plan_status in ('cancelled','rejected') then 'history'
      when event_id is not null and cancellation_request_pending then 'needs_attention'
      when event_id is not null and revision_attention_current then 'needs_attention'
      when event_id is not null then 'published'
      when plan_status='arrangements' and submitted_revision_id is not null
        and initial_decision in ('rejected','changes_requested') then 'needs_attention'
      when plan_status='arrangements' and submitted_revision_id is not null
        and initial_decision is null and submission_current then 'pending_approval'
      when plan_status='arrangements' and submitted_revision_id is not null then 'needs_attention'
      else 'drafts' end category
    from source s
  )
  select jsonb_build_object(
    'plan_id',x.plan_id,'event_id',x.event_id,'origin',x.origin,'proposer_name',x.proposer_name,
    'category',case when p_tab='published' then 'published' else x.category end,'plan_status',x.plan_status,'effective_status',x.effective_status,
    'plan_version',x.plan_version,'event_version',x.event_version,
    'title',x.title,'starts_at',x.starts_at,'ends_at',x.ends_at,
    'campus_kind',x.campus_kind,'location',x.location,
    'created_at',x.created_at,'updated_at',x.updated_at,'server_now',at_time,
    'submitted_revision_id',x.submitted_revision_id,'submitted_at',x.submitted_at,
    'initial_decision',x.initial_decision,'initial_reason',x.initial_reason,
    'submission_current',coalesce(x.submission_current,false),
    'revision_request_id',x.request_id,'requested_revision_id',x.requested_revision_id,
    'revision_requested_at',x.requested_at,'revision_decision',x.revision_decision,
    'revision_reason',x.revision_reason,'revision_pending',coalesce(x.revision_pending,false),
    'revision_attention_current',coalesce(x.revision_attention_current,false),
    -- Derived presentation state, not a new persisted lifecycle status.
    'revision_state',case when x.request_id is null then 'none'
      when x.revision_pending then 'pending_approval'
      when x.revision_attention_current then x.revision_decision
      when x.requested_revision_id=x.effective_revision_id then 'applied'
      else 'historical' end,
    'pending_revision',case when x.revision_pending then jsonb_build_object(
      'request_id',x.request_id,'revision_id',x.requested_revision_id,'requested_at',x.requested_at,
      'title',x.requested_title,'starts_at',x.requested_starts_at,'ends_at',x.requested_ends_at,
      'campus_kind',x.requested_campus_kind,'location',x.requested_location) end,
    'cancellation_request_pending',coalesce(x.cancellation_request_pending,false),
    'cancellation_request',case when x.cancellation_request_id is not null then jsonb_build_object(
      'request_id',x.cancellation_request_id,'reason',x.cancellation_request_reason,
      'requested_at',x.cancellation_requested_at,'administrator_name',x.cancellation_administrator_name) end,
    'effective_revision_id',x.effective_revision_id
  ) from classified x
  -- Published is an overlapping lifecycle view. Other tabs keep their existing classification.
  -- Filter before search/order/pagination; one source row remains one result row.
  where (
    (p_tab='published' and x.event_id is not null and x.effective_status in ('active','started','frozen'))
    or (p_tab<>'published' and x.category=p_tab)
  )
    and strpos(lower(x.title),lower(btrim(coalesce(p_search,''))))>0
  order by x.updated_at desc,x.plan_id desc limit p_limit offset p_offset;
end;
$$;
NOTIFY pgrst, 'reload schema';
COMMIT;
