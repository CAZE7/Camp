import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../edges/CableEdge';
import { clearCableRoutes, publishCableRoutes } from '../edges/utils/cableRouteStore';
import type { PlannerFlowNode, TypedNode } from '../nodes/types';
import { InspectorField } from './InspectorField';
import { BatteryBankSection } from './BatteryBankSection';
import { EdgeInspector } from './EdgeInspector';
import { HardwarePresetPicker } from './HardwarePresetPicker';
import type { VoltageAwareHardwarePreset } from '../sidebar/catalog';
import {
  BatteryInspector,
  ChargerInspector,
  ComponentInfoInspector,
  Consumer230VInspector,
  ConsumerInspector,
  FuseInspector,
  InverterInspector,
  MainSwitchInspector,
  RoofSolarInspector,
  ShorePowerInspector,
  SolarInspector,
  TransferSwitchInspector,
} from './NodeInspectors';

function assertInspectorHelpAccessibility(container: HTMLElement) {
  const describedElements = Array.from(container.querySelectorAll('[aria-describedby]'));
  const referencedIds = new Set<string>();

  for (const el of describedElements) {
    const raw = el.getAttribute('aria-describedby') ?? '';
    const tokens = raw.trim().split(/\s+/).filter(Boolean);
    expect(tokens.length).toBeGreaterThan(0);

    for (const token of tokens) {
      const target = container.querySelector(`[id="${CSS.escape(token)}"]`);
      expect(target, `aria-describedby token "${token}" must resolve to a mounted element`).not.toBeNull();
      referencedIds.add(token);
    }
  }

  const fieldHelpParagraphs = Array.from(
    container.querySelectorAll('p.insp-field__help:not([data-standalone-note="true"])')
  );
  const seenHelpIds = new Set<string>();

  for (const help of fieldHelpParagraphs) {
    const id = help.getAttribute('id');
    expect(id, `Field help "${help.textContent?.slice(0, 60)}" must have an id`).toBeTruthy();
    if (!id) continue;
    expect(seenHelpIds.has(id), `Duplicate help id "${id}"`).toBe(false);
    seenHelpIds.add(id);
    expect(
      referencedIds.has(id),
      `Field help "${id}" ("${help.textContent?.slice(0, 60)}") must be referenced by a control's aria-describedby`
    ).toBe(true);
  }
}

describe('InspectorField', () => {
  it('generates deterministic help id for a single hint and passes aria-describedby to the control', () => {
    render(
      <InspectorField controlId="field-a" label="Feld A" help="Kurzer Hinweis">
        {(fieldProps) => <input {...fieldProps} type="text" />}
      </InspectorField>
    );

    const input = screen.getByLabelText('Feld A');
    expect(input).toHaveAttribute('id', 'field-a');
    expect(input).toHaveAttribute('aria-describedby', 'field-a-help');
    expect(document.getElementById('field-a-help')).toHaveTextContent('Kurzer Hinweis');
  });

  it('omits aria-describedby when no help hint is rendered', () => {
    render(
      <InspectorField controlId="field-b" label="Feld B" help={undefined}>
        {(fieldProps) => <input {...fieldProps} type="text" />}
      </InspectorField>
    );

    const input = screen.getByLabelText('Feld B');
    expect(input).toHaveAttribute('id', 'field-b');
    expect(input).not.toHaveAttribute('aria-describedby');
  });

  it('generates indexed ids for stacked hints and omits falsy entries', () => {
    const { rerender } = render(
      <InspectorField
        controlId="field-c"
        label="Feld C"
        help={['Hinweis 1', { content: 'Hinweis 2', testId: 'second-hint' }]}
      >
        {(fieldProps) => <select {...fieldProps} />}
      </InspectorField>
    );

    const select = screen.getByLabelText('Feld C');
    expect(select).toHaveAttribute('aria-describedby', 'field-c-help-1 field-c-help-2');
    expect(document.getElementById('field-c-help-1')).toHaveTextContent('Hinweis 1');
    expect(screen.getByTestId('second-hint')).toHaveAttribute('id', 'field-c-help-2');

    rerender(
      <InspectorField controlId="field-c" label="Feld C" help={['Hinweis 1', false]}>
        {(fieldProps) => <select {...fieldProps} />}
      </InspectorField>
    );

    expect(select).toHaveAttribute('aria-describedby', 'field-c-help');
    expect(document.getElementById('field-c-help')).toHaveTextContent('Hinweis 1');
    expect(document.getElementById('field-c-help-2')).toBeNull();
  });

  it('supports checkbox layout and preserves aria-describedby linking', () => {
    render(
      <InspectorField controlId="field-check" layout="checkbox" label="Aktiv" help="Checkbox-Hinweis">
        {(fieldProps) => <input {...fieldProps} type="checkbox" />}
      </InspectorField>
    );

    const checkbox = screen.getByLabelText('Aktiv');
    expect(checkbox).toHaveAttribute('id', 'field-check');
    expect(checkbox).toHaveAttribute('aria-describedby', 'field-check-help');
    expect(document.getElementById('field-check-help')).toHaveTextContent('Checkbox-Hinweis');
  });
});

