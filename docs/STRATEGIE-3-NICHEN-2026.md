# 3-Nischen-Strategie: Identifizieren, Validieren, Starten

**12V-Planer / Camp — Produkt- & Web-Strategie | Stand: 10.12.2026 | Branch: `arena/9526d2ca-camp`**

> **Annahmen aus dem Repo (bitte bestätigen/korrigieren):** Solo-Entwickler, Next.js 16 + React 19 + TypeScript strict + React Flow 12 + Zustand 5, Static Export (`output: 'export'`), VDE-Rechenkern in `lib/` (framework-frei, testbar), SEO-Gates + axe-Gate vorhanden, DSGVO-Positionierung „ohne Konto, ohne Server, Plan bleibt im Browser“. Zielmarkt DE, Sprache DE, Budget lean (Tools + Domain + ggf. Ads < 500 €/Monat), Ziel: Affiliate + Pro-Export + Partnerschaften statt VC-Skala.

---

## 1) Zielsetzung und Kriterien

### 1.1 Portfolio-Ziel

Drei Nischen-Websites aus **einem** Rechenkern und **einer** Codebasis (Monorepo / Next.js Multi-Site via Routen + Domains). Keine drei Neuentwicklungen — drei Frontends, ein Kern (`lib/electrical.ts`, `lib/vde-standards.ts`, `lib/autoWire.ts`, Routing).

**Nutzenversprechen (Portfolio):** „Plane dein Projekt in 10 Minuten — mit konservativen VDE-Modellen, ohne Konto, ohne Datenweitergabe. Ergebnis: Stückliste + Prüfbericht, den du einem Fachbetrieb zeigen kannst.“

### 1.2 Zielgruppen & Probleme (kompakt)

| #   | Zielgruppe                                                             | Kernproblem                                                                              | Zahlungsbereitschaft                                |
| --- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------- |
| A   | Selbstausbauer Kastenwagen (Sprinter/Ducato/Transit), 25–55, DIY-affin | Elektrik/Wasser/Heizung/Dach/Möbel passen nicht zusammen; Angst vor Überlast, TÜV, Brand | Hoch (Projektbudget 5–30k €)                        |
| B   | Mieter + Eigenheimbesitzer, Balkonkraftwerk-Interessenten, 30–65       | Anmeldung, Ertrag, Ausrichtung, Speicher, Bürokratie — Überforderung durch YouTube/Foren | Mittel (Anlage 300–2.500 €, aber Millionen-Volumen) |
| C   | Gartenhaus-/Tiny-House-/Werkstatt-Bauer, 30–60                         | 230 V-Unterverteilung, FI, Leitungsdimensionierung, Genehmigung — kein interaktives Tool | Hoch (Projektbudget 3–50k €)                        |

### 1.3 Eindeutige Vertrauenssignale (alle 3 Sites, identisch)

1. **Transparenz:** Offenlegung der Modelle („konservativ, ersetzt keine Fachkraft“), Quellen (VDE-Normen als Orientierung, keine erfundenen Grenzwerte), Modellgrenzen-Seite (Vorbild: `docs/AC-230V-MODELLGRENZEN.md`).
2. **Datenschutz:** „Ohne Konto, ohne Server“ — localStorage, kein Tracking ohne Consent, keine Cloud-Pflicht. Das ist dein stärkstes Alleinstellungsmerkmal in DE.
3. **Sicherheit/Qualität:** Test-Gates öffentlich belegbar (3309 Tests, Property-Tests G1–G7, axe-Gate, Golden Plans), Prüfbericht im Tool, Warn-Center statt „grünem Haken“.
4. **Social Proof:** Case Studies mit echten Ausbau-Projekten (Foto + Plan + Stückliste), Referenzen von Ausbaubetrieben, Bewertungen, „Geprüft von …“-Badges (kein Fake).
5. **Erreichbarkeit:** Impressum, echte Kontakt-E-Mail, Antwortzeit-Versprechen, Changelog/Versionierung.

### 1.4 Messbare Ziele

**Portfolio (alle 3 Sites zusammen):**

| Zeitraum | Traffic (Sessions/Monat) | E-Mail-Abonnenten (kumuliert) | Registrierungen* | Umsatz (Affiliate + Pro) |
| -------- | ------------------------ | ----------------------------- | ---------------- | ------------------------ |
| Tag 90   | 15.000                   | 800                           | 300              | 500 €                    |
| Tag 180  | 50.000                   | 2.500                         | 1.000            | 2.500 €/Monat            |
| Tag 365  | 150.000                  | 8.000                         | 3.500            | 8.000 €/Monat            |

\* „Registrierung“ = E-Mail-Opt-in für Plan-Speichern/Export (kein Zwangskonto). Ohne Konto bleibt das Tool nutzbar.

**Pro Nische (MVP-Erfolg = Go für Ausbau):**

