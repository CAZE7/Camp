# Auditierbare Content- und Traffic-Strategie — 12V-Planer

**Stand: 10.12.2026 · Version 1.0 · Grundlage: Code-Audit (`lib/seo/`, 45 Seiten), Marktdaten 2026, Search-Console-Daten (zu erheben)**

---

# (a) Executive Summary

- **Ausgangslage:** 45 indexierbare Seiten, 34 von 39 Suchintentionen abgedeckt, 0 Waisenseiten, Ø 14,9 interne Verweise, vollständiges Schema, `llms.txt`, KI-Crawler erlaubt. Die technische Basis ist überdurchschnittlich — sie ist **nicht** der Engpass.
- **Der Engpass ist die Nachfrage:** Die Kern-Queries (Kabelquerschnitt, Spannungsabfall, Batterie, Ladebooster) umfassen in Deutschland grob **3.000–6.000 Suchen/Monat**. Platz 1 auf allen bringt ~900–1.800 Besucher. Mehr Seiten im gleichen Thema erzeugen +10–20 %, nicht +10×.
- **Zweiter Engpass:** Rechenergebnisse werden **clientseitig** gerendert (`CalculatorRenderer`) und sind für KI-Crawler unsichtbar — der zitierfähige Satz fehlt im HTML.
- **Dritter Engpass:** Keine Monetarisierung, keine E-Mail-Erfassung, kein Autor (E-A-T), keine externe Existenz (`sameAs` = GitHub-Repo + leerer Reddit-Account).
- **Strategische Konsequenz:** Diese Strategie setzt **keine** Verbraucher-Zahlungsbereitschaft voraus (in DE zahlen 5 % für KI-Kaufberatung, 11 % für Online-News). Monetarisiert wird über **Affiliate (Trust geliehen), E-Mail-Liste (Asset) und Portfolio-Wirkung** — nicht über Paywall oder PDF-Verkauf.
- **Realistische Zielgröße:** +40 % Sitzungen in 90 Tagen, 2× in 180 Tagen, 3× in 365 Tagen gegenüber Baseline — bei ~50–150 €/Monat Affiliate-Ertrag im ersten Jahr. Wer mehr braucht, braucht ein anderes Thema, nicht mehr Content.
- **Ethik-Kern:** Jede Zahl mit Quelle und Datum, jede KI-Beteiligung offengelegt, jede Grenze benannt, kein Test behauptet, den es nicht gab.

---

# (b) Auditierbare Strategie-Artefakte

## 1. Kontext und Ziele

### 1.1 Website

| Feld       | Stand                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------- |
| Domain     | 12v-planer.de (früher elektroplaner-camper.de)                                              |
| Thema      | Camper-Elektrik: 12-V-Planung, Batterie, Solar, Sicherungen, Heizlast                       |
| Technik    | Next.js 16, statischer Export, TypeScript strict, React Flow, lokal im Browser (kein Konto) |
| Kern-Asset | `lib/electrical.ts` (923 Zeilen), `lib/vde-standards.ts` (494 Zeilen) — echte Rechenkerne   |
| SEO-System | Inventar → Sitemap, Opportunities → Coverage, Export-Audit, IndexNow, `llms.txt`            |

### 1.2 Zielgruppen (drei, nicht eine)

| Segment                                   | Absicht                                     | Bedarf                            |
| ----------------------------------------- | ------------------------------------------- | --------------------------------- |
| **Selbstausbauer** (Van/T6/Sprinter)      | plant neu, kauft Teile                      | Plan, Querschnitt, Stückliste     |
| **Bestandsbesitzer** (1,9 Mio. Fahrzeuge) | rüstet nach, tauscht AGM→LiFePO4, repariert | Diagnose, Umbau-Anleitung, Kosten |
| **Einsteiger**                            | orientiert sich, Angst vor Fehlern          | Fehlervermeidung, Zulassung       |

**Marktdaten:** Neuzulassungen Jan–Okt 2026: 77.839 (−7,6 %), Reisemobile −8,1 %; Bestand 1,9 Mio.; 56 Mio. Übernachtungen auf Campingplätzen 2025. → **Der Neukauf schrumpft, der Bestand wächst.** Segment 2 ist das Wachstumssegment.

