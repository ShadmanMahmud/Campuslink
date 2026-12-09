-- PROPOSED / UNAPPLIED. Original requests and terminal outcomes are immutable.
BEGIN;
SET LOCAL lock_timeout='5s';
-- Short schema cutover only. Match club -> Event -> request ordering to drain writers
-- before FK/unique/trigger changes. Ordinary SELECTs continue on clubs/Events;
-- SELECT FOR UPDATE and writes wait. ACCESS EXCLUSIVE briefly blocks request reads.
-- Historical evidence scans are deliberately NOT run under these table locks.
LOCK TABLE public.clubs IN EXCLUSIVE MODE;
LOCK TABLE public.club_events IN EXCLUSIVE MODE;
LOCK TABLE public.club_event_cancellation_requests IN ACCESS EXCLUSIVE MODE;
ALTER TABLE public.club_event_cancellation_requests ADD CONSTRAINT club_event_cancellation_request_event_pair UNIQUE(id,event_id);
ALTER TABLE public.club_event_cancellation_requests DROP CONSTRAINT club_event_cancellation_requests_event_id_key;
CREATE INDEX club_event_cancellation_requests_history ON public.club_event_cancellation_requests(event_id,requested_at DESC,id DESC);
CREATE TABLE public.club_event_cancellation_request_outcomes(
 request_id uuid PRIMARY KEY,
 event_id uuid NOT NULL,
 outcome text NOT NULL CHECK(outcome IN ('withdrawn','resolved_by_reschedule','fulfilled_by_cancellation','closed_after_completion')),
 event_version bigint NOT NULL CHECK(event_version>0),
 revision_id uuid REFERENCES public.club_event_revisions(id),
 evidence_audit_id uuid REFERENCES public.club_event_audit(id),
 reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 1 AND 2000),
 effective_at timestamptz NOT NULL CHECK(isfinite(effective_at)),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK(isfinite(recorded_at)),
 actor_id uuid, actor_name_snapshot text, actor_is_system boolean NOT NULL,
 FOREIGN KEY(request_id,event_id) REFERENCES public.club_event_cancellation_requests(id,event_id),
 CHECK((actor_is_system AND actor_id IS NULL) OR (NOT actor_is_system AND actor_id IS NOT NULL)),
 CHECK((outcome='resolved_by_reschedule')=(revision_id IS NOT NULL))
);
ALTER TABLE public.club_event_cancellation_request_outcomes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.club_event_cancellation_request_outcomes FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER club_event_cancellation_outcome_immutable BEFORE UPDATE OR DELETE ON public.club_event_cancellation_request_outcomes
 FOR EACH ROW EXECUTE FUNCTION campuslink_private.club_event_immutable_record();
CREATE INDEX club_event_cancellation_outcomes_event ON public.club_event_cancellation_request_outcomes(event_id,effective_at,request_id);
CREATE TABLE campuslink_private.club_event_pending_cancellation_requests(
 event_id uuid PRIMARY KEY REFERENCES public.club_events(id),request_id uuid NOT NULL UNIQUE,
 FOREIGN KEY(request_id,event_id) REFERENCES public.club_event_cancellation_requests(id,event_id)
);
COMMENT ON TABLE campuslink_private.club_event_pending_cancellation_requests IS 'Private unclosed-work index, not authoritative pending business state. Terminal database-time states are excluded by cancellation_request_state before maintenance removes index rows.';
ALTER TABLE campuslink_private.club_event_pending_cancellation_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON campuslink_private.club_event_pending_cancellation_requests FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO campuslink_private.club_event_pending_cancellation_requests(event_id,request_id)
 SELECT event_id,id FROM public.club_event_cancellation_requests;

CREATE FUNCTION campuslink_private.cancellation_request_state(p_request uuid,p_at timestamptz)
RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(o.outcome,CASE campuslink_private.event_participation_state(r.event_id,p_at)
 WHEN 'cancelled' THEN 'fulfilled_by_cancellation' WHEN 'completed' THEN 'closed_after_completion' ELSE 'pending' END)
 FROM public.club_event_cancellation_requests r LEFT JOIN public.club_event_cancellation_request_outcomes o ON o.request_id=r.id WHERE r.id=p_request;
