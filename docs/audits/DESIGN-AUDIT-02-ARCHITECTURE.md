# DESIGN-AUDIT-02 — Design-System-Grundlagen & Frontend-Architektur

**Rolle:** Principal Frontend Architect / Design-System-Engineer
**Umfang:** `CAZE7/Camp`, Branch `arena/d2cde4ad-camp` (Arbeitsbranch dieser Sitzung)
**Modus:** Read-only-Audit. Es wurden **keine** bestehenden Dateien verändert, keine
Abhängigkeiten installiert, keine Rechen- oder Routing-Logik angefasst. Einziger
Neubau ist dieses Dokument.
**Methode:** Statische Analyse von Quelltext, CSS, Konfiguration, Tests und CI-Workflows
sowie vollständige Lektüre der bestehenden Wächter (`lib/designTokens.test.ts`, 828 Zeilen)
und der Design-Dokumentation. `node_modules` ist im Sandbox-Arbeitsverzeichnis nicht
vorhanden — die Tests wurden daher **nicht ausgeführt** (Installation war untersagt);
Alle Aussagen stammen aus Quelltextlektüre. Empfehlung: vor Umsetzung `npm run check`
in einer mit Dependencies ausgestatteten Umgebung nachlaufen lassen.

**Verbindliche Designrichtung:** Modern Classic Engineering — eine gemeinsame
Fundament-Ebene für alle Seiten, mit erhaltenen Speziallayouts für fachlich
begründete Produktbereiche (Engineering/CAD, Rechner, Redaktion).

---

## 1. Bestandsaufnahme der Design-Tokens

### 1.1 Token-Quellen (Stand: `dd89e18`)

| Quelle                          | Umfang                                                                                                                                          | Rolle                                                                                                                                                                                                                                                     |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/globals.css`               | 5.408 Zeilen; `:root` **169** Custom Props, `.dark` **87** Overrides; 322 Deklarationen / 189 eindeutige Namen gesamt; **55** `*-rgb`-Zwillinge | Marken-Primitives + shadcn-Rollen + Markaliase + Planer-Chrome + die gesamte Website/Planer-CSS                                                                                                                                                           |
| `app/dark-engineering.css`      | 615 Zeilen; `:root` **129**, `.dark` **71** Tokens (203 Deklarationen) + 45 `.de-`-Selektoren (36 eindeutige Klassen)                           | Dark-Engineering-Palette + Zeichenflächen-Primitive (Kanten, Ports, Node-Maße)                                                                                                                                                                            |
| `app/ladebooster-vergleich.css` | 1.216 Zeilen, ~189 Regeln, eigene `--lb-*`-Alias-Schicht (11 Aliase)                                                                            | Seitenlokal, ausschließlich Aliase auf Marken-Tokens (kein einziges Hex-Literal)                                                                                                                                                                          |
| `tailwind.config.ts`            | 200 Zeilen                                                                                                                                      | Keine Farbliterale: alle Farben über `rgb(var(--x-rgb) / <alpha-value>)`; fontSize-Skala (7 Stufen), zIndex-Skala (6 Stufen), Radius-Remap (`lg`=4 px, `md`=3 px, `sm`=0), `opacity` 15/45, **keine** eigenen `screens` (Defaults 640/768/1024/1280/1536) |
| `lib/design-system/*`           | `tokens.ts` (285 Z.), `figma-tokens.json`, `style-dictionary.config.js`, `index.ts`                                                             | **Komplett toter Layer** — null Importe im gesamten Repo, `style-dictionary` nicht einmal in `package.json`                                                                                                                                               |

Die Spezifikation `docs/superpowers/specs/2026-11-03-camp-designsprache-design.md` §3
misst 289 Token hell / 231 dunkel über beide CSS-Dateien — die Größenordnung deckt
sich mit dieser Zählung.

### 1.2 Schichtenmodell (faktisch, nicht dokumentiert)

```
Ebene 1  Primitives   --surface-canvas/panel/raised/hover, --rule(-strong),
                      --oxide, --text-high/med/low, --ok/--warn/--error,
                      --wire-*, --pipe-*, --canvas-*     (Hex + -rgb-Zwillinge)
Ebene 2  Rollen       shadcn (--background/--primary/--border/…),
                      M7 (--surface-0/1/2, --accent-line), Sidebar-Rollen
Ebene 3  Markaliase   --paper/--bone/--ink/--clay/--copper/--oak/--moss/
                      --soot/--signal/--muted-ink/--danger/…
Ebene 4  DE-Primitives --de-* (dark-engineering.css, teils identische Werte)
```

AP-2 (`docs/AP-2-TOKEN-KONSOLIDIERUNG-2026-11-04.md`) hat die gefährliche
Zwischenquellen-Problematik bereinigt: elf Rollen hatten vorher zwei Literale
(unlayered `dark-engineering.css` gewann gegen `@layer base`), heute gilt
genau ein Literal je Rolle in `globals.css` (Wächter `AP-2: jede Signalrolle…`).

### 1.3 Token-Inventory je Kategorie

| Kategorie              | Befund                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Farben**             | 55 RGB-Zwillinge, synchron per Wächter geprüft (hell+dunkel). Markenfamilie und `de-*`-Familie tragen **zurzeit identische Werte**, aber als **zwei Literale in zwei Dateien** — es gibt keinen Test, der `--wire-dc ≡ --de-wire-dc-12v-plus` etc. festhält (Drift-Risiko, siehe §9)                                                                                                                           |
| **Semantische Rollen** | Status (`ok/warn/error/warn-*`) und Leiter (`wire-*`, `de-wire-*`) getrennt benannt; **4 Wertkollisionen** belegt (Spezifikation §3.3: `#a34a24` = Oxid _und_ 24-V-Plus, `#1e6b4f` = OK _und_ PE, …) — in ausgelieferten Plänen derzeit latent, nicht gerendert (§3.4)                                                                                                                                         |
| **Typografie**         | Tailwind-Skala 12/13/14/16/20/**24**/32 (`tailwind.config.ts:23-33`) vs. Konzept-Skala 12/13/14/16/20/**26**/32 (`.h1` = 26 px mobil, `globals.css:495-520`) — **beide Stufen existieren im Rendering**. DE-Skala zusätzlich: 11/12/13/14/16/20/24/32 + Fluid-`clamp()`-Stufen (`dark-engineering.css:71-86`)                                                                                                  |
| **Abstände**           | Tailwind-4-px-Raster (Regel im Config-Kommentar) vs. `--de-space-*`-Stufen (eigener Satz, teilweise identisch) vs. Fluid-Clamps `--de-space-fluid-*`. Fluid-Werte erzeugen per Definition Off-Grid-Maße                                                                                                                                                                                                        |
| **Radien**             | `--radius: 0.25rem` (4 px) + Guard (≤4 px). Aber: **11 Literal-Radien 6/8 px in `globals.css`** (z. B. 1266, 2669, 4443, 4575, 4607) und 12 px in `ladebooster-vergleich.css:389` — der Guard prüft nur das Token, nicht Literale. `rounded-lg` ist via Remap = 4 px (kein Verstoß)                                                                                                                            |
| **Schatten**           | Ein Schattentoken `--cad-shadow-overlay` (`globals.css:2221`) für Overlays über dem Canvas. Parallel: `shadow-2xl` (`AccessibleDialog.tsx:131`, `ChatWindow.tsx:24`), `shadow-xl` (`DachPanel.tsx:33/133`), `shadow-md` (`select.tsx:75`), Literal-Schatten in `globals.css` (846, 998, 1493 …)                                                                                                                |
| **Borders**            | `--rule` (Trenner, dekorativ) vs. `--control-border` (Bedienkante ≥3:1) — sauber getrennt und dokumentiert. `--de-rule(-strong/-highlight)` parallel                                                                                                                                                                                                                                                           |
| **Z-Index**            | Brand-Skala 6 Stufen `--z-canvas…toast` (0–50), Guard prüft Reihenfolge, bannt `z-50`/`z[…]` in TSX und numerische `z-index > 50` **nur in `globals.css`**. Parallel: `--de-z-*` 8 Stufen (0–200) in `dark-engineering.css` — **7 von 8 ungenutzt**, Werte kollidieren semantisch (`de-z-panel`=10 vs `z-overlay`=10, `de-z-modal`=100, `de-z-tooltip`=200)                                                    |
| **Breakpoints**        | Tailwind-Defaults + **43 distinkte Media-Query-Parameter (90 Einsätze)** in `globals.css`, davon 36 bildschirm-/höhenbezogen (767/768/1280 häufig; One-Offs 520, 480, 430, 400, 399.98, 360, 900, 1099.98, 1399.98, 1440, 1640, 1980 px + Höhen 480/500/520/700). Mobile Shell-Query ist zentralisiert (`components/planner/ui/breakpoints.ts`, `PHONE_CHROME_QUERY`) — das ist die eine legitime Musterstelle |
| **Animationen**        | Drei Systeme: Marke `--motion-press/swap/stagger` + `--ease-out` (Keyword) + `--ease-swap` (`globals.css:258-264`); DE `--de-duration-100/150/160/300` + `--de-ease-out` = `cubic-bezier(0.16,1,0.3,1)`; Basis-Transitions hart `150ms ease` (`globals.css:426-431`). `--motion-swap`, `--motion-stagger`, `--ease-swap` haben **keinen Konsumenten** im Code (nur Guard-Wächter)                              |
| **Focus**              | Globaler Ring D-8: `outline: 2px solid var(--oxide)` (`globals.css:413-424`); dazu mindestens drei weitere Rezepte (siehe §3.2)                                                                                                                                                                                                                                                                                |