| Nische            | Tag 90                                                 | Tag 180                                                  | Kill-Kriterium                               |
| ----------------- | ------------------------------------------------------ | -------------------------------------------------------- | -------------------------------------------- |
| A Camper Komplett | 8.000 Sessions, 400 E-Mails, 30 Pro-Exports            | 25.000 Sessions, 1.200 E-Mails, 150 Pro-Exports          | < 100 E-Mails nach 90 Tagen trotz SEO+Social |
| B Balkonkraftwerk | 5.000 Sessions, 300 E-Mails, 20 Affiliate-Klicks/Woche | 15.000 Sessions, 800 E-Mails, 100 Affiliate-Klicks/Woche | CTR < 2 % auf Rechner-Seiten                 |
| C Kleingebäude    | 2.000 Sessions, 100 E-Mails, 5 Partner-Gespräche       | 10.000 Sessions, 500 E-Mails, 15 Partner                 | Keine Partner + < 50 E-Mails nach 90 Tagen   |

**Qualitäts-KPIs (alle Sites):** Lighthouse ≥ 90, axe critical/serious = 0, Core Web Vitals grün, Rechner-Abschlussquote ≥ 35 %, E-Mail-Conversion ≥ 4 % der Besucher.

---

## 2) Nischen-Identifikation (3 potenzielle Nischen)

### Nische A — Camper-Ausbau Komplett-Planer (Weiterentwicklung 12V-Planer)

**Positionierung:** Von „Elektrik-Planer“ zu „Ausbau-Planer“: Elektrik + Wasser + Heizung + Dach + Möbel + Kosten in einem Plan.

- **Problemstatement:** Selbstausbauer planen Elektrik isoliert. Wasser (Pumpe, Tanks, Leitungen), Heizung (Diesel/LPG/Elektro), Dach (Solar, Lüfter, Klima) und Möbel (Gewicht, Platz) kollidieren. Excel + YouTube + Foren ersetzen keinen Gesamtplan. Folge: Überlast, Wasserschaden, TÜV-Probleme, Nacharbeit.
- **Marktgröße (DE, konservativ):** ~ 150k Neuzulassungen Reisemobile/Jahr (KBA) + Bestand > 700k. SAM: ~ 80k Kastenwagen-Ausbauprojekte/Jahr (DIY + Teil-DIY). SOM Jahr 1: 2 % = 1.600 aktive Planer. TAM-Umsatzpotenzial Affiliate: 80k × 150 € Provision = 12 Mio. €/Jahr.
- **Wettbewerb:** YouTube (kein Tool), Foren (kein Rechner), Excel-Vorlagen (statisch), generische Elektro-Planer (kein Camper-Kontext). **Lücke:** interaktiver, visueller Gesamtplaner mit VDE-Prüfung — exakt dein Bestand.
- **Barrierefreiheit (Einstieg):** Mittel. Nutzer hat bereits Projekt + Budget. Hürde: Lernkurve Canvas. Lösung: Vorlagen („Autarker Kastenwagen“), Guided Mode, 3-Minuten-Start.
- **Monetarisierung:** Affiliate (LiFePO4, Panels, Wechselrichter, Pumpen, Heizungen) 100–300 €/Conversion; Pro-Export PDF (Stückliste + Schaltplan + Prüfbericht) 9–19 €; Kooperationen mit Ausbaubetrieben (White-Label/Leadgen); später: Projektdatei-Cloud (Opt-in).
- **Keywords/SEO-Fokus:** „camper ausbau planen“, „kastenwagen elektrik planer“, „lifepo4 camper dimensionieren“, „solar camper rechner“, „wasserinstallation camper planen“, „camper heizung dimensionieren“, „stückliste camper ausbau“. Cluster: je Gewerk 1 Tool-Seite + 3 Guides.
- **Vertrauensfaktoren:** Echte Ausbau-Case-Studies (Foto + Plan + Kosten), VDE-Modell-Offenlegung, Prüfbericht-Export, „Ohne Konto“-Versprechen, Referenzen von Ausbaubetrieben, TÜV-/Zulassungs-Checkliste (Vorbild: `/wohnmobilzulassung/`).

### Nische B — Balkonkraftwerk-Planer DE (Mini-PV)

**Positionierung:** „In 5 Minuten zum eigenen Balkonkraftwerk: Ertrag, Anmeldung, Stückliste.“

