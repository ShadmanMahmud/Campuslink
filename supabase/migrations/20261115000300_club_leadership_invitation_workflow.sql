begin;

set local lock_timeout = '5s';

-- A concurrency marker, not a credential. Pending invitations share this token.
alter table public.clubs
  add column leadership_revision uuid not null default gen_random_uuid();

alter table public.club_leadership_history
  add column leadership_invitation_id uuid unique
    references public.club_leadership_invitations(id);

-- Call only after locking the club and the pending invitation, in that order.
create function campuslink_private.finish_leadership_invitation(
  p_invitation_id uuid, p_status text, p_actor uuid, p_reason text, p_at timestamptz
)
returns text
language plpgsql security invoker set search_path = ''
as $$
declare
  outcome text;
begin
  update public.club_leadership_invitations as invitation
  set status = case when invitation.expires_at <= p_at then 'expired' else p_status end,
      decided_at = p_at,
      cancellation_reason = case
        when invitation.expires_at > p_at and p_status = 'cancelled' then p_reason end
  where invitation.id = p_invitation_id and invitation.status = 'pending'
  returning invitation.status into strict outcome;

  insert into public.club_leadership_invitation_audit (
    invitation_id, event_type, actor_id, actor_name, recorded_at
  )
  values (
    p_invitation_id, outcome, p_actor,
    (select nullif(btrim(profile.full_name), '') from public.profiles as profile where profile.id = p_actor),
    p_at
  );
  return outcome;
end;
$$;

