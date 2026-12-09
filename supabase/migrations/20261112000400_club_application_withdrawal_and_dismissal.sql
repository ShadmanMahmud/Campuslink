Created [20261112000400_club_application_withdrawal_and_dismissal.sql](C:/CampusLink/supabase/migrations/20261112000400_club_application_withdrawal_and_dismissal.sql). It passed isolated PostgreSQL tests and is ready for manual review. No SQL was executed against Supabase, and no React files changed.
-- Run as postgres after the Phase 1 Clubs & Societies migrations.
begin;

set local lock_timeout = '5s';

alter table public.club_applications
  add column withdrawn_at timestamptz,
  add column applicant_dismissed_at timestamptz,
  drop constraint club_application_review_state,
  add constraint club_application_review_state check (
    (
      (status in ('pending', 'withdrawn')
        and reviewed_by is null and reviewed_at is null and rejection_reason is null)
      or
      (status = 'approved'
        and reviewed_by is not null and reviewed_at is not null and rejection_reason is null)
      or
      (status = 'rejected'
        and reviewed_by is not null and reviewed_at is not null
        and rejection_reason is not null
        and char_length(btrim(rejection_reason)) between 1 and 1000
        and rejection_reason ~ '[^[:space:]]')
    )
    and ((status = 'withdrawn') = (withdrawn_at is not null))
    and (applicant_dismissed_at is null or status <> 'pending')
  );

create function public.withdraw_club_application(p_application_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not campuslink_private.is_verified_student() then
    raise exception using errcode = '42501',
      message = 'A verified Taylor''s student account is required.';
  end if;

  -- This update competes for the same row lock as the existing review RPC.
  update public.club_applications
  set status = 'withdrawn', withdrawn_at = clock_timestamp()
  where id = p_application_id
    and applicant_id = auth.uid()
    and status = 'pending';

  if not found then
    raise exception using errcode = 'P0002',
      message = 'No pending application is available to withdraw.';
  end if;
end;
$$;

create function public.dismiss_club_application(p_application_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not campuslink_private.is_verified_student() then
    raise exception using errcode = '42501',
      message = 'A verified Taylor''s student account is required.';
  end if;

  -- Preserve the first dismissal timestamp if the request is retried.
  update public.club_applications
  set applicant_dismissed_at = coalesce(applicant_dismissed_at, clock_timestamp())
  where id = p_application_id
    and applicant_id = auth.uid()
    and status in ('approved', 'rejected', 'withdrawn');

  if not found then
    raise exception using errcode = 'P0002',
      message = 'No completed application is available to dismiss.';
  end if;
end;
$$;

revoke execute on function public.withdraw_club_application(uuid),
  public.dismiss_club_application(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.withdraw_club_application(uuid),
  public.dismiss_club_application(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
Withdrawal ends a pending request. The conditional update and the existing review RPC contend for the same row lock and both require pending, so only one decision can succeed. Dismissal records the applicant’s visibility preference. It preserves the application, review decision, and associated club. Both RPCs check verified student status and ownership without granting direct UPDATE or DELETE access.

Before applying: Run the full migration as postgres after the existing Clubs migrations. Replacing the constraint locks club_applications and validates its existing rows. The five-second timeout limits the wait to acquire the lock, and the transaction prevents a partial migration if a statement fails. Local tests covered both decision orders, access denials, and club preservation. A simultaneous two-session test against Supabase remains pending.

After application, a fresh pending-queue query will exclude withdrawn rows. The My Applications filter and live refresh for an already-open administrator queue are still part of the later interface work.


8:15 PM