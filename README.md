# SidelineOS Storage (`storage`)

Backend-agnostisches Basis-Speicher-, Quota-, Migrations- und Datenhandling-Systemplugin für **SidelineOS-Core (`>= 0.2.0`, SDK `2.0`)**.

## Architektur

`SidelineOS-storage` registriert sich im Core als der zentrale `storage:provider` (`StorageProviderAdapter`, `providerId: 'storage'`) und abstrahiert sämtliche übergeordneten Speicherfunktionen über beliebige konkrete Driver-Plugins (`storage:driver`, z. B. `SidelineOS-storage-s3`):

- **Globale Standard-Quota-Policy:** Verwaltung von Standard-Limit (`MB` / `GB`), Soft-Limit-`%` und Standard-Node inkl. direkter Synchronisation an `ctx.coreAdmin.storageQuota.setDefaultQuota(...)` sowie Bulk-Anwendung auf unkonfigurierte Vereine (`NULL`).
- **Club-Quota-Verwaltung:** Dauerhaft sichtbares `MB`/`GB`-Eingabefeld mit verlustfreiem Einheiten-Umschalter und sauberer Unterscheidung zwischen *Kein Limit (Standard ausstehend)* und *Bewusst unbegrenzt* (`explicitUnlimited`).
- **Driver-Orchestrierung & Adressierung:** Qualifizierte Node-Adressierung (`<driverId>:<nodeId>`, z. B. `s3:garage-eu-1`) sowie Legacy-Auflösung (`default` und eindeutige unqualifizierte Node-IDs).
- **Exakter Verbrauchsabgleich:** Backend-unabhängige, vollständig paginierte Summierung über `driver.listObjects(...)`.
- **Verifizierte Cross-Driver-Migration:** Stream-basierte Übertragung (`readObjectStream` → `writeObjectStream` → `statObject`-Größen-/ETag-Prüfung), atomare Umschaltung (`assignClubNode`) und verzögerte Löschung der Quellobjekte.
- **Zentrale Cleanup-Queue:** Driver-übergreifende Lösch-Queue mit exponentiellem Backoff (`[60, 300, 900, 3600, 21600, 86400]` Sekunden).

Dieses Plugin enthält bewusst **keine konkreten Storage-Driver** (kein AWS SDK, kein Local-Disk-Driver) — konkrete Backends werden ausschließlich über separate `StorageDriverAdapter`-Plugins angebunden.

## Entwicklung & Skripte

```bash
# Lokale Preview-Workbench auf Port 3000 (mit simulierten S3- & Vault-Drivern)
npm run dev

# TypeScript-Prüfung
npm run lint

# Plugin-Bundles (dist/server.js, dist/client.js, dist/client.css) bauen
npm run build:plugin

# Automatisierte Testsuite ausführen
npm test

# Release-Archiv (build-release/storage.tar.gz + .sha256 + plugin.json) erzeugen
npm run pack:plugin
```

## Eigene `storage:driver`-Plugins entwickeln

Eine vollständige Spezifikation inklusive Copy-Paste-Vorlage für AI Studio, `StorageDriverAdapter`-Vertrag, Core-Manifest-Regeln und Test-Checkliste findest du unter:

- [`docs/aistudio-handshakes/storage-driver-handshake.md`](docs/aistudio-handshakes/storage-driver-handshake.md)

## Lizenz

[GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE)
