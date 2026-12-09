-- Proposed. Apply after the existing cancellation lifecycle, buffers and integrity migrations.
BEGIN;
SET LOCAL lock_timeout='5s';

CREATE TABLE public.club_event_venue_reclamations (
  reservation_id uuid PRIMARY KEY REFERENCES public.club_event_reservations(id),
  event_id uuid NOT NULL REFERENCES public.club_events(id),
  revision_id uuid NOT NULL REFERENCES public.club_event_revisions(id),
  frozen_at timestamptz NOT NULL,
  freeze_deadline timestamptz NOT NULL,
  event_version bigint NOT NULL CHECK(event_version>0),
  reclaimed_by uuid NOT NULL,
  venue_name_snapshot text NOT NULL,
  reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 1 AND 2000),
  reclaimed_at timestamptz NOT NULL,
  UNIQUE(event_id,revision_id)
);
CREATE INDEX club_event_reclamations_episode ON public.club_event_venue_reclamations(event_id,frozen_at);
ALTER TABLE public.club_event_venue_reclamations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.club_event_venue_reclamations FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER club_event_reclamation_immutable BEFORE UPDATE OR DELETE ON public.club_event_venue_reclamations
FOR EACH ROW EXECUTE FUNCTION campuslink_private.club_event_immutable_record();

CREATE FUNCTION campuslink_private.event_venue_reclaimed(e public.club_events)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT e.status='published' AND EXISTS (
    SELECT FROM public.club_event_venue_reclamations x
    WHERE x.event_id=e.id AND x.revision_id=e.effective_revision_id
  );
$$;
CREATE FUNCTION campuslink_private.event_reclamation_episode(e public.club_events)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT EXISTS (SELECT FROM public.club_event_venue_reclamations x
    WHERE x.event_id=e.id AND x.frozen_at=e.frozen_at);