### 1.3 Messbare Ziele (Baseline-relativ, weil Ist-Traffic unbekannt)

| Ziel                   | Definition                                    | 90 Tage                | 180 Tage    | 365 Tage    |
| ---------------------- | --------------------------------------------- | ---------------------- | ----------- | ----------- |
| Sitzungen              | GSC-Klicks + Analytics, Monatssumme           | **+40 %** vs. Baseline | **×2**      | **×3**      |
| Indexierte Seiten      | Sitemap-Einträge, geprüft                     | 45 → 52                | 65          | 85          |
| Abgedeckte Intentionen | `coverage.ts`, Status „abgedeckt"             | 34 → 39 von 39         | 48 von 48   | 60 von 60   |
| Werkzeug-Abschlussrate | Planer/Rechner: gestartet → Ergebnis          | ≥ 25 %                 | ≥ 30 %      | ≥ 35 %      |
| E-Mail-Opt-in          | DOI bestätigt / Sitzungen                     | ≥ 0,8 %                | ≥ 1,5 %     | ≥ 2,0 %     |
| Affiliate-Klickrate    | Klicks / Sitzungen auf monetarisierten Seiten | ≥ 2 %                  | ≥ 3 %       | ≥ 4 %       |
| KI-Zitierfähigkeit     | Seiten mit statischem Rechenbeispiel          | 100 % der Rechner      | + 20 Seiten | + 40 Seiten |

**Wichtig:** Es gibt **kein** Umsatzziel aus Produktverkäufen an Verbraucher. Diese Annahme ist durch Marktdaten widerlegt (5 % Zahlungsbereitschaft) und wird nicht als Ziel formuliert.

### 1.4 Ethik-Leitlinien (verbindlich)

| Regel                          | Umsetzung                                                                                                                  | Prüfung                                             |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Keine irreführenden Aussagen   | Keine „Testsieger", keine erfundenen Erfahrungen, keine Heilversprechen                                                    | Vier-Augen-Review, Stichprobe monatlich             |
| Keine Täuschung über Herkunft  | Keine bezahlten Platzierungen als redaktionell getarnt                                                                     | Affiliate-Kennzeichnung auf jeder Seite mit Links   |
| **KI-Transparenz**             | Sichtbarer Satz pro Seite: _„Recherche und Text mit KI-Unterstützung erstellt; fachlich geprüft am [Datum] von [Person]."_ | Eigene Seite `/ki-transparenz/`, verlinkt im Footer |
| Quellenpflicht                 | Jede Zahl: Quelle + Stand-Datum. Ohne Quelle keine Zahl.                                                                   | Prüfregel im Export-Audit                           |
| Grenzen sichtbar               | Jede Rechnerseite nennt, was sie **nicht** leistet (keine Prüfung durch Elektrofachkraft, keine Normgarantie)              | Bestandteil jeder Rechner-Seite                     |
| Keine Datensammlung ohne Zweck | Keine Lead-Weitergabe, kein Tracking ohne Einwilligung                                                                     | Datenschutzerklärung, DOI-Protokoll                 |
| Keine VDE-Erfindung            | Normaussagen nur aus `lib/vde-standards.ts`, nie aus dem Sprachmodell                                                      | Technisches Review                                  |
| Korrekturpflicht               | Fehler werden korrigiert und im Änderungslog genannt, nicht stillschweigend                                                | Änderungslog pro Seite                              |

---

## 2. Audit und Optimierung

### 2.1 Bewertungsmethode (nachvollziehbar)

Jede Seite wird auf **fünf Kriterien** mit je 0–4 Punkten bewertet (max. 20):

| Kriterium           | Frage                                                              | Datenquelle                      |
| ------------------- | ------------------------------------------------------------------ | -------------------------------- |
| **Nachfrage**       | Gibt es Suchvolumen für die Ziel-Query?                            | GSC-Impressionen, Keyword-Planer |
| **Intent-Treffer**  | Beantwortet die Seite die Absicht in den ersten 2 Absätzen?        | Manuelle Prüfung                 |
| **E-A-T**           | Autor, Quellen, Datum, Grenzen vorhanden?                          | Seitenprüfung                    |
| **Zitierfähigkeit** | Stehen Zahlen/Ergebnisse im HTML (ohne JS)?                        | Export-Audit, `curl`             |
| **Monetarisierung** | Gibt es einen legitimen nächsten Schritt (Affiliate, Tool, Liste)? | Seitenprüfung                    |

