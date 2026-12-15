---
title: "Überblick"
description: "Backend-agnostischer Multi-Pool-Storage-Provider mit Objekt-Standort-Registry, feingranularer Datenmigration und Space-Hierarchie-Quotas für SidelineOS."
section: ueberblick
order: 10
pluginId: "storage"
category: "core"
audience:
  - user
  - admin
  - developer
---

# SidelineOS – Speicherverwaltung (`storage`)

`SidelineOS-storage` ist der zentrale, backend-agnostische Storage-Provider für **SidelineOS Core v0.3.0 (SDK v3.0)**. Das Plugin steuert alle registrierten Speicher-Driver (z. B. `SidelineOS-storage-s3`), verwaltet hierarchische Space- und Benutzer-Kontingente, führt eine zentrale Datenbank-Registry aller physischen Objekt-Standorte und ermöglicht sowohl vollständige Pool-Migrationen als auch feingranulare Einzel- und Datensatz-Migrationen.

## Kernfunktionen

- **Multi-Pool-Architektur:** Ein Space oder Benutzerkonto kann mehrere Speicherpools parallel nutzen – etwa einen geerbten Eltern-Pool, den zentralen System-Speicher und mehrere eigene BYO-Speicher-Nodes (z. B. schneller Medien-Speicher und günstiges Langzeit-Archiv).
- **Zentrale Objekt-Standort-Registry (`storage_object_locations`):** Speichert für jedes Objekt den physischen Ziel-Node, den Pool-Typ (`system`, `inherited`, `byo`), das zuständige Fach-Plugin sowie optional eine `entity_uri`. Downloads und Löschungen routet `storage` vollständig transparent für alle Fach-Plugins.
- **2-Ebenen-Datenmigration:**
  - **Ebene 1 (In-Scope-Tiering):** Einzelne Dateien oder vollständige Plugin-Datensätze (z. B. ein Spielvideo inkl. Thumbnails) verlustfrei zwischen Pools desselben Scopes verschieben – inkl. automatischer Korrektur der zentralen System-Quota bei Wechseln zwischen System- und BYO-Pool.
  - **Ebene 2 (Cross-Scope-Kopier-Engine):** Verifizierte Server-zu-Server-Kopie von Binärdaten über Scope-Grenzen hinweg (z. B. Vereins-Space → privates Benutzerkonto), während Fach-Plugins ihre zugehörigen Datenbank-Metadaten eigenständig klonen.
- **Hierarchische Quotas (4-stufiges Unified Space Model):** Globale Standard-Quotas für Spaces und Benutzer, hierarchische Übersicht bis Tiefe 3 (`Verein → Abteilung → Team → Unit`), Filterung nach eigenen Pools vs. allen Spaces sowie optionale Kind-Space-Unterkontingente.
- **Zentrale Cleanup-Queue & Verbrauchsabgleich:** Paginierter Multi-Pool-Reconcile über `spaces/<spaceId>/` und `users/<userUuid>/` sowie fehlertolerante, verzögerte Objekt-Bereinigung mit exponentiellem Backoff.

## Abgrenzung zu Storage-Driver-Plugins

`SidelineOS-storage` enthält bewusst **keine** proprietären Cloud-SDKs (kein AWS-SDK, kein SFTP-Client). Konkrete Speicher-Backends werden als separate Driver-Plugins (z. B. `SidelineOS-storage-s3` für S3, Cloudflare R2, MinIO, Garage, Hetzner Object Storage oder Backblaze B2) installiert und über die privilegierte Capability `storage:driver` angebunden.

## Unterstützte Scopes & Voraussetzungen

| Eigenschaft | Wert |
|---|---|
| **Plugin-ID** | `storage` |
| **Kategorie** | `core` |
| **Unterstützte Scopes** | `user`, `space`, `global` |
| **Mindestversion Core** | `SidelineOS-core >= 0.3.0` (`@sidelineos/plugin-sdk` v3.0) |
| **Erforderliche Ergänzung** | Mindestens ein aktives Storage-Driver-Plugin (z. B. `SidelineOS-storage-s3 >= 0.3.0`) |
