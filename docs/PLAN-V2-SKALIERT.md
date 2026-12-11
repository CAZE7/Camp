# Plan V2 — Skalierung auf 217 Seiten

**Stand: 10.12.2026 · Ersetzt Phase-1/2/3 aus `STRATEGIE-AUDITIERBAR-2026.md` · Annahme: Produktion mit KI, 1 Arbeitstag = 1 Lieferpaket**

> **KORREKTUR 10.12.2026 — dieser Plan ist abgestuft, nicht gestrichen.**
> Die Search Console weist für 01.08.–07.12.2026 **5 Klicks bei 982 Impressionen**
> (Ø Position 41,6) aus. Bei dieser Basis erzeugt Volumen keinen Traffic: Die 218.
> Seite landet wie die erste bei Position 40. **Vor Stufe C (Volumen) stehen
> Stufe A (Sichtbarkeit reparieren: `/wohnmobilzulassung/` neu, Spannungsabfall
> konsolidieren, 3 PDF-Link-Magnete, einbettbarer Rechner) und Stufe B (Autorität).**
> Details und Rechnung: `docs/MESSUNG-2026-12-10-WAS-DIE-ZAHLEN-AENDERN.md`.

---

## 0. Warum dieser Plan anders ist

Im V1-Plan war der Engpass **Schreiben**. Bei KI-Produktion ist Schreiben kostenlos. Der Engpass verschiebt sich auf vier andere Stellen:

| Engpass         | V1-Annahme             | Realität bei KI-Produktion                      | Konsequenz                                     |
| --------------- | ---------------------- | ----------------------------------------------- | ---------------------------------------------- |
| **Daten**       | vorhanden              | **fehlt** — 32 Fahrzeuge brauchen 32 Recherchen | Daten zuerst, Text danach                      |
| **Prüfung**     | 4 Seiten/Woche prüfbar | 170 Seiten sind **nicht** vollprüfbar           | automatisches Gate + Stichprobe                |
| **Indexierung** | egal                   | Google indexiert Neue Seiten **langsam**        | Rollout in Wellen, 20–25/Woche                 |
| **Nachfrage**   | unbegrenzt             | **gedeckelt** — 3.000–6.000 Suchen/Monat        | Volumen schlägt nicht linear auf Traffic durch |

**Der Plan wird nicht größer, weil mehr Text möglich ist. Er wird größer, weil mehr Daten erschließbar sind.**

---

## 1. Die vier Grenzen, die KI nicht verschiebt

### 1.1 Nachfrage

Kernvolumen Camper-Elektrik DE: grob **3.000–6.000 Suchen/Monat**. Longtail aus 170 Seiten: realistisch **+5.000–12.000 Suchen/Monat**, nicht +50.000.
→ **Jede Seite muss ≥ 30 Suchen/Monat haben oder einen einzigartigen Datenpunkt.** Sonst wird sie nicht gebaut.

### 1.2 Googles Spam-Policy (skalierte Inhalte)

Seit 2024 gilt „scaled content abuse" als Spam. 200 gleichförmige Seiten ohne Mehrwert = Deindexierungsrisiko für die **ganze Domain**.
→ **Gegenmittel:** Jede Seite endet in einem **vorbefüllten Rechner**, nicht in Prosa. Ein Rechner ist nicht durch einen KI-Absatz ersetzbar — das ist der Unterschied zwischen „Text über Fahrzeug X" und „Fahrzeugprofil X mit vorbereitetem Plan".

### 1.3 Indexierungsbudget

Neue Domain, wenig Autorität: Google crawlt **20–40 neue URLs/Woche** zuverlässig.
→ **Rollout: 20–25 Seiten/Woche**, 14 Tage Beobachtung, dann nächste Welle.

### 1.4 Prüfkapazität

170 Seiten × 20 Min. Vollprüfung = 57 Stunden. Nicht leistbar.
→ **Automatisches Gate prüft 15 Regeln**, Mensch prüft **jede 10. Seite vollständig** + jede Seite mit Zahlen aus externer Quelle.

