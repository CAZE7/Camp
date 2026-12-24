import { describe, expect, it } from 'vitest';
import type { Node } from '@xyflow/react';
import { GOLDEN_PLANS } from '../../scripts/goldenmaster/plans';
import { performAutoWiring } from '../autoWire';
import { routeAllCables, type RouteEdgeRef } from '../../components/edges/utils/routeAll';
import { layoutWithElk } from './elk/runner';
import { toElkPlan } from './elk/ab-compare';
import { ROUTING_TOKENS } from './tokens';
import {
  checkClearance,
  checkEdgeEdgeOverlaps,
  checkEdgeNodeCollisions,
  checkInvariants,
  checkSegmentLengths,
  checkStairs,
  checkStubs,
  checkUTurnAtHandle,
  countCrossings,
  serializeRoutes,
  type InvariantId,
  type InvariantReport,
  type NodeRect,
  type RoutedEdge,
} from './invariants';

/**
 * WP-10 (#399): Routing-Invarianten als CI-Blocker — für BEIDE Pässe.
 *
 * Teil 1: jede Invariante als eigener Testfall gegen dokumentierte
 *   Grenzfall-Fixtures (kollinear, Touch, Punkt-auf-Segment — wie in #392).
 * Teil 2: die Suite läuft gegen beide Router-Pässe auf den sechs
 *   Golden-Master-Plänen. Wo ein Pass eine Invariante heute erfüllt, gilt
 *   STRIKT null. Wo der Bestand sie strukturell noch verletzt (Behebung:
 *   WP-7/WP-8 nach S-1), gilt eine RATCHET-Baseline: die Zahl darf nur
 *   sinken, nie steigen. So blockiert CI jede Regression, ohne Tests zu
 *   lockern — und die Baseline dokumentiert den Abbau-Fortschritt.
 */

const grid = ROUTING_TOKENS.laneGrid;
const stub = ROUTING_TOKENS.stubMin;

const edge = (id: string, waypoints: { x: number; y: number }[], source = 's', target = 't'): RoutedEdge => ({
  id,
  source,
  target,
  waypoints,
});

const nodeRect = (id: string, x: number, y: number, width = 192, height = 120): NodeRect => ({
  id,
  x,
  y,
  width,
  height,
});

// ---------------------------------------------------------------------------
// Teil 1 — Invarianten einzeln, mit Grenzfall-Fixtures
// ---------------------------------------------------------------------------

describe('I1 — kein Edge-Node-Collision', () => {
  const foreign = nodeRect('n-x', 100, 100);

  it('Segment durch fremde Node-Box ⇒ Verletzung', () => {
    const violations = checkEdgeNodeCollisions(
      [
        edge('e', [
          { x: 0, y: 160 },
          { x: 400, y: 160 },
        ]),
      ],
      [foreign]
    );
    expect(violations).toHaveLength(1);
    expect(violations[0]!.otherId).toBe('n-x');
  });

  it('Quelle/Ziel-Node zählt nicht als Hindernis (Stub startet in der Box)', () => {
    const own = nodeRect('s', 0, 100);
    const violations = checkEdgeNodeCollisions(
      [
        edge('e', [
          { x: 96, y: 160 },
          { x: 400, y: 160 },
        ]),
      ],
      [own]
    );
    expect(violations).toHaveLength(0);
  });

  it('Grenzfall Touch: Segment exakt auf der Boxkante ist KEIN I1 — aber ein I3-Fall (Abstand 0)', () => {
    const touching = [
      edge('e', [
        { x: 0, y: 100 },
        { x: 400, y: 100 },
      ]),
    ];
    // Touch-Semantik aus #392: nur das Innere der Box zählt als Kollision …
    expect(checkEdgeNodeCollisions(touching, [foreign])).toHaveLength(0);
    // … die Clearance-Invariante fängt den Fall trotzdem (0 < cableClearance).
    expect(checkClearance(touching, [foreign])).toHaveLength(1);
  });

  it('Segment knapp außerhalb ⇒ keine Verletzung (das ist I3-Terrain)', () => {
    const violations = checkEdgeNodeCollisions(
      [
        edge('e', [
          { x: 0, y: 99 },
          { x: 400, y: 99 },
        ]),
      ],
      [foreign]
    );
    expect(violations).toHaveLength(0);
  });
});

