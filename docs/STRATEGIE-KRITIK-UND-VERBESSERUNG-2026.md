# Kritische Prüfung & Verbesserung: Ist das realistisch?

**Stand: 10.12.2026 | Solo-Entwickler, Repo: Next.js 16 Static, 3309 Tests, Coverage-Gates, SEO-Gates**

> **Fazit vorab:** Die Richtung (Tools + Vergleich + Rechner) ist richtig, aber **Umfang, Timeline und Traffic-Ziele waren zu optimistisch**. 4 Sites parallel solo = Wartungsfalle. Generischer Energie-Vergleich gegen Finanztip/Verivox/CHECK24 = Verlierer-Strategie. Realistisch ist: **1 Hero-Nische (Camper) + 1 Energie-Cluster (gebündelt, nicht 3 Sites)**, mit engerem Wedge und ehrlicheren KPIs.

---

## 1) Kritische Prüfung (Annahme → Realität → Risiko)

| #   | Annahme aus V1/V2                                    | Realität 2026                                                                                                                                                                           | Risiko                                                      | Korrektur                                                                                                                                                   |
| --- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **50k Sessions in 180 Tagen** (Portfolio)            | AI Overviews: CTR Platz 1 27 % → 11 % (−58 %), 265 Mio. Klicks verloren/Monat. Solo mit 2 Guides/Woche schafft 5–15k in 180d realistisch, 50k nur mit Viral/Backlinks/Ads.              | Hoch: Enttäuschung, falsche Entscheidungen                  | **15–25k in 180d** als Ziel, 50k als Stretch. Fokus auf Tools statt Guides.                                                                                 |
| 2   | **4 Sites in 6 Monaten solo** (20–30h/Woche)         | Repo hat bereits hohe Gates (`npm run check`: Lint+Format+2×Typecheck+Coverage 90 %+). Jede Site = SEO, Content, Daten-Updates, Support. Tarife monatlich aktualisieren = Daueraufgabe. | Sehr hoch: Burnout, Qualitätsverfall, alle Sites halbfertig | **1 Hero + 1 Cluster.** Camper = Hero, Energie = 1 Site mit 3 Tools. Rest killen/pausieren.                                                                 |
| 3   | **Generischer Vergleich schlägt Finanztip**          | Finanztip hat Team, Datenpipeline, Marke, 16 Tarife im Test. Verivox/CHECK24 haben 1150+ Anbieter, API, 20 €/Lead. Solo kann Tabelle nicht besser pflegen.                              | Sehr hoch: Kein Traffic, kein Trust                         | **Wedge statt Head-on:** Nicht „alle Tarife“, sondern „dynamisch für WP/Wallbox/Speicher“ (Segment). Daten-Vorteil durch deinen Rechenkern.                 |
| 4   | **Wärmepumpe Lead 50–150 € solo**                    | Leadgen braucht Vertrieb, Compliance (keine Finanz-/Energieberatung ohne Nachweis), Handwerker-Partnerschaften, Follow-up. Verbraucherzentrale: 250 % Spread — Nutzer misstrauen jedem. | Hoch: Lead ohne Partner = wertlos                           | **Angebots-Check statt Leadgen:** Nutzer lädt Angebot hoch → Preis-Check + KfW. Monetarisierung erst via 2–3 Partner (Revenue Share), nicht via Marktplatz. |
| 5   | **Balkonkraftwerk als eigene Site**                  | 430k neu 2025 (−3 % erstmals), PV 5–30 kWp −30 %. Markt sättigt, Amazon-Affiliate 1–4,5 % = Kleingeld. +50 % Anfragen war einmalig (Einspeisevergütung).                                | Mittel: Viel Aufwand, wenig Umsatz                          | **Kein eigenes Site.** Als Feature in Energie-Cluster (Speicher-Rechner) + Camper (Solar).                                                                  |
| 6   | **Pflege-Navigator Phase 2**                         | 5,7 Mio. Pflegebedürftige, aber: Medizin-/pflege-rechtlich reguliert, EU AI Act, Haftung, keine Solo-Nische. US/UK Vorbilder (Ask Grace) sind Kommunen/Startups mit Team.               | Sehr hoch: Recht, Trust, Aufwand                            | **KILL für 2026.** Nur als Content-Cluster („Checklisten für Angehörige“) ohne Tool, wenn Energie läuft.                                                    |
| 7   | **„Schnell Vertrauen aufbauen“ in Energie/Finanzen** | Energie = Geld + Bürokratie + Angst. Trust braucht 6–12 Monate (Tests, Updates, Fehler-Eingeständnisse). Finanztip hat 10+ Jahre.                                                       | Hoch: Unrealistische Erwartung                              | **Trust in Camper-Community schneller** (Foren, Reddit, echte Ausbauten). Energie-Trust via Transparenz + „Nicht empfohlen“-Liste, aber langsam.            |
| 8   | **SEO via Guides (10–15 Seiten)**                    | Guides verlieren gegen AI Overviews (Gesundheit −30 %, Zero-Click 64,8 %). YouTube = 40 % der DE AI-Mode-Zitate. Text-Guides ohne Tool = tot.                                           | Hoch: Content ohne Traffic                                  | **Video-first + Tool-first:** 1 Tool-Seite + 1 YouTube-Demo + 3 Guides max. Guides nur als FAQ zum Tool.                                                    |
| 9   | **Static Export = kein Aufwand**                     | Richtig für DSGVO, aber Tarif-Daten ändern sich monatlich → Rebuild + Review + Test jedes Mal. Ohne Automatisierung = manuelle Falle.                                                   | Mittel: Wartungs-Schuld                                     | **Daten als JSON + Build-Hook:** 1 Datei, 1 Test, 1 Deploy. Oder: Quartals-Update statt monatlich (ehrlich datiert).                                        |
| 10  | **Camper als „nur Margin“**                          | Falsch priorisiert: Camper hat **niedrigsten Wettbewerb, höchste Wiederverwendung, schnellsten Trust** (Community). Energie hat höchsten Wettbewerb.                                    | Mittel: Falscher Fokus                                      | **Camper = Hero.** Energie = Cluster. Nicht umgekehrt.                                                                                                      |

