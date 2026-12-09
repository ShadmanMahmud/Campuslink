# My Club Events: implementation and read dependency

Current status: the project owner confirmed the dashboard RPC is installed.
The frontend is now integrated at `/clubs/:clubId/my-events` with server-filtered
tabs, and the initial arrangements editor has Details / Photos / Review steps.
The investigation below records the earlier blocker; it is no longer a deployment
prerequisite. Supabase authorization and existing mutation RPCs remain unchanged.

The attached request explicitly requires stopping if reliable club-wide lifecycle
lists are unavailable. The UI has therefore not been changed. No hosted SQL was
executed. The new migration is a proposal for independent review, not an applied
dependency or a claim that the redesigned workflow is available.

## Source investigation

- `src/clubs/Clubs.tsx`: existing proposal, new plan, arrangement, discovery,
  Event management and lifecycle routes remain intact.
- `src/clubs/events/EventProposals.tsx` and `eventProposalsApi.ts`: the Leader
  currently reaches arrangements by filtering proposals to `arrangements`.
  `get_club_event_proposals()` can list Leader-created plans too: the private
  `read_event_proposals()` query does not restrict `origin`. This is not a
  missing-plan-identity problem.
- Phase 2's proposal result does not include drafts, submission pointers, review
  decisions, Event identity, effective lifecycle state or revision request state.
  It cannot independently classify the requested dashboard tabs.
- `eventArrangementsApi.ts`: `get_club_event_arrangements()` requires a known
  plan ID; `get_club_event_submissions()` requires a known plan ID and paginates
  immutable history. Neither is a club-wide current management list.
- Phase 3 and Migration 2 university reviews can return a non-null review UUID
  on rejection/change requests. A UUID is not proof of publication.
- `discover_club_events()` is a student discovery API. It deliberately omits
  unpublished, frozen, cancelled and inactive-club Events and cannot back the
  Leader's history/management views.
- `get_pending_club_event_revisions()` is administrator-only. Do not call it
  as a Leader or broaden its grants.
- `get_club_event_revision_requests()` is available to a Leader only for a
  specified Event; `p_event_id=NULL` does not grant a club-wide Leader queue.
- `get_admin_club_events()` must remain administrator-only; it is not a Leader
  dashboard substitute.
- `EventArrangements.tsx`, `ArrangementForm.tsx`, `EventPhotos.tsx` already
  contain the correct save/submission/publication and photo paths. Reuse these
  operations after the read dependency is reviewed. The current arrangement
  editor's retained photo state must survive step navigation and focus refresh.

Fetching every plan, every draft and every revision client-side, then filtering
each loaded page, would give misleading empty pages, incomplete counts and
inconsistent lifecycle snapshots. No such workaround has been introduced.

## Proposed additive migration

`supabase/migrations/20261128000100_club_leader_event_dashboard.sql`

Adds only:

```sql
public.get_club_leader_event_dashboard(
  p_club_id uuid, p_tab text default 'drafts', p_search text default '',
  p_limit integer default 20, p_offset integer default 0
) returns setof jsonb
```

Verified current Leader of an active club only; no Officer or administrator
bypass. Fixed empty search path, no client writes or new table grants, no profile
joins, no bodies or private student details. Existing mutations and capabilities
remain authoritative. Limits use the existing 1–50 / 0–1,000,000 pagination
validator. Literal case-insensitive title filtering and category filtering happen
before deterministic pagination. No total counts are invented.

## Exclusive dashboard categories

Precedence is deliberate; a plan appears in one category only:

1. **History:** effective Event state `cancelled`/`completed`, or an unpublished
   plan's actual `cancelled`/`rejected` state.
