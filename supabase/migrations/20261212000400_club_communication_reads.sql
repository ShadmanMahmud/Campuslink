begin;
set local lock_timeout='5s';

create function public.campuslink_club_summaries(p_clubs uuid[])
returns table(club_id uuid, member_count integer, mode text, fee_myr numeric, duration_months integer, active_member boolean, representative boolean, group_unread boolean)
language sql stable security definer set search_path='' as $$
  select c.id, (
    select count(*)::integer from (
      select c.leader_id as id
      union
      select t.student_id from public.club_membership_terms t
      where t.club_id=c.id and t.started_at<=statement_timestamp()
        and coalesce(t.ended_at,'infinity')>statement_timestamp() and coalesce(t.expires_at,'infinity')>statement_timestamp()
    ) candidates
    where campuslink_private.is_verified_student(candidates.id)
      and not exists(select from public.club_rejoin_restrictions r where r.club_id=c.id and r.student_id=candidates.id)
  ),s.mode,s.fee_myr,s.duration_months,eligible.since is not null,
  campuslink_private.has_club_management_permission(c.id,auth.uid(),'post_club',statement_timestamp()),
  eligible.since is not null and exists (
    select from campuslink_private.messages m
    where m.thread_id=c.id and m.created_at>=eligible.since and m.author<>auth.uid() and m.removed is null
      and not exists(select from campuslink_private.message_reads r where r.viewer=auth.uid() and r.message_id=m.id)
  )
  from public.clubs c left join public.club_membership_settings s on s.club_id=c.id
  cross join lateral (select campuslink_private.club_message_start(c.id,auth.uid(),statement_timestamp()) since) eligible
  where campuslink_private.is_verified_student(auth.uid()) and c.status='active'
    and c.id=any(p_clubs) and cardinality(p_clubs) between 1 and 31
$$;

create function public.campuslink_club_contacts(p_club uuid,p_for_invitation boolean)
returns table(id uuid,name text,role text,can_message boolean)
language sql stable security definer set search_path='' as $$
  with club as (
    select c.id,c.leader_id
    from public.clubs c where c.id=p_club and c.status='active'
      and campuslink_private.is_verified_student(auth.uid())
      and (not p_for_invitation or exists(select from public.club_membership_settings s where s.club_id=c.id and s.mode='restricted'))
  ), officers as (
    select c.id club_id,o.student_id,o.title from club c
    join public.club_officer_appointments o on o.club_id=c.id and o.status='accepted'
      and campuslink_private.officer_membership_current(c.id,o.student_id,o.membership_term_id,statement_timestamp())
    where o.student_id is distinct from c.leader_id
      and case when p_for_invitation then campuslink_private.has_club_management_permission(c.id,o.student_id,'manage_invitations',statement_timestamp())
               else lower(btrim(o.title))='secretary' end
  ), contacts as (
    select c.id club_id,c.leader_id student,'Club Leader' role from club c
    union all select club_id,student_id,title from officers
  )
  select p.id,p.full_name,v.role,
    p.id<>auth.uid() and campuslink_private.student_profile_complete(auth.uid())
    and campuslink_private.student_profile_complete(p.id)
    and case when p_for_invitation then
       campuslink_private.has_club_management_permission(v.club_id,p.id,'manage_invitations',statement_timestamp())
       and campuslink_private.club_message_start(v.club_id,auth.uid(),statement_timestamp()) is null
    else campuslink_private.club_message_start(v.club_id,auth.uid(),statement_timestamp()) is not null
       and campuslink_private.has_club_management_permission(v.club_id,p.id,'post_club',statement_timestamp()) end
  from contacts v join public.profiles p on p.id=v.student
  where campuslink_private.is_verified_student(p.id)
    and (not p_for_invitation or campuslink_private.has_club_management_permission(v.club_id,p.id,'manage_invitations',statement_timestamp()))
  order by (v.role='Club Leader') desc,p.full_name,p.id limit 30
$$;

revoke all on function public.campuslink_club_summaries(uuid[]),public.campuslink_club_contacts(uuid,boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.campuslink_club_summaries(uuid[]),public.campuslink_club_contacts(uuid,boolean)
  to authenticated;
commit;