describe('I2 — kein Edge-Edge-Overlap', () => {
  it('kollineare Überdeckung zweier Kanten ⇒ Verletzung', () => {
    const a = edge('e-a', [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]);
    const b = edge('e-b', [
      { x: 50, y: 0 },
      { x: 150, y: 0 },
    ]);
    const violations = checkEdgeEdgeOverlaps([a, b]);
    expect(violations).toHaveLength(1);
    expect(violations[0]!.otherId).toBe('e-b');
  });

  it('Grenzfall Punkt-Touch kollinearer Segmente ⇒ KEINE Verletzung', () => {
    const a = edge('e-a', [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]);
    const b = edge('e-b', [
      { x: 100, y: 0 },
      { x: 200, y: 0 },
    ]);
    expect(checkEdgeEdgeOverlaps([a, b])).toHaveLength(0);
  });

  it('X-Kreuzung ist KEIN Overlap (Crossing regelt I10)', () => {
    const a = edge('e-a', [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]);
    const b = edge('e-b', [
      { x: 50, y: -50 },
      { x: 50, y: 50 },
    ]);
    expect(checkEdgeEdgeOverlaps([a, b])).toHaveLength(0);
  });

  it('parallele Lanes im laneGrid-Abstand überdecken sich nicht', () => {
    const a = edge('e-a', [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]);
    const b = edge('e-b', [
      { x: 0, y: grid },
      { x: 100, y: grid },
    ]);
    expect(checkEdgeEdgeOverlaps([a, b])).toHaveLength(0);
  });
});

describe('I3 — Clearance ≥ cableClearance', () => {
  const foreign = nodeRect('n-x', 100, 100);

  it('Abstand unter cableClearance ⇒ Verletzung', () => {
    const y = 100 - (ROUTING_TOKENS.cableClearance - 1);
    const violations = checkClearance(
      [
        edge('e', [
          { x: 0, y },
          { x: 400, y },
        ]),
      ],
      [foreign]
    );
    expect(violations).toHaveLength(1);
  });

  it('Abstand exakt cableClearance ⇒ keine Verletzung (≥, nicht >)', () => {
    const y = 100 - ROUTING_TOKENS.cableClearance;
    expect(
      checkClearance(
        [
          edge('e', [
            { x: 0, y },
            { x: 400, y },
          ]),
        ],
        [foreign]
      )
    ).toHaveLength(0);
  });

  it('Segment IN der Box wird nicht doppelt gemeldet (das ist der I1-Fall)', () => {
    expect(
      checkClearance(
        [
          edge('e', [
            { x: 0, y: 160 },
            { x: 400, y: 160 },
          ]),
        ],
        [foreign]
      )
    ).toHaveLength(0);
  });

  // ── ADR 0031: Port-Bündel-Freigabe, symmetrisch zur I2-Ausnahme ──────────

  it('ADR 0031: konvergierende Stubs am gemeinsamen Port sind KEINE I3-Verletzung', () => {
    // Zwei Kanten enden am selben Punkt (common handle) mit senkrecht
    // aufeinander stehenden Stubs: Sie berühren sich exakt im Port
    // (Touch ⇒ weighted, Abstand 0). Vor ADR 0031 zählte I3 genau das —
    // die Invariante war für jeden Plan mit geteiltem Port unerfüllbar
    // by construction, obwohl dieselbe Konvergenz von I2 seit ADR 0009
    // als Bündel freigestellt ist.
    const a = edge('e-a', [
      { x: 0, y: 0 },
      { x: 0, y: 200 },
    ]);
    const b = edge('e-b', [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ]);
    expect(checkClearance([a, b], [])).toHaveLength(0);
  });

  it('ADR 0031: Fan-Out-Jog am gemeinsamen Port ist KEINE I3-Verletzung', () => {
    // Gemessener Referenzfall (complex, e-auto-2↔e-auto-7): b weicht am
    // Stub-Ende auf seine Lane aus und läuft dabei a's längeren Stub
    // näher als cableClearance — Teil der Bündel-Konvergenz am Port.
    const a = edge('e-a', [
      { x: 0, y: 0 },
      { x: 84, y: 0 },
      { x: 84, y: 200 },
    ]);
    const b = edge('e-b', [
      { x: 0, y: 0 },
      { x: 54, y: 0 },
      { x: 54, y: 32 },
      { x: 200, y: 32 },
    ]);
    expect(checkClearance([a, b], [])).toHaveLength(0);
  });

  it('ADR 0031: dieselbe Geometrie OHNE gemeinsamen Port BLEIBT eine I3-Verletzung', () => {
    // Gegenprobe: keine identischen Endpunkte ⇒ kein Bündel ⇒ gemeldet.
    const a = edge('e-a', [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 200 },
    ]);
    const b = edge('e-b', [
      { x: 10, y: 0 },
      { x: 50, y: 0 },
      { x: 10, y: 90 },
    ]);
    const violations = checkClearance([a, b], []);
    expect(violations.length).toBeGreaterThan(0);
    expect(violations.every((v) => v.invariant === 'I3')).toBe(true);
  });

  it('ADR 0031: freies Trassensegment am gemeinsamen Port BLEIBT gemeldet', () => {
    // Nur because zwei Kanten einen Port teilen, ist nicht jede Nähe
    // Bündel: a's freie Trasse (Segment-Index 3) läuft b's Korridor nahe —
    // gesuchte Geometrie, der Router hätte sie fernhalten können.
    const a = edge('e-a', [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 40, y: 16 },
      { x: 200, y: 16 },
      { x: 200, y: 100 },
    ]);
    const b = edge('e-b', [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 40, y: 32 },
      { x: 200, y: 32 },
    ]);
    const violations = checkClearance([a, b], []);
    expect(violations.length).toBeGreaterThan(0);
    expect(violations.every((v) => v.invariant === 'I3')).toBe(true);
  });
});

