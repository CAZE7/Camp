# IMPLEMENTIERUNGSPLAN — Content-Plattform V1

## Höhere Qualität als der Bestand, ab dem ersten Commit

**Stand: 10.12.2026 · Ziel-Repo: `CAZE7/Camp` · Branch: `arena/9526d2ca-camp`**
**Voraussetzung: Produktion mit KI · Bauzeit Tag 1–10 · 217 Seiten am Ende**

---

# 0. Auftrag und Messlatte

Der Bestand ist bereits stark. Ich habe ihn gemessen, bevor ich den Plan schreibe:

| Bereich    | Ist-Stand (gemessen)                                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typprüfung | `strict`, `noUncheckedIndexedAccess`, separater `typecheck:tests`                                                                                 |
| Coverage   | `lib/**`: 90 % Lines / 85 % Branches / 90 % Functions / 95 % Statements — **`lib/seo/**` ist nicht ausgenommen, zählt also mit**                  |
| Tests      | 11 Integrationsdateien + 29 Playwright-Specs, Golden Master, Property-Tests (fast-check), Mutation-Gate, Oracle-Crosscheck, Determinismus-Prüfung |
| SEO        | `auditExport.ts` (470 Z.), `checks.ts` (867 Z.), `linkGraph.ts` (429 Z.), `report.ts` (582 Z.)                                                    |
| CI         | **ein** Quality-Gate-Workflow über `workflow_call`, kein Skip-Pfad, gepinnte Action-SHAs, `npm ci` ohne Fallback                                  |
| Governance | `GOVERNANCE.md` (Design-Token), `AGENTS.md` (K6: keine unbelegte Qualitätsbehauptung)                                                             |

**Die Messlatte für diesen Plan:** Jede neue Dimension muss **belegt strenger** sein als der Bestand — nicht „auch gut", sondern nachweisbar höher. Wo ich den Bestand nicht übertreffe, sage ich das.

### 0.1 Die acht Verschärfungen gegenüber heute

| #   | Dimension            | Heute                                                      | Neu                                                                                | Beleg                |
| --- | -------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------- |
| V1  | **Datenvalidierung** | keine — Inhalte sind handgeschriebenes TS, formal beliebig | typgeprüfte Laufzeitvalidierung **zur Buildzeit**, jedes Profil                    | Negativtest je Regel |
| V2  | **Determinismus**    | für Routing geprüft                                        | für **Inhalte** geprüft: zweimaliger Build → byte-identisch                        | `diff -r out out2`   |
| V3  | **Coverage**         | `lib/**` 90/85/90/95                                       | `lib/content/**` **95/92/95/98**, Generator **100 % Branch**                       | `test:coverage`      |
| V4  | **Zitierfähigkeit**  | nicht geprüft                                              | **jede** Rechnerseite muss Ergebnis im HTML tragen — ohne JS                       | `curl`-Contract-Test |
| V5  | **Duplikatfreiheit** | nicht geprüft                                              | 8-Gramm-Jaccard < 0,30 zwischen allen Seiten                                       | `contentGate`        |
| V6  | **Aktualität**       | kein Gate                                                  | `lastVerified` ≤ 180 Tage, **geplanter** CI-Job, Issue-Erzeugung                   | `staleness.yml`      |
| V7  | **Herkunft**         | keine Quellenangabe im Datenmodell                         | Quellen-Register, jede Zahl mit Quelle + Datum, im HTML sichtbar                   | Contract-Test        |
| V8  | **Lieferkette**      | Lockfile-Gate vorhanden                                    | + **Abhängigkeits-Allowlist**, + `npm ci --ignore-scripts` für Fremdpakete, + SBOM | `supply-chain.yml`   |

**Was ich NICHT übertreffe:** Design-Token-Governance (216 Tests) und pixelgenaue Visual-Regression. Die bleiben unangetastet — die neuen Seiten erben sie.

---

# 1. Zielarchitektur

## 1.1 Verzeichnisbaum (neu, additiv)

