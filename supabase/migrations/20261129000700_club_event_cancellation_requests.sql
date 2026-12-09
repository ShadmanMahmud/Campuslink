-- PROPOSED: private administrative notices only. Does not cancel or reschedule.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE public.club_event_cancellation_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL UNIQUE REFERENCES public.club_events(id),
  revision_id uuid NOT NULL REFERENCES public.club_event_revisions(id),
  expected_event_version bigint NOT NULL CHECK (expected_event_version > 0),
  requested_by uuid NOT NULL,
  administrator_name_snapshot text,
  event_title_snapshot text NOT NULL,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 2000),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(requested_at))
);
CREATE INDEX club_event_cancellation_requests_date ON public.club_event_cancellation_requests(requested_at DESC,id DESC);
ALTER TABLE public.club_event_cancellation_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.club_event_cancellation_requests FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER club_event_cancellation_request_immutable
  BEFORE UPDATE OR DELETE ON public.club_event_cancellation_requests
  FOR EACH ROW EXECUTE FUNCTION campuslink_private.club_event_immutable_record();

-- No status writes or lifecycle hooks: terminal status is computed against
-- database time, including effective cancellation before maintenance runs.
CREATE FUNCTION public.request_club_event_cancellation(p_event_id uuid,p_expected_version bigint,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.club_events; club uuid; request_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT campuslink_private.is_platform_administrator() THEN
    RAISE EXCEPTION USING errcode='42501',message='University administrator access required.';
  END IF;
  SELECT club_id INTO club FROM public.club_events WHERE id=p_event_id;
  IF NOT FOUND THEN RAISE EXCEPTION USING errcode='42501',message='Event unavailable.'; END IF;
  PERFORM 1 FROM public.clubs WHERE id=club FOR UPDATE;
  SELECT * INTO STRICT e FROM public.club_events WHERE id=p_event_id FOR UPDATE;
  IF NOT campuslink_private.is_platform_administrator() THEN
    RAISE EXCEPTION USING errcode='42501',message='University administrator access required.';
  END IF;
  IF p_expected_version IS DISTINCT FROM e.version THEN
    RAISE EXCEPTION USING errcode='PT409',message='Event changed. Reload before requesting cancellation.';
  END IF;
  IF e.status<>'published' OR campuslink_private.event_participation_state(e.id,clock_timestamp()) NOT IN ('active','started','frozen') THEN
    RAISE EXCEPTION USING errcode='PT422',message='Only a currently published Event can receive a cancellation request.';
  END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION USING errcode='22023',message='A cancellation reason of 1 to 2000 characters is required.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.club_event_cancellation_requests WHERE event_id=e.id) THEN
    RAISE EXCEPTION USING errcode='PT409',message='A cancellation request is already recorded for this Event.';
  END IF;
  INSERT INTO public.club_event_cancellation_requests(event_id,revision_id,expected_event_version,requested_by,
    administrator_name_snapshot,event_title_snapshot,reason)
  SELECT e.id,e.effective_revision_id,e.version,auth.uid(),
    (SELECT nullif(btrim(full_name),'') FROM public.profiles WHERE id=auth.uid()),r.title,btrim(p_reason)
  FROM public.club_event_revisions r WHERE r.id=e.effective_revision_id RETURNING id INTO request_id;
  RETURN request_id;
END;
$$;

CREATE FUNCTION public.get_club_event_cancellation_requests(
  p_event_id uuid DEFAULT NULL,p_club_id uuid DEFAULT NULL,p_pending_only boolean DEFAULT false,
  p_limit integer DEFAULT 20,p_offset integer DEFAULT 0)
RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE club uuid; at_time timestamptz:=statement_timestamp();
BEGIN
  IF auth.uid() IS NULL OR NOT campuslink_private.is_verified_student() THEN
    RAISE EXCEPTION USING errcode='42501',message='Private cancellation notice access denied.';
  END IF;
  IF p_event_id IS NOT NULL THEN
    SELECT club_id INTO club FROM public.club_events WHERE id=p_event_id;
    IF NOT FOUND OR (p_club_id IS NOT NULL AND p_club_id<>club) THEN
      RAISE EXCEPTION USING errcode='42501',message='Private cancellation notice access denied.';
    END IF;
  ELSE club:=p_club_id;
  END IF;
  IF club IS NULL OR (NOT campuslink_private.is_platform_administrator() AND NOT EXISTS (
    SELECT 1 FROM public.clubs WHERE id=club AND leader_id=auth.uid())) THEN
    RAISE EXCEPTION USING errcode='42501',message='Private cancellation notice access denied.';
  END IF;
  PERFORM campuslink_private.moderation_page(p_limit,p_offset);
  IF p_pending_only IS NULL THEN RAISE EXCEPTION USING errcode='22023',message='Invalid notice filter.'; END IF;
  RETURN QUERY
  WITH rows AS MATERIALIZED (
    SELECT n.*,e.club_id,campuslink_private.event_participation_state(e.id,at_time) state
    FROM public.club_event_cancellation_requests n JOIN public.club_events e ON e.id=n.event_id
    WHERE e.club_id=club AND (p_event_id IS NULL OR e.id=p_event_id)
  )
  SELECT jsonb_build_object('request_id',id,'event_id',event_id,'club_id',club_id,
    'event_title',event_title_snapshot,'administrator_name',coalesce(administrator_name_snapshot,'Name unavailable'),
    'reason',reason,'requested_at',requested_at,
    'status',CASE state WHEN 'cancelled' THEN 'event_cancelled' WHEN 'completed' THEN 'event_completed' ELSE 'pending' END)
  FROM rows WHERE NOT p_pending_only OR state IN ('active','started','frozen')
  ORDER BY requested_at DESC,id DESC LIMIT p_limit OFFSET p_offset;
END;
$$;
REVOKE ALL ON FUNCTION public.request_club_event_cancellation(uuid,bigint,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.get_club_event_cancellation_requests(uuid,uuid,boolean,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.request_club_event_cancellation(uuid,bigint,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_club_event_cancellation_requests(uuid,uuid,boolean,integer,integer) TO authenticated;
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
    'category',x.category,'plan_status',x.plan_status,'effective_status',x.effective_status,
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
  where x.category=p_tab
    and strpos(lower(x.title),lower(btrim(coalesce(p_search,''))))>0
  order by x.updated_at desc,x.plan_id desc limit p_limit offset p_offset;
end;
$$;


NOTIFY pgrst, 'reload schema';
COMMIT;
