import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import type { PlanExportFormat } from './exportPlanImage';

/**
 * QA B-17: Der Bild-Export und die Druck-Aufnahme dürfen keine Auswahl-Rahmen
 * ins Bild rendern. Die Auswahl wird vor dem Rendern gelöst und danach
 * passend zum aktiven Gewerk (Elektrik oder Wasser) wiederhergestellt.
 */
const toPngMock = vi.fn();
const toSvgMock = vi.fn();
vi.mock('html-to-image', () => ({
  toPng: (...args: unknown[]): unknown => toPngMock(...args),
  toSvg: (...args: unknown[]): unknown => toSvgMock(...args),
}));

const ELECTRIC_NODES = [
  { id: 'a', type: 'battery', position: { x: 0, y: 0 }, data: {}, selected: true },
  { id: 'b', type: 'battery', position: { x: 300, y: 0 }, data: {}, selected: false },
];
const ELECTRIC_EDGES = [{ id: 'e1', source: 'a', target: 'b', selected: true }];

const WATER_NODES = [
  { id: 'w1', type: 'freshWaterTank', position: { x: 0, y: 0 }, data: {}, selected: true },
  { id: 'w2', type: 'waterPump', position: { x: 300, y: 0 }, data: {}, selected: false },
];
const WATER_EDGES = [{ id: 'we1', source: 'w1', target: 'w2', selected: true }];

