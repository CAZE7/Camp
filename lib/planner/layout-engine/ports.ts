import type { LayoutPort, LayoutPortSide } from './contract';

/**
 * lib/planner/layout-engine/ports.ts — Anschluss-Seiten je Bauteiltyp.
 *
 * Warum es diese Datei gibt (Finding 2026-09-27): Der ELK-Adapter baute seinen
 * Graphen ohne `ports` und ohne `sourcePort`/`targetPort`. Die Option
 * `elk.portConstraints: 'FIXED_ORDER'` (lib/routing/elk/tokens.ts) war damit
 * wirkungslos, und ELK durfte Bauteile so anordnen, dass Anschlüsse
 * gegeneinander zeigen — der Router bekam anschließend Kanten, die quer über
 * die Karte mussten.
 *
 * Markup-Wahrheit sind die Node-Komponenten (`components/nodes/*.tsx`) und die
 * Bauteil-Registry (`handles` in `components/registry/builtinComponents.ts`,
 * geprüft gegen das gerenderte Markup). Diese Datei ist die Domänen-Kopie für
 * die Layoutschicht — `lib` darf aus Architekturgründen (ADR-0008) nicht auf
 * `components/` zugreifen. Ein Test (`ports.test.ts`) vergleicht sie deshalb
 * gegen die Registry: eine vierte, unbemerkt driftende Kopie kann so nicht
 * entstehen.
 *
 * Konvention (Anschluss-Seiten):
 *  - Eingänge (target) links (WEST), Ausgänge (source) rechts (EAST).
 *  - Innerhalb einer Seite: `plus` 0, `minus` 1 (im Markup 20 %/80 %) — die
 *    Reihenfolge ist der `index` in `FIXED_ORDER`.
 *  - Wechselrichter: `ac_in` oben (NORTH) — die dokumentierte Ausnahme.
 *  - Wasser: `in` links, `out` rechts, je Index 0.
 *
 * Konvention (vertikale Lage im Markup, `top`-Werte der `<Handle>`):
 *  - Zweipolige DC-Paare: `plus` 20 %, `minus` 80 % — so bleiben Plus/Minus-
 *    Paare achsenparallel und 60-px-Handle-Boxen überlappungsfrei. Die Werte
 *    stehen als einzige Wahrheit inline in den Node-Komponenten.
 *  - Einpolige DC-Bauteile / AC / Wasser / Masse: Mitte (50 %) — sie sind
 *    keine Plus/Minus-Paare.
 *  - Bewusste Abweichungen, die NICHT auf das Plus/Minus-Schema „vereinheitlicht"
 *    werden dürfen: Fuse/MainSwitch (`plus` @ 50 %), Shunt (`minus` @ 50 %),
 *    einpolige Busbar (`plus` oder `minus` @ 50 %), ShorePower (Quelle `plus`
 *    @ 50 %, AC-Ausgang), Consumer230V (Ziel `plus` @ 50 %, AC-Eingang),
 *    Inverter (`ac_in` oben, DC links @ 20 %/80 %, AC-Ausgang als Quelle
 *    `plus` @ 50 %), Ground (nur `minus` @ 50 %), Water (`in`/`out` @ 50 %).
 *    Leerrohre (`conduit`) besitzen keine Handles. Die Handle-IDs sind Teil des
 *    Auto-Wire-/`getHandleDomain`-Vertrags und dürfen sich nicht ändern.
 *
 * Pixel-Regeln der Handles prüft `app/handleGeometry.test.ts` (React-Flow-12-
 * Offsets) — dort, wo sie als CSS-Regel wirken, nicht als Konstante im Code.
 *
 * Port-IDs sind **global eindeutig**, denn elkjs löst Kanten-Endpunkte über
 * einen graphweiten Namensraum auf (verifiziert: zwei Knoten mit derselben
 * Port-ID ⇒ die Kante dockt am falschen Knoten an). Deshalb steckt die
 * Knoten-ID im Port: `<node>::<role>:<handle>`.
 *
 * Nicht gelistete Typen (Dachelemente, Unbekanntes) haben keine Ports: ELK
 * ordnet sie dann allein nach den Kanten.
 */

/** Port-ID: knotenspezifisch, damit elkjs eindeutig auflösen kann. */
export const layoutPortId = (nodeId: string, role: 'source' | 'target', handle: string): string =>
  `${nodeId}::${role}:${handle}`;

type LayoutPortSpec = {
  readonly role: 'source' | 'target';
  readonly handle: string;
  readonly side: LayoutPortSide;
  readonly index: number;
};

const spec = (
  role: 'source' | 'target',
  handle: string,
  side: LayoutPortSide,
  index: number
): LayoutPortSpec => ({ role, handle, side, index });

/** DC-Durchgang: plus/minus links (Eingang) und rechts (Ausgang). */
const dcPassThrough: readonly LayoutPortSpec[] = [
  spec('target', 'plus', 'WEST', 0),
  spec('target', 'minus', 'WEST', 1),
  spec('source', 'plus', 'EAST', 0),
  spec('source', 'minus', 'EAST', 1),
];

/** Wasser: in links, out rechts. */
const waterPassThrough: readonly LayoutPortSpec[] = [
  spec('target', 'in', 'WEST', 0),
  spec('source', 'out', 'EAST', 0),
];

