# Gesamtanalyse 12V-Planer: Schwachstellen, Volumen-Themen, Auslands-Vorbilder

**Stand: 10.12.2026 | Geprüft am Code, an 45 Seiten, am Markt und an 3 internationalen Vorbildern**

---

# TEIL A — Was gut ist (kurz, damit du es nicht kaputt reparierst)

| Bereich    | Befund                                                                  |
| ---------- | ----------------------------------------------------------------------- |
| Inventar   | 45 Seiten, eine Datenquelle, Sitemap abgeleitet                         |
| Verlinkung | 0 Waisenseiten, Ø 14,9 Verweise, Tiefe max. 2                           |
| Textmenge  | 1.000–3.400 Wörter/Seite — kein Thin Content                            |
| Schema     | WebPage, FAQPage, WebApplication, BreadcrumbList, Organization, Product |
| `llms.txt` | vorhanden und gepflegt                                                  |
| KI-Crawler | **nicht blockiert** (selten und richtig)                                |
| Rechner    | echte Rechenkerne (`electrical.ts` 923 Zeilen, `vde-standards.ts` 494)  |

Das ist technisch besser als 95 % der Nischenseiten. **Die Technik ist nicht das Problem.**

---

# TEIL B — Die 14 Schwachstellen (nach Schweregrad)

## 🔴 B1 — Das Thema ist zu klein (die Grundsatzschwäche)

**Befund:** Camper-Elektrik in Deutschland hat grob 10.000–30.000 Suchen/Monat über **alle** Unterthemen. Du hast davon den größten Teil abgedeckt. 45 Seiten × 30–120 Besucher = **1.400–5.400/Monat**, und das ist die Obergrenze des Themas, nicht deine Leistung.

**Marktdaten, die es verschärfen:**

