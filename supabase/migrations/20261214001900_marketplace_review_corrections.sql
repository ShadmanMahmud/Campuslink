begin;
set local lock_timeout='5s';

alter table public.marketplace_listings add column listing_revision uuid not null default gen_random_uuid(),
  add column meetup_custom_declared boolean not null default false;
grant insert(meetup_custom_declared) on public.marketplace_listings to authenticated;

-- Take the shared seller lock before any per-object evidence locks on
-- both inserts and edits.
alter trigger guard_marketplace_evidence_paths on public.marketplace_listings rename to guard_marketplace_state_paths;

revoke update on public.marketplace_listings from public,anon,authenticated,service_role;
revoke update(title,description,price,is_negotiable,category,item_condition,status,image_paths,
  meetup_location_id,meetup_other,meetup_instructions,meetup_acknowledged)
  on public.marketplace_listings from public,anon,authenticated,service_role;

-- Run after existing validation and before evidence is captured.
create function campuslink_private.version_marketplace_listing()
returns trigger language plpgsql set search_path='' as $$
begin
  if (to_jsonb(new)-'listing_revision') is distinct from (to_jsonb(old)-'listing_revision') then
    new.listing_revision:=gen_random_uuid();
  else
    new.listing_revision:=old.listing_revision;
  end if;
  return new;
end;
$$;
create trigger zz_version_marketplace_listing before update on public.marketplace_listings
  for each row execute function campuslink_private.version_marketplace_listing();
revoke all on function campuslink_private.version_marketplace_listing() from public,anon,authenticated,service_role;

create function public.edit_marketplace_listing(p_id uuid,p_revision uuid,p_patch jsonb)
returns public.marketplace_listings language plpgsql security definer set search_path='' as $$
declare l public.marketplace_listings; proposed public.marketplace_listings;
  item_keys text[]:=array['title','description','price','is_negotiable','category','item_condition','image_paths'];
  meetup_keys text[]:=array['meetup_location_id','meetup_other','meetup_instructions','meetup_acknowledged','meetup_custom_declared'];
begin
  select * into l from public.marketplace_listings where id=p_id and seller_id=auth.uid() for update;
  if l.id is null or not campuslink_private.marketplace_eligible() then
    raise exception using errcode='42501',message='Listing unavailable.';
  end if;
  perform campuslink_private.marketplace_seller_lock(l.seller_id);
  if l.listing_revision is distinct from p_revision then
    raise exception using errcode='PT409',message='Listing changed. Refresh before saving.';
  end if;
  if jsonb_typeof(p_patch) is distinct from 'object' or p_patch-(item_keys||meetup_keys)<>'{}'::jsonb then
    raise exception using errcode='22023',message='Invalid listing fields.';
  end if;
  if l.status='Sold' or l.moderation_state<>'clear' then
    raise exception using errcode='PT422',message='Listing details and photos are retained and cannot be edited in this state.';
  end if;
  if p_patch ?| item_keys and not campuslink_private.marketplace_can_trade(l) then
    raise exception using errcode='PT422',message='Only meetup corrections are allowed before restoring availability.';
  end if;
  proposed:=jsonb_populate_record(l,p_patch);
  if p_patch ?| meetup_keys and l.meetup_policy_version is distinct from 2 then proposed.meetup_policy_version:=null; end if;
  if proposed is not distinct from l then return l; end if;
  update public.marketplace_listings set title=proposed.title,description=proposed.description,price=proposed.price,
    is_negotiable=proposed.is_negotiable,category=proposed.category,item_condition=proposed.item_condition,
    image_paths=proposed.image_paths,meetup_location_id=proposed.meetup_location_id,meetup_other=proposed.meetup_other,
    meetup_instructions=proposed.meetup_instructions,meetup_acknowledged=proposed.meetup_acknowledged,
    meetup_custom_declared=proposed.meetup_custom_declared,meetup_policy_version=proposed.meetup_policy_version
    where id=l.id returning * into l;
  return l;