create function public.nominate_club_leader(
  p_club_id uuid, p_expected_revision uuid, p_nominee_id uuid,
  p_reason text, p_external_authorization text
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  club public.clubs%rowtype;
  pending public.club_leadership_invitations%rowtype;
  has_pending boolean;
  nomination public.club_leadership_invitations%rowtype;
  new_revision uuid := gen_random_uuid();
  issued timestamptz;
  reason_text text := btrim(p_reason);
  authorization_text text := btrim(p_external_authorization);
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode = '42501', message = 'Platform administrator access is required.';
  end if;
  if reason_text is null or char_length(reason_text) > 1000 or reason_text !~ '[^[:space:]]'
    or authorization_text is null or char_length(authorization_text) > 2000
    or authorization_text !~ '[^[:space:]]' then
    raise exception using errcode = '22023', message = 'Provide a reason and external university authorization.';
  end if;

  select clubs.* into club from public.clubs where id = p_club_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Club not found.';
  end if;
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode = '42501', message = 'Platform administrator access is required.';
  end if;
  if club.status <> 'active' then
    raise exception using errcode = 'PT422', message = 'Only active clubs can receive leadership nominations.';
  end if;
  if club.leadership_revision is distinct from p_expected_revision then
    raise exception using errcode = 'PT409', message = 'Club leadership has changed. Refresh before nominating.';
  end if;
  if p_nominee_id is null or p_nominee_id = club.leader_id
    or not campuslink_private.is_verified_student(p_nominee_id)
    or exists (
      select 1 from public.club_rejoin_restrictions as restriction
      where restriction.club_id = p_club_id and restriction.student_id = p_nominee_id
    ) then
    raise exception using errcode = '22023', message = 'Select an eligible verified Taylor''s student.';
  end if;

  select invitation.* into pending from public.club_leadership_invitations as invitation
  where invitation.club_id = p_club_id and invitation.status = 'pending' for update;
  has_pending := found;
  perform 1 from campuslink_private.platform_administrators as administrator
  where administrator.user_id = actor for key share;
  if not found or not campuslink_private.is_platform_administrator() then
    raise exception using errcode = '42501', message = 'Platform administrator access is required.';
  end if;
  issued := clock_timestamp();
  if has_pending then
    if pending.expires_at > issued then
      raise exception using errcode = 'PT409', message = 'A leadership nomination is already pending.';
    end if;
    perform campuslink_private.finish_leadership_invitation(pending.id, 'expired', actor, null, issued);
  end if;

  update public.clubs set leader_id = null, leadership_revision = new_revision where id = p_club_id;
  perform campuslink_private.invalidate_club_invitations(
    p_club_id, null, null, actor, 'Club leadership became vacant.'
  );

  insert into public.club_leadership_invitations (
    club_id, vacancy_token, nominee_id, administrator_id, outgoing_leader_id,
    club_name, nominee_name, administrator_name, outgoing_leader_name,
    reason, external_authorization, issued_at, expires_at
  )
  values (
    p_club_id, new_revision, p_nominee_id, actor, club.leader_id, club.name,
    (select nullif(btrim(full_name), '') from public.profiles where id = p_nominee_id),
    (select nullif(btrim(full_name), '') from public.profiles where id = actor),
    (select nullif(btrim(full_name), '') from public.profiles where id = club.leader_id),
    reason_text, authorization_text, issued, issued + interval '336 hours'
  )
  returning * into nomination;

  insert into public.club_leadership_invitation_audit (
    invitation_id, event_type, actor_id, actor_name, recorded_at
  )
  values (nomination.id, 'nominated', actor, nomination.administrator_name, issued);
  if club.leader_id is not null then
    insert into public.club_leadership_invitation_audit (
      invitation_id, event_type, actor_id, actor_name, recorded_at
    )
    values (nomination.id, 'vacancy_opened', actor, nomination.administrator_name, issued);
  end if;
  return nomination.id;
end;
$$;

create function public.respond_to_club_leadership_invitation(p_invitation_id uuid, p_response text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  target_club uuid;
  club public.clubs%rowtype;
  invitation public.club_leadership_invitations%rowtype;
  decided timestamptz;
  outcome text;
begin
  if p_response is null or p_response not in ('accept', 'decline') then
    raise exception using errcode = '22023', message = 'Choose accept or decline.';
  end if;
  select offer.club_id into target_club from public.club_leadership_invitations as offer
  where offer.id = p_invitation_id and offer.nominee_id = actor;
  if not found or not campuslink_private.is_verified_student() then
    raise exception using errcode = '42501', message = 'Leadership invitation access denied.';
  end if;

  select clubs.* into strict club from public.clubs where id = target_club for update;
  select offer.* into invitation from public.club_leadership_invitations as offer
  where offer.id = p_invitation_id and offer.club_id = target_club and offer.nominee_id = actor for update;
  if not found or not campuslink_private.is_verified_student() then
    raise exception using errcode = '42501', message = 'Leadership invitation access denied.';
  end if;
  if invitation.status <> 'pending' then
    return invitation.status;
  end if;
  if club.leader_id is not null or club.leadership_revision is distinct from invitation.vacancy_token then
    raise exception using errcode = 'PT409', message = 'This leadership invitation is no longer current.';
  end if;

  decided := greatest(clock_timestamp(), invitation.issued_at);
  if p_response = 'accept' and decided < invitation.expires_at then
    if club.status <> 'active' or exists (
      select 1 from public.club_rejoin_restrictions as restriction
      where restriction.club_id = target_club and restriction.student_id = actor
    ) then
      raise exception using errcode = 'PT422', message = 'This leadership invitation is no longer eligible for acceptance.';
    end if;
    -- Serialize acceptance against deletion of the initiating admin assignment.
    perform 1 from campuslink_private.platform_administrators as administrator
    where administrator.user_id = invitation.administrator_id for key share;
    if not found or not campuslink_private.is_verified_student(invitation.administrator_id) then
      raise exception using errcode = 'PT422', message = 'This leadership invitation is no longer eligible for acceptance.';
    end if;
    if not campuslink_private.is_verified_student() then
      raise exception using errcode = '42501', message = 'Leadership invitation access denied.';
    end if;
    decided := greatest(clock_timestamp(), invitation.issued_at);
  end if;

  outcome := campuslink_private.finish_leadership_invitation(
    invitation.id, case when p_response = 'accept' then 'accepted' else 'declined' end,
    actor, null, decided
  );
  update public.clubs
  set leader_id = case when outcome = 'accepted' then actor end,
      leadership_revision = gen_random_uuid()
  where id = target_club;

  if outcome = 'accepted' then
    insert into public.club_leadership_history (
      club_id, previous_leader_id, new_leader_id, administrator_id, reason, external_authorization,
      previous_leader_name, new_leader_name, administrator_name, changed_at, leadership_invitation_id
    )
    values (
      target_club, null, actor, invitation.administrator_id, invitation.reason, invitation.external_authorization,
      'Unassigned', coalesce(
        (select nullif(btrim(full_name), '') from public.profiles where id = actor),
        invitation.nominee_name, 'Name unavailable'
      ), invitation.administrator_name, decided, invitation.id
    );
  end if;
  return outcome;
end;
$$;

create function public.cancel_club_leadership_nomination(p_invitation_id uuid, p_reason text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  target_club uuid;
  club public.clubs%rowtype;
  invitation public.club_leadership_invitations%rowtype;
  outcome text;
  reason_text text := btrim(p_reason);
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode = '42501', message = 'Platform administrator access is required.';
  end if;
  if reason_text is null or char_length(reason_text) > 1000 or reason_text !~ '[^[:space:]]' then
    raise exception using errcode = '22023', message = 'Provide a cancellation reason of 1 to 1000 characters.';
  end if;
  select offer.club_id into target_club from public.club_leadership_invitations as offer
  where offer.id = p_invitation_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Leadership invitation not found.';
  end if;

  select clubs.* into strict club from public.clubs where id = target_club for update;
  select offer.* into strict invitation from public.club_leadership_invitations as offer
  where offer.id = p_invitation_id and offer.club_id = target_club for update;
  perform 1 from campuslink_private.platform_administrators as administrator
  where administrator.user_id = actor for key share;
  if not found or not campuslink_private.is_platform_administrator() then
    raise exception using errcode = '42501', message = 'Platform administrator access is required.';
  end if;
  if invitation.status <> 'pending' then
    return invitation.status;
  end if;
  if club.leader_id is not null or club.leadership_revision is distinct from invitation.vacancy_token then
    raise exception using errcode = 'PT409', message = 'This leadership invitation is no longer current.';
  end if;
  outcome := campuslink_private.finish_leadership_invitation(
    invitation.id, 'cancelled', actor, reason_text, greatest(clock_timestamp(), invitation.issued_at)
  );
  update public.clubs set leadership_revision = gen_random_uuid() where id = target_club;
  return outcome;
end;
$$;

-- The status RPC holds the club lock when it inserts the status audit row.
create function campuslink_private.invalidate_nomination_after_status_change()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  invitation public.club_leadership_invitations%rowtype;
begin
  if new.new_status in ('suspended', 'archived') then
    select offer.* into invitation from public.club_leadership_invitations as offer
    where offer.club_id = new.club_id and offer.status = 'pending' for update;
    if found then
      perform campuslink_private.finish_leadership_invitation(
        invitation.id, 'cancelled', new.administrator_id, 'Club suspended or archived.',
        greatest(clock_timestamp(), invitation.issued_at)
      );
    end if;
  end if;
  update public.clubs set leadership_revision = gen_random_uuid() where id = new.club_id;
  return new;
end;
$$;

create trigger invalidate_leadership_nomination_on_status_change
  after insert on public.club_status_history
  for each row execute function campuslink_private.invalidate_nomination_after_status_change();

-- Retire the old implementation even for callers with an unexpected grant.
create or replace function public.replace_club_leader(
  p_club_id uuid, p_expected_leader_id uuid, p_new_leader_id uuid,
  p_reason text, p_external_authorization text
)
returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  raise exception using errcode = '0A000', message = 'Leadership changes now require a nomination and acceptance.';
end;
$$;

revoke execute on function
  campuslink_private.finish_leadership_invitation(uuid, text, uuid, text, timestamptz),
  campuslink_private.invalidate_nomination_after_status_change(),
  public.replace_club_leader(uuid, uuid, uuid, text, text),
  public.nominate_club_leader(uuid, uuid, uuid, text, text),
  public.respond_to_club_leadership_invitation(uuid, text),
  public.cancel_club_leadership_nomination(uuid, text)
  from public, anon, authenticated, service_role;

grant execute on function public.nominate_club_leader(uuid, uuid, uuid, text, text),
  public.respond_to_club_leadership_invitation(uuid, text),
  public.cancel_club_leadership_nomination(uuid, text) to authenticated;

do $$
begin
  if exists (
    select 1 from pg_catalog.pg_roles as role
    where role.rolname in ('anon', 'authenticated', 'service_role')
      and pg_catalog.has_function_privilege(
        role.oid, 'public.replace_club_leader(uuid,uuid,uuid,text,text)', 'EXECUTE'
      )
  ) then
    raise exception 'Unexpected browser role access to the retired leadership replacement RPC';
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
