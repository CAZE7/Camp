import { EPS, simplifyWaypoints, waypointsToSegments, type Point, type Segment } from '../geometry';
import { ROUTING_TOKENS, type RoutingTokens } from '../tokens';
import { requiredPortCorridor } from './portCapacity';

/**
 * Port-Bündel-Ausnahme (ADR 0009) — die EINE Wahrheit.
 *
 * Zwei Leitungen, die sich eine Anschlussstelle teilen, verlassen sie
 * naturgemäß auf demselben Stub; ihre ersten Segmente liegen also kollinear
 * übereinander. Das ist **erlaubt**, solange die gemeinsame Strecke
 * vollständig innerhalb der Stubs BEIDER Kanten liegt. Jede Überdeckung
 * darüber hinaus bleibt ein harter Verstoß (I2): Spätestens am Lane-Punkt
 * (Port-Fan-Out) müssen sich die Trassen trennen.
 *
 * Bis 2026-09-27 lebte diese Regel ausschließlich als private Funktion in
 * `lib/routing/invariants.ts` (`checkEdgeEdgeOverlaps`) — und in einer
 * zweiten, abweichenden Fassung im Diagnose-Skript `scripts/routing/audit.ts`.
 * Das Kostenmodell (`costModel.ts`, ROUTE-002) braucht dieselbe Kenntnis, um
 * legitime Bündel nicht als „unmöglich“ (`Infinity`) zu verwerfen. Deshalb
 * steht sie hier in der Rules-Schicht, importierbar aus beiden Richtungen:
 *
 *   Invarianten (I2)  →  portBundle  ←  Kostenmodell (segmentExtraCost)
 *   Diagnose (audit)  →  portBundle
 *
 * Rein geometrisch, framework-frei, ohne Tokens — die Schwellen kommen aus
 * der Geometrie (`EPS`) und aus den Stubs der Kanten selbst.
 */

/**
 * Vorberechnete Geometrie einer gerouteten Kante — genau die Sicht, die die
 * Ausnahme braucht: Stützpunkte (für die gemeinsame Anschlussstelle),
 * Segmente (für die Klassifikation) und Stubs (erstes/letztes Segment).
 *
 * `routedPathGeometry` vereinfacht die Stützpunkte wie der Invarianten-Check
 * (`simplifyWaypoints`) — so treffen Modell und I2 dieselben Entscheidungen.
 */
export type RoutedPathGeometry = {
  readonly points: readonly Point[];
  readonly segments: readonly Segment[];
  /** Erstes und letztes Segment — die einzigen, die sich zwei Kanten am gemeinsamen Port teilen dürfen. */
  readonly stubs: readonly Segment[];
  /** Vorberechnete Bogenlängen ab Start-/Endpunkt (vermeidet Allokationen in `isPortBundleProximity`). */
  readonly arcsFromStart?: readonly number[];
  readonly arcsFromEnd?: readonly number[];
  /** True, wenn sich keine Segmente derselben Kante schneiden/zurücklaufen — erlaubt O(1)-Indexzugriff in `arcAtPoint`. */
  readonly canIndexArcs?: boolean;
};

function hasSelfOverlapOrBacktrack(segments: readonly Segment[]): boolean {
  const n = segments.length;
  for (let i = 0; i < n; i++) {
    const [a0, a1] = segments[i]!;
    if (i + 1 < n) {
      const [b0, b1] = segments[i + 1]!;
      const ah = Math.abs(a0.y - a1.y) <= EPS;
      const bh = Math.abs(b0.y - b1.y) <= EPS;
      if (ah === bh) return true;
    }
    const aMinX = Math.min(a0.x, a1.x) - EPS;
    const aMaxX = Math.max(a0.x, a1.x) + EPS;
    const aMinY = Math.min(a0.y, a1.y) - EPS;
    const aMaxY = Math.max(a0.y, a1.y) + EPS;
    for (let j = i + 2; j < n; j++) {
      const [b0, b1] = segments[j]!;
      if (
        Math.max(b0.x, b1.x) >= aMinX &&
        Math.min(b0.x, b1.x) <= aMaxX &&
        Math.max(b0.y, b1.y) >= aMinY &&
        Math.min(b0.y, b1.y) <= aMaxY
      ) {
        return true;
      }
    }
  }
  return false;
}