**Ehrliche Konsequenz:** Bei 170 Seiten sinkt die Prüftiefe pro Seite. Das ist ein **bewusster Trade-off**, kein Versehen — und der Grund, warum der Rollout gestaffelt ist.

---

## 2. Cluster-Architektur: 5 Achsen, 172 neue Seiten

| Achse                     | Seiten  | Warum diese Achse                                                                   | Beispiel-URL                      |
| ------------------------- | ------- | ----------------------------------------------------------------------------------- | --------------------------------- |
| **A — Fahrzeuge**         | **32**  | höchste Kaufabsicht, geringste Konkurrenz, einzigartige Daten                       | `/fahrzeuge/vw-t6/`               |
| **B — Symptome/Diagnose** | **60**  | größter Longtail, höchste Wiederkehr, perfekt für KI-Zitate                         | `/fehler/sicherung-fliegt-raus/`  |
| **C — Komponenten**       | **40**  | kommerziell, Affiliate-fähig, hohe Wettbewerbsdichte → Differenzierung über Rechner | `/komponenten/ladebooster/`       |
| **D — Anlagen/Szenarien** | **28**  | „ich will X betreiben" — höchste Abschlussnähe, Planer-Anknüpfung                   | `/anlagen/kaffeevollautomat-12v/` |
| **E — Rechner**           | **12**  | Werkzeuge, nicht ersetzbar durch Text, stärkster Link-Köder                         | `/rechner/kabelweg/`              |
| **Summe**                 | **172** | + 45 bestehende = **217 Seiten**                                                    |                                   |

### 2.1 Achse A — Fahrzeuge (32)

T5 · T5.1 · T6 · T6.1 · Caddy · Crafter/Sprinter 906 · Sprinter 907 · Ducato 250 · Ducato 290 · Boxer · Jumper · Transit Custom · Transit Mk8 · Daily · Master · Movano · Vivaro/Trafic · Expert/Scudo · NV200 · Kangoo · Berlingo · Citan · Vito · California · Nugget · Marco Polo · Grand California · Karmann · Hymer-Basis · Pössl-Basis · Adria-Basis · Clever-Basis

**Seitenaufbau (fest):** Fahrzeugdaten → ab Werk verbaute Elektrik → bekannte Schwachstellen → Nachrüst-Empfehlung → **vorbefüllter Planer** → Quellen + Prüfdatum.

### 2.2 Achse B — Symptome (60)

Beispiele: Sicherung fliegt raus · Batterie lädt nicht · Licht flackert · Kühlschrank kühlt nicht · Wechselrichter piept · Solar lädt nicht · Landstrom löst FI aus · Radio geht aus · Pumpe läuft nicht · Batterie leer nach 2 Tagen · Spannung bricht ein · Ladebooster wird heiß · Starterbatterie leer · Trennrelais schaltet nicht · Panel bringt keine Leistung · … (60 Stück)

**Seitenaufbau:** Symptom → 5 Sofortprüfungen → Entscheidungsbaum → 8–12 Ursachen mit Messwert → wann zur Fachkraft → Quellen.

### 2.3 Achse C — Komponenten (40)

Ladebooster · MPPT · PWM · BMS · LiFePO4 · AGM · Gel · Wechselrichter · Trennrelais · Landstromanschluss · FI/RCD · Sicherungshalter · Kabel · Querschnitt · Shunt · Batteriemonitor · Solarpanel · Dachdurchführung · Dieselheizung · Kompressorkühlschrank · Wasserpumpe · Beleuchtung · USB-C-Netzteil · Starlink-Versorgung · E-Bike-Lader · Kaffeemaschine · Induktionsplatte · Klimaanlage · Heizstab · Boiler · …

### 2.4 Achse D — Anlagen (28)

