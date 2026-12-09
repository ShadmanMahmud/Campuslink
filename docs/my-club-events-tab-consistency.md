# My Club Events — overlapping Published and Needs Attention views

Local change prepared 2026-12-03. No SQL executed, database changed, deployment or commit.

## Root cause and required installation boundary

The deployed-source dashboard function first assigns one internal category per plan, prioritizing unresolved cancellation/revision matters over Published. Its final `WHERE x.category=p_tab` excludes those Events from Published **before pagination**. The frontend cannot recover omitted rows safely by merging partial pages or querying private tables.

The local UI improvement alone cannot fix the live omission. An unapplied read-function correction is prepared for independent review:

`supabase/migrations/20261203000100_club_leader_event_dashboard_published_view.sql`

It changes only the existing read function's final selection and returned category label. No table/column/schema structures, privileges, owner, RPC signature, lifecycle values, cancellation validity, audit history or mutation logic are changed. A precondition requires the existing function to exist, avoiding accidental creation with default EXECUTE grants. CREATE OR REPLACE retains its existing owner/ACL and safe fixed search path. No GRANT/REVOKE statements are introduced.

## Query behavior

- Published selects source Events whose effective state is active, started or frozen, regardless of their attention classification.
- Other tabs retain the existing internal category predicate. History and Needs Attention classification logic is unchanged.
- Results still come from one source row per plan; no UNION, cross-tab result merge, client sorting or fabricated history.
- Club/verified-Leader authorization, title search, updated_at DESC / plan_id DESC ordering, limit/offset and pagination validation remain unchanged. Filtering happens before pagination.
- Returned `category` describes the requested view. Published returns `published` even where the same Event independently qualifies for Needs Attention. Existing cancellation/revision attention flags preserve the reason. The frontend's exact-tab response validator remains intact.

| Event state | Published | Needs Attention | History |
| --- | --- | --- | --- |
| Active/ongoing, no unresolved issue | Yes | No | No |
| Active/ongoing with outstanding cancellation request | Yes | Yes | No |
| Frozen with outstanding cancellation request | Yes | Yes | No |
| Frozen without unresolved issue | Yes | No | No |
| Published with current actionable rejected revision | Yes | Yes | No |
| Published with pending university changes only | Yes, effective details and existing pending-change notice | Existing rules unchanged | No |
| Completed or effectively cancelled | No | No | Existing History rules |

Unpublished proposals/drafts never enter Published. No request is dismissed because an Event appears there.

## Frontend

Published rows use the existing current-status display and a subtle Needs Attention link based only on returned cancellation/revision flags. Full cancellation reasons and approved-revision context remain in Needs Attention. Existing authorized management actions remain. No browser-supplied role/identity grants access and no private-profile query was added.

## Verification and rollout

Build/lint/frontend and source-contract results are in the progress ledger. Source tests verify only the two intended function changes, original authorization/fields, terminal exclusion, before-pagination filtering and stable ordering. UI fixtures cover overlapping cancellation visibility, frozen/clean published Events, completed/cancelled history, role denial, search and page offsets.

**No PostgreSQL or hosted SQL was executed**, as instructed. These checks do not prove installed database behavior. The migration must be independently reviewed and explicitly authorized/manual-installed before the missing live rows can appear. Existing historical SQL suites target the pre-correction exclusive contract; a controlled post-correction database test must verify the overlap, terminal cases and stable full-dataset pagination after installation. Do not claim live success before that verification.

Manual review/rollout sequence: inspect the full proposed SQL; compare the current function definition/owner/ACL; approve and manually install the read correction in the approved environment; verify Published + Needs Attention for one consented test Event, no duplicates within either page, unchanged History/search/sorting, and denial to non-Leaders; then browser-test the UI. This task installed nothing.
