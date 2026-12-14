begin;
set local lock_timeout='5s';

-- Existing Club operations hold the Club row before writing a decision or history.
-- Only the exact inverse transition is currently recognized as a protected reversal.
create function campuslink_private.current_club_status_protection(p_club uuid)
returns campuslink_private.administrative_decisions
language sql stable set search_path='' as $$
  select d from campuslink_private.administrative_decisions d
  where d.entity_type='club' and d.entity_id=p_club and d.action='status_changed' and d.protected
    and not exists(select from campuslink_private.administrative_decisions reversal where reversal.reverses_id=d.id)
  order by d.recorded_at desc,d.id desc limit 1;
$$;

create function campuslink_private.guard_protected_club_status()
returns trigger language plpgsql security definer set search_path='' as $$
declare prior campuslink_private.administrative_decisions;
begin
  if new.status is not distinct from old.status then return new; end if;
  prior := campuslink_private.current_club_status_protection(old.id);
  if prior.id is not null then
    if campuslink_private.lock_administrator_authority(auth.uid()) is distinct from 'super_administrator' then
      raise exception using errcode='42501',message='This Club status decision is protected.';
    end if;
    if new.status is distinct from prior.before_values->>'status' or old.status is distinct from prior.after_values->>'status' then
      raise exception using errcode='PT422',message='No eligible reversal is defined for this protected Club status transition.';
    end if;
  end if;
  return new;
end;
$$;
create trigger protect_club_status before update of status on public.clubs
  for each row execute function campuslink_private.guard_protected_club_status();

create function campuslink_private.record_club_status_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  authority text := campuslink_private.lock_administrator_authority(auth.uid());
  prior campuslink_private.administrative_decisions;
begin
  if authority is null or new.administrator_id is distinct from auth.uid() then
    raise exception using errcode='42501',message='Club status requires administrator authority.';
  end if;
  prior := campuslink_private.current_club_status_protection(new.club_id);
  insert into campuslink_private.administrative_decisions
    (module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,reason,before_values,after_values,protected,reverses_id)
  values ('clubs','status_changed','club',new.club_id,new.administrator_id,
    campuslink_private.account_actor_name(new.administrator_id),authority,new.reason,
    jsonb_build_object('status',new.previous_status),jsonb_build_object('status',new.new_status),
    authority='super_administrator',prior.id);
  return new;
end;
$$;
create trigger record_club_status_decision after insert on public.club_status_history
  for each row execute function campuslink_private.record_club_status_decision();

create function campuslink_private.record_university_announcement_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare authority text := campuslink_private.lock_administrator_authority(auth.uid());
begin
  if authority is null or new.actor is distinct from auth.uid() then
    raise exception using errcode='42501',message='Announcement changes require administrator authority.';
  end if;
  insert into campuslink_private.administrative_decisions
    (module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,reason,before_values,after_values,protected)
  values ('announcements',new.action,'university_announcement',new.announcement_id,new.actor,
    campuslink_private.account_actor_name(new.actor),authority,new.reason,
    jsonb_build_object('version',new.version-1),jsonb_build_object('version',new.version),
    new.action='archive' and authority='super_administrator');
  return new;
end;
$$;
create trigger record_university_announcement_decision after insert on campuslink_private.university_announcement_audit
  for each row execute function campuslink_private.record_university_announcement_decision();

-- The current announcement contract makes archive terminal for every role.
create function campuslink_private.preserve_archived_announcement()
returns trigger language plpgsql security definer set search_path='' as $$
declare normalized_body text;
begin
  if tg_op<>'INSERT' and old.status='archived' and exists(select from campuslink_private.administrative_decisions d
    where d.entity_type='university_announcement' and d.entity_id=old.id and d.action='archive' and d.protected) then
    raise exception using errcode='42501',message='This announcement archive decision is protected.';
  end if;
  if tg_op='DELETE' then return old; end if;
  -- Compare text in the private source table. Keep content out of the ledger,
  -- and serialize an archive against a concurrent copy under a new UUID.
  normalized_body:=lower(btrim(regexp_replace(new.body,'[[:space:]]+',' ','g')));
  perform pg_advisory_xact_lock(hashtextextended(normalized_body,214008));
  if exists(select from campuslink_private.university_announcements a
    join campuslink_private.administrative_decisions d on d.entity_id=a.id
    where a.id<>new.id and a.status='archived' and d.entity_type='university_announcement'
      and d.action='archive' and d.protected
      and lower(btrim(regexp_replace(a.body,'[[:space:]]+',' ','g')))=normalized_body) then
    raise exception using errcode='PT422',message='This content repeats a protected announcement archive.';
  end if;
  return new;
end;
$$;
create trigger preserve_archived_announcement before insert or update of status,body or delete on campuslink_private.university_announcements
  for each row execute function campuslink_private.preserve_archived_announcement();

revoke all on function campuslink_private.current_club_status_protection(uuid),
  campuslink_private.guard_protected_club_status(),campuslink_private.record_club_status_decision(),
  campuslink_private.record_university_announcement_decision(),campuslink_private.preserve_archived_announcement()
  from public,anon,authenticated,service_role;

commit;