describe('Inspector ARIA-Audit: alle Feldhinweise verknüpft und ohne tote IDs', () => {
  it('prüft alle NodeInspectors auf verknüpfte .insp-field__help-Hinweise', () => {
    const batteryHouse: TypedNode<'battery'> = {
      id: 'bat-1',
      type: 'battery' as const,
      position: { x: 0, y: 0 },
      data: { label: 'Aufbaubatterie', capacity: 200, chemistry: 'LiFePO4', role: 'house' },
    };
    const batteryStarter: TypedNode<'battery'> = {
      id: 'bat-starter',
      type: 'battery' as const,
      position: { x: 0, y: 0 },
      data: { label: 'Starterbatterie', capacity: 90, chemistry: 'AGM', role: 'starter' },
    };
    const consumerNode: TypedNode<'consumer'> = {
      id: 'cons-1',
      type: 'consumer' as const,
      position: { x: 0, y: 0 },
      data: { label: 'Kühlschrank', watts: 60, hours: 8 },
    };
    const mpptNode: TypedNode<'mpptController'> = {
      id: 'charger-1',
      type: 'mpptController' as const,
      position: { x: 0, y: 0 },
      data: { label: 'MPPT 100/30', amps: 30, maxPvVoltage: 100 },
    };
    const dcdcNode: TypedNode<'dcdcCharger'> = {
      id: 'dcdc-1',
      type: 'dcdcCharger' as const,
      position: { x: 0, y: 0 },
      data: { label: 'Ladebooster', amps: 30 },
    };
    const acChargerNode: TypedNode<'acBatteryCharger'> = {
      id: 'ac-chg-1',
      type: 'acBatteryCharger' as const,
      position: { x: 0, y: 0 },
      data: { label: 'Landstrom-Ladegerät', amps: 20 },
    };
    const fuseNode: TypedNode<'fuse'> = {
      id: 'fuse-1',
      type: 'fuse' as const,
      position: { x: 0, y: 0 },
      data: { label: 'Hauptsicherung', rating: 200 },
    };
    const mainSwitchNode: TypedNode<'mainSwitch'> = {
      id: 'switch-1',
      type: 'mainSwitch' as const,
      position: { x: 0, y: 0 },
      data: { label: 'Hauptschalter', rating: 250 },
    };
    const shoreNode: TypedNode<'shorePower'> = {
      id: 'shore-1',
      type: 'shorePower' as const,
      position: { x: 0, y: 0 },
      data: { label: 'Landstrom', hasRcd: true },
    };
    const consumer230Node: TypedNode<'consumer230v'> = {
      id: 'cons230-1',
      type: 'consumer230v' as const,
      position: { x: 0, y: 0 },
      data: { label: 'Kaffeemaschine', watts: 1200, hours: 0.5 },
    };
    const inverterNode: TypedNode<'inverter'> = {
      id: 'inv-1',
      type: 'inverter' as const,
      position: { x: 0, y: 0 },
      data: {
        label: 'MultiPlus',
        continuousPower: 1600,
        surgePower: 3000,
        hasRcd: true,
        concurrentDevices: ['cons230-1'],
      },
    };
    const transferSwitchNode: TypedNode<'transferSwitch'> = {
      id: 'ats-1',
      type: 'transferSwitch' as const,
      position: { x: 0, y: 0 },
      data: { label: 'Netzvorrang', transferSwitchAmps: 16, interlocked: true },
    };
    const solarNode: TypedNode<'solar'> = {
      id: 'solar-1',
      type: 'solar' as const,
      position: { x: 0, y: 0 },
      data: { label: 'Solarpanel', watts: 200, vmp: 20, amps: 10 },
    };
    const roofSolarNode: TypedNode<'roofSolar'> = {
      id: 'roof-solar-1',
      type: 'roofSolar' as const,
      position: { x: 0, y: 0 },
      data: { label: 'Dach-Solar', width: 100, height: 150, watts: 200 },
    };
    const busbarNode: TypedNode<'busbar'> = {
      id: 'bus-1',
      type: 'busbar' as const,
      position: { x: 0, y: 0 },
      data: { label: 'Plus-Sammelschiene', rating: 250, role: 'positive' },
    };

    const allNodes: PlannerFlowNode[] = [
      batteryHouse,
      batteryStarter,
      shoreNode,
      inverterNode,
      consumer230Node,
      transferSwitchNode,
    ];

    const inspectors = [
      <BatteryInspector key="bat-h" node={batteryHouse} nodes={allNodes} onUpdateNodeData={vi.fn()} />,
      <BatteryInspector key="bat-s" node={batteryStarter} nodes={allNodes} onUpdateNodeData={vi.fn()} />,
      <ConsumerInspector key="cons" node={consumerNode} onUpdateNodeData={vi.fn()} />,
      <ChargerInspector key="mppt" node={mpptNode} nodes={allNodes} onUpdateNodeData={vi.fn()} />,
      <ChargerInspector key="dcdc" node={dcdcNode} nodes={allNodes} onUpdateNodeData={vi.fn()} />,
      <ChargerInspector key="acchg" node={acChargerNode} nodes={allNodes} onUpdateNodeData={vi.fn()} />,
      <FuseInspector key="fuse" node={fuseNode} onUpdateNodeData={vi.fn()} />,
      <MainSwitchInspector key="ms" node={mainSwitchNode} onUpdateNodeData={vi.fn()} />,
      <ShorePowerInspector key="shore" node={shoreNode} onUpdateNodeData={vi.fn()} />,
      <InverterInspector key="inv" node={inverterNode} nodes={allNodes} onUpdateNodeData={vi.fn()} />,
      <TransferSwitchInspector key="ats" node={transferSwitchNode} onUpdateNodeData={vi.fn()} />,
      <Consumer230VInspector key="c230" node={consumer230Node} nodes={allNodes} onUpdateNodeData={vi.fn()} />,
      <SolarInspector key="sol" node={solarNode} onUpdateNodeData={vi.fn()} />,
      <RoofSolarInspector key="rsol" node={roofSolarNode} onUpdateNodeData={vi.fn()} />,
      <ComponentInfoInspector key="bus" node={busbarNode} onUpdateNodeData={vi.fn()} />,
    ];

    for (const element of inspectors) {
      const { container, unmount } = render(element);
      assertInspectorHelpAccessibility(container);
      unmount();
    }
  });

  it('verbindet MPPT-Felder (maxPvVoltage, maxPvIsc, startupVoltageOffset) und kombiniert Fehler-IDs bei Validierungsfehler', () => {
    const mpptNode: TypedNode<'mpptController'> = {
      id: 'charger-1',
      type: 'mpptController' as const,
      position: { x: 0, y: 0 },
      data: { label: 'MPPT 100/30', amps: 30, maxPvVoltage: 100 },
    };

    const { container } = render(<ChargerInspector node={mpptNode} onUpdateNodeData={vi.fn()} />);
    assertInspectorHelpAccessibility(container);

    const maxPvVoltage = container.querySelector('#charger-1-maxPvVoltage');
    const maxPvIsc = container.querySelector('#charger-1-maxPvIsc');
    const startupOffset = container.querySelector('#charger-1-startupVoltageOffset');

    expect(maxPvVoltage).toHaveAttribute('aria-describedby', 'charger-1-maxPvVoltage-help');
    expect(maxPvIsc).toHaveAttribute('aria-describedby', 'charger-1-maxPvIsc-help');
    expect(startupOffset).toHaveAttribute('aria-describedby', 'charger-1-startupVoltageOffset-help');

    // Fehler auf maxPvIsc auslösen -> beide IDs (Hilfe + Fehler) müssen in aria-describedby stehen
    expect(maxPvIsc).not.toBeNull();
    fireEvent.change(maxPvIsc!, { target: { value: '2000' } });
    expect(maxPvIsc).toHaveAttribute('aria-invalid', 'true');
    expect(maxPvIsc).toHaveAttribute('aria-errormessage', 'charger-1-maxPvIsc-error');
    expect(maxPvIsc).toHaveAttribute('aria-describedby', 'charger-1-maxPvIsc-help charger-1-maxPvIsc-error');
    assertInspectorHelpAccessibility(container);

    // Gültiger Wert -> nur noch Hilfe-ID in aria-describedby
    fireEvent.change(maxPvIsc!, { target: { value: '35' } });
    expect(maxPvIsc).not.toHaveAttribute('aria-invalid');
    expect(maxPvIsc).toHaveAttribute('aria-describedby', 'charger-1-maxPvIsc-help');
    assertInspectorHelpAccessibility(container);
  });

  it('prüft BatteryBankSection für Starter-, Einzel- und Parallel-Bank', () => {
    const starter: TypedNode<'battery'> = {
      id: 'bat-s',
      type: 'battery' as const,
      position: { x: 0, y: 0 },
      data: { label: 'Starterbatterie', role: 'starter' },
    };
    const houseParallel: TypedNode<'battery'> = {
      id: 'bat-1',
      type: 'battery' as const,
      position: { x: 0, y: 0 },
      data: { label: 'Aufbau 1', role: 'house', bankTopology: 'parallel', bankId: 'Aufbau' },
    };
    const houseSecond: TypedNode<'battery'> = {
      id: 'bat-2',
      type: 'battery' as const,
      position: { x: 0, y: 0 },
      data: { label: 'Aufbau 2', role: 'house', bankTopology: 'parallel', bankId: 'Aufbau' },
    };

    const starterRender = render(<BatteryBankSection node={starter} nodes={[starter]} />);
    assertInspectorHelpAccessibility(starterRender.container);
    starterRender.unmount();

    const bankRender = render(
      <BatteryBankSection
        node={houseParallel}
        nodes={[houseParallel, houseSecond]}
        onUpdateNodeData={vi.fn()}
      />
    );
    assertInspectorHelpAccessibility(bankRender.container);
    expect(bankRender.container.querySelector('#bat-1-bankTopology')).toHaveAttribute(
      'aria-describedby',
      'bat-1-bankTopology-help'
    );
    expect(bankRender.container.querySelector('#bat-1-bankId')).toHaveAttribute(
      'aria-describedby',
      'bat-1-bankId-help'
    );
    bankRender.unmount();
  });

  it('prüft EdgeInspector für DC, AC, bedingte Hinweise und Verbindlichkeit-Radiogroup ohne tote IDs', () => {
    const dcEdgeWithAssumption: Edge<CableEdgeData> = {
      id: 'e-dc-1',
      source: 'bat-1',
      target: 'bus-1',
      data: {
        edgeDomain: 'DC_12V',
        length: 2,
        lengthIsAssumption: true,
        crossSection: 16,
        fuseSize: 60,
        fuseOffset: 0.15,
      },
    };
    const dcEdgeMeasuredNoFuseHint: Edge<CableEdgeData> = {
      id: 'e-dc-2',
      source: 'bat-1',
      target: 'bus-1',
      data: {
        edgeDomain: 'DC_12V',
        length: 2.5,
        lengthIsAssumption: false,
        crossSection: 3, // Nicht-Normquerschnitt -> maxFuse = 0 -> kein Sicherungshinweis
        fuseSize: 20,
        installationCondition: 'datasheet',
        manufacturerIzA: 40,
      },
    };
    const acEdgeRcbo: Edge<CableEdgeData> = {
      id: 'e-ac-1',
      source: 'shore-1',
      target: 'cons230-1',
      data: {
        edgeDomain: 'AC_230V',
        crossSection: 2.5,
        fuseSize: 16,
        acProtection: {
          kind: 'rcbo',
          characteristic: 'B',
          breakingCapacityKA: 6,
          poles: 2,
          residualType: 'A',
        },
      },
    };

    // 1. DC mit Planungsannahme, maxFuse > 0 und Referenz-Verlegebedingungen (2 gestapelte Hinweise)
    const r1 = render(
      <EdgeInspector
        edge={dcEdgeWithAssumption}
        onChangeLength={vi.fn()}
        onChangeFuseSize={vi.fn()}
        onChangeFuseOffset={vi.fn()}
        onChangeFuseType={vi.fn()}
        onChangeFuseI2={vi.fn()}
        onChangeIntent={vi.fn()}
        onChangeCableConditions={vi.fn()}
      />
    );
    assertInspectorHelpAccessibility(r1.container);
    expect(r1.container.querySelector('#length-input')).toHaveAttribute(
      'aria-describedby',
      'length-input-help'
    );
    expect(r1.container.querySelector('#fuse-input')).toHaveAttribute('aria-describedby', 'fuse-input-help');
    expect(r1.container.querySelector('[role="radiogroup"]')).toHaveAttribute(
      'aria-describedby',
      'edge-intent-help'
    );
    expect(r1.container.querySelector('#cable-condition-select')).toHaveAttribute(
      'aria-describedby',
      'cable-condition-select-help-1 cable-condition-select-help-2'
    );
    r1.unmount();

    // 2. DC mit gemessenem Wert, maxFuse = 0 und Datenblatt-Verlegebedingungen (nur 1 Hinweis)
    const r2 = render(
      <EdgeInspector
        edge={dcEdgeMeasuredNoFuseHint}
        onChangeLength={vi.fn()}
        onChangeFuseSize={vi.fn()}
        onChangeCableConditions={vi.fn()}
      />
    );
    assertInspectorHelpAccessibility(r2.container);
    expect(r2.container.querySelector('#length-input')).not.toHaveAttribute('aria-describedby');
    expect(r2.container.querySelector('#fuse-input')).not.toHaveAttribute('aria-describedby');
    expect(r2.container.querySelector('#cable-condition-select')).toHaveAttribute(
      'aria-describedby',
      'cable-condition-select-help'
    );
    expect(r2.container.querySelector('[data-testid="cable-ampacity-basis"]')).toBeNull();
    r2.unmount();

    // 3. AC mit RCBO + ohne Länge (Schätzungshinweis aktiv)
    const r3 = render(
      <EdgeInspector
        edge={acEdgeRcbo}
        onChangeLength={vi.fn()}
        onChangeFuseSize={vi.fn()}
        onChangeAcProtection={vi.fn()}
        onChangeCableConditions={vi.fn()}
      />
    );
    assertInspectorHelpAccessibility(r3.container);
    expect(r3.container.querySelector('#length-input')).toHaveAttribute(
      'aria-describedby',
      'length-input-help'
    );
    expect(r3.container.querySelector('#ac-fuse-input')).toHaveAttribute(
      'aria-describedby',
      'ac-fuse-input-help'
    );
    expect(r3.container.querySelector('#ac-poles-select')).toHaveAttribute(
      'aria-describedby',
      'ac-poles-select-help'
    );
    expect(r3.container.querySelector('#ac-residual-select')).toHaveAttribute(
      'aria-describedby',
      'ac-residual-select-help'
    );
    r3.unmount();
  });

  it('prüft HardwarePresetPicker auf gültige ARIA-Referenzen, konforme Listbox-Kinder und Live-Status-Region', () => {
    const assertAriaReferencesResolve = (container: HTMLElement) => {
      for (const attr of ['aria-controls', 'aria-activedescendant', 'aria-labelledby', 'aria-describedby']) {
        const elements = Array.from(container.querySelectorAll(`[${attr}]`));
        for (const el of elements) {
          const raw = el.getAttribute(attr) ?? '';
          const tokens = raw.trim().split(/\s+/).filter(Boolean);
          expect(tokens.length, `${attr} must not be empty`).toBeGreaterThan(0);
          for (const token of tokens) {
            const target = container.querySelector(`[id="${CSS.escape(token)}"]`);
            expect(target, `${attr}="${token}" must resolve to a mounted element`).not.toBeNull();
          }
        }
      }
    };

    const presets: VoltageAwareHardwarePreset[] = [
      {
        id: 'preset-12v',
        type: 'battery',
        mode: 'electric',
        label: 'Victron LiFePO4 12,8V 100Ah',
        manufacturer: 'Victron Energy',
        model: 'LiFePO4 12,8V/100Ah',
        category: 'Batterien',
        description: '12V LiFePO4 Batterie',
        specsSummary: '100 Ah · LiFePO4 · 12,8 V',
        supportedVoltages: [12],
        data: { capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      {
        id: 'preset-24v',
        type: 'battery',
        mode: 'electric',
        label: 'Victron LiFePO4 25,6V 200Ah',
        manufacturer: 'Victron Energy',
        model: 'LiFePO4 25,6V/200Ah',
        category: 'Batterien',
        description: '24V LiFePO4 Batterie',
        specsSummary: '200 Ah · LiFePO4 · 25,6 V',
        supportedVoltages: [24],
        voltageMismatch: true,
        data: { capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 25.6 },
      },
    ];

    const { container } = render(
      <HardwarePresetPicker
        nodeId="bat-audit"
        presets={presets}
        presetComparison={{
          hasPresetId: false,
          preset: null,
          isModified: false,
          isTypeMismatch: false,
          changedFields: [],
        }}
        systemVoltage={12}
        incompatibleCount={1}
        incompatibleVoltages={[24]}
        showIncompatible
        onToggleIncompatible={vi.fn()}
        onSelectPreset={vi.fn()}
      />
    );

    // 1. Geschlossen: keine toten aria-controls
    assertAriaReferencesResolve(container);
    expect(screen.getByTestId('hardware-preset-picker-toggle')).not.toHaveAttribute('aria-controls');

    // 2. Geöffnet mit Treffern: alle Referenzen gültig, alle Optionen tabIndex=-1, status außerhalb listbox
    fireEvent.click(screen.getByTestId('hardware-preset-picker-toggle'));
    assertAriaReferencesResolve(container);
    const listbox = screen.getByRole('listbox');
    const options = Array.from(listbox.querySelectorAll('[role="option"]'));
    expect(options).toHaveLength(2);
    for (const option of options) {
      expect(option).toHaveAttribute('tabindex', '-1');
    }
    const status = screen.getByRole('status');
    expect(listbox.contains(status)).toBe(false);

    // 3. Leere Suche: kein role="listbox", keine toten aria-controls/aria-activedescendant, Status zeigt Leerzustand
    const combobox = screen.getByRole('combobox');
    fireEvent.change(combobox, { target: { value: 'unbekannt-999' } });
    assertAriaReferencesResolve(container);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(combobox).toHaveAttribute('aria-expanded', 'false');
    expect(combobox).not.toHaveAttribute('aria-controls');
    expect(combobox).not.toHaveAttribute('aria-activedescendant');
    expect(status).toHaveTextContent('Kein passendes Modell gefunden.');
  });

  it('prüft EdgeInspector mit Einzelzeiger-Segment-Steuerung auf eindeutige deutsche Button-Namen und saubere ARIA-Referenzen', () => {
    const edgeWithRoute: Edge<CableEdgeData> = {
      id: 'e-a11y-nudge',
      source: 'bat-1',
      target: 'bus-1',
      data: {
        edgeDomain: 'DC_12V',
        length: 2,
        crossSection: 6,
      },
    };

    act(() => {
      publishCableRoutes(
        new Map([
          [
            'e-a11y-nudge',
            {
              path: 'M 176 320 L 176 368 L 496 368 L 496 320',
              waypoints: [
                { x: 176, y: 320 },
                { x: 176, y: 368 },
                { x: 496, y: 368 },
                { x: 496, y: 320 },
              ],
              labelX: 336,
              labelY: 368,
              offsetX: 0,
              offsetY: 0,
              length: 416,
              bends: 2,
              crossings: 0,
              usedSearch: 'astar',
            },
          ],
        ])
      );
    });

    try {
      const { container } = render(
        <EdgeInspector
          edge={edgeWithRoute}
          onChangeLength={vi.fn()}
          onChangeIntent={vi.fn()}
          onChangeLockedWaypoints={vi.fn()}
        />
      );
      fireEvent.click(screen.getByRole('button', { name: /Kabelverlauf/i }));
      assertInspectorHelpAccessibility(container);

      const section = screen.getByTestId('edge-segment-nudge-section');
      const buttons = Array.from(section.querySelectorAll('button'));
      expect(buttons).toHaveLength(6);

      const accessibleNames = buttons.map((btn) => btn.getAttribute('aria-label'));
      expect(new Set(accessibleNames).size).toBe(6);
      for (const name of accessibleNames) {
        expect(name).toMatch(/^Segment \d+ nach (oben|unten|links|rechts) verschieben$/);
      }
    } finally {
      act(() => {
        clearCableRoutes();
      });
    }
  });
});
