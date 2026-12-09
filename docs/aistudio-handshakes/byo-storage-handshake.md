# Handshake-Spezifikation: Self-Service BYO-Storage (Issue #2) & Core-Erweiterungen

> **Zielgruppe:** Entwickler & KI-Coding-Sessions für `SidelineOS-core`, `SidelineOS-storage-s3` (und weitere `storage:driver`-Plugins) sowie `SidelineOS-storage`.  
> **Bezug:** `SidelineOS-storage` Issue #2 (BYO-Storage) sowie optionaler Core-Nachtrag zu Issue #1 (harte Team-Unterkontingente).  
> **Stand:** Geprüft gegen `SidelineOS-core` (Branch `dev`, SDK v2.0) und `SidelineOS-storage`.

---

## 1. Ausgangslage & Architekturprinzip

`SidelineOS-storage` verwaltet bereits generisch Vereins- (`club:<id>`) und Benutzer-Speicherpools (`user:<uuid>`) über das `owner_scope`-Modell. Für **Bring-Your-Own-Storage (BYO-Storage)** sollen Benutzer (in den Kontoeinstellungen) und Club-Admins (in den Vereinseinstellungen) eigene Speicher-Nodes (z. B. eigenen S3-, R2-, Garage- oder Storage-Box-Bucket) anbinden können — **ohne** dass `SidelineOS-storage` selbst S3- oder Protokoll-Logik enthält.

Die Umsetzung berührt drei Repositories in fester Reihenfolge:

```text
1. SidelineOS-core          -> SDK-Typen, ownerScope-Isolation im StorageBroker, Self-Service-Node-Switch
2. storage:driver (z. B. S3)-> configSchema, test/upsert/deleteScopedNode, Secret-Verschluesselung, SSRF-Guard
3. SidelineOS-storage       -> Account-/Club-Settings-Panels, Self-Service-API, Migrations-Assistent
```

---

## 2. Teil A — Erforderliche Änderungen in `SidelineOS-core`

### 2.1 SDK-Erweiterung (`@sidelineos/plugin-sdk`)

1. **`StorageDriverNodeDescriptor` erweitern:**
   ```ts
   export type StorageNodeOwnerScope = 'system' | `club:${string}` | `user:${string}`;

   export interface StorageDriverNodeDescriptor {
     driverId: string;
     nodeId: string;
     qualifiedNodeId: string;
     label: string;
     status: StorageDriverNodeStatus;
     isDefault: boolean;
     /** Default bei bestehenden Drivern: 'system' */
     ownerScope?: StorageNodeOwnerScope;
     endpoint?: string;
     region?: string;
     bucket?: string;
   }
   ```

2. **Optionale Self-Service-Methoden auf `StorageDriverAdapter`:**
   ```ts
   export interface StorageDriverConfigField {
     key: string;
     label: string;
     labelEn?: string;
     type: 'text' | 'url' | 'password' | 'boolean' | 'select';
     required: boolean;
     placeholder?: string;
     secret?: boolean;
     options?: Array<{ value: string; label: string }>;
   }

   export interface StorageDriverAdapter {
     // ... bestehende Pflichtmethoden unveraendert ...
     readonly supportsSelfService?: boolean;
     readonly configSchema?: readonly StorageDriverConfigField[];

     testScopedNodeConfig?(params: {
       ownerScope: `club:${string}` | `user:${string}`;
       config: Record<string, unknown>;
     }): Promise<{ ok: boolean; nachricht: string; latencyMs?: number }>;

     upsertScopedNode?(params: {
       ownerScope: `club:${string}` | `user:${string}`;
       nodeId?: string;
       label: string;
       config: Record<string, unknown>;
     }): Promise<StorageDriverNodeDescriptor>;

     deleteScopedNode?(params: {
       ownerScope: `club:${string}` | `user:${string}`;
       nodeId: string;
     }): Promise<void>;
   }
   ```

### 2.2 Mandanten-Isolation im `StorageBroker`

Der `StorageBroker` in `SidelineOS-core` muss vor jedem Presign-, Multipart- oder Delete-Vorgang sicherstellen, dass ein BYO-Node niemals von einem anderen Verein oder Benutzer adressiert werden kann:

| Aufruf-Scope im Broker | Zulässige `node.ownerScope`-Werte |
| :--- | :--- |
| `user:<uuid>` | `'system'` oder `'user:<uuid>'` |
| `club:<clubId>` (inkl. Teams dieses Clubs) | `'system'` oder `'club:<clubId>'` |
| System-Admin | alle (read/list/health/migrate) |

Bei Verstoß bricht der Broker hart mit `403 STORAGE_NODE_SCOPE_MISMATCH` ab.

### 2.3 Quota-Verhalten für BYO-Nodes