describe('I4 — kein U-Turn direkt am Handle', () => {
  it('sofortige 180°-Kehre am Quell-Handle ⇒ Verletzung', () => {
    const violations = checkUTurnAtHandle([
      edge('e', [
        { x: 0, y: 0 },
        { x: 40, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 100 },
      ]),
    ]);
    expect(violations).toHaveLength(1);
    expect(violations[0]!.detail).toContain('Quell-Handle');
  });

  it('Kehre am Ziel-Handle ⇒ Verletzung', () => {
    const violations = checkUTurnAtHandle([
      edge('e', [
        { x: 0, y: 0 },
        { x: 0, y: 100 },
        { x: 60, y: 100 },
        { x: 20, y: 100 },
      ]),
    ]);
    expect(violations).toHaveLength(1);
    expect(violations[0]!.detail).toContain('Ziel-Handle');
  });

  it('sauberer L-Pfad ⇒ keine Verletzung', () => {
    expect(
      checkUTurnAtHandle([
        edge('e', [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 100 },
        ]),
      ])
    ).toHaveLength(0);
  });
});

describe('I5/I6 — Stub- und Segment-Mindestlängen (stubMin)', () => {
  it(`Stub kürzer als ${stub}px ⇒ I5-Verletzung`, () => {
    const violations = checkStubs([
      edge('e', [
        { x: 0, y: 0 },
        { x: stub - 1, y: 0 },
        { x: stub - 1, y: 200 },
      ]),
    ]);
    expect(violations).toHaveLength(1);
  });

  it('beide Stubs exakt stubMin ⇒ keine Verletzung', () => {
    expect(
      checkStubs([
        edge('e', [
          { x: 0, y: 0 },
          { x: stub, y: 0 },
          { x: stub, y: stub },
        ]),
      ])
    ).toHaveLength(0);
  });

  // I6 misst gegen `segmentMin` (= laneGrid), nicht gegen `stubMin`: Ein
  // Lane-Wechsel des Port-Fan-Outs ist orthogonal nur als Quersegment von
  // genau einer Lane Breite darstellbar — mit `stubMin` (24 > 16) wäre jeder
  // Lane-Wechsel ein Verstoß und die Regel nicht erfüllbar.
  const segmentMin = ROUTING_TOKENS.segmentMin;

  it(`Innensegment kürzer als ${segmentMin}px ⇒ I6-Verletzung`, () => {
    const violations = checkSegmentLengths([
      edge('e', [
        { x: 0, y: 0 },
        { x: stub, y: 0 },
        { x: stub, y: segmentMin - 4 },
        { x: 2 * stub, y: segmentMin - 4 },
      ]),
    ]);
    expect(violations).toHaveLength(1);
    expect(violations[0]!.detail).toContain('Mindestlänge');
  });

  it(`Innensegment exakt ${segmentMin}px (ein Lane-Wechsel) ⇒ keine Verletzung`, () => {
    expect(
      checkSegmentLengths([
        edge('e', [
          { x: 0, y: 0 },
          { x: stub, y: 0 },
          { x: stub, y: segmentMin },
          { x: 2 * stub, y: segmentMin },
        ]),
      ])
    ).toHaveLength(0);
  });
});

