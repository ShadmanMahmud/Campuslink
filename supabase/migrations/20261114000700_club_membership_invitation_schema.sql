-- Run as postgres after the club membership foundation migrations.
begin;

set local lock_timeout = '5s';

-- Scope renewal references to the same club and recipient.
alter table public.club_membership_terms
  add constraint club_membership_terms_identity_key unique (id, club_id, student_id);

create table public.club_membership_invitations (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id),
  -- Retain historical Auth UUIDs if an account is deleted.
  recipient_id uuid not null,
  issuer_id uuid not null,
  purpose text not null check (purpose in ('join', 'renew')),
  renewal_term_id uuid,
  duration_months integer not null check (duration_months > 0),
  fee_myr numeric(10, 2) not null check (fee_myr between 0 and 99999999.99),
  issued_at timestamptz not null default statement_timestamp(),
  expires_at timestamptz not null default (statement_timestamp() + interval '336 hours'),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  decided_at timestamptz,
  cancelled_by uuid,
  cancellation_reason text,
  check (recipient_id <> issuer_id),
  check (expires_at - issued_at = interval '336 hours'),
  check ((purpose = 'renew') = (renewal_term_id is not null)),
  check ((status = 'pending') = (decided_at is null)),
  check (decided_at is null or decided_at >= issued_at),
  check (status <> 'accepted' or decided_at < expires_at),
  check (status <> 'expired' or decided_at >= expires_at),
  check (
    (status = 'cancelled' and cancelled_by is not null
      and cancellation_reason is not null and cancellation_reason ~ '[^[:space:]]'
      and char_length(cancellation_reason) <= 1000)
    or (status <> 'cancelled' and cancelled_by is null and cancellation_reason is null)
  ),
  constraint club_invitation_renewal_term_fk
    foreign key (renewal_term_id, club_id, recipient_id)
    references public.club_membership_terms (id, club_id, student_id),
  constraint club_invitation_identity_key unique (id, club_id, recipient_id)
);

-- Before reissuing, the future write RPC must mark an expired pending row
-- as expired under the club lock.
create unique index club_invitation_one_pending_per_recipient
  on public.club_membership_invitations (club_id, recipient_id)
  where status = 'pending';

create index club_invitation_recipient_history
  on public.club_membership_invitations (recipient_id, issued_at desc, id);
create index club_invitation_club_history
  on public.club_membership_invitations (club_id, issued_at desc, id);
create index club_invitation_renewal_term
  on public.club_membership_invitations (renewal_term_id) where renewal_term_id is not null;

alter table public.club_membership_terms
  add column source_invitation_id uuid unique,
  add constraint club_membership_source_invitation_fk
    foreign key (source_invitation_id, club_id, student_id)
    references public.club_membership_invitations (id, club_id, recipient_id);

alter table public.club_membership_invitations enable row level security;
revoke all on table public.club_membership_invitations from public, anon, authenticated, service_role;
grant select on table public.club_membership_invitations to authenticated;

create policy club_invitation_participant_read
  on public.club_membership_invitations for select to authenticated
  using (
    (select campuslink_private.is_verified_student())
    and (
      recipient_id = (select auth.uid())
      or exists (
        select 1 from public.clubs as club
        where club.id = club_membership_invitations.club_id
          and club.leader_id = (select auth.uid())
      )
    )
  );

notify pgrst, 'reload schema';

commit;
