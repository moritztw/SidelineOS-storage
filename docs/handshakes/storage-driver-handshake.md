# AI-Studio-Handshake — Eigene `storage:driver`-Plugins für SidelineOS erstellen

> **Zielgruppe:** Entwickler:innen und AI-Studio-Sessions, die ein neues, schlankes Speicher-Backend als `storage:driver`-Plugin für **SidelineOS-Core (`>= 0.2.0`, SDK `2.0`)** und **`SidelineOS-storage` (`>= 1.0.0`)** entwickeln möchten (z. B. lokales Dateisystem, SFTP/SSHFS, WebDAV, Azure Blob Storage, Google Cloud Storage, Backblaze B2 oder NAS/NFS).
> **Referenz-Implementierungen:**
> - Basis-Provider: `moritztw/SidelineOS-storage` (`storage:provider`)
> - S3-Driver-Referenz: `moritztw/SidelineOS-storage-s3` (`storage:driver`, `driverId: 's3'`)

---

## 1. Architektur & Verantwortlichkeiten

In SidelineOS sind **Speicher-Logik** und **konkretes Speicher-Backend** strikt getrennt:

```text
[Fachplugins: Video, Playbook, ...]
        │  ctx.storage (Club-/Team-Scope, Quota-Prüfung im Core)
        ▼
[SidelineOS-core: StorageBroker + core.clubs]
        │  1x storage:provider  → SidelineOS-storage
        │  Nx storage:driver    → dein neues Driver-Plugin (z. B. storage-fs, storage-webdav, storage-s3)
        ▼
[SidelineOS-storage]  ──► orchestriert alle Driver via ctx.coreAdmin.storageDrivers
        │
        ▼
[Dein storage:driver-Plugin]  ──► liest/schreibt/listet/löscht Objekte auf dem Ziel-Backend
```

### Was dein Driver-Plugin **NICHT** bauen muss (übernimmt `SidelineOS-storage` automatisch)

- Globale Standard-Quota-Policy & Core-Synchronisation (`setDefaultQuota`)
- Club-Quota-Verwaltung, Soft-/Hard-Limit-Ansichten & Bulk-Anwendung
- Exakter Verbrauchsabgleich (Reconciliation) — ruft automatisch dein `listObjects(...)` paginiert auf
- Verifizierte Intra- & Cross-Driver-Migration — ruft automatisch `readObjectStream`, `writeObjectStream` und `statObject` auf
- Zentrale Cleanup-Queue mit exponentiellem Backoff — ruft automatisch dein `deleteObject` auf
- Job-Verlauf & übergreifende Driver-/Node-Übersicht

### Was dein Driver-Plugin **bereitstellt**

1. **Ein `StorageDriverAdapter`-Objekt (`storageDriver`)** im Backend-Export (`dist/server.js`) mit eindeutiger `driverId`.
2. **Backend-Konfiguration für Nodes** (z. B. Pfad, Host, Zugangsdaten, Status `ACTIVE | DRAINING | READONLY`) im isolierten Plugin-Schema `plugin_<pluginId>` (oder per Umgebungsvariablen für Zero-Config-Driver).
3. **Ein schlankes System-Admin-Panel** (`/admin/system/<routeSegment>`) ausschließlich zur Verwaltung der backend-spezifischen Nodes und Verbindungstests.

---

## 2. Copy-Paste-Prompt für einen neuen AI-Studio-Chat

Ersetze die Platzhalter in spitzen Klammern (`<...>`) und füge den Block zusammen mit diesem Dokument in einen neuen AI-Studio-Chat ein:

