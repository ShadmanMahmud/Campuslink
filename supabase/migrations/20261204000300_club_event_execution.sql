-- Event execution. Requires the venue reclamation and venue buffer migrations.
BEGIN;
SET LOCAL lock_timeout='5s';

-- Admission mode and informational fees are independent.
DO $admission$
DECLARE target regclass; constraint_name text; matches integer;
BEGIN
 FOREACH target IN ARRAY ARRAY['public.club_event_plans'::regclass,
   'public.club_event_arrangement_drafts'::regclass,'public.club_event_revisions'::regclass] LOOP
   SELECT min(conname),count(*) INTO constraint_name,matches FROM pg_constraint
   WHERE conrelid=target AND contype='c'
     AND regexp_replace(pg_get_expr(conbin,conrelid),'[[:space:]()]','','g')
        = 'fee_myr=0::numericORregistration_mode=''invitation_only''::text';
   IF matches<>1 THEN RAISE EXCEPTION 'Expected one paid admission constraint on %',target; END IF;
   EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I',target,constraint_name);
 END LOOP;
END;
$admission$;

CREATE OR REPLACE FUNCTION campuslink_private.validate_event_concept(
  p_title text, p_description text, p_audience text, p_campus_kind text,
  p_registration_mode text, p_fee_myr numeric
)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if p_title is null or char_length(btrim(p_title)) not between 1 and 160 or p_title !~ '[^[:space:]]'
    or p_description is null or char_length(btrim(p_description)) not between 1 and 10000
    or p_description !~ '[^[:space:]]'
    or p_audience is null or p_audience not in ('public','club','officers')
    or p_campus_kind is null or p_campus_kind not in ('on_campus','off_campus')
    or p_registration_mode is null or p_registration_mode not in ('open','invitation_only')
    or p_fee_myr is null or p_fee_myr = 'NaN'::numeric
    or p_fee_myr < 0 or p_fee_myr > 99999999.99 or p_fee_myr <> round(p_fee_myr, 2) then
    raise exception using errcode = '22023', message = 'Provide valid Event concept details.';
  end if;
end;
$$;

DO $expiry$
DECLARE old_constraint text; matches integer;
BEGIN
 SELECT min(conname),count(*) INTO old_constraint,matches FROM pg_constraint
 WHERE conrelid='public.club_event_invitations'::regclass AND contype='c'
   AND regexp_replace(pg_get_expr(conbin,conrelid),'[[:space:]()]','','g')
       = 'isfiniteissued_atANDexpires_at=issued_at+''12:00:00''::interval';
 IF matches<>1 THEN RAISE EXCEPTION 'Expected exactly one legacy invitation expiry constraint'; END IF;
 EXECUTE format('ALTER TABLE public.club_event_invitations DROP CONSTRAINT %I',old_constraint);
 SELECT min(conname),count(*) INTO old_constraint,matches FROM pg_constraint
 WHERE conrelid='public.club_event_invitations'::regclass AND contype='c'
   AND regexp_replace(pg_get_expr(conbin,conrelid),'[[:space:]()]','','g')
       = 'status<>''expired''::textORdecided_at>=expires_at';
 IF matches<>1 THEN RAISE EXCEPTION 'Expected exactly one legacy expired-decision constraint'; END IF;
 EXECUTE format('ALTER TABLE public.club_event_invitations DROP CONSTRAINT %I',old_constraint);
END;
$expiry$;
ALTER TABLE public.club_event_invitations ADD CONSTRAINT club_event_invitation_positive_expiry
 CHECK(isfinite(issued_at) AND isfinite(expires_at) AND expires_at>issued_at);

CREATE TABLE campuslink_private.event_execution (
 event_id uuid PRIMARY KEY REFERENCES public.club_events(id),
 revision_id uuid NOT NULL REFERENCES public.club_event_revisions(id),
 started_at timestamptz NOT NULL,
 started_by uuid NOT NULL,
 started_version bigint CHECK(started_version>0),
 registration_open boolean NOT NULL,
 attendance_open boolean NOT NULL,
 completed_at timestamptz,
 CHECK(completed_at IS NULL OR completed_at>=started_at)
);
CREATE TABLE campuslink_private.event_execution_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 event_id uuid NOT NULL REFERENCES public.club_events(id),
 actor_id uuid,
 action text NOT NULL CHECK(action IN ('started','settings','completed','walk_in','check_in','check_in_corrected')),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 registration_id uuid REFERENCES public.club_event_registrations(id),
 reason text,
 settings jsonb
);
CREATE INDEX event_execution_audit_page ON campuslink_private.event_execution_audit(event_id,id DESC);
CREATE INDEX event_execution_attendance ON campuslink_private.event_execution_audit(event_id,registration_id,id DESC)
 WHERE action IN ('check_in','check_in_corrected');
CREATE TRIGGER event_execution_audit_immutable BEFORE UPDATE OR DELETE ON campuslink_private.event_execution_audit
 FOR EACH ROW EXECUTE FUNCTION campuslink_private.club_event_immutable_record();

ALTER TABLE public.club_officer_appointments
 ADD COLUMN manage_event_attendance boolean NOT NULL DEFAULT false,
 ADD COLUMN register_event_walk_ins boolean NOT NULL DEFAULT false;
ALTER TABLE public.club_officer_appointments
 ADD COLUMN propose_events boolean NOT NULL DEFAULT false,
 ADD COLUMN invite_event_participants boolean NOT NULL DEFAULT false,
 ADD COLUMN withdraw_event_invitations boolean NOT NULL DEFAULT false,
 ADD COLUMN remove_event_participants boolean NOT NULL DEFAULT false;

CREATE FUNCTION campuslink_private.event_officer_action(p_club uuid,p_actor uuid,p_permission text,p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT campuslink_private.is_verified_student(p_actor) AND EXISTS(
  SELECT FROM public.clubs c WHERE c.id=p_club AND c.status='active' AND
   (c.leader_id=p_actor OR EXISTS(SELECT FROM public.club_officer_appointments o
    WHERE o.club_id=c.id AND o.student_id=p_actor AND o.status='accepted'
      AND campuslink_private.officer_membership_current(o.club_id,o.student_id,o.membership_term_id,p_at)
      AND CASE p_permission
        WHEN 'propose' THEN o.propose_events
        WHEN 'invite' THEN o.invite_event_participants
        WHEN 'withdraw' THEN o.withdraw_event_invitations
        WHEN 'remove' THEN o.remove_event_participants
        WHEN 'attendance' THEN o.manage_event_attendance
        WHEN 'walk_in' THEN o.register_event_walk_ins
        ELSE false END)))
$$;
REVOKE ALL ON FUNCTION campuslink_private.event_officer_action(uuid,uuid,text,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE campuslink_private.event_officer_permission_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 appointment_id uuid NOT NULL REFERENCES public.club_officer_appointments(id),
 actor_id uuid,
 legacy_upgrade boolean NOT NULL DEFAULT false,
 CHECK((actor_id IS NULL)=legacy_upgrade),
 attendance boolean NOT NULL,
 walk_ins boolean NOT NULL,
 proposal boolean, invitations boolean, withdrawal boolean, removal boolean,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Retain legacy authority only for currently eligible accepted appointments.
-- Capture the system backfill as an audit entry with no fabricated Leader.
WITH grandfathered AS (
 UPDATE public.club_officer_appointments o
 SET propose_events=true,invite_event_participants=true,withdraw_event_invitations=true,remove_event_participants=true
 WHERE o.status='accepted' AND campuslink_private.is_verified_student(o.student_id)
   AND campuslink_private.officer_membership_current(o.club_id,o.student_id,o.membership_term_id,statement_timestamp())
 RETURNING id,manage_event_attendance,register_event_walk_ins
)
INSERT INTO campuslink_private.event_officer_permission_audit(appointment_id,legacy_upgrade,attendance,walk_ins,proposal,invitations,withdrawal,removal)
 SELECT id,true,manage_event_attendance,register_event_walk_ins,true,true,true,true FROM grandfathered;

CREATE TRIGGER event_officer_permission_audit_immutable BEFORE UPDATE OR DELETE ON campuslink_private.event_officer_permission_audit
 FOR EACH ROW EXECUTE FUNCTION campuslink_private.club_event_immutable_record();
ALTER TABLE campuslink_private.event_execution ENABLE ROW LEVEL SECURITY;
ALTER TABLE campuslink_private.event_execution_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE campuslink_private.event_officer_permission_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON campuslink_private.event_execution,campuslink_private.event_execution_audit,
 campuslink_private.event_officer_permission_audit FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.club_event_image_access(p_path text,p_action text) returns boolean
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
     or EXISTS(SELECT FROM unnest(ARRAY['invite','withdraw','remove','walk_in','attendance']) action(permission)
       WHERE campuslink_private.event_officer_action(c.id,auth.uid(),action.permission,a))));
end $$;

CREATE OR REPLACE FUNCTION campuslink_private.can_read_event_proposal(
  p_club_id uuid, p_proposer_id uuid, p_actor uuid, p_at timestamptz
)
returns boolean language sql stable security invoker set search_path = '' as $$
  select campuslink_private.is_verified_student(p_actor) and exists (
    select 1 from public.clubs c where c.id = p_club_id and c.status = 'active'
      and (c.leader_id = p_actor or (p_proposer_id = p_actor
        and campuslink_private.event_officer_action(c.id, p_actor, 'propose', p_at)))
  );
$$;

CREATE OR REPLACE FUNCTION campuslink_private.read_event_proposals(
  p_club_id uuid, p_proposal_id uuid, p_status text, p_limit integer, p_offset integer
)
returns setof public.club_event_proposal_result
language plpgsql stable security invoker set search_path = '' as $$
declare
  actor uuid := auth.uid();
  is_leader boolean;
begin
  if not campuslink_private.is_verified_student(actor) or not exists(
    select 1 from public.clubs c where c.id=p_club_id and c.status='active'
      and campuslink_private.event_officer_action(c.id,actor,'propose',statement_timestamp())
  ) then
    raise exception using errcode = '42501', message = 'Event proposal access denied.';
  end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000
    or (p_status is not null and p_status not in ('pending_concept','arrangements','rejected','cancelled','published')) then
    raise exception using errcode = '22023', message = 'Provide valid proposal filters and pagination.';
  end if;
  select c.leader_id is not distinct from actor into is_leader from public.clubs c where c.id=p_club_id;
  return query select p.id,p.club_id,coalesce(p.proposer_name_snapshot,'Name unavailable'),p.title,p.description,
    p.audience,p.campus_kind,p.registration_mode,p.fee_myr,p.status,p.version,p.created_at,p.updated_at,p.closed_at,
    p.concept_decision,case when p.concept_decision is not null then coalesce(p.concept_leader_name_snapshot,'Name unavailable') end,
    p.concept_decided_at,p.concept_rejection_reason,p.status='pending_concept',p.status='pending_concept',
    p.status='pending_concept' and is_leader
  from public.club_event_plans p where p.club_id=p_club_id
    and (is_leader or p.proposer_id=actor)
    and (p_proposal_id is null or p.id=p_proposal_id) and (p_status is null or p.status=p_status)
  order by p.created_at desc,p.id desc limit p_limit offset p_offset;
end;
$$;