- **Problemstatement:** > 1 Mio. Mini-PV-Anlagen in DE, weiter stark wachsend. Interessenten scheitern an: Was passt auf meinen Balkon? Süd/West/Ost? Welcher Wechselrichter? Anmeldung beim Netzbetreiber + MaStR? Speicher lohnt sich? Anbieter-Vergleich ohne Tool.
- **Marktgröße:** TAM: 40 Mio. Haushalte, davon ~ 15 Mio. mit Balkon/Dach-Potenzial. SAM: 500k–1 Mio. Interessenten/Jahr (Suchvolumen „balkonkraftwerk“ konstant hoch). SOM Jahr 1: 0,5 % = 2.500–5.000 aktive Planer. Affiliate: 30–80 €/Conversion (Panels, Wechselrichter, Speicher, Montage).
- **Wettbewerb:** Energieversorger-Rechner (verkaufsgetrieben), generische Solar-Rechner (Dach-fokussiert), YouTube. **Lücke:** visueller Balkon-Planer + Anmelde-Checkliste + Ertrags-Simulation mit DE-Postleitzahl — kein reiner Text-Rechner.
- **Barrierefreiheit:** Sehr niedrig. Kein Vorwissen nötig. Rechner in < 2 Minuten. Perfekt für SEO-Traffic.
- **Monetarisierung:** Affiliate (Amazon, Reichelt, Solar-Anbieter), Leadgen (Installateure, Speicher-Anbieter), Pro-Report (Anmelde-PDF + Ertragsprognose) 4,90 €, Sponsored Placements (transparent gekennzeichnet).
- **Keywords/SEO-Fokus:** „balkonkraftwerk planer“, „balkonkraftwerk ertrag rechner“, „balkonkraftwerk anmeldung“, „balkonkraftwerk 800 watt“, „mini pv rechner“, „balkonkraftwerk speicher lohnt sich“, „balkonkraftwerk ausrichtung“. Long-Tails je PLZ/Region.
- **Vertrauensfaktoren:** Ertrags-Transparenz (Annahmen offen), echte Ertrags-Daten von Nutzern (Case Studies), Anmelde-Checkliste mit offiziellen Links (Netzbetreiber, MaStR), Datenschutz („keine PLZ-Speicherung“), Tests/Vergleiche mit Datum + Methodik.

### Nische C — Kleingebäude Elektro-Planer (Gartenhaus / Tiny House / Werkstatt / Garage)

**Positionierung:** „230 V für dein Kleingebäude: Unterverteilung, FI, Leitungen — geplant und geprüft.“

- **Problemstatement:** Gartenhaus-/Tiny-House-Bauer brauchen 230 V, wissen aber nicht: Wie groß Unterverteilung? Welcher FI? Welche Leitungsquerschnitte? Was muss zum Netzbetreiber? Kein interaktives Tool — nur PDF-Pläne + Foren + Elektriker-Stundensatz.
- **Marktgröße:** TAM: ~ 500k Gartenhäuser + Tiny Houses in DE (Bestand) + Neubauprojekte. SAM: 50k–100k Projekte/Jahr mit Elektro-Anteil. SOM Jahr 1: 1 % = 500–1.000 aktive Planer. Pro-Lizenz 19–49 € + Affiliate (Unterverteilungen, FI, Leitungen, Wallboxen).
- **Wettbewerb:** Fast null interaktiv. PDF-Vorlagen, Foren, Elektriker. **Lücke:** gleicher VDE-Kern wie Camper, aber 230 V + Gebäude-Kontext. Wiederverwendung 80 %.
- **Barrierefreiheit:** Mittel. Nutzer hat Bauvorhaben + Budget. Hürde: Norm-Angst. Lösung: konservative Defaults + „Zeig das deinem Elektriker“-Export.
- **Monetarisierung:** Pro-Export (Plan + Stückliste + Prüfbericht) 19–49 €, Affiliate (Elektro-Großhandel, Gartenhaus-Hersteller), White-Label für Hersteller (z. B. „Planer powered by …“), Handwerker-Partnerschaften (Leadgen).
- **Keywords/SEO-Fokus:** „gartenhaus elektro planen“, „tiny house elektroinstallation“, „unterverteilung gartenhaus“, „fi schalter gartenhaus“, „230v werkstatt planen“, „elektrik garage planen“. Cluster: je Gebäudetyp 1 Planer-Seite + Guides.
- **Vertrauensfaktoren:** Modellgrenzen-Seite (was das Tool NICHT ersetzt), Prüfbericht, Referenzen von Elektrikern/Ausbaubetrieben, Zertifikats-Logik (Checkliste „Bereit für Elektriker“), echte Bau-Case-Studies.

**Portfolio-Logik:** A = Umsatzanker (hohe Conversion), B = Traffic-Motor (SEO-Volumen), C = Margen-Nische (Pro + White-Label). Alle drei teilen Kern, Design-System, SEO-Infra.

---

## 3) Validierungsmethodik (14-Tage-Sprint pro Nische, parallel möglich)

### 3.1 Prinzip: Erst Nachfrage, dann Code

Jede Nische bekommt in 14 Tagen eine **Validierungs-Landingpage** (statisch, Next.js, < 2 Tage Bauzeit) mit: Hero + Problem + 3-Minuten-Rechner-Teaser + E-Mail-Opt-in + „Warteliste/Frühzugang“.

### 3.2 Sprint-Plan (Tag 1–14)

