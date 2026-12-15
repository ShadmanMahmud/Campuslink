begin;
set local lock_timeout='5s';

create function campuslink_private.marketplace_meetup_ready(l public.marketplace_listings)
returns boolean language sql stable set search_path='' as $$
  select l.meetup_policy_version is not distinct from 2 and l.meetup_acknowledged and
    l.meetup_acknowledged_at is not null and l.meetup_location_name is not null and
    case when l.meetup_location_id is null then l.meetup_custom_declared
      else exists(select from campuslink_private.marketplace_meetup_locations
        where id=l.meetup_location_id and enabled)
    end
$$;
revoke all on function campuslink_private.marketplace_meetup_ready(public.marketplace_listings)
  from public,anon,authenticated,service_role;

-- Listing mutations change no key referenced by the hold or evidence FKs.
-- NO KEY UPDATE still serializes listing writes and conflicts with the
-- Messaging FOR SHARE lock, but is compatible with restriction FK KEY SHARE.
-- Keep restriction decisions, inventory links and conversation closure atomic.

create or replace function public.edit_marketplace_listing(p_id uuid,p_revision uuid,p_patch jsonb)
returns public.marketplace_listings language plpgsql security definer set search_path='' as $$
declare l public.marketplace_listings; proposed public.marketplace_listings;
  item_keys text[]:=array['title','description','price','is_negotiable','category','item_condition','image_paths'];
  meetup_keys text[]:=array['meetup_location_id','meetup_other','meetup_instructions','meetup_acknowledged','meetup_custom_declared'];
begin
  select * into l from public.marketplace_listings where id=p_id and seller_id=auth.uid() for no key update;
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
  if l.status='Sold' or (l.moderation_state<>'clear' and
    (not (p_patch ?| meetup_keys) or p_patch ?| item_keys or campuslink_private.marketplace_meetup_ready(l))) then
    raise exception using errcode='PT422',message='Listing details and photos are retained and cannot be edited in this state.';
  end if;
  if p_patch ?| item_keys and not campuslink_private.marketplace_can_trade(l) then
    raise exception using errcode='PT422',message='Only meetup corrections are allowed before restoring availability.';
  end if;
  if p_patch ?| meetup_keys and l.meetup_policy_version is distinct from 2
    and p_patch->'meetup_acknowledged' is distinct from 'true'::jsonb then
    raise exception using errcode='PT422',message='Acknowledge the current transaction safety guidelines.';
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

create or replace function public.marketplace_listing_action(p_id uuid,p_action text,p_revision uuid,p_confirm_sold boolean default false,
  p_hold_revision uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare l public.marketplace_listings; next_epoch uuid; hold_revision uuid;
begin
  select * into l from public.marketplace_listings where id=p_id and seller_id=auth.uid() for no key update;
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
  select * into l from public.marketplace_listings where id=p_id for no key update;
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
  if not campuslink_private.marketplace_meetup_ready(new) then
    raise exception using errcode='PT422',message='Set a campus meetup location and acknowledge transaction safety before restoring.';
  end if;
  return new;
end;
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
    'restriction_reason',s.reason,'meetup',l.meetup_location_name,
    'meetup_ready',campuslink_private.marketplace_meetup_ready(l))
    from public.marketplace_listings l left join campuslink_private.marketplace_selling_state s on s.seller_id=l.seller_id where l.id=p_listing);
end;
$$;

drop function public.marketplace_listing_availability(uuid[]);
create or replace function public.marketplace_listing_availability(p_listings uuid[])
returns table(id uuid,trade_open boolean,hold_revision uuid,can_fix_moderated_meetup boolean)
language sql stable security definer set search_path='' as $$
  select l.id,campuslink_private.marketplace_can_trade(l),case when l.seller_id=auth.uid() then s.last_decision end,
    l.seller_id=auth.uid() and l.status<>'Sold' and l.moderation_state<>'clear'
      and not campuslink_private.marketplace_meetup_ready(l)
  from public.marketplace_listings l left join campuslink_private.marketplace_selling_state s on s.seller_id=l.seller_id
  where l.id=any(p_listings) and cardinality(p_listings) between 1 and 25 and campuslink_private.marketplace_eligible()
    and (campuslink_private.marketplace_can_trade(l) or campuslink_private.marketplace_history_reader(l.id,l.seller_id))
$$;

revoke all on function public.marketplace_listing_availability(uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.marketplace_listing_availability(uuid[]) to authenticated;

commit;