/** Geometrie einer Kante aus ihren Stützpunkten (vereinfacht wie der Invarianten-Check). */
export function routedPathGeometry(waypoints: readonly Point[]): RoutedPathGeometry {
  const points = simplifyWaypoints(waypoints);
  const segments = waypointsToSegments(points);
  const stubs = segments.length > 0 ? [segments[0]!, segments[segments.length - 1]!] : [];
  return {
    points,
    segments,
    stubs,
    arcsFromStart: arcsFromEnd(points, true),
    arcsFromEnd: arcsFromEnd(points, false),
    canIndexArcs: !hasSelfOverlapOrBacktrack(segments),
  };
}

/** Zwei Punkte identisch (EPS)? */
export function samePoint(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) <= EPS && Math.abs(a.y - b.y) <= EPS;
}

/**
 * Teilen sich zwei Kanten eine Anschlussstelle? Geprüft werden Anfang und
 * Ende beider Wege — der gemeinsame Handle ist bei beiden Kanten ein
 * Endpunkt. (Sobald ein Endpunkt-Paar übereinstimmt, gibt es ohnehin einen
 * gemeinsamen Stützpunkt; die frühere Zusatzbedingung „irgendein gemeinsamer
 * Punkt“ war damit redundant und ist entfallen — gleiche Entscheidungen,
 * eine Bedingung weniger.)
 */
export function sharesPort(a: RoutedPathGeometry, b: RoutedPathGeometry): boolean {
  const a0 = a.points[0];
  const a1 = a.points[a.points.length - 1];
  const b0 = b.points[0];
  const b1 = b.points[b.points.length - 1];
  if (!a0 || !a1 || !b0 || !b1) return false;
  return samePoint(a0, b0) || samePoint(a0, b1) || samePoint(a1, b0) || samePoint(a1, b1);
}

/**
 * Gemeinsamer Abschnitt zweier kollinearer Segmente als [von, bis] entlang
 * der gemeinsamen Achse — `null`, wenn sie sich nicht echt überdecken.
 */
export function overlapInterval(s1: Segment, s2: Segment): { lo: number; hi: number } | null {
  const horizontal = Math.abs(s1[0].y - s1[1].y) <= EPS;
  const lo1 = horizontal ? Math.min(s1[0].x, s1[1].x) : Math.min(s1[0].y, s1[1].y);
  const hi1 = horizontal ? Math.max(s1[0].x, s1[1].x) : Math.max(s1[0].y, s1[1].y);
  const lo2 = horizontal ? Math.min(s2[0].x, s2[1].x) : Math.min(s2[0].y, s2[1].y);
  const hi2 = horizontal ? Math.max(s2[0].x, s2[1].x) : Math.max(s2[0].y, s2[1].y);
  const lo = Math.max(lo1, lo2);
  const hi = Math.min(hi1, hi2);
  return hi - lo > EPS ? { lo, hi } : null;
}

/** Liegen beide Segmente auf derselben Achsrichtung (beide waagerecht/senkrecht)? */
const sameAxis = (a: Segment, b: Segment): boolean =>
  Math.abs(a[0].y - a[1].y) <= EPS === Math.abs(b[0].y - b[1].y) <= EPS;

/** Endkoordinaten eines achsenparallelen Segments entlang seiner Achse. */
const stubCoords = (segment: Segment): [number, number] =>
  Math.abs(segment[0].y - segment[1].y) <= EPS ? [segment[0].x, segment[1].x] : [segment[0].y, segment[1].y];

/**
 * Ist diese kollineare Überdeckung die legitime Port-Bündelung zweier Kanten,
 * die sich eine Anschlussstelle teilen? Nur dann darf ein „hard“-Urteil des
 * Kollisionsmodells (I2 / `segmentExtraCost`) fallen gelassen werden.
 */
