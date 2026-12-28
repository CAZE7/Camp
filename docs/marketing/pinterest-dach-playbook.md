# Pinterest-Kanal-Playbook (DACH / `de-DE`) — 12v-planer.de

Dieses Playbook steuert den initialen Pinterest-Aufbau für `12v-planer.de`
ausschließlich auf Deutsch (`de-DE`) für den DACH-Raum (Deutschland, Österreich,
Schweiz). Es ergänzt `docs/marketing/erste-500-nutzer.md` um einen
reproduzierbaren, sprachlich konsistenten Pinterest-Workflow — **ohne**
Code-, Routing-, Metadaten- oder Static-Export-Änderungen an `CAZE7/Camp`.

---

## 1. Technische Ausgangslage & Leitplanken

### Verifizierte Basis in `CAZE7/Camp`

- **100 % deutschsprachige Auslieferung:** Alle 62 im Inventar geführten Routen
  (davon 59 in der Sitemap indexiert, 57 inhaltliche/Werkzeug-Routen plus
  `/impressum/` und `/datenschutz/`, siehe `lib/seo/inventory.ts`) liefern
  ausschließlich deutsche Inhalte mit `<html lang="de">`, `inLanguage: 'de-DE'`,
  `knowsLanguage: 'de'` und `areaServed` = Deutschland, Österreich, Schweiz
  (`app/layout.tsx`).
- **Keine englischen Routen oder `hreflang`-Alternativen:** Der zentrale
  Metadaten-Builder (`app/siteMetadata.ts`) setzt fest `openGraph.locale: 'de_DE'`
  und erzeugt keine `/en/`-Alternativen.
- **Sofort verlinkbare Vorlagen:** `lib/planner/templateCatalog.ts` bzw.
  `components/planner/templates.ts` stellt 8 fertige, deutschsprachige
  Schaltplan-Vorlagen (`minimalist`, `kastenwagen`, `autark`, `autark-24v`,
  `autark-48v`, `nvs-230v`, `ebl-retrofit`, `powerstation-hybrid`) für 12 V,
  24 V und 48 V als Deep-Links unter `/planer/?template=<slug>` bereit.
- **UTM-Erhalt im Planer:** `buildCleanEntryUrl()` in
  `components/planner/hooks/usePlannerEntryPlan.ts` entfernt beim Laden einer
  Vorlage ausschließlich `?template=` (und `#plan=`), lässt aber alle
  `utm_*`-Parameter in der Adresszeile erhalten.

### Verbindliche Kanal-Leitplanken (Launch-Phase)

1. **Ausschließlich Deutsch (`de-DE`):** 100 % der Pinnwände (Boards),
   Board-Beschreibungen, Pin-Titel, Pin-Beschreibungen, Bild-Overlays und
   Ziel-Keywords sind auf Deutsch für DACH-Suchintentionen verfasst.
2. **Keine englischen Boards oder Pins:** In der initialen Launch-Phase werden
   **0 englische Boards** und **0 englische Pins** angelegt oder geplant.
3. **Kein Mischsprach-Copy:** Keine zweisprachigen Titel/Beschreibungen und
   keine englischen Keywords („vanlife wiring diagram“, „camper electrical“) auf
   deutschen Boards — gemischtsprachige Metadaten verwirren die
   Pinterest-Ausspielung und erhöhen die Absprungrate auf deutschen Zielseiten.
4. **Keine Browser-Auto-Übersetzung als Ersatz:** Englische Pins dürfen nicht
   mit der Annahme veröffentlicht werden, dass Browser-Übersetzer die fehlenden
   `/en/`-Zielseiten ausgleichen.
5. **Keine Code-Änderungen:** Dieses Playbook verändert weder Routen noch
   UI-Texte, `app/layout.tsx`, `app/siteMetadata.ts` oder den Static Export.
6. **Fachliche Ehrlichkeit:** Keine erfundenen Norm- oder VDE-Aussagen; die
   Pin-Texte versprechen nur Funktionen, die der 12V-Planer und die Rechner
   tatsächlich liefern (konservative Planungshilfe, ersetzt keine Abnahme durch
   eine Elektrofachkraft).

---

## 2. UTM-Tagging & Messabhängigkeit

### Verbindliches UTM-Schema

Jede Pin-Ziel-URL auf `https://12v-planer.de` trägt konsistente
UTM-Parameter:

- **Standard-Route (ohne Query-Parameter):**
  `https://12v-planer.de/<pfad>/?utm_source=pinterest&utm_medium=organic&utm_campaign=<board_slug>`
- **Planer-Vorlagen-Deep-Link (mit `?template=`):**
  `https://12v-planer.de/planer/?template=<slug>&utm_source=pinterest&utm_medium=organic&utm_campaign=<board_slug>`

| Parameter      | Wert           | Zweck                                                          |
| -------------- | -------------- | -------------------------------------------------------------- |
| `utm_source`   | `pinterest`    | Eindeutige Kanalzuordnung im Web-Analytics                     |
| `utm_medium`   | `organic`      | Trennung von organischen Pins und späteren bezahlten Kampagnen |
| `utm_campaign` | `<board_slug>` | Zuordnung zu genau einer der 6 deutschen DACH-Pinnwände        |

### Aktuelle Messabhängigkeit (GA4-Freigabe)

- **Status auf `12v-planer.de`:** In `lib/sitePrivacy.ts` steht
  `GA4_PRIVACY_CONFIG` bewusst auf `retentionMonths: null` und
  `legallyReviewed: false`. Bis die Aufbewahrungsfrist der GA4-Property
  eingetragen und rechtlich freigegeben ist, lädt auf `12v-planer.de` kein
  GA4-Tag.
- **Was sofort messbar ist (Pinterest Analytics):** Impressionen, Saves
  (Merklisten-Einträge), Save-Rate, Outbound-Clicks auf `12v-planer.de` und
  Outbound-CTR je Board und je Pin.
