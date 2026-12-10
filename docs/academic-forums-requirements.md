# Academic Forums requirements

## Student workflow

Academic Forums is intended for verified Taylor’s University students. Students can ask a question and continue the conversation by replying to the question or to any reply. Every reply belongs to one question and optionally references a parent reply in that same question. Questions and replies use a common conversation model. No answer selection is required.

Each question requires a title, description, module code and course or module name. Students enter module details directly. Suggestions may come from previously used module values and may be ignored. Trim surrounding whitespace and uppercase module codes when saving. Treat course names case-insensitively for discovery. Search question titles, descriptions, module codes and course names case-insensitively. Students can filter by module, course and active or archived status. Selecting a module code applies that module filter. My Questions and My Replies list the student’s contributions and link directly to each reply.

Authors may edit their own active questions and replies. Editing preserves the author, original publication timestamp and reply relationships. Proposed archive behavior is to preserve the question and entire reply thread for searching and reading and to reject all question edits, reply edits and new replies, including replies to existing responses.

## Moderation

An authorized administrator can browse and search questions by title, module code or course name, filter by status, inspect threads and archive a question after confirmation. Store the reason, administrator identity and timestamp of the archive. The administrator cannot rewrite student contributions. Restoration, student reporting, and additional moderation actions are proposals for a future phase. Define their permissions and audit behavior before implementation.

## Implementation boundary

The localhost component preview uses fictional data and in-memory state. The preview mutation logic checks authorship, the parent reply’s question, administrator role and archived state before applying any change. In production these checks must run on the backend against the authenticated actor and current question state for each mutation. Confirm access control, concurrent edit and archive behavior, validation limits, module suggestions, search pagination and audit storage before implementing persistence. The verified-student production route currently renders Coming soon.

## Open a preview

Run npm run dev:components. Use the [student discovery route](http://localhost:5188/?view=forums) or the [administrator preview](http://localhost:5188/?view=forums&surface=admin). Use the surface query parameter with details, archived-feed, archived, new, edit, activity, replies, admin-detail or admin-archive to open a review state. The account workspace selector switches between synthetic student and administrator views during the same session. State resets on reload.

Use fixture=empty, fixture=loading or fixture=error on discovery. Use surface=new with fixture=submit-error to simulate a failed first valid submission and retry the retained draft. Run node --test tests/forum-preview.test.mjs to test the preview mutation rules directly.
