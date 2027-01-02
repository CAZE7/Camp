import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ELECTRIC_NODE_TYPES, WATER_NODE_TYPES } from '../../../lib/domain/connectionPolicy';
import {
  buildPinterestSummaryItems,
  exportPlanImage,
  PINTEREST_PIN_FILENAME,
  PINTEREST_PIN_HEIGHT,
  PINTEREST_PIN_WIDTH,
  PLAN_WATERMARK_SUBTEXT,
  PLAN_WATERMARK_TEXT,
  resolveExportLabelPositions,
  resolvePinterestPlanTitle,
  WATERMARK_STRIP_GAP,
  WATERMARK_STRIP_HEIGHT,
  watermarkBadgeLayout,
} from './exportPlanImage';
import { PINTEREST_ELECTRIC_SUMMARY_NODE_TYPES, PINTEREST_WATER_SUMMARY_NODE_TYPES } from './planSummary';

const toPngMock = vi.fn((..._args: unknown[]): Promise<string> => Promise.resolve(''));
const toSvgMock = vi.fn((..._args: unknown[]): Promise<string> => Promise.resolve(''));

vi.mock('html-to-image', () => ({
  toPng: (...args: unknown[]): Promise<string> => toPngMock(...args),
  toSvg: (...args: unknown[]): Promise<string> => toSvgMock(...args),
}));

const storeState: {
  viewMode: 'electric' | 'water';
  activeTemplateId?: string | null;
  nodes: Array<{
    id: string;
    type: string;
    position: { x: number; y: number };
    data: Record<string, unknown>;
  }>;
  edges: Array<{
    id: string;
    source: string;
    target: string;
    data?: Record<string, unknown>;
  }>;
  waterNodes: Array<{
    id: string;
    type: string;
    position: { x: number; y: number };
    data: Record<string, unknown>;
  }>;
  waterEdges: unknown[];
} = {
  viewMode: 'electric',
  activeTemplateId: null,
  nodes: [{ id: 'battery-1', type: 'battery', position: { x: 0, y: 0 }, data: {} }],
  edges: [],
  waterNodes: [],
  waterEdges: [],
};

vi.mock('../../../store/usePlannerStore', () => ({
  usePlannerStore: {
    getState: () => storeState,
  },
}));

function mountCanvasDom() {
  const wrapper = document.createElement('div');
  wrapper.className = 'react-flow';
  const viewport = document.createElement('div');
  viewport.className = 'react-flow__viewport';
  wrapper.appendChild(viewport);
  document.body.appendChild(wrapper);
  return { wrapper, viewport };
}

function spyAnchorDownloads(): string[] {
  const clicks: string[] = [];
  const originalCreateElement = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
    const element = originalCreateElement(tagName);
    if (tagName === 'a') {
      Object.defineProperty(element, 'click', {
        value: () => clicks.push((element as HTMLAnchorElement).download),
      });
    }
    return element;
  });
  return clicks;
}