- **Was nach GA4-Freigabe zusätzlich messbar wird:** Landing-Page-Engagement
  (Absprungrate, Engagement-Zeit) sowie Ereignisse wie `planner_start`,
  `calc_used` und `pdf_export` — die UTM-Parameter sind ab Pin 1 korrekt
  gesetzt und über `buildCleanEntryUrl()` bereits kompatibel, sodass ab Tag 1
  der GA4-Aktivierung ohne Nachbearbeitung sauber attribuiert wird.

---

## 3. Deutsche DACH-Boards, Keyword-Cluster & Routen-Mapping

Alle 57 inhaltlichen, sitemap-indexierten Routen aus `lib/seo/inventory.ts` sind
genau einem der 6 deutschen Boards zugeordnet (1:1 gespiegelt in
`lib/pinterest/dachCatalog.ts`). Priorität im Launch haben:

1. die **8 Planer-Vorlagen** (`lib/planner/templateCatalog.ts` / `components/planner/templates.ts`),
2. die **interaktiven Rechner** (`/elektrik-planung/`, `/rechner/*`,
   `/tools/dach/`, `/tools/heizung/`),
3. die **Beispiel-Schaltpläne** (`/beispiele/*`) und **Fahrzeug- & Praxis-Leitfäden** (`/camper-elektrik/*`).

### Board-Übersicht (6 deutsche Boards, 0 englische Boards)

| #   | `board_slug` (`utm_campaign`) | Deutscher Board-Titel                              | Deutsche Board-Beschreibung                                                                                                                                                                       | DACH-Keyword-Cluster (ausschließlich Deutsch)                                                                                                                                                                                                                                                                                                                                       | Priorisierte Ziel-Routen (`lib/seo/inventory.ts` & `templateCatalog.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --- | ----------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `schaltplan-vorlagen`         | 12V Schaltplan Vorlagen für Camper & Kastenwagen   | Kostenlose 12V-, 24V- und 48V-Schaltplan-Vorlagen für Kastenwagen, Sprinter, Ducato und Bulli. Direkt im Browser öffnen, anpassen und Querschnitte prüfen — ohne Anmeldung auf 12v-planer.de.     | `camper schaltplan 12v`, `wohnmobil schaltplan vorlage`, `kastenwagen elektrik schaltplan`, `camper schaltplan zeichnen programm`, `12v schaltplan bulli`, `24v 48v camper`, `sprinter ducato t6 elektrik`, `ebl nachrüsten`, `netzvorrangschaltung`                                                                                                                                | `/planer/` (inkl. `?template=wochenende`, `kastenwagen`, `autark`, `autark-24v`, `autark-48v`, `nvs-230v`, `ebl-retrofit`, `powerstation-hybrid`), `/camper-elektrik/schaltplan/`, `/camper-elektrik/schaltplan-programme/`, `/camper-elektrik/netzvorrangschaltung/`, `/camper-elektrik/ebl-integration/`, `/camper-elektrik/mercedes-sprinter/`, `/camper-elektrik/ford-transit-crafter/`, `/camper-elektrik/fiat-ducato/`, `/camper-elektrik/vw-t6/`                                                                                                                                                                                                        |
| 2   | `kabel-sicherungen-rechner`   | 12V Kabelquerschnitt, Spannungsfall & Sicherungen  | 12V-Kabelquerschnitt nach Ampere berechnen, Spannungsabfall unter 3 % halten und Sicherungen richtig dimensionieren. Online-Rechner, Tabellen und typische Elektrik-Fehler für den Camper-Ausbau. | `12v kabelquerschnitt berechnen`, `kabelquerschnitt tabelle 12v`, `spannungsabfall 12v rechner`, `camper sicherung berechnen`, `welche sicherung kabelquerschnitt`, `camper elektrik fehler`                                                                                                                                                                                        | `/elektrik-planung/`, `/rechner/`, `/rechner/spannungsabfall-12v/`, `/camper-elektrik/kabelquerschnitt/`, `/camper-elektrik/spannungsabfall/`, `/camper-elektrik/sicherungen/`, `/camper-elektrik/fehler/`                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 3   | `batterie-solar-autarkie`     | Camper Batterie (LiFePO4/AGM), Solar & Laden       | LiFePO4- oder AGM-Batteriekapazität berechnen, Solaranlage und MPPT-Laderegler auslegen, Ladebooster vergleichen und 230-V-Wechselrichter sicher im Wohnmobil planen.                             | `batteriekapazität camper berechnen`, `lifepo4 camper dimensionieren`, `lifepo4 umrüsten`, `agm oder lifepo4 wohnmobil`, `solaranlage camper berechnen`, `solartasche verschalten`, `mppt laderegler auslegen`, `ladebooster camper 30a`, `standby charger`, `kühlschrank 12v kabel`, `powerstation oder festverbau`, `wechselrichter camper berechnen`, `230v im camper landstrom` | `/rechner/batteriekapazitaet/`, `/rechner/solaranlage/`, `/rechner/wechselrichter/`, `/rechner/ladebooster/`, `/camper-elektrik/`, `/camper-elektrik/batterie/`, `/camper-elektrik/lifepo4/`, `/camper-elektrik/lifepo4-umruesten/`, `/camper-elektrik/agm/`, `/camper-elektrik/solar/`, `/camper-elektrik/mppt/`, `/camper-elektrik/solartasche-und-verschaltung/`, `/camper-elektrik/laden/`, `/camper-elektrik/ladebooster/`, `/camper-elektrik/standby-charger/`, `/camper-elektrik/wechselrichter/`, `/camper-elektrik/230v/`, `/camper-elektrik/stromverbrauch/`, `/camper-elektrik/kuehlschrank-12v/`, `/camper-elektrik/powerstation-oder-festverbau/` |
| 4   | `beispiel-schaltplaene`       | Fertige Camper-Schaltpläne & Beispiel-Setups       | Praxisnahe Beispiel-Schaltpläne für den Camper-Selbstausbau: vom einfachen Wochenend-Bulli über den autarken Kastenwagen bis zum großen Winter-Autark-Setup mit Landstrom und Dokumentation.      | `camper schaltplan beispiel`, `autarker kastenwagen elektrik`, `wochenend camper elektrik`, `wohnmobil autark setup`, `camper elektrik dokumentieren`                                                                                                                                                                                                                               | `/beispiele/`, `/beispiele/wochenend-camper/`, `/beispiele/autarker-kastenwagen/`, `/beispiele/grosses-autark-setup/`, `/beispiele/autark-24v/`, `/beispiele/expedition-48v/`, `/beispiele/netzvorrangschaltung-230v/`, `/beispiele/ebl-nachruestung/`, `/beispiele/powerstation-hybrid/`, `/camper-ausbau/`                                                                                                                                                                                                                                                                                                                                                   |
| 5   | `dach-heizung-rechner`        | Camper Dachplanung & Standheizung berechnen        | Solarpanels und Dachluken maßstabsgetreu auf dem Kastenwagen-Dach anordnen und die nötige Heizleistung (2 kW vs. 4 kW Diesel-Standheizung) nach Fahrzeuggröße und Dämmung berechnen.              | `camper dach planen solar dachluke`, `kastenwagen dachbelegung`, `heizlastrechner camper`, `standheizung 2kw oder 4kw`, `diesel standheizung stromverbrauch camper`                                                                                                                                                                                                                 | `/tools/dach/`, `/tools/heizung/`, `/heizung-daemmung/`, `/heizung-daemmung/diesel-standheizung/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 6   | `camper-selbstausbau-guides`  | Camper Selbstausbau: Fahrplan, Holzbau & Zulassung | Strukturierter Camper-Selbstausbau in der richtigen Reihenfolge: Ausbau-Fahrplan der Gewerke, Technik und Normen, Möbelbau aus Holz und Voraussetzungen für die Wohnmobilzulassung im DACH-Raum.  | `camper ausbau reihenfolge`, `camper selbstausbau anleitung`, `holzausbau camper möbelbau`, `wohnmobilzulassung voraussetzungen`, `kastenwagen ausbau planen`                                                                                                                                                                                                                       | `/`, `/guides/`, `/guides/ausbau-fahrplan/`, `/guides/camper-ausbauguide/`, `/guides/holzausbau/`, `/wohnmobilzulassung/`, `/ueber-12v-planer/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