### 1.4 Tote / nicht verwendete Tokens (globals vollständig gezählt; `de-*` als Stichprobe)

- **48** in `globals.css` deklarierte Namen, die nirgends per `var()` gelesen werden —
  darunter die **gesamte Hex-Schicht der shadcn-Rollen** (`--background`, `--primary`,
  `--card`, `--muted`, `--ring`, …): Gerendert wird über die `-rgb`-Zwillinge in der
  Tailwind-Config, die Hex-Rollen sind reine Dokumentation mit eigener Driftmöglichkeit.
  Ebenfalls tot: `--sidebar-*` (8 Stück, kein Verbraucher), `--cad-palette-w`,
  `--cad-grid`, `--space-1`, `--ghost`, `--selected`, `--water`, `--danger` (Alias ohne Leser).
- **`dark-engineering.css`**: `--de-z-{canvas,edges,labels,panel,overlay,modal,tooltip}`,
  `--de-grid-unit`, `--de-duration-160`, `--de-ease-in-out`, `--de-canvas-grid-strong`,
  `--de-domain-dim`, `--de-node-h-min` ohne Konsument außerhalb der Definitionsdatei
  bzw. des toten `tokens.ts`.
- **`lib/design-system/`** (4 Dateien): kein Import; `knip.ts` würde es als toten Fund
  melden, `npm run audit:dead-code` ist aber **kein CI-Gate** (Knip-Kommentar: „bewusst
  kein hartes CI-Gate").
- Guard-Dokumentation schluckt die Toten: `lib/designTokens.test.ts` verlangt sogar die
  exakten Werte von `motion-swap`/`ease-swap` („Designkonzept 2026-11“-Block), obwohl
  nichts sie verwendet — der Wächter konserviert damit Totbestand.

### 1.5 Hardcoded-Werte & Legitimausnahmen

| Fund                                                                                           | Einordnung                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `components/DiagnosticViewer.tsx` — volle Tailwind-Palette (`bg-blue-600`, `gray-*`, `dark:*`) | **Dokumentierte Altlast** — steht auf der Ausnahmeliste `WERFT_LEGACY_TOKEN_DEBT` (`lib/designTokens.test.ts:446`), bewusste Liste statt globaler Schwächung |
| `components/planner/utils/printReport.ts:336` — `color:#333` (3-stellig) im Druck-Fenster-HTML | **Lücke im Wächter**: `COLOR_LITERAL` erfordert 6 Hex-Ziffern, `#333` rutscht durch. Fachlich legitimer Sonderwert (Druckfenster), aber unkontrolliert       |
| `scripts/**` (z. B. `regression/svg.ts`)                                                       | **Legitim** — außerhalb des Hygiene-Kreises `app/components/lib/store`, Werkzeugkontext                                                                      |
| Port-Glyphen `font-size: 0.5rem/0.5625rem` (8/9 px, `globals.css:2923-2941`)                   | **Legitimer Spezialwert**: Glyphen `+ − ~` _innerhalb_ des 12-px-Port-Visuellen, kein Text                                                                   |
| `text-[11px]` (46 Funde, fast nur `components/design-system/*` + `app/design-system`)          | Showroom-Spezialfläche — kollidiert aber mit der 12-px-Untergrenze desselben Regelwerks                                                                      |
| `text-[10px]` in `VerificationSeal.tsx:261/267`                                                | **Unbeabsichtigte Abweichung** (Produkt-UI unter der Untergrenze)                                                                                            |

---

## 2. Bestandsaufnahme der Komponenten

### 2.1 Shared-Layer (`components/`, 110 produktive `.tsx`, 83 mit Test ≈ 75 %)

| Bereich                                   | Dateien                                                                                                                                                             | Bemerkung                                                                       |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `components/ui/` (13 Komponenten)         | button ✚Test, card ✚, input, label, select, switch, AccessibleDialog ✚, ConfirmDialog ✚, DecimalInput ✚, ValidatingInput ✚, EmptyState ✚, StepperSlider ✚, Skeleton | **Ohne Test:** `input`, `label`, `select`, `switch`, `Skeleton`                 |
| `components/brand/` (9)                   | `PageShell` (Varianten `article`/`tool`/`app`), `SiteHeader`, `SiteFooter`, `SiteSection`, `ToolCard`, `GuideCard`, `Mark`, `PlanPreview`, `ContentImage`           | Die eine Seitenbasis; 24 von 28 Routen nutzen sie (siehe §3.12)                 |
| `components/planner/ui/` (25)             | Menüleiste, Werkzeugleiste, PhoneShell, StatusBar, WarningCenter, VerificationSeal, SaveIndicator, ContextMenu, Overlays …                                          | Planer-Chrome, an `.cad-*`/`.planner-*` hängend                                 |
| `components/design-system/` (4 + Stories) | Node/Edge/Inspector/HUD-Blueprint                                                                                                                                   | Statischer Showroom (`/design-system`), **keine** wiederverwendbaren Primitiven |
| Fachkomponenten                           | `nodes/` (17), `edges/`, `inspector/` (5), `sidebar/` (5), `rechner/` (4), `seo/` (8), `elektrik/` (4), `chat/` (5), `registry/` (3)                                | Speziallayouts mit eigenem Styling-Verhalten                                    |

### 2.2 Vertragssituation je Komponentenklasse

- **Button:** `components/ui/button.tsx` (cva, 6 Varianten, 4 Größen, B11-Zustandsvertrag,
  getestet) — importiert von nur **13** produktiven Dateien; **43** Dateien rendern rohe `<button>`.
  Ein Ad-hoc-Klassenmuster (`rounded border border-border px-3 py-2 text-sm
transition-shadow focus:border-transparent focus:ring-2 focus:ring-ring …`) allein
  **35×** in `components/inspector/{NodeInspectors,EdgeInspector,BatteryBankSection}.tsx`.
- **Dialog:** `AccessibleDialog` (Fokusfalle, Escape, Dialog-Stack, Portal, getestet)
  mit **7** Konsumenten (u. a. `BOMModal`, `AutoWireReviewModal`, `OnboardingWizard`,
  `ConfirmDialog`). **6** Dateien bauen `role="dialog"` selbst: `PlannerInner.tsx`,
  `analytics/Analytics.tsx`, `PlannerMenubar.tsx`, `ShortcutOverlay.tsx`,
  `VerificationSeal.tsx`, `WarningCenter.tsx`.
- **Input/Number:** vier parallele Pfade — (a) `ui/input` (base-ui, Fokus `ring-oxide`,
  nur `Chat.tsx` + als Basis von `DecimalInput`), (b) `DecimalInput` (6 Konsumenten:
  Rechner/Tools), (c) `ValidatingInput` (eigenes `<input>`, **keine** eigene
  Grundgestaltung — muss vom Aufrufer klassiert werden; 3 Konsumenten im Inspector;
  wirft weiter `type="number"`-Props entgegen, die es stillschluckt: `NodeInspectors.tsx:563`),
  (d) rohe `<input>` in 20 Dateien inkl. **echter** `type="number"`-Felder in
  `LadeboosterVergleich.tsx:911/931/944` (gegenüber dem dokumentierten B-01-Komma-Bug).
  Dazu drei Fokus-Rezepte (§3.2).
- **Select:** `ui/select.tsx` (base-ui) nur auf `tools/dach`, `tools/heizung`;
  überall sonst natives `<select>` mit eigenen Klassen.
- **Checkbox:** **keine** gemeinsame Komponente — `NodeInspectors.tsx`,
  `OnboardingWizard.tsx`, `SolaranlageRechner.tsx` bauen `type="checkbox"` selbst.
- **Switch:** `ui/switch.tsx` (base-ui, **ohne Test**), ein Konsument (`tools/heizung`).
- **Tabs:** kein gemeinsames Primitiv; zwei eigenständige `role="tablist"`-Impls
  (`PlannerToolbar.tsx:492`, `PhoneCanvasTools.tsx:188`) plus Tab-ähnliche Muster in
  `DiagnosticViewer` und `PlannerInner`.
- **Panels/Card:** drei Familien auf demselben DOM: Legacy `.panel*` (24 Dateien),
  `.cad-panel` (Planer), `.de-inspector` — `Inspector.tsx:343-346` klassiert **doppelt**
  (`panel de-inspector`, `panel-header de-inspector__header`, `panel-title de-label-eyebrow`).
  `ui/card.tsx` nur von 2 Werkzeug-Seiten.
- **Statusanzeigen:** vier Vokabulare — CSS-Klasse `.warn-card*` (8 Dateien),
  `.aw-tone*` (AutoWireReviewModal), Tailwind-Rollen `warn-critical/warning/info`
  (Tokens), eigenständige Komponenten `SaveIndicator`, `VerificationSeal`,
  `RoutingStatusSummary`, `WarningCenter`, `EmptyState`.
- **Header/Navigation:** `SiteHeader` (Website), `cad-menubar` (Planer-Desktop),
  `PlannerPhoneShell` (Planer-Handy), Eigenbau-Header in `DiagnosticViewer`.

---

## 3. Technische Inkonsistenzen

Legitime Spezialwerte sind markiert **[S]** (technisch begründet), unbeabsichtigte
Abweichungen **[D]** (Drift).

1. **[D] Zwei dunkle Akzentfarben.** `.dark { --oxide: #e2885f }` (`globals.css:289`)
   vs. `.dark { --de-accent: #e2a86a }` (`dark-engineering.css:225`). Im Hellfall sind
   beide `#a34a24`. „Genau ein Akzent“ (Designkonzept 2026-10 §1) gilt damit im
   Dunkelmodus für Website-Chrome und Planer-Canvas unterschiedlich — inklusive
   unterschiedlicher Fokusringe (D-8 nutzt `--oxide`, DE-Controls `--de-accent`).
2. **[D] Vier Fokus-Rezepte.** (a) globaler Outline-Ring Oxid (`globals.css:413-424`);
   (b) shadcn-Muster `focus:border-transparent focus:ring-2 focus:ring-ring` — 35× im
   Inspector; (c) `focus-visible:ring-ink` in 8 Dateien (Rechner, `Mark`, `select.tsx`,
   `not-found`) — Fokusfarbe **Textfarbe statt Akzent**; (d) DE
   `focus-visible:ring-[var(--de-accent)]`. Ergebnis: derselbe Zustand sieht je
   Oberfläche anders aus.
3. **[D/S] Radius-Literale ungeregelt.** Guard prüft nur `--radius ≤ 4 px`; 11 Stellen
   mit 6/8 px in `globals.css` (Handy-Chrome, Fokus-Outline-Ecken) und 12 px in
   `ladebooster-vergleich.css:389` existieren unbemerkt. Teils [S] (Touch-Chrome),
   aber nirgends als Ausnahme registriert.
4. **[D] Schriftgrößen-Boden bricht an mehreren Stellen.** 12-px-Regel
   (`tailwind.config.ts:25`, `DESIGN-GUIDELINES:39`) vs. 11-px-DE-Stufe
   (`--de-text-11`) vs. `text-[10px]` in `VerificationSeal.tsx:261` vs. **25 verschiedene
   rem-Größen** in `ladebooster-vergleich.css` (0.58 rem ≈ 9,3 px bis 2.15 rem;
   59 `font-size`-Deklarationen) vs. 15 px Sheet-Titel (`globals.css:4596`).
   Port-Glyphen 8/9 px sind [S].
5. **[D] Doppelte Headline-Stufe 24/26.** `text-xl` = 24 px (25 Funde) existiert neben
   `.h1`-Mobil = 26 px (8+ Seiten) — zwei „H2/H1-Zwischenstufen“ im selben Rendering.
6. **[D] Drei Schattenweltbilder.** Dokumentierte Doctrine „1 px Border statt Schatten“
   (DESIGN-GUIDELINES §4) vs. `shadow-2xl` an Dialog/Chat, `shadow-md` am Select,
   `shadow-xl` an `DachPanel` vs. das eine saubere Token `--cad-shadow-overlay`
   (WarningCenter/VerificationSeal/ContextMenu nutzen es korrekt).
7. **[D] Zweites Z-System.** `--de-z-*` (0–200) ungenutzt und wertekollidierend zur
   Marken-Skala; der numerische `z-index > 50`-Guard scannt nur `globals.css`, nicht
   `dark-engineering.css`. Kommentar-Dust: `AccessibleDialog.tsx:108` spricht von
   „Dialog trägt z-200“, die Klasse ist `z-sheet` (40).
8. **[D] Zwei Leiterfamilien ohne Gleichheits-Test.** `--wire-*` (globals) und
   `--de-wire-*` (dark-engineering) tragen heute identische Werte als **zwei Literale
   in zwei Dateien**. AP-2 verhindert Überschreibung der Rollen, aber keine
   künftige Drift zwischen den Familien (kein Test vergleicht sie).
9. **[D] Wächter-Lücken.** 3-stellige Hex-Literale (`#333`), `scripts/**` außerhalb
   des Hygiene-Kreises, Radius-Literale, Schriftgrößen-Boden, Media-Query-Werte,
   Klassensprach-Präfixe — keiner dieser Bereiche wird mechanisch geprüft.
10. **[S] Media-Query-Friedhof mit Einzelfallbegründung.** 43 distinkte Query-Parameter
    (90 Einsätze); die meisten Kommentare belegen Messungen („gemessen 360×740“, „Bug 19/28“).
    Das ist handwerklich legitim, aber es gibt **kein Register** — neue Seiten können
    beliebige One-Off-Pixelwerte einführen, ohne dass jemand es bemerkt.
11. **[D] `@layer`-Asymmetrie bleibt strukturell fragil.** Marken-Tokens in
    `@layer base`, `dark-engineering.css` unlayered. AP-2 hat die aktiven Konflikte
    bereinigt und testet „genau ein Literal je Rolle“ — aber eine künftig unlayered
    deklarierte Variable in `dark-engineering.css` gewinnt wieder stillschweigend.
12. **[D] Seitenfundament unvollständig.** `min-h-screen` (statt `min-h-dvh`) steht
    noch in `app/ueber-elektroplaner/page.tsx:39`, `app/ueber-werft/page.tsx:39` und
    `app/design-system/page.tsx:15`; die Spezifikation (Wächter 4) verbietet das —
    Regel existiert, Test noch nicht.
13. **[D] API-Schatten im Number-Stack.** `ValidatingInput` schluckt `type="number"`
    (Reihenfolge im JSX), `LadeboosterVergleich` verwendet dagegen echte
    `type="number"`-Rohfelder — dieselbe Eingabeart, zwei Verträge.
14. **[S] Tote Selector-Hälfte.** `:root[data-theme='dark-engineering']`
    (`dark-engineering.css:207`) wird nie gesetzt (Spezifikation B16) — ungefährlich,
    aber tote Deklaration.

---

## 4. Doppelte Implementierungen

| #   | Doppelung                                                                                                 | Ausmaß                                    | Bewertung                                                                                            |
| --- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| D1  | **Buttons**: `ui/button` vs. rohe `<button>` vs. Ad-hoc-Klassenketten                                     | 13 vs. 43 Dateien; ein Muster 35×         | Höchste Hebelwirkung: Zustands-/Fokus-/Hover-Vertrag existiert, wird aber nur von Minderheit genutzt |
| D2  | **Dialoge**: `AccessibleDialog` vs. 6 Eigen-`role="dialog"`                                               | 6 Dateien mit eigener Fokus-/Escape-Logik | A11y-Risiko: jede Eigenimpl muss Fokusfalle, Stack, Scroll-Sperre selbst richtig machen              |
| D3  | **Number-Felder**: `DecimalInput` / `ValidatingInput` / rohe Inputs                                       | 3 Systeme + 20 Rohdateien                 | Drei visuelle Verträge, zwei Komma-Bug-Regeln, tote `type="number"`-Props                            |
| D4  | **Input-Fokus**: `ring-oxide` vs. `ring-ink` vs. `focus:border-transparent`                               | §3.2                                      | Selbe Interaktion, drei Farben                                                                       |
| D5  | **Tabs**: zwei `role="tablist"`-Impls im Planer + 2 Varianten                                             | 4 Dateien                                 | Kein gemeinsamer Tastatur-/ARIA-Vertrag                                                              |
| D6  | **Checkbox**: 3 Eigenbauten                                                                               | 3 Dateien                                 | Klein, aber ein klarer Kandidat für `ui/checkbox`                                                    |
| D7  | **Status-Vokabular**: `.warn-card*` vs. `.aw-tone*` vs. `warn-*`-Tokens vs. Statuskomponenten             | 4 Systeme                                 | Semantik (critical/warning/info) viermal definiert                                                   |
| D8  | **Panel-Klassen**: `.panel*` vs. `.cad-panel` vs. `.de-inspector` vs. `ui/card`                           | 24 + n + doppelt klassiert + 2            | B1 der Spezifikation: drei Klassensysteme auf einem DOM                                              |
| D9  | **Token-Schichten**: Marken-Rollen vs. `de-*` vs. tote `lib/design-system`-TS-Schicht vs. `--lb-*`-Aliase | 4 Schichten                               | `--lb-*` ist das korrekte Muster (Alias ohne Literal); `lib/design-system` ist tot                   |
| D10 | **Breakpoint-Logik**: CSS-Media-Queries vs. `breakpoints.ts` vs. `matchMedia` in Hooks                    | zentralisiert für Phone-Query, sonst frei | Größtenteils gelöst (breakpoints.ts), Rest ohne Register                                             |
| D11 | **Showroom vs. Produkt**: `components/design-system/*`-Blueprints vs. echte Knoten/Inspector              | 4 Blueprint-Dateien (+Stories)            | Dupliziert Markup und Styles, kann vom Produkt abdriften (kein Test gegen Produkt)                   |

Nicht als Doppelung gewertet (bewusst getrennt): `ConfirmDialog` baut auf
`AccessibleDialog` auf (Komposition, korrekt); `DecimalInput` wrappt `ui/input`
(Komposition, korrekt); Website-Header vs. Planer-Chrome sind getrennte Shells mit
unterschiedlichem Auftrag.

---

## 5. Dokumentationswidersprüche

| #   | Widerspruch                                                  | Belege                                                                                                                                                                                                                                                                                            |
| --- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W1  | **12-px vs. 11-px-Untergrenze** — dieselbe Datei sagt beides | `DESIGN-GUIDELINES:39` („Kein Text unter 12 px“) vs. `:146` („Kein Text unter 11px“) und `:230` (Checkliste „11px Minimum“); Code folgt beiden (`--de-text-11`, `VerificationSeal` 10 px). Spezifikation §5 entscheidet: **12 px ohne Ausnahme**, `--de-text-fluid-11` entfällt                   |
| W2  | **Fluid verboten vs. Fluid gelobt**                          | `DESIGN-GUIDELINES:40` („Skala statt Fluid, keine clamp-Sonderwege“) vs. `DARK-ENGINEERING-DESIGN-SYSTEM.md` (Fluid-Typografie/Spacing als Kernstück) vs. `dark-engineering.css:81-86`                                                                                                            |
| W3  | **Mono-Regel dreifach**                                      | `DESIGN-KONZEPT-2026-10.md:57` und `DESIGN-GUIDELINES:37` („Mono nur Tastenkürzel/CSV, nicht für Labels/Statusleiste“) vs. `DESIGN-GUIDELINES` §7 („Value rechts 13px mono“) vs. Code: `.measure`, `.de-kv-value`, `.de-label-eyebrow`, `index-label`, Inspector-Titel mono (`Inspector.tsx:346`) |
| W4  | **Typo-Skala 24 vs. 26**                                     | `tailwind.config.ts:23-24` („12/13/14/16/20/**24**/32“) vs. `DESIGN-KONZEPT-2026-10.md:54` und `DESIGN-GUIDELINES:40` („…20/**26**/32“) — beide existieren im Rendering                                                                                                                           |
| W5  | **Ein Akzent vs. zwei dunkle Akzente**                       | `DESIGN-GUIDELINES:22` („Oxid dunkel `#e2885f`“) vs. `DARK-ENGINEERING-DESIGN-SYSTEM.md` (`--de-accent: #e2a86a`)                                                                                                                                                                                 |
| W6  | **Schatten absolut vs. Schattentoken**                       | `DESIGN-GUIDELINES` §4 („Kein Box-Shadow auf Cards“, „shadow-lg/md im Canvas verboten“) vs. §4/§8 (`--cad-shadow-overlay` erlaubt) vs. gelebter `shadow-2xl/xl/md` außerhalb des Canvas                                                                                                           |
| W7  | **Z-Ebenen: drei Systeme in drei Dokumenten**                | globals-Kommentar/Designkonzept 2026-10 (6 Stufen 0–50) vs. `DESIGN-GUIDELINES` §6 („Nodes 1, Panels 5, Label 4“) vs. `--de-z-*` (0–200)                                                                                                                                                          |
| W8  | **Veraltete „Quelle der Wahrheit“**                          | `DARK-ENGINEERING-DESIGN-SYSTEM.md:7` nennt `lib/design-system/tokens.ts` als Quelle — die Datei hat **null Importe**; `DESIGN-SYSTEM-OUTPUT.md:40` zeigt `--de-surface-overlay: rgba(22,26,31,0.88)`, aktuell ist `#161a1f` deckend (bewusste Änderung, Dokument nicht gefolgt)                  |
| W9  | **Spezifikation selbst teilweise überholt**                  | `2026-11-03-…design.md` §3/§4 beschreiben die nie gerenderten `#f87171`-Zeilen und die `-rgb`-Drift als aktuellen Stand — beides ist durch AP-2 (04.11.) behoben; Wer jetzt danach liest, arbeitet mit einem Altbild                                                                              |
| W10 | **Dokument-Routing unvollständig**                           | `AGENTS.md` §2 verlinkt nur `DESIGN-KONZEPT-2026-10.md` — `DESIGN-KONZEPT-2026-11.md`, die Designsprachen-Spezifikation und `docs/audits/` sind dort nicht verortet; fünf konkurrierende „maßgebliche“ Design-Dokumente ohne Klarheitsreihenfolge                                                 |
| W11 | **Showroom einseitig**                                       | `/design-system` dokumentiert ausschließlich Dark Engineering (B2 der Spezifikation) — die Papier-/Website-Welt hat keine Referenzansicht; zusätzlich 11-px-Typo im Showroom, die das 12-px-Regelwerk desselben Projekts bricht                                                                   |

---

## 6. Zielarchitektur — Camp Design System 1.0

Grundlage: die bereits freigegebene Schichtenentscheidung der Spezifikation
(`docs/superpowers/specs/2026-11-03-camp-designsprache-design.md` §4) — hier um
Komponenten- und Produktlayout-Ebene ergänzt und mit den Audit-Befunden präzisiert.

### A. Gemeinsame Foundations (verbindlich für ALLE Seiten)

**A1 · Eine Literalsource.**

- `app/globals.css` ist die **einzige** Datei für geteilte UI-Farben (Ebene 1).
- `app/dark-engineering.css` reduziert sich auf **Zeichenflächen-Primitive**:
  Leiterdomänen (`--de-wire-*`), Pipes, Ports, Node-Geometrie, Grid, non-scaling-stroke.
  Alles, was Seitenfläche/Text/Linie/Status ist, entfällt dort zugunsten von Ebene 1
  (Wächter-Kreis wie in Spezifikation §12.1 erweitern).
- `--lb-*`-Muster (Aliase ohne Literal) ist die **Vorlage** für seitenlokalen
  Zuschnitt; neue seitenlokale Hex-Literale sind verboten.
- Die tote Schicht `lib/design-system/*` wird gelöscht **oder** als echter
  Style-Dictionary-Pipeline-Block mit einem einzigen Konsumenten neu aufgesetzt —
  nichts dazwischen.

**A2 · Typografie.** Eine Skala: **12 · 13 · 14 · 16 · 20 · 24 · 26 (.h1 mobil) · 32**
(26 als dokumentierte H1-Stufe führen, statt sie heimlich neben 24 zu pflegen — oder
26 in der Migrationsphase auf 24 anheben; Entscheidung in einem PR, dann eine Quelle).
Untergrenze **12 px** für Text; Ausnahme nur für Glyphen in Symbolen ≤12 px (Port-`+ − ~`),
in der CSS-Datei als kommentierte Sonderregel registriert. Fluid ausschließlich für
den Display-Hero (Spezifikation §5, `clamp(2.5rem, 1.6rem+4.4vw, 4rem)`), nirgends sonst.
Mono-Regel **einen** Satz lang festlegen und in alle Docs schreiben (Empfehlung:
Zahlen/Messwerte mono mit `tabular-nums` erlaubt; Überschriften, Labels und Status nie mono —
damit sind `index-label`/Eyebrows/`.de-label-eyebrow` zu prüfen).

**A3 · Raum & Radius.** Stufen 4/8/12/16/24/32/48/64; `--de-space-fluid-*` entfällt.
Radius global 4 px (`--radius`), Canvas-Mikro 2 px (`rounded-[2px]`-Bestand bleibt als
`--radius-canvas`), 6/8-px-Touch-Chrome nur noch über **ein** benanntes Token
(`--radius-touch`) — Literal-Radien wandern dorthin oder auf 4 px.

**A4 · Bewegung.** Ein Satz: `--motion-press` 150 ms, `--motion-swap` 300 ms,
`--motion-stagger` 100 ms; `--ease-out` (Keyword) für Feedback, `--ease-swap`
`cubic-bezier(0.2,0,0,1)` für Zustandswechsel. `--de-duration-*` und
`--de-ease-out` werden zu Aliassen dieser Werte (eine Wahrheit, zwei Namen maximal).
`prefers-reduced-motion` bleibt global (bereits `globals.css:1417`).

**A5 · Ebenen.** Nur noch die 6-Stufen-Skala `--z-canvas/overlay/chrome/popover/sheet/toast`
(0–50). `--de-z-*` wird gelöscht oder exakt auf die Stufen abgebildet; Numerik-Wächter
wird auf **alle** CSS-Dateien ausgeweitet.

**A6 · Interaktionszustände (ein Vertrag für alle Controls).**

- Fokus: **ein** Rezept — `outline: 2px solid var(--oxide); outline-offset: 2px`
  (D-8) mit einer einzigen dokumentierten Canvas-Override-Regel
  (`!important` gegen xyflow, wie gehalten). `ring-ink` und
  `focus:border-transparent …` wandern raus (Ratchet, §8).
- Hover/Active/Disabled: `brightness(0.94)` / `--press-scale` / `opacity .5`
  (bereits in `globals.css:426-440` und `button.tsx`).
- Trefferflächen 44 px (überall bereits Norm — Wächter existiert für Planer-Controls).

**A7 · Semantik-Trennung.** Statusfarben (`ok/warn/error/warn-*`) nie anstelle einer
Leiterdomänenfarbe; Leiterfarben nie in der Oberfläche (Spezifikation §3.4, als Test).
Der dunkle Akzent wird auf **einen** Wert festgelegt (Vorschlag: `--oxide` als Quelle,
`--de-accent: var(--oxide)`-Alias) — dann stimmen Fokus, Knopf und Canvas-Akzent.

### B. Gemeinsame UI-Komponenten (`components/ui` = Vertragsschicht)

| Gruppe             | Umsetzung                                                                                                                                                                                                                                                                                                        |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Navigation**     | `NavItem`-/`Menu`-Primitive für `SiteHeader` und Planer-Menüleiste teilen Zustandsklassen (aktiv/hover/focus); die Shells bleiben getrennt                                                                                                                                                                       |
| **Buttons**        | `ui/button` als einzige Vollvariante; Rohergebnisse migrieren über `buttonVariants` (zuerst Inspector-Ad-hoc-Kette, dann Rechner/Tools). Spezialfälle (Icon-Buttons 44 px, Status-Umriss) als dokumentierte Varianten `icon`/`status`, nicht als Eigenbau                                                        |
| **Formulare**      | **Ein** `Field`-Fundament: `ui/input` als Basis für `DecimalInput` und `ValidatingInput` (behalten ihre Verträge: Komma-Normalisierung, Regel-Validierung — aber eine Gestaltung, ein Fokus). Dazu `ui/checkbox` (neu, 3 Altlasten migrieren), `ui/select` als Standard für alle Selects, `StepperSlider` bleibt |
| **Dialoge**        | `AccessibleDialog` = der eine Overlay-Vertrag. Die 6 Eigenbauten werden entweder umgestellt oder mit schriftlicher Begründung als `EXCEPTIONS`-Liste registriert (wie `WERFT_LEGACY_TOKEN_DEBT` — Ausnahme ja, Schweigen nein). Schatten: alle Overlays auf `--cad-shadow-overlay`                               |
| **Statusanzeigen** | Ein `StatusChip` (Umriss/Ton, nie gefüllter Knopf — B6-Regel) + `StatusBanner` (kritisch/warn/info) als Nachfolger von `.warn-card*` und `.aw-tone*`; `WarningCenter`/`VerificationSeal`/`SaveIndicator` bleiben fachliche Komponenten, nutzen aber dieselbe Vokabular-Komponente                                |
| **Panels**         | `ui/card`/`Panel` eine Gestaltung (Fläche `bg-card`, 1-px-`border-border`, Radius 4). `.panel*`-Bestand wandert konsolidiert; `Inspector.tsx` verliert die Doppelklassierung                                                                                                                                     |
| **Tabs**           | Ein `ui/tablist`-Primitiv (ARIA + Tastatur), die zwei Planer-Impls migrieren                                                                                                                                                                                                                                     |

### C. Spezialisierte Produktlayouts (dürfen eigene CSS-Flächen behalten)

| Familie                      | Spezialrecht                                                                                                                                                                         | Grenze                                                                                                                                          |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Engineering/CAD (Planer)** | `.cad-*`-Chrome, `.planner-*`-Shell, Node-/Port-/Edge-Geometrie, Canvas-Media-Queries (Höhen-Queries, Querformat-Regeln), Phone-Shell, Print-Regeln, `!important`-Fokus gegen xyflow | Nutzt Foundations A1–A7; eigene Klassen nur für Zeichenfläche/Shell, keine eigenen Farbliterale, keine eigenen Z-/Typo-/Fokus-Systeme           |
| **Rechner & Werkzeuge**      | Dichte-Layouts (2-spaltig, Ergebnis-Block), `RechnerLeiste`, Tool-spezifische Seitenpanels                                                                                           | Nur über gemeinsame `Field`-/`Button`-Primitive; lokale Klassen als Aliase                                                                      |
| **Redaktionelle Inhalte**    | `PageShell` article/tool, `.h1/.h2/.kicker`, Display-Hero, Bildbehandlung (`--image-outline`), Guide-spezifische Sondermodule (z. B. `RoadTripAnimation`)                            | Kein `min-h-screen`, keine eigenen Farb-/Typo-Skalen                                                                                            |
| **SEO-Vergleichsseiten**     | Seitenlokalstylesheet wie `ladebooster-vergleich.css` erlaubt (Alias-Schicht `--lb-*`)                                                                                               | Nur Aliase + registrierte Sonderstärken; die 25 eigenständigen Schriftgrößen und 12-px-Radius werden auf Skala gebracht                         |
| **Diagnose/Altlast**         | `DiagnosticViewer` bis zur Tokenisierung auf der Ausnahmeliste                                                                                                                       | Zeitlich befristet, Eintrag mit Datum versehen                                                                                                  |
| **Showroom**                 | `/design-system` + Blueprints                                                                                                                                                        | Erweitert werden, bis er auch die Website-Welt zeigt (B2); Blueprints gegen Produkt-Komponenten abgleichen oder als Story-Alternative markieren |

**Global vereinheitlicht (nicht verhandelbar):** Farbliterale, Typo-Skala/-Boden,
Raum-/Radius-Stufen, Z-Skala, Fokus-/Hover-/Press-Zustand, Status-Vokabular,
Button-/Field-/Dialog-Verträge, Seitenfundament (`PageShell`), Token-Wächter.
**Spezial beliebig (mit Registrierung):** Zeichenflächen-Farben je Leiterdomäne,
Node-Maße, Shell-Responsive-Queries, Print, Seitenkomposition, dekorative Animation.

---

## 7. Migrationsvorschlag

Reihenfolge folgt der bindenden AP-Logik der Spezifikation (AP-1 → AP-6); jeder
Schritt ist ein eigener PR mit grünem Gate und visueller Prüfung nach
`docs/UI-BASELINE.md` §4.

**Phase 0 — Dokument-Klarheit (kleinster PR, höchste Wirkung).**
Eine kanonische Datei `docs/DESIGN-SYSTEM-1.0.md` (dieses Audit als Grundlage),
die die elf Widersprüche §5 entscheidet; `AGENTS.md` §2 verlinkt sie + die
Spezifikation; Altdokumente bekommen Kopfzeilen mit Geltungsstatus
(„abgelöst durch …“ / „gilt nur für Zeichenfläche“). Kein Code.

**Phase 1 — Foundations bereinigen (unsichtbar, Guard-gesichert).**

1. Totbestand löschen nach `knip`-Befund: 48 ungenutzte globals-Tokens (oder
   dokumentierte Alias-Beibehaltung), `--de-z-*`-Rest, `lib/design-system/*`
   (oder echte Pipeline), `--motion-swap`/`--ease-swap`-Entscheidung (nutzen oder löschen).
2. Dunkler Akzent angleichen (`--de-accent` → Alias auf `--oxide`) + Gleichheits-Test
   der Leiterfamilien (`--wire-*` ≡ `--de-wire-*`).
3. Literal-Radien und 6/8-px-Touch-Chrome auf `--radius(-touch)` ziehen; 10-px-Fund
   in `VerificationSeal` auf 12 px; Ladebooster-Schriftgrößen auf Skala.
4. `min-h-screen`-Seiten auf `PageShell`/`min-h-dvh` (Spezifikation-Wächter 4 als Test).
5. Wächterlücken schließen (3-stellige Hex, Radius, Schriftboden — §8, Regeln R1–R3).

**Phase 2 — Komponenten-Konsolidierung (sichtbar nur als Gleichheit).**

1. Ratchet-Zähler einführen: rohe Button-Muster, `focus:border-transparent`-Fund,
   `ring-ink`-Fund, Eigen-`role="dialog"`-Liste — jede Zahl darf nur sinken.
2. Inspector-Ad-hoc-Felder auf `Field`-Fundament; `ValidatingInput` erbt die
   Gestaltung von `ui/input` (Vertrag: `type="number"`-Prop warnen statt schlucken).
3. `ui/checkbox` + `ui/tablist` einführen, Altlasten migrieren.
4. Eigen-Dialoge umstellen oder als Ausnahme registrieren (mit Begründungstext,
   wie der bestehende `a11y`-Ausschluss-Kommentar).

**Phase 3 — Oberflächen-Konsolidierung.**
`Inspector.tsx` Doppelklassierung lösen; `.panel*`-Familie gegen `Panel`-Primitive
abtragen (Konsumentenliste aus §2.2); Status-Chips aus `.warn-card*`/`.aw-tone*`
auf `StatusChip`; Blueprint-/Showroom-Erweiterung um die Website-Welt.

**Phase 4 — Dokument & Wächter finalisieren.**
Spezifikation §3/§4 auf AP-2-Stand nachziehen; `docs/DESIGN-SYSTEM-1.0.md` als
einzige Referenz in `AGENTS.md`; visuelle Baselines nach UI-BASELINE §4 erneuern
(Vorher/Nachher belegen).

---

## 8. Automatisierbare Designregeln

Bestehende Prüfungen bleiben (Token-Guard, Kontraste, RGB-Zwillinge, z-Skala,
B6-Destructive, Button-Vertrag, axe, `rendered-contrast.spec.ts`, Golden Screenshots,
Architekturtests `scripts/architecture/libBoundary.test.ts`). Ergänzungen — jeweils
mit **Ausnahmeliste statt Pauschalverbot**, damit technisch notwendige Spezialfälle
möglich bleiben:

| #   | Regel                                                                                                                                                                  | Mechanismus                                                                                                                             | Ausnahme-Weg                                                                                            |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| R1  | **Eine Literalsource:** kein Hex/`rgba(`/`hsl(` in TS/TSX **und** kein neues Hex außerhalb `globals.css`/`dark-engineering.css`-Zeichenblock                           | Erweiterung des bestehenden `COLOR_LITERAL`-Scans: 3-stellige Hex dazu, `dark-engineering.css` in den Kreis, Rollen-Parität (AP-2-Test) | Explizite Dateiliste mit Begründung + Datum (wie `WERFT_LEGACY_TOKEN_DEBT`), jede Zeile reviewpflichtig |
| R2  | **Rasterzwang:** keine neue Utility-Stufe außer 4/8/12/16/24, keine neuen Off-Grid-`p-0.5/gap-1.5/px-2.5`-Funde                                                        | Scan der Quelle gegen Ratchet-Liste (Bestand als startende Zahl, nur absinkend erlaubt)                                                 | Registrierte Sonderwerte (Canvas-Maße, Druck-Layout) in einer Comment-Liste im Test                     |
| R3  | **Schriftboden 12 px:** kein `font-size` < 12 px in gebautem CSS, kein `text-[10px]`/`text-[11px]` in Produkt-Code                                                     | PostCSS-Scan aller `app/**/*.css` + TSX-Arbitrary-Classes                                                                               | Glyphen-Liste (Port-Symbole) + Showroom-Verzeichnis `/design-system`                                    |
| R4  | **Eine Z-Skala:** numerische `z-index > 50` und `z-50`/`z[…]` in **allen** CSS/TSX, kein zweites `--de-z-*`-System (oder nur Aliase auf `--z-*`)                       | Erweiterung des bestehenden Z-Tests auf `dark-engineering.css`                                                                          | lokaler Stapelkontext-Kleinstwerte (bereits heute erlaubt, <50)                                         |
| R5  | **Ein Fokusrezept:** neue Vorkommen von `focus:border-transparent`, `ring-ink`, Eigen-Focus-Ringen verboten (Ratchet auf heutige Zahl)                                 | Quelltext-Scan wie B6-Test                                                                                                              | Globaler Outline-Override im Canvas (Dokumentation im Testkommentar)                                    |
| R6  | **Breakpoint-Register:** Media-Query-Pixelwerte in `globals.css` müssen in der erlaubten Menge stehen (767/768/1280/… + Höhe 480/500/520/700 + dokumentierte One-Offs) | PostCSS-Scan der `@media`-Params                                                                                                        | Neue One-Offs nur mit Eintrag + Messkommentar (Pflichtfeld im Test)                                     |
| R7  | **Radius-Literale:** kein `border-radius` > 4 px außer `--radius-touch`-Verwendung                                                                                     | PostCSS-Scan                                                                                                                            | Touch-Chrome-Token, dekorative Runde (Dot/Pill) als Klassen-Form erlaubt                                |
| R8  | **Ein Seitenfundament:** jede Content-Route nutzt `PageShell`, kein `min-h-screen` in `app/**`                                                                         | Regeltest wie Spezifikation §12.4                                                                                                       | `planer` (App-Shell), Showroom mit Begründung                                                           |
| R9  | **Dialog-Monopol:** neue `role="dialog"` nur in `AccessibleDialog` oder in der Ausnahme-Liste                                                                          | Scan wie B6                                                                                                                             | Registrierte Eigenbauten mit Pflicht-Kommentar (Fokusfalle/Stack/Scroll-Sperre belegt)                  |
| R10 | **Leiter ≡ Status-Familie:** `--wire-*`/`--pipe-*`/`--ok/warn/error` müssen sich mit ihren `de-*`-Pendants in **beiden** Themes decken                                 | neuer Gleichheitstest über beide CSS-Dateien                                                                                            | keine (Wertänderung nur als Paar-PR)                                                                    |
| R11 | **Seitenlokale CSS-Dateien:** neue Dateien nur mit Alias-Schicht (Muster `--lb-*`), keine Literal-Font-Größen außerhalb der Skala                                      | Scan neuer `app/*.css`                                                                                                                  | Registrierte Sonderstärken (z. B. Display-Hero-Clamp)                                                   |
| R12 | **Totbestand:** definierte, nie gelesene Tokens melden (knip-artiger CSS-Scan) als CI-Soft-Gate (Kommentar-Report) oder hart für **neue** Tokens                       | erweiterter `knip`-Lauf bzw. eigener Test                                                                                               | Guard-only-Tokens müssen `/* guard-only */` tragen                                                      |
| R13 | **Showroom-Parität:** `components/design-system`-Blueprints dürfen keine Klassen tragen, die das Produkt nicht kennt (oder umgekehrt)                                  | Klassen-Abgleich Blueprint ↔ Produkt                                                                                                    | bewusst dekorative Story-Elemente                                                                       |
| R14 | **Baselines & Kontrast bleiben der Rückhalt:** jede Phase endet mit `visual.spec.ts` + `visual-de-pixel.spec.ts` + `rendered-contrast.spec.ts` + `a11y.spec.ts` grün   | bestehende CI (quality.yml M-14, visual-Job)                                                                                            | Snapshot-Update nur nach UI-Freigabe (UI-BASELINE §4)                                                   |

Nicht automatisierbar, deshalb als Review-Regel: inhaltliche Dokumentationspflicht —
wer eine Fondations-Regel ändert, ändert sie in `DESIGN-SYSTEM-1.0` **und** im Test
(Grundsatz des Designkonzepts 2026-10, hier verallgemeinert).

---

## 9. Priorisierte technische Risiken

| P      | Risiko                                                                                        | Beleg                                                                                                   | Folge bei Nichtbehandlung                                                                                                                                                            | Gegenmaßnahme                                                                             |
| ------ | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| **P1** | **Zwei dunkle Akzente + Status/Leiter-Wertkollisionen**                                       | `globals.css:289` vs. `dark-engineering.css:225`; Spezifikation §3.3                                    | Fokus, Primäraktion und Canvas-Akzent weichen im Dunkelmodus voneinander ab; Kollisionswerte bei künftig gezeichneten Domänen (24 V, PE, Hot) zerstören die Farbblindheitssicherheit | Phase 1.2 (Alias + Paar-Test R10) + AP-3-Regel als Test                                   |
| **P1** | **Wächter-Lücken (3-stellige Hex, Radius, Schriftboden, Z außerhalb globals, Media-Queries)** | `printReport.ts:336`; 11 Radius-Literale; `VerificationSeal` 10 px                                      | Regeln gelten nur dort, wo jemand hinschaut — neue Seiten führen unbemerkt widersprüchliche Designs ein                                                                              | R1/R3/R4/R6/R7 in `lib/designTokens.test.ts` ergänzen (ein PR, bestehende Guards bleiben) |
| **P1** | **Toter Token-Layer mit „Quelle der Wahrheit“-Etikett**                                       | `lib/design-system/*` (0 Importe), `DARK-ENGINEERING-DESIGN-SYSTEM.md:7`                                | Bearbeiter editieren die tote Quelle statt das gerenderte System → Drift mit falscher Sicherheit                                                                                     | Phase 1.1: löschen oder Pipeline echt machen; Doc-Kopfzeile                               |
| **P2** | **Dialog-/Button-/Input-Vielfalt (D1–D3)**                                                    | 43 rohe Buttons, 6 Eigen-Dialoge, 3 Number-Systeme                                                      | Inkonsistente Zustände und A11y-Regressionen je neuer Seite; Komma-Bug kann zurückkehren (echte `type="number"` in Ladebooster)                                                      | Phase 2 mit Ratchet-Regeln R5/R9 + Migration der Inspector-Kette                          |
| **P2** | **Elf Dokumentationswidersprüche ohne Klarheitsreihenfolge**                                  | §5 W1–W11                                                                                               | Zwei Entwickler folgen beiden Dokumenten und bauen zwei verschiedene Systeme                                                                                                         | Phase 0: `DESIGN-SYSTEM-1.0.md` + Geltungsstatus auf Altdokumenten                        |
| **P2** | **Vier ungenutzte/teils ungenutzte Token-Systeme nebeneinander**                              | 48 tote globals-Tokens, `--de-z-*`, `--motion-swap`/`--ease-swap` (guard-konserviert), `--lb-*` (legit) | Pflegeaufwand und Irrtum über „welcher Name ist der echte“                                                                                                                           | Phase 1.1 + R12                                                                           |
| **P2** | **Seitenfundament unvollständig**                                                             | `min-h-screen` in 2 `ueber-*`-Seiten + Showroom                                                         | Leere Bänder/Abweichende Höhenlogik — genau der Altbestand, den `PageShell` abschaffte                                                                                               | R8-Test                                                                                   |
| **P3** | **Breakpoint-One-Offs ohne Register**                                                         | 43 Query-Parameter in `globals.css`, teils dokumentiert                                                 | Langsam wachsende Sonderlogik, keine Erkennung neuer Willkür                                                                                                                         | R6 (Register + Ratchet)                                                                   |
| **P3** | **Showroom/Blueprints als zweite Wahrheit**                                                   | `components/design-system/*`, 11-px-Typo                                                                | Showroom zeigt etwas anderes als das Produkt; „Design-System-Seite“ wirkt wie Referenz, ist aber DE-spezialisiert                                                                    | Phase 3 + R13                                                                             |
| **P3** | **Fünf UI-Komponenten ohne Test** (`input`, `label`, `select`, `switch`, `Skeleton`)          | `components/ui/*`                                                                                       | Kontraktbruch beim Austausch (base-ui-Upgrade) unbemerkt                                                                                                                             | Kleintests analog `button.test.tsx`                                                       |
| **P3** | **Kommentar-Drift** (`z-200`-Kommentar, `data-theme`-Selektor)                                | `AccessibleDialog.tsx:108`, `dark-engineering.css:207`                                                  | Leser verlieren Vertrauen in Kommentare als Dokumentation                                                                                                                            | Aufräumen in Phase 1                                                                      |

---

### Anhang A — Prüfbefehle (zum Nachlauf in einer Dependencies-Umgebung)

```bash
npm ci
npm run check                      # lint + format + 2× typecheck + coverage
npx vitest run lib/designTokens.test.ts
npx playwright test tests/e2e/a11y.spec.ts tests/e2e/rendered-contrast.spec.ts
npm run audit:dead-code            # Befundliste reviewen (kein Gate)
```

### Anhang B — Geprüfte Quellen (Auszug)

`app/globals.css`, `app/dark-engineering.css`, `app/ladebooster-vergleich.css`,
`tailwind.config.ts`, `lib/designTokens.test.ts`, `lib/design-system/*`,
`components/ui/*`, `components/brand/*`, `components/planner/ui/*`,
`components/design-system/*`, `components/inspector/*`, `components/rechner/*`,
`app/layout.tsx`, `components/theme/SystemThemeSync.tsx`,
`.github/workflows/{ci,quality,baselines}.yml`, `package.json`, `knip.ts`,
`docs/DESIGN-KONZEPT-2026-10.md`, `docs/DESIGN-KONZEPT-2026-11.md`,
`docs/DESIGN-GUIDELINES-DOS-DONTS.md`, `docs/DARK-ENGINEERING-DESIGN-SYSTEM.md`,
`docs/DESIGN-SYSTEM-OUTPUT.md`, `docs/UI-BASELINE.md`, `docs/COMPONENT-REGISTRY.md`,
`docs/AP-2-TOKEN-KONSOLIDIERUNG-2026-11-04.md`,
`docs/superpowers/specs/2026-11-03-camp-designsprache-design.md`,
`docs/architecture/ARCHITECTURE-RULES.md`, `AGENTS.md`.