describe('exportPlanImage — Foren-Export mit Wasserzeichen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    storeState.viewMode = 'electric';
    storeState.activeTemplateId = null;
    storeState.nodes = [{ id: 'battery-1', type: 'battery', position: { x: 0, y: 0 }, data: {} }];
    storeState.edges = [];
    storeState.waterNodes = [];
    storeState.waterEdges = [];
  });

  it('legt das Wasserzeichen in einen eigenen unteren Randstreifen unterhalb der Plan-Bounds', () => {
    const bounds = { x: 100, y: 50, width: 900, height: 600 };
    const layout = watermarkBadgeLayout(bounds);
    expect(layout).toEqual({
      left: 100,
      top: bounds.y + bounds.height + WATERMARK_STRIP_GAP,
      width: 900,
      height: WATERMARK_STRIP_HEIGHT,
    });
    // Streng unterhalb der Zeichenfläche — kein Bauteil wird verdeckt.
    expect(layout.top).toBeGreaterThanOrEqual(bounds.y + bounds.height + WATERMARK_STRIP_GAP);
  });

  it('löst überlappende Kabelbeschriftungen im Export ohne paarweise Bounding-Box-Überlappungen auf', () => {
    const labels = [
      { id: 'w1', x: 500, y: 300, width: 140, height: 24 },
      { id: 'w2', x: 510, y: 304, width: 140, height: 24 },
      { id: 'w3', x: 505, y: 298, width: 140, height: 24 },
      { id: 'w4', x: 515, y: 308, width: 140, height: 24 },
    ];
    const obstacles = [{ left: 420, top: 200, right: 612, bottom: 280 }];
    const resolved = resolveExportLabelPositions(labels, obstacles);

    const rects = labels.map((l) => {
      const pos = resolved.get(l.id)!;
      return {
        id: l.id,
        left: pos.x - l.width / 2,
        top: pos.y - l.height / 2,
        right: pos.x + l.width / 2,
        bottom: pos.y + l.height / 2,
      };
    });

    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const a = rects[i]!;
        const b = rects[j]!;
        const overlaps = a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        expect(overlaps, `${a.id} und ${b.id} dürfen sich nicht überlappen`).toBe(false);
      }
    }
  });

  it('versetzt überlappende .edge-label Elemente während des PNG-Exports und stellt sie danach wieder her', async () => {
    const { viewport } = mountCanvasDom();
    const labelA = document.createElement('div');
    labelA.className = 'edge-label';
    labelA.style.transform = 'translate(-50%, -50%) translate(300px,200px)';
    Object.defineProperty(labelA, 'offsetWidth', { value: 120 });
    Object.defineProperty(labelA, 'offsetHeight', { value: 24 });

    const labelB = document.createElement('div');
    labelB.className = 'edge-label';
    labelB.style.transform = 'translate(-50%, -50%) translate(305px,202px)';
    Object.defineProperty(labelB, 'offsetWidth', { value: 120 });
    Object.defineProperty(labelB, 'offsetHeight', { value: 24 });

    viewport.append(labelA, labelB);

    let transformADuringCapture = '';
    let transformBDuringCapture = '';
    toPngMock.mockImplementation(() => {
      transformADuringCapture = labelA.style.transform;
      transformBDuringCapture = labelB.style.transform;
      return Promise.resolve('data:image/png;base64,mocked');
    });
    spyAnchorDownloads();

    const result = await exportPlanImage('png');
    expect(result.type).toBe('success');
    expect(transformADuringCapture).not.toBe(transformBDuringCapture);
    // Nach dem Export müssen die Original-Transforms wiederhergestellt sein.
    expect(labelA.style.transform).toBe('translate(-50%, -50%) translate(300px,200px)');
    expect(labelB.style.transform).toBe('translate(-50%, -50%) translate(305px,202px)');
  });

  it('zeigt das Wasserzeichen nur während der Aufnahme und entfernt es danach', async () => {
    mountCanvasDom();

    let badgeTextDuringCapture: string | null = null;
    toPngMock.mockImplementation(() => {
      badgeTextDuringCapture = document.querySelector('[data-plan-watermark]')?.textContent ?? null;
      return Promise.resolve('data:image/png;base64,mocked');
    });

    const clicks = spyAnchorDownloads();

    const result = await exportPlanImage();

    expect(result.type).toBe('success');
    expect(badgeTextDuringCapture).toContain(PLAN_WATERMARK_TEXT);
    expect(badgeTextDuringCapture).toContain(PLAN_WATERMARK_SUBTEXT);
    expect(badgeTextDuringCapture).toContain('12V/24V/48V');
    expect(badgeTextDuringCapture).toContain('12v-planer.de');
    expect(document.querySelector('[data-plan-watermark]')).toBeNull();
    expect(clicks).toEqual(['12v-planer-schaltplan.png']);
    expect(toPngMock).toHaveBeenCalledTimes(1);
    expect(toSvgMock).not.toHaveBeenCalled();
    const pngOptions = toPngMock.mock.calls[0]?.[1] as Record<string, unknown> | undefined;
    expect(pngOptions?.pixelRatio).toBe(2);
  });

  it('exportiert den Plan als SVG ohne pixelRatio und räumt das Wasserzeichen auf', async () => {
    const { wrapper } = mountCanvasDom();

    let badgeTextDuringCapture: string | null = null;
    let exportingClassDuringCapture = false;
    toSvgMock.mockImplementation(() => {
      badgeTextDuringCapture = document.querySelector('[data-plan-watermark]')?.textContent ?? null;
      exportingClassDuringCapture = wrapper.classList.contains('planner-exporting');
      return Promise.resolve('data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C/svg%3E');
    });

    const clicks = spyAnchorDownloads();

    const result = await exportPlanImage('svg');

    expect(result.type).toBe('success');
    expect(result.message).toContain('SVG');
    expect(badgeTextDuringCapture).toContain(PLAN_WATERMARK_TEXT);
    expect(exportingClassDuringCapture).toBe(true);
    expect(document.querySelector('[data-plan-watermark]')).toBeNull();
    expect(wrapper.classList.contains('planner-exporting')).toBe(false);
    expect(clicks).toEqual(['12v-planer-schaltplan.svg']);
    expect(toSvgMock).toHaveBeenCalledTimes(1);
    expect(toPngMock).not.toHaveBeenCalled();
    const svgOptions = toSvgMock.mock.calls[0]?.[1] as Record<string, unknown> | undefined;
    expect(svgOptions).toBeDefined();
    expect('pixelRatio' in (svgOptions ?? {})).toBe(false);
  });

  it('meldet einen Fehler bei leerem Elektrikplan und startet keinen PNG-Download', async () => {
    mountCanvasDom();
    storeState.viewMode = 'electric';
    storeState.nodes = [];
    const clicks = spyAnchorDownloads();

    const result = await exportPlanImage();

    expect(result).toEqual({
      type: 'error',
      message: 'Nichts zu exportieren — platziere zuerst Komponenten.',
    });
    expect(toPngMock).not.toHaveBeenCalled();
    expect(clicks).toEqual([]);
  });

  it('meldet einen Fehler bei leerem Wasserplan und startet keinen PNG-Download', async () => {
    mountCanvasDom();
    storeState.viewMode = 'water';
    storeState.waterNodes = [];
    const clicks = spyAnchorDownloads();

    const result = await exportPlanImage();

    expect(result).toEqual({
      type: 'error',
      message: 'Nichts zu exportieren — platziere zuerst Komponenten.',
    });
    expect(toPngMock).not.toHaveBeenCalled();
    expect(clicks).toEqual([]);
  });

  it('meldet einen Fehler bei leerem Elektrikplan und startet keinen SVG-Download', async () => {
    mountCanvasDom();
    storeState.viewMode = 'electric';
    storeState.nodes = [];
    const clicks = spyAnchorDownloads();

    const result = await exportPlanImage('svg');

    expect(result).toEqual({
      type: 'error',
      message: 'Nichts zu exportieren — platziere zuerst Komponenten.',
    });
    expect(toSvgMock).not.toHaveBeenCalled();
    expect(clicks).toEqual([]);
  });

  it('meldet einen Fehler bei leerem Wasserplan und startet keinen SVG-Download', async () => {
    mountCanvasDom();
    storeState.viewMode = 'water';
    storeState.waterNodes = [];
    const clicks = spyAnchorDownloads();

    const result = await exportPlanImage('svg');

    expect(result).toEqual({
      type: 'error',
      message: 'Nichts zu exportieren — platziere zuerst Komponenten.',
    });
    expect(toSvgMock).not.toHaveBeenCalled();
    expect(clicks).toEqual([]);
  });

  it('räumt Wasserzeichen und Export-Klasse auf, wenn toSvg fehlschlägt', async () => {
    const { wrapper } = mountCanvasDom();
    toSvgMock.mockRejectedValueOnce(new Error('svg render failed'));

    const result = await exportPlanImage('svg');

    expect(result.type).toBe('error');
    expect(result.message).toContain('SVG-Export fehlgeschlagen');
    expect(document.querySelector('[data-plan-watermark]')).toBeNull();
    expect(wrapper.classList.contains('planner-exporting')).toBe(false);
  });
});

