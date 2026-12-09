-- Read-only UI capabilities. Apply manually after the posts foundation.
begin;
create function public.get_club_post_actions(p_post_ids uuid[])
returns table(post_id uuid, can_edit boolean, can_delete boolean, can_engage boolean)
language sql stable security definer set search_path = '' as $$
  select post.id,
    coalesce((auth.uid() = club.leader_id or auth.uid() = post.author_id)
      and campuslink_private.has_club_management_permission(post.club_id, auth.uid(), 'post_public', statement_timestamp()), false),
    coalesce(auth.uid() = post.author_id or auth.uid() = club.leader_id, false),
    coalesce(campuslink_private.can_engage_club_post(post, auth.uid(), statement_timestamp()), false)
  from public.club_posts as post join public.clubs as club on club.id = post.club_id
  where cardinality(p_post_ids) between 1 and 50 and post.id = any(p_post_ids)
    and campuslink_private.can_read_club_post(post.id, auth.uid(), statement_timestamp());
$$;
create function public.get_club_comment_actions(p_comment_ids uuid[])
returns table(comment_id uuid, can_delete boolean)
language sql stable security definer set search_path = '' as $$
  select comment.id, coalesce(auth.uid() = comment.author_id or auth.uid() = post.author_id or auth.uid() = club.leader_id, false)
  from public.club_post_comments as comment
  join public.club_posts as post on post.id = comment.post_id
  join public.clubs as club on club.id = post.club_id
  where cardinality(p_comment_ids) between 1 and 50 and comment.id = any(p_comment_ids)
    and not comment.is_deleted
    and campuslink_private.can_read_club_post(post.id, auth.uid(), statement_timestamp());
$$;
-- Former authors retain deletion rights without regaining audience access.
create function public.get_my_club_authored_posts(
  p_club_id uuid, p_limit integer default 11, p_offset integer default 0
)
returns table(post_id uuid, title text, visibility text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select post.id,
    case when campuslink_private.can_read_club_post(post.id, auth.uid(), statement_timestamp())
      then post.title else 'Your previous club post' end,
    case when campuslink_private.can_read_club_post(post.id, auth.uid(), statement_timestamp())
      then post.visibility else null::text end,
    post.created_at
  from public.club_posts as post
  where campuslink_private.is_verified_student() and post.author_id = auth.uid()
    and post.club_id = p_club_id and not post.is_deleted
  order by post.created_at desc, post.id desc
  limit least(greatest(coalesce(p_limit, 11), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
$$;
revoke all on function public.get_club_post_actions(uuid[]), public.get_club_comment_actions(uuid[]),
  public.get_my_club_authored_posts(uuid, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.get_club_post_actions(uuid[]), public.get_club_comment_actions(uuid[]),
  public.get_my_club_authored_posts(uuid, integer, integer) to authenticated;
notify pgrst, 'reload schema';
commit;
