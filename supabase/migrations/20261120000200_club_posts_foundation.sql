begin;

set local lock_timeout = '5s';

create table public.club_posts (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id),
  -- Historical identities survive Auth and profile deletion.
  author_id uuid not null,
  author_name_snapshot text,
  title text not null check (char_length(title) between 1 and 160 and title ~ '[^[:space:]]'),
  body text not null check (char_length(body) between 1 and 10000 and body ~ '[^[:space:]]'),
  visibility text not null check (visibility in ('public', 'club', 'officers')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  is_edited boolean not null default false,
  version bigint not null default 1 check (version > 0),
  is_deleted boolean not null default false,
  deleted_at timestamptz,
  deleted_by uuid,
  check (updated_at >= created_at),
  check (
    (not is_deleted and deleted_at is null and deleted_by is null)
    or (is_deleted and deleted_at is not null and deleted_by is not null and deleted_at >= created_at)
  )
);

create index club_posts_club_feed on public.club_posts(club_id, created_at desc, id desc)
  where not is_deleted;
create index club_posts_public_feed on public.club_posts(created_at desc, id desc)
  where not is_deleted and visibility = 'public';

create table public.club_post_likes (
  post_id uuid not null references public.club_posts(id),
  student_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (post_id, student_id)
);

create table public.club_post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.club_posts(id),
  author_id uuid not null,
  author_name_snapshot text,
  body text not null check (char_length(body) between 1 and 2000 and body ~ '[^[:space:]]'),
  created_at timestamptz not null default clock_timestamp(),
  is_deleted boolean not null default false,
  deleted_at timestamptz,
  deleted_by uuid,
  check (
    (not is_deleted and deleted_at is null and deleted_by is null)
    or (is_deleted and deleted_at is not null and deleted_by is not null and deleted_at >= created_at)
  ),
  unique (id, post_id)
);

create index club_post_comments_feed on public.club_post_comments(post_id, created_at desc, id desc)
  where not is_deleted;

create table public.club_post_audit (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.club_posts(id),
  comment_id uuid,
  actor_id uuid not null,
  action text not null check (action in ('created', 'edited', 'visibility_changed', 'post_deleted', 'comment_deleted')),
  recorded_at timestamptz not null default clock_timestamp(),
  before_data jsonb,
  after_data jsonb,
  foreign key (comment_id, post_id) references public.club_post_comments(id, post_id),
  check ((action = 'comment_deleted') = (comment_id is not null))
);

create index club_post_audit_history on public.club_post_audit(post_id, recorded_at desc, id desc);

alter table public.club_posts enable row level security;
alter table public.club_post_likes enable row level security;
alter table public.club_post_comments enable row level security;
alter table public.club_post_audit enable row level security;

-- RPC-only access. Audit content is available to the database owner for review.
revoke all on public.club_posts, public.club_post_likes, public.club_post_comments, public.club_post_audit
  from public, anon, authenticated, service_role;

-- This read helper deliberately ignores club status and leadership vacancies.
-- A valid member can still read when an active-club write helper would deny access.
create function campuslink_private.can_read_club_post_audience(
  p_club_id uuid, p_visibility text, p_actor uuid, p_at timestamptz
)
returns boolean
language sql stable security invoker set search_path = ''
as $$
  select campuslink_private.is_verified_student(p_actor) and exists (
    select 1 from public.clubs as club
    where club.id = p_club_id and (
      p_visibility = 'public'
      or (
        p_visibility in ('club', 'officers')
        and not exists (
          select 1 from public.club_rejoin_restrictions as restriction
          where restriction.club_id = club.id and restriction.student_id = p_actor
        )
        and (
          club.leader_id = p_actor
          or (p_visibility = 'club' and exists (
            select 1 from public.club_membership_terms as term
            where term.club_id = club.id and term.student_id = p_actor and term.started_at <= p_at
              and (term.ended_at is null or term.ended_at > p_at)
              and (term.expires_at is null or term.expires_at > p_at)
          ))
          or exists (
            select 1 from public.club_officer_appointments as officer
            where officer.club_id = club.id and officer.student_id = p_actor
              and officer.status = 'accepted'
              and campuslink_private.officer_membership_current(
                club.id, p_actor, officer.membership_term_id, p_at
              )
          )
        )
      )
    )
  );
