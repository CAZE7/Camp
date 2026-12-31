import { createRef } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../../../lib/domain/cableEdgeData';
import type { PlannerFlowNode } from '../../../store/slices/types';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { computeMaxDrawerHeight, KabelplanDrawer } from './KabelplanDrawer';

const nodesFixture: PlannerFlowNode[] = [
  {
    id: 'bat-1',
    type: 'battery',
    position: { x: 0, y: 0 },
    data: {
      label: 'Victron LiFePO4 100Ah',
      capacity: 100,
      nominalVoltage: 12.8,
      manufacturer: 'Victron Energy',
      model: 'LiFePO4 12,8V/100Ah Smart',
      presetId: 'victron-lifepo4-12-100-smart',
    },
  },
  {
    id: 'fuse-1',
    type: 'fuse',
    position: { x: 240, y: 0 },
    data: { label: 'Sicherungskasten', rating: 100 },
  },
  {
    id: 'fridge-1',
    type: 'consumer',
    position: { x: 520, y: 0 },
    data: { label: 'Kompressor-Kühlschrank', watts: 180, hours: 8 },
  },
  {
    id: 'pv-1',
    type: 'solar',
    position: { x: 0, y: 200 },
    data: { label: 'PV-Modul 200Wp', watts: 200, voc: 22, vmp: 18.5 },
  },
  {
    id: 'mppt-1',
    type: 'mpptController',
    position: { x: 240, y: 200 },
    data: { label: 'SmartSolar MPPT 100/30', maxChargeCurrent: 30 },
  },
  {
    id: 'shore-1',
    type: 'shorePower',
    position: { x: 0, y: 380 },
    data: { label: 'Landstrom CEE 230V' },
  },
  {
    id: 'ac-1',
    type: 'consumer230v',
    position: { x: 240, y: 380 },
    data: { label: 'Steckdose Küche', watts: 1200, hours: 1 },
  },
];

const edgesFixture: Edge<CableEdgeData>[] = [
  {
    id: 'e-dc-main',
    source: 'bat-1',
    target: 'fuse-1',
    sourceHandle: 'plus',
    targetHandle: 'plus',
    type: 'cableEdge',
    data: { edgeDomain: 'DC_12V', length: 1.2, crossSection: 35, fuseSize: 100, fuseType: 'mega' },
  },
  {
    id: 'e-dc-fridge',
    source: 'fuse-1',
    target: 'fridge-1',
    sourceHandle: 'plus',
    targetHandle: 'plus',
    type: 'cableEdge',
    data: {
      edgeDomain: 'DC_12V',
      length: 6.0,
      lengthIsAssumption: true,
      crossSection: 1.5,
      fuseSize: 15,
      fuseType: 'ato',
    },
  },
  {
    id: 'e-solar',
    source: 'pv-1',
    target: 'mppt-1',
    sourceHandle: 'plus',
    targetHandle: 'pv-in',
    type: 'cableEdge',
    data: { edgeDomain: 'Solar', length: 4.0, crossSection: 6 },
  },
  {
    id: 'e-ac',
    source: 'shore-1',
    target: 'ac-1',
    sourceHandle: 'ac-out',
    targetHandle: 'ac-in',
    type: 'cableEdge',
    data: {
      edgeDomain: 'AC_230V',
      length: 2.0,
      crossSection: 2.5,
      fuseSize: 16,
      acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
    },
  },
];