**Auditierbarkeit:** Ergebnisse werden als CSV exportiert (`scripts/seo/report.ts`) und mit Datum versioniert. Jede Bewertung nennt Datenquelle und Prüfer.

### 2.2 Bewertung der 12 wichtigsten Seiten (Ist-Stand)

| Seite                                    | Nachfrage | Intent | E-A-T | Zitierf. | Monetar. | **Σ**  | Hauptlücke                                    |
| ---------------------------------------- | --------- | ------ | ----- | -------- | -------- | ------ | --------------------------------------------- |
| `/camper-elektrik/ladebooster/`          | 4         | 4      | 2     | 3        | **0**    | **13** | keine Affiliate-Links, kein Autor             |
| `/camper-elektrik/kabelquerschnitt/`     | 4         | 4      | 2     | 2        | **0**    | **12** | Ergebnisse nur clientseitig                   |
| `/rechner/batteriekapazitaet/`           | 3         | 4      | 2     | 2        | **0**    | **11** | kein Opt-in, kein statisches Beispiel         |
| `/camper-elektrik/sicherungen/`          | 3         | 4      | 2     | 3        | 0        | **12** | keine Monetarisierung                         |
| `/rechner/spannungsabfall-12v/`          | 3         | 4      | 2     | 2        | 0        | **11** | kein statisches Beispiel                      |
| `/camper-elektrik/schaltplan-programme/` | 2         | 4      | 2     | 3        | 0        | **11** | zu dünn für Wettbewerber-Queries              |
| `/camper-elektrik/solar/`                | 3         | 3      | 2     | 3        | 0        | **11** | keine Panel-Affiliate-Links                   |
| `/wohnmobilzulassung/`                   | 3         | 4      | 2     | 3        | 0        | **12** | Vertrauensseite ohne Autor                    |
| `/camper-elektrik/fehler/`               | 3         | 4      | 2     | 3        | 0        | **12** | keine Verlinkung zu Produkten                 |
| `/camper-elektrik/lifepo4/`              | 3         | 4      | 2     | 3        | 0        | **12** | kein Umstiegs-Angebot                         |
| `/planer/`                               | 4         | 4      | 2     | **0**    | 0        | **10** | Canvas nicht lesbar, kein Export, kein Opt-in |
| `/beispiele/`                            | 2         | 3      | 2     | 3        | 0        | **10** | statisch, kein Build-Journal                  |

**Muster:** Intent ist stark (Ø 3,8), **Monetarisierung ist überall 0**, E-A-T überall 2, Zitierfähigkeit bei Rechnern schwach.

### 2.3 Priorisierung: 6 Seiten zuerst

| #   | Seite                                    | Maßnahme                                                                                                  | Aufwand | Erwartete Wirkung                  |
| --- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------- |
| 1   | `/camper-elektrik/ladebooster/`          | Affiliate-Blöcke (Amazon, Fritz Berger 5 %, Reimo) + Vergleichstabelle mit Stand-Datum + Kurzantwort oben | 1 Tag   | direkt Umsatz, höchste Kaufabsicht |
| 2   | `/camper-elektrik/kabelquerschnitt/`     | 20 vorgerechnete Zeilen als statische Tabelle ins HTML                                                    | 1 Tag   | KI-Zitierbarkeit, Featured Snippet |
| 3   | `/rechner/batteriekapazitaet/`           | statisches Beispiel + „Ergebnis per E-Mail" (DOI)                                                         | 1 Tag   | Liste startet                      |
| 4   | `/rechner/spannungsabfall-12v/`          | statisches Beispiel + Querverweis Kabelquerschnitt                                                        | 0,5 Tag | Zitierfähigkeit                    |
| 5   | `/camper-elektrik/schaltplan-programme/` | aufteilen in 3 Seiten (VoltPlan-Alternative, OCIP, Vergleich)                                             | 2 Tage  | Wettbewerber-Traffic               |
| 6   | Alle Seiten                              | Autor + `Person`-Schema + „Zuletzt geprüft" + Kurzantwort je H2                                           | 2 Tage  | E-A-T, Snippet-Fähigkeit           |