```
content/                                  ← NEU: alles Inhaltliche, importierbar
  schema/
    types.ts                              Kanonische Typen (Branded Types)
    guards.ts                             Laufzeitvalidierung ohne Fremdbibliothek
    guards.test.ts                        Positiv + Negativ je Regel
  sources/
    registry.ts                           Quellen-Register (ID → Titel, URL, Datum, Art)
    registry.test.ts                      Eindeutigkeit, Pflichtfelder
  data/
    vehicles/*.ts                         32 Profile
    symptoms/*.ts                         60 Profile
    components/*.ts                       40 Profile
    scenarios/*.ts                        28 Profile
    index.ts                              Register + Sortierung (deterministisch)
  generate/
    vehicle.ts  symptom.ts  component.ts  scenario.ts
    common.ts                             Kurzantwort, Quellenblock, Schema
    generate.test.ts                      Snapshot + Determinismus
  gate/
    rules.ts                              15 Regeln als reine Funktionen
    rules.test.ts                         je Regel ein Negativ-Fixture
    run.ts                                CLI-Einstieg für CI
    fixtures/
      invalid/*.ts                        absichtlich fehlerhaft, muss rot werden
  routes.ts                               Route-Berechnung (slug → Pfad)
app/
  (content)/
    fahrzeuge/[slug]/page.tsx             generateStaticParams, dynamicParams=false
    fehler/[slug]/page.tsx
    komponenten/[slug]/page.tsx
    anlagen/[slug]/page.tsx
components/content/
  VehiclePage.tsx  SymptomPage.tsx  ComponentPage.tsx  ScenarioPage.tsx
  SourceBlock.tsx                          Quellen + Prüfdatum + KI-Hinweis
  PresetCalculator.tsx                    Rechner mit serverseitig gesetztem Preset
scripts/ci/
  contentGate.ts                          V1, V4, V5, V6, V7
  determinism.ts                          V2
  supply-chain.ts                         V8
.github/workflows/
  content-gate.yml
  staleness.yml
```

## 1.2 Abhängigkeitsregel (erzwungen, nicht dokumentiert)

```
content/**       darf NICHTS aus app/ oder components/ importieren
content/generate darf NUR content/** und lib/electrical|vde-standards importieren
app/(content)    darf content/** lesen, aber nie Daten mutieren
components/content darf KEINE Daten importieren — nur Props
```

**Durchsetzung:** ESLint-Regel `no-restricted-imports` mit Zonen + Test `test/invariants/import-boundaries.test.ts`, der den Graphen parst. Eine Architektur, die nur in einem Dokument steht, ist keine Architektur.

---

# 2. Architekturentscheidungen (ADR)

## ADR-1: Keine Fremdbibliothek für Validierung

**Entscheidung:** handgeschriebene Guards statt zod.
**Begründung:** 4 Typen, ~22 Felder je Typ — überschaubar. Das Projekt hat bereits eine minimale Abhängigkeitsstrategie (Lockfile-Gate, Dependabot). Ein Guard-Modul ist zu 100 % branch-coverbar; zod wäre eine Blackbox, deren Fehlerpfade wir nicht testen.
**Grenze:** Über 150 Felder gesamt → Wechsel auf zod, dann mit eigener ADR.

## ADR-2: Daten als TypeScript, nicht JSON/YAML

**Begründung:** Typprüfung zur Compilezeit, keine Parse-Fehler zur Laufzeit, `satisfies` erzwingt Vollständigkeit. JSON könnte stillschweigend Felder verlieren.
**Kosten:** Rebuild bei Datenänderung — irrelevant, statischer Export.

## ADR-3: Rendering serverseitig, Rechner-Ergebnis zusätzlich statisch

**Entscheidung:** Der Rechner bleibt interaktiv, aber **jede** Seite enthält ein serverseitig gerechnetes Beispielergebnis mit den Werten des Profils.
**Begründung:** KI-Crawler und No-JS-Nutzer sehen sonst nichts. Das ist die einzige Änderung, die den Bestand an einer **fachlichen** Stelle übertrifft.

## ADR-4: Rollout über Build-Zeit-Flags, nicht über Codezweige

**Entscheidung:** `content/flags.ts` listet aktive Cluster. Deaktivierte Cluster erzeugen **keine** Routen (nicht: `noindex`).
**Begründung:** Ein Kill-Switch muss ein Revert + Rebuild sein, nicht ein Deploy mit versteckten Seiten.

## ADR-5: Gate-first

**Entscheidung:** Jede Regel des Content-Gates wird **vor** dem ersten echten Profil geschrieben, mit einem Negativ-Fixture, das rot sein muss.
**Begründung:** Ein Gate, das nur grün war, ist unbewiesen. Der Bestand macht das beim Routing bereits so (`test/invariants/silent-pass-gate.test.ts`) — hier wird dieselbe Disziplin auf Inhalte angewandt.

## ADR-6: Kein neuer Build-Schritt außerhalb von `next build`

**Entscheidung:** Content-Gate läuft **nach** dem Export als eigener CI-Job, nicht als Prebuild.
**Begründung:** Ein Prebuild-Gate prüft Absichten; ein Post-Export-Gate prüft das **ausgelieferte Artefakt** — dieselbe Logik wie `auditExport.ts`. Nur so ist „die Seite enthält das Ergebnis" beweisbar.

---

# 3. Datenmodell

## 3.1 Typen (`content/schema/types.ts`)