export function isPortBundleOverlap(
  a: RoutedPathGeometry,
  b: RoutedPathGeometry,
  s1: Segment,
  s2: Segment
): boolean {
  if (!sharesPort(a, b)) return false;
  const interval = overlapInterval(s1, s2);
  if (!interval) return false;
  const withinStub = (stubs: readonly Segment[]): boolean =>
    stubs.some((stub) => {
      if (!sameAxis(stub, s1)) return false;
      const coords = stubCoords(stub);
      const lo = Math.min(coords[0], coords[1]);
      const hi = Math.max(coords[0], coords[1]);
      return interval.lo >= lo - EPS && interval.hi <= hi + EPS;
    });
  return withinStub(a.stubs) && withinStub(b.stubs);
}

// ---------------------------------------------------------------------------
// Port-Korridor (ADR 0031, verschärft 2026-10-03) — Freigabe-Seite der Ausnahme.
// ---------------------------------------------------------------------------

/**
 * Bogenlängen der Stützpunkte, gemessen vom jeweiligen Route-Ende.
 *
 * `arcsFrom(points, true)` misst ab dem ersten Stützpunkt (Port am Start),
 * `false` ab dem letzten (Port am Ende). Achsenparallele Pfade: Manhattan =
 * Euklid.
 */
function arcsFromEnd(points: readonly Point[], portAtStart: boolean): number[] {
  const n = points.length;
  const arcs = new Array<number>(n).fill(0);
  if (portAtStart) {
    for (let i = 1; i < n; i++) {
      const a = points[i - 1]!;
      const b = points[i]!;
      arcs[i] = arcs[i - 1]! + Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    }
  } else {
    for (let i = n - 2; i >= 0; i--) {
      const a = points[i]!;
      const b = points[i + 1]!;
      arcs[i] = arcs[i + 1]! + Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    }
  }
  return arcs;
}

/**
 * O(1) Bogenlänge eines Punktes `(px, py)` auf einem bekannten Segment `segIndex`
 * der Geometrie — ohne Objekt-Allokation und ohne linearen Scan über alle Segmente.
 * Liefert `NaN`, wenn der Punkt nicht auf `points[segIndex]→points[segIndex + 1]` liegt.
 */
function arcAtSegmentCoords(
  points: readonly Point[],
  arcs: readonly number[],
  segIndex: number,
  px: number,
  py: number,
  portAtStart: boolean
): number {
  if (segIndex < 0 || segIndex + 1 >= points.length) return Number.NaN;
  const a = points[segIndex]!;
  const b = points[segIndex + 1]!;
  const horizontal = Math.abs(a.y - b.y) <= EPS;
  if (horizontal ? Math.abs(py - a.y) > EPS : Math.abs(px - a.x) > EPS) return Number.NaN;
  if (
    px >= Math.min(a.x, b.x) - EPS &&
    px <= Math.max(a.x, b.x) + EPS &&
    py >= Math.min(a.y, b.y) - EPS &&
    py <= Math.max(a.y, b.y) + EPS
  ) {
    return portAtStart
      ? arcs[segIndex]! + Math.abs(px - a.x) + Math.abs(py - a.y)
      : arcs[segIndex + 1]! + Math.abs(px - b.x) + Math.abs(py - b.y);
  }
  return Number.NaN;
}

/**
 * Bogenlänge eines Punktes `(px, py)` AUF der Geometrie (Fallback-Scan, wenn
 * kein `segIndex` bekannt ist). `NaN`, wenn kein Segment passt.
 *
 * `portAtStart` gibt die Richtung vor: Liegt der Port am Start, wird ab
 * `points[i]` vorwärts akkumuliert, sonst ab `points[i + 1]` rückwärts —
 * ein Punkt, der zwei Segmente teilt (Stützpunkt), wird sonst vom falschen
 * Segment aus doppelt weit gezählt.
 */
