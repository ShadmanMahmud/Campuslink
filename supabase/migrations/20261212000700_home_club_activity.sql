begin;
set local lock_timeout='5s';

-- Select across all current memberships before limiting the page.
create function public.campuslink_home_club_posts()
returns setof public.club_post_result
language sql stable security definer set search_path='' as $$
  with current_clubs as materialized (
    select c.id from public.clubs c
    where c.status='active' and (
      c.leader_id=auth.uid() or exists (select from public.club_membership_terms t
        where t.club_id=c.id and t.student_id=auth.uid()
        and t.started_at<=statement_timestamp()
        and coalesce(t.ended_at,'infinity')>statement_timestamp()
        and coalesce(t.expires_at,'infinity')>statement_timestamp()))
      and campuslink_private.is_active_club_member(c.id)
  ), candidates as materialized (
    select item.* from current_clubs c
    cross join lateral campuslink_private.read_club_posts(c.id,null,false,3,0) item
    order by item.created_at desc,item.post_id desc limit 3
  )
  select * from candidates order by created_at desc,post_id desc
$$;
revoke all on function public.campuslink_home_club_posts() from public,anon,authenticated,service_role;
grant execute on function public.campuslink_home_club_posts() to authenticated;
commit;
