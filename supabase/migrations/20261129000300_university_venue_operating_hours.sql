-- PROPOSED. Requires venue calendar reads. No existing bookings are modified.
begin;
set local lock_timeout='5s';
create or replace function public.get_club_event_venue_availability(p_club_id uuid,p_starts_at timestamptz,p_ends_at timestamptz,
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
   campuslink_private.venue_window_within_hours(p_starts_at,p_ends_at,coalesce(s.preparation_minutes,0),coalesce(s.cleanup_minutes,0)) and not exists(select 1 from public.club_event_venue_buffer_holds b where b.venue_id=v.id
     and campuslink_private.venue_buffer_window(b.starts_at,b.ends_at,b.preparation_minutes,b.cleanup_minutes)
       && campuslink_private.venue_buffer_window(p_starts_at,p_ends_at,coalesce(s.preparation_minutes,0),coalesce(s.cleanup_minutes,0)))
 from public.club_event_venues v left join public.club_event_venue_buffer_settings s on s.venue_id=v.id
 where v.enabled and (v.capacity is null or v.capacity>=p_capacity)
 order by v.name,v.id limit p_limit offset p_offset;
end $$;
create function campuslink_private.enforce_venue_operating_hours() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.state='active' then
   if tg_op='INSERT' or row(new.venue_id,new.starts_at,new.ends_at,new.preparation_minutes,new.cleanup_minutes)
      is distinct from row(old.venue_id,old.starts_at,old.ends_at,old.preparation_minutes,old.cleanup_minutes) then
     if not campuslink_private.venue_window_within_hours(new.starts_at,new.ends_at,new.preparation_minutes,new.cleanup_minutes) then
       raise exception using errcode='PT422',message='Complete university venue occupancy, including preparation and cleanup, must fit 08:00 to midnight Malaysia time.';
     end if;
   end if;
 end if;
 return new;
end $$;
-- Runs after club_event_venue_booking_buffers fills the authoritative minutes.
create trigger club_event_zz_operating_hours before insert or update on public.club_event_reservations
 for each row execute function campuslink_private.enforce_venue_operating_hours();
create or replace function public.get_university_venue_policy() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin perform campuslink_private.require_university_moderator();
 return jsonb_build_object('timezone','Asia/Kuala_Lumpur','opens','08:00','closes','24:00','enforced',true);
end $$;
create function public.get_admin_venue_hours_conflicts(p_venue_id uuid default null,p_limit integer default 20,p_offset integer default 0)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform campuslink_private.require_university_moderator();perform campuslink_private.moderation_page(p_limit,p_offset);
 return query select public.get_admin_venue_booking(b.id) from public.club_event_reservations b
 where b.state='active' and (p_venue_id is null or b.venue_id=p_venue_id)
 and not campuslink_private.venue_window_within_hours(b.starts_at,b.ends_at,b.preparation_minutes,b.cleanup_minutes)
 order by b.starts_at,b.id limit p_limit offset p_offset;
end $$;
revoke all on function campuslink_private.enforce_venue_operating_hours() from public,anon,authenticated,service_role;
revoke all on function public.get_admin_venue_hours_conflicts(uuid,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.get_admin_venue_hours_conflicts(uuid,integer,integer) to authenticated;
notify pgrst,'reload schema';
commit;