function arcAtCoords(
  points: readonly Point[],
  arcs: readonly number[],
  px: number,
  py: number,
  portAtStart: boolean
): number {
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const horizontal = Math.abs(a.y - b.y) <= EPS;
    if (horizontal ? Math.abs(py - a.y) > EPS : Math.abs(px - a.x) > EPS) continue;
    if (
      px >= Math.min(a.x, b.x) - EPS &&
      px <= Math.max(a.x, b.x) + EPS &&
      py >= Math.min(a.y, b.y) - EPS &&
      py <= Math.max(a.y, b.y) + EPS
    ) {
      return portAtStart
        ? arcs[i]! + Math.abs(px - a.x) + Math.abs(py - a.y)
        : arcs[i + 1]! + Math.abs(px - b.x) + Math.abs(py - b.y);
    }
  }
  return Number.NaN;
}

function arcAtPoint(
  points: readonly Point[],
  arcs: readonly number[],
  segIndex: number | undefined,
  px: number,
  py: number,
  portAtStart: boolean
): number {
  return segIndex !== undefined
    ? arcAtSegmentCoords(points, arcs, segIndex, px, py, portAtStart)
    : arcAtCoords(points, arcs, px, py, portAtStart);
}

const clampCoord = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function isPointLocusWithinCorridor(
  a: RoutedPathGeometry,
  arcsA: readonly number[],
  portAAtStart: boolean,
  segIndexA: number | undefined,
  ax: number,
  ay: number,
  b: RoutedPathGeometry,
  arcsB: readonly number[],
  portBAtStart: boolean,
  segIndexB: number | undefined,
  bx: number,
  by: number,
  limit: number
): boolean {
  const arcA = arcAtPoint(a.points, arcsA, segIndexA, ax, ay, portAAtStart);
  if (!Number.isFinite(arcA) || arcA > limit) return false;
  const arcB = arcAtPoint(b.points, arcsB, segIndexB, bx, by, portBAtStart);
  return Number.isFinite(arcB) && arcB <= limit;
}

/**
 * Prüft ohne Zwischenobjekte, ob die gesamte Stelle der NÄCHSTEN Annäherung
 * zweier achsenparalleler Segmente auf beiden Pfaden innerhalb `corridor + EPS`
 * Bogenlänge vom gemeinsamen Port liegt.
 *
 * Parallel mit Überlappung: Die Annäherung ist ein GEBIET (die ganze
 * Überlappungspanne) — beide Enden des Intervalls müssen innerhalb liegen.
 * Senkrecht/mit Endpunkt: ein einzelnes Punktpaar.
 */