„300 W Solar für 100 Ah" · „Kaffeevollautomat im Van" · „Starlink im Camper" · „E-Bikes laden" · „12 V-Klimaanlage" · „Induktionskochen" · „Wasserkocher" · „Fön betreiben" · „2 Personen 7 Tage autark" · …

### 2.5 Achse E — Rechner (12 neu)

Kabelweg-Länge · Dachbelegung Solar · Landstrom-Absicherung · Wechselrichter-Auslegung · Ladezeit · Autarkie-Tage · Spannungsabfall 24 V · Querschnitt 230 V · Sicherungsauswahl · MPPT-Dimensionierung · Kühlschrank-Verbrauch · Gesamt-Anlagen-Check

---

## 3. Das Datenmodell (das eigentliche Kernstück)

**Regel: Seiten werden nicht geschrieben — sie werden aus Daten erzeugt.** Text ist abgeleitet, Daten sind das Produkt.

### 3.1 Dateistruktur

```
data/
  vehicles/           32 × *.ts   → VehicleProfile
  symptoms/           60 × *.ts   → SymptomProfile
  components/         40 × *.ts   → ComponentProfile
  scenarios/          28 × *.ts   → ScenarioProfile
  sources.ts                     → zentrale Quellenliste (URL, Titel, Stand, Typ)
lib/
  content/
    generate.ts                    → Profile → ContentModule
    templates/
      vehicle.ts  symptom.ts  component.ts  scenario.ts
  seo/
    qaGate.ts                      → 15 Prüfregeln
```

### 3.2 Typen (verbindlich)

```ts
export type Source = {
  id: string; // "vwn-t61-aufbaurichtlinie"
  title: string;
  url?: string;
  publisher: string;
  date?: string; // ISO, Erscheinungs-/Standdatum
  kind: 'hersteller' | 'norm' | 'fachliteratur' | 'messung' | 'erfahrung';
};

export type VehicleProfile = {
  id: string; // "vw-t6"
  make: string;
  model: string;
  years: [number, number];
  battery: {
    location: string; // "Fahrersitzkonsole"
    type: 'agm' | 'gel' | 'nass' | 'lifepo4';
    capacityAh: number;
    sourceId: string; // Pflicht
  };
  alternator: {
    amps: number;
    smartAlternator: boolean; // entscheidend für Ladebooster
    sourceId: string;
  };
  charging: {
    dcDcRequired: boolean;
    relayPossible: boolean;
    maxChargeA: number;
  };
  knownIssues: Array<{
    issue: string;
    likelihood: 'häufig' | 'gelegentlich' | 'selten';
    fix: string;
    sourceId?: string;
  }>;
  plannerPreset: {
    // → vorbefüllter Rechner
    dailyWh: number;
    days: number;
    solarW: number;
    inverterW: number;
  };
  sources: string[]; // ≥ 2
  lastVerified: string; // ISO, ≤ 180 Tage alt
  verifiedBy: string;
};
```

`SymptomProfile`: `symptom`, `severity`, `checks[]` (je `{ step, tool, expected, sourceId? }`), `causes[]` (je `{ cause, likelihood, measurement, fix }`), `stopCondition` (wann zur Fachkraft), `sources`, `lastVerified`.

`ComponentProfile`: `category`, `function`, `sizing` (Formel/Verweis auf `lib/electrical.ts`), `specs[]`, `failureModes[]`, `priceRange` (mit Datum), `affiliate[]`, `sources`.

`ScenarioProfile`: `goal`, `loads[]` (Gerät, W, h/Tag), `computed` (aus `lib/electrical.ts`), `config`, `costRange`, `plannerPreset`, `sources`.

### 3.3 Warum das gegen Spam schützt

Jede Seite trägt **mindestens einen Wert, den keine andere Seite hat**: Batterieposition, Lichtmaschinenstrom, Messwert, Verbrauch. 32 Fahrzeuge × 3 Werte = 96 einzigartige Fakten. Das ist der Unterschied zwischen „Programmatic SEO" und „200 Varianten desselben Absatzes".

---

## 4. Die Fabrik — was am Tag 1 entsteht