$$;
-- Caller supplies server time. Both the read hint and the write guards use
-- the effective replacement's start as well as the original freeze cutoff.
CREATE FUNCTION campuslink_private.event_reclamation_can_resume(e public.club_events,p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT campuslink_private.event_participation_state(e.id,p_at)='frozen'
    AND NOT campuslink_private.event_venue_reclaimed(e)
    AND EXISTS(SELECT FROM public.clubs WHERE id=e.club_id AND status='active')
    AND EXISTS(SELECT FROM public.club_event_revisions WHERE id=e.effective_revision_id AND starts_at>p_at);
$$;
alter table public.club_event_audit drop constraint club_event_audit_action_check;
alter table public.club_event_audit add constraint club_event_audit_action_check check(action in (
  'concept_created','concept_edited','concept_accepted','concept_rejected','concept_cancelled','submitted','reviewed',
  'published','revision_activated','invitation_issued','invitation_closed','registered','registration_cancelled',
  'participant_removed','frozen','resumed','cancelled','completed','arrangements_saved','revision_requested',
  'club_paused','club_resumed','venue_reclaimed'
));
alter table public.club_event_status_history drop constraint club_event_status_history_status_check;
alter table public.club_event_status_history add constraint club_event_status_history_status_check check(status in (
  'active','frozen','resumed','cancelled','completed','arrangements_changed','club_paused','club_resumed','venue_reclaimed'
));


CREATE OR REPLACE FUNCTION campuslink_private.check_club_event_arrangements()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
  event public.club_events%rowtype;
  revision public.club_event_revisions%rowtype;
begin
  if tg_table_name = 'club_events' then target := new.id;
  elsif tg_op = 'DELETE' then target := old.event_id;
  else target := new.event_id;
  end if;
  select * into event from public.club_events where id = target;
  if not found then return null; end if;
  select * into strict revision from public.club_event_revisions where id = event.effective_revision_id;
  if revision.campus_kind = 'on_campus' and not exists (
    select 1 from public.club_event_reviews where revision_id = revision.id and decision = 'approved'
  ) then
    raise exception using errcode = '23514', message = 'On-campus arrangements require an approved revision.';
  end if;
  IF campuslink_private.event_venue_reclaimed(event) THEN
    -- The only exception to the active booking rule is the exact released booking
    -- for this still-frozen effective revision and unchanged freeze deadline.
    IF revision.campus_kind<>'on_campus' OR event.frozen_at IS NULL
      OR NOT EXISTS (SELECT FROM public.club_event_venue_reclamations x
        JOIN public.club_event_reservations b ON b.id=x.reservation_id
        WHERE x.event_id=event.id AND x.revision_id=revision.id
          AND x.frozen_at=event.frozen_at AND x.freeze_deadline=event.freeze_cancellation_at
          AND b.event_id=event.id AND b.revision_id=revision.id AND b.state='released')
      OR EXISTS (SELECT FROM public.club_event_reservations b WHERE b.event_id=event.id AND b.state='active') THEN
      RAISE EXCEPTION USING errcode='23514',message='Reclaimed Events require a frozen revision and its released booking.';
    END IF;
  ELSIF (revision.campus_kind='on_campus' AND NOT EXISTS (
      SELECT FROM public.club_event_reservations b WHERE b.event_id=event.id AND b.revision_id=revision.id
        AND b.state=CASE WHEN event.status='published' THEN 'active' ELSE 'released' END))
    OR EXISTS (SELECT FROM public.club_event_reservations b WHERE b.event_id=event.id AND b.state='active'
      AND (b.revision_id<>revision.id OR revision.campus_kind<>'on_campus' OR event.status<>'published')) THEN
    RAISE EXCEPTION USING errcode='23514',message='Effective event arrangements and venue booking must match.';
  END IF;
  return null;
end;
$$;

CREATE OR REPLACE FUNCTION campuslink_private.guard_club_event_freeze_deadline()
returns trigger language plpgsql security invoker set search_path='' as $$
declare a public.club_event_lifecycle_authorizations%rowtype; start_time timestamptz;
begin
  IF new.status='published' AND campuslink_private.event_venue_reclaimed(new) AND new.frozen_at IS NULL THEN
    RAISE EXCEPTION USING errcode='PT422',message='Approve replacement arrangements before resuming this Event.';
  END IF;
  IF new.status='published' AND new.frozen_at IS NULL AND campuslink_private.event_reclamation_episode(old)
    AND NOT campuslink_private.event_reclamation_can_resume(old,clock_timestamp()) THEN
    RAISE EXCEPTION USING errcode='PT422',message='Resume before the replacement start and original freeze deadline.';
  END IF;
  IF new.status='published' AND new.frozen_at IS NOT NULL AND campuslink_private.event_reclamation_episode(old)
    AND new.freeze_cancellation_at IS DISTINCT FROM old.freeze_cancellation_at THEN
    RAISE EXCEPTION USING errcode='PT422',message='The original reclamation deadline is fixed.';
  END IF;
  if old.status in ('cancelled','completed') and row(new.status,new.effective_revision_id,new.frozen_at,new.freeze_cancellation_at,new.inactive_club_deadline)
    is distinct from row(old.status,old.effective_revision_id,old.frozen_at,old.freeze_cancellation_at,old.inactive_club_deadline) then
    raise exception using errcode='23514',message='Terminal Event history cannot be revived or rewritten.';
  end if;
  if old.status='published' and campuslink_private.event_cancellation_due(old,clock_timestamp()) is not null and new.status<>'cancelled' then
    raise exception using errcode='PT422',message='This Event is effectively cancelled and cannot be resumed.';
  end if;
  if old.frozen_at is not null and new.status='completed' then
    raise exception using errcode='23514',message='A frozen Event cannot be marked completed.';
  end if;
  if row(new.frozen_at,new.freeze_cancellation_at) is distinct from row(old.frozen_at,old.freeze_cancellation_at) then
    select * into a from public.club_event_lifecycle_authorizations where id=new.lifecycle_authorization_id;
    if not found or not campuslink_private.is_platform_administrator() or a.administrator_id is distinct from auth.uid()
      or a.event_id<>old.id or a.expected_event_version<>old.version or new.version<>old.version+1
      or new.lifecycle_authorization_id is not distinct from old.lifecycle_authorization_id
      or row(a.from_frozen_at,a.from_deadline) is distinct from row(old.frozen_at,old.freeze_cancellation_at)
      or a.target_revision_id<>new.effective_revision_id then
      raise exception using errcode='42501',message='An exact administrator lifecycle authorization is required.';
    end if;
    select starts_at into strict start_time from public.club_event_revisions where id=new.effective_revision_id;
    if not coalesce((
      (a.operation='freeze' and old.frozen_at is null and new.frozen_at=a.authorized_at
        and new.freeze_cancellation_at=start_time and a.to_deadline=start_time and new.effective_revision_id=old.effective_revision_id)
      or (a.operation='unfreeze' and old.frozen_at is not null and new.frozen_at is null and new.freeze_cancellation_at is null
        and a.to_deadline is null and new.effective_revision_id=old.effective_revision_id)
      or (a.operation='reschedule' and old.frozen_at is not null and new.frozen_at=old.frozen_at
        and new.freeze_cancellation_at=start_time and a.to_deadline=start_time)
    ),false) then raise exception using errcode='42501',message='Lifecycle authorization does not match the requested transition.'; end if;
  end if;
  return new;
end;
$$;

CREATE OR REPLACE FUNCTION public.review_club_event_revision(p_request_id uuid,p_expected_version bigint,p_decision text,p_reason text,
  p_availability_reference text default null,p_availability_confirmed boolean default false,p_authorize_frozen_reschedule boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare q public.club_event_change_requests%rowtype; e public.club_events%rowtype; r public.club_event_revisions%rowtype;
  old_r public.club_event_revisions%rowtype; v public.club_event_venues%rowtype; ticket uuid; schedule_change boolean;
begin
  if not campuslink_private.is_platform_administrator() then raise exception using errcode='42501',message='Administrator review required.'; end if;
  select * into q from public.club_event_change_requests where id=p_request_id;
  if not found then raise exception using errcode='42501',message='Change request access denied.'; end if;
  e:=campuslink_private.lock_participation_event(q.event_id);
  perform campuslink_private.require_lifecycle_actor(e,true,p_expected_version);
  select * into strict r from public.club_event_revisions where id=q.revision_id;
  select * into strict old_r from public.club_event_revisions where id=e.effective_revision_id;
  if not q.requires_administrator or q.expected_event_version<>e.version or q.base_revision_id<>e.effective_revision_id
    or exists(select 1 from public.club_event_reviews where revision_id=r.id)
    or not exists(select 1 from public.clubs c where c.id=e.club_id and c.status='active' and c.leader_id=r.leader_id_snapshot
      and c.leadership_revision=r.leadership_revision and campuslink_private.is_verified_student(c.leader_id)) then
    raise exception using errcode='PT409',message='Change request or Leader endorsement is stale. Request a new submission.';
  end if;
  perform campuslink_private.validate_lifecycle_text(p_reason);
  if p_decision is null or p_decision not in ('approved','rejected','changes_requested') then
    raise exception using errcode='22023',message='Choose an approval decision.';
  end if;
  if p_decision<>'approved' then
    insert into public.club_event_reviews(revision_id,decision,reviewer_id,reviewer_name_snapshot,reason)
      values(r.id,p_decision,auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),p_reason);
    update public.club_events set version=version+1 where id=e.id;
    perform campuslink_private.lifecycle_audit(e,'reviewed',p_reason,null,jsonb_build_object('request_id',q.id,'decision',p_decision),false);
    return jsonb_build_object('status',p_decision,'version',e.version+1);
  end if;
  if old_r.starts_at<=clock_timestamp() or r.starts_at<=clock_timestamp() or r.capacity<campuslink_private.event_occupied(e.id,clock_timestamp()) then
    raise exception using errcode='PT422',message='Check the future schedule and occupied capacity.';
  end if;
  if (exists(select 1 from public.club_event_invitations where event_id=e.id)
    or exists(select 1 from public.club_event_registrations where event_id=e.id))
    and row(r.audience,r.registration_mode,r.fee_myr) is distinct from row(old_r.audience,old_r.registration_mode,old_r.fee_myr) then
    raise exception using errcode='PT422',message='Participation began after submission; audience, fee and admission mode cannot change.';
  end if;
  schedule_change:=row(r.starts_at,r.ends_at,r.campus_kind,r.venue_id) is distinct from row(old_r.starts_at,old_r.ends_at,old_r.campus_kind,old_r.venue_id);
  if e.frozen_at is not null and schedule_change and p_authorize_frozen_reschedule is distinct from true then
    raise exception using errcode='PT422',message='Frozen rescheduling requires separate explicit administrator authorization.';
  end if;
  IF campuslink_private.event_venue_reclaimed(e) AND NOT schedule_change THEN
    RAISE EXCEPTION USING errcode='PT422',message='Replacement approval requires a change to the schedule or location.';
  END IF;
  if r.campus_kind='on_campus' then
    select * into strict v from public.club_event_venues where id=r.venue_id for update;
    if not campuslink_private.is_platform_administrator() or not campuslink_private.is_verified_student(r.leader_id_snapshot) then
      raise exception using errcode='42501',message='Current review authorization required.';
    end if;
    if not v.enabled or (v.capacity is not null and r.capacity>v.capacity) then raise exception using errcode='PT422',message='Venue capacity or enabled status prevents approval.'; end if;
    if p_availability_confirmed is distinct from true then raise exception using errcode='22023',message='Confirm external university availability.'; end if;
    perform campuslink_private.validate_lifecycle_text(p_availability_reference);
    if char_length(p_availability_reference)>1000 then raise exception using errcode='22023',message='Availability reference is too long.'; end if;
  end if;
  if old_r.starts_at<=clock_timestamp() or r.starts_at<=clock_timestamp()
    or campuslink_private.event_cancellation_due(e,clock_timestamp()) is not null
    or r.capacity<campuslink_private.event_occupied(e.id,clock_timestamp()) then
    raise exception using errcode='PT422',message='Event deadline or occupied capacity changed while waiting for approval locks.';
  end if;
  insert into public.club_event_reviews(revision_id,decision,reviewer_id,reviewer_name_snapshot,reason,availability_checked_at,availability_reference)
    values(r.id,'approved',auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),p_reason,
      case when r.campus_kind='on_campus' then clock_timestamp() end,
      case when r.campus_kind='on_campus' then p_availability_reference end);
  ticket:=campuslink_private.lifecycle_ticket(e,'reschedule',r.id,
    case when e.frozen_at is not null then case when campuslink_private.event_reclamation_episode(e) then e.freeze_cancellation_at else r.starts_at end end,p_reason);
  update public.club_event_reservations set state='superseded',closed_at=greatest(clock_timestamp(),created_at) where event_id=e.id and state='active';
  if r.campus_kind='on_campus' then
    insert into public.club_event_reservations(event_id,plan_id,revision_id,venue_id,starts_at,ends_at,state)
      values(e.id,e.plan_id,r.id,r.venue_id,r.starts_at,r.ends_at,'active');
  end if;
  update public.club_events set effective_revision_id=r.id,version=version+1,lifecycle_authorization_id=ticket,
    freeze_cancellation_at=case when e.frozen_at is not null then case when campuslink_private.event_reclamation_episode(e) then e.freeze_cancellation_at else r.starts_at end end where id=e.id;
  perform campuslink_private.lifecycle_audit(e,'revision_activated',p_reason,to_jsonb(old_r),
    jsonb_build_object('revision',to_jsonb(r),'authorization_id',ticket),false);
  perform campuslink_private.lifecycle_notice(e.id,'arrangements_changed',CASE WHEN campuslink_private.event_reclamation_episode(e)
      THEN 'Replacement arrangements were approved. The Event remains frozen until the university resumes it.'
      ELSE 'Approved Event arrangements changed. Your registration remains valid.' END,clock_timestamp());
  return jsonb_build_object('status','applied','version',e.version+1);