function isClosestLocusWithinCorridor(
  a: RoutedPathGeometry,
  arcsA: readonly number[],
  portAAtStart: boolean,
  segIndexA: number | undefined,
  b: RoutedPathGeometry,
  arcsB: readonly number[],
  portBAtStart: boolean,
  segIndexB: number | undefined,
  s1: Segment,
  s2: Segment,
  corridor: number
): boolean {
  const limit = corridor + EPS;
  const h1 = Math.abs(s1[0].y - s1[1].y) <= EPS;
  const h2 = Math.abs(s2[0].y - s2[1].y) <= EPS;

  if (h1 === h2) {
    // Parallel: Spannen entlang der gemeinsamen Achse + Quer-Offset.
    const l1 = h1 ? Math.min(s1[0].x, s1[1].x) : Math.min(s1[0].y, s1[1].y);
    const u1 = h1 ? Math.max(s1[0].x, s1[1].x) : Math.max(s1[0].y, s1[1].y);
    const o1 = h1 ? s1[0].y : s1[0].x;
    const l2 = h2 ? Math.min(s2[0].x, s2[1].x) : Math.min(s2[0].y, s2[1].y);
    const u2 = h2 ? Math.max(s2[0].x, s2[1].x) : Math.max(s2[0].y, s2[1].y);
    const o2 = h2 ? s2[0].y : s2[0].x;
    const lo = Math.max(l1, l2);
    const hi = Math.min(u1, u2);
    if (lo <= hi + EPS) {
      // Überlappungsgebiet: Die GANZE Region muss im Korridor liegen —
      // ragt die Annäherung über das Korridor-Ende hinaus, zählt der Teil
      // außerhalb (konservativ: lieber melden als freigeben).
      const a1 = arcAtPoint(a.points, arcsA, segIndexA, h1 ? lo : o1, h1 ? o1 : lo, portAAtStart);
      if (!Number.isFinite(a1) || a1 > limit) return false;
      const a2 = arcAtPoint(a.points, arcsA, segIndexA, h1 ? hi : o1, h1 ? o1 : hi, portAAtStart);
      if (!Number.isFinite(a2) || a2 > limit) return false;
      const b1 = arcAtPoint(b.points, arcsB, segIndexB, h1 ? lo : o2, h1 ? o2 : lo, portBAtStart);
      if (!Number.isFinite(b1) || b1 > limit) return false;
      const b2 = arcAtPoint(b.points, arcsB, segIndexB, h1 ? hi : o2, h1 ? o2 : hi, portBAtStart);
      return Number.isFinite(b2) && b2 <= limit;
    }
    // Kein Überlapp: nächstes Endpunkt-Paar am Spalt (deterministisch:
    // A-Kante links vom B-Spann oder rechts davon).
    const aEdge = u1 < l2 ? u1 : l1;
    const bEdge = u1 < l2 ? l2 : u2;
    return isPointLocusWithinCorridor(
      a,
      arcsA,
      portAAtStart,
      segIndexA,
      h1 ? aEdge : o1,
      h1 ? o1 : aEdge,
      b,
      arcsB,
      portBAtStart,
      segIndexB,
      h1 ? bEdge : o2,
      h1 ? o2 : bEdge,
      limit
    );
  }

  // Senkrecht: Kreuzung/Berührung, sonst Endpunkt-Projektion.
  const hs = h1 ? s1 : s2;
  const vs = h1 ? s2 : s1;
  const xH0 = Math.min(hs[0].x, hs[1].x);
  const xH1 = Math.max(hs[0].x, hs[1].x);
  const yV0 = Math.min(vs[0].y, vs[1].y);
  const yV1 = Math.max(vs[0].y, vs[1].y);
  const ox = vs[0].x;
  const oy = hs[0].y;
  if (ox >= xH0 - EPS && ox <= xH1 + EPS && oy >= yV0 - EPS && oy <= yV1 + EPS) {
    return isPointLocusWithinCorridor(
      a,
      arcsA,
      portAAtStart,
      segIndexA,
      ox,
      oy,
      b,
      arcsB,
      portBAtStart,
      segIndexB,
      ox,
      oy,
      limit
    );
  }
  // Kandidaten: Endpunkte des einen auf die Spanne des anderen projiziert.
  // Feste Reihenfolge, strikt kleinere Distanz gewinnt (Determinismus).
  //
  // WICHTIG (Fix 2026-10-03): `hs`/`vs` können gegenüber `(s1, s2)` VERTAUSCHT
  // sein — nämlich dann, wenn `s1` senkrecht ist. Jeder Kandidat muss deshalb
  // auf der Seite abgelegt werden, auf der er tatsächlich liegt; sonst misst
  // `arcAtPoint` den Bogen auf dem falschen Pfad und liefert `NaN`, sobald
  // der Punkt dort nicht liegt.
  let hasBest = false;
  let bestD = 0;
  let bestAx = 0;
  let bestAy = 0;
  let bestBx = 0;
  let bestBy = 0;
  const consider = (hsx: number, hsy: number, vsx: number, vsy: number): void => {
    const d = Math.abs(hsx - vsx) + Math.abs(hsy - vsy);
    if (!hasBest || d < bestD - EPS) {
      hasBest = true;
      bestD = d;
      if (h1) {
        bestAx = hsx;
        bestAy = hsy;
        bestBx = vsx;
        bestBy = vsy;
      } else {
        bestAx = vsx;
        bestAy = vsy;
        bestBx = hsx;
        bestBy = hsy;
      }
    }
  };
  consider(hs[0].x, hs[0].y, ox, clampCoord(hs[0].y, yV0, yV1));
  consider(hs[1].x, hs[1].y, ox, clampCoord(hs[1].y, yV0, yV1));
  consider(clampCoord(vs[0].x, xH0, xH1), oy, vs[0].x, vs[0].y);
  consider(clampCoord(vs[1].x, xH0, xH1), oy, vs[1].x, vs[1].y);
  if (!hasBest) return false;
  return isPointLocusWithinCorridor(
    a,
    arcsA,
    portAAtStart,
    segIndexA,
    bestAx,
    bestAy,
    b,
    arcsB,
    portBAtStart,
    segIndexB,
    bestBx,
    bestBy,
    limit
  );
}

