-- READ ONLY. Project owner: use only an approved test Event and consenting recipient.
-- Replace the two NULL values with those UUIDs. Defaults return no Event records.
-- Does not impersonate a user, set JWT claims, log identifiers, or mutate data.
with chosen as (select null::uuid event_id, null::uuid recipient_id)
select h.status as recorded_change, h.effective_at,
  exists(select 1 from public.club_event_notification_outbox o
    where o.event_id=h.event_id and o.status_history_id=h.id and o.recipient_id=x.recipient_id) as recipient_update_exists,
  (select count(*) from public.club_event_notification_outbox o
    where o.event_id=h.event_id and o.status_history_id=h.id) as total_recipient_rows,
  exists(select 1 from public.club_event_registrations r
    where r.event_id=h.event_id and r.student_id=x.recipient_id and r.confirmed_at<=h.effective_at
      and (r.ended_at is null or r.ended_at>h.effective_at)) as registration_active_at_change,
  exists(select 1 from public.club_event_invitations i
    where i.event_id=h.event_id and i.recipient_id=x.recipient_id and i.issued_at<=h.effective_at
      and i.expires_at>h.effective_at and (i.decided_at is null or i.decided_at>h.effective_at)) as invitation_unexpired_at_change,
  exists(select 1 from public.club_event_cancellation_cohort c
    where c.event_id=h.event_id and c.student_id=x.recipient_id) as in_cancellation_cohort
from chosen x join public.club_event_status_history h on h.event_id=x.event_id
where x.recipient_id is not null
order by h.effective_at desc,h.id desc;

-- Read-only deployed function metadata; no function bodies, student records or secrets.
select n.nspname as function_schema,p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as arguments,
  pg_get_userbyid(p.proowner) as owner,p.prosecdef as security_definer,p.proconfig as settings,
  md5(pg_get_functiondef(p.oid)) as definition_fingerprint
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where (n.nspname='campuslink_private' and p.proname='lifecycle_notice')
 or (n.nspname='public' and p.proname in ('freeze_club_event','unfreeze_club_event',
 'cancel_published_club_event','revise_published_club_event','revise_published_club_event_media',
 'review_club_event_revision','get_my_club_event_notifications'))
order by n.nspname,p.proname,arguments;

-- Personal RPC verification must use the recipient's existing application session,
-- via Event Updates -> Reload current state -> Network. Do not use SQL Editor to
-- fabricate JWT claims. Record only RPC name, limit/offset, safe error code and
-- returned notice types/count. Omit tokens, reasons, names, account IDs and paths.
-- An empty lifecycle query is not proof the proposed arrangements became effective:
-- inspect the approved Event/effective revision in its authorized UI first.
