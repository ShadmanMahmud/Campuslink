-- Isolated test database only. Run as its owner after all migrations.
-- Fixtures and every tested write are rolled back.
begin;

create function pg_temp.reject_club_post_audit()
returns trigger language plpgsql as $$
begin
  if current_setting('campuslink.test_fail_post_audit', true) = 'on' then
    raise exception 'Posts regression audit failure';
  end if;
  return new;
end;
$$;
create trigger posts_regression_audit_failure
  before insert on public.club_post_audit
  for each row execute function pg_temp.reject_club_post_audit();

do $$
declare
  admin_id uuid := gen_random_uuid();
  leader_id uuid := gen_random_uuid();
  basic_id uuid := gen_random_uuid();
  inviter_id uuid := gen_random_uuid();
  manager_id uuid := gen_random_uuid();
  member_id uuid := gen_random_uuid();
  reader_id uuid := gen_random_uuid();
  outsider_id uuid := gen_random_uuid();
  unverified_id uuid := gen_random_uuid();
  nominee_id uuid := gen_random_uuid();
  other_leader_id uuid := gen_random_uuid();
  fixture_user uuid;
  app uuid;
  club uuid;
  other_club uuid;
  basic_appointment uuid;
  inviter_appointment uuid;
  manager_appointment uuid;
  public_post uuid;
  club_post uuid;
  officer_post uuid;
  leader_post uuid;
  inviter_post uuid;
  manager_post uuid;
  other_post uuid;
  disposable_post uuid;
  comment_one uuid;
  comment_two uuid;
  comment_three uuid;
  officer_comment uuid;
  nomination uuid;
  revision uuid;
  new_version bigint;
  privacy_post uuid;
  privacy_comment uuid;
  original_visibility text;
  broader_visibility text;
  audit_count bigint;
  filter_posts uuid[];
  filter_post uuid;
