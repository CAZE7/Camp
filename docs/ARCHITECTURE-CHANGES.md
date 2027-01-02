# ARCHITECTURE-CHANGES (Routing V2)

## LEDGER 2027-01-02 — Spannungsfall-Single-Source-of-Truth, Schutz von Nutzer-Sicherungen in AutoWire, Vorlagen-Routing & lesbarer PNG-Export

**Anlass:** Vier Nutzer-gemeldete Fehler im Camper-Elektrikplaner (`/planer/`):

1. Widerspruch beim Spannungsfall zwischen Prüfbericht (`lib/verify/graph.ts` ignorierte geroutete Längen bei `lengthIsAssumption: true`), Kabelplan (`bom.ts`) und Schaltbild (`CableEdge.tsx`), sowie fehlende Nachdimensionierung gerouteter Planungsannahmen in AutoWire.
2. AutoWire überschrieb vom Nutzer gesetzte gültige Sicherungen, Bauformen (z. B. `100 A Class T`) und Hauptleitungsquerschnitte (`70 mm²`) beim Einfädeln über den Hauptschalter (`AUTO-MAIN-SWITCH-BYPASS`) sowie in `applyFuseSizes` auf kleinere Werte (z. B. `80 A MEGA` auf `50 mm²`).
3. Mitgelieferte Vorlagen (`kastenwagen`, `autark-24v`, `autark-48v`, `nvs-230v`, `ebl-retrofit`) meldeten Routing-Verstöße (`ROUTE-OWN-NODE` durch sich berührende `shunt-1`/`busbar-minus` sowie `I3`-Abstandsunterschreitungen nach AutoWire).
4. Im PNG-Export überlappten sich Kabelbeschriftungen (`.edge-label`), und das Wasserzeichen überdeckte Bauteile unten rechts.

**Verhalten:**

- `lib/verify/physics.ts` stellt `resolveEffectiveCableLengthM` und `calculateEdgeVoltageDrop` (70 °C, Hin- und Rückleiter `k = 2`, 3 % DC / 2 % AC) als gemeinsame Single-Source-of-Truth für `lib/verify/graph.ts`, `components/edges/utils/voltageDrop.ts`, `components/planner/utils/bom.ts` und `lib/autoWire/sizing.ts` bereit; `store/slices/graph/autoWire.ts` übergibt geroutete Längen an `performAutoWiring`.
- `lib/autoWire.ts` und `lib/autoWire/sizing.ts` übertragen Nutzer-Hauptsicherung/Querschnitt/Bauform/Polabstand beim Hauptschalter-Healing auf `battery → mainSwitch`, behalten gültige Nutzer-Sicherungen (`I_b ≤ I_n ≤ I_z`) und melden erzwungene automatische Vergrößerungen über den neuen Konflikttyp `upsized-user-edge`.
- `components/planner/templates.ts` korrigiert die Knotenabstände in `kastenwagen`, `autark-24v`, `autark-48v`, `nvs-230v` und `ebl-retrofit`, sodass alle 8 Vorlagen direkt nach dem Laden und nach AutoWire `VALID` (0 Verstöße, 0 kritische Fehler) sind.
- `components/planner/utils/exportPlanImage.ts` platziert das Wasserzeichen in einem dedizierten unteren Randstreifen unterhalb der Zeichnung (`WATERMARK_STRIP_GAP = 32`, `WATERMARK_STRIP_HEIGHT = 48`) und entzerrt überlappende `.edge-label`-Boxen deterministisch (`resolveExportLabelPositions`) für die Dauer des Exports.

**Baseline-Diff (`knownPlans/camper.json`, `knownPlans/complex.json`):** Bewusst besser, weil AutoWire nun vom Nutzer eingetragene gültige Sicherungen und Bauformen (`classT` statt Herabstufung auf `mega`, sowie benutzerdefinierte Zweigsicherungen in `complex.json` und der `70 mm²`-Hauptstrang beim Hauptschalter-Healing in `camper.json`) nicht mehr still verkleinert.

## LEDGER 2027-01-02 — Gemeinsamer Schleifenimpedanz-Solver (`shortCircuitPath.ts`) & IEC 60364-4-43 §434.5.1 Back-up-Schutz

**Anlass:** Sowohl `checkBreakingCapacity` (`lib/verify/ampacity.ts`) als auch `applyFuseTypes` (`lib/autoWire/sizing.ts`) berechneten `I_k` zuvor nur über die lokale Einzelkante (`shortCircuitAtFuseA`) ohne vorgelagerte Plus-/Minus-Schleifenimpedanz und ohne Back-up-Schutz nach IEC 60364-4-43 / DIN VDE 0100-430 Abschnitt 434.5.1. Realistische 200-Ah-LiFePO4-Verteilungen mit Class-T- oder MRBF-Hauptsicherung erzeugten dadurch falsche `CRITICAL_SAFETY`-`AMP-004`-Verstöße auf nachgelagerten MIDI- und ATO-Sicherungen, und AutoWire ließ `fuseType` auf nachgelagerten 12-V-/24-V-Zweigen ungesetzt.

**Verhalten:** Neues reines Domänenmodul `lib/electricalGraph/shortCircuitPath.ts` (gemeinsam genutzt von `lib/verify/ampacity.ts` und `lib/autoWire/sizing.ts`, ohne Importe aus `lib/verify/` oder UI-Schichten) berechnet `I_k` je Einbauort über Bank-Innenwiderstand, minimal-impedanten vorgelagerten Plus-Pfad, gepaarten Minus-Rückleiter (`resolveDcReturnPairs`, Fallback `2·R_plus`), lokalen `fuseOffset` und konservative Übergangs-/Vorsicherungs-Pauschalen (`MODEL_ASSUMPTION`: 0,5 mΩ je Übergang bzw. Vorsicherung; fehlende Kabelmaße = 0 Ω nach Regel M). `checkBreakingCapacity` prüft jede Sicherung einmalig an ihrem eigenen Einbauort und stuft nachgelagerte DC-Sicherungen mit qualifiziertem vorgelagerten Back-up-Schutz als `UNVERIFIABLE` (`info`) mit Hinweis auf den fehlenden Hersteller-`I²t`-Nachweis ein; fehlender Back-up-Schutz, Spannungs- oder Katalogüberschreitungen bleiben `CRITICAL_SAFETY`-`VIOLATION`. `applyFuseTypes` verarbeitet DC-Kanten in topologischer Reihenfolge ab der Batteriebank nach außen.

**Baseline-Diff (`knownPlans/{simple,solar,inverter,acdc}.json`, `test/invariants/verdict-snapshot.test.ts`):** Bewusst besser, weil nachgelagerte 12-V-Zweigleitungen in AutoWire nun katalogkonforme `ato`-Bauformen statt leerem `fuseType` erhalten (sowie `anl` bei gedämpftem `I_k < 6 kA` auf `inverter`/`acdc` `e-auto-8`), wodurch `AMP-004|UNVERIFIABLE` (`simple` 7→2, `solar` 7→5, `inverter` 3→2, `acdc` 4→3) und `AMP-002|UNVERIFIABLE` (`simple` 9→4, `solar` 10→8, `inverter` 9→6, `acdc` 11→6) sinken. `knownPlans/camper.json` und `knownPlans/complex.json`, alle Routing-Ergebnisse, Querschnitte und Sicherheitsverstöße bleiben unverändert.

## LEDGER 2026-12-30 — Entfernung doppelter AMP-008- bis AMP-011-Fallback-Blöcke aus `useLiveValidation.ts`

**Anlass:** `components/planner/hooks/useLiveValidation.ts` enthielt einen 459 Zeilen langen Fallback-Block für `AMP-008-transfer-switch-ampacity`, `AMP-009-ac-input-limit`, `AMP-010-busbar-ampacity` und `AMP-011-shunt-ampacity` hinter `hasRuleWarningForNode`-Guards. Da `lib/verify/ampacity.ts` alle vier Regeln bereits in `runPass3` ausführt und `useLiveValidation.ts` deren Befunde über `verificationWarnings(report)` einspeist, lief der Duplikat-Block bei bestandenen Knoten weiterhin mit und wich bei Schweregrad (`critical` statt `warning`), zweipoligen Sammelschienen (`role: 'dual'` — falsche Überlast durch Hin-/Rückleiter-Doppelzählung) sowie Shunt-Klemmenseiten ab (Verstoß gegen Regel M).

**Verhalten:** Der doppelte `AMP-008`- bis `AMP-011`-Block inklusive seiner fünf lokalen Helfer (`nodeById`, `isAcEdge`, `isInverterAcInEdge`, `hasRuleWarningForNode`, `isDcOrSolarEdge`) und vier nur dort genutzten Importe wurde aus `useLiveValidation.ts` entfernt. Analog zu `AMP-012` konsumiert `useLiveValidation.ts` alle vier Regeln nun ausschließlich über `verificationWarnings(report ?? verificationReportFor(nodes, edges))`. `useLiveValidation.safety.test.ts` prüft diese Regeln gegen echte `useVerificationReport`-Ergebnisse statt `emptyReport()` und deckt bestandene zweipolige Sammelschienen (`role: 'dual'`) per Regressionstest ab.

**Baseline-Diff:** Keine Änderungen an `lib/verify/`, `knownPlans/*`, `test/invariants/verdict-snapshot.test.ts`, AutoWire-Kanten oder Routing-Ergebnissen.

## LEDGER 2026-12-28 — Polarisierter Solar-Graph (`buildSolarGraph`) für Zweileiter-PV-Kreise

**Anlass:** `buildSolarGraph` in `lib/electricalGraph/currentFlow.ts` legte `PV+`- und `PV-`-Leitungen in eine unpolarisierte Knoten-Adjazenzliste zusammen. Sobald ein Solarmodul sowohl über `PV+` als auch über `PV-` mit einem MPPT-Regler verbunden war, wertete `allPathsUseEdge` den gegenpoligen Rückleiter als Parallelpfad und lieferte `false` für beide Adern — `buildSolarCableCurrent` fiel anschließend auf `0 A` zurück und unterdrückte damit `AMP-001-ib-in-iz` sowie den BOM-Spannungsfall.

**Verhalten:** `buildSolarGraph` modelliert Solar-Endpunkte nun polarisiert nach `(nodeId, handlePolarity)` mit gerichteten internen Serien-Übergängen (`minus → plus` im Vorwärtslauf, `plus → minus` im Rückleiterlauf). Dadurch tragen `PV+` und `PV-` in `1s1p`-, `2s1p`-, `1s2p`- und `2s2p`-Zweileiter-Arrays den exakten String- bzw. Summen-`I_mp`, während Legacy-Einzelleiter erhalten bleiben und mehrdeutige/unpolarisierte Live-Topologien nach Regel M `null` statt `0 A` liefern.

**Baseline-Diff (`knownPlans/solar.json`, `knownPlans/complex.json`):** Bewusst besser, weil die beiden Referenzpläne mit vollständiger Zweileiter-PV-Verkabelung bisher fälschlich `0 A` auf den Solarleitungen einfroren:

- `knownPlans/solar.json` (200 W / 18 V): `e-auto-8` (`PV+`) und `e-auto-9` (`PV-`) korrigiert `0 A` → `11,11 A`.
- `knownPlans/complex.json` (400 W / 31 V): `e-solar-charger` (`PV+`) und `e-auto-6` (`PV-`) korrigiert `0 A` → `12,9 A`.
- Alle nicht-solaren Kanten, AutoWire-Querschnitte, Routing-Pfade und `test/invariants/verdict-snapshot.test.ts` bleiben unverändert.

## LEDGER 2026-12-27 — Powerstation-Regel AMP-012 in Engine (`lib/verify/`) & Erweiterte Safety-Gates

**Anlass:** `AMP-012-powerstation-dc-out` lief zuvor ausschließlich im UI-Hook `components/planner/hooks/useLiveValidation.ts`, sodass die kopflose Verifikations-Engine (`verifyPlan`) überlastete Powerstation-12-V-Ausgänge nicht meldete. Zudem fehlten Referenz-, Mutations- und Invarianten-Gates für Powerstations, `lib/ladeboosterSizing.ts`, `lib/verify/autoFixPlan.ts` und `TOPO-004-ground-loop`.

**Verhalten:** `AMP-012-powerstation-dc-out` (`CRITICAL_SAFETY`, Pass 3, `CAMP_MODEL`) ist nun zentral in `lib/verify/types.ts`, `lib/verify/rules.ts` und `lib/verify/ampacity.ts` (`checkPowerstationDcOutAmpacity`) registriert und wird in `runPass3` ausgeführt. `useLiveValidation.ts` konsumiert den Befund über `verificationWarnings(report)` ohne doppelte Rechenlogik. Fehlende/nicht positive `maxDcOutAmps` oder unbekannte 12-V-Lastströme liefern regelkonform `UNVERIFIABLE` (Regel M).

**Baseline-Diff (`test/invariants/verdict-snapshot.test.ts`, `components/planner/utils/verificationWarnings.test.ts`):** Bewusste Ergänzung der 40. Regel in `RULE_MATRIX` (`rulesApplied` 39 → 40). Da keiner der sechs Golden-Master-Referenzpläne eine Powerstation enthält, steigt `notApplicable` je Plan um +1 und die `certificateHash`-Werte aktualisieren sich entsprechend; sämtliche Verdikte, `passed`-, `failed`-, `unprovable`-Zahlen, `decisionRatio` und `eventCounts` bleiben unverändert. AutoWire-Kanten und Routing-Ergebnisse sind unberührt.

## LEDGER 2026-12-27 — Sicherungs-Machbarkeit (I_b ≤ I_n ≤ I_z), Katalog-Nennstromgrenzen, PV-Kalt-Voc & symmetrische DC-Rückleiter

**Anlass:** Vier Sicherheits- und Konsistenzdefekte in `lib/cableSizing.ts`, `lib/shortCircuit.ts` und `lib/autoWire/sizing.ts`:

1. `sizeCable` prüfte `isFuseFeasible` nicht und gab in 11 Totzonen (10,5 A bis 205 A) Sicherungen `< I_b` mit `exceedsStandardRange: false` aus.
2. `sizeAcEdges` prüfte `acSizing.isFuseFeasible` nicht (z. B. 2500 W / 10,87 A auf 1,5 mm² mit 10-A-Sicherung → `AMP-001`-Verstoß) und setzte auf dem Referenzpfad kein `fuseWarning` bei unlösbarer Sicherung.
3. `FUSE_SPECS` enthielt keine realen Katalog-Nennstromgrenzen (`minCurrentA`/`maxCurrentA`); `applyFuseTypes` stempelte nicht existierende Sicherungen (5 A/10 A/15 A/25 A ANL, 5 A/15 A/25 A MRBF), bewertete Solar-Kanten mit Batterie-`Ik`/`sysVoltage` (32-V-ANL auf 90-V-PV-Strings) und fiel still auf `'classT'` zurück.
4. `sizeDcEdges` wandte das 1-%-Spannungsfallbudget sensibler Lastklassen (`sensitive`, `charging`, `safety`) nicht an und synchronisierte gepaarte Plus-/Minus-Zweigleitungen von Verbrauchern/Wechselrichtern nicht auf den größeren Querschnitt.

**Baseline-Diff (`knownPlans/*.json`, `test/invariants/verdict-snapshot.test.ts`):** Bewusst sicherer und ehrlicher:

- `knownPlans/simple.json`, `solar.json`, `inverter.json`, `acdc.json`: nicht existierende Bauform-Stempel (`5 A`/`7,5 A`/`15 A`/`25 A` ANL und `5 A`/`25 A` MRBF) entfallen (`fuseType` ehrlich ungesetzt statt erfundener Bauform; `AMP-004-breaking-capacity|UNVERIFIABLE` steigt entsprechend in `verdict-snapshot.test.ts`: `simple` 2 → 7, `solar` 1 → 6, `inverter` 1 → 3, `acdc` 1 → 4).
- `knownPlans/camper.json`, `complex.json`, `solar.json`: Minus-Rückleitungen von Verbraucherzweigen werden auf den Querschnitt der zugehörigen Plus-Zuleitung synchronisiert (niedrigerer kumulierter Spannungsfall an den Verbrauchern).

## LEDGER 2026-12-25 — Zweipolige Sammelschienen, Shunt-Nennströme (AMP-010/AMP-011) & Eigene Modelle

**Anlass:** Neue Verifikationsregeln `AMP-010-busbar-ampacity` (inkl. `role: 'dual'` und integrierter Zweigsicherungen) und `AMP-011-shunt-ampacity`. `TEMPLATE_AUTARK` (Basis für `knownPlans/complex.json`) trägt nun explizit `rating: 250` an `busbar-plus` und `busbar-minus`, damit der Standardplan keine behebbaren Datenlücken ausweist.

**Baseline-Diff (`knownPlans/complex.json`, `test/invariants/verdict-snapshot.test.ts`):** Bewusst besser, weil `busbar-plus` und `busbar-minus` im Autark-Standardplan jetzt belegte Nennströme (250 A) führen (`AMP-010-busbar-ampacity` bestanden, `complex` `decisionRatio` 23/28 → 24/28). AutoWire-Kanten, Elektrik- und Routing-Ergebnisse bleiben byte-identisch.

## LEDGER 2026-12-13 (2) — P1: ELE-012 — Sub-1,5-mm²: keine Sicherungsaussage (Safety-Review ELE-011)

**Anlass:** Fokussierte Pre-Merge-Safety-Review der ELE-011-Funktion
`fuseLimitForInstalledCrossSection` (lib/electrical.ts) mit Fokus auf
Querschnitte **unter 1,5 mm²** (kleinster Tabellenwert). Empirisch
reproduziert: (a) `fuseLimitForInstalledCrossSection(0,5|1)` →
`modelCapped {10, 10}` + Label „Max: 10 A“ — die 1,5-mm²-Zeile wurde für
einen kleineren Leiter behauptet (stiller Fallback,
`VDE_SIZES.find(size > cs)` = 1,5), während die Engine dieselbe Datenlage
UNVERIFIABLE führt („steht nicht in der Belastbarkeitstabelle“); (b)
`0|-5|NaN|±∞` lieferten Werte statt eines expliziten Fehlers (NaN →
`noModelAbove` „über 70 mm²“); (c) `assessCableSelection(I, L, 0|NaN|neg.)`
fiel still auf die Empfehlung zurück (`crossSectionIsStored: false`,
Regel M); (d) der `collectEdgeErrors`-Zweig
`maxFuse === 0 && provableMaxFuse === 0` hätte die neuen Null-Grenzen
verschlucken und dabei den lastbasierten `fuse-below-minimum` (kritisch)
sowie `fuse-missing` (kritisch, Quellschutz) unterdrückt.

**Verhalten:** Neue untere Modellgrenze `MIN_TABLED_CROSS_SECTION_MM2`
(= 1,5 mm², aus `FUSE_MAP` abgeleitet — die Tabelle und die Normreihe
starten dort). `fuseLimitForInstalledCrossSection`: expliziter `RangeError`
für nicht endliche / ≤ 0 (fail-closed, Präzedenz `calculateCableIz`) und
neuer Status `belowModel` (`maxFuse: 0`, `conservativeMaxFuse: 0`) unter
1,5 mm² — keine Sicherungsaussage, weil es dort weder Tabellenzeile noch
Klemm-Untergrenze gibt (ein kleinerer Leiter trägt weniger, nicht mehr).
`maxFuseForDisplay` liefert unter 1,5 mm² 0 (Label-Chip bleibt über
`maxFuse > 0` in CableEdge.tsx verborgen); ab 1,5 mm² byte-stabil.
`assessCableSelection` wirft für gespeicherte 0/negativ/NaN
(`undefined` bleibt „kein Wert“). `collectEdgeErrors` (CableEdge.tsx):
`fuse-missing` (kritisch) wird jetzt unbedingt zuerst geprüft,
`fuse-no-recommendation` (warning) nur ohne gesetzte Sicherung, und eine
gesetzte Sicherung (> 0; 0 = nicht gesetzt, Bug-7) bekommt immer die
lastbasierte `fuse-below-minimum`-Prüfung — auch ohne Tabellenzeile.
**Keine neue Sicherheitsregel:** das Modell behauptet nichts, was es nicht
belegen kann; ein sub-1,5-mm²-Plan kann nie COMPLIANT werden
(zwingend `cross-section-undersized` critical + Engine UNVERIFIABLE).
Kein Produktions-Aufruf trifft die neuen Würfe: das Schema
(lib/edgeSchema.ts, DOM-004) entfernt ungültige
`edge.data.crossSection`-Werte bereits.

**Bewusst NICHT Teil:** Engine AMP-001 (UNVERIFIABLE bereits korrekt),
`FUSE_MAP`, `calculateMaxFuse` (strikt: Wurf), AutoWire (persistiert nie
< 1,5), Schema, die ELE-011-Zweistufung für 1,5 < cs < 70 mm²,
Conditions-Pfad (Befund T-1), Inspektor-Eigenreferenz (EdgeInspector.tsx:131).

**Tests:** `lib/electrical.test.ts` +8 (Grenzwert 1,5 byte-identisch;
0,5/1/1,25/1,49 → `belowModel`; Regression „kein stiller Fallback“;
0/-1/-100/NaN/±∞ → `RangeError`; `maxFuseForDisplay` 0/byte-stabil;
`assessCableSelection` sub-1,5 + Wurf; fast-check-Property (500 Runs)
charakterisiert die Grenze für jeden endlichen Querschnitt > 0);
`components/edges/CableEdge.test.tsx` +6 (1+16 A keine Aussage aber
critical undersized; 1+10 A lastbasierter below-minimum; 0,5+16 A; Label
verborgen; 2+16 A ELE-011-Regression; Property sub-1,5 × 6 Sicherungen nie
sauber). Der M11-1-Pin `maxFuseForDisplay(0,5) = calculateMaxFuse(1,5)`
wurde bewusst durch den neuen Vertrag ersetzt (er pinnte das fehlerhafte
Klemmen). **Gates:** Golden Master 13/13 byte-exakt (keine Neuerfassung —
keine der Referenzpläne enthält Sub-1,5-mm²-Leitungen), Regression 68/68,
`npm run check` (lint, format, typecheck, typecheck:tests, test:coverage)
exit 0 — keine Threshold-Verletzung; die geänderte Zweig-Reihenfolge in
`collectEdgeErrors` ist durch die Bug-7-Pins (fuseSize=0) und die
ELE-012-UI-Tests abgedeckt.

## LEDGER 2026-12-13 — P1: ELE-011 — Sicherungsgrenze für Nicht-Normquerschnitte (UI↔Engine-Widerspruch)

**Anlass:** Aufgabenstellung „Sicherung zu groß, obwohl die Sicherung zur
Leitung passt“. Reproduziert: 95 mm² + 125 A (I_B ≈ 83,3 A) → UI kritisch
`fuse-too-large` (erwartet=100 = `FUSE_MAP[70]`, geklemmt von `maxFuseForDisplay`),
Engine AMP-001 auf demselben Plan: UNVERIFIABLE (lib/verify/ampacity.ts:533).
Zweiter Fall: 3 mm² + 20 A → UI kritisch (erwartet=16, geklemmt auf 2,5 mm²),
während das eigene Sizing 3 mm² auf 4 mm² aufrundet (`nextStandardCrossSection`,
lib/autoWire/primitives.ts:152; Zeile `FUSE_MAP[4]` = 20 A). Ursache: die
Kantenprüfung (collectEdgeErrors, CableEdge.tsx) verglich `fuseSize` gegen den
für ANZEIGE entworfenen Klemm-Wert `maxFuseForDisplay`
(lib/electrical.ts:205) — eine Urteilsentscheidung mit Anzeigewert.

**Verhalten:** Neue `fuseLimitForInstalledCrossSection` (lib/electrical.ts:261)
ist die EINE Urteilsentscheidung „Sicherung zu groß?“: **Normquerschnitt** →
`FUSE_MAP`-Zeile (Urteile byte-identisch wie vorher); **Nicht-Norm unter
Modellrand** (70 mm² = größter `VDE_AMPACITY`-Eintrag) → kritische Grenze =
Zeile der nächstgrößeren Normstufe (dieselbe Aufrundung wie das Sizing),
`conservativeMaxFuse` = die geklemmte Zeile; **Nicht-Norm ≥ Modellrand** →
`noModelAbove`: kein kritisches Urteil möglich, nur Lückenbefund. Der Kaller
(CableEdge.tsx:793/798) nutzt die zweistufige Grenze; die neue Regel
`fuse-undetermined` (Severity **info**, kein critical) meldet die Lücke nach
dem `ampacity-outside-model`-Muster („Datenlücke ≠ Fehler“).
`maxFuseForDisplay` bleibt der Anzeigewert (Label „Max: … A“,
CableEdge.tsx:724) — dort ist das Klemmen nach unten die ehrliche Untergrenze.

**Bewusst NICHT Teil:** Engine AMP-001 (UNVERIFIABLE bleibt — korrekt),
`FUSE_MAP`/`maxFuseForDisplay` selbst, Conditions-Pfad
(`maxFuseForConditions` ist by design FUSE_MAP-geklemmt, Befund T-1),
Inspektor-Eigenreferenz (EdgeInspector.tsx:131), WarningCenter-Headlines
(laufen auf AMP-001-Events, nicht auf `collectEdgeErrors`).

**Tests:** `lib/electrical.test.ts` (+3: Norm-Reihe {maxFuse=conservative},
3 mm² → {20, 16}, 5,5 mm² → {25, 20}, 95/240 mm² → `noModelAbove` {100});
`components/edges/CableEdge.test.tsx` (+4: 95+125 → kein critical, stattdessen
`fuse-undetermined` info (messend=125, erwartet=100); 95+100 → still;
3+20 → kein critical; 3+25 → critical erwartet=20). Der Normfall
1,5 mm² + 40 A bleibt kritisch und ist unverändert gepinnt
(AUDIT-ELE-008-Test). **Gates:** Golden Master 13/13 byte-exakt (keine
Neuerfassung), Regression 68/68, `routing:audit` I1–I7 = 0 / `determ=true`,
`npm run check` (lint, format, typecheck, typecheck:tests, test:coverage)
exit 0 — keine Threshold-Verletzung, Verdict-Snapshots (G5) aller sechs
Referenzpläne unverändert.

## LEDGER 2026-11-03 (3) — P0: Fahrzeugspezifische Kabeldimensionierung

**Anlass:** Review/ELE-001. Für ALLE Leitungen galt pauschal
`VDE_AMPACITY(B2/30 °C) × 0,7`; Einbauort, Bündelung und Leitungstyp
beeinflussten weder Querschnitt noch Sicherung noch Prüfbericht.

**Verhalten:** Neues `lib/cableConditions.ts` mit auswählbaren
Einbausituationen (Innenraum einzeln / Bündel / Hohlraum / Motorraum 60 °C /
Dach unterm Modul / eigene Werte / Herstellerangabe). **Kein neuer
Pauschalfaktor**: Die Presets setzen ausschließlich die bereits dokumentierten
f₁ (IEC 60364-5-52 Wurzelformel) und f₂ (VDE_GROUP_FACTORS, Q1/Q2) der EINEN
`calculateCableIz`. f₃ bleibt ausdrücklich 1,0, weil keine geprüfte
Verlegeart-Tabelle vorliegt. `calculateCableIz` nimmt `installationFactor`
als geprüften Parameter auf (Default 1,0). AutoWire (`sizeDcEdges`,
`applyFuseSizes`, `markInfeasibleSizing`, AC-Pfad, Selektivität) und AMP-001
lesen dieselbe Ableitung; Inspektor zeigt I_z, maximale Sicherung, Rechenweg
und Bewertungsstufe. Persistenz über fünf neue `edge.data`-Felder mit
Schema-Prüfung. Gespeicherte Pläne ohne Angabe bleiben byte-stabil — keine
Golden-Master-Neuerfassung.

**Bewusst NICHT Teil:** ISO-6722-Fahrzeug Ampazitätstabelle, echte f₃-Werte,
normative Abnahme, 230-V-Prüfung (qualifiziertes Personal). Siehe
`docs/KABEL-VERLEGEBEDINGUNGEN.md`; ELE-001 bleibt als Restbefund offen.

**Review-Korrektur 2026-11-04:** Beim Selbst-Audit fiel auf, dass eigene Werte
OHNE gewähltes Preset (`ambientC`, `bundledCircuits`, `manufacturerIzA`) still als
Referenz galten, dass „Datenblatt" ohne I_z eine 30-°C-Annahme erzeugte, dass
ungültige Plandaten den AutoWire-Lauf mit `RangeError` abbrechen konnten und dass
der AC->70-mm²-Zweig weiter mit der Referenz-Sicherung rechnete. Alle vier
Punkte sind behoben: solche Felder erzwingen `custom`, „Datenblatt" verlangt
einen Wert, `cableSizingFor` meldet `valid: false` statt zu werfen (Aufrufer
markieren „nicht ausführbar"; Prüfbericht UNVERIFIABLE), und der AC-Pfad nutzt
dieselbe Ableitung. Außerdem werden Herstellerwerte im Bericht nicht mehr als
`plan-model-und-physik` geführt und AMP-002 nennt den richtigen UNVERIFIABLE-Grund.
Der AutoWire-Review nennt eigene Verlegebedingungen jetzt vor der Übernahme.

**Tests:** `cableConditions.test.ts` (20), `cableConditionsIntegration.test.ts`
(8), `lib/verify/cableConditions.test.ts` (7), `edgeSchema.test.ts` (9),
`store/cableConditions.store.test.ts` (5), `EdgeInspector.test.tsx` (2 neue),
`AutoWireReviewModal.test.tsx` (2 neue). Referenzpfad-Tests belegen
byte-stabile Querschnitte/Sicherungen. **Finale Gates nach der Review-Korrektur
(2026-11-04):** `npm run check` 301 Dateien / 3935 Tests / 1 skipped / 431,86 s,
`npx vitest run lib/` 104 / 1707, Golden Master 13 ohne Neuerfassung,
Regression 68, `routing:audit` I1–I7 = 0 / `determ=true`, `perf:edge-routing`
allein 1,74 ms (p90 1,98 ms) bzw. 189,27 ms (p90 221,16 ms) ⇒ OK. E2E,
Pixel-Baselines, `npm run build` und PR waren nicht ausgeführt.

## LEDGER 2026-11-03 (2) — P0: BMS als echte Design-Constraint

**Anlass:** Review-Beispiel 12,8 V · 50-A-BMS · 1500-W-Wechselrichter.
`sizeDcEdges`/`applyFuseSizes` dimensionierten gegen den Laststrom
(≈147 A im Strommodell), die BMS-Grenze war nur eine nachgelagerte
Live-Warnung. Der Review-Dialog zeigte trotzdem einen „passenden" Vorschlag.

**Verhalten:** Neues `lib/autoWire/designBudget.ts`. Nach der Sizing-Pipeline
bewertet `addDesignBudgetConflicts()` den Entladestrom der Aufbaubank aus
`getCableCurrents` gegen `computeCurrentBudget` (BMS · Bauteil · Sicherung ·
Kabel · 70-mm²-Modellgrenze). `performAutoWiring` schreibt
`AUTO-BMS-001` **kritisch** in den Report, mit getrennten Aussagen zu Kabel,
Sicherung, Batterie und Gesamtsystem samt Lösungswegen (andere Batteriebank /
kleinerer Wechselrichter / Last reduzieren / Datenblatt prüfen). Fehlende
BMS-Angabe ⇒ `AUTO-BMS-000` plus offene Frage statt eines Ersatzwerts.
Der Review-Dialog zeigt ein rotes „fachlich nicht geeignet"-Banner; die
Live-Warnung trägt einen BMS-spezifischen Titel und bleibt freigabesperrend.

**Bewusst NICHT geändert:** Kein Kappen des Laststroms auf das BMS-Budget.
Kabel und Sicherung bleiben physikalisch für die tatsächliche Last
dimensioniert — ein 50-A-Kabel bei 147 A wäre gefährlicher als die Warnung.
Keine Golden-Master-Neuerfassung, keine Änderung an `sizing.ts`.

**Tests:** `designBudget.test.ts` (11 Fälle inkl. Vier-Aussagen-Trennung,
parallele Bank, fehlende Angabe, Reserve, Review-Beispiel, Determinismus),
`useLiveValidation.test.ts` (kritische Warnung nach dem Anwenden),
`AutoWireReviewModal.test.tsx` (Banner). `npm test` für die betroffenen
Suiten, `npx vitest run lib/`, Golden/Regression unauffällig.

## LEDGER 2026-11-03 (1) — P0: Ein strenger Routing-Validator im Produktivpfad

**Anlass:** Review/Audit 2026-10-24 (B-01/B-02/B-03). `routeAllCables` routete
Leitungen mit NUR EINEM fehlenden Endpunkt über `resolveHandlePoint → (0,0)`
zum Plan-Ursprung; ein unbekannter benannter Anschluss fiel still auf den ersten
gemessenen Handle zurück. Der normale Live-Lauf veröffentlichte zusätzlich eine
schwächere Zweitimplementierung der Final-Validierung ohne Route-Vertrag.

**Verhalten:** Neues Eingangstor `components/edges/utils/routeInput.ts`
(`checkRoutingInputs`) für Router, Endpunkt-Auflösung, Renderer-Fallback und
Report. Nicht routbare Kanten werden vor Port-Fan-Out und A* entfernt und
erscheinen je als strukturierter, zuordenbarer kritischer Befund mit Remedy.
`resolveHandlePoint` liefert `undefined` statt `(0,0)`; ein benannter,
ungemessener Handle liefert ebenfalls `undefined` (kein `?? group?.[0]`).
`cableRouteStore.ts` re-exportiert `routeValidation.ts`: EIN Validator für
Live, Optimierung und CI. `ROUTE-OWN-NODE` erkennt den Wiedereintritt, erlaubt
aber mehrsegmentige Port-Stubs bei gemessener Geometrie.

**Bekannter Restbefund (P1):** Mit gemessener React-Flow-Geometrie fährt
`e-batt-minus` im `complex`-Plan durch die Karte ihres eigenen Ziel-Bauteils,
bevor sie in den Port einbiegt (`ROUTE-OWN-NODE`). Der Befund war vorher
unsichtbar und ist jetzt im Test festgeschrieben; die Trassenführung selbst
wurde in diesem Schnitt NICHT geändert.

**Tests:** `routeInput.test.ts` (15 Fälle: Hängekante, positionsloser Knoten,
unbekannter Handle, fehlende Route, Diagonalroute, Wiedereintritt, Port-Stub,
Determinismus, Live-Report). `npm test` (Routing-Suite 1155 Tests),
`npm run routing:audit` (I1–I7 = 0), `npm run test:regression` (68),
`npm run test:goldenmaster` (13) grün; Golden-Fixtures unverändert.

## LEDGER 2026-11-03 — Impressum mit Betreiberangaben

**Anlass:** § 5 DDG. Die Seite zeigte Aufforderungstexte statt der Anschrift.

**Verhalten:** `SITE_LEGAL` nennt Jonas Rieckhoff, Franzosenkoppel 46, 22547
Hamburg und kontakt@12v-planer.de. Dieselbe Person ist inhaltlich verantwortlich.
Keine Telefonnummer, keine USt-Id. Markenname auf der Seite bleibt 12V-Planer.
Impressum bleibt indexiert und im Footer verlinkt.

Keine Änderung an Querschnitt, Sicherung, Strom oder Normgrenzen.

## LEDGER 2026-11-02 (8) — Miniaturübersicht: Rahmen als Leselinie

**Anlass:** Nutzeraudit. Die Übersicht unten links zeigte den
Hauptstromkreis-Rahmen als schwarzen Block — `nodeMinimapColorFrom` fällt auf
`palette.ink` zurück, wenn ein Knoten keine Domäne hat, und ein
Darstellungs-Knoten hat keine. Der Block legte die halbe Miniatur zu und die
Bauteile darin waren nicht zu erkennen.

**Verhalten:** Der Rahmen bekommt Panel-Füllung und 1 px Umriss
(`nodeColor` / `nodeStrokeColor` / `nodeStrokeWidth`), Bauteilblöcke
`nodeBorderRadius={2}`, das Feld 6 px Innenabstand und eine Kante in
`--rule-strong`. Nicht aus der Miniatur entfernt: die Grenzen rechnet React
Flow aus allen Knoten, ein Ausblenden hätte ein leeres graues Band hinterlassen.
Die Farbe muss über die Props kommen — React Flow schreibt `fill` als
Inline-Style, eine CSS-Klasse verliert dagegen.

**Tests:** `components/planner/` 511 Tests grün; Screenshots hell und dunkel
(`prefers-color-scheme: dark`), weil beide Werte Tokens sind.

## LEDGER 2026-11-02 (7) — Nachlese des mobilen Audits

Vier Befunde aus demselben Audit, jeder an der betroffenen Stelle behoben.
Alle Größen sind bei 375 × 667 px im Browser gemessen, nicht aus Klassen abgeleitet.

- **Vorlagen-Links unter 44 px** (`components/planner/PlanerSeoContent.tsx`):
  „Wochenend-Camper im Planer öffnen" und die beiden anderen waren
  `inline-block`-Text und 235, 247 und 237 px breit bei **20 px** hoch. Jetzt
  `inline-flex min-h-11` — gemessen 44 px.
- **Assistent verdeckt die Navigation** (`app/globals.css`, `.chat-window`):
  Das Fenster begann bei `top: 16 px`, die sticky Kopfzeile misst 49 px
  (48 px + 1 px Rand). Logo und „Menü öffnen" lagen unter dem Panel und waren
  nicht antippbar. Das Fenster startet jetzt unter der Kopfzeile.
- **Überlauf im Design-System** (`components/design-system/EdgeBlueprint.tsx`):
  `grid-cols-2` mit zwei 200 px breiten Trassen-Beispielen braucht mehr als die
  327 px Content-Breite; gemessen `scrollWidth` 400 gegen `clientWidth` 375,
  also 25 px Überlauf. Unter 640 px einkolonnig, gemessen wieder 375 = 375.
- **Vorlagen-Knöpfe ohne kurzen Namen**
  (`components/planner/OnboardingWizard.tsx`): Der Name der Schaltfläche war
  Label, Abzeichen und Ganztext in einem Ansage-Satz. Jetzt `aria-label` mit
  dem Vorlagennamen, die Beschreibung separat über `aria-describedby`.
  Regressionstest schlägt ohne die Änderung fehl.

## LEDGER 2026-11-02 (6) — Externe Belege im neuen Tab

**Anlass:** Die Belegliste im Ladebooster-Vergleich verlinkt auf Hersteller- und
Normseiten. Jeder Link öffnete im selben Tab — wer nach einem Beleg
zurückkehren wollte, stand vor einer anderen Seite.

**Verhalten:** Alle 54 externen Anker von
`components/seo/LadeboosterVergleich.tsx` tragen `target="_blank"` und
`rel="noopener noreferrer"`. Interne Links bleiben unverändert.

**Tests:** `LadeboosterVergleich.test.tsx` zählt die gerenderten externen Anker
und prüft Ziel und `rel` an jedem einzelnen.

## LEDGER 2026-11-02 (5) — Rückfrage vor dem Ersetzen in der App

**Anlass:** „Vorlage laden" und der geteilte Plan fragten mit
`window.confirm` — Systemdialog, ohne Titel, ohne Bezug zum Plan, auf dem
Handy nicht bedienbar und im Browser-Verlauf nicht als Aktion der Seite sichtbar.

**Verhalten:** Beide Pfade rufen `requestConfirm` aus
`components/ui/ConfirmDialog` auf. `loadTemplate` ist deshalb jetzt
asynchron: nach der Antwort wird der Store **neu gelesen**, denn während die
Rückfrage offen ist, kann der Plan weiterbearbeitet worden sein. Der
`=> void`-Wrapper hält die Aufrufstellen unverändert.

**Tests:** `usePlannerActions.test.ts` und `usePlannerEntryPlan.test.tsx` —
bei Absage bleibt der Plan erhalten, bei Zusage lädt die Vorlage, und der
Bearbeitungsstand nach der Rückfrage entscheidet.

## LEDGER 2026-11-02 (4) — Rechner: Grenzen durchsetzen und deutsch formatieren

**Anlass:** Nutzeraudit. Die Rechner nahmen 840 Autarkietage und 30 000 Wp an:
`DecimalInput` erzwingt `type="text"` (Komma-Eingabe), damit läuft das
HTML-`max` ins Leere, und die alten Wächter prüften nur „größer null". Das
Ergebnis war eine Zahl ohne Hinweis, dass die Eingabe Unsinn ist.

**Verhalten:** `components/rechner/inputBounds.ts` ist die einzige Quelle für
Unter- und Obergrenze beider Rechner; jedes Feld prüft dagegen und nennt die
Spannweite im Text. Ausgabe und Eingabe nutzen dieselbe Zahl.
Zahlenformatierung über `toLocaleString('de-DE')` statt `toFixed` mit
Handanstrich — Tausendertrenner inklusive. „1 Panel à 100 Wp" statt
„1 Panels à 100 Wp".

**Tests:** `components/rechner/rechnerAudit.test.tsx` (12 Fälle: Ausreißer je
Feld, gültiger Fall rechnet weiter, `min`/`max` an der Eingabe spiegeln die
Tabelle, Gruppenpunkt, Einzahl).

## LEDGER 2026-11-02 (3) — Eigene Größe für den noch nicht gemessenen Einfüge-Kandidaten

**Anlass:** Nutzeraudit auf 12v-planer.de (02.11.2026). Batterie einfügen, dann
Wechselrichter einfügen: die beiden Karten überlappen sich um 74 Plan-Pixel
(nachgemessen: 148 Bildschirm-Pixel bei Zoom 2). Die Platzierungssuche bekam den
Kandidaten als `{ id: 'new-component', type, data: {}, position }` — ohne Messung,
ohne gesetzte Größe. `getNodeLayoutSize` fiel deshalb auf 120 px zurück, während
die Wechselrichterkarte 202 px misst, und erklärte eine Fläche frei, die die
146 px hohe Batterie längst belegt.

**Verhalten:** `NODE_SIZE_BY_TYPE` ist die einzige Quelle für die Größe
noch nicht gemessener Knoten und deckt jetzt jedes einfügbare Bauteil der Sidebar
ab — Elektrik und Wasser, an den gerenderten Karten gemessen. Der Zusatzpfad in
`FlowCanvas.placeAtCanvasCenter` zentriert und prüft die Sichtbarkeit mit
derselben Box; das pauschale `NODE_FOOTPRINT` (192 × 120) ist weg. Alttypen ohne
Kachel (`charger`) und Dach-Elemente bleiben beim Pauschalwert.

**Tests:** `collision.test.ts` reproduziert den Überlappungsfall (schlägt ohne
Tabelleneintrag fehl), `layout.test.ts` pinnt die gemessenen Werte und verlangt
einen Eintrag für jedes einfügbare Bauteil. Kein Eingriff in Messwerte als
Planinhalt (Rule R), keine Änderung an elektrischer Semantik (Rule C/D).

## LEDGER 2026-11-02 (2) — Markenwechsel auf 12V-Planer

**Anlass:** Aufbauend auf dem Domainumzug (#592) wird die sichtbare Marke von
„Elektroplaner“ auf „12V-Planer“ umgestellt. Die Domain bleibt 12v-planer.de.

**Verhalten:** `SITE_NAME` ist „12V-Planer“; Titel, Wortmarke, Footer,
Impressum, Datenschutz, SEO-Inhalte, Wasserzeichen und Download-Dateiname
folgen. Die Vertrauensseite liegt unter `/ueber-12v-planer/`; die früheren
Pfade `/ueber-elektroplaner/` und `/ueber-werft/` bleiben als noindex-
Weiterleitungen. OG-Karten, Logo, Favicon und Apple-Icon sind neu. Technische
IDs (localStorage, Projektformat) bleiben kompatibel.

Keine Änderung an Querschnitt, Sicherung, Strom oder Normgrenzen.

## LEDGER 2026-11-02 — Auslieferung unter 12v-planer.de

**Anlass:** Domainumzug. GitHub Pages trägt nur eine Custom Domain; die
Auslieferung wechselt von elektroplaner-camper.de auf 12v-planer.de.

**Verhalten:** `SITE_ORIGIN` in `lib/site.ts` ist `https://12v-planer.de`.
Darüber hängen Canonical, Open Graph, strukturierte Daten, Sitemap und die
Sitemap-Zeile in `robots.txt`. `public/CNAME` und der Deploy-Kommentar nennen
dieselbe Domain. Das Plan-Wasserzeichen lautet „Erstellt mit 12v-planer.de“.
Datenschutz und Über-Seite nennen den Betreiber von 12v-planer.de. Der
sichtbare Markenname „Elektroplaner“ bleibt.

Keine Änderung an Querschnitt, Sicherung, Strom oder Normgrenzen.

## LEDGER 2026-10-26 (2) — Ein Prüf-Einstieg statt zweier Zahl-Plaketten

**Anlass:** Fortsetzung der Nutzer-Rückmeldung zur Werkzeugleiste. Nach dem
Entflechten der Automatikknöpfe blieben rechts zwei Plaketten mit Warndreieck
und je einer Zahl: „2 Regelverl.“ (Final-Validation des Kabelroutings) und „20“
(Planungsprüfung). Beides sind Prüfbefunde, beide sahen gleich aus, keine sagte,
was sie zählt.

**Verhalten:** Die Werkzeugleiste hat jetzt EINEN Prüf-Einstieg. Der Chip zählt
Planungsbefunde und Kabeltrassen-Regelverletzungen in einer Zahl; das Abzeichen
nennt weiter die kritische Zahl zuerst („1 von 3 kritisch“) und bei reinen
Trassenbefunden „{n} Befunde“. Der Bericht („Planungsprüfung“) zeigt oben den
Abschnitt **Kabeltrassen** mit Zustand, Ursachen und nächstem Schritt, darunter
unverändert die Planungsbefunde. Die Kennungen `routing-status-*` bleiben
erhalten, hängen aber am Berichtsteil statt am Chip. Die Routing-Logik lebt als
Ansichtsmodell in
`components/planner/ui/routingStatusView.ts` (vorher `RoutingStatusBadge.tsx`),
gerendert von `RoutingStatusSummary.tsx` **innerhalb** von `WarningCenter`.

Damit einhergehend:

- „Keine Hinweise“ erscheint nur noch, wenn WIRKLICH nichts offen ist — vorher
  hätte ein Plan mit 0 Warnungen und 2 Trassenverletzungen „Keine Hinweise“
  gemeldet.
- Im Wasserplan bleibt die elektrische Trassenprüfung außen vor
  (`includeRouting={false}`), wie vorher die elektrik-only Plakette.
- Zwei Toolbar-Regeln (`globals.css` §7a) entfallen, weil die Kennungen dort
  nicht mehr vorkommen.

Keine Änderung an Querschnitt, Sicherung, Strom, Routing oder Normgrenzen;
Gerätepositionen und Kabelgeometrie bleiben unberührt.

**Validierung:** `tsc` (App + Tests) fehlerfrei, ESLint/Prettier grün, Vitest
vollständig grün; Warnzentrale und Ansichtsmodell haben neue Regressionen
(gemeinsamer Zähler, Trassen-Abschnitt, „Keine Hinweise“ erst bei wirklich
null Befunden, Wasserplan ohne Trassen). Playwright wurde in dieser Umgebung nicht ausgeführt
(kein Browser) — die Specs `routing-optimization` und `routing-stability` öffnen
den Prüf-Einstieg jetzt über den neuen Helper `openCheckEntry`, bevor sie
`routing-status-*` prüfen.

## LEDGER 2026-10-26 — Ein Automatik-Einstieg statt drei

**Anlass:** Nutzer-Rückmeldung zum Planer: „Die obere Leiste ist immer noch
unübersichtlich. Da gibt es Knöpfe, die doppelt sind, wie Optimieren und dieser
andere Automatik-Knopf.“ In der Werkzeugleiste standen gleichzeitig drei
Aktionen, die den Plan von selbst verändern: „Vorschlag prüfen“ (Auto-Wire),
„Plan automatisch ordnen“ (ab 1024 px, unter 1280 px nur als Raster-Symbol ohne
Text) und der Chip „Kabel optimieren“ im Statusfeld. Rechts standen zusätzlich
fünf Statusflächen nebeneinander.

**Verhalten:** Sichtbar bleibt genau EINE Automatikaktion: „Vorschlag prüfen“.
„Plan automatisch ordnen“ und „Kabel optimieren“ liegen gemeinsam in der neuen
Menügruppe „Automatik“ — erreichbar über Menüleiste → Werkzeuge und über `⋯`,
auf jeder Breite über denselben Datensatz (`usePlannerActions.menus.werkzeuge`).
Der Leistenknopf `action-tidy` und der Chip `cad-status-optimize` entfallen
samt ihrer Sonderregeln (`globals.css` §7a); die Sperrbedingung für „Kabel
optimieren“ liegt weiter in genau einem Modul
(`components/planner/ui/optimizeRoutingCommand.ts`). Das Statusfeld zeigt
dadurch nur noch Speicherzustand, Routing-Status, Prüfsiegel und
Warnzentrale. Keine Änderung an Querschnitt, Sicherung, Strom, Routing oder
Normgrenzen — Gerätepositionen und Kabelgeometrie bleiben unberührt.

**Validierung:** `tsc -p tsconfig.typecheck.json` und
`tsc -p tsconfig.tests.json` fehlerfrei; Vitest vollständig grün (3761 Tests,
1 übersprungen); ESLint und Prettier über die geänderten Dateien grün. Neue
Regressionen: `PlannerToolbar.test.tsx` („genau eine Automatikaktion“),
`PlannerDashboard.test.tsx` (Ordnen über die Menügruppe),
`optimizeRoutingCommand.test.tsx` (Sperrbedingung),
`RoutingStatusBadge.test.tsx` (Lebenszyklus-Zustände, verschoben aus der
gelöschten `OptimizeRoutingButton.test.tsx`). Die Playwright-Suite wurde in
dieser Umgebung nicht ausgeführt (kein Browser installiert); die betroffenen
Specs (`routing-optimization`, `mobile-geometry`) erreichen die Aktion
unverändert über `action-optimize-routing`.

## LEDGER 2026-10-22 — Trefferziele im Planer und redaktionelle Startseite

**Umfang:** Visuelle/UI-Anpassung; keine Änderungen an Routing, API-Aufrufen,
State-Management oder Backend.

**Verhalten:** Die Anschluss-Trefferschicht bleibt bei 44 Bildschirm-px und
wird über den aktuellen React-Flow-Zoom kompensiert. Nahe Anschlüsse derselben
Kartenkante werden in der Trefferlage getrennt; Port-/Ankerpositionen und
Kabel-/Rohrpfade bleiben unverändert. Transparente SVG-Kantenziele erhalten
ebenfalls einen zoomkompensierten Trefferstrich. Die Startseite ist bildfrei;
Typografie, nummerierte Inhaltsnavigation, ein klarer Werkzeugraster und
redaktionelle Leitfadenliste tragen den Aufbau. Warmes Papier, Serifenschlagzeilen,
Signalakzente und die mobile Schnellnavigation bleiben erhalten. Rechnerwerte
sind als Vorbereitung eingeordnet und ersetzen keine fachliche Prüfung.

**Validierung:** `npm run check` (Lint, Format, TypeScript, Tests mit Coverage)
und `npm run build` einschließlich Export-Audit (40 Seiten) erfolgreich.
Manuelle Prüfung auf realen Geräten wurde nicht durchgeführt.

## LEDGER 2026-10-20 (7) — Einstiegsmeldung unter dem Modus

**Anlass:** Die Aufklappzeile von „Beispiel geladen“ lag auf 1440 px über
Planung, Physisch, Prüfung und Ansicht und nahm die Klicks an. Im Hochformat
schnitt sie den Modushinweis.

**Verhalten:** Ab 768 px Breite und 501 px Höhe beginnt die Meldung unter der
Moduszeile. Im Hochformat ebenfalls, der Strompfad folgt darunter. Im kurzen
Querformat bleibt sie eine Zeile in der Lücke zwischen Modus und Ansicht und
klappt dort auf.

Keine Änderung an Querschnitt, Sicherung, Strom oder Normgrenzen.

## LEDGER 2026-10-20 (6) — Menüblatt, Querformat, Hilfe unter der Leiste

**Anlass:** Nach #550 lag ein geöffneter Menüabschnitt durchscheinend über den
anderen Zeilen. Im Querformat 852×393 blieb die Desktop-Titelleiste. Bei
1440 px begann „Hilfe“ hinter der Werkzeugleiste.

**Verhalten:** Abschnitte bleiben im Menüblatt, deckend und scrollbar, mit
Schließen und Klick daneben. Unter 768 px oder 500 px Höhe gibt es eine
Kopfzeile mit „Menü“. Desktop-Menüs starten unter der Werkzeugleiste. Der
einzige Akzent der kompakten Leiste ist die nächste Aktion, gefüllt; die
übrigen Knöpfe sind neutral. Im kurzen Querformat liegt „Beispiel geladen“
in einer Zeile unter Modus und Ansicht und klappt auf. Abschnittsnamen im
Menüblatt nutzen die UI-Schrift. Statuszeile und Prüfbericht ebenfalls.
„Übersicht“ schaltet die Miniaturkarte.

Keine Änderung an Querschnitt, Sicherung, Strom oder Normgrenzen.

## LEDGER 2026-10-20 (5) — eine Kopfzeile auf dem Telefon

**Anlass:** Auf dem iPhone SE lagen Menüleiste (zwei Zeilen) und Werkzeugleiste
übereinander, mit unterschiedlichen Knopfstilen. „Prüfung“ war abgeschnitten.

**Verhalten:** Unter 768 px wird die Menüleiste zum Knopf „Menü“ in der
Werkzeugzeile. Das Blatt dahinter enthält Datei bis Hilfe. Knöpfe, Modus,
Schrittleiste und Hinweiszahl teilen Höhe, Radius und Kontur. Der Akzent
bleibt der nächsten Aktion. Die Modusleiste zeigt Symbol plus Kurzwort.
Ab 768 px bleibt die Menüleiste.

Keine Änderung an Querschnitt, Sicherung, Strom oder Normgrenzen.

## LEDGER 2026-10-20 (4) — Übersicht, Moduswörter, Bauteilnamen

**Anlass:** Live-Nachtest nach #549. Im Querformat 852×393 lag „Übersicht“
hinter der Fußleiste. Auf 375 und 393 px liefen „Physisch“ und „Prüfung“
ineinander. Der Auto-verbinden-Hinweis nannte `battery-1`. Unter 480 px
fehlte das Auto-verbinden-Symbol in der Leiste. Der Stücklisten-Untertitel
endete mit Auslassung.

**Verhalten:** Übersicht sitzt über Fußleiste und Statuszeile. Die drei
Moduswörter stehen auf schmalen Hochformaten ohne Symbole nebeneinander.
`toPlainGerman` ersetzt Bauteil-Ids (`battery-1`) durch den Registry-Namen.
Unter 480 px zeigt die Leiste das Auto-verbinden-Symbol; Teilen liegt im
⋯-Menü. Dialog-Untertitel umbrechen.

Keine Änderung an Querschnitt, Sicherung, Strom oder Normgrenzen.

## LEDGER 2026-10-20 (3) — Einstiegsmeldung unter der Ansicht-Zeile

**Anlass:** Auf dem Telefon lag „Meldung schließen“ der Einstiegsmeldung auf
dem Ansicht-Knopf. Der Klick im Nachtest lief deshalb in die Zeitgrenze.

**Verhalten:** Die Meldung beginnt unter Modus und Ansicht. Im Hochformat
rückt der Strompfad darunter, solange sie offen ist. Im kurzen Querformat
bleibt der Strompfad in seiner Zeile, die Meldung folgt darunter.

Keine Änderung an Querschnitt, Sicherung, Strom oder Normgrenzen.

## LEDGER 2026-10-20 (2) — Handy-Blätter und Klartext nach dem Live-Nachtest

**Anlass:** Nach dem Deploy von #548 blieben auf 375×667, 393×852 und 852×393
Prüfbericht, Hilfe und Stückliste zu flach und lagen unter Ansicht, Undo und
Übersicht. Die Werkzeugleiste schnitt „Vorlage laden“ ab und legte
Auto-verbinden über `⋯`. Hinweise zeigten Regel-Ids und URL-kodierte
Knoten-Ids. Abbrechen im Auto-verbinden-Dialog schrieb den Bericht schon in
die Prüfliste.

**Verhalten:** Die drei Blätter füllen auf dem Telefon den Streifen zwischen
den Leisten; die schwebenden Griffe weichen, solange ein Blatt offen ist.
„Vorlage“ und das Auto-verbinden-Symbol bleiben in der schmalen Leiste ganz,
das `⋯`-Menü liegt darüber. Primärtexte laufen durch `toPlainGerman`
(Class T, Prüfstrom, Bauteilnamen, ohne `AUTO-…`). Der Auto-Wire-Bericht
landet erst beim Anwenden im Warn-Center.

Keine Änderung an Querschnitt, Sicherung, Strom oder Normgrenzen.

## LEDGER 2026-10-20 — CI-Nachzug zum Handy-Nachtest

**Anlass:** Das Pflicht-Gate auf `0cc6fa3` brach an drei Stellen: ein
`setTimeout` in `usePlannerEntryPlan` feuerte nach dem Test-Abbau (`window`
weg), „Kabel optimieren“ gab bei Ablehnung die Sperre für den zweiten Lauf
nicht mehr aus, und die Handy-CSS schob Statuszeile, Zoom und Fachwissen in
die bestehenden Geometrie-Budgets (Zeichenfläche unter 150 px bei 640×320,
Zoom über dem Anzeige-Chip, Fachwissen über der Statuszeile).

**Verhalten:** Der Timer wird beim Aushängen gelöscht. Eine abgelehnte
Optimierung lässt die veröffentlichten Wege stehen, setzt den Routing-Status
auf „retained“ und behält die Lauf-Sperre. Die Statuszeile im Querformat
erscheint erst ab 360 px Höhe. Der Zoom bleibt links, das Fachwissen endet
über der Statuszeile, die Einstiegsmeldung liegt in derselben Stapelebene
wie die Zeichenfläche.

Keine Änderung an Querschnitt, Sicherung, Strom oder Normgrenzen.

## LEDGER 2026-10-19 (2) — Handy-Nachtest: Frischstart, Optimieren, Geometrie

**Anlass:** Zweiter Live-Nachtest nach dem Deploy von #547. Speicher leeren stellte
den Plan wieder her; „Kabel optimieren“ erhöhte kritische Befunde ohne Meldung;
Menü, Stückliste, Assistent und Strompfad lagen auf 375×667, 393×852 und 852×393
übereinander oder außerhalb des Fensters.

**Verhalten:** Ein von außen gelöschter `localStorage`-Schlüssel wird nicht aus dem
Debounce zurückgeschrieben (`store/storage.ts`). Danach lädt der erste Besuch das
Beispiel und den Assistenten (`store/freshVisit.ts`). „Kabel optimieren“ übernimmt
eine Führung nur, wenn sie die veröffentlichte Qualität verbessert und keine
ungespeicherte Strecke länger wird; sonst bleibt der veröffentlichte Stand stehen
und eine Meldung sagt das. Auf dem Handy ist die Karte am Körper ziehbar. Die
Geometrie prüft `tests/e2e/mobile-geometry.spec.ts`.

Keine Änderung an Querschnitt, Sicherung, Strom oder Normgrenzen.

## LEDGER 2026-10-19 — Anlagenkennungen auf Vorlagen (Anzeige, keine Elektrik)

**Anlass:** Nachtest am ausgelieferten Beispielplan. Doppelte Kürzel (G1, G2, W1, E1)
kamen daher, dass Vorlagen und gespeicherte Pläne nur das statische Art-Kürzel
der Karte zeigten. `nodesWithUniqueDesignators` schreibt die laufende Bezeichnung
nach `node.data.designator`. Die Golden-Pläne `camper` und `complex` binden
`TEMPLATE_MINIMALIST` bzw. `TEMPLATE_AUTARK` direkt; ihre Fixtures tragen deshalb
dieselbe Anzeigekennung.

**Abweichung der Fixtures:** nur das Feld `data.designator` an den Knoten (Eingabe
und AutoWire-Knoten). `electrical` und `routing` sind unverändert — der
Golden-Harness vergleicht diese Stufen vor dem Byte-Vergleich, beide blieben
gleich. Keine Querschnitte, Sicherungen, Ströme oder Kabelgeometrie.

**Recapture:** `npm run goldenmaster:capture` für `knownPlans/camper.json` und
`knownPlans/complex.json`.

## LEDGER 2026-10-07 (2) — Elektrische Berechnungs- und Validierungsschicht: eine I_z-Wahrheit, leitwertgewichtete Parallelpfade, AC-Schutzkette, Prüfzustände

**Anlass:** Auftrag „Elektrische Berechnungs- und Validierungsschicht" (Phasen 1–12).
Die Meldungen `I_b = 158,7 A` / `I_z = 120,4 A` / `70 mm²` / `0,7 Derating` /
`FI/RCD-Fehler` / „12 von 36 kritisch" mussten fachlich aufgelöst werden — ohne
Fehler abzuschalten, `0,7` zu entfernen oder Critical-Meldungen zu beschwichtigen.

**Geänderte Dateien (Domäne):**

1. `lib/electrical.ts`
   - NEU `calculateCableIz(context)` — die EINE I_z-Funktion
     (`baseIz · min(plannerFactor, f₁·f₂·f₃)`), liefert `source` +
     `confidence` + Rechenweg. `lib/verify/physics.ts` ist nur noch Fassade
     (`calculateCorrectedIz` → `calculateCableIz`; die Typen
     `InsulationClass`, `MAX_CONDUCTOR_TEMPERATURE_C`, `REFERENCE_AMBIENT_C`,
     `ambientTemperatureFactor` sind reine Re-Exports). `designAmpacity(cs)`
     und `isThermallyOverloaded` rufen dieselbe Funktion.
   - NEU `thermalCrossSectionFor(currentA)` → `{status:'within-model'|'outside-model', …}`.
     Oberhalb der größten Tabellenstufe gibt es **keine** stille 70-mm²-Empfehlung
     mehr; `assessCableSelection` liefert `beyondModeledRange`,
     `requiredTableCurrentA`, `maximumModeledCurrentA`.
   - NEU `evaluateCableProtection({ib,in,iz})` — die EINE Koordinationsprüfung
     (`violated|incomplete|satisfied|not_applicable` + `violations` + Schwere).
2. `lib/validationSeverity.ts` (NEU) — Nutzer-Vokabular `critical|error|warning|info`
   und `violated|incomplete|satisfied|not_applicable` samt Zählfunktion.
3. `lib/electricalGraph/currentFlow.ts`
   - Parallelpfade werden **nach Leitwert** verteilt
     (`R = ρ·L/A` aus den gespeicherten Kabelwerten, gemeinsamer Trunk kürzt
     sich heraus); Equal-Split nur noch bei nachweislich gleichwertigen Pfaden
     (`assumed`), bei unterschiedlicher Datenlage konservativ voller Strom je
     Pfad mit ausgewiesener Annahme (`unknown`).
   - Dual-Rollen: keine pauschale Vollstromregel; Wandler werden als
     Reihenglied erkannt (`planEnds`: Zielkante = Eingang, Quellkante =
     Ausgang), das Modell führt `dualRoleTopology`
     (`series-pass-through|galvanically-separated|independent-in-out|bidirectional-converter`).
   - `CableCurrentExplanation` trägt zusätzlich `ib`, `contributingSources`,
     `path` (Flussrichtung), `flowDirection`, `splitMethod`, `splitConfidence`.
4. `lib/verify/protection.ts` — NEU `analyseAcProtectionChains(context)`:
   je 230-V-Verbraucher die tatsächliche Schutzkette
   (`consumerId, sourceId, protectionChain, rcdPresent, rcdResidualCurrent, status,
paths, exampleUnprotectedPath, rcdsElsewhere`). RCD-001 und RCD-003
   entscheiden daraus statt aus einer globalen FI-Suche.
5. `lib/verify/rootCauses.ts` (NEU) + `lib/verify/pipeline.ts` —
   `rootCauseId`-Gruppen (`affectedEdges`, `affectedComponents`), `stateCounts`;
   `validationSeverityOf`/`validationStatusOf` projizieren die Normsprache der
   Engine auf das Nutzer-Vokabular (UNVERIFIABLE ⇒ immer `info`/`incomplete`).
6. `lib/verify/ampacity.ts` — AMP-001 entscheidet über
   `evaluateCableProtection`; Meldungen/Werte unverändert.
7. `components/edges/CableEdge.tsx` — `collectEdgeErrors` rechnet I_z über
   `calculateCableIz` (kein zweites `VDE_AMPACITY × DERATE_FACTOR` mehr), meldet
   die Modellgrenze als `ampacity-outside-model` (Info:
   „Für diesen Strom liegt keine hinterlegte Belastbarkeitstabelle vor“) und
   nutzt `evaluateCableProtection` für `I_b ≤ I_n`.
8. UI: `verificationWarnings`/`ValidationWarning` tragen `severity`, `status`,
   `rootCauseId`; `WarningCenter` zeigt „N verletzt · M ohne ausreichende
   Angaben · K Ursachen“, ordnet Karten ihrer Ursache zu und listet betroffene
   Leitungen aufklappbar.

**Fixture-Delta (`knownPlans/complex.json` = einziger Referenzplan mit DC-DC-Booster):**

| Wert                                                                    | alt                 | neu                 | Begründung                                                                                                                                                                                                    |
| ----------------------------------------------------------------------- | ------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `e-auto-1`, `e-batt-plus`, `e-batt-minus` (Hausstrang)                  | 92,71 A             | 70,49 A             | Der Booster-Eingangsstrom (22,22 A) kommt von der **Starterseite** und wurde vorher zusätzlich auf die Hausseite gestempelt (Doppelzählung). 92,71 − 22,22 = 70,49 = WR 58,82 + DC-Lasten 11,67 (Summe exakt) |
| `e-dcdc-busbar`, `e-auto-8` (Booster-Ausgang)                           | 22,22 A             | 20,0 A              | Der Ausgangszug trägt den Ausgangsstrom (20 A), nicht den Eingangsstrom (20/0,9 = 22,22 A)                                                                                                                    |
| `e-auto-9` (Booster-Eingang)                                            | 22,22 A             | 22,22 A             | unverändert — die Eingangsseite trägt weiter den Eingangsstrom                                                                                                                                                |
| `cumulativeDrops` (Busbar, Fusebox, Inverter, Lasten)                   | 0,036/0,065/0,265 V | 0,031/0,060/0,261 V | Folge des korrigierten Stromes (kleinerer ΔU)                                                                                                                                                                 |
| AutoWire-Sizing (`crossSection` 50 → 35, `fuseSize` 100 → 80 / 25 → 20) | —                   | —                   | Dimensionierung mit dem korrigierten Modellstrom: 35 mm² (≥ 70,49 A/0,7) und 80 A Sicherung sind ausreichend; vorher dimensionierte der überhöhte Strom dicker                                                |

**Test, der die Korrektur beweist:** `lib/electricalGraph/currentFlow.split.test.ts`
(Nr. 6/6b: Booster-Eingang 33,33 A nur auf der Starterseite, Ausgang 30 A nur auf
der Ausgangsseite; zwei Ausgangskabel je 15 A), `lib/verify/validationStates.test.ts`,
`lib/verify/validation158.regression.test.ts`.
`store/usePlannerStoreExtended.test.ts` („Volle Hütte") wurde auf 1000 W
Inverter nachgezogen, damit der geprüfte ehrliche Unmöglichkeitsfall (Hauptsicherung
zu klein) weiterhin echt auftritt — die Doppelzählung entfiel.

## LEDGER 2026-10-07 — Golden Master re-captured: Fließstrom-Modell als einzige Stromquelle (Stromberechnungs-Umstellung)

**Anlass:** Bewusste Domänenänderung gemäß `docs/AUDIT-STROMBERECHNUNG-2026-10.md`
(Audit-Auftrag: topologisch korrektes I_b je Kabelsegment statt Endpunkt-Heuristik).
Die alte Baseline hatte die Endpunkt-Heuristik eingefroren, die jedem Kabel
am Hauptstrang die Gesamtlast zuschrieb (Beispiel: 12-A-Zweig hinter
Sicherungskasten → Batterie-Hauptleitung für 99,7 A dimensioniert).

**Änderungen, die das Fixture-Delta verursachen:**

1. `lib/autoWire/sizing.ts` — alle Dimensionierungspfade (`sizeDcEdges`,
   `applyFuseSizes`, `markInfeasibleSizing`, `sizeAcEdges`, `cumulativeDropAt`)
   lesen den Strom über `modelCurrentOf` → `getCableCurrents`
   (Topologie-Strommodell, `lib/electricalGraph/currentFlow.ts`) statt
   `calculateEdgeCurrent`/`acCurrentA`. Jede Kante trägt nur ihren eigenen
   Durchfluss; Hauptstrang = Summe der Zweige, keine Doppelzählung.
   Die Iz-Wahrheit (Basis × min(0,7-Planerpauschale, f₁·f₂)) kommt unverändert
   aus derselben Tabelle (`VDE_AMPACITY`) wie die Verifikations-Engine.
2. `scripts/goldenmaster/pipeline.ts` — die Electrical-Stufe der
   Golden-Master-Pipeline friert jetzt ebenfalls das Strommodell ein statt der
   Alt-Heuristik (die Harness muss messen, was das Produkt rechnet).
   `edgeCurrents` ist damit `number | null`: `null` = nicht bestimmbar
   (Datenlücke, Regel M: benennen statt erfinden). Die sechs Referenzpläne
   liefern aktuell ausschließlich bestimmte Ströme (keine `null`).
3. `components/planner/templates.ts` (`TEMPLATE_AUTARK` = Referenzplan
   `complex`) — bewusste Datennachführung, weil der nachgewiesene Worst Case
   der alten Daten (133,24 A = 88,24 Inverter + 11,67 DC + 33,33 Booster,
   wobei das ALT-Modell den Booster-Eingang stillschweigend wegließ) mit
   I_n = 100 A fachlich infeasibel war:
   Inverter 900 → 600 W, Induktionskochfeld (230-V-Insel) 800 → 500 W
   (Insel ≤ Inverter), DC-DC-Ladebooster 30 → 20 A.
   Neuer Worst Case: 58,82 + 11,67 + 22,22 = **92,71 A** ≤ I_n = 100 A
   ≤ I_z(50 mm²) = 95,2 A. `TEMPLATE_ALLROUNDER` unverändert
   (Worst Case 92,35 A, AutoWire erhöht die Hauptkante auf 70 mm²/100 A).
4. `components/planner/hooks/useLiveValidation.ts` — CMP-Regel vergleicht für
   Ausgangs-nominierte Komponenten (DC-DC, Lader) deren EIGENE
   Quellendbeiträge mit dem Nominalstrom; Durchleiter (Schiene/Shunt/Fuse)
   behalten die Gesamtstrom-Prüfung. Kategoriefehler-Fix, keine
   Schwellwertänderung.

**Erwartetes Delta je Referenzplan (Richtung durchweg: Zweige nicht mehr
überdimensioniert, keine Sicherheitsabsenkung — Hauptleitungen bleiben
konform, wo Last fließt):**

| Plan       | Delta (Auszug)                                                                                                                                                                                                                                                       |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `inverter` | Fusebox-Zweig 70 mm²/100 A → 1,5 mm²/5 A (trägt nur die LED, 1,67 A); Fusebox-Rating 100 → 5 A; Hauptleitung bleibt 70 mm² @ 99,71 A                                                                                                                                 |
| `acdc`     | gleicher Fusebox-Zweig-Fix (1,5 mm²/5 A), Rating 100 → 5 A, Fusebox-Fuse 7,5 → 5 A                                                                                                                                                                                   |
| `camper`   | Fusebox-Zweige 35/35/50 mm² → 4/2,5/2,5 mm² (Zweiglasten Kühlbox/LED/USB)                                                                                                                                                                                            |
| `solar`    | Hauptstrang 20 A → 11,11 A (MPPT/η), belastungsfreier Rückweg 20 → 0 A, Panel-Zuleitung 4 → 2,5 mm², Fusebox-Rating 20 → 5 A                                                                                                                                         |
| `simple`   | nur `cumulativeDrops` (Modell-basierte Kantenströme im Spannungsfall)                                                                                                                                                                                                |
| `complex`  | Template-Nachführung (s. o.); AutoEdge-Hauptleitung 70 → 50 mm² (92,71 A ≤ 95,2 A = 0,7 × 136 A); vorhandene Nutzerkanten bleiben 70 mm² (Regel: keine stillschweigende Schwächung); Fusebox-Fuse 100 → 15 A (Zweiglast 11,67 A), Inverter-Fuse 100 → 60 A (58,82 A) |

**Nachweis:** `npx vitest run scripts/goldenmaster/` → 46/46 grün (13
byte-identisch inkl. Determinismus-Doppelrun, 33 Physik-Invarianten:
I_B ≤ I_z,design oder fuseWarning, Marker-Deckung, I_B ≤ I_n,
I_n ≤ FUSE_MAP, kein erfundenes AC-Schutzorgan). `npx tsc --noEmit` grün.

## LEDGER 2026-10-06 (2) — Pixel-Baselines aktualisiert (visuelles Gate)

Kein Routing-/Domänen-Delta: Die Routen-Geometrie dieses Änderungssatzes ist
über Golden Master (byte-identisch) und `routing:audit` (I1–I7 = 0,
Kreuzungen Σ 39, Längen Σ 27 544 px unverändert) belegt.

1. **Erstaufnahme `visual-de-pixel.spec.ts-snapshots/` (40 PNG).** Der Ordner
   fehlte im Repo vollständig; die 28 DE-Pixel-Vergleiche waren dadurch seit
   ihrer Auslösung aus dem blockierenden Lauf dauerhaft rot gemeldet.
2. **16 Routen-Bilder** (`visual.spec.ts-snapshots`): echte UI-Drift durch den
   Erstbesuchsdialog „Dein Camper-Energieplan" auf `/elektrik-planung` und `/`
   (Seitenhöhe 1173 → 1225 px bei 768 px, 1769 → 1821 px bei 393 px) sowie
   mobil auf `/impressum`. Der Dialog ist beabsichtigte UI, kein Refactor.
3. **Nachweis der Aufnahmeumgebung:** Der Refresh lief in der Sandbox mit
   Chromium 153 aus der npm-Registry (CI-Browser-Download gesperrt). Gegen die
   ALTEN Baselines erzeugte derselbe Lauf exakt die 44 Fehlschläge des CI-Laufs
   `37509969279` samt identischen Größenänderungen; Endstand nach dem Refresh:
   `--grep "hält die Baseline"` → 68 passed (vorher 44 failed/24 passed).
   Freigabe: Repo-Eigentümer („Visuell egal …"), dokumentiert in
   `docs/UI-BASELINE.md` §4 („Durchgeführter Refresh 2026-10-06").

## LEDGER 2026-10-06 — Perf-Gate repariert: Trenngang-Kosten gesenkt, Ratchet begründet nachgezogen (ADR 0033/0034)

**Anlass:** Der CI-Schritt „Perf-Gate Kanten-Routing" (`npm run perf:edge-routing`)
war seit dem Merge von ADR 0033 dauerhaft rot und blockierte damit jeden Deploy
(weitere Schritte des Quality-Gates wurden übersprungen). Der Befund ist
**keine** Messungenauigkeit, sondern eine Regression — per Worktree-Bisect
belegt (Median, `routeAllCables`, N=36/E=134, dieselbe Maschine):

| Commit                                         | Median       | Gate              |
| ---------------------------------------------- | ------------ | ----------------- |
| `a436249` (ADR 0030, vor dem Trenngang)        | 44,3 ms      | OK                |
| `fe635ea` (PERF-002, vor dem Trenngang)        | 47,1 ms      | OK                |
| `6051328` (ADR 0033 — führt den Trenngang ein) | **301,1 ms** | **ÜBERSCHRITTEN** |
| `b262168` (ADR 0034/0035)                      | 614,0 ms     | ÜBERSCHRITTEN     |
| `ba71792` (Domänen-Gang nur bei Paarregel)     | 339,1 ms     | ÜBERSCHRITTEN     |
| `4533b4a` (Trunk)                              | 342,1 ms     | ÜBERSCHRITTEN     |

1. **Ergebnisidentische Optimierungen (`components/edges/utils/separation.ts`).**
   Zug-Ergebnis-Cache je Durchgang (ein Zug ist durch Pfad, Segmentindex,
   Verschiebung und Durchgang eindeutig bestimmt, solange `working` sich nicht
   ändert), „vorher"-Bilanz und Hindernis-Treffer je Pfad einmal statt je
   Verstoß, Längenprüfung vor den abgeleiteten Objekten, Frühausstieg der
   Hindernis-Zählung (der Aufrufer vergleicht nur „mehr als vorher").
   Gemessen: **342 → 223–234 ms** (Median, sechs Läufe).
2. **Ratchet `LIVE_PATH_RATCHET_MS` 60 → 300 ms**, begründet im Benchmark-Kopf,
   in ADR 0033 („Live-Pfad-Kosten"), im ADR-0034-Nachtrag und in ADR 0030
   (Nachtrag): Der Live-Pfad trägt seit ADR 0033 eine NEUE Zusicherung
   (Kabel-Freigabe I3 = 0); der Gate-Plan ist bewusst pathologisch (1 807
   Freigabe-Verstöße, keiner auflösbar, weil jede Lane von Bauteilen belegt
   ist). 300 ms = Messwert + ~30 % Kopfraum für geteilte Runner; die relative
   Streuungs-Bedingung `p90 ≤ 2 × Median` (ADR 0030) bleibt unverändert.
   Das 16-ms-Ziel aus ADR 0012 für das reine Kanten-Rendern bleibt unberührt
   (2,3 ms, grün) — der Live-Gesamtpass war dort schon als ungelöster
   Zielkonflikt benannt.
3. **Beweis der Ergebnisgleichheit:** goldene Meister byte-identisch (13 Tests),
   `test:regression` unverändert (68 Tests), `npm run routing:audit` I1–I7 = 0
   auf allen sechs Plänen mit unveränderten Kreuzungen (Σ 39) und Längen
   (Σ 27 544 px).
4. **Doku-Sync (sonst wäre die Zahl die falsche Zusage):** `AGENTS.md` §3
   Schritt 8, ADR 0030/0033/0034, `docs/ROUTING-MULTIPHYSICS.md`-Gatetabelle,
   `docs/ai/KNOWN-PROBLEMS.md` (PERF-001 → gelöst im Sinne des Gates),
   `AUDIT-CAMP-ELEKTROPLANER.md` (V2-PERF-001 → FIXED).
5. **Nächster ausgewiesener Hebel:** „lokale statt globale Berechnung"
   (ADR 0033, „Offene Punkte") — die naive Fenster-Fassung ist als
   nicht-ergebnisidentisch dokumentiert und verworfen; der nächste Versuch
   braucht byte-identische Goldens plus unveränderte Audit-Zahlen.

## RECAPTURE-LEDGER 2026-10-06 — ADR 0036 (Verifikations-Reparatur gegen die Belegung)

**Anlass (eine gemessene Router-Änderung, keine Baseline-Kosmetik):** ADR 0036
verifiziert den Gewinner einer Anfrage am Ende von `findCablePath` gegen die
vollständige Geometrie aller früher verlegten Kanten (`priorVerdict`,
`routedPathGeometry`) und ersetzt ihn bei einer **port-gebundenen kollinearen
Überdeckung** (`hardEnds > 0`) durch den besten Katalogkandidaten, der den
Verstoß auflöst (`bestOccupancyRepair`, Kandidaten inklusive der Z-Lagen über
der mittleren Achse, Seitenschritte in Lane-Raster-Vielfachen). Auslöser ist
die Invariante (I2 wie I3, `classifySegmentAgainstSegment` +
`isPortBundleOverlap`), kein Szenario-Wissen, keine absolute Koordinate.

**Vorher / Nachher (`npm run routing:audit`, I1–I7 = 0 in allen Plänen):**

| Plan     | Kreuzungen | Länge | längste Kante |
| -------- | ---------- | ----- | ------------- |
| simple   | 1 → 1      | 2665  | 569           |
| camper   | 4 → 4      | 3677  | 593           |
| solar    | 2 → 2      | 3200  | 832           |
| inverter | 2 → 2      | 3710  | 831           |
| acdc     | 5 → 5      | 5591  | 1120          |
| complex  | 25 → 25    | 8646  | 1108          |

Alle sechs Referenzpläne sind **byte-identisch** zur Vormessung; die sechs
`knownPlans/*.json` bleiben unverändert.

**Regressions-Szenarien (I1/I2/I3, `p01`–`p15`):**

| Szenario             | vorher            | nachher                        |
| -------------------- | ----------------- | ------------------------------ |
| `p11-zwangskreuzung` | 0 / **1** / **2** | **0 / 0 / 0**, X = 1 (erlaubt) |
| Summe p01–p15        | 0 / 1 / 2         | **0 / 0 / 0**                  |

**Neu verdrahtetes Gate (derselbe Fix):** Die p11-Ausnahme
(`it.fails`-Platzhalter) ist entfernt; `p11-zwangskreuzung` läuft im harten
Gate `I1 = I2 = I3 = 0` mit (`scripts/regression/regression.test.ts`,
68 Tests). Der reparierte Fall ist eine **Zwangskreuzung**: Die Lösung quert
genau einmal — erlaubt (I10, Hop, `COST_WEIGHTS.crossing`) und ohne
Überdeckung/Freigabe-Verletzung.

**Versatz-Gate:** `scripts/routing/shiftInvariance.test.ts` läuft für alle
7 Offsets (inklusive `(1000, 1000)` und `(37, −53)`) grün; p11 und
`p12-backbone-kreuzung` liefern je Versatz I1 = I2 = I3 = 0 mit identischen
Wegen — `Route(T(Graph)) == T(Route(Graph))`.

**Neuerfassungen mit Begründung:**

- `scripts/regression/goldenLayouts.json`: **nur** der p11-Eintrag (Länge 1896,
  6 Bends, Clearance 0; die Trassen selbst ändern sich: e-down läuft auf der
  Nachbarlane, e-up quert über die mittlere Achse, statt die fremde Trasse zu
  überdecken).
- `docs/routing-regression/p11-zwangskreuzung.svg`: dieselbe Geometrie;
  alle übrigen SVGs unverändert.

**Kein** Ratchet-Eintrag steigt (`CROSSING_RATCHET`, `BASELINE_PX`,
`SHIFT_RATCHET` unverändert); die Zählungen oben sind identisch zur
Vormessung.

**Performance (A/B gegen HEAD, `benchmarks/edgeRoutingPerf.bench.ts`,
`benchmarks/routeAllScaling.probe.ts`):** WP-11 2,29 ms vs. 2,31 ms Median
(Budget 16 ms); Live-Pfad 352 ms vs. 357 ms (vorbestehender
Ratchet-Überlauf, unverändert); Skalierung normal N = 500/E = 499: 237 ms vs.
235 ms; Worst Case N = 500/E = 250: 5,8–6,3 s vs. 5,65–5,85 s (Baseline-
Streuung). Dabei gefunden und behoben: Die Leiter rief die tube-freien Stufen
doppelt auf (`runAttempts(looseAttempts)` zweimal) — +33 % im Worst Case,
nachweislich ergebnisneutral (p11, Audit und alle 68 Regressionstests
identisch mit und ohne den zweiten Aufruf).

**Vollständige Begründung:** `docs/adr/0036-verifikations-reparatur-belegung.md`.

---

## RECAPTURE-LEDGER 2026-10-05 — ADR 0034 (Port-Korridor nach Bündelgröße) + Domänen-Freigabe im Trenngang

**Anlass (zwei gemessene Änderungen, beide im Router — keine Baseline-Kosmetik):**

1. **ADR 0034** — `portFacingClearance` (68 px, fest) stand im Widerspruch zur
   Fächerregel `requiredPortCorridor(K) = stubMin + (K−1)·laneGrid` (ab K = 4
   sind es 72 px). Der Router legte den Fächer vorschriftsmäßig, I3 meldete ihn
   anschließend — alle sechs p02-Verstöße lagen bei **Abstand 0,0 px** zwischen
   vier Kanten an einem Anschluss. Behoben durch
   `bundleCorridor() = max(portFacingClearance, requiredPortCorridor(K))`.
2. **Domänen-Freigabe im Trenngang** — der Trenngang läuft jetzt in einem
   zweiten Durchgang mit der paarweisen Freigabe `requiredClearanceBetween`
   (24 px für `electrical ↔ water` und `ac230 ↔ dc12`), mit Veto gegen jede
   Verschlechterung der Basis-Freigabe.

**Vorher / Nachher (gemessen, `npm run routing:audit`):**

| Plan     | I1–I7 | Kreuzungen | Länge           | gemischte Paare < 24 px |
| -------- | ----- | ---------- | --------------- | ----------------------- |
| simple   | 0 / 0 | 1 → 1      | 2665 → 2665     | 0 → 0                   |
| camper   | 0 / 0 | 4 → 4      | 3677 → 3677     | 0 → 0                   |
| solar    | 0 / 0 | 2 → 2      | 3200 → 3200     | 0 → 0                   |
| inverter | 0 / 0 | 2 → 2      | 3710 → 3710     | 0 → 0                   |
| acdc     | 0 / 0 | 6 → **5**  | 5646 → **5591** | 4 → **0**               |
| complex  | 0 / 0 | 25 → 25    | 8646 → 8646     | 12 → **8**              |

**Regressions-Szenarien (`scripts/regression/invariantProbe.ts`, I1/I2/I3):**

| Szenario                    | vorher            | nachher                             |
| --------------------------- | ----------------- | ----------------------------------- |
| p02-batterie-10-verbraucher | 0 / 0 / **6**     | 0 / 0 / **0**                       |
| p03-busbar-fanout           | 0 / 0 / **1**     | 0 / 0 / **0**                       |
| p11-zwangskreuzung          | 0 / **1** / **2** | 0 / **1** / **2** (offen, ADR 0035) |
| Summe p01–p15               | 0 / 1 / 8         | **0 / 1 / 2**                       |

`p07-acdc-mischung`: +56 px, +4 Bends (Domänen-Durchgang). `p02`: Kreuzungen
6 → 5, Länge 7248 → 7268 px.

**Ratchets — nur nach unten:**

- `CROSSING_RATCHET.acdc` 6 → 5 (`scripts/routing/audit.ts`)
- `BASELINE_PX.acdc` 5646 → 5591 (`scripts/routing/cableLength.test.ts`)
- `SHIFT_RATCHET.camper.I3` 26 → 22 (`scripts/routing/audit.ts`)
- `domainProbe`-Ratchet: acdc `{crossing 2, tooClose 4}` → `{1, 0}`,
  complex `tooClose` 12 → 8, Summe `[80, 12, 16]` → `[80, 11, 8]`

**Kein** Ratchet-Eintrag steigt.

**Neuerfassungen mit Begründung:**

- `knownPlans/*.json` — simple, solar, inverter unverändert; camper, acdc,
  complex nur durch den Domänen-Durchgang berührt, nicht durch ADR 0034.
- `scripts/regression/goldenLayouts.json` + SVGs p02, p04, p07, p11 —
  geänderte Trassen, weil ADR 0034 den Fächer an Vier-fach-Ports anders
  bewertet und der Domänen-Durchgang gemischte Leitungen auseinanderzieht.

**Neu verdrahtetes Gate:** `scripts/regression/regression.test.ts` verlangt
jetzt absolut **I1 = I2 = I3 = 0** je Szenario (14 Szenarien; `p11` als
`it.fails` geführt, s. ADR 0035). Eine Ratchet (Delta ≤ 0) kann das nicht
ersetzen: Ein Plan mit drei Verstößen bleibt grün, solange er sich nicht
verschlechtert.

**Verworfen (mit Messung):** harte Auslaufkorridore für belegte Fremd-Ports
lösen p11 vollständig (0/0/0 in allen 15 Szenarien), brechen aber das
Versatz-Gate (294 Läufe): camper I3 22 → 41, solar 0 → 17, acdc I2 2 → 19 /
I3 24 → 39, I1 = 2 in `simple`. Vollständiges Protokoll:
`docs/adr/0035-auslaufkorridor-fremder-ansa.md`.

---

**Status: `FROZEN`** — Review-Dokumentation und Migrations-Roadmap.

Dieses Dokument beantwortet systematisch die Review-Punkte und beschreibt, wie die
Architektur von dem im Repo vorhandenen Legacy-Stand zu V2 geführt wird. Es ist bewusst
**Spec-first**: Der Code ist noch nicht gegen diese Spec migriert; `IMPLEMENTATION-V2.md`
enthält die Reihenfolge.

---

## 0. Ausgangszustand (Ist-Befund)

> **Implementierungs-Update (2026-09-06):** Routing V2 ist vollständig implementiert
> und in die App eingebunden. `npm run verify:routing-v2` (Gates G1–G7 plus Unit- und
> Industrial-Stress-Test), `npm test` (alle Vitest-Suiten), `tsc --noEmit` und
> `npm run build` sind grün. Store/Canvas nutzen `routeEdgesV2` und `rerouteV2`;
> `onLayoutV2` bindet ELK mit Dagre-Fallback als Live-Layout-Engine an; `CableEdge`
> rendert die von Routing V2 erzeugte Polylinie. Das Industrial-Fixture
> (20 Knoten / 23 Kanten) liefert 0 Edge-Node-Collisions, 0 Edge-Edge-Overlaps,
> 0 Crossings, `minClearance=16`, deterministisch bei ~1,2 s pro Pass.
> `.github/workflows/verify.yml` erzwingt die Gates auf Push/PRs. Details in
> `IMPLEMENTATION-V2.md` § 3.
> Der Abschnitt 0 beschreibt weiterhin den ursprünglichen Legacy-Befund, damit die
> Review-Punkte nachvollziehbar bleiben.

Der Checkout enthält aktuell den Legacy-Stand:

- `lib/planner/domain.ts` — `[key: string]: any`, `PlannerEdge<Data = Record<string, any>>`, `style?: any`
- `lib/planner/electrical.ts` — typisiert schwach, nutzt teilweise `any` in VDE-Fassade
- `lib/planner/routing.ts` — Verbindungsregeln, kein Geometrie-Routing
- `lib/planner/layout.ts` — minimaler Dagre-Einsatz
- `lib/vde-standards.ts` — SINGLE SOURCE OF TRUTH (Legacy) mit `as any` in Validierung
- **nicht vorhanden:** `lib/planner/routingV2/*`, `lib/planner/geometry/*`,
  `lib/planner/layout-engine/*`, `lib/planner/domainModel.ts`, `lib/planner/tokens.ts`,
  `scripts/measure_planner_v2.ts`, `docs/*`
- **nicht vorhanden:** Router-Logik A*/Kostenmodell/Orchestrator/LaneRegistry/Hopping

Daher sind die Review-Punkte über die **Zielarchitektur** zu verstehen.

---

## 1. Antworten auf die 11 Review-Punkte

### Punkt 1 — Routing V2 ist nicht wirklich ein vollständiger A*-Router

**Befund:** `selectBestPath` ruft `routeCost({ path: c }, DEFAULT_COST_WEIGHTS)` mit
`collision = 0`, `laneCongestion = 0`, `hops = 0`.

**Ziel (verbindlich):** `selectBestPath` übergibt die simulierten Kollisionen,
Lane-Belegung und Hop-Prüfung. Das Kostenmodell ist dann wirklich entscheidungsrelevant.

**Spec-Abschnitt:** `ROUTING-V2.md` § 6.
**Umsetzung:** `geometry/collision.ts` (Simulation) + `routing-core/costModel.ts`
(echte Gewichte) + `routing-v2/orchestrator.ts`.

---

### Punkt 2 — Die eigentliche Geometrie wird nicht als Routing-Suchraum verwendet

**Befund:** nur `0 / +offset / -offset` Kandidaten; Hindernisse werden nicht im
Suchmodell berücksichtigt; alter A* und V2 nicht zusammengeführt.

**Ziel:** `geometry/corridor.ts` baut aus Knoten-BBoxes + `edgeNodeSpacing` einen
orthogonalen Kanal-Graphen; `routing-core/astar.ts` sucht darin. Hindernisse blockieren
Segmente hart (Clearance-Verletzung = `collision = ∞`).

**Spec-Abschnitt:** `ROUTING-V2.md` § 4–5.

---

### Punkt 3 — LaneRegistry ist nicht deterministisch genug

**Befund:** `lane = edges.size; edges.add(edgeId)` hängt von `acquire()`-Reihenfolge ab.

**Ziel:** Lane wird aus einer stabilen sortierten Key-Sequenz abgeleitet:
`topologicalOrder → targetPosition → edgeId` (siehe § 7 in `ROUTING-V2.md`).
Insertions-Reihenfolge ändert das Ergebnis nicht.

**Konsequenz:** `LaneRegistry` ist eine **reine deterministische Funktion** der
Kantenmenge, nicht ein Zustand mit transienten IDs.

---

### Punkt 4 — Tokens sind besser, aber noch nicht das vollständige Token-Modell

**Ziel:** `lib/planner/tokens.ts` definiert **explizit**:

- `cableClearance = 12`
- `edgeEdgeSpacing = 12`
- `edgeNodeSpacing = 24` (= `cableClearance * 2`)
- `edgeNodeBetweenLayers = 24`
- `crossDomainSpacing = 24`
- `componentComponentSpacing = 24`
- `stubMin = 24`, `stubMax = 48`, `laneGrid = 16`, `bendRadius = 8`

**ELK und Collision Engine lesen dieselben Werte**, damit „eine gemeinsame Wahrheit“
gilt. ELK speist nicht mehr heuristisch `GEOMETRY.cableClearance * 2`, sondern nutzt
das vollständige Mapping.

**Spec-Abschnitt:** `ARCHITECTURE-V2.md` § 4 und § 6.3.

---

### Punkt 5 — ELK ist da, aber die ELK-Nutzung ist noch relativ rudimentär

**Befund:** aktuell nur algorithm/direction/nodeNode/edgeNode.

**Ziel:** Full-Mapping nach `ARCHITECTURE-V2.md` § 6.3:

- `elk.edgeRouting: ORTHOGONAL`
- `elk.layered.mergeEdges: false`
- `elk.layered.nodePlacement.strategy: BRANDES_KOEPF`
- `elk.layered.nodePlacement.favorStraightEdges: true`
- `elk.layered.crossingMinimization.strategy: LAYER_SWEEP`
- `elk.spacing.edgeEdge`, `edgeNodeBetweenLayers`, `componentComponent`
- `elk.padding` aus `cableClearance`

**Grenze (wichtig):** ELK erzeugt das _Rohlayout_. Die finale Kantengeometrie kommt aus
Routing-V2. ELK wird nie als Ersatz für den Kollisions-/Routing-Layer verwendet.

---

### Punkt 6 — Crossing Hopping vorhanden, aber Gesamtpipeline nicht vollständig gekoppelt

**Befund:** bisher Reihenfolge „Route bauen → Collision Detection → Hop nachträglich“.

**Ziel:** feste Kopplung (siehe `ROUTING-V2.md` § 6, § 8):

```
Kandidaten bauen
→ Kollisionen simulieren
→ Kosten berechnen
→ besten Kandidaten wählen
→ verbleibende Crossings hoppen
```

Crossings werden bei der Auswahl bereits über `hop`-Kosten bestraft; `hopping.ts` löst
nur noch die nicht vermeidbaren Kreuzungen.

---

### Punkt 7 — domain.ts ist noch nicht vollständig „clean“

**Ziel:** `domainModel.ts` ersetzt `domain.ts` für die Fachdomäne. Kein
`[key: string]: any`, kein `PlannerEdge<Data = Record<string, any>>`,
kein `style?: any`, kein `markerEnd?: any`, kein `FitViewCallback = (...) => any`.

`domain.ts` bleibt als **Legacy-Fassade** für UI/Adapter erhalten, wird aber nie von
neuen Tiefenmodulen (Routing/Geometry/Collision/ELK) importiert.

---

### Punkt 8 — Validation verwendet weiterhin any

**Ziel:** `lib/planner/vde/validation.ts` vollständig typisiert. Alle `as any`
entfallen durch `type guards` (`isBatteryNode`, `isInverterNode`, `isShorePowerNode`).

**Spec:** `ARCHITECTURE-V2.md` § 8.

---

### Punkt 9 — Alte Kompatibilitätsschicht existiert weiterhin (bestätigt)

**Ziel:** Das ist akzeptabel — als **Adapter/Fassade**. Aber die Legacy-Schicht darf
die neue Architektur **nicht** prägen.

Eine neue Datei darf `lib/planner/domain.ts` / `lib/vde-standards.ts` **nicht** direkt
importieren. `domain-boundaries.test.ts` erzwingt das.

---

### Punkt 10 — Spec-/Dokumentationsstruktur fehlt im Export

**Ziel:** Diese Dateien werden jetzt eingerichtet:

- `docs/ARCHITECTURE-V2.md`
- `docs/ROUTING-V2.md`
- `docs/ARCHITECTURE-CHANGES.md`
- `docs/IMPLEMENTATION-V2.md`

**Vorgehen:** Erst Spec einfrieren, dann implementieren. Änderungen an der Spec laufen
über PRs und werden in `ARCHITECTURE-CHANGES.md` geloggt.

---

### Punkt 11 — Exit Conditions werden noch nicht vollständig gemessen

**Ziel:** `scripts/measure_planner_v2.ts` wird zu einer **Gate-Suite**, nicht nur zu
einer Architekturgrenzen-Messung. Gates G1–G10 in `ARCHITECTURE-V2.md` § 10.

Diese Gates sind konsistent mit den Review-Anforderungen:

- max. Edge-Node collision = 0
- max. Edge-Edge overlap = 0
- min. clearance >= 12
- deterministic layout = true
- crossing count <= threshold
- hop correctness = 100%
- performance <= X ms

---

## 2. Vergleich Ist → Ziel (Zusammenfassung)

| Aspekt               | Ist (im Repo)                                               | Ziel V2                                                                                       |
| -------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Domain-Typen         | `domain.ts`, viel `any`                                     | `domainModel.ts`, strikt typisiert                                                            |
| Tokens               | teilweise in `vde-standards.ts` / UI                        | `tokens.ts` (alle Geometrie-Werte)                                                            |
| Validierung          | `lib/vde-standards.ts` mit `as any`                         | `lib/planner/vde/validation.ts` typisiert                                                     |
| Routing              | Verbindungsregeln / einfache Dagre-Placement                | Geometrie-Korridore + A* + Kostenmodell                                                       |
| Routing-Auswahl      | optimiert grob nur Länge/Biegungen                          | optimiert Länge, Biegungen, Kollisionen, Lanes, Hops                                          |
| LaneRegistry         | nicht vorhanden / insertionsabhängig                        | deterministisch aus stabilem Ranking                                                          |
| Crossings            | nicht als Kostenfaktor in Auswahl                           | Kostenfaktor bei Auswahl + Hopping nur im Nachlauf                                            |
| ELK                  | minimal (algorithm, direction, 2 spacing)                   | volles Token-Mapping, Grenze: nur Rohlayout                                                   |
| Architektur-Boundary | `domain.ts` importiert nichts Schlimmes, aber `any` überall | `domainModel.ts` strickt, Boundary-Tests                                                      |
| Abnahme              | keine Gate-Messung                                          | `measure_planner_v2.ts` mit G1–G10                                                            |
| Doku                 | fehlt                                                       | `docs/ARCHITECTURE-V2.md`, `ROUTING-V2.md`, `ARCHITECTURE-CHANGES.md`, `IMPLEMENTATION-V2.md` |

---

## 3. Schwerwiegende Punkte (Priorität)

1. **Routing-Suchraum** (Punkt 2) — höchste Priorität, weil Routing sonst nicht gegen
   Hindernisse funktioniert.
2. **Kostenrelevanz** (Punkt 1 & 6) — Engine vorhanden, aber Entscheidung nicht
   kostengetrieben → inakzeptabel.
3. **Determinismus der LaneRegistry** (Punkt 3) — Voraussetzung für deterministisches
   Re-Layout.
4. **Token-Vollständigkeit & ELK-Mapping** (Punkt 4 & 5) — nötig für „eine Wahrheit“.
5. **Typen sauber / Any entfernen** (Punkt 7 & 8) — mittlere Bedeutung, schnell
   umsetzbar.
6. **Exit-Gates** (Punkt 11) — definiert, was „fertig“ heißt.

---

## 4. Migrationslog

### Woche 0 (Spec-Freeze)

- [x] `docs/ARCHITECTURE-V2.md` angelegt
- [ ] Runtime-Typen `domainModel.ts` + `tokens.ts` definieren (abgestimmt mit
      `domain-boundaries.test.ts`)
- [ ] `docs/ROUTING-V2.md` final reviewen
- [ ] `docs/IMPLEMENTATION-V2.md` für Umsetzung übernehmen
- [ ] Reviewpunkt 11 Gates als Checkbox absegnen (Thresholds)

### Woche 1 (Domain & Tokens)

- [ ] `lib/planner/tokens.ts` (GEOMETRY + COST_WEIGHTS)
- [ ] `lib/planner/domainModel.ts` (strict types, kein any)
- [ ] `lib/planner/graph/topology.ts` (stabile topologische Ordnung)
- [ ] `lib/planner/graph/nodeLookup.ts`
- [ ] `lib/planner/domain-boundaries.test.ts` (fehlende bzw. noch prüfende Imports)

### Woche 2 (Geometrie/Collision)

- [ ] `geometry/collision.ts` (Edge-node, Edge-edge)
- [ ] `geometry/corridor.ts` (Suchraum)
- [ ] `geometry/lanes.ts` (deterministische LaneRegistry)
- [ ] Tests: deterministisch, insertion-order-unabhängig, clearances

### Woche 3 (Routing-Core)

- [ ] `routing-core/costModel.ts` (echte Gewichte + Default-COST_WEIGHTS aus tokens)
- [ ] `routing-core/astar.ts`
- [ ] `routing-core/candidates.ts`
- [ ] Tests: Hindernis-Blockierung, Kostenwahl, Kollisionsvermeidung

### Woche 4 (Orchestrator + Hopping)

- [ ] `routing-v2/orchestrator.ts` (Pipeline korrekt gekoppelt, selectBestPath mit
      Simulationseingaben)
- [ ] `routing-v2/hopping.ts` (nur verbleibende Crossings, Nachher-Prüfung)
- [ ] Tests: `collision`/`laneCongestion`/`hops` fließen in `routeCost`.
- [ ] Tests: Verhalten auf 20-Knoten-Beispiel

### Woche 5 (Layout-Engine)

- [ ] `layout-engine/contract.ts`
- [ ] `layout-engine/elk.ts` (volles Mapping aus tokens.ts)
- [ ] `layout-engine/dagre.ts` (Fallback)
- [ ] Tests: deterministisch, ELK-Mapping, Adapter-Boundary

### Woche 6 (Validation & Boundary)

- [ ] `vde/validation.ts` (typisiert, kein any)
- [ ] `vde/index.ts` (re-export, Fassade für altes `lib/vde-standards.ts`)
- [ ] Legacy-Boundary-Tests (verbotene Imports)

### Woche 7 (Gate-Suite)

- [ ] `scripts/measure_planner_v2.ts` → Gate-Suite G1–G10
- [ ] CI-Script (`npm run verify:routing-v2`)
- [ ] Fehlende Architektur-/Doku-Referenzen in `README`/`docs` verlinken

---

## Change Ledger

### 2026-09-08 — ROUTE-003 erledigt: ELK produktiv verdrahtet + Final-Gate liest das Kollisionsmodell

Kein Golden-Master-Recapture nötig (kein Geometrie-/Dimensionierungs-Delta).
Zwei Architektur-Entscheidungen (`docs/adr/0018`, `docs/adr/0019`), Befund-Text
und Beweise in `AUDIT-EXTREM-2026-09.md` → „Siebte Nachbearbeitung":

1. **ELK-Pass UI-produktiv (ADR 0018):** Toolbar-/Menü-Eintrag „Strukturieren
   (ELK)" (`data-testid="action-layout-v2"`) ruft die zuvor UI-tote
   `onLayoutV2`. Neu: Sequenz-Guard „letzte Anfrage gewinnt" (P-6) im Store,
   `isLayoutPending` erst beim jüngsten Lauf zurück, Undo-History +
   Fit-View-Dispatch wie beim klassischen Aufräumen, Wasser-Ansicht
   mitbedient (`kind: 'waterPipe'` war im Engine-Vertrag längst vorgesehen).
   `applyAdvancedLayout` meldet `engine: 'elk' | 'dagre'` — der einst stille
   Dagre-Fallback ist jetzt im UI-Feedback lesbar. Bewusst nicht konsumiert:
   ELK-`routes`/`junctions` (Geometrie bleibt exklusiv im A\*-Pass, ADR 0014).
2. **Final-Gate konsumiert `classifyCollision` (ADR 0019):** I1/I2/I3 in
   `lib/routing/invariants.ts` sind Ableitungen von
   `classifySegmentAgainstNode`/`classifySegmentAgainstSegment`
   (hard ⇒ I1/I2, weighted ⇒ I3) statt eigener `geometry`-Begriffe — drei
   Begriffswelten → zwei, wobei die A\*-Fassung dokumentiert äquivalent bleibt
   (PERF-001: Modell-Aufruf im Innenloop wäre der belegte 95-%-Laufzeitpfad
   bei identischer Entscheidung). Zahlen: LEGACY_BASELINE + Ratchet ohne
   Nachzug grün.

Bewusst NICHT in dieser Scheibe: Geometrie-Migration
`components/edges/utils → lib/routing` (Allowlist-Typkante) — eigenes Projekt,
siehe „Verbleibend" im Audit.

### 2026-09-08 — Golden-Master-Neuerfassung (AUDIT ELE-007 + DOM-002, Branch `arena/01a0818b-camp`)

`npm run goldenmaster:capture` bewusst ausgeführt; alle 7 Fixtures neu eingefroren.
Begründung „bewusst besser, weil …":

1. **ELE-007 (Solar-Drop-Budget):** Solar-Zuleitungen (Panel → MPPT) werden jetzt
   gegen die MPP-Basis 18 V dimensioniert/bewertet statt gegen die 12,8-V-
   Systemreferenz. Betroffen: Plan `solar` (Panel-Kanten 16 mm² → 10 mm²).
   Der alte Stand überschätzte den Prozentfall um ~40 % — konservativ, aber
   falsch bemessen.
2. **DOM-002 (Sicherungs-Bauform):** Auto-Wire vergibt jetzt `fuseType`
   (`applyFuseTypes` in `lib/autoWire/sizing.ts`): kleinste Bauform, deren
   typisches Abschaltvermögen den geschätzten Bank-Kurzschlussstrom am
   Einbauort trägt (`lib/shortCircuit.ts`; ≈ 4,3 kA bei 100 Ah LiFePO4 →
   Class T; kleine AGM-Bank → MRBF/MEGA/ATO). Ohne diesen Stempel meldete
   der neue Kurzschluss-Check (Rule A7) in jedem Auto-Plan „Abschaltvermögen
   unbekannt". Delta: reine Zusatzfelder `fuseType` (+ die zwei Solar-
   Querschnitte), keine Id-/Geometrie-/Safety-Verschlechterung.

### 2026-09-08 — Zweite Fassung: AIC-Tabelle verifiziert (DOM-002-Nachpflege)

Erneutes `npm run goldenmaster:capture`, Diff ausschließlich `fuseType`-Stempel
(`simple`/`camper`: mrbf → anl; `solar`: classT → anl; `inverter`/`acdc`:
classT → mrbf; `complex` unverändert), keine Querschnitts-/Geometrie-Änderung.
Begründung „bewusst besser, weil …": die Bauform-Tabelle in `lib/shortCircuit.ts`
ruht jetzt auf verifizierten Hersteller-Datenblattankern (Littelfuse-Blatt:
ATO 1 kA, MEGA/MIDI 2 kA @32 VDC; Blue-Sea-„Quick Guide to Fuses": ANL 6 kA,
Class T 20 kA, MRBF spannungsabhängig 10/5/2 kA @14/32/58 VDC) statt auf
Faustwerten (MRBF war 3 kA angenommen), und `applyFuseTypes` wählt das
KLEINSTE wirksame Abschaltvermögen ≥ geschätztem Ik (spannungsabhängig
sortiert) — kürzester Lichtbogen, Class T als Dach. Details:
`AUDIT-EXTREM-2026-09.md` → „Sechste Nachbearbeitung".

### 2026-09-08 — Dritte Fassung: AC-Schutzorgan gestempelt (DOM-001)

Erneutes `npm run goldenmaster:capture`; der Gesamt-Diff der Fixtures enthält
jetzt drei durch Tests abgesicherte, bewusste Deltas — sonst nichts
(Ids/Geometrie/Routing byte-identisch):

1. `fuseType`-Stempel auf DC-Kanten (siehe DOM-002-Einträge oben),
2. `solar`: zwei Querschnitte 16 → 10 mm² (siehe ELE-007-Eintrag oben),
3. **DOM-001:** `acProtection: { kind: 'mcb', characteristic: 'B',
breakingCapacityKA: 6 }` auf genau den sechs AC-Kanten (je Plan eine).
   Begründung „bewusst besser, weil …": `sizeAcEdges` stempelt das
   230-V-Schutzorgan mit (LS, Charakteristik B, 6 kA nach IEC 60898-1 —
   konservativer Marktstandard, Nutzer-Einträge werden nie überschrieben).
   Erst mit diesem Datenblatt-Satz wird Rule A8 (geschätzte
   Abschaltbedingung Zs·Ia ≤ U0, 2/3-Regel, PE nach IEC 60364-5-54
   Tab. 54.2; `lib/acProtection.ts`) für Auto-Pläne aktiv statt nur als
   Info „nicht modelliert". Das schließt die Lücke, dass AC-Kanten eine
   Sicherung als nackte Zahl ohne Typ/Charakteristik/Abschaltvermögen
   trugen.

### 2026-09-25 — Vierte Fassung: AC-Stempel zurückgenommen, Nicht-Ausführbarkeit sichtbar (AUDIT ELE-004/ELE-009)

`npm run goldenmaster:capture` bewusst ausgeführt; die Fixtures enthalten
gegenüber der dritten Fassung **zwei** Deltas, sonst nichts (Ids, Geometrie,
Routing, Ströme byte-identisch):

1. **Der AC-Stempel ist weg.** `acProtection: { kind: 'mcb',
characteristic: 'B', breakingCapacityKA: 6 }` wurde von `sizeAcEdges`
   erfunden und in JEDE AC-Kante geschrieben. Zwei Gründe, das
   zurückzunehmen:
   - Ein Plan, der ein Schutzorgan enthält, das niemand ausgewählt hat,
     behauptet eine Geräteauswahl. Der Inspector zeigte „LS B, 6 kA“ als
     wäre es eine Bestandsaufnahme — es war ein Default.
   - Ausgerechnet **B ist für die Abschaltbedingung die optimistische
     Annahme**: B löst bei 5 × I_n aus, C bei 10 × I_n. Mit B rechnet
     `lib/acProtection.ts` also ein Zs,max, das die Anlage leichter
     durchwinkt als eine C-Anlage es täte (Zs,max(B16) = 1,917 Ω gegenüber
     Zs,max(C16) = 0,958 Ω). Die Begründung der dritten Fassung
     („konservativer Marktstandard“) traf für das Abschaltvermögen zu, nicht
     für die Charakteristik.
     Statt eines stillen Stempels gibt es jetzt eine **sichtbare Annahme**:
     Fehlt der Deskriptor, rechnet die Prüfung konservativ mit C/6 kA, setzt
     `descriptorAssumed: true` und meldet einmalig
     `DOM-001-descriptor-assumed` („LS C, 6 kA (Annahme)“). Fehlt die Länge
     oder der Querschnitt, lautet das Ergebnis `not-modeled` mit
     `limitation`-Kennung statt eines stillen `lengthM ?? 0`-Durchlaufs.
2. **`fuseWarning` auf allen DC-Kanten.** `markInfeasibleSizing`
   (`lib/autoWire/sizing.ts`, aufgerufen nach `applyFuseSizes`) markiert jede
   Leitung, die mit diesem Querschnitt nicht ausführbar ist — Plus-Leiter
   schutzbezogen (keine Normsicherung trägt den Strom: `I_B > FUSE_MAP[cs]`),
   Minus-Leiter thermisch (`I_B > I_z = 0,7 × Tabellenwert`). Betroffen im
   Referenzplan `acdc`: `e-auto-1…5` (152,06 A auf 70 mm² → I_z 120,4 A,
   maxFuse 100 A), `e-auto-8/9` (147,06 A). Die Kante trug die Information
   vorher gar nicht — und wo sie sie trug, las sie niemand (AUDIT ELE-009).

Begründung „bewusst besser, weil …“: Die Fixtures zeigen jetzt denselben
Sachstand, den die Oberfläche anzeigt (E1/E2/E9). Neu abgesichert durch
`scripts/goldenmaster/electricalPlausibility.test.ts` — es prüft über allen
sechs Plänen, dass (a) keine Kante unmarkiert über ihrer design-Belastbarkeit
liegt, (b) kein Marker ohne Grenzverletzung gesetzt ist, (c) automatisch
gewählte Sicherungen Last und Leiter koordinieren (I_B ≤ I_n ≤ FUSE_MAP[cs])
und (d) keine Pipeline AC-Schutzorgan-Daten erfindet. Der Test wäre gegen die
dritte Fassung rot gewesen: genau das war der Befund.

### 2026-09-25 — Fünfte Fassung: Kanten-Herkunft als Datenfeld, Nutzerdaten ohne Whitelist (AUDIT D1/D2)

`npm run goldenmaster:capture` — alle sechs Referenzpläne neu erfasst. Der Diff
gegenüber der vierten Fassung ist **rein additiv**: 60× `"autoWired": true`
(Auto-Kanten) und 19× `"autoWired": false` (Nutzerkanten). Ids, Geometrie,
Routing, Ströme, Spannungsfall und SVGs sind byte-identisch; der
`routing`-Block und die Metriken des Vergleichs blieben unberührt.

Zwei Befunde, eine Ursache — die Kante wurde beim AutoWire-Lauf **neu
aufgebaut** statt durchgereicht:

1. **D1 (Datenverlust).** `performAutoWiring` erzeugte die `data` jeder
   Nutzerkante aus einer Whitelist von vier Feldern (`length`, `crossSection`,
   `fuseSize`, `edgeDomain`). Alles andere verschwand bei _jedem_ Klick auf
   „Automatisch verbinden" — darunter die vom Nutzer eingetragenen
   Datenblattwerte `fuseType`, `fuseOffset`, `fuseBreakingCapacity` und
   `acProtection` sowie die Marker `dropWarning`/`fuseWarning`. Neu:
   `data: { ...e.data }` (Durchreichen), nur `length` wird wie bisher
   nachgeschätzt. `applyFuseTypes` respektiert vorhandene Angaben weiterhin
   (es überspringt Kanten mit `fuseType`/`fuseBreakingCapacity`), die
   Datenblattwerte des Nutzers schlagen also nach wie vor die Automatik.
2. **D2 (Identität über einen String).** Ob eine Kante „Auto" oder „Nutzer"
   war, entschied `id.startsWith('e-auto-')`. Eine Nutzerkante mit einer
   zufällig so beginnenden Id (Import, Hand-Edit, Fremd-Tool) wurde gelöscht
   und durch zwei Auto-Kanten ersetzt. Neu: `data.autoWired: boolean` ist die
   Autorität — gesetzt vom Schreibpfad (`store/slices/graphSlice.ts`,
   `autoWired: false`), von `addDcEdge`/`addAcEdge` (`true`) und von
   `performAutoWiring` auf jeder überlebenden Nutzerkante. Der Präfix-Vergleich
   bleibt als ausdrücklich kommentierter Migrations-Fallback in
   `isAutoWiredEdge` (`lib/autoWire/primitives.ts`) und greift **nur**, solange
   das Flag fehlt — also genau für Pläne, die vor dieser Fassung gespeichert
   wurden. Ohne ihn würden alte Auto-Kanten zu Nutzerkanten und als Doppelte
   stehen bleiben.

Begründung „bewusst besser, weil …": Die Fixtures dokumentieren jetzt die
Herkunft jeder Kante als Datenfeld, statt sie aus einem Id-Präfix raten zu
lassen — derselbe Sachstand, den die Oberfläche und der Persistenzvertrag
brauchen. Abgesichert durch `lib/autoWire.test.ts` →
„Persistenzvertrag Nutzerkante (AUDIT D1/D2)": Key-Mengen-Vergleich vor/nach
`performAutoWiring`, Erhalt der Datenblattwerte, Überleben einer Nutzerkante
mit Auto-Id, plus **zwei Positivkontrollen** (Querschnitt wird weiterhin
nachdimensioniert; echte Auto-Kanten früherer Läufe werden weiterhin ersetzt —
Idempotenz).

### 2026-09-25 — Sechste Fassung: Einheiten, Speicherversagen, Längenherkunft, Abschaltvermögen (AUDIT S1/D3/L1/N1/N3/T7)

Sechs Befunde aus dem Dritt-Audit zu PR #451. Gemeinsames Muster: eine Zahl
oder ein Zustand wurde **behauptet**, wo das Modell ihn nicht belegen konnte —
und die Stelle, die es hätte wissen müssen, schwieg.

1. **S1 (Einheitslücke Temperaturkoeffizient).** Das Feld war mit „%/K"
   beschriftet und schrieb den Wert unverändert nach `node.data.tempCoefficient`,
   während `lib/solar.ts` mit einem **Bruch** rechnete (Default −0,0035). Ein
   22-V-Panel mit eingetragenen −0,35 ergab Faktor 16,75 und damit 368,5 V
   Kalt-Voc statt 25,5 V — Faktor 14,5 auf die Prüfung des MPPT-Eingangsfensters.
   Neu: `solarTempCoefficientPerKelvin()` normalisiert an einer Stelle
   (|Wert| ≥ 0,05 ⇒ Prozentangabe ⇒ /100), die UI zeigt %/K und schreibt den
   Bruch, `lib/solar.ts` und `lib/nodeSchema.ts` nennen den Bruch als
   kanonische Speichereinheit. Zweitbefund derselben Zeile: bei +60 °C wurde der
   Korrekturfaktor negativ und `Math.pow` warf einen **RangeError** in der
   Live-Validierung. `solarColdVocOf` gibt jetzt `null` zurück, und
   `stringColdVocOf` unterscheidet zwei Ursachen mit je einem eigenen Flag:
   `missingVoc` (kein Datenblattwert) und `uncomputableVoc` (Wert da, aber
   Koeffizient unsinnig) — die Live-Validierung meldet beides getrennt
   (`ELE-007-voc-missing-data` Info, `ELE-007-voc-uncomputable` Warnung).
2. **D3 (Speicherversagen ohne Zeugen).** `flush()` schrieb alle Schlüssel in
   einem `try` — ein `QuotaExceededError` beim ersten Schlüssel warf den Timer
   um, die übrigen Werte blieben ungeschrieben, und die UI zeigte weiter einen
   gespeicherten Plan. Neu: try/catch **je Schlüssel**, fehlgeschlagene Werte
   bleiben in `pending` und werden beim nächsten Tick erneut versucht,
   `visibilitychange → hidden` flushet (letzter sicherer Zeitpunkt mobil), und
   ein Modul-Signal (`getSaveFailure`/`subscribeSaveFailure`, bewusst NICHT im
   persistierten Store) trägt den Zustand über `useSaveFailure()` in einen
   `role="alert"`-Banner im `FlowCanvas`. Die Meldung dedupliziert nach
   Schlüssel+Text und erlischt, sobald wieder geschrieben werden kann.
3. **L1 (erfundene Längen in der Stückliste).** `edgeLengthM` nahm den
   eingetragenen Wert und fragte nie nach der Route. AutoWire trägt als Länge
   die **Luftlinie** aus der Knotengeometrie ein, der Router kennt den
   Verlegeweg: im Referenzplan `camper` standen 22,10 m eingetragen gegen
   38,05 m geroutet — Faktor 1,72. Neu: `edgeLengthOf()` liefert Länge **und
   Quelle** (`stored`/`routed`/`fallback`); liegen beide Quellen vor, zählt die
   größere (Material wird zu kurz bestellt, nicht zu lang), und eine Abweichung
   über 10 % wird im Dialog benannt — ebenso jede Platzhalterlänge als das, was
   sie ist: erfunden. Die Annahmen reisen im kopierten JSON mit.
4. **N1 (unerreichbare Abschaltvermögens-Prüfung).** `I_p = U0/Zs` war durch
   `UPSTREAM_IMPEDANCE_ASSUMPTION_OHM = 0,8` bei ≈ 0,29 kA gedeckelt; die UI
   bietet 6 und 10 kA an — der Vergleich `I_p > Icn` konnte für kein real
   erfasstes Gerät kippen. Neu, zweigeteilt: (a) `supplyProspectiveIkA`, ein
   angegebener/gemessener Kurzschlussstrom der Einspeisung (Feld am
   Landstrom-Knoten, optional und löschbar), schlägt beide Annahmen und macht
   die Prüfung scharf — bei I_k = 6 kA fällt ein 4,5-kA-Gerät durch;
   (b) `UPSTREAM_IMPEDANCE_MIN_OHM = 0,15` als Niederimpedanz-Grenze derselben
   Einspeisung. Reicht Icn nur für den hochohmigen Fall, trägt das Verdikt
   `limitation: 'breaking-capacity-reach'` und sagt die Grenze im Klartext —
   vorher stand dort ein `ok-with-assumption` ohne Hinweis (Nebenbefund des
   Audits). Die Abschalt**bedingung** (Zs·Ia ≤ U0) rechnet unverändert gegen
   0,8 Ω: kein Zweckwechsel der Annahme.
5. **N3 (Doku-Zahl gegen eigenes Gate).** AGENTS.md §3.8 versprach für
   `npm run perf:edge-routing` „Median ≤ 16 ms" — derselbe Befehl fährt zwei
   Gates: Render-Pfad ≤ 16 ms (gemessen ≈ 3,3 ms) und Live-Pfad
   (`routeAllCables`) mit einem **Ratchet** von 60 ms (gemessen ≈ 40 ms).
   Die Dokumentation beschreibt jetzt beide Grenzen und sagt, warum die zweite
   ein Ratchet ist und wer es nach unten zieht.
6. **T7 (stiller Trigger-Rot).** `deploy.yml` trägt unter `on.push.branches`
   eine handgeschriebene Liste (GitHub Actions wertet dort keine Ausdrücke aus),
   die Jobs prüfen dagegen `github.event.repository.default_branch`. Wird der
   Default-Branch umbenannt, triggert der Workflow **gar nicht mehr**: kein
   Fehlschlag, keine Meldung, nur kein Deploy. Neu:
   `scripts/ci/verifyDeployTrigger.ts` (npm `ci:verify-deploy-trigger`) läuft
   als Schritt im Quality Gate und vergleicht Liste gegen den tatsächlichen
   Default-Branch; bei Abweichung, Wildcards, leerer Liste oder unlesbarer
   Trigger-Sektion scheitert es mit Handlungsanweisung. Ohne Repo-Kontext
   (lokal) prüft es nur die Form — und sagt das, statt still durchzuwinken.

Begründung „bewusst besser, weil …": Jede der sechs Stellen nennt jetzt ihre
Quelle oder ihre Grenze. Die Tests pinnen die Nähte, an denen die Befunde
saßen, nicht die Symptome: `lib/solar.test.ts` + `components/inspector/NodeInspectors.test.tsx`
(S1: Anzeige %/K ↔ Bruch ↔ Kalt-Voc, Ende-zu-Ende 25,465 V statt 368,5 V),
`store/storage.test.ts` + `components/planner/hooks/useSaveFailure.test.tsx`
(D3: Retry nach Quota, ein kaputter Schlüssel blockiert die anderen nicht,
Signal → React-Update), `components/planner/BOMModal.test.tsx` (L1: größere
Länge gewinnt, Widerspruch benannt, Platzhalter als erfunden gekennzeichnet,
Route ohne Eintrag ist keine Annahme), `lib/acProtection.test.ts` (N1: zweiter
Term, Reichweitengrenze, I_k-Angabe macht 4,5 kA zum Fail, unsinnige Angaben
fallen auf die Annahme zurück), `components/ui/ValidatingInput.test.tsx`
(optionales Feld bleibt löschbar — der Sync-Effekt holte den geleerten Wert
sonst zurück), `scripts/ci/verifyDeployTrigger.test.ts` + `scripts/ci/workflows.test.ts`
(T7: Wächterlogik und seine Verankerung im Gate).

Kein Golden-Master-Recapture nötig: Ids, Geometrie, Routing, Ströme,
Spannungsfall und SVGs bleiben unberührt (BOM und AC-Bewertung sind keine
Teile der erfassten Plan-Dateien).

### 2026-09-26 — Siebte Fassung: Lint-Gate mit Typinformation + react-hooks v7 (AUDIT T1)

Das Gate nannte sich „Industriestandard" (AGENTS.md M6-1), lief aber **ohne
Typinformation**: `tseslint.configs.recommended` sieht weder ein `any`, das über
eine Assertion hereinkommt, noch ein verworfenes Promise, noch den Vergleich
unvergleichbarer Typen. Die Konfiguration trug diese Entscheidung sogar als
Kommentar („bewusst keine type-checked Rule-Sets … für die Team-Latenz zu
teuer") — unbelegt. Dazu: ARCH-001 (Schichtgrenze `lib/**`) existierte nur als
Test, der Determinismus-Anspruch aus AGENTS.md §3.6 war gar nicht erzwingbar,
und react-hooks lief in der Fassung von zwei Regeln.

Neu: `recommendedTypeChecked` + ProjectService, `no-restricted-imports` und
`no-restricted-syntax` für die beiden Hausregeln, react-hooks v7
(`configs.flat['recommended-latest']`).

1. **Messung statt Behauptung.** Gleiche Maschine, gleicher Baum: 8 s ohne
   Typinformation, ~30 s mit. Im CI unkritisch (das Quality Gate läuft dort
   ohnehin Minuten), lokal über den Watch-Modus tragbar. Der Preis eines
   nicht-typbewussten Gates ist höher als seine Laufzeit: `no-floating-promises`
   findet im Static Export unsichtbar abgebrochene Speicher-/Clipboard-Vorgänge,
   `no-unsafe-*` findet `any`, das über eine DOM-Grenze hereinkommt — beides
   Klassen, die `tsc` per Design nicht meldet und die Tests nur zufällig sehen.
2. **252 Befunde auf dem Vorher-Stand** (reproduzierbar: Worktree auf
   `8bbdde9` + diese Konfiguration; 52 Dateien, alles Errors):

   | Befunde | Regel                             |
   | ------: | :-------------------------------- |
   |      68 | `no-unsafe-member-access`         |
   |      52 | `no-unsafe-assignment`            |
   |      33 | `no-base-to-string`               |
   |      20 | `no-unsafe-call`                  |
   |      16 | `no-unsafe-return`                |
   |      15 | `no-unsafe-argument`              |
   |      14 | `restrict-template-expressions`   |
   |       9 | `react-hooks/set-state-in-effect` |
   |       8 | `no-misused-promises`             |
   |       5 | `no-floating-promises`            |
   |       4 | `require-await`                   |
   |       3 | `no-duplicate-type-constituents`  |
   |       3 | `unbound-method`                  |
   |       2 | `react-hooks/immutability`        |

3. **144 real behoben, 108 dokumentiert aufgeschoben.** Die 108 sitzen in vier
   Dateien Werft-Altbestand (`app/api/chat/route.ts` + `route.test.ts`,
   `lib/db.test.ts`, `components/Chat.test.tsx`), deren gemeinsame Ursache
   `any` in den AI-SDK-Mocks ist. Sie tragen einen Disable-Header, der Ursache,
   Geltungsbereich und FOLLOW-UP nennt; `--fix` hat die Header auf genau die
   verletzten `no-unsafe-*`-Regeln gestutzt (fünf überflüssige Einträge weg).
   Die abgeleiteten Regeln einzeln zu verbieten, ohne die Ursache zu beheben,
   hätte 100+ Einzel-Disables erzeugt — der Block ist die Grenze des
   aufgeschobenen Bereichs, nicht seine Auflösung.
4. **`lib/safeText.ts`: eine Stelle, an der Modellwerte zu Text werden.** Die
   33 `no-base-to-string`- und 14 `restrict-template-expressions`-Befunde kamen
   aus Warnmeldungen, Sortierschlüsseln, Cache-Signaturen und AutoWire-Ids, die
   per Template-Literal aus `data?: Record<string, unknown>` (React-Flow-Sicht:
   `{}`) gebaut wurden — ein Objekt wird dort stillschweigend zu
   `[object Object]`, und zwar genau in den Meldungen, die der Nutzer lesen
   soll. `safeText` ist **join-kompatibel** (`true` → `'true'`, `NaN` → `'NaN'`,
   `null`/`undefined` → Fallback): `store/slices/graphInternals.ts` baut aus
   denselben Werten Cache-Signaturen, jede andere Stringifizierung hätte
   bestehende Caches invalidiert — ein Verhaltensunterschied, den niemand
   bestellt hat. Der Beweis steht im Golden Master: 13 Referenzpläne,
   byte-identisch, **ohne** Neuerfassung. `nodeLabelOf` (Anzeigename) trennt
   ausdrücklich zwischen Nutzertext und Signaturschlüssel: Letzterer darf nicht
   auf den Knotentyp ausweichen, weil er zwischen Läufen stabil bleiben muss.
   Die Live-Validierung hat daneben eigene Anzeige-Helfer (`displayText`,
   `nodeLabel`, `nodeField`) mit Anzeige-Konvention (`ja`/`nein`,
   nicht-endliche Zahlen → Fallback) — zwei Verträge, zwei Funktionen;
   `diagnosticText` (Diagnose ungültiger Eingaben) ist identisch und liegt
   deshalb nur noch einmal in `lib/safeText.ts`.
5. **Promises: `void` mit Begründung statt stiller Verwurf.** `FlowCanvas`
   hatte 4 `no-floating-promises` und 3 `no-misused-promises` — React Flow gibt
   für `fitView`/`setCenter`/`setViewport` Promises zurück, die als
   Event-Handler-Rückgabe „misused" sind. Eine Viewport-Animation ist
   fire-and-forget: nichts nachzuholen, kein Nutzerfehler zu melden. `void`
   markiert die Absicht, ein `.catch` hätte einen Fehlerpfad erfunden.
   `graphSlice.onCustomDrop` war der inhaltlich schwerste Befund:
   `event as CustomEvent` ist `CustomEvent<any>`, Typ/Label/Watts liefen
   ungeprüft in `addNode`. Neu wird die Detail-Form an der DOM-Grenze geprüft;
   ein Drop ohne verwertbaren Typ legt keinen Knoten an (wie `onDrop`).
6. **`no-unnecessary-type-assertion` bleibt AUS — mit belegtem Fehlalarm.**
   `screen.getByLabelText(/x/i) as HTMLInputElement` meldet die Regel als
   „ändert den Typ nicht", `tsc` bricht ohne den Cast mit TS2339 ab
   (`Property 'value' does not exist on type 'HTMLElement'`). Ursache ist die
   generische Signatur `getByLabelText<T extends HTMLElement = HTMLElement>`:
   typescript-eslint sieht vor und nach der Assertion denselben Typ, `tsc`
   nicht. Nachgewiesen an `app/tools/heizung/page.test.tsx` plus Minimal-Repro
   (ein Import, ein Cast, ein `.value`-Zugriff). Ein `--fix` dieser Regel
   löscht **notwendige** Casts und macht beide Typecheck-Profile rot
   (24 Stellen). Ein Gate, das nötige Casts entfernt, ist schlechter als keines
   — `tsc` bleibt hier autoritativ, und `no-explicit-any` (hart, M6-1) deckt
   dieselbe Fehlerklasse an der Wurzel ab. Es ist die einzige Regel des Sets,
   die ausgeschaltet ist; die Begründung steht in `eslint.config.mjs`.
7. **Hausregeln als Lint-Regeln.** ARCH-001 (ADR 0008): `lib/**` darf nicht aus
   `components/`, `store/`, `app/`, `benchmarks/` importieren — bisher nur
   `scripts/architecture/libBoundary.test.ts`, der einen Verstoß erst **nach**
   dem Commit sieht; als Lint-Regel schlägt er beim Schreiben fehl. Testdateien
   sind ausgenommen (Harness-Nutznießer dürfen beide Seiten ziehen) — dieselbe
   Ausnahme, dieselbe Begründung wie im Test. AGENTS.md §3.6: kein
   `Math.random` in `lib/routing/**` (Invariante I-Determinismus; Zufall macht
   die byte-exakten Golden-Master wertlos). Der Riegel gilt dem Router, nicht
   dem Repo: `lib/id.ts` behält seinen dokumentierten Zufalls-Fallback für Ids.
8. **react-hooks v7: 12 Befunde, alle behoben — keine davon mit Disable.**
   Zwei Hinweise zur Konfiguration: Es muss
   `reactHooks.configs.flat['recommended-latest']` sein; die Variante ohne
   `.flat` ist das alte eslintrc-Format (`plugins: ['react-hooks']`) und lässt
   ESLint 10 beim Laden der Flat Config hart abbrechen, nicht warnen. Und das
   Set ist nicht kostenlos: 2× `immutability` (`BOMModal`: die
   `useState`-Deklarationen für `copied`/`copyError` standen **unter** dem
   Effekt, der sie schreibt — Reihenfolge getauscht, sonst nichts) und
   10× `set-state-in-effect`, durchweg die Klasse „lokaler State folgt einem
   Prop oder abgeleiteten Wert".
   Umgestellt auf das offizielle Muster: Vergleichszustand + **bedingtes**
   `setState` während des Renders — ein Commit statt zwei, und der
   Zwischenzustand (erst Prop-alt gerendert, dann korrigiert) verschwindet:

   | Stelle                               | Auslöser                                          | Folge                                                         |
   | :----------------------------------- | :------------------------------------------------ | :------------------------------------------------------------ |
   | `app/tools/dach/page.tsx`            | `placementCount`                                  | Onboarding schließt                                           |
   | `components/Inspector.tsx`           | neuer `node`                                      | Label übernehmen                                              |
   | `components/planner/ExpertPanel.tsx` | `currentKnowledge`                                | `expandedTip` auf 0                                           |
   | `hooks/useLongPressNodeDrag.ts`      | `!enabled`                                        | Node entsperren (Effekt hängt weiterhin nur die Listener aus) |
   | `ui/CanvasDisplayOptions.tsx`        | `!compact`                                        | Popover zu                                                    |
   | `ui/WarningCenter.tsx`               | keine Warnungen                                   | Popover zu                                                    |
   | `ui/ValidatingInput.tsx`             | value/localValue/error/allowEmpty/clearedOptional | Anzeige nachziehen, Marke löschen                             |
   | `ui/ValidatingNumberInput.tsx`       | value/isFocused                                   | Anzeige nachziehen (nicht beim Tippen)                        |

   Zwei Sonderfälle mit eigener Begründung:
   `components/planner/hooks/usePlannerTheme.ts` liest die Media-Query jetzt
   über `useSyncExternalStore` — die Quelle ist objektiv extern
   (`MediaQueryList`), `getSnapshot` liefert `mql.matches`, `subscribe` hängt
   den change-Listener an. Der „Initial sync (SSR/hydration safety)"-Effekt und
   damit der zweite Render-Durchlauf fallen weg, der Server-Snapshot bleibt
   `false` (unverändert hell).
   Bei `ValidatingInput`/`ValidatingNumberInput` trägt der Vergleichszustand
   **alle** alten Effekt-Abhängigkeiten, nicht nur `value`. Nur auf `value` zu
   keyen hätte das Verhalten geändert, wenn die Eltern den Prop nicht
   zurückspielen — genau der Fall, für den die sechste Fassung die Marke
   `clearedOptional` eingeführt hat („optionales Feld bleibt löschbar",
   `components/ui/ValidatingInput.test.tsx`). Auch die Reihenfolge der beiden
   alten Effekte ist erhalten: erst Anzeige aus dem Prop nachziehen, dann die
   Marke löschen.

9. **Test-Helfer statt `any`-Matchern.** `expect.stringContaining` und
   `expect.closeTo` sind in den Vitest-4-Typings `any` — jede Verwendung war
   ein `no-unsafe-assignment`. `test-helpers/matchers.ts` legt
   `textContaining`/`closeTo` als typisierte Wrapper darüber (ein Ort, ein
   Cast), `test-helpers/reactflowMocks.ts` bekam `MockBaseEdgeProps`. Dazu:
   typisierte `matchMedia`-Stubs, `vi.spyOn` statt ungebundener
   Methodenreferenzen (`unbound-method`), gebundenes `crypto.randomUUID`,
   `void act(...)` statt verworfener Promises.

Begründung „bewusst besser, weil …": Ein Gate, das seine eigene Behauptung
nicht prüft, ist teurer als keines — es erzeugt Vertrauen, das der Baum nicht
einlöst. Die 144 behobenen Befunde sind keine Stilfragen: `[object Object]` in
einer Warnmeldung, ein ungeprüftes `CustomEvent<any>` im Drop-Pfad, verworfene
Promises im Static Export und zehn Stellen, die bei jeder Prop-Änderung zweimal
renderten, sind Sachfehler, die ohne Typinformation unsichtbar bleiben. Die
einzige ausgeschaltete Regel ist mit Repro belegt und begründet, die einzigen
Disables sind vier Dateien Altbestand mit Ursache und FOLLOW-UP im Header.

Nachweis: `npx eslint .` → **0 Errors / 0 Warnings** (inkl. react-hooks v7);
`tsc -p tsconfig.typecheck.json` und `tsc -p tsconfig.tests.json` clean;
`npx prettier --check .` clean; `npx vitest run` → 159 Dateien / 2230 Tests;
`npm run test:goldenmaster` → 13 Pläne byte-identisch **ohne** Neuerfassung
(`safeText` ist join-kompatibel, die Render-Zeit-Abgleiche ändern keinen
Commit-Inhalt); `npm run test:regression` → 50 Tests.

### 2026-09-26 — Achte Fassung: Verbindungen, Domänen, Zahlen-Eingabe, Impressum (AUDIT V1/N2/S2/S4, A2)

Die restlichen Punkte des Dritt-Audits zu PR #451. Umgesetzt wurden sie in
diesem Branch **vor** T1 (siebte Fassung); das Ledger zählt die Reihenfolge der
Dokumentation, nicht die der Commits. Gemeinsames Muster der ersten vier: eine
Regel behauptete Strenge, während ihr Default „ja" sagte.

1. **V1 — Verbindungsregeln waren fail-open.** `isValidConnection` erlaubte
   alles, was keine der wenigen expliziten Negativregeln traf. Fünf messbare
   Folgen, alle durchgewinkt: Dachfenster → Batterie, unbekannter/fehlender
   Bauteiltyp → Batterie, Verbraucher → Batterie im fremden Modus,
   Batterie ‖ Batterie anderer Chemie, Self-Loop (Quelle = Ziel). Die Ursache
   war strukturell: Ein unbekannter Knoten lieferte über
   `getHandleDomain(undefined, …)` den Default `DC_12V` — „konservativ" heißt an
   dieser Stelle „dieselbe Domäne wie fast alles andere", die Domänen-Trennung
   konnte also nur greifen, wenn **beide** Endpunkte bekannt waren. Neu ist die
   Reihenfolge umgedreht: erst die Existenzfragen (zwei verschiedene, bekannte,
   im aktiven Modus verbindbare Endpunkte), dann die fachlichen Negativregeln —
   der Default ist NEIN. Deny-by-default braucht eine Liste dessen, was der
   Planer kennt; die liegt in `lib/domain/connectionPolicy.ts` und **nicht** in
   `components/registry/builtinComponents.ts`, weil `lib/` nach ARCH-001 nicht
   von `components/` abhängen darf. `connectionPolicy.test.ts` vergleicht die
   Tabelle in beide Richtungen gegen die Registry und gegen die deklarierten
   Node-Typen der App — eine dritte Kopie kann so nicht unbemerkt entstehen.
   Bewusst **erlaubt** bleibt `consumer → battery` gleichpolig: Das Modell kennt
   auf DC-Handles keine Quell-/Senken-Semantik, AutoWire erzeugt selbst
   `Schiene → Verbraucher` (Plus) und `Verbraucher → Schiene` (Minus-Rückleiter),
   und ein Verbot bräuchte ein Rollenmodell je Bauteiltyp — eine eigene
   Entscheidung, keine Nebenwirkung dieser Härtung (im Code als Modellgrenze
   dokumentiert).
2. **N2 — `handleDomain` kannte die Domäne Solar nicht.** Der Rückgabetyp war
   `'DC_12V' | 'AC_230V'`, Solar-Knoten liefen als `DC_12V`, während
   `getEdgeDomain` dieselbe Kante als `'Solar'` einstufte — zwei Wahrheiten über
   dieselbe Kante (gemessen: `solar/plus/source → handle=DC_12V, edge=Solar`).
   Neu: `HandleDomainValue = 'DC_12V' | 'AC_230V' | 'Solar'`,
   `SOLAR_NODE_TYPES = ['solar', 'roofSolar']` als eine gemeinsame Liste, und
   dieselbe Vorrangfolge Solar → AC → DC wie in `getEdgeDomain`. Handle- und
   Kanten-Sicht widersprechen sich nicht mehr; die Polarität kommt aus der
   Rollen-Tabelle, nicht aus einem Namens-Präfix.
3. **S2 — die Zahlen-Eingabe las einen Präfix.** `parseFloat("2,5")` ergibt `2`
   (Dezimalkomma ignoriert), `parseFloat("2.5mm")` ergibt `2.5` (Einheit
   verschluckt). In beiden Fällen meldete das Feld einen gültigen Wert, der ein
   anderer war als der getippte — bei Leitungsquerschnitten und
   Sicherungsströmen eine Unterdimensionierung mit dem Anschein von Korrektheit.
   Neu: `parseDecimalString` (`lib/units.ts`) liefert nur dann eine Zahl, wenn
   der **gesamte** Text eine Zahl ist, sonst `null`; `parseFloat`-Verhalten ist
   dort ausdrücklich verboten und begründet. Akzeptiert werden Dezimalkomma und
   -punkt, Tausenderzeichen (Leer, geschützt, schmal), Unicode-Minus (U+2212)
   und Vorzeichen — alles echte Copy-Paste-Eingaben aus Tabellenkalkulationen,
   kein Müll. Abgelehnt: `""`, `"abc"`, `"2.5mm"`, `"1,2,3"`, `"1.23.456"`,
   `"--1"`. `parseQuantity` liest unbekannte Werte (Formular, geladenes JSON,
   `node.data`) ausschließlich darüber.
4. **S4 — Kürzung galt als Tatsache.** Ganzzahlige Felder prüften mit
   `parseInt`: `"2.5"` wurde zu `2` gekürzt und als gültig gemeldet. Neu:
   `Number.isInteger`-Prüfung mit eigener Meldung, und `INPUT_ERROR_MESSAGES`
   ist die **eine** Quelle für UI und Tests (`required`, `invalidNumber`,
   `integerRequired`) — vorher standen dieselben Sätze als Literale in beiden,
   und ein Test konnte die Anzeige nicht von der Logik unterscheiden.
5. **A2 — axe-Ausschluss des Canvas: beantwortet, nicht offen.** Der Befund
   lautete, das Barrierefreiheits-Gate klammere mit `.react-flow` ausgerechnet
   die komplexeste Oberfläche aus. Sachstand: `builder.exclude('.react-flow')`
   gilt nur für `/elektrik-planung/`, nur dem Editor-Canvas, und ist sowohl im
   Spec-Header als auch an der Stelle selbst begründet — React Flow ist eine
   Zeiger-/Tastatur-Anwendung (Pfeiltasten-Verschieben, Verbindungsmodus) und
   kein Dokumenten-Fließtext; Dokumentstruktur-Regeln (z. B. `region` je
   verschachteltem Node-Element) beschreiben dort nicht das Bedienmodell. Die
   restliche Planer-Shell bleibt vollständig im Gate, alle vier geprüften Seiten
   laufen mit `wcag2a/aa` + `wcag21a/aa` und scheitern an `critical`/`serious`.
   Das Bedienmodell des Canvas ist davon unabhängig getestet:
   `components/planner/FlowCanvas.test.tsx` (ARIA-Status `aria-pressed` an den
   Umschaltern, `aria-label` an den Zeiger-Zielen, Katalog-Eintrag per Tastatur
   **und** Tap) sowie `components/planner/utils/flowInteraction.test.ts`
   (Interaktionen, die eine Hardware-Tastatur voraussetzen, sind auf Touch
   abgeschaltet statt unerreichbar). Keine Code-Änderung in dieser Fassung.
   FOLLOW-UP, falls gewünscht: ein eigenes axe-Regelprofil für den Canvas —
   das wäre eine neue Prüfung, nicht die Reparatur eines Gate-Lochs.
6. **Impressum-Placeholder — ein Ort für die Angaben, ein Wächter im Deploy.**
   Die Seite stand seit dem Relaunch als Placeholder im Baum (`Werft —
Projekt-Placeholder`, `kontakt@example.org`, „Bitte hier eintragen"), und
   nichts hat es gemeldet — dabei wird sie öffentlich ausgeliefert (Static
   Export auf GitHub Pages), und eine unvollständige Anbieterkennzeichnung ist
   nach § 5 DDG abmahnfähig. Erfinden lassen sich die Angaben nicht (ein
   erfundener Betreiber wäre schlimmer als ein Platzhalter: rechtswidrig **und**
   plausibel). Neu, dreiteilig:
   - `lib/siteLegal.ts` — die fünf Pflichtangaben als Daten, mit
     `LEGAL_PLACEHOLDER`-Marke und `missingLegalFields()`/`isProviderComplete()`.
     Ein halb ausgefülltes Impressum zählt als unvollständig, weil es
     vollständig aussieht und niemand mehr nachsieht (dasselbe Muster wie
     `ok-with-assumption` ohne Hinweis, AUDIT N1).
   - `app/impressum/page.tsx` zeigt die echten Angaben, sobald sie da sind, und
     bis dahin **zeichenidentisch** die bisherigen Aufforderungstexte — dieser
     Zweig ist Teil der eingefrorenen Pixel-Baseline
     (`tests/e2e/visual.spec.ts-snapshots/route-impressum-{light,dark}.png`),
     ein Textwechsel dort verschiebt das visuelle Gate und braucht UI-Freigabe.
   - `scripts/ci/verifyLegalNotice.ts` (`npm run ci:verify-legal-notice`) nennt
     die offenen Felder mit Bezeichner, Grund und Ort und läuft als Schritt im
     **Deploy**-Workflow (`deploy.yml`, Job `build`, nach `npm ci`, vor dem
     Build) — Meldung im Log, als Run-Annotation (`::warning`) und in der
     Step-Summary. Bewusst nicht im Quality Gate: Ein Pull Request ist keine
     Veröffentlichung.
     Stufe per Env: `LEGAL_NOTICE_GATE=warn` (Default, Betreiber-Entscheidung
     2026-09-26) meldet und lässt den Deploy laufen, `LEGAL_NOTICE_GATE=block`
     stoppt ihn bei offenen Angaben; ein unbekannter Wert fällt auf `warn`
     zurück **und sagt das** (keine stille dritte Stufe). Die Umschaltung ist
     getestet, `warn` ist also eine eingestellte Stufe und kein zahnloser
     Hinweis. Folge für den Betrieb: Der Deploy läuft, die öffentliche Seite
     zeigt bis zum Eintragen der Angaben ihre Platzhalter-Texte — und jeder
     Deploy-Lauf schreibt die fehlenden Felder in seine Zusammenfassung.
     FOLLOW-UP: Die sichtbaren Zitate lauten noch § 5 TMG und § 55 Abs. 2 RStV —
     gültig sind § 5 DDG (seit 05/2024) und § 18 Abs. 2 MStV. Die Korrektur
     ändert den gerenderten Text und damit die Pixel-Baseline; sie gehört
     zusammen mit dem Eintragen der Angaben in einen freigegebenen UI-Schritt
     (`npx playwright test tests/e2e/visual.spec.ts --update-snapshots`).

Begründung „bewusst besser, weil …": Vier der sechs Punkte waren dieselbe
Fehlerklasse wie die übrigen Audit-Befunde — eine Prüfung, die im Zweifel für
die Eingabe entscheidet (fail-open bei Verbindungen, Präfix-Lesen bei Zahlen,
Kürzen statt Ablehnen, Platzhalter ohne Meldung). Ein Planungswerkzeug, das
falsche Verbindungen erlaubt und „2.5mm" als 2,5 A liest, erzeugt keine
sichtbaren Fehler, sondern plausible falsche Pläne. Der Wächter fürs Impressum
ist deshalb im Deploy und nicht im Quality Gate verankert, weil nur dort aus dem
Mangel ein Rechtsrisiko wird — und weil ein Gate, das die Entwicklung blockiert,
abgeschaltet wird statt benutzt zu werden. Die Stufe des Impressum-Wächters ist
`warn` statt `block` — ebenfalls eine Betreiber-Entscheidung: Die fünf Angaben
kann nur er liefern, und ein Block würde die gesamte Veröffentlichung für ein
Dokument stoppen, das er selbst nachtragen muss. Sichtbar bleibt der Mangel
trotzdem an der Stelle, an der er zum Rechtsrisiko wird (Deploy-Run), und
`LEGAL_NOTICE_GATE=block` ist eine getestete Env-Variable entfernt.

Nachweis: `lib/connectionRules.test.ts` (V1: Self-Loop, unbekannter Typ,
Dachfenster → Batterie, fehlende Endpunkte, falscher Modus, Chemie-Parität zu
AUTO-003, Plus-Schiene ↔ Minus-Schiene, Polarität aus der Rollen-Tabelle) und
`lib/domain/connectionPolicy.test.ts` (Tabelle gegen Registry **und** gegen die
deklarierten Node-Typen, beide Richtungen), `lib/domain/handleDomains.test.ts`
(N2), `lib/units.test.ts` (S2/S4: locale-tolerant, aber streng — ganze
Eingabe oder `null`) und `components/ui/ValidatingInput.test.tsx` (S4: Kürzung
ist keine Tatsache; optionales Feld bleibt löschbar), `lib/siteLegal.test.ts` +
`scripts/ci/verifyLegalNotice.test.ts` (Prüflogik, Stufen-Umschaltung
`warn`/`block` inkl. unbekanntem Wert **und** Verankerung im Deploy-Workflow,
einschließlich der begründeten Abwesenheit im Quality Gate) +
`app/impressum/page.test.tsx` (beide Anzeige-Zweige, keine Marke im gerenderten
Text). **Hinweis zur Auslieferung (2026-09-26).** Zwei Änderungen dieses Branches
liegen als Patch bei (`workflow-changes.patch`) und sind im gepushten Baum
bewusst **nicht** enthalten: die Workflow-Schritte selbst
(`.github/workflows/quality.yml` für den Deploy-Trigger-Wächter, AUDIT T7, und
`.github/workflows/deploy.yml` für den Impressum-Wächter), ihre 1:1-Spiegelung
in `docs/ci/workflows/` und die beiden Wiring-Tests
(`scripts/ci/deployTriggerWiring.test.ts`, `scripts/ci/legalNoticeWiring.test.ts`).
Grund: Die GitHub-App des Agenten darf ohne `workflows`-Berechtigung keine
Workflow-Dateien pushen (`remote rejected`). Wäre nur ein Teil gepusht worden,
hätte die Spiegelungsprüfung (`scripts/ci/workflows.test.ts`) oder die
Wiring-Tests rot gestanden. Beide Wächter-Skripte selbst sind im Baum,
getestet und lokal lauffähig (`npm run ci:verify-deploy-trigger`,
`npm run ci:verify-legal-notice`); sie sind bis zum Anwenden des Patches nur
nicht im CI verdrahtet. `git apply workflow-changes.patch` stellt den
vollständigen Zustand her — Workflow, Spiegelung und Wiring-Tests zusammen,
der Baum ist davor und danach grün.

Gate (`npm run check` vollständig, plus Build): `npx eslint .` 0 Errors /
0 Warnings, beide `tsc`-Profile, `prettier --check`, `npx vitest run` →
162 Testdateien / 2249 Tests, Coverage-Schwelle `lib/**` gehalten
(Zeilen 98,3 %, Zweige 91,6 %, Funktionen 98,5 %, Statements 96,6 %; die neuen
Module `lib/siteLegal.ts`, `lib/safeText.ts`, `lib/domain/connectionPolicy.ts`
je 100 %), Golden Master 13 byte-identisch ohne Neuerfassung, Regression 50,
`npm run build` → 13 statische Seiten, `/impressum/` im gebauten HTML
unverändert und ohne Platzhalter-Marke.

### 2026-09-26 — Neunte Fassung: Darstellungs-Knoten sind kein Routing-Input (Bug „0 ↔ 20 Zwänge“)

Der Planer zeigte ein pendelndes Routing-Badge („Routing verifiziert“ ↔
„Routing: 20 Zwänge nicht erreicht“) und sichtbar neu verlegte Kabel. Kein
Timer, kein periodisches Auto-Wire — die Ursache lag in der Verbindung aus
React Flow, Node-Darstellung und Live-Router. Zwei Fehler griffen ineinander:

1. **Der Hauptstromkreis-Rahmen lief im Router mit.** `withBackboneGroup()`
   erzeugt einen Knoten `type: 'backboneGroup'` mit dem Kommentar
   „presentation-only“ — er landete aber als Prop in `<ReactFlow>`, damit in
   React Flows `nodeLookup`, und `CableRouteSync` las `[...nodeLookup.values()]`
   ungefiltert. Der Rahmen war damit Hindernis (`routeAllCables`) **und**
   Prüfgegenstand (`validateFinalRouting`). Er umschließt die Kern-Bauteile:
   Jede Leitung, die ein Kern-Bauteil verlässt, schneidet seinen Rand und
   zählte als I1 — obwohl kein Kabel durch ein Bauteil läuft. Das waren die 20.
2. **Seine Geometrie hing an der DOM-Messung.** React Flow 12 übernimmt einen
   Knoten nur bei **identischem** Objekt unverändert (`adoptUserNodes`,
   `checkEquality`); sonst baut es den internen Knoten neu auf und setzt
   `measured` auf den Wert des neuen Objekts — `undefined`, weil der Rahmen nie
   in den Planner-Store zurückgeschrieben wird. Der ResizeObserver maß danach
   erneut. 844 × 392 und der 192 × 120-Fallback sind zwei Hindernisbilder und
   damit zwei Validierungs-Reports: das sichtbare 0 ↔ 20. Dasselbe Muster traf
   auf Touch-Geräten **alle** Knoten, weil `interactiveNodes` bei jedem
   Store-Schreibvorgang neue Objekte erzeugte (`{ ...node, className }` bzw.
   `dragHandle`).

Behoben (ADR 0022, Rule P in `docs/ai/ARCHITECTURE-RULES.md`):

- **Grenze statt Konvention:** `components/edges/utils/routableNodes.ts`
  (`isPresentationOnlyNode` / `routableNodes` / `collectRoutableNodes`). Der
  Rahmen trägt `data.presentationOnly === true` **und** seinen UI-Typ, damit
  auch gespeicherte Pläne ohne Marker geschützt sind.
- **Filterung an der Grenze, nicht an der Aufrufstelle:** `routeAllCables`
  filtert seinen Eingang selbst, `computeCableRouteFinalValidation` ebenfalls;
  `CableRouteSync` filtert zusätzlich die Layout-Signatur (eine Änderung, die
  den Router nicht betrifft, darf keinen Lauf auslösen). `collidingNodeIds`
  nutzt jetzt dieselbe Grenze statt einer zweiten Kopie des Typs.
- **Identitätsstabilität als Vertrag:** `withBackboneGroup` liefert für
  unveränderte Kern-Geometrie dasselbe Rahmen-Objekt (Geometrie-Key-Cache) und
  trägt zusätzlich `width`/`height` — seine Box hängt nicht mehr an einer
  DOM-Messung. Die Interaktions-Flags (`planner-node-collision`,
  `node-drag-armed`, `dragHandle`) laufen über
  `components/planner/utils/nodeInteractionState.ts` (WeakMap-Cache): gleicher
  Basis-Knoten plus gleiche Flags ⇒ dasselbe Objekt.
- **Diagnose zuschaltbar:** `components/edges/utils/routingDebug.ts` schreibt
  pro Lauf Anzahl gerouteter/übersprungener Knoten plus die Änderung gegenüber
  dem vorherigen Lauf (`id x,y:B×H → x,y:B×H`, `—` = nicht gemessen). Aktiv mit
  `NEXT_PUBLIC_ROUTING_DEBUG=1` oder `globalThis.__PLANNER_ROUTING_DEBUG__ = true`;
  standardmäßig aus (Konsole bleibt still, `console.warn` als erlaubter Kanal).
- `nodeGeometry.ts` bekam `nodeGeometrySnapshot()` — die Diagnose liest
  Messwerte damit weiterhin ausschließlich an der Messgrenze
  (`app/handleGeometry.test.ts` verbietet Direktzugriffe).

Bewusst **nicht** angefasst: `performAutoWiring` (nachweislich nicht die
periodische Ursache) und der Routing-Algorithmus selbst. Der Perf-Ratchet
bleibt bei 60 ms (gemessen 41,7 ms, unverändert zum Stand davor); die
Golden-Master-Pläne und die Regressions-SVGs sind byte-identisch, der
`routing:audit` bleibt bei I1–I7 = 0 / fallback 0.

Nachweis: `components/edges/utils/routableNodes.test.ts` (Grenze, Identität,
`data.presentationOnly` nur bei `true`), `routeAll.test.ts` (derselbe Plan
routet mit und ohne Rahmen **identisch**; ein echtes Bauteil an derselben
Stelle ändert die Routen — Kontrollprobe), `cableRouteStore.test.ts` (der
Rahmen erzeugt keine I1-Verletzung und keine Signaturänderung; dieselbe Box als
Bauteil schon), `components/planner/utils/backboneGroup.test.ts` (gleiche
Geometrie ⇒ dasselbe Objekt), `nodeInteractionState.test.ts` (Flags erzeugen
höchstens eine Variante je Basis-Knoten), `routingDebug.test.ts` (Format inkl.
Erkennung „gemessen ⇄ nicht gemessen“, `app/handleGeometry.test.ts` weiter grün.

Gate (`npm run check` + Build): `npx eslint .` 0 Errors / 0 Warnings, beide
`tsc`-Profile, `prettier --check`, `npx vitest run` → 165 Testdateien /
2279 Tests, Golden Master 13 byte-identisch ohne Neuerfassung, Regression 50,
`npx tsx scripts/routing/audit.ts` I1–I7 = 0 / fallback 0,
`npm run perf:edge-routing` Live-Pfad 41,7 ms (≤ 60 ms).

### 2026-09-26 — Zehnte Fassung: Identität statt Neubau im Change-Pfad (Rule Q/R)

Nach der neunten Fassung blieb die Frage, **warum** der Rahmen überhaupt in zwei
Hindernisbildern existieren konnte. Die Antwort ist eine Eigenschaft des
Change-Pfads, nicht des Routers — und sie betrifft den ganzen Graphen:

1. **No-Op-Changes erzeugten neuen Zustand.** `applyNodeChanges`/
   `applyEdgeChanges` geben **immer** ein neues Array zurück, auch bei
   Änderungslisten ohne Treffer. Real gemessen: React Flow meldet über seinen
   ResizeObserver `dimensions`-Changes für **jeden** gemounteten Knoten — auch
   für den Darstellungs-Rahmen, den der Planner-Store nicht kennt. Die Liste
   lief durch `onNodesChange`, fand kein Element und wurde verworfen; übrig
   blieb eine neue Array-Referenz. Folge: jeder
   `usePlannerStore((s) => s.nodes)`-Konsument rendert (u. a. jede `CableEdge`),
   die identitätsgebundenen Caches (`getDerivedSystemState`, `getObstacleMap`,
   `CROSSING_BASE_CACHE`, Routing-Nachbarschaft) bauen sich neu auf, React Flow
   adoptiert die Nodes erneut. Nebenbei flackerte der Speicher-Indikator, weil
   er an genau diesen vier Array-Referenzen hängt.
2. **Anzeige-Transformationen bauten alle Elemente neu.** `focusHighlight`
   (Hover/Drag), `circuitTrace` (Strompfad) und `domainFilter` (Domänen-Filter)
   erzeugten per `{ ...node, className }` für **jedes** Element ein neues
   Objekt — bei jedem Render, und der Strompfad hängt an den Store-Arrays, also
   auch während eines Drags in jedem Frame. React Flow übernimmt einen Knoten
   nur bei **identischem** Objekt unverändert (`adoptUserNodes`,
   `checkEquality`); jede Kopie führt zum Neuaufbau **und zur Neuvermessung**.
   `circuitTrace` war zudem nicht idempotent: `[className, flag].join(' ')`
   hängte die Marke bei jedem Durchlauf erneut an (`… dim dim dim`).
3. **Messwerte wanderten in die Persistenz.** `partialize` schrieb `nodes` samt
   `measured`/`width`/`height`; `migratePlannerPersisted` nahm sie beim Laden
   zurück. Ein gespeicherter Messwert behauptet in der nächsten Sitzung eine
   Größe, die nie gemessen wurde: `fitView`/`translateExtent` starten mit dem
   alten Kasten, und bis der ResizeObserver korrigiert, routet der A*-Pass um
   eine Box, die es so nicht mehr gibt — dieselbe Fehlerklasse wie der Rahmen,
   der als „nicht gemessen" zwischen zwei Hindernisbildern pendelte.

Behoben:

- **Change-Handler schreiben nur bei Wirkung** (`store/slices/graphSlice.ts`,
  Helfer `sameElements`/`affectsStructure` in `store/slices/graphInternals.ts`):
  `if (!affectsStructure(changes) && sameElements(prev, next)) return state`.
  zustand 5 überspringt die Benachrichtigung, wenn der Zustand identisch ist —
  das ist der einzige vollständige No-Op. `add`/`remove` bleiben immer
  strukturell (ein `remove` für eine unbekannte ID räumt weiterhin verwaiste
  Kanten auf und schreibt History).
- **Darstellungs-Marken identitätsstabil und idempotent:**
  `components/planner/utils/classFlags.ts` (`hasClassFlag`, `addClassFlag`,
  `withClassFlag`) ist jetzt die eine Quelle für alle drei Transformationen
  (Fokus, Strompfad, Domänen-Filter) — Wortvergleich statt Substring, Marke
  genau einmal, sonst **dasselbe Objekt**.
- **Messwerte sind kein Planinhalt** (Rule R):
  `stripNodeMeasurement` in `store/slices/persistence.ts` entfernt
  `measured`/`width`/`height` beim Speichern **und** beim Laden
  (Copy-on-write, dieselbe Referenz wenn nichts zu entfernen ist);
  `initialWidth`/`initialHeight` bleiben, sie sind eine Nutzerangabe. Der
  Darstellungs-Rahmen ist davon nicht betroffen: er **berechnet** seine Box aus
  der Kern-Geometrie (`backboneGroup.ts`, Geometrie-Key-Cache) und trägt sie als
  `width`/`height` — genau deshalb darf er nicht von einer Messung abhängen.
  ⚠ `store/slices/persistence.ts` steht in `AGENTS.md` §6 unter „DO NOT TOUCH
  (nur mit Tests + expliziter Review)" — die Änderung ist testgedeckt
  (4 neue Tests) und hier begründet; sie braucht die explizite Review.

Bewusst **nicht** geändert: keine `useEffect`-Schleife und kein
`useMemo`/`useCallback`-Fehlgebrauch gefunden (die Kandidaten
`useViewportHelper`, `FlowCanvas`-Memos, `markErrorEdgesZIndex` geben bereits
stabile Referenzen zurück bzw. sind korrekt abhängig). `useReactFlow().setNodes`
/`setEdges` ruft der Planer nirgends auf; `'replace'`-Changes entstehen
ausschließlich in React Flows eigener Queue (`getElementsDiffChanges`) und
laufen durch denselben Handler. Kein sichtbares Verhalten ändert sich: gleiche
Klassen, gleiche Reihenfolge, gleiche Geometrie.

Nachweis (Rule Q/R): `store/slices/changeNoise.test.ts` (6 Tests: unbekannte
`dimensions`/`select`-IDs lassen Store-Objekt und Arrays identisch — auch für
Wasser; eine echte Messung schreibt `measured` **und** `width`/`height` und
lässt Geschwister identisch; `remove` für unbekannte ID bleibt strukturell und
schreibt History), `persistence.test.ts` (4 neue Tests „Messwerte sind kein
Planinhalt": Speichern, Laden aus Altbestand, `initialWidth` bleibt,
Wasser-Graph), `components/planner/utils/classFlags.test.ts` (4 Tests),
`focusHighlight.test.ts`, `circuitTrace.test.ts` (Identität + Idempotenz),
`domainFilter`-Suite weiter grün.

Gate: `npx vitest run` → 167 Testdateien / 2297 Tests, beide `tsc`-Profile,
`eslint`, `prettier`, Golden Master 13 byte-identisch, Regression 50,
`routing:audit` I1–I7 = 0 / fallback 0, `perf:edge-routing` 41,7 ms (≤ 60 ms).

### 2026-09-26 — Elfte Fassung: Auch Aktions-Pfade schreiben nur mit Wirkung (Rule Q, Nachtrag)

Der Sweep über alle Stellen, die Knoten-/Kantenobjekte neu bauen, fand drei
weitere Fälle derselben Fehlerklasse — diesmal in **Aktionen**, nicht in
Change-Handlern:

1. **`focusElement` („Beheben“ aus der Warn-Zentrale)** markierte jedes Element
   per `map((e) => ({ ...e, selected: … }))` neu. Ein Klick auf „Beheben“
   erzeugte damit für **alle** Knoten und Kanten neue Objekte; React Flow
   adoptierte und maß neu, die Layout-Signatur folgte mit einem weiteren
   Routing-Lauf. Zusätzlich galt `undefined !== false` als Änderung: Elemente
   ohne `selected`-Feld bekamen selbst dann ein neues Objekt, wenn gar keine
   Marke gesetzt war. Neu: `withSelection()` (fehlendes `selected` zählt als
   „nicht markiert“; gleiche Marke ⇒ dasselbe Objekt) und `keepIfSame()` für die
   unbeteiligten Listen; ist schon alles wie gewünscht (z. B. wiederholtes
   „Beheben“ an derselben Leitung), bleibt der Zustand unberührt.
2. **`deleteSelected` ohne Auswahl** schrieb einen Zustand samt **Undo-Schritt**
   für eine Löschung, die nie stattgefunden hat — der Nutzer drückt danach
   „Rückgängig“ und es passiert nichts. Jetzt: früher Ausstieg, wenn weder
   Knoten noch Kanten markiert sind.
3. **id-adressierte Daten-Aktionen** (`updateNodeData`, `handleChangeLength`,
   `-FuseSize`, `-FuseOffset`, `-FuseType`, `-AcProtection`) bauen ihre Listen
   über `map`/`filter`. Findet keine ID, entstand ein inhaltlich identisches
   Array — plus Snapshot. Neu: `withHistoryIfChanged` (`graphInternals.ts`)
   vergleicht den Patch elementweise per Identität und läuft nur bei echter
   Änderung in den normalen Pfad (Snapshot, `canUndo`). Der Validierungs-Zweig,
   der bei ungültigen Eingaben schon die **alte** Liste zurückgibt
   (AUDIT ELE-004/DOM-001/002), erzeugt damit ebenfalls keinen Phantom-Schritt
   mehr.

Nachweis (`store/slices/changeNoise.test.ts`, jetzt 15 Tests): wiederholtes
„Beheben“ desselben Knotens/der Leitung ⇒ Zustandsobjekt identisch; Fokus
markiert nur den Ziel-Knoten (unbeteiligte Knoten, Wasser-Graph und Kanten
bleiben dieselben Objekte); fremde Marke wird entfernt, ohne die übrigen
Elemente zu ersetzen; `deleteSelected`/`updateNodeData`/`handleChangeLength`
ohne Wirkung ⇒ Zustand identisch **und** `historyPast` unverändert; zwei
Kontrollproben (bekannte ID schreibt weiterhin mit Undo-Schritt; Löschen mit
Auswahl bleibt strukturell). Der Startzustand der Suite setzt jetzt auch
`selectedNodes`/`selectedEdges` zurück — vorher trug ein Test die Marke des
vorherigen weiter.

Gate: `npx vitest run` → 167 Testdateien / 2306 Tests, `npm run check` grün
(lint, prettier, beide `tsc`-Profile, Coverage).

### 2026-09-26 — Auto-Edge-Identität und Routing-Trace-Artefakte

AutoWire vergibt neue Auto-Edge-IDs in festen Verdrahtungsphasen und mit einer
kanonischen top-down/left-right/ID-Sortierung der jeweils beteiligten Node-
Kategorien. Damit hängt die Zuordnung `ID → Verbindung` nicht mehr von der
Node-Array-Reihenfolge ab. Beim erneuten Wiring werden IDs über Quelle, Ziel,
Handles und elektrische Domäne auf dieselbe Verbindung zurückgeführt;
Nutzer-IDs und historische Auto-IDs sind für neue Vergaben reserviert. Eine
Regressionsprobe vergleicht die vollständige Auto-Edge-ID-Zuordnung nach
Node-Permutation, prüft Übernahme einer bestehenden ID und einen weiteren
idempotenten Auto-Wire-Lauf. Golden-Master-Aufnahme wurde über alle sechs Pläne
ausgeführt; `knownPlans/` blieb byte-identisch, also keine Snapshot-Umschreibung.
Der Dependency-Audit fand zunächst eine High- und vier Moderate-Meldungen in
`browserslist`/`baseline-browser-mapping` und Vitest. Die kompatiblen
Lockfile-Versionen wurden auf gepatchte Releases gehoben; `npm audit` meldet
nun null Schwachstellen.

`tests/e2e/routing-stability.spec.ts` hängt den vollständigen strukturierten
Routing-Ringpuffer samt Teststatus in einem `finally` als JSON-Attachment an.
Auf Wunsch des Nutzers bleiben die CI-Workflow-Dateien in diesem PR unverändert;
der bestehende Quality-Workflow lädt `playwright-report` und `test-results`
weiterhin nur bei Fehlschlag hoch. Das Attachment wird daher nicht als
Erfolgsartefakt aufbewahrt.

Nachweis: `lib/autoWire.test.ts` (ID→Verbindung unter Node-Permutationen,
Erhalt alter ID, Wiederholung, Nutzer-ID-Kollision), Golden Master 13 Tests,
`npm run routing:audit` (simple/camper/solar/inverter/acdc/complex: I1–I7 je 0,
`determ=true`), `npm run check`, `npm run build` und
`npm run perf:edge-routing` (Live-Pfad Median 47,57 ms, p90 56,08 ms,
Ratchet 60 ms: OK; ADR-Ziel 16 ms bleibt nicht erreicht).

**Runtime-Grenze (Stand dieses Eintrags):** Der Playwright-E2E-Test konnte lokal
nicht im Browser laufen, weil der Chromium-Download mit `ECONNRESET` scheiterte.
Der Eintrag vom 27.09.2026 unten aktualisiert den inzwischen reproduzierten
H-Cluster-Befund, die absichtlich erneuerten Routing-Baselines und den aktuellen
E2E-/CI-Artefakt-Status.

### 2026-09-27 — H-Cluster-Reflow, Baseline-Refresh und Abschluss-Audit

**Korrektur/Ergänzung zum Eintrag vom 26.09.:** Die damalige Aussage, `knownPlans/`
sei nach der Golden-Master-Aufnahme byte-identisch geblieben, galt nur für den
Zwischenstand. Nach Prüfung der resultierenden Routen wurden die geänderten
Routen nun bewusst eingefroren: `knownPlans/{simple,camper,inverter,acdc,complex}.json`
sowie Regressionen p02, p04 und p13. Die Golden-Master- und
Regressionstests vergleichen wieder exakt gegen diese geprüften Fixtures.

**H-Cluster-Ursache und Fix:** Nudge weist Lanes deterministisch, aber greedily
Pfad für Pfad zu. Im reproduzierten Vier-Kanten-Cluster (e-auto-4 bis e-auto-7)
wurde e-auto-6 in der ersten Runde geprüft, solange e-auto-4 noch auf y=536
lag. Dadurch hätte die sichere Kandidatenlane y=536 vorübergehend eine
zusätzliche Überdeckung erzeugt. Die alternativen Kandidaten waren nicht
zulässig: y=520 überdeckte e-auto-5, y=552 kreuzte die noch nicht verschobene
Route, y=568 verletzte die Mindest-Stub-Länge und y=504 traf das reale Hindernis
x=700..720 / y=500..514. Nachdem e-auto-4 später auf y=552 verschoben war,
war y=536 für e-auto-6 sicher (keine zusätzliche Überdeckung, orthogonal,
Stub-konform, hindernisfrei), wurde aber in derselben greedy Runde nicht erneut
geprüft. Eine zweite, strikt begrenzte Reflow-Runde bewertet Kandidaten gegen
die bereits aktualisierten Routen; sie verschiebt e-auto-6 reproduzierbar auf
y=536. Das neue Regressionstestszenario prüft alle vier Routen gegen denselben
Hinderniskörper sowie feste Endpunkte, Orthogonalität und Mindest-Stubs.

Der Cluster wird **nicht als starre Gruppe translatiert**: Handles bleiben an
Ort und Stelle; jedes Innenstück wird individuell auf eine sichere Lane
reflowed. In der geprüften Geometrie liegen die vier langen Runs danach auf
Y=552 (e-auto-4), 520 (e-auto-5) und 536 (e-auto-6/e-auto-7); die letzten
beiden Teilstücke sind benachbart und überdecken sich nicht.

**Geprüfte Routing-Baselines (Länge / Knicke / Kreuzungen, vorher → jetzt):**

| Plan     |            Vorher |            Jetzt |
| -------- | ----------------: | ---------------: |
| simple   |       unverändert |      unverändert |
| camper   |  3804.8 / 32 / 10 | 3709.2 / 30 / 10 |
| solar    |       unverändert |      unverändert |
| inverter |     3888 / 22 / 4 |  3880.8 / 22 / 4 |
| acdc     |  5770.4 / 30 / 14 | 5710.4 / 30 / 10 |
| complex  | 10908.8 / 60 / 54 | 8601.6 / 54 / 52 |

Regression p02: Länge 7609.33→7252, Knicke 42→34, Kreuzungen 5 unverändert;
p04: Länge 2656→2648, Knicke 14 unverändert, Kreuzungen 4→2; p13 unverändert
bei Länge 3324, 16 Knicken und 0 Kreuzungen. Alle drei haben null
Clearance-Verletzungen.

**Nachweise:** `npm run check` erfolgreich (168 Testdateien / 2335 Tests,
ESLint, Prettier, beide TypeScript-Profile und Coverage); `npm run test:goldenmaster`
13/13, `npm run test:regression` 50/50, `npm run routing:audit` über alle sechs
Pläne ohne I1–I7-, harte, Orthogonalitäts-, Überlappungs- oder Fallback-Verletzung
und mit `determ=true`; `npm audit` ohne Schwachstellen. Golden Master und
Regression wurden nach Sichtung der Metriken bewusst aktualisiert.

**Performance (frischer Lauf):** Das alte Render-Gate N=36/E=134 liegt bei
Median 2.50 ms / p90 2.74 ms (16-ms-Budget: OK). Der echte `routeAllCables`-
Pfad liegt bei Median 51.74 ms / p90 69.92 ms; das 60-ms-Ratchet prüft den
Median und besteht, das ADR-Ziel von 16 ms bleibt verfehlt. Scaling: Kette
N=500/E=499 173.7 ms; planweite Spannkanten N=500/E=250 3321.6 ms
(Median 3174.9, Maximum 3388.8), jeweils null Fallback-Routen. Der lange
Spannkantenfall bleibt ein deutlich langsamer synthetischer Worst Case und ist
als Restrisiko dokumentiert.

**E2E-Status — supersedes den Runtime-Hinweis oben:** Der aktuelle Static Export
wurde mit `npm run build` erfolgreich erzeugt. Ein echter Playwright-Lauf ist
weiterhin nicht erfolgt: `npx playwright install chromium` scheitert beim
Chromium-CDN mit `ECONNRESET`, und es ist kein System-Chromium vorhanden. Der
E2E-Test hängt den Routing-Trace als JSON an; die Workflow-Dateien bleiben auf
Wunsch unverändert, sodass das bestehende CI-Artefakt weiterhin nur bei
Fehlschlag hochgeladen wird. Ein erfolgreicher CI-Artefakt-Upload ist damit
außerhalb dieses PR-Scopes. Die Nudge-Ursache ist inzwischen durch den
Vier-Routen-Test und den Test mit gemessener React-Flow-Geometrie reproduziert;
`complex` ist nicht mehr die einzige Probe.

### 2026-09-27 — Zwölfte Fassung: Prüfbericht-Meldungen ohne Widersprüche (UX-001-Nacharbeit)

Ein Nutzer schickte den Text der Warn-Zentrale und sieben Screenshots. Kein
Rechenfehler, aber vier Stellen, an denen die App sich selbst widersprach oder
etwas versprach, das es nicht gibt. Alle vier sind behoben, jede mit Test.

1. **Doppelte/erfremdete Einheiten.** `measuredValue` trägt die Einheit längst
   selbst („306 A“, „≈ 0,83 kA“, „70 mm²“), `unit` wiederholte sie — auf dem
   Bildschirm stand **„Ist: 306 A A“**. Der AC-Rumpf setzte `unit: 'Ω'` für
   _alle_ DOM-001-Befunde und hängte Ohm an einen Textwert: „Ist: LS C, 6 kA
   (Annahme) **Ω**“. Ebenso „Ist: maxPvVoltage fehlt **V**“, „2 × ohne Angabe
   **V**“, „kein FI **mA**“. Jetzt: `unit` nur bei echten Größen (AC-Familie
   bekommt Ω nur an den Zs-Befunden, kA am Reichweiten-Hinweis, sonst `''`), und
   die Anzeige hängt die Einheit nur an nackte Zahlen (neuer Export
   `valueWithUnit`).
2. **Falscher Lösungshinweis.** `nextStep()` prüfte
   `startsWith('solar-voc-window')` — das trifft auch
   `solar-voc-window-unknown-<id>`. Die Warnung „maximale PV-Eingangsspannung
   nicht eingetragen“ bekam damit die Anleitung „weniger Panels in Serie“.
   Reihenfolge ist jetzt Semantik (UNKNOWN zuerst) und für
   `thermal-overload`, `fuse-not-possible`, `cross-section-undersized`,
   `drop-not-solvable`, `solar-voc-uncomputable` und die beiden
   AC-Datenlücken gibt es eigene Hinweise.
3. **Empfehlung außerhalb der Normreihe.** Die thermische Überlast empfahl „den
   nächsten Normquerschnitt über 70 mm²“ — `VDE_SIZES` endet bei 70 mm²
   (Iz_design 120,4 A), die Stufe existiert im Modell nicht (dieselbe
   Ehrlichkeit, die schon `fuse-not-possible` hatte: Last aufteilen,
   parallellegen, 24/48 V). Gleiches im `drop-not-solvable`-Text.
4. **Zwei Zahlen, beide „kritisch“ genannt.** Das Abzeichen zeigte
   `warnings.length` mit dem Wort der schwersten Stufe („18 Kritisch“), während
   die Leiste darunter „14 kritische Probleme offen“ meldete. Jetzt nennt es die
   kritische Zahl vorn und die Gesamtzahl dahinter („14 von 18 kritisch“), und
   nur wenn nichts kritisch ist, steht dort die Gesamtzahl mit der Schwere-
   Wortwahl der schwersten Stufe; der `aria-label` trägt beide Zahlen.
   Dazu die Folge-Zeile: Datenlücken meldeten „Folge: Reichweite, Ladezeit oder
   Leistung können schlechter sein als erwartet“ (Kategorie `estimation`) — bei
   „AC-Schutzorgan ohne Datenblatt“ oder „MPPT-Eingangsspannung fehlt“ ist die
   zutreffende Folge „ungeprüft“ (`isUnverifiedFinding`, benannte Liste statt
   `missing`-Heuristik, damit „Sicherung fehlt“ weiter die Sicherheitsfolge hat).
5. **Chip-Widerspruch auf derselben Leitung.** Auf einer 70-mm²-Leitung mit
   100-A-Sicherung stand „Max: 100A“ neben dem Chip „Sicherung zu klein!“ —
   ohne Zahlen nicht von einem Widerspruch zu unterscheiden. Der Chip nennt
   jetzt beide Werte: „Sicherung zu klein (100A < 306A Last)!“.

6. **Handlungsanweisung ohne Handlung.** Das Routing-Badge riet im
   Schlechtfall: „Bitte Leitungen umlegen bzw. Abstände vergrößern.“ Seit
   ADR 0014 werden Kabel ausschließlich automatisch verlegt — es gibt keinen
   Griff, mit dem man eine Trasse von Hand verschiebt (im FlowCanvas ist nur
   `edgesFocusable` gesetzt, kein `onEdgeUpdate`/`reconnect`). Die erste
   Hälfte des Satzes war also nicht befolgbar. Der Hinweis nennt jetzt den
   echten Hebel: Bauteile mit mehr Abstand zueinander verschieben, danach
   läuft das Routing erneut. Die Zahl selbst („n Zwänge nicht erreicht“ =
   I1+I2+I3 aus `validateFinalRouting`) bleibt unverändert ehrlich; sie ist
   weiterhin eine Messung des letzten Laufs, keine Schätzung.

Bewusst **nicht** angefasst: das Strommodell. `calculateEdgeCurrent` schätzt die
Last auf Verteil-Leitungen weiterhin konservativ über die Plansumme (Fallback 6),
weil eine topologische Lastzuordnung das Strommodell, die AutoWire-Dimensionierung
und damit alle sieben Golden-Master-Fixtures ändert — das ist ein eigener
Change mit Recapture, nicht ein Begleitschaden einer Textkorrektur. Das Szenario
ist reproduziert und festgeschrieben (`useLiveValidation.test.ts`, „Prüfbericht:
3000-W-Wechselrichter an 12 V“): 3000 W / 12,0 V / 0,85 ≈ 294 A plus ~12 A
DC-Last = 306 A auf dem Batterie-Hauptstrang, 70 mm² (120,4 A) ⇒ Kaskade aus
„thermisch überlastet“ und „keine Normsicherung“ — arithmetisch korrekt, und ab
jetzt ohne die vier Widersprüche oben.

Nachweis: `components/planner/ui/WarningCenter.test.tsx` (17 Tests:
Wert/Einheit inkl. „306 A A“-Regression, Abzeichen-Zahlen, `nextStep`-Zuordnung,
`consequence`-Zuordnung, `valueWithUnit`), `useLiveValidation.test.ts`
(55 Tests: Einheiten-Disziplin der AC-Familie, `mixed-voltage-unknown`,
`thermal-overload`-Text, Bericht-Szenario), `CableEdge.test.tsx` (24),
`RoutingStatusBadge.test.tsx` (4, inkl. „keine Handlung ohne Handlungsmöglichkeit“)
und `store/usePlannerStoreExtended.test.ts` unverändert grün.

Gate: `npx vitest run` → 167 Testdateien / 2332 Tests, `npm run typecheck`,
`npm run typecheck:tests`, `npx eslint .`, `npx prettier --check` grün. Golden
Master und Regression unberührt (keine Geometrie, keine Dimensionierung, keine
Fixture berührt). Die 6 zusätzlichen Tests (5 in `lib/autoWire.test.ts`, 1 in
`store/usePlannerStoreExtended.test.ts`) gehören zur dreizehnten Fassung.

### 2026-09-27 — Dreizehnte Fassung: Auto-Wire lässt Nutzereingaben an seinen Kanten stehen (AUDIT D3)

Der Nutzer meldete: „wenn ich bei den 5 meter 2 meter eingebe und dann auto wire
drücke springt er wieder auf 5 meter zurück“. Kein Anzeigefehler:
`performAutoWiring` ersetzt bei jedem Lauf **seine** Kanten (Idempotenz) und baute
sie dabei mit den festen Planungslängen aus `addDcEdge` neu auf (Batterie→Schiene
0,2 m, Panel→Regler 5 m, Verbraucher 3 m). Jede Eingabe im Leitungs-Inspektor war
damit Wegwerfarbeit.

Die Reparatur folgt dem bestehenden Besitz-Vertrag (AUDIT D1/D2) und dehnt ihn
auf die Auto-Kanten selbst aus: Deren **Nutzerangaben** werden über die
Verbindung geschlüsselt (`connectionKey`, nicht die bei jedem Lauf neu vergebene
ID) in den nächsten Lauf übernommen.

- `length` — Tatsache der Verkabelung (wie `watts` am Verbraucher); sie fließt in
  die Neuberechnung ein, statt sie einzufrieren (kürzere Leitung darf den
  Querschnitt senken, längere ihn heben).
- `fuseOffset`, `fuseType`, `fuseBreakingCapacity`, `acProtection` —
  Datenblattwerte des Schutzorgans, die `applyFuseTypes` ohnehin als
  Nutzerangabe respektiert.
- Querschnitt, Sicherungsgröße und die Warnmarker bleiben berechnet — sonst
  würde „Automatisch verbinden“ nichts mehr nachrechnen; die Gegenprobe
  („0,5 mm² wird hochdimensioniert“) steht im Test.

Der D2-Migrationstest für Altpläne prüft den unverwechselbaren Inhalt jetzt am
Querschnitt statt an der Länge: Die Länge ist ab dieser Fassung kein Beweis für
„nicht ersetzt“ mehr.

Nachweis: `lib/autoWire.test.ts` (90 Tests; +5: eingegebene Länge überlebt den
Lauf, Länge wirkt auf die Dimensionierung, Querschnitt wird weiter gerechnet,
Schutzorgan-Daten überleben, unveränderte Auto-Kante behält ihre 5 m),
`store/usePlannerStoreExtended.test.ts` (59 Tests; +1: UI-Pfad verdrahten →
`handleChangeLength` → verdrahten). Beide Tests fallen ohne die Übernahme (in
einer Sitzung gegengeprüft).

Gate: `npx vitest run` → 167 Testdateien / 2332 Tests, `npm run typecheck`,
`npm run typecheck:tests`, `npx eslint .`, `npx prettier --check` grün. Golden
Master unberührt (keine Geometrie, keine Dimensionierung, keine Fixture trägt
eine abweichende Nutzerlänge ein).

### 2026-09-27 — Vierzehnte Fassung: Platzierung — vier Befunde an einem Symptom (AUDIT D4)

Der Nutzer meldete: „Der Router ist nicht das Problem — die Platzierung ist es.",

mit vier belegten Ursachen. Alle vier sind im Code bestätigt und behoben; der
A*-Router selbst blieb unangetastet (`npm run routing:audit`: I1–I7 = 0,
Fallback 0, größter Umweg-Faktor 1,65, keine 180°-Wenden).

1. **AutoWire setzte sein Raster absolut am Canvas-Ursprung**
   (`lib/autoWire/placement.ts`). Die automatisch erzeugten Bauteile (Schienen,
   Sicherungskasten, Shunt) standen deshalb unabhängig davon, wo der Plan des
   Nutzers lag, bei (0,0) — die Kabel folgten der Platzierung quer über die
   Karte (Nutzer-Messung: 12.512 px statt 704 px auf derselben Anlage).
   `flowAnchor()` nimmt jetzt die linke obere Ecke der nicht verschobenen
   Bauteile als Bezug und rundet sie auf das **globale** Spalten-/Zeilenraster
   (288/192) ab — dadurch ist die Rasterlage unabhängig von der
   Planposition (Determinismus, ADR 0010), und Pläne nahe dem Ursprung
   behalten exakt die bisherige Platzierung.
2. **ELK bekam die Token-Defaults 120 × 80 statt der gemessenen Kartengrößen**
   und schrieb sie anschließend als `width`/`height` auf die Knoten zurück
   (`lib/planner/routingV2Adapter.ts`). Folge: Karten überlappten nach „Plan
   ordnen", und der Router bekam zu kleine Hindernisboxen (Leitungen durch
   Karten). Der Adapter liest jetzt `node.measured` (React Flow 12 hält dort
   die gemessene Größe) und schreibt **nur noch Positionen** zurück.
3. **ELK bekam keine Ports** (`lib/planner/layout-engine/`). `buildElkGraph`
   setzt `elk.portConstraints: 'FIXED_ORDER'` nur, wenn ein Knoten Ports
   mitbringt — ohne sie durfte ELK Karten so anordnen, dass Leitungen an der
   falschen Kartenseite ankommen. `ports.ts` liefert die Anschlussseiten je
   Bauteiltyp (Eingänge WEST, Ausgänge EAST, `plus` vor `minus`,
   Wechselrichter-`ac_in` NORTH) samt **graphweit eindeutigen** Port-IDs; der
   Vertrag (`LayoutPort`, `sourcePort`/`targetPort`) ist dokumentiert und die
   Registry-Parität getestet.
4. **„Aufräumen" ignorierte die Kanten** (`components/planner/utils/layout.ts`).
   Die Typ-Stapelung bleibt Basis, aber der Planer prüft jetzt drei Varianten
   (Stapelung, Barycenter-Ordnung, Barycenter + Spalten-Versatz) und wählt die
   mit der kürzesten Kabellänge (Proxymaß). Gleichstand behält die bisherige
   Ordnung — das Aufräumen wird also nie schlechter als vorher.

**Messungen** (über `scripts/goldenmaster/pipeline.ts`, echter Router; sechs
Referenzpläne, Summe):

| Größe                                      | vorher    | nachher             |
| ------------------------------------------ | --------- | ------------------- |
| Kabelweg, Plan am Ursprung                 | 30.269 px | 30.269 px           |
| Kabelweg, derselbe Plan bei (1200, 800)    | 88.693 px | 29.789 px           |
| Final-Invariante I1/I2/I3, Plan verschoben | 4         | 0                   |
| Kabellänge „Aufräumen" (Proxymaß)          | 56.988 px | 48.228 px (−15,4 %) |

Überlappungen: 0 vor und nach dem Aufräumen. Der Nutzer-Fall (Karten relativ
zueinander verschieben) verliert damit die Positionsabhängigkeit der
Kabellänge vollständig.

Nachweis: `lib/autoWire/placement.test.ts` (17 Tests; +2: Auto-Bauteile folgen
einer Planverschiebung, kein Auto-Bauteil landet fernab des Plans — beide
fallen mit dem Ursprungs-Anker), `lib/planner/routingV2Adapter.test.ts`
(6 Tests; gemessene Maße 192/132 werden durchgereicht, keine Größe
zurückgeschrieben, Anschlüsse mit Seiten und `FIXED_ORDER` im ELK-Graphen,
echtes elkjs akzeptiert die Port-Verweise), `lib/planner/layout-engine/ports.test.ts`
(6 Tests; Registry-Parität, Seiten-Konvention, Eindeutigkeit der Port-IDs,
echtes elkjs dockt die Landstromleitung an der OBEREN und die AC-Leitung an
der RECHTEN Kante des Wechselrichters an), `components/planner/utils/layout.test.ts`
(10 Tests; +3: Kanten verkürzen die Kabellänge, keine Überlappung,
Determinismus). Alle vier Gegenproben sind in der Sitzung gefahren: ohne Fix
fällt jeweils genau der neue Test.

Gate: `npx vitest run` → 168 Testdateien / 2346 Tests, `npm run typecheck`,
`npm run typecheck:tests`, `npx eslint .`, `npx prettier --check` grün.

**Golden Master und Regression bleiben unberührt — kein Recapture.** Der neue
Anker rundet auf das globale Raster; die sechs Referenzpläne liegen bei
x ≥ 80, y ≥ 60, ihr Anker ist also weiterhin (0,0) und die Platzierung
identisch. Geprüft mit `npm run test:goldenmaster` (13/13) und
`npm run test:regression` (50/50) — die eingefrorene Wahrheit (AGENTS.md §6,
`knownPlans/*`, `scripts/goldenmaster/snapshots/*`,
`scripts/regression/__snapshots__/*`) blieb damit unverändert; eine
Neuerfassung nach AGENTS.md §5 Nr. 6 war nicht nötig.

### 2026-09-27 — Fünfzehnte Fassung: ELK-Kartenabstand, Beschriftung, sichtbare Kabellänge (ADR 0023)

Der Nutzer hat die Analyse der Vierzehnten Fassung präzisiert und dazu eigene
Messungen vorgelegt. Zwei davon sind bestätigt und haben die Richtung bestimmt:

- **Nicht das Raster ist der Hebel für die Router-Invarianten.** Fünf
  translationsinvariante Platzierungsvarianten zerbrachen jeweils I2/I3/I6, und
  „schon eine reine X-Verschiebung des Rasters erzeugt 12-px-Segmente“. Das ist
  nachgemessen und reproduziert: `acdc` liefert bei Δ(8, 8) ein 12-px-Segment
  (I6 + I7). Entscheidend ist der **relative** Versatz zwischen Auto-Raster und
  Karten, nicht die absolute Phase — eine **reine Übersetzung** des fertigen
  Layouts (Nutzer- und Auto-Knoten gemeinsam) um (8, 8), (13, 0) und (1200, 800)
  lässt I1–I7 auf allen sechs Referenzplänen bei **0**. Der Flow-Anker der
  Vierzehnten Fassung bleibt deshalb, aber seine Wirkung ist jetzt vermessen und
  begrenzt: Er beseitigt an jeder geprüften Planposition die **harten**
  Überdeckungen (Σ(I1..I3) vorher 5/3/4/2 bei Δ(296,196)/(600,400)/(1200,800)/(2400,0)
  → **0**) und senkt den Kabelweg um bis zu 68 % (102.837 → 32.610 px); er macht
  die Platzierung **nicht** invarianter als das Raster erlaubt (Σ Qualitätsmeldungen
  I4–I7 25 → 24, in Einzelpositionen beidseitig).
- **Der Hebel ist die ELK-Fütterung.** Korrekt gefüttert ist ELK über 2–44 %
  kürzer (gleiche Metrik `routeAllCables`) — simple 2.697 → 2.520 px · camper
  3.805 → 3.734 · solar 3.200 → 2.496 · inverter 3.888 → 2.188 · acdc 5.770 →
  4.557 · complex 10.909 → 7.470 (Σ 30.269 → 22.965 px, −24 %).

Drei Lücken sind geschlossen, eine ist dokumentiert:

1. **ELK bekam für den Kartenabstand seinen Default (~10 px)** statt der
   Port-Freigabe (ROUTE-BUG-32 = `stubMin + laneGrid + cableClearance` = 52 px).
   Der Wert ist jetzt ein Token (`ROUTING_TOKENS.portFacingClearance`, ADR 0023),
   `PORT_FACING_CLEARANCE` liest ihn nur noch, und `generateElkLayoutOptions`
   setzt `spacing.nodeNode` sowie `spacing.nodeNodeBetweenLayers`. Gemessen über
   die sechs Referenzpläne (ELK-Platzierung + echter Router):

   | ELK-Abstand   | I1  | I2  | I3  | Σ   | Kabelweg  |
   | ------------- | --- | --- | --- | --- | --------- |
   | ELK-Default   | 3   | 21  | 17  | 41  | 18.431 px |
   | Port-Freigabe | 0   | 9   | 1   | 10  | 22.965 px |

   I1 fällt auf 0, I3 von 17 auf 1; der längere Weg ist der Preis dafür, dass
   zwischen zwei Karten überhaupt verlegt werden kann. Nachweis:
   `lib/planner/layout-engine/elkSpacing.test.ts` (echtes ELK, misst den
   Kartenabstand; Gegenprobe ohne Option: `Kartenabstand 20 px < Port-Freigabe
52 px`), `lib/routing/tokens.test.ts` (Token-Summe + Options-Generator).

2. **Die Kabelbeschriftung lag auf fremden Karten.** `edgeLabelNudge` trennt nur
   Labels desselben Kantenpaars; der Anker war der Trassenmittelpunkt. Gemessen
   über die sechs Referenzpläne: **17 Beschriftungen auf fremden Karten**. Neu:
   `labelAnchorClearOfNodes` sucht entlang der Leitung den nächstgelegenen freien
   Punkt (Label-Box 112 × 28 px); Ergebnis **0**. Bleibt keine freie Stelle, bleibt
   der Mittelpunkt — ein verdecktes Label ist besser als eines ohne Bezug.
   Nachweis: `components/edges/utils/routeAll.test.ts` (4 neue Tests, u. a. der
   Sechs-Plan-Lauf; Gegenprobe ohne den Fix: 17 Fundstellen).
3. **Die Kabellänge stand in keinem Bericht.** `routingQuality.ts` misst den
   Legacy-Router (LEGACY L-1), der Umweg-Faktor ist gegen die Platzierung blind —
   ein Plan mit 14.752 px Kabelweg blieb grün. Jetzt führt
   `npm run routing:audit` die Spalten `Kabelweg`/`laengste`, und
   `scripts/routing/cableLength.test.ts` hält die absolute Länge je Referenzplan
   als Ratchet plus die Positionsunabhängigkeit (±15 %; mit dem Flow-Anker
   Σ 29.789 px gegenüber 30.269 px am Ursprung, ohne ihn fällt der Test).

**Dokumentiert statt versteckt:** `ROUTE-006` (`docs/ai/KNOWN-PROBLEMS.md`) hält
die Restfehler fest — kurze Segmente bei verschobenen Plänen (keine Überdeckung)
und die 9 I2 + 1 I3 der ELK-Platzierung (Trassenüberdeckungen, überwiegend am
gemeinsamen Port). Nebenbei korrigiert: `ROUTING-CONTEXT.md` verwies für die
Domänen-Trennregeln auf ein nicht existierendes `ROUTE-005` — der Eintrag heißt
`ROUTE-003`.

Gate: `npx vitest run` → 170 Testdateien / 2359 Tests, `npm run typecheck`,
`npm run typecheck:tests`, `npx eslint .`, `npx prettier --check` grün.

**Golden Master und Regression bleiben unberührt — kein Recapture.** Der
Kartenabstand wirkt nur im ELK-Pfad („Plan ordnen"), die Beschriftung ist reine
Darstellung, und der Flow-Anker liefert am Ursprung exakt die eingefrorene
Platzierung (Anker (0,0) für alle sechs Pläne). Geprüft mit
`npm run test:goldenmaster` (13/13) und `npm run test:regression` (50/50).

### 2026-09-27 — Sechzehnte Fassung: Rollen-Schichten als ELK-Nebenbedingung + Kreuzungs-Ratchet (ADR 0024)

Der Nutzer hat die nächsten zwei Punkte priorisiert (P1): die fachliche
Rang-Logik als ELK-Nebenbedingung einspeisen und die Kreuzungszahl dauerhaft
begrenzen.

1. **Rollen-Schichten erreichen ELK (ADR 0024).** Die fünfstufige Rangfolge
   (Quelle → Wandler → Verteilung → Wechselrichter → Verbraucher) lebte nur im
   UI-Aufräumen; `ElkLayoutEngine` setzte alle Knoten auf `x = 0` und ließ ELK
   allein nach Kreuzungsminimum legen. Jetzt lebt die Rang-Tabelle in
   `lib/planner/layout-engine/ranks.ts` (das Aufräumen importiert sie — eine
   Wahrheit), `ElkPlan.ranked` wählt `generateElkRankedOptions`
   (`layering.strategy: INTERACTIVE`, `considerModelOrder.strategy:
PREFER_EDGES`) und `LAYOUT_TOKENS.rankSpacing` ist der Seed:
   `x = Rang × rankSpacing`. Gemessen über die sechs Referenzpläne
   (ELK-Platzierung → Produktiv-Router → Kreuzungen):

   | Optionen                                        | Σ Kreuzungen     |
   | ----------------------------------------------- | ---------------- |
   | ohne Rang-Seed (vorher)                         | 41               |
   | `interactive` mit `semiInteractive`             | 44               |
   | `interactive` ohne `semiInteractive`            | 47               |
   | layering INTERACTIVE + `PREFER_EDGES` (gewählt) | **36**           |
   | gewählt + `y`-Seed (Index bzw. Ist-Position)    | 36 (wirkungslos) |

   Im Produktivpfad (`applyAdvancedLayout` → `routeAllCables` → Kreuzungen)
   sinkt die Summe **42 → 34**: solar 3 → 0 · complex 17 → 11 · camper 6 → 4 ·
   acdc 8 → 6, dazu simple 4 → 5 und inverter 4 → 8. Die Summe sinkt deutlich,
   einzelne Pläne werden um wenige Kreuzungen schlechter — die Ratchet steht
   deshalb auf dem gemessenen Stand nach dieser Änderung (kein Wunschwert).
   `semiInteractive` bleibt aus, weil es die Reihenfolge innerhalb der Schicht
   einfriert und die Minimierung aufhebt (Σ 36 → 44, gemessen).

2. **Kreuzungen sind ab jetzt eine Grenze.** `npm run routing:audit` führt je
   Plan eine Ratchet (`CROSSING_RATCHET`, Stand der Messung: simple 2 · camper 5
   · solar 2 · inverter 2 · acdc 8 · complex 29); Überschreitung ⇒ Exit 1,
   Unterschreitung ⇒ Nachzieh-Hinweis. Die Audit-Zahlen selbst sind unverändert
   — sie messen den AutoWire-Pfad, der ELK-Pfad ist nicht Teil des Audits. Die
   Test-Ratchet für beide Router-Pässe existierte bereits
   (`lib/routing/invariants.test.ts`).

3. **Die Kabellänge ist messbar.** `npm run routing:audit` zeigt je Plan `Kabelweg` und
   `laengste` Leitung, `scripts/routing/cableLength.test.ts` hält die ABSOLUTE Länge je
   Referenzplan als Ratchet (plus Positionstest ±15 %; gegen die alte Platzierung fällt er).
   Vorher maß nur `routingQuality.ts` — und zwar den Legacy-Router, weshalb der Nutzerfall
   („alles grün bei 14.752 px“) durch jedes Gate fiel.

Nachweis: `lib/planner/layout-engine/rankLayers.test.ts` (4 Tests:
Rang-Tabelle, Einheit mit dem Aufräumen, x-Seed + Optionen im ELK-Graphen,
echtes ELK hält Quelle < Speicher < Wechselrichter < Verbraucher),
`lib/routing/tokens.test.ts` (+1: die gerankten Optionen enthalten
`INTERACTIVE`/`PREFER_EDGES`, aber kein `semiInteractive`).

**Nicht in dieser Scheibe (P2, bewusst offen):** die vollständige Anbindung
des Kostenmodells (`ROUTE-002`: `segmentExtraCost`/`preferredLaneBonus` haben
weiterhin nur Test-Konsumenten) und das Rest-I2 der ELK-Geometrie
(`ROUTE-006`, Zielbild `LaneRegistry`, `ROUTE-001`). Beide ändern die
Produktiv-Geometrie und damit die eingefrorene Wahrheit
(`knownPlans/*`, `scripts/regression/__snapshots__/*`) — das ist ein eigener,
einzeln begründeter Recapture-Schritt nach AGENTS.md §5 Nr. 6, kein Beifang.

Gate: `npx vitest run` → 171 Testdateien / 2364 Tests, `npm run typecheck`,
`npm run typecheck:tests`, `npx eslint .`, `npx prettier --check` grün.

**Golden Master und Regression bleiben unberührt — kein Recapture.** Der
Rang-Seed wirkt ausschließlich im ELK-Platzierungspfad; die Referenzpläne
laufen ohne ELK. Beide Suiten sind Teil des vollen Laufs
(`npm run test:goldenmaster` 13/13, `npm run test:regression` 50/50).

### 2026-09-27 — Siebzehnte Fassung: Kantenkosten kommen aus dem Kostenmodell (ROUTE-002, Teil 1)

Die beiden Nutzer-Prioritäten P1 (Rollen-Schichten, Kreuzungs-Ratchet) sind in
der Sechzehnten Fassung erledigt. In derselben Scheibe ist der erste Teil des
P2-Punkts `ROUTE-002` gefolgt: Der Produktivrouter optimiert „knick- und
kreuzungsarm“ — die Preise dafür standen aber als lokale Konstanten in
`components/edges/utils/pathfinding.ts` (`BEND_COST = 80`, `U_TURN_COST = 400`),
während nur die Kreuzung (`COST_WEIGHTS.crossing = 120`) aus dem generierten
Kostenmodell kam.

1. **Das Modell ist die Quelle.** `CostWeights` hat jetzt `bend` und `uTurn`,
   `COST_FACTORS` die Ableitungen `bendPerLaneGrid: 5` und
   `uTurnPerLaneGrid: 25`. `pathfinding.ts` liest sie:
   `BEND_COST = COST_WEIGHTS.bend`, `U_TURN_COST = COST_WEIGHTS.uTurn`. Die
   Werte sind **wertgleich** zu den bisherigen Hardcodes (5 × 16 = 80,
   25 × 16 = 400; die Kehre bleibt so teuer wie eine Clearance-Verletzung) —
   Golden Master und Regression bleiben deshalb unberührt, **kein Recapture**.
   Damit ist auch der ROUTE-004-Rest „`BEND_COST`/`U_TURN_COST` außerhalb der
   Tokens“ geschlossen; offen bleiben nur `MAX_EXPANSIONS` (Suchbudget) und
   `MAX_ACCEPTABLE_CROSSINGS` (Abbruchschwelle) — beides keine Preise.

2. **Die verbleibende Hälfte ist vermessen, nicht vergessen.** `segmentExtraCost`
   und `preferredLaneBonus` haben weiterhin keinen Produktiv-Konsumenten. Die
   Messung über die sechs Referenzpläne (Produktivpfad, geroutete Trassen,
   Paare **verschiedener** Kanten) zeigt, warum ein Anschließen kein Stecker
   ist:

   | Klasse                        | Paare | Bedeutung im Bestand                                   |
   | ----------------------------- | ----- | ------------------------------------------------------ |
   | `hard` (kollinear)            | 47    | **alle** Port-Bündel-Ausnahme (ADR 0009), echte I2 = 0 |
   | `weighted` (Touch/Clearance)  | 82    | Port-Nähe, kein Verstoß                                |
   | `nearby` (< Clearance + Lane) | 121   | gewollte Bündel-Lanes (16-px-Raster)                   |
   | `soft` (Kreuzung)             | 48    | exakt die Audit-Kreuzungen (2/5/2/2/8/29)              |

   Ein blindes `hard ⇒ Infinity` würde 47 legitime gemeinsame Stubs als
   unmöglich verwerfen; `nearbyLane` (16 px je Paar) würde gegen die bewusst
   gebündelten Trassen drücken. Vor dem Produktiv-Einsatz muss die
   Stub-Kenntnis des Nachbarn in das Modell (die Ausnahme lebt heute in
   `checkEdgeEdgeOverlaps`, `lib/routing/invariants.ts`), der Lane-Bonus
   braucht die LaneRegistry (`ROUTE-001`). Beides steht als Teil 2 in
   `KNOWN-PROBLEMS.md` (`ROUTE-002`) und ist bewusst **nicht** Teil dieser
   Scheibe: es ändert die Produktiv-Geometrie und braucht einen eigenen,
   einzeln begründeten Recapture-Schritt (AGENTS.md §5 Nr. 6).

Nachweis: `lib/routing/rules/costModel.test.ts` (20 Tests — u. a.
Faktor-Ableitung für `bend`/`uTurn`, Ordnung Kehre > Kreuzung > Biegung >
Nah-Lane und die Abgrenzung zur Port-Bündel-Ausnahme) und
`components/edges/utils/pathfinding.test.ts` (51 Tests — Sync von
`BEND_COST`/`U_TURN_COST` mit dem Modell).

Gate: `npx vitest run` → 171 Testdateien / 2369 Tests, `npm run typecheck`,
`npm run typecheck:tests`, `npx eslint .`, `npx prettier --check` grün.

### 2026-09-27 — Achtzehnte Fassung: Port-Bündel ist eine Regel für Modell, Invariante und Diagnose (ROUTE-002 Teil 2a, ADR 0025)

Der Auftrag „Stub-Kenntnis des Nachbarn ins Modell, Bonus erst mit der
LaneRegistry“ ist in zwei Teilen umgesetzt — und hat unterwegs einen
Widerspruch aufgedeckt, den der Nutzer in seiner Kritik vorweggenommen hatte
(„Meldungen, die einander widersprechen“).

1. **Die Ausnahme ist eine Regel, nicht drei.** Die Port-Bündel-Ausnahme
   (ADR 0009: der gemeinsame Stub zweier Leitungen an derselben
   Anschlussstelle ist erlaubt, solange die Überdeckung vollständig in den
   Stubs beider Kanten liegt) lebte als private Funktion in
   `lib/routing/invariants.ts` — und in einer **zweiten, abweichenden Fassung**
   im Diagnose-Skript (`stubMin`-Fenster um den Port). Folge: `routing:audit`
   meldete `ovl=3/1 · 7/3 · 2/2 · 1/3 · 3/7 · 6/9`, also 25 Überdeckungen
   „außerhalb des Ports“ — während I2 im selben Lauf **0** sagte. Die Regel
   lebt jetzt in `lib/routing/rules/portBundle.ts` (`routedPathGeometry`,
   `sharesPort`, `overlapInterval`, `isPortBundleOverlap`) und wird von I2,
   vom Kostenmodell und vom Audit gelesen.

2. **Das Modell kann Bündel erkennen.** `segmentExtraCost` nimmt optional
   `portBundle: { own, otherOf }` entgegen: eine kollineare Überdeckung, die
   die Ausnahme erfüllt, kostet nichts und wird als `portBundleShared` gezählt
   statt als `Infinity` gemeldet. Ohne Kenntnis bleibt alles hart
   (**fail-safe**) — ein fälschlich verworfenes Segment wäre schlimmer als ein
   nicht ausgenutztes Bündel. Messung über die sechs Referenzpläne (Produktivpfad,
   ungeordnete Kantenpaare wie I2): **47 kollineare Paare, alle 47 sind
   Port-Bündel**, 0 echte I2-Verstöße; ohne Kenntnis liefert das Modell für
   genau diese 47 Paare `Infinity`, mit Kenntnis für keines. Das Audit zeigt
   jetzt `ovl=4/0 · 10/0 · 4/0 · 4/0 · 10/0 · 15/0` statt der 25 Phantomfehler.

3. **Die Kopplung ist ein Gate.** `audit.ts` prüft hart
   `(elsewhere > 0) !== (I2 > 0)` ⇒ Exit 1: Diagnose und Invariante dürfen sich
   nicht mehr widersprechen. `npm run routing:audit` ist Exit 0.

4. **Der Bonus bleibt liegen — mit Begründung.** `preferredLaneBonus` und der
   Produktiv-Aufruf von `segmentExtraCost` im Suchloop sind bewusst nicht
   erfolgt: 121 `nearby`-Paare liegen innerhalb einer Lane-Breite über der
   Freigabe — das sind die gewollten Bündel-Lanes (16-px-Raster), und
   `nearbyLane` würde als Strafe gegen sie drücken. Bewertbar ist das erst mit
   der LaneRegistry (`ROUTE-001`), die den Bündel-Begriff zentralisiert.
   Kein Recapture in dieser Scheibe; Golden Master und Regression unberührt.

Nachweis: `scripts/routing/portBundleModel.test.ts` (8 Tests über die sechs
Referenzpläne: I2 = 0, 47 kollineare Paare alle Bündel, Modell ohne/mit
Kenntnis, Audit `atPort`/`elsewhere`, Ratchet-Zahlen), `lib/routing/rules/portBundle.test.ts`
(10), `lib/routing/rules/costModel.test.ts` (23, +4), `npm run routing:audit`.

Gate: `npm run check` — 173 Testdateien / 2390 Tests, eslint, prettier,
typecheck, typecheck:tests, Coverage grün.

### 2026-09-27 — Zwanzigste Fassung: Merge mit dem Trunk, I2 als Regressionsmetrik, Ratchet nachgezogen

Diese Fassung dokumentiert die Integration des Arena-Zweigs mit dem Trunk-Stand
(„stabilize planning and safe route reflow, Auto-Edge-Identität, H-Cluster-Reflow",
2026-09-26/27). Beide Seiten hatten dieselbe Baustelle angefasst; der Merge hat
sie zusammengeführt, nicht verdoppelt.

**1. Der Nudge-Reflow des Trunk-Zweigs löst die Frage, für die der Leiter-Pass
gedacht war — er ist deshalb nicht ausgeliefert.** Der Zweig brachte einen
eigenen Pass mit (`displaceSingleMovers`: Kandidaten aus der LaneRegistry-Leiter
`coord ± k · laneGrid`, Gegenüber aus dem aktuellen Arbeitsstand, Stub-Achsen-
Beweger). Gemessen nach dem Merge: **im ELK-Pfad ändert er nichts** (I2 = 5 mit
und ohne), in den Regressions-Szenarien nur Geometrie **ohne Metrikgewinn**
(p02: I2 = 0 in beiden Fällen, Kreuzungen/Bends/Länge identisch). Der Trunk-Reflow
selbst (Kandidaten `ideale Lane ± k · Raster`, Lane-Reservierung, zweite begrenzte
Runde, `isSafeNudgeVertex`) deckt dieselbe Klasse ab. Der Pass wurde entfernt —
samt der Regeln, die dafür im globalen Qualitäts-Gate nötig waren. Was bleibt:
`laneCandidates` (getestet, vorbereitet) — sein **nächster Konsument ist die
Port-Bündel-/Fan-Out-Ebene** (ROUTE-002 Teil 2b), und die Doku sagt das jetzt
ausdrücklich (ROUTE-001 ist damit „teilweise, Konsument offen").

**2. Die Regressionssuite führt I2 jetzt selbst — und findet sofort einen
Bestandsfall.** `ScenarioMetrics` hat `edgeOverlaps` (aus `checkEdgeEdgeOverlaps`,
also mit der Port-Bündel-Ausnahme derselben Regel wie die Invariante), das
Metrik-Budget prüft „≤ Baseline". Vorher waren Trassenüberdeckungen in den 15
Stress-Szenarien unsichtbar: p02 hatte zwei, `p11-zwangskreuzung` hat eine über
**440 px** (`e-down ↔ e-up`, H @536 [256, 696]). Beide überdeckten Läufe sind
Handle-Stubs — der Nudge darf sie bauartbedingt nicht anfassen (die Trasse kommt
so aus dem A*-Router, der unangetastet bleibt). Festgehalten als Ratchet ≤ 1,
sichtbar statt versteckt. Die Regressions-Referenz wurde dafür neu erfasst —
und der Capture-Diff gegen den Trunk-Stand enthält **ausschließlich das neue
Feld**: keine einzige Trasse, kein SVG, keine Metrik der 15 Szenarien ändert
sich durch diesen Zweig.

**3. Kreuzungs-Ratchet nachgezogen (der Audit bittet darum).** Der
Trunk-Reflow hat die Kreuzungen gesenkt; gemessen statt geschätzt:

| Plan    | vorher  | jetzt       |
| ------- | ------- | ----------- |
| acdc    | 8       | **6**       |
| complex | 29      | **27**      |
| übrige  | 2/5/2/2 | unverändert |

`CROSSING_RATCHET` steht damit bei `{simple 2, camper 5, solar 2, inverter 2,
acdc 6, complex 27}` — die Unterschreitung ist eingefroren, nicht nur gemeldet
(der Audit-Hinweis verschwindet damit).

Dieselbe Nachzieh-Pflicht greift für die **Kabellänge**: der Trunk-Reflow
verlegt camper, inverter, acdc und complex kürzer (3.709 statt 3.805, 3.881
statt 3.888, 5.710 statt 5.770, 8.602 statt 10.909 px; simple und solar
unverändert). `scripts/routing/cableLength.test.ts` verlangt das Nachziehen
selbst („Verbesserungen müssen nachgezogen werden") — `BASELINE_PX` steht jetzt
auf den gemessenen Werten.

**4. Merge-Konflikte inhaltlich gelöst (nicht „einfach eine Seite nehmen"):**

- `lib/autoWire.ts`: Der Trunk bewahrt **IDs** über die Verbindungs-Identität
  (`autoEdgeIdentityKey`, Reservierung von Nutzer- und historischen Auto-IDs),
  der Zweig bewahrt **Nutzerangaben** (`length`, `fuseOffset`, `fuseType`,
  `fuseBreakingCapacity`, `acProtection`). Beides ist geblieben; der Daten-Block
  ist auf denselben Identitätsschlüssel umgestellt (`autoEdgeIdentityKey` statt
  `connectionKey`) — vorher hätte eine AC/DC-Parallelverbindung ihre Angaben
  vertauschen können.
- `components/edges/utils/nudge.ts`: Trunk-Stand übernommen (siehe 1).
- `components/edges/utils/routeAll.test.ts`: nur Import-Kopf — beide Seiten
  additiv, vereinigt.
- `docs/ARCHITECTURE-CHANGES.md`: beide Einträge, Trunk zuerst.
- Golden-Artefakte (`p02`-SVG, `goldenLayouts.json`): Trunk-Stand übernommen,
  anschließend mit dem neuen Feld **bewusst** neu erfasst (siehe 2).

**5. Stand nach dem Merge (gemessen):**

- ELK-Pfad, sechs Referenzpläne: **I1 = 0, I2 = 5, I3 = 3.** Die fünf
  Überdeckungen sind port-nah (vier an einem geteilten Port, dort blockiert
  `stubMin` den seitlichen Zug; der fünfte kostet zwei Kreuzungen) — Details,
  Paare und Längen in `docs/ai/KNOWN-PROBLEMS.md` unter ROUTE-006.
- `npm run routing:audit`: I1–I7 = 0, `determ=true`, Kreuzungen 2/5/2/2/6/27,
  Kabelweg 2.697/3.709/3.200/3.881/5.710/8.602 px.
- Golden Master 13/13 unverändert (der Trunk hat seine Fixtures bewusst
  eingefroren), Regression 50/50 nach dem Capture unter 2.

Gate: `npm run check` — **175 Testdateien / 2.4xx Tests**, eslint, prettier,
typecheck, typecheck:tests, Coverage grün; Pre-Push inkl. E2E grün.

### 2026-09-28 — Einundzwanzigste Fassung: Port-Freigabe auf zwei Lane-Schritte (ROUTE-002 Teil 2b, ADR 0027)

Diese Fassung schließt ROUTE-002 Teil 2b ab — mit einem Befund, der die
Vermutung des Backlogs widerlegt: **Der Hebel ist nicht die Lane-Vergabe am
Port, sondern die Platzierungs-Freigabe.** Vier Varianten einer Vergabe wurden
gebaut und gemessen (Stub-Achsen-Gate, `segmentExtraCost`-Schiedsrichter im
Suchloop, zwei Enden-Staffelungen); keine verbesserte den ELK-Pfad ohne Schaden
im Produktivpfad. Die Zahlen stehen vollständig in `KNOWN-PROBLEMS.md` unter
ROUTE-002.

**1. Die Ursache liegt in der Kappung, nicht in der Vergabe.** Die fünf I2-Paare
des ELK-Pfads sind vier Fan-Out/Fan-In-Fälle an einem geteilten Handle plus ein
Nachbarfall. Vier davon sind an **beiden** Enden gekappt: Der Korridor ist 52 px
breit, die Freigabe frisst 12 px, für den Stub bleiben 40 — und `capStep`
(ROUTE-BUG-31/34/35) kappt bei zwei Leitungen an einer Klemme auf `stubMin`
(24 px), weil die Rang-Treppe nur im Band `cap − stubMin` Platz hat. In diesem
Regime ist die vergebene Lane **nicht ausdrückbar**; jede Vergabe-Variante
verschiebt nur, wem die Überdeckung passiert.

**2. Die Freigabe wächst um einen Lane-Schritt: 52 → 68 px.**
`ROUTING_TOKENS.portFacingClearance = stubMin + 2·laneGrid + cableClearance`.
Begründung: An einer Klemme hängen im Referenzbestand regelmäßig **zwei**
Leitungen; erst mit zwei Schritten ist jede der beiden Lanes ohne Kappung
darstellbar. Die Konsistenz-Pins in `tokens.test.ts` und `placement.test.ts`
tragen die Summe jetzt mit zwei Schritten (ADR 0027 ersetzt die „genau ein
Schritt"-Festlegung aus ADR 0023 Punkt 4).

**3. Gemessen (ELK-Pfad, sechs Referenzpläne, `applyAdvancedLayout` →
`routeAllCables`):**

| Metrik            | 52 px         | 68 px         |
| ----------------- | ------------- | ------------- |
| I1 / I2 / I3      | 0 / **5** / 3 | 0 / **0** / 3 |
| I6 / I7 (complex) | 2 / 1         | **0 / 0**     |
| Kreuzungs-Paare   | 122           | **107**       |
| Kabelweg Σ        | 25 129 px     | 27 967 px     |
| längste Kante     | 1 360 px      | 1 597 px      |

Die Überdeckungs-**Länge** steigt (1 039 → 1 155 px), obwohl I2 = 0: Die
verbleibenden kollinearen Abschnitte sind die erlaubten Port-Bündel-Stubs
(ADR 0025), und die werden mit größerem Kartenabstand länger. I2 zählt genau die
Verstöße außerhalb der Stubs.

**4. Kein eingefrorener Referenzstand ändert sich.** Der Fest-Raster-Pfad
(AutoWire) liest den Token nicht: Seine Korridore (96/72 px) erfüllen beide
Werte, und die Plan-Fixtures tragen absolute Koordinaten. `npm run
routing:audit` liefert mit 52 und 68 **dieselbe Tabelle** (Kreuzungen
2/5/2/2/6/27, Kabelweg 2.697/3.709/3.200/3.881/5.710/8.602 px), Golden Master
und Regression bleiben unverändert — **kein Recapture**. Geändert werden nur der
Token, seine Dokumentation (ADR 0027, KNOWN-PROBLEMS, README-ADR-Tabelle) und
die zwei Pin-Tests der Summe.

**5. Der Preis steht im Dokument.** Im ELK-Pfad liegen die Karten weiter
auseinander, die Kabel wachsen um 2 838 px (+11,3 %). Die Abwägung wurde mit
genau diesen Zahlen entschieden (I2 = 0 und −15 Kreuzungspaare gegen längere
Kabel) — wer kurze Kabel höher gewichtet, kann den Token auf 52 zurückdrehen;
der Test fordert dann wieder einen Schritt.

**Offen (unverändert):** `preferredLaneBonus` ohne Produktiv-Konsumenten — mit
68 px ist der Boden dafür erstmals frei, weil die Bündel-Lanes ausdrückbar sind.
Die Anbindung bleibt eine eigene Scheibe (ROUTE-002/ROUTE-001).

### 2026-09-28 — Zweiundzwanzigste Fassung: `preferredLaneBonus` geprüft und verworfen (ROUTE-002 Teil 3)

Nach ADR 0027 war der Boden frei (die Bündel-Lanes sind mit 68 px ausdrückbar), also wurde der
letzte offene Posten des Kostenmodell-Pakets geprüft: `preferredLaneBonus` („zieht den
A*-Lauf auf die Registry-Lane", WP-6).

**1. Potenzial ist da — reproduzierbar gemessen.** `npm run routing:lane-probe`
(`scripts/routing/laneProbe.ts`, Konvention wie `routing:domain-probe`) füllt die
`LaneRegistry` mit den **Ideal-Routen** (Katalog, port-treu) und fragt je Ideal-Segment, ob
die bevorzugte Linie **frei** ist und ob die geroutete Trasse sie **fährt**. Über 428
Ideal-Segmente (6 Referenzpläne + 15 Regressions-Szenarien) sind **50** (ELK-Pfad) bzw.
**22** (Fest-Raster) frei **und** ungenutzt — der Bonus hätte also etwas zu tun.

**2. Vier Varianten verdrahtet und über beide Pfade gemessen — keine netto-positiv.**

| Variante                                               | ELK-Pfad                                              | Fest-Raster                                                                      |
| ------------------------------------------------------ | ----------------------------------------------------- | -------------------------------------------------------------------------------- |
| A gewichtet (Bewertung + A*-Gitterlinie)               | Kreuzungen 107 → 109, **I3 3 → 4**, +144 px           | camper Kreuzungen 5 → **1**, acdc 6 → **7** (Ratchet), acdc −364 px              |
| B nur Kreuzungs-Tie-Break in der Katalogwahl           | inert                                                 | inert                                                                            |
| C wie B mit Bonus                                      | Kreuzungen 107 → 106, **I3 3 → 4**, +144 px           | camper Kreuzungen **1**, acdc 6 (hält), acdc −483 px, camper +9 px               |
| **D Bonus nur in der Bewertung** (ohne A*-Gitterlinie) | Kreuzungen 107 → **104**, Überdeckung −10 px, +144 px | acdc −483 px (längste Kante 1303 → **835**), inverter −27 px, **complex +44 px** |

Nur D bleibt ohne Regelverstoß (I3 unverändert, Kreuzungen sinken, Überdeckung sinkt) —
scheitert aber an der **Kabellängen-Ratchet** (`complex` 8602 → 8646 px), deren Test
ausdrücklich sagt: „Ursache suchen (Platzierung/Router) — **nicht die Baseline anheben**".
Die Ursache ist gemessen: kein Bonus-Entscheid, sondern eine **Tube-/Envelope-Kaskade** des
gierigen sequenziellen Routings (`e-batt-plus` wählt bei Gleichstand eine andere Mittellinie,
deren Tube die Envelope des A*-Gitters verschiebt; der Nachbar läuft danach auf 344 statt 366
und zahlt +44 px).

**3. Entscheidung: nicht ausliefern, Werkzeug behalten.** `preferredLaneBonus` bleibt ohne
Produktiv-Konsumenten. Ausgeliefert wird die **Probe** (`npm run routing:lane-probe`) plus
Test (`scripts/routing/laneProbe.test.ts`: Struktur der Messung, keine Layout-Zahlen), die
aktualisierte Dokumentation (ROUTE-002 Teil 3, ROUTE-001, CODE-MAP, TESTING-CONTEXT) und der
Modulkommentar in `rules/costModel.ts`. **Keine** Router-Änderung, **kein** Recapture, keine
Golden-Bewegung. Für einen zweiten Versuch sind zwei Bedingungen dokumentiert: die Vergabe
muss **global** statt gierig entschieden werden, oder das A*-Gitter muss von der
Tube-Envelope entkoppelt werden.

### 2026-09-28 — Dreiundzwanzigste Fassung: Auto-Verbinden strukturiert (ELK-Korridor + Anzeige-Invariante) (ADR 0028, ADR 0029)

**1. Zwei Ursachen für ein Symptom.** Das Badge „Routing: 5 Zwänge nicht erreicht"
des Nutzers war reproduzierbar, aber kein Planfehler: Auf **denselben**
ELK-Positionen ergibt die Detail-Kartenbox (192×126…202) **1× I2**, die
Übersichtsbox (~120×84) dagegen **3× I2 + 2× I3 = 5**. Die Anzeige-Entscheidung
„Übersichtlich" war damit ein Routing-Input (der Router liest die _gemessene_
Karte), und der ELK-Spaltenkorridor war mit 68 px um eine Lane zu eng.

**2. Anzeige-Invariante (ADR 0029).** Die Übersichtsstufe skaliert die Karte nicht
mehr; sie blendet nur noch die Messwerte aus — `visibility: hidden` statt
`display: none`, damit die Messzeilen ihren Platz behalten. Die alte
`.planner-detail-overview .node-card`-Regel (width/min-width/padding) ist entfernt.
Wächter: `components/planner/FlowCanvas.test.tsx` pinnt die Abwesenheit der
Kartenbox-Regel und das `visibility`-Ausblenden; der Schaltertitel sagt jetzt
„Messwerte ausblenden — Kartengröße bleibt (Routing-Stabilität)".

**3. ELK-Korridor als eigener Token (ADR 0028).** `elkColumnSpacing()`
= `portFacingClearance + 2·laneGrid` = **100 px** gilt nur noch für
`elk.layered.spacing.nodeNodeBetweenLayers`; `elk.spacing.nodeNode` (Karten
derselben Spalte) bleibt 68 px. Messung mit echten Kartenboxen (`complex`/`autark`,
AutoWire, 23 Kanten): 68 px → **INVALID, 1× I2** (8 396/8 436 px Kabelweg);
100 px → **VALID, I1=I2=I3=0** (9 540/9 580 px, +13,6 %). Auflösung über sieben
Pläne (einheitliche 192×146-Karten): Korridor 68/84/86 → 3/7 valid, 88–98 → 5/7,
100 → **7/7**. Der Wert ist aus der Geometrie hergeleitet (Handle-Überstand
2×21 px + drei Trassen 2·cableClearance + 2·laneGrid = 98 px) und im Token-Test
gepinnt.

**4. „Automatisch verbinden" strukturiert (Wunsch 2026-09-28).** `autoWireSystem`
fordert den ELK-Lauf nur noch **an** (`autoStructurePending`); der Canvas startet
`structureAutoWiring`, sobald der Store für **alle** Knoten Maße kennt — ohne
diesen Riegel rechnet ELK mit den Engine-Defaults (120×80) und legt Karten
übereinander (gemessen: I1 = 49). Der Lauf nutzt den Sequenz-Guard
(„letzte Anfrage gewinnt"), schreibt Positionen + Kanten **ohne zweiten
Undo-Schritt** (ein Undo nimmt Verbinden und Strukturieren zusammen zurück) und
räumt das Flag bei `clearPlan`, Undo/Redo, `applyTemplate` und manuellem
`onLayout`/`onLayoutV2` ab. Store-Test: `store/autoStructure.test.ts`.

**5. Gemessen und abgesichert.** Sieben Pläne (sechs Referenzpläne +
AutoWire-Autark) sind nach Auto-Wire + ELK-Strukturierung **VALID** (I1–I3 = 0;
`complex`/`autark` je 2 Leitungen mit Not-Freigabe — im grünen Badge benannt).
Fest-Raster-Audit, Golden Master und Ratchets bleiben unverändert (**kein
Recapture**). Nicht entschieden und damit eigene Scheiben: eine echte
Kompaktstufe für große Pläne (ADR 0029) und der Fest-Raster-Korridor (ADR 0028).

### 2026-09-28 — Vierundzwanzigste Fassung: Daten- und Legacy-Hygiene (DOM-004, ARCH-002, ROUTE-004, DOC-001/004)

**1. Kanten-Schema beim Rehydrate (DOM-004).** `lib/edgeSchema.ts` deklariert die
bekannten Felder aus `lib/domain/cableEdgeData.ts` (Zahl/String/Boolean, Enum
`edgeDomain`, Deskriptor-Objekt `acProtection`) und `store/slices/persistence.ts`
wendet es in `sanitizeEdgeData` an — dieselbe Semantik wie `lib/nodeSchema.ts` für
`node.data`: falsch getippte BEKANNTE Felder werden entfernt (kein stilles „Heilen“,
die Leseschicht fällt auf ihren dokumentierten Default), unbekannte Felder bleiben
erhalten. Wächter: `lib/edgeSchema.test.ts`, `store/slices/persistence.test.ts`.

**2. Legacy-Kennzeichnung statt Vermischung (ARCH-002/DOC-004).** Der Dateikopf von
`components/edges/utils/orthogonalRouting.ts` markiert die Router-Kernfunktionen
(`buildOrthogonalPath`, `orthogonalWaypoints`, `avoidObstacles`, `routeWaypoints`,
R1–R7) als Legacy-/Galerie-Werkzeug und benennt die geteilten Bausteine, die der
Produktivpfad weiterhin importiert (`readHandleBounds` in `pathfinding.ts`;
`NODE_FALLBACK_*` und Typen in `routingCache.ts`). `orthogonalRouting.invariants.test.ts`
trägt denselben Hinweis. Keine Mechanik-Änderung.

**3. Budget-/Abbruchschwellen mit Drift-Guard (ROUTE-004).** `MAX_EXPANSIONS` (48 000)
und `MAX_ACCEPTABLE_CROSSINGS` (2) bleiben lokale Schwellen — keine geometrischen
Preise, also keine Tokens; sie sind jetzt in `pathfinding.test.ts` gepinnt, inklusive
Gleichlauf mit der Legacy-Engine.

**4. Doku-Status (DOC-001, DOC-004).** Die LESER-HINWEISE der beiden eingefrorenen
Dokumente sind der dokumentierte Stand; die KNOWN-PROBLEMS-Einträge stehen auf
„behoben“ (Body bleibt bewusst historisch).

**5. Zahlen.** README, `docs/ai/README.md` und TESTING-CONTEXT nennen jetzt den
gemessenen Stand **2454 Tests / 179 Dateien** (2026-09-28, inklusive der neuen
Versatz-Gate-Tests der 25. Fassung); das Design-Token-Gate 174 Tests, die
VDE-Property-Suite 35 Tests.

### 2026-09-28 — Fünfundzwanzigste Fassung: Versatz-Gate + Platzierungs-Mindestluft (ROUTE-006)

**1. Der Nutzer-Versatz galt bisher als gemessen, war aber nur ein Datenpunkt.**
`routing:audit` und `finalValidation.test.ts` prüfen die **eingefrorenen
Referenzpositionen**; der Bericht vom 2026-09-27 hatte für einzelne Δ-Werte
(8, 8), (13, 0) und (1200, 800) „I1–I7 = 0“ festgehalten. Die Messung über eine
7×7-Matrix (Δ ∈ ±400, ±96, ±16, 0 px; 294 Läufe) zeigt: Verschiebt der Nutzer
**nur seine Bauteile**, rastet die AutoWire-Platzierung (`flowAnchor`, globale
Rasterlinien) auf eine andere Zeile — ein Teil der so entstehenden
Konfigurationen war für den Router nicht lösbar. **Vorher: 51 Läufe hart
verletzt (I1 30, I2 53, I3 44), darunter 20 Notfallpfade**, bei denen die
Leitung durch ein fremdes Bauteil lief. Gemessen auf dem Produktivpfad
(`performAutoWiring → routeAllCables → checkInvariants`).

**2. Ursache war die Mindestluft der Platzierung.** `NODE_MIN_GAP` in
`lib/autoWire/placement.ts` verlangte `2 × cableClearance` (24 px) zwischen
Bauteilen. Ein Kabel an einem gegenüberliegenden Port braucht aber `stubMin`
(24) + mindestens einen `laneGrid`-Schritt (16), bevor es abbiegen kann — bei
24 px ist das geometrisch nicht ausdrückbar, der Router nimmt den Notfallpfad.
**Nachher: 10 von 294 Läufen, 12 × I2, kein Notfallpfad, kein I1.** Die
Referenzkonfiguration bleibt dabei unverändert (Kabelwege
2 697/3 709/3 200/3 881/5 710/8 602 px, Kreuzungen 2/5/2/2/6/27, Port-Bündel
4/10/4/4/10/15 — alles wie zuvor). Gewählter Wert
`NODE_MIN_GAP = stubMin + laneGrid` (40 px); 36 px ließ noch 32 Läufe, ab 44 px
verschieben sich die eingefrorenen Referenzpläne selbst (Kreuzungs- und
Kabellängen-Ratchet schlagen an) — die Messreihe steht im Code-Kommentar.

**3. Das Gate gehört in CI und in die Suite.** `npm run routing:audit --
--shifts` fährt die Matrix und wertet zweistufig: **hart** (kein Notfallpfad,
kein I1 über alle Pläne und Versätze) und **Ratchet** für I2/I3 je Plan
(Rest camper 2, acdc 10; Verbesserungen müssen nachgezogen werden).
`scripts/routing/shiftInvariance.test.ts` prüft dasselbe in `npm test` — damit
läuft das Gate in CI über die Unit-Tests. Ein **zusätzlicher** Workflow-Schritt
fehlt dagegen im Branch: die GitHub-App dieser Session hat keine
`workflows`-Berechtigung für `.github/workflows/quality.yml` (dieselbe Grenze
wie bei der `routing:audit`-Zeile am 2026-09-25) — ein Push mit dieser Datei
wird abgelehnt. Die Zeile ist hier festgehalten; wer die Berechtigung hat,
ergänzt sie nach dem `routing:audit`-Schritt:
`run: npm run routing:audit -- --shifts` (die 1:1-Kopie in
`docs/ci/workflows/` muss mit — `scripts/ci/workflows.test.ts` prüft sie).
Der Rest-I2 sind Trassenkollisionen verschobener Bündel
(Port-Fan-Out-Ebene) und in `docs/ai/KNOWN-PROBLEMS.md` ROUTE-006 dokumentiert.

**4. Nebenbei, ehrlich mitgezählt.** `npm test` wächst mit dem neuen Gate auf
**2454 Tests / 179 Dateien**; die Zahlen in README, `docs/ai/README.md` und
TESTING-CONTEXT sind nachgezogen, und der `edgeSchema`-Test prüft jetzt
Feld-für-Feld gegen `EDGE_DATA_SCHEMA` statt nur die sieben
Unbekanntes-bleibt-Fälle.

### 2026-09-28 — Sechsundzwanzigste Fassung: Sortier-Determinismus, Streuungs-Ratchet (ADR 0030), korrigierte Domänen-Messung

**1. Die Sortierung hing von der Prozess-Locale ab (Roadmap §8 Nr. 10).** `String.prototype.localeCompare`
ohne zweites Argument sortiert mit der ICU-Standard-Locale des laufenden Prozesses — unter `de` anders
als unter `tr_TR`, und in beiden Fällen anders als der Codepoint-Vergleich, den die Golden Master
einfrieren. Betroffen waren **32 Aufrufe in 17 Dateien** (u. a. Trassen-Ausgabe und Nudge in
`routeAll`/`nudge`, Port-Fan-Out, Circuit-Trace-Ranking, Kabellängen-Ausgabe im Audit) — Stellen, die
Reihenfolgen und damit Geometrie erzeugen, also nicht bloß Kosmetik. Neu ist `lib/sortOrder.ts` mit zwei
bewusst getrennten Funktionen: `compareIds` (Codepoint-Vergleich, locale-frei — für Kennungen, IDs,
Keys, Ausgabereihenfolgen) und `compareLabels` (`Intl.Collator('de')` — für Nutzertexte wie den
`sortKey` der AutoWire-Platzierung). Alle Stellen sind migriert; `lib/sortOrder.test.ts` (6 Tests)
belegt Ordnungsgleichheit mit dem String-Default, die Umlaut-Weiche beider Funktionen, totale Ordnung
und Unabhängigkeit von `LC_ALL=tr_TR`.

**2. PERF-001: das Live-Gate prüfte nur den Median (ADR 0030).** Der 60-ms-Ratchet des Live-Pfads hing
am Median; gemessene Läufe lagen dort bei 40–50 ms, während das p90 59–67 ms erreichte — ein gestreuter
Lauf konnte das Gate also passieren. Der Nachtrag prüft den Schwanz: **p90 ≤ 2 × Median** aus denselben
Proben (ein absolutes p90-Budget wurde verworfen: 292 ms unter Last, also nicht reproduzierbar). Die
engere Fassung mit Faktor 1,5 fiel an einem Lauf mit 1,56 — der Median schwankt stärker als der Schwanz;
gemessene Spanne 1,11–1,56 aus zehn Läufen. ADR 0030 hält die Entscheidung fest, KNOWN-PROBLEMS
PERF-001 den zweiten Messpunkt; die absolute Seite (Optimierung großer Pläne) bleibt ausdrücklich offen.

**3. ROUTE-003: die Sonde meldete zu wenig — Messung korrigiert.** `routing:domain-probe` las die
Domäne ausschließlich aus `edge.data.edgeDomain` und fiel sonst auf `dc12` zurück. AutoWire-Kanten
tragen das Feld nicht, also galt jede 230-V-Leitung ohne Feld als Gleichstrom — die Sonde meldete
„0 zu nah", obwohl es Stellen unter 24 px gibt. Sie leitet die Domäne jetzt mit derselben Autorität ab
wie Anzeige und Sizing (`edgeDomainOf` aus Knotentyp + Handle, persistierte Domäne zuerst) und zählt je
**Segmentpaar** über das Kollisionsmodell. Ergebnis: **80 gemischte Paare, 12 kreuzend, 23 zu nahe
Segmentpaare** (acdc 5, complex 18; engstes `e-busbar-fuse × e-shore-inv` = 0,8 px). Eine
domänenabhängige Tuben-Aufblähung im A*-Lauf wurde gebaut und gemessen: die eingefrorenen Pläne bleiben
unverändert, die nahen Paare bleiben stehen — die Bündel-Stubs sind von der Trassensperre ausgenommen,
und genau dort laufen die gemischten Leitungen zusammen. Der Versuch ist deshalb **nicht** ausgeliefert;
`scripts/routing/domainProbe.test.ts` friert die Zahlen als Ratchet ein (inkl. Regressionsfall für den
Blindfleck selbst), und der KNOWN-PROBLEMS-Eintrag nennt die Bedingung für einen zweiten Versuch
(getrennte AC-/DC-Lanes im Port-Fan-Out oder Wasser-Routing).

**4. Zahlen.** `npm test` steht bei **2476 Tests / 181 Dateien** (2026-09-28); README,
`docs/ai/README.md` und TESTING-CONTEXT sind nachgezogen.

### 2026-09-28 — Siebenundzwanzigste Fassung: Der Assistent sagt, wenn er keinen Endpunkt hat (ARCH-001); Diagnose zählt vollständig (ROUTE-007)

**1. ARCH-001 (der einzige offene hoch-Eintrag): das Schein-Feature ist weg.** Der Produktbuild ist ein
statischer Export (`next.config.ts` → `output: 'export'`, ADR 0001); `app/api/chat/route.ts` erscheint im
Build als `ƒ` (Dynamic) und liegt **nicht** in `out/` — `/ki-assistent` sendete also ohne
`NEXT_PUBLIC_CHAT_API_URL` bei jeder Nachricht gegen ein 404 und sah dabei funktionsfähig aus.
`components/Chat.tsx` leitet den Endpunkt jetzt über `resolveChatEndpoint` ab: eine gesetzte Variable
gewinnt (getrimmt), sonst gibt es den lokalen Pfad `/api/chat` **nur** im Development-Server (`next dev`
startet die Route), sonst `null`. Im Export-Fall rendert die Seite einen klaren Hinweis („Kein Assistent
konfiguriert“ — mit Grund und Weg über die Variable) statt eines Eingabefelds; der `useChat`-Hook wird
gar nicht erst aufgerufen, es kann nichts ins Leere senden. `.env.example` beschreibt das Verhalten (der
tote `NEXT_PUBLIC_CHAT_TOKEN`-Eintrag ist entfernt), ADR 0021 ist auf „Punkt 2 umgesetzt, Punkt 1 offen“
fortgeschrieben. Gemessen: `npm run build` und `out/ki-assistent/index.html` enthält den Hinweis und die
Variable, kein Eingabefeld. Tests: `components/Chat.test.tsx` (13 — Export-Fall, Development-Fall,
Leerraum, „sendet nichts und ruft den Hook nicht auf“). Offen bleibt allein die **Produktentscheidung**
aus ADR 0021 Punkt 1 (Route/`lib/db.ts` behalten oder in ein eigenes Deployment schieben) — sie ist im
KNOWN-PROBLEMS-Eintrag als solche benannt, nicht stillschweigend entschieden.

**2. ROUTE-007: Die Überdeckungs-Diagnose ließ Paare ohne gemeinsame Anschlussstelle aus.**
`analyzeOverlaps` (Audit) hatte einen Vorfilter `if (!sharesPort(a, b)) continue;`. Als Abkürzung für die
Port-Bündel-Ausnahme gedacht, wirkte er als Lücke: Kollineare Überdeckungen zwischen Kanten **ohne**
gemeinsame Anschlussstelle wurden weder als `atPort` noch als `elsewhere` gezählt. Gemessen in der
Versatz-Matrix: `acdc Δ(-96,-96)` hat I2 = 1, die Diagnose meldete `elsewhere = 0` — der Widerspruch, den
die Kopplungsprüfung des Gates (`elsewhere > 0 ⇔ I2 > 0`) auf den eingefrorenen Positionen als hartes Rot
meldet, war in den verschobenen Läufen unsichtbar. `isPortBundleOverlap` prüft die gemeinsame
Anschlussstelle selbst und liefert sonst `false`; der Vorfilter ist entfernt, die Ausnahme unverändert.
Zwei Fälle in `scripts/routing/portBundleModel.test.ts` halten die Vollständigkeit fest; die
Referenzpläne bleiben unverändert (I2 = 0, `atPort`-Zahlen identisch).

**3. Das visuelle Gate ist grün — die Abweichung war ein Rennen, keine UI-Drift (TEST-002).**
Der Job „Visuelles Gate (nicht blockierend)“ scheiterte seit dem ersten Lauf dieses Branchs
**und ebenso auf dem Default-Branch** — die Zuordnung „nicht blockierend“ verdeckte dabei, dass
es sich um einen reproduzierbaren Testfehler handelte. Die Check-Run-Annotationen des CI-Jobs
benennen ihn genau: ausschließlich `/elektrik-planung/` bei **768 px**, in beiden Schemata
(light 17 166 px = 2,18 %, dark 18 886 px = 2,40 %). Die beiden Tablet-Baselines zeigen einen
**halb hydratisierten** Planner-Frame: Onboarding-Dialog und Canvas-Hintergrund sind da,
Schrittleiste („1 Anlage … 5 Ergebnis“ / „Batterie hinzufügen“), die Hinweis-Abzeichen
(„Keine Hinweise“) und die Kopfzeilen-Aktionen („Ansicht“) fehlen — der Screenshot lag **vor**
dem dynamischen Import des Dashboards (`components/PlannerInner.tsx`). Der visuelle Test wartete
nur auf `load` und die Schriften; die E2E-Helfer (`openPlanner`) warten dagegen seit jeher auf
`data-testid="planner-shell"`. Bei 1440/375 lag derselbe Unterschied mit 1,8–4,1 % nur zufällig
unter der 2-%-Schwelle und blieb deshalb unbemerkt.
**Fix:** `tests/e2e/visual.spec.ts` wartet über `ready: 'planner-shell'` auf die montierte Shell
(zwei Frames Ruhe obendrauf); `docs/UI-BASELINE.md` hält den eingefrorenen Zustand jetzt
ausdrücklich fest (hydratisierter Erstbesuch), und die **zwei** veralteten Tablet-Bilder sind neu
aufgenommen — die übrigen **sechs** Planner-Baselines waren byte-identisch und blieben unberührt.
**Nachweis:** Der Lauf vor dem Fix reproduzierte CI exakt (`2 failed, 38 passed`, dieselben
Snapshot-Namen, 17 222/19 098 Diff-Pixel gegen 17 166/18 886 in CI — ±1 %), danach ist der
visuelle Lauf **40/40** grün und die gesamte E2E-Suite **113 passed, 31 skipped**.

**4. Zahlen.** `npm test` steht bei **2485 Tests / 181 Dateien** (2026-09-28); README,
`docs/ai/README.md` und `docs/ai/TESTING-CONTEXT.md` sind nachgezogen.

### 2026-09-28 — Achtundzwanzigste Fassung: Tote UI-Welt entfernt und Labels auf eine Wahrheit gestellt (DEAD-001, LABEL-001)

Zwei Befunde aus dem Nutzer-Review der Werkbank, beide vorher per Import-Graph bzw. Messung
nachgeprüft statt geglaubt.

**1. DEAD-001 — die nie ausgelieferte zweite UI-Welt ist weg.** Grundlage war ein echter
Import-Graph (Auflösung von `@/`- und relativen Importen, Verzeichnis-Importe, über alle
Einstiegspunkte `app/**/page|layout`, `scripts/`, `benchmarks/` und Tests) — nicht `grep`.
Entfernt: `components/NavigationSidebar.tsx` (428) + Test, `components/layout/MainLayout.tsx` (148),
`components/DachNode.tsx` (23), `components/nodes/BaseNode.tsx` (67) + Test,
`components/nodes/handleLayout.ts` (35) + Test, `components/planner/ui/DashboardPanel.tsx` (86) + Test,
`components/planner/utils/solarCalculations.ts` (26) + Test, `components/ui/ValidatingNumberInput.tsx` (82) + Test
— **14 Dateien, 1400 Zeilen, 8 Module, davon 7 mit grünem Unit-Test** („gepflegt aussehend, nie erreichbar").
Mit der Datei verschwanden die vier toten Links (`/tools/wassersystem`, `/guides`, `/forum`, `/community`)
und die letzte Stelle mit `text-[10px]`/`text-[11px]` gegen die eigene Typo-Regel.

Drei Korrekturen am Befund selbst, damit der Baum nicht aus einem Vorurteil aufgeräumt wird:
`components/registry/index.ts` ist **nicht** tot (Verzeichnis-Import `'../registry'` aus `BOMModal`);
`components/Sidebar.tsx` und `components/Inspector.tsx` sind es ebenfalls nicht (sie hängen heute über
`PlannerSidebar`/`PlannerInspector` im Live-Baum — der Audit-Befund von 2026-08-20 war damals richtig
und ist es jetzt nicht mehr); `components/edges/utils/routingQuality.ts` ist kein UI-Rest, sondern das
R-1-Messdashboard (25 Referenzszenarien, eingefrorene Baseline) und **bleibt**.

Zwei Folgearbeiten, die die Löschung erst ehrlich gemacht hat: Der Vertragstest
`components/e2eSelectors.test.tsx` forderte `data-testid="planner-node"` — erfüllt wurde er
ausschließlich von der toten `BaseNode.tsx`, während die E2E-Suite Knoten über
`.react-flow__node:not(.react-flow__node-backboneGroup)` zählt. Der Eintrag ist entfernt (der
Selektor war nie erreichbar). Und `lib/designTokens.test.ts` prüfte die Auswahl-1-px-Linie an
`BaseNode.tsx`, das sie nie gerendert hat; der Test prüft jetzt die lebende Mechanik
(`node-card--selected` in `BatteryNode` + `.node-card--selected { border-color: var(--accent-line) }`
in `globals.css`). Die Ausnahmeliste `WERFT_LEGACY_TOKEN_DEBT` schrumpft von sechs Einträgen auf zwei
(`Chat.tsx`, `ScrollSidebar.tsx`) — darunter war ein Eintrag für `app/tools/dach/components/DachPlanerFlow.tsx`,
eine Datei, die es nicht mehr gibt. Die Handle-Konvention, die nur im Docstring der gelöschten
`handleLayout.ts` stand (30 %/70 %, AC/Mitte, die begründeten Ausnahmen), ist in
`lib/planner/layout-engine/ports.ts` übernommen — sonst wäre Wissen mit der Datei verschwunden.

**2. LABEL-001 — das Label-Modell hatte zwei Wahrheiten und beide waren zu klein.** Die Platzierung
rechnete mit `routeAll.LABEL_HALF_*` (112 × 28), die Prüfung mit `pathUtils.LABEL_BOX_*` (88 × 20) —
gerendert wird (12 px fett, `padding: 2px 6px`, 1 px Rahmen) rund **156 × 22**. Gemessen an
`knownPlans/complex.json` mit gemessener React-Flow-Geometrie: mit dem ehrlichen Maß lagen **11 von 23**
Labels auf einer Bauteilkarte, mit der alten 88er-Box sah dieselbe Prüfung 4. Beide Konstanten sind
jetzt **eine** (`LABEL_BOX_WIDTH/HEIGHT = 156 × 22`, `LABEL_CLEARANCE = 4`), die Platzierung zieht sie.

Zweiter Teil: `CableEdge` addierte den Bündel-Versatz (`edgeLabelNudge`) **nach** der Platzierung auf
die fertige Position — geprüft wurde also eine andere Lage als die gerenderte, und eine Auflösung
über den ganzen Plan war unmöglich, weil nur Labels desselben Knotenpaars getrennt wurden. Der Versatz
läuft jetzt **im** Routing-Pass (`routeAllCables`), die Kante addiert ihn nur noch im Einzelfall-Fallback
(0, solange `globalRoute` da ist, sonst zählte er doppelt). Dazu zwei Ergänzungen: eine zweite
Suchstufe, die Beschriftungen **seitlich** der Trasse um Spread-Stufen versetzt (in dichten Plänen liegt
ein Trassenstück oft komplett unter einer 192 px breiten Karte, dann gab es auf der Trasse keine freie
Stelle — der alte Test „bleibt beim Mittelpunkt, wenn die ganze Trasse über Karten läuft" hielt genau
dieses Aufgeben fest), und ein `z-index` für `.react-flow__edgelabel-renderer`. Letzteres ist die
strukturelle Wurzel: React Flow rendert den Label-Container **vor** der Node-Ebene (im DOM-Nachweis in
`@xyflow/react`), ohne z-index malen die Karten also über den Text — im Screenshot lag „SOLAR · 25 mm²"
halb hinter der PV-Karte. Gemessen nach dem Umbau: **8** Labels über Karten (statt 11), Label über Label
**0** als Gate, deterministisch über zwei Läufe; Golden Master (13 Pläne) und Regression (50) unverändert,
weil nur Label-Positionen betroffen sind, keine Trasse.

Bewusst **nicht** behauptet: dass der Screenshot-Fall „… 3.0 m · 4.0 m" damit reproduziert sei. In den
Fixture-Plänen ließ sich keine Überdeckung fremder Labels nachweisen (auch nicht auf dem Stand davor) —
der Mechanismus, der ihn erzeugt (nur paarweise Trennung, kein Pass über den ganzen Plan), ist jetzt
abgedeckt und in `components/edges/utils/labelPlacement.test.ts` als Gate gesetzt, der Beweis steht aber
auf dem Screenshot des Nutzers, nicht auf einem Test. Dritter Teil, klein und doch der Spec geschuldet (§5.3, „Kollisionsabstand als Token"): Die
Label-Geometrie ist jetzt ein Routing-Token — `labelBoxWidth` (156), `labelBoxHeight` (22),
`labelClearance` (4), `parallelLabelSpread` (24) in `lib/routing/tokens.ts`, mit Konsistenzregel
`parallelLabelSpread >= labelBoxHeight` im Token-Test. `pathUtils` und `routeAll` leiten ihre
Konstanten daraus ab; die Zahl steht damit einmal, nicht dreimal.

**Offen, und zwar gemessen — nicht geändert** (jede Änderung hier berührt Golden Plans, Referenz-SVGs
oder die Bildsprache und braucht eine Freigabe):

- **Feste Schienen-Koordinaten (M11-2).** `lib/autoWire/routing.ts:163-164` legt die Plus-Schiene auf
  (280, −120) und die Minus-Schiene auf (560, 80), unabhängig von der Batterieposition; der
  Sicherungskasten folgt derselben Systematik. Liegen die Bauteile des Nutzers links/unten, läuft jede
  AutoWire-Leitung quer über das Blatt.
- **Erfundene Längen auf AutoWire-Kanten.** `lib/autoWire.ts` setzt feste Werte (gezählt: 0,2 m ×4,
  0,5 m ×1, 1 m ×5, 2 m ×6, 3 m ×6, 5 m ×2) — ein gespeicherter Wert gewinnt in `CableEdge`, die
  geroutete Verlegelänge wird dort für AutoWire-Kanten nie benutzt. A2 („keine pauschalen 3 m mehr",
  `store/slices/graphSlice.ts:449`) gilt bisher nur für Nutzerkanten. **Messung** über die sechs
  Referenzpläne, AutoWire frisch erzeugt, geroutete Länge / `PX_PER_METER` (100): Faktor Median
  **2,46×**, Maximum **35,2×** (Konstante 0,2 m „Batterie → Plus-Schiene" gegen 7,0 m Route); in
  komplex 14 von 23 Kanten mehr als doppelt so lang wie gespeichert, über alle Pläne 47 von 79. Die
  Abweichung wirkt in die gefährliche Richtung: `calculateCrossSection` ist linear in der Länge, ein
  zu kurzer Eintrag unterschätzt den Spannungsfall. Vorschlag als eigene Aufgabe: `meters(2/3)` durch
  `undefined` ersetzen, damit die Route gilt — **mit** Neuerfassung der Goldens und Begründung.

> **Nachtrag (dreißigste Fassung, 2026-09-28): Die Zahl ist richtig, ihre Deutung war es nicht.**
> Die Messung vergleicht die geroutete **Zeichnung** mit der Planungsannahme. Laut
> `docs/ai/AUTOWIRE-CONTEXT.md` §7.3 sind die Kantenlängen aber ausdrücklich **keine Messwerte**,
> sondern Annahmen, die das Spannungsfall-Budget abstecken. Die Ratios sagen also „die Zeichnung ist
> größer als die Annahme", nicht „der Querschnitt ist zu dünn" — die daraus abgeleitete
> Sicherheitsfolgerung war falsch. Nachgemessen (dreifach, siehe dreißigste Fassung): die
> Planautoren tragen in denselben Plänen selbst 0,2–1 m für Strecken ein, die 3–4 m groß gezeichnet
> sind; würde die Zeichnung als physische Länge gelten, wären die Referenzpläne rechnerisch
> unrealisierbar (komplex: 17 von 23 Auto-Kanten auf dem 70-mm²-Deckel mit Spannungsfall-Warnung)
> und die Invariante „nach AutoWire keine Warnungen" unerfüllbar. Die frühere Zeilenangabe zur
> Nachmessung (Median 1,92×, Maximum 41,7× über dieselben 79 Kanten) bleibt als Messwert gültig.

- **Zwei Bedienebenen im Planner** (geführte Schrittleiste + klassische Werkzeugleiste) und die
  Kreuzungs-Hops (28 auf `knownPlans/complex.json`, die „Seilschlingen" an den Bündeln).
- **Rechtsdaten im Impressum** (`lib/siteLegal.ts` ist in allen fünf Feldern Platzhalter; die
  Infrastruktur samt Deploy-Wächter steht, es fehlen nur die Angaben des Betreibers).

**3. Zahlen.** `npm test` steht bei **2452 Tests / 176 Dateien** (2026-09-28); README,
`docs/ai/README.md` und `docs/ai/TESTING-CONTEXT.md` sind nachgezogen. `npm run lint`,
`tsc` (beide Profile), `prettier --check .`, `test:goldenmaster` (13) und `test:regression` (50) sind grün.

### 2026-09-28 — Neunundzwanzigste Fassung: Der Ladebooster-Pfad wird wirklich geprüft (TOPO-002, Prüfbericht Teil 1+2)

**1. Was AutoWire tut — bestätigt.** Jeder Lader (auch `dcdcCharger`) wird an die Schienen gehängt,
nicht an die Batterie (`lib/autoWire.ts`, Laderschleife `charger.id → rails.plus/minus`), die Batterie
hängt über den Backbone an denselben Schienen (`battery → rails.plus`, `battery → shunt → rails.minus`),
und die Starterseite läuft separat (`starterBattery → booster`). Elektrisch ist das richtig — die
Sammelschiene ist der Verteilpunkt. Der Eindruck „keine Linie von der Booster-Karte zur Batterie-Karte"
ist damit eine Bildsprache-Frage, kein Verdrahtungsfehler. **Nicht geändert.**

**2. Und der Verdacht war trotzdem berechtigt — das war ein stiller Fallback.** Regel E prüfte nur,
DASS ein Ladebooster einen Ein- und einen Ausgang hat (`hasInput`/`hasOutput`). Eine Kante
Booster → Schiene genügte damit auch dann, wenn die Schiene mit keiner Aufbaubatterie verbunden war;
die eigene Meldung versprach dabei „Starterseite (Eingang) und Aufbaubatterie-Pfad (Ausgang) prüfen".
Ein Versprechen ohne Prüfung ist genau die Sorte „sieht geprüft aus, ist es nicht" (Regel M).
Eine Pfadprüfung gab es nirgends im Baum.

**Neu: `TOPO-002-dcdc-house-path`** (`components/planner/hooks/useLiveValidation.ts`, Fachlogik in
`lib/autoWire/validation.ts`). Der Pfad wird jetzt tatsächlich gelaufen — undirektional über die
Schienen (`reachableNodeIds`), weil die Aufbaubatterie in Richtung Batterie → Schiene verdrahtet ist
und der Lader in Richtung Lader → Schiene; gerichtet gäbe es den Pfad nie. Die **Starterseite zählt
nicht als Ziel** (`isHouseBattery` = `type === 'battery' && !isStarterBattery`): Sie hängt direkt am
Lader und würde die Prüfung sonst immer erfüllen — das war der Kern des Fehlers. Zwei Fälle, zwei
ehrliche Meldungen statt einer pauschalen: keine Aufbaubatterie im Plan (dann kann keine erreicht
werden) oder vorhanden, aber nicht angeschlossen. Der `ruleId` folgt der Konvention („bei Neu- oder
Umbauten immer `ruleId`", `docs/ai/VALIDATION-CONTEXT.md`); die historische Regel E bleibt ohne ID und
unverändert — sie meldet weiter den unvollständigen Anschluss, die neue Regel den fehlenden Pfad, ohne
Doppelmeldung für denselben Sachverhalt.

**3. Dabei eine vierte Kopie derselben Suche entfernt.** Die Breitensuche „erreichbar ab Knoten X über
alle Kanten" lag bereits dreimal im Baum (AC-Insel in `lib/vde-standards.ts`, Panel-Erreichbarkeit in
`useLiveValidation`, und sie wäre für TOPO-002 ein viertes Mal entstanden). Die beiden Aufrufe in der
Plan-Validierung nutzen jetzt `reachableNodeIds` (`lib/domain/graph.ts`) — die AC-Insel in
`vde-standards` bleibt bewusst für sich, weil sie nach Domäne filtert und ihre Signatur Teil der
Berechnungs-API ist.

**Nachweis.** 5 neue Hook-Tests (u. a. der gemeldete Fall „Booster erreicht nur die Starterseite",
der AutoWire-Vertrag und ein **echter** AutoWire-Plan, dem die Hausseiten-Kanten entfernt wurden —
dort feuert die Regel) plus 14 Unit-Tests (`lib/autoWire/validation.test.ts`,
`lib/domain/graph.test.ts`). **Fehlalarm-Messung:** über die sechs Referenzpläne und die Vorlagen
(`complex`, `acdc`, `camper`, `inverter`, `simple`, `solar`, `TEMPLATE_AUTARK`) nach `performAutoWiring`
**0** TOPO-002-Meldungen bei 0–19 Meldungen gesamt je Plan. Offen bleibt die Reihenfolge der
Prüfungen im Detail: `TOPO-002` ist `warning` (Funktionsdefekt), nicht `critical` — ein Booster ohne
Hausseiten-Pfad lädt nicht, er gefährdet aber niemanden; die Sicherheitsregeln bleiben unangetastet.

**Offen (unverändert, mit Freigabebedarf):** (b) die festen AutoWire-Längen (Messung in der
achtundzwanzigsten Fassung: Faktor Median 2,46×, Maximum 35,2×), M11-2 (feste Schienen-Koordinaten),
die zwei Bedienebenen im Planner und die Rechtsdaten im Impressum.

### 2026-09-28 — Dreißigste Fassung: Die Planungslänge ist eine Annahme — und steht ab jetzt auch so da (AUDIT L1 / A2)

**Ausgangslage.** Der Prüfbericht zu (b) sah in den festen AutoWire-Längen einen Sicherheitsmangel:
Sie seien „im Median 2,46×, im Maximum 35,2×" kürzer als die Route, und daraus folge ein zu dünner
Querschnitt. Der Vorschlag lautete, die Konstanten durch `undefined` zu ersetzen, damit die geroutete
Länge gewinnt. Ich habe das gebaut — und dabei gemessen, dass es falsch ist.

**Was die drei Messungen zeigen (alle auf den sechs Referenzplänen, AutoWire frisch erzeugt):**

| Frage                                                         | Ergebnis                                                                                                                                                                   |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Route ÷ Annahme (79 Kanten mit Annahme)                       | Median **1,92×**, Maximum **41,7×**; pro Klasse: 0,2 m → 18,3×, 0,5 m → 2,16×, 1 m → 3,08×, 2 m → 2,38×, **3 m → 0,95×**, **5 m → 0,22×** (also _zu großzügig_)            |
| Eingetragene Nutzerlängen derselben Pläne gegen die Zeichnung | `complex`: Batterie→Plus-Schiene **0,5 m** eingetragen bei 3,16 m Zeichnung; `camper`: Batterie→Sicherung **0,2 m** bei 3,0 m; Schiene→Sicherungskasten **1 m** bei 4,24 m |
| Wenn die Zeichnung als physische Länge gilt                   | `complex` 17 von 23 Auto-Kanten auf dem 70-mm²-Deckel, 17 Spannungsfall-Warnungen (heute: 6 auf dem Deckel, 0 Warnungen); `acdc` 11/14, `inverter` 9/10                    |

Dazu die beiden normativen Quellen im Baum: `AUTOWIRE-CONTEXT.md` §7.3 nennt die Längen
„**Planungsannahmen** … bewusst keine Messwerte: sie stecken das Drop-Budget ab, das der Nutzer nach
dem Verlegen mit echten Längen überschreiben kann", und `ADR 0006` §1 erklärt 100 px = 1 m zu einer
Zeichenkonvention für plausible Verhältnisse bei typischen 1–3 m Camper-Strecken. Der Router kennt
Umwege **in der Zeichnung** — die Zeichnung ist aber keine Maßzeichnung des Fahrzeugs. Gegengeprüft
mit der Invariante, die das Repo selbst testet (`store/usePlannerStoreExtended.test.ts`: „Auto-Wire:
keine Warnungen nach performAutoWiring"): Mit der Zeichnung als Dimensionierungsgrundlage ist sie
unmöglich zu erfüllen. Die Konstanten sind also die richtige elektrische Basis; der Fehler lag nicht
in ihrem Wert.

**Der Fehler lag in ihrer Herkunft, so wie das Werkzeug sie zeigte.** Alle vier Anzeigen behaupteten,
die Zahl sei vom Nutzer eingetragen:

- Kanten-Tooltip: „5.00 m **(eingetragen)**" auf einer Kante, die niemand angefasst hatte.
- Inspector-Längenfeld: keine Unterscheidung zwischen Annahme und Messwert.
- BOM-Längenquelle: `'stored'` hieß auch für Vorlagenwerte „eingetragen".
- `CableEdgeData.length` selbst: ein Feld, ein Wahrheitsanspruch für zwei verschiedene Dinge.

**Was jetzt gilt (dreißigste Fassung).**

1. **`lengthIsAssumption`** (`lib/domain/cableEdgeData.ts`): AutoWire kennzeichnet jede von ihm
   gesetzte Länge als Annahme (`addDcEdge`/`addAcEdge` in `lib/autoWire/routing.ts`).
2. **Der Status wandert mit.** `handleChangeLength` (`store/slices/graphSlice.ts`) setzt ihn auf
   `false`, sobald der Nutzer einen Wert einträgt; AutoWires Erhaltungslogik führt ihn bei der
   Regeneration mit — ein Messwert des Nutzers wird nicht nachträglich zur Annahme erklärt.
3. **Vier Anzeigen nennen die Annahme beim Namen**: Kanten-Tooltip und `aria-label`, Inspector-Hinweis
   („Planungsannahme aus der Vorlage (kein Messwert) — nach dem Verlegen den echten Wert eintragen"),
   Stücklisten-Quelle `'assumed'` („Planungsannahme 1,0 m, geroutet 4,2 m"). Das sichtbare
   Kanten-Label bleibt pixelgleich; geändert wurden Tooltip, Vorlesetext, Hinweistext und
   Stücklisten-Zeile.
4. **Eine Regel statt zweier Kopien**: `planningLength` (`lib/autoWire/primitives.ts`) ist die eine
   Längenregel — eingetragene Länge → Luftlinie aus der Geometrie → `undefined` (der Aufrufer wählt
   seinen Ersatzwert). Die Dimensionierung nutzt sie statt des blinden 1-m-Ersatzwerts; die lokale
   Kopie in `lib/autoWire.ts` (Issue 6) ist entfallen. Bei fehlenden Positionen bleibt es beim
   Ersatzwert — verhaltensgleich zu vorher.
5. **Boden statt Null**: `MIN_PLANNING_LENGTH` = 1 m. 11 von 79 Kanten verbinden Knoten mit
   identischer Position (gestapelte Karten, Altdaten ohne Koordinaten); ihre Luftlinie wäre 0 m und
   damit rechnerisch kein Spannungsfall.

**Nachweis.** 13 neue Tests: 7 für `planningLength` (`lib/autoWire/primitives.test.ts`), 2 für die
Kennzeichnung und ihre Weitergabe (`lib/autoWire.test.ts`), 1 für `handleChangeLength`
(`store/usePlannerStoreExtended.test.ts`), 2 für den Inspector-Hinweis, 2 für den Tooltip. Die
Invarianten-Suite „keine Warnungen nach AutoWire" bleibt grün, ebenso Konvergenz- und
AUDIT-D3-Gruppe — ohne dass eine Erwartung angepasst werden musste.

**Goldens neu erfasst** (`npm run goldenmaster:capture`, der im Repo dafür vorgesehene Weg): Der
Tiefenvergleich aller sechs Dateien zeigt **ausschließlich neue Schlüssel** — 60 ×
`lengthIsAssumption: true` (acdc 14, camper 7, complex 9, inverter 10, simple 9, solar 11) und
**keine einzige Wertänderung**: kein Querschnitt, keine Länge, kein Knoten, keine Route. Genau das
war die Absicht: Die Kennzeichnung dokumentiert, bewertet aber nichts um.

**Nicht geändert (bewusst).** Die Annahmewerte selbst (0,2 m … 5 m), die Dimensionierungsgrundlage,
das Drop-Budget und die Sicherheitsregeln. Der geroutete Verlegeweg bleibt die Anzeige- und
Materialbasis (Stückliste nimmt weiter die größere der beiden Längen und nennt die Quelle).

**Offen — eine Produktentscheidung, keine Reparatur.** Ob die _gezeichnete_ Geometrie irgendwo als
physische Länge gelten soll, ist mit diesem Stand beantwortet: nein, sie ist Zeichenkonvention. Wer
das anders will, entscheidet damit auch, dass die sechs Referenzpläne elektrisch unerfüllbar sind
(Zahlen oben) — und dass AutoWires Kanten dann dickere Querschnitte empfehlen, als die Vorlagen
meinen. Beides gehört bewusst entschieden, nicht durch einen Konstantenwechsel nebenbei.

### 2026-10-02 — Einunddreißigste Fassung: Die Port-Bündel-Ausnahme gilt symmetrisch für I2 und I3 (ADR 0031)

**Ausgangslage.** Die I3-Prüfung (Clearance ≥ `cableClearance`, `weighted`) zählte seit
AUDIT ROUTE-012 jede Segment×Segment-Abstandsunterschreitung — inklusive der
Port-Bündel-Geometrie, die I2 (`hard`) seit ADR 0009/0025 über `isPortBundleOverlap`
ausdrücklich freistellt. Zwei Kanten an derselben Anschlussstelle berühren sich
zwangsläufig (Abstand 0 auf dem gemeinsamen Stub; das Lane-Ausweichen am Fan-Out
kreuzt die Strecke der Nachbarkante). Gemessen über die sechs Referenzpläne: 98
I3-Meldungen, davon **69 strukturelle Bündel-Fälle** — die Invariante war für jeden
Plan mit geteiltem Port unerfüllbar by construction, und 29 echte Verletzungen
versteckten sich im Rauschen. Dieselbe Diskrepanz wie vor ADR 0025, nur spiegelbildlich:
Die Ausnahme lebte in der härteren Invariante, die weichere zählte die freigestellte
Geometrie.

**Was jetzt gilt (einunddreißigste Fassung).**

1. **Die Freigabe-Ausnahme steht neben der Überdeckungs-Ausnahme** in
   `lib/routing/rules/portBundle.ts` (die EINE Wahrheit, ADR 0025):
   `portCorridor` (Stub + Fan-Out-Jog je Route-Ende) und `isPortBundleProximity`
   (gemeinsame Anschlussstelle + beide beteiligten Segmente im Korridor am
   gemeinsamen Port). Freie Trassensegmente und Paare ohne gemeinsamen Port
   bleiben gemeldet — die Ausnahme ist nicht aufgeweicht, sie ist symmetrisch.
2. **`checkClearance` konsumiert sie** und prüft Segment×Segment über dieselbe
   vereinfachte Geometrie wie I2 (`routedPathGeometry`): eine Geometrie-Wahrheit
   für beide Invarianten, keine Doppelzählung durch Kollinear-Splits.
3. **Der Router ist unangetastet** — gemessen: Kreuzungen, Kabelweg, Bends,
   Determinismus und Fallbacks über alle sechs Pläne unverändert. Die
   Golden-Master-Fixtures (Topologie, Ströme, Querschnitte) sind unberührt;
   einzig die `clearanceViolations`-Metrik der Regressions-Szenarien sank
   (41→7, 2→0, 11→3, … gesamt 72→14), weshalb `goldenLayouts.json` und die
   SVG-Header neu erfasst wurden (Refresh gemäß WP-11-Konvention, nur
   Metrikzahlen, Wegpunkte byte-identisch).
4. **Ratchets nachgezogen** (nur sinken erlaubt): `FINAL_VALIDATION_RATCHET`
   6/21/4/12/13/42 → 2/7/0/6/3/23 (Σ 98 → 41), `LEGACY_BASELINE` in
   `invariants.test.ts`, `SHIFT_RATCHET` in `audit.ts` (I3 −60 bis −85 %,
   z. B. complex 2040 → 1127).
5. **Neue Beweis-Tests**: `portBundle.test.ts` (Korridor, Fan-Out, Fan-In,
   freie Trasse, Gegen-Ende, ohne gemeinsamen Port), `invariants.test.ts`
   (ADR-0031-Regression: konvergierende Stubs/Jogs zählen nicht; dieselbe
   Geometrie ohne gemeinsamen Port und freie Trasse bleiben gemeldet),
   `portBundleModel.test.ts` (Buchhaltungs-Beweis je Kantenpaar: I3 zählt
   genau die nicht freigestellten weighted-Paare; solar vollständig I3-frei).
6. **Ehrliche Doku statt Behauptung**: Der Dateikopf von `finalValidation.ts`
   behauptete „I1, I2 und I3 bei 0 (2026-09-09)" — die Ratchet lebte
   tatsächlich bei Σ 98. Korrigiert, zusammen mit dem `finalValidation.test.ts`-Kopf,
   `finalValidationRatchet.ts` („33 der 34 I2-Restfälle" — I2 ist seit ADR 0027
   0), `ROUTING-CONTEXT.md` §4.5 (Mess-Tabelle 2026-10-02) und
   KNOWN-PROBLEMS.md (neuer Eintrag ROUTE-008 mit Hebeln und gemessenen
   Profilen des Rests).

**Offen — echte Arbeit am Port-Fan-Out/Platzierung.** Der verbleibende I3-Rest
(41 Referenzplan-Meldungen) ist echt: Paare ohne gemeinsamen Port (überwiegend
feste Port-Rahmen, engster Fall 0,8 px) und freie Trassensegmente nach dem
all-or-nothing Tube-Drop (ROUTE-BUG-16-Rangfolge). Die Hebel — Lane-Vergabe
(vier in ROUTE-002 Teil 2b gemessene, verworfene Varianten), Platzierungs-
Freigabe (ADR 0027) und eine potenziell scoped Tube-Relaxation — sind in
ADR 0031 „Alternativen" und ROUTE-008 dokumentiert; jede Änderung dort braucht
Recapture beider Pfade (Referenzpositionen UND Versatz-Matrix).

### 2026-10-03 — Zweiunddreißigste Fassung: Ehrliche Locus-Regel und chirurgische Tube-Reparatur (ADR 0031 v2, ADR 0032)

1. **ADR 0031 v2 — Locus-Regel statt Segment-Fenster:** Die v1-Fassung der
   Port-Bündel-Freistellung für I3 („erste zwei bzw. letzte zwei Segmente")
   stellte 8 Paare zu Unrecht frei (u. a. solar e-auto-1↔e-auto-10, Berührung
   0 px ohne gemeinsamen Port). Korridor-Maß ist jetzt die Bogenlänge der
   nächsten Annäherung vom gemeinsamen Port (`portFacingClearance` = 68 px,
   `arcAt` mit `portAtStart`-Richtungskorrektur) — auf BEIDEN Pfaden, dieselbe
   Messweise wie die I2-Ausnahme. `portCorridor` (Fenster) ist entfernt.
   **Der Router-Output aller sechs Referenzpläne ist byte-identisch**
   (`serializeRoutes`, gegen b9da1a5) — die I3-Erhöhungen sind reine
   Checker-Verschärfung: 41 → 49 Meldungen, Recapture-Ledger in
   `finalValidationRatchet.ts` (solar 0→1, inverter 6→7, acdc 3→7,
   complex 23→25) plus `SHIFT_RATCHET`/`LEGACY_BASELINE`-Nachzug; beim
   Absenken geblieben: Kreuzungs-Basenlines acdc 8→6, complex 29→27.
2. **ADR 0032 — Leiter-Wurzelfixes + scoped Tube-Reparatur:** (a)
   `hasSelfOverlap` erkennt ADJAZENTE Rückwärtsfaltungen (A→B→A′) über
   `segmentsOverlap` — vorher war die Faltung für `routeDefectScore`
   unsichtbar, während die I2-Invariante sie zählte (e-auto-8, Plan complex);
   (b) Leiter-Frühstopp nur bei mangelfreiem Treffer — defekte Ersttreffer
   (I4-Portkehren) sperren die rangniedrigeren Versuche nicht mehr
   (p04/p13: Defekt-Score 80 → 0 je Kante); (c) Reparatur nach der Leiter für
   Tube-Drop-Gewinner MIT hartem Verstoß: scoped Tubes (alle außer den vom
   festen Port-Rahmen getroffenen), Selbstüberdeckungs-Gate, Budget-Guards
   (Kreuzungen ≤ Basis, Länge ≤ Basis), Abweichungs-Maß gegen Kaskade,
   Gleichstand = Originalpfad. Drei Alternativen gemessen und verworfen
   (globale Scoped-Leiter: complex I3 25→33, +1932 px; Hart-Kriterium in der
   Leiter-Auswahl in zwei Varianten: acdc-Kreuzungs-/Längen-Ratchet-Bruch).
3. **Stress-Szenarien (Refresh gemäß WP-11-Konvention, mit Begründung):**
   p02 verliert die harte Überdeckung (Score 102 → 0, Kantenlänge neutral
   728→728 px, Kreuzungen 1→1; Kaskade +16 px, gewichtete Verstöße 7→20 —
   ohne Reparatur 23; Begründung und offener Punkt ROUTE-009: Ausweichlauf
   blind für gewichtete Clearance); p04/p13 verlieren je eine I4-Portkehre
   (Bends −2/−6, Länge −56/−12 px, Clearance 3→0/4→0). Neue Beweis-Tests:
   „finale Routen sind intern mangelfrei" (`regression.test.ts`) und 5
   Faltungs-Unit-Tests (`pathfinding.test.ts`); `portBundle.test.ts` mit 9
   Locus-Fällen; `portBundleModel.test.ts` auf ehrliche Restfälle
   umgeschrieben (solar-Restfall exakt identifiziert statt „0 erreichbar").
4. **Diagnose-Vereinheitlichung:** `audit.ts` zählt Selbstüberlappungen jetzt
   über `hasSelfOverlap` (eine Wahrheit — die hiesige Eigenimplementierung
   hatte dieselbe Adjazenz-Lücke).

### 2026-10-03 — Dreiunddreißigste Fassung: Kabel-Freigabe als Garantie (ADR 0033)

**Auftrag Punkt 1: „Routing I3 vollständig auf 0".** Ausgangslage Σ 49
Meldungen (simple 2, camper 7, solar 1, inverter 7, acdc 7, complex 25) plus
camper-I2 = 1. Endstand: **I1–I7 = 0 auf allen sechs Plänen**, `npm run
routing:audit` Exit 0 ohne Hinweis, `FINAL_VALIDATION_RATCHET` auf 0/0/0/0/0/0.

1. **Trenngang (neu, `components/edges/utils/separation.ts`).** Abschluss der
   Trassenführung in `routeAllCables` (nach `const order = …`): bewertet
   Verstöße mit derselben Regel wie das Gate (Kollisionsmodell +
   `isPortBundleProximity`), verschiebt ausschließlich innere Segmente,
   verbindet über `stitchOrthogonal` neu und nimmt nur Züge mit **streng
   sinkender Verstoßzahl** an. Zusätzliche Wächter: kein neuer Hindernis-Treffer
   (I1), keine neue Kreuzung (Ratchet), kein Umweg (zwei globale Durchgänge:
   erst längenneutral, dann verlängernd). Ohne Layout-Änderung: camper 7→0,
   inverter 7→0, acdc 7→2, complex 25→3, camper-I2 1→0. Ein dritter Durchlauf
   („Längen-Nachlauf“) nimmt danach nur noch **kürzende** Züge an, die die
   Freigabe nicht verschlechtern — er senkt die Umweg-Kosten des Hauptlaufs
   (inverter −170,4 px, acdc −64 px, simple/camper je −32 px).
2. **Locus-Fix (`rules/portBundle.ts`).** `closestLocusArcs` ordnete im
   senkrechten Zweig die Kandidatenpunkte dem falschen Pfad zu (`hs`/`vs`
   vertauscht) ⇒ `arcAt` → `NaN` ⇒ legitime Bündel-Nähe zählte als I3
   (gemessen complex: `e-fuse-fridge ↔ e-fuse-fan`, 2 px, Bögen 38/40 im
   68-px-Korridor). Fix + zwei Regressionstests (positiv/negativ).
3. **Korridor-Kapazität (`rules/portCapacity.ts`).** Neues Regelmodul mit den
   Formeln `stubMin + (K−1)·laneGrid` (nötig) und `1 + ⌊(frei − stubMin)/laneGrid⌋`
   (Kapazität). `TEMPLATE_AUTARK` (Referenzplan `complex`) hatte am Minus-Port
   48 px freien Korridor für vier Leitungen (nötig 72 px) ⇒ zwei
   4-px-Parallelläufe (`e-auto-2↔e-auto-7`, `e-auto-3↔e-auto-8`). Vorlage
   korrigiert: `busbar-plus` 500→496, `busbar-minus` 680→688 (kein Bündel der
   sechs Pläne über Kapazität; Test + dokumentierte Ausnahmeliste für camper).
4. **Messwerte nach der Änderung.** Kreuzungen **1/4/2/2/6/25** (complex
   27→25, simple 2→1, camper 5→4; `CROSSING_RATCHET` nachgezogen); Länge
   2665/3677/3200/3710/5646/8646 px — Summe 27 798,8 → 27 544,4 px (−254,4 px,
   −0,9 %), einziger Zuwachs `complex` 8601,6→8645,6 (+44 px, Preis der
   Vorlagenkorrektur), größte Senkung `inverter` −170,4 px (`BASELINE_PX`
   nachgezogen). Versatz-Matrix I3 25/26/0/10/24/0 statt 130/469/45/75/180/1225,
   I2 0/6/0/0/2/0 (`SHIFT_RATCHET` nachgezogen). Nebenrechnungen, die mitziehen
   mussten: Port-Bündel-Paare complex 15→12 (Σ 47→44,
   `portBundleModel.test.ts`), Domänen-Sonde `tooClose` Σ 23→16
   (`domainProbe.test.ts`), engstes gemischtes Paar 0,8 px → 12 px. Der
   ADR-0031-Restfall (`solar`, `e-auto-1↔e-auto-10`) ist jetzt ein legitimer
   Port-Bündel-Fall; der Nachfolgetest prüft das positiv und stellt einen
   synthetischen Ecken-Kontakt ohne gemeinsamen Port als Gegenprobe daneben.
   Stress-Szene p02: Kreuzungen 5→3, Clearance-Verstöße 20→2, Länge 7268 =
   Baseline.
5. **Neuerfassungen.** `knownPlans/*.json` (AutoWire/Electrical byte-identisch
   außer `complex`, dort AutoWire wegen der Vorlagenpositionen; Routen
   geändert: simple 3/9, camper 4/12, solar 1/11, inverter 3/10, acdc 3/14,
   complex 16/23) und `scripts/regression/goldenLayouts.json` + SVG p02
   (Begründung s. o.: messbar besser, nicht schlechter). Beide Pfade sind im
   PR zu begründen.
6. **Verworfene Auswahlregeln** (dokumentiert, damit sie nicht wiederkehren):
   „bester Kandidat statt erster Treffer“ (größter Abbau / kleinstes Delta /
   größter Abstand) lässt `complex` mit einem Rest-I3 stehen — gemessen, nicht
   geschätzt.
7. **Laufzeit (Punkt 1 mit Punkt 2 versöhnt).** Der erste Einbau des
   Trenngangs hob das 500-Knoten-Spannkanten-Szenario auf 10 901 ms (Kriterium
   des Auftrags: < 10 s) und das dichte 250-Knoten-Szenario von 291 ms auf
   10 939 ms. Ursache waren drei getrennte Durchgänge über jedes Segmentpaar,
   volle Pfad-Bilanzen je Kandidat und ein Hindernis-Scan je Kandidat über alle
   Bauteile. Gemessene, ergebnisidentische Gegenmaßnahmen: EIN
   Klassifikations-Durchgang je Paar (`measureBetween`), Hüllbox-Vorprüfungen
   auf Pfad- und Bauteilebene, „vorher"-Bilanz je Zug einmal statt je Kandidat,
   Frühausstieg, Längenprüfung vor den abgeleiteten Objekten, entfallene
   Abstands-Summe (wurde nicht mehr gelesen). Ergebnis (Median,
   `npm run perf:route-scaling` / `benchmarks/routeAllWorstCase.probe.ts 500`):
   **500 Knoten 10 901 → 5 741 ms** (Stand ohne Trenngang 5 110 ms), **250 Knoten
   dicht 10 939 → 2 568 ms**, Kette 10/50/100/250/500 = 1,7/13,7/13,7/62,0/198,5 ms.
   Beweis der Ergebnisgleichheit: goldene Meister byte-identisch,
   `test:regression` unverändert (53), Audit-Zahlen unverändert (I1–I7 = 0,
   dieselben Längen/Kreuzungen). Ein Zwischenweg — nur gegen die
   „Änderungs-Region" bilanzieren — war schneller, aber NICHT ergebnisidentisch
   (Stitching verschmilzt kollineare Segmente, und der Klassifikator zählt je
   Segmentpaar: acdc I2+I3 = 3, complex 7, Kreuzungen 26) und wurde verworfen.
8. **Neue Tests.** `components/edges/utils/separation.test.ts` (8 Fälle:
   Determinismus, Eingabereihenfolge, Fixpunkt, feste Ports, keine neuen
   Hindernis-Treffer, Kreuzungs-Wächter, Schwellenverhalten),
   `scripts/routing/portCapacity.test.ts` (5 Fälle: Token-Arithmetik,
   Monotonie, gemessener Anlass, Referenzplan-Bündel + Ausnahmeliste), zwei
   neue Locus-Fälle in `lib/routing/rules/portBundle.test.ts`.

## 2026-10-14 — Globales Routing, Worker und Port-Stummel-Korrektur (Draft)

- Normalisiertes Transfermodell, abbrechbarer Worker, Generation/Revision-Guard und
  atomare Veröffentlichung mit revalidiertem Vorgänger; klare Pending/Stale/Error-Zustände.
- Fehlende Routen, falsche Endpunkte/-richtungen, fehlende gemessene Handles und
  Rückkehr durch Anschlussgeräte werden nicht mehr als gültig veröffentlicht.
- Separations-Nachlauf konnte in `complex/e-auto-2` den Top-Stummel entfernen;
  Richtungs-Veto plus gemeinsame Lane-Propagation/-Tausch behebt die Ursache.
- Bewusster Recapture nur `knownPlans/complex.json`, vier Routing-Kanten, keine
  elektrischen Daten. Kreuzungen 25→24, Länge unverändert, Biegungen 53→54 wegen
  wiederhergestelltem Pflicht-Stummel. Kreuzungsratchet 25→24 verschärft.
- Explizites begrenztes Rip-up ohne Geräteverschiebung; keine Elektro-Semantik geändert.
- Recherche/Experimente und verbleibende Freigabekriterien: `docs/routing/`.

## 2026-10-19 — Vorlagenwerte im Golden Master (Nachtest Bug 2)

Bewusste Neuerfassung nur von `knownPlans/camper.json` (Eingabe `TEMPLATE_MINIMALIST`)
und `knownPlans/complex.json` (Eingabe `TEMPLATE_AUTARK`). Anlass: die Vorlagen
starteten mit 0 h / 0 V, der Prüfstand meldete deshalb „Nicht bestanden“.

- camper: Verbraucher bekommen Nutzungsdauer (Kühlbox 8 h, LED 4 h, USB 2 h).
  Keine Kabel-, Sicherungs- oder Routing-Änderung.
- complex: dieselben Nutzungsdauern; Solarmodul trägt Arbeitspunkt 31 V / 12,9 A
  sowie Voc 37 V / Isc 13,7 A; MPPT trägt `maxPvVoltage` 75 V. AutoWire dimensioniert
  danach den angenommenen Solar-Strang `e-auto-6` mit 16 mm² statt 25 mm² und die
  Sicherung der Solar-Kante `e-solar-charger` mit 25 A statt 50 A (Strangstrom
  statt eines aus fehlender Spannung abgeleiteten höheren Stroms). Querschnitt
  dieser Kante bleibt 25 mm². Routing-Stufe und Electrical-Stufe des Golden
  Masters bleiben byte-gleich; die übrigen vier Pläne sind unverändert.

## 2026-10-23 — Audit-Behebung Runde 1 & Runde 2 (Sicherheit, Domänenlogik, Vorlagen, Routing & UX)

Systematische Behebung aller bestätigten Befunde aus Audit-Runde 1 und Runde 2 ohne Änderungen an gesperrten Token-/Invarianten-Dateien (`lib/routing/tokens.ts`, `invariants.ts`, `finalValidation.ts`, `costModel.ts`, `generation.ts`):

- **Windows-Dateisystem & Build-Stabilität:** Case-Collision zwischen `PlanerSeoContent.tsx` und `planerSeoContent.ts` durch Umbenennung des Datenmoduls auf `planerSeoTexte.ts` sowie CI-Wächter `scripts/ci/caseCollision.test.ts` behoben; `next` auf `16.4.3` aktualisiert (`npm audit` = 0 Schwachstellen) und Static-Hosting-CSP/Security-Headers gemäß ADR 0038 (`app/layout.tsx`, `public/_headers`) ergänzt.
- **Laufzeit-Härtung & Persistenz (K3, H5, N7, N9):** Strikte Wertebereichs- und `allowZero`-Validierung in `lib/nodeSchema.ts` und `lib/edgeSchema.ts`, defensive Guards in `currentFlow.ts` und `powerPath.ts`, Längenprüfung vor `#plan=`-Erzeugung (`SHARE_HASH_MAX_LENGTH`), zweistufige `ErrorBoundary` mit Plan-Reset-Notausgang (`PlannerCrashFallback.tsx`, `app/planer/error.tsx`), inhalts- und positionssensitives `isStarterPlan`, Zwischenablage-first beim Teilen ohne ungewolltes Überschreiben der Browser-URL sowie Erhalt von `utm_*`-Parametern beim Bereinigen von Einstiegs-URLs.
- **Elektrische Domänenlogik & Vorlagen (K1, K2, H1, H2, H6, H7, M1, M3, M7, M9, N4):** Starterbatterie (`role: 'starter'`) aus Autarkie-Kapazität ausgeschlossen, Doppelzählung von Solarmodulen hinter MPPT-Reglern in der Ladezeit behoben, Wechselrichter-Eigenverbrauch (`idleWatts`) im Tagesverbrauch berücksichtigt, galvanische Trennung über DC-DC-Lader bei 12-V-/24-V-Mischsystemen in `ELE-008` anerkannt, Hochstrom-Auslegung bis 2×70 mm² Parallelpfad geöffnet, `ampacityValues` in `WarningCenter.tsx` auf echte Fehlerursache („Sicherung überlastet“ statt „Leitung im grünen Bereich“) umgestellt, `referenceEdge` in `circuitTrace.ts` auf den unmittelbaren Zweigpfad korrigiert und alle drei kanonischen Vorlagen (`TEMPLATE_MINIMALIST`, `TEMPLATE_KASTENWAGEN`, `TEMPLATE_AUTARK`) elektrisch (`failed = 0`) und geometrisch (`I1–I7 = 0`) saniert.
- **Live-DOM-Routing, AutoWire & Geführter Modus:** Außenbündige 48×48-px-Touch-Hitboxen in `normalizeHandleBox` (`nodeGeometry.ts`, `ROUTING_TOKENS_VERSION = 4`) auf den Kartenrand-Anker normiert, Korridoraufweitung bei dichten LR-Spannkanten in `applyAdvancedLayout` (`routingV2Adapter.ts`), ehrlicher Status in `optimizeCurrentCableRoutes` (`cableRouteStore.ts`), sichtbarer Text auf `RoutingStatusBadge`, ehrliches AutoWire-Prüfbanner in `ExpertPanel.tsx` und Freigabe-Sperre in Schritt 5 (`GuidedPlanRail.tsx`) bei offenen Prüf- oder Trassenkonflikten.
- **Bewusste Golden-Master-Neuerfassung (`knownPlans/camper.json`, `knownPlans/complex.json`):** Ausgelöst ausschließlich durch die fachlichen Vorlagen- und AutoWire-Dimensionierungskorrekturen (`TEMPLATE_MINIMALIST` Masseleitung 16 mm² + ATO-Zweigsicherungen; `TEMPLATE_AUTARK` realistische Verbraucherwerte 1800 W Induktion / 2500 W Wechselrichter, 50 mm² Batteriezweig, DC-Minus-Rückführung am AC-Ladegerät). Alle vier synthetischen Referenzpläne (`simple`, `solar`, `acdc`, `hbridge`) bleiben unverändert grün.
- **Eingabe, Overlays, Barrierefreiheit & Stückliste (H3, H4, M5, M6, M10, M11, N1, N2, N5, N6, N8, N12):** Tausenderpunkt-Erkennung (`1.000` → `1000`) in `lib/units.ts`, Fokus-Rollback bei ungültigen Zwischenständen und Leistungsobergrenze in `ValidatingInput.tsx`, freier Dokument-Scroll zum Ratgeberteil + Impressum/Datenschutz auf `/planer/`, kollisionsfreie Stapelung von `Ansicht` und `Aktueller Status` inkl. Panel-Innenabstand beim `fitView`, 44-px-Kanten-Trefferzonen, klappbare `UNVERIFIED`-Sammelgruppen in `WarningCenter.tsx`, deutsches Dezimalkomma sowie sortierte Stückliste inklusive Sicherungseinsätzen, Rohrkabelschuhen, Hauptschalter-Empfehlung und karosseriemasse-bewusster Rückleiterlogik.

## 2026-10-28 — Rechenfehler-Audit: MPPT-Ladepfad, AC-Ladegerät und Modellgrenzen

Behebung der im Audit über 29 realistische Pläne bestätigten Rechenfehler. Die
Golden-Master-Neuerfassung betrifft ausschließlich die elektrischen Werte von
`knownPlans/solar.json`, `knownPlans/acdc.json` und `knownPlans/complex.json`;
die Routing-Stufe bleibt byte-gleich. Anlass:

- **MPPT-Ladepfad:** Der MPPT-Ausgang wird jetzt auf Batteriespannung gerechnet
  (`P_PV / (U_Akku · η)`, gedeckelt durch den Regler-Nennstrom) statt mit dem
  Panelstrom (`P_PV / 18 V`). Bei 12,8 V war der Ladestrom ~32 % zu niedrig
  (Ladekabel/Sicherung unterdimensioniert), bei 48 V ~170 % zu hoch.
  `complex`: `e-auto-7`/`e-charger-busbar` 22,22 → 32,89 A, MPPT-Kabel
  6 → 10 mm², Sicherung 25 → 40 A. `solar`: Batterie-/MPPT-Kabel 2,5 → 4 bzw.
  4 → 6 mm², Sicherung 15 → 20 A, kumulierte Spannungsfälle entsprechend.
- **AC-Ladegerät:** Der AC-Eingangsstrom wird aus der DC-Ladeleistung
  (`amps · U_Akku / 230 / η`) statt aus dem DC-Ausgangsstrom (`amps`) gebildet.
  `acdc`: 25 → 1,55 A, AC-Kabel 6 → 2,5 mm², Sicherung 25 → 5 A; `solar`:
  AC-Kabel 4 → 2,5 mm².
- **Weitere Behebungen ohne Golden-Master-Wirkung:** `sizeCable` reicht den
  `outside-model`-Status der Belastbarkeitstabelle durch (200 A/0,5 m ist keine
  70-mm²-Empfehlung mehr); `getSystemVoltage` liest `nominalVoltage` nur noch an
  der Vorrangbatterie; Chemie-Normalisierung (`agm`, `Blei`) für DoD, Peukert
  und Innenwiderstand; BMS-Ladegrenze richtungsunabhängig über die
  Strombeiträge; DOM-002/TOPO-001 nehmen die legale Solar-Reihenverbindung aus;
  Ladezeit 0–100 % nutzt die Nennkapazität; `batterySizing.sufficient` prüft die
  Autonomietage; BOM zählt AC-Schutzorgane je Stromkreis; Solar-Deckung bezieht
  den 1,15-Ladeaufschlag ein; PWR-001 rechnet 230-V-Lasten mit
  Wechselrichter-η und meldet vollständig fehlende Verbraucherwerte; AMP-005
  prüft das nächstgelegene vorgelagerte Organ; AMP-004 prüft Solar-Sicherungen
  nicht mehr gegen den Batterie-Bank-I_k.
- **Nicht Teil dieses Schnitts:** vollständige Einbauort-Dämpfung für
  AMP-004-Zweigsicherungen, 24/48-V-Spannungsfallbudget in der Anzeige,
  Serien-/Parallel-Solarstrom auf der Panel-Seite und AC-Durchgangsmodell.

## LEDGER 2026-11-03 (14) — P4: Gates, Baselines, Bild-Sitemap

**Visuelle Baselines bewusst erneuert.** Die 22 auf `main` (`e0c2cfc`) bereits
freigegebenen Pixel-Baselines wurden übernommen, nicht mit dem in der Sandbox
verfügbaren Lambda-Chromium neu erzeugt. `visual.spec.ts` und
`visual-de-pixel.spec.ts` sind damit **76/76 grün**; die 17 zuvor roten
Screenshot-Vergleiche sind erledigt.

**Lighthouse-Budget M11-5.** Neu `scripts/ci/lighthouseGate.ts`: prüft den
gebauten Export über einen gzip-Server (wie GitHub Pages) gegen `BUDGETS` für
Performance, A11y, Best Practices, SEO, LCP und CLS. `pruefeBudgets()` ist rein
und ohne Browser in `scripts/ci/lighthouseGate.test.ts` getestet; ein fehlendes
Audit gilt als Verstoß, nicht als Bestehen. `npm run perf:lighthouse` ist lokal
ein hartes Gate und hier grün (Vergleich 99/100/100/100, LCP 1,5 s, CLS 0).
In `quality.yml` läuft der Schritt als Berichtsgate im nicht-blockierenden
Visual-Job; `docs/ci/workflows/quality.yml` bleibt 1:1 synchron. Das höhere
CLS-Limit für die Startseite (0,25) steht ausdrücklich im Budget und
beschönigt den vorbestehenden Font-Swap nicht.

**Bild-Sitemap und ImageObject.** Neu `lib/seo/bildSitemap.ts`: die EINE Liste
auslieferbarer Bilder, leer bis eigene Fotos mit geklärten Rechten vorliegen.
`app/sitemap.ts` schreibt `images`, `webPageNode()` verschachtelte
`ImageObject`-Knoten aus derselben Liste. Verschachtelt statt als Top-Level-
Knoten, weil `json-ld-inventar` je Typ genau einen Knoten erwartet und eine
Seite mehrere Bilder haben kann. `og:image:alt`/`twitter:image:alt` waren
bereits Teil der Exportprüfung. 19 neue Tests sichern die Regeln; ohne
freigegebene Bilder bleibt die Sitemap bitidentisch zum vorherigen Stand.

**Invarianten:** Keine KI-Platzhalter in der Auslieferung, keine erfundenen
Bild-Adressen, keine Änderung an Routing, Electrical oder Rechner-Formel.
`npm run check`, `npm run build`, `npm run seo:audit` und die visuellen Specs
grün. Offen bleiben die eigenen Fotos (P2), Ads-/Search-Console-Setup, die
vorbestehende CLS der Startseite und global ungenutztes CSS/JS. Kein
Ranking-/CPA-Versprechen.

## LEDGER 2026-11-03 (13) — Browser-Verifikation nachgeholt

**Anlass:** Der Betreiber hat verlangt, die nötigen Werkzeuge selbst zu
beschaffen und alles im Browser zu prüfen. `cdn.playwright.dev` und
`storage.googleapis.com` sind blockiert; ein Chromium 153 (headless shell)
wurde daher aus dem npm-Paket `@sparticuz/chromium` geholt, mit den
mitgelieferten NSS-Libs, Fonts und `LD_LIBRARY_PATH`/`FONTCONFIG_PATH`
lauffähig gemacht und über den vorhandenen Haken
`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` in Playwright 1.63 eingebunden.
Lighthouse 13.6 kam ebenfalls aus dem npm-Registry.

**Gates:** `npm run check` (298 Testdateien), `npm run build`,
`npm run seo:audit` grün. Komplette E2E-Suite über vier Projekte:
**420 bestanden, 259 übersprungen, 17 Fehler** — ausschließlich
`toHaveScreenshot`. Kein einziger Funktions-, A11y-, No-JS- oder
Responsive-Fehler. axe (inkl. Vergleich hell/dunkel), No-JS und
`prefers-reduced-motion` grün.

**Lighthouse (mit gzip, wie GitHub Pages):** Vergleichsseite **Perf 99,
A11y 100, Best Practices 100, SEO 100**, LCP 1,5 s, CLS 0, TBT 70 ms.
Startseite Perf 90 / LCP 1,2 s, aber simulierte CLS 0,194 — ein
vorbestehender Font-Swap in der Kopfzeile, ungedrosselt lokal CLS 0.

**Eigene Messreihe:** 375/768/1440 × hell/dunkel, kein horizontaler Overflow,
9 Karten + 9 Zeilen je Lauf, eine H1, keine doppelten IDs, keine
Konsolenfehler. Filter wirkt auf Tabelle und Karten (4/9), Sortierung,
Anker-Öffnung, Hover und Press im echten Browser bestätigt. Ohne JavaScript
vollständig. LCP 148 ms / CLS 0,0065 / INP 32 ms lokal ungedrosselt.

**Während der Prüfung behoben:** Press-Feedback fehlte auf den Filter-/
Sortierknöpfen. Neue Reduced-Motion-geschützte CSS-Regel setzt
`scale: var(--press-scale)` bei `:active`, ohne die Farb-Transition zu
überschreiben; neu gebaut und im Browser gegengeprüft.

**Zwei offene Baseline-Gruppen (nicht überschrieben):** 8 × `impressum`
light/dark — gewollte Änderung, erwartet 1192 px, erhalten 1220 px Höhe;
9 × `design-system` — vorbestehend, Baseline 400 px breit gegen 375 px
Viewport plus abweichende Font-Metriken. Mit diesem Lambda-Chromium dürfen
**keine** Pixelbaselines erzeugt werden; Neuaufnahme gehört in Linux-CI mit dem
offiziellen Playwright-Browser plus optischer Freigabe.

**Details:** `docs/design-2026-11/VERIFIKATION-2026-11-03.md` mit Messwerten,
Werkzeugkette, Grenzen und acht Screenshot-Belegen im Ordner `verifikation/`.
Kein Ranking-/CPA-Versprechen; Rechtstexte sind vollständig, offen sind
Ads-Konto, Search Console und Conversion-Events als Setup/Messung.

## LEDGER 2026-11-03 (12) — Ladebooster-Vergleich fertig ausgebaut

**Anlass:** Der Betreiber will keine abstrakte Vorlage, sondern die eine
Vergleichsseite „gleich perfekt, komplett durchdacht, immersiv und ohne
Fehler". Freigabe liegt vor.

**Eine Quelle:** Neu `lib/seo/ladeboosterGeraete.ts` — neun Geräte, acht
einheitliche Attribute, Nennstrom als Zahl, Preis mit Prüfdatum, „Passt für",
Einordnung, Haken, Belege, vier Einsatzfälle. `null` ist belegt unbekannt und
wird als „nicht belegt" angezeigt. Rangliste (`tbody`), neun Karten und
`ItemList` werden daraus erzeugt; die drei handgepflegten Darstellungen und
die fünf doppelten Kompaktkarten sind entfernt.

**Struktur und Interaktion:** Kurzentscheidung mit Deeplinks, Rangliste mit
Zeilenköpfen und Legenden, identische Attribut-Reihenfolge je Karte, Anker
`#p-<id>`. `LadeboosterVergleichBehavior.tsx` filtert jetzt Tabelle **und**
Karten, sortiert nach Strom/Preis (`null` ans Ende), zählt sichtbare Geräte,
öffnet `<details>` vor Anker-Sprüngen und markiert den aktiven Abschnitt per
IntersectionObserver. Lange Kapitel sind natives `<details>` — ohne Skript
bedienbar. Rechner-Formel und alle festgenagelten Ausgaben bleiben bitidentisch.

**SEO:** `StructuredDataType` um `ItemList` erweitert; `itemListNode()` in
`lib/seo/jsonLd.ts` baut genau einen Knoten mit neun verschachtelten
`Product`-Einträgen, ohne Preise/Bewertungen/fremde Adressen. `SeoPage`
nimmt `extraJsonLdNodes` auf, `app/camper-elektrik/[slug]/page.tsx` übergibt
den Knoten nur für `ladebooster`. Inventar kündigt ihn an; `json-ld-inventar`
und `json-ld-adresse` bleiben grün. Vier interne Verweise statt null.

**CSS:** Der globale Import in `app/layout.tsx` ist weg; das Stylesheet hängt
am Bauteil und lädt im Export nur auf dieser Route (ein zusätzlicher Chunk,
nachgemessen). Neue Regeln für Zeilenköpfe, Werkzeugleiste, Legenden,
Vertiefung, Hover-Zeilen; Bewegung bleibt hinter den globalen
`prefers-reduced-motion`- und `@media (hover: hover)`-Regeln. Bewusst keine
zweite sticky Ebene.

**Tests:** 13 neue Daten-/Schema-Tests, 12 Komponententests, plus die
bestehenden Pins (H2, Tabellenname, Filter-Knopf, Rechner-Ausgaben, externe
Belege). `npm run check` (297+ Testdateien) und `npm run build` inklusive
Exportprüfung grün. Im Export nachgemessen: neun ItemList-Positionen, neun
Karten, keine doppelten IDs, keine Anker ohne Ziel, eine H1.

**Invarianten:** Keine Routing-/Electrical-Semantik, keine Rechner-Formel,
keine e2e-Erwartung geändert oder gelöscht. Kein Code aus den Anhängen
kopiert. Keine Fotos eingesetzt (eigene Aufnahmen fehlen). **Nicht geprüft:**
Browser-Render, 375/768/1440, Dark Mode, axe, Lighthouse — keine
Browser-Binaries. Die acht Impressum-Pixel-Baselines bleiben veraltet (11).
Korrektur 2026-11-03: Datenschutzerklärung in diesem Baum vollständig, keine
Cookies → kein CMP nötig; offen sind Ads-Konto/Search-Console/Conversion-Events.
Kein Ranking-/CPA-Versprechen.

## LEDGER 2026-11-03 (11) — Wissen der Anhänge in diesem Repo angewandt

**Anlass:** Der Betreiber hat die Impressumsangaben aus den beiden
Agenten-Sitzungen ausdrücklich freigegeben und verlangt, das gesamte Wissen
dieser Sitzungen hier als verbesserte Version umzusetzen statt es nur zu
dokumentieren.

**Impressum (P0, teilweise erledigt):** `lib/siteLegal.ts` enthält jetzt alle
fünf Felder (`Jonas Rieckhoff`, `Franzosenkoppel 46`, `22547 Hamburg`,
`kontakt@12v-planer.de`, `contentResponsible` mit Name und Anschrift
derselben Person). Der Anbieter ist eine natürliche Person — Feldbezeichnung und
Modulkommentar sagen jetzt, dass ein Rechtsformzusatz nur bei juristischen
Personen nötig ist. Die drei betroffenen Testsuiten arbeiten mit einer eigenen
Platzhalter-Fixture statt den Baumzustand vorauszusetzen; `lib/siteLegal.test.ts`
pinnt die freigegebenen Werte. `scripts/ci/verifyLegalNotice.ts` und
`.github/workflows/deploy.yml` stellen den Wächter von `warn` auf `block` — bei
vollständigen Angaben grün, bei jedem Rückfall stoppt der Deploy. Die
1:1-Spiegelkopie in `docs/ci/workflows/deploy.yml` ist mitgezogen, weil
`scripts/ci/workflows.test.ts` die Übereinstimmung als Gate prüft.

**Vergleichsseite (Wissen aus Anhang B, hier neu gebaut):**
`app/camper-elektrik/[slug]/page.tsx` hängt `LadeboosterVergleich` nicht mehr als
`children` hinter die Abschnitte, sondern über `afterHeader` **vor** die
Ratgeber-Abschnitte; `SeoPage` dokumentiert den Slot für beide Zwecke. Die zwei
sichtbaren Kacheln „Eigenes Foto folgt" sind entfernt, ihre Aussage steht als
Text mit internem Verweis auf den Kabelquerschnitt-Rechner, die toten
`lb-photo-*`-CSS-Regeln sind gelöscht. Die falschen Dateikopf-Zusagen in
`lib/seo/jsonLd.ts` („keine Preise — es gibt sie in Camp nicht") und
`lib/seo/content/ladebooster.ts` („Kein Markenvergleich") beschreiben jetzt den
tatsächlichen Zustand: Preise und neun Marken sind sichtbar, stehen aber bewusst
nicht im Schema.

**Regression:** `components/seo/SeoPage.test.tsx` (Slot-Reihenfolge), neu
`app/camper-elektrik/[slug]/page.test.tsx` (Vergleich ist die erste H2 der
Route), `components/seo/LadeboosterVergleich.test.tsx` (keine Foto-Platzhalter,
interner Verweis vorhanden).

**Invarianten:** Kein Code aus den Anhängen kopiert, keine Routing-/Electrical-
Semantik berührt, keine Rechner-Formel und keine festgenagelten
Rechner-Ausgaben geändert, keine e2e-Erwartung gelöscht. Das vollständige
Vergleichs-Template und die 24 Inhaltsseiten aus Anhang A sind **nicht**
gebaut — eigene Features mit eigener Freigabe.

**Bekannte offene Gates:** Die acht Pixel-Baselines
`tests/e2e/visual.spec.ts-snapshots/route-impressum-*` zeigen noch die
Platzhalter-Texte und sind durch die echten Angaben veraltet; Neuaufnahme auf
Linux-CI nötig. Hier sind keine Browser-Binaries installiert, das visuelle Gate
ist **nicht** geprüft. Korrektur 2026-11-03: In diesem Baum ist die Datenschutzerklärung bereits
vollständig und die Seite setzt keine Cookies; Rechtstexte sind damit erledigt.
Offen sind Ads-Konto, Search Console und Conversion-Events (Setup/Messung).
Kein Ranking-/CPA-Versprechen.

## LEDGER 2026-11-03 (10) — Zwei externe Anhänge eingearbeitet (Doku, kein Verhalten)

**Anlass:** Am 2026-11-03 wurden zwei exportierte Agenten-Sitzungen zum selben
Repo hochgeladen („Nischenforschung und Content-Ausbau", „Ladebooster
Vergleichsplan erstellen"; je ~59.000 Zeilen). Sie sollten in die laufende
Konzeptarbeit einfließen.

**Was passiert ist:** Verdichtung in
`docs/design-2026-11/ANHAENGE-INTEGRATION-2026-11-03.md` mit Herkunft, Zahlen,
Abgleich gegen diesen Checkout (`af7f646`; `353efd5` hier unbekannt) und einer
Liste bewusst nicht übernommener Punkte. 28 zusätzliche Hero-Motive und 28
Diagramm-Briefings liegen in
`docs/design-2026-11/FOTOMOTIV-ERGAENZUNG-2026-11-03.md`; `BILDRECHTE.md` und
`DESIGN-KONZEPT-2026-11.md` (§4.1, neuer §11, Anhang-Links) verweisen darauf.

**Invarianten:** Kein Code, kein Commit, kein Merge aus den Anhängen. Beide
Sitzungen enden mit Fehler/Kompaktierung, in A steht „nicht committet und nicht
gepusht". Fremde Gate-Ergebnisse (67 Seiten, 3.775 Tests) gelten nicht für
diesen Baum. Die Rohdateien (7,5 MB Thinking-/Tool-Blöcke, lokale Pfade,
Betreiberangaben) sind nicht im Repo. `lib/siteLegal.ts` blieb in diesem Schritt noch unverändert mit fünf
Platzhaltern; die Eintragung und Freigabe erfolgte danach in LEDGER (11).

**Kein Verhalten geändert**, deshalb keine Routing-/Electrical-Gates und keine
optischen Baselines nötig. Kein Ranking-, Traffic- oder CPA-Versprechen
übernommen.

## LEDGER 2026-11-02 (9) — Designkonzept 2026-11, P1: Bildvertrag statt Bildverbot

**Anlass:** Das Konzept „Werkstattprotokoll“ ersetzt die bildfreie Startseite
durch eigene Fotografie als Beleg. P1 ist freigegeben, aber es liegen noch
keine Aufnahmen vor — es durfte also kein Bild ausgeliefert werden.

**Änderung (Fundament, keine sichtbare Renderverschiebung):**
`app/globals.css` erhält sieben Tokens in `:root` und `.dark`
(`--image-outline`, `--motion-*`, `--press-scale`, `--ease-*`), zwei
Bewegungs-Primitives hinter `prefers-reduced-motion: no-preference` und
`@media (hover: hover)` sowie die Bildklassen. Neu ist
`components/brand/ContentImage.tsx`: einzige erlaubte `<img>`-Stelle,
`<picture>` mit vorgefertigten AVIF-Varianten, JPEG-Fallback, `sizes`,
`alt`, feste Maße, `<figcaption>`, LCP-Priorität. `app/page.test.tsx` stellt
vom Bildverbot auf einen Bildvertrag um (ein H1, jedes Bild mit
Alt/Maßen/Bildunterschrift). `app/page.tsx` und `PlanPreview.tsx` tragen nur
korrigierte Kommentare, keine geänderte Ausgabe.

**Invariante:** `lib/designTokens.test.ts` (Tokens in hell und dunkel,
`transition-property` statt `all`, Hover nur bei hover-fähigem Zeiger) und
`ContentImage.test.tsx` (RTL-Vertrag plus statischer Guard gegen rohe
`<img>`-Tags in `app/` und `components/`). Keine Routing-, Electrical- oder
Planer-Semantik berührt.

**Offen:** P2 setzt das Hero-Foto erst nach eigenen Aufnahmen und
`BILDRECHTE.md` ein; die optischen Gates (Screenshots 375/768/1440, LCP/CLS,
axe, Lighthouse) gehören zu P2/P4 und sind für P1 nicht behauptet.

## LEDGER 2026-11-04 (Nachlauf) — 230-V-Modellgrenzen explizit abgesichert, AutoWire-Einzelbegründung

**Anlass:** Aus dem P0-Sprint blieb der 230-V-Punkt der P0-Tabelle bewusst
ausgeklammert (nicht Teil der drei Sprint-Aufgaben). Der Nachlauf sollte die
Lücke entweder schließen oder **explizit absichern**; gewählt wurde die zweite
Variante ohne neue Features (`AGENTS.md` Zeile 95).

- **Keine Neuarchitektur:** Keine L/N/PE-Kanten, kein Netzform-, Umschalt- oder
  Rückspeisemodell, keine normgeprüfte Abnahme. Das einleiterige Modell bleibt.
- **Prüfbares Gate:** `NET-003-ac-model-scope` in `lib/verify/acScope.ts`,
  `RULE_MATRIX` (30 Regeln), `runPass5` (zehn Checks), `ENGINE_LIMITATIONS`
  (siebter Eintrag). Drei Stufen: rechnerisch bewertet / mit Annahmen bewertet /
  nicht überprüfbar. Neun strukturierte Einzelpunkte in `details.acScopeItems`.
- **Sichtbar:** Warn-Zentrale (`ac-scope-items`), Bauteil-Inspektor
  (`inspector-230v-scope-note`), Kabel-Inspektor (`edge-230v-scope-note`),
  Prüfbericht/Prüfsiegel. Keine elektrische Rechnung in der UI (Regel D).
- **Verdikt:** 230-V-Plan ⇒ `INCOMPLETE` (UNPROVABLE), 12-V-Plan ⇒ `COMPLIANT`
  mit `NET-003` in `skippedRules`. Kein stiller Fallback (Regel M).
- **AutoWire-Einzelbegründung:** siehe LEDGER 2026-11-04 (3).
- **Regression/Ledger:** Verhalten geändert (neue Regel, neue Ereignisse) ⇒
  bestehende Verträge in `pipeline.test.ts`, `protection.test.ts`,
  `verificationWarnings.test.ts` und `VerificationSeal.test.tsx` **verschärft**
  statt aufgeweicht; neue Suite `lib/verify/acScope.test.ts`. Golden Master und
  Regressionspläne werden nicht neu erfasst.
- **Doku:** `docs/AC-230V-MODELLGRENZEN.md` (Datengrundlage, drei Stufen,
  Einzelpunkte, Tests, offene Punkte), `docs/ai/KNOWN-PROBLEMS.md`
  (`AC-230V-001`), `docs/ai/VALIDATION-CONTEXT.md` §8.3, Abnahmebericht §10.
- **Nachtrag (Klartext-Vertrag):** Die technische Einzelliste der Warn-Zentrale
  steht unter „Warum? Technische Details"; das Primärpanel nennt nur die Anzahl
  in Klartext. Grund: `tests/e2e/fresh-session-retest.spec.ts` verbietet
  Rohkennungen (`I_[bnz2]`, `AMP-\d{3}`, `(In ≤`) im sichtbaren Prüfpanel und
  in den Modellgrenzen. `WarningCenter.test.tsx` pinnt das mit der echten
  `AC_230V_SCOPE_ITEMS` (keine handgeschriebene Fixture).

## LEDGER 2026-11-04 (3) — AutoWire: Vorher/Nachher je Leitung im Review

**Anlass:** Der Review-Dialog nannte nur Sammelzahlen und eine Sammelnote für
eigene Verlegebedingungen. Eine geänderte Sicherung oder ein geänderter
Querschnitt war vor der Übernahme nicht **je Leitung** nachvollziehbar.

- **Neue reine Projektion** `lib/autoWire/reviewDiff.ts`:
  `autoWireEdgeDiff(previous, proposed, nodes, conflicts)` liefert je Leitung
  `before`/`after` (Querschnitt, Sicherung, Bedingung, Domäne, Gültigkeit),
  Status (`new`/`changed`/`unchanged`/`removed`), Begründungen und die
  namentlich zugehörigen Konflikte des Reports. **Keine elektrische Rechnung**
  (Regeln A/D/M): die Werte kommen aus `edge.data`, die I_z-Herkunft aus
  `cableSizingFor`, die Gründe aus Feldvergleich und `AutoWireReport`.
- **Anzeige** `components/planner/AutoWireReviewModal.tsx`: klappbare Tabelle
  mit stabiler Sortierung, `data-testid="autowire-edge-diff"` und
  `autowire-edge-row` (`data-edge-id`, `data-status`). Vorher = aktueller Plan
  aus dem Store; `previousEdgeCount` prüft die Konsistenz — bei Abweichung
  werden **keine** Vorher-Werte erfunden, sondern ein Hinweis gezeigt.
- **Keine Store-Schema-Änderung:** `autoWirePreview` bleibt unverändert; die
  Vorher-Kanten werden aus dem aktuellen Zustand gelesen. Damit bleiben die
  Persistenz-, Import- und Store-Verträge unberührt.
- **Regression:** `lib/autoWire/reviewDiff.test.ts` (7) und vier neue
  `AutoWireReviewModal.test.tsx`-Fälle. Golden Master, Regressionspläne,
  Routing-Audit und Perf-Gate sind von der reinen Anzeigeänderung nicht
  betroffen; sie werden im Abnahmebericht §10 trotzdem erneut ausgeführt.
- **Bewusst nicht geändert:** kein Sizing, keine Topologie, keine Auto-Ableitung
  einer „besseren" Sicherung, keine neue Begründung aus angenommenen Strömen.

## LEDGER 2026-11-04 (4) — Klartext-Vertrag im AutoWire-Review (CI-E2E-Befund)

**Anlass:** Erster CI-Lauf auf PR #601 (Head `094862a`): `Quality Gate /
End-to-End (Playwright)` = fail. Das Job-Log liegt auf einem im Sandbox nicht
erreichbaren Azure-Blob-Host, aber die Check-Run-Annotations nannten den **einen**
fehlgeschlagenen Fall: `tests/e2e/mobile-geometry.spec.ts:844` („Auto-verbinden
abbrechen … der Dialog spricht Klartext“) mit
`expect(dialog.innerText()).not.toMatch(/AUTO-[A-Z0-9-]+|%20|auto-node:|ul248-classT|\bi2A\b/)`.
Ergebnis des Laufs: 360 passed / 259 skipped / 1 failed (26,3 min). Ursache war
die in (3) ergänzte Tabelle „Änderungen je Leitung“: die Spalte Begründung
schrieb `<strong>AUTO-BMS-000:</strong>` vor den Konflikttext.

**Verhalten:** Regel-IDs bleiben maschinenlesbar (`data-rule-id` am `<li>`),
stehen aber nicht mehr im sichtbaren Klartext. Leitungslabel und technische
Kanten-ID laufen zusätzlich durch `toPlainGerman`, damit `auto-node:` und
URL-Kodierung auch bei fehlenden Bauteil-Labels nicht im Dialog erscheinen.
Konflikttexte liefen bereits durch `toPlainGerman`. **Keine** Änderung an
`lib/`, am Store, an Sizing, Topologie oder Persistenz (Regeln A/D/M unberührt).

**Regression:** `AutoWireReviewModal.test.tsx` (11 Fälle). Der bestehende Fall
prüft jetzt „kein `AUTO-…` im Text, ID am Element“ statt die ID im Text zu
erwarten; ein neuer Fall pinnt exakt den E2E-Regex gegen `dialog.textContent`
(strenger als `innerText`, weil auch zugeklappte Bereiche mitzählen), ein
weiterer zeigt, dass technische Knoten-IDs (`auto-node:…`, `%20`) als
Bauteilnamen erscheinen. Kein Test abgeschwächt (O-4), kein Skip, keine
Baseline gesenkt.

**Verfahren:** Vor dieser Änderung wurden `AGENTS.md`,
`docs/ai/ARCHITECTURE-RULES.md`, `docs/ai/CHANGE-WORKFLOW.md`,
`docs/ai/AUTOWIRE-CONTEXT.md` §7.6a/§7.8 und `docs/ai/TESTING-CONTEXT.md` §9.3
**vor** dem Code gelesen (§23). Damit ist die Reihenfolge für diesen Commit
eingehalten; die Wiederholung aus §9 Punkt 8 bei den früheren Commits bleibt
davon unberührt und protokollarisch offen.

**Doku:** `docs/ai/AUTOWIRE-CONTEXT.md` §7.6a, Abnahmebericht §10.8.

**Offen:** Der CI-Lauf auf dem neuen Head steht aus; E2E/Pixel-Baselines können
lokal weiterhin nicht ausgeführt werden (kein Browser-Binary im Sandbox).
§24-UI-DoD bleibt offen; es wird kein „E2E grün“ behauptet.

---

## LEDGER 2026-11-05 (AUD) — Produktreife-Umsetzung AUD-001…019

**Anlass:** `docs/PRODUCT-READINESS-AUDIT.md` (20 Befunde, vom Nutzer zur
Umsetzung freigegeben). Leitfrage: Kann ein normaler Camper-Besitzer seine
Elektroinstallation vollständig, verständlich und zuverlässig planen, prüfen
und dokumentieren? Dieser Eintrag zieht die Ledger-Pflicht für die gesamte
Runde nach; die Commits waren bis dahin nur mit Teil-Gates gefahren.

**Hinweis zur Historie:** Die Runde entstand mit einem Commit je Befund in
einer Sandbox-Sitzung, die später neu aufgesetzt wurde. Die Dateiänderungen
blieben vollständig erhalten, die damalige Git-Historie nicht. Die unten
genannten Kurz-Hashes bezeichnen die ursprünglichen Commits und sind in der
Historie dieses Branches nicht auflösbar; sie dokumentieren Zuordnung und
Reihenfolge. Die Gates wurden auf dem zusammengeführten Stand erneut gefahren.

**Gelesene Vorgaben vor Code (§23):** `AGENTS.md`, `agent.md`,
`docs/ai/ARCHITECTURE-RULES.md`, `CHANGE-WORKFLOW.md` §20–23,
`ELECTRICAL-CONTEXT.md`, `AUTOWIRE-CONTEXT.md`, `VALIDATION-CONTEXT.md`,
`TESTING-CONTEXT.md`, `DOMAIN-CONTEXT.md`, `ROUTING-CONTEXT.md`,
`CODE-MAP.md`, `KNOWN-PROBLEMS.md`.

### Verhalten je Befund

**AUD-001 (`c347321`) — Batteriebank über die UI erklärbar.** Neue
`components/inspector/BatteryBankSection.tsx`: Topologie-Select
(`single`/`parallel`), Bank-Name mit `datalist` aus bestehenden Bänken,
Kennwerte aus `deriveBatteryBanks`. Schreibt `bankTopology`/`bankId`, setzt bei
`parallel` die Reihen-/Parallelzähler auf `undefined`, bei `single` löscht es
`bankId`. `ambiguous-topology` wird in `useLiveValidation` nicht mehr
herausgefiltert (`BANK-AMBIGUOUS-TOPOLOGY`), `AUTO-BANK-001` nennt den UI-Weg
statt Rohfelder. **Grenze bewusst:** `series`/`series-parallel` sind nicht
wählbar; eine importierte Serien-Deklaration zeigt eine Reset-Karte.
Geschlossene Kette belegt: 2×100 Ah ohne Erklärung ⇒ zweite Batterie hat
0 Kanten; nach Erklärung ⇒ verdrahtet, Bank 200 Ah.

**AUD-005 (`b889a20`) — Semantik, keine Rechnungsänderung.** `concurrentDevices`
steuert ausschließlich die Überlast-Prüfung. `buildAcIslandWatts` summiert per
BFS über `AC_230V`-Kanten **alle** `consumer230v`; Kabel und Schutz gelten für
die volle Insel. Überschrift „Gleichzeitige Nutzung (Überlast-Prüfung)",
Klartext-Absatz, Readout, Badge-Text und Dashboard-Hinweis korrigiert.
**Auslegung unverändert konservativ** — Wächter
`lib/electricalGraph/currentFlow.concurrency.test.ts` pinnt 196,08 A
(2000 W / 12,0 V / 0,85) für alle drei Auswahlzustände.

**AUD-004 (`6d09681`) — Schaltplan im Druckbericht.**
`capturePlanImage({watermark?})` als gemeinsamer Renderer; das
Foren-Wasserzeichen erscheint nur im geteilten PNG, nicht im Übergabedokument.
Bericht bettet den Plan auf eigener Seite (`.plan-sheet{break-before:page}`),
unbeschnitten, vor der Stückliste. Fehlende Aufnahme wird benannt, nicht still
weggelassen; Data-URL escaped. `BOMModal.printReport` async mit Planstand-Wächter
über `certificate.planFingerprintHash` vs. `snapshot.assessment.planFingerprintHash`
— kein Dokument aus zwei Planständen.

**AUD-002a (`1052b20`) — Modellgrenze in der Produktkommunikation.**
`AC_230V_PRODUCT_SCOPE_NOTE` in `lib/verify/acScope.ts` als **eine** Kurzform für
Surfaces außerhalb des Berichts. Startseite zeigt sie an der Leistungszusage,
Onboarding kontextuell nur bei gewähltem „Landstrom". **Keine** neue Leiter-,
Netzform-, Umschalt- oder Rückspeiselogik (Variante b bleibt Fachprojekt).
Drift-Tests prüfen Wortlaut-Identität.

**AUD-010 (`38c7c90`) — Doku-Drift Stromquelle.** Eine Stromquelle ist
`getCableCurrents` (DC **und** AC), Ergebnis
`.byEdgeId.get(id).operatingCurrent`, `null` = Datenlücke.
`ELECTRICAL-CONTEXT.md` und `AGENTS.md` §4 umgestellt, alte Namen als
„Veraltet" markiert, §8-Verbotsliste auf den echten Stand (offen nur PWA +
Multi-Plan). Neuer Wächter in `scripts/ci/docsIntegrity.test.ts` prüft Doku
**und** die fünf Produktiv-Konsumenten. `lib/vde-standards.ts` bewusst nicht
angefasst (DO-NOT-TOUCH).

**AUD-019 (`85dd15a`) — keine geliehene Prüfaussage im Wassermodus.** Die
Statusleiste zeigte „Keine Fehler" aus **Elektrik**-Warnungen — eine positive
Sicherheitsaussage über einen ungeprüften Bereich. Jetzt „Wasser: keine
Prüfung" mit Erläuterung; der Wasser-Leerzustand nennt Druck, Durchfluss und
Querschnitte als selbst auszulegen. Kein neues Wasser-Fachmodell.

**AUD-011 (`5406863`) — Serienbank kritisch melden.** `deriveBatteryBanks`
liefert für `series` eine Bankspannung, `getSystemVoltage` nimmt die
Vorrangbatterie und `shortCircuit` schätzt rein parallel — ein importierter
Serien-Plan bekäme 24 V in der Anzeige und 12,8 V in der Auslegung. Die
Rechenkette bleibt unangetastet (DO-NOT-TOUCH + Fachprüfung); stattdessen
`BANK-SERIES-UNSUPPORTED` (kritisch) mit konkretem Ausweg. Regel M: kein
stiller Fallback.

**AUD-016/018 (`2728318`) — Pixel-Gate gefahren, eigener Fehler behoben.**
Erstlauf 102 grün / 6 Fehler (Startseite, 375/768/touch). Zuordnung geprüft
statt vermutet: `app/page.tsx` auf `7d8a464`, Neubau, gleiche Tests → 8 passed.
Die Fehler stammten aus AUD-002a. Eigentlicher Befund war UX: Der Grenzhinweis
stand vor den Buttons und schob den Haupt-CTA auf 375 px aus dem ersten
Bildschirm. Hinweis hinter die Buttons verschoben; Geometrie-Regressionstest
in `responsive.spec.ts` (Gegenprobe: alte Platzierung fällt durch).
Baselines **begründet** aktualisiert: Höhendifferenz 241 px = Hinweisblock
221 px + 20 px `margin-top`, also vollständig additiv erklärt; nur die
6 Startseiten-Baselines, Desktop byte-identisch. Ergebnis 108 passed / 0 failed.
Lighthouse: Startseite-Budget 85 → **90** (lag unter der eigenen M11-5-Zusage),
gemessen Perf 98/99/99. CLS bewusst nicht angezogen — Ursache (Font-Shift) ist
nicht behoben.

### Als Fehlbefund zurückgenommen (nicht erneut geöffnet)

- **AUD-007** Tastatur-Abnahme: `tests/e2e/planner-keyboard.spec.ts` baut den
  Mini-Plan vollständig per Tastatur; der `test.skip` gilt nur
  Nicht-Desktop-Projekten. Beleg `--project=desktop-1440` → 1 passed.
  **M11-3 in `AGENTS.md` §9 gestrichen.**
- **AUD-015** AC-Messwert-Eingang: `prospectiveIkA`-Feld,
  `prospectiveIkSource: 'declared' | 'assumed'` und der Klartext
  „angegeben/gemessen … nicht gegen eine Netzimpedanz-Annahme" existieren und
  sind getestet. Keine Umsetzung nötig.

### Grenzen — unverändert und ausdrücklich nicht zugesagt

`lib/electrical.ts`, `lib/vde-standards.ts`, `lib/shortCircuit.ts`,
`lib/acProtection.ts`, Routing-Garantien und Golden-Fixtures wurden **nicht**
verändert. Kein elektrischer Grenzwert, kein Normwert, keine Zusicherung
geändert. AUD-003 (FLRY/ISO-6722-Tabelle) bleibt offen, weil eine zitiergeprüfte
externe Quelle fehlt. AUD-002b, AUD-006, AUD-008/009, AUD-012/013/014 und
AUD-017 bleiben offen; Gründe stehen in §9.3 des Audits.

### Gates

`npm run check` **exit 0** (Lint, Format, beide Typechecks, Coverage-Schwellen);
`routing:audit` I1–I7 = 0 auf 6 Plänen; Golden-Master **13/13**; Regression
**68/68**; Build 47 Seiten; visueller Satz **108 passed / 0 failed**;
E2E-Smoke (planner-flow, planner-keyboard, a11y, touch) **72 passed /
28 skipped / 0 failed**; Lighthouse-Gate grün.

**Nachtrag Endstand (nach AUD-003-Kennzeichnung, `f7dd352`):**
`npm run check` erneut **exit 0** mit **313 Dateien / 4117 passed / 1 skipped**
(Ausgangsstand 311/4076). Die **vollständige E2E-Suite** wurde auf diesem Head
gefahren: **509 passed / 259 skipped / 0 failed** (30,8 min). Der visuelle Satz
ist vollständig grün (108), `rendered-contrast` + `routing-stability` isoliert
nachgeprüft (52). Lighthouse hält alle Budgets (Perf 98/99/99).

AUD-003 wurde im **Kennzeichnungszweig** geschlossen: Inspektor, Prüfbericht und
AMP-001 nennen jetzt ausdrücklich, dass die Belastbarkeitstabelle aus der
Hausinstallation (DIN VDE 0298-4) stammt und keine geprüfte Fahrzeugleitungs-
Tabelle nach ISO 6722 / FLRY ist. **Kein Zahlenwert geändert.** Der Datenzweig
bleibt offen.

**Weiterhin ungeprüft:** Realgeräte/iOS Safari/Firefox (nur Chromium verfügbar)
und der GitHub-Actions-Lauf auf diesem Head — die Gates oben sind lokal gefahren.

---

## LEDGER 2026-11-05 (AUD-FOLLOWUP) — Konsistenz des Druckberichts

**Anlass:** Gezielte Nachprüfung des PR #606 vor dem Merge. Vier Befunde wurden
reproduziert, nicht vermutet. Für jeden wurde zuerst ein fehlschlagender Test
geschrieben und danach der Fix gesetzt; anschließend Gegenprobe durch
temporäres Entschärfen des Fix.

### Befund 1 — Race Condition zwischen Vorprüfung und Bildaufnahme (kritisch)

`printReport` prüfte den Planstand, dann folgten `await import()`,
`await capturePlanImage()` (darin zwei weitere Importe, ein Frame, `toPng`).
Danach wurde **nicht erneut geprüft**. Eine Planänderung in diesem Fenster
erzeugte ein Dokument mit Bild aus dem neuen und Stückliste/Prüfbericht aus dem
alten Stand.

**Fix:** Nachprüfung nach der Aufnahme. Zusätzlich meldet `capturePlanImage`
die Identität, die es beim Store-Lesezugriff gesehen hat; auch sie muss zum
Snapshot passen. Bei Abweichung wird das Druckfenster geschlossen, kein
Dokument erzeugt und der Grund genannt.

### Befund 2 — Fingerprint deckt die Darstellung nicht ab (kritisch)

`planFingerprintHash` hasht die **Prüfeingabe** und lässt `position` bewusst
weg (die Lage ändert kein elektrisches Ergebnis — das ist richtig). Für das
Bild ist die Lage aber genau das, was sich ändert. Ebenso wenig erfasst er
`viewMode` oder das Wasser-Gewerk.

**Fix:** Neue, getrennte `planCaptureIdentity`
(`components/planner/utils/planCaptureIdentity.ts`) über Lage, Größe, Daten,
Kanten und **beide** Gewerke plus Ansichtsmodus. `planFingerprintHash` bleibt
unverändert — seine Semantik ist korrekt, und eine Änderung hätte das
Prüfzertifikat für rein kosmetische Verschiebungen verändert. Beide Prüfungen
werden kombiniert. `selected` ist bewusst ausgeschlossen (Auswahl ist keine
Plandaten-Änderung); stattdessen löst `capturePlanImage` die Auswahl jetzt für
beide Gewerke auf, damit das Bild reproduzierbar ist.

### Befund 3 — Wassermodus: Bild und Prüfung verschiedene Gewerke (kritisch)

`capturePlanImage` wählt nach `viewMode` (Wasser ⇒ `waterNodes`),
`verificationReportFor(nodes, edges)` prüft **immer** die Elektrik, `buildBom`
mischt beide. Im Wassermodus entstand ein Dokument mit Wasser-Schaltplan neben
Elektrik-Prüfbericht — ohne Kennzeichnung, Alt-Text hart auf
„Elektroinstallation". Zusätzlich waren Wasseränderungen für den
Elektrik-Fingerprint unsichtbar.

**Fix:** `planViewMode` wandert in den Bericht. Überschrift, Alt-Text und ein
ausdrücklicher Hinweis nennen das Gewerk; im Wassermodus steht dort, dass der
Prüfbericht ausschließlich die Elektrik bewertet und die Wasserinstallation
nicht geprüft ist. Keine neue Fachlogik.

### Befund 4 — Druckfenster verliert die Nutzeraktivierung

`window.open` lief erst **nach** allen `await`s. Browser binden es an eine
laufende Nutzeraktivierung; bei großen Plänen ist sie abgelaufen und das
Fenster wird kommentarlos blockiert.

**Fix:** `openPrintReportWindow()` öffnet synchron im Klick und zeigt einen
Platzhalter; `openPrintReport(html, win)` füllt es später. Bei Abbruch wird es
geschlossen. Ein blockiertes Fenster wird vor der Aufnahme erkannt und gemeldet.

### Nicht bestätigt — Batteriebank-Kette

Die sechs geforderten Bedienfälle wurden geprüft (einzeln, zwei parallel,
getrennte Bänke, nachträgliche Änderung, parallel→einzeln, importierte Serie).
**Kein Defekt:** Oberfläche, `deriveBatteryBanks` und AutoWire stimmen überein.
Zwei zunächst rot gesehene Erwartungen waren falsche Testannahmen: der
Platzhalter „noch nicht erklärt" ist Absicht, und im Serien-Fall wird bewusst
gar kein Auswahlfeld gerendert, sondern eine Reset-Karte.

### Tests und Gegenproben

- `BOMModal.reportConsistency.test.tsx` — 10 Fälle. Vier davon fielen vor dem
  Fix; nach temporärem Entschärfen der Nachprüfung fallen sie wieder.
- `BatteryBankSection.workflow.test.tsx` — 6 Fälle, alle grün, kein Fix nötig.
- `tests/e2e/print-report.spec.ts` — 2 Browserfälle: Fenster geht auf, Bild ist
  wirklich dekodiert (`naturalWidth > 0`), kein Überlauf; Planänderung nach dem
  Öffnen verweigert das Dokument. **Gegenprobe:** mit beiden Prüfungen
  entschärft fällt der Browserfall durch.

**Grenzen:** Keine Änderung an elektrischen Formeln, Grenzwerten, Normtabellen,
Routing-Garantien oder Golden Fixtures. `planFingerprintHash` unverändert.

## UI-2026-11-06 — Auto-Verbinden wieder sichtbar, Schrittleiste entfernt

**Nutzerwortlaut:** „Der automatisch verbinden Button ist weg und ich brauche
dieses planen,prüfen etc. Button nicht." Rückfrage entschied: Schrittleiste
**ganz entfernen** (nicht nur standardmäßig aus) und den Knopf ab ~520 px mit
**vollem Namen** beschriften.

### Ursache (belegt, nicht vermutet)

Der Knopf war nicht entfernt, sondern per CSS unsichtbar:
`.cad-autowire-phone { display: none }` in `app/globals.css`, mit
`display: inline-flex` erst unter 480 px. Im geführten Modus (Default `true`,
persistiert) hing der Knopf an dieser Klasse und war auf Desktop im DOM, aber
nicht zu sehen. Die Schrittleiste war dort der **einzige** Zugang.

Zweiter Teil des Befunds: Die Beschriftung lautete 520–1979 px
„Vorschlag prüfen" — der Name „Automatisch verbinden" stand erst ab 1980 px.
Der Knopf war also auch dort, wo er sichtbar war, nicht unter seinem Namen zu
finden.

**Beide Änderungen gehören zusammen:** Nur die Leiste zu entfernen hätte die
Funktion auf Desktop ganz gekostet.

### Umsetzung

- `PlannerToolbar.tsx`: `guidedMode`-Prop und der geführte Zweig entfallen; eine
  Leiste, `AutoWireButton` immer gerendert. Beschriftung: „Auto" (<520 px),
  „Automatisch verbinden" (ab 520 px), „Automatisch verbinden · Vorschau"
  (ab 1980 px).
- `GuidedPlanRail.tsx` + Test gelöscht, ebenso `GuidedMode.integration.test.tsx`.
  Die `.cad-rail`-Regeln in `globals.css` hatten danach kein Element mehr und
  sind mit entfernt (2,5 KB).
- `usePlannerActions.ts`: Menügruppe „Planungshilfe" und `action-guided-toggle`
  entfernt — sie schalteten eine nicht mehr existente Leiste.
- `guidedMode` bleibt im Store (Default jetzt `false`), steuert aber keine
  Oberfläche mehr. **Grund:** `store/slices/persistence.ts` (DO-NOT-TOUCH) liest
  und schreibt es beim Migrieren gespeicherter Pläne; Entfernen bräche die
  Persistenz. `guidedSteps.ts` bleibt, weil `autoWireFeedbackFor` gebraucht wird.

### Zwei Folgefehler des Umbaus, selbst gefunden und behoben

1. **Eingefrorene Chip-Reihe überdeckte die Moduszeile.** `guidedMode` hatte
   `CanvasDisplayOptions` dauerhaft kompakt gehalten und damit einen
   Geometriefehler kaschiert. Nach dem Entfernen maß ich im Browser: Moduszeile
   endet bei `Breite/2 + 277`, Chip-Reihe beginnt bei `Breite − 713` — Abstand
   `Breite/2 − 990`, also **−270 px bei 1440**, **−30 px bei 1920**, erst
   **+34 px bei 2048**. Die Kompakt-Schwelle steht jetzt auf 2048 px und folgt
   der gemessenen Geometrie statt einem Modus-Flag.
2. **Sichtbarer Text und zugänglicher Name liefen auseinander.** Nach der
   Umbenennung sagte Sprachsteuerung „Automatisch verbinden", der `aria-label`
   blieb „Auto-verbinden: Vorschlag prüfen" (WCAG 2.5.3, „Label in Name").
   axe findet das **nicht**: `label-content-name-mismatch` ist als experimentell
   standardmäßig abgeschaltet (`enabled: false`) — ein grüner axe-Lauf war hier
   kein Nachweis. Der Name enthält jetzt alle drei Beschriftungsstufen.

### Tests und Gegenproben

- `tests/e2e/autowire-reachable.spec.ts` — 8 Fälle (4 Viewports × 2), darunter
  der Nutzerzustand **gespeichertes `guidedMode: true`**. Geprüft wird
  `toBeVisible` im echten Browser, nicht `toBeInTheDocument`: der Defekt stand
  in einer Medienabfrage, jsdom rechnet keine Stylesheets und war grün, während
  der Nutzer keinen Knopf sah.
  **Gegenprobe:** Klasse + CSS-Regel des Originaldefekts wieder eingebaut →
  Desktop fällt in beiden Fällen durch, mobile-375 bleibt grün. Genau das
  gemeldete Bild. Nach Zurückholen: 8/8.
- `PlannerToolbar.test.tsx` — jede sichtbare Beschriftung muss im zugänglichen
  Namen enthalten sein. **Gegenprobe:** alter `aria-label` → 2 failed.
- Abwesenheit der Leiste wird über ihre ehemalige Marke
  (`<nav aria-label="Planungsablauf">`) geprüft, nicht über ein gelöschtes
  `data-testid` — der Selektorvertrag verlangt zu Recht, dass jede in
  `tests/e2e` benutzte Kennung gerendert wird. **Leerlaufprobe:** Marke testweise
  ins DOM gesetzt → der Locator greift, die Assertion ist nicht nichtssagend.
- Die Trassen-Assertion des gelöschten Compact-Tests wurde in den verbleibenden
  Popover-Test übernommen; der Pfad lebt über die Breite weiter.

### Dritter Folgefehler: Werkzeugleiste wurde unklickbar

Beim Screenshot des erreichten Zustands fiel auf, dass „Stückliste" zu
„Stücklis" abgeschnitten wirkte. Ein Treffertest (`elementFromPoint` an der
rechten Knopfkante) bestätigte es: bei 1440 px lag die rechte Hälfte unter dem
Bereichs-Umschalter.

Gemessen (rechte Kante der Ausgabe-Gruppe 862 px mit Text, linker Rand des
Umschalters = Breite − 676 px bis 1535 px, danach − 759 px):

| Breite | Abstand Gruppe ↔ Umschalter |
| ------ | --------------------------- |
| 1280   | −258 px                     |
| 1440   | −98 px                      |
| 1620   | −1 px                       |
| 1640   | +19 px                      |

**Attribution:** Der Fehler ist **nicht neu** — mit dem alten Label
„Vorschlag prüfen" lag der Abstand bei 1440 px bereits bei −58 px (gegen-
gemessen). Der längere Name hat ihn auf −98 px verbreitert und damit für jeden
sichtbar gemacht. Die bestehenden Überlappungswächter (`controls-overlap`,
`ui-audit-overlaps`, 15/15 grün) sahen ihn nicht, weil sie feste Paarungen
prüfen, nicht jede Kante.

**Fix:** Ausgabe-Gruppe als Symbole ab 1440 px (rechte Kante 700 px, bei 1440
bleiben 64 px Luft), mit Text erst ab 1640 px. Beschriftung bleibt im
`aria-label` und als Tooltip; unter 1440 px liegt sie wie bisher im `⋯`-Menü.

**Gegenprobe:** Neuer Treffertest über vier Breiten. Mit dem alten CSS fallen
1280 **und** 1440 durch („Stückliste verdeckt von viewmode-electric"), mit dem
Fix sind alle vier grün. Wichtig: Der Test braucht einen **belegten** Plan —
im leeren Plan sind die Statuschips schmaler und die Überlappung tritt bei
1440 px nicht auf. Der erste Gegenlauf war deshalb wirkungslos und wurde
korrigiert.

**Gates:** `npm run check` EXIT 0 (313 Dateien, 4121 Tests). Visuelles Gate
**76/76** — auch nach dem Entfernen der toten CSS-Regeln und nach der neuen
Schwelle, damit ist der Abbau pixelneutral. Build 42 Seiten.
Responsive/Handy-Geometrie 67 passed, Überlappungswächter 15/15.

**Lighthouse:** Der nicht blockierende CI-Schritt „Lighthouse-Budget" fiel auf
dem ersten Push durch. Lokal halten alle Budgets (`perf:lighthouse` EXIT 0,
dreimal stabil: `/` Perf 91, LCP 1209 ms). **Gegenmessung mit der CSS vor
diesem Auftrag: Perf 90, identische CLS 0.194** — die Knappheit am 90er-Budget
ist also vorbestehend und nicht Folge dieser Änderung; der Abbau hat sie leicht
verbessert. Das Budget wurde **nicht** abgesenkt.

**Grenzen:** Keine Änderung an elektrischen Formeln, Grenzwerten, Normtabellen,
Routing-Garantien oder Golden Fixtures. Keine neuen Skips, keine abgeschwächten
Assertions. Nur Chromium geprüft; die 2048-px-Schwelle ist an den gemessenen
Breiten 1440/1920/2048 nachgewiesen, nicht auf Realgeräten.

---

## 2026-12-15 — Release-kritische Nachbesserungen (PR aus `arena/6bfde06b-camp`)

1. **Spannungsfall-Rechner:** `voltageDropFor()` liefert bei Erschöpfung der
   Normreihe `recommendedCrossSectionMm2: null` sowie `exceedsStandardRange`
   und `voltageDropRequiresBeyondStandard`; die Anzeige nennt „außerhalb der
   Normreihe“ statt 70 mm² als scheinbar gültige Empfehlung. Strom und Länge
   werden zusätzlich über `VOLTAGE_DROP_BOUNDS` zur Laufzeit geprüft, weil
   `DecimalInput` als Textfeld die HTML-`min`/`max`-Attribute nicht erzwingt.
   Keine Formel, kein Grenzwert und kein Golden Master geändert. Der nach dem
   Merge aus `main` hinzugekommene Visual-Lab-Prototyp zeigt bei `null`
   ebenfalls „außerhalb der Normreihe“ statt einer 70-mm²-Zahl.
2. **GA4-Freigabe:** `lib/sitePrivacy.ts` ist die eine maschinenlesbare Stelle
   für Aufbewahrungsfrist und rechtliche Prüfung. Bis zur Freigabe bleibt GA4
   in `components/analytics/Analytics.tsx` zur Laufzeit deaktiviert, die
   Datenschutzseite zeigt einen ehrlichen Nicht-aktiv-Text, und der neue
   Deploy-Wächter `scripts/ci/verifyPrivacyNotice.ts` stoppt mit
   `PRIVACY_NOTICE_GATE=block` eine Veröffentlichung. Der offene Wert wird
   nicht erfunden; er bleibt eine bewusste Operatoraufgabe.
3. **0,2-m-Sicherungsregel:** `FUSE_MAX_UNPROTECTED_SOURCE`, Kommentare,
   Verifikationsmatrix und sichtbare SEO-Texte trennen jetzt historische
   ISO 10133:2000 §8.1 (200 mm, zurückgezogen), aktuelle ISO 13297:2020
   Clause 12.1 (175 mm, Amd 1:2022), ABYC E-11 (178 mm) und die
   planerinterne 0,2-m-Vorgabe. `CableEdge.test.tsx` prüft 0,19/0,21 m an
   beiden Regelpfaden; G4 pinnt zusätzlich Konstante und Quellenzeile.
   `AMP-003` ist folgerichtig `MODEL_ASSUMPTION` statt `VERIFIED_NORM`.
4. **Deploy-Gate:** M-13/`ci:verify-routing` hat keinen `pull_request`-Filter
   mehr und läuft damit auch im `main`-Deploy. Der Workflow-Test verlangt
   jetzt ausdrücklich ein unbedingtes M-13; `quality.yml` blockiert außerdem
   `npm audit` ab `high`. Die Spiegel unter `docs/ci/workflows/` bleiben
   byte-identisch.
5. **Abhängigkeiten:** `package-lock.json` hebt `undici`, `zod`,
   `cross-spawn` und `semver` auf bereinigte Versionen; `package.json` pinnt
   `eslint`/`typescript-eslint` bewusst auf die bisherigen Versionen, damit
   der Audit-Fix nicht 84 unbetroffene React-Importe anderer Baustellen
   verändert. `npm audit --audit-level=high` ist grün (0 high/critical);
   8 moderate Dev-Advisories aus der `minimatch`/ESLint-Kette bleiben als
   bewusst abgrenzte Triage offen.

**Gegenproben/Gates:** Neue Unit-, UI-, Workflow- und G4-Tests statt
Abschwächungen; keine Skips, keine angehobenen Budgets, keine neu erfassten
Golden Fixtures. Lokal geprüft werden Lint, Format, beide Typechecks,
Coverage-Suite, Build, Audit, Routing-Audit, Golden Master und die
Workflow-Gates; Ergebnisse stehen im PR.

---

## 2026-12-25 — Deploy-Blocker behoben: 24V-/48V-Vorlagen, Onboarding-WR & GA4-Datenschutz-Gate

1. **24V-/48V-Vorlagen (`components/planner/templates.ts`, `lib/seo/content/beispiele/hub.ts`):**
   Zwei echte elektrische Ursachen blockierten `Deploy to GitHub Pages` in
   `components/planner/templates.test.ts`:
   - **12-V-Ladebooster-Zuleitung (`AMP-001-ib-in-iz`, `CRITICAL_SAFETY`):**
     Ein 24-V-Booster mit 20 A (bzw. 48-V-Booster mit 15 A) zieht bei 90 %
     Wirkungsgrad `I_b = 47,41 A` (bzw. `71,11 A`) aus der 12-V-Starterbatterie.
     Die bisherige `16-mm²-/40-A`-Leitung `e-starter-dcdc` überlastete die
     40-A-Sicherung (und bei 48 V zusätzlich `I_z = 48,3 A`). Korrigiert auf
     `35 mm² / 63 A Class-T` (`I_z = 77,7 A`, 4 m ΔU ≤ 1,96 % bei 70 °C) in
     `autark-24v` sowie `50 mm² / 80 A Class-T` (`I_z = 95,2 A`, 4 m ΔU ≤ 2,06 %
     bei 70 °C) in `autark-48v`; `alternatorAmps: 150` an `starter-1` ergänzt.
   - **Selektivitätsgrenze am Batterie-Hauptstrang (`AMP-005-selectivity`,
     `CODE_VIOLATION`):** Bei maximal `70 mm²` liegt die höchste zulässige
     Hauptsicherung bei `100 A` (`FUSE_MAP[70]`). Mit dem Selektivitätsfaktor
     `1,6:1` (`AMP-005`) darf eine nachgelagerte Busbar-Sicherung höchstens
     `60 A` betragen (`100 / 60 = 1,67 ≥ 1,6`). Die bisherigen 1500 W (24 V,
     `I_b = 73,53 A` → 80 A) und 2500 W (48 V, `I_b = 61,27 A` → 63 A) machten
     `AMP-005` mathematisch unerfüllbar. Angepasst auf `1200 W` (`I_b = 58,82 A`,
     `25 mm² / 60 A`, Kochfeld 1000 W) in `autark-24v` und `2000 W`
     (`I_b = 49,02 A`, `25 mm² / 60 A`, Kochfeld 1800 W) in `autark-48v`; Texte
     in `PLANNER_TEMPLATES` und `hub.ts` nachgezogen.
2. **Onboarding-Wechselrichter (`components/planner/onboardingPlanBuilder.ts`):**
   `DEFAULT_INVERTER_WATTS` von `{12: 600, 24: 1500, 48: 2500}` auf
   `{12: 600, 24: 1200, 48: 2000}` angepasst, damit 24-V- und 48-V-Pläne mit
   Wechselrichter nach `performAutoWiring` ebenfalls ohne `NON_COMPLIANT` und
   ohne `AMP-005-selectivity`-Befund starten. Regressionstests in
   `templates.test.ts` und `onboardingPlanBuilder.test.ts` verschärft.
3. **GA4-Datenschutz-Deploy-Gate (`scripts/ci/verifyPrivacyNotice.ts`,
   `.github/workflows/deploy.yml`, `docs/ci/workflows/deploy.yml`, `lib/sitePrivacy.ts`):**
   `PRIVACY_NOTICE_GATE=block` stoppte seit dem 16.12.2026 jeden Deploy-Lauf im
   `Pages-Build`, obwohl `GA4_PRIVACY_CONFIG` bewusst
   `{ retentionMonths: null, legallyReviewed: false }` (GA4 vollständig deaktiviert) und
   `app/datenschutz/page.tsx` platzhalterfrei ist. Der Wächter unterscheidet nun
   explizit `released` (Exit 0), `disabled` (`null`/`false` ohne Platzhalter →
   Exit 0 mit `::warning`, GA4 bleibt zur Laufzeit inaktiv) und `blocked`
   (Launch-Platzhalter oder Teil-/Fehlkonfiguration → weiter hart Exit 1 unter
   `PRIVACY_NOTICE_GATE=block`). `GA4_PRIVACY_CONFIG` bleibt unverändert deaktiviert;
   Regressionstests in `verifyPrivacyNotice.test.ts` verschärft.

---

## 70-°C-Spannungsfall-Abgleich, Vollkreis-DC-Rückleiter & abgeleitete Kabellängen

1. **Einheitliche 70-°C-Betriebsbasis (`lib/materials.ts`, `lib/autoWire/primitives.ts`, `components/edges/utils/voltageDrop.ts`):**
   `COPPER_RESISTIVITY_70C_OHM_MM2_PER_M` (`0,02093875 Ω·mm²/m`) und
   `COPPER_CONDUCTIVITY_70C_MS_PER_MM2` (`≈ 47,7583 m/(Ω·mm²)`) als gemeinsame
   70-°C-Betriebskonstanten exportiert. AutoWire (`edgeVoltageDrop`,
   `crossSectionForDrop`, `sizeDcEdges`) und Live-Kabelanzeige
   (`hasVoltageDropError`) rechnen nun identisch zur Verifikations-Engine
   (`lib/verify/`). Die 20-°C-Referenzkonstanten für Kurzschluss- und
   Nachschlageformeln (`lib/shortCircuit.ts`, `lib/acProtection.ts`,
   `lib/electrical.ts`, `lib/seo/**`) bleiben unverändert.
2. **Vollkreis-DC-Rückleiterprüfung (`lib/verify/powerPath.ts`, `lib/verify/autoFixPlan.ts`):**
   `VDR-001` und `VDR-002` summieren für DC-Stromkreise nun den realen Hin- und
   Rückleiter (`ΔU_+ + ΔU_-`, `currentPathFactor: 1` je DC-Leiter, über
   `dcReturnPairsFor` bzw. den günstigsten negativen Rückpfad inkl. Shunts und
   Minus-Sammelschienen). Fehlende oder mehrdeutige DC-Rückleiter werden nach
   Regel M ehrlich als `UNVERIFIABLE` gemeldet. AutoFix erkennt Engpässe auf
   Hin- und Rückleiter (inkl. asymmetrisch dünner Minus-Leitungen) und stuft den
   größten Spannungsfall-Beitrag gezielt hoch.
3. **Abgeleitete Kabellängen (`lib/verify/graph.ts`, `lib/verify/pipeline.ts`, `lib/verify/autoFixPlan.ts`):**
   Optionale `routeLengthPxByEdgeId` in `BuildGraphOptions`, `VerificationInput`
   und `AutoFixOptions` ergänzt. Ohne explizite `edge.data.length` wird die Länge
   aus `routeLengthPxByEdgeId / 100` oder der euklidischen Knotendistanz `/ 100`
   abgeleitet (`lengthIsAssumption: true`); ohne Geometrie bleibt `lengthM: null`
   (`UNVERIFIABLE`).
4. **Golden Master & Verdikt-Snapshots (`knownPlans/*.json`, `test/invariants/verdict-snapshot.test.ts`):**
   Begründet aktualisiert: Durch die 70-°C-Dimensionierung in AutoWire fallen
   die bisherigen `VDR-002-voltage-drop-path|VIOLATION`-Befunde in `simple`,
   `solar` und `acdc` auf `0`.
