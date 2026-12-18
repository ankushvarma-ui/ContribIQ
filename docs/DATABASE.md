# Database

Migration: `backend/src/database/migrations/001_init.sql`, applied by `npm run migrate` (tracked in `schema_migrations`).

Tables: `users`, `sessions`, `user_skills`, `repositories`, `repository_technologies`, `issues`, `issue_activity`,
`issue_evidence`, `synchronization_jobs`, `recommendation_exposures`, `bookmarks`, `analysis_reports`, `feedback`.

## Decisions
- **Unique GitHub ids** (`users.github_id`, `repositories.github_id`, `issues.github_id`) + `ON CONFLICT` upserts prevent duplicates.
- **Raw vs derived**: `repositories.raw`, `issues.raw`, `issue_activity.events_raw` keep GitHub payloads; derived columns sit beside them.
- **Unknown is NULL**: `has_contributing`, `has_test_script`, `external_merged_prs_90d`, `availability_checked_at`; `completeness` records which observations failed.
- **Full-text search**: generated `issues.search_doc` (title weight A, body B, body capped at 20 000 chars) with a GIN index; GIN on `mentioned_skills`.
- **Sessions** store only `sha256(session id)`.
- **No `skills` table**: the taxonomy is a versioned config file; `user_skills.skill_key` is validated at the API and by a CHECK pattern.
- **No `recommendations` table**: rankings are computed on request (deterministic); only exposures are stored for the congestion signal.
- **Cascades**: deleting a user removes sessions, skills, bookmarks, feedback and reports.