$$;

create function campuslink_private.can_read_club_post(p_post_id uuid, p_actor uuid, p_at timestamptz)
returns boolean
language sql stable security invoker set search_path = ''
as $$
  select exists (
    select 1 from public.club_posts as post
    where post.id = p_post_id and not post.is_deleted
      and campuslink_private.can_read_club_post_audience(post.club_id, post.visibility, p_actor, p_at)
  );
$$;

-- All writes discover the club without locking, then lock club -> post.
-- Comment moderation adds a comment lock after the parent post lock.
create function campuslink_private.lock_club_post(p_post_id uuid)
returns public.club_posts
language plpgsql security invoker set search_path = ''
as $$
declare
  target_club uuid;
  locked_post public.club_posts%rowtype;
begin
  if not campuslink_private.is_verified_student() then
    raise exception using errcode = '42501', message = 'Post action access denied.';
  end if;
  select post.club_id into target_club from public.club_posts as post where post.id = p_post_id;
  if not found then
    raise exception using errcode = '42501', message = 'Post action access denied.';
  end if;
  perform campuslink_private.lock_club_for_membership(target_club, false, false);
  select post.* into strict locked_post from public.club_posts as post
  where post.id = p_post_id and post.club_id = target_club for update;
  if not campuslink_private.is_verified_student() then
    raise exception using errcode = '42501', message = 'Post action access denied.';
  end if;
  return locked_post;
end;
$$;

create function campuslink_private.can_engage_club_post(
  p_post public.club_posts, p_actor uuid, p_at timestamptz
)
returns boolean
language sql stable security invoker set search_path = ''
as $$
  select not p_post.is_deleted
    and campuslink_private.can_read_club_post_audience(p_post.club_id, p_post.visibility, p_actor, p_at)
    and exists (
      select 1 from public.clubs as club
      where club.id = p_post.club_id and club.status = 'active'
        and (p_post.visibility <> 'officers' or club.leader_id is not null)
    );
$$;