- **System-Node (`ownerScope === 'system'`):** Normale Quota-Prüfung (`413`) durch `StorageBroker` (bei Benutzern ab Werk `0 MB` = Upload gesperrt).
- **BYO-Node (`ownerScope === 'user:<uuid>'` oder `'club:<clubId>'`):** Der Besitzer trägt die Speicherkosten selbst. Der `StorageBroker` überspringt die System-Hard-Limit-Sperre (oder prüft optional ein freiwilliges Self-Service-Limit), bucht `used_bytes` aber weiterhin zur reinen Anzeige/Statistik mit.

### 2.4 Self-Service-Node-Zuweisung ohne Sysadmin-Rechte

Erweiterung des Backend-Kontexts (alternativ dedizierter Scope `ctx.selfServiceStorage`):
- Benutzer darf seinen eigenen `storage_node_id` nur auf einen Node mit `ownerScope === 'user:' + ctx.user.uuid` oder zurück auf `'default'` (System-Node) setzen.
- `CLUB_ADMIN` darf `clubs.storage_node_id` nur auf einen Node mit `ownerScope === 'club:' + ctx.club.id` oder zurück auf `'default'` setzen.

### 2.5 Optionaler Core-Nachtrag zu Issue #1: Harte Team-Unterkontingente

Aktueller Befund aus `SidelineOS-core` (`dev`): `core.teams` hat keine Quota-Spalten und `StorageBroker` bucht Team-Objekte (`clubs/<clubId>/teams/<teamId>/...`) ausschließlich gegen das Club-Kontingent. Falls harte `413`-Team-Unterkontingente gewünscht sind, benötigt der Core:

1. **SQL-Migration in `SidelineOS-core`:**
   - `ALTER TABLE core.teams ADD COLUMN storage_quota_bytes BIGINT;` (`NULL` = nutzt Club-Pool ohne eigenes Team-Limit)
   - `ALTER TABLE core.teams ADD COLUMN storage_used_bytes BIGINT NOT NULL DEFAULT 0;`
   - `ALTER TABLE core.teams ADD COLUMN storage_soft_limit_percent INTEGER NOT NULL DEFAULT 90 CHECK (50..99);`
2. **SDK-Methoden auf `PluginCoreStorageQuotaScope`:**
   - `listTeamStorages(clubId)`, `getTeamStorage(teamId)`, `setTeamQuota(teamId, ...)`, `reconcileTeamUsage(teamId, exactUsedBytes)`.
3. **`StorageBroker`:** Bei Uploads im Team-Scope zusätzlich `team.storage_used_bytes + size <= team.storage_quota_bytes` prüfen (sofern `team.storage_quota_bytes IS NOT NULL`).
4. Danach kann `SidelineOS-storage` das bereits vorbereitete `owner_scope = 'team:<teamId>'` direkt aktivieren (inkl. Reconcile auf `clubs/<clubId>/teams/<teamId>/`).

---

## 3. Teil B — Anforderungen an `storage:driver`-Plugins (z. B. `SidelineOS-storage-s3`)

1. **Persistenz:**
   - Erweiterung der Driver-Node-Tabelle um `owner_scope TEXT NOT NULL DEFAULT 'system'` sowie einen Unique-Constraint auf `(owner_scope, node_id)`.
   - `listNodes()` liefert `ownerScope` auf jedem `StorageDriverNodeDescriptor` mit.
2. **Deklaratives `configSchema`:**
   - Beispiel für S3-Driver: `endpoint` (`url`), `region` (`text`), `bucket` (`text`), `accessKeyId` (`text`), `secretAccessKey` (`password`, `secret: true`), `forcePathStyle` (`boolean`).
3. **Secret-Schutz:**
   - Felder mit `secret: true` werden vor dem Speichern mit `AES-256-GCM` verschlüsselt (Schlüssel aus Server-Env) und **niemals** im Klartext an Frontend oder `SidelineOS-storage` zurückgegeben.
4. **Verbindungstest (`testScopedNodeConfig`):**
   - Prüft Leserechte (`HeadBucket` / `ListObjectsV2` mit `MaxKeys=1`), Schreib- und Löschrechte anhand einer kurzlebigen Probe-Datei unter `<prefix>/.sidelineos-probe-<random>` und löscht sie unmittelbar wieder.
   - Gibt klare, übersetzte Fehlermeldungen bei CORS-, Signatur-, Berechtigungs- oder Netzwerkfehlern zurück.
5. **SSRF-Schutz (zwingend für Self-Service-Endpoints):**
   - Vor jedem Netzwerkaufruf Hostname per DNS auflösen und alle Loopback-, Link-Local-, Private- und Cloud-Metadata-Bereiche (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `::1`, `fc00::/7`, `fe80::/10`) blockieren.
   - Nur `https://` zulassen (kein `http://` außer explizit per Server-Env für lokale Dev-Umgebungen freigeschaltet).

