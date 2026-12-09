-- PostgreSQL <=17 fires deferred invoker triggers using the firing role, which
-- may be authenticated after a SECURITY DEFINER publication RPC has returned.
-- These two internal validators require a complete view of Event integrity.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Keep existing owners and bodies. Refuse unexpected/untrusted ownership rather
-- than silently transferring functions or granting browser table privileges.
DO $$
DECLARE f record; t record;
BEGIN
  FOR f IN
    SELECT p.proowner, r.rolname, r.rolsuper, r.rolbypassrls
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
    WHERE p.oid IN (
      'campuslink_private.check_club_event_arrangements()'::regprocedure,
      'campuslink_private.check_club_event_cancellation_history()'::regprocedure)
  LOOP
    IF f.rolname IN ('anon', 'authenticated', 'service_role', 'authenticator') THEN
      RAISE EXCEPTION 'Event integrity functions require a trusted internal owner';
    END IF;
    FOR t IN
      SELECT c.oid, c.relowner, c.relforcerowsecurity
      FROM pg_catalog.pg_class c
      WHERE c.oid IN (
        'public.club_events'::regclass,
        'public.club_event_revisions'::regclass,
        'public.club_event_reviews'::regclass,
        'public.club_event_reservations'::regclass,
        'public.club_event_cancellation_cohort'::regclass)
    LOOP
      IF NOT pg_catalog.has_table_privilege(f.proowner, t.oid, 'SELECT')
        OR (NOT f.rolsuper AND NOT f.rolbypassrls
          AND (t.relowner <> f.proowner OR t.relforcerowsecurity)) THEN
        RAISE EXCEPTION 'Review Event integrity function ownership and internal read privileges before installation';
      END IF;
    END LOOP;
  END LOOP;
END;
$$;

ALTER FUNCTION campuslink_private.check_club_event_arrangements() SECURITY DEFINER;
ALTER FUNCTION campuslink_private.check_club_event_arrangements() SET search_path = '';
ALTER FUNCTION campuslink_private.check_club_event_cancellation_history() SECURITY DEFINER;
ALTER FUNCTION campuslink_private.check_club_event_cancellation_history() SET search_path = '';

REVOKE ALL ON FUNCTION campuslink_private.check_club_event_arrangements()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION campuslink_private.check_club_event_cancellation_history()
  FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
