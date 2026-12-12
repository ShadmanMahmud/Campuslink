begin;
set local lock_timeout='5s';
create table campuslink_private.university_announcements (
  id uuid primary key,
  author uuid not null,
  title text not null check (char_length(title) between 3 and 160),
  body text not null check (char_length(body) between 3 and 12000),
  status text not null check (status in ('draft','published','archived')),
  version integer not null default 1,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  published_at timestamptz
);
create index university_announcements_publication on campuslink_private.university_announcements(status,published_at desc,id);
create table campuslink_private.university_announcement_audit (
  announcement_id uuid not null references campuslink_private.university_announcements(id),
  version integer not null,
  actor uuid not null,
  action text not null,
  reason text,
  recorded_at timestamptz not null default clock_timestamp(),
  primary key (announcement_id,version)
);
alter table campuslink_private.university_announcements enable row level security;
alter table campuslink_private.university_announcement_audit enable row level security;
revoke all on campuslink_private.university_announcements,campuslink_private.university_announcement_audit
  from public,anon,authenticated,service_role;

create function public.list_university_announcements(p_admin boolean default false,p_id uuid default null,
  p_search text default '',p_status text default 'all',p_limit integer default 21,p_offset integer default 0)
returns table(id uuid,title text,body text,status text,version integer,created_at timestamptz,updated_at timestamptz,published_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
  if (p_admin is true and not campuslink_private.is_platform_administrator()) or
     (p_admin is not true and not campuslink_private.student_profile_complete(auth.uid())) then
    raise exception using errcode='42501',message='Announcements access denied.';
  end if;
  return query select a.id,a.title,case when p_id is null then left(a.body,240) else a.body end,
    a.status,a.version,a.created_at,a.updated_at,a.published_at
  from campuslink_private.university_announcements a where (p_admin is true or a.status='published')
    and (p_id is null or a.id=p_id) and (p_status='all' or a.status=p_status)
    and strpos(lower(a.title),lower(left(btrim(coalesce(p_search,'')),160)))>0
  order by coalesce(a.published_at,a.created_at) desc,a.id
  limit least(greatest(1,coalesce(p_limit,21)),31) offset greatest(0,coalesce(p_offset,0));
end;
$$;

create function public.save_university_announcement(p_id uuid,p_version integer,p_action text,
  p_title text default null,p_body text default null,p_reason text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  current campuslink_private.university_announcements;
  action_at timestamptz;
  next_status text;
  actor uuid := auth.uid();
begin
  perform from campuslink_private.platform_administrators where user_id=actor for share;
  if not found or not campuslink_private.is_platform_administrator() then
    raise exception using errcode='42501',message='Announcement management access denied.';
  end if;
  if p_id is null or p_version is null or p_version<0 or p_action is null or p_action not in ('draft','publish','edit','archive') then
    raise exception using errcode='22023',message='Invalid announcement action.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,18024));
  select * into current from campuslink_private.university_announcements where id=p_id for update;
  if current.id is not null and p_version=0 and current.author=actor and current.version=1
      and current.status=(case when p_action='publish' then 'published' else 'draft' end)
      and current.title=btrim(p_title) and current.body=btrim(p_body) and p_action in ('draft','publish') then
    return p_id;
  end if;
  if (current.id is null and (p_version<>0 or p_action not in ('draft','publish')))
     or (current.id is not null and (current.version<>p_version or current.status='archived'
         or (p_action='draft' and current.status<>'draft') or (p_action='publish' and current.status<>'draft')
         or (p_action='archive' and current.status<>'published') or (p_action='edit' and current.status<>'published'))) then
    raise exception using errcode='PT409',message='The announcement has changed. Refresh and try again.';
  end if;
  action_at := clock_timestamp();
  if p_action='archive' then
    if p_reason is null or char_length(btrim(p_reason)) not between 1 and 500 then
      raise exception using errcode='22023',message='Provide an archive reason of 1–500 characters.';
    end if;
    update campuslink_private.university_announcements set status='archived',version=version+1,updated_at=action_at where id=p_id;
  else
    if p_title is null or char_length(btrim(p_title)) not between 3 and 160
       or p_body is null or char_length(btrim(p_body)) not between 3 and 12000 then
      raise exception using errcode='22023',message='Enter a title and announcement content.';
    end if;
    next_status := case when p_action in ('publish','edit') then 'published' else 'draft' end;
    if current.id is null then
      insert into campuslink_private.university_announcements(id,author,title,body,status,published_at)
      values(p_id,actor,btrim(p_title),btrim(p_body),next_status,case when next_status='published' then action_at end);
    else
      update campuslink_private.university_announcements set title=btrim(p_title),body=btrim(p_body),status=next_status,
        updated_at=action_at,version=version+1,published_at=case when next_status='published' then coalesce(published_at,action_at) end
        where id=p_id;
    end if;
  end if;
  insert into campuslink_private.university_announcement_audit(announcement_id,version,actor,action,reason)
  values(p_id,p_version+1,actor,p_action,case when p_action='archive' then btrim(p_reason) end);
  return p_id;
end;
$$;
revoke all on function public.list_university_announcements(boolean,uuid,text,text,integer,integer),
  public.save_university_announcement(uuid,integer,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.list_university_announcements(boolean,uuid,text,text,integer,integer),
  public.save_university_announcement(uuid,integer,text,text,text,text) to authenticated;
commit;
