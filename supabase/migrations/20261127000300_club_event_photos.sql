-- REVIEW ONLY. Photos belong to immutable arrangement revisions, not live URLs.
begin;
set local lock_timeout='5s';
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('club-event-images','club-event-images',false,5242880,array['image/jpeg','image/png','image/webp']);
create table public.club_event_images (
 id uuid primary key default gen_random_uuid(),plan_id uuid not null references public.club_event_plans(id),
 uploader_id uuid not null,path text not null unique,mime_type text not null check(mime_type in ('image/jpeg','image/png','image/webp')),
 created_at timestamptz not null default clock_timestamp(),retired_at timestamptz,unique(id,plan_id)
);
alter table public.club_event_arrangement_drafts add column photo_ids uuid[] not null default '{}'
 check(cardinality(photo_ids)<=5 and array_position(photo_ids,null) is null);
create index club_event_draft_photos_gin on public.club_event_arrangement_drafts using gin(photo_ids);
create table public.club_event_revision_images (
 revision_id uuid not null,plan_id uuid not null,image_id uuid not null,"position" integer not null check("position" between 0 and 4),
 primary key(revision_id,image_id),unique(revision_id,"position"),
 foreign key(revision_id,plan_id) references public.club_event_revisions(id,plan_id),
 foreign key(image_id,plan_id) references public.club_event_images(id,plan_id)
);
create index club_event_images_cleanup on public.club_event_images(plan_id,created_at);
create index club_event_revision_images_image on public.club_event_revision_images(image_id);
alter table public.club_event_images enable row level security;
alter table public.club_event_revision_images enable row level security;
revoke all on public.club_event_images,public.club_event_revision_images from public,anon,authenticated,service_role;
create trigger club_event_revision_images_fixed before update or delete on public.club_event_revision_images
 for each row execute function campuslink_private.club_event_immutable_record();
-- Transaction-local intent rows are RPC-only and removed before commit.
create table campuslink_private.club_event_photo_revision_intents (
 plan_id uuid primary key references public.club_event_plans(id),actor_id uuid not null,photo_ids uuid[] not null
);
alter table campuslink_private.club_event_photo_revision_intents enable row level security;
-- Default-deny for nonowners; no client policies and deliberately no FORCE RLS.
-- The trusted owner also owns the definer RPCs, whose invoker snapshot trigger
-- must retain internal access to these transaction-local rows.
revoke all on campuslink_private.club_event_photo_revision_intents from public,anon,authenticated,service_role;
create function campuslink_private.snapshot_club_event_photos() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from campuslink_private.club_event_photo_revision_intents where plan_id=new.plan_id and actor_id=auth.uid()) then
   insert into public.club_event_revision_images(revision_id,plan_id,image_id,"position")
     select new.id,new.plan_id,u.image_id,u.n::integer-1 from campuslink_private.club_event_photo_revision_intents q,
       unnest(q.photo_ids) with ordinality u(image_id,n) where q.plan_id=new.plan_id and q.actor_id=auth.uid();
 elsif exists(select 1 from public.club_event_plans where id=new.plan_id and status='arrangements') then
   insert into public.club_event_revision_images(revision_id,plan_id,image_id,"position")
   select new.id,new.plan_id,u.image_id,u.n::integer-1 from public.club_event_arrangement_drafts d,
     unnest(d.photo_ids) with ordinality u(image_id,n) where d.plan_id=new.plan_id;
 else
   -- Published revisions inherit their base photos. No live mutation of an
   -- effective revision or unapproved photo replacement is possible.
   insert into public.club_event_revision_images(revision_id,plan_id,image_id,"position")
     select new.id,new.plan_id,image_id,"position" from public.club_event_revision_images where revision_id=new.base_revision_id;
 end if;
 return new;
end $$;
create trigger club_event_snapshot_photos after insert on public.club_event_revisions
 for each row execute function campuslink_private.snapshot_club_event_photos();
