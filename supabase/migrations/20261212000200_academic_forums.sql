BEGIN;

CREATE TABLE campuslink_private.academic_questions (
  id uuid PRIMARY KEY,
  author_id uuid NOT NULL,
  author_name text NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 140),
  module_code text NOT NULL CHECK (char_length(module_code) BETWEEN 1 AND 32),
  module_name text NOT NULL CHECK (char_length(module_name) BETWEEN 1 AND 120),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  edited_at timestamptz,
  archived_at timestamptz
);
CREATE INDEX academic_questions_recent ON campuslink_private.academic_questions(created_at DESC,id DESC);
CREATE INDEX academic_questions_author ON campuslink_private.academic_questions(author_id,created_at DESC,id DESC);
CREATE INDEX academic_questions_module ON campuslink_private.academic_questions(module_code,lower(module_name));

CREATE TABLE campuslink_private.academic_replies (
  id uuid PRIMARY KEY,
  question_id uuid NOT NULL REFERENCES campuslink_private.academic_questions(id),
  parent_id uuid,
  ordinal bigint GENERATED ALWAYS AS IDENTITY,
  author_id uuid NOT NULL,
  author_name text NOT NULL,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  edited_at timestamptz,
  UNIQUE(question_id,id),
  FOREIGN KEY(question_id,parent_id) REFERENCES campuslink_private.academic_replies(question_id,id),
  CHECK(parent_id IS DISTINCT FROM id)
);
CREATE INDEX academic_replies_thread ON campuslink_private.academic_replies(question_id,ordinal);
CREATE INDEX academic_replies_author ON campuslink_private.academic_replies(author_id,question_id,ordinal);

CREATE TABLE campuslink_private.academic_archives (
  question_id uuid PRIMARY KEY REFERENCES campuslink_private.academic_questions(id),
  moderator_id uuid NOT NULL,
  moderator_name text NOT NULL,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 2000),
  archived_at timestamptz NOT NULL
);

ALTER TABLE campuslink_private.academic_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE campuslink_private.academic_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE campuslink_private.academic_archives ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON campuslink_private.academic_questions,campuslink_private.academic_replies,campuslink_private.academic_archives
  FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION campuslink_private.require_academic_forum_access(administrator boolean)
RETURNS void LANGUAGE plpgsql STABLE SET search_path='' AS $$
BEGIN
  IF (CASE WHEN administrator IS TRUE THEN campuslink_private.is_platform_administrator()
          WHEN administrator IS FALSE THEN campuslink_private.student_profile_complete(auth.uid())
          ELSE false END) IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING errcode='42501',message='Academic Forums access required.';
  END IF;
END;
$$;

CREATE FUNCTION campuslink_private.academic_question_record(
  q campuslink_private.academic_questions, admin boolean, reply_count bigint, include_body boolean
) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT jsonb_build_object(
    'id',q.id,'title',q.title,'moduleCode',q.module_code,'moduleName',q.module_name,
    'body',CASE WHEN include_body THEN q.body ELSE left(q.body,360) END,
    'author',q.author_name,'date',q.created_at,'editedAt',q.edited_at,'archivedAt',q.archived_at,
    'version',q.version,'replyCount',reply_count,
    'canEdit',NOT admin AND q.archived_at IS NULL AND q.author_id=auth.uid())
$$;

CREATE FUNCTION public.list_academic_questions(
  p_admin boolean DEFAULT false, p_tab text DEFAULT 'all', p_search text DEFAULT '',
  p_module text DEFAULT '', p_course text DEFAULT '', p_status text DEFAULT 'all',
  p_sort text DEFAULT 'recent', p_offset integer DEFAULT 0, p_limit integer DEFAULT 21
) RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE term text:=lower(btrim(p_search));
BEGIN
  PERFORM campuslink_private.require_academic_forum_access(p_admin);
  IF p_tab IS NULL OR p_tab NOT IN ('all','questions','replies')
    OR (p_admin AND p_tab<>'all') OR p_status IS NULL OR p_status NOT IN ('all','active','archived')
    OR p_sort IS NULL OR p_sort NOT IN ('recent','replies')
    OR term IS NULL OR char_length(term)>160 OR p_module IS NULL OR char_length(p_module)>32
    OR p_course IS NULL OR char_length(p_course)>120
    OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 1000000 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION USING errcode='22023',message='Invalid academic question filters.';
  END IF;

  RETURN QUERY
  SELECT campuslink_private.academic_question_record(q,p_admin,counts.total,false) ||
    CASE WHEN own.id IS NOT NULL THEN jsonb_build_object('ownReply',own.id,'ownReplyExcerpt',left(own.body,240),'ownReplyDate',own.created_at)
      ELSE '{}'::jsonb END
  FROM campuslink_private.academic_questions q
  LEFT JOIN campuslink_private.academic_replies own ON p_tab='replies' AND own.question_id=q.id AND own.author_id=auth.uid()
  CROSS JOIN LATERAL (SELECT count(*) AS total FROM campuslink_private.academic_replies r WHERE r.question_id=q.id) counts
  WHERE (p_tab='all' OR (p_tab='questions' AND q.author_id=auth.uid()) OR (p_tab='replies' AND own.id IS NOT NULL))
    AND (p_status='all' OR (q.archived_at IS NULL)=(p_status='active'))
    AND (p_module='' OR q.module_code=upper(btrim(p_module)))
    AND (p_course='' OR lower(q.module_name)=lower(btrim(p_course)))
    AND (term='' OR strpos(lower(q.title),term)>0 OR strpos(lower(q.body),term)>0
      OR strpos(lower(q.module_code),term)>0 OR strpos(lower(q.module_name),term)>0
      OR (p_admin AND strpos(lower(q.author_name),term)>0))
  ORDER BY CASE WHEN p_sort='replies' THEN counts.total END DESC,
    coalesce(own.created_at,q.created_at) DESC,coalesce(own.id,q.id) DESC LIMIT p_limit OFFSET p_offset;
