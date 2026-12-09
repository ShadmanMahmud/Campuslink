begin;

create table public.club_leadership_invitations (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id),
  -- Stage 2 binds this token to the club's current vacancy under the club lock.
  vacancy_token uuid not null unique,
  -- Retain Auth identifiers and snapshots after account deletion.
  nominee_id uuid not null,
  administrator_id uuid not null,
  outgoing_leader_id uuid,
  club_name text not null,
  nominee_name text,
  administrator_name text,
  outgoing_leader_name text,
  reason text not null check (char_length(reason) <= 1000 and reason ~ '[^[:space:]]'),
  external_authorization text not null check (
    char_length(external_authorization) <= 2000 and external_authorization ~ '[^[:space:]]'
  ),
  issued_at timestamptz not null default statement_timestamp(),
  expires_at timestamptz not null default (statement_timestamp() + interval '336 hours'),
  status text not null default 'pending' check (
    status in ('pending', 'accepted', 'declined', 'cancelled', 'expired')
  ),
  decided_at timestamptz,
  cancellation_reason text,
  check (outgoing_leader_id is distinct from nominee_id),
  check (expires_at - issued_at = interval '336 hours'),
  check ((status = 'pending') = (decided_at is null)),
  check (decided_at is null or decided_at >= issued_at),
  check (status not in ('accepted', 'declined', 'cancelled') or decided_at < expires_at),
  check (status <> 'expired' or decided_at >= expires_at),
  check (
    (status = 'cancelled' and cancellation_reason is not null
      and char_length(cancellation_reason) <= 1000 and cancellation_reason ~ '[^[:space:]]')
    or (status <> 'cancelled' and cancellation_reason is null)
  )
);

create unique index club_leadership_one_pending
  on public.club_leadership_invitations (club_id) where status = 'pending';
create index club_leadership_invitations_nominee
  on public.club_leadership_invitations (nominee_id, issued_at desc, id);
create index club_leadership_invitations_club
  on public.club_leadership_invitations (club_id, issued_at desc, id);

create table public.club_leadership_invitation_audit (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null references public.club_leadership_invitations(id),
  event_type text not null check (
    event_type in ('nominated', 'vacancy_opened', 'accepted', 'declined', 'cancelled', 'expired')
  ),
  actor_id uuid,
  actor_name text,
  recorded_at timestamptz not null default clock_timestamp(),
  check (actor_id is not null or (event_type = 'expired' and actor_name is null)),
  unique (invitation_id, event_type)
);

alter table public.club_leadership_invitations enable row level security;
alter table public.club_leadership_invitation_audit enable row level security;

-- Both browser audiences read through the scoped RPCs below.
revoke all on public.club_leadership_invitations, public.club_leadership_invitation_audit
  from public, anon, authenticated, service_role;

create function public.get_my_club_leadership_invitations(
  p_limit integer default 21, p_offset integer default 0
)
returns table (
  invitation_id uuid, club_id uuid, club_name text, status text,
  issued_at timestamptz, expires_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not campuslink_private.is_verified_student() then
    raise exception using errcode = '42501', message = 'A verified student account is required.';
  end if;

  return query
  select invitation.id, invitation.club_id, invitation.club_name,
    case when invitation.status = 'pending' and invitation.expires_at <= statement_timestamp()
      then 'expired' else invitation.status end,
    invitation.issued_at, invitation.expires_at
  from public.club_leadership_invitations as invitation
  where invitation.nominee_id = (select auth.uid())
  order by invitation.issued_at desc, invitation.id
  limit least(greatest(coalesce(p_limit, 21), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create function public.get_club_leadership_nominations(
  p_club_id uuid, p_limit integer default 21, p_offset integer default 0
)
returns table (
  invitation_id uuid, club_name text, nominee_name text, administrator_name text,
  outgoing_leader_name text, status text, issued_at timestamptz, expires_at timestamptz,
  decided_at timestamptz, reason text, external_authorization text, cancellation_reason text
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode = '42501', message = 'Platform administrator access is required.';
  end if;

  return query
  select invitation.id, invitation.club_name, coalesce(invitation.nominee_name, 'Name unavailable'),
    coalesce(invitation.administrator_name, 'Name unavailable'),
    case when invitation.outgoing_leader_id is null then 'Unassigned'
      else coalesce(invitation.outgoing_leader_name, 'Name unavailable') end,
    case when invitation.status = 'pending' and invitation.expires_at <= statement_timestamp()
      then 'expired' else invitation.status end,
    invitation.issued_at, invitation.expires_at, invitation.decided_at,
    invitation.reason, invitation.external_authorization, invitation.cancellation_reason
  from public.club_leadership_invitations as invitation
  where invitation.club_id = p_club_id
  order by invitation.issued_at desc, invitation.id
  limit least(greatest(coalesce(p_limit, 21), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create function public.get_club_leadership_nomination_audit(
  p_invitation_id uuid, p_limit integer default 21, p_offset integer default 0
)
returns table (event_type text, actor_name text, recorded_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode = '42501', message = 'Platform administrator access is required.';
  end if;

  return query
  select audit.event_type,
    case when audit.actor_id is null then 'System'
      else coalesce(audit.actor_name, 'Name unavailable') end,
    audit.recorded_at
  from public.club_leadership_invitation_audit as audit
  where audit.invitation_id = p_invitation_id
  order by audit.recorded_at, audit.id
  limit least(greatest(coalesce(p_limit, 21), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

revoke execute on function public.get_my_club_leadership_invitations(integer, integer),
  public.get_club_leadership_nominations(uuid, integer, integer),
  public.get_club_leadership_nomination_audit(uuid, integer, integer)
  from public, anon, authenticated, service_role;

grant execute on function public.get_my_club_leadership_invitations(integer, integer),
  public.get_club_leadership_nominations(uuid, integer, integer),
  public.get_club_leadership_nomination_audit(uuid, integer, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