### 4.1 Generator

```ts
// lib/content/generate.ts
export function vehicleToModule(p: VehicleProfile): ContentModule {
  return {
    title: `${p.model}: Elektrik, Batterie und Nachrüstung`,
    h1: `${p.model} — ab Werk, und was du nachrüsten musst`,
    sections: [shortAnswer(p), factoryState(p), weakPoints(p), retrofit(p)],
    calculator: { preset: p.plannerPreset },
    sources: p.sources,
    lastVerified: p.lastVerified,
    author: p.verifiedBy,
    schema: personAndArticle(p),
  };
}
```

### 4.2 Was ein Tag realistisch leistet

| Aufgabe                            | KI-Zeit | menschliche Zeit | Ergebnis             |
| ---------------------------------- | ------- | ---------------- | -------------------- |
| Datenmodell + Typen                | 20 Min  | 20 Min           | 8 Typen              |
| Generator + 4 Templates            | 60 Min  | 60 Min           | lauffähig            |
| QA-Gate (15 Regeln)                | 30 Min  | 60 Min           | Skript               |
| **1 Fahrzeugprofil recherchieren** | 10 Min  | **25–40 Min**    | 18–20 Zahlen geprüft |
| **1 Symptomprofil**                | 10 Min  | **10–15 Min**    | 8–12 Ursachen        |
| **1 Komponentenprofil**            | 10 Min  | **15–20 Min**    | Specs + Preise       |

**Die Rechnung, die zählt:** 32 Fahrzeuge × 30 Min = **16 Stunden Recherche**. Das ist der echte Engpass — nicht das Schreiben.

---

## 5. Qualitäts-Gate (15 automatische Regeln)

| #   | Regel                                  | Schwelle                                        | Prüfart            |
| --- | -------------------------------------- | ----------------------------------------------- | ------------------ |
| 1   | Einzigartiger Datenpunkt pro Seite     | ≥ 1                                             | Datenfeld prüfen   |
| 2   | Kein Satz-Duplikat zwischen Seiten     | 8-Gramm-Jaccard < 0,30                          | Textvergleich      |
| 3   | Quellen pro Zahlenwert                 | ≥ 2                                             | Datenfeld          |
| 4   | `lastVerified`                         | ≤ 180 Tage                                      | Datumsprüfung      |
| 5   | Kurzantwort nach H1                    | ≤ 200 Zeichen                                   | Struktur           |
| 6   | Interne Links                          | ≥ 3 rein, ≥ 3 raus                              | Graph              |
| 7   | JSON-LD valide                         | 100 %                                           | Schema-Test        |
| 8   | Keine Platzhalter/„Lorem"/„XXX"        | 0                                               | Regex              |
| 9   | Wortzahl                               | Fahrzeug ≥ 350, Symptom ≥ 600, Komponente ≥ 500 | Zählung            |
| 10  | Rechner eingebettet + vorbelegt        | ja                                              | Render-Test        |
| 11  | Titel/Meta eindeutig                   | 0 Duplikate                                     | Vergleich          |
| 12  | Normaussage nur aus `vde-standards.ts` | 0 fremde Normen                                 | Quelltext-Abgleich |
| 13  | Autor + Prüfdatum sichtbar             | ja                                              | Render-Test        |
| 14  | Statischer Inhalt ohne JS              | ja                                              | `curl`-Test        |
| 15  | KI-Hinweis vorhanden                   | ja                                              | Regex              |

**Menschliche Prüfung:** jede 10. Seite vollständig; **jede** Seite mit externem Preis oder Messwert.

**Gate-Verhalten:** Rote Regel = Seite wird **nicht** in die Sitemap aufgenommen. Der Generator läuft, der Rollout blockiert.

---

## 6. Rollout-Kalender — Tag 1 bis Tag 84

### Woche 1 (Tag 1–7): Fundament + erste Welle

