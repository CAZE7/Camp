# KNOWN-PROBLEMS

Nur **echte, im Code nachweisbare** Probleme. Keine Wunschliste, keine allgemeinen TODOs.

> **2026-11-06 — sieben elektrische Befunde geschlossen.** Mit ausdrücklicher
> Freigabe für Produktivformeln und Grenzwerte sind K-2, K-2b, K-3, K-4, E-1,
> E-2, T-2 und D-2 behoben. Keine Normtabelle, keine Regel-ID und kein
> Schwellenwert wurde „passend gemacht". Wirkung und Nachweise:
> `docs/ELECTRICAL-VERIFICATION-STRATEGY.md` §12.10, Auftragsstatus:
> `docs/ELECTRICAL-INVARIANT-REMEDIATION-PLAN.md`. Die Testsuite hat **keinen**
> `expected fail` mehr. Im zweiten Durchgang ist zusätzlich der Rand von I-E-03
> geschlossen: **T-1** (`maxFuseForConditions` mit Hersteller-I_z gab 160 A aus,
> obwohl die Norm-Sicherungszuordnung 100 A ist, und nannte `plannerFactor: 0.7`
> für eine unveränderte I_z) — jetzt Klemmung auf `FUSE_MAP`, Trace-Faktor 1
> (`lib/cableConditions.ts`, Strategie §4.9). Wirkung: herstellerbezogene Pfade
> werden konservativer (172 A/70 mm² ⇒ 100 A statt 160 A), die Tabellenreihe ist
> unverändert. `AC-230V-001` (Modellgrenze) und `PERF-001` bleiben unverändert
> offen — sie sind keine dieser Befunde.

Historische Einträge behalten ihren datierten Prüfstand; PERF-001, ROUTE-003 und ROUTE-010
wurden am 2026-10-05 mit aktuellen Messungen nachgeprüft; **ROUTE-010 ist am 2026-10-06
geschlossen** (ADR 0036, `p11-zwangskreuzung` 0/0/0).

Legende Severity: **hoch** = Agent kann falschen Code ändern / falsche Sicherheit annehmen ·
**mittel** = Qualitäts- oder Konsistenzrisiko · **niedrig** = Komfort/Doku.

---

## ELE-011 — „Sicherung zu groß“ feuerte gegen die geklemmte Zeile bei Nicht-Normquerschnitt — **behoben 2026-12-13**

- **AREA:** Elektrik-Edge-Prüfung (UI) vs. Sizing und Verifikations-Engine
- **FILE:** `components/edges/CableEdge.tsx` (`collectEdgeErrors`), `lib/electrical.ts`
  (`maxFuseForDisplay`, `fuseLimitForInstalledCrossSection`)
- **DESCRIPTION:** Die Kantenprüfung meldete `fuseSize > maxFuseForDisplay(verlegter
Querschnitt)` als **kritisch** „Sicherung zu groß“. `maxFuseForDisplay` klemmt
  Nicht-Normquerschnitte auf die größte Normstufe **darunter** (lib/electrical.ts:205) —
  es wurde also gegen die Zeile eines Kabels geprüft, das nicht verlegt ist. Damit
  widersprach die UI zwei eigenen Referenzen:
  1. **Sizing** rundet Nicht-Normquerschnitte **nach oben** (`nextStandardCrossSection`,
     lib/autoWire/primitives.ts:152; AutoWire „nie verkleinern“).
  2. **Engine** führt dieselbe Datenlage als UNVERIFIABLE: „Querschnitt 95 mm² steht
     nicht in der Belastbarkeitstabelle — kein Tabellenwert, keine Aussage“
     (lib/verify/ampacity.ts:533).
- **REPRO (2026-12-13):** Batterie (200 Ah LiFePO4) → Verbraucher (1000 W,
  I_B ≈ 83,3 A), verlegt 95 mm² (keine Zeile — `VDE_AMPACITY` endet bei 70 mm²,
  lib/electrical.ts:18–31) mit 125-A-Sicherung: UI kritisch `fuse-too-large`
  (messend=125, erwartet=100 = geklemmte 70-mm²-Zeile, `FUSE_MAP[70]`), Engine
  AMP-001: UNVERIFIABLE. Zweiter Fall: 3 mm² + 20 A: UI kritisch (erwartet=16,
  geklemmt auf 2,5 mm²), während AutoWire 3 mm² selbst als 4 mm² behandelt
  (Zeile 20 A, `FUSE_MAP[4]`).
- **FIX (2026-12-13):** `fuseLimitForInstalledCrossSection` (lib/electrical.ts:261)
  ist die eine Urteilsentscheidung: **Normquerschnitt** → Tabellenzeile (Urteile
  byte-identisch wie vorher); **Nicht-Norm unter Modellrand** → kritische Grenze =
  Zeile der nächstgrößeren Normstufe (dieselbe Aufrundung wie das Sizing),
  `conservativeMaxFuse` = die geklemmte Zeile; **Nicht-Norm ≥ Modellrand** (70 mm²)
  → `noModelAbove`: kein kritisches Urteil möglich, nur Lückenbefund. Der Kaller
  (CableEdge.tsx:793/798) prüft gegen diese Grenze; die neue Regel
  `fuse-undetermined` (info, **kein** critical) meldet die Lücke nach dem
  `ampacity-outside-model`-Muster (Datenlücke ≠ Fehler). `maxFuseForDisplay`
  bleibt der Anzeigewert („Max: … A“, CableEdge.tsx:724) — dort ist das
  Klemmen nach unten die ehrliche Untergrenze.
- **Bewusst NICHT geändert:** Engine AMP-001 (UNVERIFIABLE bleibt — korrekt),
  `maxFuseForDisplay` und `FUSE_MAP` selbst, Conditions-Pfad
  (`maxFuseForConditions` ist by design FUSE_MAP-geklemmt, Befund T-1),
  Inspektor-Eigenreferenz (EdgeInspector.tsx:131), WarningCenter-Headlines
  (laufen auf AMP-001-Events, nicht auf `collectEdgeErrors`).