---

## 4. Teil C — Umsetzung in `SidelineOS-storage` (nach Teil A & B)

### 4.1 Manifest & 4-Ebenen-Routing

`plugin.json` wird um zwei Self-Service-Panels erweitert (exakt nach Core-4-Ebenen-Router):

```json
{
  "permissions": [
    "db:plugin-schema",
    "ui:account-panel",
    "ui:club-panel",
    "ui:system-panel",
    "storage:provider",
    "core:storage-quota-manage",
    "core:storage-nodes-manage"
  ],
  "navigation": {
    "settingsPanels": [
      {
        "id": "account-storage",
        "target": "account",
        "group": "Speicher",
        "label": "Mein Speicher",
        "labelEn": "My Storage",
        "routeSegment": "my-storage"
      },
      {
        "id": "club-storage",
        "target": "club",
        "group": "Speicher",
        "label": "Vereins-Speicher",
        "labelEn": "Club Storage",
        "routeSegment": "club-storage",
        "requiredClubRoles": ["CLUB_ADMIN"]
      }
    ]
  }
}
```

Resultierende Routen im Core:
- Benutzer-Self-Service: `/settings/account/my-storage`
- Club-Self-Service: `/admin/club/club-storage`

### 4.2 Self-Service-Backend-Routen in `SidelineOS-storage`

Die Routen prüfen strikt den Aufruf-Scope (`req.scope === 'account'`/`'user'` mit `ownerScope = user:<ctx.user.uuid>` bzw. `req.scope === 'club'` mit `ctx.clubRolle === 'CLUB_ADMIN'` und `ownerScope = club:<ctx.club.id>`):

| Methode & Pfad | Funktion |
| :--- | :--- |
| `GET /self-service/overview` | Aktueller Speicherstatus (System vs. BYO), aktive Node-ID, Liste der eigenen BYO-Nodes sowie Driver mit `supportsSelfService === true` samt `configSchema`. |
| `POST /self-service/test` | Delegiert an `driver.testScopedNodeConfig({ ownerScope, config })`. |
| `POST /self-service/nodes` | Validiert Eingaben, delegiert an `driver.upsertScopedNode({ ownerScope, label, config })`. |
| `DELETE /self-service/nodes/:qualifiedNodeId` | Prüft, dass der Node nicht mehr aktiv zugewiesen ist, und ruft `driver.deleteScopedNode` auf. |
| `POST /self-service/activate` | Schaltet auf einen eigenen BYO-Node oder zurück auf `'default'` um — optional mit direkter verifizierter Migration bestehender Objekte über `migrateScopeBetweenNodes`. |

### 4.3 Self-Service-UI (Theme Engine 2.0, `[data-sl-plugin="storage"]`)

1. **Status-Karte:** Aktiver Speicher-Modus (`System-Speicher` inkl. Belegung/Limit bzw. `0 MB Gesperrt` vs. `Eigener Speicher (BYO)` inkl. Node-Label & Provider).
2. **Einrichtungs-Assistent (generiert aus `driver.configSchema`):**
   - Treiber auswählen (nur Treiber mit `supportsSelfService === true`).
   - Formularfelder dynamisch aus `configSchema` rendern (`type="password"` für Secrets).
   - **Verbindung testen** (Pflicht vor dem Speichern oder direkt als Pre-Check).
   - **Speichern & optional bestehende Dateien migrieren** (nutzt direkt die verifizierte Cross-Driver-Migration).
3. **Rückwechsel auf System-Speicher:** Nur möglich, wenn im Ziel-System-Speicher ausreichend freies Kontingent vorhanden ist (andernfalls klare Inline-Warnung).

---

## 5. Sicherheits- & Abnahme-Checkliste

- [ ] **Scope-Isolation:** Benutzer A kann niemals einen BYO-Node von Benutzer B oder Verein X sehen, testen, zuweisen oder löschen (Unit- & Integrationstests).
- [ ] **SSRF-Schutz:** `http://169.254.169.254/...`, `http://127.0.0.1:...` und private RFC-1918-Netze werden im Driver abgelehnt.
- [ ] **Kein Secret-Leak:** API-Antworten, Job-Logs und Fehlermeldungen enthalten niemals `secretAccessKey` oder Zugangsdaten.
- [ ] **Verifizierte Migration:** Beim Wechsel System ↔ BYO wird erst nach 100 % verifizierter Übertragung umgeschaltet; Quell-Cleanup erfolgt verzögert über `cleanup_queue`.
- [ ] **Fallback ohne BYO-fähige Driver:** Wenn kein Driver `supportsSelfService === true` meldet, zeigt die Self-Service-UI nur den aktuellen Speicherstatus ohne kaputte Formulare.