describe('exportPlanImage & capturePlanImage · Auswahl (B-17)', () => {
  beforeEach(async () => {
    toPngMock.mockReset();
    toSvgMock.mockReset();
    document.body.innerHTML = '<div class="react-flow"><div class="react-flow__viewport"></div></div>';
    const { usePlannerStore } = await import('../../../store/usePlannerStore');
    usePlannerStore.setState({
      viewMode: 'electric',
      nodes: [],
      edges: [],
      waterNodes: [],
      waterEdges: [],
      selectedNodes: [],
      selectedEdges: [],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('löst die Auswahl während des Renderns und stellt sie danach wieder her', async () => {
    const { usePlannerStore } = await import('../../../store/usePlannerStore');
    const { exportPlanImage } = await import('./exportPlanImage');
    usePlannerStore.setState({
      viewMode: 'electric',
      nodes: ELECTRIC_NODES.map((n) => ({ ...n })) as never,
      edges: [],
      selectedNodes: [{ ...ELECTRIC_NODES[0] }] as never,
      selectedEdges: [],
    });

    let selectedDuringRender: boolean[] = [];
    let selectedNodesCountDuringRender = -1;
    toPngMock.mockImplementation(() => {
      const current = usePlannerStore.getState();
      selectedDuringRender = current.nodes.map((n) => n.selected === true);
      selectedNodesCountDuringRender = current.selectedNodes.length;
      return Promise.resolve('data:image/png;base64,AAAA');
    });
    // Download-Link-Klick in jsdom unterdrücken.
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    const result = await exportPlanImage();

    const restored = usePlannerStore.getState();
    expect(result.type).toBe('success');
    expect(selectedDuringRender).toEqual([false, false]);
    expect(selectedNodesCountDuringRender).toBe(0);
    expect(restored.nodes.map((n) => n.selected)).toEqual([true, false]);
    expect(restored.selectedNodes).toEqual([restored.nodes[0]]);
    expect(restored.selectedNodes[0]).toBe(restored.nodes[0]);
    expect(restored.selectedNodes[0]?.selected).toBe(true);
    expect(restored.selectedEdges).toEqual([]);
  });

  it('stellt Knoten- und Kantenauswahl auch dann wieder her, wenn der SVG-Export fehlschlägt', async () => {
    const { usePlannerStore } = await import('../../../store/usePlannerStore');
    const { exportPlanImage } = await import('./exportPlanImage');
    usePlannerStore.setState({
      viewMode: 'electric',
      nodes: ELECTRIC_NODES.map((n) => ({ ...n })) as never,
      edges: ELECTRIC_EDGES.map((e) => ({ ...e })) as never,
      selectedNodes: [{ ...ELECTRIC_NODES[0] }] as never,
      selectedEdges: [{ ...ELECTRIC_EDGES[0] }] as never,
    });

    let selectedNodesDuringRender: boolean[] = [];
    let selectedEdgesDuringRender: boolean[] = [];
    toSvgMock.mockImplementation(() => {
      const current = usePlannerStore.getState();
      selectedNodesDuringRender = current.nodes.map((n) => n.selected === true);
      selectedEdgesDuringRender = current.edges.map((e) => e.selected === true);
      return Promise.reject(new Error('toSvg boom'));
    });

    const result = await exportPlanImage('svg');

    const restored = usePlannerStore.getState();
    expect(result.type).toBe('error');
    expect(selectedNodesDuringRender).toEqual([false, false]);
    expect(selectedEdgesDuringRender).toEqual([false]);
    expect(restored.nodes.map((n) => n.selected)).toEqual([true, false]);
    expect(restored.edges.map((e) => e.selected)).toEqual([true]);
    expect(restored.selectedNodes).toEqual([restored.nodes[0]]);
    expect(restored.selectedEdges).toEqual([restored.edges[0]]);
    expect(restored.selectedNodes[0]).toBe(restored.nodes[0]);
    expect(restored.selectedEdges[0]).toBe(restored.edges[0]);
  });

  it('löst die Auswahl für den Pinterest-Pin-Export und stellt sie auch bei Fehler wieder her', async () => {
    const { usePlannerStore } = await import('../../../store/usePlannerStore');
    const { exportPlanImage } = await import('./exportPlanImage');
    usePlannerStore.setState({
      viewMode: 'electric',
      nodes: ELECTRIC_NODES.map((n) => ({ ...n })) as never,
      edges: ELECTRIC_EDGES.map((e) => ({ ...e })) as never,
      selectedNodes: [{ ...ELECTRIC_NODES[0] }] as never,
      selectedEdges: [{ ...ELECTRIC_EDGES[0] }] as never,
    });

    let selectedNodesDuringCapture: boolean[] = [];
    let selectedEdgesDuringCapture: boolean[] = [];
    toPngMock.mockImplementationOnce(() => {
      const current = usePlannerStore.getState();
      selectedNodesDuringCapture = current.nodes.map((n) => n.selected === true);
      selectedEdgesDuringCapture = current.edges.map((e) => e.selected === true);
      return Promise.reject(new Error('pinterest capture boom'));
    });

    const result = await exportPlanImage('pinterest');

    const restored = usePlannerStore.getState();
    expect(result.type).toBe('error');
    expect(selectedNodesDuringCapture).toEqual([false, false]);
    expect(selectedEdgesDuringCapture).toEqual([false]);
    expect(restored.nodes.map((n) => n.selected)).toEqual([true, false]);
    expect(restored.edges.map((e) => e.selected)).toEqual([true]);
    expect(restored.selectedNodes).toEqual([restored.nodes[0]]);
    expect(restored.selectedEdges).toEqual([restored.edges[0]]);
  });

  describe.each<PlanExportFormat>(['png', 'svg', 'pinterest'])(
    'exportPlanImage(%s) im Wasser-Modus',
    (format) => {
      it('stellt selectedNodes und selectedEdges aus waterNodes/waterEdges bei Erfolg wieder her', async () => {
        const { usePlannerStore } = await import('../../../store/usePlannerStore');
        const { exportPlanImage } = await import('./exportPlanImage');
        usePlannerStore.setState({
          viewMode: 'water',
          nodes: ELECTRIC_NODES.map((n) => ({ ...n })) as never,
          edges: ELECTRIC_EDGES.map((e) => ({ ...e })) as never,
          waterNodes: WATER_NODES.map((n) => ({ ...n })) as never,
          waterEdges: WATER_EDGES.map((e) => ({ ...e })) as never,
          selectedNodes: [{ ...WATER_NODES[0] }] as never,
          selectedEdges: [{ ...WATER_EDGES[0] }] as never,
        });

        let waterSelectedDuringRender: boolean[] = [];
        let selectedStoreCountsDuringRender: [number, number] = [-1, -1];
        const mockRenderer = format === 'svg' ? toSvgMock : toPngMock;
        mockRenderer.mockImplementation(() => {
          const current = usePlannerStore.getState();
          if (waterSelectedDuringRender.length === 0) {
            waterSelectedDuringRender = current.waterNodes.map((n) => n.selected === true);
            selectedStoreCountsDuringRender = [current.selectedNodes.length, current.selectedEdges.length];
          }
          return Promise.resolve(
            format === 'svg' ? 'data:image/svg+xml;charset=utf-8,<svg/>' : 'data:image/png;base64,AAAA'
          );
        });
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

        const result = await exportPlanImage(format);

        const restored = usePlannerStore.getState();
        expect(result.type).toBe('success');
        expect(waterSelectedDuringRender).toEqual([false, false]);
        expect(selectedStoreCountsDuringRender).toEqual([0, 0]);
        expect(restored.waterNodes.map((n) => n.selected)).toEqual([true, false]);
        expect(restored.waterEdges.map((e) => e.selected)).toEqual([true]);
        expect(restored.nodes.map((n) => n.selected)).toEqual([true, false]);
        expect(restored.edges.map((e) => e.selected)).toEqual([true]);
        expect(restored.selectedNodes).toEqual([restored.waterNodes[0]]);
        expect(restored.selectedEdges).toEqual([restored.waterEdges[0]]);
        expect(restored.selectedNodes[0]).toBe(restored.waterNodes[0]);
        expect(restored.selectedEdges[0]).toBe(restored.waterEdges[0]);
        expect(restored.selectedNodes[0]?.selected).toBe(true);
        expect(restored.selectedEdges[0]?.selected).toBe(true);
      });

      it('stellt selectedNodes und selectedEdges aus waterNodes/waterEdges auch bei Renderfehler wieder her', async () => {
        const { usePlannerStore } = await import('../../../store/usePlannerStore');
        const { exportPlanImage } = await import('./exportPlanImage');
        usePlannerStore.setState({
          viewMode: 'water',
          nodes: ELECTRIC_NODES.map((n) => ({ ...n })) as never,
          edges: ELECTRIC_EDGES.map((e) => ({ ...e })) as never,
          waterNodes: WATER_NODES.map((n) => ({ ...n })) as never,
          waterEdges: WATER_EDGES.map((e) => ({ ...e })) as never,
          selectedNodes: [{ ...WATER_NODES[0] }] as never,
          selectedEdges: [{ ...WATER_EDGES[0] }] as never,
        });

        const mockRenderer = format === 'svg' ? toSvgMock : toPngMock;
        mockRenderer.mockRejectedValueOnce(new Error(`${format} water boom`));

        const result = await exportPlanImage(format);

        const restored = usePlannerStore.getState();
        expect(result.type).toBe('error');
        expect(restored.waterNodes.map((n) => n.selected)).toEqual([true, false]);
        expect(restored.waterEdges.map((e) => e.selected)).toEqual([true]);
        expect(restored.selectedNodes).toEqual([restored.waterNodes[0]]);
        expect(restored.selectedEdges).toEqual([restored.waterEdges[0]]);
        expect(restored.selectedNodes[0]).toBe(restored.waterNodes[0]);
        expect(restored.selectedEdges[0]).toBe(restored.waterEdges[0]);
      });
    }
  );

  describe('capturePlanImage · Auswahl-Wiederherstellung', () => {
    it('stellt Elektrik-Auswahl inklusive selected=true-Referenzen bei Erfolg wieder her', async () => {
      const { usePlannerStore } = await import('../../../store/usePlannerStore');
      const { capturePlanImage } = await import('./exportPlanImage');
      usePlannerStore.setState({
        viewMode: 'electric',
        nodes: ELECTRIC_NODES.map((n) => ({ ...n })) as never,
        edges: ELECTRIC_EDGES.map((e) => ({ ...e })) as never,
        waterNodes: WATER_NODES.map((n) => ({ ...n })) as never,
        waterEdges: WATER_EDGES.map((e) => ({ ...e })) as never,
        selectedNodes: [{ ...ELECTRIC_NODES[0] }] as never,
        selectedEdges: [{ ...ELECTRIC_EDGES[0] }] as never,
      });

      let countsDuringRender: [number, number] = [-1, -1];
      toPngMock.mockImplementation(() => {
        const current = usePlannerStore.getState();
        countsDuringRender = [current.selectedNodes.length, current.selectedEdges.length];
        return Promise.resolve('data:image/png;base64,BBBB');
      });

      const capture = await capturePlanImage();

      const restored = usePlannerStore.getState();
      expect(capture.viewMode).toBe('electric');
      expect(capture.dataUrl).toBe('data:image/png;base64,BBBB');
      expect(countsDuringRender).toEqual([0, 0]);
      expect(restored.nodes.map((n) => n.selected)).toEqual([true, false]);
      expect(restored.edges.map((e) => e.selected)).toEqual([true]);
      expect(restored.selectedNodes).toEqual([restored.nodes[0]]);
      expect(restored.selectedEdges).toEqual([restored.edges[0]]);
      expect(restored.selectedNodes[0]).toBe(restored.nodes[0]);
      expect(restored.selectedEdges[0]).toBe(restored.edges[0]);
      expect(restored.selectedNodes[0]?.selected).toBe(true);
      expect(restored.selectedEdges[0]?.selected).toBe(true);
    });

    it('stellt Elektrik-Auswahl auch bei Renderfehler wieder her', async () => {
      const { usePlannerStore } = await import('../../../store/usePlannerStore');
      const { capturePlanImage } = await import('./exportPlanImage');
      usePlannerStore.setState({
        viewMode: 'electric',
        nodes: ELECTRIC_NODES.map((n) => ({ ...n })) as never,
        edges: ELECTRIC_EDGES.map((e) => ({ ...e })) as never,
        selectedNodes: [{ ...ELECTRIC_NODES[0] }] as never,
        selectedEdges: [{ ...ELECTRIC_EDGES[0] }] as never,
      });

      toPngMock.mockRejectedValueOnce(new Error('capture electric boom'));

      await expect(capturePlanImage()).rejects.toThrow('capture electric boom');

      const restored = usePlannerStore.getState();
      expect(restored.nodes.map((n) => n.selected)).toEqual([true, false]);
      expect(restored.edges.map((e) => e.selected)).toEqual([true]);
      expect(restored.selectedNodes).toEqual([restored.nodes[0]]);
      expect(restored.selectedEdges).toEqual([restored.edges[0]]);
      expect(restored.selectedNodes[0]?.selected).toBe(true);
      expect(restored.selectedEdges[0]?.selected).toBe(true);
    });

    it('stellt Wasser-Auswahl inklusive selectedNodes und selectedEdges bei Erfolg wieder her', async () => {
      const { usePlannerStore } = await import('../../../store/usePlannerStore');
      const { capturePlanImage } = await import('./exportPlanImage');
      usePlannerStore.setState({
        viewMode: 'water',
        nodes: ELECTRIC_NODES.map((n) => ({ ...n })) as never,
        edges: ELECTRIC_EDGES.map((e) => ({ ...e })) as never,
        waterNodes: WATER_NODES.map((n) => ({ ...n })) as never,
        waterEdges: WATER_EDGES.map((e) => ({ ...e })) as never,
        selectedNodes: [{ ...WATER_NODES[0] }] as never,
        selectedEdges: [{ ...WATER_EDGES[0] }] as never,
      });

      let waterFlagsDuringRender: boolean[] = [];
      toPngMock.mockImplementation(() => {
        waterFlagsDuringRender = usePlannerStore.getState().waterNodes.map((n) => n.selected === true);
        return Promise.resolve('data:image/png;base64,CCCC');
      });

      const capture = await capturePlanImage();

      const restored = usePlannerStore.getState();
      expect(capture.viewMode).toBe('water');
      expect(waterFlagsDuringRender).toEqual([false, false]);
      expect(restored.waterNodes.map((n) => n.selected)).toEqual([true, false]);
      expect(restored.waterEdges.map((e) => e.selected)).toEqual([true]);
      expect(restored.selectedNodes).toEqual([restored.waterNodes[0]]);
      expect(restored.selectedEdges).toEqual([restored.waterEdges[0]]);
      expect(restored.selectedNodes[0]).toBe(restored.waterNodes[0]);
      expect(restored.selectedEdges[0]).toBe(restored.waterEdges[0]);
      expect(restored.selectedNodes[0]?.selected).toBe(true);
      expect(restored.selectedEdges[0]?.selected).toBe(true);
    });

    it('stellt Wasser-Auswahl auch bei Renderfehler wieder her', async () => {
      const { usePlannerStore } = await import('../../../store/usePlannerStore');
      const { capturePlanImage } = await import('./exportPlanImage');
      usePlannerStore.setState({
        viewMode: 'water',
        nodes: ELECTRIC_NODES.map((n) => ({ ...n })) as never,
        edges: ELECTRIC_EDGES.map((e) => ({ ...e })) as never,
        waterNodes: WATER_NODES.map((n) => ({ ...n })) as never,
        waterEdges: WATER_EDGES.map((e) => ({ ...e })) as never,
        selectedNodes: [{ ...WATER_NODES[0] }] as never,
        selectedEdges: [{ ...WATER_EDGES[0] }] as never,
      });

      toPngMock.mockRejectedValueOnce(new Error('capture water boom'));

      await expect(capturePlanImage()).rejects.toThrow('capture water boom');

      const restored = usePlannerStore.getState();
      expect(restored.waterNodes.map((n) => n.selected)).toEqual([true, false]);
      expect(restored.waterEdges.map((e) => e.selected)).toEqual([true]);
      expect(restored.selectedNodes).toEqual([restored.waterNodes[0]]);
      expect(restored.selectedEdges).toEqual([restored.waterEdges[0]]);
      expect(restored.selectedNodes[0]).toBe(restored.waterNodes[0]);
      expect(restored.selectedEdges[0]).toBe(restored.waterEdges[0]);
    });

    it('wertet viewMode beim Wiederherstellen neu aus, falls der Modus während des Renderns wechselt', async () => {
      const { usePlannerStore } = await import('../../../store/usePlannerStore');
      const { capturePlanImage } = await import('./exportPlanImage');
      usePlannerStore.setState({
        viewMode: 'electric',
        nodes: ELECTRIC_NODES.map((n) => ({ ...n })) as never,
        edges: ELECTRIC_EDGES.map((e) => ({ ...e })) as never,
        waterNodes: WATER_NODES.map((n) => ({ ...n })) as never,
        waterEdges: WATER_EDGES.map((e) => ({ ...e })) as never,
        selectedNodes: [{ ...ELECTRIC_NODES[0] }] as never,
        selectedEdges: [{ ...ELECTRIC_EDGES[0] }] as never,
      });

      toPngMock.mockImplementation(() => {
        usePlannerStore.setState({ viewMode: 'water' });
        return Promise.resolve('data:image/png;base64,DDDD');
      });

      await capturePlanImage();

      const restored = usePlannerStore.getState();
      expect(restored.viewMode).toBe('water');
      expect(restored.selectedNodes).toEqual([restored.waterNodes[0]]);
      expect(restored.selectedEdges).toEqual([restored.waterEdges[0]]);
      expect(restored.selectedNodes[0]).toBe(restored.waterNodes[0]);
      expect(restored.selectedEdges[0]).toBe(restored.waterEdges[0]);
    });

    it('verarbeitet fehlende waterNodes/waterEdges beim Export ohne Fehler', async () => {
      const { usePlannerStore } = await import('../../../store/usePlannerStore');
      const { exportPlanImage } = await import('./exportPlanImage');
      usePlannerStore.setState({
        viewMode: 'electric',
        nodes: ELECTRIC_NODES.map((n) => ({ ...n })) as never,
        edges: ELECTRIC_EDGES.map((e) => ({ ...e })) as never,
        waterNodes: undefined as never,
        waterEdges: undefined as never,
        selectedNodes: [{ ...ELECTRIC_NODES[0] }] as never,
        selectedEdges: [{ ...ELECTRIC_EDGES[0] }] as never,
      });

      toPngMock.mockResolvedValueOnce('data:image/png;base64,EEEE');
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

      const result = await exportPlanImage('png');

      const restored = usePlannerStore.getState();
      expect(result.type).toBe('success');
      expect(restored.selectedNodes).toEqual([restored.nodes[0]]);
      expect(restored.selectedEdges).toEqual([restored.edges[0]]);
      expect(restored.waterNodes).toEqual([]);
      expect(restored.waterEdges).toEqual([]);
    });
  });
});
