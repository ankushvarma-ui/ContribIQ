-- Canonical skills and a reviewed, directed skill graph. Additive: existing skill_key columns keep working.
-- Rows are written from src/taxonomy.js by scripts/migrate.js (see syncTaxonomy), never by AI.
CREATE TABLE skills (
  key       TEXT PRIMARY KEY,
  label     TEXT NOT NULL,
  category  TEXT NOT NULL
);

-- Edge A -> B with type T: knowing A suggests adjacent familiarity with B. A hint, never proof of competence.
CREATE TABLE skill_relationships (
  from_skill     TEXT NOT NULL REFERENCES skills(key) ON DELETE CASCADE,
  to_skill       TEXT NOT NULL REFERENCES skills(key) ON DELETE CASCADE,
  relation_type  TEXT NOT NULL CHECK (relation_type IN ('builds_on', 'requires_runtime')),
  weight         REAL NOT NULL CHECK (weight > 0 AND weight <= 1),
  source         TEXT NOT NULL DEFAULT 'taxonomy',
  policy_version TEXT NOT NULL,
  PRIMARY KEY (from_skill, to_skill, relation_type),
  CHECK (from_skill <> to_skill)
);
CREATE INDEX skill_rel_to_idx ON skill_relationships(to_skill);
