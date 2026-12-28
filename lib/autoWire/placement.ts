import type { Node } from '../domain/graph'; // ARCH-001
import { snapToGrid as snapCoordToGrid } from '../planner/grid';
import { ROUTING_TOKENS } from '../routing/tokens';
import { safeText } from '../safeText'; // AUDIT T1
import { compareLabels } from '../sortOrder';

/**
 * R-8 (Routing-Qualität, M11-2): AutoWire-Platzierung.
 *
 * Neue Knoten entstehen **in Flussrichtung** (Quelle → Verteilung →
 * Verbraucher) auf einem 16-px-Raster mit konsistenten Abständen —
 * dieselbe Rasterweite wie das Lane-System der Kabel
 * (`PARALLEL_LANE_SPREAD` in components/edges/utils/pathUtils.ts). Das
 * hält Kabellängen nah am Manhattan-Optimum (Metrik-Test:
 * `placement.test.ts`, ≤ 1,3 × Optimum, ≤ 2 Richtungswechsel je Kante
 * im freien Plan).
 *
 * `applyFlowLayout` ist ein kleiner, deterministischer Ersatzlayouter für
 * das optionale dagre-Auto-Layout direkt nach dem Verdrahten — ohne neue
 * Abhängigkeit: Schichtenierung nach längstem Pfad von den Wurzelknoten,
 * Spalten in Flussrichtung, Zeilen gestapelt. Nur automatisch erzeugte
 * Knoten werden verschoben; Nutzerplatzierungen bleiben unangetastet.
 */

/** Rasterweite in px — konsistent zum Kabel-Lane-System (16 px). */
export const AUTO_WIRE_GRID = 16;

/**
 * Vorgabe-Grundfläche eines Bauteils, wenn der Knoten (noch) nicht gemessen
 * ist — dieselben Maße, die das Routing als Hindernis-Box annimmt.
 *
 * ARCH-001: bewusst hier als Zahl statt als Import aus `components/` —
 * Domänencode darf nicht an der Renderschicht hängen.
 */
export const NODE_BOX_WIDTH = 192;
export const NODE_BOX_HEIGHT = 120;

/**
 * ROUTE-BUG-32: Mindestspalt zwischen zwei Bauteilen, deren Ports einander
 * gegenüberliegen.
 *
 * Eine Leitung verlässt den Port mit `stubMin` px Stub und braucht danach
 * `cableClearance` px Luft zum nächsten Bauteil. Ist der Spalt kleiner, sind
 * Stub und Freigabe geometrisch nicht gleichzeitig erfüllbar — der Router
 * muss dann eine Ausnahme machen (`tightMarginUsed`, I3). Gemessen im
 * Referenzplan complex: 60-px-Spalt, 56-px-Stub durch die Lane-Staffelung,
 * Lane-Punkt 4 px vor dem Nachbarbauteil.
 *
 * Der Router fängt den Fall inzwischen ab (ROUTE-BUG-31 kappt den Stub),
 * aber die Platzierung soll ihn gar nicht erst erzeugen.
 *
 * Zwei Lane-Raster kommen dazu, weil an einer Klemme meist mehr als eine
 * Leitung hängt: Das Bündel staffelt um `laneGrid` (R-7), zwei Leitungen
 * brauchen also `stubMin + 2·laneGrid` Stub plus Freigabe. Gemessen
 * (ROUTE-002 Teil 2b, ADR 0027): Mit nur EINEM Schritt (52 px) greift bei
 * jedem Zwei-Leitungs-Bündel die Stub-Kappung (`capStep`, ROUTE-BUG-31/34),
 * die Lanes sind dann nicht mehr ausdrückbar und laufen kollinear
 * übereinander — der ELK-Pfad hatte I2 = 5; mit zwei Schritten (68 px) ist er
 * bei I2 = 0 (Preis: rund 11 % längere Kabel im ELK-Pfad, keine Änderung am
 * Fest-Raster-Pfad). Größer als zwei Schritte ist die Forderung bewusst
 * nicht — die Bündelgröße ist offen, und ab der dritten Lane degradiert der
 * Router kontrolliert (Rang-Treppe in der Kappung, ROUTE-BUG-34) statt dass
 * die Platzierung Bauteile beliebig auseinanderschiebt.
 */
