begin;
set local lock_timeout='5s';

create function campuslink_private.current_leadership_protection(p_club uuid)
returns campuslink_private.administrative_decisions
language sql stable set search_path='' as $$
  select d from campuslink_private.administrative_decisions d
  join public.club_leadership_invitations i on i.id::text=d.after_values->>'invitation_id'
  where d.entity_type='club_leadership' and d.entity_id=p_club and d.protected and d.action='nominated'
    and i.status in ('pending','accepted')
    and not exists(select from campuslink_private.administrative_decisions reversal where reversal.reverses_id=d.id)
  order by d.recorded_at desc,d.id desc limit 1;
$$;

create function campuslink_private.guard_protected_club_leadership()
returns trigger language plpgsql security definer set search_path='' as $$
declare prior campuslink_private.administrative_decisions;
begin
  if new.leader_id is not distinct from old.leader_id and new.leadership_revision=old.leadership_revision then return new; end if;
  prior := campuslink_private.current_leadership_protection(old.id);
  if prior.id is null then return new; end if;
  -- Acceptance fulfils the existing protected decision. The original nominee
  -- and issuing administrator have already been validated under the Club lock.
  if old.leader_id is null and new.leader_id=auth.uid() and exists(
    select from public.club_leadership_invitations i
    where i.id::text=prior.after_values->>'invitation_id' and i.vacancy_token=old.leadership_revision
      and i.status='accepted' and i.nominee_id=new.leader_id
  ) then return new; end if;
  if campuslink_private.lock_administrator_authority(auth.uid()) is distinct from 'super_administrator' then
    raise exception using errcode='42501',message='This Club leadership decision is protected.';
  end if;
  return new;
end;
$$;
create trigger protect_club_leadership before update of leader_id,leadership_revision on public.clubs
  for each row execute function campuslink_private.guard_protected_club_leadership();

create function campuslink_private.record_club_leadership_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  authority text;
  prior campuslink_private.administrative_decisions;
  actor uuid:=auth.uid();
begin
  if tg_op='INSERT' then
    authority:=campuslink_private.lock_administrator_authority(actor);
    if authority is null or actor is distinct from new.administrator_id then
      raise exception using errcode='42501',message='Leadership nomination requires administrator authority.';
    end if;
    prior:=campuslink_private.current_leadership_protection(new.club_id);
    if prior.id is not null and authority<>'super_administrator' then
      raise exception using errcode='42501',message='This Club leadership decision is protected.';
    end if;
    insert into campuslink_private.administrative_decisions
      (module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,reason,before_values,after_values,protected,reverses_id)
    values ('clubs','nominated','club_leadership',new.club_id,actor,new.administrator_name,authority,new.reason,
      jsonb_build_object('leader_id',new.outgoing_leader_id),
      jsonb_build_object('nominee_id',new.nominee_id,'invitation_id',new.id,'status',new.status),
      authority='super_administrator',prior.id);
  elsif new.status is distinct from old.status then
    select * into prior from campuslink_private.administrative_decisions d
    where d.entity_type='club_leadership' and d.entity_id=old.club_id
      and d.action='nominated' and d.after_values->>'invitation_id'=old.id::text;
    if new.status='cancelled' then
      authority:=campuslink_private.lock_administrator_authority(actor);
      if authority is null or (prior.protected and authority<>'super_administrator') then
        raise exception using errcode='42501',message='This Club leadership decision is protected.';
      end if;
    else
      authority:=campuslink_private.administrator_authority(actor);
    end if;
    insert into campuslink_private.administrative_decisions
      (module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,reason,before_values,after_values,reverses_id)
    values ('clubs',new.status,'club_leadership',new.club_id,actor,
      campuslink_private.account_actor_name(actor),coalesce(authority,case when actor is null then 'system' else 'non_administrative' end),
      new.cancellation_reason,jsonb_build_object('status',old.status),
      jsonb_build_object('status',new.status,'invitation_id',new.id),
      case when new.status='cancelled' then prior.id end);
  end if;
  return new;
end;
$$;
create trigger record_club_leadership_decision after insert or update of status on public.club_leadership_invitations
  for each row execute function campuslink_private.record_club_leadership_decision();