describe('KabelplanDrawer', () => {
  beforeEach(() => {
    act(() => {
      const store = usePlannerStore.getState();
      store.setNodes(nodesFixture);
      store.setEdges(edgesFixture);
      store.setSelectedNodes([]);
      store.setSelectedEdges([]);
      store.setHighlightedEdgeId(null);
      store.setPlanView('detail');
      store.setKabelplanOpen(true);
    });
  });

  it('rendert alle elektrischen Leitungen mit Kabel-ID, Endpunkten, Sicherung und Anschlüssen', () => {
    render(<KabelplanDrawer />);

    expect(screen.getByTestId('kabelplan-heading')).toHaveTextContent('Kabelplan (4 Leitungen)');
    const table = screen.getByRole('table', { name: 'Kabelplan' });
    expect(table).toBeInTheDocument();

    const mainRow = screen.getByTestId('kabelplan-row-e-dc-main');
    expect(mainRow).toHaveTextContent('-W01');
    expect(mainRow).toHaveTextContent('Victron LiFePO4 100Ah');
    expect(mainRow).toHaveTextContent('Sicherungskasten');
    expect(mainRow).toHaveTextContent('100 A MEGA');
    expect(mainRow).toHaveTextContent(/Rohrkabelschuh 35 mm²/);

    const acRow = screen.getByTestId('kabelplan-row-e-ac');
    expect(acRow).toHaveTextContent('-W04');
    expect(acRow).toHaveTextContent('B16 FI/LS');
    expect(acRow).toHaveTextContent(/Aderendhülse 2,5 mm²/);
  });

  it('synchronisiert Zeilenklick mit Canvas-Selektion und Fokus sowie Canvas-Auswahl mit der Zeile', () => {
    const focusListener = vi.fn();
    window.addEventListener('planner-focus-element', focusListener);
    render(<KabelplanDrawer />);

    const row = screen.getByTestId('kabelplan-row-e-dc-fridge');
    expect(row).not.toHaveAttribute('aria-selected');
    expect(row).not.toHaveAttribute('tabindex');

    const selectButton = screen.getByTestId('kabelplan-select-e-dc-fridge');
    expect(selectButton).toHaveAttribute('aria-pressed', 'false');
    expect(selectButton.className).toContain('min-h-11');

    // Klick auf den expliziten Zeilenauswahl-Button löst handleSelectRow genau einmal aus (stopPropagation).
    fireEvent.click(selectButton);

    expect(usePlannerStore.getState().selectedEdges[0]?.id).toBe('e-dc-fridge');
    expect(row).toHaveAttribute('data-selected', 'true');
    expect(selectButton).toHaveAttribute('aria-pressed', 'true');
    expect(focusListener).toHaveBeenCalledTimes(1);

    // Zeigerklick direkt auf die Tabellenzeile funktioniert weiterhin für Mausnutzer.
    const mainRow = screen.getByTestId('kabelplan-row-e-dc-main');
    fireEvent.click(mainRow);
    expect(usePlannerStore.getState().selectedEdges[0]?.id).toBe('e-dc-main');
    expect(mainRow).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId('kabelplan-select-e-dc-main')).toHaveAttribute('aria-pressed', 'true');
    expect(selectButton).toHaveAttribute('aria-pressed', 'false');
    expect(focusListener).toHaveBeenCalledTimes(2);

    // Canvas-Selektion einer anderen Kante hebt die zugehörige Zeile hervor und scrollt sie hinein.
    const acRow = screen.getByTestId('kabelplan-row-e-ac');
    const scrollSpy = vi.fn();
    acRow.scrollIntoView = scrollSpy;
    act(() => {
      usePlannerStore.getState().setSelectedEdges([edgesFixture[3]!]);
    });
    expect(acRow).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId('kabelplan-select-e-ac')).toHaveAttribute('aria-pressed', 'true');
    expect(scrollSpy).toHaveBeenCalled();

    window.removeEventListener('planner-focus-element', focusListener);
  });

  it('filtert nach Domäne und Warnungen und sortiert Spalten mit aria-sort', () => {
    render(<KabelplanDrawer />);

    fireEvent.click(screen.getByTestId('kabelplan-filter-AC_230V'));
    expect(screen.queryByTestId('kabelplan-row-e-dc-main')).not.toBeInTheDocument();
    expect(screen.getByTestId('kabelplan-row-e-ac')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('kabelplan-filter-Solar'));
    expect(screen.queryByTestId('kabelplan-row-e-ac')).not.toBeInTheDocument();
    expect(screen.getByTestId('kabelplan-row-e-solar')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('kabelplan-filter-warnings'));
    expect(screen.getByTestId('kabelplan-row-e-dc-fridge')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('kabelplan-filter-all'));
    const wireIdHeader = screen.getByRole('columnheader', { name: /Kabel-ID/ });
    expect(wireIdHeader).toHaveAttribute('aria-sort', 'ascending');

    fireEvent.click(within(wireIdHeader).getByRole('button'));
    expect(wireIdHeader).toHaveAttribute('aria-sort', 'descending');
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows[0]).toHaveAttribute('data-wire-id', '-W04');
  });

  it('ermöglicht Inline-Bearbeitung von Länge und Querschnitt inkl. lengthIsAssumption=false und Undo/Redo', () => {
    render(<KabelplanDrawer />);

    const lengthInput = screen.getByTestId('kabelplan-length-e-dc-fridge');
    fireEvent.focus(lengthInput);
    fireEvent.change(lengthInput, { target: { value: '2,5' } });
    fireEvent.blur(lengthInput);

    const updatedEdge = usePlannerStore.getState().edges.find((e) => e.id === 'e-dc-fridge');
    expect(updatedEdge?.data?.length).toBe(2.5);
    expect(updatedEdge?.data?.lengthIsAssumption).toBe(false);

    const csSelect = screen.getByTestId('kabelplan-cross-section-e-dc-fridge');
    fireEvent.change(csSelect, { target: { value: '6' } });
    expect(usePlannerStore.getState().edges.find((e) => e.id === 'e-dc-fridge')?.data?.crossSection).toBe(6);

    // Undo/Redo konsistent über Store-Historie
    act(() => {
      usePlannerStore.getState().undo();
    });
    expect(usePlannerStore.getState().edges.find((e) => e.id === 'e-dc-fridge')?.data?.crossSection).toBe(
      1.5
    );
    act(() => {
      usePlannerStore.getState().redo();
    });
    expect(usePlannerStore.getState().edges.find((e) => e.id === 'e-dc-fridge')?.data?.crossSection).toBe(6);
  });

  it('unterstützt Tastatur-Resize, Ein-Zeiger-Höhenschritte, 44-px-Touch-Ziele und öffnet den Druckbericht über den BOM-Dialog', () => {
    const bomListener = vi.fn();
    window.addEventListener('show-bom-modal', bomListener);
    const originalInnerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 1000 });
    try {
      render(<KabelplanDrawer />);

      const drawer = screen.getByTestId('kabelplan-drawer');
      const handle = screen.getByTestId('kabelplan-resize-handle');
      const initialVal = Number(handle.getAttribute('aria-valuenow'));
      fireEvent.keyDown(handle, { key: 'ArrowUp' });
      const afterArrowUp = Number(handle.getAttribute('aria-valuenow'));
      expect(afterArrowUp).toBe(initialVal + 24);

      const heightGroup = screen.getByRole('group', { name: 'Höhe des Kabelplans' });
      const increaseBtn = within(heightGroup).getByTestId('kabelplan-height-increase');
      const decreaseBtn = within(heightGroup).getByTestId('kabelplan-height-decrease');
      expect(increaseBtn).toHaveAttribute('aria-label', 'Kabelplan vergrößern');
      expect(decreaseBtn).toHaveAttribute('aria-label', 'Kabelplan verkleinern');
      expect(increaseBtn.className).toContain('min-h-11');
      expect(increaseBtn.className).toContain('min-w-11');
      expect(decreaseBtn.className).toContain('min-h-11');
      expect(decreaseBtn.className).toContain('min-w-11');

      fireEvent.click(increaseBtn);
      expect(Number(handle.getAttribute('aria-valuenow'))).toBe(afterArrowUp + 48);
      expect(drawer.style.height).toBe(`${afterArrowUp + 48}px`);

      fireEvent.click(decreaseBtn);
      expect(Number(handle.getAttribute('aria-valuenow'))).toBe(afterArrowUp);
      expect(drawer.style.height).toBe(`${afterArrowUp}px`);

      const printBtn = screen.getByTestId('kabelplan-print-report');
      expect(printBtn.className).toContain('min-h-11');
      fireEvent.click(printBtn);
      expect(bomListener).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByTestId('kabelplan-close'));
      expect(usePlannerStore.getState().isKabelplanOpen).toBe(false);
    } finally {
      Object.defineProperty(window, 'innerHeight', {
        configurable: true,
        writable: true,
        value: originalInnerHeight,
      });
      window.removeEventListener('show-bom-modal', bomListener);
    }
  });

  it('klemmt Ein-Zeiger-Höhenschritte an MIN/MAX, setzt aria-disabled ohne Fokusverlust und behandelt sehr niedrige Viewports', () => {
    const originalInnerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 800 });
    try {
      const { unmount } = render(<KabelplanDrawer />);
      const drawer = screen.getByTestId('kabelplan-drawer');
      const handle = screen.getByTestId('kabelplan-resize-handle');
      const increaseBtn = screen.getByTestId('kabelplan-height-increase');
      const decreaseBtn = screen.getByTestId('kabelplan-height-decrease');

      // Bei 800 px Viewport-Höhe: maxDrawerHeight = 320, Start = 280
      expect(Number(handle.getAttribute('aria-valuenow'))).toBe(280);
      expect(increaseBtn).not.toHaveAttribute('aria-disabled');
      expect(decreaseBtn).not.toHaveAttribute('aria-disabled');

      // Bis zur Obergrenze (320 px) vergrößern und Fokus behalten
      increaseBtn.focus();
      fireEvent.click(increaseBtn);
      expect(Number(handle.getAttribute('aria-valuenow'))).toBe(320);
      expect(drawer.style.height).toBe('320px');
      expect(increaseBtn).toHaveAttribute('aria-disabled', 'true');
      expect(increaseBtn).not.toBeDisabled();
      expect(increaseBtn).toHaveFocus();

      // Weiterer Klick an der Obergrenze ist ein No-op und behält den Fokus
      fireEvent.click(increaseBtn);
      expect(Number(handle.getAttribute('aria-valuenow'))).toBe(320);
      expect(increaseBtn).toHaveFocus();

      // Bis zur Untergrenze (180 px) verkleinern und Fokus behalten
      decreaseBtn.focus();
      fireEvent.click(decreaseBtn); // 272
      expect(increaseBtn).not.toHaveAttribute('aria-disabled');
      fireEvent.click(decreaseBtn); // 224
      fireEvent.click(decreaseBtn); // 180 (geklemmt)
      expect(Number(handle.getAttribute('aria-valuenow'))).toBe(180);
      expect(drawer.style.height).toBe('180px');
      expect(decreaseBtn).toHaveAttribute('aria-disabled', 'true');
      expect(decreaseBtn).not.toBeDisabled();
      expect(decreaseBtn).toHaveFocus();

      // Weiterer Klick an der Untergrenze ist ein No-op
      fireEvent.click(decreaseBtn);
      expect(Number(handle.getAttribute('aria-valuenow'))).toBe(180);
      expect(decreaseBtn).toHaveFocus();

      unmount();

      // Sehr niedriger Viewport (400 px -> maxDrawerHeight === MIN_DRAWER_HEIGHT === 180): beide Buttons aria-disabled
      Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 400 });
      render(<KabelplanDrawer />);
      const shortHandle = screen.getByTestId('kabelplan-resize-handle');
      const shortInc = screen.getByTestId('kabelplan-height-increase');
      const shortDec = screen.getByTestId('kabelplan-height-decrease');
      expect(Number(shortHandle.getAttribute('aria-valuenow'))).toBe(180);
      expect(shortInc).toHaveAttribute('aria-disabled', 'true');
      expect(shortDec).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(shortInc);
      fireEvent.click(shortDec);
      expect(Number(shortHandle.getAttribute('aria-valuenow'))).toBe(180);
    } finally {
      Object.defineProperty(window, 'innerHeight', {
        configurable: true,
        writable: true,
        value: originalInnerHeight,
      });
    }
  });

  it('zeigt 24 V DC / 48 V DC im Filter, Betriebsmittelkennzeichen, Polarität und kumulierten Spannungsfall', () => {
    act(() => {
      const store = usePlannerStore.getState();
      store.setNodes([
        {
          id: 'bat-24',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: '24V LiFePO4', capacity: 200, nominalVoltage: 25.6 },
        },
        {
          id: 'fuse-24',
          type: 'fuse',
          position: { x: 200, y: 0 },
          data: { label: 'Verteiler', rating: 60 },
        },
        {
          id: 'load-24',
          type: 'consumer',
          position: { x: 400, y: 0 },
          data: { label: 'Heizung', watts: 512 },
        },
      ]);
      store.setEdges([
        {
          id: 'e-hop1',
          source: 'bat-24',
          target: 'fuse-24',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          type: 'cableEdge',
          data: { edgeDomain: 'DC_12V', length: 4, crossSection: 4, fuseSize: 30, fuseType: 'midi' },
        },
        {
          id: 'e-hop2',
          source: 'fuse-24',
          target: 'load-24',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          type: 'cableEdge',
          data: { edgeDomain: 'DC_12V', length: 2, crossSection: 6, fuseSize: 30, fuseType: 'ato' },
        },
      ]);
    });

    render(<KabelplanDrawer />);

    expect(screen.getByTestId('kabelplan-filter-DC_12V')).toHaveTextContent('24 V DC');
    const hop1Row = screen.getByTestId('kabelplan-row-e-hop1');
    expect(hop1Row).toHaveTextContent('G1');
    expect(hop1Row).toHaveTextContent('F1');
    expect(hop1Row).toHaveTextContent('(+)');

    const hop2Row = screen.getByTestId('kabelplan-row-e-hop2');
    // Kumulierter Drop über Hop 1 + Hop 2 überschreitet 3 %
    expect(within(hop2Row).getByLabelText('Spannungsfall überschritten')).toBeInTheDocument();

    act(() => {
      usePlannerStore.getState().setNodes([
        {
          id: 'bat-48',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: '48V LiFePO4', capacity: 100, nominalVoltage: 51.2 },
        },
      ]);
    });
    expect(screen.getByTestId('kabelplan-filter-DC_12V')).toHaveTextContent('48 V DC');
  });

  it('wechselt beim Zeilenklick aus der Stromkreis-Ansicht zurück zur letzten Schaltplan-Ansicht vor focusElement', () => {
    const focusListener = vi.fn();
    window.addEventListener('planner-focus-element', focusListener);
    act(() => {
      const store = usePlannerStore.getState();
      store.setPlanView('single-line');
      store.setPlanView('circuits');
    });
    expect(usePlannerStore.getState().planView).toBe('circuits');
    expect(usePlannerStore.getState().lastCanvasView).toBe('single-line');

    render(<KabelplanDrawer />);
    fireEvent.click(screen.getByTestId('kabelplan-row-e-dc-main'));

    expect(usePlannerStore.getState().planView).toBe('single-line');
    expect(usePlannerStore.getState().selectedEdges[0]?.id).toBe('e-dc-main');
    expect(focusListener).toHaveBeenCalledTimes(1);
    window.removeEventListener('planner-focus-element', focusListener);
  });

  it('begrenzt die Drawer-Höhe relativ zur Fensterhöhe und aktualisiert die Grenze bei Resize', () => {
    expect(computeMaxDrawerHeight(600)).toBe(240);
    expect(computeMaxDrawerHeight(600, 436)).toBe(216);
    expect(computeMaxDrawerHeight(1600)).toBe(560);

    const originalInnerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 600 });
    try {
      render(<KabelplanDrawer />);
      const drawer = screen.getByTestId('kabelplan-drawer');
      const handle = screen.getByTestId('kabelplan-resize-handle');

      expect(Number(handle.getAttribute('aria-valuemax'))).toBe(240);
      expect(Number(handle.getAttribute('aria-valuenow'))).toBe(240);
      expect(drawer.style.height).toBe('240px');
      expect(drawer.style.maxHeight).toBe('240px');

      // ArrowUp darf die Obergrenze nicht überschreiten.
      fireEvent.keyDown(handle, { key: 'ArrowUp' });
      expect(Number(handle.getAttribute('aria-valuenow'))).toBe(240);

      // Vergrößern auf 1000 px erweitert das Limit, anschließendes Verkleinern klemmt wieder.
      Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 1000 });
      act(() => {
        window.dispatchEvent(new Event('resize'));
      });
      expect(Number(handle.getAttribute('aria-valuemax'))).toBe(400);
      fireEvent.keyDown(handle, { key: 'ArrowUp' });
      expect(Number(handle.getAttribute('aria-valuenow'))).toBe(264);

      Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 520 });
      act(() => {
        window.dispatchEvent(new Event('resize'));
      });
      expect(Number(handle.getAttribute('aria-valuemax'))).toBe(208);
      expect(Number(handle.getAttribute('aria-valuenow'))).toBe(208);
    } finally {
      Object.defineProperty(window, 'innerHeight', {
        configurable: true,
        writable: true,
        value: originalInnerHeight,
      });
    }
  });

  it('rendert im phoneSheet-Modus als Vollflächen-Blatt ohne Größenregler und meldet Zeilenauswahl', () => {
    const onSelectRowMobile = vi.fn();
    render(<KabelplanDrawer phoneSheet onSelectRowMobile={onSelectRowMobile} />);

    const drawer = screen.getByTestId('kabelplan-drawer');
    expect(drawer).toHaveAttribute('data-phone-sheet', 'true');
    expect(screen.queryByTestId('kabelplan-resize-handle')).not.toBeInTheDocument();
    expect(screen.queryByTestId('kabelplan-height-increase')).not.toBeInTheDocument();
    expect(screen.queryByTestId('kabelplan-height-decrease')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('kabelplan-row-e-dc-main'));
    expect(onSelectRowMobile).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('kabelplan-close'));
    expect(usePlannerStore.getState().isKabelplanOpen).toBe(false);
  });

  it('trennt Warnungen- und Hinweise-Filter und zeigt Statusgründe sichtbar in der Tabelle', () => {
    act(() => {
      const store = usePlannerStore.getState();
      store.setEdges([
        ...edgesFixture,
        {
          id: 'e-solar-hint',
          source: 'pv-1',
          target: 'mppt-1',
          sourceHandle: 'plus',
          targetHandle: 'pv-in',
          type: 'cableEdge',
          data: { edgeDomain: 'Solar', length: 3.0, lengthIsAssumption: true, crossSection: 6 },
        },
      ]);
    });

    render(<KabelplanDrawer />);

    expect(screen.getByTestId('kabelplan-filter-warnings')).toHaveTextContent('Warnungen (1)');
    expect(screen.getByTestId('kabelplan-filter-hints')).toHaveTextContent('Hinweise (1)');

    // Sichtbare Status-Badges ohne Hover
    expect(screen.getByTestId('kabelplan-status-e-dc-fridge')).toHaveTextContent(/Spannungsfall|Querschnitt/);
    expect(screen.getByTestId('kabelplan-status-e-solar-hint')).toHaveTextContent(
      'Länge ist Planungsannahme'
    );

    // Hinweise-Filter zeigt nur Hinweis-Zeilen (nicht Warnungen)
    fireEvent.click(screen.getByTestId('kabelplan-filter-hints'));
    expect(screen.getByTestId('kabelplan-row-e-solar-hint')).toBeInTheDocument();
    expect(screen.queryByTestId('kabelplan-row-e-dc-fridge')).not.toBeInTheDocument();

    // Warnungen-Filter zeigt nur elektrische Warnungen
    fireEvent.click(screen.getByTestId('kabelplan-filter-warnings'));
    expect(screen.getByTestId('kabelplan-row-e-dc-fridge')).toBeInTheDocument();
    expect(screen.queryByTestId('kabelplan-row-e-solar-hint')).not.toBeInTheDocument();
  });

  it('rendert im phoneSheet-Modus gestapelte Karten mit horizontal scrollbarer Filterleiste und Inline-Bearbeitung', () => {
    render(<KabelplanDrawer phoneSheet />);

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByTestId('kabelplan-card-list')).toBeInTheDocument();
    expect(screen.getByTestId('kabelplan-mobile-filters')).toBeInTheDocument();

    const fridgeCard = screen.getByTestId('kabelplan-row-e-dc-fridge');
    expect(fridgeCard).toHaveTextContent('-W02');
    expect(fridgeCard).toHaveTextContent('Sicherungskasten');
    expect(fridgeCard).toHaveTextContent('Kompressor-Kühlschrank');
    expect(fridgeCard).toHaveTextContent('15 A ATO');
    expect(within(fridgeCard).getByTestId('kabelplan-status-e-dc-fridge')).toBeInTheDocument();

    const lengthInput = within(fridgeCard).getByTestId('kabelplan-length-e-dc-fridge');
    fireEvent.focus(lengthInput);
    fireEvent.change(lengthInput, { target: { value: '3,5' } });
    fireEvent.blur(lengthInput);
    expect(usePlannerStore.getState().edges.find((e) => e.id === 'e-dc-fridge')?.data?.length).toBe(3.5);
  });

  it('erfüllt WCAG 2.2 für Warn-SVG (role="img"), sichtbare Zellinhalte ohne title, 24-px-Größenregler und Fokus-Rückkehr', () => {
    const triggerRef = createRef<HTMLButtonElement>();
    render(
      <div>
        <button ref={triggerRef} type="button" data-testid="action-kabelplan">
          Kabelplan
        </button>
        <KabelplanDrawer returnFocusRef={triggerRef} />
      </div>
    );

    // 24-px-Mindestzielhöhe am Größenregler (SC 2.5.8)
    const handle = screen.getByTestId('kabelplan-resize-handle');
    expect(handle.className).toContain('h-6');
    expect(handle.className).not.toContain('h-3');

    // Warn-SVG hat explizite role="img" (SC 1.1.1)
    const fridgeRow = screen.getByTestId('kabelplan-row-e-dc-fridge');
    const warnIcon = within(fridgeRow).getByRole('img', { name: 'Spannungsfall überschritten' });
    expect(warnIcon).toBeInTheDocument();

    // Warn- und Hinweisgründe sowie Endpunkte/Anschlüsse sind sichtbar ohne Hover-title (SC 2.1.1)
    const statusBadge = within(fridgeRow).getByTestId('kabelplan-status-e-dc-fridge');
    expect(statusBadge).not.toHaveAttribute('title');
    expect(statusBadge.className).toContain('break-words');
    expect(fridgeRow.querySelectorAll('[title]')).toHaveLength(0);
    expect(fridgeRow).toHaveTextContent('Länge ist Planungsannahme');

    // Fokus kehrt beim Schließen über die Schließen-Schaltfläche zur Auslöse-Schaltfläche zurück (SC 2.4.3)
    const closeBtn = screen.getByTestId('kabelplan-close');
    closeBtn.focus();
    fireEvent.click(closeBtn);
    expect(usePlannerStore.getState().isKabelplanOpen).toBe(false);
    expect(triggerRef.current).toHaveFocus();
  });

  it('nutzt im phoneSheet-Modus ebenfalls explizite Auswahl-Buttons ohne aria-selected/tabIndex auf li und role="img" auf Warn-SVGs', () => {
    render(<KabelplanDrawer phoneSheet />);

    const fridgeCard = screen.getByTestId('kabelplan-row-e-dc-fridge');
    expect(fridgeCard).not.toHaveAttribute('aria-selected');
    expect(fridgeCard).not.toHaveAttribute('tabindex');
    expect(fridgeCard.querySelectorAll('[title]')).toHaveLength(0);

    const selectButton = within(fridgeCard).getByTestId('kabelplan-select-e-dc-fridge');
    expect(selectButton).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(selectButton);
    expect(selectButton).toHaveAttribute('aria-pressed', 'true');

    expect(within(fridgeCard).getByRole('img', { name: 'Spannungsfall überschritten' })).toBeInTheDocument();
  });

  it('überspringt die Fokus-Rückkehr, wenn das Ziel deaktiviert ist', () => {
    render(
      <div>
        <button type="button" data-testid="action-kabelplan" disabled>
          Kabelplan
        </button>
        <KabelplanDrawer />
      </div>
    );

    const closeBtn = screen.getByTestId('kabelplan-close');
    closeBtn.focus();
    fireEvent.click(closeBtn);
    expect(screen.getByTestId('action-kabelplan')).not.toHaveFocus();
  });

  it('rendert genau eine höfliche Status-Live-Region im Desktop-Modus, startet still und meldet Trefferzahlen inkl. 0-Treffer ohne Fokusverlust', () => {
    const { container } = render(<KabelplanDrawer />);

    const liveRegions = container.querySelectorAll('[role="status"][aria-live="polite"][aria-atomic="true"]');
    expect(liveRegions).toHaveLength(1);
    const liveRegion = screen.getByTestId('kabelplan-filter-status');
    expect(liveRegion).toHaveClass('sr-only');
    expect(liveRegion.textContent).toBe('');

    // Singular: 1 Leitung (Warnungen)
    const warningsBtn = screen.getByTestId('kabelplan-filter-warnings');
    warningsBtn.focus();
    fireEvent.click(warningsBtn);
    expect(warningsBtn).toHaveFocus();
    expect(liveRegion.textContent).toBe('Filter Warnungen: 1 Leitung angezeigt.');

    // Wiederholter Klick auf denselben Filter erzwingt DOM-Textänderung via NBSP
    fireEvent.click(warningsBtn);
    expect(warningsBtn).toHaveFocus();
    expect(liveRegion.textContent).toBe('Filter Warnungen: 1 Leitung angezeigt.\u00A0');

    // 0 Treffer (Hinweise: keine reine Hinweis-Leitung im Standard-Fixture)
    const hintsBtn = screen.getByTestId('kabelplan-filter-hints');
    hintsBtn.focus();
    fireEvent.click(hintsBtn);
    expect(hintsBtn).toHaveFocus();
    expect(liveRegion.textContent).toBe('Filter Hinweise: 0 Leitungen angezeigt.');

    // Plural: Alle (4 Leitungen)
    const allBtn = screen.getByTestId('kabelplan-filter-all');
    allBtn.focus();
    fireEvent.click(allBtn);
    expect(allBtn).toHaveFocus();
    expect(liveRegion.textContent).toBe('Filter Alle: 4 Leitungen angezeigt.');
  });

  it('rendert im phoneSheet-Modus ebenfalls genau eine stille Status-Live-Region und meldet Filteränderungen ohne Fokusverlust', () => {
    const { container } = render(<KabelplanDrawer phoneSheet />);

    const liveRegions = container.querySelectorAll('[role="status"][aria-live="polite"][aria-atomic="true"]');
    expect(liveRegions).toHaveLength(1);
    const liveRegion = screen.getByTestId('kabelplan-filter-status');
    expect(liveRegion.textContent).toBe('');

    const dcBtn = screen.getByTestId('kabelplan-filter-DC_12V');
    dcBtn.focus();
    fireEvent.click(dcBtn);
    expect(dcBtn).toHaveFocus();
    expect(liveRegion.textContent).toBe('Filter 12 V DC: 2 Leitungen angezeigt.');

    const acBtn = screen.getByTestId('kabelplan-filter-AC_230V');
    acBtn.focus();
    fireEvent.click(acBtn);
    expect(acBtn).toHaveFocus();
    expect(liveRegion.textContent).toBe('Filter 230 V AC: 1 Leitung angezeigt.');
  });

  it('behält bei Klick auf einen gebündelten Rückleiter den Einlinienplan aktiv (auch beim Rücksprung aus Stromkreise)', () => {
    const focusListener = vi.fn();
    const feedbackListener = vi.fn();
    window.addEventListener('planner-focus-element', focusListener);
    window.addEventListener('planner-action-feedback', feedbackListener);

    act(() => {
      usePlannerStore.setState({
        viewMode: 'electric',
        planView: 'single-line',
        lastCanvasView: 'single-line',
        electricalRevision: 77,
        nodes: [
          {
            id: 'bat-1',
            type: 'battery',
            position: { x: 0, y: 0 },
            data: { label: 'Aufbaubatterie', capacity: 200 },
          },
          {
            id: 'bus-plus',
            type: 'busbar',
            position: { x: 200, y: 0 },
            data: { label: 'Plus-Schiene' },
          },
          {
            id: 'bus-minus',
            type: 'busbar',
            position: { x: 200, y: 180 },
            data: { label: 'Minus-Schiene' },
          },
          {
            id: 'c-1',
            type: 'consumer',
            position: { x: 420, y: 80 },
            data: { label: 'Kühlbox', watts: 45 },
          },
        ],
        edges: [
          {
            id: 'e-bat-plus',
            source: 'bat-1',
            sourceHandle: 'plus',
            target: 'bus-plus',
            targetHandle: 'plus',
            data: { edgeDomain: 'DC_12V', crossSection: 35, fuseSize: 150, length: 1.5 },
          },
          {
            id: 'e-bat-minus',
            source: 'bat-1',
            sourceHandle: 'minus',
            target: 'bus-minus',
            targetHandle: 'minus',
            data: { edgeDomain: 'DC_12V', crossSection: 35, length: 1.5 },
          },
          {
            id: 'e-c1-plus',
            source: 'bus-plus',
            sourceHandle: 'plus',
            target: 'c-1',
            targetHandle: 'plus',
            data: { edgeDomain: 'DC_12V', crossSection: 4, fuseSize: 15, length: 2.5 },
          },
          {
            id: 'e-c1-minus',
            source: 'bus-minus',
            sourceHandle: 'minus',
            target: 'c-1',
            targetHandle: 'minus',
            data: { edgeDomain: 'DC_12V', crossSection: 4, length: 2.5 },
          },
        ],
      });
    });

    try {
      render(<KabelplanDrawer />);
      fireEvent.click(screen.getByTestId('kabelplan-row-e-c1-minus'));

      expect(usePlannerStore.getState().planView).toBe('single-line');
      expect(usePlannerStore.getState().selectedEdges[0]?.id).toBe('e-c1-minus');
      expect(focusListener).toHaveBeenCalledTimes(1);
      expect(feedbackListener).not.toHaveBeenCalled();

      // From circuits view with lastCanvasView === 'single-line', clicking a bundled return cable returns to single-line.
      act(() => {
        usePlannerStore.getState().setPlanView('circuits');
      });
      expect(usePlannerStore.getState().planView).toBe('circuits');
      expect(usePlannerStore.getState().lastCanvasView).toBe('single-line');

      fireEvent.click(screen.getByTestId('kabelplan-row-e-c1-minus'));
      expect(usePlannerStore.getState().planView).toBe('single-line');
      expect(usePlannerStore.getState().selectedEdges[0]?.id).toBe('e-c1-minus');
      expect(feedbackListener).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('planner-focus-element', focusListener);
      window.removeEventListener('planner-action-feedback', feedbackListener);
    }
  });

  it('rendert unverifizierbaren Spannungsfall als Gedankenstrich und sortiert null-Werte hinter Zahlen', () => {
    act(() => {
      const store = usePlannerStore.getState();
      store.setNodes([
        {
          id: 'b12',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Batterie 12V', nominalVoltage: 12.8, chemistry: 'LiFePO4' },
        },
        {
          id: 'b24',
          type: 'battery',
          position: { x: 0, y: 120 },
          data: { label: 'Batterie 24V', nominalVoltage: 25.6, chemistry: 'LiFePO4' },
        },
        {
          id: 'bus',
          type: 'busbar',
          position: { x: 240, y: 60 },
          data: { label: 'Plus-Schiene' },
        },
        {
          id: 'shore-1',
          type: 'shorePower',
          position: { x: 0, y: 300 },
          data: { label: 'Landstrom CEE 230V' },
        },
        {
          id: 'ac-1',
          type: 'consumer230v',
          position: { x: 240, y: 300 },
          data: { label: 'Steckdose', watts: 1200, hours: 1 },
        },
      ]);
      store.setEdges([
        {
          id: 'e-conflict',
          source: 'b12',
          target: 'bus',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          type: 'cableEdge',
          data: { edgeDomain: 'DC_12V', length: 2, crossSection: 16 },
        },
        {
          id: 'e-conflict-2',
          source: 'b24',
          target: 'bus',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          type: 'cableEdge',
          data: { edgeDomain: 'DC_12V', length: 2, crossSection: 16 },
        },
        {
          id: 'e-ac-ok',
          source: 'shore-1',
          target: 'ac-1',
          sourceHandle: 'ac-out',
          targetHandle: 'ac-in',
          type: 'cableEdge',
          data: {
            edgeDomain: 'AC_230V',
            length: 2,
            crossSection: 2.5,
            fuseSize: 16,
            acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
          },
        },
      ]);
    });

    render(<KabelplanDrawer />);

    const conflictRow = screen.getByTestId('kabelplan-row-e-conflict');
    expect(conflictRow).toHaveTextContent('—');
    expect(conflictRow).not.toHaveTextContent('— %');
    expect(screen.getByTestId('kabelplan-status-e-conflict')).toHaveTextContent('Spannungskonflikt');

    const sortBtn = screen.getByRole('button', { name: /ΔU \(%\)/ });
    // Ascending: numeric AC row first, null DC conflict rows after
    fireEvent.click(sortBtn);
    const ascRows = screen.getAllByTestId(/^kabelplan-row-/);
    expect(ascRows[0]).toHaveAttribute('data-testid', 'kabelplan-row-e-ac-ok');

    // Descending: numeric AC row STILL before null DC conflict rows
    fireEvent.click(sortBtn);
    const descRows = screen.getAllByTestId(/^kabelplan-row-/);
    expect(descRows[0]).toHaveAttribute('data-testid', 'kabelplan-row-e-ac-ok');
  });

  it('reserviert mindestens 960 px Tabellenbreite und 172 px für die Verbindung-Spalte auf Desktop und lässt die Tabelle im phoneSheet-Modus weg', () => {
    const { unmount } = render(<KabelplanDrawer />);

    const scrollContainer = screen.getByTestId('kabelplan-scroll-container');
    expect(scrollContainer).toHaveClass('overflow-auto');

    const table = screen.getByRole('table', { name: 'Kabelplan' });
    expect(table).toHaveClass('w-full', 'min-w-[960px]', 'table-fixed');

    const connectionHeader = screen.getByRole('columnheader', { name: /Verbindung/ });
    expect(connectionHeader).toHaveClass('min-w-[172px]');

    unmount();

    render(<KabelplanDrawer phoneSheet />);
    expect(screen.queryByRole('table', { name: 'Kabelplan' })).not.toBeInTheDocument();
    expect(screen.getByTestId('kabelplan-card-list')).toBeInTheDocument();
  });

  it('fokussiert im phoneSheet-Modus beim Öffnen den Drawer, bricht in LengthCellInput beim ersten Escape nur den Entwurf ab und stellt beim zweiten Escape den Fokus auf action-kabelplan wieder her', () => {
    act(() => {
      usePlannerStore.getState().setKabelplanOpen(false);
    });

    function MobileKabelplanHost() {
      const isOpen = usePlannerStore((state) => state.isKabelplanOpen);
      const setOpen = usePlannerStore((state) => state.setKabelplanOpen);
      return (
        <div>
          {!isOpen && (
            <button type="button" data-testid="action-kabelplan" onClick={() => setOpen(true)}>
              Kabelplan
            </button>
          )}
          {isOpen && <KabelplanDrawer phoneSheet />}
        </div>
      );
    }

    render(<MobileKabelplanHost />);
    const trigger = screen.getByTestId('action-kabelplan');
    trigger.focus();
    fireEvent.click(trigger);

    const drawer = screen.getByTestId('kabelplan-drawer');
    expect(drawer).toHaveAttribute('tabindex', '-1');
    expect(document.activeElement).toBe(drawer);

    const lengthInput = screen.getByTestId('kabelplan-length-e-dc-fridge');
    act(() => {
      lengthInput.focus();
    });
    fireEvent.change(lengthInput, { target: { value: '9,5' } });

    // Erstes Escape im Längenfeld bricht nur den Entwurf ab und hält das Blatt offen
    fireEvent.keyDown(lengthInput, { key: 'Escape', bubbles: true });
    expect(screen.getByTestId('kabelplan-drawer')).toBeInTheDocument();

    // Zweites Escape schließt den mobilen Kabelplan und gibt den Fokus an action-kabelplan zurück
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('kabelplan-drawer')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('action-kabelplan'));
  });
});
