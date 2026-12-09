begin;
set local lock_timeout = '5s';

create table campuslink_private.identity_photo_rollout (
  singleton boolean primary key default true check(singleton),
  uploads_enabled boolean not null default false
);
insert into campuslink_private.identity_photo_rollout default values;

create table campuslink_private.identity_photo_slots (
  kind text not null check(kind in ('student_avatar','club_avatar','club_cover')),
  subject_id uuid not null,
  version bigint not null default 0 check(version >= 0),
  active_asset_id uuid,
  primary key(kind,subject_id)
);

create table campuslink_private.identity_photo_assets (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  subject_id uuid not null,
  actor_id uuid not null,
  request_id uuid not null,
  expected_version bigint not null check(expected_version >= 0),
  leadership_revision uuid,
  bucket text not null check(bucket in ('student-avatars','club-avatars','club-covers')),
  staged_path text not null,
  canonical_path text not null,
  mime_type text not null check(mime_type in ('image/jpeg','image/png','image/webp')),
  state text not null default 'reserved' check(state in ('reserved','validated','retired','rejected')),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  validated_at timestamptz,
  canonical_bytes integer,
  canonical_width integer,
  canonical_height integer,
  finalized_version bigint,
  foreign key(kind,subject_id) references campuslink_private.identity_photo_slots(kind,subject_id),
  unique(id,kind,subject_id), unique(actor_id,request_id), unique(bucket,staged_path), unique(bucket,canonical_path),
  check(expires_at > created_at),
  check(bucket = case kind when 'student_avatar' then 'student-avatars' when 'club_avatar' then 'club-avatars' else 'club-covers' end),
  check((kind='student_avatar') = (leadership_revision is null)),
  check(staged_path <> canonical_path),
  check(state <> 'validated' or (
    validated_at is not null and canonical_bytes is not null and canonical_width is not null and canonical_height is not null
    and canonical_bytes between 1 and (case when kind='club_cover' then 2097152 else 524288 end)
    and (case when kind='club_cover' then canonical_width=1600 and canonical_height=600
              else canonical_width=512 and canonical_height=512 end)))
);
alter table campuslink_private.identity_photo_slots add constraint identity_photo_active_slot_fk
  foreign key(active_asset_id,kind,subject_id) references campuslink_private.identity_photo_assets(id,kind,subject_id);
create unique index identity_photo_active_asset on campuslink_private.identity_photo_slots(active_asset_id) where active_asset_id is not null;
create index identity_photo_expiry on campuslink_private.identity_photo_assets(expires_at,id)
  where state in ('reserved','validated') and finalized_version is null;
create index identity_photo_actor_reservations on campuslink_private.identity_photo_assets(actor_id,created_at);

create table campuslink_private.identity_photo_reservation_actors (
  actor_id uuid primary key,
  last_attempt_at timestamptz not null
);

create table campuslink_private.identity_photo_preferences (
  student_id uuid primary key references auth.users(id) on delete cascade,
  allow_feature_display boolean not null default false
);

create table campuslink_private.club_branding_delegations (
  appointment_id uuid primary key references public.club_officer_appointments(id) on delete cascade,
  leadership_revision uuid not null,
  granted_by uuid not null
);

create table campuslink_private.identity_photo_audit (
  id bigint generated always as identity primary key,
  kind text not null,
  subject_id uuid not null,
  asset_id uuid references campuslink_private.identity_photo_assets(id),
  actor_id uuid,
  action text not null,
  reason text,
  recorded_at timestamptz not null default clock_timestamp()
);

create table campuslink_private.identity_photo_cleanup (
  asset_id uuid not null references campuslink_private.identity_photo_assets(id),
  variant text not null check(variant in ('staged','canonical')),
  due_at timestamptz not null,
  lease_token uuid,
  lease_until timestamptz,
  attempts integer not null default 0,
  completed_at timestamptz,
  recheck_at timestamptz,
  primary key(asset_id,variant),
  check((lease_token is null)=(lease_until is null)),
  check((completed_at is null)=(recheck_at is null))
);
create index identity_photo_cleanup_due on campuslink_private.identity_photo_cleanup(due_at,asset_id,variant) where completed_at is null;
create index identity_photo_cleanup_recheck_due on campuslink_private.identity_photo_cleanup(recheck_at,asset_id,variant)
  where completed_at is not null;

