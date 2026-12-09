BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.clubs ALTER COLUMN leader_id DROP NOT NULL;
COMMIT;