```text
Erstelle bitte ein eigenständiges, schlankes SidelineOS `storage:driver`-Systemplugin gemäß dem beigefügten Handshake-Dokument.

Plugin-Eckdaten:
- Repository / Name: SidelineOS-storage-<DRIVER_ID>
- plugin.json `id`: "storage-<DRIVER_ID>"
- `driverId`: "<DRIVER_ID>" (Kleinbuchstaben, Ziffern, Bindestrich, max. 32 Zeichen)
- Anzeigename: "<BACKEND_NAME> Storage Driver"
- Ziel-Backend: <BESCHREIBUNG DES BACKENDS, z. B. "Lokales Dateisystem / gemountetes Volume", "SFTP / Hetzner Storage Box", "WebDAV / Nextcloud">
- SDK-Version: "2.0", minCoreVersion: "0.2.0", Lizenz: "AGPL-3.0"
- Capabilities des Drivers:
  - directPresignedUrls: <true | false>
  - multipartUpload: <true | false>
- System-Panel-Route: "/admin/system/storage-<DRIVER_ID>-nodes" (target: "system", group: "Infrastruktur", routeSegment: "storage-<DRIVER_ID>-nodes")

Wichtige Regeln:
1. Registriere das Plugin ausschließlich als `storage:driver` (NICHT als `storage:provider`).
2. Implementiere KEINE eigene Quota-, Migrations- oder Cleanup-Queue-Verwaltung — diese übernimmt `SidelineOS-storage`.
3. Halte `plugin.json` exakt konform zum SidelineOS-Core-SDK-v2.0-Vertrag (inklusive `kurzbeschreibung`, gültigem `icon`, `target: "system"`, `group: "Infrastruktur"` und `routeSegment`).
4. Liefere vollständigen Build (`scripts/build.mjs`), USTAR-Packaging (`scripts/pack.mjs`), GitHub-Release-Workflow, lokale Preview-Workbench auf Port 3000 und `node:test`-Testsuite.
```

---

## 3. Verbindliches `plugin.json`-Manifest (SDK v2.0)

> **Wichtiger Core-Hinweis:** `SidelineOS-core` filtert System-Panels strikt nach `def.target === 'system'` und baut URLs aus `def.routeSegment` (nicht `path`). Fehlen `target`, `group` oder `routeSegment`, lädt das Plugin zwar, aber die Menüpunkte erscheinen im System-Admin **nicht**.

```json
{
  "id": "storage-example",
  "name": "Example Storage Driver",
  "kurzbeschreibung": "Bindet <Backend>-Speicher-Nodes als Storage-Driver für SidelineOS-storage an.",
  "version": "1.0.0",
  "sdkVersion": "2.0",
  "minCoreVersion": "0.2.0",
  "author": "SidelineOS",
  "license": "AGPL-3.0",
  "repositoryUrl": "https://github.com/moritztw/SidelineOS-storage-example",
  "icon": "hard-drive",
  "permissions": [
    "db:plugin-schema",
    "ui:system-panel",
    "storage:driver"
  ],
  "navigation": {
    "surface": "system",
    "scopes": ["global"],
    "settingsPanels": [
      {
        "id": "storage-example-nodes",
        "target": "system",
        "group": "Infrastruktur",
        "label": "Example-Storage-Nodes",
        "routeSegment": "storage-example-nodes"
      }
    ]
  },
  "assets": {
    "client": "dist/client.js",
    "css": "dist/client.css",
    "server": "dist/server.js"
  }
}
```

### Verbindliche Manifest-Regeln

- **`permissions`:** Nur `db:plugin-schema` (optional, falls ohne DB konfiguriert), `ui:system-panel` und `storage:driver`. Niemals `storage:provider`, `core:storage-quota-manage` oder `core:storage-nodes-manage` anfordern.
- **`icon`:** Muss ein gültiger `PluginIconName` aus `SidelineOS-core` sein:
  `'hard-drive' | 'layers' | 'shield' | 'puzzle' | 'film' | 'book-open' | 'clipboard-check' | 'users' | 'mail' | 'store' | 'git-branch'` (empfohlen für Storage-Driver: `'hard-drive'`).
- **`kurzbeschreibung`:** Pflichtfeld im Core-Manifest.
- **`navigation.settingsPanels[]`:**
  - `id`: eindeutige Panel-ID (wird an `<SettingsPanel panelId={...} />` übergeben)
  - `target`: zwingend `"system"`
  - `group`: z. B. `"Infrastruktur"` (gruppiert das Panel neben *Speicher-Übersicht & Driver* und *Speicher-Quotas*)
  - `routeSegment`: URL-Segment unter `/admin/system/<routeSegment>` (nur Kleinbuchstaben, Ziffern, Bindestrich)
- **Capability-Freigabe:** `storage:driver` ist eine privilegierte Capability und wird nach der Installation durch einen Sysadmin im Notfall-Admin (`/admin/system/recovery`) freigegeben. Erst danach registriert `PluginBackendHost` den `storageDriver` im `StorageBroker`.

---

## 4. Verbindlicher `StorageDriverAdapter`-Vertrag

Dein Backend (`src/server.ts`) exportiert ein `SidelineBackendPlugin` mit `storageDriver: StorageDriverAdapter`:

