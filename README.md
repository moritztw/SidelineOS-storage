# SidelineOS Storage (`storage`)

Backend-agnostisches Basis-Speicher-, Quota-, Migrations- und Datenhandling-Systemplugin für **SidelineOS-Core (`>= 0.2.0`, SDK `2.0`)**.

## Architektur

`SidelineOS-storage` registriert sich im Core als der zentrale `storage:provider` (`StorageProviderAdapter`, `providerId: 'storage'`) und abstrahiert sämtliche übergeordneten Speicherfunktionen über beliebige konkrete Driver-Plugins (`storage:driver`, z. B. `SidelineOS-storage-s3`):

- **Globale Standard-Quota-Policies:** Getrennte Standard-Limits für Vereine (ab Werk `25 GB`) und Benutzer (ab Werk `0 MB` = Uploads gesperrt), inklusive Soft-Limit-`%`, Standard-Node und direkter Core-Synchronisation.
- **Generisches Scope-Quota-Modell (`club:<id>` & `user:<uuid>`):** Einheitliche Verwaltung von Vereins- und persönlichen Benutzer-Speicherpools (inkl. `0 MB`, `MB`/`GB` und *Bewusst unbegrenzt*), Inline-Node-Zuweisung, paginiertem Verbrauchsabgleich (`clubs/<id>/` & `users/<uuid>/`) und verifizierter Cross-Driver-Migration.
- **Driver-Orchestrierung & Adressierung:** Qualifizierte Node-Adressierung (`<driverId>:<nodeId>`, z. B. `s3:garage-eu-1`) sowie Legacy-Auflösung (`default` und eindeutige unqualifizierte Node-IDs).
- **Theme-Engine-2.0-CSS-Isolation:** Gescoptes Tailwind-v4-Stylesheet unter `[data-sl-plugin="storage"]` ohne Host-Preflight und ohne `:root`-Token-Überschreibungen (Build-seitig geprüft).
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

## Handshake-Spezifikationen

- **Eigene `storage:driver`-Plugins entwickeln:** [`docs/aistudio-handshakes/storage-driver-handshake.md`](docs/aistudio-handshakes/storage-driver-handshake.md)
- **Self-Service BYO-Storage & Core-Erweiterungen (Issue #2):** [`docs/aistudio-handshakes/byo-storage-handshake.md`](docs/aistudio-handshakes/byo-storage-handshake.md)

## Lizenz

[GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE)
