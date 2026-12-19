-- Reuse a completed AI report when the same provider, model and prompt version saw exactly the same evidence package.
-- The package holds only public issue text and evidence, so a cached report may be shown to any signed-in user.
ALTER TABLE analysis_reports ADD COLUMN cache_key TEXT;
CREATE INDEX analysis_cache_idx ON analysis_reports(cache_key, created_at DESC) WHERE status = 'completed' AND cache_key IS NOT NULL;