| Tag   | Aktion                                                                                                                                                             | Output                      |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| 1–2   | Keyword-Check (Search Console / Ahrefs light / Google Suggest), Konkurrenz-Screenshot, Preis-Check Affiliate                                                       | 1-Seiten-Nischen-Steckbrief |
| 3–4   | Landingpage bauen (Hero, Nutzen, Social Proof-Platzhalter, Opt-in, FAQ, Impressum/Datenschutz)                                                                     | Live-URL, Opt-in läuft      |
| 5–7   | Traffic-Test: 3 SEO-Seiten (Tool + 2 Guides), 5 Social-Posts (Reddit r/VanLife, r/Balkonkraftwerk, Facebook-Gruppen, YouTube-Community), 1× 50 € Ads (Meta/Google) | 500–1.000 Besucher          |
| 8–10  | Nutzen-Test: Rechner-Teaser (3 Felder → Ergebnis-Vorschau) + „Vollständiger Plan per E-Mail“                                                                       | Conversion messen           |
| 11–12 | 5 Nutzer-Interviews (15 Min, Calendly), Feedback-Formular                                                                                                          | Interview-Notizen           |
| 13–14 | Go/No-Go-Entscheid nach Kriterien (s. u.)                                                                                                                          | Validierungs-Report         |

### 3.3 Runway-Berechnung (lean, solo)

- **Kosten/Monat:** Domain (3× ~1 €), Hosting (Vercel/Netlify free–20 €), Tools (Ahrefs light 29 €, Plausible 9 €, Mailchimp free–20 €), Ads-Test 150 € → **~ 200 €/Monat**.
- **Runway:** 6 Monate Validierung aller 3 Nischen = ~ 1.200 €. MVP-Bau: 4–6 Wochen pro Nische (Wiederverwendung Kern) = 12–18 Wochen solo. **Empfehlung:** B zuerst (schnellster Traffic), A parallel (Bestand), C nach Validierung.
- **MVP-Lizenz:** Keine teure Lizenz nötig. Validierung mit statischer Seite + E-Mail (ConvertKit/Mailchimp free) + Rechner-Teaser als Client-Side-JS. Kein Backend, keine DB.

### 3.4 Nutzen-Tests mit Minimal-Features

- **Test 1 (Landing):** „Plane dein Balkonkraftwerk“ → 3 Felder (PLZ, Ausrichtung, Watt) → Ergebnis-Vorschau → E-Mail für Vollplan. Erfolg: ≥ 5 % E-Mail-Conversion.
- **Test 2 (Rechner):** Voll funktionsfähiger Mini-Rechner (nur 1 Gewerk) live, Rest „Coming soon“. Erfolg: ≥ 35 % Abschlussquote.
- **Test 3 (Preis):** „Pro-Export für 9 € — Vorbestellen“ (Fake-Door mit E-Mail + Preis-Anker). Erfolg: ≥ 2 % klicken „Vorbestellen“.

### 3.5 Feedback-Schleifen (14 Tage)

- Täglich: Plausible + Search Console + Opt-in-Zähler.
- Nach Tag 7: 5 Interviews, 1 Umfrage (Typeform, 3 Fragen).
- Nach Tag 14: **Go** wenn: ≥ 300 Besucher + ≥ 4 % E-Mail-Conversion + ≥ 3 von 5 Interviews „würde ich nutzen/zahlen“. Sonst: Pivot (Keyword/Positionierung) oder Kill.

---

## 4) MVP-Definition für jede Website

### 4.1 Gemeinsamer Tech-Stack (aus Repo übernommen)

- **Frontend:** Next.js 16 (App Router, Static Export), React 19, TypeScript strict, Tailwind 3, Radix/Base-UI, lucide-react.
- **Canvas/State:** React Flow 12 (`@xyflow/react`), Zustand 5 (persist, localStorage, versioniert + Migration).
- **Domain:** `lib/` framework-frei (Berechnung, VDE, Routing) — unit-testbar, Property-Tests (fast-check).
- **Qualität:** Vitest + Testing Library, Playwright (E2E, axe-Gate, Visual Baselines), ESLint + Prettier, `npm run check` als Commit-Gate.
- **SEO:** `lib/seo/`, Sitemap, robots, strukturierte Daten, Export-Audit im Build.
- **Hosting:** Statisch (Vercel/Netlify/Cloudflare Pages), keine Server-Pflicht. E-Mail via externem Anbieter (Double-Opt-in).

### 4.2 MVP A — Camper-Ausbau Komplett-Planer

**Kernfunktionen (MoSCoW):**

