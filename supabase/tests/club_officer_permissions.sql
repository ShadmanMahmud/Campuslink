-- Run against an isolated migrated test database as its owner.
-- The surrounding transaction rolls back the fixtures.
begin;

do $$
declare
  admin_id uuid := gen_random_uuid();
  leader_id uuid := gen_random_uuid();
  poster_id uuid := gen_random_uuid();
  inviter_id uuid := gen_random_uuid();
  manager_id uuid := gen_random_uuid();
  member_id uuid := gen_random_uuid();
  second_member_id uuid := gen_random_uuid();
  guest_id uuid := gen_random_uuid();
  other_guest_id uuid := gen_random_uuid();
  nominee_id uuid := gen_random_uuid();
  fixture_user uuid;
  app uuid;
  club uuid;
  poster uuid;
  inviter uuid;
  manager uuid;
  nomination uuid;
  offer uuid;
  own_offer uuid;
  guest_appointment uuid;
  renewal_offer uuid;
  revision uuid;
begin
  foreach fixture_user in array array[
    admin_id, leader_id, poster_id, inviter_id, manager_id, member_id, second_member_id,
    guest_id, other_guest_id, nominee_id
  ] loop
    insert into auth.users(id, email, email_confirmed_at)
    values (fixture_user, fixture_user::text || '@sd.taylors.edu.my', clock_timestamp());
    insert into public.profiles(id, full_name) values (fixture_user, 'Fixture ' || fixture_user::text);
  end loop;
  insert into campuslink_private.platform_administrators(user_id) values (admin_id);
  insert into public.club_applications(applicant_id, name, description, status, reviewed_by, reviewed_at)
  values (leader_id, 'Officer test club', 'Local officer regression fixture.', 'approved', admin_id, clock_timestamp())
  returning id into app;
  insert into public.clubs(application_id, leader_id, name, description)
  values (app, leader_id, 'Officer test club', 'Local officer regression fixture.')
  returning id, leadership_revision into club, revision;
  insert into public.club_membership_terms(club_id, student_id, started_at)
  select club, student, statement_timestamp() - interval '2 days'
  from unnest(array[poster_id, inviter_id, manager_id, member_id, second_member_id]) as student;

  perform set_config('request.jwt.claim.sub', leader_id::text, true);
  set local role authenticated;
  perform public.set_club_membership_settings(club, 'restricted', 12, 0);
  poster := public.appoint_club_officer(club, poster_id, 'Editor', false, false);
  inviter := public.appoint_club_officer(club, inviter_id, 'Secretary', true, false);
  manager := public.appoint_club_officer(club, manager_id, 'Treasurer', false, true);
  assert (select count(*) = 3 from public.get_club_officer_management(club, 50, 0));
  assert (select count(*) = 3 from public.get_club_officer_management_by_status(club, 'pending', 50, 0));
  assert (select count(*) = 0 from public.get_club_officer_management_by_status(club, 'accepted', 50, 0));
  assert (select count(*) = 1 from public.get_club_officer_management_by_status(club, 'pending', 1, 1));
  -- Cancelling a pending appointment must retain membership and deny acceptance.
  guest_appointment := public.appoint_club_officer(club, second_member_id, 'Pending cancellation fixture', false, false);
  perform public.dismiss_club_officer(club, guest_appointment);
  assert not exists (select 1 from public.get_club_officer_management_by_status(club, 'pending', 50, 0)
    where appointment_id = guest_appointment);
  perform set_config('request.jwt.claim.sub', second_member_id::text, true);
  assert public.respond_to_club_officer_appointment(guest_appointment, 'accept') = 'dismissed';
  assert exists (select 1 from public.club_membership_terms
    where club_id = club and student_id = second_member_id and ended_at is null);
  begin
    perform public.get_club_officer_management_by_status(club, 'pending', 50, 0);
    raise exception 'Ordinary member could view pending officer appointments';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', poster_id::text, true);
  assert not (select can_post from public.get_my_club_officer_permissions(club));
  assert public.respond_to_club_officer_appointment(poster, 'accept') = 'accepted';
  assert (select can_post and not manage_invitations and not manage_members
    from public.get_my_club_officer_permissions(club));
  assert (select count(*) >= 6 from public.get_club_member_directory(club));
  assert (select position_label = 'Editor' from public.get_club_member_directory_by_join_date(club, true, 50, 0)
    where member_uuid = poster_id);
  begin
    perform public.remove_club_member(club, member_id);
    raise exception 'Basic officer could remove a member';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.get_club_rejoin_restrictions_with_actor(club, 20, 0);
    raise exception 'Basic officer could read restrictions';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', member_id::text, true);
  assert (select position_label = 'Editor' from public.get_club_member_directory(club, 50, 0)
    where member_uuid = poster_id);
  assert (select count(*) > 0 from public.search_club_members(club, 'Fixture', 'name'));
  begin
    perform public.search_club_members(club, 'anything', 'student_id');
    raise exception 'Ordinary member could search private Student IDs';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.remove_club_member(club, second_member_id);
    raise exception 'Ordinary member could remove a member';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.lift_club_rejoin_restriction(club, second_member_id);
    raise exception 'Ordinary member could manage restrictions';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.club_officer_appointments;
    raise exception 'Ordinary member could read officer permission settings';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', guest_id::text, true);
  begin
    perform public.get_club_member_directory(club);
    raise exception 'Unrelated student could read the directory';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', poster_id::text, true);
  begin
    perform public.issue_club_membership_invitation(club, guest_id, 'join');
    raise exception 'Poster was allowed to issue an invitation';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.set_club_officer_permissions(club, poster, true, true);
    raise exception 'Officer could change own permissions';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', inviter_id::text, true);
  assert public.respond_to_club_officer_appointment(inviter, 'accept') = 'accepted';
  assert (select manage_invitations and not manage_members from public.get_my_club_officer_permissions(club));
  assert (select membership_status = 'not_eligible' and purpose is null
    from public.get_club_invitation_eligibility(club, leader_id));
  begin
    perform public.nominate_club_leader(club, revision, nominee_id, 'Test', 'Test authorization');
    raise exception 'Officer could nominate a leader';
  exception when insufficient_privilege then null;
  end;
  offer := public.issue_club_membership_invitation(club, guest_id, 'join', null);

  perform set_config('request.jwt.claim.sub', manager_id::text, true);
  assert public.respond_to_club_officer_appointment(manager, 'accept') = 'accepted';
  assert (select manage_invitations and manage_members from public.get_my_club_officer_permissions(club));
  assert (select not can_cancel and issuer_name is not null
    from public.get_club_pending_invitation_offers_with_issuer(club, 20, 0) where invitation_id = offer);
  begin
    perform public.cancel_club_membership_invitation(offer, 'Ownership check');
    raise exception 'Officer cancelled another officer invitation';
  exception when insufficient_privilege then null;
  end;
  own_offer := public.issue_club_membership_invitation(club, other_guest_id, 'join');
  assert public.cancel_club_membership_invitation(own_offer, 'Own invitation') = 'cancelled';

  begin
    perform public.remove_club_member(club, inviter_id);
    raise exception 'Officer removed another officer';
  exception when sqlstate 'PT422' then null;
  end;
  begin
    perform public.remove_club_member(club, leader_id);
    raise exception 'Officer removed the leader';
  exception when sqlstate 'PT422' then null;
  end;
  perform public.remove_club_member(club, member_id);
  assert (select can_lift and imposed_by_name is not null
    from public.get_club_rejoin_restrictions_with_actor(club, 20, 0) where student_uuid = member_id);
  perform public.lift_club_rejoin_restriction(club, member_id);

  perform set_config('request.jwt.claim.sub', leader_id::text, true);
  perform public.remove_club_member(club, second_member_id);
  perform set_config('request.jwt.claim.sub', manager_id::text, true);
  assert (select not can_lift from public.get_club_rejoin_restrictions_with_actor(club, 20, 0)
    where student_uuid = second_member_id);
  begin
    perform public.lift_club_rejoin_restriction(club, second_member_id);
    raise exception 'Officer lifted a restriction imposed by another actor';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', guest_id::text, true);
  assert (select invitation_status = 'accepted' from public.respond_to_club_membership_invitation(offer, 'accept'));
  perform set_config('request.jwt.claim.sub', inviter_id::text, true);
  offer := public.issue_club_membership_invitation(club, other_guest_id, 'join');
  perform set_config('request.jwt.claim.sub', leader_id::text, true);
  assert public.cancel_club_membership_invitation(offer, 'Leader override') = 'cancelled';
  perform public.lift_club_rejoin_restriction(club, second_member_id);

  perform set_config('request.jwt.claim.sub', inviter_id::text, true);
  offer := public.issue_club_membership_invitation(club, other_guest_id, 'join');
  perform set_config('request.jwt.claim.sub', leader_id::text, true);
  perform public.set_club_officer_permissions(club, inviter, false, false);
  perform set_config('request.jwt.claim.sub', inviter_id::text, true);
  assert (select can_post and not manage_invitations from public.get_my_club_officer_permissions(club));
  perform set_config('request.jwt.claim.sub', other_guest_id::text, true);
  assert (select status = 'cancelled' from public.club_membership_invitations where id = offer);

  perform set_config('request.jwt.claim.sub', leader_id::text, true);
  perform public.dismiss_club_officer(club, inviter);
  perform set_config('request.jwt.claim.sub', inviter_id::text, true);
  assert not (select can_post from public.get_my_club_officer_permissions(club));
  perform set_config('request.jwt.claim.sub', leader_id::text, true);
  -- A system membership ending has no authenticated actor. Its officer audit
  -- and cancellation must record that without inventing a student actor.
  inviter := public.appoint_club_officer(club, inviter_id, 'System fixture', true, false);
  perform set_config('request.jwt.claim.sub', inviter_id::text, true);
  perform public.respond_to_club_officer_appointment(inviter, 'accept');
  offer := public.issue_club_membership_invitation(club, other_guest_id, 'join');
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform 1 from public.clubs where id = club for update;
  update public.club_membership_terms
  set ended_at = clock_timestamp(), end_reason = 'removed'
  where club_id = club and student_id = inviter_id and ended_at is null;
  assert (select status = 'dismissed' from public.club_officer_appointments where id = inviter);
  assert exists (select 1 from public.club_officer_appointment_audit
    where appointment_id = inviter and event_type = 'membership_ended' and actor_id is null);
  assert (select status = 'cancelled' and cancelled_by is null and cancelled_by_system
    from public.club_membership_invitations where id = offer);
  perform set_config('request.jwt.claim.sub', leader_id::text, true);
  set local role authenticated;
  guest_appointment := public.appoint_club_officer(club, guest_id, 'Renewal fixture', true, false);
  perform set_config('request.jwt.claim.sub', guest_id::text, true);
  perform public.respond_to_club_officer_appointment(guest_appointment, 'accept');
  own_offer := public.issue_club_membership_invitation(club, other_guest_id, 'join');
  perform set_config('request.jwt.claim.sub', leader_id::text, true);
  renewal_offer := public.issue_club_membership_invitation(club, guest_id, 'renew');
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform 1 from public.clubs where id = club for update;
  update public.club_membership_terms
  set ended_at = clock_timestamp(), end_reason = 'left'
  where club_id = club and student_id = guest_id and ended_at is null;
  assert (select status = 'dismissed' from public.club_officer_appointments where id = guest_appointment);
  assert (select count(*) = 2 from public.club_membership_invitations
    where id in (own_offer, renewal_offer) and status = 'cancelled' and cancelled_by_system);
  perform set_config('request.jwt.claim.sub', leader_id::text, true);
  set local role authenticated;
  perform public.remove_club_member(club, poster_id);
  perform set_config('request.jwt.claim.sub', poster_id::text, true);
  assert (select status = 'dismissed' from public.get_my_club_officer_appointments() where appointment_id = poster);

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  nomination := public.nominate_club_leader(club, revision, nominee_id, 'Test', 'Test authorization');
  perform set_config('request.jwt.claim.sub', manager_id::text, true);
  assert not (select can_post or manage_invitations or manage_members from public.get_my_club_officer_permissions(club));
  -- Read-only access survives a vacancy for members with valid terms.
  assert (select count(*) > 0 from public.get_club_member_directory(club));
  perform set_config('request.jwt.claim.sub', nominee_id::text, true);
  assert public.respond_to_club_leadership_invitation(nomination, 'accept') = 'accepted';
  perform set_config('request.jwt.claim.sub', manager_id::text, true);
  assert (select manage_members from public.get_my_club_officer_permissions(club));

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform public.change_club_status(club, 'active', 'suspended', 'Test', 'Suspended');
  perform set_config('request.jwt.claim.sub', manager_id::text, true);
  assert not (select manage_members from public.get_my_club_officer_permissions(club));
  begin
    perform public.get_club_member_directory(club);
    raise exception 'Suspended club directory was readable';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform public.change_club_status(club, 'suspended', 'active', 'Test', null);
  reset role;
  update public.club_membership_terms
  set expires_at = clock_timestamp() - interval '1 day',
      started_at = clock_timestamp() - interval '2 days'
  where club_id = club and student_id = manager_id;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', manager_id::text, true);
  assert not (select can_post or manage_members from public.get_my_club_officer_permissions(club));
  begin
    perform public.get_club_member_directory(club);
    raise exception 'Expired member could read the directory';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform public.change_club_status(club, 'active', 'archived', 'Test', 'Archived');
  perform set_config('request.jwt.claim.sub', nominee_id::text, true);
  assert not (select manage_members from public.get_my_club_officer_permissions(club));
  reset role;
end;
$$;

rollback;