### Ausgeschlossene Routen (nicht als Pin-Ziel verwenden)

Die folgenden 5 Routen aus `lib/seo/inventory.ts` werden **bewusst nicht** auf
Pinterest verlinkt:

| Pfad                    | Status in `lib/seo/inventory.ts` | Grund für Ausschluss                                      |
| ----------------------- | -------------------------------- | --------------------------------------------------------- |
| `/impressum/`           | `index` (Sitemap, `rechtliches`) | Rechtliche Pflichtseite, keine Pinterest-Suchintention    |
| `/datenschutz/`         | `index` (Sitemap, `rechtliches`) | Rechtliche Pflichtseite, keine Pinterest-Suchintention    |
| `/ueber-werft/`         | Weiterleitung (nicht in Sitemap) | Alt-Adresse, leitet auf `/ueber-12v-planer/` weiter       |
| `/ueber-elektroplaner/` | Weiterleitung (nicht in Sitemap) | Alt-Adresse, leitet auf `/ueber-12v-planer/` weiter       |
| `/ki-assistent/`        | `noindex` (nicht in Sitemap)     | Lesezeichen-Einstiegsseite ohne eigenen Zielseiten-Inhalt |

---

## 4. Launch-Pin-Plan (20 Pins, 1-zu-1-Routen-Mapping)

Jeder geplante Launch-Pin bildet **exakt 1-zu-1** eine verifizierte deutsche
Route (bzw. einen verifizierten Template-Deep-Link aus
`components/planner/templates.ts`) ab. Alle Titel, Beschreibungen und
Bild-Overlays sind rein deutsch (`de-DE`).

### Welle 1: Die 8 Planer-Vorlagen (`schaltplan-vorlagen`)

