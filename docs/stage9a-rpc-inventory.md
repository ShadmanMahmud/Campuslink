# CampusLink Stage 9A — local RPC inventory

Generated from frontend and migration source on 2026-11-27. No SQL was executed and no deployed schema was queried. Latest CREATE/CREATE OR REPLACE per function name is recorded; this is a source inventory, not proof that a migration is applied.

## Event API wrappers (54)

| Frontend wrapper / location | Public RPC and exact named parameters | Local SQL location | SQL return |
|---|---|---|---|
| getProposals — src/clubs/events/eventProposalsApi.ts:6 | get_club_event_proposals(p_club_id uuid, p_status text default 'pending_concept', p_limit integer default 20, p_offset integer default 0) | supabase/migrations/20261126000100_club_event_proposals.sql:228 | setof public.club_event_proposal_result |
| getProposal — src/clubs/events/eventProposalsApi.ts:8 | get_club_event_proposal(p_proposal_id uuid) | supabase/migrations/20261126000100_club_event_proposals.sql:236 | setof public.club_event_proposal_result |
| getProposalHistory — src/clubs/events/eventProposalsApi.ts:9 | get_club_event_proposal_history(p_proposal_id uuid, p_limit integer default 20, p_offset integer default 0) | supabase/migrations/20261126000100_club_event_proposals.sql:250 | table(action text, actor_name text, reason text, recorded_at timestamptz, previous_version bigint, resulting_version bigint) |
| submitProposal — src/clubs/events/eventProposalsApi.ts:10 | submit_club_event_proposal(p_club_id uuid, p_title text, p_description text, p_audience text, p_campus_kind text, p_registration_mode text, p_fee_myr numeric) | supabase/migrations/20261126000100_club_event_proposals.sql:74 | uuid |
| editProposal — src/clubs/events/eventProposalsApi.ts:11 | edit_club_event_proposal(p_proposal_id uuid, p_expected_version bigint, p_title text, p_description text, p_audience text, p_campus_kind text, p_registration_mode text, p_fee_myr numeric) | supabase/migrations/20261126000100_club_event_proposals.sql:103 | bigint |
| cancelProposal — src/clubs/events/eventProposalsApi.ts:12 | cancel_club_event_proposal(p_proposal_id uuid, p_expected_version bigint, p_reason text) | supabase/migrations/20261126000100_club_event_proposals.sql:169 | bigint |
| reviewProposal — src/clubs/events/eventProposalsApi.ts:13 | review_club_event_proposal(p_proposal_id uuid, p_expected_version bigint, p_decision text, p_reason text default null) | supabase/migrations/20261126000100_club_event_proposals.sql:129 | bigint |
| createLeaderPlan — src/clubs/events/eventArrangementsApi.ts:10 | create_leader_event_plan(p_club_id uuid,p_title text,p_description text,p_audience text, p_campus_kind text,p_registration_mode text,p_fee_myr numeric) | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:114 | uuid |
| getArrangements — src/clubs/events/eventArrangementsApi.ts:11 | get_club_event_arrangements(p_plan_id uuid) | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:410 | jsonb |
| saveArrangements — src/clubs/events/eventArrangementsApi.ts:12 | save_club_event_arrangements(p_plan_id uuid,p_expected_version bigint,p_title text,p_description text,p_audience text, p_campus_kind text,p_starts_at timestamptz,p_ends_at timestamptz,p_venue_id uuid, p_external_location text,p_expected_attendance integer,p_capacity integer, p_registration_mode text,p_fee_myr numeric) | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:141 | bigint |
| submitArrangements — src/clubs/events/eventArrangementsApi.ts:13 | submit_club_event_arrangements(p_plan_id uuid,p_expected_version bigint) | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:205 | uuid |
| publishOffCampus — src/clubs/events/eventArrangementsApi.ts:14 | publish_off_campus_club_event(p_plan_id uuid,p_expected_version bigint) | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:256 | uuid |
| getSubmission — src/clubs/events/eventArrangementsApi.ts:15 | get_club_event_submission(p_revision_id uuid) | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:426 | jsonb |
| getSubmissions — src/clubs/events/eventArrangementsApi.ts:16 | get_club_event_submissions(p_plan_id uuid,p_limit integer default 20,p_offset integer default 0) | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:506 | setof jsonb |
| getInitialReviewQueue — src/clubs/events/eventArrangementsApi.ts:17 | get_club_event_review_queue(p_limit integer default 20,p_offset integer default 0) | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:446 | setof jsonb |
| reviewArrangements — src/clubs/events/eventArrangementsApi.ts:19 | review_club_event_arrangements(p_revision_id uuid,p_expected_version bigint,p_decision text,p_reason text, p_availability_reference text default null,p_availability_confirmed boolean default false, p_alternative_venue_id uuid default null,p_alternative_starts_at timestamptz default null, p_alternative_ends_at timestamptz default null) | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:273 | uuid |
| getVenues — src/clubs/events/eventArrangementsApi.ts:24 | get_club_event_venues(p_include_disabled boolean default false,p_limit integer default 20,p_offset integer default 0) | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:390 | table(venue_id uuid,name text,capacity integer,enabled boolean,version bigint,availability_source text,availability_reference text) |
| saveVenue — src/clubs/events/eventArrangementsApi.ts:25 | save_club_event_venue(p_venue_id uuid,p_expected_version bigint,p_name text,p_capacity integer, p_enabled boolean,p_availability_reference text,p_reason text) | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:346 | uuid |
| getVenueBookings — src/clubs/events/eventArrangementsApi.ts:28 | get_club_event_venue_bookings(p_venue_id uuid,p_range_start timestamptz,p_range_end timestamptz, p_limit integer default 20,p_offset integer default 0,p_include_history boolean default false) | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:474 | table(reservation_id uuid,event_id uuid,event_title text,club_id uuid,club_name text, venue_id uuid,venue_name text,starts_at timestamptz,ends_at timestamptz, expected_attendance integer,participant_capacity integer,venue_capacity integer, reservation_state text,event_status text) |
| discoverEvents — src/clubs/events/eventParticipationApi.ts:6 | discover_club_events(p_club_id uuid default null,p_search text default '', p_period text default 'upcoming',p_sort text default 'soonest',p_limit integer default 20,p_offset integer default 0) | supabase/migrations/20261126000600_club_event_frontend_reads.sql:8 | table(event_id uuid,club_id uuid,club_name text,title text,starts_at timestamptz,ends_at timestamptz, campus_kind text,location text,audience text,registration_mode text,fee_myr numeric,capacity integer, occupied bigint,available_places bigint,effective_status text,server_now timestamptz) |
| getEventDetails — src/clubs/events/eventParticipationApi.ts:14 | get_club_event_participation_details(p_event_id uuid) | supabase/migrations/20261126000300_club_event_participation.sql:427 | jsonb |
| getEventCapabilities — src/clubs/events/eventParticipationApi.ts:18 | get_club_event_capabilities(p_event_id uuid) | supabase/migrations/20261126000600_club_event_frontend_reads.sql:90 | jsonb |
| searchEventCandidates — src/clubs/events/eventParticipationApi.ts:22 | search_club_event_invite_candidates(p_event_id uuid,p_search text,p_mode text default 'name',p_limit integer default 10) | supabase/migrations/20261126000600_club_event_frontend_reads.sql:47 | table(student_uuid uuid,display_name text,ambiguous_name boolean,has_confirmed_registration boolean, has_pending_invitation boolean,can_invite boolean) |
| getMyEventInvitations — src/clubs/events/eventParticipationApi.ts:26 | get_my_club_event_invitations(p_limit integer default 20,p_offset integer default 0) | supabase/migrations/20261126000300_club_event_participation.sql:432 | setof jsonb |
| getMyEvents — src/clubs/events/eventParticipationApi.ts:27 | get_my_club_events(p_limit integer default 20,p_offset integer default 0) | supabase/migrations/20261126000300_club_event_participation.sql:449 | setof jsonb |
| getEventInvitations — src/clubs/events/eventParticipationApi.ts:28 | get_club_event_invitations(p_event_id uuid,p_limit integer default 20,p_offset integer default 0) | supabase/migrations/20261126000300_club_event_participation.sql:482 | setof jsonb |
| getEventParticipants — src/clubs/events/eventParticipationApi.ts:29 | get_club_event_participants(p_event_id uuid,p_limit integer default 20,p_offset integer default 0) | supabase/migrations/20261126000300_club_event_participation.sql:465 | setof jsonb |
| issueEventInvitation — src/clubs/events/eventParticipationApi.ts:30 | issue_club_event_invitation(p_event_id uuid,p_recipient_id uuid) | supabase/migrations/20261126000300_club_event_participation.sql:184 | uuid |
| respondToEventInvitation — src/clubs/events/eventParticipationApi.ts:31 | respond_to_club_event_invitation(p_invitation_id uuid,p_response text) | supabase/migrations/20261126000300_club_event_participation.sql:218 | jsonb |
| cancelEventInvitation — src/clubs/events/eventParticipationApi.ts:32 | cancel_club_event_invitation(p_invitation_id uuid,p_reason text) | supabase/migrations/20261126000300_club_event_participation.sql:251 | jsonb |
| registerForEvent — src/clubs/events/eventParticipationApi.ts:33 | register_for_club_event(p_event_id uuid) | supabase/migrations/20261126000300_club_event_participation.sql:273 | jsonb |
| withdrawFromEvent — src/clubs/events/eventParticipationApi.ts:34 | cancel_club_event_registration(p_registration_id uuid) | supabase/migrations/20261126000300_club_event_participation.sql:303 | jsonb |
| removeEventParticipant — src/clubs/events/eventParticipationApi.ts:35 | remove_club_event_participant(p_registration_id uuid,p_reason text) | supabase/migrations/20261126000300_club_event_participation.sql:321 | jsonb |
| getEventLifecycle — src/clubs/events/eventLifecycleApi.ts:6 | get_club_event_lifecycle(p_event_id uuid) | supabase/migrations/20261126000400_club_event_lifecycle.sql:550 | jsonb |
| getRevisionHistory — src/clubs/events/eventLifecycleApi.ts:7 | get_club_event_revision_requests(p_event_id uuid default null,p_limit integer default 20,p_offset integer default 0) | supabase/migrations/20261126000400_club_event_lifecycle.sql:567 | setof jsonb |
| getPendingRevisions — src/clubs/events/eventLifecycleApi.ts:8 | get_pending_club_event_revisions(p_club_id uuid default null,p_limit integer default 20,p_offset integer default 0) | supabase/migrations/20261126000600_club_event_frontend_reads.sql:144 | setof jsonb |
| getEventStatusHistory — src/clubs/events/eventLifecycleApi.ts:9 | get_club_event_status_history(p_event_id uuid,p_limit integer default 20,p_offset integer default 0) | supabase/migrations/20261126000400_club_event_lifecycle.sql:604 | setof jsonb |
| getEventNotifications — src/clubs/events/eventLifecycleApi.ts:10 | get_my_club_event_notifications(p_limit integer default 20,p_offset integer default 0) | supabase/migrations/20261126000400_club_event_lifecycle.sql:613 | setof jsonb |
| getCancellationSnapshot — src/clubs/events/eventLifecycleApi.ts:11 | get_club_event_cancellation_snapshot(p_event_id uuid,p_limit integer default 20,p_offset integer default 0) | supabase/migrations/20261126000400_club_event_lifecycle.sql:588 | setof jsonb |
| reviseEvent — src/clubs/events/eventLifecycleApi.ts:12 | revise_published_club_event(p_event_id uuid,p_expected_version bigint,p_title text,p_description text, p_audience text,p_campus_kind text,p_starts_at timestamptz,p_ends_at timestamptz,p_venue_id uuid,p_external_location text, p_expected_attendance integer,p_capacity integer,p_registration_mode text,p_fee_myr numeric,p_reason text) | supabase/migrations/20261126000400_club_event_lifecycle.sql:341 | jsonb |
| reviewEventRevision — src/clubs/events/eventLifecycleApi.ts:13 | review_club_event_revision(p_request_id uuid,p_expected_version bigint,p_decision text,p_reason text, p_availability_reference text default null,p_availability_confirmed boolean default false,p_authorize_frozen_reschedule boolean default false) | supabase/migrations/20261126000400_club_event_lifecycle.sql:389 | jsonb |
| freezeEvent — src/clubs/events/eventLifecycleApi.ts:16 | freeze_club_event(p_event_id uuid,p_expected_version bigint,p_reason text, p_student_notice text default 'Event temporarily frozen by CampusLink.') | supabase/migrations/20261126000400_club_event_lifecycle.sql:289 | jsonb |
| unfreezeEvent — src/clubs/events/eventLifecycleApi.ts:17 | unfreeze_club_event(p_event_id uuid,p_expected_version bigint,p_reason text, p_student_notice text default 'Event resumed.') | supabase/migrations/20261126000400_club_event_lifecycle.sql:308 | jsonb |
| cancelPublishedEvent — src/clubs/events/eventLifecycleApi.ts:18 | cancel_published_club_event(p_event_id uuid,p_expected_version bigint,p_reason text, p_student_notice text default 'Event cancelled. Discuss external refunds with the organizers.') | supabase/migrations/20261126000400_club_event_lifecycle.sql:324 | jsonb |
| reconcileEventLifecycles — src/clubs/events/eventLifecycleApi.ts:20 | reconcile_club_event_lifecycles(p_limit integer default 20) | supabase/migrations/20261126000400_club_event_lifecycle.sql:519 | jsonb |
| getModerationPosts — src/clubs/events/moderationApi.ts:15 | get_admin_club_posts(p_club_id uuid default null,p_state text default 'all',p_search text default '',p_limit integer default 20,p_offset integer default 0) | supabase/migrations/20261126000500_university_administrator_moderation.sql:311 | setof jsonb |
| getModerationPost — src/clubs/events/moderationApi.ts:16 | get_admin_club_post(p_post_id uuid) | supabase/migrations/20261126000500_university_administrator_moderation.sql:329 | jsonb |
| getModerationComments — src/clubs/events/moderationApi.ts:17 | get_admin_club_post_comments(p_post_id uuid,p_limit integer default 20,p_offset integer default 0) | supabase/migrations/20261126000500_university_administrator_moderation.sql:346 | setof jsonb |
| getPostModerationHistory — src/clubs/events/moderationApi.ts:18 | get_club_post_moderation_history(p_post_id uuid,p_limit integer default 20,p_offset integer default 0) | supabase/migrations/20261126000500_university_administrator_moderation.sql:355 | setof jsonb |
| moderatePost — src/clubs/events/moderationApi.ts:19 | moderate_club_post(p_post_id uuid,p_expected_version bigint,p_archive boolean,p_reason text) | supabase/migrations/20261126000500_university_administrator_moderation.sql:286 | jsonb |
| getModerationEvents — src/clubs/events/moderationApi.ts:20 | get_admin_club_events(p_club_id uuid default null,p_status text default null,p_search text default '',p_limit integer default 20,p_offset integer default 0) | supabase/migrations/20261126000500_university_administrator_moderation.sql:368 | setof jsonb |
| getModerationPlan — src/clubs/events/moderationApi.ts:21 | get_admin_club_event_plan(p_plan_id uuid) | supabase/migrations/20261126000500_university_administrator_moderation.sql:389 | jsonb |
| getModerationRevisions — src/clubs/events/moderationApi.ts:22 | get_admin_club_event_revisions(p_plan_id uuid,p_limit integer default 20,p_offset integer default 0) | supabase/migrations/20261126000500_university_administrator_moderation.sql:403 | setof jsonb |
| getModerationEventAudit — src/clubs/events/moderationApi.ts:23 | get_admin_club_event_audit(p_plan_id uuid,p_limit integer default 20,p_offset integer default 0) | supabase/migrations/20261126000500_university_administrator_moderation.sql:415 | setof jsonb |

