-- Standalone Events, Phase 1 ONLY. Apply manually as the project owner.
-- No public RPCs or browser access; no existing table/function/policy changes.
-- Workflow authorization, capacity transactions and notifications come later.
begin;
set local lock_timeout = '5s';

create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;
-- Respect the installed extension schema rather than assuming its location.
select pg_catalog.set_config('search_path', 'pg_catalog,public,' ||
  pg_catalog.quote_ident(n.nspname), true)
from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid = e.extnamespace
where e.extname = 'btree_gist';

create table public.club_event_plans (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id),
  proposer_id uuid not null, -- Retained identifiers deliberately have no Auth FK.
  proposer_name_snapshot text,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text not null check (char_length(btrim(description)) between 1 and 10000),
  audience text not null check (audience in ('public','club','officers')),
  campus_kind text not null check (campus_kind in ('on_campus','off_campus')),
  registration_mode text not null check (registration_mode in ('open','invitation_only')),
  fee_myr numeric(10,2) not null default 0 check (fee_myr >= 0 and fee_myr <> 'NaN'::numeric),
  status text not null default 'pending_concept'
    check (status in ('pending_concept','arrangements','published','cancelled','rejected')),
  concept_decision text check (concept_decision in ('accepted','rejected')),
  concept_decided_by uuid,
  concept_leader_name_snapshot text,
  concept_decided_at timestamptz,
  concept_rejection_reason text,
  version bigint not null default 1 check (version > 0),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  closed_at timestamptz,
  check (fee_myr = 0 or registration_mode = 'invitation_only'),
  check (updated_at >= created_at),
  check ((status in ('published','cancelled','rejected')) = (closed_at is not null)),
  check (closed_at is null or closed_at >= created_at),
  constraint club_event_concept_decision_complete check (
    (concept_decision is null and concept_decided_by is null and concept_decided_at is null
      and concept_leader_name_snapshot is null and concept_rejection_reason is null)
    or (concept_decision is not null and concept_decided_by is not null
      and concept_decided_at is not null and isfinite(concept_decided_at)
      and concept_decided_at >= created_at and concept_decided_at <= updated_at
      and ((concept_decision = 'accepted' and concept_rejection_reason is null)
        or (concept_decision = 'rejected' and concept_rejection_reason is not null
          and char_length(btrim(concept_rejection_reason)) between 1 and 2000)))),
  check ((status = 'rejected') = coalesce(concept_decision = 'rejected', false)),
  check (concept_decision is distinct from 'accepted' or status in ('arrangements','published','cancelled')),
  check (closed_at is null or concept_decided_at is null or closed_at >= concept_decided_at),
  unique(id, club_id)
);

create table public.club_event_venues (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 160),
  capacity integer check (capacity > 0), -- NULL means unknown, not unlimited.
  availability_source text not null check (availability_source in ('manual','external_inventory')),
  availability_reference text check (char_length(availability_reference) <= 1000),
  enabled boolean not null default true,
  created_at timestamptz not null default clock_timestamp()
);

-- Immutable complete arrangement snapshots; a proposed revision is NOT effective.
create table public.club_event_revisions (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.club_event_plans(id),
  revision_number integer not null check (revision_number > 0),
  base_revision_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text not null check (char_length(btrim(description)) between 1 and 10000),
  audience text not null check (audience in ('public','club','officers')),
  campus_kind text not null check (campus_kind in ('on_campus','off_campus')),
  venue_id uuid references public.club_event_venues(id),
  external_location text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  expected_attendance integer not null check (expected_attendance > 0),
  capacity integer not null check (capacity > 0),
  registration_mode text not null check (registration_mode in ('open','invitation_only')),
  fee_myr numeric(10,2) not null default 0 check (fee_myr >= 0 and fee_myr <> 'NaN'::numeric),
  submitted_by uuid not null,
  leader_id_snapshot uuid not null,
  leadership_revision uuid not null,
  submitted_at timestamptz not null default clock_timestamp(),
  unique(plan_id, revision_number),
  unique(id, plan_id),
  unique(id, venue_id, starts_at, ends_at),
  foreign key(base_revision_id, plan_id) references public.club_event_revisions(id, plan_id),
  check (base_revision_id is distinct from id),
  check (submitted_by = leader_id_snapshot),
  check (isfinite(starts_at) and isfinite(ends_at) and ends_at > starts_at),
  check (expected_attendance <= capacity),
  check (fee_myr = 0 or registration_mode = 'invitation_only'),
  check ((campus_kind = 'on_campus' and venue_id is not null and external_location is null)
    or (campus_kind = 'off_campus' and venue_id is null
      and char_length(btrim(external_location)) between 1 and 1000 and external_location is not null))
);