| Pin-ID | Board (`utm_campaign`) | Deutscher Pin-Titel                                                   | Deutsche Pin-Beschreibung                                                                                                                                                                                                   | Deutscher Bild-Overlay-Text (2:3)                                       | Bildquelle                                      | Verifizierte Ziel-URL mit UTM                                                                                                         |
| ------ | ---------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| P-01   | `schaltplan-vorlagen`  | Autarker Kastenwagen: 12V-Schaltplan für Ducato & Sprinter            | Fertige 12V-Schaltplan-Vorlage für Kastenwagen: 100 Ah LiFePO4, 200 W Solar mit MPPT, 30 A Ladebooster, Sicherungskasten und 500 W Wechselrichter. Direkt im Browser öffnen und kostenlos anpassen — ohne Anmeldung.        | 12V-Schaltplan Kastenwagen · 100 Ah LiFePO4 + 200 W Solar + Ladebooster | `public/pins/blueprint-kastenwagen.png`         | `https://12v-planer.de/planer/?template=kastenwagen&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen`         |
| P-02   | `schaltplan-vorlagen`  | Wochenend-Camper & Bulli: Einfacher 12V-Schaltplan ohne 230 V         | Minimalistischer 12V-Schaltplan für Minicamper und Bulli: Zweitbatterie, Sicherungskasten, LED-Licht, USB-Anschlüsse und Kompressor-Kühlbox. Querschnitte und Sicherungen werden automatisch mitgeprüft.                    | Einfacher 12V-Schaltplan für Bulli & Minicamper · ohne 230 V            | `public/pins/blueprint-minimalist.png`          | `https://12v-planer.de/planer/?template=wochenende&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen`          |
| P-03   | `schaltplan-vorlagen`  | Großes Autark-Setup: Camper-Schaltplan für Winter & lange Standzeiten | Vollständiger Schaltplan für autarkes Wohnmobil-Camping: 200 Ah LiFePO4, 400 W Solar, Ladebooster, Landstrom, Standheizung und 600 W Wechselrichter. Jetzt im kostenlosen 12V-Planer öffnen und auf deinen Camper anpassen. | Großes Autark-Setup · 200 Ah LiFePO4 · 400 W Solar · Landstrom          | `public/pins/blueprint-autark.png`              | `https://12v-planer.de/planer/?template=autark&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen`              |
| P-04   | `schaltplan-vorlagen`  | 24V-Bordnetz im Camper: Autark-Schaltplan mit 1200 W Wechselrichter   | Warum große Camper auf 24 V setzen: dünnere Kabel bei hoher Leistung. Fertige Vorlage mit 200 Ah LiFePO4 (25,6 V), 400 W Solar, 20 A Ladebooster, Landstrom und 1200 W Wechselrichter direkt im Browser testen.             | 24V-Camper-Schaltplan · 200 Ah (25,6 V) · 1200 W Wechselrichter         | `public/pins/blueprint-autark-24v.png`          | `https://12v-planer.de/planer/?template=autark-24v&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen`          |
| P-05   | `schaltplan-vorlagen`  | Expedition 48V: Schaltplan für 800 W Solar & 2000 W Wechselrichter    | 48V-Schaltplan-Vorlage für Expeditionsmobil und große Autark-Camper: 100 Ah LiFePO4 (51,2 V), 800 W Solar, 15 A Ladebooster, Landstrom und 2000 W Wechselrichter. Querschnitte und Sicherungen live im Browser prüfen.      | 48V-Expeditions-Schaltplan · 800 W Solar · 2000 W Wechselrichter        | `public/pins/blueprint-autark-48v.png`          | `https://12v-planer.de/planer/?template=autark-48v&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen`          |
| P-05a  | `schaltplan-vorlagen`  | 230 V mit Netzvorrangschaltung (NVS): Landstrom & Wechselrichter      | Netzvorrangschaltung (NVS) im Camper richtig verkabeln: Landstrom 16 A, Ladegerät vor der NVS, 600-W-Wechselrichter mit FI/LS Typ B und 200 Ah LiFePO4 — kostenlose Vorlage im 12V-Planer.                                  | 230 V mit Netzvorrangschaltung · Landstrom & Wechselrichter sicher      | `public/pins/blueprint-nvs-230v.png`            | `https://12v-planer.de/planer/?template=nvs-230v&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen`            |
| P-05b  | `schaltplan-vorlagen`  | EBL-Nachrüstung im Serienfahrzeug: LiFePO4, Booster & SmartShunt      | EBL-Umbau für Schaudt EBL & CBE DS300: 200 Ah LiFePO4, SmartShunt, 30 A Ladebooster im Bypass, 200 W Solar mit MPPT und Bestands-EBL-Verteilung — direkt als Vorlage im 12V-Planer.                                         | EBL-Nachrüstung · LiFePO4 + Ladebooster im Bypass + SmartShunt          | `public/pins/blueprint-ebl-retrofit.png`        | `https://12v-planer.de/planer/?template=ebl-retrofit&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen`        |
| P-05c  | `schaltplan-vorlagen`  | Powerstation Hybrid im Camper: 2048 Wh mit Solar & 12-V-Verteiler     | Powerstation Hybrid im Camper planen: 2048 Wh LiFePO4 mit 200 W Solar (Kalt-Voc-Prüfung), 800-W-Lichtmaschinenlader, 12-V-Verteiler und 230-V-IT-Netz-Prüfung — kostenlose Vorlage auf 12v-planer.de.                       | Powerstation Hybrid · 2 kWh + 200 W Solar + 12-V-Verteilung             | `public/pins/blueprint-powerstation-hybrid.png` | `https://12v-planer.de/planer/?template=powerstation-hybrid&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen` |

### Welle 2: Interaktive Rechner (`kabel-sicherungen-rechner`, `batterie-solar-autarkie`, `dach-heizung-rechner`)