## Other literal RPC references across the application

The scanner detects 107 literal RPC names. Dynamic dispatch is listed separately below; it is not silently treated as fully covered by a literal-name scan.

| RPC | Frontend locations | Latest local SQL definition |
|---|---|---|
| abandon_club_post_images | src/clubs/postImagesApi.ts:52 | supabase/migrations/20261122000200_club_post_images.sql:172 |
| appoint_club_officer | src/clubs/officersApi.ts:75 | supabase/migrations/20261116000100_club_officer_foundation.sql:196 |
| cancel_club_event_invitation | src/clubs/events/eventParticipationApi.ts:32 | supabase/migrations/20261126000300_club_event_participation.sql:251 |
| cancel_club_event_proposal | src/clubs/events/eventProposalsApi.ts:12 | supabase/migrations/20261126000100_club_event_proposals.sql:169 |
| cancel_club_event_registration | src/clubs/events/eventParticipationApi.ts:34 | supabase/migrations/20261126000300_club_event_participation.sql:303 |
| cancel_club_leadership_nomination | src/clubs/leadershipInvitationsApi.ts:59 | supabase/migrations/20261115000300_club_leadership_invitation_workflow.sql:221 |
| cancel_club_membership_invitation | src/clubs/invitationsApi.ts:86 | supabase/migrations/20261116000200_club_officer_membership_permissions.sql:162 |
| cancel_published_club_event | src/clubs/events/eventLifecycleApi.ts:18 | supabase/migrations/20261126000400_club_event_lifecycle.sql:324 |
| change_club_status | src/clubs/clubsApi.ts:196 | supabase/migrations/20261112000600_club_leader_names_and_student_notices.sql:77 |
| club_post_image_access | src/clubs/postImagesApi.ts:70 | supabase/migrations/20261126000500_university_administrator_moderation.sql:247 |
| comment_on_club_post | src/clubs/ClubPosts.tsx:165 | supabase/migrations/20261120000200_club_posts_foundation.sql:335 |
| create_leader_event_plan | src/clubs/events/eventArrangementsApi.ts:10 | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:114 |
| delete_club_post | src/clubs/postImagesApi.ts:34 | supabase/migrations/20261120000200_club_posts_foundation.sql:268 |
| delete_club_post_comment | src/clubs/ClubPosts.tsx:170 | supabase/migrations/20261120000200_club_posts_foundation.sql:358 |
| discover_club_events | src/clubs/events/eventParticipationApi.ts:6 | supabase/migrations/20261126000600_club_event_frontend_reads.sql:8 |
| dismiss_club_application | src/clubs/clubsApi.ts:236 | supabase/migrations/20261112000400_club_application_withdrawal_and_dismissal.sql:55 |
| dismiss_club_officer | src/clubs/officersApi.ts:89 | supabase/migrations/20261116000100_club_officer_foundation.sql:317 |
| edit_club_event_proposal | src/clubs/events/eventProposalsApi.ts:11 | supabase/migrations/20261126000100_club_event_proposals.sql:103 |
| freeze_club_event | src/clubs/events/eventLifecycleApi.ts:16 | supabase/migrations/20261126000400_club_event_lifecycle.sql:289 |
| get_admin_club_event_audit | src/clubs/events/moderationApi.ts:23 | supabase/migrations/20261126000500_university_administrator_moderation.sql:415 |
| get_admin_club_event_plan | src/clubs/events/moderationApi.ts:21 | supabase/migrations/20261126000500_university_administrator_moderation.sql:389 |
| get_admin_club_event_revisions | src/clubs/events/moderationApi.ts:22 | supabase/migrations/20261126000500_university_administrator_moderation.sql:403 |
| get_admin_club_events | src/clubs/events/moderationApi.ts:20 | supabase/migrations/20261126000500_university_administrator_moderation.sql:368 |
| get_admin_club_post | src/clubs/events/moderationApi.ts:16 | supabase/migrations/20261126000500_university_administrator_moderation.sql:329 |
| get_admin_club_post_comments | src/clubs/events/moderationApi.ts:17 | supabase/migrations/20261126000500_university_administrator_moderation.sql:346 |
| get_admin_club_posts | src/clubs/events/moderationApi.ts:15 | supabase/migrations/20261126000500_university_administrator_moderation.sql:311 |
| get_club_comment_actions | src/clubs/ClubPosts.tsx:126 | supabase/migrations/20261120000300_club_post_action_reads.sql:15 |
| get_club_event_arrangements | src/clubs/events/eventArrangementsApi.ts:11 | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:410 |
| get_club_event_cancellation_snapshot | src/clubs/events/eventLifecycleApi.ts:11 | supabase/migrations/20261126000400_club_event_lifecycle.sql:588 |
| get_club_event_capabilities | src/clubs/events/eventParticipationApi.ts:18 | supabase/migrations/20261126000600_club_event_frontend_reads.sql:90 |
| get_club_event_invitations | src/clubs/events/eventParticipationApi.ts:28 | supabase/migrations/20261126000300_club_event_participation.sql:482 |
| get_club_event_lifecycle | src/clubs/events/eventLifecycleApi.ts:6 | supabase/migrations/20261126000400_club_event_lifecycle.sql:550 |
| get_club_event_participants | src/clubs/events/eventParticipationApi.ts:29 | supabase/migrations/20261126000300_club_event_participation.sql:465 |
| get_club_event_participation_details | src/clubs/events/eventParticipationApi.ts:14 | supabase/migrations/20261126000300_club_event_participation.sql:427 |
| get_club_event_proposal | src/clubs/events/eventProposalsApi.ts:8 | supabase/migrations/20261126000100_club_event_proposals.sql:236 |
| get_club_event_proposal_history | src/clubs/events/eventProposalsApi.ts:9 | supabase/migrations/20261126000100_club_event_proposals.sql:250 |
| get_club_event_proposals | src/clubs/events/eventProposalsApi.ts:7 | supabase/migrations/20261126000100_club_event_proposals.sql:228 |
| get_club_event_review_queue | src/clubs/events/eventArrangementsApi.ts:17 | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:446 |
| get_club_event_revision_requests | src/clubs/events/eventLifecycleApi.ts:7 | supabase/migrations/20261126000400_club_event_lifecycle.sql:567 |
| get_club_event_status_history | src/clubs/events/eventLifecycleApi.ts:9 | supabase/migrations/20261126000400_club_event_lifecycle.sql:604 |
| get_club_event_submission | src/clubs/events/eventArrangementsApi.ts:15 | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:426 |
| get_club_event_submissions | src/clubs/events/eventArrangementsApi.ts:16 | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:506 |
| get_club_event_venue_bookings | src/clubs/events/eventArrangementsApi.ts:28 | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:474 |
| get_club_event_venues | src/clubs/events/eventArrangementsApi.ts:24 | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:390 |
| get_club_inactive_notice | src/clubs/clubsApi.ts:83 | supabase/migrations/20261112000600_club_leader_names_and_student_notices.sql:48 |
| get_club_invitation_eligibility | src/clubs/invitationsApi.ts:70 | supabase/migrations/20261116000200_club_officer_membership_permissions.sql:447 |
| get_club_leader_names | src/clubs/clubsApi.ts:70 | supabase/migrations/20261112000600_club_leader_names_and_student_notices.sql:17 |
| get_club_leadership_history | src/clubs/clubsApi.ts:155 | supabase/migrations/20261114000200_club_leadership_history_names.sql:91 |
| get_club_leadership_nomination_audit | src/clubs/leadershipInvitationsApi.ts:51 | supabase/migrations/20261115000200_club_leadership_invitation_foundation.sql:126 |
| get_club_leadership_nominations | src/clubs/leadershipInvitationsApi.ts:43 | supabase/migrations/20261115000200_club_leadership_invitation_foundation.sql:94 |
| get_club_member_directory_by_join_date | src/clubs/membershipApi.ts:35 | supabase/migrations/20261114001100_club_membership_reads.sql:44 |
| get_club_member_role_directory | src/clubs/officersApi.ts:68 | supabase/migrations/20261118000100_club_officer_interface_reads.sql:36 |
| get_club_officer_management_by_status | src/clubs/officersApi.ts:44 | supabase/migrations/20261120000100_fix_officer_management_reads.sql:5 |
| get_club_pending_invitation_offers_with_issuer | src/clubs/invitationsApi.ts:78 | supabase/migrations/20261116000200_club_officer_membership_permissions.sql:324 |
| get_club_post | src/clubs/ClubPosts.tsx:115 | supabase/migrations/20261120000200_club_posts_foundation.sql:447 |
| get_club_post_actions | src/clubs/ClubPosts.tsx:87; src/clubs/ClubPosts.tsx:125 | supabase/migrations/20261120000300_club_post_action_reads.sql:3 |
| get_club_post_authors | src/clubs/ClubPosts.tsx:35 | supabase/migrations/20261122000100_club_discovery_and_post_filters.sql:6 |
| get_club_post_comments | src/clubs/ClubPosts.tsx:118 | supabase/migrations/20261120000200_club_posts_foundation.sql:466 |
| get_club_post_engagement | src/clubs/ClubPosts.tsx:157 | supabase/migrations/20261120000200_club_posts_foundation.sql:455 |
| get_club_post_images | src/clubs/postImagesApi.ts:18 | supabase/migrations/20261122000200_club_post_images.sql:99 |
| get_club_post_moderation_history | src/clubs/events/moderationApi.ts:18 | supabase/migrations/20261126000500_university_administrator_moderation.sql:355 |
| get_club_rejoin_restrictions_with_actor | src/clubs/membershipApi.ts:51 | supabase/migrations/20261116000200_club_officer_membership_permissions.sql:419 |
| get_marketplace_sellers | src/marketplace/marketplaceApi.ts:53 | NOT AVAILABLE — legacy manual RPC definition missing |
| get_my_club_authored_posts | src/clubs/ClubPosts.tsx:81 | supabase/migrations/20261126000500_university_administrator_moderation.sql:211 |
| get_my_club_event_invitations | src/clubs/events/eventParticipationApi.ts:26 | supabase/migrations/20261126000300_club_event_participation.sql:432 |
| get_my_club_event_notifications | src/clubs/events/eventLifecycleApi.ts:10 | supabase/migrations/20261126000400_club_event_lifecycle.sql:613 |
| get_my_club_events | src/clubs/events/eventParticipationApi.ts:27 | supabase/migrations/20261126000300_club_event_participation.sql:449 |
| get_my_club_image_cleanup | src/clubs/postImagesApi.ts:21; src/clubs/postImagesApi.ts:27 | supabase/migrations/20261122000200_club_post_images.sql:181 |
| get_my_club_leadership_invitations | src/clubs/leadershipInvitationsApi.ts:37 | supabase/migrations/20261115000200_club_leadership_invitation_foundation.sql:67 |
| get_my_club_membership_terms | src/clubs/membershipApi.ts:10 | supabase/migrations/20261114001100_club_membership_reads.sql:5 |
| get_my_club_officer_appointments | src/clubs/officersApi.ts:39 | supabase/migrations/20261116000100_club_officer_foundation.sql:405 |
| get_my_club_officer_permissions | src/clubs/officersApi.ts:23 | supabase/migrations/20261116000100_club_officer_foundation.sql:395 |
| get_my_club_post_tools | src/clubs/ClubPosts.tsx:34 | supabase/migrations/20261126000500_university_administrator_moderation.sql:231 |
| get_my_clubs_admin_status | src/clubs/clubsApi.ts:91 | supabase/migrations/20261112000200_get_my_clubs_admin_status.sql:6 |
| get_pending_club_event_revisions | src/clubs/events/eventLifecycleApi.ts:8 | supabase/migrations/20261126000600_club_event_frontend_reads.sql:144 |
| has_club_post_image_cleanup | src/clubs/postImagesApi.ts:19 | supabase/migrations/20261122000200_club_post_images.sql:160 |
| issue_club_event_invitation | src/clubs/events/eventParticipationApi.ts:30 | supabase/migrations/20261126000300_club_event_participation.sql:184 |
| issue_club_membership_invitation | src/clubs/invitationsApi.ts:63 | supabase/migrations/20261115000500_membership_invitation_improvements.sql:113 |
| moderate_club_post | src/clubs/events/moderationApi.ts:19 | supabase/migrations/20261126000500_university_administrator_moderation.sql:286 |
| nominate_club_leader | src/clubs/clubsApi.ts:180 | supabase/migrations/20261115000300_club_leadership_invitation_workflow.sql:43 |
| publish_off_campus_club_event | src/clubs/events/eventArrangementsApi.ts:14 | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:256 |
| reconcile_club_event_lifecycles | src/clubs/events/eventLifecycleApi.ts:20 | supabase/migrations/20261126000400_club_event_lifecycle.sql:519 |
| register_for_club_event | src/clubs/events/eventParticipationApi.ts:33 | supabase/migrations/20261126000300_club_event_participation.sql:273 |
| remove_club_event_participant | src/clubs/events/eventParticipationApi.ts:35 | supabase/migrations/20261126000300_club_event_participation.sql:321 |
| respond_to_club_event_invitation | src/clubs/events/eventParticipationApi.ts:31 | supabase/migrations/20261126000300_club_event_participation.sql:218 |
| respond_to_club_leadership_invitation | src/clubs/leadershipInvitationsApi.ts:67 | supabase/migrations/20261115000300_club_leadership_invitation_workflow.sql:141 |
| respond_to_club_membership_invitation | src/clubs/invitationsApi.ts:94 | supabase/migrations/20261116000200_club_officer_membership_permissions.sql:19 |
| respond_to_club_officer_appointment | src/clubs/officersApi.ts:93 | supabase/migrations/20261116000100_club_officer_foundation.sql:246 |
| review_club_application | src/clubs/clubsApi.ts:245 | supabase/migrations/20261112000100_club_directory_and_approval.sql:138 |
| review_club_event_arrangements | src/clubs/events/eventArrangementsApi.ts:19 | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:273 |
| review_club_event_proposal | src/clubs/events/eventProposalsApi.ts:13 | supabase/migrations/20261126000100_club_event_proposals.sql:129 |
| review_club_event_revision | src/clubs/events/eventLifecycleApi.ts:13 | supabase/migrations/20261126000400_club_event_lifecycle.sql:389 |
| revise_published_club_event | src/clubs/events/eventLifecycleApi.ts:12 | supabase/migrations/20261126000400_club_event_lifecycle.sql:341 |
| save_club_event_arrangements | src/clubs/events/eventArrangementsApi.ts:12 | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:141 |
| save_club_event_venue | src/clubs/events/eventArrangementsApi.ts:25 | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:346 |
| search_club_event_invite_candidates | src/clubs/events/eventParticipationApi.ts:24 | supabase/migrations/20261126000600_club_event_frontend_reads.sql:47 |
| search_club_invite_candidates_with_restrictions | src/clubs/invitationsApi.ts:55 | supabase/migrations/20261115000500_membership_invitation_improvements.sql:122 |
| search_club_leader_by_student_id | src/clubs/clubsApi.ts:172 | supabase/migrations/20261114000100_administrator_student_id_search.sql:4 |
| search_club_leader_candidates | src/clubs/clubsApi.ts:165 | supabase/migrations/20261112000700_administrator_club_leadership_replacement.sql:36 |
| search_club_members | src/clubs/membershipApi.ts:43 | supabase/migrations/20261116000200_club_officer_membership_permissions.sql:281 |
| search_club_officer_candidates | src/clubs/officersApi.ts:61 | supabase/migrations/20261118000100_club_officer_interface_reads.sql:119 |
| set_club_membership_settings | src/clubs/membershipApi.ts:61 | supabase/migrations/20261114000400_club_membership_foundation.sql:175 |
| set_club_officer_permissions | src/clubs/officersApi.ts:82 | supabase/migrations/20261116000100_club_officer_foundation.sql:288 |
| submit_club_event_arrangements | src/clubs/events/eventArrangementsApi.ts:13 | supabase/migrations/20261126000200_club_event_arrangements_and_publication.sql:205 |
| submit_club_event_proposal | src/clubs/events/eventProposalsApi.ts:10 | supabase/migrations/20261126000100_club_event_proposals.sql:74 |
| unfreeze_club_event | src/clubs/events/eventLifecycleApi.ts:17 | supabase/migrations/20261126000400_club_event_lifecycle.sql:308 |
| withdraw_club_application | src/clubs/clubsApi.ts:231 | supabase/migrations/20261112000400_club_application_withdrawal_and_dismissal.sql:29 |