export const PORT_FACING_CLEARANCE = ROUTING_TOKENS.portFacingClearance;

/** Spaltenabstand in Flussrichtung (192 px Node + 96 px Korridor). */
export const FLOW_COLUMN_SPACING = NODE_BOX_WIDTH + 96;

/** Zeilenabstand innerhalb einer Schicht (120 px Node + 72 px Korridor —
 *  zwei Kabel mit je 12 px Freigabe haben darin Platz, siehe R-10). */
export const FLOW_ROW_SPACING = NODE_BOX_HEIGHT + 72;

export const snapToGrid = (value: number): number => snapCoordToGrid(value, AUTO_WIRE_GRID);

export const snapPosition = (position: { x: number; y: number }): { x: number; y: number } => ({
  x: snapToGrid(position.x),
  y: snapToGrid(position.y),
});

/**
 * Absolute Position eines relativ zur Batterie platzierten Knotens,
 * aufs 16-px-Raster gerastet (die Batterie selbst kann beim Import
 * außerhalb des Rasters liegen — das Raster beginnt am Ursprung).
 */
export function relativeGridPosition(
  origin: Node,
  offsetX: number,
  offsetY: number
): { x: number; y: number } {
  return snapPosition({
    x: (origin.position?.x ?? 0) + offsetX,
    y: (origin.position?.y ?? 0) + offsetY,
  });
}

type FlowEdge = { source: string; target: string };

type Box = { x: number; y: number; width: number; height: number };

/**
 * Grundfläche eines Knotens an seiner aktuellen Position.
 *
 * Gemessene Werte haben Vorrang (React Flow trägt sie nach dem Mount ein);
 * ohne Messung gilt die Vorgabe-Grundfläche.
 */
function boxAt(node: Node, x: number, y: number): Box {
  return {
    x,
    y,
    width: node.width ?? node.measured?.width ?? NODE_BOX_WIDTH,
    height: node.height ?? node.measured?.height ?? NODE_BOX_HEIGHT,
  };
}

/**
 * Mindestluft zwischen zwei Bauteilen an gegenüberliegenden Ports.
 *
 * Reine Überlappungsfreiheit genügt nicht. Zwei bündig aneinander stehende
 * Bauteile lassen keinen Platz für die Leitung, die zwischen ihnen
 * hindurchmuss — die Route rückt dann bis auf wenige Pixel an die Box heran
 * und verletzt `cableClearance` (I3), statt in ein Bauteil zu laufen (I1).
 * Ohne diesen Puffer verschiebt sich das Problem nur von I1 nach I3
 * (gemessen: I1 72 → 2, dafür I3 13 → 20).
 *
 * Der Wert ist der kleinste, der die Kabelgeometrie auch bei beliebiger
 * Planposition trägt: Ein Kabel verlässt den Port mit `stubMin` (24) Stub und
 * staffelt sich bei mehreren Leitungen um je `laneGrid` (16); steht das
 * Nachbarbauteil näher, ist der Stub nicht mehr ausdrückbar und der Router
 * weicht auf den Notfallpfad aus (I1 durch das Bauteil).
 *
 * Gemessen am 2026-09-28 über die 7×7-Versatzmatrix der sechs Referenzpläne
 * (`npm run routing:audit -- --shifts`, 294 Läufe):
 *
 *   · 2×`cableClearance` (24 px): 51 Läufe hart verletzt (I1 30, I2 53, I3 44,
 *     20 Notfallpfade)
 *   · 36 px: 0 Notfallpfade, 0× I1 — aber noch 32 Läufe mit I2
 *   · 40 px (`stubMin` + `laneGrid`): 10 Läufe, 12× I2, sonst 0 — und die
 *     eingefrorene Referenzkonfiguration bleibt unverändert
 *   · ab 44 px verschieben sich die Referenzpläne selbst (Kreuzungs- und
 *     Kabellängen-Ratchet in `routing:audit` schlagen an) — der Preis wäre
 *     eine neue Konfiguration, kein besserer Router
 *
 * Deshalb bleibt es bei der Token-Ableitung unten, nicht bei einem runden
 * Wunschwert (ADR 0017: eingefrorene Konfiguration, keine stillen Umzüge).
 */
