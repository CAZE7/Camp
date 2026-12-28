import { getNodesBounds, getViewportForBounds, type Edge, type Node } from '@xyflow/react';

import { SYSTEM_VOLTAGES } from '@/lib/cableSizing';
import { PLANNER_TEMPLATES } from '@/lib/planner/templateCatalog';
import { SITE_HOST } from '@/lib/site';
import { formatSlashVoltageList } from '@/lib/voltageFormat';
import { DEFAULT_INITIAL_PROJECT_TITLE, DEFAULT_NEW_PROJECT_TITLE } from '@/store/projectLibraryDb';
import { getDisplaySystemVoltage } from './systemVoltageLabel';

/**
 * Bild-Export des Plans (`Datei → Plan als Bild exportieren`).
 *
 * Ausgelagert aus der Chrome-Leiste, weil die Funktion nichts über Menüs weiß:
 * Sie liest den DOM-Canvas, rechnet die Bounds und meldet Ergebnis oder Grund.
 * Die Meldungstexte sind Teil der Oberfläche (der Nutzer sieht sie), die Klasse
 * des Fehlers bleibt im Text erhalten (AUDIT M6-4: statt `console.error`).
 */
export type ExportResult = { type: 'success' | 'error' | 'info'; message: string };

export type PlanExportFormat = 'png' | 'svg' | 'pinterest';

/** Verbindliche Pinterest-Hochformat-Abmessungen (2:3, DACH-Playbook §5). */
export const PINTEREST_PIN_WIDTH = 1000;
export const PINTEREST_PIN_HEIGHT = 1500;
export const PINTEREST_PIN_FILENAME = '12v-planer-pinterest-pin.png';

export type PinterestSummaryItem = {
  label: string;
  value: string;
};

/**
 * Wasserzeichen des Foren-Exports. Jedes Bild, das ein Nutzer zur Kontrolle
 * seines Schaltplans in Forum oder Gruppe lädt, nennt die Quelle — dezent
 * unten rechts, ohne den Plan zu überdecken.
 */
export const PLAN_WATERMARK_TEXT = `Erstellt mit ${SITE_HOST}`;
export const PLAN_WATERMARK_SUBTEXT = `Kostenloser ${formatSlashVoltageList(SYSTEM_VOLTAGES)} Online-Planer`;

const GENERIC_PROJECT_TITLES = new Set([DEFAULT_INITIAL_PROJECT_TITLE, DEFAULT_NEW_PROJECT_TITLE]);

/**
 * Bestimmt den Kartentitel für den 2:3-Pinterest-Pin:
 * 1. Benutzerdefinierter Projekttitel (sofern nicht Standard-Platzhalter),
 * 2. Name der aktiven Vorlage aus `PLANNER_TEMPLATES`,
 * 3. Klarer deutscher Fallback nach Gewerk und Systemspannung.
 */
export function resolvePinterestPlanTitle(params: {
  projectTitle?: string | null;
  activeTemplateId?: string | null;
  viewMode: 'electric' | 'water';
  voltageV: number;
}): string {
  const customTitle = params.projectTitle?.trim();
  if (customTitle && !GENERIC_PROJECT_TITLES.has(customTitle)) {
    return customTitle;
  }
  if (params.viewMode === 'electric' && params.activeTemplateId) {
    const template = PLANNER_TEMPLATES.find((entry) => entry.id === params.activeTemplateId);
    if (template) return template.label;
  }
  return params.viewMode === 'water' ? 'Camper Wasserplan' : `${params.voltageV}V Camper-Schaltplan`;
}

function numericField(data: unknown, key: string): number {
  if (!data || typeof data !== 'object') return 0;
  const raw = (data as Record<string, unknown>)[key];
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 0;
}

function stringField(data: unknown, key: string): string {
  if (!data || typeof data !== 'object') return '';
  const raw = (data as Record<string, unknown>)[key];
  return typeof raw === 'string' ? raw.trim() : '';
}