end;
$$;
revoke all on function public.edit_marketplace_listing(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.edit_marketplace_listing(uuid,uuid,jsonb) to authenticated;

-- A restoration locks the catalog row for the full transaction. A later
-- catalog change never rewrites the listing's recorded name or version.
create or replace function campuslink_private.require_meetup_before_marketplace_restore()
returns trigger language plpgsql set search_path='' as $$
begin
  if not ((old.owner_archived_at is not null and new.owner_archived_at is null)
      or new.sale_epoch is distinct from old.sale_epoch
      or (old.moderation_state<>'clear' and new.moderation_state='clear')) then
    return new;
  end if;
  if new.meetup_location_id is not null then
    perform from campuslink_private.marketplace_meetup_locations
      where id=new.meetup_location_id and enabled for share;
    if not found then
      raise exception using errcode='PT422',message='The recorded campus meetup location is no longer approved.';
    end if;
  end if;
  if new.meetup_policy_version is distinct from 2 or new.meetup_location_name is null
    or (new.meetup_location_id is null and not new.meetup_custom_declared) then
    raise exception using errcode='PT422',message='Set a campus meetup location and acknowledge transaction safety before restoring.';
  end if;
  return new;
end;
$$;

create table campuslink_private.marketplace_inventory_holds (
  decision_id uuid not null references campuslink_private.administrative_decisions(id),
  listing_id uuid not null references public.marketplace_listings(id),
  primary key(listing_id,decision_id)
);
alter table campuslink_private.marketplace_inventory_holds enable row level security;
revoke all on campuslink_private.marketplace_inventory_holds from public,anon,authenticated,service_role;
create trigger marketplace_inventory_holds_immutable before update or delete
  on campuslink_private.marketplace_inventory_holds for each row
  execute function campuslink_private.club_event_immutable_record();

-- Pin the listing version when a new conversation is opened under the
-- existing listing/seller locks. Earlier threads have no proven evidence pin.
alter table campuslink_private.message_threads
  add column marketplace_evidence_id uuid references campuslink_private.marketplace_listing_evidence(id);

create function campuslink_private.pin_marketplace_thread_evidence()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.kind='marketplace' then
    select e.id into new.marketplace_evidence_id from campuslink_private.marketplace_listing_evidence e
      where e.listing_id=new.subject and e.seller_id=new.recipient
      order by e.recorded_at desc,e.id desc limit 1;
  end if;
  return new;
end;
$$;
create trigger pin_marketplace_thread_evidence before insert on campuslink_private.message_threads
  for each row execute function campuslink_private.pin_marketplace_thread_evidence();
revoke all on function campuslink_private.pin_marketplace_thread_evidence() from public,anon,authenticated,service_role;

create function campuslink_private.marketplace_evidence_reader(e campuslink_private.marketplace_listing_evidence)
returns boolean language sql stable set search_path='' as $$
  select campuslink_private.is_platform_administrator() or
    (campuslink_private.marketplace_eligible() and (e.seller_id=auth.uid() or exists (
      select from campuslink_private.message_threads t where t.kind='marketplace'
        and t.subject=e.listing_id and t.recipient=e.seller_id and t.initiator=auth.uid()
        and t.marketplace_evidence_id=e.id)))
$$;
revoke all on function campuslink_private.marketplace_evidence_reader(campuslink_private.marketplace_listing_evidence)
  from public,anon,authenticated,service_role;

create or replace function campuslink_private.marketplace_listing_visible(candidate public.marketplace_listings)
returns boolean language sql stable security definer set search_path='' as $$
  select campuslink_private.marketplace_eligible() and (candidate.seller_id=auth.uid()
    or exists(select from public.marketplace_listings l where l.id=candidate.id and campuslink_private.marketplace_can_trade(l)))
$$;

create function public.marketplace_participant_listing(p_listing uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',l.id,'seller_id',l.seller_id,'created_at',l.created_at,'status',l.status,
    'title',e.details->'title','description',e.details->'description','price',e.details->'price',
    'is_negotiable',e.details->'is_negotiable','category',e.details->'category','item_condition',e.details->'condition',
    'image_paths',e.image_paths,'meetup_location_name',e.details->'meetup_location_name',
    'meetup_instructions',e.details->'meetup_instructions','trade_open',false,'historical_snapshot',true)
  from campuslink_private.message_threads t
  join campuslink_private.marketplace_listing_evidence e on e.id=t.marketplace_evidence_id
    and e.listing_id=t.subject and e.seller_id=t.recipient
  join public.marketplace_listings l on l.id=e.listing_id
  where t.kind='marketplace' and t.subject=p_listing and t.initiator=auth.uid()
    and campuslink_private.marketplace_eligible() and not campuslink_private.marketplace_can_trade(l)
$$;
revoke all on function public.marketplace_participant_listing(uuid) from public,anon,authenticated,service_role;
grant execute on function public.marketplace_participant_listing(uuid) to authenticated;


create or replace function campuslink_private.validate_marketplace_meetup()
returns trigger language plpgsql security definer set search_path='' as $$
declare location campuslink_private.marketplace_meetup_locations;
begin
  if tg_op='UPDATE' and row(new.meetup_location_id,new.meetup_other,new.meetup_instructions,new.meetup_acknowledged,new.meetup_custom_declared,new.meetup_policy_version)
    is not distinct from row(old.meetup_location_id,old.meetup_other,old.meetup_instructions,old.meetup_acknowledged,
      old.meetup_custom_declared,old.meetup_policy_version) then
    return new;
  end if;
  if not new.meetup_acknowledged or length(coalesce(new.meetup_instructions,''))>500 then
    raise exception using errcode='22023',message='Acknowledge transaction safety and use at most 500 characters of meetup instructions.';
  end if;
  if tg_op='INSERT' or new.meetup_policy_version is distinct from 2 then
    new.meetup_policy_version:=2;
    new.meetup_acknowledged_at:=clock_timestamp();
  end if;
  if new.meetup_location_id is null then
    if not new.meetup_custom_declared or new.meetup_other is null or length(btrim(new.meetup_other)) not between 3 and 160 then
      raise exception using errcode='22023',message='Describe the public on-campus meetup location.';
    end if;
    new.meetup_location_name:=btrim(new.meetup_other);
    new.meetup_location_version:=null;
  else
    select * into location from campuslink_private.marketplace_meetup_locations where id=new.meetup_location_id and enabled for share;
    if not found or new.meetup_other is not null then
      raise exception using errcode='22023',message='Select a currently approved campus meetup location.';
    end if;
    new.meetup_custom_declared:=false;
    new.meetup_location_name:=location.name;
    new.meetup_location_version:=location.version;
  end if;
  return new;
end;
$$;

drop trigger validate_marketplace_meetup on public.marketplace_listings;
create trigger validate_marketplace_meetup before insert or update of meetup_location_id,meetup_other,meetup_instructions,
  meetup_acknowledged,meetup_custom_declared,meetup_policy_version on public.marketplace_listings
  for each row execute function campuslink_private.validate_marketplace_meetup();

create function public.marketplace_listing_action(p_id uuid,p_action text,p_revision uuid,p_confirm_sold boolean default false,
  p_hold_revision uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare l public.marketplace_listings; next_epoch uuid; hold_revision uuid;
begin
  select * into l from public.marketplace_listings where id=p_id and seller_id=auth.uid() for update;
  if l.id is null or not campuslink_private.marketplace_eligible() then raise exception using errcode='42501',message='Listing unavailable.'; end if;
  perform campuslink_private.marketplace_seller_lock(l.seller_id);
  if p_revision is distinct from l.listing_revision then raise exception using errcode='PT409',message='Listing changed. Refresh before continuing.'; end if;
  if p_action='archive' and l.owner_archived_at is null then
    update public.marketplace_listings set owner_archived_at=coalesce(owner_archived_at,clock_timestamp()) where id=l.id;
  elsif p_action='restore' then
    select epoch,last_decision into next_epoch,hold_revision
      from campuslink_private.marketplace_selling_state where seller_id=l.seller_id;
    if p_hold_revision is distinct from hold_revision then
      raise exception using errcode='PT409',message='The selling restriction changed. Refresh before restoring.';
    end if;
    if l.status='Sold' or l.moderation_state<>'clear' or campuslink_private.marketplace_restricted(l.seller_id)
      or campuslink_private.marketplace_can_trade(l) then
      raise exception using errcode='42501',message='This listing cannot be restored.';
    end if;
    update public.marketplace_listings set owner_archived_at=null,sale_epoch=next_epoch where id=l.id;
  elsif p_action in ('Available','Reserved','Sold') then
    if p_action=l.status then raise exception using errcode='PT409',message='This listing already has that status.'; end if;
    if p_action='Sold' and p_confirm_sold is distinct from true then raise exception using errcode='22023',message='Confirm the irreversible Sold declaration.'; end if;
    update public.marketplace_listings set status=p_action where id=l.id;
  else raise exception using errcode='22023',message='Invalid listing action.';
  end if;
  return l.id;
end;
$$;

create or replace function public.moderate_marketplace_listing(p_id uuid,p_revision uuid,p_decision text,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare l public.marketplace_listings; authority text; original campuslink_private.administrative_decisions; decision uuid;
begin
  if p_decision is null or p_decision not in ('clear','archived','blocked') or p_reason is null
    or length(btrim(p_reason)) not between 1 and 2000 then
    raise exception using errcode='22023',message='Select a moderation decision and provide a reason.';
  end if;
  authority:=campuslink_private.lock_administrator_authority(auth.uid());
  if authority is null then raise exception using errcode='42501',message='Listing moderation unavailable.'; end if;
  select * into l from public.marketplace_listings where id=p_id for update;
  if l.id is null or authority is null then raise exception using errcode='42501',message='Listing moderation unavailable.'; end if;
  perform campuslink_private.marketplace_seller_lock(l.seller_id);
  if l.listing_revision is distinct from p_revision or l.moderation_state=p_decision then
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

create or replace function public.marketplace_selling_decision(p_seller uuid,p_restrict boolean,p_expires timestamptz,p_reason text,p_expected uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare authority text; prior campuslink_private.marketplace_selling_state; original campuslink_private.administrative_decisions; decision uuid; moment timestamptz;
begin
  if p_seller is null or p_restrict is null or p_reason is null or length(btrim(p_reason)) not between 1 and 2000 then
    raise exception using errcode='22023',message='A seller, decision and reason are required.';
  end if;
  authority:=campuslink_private.lock_administrator_authority(auth.uid());
  if authority is null or not campuslink_private.is_verified_student(p_seller) then raise exception using errcode='42501',message='Seller decision unavailable.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_seller::text,519218));
  moment:=clock_timestamp();
  if p_expires is not null and (not p_restrict or not isfinite(p_expires) or p_expires<=moment) then
    raise exception using errcode='22023',message='Select an expiration in the future.';
  end if;
  select * into prior from campuslink_private.marketplace_selling_state where seller_id=p_seller;
  if prior.last_decision is distinct from p_expected or (not p_restrict and prior.restricted_at is null) then
    raise exception using errcode='PT409',message='Seller restriction changed. Refresh before continuing.';
  end if;
  select * into original from campuslink_private.administrative_decisions where id=prior.last_decision;
  if original.protected and authority<>'super_administrator' then raise exception using errcode='42501',message='This selling decision is protected.'; end if;
  insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,
    actor_authority,reason,protected,reverses_id,before_values,after_values)
  values('marketplace',case when p_restrict then 'selling_restricted' else 'selling_restored' end,'marketplace_seller',p_seller,
    auth.uid(),campuslink_private.account_actor_name(auth.uid()),authority,btrim(p_reason),authority='super_administrator',
    case when p_restrict=(prior.restricted_at is null) then original.id end,
    jsonb_build_object('restricted_at',prior.restricted_at,'expires_at',prior.expires_at),
    jsonb_build_object('restricted_at',case when p_restrict then moment end,'expires_at',p_expires)) returning id into decision;
  if p_restrict then
    insert into campuslink_private.marketplace_inventory_holds(decision_id,listing_id)
    select decision,l.id from public.marketplace_listings l where l.seller_id=p_seller and l.status in ('Available','Reserved');
  end if;
  insert into campuslink_private.marketplace_selling_state(seller_id,epoch,restricted_at,expires_at,reason,last_decision)
  values(p_seller,case when p_restrict then gen_random_uuid() else prior.epoch end,case when p_restrict then moment end,p_expires,btrim(p_reason),decision)
  on conflict(seller_id) do update set epoch=excluded.epoch,restricted_at=excluded.restricted_at,
    expires_at=excluded.expires_at,reason=excluded.reason,last_decision=excluded.last_decision;
  return decision;
end;
$$;

create or replace function public.save_marketplace_meetup_location(p_id uuid,p_version integer,p_name text,p_enabled boolean,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare old campuslink_private.marketplace_meetup_locations; next_row campuslink_private.marketplace_meetup_locations; authority text; previous campuslink_private.administrative_decisions;
begin
  if p_id is null or p_name is null or p_enabled is null or p_reason is null or length(btrim(p_reason)) not between 1 and 2000 then
    raise exception using errcode='22023',message='Location name, availability and decision reason are required.';
  end if;
  authority:=campuslink_private.lock_administrator_authority(auth.uid());
  if authority is null then raise exception using errcode='42501',message='Administrator access required.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,34815));
  select * into old from campuslink_private.marketplace_meetup_locations where id=p_id for update;
  if p_version is distinct from coalesce(old.version,0) then raise exception using errcode='PT409',message='Location changed. Refresh before saving.'; end if;
  if old.id is not null then
    if row(old.name,old.enabled) is not distinct from row(btrim(p_name),p_enabled) then
      raise exception using errcode='PT409',message='The catalog entry is unchanged.';
    end if;
    previous:=campuslink_private.latest_decision('marketplace_meetup_location',p_id,array['meetup_catalog_changed']);
    if previous.protected and authority<>'super_administrator' then
      raise exception using errcode='42501',message='This campus meetup catalog decision is protected.';
    end if;
  end if;
  insert into campuslink_private.marketplace_meetup_locations(id,name,enabled) values(p_id,btrim(p_name),p_enabled)
    on conflict(id) do update set name=excluded.name,enabled=excluded.enabled,version=old.version+1 returning * into next_row;
  insert into campuslink_private.administrative_decisions(module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,reason,protected,reverses_id,before_values,after_values)
    values('marketplace','meetup_catalog_changed','marketplace_meetup_location',p_id,auth.uid(),
      campuslink_private.account_actor_name(auth.uid()),authority,btrim(p_reason),authority='super_administrator',
      case when previous.before_values->>'name'=next_row.name
        and (previous.before_values->>'enabled')::boolean=next_row.enabled then previous.id end,
      jsonb_build_object('name',old.name,'enabled',old.enabled,'version',old.version),
      jsonb_build_object('name',next_row.name,'enabled',next_row.enabled,'version',next_row.version));
  return p_id;
end;
$$;

create or replace function campuslink_private.marketplace_image_read(p_path text,p_owner text,p_created timestamptz)
returns boolean language sql stable security definer set search_path='' as $$
  select (campuslink_private.marketplace_eligible() and exists(select from public.marketplace_listings l
      where l.image_paths @> array[p_path] and campuslink_private.marketplace_can_trade(l)
      and campuslink_private.marketplace_image_path(p_path,l.seller_id)))
    or exists(select from campuslink_private.marketplace_listing_evidence e
      where e.image_paths @> array[p_path] and campuslink_private.marketplace_image_path(p_path,e.seller_id)
        and campuslink_private.marketplace_evidence_reader(e))
    or (campuslink_private.marketplace_eligible() and p_owner=auth.uid()::text
      and campuslink_private.marketplace_image_path(p_path,auth.uid())
      and p_created >= (select installed_at from campuslink_private.marketplace_image_policy_epoch)
      and not exists(select from campuslink_private.marketplace_image_publications p where p.path=p_path))
$$;

create or replace function public.marketplace_listing_history(p_listing uuid,p_offset integer default 0)
returns table(recorded_at timestamptz,details jsonb,image_paths text[])
language sql stable security definer set search_path='' as $$
  select e.recorded_at,e.details,e.image_paths from campuslink_private.marketplace_listing_evidence e
  where e.listing_id=p_listing and campuslink_private.marketplace_evidence_reader(e)
  order by e.recorded_at desc,e.id desc limit 31 offset greatest(coalesce(p_offset,0),0)
$$;

create or replace function public.marketplace_admin_listing_state(p_listing uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not campuslink_private.is_platform_administrator() then
    raise exception using errcode='42501',message='Marketplace governance requires administrator access.';
  end if;
  return (select jsonb_build_object('seller',l.seller_id,'moderation',l.moderation_state,'revision',l.listing_revision,'sale_status',l.status,
    'protected',coalesce((campuslink_private.latest_decision('marketplace_listing',l.id,array['moderation_changed'])).protected,false),
    'can_override',campuslink_private.administrator_authority(auth.uid())='super_administrator',
    'decision',s.last_decision,'restricted_since',s.restricted_at,'expires_at',s.expires_at,
    'restricted',campuslink_private.marketplace_restricted(l.seller_id),
    'restriction_reason',s.reason,'meetup',l.meetup_location_name)
    from public.marketplace_listings l left join campuslink_private.marketplace_selling_state s on s.seller_id=l.seller_id where l.id=p_listing);
end;
$$;

create or replace function campuslink_private.thread_header(t campuslink_private.message_threads, scope text, since timestamptz)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',t.id,'kind',t.kind,'subject',t.subject,
    'name',case when t.kind='group' then c.name when t.kind='university' and scope='student' then 'University Administration'
      else coalesce(nullif(btrim(p.full_name),''),'CampusLink member') end,
    'context',coalesce(case when visible.live then l.title else e.details->>'title' end,t.snapshot,c.name),
    'listing_status',case when t.kind='marketplace' then coalesce(l.status::text,'Deleted') end,
    'price',case when visible.live then l.price else (e.details->>'price')::numeric end,
    'cover_path',case when visible.live then l.image_paths[1] else e.image_paths[1] end,'seller',l.seller_id,
    'activity',coalesce(m.created_at,greatest(t.created_at,since)),
    'latest',case when m.removed is not null then 'Message unavailable' else left(m.body,110) end,
    'unread',exists(select from campuslink_private.messages u where u.thread_id=t.id and u.created_at>=since and u.author<>auth.uid()
       and u.removed is null and not exists(select from campuslink_private.message_reads r where r.viewer=auth.uid() and r.message_id=u.id)))
  from (select 1) base left join public.clubs c on t.kind in ('club','group','membership') and c.id=t.subject
  left join public.marketplace_listings l on t.kind='marketplace' and l.id=t.subject and l.seller_id=t.recipient
  left join lateral (select l.seller_id=auth.uid() or campuslink_private.marketplace_can_trade(l) as live) visible on l.id is not null
  left join campuslink_private.marketplace_listing_evidence e on e.id=t.marketplace_evidence_id
    and e.listing_id=t.subject and e.seller_id=t.recipient and t.initiator=auth.uid() and not visible.live
  left join public.profiles p on p.id=case when t.initiator=auth.uid() then t.recipient else t.initiator end and t.kind<>'group'
  left join lateral (select u.body,u.created_at,u.removed from campuslink_private.messages u
    where u.thread_id=t.id and u.created_at>=since order by u.id desc limit 1) m on true
$$;

create or replace function public.campuslink_message_history(p_scope text,p_club uuid,p_thread uuid,p_before bigint default null,
  p_after bigint default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  t campuslink_private.message_threads;
  since timestamptz;
  first_unread bigint;
  entries jsonb;
begin
  select * into t from campuslink_private.message_threads where id=p_thread;
  since := campuslink_private.message_access(t,p_scope,p_club,false,statement_timestamp());
  if t.id is null or since is null then raise exception using errcode='42501',message='Conversation unavailable.'; end if;
  if p_before is null and p_after is null then
    select min(m.id) into first_unread from campuslink_private.messages m
    where m.thread_id=t.id and m.created_at>=since and m.author<>auth.uid() and m.removed is null
      and not exists(select from campuslink_private.message_reads r where r.viewer=auth.uid() and r.message_id=m.id);
  end if;
  with page as (
    select m from campuslink_private.messages m
    where m.thread_id=t.id and m.created_at>=since and (p_before is null or m.id<p_before)
      and (coalesce(p_after,first_unread) is null or m.id>=coalesce(p_after+1,first_unread))
    order by case when coalesce(p_after,first_unread) is not null then m.id end asc,m.id desc limit 41
  ) select coalesce(jsonb_agg(campuslink_private.message_json(m,since) order by (m).id),'[]') into entries from page;
  return jsonb_build_object('thread',campuslink_private.thread_header(t,p_scope,since),'messages',entries,
    'first_unread',first_unread::text,
    'invitee',case when p_scope='club' and t.kind='membership' and t.recipient=auth.uid()
      and campuslink_private.club_message_start(t.subject,t.initiator,statement_timestamp()) is null
      then t.initiator end,
    'earlier',exists(select from campuslink_private.messages m where m.thread_id=t.id and m.created_at>=since and m.id<(entries->0->>'id')::bigint),
    'later',exists(select from campuslink_private.messages m where m.thread_id=t.id and m.created_at>=since and m.id>(entries->-1->>'id')::bigint),
    'meetup',case when t.kind='marketplace' then
      (select case when l.seller_id=auth.uid() or campuslink_private.marketplace_can_trade(l) then
        jsonb_build_object('location',l.meetup_location_name,'instructions',l.meetup_instructions)
      when e.id is not null then
        jsonb_build_object('location',e.details->'meetup_location_name','instructions',e.details->'meetup_instructions') end
      from public.marketplace_listings l left join campuslink_private.marketplace_listing_evidence e
        on e.id=t.marketplace_evidence_id and e.listing_id=l.id and e.seller_id=l.seller_id and t.initiator=auth.uid()
      where l.id=t.subject and l.seller_id=t.recipient)
    end,
    'can_write',campuslink_private.message_access(t,p_scope,p_club,true,statement_timestamp()) is not null,
    'can_moderate',t.kind='group' and exists(select from public.clubs c where c.id=t.subject and c.leader_id=auth.uid()));
end;
$$;

-- Retire the state-only mutation signatures so direct RPC callers cannot
-- bypass the listing revision contract.
revoke all on function public.marketplace_listing_action(uuid,text,text,boolean),
  public.moderate_marketplace_listing(uuid,text,text,text) from public,anon,authenticated,service_role;
drop function public.marketplace_listing_action(uuid,text,text,boolean);
drop function public.moderate_marketplace_listing(uuid,text,text,text);
revoke all on function public.marketplace_listing_action(uuid,text,uuid,boolean,uuid),
  public.moderate_marketplace_listing(uuid,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.marketplace_listing_action(uuid,text,uuid,boolean,uuid),
  public.moderate_marketplace_listing(uuid,uuid,text,text) to authenticated;

drop function public.marketplace_listing_availability(uuid[]);
create function public.marketplace_listing_availability(p_listings uuid[])
returns table(id uuid,trade_open boolean,hold_revision uuid)
language sql stable security definer set search_path='' as $$
  select l.id,campuslink_private.marketplace_can_trade(l),case when l.seller_id=auth.uid() then s.last_decision end
  from public.marketplace_listings l left join campuslink_private.marketplace_selling_state s on s.seller_id=l.seller_id
  where l.id=any(p_listings) and cardinality(p_listings) between 1 and 25 and campuslink_private.marketplace_eligible()
    and (campuslink_private.marketplace_can_trade(l) or campuslink_private.marketplace_history_reader(l.id,l.seller_id))
$$;
revoke all on function public.marketplace_listing_availability(uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.marketplace_listing_availability(uuid[]) to authenticated;

create function public.marketplace_admin_seller_state(p_seller uuid,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare authority text:=campuslink_private.administrator_authority(auth.uid());
begin
  if authority is null then
    raise exception using errcode='42501',message='Marketplace governance requires administrator access.';
  end if;
  if not campuslink_private.is_verified_student(p_seller) then return null; end if;
  return (
    select jsonb_build_object('decision',s.last_decision,'protected',coalesce(d.protected,false),
      'can_override',authority='super_administrator','restricted_since',s.restricted_at,'expires_at',s.expires_at,
      'restricted',campuslink_private.marketplace_restricted(p_seller),'history',
      (select coalesce(jsonb_agg(to_jsonb(h) order by h.recorded_at desc,h.id desc),'[]')
       from (select id,action,recorded_at,actor_name,actor_authority,reason,protected,reverses_id,
                    after_values->>'expires_at' as expires_at
             from campuslink_private.administrative_decisions
             where entity_type='marketplace_seller' and entity_id=p_seller
             order by recorded_at desc,id desc limit 31 offset greatest(coalesce(p_offset,0),0)) h))
    from (select 1) base
    left join campuslink_private.marketplace_selling_state s on s.seller_id=p_seller
    left join campuslink_private.administrative_decisions d on d.id=s.last_decision);
end;
$$;

create function public.marketplace_listing_decisions(p_listing uuid,p_offset integer default 0)
returns table(id uuid,action text,recorded_at timestamptz,protected boolean,reverses_id uuid,reason text,
  expires_at text,location text,location_version text,result text)
language sql stable security definer set search_path='' as $$
  with visible as materialized (
    select l.id,campuslink_private.is_platform_administrator() as administrator
    from public.marketplace_listings l where l.id=p_listing and
      (campuslink_private.is_platform_administrator() or
       (l.seller_id=auth.uid() and campuslink_private.marketplace_eligible()))
  ), ledger as (
    select d,v.administrator from visible v join campuslink_private.administrative_decisions d
      on d.entity_type='marketplace_listing' and d.entity_id=v.id
    union all
    select d,v.administrator from visible v
      join campuslink_private.marketplace_inventory_holds h on h.listing_id=v.id
      join campuslink_private.administrative_decisions d on d.id=h.decision_id
    union all
    select d,v.administrator from visible v
      join campuslink_private.marketplace_inventory_holds h on h.listing_id=v.id
      join campuslink_private.administrative_decisions d on d.reverses_id=h.decision_id and d.action='selling_restored'
  )
  select (d).id,(d).action,(d).recorded_at,(d).protected,(d).reverses_id,case when administrator then (d).reason end,
    (d).after_values->>'expires_at',(d).after_values->>'location',(d).after_values->>'location_version',
    coalesce((d).after_values->>'status',(d).after_values->>'moderation_state')
  from ledger order by (d).recorded_at desc,(d).id desc limit 31 offset greatest(coalesce(p_offset,0),0)
$$;
revoke all on function public.marketplace_admin_seller_state(uuid,integer),
  public.marketplace_listing_decisions(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.marketplace_admin_seller_state(uuid,integer),
  public.marketplace_listing_decisions(uuid,integer) to authenticated;

create or replace function campuslink_private.capture_marketplace_evidence()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into campuslink_private.marketplace_listing_evidence(listing_id,seller_id,actor_id,details,image_paths)
  values(new.id,new.seller_id,auth.uid(),jsonb_build_object('title',new.title,'description',new.description,
    'price',new.price,'is_negotiable',new.is_negotiable,'category',new.category,'condition',new.item_condition,'status',new.status,
    'owner_archived_at',new.owner_archived_at,'moderation_state',new.moderation_state,'sale_epoch',new.sale_epoch,
    'meetup_location_id',new.meetup_location_id,'meetup_location_name',new.meetup_location_name,
    'meetup_location_version',new.meetup_location_version,'meetup_instructions',new.meetup_instructions,
    'custom_location_declared',new.meetup_custom_declared,'acknowledged',new.meetup_acknowledged,'policy_version',new.meetup_policy_version,
    'acknowledged_at',new.meetup_acknowledged_at),coalesce(new.image_paths,'{}'));
  return new;
end;
$$;

commit;
