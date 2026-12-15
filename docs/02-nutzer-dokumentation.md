---
title: "Nutzer Dokumentation"
description: "Anleitung für Benutzer und Space-Admins: Eigene BYO-Speicher anbinden, mehrere Pools parallel nutzen, einzelne Videos ins Archiv verschieben und Kind-Space-Limits verwalten."
section: nutzer
order: 20
pluginId: "storage"
category: "core"
audience:
  - user
  - admin
---

# Nutzer Dokumentation

Mit der Speicherverwaltung steuerst du entweder deinen persönlichen Speicher (**Mein Speicher** in den Konto-Einstellungen) oder als Space-Admin den Speicher deines Vereins, deiner Abteilung oder deines Teams (**Space-Speicher** in den Space-Einstellungen).

## 1. Speicherstatus und verfügbare Pools verstehen

Im oberen Bereich siehst du deinen aktuellen **Standard-Upload-Node** und den Verbrauch im zentralen System-Speicher. Direkt darunter listet der Bereich **Verfügbare Speicherpools (Multi-Pool)** alle Speicherorte auf, die in deinem Kontext genutzt werden können:

- **Geerbter Pool:** Wenn dein Unter-Space (z. B. ein Team) den Speicherpool eines übergeordneten Spaces (z. B. Verein) mitnutzt.
- **System-Pool:** Der zentral vom Plattform-Betreiber bereitgestellte Speicher inklusive System-Kontingent.
- **BYO-Pool (Bring Your Own Storage):** Eigene S3-kompatible Buckets (z. B. Cloudflare R2, Hetzner Object Storage, Backblaze B2, MinIO). Du kannst **mehrere BYO-Pools parallel** anbinden – etwa einen schnellen Pool für aktuelle Spiele und einen günstigen Archiv-Pool für ältere Saisons.

> **Hinweis:** Alle Fach-Plugins (z. B. Videoanalyse oder Playbook) lesen Dateien automatisch vom jeweiligen physischen Pool. Du musst nach einem Pool-Wechsel keine Links anpassen.

## 2. Eigenen Speicher-Node (BYO) anbinden

1. Öffne **Mein Speicher** (Account) bzw. **Space-Speicher** (Space-Admin).
2. Scrolle zum Abschnitt **Weiteren eigenen Speicher-Node anbinden**.
3. Wähle den gewünschten Storage-Driver (z. B. *S3 / R2 / MinIO*), vergib einen aussagekräftigen Anzeigenamen (z. B. *Vereins-Archiv Hetzner*) und trage Endpoint, Bucket und Zugangsdaten ein.
4. Klicke auf **Verbindung testen**, um die Erreichbarkeit vorab zu prüfen.
5. Entscheide, ob der neue Node direkt als **Standard-Upload-Ziel** aktiv werden soll oder zunächst passiv als zusätzlicher Pool bereitsteht.
6. Speichere den Node. Zugangsdaten werden im Driver verschlüsselt gespeichert und danach nie wieder im Klartext angezeigt.

## 3. Einzelne Dateien oder ganze Datensätze verschieben

Du musst nicht immer den gesamten Speicher umziehen. Um beispielsweise ein großes Spielvideo aus der letzten Saison vom schnellen System-Speicher in deinen eigenen Archiv-Bucket auszulagern:

1. Suche im Abschnitt **Objekt-Standorte & feingranulare Migration** nach Dateiname, Plugin oder Datensatz.
2. Markiere einzelne Dateien per Checkbox – oder klicke bei einem mehrteiligen Datensatz (z. B. Video + Vorschaubild) auf **Datensatz wählen**, um alle zugehörigen Dateien gemeinsam zu markieren.
3. Klicke auf **Auswahl auf Pool verschieben**.
4. Wähle den Ziel-Pool aus. Die Live-Vorschau zeigt sofort, um wie viele Megabyte dein System-Kontingent entlastet (System → BYO) oder zusätzlich belegt (BYO → System) wird.
5. Starte die Migration. Die Dateien werden verifiziert kopiert, die Datenbank-Standorte atomar umgeschaltet und die Quellobjekte erst nach Ablauf der gewählten Schutzfrist gelöscht.

## 4. Unterkontingente für Kind-Spaces (Space-Admins)

Im **Space-Speicher** können Space-Admins für direkt untergeordnete Spaces (z. B. Abteilungen, Teams oder Units) optionale Obergrenzen festlegen:

- **Eltern-Pool:** Der Kind-Space teilt sich den übergeordneten Pool ohne eigene Obergrenze.
- **Eigenes Limit:** Feste Obergrenze in MB oder GB inklusive einstellbarer Soft-Limit-Warnschwelle (50–99 %).
- **Gesperrt (0 MB):** Blockiert neue Uploads im System-Pool des Kind-Spaces; bestehende Dateien bleiben les- und löschbar.

## 5. Schreibschutz bei archivierten oder gesperrten Spaces

Ist ein Space **archiviert** (`ARCHIVED`) oder wegen eines laufenden Umzugs **gesperrt** (`LOCKED`), zeigt das Panel oben einen deutlichen Hinweisbanner. Alle Schreibaktionen (Node anlegen/löschen, Migrationen, Limit-Änderungen) sind in diesem Zustand sicher deaktiviert.

## Häufige Fragen (FAQ)

- **Kann ich einen BYO-Node anbinden, obwohl mein System-Limit bei 0 MB liegt?**  
  Ja. Eigene BYO-Nodes umgehen das zentrale System-Kontingent und können sofort für Uploads aktiviert werden.
- **Warum kann ich einen BYO-Node nicht löschen?**  
  Ein BYO-Node kann erst entfernt werden, wenn er nicht mehr das aktive Standard-Upload-Ziel ist **und** keine registrierten Objekte mehr darauf liegen. Verschiebe vorhandene Objekte zuvor im Objekt-Explorer auf einen anderen Pool.
- **Wird mein System-Limit sofort frei, wenn ich ein Video auf meinen BYO-Pool verschiebe?**  
  Ja. Sobald die verifizierte Einzel-Migration abgeschlossen ist, korrigiert `storage` den belegten System-Verbrauch im Core unmittelbar nach unten.
