-- Globale Standard-Quota-Policy (Singleton id = 1)
CREATE TABLE IF NOT EXISTS storage_quota_policies (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  default_quota_bytes BIGINT NOT NULL DEFAULT 26843545600 CHECK (default_quota_bytes > 0),
  default_soft_limit_percent INTEGER NOT NULL DEFAULT 90 CHECK (default_soft_limit_percent BETWEEN 50 AND 99),
  default_qualified_node_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO storage_quota_policies (id, default_quota_bytes, default_soft_limit_percent)
VALUES (1, 26843545600, 90)
ON CONFLICT (id) DO NOTHING;

-- Unterscheidung zwischen „noch nicht konfiguriert (NULL im Core)“ und „bewusst unbegrenzt“
CREATE TABLE IF NOT EXISTS club_quota_overrides (
  club_id TEXT PRIMARY KEY,
  explicit_unlimited BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Zentrale, driver-übergreifende Cleanup-Queue mit exponentiellem Backoff
CREATE TABLE IF NOT EXISTS cleanup_queue (
  id BIGSERIAL PRIMARY KEY,
  driver_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  object_key TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_storage_cleanup_queue_next_retry
  ON cleanup_queue (next_retry_at ASC);

CREATE INDEX IF NOT EXISTS idx_storage_cleanup_queue_driver_node
  ON cleanup_queue (driver_id, node_id);

-- Protokoll aller Verbrauchsabgleiche, Migrationen und Cleanup-Läufe
CREATE TABLE IF NOT EXISTS storage_job_runs (
  id BIGSERIAL PRIMARY KEY,
  job_type TEXT NOT NULL CHECK (job_type IN ('RECONCILE', 'MIGRATE', 'CLEANUP')),
  club_id TEXT,
  source_qualified_node_id TEXT,
  target_qualified_node_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('SUCCEEDED', 'FAILED')),
  objects_processed INTEGER NOT NULL DEFAULT 0,
  bytes_processed BIGINT NOT NULL DEFAULT 0,
  summary TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_storage_job_runs_created
  ON storage_job_runs (created_at DESC);