**Summe Phase 1: ~7,5 Arbeitstage.**

---

## 3. Themen- und Richtungsplan (8 neue Themen)

Alle Themen erfüllen drei Kriterien: (1) echte Nutzerabsicht, (2) im Camper-Kontext, (3) mit dem vorhandenen Rechenkern oder klarer Quellenlage machbar.

| #   | Thema                                  | Ziel-Keywords                                                     | Intent               | Format                                    | Qualitätsmaßstab                                                      |
| --- | -------------------------------------- | ----------------------------------------------------------------- | -------------------- | ----------------------------------------- | --------------------------------------------------------------------- |
| 1   | **AGM→LiFePO4 umrüsten**               | „agm auf lifepo4 umrüsten camper", „ladebooster lifepo4 nötig"    | transactional        | Ratgeber + Umbau-Checkliste + Rechner     | 6 Schritte, Teileliste, Kosten, 3 Quellen, Warnhinweise Lichtmaschine |
| 2   | **Fehlersuche: Sicherung fliegt raus** | „sicherung fliegt raus camper", „camper strom funktioniert nicht" | problemlösend        | Diagnose-Flow (Entscheidungsbaum) + FAQ   | 8 Ursachen, je 1 Prüfschritt, Messwerte                               |
| 3   | **Batterie wird nicht geladen**        | „wohnmobil batterie wird nicht geladen"                           | problemlösend        | Diagnose + Messwerttabelle                | 5 Ursachen, Ladespannungen als Tabelle                                |
| 4   | **Camper-Elektrik Kosten**             | „camper elektrik kosten", „wohnmobil elektrik nachrüsten kosten"  | commercial           | Kostenrechner + 3 Beispielkonfigurationen | Preisspannen mit Stand-Datum, Quellenangabe                           |
| 5   | **VW T6 Elektrik**                     | „elektrik vw t6 ausbau" (bereits als Lücke markiert)              | planend              | Fahrzeug-Steckbrief + Planer-Vorlage      | Fahrzeugspezifische Werte, keine Verallgemeinerung                    |
| 6   | **LiFePO4 im Winter**                  | „lifepo4 winter camper", „lithium batterie kälte laden"           | problemlösend        | Ratgeber + Temperaturtabelle              | Ladegrenzen je Chemie, Quellen, keine Pauschalaussage                 |
| 7   | **Solar nachrüsten (Bestand)**         | „solar nachrüsten wohnmobil", „solaranlage camper nachrüsten"     | transactional        | Anleitung + Dachbelegungs-Rechner         | 4 Dachtypen, Kabelweg, Regler-Dimensionierung                         |
| 8   | **Landstrom auf dem Campingplatz**     | „landstrom campingplatz wieviel ampere", „cee stecker camping"    | informierend/planend | Tabelle + Sicherheits-FAQ                 | Absicherung je Land, FI-Hinweis, Grenzen                              |

### 3.1 Schnell produzierbare, prüfbare Ideen (KI + Mensch)

| Idee                                | KI-Anteil                             | Menschlicher Anteil                         | Prüfbar durch                      |
| ----------------------------------- | ------------------------------------- | ------------------------------------------- | ---------------------------------- |
| 20 vorgerechnete Querschnittszeilen | Zahlen aus `electrical.ts` generieren | Plausibilisierung 3 Stichproben von Hand    | Nachrechnen mit Formel im Dokument |
| Diagnose-Bäume (Fehlersuche)        | Struktur + Formulierungen             | Technische Reihenfolge, Sicherheitshinweise | Gegenprüfung an VDE-Grundlagen     |
| Kostenbeispiele                     | Textentwurf                           | Recherche echte Marktpreise + Datum         | Quellenlinks im Dokument           |
| Fahrzeug-Steckbriefe                | Struktur                              | Werte aus Fahrzeugdatenbank/Hersteller      | Quellenangabe pro Wert             |
| FAQ-Blöcke                          | Formulierung                          | Antworten fachlich prüfen                   | Jede Antwort auf Belegstelle       |

**Regel:** KI erzeugt **Struktur und Sprache**, nie **Normwerte, Preise oder Messwerte**. Diese kommen ausschließlich aus `lib/`, aus Quellen mit Datum oder aus eigener Messung.

---

