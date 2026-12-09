-- Phase 4: Event participation only. Manual owner execution after Phases 1-3.
begin;
set local lock_timeout = '5s';

alter table public.club_event_invitations
  add column recipient_audience text check (recipient_audience in ('public','club','officers')),
  add column recipient_term_id uuid references public.club_membership_terms(id),
  add column recipient_appointment_id uuid references public.club_officer_appointments(id),
  add column recipient_leadership_revision uuid;
alter table public.club_event_registrations
  add column registered_revision_id uuid references public.club_event_revisions(id);
create index club_event_pending_recipient on public.club_event_invitations(recipient_id,event_id)
  where status='pending';

-- Effective state is authoritative even when a later moderation reconciler has
-- not materialized automatic freeze cancellation on the parent Event row.
create function campuslink_private.event_participation_state(p_event_id uuid,p_at timestamptz)
returns text language sql stable security invoker set search_path = '' as $$
  select case when e.status='cancelled' or (e.frozen_at is not null and e.freeze_cancellation_at<=p_at) then 'cancelled'
    when e.status='completed' then 'completed' when e.frozen_at is not null then 'frozen'
    when r.ends_at<=p_at then 'completed' when r.starts_at<=p_at then 'started' else 'active' end
  from public.club_events e join public.club_event_revisions r on r.id=e.effective_revision_id where e.id=p_event_id;
$$;

-- Audience eligibility ignores club status: suspension must permit accepting
-- existing invitations. The operation checks active/suspended/archived separately.
create function campuslink_private.event_recipient_eligible(p_event_id uuid,p_student uuid,p_at timestamptz)
returns boolean language sql stable security invoker set search_path = '' as $$
  select campuslink_private.is_verified_student(p_student) and exists(
    select 1 from public.club_events e join public.club_event_revisions r on r.id=e.effective_revision_id
    join public.clubs c on c.id=e.club_id where e.id=p_event_id and (
      r.audience='public' or (not exists(select 1 from public.club_rejoin_restrictions x
        where x.club_id=c.id and x.student_id=p_student) and (
        (r.audience='officers' and campuslink_private.club_event_role_eligible(c.id,p_student,p_at))
        or (r.audience='club' and (c.leader_id=p_student or exists(
          select 1 from public.club_membership_terms t where t.club_id=c.id and t.student_id=p_student
            and t.started_at<=p_at and (t.ended_at is null or t.ended_at>p_at)
            and (t.expires_at is null or t.expires_at>p_at)))))))
  );
$$;

