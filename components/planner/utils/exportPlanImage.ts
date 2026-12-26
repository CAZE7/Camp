import { getNodesBounds, getViewportForBounds, type Node } from '@xyflow/react';

import { SYSTEM_VOLTAGES } from '@/lib/cableSizing';
import { SITE_HOST } from '@/lib/site';
import { formatSlashVoltageList } from '@/lib/voltageFormat';

/**
 * Bild-Export des Plans (`Datei → Plan als Bild exportieren`).
 *
 * Ausgelagert aus der Chrome-Leiste, weil die Funktion nichts über Menüs weiß:
 * Sie liest den DOM-Canvas, rechnet die Bounds und meldet Ergebnis oder Grund.
 * Die Meldungstexte sind Teil der Oberfläche (der Nutzer sieht sie), die Klasse
 * des Fehlers bleibt im Text erhalten (AUDIT M6-4: statt `console.error`).
 */
export type ExportResult = { type: 'success' | 'error' | 'info'; message: string };

type PlanExportFormat = 'png' | 'svg';

/**
 * Wasserzeichen des Foren-Exports. Jedes Bild, das ein Nutzer zur Kontrolle
 * seines Schaltplans in Forum oder Gruppe lädt, nennt die Quelle — dezent
 * unten rechts, ohne den Plan zu überdecken.
 */
export const PLAN_WATERMARK_TEXT = `Erstellt mit ${SITE_HOST}`;
export const PLAN_WATERMARK_SUBTEXT = `Kostenloser ${formatSlashVoltageList(SYSTEM_VOLTAGES)} Online-Planer`;

/** Badge-Geometrie in Fluss-Koordinaten (unten rechts in den Plan-Bounds). */
export function watermarkBadgeLayout(bounds: { x: number; y: number; width: number; height: number }): {
  left: number;
  top: number;
  width: number;
} {
  const width = 340;
  return { left: bounds.x + bounds.width - width, top: bounds.y + bounds.height - 52, width };
}

/**
 * Baut das Badge als DOM-Knoten in die Zeichenfläche ein (nur für die Dauer
 * der Aufnahme) und liefert das Aufräumen. Als DOM statt als Nachzeichnen auf
 * ein Canvas: `html-to-image` übernimmt den Knoten exakt wie Bauteile und
 * Leitungen, und der Export bleibt ohne Canvas-Taint-Grenzen testbar.
 */
function mountWatermark(
  target: HTMLElement,
  bounds: { x: number; y: number; width: number; height: number }
) {
  const layout = watermarkBadgeLayout(bounds);
  const badge = document.createElement('div');
  badge.setAttribute('data-plan-watermark', 'true');
  badge.textContent = `${PLAN_WATERMARK_TEXT} – ${PLAN_WATERMARK_SUBTEXT}`;
  Object.assign(badge.style, {
    position: 'absolute',
    left: `${layout.left}px`,
    top: `${layout.top}px`,
    width: `${layout.width}px`,
    padding: '8px 10px',
    // Farben nur als Token-Verweise: Farbwerte gehören ausschließlich in
    // app/globals.css (Wächter lib/designTokens.test.ts).
    background: 'var(--surface-panel)',
    border: '1px solid var(--border)',
    color: 'var(--foreground)',
    opacity: '0.95',
    font: '600 13px system-ui, sans-serif',
    lineHeight: '1.35',
    textAlign: 'right',
    pointerEvents: 'none',
    zIndex: '9999',
  } satisfies Partial<CSSStyleDeclaration>);
  target.appendChild(badge);
  return () => badge.remove();
}

export async function exportPlanImage(format: PlanExportFormat = 'png'): Promise<ExportResult> {
  const [htmlToImage, { usePlannerStore }] = await Promise.all([
    import('html-to-image'),
    import('../../../store/usePlannerStore'),
  ]);
  const state = usePlannerStore.getState();
  const nodes: Node[] =
    state.viewMode === 'water' ? (state.waterNodes as unknown as Node[]) : (state.nodes as unknown as Node[]);

  // QA B-17: Auswahl-Rahmen gehören nicht ins Bild. Auswahl vor dem Rendern
  // lösen und danach wiederherstellen.
  const previousSelection = {
    nodeIds: state.nodes.filter((n) => n.selected).map((n) => n.id),
    edgeIds: state.edges.filter((e) => e.selected).map((e) => e.id),
  };
  const clearedSelection = previousSelection.nodeIds.length > 0 || previousSelection.edgeIds.length > 0;
  if (clearedSelection) {
    usePlannerStore.setState((s) => ({
      nodes: s.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)),
      edges: s.edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
      selectedNodes: [],
      selectedEdges: [],
    }));
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }
  const renderer = format === 'svg' ? htmlToImage.toSvg : htmlToImage.toPng;
  try {
    return await renderAndDownload(renderer, nodes, format);
  } finally {
    if (clearedSelection) {
      usePlannerStore.setState((s) => {
        const nodes = s.nodes.map((n) =>
          previousSelection.nodeIds.includes(n.id) ? { ...n, selected: true } : n
        );
        const edges = s.edges.map((e) =>
          previousSelection.edgeIds.includes(e.id) ? { ...e, selected: true } : e
        );
        return {
          nodes,
          edges,
          selectedNodes: nodes.filter((n) => n.selected),
          selectedEdges: edges.filter((e) => e.selected),
        };
      });
    }
  }
}