/**
 * Erzeugt bis zu 4 kompakte deutschsprachige Kennzahlen-Karten für die
 * Bauteil-Übersichtsleiste des 1000×1500-Pinterest-Pins.
 */
export function buildPinterestSummaryItems(
  nodes: readonly Node[],
  edges: readonly Edge[],
  viewMode: 'electric' | 'water'
): PinterestSummaryItem[] {
  const realNodes = nodes.filter((node) => node.type !== 'backboneGroup');
  const items: PinterestSummaryItem[] = [];

  if (viewMode === 'water') {
    const freshTanks = realNodes.filter((n) => n.type === 'freshWaterTank');
    if (freshTanks.length > 0) {
      const totalL = freshTanks.reduce((sum, n) => sum + numericField(n.data, 'capacity'), 0);
      items.push({
        label: 'Frischwasser',
        value: totalL > 0 ? `${Math.round(totalL)} L` : `${freshTanks.length}× Tank`,
      });
    }
    const pumps = realNodes.filter((n) => n.type === 'waterPump');
    if (pumps.length > 0) {
      items.push({ label: 'Pumpe', value: `${pumps.length}× Pumpe` });
    }
    const grayTanks = realNodes.filter((n) => n.type === 'grayWaterTank');
    if (grayTanks.length > 0) {
      const totalL = grayTanks.reduce((sum, n) => sum + numericField(n.data, 'capacity'), 0);
      items.push({
        label: 'Grauwasser',
        value: totalL > 0 ? `${Math.round(totalL)} L` : `${grayTanks.length}× Tank`,
      });
    }
    const boilers = realNodes.filter((n) => n.type === 'waterBoiler' || n.type === 'boiler');
    if (boilers.length > 0 && items.length < 4) {
      items.push({ label: 'Boiler', value: `${boilers.length}× Boiler` });
    }
    if (items.length < 4) {
      items.push({
        label: 'Bauteile',
        value: `${realNodes.length} ${realNodes.length === 1 ? 'Bauteil' : 'Bauteile'}`,
      });
    }
    return items.slice(0, 4);
  }

  const houseBatteries = realNodes.filter(
    (n) => n.type === 'battery' && stringField(n.data, 'role') !== 'starter'
  );
  const powerstations = realNodes.filter((n) => n.type === 'powerstation');
  if (houseBatteries.length > 0) {
    const totalAh = houseBatteries.reduce((sum, n) => sum + numericField(n.data, 'capacity'), 0);
    const chemistry = houseBatteries.map((n) => stringField(n.data, 'chemistry')).find(Boolean) ?? '';
    items.push({
      label: 'Batterie',
      value:
        totalAh > 0
          ? chemistry
            ? `${Math.round(totalAh)} Ah ${chemistry}`
            : `${Math.round(totalAh)} Ah`
          : `${houseBatteries.length}× Batterie`,
    });
  } else if (powerstations.length > 0) {
    const totalWh = powerstations.reduce((sum, n) => sum + numericField(n.data, 'capacityWh'), 0);
    items.push({
      label: 'Powerstation',
      value: totalWh > 0 ? `${Math.round(totalWh)} Wh` : `${powerstations.length}× Gerät`,
    });
  }

  const solarNodes = realNodes.filter((n) => n.type === 'solar');
  if (solarNodes.length > 0) {
    const totalSolarW = solarNodes.reduce((sum, n) => {
      const watts = numericField(n.data, 'watts');
      if (watts > 0) return sum + watts;
      const vmp = numericField(n.data, 'vmp') || numericField(n.data, 'voltage');
      const amps = numericField(n.data, 'amps');
      return sum + vmp * amps;
    }, 0);
    items.push({
      label: 'Solar',
      value: totalSolarW > 0 ? `${Math.round(totalSolarW)} Wp` : `${solarNodes.length}× Modul`,
    });
  }

  const inverterNodes = realNodes.filter((n) => n.type === 'inverter');
  if (inverterNodes.length > 0) {
    const totalInverterW = inverterNodes.reduce(
      (sum, n) => sum + (numericField(n.data, 'continuousPower') || numericField(n.data, 'watts')),
      0
    );
    items.push({
      label: 'Wechselrichter',
      value: totalInverterW > 0 ? `${Math.round(totalInverterW)} W` : `${inverterNodes.length}× Gerät`,
    });
  }

  const fuseNodes = realNodes.filter((n) => n.type === 'fuse' || n.type === 'rcbo');
  const fusedEdgeCount = edges.filter((edge) => numericField(edge.data, 'fuseSize') > 0).length;
  const protectionCount = fusedEdgeCount > 0 ? fusedEdgeCount : fuseNodes.length;
  if (protectionCount > 0 && items.length < 4) {
    items.push({
      label: 'Sicherungen',
      value: `${protectionCount} Stück`,
    });
  }

  if (items.length < 4) {
    const dcdcNodes = realNodes.filter((n) => n.type === 'dcdc');
    if (dcdcNodes.length > 0) {
      const totalAmps = dcdcNodes.reduce((sum, n) => sum + numericField(n.data, 'amps'), 0);
      items.push({
        label: 'Ladebooster',
        value: totalAmps > 0 ? `${Math.round(totalAmps)} A` : `${dcdcNodes.length}× Booster`,
      });
    }
  }

  if (items.length < 4) {
    items.push({
      label: 'Bauteile',
      value: `${realNodes.length} ${realNodes.length === 1 ? 'Bauteil' : 'Bauteile'}`,
    });
  }

  return items.slice(0, 4);
}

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