const NODE_MIN_GAP = ROUTING_TOKENS.stubMin + ROUTING_TOKENS.laneGrid;

/**
 * Bezugspunkt des Auto-Rasters: linke obere Ecke des BESTEHENDEN Plans.
 *
 * Ohne ihn lag das Raster im Ursprung (0,0) und die automatisch erzeugten
 * Bauteile standen dort, egal wo der Plan des Nutzers lag — die Kabel folgten
 * der Platzierung quer über die Karte (Nutzer-Messung am eigenen Plan:
 * 12.512 px statt 704 px auf derselben Anlage, Faktor 17,7).
 *
 * Gerundet wird auf das GLOBALE Spalten-/Zeilenraster
 * (`FLOW_COLUMN_SPACING`/`FLOW_ROW_SPACING`), nicht auf den Plan: So bleibt
 * die Rasterlage unabhängig von der Planposition (Determinismus, ADR 0010),
 * und ein Plan nahe am Ursprung behält exakt die bisherige Platzierung —
 * gemessen über die sechs Referenzpläne: 30.269 px Kabelweg wie zuvor, aber
 * 29.789 px statt 88.693 px, wenn derselbe Plan bei (1200, 800) steht.
 *
 * Ohne nicht verschobene Bauteile (theoretischer Fall) bleibt (0,0).
 */
function flowAnchor(blocked: readonly Box[]): { x: number; y: number } {
  if (blocked.length === 0) return { x: 0, y: 0 };
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  for (const box of blocked) {
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
  }
  // Auf das GLOBALE Raster abgerundet, nicht auf den Plan gerundet: So bleibt
  // die Rasterlage der Spalten weltweit dieselbe (Determinismus, ADR 0010) —
  // und ein Plan, der wie die Referenzpläne nahe am Ursprung liegt, behält
  // exakt die bisherige Platzierung.
  return {
    x: Math.floor(minX / FLOW_COLUMN_SPACING) * FLOW_COLUMN_SPACING,
    y: Math.floor(minY / FLOW_ROW_SPACING) * FLOW_ROW_SPACING,
  };
}

/** Flächenüberdeckung inklusive der geforderten Mindestluft. */
function boxesOverlap(a: Box, b: Box, gap = NODE_MIN_GAP): boolean {
  return (
    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > -gap &&
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > -gap
  );
}

/**
 * Optionales Auto-Layout nach dem Verdrahten (dagre-Ersatz, rein und
 * deterministisch): Schicht = kürzester Abstand von den Wurzelknoten (ohne
 * eingehende Kante), x = Bezugspunkt + Schicht × FLOW_COLUMN_SPACING,
 * y = Zeilenindex × FLOW_ROW_SPACING innerhalb der Schicht (sortiert nach
 * ID). Nur Knoten in `movableIds` werden verändert — alle anderen bleiben,
 * wo sie sind.
 *
 * **Bezugspunkt ist der bestehende Plan** (`flowAnchor`): die linke obere
 * Ecke der nicht verschobenen Bauteile. Vorher rechnete das Raster vom
 * Canvas-Ursprung — wo die Nutzerbauteile standen, war egal. Ein Plan bei
 * (1200, 800) bekam seine Schienen, Sicherungskasten und Shunt damit am
 * Ursprung, also bis zu ~1,5 k px von der Batterie entfernt; die Kabel
 * folgten der Platzierung (gemessen: 12.512 px statt 704 px auf demselben
 * Plan, Reporting 2026-09-27). Verschoben wird weiterhin nur, was AutoWire
 * selbst erzeugt hat.
 *
 * Eingabe wird nicht verändert; die Rückgabe enthält dieselben Node-
 * Objekte mit aktualisierten `position`-Werten (Auftraggeber reicht
 * Kopien herein — performAutoWiring arbeitet ohnehin auf Kopien).
 */