create function public.club_event_image_access(p_path text,p_action text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare i public.club_event_images; leader boolean; a timestamptz:=statement_timestamp();
begin
 if not campuslink_private.is_verified_student() or p_action is null or p_action not in ('read','upload','delete') then return false; end if;
 select * into i from public.club_event_images where path=p_path;
 if not found then return false; end if;
 if i.retired_at is not null and p_action<>'delete' then return false; end if;
 leader:=exists(select 1 from public.club_event_plans p join public.clubs c on c.id=p.club_id
   where p.id=i.plan_id and c.leader_id=auth.uid() and c.status='active');
 if p_action='upload' then
   return leader and i.uploader_id=auth.uid() and i.created_at>a-interval '1 hour'
     and (exists(select 1 from public.club_event_plans where id=i.plan_id and status='arrangements')
       or exists(select 1 from public.club_events e join public.club_event_revisions r on r.id=e.effective_revision_id where e.plan_id=i.plan_id and e.status='published' and r.starts_at>a and campuslink_private.event_participation_state(e.id,a)<>'cancelled'));
 elsif p_action='delete' then
   return i.retired_at is not null and (leader or i.uploader_id=auth.uid() or campuslink_private.is_platform_administrator())
     and not exists(select 1 from public.club_event_revision_images where image_id=i.id)
     and not exists(select 1 from public.club_event_arrangement_drafts where photo_ids @> array[i.id]);
 elsif p_action<>'read' then return false; end if;
 if campuslink_private.is_platform_administrator() then return true; end if;
 if leader and (not exists(select 1 from public.club_events where plan_id=i.plan_id)
   or exists(select 1 from public.club_events e where e.plan_id=i.plan_id and campuslink_private.event_participation_state(e.id,a)<>'cancelled')) then return true; end if;
 return exists(select 1 from public.club_event_revision_images x join public.club_events e on e.effective_revision_id=x.revision_id
   join public.clubs c on c.id=e.club_id
   where x.image_id=i.id and c.status='active'
   and campuslink_private.event_participation_state(e.id,a)<>'cancelled'
   and ((e.frozen_at is null and campuslink_private.event_recipient_eligible(e.id,auth.uid(),a))
     or campuslink_private.club_event_role_eligible(c.id,auth.uid(),a)));
end $$;
create policy club_event_images_read on storage.objects for select to authenticated using(bucket_id='club-event-images'
 and storage.allow_any_operation(array['object.get_authenticated','object.get_authenticated_info']) and public.club_event_image_access(name,'read'));
create policy club_event_images_cleanup_read on storage.objects for select to authenticated using(bucket_id='club-event-images'
 and storage.allow_any_operation(array['object.delete','object.delete_many']) and public.club_event_image_access(name,'delete'));
create policy club_event_images_read_guard on storage.objects as restrictive for select to authenticated using(bucket_id<>'club-event-images'
 or (storage.allow_any_operation(array['object.get_authenticated','object.get_authenticated_info']) and public.club_event_image_access(name,'read'))
 or (storage.allow_any_operation(array['object.delete','object.delete_many']) and public.club_event_image_access(name,'delete')));
create policy club_event_images_upload on storage.objects for insert to authenticated with check(bucket_id='club-event-images'
 and storage.allow_only_operation('object.upload') and public.club_event_image_access(name,'upload'));
create policy club_event_images_upload_guard on storage.objects as restrictive for insert to authenticated with check(bucket_id<>'club-event-images'
 or (storage.allow_only_operation('object.upload') and public.club_event_image_access(name,'upload')));
create policy club_event_images_delete on storage.objects for delete to authenticated using(bucket_id='club-event-images'
 and storage.allow_any_operation(array['object.delete','object.delete_many']) and public.club_event_image_access(name,'delete'));
create policy club_event_images_delete_guard on storage.objects as restrictive for delete to authenticated using(bucket_id<>'club-event-images'
 or (storage.allow_any_operation(array['object.delete','object.delete_many']) and public.club_event_image_access(name,'delete')));
create policy club_event_images_no_replace on storage.objects as restrictive for update to authenticated using(bucket_id<>'club-event-images') with check(bucket_id<>'club-event-images');
create policy club_event_images_no_anon on storage.objects as restrictive for all to anon using(bucket_id<>'club-event-images') with check(bucket_id<>'club-event-images');
create function public.reserve_club_event_image(p_plan_id uuid,p_mime_type text) returns table(image_id uuid,path text)
language plpgsql security definer set search_path='' as $$
declare e public.club_events; p public.club_event_plans; i public.club_event_images; key uuid:=gen_random_uuid();
begin
 select * into e from public.club_events where plan_id=p_plan_id;
 if found then
   e:=campuslink_private.lock_participation_event(e.id);
   perform campuslink_private.require_lifecycle_actor(e,false,e.version);
   if exists(select 1 from public.club_event_revisions where id=e.effective_revision_id and starts_at<=clock_timestamp()) then raise exception using errcode='PT422',message='Photo changes must precede Event start.'; end if;
   select * into strict p from public.club_event_plans where id=p_plan_id;
 else p:=campuslink_private.lock_initial_event_plan(p_plan_id,false); end if;
 if p_mime_type not in ('image/jpeg','image/png','image/webp') or p_mime_type is null then raise exception using errcode='22023',message='Unsupported image type.'; end if;
 if (select count(*) from public.club_event_images where plan_id=p.id and created_at>clock_timestamp()-interval '1 hour')>=30 then
   raise exception using errcode='PT422',message='Too many uploads. Clean up unused images and try later.';
 end if;
 insert into public.club_event_images(id,plan_id,uploader_id,path,mime_type)
 values(key,p.id,auth.uid(),p.id::text||'/'||key::text||case p_mime_type when 'image/jpeg' then '.jpg' when 'image/png' then '.png' else '.webp' end,p_mime_type) returning * into i;
 return query select i.id,i.path;
end $$;
-- Called only after club/plan (and, for published changes, Event) locks.
-- No browser EXECUTE grant: all selected IDs are checked against their plan,
-- retirement state and uploaded private Storage metadata before mutation.
create function campuslink_private.validate_club_event_photos(p_plan_id uuid,p_image_ids uuid[]) returns void
language plpgsql security invoker set search_path='' as $$
declare i public.club_event_images; item uuid;
begin
 if p_image_ids is null or coalesce(array_ndims(p_image_ids),1)>1 or cardinality(p_image_ids)>5 then
   raise exception using errcode='22023',message='Select at most five distinct images.';
 end if;
 if array_position(p_image_ids,null) is not null or (select count(distinct v) from unnest(p_image_ids) v)<>cardinality(p_image_ids) then
   raise exception using errcode='22023',message='Select at most five distinct images.';
 end if;
 foreach item in array p_image_ids loop
   select * into i from public.club_event_images where id=item and plan_id=p_plan_id and retired_at is null for update;
   if not found or not exists(select 1 from storage.objects o where o.bucket_id='club-event-images' and o.name=i.path
     and o.metadata->>'mimetype'=i.mime_type
     and case when o.metadata->>'size' ~ '^[0-9]{1,8}$' then (o.metadata->>'size')::bigint between 1 and 5242880 else false end) then
     raise exception using errcode='PT422',message='An image upload could not be verified.';
   end if;
 end loop;
end $$;
revoke all on function campuslink_private.validate_club_event_photos(uuid,uuid[]) from public,anon,authenticated,service_role;
create function public.save_club_event_draft_photos(p_plan_id uuid,p_expected_version bigint,p_image_ids uuid[]) returns bigint
language plpgsql security definer set search_path='' as $$
declare p public.club_event_plans; d public.club_event_arrangement_drafts; after_d public.club_event_arrangement_drafts; ids uuid[]; at_time timestamptz;
begin
 p:=campuslink_private.lock_initial_event_plan(p_plan_id,false);
 if p.version is distinct from p_expected_version then raise exception using errcode='PT409',message='Plan changed.'; end if;
 select * into d from public.club_event_arrangement_drafts where plan_id=p.id for update;
 if not found then raise exception using errcode='PT422',message='Save arrangements first.'; end if;
 perform campuslink_private.validate_club_event_photos(p.id,p_image_ids);
 ids:=array(select unnest(p_image_ids));
 if d.photo_ids=ids then return p.version; end if;
 at_time:=greatest(clock_timestamp(),p.updated_at+interval '1 microsecond');
 update public.club_event_arrangement_drafts set photo_ids=ids,submitted_revision_id=null,submitted_plan_version=null,updated_at=at_time where plan_id=p.id returning * into after_d;
 update public.club_event_plans set version=p.version+1,updated_at=at_time where id=p.id;
 insert into public.club_event_audit(plan_id,actor_id,actor_name_snapshot,action,recorded_at,before_data,after_data)
 values(p.id,auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),'arrangements_saved',at_time,
   to_jsonb(d)||jsonb_build_object('version',p.version),to_jsonb(after_d)||jsonb_build_object('version',p.version+1));
 return p.version+1;