type PinterestCardContext = {
  title: string;
  badgeText: string;
  eyebrowText: string;
  summaryItems: PinterestSummaryItem[];
};

function mountPinterestPinCard(
  schematicDataUrl: string,
  context: PinterestCardContext
): {
  card: HTMLDivElement;
  image: HTMLImageElement;
  cleanup: () => void;
} {
  // Off-screen Host: hält die Karte außerhalb des sichtbaren Viewports,
  // während `card` selbst bei (0, 0) liegt — sonst kopiert `html-to-image`
  // `left: -99999px` in das `<foreignObject>` und rendert eine leere Fläche.
  const host = document.createElement('div');
  host.setAttribute('data-pinterest-pin-host', 'true');
  Object.assign(host.style, {
    position: 'fixed',
    left: '-99999px',
    top: '0',
    width: `${PINTEREST_PIN_WIDTH}px`,
    height: `${PINTEREST_PIN_HEIGHT}px`,
    overflow: 'hidden',
    pointerEvents: 'none',
  } satisfies Partial<CSSStyleDeclaration>);

  const card = document.createElement('div');
  card.setAttribute('data-pinterest-pin-card', 'true');
  Object.assign(card.style, {
    position: 'relative',
    width: `${PINTEREST_PIN_WIDTH}px`,
    height: `${PINTEREST_PIN_HEIGHT}px`,
    margin: '0',
    display: 'flex',
    flexDirection: 'column',
    boxSizing: 'border-box',
    overflow: 'hidden',
    // Farben ausschließlich als Design-Tokens aus app/globals.css (lib/designTokens.test.ts).
    background: 'var(--surface-canvas)',
    color: 'var(--text-high)',
    fontFamily: 'var(--font-sans)',
  } satisfies Partial<CSSStyleDeclaration>);

  // Band 1: Branded Header (Titel + Nennspannungs-Badge)
  const header = document.createElement('div');
  header.setAttribute('data-pinterest-header', 'true');
  Object.assign(header.style, {
    background: 'var(--chrome-surface)',
    color: 'var(--chrome-text-high)',
    borderBottom: '4px solid var(--oxide)',
    padding: '36px 44px 32px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '24px',
    flexShrink: '0',
  } satisfies Partial<CSSStyleDeclaration>);

  const headerText = document.createElement('div');
  Object.assign(headerText.style, {
    minWidth: '0',
    flex: '1',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  } satisfies Partial<CSSStyleDeclaration>);

  const eyebrow = document.createElement('div');
  eyebrow.textContent = context.eyebrowText;
  Object.assign(eyebrow.style, {
    fontSize: '18px',
    fontWeight: '700',
    letterSpacing: '0.08em',
    textTransform: 'uppercase',
    color: 'var(--chrome-accent)',
    lineHeight: '1.2',
  } satisfies Partial<CSSStyleDeclaration>);

  const titleEl = document.createElement('div');
  titleEl.setAttribute('data-pinterest-title', 'true');
  titleEl.textContent = context.title;
  Object.assign(titleEl.style, {
    fontFamily: 'var(--font-display)',
    fontSize: '42px',
    fontWeight: '700',
    lineHeight: '1.15',
    color: 'var(--chrome-text-high)',
    overflow: 'hidden',
    display: '-webkit-box',
    webkitLineClamp: '2',
    webkitBoxOrient: 'vertical',
  } satisfies Partial<CSSStyleDeclaration>);

  headerText.append(eyebrow, titleEl);

  const badge = document.createElement('div');
  badge.setAttribute('data-pinterest-voltage', 'true');
  badge.textContent = context.badgeText;
  Object.assign(badge.style, {
    flexShrink: '0',
    background: 'var(--oxide)',
    color: 'var(--on-signal)',
    borderRadius: 'var(--radius, 4px)',
    padding: '14px 24px',
    fontFamily: 'var(--font-mono)',
    fontSize: '34px',
    fontWeight: '700',
    lineHeight: '1',
    fontVariantNumeric: 'tabular-nums',
  } satisfies Partial<CSSStyleDeclaration>);

  header.append(headerText, badge);

  // Band 2: Eingepasster Schaltplan (Seitenverhältnis erhalten, zentriert, gepolstert)
  const diagramBand = document.createElement('div');
  diagramBand.setAttribute('data-pinterest-diagram', 'true');
  Object.assign(diagramBand.style, {
    flex: '1',
    minHeight: '0',
    padding: '28px 36px',
    background: 'var(--surface-panel)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxSizing: 'border-box',
  } satisfies Partial<CSSStyleDeclaration>);

  const diagramFrame = document.createElement('div');
  Object.assign(diagramFrame.style, {
    width: '100%',
    height: '100%',
    background: 'var(--surface-canvas)',
    border: '1px solid var(--rule)',
    borderRadius: 'var(--radius, 4px)',
    padding: '20px',
    boxSizing: 'border-box',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  } satisfies Partial<CSSStyleDeclaration>);

  const image = document.createElement('img');
  image.alt = context.title;
  image.src = schematicDataUrl;
  Object.assign(image.style, {
    maxWidth: '100%',
    maxHeight: '100%',
    width: 'auto',
    height: 'auto',
    objectFit: 'contain',
    display: 'block',
  } satisfies Partial<CSSStyleDeclaration>);

  diagramFrame.appendChild(image);
  diagramBand.appendChild(diagramFrame);

  // Band 3: Kompakte Bauteil-Übersichtsleiste
  const summaryBand = document.createElement('div');
  summaryBand.setAttribute('data-pinterest-summary', 'true');
  const columnCount = Math.max(1, context.summaryItems.length);
  Object.assign(summaryBand.style, {
    background: 'var(--surface-panel)',
    borderTop: '1px solid var(--rule)',
    borderBottom: '1px solid var(--rule)',
    padding: '24px 40px',
    display: 'grid',
    gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
    gap: '16px',
    flexShrink: '0',
    boxSizing: 'border-box',
  } satisfies Partial<CSSStyleDeclaration>);

  for (const item of context.summaryItems) {
    const tile = document.createElement('div');
    Object.assign(tile.style, {
      background: 'var(--surface-raised)',
      border: '1px solid var(--rule)',
      borderRadius: 'var(--radius, 4px)',
      padding: '16px 14px',
      display: 'flex',
      flexDirection: 'column',
      gap: '6px',
      minWidth: '0',
      boxSizing: 'border-box',
    } satisfies Partial<CSSStyleDeclaration>);

    const labelEl = document.createElement('div');
    labelEl.textContent = item.label;
    Object.assign(labelEl.style, {
      fontSize: '16px',
      fontWeight: '600',
      color: 'var(--text-med)',
      textTransform: 'uppercase',
      letterSpacing: '0.04em',
      lineHeight: '1.2',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
    } satisfies Partial<CSSStyleDeclaration>);

    const valueEl = document.createElement('div');
    valueEl.textContent = item.value;
    Object.assign(valueEl.style, {
      fontSize: '20px',
      fontWeight: '700',
      color: 'var(--text-high)',
      fontFamily: 'var(--font-sans)',
      fontVariantNumeric: 'tabular-nums',
      lineHeight: '1.2',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
    } satisfies Partial<CSSStyleDeclaration>);

    tile.append(labelEl, valueEl);
    summaryBand.appendChild(tile);
  }

  // Band 4: Fußzeile mit 12v-planer.de & deutschem Untertitel
  const footer = document.createElement('div');
  footer.setAttribute('data-pinterest-footer', 'true');
  Object.assign(footer.style, {
    background: 'var(--chrome-surface-deep, var(--chrome-surface))',
    color: 'var(--chrome-text-high)',
    padding: '26px 44px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '20px',
    flexShrink: '0',
    boxSizing: 'border-box',
  } satisfies Partial<CSSStyleDeclaration>);

  const hostEl = document.createElement('div');
  hostEl.textContent = SITE_HOST;
  Object.assign(hostEl.style, {
    fontFamily: 'var(--font-display)',
    fontSize: '30px',
    fontWeight: '700',
    color: 'var(--chrome-text-high)',
    lineHeight: '1.2',
    flexShrink: '0',
  } satisfies Partial<CSSStyleDeclaration>);

  const subtextEl = document.createElement('div');
  subtextEl.textContent = PLAN_WATERMARK_SUBTEXT;
  Object.assign(subtextEl.style, {
    fontSize: '21px',
    fontWeight: '500',
    color: 'var(--chrome-text-med)',
    lineHeight: '1.25',
    textAlign: 'right',
  } satisfies Partial<CSSStyleDeclaration>);

  footer.append(hostEl, subtextEl);
  card.append(header, diagramBand, summaryBand, footer);
  host.appendChild(card);
  document.body.appendChild(host);

  return { card, image, cleanup: () => host.remove() };
}

