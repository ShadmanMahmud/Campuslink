-- Executed only on a disposable migrated database.
begin;
do $$
declare
  buyer uuid := gen_random_uuid();
  seller uuid := gen_random_uuid();
  stranger uuid := gen_random_uuid();
  admin uuid := gen_random_uuid();
  second_admin uuid := gen_random_uuid();
  item uuid := gen_random_uuid();
  actor uuid;
  thread uuid;
  official uuid;
  first_id text;
  second_id text;
  request uuid := gen_random_uuid();
  box jsonb;
begin
  foreach actor in array array[buyer,seller,stranger,admin,second_admin] loop
    insert into auth.users values (actor,actor::text||'@sd.taylors.edu.my',clock_timestamp());
    insert into public.profiles(id,full_name,student_id,course) values(actor,'Synthetic student',actor::text,'Computing');
  end loop;
  insert into campuslink_private.platform_administrators(user_id) values(admin),(second_admin);
  insert into public.marketplace_listings(id,seller_id,title,price,status) values(item,seller,'Calculator',72,'Available');
  perform set_config('request.jwt.claim.sub',buyer::text,true);
  thread := public.open_campuslink_message('marketplace',item,null);
  assert thread = public.open_campuslink_message('marketplace',item,null);
  first_id := public.campuslink_message_mutation('student',null,thread,'send',p_body=>'Is it available?',p_request=>request);
  assert first_id = public.campuslink_message_mutation('student',null,thread,'send',p_body=>'Is it available?',p_request=>request);
  second_id := public.campuslink_message_mutation('student',null,thread,'send',p_body=>'Can collect today',p_request=>gen_random_uuid());
  assert not (public.campuslink_message_inbox('student')->>'unread')::boolean;
  perform set_config('request.jwt.claim.sub',seller::text,true);
  box := public.campuslink_message_inbox('student',p_search=>'calculator');
  assert jsonb_array_length(box->'threads')=1 and (box->>'unread')::boolean;
  assert public.campuslink_message_history('student',null,thread)->>'first_unread'=first_id;
  perform public.campuslink_message_mutation('student',null,thread,'read',p_seen=>array[second_id::bigint]);
  assert (public.campuslink_message_inbox('student')->>'unread')::boolean;
  perform public.campuslink_message_mutation('student',null,thread,'read',p_seen=>array[first_id::bigint]);
  assert not (public.campuslink_message_inbox('student')->>'unread')::boolean;
  begin
    perform public.campuslink_message_mutation('student',null,thread,'edit',p_id=>first_id::bigint,p_version=>1,p_body=>'Forged');
    raise exception 'Cross-account edit was accepted';
  exception when insufficient_privilege then null; end;
  perform public.campuslink_message_mutation('student',null,thread,'report',p_id=>first_id::bigint,p_body=>'Unwanted contact');
  perform set_config('request.jwt.claim.sub',stranger::text,true);
  begin
    perform public.campuslink_message_history('student',null,thread);
    raise exception 'Cross-account read was accepted';
  exception when insufficient_privilege then null; end;
  assert not exists(select from public.lookup_official_message_students('Synthetic'));
  assert not exists(select from public.campuslink_message_reports());
  update public.marketplace_listings set status='Reserved' where id=item;
  begin
    perform public.open_campuslink_message('marketplace',item,null);
    raise exception 'Reserved listing accepted a new buyer';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',buyer::text,true);
  perform public.campuslink_message_mutation('student',null,thread,'send',p_body=>'Still interested',p_request=>gen_random_uuid());
  update public.marketplace_listings set status='Sold' where id=item;
  begin
    perform public.campuslink_message_mutation('student',null,thread,'send',p_body=>'Should fail',p_request=>gen_random_uuid());
    raise exception 'Sold listing accepted a new message';
  exception when insufficient_privilege then null; end;
  delete from public.marketplace_listings where id=item;
  assert public.campuslink_message_history('student',null,thread)->'thread'->>'listing_status'='Deleted';
  perform set_config('request.jwt.claim.sub',admin::text,true);
  assert exists(select from public.campuslink_message_reports() where body='Is it available?');
  official := public.open_campuslink_message('university',buyer,buyer);
  perform public.campuslink_message_mutation('administrator',null,official,'send',p_body=>'Official notice',p_request=>gen_random_uuid());
  assert jsonb_array_length(public.campuslink_message_inbox('student')->'threads')=0;
  perform set_config('request.jwt.claim.sub',second_admin::text,true);
  begin
    perform public.campuslink_message_history('administrator',null,official);
    raise exception 'Second administrator read a private official thread';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',buyer::text,true);
  perform public.campuslink_message_mutation('student',null,official,'send',p_body=>'Received',p_request=>gen_random_uuid());
  delete from campuslink_private.platform_administrators where user_id=admin;
  assert not (public.campuslink_message_history('student',null,official)->>'can_write')::boolean;
  assert not has_function_privilege('anon','public.campuslink_message_inbox(text,uuid,text,text,integer)','execute');
  assert not has_table_privilege('authenticated','campuslink_private.messages','select');
end;
$$;
rollback;