end $$;
create function public.get_club_event_images(p_event_id uuid default null,p_plan_id uuid default null)
returns table(image_id uuid,path text,mime_type text,"position" integer)
language plpgsql stable security definer set search_path='' as $$
begin
 if not campuslink_private.is_verified_student() or ((p_event_id is null)=(p_plan_id is null)) then raise exception using errcode='42501',message='Image access denied.'; end if;
 if p_event_id is not null then
   -- Access helper only exposes effective photos; essential-only history has no photos.
   return query select i.id,i.path,i.mime_type,x."position" from public.club_events e
     join public.club_event_revision_images x on x.revision_id=e.effective_revision_id
     join public.club_event_images i on i.id=x.image_id
     where e.id=p_event_id and public.club_event_image_access(i.path,'read') order by x."position";
 else
   if exists(select 1 from public.club_events where plan_id=p_plan_id) then
     if not exists(select 1 from public.club_event_plans p join public.clubs c on c.id=p.club_id where p.id=p_plan_id and c.status='active' and c.leader_id=auth.uid()) then raise exception using errcode='42501',message='Leader image access required.'; end if;
     return query select i.id,i.path,i.mime_type,x."position" from public.club_events e join public.club_event_revision_images x on x.revision_id=e.effective_revision_id join public.club_event_images i on i.id=x.image_id where e.plan_id=p_plan_id and public.club_event_image_access(i.path,'read') order by x."position";
     return;
   end if;
   perform campuslink_private.lock_initial_event_plan(p_plan_id,false);
   return query select i.id,i.path,i.mime_type,u.n::integer-1 from public.club_event_arrangement_drafts d,
     unnest(d.photo_ids) with ordinality u(image_id,n) join public.club_event_images i on i.id=u.image_id
     where d.plan_id=p_plan_id and public.club_event_image_access(i.path,'read') order by u.n;
 end if;