describe('exportPlanImage — Pinterest-Pin (1000 × 1500, 2:3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    storeState.viewMode = 'electric';
    storeState.activeTemplateId = null;
    storeState.nodes = [
      {
        id: 'battery-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 25.6, role: 'house' },
      },
      {
        id: 'solar-1',
        type: 'solar',
        position: { x: 240, y: 0 },
        data: { watts: 400 },
      },
      {
        id: 'inverter-1',
        type: 'inverter',
        position: { x: 480, y: 0 },
        data: { continuousPower: 1200 },
      },
      {
        id: 'fuse-1',
        type: 'fuse',
        position: { x: 240, y: 200 },
        data: { rating: 60 },
      },
    ];
    storeState.edges = [
      { id: 'e1', source: 'battery-1', target: 'fuse-1', data: { fuseSize: 60 } },
      { id: 'e2', source: 'fuse-1', target: 'inverter-1', data: { fuseSize: 80 } },
    ];
    storeState.waterNodes = [];
    storeState.waterEdges = [];
  });

  it('löst den Kartentitel über Projekttitel, Vorlagenname oder deutschen Fallback auf', () => {
    expect(
      resolvePinterestPlanTitle({
        projectTitle: 'Mein Sprinter 24V',
        activeTemplateId: 'autark-24v',
        viewMode: 'electric',
        voltageV: 24,
      })
    ).toBe('Mein Sprinter 24V');

    expect(
      resolvePinterestPlanTitle({
        projectTitle: 'Mein Plan',
        activeTemplateId: 'autark-24v',
        viewMode: 'electric',
        voltageV: 24,
      })
    ).toBe('Autark 24 V');

    expect(
      resolvePinterestPlanTitle({
        projectTitle: null,
        activeTemplateId: null,
        viewMode: 'electric',
        voltageV: 48,
      })
    ).toBe('48V Camper-Schaltplan');

    expect(
      resolvePinterestPlanTitle({
        projectTitle: null,
        activeTemplateId: null,
        viewMode: 'water',
        voltageV: 12,
      })
    ).toBe('Camper Wasserplan');
  });

  it('baut eine kompakte Bauteil-Übersichtsleiste für Elektrik- und Wasserpläne', () => {
    const electricSummary = buildPinterestSummaryItems(
      storeState.nodes as never,
      storeState.edges as never,
      'electric'
    );
    expect(electricSummary).toEqual([
      { label: 'Batterie', value: '200 Ah LiFePO4' },
      { label: 'Solar', value: '400 Wp' },
      { label: 'Wechselrichter', value: '1200 W' },
      { label: 'Sicherungen', value: '2 Stück' },
    ]);

    const waterSummary = buildPinterestSummaryItems(
      [
        { id: 'w1', type: 'freshWaterTank', position: { x: 0, y: 0 }, data: { capacityLiters: 100 } },
        { id: 'w2', type: 'pump', position: { x: 100, y: 0 }, data: {} },
        { id: 'w3', type: 'grayWaterTank', position: { x: 200, y: 0 }, data: { capacityLiters: 80 } },
      ],
      [],
      'water'
    );
    expect(waterSummary).toEqual([
      { label: 'Frischwasser', value: '100 L' },
      { label: 'Pumpe', value: '1× Pumpe' },
      { label: 'Grauwasser', value: '80 L' },
      { label: 'Bauteile', value: '3 Bauteile' },
    ]);
  });

  it('zählt kanonische pump- und boiler-Knoten in der Wasser-Übersichtsleiste', () => {
    const waterSummary = buildPinterestSummaryItems(
      [
        { id: 'w1', type: 'freshWaterTank', position: { x: 0, y: 0 }, data: { capacityLiters: 120 } },
        { id: 'w2', type: 'pump', position: { x: 100, y: 0 }, data: {} },
        { id: 'w3', type: 'grayWaterTank', position: { x: 200, y: 0 }, data: { capacityLiters: 90 } },
        { id: 'w4', type: 'boiler', position: { x: 300, y: 0 }, data: {} },
      ],
      [],
      'water'
    );
    expect(waterSummary).toEqual([
      { label: 'Frischwasser', value: '120 L' },
      { label: 'Pumpe', value: '1× Pumpe' },
      { label: 'Grauwasser', value: '90 L' },
      { label: 'Boiler', value: '1× Boiler' },
    ]);
  });

  it('summiert capacityLiters mehrerer Wassertanks und rundet auf ganze Liter', () => {
    const waterSummary = buildPinterestSummaryItems(
      [
        { id: 'f1', type: 'freshWaterTank', position: { x: 0, y: 0 }, data: { capacityLiters: 65.4 } },
        { id: 'f2', type: 'freshWaterTank', position: { x: 100, y: 0 }, data: { capacityLiters: 45.2 } },
        { id: 'g1', type: 'grayWaterTank', position: { x: 200, y: 0 }, data: { capacityLiters: 35.6 } },
        { id: 'g2', type: 'grayWaterTank', position: { x: 300, y: 0 }, data: { capacityLiters: 40 } },
      ],
      [],
      'water'
    );

    expect(waterSummary).toEqual([
      { label: 'Frischwasser', value: '111 L' },
      { label: 'Grauwasser', value: '76 L' },
      { label: 'Bauteile', value: '4 Bauteile' },
    ]);
  });

  it('fällt bei fehlender, nullwertiger oder ungültiger capacityLiters auf Tank-Anzahl zurück', () => {
    const waterSummary = buildPinterestSummaryItems(
      [
        { id: 'f1', type: 'freshWaterTank', position: { x: 0, y: 0 }, data: {} },
        { id: 'f2', type: 'freshWaterTank', position: { x: 100, y: 0 }, data: { capacityLiters: 0 } },
        { id: 'g1', type: 'grayWaterTank', position: { x: 200, y: 0 }, data: { capacityLiters: -20 } },
        { id: 'g2', type: 'grayWaterTank', position: { x: 300, y: 0 }, data: { capacityLiters: Number.NaN } },
        {
          id: 'g3',
          type: 'grayWaterTank',
          position: { x: 400, y: 0 },
          data: { capacityLiters: Number.POSITIVE_INFINITY },
        },
      ],
      [],
      'water'
    );

    expect(waterSummary).toEqual([
      { label: 'Frischwasser', value: '2× Tank' },
      { label: 'Grauwasser', value: '3× Tank' },
      { label: 'Bauteile', value: '5 Bauteile' },
    ]);
  });

  it('ignoriert veraltete capacity-Felder auf Wassertanks und liest nur capacityLiters', () => {
    const waterSummary = buildPinterestSummaryItems(
      [
        { id: 'f1', type: 'freshWaterTank', position: { x: 0, y: 0 }, data: { capacity: 100 } },
        {
          id: 'g1',
          type: 'grayWaterTank',
          position: { x: 200, y: 0 },
          data: { capacity: 999, capacityLiters: 75 },
        },
      ],
      [],
      'water'
    );

    expect(waterSummary).toEqual([
      { label: 'Frischwasser', value: '1× Tank' },
      { label: 'Grauwasser', value: '75 L' },
      { label: 'Bauteile', value: '2 Bauteile' },
    ]);
  });

  it('aggregiert roofSolar, dcdcCharger, belegte fusedBusbar-Slots und AC-Schutzorgane ohne Doppelzählung', () => {
    const electricSummary = buildPinterestSummaryItems(
      [
        {
          id: 'b1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { capacity: 280, chemistry: 'LiFePO4' },
        },
        { id: 's1', type: 'solar', position: { x: 120, y: 0 }, data: { watts: 200 } },
        { id: 's2', type: 'roofSolar', position: { x: 240, y: 0 }, data: { watts: 350 } },
        { id: 'dc1', type: 'dcdcCharger', position: { x: 360, y: 0 }, data: { amps: 50 } },
        {
          id: 'fb1',
          type: 'fusedBusbar',
          position: { x: 480, y: 0 },
          data: { slot1Rating: 100, slot2Rating: 60, slot3Rating: 30 },
        },
        { id: 'c1', type: 'consumer', position: { x: 600, y: 0 }, data: { watts: 120 } },
        { id: 'c230', type: 'consumer230v', position: { x: 720, y: 0 }, data: { watts: 600 } },
      ],
      [
        // Belegter Slot 1 mit gesetzter Kanten-Sicherung zählt nur einmal (kein Doppelzählen)
        {
          id: 'e-slot1',
          source: 'fb1',
          target: 'c1',
          sourceHandle: 'slot-1-plus',
          targetHandle: 'plus',
          data: { fuseSize: 100 },
        },
        // Belegter Slot 2 zählt einmal; unbelegter Slot 3 zählt nicht
        {
          id: 'e-slot2',
          source: 'fb1',
          target: 'dc1',
          sourceHandle: 'slot-2-plus',
          targetHandle: 'plus',
          data: {},
        },
        // AC-Schutzorgan aus edge.data.acProtection zählt einmal
        {
          id: 'e-ac',
          source: 'b1',
          target: 'c230',
          data: {
            edgeDomain: 'AC_230V',
            fuseSize: 16,
            acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
          },
        },
      ],
      'electric'
    );

    expect(electricSummary).toEqual([
      { label: 'Batterie', value: '280 Ah LiFePO4' },
      { label: 'Solar', value: '550 Wp' },
      { label: 'Sicherungen', value: '3 Stück' },
      { label: 'Ladebooster', value: '50 A' },
    ]);
  });

  it('referenziert in den Pinterest-Zusammenfassungen nur kanonische Registry-Typen aus connectionPolicy', () => {
    expect(
      PINTEREST_ELECTRIC_SUMMARY_NODE_TYPES.filter((type) => !ELECTRIC_NODE_TYPES.includes(type))
    ).toEqual([]);
    expect(PINTEREST_WATER_SUMMARY_NODE_TYPES.filter((type) => !WATER_NODE_TYPES.includes(type))).toEqual([]);
  });

  it('komponiert eine 1000×1500-Pinterest-Karte mit Kopfzeile, Schaltplan, Übersicht und Fußzeile', async () => {
    mountCanvasDom();
    storeState.activeTemplateId = 'autark-24v';

    let capturedTitle: string | null = null;
    let capturedVoltage: string | null = null;
    let capturedSummary: string | null = null;
    let capturedFooter: string | null = null;
    let capturedImgSrc: string | null = null;
    let cardWidthStyle = '';
    let cardHeightStyle = '';

    toPngMock
      .mockResolvedValueOnce('data:image/png;base64,SCHEMATIC_MOCK')
      .mockImplementationOnce((element: unknown) => {
        const card = element as HTMLElement;
        cardWidthStyle = card.style.width;
        cardHeightStyle = card.style.height;
        capturedTitle = card.querySelector('[data-pinterest-title]')?.textContent ?? null;
        capturedVoltage = card.querySelector('[data-pinterest-voltage]')?.textContent ?? null;
        capturedSummary = card.querySelector('[data-pinterest-summary]')?.textContent ?? null;
        capturedFooter = card.querySelector('[data-pinterest-footer]')?.textContent ?? null;
        capturedImgSrc = card.querySelector('img')?.getAttribute('src') ?? null;
        return Promise.resolve('data:image/png;base64,PINTEREST_CARD_MOCK');
      });

    const clicks = spyAnchorDownloads();

    const result = await exportPlanImage('pinterest');

    expect(result.type).toBe('success');
    expect(result.message).toContain('1000 × 1500');
    expect(clicks).toEqual([PINTEREST_PIN_FILENAME]);
    expect(toPngMock).toHaveBeenCalledTimes(2);
    expect(toSvgMock).not.toHaveBeenCalled();

    const cardOptions = toPngMock.mock.calls[1]?.[1] as Record<string, unknown> | undefined;
    expect(cardOptions?.width).toBe(PINTEREST_PIN_WIDTH);
    expect(cardOptions?.height).toBe(PINTEREST_PIN_HEIGHT);
    expect(cardOptions?.pixelRatio).toBe(1);
    expect(cardWidthStyle).toBe('1000px');
    expect(cardHeightStyle).toBe('1500px');

    expect(capturedTitle).toBe('Autark 24 V');
    expect(capturedVoltage).toBe('24 V');
    expect(capturedSummary).toContain('200 Ah LiFePO4');
    expect(capturedSummary).toContain('400 Wp');
    expect(capturedSummary).toContain('1200 W');
    expect(capturedSummary).toContain('2 Stück');
    expect(capturedFooter).toContain('12v-planer.de');
    expect(capturedFooter).toContain(PLAN_WATERMARK_SUBTEXT);
    expect(capturedImgSrc).toBe('data:image/png;base64,SCHEMATIC_MOCK');

    expect(document.querySelector('[data-pinterest-pin-card]')).toBeNull();
    expect(document.querySelector('[data-plan-watermark]')).toBeNull();
  });

  it('exportiert auch Wasserpläne im 1000×1500-Pinterest-Format', async () => {
    mountCanvasDom();
    storeState.viewMode = 'water';
    storeState.waterNodes = [
      { id: 'w1', type: 'freshWaterTank', position: { x: 0, y: 0 }, data: { capacityLiters: 100 } },
      { id: 'w2', type: 'pump', position: { x: 200, y: 0 }, data: {} },
    ];

    let capturedTitle: string | null = null;
    let capturedBadge: string | null = null;
    let capturedSummary: string | null = null;

    toPngMock
      .mockResolvedValueOnce('data:image/png;base64,WATER_SCHEMATIC')
      .mockImplementationOnce((element: unknown) => {
        const card = element as HTMLElement;
        capturedTitle = card.querySelector('[data-pinterest-title]')?.textContent ?? null;
        capturedBadge = card.querySelector('[data-pinterest-voltage]')?.textContent ?? null;
        capturedSummary = card.querySelector('[data-pinterest-summary]')?.textContent ?? null;
        return Promise.resolve('data:image/png;base64,WATER_PIN');
      });

    const clicks = spyAnchorDownloads();
    const result = await exportPlanImage('pinterest');

    expect(result.type).toBe('success');
    expect(clicks).toEqual([PINTEREST_PIN_FILENAME]);
    expect(capturedTitle).toBe('Camper Wasserplan');
    expect(capturedBadge).toBe('Wasser');
    expect(capturedSummary).toContain('100 L');
    expect(document.querySelector('[data-pinterest-pin-card]')).toBeNull();
  });

  it('meldet einen Fehler bei leerem Elektrik- oder Wasserplan ohne Download', async () => {
    mountCanvasDom();
    storeState.viewMode = 'electric';
    storeState.nodes = [];
    const clicks = spyAnchorDownloads();

    const electricResult = await exportPlanImage('pinterest');
    expect(electricResult).toEqual({
      type: 'error',
      message: 'Nichts zu exportieren — platziere zuerst Komponenten.',
    });

    storeState.viewMode = 'water';
    storeState.waterNodes = [];
    const waterResult = await exportPlanImage('pinterest');
    expect(waterResult).toEqual({
      type: 'error',
      message: 'Nichts zu exportieren — platziere zuerst Komponenten.',
    });

    expect(toPngMock).not.toHaveBeenCalled();
    expect(clicks).toEqual([]);
  });

  it('räumt die temporäre Pinterest-Karte auch bei einem Renderfehler auf', async () => {
    mountCanvasDom();
    toPngMock
      .mockResolvedValueOnce('data:image/png;base64,SCHEMATIC_MOCK')
      .mockRejectedValueOnce(new Error('card render failed'));

    const result = await exportPlanImage('pinterest');

    expect(result.type).toBe('error');
    expect(result.message).toContain('Pinterest-Pin-Export fehlgeschlagen');
    expect(document.querySelector('[data-pinterest-pin-card]')).toBeNull();
  });

  describe('Web Share API Handoff', () => {
    const validPngDataUrl = 'data:image/png;base64,iVBORw0KGgo=';
    const originalShare = Object.getOwnPropertyDescriptor(navigator, 'share');
    const originalCanShare = Object.getOwnPropertyDescriptor(navigator, 'canShare');

    const mockWebShare = (
      canShareImpl: (data?: ShareData) => boolean,
      shareImpl: (data?: ShareData) => Promise<void>
    ) => {
      Object.defineProperty(navigator, 'canShare', {
        value: vi.fn(canShareImpl),
        configurable: true,
        writable: true,
      });
      Object.defineProperty(navigator, 'share', {
        value: vi.fn(shareImpl),
        configurable: true,
        writable: true,
      });
    };

    const restoreWebShare = () => {
      if (originalShare) {
        Object.defineProperty(navigator, 'share', originalShare);
      } else {
        Reflect.deleteProperty(navigator, 'share');
      }
      if (originalCanShare) {
        Object.defineProperty(navigator, 'canShare', originalCanShare);
      } else {
        Reflect.deleteProperty(navigator, 'canShare');
      }
    };

    it('übergibt den 1000×1500-PNG-Pin per navigator.share mit File und deutschem Titel ohne Download', async () => {
      mountCanvasDom();
      storeState.activeTemplateId = 'autark-24v';
      toPngMock.mockResolvedValueOnce(validPngDataUrl).mockResolvedValueOnce(validPngDataUrl);

      let receivedShareData: ShareData | undefined;
      mockWebShare(
        (data) => Boolean(data?.files && data.files.length === 1),
        (data) => {
          receivedShareData = data;
          return Promise.resolve();
        }
      );
      const clicks = spyAnchorDownloads();

      try {
        const result = await exportPlanImage('pinterest');

        expect(result.type).toBe('success');
        expect(result.message).toContain('Teilen-Menü');
        expect(clicks).toEqual([]);
        expect(receivedShareData?.title).toContain('Autark 24 V');
        expect(receivedShareData?.title).toContain('Pinterest-Pin');
        expect(receivedShareData?.files).toHaveLength(1);
        const sharedFile = receivedShareData?.files?.[0];
        expect(sharedFile?.name).toBe(PINTEREST_PIN_FILENAME);
        expect(sharedFile?.type).toBe('image/png');
        expect(sharedFile?.size).toBeGreaterThan(0);
      } finally {
        restoreWebShare();
      }
    });

    it('meldet einen neutralen Info-Status ohne Download, wenn der Nutzer das Teilen-Menü abbricht (AbortError)', async () => {
      mountCanvasDom();
      toPngMock.mockResolvedValueOnce(validPngDataUrl).mockResolvedValueOnce(validPngDataUrl);

      const abortError = new DOMException('Share canceled', 'AbortError');
      mockWebShare(
        () => true,
        () => Promise.reject(abortError)
      );
      const clicks = spyAnchorDownloads();

      try {
        const result = await exportPlanImage('pinterest');

        expect(result.type).toBe('info');
        expect(result.message).toContain('abgebrochen');
        expect(clicks).toEqual([]);
      } finally {
        restoreWebShare();
      }
    });

    it('fällt bei NotAllowedError nach asynchronem Rendern automatisch auf den lokalen PNG-Download zurück', async () => {
      mountCanvasDom();
      toPngMock.mockResolvedValueOnce(validPngDataUrl).mockResolvedValueOnce(validPngDataUrl);

      const notAllowedError = new DOMException('User gesture expired', 'NotAllowedError');
      mockWebShare(
        () => true,
        () => Promise.reject(notAllowedError)
      );
      const clicks = spyAnchorDownloads();

      try {
        const result = await exportPlanImage('pinterest');

        expect(result.type).toBe('success');
        expect(result.message).toContain('bereit zum Hochladen');
        expect(clicks).toEqual([PINTEREST_PIN_FILENAME]);
      } finally {
        restoreWebShare();
      }
    });

    it('fällt auf den lokalen PNG-Download zurück, wenn navigator.canShare false liefert', async () => {
      mountCanvasDom();
      toPngMock.mockResolvedValueOnce(validPngDataUrl).mockResolvedValueOnce(validPngDataUrl);

      const shareSpy = vi.fn(() => Promise.resolve());
      mockWebShare(() => false, shareSpy);
      const clicks = spyAnchorDownloads();

      try {
        const result = await exportPlanImage('pinterest');

        expect(result.type).toBe('success');
        expect(shareSpy).not.toHaveBeenCalled();
        expect(clicks).toEqual([PINTEREST_PIN_FILENAME]);
      } finally {
        restoreWebShare();
      }
    });
  });
});