-- One decision per immutable submission. A resubmission uses a fresh revision.
create table public.club_event_reviews (
  id uuid primary key default gen_random_uuid(),
  revision_id uuid not null unique references public.club_event_revisions(id),
  decision text not null check (decision in ('approved','rejected','changes_requested')),
  reviewer_id uuid not null,
  reviewer_name_snapshot text,
  reason text,
  alternative_venue_id uuid references public.club_event_venues(id),
  alternative_starts_at timestamptz,
  alternative_ends_at timestamptz,
  availability_checked_at timestamptz,
  availability_reference text,
  reviewed_at timestamptz not null default clock_timestamp(),
  check (reason is null or char_length(btrim(reason)) between 1 and 2000),
  check (decision = 'approved' or reason is not null),
  check (decision <> 'approved' or availability_checked_at is not null),
  check (availability_reference is null or char_length(availability_reference) <= 1000),
  check ((alternative_starts_at is null and alternative_ends_at is null)
    or (alternative_starts_at is not null and alternative_ends_at is not null
      and isfinite(alternative_starts_at) and isfinite(alternative_ends_at)
      and alternative_ends_at > alternative_starts_at)),
  check (decision = 'changes_requested' or (alternative_venue_id is null
    and alternative_starts_at is null and alternative_ends_at is null))
);

create table public.club_events (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null unique,
  club_id uuid not null,
  effective_revision_id uuid not null,
  published_by uuid not null,
  published_at timestamptz not null default clock_timestamp(),
  version bigint not null default 1 check (version > 0),
  status text not null default 'published' check (status in ('published','cancelled','completed')),
  frozen_at timestamptz,
  freeze_cancellation_at timestamptz,
  cancelled_at timestamptz,
  cancellation_actor_id uuid,
  cancelled_by_system boolean not null default false,
  cancellation_reason text,
  foreign key(plan_id, club_id) references public.club_event_plans(id, club_id),
  foreign key(effective_revision_id, plan_id) references public.club_event_revisions(id, plan_id),
  unique(id, plan_id),
  check ((frozen_at is null) = (freeze_cancellation_at is null)),
  check (frozen_at is null or (isfinite(frozen_at) and isfinite(freeze_cancellation_at))),
  check ((status = 'cancelled' and cancelled_at is not null and cancellation_reason is not null
      and char_length(btrim(cancellation_reason)) between 1 and 2000
      and ((cancellation_actor_id is not null and not cancelled_by_system)
        or (cancellation_actor_id is null and cancelled_by_system)))
    or (status <> 'cancelled' and cancelled_at is null and cancellation_reason is null
      and cancellation_actor_id is null and not cancelled_by_system)),
  check (cancelled_at is null or cancelled_at >= published_at)
);

-- Historical bookings survive arrangement replacement. Alternatives never book.
create table public.club_event_reservations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null,
  plan_id uuid not null,
  revision_id uuid not null,
  venue_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  state text not null check (state in ('active','superseded','released')),
  created_at timestamptz not null default clock_timestamp(),
  closed_at timestamptz,
  foreign key(event_id, plan_id) references public.club_events(id, plan_id),
  foreign key(revision_id, plan_id) references public.club_event_revisions(id, plan_id),
  foreign key(revision_id, venue_id, starts_at, ends_at)
    references public.club_event_revisions(id, venue_id, starts_at, ends_at),
  unique(event_id, revision_id),
  check (isfinite(starts_at) and isfinite(ends_at) and ends_at > starts_at),
  check ((state = 'active') = (closed_at is null)),
  check (closed_at is null or closed_at >= created_at),
  exclude using gist (venue_id with =, tstzrange(starts_at, ends_at, '[)') with &&)
    where (state = 'active')
);
create unique index club_event_one_active_booking on public.club_event_reservations(event_id)
  where state = 'active';

