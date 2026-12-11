BEGIN;

CREATE INDEX club_event_confirmed_roster_page
  ON public.club_event_registrations(event_id,id) WHERE status='confirmed';
CREATE INDEX club_event_cancelled_roster_page
  ON public.club_event_cancellation_cohort(event_id,registration_id) WHERE category='confirmed_participant';
CREATE INDEX event_execution_walk_in_registration
  ON campuslink_private.event_execution_audit(event_id,registration_id) WHERE action='walk_in';

CREATE FUNCTION public.get_club_event_attendance_roster(
  p_event_id uuid, p_search text DEFAULT '', p_exact boolean DEFAULT false,
  p_filter text DEFAULT 'all', p_after uuid DEFAULT NULL, p_limit integer DEFAULT 20
)
RETURNS TABLE(registration_id uuid, display_name text, checked_in boolean, checked_in_at timestamptz, walk_in boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  e public.club_events;
  q text := lower(btrim(p_search));
BEGIN
  SELECT * INTO e FROM public.club_events WHERE id=p_event_id;
  IF NOT FOUND OR campuslink_private.event_execution_permission(e,'attendance',statement_timestamp()) IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING errcode='42501',message='Attendance authorization required.';
  END IF;
  IF q IS NULL OR char_length(q)>120 OR p_exact IS NULL
     OR (q<>'' AND NOT p_exact AND char_length(q)<3)
     OR p_filter IS NULL OR p_filter NOT IN ('all','checked_in','no_check_in')
     OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION USING errcode='22023',message='Invalid roster search or pagination.';
  END IF;

  RETURN QUERY
  WITH cohort AS (
    SELECT r.id,r.student_id,r.student_name_snapshot
    FROM public.club_event_registrations r
    WHERE e.status<>'cancelled' AND r.event_id=e.id AND r.status='confirmed'
      AND (p_after IS NULL OR r.id>p_after)
    UNION ALL
    SELECT r.id,r.student_id,r.student_name_snapshot
    FROM public.club_event_cancellation_cohort h
    JOIN public.club_event_registrations r
      ON (r.id,r.event_id,r.student_id)=(h.registration_id,h.event_id,h.student_id)
    WHERE e.status='cancelled' AND h.event_id=e.id AND h.category='confirmed_participant'
      AND (p_after IS NULL OR h.registration_id>p_after)
  ), exact_match AS (
    -- Preserve the existing attendance lookup rule for ambiguous IDs.
    SELECT p.id FROM public.profiles p
    WHERE p_exact AND q<>'' AND lower(btrim(p.student_id))=q
    LIMIT 2
  ), page AS (
    SELECT r.id,r.student_name_snapshot,coalesce(last_action.action='check_in',false) AS checked,
      CASE WHEN last_action.action='check_in' THEN last_action.recorded_at END AS checked_at
    FROM cohort r
    LEFT JOIN LATERAL (
      SELECT a.action,a.recorded_at
      FROM campuslink_private.event_execution_audit a
      WHERE a.event_id=e.id AND a.registration_id=r.id AND a.action IN ('check_in','check_in_corrected')
      ORDER BY a.id DESC LIMIT 1
    ) last_action ON true
    WHERE (q='' OR (p_exact AND (SELECT count(*) FROM exact_match)=1 AND r.student_id IN (SELECT id FROM exact_match))
      OR (NOT p_exact AND strpos(lower(coalesce(r.student_name_snapshot,'')),q)>0))
      AND (p_filter='all' OR coalesce(last_action.action='check_in',false)=(p_filter='checked_in'))
    ORDER BY r.id LIMIT p_limit
  )
  SELECT p.id,coalesce(nullif(btrim(p.student_name_snapshot),''),'Name unavailable'),p.checked,p.checked_at,
    EXISTS(SELECT FROM campuslink_private.event_execution_audit a
      WHERE a.event_id=e.id AND a.registration_id=p.id AND a.action='walk_in')
  FROM page p ORDER BY p.id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_club_event_attendance_roster(uuid,text,boolean,text,uuid,integer)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_club_event_attendance_roster(uuid,text,boolean,text,uuid,integer)
  TO authenticated;

COMMIT;