| Pin-ID | Board (`utm_campaign`)      | Deutscher Pin-Titel                                                        | Deutsche Pin-Beschreibung                                                                                                                                                                                                     | Deutscher Bild-Overlay-Text (2:3)                                       | Bildquelle                                   | Verifizierte Ziel-URL mit UTM                                                                                                       |
| ------ | --------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| P-06   | `kabel-sicherungen-rechner` | Camper-Elektrik berechnen: 12V-Kabelquerschnitt & Absicherung online       | 12V-Kabelquerschnitt nach Spannungsfall und Strombelastbarkeit berechnen, passende Sicherung ablesen und anschließend den kompletten Schaltplan zeichnen — kostenlos und ohne Registrierung auf 12v-planer.de.                | 12V-Kabelquerschnitt & Sicherung berechnen · kostenloser Online-Rechner | `public/pins/rechner-elektrik-planung.png`   | `https://12v-planer.de/elektrik-planung/?utm_source=pinterest&utm_medium=organic&utm_campaign=kabel-sicherungen-rechner`            |
| P-07   | `kabel-sicherungen-rechner` | Alle Rechner für den Camper-Ausbau: Elektrik, Solar & Heizlast             | Alle kostenlosen Online-Rechner für deinen Camper-Ausbau an einem Ort: Kabelquerschnitt, Spannungsabfall 12 V, Batteriekapazität, Solaranlage, Wechselrichter, Dachplanung und Heizlast. Direkt im Browser nutzbar.           | Camper-Ausbau Rechner-Sammlung · Kabel · Batterie · Solar · Heizung     | `public/pins/rechner-uebersicht.png`         | `https://12v-planer.de/rechner/?utm_source=pinterest&utm_medium=organic&utm_campaign=kabel-sicherungen-rechner`                     |
| P-08   | `kabel-sicherungen-rechner` | Spannungsabfall 12V online berechnen: 3-%-Grenze sofort prüfen             | Wie viel Spannung geht auf deiner 12V-Leitung verloren? Gib Strom, Kabellänge und Querschnitt ein und prüfe Hin- und Rückleitung sofort gegen die 3-%-Planungsgrenze — inklusive Empfehlung für den nächsten Normquerschnitt. | Spannungsabfall 12 V berechnen · Hin- & Rückleitung gegen 3 % prüfen    | `public/pins/rechner-spannungsabfall.png`    | `https://12v-planer.de/rechner/spannungsabfall-12v/?utm_source=pinterest&utm_medium=organic&utm_campaign=kabel-sicherungen-rechner` |
| P-09   | `batterie-solar-autarkie`   | Batteriekapazität im Camper berechnen: Wie viel Ah brauchst du wirklich?   | Berechne deine benötigte Batteriekapazität in Ah aus Tagesverbrauch, Autarkietagen und Batteriechemie (LiFePO4, AGM, Gel, Nassblei). Mit Temperatur- und Sicherheitsreserve für 12 V, 24 V und 48 V.                          | Wie viel Ah Batterie im Camper? · LiFePO4 vs. AGM Rechner               | `public/pins/rechner-batteriekapazitaet.png` | `https://12v-planer.de/rechner/batteriekapazitaet/?utm_source=pinterest&utm_medium=organic&utm_campaign=batterie-solar-autarkie`    |
| P-10   | `batterie-solar-autarkie`   | Solaranlage für den Camper berechnen: Wp-Leistung & MPPT-Laderegler        | Wie viel Watt Solar aufs Camper-Dach? Berechne die nötige Modulleistung in Wp nach Tagesverbrauch und Jahreszeit, schätze den Tagesertrag ab und lies den passenden MPPT-Laderegler-Strom direkt ab.                          | Solaranlage Camper berechnen · Wie viel Wp + passender MPPT-Regler      | `public/pins/rechner-solaranlage.png`        | `https://12v-planer.de/rechner/solaranlage/?utm_source=pinterest&utm_medium=organic&utm_campaign=batterie-solar-autarkie`           |
| P-11   | `batterie-solar-autarkie`   | Wechselrichter-Größe im Camper berechnen: Dauerleistung & Kabelquerschnitt | 230-V-Verbraucher im Wohnmobil zusammenstellen, empfohlene Wechselrichter-Leistung inklusive Wirkungsgrad berechnen und direkt den DC-Eingangsstrom sowie Kabelquerschnitt und Sicherung prüfen.                              | Wechselrichter-Rechner Camper · Leistung · DC-Strom · Kabelquerschnitt  | `public/pins/rechner-wechselrichter.png`     | `https://12v-planer.de/rechner/wechselrichter/?utm_source=pinterest&utm_medium=organic&utm_campaign=batterie-solar-autarkie`        |
| P-12   | `dach-heizung-rechner`      | Camper Dach-Planer: Solarpanels & Dachluken maßstabsgetreu platzieren      | Plane deine Kastenwagen-Dachbelegung vor dem ersten Ausschnitt: Fahrzeugvorlage wählen, Solarpanels, Dachluken und Kabeldurchlässe platzieren, Randabstände prüfen und die Gesamtleistung in Watt direkt ablesen.             | Camper Dach-Planer · Solarpanels & Dachluken maßstabsgetreu planen      | `public/pins/rechner-dach-planer.png`        | `https://12v-planer.de/tools/dach/?utm_source=pinterest&utm_medium=organic&utm_campaign=dach-heizung-rechner`                       |
| P-13   | `dach-heizung-rechner`      | Heizlastrechner Camper: Reicht eine 2-kW- oder 4-kW-Standheizung?          | Berechne die Heizlast für deinen Camper aus Fahrzeugmaßen, Dämmstärke und Außentemperatur. Vergleiche 2-kW- und 4-kW-Standheizungen (z. B. Autoterm) und übergib den Strombedarf direkt an den 12V-Planer.                    | Standheizung Camper: 2 kW oder 4 kW? · Kostenloser Heizlast-Rechner     | `public/pins/rechner-heizlast.png`           | `https://12v-planer.de/tools/heizung/?utm_source=pinterest&utm_medium=organic&utm_campaign=dach-heizung-rechner`                    |

### Welle 3: Die Beispiel-Schaltpläne (`beispiel-schaltplaene`)

