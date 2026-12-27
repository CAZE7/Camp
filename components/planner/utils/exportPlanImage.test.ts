import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  exportPlanImage,
  PLAN_WATERMARK_SUBTEXT,
  PLAN_WATERMARK_TEXT,
  watermarkBadgeLayout,
} from './exportPlanImage';

const toPngMock = vi.fn((..._args: unknown[]): Promise<string> => Promise.resolve(''));
const toSvgMock = vi.fn((..._args: unknown[]): Promise<string> => Promise.resolve(''));

vi.mock('html-to-image', () => ({
  toPng: (...args: unknown[]): Promise<string> => toPngMock(...args),
  toSvg: (...args: unknown[]): Promise<string> => toSvgMock(...args),
}));

const storeState: {
  viewMode: 'electric' | 'water';
  nodes: Array<{
    id: string;
    type: string;
    position: { x: number; y: number };
    data: Record<string, unknown>;
  }>;
  edges: unknown[];
  waterNodes: Array<{
    id: string;
    type: string;
    position: { x: number; y: number };
    data: Record<string, unknown>;
  }>;
  waterEdges: unknown[];
} = {
  viewMode: 'electric',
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
    storeState.nodes = [{ id: 'battery-1', type: 'battery', position: { x: 0, y: 0 }, data: {} }];
    storeState.edges = [];
    storeState.waterNodes = [];
    storeState.waterEdges = [];
  });

  it('legt das Badge unten rechts in die Plan-Bounds', () => {
    expect(watermarkBadgeLayout({ x: 100, y: 50, width: 900, height: 600 })).toEqual({
      left: 660,
      top: 598,
      width: 340,
    });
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