create function campuslink_private.event_invitation_valid(i public.club_event_invitations,p_at timestamptz)
returns boolean language sql stable security invoker set search_path = '' as $$
  select coalesce(i.status='pending' and i.expires_at>p_at and i.recipient_audience is not null
    and campuslink_private.event_recipient_eligible(i.event_id,i.recipient_id,p_at) and exists(
      select 1 from public.club_events e join public.clubs c on c.id=e.club_id
      join public.club_event_revisions r on r.id=e.effective_revision_id
      where e.id=i.event_id and c.status<>'archived' and r.starts_at>p_at
        and campuslink_private.event_participation_state(e.id,p_at) in ('active','frozen')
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

create function campuslink_private.lock_participation_event(p_event_id uuid)
returns public.club_events language plpgsql security invoker set search_path = '' as $$
declare e public.club_events%rowtype;
begin
  if not campuslink_private.is_verified_student() then
    raise exception using errcode='42501',message='Event access denied.';
  end if;
  select * into e from public.club_events where id=p_event_id;
  if not found then raise exception using errcode='42501',message='Event access denied.'; end if;
  perform campuslink_private.lock_club_for_membership(e.club_id,false,false);
  select * into strict e from public.club_events where id=p_event_id for update;
  if not campuslink_private.is_verified_student() then
    raise exception using errcode='42501',message='Event access denied.';
  end if;
  return e;
end;
$$;

create function campuslink_private.require_event_organizer(e public.club_events,p_mutation boolean,p_at timestamptz)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not campuslink_private.club_event_role_eligible(e.club_id,auth.uid(),p_at)
    or not exists(select 1 from public.clubs where id=e.club_id and status='active') then
    raise exception using errcode='42501',message='Current event organizer authorization required.';
  end if;
  if p_mutation and campuslink_private.event_participation_state(e.id,p_at)<>'active' then
    raise exception using errcode='PT422',message='Organizer changes require an unfrozen event before its start.';
  end if;
end;
$$;

-- All newly persisted participation transitions are audited, including internal
-- expiry/eligibility reconciliation. History/identity cannot be rewritten.
create function campuslink_private.guard_event_participation_history()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op='INSERT' then
    if new.registered_revision_id is not null and not exists(
      select 1 from public.club_events e join public.club_event_revisions r on r.plan_id=e.plan_id
      where e.id=new.event_id and r.id=new.registered_revision_id) then
      raise exception using errcode='23503',message='Registration revision must belong to its event.';
    end if;
    return new;
  end if;
  if tg_op='DELETE' then raise exception using errcode='23514',message='Participation history cannot be deleted.'; end if;
  if tg_table_name='club_event_invitations' then
    if old.status<>'pending' or new.status='pending' or
      (to_jsonb(new)-array['status','decided_at','closed_by','closed_by_system','internal_reason'])
      is distinct from (to_jsonb(old)-array['status','decided_at','closed_by','closed_by_system','internal_reason']) then
      raise exception using errcode='23514',message='Invitation history and identity are immutable.';
    end if;
  elsif old.status<>'confirmed' or new.status='confirmed' or
    (to_jsonb(new)-array['status','ended_at','ended_by','removal_reason'])
    is distinct from (to_jsonb(old)-array['status','ended_at','ended_by','removal_reason']) then
    raise exception using errcode='23514',message='Registration history and identity are immutable.';
  end if;
  return new;
end;
$$;

create function campuslink_private.audit_event_participation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare actor uuid; action_name text; why text; e public.club_events%rowtype;
begin
  select * into strict e from public.club_events where id=new.event_id;
  if tg_table_name='club_event_invitations' then
    if tg_op='INSERT' then actor:=new.issuer_id; action_name:='invitation_issued';
    else
      action_name:='invitation_closed'; why:=new.internal_reason;
      actor:=case when new.status in ('accepted','declined') then new.recipient_id
        when new.status='cancelled' then new.closed_by end;
    end if;
  else
    if tg_op='INSERT' then actor:=new.student_id; action_name:='registered';
    else actor:=new.ended_by; why:=new.removal_reason;
      action_name:=case when new.status='removed' then 'participant_removed' else 'registration_cancelled' end;
    end if;
  end if;
  insert into public.club_event_audit(plan_id,event_id,actor_id,actor_name_snapshot,actor_is_system,
    action,reason,before_data,after_data)
  values(e.plan_id,e.id,actor,(select nullif(btrim(full_name),'') from public.profiles where id=actor),actor is null,
    action_name,why,case when tg_op='UPDATE' then to_jsonb(old) end,to_jsonb(new));
  return null;
end;
$$;
create trigger event_invitation_history_guard before update or delete on public.club_event_invitations
  for each row execute function campuslink_private.guard_event_participation_history();
create trigger event_registration_history_guard before insert or update or delete on public.club_event_registrations
  for each row execute function campuslink_private.guard_event_participation_history();
create trigger event_invitation_audit after insert or update on public.club_event_invitations
  for each row execute function campuslink_private.audit_event_participation();
create trigger event_registration_audit after insert or update on public.club_event_registrations
  for each row execute function campuslink_private.audit_event_participation();

-- Caller holds club -> Event. Child locks are deterministic; never lock a child
-- before its Event. Time-derived invalidity frees capacity even on read-only paths.
create function campuslink_private.reconcile_event_invitations(p_event_id uuid,p_at timestamptz,p_recipient_id uuid default null)
returns void language plpgsql security invoker set search_path = '' as $$
declare i public.club_event_invitations%rowtype;
begin
  for i in select * from public.club_event_invitations where event_id=p_event_id and status='pending'
    and (p_recipient_id is null or recipient_id=p_recipient_id) order by id for update loop
    if i.expires_at<=p_at then
      update public.club_event_invitations set status='expired',decided_at=greatest(p_at,issued_at) where id=i.id;
    elsif not campuslink_private.event_invitation_valid(i,p_at) then
      update public.club_event_invitations set status='invalidated',decided_at=greatest(p_at,issued_at),
        closed_by_system=true,internal_reason='Event or recipient eligibility no longer permits admission.' where id=i.id;
    end if;
  end loop;
end;
$$;

create function campuslink_private.event_occupied(p_event_id uuid,p_at timestamptz)
returns bigint language sql stable security invoker set search_path = '' as $$
  select (select count(*) from public.club_event_registrations where event_id=p_event_id and status='confirmed')
    + (select count(*) from public.club_event_invitations i where i.event_id=p_event_id
      and i.status='pending' and i.expires_at>p_at and campuslink_private.event_invitation_valid(i,p_at));
$$;

create function public.issue_club_event_invitation(p_event_id uuid,p_recipient_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare e public.club_events%rowtype; r public.club_event_revisions%rowtype; at_time timestamptz;
  term_id uuid; appointment_id uuid; leader_revision uuid; result uuid;
begin
  e:=campuslink_private.lock_participation_event(p_event_id); at_time:=clock_timestamp();
  perform campuslink_private.require_event_organizer(e,true,at_time);
  if not campuslink_private.event_recipient_eligible(e.id,p_recipient_id,at_time) then
    raise exception using errcode='42501',message='Select an eligible event recipient.';
  end if;
  perform campuslink_private.reconcile_event_invitations(e.id,at_time);
  if exists(select 1 from public.club_event_registrations where event_id=e.id and student_id=p_recipient_id and status='confirmed')
    or exists(select 1 from public.club_event_invitations where event_id=e.id and recipient_id=p_recipient_id and status='pending') then
    raise exception using errcode='PT409',message='The student already has participation or a pending invitation.';
  end if;
  select * into strict r from public.club_event_revisions where id=e.effective_revision_id;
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
    (select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),r.id,at_time,at_time+interval '12 hours',
    r.audience,term_id,appointment_id,leader_revision) returning id into result;
  return result;
end;
$$;

create function public.respond_to_club_event_invitation(p_invitation_id uuid,p_response text)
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

create function public.cancel_club_event_invitation(p_invitation_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare i public.club_event_invitations%rowtype; e public.club_events%rowtype; at_time timestamptz; reason text:=nullif(btrim(p_reason),'');
begin
  select * into i from public.club_event_invitations where id=p_invitation_id;
  if not found then raise exception using errcode='42501',message='Invitation access denied.'; end if;
  e:=campuslink_private.lock_participation_event(i.event_id); at_time:=clock_timestamp();
  perform campuslink_private.require_event_organizer(e,true,at_time);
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

create function public.register_for_club_event(p_event_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.club_events%rowtype; r public.club_event_revisions%rowtype; at_time timestamptz; result uuid; offer uuid;
begin
  e:=campuslink_private.lock_participation_event(p_event_id); at_time:=clock_timestamp();
  select id into result from public.club_event_registrations where event_id=e.id and student_id=auth.uid() and status='confirmed';
  if result is null and not campuslink_private.event_recipient_eligible(e.id,auth.uid(),at_time) then
    raise exception using errcode='42501',message='Event registration access denied.';
  end if;
  if not exists(select 1 from public.clubs where id=e.club_id and status='active')
    or campuslink_private.event_participation_state(e.id,at_time)<>'active' then
    raise exception using errcode='PT422',message='Open registration requires an active, unfrozen event before its start.';
  end if;
  select * into strict r from public.club_event_revisions where id=e.effective_revision_id;
  if r.fee_myr<>0 or r.registration_mode<>'open' then
    raise exception using errcode='PT422',message='This event requires an invitation.';
  end if;
  if result is not null then return jsonb_build_object('status','already_confirmed','registration_id',result); end if;
  perform campuslink_private.reconcile_event_invitations(e.id,at_time);
  select id into offer from public.club_event_invitations where event_id=e.id and recipient_id=auth.uid() and status='pending';
  if found then return public.respond_to_club_event_invitation(offer,'accept'); end if;
  if campuslink_private.event_occupied(e.id,at_time)>=r.capacity then
    raise exception using errcode='PT409',message='This event has no available places.';
  end if;
  insert into public.club_event_registrations(event_id,student_id,student_name_snapshot,confirmed_at,registered_revision_id)
    values(e.id,auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),at_time,e.effective_revision_id) returning id into result;
  return jsonb_build_object('status','confirmed','registration_id',result);
end;
$$;

create function public.cancel_club_event_registration(p_registration_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare reg public.club_event_registrations%rowtype; e public.club_events%rowtype; at_time timestamptz;
begin
  select * into reg from public.club_event_registrations where id=p_registration_id and student_id=auth.uid();
  if not found then raise exception using errcode='42501',message='Registration access denied.'; end if;
  e:=campuslink_private.lock_participation_event(reg.event_id); at_time:=clock_timestamp();
  select * into strict reg from public.club_event_registrations where id=p_registration_id for update;
  if reg.status<>'confirmed' then return jsonb_build_object('status',reg.status); end if;
  if campuslink_private.event_participation_state(e.id,at_time) not in ('active','frozen')
    or not exists(select 1 from public.club_event_revisions where id=e.effective_revision_id and starts_at>at_time) then
    raise exception using errcode='PT422',message='Participation can only be withdrawn before the event starts or is cancelled.';
  end if;
  update public.club_event_registrations set status='cancelled',ended_at=at_time,ended_by=auth.uid() where id=reg.id;
  return jsonb_build_object('status','cancelled');
end;
$$;

create function public.remove_club_event_participant(p_registration_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare reg public.club_event_registrations%rowtype; e public.club_events%rowtype; at_time timestamptz; reason text:=nullif(btrim(p_reason),'');
begin
  select * into reg from public.club_event_registrations where id=p_registration_id;
  if not found then raise exception using errcode='42501',message='Participant access denied.'; end if;
  e:=campuslink_private.lock_participation_event(reg.event_id); at_time:=clock_timestamp();
  perform campuslink_private.require_event_organizer(e,true,at_time);
  if reason is null or char_length(reason)>2000 or reason !~ '[^[:space:]]' then
    raise exception using errcode='22023',message='Provide a removal reason of 1–2000 characters.';
  end if;
  select * into strict reg from public.club_event_registrations where id=p_registration_id for update;
  if reg.status<>'confirmed' then return jsonb_build_object('status',reg.status); end if;
  update public.club_event_registrations set status='removed',ended_at=at_time,ended_by=auth.uid(),removal_reason=reason where id=reg.id;
  return jsonb_build_object('status','removed');
end;
$$;

-- Role/member changes reconcile RECIPIENT offers only; issuer dismissal never
-- invalidates an offer to someone else. Archived offers cannot revive on restore.
create function campuslink_private.recheck_event_offers_after_club_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare club uuid; student uuid; e record;
begin
  if tg_table_name='clubs' then club:=new.id;
  else club:=new.club_id; student:=new.student_id;
  end if;
  perform 1 from public.clubs where id=club for update;
  for e in select distinct v.id from public.club_events v join public.club_event_invitations i on i.event_id=v.id
    where v.club_id=club and i.status='pending' and (student is null or i.recipient_id=student) order by v.id loop
    perform 1 from public.club_events where id=e.id for update;
    perform campuslink_private.reconcile_event_invitations(e.id,clock_timestamp(),student);
  end loop;
  if tg_when='BEFORE' then return new; end if;
  return null;
end;
$$;
create trigger event_offers_after_club_state after update of status,leader_id,leadership_revision on public.clubs
  for each row when (old.status is distinct from new.status or old.leader_id is distinct from new.leader_id
    or old.leadership_revision is distinct from new.leadership_revision)
  execute function campuslink_private.recheck_event_offers_after_club_change();
-- Reconcile the OLD eligibility before promotion as well: a naturally expired
-- member's offer cannot revive when they later become Leader. A continuously
-- eligible member promoted to Leader, however, keeps their existing offer.
create trigger event_offers_before_leadership before update of leader_id,leadership_revision on public.clubs
  for each row when (old.leader_id is distinct from new.leader_id or old.leadership_revision is distinct from new.leadership_revision)
  execute function campuslink_private.recheck_event_offers_after_club_change();
create trigger event_offers_after_term_insert after insert on public.club_membership_terms
  for each row execute function campuslink_private.recheck_event_offers_after_club_change();
create trigger event_offers_after_term_change after update of started_at,expires_at,ended_at,end_reason on public.club_membership_terms
  for each row when (row(old.started_at,old.expires_at,old.ended_at,old.end_reason)
    is distinct from row(new.started_at,new.expires_at,new.ended_at,new.end_reason))
  execute function campuslink_private.recheck_event_offers_after_club_change();
create trigger event_offers_after_appointment_change after update of status,membership_term_id on public.club_officer_appointments
  for each row when (old.status is distinct from new.status or old.membership_term_id is distinct from new.membership_term_id)
  execute function campuslink_private.recheck_event_offers_after_club_change();
create trigger event_offers_after_restriction after insert on public.club_rejoin_restrictions
  for each row execute function campuslink_private.recheck_event_offers_after_club_change();

-- Only essential fields are returned to affected accounts without audience access.
create function campuslink_private.event_participation_details(p_event_id uuid)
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
    'starts_at',r.starts_at,'ends_at',r.ends_at,'location',coalesce(r.external_location,(select name from public.club_event_venues where id=r.venue_id)),
    'fee_myr',r.fee_myr,'status',campuslink_private.event_participation_state(e.id,at_time),'club_status',c.status,
    'frozen_at',e.frozen_at,'effective_cancelled_at',case when e.status='cancelled' then e.cancelled_at
      when e.frozen_at is not null and e.freeze_cancellation_at<=at_time then e.freeze_cancellation_at end,
    'essential_only',not full_read);
  if full_read then result:=result||jsonb_build_object('description',r.description,'audience',r.audience,
    'registration_mode',r.registration_mode,'capacity',r.capacity,'occupied',campuslink_private.event_occupied(e.id,at_time)); end if;
  return result;
end;
$$;

create function public.get_club_event_participation_details(p_event_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select campuslink_private.event_participation_details(p_event_id);
$$;

create function public.get_my_club_event_invitations(p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not campuslink_private.is_verified_student() then raise exception using errcode='42501',message='Student access denied.'; end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception using errcode='22023',message='Provide valid pagination.';
  end if;
  return query select jsonb_build_object('invitation_id',i.id,'event',campuslink_private.event_participation_details(i.event_id),
    'issuer_name',coalesce(i.issuer_name_snapshot,'Name unavailable'),'issued_at',i.issued_at,'expires_at',i.expires_at,
    'offered_fee_myr',(select fee_myr from public.club_event_revisions where id=i.offered_revision_id),
    'status',case when i.status<>'pending' then i.status when i.expires_at<=statement_timestamp() then 'expired'
      when campuslink_private.event_invitation_valid(i,statement_timestamp()) then 'pending' else 'invalidated' end,
    'can_respond',campuslink_private.event_invitation_valid(i,statement_timestamp()))
  from public.club_event_invitations i where i.recipient_id=auth.uid() order by i.issued_at desc,i.id desc limit p_limit offset p_offset;
end;
$$;

create function public.get_my_club_events(p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not campuslink_private.is_verified_student() then raise exception using errcode='42501',message='Student access denied.'; end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception using errcode='22023',message='Provide valid pagination.';
  end if;
  return query select jsonb_build_object('registration_id',r.id,'registration_status',r.status,'confirmed_at',r.confirmed_at,
    'ended_at',r.ended_at,'event',campuslink_private.event_participation_details(r.event_id),
    'can_withdraw',r.status='confirmed' and campuslink_private.event_participation_state(r.event_id,statement_timestamp()) in ('active','frozen')
      and exists(select 1 from public.club_events e join public.club_event_revisions v on v.id=e.effective_revision_id
        where e.id=r.event_id and v.starts_at>statement_timestamp()))
  from public.club_event_registrations r where r.student_id=auth.uid() order by r.confirmed_at desc,r.id desc limit p_limit offset p_offset;
end;
$$;

create function public.get_club_event_participants(p_event_id uuid,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare e public.club_events%rowtype;
begin
  select * into e from public.club_events where id=p_event_id;
  if not found then raise exception using errcode='42501',message='Participant access denied.'; end if;
  perform campuslink_private.require_event_organizer(e,false,statement_timestamp());
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception using errcode='22023',message='Provide valid pagination.';
  end if;
  return query select jsonb_build_object('registration_id',r.id,'name',coalesce(r.student_name_snapshot,'Name unavailable'),
    'confirmed_at',r.confirmed_at,'can_remove',campuslink_private.event_participation_state(e.id,statement_timestamp())='active')
  from public.club_event_registrations r where r.event_id=e.id and r.status='confirmed'
  order by r.confirmed_at,r.id limit p_limit offset p_offset;
end;
$$;

create function public.get_club_event_invitations(p_event_id uuid,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare e public.club_events%rowtype;
begin
  select * into e from public.club_events where id=p_event_id;
  if not found then raise exception using errcode='42501',message='Invitation access denied.'; end if;
  perform campuslink_private.require_event_organizer(e,false,statement_timestamp());
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception using errcode='22023',message='Provide valid pagination.';
  end if;
  return query select jsonb_build_object('invitation_id',i.id,'recipient_name',coalesce(i.recipient_name_snapshot,'Name unavailable'),
    'issuer_name',coalesce(i.issuer_name_snapshot,'Name unavailable'),'issued_at',i.issued_at,'expires_at',i.expires_at,
    'offered_fee_myr',(select fee_myr from public.club_event_revisions where id=i.offered_revision_id),
    'status',case when i.status<>'pending' then i.status when i.expires_at<=statement_timestamp() then 'expired'
      when campuslink_private.event_invitation_valid(i,statement_timestamp()) then 'pending' else 'invalidated' end,
    'can_cancel',campuslink_private.event_invitation_valid(i,statement_timestamp())
      and campuslink_private.event_participation_state(e.id,statement_timestamp())='active'
      and (i.issuer_id=auth.uid() or exists(select 1 from public.clubs where id=e.club_id and leader_id=auth.uid())))
  from public.club_event_invitations i where i.event_id=e.id order by i.issued_at desc,i.id desc limit p_limit offset p_offset;
end;
$$;

revoke all on function campuslink_private.event_participation_state(uuid,timestamptz),
  campuslink_private.event_recipient_eligible(uuid,uuid,timestamptz),
  campuslink_private.event_invitation_valid(public.club_event_invitations,timestamptz),
  campuslink_private.lock_participation_event(uuid),campuslink_private.require_event_organizer(public.club_events,boolean,timestamptz),
  campuslink_private.guard_event_participation_history(),campuslink_private.audit_event_participation(),
  campuslink_private.reconcile_event_invitations(uuid,timestamptz,uuid),campuslink_private.event_occupied(uuid,timestamptz),
  campuslink_private.recheck_event_offers_after_club_change(),campuslink_private.event_participation_details(uuid)
  from public,anon,authenticated,service_role;
revoke all on function public.issue_club_event_invitation(uuid,uuid),public.respond_to_club_event_invitation(uuid,text),
  public.cancel_club_event_invitation(uuid,text),public.register_for_club_event(uuid),public.cancel_club_event_registration(uuid),
  public.remove_club_event_participant(uuid,text),public.get_club_event_participation_details(uuid),
  public.get_my_club_event_invitations(integer,integer),public.get_my_club_events(integer,integer),
  public.get_club_event_participants(uuid,integer,integer),public.get_club_event_invitations(uuid,integer,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.issue_club_event_invitation(uuid,uuid),public.respond_to_club_event_invitation(uuid,text),
  public.cancel_club_event_invitation(uuid,text),public.register_for_club_event(uuid),public.cancel_club_event_registration(uuid),
  public.remove_club_event_participant(uuid,text),public.get_club_event_participation_details(uuid),
  public.get_my_club_event_invitations(integer,integer),public.get_my_club_events(integer,integer),
  public.get_club_event_participants(uuid,integer,integer),public.get_club_event_invitations(uuid,integer,integer) to authenticated;

-- Phases 1-3 exposed no invitation issuer. Unwitnessed legacy pending rows must
-- not acquire new privileges through a guessed current membership witness.
do $$
declare e record;
begin
  for e in select distinct v.club_id,v.id from public.club_events v join public.club_event_invitations i on i.event_id=v.id
    where i.status='pending' order by v.club_id,v.id loop
    perform 1 from public.clubs where id=e.club_id for update;
    perform 1 from public.club_events where id=e.id for update;
    perform campuslink_private.reconcile_event_invitations(e.id,clock_timestamp());
  end loop;
end;
$$;
notify pgrst,'reload schema';
commit;
