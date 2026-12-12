begin;
set local lock_timeout='5s';

create function public.campuslink_admin_audit(p_search text default '',p_category text default null,
  p_from timestamptz default null,p_to timestamptz default null,p_offset integer default 0,p_announcement uuid default null)
returns table(key text,category text,action text,entity text,actor text,recorded_at timestamptz,outcome text,destination text)
language plpgsql stable security definer set search_path='' as $$
declare term text:=lower(btrim(coalesce(p_search,'')));
begin
  if campuslink_private.is_platform_administrator() is distinct from true then
    raise exception using errcode='42501',message='Audit log access denied.';
  end if;
  if char_length(term)>120 or p_from>=p_to then
    raise exception using errcode='22023',message='Invalid audit filters.';
  end if;
  return query with records as (
    select 'application:'||a.id as key,'Clubs'::text as category,'Club application reviewed'::text as action,
      a.name as entity,a.reviewed_by as actor_id,null::text as snapshot,a.reviewed_at as at_time,
      initcap(a.status) as outcome,'/clubs/admin/clubs?tab=application-history'::text as destination
    from public.club_applications a where a.reviewed_at is not null and p_announcement is null
    union all
    select 'status:'||r.id,'Clubs','Club status changed',c.name,r.administrator_id,null,r.changed_at,initcap(r.new_status),'/clubs/admin/clubs?tab=manage-clubs&club='||c.id
    from public.club_status_history r join public.clubs c on c.id=r.club_id where p_announcement is null
    union all
    select 'leadership:'||r.id,'Leadership','Club leadership changed',c.name,r.administrator_id,null,r.changed_at,'Leader replaced','/clubs/admin/clubs?tab=manage-clubs&club='||c.id
    from public.club_leadership_history r join public.clubs c on c.id=r.club_id where p_announcement is null
    union all
    select 'nomination:'||r.id,'Leadership','Leadership nomination',i.club_name,r.actor_id,r.actor_name,r.recorded_at,
      case r.event_type when 'vacancy_opened' then 'Vacancy opened' else initcap(r.event_type) end,'/clubs/admin/clubs?tab=manage-clubs&club='||i.club_id
    from public.club_leadership_invitation_audit r join public.club_leadership_invitations i on i.id=r.invitation_id where p_announcement is null
    union all
    select 'event:'||r.id,'Events',case r.action
      when 'reviewed' then 'Event reviewed' when 'published' then 'Event published' when 'revision_activated' then 'Event revision published'
      when 'frozen' then 'Event frozen' when 'resumed' then 'Event resumed' when 'cancelled' then 'Event cancelled'
      when 'completed' then 'Event completed' end,
      p.title,r.actor_id,r.actor_name_snapshot,r.recorded_at,
      case when r.action='reviewed' then
        case r.after_data->>'decision' when 'approved' then 'Approved' when 'rejected' then 'Rejected'
          when 'changes_requested' then 'Changes requested' else 'Decision recorded' end
      when r.action='revision_activated' then 'Revision activated' else initcap(r.action) end,
      '/clubs/admin/events/plans/'||p.id
    from public.club_event_audit r join public.club_event_plans p on p.id=r.plan_id
    where r.action in ('reviewed','published','revision_activated','frozen','resumed','cancelled','completed') and p_announcement is null
    union all
    select 'event-start:'||r.id,'Events','Event started',p.title,r.actor_id,null,r.recorded_at,'Started',
      '/clubs/admin/events/plans/'||p.id
    from campuslink_private.event_execution_audit r join public.club_events e on e.id=r.event_id
    join public.club_event_plans p on p.id=e.plan_id where r.action='started' and p_announcement is null
    union all
    select 'venue:'||r.id,'Venues','Venue settings changed',v.name,r.actor_id,r.actor_name_snapshot,r.recorded_at,'Updated','/clubs/admin/event-venues/'||v.id
    from public.club_event_venue_audit r join public.club_event_venues v on v.id=r.venue_id where p_announcement is null
    union all
    select 'buffer:'||r.id,'Venues','Venue buffers changed',v.name,r.administrator_id,r.administrator_name,r.recorded_at,'Updated','/clubs/admin/event-venues'
    from public.club_event_venue_buffer_audit r join public.club_event_venues v on v.id=r.venue_id where p_announcement is null
    union all
    select 'post:'||r.id,'Moderation','Club announcement moderated',p.title,r.administrator_id,r.administrator_name_snapshot,r.recorded_at,initcap(r.action),
      '/clubs/admin/announcements/'||p.id
    from public.club_post_moderation_history r join public.club_posts p on p.id=r.post_id where p_announcement is null
    union all
    select 'forum:'||r.question_id,'Forums','Academic question archived',q.title,r.moderator_id,r.moderator_name,r.archived_at,'Archived',
      '/clubs/admin/academic-forums/question/'||q.id
    from campuslink_private.academic_archives r join campuslink_private.academic_questions q on q.id=r.question_id where p_announcement is null
    union all
    select 'announcement:'||r.announcement_id||':'||r.version,'Announcements','University announcement updated',a.title,r.actor,null,r.recorded_at,
      case r.action when 'draft' then 'Draft saved' when 'publish' then 'Published' when 'edit' then 'Edited' when 'archive' then 'Archived' end,
      '/clubs/admin/university-announcements/'||a.id
    from campuslink_private.university_announcement_audit r join campuslink_private.university_announcements a on a.id=r.announcement_id
    where p_announcement is null or a.id=p_announcement
  )
  select r.key,r.category,r.action,r.entity,
    coalesce(nullif(btrim(r.snapshot),''),nullif(btrim(p.full_name),''),case when r.actor_id is null then 'System' else 'Account unavailable' end),
    r.at_time,r.outcome,r.destination
  from records r left join public.profiles p on p.id=r.actor_id
  where (p_category is null or r.category=p_category) and (p_from is null or r.at_time>=p_from) and (p_to is null or r.at_time<p_to)
    and strpos(lower(concat_ws(' ',r.entity,r.action,r.outcome,r.snapshot,p.full_name)),term)>0
  order by r.at_time desc,r.key limit 31 offset greatest(coalesce(p_offset,0),0);
end;
$$;
revoke all on function public.campuslink_admin_audit(text,text,timestamptz,timestamptz,integer,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.campuslink_admin_audit(text,text,timestamptz,timestamptz,integer,uuid) to authenticated;
commit;