### Was realistisch ist (behalten)

- ✅ Rechenkern + Canvas wiederverwenden (echter Vorteil, kein No-Code-Konkurrent hat das).
- ✅ „Ohne Konto, ohne Server“ = DSGVO-Vorteil, aber nur wenn du es durchziehst (kein Zwangskonto für Pro).
- ✅ Vergleich mit Methodik + „Nicht empfohlen“ = Trust-Vorteil gegenüber Affiliate-Spam.
- ✅ Affiliate-Markt DE wächst (+12 %, 18,7 Mrd. €) — aber nur mit Volumen + Trust.
- ✅ Wärmepumpe-Nachfrage real (299k, +55 %) — aber nur als **Check**, nicht als Marktplatz.

---

## 2) Verbesserte Ideen (enger, machbarer)

### 2.1 Portfolio V3 (statt 4 Sites → 2 Sites)

**Site 1 — HERO: Camper Komplett-Planer (12v-planer.de erweitern)**

- Warum Hero: Bestand, Community, niedriger Wettbewerb, hohe Affiliate-Werte, schnellster Trust.
- Wedge: **„Was kostet Autarkie wirklich?“** — Kosten- + Gewichts- + Wasser-Bilanz, nicht nur Elektrik. Das ist die Frage, die alle stellen und niemand beantwortet.
- MVP: Wasser/Heizung/Dach in Canvas + Kosten-Bilanz + PDF. 6–8 Wochen.
- Monetarisierung: Affiliate (LiFePO4, Panels) + Pro-PDF 9–19 €. Keine Leadgen-Komplexität.

**Site 2 — CLUSTER: Energie-Rechner (1 Site, 3 Tools, keine 3 Sites)**

- **Tool A: Wärmepumpe Angebots-Check** (nicht „Kosten-Vergleich“): Nutzer gibt Wohnfläche/Baujahr/Dämmung + Angebotspreis ein → „Ist das fair? (Median 34.898 €, Spanne …)“ + KfW-Förderung + 10-Punkte-Checkliste. Wedge: **Preis-Check**, nicht Marktplatz.
- **Tool B: Dynamisch für Flexible** (nicht „alle Tarife“): Nur für WP/Wallbox/Speicher-Besitzer. Rechner: „Lohnt sich dynamisch?“ + 6 Anbieter-Tabelle (nicht 27) mit deinen Kriterien (15-Min, §14a, Wallbox-API). Ehrlich: „Für Normalhaushalt: nein.“
- **Tool C: Balkon Optimierer** (Feature, keine Site): Speicher-Rechner + Anmelde-Checkliste. 2 Wochen.
- Warum gebündelt: 1× SEO, 1× Daten-Update, 1× Trust-Seite. 3 Sites = 3× Aufwand für 10 % mehr Traffic.

**KILL/PAUSE:** Kleingebäude (pausieren, wenn Camper läuft — gleiche Canvas, aber neue Zielgruppe = neuer Support), Pflege (kill 2026), KI-Tools (kill, übersättigt).

