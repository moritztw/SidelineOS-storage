---
title: "Administration"
description: "System-Administration von SidelineOS-storage: Installation, Capabilities, hierarchische Space-Quotas, Multi-Pool-Reconcile, Cleanup-Queue und Upgrades."
section: administration
order: 30
pluginId: "storage"
category: "core"
audience:
  - admin
---

# Administration

Dieses Kapitel beschreibt Installation, Freigabe privilegierter Capabilities, Quota-Governance sowie den produktiven Betrieb von `SidelineOS-storage` ab **v0.3.0 (SDK v3.0)**.

## 1. Installation & Privilegierte Capabilities

1. Installiere das Release-Paket `storage.tar.gz` im SidelineOS-Core-Admin.
2. Beim Aktivieren führt der Core automatisch alle SQL-Migrationen im isolierten Schema `plugin_storage` aus (`001` bis `003`).
3. Gib im Notfall-/System-Admin folgende privilegierte Capabilities frei:

| Capability | Pflicht | Zweck |
|---|---|---|
| `storage:provider` | Ja | Registriert `storage` als zentralen Storage-Provider am Core-Broker |
| `core:storage-quota-manage` | Ja | Lesen/Setzen globaler und individueller Space- & User-Quotas, Verbrauchsabgleich |
| `core:storage-nodes-manage` | Ja | Zuweisen und Migrieren von Storage-Nodes für Spaces und Benutzer |
| `core:org-manage` | Optional | Direktes Laden der Space-Hierarchie über `coreAdmin.org.listSpaces` (Fallback auf `/api/v3/admin/system/spaces-storage`) |

4. Installiere mindestens ein Storage-Driver-Plugin (z. B. `SidelineOS-storage-s3 >= 0.3.0`) und gib dessen Capability `storage:driver` frei.

## 2. Speicher-Übersicht & Driver (System-Admin)

Unter **System-Admin → Speicher-Übersicht** stehen folgende Werkzeuge bereit:

- **Registrierte Driver & Capabilities:** Übersicht aller angebundenen Backend-Driver inkl. Unterstützung für Direkt-Presign, Multipart-Uploads und BYO Self-Service.
- **Aggregierte Storage-Nodes:** Alle System- und BYO-Nodes in qualifizierter Notation (`<driverId>:<nodeId>`). Für System-Nodes lassen sich Live-Health-Checks starten und der globale **Standard-Node** direkt mit dem Core synchronisieren.
- **Zentrale Cleanup-Queue:** Zeigt ausstehende verzögerte Löschungen nach Migrationen sowie fehlgeschlagene Löschversuche. Über **Fällige verarbeiten** oder **Alle jetzt verarbeiten** lässt sich die Queue manuell abarbeiten.
- **Job-Verlauf:** Audit-Protokoll für `RECONCILE`, `MIGRATE` (Pool-Migration), `MIGRATE_OBJECTS` (Einzel-/Datensatz-Migration), `COPY_OBJECTS` (Cross-Scope-Kopie) und `CLEANUP`.

## 3. Hierarchische Space- & Benutzer-Quotas

Unter **System-Admin → Speicher-Quotas** verwaltest du Kontingente in zwei getrennten Tabs:

### Tab „Spaces“
- **Globale Space-Standard-Quota:** Synchronisiert Standardlimit und Soft-Limit-Warnschwelle (50–99 %) direkt mit SidelineOS Core für alle neuen Spaces mit eigenem Pool.
- **Bulk-Anwendung:** Erkennt automatisch Spaces mit `storageMode = 'own'`, deren Limit noch auf `NULL` steht und nicht als bewusst unbegrenzt markiert ist.
- **Hierarchische Ansicht (4 Stufen):** Zeigt Spaces nach Eltern-Kind-Struktur eingerückt (`depth` 0–3). Über den segmentierten Filter **Nur eigene Pools | Alle Spaces** lässt sich jederzeit zwischen Pool-Eigentümern und dem kompletten Space-Baum umschalten.
- **Aktionen pro Space:**
  - **Quota:** Limit setzen (`MB`/`GB`, bewusst unbegrenzt oder `0 MB` bei geerbten Unter-Spaces).
  - **Abgleichen (Reconcile):** Paginierter Multi-Pool-Abgleich über System- und BYO-Nodes unter `spaces/<spaceId>/`. Synchronisiert `storage_object_locations` und meldet exakt den **System-Verbrauch** an den Core (BYO-Bytes werden separat erfasst und nicht auf das System-Limit angerechnet).
  - **Objekte:** Öffnet den Objekt-Explorer für den gewählten Space inkl. feingranularer Migration.
  - **Pool migrieren:** Vollständige, verifizierte Cross-Driver-Migration eines gesamten Pools inkl. konfigurierbarer Cleanup-Schutzfrist.

### Tab „Benutzer“
- **Globale Benutzer-Standard-Quota:** Standardmäßig `0 MB` (Uploads gesperrt bis zur bewussten Freigabe oder Nutzung eines eigenen BYO-Nodes).
- **Benutzer-Tabelle:** Suche nach Name, Benutzername, UUID oder Node; Direkt-Zuweisung von System-Nodes, Quota-Anpassung, Reconcile, Objekt-Explorer und Vollmigration über `users/<userUuid>/`.

## 4. Datenschutz, Sicherheit & Isolation

- **Strikte Scope-Isolation:** Objekt-Schlüssel werden serverseitig gegen `spaces/<spaceId>/` bzw. `users/<userUuid>/` validiert (inkl. Path-Traversal-Schutz). BYO-Nodes eines Scopes sind niemals für andere Spaces oder Benutzer sichtbar oder ansteuerbar.
- **Keine Klartext-Secrets:** `SidelineOS-storage` speichert keine BYO-Zugangsdaten in der eigenen Datenbank, sondern reicht sie ausschließlich über den verschlüsselten Driver-Vertrag durch und maskiert bzw. verweigert Klartext-Rückgaben.
- **Space-Lifecycle-Schutz:** Bei `ARCHIVED` (HTTP `409 SPACE_ARCHIVED`) und `LOCKED` (HTTP `423 SPACE_LOCKED`) werden alle Mutationen serverseitig abgelehnt.

## 5. Upgrade-Hinweis auf v0.3.0 (Clean Cut `spaces/`)

- Die Migration `003_unified_spaces_and_locations.sql` überführt bestehende `club`-Policies, `club:`-Overrides und Job-Logs verlustfrei in das Unified Space Model (`space` / `space:`) und legt die Tabelle `storage_object_locations` samt Indizes an.
- Ab `v0.3.0` unterstützt `SidelineOS-storage` ausschließlich das kanonische Pfadpräfix `spaces/<spaceId>/` (sowie `users/<userUuid>/`). Legacy-`clubs/`-Präfixe aus v0.2.x werden nicht mehr bedient; führe bei Bestandsdaten vorab die Core-v0.3.0-Datenmigration durch und starte anschließend einmalig **Abgleichen (Reconcile)** pro Space, um `storage_object_locations` vollständig zu befüllen.