## 4. Content-Prozess und Freigabe

### 4.1 Workflow (7 Schritte)

```
1. BEDARF      → Query aus GSC/`opportunities.ts`, Intent + Volumen dokumentiert
2. GLIEDERUNG  → H2-Struktur, jede H2 mit Kurzantwort (1–2 Sätze)
3. ENTWURF     → KI-gestützt, mit Quellen-Platzhaltern
4. FAKTENCHECK → jede Zahl: Quelle + Datum; Normwerte nur aus lib/vde-standards.ts
5. REVIEW      → Vier-Augen: Technik, Sprache, Ethik (Checkliste unten)
6. PUBLIKATION → Inventar + Opportunities + llms.txt aktualisieren, Export-Audit
7. NACHHALTEN  → „Zuletzt geprüft"-Datum, Quartals-Review, Korrekturlog
```

### 4.2 Freigabe-Checkliste (jede Seite, jedes Mal)

- [ ] Ziel-Query und Intent im Dokumentkopf
- [ ] Erste 2 Absätze beantworten die Query direkt
- [ ] Jede Zahl hat Quelle + Stand-Datum
- [ ] Normaussagen nur aus `lib/vde-standards.ts`, keine KI-Erfindung
- [ ] Grenzen der Seite benannt (was sie nicht leistet)
- [ ] KI-Hinweis vorhanden, wenn Text KI-gestützt entstand
- [ ] Affiliate-Links gekennzeichnet + `rel="sponsored"`
- [ ] Interne Verweise: mind. 3 eingehend, 3 ausgehend
- [ ] Schema geprüft (`jsonLd`-Test grün)
- [ ] Export-Audit grün (`npm run seo:audit`)
- [ ] `npm run check` grün
- [ ] „Zuletzt geprüft"-Datum gesetzt
- [ ] `llms.txt` und Sitemap aktualisiert

### 4.3 Acht-Wochen-Redaktionsplan

| Woche | Fokus             | Deliverables                                                            | Prüfpunkt                      |
| ----- | ----------------- | ----------------------------------------------------------------------- | ------------------------------ |
| **1** | Audit abschließen | Baseline aus GSC/Plausible, 45 Seiten bewertet, 6 Prioritäten bestätigt | CSV mit Datum                  |
| **2** | Phase 1, Teil A   | Ladebooster monetarisiert, statische Tabellen für 2 Rechner             | Audit grün, Affiliate klickbar |
| **3** | Phase 1, Teil B   | Autor + `Person`-Schema, Kurzantworten, „Zuletzt geprüft", Opt-in live  | E-A-T-Signale prüfbar          |
| **4** | Content 1+2       | „AGM→LiFePO4", „Sicherung fliegt raus"                                  | Checkliste vollständig         |
| **5** | Content 3+4       | „Batterie lädt nicht", „Elektrik Kosten"                                | Quellen + Datum                |
| **6** | Content 5+6       | „VW T6", „LiFePO4 Winter"                                               | Fahrzeugdaten belegt           |
| **7** | Content 7+8       | „Solar nachrüsten", „Landstrom"                                         | 8 Themen live                  |
| **8** | Auswertung        | Vergleich Baseline vs. Woche 8, Entscheidung Phase 3                    | Report + Entscheidung          |

---

## 5. Traffic und Sichtbarkeit

### 5.1 On-Page

- Titel: Query + Nutzen, ≤ 60 Zeichen, je Seite eindeutig (Prüfregel `titel-doppelt` aktiv)
- Kurzantwort nach jeder H2 (Snippet- und KI-Extraktion)
- Tabellen statt Prosa, wo Zahlen verglichen werden
- Ein Ziel pro Seite, ein nächster Schritt

### 5.2 Technisches SEO (Checkliste)

- [ ] Statischer Export liefert Inhalt ohne JS (bereits geprüft, 28/28)
- [ ] Canonical je Seite korrekt, kein doppelter Inhalt
- [ ] Sitemap enthält genau die indexierbaren Seiten
- [ ] `robots.txt` blockiert nur RSC-Nutzlast, **nicht** KI-Crawler
- [ ] `llms.txt` aktuell und im Footer verlinkt
- [ ] JSON-LD valide, nur sichtbare Aussagen
- [ ] Core Web Vitals: LCP < 2,5 s, INP < 200 ms, CLS < 0,1 (Feld- und Labordaten)
- [ ] Bilder: Alt-Text, `width/height`, moderne Formate
- [ ] Interne Links: 0 Waisen, Tiefe ≤ 3
- [ ] 404-Seite vorhanden, keine Weiterleitungsketten
- [ ] IndexNow nach jeder Publikation
- [ ] Mobile: Tap-Targets, kein horizontales Scrollen