create table campuslink_private.identity_photo_reports (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references campuslink_private.identity_photo_assets(id),
  reporter uuid not null,
  reason text not null check(char_length(btrim(reason)) between 1 and 1000),
  created_at timestamptz not null default clock_timestamp(),
  resolved_at timestamptz,
  unique(asset_id,reporter)
);

do $$
declare t text;
begin
  foreach t in array array['identity_photo_rollout','identity_photo_slots','identity_photo_assets',
    'identity_photo_preferences','club_branding_delegations','identity_photo_audit',
    'identity_photo_cleanup','identity_photo_reports','identity_photo_reservation_actors'] loop
    execute format('alter table campuslink_private.%I enable row level security',t);
    execute format('revoke all on campuslink_private.%I from public, anon, authenticated, service_role',t);
  end loop;
end $$;

create function campuslink_private.identity_photo_audit_immutable() returns trigger
language plpgsql set search_path='' as $$
begin raise exception using errcode='42501',message='Photo audit rows are immutable.'; end $$;
create trigger identity_photo_audit_immutable before update or delete on campuslink_private.identity_photo_audit
  for each row execute function campuslink_private.identity_photo_audit_immutable();

create function campuslink_private.identity_photo_guard_slot() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.active_asset_id is not null and not exists (
    select 1 from campuslink_private.identity_photo_assets a
    where a.id=new.active_asset_id and a.kind=new.kind and a.subject_id=new.subject_id and a.state='validated'
  ) then raise exception using errcode='23514',message='An active photo must be validated for this slot.'; end if;
  return new;
end $$;
create trigger identity_photo_guard_slot before insert or update of active_asset_id,kind,subject_id
  on campuslink_private.identity_photo_slots for each row execute function campuslink_private.identity_photo_guard_slot();

create function campuslink_private.identity_photo_can_manage(p_kind text,p_subject uuid,p_actor uuid,p_at timestamptz)
returns boolean language sql stable set search_path='' as $$
  select campuslink_private.is_verified_student(p_actor) and case
    when p_kind='student_avatar' then coalesce(p_subject=p_actor,false)
    when p_kind in ('club_avatar','club_cover') then exists (
      select 1 from public.clubs c where c.id=p_subject and c.status='active'
        and campuslink_private.is_verified_student(c.leader_id) and
        (c.leader_id=p_actor or exists (
          select 1 from public.club_officer_appointments o
          join campuslink_private.club_branding_delegations d on d.appointment_id=o.id
          where o.club_id=c.id and o.student_id=p_actor and o.status='accepted'
            and d.leadership_revision=c.leadership_revision and d.granted_by=c.leader_id
            and campuslink_private.officer_membership_current(c.id,p_actor,o.membership_term_id,p_at)
        ))
    ) else false end
$$;

-- Serialize Club mutations with the existing Club-first lifecycle lock.
create function campuslink_private.lock_identity_photo_manager(p_kind text,p_subject uuid)
returns uuid language plpgsql set search_path='' as $$
declare revision uuid;
begin
  if p_kind in ('club_avatar','club_cover') then
    select c.leadership_revision into revision from public.clubs c where c.id=p_subject for update;
  end if;
  if campuslink_private.identity_photo_can_manage(p_kind,p_subject,auth.uid(),clock_timestamp()) is not true then
    raise exception using errcode='42501',message='Photo management is unavailable.';
  end if;
  return revision;
end $$;

create function public.set_club_branding_permission(p_club_id uuid,p_appointment_id uuid,p_enabled boolean)
returns void language plpgsql security definer set search_path='' as $$
declare c public.clubs; o public.club_officer_appointments;
begin
  select * into c from public.clubs where id=p_club_id for update;
  if not campuslink_private.is_verified_student() or c.status is distinct from 'active'
     or c.leader_id is distinct from auth.uid() or p_enabled is null then
    raise exception using errcode='42501',message='Current active Club Leader required.';
  end if;
  select * into o from public.club_officer_appointments where id=p_appointment_id and club_id=c.id for update;
  if not found or (p_enabled and (o.status <> 'accepted' or not campuslink_private.is_verified_student(o.student_id)
    or not campuslink_private.officer_membership_current(c.id,o.student_id,o.membership_term_id,clock_timestamp()))) then
    raise exception using errcode='42501',message='Eligible appointment required.';
  end if;
  if p_enabled then
    insert into campuslink_private.club_branding_delegations values(o.id,c.leadership_revision,auth.uid())
      on conflict (appointment_id) do update set leadership_revision=excluded.leadership_revision,granted_by=excluded.granted_by;
  else
    delete from campuslink_private.club_branding_delegations where appointment_id=o.id;
  end if;
  insert into campuslink_private.identity_photo_audit(kind,subject_id,actor_id,action,reason)
    values('club_branding',c.id,auth.uid(),case when p_enabled then 'delegated' else 'revoked' end,o.id::text);