```ts
export type SourceId = string & { readonly __brand: 'SourceId' };
export type IsoDate = string & { readonly __brand: 'IsoDate' };
export type Slug = string & { readonly __brand: 'Slug' };

export type Source = {
  id: SourceId;
  title: string;
  publisher: string;
  url?: string;
  /** Stand/Erscheinungsdatum der Quelle. Pflicht — ohne Datum keine Quelle. */
  date: IsoDate;
  kind: 'hersteller' | 'norm' | 'fachliteratur' | 'messung' | 'erfahrung';
};

export type Provenance = {
  /** Feldpfad → Quellen-IDs. Jeder Zahlenwert braucht einen Eintrag. */
  refs: Record<string, readonly SourceId[]>;
  lastVerified: IsoDate;
  verifiedBy: string;
  /** Wie die Prüfung erfolgte. Pflicht, kein Freitext ohne Aussage. */
  method: 'quellenabgleich' | 'nachgerechnet' | 'eigene-messung' | 'gegenlesen';
};

export type VehicleProfile = {
  kind: 'vehicle';
  slug: Slug;
  make: string;
  model: string;
  years: readonly [number, number];
  battery: { location: string; type: 'agm' | 'gel' | 'nass' | 'lifepo4'; capacityAh: number };
  alternator: { amps: number; smartAlternator: boolean };
  charging: { dcDcRequired: boolean; relayPossible: boolean; maxChargeA: number };
  knownIssues: readonly { issue: string; likelihood: 'haeufig' | 'gelegentlich' | 'selten'; fix: string }[];
  preset: { dailyWh: number; days: number; solarW: number; inverterW: number };
  provenance: Provenance;
};

export type SymptomProfile = {
  kind: 'symptom';
  slug: Slug;
  symptom: string;
  severity: 'sicherheit' | 'funktion' | 'komfort';
  checks: readonly { step: number; tool: string; expected: string }[];
  causes: readonly {
    cause: string;
    likelihood: 'haeufig' | 'gelegentlich' | 'selten';
    measurement: string;
    fix: string;
  }[];
  stopCondition: string;
  provenance: Provenance;
};

export type ComponentProfile = {
  kind: 'component';
  slug: Slug;
  category: string;
  function: string;
  sizing: {
    formula: string;
    calculatorId: 'kabelquerschnitt' | 'spannungsabfall' | 'batteriekapazitaet' | 'solaranlage';
  };
  specs: readonly { label: string; value: string }[];
  failureModes: readonly { mode: string; sign: string }[];
  priceRange?: { minEur: number; maxEur: number; asOf: IsoDate };
  affiliate: readonly { partner: string; url: string; commission: string }[];
  provenance: Provenance;
};

export type ScenarioProfile = {
  kind: 'scenario';
  slug: Slug;
  goal: string;
  loads: readonly { device: string; watt: number; hoursPerDay: number }[];
  days: number;
  preset: { dailyWh: number; days: number; solarW: number; inverterW: number };
  costRange: { minEur: number; maxEur: number; asOf: IsoDate };
  provenance: Provenance;
};

export type ContentProfile = VehicleProfile | SymptomProfile | ComponentProfile | ScenarioProfile;
```

**Warum Branded Types:** `SourceId` kann nicht versehentlich ein Freitext werden. `IsoDate` kann nicht `"Dezember 2025"` sein. Der Compiler erzwingt es, die Guard prüft es zur Laufzeit.

## 3.2 Guards (`content/schema/guards.ts`)

```ts
export type GuardResult = { ok: true } | { ok: false; errors: readonly string[] };

export function guardProfile(input: unknown): GuardResult {
  const errors: string[] = [];
  // … je Feld: Typ, Pflicht, Wertebereich, Referenz-Existenz
  // Besonderheiten, die typische Fehler abfangen:
  //  - capacityAh > 0 und < 2000
  //  - alternator.amps zwischen 40 und 250
  //  - years[0] <= years[1], beide 1990..2027
  //  - provenance.refs deckt JEDEN Zahlenpfad ab (Reflexion über das Objekt)
  //  - alle SourceIds existieren im Register
  //  - lastVerified nicht in der Zukunft, nicht älter als 180 Tage
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}
```

**Die wichtigste Regel:** `provenance.refs` muss **jeden** Zahlenpfad abdecken. Der Guard läuft dafür rekursiv über das Profil, sammelt alle `number`-Pfade und vergleicht sie mit `Object.keys(refs)`. Das ist maschinell prüfbar und der Grund, warum „jede Zahl hat eine Quelle" keine Behauptung bleibt.

---

# 4. Generator

## 4.1 Reine Funktion, keine Zeit, kein Zufall