end $$;
-- Deliberately VOLATILE: the plan-management branch takes locks.
alter function public.get_club_event_images(uuid,uuid) volatile;
create function public.get_club_event_image_cleanup(p_plan_id uuid) returns table(path text)
language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 if not campuslink_private.is_verified_student() then raise exception using errcode='42501',message='Cleanup access denied.'; end if;
 select club_id into target from public.club_event_plans where id=p_plan_id;
 if not found then raise exception using errcode='42501',message='Cleanup access denied.'; end if;
 perform campuslink_private.lock_club_for_membership(target,false,false);
 perform 1 from public.club_event_plans where id=p_plan_id for update;
 -- Tombstone under the same club -> plan locks as attachment. Storage deletion
 -- can only consume tombstoned files, never files a concurrent save can attach.
 update public.club_event_images i set retired_at=clock_timestamp() where i.plan_id=p_plan_id and i.retired_at is null
   and (i.uploader_id=auth.uid() or campuslink_private.is_platform_administrator() or exists(select 1 from public.clubs where id=target and leader_id=auth.uid()))
   and not exists(select 1 from public.club_event_revision_images where image_id=i.id)
   and not exists(select 1 from public.club_event_arrangement_drafts where photo_ids @> array[i.id]);
 return query select i.path from public.club_event_images i join storage.objects o on o.bucket_id='club-event-images' and o.name=i.path
 where i.plan_id=p_plan_id and public.club_event_image_access(i.path,'delete') order by i.created_at,i.id limit 100;
