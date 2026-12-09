-- PROPOSED: review independently. No hosted execution by Codex.
-- Existing approval/availability confirmation RPCs remain mandatory.
begin;
set local lock_timeout='5s';
-- Serialize backfill plus default-trigger installation with venue creation.
lock table public.club_event_venues in share row exclusive mode;
select pg_catalog.set_config('search_path','pg_catalog,public,'||pg_catalog.quote_ident(n.nspname),true)
 from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid=e.extnamespace where e.extname='btree_gist';

create table public.club_event_venue_buffer_settings(
 venue_id uuid primary key references public.club_event_venues(id),
 preparation_minutes integer not null check(preparation_minutes between 0 and 1440),
 cleanup_minutes integer not null check(cleanup_minutes between 0 and 1440)
);
-- Explicit compatibility default: no extra turnaround beyond the booking.
-- This is a CampusLink scheduling default, NEVER external availability proof.
insert into public.club_event_venue_buffer_settings select id,0,0 from public.club_event_venues;
create function campuslink_private.initialize_venue_buffers() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.club_event_venue_buffer_settings values(new.id,0,0);
 return new;
end $$;
create trigger club_event_initialize_venue_buffers after insert on public.club_event_venues
 for each row execute function campuslink_private.initialize_venue_buffers();
create table public.club_event_venue_buffer_audit(
 id uuid primary key default gen_random_uuid(),venue_id uuid not null references public.club_event_venues(id),
 administrator_id uuid not null,administrator_name text,reason text not null check(char_length(btrim(reason)) between 1 and 2000),
 previous_preparation integer,previous_cleanup integer,preparation_minutes integer not null,cleanup_minutes integer not null,
 recorded_at timestamptz not null default clock_timestamp()
);
create index club_event_venue_buffer_audit_page on public.club_event_venue_buffer_audit(venue_id,recorded_at desc,id desc);
alter table public.club_event_venue_buffer_settings enable row level security;
alter table public.club_event_venue_buffer_audit enable row level security;
revoke all on public.club_event_venue_buffer_settings,public.club_event_venue_buffer_audit from public,anon,authenticated,service_role;
create trigger club_event_venue_buffer_audit_immutable before update or delete on public.club_event_venue_buffer_audit
 for each row execute function campuslink_private.club_event_immutable_record();

alter table public.club_event_reservations add column preparation_minutes integer not null default 0 check(preparation_minutes between 0 and 1440),
 add column cleanup_minutes integer not null default 0 check(cleanup_minutes between 0 and 1440);

-- Only fixed elapsed minutes, never calendar days/months: timezone independent.
create function campuslink_private.venue_buffer_window(p_start timestamptz,p_end timestamptz,p_prepare integer,p_cleanup integer)
returns tstzrange language sql immutable strict security invoker set search_path='' as $$
 select tstzrange(p_start-p_prepare*interval '1 minute',p_end+p_cleanup*interval '1 minute','[)');
$$;
-- Mutable enforcement holds are separate from immutable closed booking history.
create table public.club_event_venue_buffer_holds(
 reservation_id uuid primary key references public.club_event_reservations(id),
 venue_id uuid not null references public.club_event_venues(id),
 starts_at timestamptz not null,ends_at timestamptz not null,
 preparation_minutes integer not null check(preparation_minutes between 0 and 1440),
 cleanup_minutes integer not null check(cleanup_minutes between 0 and 1440),
 check(isfinite(starts_at) and isfinite(ends_at) and ends_at>starts_at),
 exclude using gist (venue_id with =,(campuslink_private.venue_buffer_window(starts_at,ends_at,preparation_minutes,cleanup_minutes)) with &&)
);
alter table public.club_event_venue_buffer_holds enable row level security;
revoke all on public.club_event_venue_buffer_holds from public,anon,authenticated,service_role;
insert into public.club_event_venue_buffer_holds select id,venue_id,starts_at,ends_at,0,0 from public.club_event_reservations where state='active';

create function campuslink_private.guard_venue_booking_buffers() returns trigger
language plpgsql security definer set search_path='' as $$
declare settings public.club_event_venue_buffer_settings;
begin
 if tg_op='UPDATE' and old.state<>'active' and new.state='active' then
   raise exception using errcode='23514',message='Closed bookings cannot be restored.';
 end if;
 if new.state='active' then
   -- Existing public writers lock club -> Event/plan -> venue BEFORE booking
   -- insertion. Configuration also locks venue first; new writers must do so.
   perform 1 from public.club_event_venues where id=new.venue_id for update;
   select * into settings from public.club_event_venue_buffer_settings where venue_id=new.venue_id;
   new.preparation_minutes:=coalesce(settings.preparation_minutes,0);
   new.cleanup_minutes:=coalesce(settings.cleanup_minutes,0);
 else
   -- Never acquire a venue lock while closing a booking: cancellation and
   -- completion already hold club/Event/booking locks. Avoid reverse lock order.
   if tg_op='UPDATE' then
     new.preparation_minutes:=old.preparation_minutes; new.cleanup_minutes:=old.cleanup_minutes;
   end if;
 end if;
 return new;
