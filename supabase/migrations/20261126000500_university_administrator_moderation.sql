-- Phase 6: University moderation. Manual project-owner application after Phases 1-5.
-- No role assignments, scheduler, delivery worker or frontend changes.
begin;
set local lock_timeout='5s';
alter table public.club_posts add column is_archived boolean not null default false;
create index club_posts_moderation_queue on public.club_posts(is_archived,created_at desc,id desc);
create table public.club_post_moderation_history (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.club_posts(id),
  administrator_id uuid not null,
  administrator_name_snapshot text,
  action text not null check(action in ('archived','unarchived')),
  reason text not null check(char_length(btrim(reason)) between 1 and 2000 and reason ~ '[^[:space:]]'),
  previous_version bigint not null check(previous_version>0),
  new_version bigint not null check(new_version=previous_version+1),
  recorded_at timestamptz not null default clock_timestamp(),
  unique(post_id,new_version)
);
create index club_post_moderation_history_page on public.club_post_moderation_history(post_id,recorded_at desc,id desc);
alter table public.club_post_moderation_history enable row level security;
revoke all on public.club_post_moderation_history from public,anon,authenticated,service_role;
create trigger club_post_moderation_history_immutable before update or delete on public.club_post_moderation_history
  for each row execute function campuslink_private.club_event_immutable_record();
-- Existing post/image tables remain RPC-only. CREATE OR REPLACE retains ACLs.
create or replace function campuslink_private.has_club_management_permission(
  p_club_id uuid, p_actor uuid, p_permission text, p_at timestamptz
)
returns boolean
language sql stable security invoker set search_path = ''
as $$
  select campuslink_private.is_verified_student(p_actor)
    and exists (
      select 1 from public.clubs as club
      where club.id = p_club_id and club.status = 'active' and (club.leader_id is not null or p_permission in ('post_public','post_club','post_officers'))
        and p_permission in ('manage_invitations', 'manage_members', 'post_public', 'post_club', 'post_officers')
        and (club.leader_id = p_actor or exists (
          select 1 from public.club_officer_appointments as officer
          where officer.club_id = club.id and officer.student_id = p_actor
            and officer.status = 'accepted'
            and campuslink_private.officer_membership_current(club.id, p_actor, officer.membership_term_id, p_at)
            and case p_permission
              when 'manage_invitations' then officer.manage_invitations or officer.manage_members
              when 'manage_members' then officer.manage_members
              else true
            end
        ))
    );
$$;