exception when exclusion_violation or unique_violation then
  raise exception using errcode='PT409',message='Booking or review conflicts with another operation. Reload the Event.';
end;
$$;

CREATE OR REPLACE FUNCTION campuslink_private.lifecycle_notice(p_event uuid,p_status text,p_notice text,p_at timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
declare notice_id uuid;
begin
  insert into public.club_event_status_history(event_id,status,effective_at,student_notice)
    values(p_event,p_status,p_at,p_notice) returning id into notice_id;
  insert into public.club_event_notification_outbox(event_id,recipient_id,status_history_id)
    select p_event,student,notice_id from (
      select student_id student from public.club_event_registrations where event_id=p_event and status='confirmed'
      union select recipient_id from public.club_event_invitations where event_id=p_event and status='pending' and expires_at>p_at
      union select student_id from public.club_event_cancellation_cohort where event_id=p_event
      UNION SELECT c.leader_id FROM public.club_events e JOIN public.clubs c ON c.id=e.club_id
        WHERE e.id=p_event AND p_status='venue_reclaimed' AND c.leader_id IS NOT NULL
          AND campuslink_private.is_verified_student(c.leader_id)
    ) recipients on conflict(status_history_id,recipient_id) do nothing;
end;
$$;

CREATE OR REPLACE FUNCTION campuslink_private.event_participation_details(p_event_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare e public.club_events%rowtype; r public.club_event_revisions%rowtype; c public.clubs%rowtype;
  at_time timestamptz:=statement_timestamp(); organizer boolean; full_read boolean; affected boolean; live_essential boolean;
  historical_revision uuid; result jsonb;
begin
  if not campuslink_private.is_verified_student() then raise exception using errcode='42501',message='Event access denied.'; end if;
  select * into e from public.club_events where id=p_event_id;
  if not found then raise exception using errcode='42501',message='Event access denied.'; end if;
  select * into strict r from public.club_event_revisions where id=e.effective_revision_id;
  select * into strict c from public.clubs where id=e.club_id;
  organizer:=c.status='active' and campuslink_private.club_event_role_eligible(c.id,auth.uid(),at_time);
  full_read:=organizer or (c.status='active' and e.frozen_at is null
    and campuslink_private.event_participation_state(e.id,at_time)<>'cancelled'
    and campuslink_private.event_recipient_eligible(e.id,auth.uid(),at_time));
  affected:=exists(select 1 from public.club_event_registrations where event_id=e.id and student_id=auth.uid())
    or exists(select 1 from public.club_event_invitations where event_id=e.id and recipient_id=auth.uid());
  if not full_read and not affected then raise exception using errcode='42501',message='Event access denied.'; end if;
  live_essential:=exists(select 1 from public.club_event_registrations where event_id=e.id and student_id=auth.uid() and status='confirmed')
    or exists(select 1 from public.club_event_invitations i where i.event_id=e.id and i.recipient_id=auth.uid()
      and campuslink_private.event_invitation_valid(i,at_time));
  if not full_read and not live_essential then
    select h.revision_id into historical_revision from (
      select registered_revision_id revision_id,confirmed_at at_time,id from public.club_event_registrations
        where event_id=e.id and student_id=auth.uid() and registered_revision_id is not null
      union all select offered_revision_id,issued_at,id from public.club_event_invitations
        where event_id=e.id and recipient_id=auth.uid()
    ) h order by h.at_time desc,h.id desc limit 1;
    if historical_revision is null then
      return jsonb_build_object('event_id',e.id,'club_id',c.id,'club_name',c.name,'title','Your previous event',
        'status',campuslink_private.event_participation_state(e.id,at_time),'essential_only',true,'historical_details_unavailable',true);
    end if;
    select * into strict r from public.club_event_revisions where id=historical_revision;
  end if;
  result:=jsonb_build_object('event_id',e.id,'club_id',c.id,'club_name',c.name,'title',r.title,
    'starts_at',r.starts_at,'ends_at',r.ends_at,'location',case when exists(select from public.club_event_venue_reclamations x where x.event_id=e.id and x.revision_id=r.id)
      then 'Venue reclaimed — replacement required'
      else coalesce(r.external_location,(select name from public.club_event_venues where id=r.venue_id)) end,
    'venue_reclaimed',campuslink_private.event_venue_reclaimed(e),
    'fee_myr',r.fee_myr,'status',campuslink_private.event_participation_state(e.id,at_time),'club_status',c.status,
    'frozen_at',e.frozen_at,'effective_cancelled_at',coalesce(e.cancelled_at,campuslink_private.event_cancellation_due(e,at_time)),
    'essential_only',not full_read);
  if full_read then result:=result||jsonb_build_object('description',r.description,'audience',r.audience,
    'registration_mode',r.registration_mode,'capacity',r.capacity,'occupied',campuslink_private.event_occupied(e.id,at_time)); end if;
  return result;
end;
$$;

-- Recipient scope stays in the notification RPC. Former Leaders who received a
-- reclamation notice can keep that generic notice after losing Event access.
CREATE FUNCTION campuslink_private.event_notification_details(p_event_id uuid,p_notice_status text)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
BEGIN
  RETURN campuslink_private.event_participation_details(p_event_id);
EXCEPTION WHEN insufficient_privilege THEN
  IF p_notice_status IS DISTINCT FROM 'venue_reclaimed' THEN RAISE; END IF;
  RETURN (SELECT jsonb_build_object(
    'event_id', e.id, 'club_id', e.club_id, 'club_name', 'University Event', 'title', 'University venue update',
    'current_status_unavailable', true,
    'essential_only', true, 'historical_details_unavailable', true)
    FROM public.club_events e WHERE e.id=p_event_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_club_event_notifications(p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not campuslink_private.is_verified_student() then raise exception using errcode='42501',message='Student access denied.'; end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then raise exception using errcode='22023',message='Invalid pagination.'; end if;
  return query select jsonb_build_object('notification_id',o.id,'event_id',o.event_id,'status',h.status,'notice',h.student_notice,
    'effective_at',h.effective_at,'event',campuslink_private.event_notification_details(o.event_id,h.status))
  from public.club_event_notification_outbox o join public.club_event_status_history h on h.id=o.status_history_id
  where o.recipient_id=auth.uid() order by o.created_at desc,o.id desc limit p_limit offset p_offset;
end;
$$;

CREATE FUNCTION campuslink_private.event_reclamation_summary(p_event_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT jsonb_build_object('reason',x.reason,'reclaimed_at',x.reclaimed_at,
      'freeze_reason',(SELECT a.reason FROM public.club_event_lifecycle_authorizations a
        WHERE a.event_id=x.event_id AND a.operation='freeze' AND a.authorized_at=x.frozen_at),
      'venue_name',x.venue_name_snapshot,'freeze_deadline',x.freeze_deadline)
      FROM public.club_event_venue_reclamations x WHERE x.event_id=p_event_id
      ORDER BY x.event_version DESC LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_club_event_lifecycle(p_event_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.club_events%rowtype; c public.clubs%rowtype; privileged boolean;
begin
  select * into e from public.club_events where id=p_event_id;
  if not found or not campuslink_private.is_verified_student() then raise exception using errcode='42501',message='Lifecycle access denied.'; end if;
  select * into strict c from public.clubs where id=e.club_id;
  privileged:=campuslink_private.is_platform_administrator();
  if not privileged and c.leader_id is distinct from auth.uid() then raise exception using errcode='42501',message='Lifecycle access denied.'; end if;
  return jsonb_build_object('event_id',e.id,'version',e.version,'club_status',c.status,
    'status',campuslink_private.event_participation_state(e.id,statement_timestamp()),'frozen_at',e.frozen_at,
    'freeze_deadline',e.freeze_cancellation_at,'inactive_club_deadline',e.inactive_club_deadline,
    'effective_cancelled_at',coalesce(e.cancelled_at,campuslink_private.event_cancellation_due(e,statement_timestamp())),
    'venue_reclaimed',campuslink_private.event_venue_reclaimed(e),
    'reclamation_active_episode',campuslink_private.event_reclamation_episode(e),
    'can_resume',privileged AND CASE WHEN campuslink_private.event_reclamation_episode(e)
      THEN campuslink_private.event_reclamation_can_resume(e,statement_timestamp())
      ELSE campuslink_private.event_participation_state(e.id,statement_timestamp())='frozen' END,
    'can_admin_cancel',privileged AND campuslink_private.event_participation_state(e.id,statement_timestamp()) IN ('active','started','frozen'),
    'can_reclaim_venue',privileged AND campuslink_private.event_participation_state(e.id,statement_timestamp())='frozen'
      AND EXISTS(SELECT FROM public.club_event_reservations b WHERE b.event_id=e.id AND b.revision_id=e.effective_revision_id AND b.state='active'),
    'freeze_reason',(SELECT a.reason FROM public.club_event_lifecycle_authorizations a
      WHERE a.event_id=e.id AND a.operation='freeze' AND a.authorized_at=e.frozen_at),
    'reclamation',campuslink_private.event_reclamation_summary(e.id),
    'arrangements',case when privileged or c.status='active' then
      (select to_jsonb(r)-'submitted_by'-'leader_id_snapshot'-'leadership_revision' from public.club_event_revisions r where id=e.effective_revision_id) end);
end;
$$;

CREATE OR REPLACE FUNCTION public.get_club_leader_event_dashboard(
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
      coalesce(campuslink_private.event_venue_reclaimed(e),false) venue_reclaimed,
      coalesce(campuslink_private.event_reclamation_episode(e),false) reclamation_episode,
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
      when effective_status='frozen' and reclamation_episode then 'needs_attention'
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
    'venue_reclaimed',x.venue_reclaimed,
    'reclamation_stage',case when x.effective_status='frozen' and x.reclamation_episode then
      case when x.venue_reclaimed and x.revision_pending then 'awaiting_approval'
        when x.venue_reclaimed then 'replacement_required' else 'awaiting_resumption' end end,
    'reclamation',CASE WHEN x.effective_status='frozen' and x.reclamation_episode THEN campuslink_private.event_reclamation_summary(x.event_id) END,
    'effective_revision_id',x.effective_revision_id
  ) from classified x
  -- Published is an overlapping lifecycle view. Other tabs keep their existing classification.
  -- Filter before search/order/pagination; one source row remains one result row.
  where (
    (p_tab='published' and x.event_id is not null and x.effective_status in ('active','started','frozen') and not (x.effective_status='frozen' and x.reclamation_episode))
    or (p_tab<>'published' and x.category=p_tab)
  )
    and strpos(lower(x.title),lower(btrim(coalesce(p_search,''))))>0
  order by x.updated_at desc,x.plan_id desc limit p_limit offset p_offset;
end;
$$;

CREATE OR REPLACE FUNCTION public.unfreeze_club_event(p_event_id uuid,p_expected_version bigint,p_reason text,
  p_student_notice text default 'Event resumed.')
returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.club_events%rowtype; ticket uuid;
begin
  e:=campuslink_private.lock_participation_event(p_event_id);
  perform campuslink_private.require_lifecycle_actor(e,true,p_expected_version);
  perform campuslink_private.validate_lifecycle_text(p_reason); perform campuslink_private.validate_lifecycle_text(p_student_notice);
  if e.frozen_at is null then raise exception using errcode='PT409',message='Event is not frozen.'; end if;
  IF campuslink_private.event_reclamation_episode(e)
    AND NOT campuslink_private.event_reclamation_can_resume(e,clock_timestamp()) THEN
    RAISE EXCEPTION USING errcode='PT422',message='Resume before the replacement start and original freeze deadline with approved arrangements and an active club.';
  END IF;
  ticket:=campuslink_private.lifecycle_ticket(e,'unfreeze',e.effective_revision_id,null,p_reason);
  update public.club_events set frozen_at=null,freeze_cancellation_at=null,lifecycle_authorization_id=ticket,version=version+1 where id=e.id;
  perform campuslink_private.lifecycle_audit(e,'resumed',p_reason,to_jsonb(e),jsonb_build_object('authorization_id',ticket),false);
  perform campuslink_private.lifecycle_notice(e.id,'resumed',p_student_notice,clock_timestamp());
  return jsonb_build_object('event_id',e.id,'status','active');
end;
$$;

CREATE FUNCTION public.reclaim_club_event_venue(p_event_id uuid,p_expected_version bigint,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.club_events; booking public.club_event_reservations; at_time timestamptz;
BEGIN
  e:=campuslink_private.lock_participation_event(p_event_id);
  PERFORM campuslink_private.require_lifecycle_actor(e,true,p_expected_version);
  PERFORM campuslink_private.validate_lifecycle_text(p_reason);
  IF campuslink_private.event_participation_state(e.id,clock_timestamp())<>'frozen' THEN
    RAISE EXCEPTION USING errcode='PT422',message='Only a currently frozen Event can have its venue reclaimed.';
  END IF;
  SELECT * INTO booking FROM public.club_event_reservations
    WHERE event_id=e.id AND revision_id=e.effective_revision_id AND state='active';
  IF NOT FOUND THEN RAISE EXCEPTION USING errcode='PT409',message='There is no current confirmed booking to reclaim.'; END IF;
  -- Venue settings and booking creation lock the venue before the booking row.
  PERFORM 1 FROM public.club_event_venues WHERE id=booking.venue_id FOR UPDATE;
  SELECT * INTO STRICT booking FROM public.club_event_reservations WHERE id=booking.id FOR UPDATE;
  PERFORM campuslink_private.require_lifecycle_actor(e,true,p_expected_version);
  at_time:=clock_timestamp();
  IF booking.state<>'active' OR campuslink_private.event_participation_state(e.id,at_time)<>'frozen' THEN
    RAISE EXCEPTION USING errcode='PT409',message='The booking or freeze deadline changed. Reload the Event.';
  END IF;
  INSERT INTO public.club_event_venue_reclamations(reservation_id,event_id,revision_id,frozen_at,freeze_deadline,event_version,reclaimed_by,venue_name_snapshot,reason,reclaimed_at)
    VALUES(booking.id,e.id,e.effective_revision_id,e.frozen_at,e.freeze_cancellation_at,e.version,auth.uid(),(SELECT name FROM public.club_event_venues WHERE id=booking.venue_id),btrim(p_reason),at_time);
  UPDATE public.club_event_reservations SET state='released',closed_at=greatest(at_time,created_at) WHERE id=booking.id;
  DELETE FROM public.club_event_venue_buffer_holds WHERE reservation_id=booking.id;
  UPDATE public.club_events SET version=version+1 WHERE id=e.id;
  PERFORM campuslink_private.lifecycle_audit(e,'venue_reclaimed',btrim(p_reason),NULL,
    jsonb_build_object('reservation_id',booking.id,'revision_id',e.effective_revision_id,'freeze_deadline',e.freeze_cancellation_at),false);
  PERFORM campuslink_private.lifecycle_notice(e.id,'venue_reclaimed','The university reclaimed this venue. The Event is frozen while replacement arrangements are considered.',at_time);
  RETURN jsonb_build_object('event_id',e.id,'status','frozen');
END;
$$;

CREATE FUNCTION public.admin_cancel_published_club_event(p_event_id uuid,p_expected_version bigint,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.club_events; at_time timestamptz; state text;
BEGIN
  e:=campuslink_private.lock_participation_event(p_event_id);
  PERFORM campuslink_private.require_lifecycle_actor(e,true,p_expected_version);
  PERFORM campuslink_private.validate_lifecycle_text(p_reason);
  at_time:=clock_timestamp();
  state:=campuslink_private.event_participation_state(e.id,at_time);
  IF state NOT IN ('active','started','frozen') THEN
    RAISE EXCEPTION USING errcode='PT422',message='This Event is already completed or effectively cancelled.';
  END IF;
  PERFORM campuslink_private.cancel_event_locked(e.id,at_time,btrim(p_reason),
    'The university cancelled this Event. Contact the organizers about any external refund arrangements.',false);
  RETURN jsonb_build_object('event_id',e.id,'status','cancelled');
END;
$$;

REVOKE ALL ON FUNCTION campuslink_private.event_reclamation_can_resume(public.club_events,timestamptz),
  campuslink_private.event_notification_details(uuid,text),campuslink_private.event_venue_reclaimed(public.club_events),
  campuslink_private.event_reclamation_episode(public.club_events),campuslink_private.event_reclamation_summary(uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.reclaim_club_event_venue(uuid,bigint,text),
  public.admin_cancel_published_club_event(uuid,bigint,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.reclaim_club_event_venue(uuid,bigint,text),
  public.admin_cancel_published_club_event(uuid,bigint,text) TO authenticated;
ALTER FUNCTION public.reclaim_club_event_venue(uuid,bigint,text) OWNER TO postgres;
ALTER FUNCTION public.admin_cancel_published_club_event(uuid,bigint,text) OWNER TO postgres;
NOTIFY pgrst,'reload schema';
COMMIT;