/** Ergebnis einer Plan-Aufnahme ohne Download (AUD-004: Bericht bettet es ein). */
export type PlanCapture = {
  dataUrl: string;
  width: number;
  height: number;
  /**
   * Welches Gewerk das Bild zeigt. Der Bericht muss das benennen: Die
   * Verifikation prüft immer die Elektrik, das Bild folgt dem Ansichtsmodus.
   */
  viewMode: 'electric' | 'water';
  /**
   * Identität der Darstellung zum Zeitpunkt des Store-Lesezugriffs. Der
   * Aufrufer vergleicht sie mit dem Stand vor und nach der Aufnahme — nur so
   * ist das Fenster zwischen Vorprüfung und fertigem Bild geschlossen.
   */
  identity: string;
};

/**
 * Nimmt die Zeichenfläche als PNG-Data-URL auf — OHNE Wasserzeichen.
 *
 * AUD-004: Der Druckbericht braucht denselben Schaltplan wie der Bild-Export.
 * Statt eine zweite Renderstrecke zu bauen, nutzen beide diese Funktion. Das
 * Foren-Wasserzeichen gehört nur in den geteilten Bild-Export, nicht in ein
 * Übergabedokument an eine Werkstatt.
 *
 * Die Auswahl wird vor dem Rendern aufgelöst (QA B-17) — sonst hinge das Bild
 * davon ab, was der Nutzer gerade angeklickt hat, und wäre nicht reproduzierbar.
 * Das gilt für beide Gewerke, nicht nur für die Elektrik.
 */
export async function capturePlanImage(options?: { watermark?: boolean }): Promise<PlanCapture> {
  const { toPng } = await import('html-to-image');
  const { usePlannerStore } = await import('../../../store/usePlannerStore');
  const { planCaptureIdentity } = await import('./planCaptureIdentity');
  const state = usePlannerStore.getState();
  const viewMode = state.viewMode === 'water' ? 'water' : 'electric';
  const identity = planCaptureIdentity(state);
  const nodes: Node[] =
    viewMode === 'water' ? (state.waterNodes as unknown as Node[]) : (state.nodes as unknown as Node[]);

  const selectedNodeIds = state.nodes.filter((n) => n.selected).map((n) => n.id);
  const selectedEdgeIds = state.edges.filter((e) => e.selected).map((e) => e.id);
  const selectedWaterNodeIds = state.waterNodes.filter((n) => n.selected).map((n) => n.id);
  const selectedWaterEdgeIds = state.waterEdges.filter((e) => e.selected).map((e) => e.id);
  const hadSelection =
    selectedNodeIds.length +
      selectedEdgeIds.length +
      selectedWaterNodeIds.length +
      selectedWaterEdgeIds.length >
    0;

  if (hadSelection) {
    usePlannerStore.setState((s) => ({
      nodes: s.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)),
      edges: s.edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
      waterNodes: s.waterNodes.map((n) => (n.selected ? { ...n, selected: false } : n)),
      waterEdges: s.waterEdges.map((e) => (e.selected ? { ...e, selected: false } : e)),
      selectedNodes: [],
      selectedEdges: [],
    }));
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }

  try {
    const image = await renderToDataUrl(toPng, nodes, options?.watermark ?? false);
    return { ...image, viewMode, identity };
  } finally {
    if (hadSelection) {
      usePlannerStore.setState((s) => ({
        nodes: s.nodes.map((n) => (selectedNodeIds.includes(n.id) ? { ...n, selected: true } : n)),
        edges: s.edges.map((e) => (selectedEdgeIds.includes(e.id) ? { ...e, selected: true } : e)),
        waterNodes: s.waterNodes.map((n) =>
          selectedWaterNodeIds.includes(n.id) ? { ...n, selected: true } : n
        ),
        waterEdges: s.waterEdges.map((e) =>
          selectedWaterEdgeIds.includes(e.id) ? { ...e, selected: true } : e
        ),
        selectedNodes: s.nodes.filter((n) => selectedNodeIds.includes(n.id)),
        selectedEdges: s.edges.filter((e) => selectedEdgeIds.includes(e.id)),
      }));
    }
  }
}