create or replace function campuslink_private.can_read_club_post_audience(
  p_club_id uuid, p_visibility text, p_actor uuid, p_at timestamptz
)
returns boolean
language sql stable security invoker set search_path = ''
as $$
  select campuslink_private.is_verified_student(p_actor) and exists (
    select 1 from public.clubs as club
    where club.id = p_club_id and club.status = 'active' and (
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

create or replace function campuslink_private.can_read_club_post(p_post_id uuid, p_actor uuid, p_at timestamptz)
returns boolean
language sql stable security invoker set search_path = ''
as $$
  select exists (
    select 1 from public.club_posts as post
    where post.id = p_post_id and not post.is_deleted and not post.is_archived
      and campuslink_private.can_read_club_post_audience(post.club_id, post.visibility, p_actor, p_at)
  );
$$;

create or replace function campuslink_private.can_engage_club_post(
  p_post public.club_posts, p_actor uuid, p_at timestamptz
)
returns boolean
language sql stable security invoker set search_path = ''
as $$
  select not p_post.is_deleted and not p_post.is_archived
    and campuslink_private.can_read_club_post_audience(p_post.club_id, p_post.visibility, p_actor, p_at)
    and exists (
      select 1 from public.clubs as club
      where club.id = p_post.club_id and club.status = 'active'
        and (p_post.visibility <> 'officers' or club.leader_id is not null)
    );
$$;

create or replace function campuslink_private.lock_club_post(p_post_id uuid)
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
  if locked_post.is_archived or not exists(select 1 from public.clubs where id=target_club and status='active') then
    raise exception using errcode='42501',message='Post action access denied.';
  end if;
  return locked_post;
end;
$$;

create or replace function campuslink_private.read_club_posts(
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
      and campuslink_private.can_read_club_post(post.id, auth.uid(), statement_timestamp())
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

create or replace function public.search_club_posts_feed(
  p_club_id uuid, p_search text default '', p_oldest_first boolean default false,
  p_author_id uuid default null, p_limit integer default 11, p_offset integer default 0
)
returns setof public.club_post_result
language sql stable security definer set search_path = '' as $$
  with page as materialized (
    select post.* from public.club_posts as post
    where post.club_id = p_club_id and not post.is_deleted
      and campuslink_private.can_read_club_post(post.id, auth.uid(), statement_timestamp())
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

create or replace function public.get_my_club_authored_posts(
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
    and post.club_id = p_club_id and not post.is_deleted and not post.is_archived
    and exists(select 1 from public.clubs c where c.id=post.club_id and c.status='active')
  order by post.created_at desc, post.id desc
  limit least(greatest(coalesce(p_limit, 11), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

create or replace function public.get_my_club_post_tools(p_club_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select campuslink_private.is_verified_student() and exists (
    select 1 from public.clubs as club where club.id = p_club_id and club.status='active' and (
      club.leader_id = auth.uid()
      or exists (
        select 1 from public.club_officer_appointments as officer
        where officer.club_id = club.id and officer.student_id = auth.uid() and officer.status = 'accepted'
          and campuslink_private.officer_membership_current(club.id, auth.uid(), officer.membership_term_id, statement_timestamp())
      )
      or exists (select 1 from public.club_posts as post
        where post.club_id = club.id and post.author_id = auth.uid() and not post.is_deleted and not post.is_archived)
    )
  );
$$;

create or replace function public.club_post_image_access(p_path text, p_action text)
returns boolean language sql stable security definer set search_path = '' as $$
  select campuslink_private.is_verified_student() and exists (
    select 1 from public.club_post_images as image
    left join public.club_posts as post on post.id = image.post_id
    left join public.clubs as club on club.id = image.club_id
    where image.path = p_path and case p_action
      when 'read' then image.post_id is not null
        and (campuslink_private.is_platform_administrator()
          or campuslink_private.can_read_club_post(image.post_id, auth.uid(), statement_timestamp()))
      when 'upload' then image.post_id is null and image.detached_at is null
        and image.uploader_id = auth.uid() and image.created_at > statement_timestamp() - interval '1 hour'
        and campuslink_private.has_club_management_permission(image.club_id, auth.uid(), 'post_public', statement_timestamp())
      when 'delete' then
        (image.post_id is null and image.detached_at is not null and (image.uploader_id = auth.uid() or image.cleanup_by = auth.uid()
          or club.leader_id = auth.uid() or campuslink_private.is_platform_administrator()))
        or (post.is_deleted and (image.uploader_id = auth.uid() or post.author_id = auth.uid()
          or club.leader_id = auth.uid() or campuslink_private.is_platform_administrator()))
      else false end
  );
$$;

-- Administrator inspection is separate from audience/member/Officer privileges.
create function campuslink_private.require_university_moderator()
returns void language plpgsql stable security invoker set search_path='' as $$
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode='42501',message='University moderation access denied.';
  end if;
end;
$$;
create function campuslink_private.moderation_page(p_limit integer,p_offset integer)
returns void language plpgsql immutable security invoker set search_path='' as $$
begin
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception using errcode='22023',message='Invalid moderation pagination.';
  end if;
end;
$$;
create function public.moderate_club_post(p_post_id uuid,p_expected_version bigint,p_archive boolean,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare post public.club_posts%rowtype; club uuid; at_time timestamptz;
begin
  perform campuslink_private.require_university_moderator();
  if p_archive is null or p_reason is null or char_length(btrim(p_reason)) not between 1 and 2000 or p_reason !~ '[^[:space:]]' then
    raise exception using errcode='22023',message='Provide an archive decision and a moderation reason of 1–2000 characters.';
  end if;
  select club_id into club from public.club_posts where id=p_post_id;
  if not found then raise exception using errcode='42501',message='Announcement access denied.'; end if;
  perform 1 from public.clubs where id=club for update;
  select * into strict post from public.club_posts where id=p_post_id for update;
  perform campuslink_private.require_university_moderator();
  if post.version is distinct from p_expected_version or post.is_archived=p_archive then
    raise exception using errcode='PT409',message='Announcement changed. Reload before moderating.';
  end if;
  if post.is_deleted then raise exception using errcode='PT422',message='Deleted announcements cannot be archived or restored.'; end if;
  at_time:=greatest(clock_timestamp(),post.updated_at);
  update public.club_posts set is_archived=p_archive,version=version+1,updated_at=at_time where id=post.id;
  insert into public.club_post_moderation_history(post_id,administrator_id,administrator_name_snapshot,action,reason,previous_version,new_version,recorded_at)
    values(post.id,auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),
      case when p_archive then 'archived' else 'unarchived' end,btrim(p_reason),post.version,post.version+1,at_time);
  return jsonb_build_object('post_id',post.id,'is_archived',p_archive,'version',post.version+1);
end;
$$;
create function public.get_admin_club_posts(p_club_id uuid default null,p_state text default 'all',p_search text default '',p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform campuslink_private.require_university_moderator();
  perform campuslink_private.moderation_page(p_limit,p_offset);
  if p_state is null or p_state not in ('all','archived','unarchived','deleted') or char_length(coalesce(p_search,''))>160 then
    raise exception using errcode='22023',message='Invalid announcement filter.';
  end if;
  return query select jsonb_build_object('post_id',p.id,'club_id',c.id,'club_name',c.name,'club_status',c.status,
    'title',p.title,'author_name',coalesce(p.author_name_snapshot,'Name unavailable'),'visibility',p.visibility,
    'is_archived',p.is_archived,'is_deleted',p.is_deleted,'version',p.version,'created_at',p.created_at,'updated_at',p.updated_at)
  from public.club_posts p join public.clubs c on c.id=p.club_id
  where (p_club_id is null or c.id=p_club_id) and strpos(lower(p.title),lower(btrim(coalesce(p_search,''))))>0
    and (p_state='all' or (p_state='archived' and p.is_archived) or (p_state='unarchived' and not p.is_archived and not p.is_deleted)
      or (p_state='deleted' and p.is_deleted))
  order by p.created_at desc,p.id desc limit p_limit offset p_offset;
end;
$$;
create function public.get_admin_club_post(p_post_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  perform campuslink_private.require_university_moderator();
  select jsonb_build_object('post_id',p.id,'club_id',c.id,'club_name',c.name,'club_status',c.status,
    'title',p.title,'body',p.body,'author_name',coalesce(p.author_name_snapshot,'Name unavailable'),'visibility',p.visibility,
    'is_archived',p.is_archived,'is_deleted',p.is_deleted,'version',p.version,'created_at',p.created_at,'updated_at',p.updated_at,
    'like_count',(select count(*) from public.club_post_likes l where l.post_id=p.id),
    'comment_count',(select count(*) from public.club_post_comments k where k.post_id=p.id and not k.is_deleted),
    'images',coalesce((select jsonb_agg(jsonb_build_object('image_id',i.id,'path',i.path,'mime_type',i.mime_type) order by i.position,i.id)
      from public.club_post_images i where i.post_id=p.id),'[]'::jsonb)) into result
  from public.club_posts p join public.clubs c on c.id=p.club_id where p.id=p_post_id;
  if result is null then raise exception using errcode='42501',message='Announcement access denied.'; end if;
  return result;
end;
$$;
create function public.get_admin_club_post_comments(p_post_id uuid,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform campuslink_private.require_university_moderator(); perform campuslink_private.moderation_page(p_limit,p_offset);
  return query select jsonb_build_object('comment_id',k.id,'author_name',coalesce(k.author_name_snapshot,'Name unavailable'),
    'body',k.body,'created_at',k.created_at,'is_deleted',k.is_deleted,'deleted_at',k.deleted_at)
  from public.club_post_comments k where k.post_id=p_post_id order by k.created_at desc,k.id desc limit p_limit offset p_offset;
end;
$$;
create function public.get_club_post_moderation_history(p_post_id uuid,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform campuslink_private.require_university_moderator(); perform campuslink_private.moderation_page(p_limit,p_offset);
  return query select jsonb_build_object('action',h.action,'reason',h.reason,
    'administrator_name',coalesce(h.administrator_name_snapshot,'Name unavailable'),
    'previous_version',h.previous_version,'new_version',h.new_version,'recorded_at',h.recorded_at)
  from public.club_post_moderation_history h where h.post_id=p_post_id order by h.recorded_at desc,h.id desc limit p_limit offset p_offset;
end;
$$;

-- Standalone Events: inspect private concepts, drafts and historical submissions
-- without adding administrators to proposal/member authorization helpers.
create function public.get_admin_club_events(p_club_id uuid default null,p_status text default null,p_search text default '',p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform campuslink_private.require_university_moderator(); perform campuslink_private.moderation_page(p_limit,p_offset);
  if char_length(coalesce(p_search,''))>160 or (p_status is not null and p_status not in
    ('pending_concept','arrangements','rejected','cancelled','published','active','frozen','started','completed')) then
    raise exception using errcode='22023',message='Invalid Event filter.';
  end if;
  return query select jsonb_build_object('plan_id',p.id,'event_id',e.id,'club_id',c.id,'club_name',c.name,'club_status',c.status,
    'title',coalesce(r.title,p.title),'audience',coalesce(r.audience,p.audience),'origin',p.origin,
    'proposer_name',coalesce(p.proposer_name_snapshot,'Name unavailable'),'plan_status',p.status,
    'event_status',e.status,'effective_status',case when e.id is not null then campuslink_private.event_participation_state(e.id,statement_timestamp()) end,
    'plan_version',p.version,'event_version',e.version,'created_at',p.created_at)
  from public.club_event_plans p join public.clubs c on c.id=p.club_id left join public.club_events e on e.plan_id=p.id
    left join public.club_event_revisions r on r.id=e.effective_revision_id
  where (p_club_id is null or c.id=p_club_id) and strpos(lower(coalesce(r.title,p.title)),lower(btrim(coalesce(p_search,''))))>0
    and (p_status is null or (e.id is null and p.status=p_status) or (e.id is not null and
      (p_status='published' and e.status='published' or campuslink_private.event_participation_state(e.id,statement_timestamp())=p_status)))
  order by p.created_at desc,p.id desc limit p_limit offset p_offset;
end;
$$;
create function public.get_admin_club_event_plan(p_plan_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  perform campuslink_private.require_university_moderator();
  select jsonb_build_object('plan',to_jsonb(p)-'proposer_id'-'concept_decided_by','club_name',c.name,'club_status',c.status,
    'draft',(select to_jsonb(d) from public.club_event_arrangement_drafts d where d.plan_id=p.id),
    'event',(select to_jsonb(e)-'cancellation_actor_id'-'lifecycle_authorization_id' from public.club_events e where e.plan_id=p.id),
    'effective_status',(select campuslink_private.event_participation_state(e.id,statement_timestamp()) from public.club_events e where e.plan_id=p.id))
  into result from public.club_event_plans p join public.clubs c on c.id=p.club_id where p.id=p_plan_id;
  if result is null then raise exception using errcode='42501',message='Event inspection access denied.'; end if;
  return result;
end;
$$;
create function public.get_admin_club_event_revisions(p_plan_id uuid,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform campuslink_private.require_university_moderator(); perform campuslink_private.moderation_page(p_limit,p_offset);
  return query select jsonb_build_object('revision',to_jsonb(r)-'submitted_by'-'leader_id_snapshot'-'leadership_revision',
    'review',(select to_jsonb(h)-'reviewer_id' from public.club_event_reviews h where h.revision_id=r.id),
    'is_effective',exists(select 1 from public.club_events e where e.effective_revision_id=r.id),
    'booking',(select jsonb_build_object('state',b.state,'starts_at',b.starts_at,'ends_at',b.ends_at,'closed_at',b.closed_at)
      from public.club_event_reservations b where b.revision_id=r.id order by b.created_at desc,b.id desc limit 1))
  from public.club_event_revisions r where r.plan_id=p_plan_id order by r.revision_number desc,r.id desc limit p_limit offset p_offset;
end;
$$;
create function public.get_admin_club_event_audit(p_plan_id uuid,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform campuslink_private.require_university_moderator(); perform campuslink_private.moderation_page(p_limit,p_offset);
  -- No participant lists, account UUIDs, or raw before/after payloads.
  return query select jsonb_build_object('action',a.action,'actor_name',coalesce(a.actor_name_snapshot,'Name unavailable'),
    'actor_is_system',a.actor_is_system,'reason',a.reason,'recorded_at',a.recorded_at)
  from public.club_event_audit a where a.plan_id=p_plan_id order by a.recorded_at desc,a.id desc limit p_limit offset p_offset;
end;
$$;
revoke all on function campuslink_private.require_university_moderator(),campuslink_private.moderation_page(integer,integer)
  from public,anon,authenticated,service_role;
revoke all on function public.moderate_club_post(uuid,bigint,boolean,text),
  public.get_admin_club_posts(uuid,text,text,integer,integer),public.get_admin_club_post(uuid),
  public.get_admin_club_post_comments(uuid,integer,integer),public.get_club_post_moderation_history(uuid,integer,integer),
  public.get_admin_club_events(uuid,text,text,integer,integer),public.get_admin_club_event_plan(uuid),
  public.get_admin_club_event_revisions(uuid,integer,integer),public.get_admin_club_event_audit(uuid,integer,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.moderate_club_post(uuid,bigint,boolean,text),
  public.get_admin_club_posts(uuid,text,text,integer,integer),public.get_admin_club_post(uuid),
  public.get_admin_club_post_comments(uuid,integer,integer),public.get_club_post_moderation_history(uuid,integer,integer),
  public.get_admin_club_events(uuid,text,text,integer,integer),public.get_admin_club_event_plan(uuid),
  public.get_admin_club_event_revisions(uuid,integer,integer),public.get_admin_club_event_audit(uuid,integer,integer) to authenticated;
notify pgrst,'reload schema';
commit;