create function public.create_club_post(p_club_id uuid, p_title text, p_body text, p_visibility text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  post public.club_posts%rowtype;
  written_at timestamptz;
begin
  perform campuslink_private.lock_club_for_membership(p_club_id, false, true);
  written_at := clock_timestamp();
  if not campuslink_private.has_club_management_permission(p_club_id, actor, 'post_public', written_at) then
    raise exception using errcode = '42501', message = 'Club publishing access denied.';
  end if;
  if p_visibility is null or p_visibility not in ('public', 'club', 'officers')
    or p_title is null or char_length(btrim(p_title)) not between 1 and 160 or p_title !~ '[^[:space:]]'
    or p_body is null or char_length(p_body) not between 1 and 10000 or p_body !~ '[^[:space:]]' then
    raise exception using errcode = '22023', message = 'Provide valid visibility, a title of 1–160 characters and text of 1–10000 characters.';
  end if;
  insert into public.club_posts (
    club_id, author_id, author_name_snapshot, title, body, visibility, created_at, updated_at
  )
  values (
    p_club_id, actor, (select nullif(btrim(profile.full_name), '') from public.profiles as profile where profile.id = actor),
    btrim(p_title), p_body, p_visibility, written_at, written_at
  ) returning * into post;
  insert into public.club_post_audit(post_id, actor_id, action, recorded_at, after_data)
  values (post.id, actor, 'created', written_at,
    jsonb_build_object('title', post.title, 'body', post.body, 'visibility', post.visibility, 'version', post.version));
  return post.id;
end;
$$;

create function public.edit_club_post(
  p_post_id uuid, p_expected_version bigint, p_title text, p_body text, p_visibility text
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  post public.club_posts%rowtype;
  leader uuid;
  written_at timestamptz;
  before_value jsonb;
  after_value jsonb;
begin
  post := campuslink_private.lock_club_post(p_post_id);
  written_at := greatest(clock_timestamp(), post.updated_at + interval '1 microsecond');
  select club.leader_id into leader from public.clubs as club where club.id = post.club_id;
  if post.is_deleted or not campuslink_private.has_club_management_permission(
    post.club_id, actor, 'post_public', clock_timestamp()
  ) or (actor is distinct from leader and actor is distinct from post.author_id) then
    raise exception using errcode = '42501', message = 'Post editing access denied.';
  end if;
  if p_expected_version is distinct from post.version then
    raise exception using errcode = 'PT409', message = 'This post changed. Reload it before editing.';
  end if;
  if p_visibility is null or p_visibility not in ('public', 'club', 'officers')
    or p_title is null or char_length(btrim(p_title)) not between 1 and 160 or p_title !~ '[^[:space:]]'
    or p_body is null or char_length(p_body) not between 1 and 10000 or p_body !~ '[^[:space:]]' then
    raise exception using errcode = '22023', message = 'Provide valid visibility, a title of 1–160 characters and text of 1–10000 characters.';
  end if;
  -- The club and post locks are also held by comment creation/deletion.
  -- Include soft-deleted comments: moderation must not erase audience history.
  if ((post.visibility = 'officers' and p_visibility in ('club', 'public'))
      or (post.visibility = 'club' and p_visibility = 'public'))
    and exists (
      select 1 from public.club_post_comments as existing_comment
      where existing_comment.post_id = post.id
    ) then
    raise exception using errcode = 'PT422',
      message = 'A post with existing comments cannot be shared with a broader audience.';
  end if;
  before_value := jsonb_build_object('title', post.title, 'body', post.body, 'visibility', post.visibility, 'version', post.version);
  after_value := jsonb_build_object('title', btrim(p_title), 'body', p_body, 'visibility', p_visibility, 'version', post.version + 1);
  update public.club_posts
  set title = btrim(p_title), body = p_body, visibility = p_visibility,
      is_edited = true, updated_at = written_at, version = post.version + 1
  where id = post.id;
  insert into public.club_post_audit(post_id, actor_id, action, recorded_at, before_data, after_data)
  values (post.id, actor, 'edited', written_at, before_value, after_value);
  if p_visibility <> post.visibility then
    insert into public.club_post_audit(post_id, actor_id, action, recorded_at, before_data, after_data)
    values (post.id, actor, 'visibility_changed', written_at,
      jsonb_build_object('visibility', post.visibility), jsonb_build_object('visibility', p_visibility));
  end if;
  return post.version + 1;
end;
$$;

create function public.delete_club_post(p_post_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  post public.club_posts%rowtype;
  leader uuid;
  deleted_time timestamptz;
begin
  post := campuslink_private.lock_club_post(p_post_id);
  select club.leader_id into leader from public.clubs as club where club.id = post.club_id;
  if actor is distinct from post.author_id and actor is distinct from leader then
    raise exception using errcode = '42501', message = 'Post deletion access denied.';
  end if;
  if post.is_deleted then return false; end if;
  deleted_time := greatest(clock_timestamp(), post.updated_at);
  update public.club_posts
  set is_deleted = true, deleted_at = deleted_time, deleted_by = actor, updated_at = deleted_time,
      version = post.version + 1
  where id = post.id;
  insert into public.club_post_audit(post_id, actor_id, action, recorded_at)
  values (post.id, actor, 'post_deleted', deleted_time);
  return true;
end;
$$;

create function public.like_club_post(p_post_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  post public.club_posts%rowtype;
  affected integer;
begin
  post := campuslink_private.lock_club_post(p_post_id);
  if not campuslink_private.can_engage_club_post(post, auth.uid(), clock_timestamp()) then
    raise exception using errcode = '42501', message = 'Post engagement access denied.';
  end if;
  insert into public.club_post_likes(post_id, student_id) values (post.id, auth.uid())
  on conflict (post_id, student_id) do nothing;
  get diagnostics affected = row_count;
  return affected = 1;
end;
$$;

create function public.unlike_club_post(p_post_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  post public.club_posts%rowtype;
  affected integer;
begin
  post := campuslink_private.lock_club_post(p_post_id);
  -- A student can remove their own old like after losing audience access.
  -- No counts, content or other students' engagement are returned.
  if not campuslink_private.can_read_club_post(post.id, auth.uid(), clock_timestamp())
    and not exists (select 1 from public.club_post_likes where post_id = post.id and student_id = auth.uid()) then
    raise exception using errcode = '42501', message = 'Post engagement access denied.';
  end if;
  delete from public.club_post_likes where post_id = post.id and student_id = auth.uid();
  get diagnostics affected = row_count;
  return affected = 1;
end;
$$;

create function public.comment_on_club_post(p_post_id uuid, p_body text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  post public.club_posts%rowtype;
  comment_id uuid;
begin
  post := campuslink_private.lock_club_post(p_post_id);
  if not campuslink_private.can_engage_club_post(post, auth.uid(), clock_timestamp()) then
    raise exception using errcode = '42501', message = 'Post engagement access denied.';
  end if;
  if p_body is null or char_length(p_body) not between 1 and 2000 or p_body !~ '[^[:space:]]' then
    raise exception using errcode = '22023', message = 'Provide comment text of 1–2000 characters.';
  end if;
  insert into public.club_post_comments(post_id, author_id, author_name_snapshot, body)
  values (post.id, auth.uid(),
    (select nullif(btrim(profile.full_name), '') from public.profiles as profile where profile.id = auth.uid()),
    p_body) returning id into comment_id;
  return comment_id;
end;
$$;

create function public.delete_club_post_comment(p_comment_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  post public.club_posts%rowtype;
  comment public.club_post_comments%rowtype;
  parent_id uuid;
  leader uuid;
  deleted_time timestamptz;
begin
  if not campuslink_private.is_verified_student() then
    raise exception using errcode = '42501', message = 'Comment moderation access denied.';
  end if;
  select candidate.post_id into parent_id from public.club_post_comments as candidate where candidate.id = p_comment_id;
  if not found then
    raise exception using errcode = '42501', message = 'Comment moderation access denied.';
  end if;
  post := campuslink_private.lock_club_post(parent_id);
  select candidate.* into strict comment from public.club_post_comments as candidate
  where candidate.id = p_comment_id and candidate.post_id = post.id for update;
  select club.leader_id into leader from public.clubs as club where club.id = post.club_id;
  if auth.uid() is distinct from comment.author_id and auth.uid() is distinct from post.author_id
    and auth.uid() is distinct from leader then
    raise exception using errcode = '42501', message = 'Comment moderation access denied.';
  end if;
  if comment.is_deleted then return false; end if;
  deleted_time := greatest(clock_timestamp(), comment.created_at);
  update public.club_post_comments set is_deleted = true, deleted_at = deleted_time, deleted_by = auth.uid()
  where id = comment.id;
  insert into public.club_post_audit(post_id, comment_id, actor_id, action, recorded_at)
  values (post.id, comment.id, auth.uid(), 'comment_deleted', deleted_time);
  return true;
end;
$$;

-- Shared result shape for the Events feed, club feed, and single-post RPC.
create type public.club_post_result as (
  post_id uuid, club_id uuid, club_name text, author_name text,
  title text, body text, visibility text, created_at timestamptz, updated_at timestamptz,
  is_edited boolean, version bigint, like_count bigint, comment_count bigint, liked_by_me boolean
);

create function campuslink_private.read_club_posts(
  p_club_id uuid, p_post_id uuid, p_events boolean, p_limit integer, p_offset integer
)
returns setof public.club_post_result
language sql stable security invoker set search_path = ''
as $$
  with page as materialized (
    select post.*
    from public.club_posts as post
    join public.clubs as club on club.id = post.club_id
    where not post.is_deleted
      and (p_club_id is null or post.club_id = p_club_id)
      and (p_post_id is null or post.id = p_post_id)
      and (not p_events or (post.visibility = 'public' and club.status = 'active'))
      and campuslink_private.can_read_club_post_audience(post.club_id, post.visibility, auth.uid(), statement_timestamp())
    order by post.created_at desc, post.id desc
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select post.id, post.club_id, club.name,
    coalesce(nullif(btrim(profile.full_name), ''), post.author_name_snapshot, 'Name unavailable'),
    post.title, post.body, post.visibility, post.created_at, post.updated_at, post.is_edited, post.version,
    (select count(*) from public.club_post_likes as likes where likes.post_id = post.id),
    (select count(*) from public.club_post_comments as comment where comment.post_id = post.id and not comment.is_deleted),
    exists (select 1 from public.club_post_likes as likes where likes.post_id = post.id and likes.student_id = auth.uid())
  from page as post
  join public.clubs as club on club.id = post.club_id
  left join public.profiles as profile on profile.id = post.author_id
  order by post.created_at desc, post.id desc;
$$;

create function public.get_public_club_posts(p_limit integer default 20, p_offset integer default 0)
returns setof public.club_post_result
language sql stable security definer set search_path = ''
as $$
  select * from campuslink_private.read_club_posts(null, null, true, p_limit, p_offset);
$$;

create function public.get_club_posts_feed(p_club_id uuid, p_limit integer default 20, p_offset integer default 0)
returns setof public.club_post_result
language sql stable security definer set search_path = ''
as $$
  select * from campuslink_private.read_club_posts(p_club_id, null, false, p_limit, p_offset)
  where p_club_id is not null;
$$;

create function public.get_club_post(p_post_id uuid)
returns setof public.club_post_result
language sql stable security definer set search_path = ''
as $$
  select * from campuslink_private.read_club_posts(null, p_post_id, false, 1, 0)
  where p_post_id is not null;
$$;

create function public.get_club_post_engagement(p_post_id uuid)
returns table (like_count bigint, comment_count bigint, liked_by_me boolean)
language sql stable security definer set search_path = ''
as $$
  select
    (select count(*) from public.club_post_likes as likes where likes.post_id = p_post_id),
    (select count(*) from public.club_post_comments as comment where comment.post_id = p_post_id and not comment.is_deleted),
    exists (select 1 from public.club_post_likes as likes where likes.post_id = p_post_id and likes.student_id = auth.uid())
  where campuslink_private.can_read_club_post(p_post_id, auth.uid(), statement_timestamp());
$$;

create function public.get_club_post_comments(p_post_id uuid, p_limit integer default 20, p_offset integer default 0)
returns table (comment_id uuid, author_name text, body text, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select comment.id, coalesce(nullif(btrim(profile.full_name), ''), comment.author_name_snapshot, 'Name unavailable'),
    comment.body, comment.created_at
  from public.club_post_comments as comment
  left join public.profiles as profile on profile.id = comment.author_id
  where comment.post_id = p_post_id and not comment.is_deleted
    and campuslink_private.can_read_club_post(p_post_id, auth.uid(), statement_timestamp())
  order by comment.created_at desc, comment.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

revoke execute on function
  campuslink_private.can_read_club_post_audience(uuid, text, uuid, timestamptz),
  campuslink_private.can_read_club_post(uuid, uuid, timestamptz),
  campuslink_private.lock_club_post(uuid),
  campuslink_private.can_engage_club_post(public.club_posts, uuid, timestamptz),
  campuslink_private.read_club_posts(uuid, uuid, boolean, integer, integer),
  public.create_club_post(uuid, text, text, text),
  public.edit_club_post(uuid, bigint, text, text, text),
  public.delete_club_post(uuid),
  public.like_club_post(uuid), public.unlike_club_post(uuid),
  public.comment_on_club_post(uuid, text), public.delete_club_post_comment(uuid),
  public.get_public_club_posts(integer, integer), public.get_club_posts_feed(uuid, integer, integer),
  public.get_club_post(uuid), public.get_club_post_engagement(uuid),
  public.get_club_post_comments(uuid, integer, integer)
  from public, anon, authenticated, service_role;

grant execute on function
  public.create_club_post(uuid, text, text, text),
  public.edit_club_post(uuid, bigint, text, text, text),
  public.delete_club_post(uuid),
  public.like_club_post(uuid), public.unlike_club_post(uuid),
  public.comment_on_club_post(uuid, text), public.delete_club_post_comment(uuid),
  public.get_public_club_posts(integer, integer), public.get_club_posts_feed(uuid, integer, integer),
  public.get_club_post(uuid), public.get_club_post_engagement(uuid),
  public.get_club_post_comments(uuid, integer, integer)
  to authenticated;

notify pgrst, 'reload schema';
commit;