### 5.3 Off-Page (realistisch, ohne Spam)

| Maßnahme                                                      | Ziel                    | Aufwand |
| ------------------------------------------------------------- | ----------------------- | ------- |
| 5 Foren-/Reddit-Beiträge mit echtem Mehrwert (kein Link-Spam) | 5 Erwähnungen           | 5 × 1 h |
| 2 Gastbeiträge auf Camping-Blogs                              | 2 Links                 | 2 × 4 h |
| 3 Videos (Bildschirmaufnahme Planer)                          | Sichtbarkeit + `sameAs` | 3 × 3 h |
| 2 Verzeichnisse (Camping-/Vanlife-Portale)                    | 2 Nennungen             | 2 h     |
| Rechner als Werkzeug in Foren beantworten                     | organische Empfehlung   | laufend |

**Keine gekauften Links, keine Linktausch-Netzwerke, keine Gastbeiträge gegen Geld ohne Kennzeichnung.**

### 5.4 Metriken und Dashboard

| Kennzahl                              | Quelle                            | Rhythmus    | Auditierbar durch         |
| ------------------------------------- | --------------------------------- | ----------- | ------------------------- |
| Impressionen, Klicks, CTR, Ø Position | Search Console                    | wöchentlich | Export-CSV, datumskodiert |
| Sitzungen, Verweildauer, Absprung     | Plausible/Analytics               | wöchentlich | Rohdatenexport            |
| Werkzeug-Abschlussrate                | eigenes Event                     | wöchentlich | Event-Log                 |
| E-Mail-Opt-ins (DOI bestätigt)        | Mailprovider                      | wöchentlich | DOI-Protokoll             |
| Affiliate-Klicks / Sales              | Netzwerk-Dashboard                | monatlich   | Netzwerk-Report           |
| Indexierte Seiten / Fehler            | GSC-Abdeckung                     | monatlich   | Bericht                   |
| KI-Zitierungen (Stichprobe)           | 10 Prompts, 4 KI-Systeme, manuell | monatlich   | Protokoll mit Datum       |

**Dashboard-Regel:** Jede Zahl im Bericht nennt Quelle, Zeitraum und Abrufdatum. Zahlen ohne Quelle erscheinen nicht.

---

## 6. Meilensteine und MVP

### 6.1 MVP-Definition (bewusst klein)

**MVP = der Nachweis, dass eine Seite mit statischen Rechenbeispielen + Affiliate + Opt-in mehr messbaren Wert erzeugt als heute.**

Kein Produktverkauf, keine Paywall, keine neue Domain, kein Redesign.

### 6.2 Phasen

| Phase                       | Zeitraum  | Inhalt                                                                         | Fertig, wenn                                       |
| --------------------------- | --------- | ------------------------------------------------------------------------------ | -------------------------------------------------- |
| **1 — Audit + 2 Seiten**    | Woche 1–3 | Baseline; Ladebooster monetarisiert; Kabelquerschnitt statisch; Autor + Opt-in | `seo:audit` grün, Opt-in zählt, Affiliate klickbar |
| **2 — 4 neue Themenseiten** | Woche 4–7 | AGM→LiFePO4, Sicherung, Batterie lädt nicht, Kosten                            | 4 Seiten nach Checkliste, 39/39 Intentionen        |
| **3 — Ausbau**              | Woche 8+  | 4 weitere Themen, Wettbewerber-Seiten, Off-Page, Quartals-Review               | 2× Baseline-Sitzungen nach 6 Monaten               |

---

# (c) MVP-Plan mit 2- und 4-Wochen-Meilenstein

## Meilenstein 1 — Tag 14