- **Must:** Canvas mit Bauteil-Katalog (Elektrik + Wasser + Heizung + Dach), AutoWire (Elektrik), VDE-Prüfung + Warn-Center, Stückliste + Leitungslängen, PNG/PDF-Export, Vorlagen (3: „Autark“, „Familie“, „Minimal“), localStorage-Speichern.
- **Should:** Kosten-Schätzung (Stückliste × Richtpreise), Gewichts-Bilanz, Wasser-Bilanz (Tank/Pumpe/Verbrauch).
- **Could:** Möbel-Layout (2D), Heizlast-Rechner (Bestand: `/tools/heizung/`), Dach-Planer (Bestand: `/tools/dach/`).
- **Won’t (MVP):** Multi-Plan-Cloud, PWA, KI-Assistent (Bestand `/ki-assistent/` bleibt optional).

**Erfolgskriterien MVP:** 1.000 Besucher/Monat, 100 E-Mail-Abonnenten, 30 % Rechner-Abschluss, 10 Pro-Exports, 0 axe critical/serious.

### 4.3 MVP B — Balkonkraftwerk-Planer

**Kernfunktionen:**

- **Must:** 3-Schritte-Rechner (PLZ → Ausrichtung/Neigung → Watt/Wechselrichter), Ertrags-Simulation (kWh/Jahr, €/Jahr, CO₂), Anmelde-Checkliste (Netzbetreiber + MaStR, mit offiziellen Links), Stückliste (Panel, WR, Montage, Kabel), E-Mail-Report (PDF).
- **Should:** Speicher-Rechner ( lohnt sich? ), Verschattungs-Hinweis, Vergleich 2 Setups.
- **Could:** Balkon-Visualisierung (einfach, kein Canvas nötig), PLZ-Karte.
- **Won’t:** Voller Canvas-Planer (zu komplex für Zielgruppe), Echtzeit-Monitoring.

**Erfolgskriterien MVP:** 2.000 Besucher/Monat, 150 E-Mail-Abonnenten, 40 % Rechner-Abschluss, 20 Affiliate-Klicks/Woche, 5 Pro-Reports.

### 4.4 MVP C — Kleingebäude Elektro-Planer

**Kernfunktionen:**

- **Must:** Canvas (wiederverwendet) mit 230 V-Bauteilen (Unterverteilung, FI, LS, Steckdosen, Licht, Wallbox), AutoWire (AC), AC-Prüfung (FI, Querschnitt, Spannungsfall), Stückliste, PDF-Export „Für Elektriker“, Vorlagen (Gartenhaus, Werkstatt, Tiny House).
- **Should:** Last-Bilanz (was hängt an welchem FI?), Kosten-Schätzung.
- **Could:** Grundriss-Import (einfach), Genehmigungs-Checkliste je Bundesland.
- **Won’t:** Normgerechte Fachplanung (explizit ausgeschlossen, Modellgrenzen-Seite).

**Erfolgskriterien MVP:** 500 Besucher/Monat, 50 E-Mail-Abonnenten, 25 % Abschlussquote, 3 Partner-Gespräche, 5 Pro-Exports.

### 4.5 DSGVO / Compliance / Sicherheit (alle 3)

- **DSGVO:** Keine Cookies ohne Consent (Plausible cookieless oder Consent-Manager), Double-Opt-in für E-Mail, Datenschutzerklärung mit AV-Vertrag (Hosting, Mail), keine PLZ-/Plan-Daten auf Server (localStorage), Löschkonzept, Impressum (§ 5 TMG), Widerruf bei Pro-Export.
- **Compliance:** Keine VDE-/Norm-Aussagen erfinden (Regel aus AGENTS.md), Modellgrenzen + Haftungsausschluss („ersetzt keine Fachkraft“), Affiliate-Kennzeichnung (§ 6 TMG), Preisangaben inkl. MwSt.
- **Sicherheit:** Static Export (keine Server-Angriffsfläche), CSP-Header, HTTPS, keine Secrets im Client, Dependencies via Lockfile + Dependabot, `npm run check` grün vor Deploy.

---

## 5) Go-to-Market-Plan (erste Monate)

### 5.1 Content- & SEO-Strategie

- **Struktur je Site:** 1 Tool-Seite (Hauptkeyword) + 10–15 Guide-Seiten (Long-Tails) + 3 Rechner-Seiten. Interne Verlinkung Tool ↔ Guides (Vorbild: `/elektrik-planung/`).
- **Cadence:** Woche 1–4: 3 Guides/Woche, Woche 5–12: 2/Woche. Jede Seite: Problem → Rechner-CTA → FAQ (Schema) → Case Study.
- **SEO-Quick-Wins:** „Rechner“-Keywords (hohe Intent), PLZ-/Regions-Seiten (B), Vorlagen-Seiten („Stückliste zum Download“), Vergleichs-Seiten („Ladebooster Vergleich“ — Bestand vorhanden).

### 5.2 Launch-Taktik

- **Woche 0:** Warteliste (Landing + E-Mail), 5 Beta-Nutzer (Foren/Reddit), Product Hunt / Hacker News (falls passend).
- **Woche 1:** Public Launch: Blog-Post + Social (LinkedIn, Reddit, Facebook-Gruppen, YouTube Shorts mit Screen-Recording), E-Mail an Warteliste.
- **Woche 2–4:** Feedback-Loop: 10 Interviews, Changelog, 1 Feature/Woche (höchste Nachfrage).

