# Challenge: „1000 Betriebe per KI/Script nach Angeboten fragen“

**Strenge Prüfung + verbesserte, legale Version | Stand: 10.12.2026**

> **Kernidee ist gut:** Echte Marktpreise statt Bauchgefühl. **Umsetzung „1000 Betriebe per Script fragen“ ist in DE illegal, praktisch unmöglich und zerstört Vertrauen.** Hier die harte Prüfung + die rettbare Version.

---

## 1) Die Idee (wie vorgeschlagen)

„Mit echten Marktpreisen rechnen und per KI/Script 1000 Betriebe nach Angeboten fragen, um wirklich sagen zu können, was fair und günstig ist.“

## 2) Strenge Challenge (5 harte Stopps)

### ⛔ Stopp 1 — Rechtlich: Fake-Anfragen = Täuschung (UWG + DSGVO)

- **UWG § 7:** Telefon-/Kontakt-Werbung braucht Einwilligung. B2C: vorherige ausdrückliche Einwilligung. B2B: zumindest mutmaßliche Einwilligung mit **konkretem sachlichem Interesse** — „allgemeines Interesse“ reicht nicht [5](https://www.az-datenschutz.de/allgemein/telefonwerbung-was-uwg-und-dsgvo-verlangen/). Fake-Anfragen mit erfundener Identität erfüllen das nicht.
- **Täuschung:** Wer sich als Kunde ausgibt, um Preise zu locken, täuscht über Identität + Zweck. Das ist unlauter Wettbewerb, im Extremfall Betrug (§ 263 StGB: Täuschung → Irrtum → Vermögensverfügung → Schaden). Bundesnetzagentur: Bußgeld bis **300.000 €** (§ 20 UWG) [1](https://www.ratgeberrecht.eu/aktuell/unerlaubte-telefonwerbung/).
- **DSGVO:** Kontaktdaten verarbeiten ohne Rechtsgrundlage + ohne Transparenz = Verstoß. Bußgeld bis **20 Mio. € / 4 %** [1](https://www.ratgeberrecht.eu/aktuell/unerlaubte-telefonwerbung/). EDSA-Leitlinien 03/2026: „Öffentlich heißt nicht einwilligt“ — Scraping/Kontakt braucht berechtigtes Interesse + Schutzmaßnahmen + Opt-out [2](https://www.dastra.eu/de/resources/white-papers/dastraeuderesourceswhite-papersweb-scraping-dsgvo-leitfaden/61621).
- **Folge:** Abmahnung, Unterlassung, Schadensersatz, Reputationsschaden. Ein einziger Handwerker, der das merkt (und Handwerker reden), killt deine Trust-Marke.

### ⛔ Stopp 2 — Praktisch: 1000 echte Angebote solo = unmöglich

- **Finden:** 1000 SHK-Betriebe mit Kontakt, Region, Spezialisierung finden = Tage Arbeit.
- **Anfragen:** Cold Outreach Response Rate B2B: 5–10 % bei ehrlicher Anfrage, <2 % bei Fake (wird schnell als Fake erkannt: keine Baustelle, keine Vor-Ort-Besichtigung, keine echten Daten).
- **Vor-Ort-Pflicht:** Verbraucherzentrale + alle Ratgeber sagen: „Zählerschrank, Aufstellort, Leitungswege lassen sich am Telefon nicht beurteilen“ [3](https://solar.red/waermepumpen-angebote-vergleichen/). Echte Angebote brauchen Besichtigung. Script-Angebote ohne Besichtigung sind **nicht vergleichbar** — sie sind Fantasiepreise.
- **Nachfassen + Vergleichen:** Selbst bei 100 Antworten: unterschiedliche Häuser, unterschiedliche Leistungen (Heizkörper-Tausch nur in 11 % enthalten [1](https://www.verbraucherzentrale-rlp.de/sites/default/files/2025-06/250605_vz-rlp_auswertung_wp_angebote.pdf)), unterschiedliche Kategorien. Ohne Standardisierung = Datenmüll.
- **Zeit:** 1000 Anfragen + Nachfassen + Auswerten = 4–6 Wochen Vollzeit solo. Runway weg, kein Produkt.

### ⛔ Stopp 3 — Datenqualität: 1000 Fake-Angebote = schlechtere Daten als 160 echte

- Verbraucherzentrale hat **160 Angebote** mit Kategorien + Qualitätsfilter (hydraulischer Abgleich, Fundament, Elektro, Montage) ausgewertet — Median 34.898 €, Spanne 21.099–54.168 € [2](https://verbraucherzentrale-rlp.de/media/34390/download?inline=). Das ist **harte Arbeit**, nicht Script.
- 1000 Script-Anfragen ohne Hausdaten (Baujahr, Fläche, Verbrauch, Heizkörper, Personen) = Äpfel + Birnen. Median daraus = falsch. Nutzer merkt: „Dein Rechner sagt 28k, mein Angebot ist 38k — aber mein Haus ist anders.“ Trust weg.
- **Befund:** „Vollständige Angebote sind teurer, nicht billiger“ — wer Positionen weglässt, wirkt günstig [5](https://reduco.ai/blog/heizung/waermepumpe-komplettpaket-preis). Fake-Angebote lassen genau diese Positionen weg.

### ⛔ Stopp 4 — Trust: Das Gegenteil deines Ziels

Dein Ziel: „schnell Vertrauen aufbauen“. Fake-Anfragen sind das Gegenteil. Sobald Handwerker/Foren/Reddit das riechen („Da fragt immer derselbe Fake-Kunde“), bist du verbrannt. In Energie/Handwerk ist Vertrauen alles — einmal Fake, immer Fake.

### ⛔ Stopp 5 — Scraping/Script: Auch „nur Daten sammeln“ ist riskant

- Öffentlich zugängliche Daten zu sammeln ist nicht pauschal verboten [1](https://kodrana.com/de/blog/ist-web-scraping-legal/), aber: DSGVO (personenbezug), Urheberrecht, Datenbankschutz (§§ 87a ff. UrhG: keine Entnahme wesentlicher Teile), AGB-Verbote, robots.txt/ai.txt, EDSA-Bedingungen [2](https://www.dastra.eu/de/resources/white-papers/dastraeuderesourceswhite-papersweb-scraping-dsgvo-leitfaden/61621).
- Massenhafte automatisierte Anfragen (nicht nur Lesen, sondern Schreiben) = Spam + AGB-Verstoß + mögliche Computersabotage (§ 303b StGB) bei Beeinträchtigung.
- **Fazit:** Script zum _Fragen_ = nein. Script zum _Lesen_ (nur Fakten, respektvoll, mit Opt-out) = evtl., aber nicht dein Hebel.

**Gesamt-Urteil:** Idee in dieser Form = **KILL**. Kern („echte Marktpreise“) = **RETTEN** und legal neu bauen.

---

## 3) Verbesserte Idee: „Echte Marktpreise, legal“ (V4)

### Prinzip: KI fragt nicht. KI parst. Menschen liefern echte Angebote.

Statt 1000 Fake-Anfragen → **1000 echte Angebote aus 3 legalen Quellen**, KI als Parser + Vergleicher.

| Quelle                             | Was                                                                                                                                                                 | Legal?                                                                     | Aufwand                         |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------- |
| **A. Bestehende Datensätze**       | Verbraucherzentrale RLP: 160 + 160 Angebote (Median 34.898 €, je kW 4.098 €, Positionen mit Median/Spanne) [4](https://contracting.green/wissen/waermepumpe-kosten) | ✅ Mit Quellenangabe + Methodik, keine Scraping-Falle                      | 1 Woche (Daten als JSON)        |
| **B. Crowdsourced Angebots-Check** | Nutzer lädt **sein echtes Angebot** (PDF/Foto) hoch, anonymisiert, mit Einwilligung. KI extrahiert Positionen, vergleicht mit Median, gibt „fair/teuer“-Ampel.      | ✅ Einwilligung (Art. 6 Abs. 1 lit. a DSGVO), Anonymisierung, Löschkonzept | 3–4 Wochen (Upload + KI-Parser) |
| **C. Partner-Betriebe (5–10)**     | Handwerker geben anonymisierte Angebots-Daten (ohne Kundennamen) im Tausch gegen „Geprüft von“-Badge + qualifizierte Leads. Vertraglich geregelt.                   | ✅ Vertrag + berechtigtes Interesse, transparent                           | 2 Wochen (Pitch + Vertrag)      |

**Nach 12 Monaten:** 320 (A) + 500 (B) + 200 (C) = **~1.000 echte Angebote** — aber legal, vergleichbar, vertrauenswürdig. Das ist dein Datenschatz.

### KI richtig einsetzen (statt Fake-Anfragen)

- **PDF-Parsing:** Angebot (10–20 Seiten) → Positionen (Montage, Elektro, Zählerschrank, Fundament, Puffer, Abgleich) extrahieren. Das ist der Killer-Feature: „Lade dein Angebot hoch, in 30 Sekunden weißt du, ob es fair ist.“
- **Anomalie-Erkennung:** „Zählerschrank fehlt in 69 % der Angebote — bei dir auch. Vorsicht.“ / „Hydraulischer Abgleich fehlt — Pflicht, sonst keine Förderung.“
- **KfW-Check:** BzA, aufschiebende Bedingung, BAFA-Liste, JAZ ≥ 3,0 — automatisch geprüft.
- **Kein KI-Chatbot für Beratung** (Haftung), sondern **strukturierter Parser** (prüfbar, erklärbar).

### Script richtig einsetzen (statt Spam)

- **Monitoring öffentlicher Preislisten** (nur Fakten: Preis, Leistung, Datum — keine Personen, robots.txt respektieren, Rate-Limit, Opt-out anbieten). Nur als Ergänzung, nicht als Kern.
- **Daten-Pipeline:** JSON → Rechner → PDF. 1 Test, 1 Deploy. Kein manuelles Tabellen-Pflegen.

### MVP (8 Wochen, solo machbar)

| Woche | Bau                                                                                          | Output                      |
| ----- | -------------------------------------------------------------------------------------------- | --------------------------- |
| 1     | Daten-JSON aus Verbraucherzentrale (160 Angebote, Median/Spanne je Position) + Quellen-Seite | Rechner v1: „Was ist fair?“ |
| 2–3   | Angebots-Upload (PDF, anonymisiert, Einwilligung) + KI-Parser (Positionen extrahieren)       | „Angebot prüfen“ live       |
| 4     | Vergleichs-Logik (Ampel: günstig/fair/teuer je Position + Gesamt) + KfW-Check                | Check-Report als PDF        |
| 5     | Crowdsourcing-DB (anonymisierte Angebote speichern, Median live aktualisieren)               | „Marktpreis live“           |
| 6     | 5 Partner-Betriebe pitchen (Badge + Lead-Tausch)                                             | 2–3 Partner live            |
| 7–8   | SEO + Video (1 Demo-Short) + Launch (Reddit, Foren, Verbraucherzentrale verlinken)           | 500 Checks angestrebt       |

**Monetarisierung:** Pro-Check 9 € (PDF-Report), Partner-Lead 50–100 € (nur mit Einwilligung), Affiliate (Speicher, Wallbox). Keine Fake-Leads.

**Trust:** „320 echte Angebote (Verbraucherzentrale) + X Community-Angebote, anonymisiert, mit Methodik.“ Update-Log. „Nicht empfohlen“-Liste für überteuerte Positionen. Das ist **echter** Trust — nicht behauptet, sondern belegt.

**KPIs (realistisch):**

- 90 Tage: 300 Checks, 100 E-Mails, 10 Pro-Reports, 2 Partner.
- 180 Tage: 1.000 Checks, 400 E-Mails, 50 Pro-Reports, 5 Partner, eigene Median-Datenbank (nicht nur RLP).
- Kill: <50 Checks nach 60 Tagen → Pivot (Positionierung/Preis).

---

## 4) Rechtliche Leitplanken (Checkliste vor Launch)

- [ ] Keine Fake-Anfragen, keine erfundene Identität, keine automatisierten Kontakt-Formulare.
- [ ] Upload nur mit Einwilligung + Anonymisierung (keine Namen, Adressen, Kundennummern) + Löschkonzept.
- [ ] KI-Parser nur als **Orientierung**, mit Disclaimer „ersetzt keine Energieberatung/Fachbetrieb“.
- [ ] Keine Scraping-Umgehung (kein Login/Paywall), robots.txt respektieren, nur Fakten, Opt-out.
- [ ] Partner-Verträge: Datenweitergabe anonymisiert, Zweckbindung, Widerruf.
- [ ] Impressum, Datenschutz, Widerruf, Kontakt. Keine Finanz-/Energieberatung ohne Nachweis.

---

## 5) Fazit

**1000 Betriebe per Script fragen = illegal + unmöglich + trust-killend. KILL.**
**1000 echte Angebote via Crowdsourcing + Partner + KI-Parser = legal + machbar + trust-bauend. BAUEN.**

Das ist die strenge, verbesserte Version deiner Idee — gleicher Datenschatz, aber auf einem Fundament, das hält.