| #   | Deliverable                      | Definition of Done                                                                      |
| --- | -------------------------------- | --------------------------------------------------------------------------------------- |
| 1   | **Baseline-Report**              | GSC + Analytics als CSV, Zeitraum 90 Tage, Datum im Dateinamen                          |
| 2   | **Audit-Tabelle**                | 45 Seiten × 5 Kriterien, Punkte + Prüfer + Datum                                        |
| 3   | **Ladebooster monetarisiert**    | 2 Affiliate-Blöcke, Kennzeichnung, `rel="sponsored"`, Vergleichstabelle mit Stand-Datum |
| 4   | **Kabelquerschnitt zitierfähig** | 20 Zeilen statisch im HTML, ohne JS lesbar (per `curl` geprüft)                         |
| 5   | **Opt-in live**                  | Feld „Ergebnis per E-Mail", DOI, Protokoll gespeichert, Datenschutzhinweis              |
| 6   | **Autor + Schema**               | `Person`-Knoten, Autorenseite, `dateModified` je Seite                                  |
| 7   | **KI-Transparenz**               | `/ki-transparenz/` live, Footer-Link, Hinweis auf jeder KI-gestützten Seite             |

**Erfolgskriterium Tag 14:** Alle sieben Punkte live, `npm run check` und `npm run seo:audit` grün, erste Opt-ins messbar.

## Meilenstein 2 — Tag 28

| #   | Deliverable                               | Definition of Done                                                                                   |
| --- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 1   | **4 neue Themenseiten**                   | AGM→LiFePO4, Sicherung fliegt raus, Batterie lädt nicht, Elektrik-Kosten — je Checkliste vollständig |
| 2   | **Inventar + Opportunities aktualisiert** | 39/39 Intentionen abgedeckt, Export-Audit grün                                                       |
| 3   | **Interne Verlinkung**                    | Jede neue Seite ≥ 3 eingehende Verweise, Tiefe ≤ 2                                                   |
| 4   | **Wettbewerber-Seite**                    | „VoltPlan Alternative" live, mit echter Vergleichstabelle                                            |
| 5   | **Erste Auswertung**                      | Vergleich Baseline vs. Tag 28: Impressionen, Klicks, Opt-ins, Affiliate-Klicks                       |
| 6   | **Entscheidungsvorlage**                  | Go/No-Go für Phase 3 mit drei Kriterien (siehe unten)                                                |

**Erfolgskriterium Tag 28:**

- ≥ 39/39 Intentionen abgedeckt
- ≥ 25 Opt-ins **oder** ≥ 1,5 % Opt-in-Rate bei ≥ 1.500 Sitzungen
- ≥ 40 Affiliate-Klicks
- Mindestens eine neue Seite mit Impressionen in GSC

**Wenn zwei der drei Kriterien verfehlt werden:** nicht weiterbauen, sondern Positionierung und Intent-Treffer der bestehenden Seiten prüfen. Contentmenge ist nicht die Lösung.

---

## 7. Roadmap (Bullet-Form, für den Projektordner)

**Audit**

- Baseline-CSV (GSC, Analytics, 90 Tage)
- 45-Seiten-Bewertung (5 Kriterien × 0–4 Punkte, Prüfer + Datum)
- Lückenliste aus `coverage.ts`

**Themen (Phase 2, 4 Seiten)**

- AGM→LiFePO4 · „sicherung fliegt raus" · „batterie lädt nicht" · „camper elektrik kosten"
- Phase 3 (4 Seiten): VW T6 · LiFePO4 Winter · Solar nachrüsten · Landstrom

**Redaktionskalender**

- W1 Audit · W2 Monetarisierung + statische Tabellen · W3 Autor/Opt-in/Transparenz · W4–W7 je 1–2 Seiten · W8 Auswertung

**Technisches SEO**

- Statischer Inhalt, Canonical, Sitemap, Robots (KI erlaubt), `llms.txt`, JSON-LD, CWV, interne Links, 404, IndexNow, Mobile

**Metriken**

- Wöchentlich: Impressionen, Klicks, CTR, Sitzungen, Abschlussrate, Opt-ins, Affiliate-Klicks
- Monatlich: indexierte Seiten, KI-Zitierungen (10 Prompts), Fehlerquote, Korrekturlog

**Ethik**

- Keine Zahl ohne Quelle · KI-Hinweis sichtbar · Grenzen je Seite · keine erfundenen Tests · Korrekturlog öffentlich