end $$;
revoke all on function campuslink_private.snapshot_club_event_photos() from public,anon,authenticated,service_role;
revoke all on function public.club_event_image_access(text,text),public.reserve_club_event_image(uuid,text),public.save_club_event_draft_photos(uuid,bigint,uuid[]),public.get_club_event_images(uuid,uuid),public.get_club_event_image_cleanup(uuid) from public,anon,authenticated,service_role;
grant execute on function public.club_event_image_access(text,text),public.reserve_club_event_image(uuid,text),public.save_club_event_draft_photos(uuid,bigint,uuid[]),public.get_club_event_images(uuid,uuid),public.get_club_event_image_cleanup(uuid) to authenticated;
create function public.get_club_event_media_features() returns boolean language sql stable security definer set search_path='' as $$ select campuslink_private.is_verified_student() $$;
create function public.save_club_event_arrangements_media(
 p_plan_id uuid,p_expected_version bigint,p_title text,p_description text,p_audience text,p_campus_kind text,p_starts_at timestamptz,p_ends_at timestamptz,p_venue_id uuid,p_external_location text,p_expected_attendance integer,p_capacity integer,p_registration_mode text,p_fee_myr numeric,p_requested_venue text,p_image_ids uuid[]
) returns bigint language plpgsql security definer set search_path='' as $$
declare p public.club_event_plans; d public.club_event_arrangement_drafts; after_d public.club_event_arrangement_drafts;
 ids uuid[]; requested text; at_time timestamptz;
begin
 p:=campuslink_private.lock_initial_event_plan(p_plan_id,false);
 if p_expected_version is distinct from p.version then raise exception using errcode='PT409',message='This plan changed. Reload before saving.'; end if;
 select * into d from public.club_event_arrangement_drafts where plan_id=p.id for update;
 perform campuslink_private.validate_requested_event_arrangements(p_title,p_description,p_audience,p_campus_kind,
   p_starts_at,p_ends_at,p_venue_id,p_external_location,p_expected_attendance,p_capacity,p_registration_mode,p_fee_myr,p_requested_venue);
 if p_campus_kind='on_campus' and p_venue_id is not null and not exists(select 1 from public.club_event_venues where id=p_venue_id and enabled) then
   raise exception using errcode='22023',message='Choose an enabled university venue.';
 end if;
 perform campuslink_private.validate_club_event_photos(p.id,p_image_ids);
 ids:=array(select unnest(p_image_ids));
 requested:=case when p_campus_kind='on_campus' then nullif(btrim(p_requested_venue),'') end;
 -- A true no-op keeps the submitted immutable revision, optimistic version,
 -- timestamps and audit unchanged. Authorization/version/validation still run.
 if d.plan_id is not null and row(d.title,d.description,d.audience,d.campus_kind,d.starts_at,d.ends_at,d.venue_id,d.external_location,d.expected_attendance,d.capacity,d.registration_mode,d.fee_myr,d.requested_venue,d.photo_ids)
   is not distinct from row(btrim(p_title),p_description,p_audience,p_campus_kind,p_starts_at,p_ends_at,p_venue_id,p_external_location,p_expected_attendance,p_capacity,p_registration_mode,p_fee_myr,requested,ids) then return p.version; end if;
 at_time:=greatest(clock_timestamp(),p.updated_at+interval '1 microsecond');
 insert into public.club_event_arrangement_drafts(plan_id,title,description,audience,campus_kind,venue_id,external_location,starts_at,ends_at,expected_attendance,capacity,registration_mode,fee_myr,requested_venue,photo_ids,updated_at)
 values(p.id,btrim(p_title),p_description,p_audience,p_campus_kind,p_venue_id,p_external_location,p_starts_at,p_ends_at,p_expected_attendance,p_capacity,p_registration_mode,p_fee_myr,requested,ids,at_time)
 on conflict(plan_id) do update set title=excluded.title,description=excluded.description,audience=excluded.audience,campus_kind=excluded.campus_kind,
 venue_id=excluded.venue_id,external_location=excluded.external_location,starts_at=excluded.starts_at,ends_at=excluded.ends_at,expected_attendance=excluded.expected_attendance,capacity=excluded.capacity,
 registration_mode=excluded.registration_mode,fee_myr=excluded.fee_myr,requested_venue=excluded.requested_venue,photo_ids=excluded.photo_ids,submitted_revision_id=null,submitted_plan_version=null,updated_at=at_time
 returning * into after_d;
 update public.club_event_plans set version=p.version+1,updated_at=at_time where id=p.id;
 insert into public.club_event_audit(plan_id,actor_id,actor_name_snapshot,action,recorded_at,before_data,after_data)
 values(p.id,auth.uid(),(select nullif(btrim(full_name),'') from public.profiles where id=auth.uid()),'arrangements_saved',at_time,
   to_jsonb(d)||jsonb_build_object('version',p.version),to_jsonb(after_d)||jsonb_build_object('version',p.version+1));
 return p.version+1;
