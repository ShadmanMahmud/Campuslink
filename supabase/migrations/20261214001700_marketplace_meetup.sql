begin;
set local lock_timeout='5s';

create table campuslink_private.marketplace_meetup_locations (
  id uuid primary key default gen_random_uuid(),
  name text not null check(length(btrim(name)) between 2 and 120),
  version integer not null default 1,
  enabled boolean not null default false
);
alter table campuslink_private.marketplace_meetup_locations enable row level security;
revoke all on campuslink_private.marketplace_meetup_locations from public,anon,authenticated,service_role;

alter table public.marketplace_listings
 add column meetup_location_id uuid references campuslink_private.marketplace_meetup_locations(id),
 add column meetup_other text,
 add column meetup_instructions text,
 add column meetup_acknowledged boolean not null default false,
 add column meetup_policy_version integer,
 add column meetup_acknowledged_at timestamptz,
 add column meetup_location_name text,
 add column meetup_location_version integer;
grant insert(meetup_location_id,meetup_other,meetup_instructions,meetup_acknowledged),
 update(meetup_location_id,meetup_other,meetup_instructions,meetup_acknowledged)
 on public.marketplace_listings to authenticated;

create function campuslink_private.validate_marketplace_meetup()
returns trigger language plpgsql security definer set search_path='' as $$
declare location campuslink_private.marketplace_meetup_locations;
begin
  if not new.meetup_acknowledged or length(coalesce(new.meetup_instructions,''))>500 then
    raise exception using errcode='22023',message='Acknowledge transaction safety and use at most 500 characters of meetup instructions.';
  end if;
  if tg_op='INSERT' or new.meetup_policy_version is distinct from 1 then
    new.meetup_policy_version:=1;
    new.meetup_acknowledged_at:=clock_timestamp();
  end if;
  if new.meetup_location_id is null then
    if new.meetup_other is null or length(btrim(new.meetup_other)) not between 3 and 160 then
      raise exception using errcode='22023',message='Describe the public on-campus meetup location.';
    end if;
    new.meetup_location_name:=btrim(new.meetup_other);
    new.meetup_location_version:=null;
  else
    select * into location from campuslink_private.marketplace_meetup_locations where id=new.meetup_location_id and enabled for share;
    if not found or new.meetup_other is not null then
      raise exception using errcode='22023',message='Select a currently approved campus meetup location.';
    end if;
    new.meetup_location_name:=location.name;
    new.meetup_location_version:=location.version;
  end if;
  return new;
end;
$$;
create trigger validate_marketplace_meetup before insert or update of meetup_location_id,meetup_other,meetup_instructions,meetup_acknowledged
  on public.marketplace_listings for each row execute function campuslink_private.validate_marketplace_meetup();
revoke all on function campuslink_private.validate_marketplace_meetup() from public,anon,authenticated,service_role;

create function public.marketplace_meetup_locations(p_all boolean default false)
returns table(id uuid,name text,version integer,enabled boolean)
language sql stable security definer set search_path='' as $$
 select l.id,l.name,l.version,l.enabled from campuslink_private.marketplace_meetup_locations l
 where (l.enabled and campuslink_private.marketplace_eligible()) or (p_all and campuslink_private.is_platform_administrator())
 order by l.name,l.id
$$;
create function public.save_marketplace_meetup_location(p_id uuid,p_version integer,p_name text,p_enabled boolean,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare old campuslink_private.marketplace_meetup_locations; next_row campuslink_private.marketplace_meetup_locations; authority text;
begin
  if p_id is null or p_name is null or p_enabled is null or p_reason is null or length(btrim(p_reason)) not between 1 and 2000 then
    raise exception using errcode='22023',message='Location name, availability and decision reason are required.';
  end if;
  authority:=campuslink_private.lock_administrator_authority(auth.uid());
  if authority is null then raise exception using errcode='42501',message='Administrator access required.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,34815));
  select * into old from campuslink_private.marketplace_meetup_locations where id=p_id for update;
  if p_version is distinct from coalesce(old.version,0) then raise exception using errcode='PT409',message='Location changed. Refresh before saving.'; end if;
  insert into campuslink_private.marketplace_meetup_locations(id,name,enabled) values(p_id,btrim(p_name),p_enabled)
    on conflict(id) do update set name=excluded.name,enabled=excluded.enabled,version=old.version+1 returning * into next_row;
  insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,reason,before_values,after_values)
    values('marketplace','meetup_catalog_changed','marketplace_meetup_location',p_id,auth.uid(),
      campuslink_private.account_actor_name(auth.uid()),authority,btrim(p_reason),
      jsonb_build_object('name',old.name,'enabled',old.enabled,'version',old.version),
      jsonb_build_object('name',next_row.name,'enabled',next_row.enabled,'version',next_row.version));
  return p_id;
end;
$$;
revoke all on function public.marketplace_meetup_locations(boolean),public.save_marketplace_meetup_location(uuid,integer,text,boolean,text)
 from public,anon,authenticated,service_role;
grant execute on function public.marketplace_meetup_locations(boolean),public.save_marketplace_meetup_location(uuid,integer,text,boolean,text) to authenticated;

create function public.browse_marketplace_listings(p_search text default '',p_category text default null,p_sort text default null,
  p_location uuid default null,p_offset integer default 0,p_limit integer default 25,p_other boolean default false)