CREATE OR REPLACE FUNCTION public.submit_club_event_proposal(
  p_club_id uuid, p_title text, p_description text, p_audience text,
  p_campus_kind text, p_registration_mode text, p_fee_myr numeric
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  leader uuid;
  proposal public.club_event_plans%rowtype;
  action_at timestamptz;
begin
  leader := campuslink_private.lock_club_for_membership(p_club_id, false, true);
  action_at := clock_timestamp();
  if leader is null or actor is not distinct from leader
    or not campuslink_private.event_officer_action(p_club_id, actor, 'propose', action_at) then
    raise exception using errcode = '42501', message = 'A current officer and a club leader are required to submit a proposal.';
  end if;
  perform campuslink_private.validate_event_concept(p_title,p_description,p_audience,p_campus_kind,p_registration_mode,p_fee_myr);
  insert into public.club_event_plans(club_id,proposer_id,proposer_name_snapshot,
    title,description,audience,campus_kind,registration_mode,fee_myr,created_at,updated_at)
  values(p_club_id,actor,(select nullif(btrim(p.full_name),'') from public.profiles p where p.id=actor),
    btrim(p_title),p_description,p_audience,p_campus_kind,p_registration_mode,p_fee_myr,action_at,action_at)
  returning * into proposal;
  insert into public.club_event_audit(plan_id,actor_id,actor_name_snapshot,action,after_data,recorded_at)
    values(proposal.id,actor,proposal.proposer_name_snapshot,'concept_created',to_jsonb(proposal),action_at);
  return proposal.id;
end;
$$;

CREATE FUNCTION campuslink_private.event_execution_allowed(e public.club_events,p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT e.status='published' AND NOT EXISTS(SELECT FROM campuslink_private.event_execution x WHERE x.event_id=e.id AND x.completed_at IS NOT NULL) AND e.frozen_at IS NULL AND e.inactive_club_deadline IS NULL
  AND EXISTS(SELECT FROM public.clubs c WHERE c.id=e.club_id AND c.status='active')
  AND EXISTS(SELECT FROM public.club_event_revisions r WHERE r.id=e.effective_revision_id AND r.ends_at>p_at
    AND (r.campus_kind='off_campus' OR EXISTS(SELECT FROM public.club_event_reservations b
      WHERE b.event_id=e.id AND b.revision_id=r.id AND b.state='active')))
$$;
CREATE FUNCTION campuslink_private.event_registration_open(e public.club_events,p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT campuslink_private.event_execution_allowed(e,p_at)
  AND coalesce((SELECT x.registration_open FROM campuslink_private.event_execution x WHERE x.event_id=e.id),
    (SELECT r.starts_at>p_at FROM public.club_event_revisions r WHERE r.id=e.effective_revision_id),false)
$$;
-- Keep Phase 4's limited suspended-club exception for a pre-commencement
-- offer. Frozen Events and all commenced inactive Events reject acceptance.
CREATE FUNCTION campuslink_private.event_invitation_acceptance_open(e public.club_events,p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT campuslink_private.event_registration_open(e,p_at)
   OR (e.status='published' AND e.frozen_at IS NULL
    AND NOT EXISTS(SELECT FROM campuslink_private.event_execution x WHERE x.event_id=e.id)
    AND EXISTS(SELECT FROM public.clubs c WHERE c.id=e.club_id AND c.status='suspended')
    AND EXISTS(SELECT FROM public.club_event_revisions r WHERE r.id=e.effective_revision_id AND r.starts_at>p_at)
    AND campuslink_private.event_cancellation_due(e,p_at) IS NULL)
$$;
CREATE FUNCTION campuslink_private.event_start_window(e public.club_events)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT greatest(r.starts_at-interval '30 minutes',
   CASE WHEN r.campus_kind='on_campus' THEN b.starts_at-make_interval(mins=>b.preparation_minutes) END)
 FROM public.club_event_revisions r LEFT JOIN public.club_event_reservations b
   ON b.event_id=e.id AND b.revision_id=r.id AND b.state='active'
 WHERE r.id=e.effective_revision_id
$$;
CREATE FUNCTION campuslink_private.event_can_start(e public.club_events,p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT campuslink_private.event_execution_allowed(e,p_at)
   AND p_at>=campuslink_private.event_start_window(e)
   AND NOT EXISTS(SELECT FROM campuslink_private.event_execution x WHERE x.event_id=e.id)
$$;
CREATE FUNCTION campuslink_private.event_execution_permission(e public.club_events,p_permission text,p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT campuslink_private.event_officer_action(e.club_id,auth.uid(),p_permission,p_at)
$$;
CREATE FUNCTION campuslink_private.event_check_in(e public.club_events,p_registration uuid,p_at timestamptz)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NOT campuslink_private.event_execution_permission(e,'attendance',p_at) THEN
   RAISE EXCEPTION USING errcode='42501',message='Attendance authorization required.';
 END IF;
 IF NOT campuslink_private.event_execution_allowed(e,p_at)
    OR NOT EXISTS(SELECT FROM campuslink_private.event_execution WHERE event_id=e.id AND attendance_open) THEN
   RAISE EXCEPTION USING errcode='PT422',message='Attendance is closed.';
 END IF;
 IF NOT EXISTS(SELECT FROM public.club_event_registrations r WHERE r.id=p_registration AND r.event_id=e.id AND r.status='confirmed') THEN
   RAISE EXCEPTION USING errcode='PT422',message='A current registration is required.';
 END IF;
 IF (SELECT a.action FROM campuslink_private.event_execution_audit a WHERE a.event_id=e.id AND a.registration_id=p_registration
     AND a.action IN ('check_in','check_in_corrected') ORDER BY a.id DESC LIMIT 1)='check_in' THEN
   RAISE EXCEPTION USING errcode='PT409',message='This participant is already checked in.';
 END IF;
 INSERT INTO campuslink_private.event_execution_audit(event_id,actor_id,action,registration_id)
 VALUES(e.id,auth.uid(),'check_in',p_registration);
END;
$$;

-- Preserve original settings for routine reads. Freeze closes both settings
-- when the Event has commenced. Resumption requires explicit Leader reopening.
CREATE FUNCTION campuslink_private.guard_event_execution_transition()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT FROM campuslink_private.event_execution WHERE event_id=OLD.id) THEN
   IF NEW.effective_revision_id IS DISTINCT FROM OLD.effective_revision_id THEN
     RAISE EXCEPTION USING errcode='PT422',message='Arrangements cannot change after actual commencement.';
   END IF;
   IF NEW.frozen_at IS DISTINCT FROM OLD.frozen_at OR NEW.status IS DISTINCT FROM OLD.status
      OR NEW.inactive_club_deadline IS DISTINCT FROM OLD.inactive_club_deadline THEN
     UPDATE campuslink_private.event_execution SET registration_open=false,attendance_open=false
       WHERE event_id=OLD.id AND (registration_open OR attendance_open);
     IF FOUND THEN
       INSERT INTO campuslink_private.event_execution_audit(event_id,actor_id,action,reason,settings)
       VALUES(OLD.id,auth.uid(),'settings','Operational transition closed registration and attendance.',
         jsonb_build_object('registration_open',false,'attendance_open',false));
     END IF;
   END IF;
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER event_execution_guard BEFORE UPDATE ON public.club_events
 FOR EACH ROW EXECUTE FUNCTION campuslink_private.guard_event_execution_transition();


CREATE OR REPLACE FUNCTION campuslink_private.event_participation_state(p_event_id uuid,p_at timestamptz)
returns text language sql stable security invoker set search_path='' as $$
  select case when e.status='completed' then 'completed'
    when e.status='cancelled' or campuslink_private.event_cancellation_due(e,p_at) is not null then 'cancelled' when e.frozen_at is not null then 'frozen'
    when r.ends_at<=p_at then 'completed' when exists(select 1 from campuslink_private.event_execution x where x.event_id=e.id and x.started_at<=p_at) then 'started' else 'active' end
  from public.club_events e join public.club_event_revisions r on r.id=e.effective_revision_id where e.id=p_event_id;
$$;

-- A replacement may shorten an existing offer, never extend it. Preserve
-- the immutable issued timestamp and original offer expiry in its history.
CREATE TABLE campuslink_private.event_invitation_expiry_limits (
 invitation_id uuid PRIMARY KEY REFERENCES public.club_event_invitations(id),
 expires_at timestamptz NOT NULL CHECK(isfinite(expires_at))
);
ALTER TABLE campuslink_private.event_invitation_expiry_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON campuslink_private.event_invitation_expiry_limits FROM PUBLIC,anon,authenticated,service_role;

INSERT INTO campuslink_private.event_invitation_expiry_limits(invitation_id,expires_at)
 SELECT i.id,r.ends_at FROM public.club_event_invitations i JOIN public.club_events e ON e.id=i.event_id
 JOIN public.club_event_revisions r ON r.id=e.effective_revision_id
 WHERE i.status='pending' AND i.expires_at>r.ends_at;

CREATE FUNCTION campuslink_private.event_invitation_expiry(i public.club_event_invitations)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT least(i.expires_at,(SELECT g.expires_at FROM campuslink_private.event_invitation_expiry_limits g WHERE g.invitation_id=i.id))
$$;
CREATE FUNCTION campuslink_private.cap_event_invitation_expiries()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 INSERT INTO campuslink_private.event_invitation_expiry_limits(invitation_id,expires_at)
 SELECT i.id,r.ends_at FROM public.club_event_invitations i JOIN public.club_event_revisions r ON r.id=NEW.effective_revision_id
 WHERE i.event_id=NEW.id AND i.status='pending' AND i.expires_at>r.ends_at
 ON CONFLICT(invitation_id) DO UPDATE SET expires_at=excluded.expires_at
   WHERE excluded.expires_at<event_invitation_expiry_limits.expires_at;
 RETURN NEW;
END;
$$;
CREATE TRIGGER event_invitation_expiry_cap AFTER UPDATE OF effective_revision_id ON public.club_events
 FOR EACH ROW WHEN(OLD.effective_revision_id IS DISTINCT FROM NEW.effective_revision_id)
 EXECUTE FUNCTION campuslink_private.cap_event_invitation_expiries();
REVOKE ALL ON FUNCTION campuslink_private.event_invitation_expiry(public.club_event_invitations),
 campuslink_private.cap_event_invitation_expiries() FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION campuslink_private.cap_event_invitation_expiries() OWNER TO postgres;

CREATE FUNCTION campuslink_private.guard_event_invitation_expiry_decision()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE expiry timestamptz:=campuslink_private.event_invitation_expiry(NEW);
BEGIN
 IF (NEW.status='expired' AND NEW.decided_at<expiry)
   OR (NEW.status IN ('accepted','declined') AND NEW.decided_at>=expiry) THEN
   RAISE EXCEPTION USING errcode='23514',message='Invitation decision does not match its effective expiry.';
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER event_invitation_expiry_decision BEFORE INSERT OR UPDATE ON public.club_event_invitations
 FOR EACH ROW EXECUTE FUNCTION campuslink_private.guard_event_invitation_expiry_decision();
REVOKE ALL ON FUNCTION campuslink_private.guard_event_invitation_expiry_decision() FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION campuslink_private.guard_event_invitation_expiry_decision() OWNER TO postgres;

CREATE OR REPLACE FUNCTION campuslink_private.event_invitation_valid(i public.club_event_invitations,p_at timestamptz)
returns boolean language sql stable security invoker set search_path = '' as $$
  select coalesce(i.status='pending' and campuslink_private.event_invitation_expiry(i)>p_at and i.recipient_audience is not null
    and campuslink_private.event_recipient_eligible(i.event_id,i.recipient_id,p_at) and exists(
      select 1 from public.club_events e join public.clubs c on c.id=e.club_id
      join public.club_event_revisions r on r.id=e.effective_revision_id
      where e.id=i.event_id and c.status<>'archived' and r.ends_at>p_at
        and campuslink_private.event_participation_state(e.id,p_at) in ('active','started','frozen')
        and (i.recipient_audience='public'
          or c.leader_id=i.recipient_id
          or (i.recipient_audience='club' and exists(
            select 1 from public.club_membership_terms t where t.id=i.recipient_term_id
              and t.club_id=c.id and t.student_id=i.recipient_id
              -- Despite its name this helper checks TERM CONTINUITY and
              -- rejoin restrictions, NOT whether the student is an Officer.
              and campuslink_private.officer_membership_current(c.id,i.recipient_id,t.id,p_at)))
          or (i.recipient_audience='officers' and exists(
            select 1 from public.club_officer_appointments o where o.id=i.recipient_appointment_id
              and o.club_id=c.id and o.student_id=i.recipient_id and o.status='accepted'
              and campuslink_private.officer_membership_current(c.id,i.recipient_id,o.membership_term_id,p_at))))
    ),false);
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
      union select recipient_id from public.club_event_invitations where event_id=p_event and campuslink_private.event_invitation_valid(club_event_invitations,p_at)
      union select student_id from public.club_event_cancellation_cohort where event_id=p_event
      UNION SELECT c.leader_id FROM public.club_events e JOIN public.clubs c ON c.id=e.club_id
        WHERE e.id=p_event AND p_status='venue_reclaimed' AND c.leader_id IS NOT NULL
          AND campuslink_private.is_verified_student(c.leader_id)
    ) recipients on conflict(status_history_id,recipient_id) do nothing;
end;
$$;

CREATE OR REPLACE FUNCTION campuslink_private.event_notification_details(p_event_id uuid,p_notice_status text)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
BEGIN
  RETURN campuslink_private.event_participation_details(p_event_id);
EXCEPTION WHEN insufficient_privilege THEN
  RETURN (SELECT jsonb_build_object(
    'event_id', e.id, 'club_id', e.club_id, 'club_name', 'University Event', 'title', CASE WHEN p_notice_status='venue_reclaimed' THEN 'University venue update' ELSE 'Previous Event update' END,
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
  return query select jsonb_build_object('notification_id',o.id,'event_id',o.event_id,'status',h.status,'notice',CASE
      WHEN h.status='cancelled' AND d.event->>'essential_only'='true' THEN 'An Event you were invited to or registered for was cancelled.'
      WHEN d.event->>'current_status_unavailable'='true' AND h.status<>'venue_reclaimed' THEN 'An Event you were previously connected to has a recorded status update.'
      ELSE h.student_notice END,
    'effective_at',h.effective_at,'event',d.event)
  from public.club_event_notification_outbox o join public.club_event_status_history h on h.id=o.status_history_id
  cross join lateral (select campuslink_private.event_notification_details(o.event_id,h.status) event) d
  where o.recipient_id=auth.uid() order by o.created_at desc,o.id desc limit p_limit offset p_offset;
end;
$$;

CREATE OR REPLACE FUNCTION public.register_for_club_event(p_event_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.club_events%rowtype; r public.club_event_revisions%rowtype; at_time timestamptz; result uuid; offer uuid;
begin
  e:=campuslink_private.lock_participation_event(p_event_id); at_time:=clock_timestamp();
  select id into result from public.club_event_registrations where event_id=e.id and student_id=auth.uid() and status='confirmed';
  if result is null and not campuslink_private.event_recipient_eligible(e.id,auth.uid(),at_time) then
    raise exception using errcode='42501',message='Event registration access denied.';
  end if;
  if NOT campuslink_private.event_registration_open(e,at_time) then
    raise exception using errcode='PT422',message='Registration is closed.';
  end if;
  select * into strict r from public.club_event_revisions where id=e.effective_revision_id;
  IF r.registration_mode<>'open' THEN
    RAISE EXCEPTION USING errcode='PT422',message='This Event requires an invitation.';
  END IF;
  if result is not null then return jsonb_build_object('status','already_confirmed','registration_id',result); end if;
  perform campuslink_private.reconcile_event_invitations(e.id,at_time);
  at_time:=clock_timestamp();
  IF NOT campuslink_private.event_registration_open(e,at_time) THEN
    RAISE EXCEPTION USING errcode='PT422',message='Registration is closed.';
  END IF;
  IF NOT campuslink_private.event_recipient_eligible(e.id,auth.uid(),at_time) THEN
    RAISE EXCEPTION USING errcode='42501',message='Event registration access denied.';
  END IF;
  select id into offer from public.club_event_invitations where event_id=e.id and recipient_id=auth.uid()
    and campuslink_private.event_invitation_valid(club_event_invitations,at_time);
  if found then return public.respond_to_club_event_invitation(offer,'accept'); end if;
  if campuslink_private.event_occupied(e.id,at_time)>=r.capacity then
    raise exception using errcode='PT409',message='This event has no available places.';
  end if;
  insert into public.club_event_registrations(event_id,student_id,student_name_snapshot,confirmed_at,registered_revision_id)
    values(e.id,auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),at_time,e.effective_revision_id) returning id into result;
  return jsonb_build_object('status','confirmed','registration_id',result);
end;
$$;

CREATE OR REPLACE FUNCTION public.respond_to_club_event_invitation(p_invitation_id uuid,p_response text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare i public.club_event_invitations%rowtype; e public.club_events%rowtype; at_time timestamptz;
  reg public.club_event_registrations%rowtype;
begin
  if p_response is null or p_response not in ('accept','decline') then
    raise exception using errcode='22023',message='Choose accept or decline.';
  end if;
  select * into i from public.club_event_invitations where id=p_invitation_id and recipient_id=auth.uid();
  if not found then raise exception using errcode='42501',message='Invitation access denied.'; end if;
  e:=campuslink_private.lock_participation_event(i.event_id); at_time:=clock_timestamp();
  perform campuslink_private.reconcile_event_invitations(e.id,at_time);
  select * into strict i from public.club_event_invitations where id=p_invitation_id for update;
  if i.status='accepted' then
    select * into reg from public.club_event_registrations where source_invitation_id=i.id;
    return jsonb_build_object('status','already_accepted','registration_id',reg.id,'registration_status',reg.status);
  end if;
  if i.status<>'pending' then return jsonb_build_object('status',i.status); end if;
  if p_response='decline' then
    update public.club_event_invitations set status='declined',decided_at=at_time where id=i.id;
    return jsonb_build_object('status','declined');
  end if;
  at_time:=clock_timestamp();
  IF NOT campuslink_private.event_invitation_valid(i,at_time) THEN
    RAISE EXCEPTION USING errcode='PT409',message='This invitation is no longer valid.';
  END IF;
  IF NOT campuslink_private.event_invitation_acceptance_open(e,at_time) THEN
    RAISE EXCEPTION USING errcode='PT422',message='Registration is closed. Your valid invitation remains reserved.';
  END IF;
  -- Reservation converts to registration; never demand an EXTRA free slot.
  if exists(select 1 from public.club_event_registrations where event_id=e.id and student_id=auth.uid() and status='confirmed') then
    raise exception using errcode='PT409',message='A confirmed registration already exists.';
  end if;
  update public.club_event_invitations set status='accepted',decided_at=at_time where id=i.id;
  insert into public.club_event_registrations(event_id,student_id,student_name_snapshot,source_invitation_id,confirmed_at,registered_revision_id)
    values(e.id,auth.uid(),i.recipient_name_snapshot,i.id,at_time,e.effective_revision_id) returning * into reg;
  return jsonb_build_object('status','confirmed','registration_id',reg.id);
end;
$$;

CREATE FUNCTION public.issue_club_event_invitation_with_expiry(p_event_id uuid,p_recipient_id uuid,p_expiry text,p_custom_expires_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare e public.club_events%rowtype; r public.club_event_revisions%rowtype; at_time timestamptz;
  term_id uuid; appointment_id uuid; leader_revision uuid; result uuid; expiry timestamptz;
begin
  e:=campuslink_private.lock_participation_event(p_event_id); at_time:=clock_timestamp();
  IF NOT campuslink_private.event_officer_action(e.club_id,auth.uid(),'invite',at_time) THEN
    RAISE EXCEPTION USING errcode='42501',message='Event invitation permission required.';
  END IF;
  IF NOT campuslink_private.event_registration_open(e,at_time) THEN
    RAISE EXCEPTION USING errcode='PT422',message='Registration is closed.';
  END IF;
  if not campuslink_private.event_recipient_eligible(e.id,p_recipient_id,at_time) then
    raise exception using errcode='42501',message='Select an eligible event recipient.';
  end if;
  perform campuslink_private.reconcile_event_invitations(e.id,at_time);
  at_time:=clock_timestamp();
  IF NOT campuslink_private.event_registration_open(e,at_time) THEN
    RAISE EXCEPTION USING errcode='PT422',message='Registration is closed.';
  END IF;
  IF NOT campuslink_private.event_officer_action(e.club_id,auth.uid(),'invite',at_time)
     OR NOT campuslink_private.event_recipient_eligible(e.id,p_recipient_id,at_time) THEN
    RAISE EXCEPTION USING errcode='42501',message='Event invitation permission or recipient eligibility changed.';
  END IF;
  if exists(select 1 from public.club_event_registrations where event_id=e.id and student_id=p_recipient_id and status='confirmed')
    or exists(select 1 from public.club_event_invitations where event_id=e.id and recipient_id=p_recipient_id and status='pending') then
    raise exception using errcode='PT409',message='The student already has participation or a pending invitation.';
  end if;
  select * into strict r from public.club_event_revisions where id=e.effective_revision_id;
  expiry:=CASE p_expiry
    WHEN '12h' THEN least(at_time+interval '12 hours',r.ends_at)
    WHEN '24h' THEN least(at_time+interval '24 hours',r.ends_at)
    WHEN '48h' THEN least(at_time+interval '48 hours',r.ends_at)
    WHEN 'start' THEN r.starts_at WHEN 'end' THEN r.ends_at WHEN 'custom' THEN p_custom_expires_at END;
  IF expiry IS NULL OR NOT isfinite(expiry) OR expiry<=at_time OR expiry>r.ends_at
     OR (p_expiry<>'custom' AND p_custom_expires_at IS NOT NULL) THEN
    RAISE EXCEPTION USING errcode='22023',message='Choose an invitation expiry after issuance and no later than the approved Event end.';
  END IF;
  if campuslink_private.event_occupied(e.id,at_time)>=r.capacity then
    raise exception using errcode='PT409',message='This event has no available places.';
  end if;
  select id into term_id from public.club_membership_terms where club_id=e.club_id and student_id=p_recipient_id
    and started_at<=at_time and (ended_at is null or ended_at>at_time) and (expires_at is null or expires_at>at_time)
    order by started_at desc,id limit 1;
  select id into appointment_id from public.club_officer_appointments where club_id=e.club_id and student_id=p_recipient_id
    and status='accepted' and campuslink_private.officer_membership_current(e.club_id,p_recipient_id,membership_term_id,at_time) limit 1;
  select leadership_revision into leader_revision from public.clubs where id=e.club_id and leader_id=p_recipient_id;
  insert into public.club_event_invitations(event_id,plan_id,recipient_id,issuer_id,recipient_name_snapshot,issuer_name_snapshot,
    offered_revision_id,issued_at,expires_at,recipient_audience,recipient_term_id,recipient_appointment_id,recipient_leadership_revision)
  values(e.id,e.plan_id,p_recipient_id,auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=p_recipient_id),
    (select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),r.id,at_time,expiry,
    r.audience,term_id,appointment_id,leader_revision) returning id into result;
  return result;
end;
$$;
REVOKE ALL ON FUNCTION public.issue_club_event_invitation_with_expiry(uuid,uuid,text,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.issue_club_event_invitation_with_expiry(uuid,uuid,text,timestamptz) TO authenticated;
ALTER FUNCTION public.issue_club_event_invitation_with_expiry(uuid,uuid,text,timestamptz) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.issue_club_event_invitation(p_event_id uuid,p_recipient_id uuid)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT public.issue_club_event_invitation_with_expiry(p_event_id,p_recipient_id,'12h',NULL)
$$;

CREATE OR REPLACE FUNCTION campuslink_private.require_event_organizer(e public.club_events,p_mutation boolean,p_at timestamptz)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not (campuslink_private.event_officer_action(e.club_id,auth.uid(),'invite',p_at)
    OR campuslink_private.event_officer_action(e.club_id,auth.uid(),'withdraw',p_at)
    OR campuslink_private.event_officer_action(e.club_id,auth.uid(),'remove',p_at)
    OR campuslink_private.event_execution_permission(e,'attendance',p_at)
    OR campuslink_private.event_execution_permission(e,'walk_in',p_at)) then
    raise exception using errcode='42501',message='Current Event management permission required.';
  end if;
  if p_mutation and not campuslink_private.event_roster_change_open(e,p_at) then
    raise exception using errcode='PT422',message='Organizer changes require an unfrozen Event before its start.';
  end if;
end;
$$;

CREATE OR REPLACE FUNCTION public.search_club_event_invite_candidates(p_event_id uuid,p_search text,p_mode text default 'name',p_limit integer default 10)
returns table(student_uuid uuid,display_name text,ambiguous_name boolean,has_confirmed_registration boolean,
  has_pending_invitation boolean,can_invite boolean)
language plpgsql stable security definer set search_path='' as $$
declare e public.club_events%rowtype; query_text text; at_time timestamptz:=statement_timestamp();
begin
  select * into e from public.club_events where id=p_event_id;
  if not found then raise exception using errcode='42501',message='Event organizer access denied.'; end if;
  -- This read helper checks verified Event roles, active club and pre-start,
  -- unfrozen effective state; it does not use membership-management permissions.
  IF NOT campuslink_private.event_officer_action(e.club_id,auth.uid(),'invite',at_time) THEN
    RAISE EXCEPTION USING errcode='42501',message='Event invitation permission required.';
  END IF;
  IF NOT campuslink_private.event_registration_open(e,at_time) THEN
    RAISE EXCEPTION USING errcode='PT422',message='Registration is closed.';
  END IF;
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

CREATE FUNCTION campuslink_private.event_student_can_withdraw(p_event uuid,p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT EXISTS(SELECT FROM public.club_events e JOIN public.club_event_revisions r ON r.id=e.effective_revision_id
  WHERE e.id=p_event AND r.starts_at>p_at
    AND campuslink_private.event_participation_state(e.id,p_at) IN ('active','frozen')
    AND NOT EXISTS(SELECT FROM campuslink_private.event_execution x WHERE x.event_id=e.id))
$$;
CREATE FUNCTION campuslink_private.event_personal_attendance(p_event uuid)
RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
 WITH mine AS (
  SELECT (SELECT a.action FROM campuslink_private.event_execution_audit a
    WHERE a.event_id=p_event AND a.registration_id=r.id AND a.action IN ('check_in','check_in_corrected')
    ORDER BY a.id DESC LIMIT 1) AS latest
  FROM public.club_event_registrations r WHERE r.event_id=p_event AND r.student_id=auth.uid()
 )
 SELECT CASE WHEN NOT EXISTS(SELECT FROM mine) THEN NULL
  WHEN EXISTS(SELECT FROM mine WHERE latest='check_in') THEN 'attended'
  WHEN EXISTS(SELECT FROM mine WHERE latest='check_in_corrected') THEN 'corrected'
  WHEN EXISTS(SELECT FROM campuslink_private.event_execution_audit
    WHERE event_id=p_event AND action IN ('started','settings') AND settings->>'attendance_open'='true') THEN 'not_checked_in'
  ELSE 'not_tracked' END
$$;
REVOKE ALL ON FUNCTION campuslink_private.event_student_can_withdraw(uuid,timestamptz),
 campuslink_private.event_personal_attendance(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION campuslink_private.event_roster_change_open(e public.club_events,p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT campuslink_private.event_student_can_withdraw(e.id,p_at)
   AND campuslink_private.event_execution_allowed(e,p_at)
$$;
REVOKE ALL ON FUNCTION campuslink_private.event_roster_change_open(public.club_events,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.cancel_club_event_registration(p_registration_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare reg public.club_event_registrations%rowtype; e public.club_events%rowtype; at_time timestamptz;
begin
  select * into reg from public.club_event_registrations where id=p_registration_id and student_id=auth.uid();
  if not found then raise exception using errcode='42501',message='Registration access denied.'; end if;
  e:=campuslink_private.lock_participation_event(reg.event_id); at_time:=clock_timestamp();
  select * into strict reg from public.club_event_registrations where id=p_registration_id for update;
  if reg.status<>'confirmed' then return jsonb_build_object('status',reg.status); end if;
  if not campuslink_private.event_student_can_withdraw(e.id,at_time) then
    raise exception using errcode='PT422',message='Participation can only be withdrawn before the event starts or is cancelled.';
  end if;
  update public.club_event_registrations set status='cancelled',ended_at=at_time,ended_by=auth.uid() where id=reg.id;
  return jsonb_build_object('status','cancelled');
end;
$$;

CREATE OR REPLACE FUNCTION public.get_my_club_events(p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not campuslink_private.is_verified_student() then raise exception using errcode='42501',message='Student access denied.'; end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception using errcode='22023',message='Provide valid pagination.';
  end if;
  return query select jsonb_build_object('registration_id',r.id,'registration_status',r.status,'confirmed_at',r.confirmed_at,
    'ended_at',r.ended_at,'event',campuslink_private.event_participation_details(r.event_id),
    'attendance',campuslink_private.event_personal_attendance(r.event_id),
    'can_withdraw',r.status='confirmed' and campuslink_private.event_student_can_withdraw(r.event_id,statement_timestamp()))
  from public.club_event_registrations r where r.student_id=auth.uid() order by r.confirmed_at desc,r.id desc limit p_limit offset p_offset;
end;
$$;

CREATE OR REPLACE FUNCTION public.cancel_club_event_invitation(p_invitation_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare i public.club_event_invitations%rowtype; e public.club_events%rowtype; at_time timestamptz; reason text:=nullif(btrim(p_reason),'');
begin
  select * into i from public.club_event_invitations where id=p_invitation_id;
  if not found then raise exception using errcode='42501',message='Invitation access denied.'; end if;
  e:=campuslink_private.lock_participation_event(i.event_id); at_time:=clock_timestamp();
  IF NOT campuslink_private.event_officer_action(e.club_id,auth.uid(),'withdraw',at_time) THEN
    RAISE EXCEPTION USING errcode='42501',message='Event action permission required.';
  END IF;
  IF NOT campuslink_private.event_roster_change_open(e,at_time) THEN
    RAISE EXCEPTION USING errcode='PT422',message='Organizer changes require an unfrozen Event before its start.';
  END IF;
  if i.issuer_id is distinct from auth.uid() and not exists(select 1 from public.clubs where id=e.club_id and leader_id=auth.uid()) then
    raise exception using errcode='42501',message='Only the issuer or current Leader may cancel this invitation.';
  end if;
  if reason is null or char_length(reason)>2000 or reason !~ '[^[:space:]]' then
    raise exception using errcode='22023',message='Provide a cancellation reason of 1–2000 characters.';
  end if;
  perform campuslink_private.reconcile_event_invitations(e.id,at_time);
  select * into strict i from public.club_event_invitations where id=p_invitation_id for update;
  if i.status<>'pending' then return jsonb_build_object('status',i.status); end if;
  update public.club_event_invitations set status='cancelled',decided_at=at_time,closed_by=auth.uid(),internal_reason=reason where id=i.id;
  return jsonb_build_object('status','cancelled');
end;
$$;

CREATE OR REPLACE FUNCTION public.remove_club_event_participant(p_registration_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare reg public.club_event_registrations%rowtype; e public.club_events%rowtype; at_time timestamptz; reason text:=nullif(btrim(p_reason),'');
begin
  select * into reg from public.club_event_registrations where id=p_registration_id;
  if not found then raise exception using errcode='42501',message='Participant access denied.'; end if;
  e:=campuslink_private.lock_participation_event(reg.event_id); at_time:=clock_timestamp();
  IF NOT campuslink_private.event_officer_action(e.club_id,auth.uid(),'remove',at_time) THEN
    RAISE EXCEPTION USING errcode='42501',message='Event action permission required.';
  END IF;
  IF NOT campuslink_private.event_roster_change_open(e,at_time) THEN
    RAISE EXCEPTION USING errcode='PT422',message='Organizer changes require an unfrozen Event before its start.';
  END IF;
  if reason is null or char_length(reason)>2000 or reason !~ '[^[:space:]]' then
    raise exception using errcode='22023',message='Provide a removal reason of 1–2000 characters.';
  end if;
  select * into strict reg from public.club_event_registrations where id=p_registration_id for update;
  if reg.status<>'confirmed' then return jsonb_build_object('status',reg.status); end if;
  update public.club_event_registrations set status='removed',ended_at=at_time,ended_by=auth.uid(),removal_reason=reason where id=reg.id;
  return jsonb_build_object('status','removed');
end;
$$;

CREATE OR REPLACE FUNCTION public.get_club_event_participants(p_event_id uuid,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare e public.club_events%rowtype;
begin
  select * into e from public.club_events where id=p_event_id;
  if not found then raise exception using errcode='42501',message='Participant access denied.'; end if;
  IF NOT campuslink_private.event_officer_action(e.club_id,auth.uid(),'remove',statement_timestamp()) THEN
    RAISE EXCEPTION USING errcode='42501',message='Event action permission required.';
  END IF;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception using errcode='22023',message='Provide valid pagination.';
  end if;
  return query select jsonb_build_object('registration_id',r.id,'name',coalesce(r.student_name_snapshot,'Name unavailable'),
    'confirmed_at',r.confirmed_at,'can_remove',campuslink_private.event_roster_change_open(e,statement_timestamp()))
  from public.club_event_registrations r where r.event_id=e.id and r.status='confirmed'
  order by r.confirmed_at,r.id limit p_limit offset p_offset;
end;
$$;

CREATE FUNCTION public.search_club_event_participants(p_event_id uuid,p_search text,p_limit integer,p_offset integer)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare e public.club_events%rowtype;
begin
  select * into e from public.club_events where id=p_event_id;
  if not found then raise exception using errcode='42501',message='Participant access denied.'; end if;
  IF NOT campuslink_private.event_officer_action(e.club_id,auth.uid(),'remove',statement_timestamp()) THEN
    RAISE EXCEPTION USING errcode='42501',message='Event action permission required.';
  END IF;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception using errcode='22023',message='Provide valid pagination.';
  end if;
  IF p_search IS NULL OR char_length(btrim(p_search))>120 THEN
    RAISE EXCEPTION USING errcode='22023',message='Enter up to 120 characters.';
  END IF;
  return query select jsonb_build_object('registration_id',r.id,'name',coalesce(r.student_name_snapshot,'Name unavailable'),
    'confirmed_at',r.confirmed_at,'can_remove',campuslink_private.event_roster_change_open(e,statement_timestamp()))
  from public.club_event_registrations r where r.event_id=e.id and r.status='confirmed' AND strpos(lower(coalesce(r.student_name_snapshot,'')),lower(btrim(p_search)))>0
  order by r.confirmed_at,r.id limit p_limit offset p_offset;
end;
$$;
REVOKE ALL ON FUNCTION public.search_club_event_participants(uuid,text,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.search_club_event_participants(uuid,text,integer,integer) TO authenticated;
ALTER FUNCTION public.search_club_event_participants(uuid,text,integer,integer) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.get_club_event_invitations(p_event_id uuid,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare e public.club_events%rowtype;
begin
  select * into e from public.club_events where id=p_event_id;
  if not found then raise exception using errcode='42501',message='Invitation access denied.'; end if;
  IF NOT (campuslink_private.event_officer_action(e.club_id,auth.uid(),'invite',statement_timestamp()) OR campuslink_private.event_officer_action(e.club_id,auth.uid(),'withdraw',statement_timestamp())) THEN
    RAISE EXCEPTION USING errcode='42501',message='Event action permission required.';
  END IF;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception using errcode='22023',message='Provide valid pagination.';
  end if;
  return query select jsonb_build_object('invitation_id',i.id,'recipient_name',coalesce(i.recipient_name_snapshot,'Name unavailable'),
    'issuer_name',coalesce(i.issuer_name_snapshot,'Name unavailable'),'issued_at',i.issued_at,'expires_at',campuslink_private.event_invitation_expiry(i),
    'offered_fee_myr',(select fee_myr from public.club_event_revisions where id=i.offered_revision_id),
    'status',case when i.status<>'pending' then i.status when campuslink_private.event_invitation_expiry(i)<=statement_timestamp() then 'expired'
      when campuslink_private.event_invitation_valid(i,statement_timestamp()) then 'pending' else 'invalidated' end,
    'can_cancel',campuslink_private.event_officer_action(e.club_id,auth.uid(),'withdraw',statement_timestamp())
      and campuslink_private.event_invitation_valid(i,statement_timestamp())
      and campuslink_private.event_roster_change_open(e,statement_timestamp())
      and (i.issuer_id=auth.uid() or exists(select 1 from public.clubs where id=e.club_id and leader_id=auth.uid())))
  from public.club_event_invitations i where i.event_id=e.id and (i.issuer_id=auth.uid() or campuslink_private.event_officer_action(e.club_id,auth.uid(),'invite',statement_timestamp())) order by i.issued_at desc,i.id desc limit p_limit offset p_offset;
end;
$$;

CREATE OR REPLACE FUNCTION public.get_club_event_revision_requests(p_event_id uuid default null,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
declare admin boolean:=campuslink_private.is_platform_administrator();
begin
  if not campuslink_private.is_verified_student() or not (admin or exists(select 1 from public.club_events e
    join public.clubs c on c.id=e.club_id where e.id=p_event_id and c.status='active' and c.leader_id=auth.uid())) then
    raise exception using errcode='42501',message='Revision history access denied.';
  end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then raise exception using errcode='22023',message='Invalid pagination.'; end if;
  return query select jsonb_build_object('request_id',q.id,'event_id',e.id,'expected_event_version',q.expected_event_version,
    'current_event_version',e.version,'reason',q.reason,'requires_administrator',q.requires_administrator,
    'revision',to_jsonb(r)-'submitted_by'-'leader_id_snapshot'-'leadership_revision',
    'review',(select to_jsonb(v)-'reviewer_id' from public.club_event_reviews v where v.revision_id=r.id),
    'applied',exists(select 1 from public.club_event_audit a where a.event_id=e.id and a.action='revision_activated'
      and (a.after_data->>'id'=r.id::text or a.after_data->'revision'->>'id'=r.id::text)),
    'superseded_by_commencement',q.requires_administrator AND EXISTS(
      SELECT FROM campuslink_private.event_execution x WHERE x.event_id=e.id AND x.revision_id=q.base_revision_id
        AND x.started_version=q.expected_event_version AND x.started_at>=q.requested_at)
      AND NOT EXISTS(SELECT FROM public.club_event_reviews h WHERE h.revision_id=q.revision_id),
    'current',e.status='published' and e.version=q.expected_event_version and e.effective_revision_id=q.base_revision_id)
  from public.club_event_change_requests q join public.club_events e on e.id=q.event_id join public.club_event_revisions r on r.id=q.revision_id
  where (p_event_id is null or e.id=p_event_id)
  order by q.requested_at desc,q.id desc limit p_limit offset p_offset;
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
  organizer:=campuslink_private.event_officer_action(c.id,auth.uid(),'invite',at_time)
    OR campuslink_private.event_officer_action(c.id,auth.uid(),'withdraw',at_time)
    OR campuslink_private.event_officer_action(c.id,auth.uid(),'remove',at_time)
    OR campuslink_private.event_officer_action(c.id,auth.uid(),'attendance',at_time)
    OR campuslink_private.event_officer_action(c.id,auth.uid(),'walk_in',at_time);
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

CREATE OR REPLACE FUNCTION public.get_club_event_capabilities(p_event_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.club_events%rowtype; c public.clubs%rowtype; r public.club_event_revisions%rowtype;
  reg public.club_event_registrations%rowtype; offer public.club_event_invitations%rowtype;
  at_time timestamptz:=statement_timestamp(); state text; eligible boolean; organizer boolean; leader boolean; may_invite boolean; may_withdraw boolean; may_remove boolean;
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
  may_invite:=campuslink_private.event_officer_action(e.club_id,auth.uid(),'invite',at_time);
  may_withdraw:=campuslink_private.event_officer_action(e.club_id,auth.uid(),'withdraw',at_time);
  may_remove:=campuslink_private.event_officer_action(e.club_id,auth.uid(),'remove',at_time);
  organizer:=may_invite OR may_withdraw OR may_remove OR campuslink_private.event_execution_permission(e,'attendance',at_time)
    OR campuslink_private.event_execution_permission(e,'walk_in',at_time);
  organization_open:=campuslink_private.event_roster_change_open(e,at_time);
  select * into reg from public.club_event_registrations v where v.event_id=e.id and v.student_id=auth.uid()
    order by (v.status='confirmed') desc,v.confirmed_at desc,v.id desc limit 1;
  confirmed:=coalesce(reg.status='confirmed',false);
  select * into offer from public.club_event_invitations i where i.event_id=e.id and i.recipient_id=auth.uid()
    and campuslink_private.event_invitation_valid(i,at_time) order by i.issued_at desc,i.id desc limit 1;
  has_offer:=offer.id is not null;
  occupied:=campuslink_private.event_occupied(e.id,at_time);
  return jsonb_build_object('event_id',e.id,'effective_status',state,'server_now',at_time,
    'registration_id',reg.id,'registration_status',reg.status,'confirmed_registration_id',case when confirmed then reg.id end,
    'pending_invitation_id',offer.id,'pending_invitation_expires_at',campuslink_private.event_invitation_expiry(offer),
    'invitation_milliseconds_remaining',case when has_offer then greatest(0::bigint,floor(extract(epoch from (campuslink_private.event_invitation_expiry(offer)-at_time))*1000)::bigint) end,
    'is_current_leader',leader,'is_current_organizer',organizer,
    -- An existing valid offer already reserves its place: open registration can
    -- convert it even when the last place is reserved, just like Phase 4 writes.
    'can_register',coalesce(campuslink_private.event_registration_open(e,at_time) and eligible and not confirmed
      and r.registration_mode='open' and (has_offer or occupied<r.capacity),false),
    'registration_open',campuslink_private.event_registration_open(e,at_time),
    'waiting_to_start',state='active' AND r.starts_at<=at_time,
    'attendance',campuslink_private.event_personal_attendance(e.id),
    'assisted_registration',false,
    'can_respond',has_offer,'can_accept_invitation',has_offer AND campuslink_private.event_invitation_acceptance_open(e,at_time),'can_withdraw',confirmed AND campuslink_private.event_student_can_withdraw(e.id,at_time),
    'can_invite',coalesce(may_invite and campuslink_private.event_registration_open(e,at_time) and occupied<r.capacity,false),
    'can_view_participants',may_remove,'can_view_invitations',may_invite OR may_withdraw,'can_manage_participants',may_remove AND organization_open,
    -- General organizer workflow only; invitation-level can_cancel and issuer/
    -- current-Leader checks in cancel_club_event_invitation remain authoritative.
    'can_cancel_invitations',may_withdraw AND organization_open,
    -- Includes proposing frozen revisions, NOT bypassing administrator approval
    -- or changing the fixed freeze deadline directly.
    'can_edit_arrangements',coalesce(NOT EXISTS(SELECT FROM campuslink_private.event_execution WHERE event_id=e.id) AND leader and c.status='active' and e.status='published'
      and state in ('active','frozen') and r.starts_at>at_time,false),
    -- Phase 5 intentionally permits current-Leader cancellation during an ongoing
    -- Event, but not after effective completion/cancellation. Do not narrow it.
    'can_cancel_event',coalesce(leader and c.status='active' and e.status='published' and state in ('active','frozen','started'),false));
end;
$$;

CREATE OR REPLACE FUNCTION public.discover_club_events(p_club_id uuid default null,p_search text default '',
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
    select a.* from authorized a where (CASE WHEN p_period='upcoming' THEN a.state='active' AND a.starts_at>at_time
      WHEN p_period='started' THEN a.state='started' OR (a.state='active' AND a.starts_at<=at_time)
      ELSE a.state='completed' END)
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

CREATE OR REPLACE FUNCTION public.revise_published_club_event(p_event_id uuid,p_expected_version bigint,p_title text,p_description text,
  p_audience text,p_campus_kind text,p_starts_at timestamptz,p_ends_at timestamptz,p_venue_id uuid,p_external_location text,
  p_expected_attendance integer,p_capacity integer,p_registration_mode text,p_fee_myr numeric,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.club_events%rowtype; old_r public.club_event_revisions%rowtype; r public.club_event_revisions%rowtype;
  needs_review boolean; schedule_change boolean; request_id uuid; n integer; leader_revision uuid;
begin
  e:=campuslink_private.lock_participation_event(p_event_id);
  IF EXISTS(SELECT FROM campuslink_private.event_execution WHERE event_id=e.id) THEN
    RAISE EXCEPTION USING errcode='PT422',message='Arrangements cannot change after actual commencement.';
  END IF;
  perform campuslink_private.require_lifecycle_actor(e,false,p_expected_version);
  perform campuslink_private.validate_lifecycle_text(p_reason);
  select * into strict old_r from public.club_event_revisions where id=e.effective_revision_id;
  if old_r.starts_at<=clock_timestamp() then raise exception using errcode='PT422',message='Arrangement changes must be made before Event start.'; end if;
  perform campuslink_private.validate_initial_event_arrangements(p_title,p_description,p_audience,p_campus_kind,p_starts_at,
    p_ends_at,p_venue_id,p_external_location,p_expected_attendance,p_capacity,p_registration_mode,p_fee_myr);
  if exists(select 1 from public.club_event_invitations where event_id=e.id)
    or exists(select 1 from public.club_event_registrations where event_id=e.id) then
    if row(p_audience,p_registration_mode,p_fee_myr) is distinct from row(old_r.audience,old_r.registration_mode,old_r.fee_myr) then
      raise exception using errcode='PT422',message='Audience, fee and admission mode are fixed after participation activity.';
    end if;
  end if;
  if p_capacity<campuslink_private.event_occupied(e.id,clock_timestamp()) then
    raise exception using errcode='PT422',message='Capacity cannot be below occupied places.';
  end if;
  if p_campus_kind='on_campus' and not exists(select 1 from public.club_event_venues where id=p_venue_id and enabled) then
    raise exception using errcode='22023',message='Choose an enabled university venue.';
  end if;
  schedule_change:=row(p_starts_at,p_ends_at,p_campus_kind,p_venue_id) is distinct from row(old_r.starts_at,old_r.ends_at,old_r.campus_kind,old_r.venue_id);
  needs_review:=old_r.campus_kind='on_campus' or p_campus_kind='on_campus' or (e.frozen_at is not null and schedule_change);
  select max(revision_number)+1 into n from public.club_event_revisions where plan_id=e.plan_id;
  select leadership_revision into leader_revision from public.clubs where id=e.club_id;
  insert into public.club_event_revisions(plan_id,revision_number,base_revision_id,title,description,audience,campus_kind,
    venue_id,external_location,starts_at,ends_at,expected_attendance,capacity,registration_mode,fee_myr,submitted_by,leader_id_snapshot,leadership_revision)
  values(e.plan_id,n,old_r.id,btrim(p_title),p_description,p_audience,p_campus_kind,p_venue_id,p_external_location,p_starts_at,p_ends_at,
    p_expected_attendance,p_capacity,p_registration_mode,p_fee_myr,auth.uid(),auth.uid(),leader_revision) returning * into r;
  insert into public.club_event_change_requests(event_id,revision_id,base_revision_id,expected_event_version,requires_administrator,requested_by,reason)
    values(e.id,r.id,old_r.id,e.version+1,needs_review,auth.uid(),p_reason) returning id into request_id;
  if needs_review then
    update public.club_events set version=version+1 where id=e.id;
    perform campuslink_private.lifecycle_audit(e,'revision_requested',p_reason,to_jsonb(old_r),to_jsonb(r),false);
    return jsonb_build_object('status','awaiting_administrator','request_id',request_id,'version',e.version+1);
  end if;
  update public.club_events set effective_revision_id=r.id,version=version+1 where id=e.id;
  perform campuslink_private.lifecycle_audit(e,'revision_activated',p_reason,to_jsonb(old_r),to_jsonb(r),false);
  perform campuslink_private.lifecycle_notice(e.id,'arrangements_changed','Event arrangements changed. Review your attendance details.',clock_timestamp());
  return jsonb_build_object('status','applied','request_id',request_id,'version',e.version+1);
end;
$$;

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
        AND (b.state=CASE WHEN event.status='published' THEN 'active' ELSE 'released' END
          OR (event.status='completed' AND b.state='active' AND EXISTS(
            SELECT FROM campuslink_private.event_execution x WHERE x.event_id=event.id AND x.completed_at IS NOT NULL)))))
    OR EXISTS (SELECT FROM public.club_event_reservations b WHERE b.event_id=event.id AND b.state='active'
      AND (b.revision_id<>revision.id OR revision.campus_kind<>'on_campus' OR (event.status<>'published' AND NOT (event.status='completed' AND EXISTS(
        SELECT FROM campuslink_private.event_execution x WHERE x.event_id=event.id AND x.completed_at IS NOT NULL))))) THEN
    RAISE EXCEPTION USING errcode='23514',message='Effective event arrangements and venue booking must match.';
  END IF;
  return null;
end;
$$;

CREATE OR REPLACE FUNCTION campuslink_private.reconcile_event_invitations(p_event_id uuid,p_at timestamptz,p_recipient_id uuid default null)
returns void language plpgsql security invoker set search_path='' as $$
declare i public.club_event_invitations%rowtype;
begin
  perform campuslink_private.maintain_event_locked(p_event_id,p_at);
  for i in select * from public.club_event_invitations where event_id=p_event_id and status='pending'
    and (p_recipient_id is null or recipient_id=p_recipient_id) order by id for update loop
    if campuslink_private.event_invitation_expiry(i)<=p_at then update public.club_event_invitations set status='expired',decided_at=greatest(p_at,issued_at) where id=i.id;
    elsif not campuslink_private.event_invitation_valid(i,p_at) then
      update public.club_event_invitations set status='invalidated',decided_at=greatest(p_at,issued_at),closed_by_system=true,
        internal_reason='Event or recipient eligibility no longer permits admission.' where id=i.id;
    end if;
  end loop;
end;
$$;

CREATE OR REPLACE FUNCTION campuslink_private.cancel_event_locked(p_event uuid,p_at timestamptz,p_reason text,p_notice text,p_system boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare e public.club_events%rowtype; i public.club_event_invitations%rowtype; before_data jsonb;
begin
  select * into strict e from public.club_events where id=p_event;
  if e.status<>'published' then return; end if;
  before_data:=to_jsonb(e); p_at:=greatest(p_at,e.published_at);
  perform 1 from public.club_event_invitations where event_id=e.id order by id for update;
  perform 1 from public.club_event_registrations where event_id=e.id order by id for update;
  insert into public.club_event_cancellation_cohort(event_id,student_id,category,registration_id,effective_at)
    select e.id,student_id,'confirmed_participant',id,p_at from public.club_event_registrations
    where event_id=e.id and confirmed_at<=p_at and (ended_at is null or ended_at>p_at);
  -- Historical pending records are NOT confirmed participants. Use decision
  -- timestamps, never a delayed reconciler's current status, for as-of history.
  insert into public.club_event_cancellation_cohort(event_id,student_id,category,invitation_id,effective_at)
    select e.id,offer.recipient_id,'pending_invitee',offer.id,p_at from public.club_event_invitations offer
    where offer.event_id=e.id and offer.issued_at<=p_at and campuslink_private.event_invitation_expiry(offer)>p_at
      and (offer.decided_at is null or offer.decided_at>p_at);
  update public.club_event_reservations set state='released',closed_at=greatest(clock_timestamp(),created_at)
    where event_id=e.id and state='active';
  update public.club_events set status='cancelled',cancelled_at=p_at,cancellation_reason=p_reason,
    cancelled_by_system=p_system,cancellation_actor_id=case when not p_system then auth.uid() end,version=version+1 where id=e.id;
  for i in select * from public.club_event_invitations where event_id=e.id and status='pending' order by id loop
    if campuslink_private.event_invitation_expiry(i)<=p_at then
      update public.club_event_invitations set status='expired',decided_at=greatest(clock_timestamp(),campuslink_private.event_invitation_expiry(i)) where id=i.id;
    else
      update public.club_event_invitations set status='invalidated',decided_at=greatest(clock_timestamp(),i.issued_at),
        closed_by_system=true,internal_reason='Event cancelled.' where id=i.id;
    end if;
  end loop;
  perform campuslink_private.lifecycle_audit(e,'cancelled',p_reason,before_data,
    (select to_jsonb(v) from public.club_events v where id=e.id),p_system);
  perform campuslink_private.lifecycle_notice(e.id,'cancelled',p_notice,p_at);
end;
$$;

CREATE OR REPLACE FUNCTION public.get_club_event_cancellation_snapshot(p_event_id uuid,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not campuslink_private.is_verified_student() or not (campuslink_private.is_platform_administrator() or exists(
    select 1 from public.club_events e join public.clubs c on c.id=e.club_id where e.id=p_event_id and c.status='active' and c.leader_id=auth.uid())) then
    raise exception using errcode='42501',message='Cancellation history access denied.';
  end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then raise exception using errcode='22023',message='Invalid pagination.'; end if;
  return query select jsonb_build_object('category',h.category,'effective_at',h.effective_at,
    'name',coalesce(r.student_name_snapshot,i.recipient_name_snapshot,'Name unavailable'),
    'issuer_name',i.issuer_name_snapshot,'invitation_issued_at',i.issued_at,'invitation_expires_at',campuslink_private.event_invitation_expiry(i))
  from public.club_event_cancellation_cohort h left join public.club_event_registrations r on r.id=h.registration_id
    left join public.club_event_invitations i on i.id=h.invitation_id
  where h.event_id=p_event_id order by h.category,h.id limit p_limit offset p_offset;
end;
$$;

CREATE OR REPLACE FUNCTION campuslink_private.event_occupied(p_event_id uuid,p_at timestamptz)
returns bigint language sql stable security invoker set search_path = '' as $$
  select (select count(*) from public.club_event_registrations where event_id=p_event_id and status='confirmed')
    + (select count(*) from public.club_event_invitations i where i.event_id=p_event_id
      and campuslink_private.event_invitation_valid(i,p_at));
$$;

CREATE OR REPLACE FUNCTION campuslink_private.maintain_event_locked(p_event uuid,p_now timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
declare e public.club_events%rowtype; due_at timestamptz; end_time timestamptz;
begin
  select * into strict e from public.club_events where id=p_event;
  IF e.status='completed' AND EXISTS(SELECT FROM campuslink_private.event_execution x
      JOIN public.club_event_revisions r ON r.id=x.revision_id WHERE x.event_id=e.id
        AND x.completed_at IS NOT NULL AND r.ends_at<=p_now) THEN
    UPDATE public.club_event_reservations SET state='released',closed_at=greatest(clock_timestamp(),created_at)
      WHERE event_id=e.id AND state='active';
  DELETE FROM public.club_event_venue_buffer_holds h USING public.club_event_reservations b
    WHERE h.reservation_id=b.id AND b.event_id=e.id AND b.state='released'
      AND h.ends_at+make_interval(mins=>h.cleanup_minutes)<=p_now;
    RETURN;
  END IF;
  DELETE FROM public.club_event_venue_buffer_holds h USING public.club_event_reservations b
    WHERE h.reservation_id=b.id AND b.event_id=e.id AND b.state='released'
      AND h.ends_at+make_interval(mins=>h.cleanup_minutes)<=p_now;
  if e.status<>'published' then return; end if;
  due_at:=campuslink_private.event_cancellation_due(e,p_now);
  if due_at is not null then
    perform campuslink_private.cancel_event_locked(e.id,due_at,'Automatic lifecycle deadline cancellation.',
      'Event cancelled. Discuss any external refund arrangements with the organizers.',true);
    return;
  end if;
  select ends_at into strict end_time from public.club_event_revisions where id=e.effective_revision_id;
  if e.frozen_at is null and end_time<=p_now then
    update public.club_event_reservations set state='released',closed_at=greatest(clock_timestamp(),created_at)
      where event_id=e.id and state='active';
    update public.club_events set status='completed',version=version+1 where id=e.id;
    perform campuslink_private.lifecycle_audit(e,'completed',null,to_jsonb(e),
      (select to_jsonb(v) from public.club_events v where id=e.id),true);
    perform campuslink_private.lifecycle_notice(e.id,'completed','Event completed.',end_time);
  DELETE FROM public.club_event_venue_buffer_holds h USING public.club_event_reservations b
    WHERE h.reservation_id=b.id AND b.event_id=e.id AND b.state='released'
      AND h.ends_at+make_interval(mins=>h.cleanup_minutes)<=p_now;
  end if;
end;
$$;

CREATE OR REPLACE FUNCTION campuslink_private.reconcile_event_lifecycle_batch(p_limit integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare item record; processed integer:=0;
begin
  if p_limit is null or p_limit not between 1 and 50 then raise exception using errcode='22023',message='Choose a maintenance limit of 1–50.'; end if;
  for item in select e.id,e.club_id from public.club_events e join public.club_event_revisions r on r.id=e.effective_revision_id
    where (e.status='published' and ((e.frozen_at IS NULL AND r.ends_at<=statement_timestamp()) or campuslink_private.event_cancellation_due(e,statement_timestamp()) is not null))
     OR (e.status='completed' AND r.ends_at<=statement_timestamp() AND EXISTS(
       SELECT FROM campuslink_private.event_execution x WHERE x.event_id=e.id AND x.completed_at IS NOT NULL) AND exists(
       select from public.club_event_reservations b where b.event_id=e.id and b.state='active'))
     OR EXISTS(SELECT FROM public.club_event_venue_buffer_holds h JOIN public.club_event_reservations b ON b.id=h.reservation_id
       WHERE b.event_id=e.id AND b.state='released' AND h.ends_at+make_interval(mins=>h.cleanup_minutes)<=statement_timestamp())
      OR EXISTS(SELECT FROM public.club_event_invitations i
         WHERE i.event_id=e.id AND i.status='pending' AND NOT campuslink_private.event_invitation_valid(i,statement_timestamp()))
       OR (EXISTS(SELECT FROM campuslink_private.club_event_pending_cancellation_requests q WHERE q.event_id=e.id)
           AND campuslink_private.event_participation_state(e.id,statement_timestamp()) IN ('completed','cancelled'))
    order by e.club_id,e.id loop
    -- Bound completed work, not the candidates inspected when rows are locked.
    perform 1 from public.clubs where id=item.club_id for update skip locked;
    if not found then continue; end if;
    perform 1 from public.club_events where id=item.id for update skip locked;
    if not found then continue; end if;
    PERFORM campuslink_private.reconcile_event_invitations(item.id,clock_timestamp());
    IF campuslink_private.event_participation_state(item.id,clock_timestamp()) IN ('completed','cancelled') THEN
      PERFORM campuslink_private.reconcile_cancellation_request(item.id);
    END IF;
    processed:=processed+1;
    EXIT WHEN processed>=p_limit;
  end loop;
  return jsonb_build_object('processed',processed);
end;
$$;
-- Scheduler-only entry point. Platform admins retain their authorized manual RPC.
CREATE FUNCTION public.run_club_event_maintenance(p_limit integer DEFAULT 20)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT campuslink_private.reconcile_event_lifecycle_batch(p_limit)
$$;
REVOKE ALL ON FUNCTION public.run_club_event_maintenance(integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.run_club_event_maintenance(integer) TO service_role;
ALTER FUNCTION public.run_club_event_maintenance(integer) OWNER TO postgres;

-- Leader controls are serialized by the existing Club -> Event lock order.
CREATE FUNCTION public.control_club_event_execution(p_event_id uuid,p_expected_version bigint,p_action text,
 p_registration_open boolean DEFAULT NULL,p_attendance_open boolean DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.club_events; x campuslink_private.event_execution; at_time timestamptz;
BEGIN
 e:=campuslink_private.lock_participation_event(p_event_id);
 PERFORM campuslink_private.require_lifecycle_actor(e,false,p_expected_version);
 IF p_action='start' THEN
   -- Buffer settings serialize on the booked venue. Read the window again after waiting.
   PERFORM 1 FROM public.club_event_venues v WHERE v.id=(SELECT r.venue_id FROM public.club_event_revisions r WHERE r.id=e.effective_revision_id) FOR UPDATE;
 END IF;
 at_time:=clock_timestamp();
 PERFORM campuslink_private.require_lifecycle_actor(e,false,p_expected_version);
 IF NOT campuslink_private.event_execution_allowed(e,at_time) THEN
   RAISE EXCEPTION USING errcode='PT422',message='This Event cannot operate now.';
 END IF;
 SELECT * INTO x FROM campuslink_private.event_execution WHERE event_id=e.id;
 IF p_action='start' THEN
   IF x.event_id IS NOT NULL THEN RAISE EXCEPTION USING errcode='PT409',message='This Event has already commenced.'; END IF;
   IF p_registration_open IS NULL OR p_attendance_open IS NULL OR NOT campuslink_private.event_can_start(e,at_time) THEN
     RAISE EXCEPTION USING errcode='PT422',message='The approved commencement window is not open or settings are missing.';
   END IF;
   INSERT INTO campuslink_private.event_execution(event_id,revision_id,started_at,started_by,started_version,registration_open,attendance_open)
     VALUES(e.id,e.effective_revision_id,at_time,auth.uid(),e.version,p_registration_open,p_attendance_open);
 ELSIF p_action='settings' AND x.event_id IS NOT NULL AND (p_registration_open IS NOT NULL OR p_attendance_open IS NOT NULL) THEN
   UPDATE campuslink_private.event_execution SET registration_open=coalesce(p_registration_open,registration_open),
     attendance_open=coalesce(p_attendance_open,attendance_open) WHERE event_id=e.id;
 ELSIF p_action='completed' AND x.event_id IS NOT NULL THEN
   UPDATE campuslink_private.event_execution SET completed_at=at_time,registration_open=false,attendance_open=false WHERE event_id=e.id;
 ELSE
   RAISE EXCEPTION USING errcode='PT422',message='Start the Event before changing settings or completing it.';
 END IF;
 INSERT INTO campuslink_private.event_execution_audit(event_id,actor_id,action,recorded_at,settings)
 SELECT event_id,auth.uid(),CASE WHEN p_action='start' THEN 'started' ELSE p_action END,at_time,
   jsonb_build_object('registration_open',registration_open,'attendance_open',attendance_open)
 FROM campuslink_private.event_execution WHERE event_id=e.id;
 IF p_action='completed' THEN
   PERFORM campuslink_private.lifecycle_notice(e.id,'completed','The Club Leader completed this Event.',at_time);
 END IF;
 UPDATE public.club_events SET version=version+1,status=CASE WHEN p_action='completed' THEN 'completed' ELSE status END WHERE id=e.id;
 IF p_action='completed' THEN
   PERFORM campuslink_private.lifecycle_audit(e,'completed','Completed early by the current Club Leader.',NULL,NULL,false);
   PERFORM campuslink_private.reconcile_event_invitations(e.id,at_time);
 END IF;
END;
$$;

CREATE FUNCTION public.set_club_event_officer_permissions(p_club_id uuid,p_appointment_id uuid,p_attendance boolean,p_walk_ins boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.clubs;
BEGIN
 PERFORM campuslink_private.lock_club_for_membership(p_club_id,true,true);
 SELECT * INTO STRICT c FROM public.clubs WHERE id=p_club_id;
 IF NOT campuslink_private.is_verified_student() OR c.leader_id IS DISTINCT FROM auth.uid() THEN
   RAISE EXCEPTION USING errcode='42501',message='Current Club Leader required.';
 END IF;
 UPDATE public.club_officer_appointments SET manage_event_attendance=p_attendance,register_event_walk_ins=p_walk_ins
 WHERE id=p_appointment_id AND club_id=c.id AND status='accepted'
   AND campuslink_private.officer_membership_current(c.id,student_id,membership_term_id,clock_timestamp());
 IF NOT FOUND THEN RAISE EXCEPTION USING errcode='PT409',message='An eligible accepted Officer is required.'; END IF;
 INSERT INTO campuslink_private.event_officer_permission_audit(appointment_id,actor_id,attendance,walk_ins)
 VALUES(p_appointment_id,auth.uid(),p_attendance,p_walk_ins);
END;
$$;

CREATE FUNCTION public.set_club_event_permission_flags(p_club_id uuid,p_appointment_id uuid,p_attendance boolean,p_walk_ins boolean,
 p_proposal boolean,p_invitations boolean,p_withdrawal boolean,p_removal boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.clubs;
BEGIN
 PERFORM campuslink_private.lock_club_for_membership(p_club_id,true,true);
 SELECT * INTO STRICT c FROM public.clubs WHERE id=p_club_id;
 IF NOT campuslink_private.is_verified_student() OR c.leader_id IS DISTINCT FROM auth.uid() THEN
   RAISE EXCEPTION USING errcode='42501',message='Current Club Leader required.';
 END IF;
 UPDATE public.club_officer_appointments SET manage_event_attendance=p_attendance,register_event_walk_ins=p_walk_ins,
   propose_events=p_proposal,invite_event_participants=p_invitations,withdraw_event_invitations=p_withdrawal,remove_event_participants=p_removal
 WHERE id=p_appointment_id AND club_id=c.id AND status='accepted'
   AND campuslink_private.officer_membership_current(c.id,student_id,membership_term_id,clock_timestamp());
 IF NOT FOUND THEN RAISE EXCEPTION USING errcode='PT409',message='An eligible accepted Officer is required.'; END IF;
 INSERT INTO campuslink_private.event_officer_permission_audit(appointment_id,actor_id,attendance,walk_ins,proposal,invitations,withdrawal,removal)
 VALUES(p_appointment_id,auth.uid(),p_attendance,p_walk_ins,p_proposal,p_invitations,p_withdrawal,p_removal);
END;
$$;
REVOKE ALL ON FUNCTION public.set_club_event_permission_flags(uuid,uuid,boolean,boolean,boolean,boolean,boolean,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.set_club_event_permission_flags(uuid,uuid,boolean,boolean,boolean,boolean,boolean,boolean) TO authenticated;
ALTER FUNCTION public.set_club_event_permission_flags(uuid,uuid,boolean,boolean,boolean,boolean,boolean,boolean) OWNER TO postgres;

CREATE FUNCTION public.get_club_event_officer_permissions(p_club_id uuid,p_appointment_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT campuslink_private.is_verified_student() OR NOT EXISTS(
   SELECT FROM public.clubs WHERE id=p_club_id AND status='active' AND leader_id=auth.uid()) THEN
   RAISE EXCEPTION USING errcode='42501',message='Current Club Leader required.';
 END IF;
 RETURN (SELECT jsonb_build_object('attendance',manage_event_attendance,'walk_ins',register_event_walk_ins,
  'proposal',propose_events,'invitations',invite_event_participants,'withdrawal',withdraw_event_invitations,'removal',remove_event_participants)
 FROM public.club_officer_appointments WHERE club_id=p_club_id AND id=p_appointment_id AND status='accepted');
END;
$$;

CREATE FUNCTION public.record_club_event_attendance(p_event_id uuid,p_registration_id uuid,p_correction_reason text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.club_events; at_time timestamptz;
BEGIN
 e:=campuslink_private.lock_participation_event(p_event_id);
 at_time:=clock_timestamp();
 IF p_correction_reason IS NULL THEN
   PERFORM campuslink_private.event_check_in(e,p_registration_id,at_time);
   RETURN;
 END IF;
 PERFORM campuslink_private.require_lifecycle_actor(e,false,e.version);
 PERFORM campuslink_private.validate_lifecycle_text(p_correction_reason);
 IF NOT campuslink_private.event_execution_allowed(e,at_time) THEN
   RAISE EXCEPTION USING errcode='PT422',message='Corrections require a current operational Event.';
 END IF;
 IF (SELECT a.action FROM campuslink_private.event_execution_audit a WHERE a.event_id=e.id AND a.registration_id=p_registration_id
     AND a.action IN ('check_in','check_in_corrected') ORDER BY a.id DESC LIMIT 1) IS DISTINCT FROM 'check_in' THEN
   RAISE EXCEPTION USING errcode='PT409',message='There is no current check-in to correct.';
 END IF;
 INSERT INTO campuslink_private.event_execution_audit(event_id,actor_id,action,registration_id,reason)
 VALUES(e.id,auth.uid(),'check_in_corrected',p_registration_id,btrim(p_correction_reason));
END;
$$;

CREATE FUNCTION public.register_club_event_walk_in(p_event_id uuid,p_student_id uuid,p_consent boolean,p_check_in boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.club_events; r public.club_event_revisions; offer public.club_event_invitations; reg uuid; at_time timestamptz;
BEGIN
 e:=campuslink_private.lock_participation_event(p_event_id);
 at_time:=clock_timestamp();
 IF NOT campuslink_private.event_execution_permission(e,'walk_in',at_time) THEN
   RAISE EXCEPTION USING errcode='42501',message='Walk-in permission required.';
 END IF;
 IF p_consent IS DISTINCT FROM true OR p_check_in IS NULL THEN
   RAISE EXCEPTION USING errcode='22023',message='Confirm that the student explicitly requested registration.';
 END IF;
 IF NOT campuslink_private.event_registration_open(e,at_time) THEN
   RAISE EXCEPTION USING errcode='PT422',message='Registration is closed.';
 END IF;
 IF NOT campuslink_private.event_recipient_eligible(e.id,p_student_id,at_time) THEN
   RAISE EXCEPTION USING errcode='42501',message='Select an eligible participant.';
 END IF;
 PERFORM campuslink_private.reconcile_event_invitations(e.id,at_time);
 at_time:=clock_timestamp();
 IF NOT campuslink_private.event_registration_open(e,at_time)
   OR NOT campuslink_private.event_recipient_eligible(e.id,p_student_id,at_time)
   OR NOT campuslink_private.event_execution_permission(e,'walk_in',at_time) THEN
   RAISE EXCEPTION USING errcode='PT422',message='Registration or eligibility changed.';
 END IF;
 SELECT * INTO STRICT r FROM public.club_event_revisions WHERE id=e.effective_revision_id;
 SELECT * INTO offer FROM public.club_event_invitations i WHERE i.event_id=e.id AND i.recipient_id=p_student_id
   AND campuslink_private.event_invitation_valid(i,at_time) FOR UPDATE;
 -- Invitation-only Events require the invitee to accept their own offer.
 IF r.registration_mode<>'open' THEN
   RAISE EXCEPTION USING errcode='PT422',message='This Event requires the student to accept an authorized invitation.';
 END IF;
 IF EXISTS(SELECT FROM public.club_event_registrations WHERE event_id=e.id AND student_id=p_student_id AND status='confirmed')
 OR (offer.id IS NULL AND campuslink_private.event_occupied(e.id,at_time)>=r.capacity) THEN
   RAISE EXCEPTION USING errcode='PT409',message='The student is already registered or capacity is full.';
 END IF;
 IF offer.id IS NOT NULL THEN
   -- A pending offer remains recipient-bound. Self-service can convert the slot.
   RAISE EXCEPTION USING errcode='PT409',message='Ask the student to accept their existing invitation.';
 END IF;
 INSERT INTO public.club_event_registrations(event_id,student_id,student_name_snapshot,confirmed_at,registered_revision_id)
 VALUES(e.id,p_student_id,(SELECT nullif(btrim(full_name),'') FROM public.profiles WHERE id=p_student_id),at_time,e.effective_revision_id)
 RETURNING id INTO reg;
 INSERT INTO campuslink_private.event_execution_audit(event_id,actor_id,action,registration_id,reason)
 VALUES(e.id,auth.uid(),'walk_in',reg,'Organizer attested that the student requested registration.');
 IF p_check_in THEN
   PERFORM campuslink_private.event_check_in(e,reg,clock_timestamp());
 END IF;
END;
$$;

CREATE FUNCTION public.search_club_event_execution_people(p_event_id uuid,p_search text,p_exact boolean,p_walk_in boolean)
RETURNS TABLE(person_id uuid,display_name text,checked_in boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.club_events; at_time timestamptz:=statement_timestamp(); q text:=lower(btrim(p_search));
BEGIN
 SELECT * INTO e FROM public.club_events WHERE id=p_event_id;
 IF NOT FOUND OR NOT campuslink_private.event_execution_permission(e,CASE WHEN p_walk_in THEN 'walk_in' ELSE 'attendance' END,at_time) THEN
   RAISE EXCEPTION USING errcode='42501',message='Search permission required.';
 END IF;
 IF q IS NULL OR p_exact IS NULL OR p_walk_in IS NULL OR char_length(q) NOT BETWEEN 1 AND 120
     OR (NOT p_exact AND char_length(q)<3) THEN
   RAISE EXCEPTION USING errcode='22023',message='Enter three name characters or an exact Student ID.';
 END IF;
 IF p_walk_in AND (NOT campuslink_private.event_registration_open(e,at_time) OR NOT EXISTS(
   SELECT FROM public.club_event_revisions WHERE id=e.effective_revision_id AND registration_mode='open')) THEN
   RAISE EXCEPTION USING errcode='PT422',message='Open walk-in registration is unavailable.';
 END IF;
 RETURN QUERY
 WITH matched AS (
   SELECT p.id,p.full_name FROM public.profiles p
   WHERE (p_exact AND lower(btrim(p.student_id))=q) OR (NOT p_exact AND strpos(lower(coalesce(p.full_name,'')),q)>0)
 )
 SELECT CASE WHEN p_walk_in THEN m.id ELSE r.id END,coalesce(nullif(btrim(m.full_name),''),'Name unavailable'),
   coalesce((SELECT a.action='check_in' FROM campuslink_private.event_execution_audit a
     WHERE a.event_id=e.id AND a.registration_id=r.id AND a.action IN ('check_in','check_in_corrected')
     ORDER BY a.id DESC LIMIT 1),false)
 FROM matched m LEFT JOIN public.club_event_registrations r ON r.event_id=e.id AND r.student_id=m.id AND r.status='confirmed'
 WHERE (NOT p_exact OR (SELECT count(*) FROM matched)=1)
   AND (NOT p_walk_in OR p_exact OR NOT EXISTS(SELECT FROM matched duplicate WHERE duplicate.id<>m.id
         AND lower(btrim(duplicate.full_name))=lower(btrim(m.full_name))))
   AND CASE WHEN p_walk_in THEN r.id IS NULL AND campuslink_private.event_recipient_eligible(e.id,m.id,at_time)
     ELSE r.id IS NOT NULL END
 ORDER BY 2,1 LIMIT 20;
END;
$$;

CREATE FUNCTION public.get_club_event_execution(p_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.club_events; x campuslink_private.event_execution; r public.club_event_revisions;
 at_time timestamptz:=statement_timestamp(); leader boolean; attendance boolean; walk_ins boolean; operational boolean;
BEGIN
 SELECT * INTO e FROM public.club_events WHERE id=p_event_id;
 IF NOT FOUND OR NOT campuslink_private.is_verified_student() THEN
   RAISE EXCEPTION USING errcode='42501',message='Organizer access required.';
 END IF;
 leader:=EXISTS(SELECT FROM public.clubs WHERE id=e.club_id AND leader_id=auth.uid());
 attendance:=campuslink_private.event_execution_permission(e,'attendance',at_time);
 walk_ins:=campuslink_private.event_execution_permission(e,'walk_in',at_time);
 IF NOT (leader OR attendance OR walk_ins) THEN PERFORM campuslink_private.require_event_organizer(e,false,at_time); END IF;
 operational:=campuslink_private.event_execution_allowed(e,at_time);
 SELECT * INTO x FROM campuslink_private.event_execution WHERE event_id=e.id;
 SELECT * INTO STRICT r FROM public.club_event_revisions WHERE id=e.effective_revision_id;
 RETURN jsonb_build_object('version',e.version,'started_at',x.started_at,'completed_at',x.completed_at,
   'pending_revision',leader AND x.event_id IS NULL AND EXISTS(SELECT FROM public.club_event_change_requests q
      WHERE q.event_id=e.id AND q.requires_administrator AND q.base_revision_id=e.effective_revision_id
        AND q.expected_event_version=e.version AND NOT EXISTS(SELECT FROM public.club_event_reviews h WHERE h.revision_id=q.revision_id)),
   'start_available_at',campuslink_private.event_start_window(e),
   'registration_open',campuslink_private.event_registration_open(e,at_time),
   'attendance_open',operational AND coalesce(x.attendance_open,false),
   'attendance_tracked',CASE WHEN attendance THEN EXISTS(SELECT FROM campuslink_private.event_execution_audit a
      WHERE a.event_id=e.id AND a.action IN ('started','settings') AND a.settings->>'attendance_open'='true') END,
   'can_start',leader AND campuslink_private.event_can_start(e,at_time),
   'can_control',leader AND operational AND x.event_id IS NOT NULL,
   'can_check_in',attendance AND operational AND coalesce(x.attendance_open,false),
   'can_correct',leader AND operational AND x.event_id IS NOT NULL,
   'can_search_attendance',attendance,
   'can_walk_in',walk_ins AND campuslink_private.event_registration_open(e,at_time) AND r.registration_mode='open' AND campuslink_private.event_occupied(e.id,at_time)<r.capacity,
   'invitation_only',r.registration_mode='invitation_only','fee_myr',r.fee_myr,
   'confirmed',(SELECT count(*) FROM public.club_event_registrations WHERE event_id=e.id AND status='confirmed'),
   'occupied',campuslink_private.event_occupied(e.id,at_time),
   'walk_ins',CASE WHEN leader THEN (SELECT count(*) FROM campuslink_private.event_execution_audit a
     JOIN public.club_event_registrations g ON g.id=a.registration_id WHERE a.event_id=e.id AND a.action='walk_in' AND g.status='confirmed') END,
   'historical_attendees',CASE WHEN attendance THEN (
     SELECT count(DISTINCT historical.student_id) FROM public.club_event_registrations historical
     WHERE historical.event_id=e.id AND (SELECT a.action FROM campuslink_private.event_execution_audit a
       WHERE a.event_id=e.id AND a.registration_id=historical.id AND a.action IN ('check_in','check_in_corrected')
       ORDER BY a.id DESC LIMIT 1)='check_in') END,
   'checked_in',CASE WHEN attendance THEN (SELECT count(*) FROM public.club_event_registrations g
     WHERE g.event_id=e.id AND g.status='confirmed' AND (SELECT a.action FROM campuslink_private.event_execution_audit a
      WHERE a.event_id=e.id AND a.registration_id=g.id AND a.action IN ('check_in','check_in_corrected')
      ORDER BY a.id DESC LIMIT 1)='check_in') END);
END;
$$;

CREATE FUNCTION public.get_club_event_execution_history(p_event_id uuid,p_offset integer DEFAULT 0)
RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT campuslink_private.is_verified_student() OR NOT EXISTS(SELECT FROM public.club_events e JOIN public.clubs c
    ON c.id=e.club_id WHERE e.id=p_event_id AND (c.leader_id=auth.uid() OR campuslink_private.event_execution_permission(e,'attendance',statement_timestamp()))) THEN
   RAISE EXCEPTION USING errcode='42501',message='Execution history requires Leader or attendance authorization.';
 END IF;
 PERFORM campuslink_private.moderation_page(21,p_offset);
 RETURN QUERY SELECT jsonb_build_object('action',a.action,'recorded_at',a.recorded_at,'reason',a.reason,
   'participant',r.student_name_snapshot,'actor',CASE WHEN a.actor_id IS NULL THEN 'System' ELSE coalesce(nullif(btrim(p.full_name),''),'Name unavailable') END,'settings',a.settings)
 FROM campuslink_private.event_execution_audit a LEFT JOIN public.club_event_registrations r ON r.id=a.registration_id
 LEFT JOIN public.profiles p ON p.id=a.actor_id WHERE a.event_id=p_event_id AND (a.action IN ('check_in','check_in_corrected') OR EXISTS(
   SELECT FROM public.club_events e JOIN public.clubs c ON c.id=e.club_id
   WHERE e.id=p_event_id AND c.leader_id=auth.uid()))
 ORDER BY a.id DESC LIMIT 21 OFFSET p_offset;
END;
$$;

REVOKE ALL ON FUNCTION campuslink_private.event_invitation_acceptance_open(public.club_events,timestamptz),
 campuslink_private.event_can_start(public.club_events,timestamptz),
 campuslink_private.event_execution_allowed(public.club_events,timestamptz),
 campuslink_private.event_registration_open(public.club_events,timestamptz),campuslink_private.event_start_window(public.club_events),
 campuslink_private.event_execution_permission(public.club_events,text,timestamptz),
 campuslink_private.event_check_in(public.club_events,uuid,timestamptz),campuslink_private.guard_event_execution_transition()
 FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.control_club_event_execution(uuid,bigint,text,boolean,boolean),
 public.set_club_event_officer_permissions(uuid,uuid,boolean,boolean),public.get_club_event_officer_permissions(uuid,uuid),
 public.record_club_event_attendance(uuid,uuid,text),public.register_club_event_walk_in(uuid,uuid,boolean,boolean),
 public.search_club_event_execution_people(uuid,text,boolean,boolean),public.get_club_event_execution(uuid),
 public.get_club_event_execution_history(uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.control_club_event_execution(uuid,bigint,text,boolean,boolean),
 public.set_club_event_officer_permissions(uuid,uuid,boolean,boolean),public.get_club_event_officer_permissions(uuid,uuid),
 public.record_club_event_attendance(uuid,uuid,text),public.register_club_event_walk_in(uuid,uuid,boolean,boolean),
 public.search_club_event_execution_people(uuid,text,boolean,boolean),public.get_club_event_execution(uuid),
 public.get_club_event_execution_history(uuid,integer) TO authenticated;
CREATE OR REPLACE FUNCTION campuslink_private.cancellation_request_terminal_at(e public.club_events,p_at timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE campuslink_private.event_participation_state(e.id,p_at)
 WHEN 'cancelled' THEN coalesce(e.cancelled_at,campuslink_private.event_cancellation_due(e,p_at))
 WHEN 'completed' THEN coalesce((SELECT completed_at FROM campuslink_private.event_execution WHERE event_id=e.id),
   (SELECT ends_at FROM public.club_event_revisions WHERE id=e.effective_revision_id)) END;
$$;

ALTER FUNCTION public.control_club_event_execution(uuid,bigint,text,boolean,boolean) OWNER TO postgres;
ALTER FUNCTION public.set_club_event_officer_permissions(uuid,uuid,boolean,boolean) OWNER TO postgres;
ALTER FUNCTION public.get_club_event_officer_permissions(uuid,uuid) OWNER TO postgres;
ALTER FUNCTION public.record_club_event_attendance(uuid,uuid,text) OWNER TO postgres;
ALTER FUNCTION public.register_club_event_walk_in(uuid,uuid,boolean,boolean) OWNER TO postgres;
ALTER FUNCTION public.search_club_event_execution_people(uuid,text,boolean,boolean) OWNER TO postgres;
ALTER FUNCTION public.get_club_event_execution(uuid) OWNER TO postgres;
ALTER FUNCTION public.get_club_event_execution_history(uuid,integer) OWNER TO postgres;
CREATE OR REPLACE FUNCTION public.get_my_club_event_invitations(p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not campuslink_private.is_verified_student() then raise exception using errcode='42501',message='Student access denied.'; end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception using errcode='22023',message='Provide valid pagination.';
  end if;
  return query select jsonb_build_object('invitation_id',i.id,'event',campuslink_private.event_participation_details(i.event_id),
    'issuer_name',coalesce(i.issuer_name_snapshot,'Name unavailable'),'issued_at',i.issued_at,'expires_at',campuslink_private.event_invitation_expiry(i),
    'offered_fee_myr',(select fee_myr from public.club_event_revisions where id=i.offered_revision_id),
    'status',case when i.status<>'pending' then i.status when campuslink_private.event_invitation_expiry(i)<=statement_timestamp() then 'expired'
      when campuslink_private.event_invitation_valid(i,statement_timestamp()) then 'pending' else 'invalidated' end,
    'can_respond',campuslink_private.event_invitation_valid(i,statement_timestamp()),
    'can_accept',campuslink_private.event_invitation_valid(i,statement_timestamp()) AND
      (SELECT campuslink_private.event_invitation_acceptance_open(e,statement_timestamp()) FROM public.club_events e WHERE e.id=i.event_id))
  from public.club_event_invitations i where i.recipient_id=auth.uid() order by i.issued_at desc,i.id desc limit p_limit offset p_offset;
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
  IF EXISTS(SELECT FROM campuslink_private.event_execution WHERE event_id=e.id) THEN
    RAISE EXCEPTION USING errcode='PT422',message='Arrangements cannot change after actual commencement.';
  END IF;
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
  return jsonb_build_object('event_id',e.id,'status',campuslink_private.event_participation_state(e.id,clock_timestamp()));
end;
$$;

-- Both the freeze ticket and its trigger validate the same effective deadline.
CREATE FUNCTION campuslink_private.event_freeze_cutoff(e public.club_events)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT CASE WHEN EXISTS(SELECT FROM campuslink_private.event_execution x WHERE x.event_id=e.id)
   THEN r.ends_at ELSE r.starts_at END
 FROM public.club_event_revisions r WHERE r.id=e.effective_revision_id
$$;
REVOKE ALL ON FUNCTION campuslink_private.event_freeze_cutoff(public.club_events) FROM PUBLIC,anon,authenticated,service_role;


CREATE OR REPLACE FUNCTION campuslink_private.guard_club_event_freeze_deadline()
returns trigger language plpgsql security invoker set search_path='' as $$
declare a public.club_event_lifecycle_authorizations%rowtype; start_time timestamptz; freeze_cutoff timestamptz;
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
  IF old.frozen_at IS NOT NULL AND new.frozen_at IS NOT NULL
    AND new.freeze_cancellation_at IS DISTINCT FROM old.freeze_cancellation_at
    AND EXISTS(SELECT FROM campuslink_private.event_execution WHERE event_id=old.id) THEN
    RAISE EXCEPTION USING errcode='PT422',message='The operational freeze deadline is fixed.';
  END IF;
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
    freeze_cutoff:=campuslink_private.event_freeze_cutoff(old);
    if not coalesce((
      (a.operation='freeze' and old.frozen_at is null and new.frozen_at=a.authorized_at
        and new.freeze_cancellation_at=freeze_cutoff and a.to_deadline=freeze_cutoff and new.effective_revision_id=old.effective_revision_id)
      or (a.operation='unfreeze' and old.frozen_at is not null and new.frozen_at is null and new.freeze_cancellation_at is null
        and a.to_deadline is null and new.effective_revision_id=old.effective_revision_id)
      or (a.operation='reschedule' and old.frozen_at is not null and new.frozen_at=old.frozen_at
        and new.freeze_cancellation_at=start_time and a.to_deadline=start_time)
    ),false) then raise exception using errcode='42501',message='Lifecycle authorization does not match the requested transition.'; end if;
  end if;
  return new;
end;
$$;

CREATE OR REPLACE FUNCTION public.freeze_club_event(p_event_id uuid,p_expected_version bigint,p_reason text,
  p_student_notice text default 'Event temporarily frozen by CampusLink.')
returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.club_events%rowtype; ticket uuid; cutoff timestamptz; frozen_time timestamptz;
begin
  e:=campuslink_private.lock_participation_event(p_event_id);
  perform campuslink_private.require_lifecycle_actor(e,true,p_expected_version);
  perform campuslink_private.validate_lifecycle_text(p_reason); perform campuslink_private.validate_lifecycle_text(p_student_notice);
  if e.frozen_at is not null then raise exception using errcode='PT409',message='Event is already frozen.'; end if;
  cutoff:=campuslink_private.event_freeze_cutoff(e);
  ticket:=campuslink_private.lifecycle_ticket(e,'freeze',e.effective_revision_id,cutoff,p_reason);
  select authorized_at into frozen_time from public.club_event_lifecycle_authorizations where id=ticket;
  update public.club_events set frozen_at=frozen_time,freeze_cancellation_at=cutoff,lifecycle_authorization_id=ticket,version=version+1 where id=e.id;
  perform campuslink_private.lifecycle_audit(e,'frozen',p_reason,to_jsonb(e),jsonb_build_object('authorization_id',ticket),false);
  perform campuslink_private.lifecycle_notice(e.id,'frozen',p_student_notice,frozen_time);
  perform campuslink_private.maintain_event_locked(e.id,clock_timestamp());
  return jsonb_build_object('event_id',e.id,'status',campuslink_private.event_participation_state(e.id,clock_timestamp()));
end;
$$;

CREATE OR REPLACE FUNCTION public.reclaim_club_event_venue(p_event_id uuid,p_expected_version bigint,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.club_events; booking public.club_event_reservations; at_time timestamptz;
BEGIN
  e:=campuslink_private.lock_participation_event(p_event_id);
  PERFORM campuslink_private.require_lifecycle_actor(e,true,p_expected_version);
  IF EXISTS(SELECT FROM campuslink_private.event_execution WHERE event_id=e.id) THEN
    RAISE EXCEPTION USING errcode='PT422',message='Venue reclamation is unavailable after actual commencement.';
  END IF;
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
    'operational_freeze',EXISTS(SELECT FROM campuslink_private.event_execution WHERE event_id=e.id),
    'actual_start',(SELECT x.started_at FROM campuslink_private.event_execution x WHERE x.event_id=e.id),
    'booking_active',EXISTS(SELECT FROM public.club_event_reservations b WHERE b.event_id=e.id AND b.state='active'),
    'can_reclaim_venue',privileged AND NOT EXISTS(SELECT FROM campuslink_private.event_execution WHERE event_id=e.id) AND campuslink_private.event_participation_state(e.id,statement_timestamp())='frozen'
      AND EXISTS(SELECT FROM public.club_event_reservations b WHERE b.event_id=e.id AND b.revision_id=e.effective_revision_id AND b.state='active'),
    'freeze_reason',(SELECT a.reason FROM public.club_event_lifecycle_authorizations a
      WHERE a.event_id=e.id AND a.operation='freeze' AND a.authorized_at=e.frozen_at),
    'reclamation',campuslink_private.event_reclamation_summary(e.id),
    'arrangements',case when privileged or c.status='active' then
      (select to_jsonb(r)-'submitted_by'-'leader_id_snapshot'-'leadership_revision' from public.club_event_revisions r where id=e.effective_revision_id) end);
end;
$$;

NOTIFY pgrst,'reload schema';
COMMIT;