$$;
-- Terminal business time is independent of when maintenance happens to run.
CREATE FUNCTION campuslink_private.cancellation_request_terminal_at(e public.club_events,p_at timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE campuslink_private.event_participation_state(e.id,p_at)
 WHEN 'cancelled' THEN coalesce(e.cancelled_at,campuslink_private.event_cancellation_due(e,p_at))
 WHEN 'completed' THEN (SELECT ends_at FROM public.club_event_revisions WHERE id=e.effective_revision_id) END;
$$;
CREATE FUNCTION campuslink_private.close_cancellation_request(p_request uuid,p_outcome text,p_reason text,p_at timestamptz,
 p_revision uuid,p_version bigint,p_system boolean,p_audit uuid DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r public.club_event_cancellation_requests; e public.club_events; rp uuid;
BEGIN
 SELECT * INTO STRICT r FROM public.club_event_cancellation_requests WHERE id=p_request FOR UPDATE;
 SELECT * INTO STRICT e FROM public.club_events WHERE id=r.event_id;
 IF NOT EXISTS(SELECT 1 FROM campuslink_private.club_event_pending_cancellation_requests WHERE event_id=e.id AND request_id=r.id)
 OR EXISTS(SELECT 1 FROM public.club_event_cancellation_request_outcomes WHERE request_id=r.id) THEN RETURN false; END IF;
 IF p_revision IS NOT NULL THEN
  SELECT plan_id INTO rp FROM public.club_event_revisions WHERE id=p_revision;
  IF rp IS DISTINCT FROM e.plan_id THEN RAISE EXCEPTION USING errcode='23514',message='Resolution revision must belong to this Event.'; END IF;
 END IF;
 IF p_at<r.requested_at THEN RAISE EXCEPTION USING errcode='23514',message='Outcome cannot predate its request.'; END IF;
 INSERT INTO public.club_event_cancellation_request_outcomes(request_id,event_id,outcome,event_version,revision_id,evidence_audit_id,reason,effective_at,actor_id,actor_name_snapshot,actor_is_system)
 VALUES(r.id,e.id,p_outcome,p_version,p_revision,p_audit,btrim(p_reason),p_at,
 CASE WHEN NOT p_system THEN auth.uid() END,
 CASE WHEN p_system THEN 'System' ELSE (SELECT nullif(btrim(full_name),'') FROM public.profiles WHERE id=auth.uid()) END,p_system);
 DELETE FROM campuslink_private.club_event_pending_cancellation_requests WHERE event_id=e.id AND request_id=r.id;
 RETURN true;
END;
$$;
CREATE FUNCTION campuslink_private.guard_pending_cancellation_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.club_events; c uuid;
BEGIN
 SELECT club_id INTO c FROM public.club_events WHERE id=NEW.event_id;
 PERFORM 1 FROM public.clubs WHERE id=c FOR UPDATE;
 SELECT * INTO STRICT e FROM public.club_events WHERE id=NEW.event_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM campuslink_private.club_event_pending_cancellation_requests WHERE event_id=e.id) THEN
  RAISE EXCEPTION USING errcode='PT409',message='A pending cancellation request already exists.';
 END IF;
 IF NEW.revision_id<>e.effective_revision_id OR NEW.expected_event_version<>e.version THEN
  RAISE EXCEPTION USING errcode='PT409',message='Cancellation request basis changed.';
 END IF;
 RETURN NEW;
END;
$$;
CREATE FUNCTION campuslink_private.index_pending_cancellation_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 INSERT INTO campuslink_private.club_event_pending_cancellation_requests(event_id,request_id) VALUES(NEW.event_id,NEW.id);
 RETURN NEW;
END;
$$;
CREATE TRIGGER club_event_cancellation_pending_guard BEFORE INSERT ON public.club_event_cancellation_requests FOR EACH ROW EXECUTE FUNCTION campuslink_private.guard_pending_cancellation_request();
CREATE TRIGGER club_event_cancellation_pending_index AFTER INSERT ON public.club_event_cancellation_requests FOR EACH ROW EXECUTE FUNCTION campuslink_private.index_pending_cancellation_request();

CREATE FUNCTION campuslink_private.resolve_cancellation_on_event_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.club_event_cancellation_requests; original_r public.club_event_revisions; old_r public.club_event_revisions; new_r public.club_event_revisions; at_time timestamptz:=clock_timestamp();
BEGIN
 SELECT q.* INTO r FROM public.club_event_cancellation_requests q JOIN campuslink_private.club_event_pending_cancellation_requests p ON p.request_id=q.id WHERE p.event_id=NEW.id;
 IF r.id IS NULL THEN RETURN NEW; END IF;
 IF NEW.status IN ('cancelled','completed') THEN
  PERFORM campuslink_private.close_cancellation_request(r.id,CASE NEW.status WHEN 'cancelled' THEN 'fulfilled_by_cancellation' ELSE 'closed_after_completion' END,
    CASE NEW.status WHEN 'cancelled' THEN 'Event cancelled.' ELSE 'Event completed.' END,greatest(r.requested_at,campuslink_private.cancellation_request_terminal_at(NEW,at_time)),NULL,NEW.version,
    NEW.status='completed' OR NEW.cancelled_by_system);
 ELSIF NEW.status='published' AND NEW.effective_revision_id IS DISTINCT FROM OLD.effective_revision_id THEN
  SELECT * INTO STRICT original_r FROM public.club_event_revisions WHERE id=r.revision_id;
  SELECT * INTO STRICT old_r FROM public.club_event_revisions WHERE id=OLD.effective_revision_id;
  SELECT * INTO STRICT new_r FROM public.club_event_revisions WHERE id=NEW.effective_revision_id;
  IF original_r.plan_id=NEW.plan_id AND new_r.plan_id=NEW.plan_id AND old_r.plan_id=NEW.plan_id
   AND row(new_r.starts_at,new_r.ends_at) IS DISTINCT FROM row(old_r.starts_at,old_r.ends_at)
   AND row(new_r.starts_at,new_r.ends_at) IS DISTINCT FROM row(original_r.starts_at,original_r.ends_at)
   AND at_time>r.requested_at THEN
   IF NOT campuslink_private.is_verified_student() THEN RAISE EXCEPTION USING errcode='42501',message='Verified activation actor required.'; END IF;
   PERFORM campuslink_private.close_cancellation_request(r.id,'resolved_by_reschedule','Effective Event schedule changed after this request.',at_time,new_r.id,NEW.version,false);
  END IF;
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER club_event_cancellation_request_transition AFTER UPDATE OF effective_revision_id,status ON public.club_events
 FOR EACH ROW EXECUTE FUNCTION campuslink_private.resolve_cancellation_on_event_change();

-- Existing requests: require exact immutable activation audit + change request + review evidence.
-- No nearest-timestamp inference or special Event IDs. Unproven cases remain pending.
CREATE FUNCTION campuslink_private.reconcile_cancellation_request(p_event uuid) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE e public.club_events; r public.club_event_cancellation_requests; c uuid; evidence record; state text; at_time timestamptz;
BEGIN
 SELECT club_id INTO c FROM public.club_events WHERE id=p_event;
 PERFORM 1 FROM public.clubs WHERE id=c FOR UPDATE;
 SELECT * INTO STRICT e FROM public.club_events WHERE id=p_event FOR UPDATE;
 SELECT q.* INTO r FROM public.club_event_cancellation_requests q JOIN campuslink_private.club_event_pending_cancellation_requests p ON p.request_id=q.id WHERE p.event_id=e.id FOR UPDATE OF q;
 IF r.id IS NULL THEN RETURN 'unchanged'; END IF;
 -- Sample time AFTER all potentially blocking locks, not before waiting.
 at_time:=clock_timestamp();
 SELECT a.id audit_id,a.recorded_at,n.id revision_id,
  q.expected_event_version+CASE WHEN q.requires_administrator THEN 1 ELSE 0 END activation_version
 INTO evidence
 FROM public.club_event_audit a JOIN public.club_event_revisions n
  ON n.id::text=coalesce(a.after_data#>>'{revision,id}',a.after_data->>'id') AND n.plan_id=e.plan_id
 JOIN public.club_event_revisions b ON b.id::text=a.before_data->>'id' AND b.plan_id=e.plan_id
 JOIN public.club_event_revisions original ON original.id=r.revision_id AND original.plan_id=e.plan_id
 JOIN public.club_event_change_requests q ON q.event_id=e.id AND q.revision_id=n.id AND q.base_revision_id=b.id AND n.base_revision_id=b.id
 LEFT JOIN public.club_event_reviews review ON review.revision_id=n.id
 WHERE a.event_id=e.id AND a.plan_id=e.plan_id AND a.action='revision_activated' AND a.recorded_at>r.requested_at
  AND a.recorded_at<coalesce(e.cancelled_at,campuslink_private.event_cancellation_due(e,at_time),'infinity'::timestamptz)
  AND row(n.starts_at,n.ends_at) IS DISTINCT FROM row(original.starts_at,original.ends_at)
  AND row(n.starts_at,n.ends_at) IS DISTINCT FROM row(b.starts_at,b.ends_at)
  AND ((q.requires_administrator AND review.decision='approved' AND review.reviewed_at>r.requested_at AND review.reviewed_at<=a.recorded_at)
   OR (NOT q.requires_administrator AND b.campus_kind='off_campus' AND n.campus_kind='off_campus'))
 ORDER BY a.recorded_at,q.expected_event_version,a.id LIMIT 1;
 IF evidence.audit_id IS NOT NULL THEN
  PERFORM campuslink_private.close_cancellation_request(r.id,'resolved_by_reschedule','Historical effective reschedule verified from immutable activation audit.',evidence.recorded_at,evidence.revision_id,evidence.activation_version,true,evidence.audit_id);
  RETURN 'resolved_by_reschedule';
 END IF;
 state:=campuslink_private.event_participation_state(e.id,at_time);
 IF state IN ('cancelled','completed') THEN
  PERFORM campuslink_private.close_cancellation_request(r.id,CASE state WHEN 'cancelled' THEN 'fulfilled_by_cancellation' ELSE 'closed_after_completion' END,
   'Event reached its terminal lifecycle state.',greatest(r.requested_at,campuslink_private.cancellation_request_terminal_at(e,at_time)),NULL,e.version,true);
  RETURN state;
 END IF;
 RETURN 'unchanged';
END;
$$;
CREATE FUNCTION public.reconcile_club_event_cancellation_requests(p_limit integer DEFAULT 50,p_event_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item record; result text; examined integer:=0; resolved integer:=0; terminal integer:=0;
BEGIN
 IF NOT campuslink_private.is_verified_student() OR NOT campuslink_private.is_platform_administrator() THEN RAISE EXCEPTION USING errcode='42501',message='Administrator access required.'; END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION USING errcode='22023',message='Invalid reconciliation limit.'; END IF;
 FOR item IN SELECT p.event_id FROM campuslink_private.club_event_pending_cancellation_requests p JOIN public.club_events e ON e.id=p.event_id WHERE p_event_id IS NULL OR p.event_id=p_event_id ORDER BY e.club_id,e.id LIMIT p_limit LOOP
  IF NOT campuslink_private.is_platform_administrator() THEN RAISE EXCEPTION USING errcode='42501',message='Administrator access revoked.'; END IF;
  result:=campuslink_private.reconcile_cancellation_request(item.event_id);examined:=examined+1;
  IF result='resolved_by_reschedule' THEN resolved:=resolved+1; ELSIF result IN ('cancelled','completed') THEN terminal:=terminal+1; END IF;
 END LOOP;
 RETURN jsonb_build_object('examined',examined,'resolved_by_reschedule',resolved,'closed_terminal',terminal);
END;
$$;
CREATE FUNCTION public.withdraw_club_event_cancellation_request(p_request_id uuid,p_expected_event_version bigint,p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.club_event_cancellation_requests; e public.club_events; c uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT campuslink_private.is_verified_student() OR NOT campuslink_private.is_platform_administrator() THEN RAISE EXCEPTION USING errcode='42501',message='Administrator access required.'; END IF;
 SELECT * INTO r FROM public.club_event_cancellation_requests WHERE id=p_request_id;
 IF r.id IS NULL OR r.requested_by<>auth.uid() THEN RAISE EXCEPTION USING errcode='42501',message='Only the requesting administrator may withdraw.'; END IF;
 SELECT club_id INTO c FROM public.club_events WHERE id=r.event_id;
 PERFORM 1 FROM public.clubs WHERE id=c FOR UPDATE;
 SELECT * INTO STRICT e FROM public.club_events WHERE id=r.event_id FOR UPDATE;
 PERFORM 1 FROM public.club_event_cancellation_requests WHERE id=r.id FOR UPDATE;
 IF NOT campuslink_private.is_verified_student() OR NOT campuslink_private.is_platform_administrator() THEN RAISE EXCEPTION USING errcode='42501',message='Administrator access revoked.'; END IF;
 IF p_expected_event_version IS DISTINCT FROM e.version OR campuslink_private.cancellation_request_state(r.id,clock_timestamp())<>'pending' THEN RAISE EXCEPTION USING errcode='PT409',message='Request or Event changed. Refresh before withdrawal.'; END IF;
 IF p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION USING errcode='22023',message='Withdrawal reason required.'; END IF;
 IF NOT campuslink_private.close_cancellation_request(r.id,'withdrawn',p_reason,clock_timestamp(),NULL,e.version,false) THEN RAISE EXCEPTION USING errcode='PT409',message='Request is no longer pending.'; END IF;
 RETURN jsonb_build_object('request_id',r.id,'event_id',e.id,'status','withdrawn');
END;
$$;

CREATE OR REPLACE FUNCTION public.request_club_event_cancellation(p_event_id uuid,p_expected_version bigint,p_reason text)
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
  IF EXISTS (SELECT 1 FROM campuslink_private.club_event_pending_cancellation_requests WHERE event_id=e.id) THEN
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
      cr.id is not null and campuslink_private.cancellation_request_state(cr.id,at_time)='pending' cancellation_request_pending,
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
    left join lateral (select n.* from public.club_event_cancellation_requests n where n.event_id=e.id order by exists(select 1 from campuslink_private.club_event_pending_cancellation_requests active where active.request_id=n.id) desc,n.requested_at desc,n.id desc limit 1) cr on true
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
CREATE OR REPLACE FUNCTION public.get_club_event_cancellation_requests(
 p_event_id uuid DEFAULT NULL,p_club_id uuid DEFAULT NULL,p_pending_only boolean DEFAULT false,p_limit integer DEFAULT 20,p_offset integer DEFAULT 0)
RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE club uuid; at_time timestamptz:=statement_timestamp(); administrator boolean;
BEGIN
 IF auth.uid() IS NULL OR NOT campuslink_private.is_verified_student() THEN RAISE EXCEPTION USING errcode='42501',message='Private cancellation notice access denied.'; END IF;
 administrator:=campuslink_private.is_platform_administrator();
 IF p_event_id IS NOT NULL THEN
  SELECT club_id INTO club FROM public.club_events WHERE id=p_event_id;
  IF NOT FOUND OR (p_club_id IS NOT NULL AND p_club_id<>club) THEN RAISE EXCEPTION USING errcode='42501',message='Private cancellation notice access denied.'; END IF;
 ELSE club:=p_club_id; END IF;
 IF club IS NULL OR (NOT administrator AND NOT EXISTS(SELECT 1 FROM public.clubs WHERE id=club AND leader_id=auth.uid())) THEN RAISE EXCEPTION USING errcode='42501',message='Private cancellation notice access denied.'; END IF;
 PERFORM campuslink_private.moderation_page(p_limit,p_offset);
 IF p_pending_only IS NULL THEN RAISE EXCEPTION USING errcode='22023',message='Invalid notice filter.'; END IF;
 RETURN QUERY WITH scoped AS MATERIALIZED (
  SELECT r.*,e.club_id,e.version current_event_version,o.outcome,coalesce(o.effective_at,CASE WHEN campuslink_private.cancellation_request_state(r.id,at_time) IN ('fulfilled_by_cancellation','closed_after_completion') THEN greatest(r.requested_at,campuslink_private.cancellation_request_terminal_at(e,at_time)) END) effective_at,o.reason resolution_reason,o.actor_name_snapshot resolution_actor,
   o.revision_id resolution_revision_id,rev.revision_number resolution_revision_number,
   campuslink_private.cancellation_request_state(r.id,at_time) state
  FROM public.club_event_cancellation_requests r JOIN public.club_events e ON e.id=r.event_id
  LEFT JOIN public.club_event_cancellation_request_outcomes o ON o.request_id=r.id
  LEFT JOIN public.club_event_revisions rev ON rev.id=o.revision_id
  WHERE e.club_id=club AND (p_event_id IS NULL OR e.id=p_event_id)
 ) SELECT jsonb_build_object('request_id',id,'event_id',event_id,'club_id',club_id,'event_title',event_title_snapshot,
  'administrator_name',coalesce(administrator_name_snapshot,'Name unavailable'),'reason',reason,'requested_at',requested_at,'status',state,
  'can_withdraw',administrator AND requested_by=auth.uid() AND state='pending',
  'current_event_version',current_event_version,'resolution_at',effective_at,'resolution_reason',resolution_reason,
  'resolution_actor',resolution_actor,'resolution_revision_id',resolution_revision_id,'resolution_revision_number',resolution_revision_number)
 FROM scoped WHERE NOT p_pending_only OR state='pending'
 ORDER BY (state='pending') DESC,requested_at DESC,id DESC LIMIT p_limit OFFSET p_offset;
END;
$$;

REVOKE ALL ON FUNCTION campuslink_private.cancellation_request_state(uuid,timestamptz),
 campuslink_private.cancellation_request_terminal_at(public.club_events,timestamptz),
 campuslink_private.close_cancellation_request(uuid,text,text,timestamptz,uuid,bigint,boolean,uuid),
 campuslink_private.guard_pending_cancellation_request(),campuslink_private.index_pending_cancellation_request(),
 campuslink_private.resolve_cancellation_on_event_change(),campuslink_private.reconcile_cancellation_request(uuid)
 FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.withdraw_club_event_cancellation_request(uuid,bigint,text),public.reconcile_club_event_cancellation_requests(integer,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.withdraw_club_event_cancellation_request(uuid,bigint,text),public.reconcile_club_event_cancellation_requests(integer,uuid) TO authenticated;
ALTER FUNCTION public.withdraw_club_event_cancellation_request(uuid,bigint,text) OWNER TO postgres;
ALTER FUNCTION public.reconcile_club_event_cancellation_requests(integer,uuid) OWNER TO postgres;
-- Existing replaced public function owners/ACLs remain unchanged. Triggers need owner-level
-- internal access even when invoked after a definer RPC's scope; private tables have no policies.
ALTER TABLE public.club_event_cancellation_request_outcomes OWNER TO postgres;
ALTER TABLE campuslink_private.club_event_pending_cancellation_requests OWNER TO postgres;
ALTER FUNCTION campuslink_private.guard_pending_cancellation_request() OWNER TO postgres;
ALTER FUNCTION campuslink_private.index_pending_cancellation_request() OWNER TO postgres;
ALTER FUNCTION campuslink_private.resolve_cancellation_on_event_change() OWNER TO postgres;

-- Run the read-only preview BEFORE this migration. After schema COMMIT, run the
-- separately reviewed bounded supabase/maintenance/reconcile_club_event_cancellation_requests.sql
-- in later transactions.
-- The private pending projection is an unclosed-work index, not proof of effective state:
-- all public reads/mutations check cancellation_request_state against database time.
NOTIFY pgrst,'reload schema';
COMMIT;
