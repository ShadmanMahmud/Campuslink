begin;
set local lock_timeout='5s';

create table campuslink_private.peer_avatar_consents (
  student_id uuid not null references auth.users(id) on delete cascade,
  feature text not null check (feature in ('clubs','messaging')),
  primary key (student_id,feature)
);
alter table campuslink_private.peer_avatar_consents enable row level security;
revoke all on campuslink_private.peer_avatar_consents from public,anon,authenticated,service_role;

create function public.get_my_peer_avatar_consents()
returns text[] language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(feature order by feature),array[]::text[])
  from campuslink_private.peer_avatar_consents
  where student_id=auth.uid() and campuslink_private.is_verified_student()
$$;

create function public.set_my_peer_avatar_consent(p_feature text,p_enabled boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not campuslink_private.is_verified_student() or p_feature is null
    or p_feature not in ('clubs','messaging') or p_enabled is null then
    raise exception using errcode='42501',message='Avatar consent is unavailable.';
  end if;
  if p_enabled then
    insert into campuslink_private.peer_avatar_consents values(auth.uid(),p_feature) on conflict do nothing;
  else
    delete from campuslink_private.peer_avatar_consents where student_id=auth.uid() and feature=p_feature;
  end if;
end
$$;

create index messages_author_thread_avatar on campuslink_private.messages(author,thread_id,created_at)
  where removed is null;
create index club_posts_author_avatar on public.club_posts(author_id,id) where not is_deleted;

create function campuslink_private.club_peer_avatar_access(p_club uuid,p_author uuid)
returns boolean language sql stable set search_path='' as $$
  select case when p_author<>auth.uid() and campuslink_private.is_active_club_member(p_club) then
    campuslink_private.is_verified_student(p_author)
    and campuslink_private.club_message_start(p_club,p_author,statement_timestamp()) is not null
    and exists(select from campuslink_private.club_directory_members(p_club) d where d.member_uuid=p_author)
    and exists(select from campuslink_private.peer_avatar_consents p where p.student_id=p_author and p.feature='clubs')
  else false end
$$;

create function campuslink_private.message_peer_avatar_access(
  t campuslink_private.message_threads,m campuslink_private.messages,p_scope text,p_club uuid
)
returns boolean language sql stable set search_path='' as $$
  select p_scope in ('student','club') and t.kind<>'university' and m.thread_id=t.id
    and m.removed is null and m.author<>auth.uid()
    and campuslink_private.student_profile_complete(m.author)
    and m.created_at>=campuslink_private.message_access(t,p_scope,p_club,false,statement_timestamp())
    and (t.kind not in ('club','membership')
      or campuslink_private.message_access(t,p_scope,p_club,true,statement_timestamp()) is not null)
    and (t.kind<>'group'
      or campuslink_private.club_message_start(t.subject,m.author,statement_timestamp()) is not null)
    and exists(select from campuslink_private.peer_avatar_consents p where p.student_id=m.author and p.feature='messaging')
$$;

create function public.get_club_member_avatar(p_club uuid,p_member uuid)
returns text language sql stable security definer set search_path='' as $$
  select a.canonical_path from campuslink_private.identity_photo_slots s
  join campuslink_private.identity_photo_assets a on a.id=s.active_asset_id
  where s.kind='student_avatar' and s.subject_id=p_member and a.state='validated'
    and campuslink_private.club_peer_avatar_access(p_club,p_member)
$$;

create function campuslink_private.club_post_peer_avatar_access(p_author uuid,p_post uuid)
returns boolean language sql stable set search_path='' as $$
  select p_author<>auth.uid() and campuslink_private.is_verified_student(p_author)
    and campuslink_private.can_read_club_post(p_post,auth.uid(),statement_timestamp())
    and exists(select from campuslink_private.peer_avatar_consents p where p.student_id=p_author and p.feature='clubs')
$$;

create function public.get_club_post_author_avatar(p_post uuid)
returns text language sql stable security definer set search_path='' as $$
  select a.canonical_path from public.club_posts p
  join campuslink_private.identity_photo_slots s on s.kind='student_avatar' and s.subject_id=p.author_id
  join campuslink_private.identity_photo_assets a on a.id=s.active_asset_id and a.state='validated'
  where p.id=p_post and campuslink_private.club_post_peer_avatar_access(p.author_id,p.id)
$$;

create function public.get_conversation_message_avatars(p_scope text,p_club uuid,p_thread uuid,p_messages bigint[])
returns table(message_id text, path text) language sql stable security definer set search_path='' as $$
  select m.id::text,a.canonical_path from campuslink_private.messages m
  join campuslink_private.message_threads t on t.id=m.thread_id
  join campuslink_private.identity_photo_slots s on s.kind='student_avatar' and s.subject_id=m.author
  join campuslink_private.identity_photo_assets a on a.id=s.active_asset_id and a.state='validated'
  where t.id=p_thread and cardinality(p_messages)<=41 and m.id=any(p_messages)
    and campuslink_private.message_peer_avatar_access(t,m,p_scope,p_club)
$$;

create function campuslink_private.additional_peer_avatar_object(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select storage.allow_any_operation(array['object.get_authenticated','object.get_authenticated_info'])
    and exists(select from campuslink_private.identity_photo_assets a
      join campuslink_private.identity_photo_slots s on s.active_asset_id=a.id
      where a.bucket='student-avatars' and a.kind='student_avatar' and a.state='validated'
        and a.canonical_path=p_path and a.subject_id<>auth.uid()
        and (exists(select from campuslink_private.peer_avatar_consents p
          where p.student_id=a.subject_id and p.feature='clubs'
            and (exists(select from public.clubs c where c.status='active'
              and campuslink_private.club_peer_avatar_access(c.id,a.subject_id))
            or exists(select from public.club_posts cp where cp.author_id=a.subject_id and not cp.is_deleted
              and campuslink_private.club_post_peer_avatar_access(a.subject_id,cp.id))))
        or exists(select from campuslink_private.peer_avatar_consents p
          where p.student_id=a.subject_id and p.feature='messaging'
            and exists(select from campuslink_private.messages m
              join campuslink_private.message_threads t on t.id=m.thread_id
              where m.author=a.subject_id and m.removed is null
                and (campuslink_private.message_peer_avatar_access(t,m,'student',null)
                  or campuslink_private.message_peer_avatar_access(t,m,'club',t.subject))))))
$$;

revoke all on function campuslink_private.club_peer_avatar_access(uuid,uuid),
  campuslink_private.club_post_peer_avatar_access(uuid,uuid),public.get_club_post_author_avatar(uuid),
  campuslink_private.message_peer_avatar_access(campuslink_private.message_threads,campuslink_private.messages,text,uuid),
  campuslink_private.additional_peer_avatar_object(text),public.get_my_peer_avatar_consents(),
  public.set_my_peer_avatar_consent(text,boolean),public.get_club_member_avatar(uuid,uuid),
  public.get_conversation_message_avatars(text,uuid,uuid,bigint[]) from public,anon,authenticated,service_role;
grant execute on function campuslink_private.additional_peer_avatar_object(text),public.get_my_peer_avatar_consents(),
  public.set_my_peer_avatar_consent(text,boolean),public.get_club_member_avatar(uuid,uuid),public.get_club_post_author_avatar(uuid),
  public.get_conversation_message_avatars(text,uuid,uuid,bigint[]) to authenticated;

create policy identity_photo_additional_peer_read on storage.objects for select to authenticated using(
  bucket_id='student-avatars' and campuslink_private.additional_peer_avatar_object(name));
alter policy identity_photo_read_guard on storage.objects to authenticated using(
  bucket_id not in ('student-avatars','club-avatars','club-covers')
  or public.identity_photo_object_access(bucket_id,name,'read')
  or (bucket_id='student-avatars' and (campuslink_private.marketplace_peer_avatar_object(name)
    or campuslink_private.additional_peer_avatar_object(name))));

commit;
