import { useRef, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Edge } from '@xyflow/react';
import { describe, expect, it, vi } from 'vitest';
import type { PlannerFlowNode } from '@/components/nodes/types';
import type { CableEdgeData } from '@/lib/domain/cableEdgeData';
import { SizingHandoffBar } from './SizingHandoffBar';

describe('SizingHandoffBar (inverter handoff)', () => {
  const inverterHandoff = {
    inverter: {
      continuousWatts: 220,
      peakSurgeWatts: 700,
      dcInputAmps: 23,
      systemVoltageV: 12,
      updatedAt: 1000,
    },
  };

  it('shows new inverter preview and Übernehmen button when no inverter node exists', () => {
    render(
      <SizingHandoffBar
        handoff={inverterHandoff}
        calculatedSolarWatts={0}
        nodes={[]}
        onApply={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(screen.getByText('Wechselrichter:')).toBeInTheDocument();
    expect(screen.getByText('neu: 220 W (700 W Spitze)')).toBeInTheDocument();
    expect(screen.getByTestId('sizing-handoff-apply')).toHaveTextContent('Übernehmen');
  });

  it('compares against existing inverter node continuousPower when present', () => {
    const existingNodes: PlannerFlowNode[] = [
      {
        id: 'inv-1',
        type: 'inverter' as const,
        position: { x: 0, y: 0 },
        data: { label: '500W Inverter', continuousPower: 500, watts: 500 },
      },
    ];

    render(
      <SizingHandoffBar
        handoff={inverterHandoff}
        calculatedSolarWatts={0}
        nodes={existingNodes}
        onApply={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(screen.getByText('500 W → 220 W (700 W Spitze)')).toBeInTheDocument();
    expect(screen.getByTestId('sizing-handoff-apply')).toHaveTextContent('Übernehmen');
  });

  it('shows inline voltage conflict banner and defaults to keep-schematic until user confirms 24 V', () => {
    const onApply = vi.fn();
    const nodes: PlannerFlowNode[] = [
      {
        id: 'bat-1',
        type: 'battery' as const,
        position: { x: 0, y: 0 },
        data: { label: 'Aufbaubatterie', capacity: 100, nominalVoltage: 12, role: 'house' },
      },
    ];

    render(
      <SizingHandoffBar
        handoff={{
          battery: {
            recommendedNominalAh: 200,
            chemistry: 'LiFePO4',
            systemVoltageV: 24,
            chargeCurrentA: 40,
            dailyEnergyWh: 2400,
            autonomyDays: 2,
            updatedAt: 1000,
          },
        }}
        calculatedSolarWatts={0}
        nodes={nodes}
        onApply={onApply}
        onDismiss={vi.fn()}
      />
    );

    expect(screen.getByTestId('sizing-handoff-voltage-conflict')).toHaveTextContent(
      'Spannungskonflikt: Rechner 24 V vs. Plan 12 V'
    );
    expect(screen.getByTestId('voltage-policy-keep')).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByTestId('sizing-handoff-apply'));
    expect(onApply).toHaveBeenLastCalledWith({ voltagePolicy: 'keep-schematic', targetEdgeId: null });

    fireEvent.click(screen.getByTestId('voltage-policy-apply'));
    expect(screen.getByTestId('voltage-policy-apply')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByTestId('sizing-handoff-apply'));
    expect(onApply).toHaveBeenLastCalledWith({ voltagePolicy: 'apply-handoff', targetEdgeId: null });
  });

  it('preselects the selected DC cable edge and applies cable handoff to chosen edge', () => {
    const onApply = vi.fn();
    const nodes: PlannerFlowNode[] = [
      {
        id: 'bat-1',
        type: 'battery' as const,
        position: { x: 0, y: 0 },
        data: { designator: 'BAT-G1.2', nominalVoltage: 12 },
      },
      { id: 'bus-1', type: 'busbar' as const, position: { x: 100, y: 0 }, data: { designator: 'BUS-W1' } },
      { id: 'inv-1', type: 'inverter' as const, position: { x: 200, y: 0 }, data: { designator: 'INV-U1' } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      { id: 'e-1', source: 'bat-1', target: 'bus-1', data: { edgeDomain: 'DC_12V', crossSection: 10 } },
      {
        id: 'e-2',
        source: 'bus-1',
        target: 'inv-1',
        selected: true,
        data: { edgeDomain: 'DC_12V', crossSection: 25 },
      },
    ];

    render(
      <SizingHandoffBar
        handoff={{
          cable: {
            currentA: 60,
            lengthM: 2,
            crossSectionMm2: 16,
            fuseA: 80,
            maxFuseA: 80,
            voltageDropPercent: 1.5,
            criterion: 'voltageDrop',
            updatedAt: 1000,
          },
        }}
        calculatedSolarWatts={0}
        nodes={nodes}
        edges={edges}
        onApply={onApply}
        onDismiss={vi.fn()}
      />
    );

    const select = screen.getByTestId('sizing-handoff-target-cable') as HTMLSelectElement;
    expect(select.value).toBe('e-2');
    expect(screen.getByTestId('sizing-handoff-apply')).toHaveTextContent('Übernehmen');

    fireEvent.change(select, { target: { value: 'e-1' } });
    fireEvent.click(screen.getByTestId('sizing-handoff-apply'));
    expect(onApply).toHaveBeenLastCalledWith({ targetEdgeId: 'e-1' });

    fireEvent.change(select, { target: { value: '' } });
    expect(screen.getByTestId('sizing-handoff-apply')).toHaveTextContent('Verstanden');
  });

  it('labels cable handoff as an explicit reference note when no DC cable exists', () => {
    render(
      <SizingHandoffBar
        handoff={{
          voltageDrop: {
            currentA: 12,
            lengthM: 4,
            crossSectionMm2: 4,
            dropV: 0.4,
            dropPercent: 3.2,
            recommendedCrossSectionMm2: 6,
            verdict: 'verstoss',
            updatedAt: 1000,
          },
        }}
        calculatedSolarWatts={0}
        nodes={[]}
        edges={[]}
        onApply={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(screen.getByTestId('sizing-handoff-cable-reference-note')).toHaveTextContent(
      'Hinweis · kein DC-Kabel im Plan'
    );
    expect(screen.queryByTestId('sizing-handoff-target-cable')).not.toBeInTheDocument();
    expect(screen.getByTestId('sizing-handoff-apply')).toHaveTextContent('Verstanden');
  });

  it('previews converted battery Ah under keep-schematic and switches to raw handoff Ah under apply-handoff', () => {
    const nodes: PlannerFlowNode[] = [
      {
        id: 'bat-1',
        type: 'battery' as const,
        position: { x: 0, y: 0 },
        data: { label: 'Aufbaubatterie', capacity: 100, nominalVoltage: 12.8, role: 'house' },
      },
    ];

    render(
      <SizingHandoffBar
        handoff={{
          battery: {
            recommendedNominalAh: 112,
            chemistry: 'LiFePO4',
            systemVoltageV: 48,
            chargeCurrentA: 30,
            dailyEnergyWh: 2688,
            autonomyDays: 2,
            updatedAt: 1000,
          },
        }}
        calculatedSolarWatts={0}
        nodes={nodes}
        onApply={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(screen.getByText('100 Ah → 420 Ah LiFePO4')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('voltage-policy-apply'));
    expect(screen.getByText('100 Ah → 112 Ah LiFePO4')).toBeInTheDocument();
  });

  it('previews recomputed cable gauge and fuse change for 48 V cable handoff on 12.8 V schematic', () => {
    const nodes: PlannerFlowNode[] = [
      {
        id: 'bat-1',
        type: 'battery' as const,
        position: { x: 0, y: 0 },
        data: { designator: 'BAT-1', nominalVoltage: 12.8, role: 'house' },
      },
      { id: 'bus-1', type: 'busbar' as const, position: { x: 100, y: 0 }, data: { designator: 'BUS-1' } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-1',
        source: 'bat-1',
        target: 'bus-1',
        selected: true,
        data: { edgeDomain: 'DC_12V', crossSection: 16, fuseSize: 40 },
      },
    ];

    render(
      <SizingHandoffBar
        handoff={{
          cable: {
            currentA: 30,
            lengthM: 6,
            crossSectionMm2: 10,
            fuseA: 32,
            maxFuseA: 32,
            voltageDropPercent: 1.34,
            criterion: 'ampacity',
            systemVoltageV: 48,
            updatedAt: 1000,
          },
        }}
        calculatedSolarWatts={0}
        nodes={nodes}
        edges={edges}
        onApply={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(screen.getByTestId('sizing-handoff-voltage-conflict')).toHaveTextContent(
      'Spannungskonflikt: Rechner 48 V vs. Plan 12 V'
    );
    expect(screen.getByTestId('sizing-handoff-cable-section')).toHaveTextContent('25,0 mm²');

    fireEvent.click(screen.getByTestId('voltage-policy-apply'));
    expect(screen.getByTestId('sizing-handoff-cable-section')).toHaveTextContent('10,0 mm² · 32 A (48 V)');
    expect(screen.getByTestId('sizing-handoff-fuse-change')).toHaveTextContent('40 A → 32 A');
  });

  it('warns when recomputed cable exceeds 70 mm² range and when voltageDrop shrinks cable below existing fuse', () => {
    const nodes: PlannerFlowNode[] = [
      {
        id: 'bat-1',
        type: 'battery' as const,
        position: { x: 0, y: 0 },
        data: { designator: 'BAT-1', nominalVoltage: 12.8, role: 'house' },
      },
      { id: 'bus-1', type: 'busbar' as const, position: { x: 100, y: 0 }, data: { designator: 'BUS-1' } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-1',
        source: 'bat-1',
        target: 'bus-1',
        selected: true,
        data: { edgeDomain: 'DC_12V', crossSection: 16, fuseSize: 40 },
      },
    ];

    const { unmount } = render(
      <SizingHandoffBar
        handoff={{
          cable: {
            currentA: 150,
            lengthM: 15,
            crossSectionMm2: 95,
            fuseA: 150,
            maxFuseA: 150,
            voltageDropPercent: 1.5,
            criterion: 'ampacity',
            systemVoltageV: 48,
            updatedAt: 1000,
          },
        }}
        calculatedSolarWatts={0}
        nodes={nodes}
        edges={edges}
        onApply={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(screen.getByTestId('sizing-handoff-cable-exceeds-range')).toHaveTextContent('Normreihe');
    expect(screen.getByTestId('sizing-handoff-apply')).toHaveTextContent('Verstanden');
    unmount();

    render(
      <SizingHandoffBar
        handoff={{
          voltageDrop: {
            currentA: 20,
            lengthM: 3,
            crossSectionMm2: 10,
            dropV: 0.21,
            dropPercent: 1.78,
            recommendedCrossSectionMm2: 10,
            verdict: 'planungsgrenze',
            systemVoltageV: 12,
            updatedAt: 1000,
          },
        }}
        calculatedSolarWatts={0}
        nodes={nodes}
        edges={edges}
        onApply={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(screen.getByTestId('sizing-handoff-fuse-change')).toHaveTextContent('40 A → 32 A');
  });

  it('shows clean German out-of-range warning for stale voltageDrop handoff with null recommendation and no voltage conflict', () => {
    const onApply = vi.fn();
    const nodes: PlannerFlowNode[] = [
      {
        id: 'bat-1',
        type: 'battery' as const,
        position: { x: 0, y: 0 },
        data: { designator: 'BAT-1', nominalVoltage: 12.8, role: 'house' },
      },
      { id: 'bus-1', type: 'busbar' as const, position: { x: 100, y: 0 }, data: { designator: 'BUS-1' } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-1',
        source: 'bat-1',
        target: 'bus-1',
        selected: true,
        data: { edgeDomain: 'DC_12V', crossSection: 16, fuseSize: 40 },
      },
    ];

    render(
      <SizingHandoffBar
        handoff={{
          voltageDrop: {
            currentA: 200,
            lengthM: 10,
            crossSectionMm2: 2.5,
            dropV: 28.57,
            dropPercent: 238.1,
            recommendedCrossSectionMm2: null,
            verdict: 'kritisch',
            systemVoltageV: 12,
            updatedAt: 1000,
          },
        }}
        calculatedSolarWatts={0}
        nodes={nodes}
        edges={edges}
        onApply={onApply}
        onDismiss={vi.fn()}
      />
    );

    const alert = screen.getByTestId('sizing-handoff-cable-exceeds-range');
    expect(alert).toHaveTextContent('Bei 12 V überschreitet diese Leitung');
    expect(alert).toHaveTextContent('Normreihe');
    expect(alert).toHaveTextContent(
      'Leitung aufteilen, Strecke verkürzen oder eine höhere Spannungsebene prüfen.'
    );
    expect(alert.textContent).not.toContain('auf  V');
    expect(screen.queryByTestId('sizing-handoff-fuse-change')).not.toBeInTheDocument();
    expect(screen.getByTestId('sizing-handoff-apply')).toHaveTextContent('Verstanden');

    fireEvent.click(screen.getByTestId('sizing-handoff-apply'));
    expect(onApply).toHaveBeenLastCalledWith({ targetEdgeId: null });
  });

  it('rendert docked-desktop kompakt mit Spannungskonflikt-Steuerung und docked-mobile mit Minimieren-Button', () => {
    const onApply = vi.fn();
    const onMinimize = vi.fn();
    const nodes: PlannerFlowNode[] = [
      {
        id: 'bat-1',
        type: 'battery' as const,
        position: { x: 0, y: 0 },
        data: { label: 'Aufbaubatterie', capacity: 100, nominalVoltage: 12, role: 'house' },
      },
    ];
    const handoff = {
      battery: {
        recommendedNominalAh: 125,
        chemistry: 'LiFePO4' as const,
        systemVoltageV: 24,
        chargeCurrentA: 40,
        dailyEnergyWh: 2400,
        autonomyDays: 2,
        updatedAt: 1000,
      },
    };

    const { unmount } = render(
      <SizingHandoffBar
        variant="docked-desktop"
        handoff={handoff}
        calculatedSolarWatts={0}
        nodes={nodes}
        onApply={onApply}
        onDismiss={vi.fn()}
      />
    );

    expect(screen.getByTestId('sizing-handoff-bar')).toHaveAttribute('data-variant', 'docked-desktop');
    expect(screen.getByTestId('sizing-handoff-voltage-conflict')).toHaveTextContent(
      'Spannungskonflikt: Rechner 24 V vs. Plan 12 V'
    );
    fireEvent.click(screen.getByTestId('voltage-policy-apply'));
    fireEvent.click(screen.getByTestId('sizing-handoff-apply'));
    expect(onApply).toHaveBeenCalledWith({ voltagePolicy: 'apply-handoff', targetEdgeId: null });
    unmount();

    render(
      <SizingHandoffBar
        variant="docked-mobile"
        handoff={handoff}
        calculatedSolarWatts={0}
        nodes={nodes}
        onApply={vi.fn()}
        onDismiss={vi.fn()}
        onMinimize={onMinimize}
      />
    );

    expect(screen.getByTestId('sizing-handoff-bar')).toHaveAttribute('data-variant', 'docked-mobile');
    fireEvent.click(screen.getByTestId('sizing-handoff-minimize'));
    expect(onMinimize).toHaveBeenCalledTimes(1);
  });

  it('rendert Zielkabel-Auswahl über NativeSelect ohne outline-none mit Label-Verknüpfung in Desktop- und Mobilvariante', () => {
    const nodes: PlannerFlowNode[] = [
      {
        id: 'bat-1',
        type: 'battery' as const,
        position: { x: 0, y: 0 },
        data: { designator: 'BAT-1', nominalVoltage: 12 },
      },
      { id: 'bus-1', type: 'busbar' as const, position: { x: 100, y: 0 }, data: { designator: 'BUS-1' } },
    ];
    const edges: Edge<CableEdgeData>[] = [
      { id: 'e-1', source: 'bat-1', target: 'bus-1', data: { edgeDomain: 'DC_12V', crossSection: 10 } },
    ];
    const cableHandoff = {
      cable: {
        currentA: 40,
        lengthM: 2,
        crossSectionMm2: 16,
        fuseA: 50,
        maxFuseA: 50,
        voltageDropPercent: 1.2,
        criterion: 'voltageDrop' as const,
        updatedAt: 1000,
      },
    };

    for (const variant of ['docked-desktop', 'docked-mobile'] as const) {
      const { unmount } = render(
        <SizingHandoffBar
          variant={variant}
          handoff={cableHandoff}
          calculatedSolarWatts={0}
          nodes={nodes}
          edges={edges}
          onApply={vi.fn()}
          onDismiss={vi.fn()}
        />
      );

      const select = screen.getByRole('combobox', { name: 'Zielkabel:' }) as HTMLSelectElement;
      expect(select).toBe(screen.getByTestId('sizing-handoff-target-cable'));
      expect(select).toHaveAttribute('data-slot', 'native-select');
      expect(select.className).toContain('min-h-11');
      expect(select.className).toContain('focus-visible:ring-2');
      expect(select.className).not.toContain('outline-none');
      expect(select.className).not.toContain('focus:outline-none');
      unmount();
    }
  });

  it('previews Powerstation (EcoFlow DELTA 2 Max) updates by default and toggles to discrete nodes', () => {
    const onApply = vi.fn();
    const nodes: PlannerFlowNode[] = [
      {
        id: 'ps-1',
        type: 'powerstation' as const,
        position: { x: 0, y: 0 },
        data: {
          label: 'EcoFlow DELTA 2 Max',
          capacityWh: 2048,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          continuousPower: 2400,
          watts: 2400,
        },
      },
    ];
    const handoff = {
      battery: {
        recommendedNominalAh: 250,
        chemistry: 'LiFePO4' as const,
        systemVoltageV: 12 as const,
        chargeCurrentA: 50,
        dailyEnergyWh: 1800,
        autonomyDays: 2,
        updatedAt: 1000,
      },
      inverter: {
        continuousWatts: 3000,
        peakSurgeWatts: 6000,
        dcInputAmps: 270,
        systemVoltageV: 12 as const,
        updatedAt: 1001,
      },
    };

    render(
      <SizingHandoffBar
        variant="docked-desktop"
        handoff={handoff}
        calculatedSolarWatts={0}
        nodes={nodes}
        onApply={onApply}
        onDismiss={vi.fn()}
      />
    );

    const updateBtn = screen.getByTestId('powerstation-target-update');
    const discreteBtn = screen.getByTestId('powerstation-target-discrete');
    expect(updateBtn).toHaveAttribute('aria-pressed', 'true');
    expect(discreteBtn).toHaveAttribute('aria-pressed', 'false');
    expect(updateBtn.className).toContain('min-h-11');
    expect(discreteBtn.className).toContain('min-h-11');

    expect(screen.getByText('Powerstation (EcoFlow DELTA 2 Max) · Kapazität:')).toBeInTheDocument();
    expect(screen.getByText('2.048 Wh → 3.000 Wh LiFePO4')).toBeInTheDocument();
    expect(screen.getByText('Powerstation (EcoFlow DELTA 2 Max) · AC:')).toBeInTheDocument();
    expect(screen.getByText('2.400 W → 3.000 W (6.000 W Spitze)')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('sizing-handoff-apply'));
    expect(onApply).toHaveBeenLastCalledWith({
      targetEdgeId: null,
      powerstationTarget: 'powerstation',
    });

    fireEvent.click(discreteBtn);
    expect(discreteBtn).toHaveAttribute('aria-pressed', 'true');
    expect(updateBtn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Batterie:')).toBeInTheDocument();
    expect(screen.getByText('neu: 250 Ah LiFePO4')).toBeInTheDocument();
    expect(screen.getByText('Wechselrichter:')).toBeInTheDocument();
    expect(screen.getByText('neu: 3.000 W (6.000 W Spitze)')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('sizing-handoff-apply'));
    expect(onApply).toHaveBeenLastCalledWith({
      targetEdgeId: null,
      powerstationTarget: 'discrete',
    });
  });

  it('shows German datasheet reset notice when upgrading a preset solar panel to a different wattage and hides it when unchanged', () => {
    const presetSolarNodes: PlannerFlowNode[] = [
      {
        id: 'sol-1',
        type: 'solar' as const,
        position: { x: 0, y: 0 },
        data: {
          label: 'Victron BlueSolar 115W Mono',
          presetId: 'victron-bluesolar-115w-mono',
          watts: 115,
          vmp: 19.0,
          amps: 6.04,
          voc: 23.32,
          isc: 6.61,
          tempCoefficient: -0.0035,
        },
      },
    ];

    const { rerender } = render(
      <SizingHandoffBar
        handoff={{
          solar: {
            recommendedPeakWatts: 400,
            panelWatts: 200,
            panelCount: 2,
            expectedChargeCurrentA: 25,
            winterDesign: false,
            updatedAt: 1000,
          },
        }}
        calculatedSolarWatts={0}
        nodes={presetSolarNodes}
        onApply={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    const notice = screen.getByTestId('sizing-handoff-datasheet-reset');
    expect(notice).toHaveTextContent('Modell-Datenblattwerte');
    expect(notice).toHaveTextContent('Solarmodul (Victron BlueSolar 115W Mono)');

    // Same wattage re-apply keeps datasheet values -> no reset notice
    rerender(
      <SizingHandoffBar
        handoff={{
          solar: {
            recommendedPeakWatts: 115,
            panelWatts: 115,
            panelCount: 1,
            expectedChargeCurrentA: 8,
            winterDesign: false,
            updatedAt: 1001,
          },
        }}
        calculatedSolarWatts={0}
        nodes={presetSolarNodes}
        onApply={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(screen.queryByTestId('sizing-handoff-datasheet-reset')).not.toBeInTheDocument();
  });

  it('lists affected preset battery, inverter, and voltage-converted components in the datasheet reset notice', () => {
    const presetNodes: PlannerFlowNode[] = [
      {
        id: 'bat-1',
        type: 'battery' as const,
        position: { x: 0, y: 0 },
        data: {
          label: 'Liontron LX Smart BMS 12,8V 100Ah',
          presetId: 'liontron-lx-smart-12-100',
          manufacturer: 'Liontron',
          model: 'LX Smart BMS 12,8V 100Ah LiFePO4',
          capacity: 100,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          role: 'house',
        },
      },
      {
        id: 'inv-1',
        type: 'inverter' as const,
        position: { x: 200, y: 0 },
        data: {
          label: 'Victron MultiPlus 12/1600/70',
          presetId: 'victron-multiplus-12-1600-70',
          manufacturer: 'Victron Energy',
          model: 'MultiPlus 12/1600/70-16',
          continuousPower: 1300,
          surgePower: 2800,
          nominalVoltage: 12,
        },
      },
    ];

    render(
      <SizingHandoffBar
        handoff={{
          battery: {
            recommendedNominalAh: 100,
            chemistry: 'LiFePO4',
            systemVoltageV: 24,
            chargeCurrentA: 40,
            dailyEnergyWh: 2400,
            autonomyDays: 2,
            updatedAt: 1000,
          },
        }}
        calculatedSolarWatts={0}
        nodes={presetNodes}
        onApply={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    // Under keep-schematic (12.8 V), 100 Ah @ 24 V scales to 190 Ah -> battery changes, inverter untouched
    const noticeKeep = screen.getByTestId('sizing-handoff-datasheet-reset');
    expect(noticeKeep).toHaveTextContent('Aufbaubatterie (Liontron LX Smart BMS 12,8V 100Ah)');
    expect(noticeKeep).not.toHaveTextContent('Wechselrichter');

    // Switching to apply-handoff (24 V conversion) also flags the preset 12 V inverter
    fireEvent.click(screen.getByTestId('voltage-policy-apply'));
    const noticeConvert = screen.getByTestId('sizing-handoff-datasheet-reset');
    expect(noticeConvert).toHaveTextContent(
      'Aufbaubatterie (Liontron LX Smart BMS 12,8V 100Ah) und Wechselrichter (Victron MultiPlus 12/1600/70)'
    );
  });

  it.each([
    ['docked-desktop', 'sizing-handoff-dismiss'],
    ['docked-desktop', 'sizing-handoff-apply'],
    ['docked-mobile', 'sizing-handoff-minimize'],
    ['docked-mobile', 'sizing-handoff-dismiss'],
    ['docked-mobile', 'sizing-handoff-apply'],
  ] as const)(
    'stellt den Tastaturfokus bei %s (%s) über resolveReturnFocus statt document.body wieder her',
    (variant, buttonTestId) => {
      function Harness() {
        const [visible, setVisible] = useState(true);
        const returnTargetRef = useRef<HTMLButtonElement>(null);
        return (
          <main id="main" tabIndex={-1}>
            <button ref={returnTargetRef} type="button" data-testid="sizing-return-target">
              Canvas-Ziel
            </button>
            <button type="button" data-testid="sizing-external-btn">
              Außen
            </button>
            {visible && (
              <SizingHandoffBar
                variant={variant}
                handoff={inverterHandoff}
                calculatedSolarWatts={0}
                nodes={[]}
                onApply={() => setVisible(false)}
                onDismiss={() => setVisible(false)}
                onMinimize={variant === 'docked-mobile' ? () => setVisible(false) : undefined}
                resolveReturnFocus={() => returnTargetRef.current}
              />
            )}
          </main>
        );
      }

      render(<Harness />);
      const trigger = screen.getByTestId(buttonTestId);
      trigger.focus();
      expect(document.activeElement).toBe(trigger);

      fireEvent.click(trigger);

      expect(screen.queryByTestId('sizing-handoff-bar')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(screen.getByTestId('sizing-return-target'));
    }
  );

  it('stiehlt keinen Fokus, wenn Fokus beim Verwerfen außerhalb der SizingHandoffBar liegt', () => {
    function Harness() {
      const [visible, setVisible] = useState(true);
      return (
        <main id="main" tabIndex={-1}>
          <button type="button" data-testid="sizing-external-btn">
            Außen
          </button>
          {visible && (
            <SizingHandoffBar
              variant="docked-desktop"
              handoff={inverterHandoff}
              calculatedSolarWatts={0}
              nodes={[]}
              onApply={() => setVisible(false)}
              onDismiss={() => setVisible(false)}
            />
          )}
        </main>
      );
    }

    render(<Harness />);
    const external = screen.getByTestId('sizing-external-btn');
    external.focus();
    expect(document.activeElement).toBe(external);

    fireEvent.click(screen.getByRole('button', { name: 'Verwerfen' }));

    expect(screen.queryByTestId('sizing-handoff-bar')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(external);
  });

  it('shows roofSolar and solar side by side when both exist and differ, allowing source selection', () => {
    const onApply = vi.fn();
    const handoff = {
      solar: {
        recommendedPeakWatts: 600,
        panelWatts: 200,
        panelCount: 3,
        expectedChargeCurrentA: 36,
        winterDesign: false,
        updatedAt: 1000,
      },
      roofSolar: {
        totalWatts: 400,
        panelCount: 2,
        vehicleId: 'vw-t6-kr',
        updatedAt: 2000,
      },
    };

    render(
      <SizingHandoffBar
        handoff={handoff}
        calculatedSolarWatts={400}
        nodes={[]}
        onApply={onApply}
        onDismiss={vi.fn()}
      />
    );

    expect(screen.getByTestId('sizing-handoff-solar-comparison')).toBeInTheDocument();
    expect(screen.getByTestId('solar-source-roof')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('solar-source-calculator')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Solar (Dach-Planer):')).toBeInTheDocument();
    expect(screen.getByText('neu: 400 W')).toBeInTheDocument();
    expect(screen.getByText('(Solarrechner-Ziel: 600 Wp)')).toBeInTheDocument();

    // Switch to calculator target
    fireEvent.click(screen.getByTestId('solar-source-calculator'));
    expect(screen.getByTestId('solar-source-calculator')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Solar (Solarrechner):')).toBeInTheDocument();
    expect(screen.getByText('neu: 600 W')).toBeInTheDocument();
    expect(screen.getByText('(Dach-Planer: 400 W)')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('sizing-handoff-apply'));
    expect(onApply).toHaveBeenLastCalledWith({
      targetEdgeId: null,
      solarSource: 'solar',
    });
  });

  it('does not show solar comparison toggle when roofSolar and solar match', () => {
    render(
      <SizingHandoffBar
        handoff={{
          solar: {
            recommendedPeakWatts: 400,
            panelWatts: 200,
            panelCount: 2,
            expectedChargeCurrentA: 24,
            winterDesign: false,
            updatedAt: 1000,
          },
          roofSolar: {
            totalWatts: 400,
            panelCount: 2,
            vehicleId: 'ducato-l2h2',
            updatedAt: 2000,
          },
        }}
        calculatedSolarWatts={400}
        nodes={[]}
        onApply={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(screen.queryByTestId('sizing-handoff-solar-comparison')).not.toBeInTheDocument();
  });
});
