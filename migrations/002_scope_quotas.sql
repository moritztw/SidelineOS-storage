-- ============================================================================
-- SidelineOS-storage Migration 002:
-- - Generisches Scope-Quota-Modell (club:<id>, user:<uuid>, erweiterbar um team:<id>)
-- - Getrennte Standard-Policies fuer Vereine (25 GiB) und Benutzer (0 Bytes = gesperrt)
-- - Scope-Kennung (owner_scope) fuer Overrides und Job-Protokolle
-- ============================================================================

-- 1. storage_quota_policies fuer mehrere Scopes und 0/NULL-Defaults oeffnen
DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'storage_quota_policies'::regclass
      AND contype = 'c'
  LOOP
    EXECUTE format('ALTER TABLE storage_quota_policies DROP CONSTRAINT IF EXISTS %I', c_name);
  END LOOP;
END $$;

ALTER TABLE storage_quota_policies
  ALTER COLUMN default_quota_bytes DROP NOT NULL;

ALTER TABLE storage_quota_policies
  ADD COLUMN IF NOT EXISTS scope_type TEXT;

UPDATE storage_quota_policies
SET scope_type = 'club'
WHERE scope_type IS NULL AND id = 1;

UPDATE storage_quota_policies
SET scope_type = 'user'
WHERE scope_type IS NULL AND id = 2;

ALTER TABLE storage_quota_policies
  ALTER COLUMN scope_type SET NOT NULL;

ALTER TABLE storage_quota_policies
  ADD CONSTRAINT storage_quota_policies_scope_type_check
  CHECK (scope_type IN ('club', 'user', 'team'));

ALTER TABLE storage_quota_policies
  ADD CONSTRAINT storage_quota_policies_quota_check
  CHECK (default_quota_bytes IS NULL OR default_quota_bytes >= 0);

ALTER TABLE storage_quota_policies
  ADD CONSTRAINT storage_quota_policies_soft_limit_check
  CHECK (default_soft_limit_percent BETWEEN 50 AND 99);

CREATE UNIQUE INDEX IF NOT EXISTS idx_storage_quota_policies_scope_type
  ON storage_quota_policies (scope_type);

INSERT INTO storage_quota_policies (id, scope_type, default_quota_bytes, default_soft_limit_percent)
VALUES (1, 'club', 26843545600, 90)
ON CONFLICT (scope_type) DO NOTHING;

INSERT INTO storage_quota_policies (id, scope_type, default_quota_bytes, default_soft_limit_percent)
VALUES (2, 'user', 0, 90)
ON CONFLICT (scope_type) DO NOTHING;

-- 2. Generische Override-Tabelle fuer bewusst unbegrenzte Scopes (club:<id>, user:<uuid>)
CREATE TABLE IF NOT EXISTS scope_quota_overrides (
  owner_scope TEXT PRIMARY KEY,
  explicit_unlimited BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO scope_quota_overrides (owner_scope, explicit_unlimited, updated_at)
SELECT 'club:' || club_id, explicit_unlimited, updated_at
FROM club_quota_overrides
ON CONFLICT (owner_scope) DO NOTHING;

-- 3. Job-Protokoll um normierte owner_scope-Kennung erweitern (club_id bleibt abwaertskompatibel)
ALTER TABLE storage_job_runs
  ADD COLUMN IF NOT EXISTS owner_scope TEXT;

UPDATE storage_job_runs
SET owner_scope = 'club:' || club_id
WHERE owner_scope IS NULL AND club_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_storage_job_runs_owner_scope
  ON storage_job_runs (owner_scope, created_at DESC);
