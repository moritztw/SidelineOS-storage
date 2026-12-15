---
title: "Entwicklung"
description: "Technische Architektur von SidelineOS-storage v0.3.0: PostgreSQL-Schema, StorageDriverRouter, 2-Ebenen-Migrations-Engine, REST-API und SDK-Hooks."
section: entwicklung
order: 40
pluginId: "storage"
category: "core"
audience:
  - developer
---

# Entwicklung & Architektur

## 1. Lokales Setup & Skripte

```bash
npm install
npm run lint     # TypeScript-Typprüfung (tsc --noEmit)
npm test         # End-to-End- & Vertragstests (node --test)
npm run build    # Bundle dist/client.js, dist/client.css (scoped), dist/server.js
npm run pack     # Erzeugt build-release/storage.tar.gz + .sha256
npm run dev      # Interaktive Preview-Workbench auf Port 3000
```

## 2. Datenbankschema (`plugin_storage`)

Alle Tabellen liegen isoliert im Plugin-Schema `plugin_storage` (`migrations/001..003`):

| Tabelle | Zweck |
|---|---|
| `storage_quota_policies` | Globale Standard-Quotas (`scope_type`: `space` \| `user`), Soft-Limit %, Default-Node |
| `scope_quota_overrides` | Explizite Unbegrenzt-Markierungen (`owner_scope`: `space:<id>` \| `user:<uuid>`) |
| `storage_object_locations` | **Single Source of Truth** für physische Objekt-Standorte (`object_key` PK, `owner_scope`, `qualified_node_id`, `pool_kind`, `plugin_id`, `entity_uri`, `size_bytes`, `etag`, `updated_at`) |
| `cleanup_queue` | Verzögerte Löschungen & Retry-Queue mit exponentiellem Backoff (`driver_id`, `node_id`, `object_key`, `attempts`, `next_retry_at`) |
| `storage_job_runs` | Audit-Log (`RECONCILE`, `MIGRATE`, `MIGRATE_OBJECTS`, `COPY_OBJECTS`, `CLEANUP`) |

## 3. Transparentes Multi-Pool-Routing (`StorageDriverRouter`)

`StorageDriverRouter` (`src/services/driverRouter.ts`) implementiert `StorageProviderAdapter`:

- **Upload (`presignUpload`, `putObject`, `initMultipartUpload`):** Schreibt auf den explizit angeforderten `nodeId` (sofern für den Scope zulässig) oder den Default-Upload-Node des Scopes und protokolliert den physischen Standort best-effort in `storage_object_locations`.
- **Download, Stat & Delete (`presignDownload`, `getObjectStream`, `statObject`, `deleteObject`):** Prüft **zuerst** `storage_object_locations` anhand von `object_key`. Liegt ein Objekt (z. B. nach feingranularer Einzel-Migration) auf einem BYO-Archiv-Node, wird der Aufruf transparent dorthin geroutet – Fach-Plugins benötigen keinerlei Wissen über physische Nodes.

## 4. 2-Ebenen-Migrations-Engine

### Ebene 1: In-Scope-Objekt- & Datensatz-Tiering (`migrateScopeObjects`)
- Verschiebt selektive `objectKeys[]`, einen `prefix` oder eine `entityUri` (z. B. `sideline://video/video/vid-101`) innerhalb desselben Scopes auf einen anderen aktiven Pool (`system`, `inherited` oder `byo`).
- **Quota-Konsistenz:** Berechnet das exakte `systemQuotaDeltaBytes` vorab. Bei BYO → System prüft die Engine die verfügbare System-Quota und bricht bei Überschreitung atomar mit `413 STORAGE_QUOTA_EXCEEDED` ab. Nach erfolgreicher Kopie + `statObject`-Verifikation wird `storage_object_locations` umgeschaltet, die Core-System-Quota angepasst und das Quellobjekt verzögert in `cleanup_queue` eingereiht.

### Ebene 2: Cross-Scope-Kopier-Engine (`copyObjectsAcrossScopes`)
- Ermöglicht verifizierte Server-zu-Server-Kopien über Scope-Grenzen hinweg (z. B. `space:<clubId>` → `user:<userUuid>`), ohne Quellobjekte zu löschen.
- **Verantwortungstrennung:** Fach-Plugins prüfen Fachrechte, klonen ihre eigenen Datenbank-Metadaten (inkl. neuem Ziel-`objectKey` und Ziel-`entityUri`) und delegieren das Kopieren der Binärdaten an `storage`.

## 5. REST-API-Endpunkte

### System-Admin (`global`, `user.istSysadmin === true`)
- `GET /status`, `GET /drivers`, `GET /drivers/:driverId/nodes/:nodeId/health`
- `GET|PUT /quota-policy`, `POST /quota-policy/apply-defaults`, `GET|PUT /user-quota-policy`
- `GET /spaces`, `PUT /spaces/:spaceId/quota`, `POST /spaces/:spaceId/reconcile`, `PUT /spaces/:spaceId/node`, `POST /spaces/:spaceId/migrate-node`
- `GET /spaces/:spaceId/locations`, `POST /spaces/:spaceId/migrate-objects`
- `GET /users`, `PUT /users/:userUuid/quota`, `POST /users/:userUuid/reconcile`, `PUT /users/:userUuid/node`, `POST /users/:userUuid/migrate-node`
- `GET /users/:userUuid/locations`, `POST /users/:userUuid/migrate-objects`
- `POST /copy-objects`
- `GET /cleanup-queue`, `POST /cleanup-queue/process`, `DELETE /cleanup-queue/:id`, `GET /jobs`

### Self-Service (`user` & `space`, `SPACE_ADMIN` im Space-Kontext)
- `GET /self-service/overview` (Status, alle verfügbaren Pools inkl. Objekt-/Byte-Statistik, BYO-Nodes, verfügbare Driver, `spaceStatus` & `lockInfo`)
- `GET /self-service/locations` (Filterbar nach `nodeId`, `pluginId`, `entityUri`, `prefix`, `search`)
- `POST /self-service/migrate-objects` (Ebene-1-Migration im eigenen Scope)
- `POST /self-service/nodes/test`, `POST /self-service/nodes`, `PUT|DELETE /self-service/nodes/:driverId/:nodeId`
- `POST /self-service/activate`
- `GET /self-service/child-spaces`, `PUT /self-service/child-spaces/:childSpaceId/quota`

## 6. CSS-Kapselung (Theme Engine 2.0)

`scripts/build.mjs` kompiliert `src/styles.css` mit Tailwind CSS v4 ohne Preflight und kapselt sämtliche Utilities sowie Theme-Variablen strikt unter `[data-sl-plugin="storage"]`. Drei Build-Guards stellen sicher, dass weder `@layer base` noch globale `:root`-`--sl-*`-Überschreibungen ausgeliefert werden.

## 7. Weiterführende Architektur-Handshakes

Details zur Migration von `SidelineOS-storage-s3` auf SDK v3.0 sowie zu optionalen Core-SDK-v3.x-Erweiterungen für Fach-Plugins finden sich in [`docs/handshakes/sdk-v3-storage-ecosystem-handshake.md`](handshakes/sdk-v3-storage-ecosystem-handshake.md).
