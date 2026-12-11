# CampusLink development workflow

## Scope and compatibility

- Implement only approved tasks. Keep unrelated changes out of the diff.
- Preserve existing functionality, database contracts, authorization rules, and security policies. Obtain explicit approval for any intended change to those boundaries.
- Never expose credentials or commit private environment files. Keep sample configuration limited to placeholders.

## UI design

- Follow the mandatory [CampusLink UI Design Contract](docs/ui-design-contract.md) for all frontend work. Verify the rendered production interface before completion and obtain explicit approval for any deviation.

- Apply compact controls across student, Club Management, and University Administration pages. Replace oversized text buttons with shared Lucide icon buttons for recognizable actions such as search, refresh, filter, sort, history, edit, back, close, and secondary actions.
- Group multiple secondary record actions in a three-dot contextual menu. Keep concise visible text for important, ambiguous, and destructive actions.
- Give every icon-only control an accessible name, a tooltip, and visible keyboard focus. Keep mobile touch targets at least 44×44px while keeping the icon, padding, and visible button surface compact. Use borders only where they help identify the control.
- Prioritize integration and verification in the actual production components. Keep review evidence and handoffs concise.

## Validation and documentation

- After implementation, run the relevant build, lint, and automated tests. Review the Git diff and staged changes for scope, unintended edits, and sensitive information before committing.
- Report mocked API, local integration, and live verification results separately. Mocked API tests do not verify live Supabase functionality.
- Keep the relevant design and development progress documentation current. Record decisions, completed work, validation results, and unresolved issues where they apply.
- After every UI development stage, publish individual PNG screenshots to the separate private [CampusLink UI review repository](https://github.com/ShadmanMahmud/campuslink_ui_review). Use its independent checkout at `C:/CampusLink-UI-Review` on Windows.
- Publish one or two representative screenshots per affected page, covering desktop and mobile where relevant. Capture extra screenshots only for materially different functionality or permission states. Responsive and theme checks can be broader than the published set.
- Publish only screenshots verified to contain synthetic preview data. Exclude real student information, credentials, and other sensitive content. Organize PNGs by stage, interface, theme, and viewport dimensions. Record the exact CampusLink source commit, dimensions, and local preview instructions in the review README and include the screenshot paths in the stage handoff.

## Git and delivery

- Use separate branches for major redesigns and risky changes. Preserve existing history and unrelated work. Never force-push or overwrite unrelated changes.
- Commit successfully validated changes with descriptive messages. Push approved changes to the designated GitHub branch using the required permissions. If permission is unavailable, report the blocker.
- Report the commit hash, changed files, validation results, and any unresolved issues at handoff.