### 5.3 Social / Influencer / Ads / Partnerships

- **Social:** Reddit (r/VanLife, r/Balkonkraftwerk, r/TinyHouses), Facebook-Gruppen (Camper-Ausbau, Balkonkraftwerk DE), YouTube (Screen-Recordings, 60-Sek.-Demos), TikTok/Reels (Vorher/Nachher-Pläne).
- **Influencer:** Mikro-Creator (5k–50k) im Vanlife/Solar-Bereich: kostenloser Pro-Zugang gegen ehrliches Review + Case Study. Keine bezahlten Posts ohne Kennzeichnung.
- **Ads (ab Tag 30, nur wenn Conversion > 4 %):** Meta (Interessen: Vanlife, Solar), Google Search (Rechner-Keywords, 5 €/Tag Test). Budget: 150 €/Monat pro Site, Kill wenn CAC > 5× Affiliate-Wert.
- **Partnerships:** Ausbaubetriebe (A), Solar-Händler (B), Gartenhaus-Hersteller (C): Co-Branding, Leadgen, White-Label. Pitch: „Deine Kunden kommen mit fertigem Plan — weniger Beratung, mehr Abschluss.“

### 5.4 Vertrauensaufbau (Checkliste Launch)

- [ ] Impressum, Datenschutz, Widerruf, Kontakt (E-Mail + Formular, Antwort < 48h)
- [ ] Über-uns-Seite mit echter Person + Foto + Hintergrund
- [ ] Modellgrenzen-/Methodik-Seite (Transparenz)
- [ ] 3 Case Studies je Site (Foto + Plan + Zahlen)
- [ ] Test-/Vergleichs-Seiten mit Datum + Methodik
- [ ] Changelog + Versionierung sichtbar
- [ ] „Ohne Konto“-Badge + Datenschutz-Versprechen auf jeder Seite

---

## 6) Ressourcen & Timeline

### 6.1 Timeline (0–1–3 Monate, solo, 20–30h/Woche)

| Phase              | Zeitraum  | A Camper                                 | B Balkon                   | C Kleingebäude          | Portfolio                            |
| ------------------ | --------- | ---------------------------------------- | -------------------------- | ----------------------- | ------------------------------------ |
| **0: Validierung** | Woche 1–2 | Landing + 3 SEO-Seiten                   | Landing + 3 SEO-Seiten     | Landing + 3 SEO-Seiten  | Go/No-Go je Nische                   |
| **1: MVP**         | Monat 1–2 | Canvas-Erweiterung (Wasser/Heizung/Dach) | Rechner + Checkliste + PDF | Canvas 230 V + Vorlagen | B live (schnellster), A live, C Beta |
| **2: Launch**      | Monat 3   | Public Launch + 10 Guides                | Public Launch + 10 Guides  | Beta + Partner-Pitch    | 15k Sessions, 800 E-Mails            |
| **3: Wachstum**    | Monat 4–6 | Pro-Export + Affiliate                   | Speicher-Rechner + Leadgen | White-Label Pilot       | 50k Sessions, 2.500 E-Mails          |

### 6.2 Ressourcenbedarf

- **Team:** 1 Entwickler (du, 20–30h/Woche), 0,2 Designer (Bestand Design-System wiederverwenden), 0,2 Content (KI-unterstützt + eigene Expertise).
- **Tools:** Vercel/Netlify (free–20 €), Plausible (9 €), Mailchimp/ConvertKit (free–20 €), Ahrefs light (29 €, nur Validierung), Typeform/Calendly (free), GitHub (free).
- **Budget:** Monat 1–2: ~ 200 € (Tools + Ads-Test), Monat 3+: ~ 300–500 € (Ads nur bei positiver Conversion). Keine Agentur, kein Backend-Team.

### 6.3 Milestones (Go/No-Go)

- **M1 (Tag 14):** Validierung abgeschlossen — mind. 2 von 3 Nischen mit Go-Kriterien.
- **M2 (Tag 60):** MVP B live, MVP A live — je 100 E-Mails.
- **M3 (Tag 90):** Alle 3 live (C mind. Beta), 15k Sessions, 800 E-Mails, erste Umsätze.
- **M4 (Tag 180):** 50k Sessions, 2.500 E-Mails, 2.500 €/Monat — sonst Fokus auf 1 Nische (Winner).

---

## 7) Deliverables

### 7.1 Strukturierte Roadmap (Visual)

```
Woche 1-2:  Validierung (3× Landing + Traffic-Test) → Go/No-Go
Woche 3-6:  MVP B (Rechner) ──┐
Woche 3-8:  MVP A (Canvas+) ──┼→ Launch (Monat 3) → Wachstum (Monat 4-6)
Woche 5-8:  MVP C (230V) ─────┘
Monat 4-6:  Pro-Export, Affiliate, Partner, Ads (nur bei Conversion)
Monat 6:    Winner-Fokus oder Portfolio-Skalierung
```