create table public.club_event_invitations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null,
  plan_id uuid not null,
  recipient_id uuid not null,
  issuer_id uuid not null,
  issuer_name_snapshot text,
  recipient_name_snapshot text,
  offered_revision_id uuid not null,
  issued_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending','accepted','declined','cancelled','expired','invalidated')),
  decided_at timestamptz,
  closed_by uuid,
  closed_by_system boolean not null default false,
  internal_reason text,
  foreign key(event_id, plan_id) references public.club_events(id, plan_id),
  foreign key(offered_revision_id, plan_id) references public.club_event_revisions(id, plan_id),
  unique(id, event_id, recipient_id),
  check (isfinite(issued_at) and expires_at = issued_at + interval '12 hours'),
  check ((status = 'pending') = (decided_at is null)),
  check (decided_at is null or decided_at >= issued_at),
  check (status not in ('accepted','declined') or decided_at < expires_at),
  check (status <> 'expired' or decided_at >= expires_at),
  check ((status in ('cancelled','invalidated') and internal_reason is not null
      and char_length(btrim(internal_reason)) between 1 and 2000
      and ((closed_by is not null and not closed_by_system) or (closed_by is null and closed_by_system)))
    or (status not in ('cancelled','invalidated') and internal_reason is null
      and closed_by is null and not closed_by_system))
);
create unique index club_event_one_pending_invitation
  on public.club_event_invitations(event_id, recipient_id) where status = 'pending';

create table public.club_event_registrations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.club_events(id),
  student_id uuid not null,
  student_name_snapshot text,
  source_invitation_id uuid unique,
  confirmed_at timestamptz not null default clock_timestamp(),
  -- 'cancelled' means STUDENT withdrawal only. Whole-event cancellation is
  -- recorded on club_events + cancellation_cohort, never by rewriting this row.
  status text not null default 'confirmed' check (status in ('confirmed','cancelled','removed')),
  ended_at timestamptz,
  ended_by uuid,
  removal_reason text,
  unique(id, event_id, student_id),
  foreign key(source_invitation_id, event_id, student_id)
    references public.club_event_invitations(id, event_id, recipient_id),
  check ((status = 'confirmed' and ended_at is null and ended_by is null and removal_reason is null)
    or (status = 'cancelled' and ended_at is not null and ended_by = student_id
      and ended_by is not null and removal_reason is null)
    or (status = 'removed' and ended_at is not null and ended_by is not null
      and removal_reason is not null and char_length(btrim(removal_reason)) between 1 and 2000)),
  check (ended_at is null or ended_at >= confirmed_at)
);
create unique index club_event_one_confirmed_registration
  on public.club_event_registrations(event_id, student_id) where status = 'confirmed';

create table public.club_event_audit (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.club_event_plans(id),
  event_id uuid,
  actor_id uuid,
  actor_name_snapshot text,
  actor_is_system boolean not null default false,
  action text not null check (action in ('concept_created','concept_edited','concept_accepted','concept_rejected',
    'concept_cancelled','submitted','reviewed','published','revision_activated','invitation_issued',
    'invitation_closed','registered','registration_cancelled','participant_removed',
    'frozen','resumed','cancelled','completed')),
  reason text,
  before_data jsonb,
  after_data jsonb,
  recorded_at timestamptz not null default clock_timestamp(),
  foreign key(event_id, plan_id) references public.club_events(id, plan_id),
  check ((actor_id is null and actor_is_system) or (actor_id is not null and not actor_is_system)),
  check (action not in ('concept_rejected','participant_removed','frozen','cancelled')
    or (reason is not null and char_length(btrim(reason)) between 1 and 2000))
);

-- Sanitized notices only: never copy private audit reasons into these fields.
create table public.club_event_status_history (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.club_events(id),
  status text not null check (status in ('active','frozen','resumed','cancelled','completed','arrangements_changed')),
  effective_at timestamptz not null,
  recorded_at timestamptz not null default clock_timestamp(),
  student_notice text not null check (char_length(btrim(student_notice)) between 1 and 2000),
  unique(id, event_id)
);

-- As-of cancellation membership, distinct from current invitation/registration state.
create table public.club_event_cancellation_cohort (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.club_events(id),
  student_id uuid not null,
  category text not null check (category in ('confirmed_participant','pending_invitee')),
  registration_id uuid,
  invitation_id uuid,
  effective_at timestamptz not null,
  captured_at timestamptz not null default clock_timestamp(),
  foreign key(registration_id, event_id, student_id)
    references public.club_event_registrations(id, event_id, student_id),
  foreign key(invitation_id, event_id, student_id)
    references public.club_event_invitations(id, event_id, recipient_id),
  check ((category = 'confirmed_participant' and registration_id is not null and invitation_id is null)
    or (category = 'pending_invitee' and registration_id is null and invitation_id is not null)),
  unique(event_id, student_id, category)
);

-- Transactional delivery queue, not a notification sender or a payment record.
create table public.club_event_notification_outbox (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.club_events(id),
  recipient_id uuid not null,
  status_history_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  delivered_at timestamptz,
  foreign key(status_history_id, event_id) references public.club_event_status_history(id, event_id),
  unique(status_history_id, recipient_id)
);

