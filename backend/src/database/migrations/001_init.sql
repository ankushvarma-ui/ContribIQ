-- ContribIQ initial schema. Raw GitHub payloads live in *_raw jsonb columns; derived fields sit beside them.

CREATE TABLE users (
  id            BIGSERIAL PRIMARY KEY,
  github_id     BIGINT NOT NULL UNIQUE,
  login         TEXT NOT NULL,
  avatar_url    TEXT,
  experience    TEXT NOT NULL DEFAULT 'beginner' CHECK (experience IN ('beginner','intermediate','advanced')),
  contribution_types TEXT[] NOT NULL DEFAULT '{}',
  include_occupied BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Session id is stored only as a SHA-256 hash; the raw value lives in the HttpOnly cookie.
CREATE TABLE sessions (
  id_hash     TEXT PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions(user_id);
CREATE INDEX sessions_expires_idx ON sessions(expires_at);

-- Skill keys come from the versioned taxonomy file (src/config/taxonomy.js), not a table.
CREATE TABLE user_skills (
  user_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  skill_key TEXT NOT NULL CHECK (skill_key ~ '^[a-z0-9][a-z0-9.+#-]{0,63}$'),
  PRIMARY KEY (user_id, skill_key)
);

CREATE TABLE repositories (
  id              BIGSERIAL PRIMARY KEY,
  github_id       BIGINT NOT NULL UNIQUE,
  full_name       TEXT NOT NULL UNIQUE,
  html_url        TEXT NOT NULL,
  description     TEXT,
  default_branch  TEXT,
  default_branch_sha TEXT,
  primary_language TEXT,
  license_spdx    TEXT,
  stars           INTEGER,
  is_private      BOOLEAN NOT NULL,
  is_archived     BOOLEAN NOT NULL,
  pushed_at       TIMESTAMPTZ,
  has_contributing BOOLEAN,           -- NULL = unknown
  contributing_path TEXT,
  has_test_script BOOLEAN,            -- NULL = unknown (no package.json read)
  external_merged_prs_90d INTEGER,    -- NULL = unknown
  issues_etag     TEXT,
  raw             JSONB NOT NULL,
  completeness    JSONB NOT NULL DEFAULT '{}',  -- which observations succeeded / failed
  synced_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE repository_technologies (
  repository_id BIGINT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  skill_key     TEXT NOT NULL,
  source        TEXT NOT NULL CHECK (source IN ('language','manifest')),
  evidence      TEXT,                  -- e.g. the package name or language bytes
  PRIMARY KEY (repository_id, skill_key, source)
);
CREATE INDEX repo_tech_skill_idx ON repository_technologies(skill_key);

CREATE TABLE issues (
  id              BIGSERIAL PRIMARY KEY,
  github_id       BIGINT NOT NULL UNIQUE,
  repository_id   BIGINT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  number          INTEGER NOT NULL,
  title           TEXT NOT NULL,
  body            TEXT,
  html_url        TEXT NOT NULL,
  state           TEXT NOT NULL CHECK (state IN ('open','closed')),
  labels          TEXT[] NOT NULL DEFAULT '{}',
  assignees       TEXT[] NOT NULL DEFAULT '{}',
  author_login    TEXT,
  comments_count  INTEGER NOT NULL DEFAULT 0,
  gh_created_at   TIMESTAMPTZ NOT NULL,
  gh_updated_at   TIMESTAMPTZ NOT NULL,
  mentioned_skills TEXT[] NOT NULL DEFAULT '{}',
  availability    TEXT NOT NULL DEFAULT 'unknown'
                  CHECK (availability IN ('potentially_available','possible_competition','likely_occupied','unknown')),
  availability_reasons JSONB NOT NULL DEFAULT '[]',
  availability_checked_at TIMESTAMPTZ,
  raw             JSONB NOT NULL,
  search_doc      TSVECTOR GENERATED ALWAYS AS (
                    setweight(to_tsvector('english', coalesce(title,'')), 'A') ||
                    setweight(to_tsvector('english', left(coalesce(body,''), 20000)), 'B')) STORED,
  synced_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (repository_id, number)
);
CREATE INDEX issues_search_idx ON issues USING GIN (search_doc);
CREATE INDEX issues_skills_idx ON issues USING GIN (mentioned_skills);
CREATE INDEX issues_state_avail_idx ON issues(state, availability);

-- Timeline events (comments, assignments, cross-referenced PRs) as returned by GitHub.
CREATE TABLE issue_activity (
  issue_id    BIGINT PRIMARY KEY REFERENCES issues(id) ON DELETE CASCADE,
  events_raw  JSONB NOT NULL,
  fetched_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE issue_evidence (
  id            BIGSERIAL PRIMARY KEY,
  issue_id      BIGINT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  evidence_key  TEXT NOT NULL CHECK (evidence_key ~ '^E[0-9]{1,3}$'),
  kind          TEXT NOT NULL,
  title         TEXT NOT NULL,
  source_url    TEXT NOT NULL,
  commit_sha    TEXT,
  path          TEXT,
  line_start    INTEGER,
  line_end      INTEGER CHECK (line_end IS NULL OR line_end >= line_start),
  excerpt       TEXT NOT NULL,
  collected_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (issue_id, evidence_key)
);

CREATE TABLE synchronization_jobs (
  id          BIGSERIAL PRIMARY KEY,
  kind        TEXT NOT NULL,
  target      TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('running','succeeded','partial','failed')),
  stats       JSONB NOT NULL DEFAULT '{}',
  error       TEXT,
  started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);

-- Exposure log drives the congestion penalty (recommendation diversity across users).
CREATE TABLE recommendation_exposures (
  id          BIGSERIAL PRIMARY KEY,
  issue_id    BIGINT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  viewer_key  TEXT NOT NULL,          -- user id, or hashed anonymous key
  shown_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX exposures_issue_time_idx ON recommendation_exposures(issue_id, shown_at);

CREATE TABLE bookmarks (
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  issue_id   BIGINT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  note       TEXT CHECK (char_length(note) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, issue_id)
);

CREATE TABLE analysis_reports (
  id          BIGSERIAL PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  issue_id    BIGINT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  status      TEXT NOT NULL CHECK (status IN ('completed','rejected','unavailable')),
  report      JSONB,
  rejection_reason TEXT,
  provider    TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX analysis_user_issue_idx ON analysis_reports(user_id, issue_id, created_at DESC);

CREATE TABLE feedback (
  id          BIGSERIAL PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  issue_id    BIGINT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('irrelevant_recommendation','incorrect_availability','inaccurate_ai_explanation','other')),
  comment     TEXT CHECK (char_length(comment) <= 1000),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX feedback_issue_idx ON feedback(issue_id);
