# Authentication and mandatory onboarding requirements

Stage 12B provides a localhost-only design for these flows. Run `npm run dev:components` and open `http://localhost:5188/?view=onboarding`. Select registration, incorrect and expired codes, resend limit, delivery failure, the existing incomplete-profile account, profile save failure, password recovery, recovery expiry, or reset failure. The preview code is displayed on the code screen. All state is local to the preview and resets on reload.

The production app verifies the signed-in student, checks the current profile, and gates ordinary student routes until both profile fields are present. Administrator routes still use the existing administrator authorization. The new Forums RPCs also require a complete profile for student access. Existing module-specific Supabase permissions retain their current contracts.

## Complete a student profile before entry

Every verified student must supply a full name and course or programme to enter the main application. Existing accounts with incomplete profiles follow the same rule. Student ID, university email and university remain read-only. A profile photograph is optional. Stage 13 must enforce completion on protected direct routes and backend operations as well as normal navigation.

## Password recovery

Support Forgot Password, secure email-based recovery, code or token verification, new password entry and confirmation, invalid and expired recovery, resend with rate-limit feedback, and successful reset confirmation. Stage 13 must preserve normal session and verified-student checks.

## Investigate unexpected email verification

The project owner observed an account become email-verified without personally clicking a confirmation link. The cause remains unconfirmed. Review the Auth audit events for that time and check the email provider's confirmation setting, SMTP tracking and any link-prefetch behavior before drawing a conclusion. Keep account identifiers and token URLs out of the review record. Supabase documents that disabling confirmations automatically confirms new users and that mail security scanners can consume verification links. [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates)

## Hosted approval and setup

1. Keep **Authentication → Providers → Email → Confirm email** enabled. Record the existing Confirm sign up and Reset password templates and the current Site URL. Add the exact application `/login` and `/reset-password` URLs under **Authentication → URL Configuration → Redirect URLs**. The default app uses confirmation links and the Supabase recovery event.
2. After deployment approval, install [student entry requirements](../supabase/migrations/20261212000100_student_entry_requirements.sql). Verify that `public.require_campuslink_signup_domain(jsonb)` permits only the Auth service role to invoke it. Check existing signup provisioners and any installed Before User Created hook. Obtain owner approval before enabling or replacing a hook. In **Authentication → Hooks → Before User Created**, select the Postgres function `public.require_campuslink_signup_domain` to enforce the exact email domain at signup. [Supabase Auth hooks](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook)
3. For OTP rollout, set the project's email OTP length to six and confirm the expiry and resend frequency. Replace the Confirm sign up and Reset password message bodies with an instruction to enter the code in CampusLink and a code-only `{{ .Token }}` value. Remove clickable confirmation URLs from those emails. Then set `VITE_AUTH_EMAIL_CODES=true` and `VITE_AUTH_EMAIL_RESEND_SECONDS` to the hosted minimum before rebuilding the frontend. The default UI timer is 60 seconds. Supabase still enforces its other quotas and may reject sooner or for longer. Confirm SMTP can send to student accounts and accommodate the demonstration volume. The built-in provider has a project-wide email limit. [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates) · [Supabase Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits)
4. Test an unconfirmed disposable student, wrong and expired codes, resend, successful verification, recovery session expiry, password update, and incomplete profile entry. Use a separate authorized administrator account to verify direct administrator access. Validate on the target project before using the new flow for existing students.
5. To revert OTP UI, restore the two previous templates, turn off the frontend OTP flag and redeploy. To revert the hook, restore the prior hosted hook configuration before dropping its function. Keep `student_profile_complete(uuid)` installed while the Forums functions depend on it.
