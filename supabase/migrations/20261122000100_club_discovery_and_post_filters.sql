-- Additive discovery reads. No existing RPCs or RLS policies are changed.
begin;

-- Officer identities/titles are private roster data. Public viewers may see
-- the active club's current leader, consistent with get_club_leader_names().
create function public.get_club_post_authors(p_club_id uuid)
returns table(author_id uuid, full_name text, position_label text)
language sql stable security definer set search_path = '' as $$
  select person.id, coalesce(nullif(btrim(profile.full_name), ''), 'Name unavailable'), person.position_label
  from public.clubs as club
  cross join lateral (
    select club.leader_id as id, 'Club Leader'::text as position_label
    where club.leader_id is not null and campuslink_private.is_verified_student(club.leader_id)
    union all
    select officer.student_id, officer.title
    from public.club_officer_appointments as officer
    where officer.club_id = club.id and officer.status = 'accepted'
      and officer.student_id is distinct from club.leader_id
      and campuslink_private.is_verified_student(officer.student_id)
      and campuslink_private.officer_membership_current(club.id, officer.student_id, officer.membership_term_id, statement_timestamp())
      and campuslink_private.can_read_club_post_audience(club.id, 'club', auth.uid(), statement_timestamp())
  ) as person
  left join public.profiles as profile on profile.id = person.id
  where club.id = p_club_id and club.status = 'active'
    and campuslink_private.is_verified_student()
  order by person.position_label = 'Club Leader' desc, lower(coalesce(profile.full_name, '')), person.id;
$$;

create function public.get_my_club_post_tools(p_club_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select campuslink_private.is_verified_student() and exists (
    select 1 from public.clubs as club where club.id = p_club_id and (
      club.leader_id = auth.uid()
      or exists (
        select 1 from public.club_officer_appointments as officer
        where officer.club_id = club.id and officer.student_id = auth.uid() and officer.status = 'accepted'
          and campuslink_private.officer_membership_current(club.id, auth.uid(), officer.membership_term_id, statement_timestamp())
      )
      or exists (select 1 from public.club_posts as post
        where post.club_id = club.id and post.author_id = auth.uid() and not post.is_deleted)
    )
  );
$$;

create function public.search_club_posts_feed(
  p_club_id uuid, p_search text default '', p_oldest_first boolean default false,
  p_author_id uuid default null, p_limit integer default 11, p_offset integer default 0
)
returns setof public.club_post_result
language sql stable security definer set search_path = '' as $$
  with page as materialized (
    select post.* from public.club_posts as post
    where post.club_id = p_club_id and not post.is_deleted
      and campuslink_private.can_read_club_post_audience(post.club_id, post.visibility, auth.uid(), statement_timestamp())
      -- Literal substring matching: %, _ and backslashes are not wildcards.
      and strpos(lower(post.title), lower(btrim(coalesce(p_search, '')))) > 0
      and (p_author_id is null or (post.author_id = p_author_id and exists (
        select 1 from public.get_club_post_authors(p_club_id) as allowed where allowed.author_id = p_author_id
      )))
    order by
      case when coalesce(p_oldest_first, false) then post.created_at end asc,
      case when not coalesce(p_oldest_first, false) then post.created_at end desc,
      case when coalesce(p_oldest_first, false) then post.id end asc,
      case when not coalesce(p_oldest_first, false) then post.id end desc
    limit least(greatest(coalesce(p_limit, 11), 1), 50)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select post.id, post.club_id, club.name,
    coalesce(nullif(btrim(profile.full_name), ''), post.author_name_snapshot, 'Name unavailable'),
    post.title, post.body, post.visibility, post.created_at, post.updated_at, post.is_edited, post.version,
    (select count(*) from public.club_post_likes as likes where likes.post_id = post.id),
    (select count(*) from public.club_post_comments as comment where comment.post_id = post.id and not comment.is_deleted),
    exists(select 1 from public.club_post_likes as likes where likes.post_id = post.id and likes.student_id = auth.uid())
  from page as post join public.clubs as club on club.id = post.club_id
  left join public.profiles as profile on profile.id = post.author_id
  order by
    case when coalesce(p_oldest_first, false) then post.created_at end asc,
    case when not coalesce(p_oldest_first, false) then post.created_at end desc,
    case when coalesce(p_oldest_first, false) then post.id end asc,
    case when not coalesce(p_oldest_first, false) then post.id end desc;
$$;

revoke all on function public.get_club_post_authors(uuid), public.get_my_club_post_tools(uuid),
  public.search_club_posts_feed(uuid, text, boolean, uuid, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.get_club_post_authors(uuid), public.get_my_club_post_tools(uuid),
  public.search_club_posts_feed(uuid, text, boolean, uuid, integer, integer) to authenticated;
notify pgrst, 'reload schema';
commit;