end $$;
create trigger club_event_venue_booking_buffers before insert or update on public.club_event_reservations
 for each row execute function campuslink_private.guard_venue_booking_buffers();

create function campuslink_private.sync_venue_buffer_hold() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.state='active' then
   insert into public.club_event_venue_buffer_holds values(new.id,new.venue_id,new.starts_at,new.ends_at,new.preparation_minutes,new.cleanup_minutes)
   on conflict(reservation_id) do update set preparation_minutes=excluded.preparation_minutes,cleanup_minutes=excluded.cleanup_minutes;
 elsif new.state='superseded' then delete from public.club_event_venue_buffer_holds where reservation_id=new.id;
 end if;
 return new;
end $$;
create trigger club_event_sync_venue_buffer_hold after insert or update on public.club_event_reservations
 for each row execute function campuslink_private.sync_venue_buffer_hold();

-- Cancellation closes bookings BEFORE changing Event status in Phase 5.
-- Clear their buffer holds in the same transaction once cancellation is stored.
-- Completion deliberately retains its bounded turnaround window after release.
create function campuslink_private.release_cancelled_venue_buffers() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.status='cancelled' then
   delete from public.club_event_venue_buffer_holds h using public.club_event_reservations r
     where h.reservation_id=r.id and r.event_id=new.id and r.state='released';
 end if;
 return new;
end $$;
create trigger club_event_cancelled_venue_buffers after update of status on public.club_events
 for each row when(new.status='cancelled') execute function campuslink_private.release_cancelled_venue_buffers();

create function public.get_club_event_venue_buffers(p_venue_id uuid)
returns table(venue_id uuid,venue_version bigint,configured boolean,preparation_minutes integer,cleanup_minutes integer)
language plpgsql stable security definer set search_path='' as $$
begin
 perform campuslink_private.require_university_moderator();
 return query select v.id,v.version,s.venue_id is not null,coalesce(s.preparation_minutes,0),coalesce(s.cleanup_minutes,0)
 from public.club_event_venues v left join public.club_event_venue_buffer_settings s on s.venue_id=v.id where v.id=p_venue_id;
end $$;

create function public.set_club_event_venue_buffers(p_venue_id uuid,p_expected_version bigint,p_preparation_minutes integer,p_cleanup_minutes integer,p_reason text)
returns bigint language plpgsql security definer set search_path='' as $$
declare v public.club_event_venues; previous public.club_event_venue_buffer_settings; result bigint;
begin
 perform campuslink_private.require_university_moderator();
 if p_preparation_minutes is null or p_preparation_minutes not between 0 and 1440
   or p_cleanup_minutes is null or p_cleanup_minutes not between 0 and 1440
   or p_reason is null or char_length(btrim(p_reason)) not between 1 and 2000 then
   raise exception using errcode='22023',message='Provide valid buffer minutes and an administrator reason.';
 end if;
 select * into v from public.club_event_venues where id=p_venue_id for update;
 perform campuslink_private.require_university_moderator();
 if v.id is null or v.version is distinct from p_expected_version then raise exception using errcode='PT409',message='Venue changed. Reload its settings.'; end if;
 select * into previous from public.club_event_venue_buffer_settings where venue_id=v.id;
 insert into public.club_event_venue_buffer_settings values(v.id,p_preparation_minutes,p_cleanup_minutes)
   on conflict(venue_id) do update set preparation_minutes=excluded.preparation_minutes,cleanup_minutes=excluded.cleanup_minutes;
 -- Closing/replacing bookings already hold Event -> booking locks and may
 -- subsequently need FK/exclusion locks. Never wait for a booking while
 -- holding this venue: fail atomically and ask the administrator to reload.
 -- Venue locking excludes concurrent new approvals at this venue. Once these
 -- locks are obtained, the active set cannot grow or close until commit.
 perform 1 from public.club_event_reservations where venue_id=v.id and state='active' order by id for update nowait;
 update public.club_event_reservations set preparation_minutes=p_preparation_minutes,cleanup_minutes=p_cleanup_minutes
   where venue_id=v.id and state='active';
 update public.club_event_venues set version=version+1,updated_at=clock_timestamp() where id=v.id returning version into result;
 insert into public.club_event_venue_buffer_audit(venue_id,administrator_id,administrator_name,reason,
   previous_preparation,previous_cleanup,preparation_minutes,cleanup_minutes)
 values(v.id,auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),btrim(p_reason),
   previous.preparation_minutes,previous.cleanup_minutes,p_preparation_minutes,p_cleanup_minutes);
 return result;