export function applyFlowLayout(nodes: Node[], edges: FlowEdge[], movableIds: Set<string>): Node[] {
  if (movableIds.size === 0 || nodes.length === 0) return nodes;

  const outgoing = new Map<string, Set<string>>();
  const incomingCount = new Map<string, number>();
  for (const node of nodes) {
    incomingCount.set(node.id, 0);
  }
  for (const edge of edges) {
    if (!incomingCount.has(edge.source) || !incomingCount.has(edge.target)) continue;
    if (!outgoing.has(edge.source)) outgoing.set(edge.source, new Set());
    const targets = outgoing.get(edge.source)!;
    if (targets.has(edge.target)) continue; // Mehrfachkanten einmal zählen
    targets.add(edge.target);
    incomingCount.set(edge.target, (incomingCount.get(edge.target) ?? 0) + 1);
  }

  // Schichtenierung: BFS-Abstand von den Wurzeln (Visit-Guard — terminiert
  // auch auf Kabelzyklen; eine längste-Pfad-Relaxation würde dort endlos
  // wachsen. Der kürzeste Abstand genügt der Spaltenordnung).
  const layer = new Map<string, number>();
  const queue: string[] = [];
  const visited = new Set<string>();
  for (const node of nodes) {
    if ((incomingCount.get(node.id) ?? 0) === 0) {
      layer.set(node.id, 0);
      visited.add(node.id);
      queue.push(node.id);
    }
  }
  const nodeTypeById = new Map(nodes.map((n) => [n.id, n.type]));
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const firstIncoming = new Map<string, string>();
  for (const edge of edges) {
    if (!firstIncoming.has(edge.target) && nodeById.has(edge.source)) {
      firstIncoming.set(edge.target, edge.source);
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head]!;
    const next = layer.get(id) ?? 0;
    for (const target of outgoing.get(id) ?? []) {
      const step = nodeTypeById.get(target) === 'mainSwitch' ? 0 : 1;
      const candidateLayer = next + step;
      const existingLayer = layer.get(target);
      if (existingLayer !== undefined && existingLayer <= candidateLayer) continue;
      visited.add(target);
      layer.set(target, candidateLayer);
      queue.push(target);
    }
  }

  // Verschiebbare Knoten je Schicht sammeln (deterministisch nach ID).
  const byLayer = new Map<number, Node[]>();
  for (const node of nodes) {
    if (!movableIds.has(node.id)) continue;
    const l = layer.get(node.id) ?? 0;
    const bucket = byLayer.get(l) ?? [];
    bucket.push(node);
    byLayer.set(l, bucket);
  }

  const polarityBand = (node: Node): string => {
    if (node.type === 'mainSwitch' || node.type === 'fuse') return '0';
    if (node.type === 'busbar') {
      const role = safeText(node.data?.role);
      if (role === 'positive') return '0';
      if (role === 'negative') return '2';
    }
    if (node.type === 'shunt') return '2';
    return '1';
  };

  const sortKey = (node: Node): string => {
    const data = node.data ?? {};
    // Polaritätsband hält Plus-Zweig oben und Minus-Zweig unten (verhindert
    // X-Kreuzungen zwischen Plus-Schiene und Minus-Schiene in derselben Schicht).
    // label+type bleibt der semantische Sortierschlüssel; die deterministische
    // AutoWire-ID bleibt nur der letzte Tie-Breaker.
    // safeText statt String(): ein Objekt-Label würde den Sortierschlüssel
    // zu '[object Object]' machen — und damit zwei verschiedene Bauteile
    // gleich aussehen lassen (Determinismus, AGENTS.md §3.6).
    return `${polarityBand(node)}\u0000${safeText(data.label)}\u0000${node.type}\u0000${node.id}`;
  };

  /**
   * Belegte Flächen: alle Knoten, die NICHT verschoben werden dürfen, an
   * ihrer Ist-Position.
   *
   * Warum das nötig ist: Bis 2026-09-07 rasterte diese Funktion die neuen
   * Knoten auf ein eigenes Gitter und ignorierte dabei, wo die Nutzerknoten
   * stehen. Da Nutzerpositionen beliebig sind, landete regelmäßig ein
   * automatisch erzeugtes Bauteil MITTEN IN einem vorhandenen — gemessen auf
   * den sechs Golden-Master-Plänen: in jedem einzelnen Plan mindestens ein
   * überlappendes Paar, im Extremfall 100 × 88 px Überdeckung bei 192 × 120
   * px Grundfläche (über 50 % Fläche).
   *
   * Die Folge traf das Routing, nicht das Layout: Liegt der Anschlusspunkt
   * eines Bauteils in der Box eines anderen, gibt es keinen kollisionsfreien
   * Weg mehr — der A*-Start liegt bereits im Hindernis. Von den 72 gemessenen
   * edge×node-Verletzungen der Final-Invariante (ADR 0015) hatten 41 genau
   * diese Ursache. Kein Kostenmodell und keine Nachbearbeitung kann das
   * heilen; es muss beim Platzieren verhindert werden.
   */
  const blocked: Box[] = [];
  for (const node of nodes) {
    if (movableIds.has(node.id)) continue;
    blocked.push(boxAt(node, node.position?.x ?? 0, node.position?.y ?? 0));
  }

  // Spalten in aufsteigender Schichtnummer: Die Belegung wächst über die
  // Spalten hinweg mit, deshalb muss die Reihenfolge festliegen (ADR 0010).
  const layers = [...byLayer.keys()].sort((a, b) => a - b);
  const anchor = flowAnchor(blocked);
  for (const l of layers) {
    const bucket = byLayer.get(l)!;
    bucket.sort((a, b) => compareLabels(sortKey(a), sortKey(b)));
    // Obergrenze gegen Endlossuche in pathologischen Plänen: Selbst wenn
    // jede Zeile belegt wäre, ist nach so vielen Schritten Platz.
    const maxRow = nodes.length * 2 + bucket.length + 8;
    let row = 0;
    for (const node of bucket) {
      const x = snapToGrid(anchor.x + l * FLOW_COLUMN_SPACING);
      if (node.type === 'mainSwitch') {
        const srcId = firstIncoming.get(node.id);
        const srcNode = srcId ? nodeById.get(srcId) : undefined;
        if (srcNode) {
          const srcY = srcNode.position?.y ?? 0;
          const snappedSrcY = snapToGrid(srcY);
          // Wenn srcY nicht auf dem 16-px-Raster liegt, erzeugt das Rasten in
          // derselben Zeile einen 1–8-px-Versatz (< laneGrid = 16 px ⇒ I6).
          // Eine Rasterstufe weiter in Rundungsrichtung ergibt 17–24 px (≥ 16 px).
          const sameRowY =
            snappedSrcY === srcY
              ? snappedSrcY
              : snappedSrcY + (snappedSrcY > srcY ? AUTO_WIRE_GRID : -AUTO_WIRE_GRID);
          let step = 0;
          let candidate = boxAt(node, x, snapToGrid(srcY - FLOW_ROW_SPACING));
          while (step < maxRow && blocked.some((other) => boxesOverlap(candidate, other))) {
            const candidateY = step === 0 ? sameRowY : snapToGrid(srcY + step * FLOW_ROW_SPACING);
            candidate = boxAt(node, x, candidateY);
            step++;
          }
          node.position = { x: candidate.x, y: candidate.y };
          blocked.push(candidate);
          continue;
        }
      }
      let candidate = boxAt(node, x, snapToGrid(anchor.y + row * FLOW_ROW_SPACING));
      while (row < maxRow && blocked.some((other) => boxesOverlap(candidate, other))) {
        row++;
        candidate = boxAt(node, x, snapToGrid(anchor.y + row * FLOW_ROW_SPACING));
      }
      node.position = { x: candidate.x, y: candidate.y };
      blocked.push(candidate);
      row++;
    }
  }
  return nodes;
}