describe('I7 — kein unnötiges Treppenmuster (Bend-Merge greift)', () => {
  it('Doppelstufe unterhalb 2×bendRadius ⇒ Verletzung', () => {
    const step = ROUTING_TOKENS.bendRadius; // < 2 × bendRadius ⇒ mergebar
    const violations = checkStairs([
      edge('e', [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: step },
        { x: 200, y: step },
        { x: 200, y: 100 },
        { x: 300, y: 100 },
      ]),
    ]);
    expect(violations).toHaveLength(1);
    expect(violations[0]!.detail).toContain('Treppenmuster');
  });

  it('bewusste Stufe oberhalb der Schwelle bleibt erlaubt', () => {
    const step = 4 * ROUTING_TOKENS.bendRadius;
    expect(
      checkStairs([
        edge('e', [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: step },
          { x: 200, y: step },
          { x: 200, y: 100 },
          { x: 300, y: 100 },
        ]),
      ])
    ).toHaveLength(0);
  });
});

describe('I10 — Crossing nur, wenn kein konfliktfreier Weg existiert', () => {
  it('getrennte Korridore ⇒ 0 Kreuzungen', () => {
    const a = edge('e-a', [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ]);
    const b = edge('e-b', [
      { x: 0, y: 100 },
      { x: 200, y: 100 },
    ]);
    expect(countCrossings([a, b])).toBe(0);
  });

  it('erzwungene Kreuzung (Quellen/Ziele über Kreuz) ⇒ genau 1', () => {
    const a = edge('e-a', [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 200 },
      { x: 200, y: 200 },
    ]);
    const b = edge('e-b', [
      { x: 0, y: 200 },
      { x: 50, y: 200 },
      { x: 50, y: 100 },
      { x: 200, y: 100 },
    ]);
    expect(countCrossings([a, b])).toBe(1);
  });

  it('Grenzfall T-Touch (Punkt-auf-Segment) zählt NICHT als Kreuzung', () => {
    const a = edge('e-a', [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ]);
    const b = edge('e-b', [
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ]);
    expect(countCrossings([a, b])).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Teil 2 — beide Pässe auf den Golden-Master-Plänen
// ---------------------------------------------------------------------------

/**
 * Baseline (Stand ADR 0017, 2026-09-07) — RATCHET: Werte dürfen nur sinken.
 * `I1` steht hier nur noch der Vollständigkeit halber auf 0; geprüft wird es
 * unten strikt, nicht als Obergrenze.
 *
 * ## Warum I5/I6/crossings gegenüber WP-10 GESTIEGEN sind
 *
 * Bis ADR 0017 setzte `applyFlowLayout` automatisch erzeugte Bauteile auf ein
 * Raster, ohne die Positionen der Nutzerknoten zu kennen — Bauteile lagen
 * regelmäßig übereinander (bis 100 × 88 px bei 192 × 120 px Grundfläche). Die
 * alten Zahlen sind also an einem Plan gemessen, in dem Bauteile ineinander
 * standen. Das machte manche Metrik künstlich gut: Wo zwei Boxen einander
 * überlappen, sind die Wege kurz, die Stubs unauffällig und es kreuzt wenig —
 * weil die Leitung schlicht durch das Bauteil hindurchging (I1 = 72).
 *
 * Seit die Platzierung Überlappungen auflöst, stehen die Bauteile
 * auseinander. Die Leitungen müssen echte Wege gehen: länger, mit mehr
 * Kreuzungen (Σ 13 → 20) und mehr kurzen Stub-Segmenten.
 *
 * Der Tausch ist bewusst: I1 (Leitung durch ein fremdes Bauteil) ist in einer
 * Planungssoftware mit Sicherheitsbezug ein Fehler, eine Kreuzung ist
 * Normalfall — dafür gibt es das Hopping. 72 Durchdringungen gegen ein paar
 * Kreuzungen und Stubs zu tauschen, ist kein Rückschritt.
 *
 * Stand 2026-09-09 (Routing-Fehlerkorrektur ROUTE-BUG-1…35), gemessen mit
 * `npm run routing:audit`: ALLE sechs Pläne liegen in allen sieben
 * Invarianten bei 0 — complex eingeschlossen (vorher 37 dort, Σ 179 über
 * alle Pläne): I2 11 → 0, I3 3 → 0, I5 8 → 0, I6 15 → 0. Der Preis steht
 * bei den Kreuzungen: Σ 42 → 48 (camper 1 → 5, acdc 6 → 8), weil die
 * Bündel-Staffelung aus ROUTE-BUG-34/35 Zuführungen um ein Lane-Raster
 * versetzt. Kreuzungen sind Normalfall mit Hopping, doppelte
 * Trassenbelegung ist ein Fehler — der Tausch ist derselbe wie oben.
 *
 * Stand 2026-10-02 (ADR 0031): Die Port-Bündel-Ausnahme gilt symmetrisch
 * für I2 und I3 — I3 zählt die zwangsläufige Konvergenz zweier
 * Kanten an derselben Anschlussstelle (gemeinsamer Stub/Fan-Out-Jog)
 * nicht mehr als Verletzung. Die Baseline darunter ist der gemessene
 * Rest: Paare ohne gemeinsamen Port und Unterschreitungen an freien
 * (gesuchten) Trassensegmenten (Σ 41 statt Σ 98, solar vollständig 0).
 * I1–I2 bleiben 0; I4–I7 unverändert 0; Kreuzungen unverändert.
 *
 * Vorher (AUDIT ROUTE-012, 2026-09-28): I3 6/21/4/12/13/42 — davon 69
 * strukturelle Bündel-Fälle, die I2 längst freigestellt hatte.
 *
 * Vorher (WP-10, mit überlappenden Bauteilen):
 * simple 8/2/0/6/2/6/1 · camper 13/6/9/7/3/11/1 · solar 8/3/0/3/5/10/0 ·
 * inverter 7/2/0/4/4/9/1 · acdc 30/9/1/4/5/15/1 · complex 6/15/3/0/8/15/0
 */
const LEGACY_BASELINE: Record<string, Record<InvariantId, number> & { crossings: number }> = {
  // ADR 0031 v2 (2026-10-03, Locus-Regel): I3-Baseline nachgezogen. Die
  // Werte vom 2026-10-02 stammten aus der Segment-Fenster-Fassung der
  // Port-Bündel-Ausnahme, die 8 Paare zu Unrecht freigestellt hat
  // (kein gemeinsamer Port oder nächste Annäherung außerhalb des
  // Port-Korridors). Die Locus-Fassung zählt sie ehrlich; der Router-
  // Output ist byte-identisch zur alten Messung (`serializeRoutes` gegen
  // b9da1a5) — die Anstiege solar 0→1, inverter 6→7, acdc 3→7 und
  // complex 23→25 sind reine Checker-Verschärfung (Recapture-Ledger in
  // scripts/routing/finalValidationRatchet.ts). Ratchet: diese Zahlen
  // dürfen nur sinken, nie steigen.
  // Kreuzungen: acdc 8→6 und complex 29→27 auf den gemessenen Stand
  // abgesenkt (Nachzug des Audit-Gates von 2026-09-27, der hier
  // vergessen wurde).
  // Nachgezogen 2026-10-03 (ADR 0033 — Trenngang + Korridor-Kapazität):
  // I3 fällt überall auf 0 (der Trenngang stellt die Freigabe her), I2 auf 0,
  // Kreuzungen simple 2→1, camper 5→4, complex 27→25. Ratchet: nur sinken.
  // Nachgezogen nach Einführung des Batterie-Hauptschalters (mainSwitch):
  // I1–I7 bleiben überall 0; Kreuzungen entsprechen den gemessenen Werten
  // der erweiterten Topologie (`npm run routing:audit`).
  simple: { I1: 0, I2: 0, I3: 0, I4: 0, I5: 0, I6: 0, I7: 0, crossings: 1 },
  camper: { I1: 0, I2: 0, I3: 0, I4: 0, I5: 0, I6: 0, I7: 0, crossings: 6 },
  solar: { I1: 0, I2: 0, I3: 0, I4: 0, I5: 0, I6: 0, I7: 0, crossings: 3 },
  inverter: { I1: 0, I2: 0, I3: 0, I4: 0, I5: 0, I6: 0, I7: 0, crossings: 3 },
  acdc: { I1: 0, I2: 0, I3: 0, I4: 0, I5: 0, I6: 0, I7: 0, crossings: 8 },
  complex: { I1: 0, I2: 0, I3: 0, I4: 0, I5: 0, I6: 0, I7: 0, crossings: 33 },
};

// Nachgezogen nach einpoliger Auto-Wire-Topologie (keine Minus-Rückleitung
// mehr an einpolige Sicherungskästen): Der Produktiv-Router (LEGACY_BASELINE)
// bleibt überall bei I1–I7 = 0; im portlosen ELK-Referenzpass verschiebt die
// geänderte Kantenmenge die elkjs-Heuristik (inverter/acdc I3 2→0, camper I3 0→2,
// complex I3 0→4).
const ELK_BASELINE: Record<string, { I3: number; I5: number; I6: number; crossings: number }> = {
  simple: { I3: 0, I5: 5, I6: 8, crossings: 1 },
  camper: { I3: 2, I5: 8, I6: 10, crossings: 3 },
  solar: { I3: 0, I5: 5, I6: 7, crossings: 1 },
  inverter: { I3: 0, I5: 5, I6: 7, crossings: 1 },
  acdc: { I3: 0, I5: 7, I6: 10, crossings: 2 },
  complex: { I3: 4, I5: 6, I6: 7, crossings: 7 },
};

const INVARIANT_IDS: InvariantId[] = ['I1', 'I2', 'I3', 'I4', 'I5', 'I6', 'I7'];

type PlanFixture = {
  nodes: Node[];
  edges: RouteEdgeRef[];
  nodeRects: NodeRect[];
};

function wirePlan(planName: keyof typeof GOLDEN_PLANS): PlanFixture {
  const plan = GOLDEN_PLANS[planName]!;
  const wired = performAutoWiring(plan.nodes, plan.edges);
  expect(wired).not.toBeNull();
  const nodes = wired!.nodes as Node[];
  const edges = wired!.edges as RouteEdgeRef[];
  const nodeRects = nodes.map((n) =>
    nodeRect(n.id, n.position.x, n.position.y, n.width || 192, n.height || 120)
  );
  return { nodes, edges, nodeRects };
}

function routeLegacy(fixture: PlanFixture): RoutedEdge[] {
  const result = routeAllCables(fixture.nodes, fixture.edges);
  return fixture.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    waypoints: result.get(e.id)!.waypoints,
  }));
}