exception when exclusion_violation then
 raise exception using errcode='PT409',message='Buffer changes conflict with approved bookings. Existing settings were preserved.';
when lock_not_available then
 raise exception using errcode='PT409',message='A booking is changing. Reload the venue and retry the buffer change.';
end $$;

create function public.get_club_event_venue_availability(p_club_id uuid,p_starts_at timestamptz,p_ends_at timestamptz,
 p_expected_attendance integer,p_capacity integer,p_limit integer default 20,p_offset integer default 0)
returns table(venue_id uuid,name text,capacity integer,buffer_configured boolean,preparation_minutes integer,cleanup_minutes integer,available_to_request boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 if not campuslink_private.is_verified_student() or not exists(select 1 from public.clubs where id=p_club_id and status='active' and leader_id=auth.uid()) then
   raise exception using errcode='42501',message='Active Club Leader access required.';
 end if;
 perform campuslink_private.moderation_page(p_limit,p_offset);
 if p_starts_at is null or p_ends_at is null or not isfinite(p_starts_at) or not isfinite(p_ends_at)
   or p_starts_at<=statement_timestamp() or p_ends_at<=p_starts_at or p_expected_attendance is null or p_expected_attendance<1
   or p_capacity is null or p_capacity<p_expected_attendance then raise exception using errcode='22023',message='Provide a future schedule and valid attendance/capacity.'; end if;
 return query select v.id,v.name,v.capacity,s.venue_id is not null,coalesce(s.preparation_minutes,0),coalesce(s.cleanup_minutes,0),
   not exists(select 1 from public.club_event_venue_buffer_holds b where b.venue_id=v.id
     and campuslink_private.venue_buffer_window(b.starts_at,b.ends_at,b.preparation_minutes,b.cleanup_minutes)
       && campuslink_private.venue_buffer_window(p_starts_at,p_ends_at,coalesce(s.preparation_minutes,0),coalesce(s.cleanup_minutes,0)))
 from public.club_event_venues v left join public.club_event_venue_buffer_settings s on s.venue_id=v.id
 where v.enabled and (v.capacity is null or v.capacity>=p_capacity)
 order by v.name,v.id limit p_limit offset p_offset;
end $$;

create function public.get_club_event_venue_buffer_history(p_venue_id uuid,p_limit integer default 20,p_offset integer default 0)
returns table(administrator_name text,reason text,previous_preparation integer,previous_cleanup integer,preparation_minutes integer,cleanup_minutes integer,recorded_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 perform campuslink_private.require_university_moderator(); perform campuslink_private.moderation_page(p_limit,p_offset);
 return query select coalesce(a.administrator_name,'Name unavailable'),a.reason,a.previous_preparation,a.previous_cleanup,a.preparation_minutes,a.cleanup_minutes,a.recorded_at
 from public.club_event_venue_buffer_audit a where a.venue_id=p_venue_id order by a.recorded_at desc,a.id desc limit p_limit offset p_offset;
end $$;

revoke all on function campuslink_private.venue_buffer_window(timestamptz,timestamptz,integer,integer),
 campuslink_private.initialize_venue_buffers(),
 campuslink_private.guard_venue_booking_buffers(),campuslink_private.sync_venue_buffer_hold(),campuslink_private.release_cancelled_venue_buffers() from public,anon,authenticated,service_role;
revoke all on function public.get_club_event_venue_buffers(uuid),public.set_club_event_venue_buffers(uuid,bigint,integer,integer,text),
 public.get_club_event_venue_availability(uuid,timestamptz,timestamptz,integer,integer,integer,integer),
 public.get_club_event_venue_buffer_history(uuid,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.get_club_event_venue_buffers(uuid),public.set_club_event_venue_buffers(uuid,bigint,integer,integer,text),
 public.get_club_event_venue_availability(uuid,timestamptz,timestamptz,integer,integer,integer,integer),
 public.get_club_event_venue_buffer_history(uuid,integer,integer) to authenticated;
notify pgrst,'reload schema';
commit;