async function waitForImageReady(image: HTMLImageElement): Promise<void> {
  if (typeof image.decode === 'function') {
    await image.decode().catch(() => undefined);
  }
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

async function readActiveProjectTitle(): Promise<string | null> {
  try {
    const { selectActiveProjectTitle, useProjectLibraryStore } =
      await import('../../../store/useProjectLibraryStore');
    return selectActiveProjectTitle(useProjectLibraryStore.getState());
  } catch {
    return null;
  }
}

export async function exportPlanImage(format: PlanExportFormat = 'png'): Promise<ExportResult> {
  const [htmlToImage, { usePlannerStore }] = await Promise.all([
    import('html-to-image'),
    import('../../../store/usePlannerStore'),
  ]);
  const state = usePlannerStore.getState();
  const viewMode = state.viewMode === 'water' ? 'water' : 'electric';
  const nodes: Node[] =
    viewMode === 'water' ? (state.waterNodes as unknown as Node[]) : (state.nodes as unknown as Node[]);
  const edges: Edge[] =
    viewMode === 'water'
      ? ((state.waterEdges ?? []) as unknown as Edge[])
      : ((state.edges ?? []) as unknown as Edge[]);

  // QA B-17: Auswahl-Rahmen gehören nicht ins Bild. Auswahl vor dem Rendern
  // lösen und danach wiederherstellen.
  const previousSelection = {
    nodeIds: state.nodes.filter((n) => n.selected).map((n) => n.id),
    edgeIds: state.edges.filter((e) => e.selected).map((e) => e.id),
    waterNodeIds: (state.waterNodes ?? []).filter((n) => n.selected).map((n) => n.id),
    waterEdgeIds: (state.waterEdges ?? []).filter((e) => e.selected).map((e) => e.id),
  };
  const clearedSelection =
    previousSelection.nodeIds.length > 0 ||
    previousSelection.edgeIds.length > 0 ||
    previousSelection.waterNodeIds.length > 0 ||
    previousSelection.waterEdgeIds.length > 0;
  if (clearedSelection) {
    usePlannerStore.setState((s) => ({
      nodes: s.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)),
      edges: s.edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
      waterNodes: (s.waterNodes ?? []).map((n) => (n.selected ? { ...n, selected: false } : n)),
      waterEdges: (s.waterEdges ?? []).map((e) => (e.selected ? { ...e, selected: false } : e)),
      selectedNodes: [],
      selectedEdges: [],
    }));
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }
  const renderer = format === 'svg' ? htmlToImage.toSvg : htmlToImage.toPng;
  try {
    if (format === 'pinterest') {
      const projectTitle = await readActiveProjectTitle();
      const voltageV = viewMode === 'electric' ? getDisplaySystemVoltage(nodes) : 12;
      const context: PinterestCardContext = {
        title: resolvePinterestPlanTitle({
          projectTitle,
          activeTemplateId: state.activeTemplateId ?? null,
          viewMode,
          voltageV,
        }),
        badgeText: viewMode === 'water' ? 'Wasser' : `${voltageV} V`,
        eyebrowText:
          viewMode === 'water'
            ? `${SITE_HOST.toUpperCase()} · WASSERPLAN`
            : `${SITE_HOST.toUpperCase()} · SCHALTPLAN`,
        summaryItems: buildPinterestSummaryItems(nodes, edges, viewMode),
      };
      return await renderPinterestAndDownload(htmlToImage.toPng, nodes, context);
    }
    return await renderAndDownload(renderer, nodes, format);
  } finally {
    if (clearedSelection) {
      usePlannerStore.setState((s) => {
        const nextNodes = s.nodes.map((n) =>
          previousSelection.nodeIds.includes(n.id) ? { ...n, selected: true } : n
        );
        const nextEdges = s.edges.map((e) =>
          previousSelection.edgeIds.includes(e.id) ? { ...e, selected: true } : e
        );
        const nextWaterNodes = (s.waterNodes ?? []).map((n) =>
          previousSelection.waterNodeIds.includes(n.id) ? { ...n, selected: true } : n
        );
        const nextWaterEdges = (s.waterEdges ?? []).map((e) =>
          previousSelection.waterEdgeIds.includes(e.id) ? { ...e, selected: true } : e
        );
        return {
          nodes: nextNodes,
          edges: nextEdges,
          waterNodes: nextWaterNodes,
          waterEdges: nextWaterEdges,
          selectedNodes: nextNodes.filter((n) => n.selected),
          selectedEdges: nextEdges.filter((e) => e.selected),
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

function isNamedError(error: unknown, name: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === name
  );
}

function dataUrlToPngFile(dataUrl: string, filename: string): File | null {
  if (typeof File === 'undefined') return null;
  const commaIndex = dataUrl.indexOf(',');
  if (commaIndex === -1) return null;
  const header = dataUrl.slice(0, commaIndex);
  const payload = dataUrl.slice(commaIndex + 1);
  try {
    let bytes: Uint8Array<ArrayBuffer>;
    if (header.includes(';base64')) {
      const binary = atob(payload);
      bytes = new Uint8Array(new ArrayBuffer(binary.length));
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
    } else {
      const decoded = decodeURIComponent(payload);
      bytes = new Uint8Array(new ArrayBuffer(decoded.length));
      for (let i = 0; i < decoded.length; i += 1) {
        bytes[i] = decoded.charCodeAt(i);
      }
    }
    return new File([bytes], filename, { type: 'image/png' });
  } catch {
    return null;
  }
}

async function trySharePinterestPin(
  dataUrl: string,
  context: PinterestCardContext
): Promise<ExportResult | null> {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function'
  ) {
    return null;
  }
  const file = dataUrlToPngFile(dataUrl, PINTEREST_PIN_FILENAME);
  if (!file) return null;
  let canShareFile: boolean;
  try {
    canShareFile = navigator.canShare({ files: [file] });
  } catch {
    canShareFile = false;
  }
  if (!canShareFile) return null;

  const shareTitle = `${context.title} – Pinterest-Pin (${SITE_HOST})`;
  try {
    await navigator.share({
      files: [file],
      title: shareTitle,
      text: `${context.title} (${context.badgeText}) – erstellt mit ${SITE_HOST}`,
    });
    return {
      type: 'success',
      message: `Pinterest-Pin (${PINTEREST_PIN_WIDTH} × ${PINTEREST_PIN_HEIGHT} px, 2:3) über das Teilen-Menü übergeben.`,
    };
  } catch (error) {
    if (isNamedError(error, 'AbortError')) {
      return {
        type: 'info',
        message: 'Teilen des Pinterest-Pins abgebrochen.',
      };
    }
    if (isNamedError(error, 'NotAllowedError')) {
      return null;
    }
    throw error;
  }
}

async function renderPinterestAndDownload(
  toPng: typeof import('html-to-image').toPng,
  nodes: Node[],
  context: PinterestCardContext
): Promise<ExportResult> {
  if (nodes.length === 0) {
    return {
      type: 'error',
      message: 'Nichts zu exportieren — platziere zuerst Komponenten.',
    };
  }
  let cleanupCard = () => {};
  try {
    const schematic = await renderToDataUrl(toPng, nodes, false, 'png');
    const mounted = mountPinterestPinCard(schematic.dataUrl, context);
    cleanupCard = mounted.cleanup;
    await waitForImageReady(mounted.image);
    const styles = getComputedStyle(document.documentElement);
    const canvasBg =
      styles.getPropertyValue('--surface-canvas').trim() || styles.getPropertyValue('--paper').trim();
    const dataUrl = await toPng(mounted.card, {
      backgroundColor: canvasBg,
      pixelRatio: 1,
      cacheBust: true,
      width: PINTEREST_PIN_WIDTH,
      height: PINTEREST_PIN_HEIGHT,
      style: {
        position: 'static',
        left: '0',
        top: '0',
        margin: '0',
      },
    });
    const sharedResult = await trySharePinterestPin(dataUrl, context);
    if (sharedResult) return sharedResult;
    const link = document.createElement('a');
    link.download = PINTEREST_PIN_FILENAME;
    link.href = dataUrl;
    link.click();
    return {
      type: 'success',
      message: `Pinterest-Pin (${PINTEREST_PIN_WIDTH} × ${PINTEREST_PIN_HEIGHT} px, 2:3) exportiert — bereit zum Hochladen.`,
    };
  } catch (error) {
    document.querySelector('.react-flow.planner-exporting')?.classList.remove('planner-exporting');
    const message =
      nodes.length === 0
        ? 'Nichts zu exportieren — platziere zuerst Komponenten.'
        : error instanceof Error && error.name === 'SecurityError'
          ? 'Export blockiert: Der Plan enthält externe Inhalte.'
          : `Pinterest-Pin-Export fehlgeschlagen${
              error instanceof Error && error.name ? ` (${error.name})` : ''
            }. Passe die Ansicht an und versuche es erneut.`;
    return { type: 'error', message };
  } finally {
    cleanupCard();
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