async function routeElk(fixture: PlanFixture): Promise<{ edges: RoutedEdge[]; nodeRects: NodeRect[] }> {
  const result = await layoutWithElk(toElkPlan(fixture.nodes, fixture.edges));
  const nodeRects = fixture.nodes.map((n) => {
    const p = result.nodes.get(n.id)!;
    return nodeRect(n.id, p.x, p.y, n.width || 192, n.height || 120);
  });
  const edges = fixture.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    waypoints: result.routes.get(e.id) ?? [],
  }));
  return { edges, nodeRects };
}

const countsOf = (report: InvariantReport): Record<InvariantId, number> =>
  Object.fromEntries(INVARIANT_IDS.map((id) => [id, report[id].length])) as Record<InvariantId, number>;

describe('Bestandsrouter (A-Stern-Pass) — Ratchet gegen Baseline', () => {
  for (const planName of Object.keys(LEGACY_BASELINE)) {
    it(`${planName}: keine Invariante verschlechtert sich, Kreuzungen ≤ Baseline`, () => {
      const fixture = wirePlan(planName);
      const routed = routeLegacy(fixture);
      const counts = countsOf(checkInvariants(routed, fixture.nodeRects));
      const baseline = LEGACY_BASELINE[planName]!;
      // I1 ist seit ADR 0017 erfüllt und wird hart geprüft — keine Obergrenze.
      expect(counts.I1, `${planName}: Leitung läuft durch ein fremdes Bauteil`).toBe(0);
      for (const id of INVARIANT_IDS) {
        expect(counts[id], `${planName}/${id}: ${counts[id]} > Baseline ${baseline[id]}`).toBeLessThanOrEqual(
          baseline[id]
        );
      }
      expect(countCrossings(routed)).toBeLessThanOrEqual(baseline.crossings);
    });
  }

  it('I9: gleicher Input ⇒ byte-identischer Output (auch bei permutierter Kantenliste)', () => {
    for (const planName of Object.keys(LEGACY_BASELINE)) {
      const fixture = wirePlan(planName);
      const first = serializeRoutes(routeLegacy(fixture));
      const second = serializeRoutes(routeLegacy(fixture));
      const permuted = { ...fixture, edges: [...fixture.edges].reverse() };
      const third = serializeRoutes(routeLegacy(permuted));
      expect(second, `${planName}: Wiederholung weicht ab`).toBe(first);
      expect(third, `${planName}: Kantenreihenfolge beeinflusst das Ergebnis`).toBe(first);
    }
  });

  it('keine Routing-Routen dürfen auf den Fallback (usedSearch="fallback" inkl. Hindernis) zurückfallen', () => {
    // ROUTE-001 / Performance / Qualität: Ein Fallback-Pfad, der durch ein Hindernis
    // bricht, darf in normalen Plänen (≤ 150 Knoten, normale Dichte) nicht das Endresultat sein.
    for (const planName of Object.keys(LEGACY_BASELINE)) {
      const fixture = wirePlan(planName);
      const routed = routeAllCables(
        fixture.nodes,
        fixture.edges.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
        }))
      );
      for (const [edgeId, result] of routed) {
        expect(
          result.usedSearch === 'fallback' && result.fallbackHitsObstacles,
          `Kante ${edgeId} in ${planName} fällt auf einen Fallback mit Kollisionen zurück!`
        ).toBe(false);
      }
    }
  });
});