```ts
export type StorageDriverNodeStatus = 'ACTIVE' | 'DRAINING' | 'READONLY';

export interface StorageDriverCapabilities {
  /** true, wenn das Backend direkte signierte Upload-/Download-URLs erzeugen kann (z. B. S3, R2, GCS, Azure SAS). */
  directPresignedUrls: boolean;
  /** true, wenn das Backend mehrteilige Uploads über Presigned Part-URLs unterstützt. */
  multipartUpload: boolean;
}

export interface StorageDriverNodeDescriptor {
  driverId: string;        // exakt gleich adapter.driverId, Regex: /^[a-z0-9][a-z0-9-]{0,31}$/
  nodeId: string;          // lokal eindeutig im Driver, Regex: /^[a-z0-9][a-z0-9._-]{0,63}$/i
  qualifiedNodeId: string; // zwingend `${driverId}:${nodeId}` (z. B. "fs:local-data-1")
  label: string;           // menschenlesbarer Anzeigename
  status: StorageDriverNodeStatus;
  isDefault: boolean;
  endpoint?: string;       // öffentliche Metadaten (z. B. Host/Pfad), NIEMALS Credentials!
  region?: string;
  bucket?: string;
}

export interface StorageDriverObjectMeta {
  key: string;             // z. B. "clubs/<clubId>/videos/spiel-01.mp4"
  size: number;            // exakte Größe in Bytes (nicht-negative Ganzzahl)
  etag?: string;           // optionaler Hash/ETag (z. B. MD5/SHA-256 hex)
  contentType?: string;
  lastModified?: string;   // ISO-8601
}

export interface StorageDriverListObjectsResult {
  objects: StorageDriverObjectMeta[];
  nextCursor?: string;
  isTruncated: boolean;
}

export interface StorageMultipartPartRef {
  partNumber: number;
  etag: string;
}

export interface StorageDriverAdapter {
  readonly driverId: string;
  readonly label: string;
  readonly capabilities: StorageDriverCapabilities;

  // ---- Pflicht-Methoden (für ALLE Driver erforderlich) ----
  listNodes(): Promise<StorageDriverNodeDescriptor[]>;
  healthCheck(nodeId?: string): Promise<{ ok: boolean; nachricht: string; latencyMs?: number }>;
  statObject(params: { nodeId: string; key: string }): Promise<StorageDriverObjectMeta | null>;
  listObjects(params: {
    nodeId: string;
    prefix: string;
    cursor?: string;
    limit?: number;
  }): Promise<StorageDriverListObjectsResult>;
  readObjectStream(params: {
    nodeId: string;
    key: string;
  }): Promise<{ body: Uint8Array; contentType?: string; size: number; etag?: string }>;
  writeObjectStream(params: {
    nodeId: string;
    key: string;
    body: Uint8Array;
    contentType?: string;
  }): Promise<{ key: string; size: number; etag?: string }>;
  deleteObject(params: { nodeId: string; key: string }): Promise<void>;

  // ---- Optionale Methoden (erforderlich, wenn capabilities.directPresignedUrls === true) ----
  presignUpload?(params: {
    nodeId: string;
    key: string;
    contentType?: string;
    expiresInSeconds: number;
  }): Promise<{ url: string; key: string; expiresIn: number }>;
  presignDownload?(params: {
    nodeId: string;
    key: string;
    expiresInSeconds: number;
  }): Promise<{ url: string; key: string; expiresIn: number }>;

  // ---- Optionale Methoden (erforderlich, wenn capabilities.multipartUpload === true) ----
  initiateMultipartUpload?(params: {
    nodeId: string;
    key: string;
    contentType?: string;
  }): Promise<{ uploadId: string; key: string }>;
  presignMultipartPart?(params: {
    nodeId: string;
    key: string;
    uploadId: string;
    partNumber: number;
    expiresInSeconds: number;
  }): Promise<{ url: string; key: string; partNumber: number; expiresIn: number }>;
  completeMultipartUpload?(params: {
    nodeId: string;
    key: string;
    uploadId: string;
    parts: StorageMultipartPartRef[];
  }): Promise<{ key: string; etag?: string; location?: string }>;
  abortMultipartUpload?(params: {
    nodeId: string;
    key: string;
    uploadId: string;
  }): Promise<void>;
}
```

### Semantik- & Verhaltensregeln (zwingend einhalten)