| Pin-ID | Board (`utm_campaign`)  | Deutscher Pin-Titel                                                      | Deutsche Pin-Beschreibung                                                                                                                                                                                              | Deutscher Bild-Overlay-Text (2:3)                                     | Bildquelle                              | Verifizierte Ziel-URL mit UTM                                                                                                      |
| ------ | ----------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| P-14   | `beispiel-schaltplaene` | Wochenend-Camper Schaltplan-Beispiel: 100 Ah AGM ohne 230 V              | Kompletter Beispiel-Schaltplan für den Wochenend-Camper ohne Landstrom: Aufbau, Bauteile, Kabelquerschnitte und Sicherungen verständlich erklärt — mit Direktlink zum Öffnen und Anpassen im 12V-Planer.               | Beispiel-Schaltplan: Wochenend-Camper · 100 Ah AGM · ohne 230 V       | `public/pins/blueprint-minimalist.png`  | `https://12v-planer.de/beispiele/wochenend-camper/?utm_source=pinterest&utm_medium=organic&utm_campaign=beispiel-schaltplaene`     |
| P-15   | `beispiel-schaltplaene` | Kastenwagen-Schaltplan Beispiel: LiFePO4, 200 W Solar & 30 A Ladebooster | Das beliebteste Kastenwagen-Setup im Detail: 100 Ah LiFePO4, 200 W Solar, MPPT-Regler, Ladebooster und 500 W Wechselrichter. Alle Querschnitte und Sicherungen nachvollziehbar dokumentiert und direkt editierbar.     | Beispiel-Schaltplan: Autarker Kastenwagen · LiFePO4 + Solar + Booster | `public/pins/blueprint-kastenwagen.png` | `https://12v-planer.de/beispiele/autarker-kastenwagen/?utm_source=pinterest&utm_medium=organic&utm_campaign=beispiel-schaltplaene` |
| P-16   | `beispiel-schaltplaene` | Großes Autark-Setup Beispiel: 200 Ah LiFePO4, 400 W Solar & Landstrom    | Vollständiges Beispiel für wintertaugliche Camper-Elektrik mit 230-V-Landstrom, 400 W Solar, Ladebooster, Standheizung und Wechselrichter. Aufbau Schritt für Schritt erklärt und per Klick in den Planer übernehmbar. | Beispiel-Schaltplan: Großes Autark-Setup · 200 Ah + 400 W + Landstrom | `public/pins/blueprint-autark.png`      | `https://12v-planer.de/beispiele/grosses-autark-setup/?utm_source=pinterest&utm_medium=organic&utm_campaign=beispiel-schaltplaene` |

### Welle 4: Tabellen, Checklisten & Ausbau-Leitfäden (`kabel-sicherungen-rechner`, `camper-selbstausbau-guides`, `schaltplan-vorlagen`, `batterie-solar-autarkie`)