end $$;
revoke all on function public.get_club_event_media_features(),public.save_club_event_arrangements_media(uuid,bigint,text,text,text,text,timestamptz,timestamptz,uuid,text,integer,integer,text,numeric,text,uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.get_club_event_media_features(),public.save_club_event_arrangements_media(uuid,bigint,text,text,text,text,timestamptz,timestamptz,uuid,text,integer,integer,text,numeric,text,uuid[]) to authenticated;
create function public.revise_published_club_event_media(p_event_id uuid,p_expected_version bigint,p_title text,p_description text,
 p_audience text,p_campus_kind text,p_starts_at timestamptz,p_ends_at timestamptz,p_venue_id uuid,p_external_location text,
 p_expected_attendance integer,p_capacity integer,p_registration_mode text,p_fee_myr numeric,p_reason text,p_image_ids uuid[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.club_events; result jsonb; target uuid; actual_ids uuid[]; previous_revision_number integer;
begin
 e:=campuslink_private.lock_participation_event(p_event_id);
 perform campuslink_private.require_lifecycle_actor(e,false,p_expected_version);
 perform campuslink_private.validate_club_event_photos(e.plan_id,p_image_ids);
 p_image_ids:=array(select unnest(p_image_ids));
 select coalesce(max(revision_number),0) into previous_revision_number from public.club_event_revisions where plan_id=e.plan_id;
 insert into campuslink_private.club_event_photo_revision_intents(plan_id,actor_id,photo_ids) values(e.plan_id,auth.uid(),p_image_ids);
 -- Original Phase 5 decides activation versus university review, including
 -- all on-campus photo-only edits, freezing, versions, bookings and notices.
 result:=public.revise_published_club_event(e.id,p_expected_version,p_title,p_description,p_audience,p_campus_kind,p_starts_at,p_ends_at,p_venue_id,p_external_location,p_expected_attendance,p_capacity,p_registration_mode,p_fee_myr,p_reason);
 -- The inspected Phase 5 implementation always inserts a revision, even when
 -- textual arrangements are unchanged. Verify the actual request/snapshot,
 -- rather than returning success if a future implementation skips that work.
 select q.revision_id into target from public.club_event_change_requests q join public.club_event_revisions r on r.id=q.revision_id
 where q.id=(result->>'request_id')::uuid and q.event_id=e.id and q.base_revision_id=e.effective_revision_id
   and r.plan_id=e.plan_id and r.revision_number>previous_revision_number;
 if not found then raise exception using errcode='PT409',message='Photo revision was not created. Reload before retrying.'; end if;
 select coalesce(array_agg(x.image_id order by x."position"),'{}'::uuid[]) into actual_ids from public.club_event_revision_images x where x.revision_id=target;
 if actual_ids is distinct from p_image_ids then raise exception using errcode='PT409',message='Photo revision snapshot did not match. Reload before retrying.'; end if;
 delete from campuslink_private.club_event_photo_revision_intents where plan_id=e.plan_id;
 return result;
end $$;
revoke all on function public.revise_published_club_event_media(uuid,bigint,text,text,text,text,timestamptz,timestamptz,uuid,text,integer,integer,text,numeric,text,uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.revise_published_club_event_media(uuid,bigint,text,text,text,text,timestamptz,timestamptz,uuid,text,integer,integer,text,numeric,text,uuid[]) to authenticated;
create function public.get_admin_club_event_revision_images(p_revision_id uuid)
returns table(image_id uuid,path text,mime_type text,"position" integer)
language plpgsql stable security definer set search_path='' as $$
begin
 perform campuslink_private.require_university_moderator();
 if not exists(select 1 from public.club_event_revisions where id=p_revision_id) then raise exception using errcode='42501',message='Revision unavailable.'; end if;
 return query select i.id,i.path,i.mime_type,x."position" from public.club_event_revision_images x join public.club_event_images i on i.id=x.image_id
 where x.revision_id=p_revision_id and public.club_event_image_access(i.path,'read') order by x."position";
end $$;
revoke all on function public.get_admin_club_event_revision_images(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_admin_club_event_revision_images(uuid) to authenticated;
commit;