end $$;

-- An opt-in is recorded independently. Future feature-specific authorized reads
-- need their own scope checks; the generic read below remains self-only for students.
create function public.set_my_avatar_feature_visibility(p_opt_in boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not campuslink_private.is_verified_student() or p_opt_in is null then
    raise exception using errcode='42501',message='Verified student required.';
  end if;
  insert into campuslink_private.identity_photo_preferences values(auth.uid(),p_opt_in)
  on conflict(student_id) do update set allow_feature_display=excluded.allow_feature_display;
  insert into campuslink_private.identity_photo_audit(kind,subject_id,actor_id,action)
    values('student_avatar',auth.uid(),auth.uid(),case when p_opt_in then 'opted_in' else 'opted_out' end);
end $$;

create function campuslink_private.identity_photo_can_read(p_kind text,p_subject uuid)
returns boolean language sql stable set search_path='' as $$
  select campuslink_private.is_verified_student() and case
    when p_kind='student_avatar' then coalesce(auth.uid()=p_subject,false)
    when p_kind in ('club_avatar','club_cover') then exists(
      select 1 from public.clubs where id=p_subject and status='active')
    else false end
$$;

create function public.get_identity_photo(p_kind text,p_subject uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if campuslink_private.identity_photo_can_read(p_kind,p_subject) is not true then
    raise exception using errcode='42501',message='Photo unavailable.';
  end if;
  select jsonb_build_object('version',s.version,'asset_id',a.id,'bucket',a.bucket,'path',a.canonical_path)
    into result from campuslink_private.identity_photo_slots s
    left join campuslink_private.identity_photo_assets a on a.id=s.active_asset_id and a.state='validated'
    where s.kind=p_kind and s.subject_id=p_subject;
  return coalesce(result,jsonb_build_object('version',0,'asset_id',null,'bucket',null,'path',null))
    || jsonb_build_object('can_manage',campuslink_private.identity_photo_can_manage(p_kind,p_subject,auth.uid(),statement_timestamp()),
      'uploads_enabled',(select uploads_enabled from campuslink_private.identity_photo_rollout),
      'allow_feature_display', case when p_kind='student_avatar' then coalesce((select allow_feature_display
        from campuslink_private.identity_photo_preferences where student_id=auth.uid()),false) end);
end $$;

create function campuslink_private.identity_photo_require_uploads() returns void
language plpgsql stable set search_path='' as $$
begin
  if not exists(select 1 from campuslink_private.identity_photo_rollout where uploads_enabled) then
    raise exception using errcode='PT503',message='Photo processing is not enabled.';
  end if;
end $$;

create function public.reserve_identity_photo(p_kind text,p_subject uuid,p_version bigint,p_request_id uuid,p_mime text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s campuslink_private.identity_photo_slots; a campuslink_private.identity_photo_assets;
  actor uuid:=auth.uid(); revision uuid; key uuid:=gen_random_uuid(); suffix text; bucket_name text;
  reserved_at timestamptz;
begin
  if not campuslink_private.is_verified_student() then
    raise exception using errcode='42501',message='Verified student required.';
  end if;
  perform campuslink_private.identity_photo_require_uploads();
  -- Order is actor, Club, slot. A write to the actor row serializes quotas
  -- across slots and makes concurrent stale snapshots fail at stricter isolation.
  insert into campuslink_private.identity_photo_reservation_actors(actor_id,last_attempt_at)
    values(actor,clock_timestamp())
    on conflict (actor_id) do update set last_attempt_at=excluded.last_attempt_at;
  revision:=campuslink_private.lock_identity_photo_manager(p_kind,p_subject);
  suffix:=case p_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' end;
  if suffix is null or p_request_id is null or p_version is null or p_version<0 then
    raise exception using errcode='22023',message='Invalid photo reservation.';
  end if;
  insert into campuslink_private.identity_photo_slots(kind,subject_id) values(p_kind,p_subject) on conflict do nothing;
  select * into s from campuslink_private.identity_photo_slots where kind=p_kind and subject_id=p_subject for update;
  select * into a from campuslink_private.identity_photo_assets where actor_id=auth.uid() and request_id=p_request_id;
  if found then
    if (a.kind,a.subject_id,a.expected_version,a.mime_type) is distinct from (p_kind,p_subject,p_version,p_mime)
       or a.leadership_revision is distinct from revision or a.state <> 'reserved' or a.expires_at<=clock_timestamp()
       or s.version<>p_version then
      raise exception using errcode='PT409',message='Reservation no longer matches this request.';
    end if;
  else
    if s.version<>p_version then raise exception using errcode='PT409',message='Photo slot changed.'; end if;
    reserved_at:=clock_timestamp();
    if (select count(*) from campuslink_private.identity_photo_assets x
        where x.actor_id=actor and x.created_at>reserved_at-interval '1 hour')>=20
       or (select count(*) from campuslink_private.identity_photo_assets x
        where x.actor_id=actor and x.created_at>reserved_at-interval '15 minutes'
          and x.state in ('reserved','validated') and x.finalized_version is null and x.expires_at>reserved_at)>=8 then
      raise exception using errcode='PT429',message='Photo reservation rate limit reached.';
    end if;
    if (select count(*) from campuslink_private.identity_photo_assets x where x.kind=p_kind and x.subject_id=p_subject
        and x.state in ('reserved','validated') and x.finalized_version is null and x.expires_at>reserved_at)>=4 then
      raise exception using errcode='PT429',message='Too many pending photo reservations.';
    end if;
    bucket_name:=case p_kind when 'student_avatar' then 'student-avatars' when 'club_avatar' then 'club-avatars' else 'club-covers' end;
    insert into campuslink_private.identity_photo_assets(id,kind,subject_id,actor_id,request_id,expected_version,
      leadership_revision,bucket,staged_path,canonical_path,mime_type,created_at,expires_at)
    values(key,p_kind,p_subject,auth.uid(),p_request_id,p_version,revision,bucket_name,
      'staged/'||key||'.'||suffix,'active/'||key||'.'||suffix,p_mime,reserved_at,reserved_at+interval '15 minutes') returning * into a;
    insert into campuslink_private.identity_photo_audit(kind,subject_id,asset_id,actor_id,action)
      values(p_kind,p_subject,a.id,auth.uid(),'reserved');
  end if;
  return jsonb_build_object('asset_id',a.id,'bucket',a.bucket,'path',a.staged_path,'expires_at',a.expires_at);
end $$;

create function campuslink_private.identity_photo_retire(p_asset uuid,p_state text,p_actor uuid,p_reason text default null)
returns void language plpgsql set search_path='' as $$
declare a campuslink_private.identity_photo_assets;
begin
  if p_state not in ('retired','rejected') then raise exception 'Invalid retirement state'; end if;
  select * into a from campuslink_private.identity_photo_assets where id=p_asset for update;
  if not found or a.state in ('retired','rejected') then return; end if;
  if exists(select 1 from campuslink_private.identity_photo_slots where active_asset_id=p_asset) then
    raise exception using errcode='PT409',message='Active photos must be detached first.';
  end if;
  update campuslink_private.identity_photo_assets set state=p_state where id=p_asset;
  insert into campuslink_private.identity_photo_cleanup(asset_id,variant,due_at)
    select p_asset,v,greatest(clock_timestamp(),a.expires_at+interval '10 minutes')
    from unnest(array['staged','canonical']) v on conflict do nothing;
  insert into campuslink_private.identity_photo_audit(kind,subject_id,asset_id,actor_id,action,reason)
    values(a.kind,a.subject_id,a.id,p_actor,p_state,p_reason);
end $$;

create function public.abandon_identity_photo(p_asset_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare a campuslink_private.identity_photo_assets;
begin
  select * into a from campuslink_private.identity_photo_assets where id=p_asset_id and actor_id=auth.uid() for update;
  -- The former uploader can abandon only their own uncommitted work.
  if not found or not campuslink_private.is_verified_student() or a.finalized_version is not null then
    raise exception using errcode='42501',message='Reservation unavailable.';
  end if;
  perform campuslink_private.identity_photo_retire(a.id,'retired',auth.uid(),'abandoned');
end $$;

create function public.finalize_identity_photo(p_asset_id uuid,p_version bigint) returns bigint
language plpgsql security definer set search_path='' as $$
declare a campuslink_private.identity_photo_assets; s campuslink_private.identity_photo_slots; revision uuid;
begin
  select * into a from campuslink_private.identity_photo_assets where id=p_asset_id and actor_id=auth.uid();
  if not found then raise exception using errcode='42501',message='Reservation unavailable.'; end if;
  revision:=campuslink_private.lock_identity_photo_manager(a.kind,a.subject_id);
  perform campuslink_private.identity_photo_require_uploads();
  select * into s from campuslink_private.identity_photo_slots where kind=a.kind and subject_id=a.subject_id for update;
  select * into a from campuslink_private.identity_photo_assets where id=p_asset_id for update;
  if a.leadership_revision is distinct from revision or a.expected_version is distinct from p_version then
    raise exception using errcode='PT409',message='Reservation or leadership changed.';
  end if;
  if a.finalized_version is not null then return a.finalized_version; end if;
  if s.version<>p_version then raise exception using errcode='PT409',message='Photo slot changed.'; end if;
  if a.state<>'validated' or a.expires_at<=clock_timestamp() then
    raise exception using errcode='PT422',message='Current trusted validation is required.';
  end if;
  if not exists(select 1 from storage.objects o where o.bucket_id=a.bucket and o.name=a.canonical_path
    and o.metadata->>'size'=a.canonical_bytes::text and o.metadata->>'mimetype'=a.mime_type
    and to_jsonb(o)->>'archived_at' is null
    and coalesce(to_jsonb(o)->>'is_delete_marker','false')='false') then
    raise exception using errcode='PT422',message='Validated Storage object is no longer available.';
  end if;
  update campuslink_private.identity_photo_slots set active_asset_id=a.id,version=version+1
    where kind=a.kind and subject_id=a.subject_id;
  update campuslink_private.identity_photo_assets set finalized_version=s.version+1 where id=a.id;
  if s.active_asset_id is not null then
    perform campuslink_private.identity_photo_retire(s.active_asset_id,'retired',auth.uid(),'replaced');
  end if;
  insert into campuslink_private.identity_photo_cleanup(asset_id,variant,due_at)
    values(a.id,'staged',a.expires_at+interval '10 minutes') on conflict do nothing;
  insert into campuslink_private.identity_photo_audit(kind,subject_id,asset_id,actor_id,action)
    values(a.kind,a.subject_id,a.id,auth.uid(),'published');
  return s.version+1;
end $$;

create function public.remove_identity_photo(p_kind text,p_subject uuid,p_version bigint) returns bigint
language plpgsql security definer set search_path='' as $$
declare s campuslink_private.identity_photo_slots;
begin
  perform campuslink_private.lock_identity_photo_manager(p_kind,p_subject);
  select * into s from campuslink_private.identity_photo_slots where kind=p_kind and subject_id=p_subject for update;
  if coalesce(s.version,0) is distinct from p_version then
    raise exception using errcode='PT409',message='Photo slot changed.';
  end if;
  if s.active_asset_id is null then return coalesce(s.version,0); end if;
  update campuslink_private.identity_photo_slots set active_asset_id=null,version=version+1
    where kind=p_kind and subject_id=p_subject;
  perform campuslink_private.identity_photo_retire(s.active_asset_id,'retired',auth.uid(),'removed');
  return s.version+1;
end $$;

-- This contract only hands a worker the paths assigned to a live reservation.
create function public.get_identity_photo_validation_job(p_asset_id uuid)
returns table(bucket text, staged_path text, canonical_path text, mime_type text, expires_at timestamptz)
language sql stable security definer set search_path='' as $$
  select a.bucket,a.staged_path,a.canonical_path,a.mime_type,a.expires_at
  from campuslink_private.identity_photo_assets a
  where a.id=p_asset_id and a.state='reserved' and a.expires_at>statement_timestamp()
    and exists(select 1 from campuslink_private.identity_photo_rollout where uploads_enabled)
    and campuslink_private.identity_photo_can_manage(a.kind,a.subject_id,a.actor_id,statement_timestamp())
    and (a.kind='student_avatar' or exists(select 1 from public.clubs c
      where c.id=a.subject_id and c.leadership_revision=a.leadership_revision))
$$;

-- Workers attest decoded bytes after a fresh, non-upsert canonical Storage API upload.
create function public.record_identity_photo_validation(p_asset_id uuid,p_accepted boolean,p_bytes integer,p_width integer,p_height integer)
returns void language plpgsql security definer set search_path='' as $$
declare a campuslink_private.identity_photo_assets;
begin
  perform campuslink_private.identity_photo_require_uploads();
  select * into a from campuslink_private.identity_photo_assets where id=p_asset_id for update;
  if not found or p_accepted is null then raise exception using errcode='22023',message='Invalid validation job.'; end if;
  if not p_accepted and a.state='rejected' then return; end if;
  if p_accepted and a.state='validated' and (a.canonical_bytes,a.canonical_width,a.canonical_height)
    is not distinct from (p_bytes,p_width,p_height) then return; end if;
  if a.state<>'reserved' or a.expires_at<=clock_timestamp() then
    raise exception using errcode='PT409',message='Validation job no longer active.';
  end if;
  if not p_accepted then
    perform campuslink_private.identity_photo_retire(a.id,'rejected',null,'trusted validation rejected');
    return;
  end if;
  if not campuslink_private.identity_photo_can_manage(a.kind,a.subject_id,a.actor_id,clock_timestamp())
    or (a.kind<>'student_avatar' and not exists(select 1 from public.clubs c
      where c.id=a.subject_id and c.leadership_revision=a.leadership_revision)) then
    raise exception using errcode='42501',message='Uploader is no longer authorized.';
  end if;
  if not exists(select 1 from storage.objects o where o.bucket_id=a.bucket and o.name=a.staged_path
      and to_jsonb(o)->>'archived_at' is null and coalesce(to_jsonb(o)->>'is_delete_marker','false')='false')
    or not exists(select 1 from storage.objects o where o.bucket_id=a.bucket and o.name=a.canonical_path
      and o.metadata->>'size'=p_bytes::text and o.metadata->>'mimetype'=a.mime_type
      and to_jsonb(o)->>'archived_at' is null and coalesce(to_jsonb(o)->>'is_delete_marker','false')='false') then
    raise exception using errcode='PT422',message='Validated Storage objects or metadata missing.';
  end if;
  update campuslink_private.identity_photo_assets set state='validated',validated_at=clock_timestamp(),
    canonical_bytes=p_bytes,canonical_width=p_width,canonical_height=p_height where id=a.id;
  insert into campuslink_private.identity_photo_audit(kind,subject_id,asset_id,action)
    values(a.kind,a.subject_id,a.id,'validated');
end $$;

-- The worker deletes through Storage API only. SKIP LOCKED and a lease allow
-- bounded retry after crashes. A leased path can never be newly published.
create function public.claim_identity_photo_cleanup(p_limit integer default 20)
returns table(asset_id uuid,variant text,lease_token uuid,bucket text,object_path text)
language plpgsql security definer set search_path='' as $$
declare expired uuid; orphan campuslink_private.identity_photo_slots;
  recheck record; object_exists boolean;
begin
  if p_limit is null or p_limit not between 1 and 100 then raise exception using errcode='22023',message='Invalid batch size.'; end if;
  for orphan in select s.* from campuslink_private.identity_photo_slots s
    where s.active_asset_id is not null and (
      (s.kind='student_avatar' and not exists(select 1 from auth.users u where u.id=s.subject_id)) or
      (s.kind<>'student_avatar' and not exists(select 1 from public.clubs c where c.id=s.subject_id)))
    order by s.kind,s.subject_id limit p_limit for update of s skip locked
  loop
    update campuslink_private.identity_photo_slots set active_asset_id=null,version=version+1
      where kind=orphan.kind and subject_id=orphan.subject_id;
    perform campuslink_private.identity_photo_retire(orphan.active_asset_id,'retired',null,'subject deleted');
  end loop;
  for expired in select a.id from campuslink_private.identity_photo_assets a
    where a.finalized_version is null and a.state in ('reserved','validated') and a.expires_at<=clock_timestamp()
    order by a.expires_at,a.id limit p_limit for update skip locked
  loop
    perform campuslink_private.identity_photo_retire(expired,'retired',null,'expired');
  end loop;
  -- Keep a tombstone for completed paths. A request authorized before expiry
  -- can complete after the first deletion/absence check and recreate metadata.
  for recheck in select q.asset_id,q.variant,a.bucket,
      case when q.variant='staged' then a.staged_path else a.canonical_path end as object_path
    from campuslink_private.identity_photo_cleanup q
    join campuslink_private.identity_photo_assets a on a.id=q.asset_id
    where q.completed_at is not null and q.recheck_at<=clock_timestamp()
      and ((q.variant='staged' and (a.finalized_version is not null or a.state in ('retired','rejected')))
        or (q.variant='canonical' and a.state in ('retired','rejected') and not exists(
          select 1 from campuslink_private.identity_photo_slots s where s.active_asset_id=a.id)))
    order by q.recheck_at,q.asset_id,q.variant limit p_limit for update of q skip locked
  loop
    select exists(select 1 from storage.objects o where o.bucket_id=recheck.bucket and o.name=recheck.object_path)
      into object_exists;
    update campuslink_private.identity_photo_cleanup q
      set completed_at=case when object_exists then null else q.completed_at end,
        recheck_at=case when not object_exists then clock_timestamp()+interval '24 hours' end,
        due_at=case when object_exists then clock_timestamp() else q.due_at end
      where (q.asset_id,q.variant)=(recheck.asset_id,recheck.variant);
  end loop;
  return query
  with selected as (
    select q.asset_id,q.variant
    from campuslink_private.identity_photo_cleanup q
    join campuslink_private.identity_photo_assets a on a.id=q.asset_id
    where q.completed_at is null and q.due_at<=clock_timestamp()
      and (q.lease_until is null or q.lease_until<=clock_timestamp())
      and ((q.variant='staged' and (a.finalized_version is not null or a.state in ('retired','rejected')))
        or (q.variant='canonical' and a.state in ('retired','rejected') and not exists(
          select 1 from campuslink_private.identity_photo_slots where active_asset_id=a.id)))
    order by q.due_at,q.asset_id,q.variant limit p_limit for update of q skip locked
  ), leased as (
    update campuslink_private.identity_photo_cleanup q set lease_token=gen_random_uuid(),
      lease_until=clock_timestamp()+interval '5 minutes',attempts=q.attempts+1
    from selected x where (q.asset_id,q.variant)=(x.asset_id,x.variant)
    returning q.asset_id,q.variant,q.lease_token
  )
  select l.asset_id,l.variant,l.lease_token,a.bucket,
    case when l.variant='staged' then a.staged_path else a.canonical_path end
  from leased l join campuslink_private.identity_photo_assets a on a.id=l.asset_id;
end $$;

create function public.finish_identity_photo_cleanup(p_asset_id uuid,p_variant text,p_lease uuid,p_removed boolean)
returns void language plpgsql security definer set search_path='' as $$
declare q campuslink_private.identity_photo_cleanup; a campuslink_private.identity_photo_assets; object_key text;
begin
  select * into q from campuslink_private.identity_photo_cleanup
    where asset_id=p_asset_id and variant=p_variant for update;
  if not found or p_lease is null or p_removed is null or q.lease_token is distinct from p_lease
    or q.lease_until<=clock_timestamp() then raise exception using errcode='PT409',message='Cleanup lease changed.'; end if;
  select * into a from campuslink_private.identity_photo_assets where id=p_asset_id;
  object_key:=case when p_variant='staged' then a.staged_path else a.canonical_path end;
  if p_removed and exists(select 1 from storage.objects where bucket_id=a.bucket and name=object_key) then
    raise exception using errcode='PT409',message='Object still exists; complete deletion through Storage.';
  end if;
  update campuslink_private.identity_photo_cleanup set lease_token=null,lease_until=null,
    completed_at=case when p_removed then clock_timestamp() end,
    recheck_at=case when p_removed then clock_timestamp()+interval '1 hour' end,
    due_at=case when p_removed then due_at else clock_timestamp()+least(attempts,12)*interval '5 minutes' end
    where asset_id=p_asset_id and variant=p_variant;
end $$;

-- No general administrator photo-read override. Reporting an own avatar here
-- authorizes removal review, not disclosure of the private avatar binary.
create function public.report_identity_photo(p_asset_id uuid,p_reason text) returns uuid
language plpgsql security definer set search_path='' as $$
declare a campuslink_private.identity_photo_assets; result uuid;
begin
  select x.* into a from campuslink_private.identity_photo_assets x
    join campuslink_private.identity_photo_slots s on s.active_asset_id=x.id
    where x.id=p_asset_id and x.state='validated';
  if not found or campuslink_private.identity_photo_can_read(a.kind,a.subject_id) is not true then
    raise exception using errcode='42501',message='Photo unavailable.';
  end if;
  insert into campuslink_private.identity_photo_reports(asset_id,reporter,reason)
    values(a.id,auth.uid(),btrim(p_reason)) on conflict(asset_id,reporter) do nothing returning id into result;
  if result is null then select id into result from campuslink_private.identity_photo_reports
    where asset_id=a.id and reporter=auth.uid(); end if;
  return result;
end $$;

create function public.remove_reported_identity_photo(p_report_id uuid,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare report campuslink_private.identity_photo_reports; a campuslink_private.identity_photo_assets; s campuslink_private.identity_photo_slots;
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode='42501',message='Platform administrator required.';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 1000 then
    raise exception using errcode='22023',message='A moderation reason is required.';
  end if;
  select * into report from campuslink_private.identity_photo_reports where id=p_report_id for update;
  if not found or report.resolved_at is not null then raise exception using errcode='PT409',message='Report is not pending.'; end if;
  select * into a from campuslink_private.identity_photo_assets where id=report.asset_id;
  select * into s from campuslink_private.identity_photo_slots where kind=a.kind and subject_id=a.subject_id for update;
  if s.active_asset_id is distinct from a.id then raise exception using errcode='PT409',message='Reported asset is no longer active.'; end if;
  update campuslink_private.identity_photo_slots set active_asset_id=null,version=version+1
    where kind=a.kind and subject_id=a.subject_id;
  perform campuslink_private.identity_photo_retire(a.id,'retired',auth.uid(),btrim(p_reason));
  update campuslink_private.identity_photo_reports set resolved_at=clock_timestamp() where id=report.id;
  insert into campuslink_private.identity_photo_audit(kind,subject_id,asset_id,actor_id,action,reason)
    values(a.kind,a.subject_id,a.id,auth.uid(),'moderated',btrim(p_reason));
end $$;

create function public.get_pending_identity_photo_reports(p_limit integer default 20,p_offset integer default 0)
returns table(report_id uuid,kind text,reason text,created_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode='42501',message='Platform administrator required.';
  end if;
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception using errcode='22023',message='Invalid pagination.';
  end if;
  return query select r.id,a.kind,r.reason,r.created_at
    from campuslink_private.identity_photo_reports r
    join campuslink_private.identity_photo_assets a on a.id=r.asset_id
    join campuslink_private.identity_photo_slots s on s.active_asset_id=a.id
    where r.resolved_at is null order by r.created_at desc,r.id desc limit p_limit offset p_offset;
end $$;

revoke all on function campuslink_private.identity_photo_audit_immutable(),
  campuslink_private.identity_photo_guard_slot(),campuslink_private.identity_photo_can_manage(text,uuid,uuid,timestamptz),
  campuslink_private.lock_identity_photo_manager(text,uuid),campuslink_private.identity_photo_can_read(text,uuid),
  campuslink_private.identity_photo_require_uploads(),campuslink_private.identity_photo_retire(uuid,text,uuid,text)
  from public,anon,authenticated,service_role;
revoke all on function public.set_club_branding_permission(uuid,uuid,boolean),
  public.set_my_avatar_feature_visibility(boolean),public.get_identity_photo(text,uuid),
  public.reserve_identity_photo(text,uuid,bigint,uuid,text),public.abandon_identity_photo(uuid),
  public.finalize_identity_photo(uuid,bigint),public.remove_identity_photo(text,uuid,bigint),
  public.report_identity_photo(uuid,text),public.remove_reported_identity_photo(uuid,text),
  public.get_pending_identity_photo_reports(integer,integer),
  public.get_identity_photo_validation_job(uuid),public.record_identity_photo_validation(uuid,boolean,integer,integer,integer),
  public.claim_identity_photo_cleanup(integer),public.finish_identity_photo_cleanup(uuid,text,uuid,boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.set_club_branding_permission(uuid,uuid,boolean),
  public.set_my_avatar_feature_visibility(boolean),public.get_identity_photo(text,uuid),
  public.reserve_identity_photo(text,uuid,bigint,uuid,text),public.abandon_identity_photo(uuid),
  public.finalize_identity_photo(uuid,bigint),public.remove_identity_photo(text,uuid,bigint),
  public.report_identity_photo(uuid,text),public.remove_reported_identity_photo(uuid,text),
  public.get_pending_identity_photo_reports(integer,integer) to authenticated;
grant execute on function public.get_identity_photo_validation_job(uuid),
  public.record_identity_photo_validation(uuid,boolean,integer,integer,integer),
  public.claim_identity_photo_cleanup(integer),public.finish_identity_photo_cleanup(uuid,text,uuid,boolean) to service_role;
commit;