create function campuslink_private.record_forum_archive_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare authority text:=campuslink_private.lock_administrator_authority(auth.uid());
begin
  if authority is null or new.moderator_id is distinct from auth.uid() then
    raise exception using errcode='42501',message='Forum archive requires administrator authority.';
  end if;
  insert into campuslink_private.administrative_decisions
    (module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,reason,before_values,after_values,protected)
  values ('forums','archived','academic_question',new.question_id,new.moderator_id,new.moderator_name,authority,new.reason,
    '{"status":"active"}','{"status":"archived"}',authority='super_administrator');
  return new;
end;
$$;
create trigger record_forum_archive_decision after insert on campuslink_private.academic_archives
  for each row execute function campuslink_private.record_forum_archive_decision();

create function campuslink_private.preserve_protected_forum_archive()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.archived_at is not null and exists(select from campuslink_private.administrative_decisions d
    where d.entity_type='academic_question' and d.entity_id=old.id and d.action='archived' and d.protected) then
    raise exception using errcode='PT422',message='No reversal is defined for this protected Forum archive.';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
create trigger preserve_protected_forum_archive before update of archived_at or delete on campuslink_private.academic_questions
  for each row execute function campuslink_private.preserve_protected_forum_archive();

revoke all on function campuslink_private.current_leadership_protection(uuid),
  campuslink_private.guard_protected_club_leadership(),campuslink_private.record_club_leadership_decision(),
  campuslink_private.record_forum_archive_decision(),campuslink_private.preserve_protected_forum_archive()
  from public,anon,authenticated,service_role;

create function campuslink_private.current_club_post_protection(p_post uuid)
returns campuslink_private.administrative_decisions
language sql stable set search_path='' as $$
  select d from campuslink_private.administrative_decisions d
  where d.entity_type='club_post' and d.entity_id=p_post and d.protected
    and not exists(select from campuslink_private.administrative_decisions reversal where reversal.reverses_id=d.id)
  order by d.recorded_at desc,d.id desc limit 1;
$$;

create function campuslink_private.guard_protected_club_post()
returns trigger language plpgsql security definer set search_path='' as $$
declare prior campuslink_private.administrative_decisions;
begin
  prior:=campuslink_private.current_club_post_protection(old.id);
  if prior.id is null then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;
  if tg_op='DELETE' then
    raise exception using errcode='42501',message='A protected Club post cannot be deleted.';
  end if;
  if new.is_deleted is distinct from old.is_deleted then
    raise exception using errcode='42501',message='A protected Club post cannot be deleted.';
  end if;
  if new.is_archived is distinct from old.is_archived
     and campuslink_private.lock_administrator_authority(auth.uid()) is distinct from 'super_administrator' then
    raise exception using errcode='42501',message='This Club post moderation decision is protected.';
  end if;
  return new;
end;
$$;
create trigger guard_protected_club_post before update of is_archived,is_deleted or delete on public.club_posts
  for each row execute function campuslink_private.guard_protected_club_post();

create function campuslink_private.record_club_post_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  authority text:=campuslink_private.lock_administrator_authority(auth.uid());
  prior campuslink_private.administrative_decisions;
begin
  if authority is null or new.administrator_id is distinct from auth.uid() then
    raise exception using errcode='42501',message='Club post moderation requires administrator authority.';
  end if;
  prior:=campuslink_private.current_club_post_protection(new.post_id);
  insert into campuslink_private.administrative_decisions
    (module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,reason,before_values,after_values,protected,reverses_id)
  values ('clubs',new.action,'club_post',new.post_id,new.administrator_id,new.administrator_name_snapshot,authority,new.reason,
    jsonb_build_object('archived',new.action='unarchived','version',new.previous_version),
    jsonb_build_object('archived',new.action='archived','version',new.new_version),
    authority='super_administrator',prior.id);
  return new;
end;
$$;
create trigger record_club_post_decision after insert on public.club_post_moderation_history
  for each row execute function campuslink_private.record_club_post_decision();
revoke all on function campuslink_private.current_club_post_protection(uuid),
  campuslink_private.guard_protected_club_post(),campuslink_private.record_club_post_decision()
  from public,anon,authenticated,service_role;
commit;