| Pin-ID | Board (`utm_campaign`)       | Deutscher Pin-Titel                                                | Deutsche Pin-Beschreibung                                                                                                                                                                                                | Deutscher Bild-Overlay-Text (2:3)                                   | Bildquelle                                       | Verifizierte Ziel-URL mit UTM                                                                                                                      |
| ------ | ---------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| P-17   | `kabel-sicherungen-rechner`  | Kabelquerschnitt-Tabelle 12V nach Ampere: Werte, Formel & Rechner  | Welche Kabeldicke bei wie viel Ampere und Meter Kabellänge? Die übersichtliche 12V-Kabelquerschnitt-Tabelle (1,5 bis 70 mm²) mit Rechenformel und direktem Online-Rechner für deinen Camper-Ausbau.                      | 12V Kabelquerschnitt-Tabelle · Ampere × Länge → mm² auf einen Blick | `public/pins/kabelquerschnitt-12v.png`           | `https://12v-planer.de/camper-elektrik/kabelquerschnitt/?utm_source=pinterest&utm_medium=organic&utm_campaign=kabel-sicherungen-rechner`           |
| P-18   | `kabel-sicherungen-rechner`  | Sicherung berechnen (12V): Größe, Einbauort & Bauform im Camper    | Sicherungen schützen das Kabel, nicht das Gerät: So bestimmst du die richtige Sicherungsgröße (so groß wie nötig, so klein wie möglich), wählst MIDI/MEGA/ATO und setzt sie nah genug an der Batterie.                   | 12V Sicherungen im Camper · Größe, Bauform & richtiger Einbauort    | `public/pins/sicherungen-12v.png`                | `https://12v-planer.de/camper-elektrik/sicherungen/?utm_source=pinterest&utm_medium=organic&utm_campaign=kabel-sicherungen-rechner`                |
| P-19   | `kabel-sicherungen-rechner`  | Die 15 häufigsten Elektrik-Fehler im Camper-Selbstausbau vermeiden | Zu dünne Kabel, fehlende Hauptsicherung, falscher Einbauort oder unterdimensionierter Wechselrichter: Diese 15 typischen Fehler beim Camper-Selbstausbau erkennst du vor dem Einbau und prüfst sie direkt im 12V-Planer. | 15 Elektrik-Fehler im Camper · Checkliste vor dem Einbau            | `public/pins/elektrik-fehler-checkliste.png`     | `https://12v-planer.de/camper-elektrik/fehler/?utm_source=pinterest&utm_medium=organic&utm_campaign=kabel-sicherungen-rechner`                     |
| P-20   | `camper-selbstausbau-guides` | Camper Ausbau-Fahrplan: Die richtige Reihenfolge aller Gewerke     | Vom Entkernen über Rostschutz, Fenster, Dämmung und 12V-Elektrik bis zum Möbelbau: die bewährte Reihenfolge für den Camper-Selbstausbau — inklusive der Fehler, die dich sonst zwei Schritte zurückwerfen.               | Camper Ausbau-Fahrplan · Alle Gewerke in der richtigen Reihenfolge  | `public/pins/ausbau-fahrplan-reihenfolge.png`    | `https://12v-planer.de/guides/ausbau-fahrplan/?utm_source=pinterest&utm_medium=organic&utm_campaign=camper-selbstausbau-guides`                    |
| P-21   | `schaltplan-vorlagen`        | Mercedes Sprinter Elektrik (L1–L4): Sitzkasten, EK1 & Booster      | Mercedes Sprinter (906/907/VS30) Elektrik planen: Sitzkasten, EK1-Klemmleiste, PSM/D+, Dachmaße und gerechnete Ladebooster-Querschnitte für L1 bis L4 — 12v-planer.de.                                                   | Mercedes Sprinter Elektrik · L1–L4 Dachmaße & Booster-Querschnitte  | `public/pins/guide-mercedes-sprinter.png`        | `https://12v-planer.de/camper-elektrik/mercedes-sprinter/?utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen`                |
| P-22   | `schaltplan-vorlagen`        | Ford Transit, VW Crafter & MAN TGE Elektrik planen                 | Ford Transit, VW Crafter & MAN TGE Elektrik planen: Euro-6d-Temp-Ladebooster, CBE DS300-TR, BMS-Massepunkt und Leitungslängen für L2H2 und L3H3 — 12v-planer.de.                                                         | Ford Transit, VW Crafter & MAN TGE · Euro-6-Booster & Kabelwege     | `public/pins/guide-ford-transit-crafter.png`     | `https://12v-planer.de/camper-elektrik/ford-transit-crafter/?utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen`             |
| P-23   | `schaltplan-vorlagen`        | Fiat Ducato Elektrik (L1H1–L4H2): Sitzkonsole & Kabelwege          | Fiat Ducato, Boxer & Jumper Elektrik planen: Platz unter der Sitzkonsole, Dachmaße, Kabelwege von L1H1 bis L4H2, D+-Signal und Ladebooster-Querschnitte — 12v-planer.de.                                                 | Fiat Ducato Elektrik · Sitzkonsole, Dachmaße & Booster-Querschnitte | `public/pins/guide-fiat-ducato.png`              | `https://12v-planer.de/camper-elektrik/fiat-ducato/?utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen`                      |
| P-24   | `schaltplan-vorlagen`        | VW T6 & T6.1 Elektrik (KR & LR): Zweitbatterie & Landstrom         | VW T6 und T6.1 Elektrik planen: Zweitbatterie unter dem Fahrersitz, Landstrom-Kabeleinführung, SmartShunt, Euro-6-Ladebooster und Maße für KR und LR — 12v-planer.de.                                                    | VW T6 & T6.1 Elektrik · Zweitbatterie, Maße KR/LR & Ladebooster     | `public/pins/guide-vw-t6.png`                    | `https://12v-planer.de/camper-elektrik/vw-t6/?utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen`                            |
| P-25   | `batterie-solar-autarkie`    | 12-V-Kühlschrank im Camper: Kabelquerschnitt & Sicherung           | 12-V-Kühlschrank im Camper richtig anschließen: Kabelquerschnitt und Sicherung für Kompressor und Absorber, Batteriewächter verstehen und Abschaltungen vermeiden — 12v-planer.de.                                       | 12-V-Kühlschrank · Kabelquerschnitte für Kompressor & Absorber      | `public/pins/guide-kuehlschrank-12v.png`         | `https://12v-planer.de/camper-elektrik/kuehlschrank-12v/?utm_source=pinterest&utm_medium=organic&utm_campaign=batterie-solar-autarkie`             |
| P-26   | `batterie-solar-autarkie`    | Solartasche & Solarmodule: Reihe (2s1p) vs. Parallel (1s2p)        | Solartasche und Solarmodule im Camper verschalten: Reihe (2s1p) vs. Parallel (1s2p), Kalt-Voc bei Frost, MPPT-Anlaufspannung und Kabelquerschnitt — 12v-planer.de.                                                       | Solartasche & Solarmodule · Reihe (2s1p) vs. Parallel (1s2p)        | `public/pins/guide-solartasche-verschaltung.png` | `https://12v-planer.de/camper-elektrik/solartasche-und-verschaltung/?utm_source=pinterest&utm_medium=organic&utm_campaign=batterie-solar-autarkie` |
| P-27   | `batterie-solar-autarkie`    | AGM auf LiFePO4 umrüsten: Checkliste, BMS & SmartShunt             | AGM auf LiFePO4 im Camper umrüsten: Checkliste für EBL, Ladebooster, Hauptsicherung, Kälteschutz, BMS-Abschaltungen (OVP/UVP) und SmartShunt — 12v-planer.de.                                                            | AGM auf LiFePO4 umrüsten · 5 Prüfpunkte, BMS & SmartShunt           | `public/pins/guide-lifepo4-umruesten.png`        | `https://12v-planer.de/camper-elektrik/lifepo4-umruesten/?utm_source=pinterest&utm_medium=organic&utm_campaign=batterie-solar-autarkie`            |
| P-28   | `batterie-solar-autarkie`    | Standby-Charger im Camper: Starterbatterie richtig erhalten        | Standby-Charger im Camper richtig anschließen: Kabelquerschnitt für 2–5 A, beidseitige Absicherung an beiden Batteriepolen und LiFePO4-Ruhespannungsfalle — 12v-planer.de.                                               | Standby-Charger · Querschnitte & Doppel-Absicherung im Winterlager  | `public/pins/guide-standby-charger.png`          | `https://12v-planer.de/camper-elektrik/standby-charger/?utm_source=pinterest&utm_medium=organic&utm_campaign=batterie-solar-autarkie`              |
| P-29   | `batterie-solar-autarkie`    | Powerstation oder 12-V-Festverbau im Camper?                       | Powerstation oder 12-V-Festverbau im Camper? Ehrlicher Vergleich zu Ladeleistung, 12-V-Ausgang, 230-V-IT-Netz, Kosten und Erweiterbarkeit — 12v-planer.de.                                                               | Powerstation oder 12-V-Festverbau · 5 Entscheidungskriterien        | `public/pins/guide-powerstation-festverbau.png`  | `https://12v-planer.de/camper-elektrik/powerstation-oder-festverbau/?utm_source=pinterest&utm_medium=organic&utm_campaign=batterie-solar-autarkie` |

---

## 5. Operativer Workflow & Qualitätssicherung

### Format- & Design-Vorgaben (Pinterest DACH)

- **Seitenverhältnis:** Hochformat `2:3` (`1000 × 1500 px`, PNG oder WebP).
- **Visuelle Grundlage:** Echte Schaltplan-Exporte aus `12v-planer.de/planer/`
  (helles und dunkles Theme), reale Rechner-Ansichten und kompakte
  Kabelquerschnitt-/Sicherungs-Tabellen — keine generischen Stockfotos.
- **Typografie-Regel:** Maximal 8–12 Wörter im Bild-Overlay, hoher Kontrast,
  auf Smartphone-Breite (375 px) sofort lesbar; Domain-Signatur `12v-planer.de`
  dezent am unteren Rand.