### 2.2 Vergleichsseiten — verbessert

**Statt:** „Dynamischer Stromtarif Vergleich 2026“ (gegen Finanztip)
**Besser:** „Dynamischer Tarif für Wärmepumpe: Lohnt sich das? (Rechner + 6 Anbieter im Test)“

- Segment statt Markt, Rechner statt Tabelle, 6 statt 27 (kuratiert, nicht vollständig).
- Update: **Quartalsweise** mit klarem Datum, nicht „monatlich“ (ehrlich + machbar).
- Trust: „Warum wir Ostrom/Lichtblick nicht empfehlen“ (wie Finanztip) — das ist dein Alleinstellungsmerkmal.

**Statt:** „Wärmepumpe Kosten 2026“ (gegen alle)
**Besser:** „Wärmepumpe Angebot prüfen: Ist 32.000 € fair? (Median-Daten + KfW)“

- Check statt Vergleich, PDF statt Lead-Formular.
- Daten: Nur Verbraucherzentrale RLP (160 Angebote, 07/2026) mit Quelle, keine erfundenen Preise.

### 2.3 Umsetzung — verbessert (weniger Wartung, mehr Hebel)

- **Daten-Pipeline:** `data/tarife.json` + `data/wp-median.json` (versioniert, mit Quelle + Datum). 1 Test prüft Schema. Update = 1 PR, nicht 10 Seiten.
- **Video-first:** Je Tool 1 YouTube-Short (60 Sek. Screen-Recording) + 1 Blog-Post mit Embed. Kein 15-Guide-Cluster.
- **Partnerschaften statt Leadgen:** 2 Handwerker/Energieberater als „Geprüft von“-Partner (Revenue Share 10–20 %), nicht Marktplatz mit 50 Betrieben.
- **E-Mail statt Konto:** Pro-PDF via E-Mail (Double-Opt-in), kein Login. DSGVO-Vorteil bleibt.
- **Qualitäts-Gate:** Neue Seite nur wenn `npm run check` grün + axe 0 + Lighthouse ≥ 90. Keine Abkürzungen (Repo-Regel).

---

## 3) Realistische KPIs & Roadmap (V3)

| Zeitraum     | Camper (Hero)                         | Energie-Cluster                     | Portfolio                                |
| ------------ | ------------------------------------- | ----------------------------------- | ---------------------------------------- |
| **90 Tage**  | 3k Sessions, 150 E-Mails, 10 Pro-PDF  | 2k Sessions, 100 E-Mails, 5 Checks  | **5k Sessions, 250 E-Mails, 200 €**      |
| **180 Tage** | 10k Sessions, 500 E-Mails, 50 Pro-PDF | 5k Sessions, 250 E-Mails, 20 Checks | **15k Sessions, 750 E-Mails, 800 €**     |
| **365 Tage** | 25k Sessions, 1.200 E-Mails           | 15k Sessions, 600 E-Mails           | **40k Sessions, 1.800 E-Mails, 2.500 €** |

**Kill-Kriterien (schärfer):** Nach 60 Tagen < 50 E-Mails pro Tool → Tool killen/pivoten. Nach 90 Tagen < 5 Pro-PDF/Checks → Monetarisierung überdenken.

**Roadmap (solo, 20h/Woche, realistisch):**

- **Wo 1–2:** Validierung (Camper Kosten-Rechner Landing + WP Check Landing, je 300 Besucher, 4 % E-Mail).
- **Wo 3–8:** Camper MVP (Kosten-Bilanz + Wasser/Heizung/Dach) — Hero zuerst.
- **Wo 9–12:** Energie-Cluster MVP (WP Check + Dynamisch für Flexible, gebündelt).
- **Monat 4–6:** Wachstum (Video, Partner, 1 Feature/Monat). Keine neue Site.

---

## 4) Entscheidung (bitte wählen)

1. **Hero Camper + Energie-Cluster (empfohlen, V3)** — machbar solo, schnellster Trust, wenig Wartung.
2. **Hero Energie + Camper als Support** — höheres Risiko (Wettbewerb), nur wenn du Energie priorisierst.
3. **Nur Camper** — konservativ, aber sicher. Energie später.

**Meine Empfehlung: 1.** Camper ist dein unfairer Vorteil (Code + Community). Energie ist dein Traffic-Hebel, aber nur gebündelt und mit Wedge.

_Alle Korrekturen basieren auf 2026-Daten (BWP, Verbraucherzentrale, Finanztip, SISTRIX). Vor Bau: 5 Interviews + Suchvolumen-Check (V1 §3)._