### 7.2 MVP-Backlog (Priorisiert, je Nische)

**A — Camper Komplett (P0 = MVP, P1 = Monat 3, P2 = später)**

| P   | Feature                                                   | Aufwand  |
| --- | --------------------------------------------------------- | -------- |
| P0  | Wasser-Modus (Tanks, Pumpe, Entnahme) — Bestand erweitern | 1 Woche  |
| P0  | Heizungs- + Dach-Integration in Canvas                    | 1 Woche  |
| P0  | Kosten- + Gewichts-Bilanz                                 | 3 Tage   |
| P0  | PDF-Export (Plan + Stückliste + Prüfbericht)              | 3 Tage   |
| P1  | Möbel-Layout 2D                                           | 1 Woche  |
| P1  | 3 Vorlagen + Guided Mode                                  | 3 Tage   |
| P2  | Cloud-Speichern (Opt-in)                                  | 2 Wochen |

**B — Balkonkraftwerk (P0 = MVP)**

| P   | Feature                                    | Aufwand |
| --- | ------------------------------------------ | ------- |
| P0  | PLZ → Ertrag (kWh, €, CO₂)                 | 3 Tage  |
| P0  | Anmelde-Checkliste (Netzbetreiber + MaStR) | 2 Tage  |
| P0  | Stückliste + PDF-Report                    | 2 Tage  |
| P1  | Speicher-Rechner                           | 3 Tage  |
| P1  | 2 Setups vergleichen                       | 2 Tage  |
| P2  | Balkon-Visualisierung                      | 1 Woche |

**C — Kleingebäude (P0 = MVP)**

| P   | Feature                                       | Aufwand                        |
| --- | --------------------------------------------- | ------------------------------ |
| P0  | 230 V-Katalog (UV, FI, LS, Steckdosen, Licht) | 3 Tage                         |
| P0  | AC-AutoWire + FI-Prüfung                      | 1 Woche (Kern wiederverwenden) |
| P0  | PDF „Für Elektriker“                          | 2 Tage                         |
| P1  | Last-Bilanz je FI                             | 3 Tage                         |
| P1  | 3 Vorlagen (Gartenhaus/Werkstatt/Tiny House)  | 3 Tage                         |
| P2  | White-Label-Modus                             | 1 Woche                        |

### 7.3 Wireframes / Skizzen (ASCII, Mobile-first)

**Tool-Seite (alle 3, Muster):**

```
┌─────────────────────────────────┐
│ Header: Logo | Tool | Guides | Kontakt │
├─────────────────────────────────┤
│ HERO: „Plane dein [Projekt] in 10 Min“ │
│ Sub: Nutzen + „Ohne Konto“ Badge │
│ [Rechner starten] [Beispiel ansehen] │
├─────────────────────────────────┤
│ RECHNER (3 Felder) → Ergebnis-Vorschau │
│ [Vollständigen Plan per E-Mail] │
├─────────────────────────────────┤
│ Vertrauens-Block: Case Study | Tests | Datenschutz │
├─────────────────────────────────┤
│ FAQ (Schema) | Guides (3 Karten) │
├─────────────────────────────────┤
│ Footer: Impressum | Datenschutz | Kontakt │
└─────────────────────────────────┘
```

**Canvas-Planer (A + C):**

```
┌──────────┬──────────────────────┬──────────┐
│ Katalog  │  Zeichenfläche       │ Inspector│
│ (Suche)  │  (React Flow)        │ (Werte)  │
│          │  Nodes + Leitungen   │          │
├──────────┴──────────────────────┴──────────┤
│ Prüfbericht | Warn-Center | Stückliste | Export │
└────────────────────────────────────────────┘
Mobile (< 768px): Bottom-Tabs (Bauteile | Plan | Prüfung | Export)
```

**Rechner B (Balkon):**

```
Schritt 1: PLZ [_____]  Schritt 2: Ausrichtung (S/SW/W/O)  Schritt 3: Watt [800]
→ Ergebnis: 850 kWh/Jahr · 280 €/Jahr · 380 kg CO₂
→ [Anmelde-Checkliste] [Stückliste als PDF] [Per E-Mail senden]
```

### 7.4 Beispiel-Content-Ideen (30+ Titel, je Nische 10)

**A Camper:** „LiFePO4 für Camper dimensionieren: 100 Ah vs. 200 Ah“, „Solar auf dem Dach: 400 W vs. 600 W — was passt?“, „Wasserinstallation im Kastenwagen: Pumpe, Tank, Leitungen planen“, „Dieselheizung vs. LPG vs. Elektro: Heizlast-Rechner“, „Stückliste Kastenwagen-Ausbau: Was kostet Autarkie wirklich?“, „TÜV für Eigenbau: Checkliste + Plan-Export“, „Gewichts-Bilanz: So bleibst du unter 3,5 t“, „Case Study: Sprinter-Ausbau mit 200 Ah + 600 W Solar“, „Ladebooster-Vergleich 2026“, „Fehler, die beim Camper-Ausbau Brand verursachen“.

