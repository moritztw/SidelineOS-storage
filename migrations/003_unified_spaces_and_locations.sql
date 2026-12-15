-- ============================================================================
-- SidelineOS-storage Migration 003 (v0.3.0 / SDK v3.0):
-- - Einheitliches Space-Modell: 'club' -> 'space', 'club:<id>' -> 'space:<id>'
-- - Zentrale Objekt-Standort-Registry (storage_object_locations) fuer
--   Multi-Pool-Transparenz, transparentes Routing und feingranulare Migration
-- - Erweiterung der Job-Typen um MIGRATE_OBJECTS und COPY_OBJECTS
-- ============================================================================

-- 1. storage_quota_policies von ('club', 'user', 'team') auf ('space', 'user') umstellen
ALTER TABLE storage_quota_policies
  DROP CONSTRAINT IF EXISTS storage_quota_policies_scope_type_check;

UPDATE storage_quota_policies
SET scope_type = 'space'
WHERE scope_type = 'club';

DELETE FROM storage_quota_policies
WHERE scope_type NOT IN ('space', 'user');

ALTER TABLE storage_quota_policies
  ADD CONSTRAINT storage_quota_policies_scope_type_check
  CHECK (scope_type IN ('space', 'user'));

INSERT INTO storage_quota_policies (id, scope_type, default_quota_bytes, default_soft_limit_percent)
VALUES (1, 'space', 26843545600, 90)
ON CONFLICT (scope_type) DO NOTHING;

INSERT INTO storage_quota_policies (id, scope_type, default_quota_bytes, default_soft_limit_percent)
VALUES (2, 'user', 0, 90)
ON CONFLICT (scope_type) DO NOTHING;

-- 2. scope_quota_overrides von 'club:<id>' auf 'space:<id>' umschreiben
INSERT INTO scope_quota_overrides (owner_scope, explicit_unlimited, updated_at)
SELECT 'space:' || substring(owner_scope FROM 6), explicit_unlimited, updated_at
FROM scope_quota_overrides
WHERE owner_scope LIKE 'club:%'
ON CONFLICT (owner_scope) DO UPDATE
  SET explicit_unlimited = EXCLUDED.explicit_unlimited,
      updated_at = GREATEST(scope_quota_overrides.updated_at, EXCLUDED.updated_at);

DELETE FROM scope_quota_overrides
WHERE owner_scope LIKE 'club:%';

-- 3. storage_job_runs um space_id und neue Job-Typen erweitern sowie club:-Scopes normalisieren
ALTER TABLE storage_job_runs
  ADD COLUMN IF NOT EXISTS space_id TEXT;

UPDATE storage_job_runs
SET space_id = club_id
WHERE space_id IS NULL AND club_id IS NOT NULL;

UPDATE storage_job_runs
SET owner_scope = 'space:' || substring(owner_scope FROM 6)
WHERE owner_scope LIKE 'club:%';

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'storage_job_runs'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%job_type%'
  LOOP
    EXECUTE format('ALTER TABLE storage_job_runs DROP CONSTRAINT IF EXISTS %I', c_name);
  END LOOP;
END $$;

ALTER TABLE storage_job_runs
  ADD CONSTRAINT storage_job_runs_job_type_check
  CHECK (job_type IN ('RECONCILE', 'MIGRATE', 'MIGRATE_OBJECTS', 'COPY_OBJECTS', 'CLEANUP'));

-- 4. Zentrale Objekt-Standort-Registry (Single Source of Truth fuer physische Node-Zuordnung)
CREATE TABLE IF NOT EXISTS storage_object_locations (
  object_key TEXT PRIMARY KEY,
  owner_scope TEXT NOT NULL,
  qualified_node_id TEXT NOT NULL,
  driver_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  pool_kind TEXT NOT NULL DEFAULT 'system' CHECK (pool_kind IN ('system', 'inherited', 'byo')),
  plugin_id TEXT,
  entity_uri TEXT,
  size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  etag TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_storage_object_locations_scope_node
  ON storage_object_locations (owner_scope, qualified_node_id);

CREATE INDEX IF NOT EXISTS idx_storage_object_locations_scope_plugin
  ON storage_object_locations (owner_scope, plugin_id);

CREATE INDEX IF NOT EXISTS idx_storage_object_locations_scope_entity
  ON storage_object_locations (owner_scope, entity_uri)
  WHERE entity_uri IS NOT NULL;
