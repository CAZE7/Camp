# UI/UX-Audit — Camp (`7c54088`, 2026-12-03)

**Stand:** `7c54088` (Branch `arena/8ed44f07-camp`, Merge #619 inkl. #621)  
**Umfang:** Vollständiges Frontend-UI/UX-Audit (Desktop, Tablet, Handy Hoch- und Querformat, Touch/Tastatur/A11y, Designsystem/Tokens, Bauteilkarten, Kanten, Werkzeugseiten `/tools/dach/` und `/tools/heizung/`, `/design-system/`).  
**Art des Berichts:** **Rein dokumentarischer Audit-Bericht** — keine Produktivcode-, Test-, Baseline- oder Konfigurationsänderung.

---

## 1. Methodik und Prüfgrenzen

Das Audit stützt sich auf:

1. **Quelltext-, CSS-, Store- und AST-Prüfung** über App-Shells (`app/`), Planer-Oberfläche (`components/Planner*.tsx`, `components/planner/**`, `components/nodes/**`, `components/edges/**`, `components/inspector/**`, `components/sidebar/**`, `components/brand/**`, `components/ui/**`), Store (`store/**`), Designsystem (`app/globals.css`, `app/dark-engineering.css`, `tailwind.config.ts`) und Guard-Tests (`lib/designTokens.test.ts`, `app/handleGeometry.test.ts`, `tests/e2e/*.spec.ts`).
2. **Statische und komponentenbezogene Prüfgates** in dieser Sandbox (`npm run typecheck`, `npm run typecheck:tests`, `npm run lint`, `npm run format:check`, `npm run test:coverage` bzw. gezielte Vitest/jsdom-Suites).
3. **Historische Chromium-Messdaten** aus `scripts/design-audit/ergebnis/` (Stand `2026-11-04`, Commit `e0c2cfc`) als Referenz für gemessene Canvas-Überdeckungen.

**Ausdrückliche Grenze (Browser/Playwright):**  
In dieser isolierten Audit-Umgebung ist kein lokaler Chromium-Binary installiert, und `npx playwright install chromium` schlägt mangels Netzzugriff auf `cdn.playwright.dev` fehl (`ECONNRESET`). Echte Browser-Läufe (`npm run e2e`, axe-core gegen gerendertes DOM, reale `getComputedStyle`- und Bounding-Box-Messungen auf `7c54088`) wurden daher **nicht** ausgeführt. Alle Geometrie- und Fokus-Befunde dieses Berichts sind am aktuellen Quelltext, CSS und bestehenden Tests belegt und sollten nach Umsetzung in einem CI-/Lokal-Lauf mit Chromium (`npm run e2e:build`) verifiziert werden.

---

## 2. Was bereits stark umgesetzt ist (Stärken)

Bevor auf die Befunde eingegangen wird, hebt der Codestand mehrere tragfähige Konzepte hervor:

- **Konsequentes Design-Token- und Gate-Fundament:** `lib/designTokens.test.ts` prüft statisch per PostCSS/AST Kontraste, `z-index`-Schichten, Token-Parität zwischen Hell- und Dunkelmodus sowie Tailwind-RGB-Zwillinge. `app/handleGeometry.test.ts` sichert die 44-px-/60-px-Touch-Trefferzonen an React-Flow-Handles ab.
- **Saubere Trennung zwischen Zeichenfläche und Handy-Hülle (`PlannerInner.tsx`):** `PlannerPhoneLayer`, `PlannerPhoneHeader` und `PlannerPhoneNav` halten auf schmalen Viewports genau eine aktive Bedienebene, setzen `inert` + `aria-hidden` gezielt auf `planner-canvas-surface` statt auf den ganzen Workspace und sperren unter `/planer/` das Dokument-Scrollen über `.planner-root-active`.
- **Durchdachte Touch- und Tastatur-Basis:** `flowInteraction.ts` trennt Coarse- und Fine-Pointer-Gesten (Doppeltipp-Zoom aus gegen Tap-to-Connect, großer `TOUCH_CONNECTION_RADIUS`), `AccessibleDialog` bietet echte Dialog-Semantik, und `WarningCenter` bündelt Planungs- und Routing-Befunde in eine gemeinsame Zählung inklusive Ursachen-Gruppierung.
- **Moderne, geordnete Werkzeug-Architektur:** Katalog (`components/registry` + `components/sidebar/catalog.ts`), Inspector (`components/Inspector.tsx`, `components/inspector/**`) und Auto-Layout/Routing sind klar nach Domänen getrennt und weitgehend frei von Berechnungslogik in der UI.

---

## 3. Befunde im Überblick (`UX-001` – `UX-016`)

| ID       | Prio   | Bereich                                            | Kurztitel                                                                                                                                      |
| -------- | ------ | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `UX-001` | **P0** | Handy / Store                                      | `handleMobileAdd` öffnet Inspector ohne Auswahl des neuen Bauteils; Schließen kehrt nicht zum Schaltplan zurück                                |
| `UX-002` | **P0** | Handy Querformat (`>= 768 px` & `<= 500 px`)       | Bruch zwischen JS-`phoneChrome` (`max-height: 500px`) und Tailwind `md:` (`min-width: 768px`)                                                  |
| `UX-003` | **P1** | A11y / Modus-Umschalter                            | WCAG 2.5.3 Label-in-Name-Verstoß („Lage“ sichtbar vs. `aria-label="Physisch"`)                                                                 |
| `UX-004` | **P1** | Bauteilkarten / Ports                              | 230-V-AC-Handles mit `id="plus"` rot und auf `top: 20%` fixiert; `WaterNode` mit DC-Variablen und ohne `<NodeSymbol>`                          |
| `UX-005` | **P1** | Touch / Node-Interaktion                           | `.node-drag-handle` (`z-index: 20`) verdeckt `InverterNode`-`ac_in`-Port (`z-index: 10`); „Verschieben aktivieren“ im Kontextmenü ohne Wirkung |
| `UX-006` | **P1** | Tablet `768–1279 px` (B23)                         | `EmptySelection` inkl. Leitungs-Legende (`RoutingLegend`) bei `768–1279 px` unerreichbar                                                       |
| `UX-007` | **P1** | Canvas-HUD (B24)                                   | `FloatingMetricsCard` / Display-Panel oben rechts überlagert rechte Verbraucher-Karten in Standardplänen                                       |
| `UX-008` | **P1** | Bauteilkarten (B28)                                | Gefüllte Status-Badges (`bg-destructive`, `bg-warn-critical`, `bg-warn-warning`) auf Karten verletzen Designkonzept                            |
| `UX-009` | **P2** | Handy-Meldungsleiste                               | `PlannerPhoneMessageBar` schließt persistente Einstiegshinweise (`entryNotice`) nicht dauerhaft                                                |
| `UX-010` | **P2** | Warnzentrale                                       | `WarningCenter` klappt automatisch zu, sobald `warnings.length === 0`, obwohl `routingFindings > 0` offen sind                                 |
| `UX-011` | **P2** | Typografie                                         | Sub-12-px-Text (`text-[10px]`, `text-[11px]`, `--de-text-11`) in UI-Details und `/design-system/`                                              |
| `UX-012` | **P2** | Token-Architektur (B25)                            | Parallele `--de-*`-Tokens/Z-Layer (`app/dark-engineering.css`) und Fallback-Literale in `app/globals.css`                                      |
| `UX-013` | **P2** | Canvas-Hinweise / Touch-Ziel                       | Dach-Hinweis-Schließen ist `h-8 w-8` (32 px); schwebende Banner konkurrieren mit Modus-Leiste/`traceLabel`                                     |
| `UX-014` | **P2** | Werkzeugseiten (`/tools/heizung/`, `/tools/dach/`) | Sticky-TOC rutscht unter `SiteHeader`; Dach-`onDrop` ignoriert Zoom/Pan; `DachPanel` überdeckt Canvas; 20-px-Resizer                           |
| `UX-015` | **P3** | Altlast / Konsistenz                               | Unbenutzte Altkomponente `DiagnosticViewer.tsx` samt Legacy-Allowlist-Eintrag                                                                  |
| `UX-016` | **P3** | Startup / Wording                                  | `uiSlice` setzt `isInspectorOpen: true`, Effekt klappt sofort zu; inkonsistente „Busbar“/„Sammelschiene“-Benennung                             |

---

## 4. Detaillierte Befunde

### `UX-001` (P0) — Handy: Hinzufügen aus dem Katalog selektiert das neue Bauteil nicht

- **Beleg:**
  - `components/PlannerInner.tsx:396-409` (`handleMobileAdd`)
  - `components/sidebar/ComponentTile.tsx:107` & `components/sidebar/drag.ts:24-34` (`addAtVisibleCenter`)
  - `components/planner/FlowCanvas.tsx:722-724`
  - `store/slices/graphSlice.ts:1381-1445` (`addNode`)
- **Mechanismus:**  
  `ComponentTile` ruft beim Antippen `addAtVisibleCenter(comp, onMobileAdd)` auf. `addAtVisibleCenter` feuert sofort `onMobileAdd?.()` (`handleMobileAdd`), das `setActiveTab(phoneChrome ? 'inspector' : 'canvas')` setzt. Der Kommentar in `PlannerInner.tsx:405-407` geht explizit davon aus: _„Der Auswahl-Effekt hat den Inspector bereits geöffnet — hier wird nur die Ebene sichtbar, in der er liegt.“_  
  Zwei Animation-Frames später erzeugt `FlowCanvas` den Knoten per `state.addNode(...)`. `addNode` hängt `newNode` jedoch lediglich an `nodes` bzw. `waterNodes` an, **ohne** `selectedNodes` (oder `newNode.selected = true`) zu aktualisieren. Dadurch zeigt der geöffnete Handy-Inspector entweder `EmptySelection` (_„Kein Element ausgewählt“_) oder das **zuvor ausgewählte alte Bauteil**. Zudem bleibt `phoneView` auf `'bauteile'` (oder der vorherigen Ansicht), sodass ein Schließen des Inspectors (`closePanels()`) nicht zum `'schaltplan'` führt.
- **Empfehlung:**  
  `addNode` (oder ein dedizierter Selektions-Pfad beim Katalog-Hinzufügen) sollte das neu angelegte `newNode` als aktuelle Auswahl setzen (`selectedNodes: [newNode]`, `selectedEdges: []`, `nodes` mit `selected: node.id === newNode.id`), und `handleMobileAdd` sollte auf `phoneChrome` `setPhoneView('schaltplan')` mitnehmen, damit beim Schließen des Detailblatts der neue Knoten auf der Zeichenfläche sichtbar ist.

---

### `UX-002` (P0) — Flaches Querformat (`>= 768 px` Breite & `<= 500 px` Höhe): Konflikt zwischen `phoneChrome` und Tailwind `md:`

- **Beleg:**
  - `components/planner/ui/breakpoints.ts:13` (`PHONE_CHROME_QUERY = '(max-width: 767px), (max-height: 500px)'`)
  - `components/PlannerInner.tsx:468-476` (`inspectorClass`), `576-583` (`planner-sidebar-slot`), `667-676` (`inspector-backdrop`)
  - `components/Sidebar.tsx:101-111` (`data-testid="sidebar-close"` mit `md:hidden`)
  - `app/globals.css:4417-4431` (`--cad-menubar-h: 0px`), `1620`/`1967`/`3129` (`--cad-toolbar-h: 44px`/`45px`/`48px`), `5258`/`5390` (`planner-phone-header`)
- **Mechanismus:**  
  In gängigen Smartphone-Querformat-Viewports wie `844×390` oder `852×393` ist die Breite `>= 768 px` (Tailwind `md:` aktiv), die Höhe jedoch `<= 500 px` (`PHONE_CHROME_QUERY` wahr → `phoneChrome = true`). Dadurch mischen sich beide Shells:
  1. `planner-sidebar-slot` (`PlannerInner.tsx:578-582`) erhält über `md:flex md:w-fit md:flex-none` die angedockte Desktop-Sidebar dauerhaft neben den Handy-Ansichten, während `sidebar-close` (`components/Sidebar.tsx:106`) wegen `md:hidden` unsichtbar bleibt.
  2. `inspector-panel` (`PlannerInner.tsx:468-476`) nutzt `md:fixed md:bottom-0 md:right-0 md:top-[calc(var(--cad-menubar-h)+var(--cad-toolbar-h))] md:z-sheet md:flex md:w-80` statt der vollflächigen Handy-Ebene (`max-md:absolute inset-0`). Weil `--cad-menubar-h` `0px` ist und `--cad-toolbar-h` (`44px`/`48px`) in `@media (max-height: 500px)` von `.planner-phone-header` (`min-height: 40px` ab `5390`) abweicht, überlappt der 320-px-Drawer bei `z-sheet` (40) sowohl unten die Fußnavigation `PlannerPhoneNav` (`z-chrome` = 20) als auch an der Oberkante den Header.
  3. `inspector-backdrop` (`PlannerInner.tsx:672`) rendert mit `md:block xl:hidden` zusätzlich ein Tablet-Backdrop in der Handy-Hülle.
- **Empfehlung:**  
  Die Layout-Klassen für Sidebar-Slot, Schließen-Knopf, Inspector-Sheet und Backdrop dürfen nicht allein über Tailwind `md:`/`xl:` gesteuert werden, sondern müssen an `phoneChrome` (oder einen CSS-Zustand `[data-phone-shell='true']` / `[data-phone-shell='false']`) gekoppelt werden — sodass bei `phoneChrome === true` unabhängig von der Breite immer dieselbe ein-Ebenen-Blattlogik gilt.

---

### `UX-003` (P1) — WCAG 2.5.3 (Label in Name): Sichtbares Kurzwort „Lage“ vs. `aria-label="Physisch"`

- **Beleg:**
  - `components/planner/ui/PlannerModeSwitch.tsx:28-38, 69-79`
  - `app/globals.css:4521-4529`
- **Mechanismus:**  
  Auf schmalen Viewports bzw. flacher Höhe blendet CSS `.planner-mode-label` (`"Planung"`, `"Physisch"`, `"Prüfung"`) aus und zeigt `.planner-mode-short` (`"Plan"`, `"Lage"`, `"Prüf"`), obwohl `.planner-mode-short` `aria-hidden="true"` trägt und der Button weiterhin `aria-label={option.label}` (`"Physisch"`) hat. Da die Zeichenkette `"Physisch"` das sichtbare Wort `"Lage"` nicht enthält, verstößt das gegen WCAG 2.5.3 (Label in Name) und erschwert Sprachsteuerung.
- **Empfehlung:**  
  Entweder das `aria-label` für `"Lage"` / `"Physisch"` an den sichtbaren Text angleichen (z. B. `aria-label="Lage — Physische Kabelführung"` bzw. ein Kurzwort aus `"Physisch"`, wie `"Phys."`, oder `aria-label` dynamisch über das aktive Kurzwort beginnen lassen).

---

### `UX-004` (P1) — 230-V-Ports nutzen `id="plus"` + rote DC-Kodierung; `WaterNode` ohne `<NodeSymbol>` mit DC-Variablen

- **Beleg:**
  - `app/globals.css:1197-1202` (`.react-flow__handle[data-handleid*='plus'] { top: 20% !important; }`)
  - `components/nodes/InverterNode.tsx:163-189` (`id="plus"`, `var(--wire-dc)`)
  - `components/nodes/Consumer230VNode.tsx:85-110` (`id="plus"`, `var(--wire-dc)`)
  - `components/nodes/ShorePowerNode.tsx:48-73` (`id="plus"`, `var(--wire-dc)`)
  - `components/nodes/WaterNode.tsx:1-96` (`var(--wire-dc)`, `var(--wire-dc-minus)`, fehlendes `<NodeSymbol>`)
- **Mechanismus:**  
  Obwohl 230-V-AC-Verbraucher, Landstrom und AC-Ausgang des Wechselrichters im Routing/Farbmodell zur AC-Domäne gehören, tragen ihre Handles `id="plus"` und zeichnen einen roten `--wire-dc`-Punkt. Zudem zwingt `.react-flow__handle[data-handleid*='plus']` in `app/globals.css:1197-1199` per `!important` jeden `plus`-Handle auf `top: 20%` — und überschreibt damit das Inline-`top: '50%'` an `InverterNode`, `Consumer230VNode` und `ShorePowerNode`.  
  `WaterNode` wiederum verwendet noch `var(--wire-dc)` / `var(--wire-dc-minus)` statt Wasser-Tokens (`--pipe-fresh` / `--pipe-gray`) und verzichtet auf `<NodeSymbol>`, wodurch Wasserkarten visuell vom übrigen Kartensystem abweichen.
- **Empfehlung:**  
  AC-Handle-Visuelle/Farben auf `--wire-ac` und `top: 50%` (ohne `plus`-DC-Positionierung zu triggern — z. B. über `data-domain` oder domänenspezifisches Styling, ohne bestehende Handle-ID-Verträge der Routing-Engine zu brechen!) umstellen; in `WaterNode` Wasser-Tokens und ein konsistentes Kopfsymbol ergänzen.

---

### `UX-005` (P1) — Touch-Drag-Handle kollidiert mit `InverterNode`-Top-Port; Kontextmenü „Verschieben aktivieren“ läuft ins Leere

- **Beleg:**
  - `app/globals.css:981-999` (`.node-drag-handle`: `top: -22px; left: 50%; width: 44px; height: 44px; z-index: 20`)
  - `components/nodes/InverterNode.tsx:83-108` (`<Handle type="target" position={Position.Top} id="ac_in" ... zIndex: 10 />`)
  - `components/planner/utils/flowInteraction.ts:87` (`requiresDragHandle: false`)
  - `components/planner/FlowCanvas.tsx:406` (`useLongPressNodeDrag(interaction.requiresDragHandle)`)
  - `components/planner/hooks/useLongPressNodeDrag.ts:33, 54` (`if (!enabled) return;`)
  - `components/planner/ui/CanvasContextMenu.tsx:165-177` (Aktion _„Verschieben aktivieren“_ dispatcht `'planner-arm-node'`)
- **Mechanismus:**  
  Auf Touch-Geräten (`pointer: coarse`) liegt der 44×44-px-`.node-drag-handle` mit `z-index: 20` zentriert an der Oberkante (`top: -22px; left: 50%`) — exakt auf dem `ac_in`-Anschluss (`Position.Top`, `zIndex: 10`) der `InverterNode`, sodass der Port kaum direkt antippbar ist.  
  Gleichzeitig ist in `flowInteraction.ts:87` `requiresDragHandle: false` gesetzt. Dadurch ruft `FlowCanvas.tsx:406` `useLongPressNodeDrag(false)` auf, was den `'planner-arm-node'`-Listener nie registriert. Der Eintrag _„Verschieben aktivieren“_ in `CanvasContextMenu.tsx:165-177` schließt somit das Menü ohne jede sichtbare Reaktion (und der Hinweistext in `useLongPressNodeDrag.ts:49` spricht zudem veraltet vom _„Griff oben links“_).
- **Empfehlung:**  
  Entweder den Touch-Drag-Griff seitlich/oben-links versetzen (kollisionsfrei zu `Position.Top`-Ports) oder wegen `requiresDragHandle: false` ganz konsolidieren, und den toten Menüpunkt _„Verschieben aktivieren“_ entweder entfernen oder sauber verdrahten.

---

### `UX-006` (P1, vgl. B23) — `768–1279 px`: `EmptySelection` samt Leitungs-Legende unerreichbar

- **Beleg:**
  - `components/PlannerInner.tsx:321-326` (`setInspectorOpen(selectionSignature !== '')`)
  - `components/PlannerInner.tsx:468-476` (`!isInspectorOpen` → `md:hidden` unter `1280 px`)
  - `components/planner/PlannerInspector.tsx:81-93` (Toggle-Knopf trägt `hidden ... xl:visible xl:inline-flex`)
  - `components/Inspector.tsx:84-149` (`RoutingLegend` in `EmptySelection`)
- **Mechanismus:**  
  Bei leerer Auswahl setzt `PlannerInner` `isInspectorOpen` auf `false`. Im Tablet-Bereich `768–1279 px` hat `<aside id="inspector-panel">` damit `md:hidden`, und der Inspector-Toggle ist erst ab `xl:` (`1280 px`) sichtbar. Ohne zuvor eine Karte oder Leitung anzuklicken lässt sich der Inspector nicht öffnen — die darin liegende `RoutingLegend` (_„Leitungs-Legende“_ / _„Rohr-Legende“_) und die Schnellstart-Hinweise (`EmptySelection`) sind auf `768–1279 px` unerreichbar (offener Folgebefund B23 aus AP-2/AP-3).
- **Empfehlung:**  
  Einen sichtbaren Einstieg (_„Legende / Eigenschaften“_) auch im Bereich `768–1279 px` anbieten (z. B. über die Werkzeugleiste oder den `DisplayOptions`-Bereich) oder `RoutingLegend` bei Bedarf direkt über das Darstellungs-Menü abrufbar machen.

---

### `UX-007` (P1, vgl. B24) — `FloatingMetricsCard` / Display-Panel oben rechts überlagert rechte Bauteilkarten

- **Beleg:**
  - `components/planner/FlowCanvas.tsx:1300-1332` (`Panel position="top-right"`, `.planner-display-options-panel` + `<FloatingMetricsCard />`)
  - `components/planner/ui/FloatingMetricsCard.tsx:25-102`
  - Historische Referenzmessung: `scripts/design-audit/ergebnis/canvas-nach-light.png` / `canvas-nach-dark.png` (`e0c2cfc`)
- **Mechanismus:**  
  Die schwebende `top-right`-Gruppe aus `CanvasDisplayOptions` und `FloatingMetricsCard` (eingeklappt kompakt, aufgeklappt `w-80`) liegt über dem oberen rechten Zeichenbereich. In Standard- und Beispielplänen sitzen dort die Verbraucher-Karten auf der rechten Seite der LR-Topologie; der automatische Fit (`fitPanelPadding` in `FlowCanvas.tsx:399` gibt oben 128 px, rechts aber nur 24 px frei) hält rechts keinen horizontalen Abstand für `w-80` frei (offener Befund B24).
- **Empfehlung:**  
  `fitPanelPadding.right` oder die Positionierung von `FloatingMetricsCard` (z. B. Andocken in Inspector/Statuszeile statt schwebend über der rechten Canvas-Spalte) so anpassen, dass rechte Verbraucherkarten nach `fitView` nicht unter dem Status-Panel landen.

---

### `UX-008` (P1, vgl. B28) — Gefüllte Status-Badges auf Bauteilkarten

- **Beleg:**
  - `components/nodes/InverterNode.tsx:76` (`bg-destructive ... text-on-signal`)
  - `components/nodes/ConduitNode.tsx:94` (`bg-warn-critical ... text-on-signal`)
  - `components/nodes/RoofSolarNode.tsx:75-77` (`bg-warn-critical` / `bg-warn-warning`)
  - `components/nodes/RoofWindowNode.tsx:69-71` (`bg-warn-critical` / `bg-warn-warning`)
- **Mechanismus:**  
  `docs/DESIGN-KONZEPT-2026-10.md` erlaubt Statusfarben auf Arbeitsflächen grundsätzlich nur als Kontur, Punkt oder Text — nicht als vollflächig gefüllte Signalflächen (Ausnahme: der eine primäre Akzentknopf „Automatisch verbinden“). Diese vier Karten malen dennoch gefüllte Fehler-/Warn-Flächen (`bg-destructive`, `bg-warn-critical`, `bg-warn-warning`) direkt auf die Karte (vgl. B28 in `AP-2`/`AP-3`).
- **Empfehlung:**  
  Status-Hinweise auf Karten auf Rahmen + linken/oberen Akzentstreifen + Signaltint (`bg-warn-critical-bg` / `text-warn-critical` bzw. Kontur + Punkt) umstellen.

---

### `UX-009` (P2) — Handy: Schließen eines persistierenden Einstiegshinweises verwirft `entryNotice` nicht dauerhaft

- **Beleg:**
  - `components/planner/ui/PlannerPhoneShell.tsx:263-275` (`PlannerPhoneMessageBar`)
  - `components/planner/PlannerDashboard.tsx:274-281`
- **Mechanismus:**  
  `PlannerDashboard` prüft in `onDismiss` auf `feedback?.persistent` und feuert `window.dispatchEvent(new CustomEvent('planner-dismiss-entry-notice'))`, damit `PlannerInner` den Store-Eintrag (`dismissEntryNotice`) löscht. `PlannerPhoneMessageBar` ruft hingegen nur `onDismiss={() => setMessage(null)}` auf. Solange `entryMessage` gesetzt ist, bleibt ein persistenter Einstiegshinweis über `resolvePlannerMessage(null, entryMessage)` in der Handy-Meldungsleiste stehen.
- **Empfehlung:**  
  In `PlannerPhoneMessageBar` dieselbe `planner-dismiss-entry-notice`-Logik ergänzen, wenn der aktive Hinweis aus `entryMessage` stammt.

---

### `UX-010` (P2) — `WarningCenter` schließt bei `warnings.length === 0` trotz offener Routing-Befunde

- **Beleg:**
  - `components/planner/ui/WarningCenter.tsx:566-567` (`totalFindings = warnings.length + routingFindings`, `hasRoutingFinding = routingFindings > 0`)
  - `components/planner/ui/WarningCenter.tsx:594-598`
- **Mechanismus:**  
  Die Auto-Schließen-Wache prüft nur `if (warnings.length === 0) setOpen(false)` statt `totalFindings === 0` (bzw. `warnings.length === 0 && !hasRoutingFinding`). Werden alle elektrischen Planungsbefunde behoben, während noch Trassen-/Routing-Regelverletzungen (`routingFindings > 0`) bestehen, schließt sich das geöffnete Prüfbericht-Popover unerwartet vor den Augen der Nutzerin/des Nutzers.
- **Empfehlung:**  
  Auf `totalFindings === 0` prüfen und `syncedWarningCount` durch `syncedTotalFindings` ersetzen.

---

### `UX-011` (P2) — Sub-12-px-Typografie entgegen `DESIGN-KONZEPT-2026-10.md`

- **Beleg:**
  - `components/planner/ui/VerificationSeal.tsx:261, 267` (`text-[10px]`)
  - `components/planner/ui/WarningCenter.tsx:836` (`text-[11px]`)
  - `app/dark-engineering.css:71, 319, 329` (`--de-text-11: 0.6875rem`)
  - `app/design-system/page.tsx` & `components/design-system/*` (`text-[11px]`, `text-[10px]`, `text-[8px]`)
  - `app/ladebooster-vergleich.css` (`0.58rem`–`0.68rem`)
  - _(Abgrenzung: `app/globals.css:2923,2932,2941` verwendet `0.5625rem`/`0.5rem` ausschließlich für das `+`/`−`/`~`-Zeichen innerhalb des 12-px-Handle-Kreises.)_
- **Mechanismus:**  
  `DESIGN-KONZEPT-2026-10.md` (Planer-Regel 2) setzt 12 px als Untergrenze für lesbaren Text. Technische Details im Prüfsiegel (`10 px`) und Gruppen-Badges in der Warnzentrale (`11 px`) unterschreiten diese Kante im Produktiv-UI.
- **Empfehlung:**  
  In Produktivkomponenten (`VerificationSeal.tsx`, `WarningCenter.tsx`) auf `text-xs` (12 px) anheben; im Vergleichs-Stylesheet und Design-System perspektivisch nachziehen.

---

### `UX-012` (P2, vgl. B25) — Parallele Token-Welt (`--de-*`) und verbliebene Fallback-Literale

- **Beleg:**
  - `app/dark-engineering.css:1-355` (`--de-*`-Farb-, Typo-, Spacing- und eigene `--de-z-*`-Skala bis `200`)
  - `app/globals.css:998` (`rgba(20, 17, 14, 0.25)`), `1012` (`#f4f5f7`)
- **Mechanismus:**  
  Neben der produktiven `--surface-*` / `--z-*`-Hierarchie (`0`–`50`) aus `app/globals.css` existiert in `app/dark-engineering.css` weiterhin ein paralleles `--de-*`-System mit eigenen Z-Index-Werten (`--de-z-tooltip: 200`), was doppelte Wahrheiten und Token-Drift begünstigt (vgl. B25).
- **Empfehlung:**  
  Die beiden Literale in `app/globals.css` auf semantische Tokens umstellen und die verbliebenen `--de-*`-Referenzen schrittweise auf die Master-Tokens von `app/globals.css` konsolidieren.

---

### `UX-013` (P2) — Dach-Hinweis-Schließknopf unter 44 px & konkurrierende Canvas-Banner

- **Beleg:**
  - `components/planner/FlowCanvas.tsx:1352-1378` (Schließknopf Zeile 1370: `h-8 w-8`, also 32×32 px ohne `min-h-11 min-w-11`)
  - `components/planner/FlowCanvas.tsx:1086-1103` (`saveFailure` `top-8`, `waterWarning` `top-24`), `1274` (`top-center` Modus-Switch), `1338-1350` (`bottom-left` `traceLabel`)
- **Mechanismus:**  
  Der Schließen-Knopf des Hinweises _„Dachplaner-Daten erkannt“_ ist 32×32 px groß und unterschreitet damit die global angestrebten 44×44 px für Touch-Ziele. Zudem überlagert bei schmalen/mittleren Fenstern das `top-8`/`top-24`-Alarmbanner (`saveFailure` / `waterWarning`) potenziell das `top-center`-Modus-Panel, und `bottom-center` liegt bei enger Breite nah an `traceLabel` (`bottom-left`).
- **Empfehlung:**  
  Schließknopf auf `h-11 w-11` (`min-h-11 min-w-11`) vergrößern und `saveFailure` / `waterWarning` als Meldung in den vorgesehenen Meldungsplatz (`PlannerMessageSlot`) bzw. mit kollisionsfreiem Versatz verschieben.

---

### `UX-014` (P2) — Werkzeugseiten (`/tools/heizung/` & `/tools/dach/`): Sticky-TOC, Drop-Koordinaten, Overlay & Resizer

- **Beleg:**
  - `app/tools/heizung/page.tsx:1049` (`sticky top-2 z-20`) vs. `components/brand/SiteHeader.tsx:49, 53` (`sticky top-0 z-chrome`, `h-12` = 48 px)
  - `app/tools/dach/page.tsx:156-160` (`onDrop` berechnet `position` aus `getBoundingClientRect()` ohne `screenToFlowPosition`)
  - `app/tools/dach/components/DachPanel.tsx:28-33` (`Panel position="top-right"` mit `w-72`)
  - `components/nodes/RoofSolarNode.tsx:33` & `components/nodes/RoofWindowNode.tsx:31` (`handleClassName="!h-5 !w-5"` = 20×20 px)
- **Mechanismus:**
  1. Im Heizungsrechner klebt die Abschnitts-Navigation bei `top-2` (8 px) und rutscht beim Scrollen unter die 48 px hohe `SiteHeader`-Leiste (`z-chrome`).
  2. Im Dachplaner rechnet `onDrop` Mauskoordinaten nur gegen das Wrapper-Rechteck um — nach Zoom oder Panning landet ein gezogenes Bauteil nicht unter dem Mauszeiger.
  3. Das `288 px` breite `DachPanel` rechts oben nimmt auf schmalen Viewports den Großteil der Zeichenfläche ein.
  4. Die `<NodeResizer>`-Griffe messen `20×20 px` statt der 44-px-Trefferfläche (bzw. ausreichend großer Touch-Fangzone).
- **Empfehlung:**  
  In `/tools/heizung/` `top-12` (oder `top-14` mit `scroll-mt-28` an Sektionen) setzen; in `/tools/dach/` `useReactFlow().screenToFlowPosition` verwenden, `DachPanel` mobil unter/ausklappbar anordnen und größere Touch-Trefferzonen für `NodeResizer` vorsehen.

---

### `UX-015` (P3) — Unbenutzte Altkomponente `DiagnosticViewer.tsx`

- **Beleg:**
  - `components/DiagnosticViewer.tsx` (Produktiv-Aufrufer: 0; nur `components/DiagnosticViewer.test.tsx`)
  - `lib/designTokens.test.ts:448` (explizite Legacy-Allowlist-Ausnahme)
- **Mechanismus:**  
  Die Komponente trägt veraltete Styling-Schulden über eine Allowlist mit, obwohl sie nirgendwo in der App eingebunden ist.
- **Empfehlung:**  
  Entweder sauber entfernen (inkl. Test- und Allowlist-Eintrag) oder gezielt auf aktuelle Tokens bereinigen, falls für spätere Diagnose-Ansichten vorgesehen.

---

### `UX-016` (P3) — Startup-Zustand `isInspectorOpen` & Denglisch „Busbar“

- **Beleg:**
  - `store/slices/uiSlice.ts:80` (`isInspectorOpen: true`) vs. `components/PlannerInner.tsx:324-326` (`setInspectorOpen(selectionSignature !== '')`)
  - `components/planner/templates.ts:169-170, 387-388` (`'Plus Busbar'` / `'Minus Busbar'`)
- **Mechanismus:**
  1. Der Store-Initialwert `isInspectorOpen: true` suggeriert beim Kaltstart einen offenen Desktop-Inspector, wird jedoch sofort nach dem ersten Effekt auf `false` gesetzt.
  2. Die Vorlagen verwenden `'Plus Busbar'` / `'Minus Busbar'`, während Katalog und Erklärtexte überwiegend deutsch von `'Sammelschiene'` sprechen.
- **Empfehlung:**  
  Startzustand und Effekt angleichen (inkl. Entscheidung zu `UX-006`) und Vorlagennamen sprachlich an `'Sammelschiene'` angleichen (Achtung: bestehende Tests/E2E-Erwartungen zu Vorlagenamen prüfen).

---

## 5. Priorisierter Umsetzungsplan

1. **Welle 1 (Blocker — P0):**
   - `UX-001`: Neuen Knoten bei `addNode`/Katalog-Hinzufügen selektieren; `handleMobileAdd` schaltet `phoneView` auf `'schaltplan'`, sodass Inspector-Schließen auf die Zeichenfläche zurückführt.
   - `UX-002`: `PlannerInner`, `Sidebar` und `inspectorClass` konsequent an `phoneChrome` / `[data-phone-shell]` koppeln statt nur an Tailwind `md:`, damit flaches Querformat (`>= 768 px` & `<= 500 px`) sauber als Handy-Shell funktioniert.
2. **Welle 2 (Kern-UX, A11y & Designkonzept — P1):**
   - `UX-003` (`PlannerModeSwitch` Label in Name), `UX-004` (230-V-AC- und Wasser-Ports), `UX-005` (Touch-Drag-Griff/Kontextmenü), `UX-006` (`768–1279 px` Legenden-Zugang), `UX-007` (`FloatingMetricsCard`-Überlappung), `UX-008` (gefüllte Node-Badges).
3. **Welle 3 (Politur, Werkzeugseiten & Token-Schulden — P2/P3):**
   - `UX-009`–`UX-016`: Persistenter Einstiegshinweis mobil, `WarningCenter` Auto-Close bei `routingFindings`, Sub-12-px-Aufräumung, `--de-*`-Konsolidierung, 44-px-Schließknopf, `/tools/heizung/` & `/tools/dach/`, `DiagnosticViewer` & Startup-Wording.

---

## 6. Prüfergebnisse auf diesem Stand

Ausgeführt am `2026-12-03` auf Commit `7c54088` (mit diesem Audit-Dokument):

| Prüfung                             | Ergebnis             | Hinweis                                                                                                                                                                                                                                                                                           |
| ----------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint`                      | bestanden (`exit 0`) | Keine ESLint-Fehler                                                                                                                                                                                                                                                                               |
| `npm run format:check`              | bestanden (`exit 0`) | Prettier-konform inkl. dieses Dokuments                                                                                                                                                                                                                                                           |
| `npm run typecheck`                 | bestanden (`exit 0`) | `tsc -p tsconfig.typecheck.json --noEmit`                                                                                                                                                                                                                                                         |
| `npm run typecheck:tests`           | bestanden (`exit 0`) | `tsc -p tsconfig.tests.json --noEmit`                                                                                                                                                                                                                                                             |
| `npm run test:coverage`             | bestanden (`exit 0`) | `338` Testdateien, `4.485` bestandene Tests (`1` übersprungen), inkl. `lib/designTokens.test.ts`, `app/`, `components/`, `scripts/ci/docsIntegrity.test.ts` & `scripts/ci/caseCollision.test.ts`; exkl. 4 langlaufende Routing-Property-/Fuzz-/Oracle-/Failure-Record-Suites gemäß `package.json` |
| `npm run e2e` (Playwright/Chromium) | **nicht ausgeführt** | `cdn.playwright.dev` in Sandbox blockiert (`ECONNRESET`), kein lokaler Browser                                                                                                                                                                                                                    |
