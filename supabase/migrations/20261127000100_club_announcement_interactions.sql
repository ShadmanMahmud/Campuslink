-- REVIEW ONLY. Existing write signatures remain available to older clients.
begin;
set local lock_timeout='5s';
alter table public.club_posts add column comments_enabled boolean not null default true;
alter table public.club_post_comments add column parent_comment_id uuid;
-- The applied posts foundation already provides UNIQUE (id, post_id).
-- Reuse it for this FK; do not create a redundant unique index.
alter table public.club_post_comments add constraint club_comment_parent_same_post
  foreign key(parent_comment_id,post_id) references public.club_post_comments(id,post_id);
alter table public.club_post_comments add constraint club_comment_not_own_parent check(parent_comment_id is distinct from id);
create index club_comment_threads on public.club_post_comments(post_id,parent_comment_id,created_at,id) where not is_deleted;
create table public.club_post_dislikes (
  post_id uuid not null references public.club_posts(id), student_id uuid not null,
  created_at timestamptz not null default clock_timestamp(), primary key(post_id,student_id)
);
alter table public.club_post_dislikes enable row level security;
revoke all on public.club_post_dislikes from public,anon,authenticated,service_role;

-- Also protects old clients: all comment insertions obey the setting and the
-- same club -> post lock order as editing, moderation and reaction writes.
create function campuslink_private.guard_club_comment_insert() returns trigger
language plpgsql security invoker set search_path='' as $$
declare p public.club_posts; parent public.club_post_comments;
begin
  p:=campuslink_private.lock_club_post(new.post_id);
  if not p.comments_enabled or not campuslink_private.can_engage_club_post(p,auth.uid(),clock_timestamp()) then
    raise exception using errcode='42501',message='Commenting unavailable.';
  end if;
  if new.parent_comment_id is not null then
    select * into parent from public.club_post_comments where id=new.parent_comment_id and post_id=new.post_id for update;
    if not found or parent.is_deleted or parent.parent_comment_id is not null then
      raise exception using errcode='PT422',message='Reply to an available top-level comment.';
    end if;
  end if;
  return new;
end $$;
create trigger club_comment_insert_guard before insert on public.club_post_comments
  for each row execute function campuslink_private.guard_club_comment_insert();