create index club_event_plans_club on public.club_event_plans(club_id, status, created_at, id);
create index club_event_revisions_plan on public.club_event_revisions(plan_id, submitted_at, id);
create index club_events_club on public.club_events(club_id, status, published_at, id);
create index club_event_invitations_inbox on public.club_event_invitations(recipient_id, issued_at desc, id);
create index club_event_invitations_capacity on public.club_event_invitations(event_id, status, expires_at);
create index club_event_registrations_inbox on public.club_event_registrations(student_id, confirmed_at desc, id);
create index club_event_registrations_directory on public.club_event_registrations(event_id, status, confirmed_at, id);
create index club_event_audit_plan on public.club_event_audit(plan_id, recorded_at, id);
create index club_event_status_event on public.club_event_status_history(event_id, effective_at, id);
create index club_event_outbox_due on public.club_event_notification_outbox(created_at, id)
  where delivered_at is null;

-- Structural guards only. No approval, invitation or participation workflow.
create function campuslink_private.club_event_immutable_record()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  raise exception using errcode = '23514', message = 'Event historical records are immutable.';
end;
$$;
create trigger club_event_revision_immutable before update or delete on public.club_event_revisions
  for each row execute function campuslink_private.club_event_immutable_record();
create trigger club_event_review_immutable before update or delete on public.club_event_reviews
  for each row execute function campuslink_private.club_event_immutable_record();
create trigger club_event_audit_immutable before update or delete on public.club_event_audit
  for each row execute function campuslink_private.club_event_immutable_record();
create trigger club_event_status_immutable before update or delete on public.club_event_status_history
  for each row execute function campuslink_private.club_event_immutable_record();
create trigger club_event_cohort_immutable before update or delete on public.club_event_cancellation_cohort
  for each row execute function campuslink_private.club_event_immutable_record();
create trigger club_event_plan_identity_fixed before update of id, club_id, proposer_id, proposer_name_snapshot, created_at
  on public.club_event_plans for each row execute function campuslink_private.club_event_immutable_record();

-- A concept decision is final historical metadata. Resubmission is a new plan.
-- The later decision RPC must verify the deciding CURRENT leader under lock.
create function campuslink_private.guard_club_event_concept_decision()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if old.concept_decision is not null and row(new.concept_decision, new.concept_decided_by,
      new.concept_leader_name_snapshot, new.concept_decided_at, new.concept_rejection_reason)
    is distinct from row(old.concept_decision, old.concept_decided_by,
      old.concept_leader_name_snapshot, old.concept_decided_at, old.concept_rejection_reason) then
    raise exception using errcode = '23514', message = 'A recorded concept decision cannot be changed.';
  end if;
  return new;
end;
$$;
create trigger club_event_concept_decision_fixed before update on public.club_event_plans
  for each row execute function campuslink_private.guard_club_event_concept_decision();
-- Reservation ownership/arrangements cannot be moved to evade deferred checks.
create trigger club_event_booking_identity_fixed before update of event_id, plan_id, revision_id, venue_id, starts_at, ends_at
  on public.club_event_reservations for each row execute function campuslink_private.club_event_immutable_record();
-- Close/supersede bookings instead of deleting evidence of approved arrangements.
create trigger club_event_booking_history_retained before delete on public.club_event_reservations
  for each row execute function campuslink_private.club_event_immutable_record();
create trigger club_event_closed_booking_immutable before update on public.club_event_reservations
  for each row when (old.state <> 'active') execute function campuslink_private.club_event_immutable_record();
create trigger club_event_identity_fixed before update of id, plan_id, club_id, published_by, published_at
  on public.club_events for each row execute function campuslink_private.club_event_immutable_record();

-- Deferred so booking replacement + effective revision can commit atomically.
create function campuslink_private.check_club_event_arrangements()
returns trigger language plpgsql security invoker set search_path = '' as $$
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
  -- Published Events need a blocking booking. Completed/cancelled Events retain
  -- a CLOSED effective booking, which does not participate in the exclusion.
  if (revision.campus_kind = 'on_campus' and not exists (
      select 1 from public.club_event_reservations where event_id = event.id
        and revision_id = revision.id
        and state = case when event.status = 'published' then 'active' else 'released' end))
    or exists (select 1 from public.club_event_reservations where event_id = event.id and state = 'active'
      and (revision_id <> revision.id or revision.campus_kind <> 'on_campus' or event.status <> 'published')) then
    raise exception using errcode = '23514', message = 'Effective event arrangements and venue booking must match.';
  end if;
  return null;