1. **`qualifiedNodeId`:** Jeder Eintrag aus `listNodes()` muss `qualifiedNodeId: `${driverId}:${nodeId}`` liefern. Der `StorageDriverRouter` von `SidelineOS-storage` übergibt an alle Methoden des Adapters anschließend die **unqualifizierte** lokale `nodeId` (ohne `<driverId>:`-Präfix).
2. **Pfad-Sicherheit (`key`):** Prüfe jeden `key` strikt gegen Path-Traversal (`..`, führende `/`, Null-Bytes `\0`, Backslashes `\`). Insbesondere bei Dateisystem-, SFTP- oder WebDAV-Drivern muss `path.resolve(rootDir, key)` strikt innerhalb von `rootDir + path.sep` liegen!
3. **`statObject` bei fehlendem Objekt:** Muss `null` zurückgeben (keinen Fehler werfen), damit `SidelineOS-storage` fehlende Objekte sauber von Backend-Fehlern unterscheiden kann.
4. **`listObjects` & Paginierung:**
   - Muss ausschließlich Objekte liefern, deren `key` mit `prefix` beginnt (z. B. `clubs/<clubId>/`).
   - Muss deterministisch sortiert sein und bei `isTruncated === true` einen `nextCursor` zurückgeben, der sich vom vorherigen `cursor` unterscheidet (Endlosschleifen-Schutz in `reconcileClubStorageUsage`).
5. **`readObjectStream` & `writeObjectStream` (Cross-Driver-Migration):**
   - `readObjectStream` muss `size === body.byteLength` garantieren.
   - `writeObjectStream` muss Elternverzeichnisse automatisch anlegen (bei hierarchischen Backends wie FS/SFTP/WebDAV) und die tatsächlich geschriebene `size` (plus optional konsistenten `etag`, z. B. MD5/SHA-256 hex) zurückliefern.
   - Nach `writeObjectStream` ruft `SidelineOS-storage` unmittelbar `statObject` auf und prüft `stat.size === body.byteLength` (und falls beide ETags vorhanden sind, deren Gleichheit).
6. **`deleteObject` Idempotenz:** Wenn ein Objekt bereits gelöscht wurde (404 / `ENOENT`), darf `deleteObject` keinen Fehler werfen, damit die zentrale `cleanup_queue` den Eintrag erfolgreich abschließen kann.
7. **`healthCheck(nodeId?)`:**
   - Mit `nodeId`: prüft gezielt diesen Node (z. B. Lese-/Schreibrechte oder Ping/Head) und liefert `latencyMs`.
   - Ohne `nodeId`: prüft den Standard-Node bzw. aggregiert über alle aktiven Nodes des Drivers.
   - Wirft idealerweise keine unbehandelten Exceptions, sondern gibt `{ ok: false, nachricht: '...', latencyMs }` zurück.
8. **Backends ohne direkte Presigned URLs (`directPresignedUrls: false`):**
   - Beispiel: lokales Dateisystem, SFTP, WebDAV, SMB.
   - Setze `capabilities: { directPresignedUrls: false, multipartUpload: false }` und lasse die optionalen Presign-/Multipart-Methoden weg.
   - `listNodes`, `healthCheck`, `reconcileClubStorageUsage`, `migrateClubBetweenNodes` (inkl. Cross-Driver-Migration!) und `cleanup_queue` funktionieren sofort vollautomatisch über die 7 Pflicht-Methoden.
   - Ruft ein Dienst `presignUpload`/`presignDownload` für diesen Node auf, meldet `SidelineOS-storage` automatisch den typisierten Fehler `DIRECT_PRESIGN_UNSUPPORTED` (HTTP 501).
9. **Cold-Start ohne vorherigen HTTP-Request:**
   - Der Core ruft `storageBroker.registriereDriver(pluginId, plugin.storageDriver)` direkt beim Start auf — noch bevor das Admin-Panel einmal geöffnet wurde.
   - Wenn dein Driver Nodes aus der eigenen Plugin-DB liest, stelle sicher, dass entweder ein Env-Fallback existiert oder der DB-Pool sauber initialisiert wird, bevor `listNodes()` aufgerufen wird (bzw. bei noch nicht gebundener DB gracefully `[]` oder Env-Nodes liefert statt abzustürzen).

---

## 5. Empfohlene Repository-Struktur

```text
/plugin.json
/migrations/001_storage_<driver>_schema.sql   # optional, falls Nodes in DB gespeichert werden
/src/manifest.ts
/src/sdk.d.ts
/src/types/driver.ts
/src/services/crypto.ts                       # AES-256-GCM für Secrets (falls Credentials nötig)
/src/services/validation.ts                   # Node- & Key-/Path-Traversal-Validierung
/src/services/driverAdapter.ts                # Implementierung von StorageDriverAdapter
/src/server.ts                                # Backend-Plugin-Export (storageDriver + Node-CRUD API)
/src/services/apiClient.ts
/src/components/DriverNodesPanel.tsx          # Schlankes Admin-Panel für Node-CRUD & Health-Check
/src/client.tsx
/src/styles.css                               # Scoped Tailwind v4 (.sideline-storage-<driver>-root)
/src/index.css                                # SidelineOS --sl-* Dark-Tokens für lokale Preview
/src/dev/sdkShim.ts
/src/dev/PreviewApp.tsx                       # Lokale Preview-Workbench (Port 3000)
/src/App.tsx
/scripts/build.mjs
/scripts/pack.mjs
/.github/workflows/release.yml
/tests/plugin.test.mjs
/README.md
/LICENSE
```

---

## 6. Sicherheit, Backend-API & UI-Anforderungen

### 6.1 Sicherheit & Secrets

- **Sysadmin-Schutz:** Alle Routen in `handleRequest` müssen strikt `req.scope === 'system' && ctx.user?.istSysadmin` prüfen und andernfalls HTTP `403` zurückgeben.
- **Keine Klartext-Secrets in Responses:** Passwörter, Tokens, Private Keys oder Secret Access Keys dürfen niemals über `GET /nodes` oder `StorageDriverNodeDescriptor` zurückgegeben werden — nur ein boolesches Flag (z. B. `hasCredentials: true`).
- **Verschlüsselung at Rest:** Zugangsdaten in der Plugin-DB per `AES-256-GCM` verschlüsseln (Schlüssel aus `process.env.STORAGE_ENCRYPTION_KEY` bzw. `process.env.SESSION_SECRET` ableiten, niemals hartkodieren).
- **Parametrisiertes SQL:** Ausschließlich `$1, $2, ...`-Platzhalter im isolierten Plugin-Schema `ctx.db`.

### 6.2 Minimale Backend-API für das Driver-Panel (`src/server.ts`)

Alle Routen laufen im `system`-Scope (`/api/v2/plugins/storage-<driver>/...`):

- `GET /nodes` — Liste der konfigurierten Nodes (ohne Secrets)
- `POST /nodes` — Neuen Node anlegen
- `PUT /nodes/:nodeId` — Node aktualisieren (Status `ACTIVE | DRAINING | READONLY`, Label, Zielpfad/Endpoint, optional neue Credentials)
- `POST /nodes/:nodeId/default` — Standard-Node innerhalb dieses Drivers festlegen
- `POST /nodes/:nodeId/health` — Live-Health-Check für den Node ausführen
- `DELETE /nodes/:nodeId` — Node entfernen (mit Schutz, falls letzter aktiver Node)

### 6.3 Frontend-Konventionen

- **Designsystem:** Alle `--sl-*`-Dark-Tokens (`#0b0e11` Canvas, `#13171d` Surface, `#1e2530` Elevated, `#232933` Border, `#f59e0b` Amber Accent) und Fonts (`Plus Jakarta Sans`, `DM Sans`, `JetBrains Mono` mit `tabular-nums`) übernehmen.
- **CSS-Isolation:** Root-Klasse `.sideline-storage-<driver>-root` in `src/styles.css` und `scripts/build.mjs` verwenden, damit Utility-Klassen das Core-Layout nicht beeinflussen.
- **Keine Browser-Dialoge:** Kein `window.alert` / `window.confirm` — ausschließlich Inline-Bestätigungen.
- **Fokussierter Umfang:** Nur die Node-Konfiguration & Verbindungstests dieses Drivers anzeigen. Ein dezenter Hinweis darf auf *Speicher-Übersicht & Driver* sowie *Speicher-Quotas* (`SidelineOS-storage`) verweisen.

---

## 7. Build, Packaging & GitHub Release

### `scripts/build.mjs` (verbindliche Externals)

- **`dist/client.js`** (ESM, Browser, ES2022):
  `external: ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client', 'lucide-react', '@sidelineos/plugin-sdk']`
- **`dist/server.js`** (ESM, Node 22):
  `external: ['@sidelineos/plugin-sdk', 'pg']` (Backend-spezifische Client-Libraries wie `ssh2-sftp-client` oder `webdav` werden **mitgebündelt**, damit das `.tar.gz` self-contained im Core läuft!)
- **`dist/client.css`**:
  Mit `@tailwindcss/node` + `@tailwindcss/oxide` kompilieren und `:root, :host {` auf `.sideline-storage-<driver>-root {` umschreiben.

### `scripts/pack.mjs` & `.github/workflows/release.yml`

- Erzeugt ein USTAR-konformes Archiv `build-release/<pluginId>.tar.gz`, die Prüfsumme `build-release/<pluginId>.tar.gz.sha256` und kopiert `plugin.json` nach `build-release/plugin.json`.
- Archiv-Inhalt: `plugin.json`, `dist/client.js`, `dist/client.css`, `dist/server.js` sowie ggf. `migrations/*.sql`.
- Release-Workflow triggert auf Tags `v*`, führt `npm run lint`, `npm test`, `npm run pack:plugin` aus und veröffentlicht alle 3 Dateien als GitHub-Release-Assets.

---

## 8. Verbindliche Abnahmekriterien & Tests (`tests/plugin.test.mjs`)

Jedes `storage:driver`-Plugin muss per `node:test` mindestens folgende 7 Prüfbereiche abdecken:

1. **Manifest & Bundles:** `plugin.json` enthält `sdkVersion: "2.0"`, `permissions` enthält `storage:driver` (nicht `storage:provider`), `kurzbeschreibung` und gültiges `icon`, jedes `settingsPanels`-Objekt besitzt `target: "system"`, `group` und `routeSegment`; `dist/server.js`, `dist/client.js` und gescopetes `dist/client.css` sind vorhanden.
2. **Sysadmin-Schutz:** `handleRequest` liefert `403` ohne `istSysadmin` oder außerhalb von `scope: 'system'`.
3. **Node-Deskriptoren & Secrets-Schutz:** `listNodes()` liefert `qualifiedNodeId === `${driverId}:${nodeId}`` und enthält keinerlei Passwörter, Tokens oder Private Keys.
4. **Objekt-Roundtrip:** `writeObjectStream` → `statObject` (exakte `size` & optional `etag`) → `listObjects` (Prefix-Filter `clubs/<clubId>/` + Paginierung mit `cursor` / `isTruncated`) → `readObjectStream` (byte-identischer Inhalt) → `deleteObject` → `statObject` liefert `null` → zweites `deleteObject` bleibt idempotent.
5. **Path-Traversal-Schutz:** Ungültige Keys wie `../etc/passwd`, `/abs/path`, `clubs/a/../../secret` werden zuverlässig abgelehnt.
6. **Health-Check & Capability-Konsistenz:** `healthCheck(nodeId)` und `healthCheck()` liefern `{ ok, nachricht, latencyMs }`; wenn `capabilities.directPresignedUrls === true`, sind `presignUpload` & `presignDownload` vorhanden und getestet.
7. **USTAR-Packaging:** `scripts/pack.mjs` erzeugt ein valides `<pluginId>.tar.gz` mit korrekter `.sha256`-Prüfsumme und allen erforderlichen Dateien.

---

## 9. Beispiel-Profile für typische Driver

| Driver-Idee | `plugin.json` `id` | `driverId` | `directPresignedUrls` | `multipartUpload` | Typische Node-Konfiguration |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **Lokales Dateisystem / Volume** | `storage-fs` | `fs` | `false` | `false` | `basePath`, `status`, `isDefault` |
| **SFTP / Hetzner Storage Box** | `storage-sftp` | `sftp` | `false` | `false` | `host`, `port`, `username`, `basePath`, verschlüsseltes Passwort / SSH-Key |
| **WebDAV / Nextcloud** | `storage-webdav` | `webdav` | `false` | `false` | `endpointUrl`, `basePath`, `username`, verschlüsseltes App-Passwort |
| **Azure Blob Storage** | `storage-azure` | `azure` | `true` (SAS) | `true` | `accountName`, `containerName`, verschlüsselter Account-Key |
| **Google Cloud Storage** | `storage-gcs` | `gcs` | `true` (Signed URL) | `false` / `true` | `bucket`, `projectId`, verschlüsselter Service-Account-JSON |
