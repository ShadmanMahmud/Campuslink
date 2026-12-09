# CampusLink development workflow

## Scope and compatibility

- Implement only approved tasks. Keep unrelated changes out of the diff.
- Preserve existing functionality, database contracts, authorization rules, and security policies. Obtain explicit approval for any intended change to those boundaries.
- Never expose credentials or commit private environment files. Keep sample configuration limited to placeholders.

## Validation and documentation

- After implementation, run the relevant build, lint, and automated tests. Review the Git diff and staged changes for scope, unintended edits, and sensitive information before committing.
- Report mocked API, local integration, and live verification results separately. Mocked API tests do not verify live Supabase functionality.
- Keep the relevant design and development progress documentation current. Record decisions, completed work, validation results, and unresolved issues where they apply.

## Git and delivery

- Use separate branches for major redesigns and risky changes. Preserve existing history and unrelated work. Never force-push or overwrite unrelated changes.
- Commit successfully validated changes with descriptive messages. Push approved changes to the designated GitHub branch using the required permissions. If permission is unavailable, report the blocker.
- Report the commit hash, changed files, validation results, and any unresolved issues at handoff.