- 1,9 Mio. Reisemobile/Caravans zugelassen (Bestand bleibt)
- Neuzulassungen Jan–Okt 2026: 77.839, **−7,6 %**; Reisemobile **−8,1 %** [1](https://www.promobil.de/tipps/kaufpause-statt-einbruch-warum-haendlerbestaende-den-markt-jetzt-praegen/)
- Übernachtungen 2025: 56 Mio. Campingplätze + 20 Mio. Stellplätze

**Interpretation, die zählt:** Der **Neukauf** schrumpft, der **Bestand** bleibt. Deine Zielgruppe verschiebt sich von „ich baue neu" zu **„ich rüste nach / repariere / tausche AGM gegen LiFePO4"**. Das ist eine Chance — aber nur, wenn deine Seiten diese Absicht bedienen.

**Fix:** Themenwechsel oder Themen-Erweiterung (Teil D). Kein SEO-Trick löst das.

## 🔴 B2 — Deine Rechenergebnisse sind für KI unsichtbar

`CalculatorRenderer` rendert clientseitig. Ein Crawler ohne JS sieht Formular, nie Ergebnis. Der zitierfähige Satz („10 A, 5 m, 2,5 mm² = 0,69 V = 5,7 % — zu viel") existiert nur im Browser.

**Fix:** 10–20 vorgerechnete Beispielzeilen pro Rechner als statische Tabelle im HTML.
**Aufwand:** 1 Tag/Rechner. **Wirkung:** hoch — das ist der Unterschied zwischen gefunden und zitiert.

## 🔴 B3 — Keine Monetarisierung (0 € pro Besucher)

Kein Amazon-Link, kein Affiliate, kein Produkt, kein Checkout. **Deine beste kommerzielle Seite ist `/camper-elektrik/ladebooster/` (3.375 Wörter, Marken, Preise, Kaufentscheidung) — und sie verdient nichts.**

**Fix:** 3 Affiliate-Blöcke auf 8 Seiten. **Aufwand: 2 Tage.** Höchster Wirkungsgrad aller Maßnahmen.

## 🔴 B4 — Keine E-Mail-Liste

45 Seiten Traffic, **null Erfassung**. Auf einer Rechner-Seite ist „Plan per E-Mail sichern" der natürlichste Opt-in der Welt. Ohne Liste gehört dir der Besucher nie.

**Fix:** Ein Feld, ein Anlass („Schaltplan als PDF per Mail"), Double-Opt-In.
**Warum kritisch:** Eine Liste konvertiert 20× besser als kalter Traffic [2](https://www.rechnerplus.de/blog-einnahmen-rechner) — und ist der einzige Kanal, der Google-Änderungen überlebt.

## 🟠 B5 — Du existierst außerhalb deiner Domain nicht

`sameAs`: ein GitHub-Repo und ein Reddit-Account. Kein Forumsthread, kein Video, kein Verzeichnis, keine Erwähnung.

**Das ist der Hauptgrund, warum KI dich nicht nennt.** Modelle zitieren, was mehrfach in ihrer Trainings- und Suchumgebung vorkommt.

**Fix:** 20 echte Erwähnungen in 6 Monaten (Reddit r/Camper, Camper-Foren, 3 YouTube-Videos, 2 Gastbeiträge, 2 Verzeichnisse).
**Aufwand: hoch. Wirkung: sehr hoch.**

## 🟠 B6 — Keine benennbare Expertise

`jsonLd.ts` sagt wörtlich: _„keine Autoren"_. 2026 der falsche Weg — Google und KI bewerten **wer** eine Normaussage macht.

**Fix:** Autorenseite mit Name, Foto, `Person`-Schema, ehrlicher Einordnung („Softwareentwickler, kein Elektriker — Quellen und Grenzen auf jeder Seite").
**Aufwand:** 1 Tag. **Wirkung:** hoch, auch für Vertrauen.

## 🟠 B7 — Keine Produktleiter

Du hast ein exzellentes kostenloses Werkzeug — und **nichts darüber**. Kein 9-€-Diagramm, kein 49-€-Paket, kein Kit. Die internationalen Vorbilder verdienen genau dort (Teil E).

## 🟠 B8 — Der Planer führt nirgendwohin

Nach dem Plan: kein Export, kein Konto, keine E-Mail, kein Produkt, kein Hinweis. Der wertvollste Moment („mein Plan ist fertig") verpufft.

**Fix:** „Plan als PDF" → E-Mail → danach Angebot für Dokumentationspaket.
**Aufwand:** 3–5 Tage. **Wirkung:** hoch.

## 🟠 B9 — Wettbewerber-Vergleich zu dünn

`/camper-elektrik/schaltplan-programme/` nennt 12V-Planer, **VoltPlan**, OCIP, draw.io, KiCad — das ist die einzige Seite mit Wettbewerber-Suchen. Aber 1.325 Wörter ohne Einzeltabellen pro Programm.

**Fix:** „VoltPlan Alternative", „OCIP Erfahrungen", „12V-Planer vs. VoltPlan" als eigene Seiten.
**Aufwand:** 3 Tage. **Wirkung:** mittel-hoch, weil Kaufabsicht auf schwachen Wettbewerb trifft.

## 🟡 B10 — Keine Kurzantworten

Deine Abschnitte argumentieren statt zu antworten. KI extrahiert den **ersten Satz nach der H2**.

**Fix:** je H2 ein 1–2-Satz-Fazit vorweg. 1 Tag für alle Seiten.

## 🟡 B11 — Kein Video, keine Community

Vorbilder: Prowse hat 1,15 Mio. Abonnenten und ein Forum, das seine Ads bezahlt. Du hast keinen Kanal und keine Kommentare.

**Fix:** 5 Bildschirmvideos (Planer bedienen), Kommentarfunktion optional.

## 🟡 B12 — Keine Datensätze

Deine Tabellen (Querschnitt, Derating, κ = 58) sind zitierbares Material — nicht als `Dataset` ausgezeichnet, nicht als separater Download.

## 🟡 B13 — Keine Aktualitätssignale

Kein sichtbares „Zuletzt geprüft", kein `dateModified`. 2 Stunden Arbeit.

## 🟡 B14 — Alte Marke, neue Marke

`alternateName: 'Elektroplaner Camper'` / `elektroplaner-camper.de` ist gepflegt — aber eine Suche nach „VoltPlan" findet dich nur über eine Unterseite. Marken-/Namenssuchen („12v planer", „voltplan alternative") brauchen eine **eigene Zielseite**.

---

# TEIL C — Warum Platz 1 kaum Besucher bringt (die Rechnung)

| Query                          | geschätzte Suchen/Monat | Platz 1 → Klicks (30 %) |
| ------------------------------ | ----------------------- | ----------------------- |
| kabelquerschnitt 12v berechnen | 300–800                 | 90–240                  |
| spannungsabfall 12v            | 200–500                 | 60–150                  |
| camper batterie berechnen      | 200–400                 | 60–120                  |
| ladebooster camper             | 500–1.000               | 150–300                 |
| **Summe Top-10**               | **~3.000–6.000**        | **~900–1.800**          |

**Das ist der ganze Markt.** Platz 1 ist nicht das Problem — die Nachfrage ist es. Wer das mit „mehr Content" lösen will, füllt ein Fass, das schon voll ist.

---

# TEIL D — Themen mit mehr Volumen (drei Ebenen)

## Ebene 1 — Gleiche Zielgruppe, andere Absicht (sofort, sicher)

Der Markt schrumpft beim Neukauf, wächst beim **Bestand**. 1,9 Mio. Fahrzeuge brauchen Nachrüstung, Reparatur, Tausch.

| Thema                       | Warum mehr Volumen                                       | Beispiel-Seiten                                                                         |
| --------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| **AGM → LiFePO4 umrüsten**  | Der größte Upgrade-Trend; Besitzer bestehender Fahrzeuge | „LiFePO4 nachrüsten: was muss getauscht werden", „Ladebooster bei LiFePO4 nötig?"       |
| **Fehlersuche / Reparatur** | Angst-Suchen, hohe Verweildauer, kaum gute Treffer       | „Sicherung fliegt raus Camper", „Batterie wird nicht geladen", „Kabelbrand Risiko"      |
| **Kosten**                  | Kaufabsicht, AI-Overview-arm                             | „Camper Elektrik Kosten", „Solaranlage nachrüsten Kosten", „LiFePO4 100Ah Preis"        |
| **Fahrzeug-spezifisch**     | 30 Fahrzeuge × 200–500 Suchen = 6.000–15.000             | „elektrik vw t6 ausbau" (schon als Lücke markiert!), Sprinter, Ducato, Transit, Crafter |
| **Gas & Zulassung**         | Pflichtthemen, jährlich gesucht                          | Gasprüfung, Wohnmobilzulassung, TÜV-Nachweise                                           |

**Realistisch:** +8.000–15.000 Besucher/Monat in 6 Monaten, wenn du 40–50 Seiten baust.

## Ebene 2 — Angrenzend, 10–30× Volumen (der eigentliche Hebel)

| Thema                              | Volumen (DE, grob) | Warum du gewinnen kannst                                  | Aufwand                       |
| ---------------------------------- | ------------------ | --------------------------------------------------------- | ----------------------------- |
| **Wallbox + §14a + Zählerschrank** | 100.000+           | dein VDE-Kern, transaktionale Intents, lokaler Wettbewerb | 12 Seiten, 4–6 Wochen         |
| **Balkonkraftwerk**                | 200.000+           | Rechner-Vorsprung möglich                                 | 10 Seiten, hoher Wettbewerb   |
| **PV + Speicher**                  | 200.000+           | Rechner + Speicherdimensionierung                         | 12 Seiten, starker Wettbewerb |
| **Wärmepumpe**                     | 150.000+           | Heizlastrechner existiert schon!                          | 8 Seiten                      |

**Wichtig:** Diese Themen haben Volumen **und** Geld (70–400 €/Lead, 30–80 €/Sale). Aber sie haben auch Portale. Dein Vorsprung ist der Rechner, nicht der Text.

## Ebene 3 — Nicht anfassen

| Thema                         | Warum nicht                                                                  |
| ----------------------------- | ---------------------------------------------------------------------------- |
| Wohnmobil mieten/kaufen       | mobile.de, promobil, ADAC dominieren; kein Rechenvorteil                     |
| Campingplätze/Stellplätze     | reine Verzeichnisse, kein Tool                                               |
| Definitionen („was ist MPPT") | 84–99 % AI-Overview [3](https://www.yotpo.com/blog/tools-find-new-keywords/) |

---

# TEIL E — Auslands-Vorbilder: was genau übertragbar ist

## Vorbild 1: EXPLORIST.life (USA) — die Produktleiter

**Das Modell, konkret:**

- **$9,99** pro Schaltplan-Diagramm (digitale PDF) [4](https://shop.explorist.life/shop/all-products/300-600ah-battery-bank-600w-1200w-solar-3000w-inverter-dc-dc-charger-wiring-diagram/)
- **$600** für ein individuelles Diagrammpaket (14 Seiten, auf ihre Bauteile zugeschnitten) — **gratis ab $4.000 Bestellwert** [5](https://shop.explorist.life/shop/all-products/services/custom-wiring-diagram/)
- **Bausätze** mit Victron-Komponenten (vierstellige Beträge), vorkonfektionierte Kabel
- Amazon-Affiliate + Victron-Trainer-Status
- Kostenlose „Interactive Solar Wiring Diagrams" als Einstieg

**Was du kopieren kannst — und es ist fast 1:1:**

| Explorist                         | Dein Äquivalent                                                                                                 |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| $9,99 Diagramm                    | **9 € „Plan-Paket"**: PDF mit Schaltplan, Stückliste, Querschnitten, Sicherungen                                |
| $600 Custom Packet                | **99–149 € „Planprüfung"**: du prüfst den eingesendeten Plan gegen deine Rechenkerne, lieferst Korrekturbericht |
| Bausätze                          | **Affiliate-Stückliste**: „Plan fertig → hier alle Teile kaufen" (Amazon + Fritz Berger + Reimo)                |
| Kostenlose Diagramme als Einstieg | hast du schon: der Planer                                                                                       |

**Das ist der wichtigste Fund der ganzen Analyse.** Du hast den Rechner, der die Stückliste erzeugt — genau das, was Explorist für $9,99 verkauft. **Du verschenkst es und monetarisierst es nicht.**

## Vorbild 2: FarOutRide (Kanada) — Rechner als Magnet

- Kostenlose Rechner: `van-electrical-calculator`, `wire-calc` [6](https://faroutride.com/12v-24v-48v/)
- Riesiges Build-Journal mit Kosten, Zeit, Teilelisten, Kommentaren
- Amazon-Affiliate offen deklariert
- **Eigenes Affiliate-Programm mit 8 %** für ihre eigenen Produkte (Diagramme, Guides) [7](https://faroutride.com/affiliates/)
- Selbstaussage: _„while our day jobs kickstarted our vanlife, FarOutRide.com turned it into a full time gig"_ [8](https://faroutride.com/two-years-vanlife/)

**Übertragbar:** Der **Build-Journal** fehlt dir komplett. Deine `beispiele/` sind statisch (3 Vorlagen) — FarOutRide zeigt 40 Bauschritte mit Kosten, Fehlern und Kommentaren. Das ist der Trust-Faktor, den ein Rechner allein nicht hat.

## Vorbild 3: Will Prowse / mobile-solarpower.com (USA) — Reichweite über Video + Forum

- 1,15 Mio. YouTube-Abonnenten, 169 Mio. Views, ~16.200 $/Monat YouTube-Ads (Modellschätzung) [9](https://vidiq.com/youtube-stats/channel/UCoj6RxIAQq8kmJme-5dnN0Q/)
- **35 Affiliate-Programme** parallel
- Forum mit Banner-Ads finanziert Hosting
- Review-Gebühren: **12.000–20.000 $** pro Video (Selbstauskunft)
- Selbstauskunft: **144.000 $/Monat Durchschnitt über 4 Jahre** [10](https://diysolarforum.com/threads/how-i-make-money-with-honest-youtube-reviews-my-business-model-and-history.110083/)

**Übertragbar — aber ehrlich:** Das ist ein 19-Jahres-Aufbau mit Gesicht und Kamera. **Nicht kopierbar für dich in 12 Monaten.** Kopierbar ist nur: _Testen statt beschreiben._ Deine „15 häufigsten Fehler"-Seite ist der Ansatz — daraus 5 Videos mit echten Messungen wäre der Anfang.

---

# TEIL F — Die Produktleiter für 12V-Planer (konkret)

| Stufe | Produkt                                                                      | Preis          | Aufwand               | Warum es funktioniert                                                                                                    |
| ----- | ---------------------------------------------------------------------------- | -------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 0     | Planer + Rechner                                                             | 0 €            | da                    | Magnet, SEO, Vertrauen                                                                                                   |
| 1     | **Plan-Paket als PDF** (Schaltplan, Stückliste, Querschnitte, Prüfliste)     | **9 €**        | 1 Woche               | löst „was kaufe ich" — Explorist-Beweis                                                                                  |
| 2     | **Anlagendokumentation** (für TÜV/Versicherung, mit Datum, Quellen, Grenzen) | **19 €**       | 1 Woche               | Pflichtbedarf, kein Wettbewerber hat sie                                                                                 |
| 3     | **Planprüfung** (Kunde schickt Plan, du prüfst gegen Rechenkerne)            | **49–99 €**    | manuell, 30 Min/Stück | „Human verification" — AI-Overview-sicher                                                                                |
| 4     | **Affiliate-Stückliste** (jeder Plan → kaufbare Teile)                       | 3–5 %          | 3 Tage                | Amazon 4–12 %, Fritz Berger 5 %, Reimo eigenes Programm [11](https://www.100partnerprogramme.de/p/fritz-berger-de-1861/) |
| 5     | **Custom-Plan-Paket** (individuell, wie Explorist $600)                      | **199–399 €**  | manuell               | hohe Marge, später                                                                                                       |
| 6     | B2B: Ausbauer/Werkstätten (Lizenz für den Rechner)                           | 99–299 €/Monat | 2 Monate              | wiederkehrend                                                                                                            |

**Realistische Monatsrechnung bei 5.000 Besuchern:**

- 1,5 % kaufen Stufe 1 (75 × 9 €) = **675 €**
- 0,3 % Stufe 2 (15 × 19 €) = **285 €**
- 0,05 % Stufe 3 (2,5 × 79 €) = **198 €**
- Affiliate (5 % klicken, 3 % kaufen, 60 € Warenkorb, 5 %) = **450 €**
- **Summe ≈ 1.600 €/Monat** — bei gleichem Traffic, der heute 0 € bringt.

---

# TEIL G — Der zusammengeführte 12-Monats-Plan

| Phase                  | Zeitraum   | Maßnahmen                                                                        | Ziel            |
| ---------------------- | ---------- | -------------------------------------------------------------------------------- | --------------- |
| **1. Ernten**          | Woche 1–2  | Affiliate auf 8 Seiten, 9-€-Plan-Paket, E-Mail-Capture im Planer                 | erste 100 €     |
| **2. KI-fähig**        | Woche 3–4  | statische Rechenbeispiele, Autor, Kurzantworten, `dateModified`, VoltPlan-Seiten | zitierbar       |
| **3. Bestand**         | Monat 2–4  | 40 Seiten: Umrüstung, Fehler, Kosten, Fahrzeug-spezifisch                        | 8–15k Besucher  |
| **4. Produkt**         | Monat 3–5  | Stufe 2 + 3 (Doku, Planprüfung), Build-Journal                                   | 600–900 €/Monat |
| **5. Zweiter Cluster** | Monat 5–9  | Wallbox/§14a, 12 Seiten mit derselben Maschinerie                                | 15–25k Besucher |
| **6. Reichweite**      | Monat 6–12 | 5 Videos, 20 Erwähnungen, Forum/Kommentare                                       | KI-Zitierung    |

**Erwartung, ehrlich:**

| Monat | Besucher | Ertrag        |
| ----- | -------- | ------------- |
| 1     | 2–4k     | 100–250 €     |
| 3     | 5–8k     | 400–700 €     |
| 6     | 10–15k   | 800–1.400 €   |
| 12    | 20–30k   | 1.500–2.500 € |

Das ist kein Vollzeit-Einkommen in Jahr 1. Es ist ein Asset, das in Jahr 2 trägt — **wenn** du die Produktleiter baust und nicht nur Seiten.

---

# TEIL H — Was du nicht tun solltest

1. **Mehr Camper-Elektrik-Detailseiten** ohne Produkt → Fass ist voll.
2. **Neue Domain** für ein zweites Thema → Autorität neu aufbauen ist der teuerste Fehler.
3. **Definitionsartikel** → AI-Overview frisst sie.
4. **Video-Kanal als Hauptstrategie** → 19 Jahre Vorsprung bei Prowse, nicht aufholbar.
5. **Lead-Verkauf an Handwerker** → braucht Vertrieb, den du nicht willst.

---

# TEIL I — Die drei Entscheidungen, die alles bestimmen

1. **Baust du die Produktleiter (9 € / 19 € / 79 €)?** → Wenn nein, bleibt es bei 150–300 €/Monat, egal wie viel SEO du machst.
2. **Erweiterst du auf Bestands-Umrüstung + Fahrzeuge (Ebene 1)?** → +8–15k Besucher, geringes Risiko.
3. **Gehst du in den Wallbox-Cluster (Ebene 2)?** → Der einzige Weg zu >1.500 €/Monat. Es ist ein anderes Thema, nicht nur mehr Seiten.

**Meine Empfehlung in einem Satz:** Erst ernten (Woche 1–2, Affiliate + 9-€-Paket), dann KI-fähig machen (Woche 3–4), dann Bestand ausbauen (Monat 2–4), dann Wallbox (ab Monat 5) — und die Produktleiter ist wichtiger als jede zusätzliche Seite.
