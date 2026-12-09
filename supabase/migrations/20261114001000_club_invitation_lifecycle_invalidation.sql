-- Run as postgres after invitation response and cancellation.
begin;

set local lock_timeout = '5s';

-- Called from lifecycle triggers after the existing RPC has locked the club.
create function campuslink_private.invalidate_club_invitations(
  p_club_id uuid,
  p_recipient_id uuid,
  p_renewal_term_id uuid,
  p_actor uuid,
  p_reason text
)
returns void
language sql
security invoker
set search_path = ''
as $$
  with decision as materialized (
    select clock_timestamp() as at_time
  )
  update public.club_membership_invitations as invitation
  set status = case when invitation.expires_at <= decision.at_time
        then 'expired' else 'cancelled' end,
      decided_at = greatest(decision.at_time, invitation.issued_at),
      cancelled_by = case when invitation.expires_at > decision.at_time then p_actor end,
      cancellation_reason = case when invitation.expires_at > decision.at_time then p_reason end
  from decision
  where invitation.club_id = p_club_id
    and invitation.status = 'pending'
    and (p_recipient_id is null or invitation.recipient_id = p_recipient_id)
    and (p_renewal_term_id is null or invitation.renewal_term_id = p_renewal_term_id);
$$;

-- These records are written only after successful administrator actions.
create function campuslink_private.invalidate_invitations_after_club_audit()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform campuslink_private.invalidate_club_invitations(
    new.club_id, null, null, new.administrator_id, tg_argv[0]
  );
  return new;
end;
$$;

create trigger invalidate_invitations_on_inactive_status
  after insert on public.club_status_history
  for each row when (new.new_status in ('suspended', 'archived'))
  execute function campuslink_private.invalidate_invitations_after_club_audit(
    'Club suspended or archived.'
  );

create trigger invalidate_invitations_on_leader_replacement
  after insert on public.club_leadership_history
  for each row
  execute function campuslink_private.invalidate_invitations_after_club_audit(
    'Club leadership changed.'
  );

create function campuslink_private.invalidate_invitations_after_mode_change()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform campuslink_private.invalidate_club_invitations(
    new.club_id, null, null, auth.uid(), 'Club switched to Open membership.'
  );
  return new;
end;
$$;

create trigger invalidate_invitations_on_open_mode
  after update of mode on public.club_membership_settings
  for each row when (old.mode = 'restricted' and new.mode = 'open')
  execute function campuslink_private.invalidate_invitations_after_mode_change();

create function campuslink_private.invalidate_invitations_after_member_removal()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform campuslink_private.invalidate_club_invitations(
    new.club_id, new.student_id, null, new.actor_id, 'Recipient was removed from the club.'
  );
  return new;
end;
$$;

create trigger invalidate_invitations_on_member_removal
  after insert on public.club_membership_action_history
  for each row when (new.action = 'removed')
  execute function campuslink_private.invalidate_invitations_after_member_removal();

create function campuslink_private.invalidate_renewal_after_departure()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform campuslink_private.invalidate_club_invitations(
    new.club_id, new.student_id, new.id, auth.uid(), 'Recipient voluntarily left the club.'
  );
  return new;
end;
$$;

create trigger invalidate_renewal_on_departure
  after update of end_reason on public.club_membership_terms
  for each row when (new.end_reason = 'left' and old.end_reason is distinct from 'left')
  execute function campuslink_private.invalidate_renewal_after_departure();

revoke execute on function campuslink_private.invalidate_club_invitations(uuid, uuid, uuid, uuid, text),
  campuslink_private.invalidate_invitations_after_club_audit(),
  campuslink_private.invalidate_invitations_after_mode_change(),
  campuslink_private.invalidate_invitations_after_member_removal(),
  campuslink_private.invalidate_renewal_after_departure()
  from public, anon, authenticated, service_role;

commit;
