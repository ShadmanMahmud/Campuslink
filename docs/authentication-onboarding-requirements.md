# Authentication and mandatory onboarding requirements

Stage 12B provides a localhost-only design for these flows. Run `npm run dev:components` and open `http://localhost:5188/?view=onboarding`. Select registration, incorrect and expired codes, resend limit, delivery failure, the existing incomplete-profile account, profile save failure, password recovery, recovery expiry, or reset failure. The preview code is displayed on the code screen. All state is local to the preview and resets on reload.

Stage 13 owns production enforcement, Auth configuration and any database changes. Current login, confirmation links, session handling and verified-student guards keep their existing behavior. The preview does not send email or store passwords. Its blocked Campus Home action demonstrates the UI consequence while Stage 13 must enforce direct-route and backend access.

## Complete a student profile before entry

Every verified student must supply a full name and course or programme to enter the main application. Existing accounts with incomplete profiles follow the same rule. Student ID, university email and university remain read-only. A profile photograph is optional. Stage 13 must enforce completion on protected direct routes and backend operations as well as normal navigation.

## Password recovery

Support Forgot Password, secure email-based recovery, code or token verification, new password entry and confirmation, invalid and expired recovery, resend with rate-limit feedback, and successful reset confirmation. Stage 13 must preserve normal session and verified-student checks.

## Investigate unexpected email verification

The project owner observed an account become email-verified without personally clicking a confirmation link. The cause remains unconfirmed. In Stage 13, inspect the Supabase authentication settings and verification logs, review affected confirmed accounts and email delivery configuration, and evaluate manually entered email verification OTPs in place of actionable confirmation links. Preserve the exact Taylor’s student email domain rules in both client and backend checks. Do not infer that a mail scanner, configuration issue or another actor caused the observed verification without evidence.
