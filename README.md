<p align="center">
  <img src="docs/assets/sidelineos-logo.svg" alt="SidelineOS Logo" width="140" />
</p>

# SidelineOS – Speicherverwaltung (`storage`)

> Teil des **[SidelineOS-Ökosystems](https://github.com/moritztw/SidelineOS)** · Kategorie: **`core`** · SDK: **`v3.0`**

Backend-agnostischer Multi-Pool-Storage-Provider für SidelineOS Core v0.3.0. Das Plugin orchestriert alle registrierten Storage-Driver, verwaltet hierarchische Space- und Benutzer-Quotas, führt eine zentrale Objekt-Standort-Registry und ermöglicht verifizierte Voll- sowie feingranulare Einzel- und Datensatz-Migrationen.

---

## Zielgruppen

- **Trainer & Spieler:** Eigene S3-kompatible Speicher (BYO) im persönlichen Konto anbinden, mehrere Pools parallel nutzen und große Videos gezielt ins Archiv verschieben.
- **Space- & Vereins-Admins:** Geerbte Pools, System-Speicher und mehrere BYO-Nodes eines Spaces zentral steuern, einzelne Datensätze migrieren und Kind-Space-Unterkontingente vergeben.
- **System-Admins / Entwickler:** Driver-übergreifende Node-Orchestrierung, hierarchische 4-Stufen-Space-Quotas, Multi-Pool-Reconcile, Cleanup-Queue sowie 2-Ebenen-Migrations-APIs.

## Abhängigkeiten & Schnittstellen

### Abhängigkeiten
| Abhängigkeit | Version / Typ | Pflicht | Beschreibung |
|---|---|---|---|
| `SidelineOS-core` | `>= 0.3.0` | Ja | Basis-Laufzeit & Unified Space Model |
| `@sidelineos/plugin-sdk` | `^3.0.0` | Ja | SDK-Vertrag |
| `SidelineOS-storage-s3` (o. ä. Driver) | `>= 0.3.0` | Empfohlen | Konkretes Speicher-Backend via `storage:driver` |

### Bereitgestellte Endpunkte & Erweiterungspunkte (Ausgehend)
| Typ | Pfad / Slot / URI | Beschreibung |
|---|---|---|
| Provider | `StorageProviderAdapter` (`storage:provider`) | Transparentes Multi-Pool-Routing (Presign, Stream, Multipart, Object-Locations & Migration) |
| API (`user` / `space`) | `/self-service/overview`, `/self-service/locations`, `/self-service/migrate-objects`, `/self-service/nodes/*`, `/self-service/child-spaces/*` | Self-Service BYO-Verwaltung, Objekt-Explorer, Einzel-Migration & Kind-Space-Quotas |
| API (`global`) | `/status`, `/drivers/*`, `/quota-policy`, `/spaces/*`, `/users/*`, `/copy-objects`, `/cleanup-queue/*`, `/jobs` | System-Admin-Orchestrierung, hierarchische Quotas, Reconcile & Cross-Scope-Kopie |
| UI-Panels | `account-storage`, `space-storage`, `storage-overview`, `storage-quotas` | Account-, Space- und System-Admin-Panels |

### Genutzte Core- & Plugin-Schnittstellen (Eingehend)
| Capability / Hook | Pflicht | Zweck |
|---|---|---|
| `db:plugin-schema` | Ja | Isoliertes Schema `plugin_storage` (Policies, Overrides, `storage_object_locations`, Cleanup-Queue, Jobs) |
| `storage:provider` | Ja | Registrierung als zentraler Storage-Provider am Core-Broker |
| `core:storage-quota-manage` | Ja | Verwaltung globaler und individueller Space-, Kind-Space- & User-Quotas |
| `core:storage-nodes-manage` | Ja | Zuweisung und Migration von Storage-Nodes für Spaces und Benutzer |
| `core:org-manage` | Optional | Direktes Laden der Space-Hierarchie (`coreAdmin.org.listSpaces`) |

## Schnellstart

```bash
npm install
npm run lint
npm test
npm run build
```

## Dokumentation

Die vollständige Dokumentation liegt direkt in diesem Repository unter [`docs/`](docs/):

1. [01 – Überblick](docs/01-ueberblick.md)
2. [02 – Nutzer Dokumentation](docs/02-nutzer-dokumentation.md)
3. [03 – Administration](docs/03-administration.md)
4. [04 – Entwicklung](docs/04-entwicklung.md)

## Transparenzhinweis zur Entwicklung

Dieses Repository wurde maßgeblich mit Unterstützung von KI-Werkzeugen entworfen und entwickelt. Der Quellcode wurde bisher nicht vollständig manuell Zeile für Zeile durch Menschen auditiert. Bitte prüfe sicherheitskritische Konfigurationen vor dem produktiven Einsatz und melde Fehler oder Sicherheitslücken gerne als GitHub Issue.

## Lizenz

Veröffentlicht unter der **GNU Affero General Public License v3.0 (AGPL-3.0)** – siehe [`LICENSE`](LICENSE).