| Tag   | Aufgabe                                                          | Ergebnis               |
| ----- | ---------------------------------------------------------------- | ---------------------- |
| **1** | Typen, `data/sources.ts`, Generator, 4 Templates, 3 Demo-Profile | Fabrik läuft           |
| **2** | QA-Gate + Testfälle (5 absichtlich fehlerhafte Profile)          | Gate blockiert korrekt |
| **3** | 10 Fahrzeugprofile recherchiert (VW-Familie)                     | 10 Profile             |
| **4** | 10 Fahrzeugprofile (Stellantis)                                  | 20 Profile             |
| **5** | 12 Fahrzeugprofile + Seed-Daten `inventory`/`topics`             | **32 Profile**         |
| **6** | Generierung + Gate-Lauf + 25 Seiten in Sitemap                   | **Welle 1 live**       |
| **7** | GSC-Indexierungscheck, Abweichungen dokumentieren                | Statusbericht          |

**Tag 7 Ziel:** 32 Fahrzeugseiten generiert, 25 davon sauber, Gate grün, erste URLs in der Sitemap.

### Woche 2–3: Symptome

| Woche | Menge       | Ergebnis                 |
| ----- | ----------- | ------------------------ |
| 2     | 25 Symptome | Welle 2 (25 Seiten)      |
| 3     | 35 Symptome | **60 Symptome komplett** |

### Woche 4–6: Komponenten + erste Anlagen

| Woche | Menge          | Ergebnis        |
| ----- | -------------- | --------------- |
| 4     | 20 Komponenten | Welle 4         |
| 5     | 20 Komponenten | **40 komplett** |
| 6     | 14 Anlagen     | Welle 6         |

### Woche 7–9: Anlagen + Rechner

| Woche | Menge      | Ergebnis        |
| ----- | ---------- | --------------- |
| 7     | 14 Anlagen | **28 komplett** |
| 8     | 6 Rechner  | Welle 8         |
| 9     | 6 Rechner  | **12 komplett** |

### Woche 10–12: Härtung