returns setof public.marketplace_listings language sql stable security definer set search_path='' as $$
 select l.* from public.marketplace_listings l
 where campuslink_private.marketplace_eligible() and campuslink_private.marketplace_can_trade(l)
   and (p_category is null or l.category=p_category) and (p_location is null or l.meetup_location_id=p_location)
   and (not p_other or (l.meetup_location_id is null and l.meetup_other is not null))
   and strpos(lower(l.title),lower(btrim(coalesce(p_search,''))))>0
 order by case when p_sort='low' then l.price end,case when p_sort='high' then l.price end desc,
   l.created_at desc,l.id
 limit least(30,greatest(1,coalesce(p_limit,25))) offset greatest(0,coalesce(p_offset,0))
$$;
revoke all on function public.browse_marketplace_listings(text,text,text,uuid,integer,integer,boolean) from public,anon,authenticated,service_role;
grant execute on function public.browse_marketplace_listings(text,text,text,uuid,integer,integer,boolean) to authenticated;

create or replace function campuslink_private.capture_marketplace_evidence()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into campuslink_private.marketplace_listing_evidence(listing_id,seller_id,actor_id,details,image_paths)
  values(new.id,new.seller_id,auth.uid(),jsonb_build_object('title',new.title,'description',new.description,
    'price',new.price,'is_negotiable',new.is_negotiable,'category',new.category,'condition',new.item_condition,'status',new.status,
    'owner_archived_at',new.owner_archived_at,'moderation_state',new.moderation_state,'sale_epoch',new.sale_epoch,
    'meetup_location_id',new.meetup_location_id,'meetup_location_name',new.meetup_location_name,
    'meetup_location_version',new.meetup_location_version,'meetup_instructions',new.meetup_instructions,
    'acknowledged',new.meetup_acknowledged,'policy_version',new.meetup_policy_version,
    'acknowledged_at',new.meetup_acknowledged_at),coalesce(new.image_paths,'{}'));
  return new;
end;
$$;
create function campuslink_private.require_meetup_before_marketplace_restore()
returns trigger language plpgsql set search_path='' as $$
begin
  if ((old.owner_archived_at is not null and new.owner_archived_at is null)
      or new.sale_epoch is distinct from old.sale_epoch
      or (old.moderation_state<>'clear' and new.moderation_state='clear'))
    and (new.meetup_policy_version is distinct from 1 or new.meetup_location_name is null
      or (new.meetup_location_id is not null and not exists(select from campuslink_private.marketplace_meetup_locations
        where id=new.meetup_location_id and enabled))) then
    raise exception using errcode='PT422',message='Set a campus meetup location and acknowledge transaction safety before restoring.';
  end if;
  return new;
end;
$$;
create trigger require_meetup_before_marketplace_restore
 before update of owner_archived_at,sale_epoch,moderation_state on public.marketplace_listings
 for each row execute function campuslink_private.require_meetup_before_marketplace_restore();
revoke all on function campuslink_private.require_meetup_before_marketplace_restore() from public,anon,authenticated,service_role;

create function public.moderate_marketplace_listing(p_id uuid,p_expected text,p_decision text,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare l public.marketplace_listings; authority text; original campuslink_private.administrative_decisions; decision uuid;
begin
  if p_decision is null or p_decision not in ('clear','archived','blocked') or p_reason is null
    or length(btrim(p_reason)) not between 1 and 2000 then
    raise exception using errcode='22023',message='Select a moderation decision and provide a reason.';
  end if;
  select * into l from public.marketplace_listings where id=p_id for update;
  authority:=campuslink_private.lock_administrator_authority(auth.uid());
  if l.id is null or authority is null then raise exception using errcode='42501',message='Listing moderation unavailable.'; end if;
  perform campuslink_private.marketplace_seller_lock(l.seller_id);
  if l.moderation_state is distinct from p_expected or l.moderation_state=p_decision then
    raise exception using errcode='PT409',message='Listing moderation changed. Refresh before continuing.';
  end if;
  original:=campuslink_private.latest_decision('marketplace_listing',l.id,array['moderation_changed']);
  if original.protected and authority<>'super_administrator' then
    raise exception using errcode='42501',message='This Marketplace moderation decision is protected.';
  end if;
  if p_decision='clear' and (l.status='Sold' or campuslink_private.marketplace_restricted(l.seller_id)) then
    raise exception using errcode='PT422',message='This listing is ineligible for moderation restoration.';
  end if;
  update public.marketplace_listings set moderation_state=p_decision where id=l.id;
  insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,
    actor_authority,reason,protected,reverses_id,before_values,after_values)
  values('marketplace','moderation_changed','marketplace_listing',l.id,auth.uid(),campuslink_private.account_actor_name(auth.uid()),
    authority,btrim(p_reason),authority='super_administrator',
    case when original.before_values->>'moderation_state'=p_decision then original.id end,
    jsonb_build_object('moderation_state',l.moderation_state),jsonb_build_object('moderation_state',p_decision)) returning id into decision;
  return decision;
end;
$$;
revoke all on function public.moderate_marketplace_listing(uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.moderate_marketplace_listing(uuid,text,text,text) to authenticated;

create function public.marketplace_listing_history(p_listing uuid,p_offset integer default 0)
returns table(recorded_at timestamptz,details jsonb,image_paths text[])
language sql stable security definer set search_path='' as $$
  select e.recorded_at,e.details,e.image_paths from campuslink_private.marketplace_listing_evidence e
  where e.listing_id=p_listing and (campuslink_private.is_platform_administrator() or
   (campuslink_private.marketplace_eligible() and campuslink_private.marketplace_history_reader(e.listing_id,e.seller_id)))
  order by e.recorded_at desc,e.id desc limit 31 offset greatest(coalesce(p_offset,0),0)
$$;
revoke all on function public.marketplace_listing_history(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.marketplace_listing_history(uuid,integer) to authenticated;

commit;
