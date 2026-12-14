begin;
set local lock_timeout='5s';

create function campuslink_private.record_marketplace_lifecycle()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  entity uuid;
  action_name text;
  previous jsonb:='{}';
  resulting jsonb:='{}';
begin
  if tg_op<>'INSERT' then
    previous:=jsonb_build_object('status',old.status,'price',old.price,'category',old.category);
  end if;
  if tg_op<>'DELETE' then
    resulting:=jsonb_build_object('status',new.status,'price',new.price,'category',new.category);
  end if;
  if tg_op='INSERT' then
    entity:=new.id; action_name:='created';
  elsif tg_op='DELETE' then
    entity:=old.id; action_name:='removed';
  elsif previous<>resulting then
    entity:=new.id;
    action_name:=case when old.status is distinct from new.status then 'status_changed' else 'listing_details_changed' end;
  else
    return new;
  end if;
  insert into campuslink_private.administrative_decisions
    (module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,before_values,after_values,administrative_event)
  values ('marketplace',action_name,'marketplace_listing',entity,actor,campuslink_private.account_actor_name(actor),
    case when actor is null then 'system' else 'non_administrative' end,previous,resulting,false);
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
create trigger record_marketplace_lifecycle after insert or update of status,price,category or delete on public.marketplace_listings
  for each row execute function campuslink_private.record_marketplace_lifecycle();

create function campuslink_private.record_venue_decision()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  authority text:=campuslink_private.lock_administrator_authority(actor);
  action_name text;
  previous jsonb;
  resulting jsonb;
  snapshot text;
begin
  if authority is null then return new; end if;
  if tg_table_name='club_event_venue_audit' then
    if new.actor_id is distinct from actor then return new; end if;
    action_name:='settings_changed';
    snapshot:=new.actor_name_snapshot;
    previous:=jsonb_strip_nulls(jsonb_build_object('capacity',new.before_data->'capacity','enabled',new.before_data->'enabled'));
    resulting:=jsonb_strip_nulls(jsonb_build_object('capacity',new.after_data->'capacity','enabled',new.after_data->'enabled'));
  else
    if new.administrator_id is distinct from actor then return new; end if;
    action_name:='buffers_changed';
    snapshot:=new.administrator_name;
    previous:=jsonb_build_object('preparation_minutes',new.previous_preparation,'cleanup_minutes',new.previous_cleanup);
    resulting:=jsonb_build_object('preparation_minutes',new.preparation_minutes,'cleanup_minutes',new.cleanup_minutes);
  end if;
  insert into campuslink_private.administrative_decisions
    (module,action,entity_type,entity_id,actor_id,actor_name,actor_authority,reason,before_values,after_values)
  values ('venues',action_name,'venue',new.venue_id,actor,snapshot,authority,new.reason,previous,resulting);
  return new;
end;
$$;
create trigger record_venue_decision after insert on public.club_event_venue_audit
  for each row execute function campuslink_private.record_venue_decision();
create trigger record_venue_buffer_decision after insert on public.club_event_venue_buffer_audit
  for each row execute function campuslink_private.record_venue_decision();

revoke all on function campuslink_private.record_marketplace_lifecycle(),campuslink_private.record_venue_decision()
  from public,anon,authenticated,service_role;

-- Creation time and seller UUID are recorded facts. The initial listing details
-- were not versioned and are deliberately absent from the imported record.
insert into campuslink_private.administrative_decisions
  (id,module,action,entity_type,entity_id,actor_id,actor_authority,recorded_at,legacy_record,administrative_event)
select md5('legacy:marketplace_listing:'||id)::uuid,'marketplace','created','marketplace_listing',id,seller_id,'unknown',created_at,true,false
from public.marketplace_listings where created_at is not null;

commit;
