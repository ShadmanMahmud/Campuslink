# Academic Forums requirements

## Student workflow

Academic Forums is intended for verified Taylor’s University students. Students can ask a question and continue the conversation by replying to the question or to any reply. Every reply belongs to one question and optionally references a parent reply in that same question. Questions and replies use a common conversation model. No answer selection is required.

Each question requires a title, description, module code and course or module name. Students enter module details directly. Suggestions may come from previously used module values and may be ignored. Trim surrounding whitespace and uppercase module codes when saving. Treat course names case-insensitively for discovery. Search question titles, descriptions, module codes and course names case-insensitively. Students can filter by module, course and active or archived status. Selecting a module code applies that module filter. My Questions and My Replies list the student’s contributions and link directly to each reply.

Authors may edit their own active questions and replies. Editing preserves the author, original publication timestamp and reply relationships. Proposed archive behavior is to preserve the question and entire reply thread for searching and reading and to reject all question edits, reply edits and new replies, including replies to existing responses.

## Moderation

An authorized administrator can browse and search questions by title, module code or course name, filter by status, inspect threads and archive a question after confirmation. Store the reason, administrator identity and timestamp of the archive. The administrator cannot rewrite student contributions. Restoration, student reporting, and additional moderation actions are proposals for a future phase. Define their permissions and audit behavior before implementation.

## Production implementation and deployment

The student destination is `/academic-forums`. University Administration uses `/clubs/admin/academic-forums`. Students search titles, descriptions and module values, filter by module, course and status, and browse their own questions or individual replies. Both workspaces read archived discussions. The moderator can see the archive decision, actor and reason. The student read excludes the moderation audit and exposes display names without account identifiers.

1. Check the target has `public.profiles`, the existing verified-student authorization helpers, and administrator authorization. Apply [student entry requirements](../supabase/migrations/20261212000100_student_entry_requirements.sql) first, then [Academic Forums](../supabase/migrations/20261212000200_academic_forums.sql). The Attendance migration and activation of the signup Auth hook are independent. Keep `campuslink_private` outside Data API exposed schemas and record both versions using the project’s migration tracking.
2. Run [the read-only catalog verification](../supabase/diagnostics/verify_academic_forums.sql). Require every result to be true. After the API cache reloads, confirm the student and moderator routes against a disposable environment. Test creation, reload, replies by another verified student, author-only editing, mandatory profile checks, archival and post-archive denial. Include one simultaneous edit/archive run on native PostgreSQL. The mutation acquires a lock on the question before checking its current archive state or modifying any contribution. The local PGlite test checks the transitions in sequence.
3. For rollback, first remove access to the new frontend routes if required. Revoke authenticated EXECUTE from the four Forum RPCs named in the verification script in a reviewed rollback migration. Keep the private questions, replies and audit tables for recovery. Restore the grants after a reviewed fix. Removing the data or dropping the profile-completion dependency requires a separate decision.

The module uses its existing authorization helpers and four narrow RPCs. Personal reply links request only a reply belonging to the open question. Contributor writes reject stale versions or archived questions. New question and reply requests carry a stable identifier for safe retries. Edit and moderation writes lock the same parent question row. Discussion text is plain text, and the preview fixture never seeds production.

## Open a preview

Run npm run dev:components. Use the [student discovery route](http://localhost:5188/?view=forums) or the [administrator preview](http://localhost:5188/?view=forums&surface=admin). Use the surface query parameter with details, archived-feed, archived, new, edit, activity, replies, admin-detail or admin-archive to open a review state. The account workspace selector switches between synthetic student and administrator views during the same session. State resets on reload.

Use fixture=empty, fixture=loading or fixture=error on discovery. Use surface=new with fixture=submit-error to simulate a failed first valid submission and retry the retained draft. Run node --test tests/forum-preview.test.mjs to test the preview mutation rules directly.

For evidence that renders the production routes, run `npm run dev:components` and open `http://localhost:5188/?view=prototype-completion&surface=forum`. Surfaces include `login`, `onboarding`, `forum`, `thread`, `create`, and `moderation`. Use `student=b` for the second synthetic student. The fixture persists synthetic discussions for that browser tab so reload can be tested. The production build uses Supabase.