2. **Needs Attention (published):** the latest rejected/changes-requested revision
   still targets the effective revision and current leadership endorsement, and
   the Event version equals the request's expected version plus exactly one
   (the negative review's version increment). The Event must be effectively
   `active` or `frozen` and its effective start must remain in the future.
   Later versioned lifecycle operations make the rejection historical.
   The Event is still published;
   moving its card does not change backend status. Fetch existing capabilities
   before offering any edit/resubmission action.
3. **Published:** other Events, including started/frozen Events. Include the
   explicit `revision_pending` flag; a proposed revision never replaces the
   effective title/date/location. Stale requests are not called pending.
   A current pending request stays in Published with
   `revision_state='pending_approval'` (display "Changes Pending Approval").
   `pending_revision` separately supplies its identity, proposed title, schedule
   and location. It is never the effective arrangement. Pending requires exact
   Event version/base, plan/revision linkage, current leadership endorsement,
   administrator review requirement, no decision, nonterminal state and future
   effective/proposed starts. This is a snapshot, not guaranteed approval:
   capacity, venue conflicts and other mutation checks remain authoritative.
4. **Needs Attention (initial):** the current submitted draft has a negative
   review, or its submission pointer is stale (version, leadership or date).
   The original decision/reason is available separately. Saving a revised draft
   clears the submission pointer through existing RPCs and returns it to Drafts.
5. **Pending Approval:** unpublished `arrangements`, a matching current submission
   pointer/version/leadership, future start, and no review decision.
6. **Drafts:** remaining unpublished arrangements, including accepted Officer
   proposals and Leader-created plans with no saved schedule yet.

`pending_concept` plans remain in Event Proposals. There is no Event `archived`
status in the current schema; do not invent one. Superseded immutable submissions
are history entries, not separate active Event cards. Continue using the existing
per-plan submission history and per-Event revision history for those records.

The response distinguishes `plan_status`, `effective_status`, `initial_decision`,
`revision_decision`, current pointers and the exclusive display category. Internal
IDs are for links/actions only. The dashboard is a read snapshot, not authorization
to act; mutations must still check versions, leadership, dates and permissions.

`event_participation_state()` returns exactly `active`, `started`, `frozen`,
`cancelled` or `completed`; `published` is a persisted Event status, not a value
returned by that helper. All five effective states are covered by classification.
`revision_state` is a derived UI field (`none`, `pending_approval`, `rejected`,
`changes_requested`, `applied`, `historical`), not a database lifecycle change.
Raw review decisions/reasons remain historical when the presentation state is
`historical`; only `revision_attention_current=true` is an active warning.
The latest request is selected by monotonically increasing expected Event
version, then time/ID. This avoids timestamp ties selecting an older request.

Titles fall back to the non-null plan title; joins remain one row per plan via
existing unique keys and a single-row lateral request. The RPC uses a fixed
statement-time snapshot and orders by plan update time/ID. Category/search
filtering precedes LIMIT/OFFSET. Offset pagination is stable for unchanged data;
concurrent writes may move entries between pages, so refresh after mutations.

## Frontend work deferred until dependency approval

- Add a Leader-only My Club Events route and About & Management link.
- Use the five tabs without local full-dataset scans or fabricated counts.
- Link Drafts directly to the existing plan arrangement route.
- Keep one mounted editor state across Details / Photos / Review steps.
- Save through the existing atomic arrangements/media RPC. After submission or
  publication, refresh the dashboard from Supabase; never optimistically publish.
- Collapse Approval History and make venue lookup optional; preserve all
  operational warnings and Malaysia minute-precision inputs.
- Clear protected reads on account changes and confirmed access loss using the
  existing account-keyed read hooks.

## Local SQL validation

Opt-in regression: `supabase/tests/club_leader_event_dashboard.sql`.
It checks authenticated Leader reads, administrator/student denial, vacancy
revocation, draft discovery, initial pending/review outcomes, direct publication,
approval, pagination/search, pending versus effective revision data, rejected
revision attention state and cancellation history.

Final review expanded coverage to accepted Officer drafts, initial rejection and
resubmission, changes requested, version-bound rejection expiry on freeze/unfreeze,
superseding revisions and successful activation, naturally started/completed
historical fixtures, exclusive categories, title presence, deterministic pages,
invalid filters, inactive clubs and cross-club denial. Both extension configurations
passed locally. Build/lint passed; frontend tests: 23 passed, 0 failed. No frontend
files or applied migrations were changed in this review.

Run only against the disposable local harness:

```powershell
$env:CAMPUSLINK_TEST_EVENT_DASHBOARD='1'
node supabase/tests/run_club_home.cjs node_modules/.campuslink-sql-runtime/node_modules/@electric-sql/pglite/dist/index.cjs
node supabase/tests/run_club_home.cjs node_modules/.campuslink-sql-runtime/node_modules/@electric-sql/pglite/dist/index.cjs public
```

PGlite serializes work; these are not hosted PostgREST, native multi-session
concurrency, or browser UX tests. Hosted ownership, schema cache and execution
permissions require controlled verification after independent SQL review and
manual application. No frontend implementation or live success is claimed.