END;
$$;

CREATE FUNCTION public.list_academic_modules(p_admin boolean DEFAULT false)
RETURNS TABLE("moduleCode" text,"moduleName" text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM campuslink_private.require_academic_forum_access(p_admin);
  RETURN QUERY SELECT q.module_code,min(q.module_name) FROM campuslink_private.academic_questions q
    GROUP BY q.module_code,lower(q.module_name) ORDER BY q.module_code,lower(q.module_name) LIMIT 50;
END;
$$;

CREATE FUNCTION campuslink_private.academic_reply_record(r campuslink_private.academic_replies, editable boolean)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT jsonb_build_object('id',r.id,'parentId',r.parent_id,'ordinal',r.ordinal,'author',r.author_name,
    'date',r.created_at,'editedAt',r.edited_at,'version',r.version,'body',r.body,'canEdit',editable AND r.author_id=auth.uid())
$$;

CREATE FUNCTION public.read_academic_question(
  p_id uuid,p_admin boolean DEFAULT false,p_after bigint DEFAULT 0,p_limit integer DEFAULT 41,p_focus uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE q campuslink_private.academic_questions; replies jsonb; total bigint; audit jsonb; focused jsonb; editable boolean;
BEGIN
  PERFORM campuslink_private.require_academic_forum_access(p_admin);
  IF p_id IS NULL OR p_after IS NULL OR p_after<0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION USING errcode='22023',message='Invalid reply pagination.';
  END IF;
  SELECT * INTO q FROM campuslink_private.academic_questions WHERE id=p_id;
  IF NOT FOUND THEN RETURN NULL; END IF;

  editable:=NOT p_admin AND q.archived_at IS NULL;
  SELECT count(*) INTO total FROM campuslink_private.academic_replies WHERE question_id=q.id;
  SELECT coalesce(jsonb_agg(campuslink_private.academic_reply_record(r,editable) ORDER BY r.ordinal),'[]'::jsonb) INTO replies
  FROM (SELECT * FROM campuslink_private.academic_replies
    WHERE question_id=q.id AND ordinal>p_after ORDER BY ordinal LIMIT p_limit) r;
  IF p_admin THEN
    SELECT jsonb_build_object('moderator',a.moderator_name,'reason',a.reason,'date',a.archived_at) INTO audit
    FROM campuslink_private.academic_archives a WHERE a.question_id=q.id;
  END IF;
  IF p_focus IS NOT NULL THEN
    SELECT campuslink_private.academic_reply_record(r,editable) INTO focused
    FROM campuslink_private.academic_replies r WHERE r.id=p_focus AND r.question_id=q.id;
  END IF;
  RETURN jsonb_build_object('question',campuslink_private.academic_question_record(q,p_admin,total,true),'replies',replies,'archive',audit,'focused',focused);
END;
$$;

CREATE FUNCTION public.write_academic_forum(
  p_action text,p_question uuid,p_reply uuid DEFAULT NULL,p_parent uuid DEFAULT NULL,
  p_expected_version integer DEFAULT NULL,p_title text DEFAULT NULL,p_module text DEFAULT NULL,
  p_course text DEFAULT NULL,p_body text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  actor uuid:=auth.uid(); name text;
  clean_title text:=regexp_replace(p_title,'^[[:space:]]+|[[:space:]]+$','','g');
  module text:=upper(regexp_replace(p_module,'^[[:space:]]+|[[:space:]]+$','','g'));
  course text:=regexp_replace(p_course,'^[[:space:]]+|[[:space:]]+$','','g');
  content text:=regexp_replace(p_body,'^[[:space:]]+|[[:space:]]+$','','g');
  q campuslink_private.academic_questions; r campuslink_private.academic_replies;
  archived timestamptz;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('create','edit','reply','edit_reply','archive') OR p_question IS NULL THEN
    RAISE EXCEPTION USING errcode='22023',message='Invalid Academic Forums action.';
  END IF;
  PERFORM campuslink_private.require_academic_forum_access(p_action='archive');
  IF content IS NULL OR char_length(content) NOT BETWEEN 1 AND (CASE WHEN p_action IN ('create','edit') THEN 4000 ELSE 2000 END)
    OR (p_action IN ('create','edit') AND (clean_title IS NULL OR char_length(clean_title) NOT BETWEEN 1 AND 140
      OR module IS NULL OR char_length(module) NOT BETWEEN 1 AND 32 OR course IS NULL OR char_length(course) NOT BETWEEN 1 AND 120)) THEN
    RAISE EXCEPTION USING errcode='22023',message='Check the supplied forum content.';
  END IF;
  SELECT nullif(btrim(p.full_name),'') INTO name FROM public.profiles p WHERE p.id=actor;
  IF p_action='create' THEN
    INSERT INTO campuslink_private.academic_questions(id,author_id,author_name,title,module_code,module_name,body)
      VALUES(p_question,actor,name,clean_title,module,course,content) ON CONFLICT(id) DO NOTHING;
    IF NOT FOUND AND NOT EXISTS(
      SELECT FROM campuslink_private.academic_questions old WHERE old.id=p_question AND old.author_id=actor
        AND (old.title,old.module_code,old.module_name,old.body)=(clean_title,module,course,content)) THEN
      RAISE EXCEPTION USING errcode='PT409',message='The question request has already been used.';
    END IF;
    RETURN p_question;
  END IF;

  -- Every modification and archive locks the same parent row first.
  SELECT * INTO q FROM campuslink_private.academic_questions WHERE id=p_question FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING errcode='42501',message='Question unavailable.'; END IF;
  PERFORM campuslink_private.require_academic_forum_access(p_action='archive');
  IF q.archived_at IS NOT NULL THEN RAISE EXCEPTION USING errcode='PT409',message='The question is archived.'; END IF;

  IF p_action='archive' THEN
    IF p_expected_version IS DISTINCT FROM q.version THEN RAISE EXCEPTION USING errcode='PT409',message='The question changed.'; END IF;
    archived:=clock_timestamp();
    UPDATE campuslink_private.academic_questions SET archived_at=archived,version=version+1 WHERE id=q.id;
    INSERT INTO campuslink_private.academic_archives VALUES(q.id,actor,coalesce(name,'University Administrator'),content,archived);
  ELSIF p_action='edit' THEN
    IF q.author_id<>actor THEN RAISE EXCEPTION USING errcode='42501',message='Author access required.'; END IF;
    IF p_expected_version IS DISTINCT FROM q.version THEN RAISE EXCEPTION USING errcode='PT409',message='The question changed.'; END IF;
    UPDATE campuslink_private.academic_questions SET title=clean_title,module_code=module,module_name=course,
      body=content,edited_at=clock_timestamp(),version=version+1 WHERE id=q.id;
  ELSIF p_action='reply' THEN
    IF p_reply IS NULL OR p_parent=p_reply OR (p_parent IS NOT NULL AND NOT EXISTS(
      SELECT FROM campuslink_private.academic_replies existing WHERE existing.question_id=q.id AND existing.id=p_parent)) THEN
      RAISE EXCEPTION USING errcode='22023',message='Parent reply unavailable.';
    END IF;
    INSERT INTO campuslink_private.academic_replies(id,question_id,parent_id,author_id,author_name,body)
      VALUES(p_reply,q.id,p_parent,actor,name,content) ON CONFLICT(id) DO NOTHING;
    IF NOT FOUND AND NOT EXISTS(
      SELECT FROM campuslink_private.academic_replies old WHERE old.id=p_reply AND old.question_id=q.id AND old.author_id=actor
        AND old.parent_id IS NOT DISTINCT FROM p_parent AND old.body=content) THEN
      RAISE EXCEPTION USING errcode='PT409',message='The reply request has already been used.';
    END IF;
    RETURN p_reply;
  ELSE
    SELECT * INTO r FROM campuslink_private.academic_replies WHERE question_id=q.id AND id=p_reply;
    IF NOT FOUND OR r.author_id<>actor THEN RAISE EXCEPTION USING errcode='42501',message='Author access required.'; END IF;
    IF p_expected_version IS DISTINCT FROM r.version THEN RAISE EXCEPTION USING errcode='PT409',message='The reply changed.'; END IF;
    UPDATE campuslink_private.academic_replies SET body=content,edited_at=clock_timestamp(),version=version+1 WHERE id=r.id;
    RETURN r.id;
  END IF;
  RETURN q.id;
END;
$$;

REVOKE ALL ON FUNCTION campuslink_private.require_academic_forum_access(boolean),
  campuslink_private.academic_question_record(campuslink_private.academic_questions,boolean,bigint,boolean),
  campuslink_private.academic_reply_record(campuslink_private.academic_replies,boolean)
  FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.list_academic_questions(boolean,text,text,text,text,text,text,integer,integer),
  public.list_academic_modules(boolean),public.read_academic_question(uuid,boolean,bigint,integer,uuid),
  public.write_academic_forum(text,uuid,uuid,uuid,integer,text,text,text,text)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.list_academic_questions(boolean,text,text,text,text,text,text,integer,integer),
  public.list_academic_modules(boolean),public.read_academic_question(uuid,boolean,bigint,integer,uuid),
  public.write_academic_forum(text,uuid,uuid,uuid,integer,text,text,text,text)
  TO authenticated;

COMMIT;