describe('ELK-Pass — strikt wo erfüllt, Ratchet für Stubs', () => {
  for (const planName of Object.keys(ELK_BASELINE)) {
    it(`${planName}: I1–I4 und I7 strikt null, I5/I6/Kreuzungen ≤ Baseline`, async () => {
      const fixture = wirePlan(planName);
      const { edges, nodeRects } = await routeElk(fixture);
      const report = checkInvariants(edges, nodeRects);
      const counts = countsOf(report);
      const baseline = ELK_BASELINE[planName]!;

      // Strikt: was ELK heute garantiert, darf nie wieder brechen.
      expect(counts.I1, report.I1[0]?.detail).toBe(0);
      expect(counts.I2, report.I2[0]?.detail).toBe(0);
      expect(counts.I4, report.I4[0]?.detail).toBe(0);
      expect(counts.I7, report.I7[0]?.detail).toBe(0);

      // Ratchet: I3 (Segment×Segment-Clearance), I5/I6 (Stub-Garantien),
      // Kreuzungen.
      expect(counts.I3, `I3: ${counts.I3} > Baseline ${baseline.I3}`).toBeLessThanOrEqual(baseline.I3);
      expect(counts.I5).toBeLessThanOrEqual(baseline.I5);
      expect(counts.I6).toBeLessThanOrEqual(baseline.I6);
      expect(countCrossings(edges)).toBeLessThanOrEqual(baseline.crossings);
    });
  }

  it('I9: wiederholter ELK-Lauf liefert identische Routen', async () => {
    const fixture = wirePlan('camper');
    const first = serializeRoutes((await routeElk(fixture)).edges);
    const second = serializeRoutes((await routeElk(fixture)).edges);
    expect(second).toBe(first);
  });
});
