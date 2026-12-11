BEGIN;
DO $$
DECLARE
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); moderator uuid:=gen_random_uuid();
  guest uuid:=gen_random_uuid(); unconfirmed uuid:=gen_random_uuid();
  q uuid:=gen_random_uuid(); other_question uuid:=gen_random_uuid();
  r uuid:=gen_random_uuid(); nested uuid:=gen_random_uuid(); result jsonb;
BEGIN
  INSERT INTO auth.users VALUES (a,'a@sd.taylors.edu.my',now()),(b,'b@sd.taylors.edu.my',now()),
    (moderator,'admin@sd.taylors.edu.my',now()),(guest,'guest@sd.taylors.edu.my',now()),(unconfirmed,'no@sd.taylors.edu.my',NULL);
  INSERT INTO public.profiles VALUES(a,'Fixture A','Test programme'),(b,'Fixture B','Test programme'),
    (guest,'Fixture incomplete',''),(unconfirmed,'Fixture unconfirmed','Test programme');
  INSERT INTO campuslink_private.platform_administrators VALUES(moderator);
  ASSERT NOT has_table_privilege('authenticated','campuslink_private.academic_questions','SELECT,INSERT,UPDATE,DELETE');
  ASSERT NOT has_table_privilege('authenticated','campuslink_private.academic_archives','SELECT,INSERT,UPDATE,DELETE');
  ASSERT NOT has_function_privilege('anon','public.read_academic_question(uuid,boolean,bigint,integer,uuid)','EXECUTE');

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',unconfirmed::text,true);
  BEGIN PERFORM public.list_academic_questions(); RAISE EXCEPTION 'Unconfirmed access'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',guest::text,true);
  BEGIN PERFORM public.list_academic_modules(); RAISE EXCEPTION 'Incomplete access'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.write_academic_forum('create',q,p_title=>'Test',p_module=>'T1',p_course=>'Course',p_body=>'Body');
    RAISE EXCEPTION 'Incomplete write'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub',a::text,true);
  ASSERT public.write_academic_forum('create',q,p_title=>' Workshop ',p_module=>' cs101 ',p_course=>' Computing ',p_body=>'Original question')=q;
  ASSERT public.write_academic_forum('create',q,p_title=>' Workshop ',p_module=>' cs101 ',p_course=>' Computing ',p_body=>'Original question')=q;
  PERFORM public.write_academic_forum('create',other_question,p_title=>'Second question',p_module=>'CS101',p_course=>'computing',p_body=>'Another fixture');
  ASSERT (SELECT count(*)=1 FROM public.list_academic_modules());
  ASSERT (SELECT count(*)=1 FROM public.list_academic_questions(p_search=>'workshop',p_module=>'cs101',p_course=>'COMPUTING'));
  result:=public.read_academic_question(q);
  ASSERT result->'question'->>'author'='Fixture A' AND result->'question'->>'canEdit'='true';
  ASSERT NOT (result->'question' ? 'author_id');

  PERFORM set_config('request.jwt.claim.sub',b::text,true);
  ASSERT (public.read_academic_question(q)->'question'->>'canEdit')='false';
  BEGIN PERFORM public.write_academic_forum('edit',q,p_expected_version=>1,p_title=>'Unauthorized',p_module=>'CS101',p_course=>'Computing',p_body=>'Cannot edit');
    RAISE EXCEPTION 'Foreign question edit'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  ASSERT public.write_academic_forum('reply',q,p_reply=>r,p_body=>'Student B response')=r;
  ASSERT public.write_academic_forum('reply',q,p_reply=>r,p_body=>'Student B response')=r;
  ASSERT public.write_academic_forum('reply',q,p_reply=>nested,p_parent=>r,p_body=>'Nested response')=nested;
  BEGIN PERFORM public.write_academic_forum('reply',other_question,p_reply=>gen_random_uuid(),p_parent=>r,p_body=>'Foreign parent');
    RAISE EXCEPTION 'Cross-question parent'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  ASSERT (SELECT count(*)=2 FROM public.list_academic_questions(p_tab=>'replies'));
  ASSERT (SELECT count(*)=1 FROM public.list_academic_questions(p_tab=>'replies',p_limit=>1,p_offset=>1));
  ASSERT public.read_academic_question(q,p_limit=>1,p_focus=>nested)->'focused'->>'id'=nested::text;
  ASSERT public.read_academic_question(other_question,p_focus=>nested)->'focused'='null'::jsonb;
  ASSERT public.write_academic_forum('edit_reply',q,p_reply=>r,p_expected_version=>1,p_body=>'Edited response')=r;
  BEGIN PERFORM public.write_academic_forum('archive',q,p_expected_version=>1,p_body=>'Student archive');
    RAISE EXCEPTION 'Student archive'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.list_academic_questions(p_admin=>true);
    RAISE EXCEPTION 'Student moderation read'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub',a::text,true);
  BEGIN PERFORM public.write_academic_forum('edit_reply',q,p_reply=>r,p_expected_version=>2,p_body=>'Cannot edit');
    RAISE EXCEPTION 'Foreign reply edit'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  ASSERT public.write_academic_forum('edit',q,p_expected_version=>1,p_title=>'Workshop revised',p_module=>'CS101',p_course=>'Computing',p_body=>'Edited question')=q;
  PERFORM set_config('request.jwt.claim.sub',moderator::text,true);
  ASSERT public.read_academic_question(q,p_admin=>true)->'question'->>'canEdit'='false';
  BEGIN PERFORM public.write_academic_forum('archive',q,p_expected_version=>1,p_body=>'Stale archive');
    RAISE EXCEPTION 'Stale archive'; EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN PERFORM public.write_academic_forum('archive',q,p_expected_version=>2,p_body=>chr(9)||' ');
    RAISE EXCEPTION 'Missing archive reason accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM public.write_academic_forum('archive',q,p_expected_version=>2,p_body=>'Moderation fixture');
  ASSERT public.read_academic_question(q,p_admin=>true)->'archive'->>'reason'='Moderation fixture';

  PERFORM set_config('request.jwt.claim.sub',a::text,true);
  ASSERT public.read_academic_question(q)->'archive'='null'::jsonb;
  ASSERT jsonb_array_length(public.read_academic_question(q)->'replies')=2;
  ASSERT (SELECT count(*)=1 FROM public.list_academic_questions(p_status=>'archived',p_search=>'workshop'));
  BEGIN PERFORM public.write_academic_forum('edit',q,p_expected_version=>3,p_title=>'Archived edit',p_module=>'CS101',p_course=>'Computing',p_body=>'Denied');
    RAISE EXCEPTION 'Archived edit'; EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',b::text,true);
  BEGIN PERFORM public.write_academic_forum('reply',q,p_reply=>gen_random_uuid(),p_parent=>r,p_body=>'Denied reply');
    RAISE EXCEPTION 'Archived reply'; EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  BEGIN PERFORM public.write_academic_forum('edit_reply',q,p_reply=>r,p_expected_version=>2,p_body=>'Denied reply edit');
    RAISE EXCEPTION 'Archived reply edit'; EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
  RESET ROLE;
  ASSERT (SELECT count(*)=1 FROM campuslink_private.academic_archives WHERE question_id=q AND moderator_id=moderator);
END $$;
ROLLBACK;