- Autor-Seite + `Person`-Schema + `/ki-transparenz/`
- Affiliate-Blöcke auf allen 40 Komponentenseiten
- E-Mail-Opt-in auf allen Rechnern („Ergebnis + Stückliste als PDF")
- Off-Page: 5 Forenbeiträge, 3 Videos, 2 Gastbeiträge
- Quartals-Review aller 217 Seiten (Gate erneut laufen lassen)

**Meilenstein-Übersicht:**

| Meilenstein                   | Tag | Seiten  | Kern-KPI                     |
| ----------------------------- | --- | ------- | ---------------------------- |
| M1 Fabrik                     | 7   | 45 + 25 | Gate grün, 25 URLs indexiert |
| M2 Fahrzeuge + halbe Symptome | 21  | 120     | 60 % Indexierungsrate        |
| M3 Komponenten                | 42  | 180     | erste Affiliate-Klicks       |
| M4 komplett                   | 63  | 217     | 85 % indexiert               |
| M5 gehärtet                   | 84  | 217     | Opt-ins, Off-Page, Review    |

---

## 7. Was das bringt — und was nicht

### 7.1 Traffic-Modell (ehrlich, drei Szenarien)

| Szenario     | Seiten mit Traffic | Ø Besucher/Seite | Sitzungen/Monat | Affiliate-Ertrag |
| ------------ | ------------------ | ---------------- | --------------- | ---------------- |
| **schlecht** | 30 % (65)          | 8                | 520             | 15–40 €          |
| **mittel**   | 50 % (108)         | 25               | 2.700           | 80–180 €         |
| **gut**      | 65 % (141)         | 55               | 7.750           | 250–500 €        |

Rechnung „gut": 7.750 Sitzungen × 3 % Klick auf Affiliate × 4 % Kauf × 40 € Ø-Provision ≈ **370 €/Monat**.

**Wichtig:** Das ist der Deckel. 217 Seiten erzeugen **nicht** 10× mehr Traffic als 45 — sie erzeugen **3–5×**. Wer mehr braucht, braucht ein anderes Thema.

### 7.2 Nicht-Ziele

- Kein Verkauf von PDFs an Verbraucher (5 % Zahlungsbereitschaft)
- Keine Paywall
- Keine Lead-Weitergabe
- Keine Seite ohne Datenpunkt, nur um „mehr Seiten" zu haben
- Keine Übersetzung in andere Sprachen vor Monat 6

---

## 8. Kill-Kriterien (mit Datum, vorher festgelegt)

| Prüfpunkt | Datum  | Kriterium                                          | Wenn verfehlt                                                           |
| --------- | ------ | -------------------------------------------------- | ----------------------------------------------------------------------- |
| **K1**    | Tag 21 | < 40 % der Welle-1-URLs indexiert                  | Rollout stoppen, technische Ursache suchen (Crawl, Qualität, Duplikate) |
| **K2**    | Tag 42 | < 100 Impressionen/Tag gesamt                      | Themenwahl prüfen, nicht weiterproduzieren                              |
| **K3**    | Tag 63 | < 1.500 Sitzungen/Monat                            | Positionierung überdenken; keine Welle 5                                |
| **K4**    | Tag 84 | < 30 Affiliate-Klicks/Monat                        | Monetarisierung überarbeiten (Platzierung, Produkte)                    |
| **K5**    | Tag 84 | > 20 % der Seiten mit 0 Impressionen nach 60 Tagen | Seiten zusammenlegen oder löschen (nicht liegen lassen)                 |

**Regel:** Kein Kriterium wird nachträglich gelockert. Wer die Schwelle senkt, nachdem er sie verfehlt hat, hat kein Messsystem, sondern eine Meinung.

---

## 9. Risiken, die dieser Plan eingeht

| Risiko                                            | Eintrittswahrscheinlichkeit | Wirkung                           | Gegenmaßnahme                                                           |
| ------------------------------------------------- | --------------------------- | --------------------------------- | ----------------------------------------------------------------------- |
| Google wertet Rollout als scaled content          | mittel–hoch                 | Deindexierung, Vertrauensverlust  | Datenpunkt pro Seite, Rechner statt Prosa, 25/Woche statt 217/Tag       |
| Datenqualität leidet bei 32 Fahrzeugen in 1 Tag   | **hoch**                    | falsche Werte → Vertrauensverlust | nur 2 Quellen pro Wert; unklare Profile **nicht** veröffentlichen       |
| Kannibalisierung (Fahrzeug- vs. Komponentenseite) | mittel                      | Rankings streuen                  | Canonical-Regel: Fahrzeugseite verlinkt auf Komponente, nicht umgekehrt |
| 217 Seiten, niemand pflegt sie                    | hoch                        | veraltete Preise/Normen           | `lastVerified`-Gate, Quartalslauf automatisiert                         |
| Zeitbudget 20–30 h/Woche reicht nicht             | **hoch**                    | Rollout stockt                    | Welle 7–9 streichbar; M1–M3 sind der Kern                               |

**Der ehrlichste Satz des Plans:** 172 Seiten in 12 Wochen bei 20–30 h/Woche sind **knapp**. Realistisch sind Welle 1–3 (Fahrzeuge + Symptome, 92 Seiten) sicher; alles danach ist optional.

---

## 10. Was ich als Nächstes baue (ein Arbeitstag)

1. `data/sources.ts` + 8 Typen
2. `lib/content/templates/vehicle.ts` + `generate.ts`
3. `scripts/seo/qaGate.ts` mit 15 Regeln + 5 Negativtests
4. 3 fertige Fahrzeugprofile (T6, Ducato 290, Sprinter 907) als Referenz
5. Einbau in `inventory.ts` + `topics.ts` + `llms.txt`

Danach hast du eine Fabrik, in die du Profil für Profil hineinschreibst — und die Seiten entstehen von selbst, geprüft oder nicht.

**Sag Bescheid, ob ich mit Punkt 1–5 anfange.**