```ts
// content/generate/vehicle.ts
export function vehicleToModule(p: VehicleProfile, sources: SourceRegistry): ContentModule {
  if (!isVehicleProfile(p)) throw new Error(`Profil ungültig: ${String(p)}`);
  return {
    slug: p.slug,
    title: `${p.model}: Batterie, Lichtmaschine und Nachrüstung`,
    description: kurzantwort(p), // ≤ 155 Zeichen, enthält Kernzahl
    sections: [
      { heading: 'Kurzantwort', body: kurzantwort(p) },
      { heading: 'Ab Werk verbaut', body: factoryState(p) },
      { heading: 'Bekannte Schwachstellen', body: weakPoints(p) },
      { heading: 'Nachrüsten', body: retrofit(p) },
    ],
    calculator: { id: 'batteriekapazitaet', preset: p.preset },
    sources: resolveSources(p.provenance, sources),
    meta: { lastVerified: p.provenance.lastVerified, verifiedBy: p.provenance.verifiedBy },
    schema: vehicleSchema(p), // JSON-LD, nur sichtbare Aussagen
  };
}
```

**Verboten im Generator (per ESLint + Test):** `Date.now`, `new Date()`, `Math.random`, `process.env`, `fetch`. Ein Test prüft den Quelltext auf diese Symbole — dieselbe Technik, die der Bestand für Routing-Determinismus nutzt.

## 4.2 Determinismus-Beweis

```bash
npm run build && mv out out1
npm run build && mv out out2
diff -r out1 out2        # muss leer sein
```

Das läuft als CI-Job `determinism`. Er ist teuer (zwei Builds, ~6 Min) und läuft deshalb **nur** bei Änderungen an `content/**` oder `lib/**`.

---

# 5. Rendering und SEO-Contract

## 5.1 Serverseitiges Beispielergebnis (die entscheidende Neuerung)

Jede generierte Seite enthält — **ohne JavaScript** — einen Abschnitt:

```html
<section aria-labelledby="beispiel">
  <h2 id="beispiel">Beispiel: 2 Personen, 3 Tage, 200 Ah</h2>
  <table>
    <caption>
      Berechnet mit den Werten dieses Fahrzeugs am 10.12.2026
    </caption>
    <tr>
      <th>Tagesverbrauch</th>
      <td>1.240 Wh</td>
    </tr>
    <tr>
      <th>Empfohlene Kapazität</th>
      <td>372 Ah</td>
    </tr>
    <tr>
      <th>Solarleistung</th>
      <td>420 Wp</td>
    </tr>
  </table>
  <p>
    Gerechnet nach <a href="/methodik/">Methodik</a>, Normbezug in <code>lib/vde-standards.ts</code>. Werte
    sind Richtwerte, keine Prüfung durch eine Elektrofachkraft.
  </p>
</section>
```

**Contract-Test:** `curl` auf die gebaute Seite, `grep` nach `<table`, `assert` dass drei Zahlen im HTML stehen und die Seite ohne `<script>` mindestens 60 % des Textes trägt.

## 5.2 Was jede Seite trägt