/**
 * Ist diese Abstands-Unterschreitung (I3, `weighted` des Kollisionsmodells)
 * die legitime Port-Bündelung zweier Kanten, die sich eine Anschlussstelle
 * teilen? Nur dann darf sie aus der I3-Zählung fallen — jede andere
 * Unterschreitung bleibt eine gemeldete Verletzung.
 *
 * Kriterium (ADR 0031, verschärft 2026-10-03 — Locus-Regel):
 *
 *  1. **Gemeinsame Anschlussstelle:** Beide Kanten haben einen identischen
 *     Endpunkt (den gemeinsamen Port).
 *  2. **Locus im Port-Korridor:** Die Stelle der nächsten Annäherung liegt
 *     auf BEIDEN Pfaden innerhalb `maxArcFromPort` Bogenlänge vom gemeinsamen
 *     Port. Bei flächiger Annäherung (parallele Überlappung) muss die GANZE
 *     Region im Korridor liegen — ein Herausragen über das Korridor-Ende
 *     hinaus zählt als Verletzung (konservativ).
 *
 *  `maxArcFromPort` ist das designede Korridor-Maß: `portFacingClearance`
 *  (ADR 0027) = `stubMin + 2·laneGrid + cableClearance` — Stub plus zwei
 *  Lane-Schritte plus Freigabe. Bis dorthin konvergieren zwei Kanten an
 *  einer Klemme zwangsläufig (die Freigabe, die I2 für den Stub kennt);
 *  dahinter hat jede Kante ihre eigene Lane — Nähe ist dann gesuchte
 *  Geometrie, die der Router hätte meiden können, und zählt.
 *
 *  Die frühere Fassung („erste/zwei letzte Segmente") konnte bei kurzen
 *  Pfaden gesuchte Segmente freistellen, deren Annäherung weit jenseits des
 *  Korridors lag. Die Locus-Regel schneidet das Segment-Fenster ab: Ein
 *  Segment, das vom Port bis weit läuft, ist nur bis Bogenlänge 68 freigestellt.
 */
/**
 * Schlüssel einer Anschlussstelle (gerundet, damit Float-Artefakte dieselbe
 * Klemme nicht zweiteilen).
 */
export const portKeyOf = (p: Point): string =>
  `${Math.round(p.x * 100) / 100},${Math.round(p.y * 100) / 100}`;

/** Minimaler Kantenbezug für die Bündelgrößen-Bestimmung. */
export type BundledPath = { readonly id: string; readonly waypoints: readonly Point[] };

/**
 * Wie viele Kanten teilen sich diese Anschlussstelle? (inklusive der Kante
 * selbst — ein Bündel der Größe 1 ist kein Bündel.)
 */