end;
$$;
create constraint trigger club_event_arrangements_consistent after insert or update on public.club_events
  deferrable initially deferred for each row execute function campuslink_private.check_club_event_arrangements();
create constraint trigger club_event_booking_consistent after insert or update or delete on public.club_event_reservations
  deferrable initially deferred for each row execute function campuslink_private.check_club_event_arrangements();

-- Structural consistency only: later cancellation RPCs create the complete
-- as-of cohort atomically. This guard does not generate or classify recipients.
create function campuslink_private.check_club_event_cancellation_history()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare target uuid;
begin
  if tg_table_name = 'club_events' then target := new.id;
  else target := new.event_id;
  end if;
  if exists (
    select 1 from public.club_event_cancellation_cohort h
    join public.club_events e on e.id = h.event_id
    where h.event_id = target and (e.status <> 'cancelled' or h.effective_at is distinct from e.cancelled_at)
  ) then
    raise exception using errcode = '23514', message = 'Cancellation cohorts must match the event cancellation.';
  end if;
  return null;
end;
$$;
create constraint trigger club_event_cancellation_history_consistent after insert or update on public.club_events
  deferrable initially deferred for each row execute function campuslink_private.check_club_event_cancellation_history();
create constraint trigger club_event_cohort_matches_cancellation after insert on public.club_event_cancellation_cohort
  deferrable initially deferred for each row execute function campuslink_private.check_club_event_cancellation_history();

-- Phase 1 deliberately has NO administrator bypass. A later reviewed migration
-- must replace this guard with a scoped authorization-record check before any
-- rescheduling OR unfreeze RPC is granted EXECUTE. Never use a client-set GUC
-- bypass. Phase 1 cannot clear and re-freeze an episode to postpone cancellation.
create function campuslink_private.guard_club_event_freeze_deadline()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if old.frozen_at is not null
    and (new.frozen_at is distinct from old.frozen_at
      or new.freeze_cancellation_at is distinct from old.freeze_cancellation_at) then
    raise exception using errcode = '23514', message = 'Freeze metadata cannot be changed or cleared without the future authorized workflow.';
  end if;
  if old.frozen_at is not null and new.status = 'completed' then
    raise exception using errcode = '23514', message = 'A frozen event cannot be marked completed.';
  end if;
  if old.status in ('cancelled','completed')
    and (new.status is distinct from old.status or new.effective_revision_id is distinct from old.effective_revision_id) then
    raise exception using errcode = '23514', message = 'Terminal event status and effective arrangements are historical.';
  end if;
  return new;
end;
$$;
create trigger club_event_freeze_deadline_fixed before update on public.club_events
  for each row execute function campuslink_private.guard_club_event_freeze_deadline();

-- Internal building block deliberately independent of club status/leader presence.
-- Future RPCs must separately enforce action-specific status and freeze rules.
create function campuslink_private.club_event_role_eligible(p_club_id uuid, p_actor uuid, p_at timestamptz)
returns boolean language sql stable security definer set search_path = '' as $$
  select campuslink_private.is_verified_student(p_actor) and exists (
    select 1 from public.clubs c where c.id = p_club_id and (c.leader_id = p_actor or exists (
      select 1 from public.club_officer_appointments o where o.club_id = c.id
        and o.student_id = p_actor and o.status = 'accepted'
        and campuslink_private.officer_membership_current(c.id, p_actor, o.membership_term_id, p_at)
    ))
  );
$$;

-- No grants or RLS policies are intentionally installed in Phase 1.
-- Even administrators use NO new browser API until scoped RPCs are reviewed.
do $$
declare item text;
begin
  foreach item in array array['club_event_plans','club_event_venues','club_event_revisions',
    'club_event_reviews','club_events','club_event_reservations','club_event_invitations',
    'club_event_registrations','club_event_audit','club_event_status_history',
    'club_event_cancellation_cohort','club_event_notification_outbox'] loop
    execute format('alter table public.%I enable row level security', item);
    execute format('revoke all on table public.%I from public, anon, authenticated, service_role', item);
  end loop;
end;
$$;
revoke all on function campuslink_private.club_event_immutable_record(),
  campuslink_private.guard_club_event_concept_decision(),
  campuslink_private.check_club_event_arrangements(),
  campuslink_private.check_club_event_cancellation_history(),
  campuslink_private.guard_club_event_freeze_deadline(),
  campuslink_private.club_event_role_eligible(uuid, uuid, timestamptz)
  from public, anon, authenticated, service_role;
commit;
