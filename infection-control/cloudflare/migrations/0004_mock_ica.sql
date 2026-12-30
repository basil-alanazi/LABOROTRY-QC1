-- Additive only; apply manually after approval. Not referenced by generic /api/db.
CREATE TABLE IF NOT EXISTS mock_ica_catalogs (
 id TEXT PRIMARY KEY, catalog_json TEXT NOT NULL, created_at TEXT NOT NULL, created_by TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS mock_ica_revisions (
 visit_id TEXT NOT NULL, revision INTEGER NOT NULL, catalog_id TEXT NOT NULL,
 title TEXT NOT NULL, visit_date TEXT NOT NULL, body_json TEXT NOT NULL,
 created_at TEXT NOT NULL, created_by TEXT NOT NULL,
 PRIMARY KEY(visit_id,revision),
 FOREIGN KEY(catalog_id) REFERENCES mock_ica_catalogs(id)
);
CREATE INDEX IF NOT EXISTS mock_ica_revision_latest ON mock_ica_revisions(visit_id,revision DESC);