## Dynamic dispatch reviewed

- `postsApi.rpc(name, args)` and `events/eventRpc(name, args)` delegate to the shared Supabase client. Named Event wrappers are covered above; post call sites are reviewed in the post API tests.
- `postsApi.loadPosts`: search_club_posts_feed or get_public_club_posts.
- `ClubPosts`: like_club_post or unlike_club_post.
- `postImagesApi.savePostWithImages`: edit_club_post_with_images or create_club_post_with_images.
- `membershipApi.membershipAction`: join_open_club, leave_club, remove_club_member or lift_club_rejoin_restriction. Existing SQL defines them; this audit does not execute them.

## Response-contract evidence and limits

- `tests/event-api.test.mjs` invokes all 54 wrappers against in-memory responses, checks required/unknown parameter names against local definitions, validates nonempty/nullable variants, error propagation, field stripping, pagination and aborted reads.
- `tests/sql-contract-source.test.mjs` checks explicit JSON projection keys, typed table/composite response fields and table-backed model fields in local SQL text. Nested to_jsonb projections were traced to their tables; scalar writes use uuid/bigint or the documented nullable UUID result.
- Effective participation details are delegated by the Phase 4 public RPC to the Phase 5 replacement private helper. Capability and discovery/candidate/revision queue contracts come from Stage 0. Administrator projections come from Phase 6.
- These checks cannot prove PostgREST schema-cache contents, applied grants/owners, live RLS, trigger behavior, transactional rollback, SQL execution types/nullability, Storage operations or concurrent capacity enforcement.
- `get_marketplace_sellers` is called at src/marketplace/marketplaceApi.ts:53 but no defining migration is present. Expected frontend fields are id/full_name/university. Obtain a sanitized function definition through the project owner in a later authorized review; do not change or install SQL automatically.