**B Balkon:** „Balkonkraftwerk Ertrag: Was bringt 800 W wirklich? (PLZ-Vergleich)“, „Balkonkraftwerk Anmeldung: Schritt-für-Schritt (Netzbetreiber + MaStR)“, „Süd, West oder Ost? Ausrichtung im Test“, „Speicher für Balkonkraftwerk: Lohnt sich das?“, „Balkonkraftwerk 800 W vs. 2000 W: Was ist erlaubt?“, „Mini-PV für Mieter: Was du beachten musst“, „Wechselrichter-Vergleich: Hoymiles, Deye & Co.“, „Case Study: 800 W Westbalkon in Hamburg — Ertrag nach 12 Monaten“, „Balkonkraftwerk Montage: Ohne Bohren geht das?“, „Häufige Fehler bei der Anmeldung (und wie du sie vermeidest)“.

**C Kleingebäude:** „Gartenhaus Elektro: Unterverteilung richtig planen“, „FI-Schalter im Gartenhaus: Welcher Typ? (A, F, B)“, „Tiny House 230 V: Leitungsquerschnitte + Sicherung“, „Werkstatt-Elektrik: Steckdosen, Licht, Wallbox planen“, „230 V für Garage: Was muss zum Netzbetreiber?“, „Stückliste Gartenhaus-Elektrik: Kosten + Material“, „Case Study: Tiny House mit 230 V + Solar — Plan + Prüfbericht“, „Elektriker-Export: So zeigst du deinen Plan richtig“, „Genehmigung Gartenhaus: Wann brauchst du einen Elektriker?“, „Fehler bei 230 V im Kleingebäude (FI, Querschnitt, Erdung)“.

### 7.5 KPI-Dashboard-Vorlage

**Wöchentlich (Plausible + Search Console + Mail + Umsatz):**

| KPI                           | Ziel (Tag 90) | Ist | Trend | Aktion              |
| ----------------------------- | ------------- | --- | ----- | ------------------- |
| Sessions (alle Sites)         | 15.000/Monat  |     | ↑↓    | SEO vs. Social      |
| Organisch (Sessions)          | 60 %          |     |       | Guides priorisieren |
| Rechner-Abschlussquote        | ≥ 35 %        |     |       | UX-Test             |
| E-Mail-Conversion             | ≥ 4 %         |     |       | Hero/CTA-Test       |
| E-Mail-Abonnenten (kumuliert) | 800           |     |       | Lead-Magnet         |
| Affiliate-Klicks/Woche        | 50            |     |       | Placement-Test      |
| Pro-Exports/Woche             | 10            |     |       | Preis-Test          |
| Umsatz/Monat                  | 500 €         |     |       |                     |
| Lighthouse (Ø)                | ≥ 90          |     |       | Perf-Sprint         |
| axe critical/serious          | 0             |     |       | Fix sofort          |

**CSV-Vorlage (zum Kopieren in Sheets/Excel):**

```csv
Woche,Sessions,Organisch,Rechner_Abschluss,E-Mail_Conv,E-Mail_Kumuliert,Affiliate_Klicks,Pro_Exports,Umsatz,Lighthouse,axe_Fehler
KW1,,,,,,,,,,
KW2,,,,,,,,,,
```

**Tools:** Plausible (Traffic, Conversion), Search Console (SEO), Mailchimp/ConvertKit (E-Mails), Stripe/PayPal (Pro-Umsatz), Affiliate-Dashboard (Klicks/Conversions). Wöchentlicher 30-Min-Review: 1 KPI rot → 1 Aktion.

---

## Nächster Schritt — Kontext, um zu maßschneidern

Bitte kurz ergänzen, dann verfeinere ich Roadmap + Backlog auf deine Realität:

1. **Budget:** €/Monat für Tools/Ads? Einmal-Budget für MVP?
2. **Zeit:** Stunden/Woche solo? Team (Design/Content)?
3. **Zielgruppe:** Nur DE oder auch AT/CH? B2C only oder B2B (Handwerker/Hersteller)?
4. **Bisherige Projekte:** 12V-Planer live (12v-planer.de) — soll A als Erweiterung oder als neue Domain laufen? Markenname?
5. **Monetarisierung:** Affiliate + Pro-Export ok, oder lieber Abo/Leadgen?

_Hinweis: Alle Marktgrößen sind konservative Schätzungen für DE (KBA, BWE, Branchenreports) — vor Launch mit Ahrefs/Search-Volumen + 5 Interviews validieren (siehe §3)._