-- Legacy Like writes must also replace a dislike under the same post lock.
create or replace function public.like_club_post(p_post_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare p public.club_posts; n integer;
begin
  p:=campuslink_private.lock_club_post(p_post_id);
  if not campuslink_private.can_engage_club_post(p,auth.uid(),clock_timestamp()) then
    raise exception using errcode='42501',message='Reaction access denied.';
  end if;
  delete from public.club_post_dislikes where post_id=p.id and student_id=auth.uid();
  insert into public.club_post_likes(post_id,student_id) values(p.id,auth.uid()) on conflict do nothing;
  get diagnostics n=row_count; return n=1;
end $$;
create function public.set_club_post_reaction(p_post_id uuid,p_reaction text) returns void
language plpgsql security definer set search_path='' as $$
declare p public.club_posts;
begin
  p:=campuslink_private.lock_club_post(p_post_id);
  if not campuslink_private.can_engage_club_post(p,auth.uid(),clock_timestamp()) then
    raise exception using errcode='42501',message='Reaction access denied.';
  end if;
  if p_reaction is not null and p_reaction not in ('like','dislike') then
    raise exception using errcode='22023',message='Invalid reaction.';
  end if;
  delete from public.club_post_likes where post_id=p.id and student_id=auth.uid();
  delete from public.club_post_dislikes where post_id=p.id and student_id=auth.uid();
  if p_reaction='like' then insert into public.club_post_likes(post_id,student_id) values(p.id,auth.uid());
  elsif p_reaction='dislike' then insert into public.club_post_dislikes(post_id,student_id) values(p.id,auth.uid()); end if;
end $$;
create function public.get_club_post_interactions(p_post_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare p public.club_posts;
begin
  if not campuslink_private.can_read_club_post(p_post_id,auth.uid(),statement_timestamp()) then
    raise exception using errcode='42501',message='Post access denied.';
  end if;
  select * into strict p from public.club_posts where id=p_post_id;
  return jsonb_build_object('comments_enabled',p.comments_enabled,'can_engage',coalesce(campuslink_private.can_engage_club_post(p,auth.uid(),statement_timestamp()),false),
    'like_count',(select count(*) from public.club_post_likes where post_id=p.id),
    'dislike_count',(select count(*) from public.club_post_dislikes where post_id=p.id),
    'comment_count',(select count(*) from public.club_post_comments where post_id=p.id and not is_deleted),
    'reaction',case when exists(select 1 from public.club_post_likes where post_id=p.id and student_id=auth.uid()) then 'like'
      when exists(select 1 from public.club_post_dislikes where post_id=p.id and student_id=auth.uid()) then 'dislike' else null end);
end $$;
create function public.reply_to_club_post_comment(p_post_id uuid,p_parent_comment_id uuid,p_body text) returns uuid
language plpgsql security definer set search_path='' as $$
declare p public.club_posts; result uuid;
begin
  p:=campuslink_private.lock_club_post(p_post_id);
  if p_parent_comment_id is null then raise exception using errcode='22023',message='A parent comment is required.'; end if;
  if p_body is null or char_length(p_body) not between 1 and 2000 or p_body !~ '[^[:space:]]' then
    raise exception using errcode='22023',message='Provide comment text of 1–2000 characters.';
  end if;
  insert into public.club_post_comments(post_id,parent_comment_id,author_id,author_name_snapshot,body)
    values(p.id,p_parent_comment_id,auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),p_body) returning id into result;
  return result;
end $$;
create function public.get_club_post_thread(p_post_id uuid,p_parent_comment_id uuid default null,p_limit integer default 11,p_offset integer default 0)
returns table(comment_id uuid,author_name text,body text,created_at timestamptz,can_delete boolean)
language plpgsql stable security definer set search_path='' as $$
begin
  if not campuslink_private.can_read_club_post(p_post_id,auth.uid(),statement_timestamp()) then
    raise exception using errcode='42501',message='Comment access denied.';
  end if;
  -- Legacy reads stay a flat, newest-first list of all undeleted messages.
  -- This threaded read keeps a deleted root as a content-free tombstone while
  -- it has visible replies, so deleting a parent cannot strand those replies.
  return query select c.id,
    case when c.is_deleted then 'Name unavailable' else coalesce(nullif(btrim(c.author_name_snapshot),''),'Name unavailable') end,
    case when c.is_deleted then 'Comment deleted' else c.body end,c.created_at,
    not c.is_deleted and coalesce(c.author_id=auth.uid() or p.author_id=auth.uid()
      or exists(select 1 from public.clubs x where x.id=p.club_id and x.leader_id=auth.uid()),false)
    from public.club_post_comments c join public.club_posts p on p.id=c.post_id
    where c.post_id=p_post_id and c.parent_comment_id is not distinct from p_parent_comment_id
      and (not c.is_deleted or (p_parent_comment_id is null and exists(
        select 1 from public.club_post_comments child where child.parent_comment_id=c.id and child.post_id=c.post_id and not child.is_deleted)))
      and (p_parent_comment_id is null or exists(select 1 from public.club_post_comments root where root.id=p_parent_comment_id and root.post_id=p_post_id and root.parent_comment_id is null))
    order by c.created_at,c.id limit least(greatest(coalesce(p_limit,11),1),50) offset greatest(coalesce(p_offset,0),0);
end $$;
-- Audit is append-only, including for future internal RPC implementations.
create function campuslink_private.guard_club_post_audit_history() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  raise exception using errcode='42501',message='Post audit history is immutable.';
end $$;
create trigger club_post_audit_history_immutable before update or delete on public.club_post_audit
  for each row execute function campuslink_private.guard_club_post_audit_history();
revoke all on function campuslink_private.guard_club_post_audit_history() from public,anon,authenticated,service_role;

create function public.set_club_post_commenting(p_post_id uuid,p_expected_version bigint,p_enabled boolean) returns bigint
language plpgsql security definer set search_path='' as $$
declare p public.club_posts; leader uuid; at_time timestamptz;
begin
  p:=campuslink_private.lock_club_post(p_post_id);
  select leader_id into leader from public.clubs where id=p.club_id;
  -- Same current verified publishing and ownership checks as edit_club_post.
  -- Administrators acquire no club-authoring privileges through this RPC.
  if p.is_deleted or not campuslink_private.has_club_management_permission(p.club_id,auth.uid(),'post_public',clock_timestamp())
    or (auth.uid() is distinct from leader and auth.uid() is distinct from p.author_id) then
    raise exception using errcode='42501',message='Post editing access denied.';
  end if;
  if p_expected_version is distinct from p.version then raise exception using errcode='PT409',message='This post changed. Reload before editing.'; end if;
  if p_enabled is null then raise exception using errcode='22023',message='Choose a commenting setting.'; end if;
  if p.comments_enabled=p_enabled then return p.version; end if;
  at_time:=greatest(clock_timestamp(),p.updated_at+interval '1 microsecond');
  update public.club_posts set comments_enabled=p_enabled,version=p.version+1,updated_at=at_time,is_edited=true where id=p.id;
  insert into public.club_post_audit(post_id,actor_id,action,recorded_at,before_data,after_data)
    values(p.id,auth.uid(),'edited',at_time,
      jsonb_build_object('comments_enabled',p.comments_enabled,'version',p.version),
      jsonb_build_object('comments_enabled',p_enabled,'version',p.version+1));
  return p.version+1;
end $$;
revoke all on function campuslink_private.guard_club_comment_insert() from public,anon,authenticated,service_role;
revoke all on function public.set_club_post_reaction(uuid,text),public.get_club_post_interactions(uuid),public.reply_to_club_post_comment(uuid,uuid,text),public.get_club_post_thread(uuid,uuid,integer,integer),public.set_club_post_commenting(uuid,bigint,boolean) from public,anon,authenticated,service_role;
grant execute on function public.set_club_post_reaction(uuid,text),public.get_club_post_interactions(uuid),public.reply_to_club_post_comment(uuid,uuid,text),public.get_club_post_thread(uuid,uuid,integer,integer),public.set_club_post_commenting(uuid,bigint,boolean) to authenticated;
create function public.get_club_announcement_features() returns boolean language sql stable security definer set search_path='' as $$ select campuslink_private.is_verified_student() $$;
create function public.create_club_announcement(p_club_id uuid,p_title text,p_body text,p_visibility text,p_image_ids uuid[],p_comments_enabled boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare p public.club_posts; at_time timestamptz;
begin
  -- Mirror create_club_post, but save the initial comment policy as part of
  -- creation. Neither attachment nor policy initialization is an extra edit.
  perform campuslink_private.lock_club_for_membership(p_club_id,false,true);
  at_time:=clock_timestamp();
  if not campuslink_private.has_club_management_permission(p_club_id,auth.uid(),'post_public',at_time) then
    raise exception using errcode='42501',message='Club publishing access denied.';
  end if;
  if p_comments_enabled is null or p_visibility is null or p_visibility not in ('public','club','officers')
    or p_title is null or char_length(btrim(p_title)) not between 1 and 160 or p_title !~ '[^[:space:]]'
    or p_body is null or char_length(p_body) not between 1 and 10000 or p_body !~ '[^[:space:]]' then
    raise exception using errcode='22023',message='Provide valid announcement content and commenting setting.';
  end if;
  insert into public.club_posts(club_id,author_id,author_name_snapshot,title,body,visibility,comments_enabled,created_at,updated_at)
    values(p_club_id,auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),
      btrim(p_title),p_body,p_visibility,p_comments_enabled,at_time,at_time) returning * into p;
  perform campuslink_private.set_club_post_images(p.id,p_image_ids);
  insert into public.club_post_audit(post_id,actor_id,action,recorded_at,after_data)
    values(p.id,auth.uid(),'created',at_time,jsonb_build_object('title',p.title,'body',p.body,'visibility',p.visibility,
      'comments_enabled',p.comments_enabled,'image_ids',p_image_ids,'version',p.version));
  return p.id;
end $$;
create function public.edit_club_announcement(p_post_id uuid,p_expected_version bigint,p_title text,p_body text,p_visibility text,p_image_ids uuid[],p_comments_enabled boolean) returns bigint
language plpgsql security definer set search_path='' as $$
declare p public.club_posts; leader uuid; before_images uuid[]; at_time timestamptz;
begin
  p:=campuslink_private.lock_club_post(p_post_id);
  select leader_id into leader from public.clubs where id=p.club_id;
  if p.is_deleted or not campuslink_private.has_club_management_permission(p.club_id,auth.uid(),'post_public',clock_timestamp())
    or (auth.uid() is distinct from leader and auth.uid() is distinct from p.author_id) then
    raise exception using errcode='42501',message='Post editing access denied.';
  end if;
  if p_expected_version is distinct from p.version then raise exception using errcode='PT409',message='This post changed. Reload before editing.'; end if;
  if p_comments_enabled is null or p_image_ids is null or p_visibility is null or p_visibility not in ('public','club','officers')
    or p_title is null or char_length(btrim(p_title)) not between 1 and 160 or p_title !~ '[^[:space:]]'
    or p_body is null or char_length(p_body) not between 1 and 10000 or p_body !~ '[^[:space:]]' then
    raise exception using errcode='22023',message='Provide valid announcement content, attachments and commenting setting.';
  end if;
  -- Preserve the legacy privacy guard, including soft-deleted comments/replies.
  if ((p.visibility='officers' and p_visibility in ('club','public')) or (p.visibility='club' and p_visibility='public'))
    and exists(select 1 from public.club_post_comments where post_id=p.id) then
    raise exception using errcode='PT422',message='A post with existing comments cannot be shared with a broader audience.';
  end if;
  select coalesce(array_agg(i.id order by i.position,i.id),'{}'::uuid[]) into before_images from public.club_post_images i where i.post_id=p.id;
  if row(p.title,p.body,p.visibility,p.comments_enabled,before_images)
    is not distinct from row(btrim(p_title),p_body,p_visibility,p_comments_enabled,p_image_ids) then return p.version; end if;
  -- Existing image validation, ownership, immutable paths and cleanup marking
  -- remain atomic with the single post update and its complete audit entry.
  perform campuslink_private.set_club_post_images(p.id,p_image_ids);
  at_time:=greatest(clock_timestamp(),p.updated_at+interval '1 microsecond');
  update public.club_posts set title=btrim(p_title),body=p_body,visibility=p_visibility,comments_enabled=p_comments_enabled,
    version=p.version+1,updated_at=at_time,is_edited=true where id=p.id;
  insert into public.club_post_audit(post_id,actor_id,action,recorded_at,before_data,after_data)
    values(p.id,auth.uid(),'edited',at_time,
      jsonb_build_object('title',p.title,'body',p.body,'visibility',p.visibility,'comments_enabled',p.comments_enabled,'image_ids',before_images,'version',p.version),
      jsonb_build_object('title',btrim(p_title),'body',p_body,'visibility',p_visibility,'comments_enabled',p_comments_enabled,'image_ids',p_image_ids,'version',p.version+1));
  if p_visibility<>p.visibility then
    insert into public.club_post_audit(post_id,actor_id,action,recorded_at,before_data,after_data)
      values(p.id,auth.uid(),'visibility_changed',at_time,jsonb_build_object('visibility',p.visibility),jsonb_build_object('visibility',p_visibility));
  end if;
  return p.version+1;
end $$;
revoke all on function public.get_club_announcement_features(),public.create_club_announcement(uuid,text,text,text,uuid[],boolean),public.edit_club_announcement(uuid,bigint,text,text,text,uuid[],boolean) from public,anon,authenticated,service_role;
grant execute on function public.get_club_announcement_features(),public.create_club_announcement(uuid,text,text,text,uuid[],boolean),public.edit_club_announcement(uuid,bigint,text,text,text,uuid[],boolean) to authenticated;
commit;