/** Reine Bildausgabe — ohne Planstand-Zuordnung. Die ergänzt der Aufrufer. */
type RenderedImage = { dataUrl: string; width: number; height: number };

async function renderToDataUrl(
  renderer: typeof import('html-to-image').toPng,
  nodes: Node[],
  watermark: boolean,
  format: PlanExportFormat = 'png'
): Promise<RenderedImage> {
  const reactFlowWrapper = document.querySelector('.react-flow') as HTMLElement | null;
  if (!reactFlowWrapper) throw new Error('Planfläche nicht gefunden');
  const styles = getComputedStyle(document.documentElement);
  const paper =
    styles.getPropertyValue('--surface-canvas').trim() || styles.getPropertyValue('--paper').trim();
  const viewport = reactFlowWrapper.querySelector<HTMLElement>('.react-flow__viewport');
  const bounds =
    nodes.length > 0
      ? getNodesBounds(nodes)
      : { x: 0, y: 0, width: reactFlowWrapper.clientWidth, height: reactFlowWrapper.clientHeight };
  const imageWidth = Math.max(640, Math.ceil(bounds.width + 160));
  const imageHeight = Math.max(480, Math.ceil(bounds.height + 160));
  const transform = getViewportForBounds(bounds, imageWidth, imageHeight, 0.5, 2, 0.12);
  const removeWatermark = watermark ? mountWatermark(viewport || reactFlowWrapper, bounds) : () => {};
  reactFlowWrapper.classList.add('planner-exporting');
  await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  try {
    const dataUrl = await renderer(viewport || reactFlowWrapper, {
      backgroundColor: paper,
      ...(format === 'png' ? { pixelRatio: 2 } : {}),
      cacheBust: true,
      width: imageWidth,
      height: imageHeight,
      style: viewport
        ? {
            width: `${imageWidth}px`,
            height: `${imageHeight}px`,
            transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.zoom})`,
          }
        : undefined,
      filter: (node) =>
        !(
          node?.classList?.contains('react-flow__panel') ||
          node?.classList?.contains('react-flow__controls') ||
          node?.classList?.contains('react-flow__minimap')
        ),
    });
    return { dataUrl, width: imageWidth, height: imageHeight };
  } finally {
    reactFlowWrapper.classList.remove('planner-exporting');
    removeWatermark();
  }
}

async function renderAndDownload(
  renderer: typeof import('html-to-image').toPng,
  nodes: Node[],
  format: PlanExportFormat = 'png'
): Promise<ExportResult> {
  if (nodes.length === 0) {
    return {
      type: 'error',
      message: 'Nichts zu exportieren — platziere zuerst Komponenten.',
    };
  }
  try {
    const { dataUrl } = await renderToDataUrl(renderer, nodes, true, format);
    const link = document.createElement('a');
    link.download = format === 'svg' ? '12v-planer-schaltplan.svg' : '12v-planer-schaltplan.png';
    link.href = dataUrl;
    link.click();
    return {
      type: 'success',
      message:
        format === 'svg'
          ? 'Vektorgrafik (SVG) mit Wasserzeichen exportiert — verlustfrei skalierbar zum Drucken und Zoomen.'
          : 'Bild mit Wasserzeichen exportiert — bereit zum Posten im Forum oder in der Gruppe.',
    };
  } catch (error) {
    document.querySelector('.react-flow.planner-exporting')?.classList.remove('planner-exporting');
    const exportLabel = format === 'svg' ? 'SVG-Export' : 'Bild-Export';
    const message =
      nodes.length === 0
        ? 'Nichts zu exportieren — platziere zuerst Komponenten.'
        : error instanceof Error && error.name === 'SecurityError'
          ? 'Export blockiert: Der Plan enthält externe Inhalte.'
          : `${exportLabel} fehlgeschlagen${
              error instanceof Error && error.name ? ` (${error.name})` : ''
            }. Passe die Ansicht an und versuche es erneut.`;
    return { type: 'error', message };
  }
}