| Element                                           | Pflicht            | Prüfung         |
| ------------------------------------------------- | ------------------ | --------------- |
| Kurzantwort in den ersten 200 Zeichen nach `<h1>` | ja                 | Gate-Regel 5    |
| Serverseitiges Beispielergebnis                   | bei Rechner-Seiten | Contract-Test   |
| Quellenblock mit Datum je Quelle                  | ja                 | Gate-Regel 3    |
| Prüfdatum + Prüfer                                | ja                 | Gate-Regel 4    |
| KI-Hinweis                                        | ja                 | Gate-Regel 15   |
| Grenzen der Seite („was sie nicht leistet")       | ja                 | manuell + Regex |
| JSON-LD `Article` + `Person`                      | ja                 | Schema-Test     |
| ≥ 3 interne Verweise rein/raus                    | ja                 | `linkGraph`     |
| Kein Satz-Duplikat                                | ja                 | Gate-Regel 2    |

---

# 6. Qualitätsgates

## 6.1 Die 15 Content-Regeln (`content/gate/rules.ts`)

| #   | Regel                                  | Schwelle                                                      | Strafe    |
| --- | -------------------------------------- | ------------------------------------------------------------- | --------- |
| 1   | Einzigartiger Datenpunkt               | ≥ 1 pro Seite                                                 | Build rot |
| 2   | Satz-Duplikat (8-Gramm-Jaccard)        | < 0,30                                                        | Build rot |
| 3   | Quellen je Zahlenwert                  | ≥ 1 (Hersteller) / ≥ 2 (Preis)                                | Build rot |
| 4   | `lastVerified`                         | ≤ 180 Tage, nicht in Zukunft                                  | Build rot |
| 5   | Kurzantwort nach H1                    | ≤ 200 Zeichen, vorhanden                                      | Build rot |
| 6   | Interne Verweise                       | ≥ 3 rein, ≥ 3 raus                                            | Build rot |
| 7   | JSON-LD valide                         | 100 %                                                         | Build rot |
| 8   | Verbotene Platzhalter                  | 0 Treffer (`lorem`, `xxx`, `todo`, `tbd`)                     | Build rot |
| 9   | Wortzahl                               | Fahrzeug ≥ 350, Symptom ≥ 600, Komponente ≥ 500, Anlage ≥ 450 | Build rot |
| 10  | Rechner eingebettet + Preset           | ja                                                            | Build rot |
| 11  | Titel/Beschreibung eindeutig           | 0 Duplikate                                                   | Build rot |
| 12  | Normaussage nur aus `vde-standards.ts` | 0 fremde Normstrings                                          | Build rot |
| 13  | Autor + Prüfdatum sichtbar             | ja                                                            | Build rot |
| 14  | Statischer Textanteil ohne JS          | ≥ 60 %                                                        | Build rot |
| 15  | KI-Hinweis                             | vorhanden                                                     | Build rot |

**Jede Regel hat ein Negativ-Fixture** in `content/gate/fixtures/invalid/`. Der Test `rules.test.ts` lädt jedes Fixture und erwartet **genau** die zugehörige Regel als Verstoß — nicht „irgendeinen" Fehler. Das ist der Unterschied zwischen einem Gate und einem Warnhinweis.

## 6.2 Gate-Ausführung

```bash
npm run content:gate     # nach next build, gegen out/
```

Exit 1 bei jedem Verstoß. Ausgabe als maschinenlesbares JSON nach `reports/content-gate.json` **und** als Klartext-Tabelle. Artefakt wird im CI hochgeladen — der Bericht ist damit auditierbar, nicht flüchtig.

## 6.3 Ressourcen-Budgets

| Ressource            | Budget                     | Messung                            |
| -------------------- | -------------------------- | ---------------------------------- |
| HTML je Inhaltsseite | ≤ 60 KB gzip               | `exportFileCandidates` + `gzip -c` |
| JS je Inhaltsseite   | ≤ 120 KB gzip              | Build-Manifest                     |
| LCP                  | ≤ 2,0 s (Moto G4, Slow 4G) | Lighthouse-CI                      |
| CLS                  | ≤ 0,02                     | Lighthouse-CI                      |
| INP                  | ≤ 150 ms                   | Felddaten, manuell monatlich       |
| Kontrast             | ≥ 4,5:1 Text, ≥ 3:1 Grafik | axe + Token-Test (geerbt)          |
| Touch-Target         | ≥ 44 px                    | Playwright                         |

**Ein Budget ohne Fehlschlag ist eine Empfehlung.** Jedes Budget bricht den Build.

---

# 7. Teststrategie

## 7.1 Pyramide (Soll-Zahlen)

| Ebene                       | Anzahl  | Inhalt                                                                    |
| --------------------------- | ------- | ------------------------------------------------------------------------- |
| Schema-Guards               | **44**  | 4 Typen × (1 positiv + 10 negativ)                                        |
| Quellen-Register            | **6**   | Eindeutigkeit, Pflichtfelder, Datumsformat, Referenz-Auflösung            |
| Generator-Snapshots         | **24**  | 3 je Typ × 2 (voll/minimal)                                               |
| Gate-Negativtests           | **15**  | eine Regel, ein Fixture                                                   |
| Contract-Tests              | **16**  | 4 Typen × (HTML enthält Kurzantwort, Quellen, Beispiel, Schema)           |
| Property-Tests (fast-check) | **8**   | beliebiges valides Profil → valides Modul; Idempotenz; Sortier-Stabilität |
| Determinismus               | **2**   | doppelter Build identisch; Generator ohne Zeit/Zufall                     |
| Import-Grenzen              | **1**   | Architektur-Graph                                                         |
| E2E (Playwright)            | **12**  | 3 Seiten × (axe, No-JS-Inhalt, Tap-Target, kein Layout-Shift)             |
| **Summe**                   | **128** | zusätzlich zu den bestehenden Tests                                       |

## 7.2 Coverage-Ziel

```ts
thresholds: {
  'lib/**': { lines: 90, branches: 85, functions: 90, statements: 95 },      // Bestand, unverändert
  'content/**': { lines: 95, branches: 92, functions: 95, statements: 98 },  // NEU
  'content/generate/**': { branches: 100 },                                   // NEU, verschärft
}
```

`content/generate/**` auf 100 % Branches ist ambitioniert, aber erreichbar: reine Funktionen ohne IO. Wenn nicht erreichbar, wird die Schwelle **nicht** gesenkt, sondern die Funktion vereinfacht.

---

# 8. Sicherheit und Lieferkette

| Maßnahme                                         | Umsetzung                                                                                                   | Prüfung                             |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Keine Fremd-JS im Browser                        | nur `@fontsource` (lokal), keine Analytics-SDKs                                                             | Build-Manifest-Assertion            |
| CSP per `<meta>` (GH Pages erlaubt keine Header) | `default-src 'self'; img-src 'self' data:; script-src 'self' 'unsafe-inline'` — eingeschränkt, dokumentiert | Test auf Vorhandensein + Abweichung |
| Abhängigkeits-Allowlist                          | `scripts/ci/supply-chain.ts` prüft `package.json` gegen `docs/DEPENDENCIES.md`                              | CI rot bei neuem Paket ohne Eintrag |
| SBOM                                             | `npm sbom --sbom-format cyclonedx` als Artefakt je Release                                                  | Job `supply-chain`                  |
| Lockfile                                         | bestehendes Gate bleibt                                                                                     | `ci:verify-lockfile-gate`           |
| Keine Secrets im Repo                            | `git grep`-Muster + `.gitignore`-Prüfung                                                                    | CI                                  |
| Berechtigungen                                   | Workflows bleiben auf `contents: read`                                                                      | Review                              |
| Fremdcode in Daten                               | `content/**` darf kein HTML/JSX enthalten — nur Strings                                                     | ESLint-Regel + Test                 |

**Ehrliche Einschränkung:** GitHub Pages erlaubt keine HTTP-Header. Eine echte CSP ist dort nicht möglich; die `<meta>`-Variante ist schwächer (kein `frame-ancestors`, kein Reporting). Das wird im Dokument `docs/SECURITY.md` so benannt, nicht beschönigt.

---

# 9. Daten-Governance

## 9.1 Quellen-Register

`content/sources/registry.ts` — jede Quelle einmal, mit `id`, `publisher`, `date`, `kind`.
**Regel:** Keine Quelle ohne Datum. Keine Zahl ohne Quelle (Guard erzwingt es über `provenance.refs`).

## 9.2 Aktualität

| Alter von `lastVerified` | Verhalten                                                   |
| ------------------------ | ----------------------------------------------------------- |
| ≤ 180 Tage               | grün                                                        |
| 181–270 Tage             | Warnung im Report, Issue wird erzeugt                       |
| > 270 Tage               | Seite wird **aus der Sitemap entfernt** (bleibt erreichbar) |

Der Job `staleness.yml` läuft **wöchentlich** (cron), nicht bei jedem Push — er ist ein Wächter, kein Blocker.

## 9.3 Korrekturlog

`content/CORRECTIONS.md` — jede sachliche Korrektur mit Datum, Seite, alt → neu, Ursache. Öffentlich verlinkt unter `/korrekturen/`. Ein Transparenzversprechen ohne Protokoll ist Marketing.

## 9.4 KI-Offenlegung

Jede Seite trägt sichtbar:

> _Recherche und Text mit KI-Unterstützung erstellt. Fachlich geprüft am {lastVerified} von {verifiedBy} ({method}). Quellen unten._

Zusätzlich `/ki-transparenz/` mit: welche Schritte KI macht, welche nicht, wie geprüft wird, wie Fehler gemeldet werden.

---

# 10. CI/CD

## 10.1 Job-Reihenfolge

```
quality.yml (Bestand, unverändert)
   ├── typecheck (inkl. typecheck:tests)
   ├── lint + format:check
   ├── test:coverage            ← jetzt mit content/**-Schwellen
   └── build

content-gate.yml (NEU, ruft quality.yml nicht auf, läuft danach)
   ├── content:gate             ← 15 Regeln gegen out/
   ├── contract-tests           ← HTML ohne JS
   ├── a11y (axe, 12 Seiten)
   └── budgets (HTML/JS-Größe)

determinism.yml (NEU, nur bei content/**-Änderung)
   └── doppelter Build + diff

staleness.yml (NEU, cron wöchentlich)
   └── Bericht + Issue

supply-chain.yml (NEU, bei package.json-Änderung)
   └── Allowlist, SBOM
```

**Regel wie im Bestand:** Genau **eine** Stelle definiert Prüfungen je Zweck. `content-gate.yml` wird von `ci.yml` und `deploy.yml` per `workflow_call` aufgerufen — kein Deploy mit schwächerer Prüfung als ein Pull Request.

## 10.2 Artefakte je Lauf

| Artefakt                    | Zweck                      |
| --------------------------- | -------------------------- |
| `reports/content-gate.json` | maschinenlesbarer Nachweis |
| `reports/coverage/`         | Coverage-HTML              |
| `reports/budgets.json`      | gemessene Größen           |
| `sbom.cdx.json`             | Lieferkette                |

---

# 11. Rollout-Phasen mit Definition of Done

## P0 — Fundament ohne Inhalte (Tag 1)

**Lieferung:** `content/schema/*`, `content/gate/*` inkl. 15 Negativ-Fixtures, `content/flags.ts`, Import-Grenzen-Test, ESLint-Zonen.
**DoD:**

- [ ] `npm run content:gate` läuft gegen ein leeres Verzeichnis und ist grün
- [ ] Alle 15 Negativ-Fixtures werden rot, jedes mit genau seiner Regel
- [ ] `npm run check` grün
- [ ] Coverage-Schwellen für `content/**` greifen (Build rot, wenn künstlich gesenkt)

## P1 — Generator + 3 Referenzprofile (Tag 2)

**Lieferung:** 4 Templates, `generate.test.ts`, 3 Profile (T6, Ducato 290, Sprinter 907) vollständig mit Quellen.
**DoD:**

- [ ] 24 Snapshot-Tests grün
- [ ] Determinismus-Test grün
- [ ] 3 Seiten gebaut, Contract-Tests grün
- [ ] Jede Zahl hat Quelle + Datum (manuell stichprobenartig 10 Werte nachgeprüft)

## P2 — Fahrzeuge komplett (Tag 3–5)

**Lieferung:** 32 Profile, Routen `/fahrzeuge/[slug]`, Sitemap-Einträge, interne Verlinkung.
**DoD:**

- [ ] 32 Seiten gebaut, 0 Gate-Verstöße
- [ ] axe auf 6 Stichproben ohne Befund
- [ ] `linkGraph`: 0 Waisen, Tiefe ≤ 2
- [ ] Indexierung nach 14 Tagen ≥ 60 % (externes Kriterium, nicht blockierend)

## P3 — Symptome (Tag 6–8)

**Lieferung:** 60 Profile, `/fehler/[slug]`, Diagnose-Komponente.
**DoD:** Gate grün, 60 Seiten, Contract-Tests, Wortzahl ≥ 600 je Seite, Stoppbedingung („wann zur Fachkraft") vorhanden.

## P4 — Komponenten + Affiliate (Tag 9)

**Lieferung:** 40 Profile, `/komponenten/[slug]`, Affiliate-Blöcke mit `rel="sponsored"` + Kennzeichnung.
**DoD:**

- [ ] Kennzeichnung auf jeder Seite mit Links (Gate-Regel)
- [ ] Keine erfundenen Preise: `priceRange.asOf` ≤ 90 Tage
- [ ] Klick-Tracking datenschutzfrei (kein Third-Party)

## P5 — Anlagen + Rechner (Tag 10)

**Lieferung:** 28 Szenarien, 12 Rechner, `PresetCalculator` serverseitig vorbelegt.
**DoD:** Contract-Test „Beispielergebnis ohne JS" auf allen Rechnerseiten.

## P6 — Härtung (Woche 3–4)

**Lieferung:** `/ki-transparenz/`, `/korrekturen/`, Autor-Seite + `Person`-Schema, `docs/SECURITY.md`, `docs/CONTENT-GOVERNANCE.md`, Off-Page.
**DoD:** Alle vier Dokumente vorhanden, alle Gates grün, Quartalslauf angesetzt.

---

# 12. Tagesplan Tag 1–10

> **Korrektur vom 10.12.2026 (aus `CONTENT-SPEZIFIKATION.md` Teil 20.1):**
> Die Komponentenseite liefert `priceRange`-Werte, die die Fahrzeugseite für Invariante I-03
> („Kosten stammen aus Komponentenprofilen") zwingend braucht. Die Reihenfolge ist deshalb:
> **Komponenten-Preise → Fahrzeuge → Komponenten-Texte.** Konkret: an Tag 3 werden die
> `priceRange`-Felder für 10 Komponenten angelegt, bevor die Fahrzeugseiten gebaut werden.
> Die Phasen P0–P6 in §11 bleiben unverändert; nur die Tagesreihenfolge ist betroffen.

| Tag | Vormittag                  | Nachmittag                      | Abend: Prüfung           |
| --- | -------------------------- | ------------------------------- | ------------------------ |
| 1   | Typen + Guards (44 Tests)  | 15 Gate-Regeln + Fixtures       | `npm run check`          |
| 2   | Generator + Templates      | 3 Referenzprofile recherchiert  | Snapshot + Determinismus |
| 3   | 12 Fahrzeugprofile         | 12 Fahrzeugprofile              | Gate-Lauf                |
| 4   | 8 Fahrzeugprofile + Routen | Contract-Tests + a11y           | Build + 32 Seiten        |
| 5   | Sitemap/Verlinkung, Deploy | Stichprobe 10 Werte nachrechnen | Indexierungs-Check       |
| 6   | Symptom-Template           | 20 Symptome                     | Gate                     |
| 7   | 20 Symptome                | 20 Symptome                     | Gate                     |
| 8   | Contract + a11y Symptome   | 60 Seiten fertig                | Lighthouse               |
| 9   | 40 Komponenten + Affiliate | Kennzeichnung + Preisdaten      | Gate + Budgets           |
| 10  | 28 Anlagen + 12 Rechner    | Preset-Rendering                | Contract „ohne JS"       |

**Realistische Einordnung:** Tage 3–5 sind der Engpass (Recherche, nicht Schreiben). Wenn Tag 5 rutscht, rutscht alles — deshalb sind Fahrzeuge die erste Welle: kleinster Umfang, höchste Wirkung.

---

# 13. Risiken

| Risiko                                                  | W.       | Wirkung                          | Gegenmaßnahme                                                                        |
| ------------------------------------------------------- | -------- | -------------------------------- | ------------------------------------------------------------------------------------ |
| Datenqualität bei 32 Fahrzeugen in 3 Tagen              | **hoch** | falsche Werte, Vertrauensverlust | Profil ohne 2 Quellen wird **nicht** veröffentlicht; Guard erzwingt Quellen          |
| Google wertet Rollout als scaled content                | mittel   | Deindexierung                    | Datenpunkt je Seite + Rechner + 25/Woche statt 217/Tag                               |
| Gate wird umgangen, „weil es gerade stört"              | mittel   | Qualitätsverlust                 | Kein Skip-Pfad im Workflow (Bestandsregel K6), Negativtests machen Umgehung sichtbar |
| 100 % Branch-Coverage im Generator nicht erreichbar     | mittel   | Frust, Schwellensenkung          | Funktion vereinfachen statt Schwelle senken                                          |
| Deterministischer Build bricht durch Font-/Bild-Hashing | niedrig  | CI rot                           | Assets aus dem Diff ausschließen, dokumentiert                                       |
| Zeitbudget 20–30 h/Woche                                | **hoch** | Rollout stockt                   | P0–P2 sind der Kern; P3–P5 sind streichbar                                           |

---

# 14. Was ausdrücklich NICHT gebaut wird

- Keine Paywall, kein PDF-Verkauf an Verbraucher (5 % Zahlungsbereitschaft in DE)
- Kein CMS — Daten sind Code, versioniert im Repo
- Keine Übersetzung vor Monat 6
- Keine Seite ohne Datenpunkt
- Kein Tracking-SDK, keine externen Fonts, kein Tag Manager
- Keine automatische Veröffentlichung ohne Gate
- Kein „später aufräumen" — Seiten mit 0 Impressionen nach 60 Tagen werden zusammengelegt oder gelöscht

---

# 15. Datei-Checkliste (abhakbar)

**P0**

- [ ] `content/schema/types.ts`
- [ ] `content/schema/guards.ts`
- [ ] `content/schema/guards.test.ts` (44)
- [ ] `content/sources/registry.ts`
- [ ] `content/sources/registry.test.ts` (6)
- [ ] `content/gate/rules.ts`
- [ ] `content/gate/rules.test.ts` (15 + Fixtures)
- [ ] `content/gate/run.ts`
- [ ] `content/gate/fixtures/invalid/*.ts`
- [ ] `content/flags.ts`
- [ ] `test/invariants/import-boundaries.test.ts`
- [ ] `eslint.config.*` Zonen-Regeln
- [ ] `vitest.config.ts` Schwellen

**P1**

- [ ] `content/generate/common.ts`
- [ ] `content/generate/{vehicle,symptom,component,scenario}.ts`
- [ ] `content/generate/generate.test.ts`
- [ ] `content/data/index.ts`
- [ ] 3 Referenzprofile

**P2–P5**

- [ ] `app/(content)/fahrzeuge/[slug]/page.tsx` + 32 Profile
- [ ] `app/(content)/fehler/[slug]/page.tsx` + 60 Profile
- [ ] `app/(content)/komponenten/[slug]/page.tsx` + 40 Profile
- [ ] `app/(content)/anlagen/[slug]/page.tsx` + 28 Profile
- [ ] `components/content/*`
- [ ] Contract-Tests (16)
- [ ] Property-Tests (8)

**P6**

- [ ] `.github/workflows/content-gate.yml`
- [ ] `.github/workflows/determinism.yml`
- [ ] `.github/workflows/staleness.yml`
- [ ] `.github/workflows/supply-chain.yml`
- [ ] `docs/CONTENT-GOVERNANCE.md`
- [ ] `docs/SECURITY.md`
- [ ] `docs/DEPENDENCIES.md`
- [ ] `content/CORRECTIONS.md`
- [ ] `app/ki-transparenz/page.tsx`
- [ ] `app/korrekturen/page.tsx`