const PORTS_BY_KIND: Readonly<Record<string, readonly LayoutPortSpec[]>> = {
  // Strom speichern / verteilen / laden
  battery: dcPassThrough,
  powerstation: [
    spec('target', 'pv_plus', 'WEST', 0),
    spec('target', 'pv_minus', 'WEST', 1),
    spec('target', 'dc_in_plus', 'WEST', 2),
    spec('target', 'dc_in_minus', 'WEST', 3),
    spec('target', 'ac_in', 'WEST', 4),
    spec('source', 'dc_out_plus', 'EAST', 0),
    spec('source', 'dc_out_minus', 'EAST', 1),
    spec('source', 'ac_out', 'EAST', 2),
  ],
  shunt: [spec('target', 'minus', 'WEST', 0), spec('source', 'minus', 'EAST', 0)],
  busbar: dcPassThrough,
  fusedBusbar: [
    spec('target', 'plus', 'WEST', 0),
    spec('target', 'minus', 'WEST', 1),
    spec('target', 'slot-1-plus', 'WEST', 2),
    spec('target', 'slot-1-minus', 'WEST', 3),
    spec('target', 'slot-2-plus', 'WEST', 4),
    spec('target', 'slot-2-minus', 'WEST', 5),
    spec('target', 'slot-3-plus', 'WEST', 6),
    spec('target', 'slot-3-minus', 'WEST', 7),
    spec('target', 'slot-4-plus', 'WEST', 8),
    spec('target', 'slot-4-minus', 'WEST', 9),
    spec('source', 'plus', 'EAST', 0),
    spec('source', 'minus', 'EAST', 1),
    spec('source', 'slot-1-plus', 'EAST', 2),
    spec('source', 'slot-1-minus', 'EAST', 3),
    spec('source', 'slot-2-plus', 'EAST', 4),
    spec('source', 'slot-2-minus', 'EAST', 5),
    spec('source', 'slot-3-plus', 'EAST', 6),
    spec('source', 'slot-3-minus', 'EAST', 7),
    spec('source', 'slot-4-plus', 'EAST', 8),
    spec('source', 'slot-4-minus', 'EAST', 9),
  ],
  fuse: [spec('target', 'plus', 'WEST', 0), spec('source', 'plus', 'EAST', 0)],
  charger: dcPassThrough,
  mpptController: dcPassThrough,
  dcdcCharger: dcPassThrough,
  acBatteryCharger: [
    spec('target', 'ac_in', 'WEST', 0),
    spec('source', 'plus', 'EAST', 0),
    spec('source', 'minus', 'EAST', 1),
  ],
  // Solar (Panel und Dachpanel teilen das Markup)
  solar: dcPassThrough,
  roofSolar: dcPassThrough,
  // Verbraucher (die 12-V-Karte hat Plus und Minus auf beiden Seiten)
  consumer: dcPassThrough,
  // Wechselrichter: Netz-Eingang oben, DC links, AC-Ausgang rechts
  inverter: [
    spec('target', 'ac_in', 'NORTH', 0),
    spec('target', 'plus', 'WEST', 0),
    spec('target', 'minus', 'WEST', 1),
    spec('source', 'plus', 'EAST', 0),
  ],
  shorePower: [spec('source', 'plus', 'EAST', 0)],
  transferSwitch: [
    spec('target', 'ac_shore_in', 'WEST', 0),
    spec('target', 'ac_inv_in', 'WEST', 1),
    spec('source', 'ac_out', 'EAST', 0),
  ],
  electroblock: [
    spec('target', 'ac_in', 'NORTH', 0),
    spec('target', 'plus', 'WEST', 0),
    spec('target', 'minus', 'WEST', 1),
    spec('source', 'plus', 'EAST', 0),
    spec('source', 'minus', 'EAST', 1),
  ],
  consumer230v: [spec('target', 'plus', 'WEST', 0)],
  ground: [spec('target', 'minus', 'WEST', 0), spec('source', 'minus', 'EAST', 0)],
  mainSwitch: [spec('target', 'plus', 'WEST', 0), spec('source', 'plus', 'EAST', 0)],
  // Wasser
  freshWaterTank: waterPassThrough,
  grayWaterTank: waterPassThrough,
  pump: waterPassThrough,
  accumulator: waterPassThrough,
  preFilter: waterPassThrough,
  boiler: waterPassThrough,
  mixingValve: waterPassThrough,
  drinkingFilter: waterPassThrough,
  frostDrain: waterPassThrough,
  sink: waterPassThrough,
  shower: waterPassThrough,
};

const specsForKind = (kind: string | null | undefined): readonly LayoutPortSpec[] =>
  (kind && PORTS_BY_KIND[kind]) || [];

/** Anschlüsse eines Bauteiltyps inklusive knotenspezifischer Port-IDs. */
export function portsForNode(nodeId: string, kind: string | null | undefined): readonly LayoutPort[] {
  return specsForKind(kind).map((entry) => ({
    id: layoutPortId(nodeId, entry.role, entry.handle),
    side: entry.side,
    index: entry.index,
  }));
}

/** Ports eines Bauteiltyps ohne Knotenbindung (für Tests/Diagnose). */
export function portSpecsForKind(kind: string | null | undefined): readonly LayoutPortSpec[] {
  return specsForKind(kind);
}

/**
 * Port-ID für eine Kante — `undefined`, wenn der Typ den Handle nicht kennt.
 * Der Aufrufer fällt dann auf die Knoten-ID zurück (Altbestand/Import).
 */
export function layoutPortForHandle(
  nodeId: string,
  kind: string | null | undefined,
  role: 'source' | 'target',
  handle: string | null | undefined
): string | undefined {
  if (!handle) return undefined;
  const known = specsForKind(kind).some((entry) => entry.role === role && entry.handle === handle);
  return known ? layoutPortId(nodeId, role, handle) : undefined;
}