begin
  foreach fixture_user in array array[admin_id, leader_id, basic_id, inviter_id, manager_id,
    member_id, reader_id, outsider_id, unverified_id, nominee_id, other_leader_id]
  loop
    insert into auth.users(id, email, email_confirmed_at)
    values (fixture_user, fixture_user::text || '@sd.taylors.edu.my',
      case when fixture_user <> unverified_id then clock_timestamp() end);
    insert into public.profiles(id, full_name)
    values (fixture_user, 'Posts fixture student');
  end loop;
  insert into campuslink_private.platform_administrators(user_id) values (admin_id);
  insert into public.club_applications(applicant_id, name, description, status, reviewed_by, reviewed_at)
  values (leader_id, 'Posts club', 'Posts regression fixture.', 'approved', admin_id, clock_timestamp())
  returning id into app;
  insert into public.clubs(application_id, leader_id, name, description)
  values (app, leader_id, 'Posts club', 'Posts regression fixture.')
  returning id, leadership_revision into club, revision;
  insert into public.club_applications(applicant_id, name, description, status, reviewed_by, reviewed_at)
  values (other_leader_id, 'Other posts club', 'Cross-club fixture.', 'approved', admin_id, clock_timestamp())
  returning id into app;
  insert into public.clubs(application_id, leader_id, name, description)
  values (app, other_leader_id, 'Other posts club', 'Cross-club fixture.') returning id into other_club;
  insert into public.club_membership_terms(club_id, student_id, started_at)
  select club, student, statement_timestamp() - interval '2 days'
  from unnest(array[basic_id, inviter_id, manager_id, member_id, reader_id]) as student;

  perform set_config('request.jwt.claim.sub', leader_id::text, true);
  set local role authenticated;
  basic_appointment := public.appoint_club_officer(club, basic_id, 'Editor', false, false);
  inviter_appointment := public.appoint_club_officer(club, inviter_id, 'Secretary', true, false);
  manager_appointment := public.appoint_club_officer(club, manager_id, 'Treasurer', false, true);
  leader_post := public.create_club_post(club, 'Leader post', 'Leader body', 'public');
  perform set_config('campuslink.test_fail_post_audit', 'on', true);
  begin
    perform public.create_club_post(club, 'Must roll back', 'Rollback fixture', 'public');
    raise exception 'Audit failure did not roll back creation';
  exception when raise_exception then
    if sqlerrm <> 'Posts regression audit failure' then raise; end if;
  end;
  perform set_config('campuslink.test_fail_post_audit', 'off', true);
  assert not exists (select 1 from public.get_club_posts_feed(club) where title = 'Must roll back');
  begin
    perform public.create_club_post(club, 'Invalid', 'Body', 'private');
    raise exception 'Invalid visibility was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.create_club_post(club, 'Invalid', repeat('x', 10001), 'public');
    raise exception 'Oversized body was accepted';
  exception when invalid_parameter_value then null;
  end;

  perform set_config('request.jwt.claim.sub', basic_id::text, true);
  perform public.respond_to_club_officer_appointment(basic_appointment, 'accept');
  public_post := public.create_club_post(club, 'Basic public', 'Public body', 'public');
  club_post := public.create_club_post(club, 'Basic club', 'Club body', 'club');
  officer_post := public.create_club_post(club, 'Basic officers', 'Officers body', 'officers');
  new_version := public.edit_club_post(public_post, 1, 'Edited public', 'Edited body', 'club');
  assert new_version = 2;
  assert not exists (select 1 from public.get_public_club_posts() where post_id = public_post);
  perform public.edit_club_post(public_post, 2, 'Edited public', 'Edited body', 'public');
  begin
    perform public.edit_club_post(public_post, 1, 'Stale', 'Body', 'public');
    raise exception 'Stale edit was accepted';
  exception when sqlstate 'PT409' then null;
  end;
  assert (select is_edited and version = 3 from public.get_club_post(public_post));
  officer_comment := public.comment_on_club_post(officer_post, 'An officer discussion');
  assert (select can_edit and can_delete and can_engage from public.get_club_post_actions(array[officer_post]));
  assert (select can_delete from public.get_club_comment_actions(array[officer_comment]));

  -- All three broadening transitions, including retained soft-deleted comments.
  foreach original_visibility in array array['officers', 'club'] loop
    privacy_post := public.create_club_post(club, 'Audience regression', 'Original body', original_visibility);
    privacy_comment := public.comment_on_club_post(privacy_post, 'Confidential discussion');
    reset role;
    select count(*) into audit_count from public.club_post_audit where post_id = privacy_post;
    set local role authenticated;
    foreach broader_visibility in array array['club', 'public'] loop
      if original_visibility = 'club' and broader_visibility = 'club' then continue; end if;
      begin
        perform public.edit_club_post(privacy_post, 1, 'Must not change', 'Must not change', broader_visibility);
        raise exception 'Comment audience was broadened';
      exception when sqlstate 'PT422' then null;
      end;
      assert (select visibility = original_visibility and version = 1 and body = 'Original body'
        from public.get_club_post(privacy_post));
    end loop;
    reset role;
    assert (select count(*) = audit_count from public.club_post_audit where post_id = privacy_post);
    set local role authenticated;
    -- Text-only edits and narrowing remain allowed.
    perform public.edit_club_post(privacy_post, 1, 'Text edit', 'Revised body', original_visibility);
    if original_visibility = 'club' then
      perform public.edit_club_post(privacy_post, 2, 'Narrowed', 'Revised body', 'officers');
    end if;
    perform public.delete_club_post_comment(privacy_comment);
    select version into new_version from public.get_club_post(privacy_post);
    begin
      perform public.edit_club_post(privacy_post, new_version, 'Deleted comment bypass', 'Body', 'public');
      raise exception 'Soft-deleted comment permitted broadening';
    exception when sqlstate 'PT422' then null;
    end;
    perform public.delete_club_post(privacy_post);
  end loop;
  -- If broadening commits first, subsequent comments use the new audience.
  privacy_post := public.create_club_post(club, 'Before comments', 'Body', 'officers');
  perform public.edit_club_post(privacy_post, 1, 'Before comments', 'Body', 'club');
  perform public.edit_club_post(privacy_post, 2, 'Before comments', 'Body', 'public');
  perform public.comment_on_club_post(privacy_post, 'Posted under the public audience');
  perform public.delete_club_post(privacy_post);

  perform set_config('request.jwt.claim.sub', inviter_id::text, true);
  perform public.respond_to_club_officer_appointment(inviter_appointment, 'accept');
  inviter_post := public.create_club_post(club, 'Inviter public', 'Inviter body', 'public');
  assert exists (select 1 from public.get_club_post(officer_post));
  begin
    perform public.edit_club_post(public_post, 3, 'Another author', 'Body', 'public');
    raise exception 'Officer edited another author post';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.delete_club_post(public_post);
    raise exception 'Officer deleted another author post';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.delete_club_post_comment(officer_comment);
    raise exception 'Officer moderated another officer discussion';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', manager_id::text, true);
  perform public.respond_to_club_officer_appointment(manager_appointment, 'accept');
  manager_post := public.create_club_post(club, 'Manager public', 'Manager body', 'public');
  assert exists (select 1 from public.get_club_posts_feed(club) where post_id = officer_post);

  assert public.get_my_club_post_tools(club);
  perform set_config('request.jwt.claim.sub', basic_id::text, true);
  assert (select count(*) = 4 from public.get_club_post_authors(club));
  assert exists (select 1 from public.search_club_posts_feed(club, '  BASIC OFFICERS  ') where post_id = officer_post);
  filter_posts := array[
    public.create_club_post(club, 'Filter sample First %_', 'Body', 'club'),
    public.create_club_post(club, 'Filter sample Second %_', 'Body', 'club'),
    public.create_club_post(club, 'Filter sample Third %_', 'Body', 'club')
  ];
  -- Deterministic dates also verify posts predating the current appointment.
  reset role;
  update public.club_posts as post
  set created_at = statement_timestamp() - interval '1 day' + fixture.ordinality * interval '1 second'
  from unnest(filter_posts) with ordinality as fixture(id, ordinality)
  where post.id = fixture.id;
  set local role authenticated;
  assert (select post_id = filter_posts[3] from public.search_club_posts_feed(club, 'FILTER SAMPLE', false, basic_id, 1, 0));
  assert (select post_id = filter_posts[2] from public.search_club_posts_feed(club, 'filter sample', false, basic_id, 1, 1));
  assert (select post_id = filter_posts[1] from public.search_club_posts_feed(club, 'filter sample', true, basic_id, 1, 0));
  assert (select post_id = filter_posts[3] from public.search_club_posts_feed(club, 'filter sample', true, basic_id, 1, 2));
  assert (select count(*) = 3 from public.search_club_posts_feed(club, '%_', false, basic_id));
  assert not exists (select 1 from public.search_club_posts_feed(club, 'Filter sample', false, leader_id));
  foreach filter_post in array filter_posts loop perform public.delete_club_post(filter_post); end loop;

  perform set_config('request.jwt.claim.sub', member_id::text, true);
  assert not exists (select 1 from public.get_my_club_authored_posts(club));
  assert not public.get_my_club_post_tools(club);
  assert (select count(*) = 4 from public.get_club_post_authors(club));
  assert exists (select 1 from public.search_club_posts_feed(club, 'BASIC', false, basic_id) where post_id = club_post);
  assert not exists (select 1 from public.search_club_posts_feed(club, 'BASIC OFFICERS', false, basic_id));
  assert (select not can_edit and not can_delete and can_engage from public.get_club_post_actions(array[public_post]));
  assert not exists (select 1 from public.get_club_post_actions(array[officer_post]));
  assert not exists (select 1 from public.get_club_comment_actions(array[officer_comment]));
  assert exists (select 1 from public.get_club_post(public_post));
  assert exists (select 1 from public.get_club_post(club_post));
  assert not exists (select 1 from public.get_club_post(officer_post));
  assert not exists (select 1 from public.get_club_post_comments(officer_post));
  assert not exists (select 1 from public.get_club_post_engagement(officer_post));
  begin
    perform public.create_club_post(club, 'Member post', 'Body', 'public');
    raise exception 'Regular member published';
  exception when insufficient_privilege then null;
  end;
  assert public.like_club_post(public_post);
  assert not public.like_club_post(public_post);
  assert (select like_count = 1 and liked_by_me from public.get_club_post_engagement(public_post));
  assert public.unlike_club_post(public_post);
  assert not public.unlike_club_post(public_post);
  assert public.like_club_post(club_post);
  comment_one := public.comment_on_club_post(public_post, 'Member comment');
  comment_two := public.comment_on_club_post(public_post, 'Another member comment');
  assert (select count(*) = 1 from public.get_club_post_comments(public_post, 1, 0));
  assert (select count(*) = 1 from public.get_club_post_comments(public_post, 1, 1));
  assert (select comment_id from public.get_club_post_comments(public_post, 1, 0))
    is distinct from (select comment_id from public.get_club_post_comments(public_post, 1, 1));
  perform set_config('campuslink.test_fail_post_audit', 'on', true);
  begin
    perform public.delete_club_post_comment(comment_one);
    raise exception 'Audit failure did not roll back comment moderation';
  exception when raise_exception then
    if sqlerrm <> 'Posts regression audit failure' then raise; end if;
  end;
  perform set_config('campuslink.test_fail_post_audit', 'off', true);
  assert exists (select 1 from public.get_club_post_comments(public_post) where comment_id = comment_one);
  begin
    perform public.like_club_post(officer_post);
    raise exception 'Regular member liked officer post';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.comment_on_club_post(officer_post, 'Forbidden');
    raise exception 'Regular member commented on officer post';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.comment_on_club_post(public_post, repeat('x', 2001));
    raise exception 'Oversized comment was accepted';
  exception when invalid_parameter_value then null;
  end;

  perform set_config('request.jwt.claim.sub', outsider_id::text, true);
  assert not public.get_my_club_post_tools(club);
  assert (select count(*) = 1 and bool_and(author_id = leader_id) from public.get_club_post_authors(club));
  assert not exists (select 1 from public.search_club_posts_feed(club, 'BASIC OFFICERS'));
  assert not exists (select 1 from public.search_club_posts_feed(club, '', false, basic_id));
  assert exists (select 1 from public.search_club_posts_feed(club, '', false, leader_id) where post_id = leader_post);
  assert exists (select 1 from public.get_club_post(public_post));
  assert not exists (select 1 from public.get_club_post(club_post));
  assert not exists (select 1 from public.get_club_post(officer_post));
  assert not exists (select 1 from public.get_club_posts_feed(club) where visibility <> 'public');
  assert not exists (select 1 from public.get_public_club_posts(50, 0) where visibility <> 'public');
  assert (select count(*) = 1 from public.get_public_club_posts(1, 1));
  assert public.like_club_post(public_post);
  comment_three := public.comment_on_club_post(public_post, 'Nonmember public comment');
  begin
    perform public.delete_club_post_comment(comment_one);
    raise exception 'Unrelated student moderated a comment';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.create_club_post(club, 'Outsider', 'Body', 'public');
    raise exception 'Nonmember published';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.club_posts;
    raise exception 'Direct post reads were allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.club_post_likes;
    raise exception 'Direct engagement reads were allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.club_post_comments;
    raise exception 'Direct comment reads were allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.club_post_audit;
    raise exception 'Direct audit reads were allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.club_posts(club_id, author_id, title, body, visibility)
    values (club, leader_id, 'Spoofed author', 'Body', 'public');
    raise exception 'Direct spoofed post insert was allowed';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', unverified_id::text, true);
  assert not exists (select 1 from public.get_public_club_posts());
  assert not exists (select 1 from public.get_club_post(public_post));
  begin
    perform public.like_club_post(public_post);
    raise exception 'Unverified account engaged';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', other_leader_id::text, true);
  other_post := public.create_club_post(other_club, 'Other private', 'Other body', 'officers');
  begin
    perform public.delete_club_post(public_post);
    raise exception 'Other club leader moderated this club';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', leader_id::text, true);
  assert not exists (select 1 from public.get_club_post(other_post));
  perform set_config('campuslink.test_fail_post_audit', 'on', true);
  begin
    perform public.edit_club_post(leader_post, 1, 'Must roll back', 'Edited rollback', 'officers');
    raise exception 'Audit failure did not roll back editing';
  exception when raise_exception then
    if sqlerrm <> 'Posts regression audit failure' then raise; end if;
  end;
  begin
    perform public.delete_club_post(leader_post);
    raise exception 'Audit failure did not roll back deletion';
  exception when raise_exception then
    if sqlerrm <> 'Posts regression audit failure' then raise; end if;
  end;
  perform set_config('campuslink.test_fail_post_audit', 'off', true);
  assert (select version = 1 and title = 'Leader post' from public.get_club_post(leader_post));
  perform public.edit_club_post(inviter_post, 1, 'Leader edited', 'Leader edit body', 'public');
  assert public.delete_club_post_comment(comment_two);
  assert public.delete_club_post(manager_post);

  -- An officer losing invitation-management permission retains posting authority.
  perform public.set_club_officer_permissions(club, inviter_appointment, false, false);
  perform set_config('request.jwt.claim.sub', inviter_id::text, true);
  disposable_post := public.create_club_post(club, 'Still an officer', 'Posting remains available', 'public');
  assert public.delete_club_post(disposable_post);

  -- Ordinary membership expiry removes private reads immediately.
  reset role;
  update public.club_membership_terms
  set expires_at = statement_timestamp() - interval '1 day'
  where club_id = club and student_id = member_id;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', member_id::text, true);
  assert not exists (select 1 from public.get_club_post(club_post));
  assert not exists (select 1 from public.get_club_post_engagement(club_post));
  assert public.unlike_club_post(club_post);
  assert public.delete_club_post_comment(comment_one);

  -- Officers keep read-only access to private discussions while leaderless.
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  nomination := public.nominate_club_leader(club, revision, nominee_id, 'Posts test', 'External authorization');
  perform set_config('request.jwt.claim.sub', outsider_id::text, true);
  assert not exists (select 1 from public.get_club_post_authors(club));
  assert exists (select 1 from public.search_club_posts_feed(club) where post_id = public_post);
  perform set_config('request.jwt.claim.sub', reader_id::text, true);
  assert exists (select 1 from public.get_club_post(club_post));
  assert (select can_edit is false and can_delete is false and can_engage is true
    from public.get_club_post_actions(array[public_post]));
  assert not exists (select 1 from public.get_club_comment_actions(array[officer_comment]));
  -- Public comment permissions must be false, not NULL, with no leader.
  assert (select can_delete is false from public.get_club_comment_actions(array[comment_three]));
  assert public.like_club_post(club_post);
  perform public.comment_on_club_post(club_post, 'Ordinary member during vacancy');
  perform set_config('request.jwt.claim.sub', basic_id::text, true);
  assert exists (select 1 from public.get_club_post(officer_post));
  assert (select count(*) = 3 from public.get_club_post_authors(club));
  assert exists (select 1 from public.search_club_posts_feed(club, 'officers') where post_id = officer_post);
  assert exists (select 1 from public.get_club_post_comments(officer_post));
  assert exists (select 1 from public.get_club_post_engagement(officer_post));
  begin
    perform public.create_club_post(club, 'Vacancy', 'Body', 'public');
    raise exception 'Officer published during vacancy';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.edit_club_post(public_post, 3, 'Vacancy', 'Body', 'public');
    raise exception 'Officer edited during vacancy';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.like_club_post(officer_post);
    raise exception 'Officer liked leadership-only content during vacancy';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.comment_on_club_post(officer_post, 'Forbidden vacancy comment');
    raise exception 'Officer commented on leadership-only content during vacancy';
  exception when insufficient_privilege then null;
  end;
  assert public.like_club_post(public_post);
  perform set_config('request.jwt.claim.sub', nominee_id::text, true);
  assert public.respond_to_club_leadership_invitation(nomination, 'accept') = 'accepted';
  perform set_config('request.jwt.claim.sub', basic_id::text, true);
  assert public.like_club_post(officer_post);
  disposable_post := public.create_club_post(club, 'Leadership restored', 'Body', 'club');
  assert public.delete_club_post(disposable_post);

  -- Inactive clubs retain audience reads but do not accept new engagement.
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform public.change_club_status(club, 'active', 'suspended', 'Test', 'Test notice');
  perform set_config('request.jwt.claim.sub', reader_id::text, true);
  assert not exists (select 1 from public.get_club_post_authors(club));
  assert exists (select 1 from public.search_club_posts_feed(club, 'BASIC CLUB') where post_id = club_post);
  assert exists (select 1 from public.get_club_post(club_post));
  begin
    perform public.comment_on_club_post(club_post, 'Inactive member comment');
    raise exception 'Inactive club accepted Club-only engagement';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', basic_id::text, true);
  assert exists (select 1 from public.get_club_post(officer_post));
  begin
    perform public.like_club_post(officer_post);
    raise exception 'Suspended club accepted engagement';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.edit_club_post(public_post, 3, 'Suspended', 'Body', 'public');
    raise exception 'Suspended club accepted edits';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', outsider_id::text, true);
  assert exists (select 1 from public.get_club_post(public_post));
  assert not exists (select 1 from public.get_public_club_posts(50, 0) where club_id = club);
  begin
    perform public.comment_on_club_post(public_post, 'Suspended public comment');
    raise exception 'Suspended club accepted a public comment';
  exception when insufficient_privilege then null;
  end;
  assert public.delete_club_post_comment(comment_three);
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform public.change_club_status(club, 'suspended', 'active', 'Test', null);

  -- Dismissed authors lose edits and private reads, but retain deletion and moderation.
  perform set_config('request.jwt.claim.sub', nominee_id::text, true);
  comment_three := public.comment_on_club_post(public_post, 'New leader comment');
  perform public.dismiss_club_officer(club, basic_appointment);
  perform public.edit_club_post(officer_post, 1, 'Confidential updated officer title', 'New confidential body', 'officers');
  perform set_config('request.jwt.claim.sub', basic_id::text, true);
  assert not exists (select 1 from public.get_club_post(officer_post));
  assert exists (select 1 from public.get_my_club_authored_posts(club) where post_id = officer_post);
  assert public.get_my_club_post_tools(club);
  assert not exists (select 1 from public.get_club_post_authors(club) where author_id = basic_id);
  assert exists (select 1 from public.search_club_posts_feed(club) where post_id = public_post);
  assert (select title = 'Your previous club post' and visibility is null
    from public.get_my_club_authored_posts(club) where post_id = officer_post);
  assert (select title = 'Edited public' and visibility = 'public'
    from public.get_my_club_authored_posts(club) where post_id = public_post);
  assert not exists (select 1 from public.get_my_club_authored_posts(club) where post_id = leader_post);
  assert (select not can_edit and can_delete from public.get_club_post_actions(array[public_post]));
  begin
    perform public.edit_club_post(public_post, 3, 'Former officer', 'Body', 'public');
    raise exception 'Former officer edited';
  exception when insufficient_privilege then null;
  end;
  assert public.delete_club_post_comment(comment_three);
  perform public.leave_club(club);
  -- This DO block is one statement; emulate a later request observing the departure.
  reset role;
  update public.club_membership_terms set ended_at = statement_timestamp()
  where club_id = club and student_id = basic_id and ended_at is not null;
  set local role authenticated;
  assert (select title = 'Your previous club post' and visibility is null
    from public.get_my_club_authored_posts(club) where post_id = club_post);
  assert public.delete_club_post(club_post);
  assert public.delete_club_post(officer_post);
  assert not exists (select 1 from public.get_club_post_comments(officer_post));
  assert not exists (select 1 from public.get_club_post_engagement(officer_post));
  assert not public.delete_club_post(officer_post);
  begin
    perform public.like_club_post(officer_post);
    raise exception 'Deleted post accepted a like';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.comment_on_club_post(officer_post, 'Deleted parent');
    raise exception 'Deleted post accepted a comment';
  exception when insufficient_privilege then null;
  end;

  -- Revocation wins if it commits before a new write; earlier committed posts survive.
  perform set_config('request.jwt.claim.sub', nominee_id::text, true);
  perform public.dismiss_club_officer(club, inviter_appointment);
  perform set_config('request.jwt.claim.sub', inviter_id::text, true);
  begin
    perform public.create_club_post(club, 'Revoked', 'Body', 'public');
    raise exception 'Revoked officer published';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', manager_id::text, true);
  disposable_post := public.create_club_post(club, 'Membership expires', 'Private discussion', 'officers');
  reset role;
  update public.club_membership_terms
  set expires_at = statement_timestamp() - interval '1 day'
  where club_id = club and student_id = manager_id;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', manager_id::text, true);
  assert not exists (select 1 from public.get_club_post(disposable_post));
  begin
    perform public.edit_club_post(disposable_post, 1, 'Expired author', 'Body', 'public');
    raise exception 'Officer with expired membership edited';
  exception when insufficient_privilege then null;
  end;
  assert public.delete_club_post(disposable_post);

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform public.change_club_status(club, 'active', 'archived', 'Test', 'Test notice');
  perform set_config('request.jwt.claim.sub', nominee_id::text, true);
  assert not exists (select 1 from public.get_club_post_authors(club));
  assert public.get_my_club_post_tools(club);
  assert exists (select 1 from public.search_club_posts_feed(club, 'Edited public') where post_id = public_post);
  assert public.delete_club_post(leader_post);
  perform set_config('request.jwt.claim.sub', basic_id::text, true);
  assert public.delete_club_post(public_post);

  reset role;
  assert exists (select 1 from public.club_post_audit where post_id = public_post and action = 'visibility_changed');
  assert exists (select 1 from public.club_post_audit where post_id = public_post and action = 'edited'
    and before_data->>'version' = '1' and after_data->>'version' = '2');
  assert exists (select 1 from public.club_post_audit where comment_id = comment_three and action = 'comment_deleted');
  assert (select author_id = basic_id and club_id = club and is_deleted from public.club_posts where id = public_post);
  assert (select count(*) = count(distinct (post_id, student_id)) from public.club_post_likes);
  delete from public.profiles where id = inviter_id;
  delete from auth.users where id = inviter_id;
  assert (select author_id = inviter_id from public.club_posts where id = inviter_post);
  perform set_config('request.jwt.claim.sub', outsider_id::text, true);
  set local role authenticated;
  assert (select author_name = 'Posts fixture student' from public.get_club_post(inviter_post));
  reset role;
  set local role anon;
  begin
    perform public.get_public_club_posts();
    raise exception 'Anonymous RPC access was allowed';
  exception when insufficient_privilege then null;
  end;
  reset role;
end;
$$;

rollback;