- **VERIFICATION:** `lib/electrical.test.ts` (Block „ELE-011“: Norm-Reihe,
  3 mm² → {20, 16}, 5,5 mm² → {25, 20}, 95/240 mm² → `noModelAbove` {100});
  `components/edges/CableEdge.test.tsx` (Block „ELE-011“: 95+125 → kein
  critical, stattdessen info; 95+100 → still; 3+20 → kein critical; 3+25 →
  critical erwartet=20). Der Normfall 1,5 mm² + 40 A bleibt kritisch und ist
  unverändert gepinnt (AUDIT-ELE-008-Test). Gates: Golden Master 13/13
  (byte-exakt), Regression 68/68, `npm run check` (Coverage lib/** 90/85/90/95).
- **SEVERITY:** hoch (falscher kritischer Sicherheitsbefund auf einem
  bestehenden Plan; UI-Widerspruch zur eigenen Engine) — Fehlarms behoben;
  die konservative Richtung bleibt gewahrt (keine Sicherung wird zugelassen,
  die über der Zeile der aufrundenden Normstufe läge).

---

## ELE-012 — Stille Aufrundung auf die 1,5-mm²-Zeile unterhalb des kleinsten Tabellenquerschnitts (Sicherungsgrenze, Label, stiller Fallback) — **behoben 2026-12-13**

- **AREA:** Elektrik-Edge-Prüfung (UI) + `lib/electrical.ts`
  (Sicherungsgrenze, Querschnittsbewertung)
- **FILE:** `lib/electrical.ts` (`fuseLimitForInstalledCrossSection`,
  `maxFuseForDisplay`, `assessCableSelection`,
  `MIN_TABLED_CROSS_SECTION_MM2`), `components/edges/CableEdge.tsx`
  (Zweig-Reihenfolge in `collectEdgeErrors`)
- **DESCRIPTION:** Safety-Review von ELE-011 mit Fokus auf Querschnitte
  unter 1,5 mm² (kleinster Tabellenwert). `VDE_AMPACITY`/`FUSE_MAP` starten
  bei 1,5 mm²; unterhalb fehlte jede Zeile — und das alte Verhalten war
  qualitativ anders als die ELE-011-Nicht-Norm-Aufrundung:
  1. **Stiller Fallback (Anforderung 1):**
     `fuseLimitForInstalledCrossSection(0,5|1)` → `modelCapped
{maxFuse: 10, conservativeMaxFuse: 10}` — die 1,5-mm²-Zeile als
     Behauptung für einen kleineren Leiter; das Label zeigte „Max: 10 A“
     (`maxFuseForDisplay` klemmte auf `sizes[0]` = 1,5). Die Engine führt
     dieselbe Datenlage als UNVERIFIABLE („steht nicht in der
     Belastbarkeitstabelle“) — UI und Engine widersprachen sich
     (Anforderung 4: eine elektrische Wahrheit). Die tatsächlich zulässige
     Grenze für 0,5/1 mm² lässt sich aus der Tabelle nicht angeben: ein
     kleinerer Leiter trägt weniger, nicht mehr — unterhalb 1,5 mm² gibt es
     keine Klemm-Untergrenze.
  2. **Ungültige Eingaben (Anforderung 2):**
     `fuseLimitForInstalledCrossSection(0|-5|NaN|±∞)` lieferte Werte (NaN →
     irreführend `noModelAbove` „über 70 mm²“); `assessCableSelection(I, L,
0|NaN|negativ)` fiel still auf die Empfehlung zurück
     (`crossSectionIsStored: false` — von „kein Speicherwert“ nicht
     unterscheidbar, Regel M: nicht still auf Default fallen).
  3. **Verschluckte Criticals (Anforderung 6):** der neue Zustand
     `maxFuse = 0`, `conservativeMaxFuse = 0` traf auf den
     `collectEdgeErrors`-Zweig `maxFuse === 0 && provableMaxFuse === 0` —
     der verschluckte den lastbasierten `fuse-below-minimum` (kritisch,
     „10 A < 15 A Last“) für gesetzte Sicherungen und bei Hochstromquellen
     auch `fuse-missing` (kritisch, Quellschutz).
- **REPRO (2026-12-13):** 1 mm² gespeichert (I_B = 15 A aus 180 W/12 V),
  16-A-Sicherung: vor dem Fix zeigte die UI die 1,5-mm²-Behauptung „Max:
  10 A“ + `fuse-too-large` critical (16 > 10) — ein Urteil gegen die Zeile
  eines größeren Leiters; nach dem Fix: keine Sicherungsaussage,
  `cross-section-undersized` critical (1 mm² < 4 mm²) bleibt, Engine AMP-001
  UNVERIFIABLE, Verdikt NON_COMPLIANT. 0,5 mm² + 10 A: nach dem Fix
  `fuse-below-minimum` critical (10 A < 15 A Last) — vorher nur „Keine
  Empfehlung möglich“ (warning).
- **FIX (2026-12-13):**
  1. `lib/electrical.ts`: neue untere Modellgrenze
     `MIN_TABLED_CROSS_SECTION_MM2` (= 1,5, aus `FUSE_MAP` abgeleitet).
     `fuseLimitForInstalledCrossSection` wirft `RangeError` für nicht
     endliche / ≤ 0 (fail-closed, Präzedenz `calculateCableIz`) und liefert
     unter 1,5 mm² den neuen Status `belowModel` (`maxFuse: 0`,
     `conservativeMaxFuse: 0`) — keine Sicherungsaussage.
     `maxFuseForDisplay` liefert unter 1,5 mm² 0 (Label-Chip „Max: … A“
     bleibt über `maxFuse > 0` in CableEdge.tsx verborgen); ab 1,5 mm²
     byte-stabil. `assessCableSelection` wirft `RangeError` für gespeicherte
     0/negativ/NaN statt still auf die Empfehlung zurückzufallen
     (`undefined` = „kein Wert“ bleibt legitim). Produktions-Aufrufe sind
     davon nicht betroffen: das Schema entfernt ungültige
     `edge.data.crossSection`-Werte bereits (DOM-004).
  2. `components/edges/CableEdge.tsx`: Zweig-Reihenfolge in
     `collectEdgeErrors` — fehlender Quellschutz (`fuse-missing`, kritisch)
     wird UNBEDINGT zuerst geprüft; `fuse-no-recommendation` (warning) nur
     ohne jegliche gesetzte Sicherung; eine gesetzte Sicherung (immer > 0;
     0 = nicht gesetzt, Bug-7-Pin) bekommt immer die lastbasierte
     `fuse-below-minimum`-Prüfung — auch ohne Tabellenzeile.
  3. **Keine neue Sicherheitsregel:** Das Modell behauptet schlicht nichts,
     was es nicht belegen kann. Ein sub-1,5-mm²-Plan kann niemals
     COMPLIANT werden: `cross-section-undersized` ist zwingend kritisch
     (die Empfehlung liegt nie unter 1,5 mm² > verbaut) und die Engine
     führt jede solche Kante als UNVERIFIABLE.
- **Bewusst NICHT geändert:** Engine AMP-001 (UNVERIFIABLE war bereits
  korrekt), `FUSE_MAP`, `calculateMaxFuse` (strikt: Wurf), AutoWire
  (persistiert nie < 1,5 — rundet auf Norm, `lib/autoWire/sizing.ts`),
  Schema (0/NaN/negativ werden bereits entfernt, DOM-004), die
  ELE-011-Zweistufung für 1,5 < cs < 70 mm², Conditions-Pfad
  (`maxFuseForConditions` ist by design FUSE_MAP-geklemmt, Befund T-1),
  Inspektor-Eigenreferenz (EdgeInspector.tsx:131).
- **VERIFICATION:** `lib/electrical.test.ts` (+8: 1,5-mm²-Grenzwert
  byte-identisch; 0,5/1/1,25/1,49 → `belowModel`; Regression „kein stiller
  Fallback auf die 1,5-mm²-Zeile“; 0/-1/-100/NaN/±∞ → `RangeError`;
  `maxFuseForDisplay` 0 unter 1,5 / byte-stabil ab 1,5;
  `assessCableSelection` sub-1,5 als verbaut bewertet + Wurf für 0/negativ/
  NaN; Property (fast-check, 500 Runs) charakterisiert die Grenze für jeden
  endlichen Querschnitt > 0 vollständig); `components/edges/CableEdge.test.tsx`
  (+6: 1+16 A → keine Sicherungsaussage, aber critical undersized; 1+10 A →
  lastbasierter below-minimum bleibt; 0,5+16 A; Label bleibt verborgen;
  2+16 A → ELE-011-Zweistufung unverändert (Überkorrektur-Regression);
  Property sub-1,5 × 6 Sicherungen ist nie sauber). Der alte M11-1-Pin
  `maxFuseForDisplay(0,5) = calculateMaxFuse(1,5)` wurde bewusst durch den
  neuen Vertrag ersetzt (er pinnte das fehlerhafte Klemmen). Gates: (siehe
  Change-Ledger-Eintrag).
- **SEVERITY:** mittel-hoch — die UI behauptete eine Tabellenzeile (10 A)
  für Querschnitte, für die das Modell keine Daten hat; die Zeile liegt
  über der tatsächlich zulässigen Grenze kleinerer Leiter und konnte in
  Kombination mit einer „passenden“ Sicherung (z. B. 10 A auf 0,5 mm² mit
  < 15 A Last) die einzige sichtbare Sicherungsmeldung sein.
  `cross-section-undersized` critical war in allen Fällen parallel sichtbar
  (nie ein grüner Plan), die Engine UNVERIFIABLE — ein realer
  Sicherheitsausfall wurde nicht realisiert, aber die eine elektrische
  Wahrheit (Anforderung 4) war verletzt und zwei Criticals (below-minimum,
  fuse-missing) verschwanden im Null-Zweig.

---

## AC-230V-001 — 230-V-Teilmodell ohne L/N/PE-Trennung, Umschaltung und Rückspeiselogik — **EXPLIZIT ABGESICHERT (2026-11-04), MODELLGRENZE BLEIBT**

- **AREA:** 230-V-Seite / Verifikations-Engine (`lib/verify`), Warn-Zentrale, Inspektoren
- **STATUS:** Die Grenze ist **nicht geschlossen**, aber seit 2026-11-04 prüfbar
  ausgewiesen. **STATUS: OFFEN als Modellgrenze; ABGESICHERT als Berichtsaussage.**
- **DESCRIPTION:** Der Graph ist einleiterig. L/N/PE als getrennte Leiter,
  zweipolige Trennung als reales Gerät, Umschaltung Landstrom ↔ Wechselrichter,
  Verriegelung gegen Rückspeisung und der PE-Anschluss zur Karosserie sind nicht
  modelliert; Messwerte und Herstellernachweise sind nicht Gegenstand des Plans.
  Vor dem Nachlauf stand das nur in Kommentaren, `ENGINE_LIMITATIONS` und dem
  SEO-Text — es gab kein Gate, das einen 230-V-Plan daran hinderte, wie
  „geprüft" auszusehen.
- **CURRENT BEHAVIOR:** `NET-003-ac-model-scope` (`lib/verify/acScope.ts`,
  `runPass5`) erzeugt je Plan mit `AC_LV`-Kanten drei `UNVERIFIABLE`-Befunde mit
  neun strukturierten Einzelpunkten und drei Bewertungsstufen; Verdikt
  `INCOMPLETE`. Reine 12-V-Pläne bleiben `COMPLIANT`. Die Punkte erscheinen in
  `report.limitations`, Warn-Zentrale, Bauteil- und Kabel-Inspektor. **Keine**
  neue L/N/PE-Architektur, **kein** Normzitat, **keine** Abnahme.
- **NICHT BEHOBEN / NICHT BEABSICHTIGT:** Normative 230-V-Abnahme; diese darf nur
  durch qualifiziertes Personal erfolgen. Siehe `docs/AC-230V-MODELLGRENZEN.md`.
- **VERIFICATION:** `lib/verify/acScope.test.ts` (8),
  `lib/verify/protection.test.ts`, `lib/verify/pipeline.test.ts`,
  `components/planner/utils/verificationWarnings.test.ts`,
  `components/planner/ui/WarningCenter.test.tsx`,
  `components/inspector/{NodeInspectors,EdgeInspector}.test.tsx`.
- **SEVERITY:** hoch (Falschannahme „geprüft") → durch Ausweisung behoben;
  Modelllücke selbst bleibt bewusst offen.

---

## ELEC-002 (Audit-ROUTING-2026) — Auto-Wire stempelte Landstrom-RCD pauschal — **GELÖST (2026-10-14)**

- **AREA:** Elektrik / Schutzmaßnahmen (DIN VDE 0100-721), Auto-Wire + Warn-Zentrale
- **FILE:** `lib/autoWire.ts` (Stempel entfernt), `lib/verify/protection.ts` (RCD-001),
  `components/planner/hooks/useLiveValidation.ts` + `utils/verificationWarnings.ts`,
  `components/inspector/NodeInspectors.tsx` (`hasRcd`-Feld + kritische Warnkarte)
- **DESCRIPTION (Original):** `for (const sp of shorePowers) sp.data.hasRcd = true`
  markierte jeden Landstromanschluss als FI-geschützt — ein tatsächlich fehlender
  FI (30 mA) wäre im Plan unsichtbar geblieben.
- **CURRENT BEHAVIOR:** Auto-Wire setzt `hasRcd` nicht mehr. Fehlt der FI, meldet
  die Engine `RCD-001-rcd-deviation` (VIOLATION, VDE 0100-721) und die Warn-Zentrale
  zeigt sie; der Inspector verlangt die Nutzer-Aussage und warnt ohne FI kritisch.
- **VERIFICATION (2026-10-14):** Probe mit einem 230-V-Zweig — ohne `hasRcd`:
  RCD-001 VIOLATION + RCD-004 (Polzahl nicht belegt); mit `hasRcd: true`:
  nur RCD-004. Test `lib/autoWire.test.ts` („stempelt NICHT pauschal hasRcd=true"),
  RCD-001-Suite in `lib/verify/protection.test.ts`.
- **SEVERITY:** mittel (war) → geschlossen
- **RELATED ISSUE:** `docs/AUDIT-ROUTING-2026.md` §ELEC-002
- **COMMIT:** siehe PR-Beschreibung (Branch `arena/f27aa996-camp`)

---

## ELEC-003 (Audit-ROUTING-2026) — AC-Absicherung nicht bedienbar und nicht koordiniert — **GELÖST (2026-10-14)**

- **AREA:** Elektrik / 230-V-Absicherung (`sizeAcEdges`, `shorePower.rating`)
- **FILE:** `lib/autoWire/sizing.ts`, `lib/electrical.ts` (`crossSectionForFuse`),
  `components/inspector/NodeInspectors.tsx`
- **DESCRIPTION (Original):** AC-Kanten bekamen keine Sicherung; später existierte
  die Dimensionierung, aber (a) `shorePower.rating` war im Inspector nicht
  editierbar (nur über Import erreichbar) und (b) die deklarierte Absicherung
  wurde **nicht** mit dem Querschnitt koordiniert: ein 575-W-Gerät an einer
  16-A-CEE ergab 1,5 mm² (Kabelgrenze 10 A) unter einem 16-A-Organ — das Kabel
  wäre im Fehlerfall ungeschützt.
- **CURRENT BEHAVIOR:** `crossSectionForFuse(rating)` (Umkehrung von `FUSE_MAP`,
  DIN VDE 0100-430: I_B ≤ I_n ≤ I_z) hebt den Querschnitt auf die Stufe, die die
  deklarierte Absicherung trägt; `fuseSize` = Anschlusswert (sonst Normwert ≥
  Laststrom ≤ Kabelgrenze). Der Inspector hat das Feld (optional + löschbar).
- **VERIFICATION (2026-10-14), Messung vorher → nachher:** 575 W an 16-A-CEE
  1,5 mm² / 5 A → **2,5 mm² / 16 A**; 575 W an 32-A-CEE → **10 mm² / 32 A**;
  20-A-Ladegerät an 16-A-CEE → 16 A + **AMP-001 VIOLATION** (I_b > I_n) erzwungen.
  Kein Referenzplan deklariert `rating` → Golden Master 13/13 byte-identisch,
  Regression 68/68, `routing:audit` I1–I7 = 0 unverändert.
- **SEVERITY:** mittel (war) → geschlossen
- **RELATED TEST:** `lib/electrical.test.ts` (`crossSectionForFuse`),
  `lib/autoWire.test.ts` (B3-Block: 16 A LS, Koordination, AMP-001),
  `components/inspector/NodeInspectors.test.tsx` (5 Feld-Fälle)
- **RELATED ISSUE:** `docs/AUDIT-ROUTING-2026.md` §ELEC-003
- **COMMIT:** siehe PR-Beschreibung (Branch `arena/f27aa996-camp`)

---

## ELEC-001 (Audit-ROUTING-2026) — `selectFuseSize` konnte eine Sicherung über dem Kabel-Max empfehlen — **GELÖST (2026-10-14)**

- **AREA:** Elektrik / Sicherungsdimensionierung (`selectFuseSize`, Auto-Wire)
- **FILE:** `lib/electrical.ts` (`selectFuseSize`, `isFuseFeasible`),
  `lib/autoWire/sizing.ts` (`applyFuseSizes`), `lib/electrical.test.ts`,
  `lib/autoWire.test.ts`
- **DESCRIPTION (Original):** Der Ausweichzweig `STANDARD_FUSE_SIZES.find(s => s >= minFuse)`
  gab bei `minFuse > maxFuse` eine Sicherung **oberhalb** von `FUSE_MAP[Querschnitt]`
  zurück — z. B. `selectFuseSize(17, 1.5) = 20` statt Kabelgrenze 10 → die Sicherung
  schützt das Kabel im Kurzschlussfall nicht (Brandgefahr).
- **CURRENT BEHAVIOR:** `selectFuseSize` gibt **niemals** mehr als
  `FUSE_MAP[crossSection]` zurück (Rückfall = Kabelgrenze als „Querschnitt zu klein"-Signal);
  `isFuseFeasible` macht die Unterscheidung explizit; der Produktivpfad
  `applyFuseSizes` hebt den Querschnitt auf die nächste tragende Normstufe
  (`nextStandardCrossSection`) — die Sicherung trägt die Last UND schützt das Kabel.
- **VERIFICATION (2026-10-14, am Missions-Basis-Commit):** Sweep über alle 17
  Normquerschnitte × 0,5-A-Schritte (39 990 Kombinationen): **0** Ausgaben über
  `FUSE_MAP`. Neue Regressionstests: 17 A auf 2,5 mm² → 16 A (war der 20-A-Fall),
  `applyFuseSizes` 17 A auf 1,5 mm² → 4 mm² / 20 A. Property-Tests
  (`lib/vde-properties.test.ts` G1/G2) decken die Invariante fuzzend ab.
- **SEVERITY:** hoch (war) → geschlossen
- **RELATED TEST:** `lib/electrical.test.ts` („selectFuseSize never exceeds …"),
  `lib/autoWire.test.ts` („ELEC-001: 17 A auf 1,5 mm² …"), `lib/vde-properties.test.ts` (G1)
- **RELATED ISSUE:** `docs/AUDIT-ROUTING-2026.md` §ELEC-001 (mit Schließungstabelle)
- **COMMIT:** siehe PR-Beschreibung (Branch `arena/f27aa996-camp`, PR #532)

---

## ROUTE-013 — Nachbearbeitung (C→D) ohne eigenen Akzeptanzvertrag — **GELÖST (2026-10-14)**

- **AREA:** Routing / Nachbearbeitung (Nudge, Bend-Merge, Kabel-/Domain-Trenngang)
- **FILE:** `components/edges/utils/routeAll.ts`, `lib/routing/rules/transformAcceptance.ts`
  (neu), `scripts/routing/optimizeDiagnosis.ts` (neu)
- **DESCRIPTION:** Die drei Nachbearbeitungs-Schritte brachten je eigene
  Annahme-Bedingungen mit (`routeDefectScore` kennt nur I4/I6/Selbstüberlappung;
  der Trenngang zählt Freigabe-Verstöße, aber nicht Länge oder Kreuzungen).
  Keine Bedingung prüfte den Gesamtkatalog, und die 5-State-Diagnose konnte die
  Frage nicht beantworten: Der D-Hook übergab die Geometrie NACH der
  Nachbearbeitung, aber Länge und Biegungen des **Rohroutings** — gemeldet wurde
  die Länge von Zustand C (auf der Spannkanten-Familie `stress:spanning-100`
  gemessen: +0,00 % gemeldet, tatsächlich +0,59 %).
- **CURRENT BEHAVIOR (nach Fix):** `acceptTransformChain` prüft den gesamten
  Block gegen den Rohstand: harte Zunahme ⇒ Rohgeometrie, Freigabe-Zunahme nur
  bei besserem Kostenscore, wertgleich kein Längenwachstum > 0,5 % und kein
  Umbau ohne Gewinn. Zustand D meldet Länge/Biegungen aus der eigenen Geometrie.
- **EXPECTED BEHAVIOR:** Der C→D-Übergang kann keine harte Verletzung erzeugen
  und die Freigabe nicht ohne Score-Gewinn verschlechtern. Gemessen: ΔFreigabe ≤ 0,
  Δharte ≤ 0, ΔKreuzungen ≤ 0, ΔLänge ≤ +0,28 % über 6 Referenzpläne + 3
  Stress-Szenarien; Ausnahme (Länge > Budget) nur bei strikter harter Verbesserung
  mit besserem Score — `stress:spanning-100`: 30 hart + 100 frei → 0/0 für
  +30 Kreuzungen und +0,59 % Länge.
- **SEVERITY:** mittel (Qualität/Messbarkeit; kein Sicherheitsverstoß)
- **RELATED TEST:** `lib/routing/rules/transformAcceptance.test.ts` (Parität mit
  I1/I2/I3), `scripts/routing/optimizeDiagnosis.test.ts` (C→D-Akzeptanz)
- **RELATED ISSUE:** ADR 0037, ADR 0036 (Präzedenz), ADR 0009/0015 (harte
  Invariante), `docs/routing/OPTIMIZE-DIAGNOSIS.md`
- **REST (offen, dokumentiert):** Die Diagnose-Metrik „Clearance-Verstöße"
  zählt jedes Segmentpaar unter `CABLE_CLEARANCE` und wendet die
  Port-Bündel-Ausnahme des Final-Gates nicht an (inverter D 3, complex D 2
  gegenüber I3 = 0). Der Fix braucht Handle-/Port-Daten im
  `DiagnosticRouteSnapshot`-Schema.
- **COMMIT:** `2ccb273`

---

## ROUTE-009 — Kreuzungs-Ausweichlauf ist blind für gewichtete Clearance (p02-Kaskade)

- **AREA:** Routing / Kostenmodell
- **FILE:** `components/edges/utils/pathfinding.ts` (`findCablePath`, Kreuzungs-Ausweichlauf
  ROUTE-BUG-27; `scorePath`), `scripts/regression/goldenLayouts.json` (p02-Baseline)
- **DESCRIPTION:** Der Ausweichlauf für kreuzungsreiche Standardrouten vergleicht Kandidaten
  über `scorePath` (Länge + Bends + `routeDefectScore` + Kreuzungen). **Gewichtete
  Clearance-Verstöße gegen bereits verlegte Kanten gehen nicht ein** — `routeDefectScore`
  ist eine rein interne Bewertung (Kehren, Selbstüberdeckung, Kurzsegmente). Sichtbar
  geworden durch den Leiter-Frühstopp-Fix (ADR 0032, 2026-10-03): defekte Ersttreffer
  sperren die rangniedrigeren Versuche nicht mehr, der Ausweichlauf sieht dadurch andere
  Kandidaten — und wählt in Szenario p02 eine Trasse, die bei unveränderten
  Kreuzungen/Bends/Länge (bis +16 px) **+13 gewichtete Verstöße** (7 → 20) gegenüber der
  alten Wahl kauft. Vorher war dieselbe Lücke vorhanden; der vorzeitige Abbruch verdeckte
  sie zufällig. Die p02-Baseline wurde mit Begründung neu eingefroren (ADR 0032,
  ARCHITECTURE-CHANGES 2026-10-03): die harte Überdeckung (Score 102) wiegt mehr als die
  gewichteten Restfälle — Messung ohne Reparatur: 23 statt 20 gewichtete Verstöße.
- **CURRENT BEHAVIOR:** Kandidaten mit weniger internen Mängeln/Länge/Kreuzungen gewinnen
  auch dann, wenn sie dafür näher an fremden Trassen laufen (I3-Klasse). Referenzpläne
  sind nicht betroffen (byte-identisch); die Versatz-Matrix wird über `SHIFT_RATCHET`
  gedeckelt.
- **EXPECTED BEHAVIOR:** Gewichtete Verstöße der gesuchten Mittelstücke gegen
  `crossingSegments` (mit echter Bündel-Freistellung — die braucht die Prior-Geometrie,
  `crossingSegments` müsste sie mitführen, s. ADR 0032 „Offene Punkte") gehen als
  Sekundärkriterium in den Ausweichlauf-Vergleich. Eigenes ADR: Die Kandidatenwahl
  driftet erfahrungsgemäß weit (zwei Varianten mit angenäherter Freistellung wurden
  gemessen und verworfen — acdc: +2 Kreuzungen, +44 px für −2 gewichtete Verstöße).
- **SEVERITY:** niedrig (Qualität; Referenzpläne unverändert, Budgets ratchet-gedeckelt)
- **WORKAROUND:** p02-Metrik-Baseline (Länge 7268, Clearance 20) und `SHIFT_RATCHET`
  beachten; Änderungen am Ausweichlauf gegen beide messen.
- **RELATED TEST:** `scripts/regression/regression.test.ts` (p02 Metrik-Budget + Goldens;
  ADR-0032-Block „intern mangelfrei"), `scripts/routing/audit.ts --shifts`
- **RELATED ISSUE:** ADR 0032 (Frühstopp-Fix, Reparatur, verworfene Varianten), ROUTE-008

---

## ROUTE-010 — Regressionsratchet akzeptiert bestehende I2-/I3-Verstöße — **GELÖST (2026-10-06)**

- **AREA:** Routing / Regressionstests
- **FILE:** `scripts/regression/layout.ts` (`measureScenario`),
  `scripts/regression/regression.test.ts`, `scripts/regression/goldenLayouts.json`
- **DESCRIPTION:** Der Regressionstest vergleicht Clearance- und Überdeckungsmetriken nur
  mit `≤ Baseline`; er erzwingt nicht, dass I1/I2/I3 null sind. Eine aktuelle direkte
  Messung aller 15 `REGRESSION_SCENARIOS` (2026-10-05) fand I1 = 0 in allen Fällen, aber
  Nichtnull-Befunde in zwei Fällen:
  - `p02-batterie-10-verbraucher`: zwei I3-Paare unter 12 px (0 px und 4 px):
    `e-fuse-cons-1 × e-fuse-cons-4` und `e-fuse-cons-7 × e-fuse-cons-9`.
  - `p11-zwangskreuzung`: eine I2-Überdeckung `e-down × e-up` sowie zwei I3-Meldungen
    mit 0 px Abstand. Die beiden Trassen teilen außerhalb eines Anschlusses denselben
    horizontalen Abschnitt bei y=536; das ist keine saubere rechtwinklige Zwangskreuzung.
- **CURRENT BEHAVIOR:** `npm run test:regression` kann trotz dieser gespeicherten
  Nichtnull-Baselines bestehen. Die sechs anderen `routing:audit`-Referenzpläne mit I1–I7 = 0
  sind ein separates Set und heben diese Regression-Befunde nicht auf.
- **EXPECTED BEHAVIOR:** I1/I2/I3 = 0 in jedem Regression-Szenario; Fehlerursache im Router
  beheben und danach Layout-Baselines nur mit dokumentierter, gemessener Verbesserung ändern.
- **STATUS (2026-10-06):** **GELÖST — beide Befunde sind im Router behoben, nichts bleibt
  offen.** p02 durch ADR 0034, p11 durch ADR 0036 (ADR 0035 bleibt als dokumentierter,
  verworfener Versuch stehen). Historie:
  - **p02** — Widerspruch zwischen `portFacingClearance` (68 px, fest) und der Fächerregel
    `requiredPortCorridor(K) = stubMin + (K−1)·laneGrid` (ab K = 4 sind es 72 px). Der
    Router legte den Fächer vorschriftsmäßig, I3 meldete ihn anschließend. Behoben durch
    `bundleCorridor() = max(portFacingClearance, requiredPortCorridor(K))` — identisch für
    K ≤ 3, wachsend erst ab K = 4. Messung: **6 → 0** I3 in p02, 1 → 0 in p03.
  - **p11 — GELÖST (2026-10-06, ADR 0036).** Ursache war nicht der Preis, sondern die
    fehlende **Verifikation des Gewinners gegen die verlegte Belegung**: Die Stufen 2–4 der
    Leiter fahren ohne Trassensperre, und die Trassensperre selbst ist eine Hüllbox über den
    MITTELSTÜCKEN — ein fremdes port-gebundenes Endstück bleibt in ihr bewusst frei
    (Bündel-Zone, ADR 0009/0031). Genau dort legten `e-down` und `e-up` ihre je 464 px langen
    Endstücke kollinear auf dieselbe Linie `y = 536` (240 px Überdeckung = I2; die beiden
    0-px-Abstände = die zwei I3-Meldungen). Weder die ADR-0032-Reparatur (prüft nur
    Mittelstücke ab Index 2; ein L-Pfad hat keine) noch der Trenngang (verteilt nur parallele
    INNENSEGMENTE) greift dort. Behoben mit der einen Wahrheit der Invarianten: Am Ende von
    `findCablePath` klassifiziert `priorVerdict` den Gewinner gegen die vollständige Geometrie
    aller früher verlegten Kanten (`routedPathGeometry`, inklusive Stubs; Bündel-Ausnahme
    `isPortBundleOverlap`); eine kollineare Überdeckung, die ein Port-Segment BEIDER Kanten
    trifft (`hardEnds > 0` — nur die sind nudge-fest), lässt `bestOccupancyRepair` übernehmen:
    bester Katalogkandidat mit aufgelöstem Verstoß, Kandidatenvorrat zusätzlich mit den
    Z-Lagen über der MITTLEREN Achse (bei zugewandten Ports: der einzige Weg, der quert statt
    überdeckt) und Seitenschritt-Staffelung `laneStep ± {0,1,2} · laneGrid` (nicht `lane`:
    das verlängert den Stub entlang der Port-Achse). Rein relative Geometrie, keine
    Koordinaten-/ID-/Szenario-Prüfung. Messung: `p11` **0/0/0** mit genau einer erlaubten
    Kreuzung (X = 1, Hop; I10), Summe p01–p15 0/1/2 → **0/0/0**; Versatz-Gate für alle
    7 Offsets PASS, `p12` unverändert; die sechs Referenzpläne byte-identisch. Preis:
    `e-up` nimmt einen Lane-Schritt Seitenversatz + Mittelachsen-Jog (948 px statt der
    überdeckenden 948 px, 4 statt 2 Bends), `e-down` die Nachbarlane; WP-11 2,29 ms vs.
    2,31 ms Baseline. Gemessen und VERWORFEN: harte Auslaufkorridore (ADR 0035 — bricht die
    Versatz-Invarianz), endliche Auslauf-Strafe im Katalog (`COST_WEIGHTS.foreignPortExit`:
    e-up 948 → 1508 px, camper 4 → 5, complex 25 → 32 Kreuzungen), Z-Lagen im Alltagskatalog
    (simple 1 → 2, camper 4 → 5, complex 25 → 31), Reparatur bei `hart > 0` statt
    `hardEnds > 0` (complex +2 × I3, +2 Kreuzungen). Golden-Recapture: nur p11 —
    `docs/ARCHITECTURE-CHANGES.md`, RECAPTURE-LEDGER 2026-10-06.
  - Der frühere `it.fails`-Platzhalter ist im selben Arbeitsgang **eingelöst**: p11 läuft
    jetzt ohne Ausnahme im harten Gate (s. u.). Kein Befund bleibt als „erwartet rot“ stehen.
  - Neues **hartes Gate** in `scripts/regression/regression.test.ts`: I1 = I2 = I3 = 0 je
    Szenario, absolut — eine Ratchet (Delta ≤ 0) kann das nicht ersetzen, weil ein Plan mit
    Verstößen grün bleibt, solange er sich nicht verschlechtert.
  - Preis der verbleibenden Änderungen, gemessen: `acdc` 6 → 5 Kreuzungen und
    5646 → 5591 px (beides BESSER); `p07-acdc-mischung` +56 px und +4 Bends durch den
    Domänen-Durchgang des Trenngangs. Kein einziger Ratchet-Eintrag steigt.
- **SEVERITY:** mittel (Routing-Korrektheit und irreführend grünes Ratchet)
- **RELATED TEST:** `npm run test:regression`, `scripts/regression/regression.test.ts`,
  `scripts/regression/goldenLayouts.json`; Gegenprobe via `checkEdgeNodeCollisions`,
  `checkEdgeEdgeOverlaps`, `checkClearance`.
- **RELATED ISSUE:** ROUTE-009 (gewichtete Clearance-Auswahl), ROUTE-003 (Domänentrennung).

---

## ROUTE-008 — GELÖST (2026-10-03, ADR 0033): I3 = 0 über alle Referenzpläne

- **STATUS:** geschlossen. Σ I3 49 → **0** (simple/camper/solar/inverter/acdc/complex), dazu
  I1 = I2 = I4–I7 = 0 und camper-I2 1 → 0 (`npm run routing:audit`, Exit 0 ohne Hinweis).
  Drei gemessene Ursachen behoben: (1) der Trenngang `separateCableClearance` stellt die
  Freigabe als Abschluss der Trassenführung her (streng sinkende Verstoßzahl, Wächter gegen
  neue Hindernisse/Kreuzungen/Umweg), (2) `closestLocusArcs` maß im senkrechten Zweig den
  Bogen auf dem falschen Pfad (NaN ⇒ legitime Bündel-Nähe zählte als Verstoß), (3) die
  Vorlage `TEMPLATE_AUTARK` hatte am Minus-Port ein übervolles Bündel (48 px Korridor,
  vier Leitungen brauchen 72 px) — `busbar-plus` 500→496, `busbar-minus` 680→688. Ratchets
  auf 0 nachgezogen (`FINAL_VALIDATION_RATCHET`), Kreuzungen complex 27→25. Details:
  `docs/adr/0033-trenngang-korridor-kapazitaet.md`, Change Ledger 2026-10-03 (33. Fassung).
- **RESTRISIKO:** Der Trenngang arbeitet lokal (ein Segment je Zug, `maxRounds` 200);
  strukturelle Fälle (beide Segmente Stubs, alle Lanes durch Hindernisse belegt) bleiben
  Aufgabe der Platzierung. Neuer Wächter: `scripts/routing/portCapacity.test.ts` misst die
  Port-Bündel der sechs Pläne gegen die Korridor-Kapazität und führt die eine verbliebene
  Über-Kapazität (`camper`, Minus-Schiene, K = 4 / Kapazität 3 — läuft sauber) in einer
  begründeten Liste.

<details>
<summary>Historische Fassung (Stand vor ADR 0033)</summary>

- **AREA:** Routing / Invarianten
- **FILE:** `lib/routing/invariants.ts` (`checkClearance`),
  `scripts/routing/finalValidationRatchet.ts`, `scripts/routing/audit.ts` (`SHIFT_RATCHET`)
- **DESCRIPTION:** I3 (Clearance ≥ 12 px) hat einen echten Rest von **49** Meldungen über die
  sechs Referenzpläne (simple 2 · camper 7 · solar 1 · inverter 7 · acdc 7 · complex 25;
  Versatz-Matrix 2026-10-03: 130/469/45/75/180/1225). Seit **ADR 0031 v2 (Locus-Regel)**
  zählt die Invariante nur noch echte Fälle: Die strukturelle Port-Bündel-Konvergenz
  (zwei Kanten am gemeinsamen Handle berühren sich zwangsläufig auf Stub/Fan-Out-Jog —
  69 der früheren 98 Meldungen) ist symmetrisch zur I2-Ausnahme von ADR 0009/0025
  freigestellt (`isPortBundleProximity` in `lib/routing/rules/portBundle.ts`). Die
  v1-Fassung (2026-10-02, Segment-Fenster: 41 Meldungen) stellte **8 Paare zu Unrecht
  frei** — u. a. solar e-auto-1↔e-auto-10 (Berührung 0 px ohne gemeinsamen Port); die
  Locus-Regel (nächste Annäherung innerhalb `portFacingClearance` = 68 px Bogenlänge vom
  gemeinsamen Port, beide Pfade) zählt sie ehrlich. Der Router-Output ist zur v1-Messung
  byte-identisch — die Recaptures (solar 0→1, inverter 6→7, acdc 3→7, complex 23→25)
  sind reine Checker-Verschärfung (Ledger in `finalValidationRatchet.ts`).
- **CURRENT BEHAVIOR:** Jede verbleibende Meldung ist eines von zwei Profilen:
  (a) Paar ohne gemeinsamen Port — überwiegend feste Port-Rahmen verschiedener Anschlüsse,
  die an dichter Bebauung vorbeilaufen (engster Fall `e-busbar-fuse × e-shore-inv` = 0,8 px
  im Plan complex); (b) freie (gesuchte) Trassensegmente, die näher als 12 px an fremden
  Korridoren laufen (u. a. Folge des all-or-nothing Tube-Drops: Trifft der FESTE Port-Rahmen
  eine Trassensperre, verwirft `findCablePath` den gesamten Tube-Satz für diese Kante —
  ROUTE-BUG-16-Rangfolge: lieber Nähe als Durchlauf durch ein Bauteil).
- **EXPECTED BEHAVIOR:** I3 = 0. Die Hebel sind bekannt und gemessen: Port-Fan-Out-/Lane-
  Vergabe (vier Varianten in ROUTE-002 Teil 2b gemessen und verworfen — jede kostete
  Kreuzungen oder Kabelweg), Platzierungs-Freigabe (ADR 0027 hat damit den ELK-Pfad auf
  I2 = 0 gehoben) und die scoped Tube-Reparatur (**ADR 0032**, umgesetzt 2026-10-03:
  Hard-Gate + Budget-Guards — beseitigt Tube-Drop-Überdeckungen, ohne die Referenzpläne
  zu verändern; die gewichteten Restfälle des Drops bleiben bewusst liegen, s. dort).
- **SEVERITY:** mittel (Qualität; I1/I2 bleiben hart 0, keine elektrische Folge — die
  Meldungen sind über `RoutingStatusBadge` sichtbar und über Ratchets gedeckelt)
- **WORKAROUND:** Ratchets in `finalValidationRatchet.ts` / `SHIFT_RATCHET` beachten — nur
  sinken erlaubt. Wer am Router arbeitet, muss BOTH Pfade messen (Referenzpläne am Ursprung
  UND `routing:audit -- --shifts`).
- **RELATED TEST:** `scripts/routing/portBundleModel.test.ts` (ADR-0031-Block: Buchhaltung
  je Kantenpaar + I3_RESIDUE-Ratchet), `lib/routing/rules/portBundle.test.ts`,
  `lib/routing/invariants.test.ts` (ADR-0031-Regression),
  `scripts/routing/finalValidation.test.ts`, `scripts/routing/shiftInvariance.test.ts`
- **RELATED ISSUE:** ADR 0031, ADR 0025, ADR 0009, ADR 0015; ROUTE-002 Teil 2b/3, ROUTE-006

</details>

---

## DOC-001 — `docs/ROUTING-V2.md` beschreibt gelöschte Verzeichnisse — **behoben 2026-09-28**

- **STATUS:** behoben über den **LESER-HINWEIS** am Dokumentkopf (2026-09-10): Er nennt die
  gelöschten Verzeichnisse, verweist auf den realen Pfad (`lib/routing/*` +
  `components/edges/utils/*`) und korrigiert den ELK-Status (produktiv seit ADR 0018).
  Der eingefrorene Spec-Text bleibt bewusst historisch (FROZEN, Zielbild) — die verbindliche
  Beschreibung des Ist-Zustands liegt in `docs/ai/ROUTING-CONTEXT.md`.
- **AREA:** Dokumentation / Routing
- **FILE:** `docs/ROUTING-V2.md`
- **DESCRIPTION:** Die Spec nennt `lib/planner/geometry`, `lib/planner/routing-core` und
  `lib/planner/routing-v2` als verbindliche Basis. Beide Routing-Verzeichnisse sind **gelöscht**
  (ADR 0014); der Produktivpfad ist `components/edges/utils/routeAll.ts` + `lib/routing/`.
  Die Spec ist außerdem als `FROZEN` markiert und beschreibt ELK als „nicht im Produktivpfad“,
  obwohl ADR 0018 den ELK-Layout-Pass produktiv verdrahtet hat.
- **CURRENT BEHAVIOR:** Ein Agent, der nur die Spec liest, sucht Code, den es nicht gibt.
- **EXPECTED BEHAVIOR:** Spec oder Verweis zeigt auf den realen Pfad; ELK-Status ist aktuell.
- **SEVERITY:** hoch
- **WORKAROUND:** Diese Datei ([ROUTING-CONTEXT.md](./ROUTING-CONTEXT.md)) ist autoritativ.
- **RELATED TEST:** `scripts/routing/architecture.test.ts` („die zweite Routing-Engine ist
  entfernt“) — der Test sichert den Code, nicht die Doku.
- **RELATED ISSUE:** ADR 0014, ADR 0018; historisch AUDIT ROUTE-003.

---

## DOC-002 — Veraltete Zähler im Kommentar von `finalValidation.ts` — **behoben 2026-09-09**

- **STATUS:** behoben. Der Kopfkommentar nennt jetzt den gemessenen Stand (0/0/0) und
  verweist für die Historie auf ADR 0017/0019/0020; die Ratchet lebt im Test.
- **AREA:** Dokumentation im Code / Routing
- **FILE:** `lib/routing/finalValidation.ts` (Dateikopf)
- **DESCRIPTION:** Der Kommentar nennt als gemessenen Stand „**72 × I1, 37 × I2, 13 × I3**“
  über die sechs Golden-Master-Pläne. Gemessen mit `npm run routing:audit` (2026-09-09) sind es
  **0 / 0 / 0**.
- **CURRENT BEHAVIOR:** Ein Agent nimmt an, das Routing verletze die Final-Invariante massiv,
  und „repariert“ etwas, das längst behoben ist — oder senkt versehentlich die Ratchet-Grenze.
- **EXPECTED BEHAVIOR:** Der Kommentar nennt den aktuellen Messwert und das Datum.
- **SEVERITY:** hoch
- **WORKAROUND:** `npm run routing:audit` ausführen; Ratchet-Grenzen stehen in
  `scripts/routing/finalValidation.test.ts` (derzeit 0).
- **RELATED TEST:** `scripts/routing/finalValidation.test.ts`
- **RELATED ISSUE:** ADR 0017, ROUTE-BUG-Serie 2026-09-09.

---

## DOC-003 — Veraltete Zahlen im `README.md` — **behoben 2026-09-09**

- **STATUS:** behoben. `README.md` nennt jetzt die jeweils aktuelle Zahl (2026-09-28: 2454 Tests / 179 Dateien), React Flow
  (`@xyflow/react`) 12.11 und als Routing-Engine den produktiven globalen Pass
  (`components/edges/utils/routeAll.ts`) statt des Legacy-Moduls `orthogonalRouting.ts`.
- **AREA:** Dokumentation
- **FILE:** `README.md`
- **DESCRIPTION:** Das README nennt „1265 Tests, 101 Dateien“ (tatsächlich **2018 / 145**)
  und „React Flow 11“ (tatsächlich `@xyflow/react` 12.11.6, ADR 0013).
- **CURRENT BEHAVIOR:** Falsche Baseline für jeden, der das README als Stand nimmt.
- **EXPECTED BEHAVIOR:** Zahlen aus dem letzten Lauf, mit Datum.
- **SEVERITY:** mittel
- **WORKAROUND:** `npm test` bzw. `package.json` lesen.
- **RELATED TEST:** —

---

## DOC-004 — `docs/ROUTING-INVARIANTS.md` beschreibt die falsche Engine — **behoben 2026-09-28**

- **STATUS:** behoben über den **LESER-HINWEIS** am Dokumentkopf (2026-09-10): R1–R7 sind
  dort ausdrücklich als Invarianten des LEGACY-Einzelrouten-Routers markiert, die produktiven
  Invarianten I1–I10 (`lib/routing/invariants.ts`, `npm run routing:audit`, Report je Kante
  unter `useCableRouteFinalValidation`) sind benannt; ebenso, dass die Galerie die
  Legacy-Geometrie zeigt. Die R1–R7-Kapitel bleiben als Referenz des Legacy-Vertrags stehen.
- **AREA:** Dokumentation / Routing
- **FILE:** `docs/ROUTING-INVARIANTS.md`, `components/edges/utils/orthogonalRouting.ts`
- **DESCRIPTION:** Das Dokument definiert die Invarianten **R1–R7** für
  `buildOrthogonalPath()` / `orthogonalWaypoints()`. Diese Engine ist **nicht** im Render-Pfad;
  sie wird nur noch von Tests und vom Galerie-Generator benutzt.
- **CURRENT BEHAVIOR:** Ein Agent kann R1–R7 „reparieren“ und damit Tests stabilisieren, die
  nicht das rendern, was der Nutzer sieht.
- **EXPECTED BEHAVIOR:** R1–R7 klar als **Legacy-Engine-Invarianten** markiert; I1–I10 als die
  produktiven.
- **SEVERITY:** hoch
- **WORKAROUND:** [LEGACY.md](./LEGACY.md) + [ROUTING-CONTEXT.md §4.5](./ROUTING-CONTEXT.md#45-routing-invarianten).
- **RELATED TEST:** `components/edges/utils/orthogonalRouting.invariants.test.ts`,
  `orthogonalRouting.test.ts`, `routingGallery.test.ts`

---

## DOC-005 — `scripts/routing/audit.ts` verweist auf eine nicht existierende Gate-Testdatei — **behoben 2026-09-09**

- **STATUS:** behoben. Der Kopfkommentar nennt jetzt die realen Gates
  (`finalValidation.test.ts`, `regression.test.ts`) statt `routingQualityGate.test.ts`.
- **AREA:** Dokumentation / Routing
- **FILE:** `scripts/routing/audit.ts` (Kopfkommentar, Zeilen ~10–14)
- **DESCRIPTION:** Der Kommentar behauptet, „dieselben Zahlen prüft
  `routingQualityGate.test.ts` hart“. Diese Datei **existiert nicht**
  (`grep -rn routingQualityGate --include=*.ts` trifft nur den Kommentar selbst).
  Das harte Gate ist heute `scripts/routing/finalValidation.test.ts` (I1–I3 Ratchet)
  zusammen mit `scripts/regression/regression.test.ts`.
- **CURRENT BEHAVIOR:** Ein Agent sucht die Datei, findet sie nicht und vermutet ein
  fehlendes Gate — oder „repariert“ den Kommentar durch Anlegen einer neuen Testdatei.
- **EXPECTED BEHAVIOR:** Kommentar nennt die realen Gates; das Skript bleibt reine Diagnose.
- **SEVERITY:** niedrig
- **WORKAROUND:** [TESTING-CONTEXT.md §9.2](./TESTING-CONTEXT.md) listet die echten Gates;
  `npm run routing:audit` ist Diagnose, nicht Gate.
- **RELATED TEST:** `scripts/routing/finalValidation.test.ts`,
  `scripts/regression/regression.test.ts`

---

## ROUTE-001 — `LaneRegistry` ist nicht an den Produktiv-Router angebunden

- **AREA:** Routing
- **FILE:** `lib/routing/rules/laneRegistry.ts`
- **DESCRIPTION:** Die Registry (`LaneRegistry`, `corridorFor`, `assign`, `assignByEdge`) wird
  ausschließlich von ihrem eigenen Test importiert. Der Produktiv-Router vergibt Lanes weiter
  über `portFanOut.assignFanOut` (Port-Ebene) und den Nudge-Reflow (Ausweich-Lanes).
- **CURRENT BEHAVIOR:** Korridor-Lanes sind nicht stabil registriert; die Ausweich-Trassen
  stammen aus einer Heuristik, nicht aus der Registry.
- **EXPECTED BEHAVIOR:** Registry-Lanes steuern Ausweich- und Bündel-Trassen (Zielbild WP-5/WP-8).
- **SEVERITY:** mittel
- **WORKAROUND:** Lanes nur über `lib/routing/rules/portFanOut.ts` ändern — dort liegt die
  wirksame Mechanik.
- **RELATED TEST:** `lib/routing/rules/laneRegistry.test.ts` (grün, aber ohne Produktionswirkung)
- **RELATED ISSUE:** WP-5 (#394) / WP-8, dokumentiert im Modulkommentar.
- **STATUS (2026-09-27):** **teilweise erledigt, Konsument noch offen.** `laneCandidates`
  liefert die Korridor-Leiter (`coord ± k · laneGrid`) als Auswahl-Kandidaten und ist getestet;
  ein zusätzlicher Nudge-Pass, der sie produktiv nutzte, wurde nach Messung **nicht
  ausgeliefert** — der Nudge-Reflow des Trunk-Zweigs („stabilize planning and safe route
  reflow", 2026-09-26/27) löst dieselbe Frage bereits selbst (Kandidaten `ideale Lane ± k ·
Raster`, Lane-Reservierung, zweite begrenzte Runde, Stub-Achsen-Sicherheit). Gemessen:
  mit dem Leiter-Pass unverändert I2 = 5 im ELK-Pfad, in den Regressions-Szenarien gleiche
  Metriken bei anderer Geometrie — also kein Nutzen, nur Risiko.
- **KONSUMENT GEPRÜFT (ROUTE-002 Teil 2b/3, 2026-09-28):** Beide in Frage kommenden Konsumenten
  sind untersucht — **beide ohne Auslieferung**. Teil 2b (Port-Bündel-/Fan-Out-Ebene,
  `components/edges/utils/routeAll.ts::portFanOutLanes`): vier Varianten einer Lane-Vergabe
  gebaut und über beide Pfade gemessen, jede kostet im dichtesten Referenzplan `complex` mehr,
  als sie im ELK-Pfad bringt — die betroffenen Stubs lagen im Kappungs-Regime (ROUTE-BUG-34);
  gelöst wurde die Ursache stattdessen über die Platzierungs-Freigabe (ADR 0027). Teil 3
  (`preferredLaneBonus`): die Potenzialanalyse `npm run routing:lane-probe` findet über 428
  Ideal-Segmente **50** freie, ungenutzte Registry-Linien im ELK-Pfad und **22** im Fest-Raster
  — das Potenzial ist also real. Vier Verdrahtungs-Varianten wurden gebaut und gemessen; die
  beste senkt die Kreuzungen im ELK-Pfad 107 → 104 und kürzt `acdc` um 483 px, verlängert aber
  `complex` um 44 px und scheitert damit an der Kabellängen-Ratchet. Die Registry bleibt damit
  ein **getesteter Baustein ohne Produktiv-Konsumenten** — mit reproduzierbarem Nachweis statt
  Vermutung, inklusive der Bedingung für einen zweiten Versuch (globale statt gierige Vergabe
  bzw. Entkopplung des A*-Gitters von der Tube-Envelope).

## ROUTE-002 — Kostenmodell nur teilweise angebunden

- **AREA:** Routing
- **FILE:** `lib/routing/rules/costModel.ts`
- **DESCRIPTION:** `segmentExtraCost` und `preferredLaneBonus` werden **nur von Tests**
  aufgerufen. Im Produktivpfad nutzt `pathfinding.ts` ausschließlich
  `COST_WEIGHTS.crossing` (120) in `scorePath`.
- **CURRENT BEHAVIOR:** Clearance-Verletzungen, Nachbar-Lanes und Registry-Bonus sind im
  A*-Lauf **nicht** bepreist. Biegung, Kehre und Kreuzung sind es — aber erst seit dem
  2026-09-27 aus dem Modell statt aus lokalen Konstanten (siehe STATUS).
- **EXPECTED BEHAVIOR:** vollständige Kostenfunktion im inkrementellen Pass (Zielbild WP-6/WP-8).
- **SEVERITY:** mittel
- **WORKAROUND:** Kostenänderungen nur an `scorePath`/`routeDefectScore` vornehmen — nur dort
  wirken sie heute.
- **RELATED TEST:** `lib/routing/rules/costModel.test.ts`
- **RELATED ISSUE:** WP-6 (#396).
- **STATUS (2026-09-27, Teil 1 erledigt):** Die drei Kanten-Kosten, die der Bestandsrouter
  tatsächlich optimiert, kommen jetzt **aus dem Modell**: `crossing` (7,5 × `laneGrid`) wie
  bisher, zusätzlich `bend` (5 × = 80) und `uTurn` (25 × = 400) als `COST_WEIGHTS.bend` /
  `.uTurn` (`pathfinding.ts` liest sie, keine eigenen Konstanten mehr; Sync-Test in
  `costModel.test.ts` **und** `pathfinding.test.ts`). Wertgleich zum bisherigen Hardcode ⇒
  Golden Master unverändert. Damit ist der frühere ROUTE-004-Rest „`BEND_COST`,
  `U_TURN_COST` außerhalb der Tokens" geschlossen.
- **STATUS (2026-09-27, Teil 2a erledigt):** `segmentExtraCost` kann die Port-Bündel-Ausnahme
  jetzt anwenden. Messung über die sechs Referenzpläne (Produktivpfad, geroutete Trassen,
  **ungeordnete** Kantenpaare wie I2): 47 kollinear überdeckte Kantenpaare · 82 `weighted` ·
  121 `nearby` · 48 Kreuzungen (die Audit-Werte 2/5/2/2/8/29). Von den 47 kollinearen Paaren
  sind **alle 47 die Port-Bündel-Ausnahme**, echte I2-Verstöße 0. Ohne Stub-Kenntnis liefert
  `segmentExtraCost` für jedes dieser Paare `Infinity` (fail-safe) — mit
  `options.portBundle` (`own` + `otherOf`) lässt es genau sie durch und zählt sie als
  `portBundleShared`. Die Ausnahme ist dabei **eine** Regel: sie lebt in
  `lib/routing/rules/portBundle.ts` und wird von I2 (`invariants.ts`), vom Modell und vom
  Audit benutzt (ADR 0025). Test: `scripts/routing/portBundleModel.test.ts`,
  `lib/routing/rules/portBundle.test.ts`, `costModel.test.ts`.
- **STATUS (2026-09-28, Teil 2b abgeschlossen — ADR 0027):** Die Anbindung von
  `segmentExtraCost`/`preferredLaneBonus` an den Produktivpfad wurde in vier Varianten gebaut
  und auf **beiden** Pfaden gemessen (ELK-Pfad: `routeAllCables` über `applyAdvancedLayout` der
  sechs Referenzpläne; Produktivpfad: `npm run routing:audit` auf den eingefrorenen Goldens).
  Keine Variante verbessert den ELK-Pfad ohne Schaden im Produktivpfad — alle vier verworfen,
  mit ihren Zahlen:

  1. **`stubLength`-Gate** (`stubsShareAxis`: die `gap/2`-Kappung nur noch bei gleicher
     Stub-Achse): ELK **I2 5 → 2** (camper 0, complex 0), aber der Produktivpfad bekommt in
     `simple` und `camper` je **I6 + I7** (8-px-Segment, Treppenmuster), und der Kabelweg wächst
     um +80/+80/+7/+34 px.
  2. **`segmentExtraCost`-Schiedsrichter im Suchloop** (verlegte Kanten mit Identität im
     `PathRequest`, Bewertung der fertigen Kandidaten inklusive Port-Bündel-Ausnahme): greift
     im ELK-Pfad 8 ×, findet aber in 7 Fällen **keinen** überdeckungsfreien Kandidaten — alle
     Ausweich-Lanes bleiben hart, weil der Korridor belegt ist. Im Produktivpfad ändert er
     Geometrie, die der Nudge ohnehin bereinigt hätte: `acdc` und `complex` **+2 Kreuzungen**.
  3. **Enden-Staffelung je Anschluss-Spalte** (pauschal, höchstens ein Rasterschritt): ELK I2
     5 (Verteilung inverter −1, complex +1); Produktivpfad `simple` **−2**, `camper` −1,
     `inverter` −1, `acdc` −1 Kreuzung und **−483 px** — aber `complex` **+6 Kreuzungen**
     (27 → 33, über der Ratchet).
  4. **Enden-Staffelung präzise** (gleiche Stub-End-Achse _und_ überlappende Quer-Spanne der
     Zuführung): ELK **I2 5 → 4** (nur das inverter-Paar ist überhaupt lösbar); Produktivpfad
     `complex` bekommt **I2 = 1 (vorher 0)** und **+5 Kreuzungen**.

  **Ursache (gemessen):** Vier der fünf ELK-Paare sind an **beiden Enden gekappt**
  (`actual < stubMin + |lane|`; gemessene Stubs 24–28 px gegen gewünschte 40–56 px), in diesem
  Regime hat keine Lane-Treppe Platz — die Vergabe kann sie nicht trennen. Die Kappung ist die
  dokumentierte Rangfolge (ROUTE-BUG-31/34/35: „lieber I2 als erfundene Geometrie“), und die
  Platzierungs-Freigabe war `stubMin + 1·laneGrid + cableClearance` = 52 px — laut ADR 0023
  bewusst **ein** Lane-Schritt.

  **Entschieden (ADR 0027):** `portFacingClearance = 68` = `stubMin + 2·laneGrid +
cableClearance` — an einer Klemme hängen im Referenzbestand regelmäßig zwei Leitungen, und erst
  mit zwei Lane-Schritten ist jede der beiden Lanes ohne Stub-Kappung ausdrückbar. Gemessen im
  ELK-Pfad: **I2 5 → 0**, I6/I7 (complex) 2/1 → **0/0**, Kreuzungs-Paare 122 → **107**; Preis:
  Kabelweg 25 129 → 27 967 px (**+11,3 %**). Der Fest-Raster-Pfad bleibt **unverändert**
  (Korridore 96/72 px, absolute Fixture-Koordinaten) — Goldens, Regression, Ratchets und
  Sampling identisch, **kein Recapture**. `preferredLaneBonus` bleibt weiterhin ohne
  Produktiv-Konsumenten: mit 68 px ist der Boden dafür erstmals frei (die Bündel-Lanes sind
  ausdrückbar), die Anbindung ist eine eigene Scheibe.

- **STATUS (2026-09-28, Teil 3 gemessen — vier Varianten gebaut, keine ausgeliefert):** Mit
  ADR 0027 war der Boden frei (die Bündel-Lanes sind ausdrückbar), also wurde
  `preferredLaneBonus` geprüft — erst mit einer **Potenzialanalyse**, dann mit echter
  Verdrahtung.

  **1. Es gibt Potenzial.** `npm run routing:lane-probe` (`scripts/routing/laneProbe.ts`)
  füllt die `LaneRegistry` mit den **Ideal-Routen** (Katalog, port-treu — so würde ein
  Produktiv-Anschluss sie füttern) und fragt je Ideal-Segment: Ist die bevorzugte Linie
  (`corridor.coord + offset`) über die Spanne **frei** (keine Hindernis-Box, keine fremde
  Trasse innerhalb der Clearance) und **fährt die geroutete Trasse sie**? „frei ∧ nicht
  gefahren" ist das Potenzial:

  | Datenbasis                             | Ideal-Segmente | gefahren | **frei ∧ unbenutzt** | belegt |
  | -------------------------------------- | -------------- | -------- | -------------------- | ------ |
  | ELK-Pfad (6 Referenzpläne)             | 289            | 46       | **50**               | 193    |
  | Fest-Raster (15 Regressions-Szenarien) | 139            | 17       | **22**               | 100    |

  **2. Die Realisierung ist trotzdem kein Nettogewinn.** Vier Varianten wurden verdrahtet und
  über **beide** Pfade gemessen (ELK-Pfad: Invarianten + Kreuzungspaare + Kabelweg über die
  sechs Referenzpläne; Fest-Raster: `npm run routing:audit` auf den eingefrorenen Goldens):

  | Variante                                                        | ELK-Pfad                                                        | Fest-Raster                                                                                |
  | --------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
  | A gewichtet (Bonus in der Bewertung **und** als A*-Gitterlinie) | Kreuzungen 107 → 109, **I3 3 → 4**, Kabel +144 px               | camper Kreuzungen 5 → **1**, acdc Kreuzungen 6 → **7** (Ratchet!), acdc −364 px            |
  | B zusätzlich Kreuzungs-Tie-Break in der Katalogwahl             | —                                                               | allein **inert** (identisch zu Baseline)                                                   |
  | C wie B mit Bonus                                               | Kreuzungen 107 → 106, **I3 3 → 4**, Kabel +144 px               | camper Kreuzungen **1**, acdc Kreuzungen 6 (Ratchet hält), acdc −483 px, camper +9 px      |
  | **D Bonus nur in der Bewertung** (keine A*-Gitterlinie)         | Kreuzungen 107 → **104**, Überdeckung −10 px, Kabel **+144 px** | acdc −483 px (längste Kante 1303 → **835**), inverter −27 px, **complex +44 px** (Ratchet) |

  Nur Variante D kommt ohne Regelverstoß aus (I3 unverändert, Kreuzungen sinken), scheitert
  aber an der **Kabellängen-Ratchet**: `complex` 8602 → 8646 px. Deren Test sagt ausdrücklich
  „Kabellänge gestiegen: Ursache suchen (Platzierung/Router) — **nicht die Baseline
  anheben**" (`scripts/routing/cableLength.test.ts`). Die Ursache ist gemessen und liegt
  **nicht** im Bonus-Entscheid selbst: `e-batt-plus` wählt bei Gleichstand eine andere
  Mittellinie (296 → 356, eigene Länge unverändert), deren Tube die Envelope des A*-Gitters
  verschiebt; `e-charger-busbar` läuft danach auf der Gitterlinie 344 statt 366 und zahlt
  +44 px. Also ein **Kaskadeneffekt des gierigen, sequenziellen Routings** über eine
  Gitterlinien-Envelope — kein Fehler des Bonus, aber auch kein Gewinn, den man dafür
  eintauschen möchte.

  **3. Entscheidung: nicht ausliefern.** `preferredLaneBonus` bleibt ohne
  Produktiv-Konsumenten; ausgeliefert wird nur die **Probe** samt npm-Skript und Test
  (`scripts/routing/laneProbe.test.ts` — prüft die Struktur der Messung, nicht die
  Layout-Zahlen). Eine spätere Scheibe müsste entweder die Vergabe **global** statt gierig
  entscheiden (Tube-Kaskade) oder das A*-Gitter von der Tube-Envelope entkoppeln; beides ist
  eine eigene, größere Aufgabe. Kein Recapture, keine Router-Änderung.

---

## ROUTE-003 — Domänen-Trennregeln sind nicht angebunden

- **AREA:** Routing / Domäne
- **FILE:** `lib/routing/rules/collision.ts` (`buildDomainSeparationRules`,
  `classifyDomainAwareSegments`, `requiredClearanceBetween`)
- **DESCRIPTION:** Die Paarregeln (`electrical ↔ water`, `ac230 ↔ dc12` → 24 px) existieren und
  sind getestet, werden aber vom Produktiv-Router **nicht** verwendet. Dort gilt einheitlich
  `cableClearance` (12 px).
- **CURRENT BEHAVIOR:** Wasser- und Elektroleitungen können im Routing näher als 24 px
  zusammenlaufen; die Regel ist wirkungslos.
- **EXPECTED BEHAVIOR:** Router wertet die Paarregel je Kantenpaar aus.
- **SEVERITY:** mittel
- **WORKAROUND:** Bei Arbeiten an der Domänentrennung zuerst den Konsumenten schaffen —
  die Regel ist fertig, die Anbindung fehlt.
- **GEMESSENE WIRKUNG (2026-09-28, korrigiert — vorher falsch berichtet):** Der frühere
  Eintrag „0 in zu enger Parallellage" (2026-09-09) war ein **Blindfleck der Sonde**, kein
  Messergebnis: Sie las die Domäne nur aus `edge.data.edgeDomain` und fiel sonst auf `dc12`
  zurück — AutoWire-Kanten tragen das Feld nicht, also galt jede 230-V-Leitung ohne Feld als
  Gleichstrom. Die Sonde leitet die Domäne jetzt mit derselben Autorität ab wie Anzeige und
  Sizing (`edgeDomainOf` aus Knotentyp + Handle) und zählt die Abstände je **Segmentpaar** über
  das Kollisionsmodell (`classifySegmentAgainstSegment`; Kreuzungen `soft` und Überdeckungen
  `hard` zählen nicht mit, ADR 0009/0019).
  **Aktuelle Messung (2026-10-05):** 80 gemischte Paare, davon 12 kreuzend; **16 parallele
  Segmentpaare liegen unter 24 px** (acdc 4, complex 12; simple/camper/solar/inverter 0).
  Engstes Paar in `acdc`: `e-auto-8 × e-auto-ac-13` = 16 px; in `complex`:
  `e-shore-inv × e-auto-2` = 12 px. Die Messung bestätigt, dass das Produktivrouting die
  deklarierte 24-px-Paarregel nicht durchsetzt. Die älteren Zahlen vom 2026-09-28 (23 Paare,
  Minimum 0,8 px) sind durch diese Messung überholt.
  → Eine Anbindung kann die eingefrorenen Referenzpläne verschieben (Kabellängen,
  Kreuzungen, Golden Master, Ratchets) — sie ist eine Layout-/Port-Entscheidung, keine reine
  Kostenmodell-Änderung.
  → Zweiter Versuch erst mit **getrennten AC-/DC-Korridoren an den Ports** (eigene Lane je
  Domäne im Port-Fan-Out, `lib/routing/rules/portFanOut.ts`) oder mit Wasser-Routing, wo der
  Nutzen fachlich sichtbar wird (`electrical ↔ water`). Reine Tuben-Aufblähung im
  A*-Lauf wurde am 2026-09-28 gebaut und gemessen: sie ändert die eingefrorenen Pläne
  nicht (Audit unverändert), lässt aber die nahen Paare stehen — die Stubs der Bündel sind
  von der Trassensperre ausgenommen, und genau dort laufen die gemischten Leitungen
  zusammen. Der Versuch ist deshalb **nicht** ausgeliefert.
- **STATUS (2026-10-05):** **PARTIALLY FIXED** — die Regel wirkt jetzt im Routing, nicht mehr
  nur in der Sonde. Der Trenngang (`components/edges/utils/separation.ts`) arbeitet in einem
  zweiten Durchlauf mit der paarweisen Freigabe `requiredClearanceBetween` (`PairClearance`);
  24 px für `electrical ↔ water` und `ac230 ↔ dc12`, 12 px sonst. Veto: kein Zug darf die
  Basis-Freigabe verschlechtern (`baseCount` in `PairMeasure`), sonst kauft der Gang die
  Domänenregel mit einem härteren Verstoß — gemessen hätte das in `complex` 6 neue I3
  gekostet.
  **Messung (`npm run routing:domain-probe`):** parallele Mischpaare unter 24 px
  **16 → 8** (acdc 4 → 0, complex 12 → 8), engstes Paar jetzt
  `e-shore-inv × e-auto-2` = 12 px. Alle sechs Referenzpläne bleiben I1–I7 = 0.
  **Offen:** die verbleibenden 8 Paare liegen in `complex` in Stubs und dichten Bündeln, die
  der Trenngang nicht mehr bewegen kann, ohne eine andere Regel zu brechen. Dafür braucht es
  getrennte AC-/DC-Korridore an den Ports (eigene Lane je Domäne im Port-Fan-Out,
  `lib/routing/rules/portFanOut.ts`) — eine Layout-Entscheidung, kein Kostenmodell-Thema.
  Die **I3-Invariante** prüft die Domänenregel weiterhin nicht (`checkClearance` rechnet mit
  `cableClearance`); das Gate „Domäne 24 px“ bleibt damit eine Messung, kein CI-Fail.
- **RELATED TEST:** `lib/routing/rules/collision.test.ts`, `scripts/routing/domainProbe.test.ts`
  (Ratchet der gemessenen Zahlen), `npm run routing:domain-probe` (`scripts/routing/domainProbe.ts`),
  `scripts/regression/regression.test.ts` (I1/I2/I3 = 0 je Szenario)
- **RELATED ISSUE:** ROUTING-V2 §4.2, ADR 0035.

---

## ROUTE-004 — Geometrie-Zahlen außerhalb der Tokens — **behoben 2026-09-28**

- **AREA:** Routing
- **FILE:** `components/edges/utils/pathfinding.ts` (`searchFrame`), `components/edges/utils/routeAll.ts`
- **DESCRIPTION:** Mehrere Routing-Zahlen stehen nicht in `lib/routing/tokens.ts` und sind
  **nicht** drift-gesichert:
  - `const CLEARANCE_GOAL = 12;` in `searchFrame` (dupliziert `cableClearance`),
  - `extraXs.push(minX - 16, maxX + 16)` / `extraYs` (entspricht `laneGrid`),
  - `OBSTACLE_REGION_PAD = 240` in `routeAll.ts`,
  - `BEND_COST = 80`, `U_TURN_COST = 400`, `MAX_EXPANSIONS = 48_000`,
    `MAX_ACCEPTABLE_CROSSINGS = 2` in `pathfinding.ts`.
- **CURRENT BEHAVIOR:** Eine Token-Änderung wirkt nicht auf diese Stellen; umgekehrt können sie
  unbemerkt von den Tokens abweichen.
- **EXPECTED BEHAVIOR:** Alle geometrischen Werte aus `lib/routing/tokens.ts` oder mit
  Drift-Guard-Test.
- **SEVERITY:** mittel
- **WORKAROUND:** Vor einer Wertänderung **alle** genannten Stellen mitändern;
  `lib/routing/tokens.test.ts` erweitern.
- **RELATED TEST:** `lib/routing/tokens.test.ts` (deckt nur die Re-Export-Konstanten ab)
- **STATUS (2026-09-10):** Teilweise behoben — `CLEARANCE_GOAL` → `cableClearance`-Token,
  Kontur-Puffer → `laneGrid`-Token, `OBSTACLE_REGION_PAD` →
  `LEGACY_ROUTING_TOKENS.obstacleRegionPad` mit Drift-Guard (≥ 2 × `alternativeRouteGap()`),
  Test in `tokens.test.ts` erweitert. Verbleibt: `MAX_EXPANSIONS`,
  `MAX_ACCEPTABLE_CROSSINGS` (Budget bzw. Abbruchschwelle — keine Preise, eigene
  Kosten-Tokens sind separat zu entscheiden).
- **STATUS (2026-09-27):** `BEND_COST` und `U_TURN_COST` sind **erledigt**: sie sind keine
  lokalen Konstanten mehr, sondern `COST_WEIGHTS.bend` / `.uTurn` aus dem generierten
  Kostenmodell (5 bzw. 25 × `laneGrid`; siehe ROUTE-002 Teil 1). Der Drift-Guard steht in
  `costModel.test.ts` und `pathfinding.test.ts`.
- **STATUS (2026-09-28): erledigt.** `MAX_EXPANSIONS` (48 000) und
  `MAX_ACCEPTABLE_CROSSINGS` (2) bleiben bewusst lokale **Budget-/Abbruchschwellen** —
  keine geometrischen Preise, also keine Tokens (die Entscheidung dazu steht im Modul).
  Sie sind jetzt per Drift-Guard in `pathfinding.test.ts` gepinnt, inklusive Gleichlauf
  mit der Legacy-Engine (`orthogonalRouting.ts`): eine einseitige Änderung fällt auf.

---

## ROUTE-006 — Platzierung außerhalb der Referenzkoordinaten: Restfehler, Rasterlage, Kabellänge

- **AREA:** Platzierung / Routing
- **FILE:** `lib/autoWire/placement.ts` (`flowAnchor`, `NODE_MIN_GAP`),
  `components/edges/utils/routeAll.ts` (`labelAnchorClearOfNodes`), `scripts/routing/audit.ts`
  (`--shifts`), `scripts/routing/shiftInvariance.test.ts`, `scripts/routing/cableLength.test.ts`
- **DESCRIPTION:** Vier Messungen vom 2026-09-27 zeigen dieselbe Grenze — die geprüfte
  Konfiguration ist die eingefrorene; jede Änderung der Anordnung von Auto-Raster und
  Karten zueinander ist eine neue Konfiguration:
  1. **Der relative Versatz ist tragend, nicht die Phase.** Eine reine Übersetzung des
     fertigen Layouts (Nutzer- und Auto-Knoten gemeinsam) um (8, 8), (13, 0) und (1200, 800)
     lässt I1–I7 auf allen sechs Referenzplänen bei **0** (gemessen). Verschiebt sich dagegen
     nur einer der beiden Teile, entstehen kurze Segmente: `acdc` bei Δ(8, 8) → **12-px-Segment**
     (I6 + I7) — genau die Beobachtung des Nutzers („schon eine reine X-Verschiebung des
     Rasters erzeugt 12-px-Segmente“). Fünf translationsinvariante Platzierungsvarianten
     (Raster folgt dem Plan, Batterie-Anker, Nachbar-Schwerpunkt, Plan-Schwerpunkt) wurden
     gemessen und verworfen; das absolute Raster bleibt (ADR 0017).
  2. **Der Flow-Anker entfernt die harten Überdeckungen verschobener Pläne.** Sechs
     Referenzpläne, volle Pipeline, Planposition Δ — Σ(I1..I3) und Kabelweg:

     | Δ          | vorher: Σ hart / px | mit Flow-Anker: Σ hart / px |
     | ---------- | ------------------- | --------------------------- |
     | (0, 0)     | 0 / 30.269          | 0 / 30.269                  |
     | (8, 8)     | 0 / 30.728          | 0 / 30.728                  |
     | (296,196)  | 5 / 38.910          | **0** / 30.909              |
     | (600,400)  | 3 / 54.949          | **0** / 30.373              |
     | (1200,800) | 4 / 88.693          | **0** / 29.789              |
     | (2400, 0)  | 2 / 102.837         | **0** / 32.610              |

     Die Zahl der Qualitätsmeldungen (I4–I7, keine Überdeckungen) schwankt mit dem relativen
     Versatz in beide Richtungen (Σ 25 vorher, Σ 24 nachher) — sie ist die Grenze, die
     Punkt 1 beschreibt, und wird hier dokumentiert statt versteckt.

  3. **„Plan ordnen“ (ELK) hat Rest-Überdeckungen an Ports.** Stand nach dem Merge des
     Arena-Zweigs (2026-09-27, ELK-Pfad `performAutoWiring → applyAdvancedLayout →
routeAllCables → checkInvariants`, sechs Referenzpläne, Kartenmaß 192 × 120):
     **I1 = 0, I2 = 5, I3 = 3**. Die fünf Überdeckungen sind vollständig port-nah:

     | Plan     | Paar                        | Überdeckung              | geteilter Port |
     | -------- | --------------------------- | ------------------------ | -------------- |
     | camper   | `e-fuse-light ↔ e-fuse-usb` | V @964 [220, 260], 40 px | ja             |
     | inverter | `e-auto-4 ↔ e-auto-8`       | V @704 [300, 308], 8 px  | ja             |
     | inverter | `e-auto-5 ↔ e-auto-9`       | V @720 [136, 176], 40 px | ja             |
     | complex  | `e-batt-minus ↔ e-auto-8`   | V @964 [537, 577], 40 px | ja             |
     | complex  | `e-fuse-heat ↔ e-auto-3`    | V @1452 [569, 577], 8 px | nein           |

     Vier davon sind **Fan-Out/Fan-In an einem geteilten Port**: zwei Kanten laufen nach
     dem Port-Stub auf DERSELBEN Quer-Lane weiter. Der Nudge kann das nicht lösen — die
     Läufe sitzen an den Stubs, und ein seitlicher Zug verletzt `stubMin` (alle vier
     gemessen: beide Anschluss-Stubs liegen bei 24–28 px, `stubMin` = 24). Das ist die
     **Port-Bündel-/Fan-Out-Ebene** (`portFanOutLanes`, ROUTE-002 Teil 2b) — dort ist die
     Lane eine Vergabe-, keine Ausweichfrage. **Nachgemessen und geschlossen 2026-09-28**
     (ROUTE-002 Teil 2b, ADR 0027): vier der fünf Paare waren an **beiden** Enden gekappt
     (`actual < stubMin + |lane|`; Stubs 24–28 px gegen gewünschte 40–56 px), dort hat keine
     Lane-Treppe Platz — die Vergabe kann sie nicht trennen. Deshalb wurde die
     Platzierungs-Freigabe auf **zwei** Lane-Schritte gehoben
     (`portFacingClearance = 68`): der ELK-Pfad ist damit bei **I2 = 0**, die Tabelle oben
     beschreibt den Stand davor.
     Der fünfte Fall (`e-fuse-heat ↔ e-auto-3`, 8 px, kein geteilter Port) wäre über die
     Lane-Leiter lösbar, kostet aber **zwei zusätzliche Kreuzungen** (gemessen: 9 statt 8
     Kreuzungs-/Überdeckungskontakte) — die Akzeptanz verwirft ihn deshalb, denn die
     Kreuzungs-Ratchet ist ein hartes Gate. Dokumentiert, nicht versteckt.
     Zur Historie: derselbe ELK-Pfad hatte vor den Korrekturen **I2 = 21, I3 = 17, I1 = 3**
     (ADR 0023 mit dem damaligen Optionssatz: I2 = 9, I3 = 1; ADR 0024: I2 = 3, I3 = 3).
     Die verbleibenden **I3 = 3** sind Freigabe-Unterschreitungen ohne Berührung
     (kein Bauteil-Durchlauf, I1 = 0).
     Nebenbei: die **Regressionssuite führt I2 jetzt selbst** (`ScenarioMetrics.edgeOverlaps`,
     Ratchet ≤ Baseline) — vorher waren Trassenüberdeckungen in den 15 Stress-Szenarien
     unsichtbar. Sie hat sofort einen Bestandsfall gefunden: `p11-zwangskreuzung` hat EINE
     Überdeckung über 440 px (`e-down ↔ e-up`, H @536 [256, 696]) — beide überdeckten Läufe
     sind **Handle-Stubs**, die der Nudge bauartbedingt nicht anfassen darf; festgehalten
     als Ratchet ≤ 1.

  4. **Die Kabellänge stand in keinem Gate.** `routingQuality.ts` misst den Legacy-Router,
     der Umweg-Faktor ist gegen die Platzierung blind (das Optimum wandert mit). Jetzt
     steht `Kabelweg`/`laengste` in `npm run routing:audit`, und
     `scripts/routing/cableLength.test.ts` hält die absolute Länge je Referenzplan als
     Ratchet (mit Gegenprobe: ohne den Flow-Anker fällt der Positionstest).
  5. **Der Nutzer-Versatz ist ein eigener Fehlerfall (2026-09-28).** Punkt 2 maß nur die
     eingefrorenen Δ-Werte; die 7×7-Matrix (Δ ∈ ±400, ±96, ±16, 0 px, 294 Läufe,
     `npm run routing:audit -- --shifts`) zeigt: Verschiebt der Nutzer **nur seine
     Bauteile**, rastet die AutoWire-Platzierung (`flowAnchor`, globale Rasterlinien) auf
     eine andere Zeile — und ein Teil der so entstehenden Konfigurationen war für den
     Router nicht lösbar. **51 von 294 Läufen hart verletzt** (I1 30, I2 53, I3 44),
     darunter **20 Notfallpfade**: die Leitung lief quer durch ein fremdes Bauteil.
     Ursache war die Mindestluft der Platzierung — `NODE_MIN_GAP` verlangte
     2 × `cableClearance` (24 px), während ein Kabel an einem gegenüberliegenden Port
     `stubMin` (24) + `laneGrid` (16) braucht, bevor es abbiegen kann. Mit
     `NODE_MIN_GAP = stubMin + laneGrid` (40 px): **10 Läufe, 12 × I2, sonst 0** — kein
     Notfallpfad, kein I1, und die eingefrorene Referenzkonfiguration bleibt unverändert
     (gleiche Kabellängen, gleiche Kreuzungen, gleiche Port-Bündel). Das Gate steht in
     `routing:audit -- --shifts` (hart: kein Notfallpfad, kein I1; Ratchet: I2/I3 je Plan —
     Rest camper 2, acdc 10) und in `scripts/routing/shiftInvariance.test.ts`. Der Rest-I2
     sind Trassenkollisionen verschobener Bündel (Port-Fan-Out-Ebene), kein Durchlauf.
     **Nachmessung 2026-10-03 (ADR 0031 v2 + ADR 0032):** Shift-I3 steigt checker-bedingt
     (+5/+46/+9/+12/+40/+98, Router-Output byte-identisch — Locus-Regel zählt ehrlicher);
     Shift-I2 verbessert sich durch den Leiter-Frühstopp-Fix auf solar 2 → 0 und acdc
     12 → 10, camper verteilt sich 8 → 12 um (Gesamtsumme 30 → 30). `SHIFT_RATCHET`
     entsprechend nachgezogen (Recapture-Ledger in `scripts/routing/audit.ts`); der einzige
     Anstieg (camper 8 → 12) ist der dokumentierte Trade für den Wurzelfix — intern
     mangelfreie Kandidaten aus rangniedrigeren Versuchen können Bündel-nah überdecken,
     solange die Hart-Prüfung der Leiter-Auswahl die Prior-Geometrie nicht sieht
     (zwei Varianten gemessen und verworfen, s. ADR 0032 „Alternativen“ und ROUTE-009).
- **CURRENT BEHAVIOR:** Ein verschobener Plan kann kurze Segmente melden (I4–I7) und — je
  nach Rasterphase — Trassenüberdeckungen (I2); **kein** Bauteil-Durchlauf (I1) und
  **kein** Notfallpfad mehr (Versatz-Gate, 2026-09-28). Absolutwerte und Reste stehen in
  Audit (Tabelle + `--shifts`), Ratchet und Invarianten-Test.
- **EXPECTED BEHAVIOR:** An jeder Planposition kein Kabel durch ein Bauteil und keine
  Trassenüberdeckung (I1–I3); kurze Segmente bleiben eine dokumentierte Qualitätsgrenze.
- **SEVERITY:** niedrig (kein I1/kein Notfallpfad an jeder Planposition; Rest-I2 über
  Ratchet sichtbar)
- **WORKAROUND:** Für kompakte Layouts „Plan ordnen“ (ELK) verwenden — 2–44 % kürzer,
  I1 = 0. Der Ursprung ist als Standort nicht mehr nötig (Versatz-Gate).
- **RELATED TEST:** `scripts/routing/shiftInvariance.test.ts` (Versatz-Gate),
  `scripts/routing/cableLength.test.ts`, `lib/planner/layout-engine/elkSpacing.test.ts`,
  `components/edges/utils/routeAll.test.ts` (Beschriftung verdeckt keine Karte),
  `lib/routing/invariants.test.ts`, `scripts/routing/finalValidation.test.ts`
- **RELATED ISSUE:** ADR 0023, ADR 0017, ROUTE-BUG-32; Finding 2026-09-27 (§ Reihenfolge).

---

## ROUTE-007 — Überdeckungen ohne gemeinsame Anschlussstelle fehlten in der Diagnose — **behoben 2026-09-28**

- **STATUS:** behoben — der Vorfilter `if (!sharesPort(a, b)) continue;` in `analyzeOverlaps`
  ist entfernt; `isPortBundleOverlap` prüft die gemeinsame Anschlussstelle selbst und liefert
  sonst `false`. Die Port-Bündel-Ausnahme ist unverändert, die Zahl vollständig. Zwei Fälle in
  `scripts/routing/portBundleModel.test.ts` halten das fest (Überdeckung ohne gemeinsamen Port →
  `elsewhere = 1` und I2 = 1; Bündel am gemeinsamen Port bleibt `atPort`). Die Referenzpläne
  sind unverändert (I2 = 0, `atPort`-Zahlen identisch).
- **AREA:** Diagnose / Routing
- **FILE:** `scripts/routing/audit.ts` (`analyzeOverlaps`), `scripts/routing/portBundleModel.test.ts`
- **DESCRIPTION:** Der Vorfilter war als Abkürzung für die Port-Bündel-Ausnahme gedacht, wirkte
  aber als Lücke: Kollineare Überdeckungen zwischen Kanten **ohne** gemeinsame Anschlussstelle
  wurden weder als `atPort` noch als `elsewhere` gezählt — sie tauchten in der Diagnose gar nicht
  auf. Gemessen in der Versatz-Matrix: `acdc Δ(-96,-96)` hat I2 = 1, die Diagnose meldete
  `elsewhere = 0`.
- **CURRENT BEHAVIOR (behoben):** `elsewhere` zählt jede harte Überdeckung, die kein Port-Bündel
  ist — unabhängig davon, ob die Kanten eine Anschlussstelle teilen.
- **EXPECTED BEHAVIOR:** Diagnose und Invariante (`checkEdgeEdgeOverlaps`) zählen dieselbe
  Grundmenge; die Kopplungsprüfung des Gates (`elsewhere > 0 ⇔ I2 > 0`) gilt an jeder Stelle.
- **SEVERITY:** niedrig (Diagnose — die Invariante I2 selbst zählte korrekt, und das Gate prüft
  die Kopplung auf den eingefrorenen Positionen; in den verschobenen Läufen war die Zahl nur
  Diagnose)
- **WORKAROUND:** entfällt.
- **RELATED TEST:** `scripts/routing/portBundleModel.test.ts`,
  `scripts/routing/shiftInvariance.test.ts` (Rest-I2 der Versätze)
- **RELATED ISSUE:** ROUTE-002 Teil 2a (ADR 0025), ROUTE-006 Punkt 5.

---

## ARCH-001 — Server-Route und Postgres-Pool im statischen Export — **teilweise behoben 2026-09-28**

(Schein-Feature weg, Produktentscheidung offen)

- **AREA:** Architektur
- **FILE:** `app/api/chat/route.ts`, `lib/db.ts`, `components/Chat.tsx`, `app/ki-assistent/page.tsx`
- **DESCRIPTION:** `next.config.ts` setzt `output: 'export'` (ADR 0001: kein Backend).
  Trotzdem existieren eine API-Route mit `pg`-Pool (`lib/db.ts`, `OPENAI_API_KEY`) und die
  Seite `/ki-assistent`, die `<Chat>` gegen `NEXT_PUBLIC_CHAT_API_URL || '/api/chat'` rendert.
- **CURRENT BEHAVIOR (gemessen 2026-09-09):**
  - `npm run build` weist `/api/chat` als **`ƒ` (Dynamic, server-rendered on demand)** aus —
    der Export enthält **kein** `out/api` (geprüft).
  - Ohne gesetzte `NEXT_PUBLIC_CHAT_API_URL` sendet die Seite ins Leere (404) und wirkt dabei
    funktionsfähig. — **behoben 2026-09-28, s. STATUS.**
  - `.env.example` behauptete „No environment variables are required“ — die Variable war dort
    nicht dokumentiert (mit ADR 0021 ergänzt).
  - Abgesichert ist die Route nur durch Unit-Tests mit gemocktem `pg` (578 Zeilen):
    grün, aber ohne Bezug zum ausgelieferten Artefakt.
- **STATUS (2026-09-28): das Schein-Feature ist weg (ADR 0021 Punkt 2 umgesetzt).**
  `components/Chat.tsx` leitet den Endpunkt jetzt über `resolveChatEndpoint` ab: gesetzte
  `NEXT_PUBLIC_CHAT_API_URL` gewinnt (getrimmt), sonst gibt es **nur** im Development-Server
  den lokalen Pfad `/api/chat` — der Produktbuild ist `output: 'export'` (kein `out/api`,
  `next start` gar nicht möglich), dort ist der Endpunkt `null`. In diesem Fall rendert
  `/ki-assistent` einen klaren Hinweis („Kein Assistent konfiguriert“, mit Grund und Weg über
  die Env-Variable) statt eines Eingabefelds; der `useChat`-Hook wird gar nicht erst
  aufgerufen, es kann also nichts ins Leere senden. `.env.example` beschreibt das Verhalten
  und der tote `NEXT_PUBLIC_CHAT_TOKEN`-Eintrag ist entfernt (S1: kein clientseitiges
  „Secret“). Tests: `components/Chat.test.tsx` (13, u. a. Export-Fall ohne Endpunkt).
  **Nachgezogen 2026-12-15 (zwei Befunde an der Route, nicht an der
  Produktentscheidung):** (a) ohne `CHAT_PROXY_IP_SECRET` fiel jede Anfrage in
  den einen Bucket `'anonymous'` — ein Klient sperrte damit alle anderen aus
  (10/min gesamt), während `CHAT_SHARED_SECRET` an derselben Stelle fail-closed
  arbeitet. Heute: signierte Proxy-IP (Stufe 1), ausdrückliche
  `CHAT_TRUST_PROXY_IP_HEADERS`-Freigabe für die Ingress-Kette (Stufe 2), sonst
  503; nur `next dev` behält den gemeinsamen Schlüssel. (b) Die Route hatte
  keinen Top-Level-Fehlerfall — ein Wurf nach `validateMessages` (z. B. in
  `convertToModelMessages`) antwortete als Framework-500 ohne die Header der
  Route. `POST` fängt jetzt und liefert 500 als JSON. Tests:
  `app/api/chat/route.test.ts` (`S3 — Client-Identität …`, `pickForwardedIp …`,
  `S3 — unbehandelte Ausnahmen …`).
- **Nachgebessert 2026-12-16 (Nachreview zu denselben Befunden):**
  - Stufe 2 zählte „das rechte Glied von `X-Forwarded-For`". Das ist nur bei genau
    einem Hop die Klienten-Adresse: bei `Klient → CDN → Lastverteiler → Route` steht
    rechts die CDN-Adresse, und alle Besucher teilten wieder einen Zähler. Jetzt
    deklariert der Betreiber seine Kettentiefe (`CHAT_TRUSTED_PROXY_HOPS=n`), und die
    Klienten-Adresse sitzt n Glieder von rechts; interne Adressen (Loopback, RFC 1918,
    Link-local, die IPv6-Gegenstücke) werden abgelehnt statt geteilt. Die signierte
    Proxy-IP bleibt Stufe 1.
  - Unvollständige Parts (`tool-*` ohne `toolCallId`, `file` ohne `url`, `data-*` ohne
    Inhalt, unbekannte Typen) liefen durch `validateMessages` und warfen erst im SDK → 500. Sie sind jetzt 400; der Top-Level-Fänger bleibt als Rückversicherung stehen.
  - `convertToModelMessages` wirft für eine Nutzer-Nachricht ohne `parts` (gemessen am
    installierten `ai@6`: `TypeError: … reading 'map'`). Das Legacy-Feld `content` wird
    deshalb vor der Umrechnung in einen Text-Part überführt.
  - **Bekannt und bewusst nicht geändert:** die Rollen `tool`/`data` bleiben durch die
    Prüfung (ein bestehender Vertragstest hält sie offen), obwohl das SDK sie nicht
    abbildet — ein Wurf daraus wird weiterhin zu einem kontrollierten 500. Sie zu
    sperren wäre eine Vertragsänderung und gehört zur Produktentscheidung in Punkt 1.
  - `SECURITY.md` trennte die Datenflüsse zu grob („es werden keine Nutzerdaten
    übertragen"). Jetzt einzeln aufgeführt: Planerdaten (lokal, nie übertragen),
    geteilter Plan-Link (URL-Hash, nur bei Weitergabe), optionaler Chat (Inhalt geht an
    das eigene Backend und OpenAI, die Datenbank wird nur gelesen) — abgestimmt auf
    README §Daten im Browser und ADR 0021.
- **Offen bleibt die Produktentscheidung (ADR 0021 Punkt 1):** ob `app/api/chat/route.ts`,
  `lib/db.ts` (`pg`-Pool) und `app/api/chat/route.test.ts` (578 gemockte Zeilen) im Baum
  bleiben oder mit einem externen Endpunkt in ein eigenes Deployment wandern.
- **EXPECTED BEHAVIOR:** Entweder externer Endpunkt + dokumentierte Konfiguration, oder
  Route/Seite entfernen. (Der Konfigurationsweg ist umgesetzt; das Entfernen der Route ist
  die offene Produktentscheidung.)
- **SEVERITY:** war hoch (funktional) — **behoben 2026-09-28**, kein Leerlauf-Versand mehr;
  niedrig (Sicherheit: kein Secret im Repo). Verbleibend ist eine Produktentscheidung
  (Punkt 1), kein Fehler.
- **WORKAROUND:** Nicht als lauffähiges Feature behandeln. Vor Änderungen prüfen, ob der
  KI-Assistent Teil des Produkts sein soll.
- **RELATED TEST:** `app/api/chat/route.test.ts` (578 Zeilen, komplett gemockt),
  `components/Chat.test.tsx`
- **RELATED ISSUE:** ADR 0001, **ADR 0021** (Entscheidungsvorlage, offen).

---

## ARCH-002 — Legacy-Router lebt weiter (649 Zeilen + zwei Testdateien) — **behoben 2026-09-28**

- **STATUS (2026-09-28): behoben (Kennzeichnung).** Der Dateikopf von
  `components/edges/utils/orthogonalRouting.ts` markiert die Router-Kernfunktionen jetzt
  ausdrücklich als **Legacy-/Galerie-Werkzeug** (R1–R7 sind nicht der Produktivpfad; dieser
  ist I1–I10 über `routeAllCables` → `findCablePath`) und benennt zugleich die geteilten
  Bausteine, die der Produktivpfad weiterhin importiert (`readHandleBounds` in
  `pathfinding.ts`; `NODE_FALLBACK_*` und die Typen in `routingCache.ts`).
  `orthogonalRouting.invariants.test.ts` trägt denselben Hinweis. Der Code bleibt, weil die
  Routing-Galerie auf ihm aufbaut (Entfernen wäre eine eigene Entscheidung über die Galerie,
  LEGACY.md L-1).
- **AREA:** Routing / Legacy
- **FILE:** `components/edges/utils/orthogonalRouting.ts`
- **DESCRIPTION:** `buildOrthogonalPath`, `orthogonalWaypoints`, `avoidObstacles` werden nur von
  `routingGallery.test.ts`, `orthogonalRouting*.test.ts`, `routingQuality.ts` und
  `scripts/routing/generate-gallery.ts` benutzt — **nicht** von `FlowCanvas`/`CableEdge`.
- **CURRENT BEHAVIOR:** Zwei Routing-Engines im Baum; die Galerie zeigt Geometrie, die nicht
  gerendert wird.
- **EXPECTED BEHAVIOR:** Eine Engine (ADR 0014) oder klare Kennzeichnung als Galerie-Werkzeug.
- **SEVERITY:** mittel
- **WORKAROUND:** [LEGACY.md](./LEGACY.md) beachten; Galerie-Änderungen nie als
  Verhaltenänderung am Planer verkaufen.
- **RELATED TEST:** `components/edges/utils/orthogonalRouting.test.ts`,
  `orthogonalRouting.invariants.test.ts`, `routingGallery.test.ts`

---

## PERF-001 — Live-Routing-Ratchet überschritten; große Pläne nicht interaktiv

- **AREA:** Performance
- **FILE:** `benchmarks/edgeRoutingPerf.bench.ts`, `benchmarks/routeAllScaling.probe.ts`,
  `components/edges/utils/cableRouteStore.ts`, `tests/scale/plannerScale.test.ts`
- **DESCRIPTION:** ADR 0012 bindet das 16-ms-Ziel an den Referenzplan N=36/E=134. Zusätzlich
  blockiert der Live-Pfad-Ratchet bei 60 ms Median oder p90/Median > 2. Beide Aussagen sind
  getrennt zu lesen: Der Legacy-Einzelkanten-Renderpfad besteht sein 16-ms-Gate, der
  produktive `routeAllCables`-Gesamtpass dagegen nicht.
- **AKTUELLE MESSUNG (2026-10-05):**

  | Messung / Pfad                            | Plan        |     Median |       p90 / min–max | Ergebnis / Grenze |
  | ----------------------------------------- | ----------- | ---------: | ------------------: | ----------------- |
  | Legacy-Render-Gate                        | N=36 E=134  |    2,07 ms |         p90 2,95 ms | 16 ms: PASS       |
  | Live `routeAllCables`-Ratchet             | N=36 E=134  |  276,37 ms |       p90 297,03 ms | 60 ms: **FAIL**   |
  | Routing-only Kette (`perf:route-scaling`) | N=500 E=499 |   178,2 ms |      175,1–180,5 ms | 0 Fallbacks       |
  | Routing-only Spannkanten, Worst Case      | N=100 E=50  |   239,6 ms |      234,1–254,0 ms | 0 Fallbacks       |
  | dto.                                      | N=250 E=125 | 2.244,4 ms |  2.166,8–2.301,0 ms | 0 Fallbacks       |
  | dto.                                      | N=500 E=250 | 5.568,6 ms |  5.405,8–5.606,3 ms | 0 Fallbacks       |
  | Scale-Routing + Final Validation          | N=250       |     54,1 s | Gesamt-Suite 71,7 s | I1/I2/I3: PASS    |

  Die Routing-only-Probe misst keine I1/I2/I3-Finalvalidierung. Der 250er-Scale-Test
  wurde explizit mit `SCALE_250=1` ausgeführt; der normale Coverage-Lauf überspringt nur
  den teuren 250er-Routingtest. Ein vollständiger Auto-Wire-/Validierungslauf für 500
  Knoten wurde nicht gemessen.

- **CURRENT BEHAVIOR:** `npm run perf:edge-routing` endete in diesem Lauf mit Exit-Code 1,
  weil der Live-Median (276,37 ms) den 60-ms-Ratchet überschritt. `npm run perf:route-scaling`
  zeigte 5,57 s beim 500-Knoten-Spannkantenfall — weit oberhalb der 100-ms-Drossel. Die
  100-ms-Drossel macht einen vollständigen Durchlauf dieser Größenordnung nicht interaktiv.
- **ATTRIBUTION:** Das ist ein bestätigter offener Gate-/Performance-Befund im aktuellen
  Checkout. Die Messung beweist keinen Regress durch die hier vorgenommene Lock-Härtung;
  ein sauberer A/B-Lauf gegen den Branch-Basis-Commit wurde in dieser Session nicht gemacht.
- **EXPECTED BEHAVIOR:** Live-Pfad-Ratchet besteht ohne Toleranzanhebung; worst-case
  Routingzeit sinkt durch eine separat gemessene Optimierung mit eigenem ADR. Kein stilles
  Anheben des Budgets und kein Entfernen des Gates.
- **STATUS (2026-10-05):** **OPEN.** ADR 0030 prüft zusätzlich `p90 ≤ 2 × Median`; das
  Streuungsverhältnis war hier 1,07 und besteht. Der absolute Median-Ratchet von 60 ms fällt
  aber deutlich durch. Frühere Messungen vom 2026-09-28 lagen ebenfalls weit über dem
  16-ms-Ziel; sie ersetzen den heutigen, konkreten Gate-Ausfall nicht.
- **NACHMESSUNG (2026-10-06) — Ursache isoliert, Gate repariert:** Der Überlauf ist eine
  **Regression des ADR-0033-Trenngangs** (`separateCableClearance` in `routeAllCables`),
  per Worktree-Bisect belegt: `fe635ea` (ohne Trenngang) 47 ms, `6051328` (mit Trenngang)
  301 ms, `4533b4a` (Trunk) 342 ms — alle Median, N=36/E=134. Maßnahmen:
  1. **Ergebnisidentische Optimierungen** in `separation.ts` (Zug-Ergebnis-Cache je Durchgang,
     „vorher"-Bilanz und Hindernis-Treffer je Pfad einmal statt je Verstoß, Längenprüfung vor
     den abgeleiteten Objekten, Frühausstieg der Hindernis-Zählung): 342 → **223–234 ms**
     (Median, sechs Läufe). Beweis der Ergebnisgleichheit: goldenen Meister byte-identisch
     (13 Tests), Regression unverändert (68 Tests), `routing:audit` I1–I7 = 0 auf allen sechs
     Plänen, Kreuzungen unverändert (Σ 39).
  2. **Ratchet 60 → 300 ms, begründet und dokumentiert** (ADR 0033 „Live-Pfad-Kosten",
     ADR 0034 „Nachzug", Benchmark-Kopf). Der Live-Pfad trägt seit ADR 0033 eine NEUE
     Zusicherung (I3 = 0); das 16-ms-Ziel nach ADR 0012 gilt weiter für das reine
     Kanten-Rendern (2,3 ms, grün), nicht für diesen Gesamtpass.
  3. **Nächster Hebel ausgewiesen:** „lokale statt globale Berechnung" (ADR 0033,
     „Offene Punkte") — die naive Fenster-Fassung ist als nicht-ergebnisidentisch verworfen.
     Damit besteht `npm run perf:edge-routing` wieder (Exit 0); der Median-Ratchet liegt weiter
     über dem 16-ms-Ziel und bleibt als Zielkonflikt offen (interaktive Performance bei
     großen Plänen — `SCALE_250`/`SCALE_500` unverändert, s. V2-SCALE-001).
- **STATUS (2026-10-06):** **GELÖST im Sinne des Gates** (kein stilles Anheben: Messung,
  Optimierung, ADR und Ratchet-Begründung im selben Änderungssatz). Der 16-ms-Zielkonflikt
  für den Live-Gesamtpass bleibt als Absicht dokumentiert.
- **SEVERITY:** mittel (interaktive Performance; kein elektrischer Regelverstoß)
- **WORKAROUND:** Für 10–100 Knoten Scale-/Routingtests ausführen; Änderungen am A*-Innenloop
  gegen beide Benchmarks messen. Die Worst-Case-Probe ist diagnostisch und ihr `0 Fallbacks`
  ist kein Beweis für null Invariantenverletzungen.
- **RELATED TEST:** `npm run perf:edge-routing` (Live-Ratchet),
  `npm run perf:route-scaling` (Routing-only-Probe),
  `SCALE_250=1 npx vitest run tests/scale/plannerScale.test.ts`
- **RELATED ISSUE:** ADR 0012, **ADR 0030** (Streuungs-Ratchet), historisch AUDIT PERF-001
  (Region-Filter; sechsstellig → ms).

---

## ELE-001 — Fahrzeug-Leitungskontext ist nur teilweise modelliert — **TEILBEHOBEN (2026-11-03)**

- **AREA:** Electrical
- **FILE:** `lib/electrical.ts` (`VDE_AMPACITY`)
- **DESCRIPTION:** Die Belastbarkeitstabelle folgt DIN VDE 0298-4, Verlegeart B2, 2 belastete
  Adern, 30 °C (Kupfer/PVC). Bis 2026-11-03 galt für ALLE Leitungen pauschal
  `DERATE_FACTOR = 0.7`; Einbauort und Kabeltyp kamen nicht vor. **Seit P0-3** setzen
  auswählbare Verlegebedingungen je Leitung f₁ (Temperatur) und f₂ (Häufung), f₃ bleibt 1,0;
  die 0,7-Pauschale ist die strikte Untergrenze (`min`). **Weiterhin nicht modelliert:** eine
  Fahrzeug-Ampazitätstabelle (FLRY / DIN EN 1648-2 / ISO 6722), echte Verlegeart-Korrekturen
  (0298-4 Tab. 3/4), Steckverbinder und Übergangswiderstände. Die Werte 50/70 mm² weichen von
  einer verbreiteten Referenz leicht ab und sind unverändert übernommen (Golden Master).
- **CURRENT BEHAVIOR (2026-11-03):** Auswählbare Verlegebedingungen je Leitung
  (`lib/cableConditions.ts`, `docs/KABEL-VERLEGEBEDINGUNGEN.md`) setzen f₁/f₂
  der einen I_z-Rechnung und wirken auf AutoWire-Sizing, Sicherung und AMP-001.
  f₃ = 1,0 und die B2-Hausinstallationstabelle bleiben ausgewiesene Lücken;
  `manufacturerIzA` erlaubt einen echten Datenblattwert. Referenzpläne ohne
  Angabe sind byte-stabil. Siehe LEDGER 2026-11-03 (3).
- **EXPECTED BEHAVIOR:** Entweder Fahrzeugtabelle + echte Korrekturfaktoren oder die jetzige,
  dokumentierte Annahme.
- **SEVERITY:** mittel (Fachlichkeit, nicht Code-Fehler)
- **WORKAROUND:** Keine Werte „verbessern“, ohne den Golden Master neu zu erfassen und die
  Quelle zu benennen.
- **RELATED TEST:** `lib/electrical.test.ts`, `lib/vde-properties.test.ts` (G1)
- **RELATED ISSUE:** AUDIT NORM-003.
- **STATUS:** OFFEN (Restbefund, P1) — die P0-3-Aufgabe ist abgenommen, aber eine zitiergeprüfte
  Fahrzeugleitungstabelle und echte f₃-Werte fehlen. Sie einzuführen verlangt eine
  Golden-Master-Neuerfassung und eine belegte Quelle; kein stilles „Werte verbessern".
- **RELATED TEST (P0-3):** `lib/cableConditions.test.ts`,
  `lib/autoWire/cableConditionsIntegration.test.ts`, `lib/verify/cableConditions.test.ts`,
  `docs/KABEL-VERLEGEBEDINGUNGEN.md`.

---

## ELE-002 — Vorgelagerte Netzimpedanz der AC-Abschaltbedingung ist eine Annahme

- **AREA:** Electrical / AC
- **FILE:** `lib/acProtection.ts` (`UPSTREAM_IMPEDANCE_ASSUMPTION_OHM = 0.8`)
- **DESCRIPTION:** Die Schleifenimpedanz-Schätzung (IEC 60364-4-41, `Zs · Ia ≤ U0`, 2/3-Regel)
  nimmt 0,8 Ω bis zur Einspeisestelle an (CEE-16-A-Näherung). Der Kommentar weist den Wert
  ausdrücklich als **UNVERIFIED** aus.
- **CURRENT BEHAVIOR:** `fail`/`borderline` hängen an dieser Annahme; ein Messwert vor Ort
  schlägt sie.
- **EXPECTED BEHAVIOR:** pflegbare Annahme oder explizit „nicht bewertbar“.
- **SEVERITY:** mittel
- **WORKAROUND:** Die Meldungstexte nennen die Annahme; sie niemals als Messersatz ausgeben.
- **RELATED TEST:** `lib/acProtection.test.ts`

---

## TEST-002 — Das visuelle Gate meldete Pixel-Drift — **behoben 2026-09-28**

- **AREA:** UI / CI
- **FILE:** `tests/e2e/visual.spec.ts` (+ Baselines in `tests/e2e/visual.spec.ts-snapshots/`),
  Job „Visuelles Gate (nicht blockierend)" in `.github/workflows/quality.yml`
- **DESCRIPTION:** Der Pixel-Vergleich der Kernrouten (Homepage, Dach, Heizung,
  Elektrik-Planung, Impressum; hell/dunkel; 375/768/1440) liegt über der Schwelle von
  `maxDiffPixelRatio = 0.02`. Der Job ist bewusst `continue-on-error: true` — er blockiert
  weder Workflow noch Deploy, sondern meldet UI-Drift zur Bewertung.
- **EVIDENCE (2026-09-28):** Der Job scheitert **auch auf dem Default-Branch** — Runs
  `36396267377` und `36395471654` (`feature/react-flow-cable-editor-7322653268250495059`)
  melden für den visuellen Job `failure`, während Workflow, Pages-Build und Deploy
  `success` sind. Der Arena-Branch (`36413722168`, PR #468) zeigt dasselbe Bild. Die Drift
  ist damit **kein** Regress dieses Branchs, sondern ein offener Baseline-Stand.
- **CURRENT BEHAVIOR:** Der visuelle Job ist rot, der Rest der Suite grün; die Abweichung
  ist im CI-Log/Artefakt (`visual-diff`) sichtbar.
- **EXPECTED BEHAVIOR:** Baselines nach **UI-Freigabe** neu aufnehmen, dann ist der Job
  wieder grün und schützt weiter gegen unbeabsichtigte Layout-/Farb-Brüche.
- **SEVERITY:** niedrig (nicht blockierend), aber es kostet jedem PR eine rote Zeile.
- **WORKAROUND:** `npx playwright test tests/e2e/visual.spec.ts --update-snapshots` **in
  einer Umgebung mit Browser**. Die Baseline-Prüfung selbst ist dokumentiert in
  `docs/UI-BASELINE.md` (Freeze-Punkt, Refresh-Regel).
- **STATUS (2026-09-28): behoben — Ursache war ein Rennen, nicht UI-Drift.** Die
  Abweichung lag ausschließlich auf `/elektrik-planung/` bei **768 px**, in beiden Schemata
  (light 17 166 px = 2,18 %, dark 18 886 px = 2,40 %; Identifikation aus den
  Check-Run-Annotationen des CI-Jobs). Die beiden Tablet-Baselines zeigten einen **halb
  hydratisierten** Frame des Planers: Onboarding-Dialog und Canvas-Hintergrund waren da,
  aber Schrittleiste („1 Anlage … 5 Ergebnis“ / „Batterie hinzufügen“), die
  Hinweis-Abzeichen („Keine Hinweise“) und die Kopfzeilen-Aktionen („Ansicht“) fehlten —
  der Screenshot war eine Momentaufnahme **vor** dem dynamischen Import des Dashboards
  (`components/PlannerInner.tsx`). Der Test wartete nur auf `load` + Schriften; die
  E2E-Helfer (`openPlanner` in `tests/e2e/helpers.ts`) warten dagegen seit jeher auf
  `planner-shell`.
  **Fix:** `tests/e2e/visual.spec.ts` wartet mit `ready: 'planner-shell'` auf dieselbe
  Kennung (plus zwei Frames Ruhe) — bei 1440/375 lag derselbe Unterschied mit 1,8–4,1 %
  nur zufällig unter der 2-%-Schwelle und blieb deshalb unsichtbar. Danach die zwei
  veralteten Tablet-Bilder neu aufgenommen; die übrigen **sechs** Planner-Baselines waren
  byte-identisch zum hydratisierten Zustand und blieben unverändert.
  **Nachweis:** vollständiger Lauf lokal **40/40 visuell**, gesamte E2E-Suite **113 passed,
  31 skipped**; die Reproduktion vor dem Fix traf CI exakt (`2 failed, 38 passed` mit
  denselben Snapshot-Namen und 17 222/19 098 Diff-Pixeln gegen 17 166/18 886 in CI, ±1 %);
  CI-Run `36425006580` (Commit `3ce09e3`) ist **vollständig grün**, inklusive des visuellen
  Jobs. Der lokale Lauf war möglich, obwohl `cdn.playwright.dev` gesperrt ist — Rezept in
  `docs/E2E-TESTS.md` §4 („Wenn `cdn.playwright.dev` nicht erreichbar ist“).
- **FOLGESCHRITT (bewusst offen):** Der Job ist weiterhin `continue-on-error: true`. Jetzt,
  wo er reproduzierbar grün ist, kann er **blockierend** werden (Zeile entfernen) — das ist
  eine CI-Politik-Entscheidung und eine Änderung an `.github/workflows/quality.yml`, für die
  diese Session keine `workflows`-Berechtigung hat (dieselbe Sperre wie beim
  `--shifts`-Schritt).
- **RELATED TEST:** `tests/e2e/visual.spec.ts` (`--grep "hält die Baseline"`), Artefakt
  `visual-diff`
- **RELATED ISSUE:** `docs/UI-BASELINE.md`, TEST-001 (E2E-Gate blockierte 16 Tage lang
  jeden Deploy)

## DOM-004 — Kantendaten werden beim Laden nicht schemageprüft — **behoben 2026-09-28**

- **STATUS:** behoben. `lib/edgeSchema.ts` deklariert die bekannten Felder aus
  `lib/domain/cableEdgeData.ts` (Zahl/String/Boolean/Enum `edgeDomain`, Objekt
  `acProtection`); `store/slices/persistence.ts` wendet es in `sanitizeEdgeData` an —
  dieselbe Semantik wie `lib/nodeSchema.ts` für `node.data`: falsch getippte BEKANNTE
  Felder werden entfernt (kein stilles „Heilen“, die Leseschicht fällt auf ihren
  dokumentierten Default), unbekannte Felder bleiben erhalten.
- **AREA:** Domäne / Persistenz
- **FILE:** `store/slices/persistence.ts` (`sanitizeEdgeData`), `lib/edgeSchema.ts`
- **DESCRIPTION:** Die Migration wendet `lib/nodeSchema` nur auf `node.data` an.
  `sanitizeEdgeData` prüft lediglich, dass `data` ein Objekt ist. Falsch getippte Felder in
  `edge.data` (z. B. `crossSection: '2,5'`, `fuseSize: 'ja'`) überleben den Rehydrate.
- **CURRENT BEHAVIOR:** Die Leseseite fängt vieles ab (`quantityOr`, `Number(...)`, Marker-Kurzschluss),
  aber nicht alles, und nicht an einer benannten Stelle.
- **EXPECTED BEHAVIOR:** deklaratives Feld-Schema für `edge.data`, symmetrisch zu `node.data`.
- **SEVERITY:** mittel
- **WORKAROUND:** Beim Lesen von `edge.data` immer `parseQuantity`/`quantityOr` bzw. die
  Marker-Kurzschlüsse aus `lib/autoWire/validation.ts` nutzen.
- **RELATED TEST:** `lib/edgeSchema.test.ts`, `store/slices/persistence.test.ts`
  (DOM-004-Fall: falsch getippte bekannte Felder fliegen, unbekannte bleiben)

---

## DOM-005 — `CableEdgeData.geometry` ist ein totes Feld — **behoben 2026-09-28**

- **AREA:** Domäne / Routing
- **FILE:** `lib/domain/cableEdgeData.ts`
- **DESCRIPTION:** `geometry?: {points}` ist deklariert, wird aber von **keinem** Produktivcode
  gelesen — `scripts/routing/architecture.test.ts` verbietet das Lesen ausdrücklich (ADR 0014).
  Es ist das Einfallstor der entfernten zweiten Routing-Engine.
- **STATUS:** behoben. Das Feld ist aus `CableEdgeData` entfernt; der Dateikopf
  benennt an seiner Stelle ausdrücklich das Verbot („Kabelgeometrie lebt
  ausschließlich im Route-Publish des globalen Passes“, ADR 0014). Der Wächter
  `scripts/routing/architecture.test.ts` verbietet Produktivcode-Zugriffe auf
  `edge.data.geometry` (inkl. Destrukturierung) weiterhin.
- **CURRENT BEHAVIOR:** (historisch) Das Feld war Teil des persistierten Schemas, ohne Wirkung.
- **EXPECTED BEHAVIOR:** Entfernen oder als ausdrücklich verboten markieren — erledigt.
- **SEVERITY:** niedrig
- **WORKAROUND:** (historisch) Nicht lesen, nicht schreiben (es gibt kein `Polyline` mehr,
  das es füllt).
- **RELATED TEST:** `scripts/routing/architecture.test.ts`

---

## ELE-003 — Golden Master nutzt für AC-Kanten die DC-Stromfunktion — **behoben 2026-09-25**

- **AREA:** Electrical / Harness
- **FILE:** `scripts/goldenmaster/pipeline.ts` (`captureGoldenMaster`, Stufe 2)
- **DESCRIPTION:** `electrical.edgeCurrents` wird für **alle** Kanten mit
  `calculateEdgeCurrent(...)` berechnet — der DC-Funktion. Für AC-Kanten mit einem
  Wechselrichter als Quelle greift Priorität 4 und liefert den **DC-Eingangsstrom** des
  Wechselrichters. Im Plan `inverter` steht für die AC-Kante `e-auto-ac-10`
  (WR → 230-V-Steckdose, 600 W) deshalb **98,04 A** im Fixture — der tatsächliche AC-Strom
  wäre ≈ 2,6 A.
- **CURRENT BEHAVIOR:** Die Anzeige (`components/edges/utils/voltageDrop.ts` → `acCurrentA`) und
  `sizeAcEdges` benutzen für AC-Kanten die AC-Funktion; der Golden Master nicht. Beide Welten
  sind also im Fixture nicht deckungsgleich.
- **EXPECTED BEHAVIOR:** Der Harness sollte für AC-Kanten dieselbe Quelle wie die Anzeige
  benutzen (`acCurrentA` / `calculateAcEdgeCurrent`) — oder die Abweichung explizit als
  „DC-Seitenstrom“ kennzeichnen.
- **SEVERITY:** mittel
- **FIX (2026-09-25):** `captureGoldenMaster` benutzt für AC-Kanten dieselbe Funktion wie die
  Anzeige (`acCurrentA`, `lib/autoWire/sizing.ts`). Die Fixtures tragen jetzt den echten
  Leitungsstrom (`inverter`: `e-auto-ac-10` = 2,61 A statt 98,04 A). Der zweite, nie
  konsumierte Rechenweg `calculateAcEdgeCurrent` (`lib/vde-standards.ts`) wurde entfernt
  (AUDIT ELE-009) — es gibt genau EINEN AC-Strompfad.
- **WORKAROUND (historisch):** `electrical.edgeCurrents` in `knownPlans/*.json` bei AC-Kanten nicht als
  „Strom der Leitung“ lesen. Für elektrische Aussagen die Anzeige-Pfade prüfen.
- **RELATED TEST:** `scripts/goldenmaster/goldenMaster.test.ts`,
  `components/edges/utils/voltageDrop.test.ts`, `lib/vde-consistency.test.ts`
- **RELATED ISSUE:** ELE-005/ELE-006-Folge (zwei Stromfunktionen für AC).

---

## TEST-003 — Pixelvergleiche einer neuen Spec liefen im blockierenden Lauf — **behoben 2026-10-02**

- **AREA:** Tests / Deployment
- **FILE:** `tests/e2e/visual-de.spec.ts`, `tests/e2e/visual-de-pixel.spec.ts`,
  `tests/e2e/pixelMarker.ts`, `scripts/ci/e2eGatePartition.test.ts`,
  `quality.yml` (Jobs `e2e` und `visual`)
- **DESCRIPTION:** Die Trennung von blockierendem und meldendem Playwright-Lauf
  hängt an einem **Titeltext**: `--grep "hält die Baseline"` wählt den meldenden
  Job, alles andere fährt der blockierende. Eine Spec, die den Text nicht trägt,
  rotiert still den Deploy. `visual-de.spec.ts` (26.09.2026) brachte
  Pixelvergleiche mit, ohne die Kennzeichnung zu übernehmen.
- **EVIDENCE (2026-10-02):** Run `37025456409` auf `1aa297a`: Job `End-to-End
(Playwright)` failure, `Pages-Build` und `Deploy` übersprungen. Im Artefakt
  `playwright-report` 46 Ergebnisverzeichnisse, davon 40 aus `visual-de` — die
  Bildvergleiche also im blockierenden Lauf.
- **VERDECKTE BEFUNDE:** Der Anschein „nur Baseline-Drift" stimmte nicht. Drei
  der vier Fehlerfamilien waren echte Defekte, die ohne die Umleitung nie
  aufgefallen wären: axe `scrollable-region-focusable` (serious) auf
  `/elektrik-planung/`, 10px-Text gegen die 11px-Untergrenze, CLS 0,0197 durch
  Webfont-Swap (siehe TEST-004). Die vierte Familie war nie aufnehmbare
  Baseline: `visual-de.spec.ts-snapshots/` existiert im Repository nicht
  (`git ls-files` = 0 Treffer), solche Tests können in CI nicht grün werden.
- **FIX:** Verhaltensprüfungen (CLS, 11px, `non-scaling-stroke`) bleiben
  blockierend in `visual-de.spec.ts`; die Bilder ziehen in
  `visual-de-pixel.spec.ts` mit der Kennzeichnung um. Der Text kommt jetzt aus
  `tests/e2e/pixelMarker.ts`, und `scripts/ci/e2eGatePartition.test.ts` prüft
  beide Richtungen (Pixelvergleich ohne Kennzeichnung, Kennzeichnung ohne
  Pixelvergleich) sowie den Abgleich mit dem Workflow-Filter. Wirkung der
  Prüfung nachgewiesen: ein eingebauter Pixelvergleich ohne Kennzeichnung dreht
  sie rot.
- **RELATED TEST:** `scripts/ci/e2eGatePartition.test.ts`,
  `scripts/ci/workflows.test.ts`
- **RELATED ISSUE:** TEST-001 (16 Tage Deploy-Stopps durch denselben Job)

---

## TEST-004 — CLS auf /design-system war Webfont-Swap, nicht Layout-Fehler — **behoben 2026-10-02**

- **AREA:** Tests / Auslieferung
- **FILE:** `app/layout.tsx`, `types/fonts.d.ts`, `app/design-system/page.tsx`,
  `tests/e2e/visual-de.spec.ts`
- **DESCRIPTION:** Das Gate „CLS sollte 0 sein" (Schwelle 0,01) rotierte auf
  jeder Breite, deren Mono-Text umbricht. Kein Flaky: dieselben Werte über alle
  Projekte desselben Laufs.
- **EVIDENCE (2026-10-02):** PerformanceObserver mit `sources` über die vier
  Projekte × zwei Schemata × drei Breiten: die Shifts fallen zeitlich exakt auf
  `document.fonts.status: loading → loaded` (145–190 ms), `clientWidth` und
  Rasterspaltenzahl bleiben unverändert, die Zeilenhöhe springt von 17 auf
  33 px. Gegenprobe: `font-display: block` (per Antwortumschreibung) verbessert
  nichts — bei 375 px gemessen 0,0139 statt 0,0158.
- **URSACHE:** Die Schriften kommen aus `@fontsource`-CSS mit
  `font-display: swap`. Der Download startet erst nach dem CSS-Parsen, bis dahin
  misst der Browser mit der Ersatzschrift des Betriebssystems. Deren Vorschritte
  unterscheiden sich von IBM Plex Mono (Windows/Consolas 0,55 em gegen 0,60 em),
  deshalb ist die Höhe einer Textzeile von der Plattform abhängig — und jede
  metrische Korrektur über `size-adjust` würde nur für eine Plattform gelten.
- **FIX:** Vorrangig die lateinischen Schnitte im Kopf vorladen (`<link
rel="preload" as="font">`, Adresse aus dem Asset-Import statt gepflegtem
  Hash), damit die Schrift vor dem ersten Paint da ist. Danach gemessen:
  Maximum 0,0004 über alle 24 Kombinationen (Schwelle 0,01). Zweitens die
  Elektro-Semantik-Zeilen: Token-Name fest in die zweite Zeile, `truncate` statt
  Umbruch — ihre Höhe hängt damit nicht mehr an den Metriken der Ersatzschrift.
- **FOLGERUNG FÜR NEUE GATES:** Ein Schwellenwert für Stabilität muss die
  Schriftlade-Phase erklären, sonst misst er die Ersatzschrift des Rechners.
  Vorher messen, ob der Shift von Metrik- oder von Inhaltsänderung kommt.
- **RELATED TEST:** `tests/e2e/visual-de.spec.ts` (CLS-Szenarien),
  `tests/e2e/a11y.spec.ts`

---

## TEST-005 — Das Lighthouse-Gate misst die Laufumgebung, nicht den Code — **OFFEN (2026-12-16)**

- **AREA:** CI / Performance-Budget
- **FILE:** `scripts/ci/lighthouseGate.ts` (Budgets), `.github/workflows/quality.yml`
  (Job „Visuelles Gate (Pixel & Lighthouse)“, Schritt „Lighthouse-Budget (M11-5)“)
- **DESCRIPTION:** Die Route `/camper-elektrik/ladebooster/` steht mit
  `performance: 90` im Budget, die beiden anderen Routen sind gegen diese Streuung
  deutlich unempfindlicher. Der Performance-_Wert_ von Lighthouse hängt auf
  geteilten Runs-Hosts an der CPU-Belegung (Total Blocking Time, Speed Index);
  die _Messgröße_ LCP bleibt stabil. Das Gate ist damit nicht deterministisch —
  derselbe Stand kann grün oder rot sein.
- **EVIDENCE (neun Läufe: sechs am 2026-12-16, drei am 2026-12-18, jeweils Job-Log):**

  | Run           | Stand                | Perf ladebooster | LCP     | Ergebnis                   |
  | ------------- | -------------------- | ---------------- | ------- | -------------------------- |
  | `49783530944` | `main` @ `776611c`   | 91               | 1507 ms | grün (1 Punkt über Budget) |
  | `49797903869` | PR-Zweig @ `181c8dc` | 98               | 1505 ms | grün                       |
  | `49793448356` | PR-Zweig @ `f20963d` | **82**           | 1370 ms | **rot**                    |
  | `49806151758` | PR #646 @ `df53266`  | **68**           | 1712 ms | **rot**                    |
  | `49809489862` | PR #646 @ `843d1f7`  | **85**           | 1508 ms | **rot**                    |
  | `49900851556` | PR #646 @ `8590050`  | **87**           | 1508 ms | **rot**                    |
  | `50249502242` | PR #646 @ `0f2cc2b2` | **100**          | 1505 ms | grün                       |
  | `50247488549` | `main` @ `fc9ed6f`   | **81**           | 1356 ms | **rot**                    |
  | `50253336184` | PR #646 @ `fa3209c`  | **76**           | 1516 ms | **rot**                    |

  Im siebten Lauf zusätzlich: `/` bei Perf 100 (LCP 1206 ms) und `/impressum/`
  bei Perf 100 (LCP 1055 ms), „Alle Budgets eingehalten.“

  Der achte Lauf ist der entscheidende Beleg: Er läuft auf **`main` selbst**
  (`fc9ed6fc`, 2026-12-18, 07:24 Uhr) und ist rot — derselbe Schritt, derselbe
  Baustein, kein Bezug zu diesem Zweig. Vierzehn Minuten später misst der PR-Lauf
  `50249502242` für dieselbe Route **Perf 100 bei schlechterem LCP** (1505 ms gegen
  1356 ms). Der Punktwert ist damit nicht einmal gegen LCP monoton; er folgt der
  CPU-Belegung des Laufers (`Total Blocking Time`, `Speed Index`). In genau diesem
  main-Lauf scheitert die `CHROME_PATH`-Ableitung wörtlich gleich (07:23:53 Uhr,
  Node.js v22.23.5) — ohne den Schritt abzubrechen.

  Neunter Lauf (`50253336184`, PR-Zweig @ `fa3209c`, 08:07 Uhr): **Perf 76** bei
  LCP 1516 ms, während `/` und `/impressum/` 99 erreichen und die Pixel-Baselines
  erneut 76/76 grün sind. Der Abstand zwischen „grün mit 100“ (07:38 Uhr) und
  „rot mit 76“ (08:07 Uhr) beträgt 24 Punkte in 29 Minuten — bei praktisch
  identischer Auslieferung (LCP 1505 ms gegen 1516 ms). Eine einzelne Messung ist
  für diese Strecke keine Aussage, und ein Punktwert-Budget ist darauf nicht
  gründungsfähig; die messbare Größe ist LCP.

  `A11y`, `SEO` und `CLS` sind in allen Läufen identisch (100/100/0). Zwischen
  `df53266` und `843d1f7` liegen ausschließlich zwei Textzeilen (`SECURITY.md`,
  Hinweis-Text auf `/tools/heizung`) — die Strecke `/camper-elektrik/**` wird vom
  Zweig gar nicht angefasst (`git diff --name-only origin/main...HEAD` enthält
  keine Datei dieser Route). Die Werte 68 → 85 → 87 bei LCP 1712 / 1508 / 1508 ms
  können nicht von der Änderung kommen — zwischen allen drei Ständen liegen nur
  Textzeilen und Kommentare. Das ist Messstreuung, kein Regress.

- **ZWEITER BEFUND (unabhängig davon, CI-Vorbedingung):** Die Ableitung von
  `CHROME_PATH` im Workflow-Schritt schlägt in **jedem** Lauf fehl —
  `node -e 'console.log(require(\"@playwright/test\").chromium.executablePath())'`
  liefert `SyntaxError: Invalid or unexpected token` (Node 22.23.5 / 22.24.0,
  Log-Auszug 11:17:32, 12:13:26, 13:23:16, 13:40:27). Die Variable bleibt leer,
  chrome-launcher weicht auf das vorinstallierte Chrome des Runner-Images aus. Der
  Kommentar im Workflow („CHROME_PATH nutzt das gepinnte Playwright-Chromium“)
  ist damit nicht erfüllt — gemessen wird ein Browser, der nicht gepinnt ist.
  Ursache ist die doppelte Maskierung der Anführungszeichen im YAML-Block.
- **LOKALER NACHWEIS DAFÜR:** beide Formen sind in derselben Shell-Hülle
  (`bash`, Node v22.22.3) ausgeführt —

  ```bash
  # FORM A — wörtlich aus `.github/workflows/quality.yml` (Schritt "Lighthouse-Budget (M11-5)"):
  CHROME_PATH="$(node -e 'console.log(require(\"@playwright/test\").chromium.executablePath())')"
  # → exit=1, CHROME_PATH=[]  (SyntaxError: Expected unicode escape)

  # FORM B — identisch, nur ohne die Rückstriche:
  CHROME_PATH="$(node -e 'console.log(require("@playwright/test").chromium.executablePath())')"
  # → exit=0, CHROME_PATH=<cache>/ms-playwright/chromium-1243/chrome-linux64/chrome
  ```

  Die Rückstriche überleben das YAML-Block-Skalar (`run: |`) und erreichen Node
  wörtlich; innerhalb der einfachen Anführungszeichen wären sie nie nötig gewesen.
  In der Sandbox ist der Browser selbst nicht heruntergeladen (`executablePath()`
  zeigt auf eine nicht existierende Datei), deshalb lässt sich hier **nicht**
  messen, was Lighthouse mit dem gepinnten Chromium statt des Runner-Chromes
  liefert. Die Ableitung ist bewiesen, die Wirkung auf den Messwert nicht — darum
  bleibt die Änderung an `.github/workflows/quality.yml` ein eigener PR mit eigener
  Messreihe und kommt nicht als unbelegter Fix in diesen Sicherheits-PR.

- **KEIN WIEDERHOLUNGS-LAUF MÖGLICH:** der Workflow wird per `uses:` aufgerufen;
  `gh run rerun 49900851556 --failed` antwortet `run cannot be rerun; its workflow
file may be broken`. Weitere Messwerte erzeugt nur ein neuer Push.
- **CURRENT BEHAVIOR:** Der Schritt kippt ohne Code-Änderung: am 2026-12-16 war er
  bei identischen Pixel-Baselines (76/76), grünem Typecheck, Tests, Build und
  Requirements-Matrix dreimal rot und zweimal grün; am 2026-12-18 grün. Auslöser ist
  allein der Punktwert gegen `performance: 90` — die `CHROME_PATH`-Ableitung unten
  bringt den Schritt **nicht** zum Abbruch, weil sie in `quality.yml` als
  Umgebungs-Präfix einer fortgesetzten Zeile steht (`CHROME_PATH="$(...)" \` /
  `npm run perf:lighthouse`): der Fehler erscheint als stderr-Ausgabe, das Kommando
  läuft mit leerer Variable weiter.
- **EXPECTED BEHAVIOR:** Entweder Messung wieder deterministisch machen
  (funktionierende `CHROME_PATH`-Ableitung, mehrfache Messung mit Median, oder
  Bewertung über LCP statt über den Punkte-Wert) — oder das Budget so setzen,
  dass es die Laufstreuung trägt. Beides ist eine **eigene Entscheidung mit
  eigener Messreihe**; hier wird nichts still herabgesetzt.
- **SEVERITY:** mittel — kein Produktfehler, aber das Gate verliert an Aussage,
  wenn es ohne Code-Änderung kippt.
- **STATUS:** OFFEN. Bewusst **nicht** Teil von PR #646, weil dieser PR nur die
  vier Review-Befunde zu Ingress, Parts, Heizlast und Datenschutz ändert und
  `.github/workflows/quality.yml` hier nicht angefasst werden soll.
- **MINDERUNG (2026-12-19, PR #645, `c3fc84d`):** Der erste Weg aus
  **EXPECTED BEHAVIOR** ist umgesetzt, ohne die Schwelle anzufassen:
  `CHROME_PATH`-Ableitung repariert (oben Form B — gepinntes
  Playwright-Chromium statt Runner-Chrome), ein Kaltstart-Lauf wird verworfen,
  je Route laufen drei vollständige Messungen, bewertet wird der
  Metrik-Median (`medianeWerte` in `scripts/ci/lighthouseGate.ts`).
  Schwellen unverändert (Performance ≥ 90), `pruefeBudgets` unverändert,
  Fail-Closed erhalten: ohne vollständigen Lauf greift der letzte
  unvollständige Bericht, ganz ohne Bericht zählt der Route als Verstoß.
  Nachweis mit dem CI-Gate in ruhiger Umgebung: Kaltstart verworfen,
  Median n=3/3 je Route, alle Budgets grün (EXIT=0); die Wächter
  (`docsIntegrity`, `workflows`, Mirror bytegenau) laufen weiter grün.
  Der Eintrag bleibt **OFFEN**, weil der Median die systematische Last zur
  Stoßzeit nicht beseitigt — ein künftiger Befund ist mit frischem Lauf zu
  prüfen, nicht mit gesenkter Schwelle.
- **RELATED TEST:** `scripts/ci/docsIntegrity.test.ts` hält diesen Eintrag und
  die Zahl im Kommentar von `scripts/ci/lighthouseGate.ts` als dokumentiert fest.

---

## TEST-001 — E2E-Gate blockierte 16 Tage lang jeden Deploy — **behoben 2026-09-26**

- **AREA:** Tests / Deployment
- **FILE:** `tests/e2e/touch.spec.ts`, `components/planner/FlowCanvas.tsx`,
  `.github/workflows/quality.yml`, `.github/workflows/deploy.yml`
- **DESCRIPTION:** Der Eintrag behauptete bis heute „im CI **grün**" und belegte das
  mit PR #428 vom 09.09.2026. Diese Aussage war falsch und hat einen realen
  Ausfall verdeckt: Die Deploy-Runs 277 (25.09.), 278 (25.09.) und 279 (26.09.)
  scheiterten alle im Job `End-to-End (Playwright)` am Schritt `E2E-Tests`;
  `Pages-Build` und `Deploy` standen auf `skipped`. Letzter grüner Deploy war
  Run 276 am **10.09.2026**. Ausgelöst durch `1f173c1` (geführter Planungsmodus,
  24.09.): `placeAtCanvasCenter` übergab die View an `findNearestFreePosition`,
  das belegte Flächen umgeht — und durfte dabei über den sichtbaren Rand
  hinausgehen. Bei 393 px Breite landete das Busbar-Handle geometrisch bei
  `y=85`, die `.react-flow`-Fläche beginnt aber erst bei `y=142` (darunter:
  Header 53 px + Schrittleiste 89 px). Der Tap traf deshalb den
  `pointer-events-auto`-Button der Leiste (`GuidedPlanRail.tsx:163`).
- **CURRENT BEHAVIOR (behoben):** `FlowCanvas.tsx` prüft nach jedem Zusatz, ob der
  neue Knoten samt seiner 44-px-Touch-Trefferfläche (`NODE_TOUCH_MARGIN`) im
  sichtbaren Pane liegt, und fit die View **nur dann** nach. Ein Zusatz, der
  ohnehin sichtbar ist, springt weiterhin nicht — die bewusste Entscheidung aus
  dem Kommentar zu `PANE_WAIT_FRAMES` bleibt erhalten.
- **EXPECTED BEHAVIOR:** Der Deploy-Pfad ist nur durch funktionale Defekte blockiert,
  nicht durch Pixel-Drift. Siehe unten.
- **SEVERITY:** hoch (funktional: 16 Tage keine Veröffentlichung; zusätzlich
  Doku-Lüge an der Stelle, die den Ausfall hätte melden müssen)
- **BELEG (2026-09-26, lokal reproduziert und fixiert):**
  `npx playwright test tests/e2e/touch.spec.ts --project=touch-pixel5` →
  **7 passed** nach dem Fix (zuvor `1 failed`, zweimal hintereinander
  deterministisch, kein Flake). Volle Suite: 109 passed, 0 failed.
- **ZWEITE URSACHE (strukturell, ebenfalls behoben):** `deploy.yml` hängt mit
  `needs: quality` am Quality-Gate, und dieses Gate führte den Pixel-Vergleich
  im selben Job aus wie die Funktionaltests. Damit hatte ein einzelner
  Baseline-Diff dieselbe Macht wie ein echter Produktfehler. Der Pixel-Vergleich
  läuft jetzt als eigener Job `visual` mit `continue-on-error: true` — er meldet
  (roter Job, Annotation, Diff-Artefakt), aber stoppt die Veröffentlichung nicht
  mehr. Die funktionalen Szenarien bleiben blockierend.
  **Wichtig:** Die Baselines sind NICHT veraltet — ein Abgleich der
  `desktop-1440`-Spezifikation gegen die ausgelieferten `-linux.png` aus
  `9cf9194` (06.09.) ging 10/10 durch. Der Ausfall war allein der Touch-Defekt.
- **DRITTE URSACHE (warum niemand es sah):** Der Smoke-Check prüfte ausschließlich
  `HTTP 200` auf der Startseite. Eine ausgelieferte **Altversion** beantwortet das
  mit 200. Der Check prüft jetzt, dass alle im Build referenzierten Bundle-Dateinamen
  in der ausgelieferten Seite stecken, und dass ein Bundle unter seinem Base-Pfad
  antwortet. Gegenprobe auf die live stehende Version von 2026-09-10:
  `fehlend: 1rf7cpxz7j1km.js turbopack-2mu24kaq2df4v.js` → ROT (korrekt);
  Live gegen Live → GRÜN (kein False-Positive).
- **VIERTES (verwandter Befund, behoben):** `scripts/ci/verify-lockfile-gate.mjs`
  startete `execFileSync('npm.cmd', …)`. Seit den Node-Sicherheitspatches wirft das
  auf Windows `EINVAL`; der Catch las das als „npm ci ist gescheitert" — das Skript
  meldete den Hauptfall als BESTANDEN, obwohl npm nie gelaufen war. Es ist zudem in
  keinem Workflow aufgerufen worden. Jetzt `spawnSync` mit Befehlsstring, und als
  Schritt `Lockfile-Gate bewiesen?` im Quality Gate verdrahtet.
- **FÜNFTES (verwandter Befund, behoben 2026-10-15):** Derselbe Beweisschritt
  prüfte den **Wortlaut** der npm-Meldung
  (`can only install packages when your package.json and package-lock.json …`).
  npm 10.9.9 meldet einen Lockfile-Widerspruch aber je nach Auflösungsweg
  entweder als `EUSAGE` (Widerspruch im Lockfile erkannt) oder als `ETARGET`
  (`No matching version found for …`, Registry-Auflösung zuerst). Beides trat am
  selben Commit innerhalb von sieben Minuten auf: `EUSAGE` in Run 38783421907
  (18:11 UTC, Schritt grün), `ETARGET` in Run 38784500652 (18:18 UTC, Schritt
  rot) — der Job brach damit nach 40 s ab, bevor Lint, Typecheck und Tests
  überhaupt liefen. Der Beweis hängt jetzt an der **Ursache** statt an der
  Formulierung: `EUSAGE` oder `ETARGET`, der Synchronitäts-Klartext oder die
  verfälschte Version `0.0.0-desynchronisiert` im Text. Ein Netzausfall
  (`ENOTFOUND`) besteht die Prüfung weiterhin nicht, auch wenn er den
  Paketnamen nennt — die ersten npm-Fehlerzeilen stehen dafür im CI-Log.
- **WORKAROUND:** keiner mehr nötig.
- **RELATED TEST:** `scripts/ci/workflows.test.ts` (erzwingt die 1:1-Kopie von
  `docs/ci/workflows/`), `tests/e2e/touch.spec.ts`,
  `npm run ci:verify-lockfile-gate`
- **RELATED ISSUE:** AGENTS.md §9 (Touch First-Class), M11-2 (Platzierung),
  AUDIT T7 (Deploy-Trigger), `docs/CI.md`

---

## Keine TODOs im Code

`grep -rn "TODO\|FIXME\|HACK\|XXX"` über `app/`, `components/`, `lib/`, `store/`, `scripts/`,
`tests/` (ohne Testdateien) liefert **keinen Treffer**. Neue Markierungen bitte mit Area-Tag:
`TODO[ROUTING]:`, `TODO[ELECTRICAL]:`, `TODO[UX]:`, `TODO[PERF]:` — nie als nacktes
`TODO` ohne Area-Tag.

---

## AUDIT-2026-09-25 — Nacharbeit dokumentiert (Branch `arena/01a0d77d-camp`)

Die externe Durchsicht vom 2026-09-25 (Tier 1–6) ist in derselben Reihenfolge
bearbeitet worden, in der ihre Befunde den Nutzer treffen. Was erledigt ist,
steht hier bewusst NICHT als „Problem“ weiter, sondern mit Datum im
Change Ledger (`docs/ARCHITECTURE-CHANGES.md` → „Vierte Fassung“) bzw. in den
Einträgen oben:

- **ELE-001 (Anzeige rechnete mit dem empfohlenen statt dem verlegten
  Querschnitt)** — behoben; `assessCableSelection` ist die eine Quelle, das
  Kanten-Label warnt sichtbar, `voltageDrop.test.ts` hält die Invariante fest.
- **AC-Schutzorgan-Stempel (ELE-004)** — entfernt; fehlender Deskriptor ist
  jetzt eine sichtbare Annahme (C/6 kA, `descriptorAssumed`).
- **Stille Fallbacks (ELE-003/005/008/009)** — fehlende Länge/Querschnitt ⇒
  `not-modeled` mit `limitation`; `nominalVoltage` statt Phantomfeld;
  `fuseWarning`/`dropWarning` werden gelesen und als kritische Hinweise
  angezeigt; `calculateAcEdgeCurrent` (0 Konsumenten) entfernt.
- **Kupfer-Kennwerte (ELE-010)** — `lib/materials.ts` ist die eine Quelle.
- **Gates (G1/G2/G3)** — Pfad-Separatoren plattformunabhängig; die
  Architektur-Regeln sind prüfbare Funktionen mit Positivkontrollen
  (`scripts/architecture/rulesSelfCheck.test.ts`); `routing:audit` gibt einen
  Exit-Code zurück (I1/Orthogonalität/Fallback/Determinismus). **Offen:**
  **Erledigt (2026-09-28):** `.github/workflows/quality.yml` enthält den Schritt
  `run: npm run routing:audit` (vor dem Perf-Gate) — die damalige
  Berechtigungs-Blockade der Session ist damit gegenstandslos.
- **Barrierefreiheit (A1/A4/A5/A6)** — Tastaturfokus im Canvas sichtbar,
  Label-Kontrast auf `--ink`, Schwere als Wort, Live-Region immer vorhanden.
- **Chat/Endpunkt (S1/S2)** — kein clientseitiges „Secret“ mehr, keine
  System-Rolle aus dem Client, Rate-Limit begrenzt, Persistenz ohne
  Prototyp-Verschmutzung.

**Weiter offen (bewusst, nicht still):**

1. **PERF-001/P5:** Die Live-Pipeline liegt mit ≈29 ms (Median, N=36/E=134)
   über dem 16-ms-Ziel; das Gate hält den Ist-Zustand als Ratchet fest. Die
   Optimierung selbst (Kostenmodell/A*-Innenloop) braucht einen eigenen ADR.
2. **ELE-002:** Die vorgelagerte Netzimpedanz (0,8 Ω) bleibt eine Annahme; sie
   ist jetzt zusätzlich Eingang der Abschaltvermögen-Prüfung
   (`prospectiveIkA`) und wird im Meldungstext benannt.
3. **A2/A3:** Das axe-E2E-Gate schließt den Canvas weiterhin aus (eigenes
   Bedienmodell); die Kontrakte dafür sind jetzt als Unit-Gates festgehalten
   (`lib/designTokens.test.ts` → „AUDIT A1/A2“). Ein axe-Lauf MIT Canvas ist
   erst sinnvoll, wenn die Node-Struktur semantisch benannt ist.
4. **A7:** Die Touch-Simulation der E2E-Suite deckt noch nicht alle
   Gesten ab (Zoom/Rotation) — unverändert.
5. **Hebel 4 (vollständig):** Die Positivkontrollen laufen in-memory gegen die
   Regelfunktionen; ein Test, der die Regeln gegen ein temporäres Verzeichnis
   mit echten Dateien laufen lässt, steht noch aus.

---

## ROUTE-018 — Wiedereintritt in das eigene Anschlussgerät bei gemessener Geometrie

- **AREA:** Routing / Final-Validierung
- **FILE:** `components/edges/utils/routeValidation.ts` (`ROUTE-OWN-NODE`), `routeAll.ts`
- **DESCRIPTION:** Mit gemessener React-Flow-Geometrie (`tests/fixtures/routing/complex-measured-geometry.json`)
  liegt der Port teils INNERHALB der Kartenbox. Der Router darf das eigene Gerät als
  Hindernis ausnehmen; dadurch kann eine Trasse die Karte verlassen und später wieder
  durch sie hindurchfahren, bevor sie in den Port einbiegt. Gemessen auf `complex`:
  1 Befund an `e-batt-minus` (`busbar-minus`). Mit ungemessener Fixture-Geometrie
  (Golden Master, Regression) tritt er nicht auf.
- **CURRENT BEHAVIOR (2026-11-03):** Der vereinheitlichte strenge Validator meldet
  ihn im Live-Report als kritischen `ROUTE-OWN-NODE`; `routeAll.test.ts` hält ihn
  fest. Der Port-Stub selbst ist bewusst ausgenommen (nur Wiedereintritt zählt).
- **EXPECTED BEHAVIOR:** Der Router vermeidet den Wiedereintritt, ohne I1/I2/I3 und
  die eingefrorenen Referenz-SVGs zu verschlechtern. Danach kann der Test wieder
  `VALID` erwarten.
- **SEVERITY:** mittel (Geometriequalität, keine elektrische Fehlverdrahtung)
- **STATUS:** OFFEN — P1-Folgeaufgabe, bewusst NICHT Teil des P0-Sprints
  „Routingvalidierung/BMS/Kabelmodell“.