- **Veröffentlichungsrhythmus:**
  - Woche 1–2: Alle 6 Boards anlegen und Launch-Wellen 1 & 2 (Pins P-01 bis
    P-13) gleichmäßig ausspielen (ca. 1 Pin/Tag).
  - Woche 3–4: Launch-Wellen 3 & 4 (Pins P-14 bis P-20) veröffentlichen, danach
    3–5 frische deutsche Pin-Varianten pro Woche auf die restlichen 20
    verifizierten Routen aus Abschnitt 3 (z. B. `/camper-elektrik/lifepo4/`,
    `/camper-elektrik/ladebooster/`, `/camper-elektrik/mppt/`,
    `/camper-elektrik/230v/`, `/guides/holzausbau/`, `/wohnmobilzulassung/`).

### Pre-Publish-Checkliste (vor jedem Batch)

- [ ] Board-Titel, Board-Beschreibung, Pin-Titel, Pin-Beschreibung und
      Bild-Overlay sind **zu 100 % auf Deutsch (`de-DE`)** — keine englischen
      Begriffe oder Keywords.
- [ ] Ziel-URL ist eine verifizierte, sitemap-indexierte Route aus
      `lib/seo/inventory.ts` (oder ein gültiger `?template=`-Deep-Link aus
      `components/planner/templates.ts`).
- [ ] Ziel-URL enthält exakt
      `utm_source=pinterest&utm_medium=organic&utm_campaign=<board_slug>` mit
      dem passenden Board-Slug.
- [ ] Zielseite im Browser geprüft: kein 404, keine Weiterleitung, Inhalt
      entspricht exakt dem Pin-Versprechen.

---

## 6. DACH Traction Gate & Review-Checkpoint (Go/No-Go vor Englisch-Expansion)

Englische Pinterest-Boards, englische Pins und eine etwaige Lokalisierung von
`12v-planer.de` (`/en/`-Routen, `hreflang`, übersetzte Planer-UI) bleiben
**gesperrt**, bis der deutsche DACH-Kanal seinen Produkt-Kanal-Fit über ein
explizites Traction Gate bewiesen hat.

### Review-Zeitplan

- **Tag 30 (Zwischen-Check):** Indexierung der Pins, erste Impressionen,
  Save-Rate je Board prüfen; schwache Overlays auf Deutsch nachschärfen.
- **Tag 60 (Zwischen-Check):** Top-3-Boards und Top-5-Zielrouten nach
  Outbound-Clicks identifizieren; neue Pin-Varianten auf Gewinner-Cluster
  konzentrieren.
- **Tag 90 (Formales Go/No-Go-Review):** Entscheidung über Fortführung,
  Skalierung oder Eröffnung einer `/en/`-Evaluierung anhand der folgenden
  Mindestschwellen (gemessen im letzten vollen 30-Tage-Fenster).

### Verbindliche DACH-Mindestschwellen (Monatsbasis, Tag 61–90)

| Metrik-Kategorie          | Kennzahl                                                                                                  | Mindestschwelle (Go-Gate)                                                          | Datenquelle                                                                |
| ------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| **Saves (Merklisten)**    | Monatliche Saves über alle 6 DACH-Boards                                                                  | **≥ 150 Saves / Monat**                                                            | Pinterest Analytics                                                        |
| **Save-Effizienz**        | Durchschnittliche Save-Rate (Saves / Impressionen)                                                        | **≥ 1,5 %**                                                                        | Pinterest Analytics                                                        |
| **Outbound-Clicks**       | Monatliche Klicks auf `12v-planer.de`                                                                     | **≥ 300 Outbound-Clicks / Monat**                                                  | Pinterest Analytics                                                        |
| **Outbound-CTR**          | Anteil Outbound-Clicks an Impressionen                                                                    | **≥ 1,0 %**                                                                        | Pinterest Analytics                                                        |
| **Landing-Page-Qualität** | Absprungrate & Engagement-Zeit bzw. Tool-Start (`planner_start` / `calc_used`) via `utm_source=pinterest` | **Bounce ≤ 65 %** UND (**Ø Engagement ≥ 60 s** ODER **≥ 15 % Tool-Interaktionen**) | GA4 nach Freigabe in `lib/sitePrivacy.ts` (bis dahin: _offen / blockiert_) |

### Entscheidungsmatrix am Tag-90-Checkpoint

- **GO (DACH skaliert → Englisch-Business-Case prüfen):** Alle 4
  Pinterest-Schwellen (Saves, Save-Rate, Outbound-Clicks, Outbound-CTR) sind
  erfüllt **und** die Landing-Page-Qualität ist nach GA4-Freigabe bestätigt.
  Erst dann wird ein separater Architektur-Entscheid (ADR) für `/en/`-Routen,
  `hreflang` und englische Planer-UI vorbereitet. Englische Pinterest-Boards
  starten erst **nach** Livegang echter englischer Zielseiten.
- **ITERATE (DACH optimieren, Englisch bleibt gesperrt):** Saves erreichen
  ≥ 75/Monat oder Outbound-Clicks ≥ 150/Monat, verfehlen aber das Go-Gate.
  Maßnahme: 60 weitere Tage Fokus auf die 2 stärksten deutschen Boards
  (typischerweise `schaltplan-vorlagen` und `kabel-sicherungen-rechner`),
  A/B-Tests bei deutschen Overlays und Rechner-Grafiken.
- **NO-GO (Kanal depriorisieren, keine Englisch-Investition):** Nach 90 Tagen
  und mindestens 60 veröffentlichten deutschen Pins liegen Saves < 75/Monat und
  Outbound-Clicks < 150/Monat. Maßnahme: Pinterest-Aufwand einfrieren und
  Kapazität zurück in SEO, Foren- und Community-Arbeit
  (`docs/marketing/erste-500-nutzer.md`) lenken.