export function portBundleSizes(paths: readonly BundledPath[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const path of paths) {
    const first = path.waypoints[0];
    const last = path.waypoints[path.waypoints.length - 1];
    if (first) counts.set(portKeyOf(first), (counts.get(portKeyOf(first)) ?? 0) + 1);
    if (last) {
      const key = portKeyOf(last);
      if (!first || key !== portKeyOf(first)) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Korridor, den ein Bündel der Größe `bundleSize` braucht (ADR 0034).
 *
 * `portFacingClearance` (ADR 0027, 68 px) ist auf ZWEI Lane-Schritte
 * ausgelegt — für ein Bündel von 3 Kabeln. Der Port-Fan-Out staffelt aber
 * `stubMin + (K−1)·laneGrid` (`requiredPortCorridor`): bei acht Kabeln an
 * einer Klemme sind das 136 px. Zwei Wahrheiten, die sich widersprechen —
 * der Fan-Out erzeugt planmäßig Geometrie, die das Tor als Verstoß zählt.
 *
 * Aufgelöst wird das, indem der Korridor MIT dem Bündel wächst: `max` aus
 * dem Token und dem Fan-Out-Bedarf. Für K ≤ 3 ändert sich nichts
 * (68 px bleibt maßgeblich); für größere Bündel ist der Korridor genau so
 * lang, wie der Fan-Out ihn braucht — und nicht einen Pixel länger. Jenseits
 * davon gilt unverändert die volle Freigabe.
 */
export function bundleCorridor(bundleSize: number, tokens: RoutingTokens = ROUTING_TOKENS): number {
  return Math.max(tokens.portFacingClearance, requiredPortCorridor(bundleSize, tokens));
}

/**
 * `isPortBundleProximity` mit bündelgrößen-abhängigem Korridor.
 *
 * `sizes` kommt aus `portBundleSizes` (einmal je Lauf). Fehlt es, gilt
 * unverändert `maxArcFromPort` — kein Aufrufer verliert sein Verhalten.
 */
export function isPortBundleProximity(
  a: RoutedPathGeometry,
  b: RoutedPathGeometry,
  s1: Segment,
  s2: Segment,
  maxArcFromPort: number,
  sizes?: ReadonlyMap<string, number>,
  segIndexA?: number,
  segIndexB?: number,
  startBundleSizeA?: number,
  endBundleSizeA?: number
): boolean {
  // Gemeinsamer Port (wie sharesPort, aber mit Fundstelle für die Seite).
  const a0 = a.points[0];
  const aN = a.points[a.points.length - 1];
  const b0 = b.points[0];
  const bN = b.points[b.points.length - 1];
  if (!a0 || !aN || !b0 || !bN) return false;
  let sideA: 'start' | 'end' | undefined;
  let sideB: 'start' | 'end' | undefined;
  if (samePoint(a0, b0)) {
    sideA = 'start';
    sideB = 'start';
  } else if (samePoint(a0, bN)) {
    sideA = 'start';
    sideB = 'end';
  } else if (samePoint(aN, b0)) {
    sideA = 'end';
    sideB = 'start';
  } else if (samePoint(aN, bN)) {
    sideA = 'end';
    sideB = 'end';
  }
  if (sideA === undefined || sideB === undefined) return false;

  const portAAtStart = sideA === 'start';
  const portBAtStart = sideB === 'start';
  let corridor = maxArcFromPort;
  const precomputedBundleSize = portAAtStart ? startBundleSizeA : endBundleSizeA;
  if (precomputedBundleSize !== undefined) {
    if (precomputedBundleSize > 1) corridor = Math.max(corridor, bundleCorridor(precomputedBundleSize));
  } else if (sizes) {
    const shared = portAAtStart ? a0 : aN;
    const bundleSize = sizes.get(portKeyOf(shared)) ?? 1;
    if (bundleSize > 1) corridor = Math.max(corridor, bundleCorridor(bundleSize));
  }
  const arcsA = (portAAtStart ? a.arcsFromStart : a.arcsFromEnd) ?? arcsFromEnd(a.points, portAAtStart);
  const arcsB = (portBAtStart ? b.arcsFromStart : b.arcsFromEnd) ?? arcsFromEnd(b.points, portBAtStart);
  return isClosestLocusWithinCorridor(
    a,
    arcsA,
    portAAtStart,
    a.canIndexArcs ? segIndexA : undefined,
    b,
    arcsB,
    portBAtStart,
    b.canIndexArcs ? segIndexB : undefined,
    s1,
    s2,
    corridor
  );
}
