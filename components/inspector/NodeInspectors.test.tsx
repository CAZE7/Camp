import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ReactFlowProvider } from '@xyflow/react';
import {
  BatteryInspector,
  ChargerInspector,
  ComponentInfoInspector,
  ConduitInspector,
  Consumer230VInspector,
  ConsumerInspector,
  ElectroblockInspector,
  FusedBusbarInspector,
  FuseInspector,
  InverterInspector,
  MainSwitchInspector,
  PowerstationInspector,
  RoofSolarInspector,
  RoofWindowInspector,
  ShorePowerInspector,
  SolarInspector,
  TransferSwitchInspector,
} from './NodeInspectors';
import { type NodeDataPatch } from '../nodes/types'; // AUDIT T1: Mock-Signatur
import { closeTo } from '../../test-helpers/matchers'; // AUDIT T1
import type { InspectorNode } from './NodeInspectors';
import { SOLAR_DESIGN_MIN_TEMPERATURE_C, solarColdVocOf } from '../../lib/solar';
import * as inverterSizing from '../../lib/inverterSizing';
import { evaluateAcEdgeProtection } from '../../lib/acProtection'; // AUDIT N1
import { buildAcSystem } from '../../lib/electricalGraph/acSystem';
import { verificationOptions } from '../../lib/verify/context';
import { buildConductionGraph, componentBehavior, loadClassOf } from '../../lib/verify/graph';
import { islandPlan } from '../../lib/verify/planFixtures';
import { checkIslandFaultLoop } from '../../lib/verify/protection';
import { voltageDropBudgetPercent } from '../../lib/verify/physics';
import { VDE_CONDUIT_INNER_DIAMETERS } from '../../lib/vde-standards';
import { HARDWARE_PRESETS } from '../registry/hardwarePresets';
import ElectroblockNode from '../nodes/ElectroblockNode';
import PowerstationNode from '../nodes/PowerstationNode';
import { TEMPLATE_AUTARK_48V, TEMPLATE_POWERSTATION_HYBRID } from '../planner/templates';
import { computeCableCurrents } from '../../lib/electricalGraph/currentFlow';
import { usePlannerStore } from '../../store/usePlannerStore';

/**
 * AUDIT S1 — die Naht zwischen Anzeige und Modell.
 *
 * Der Befund war kein Rechenfehler, sondern eine Einheitslücke an genau dieser
 * Stelle: Das Feld war mit „%/K" beschriftet und schrieb `−Math.abs(val)`
 * unverändert in `node.data.tempCoefficient`, während `lib/solar.ts` mit einem
 * Bruch rechnete (Default −0,0035). Ein 22-V-Panel ergab 368,5 V Kalt-Voc
 * statt 25,5 V — Faktor 14,5 auf die Prüfung des MPPT-Eingangsfensters.
 *
 * Diese Tests pinnen die Umrechnung an der UI-Grenze: angezeigt wird %/K,
 * gespeichert wird der Bruch, und was die UI schreibt, rechnet das Modell
 * korrekt weiter.
 */

const solarNode = (data: Record<string, unknown>): InspectorNode<'solar'> => ({
  id: 'solar-1',
  type: 'solar',
  position: { x: 0, y: 0 },
  data,
});

const LABEL = /Temp\.-Koeffizient Voc/i;

describe('SolarInspector — Temperaturkoeffizient Voc (AUDIT S1)', () => {
  // AUDIT T1: ohne Signatur war `mock.calls[0]` ein `any[]` — genau die
  // Aufrufargumente, die diese Tests prüfen, waren untypt.
  const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('zeigt den gespeicherten Bruch als %/K an', () => {
    render(
      <SolarInspector
        node={solarNode({ voc: 22, tempCoefficient: -0.0035 })}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    const input = screen.getByLabelText(LABEL) as HTMLInputElement;
    expect(Number(input.value)).toBeCloseTo(-0.35, 10);
  });

  it('zeigt einen Altwert in Prozent-Schreibweise ebenfalls als %/K an', () => {
    // Pläne, die vor dem Fix gespeichert wurden, tragen −0,35 im Feld.
    render(
      <SolarInspector
        node={solarNode({ voc: 22, tempCoefficient: -0.35 })}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    const input = screen.getByLabelText(LABEL) as HTMLInputElement;
    expect(Number(input.value)).toBeCloseTo(-0.35, 10);
  });

  it('ohne Datenblattwert steht der Default (−0,35 %/K) im Feld', () => {
    render(<SolarInspector node={solarNode({ voc: 22 })} onUpdateNodeData={onUpdateNodeData} />);
    const input = screen.getByLabelText(LABEL) as HTMLInputElement;
    expect(Number(input.value)).toBeCloseTo(-0.35, 10);
  });

  it('schreibt den Bruch, wenn %/K eingegeben werden', () => {
    render(
      <SolarInspector
        node={solarNode({ voc: 22, tempCoefficient: -0.0035 })}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    fireEvent.change(screen.getByLabelText(LABEL), { target: { value: '0.35' } });

    expect(onUpdateNodeData).toHaveBeenCalledTimes(1);
    const [id, patch] = onUpdateNodeData.mock.calls[0]!;
    expect(id).toBe('solar-1');
    expect(patch).toEqual({ tempCoefficient: closeTo(-0.0035, 12) });
  });

  it('was die UI schreibt, rechnet das Modell ohne Faktor-14,5-Sprung weiter', () => {
    // End-to-End-Gegenprobe zum Befund: UI-Wert → Datenfeld → Kalt-Voc.
    let stored: number | undefined;
    render(
      <SolarInspector
        node={solarNode({ voc: 22 })}
        onUpdateNodeData={(_id, patch) => {
          stored = (patch as { tempCoefficient?: number }).tempCoefficient;
        }}
      />
    );
    fireEvent.change(screen.getByLabelText(LABEL), { target: { value: '0.35' } });

    const coldVoc = solarColdVocOf(solarNode({ voc: 22, tempCoefficient: stored }));
    expect(coldVoc).not.toBeNull();
    expect(coldVoc!).toBeCloseTo(25.465, 3); // 22 V · (1 + 0,0035 · 45 K)
    expect(coldVoc!).toBeLessThan(30); // vorher: 368,5 V
  });

  it('lehnt einen Prozent-Tippfehler (35 statt 0,35) ab', () => {
    render(
      <SolarInspector
        node={solarNode({ voc: 22, tempCoefficient: -0.0035 })}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    fireEvent.change(screen.getByLabelText(LABEL), { target: { value: '35' } });

    expect(onUpdateNodeData).not.toHaveBeenCalled();
    expect(screen.getByText(/zwischen −1 und 0 %\/K/)).toBeInTheDocument();
  });

  it('liest Arbeitsspannung aus vmp mit Legacy-Fallback auf voltage und schreibt kanonisches vmp', () => {
    const { rerender } = render(
      <SolarInspector node={solarNode({ watts: 200, voltage: 20 })} onUpdateNodeData={onUpdateNodeData} />
    );
    const input = screen.getByLabelText(/Arbeitsspannung \(V\)/i) as HTMLInputElement;
    expect(input.value).toBe('20');

    fireEvent.change(input, { target: { value: '36.5' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('solar-1', { vmp: 36.5, voltage: undefined });

    rerender(
      <SolarInspector
        node={solarNode({ watts: 175, vmp: 19.4, voltage: 18 })}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    expect((screen.getByLabelText(/Arbeitsspannung \(V\)/i) as HTMLInputElement).value).toBe('19.4');
  });

  it('synchronisiert Leistung, Arbeitsspannung und Strom im SolarInspector konsistent', () => {
    const { rerender } = render(
      <SolarInspector
        node={solarNode({ watts: 175, vmp: 19.4, voltage: 18, amps: 9.03 })}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    // Leistung (W) ändern → Strom (A) aus watts / vmp auf 0,1 A runden, vmp bleibt unverändert
    fireEvent.change(screen.getByLabelText(/Leistung \(W\)/i), { target: { value: '200' } });
    expect(onUpdateNodeData).toHaveBeenLastCalledWith('solar-1', { watts: 200, amps: 10.3 });

    // Arbeitsspannung (V) ändern → Legacy-voltage löschen und Leistung aus vmp × amps berechnen
    fireEvent.change(screen.getByLabelText(/Arbeitsspannung \(V\)/i), { target: { value: '36' } });
    expect(onUpdateNodeData).toHaveBeenLastCalledWith('solar-1', {
      vmp: 36,
      voltage: undefined,
      watts: 325,
    });

    // Strom (A) ändern → Leistung aus aktiver vmp × amps berechnen
    rerender(
      <SolarInspector
        node={solarNode({ watts: 325, vmp: 36, amps: 9.03 })}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    fireEvent.change(screen.getByLabelText(/Strom \(A\)/i), { target: { value: '10' } });
    expect(onUpdateNodeData).toHaveBeenLastCalledWith('solar-1', { amps: 10, watts: 360 });
  });

  it('akzeptiert Dezimalkomma und Dezimaltastatur für die Ladeleistung', () => {
    const node: InspectorNode<'acBatteryCharger'> = {
      id: 'charger-1',
      type: 'acBatteryCharger',
      position: { x: 0, y: 0 },
      data: { amps: 15 },
    };
    render(<ChargerInspector node={node} onUpdateNodeData={onUpdateNodeData} />);

    const input = screen.getByLabelText(/Ladeleistung \(A\)/i) as HTMLInputElement;
    expect(input.type).toBe('text');
    expect(input.inputMode).toBe('decimal');
    fireEvent.change(input, { target: { value: '15,5' } });

    expect(onUpdateNodeData).toHaveBeenCalledWith('charger-1', { amps: 15.5 });
  });
});

/**
 * AUDIT N1 — gemessener/angegebener Kurzschlussstrom der Einspeisung.
 *
 * Der Befund: `I_p = U0/Zs` war durch die Annahme von 0,8 Ω vorgelagert bei
 * ≈ 0,29 kA gedeckelt, real erfasste Geräte liegen bei 3–10 kA — die Prüfung
 * des Abschaltvermögens konnte für kein Gerät kippen. Der stärkste Wert, den
 * ein Nutzer beitragen kann, ist der I_k seiner Einspeisestelle. Dieses Feld
 * ist die Naht, über die er ins Modell kommt: optional, löschbar, und was hier
 * geschrieben wird, entscheidet die Prüfung.
 */
const shorePowerNode = (data: Record<string, unknown>): InspectorNode<'shorePower'> => ({
  id: 'shore-1',
  type: 'shorePower',
  position: { x: 0, y: 0 },
  data,
});

const IK_LABEL = /Prospektiver Kurzschlussstrom/i;

describe('ShorePowerInspector — I_k der Einspeisung (AUDIT N1)', () => {
  const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>(); // AUDIT T1

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('ist ohne Angabe leer — kein erfundener Wert im Feld', () => {
    render(<ShorePowerInspector node={shorePowerNode({})} onUpdateNodeData={onUpdateNodeData} />);
    expect((screen.getByLabelText(IK_LABEL) as HTMLInputElement).value).toBe('');
  });

  it('zeigt einen gespeicherten Wert in Ampere', () => {
    render(
      <ShorePowerInspector
        node={shorePowerNode({ prospectiveIkA: 4500 })}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    expect((screen.getByLabelText(IK_LABEL) as HTMLInputElement).value).toBe('4500');
  });

  it('schreibt den eingegebenen Strom als Zahl', () => {
    render(<ShorePowerInspector node={shorePowerNode({})} onUpdateNodeData={onUpdateNodeData} />);
    fireEvent.change(screen.getByLabelText(IK_LABEL), { target: { value: '6000' } });

    expect(onUpdateNodeData).toHaveBeenCalledTimes(1);
    const [id, patch] = onUpdateNodeData.mock.calls[0]!;
    expect(id).toBe('shore-1');
    expect(patch).toEqual({ prospectiveIkA: 6000 });
  });

  it('nimmt die Angabe beim Leeren zurück (optionales Feld bleibt löschbar)', () => {
    render(
      <ShorePowerInspector
        node={shorePowerNode({ prospectiveIkA: 6000 })}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    fireEvent.change(screen.getByLabelText(IK_LABEL), { target: { value: '' } });

    expect(onUpdateNodeData).toHaveBeenCalledWith('shore-1', { prospectiveIkA: undefined });
  });

  describe('Absicherung des Anschlusses (ELEC-003 / B3)', () => {
    const RATING_LABEL = /Absicherung des Anschlusses/i;

    it('ist ohne Angabe leer — kein erfundener Wert im Feld', () => {
      render(<ShorePowerInspector node={shorePowerNode({})} onUpdateNodeData={onUpdateNodeData} />);
      expect((screen.getByLabelText(RATING_LABEL) as HTMLInputElement).value).toBe('');
    });

    it('zeigt den gespeicherten Anschlusswert (CEE 16 A)', () => {
      render(
        <ShorePowerInspector node={shorePowerNode({ rating: 16 })} onUpdateNodeData={onUpdateNodeData} />
      );
      expect((screen.getByLabelText(RATING_LABEL) as HTMLInputElement).value).toBe('16');
    });

    it('schreibt den Anschlusswert als Zahl — genau der Wert, den sizeAcEdges liest', () => {
      render(<ShorePowerInspector node={shorePowerNode({})} onUpdateNodeData={onUpdateNodeData} />);
      fireEvent.change(screen.getByLabelText(RATING_LABEL), { target: { value: '16' } });

      expect(onUpdateNodeData).toHaveBeenCalledTimes(1);
      const [id, patch] = onUpdateNodeData.mock.calls[0]!;
      expect(id).toBe('shore-1');
      expect(patch).toEqual({ rating: 16 });
    });

    it('nimmt die Angabe beim Leeren zurück (optionales Feld bleibt löschbar)', () => {
      render(
        <ShorePowerInspector node={shorePowerNode({ rating: 16 })} onUpdateNodeData={onUpdateNodeData} />
      );
      fireEvent.change(screen.getByLabelText(RATING_LABEL), { target: { value: '' } });

      expect(onUpdateNodeData).toHaveBeenCalledWith('shore-1', { rating: undefined });
    });

    it('lehnt 0 A ab (kein Anschluss ohne Absicherung)', () => {
      render(<ShorePowerInspector node={shorePowerNode({})} onUpdateNodeData={onUpdateNodeData} />);
      fireEvent.change(screen.getByLabelText(RATING_LABEL), { target: { value: '0' } });

      expect(onUpdateNodeData).not.toHaveBeenCalled();
    });
  });

  it('lehnt unsinnige Angaben ab (0 A ist kein Kurzschlussstrom)', () => {
    render(<ShorePowerInspector node={shorePowerNode({})} onUpdateNodeData={onUpdateNodeData} />);
    fireEvent.change(screen.getByLabelText(IK_LABEL), { target: { value: '0' } });

    expect(onUpdateNodeData).not.toHaveBeenCalled();
  });

  it('was die UI schreibt, macht die Abschaltvermögens-Prüfung scharf', () => {
    // End-to-End-Gegenprobe zum Befund: Feldwert → Knotendaten → Verdikt.
    let stored: number | undefined;
    render(
      <ShorePowerInspector
        node={shorePowerNode({})}
        onUpdateNodeData={(_id, patch) => {
          stored = (patch as { prospectiveIkA?: number }).prospectiveIkA;
        }}
      />
    );
    fireEvent.change(screen.getByLabelText(IK_LABEL), { target: { value: '6000' } });

    const edge = {
      ratedCurrentA: 16,
      descriptor: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 4.5 },
      lengthM: 5,
      crossSection: 2.5,
    };
    // Ohne Angabe: unerreichbar — 4,5 kA bestehen gegen ≈ 0,29 kA.
    expect(evaluateAcEdgeProtection(edge).verdict).toBe('ok-with-assumption');
    // Mit dem Wert aus dem Feld: dasselbe Gerät fällt durch.
    expect(evaluateAcEdgeProtection({ ...edge, supplyProspectiveIkA: stored }).verdict).toBe(
      'breaking-capacity-fail'
    );
  });
});

describe('InverterInspector — Leistungs-Label & abgeleitete 185-mm²-Modellgrenze (H2 / M7 / M3)', () => {
  it('aktualisiert automatische Leistungslabels („500W Inverter“ → „2000W Inverter“), lässt eigene Namen aber stehen', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const invNode: InspectorNode<'inverter'> = {
      id: 'inv-1',
      type: 'inverter',
      position: { x: 0, y: 0 },
      data: { label: '500W Inverter', continuousPower: 500, watts: 500 },
    };

    const { rerender } = render(<InverterInspector node={invNode} onUpdateNodeData={onUpdateNodeData} />);
    fireEvent.change(screen.getByLabelText(/Dauerleistung \(W\)/), { target: { value: '2000' } });

    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-1', {
      continuousPower: 2000,
      watts: 2000,
      label: '2000W Inverter',
    });

    onUpdateNodeData.mockClear();
    rerender(
      <InverterInspector
        node={{ ...invNode, data: { label: 'MultiPlus Sitzbank', continuousPower: 2000, watts: 2000 } }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    // 2000 W bei 12 V (≈ 196,1 A) liegt unter der abgeleiteten 185-mm²-Grenze (205,8 A) → keine Warnung
    expect(screen.queryByText(/Modellgrenze Einzelader/)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Dauerleistung \(W\)/), { target: { value: '1200' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-1', {
      continuousPower: 1200,
      watts: 1200,
    });
  });

  it('zeigt bei 12 V 1600 W (~157 A) keine Modellgrenze-Warnung, aber oberhalb von 205,8 A die abgeleitete 185-mm²-Warnung', () => {
    const inv1600: InspectorNode<'inverter'> = {
      id: 'inv-1600',
      type: 'inverter',
      position: { x: 0, y: 0 },
      data: { label: '1600W Inverter', continuousPower: 1600, watts: 1600 },
    };

    const { rerender } = render(<InverterInspector node={inv1600} />);
    expect(screen.queryByText(/Modellgrenze Einzelader/)).not.toBeInTheDocument();

    // 2400 W bei 12,8 V * 0,9375 * 0,85 ≈ 235,3 A > 205,8 A → Warnung mit 185 mm² / 205,8 A / 200 A Sicherung
    rerender(
      <InverterInspector
        node={{ ...inv1600, data: { label: 'MultiPlus 12/3000', continuousPower: 2400, watts: 2400 } }}
      />
    );
    const warning = screen.getByText(/Modellgrenze Einzelader/);
    expect(warning).toHaveTextContent('185 mm²');
    expect(warning).toHaveTextContent('205,8 A');
    expect(warning).toHaveTextContent('200 A Sicherung');
  });

  it('pflegt Nennspannung (V) im InverterInspector und erlaubt das Leeren auf undefined', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const invNode: InspectorNode<'inverter'> = {
      id: 'inv-voltage',
      type: 'inverter',
      position: { x: 0, y: 0 },
      data: { label: 'MultiPlus 24/3000', continuousPower: 2400, nominalVoltage: 24 },
    };

    render(<InverterInspector node={invNode} onUpdateNodeData={onUpdateNodeData} />);
    const voltageInput = screen.getByLabelText(/Nennspannung \(V\)/i) as HTMLInputElement;
    expect(voltageInput.value).toBe('24');

    fireEvent.change(voltageInput, { target: { value: '48' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-voltage', { nominalVoltage: 48, systemVoltageV: 48 });

    fireEvent.change(voltageInput, { target: { value: '0' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-voltage', {
      nominalVoltage: undefined,
      systemVoltageV: undefined,
    });

    fireEvent.change(voltageInput, { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-voltage', {
      nominalVoltage: undefined,
      systemVoltageV: undefined,
    });
  });

  it('bevorzugt nominalVoltage im InverterInspector und fällt bei Altdaten auf systemVoltageV zurück', () => {
    const baseNode: InspectorNode<'inverter'> = {
      id: 'inv-legacy-voltage',
      type: 'inverter',
      position: { x: 0, y: 0 },
      data: { label: 'Altdaten-Wechselrichter', continuousPower: 2000, systemVoltageV: 24 },
    };

    const { rerender } = render(<InverterInspector node={baseNode} />);
    expect((screen.getByLabelText(/Nennspannung \(V\)/i) as HTMLInputElement).value).toBe('24');

    rerender(
      <InverterInspector
        node={{ ...baseNode, data: { ...baseNode.data, nominalVoltage: 48, systemVoltageV: 24 } }}
      />
    );
    expect((screen.getByLabelText(/Nennspannung \(V\)/i) as HTMLInputElement).value).toBe('48');

    rerender(
      <InverterInspector
        node={{ ...baseNode, data: { ...baseNode.data, nominalVoltage: 0, systemVoltageV: 24 } }}
      />
    );
    expect((screen.getByLabelText(/Nennspannung \(V\)/i) as HTMLInputElement).value).toBe('24');

    rerender(
      <InverterInspector
        node={{ ...baseNode, data: { ...baseNode.data, nominalVoltage: Number.NaN, systemVoltageV: 0 } }}
      />
    );
    expect((screen.getByLabelText(/Nennspannung \(V\)/i) as HTMLInputElement).value).toBe('');
  });

  it('nutzt im Multi-Insel-Plan (12 V primär + 24 V / 48 V sekundär) die Inselspannung für sizeInverter, DC-Strom und Modellgrenze', () => {
    const spy = vi.spyOn(inverterSizing, 'sizeInverter');
    try {
      const bat12: InspectorNode<'battery'> = {
        id: 'bat-12',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: '12V Hauptbank',
          nominalVoltage: 12.8,
          capacity: 200,
          chemistry: 'LiFePO4',
          bankId: 'bank-12',
          bankTopology: 'single',
        },
      };
      const bat24: InspectorNode<'battery'> = {
        id: 'bat-24',
        type: 'battery',
        position: { x: 0, y: 160 },
        data: {
          label: '24V Sekundärbank',
          nominalVoltage: 25.6,
          capacity: 200,
          chemistry: 'LiFePO4',
          bankId: 'bank-24',
          bankTopology: 'single',
        },
      };
      const bat48: InspectorNode<'battery'> = {
        id: 'bat-48',
        type: 'battery',
        position: { x: 0, y: 320 },
        data: {
          label: '48V Sekundärbank',
          nominalVoltage: 51.2,
          capacity: 100,
          chemistry: 'LiFePO4',
          bankId: 'bank-48',
          bankTopology: 'single',
        },
      };
      const inv2400: InspectorNode<'inverter'> = {
        id: 'inv-multi',
        type: 'inverter',
        position: { x: 260, y: 160 },
        data: { label: 'Wechselrichter 2400W', continuousPower: 2400, watts: 2400 },
      };

      // 24-V-Sekundärinsel: 2400 W / (25,6 V * 0,9375 * 0,85) ≈ 117,6 A → keine Einzelader-Warnung
      const { rerender } = render(
        <InverterInspector
          node={inv2400}
          nodes={[bat12, bat24, inv2400]}
          edges={[
            {
              id: 'e-bat24-inv',
              source: 'bat-24',
              sourceHandle: 'plus',
              target: 'inv-multi',
              targetHandle: 'plus',
              data: { edgeDomain: 'DC_12V' },
            },
          ]}
        />
      );
      expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ systemVoltageV: 25.6 }));
      expect(
        screen.getByText(/DC-Eingangsstrom ≈ 117,6 A \(bei 25,6 V Systemspannung\)/)
      ).toBeInTheDocument();
      expect(screen.queryByText(/Modellgrenze Einzelader/)).not.toBeInTheDocument();

      // 48-V-Sekundärinsel: 2400 W / (51,2 V * 0,9375 * 0,85) ≈ 58,8 A → keine Einzelader-Warnung
      rerender(
        <InverterInspector
          node={inv2400}
          nodes={[bat12, bat48, inv2400]}
          edges={[
            {
              id: 'e-bat48-inv',
              source: 'bat-48',
              sourceHandle: 'plus',
              target: 'inv-multi',
              targetHandle: 'plus',
              data: { edgeDomain: 'DC_12V' },
            },
          ]}
        />
      );
      expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ systemVoltageV: 51.2 }));
      expect(screen.getByText(/DC-Eingangsstrom ≈ 58,8 A \(bei 51,2 V Systemspannung\)/)).toBeInTheDocument();
      expect(screen.queryByText(/Modellgrenze Einzelader/)).not.toBeInTheDocument();

      // Unverbundener Wechselrichter fällt auf die globale Systemspannung (12,8 V) zurück → 235,3 A & Warnung
      rerender(<InverterInspector node={inv2400} nodes={[bat12, bat24, inv2400]} edges={[]} />);
      expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ systemVoltageV: 12.8 }));
      expect(
        screen.getByText(/DC-Eingangsstrom ≈ 235,3 A \(bei 12,8 V Systemspannung\)/)
      ).toBeInTheDocument();
      expect(screen.getByText(/Modellgrenze Einzelader/)).toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });

  it('unterdrückt auf konflikthaften oder ungeklärten DC-Inseln DC-Strom, Einzelader-Warnung und 12-V-Fallback (Regel M)', () => {
    const spy = vi.spyOn(inverterSizing, 'sizeInverter');
    try {
      const bat12: InspectorNode<'battery'> = {
        id: 'bat-12',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: '12V', nominalVoltage: 12.8, capacity: 100, chemistry: 'LiFePO4' },
      };
      const bat48: InspectorNode<'battery'> = {
        id: 'bat-48',
        type: 'battery',
        position: { x: 0, y: 120 },
        data: { label: '48V', nominalVoltage: 51.2, capacity: 100, chemistry: 'LiFePO4' },
      };
      const busbar: InspectorNode<'busbar'> = {
        id: 'bus-conflict',
        type: 'busbar',
        position: { x: 140, y: 60 },
        data: { label: 'Plus-Schiene', polarity: 'plus' },
      };
      const invConflict: InspectorNode<'inverter'> = {
        id: 'inv-conflict',
        type: 'inverter',
        position: { x: 260, y: 60 },
        data: { label: 'Konflikt-WR', continuousPower: 3000, watts: 3000 },
      };

      const { rerender } = render(
        <InverterInspector
          node={invConflict}
          nodes={[bat12, bat48, busbar, invConflict]}
          edges={[
            {
              id: 'e-12-bus',
              source: 'bat-12',
              sourceHandle: 'plus',
              target: 'bus-conflict',
              targetHandle: 'in',
              data: { edgeDomain: 'DC_12V' },
            },
            {
              id: 'e-48-bus',
              source: 'bat-48',
              sourceHandle: 'plus',
              target: 'bus-conflict',
              targetHandle: 'in',
              data: { edgeDomain: 'DC_12V' },
            },
            {
              id: 'e-bus-inv',
              source: 'bus-conflict',
              sourceHandle: 'out',
              target: 'inv-conflict',
              targetHandle: 'plus',
              data: { edgeDomain: 'DC_12V' },
            },
          ]}
        />
      );
      expect(spy).not.toHaveBeenCalled();
      expect(screen.queryByText(/DC-Eingangsstrom/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Modellgrenze Einzelader/)).not.toBeInTheDocument();

      // Ungeklärte Banktopologie (zwei Batterien ohne deklarierte Verschaltung)
      const batA: InspectorNode<'battery'> = {
        id: 'bat-a',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Bat A', nominalVoltage: 12.8, capacity: 100, chemistry: 'LiFePO4' },
      };
      const batB: InspectorNode<'battery'> = {
        id: 'bat-b',
        type: 'battery',
        position: { x: 0, y: 120 },
        data: { label: 'Bat B', nominalVoltage: 12.8, capacity: 100, chemistry: 'LiFePO4' },
      };
      rerender(
        <InverterInspector
          node={invConflict}
          nodes={[batA, batB, busbar, invConflict]}
          edges={[
            {
              id: 'e-a-bus',
              source: 'bat-a',
              sourceHandle: 'plus',
              target: 'bus-conflict',
              targetHandle: 'in',
              data: { edgeDomain: 'DC_12V' },
            },
            {
              id: 'e-b-bus',
              source: 'bat-b',
              sourceHandle: 'plus',
              target: 'bus-conflict',
              targetHandle: 'in',
              data: { edgeDomain: 'DC_12V' },
            },
            {
              id: 'e-bus-inv-unassigned',
              source: 'bus-conflict',
              sourceHandle: 'out',
              target: 'inv-conflict',
              targetHandle: 'plus',
              data: { edgeDomain: 'DC_12V' },
            },
          ]}
        />
      );
      expect(spy).not.toHaveBeenCalled();
      expect(screen.queryByText(/DC-Eingangsstrom/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Modellgrenze Einzelader/)).not.toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('InverterInspector — FI-Typ und Herstellernachweis', () => {
  it('pflegt Typ und Nachweis des integrierten FI/LS', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const invNode: InspectorNode<'inverter'> = {
      id: 'inv-1',
      type: 'inverter',
      position: { x: 0, y: 0 },
      data: { label: 'Wechselrichter', continuousPower: 600, hasRcd: true },
    };
    render(<InverterInspector node={invNode} onUpdateNodeData={onUpdateNodeData} />);

    fireEvent.change(screen.getByLabelText(/FI-Typ des integrierten/i), { target: { value: 'B' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-1', { rcdType: 'B' });

    fireEvent.click(screen.getByLabelText(/Herstellernachweis/i));
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-1', { rcdProofNoSmoothDc: true });
  });

  it('löscht rcdType und rcdProofNoSmoothDc beim Abwählen von hasRcd und stellt Nachweis beim Wiedereinschalten nicht her', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const invNode: InspectorNode<'inverter'> = {
      id: 'inv-1',
      type: 'inverter',
      position: { x: 0, y: 0 },
      data: {
        label: 'Wechselrichter',
        continuousPower: 1200,
        hasRcd: true,
        rcdType: 'A',
        rcdProofNoSmoothDc: true,
      },
    };
    const { rerender } = render(<InverterInspector node={invNode} onUpdateNodeData={onUpdateNodeData} />);

    fireEvent.click(screen.getByLabelText(/FI\/LS \(RCBO\) im AC-Ausgang installiert/i));
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-1', {
      hasRcd: false,
      rcdType: undefined,
      rcdProofNoSmoothDc: undefined,
    });

    // Nach Anwenden des Patches (Store löscht undefined-Keys) und erneutem Aktivieren
    const disabledNode: InspectorNode<'inverter'> = {
      ...invNode,
      data: { label: 'Wechselrichter', continuousPower: 1200, hasRcd: false },
    };
    rerender(<InverterInspector node={disabledNode} onUpdateNodeData={onUpdateNodeData} />);
    onUpdateNodeData.mockClear();

    fireEvent.click(screen.getByLabelText(/FI\/LS \(RCBO\) im AC-Ausgang installiert/i));
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-1', { hasRcd: true });

    const reenabledNode: InspectorNode<'inverter'> = {
      ...invNode,
      data: { label: 'Wechselrichter', continuousPower: 1200, hasRcd: true },
    };
    rerender(<InverterInspector node={reenabledNode} onUpdateNodeData={onUpdateNodeData} />);
    expect(screen.getByLabelText(/FI-Typ des integrierten/i)).toHaveValue('');
    expect(screen.getByLabelText(/Herstellernachweis/i)).not.toBeChecked();
  });

  it('empfiehlt bei fehlendem RCD einen 30-mA-FI Typ B (oder Typ A/F nur mit Herstellernachweis) statt Typ A pauschal', () => {
    const invNode: InspectorNode<'inverter'> = {
      id: 'inv-1',
      type: 'inverter',
      position: { x: 0, y: 0 },
      data: { label: 'Wechselrichter', continuousPower: 1200, hasRcd: false },
    };
    render(<InverterInspector node={invNode} />);

    const warning = screen.getByText(/muss der Ausgangskreis einen FI-Schutzschalter/i);
    expect(warning).toHaveTextContent(/30 mA, Typ B/i);
    expect(warning).toHaveTextContent(/Typ A\/F nur mit Herstellernachweis/i);
    expect(warning).toHaveTextContent(/keine glatten Gleichfehlerströme/i);
    expect(warning).not.toHaveTextContent(/30 mA, Typ A\)/i);
  });
});

describe('PowerstationInspector — FI-Schutzschalter abwählen und reaktivieren', () => {
  it('löscht rcdType und rcdProofNoSmoothDc beim Abwählen von hasRcd und behält min-h-11 Touch-Ziele', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const psNode: InspectorNode<'powerstation'> = {
      id: 'ps-rcd',
      type: 'powerstation',
      position: { x: 0, y: 0 },
      data: {
        label: 'Powerstation 2000',
        capacityWh: 2048,
        continuousPower: 2400,
        hasRcd: true,
        rcdType: 'A',
        rcdProofNoSmoothDc: true,
      },
    };
    const { rerender } = render(
      <PowerstationInspector node={psNode} nodes={[psNode]} edges={[]} onUpdateNodeData={onUpdateNodeData} />
    );

    const toggle = screen.getByLabelText(/Integrierter FI-Schutzschalter \(RCD\)/i);
    expect(toggle.closest('label')).toHaveClass('min-h-11');
    const proofCheckbox = screen.getByLabelText(/Herstellernachweis: keine glatten Gleichfehlerströme/i);
    expect(proofCheckbox.closest('label')).toHaveClass('min-h-11');

    fireEvent.click(toggle);
    expect(onUpdateNodeData).toHaveBeenCalledWith('ps-rcd', {
      hasRcd: false,
      rcdType: undefined,
      rcdProofNoSmoothDc: undefined,
    });

    const disabledNode: InspectorNode<'powerstation'> = {
      ...psNode,
      data: { label: 'Powerstation 2000', capacityWh: 2048, continuousPower: 2400, hasRcd: false },
    };
    rerender(
      <PowerstationInspector
        node={disabledNode}
        nodes={[disabledNode]}
        edges={[]}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    onUpdateNodeData.mockClear();

    fireEvent.click(screen.getByLabelText(/Integrierter FI-Schutzschalter \(RCD\)/i));
    expect(onUpdateNodeData).toHaveBeenCalledWith('ps-rcd', { hasRcd: true });

    const reenabledNode: InspectorNode<'powerstation'> = {
      ...psNode,
      data: { label: 'Powerstation 2000', capacityWh: 2048, continuousPower: 2400, hasRcd: true },
    };
    rerender(
      <PowerstationInspector
        node={reenabledNode}
        nodes={[reenabledNode]}
        edges={[]}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    expect(screen.getByLabelText(/FI-Typ des integrierten/i)).toHaveValue('');
    expect(screen.getByLabelText(/Herstellernachweis: keine glatten Gleichfehlerströme/i)).not.toBeChecked();
  });
});

describe('ShorePowerInspector — Netzform der Einspeisung', () => {
  it('schreibt TN-S in das Bauteil und macht die PEN-Freiheit damit deklarierbar', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    render(<ShorePowerInspector node={shorePowerNode({})} onUpdateNodeData={onUpdateNodeData} />);

    fireEvent.change(screen.getByLabelText(/Netzform der Einspeisung/i), { target: { value: 'TN-S' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('shore-1', { systemForm: 'TN-S' });
  });

  it('zeigt FI-Typ-Auswahl nur bei installiertem RCD und schreibt rcdType', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const { rerender } = render(
      <ShorePowerInspector node={shorePowerNode({ hasRcd: false })} onUpdateNodeData={onUpdateNodeData} />
    );
    expect(screen.queryByLabelText(/FI-Typ \(RCD\)/i)).not.toBeInTheDocument();

    rerender(
      <ShorePowerInspector node={shorePowerNode({ hasRcd: true })} onUpdateNodeData={onUpdateNodeData} />
    );
    const select = screen.getByLabelText(/FI-Typ \(RCD\)/i);
    fireEvent.change(select, { target: { value: 'B' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('shore-1', { rcdType: 'B' });

    fireEvent.change(select, { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('shore-1', { rcdType: undefined });
  });

  it('löscht rcdType beim Abwählen von hasRcd ohne rcdProofNoSmoothDc', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    render(
      <ShorePowerInspector
        node={shorePowerNode({ hasRcd: true, rcdType: 'B' })}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    fireEvent.click(screen.getByLabelText(/RCD \(FI-Schalter\) 30mA installiert/i));
    expect(onUpdateNodeData).toHaveBeenCalledWith('shore-1', {
      hasRcd: false,
      rcdType: undefined,
    });
  });
});

describe('Consumer230VInspector — Modellgrenzen im Bauteil-Inspektor', () => {
  it('nennt die nicht modellierten Gegenstände und die Pflicht zur Fachprüfung im Klartext', () => {
    render(
      <Consumer230VInspector
        node={{
          id: 'consumer-1',
          type: 'consumer230v',
          position: { x: 0, y: 0 },
          data: { watts: 800, hours: 2 },
        }}
      />
    );
    const note = screen.getByTestId('inspector-230v-scope-note');
    expect(note).toHaveTextContent('230-V-Modellgrenzen');
    expect(note).not.toHaveTextContent('NET-003');
    expect(note).toHaveTextContent('L/N/PE');
    expect(note).toHaveTextContent('Umschaltung');
    expect(note).toHaveTextContent('Rückspeiseschutz');
    expect(note).toHaveTextContent('qualifiziertes Personal');
  });
});

/**
 * AUD-005 — Semantik-Bruch zwischen Auswahl und Kabelauslegung.
 *
 * Der Nutzer wählt „gleichzeitige 230-V-Geräte". Diese Auswahl steuert nur die
 * Überlast-Prüfung (Karten-Badge + Dashboard-Warnung). Das Strommodell
 * (`buildAcIslandWatts` in lib/electricalGraph/currentFlow.ts) summiert dagegen
 * ALLE consumer230v der AC-Insel — Kabel und Sicherung werden also für die
 * volle Insel ausgelegt. Das ist die sichere Seite, war aber nicht erklärt:
 * Karte sagte „nicht überlastet", das Kabel wurde für ein Vielfaches geführt.
 *
 * Die Auslegung bleibt unverändert konservativ. Diese Tests halten fest, dass
 * die Oberfläche den Unterschied jetzt benennt statt ihn zu verstecken.
 */
describe('InverterInspector — AUD-005 Gleichzeitigkeit ist eine Überlast-Prüfung', () => {
  const inverter = (data: Record<string, unknown>): InspectorNode<'inverter'> => ({
    id: 'inv-1',
    type: 'inverter',
    position: { x: 0, y: 0 },
    data: { label: 'Wechselrichter', continuousPower: 1000, ...data },
  });

  const acConsumer = (id: string, watts: number) => ({
    id,
    type: 'consumer230v' as const,
    position: { x: 0, y: 0 },
    data: { label: id, watts },
  });

  it('erklärt, dass Kabel und Schutz für ALLE angeschlossenen Verbraucher ausgelegt werden', () => {
    render(
      <InverterInspector
        node={inverter({ concurrentDevices: ['cooker'] })}
        nodes={[acConsumer('coffee', 1500), acConsumer('cooker', 500)]}
        onUpdateNodeData={vi.fn()}
      />
    );

    expect(screen.getByText(/Gleichzeitige Nutzung \(Überlast-Prüfung\)/i)).toBeInTheDocument();
    expect(screen.getByText(/alle angeschlossenen 230-V-Verbraucher/i, { exact: false })).toBeInTheDocument();
  });

  it('zeigt die ausgewählte Leistung getrennt von der Dauerleistung', () => {
    render(
      <InverterInspector
        node={inverter({ concurrentDevices: ['cooker'] })}
        nodes={[acConsumer('coffee', 1500), acConsumer('cooker', 500)]}
        onUpdateNodeData={vi.fn()}
      />
    );

    const readout = screen.getByTestId('inverter-concurrent-watts');
    // Nur der Kocher ist ausgewählt: 500 W, nicht die Insel-Summe 2000 W.
    expect(readout.textContent).toContain('500 W');
    expect(readout.textContent).toContain('1000 W');
    expect(readout.textContent).not.toContain('2000 W');
  });

  it('berechnet und zeigt die Anlaufspitze der gleichzeitig gewählten 230-V-Verbraucher live an', () => {
    const { rerender } = render(
      <InverterInspector
        node={inverter({ continuousPower: 1600, surgePower: 2000, concurrentDevices: ['fridge', 'cooker'] })}
        nodes={[
          {
            id: 'fridge',
            type: 'consumer230v' as const,
            position: { x: 0, y: 0 },
            data: { label: 'Kühlschrank', watts: 350, loadCategory: 'compressor' },
          },
          acConsumer('cooker', 500),
        ]}
        onUpdateNodeData={vi.fn()}
      />
    );

    // Dauerlast: 350 + 500 = 850 W; Anlaufspitze: 350 * 5 + 500 = 2250 W > 2000 W surgePower
    const surgeReadout = screen.getByTestId('inverter-concurrent-surge');
    expect(surgeReadout.textContent).toContain('2250 W');
    expect(surgeReadout.textContent).toContain('2000 W');
    expect(screen.getByText(/überschreitet die Spitzenleistung/i)).toBeInTheDocument();

    // Ohne surgePower wird ungeprüft ausgewiesen
    rerender(
      <InverterInspector
        node={inverter({ continuousPower: 1600, concurrentDevices: ['fridge'] })}
        nodes={[
          {
            id: 'fridge',
            type: 'consumer230v' as const,
            position: { x: 0, y: 0 },
            data: { label: 'Kühlschrank', watts: 350, loadCategory: 'compressor' },
          },
        ]}
        onUpdateNodeData={vi.fn()}
      />
    );
    expect(screen.getByTestId('inverter-concurrent-surge').textContent).toContain('1750 W');
    expect(screen.getByTestId('inverter-concurrent-surge').textContent).toContain('ungeprüft');
  });

  it('zeigt eine kritische Dauerlast-Warnkarte unabhängig von der Spitzenleistung und nutzt watts-Fallback', () => {
    const { rerender } = render(
      <InverterInspector
        node={{
          id: 'inv-legacy',
          type: 'inverter',
          position: { x: 0, y: 0 },
          data: { label: 'Legacy Inverter', watts: 1500, surgePower: 4000, concurrentDevices: ['a', 'b'] },
        }}
        nodes={[acConsumer('a', 1000), acConsumer('b', 800)]}
        onUpdateNodeData={vi.fn()}
      />
    );

    const wattsReadout = screen.getByTestId('inverter-concurrent-watts');
    expect(wattsReadout.textContent).toContain('1800 W');
    expect(wattsReadout.textContent).toContain('1500 W');
    expect(wattsReadout.querySelector('strong')?.className).toContain('text-signal');
    const warning = screen.getByTestId('inverter-continuous-overload-warning');
    expect(warning.className).toContain('warn-card-critical');
    expect(warning.textContent).toContain('1800 W');
    expect(warning.textContent).toContain('1500 W');

    rerender(
      <InverterInspector
        node={{
          id: 'inv-legacy',
          type: 'inverter',
          position: { x: 0, y: 0 },
          data: { label: 'Legacy Inverter', watts: 1500, surgePower: 4000, concurrentDevices: ['a'] },
        }}
        nodes={[acConsumer('a', 1000), acConsumer('b', 800)]}
        onUpdateNodeData={vi.fn()}
      />
    );

    expect(screen.queryByTestId('inverter-continuous-overload-warning')).not.toBeInTheDocument();
  });
});

describe('PowerstationInspector — Gleichzeitige 230-V-Verbraucher & Anlaufspitze', () => {
  const powerstation = (data: Record<string, unknown>): InspectorNode<'powerstation'> => ({
    id: 'ps-1',
    type: 'powerstation',
    position: { x: 0, y: 0 },
    data: {
      label: 'EcoFlow DELTA 2',
      capacityWh: 1024,
      chemistry: 'LiFePO4',
      continuousPower: 1800,
      surgePower: 2700,
      ...data,
    },
  });

  const acConsumer = (
    id: string,
    label: string,
    watts: number,
    loadCategory?: 'resistive' | 'compressor'
  ) => ({
    id,
    type: 'consumer230v' as const,
    position: { x: 0, y: 0 },
    data: { label, watts, ...(loadCategory ? { loadCategory } : {}) },
  });

  it('erlaubt Auswahl von concurrentDevices, persistiert sie via onUpdateNodeData und zeigt Anlaufspitze an', () => {
    const onUpdateNodeData = vi.fn();
    const consumerNodes = [
      acConsumer('ac-comp', 'Klimagerät', 500, 'compressor'),
      acConsumer('ac-coffee', 'Kaffeemaschine', 500, 'resistive'),
    ];

    const { rerender } = render(
      <PowerstationInspector
        node={powerstation({ concurrentDevices: [] })}
        nodes={consumerNodes}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    const compCheckbox = screen.getByLabelText(/Klimagerät/i);
    fireEvent.click(compCheckbox);
    expect(onUpdateNodeData).toHaveBeenCalledWith('ps-1', { concurrentDevices: ['ac-comp'] });

    // Mit beiden Geräten ausgewählt: Dauerlast 1000 W, Anlaufspitze 500 * 5 + 500 = 3000 W > 2700 W
    rerender(
      <PowerstationInspector
        node={powerstation({ concurrentDevices: ['ac-comp', 'ac-coffee'] })}
        nodes={consumerNodes}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    expect(screen.getByTestId('powerstation-concurrent-watts').textContent).toContain('1000 W');
    expect(screen.getByTestId('powerstation-concurrent-surge').textContent).toContain('3000 W');
    expect(screen.getByTestId('powerstation-concurrent-surge').textContent).toContain('2700 W');
    expect(screen.getByText(/überschreitet die Spitzenleistung der Powerstation/i)).toBeInTheDocument();

    // Abwählen entfernt den Verbraucher aus concurrentDevices
    fireEvent.click(screen.getByLabelText(/Kaffeemaschine/i));
    expect(onUpdateNodeData).toHaveBeenLastCalledWith('ps-1', { concurrentDevices: ['ac-comp'] });
  });

  it('zeigt eine kritische Dauerlast-Warnkarte auch wenn die Spitzenleistung nicht überschritten ist', () => {
    const consumerNodes = [
      acConsumer('ac-kettle', 'Wasserkocher', 1200, 'resistive'),
      acConsumer('ac-coffee', 'Kaffeemaschine', 1000, 'resistive'),
    ];

    const { rerender } = render(
      <PowerstationInspector
        node={powerstation({
          continuousPower: 1800,
          surgePower: 3600,
          concurrentDevices: ['ac-kettle', 'ac-coffee'],
        })}
        nodes={consumerNodes}
        onUpdateNodeData={vi.fn()}
      />
    );

    // Dauerlast: 2200 W > 1800 W, Anlaufspitze: 2200 W <= 3600 W
    const wattsReadout = screen.getByTestId('powerstation-concurrent-watts');
    expect(wattsReadout.textContent).toContain('2200 W');
    expect(wattsReadout.textContent).toContain('1800 W');
    expect(wattsReadout.querySelector('strong')?.className).toContain('text-signal');

    const warning = screen.getByTestId('powerstation-continuous-overload-warning');
    expect(warning.className).toContain('warn-card-critical');
    expect(warning.textContent).toContain('2200 W');
    expect(warning.textContent).toContain('1800 W');
    expect(screen.queryByText(/überschreitet die Spitzenleistung der Powerstation/i)).not.toBeInTheDocument();

    // Innerhalb der Dauerleistung verschwindet die Warnkarte
    rerender(
      <PowerstationInspector
        node={powerstation({
          continuousPower: 1800,
          surgePower: 3600,
          concurrentDevices: ['ac-kettle'],
        })}
        nodes={consumerNodes}
        onUpdateNodeData={vi.fn()}
      />
    );
    expect(screen.queryByTestId('powerstation-continuous-overload-warning')).not.toBeInTheDocument();
  });

  it('nutzt den watts-Fallback für die Dauerlast-Prüfung bei Legacy-Powerstations', () => {
    const consumerNodes = [acConsumer('ac-kettle', 'Wasserkocher', 1600, 'resistive')];
    render(
      <PowerstationInspector
        node={{
          id: 'ps-legacy',
          type: 'powerstation',
          position: { x: 0, y: 0 },
          data: {
            label: 'Alte Powerstation',
            watts: 1200,
            concurrentDevices: ['ac-kettle'],
          },
        }}
        nodes={consumerNodes}
        onUpdateNodeData={vi.fn()}
      />
    );

    const warning = screen.getByTestId('powerstation-continuous-overload-warning');
    expect(warning.textContent).toContain('1600 W');
    expect(warning.textContent).toContain('1200 W');
  });
});

describe('Consumer230VInspector — Lastkategorie und Anlauffaktor', () => {
  it('speichert loadCategory und eine optionale surgeMultiplier-Überschreibung', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    render(
      <Consumer230VInspector
        node={{
          id: 'consumer-1',
          type: 'consumer230v',
          position: { x: 0, y: 0 },
          data: { watts: 200, hours: 2 },
        }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    fireEvent.change(screen.getByLabelText(/Lastkategorie/i), { target: { value: 'compressor' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('consumer-1', { loadCategory: 'compressor' });

    fireEvent.change(screen.getByLabelText(/Anlauffaktor-Überschreibung/i), { target: { value: '4.5' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('consumer-1', { surgeMultiplier: 4.5 });
  });
});

describe('InverterInspector — neutralEarthBond (NET-002), hours und acSourceId', () => {
  const inverterNode = (data: Record<string, unknown> = {}): InspectorNode<'inverter'> => ({
    id: 'inv-1',
    type: 'inverter',
    position: { x: 0, y: 0 },
    data: { label: 'Wechselrichter', continuousPower: 1600, hasRcd: true, ...data },
  });

  it('lässt neutralEarthBond initial leer und behebt NET-002 UNVERIFIABLE nach Auswahl', () => {
    let selectedBond: 'always' | 'dynamic' | 'never' | undefined;
    render(
      <InverterInspector
        node={inverterNode()}
        onUpdateNodeData={(_id, patch) => {
          selectedBond = patch.neutralEarthBond as 'always' | 'dynamic' | 'never' | undefined;
        }}
      />
    );

    const select = screen.getByLabelText(/N-PE-Erdungsschlüssel/i) as HTMLSelectElement;
    expect(select.value).toBe('');

    const runNet002 = (bond: 'always' | 'dynamic' | 'never' | undefined) => {
      const base = islandPlan();
      const nodes = base.nodes.map((n) =>
        n.id === 'inv1'
          ? { ...n, data: { ...n.data, hasRcd: true, ...(bond ? { neutralEarthBond: bond } : {}) } }
          : n
      );
      const graph = buildConductionGraph(nodes, base.edges);
      return checkIslandFaultLoop({ nodes, edges: base.edges, graph, options: verificationOptions() });
    };

    // Ohne Angabe meldet NET-002 UNPROVABLE / UNVERIFIABLE
    const before = runNet002(undefined);
    expect(before.ruleId).toBe('NET-002-island-fault-loop');
    expect(before.status).toBe('UNPROVABLE');
    expect(before.events[0]?.kind).toBe('UNVERIFIABLE');

    // Nutzer wählt 'dynamic' im Inspector → NET-002 wechselt auf PASS
    fireEvent.change(select, { target: { value: 'dynamic' } });
    expect(selectedBond).toBe('dynamic');
    const after = runNet002(selectedBond);
    expect(after.status).toBe('PASS');
    expect(after.events).toEqual([]);
  });

  it('erlaubt optionale Einschaltdauer (hours 0–24) und Zurücksetzen auf undefined', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const { rerender } = render(
      <InverterInspector node={inverterNode()} onUpdateNodeData={onUpdateNodeData} />
    );

    const hoursInput = screen.getByLabelText(/Einschaltdauer/i) as HTMLInputElement;
    expect(hoursInput.value).toBe('');

    fireEvent.change(hoursInput, { target: { value: '6.5' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-1', { hours: 6.5 });

    onUpdateNodeData.mockClear();
    rerender(<InverterInspector node={inverterNode({ hours: 6.5 })} onUpdateNodeData={onUpdateNodeData} />);
    fireEvent.change(screen.getByLabelText(/Einschaltdauer/i), { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-1', { hours: undefined });
  });

  it('bietet acSourceId für den Landstrom-Eingang an und schließt sich selbst aus', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const nodes = [
      { id: 'shore-1', type: 'shorePower', position: { x: 0, y: 0 }, data: { label: 'CEE 16A' } },
      inverterNode(),
    ];
    render(<InverterInspector node={inverterNode()} nodes={nodes} onUpdateNodeData={onUpdateNodeData} />);

    const select = screen.getByLabelText(/Speisende 230-V-Quelle/i);
    expect(screen.getByRole('option', { name: /CEE 16A \(Landstrom\)/i })).toBeInTheDocument();
    expect(
      screen.queryByRole('option', { name: /Wechselrichter \(Wechselrichter\)/i })
    ).not.toBeInTheDocument();

    fireEvent.change(select, { target: { value: 'shore-1' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-1', { acSourceId: 'shore-1' });
  });
});

describe('AC-Quellenzuordnung (acSourceId) — logische Auswahl vs. physischer Konflikt', () => {
  it('weist über Consumer230VInspector acSourceId zu, überdeckt aber keine physische Paralleleinspeisung', () => {
    let assignedSourceId: string | undefined;
    const shore = {
      id: 'shore-1',
      type: 'shorePower',
      position: { x: 0, y: 0 },
      data: { label: 'Landstrom' },
    };
    const inv = { id: 'inv-1', type: 'inverter', position: { x: 0, y: 0 }, data: { label: 'MultiPlus' } };
    const load: InspectorNode<'consumer230v'> = {
      id: 'load-1',
      type: 'consumer230v',
      position: { x: 0, y: 0 },
      data: { label: 'Steckdose Küche', watts: 1000 },
    };
    const edges = [
      { id: 'e1', source: 'shore-1', sourceHandle: 'ac_out', target: 'load-1', targetHandle: 'ac_in' },
      { id: 'e2', source: 'inv-1', sourceHandle: 'ac_out', target: 'load-1', targetHandle: 'ac_in' },
    ];

    // Vor Auswahl: multiple-sources Konflikt
    const before = buildAcSystem([shore, inv, load], edges);
    expect(before.conflicts.some((c) => c.kind === 'multiple-sources' && c.loadId === 'load-1')).toBe(true);

    render(
      <Consumer230VInspector
        node={load}
        nodes={[shore, inv, load]}
        onUpdateNodeData={(_id, patch) => {
          assignedSourceId = patch.acSourceId as string | undefined;
        }}
      />
    );
    fireEvent.change(screen.getByLabelText(/Speisende 230-V-Quelle/i), { target: { value: 'inv-1' } });
    expect(assignedSourceId).toBe('inv-1');

    // Ohne physische Doppelverdrahtung löst acSourceId die Zuordnung eindeutig auf
    const unwired = buildAcSystem(
      [shore, inv, { ...load, data: { ...load.data, acSourceId: assignedSourceId } }],
      []
    );
    expect(unwired.conflicts).toEqual([]);
    expect(unwired.sourceOfLoad.get('load-1')).toBe('inv-1');

    // Mit physischer Paralleleinspeisung bleibt multiple-sources aktiv (fail-closed)
    const stillDualWired = buildAcSystem(
      [shore, inv, { ...load, data: { ...load.data, acSourceId: assignedSourceId } }],
      edges
    );
    expect(stillDualWired.conflicts.some((c) => c.kind === 'multiple-sources' && c.loadId === 'load-1')).toBe(
      true
    );
  });

  it('zeigt acSourceId im ChargerInspector nur bei acBatteryCharger', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const shore = {
      id: 'shore-1',
      type: 'shorePower',
      position: { x: 0, y: 0 },
      data: { label: 'Landstrom' },
    };

    const { rerender } = render(
      <ChargerInspector
        node={{ id: 'achg-1', type: 'acBatteryCharger', position: { x: 0, y: 0 }, data: { amps: 30 } }}
        nodes={[shore]}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    fireEvent.change(screen.getByLabelText(/Speisende 230-V-Quelle/i), { target: { value: 'shore-1' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('achg-1', { acSourceId: 'shore-1' });

    rerender(
      <ChargerInspector
        node={{ id: 'mppt-1', type: 'mpptController', position: { x: 0, y: 0 }, data: { amps: 30 } }}
        nodes={[shore]}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    expect(screen.queryByLabelText(/Speisende 230-V-Quelle/i)).not.toBeInTheDocument();
  });
});

describe('FuseInspector — fuseType, i2A und fuseBreakingCapacity', () => {
  const fuseNode = (data: Record<string, unknown> = {}): InspectorNode<'fuse'> => ({
    id: 'fuse-1',
    type: 'fuse',
    position: { x: 0, y: 0 },
    data: { rating: 100, ...data },
  });

  it('lässt Schutzfelder initial leer und schreibt gültige Datenblattwerte ins Modell', () => {
    const patchLog: Record<string, unknown> = { rating: 100 };
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>((_id, patch) => {
      Object.assign(patchLog, patch);
    });

    render(<FuseInspector node={fuseNode()} onUpdateNodeData={onUpdateNodeData} />);

    const typeSelect = screen.getByLabelText(/Sicherungs-Bauform/i) as HTMLSelectElement;
    const i2Input = screen.getByLabelText(/Prüfstrom I₂/i) as HTMLInputElement;
    const bcInput = screen.getByLabelText(/Abschaltvermögen/i) as HTMLInputElement;

    expect(typeSelect.value).toBe('');
    expect(i2Input.value).toBe('');
    expect(bcInput.value).toBe('');

    fireEvent.change(typeSelect, { target: { value: 'classT' } });
    fireEvent.change(i2Input, { target: { value: '160' } });
    fireEvent.change(bcInput, { target: { value: '20000' } });

    expect(onUpdateNodeData).toHaveBeenCalledWith('fuse-1', { fuseType: 'classT' });
    expect(onUpdateNodeData).toHaveBeenCalledWith('fuse-1', { i2A: 160 });
    expect(onUpdateNodeData).toHaveBeenCalledWith('fuse-1', { fuseBreakingCapacity: 20000 });

    const behavior = componentBehavior(fuseNode(patchLog));
    expect(behavior).toMatchObject({
      kind: 'PROTECTION',
      device: {
        variant: 'classT',
        ratedCurrentA: 100,
        i2A: 160,
        breakingCapacityA: 20000,
      },
    });
  });

  it('lehnt 0 A für i2A und Abschaltvermögen ab und erlaubt Zurücksetzen auf undefined', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    render(
      <FuseInspector
        node={fuseNode({ fuseType: 'midi', i2A: 160, fuseBreakingCapacity: 2000 })}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    fireEvent.change(screen.getByLabelText(/Prüfstrom I₂/i), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText(/Abschaltvermögen/i), { target: { value: '0' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Sicherungs-Bauform/i), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText(/Prüfstrom I₂/i), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText(/Abschaltvermögen/i), { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('fuse-1', { fuseType: undefined });
    expect(onUpdateNodeData).toHaveBeenCalledWith('fuse-1', { i2A: undefined });
    expect(onUpdateNodeData).toHaveBeenCalledWith('fuse-1', { fuseBreakingCapacity: undefined });
  });

  it('zeigt DC-Spannungsgrenzen, warnt bei 32-V-Bauform auf 51,2 V und pflegt fuseMaxVoltageV', () => {
    const patchLog: Record<string, unknown> = { rating: 100, fuseType: 'anl' };
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>((_id, patch) => {
      Object.assign(patchLog, patch);
    });

    const { rerender } = render(
      <FuseInspector
        node={fuseNode({ fuseType: 'anl' })}
        systemVoltage={51.2}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    const select = screen.getByLabelText(/Sicherungs-Bauform/i) as HTMLSelectElement;
    const optionTexts = Array.from(select.options).map((o) => o.text);
    expect(optionTexts.find((t) => t.includes('ANL'))).toContain('bis 32 V DC');
    expect(optionTexts.find((t) => t.includes('ANL'))).toContain('nicht für 51,2 V geeignet');
    expect(optionTexts.find((t) => t.includes('MRBF'))).toContain('2 kA @ 48 V');
    expect(optionTexts.find((t) => t.includes('Class T'))).toContain('bis 160 V DC');

    expect(screen.getByRole('alert')).toHaveTextContent(/32 V DC/i);

    const maxVInput = screen.getByLabelText(/Max\. DC-Spannung/i) as HTMLInputElement;
    fireEvent.change(maxVInput, { target: { value: '70' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('fuse-1', { fuseMaxVoltageV: 70 });

    const behavior = componentBehavior(fuseNode(patchLog));
    expect(behavior).toMatchObject({
      kind: 'PROTECTION',
      device: { variant: 'anl', maxVoltageV: 70 },
    });

    rerender(
      <FuseInspector
        node={fuseNode({ fuseType: 'anl', fuseMaxVoltageV: 70 })}
        systemVoltage={51.2}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('dokumentiert gPV (10×38 mm, 1 000 V DC, 10 kA) und gPV-I₂-Normdeckung in den Hilfetexten', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    render(
      <FuseInspector node={fuseNode({ rating: 15, fuseType: 'gpv' })} onUpdateNodeData={onUpdateNodeData} />
    );

    expect(
      screen.getByText(/gPV 10×38 mm bis 1 000 V DC \/ 10 kA für PV-Stränge 1–30 A/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/ATO, gPV und Class T belegt/i)).toBeInTheDocument();

    const select = screen.getByLabelText(/Sicherungs-Bauform/i) as HTMLSelectElement;
    expect(select.value).toBe('gpv');
  });
});

describe('ConsumerInspector, Consumer230VInspector, Busbar, ShorePower & RoofSolar', () => {
  it('setzt loadClass an DC- und 230-V-Verbrauchern und aktualisiert das Spannungsfall-Budget', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const dcNode: InspectorNode<'consumer'> = {
      id: 'dc-1',
      type: 'consumer',
      position: { x: 0, y: 0 },
      data: { watts: 40, hours: 4 },
    };
    render(<ConsumerInspector node={dcNode} onUpdateNodeData={onUpdateNodeData} />);

    fireEvent.change(screen.getByLabelText(/Lastklasse/i), { target: { value: 'safety' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('dc-1', { loadClass: 'safety' });
    expect(
      voltageDropBudgetPercent(
        loadClassOf({ ...dcNode, data: { ...dcNode.data, loadClass: 'safety' } }),
        'dc'
      )
    ).toBe(1);

    onUpdateNodeData.mockClear();
    const acNode: InspectorNode<'consumer230v'> = {
      id: 'ac-1',
      type: 'consumer230v',
      position: { x: 0, y: 0 },
      data: { watts: 500, hours: 1 },
    };
    render(<Consumer230VInspector node={acNode} onUpdateNodeData={onUpdateNodeData} />);
    const selects = screen.getAllByLabelText(/Lastklasse/i);
    fireEvent.change(selects[selects.length - 1]!, { target: { value: 'sensitive' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('ac-1', { loadClass: 'sensitive' });
  });

  it('setzt busbar.role im ComponentInfoInspector', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const busbarNode = {
      id: 'bus-1',
      type: 'busbar',
      position: { x: 0, y: 0 },
      data: { rating: 250 },
    };
    render(<ComponentInfoInspector node={busbarNode} onUpdateNodeData={onUpdateNodeData} />);

    const select = screen.getByLabelText(/Polarität \/ Rolle/i) as HTMLSelectElement;
    expect(select.value).toBe('');

    fireEvent.change(select, { target: { value: 'negative' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('bus-1', { role: 'negative' });
  });

  it('blendet Integrierte Sicherungen bei Minus-Sammelschienen aus und zeigt deutschen Hinweis', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const negativeBusbar = {
      id: 'bus-neg',
      type: 'busbar',
      position: { x: 0, y: 0 },
      data: {
        label: 'Minus-Sammelschiene',
        role: 'negative' as const,
        rating: 250,
        fused: true,
        fuseSlots: 4,
        branchFuseRating: 100,
        fuseType: 'mega' as const,
      },
    };
    render(<ComponentInfoInspector node={negativeBusbar} onUpdateNodeData={onUpdateNodeData} />);

    expect(screen.queryByLabelText(/Integrierte Sicherungen/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Sicherungsplätze/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Abgangssicherung/i)).not.toBeInTheDocument();
    expect(
      screen.getByText(/Integrierte Sicherungen stehen nur für Plus- oder zweipolige Sammelschienen/i)
    ).toBeInTheDocument();
  });

  it('warnt im ComponentInfoInspector bei falsch gepolten Kanten und meldet getrennte Kanten beim Rollenwechsel', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const busbarNode = {
      id: 'bus-1',
      type: 'busbar',
      position: { x: 0, y: 0 },
      data: { rating: 250, role: 'positive' as const },
    };
    const attachedEdges = [
      { id: 'e-plus', source: 'bat-1', target: 'bus-1', sourceHandle: 'plus', targetHandle: 'plus' },
      { id: 'e-minus', source: 'bus-1', target: 'con-1', sourceHandle: 'minus', targetHandle: 'minus' },
    ];
    render(
      <ComponentInfoInspector node={busbarNode} onUpdateNodeData={onUpdateNodeData} edges={attachedEdges} />
    );

    // Bestehende Minus-Kante an Plus-Schiene löst Warnhinweis aus
    expect(screen.getByRole('alert')).toHaveTextContent(
      /1 angeschlossene Leitung passt nicht zur gewählten Polarität/i
    );

    // Wechsel auf Minus trennt die Plus-Kante (1 Leitung) und meldet es
    const select = screen.getByLabelText(/Polarität \/ Rolle/i) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'negative' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('bus-1', { role: 'negative' });
    expect(screen.getByRole('status')).toHaveTextContent(
      /1 nicht passende Leitung wurde beim Polaritätswechsel getrennt/i
    );
  });

  it('meldet getrennte Gegenpol-Leitungen beim Zurücksetzen der Rolle auf einer Plus-benannten Sammelschiene', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const busbarNode = {
      id: 'bus-dual',
      type: 'busbar',
      position: { x: 0, y: 0 },
      data: { label: 'Plus-Verteiler', rating: 250, role: 'dual' as const },
    };
    const attachedEdges = [
      { id: 'e-plus', source: 'bat-1', target: 'bus-dual', sourceHandle: 'plus', targetHandle: 'plus' },
      { id: 'e-minus', source: 'bus-dual', target: 'con-1', sourceHandle: 'minus', targetHandle: 'minus' },
    ];
    render(
      <ComponentInfoInspector node={busbarNode} onUpdateNodeData={onUpdateNodeData} edges={attachedEdges} />
    );

    const select = screen.getByLabelText(/Polarität \/ Rolle/i) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: '' } });

    expect(onUpdateNodeData).toHaveBeenCalledWith('bus-dual', { role: undefined });
    expect(screen.getByRole('status')).toHaveTextContent(
      /1 nicht passende Leitung wurde beim Polaritätswechsel getrennt/i
    );
  });

  it('zeigt fehlenden busbar.rating im ComponentInfoInspector leer statt stillem 250-A-Fallback', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const busbarNode = {
      id: 'bus-legacy',
      type: 'busbar',
      position: { x: 0, y: 0 },
      data: { label: 'Alt-Schiene' },
    };
    render(<ComponentInfoInspector node={busbarNode} onUpdateNodeData={onUpdateNodeData} />);

    const input = screen.getByLabelText(/Maximaler Strom in Ampere/i) as HTMLInputElement;
    expect(input.value).toBe('');

    fireEvent.change(input, { target: { value: '300' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('bus-legacy', { rating: 300 });
  });

  it('pflegt shunt.rating im ComponentInfoInspector mit strikt positiver Validierung', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const shuntNode = {
      id: 'shunt-1',
      type: 'shunt',
      position: { x: 0, y: 0 },
      data: { label: 'Smart Shunt' },
    };
    render(<ComponentInfoInspector node={shuntNode} onUpdateNodeData={onUpdateNodeData} />);

    const input = screen.getByLabelText(/Dauerstrom \(A\)/i) as HTMLInputElement;
    expect(input.value).toBe('');

    fireEvent.change(input, { target: { value: '0' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '500' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('shunt-1', { rating: 500 });
  });

  it('setzt shorePower.acCurrentA optional und prüft die Obergrenze (1000 A)', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    render(<ShorePowerInspector node={shorePowerNode({})} onUpdateNodeData={onUpdateNodeData} />);

    const input = screen.getByLabelText(/Modellierter AC-Strom/i) as HTMLInputElement;
    expect(input.value).toBe('');

    fireEvent.change(input, { target: { value: '12.5' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('shore-1', { acCurrentA: 12.5 });

    onUpdateNodeData.mockClear();
    fireEvent.change(input, { target: { value: '1500' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('shore-1', { acCurrentA: undefined });
  });

  it('pflegt voc, isc und tempCoefficient (%/K ↔ 1/K) in RoofSolarInspector für Kalt-Voc-Prüfungen', () => {
    const stored: Record<string, unknown> = { width: 100, height: 150, watts: 200 };
    const roofSolarNode: InspectorNode<'roofSolar'> = {
      id: 'roof-solar-1',
      type: 'roofSolar',
      position: { x: 0, y: 0 },
      data: stored,
    };

    const { rerender } = render(
      <RoofSolarInspector
        node={roofSolarNode}
        onUpdateNodeData={(_id, patch) => {
          Object.assign(stored, patch);
        }}
      />
    );

    fireEvent.change(screen.getByLabelText(/Arbeitsspannung Vmp \(V\)/i), { target: { value: '36' } });
    fireEvent.change(screen.getByLabelText(/Kurzschlussstrom Isc/i), { target: { value: '10.8' } });
    fireEvent.change(screen.getByLabelText(/Leerlaufspannung Voc/i), { target: { value: '24' } });
    fireEvent.change(screen.getByLabelText(/Temp\.-Koeffizient Voc/i), { target: { value: '0.35' } });

    expect(stored.vmp).toBe(36);
    expect(stored.isc).toBe(10.8);
    expect(stored.voc).toBe(24);
    expect(stored.tempCoefficient).toBeCloseTo(-0.0035, 12);

    rerender(
      <RoofSolarInspector
        node={{ ...roofSolarNode, data: { ...stored } }}
        onUpdateNodeData={(_id, patch) => {
          Object.assign(stored, patch);
        }}
      />
    );
    fireEvent.change(screen.getByLabelText(/Arbeitsspannung Vmp \(V\)/i), { target: { value: '' } });
    expect(stored.vmp).toBeUndefined();

    const coldVoc = solarColdVocOf({ ...roofSolarNode, data: stored });
    expect(coldVoc).not.toBeNull();
    expect(coldVoc!).toBeCloseTo(27.78, 2); // 24 V * (1 + 0.0035 * 45 K)
  });
});

describe('BatteryInspector — Zellchemie Blei, Peukert-Grenzen & optionale Datenblattfelder', () => {
  const batteryNode = (data: Record<string, unknown>): InspectorNode<'battery'> => ({
    id: 'bat-1',
    type: 'battery',
    position: { x: 0, y: 0 },
    data: { capacity: 100, ...data },
  });

  it('bietet Blei als Zellchemie an und normalisiert Altdaten wie lead-acid sauber', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const { rerender } = render(
      <BatteryInspector node={batteryNode({ chemistry: 'LiFePO4' })} onUpdateNodeData={onUpdateNodeData} />
    );

    const select = screen.getByLabelText(/Zellchemie/i) as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['LiFePO4', 'AGM', 'Gel', 'Blei']);

    fireEvent.change(select, { target: { value: 'Blei' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('bat-1', { chemistry: 'Blei' });

    rerender(
      <BatteryInspector node={batteryNode({ chemistry: 'lead-acid' })} onUpdateNodeData={onUpdateNodeData} />
    );
    expect((screen.getByLabelText(/Zellchemie/i) as HTMLSelectElement).value).toBe('Blei');
  });

  it('validiert peukertExponent gegen Schema-Grenzen [1, 2]', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    render(<BatteryInspector node={batteryNode({})} onUpdateNodeData={onUpdateNodeData} />);

    const input = screen.getByLabelText(/Peukert-Exponent/i) as HTMLInputElement;
    expect(input.value).toBe('');

    fireEvent.change(input, { target: { value: '0.9' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    expect(screen.getByText(/zwischen 1 und 2/i)).toBeInTheDocument();

    fireEvent.change(input, { target: { value: '2.5' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '1,15' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('bat-1', { peukertExponent: 1.15 });
  });

  it('zeigt die 5 optionalen Batterie-Datenblattfelder ohne Angabe leer an und löscht auf undefined', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const optionalFields: Array<{ label: RegExp; key: string; value: number }> = [
      { label: /BMS Dauerentladung/i, key: 'bmsContinuousDischarge', value: 150 },
      { label: /BMS Peak-Entladung/i, key: 'bmsPeakDischarge', value: 300 },
      { label: /Innenwiderstand/i, key: 'internalResistance', value: 4.5 },
      { label: /Peukert-Exponent/i, key: 'peukertExponent', value: 1.12 },
      { label: /BMS Dauer-Ladestrom/i, key: 'bmsContinuousCharge', value: 100 },
    ];

    const { rerender } = render(
      <BatteryInspector node={batteryNode({})} onUpdateNodeData={onUpdateNodeData} />
    );
    for (const field of optionalFields) {
      expect((screen.getByLabelText(field.label) as HTMLInputElement).value).toBe('');
    }

    // Altplan mit gespeicherter 0 rendert sauber und bleibt löschbar
    rerender(
      <BatteryInspector
        node={batteryNode({
          bmsContinuousDischarge: 0,
          bmsPeakDischarge: 0,
          internalResistance: 0,
          peukertExponent: 0,
          bmsContinuousCharge: 0,
        })}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    for (const field of optionalFields) {
      expect((screen.getByLabelText(field.label) as HTMLInputElement).value).toBe('0');
    }

    rerender(
      <BatteryInspector
        node={batteryNode(Object.fromEntries(optionalFields.map((f) => [f.key, f.value])))}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    for (const field of optionalFields) {
      onUpdateNodeData.mockClear();
      fireEvent.change(screen.getByLabelText(field.label), { target: { value: '' } });
      expect(onUpdateNodeData).toHaveBeenCalledWith('bat-1', { [field.key]: undefined });
    }
  });
});

describe('InverterInspector — Eigenverbrauch (idleWatts) Schema-Grenzen [0, 1.000]', () => {
  it('akzeptiert 0..1000 W und lehnt Werte oberhalb von 1.000 W oder negativ ab', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    render(
      <InverterInspector
        node={{
          id: 'inv-1',
          type: 'inverter',
          position: { x: 0, y: 0 },
          data: { continuousPower: 1000, idleWatts: 10 },
        }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    const input = screen.getByLabelText(/Eigenverbrauch im Betrieb/i);

    fireEvent.change(input, { target: { value: '1001' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    expect(screen.getByText(/zwischen 0 und 1\.000 W/i)).toBeInTheDocument();

    fireEvent.change(input, { target: { value: '-1' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '1000' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-1', { idleWatts: 1000 });

    fireEvent.change(input, { target: { value: '0' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-1', { idleWatts: 0 });
  });
});

describe('ChargerInspector & SolarInspector — optionale Datenblattfelder (maxPvVoltage, isc, voc)', () => {
  it('maxPvVoltage am MPPT ist ohne Angabe leer und lässt sich auf undefined zurücksetzen', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const mppt = (data: Record<string, unknown>): InspectorNode<'mpptController'> => ({
      id: 'mppt-1',
      type: 'mpptController',
      position: { x: 0, y: 0 },
      data: { amps: 30, ...data },
    });

    const { rerender } = render(<ChargerInspector node={mppt({})} onUpdateNodeData={onUpdateNodeData} />);
    const input = screen.getByLabelText(/Max\. PV-Eingangsspannung/i) as HTMLInputElement;
    expect(input.value).toBe('');

    rerender(<ChargerInspector node={mppt({ maxPvVoltage: 100 })} onUpdateNodeData={onUpdateNodeData} />);
    fireEvent.change(screen.getByLabelText(/Max\. PV-Eingangsspannung/i), { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('mppt-1', { maxPvVoltage: undefined });
  });

  it('rendert maxPvIsc und startupVoltageOffset am MPPT, validiert Grenzen [0, 1000] / [0, 100] und löscht auf undefined', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const mppt = (data: Record<string, unknown>): InspectorNode<'mpptController'> => ({
      id: 'mppt-1',
      type: 'mpptController',
      position: { x: 0, y: 0 },
      data: { amps: 30, ...data },
    });

    const { rerender } = render(<ChargerInspector node={mppt({})} onUpdateNodeData={onUpdateNodeData} />);

    const iscInput = screen.getByLabelText(/Max\. PV-Kurzschlussstrom \(A\)/i) as HTMLInputElement;
    const offsetInput = screen.getByLabelText(/Startspannungs-Offset \(V\)/i) as HTMLInputElement;

    expect(iscInput.value).toBe('');
    expect(offsetInput.value).toBe('');
    expect(offsetInput.placeholder).toContain('5 V');
    expect(screen.getByText(/Standard von 5 V/i)).toBeInTheDocument();

    // Gültige Werte inkl. Dezimalkomma und Grenzen 0 / 1000 / 100
    fireEvent.change(iscInput, { target: { value: '20,5' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('mppt-1', { maxPvIsc: 20.5 });

    fireEvent.change(iscInput, { target: { value: '0' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('mppt-1', { maxPvIsc: 0 });

    fireEvent.change(iscInput, { target: { value: '1000' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('mppt-1', { maxPvIsc: 1000 });

    fireEvent.change(offsetInput, { target: { value: '3,5' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('mppt-1', { startupVoltageOffset: 3.5 });

    fireEvent.change(offsetInput, { target: { value: '0' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('mppt-1', { startupVoltageOffset: 0 });

    fireEvent.change(offsetInput, { target: { value: '100' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('mppt-1', { startupVoltageOffset: 100 });

    // Grenzen überschritten oder negativ → Fehler anzeigen, kein Update
    onUpdateNodeData.mockClear();
    fireEvent.change(iscInput, { target: { value: '1001' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    expect(screen.getByText(/zwischen 0 und 1\.000 A/i)).toBeInTheDocument();

    fireEvent.change(iscInput, { target: { value: '-1' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();

    fireEvent.change(offsetInput, { target: { value: '101' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    expect(screen.getByText(/zwischen 0 und 100 V/i)).toBeInTheDocument();

    fireEvent.change(offsetInput, { target: { value: '-0.5' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();

    // Leeren setzt beide Felder auf undefined zurück
    rerender(
      <ChargerInspector
        node={mppt({ maxPvIsc: 35, startupVoltageOffset: 5 })}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    fireEvent.change(screen.getByLabelText(/Max\. PV-Kurzschlussstrom \(A\)/i), { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('mppt-1', { maxPvIsc: undefined });

    fireEvent.change(screen.getByLabelText(/Startspannungs-Offset \(V\)/i), { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('mppt-1', { startupVoltageOffset: undefined });
  });

  it('zeigt vorkonfigurierte maxPvIsc- und startupVoltageOffset-Werte für alle MPPT-Presets', () => {
    const mpptPresets = HARDWARE_PRESETS.filter((preset) => preset.type === 'mpptController');
    expect(mpptPresets.length).toBeGreaterThanOrEqual(8);

    for (const preset of mpptPresets) {
      const { unmount } = render(
        <ChargerInspector
          node={{
            id: preset.id,
            type: 'mpptController',
            position: { x: 0, y: 0 },
            data: { ...preset.data },
          }}
        />
      );

      expect((screen.getByLabelText(/Max\. PV-Kurzschlussstrom \(A\)/i) as HTMLInputElement).value).toBe(
        String(preset.data.maxPvIsc)
      );
      expect((screen.getByLabelText(/Startspannungs-Offset \(V\)/i) as HTMLInputElement).value).toBe(
        String(preset.data.startupVoltageOffset)
      );
      unmount();
    }
  });

  it('zeigt maxPvIsc und startupVoltageOffset NICHT für charger, dcdcCharger oder acBatteryCharger', () => {
    const nonMpptVariants: Array<InspectorNode<'charger' | 'dcdcCharger' | 'acBatteryCharger'>> = [
      { id: 'chg-1', type: 'charger', position: { x: 0, y: 0 }, data: { amps: 20 } },
      { id: 'dcdc-1', type: 'dcdcCharger', position: { x: 0, y: 0 }, data: { amps: 30 } },
      { id: 'ac-1', type: 'acBatteryCharger', position: { x: 0, y: 0 }, data: { amps: 15 } },
    ];

    for (const variant of nonMpptVariants) {
      const { unmount } = render(<ChargerInspector node={variant} />);
      expect(screen.queryByLabelText(/Max\. PV-Kurzschlussstrom/i)).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/Startspannungs-Offset/i)).not.toBeInTheDocument();
      unmount();
    }
  });

  it('isc und voc am Solarmodul sind ohne Angabe leer und lassen sich auf undefined zurücksetzen', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const { rerender } = render(
      <SolarInspector node={solarNode({ watts: 200 })} onUpdateNodeData={onUpdateNodeData} />
    );

    expect((screen.getByLabelText(/Kurzschlussstrom Isc/i) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Leerlaufspannung Voc/i) as HTMLInputElement).value).toBe('');

    rerender(
      <SolarInspector
        node={solarNode({ watts: 200, isc: 10.5, voc: 22.4 })}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    fireEvent.change(screen.getByLabelText(/Kurzschlussstrom Isc/i), { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('solar-1', { isc: undefined });

    fireEvent.change(screen.getByLabelText(/Leerlaufspannung Voc/i), { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('solar-1', { voc: undefined });
  });
});

describe('ConduitInspector — VDE-Rohrgrößen und ungesetzter Typ', () => {
  const conduitNode = (data: Record<string, unknown>): InspectorNode<'conduit'> => ({
    id: 'conduit-1',
    type: 'conduit',
    position: { x: 0, y: 0 },
    data,
  });

  it('rendert alle VDE-Leerrohrgrößen (EN 20 bis EN 50) mit Innendurchmesser aus VDE_CONDUIT_INNER_DIAMETERS', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    render(
      <ConduitInspector node={conduitNode({ conduitType: 'EN 20' })} onUpdateNodeData={onUpdateNodeData} />
    );

    const select = screen.getByLabelText(/Rohrtyp/i) as HTMLSelectElement;
    const options = Array.from(select.options);

    expect(select.value).toBe('EN 20');
    expect(options.map((opt) => opt.value)).toEqual(Object.keys(VDE_CONDUIT_INNER_DIAMETERS));
    for (const [conduitType, innerDiameterMm] of Object.entries(VDE_CONDUIT_INNER_DIAMETERS)) {
      const option = options.find((opt) => opt.value === conduitType);
      expect(option).toBeDefined();
      expect(option?.textContent).toBe(`${conduitType} (${innerDiameterMm} mm Innen-Ø)`);
    }

    fireEvent.change(select, { target: { value: 'EN 50' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('conduit-1', { conduitType: 'EN 50' });
  });

  it('zeigt bei fehlendem oder leerem conduitType einen deaktivierten Platzhalter statt EN 20 und meldet Auswahl von EN 20', () => {
    for (const data of [{}, { conduitType: '' }]) {
      const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
      const { unmount } = render(
        <ConduitInspector node={conduitNode(data)} onUpdateNodeData={onUpdateNodeData} />
      );

      const select = screen.getByLabelText(/Rohrtyp/i) as HTMLSelectElement;
      expect(select.value).toBe('');
      const placeholder = select.options[0]!;
      expect(placeholder.value).toBe('');
      expect(placeholder.disabled).toBe(true);
      expect(placeholder.textContent).toMatch(/nicht angegeben/i);

      fireEvent.change(select, { target: { value: 'EN 20' } });
      expect(onUpdateNodeData).toHaveBeenCalledWith('conduit-1', { conduitType: 'EN 20' });
      unmount();
    }
  });

  it('zeigt bei unbekanntem gespeichertem conduitType einen deaktivierten Hinweis statt EN 20', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    render(
      <ConduitInspector node={conduitNode({ conduitType: 'M20' })} onUpdateNodeData={onUpdateNodeData} />
    );

    const select = screen.getByLabelText(/Rohrtyp/i) as HTMLSelectElement;
    expect(select.value).toBe('M20');
    const placeholder = select.options[0]!;
    expect(placeholder.value).toBe('M20');
    expect(placeholder.disabled).toBe(true);
    expect(placeholder.textContent).toContain('M20');

    fireEvent.change(select, { target: { value: 'EN 50' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('conduit-1', { conduitType: 'EN 50' });
  });

  it('zeigt Wiederherstellungs-Banner bei veralteten/doppelten IDs, bereinigt per Klick und übernimmt keine Alt-IDs beim Umschalten', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const nodes = [
      { id: 'bat', type: 'battery' as const, position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
      { id: 'fuse', type: 'fuse' as const, position: { x: 100, y: 0 }, data: { label: 'Sicherungskasten' } },
      {
        id: 'led',
        type: 'consumer' as const,
        position: { x: 200, y: 0 },
        data: { label: 'LED-Beleuchtung' },
      },
    ];
    const edges = [
      {
        id: 'e1',
        source: 'bat',
        target: 'fuse',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 6, length: 2.5 },
      },
      {
        id: 'e2',
        source: 'fuse',
        target: 'led',
        sourceHandle: 'minus',
        targetHandle: 'minus',
        data: { edgeDomain: 'DC_12V', length: 1.5 },
      },
    ];

    render(
      <ConduitInspector
        node={conduitNode({ conduitType: 'EN 20', assignedEdges: ['e1', 'deleted-edge', 'e1'] })}
        onUpdateNodeData={onUpdateNodeData}
        nodes={nodes}
        edges={edges}
      />
    );

    const recoveryBanner = screen.getByTestId('conduit-stale-recovery');
    expect(recoveryBanner).toHaveTextContent(/2 veraltete\/ungültige Kabelzuordnungen erkannt/i);

    // Endpunkte, Polarität und ehrliche fehlende Werte ohne 3m/2.5mm² Fallback
    expect(screen.getByText('Batterie → Sicherungskasten')).toBeInTheDocument();
    expect(screen.getByText('DC 12V +')).toBeInTheDocument();
    expect(screen.getByText('6 mm² · 2,5 m')).toBeInTheDocument();

    expect(screen.getByText('Sicherungskasten → LED-Beleuchtung')).toBeInTheDocument();
    expect(screen.getByText('DC 12V −')).toBeInTheDocument();
    expect(screen.getByText('Querschnitt nicht angegeben · 1,5 m')).toBeInTheDocument();

    // Ein-Klick-Bereinigung entfernt veraltete und doppelte IDs
    fireEvent.click(screen.getByRole('button', { name: /Veraltete entfernen/i }));
    expect(onUpdateNodeData).toHaveBeenCalledWith('conduit-1', { assignedEdges: ['e1'] });

    // Umschalten einer Checkbox darf niemals veraltete/doppelte IDs mitnehmen
    const secondCheckbox = screen.getByRole('checkbox', { name: /Sicherungskasten → LED-Beleuchtung/i });
    fireEvent.click(secondCheckbox);
    expect(onUpdateNodeData).toHaveBeenLastCalledWith('conduit-1', { assignedEdges: ['e1', 'e2'] });
  });

  it('zeigt Häufungs-Hinweis bei mehreren Stromkreisen, wendet Faktor explizit an und zeigt Stückliste-Vorschau', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const onChangeCableConditions = vi.fn();
    const nodes = [
      { id: 'bat', type: 'battery' as const, position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
      { id: 'fuse', type: 'fuse' as const, position: { x: 100, y: 0 }, data: { label: 'Sicherungskasten' } },
      {
        id: 'fridge',
        type: 'consumer' as const,
        position: { x: 200, y: 0 },
        data: { label: 'Kompressorkühlbox' },
      },
      {
        id: 'mppt',
        type: 'mpptController' as const,
        position: { x: 0, y: 100 },
        data: { label: 'Solarregler' },
      },
    ];
    const edges = [
      {
        id: 'e1',
        source: 'bat',
        target: 'fuse',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 6, length: 2.5 },
      },
      {
        id: 'e2',
        source: 'fuse',
        target: 'fridge',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', crossSection: 2.5, length: 4.0 },
      },
      {
        id: 'e3',
        source: 'mppt',
        target: 'bat',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        data: { edgeDomain: 'Solar', crossSection: 6, length: 2.5 },
      },
    ];

    render(
      <ConduitInspector
        node={conduitNode({ conduitType: 'EN 20', assignedEdges: ['e1', 'e2', 'e3'] })}
        onUpdateNodeData={onUpdateNodeData}
        onChangeCableConditions={onChangeCableConditions}
        nodes={nodes}
        edges={edges}
      />
    );

    const advisory = screen.getByTestId('conduit-bundling-advisory');
    expect(advisory).toHaveTextContent('Thermische Häufung prüfen');
    expect(advisory).toHaveTextContent('3 Stromkreise im Leerrohr werden derzeit einzeln bewertet (n = 1).');

    // Keine stille Mutation vor dem Klick
    expect(onChangeCableConditions).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Häufungsfaktor anwenden/i }));
    expect(onChangeCableConditions).toHaveBeenCalledTimes(3);
    expect(onChangeCableConditions).toHaveBeenCalledWith('e1', { installationCondition: 'interior-bundle' });
    expect(onChangeCableConditions).toHaveBeenCalledWith('e2', { installationCondition: 'interior-bundle' });
    expect(onChangeCableConditions).toHaveBeenCalledWith('e3', { installationCondition: 'interior-bundle' });

    const preview = screen.getByTestId('conduit-bom-preview');
    expect(preview).toHaveTextContent('Leerrohr EN 20 · ca. 4,0 m (aus Kabelstrecken geschätzt)');
  });

  it('zeigt Häufungs-Hinweis auch bei unterbewerteter Häufung (n = 2 bei 5 Stromkreisen) und hebt auf n = 5 an', () => {
    const onChangeCableConditions = vi.fn();
    const nodes = [
      { id: 'fuse', type: 'fuse' as const, position: { x: 0, y: 0 }, data: { label: 'Sicherungskasten' } },
      ...[1, 2, 3, 4, 5].map((i) => ({
        id: `c${i}`,
        type: 'consumer' as const,
        position: { x: 100 * i, y: 0 },
        data: { label: `Last ${i}` },
      })),
    ];
    const edges = [1, 2, 3, 4, 5].map((i) => ({
      id: `e${i}`,
      source: 'fuse',
      target: `c${i}`,
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: {
        edgeDomain: 'DC_12V' as const,
        crossSection: 2.5,
        length: 2,
        installationCondition: 'custom' as const,
        bundledCircuits: 2,
      },
    }));

    render(
      <ConduitInspector
        node={conduitNode({ conduitType: 'EN 32', assignedEdges: ['e1', 'e2', 'e3', 'e4', 'e5'] })}
        onChangeCableConditions={onChangeCableConditions}
        nodes={nodes}
        edges={edges}
      />
    );

    const advisory = screen.getByTestId('conduit-bundling-advisory');
    expect(advisory).toHaveTextContent(/weniger als n = 5/i);

    fireEvent.click(screen.getByRole('button', { name: /Häufungsfaktor anwenden/i }));
    expect(onChangeCableConditions).toHaveBeenCalledTimes(5);
    expect(onChangeCableConditions).toHaveBeenCalledWith(
      'e1',
      expect.objectContaining({
        installationCondition: 'custom',
        bundledCircuits: 5,
      })
    );
  });
});

describe('BatteryInspector & ChargerInspector — Lichtmaschine, Euro 6 D+ & Ein-/Ausgangsstrom', () => {
  it('zeigt Lichtmaschinen-Felder im BatteryInspector nur bei Rolle starter', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const houseBattery = {
      id: 'bat-house',
      type: 'battery' as const,
      position: { x: 0, y: 0 },
      data: { label: 'Aufbaubatterie', role: 'house' as const, capacity: 200, chemistry: 'LiFePO4' },
    };
    const starterBattery = {
      id: 'bat-starter',
      type: 'battery' as const,
      position: { x: 0, y: 0 },
      data: {
        label: 'Starterbatterie',
        role: 'starter' as const,
        capacity: 90,
        chemistry: 'AGM',
        alternatorAmps: 150,
        smartAlternator: false,
      },
    };

    const { rerender } = render(<BatteryInspector node={houseBattery} onUpdateNodeData={onUpdateNodeData} />);
    expect(screen.queryByLabelText(/Lichtmaschine Nennstrom/i)).toBeNull();
    expect(screen.queryByLabelText(/Intelligente Lichtmaschine/i)).toBeNull();

    rerender(<BatteryInspector node={starterBattery} onUpdateNodeData={onUpdateNodeData} />);
    const altInput = screen.getByLabelText(/Lichtmaschine Nennstrom/i) as HTMLInputElement;
    expect(altInput.value).toBe('150');
    fireEvent.change(altInput, { target: { value: '180' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('bat-starter', { alternatorAmps: 180 });

    const smartCheckbox = screen.getByLabelText(/Intelligente Lichtmaschine/i) as HTMLInputElement;
    expect(smartCheckbox.checked).toBe(false);
    fireEvent.click(smartCheckbox);
    expect(onUpdateNodeData).toHaveBeenCalledWith('bat-starter', { smartAlternator: true });
  });

  it('löscht Bank-Felder beim Wechsel von Aufbaubatterie zu Starterbatterie und Lichtmaschinen-Felder beim Wechsel zurück', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const bankedHouseBattery: InspectorNode<'battery'> = {
      id: 'bat-1',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: {
        label: 'Aufbaubatterie 1',
        role: 'house',
        capacity: 100,
        chemistry: 'LiFePO4',
        bankId: 'Aufbau',
        bankTopology: 'series-parallel',
        bankSeries: 2,
        bankParallel: 2,
      },
    };
    const starterWithAlternator: InspectorNode<'battery'> = {
      id: 'bat-2',
      type: 'battery',
      position: { x: 0, y: 0 },
      data: {
        label: 'Starterbatterie',
        role: 'starter',
        capacity: 95,
        chemistry: 'AGM',
        alternatorAmps: 150,
        vehicleBaseLoadAmps: 25,
        smartAlternator: true,
      },
    };

    const { rerender } = render(
      <BatteryInspector node={bankedHouseBattery} onUpdateNodeData={onUpdateNodeData} />
    );
    fireEvent.change(screen.getByLabelText(/Rolle im Verbund/i), { target: { value: 'starter' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('bat-1', {
      role: 'starter',
      bankId: undefined,
      bankTopology: undefined,
      bankSeries: undefined,
      bankParallel: undefined,
    });

    onUpdateNodeData.mockClear();
    rerender(<BatteryInspector node={starterWithAlternator} onUpdateNodeData={onUpdateNodeData} />);
    fireEvent.change(screen.getByLabelText(/Rolle im Verbund/i), { target: { value: 'house' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('bat-2', {
      role: 'house',
      alternatorAmps: undefined,
      vehicleBaseLoadAmps: undefined,
      smartAlternator: undefined,
    });
  });

  it('zeigt Steuersignal, dplusRequirement und getrennte Ein-/Ausgangsströme im ChargerInspector (dcdcCharger)', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const starterNode = {
      id: 'starter-1',
      type: 'battery' as const,
      position: { x: 0, y: 0 },
      data: { role: 'starter' as const, chemistry: 'AGM', nominalVoltage: 12 },
    };
    const houseNode = {
      id: 'house-1',
      type: 'battery' as const,
      position: { x: 200, y: 0 },
      data: { role: 'house' as const, chemistry: 'LiFePO4', nominalVoltage: 24 },
    };
    const boosterNode = {
      id: 'dcdc-1',
      type: 'dcdcCharger' as const,
      position: { x: 100, y: 0 },
      data: {
        label: 'Orion-Tr 30A',
        amps: 30,
        efficiency: 87,
        controlSignal: 'voltage' as const,
        dplusRequirement: 'IGN (Klemme 15) bei Euro 6 erforderlich',
      },
    };
    const edges = [
      { id: 'e-in', source: 'starter-1', target: 'dcdc-1', data: { edgeDomain: 'DC_12V' } },
      { id: 'e-out', source: 'dcdc-1', target: 'house-1', data: { edgeDomain: 'DC_12V' } },
    ];

    render(
      <ChargerInspector
        node={boosterNode}
        nodes={[starterNode, boosterNode, houseNode]}
        edges={edges}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    const signalSelect = screen.getByLabelText(/Steuersignal/i) as HTMLSelectElement;
    expect(signalSelect.value).toBe('voltage');
    expect(screen.getByText(/IGN \(Klemme 15\) bei Euro 6 erforderlich/i)).toBeTruthy();

    fireEvent.change(signalSelect, { target: { value: 'dplus' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('dcdc-1', { controlSignal: 'dplus' });

    const readout = screen.getByTestId('dcdc-current-readout');
    expect(readout.textContent).toContain('69,0');
    expect(readout.textContent).toContain('80 A');
    expect(readout.textContent).toContain('30,0');
    expect(readout.textContent).toContain('30 A');
  });

  it('pflegt Ausgangsspannung (V) am dcdcCharger, validiert Bereich (0, 1000] V und schreibt undefined beim Leeren', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const dcdcNode: InspectorNode<'dcdcCharger'> = {
      id: 'dcdc-ov',
      type: 'dcdcCharger',
      position: { x: 0, y: 0 },
      data: { label: 'DC-DC Wandler', amps: 20, outputVoltageV: 12 },
    };

    render(
      <ChargerInspector node={dcdcNode} nodes={[dcdcNode]} edges={[]} onUpdateNodeData={onUpdateNodeData} />
    );

    const input = screen.getByLabelText(/Ausgangsspannung \(V\)/i) as HTMLInputElement;
    expect(input.value).toBe('12');

    // Positive Dezimalzahl akzeptiert
    fireEvent.change(input, { target: { value: '13.8' } });
    expect(onUpdateNodeData).toHaveBeenLastCalledWith('dcdc-ov', { outputVoltageV: 13.8 });

    // Obergrenze 1000 V akzeptiert
    fireEvent.change(input, { target: { value: '1000' } });
    expect(onUpdateNodeData).toHaveBeenLastCalledWith('dcdc-ov', { outputVoltageV: 1000 });

    const callsBeforeInvalid = onUpdateNodeData.mock.calls.length;

    // 0, negativ und > 1000 werden abgewiesen
    fireEvent.change(input, { target: { value: '0' } });
    fireEvent.change(input, { target: { value: '-12' } });
    fireEvent.change(input, { target: { value: '1001' } });
    expect(onUpdateNodeData.mock.calls.length).toBe(callsBeforeInvalid);

    // Leeren setzt auf undefined zurück (Regel M, kein stiller Fallback auf 12 V)
    fireEvent.change(input, { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenLastCalledWith('dcdc-ov', { outputVoltageV: undefined });
  });

  it('zeigt deutschen Hinweis bei batterieloser DC-DC-Insel ohne outputVoltageV und blendet dcdc-current-readout ein sobald gesetzt', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const starterNode = {
      id: 'bat-24',
      type: 'battery' as const,
      position: { x: 0, y: 0 },
      data: { role: 'house' as const, chemistry: 'LiFePO4', nominalVoltage: 24 },
    };
    const consumerNode = {
      id: 'load-12',
      type: 'consumer' as const,
      position: { x: 300, y: 0 },
      data: { label: 'Kühlbox', watts: 60 },
    };
    const converterWithoutVoltage: InspectorNode<'dcdcCharger'> = {
      id: 'dcdc-stepdown',
      type: 'dcdcCharger',
      position: { x: 150, y: 0 },
      data: { label: 'Abwärtswandler', amps: 20, efficiency: 90 },
    };
    const edges = [
      { id: 'e-in', source: 'bat-24', target: 'dcdc-stepdown', data: { edgeDomain: 'DC_12V' } },
      { id: 'e-out', source: 'dcdc-stepdown', target: 'load-12', data: { edgeDomain: 'DC_12V' } },
    ];

    const { rerender } = render(
      <ChargerInspector
        node={converterWithoutVoltage}
        nodes={[starterNode, converterWithoutVoltage, consumerNode]}
        edges={edges}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    // Ohne outputVoltageV: kein Readout, stattdessen deutscher Hinweis
    expect(screen.queryByTestId('dcdc-current-readout')).not.toBeInTheDocument();
    const hint = screen.getByTestId('dcdc-readout-missing-hint');
    expect(hint.textContent).toContain('Ausgangsspannung (V)');
    expect(hint.textContent).toContain('Batteriespannung');

    // Mit gesetztem outputVoltageV = 12: Readout erscheint, Hinweis verschwindet
    const converterWithVoltage: InspectorNode<'dcdcCharger'> = {
      ...converterWithoutVoltage,
      data: { ...converterWithoutVoltage.data, outputVoltageV: 12 },
    };
    rerender(
      <ChargerInspector
        node={converterWithVoltage}
        nodes={[starterNode, converterWithVoltage, consumerNode]}
        edges={edges}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    expect(screen.queryByTestId('dcdc-readout-missing-hint')).not.toBeInTheDocument();
    const readout = screen.getByTestId('dcdc-current-readout');
    expect(readout.textContent).toContain('24 V');
    expect(readout.textContent).toContain('12 V');
    expect(readout.textContent).toContain('20,0');
  });
});

describe('InverterInspector (Kombi-Felder) & TransferSwitchInspector', () => {
  it('pflegt hasTransferSwitch, chargerAmps, transferSwitchAmps und acInputLimitAmps am Wechselrichter', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const inv: InspectorNode<'inverter'> = {
      id: 'inv-combi',
      type: 'inverter',
      position: { x: 0, y: 0 },
      data: { continuousPower: 1300, watts: 1300 },
    };
    const { rerender } = render(<InverterInspector node={inv} onUpdateNodeData={onUpdateNodeData} />);

    // Sektion "Kombi: Ladegerät & Netzvorrang" öffnen
    fireEvent.click(screen.getByRole('button', { name: /Kombi: Ladegerät & Netzvorrang/i }));

    expect(screen.queryByLabelText(/Transferschalter-Nennstrom/i)).toBeNull();

    fireEvent.click(screen.getByLabelText(/Integrierte Netzvorrangschaltung/i));
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-combi', { hasTransferSwitch: true });

    const invWithAts: InspectorNode<'inverter'> = {
      ...inv,
      data: { ...inv.data, hasTransferSwitch: true, transferSwitchAmps: 32 },
    };
    rerender(<InverterInspector node={invWithAts} onUpdateNodeData={onUpdateNodeData} />);

    fireEvent.change(screen.getByLabelText(/Integrierter Ladestrom/i), { target: { value: '70' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-combi', { chargerAmps: 70 });

    const shoreHoursInput = screen.getByLabelText(/Landstrom-Ladezeit \(h\/Tag\)/i);
    fireEvent.change(shoreHoursInput, { target: { value: '3.5' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-combi', { shoreHours: 3.5 });

    fireEvent.change(screen.getByLabelText(/Lade-Wirkungsgrad/i), { target: { value: '90' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-combi', { chargerEfficiency: 90 });

    const atsInput = screen.getByLabelText(/Transferschalter-Nennstrom/i);
    fireEvent.change(atsInput, { target: { value: '0' } });
    expect(screen.getByText(/Wert muss größer als 0 sein\./i)).toBeTruthy();
    expect(onUpdateNodeData).not.toHaveBeenCalledWith('inv-combi', { transferSwitchAmps: 0 });

    fireEvent.change(atsInput, { target: { value: '16' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-combi', { transferSwitchAmps: 16 });

    fireEvent.change(screen.getByLabelText(/AC-Eingangslimit/i), { target: { value: '16' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-combi', { acInputLimitAmps: 16 });

    fireEvent.click(screen.getByLabelText(/Integrierte Netzvorrangschaltung/i));
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-combi', {
      hasTransferSwitch: false,
      transferSwitchAmps: undefined,
    });
  });

  it('zeigt chargerEfficiency aus Kombi-Preset und setzt es beim Leeren auf undefined zurück', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const inv: InspectorNode<'inverter'> = {
      id: 'inv-preset',
      type: 'inverter',
      position: { x: 0, y: 0 },
      data: { continuousPower: 1300, chargerAmps: 70, chargerEfficiency: 90, shoreHours: 3.5 },
    };
    render(<InverterInspector node={inv} onUpdateNodeData={onUpdateNodeData} />);
    fireEvent.click(screen.getByRole('button', { name: /Kombi: Ladegerät & Netzvorrang/i }));

    const effInput = screen.getByLabelText(/Lade-Wirkungsgrad/i) as HTMLInputElement;
    expect(effInput.value).toBe('90');
    fireEvent.change(effInput, { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-preset', { chargerEfficiency: undefined });

    const shoreHoursInput = screen.getByLabelText(/Landstrom-Ladezeit \(h\/Tag\)/i) as HTMLInputElement;
    expect(shoreHoursInput.value).toBe('3.5');
    fireEvent.change(shoreHoursInput, { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-preset', { shoreHours: undefined });
  });

  it('pflegt transferSwitchAmps und interlocked im TransferSwitchInspector', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const ats: InspectorNode<'transferSwitch'> = {
      id: 'ats-1',
      type: 'transferSwitch',
      position: { x: 0, y: 0 },
      data: { transferSwitchAmps: 16, interlocked: true },
    };
    render(<TransferSwitchInspector node={ats} onUpdateNodeData={onUpdateNodeData} />);

    fireEvent.change(screen.getByLabelText(/Nennstrom \/ Belastbarkeit/i), { target: { value: '0' } });
    expect(screen.getByText(/Wert muss größer als 0 sein\./i)).toBeTruthy();
    expect(onUpdateNodeData).not.toHaveBeenCalledWith('ats-1', { transferSwitchAmps: 0 });

    fireEvent.change(screen.getByLabelText(/Nennstrom \/ Belastbarkeit/i), { target: { value: '32' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('ats-1', { transferSwitchAmps: 32 });

    fireEvent.click(screen.getByLabelText(/Gegeneinander verriegelte Umschaltung/i));
    expect(onUpdateNodeData).toHaveBeenCalledWith('ats-1', { interlocked: false });
  });

  it('pflegt Landstrom-Ladezeit (shoreHours) im ElectroblockInspector', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const ebl: InspectorNode<'electroblock'> = {
      id: 'ebl-1',
      type: 'electroblock',
      position: { x: 0, y: 0 },
      data: { amps: 18, shoreHours: 2.5 },
    };
    render(<ElectroblockInspector node={ebl} onUpdateNodeData={onUpdateNodeData} />);

    fireEvent.click(screen.getByRole('button', { name: /230-V-Landstrom & Hinweis/i }));
    const shoreHoursInput = screen.getByLabelText(/Landstrom-Ladezeit \(h\/Tag\)/i) as HTMLInputElement;
    expect(shoreHoursInput.value).toBe('2.5');

    fireEvent.change(shoreHoursInput, { target: { value: '4' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('ebl-1', { shoreHours: 4 });

    fireEvent.change(shoreHoursInput, { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('ebl-1', { shoreHours: undefined });
  });

  it('InverterInspector normalisiert Legacy-Bruch 0.85 als 85 %, erlaubt Bearbeitung und aktualisiert DC-Eingangsstrom', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const legacyInv: InspectorNode<'inverter'> = {
      id: 'inv-eff',
      type: 'inverter',
      position: { x: 0, y: 0 },
      data: { continuousPower: 1000, watts: 1000, efficiency: 0.85 },
    };
    const { rerender } = render(
      <InverterInspector node={legacyInv} nodes={[legacyInv]} onUpdateNodeData={onUpdateNodeData} />
    );

    const effInput = screen.getByLabelText(/Effizienz DC→AC \(%\)/i) as HTMLInputElement;
    expect(effInput.value).toBe('85');
    // 1000 W / (12.8 * 0.9375 * 0.85) = 98.0 A
    expect(screen.getByText(/DC-Eingangsstrom ≈ 98,0 A/)).toBeInTheDocument();

    fireEvent.change(effInput, { target: { value: '92' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-eff', { efficiency: 92 });

    rerender(
      <InverterInspector
        node={{ ...legacyInv, data: { ...legacyInv.data, efficiency: 92 } }}
        nodes={[{ ...legacyInv, data: { ...legacyInv.data, efficiency: 92 } }]}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    // 1000 W / (12.8 * 0.9375 * 0.92) = 90.6 A
    expect(screen.getByText(/DC-Eingangsstrom ≈ 90,6 A/)).toBeInTheDocument();
  });

  it('ChargerInspector zeigt denselben 90-%-Standard für DC-DC wie dcdcReadout samt Regel-M-Hinweis', () => {
    const dcdcNode: InspectorNode<'dcdcCharger'> = {
      id: 'dcdc-1',
      type: 'dcdcCharger',
      position: { x: 0, y: 0 },
      data: { amps: 30 },
    };
    render(<ChargerInspector node={dcdcNode} nodes={[dcdcNode]} edges={[]} onUpdateNodeData={vi.fn()} />);

    const effInput = screen.getByLabelText(/Effizienz in %/i) as HTMLInputElement;
    expect(effInput.value).toBe('90');
    expect(screen.getByText(/Standardwert \(90 %\)/i)).toBeInTheDocument();
    // 30 A / 0.90 = 33,3 A Eingangsstrom im dcdcReadout
    expect(screen.getByTestId('dcdc-current-readout')).toHaveTextContent('33,3 A');
  });
});

describe('Schema-abgeleitete Obergrenzen in allen 9 Inspectoren & 100.000-W-Leistungsgrenze', () => {
  it('lehnt Werte oberhalb der NODE_DATA_SCHEMA-Obergrenzen in allen 9 Inspectoren ab und akzeptiert das exakte Maximum', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();

    // 1. BusbarInspector (rating <= 10.000 A)
    const busbar = render(
      <ComponentInfoInspector
        node={{ id: 'bus-max', type: 'busbar', position: { x: 0, y: 0 }, data: { rating: 250 } }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    const busInput = screen.getByLabelText(/Maximaler Strom in Ampere/i) as HTMLInputElement;
    fireEvent.focus(busInput);
    fireEvent.change(busInput, { target: { value: '10001' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/10\.000 A/);
    fireEvent.blur(busInput);
    expect(busInput.value).toBe('250');
    fireEvent.change(busInput, { target: { value: '10000' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('bus-max', { rating: 10_000 });
    busbar.unmount();

    // 2. BatteryInspector (capacity <= 100.000 Ah, nominalVoltage <= 1.000 V, BMS <= 10.000 A, internalResistance <= 10.000 mΩ)
    onUpdateNodeData.mockClear();
    const battery = render(
      <BatteryInspector
        node={{ id: 'bat-max', type: 'battery', position: { x: 0, y: 0 }, data: { capacity: 200 } }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    fireEvent.change(screen.getByLabelText(/Kapazität \(Ah\)/i), { target: { value: '100001' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/100\.000 Ah/);
    fireEvent.change(screen.getByLabelText(/Kapazität \(Ah\)/i), { target: { value: '100000' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('bat-max', { capacity: 100_000 });

    onUpdateNodeData.mockClear();
    fireEvent.change(screen.getByLabelText(/Nennspannung \(V\)/i), { target: { value: '1001' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/1\.000 V/);
    fireEvent.change(screen.getByLabelText(/Nennspannung \(V\)/i), { target: { value: '1000' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('bat-max', { nominalVoltage: 1_000 });

    fireEvent.click(screen.getByRole('button', { name: /Anschluss/i }));
    onUpdateNodeData.mockClear();
    fireEvent.change(screen.getByLabelText(/BMS Dauerentladung/i), { target: { value: '10001' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/BMS Peak-Entladung/i), { target: { value: '10001' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Berechnung/i }));
    fireEvent.change(screen.getByLabelText(/Innenwiderstand/i), { target: { value: '10001' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/BMS Dauer-Ladestrom/i), { target: { value: '10001' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    battery.unmount();

    // 3. ChargerInspector (mpptController: maxPvVoltage <= 1.500 V, amps <= 10.000 A)
    onUpdateNodeData.mockClear();
    const charger = render(
      <ChargerInspector
        node={{ id: 'mppt-max', type: 'mpptController', position: { x: 0, y: 0 }, data: { amps: 30 } }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    fireEvent.change(screen.getByLabelText(/Max\. PV-Eingangsspannung/i), { target: { value: '1501' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/1\.500 V/);
    fireEvent.change(screen.getByLabelText(/Max\. PV-Eingangsspannung/i), { target: { value: '1500' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('mppt-max', { maxPvVoltage: 1_500 });

    onUpdateNodeData.mockClear();
    fireEvent.change(screen.getByLabelText(/Ladeleistung \(A\)/i), { target: { value: '10001' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Ladeleistung \(A\)/i), { target: { value: '10000' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('mppt-max', { amps: 10_000 });
    charger.unmount();

    // 4. FuseInspector (rating <= 10.000 A, i2A <= 100.000 A, fuseBreakingCapacity <= 1.000.000 A)
    onUpdateNodeData.mockClear();
    const fuse = render(
      <FuseInspector
        node={{ id: 'fuse-max', type: 'fuse', position: { x: 0, y: 0 }, data: { rating: 100 } }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    fireEvent.change(screen.getByLabelText(/^Sicherung \(A\)$/i), { target: { value: '10001' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Prüfstrom I₂/i), { target: { value: '100001' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Abschaltvermögen/i), { target: { value: '1000001' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Abschaltvermögen/i), { target: { value: '1000000' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('fuse-max', { fuseBreakingCapacity: 1_000_000 });
    fuse.unmount();

    // 5. MainSwitchInspector (rating <= 10.000 A)
    onUpdateNodeData.mockClear();
    const mainSwitch = render(
      <MainSwitchInspector
        node={{ id: 'sw-max', type: 'mainSwitch', position: { x: 0, y: 0 }, data: { rating: 250 } }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    fireEvent.change(screen.getByLabelText(/Dauerstrom \(A\)/i), { target: { value: '10001' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/10\.000 A/);
    fireEvent.change(screen.getByLabelText(/Dauerstrom \(A\)/i), { target: { value: '10000' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('sw-max', { rating: 10_000 });
    mainSwitch.unmount();

    // 6. ShorePowerInspector (rating <= 10.000 A, prospectiveIkA <= 100.000 A)
    onUpdateNodeData.mockClear();
    const shore = render(
      <ShorePowerInspector node={shorePowerNode({ rating: 16 })} onUpdateNodeData={onUpdateNodeData} />
    );
    fireEvent.change(screen.getByLabelText(/Absicherung des Anschlusses/i), { target: { value: '10001' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Berechnung/i }));
    fireEvent.change(screen.getByLabelText(IK_LABEL), { target: { value: '100001' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(IK_LABEL), { target: { value: '100000' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('shore-1', { prospectiveIkA: 100_000 });
    shore.unmount();

    // 7. SolarInspector (watts <= 100.000, vmp <= 1.500, amps <= 1.000, isc <= 1.000, voc <= 1.500)
    onUpdateNodeData.mockClear();
    const solar = render(
      <SolarInspector
        node={solarNode({ watts: 200, vmp: 20, amps: 10 })}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    fireEvent.change(screen.getByLabelText(/Leistung \(W\)/i), { target: { value: '100001' } });
    fireEvent.change(screen.getByLabelText(/Arbeitsspannung \(V\)/i), { target: { value: '1501' } });
    fireEvent.change(screen.getByLabelText(/Strom \(A\)/i), { target: { value: '1001' } });
    fireEvent.click(screen.getByRole('button', { name: /Berechnung/i }));
    fireEvent.change(screen.getByLabelText(/Kurzschlussstrom Isc/i), { target: { value: '1001' } });
    fireEvent.change(screen.getByLabelText(/Leerlaufspannung Voc/i), { target: { value: '1501' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Leerlaufspannung Voc/i), { target: { value: '1500' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('solar-1', { voc: 1_500 });
    solar.unmount();

    // 8. RoofWindowInspector (width <= 50.000 cm, height <= 50.000 cm)
    onUpdateNodeData.mockClear();
    const roofWin = render(
      <RoofWindowInspector
        node={{ id: 'rw-max', type: 'roofWindow', position: { x: 0, y: 0 }, data: { width: 40, height: 40 } }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    fireEvent.change(screen.getByLabelText(/Breite \(cm\)/i), { target: { value: '50001' } });
    fireEvent.change(screen.getByLabelText(/Länge \(cm\)/i), { target: { value: '50001' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Breite \(cm\)/i), { target: { value: '50000' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('rw-max', { width: 50_000 });
    roofWin.unmount();

    // 9. RoofSolarInspector (width/height <= 50.000, watts <= 100.000, vmp/voc <= 1.500, isc <= 1.000)
    onUpdateNodeData.mockClear();
    const roofSol = render(
      <RoofSolarInspector
        node={{
          id: 'rs-max',
          type: 'roofSolar',
          position: { x: 0, y: 0 },
          data: { width: 100, height: 150, watts: 200 },
        }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    fireEvent.change(screen.getByLabelText(/Breite \(cm\)/i), { target: { value: '50001' } });
    fireEvent.change(screen.getByLabelText(/Länge \(cm\)/i), { target: { value: '50001' } });
    fireEvent.change(screen.getByLabelText(/Leistung \(Wp\)/i), { target: { value: '100001' } });
    fireEvent.change(screen.getByLabelText(/Arbeitsspannung Vmp/i), { target: { value: '1501' } });
    fireEvent.click(screen.getByRole('button', { name: /Berechnung/i }));
    fireEvent.change(screen.getByLabelText(/Kurzschlussstrom Isc/i), { target: { value: '1001' } });
    fireEvent.change(screen.getByLabelText(/Leerlaufspannung Voc/i), { target: { value: '1501' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Leistung \(Wp\)/i), { target: { value: '100000' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('rs-max', { watts: 100_000 });
    roofSol.unmount();
  });

  it('akzeptiert Leistungen zwischen 50.000 W und 100.000 W in Consumer-, Consumer230V- und InverterInspector', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();

    const consumer = render(
      <ConsumerInspector
        node={{ id: 'c-hi', type: 'consumer', position: { x: 0, y: 0 }, data: { watts: 100 } }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    fireEvent.change(screen.getByLabelText(/Leistung \(W\)/i), { target: { value: '75000' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('c-hi', { watts: 75_000 });
    onUpdateNodeData.mockClear();
    fireEvent.change(screen.getByLabelText(/Leistung \(W\)/i), { target: { value: '100001' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/100\.000 W/);
    consumer.unmount();

    onUpdateNodeData.mockClear();
    const consumer230 = render(
      <Consumer230VInspector
        node={{ id: 'c230-hi', type: 'consumer230v', position: { x: 0, y: 0 }, data: { watts: 1000 } }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    fireEvent.change(screen.getByLabelText(/Leistung 230V \(W\)/i), { target: { value: '100000' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('c230-hi', { watts: 100_000 });
    consumer230.unmount();

    onUpdateNodeData.mockClear();
    const inv = render(
      <InverterInspector
        node={{ id: 'inv-hi', type: 'inverter', position: { x: 0, y: 0 }, data: { continuousPower: 2000 } }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    fireEvent.change(screen.getByLabelText(/Dauerleistung \(W\)/i), { target: { value: '80000' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-hi', { continuousPower: 80_000, watts: 80_000 });
    fireEvent.change(screen.getByLabelText(/Spitzenleistung \(W\)/i), { target: { value: '100000' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-hi', { surgePower: 100_000 });
    inv.unmount();
  });

  it('bietet Datenblatt-Felder für Max. DC-Spannung und Abschaltvermögen in FusedBusbarInspector und abgesicherter Busbar', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();

    const fb = render(
      <FusedBusbarInspector
        node={{
          id: 'fb-1',
          type: 'fusedBusbar',
          position: { x: 0, y: 0 },
          data: {
            rating: 1000,
            slot1Rating: 125,
            slot1FuseType: 'mega',
            slot1Label: 'Wechselrichter',
          },
        }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    const slot1MaxV = document.getElementById('fb-1-slot1MaxVoltageV') as HTMLInputElement;
    const slot1Breaking = document.getElementById('fb-1-slot1BreakingCapacityA') as HTMLInputElement;
    expect(slot1MaxV).not.toBeNull();
    expect(slot1Breaking).not.toBeNull();

    fireEvent.change(slot1MaxV, { target: { value: '58' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('fb-1', { slot1MaxVoltageV: 58 });
    fireEvent.change(slot1Breaking, { target: { value: '2000' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('fb-1', { slot1BreakingCapacityA: 2000 });
    fb.rerender(
      <FusedBusbarInspector
        node={{
          id: 'fb-1',
          type: 'fusedBusbar',
          position: { x: 0, y: 0 },
          data: {
            rating: 1000,
            slot1Rating: 125,
            slot1FuseType: 'mega',
            slot1Label: 'Wechselrichter',
            slot1MaxVoltageV: 58,
            slot1BreakingCapacityA: 2000,
          },
        }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    fireEvent.change(slot1MaxV, { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('fb-1', { slot1MaxVoltageV: undefined });
    fb.unmount();

    onUpdateNodeData.mockClear();
    const bus = render(
      <ComponentInfoInspector
        node={{
          id: 'bus-1',
          type: 'busbar',
          position: { x: 0, y: 0 },
          data: {
            role: 'dual',
            rating: 1000,
            fused: true,
            branchFuseRating: 100,
            fuseType: 'mega',
          },
        }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    const busMaxV = document.getElementById('bus-1-fuseMaxVoltageV') as HTMLInputElement;
    const busBreaking = document.getElementById('bus-1-fuseBreakingCapacity') as HTMLInputElement;
    expect(busMaxV).not.toBeNull();
    expect(busBreaking).not.toBeNull();

    fireEvent.change(busMaxV, { target: { value: '70' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('bus-1', { fuseMaxVoltageV: 70 });
    fireEvent.change(busBreaking, { target: { value: '2500' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('bus-1', { fuseBreakingCapacity: 2500 });
    bus.rerender(
      <ComponentInfoInspector
        node={{
          id: 'bus-1',
          type: 'busbar',
          position: { x: 0, y: 0 },
          data: {
            role: 'dual',
            rating: 1000,
            fused: true,
            branchFuseRating: 100,
            fuseType: 'mega',
            fuseMaxVoltageV: 70,
            fuseBreakingCapacity: 2500,
          },
        }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    fireEvent.change(busBreaking, { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('bus-1', { fuseBreakingCapacity: undefined });
    bus.unmount();
  });

  it('erlaubt das Leeren von Abgangssicherungen im FusedBusbarInspector, lehnt 0 ab und übernimmt max="10000" aus dem Schema', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();

    const fb = render(
      <FusedBusbarInspector
        node={{
          id: 'fb-clear',
          type: 'fusedBusbar',
          position: { x: 0, y: 0 },
          data: {
            rating: 1000,
            slot1Rating: 125,
            slot1FuseType: 'mega',
            slot1Label: 'Wechselrichter',
            slot2Rating: 60,
            slot2FuseType: 'midi',
          },
        }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    const busbarRating = document.getElementById('fb-clear-rating') as HTMLInputElement;
    const slot1Rating = document.getElementById('fb-clear-slot1Rating') as HTMLInputElement;
    const slot1Label = document.getElementById('fb-clear-slot1Label') as HTMLInputElement;
    const slot1FuseType = document.getElementById('fb-clear-slot1FuseType') as HTMLSelectElement;

    expect(busbarRating).toHaveAttribute('max', '10000');
    expect(slot1Rating).toHaveAttribute('max', '10000');
    expect(slot1Rating).toHaveAttribute('placeholder', 'offen');
    expect(slot1Rating.value).toBe('125');

    // 0 must fail strictlyPositive and revert on blur instead of clearing the slot
    fireEvent.focus(slot1Rating);
    fireEvent.change(slot1Rating, { target: { value: '0' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    expect(slot1Rating).toHaveAttribute('aria-invalid', 'true');
    fireEvent.blur(slot1Rating);
    expect(slot1Rating.value).toBe('125');
    expect(slot1Rating).not.toHaveAttribute('aria-invalid', 'true');

    // Clearing slot1Rating emits { slot1Rating: undefined } and stays empty after blur
    fireEvent.focus(slot1Rating);
    fireEvent.change(slot1Rating, { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenCalledTimes(1);
    expect(onUpdateNodeData).toHaveBeenCalledWith('fb-clear', { slot1Rating: undefined });
    expect(slot1Rating).not.toHaveAttribute('aria-invalid', 'true');
    fireEvent.blur(slot1Rating);
    expect(slot1Rating.value).toBe('');

    // Re-rendering with cleared rating shows 'offen' and preserves sibling fields
    fb.rerender(
      <FusedBusbarInspector
        node={{
          id: 'fb-clear',
          type: 'fusedBusbar',
          position: { x: 0, y: 0 },
          data: {
            rating: 1000,
            slot1Rating: undefined,
            slot1FuseType: 'mega',
            slot1Label: 'Wechselrichter',
            slot2Rating: 60,
            slot2FuseType: 'midi',
          },
        }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    expect(slot1Rating.value).toBe('');
    expect(screen.getByTestId('inspector-fused-slot-1')).toHaveTextContent('offen · MEGA-Sicherung');
    expect(slot1Label.value).toBe('Wechselrichter');
    expect(slot1FuseType.value).toBe('mega');
    fb.unmount();
  });

  it('zeigt fehlenden oder nicht-positiven fusedBusbar.rating im FusedBusbarInspector leer, akzeptiert 1000, lehnt 0 ab und erlaubt Leeren', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();

    const fb = render(
      <FusedBusbarInspector
        node={{
          id: 'fb-unset',
          type: 'fusedBusbar',
          position: { x: 0, y: 0 },
          data: {
            label: 'Sicherungsverteiler ohne Angabe',
          },
        }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    const busbarRating = screen.getByLabelText(/Sammelschienen-Dauerstrom \(A\)/i) as HTMLInputElement;
    expect(busbarRating.value).toBe('');
    expect(busbarRating).toHaveAttribute('placeholder', 'z. B. 1000 (Datenblatt)');

    // 0 must fail strictlyPositive and not emit a patch
    fireEvent.focus(busbarRating);
    fireEvent.change(busbarRating, { target: { value: '0' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    expect(busbarRating).toHaveAttribute('aria-invalid', 'true');

    // Entering 1000 directly commits { rating: 1000 }
    fireEvent.change(busbarRating, { target: { value: '1000' } });
    expect(onUpdateNodeData).toHaveBeenCalledTimes(1);
    expect(onUpdateNodeData).toHaveBeenCalledWith('fb-unset', { rating: 1000 });
    expect(busbarRating).not.toHaveAttribute('aria-invalid', 'true');

    // Clearing the field emits { rating: undefined } and stays empty
    fireEvent.change(busbarRating, { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenCalledTimes(2);
    expect(onUpdateNodeData).toHaveBeenLastCalledWith('fb-unset', { rating: undefined });
    expect(busbarRating).not.toHaveAttribute('aria-invalid', 'true');
    fireEvent.blur(busbarRating);
    expect(busbarRating.value).toBe('');

    // Non-positive / NaN corrupt saved values also display as empty
    fb.rerender(
      <FusedBusbarInspector
        node={{
          id: 'fb-unset',
          type: 'fusedBusbar',
          position: { x: 0, y: 0 },
          data: {
            label: 'Sicherungsverteiler mit 0',
            rating: 0,
          },
        }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    expect(busbarRating.value).toBe('');

    fb.rerender(
      <FusedBusbarInspector
        node={{
          id: 'fb-unset',
          type: 'fusedBusbar',
          position: { x: 0, y: 0 },
          data: {
            label: 'Sicherungsverteiler mit NaN',
            rating: Number.NaN,
          },
        }}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    expect(busbarRating.value).toBe('');
    fb.unmount();
  });

  it('zeigt 48-V-Spannungsgrenzen, formatierte Slot-Header und Inline-Warnungen in FusedBusbarInspector und abgesicherter Busbar', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();

    const fb = render(
      <FusedBusbarInspector
        node={{
          id: 'fb-48',
          type: 'fusedBusbar',
          position: { x: 0, y: 0 },
          data: {
            rating: 1000,
            slot1Rating: 200,
            slot1FuseType: 'classT',
            slot3Rating: 60,
            slot3FuseType: 'mega',
          },
        }}
        systemVoltage={51.2}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    // Slot header badges formatted via FUSE_TYPE_LABELS and null-safe
    expect(screen.getByTestId('inspector-fused-slot-1')).toHaveTextContent('200 A · Class T');
    expect(screen.getByTestId('inspector-fused-slot-3')).toHaveTextContent('60 A · MEGA-Sicherung');
    expect(screen.getByTestId('inspector-fused-slot-4')).toHaveTextContent('offen');
    expect(screen.getByTestId('inspector-fused-slot-4')).not.toHaveTextContent('— A');

    // Dropdown uses formatFuseTypeOption with 48V incompatibility text
    const slot3Select = document.getElementById('fb-48-slot3FuseType') as HTMLSelectElement;
    const optionTexts = Array.from(slot3Select.options).map((o) => o.text);
    expect(optionTexts.find((t) => t.includes('MEGA'))).toContain('nicht für 51,2 V geeignet');
    expect(optionTexts.find((t) => t.includes('MRBF'))).toContain('bis 58 V DC');
    expect(optionTexts.find((t) => t.includes('Class T'))).toContain('bis 160 V DC');

    // Inline alert shown for under-rated 32V MEGA on 51.2V system
    const alerts = screen.getAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveTextContent(/32 V DC/i);
    expect(alerts[0]).toHaveTextContent(/Lichtbogengefahr/i);

    // Clearing alert with explicit datasheet maxVoltageV override (58 V >= 51.2 V)
    fb.rerender(
      <FusedBusbarInspector
        node={{
          id: 'fb-48',
          type: 'fusedBusbar',
          position: { x: 0, y: 0 },
          data: {
            rating: 1000,
            slot1Rating: 200,
            slot1FuseType: 'classT',
            slot3Rating: 60,
            slot3FuseType: 'mega',
            slot3MaxVoltageV: 58,
          },
        }}
        systemVoltage={51.2}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fb.unmount();

    // Fused busbar in ComponentInfoInspector
    const bus = render(
      <ComponentInfoInspector
        node={{
          id: 'bus-48',
          type: 'busbar',
          position: { x: 0, y: 0 },
          data: {
            role: 'dual',
            rating: 1000,
            fused: true,
            branchFuseRating: 100,
            fuseType: 'mega',
          },
        }}
        systemVoltage={51.2}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    const busSelect = document.getElementById('bus-48-fuseType') as HTMLSelectElement;
    const busOptions = Array.from(busSelect.options).map((o) => o.text);
    expect(busOptions.find((t) => t.includes('MEGA'))).toContain('nicht für 51,2 V geeignet');
    expect(screen.getByRole('alert')).toHaveTextContent(/32 V DC/i);

    // Clearing alert with 58V+ fuse type (mrbf)
    bus.rerender(
      <ComponentInfoInspector
        node={{
          id: 'bus-48',
          type: 'busbar',
          position: { x: 0, y: 0 },
          data: {
            role: 'dual',
            rating: 1000,
            fused: true,
            branchFuseRating: 100,
            fuseType: 'mrbf',
          },
        }}
        systemVoltage={51.2}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    bus.unmount();
  });
});

describe('ElectroblockInspector — kanonischer Enum-Vertrag, Gruppen-Steuerung und Wirkungsgrad', () => {
  beforeEach(() => {
    usePlannerStore.getState().clearPlan();
  });

  function seedElectroblockInStore(data: Record<string, unknown> = {}) {
    usePlannerStore.setState({
      nodes: [
        {
          id: 'ebl-1',
          type: 'electroblock',
          position: { x: 100, y: 100 },
          data: {
            label: 'Schaudt EBL 99',
            eblModel: 'schaudt-ebl-99',
            amps: 18,
            efficiency: 88,
            hasInternalTrennrelais: true,
            trennrelaisMode: 'active',
            trennrelaisDisabled: false,
            hasInternalShunt: true,
            shuntRouting: 'external',
            ...data,
          },
        },
      ],
      edges: [],
    });
  }

  function currentEblNode(): InspectorNode<'electroblock'> {
    const found = usePlannerStore.getState().nodes.find((n) => n.id === 'ebl-1');
    if (!found) throw new Error('ebl-1 not found in store');
    return found as InspectorNode<'electroblock'>;
  }

  it('öffnet die primäre Sektion "Elektroblock (EBL)" standardmäßig und hält "230-V-Landstrom & Hinweis" eingeklappt', () => {
    seedElectroblockInStore();
    const updateNodeData = usePlannerStore.getState().updateNodeData;

    render(<ElectroblockInspector node={currentEblNode()} onUpdateNodeData={updateNodeData} />);

    const primaryToggle = screen.getByRole('button', { name: /Elektroblock \(EBL\)/i });
    const secondaryToggle = screen.getByRole('button', { name: /230-V-Landstrom & Hinweis/i });

    expect(primaryToggle).toHaveAttribute('aria-expanded', 'true');
    expect(secondaryToggle).toHaveAttribute('aria-expanded', 'false');

    expect(screen.getByLabelText(/Interner 230-V-Lader \(A\)/i)).toBeVisible();
    expect(screen.getByLabelText(/Wirkungsgrad \(%\)/i)).toBeVisible();
    expect(screen.getByLabelText(/^Internes Trennrelais$/i)).toBeVisible();
    expect(screen.getByLabelText(/Minus- \/ Shunt-Führung/i)).toBeVisible();
    expect(screen.getByLabelText(/Landstrom-Ladezeit \(h\/Tag\)/i)).not.toBeVisible();

    fireEvent.click(primaryToggle);
    expect(primaryToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByLabelText(/Interner 230-V-Lader \(A\)/i)).not.toBeVisible();
  });

  it('schreibt booster-loop und internal über updateNodeData in den Store und rendert passende Badges auf ElectroblockNode', () => {
    seedElectroblockInStore();
    const updateNodeData = usePlannerStore.getState().updateNodeData;

    const { rerender } = render(
      <ElectroblockInspector node={currentEblNode()} onUpdateNodeData={updateNodeData} />
    );

    const relaySelect = screen.getByLabelText(/^Internes Trennrelais$/i) as HTMLSelectElement;
    const shuntSelect = screen.getByLabelText(/Minus- \/ Shunt-Führung/i) as HTMLSelectElement;

    fireEvent.change(relaySelect, { target: { value: 'booster-loop' } });
    fireEvent.change(shuntSelect, { target: { value: 'internal' } });

    const updated = currentEblNode();
    expect(updated.data.trennrelaisMode).toBe('booster-loop');
    expect(updated.data.trennrelaisDisabled).toBe(true);
    expect(updated.data.shuntRouting).toBe('internal');

    rerender(<ElectroblockInspector node={updated} onUpdateNodeData={updateNodeData} />);
    expect((screen.getByLabelText(/^Internes Trennrelais$/i) as HTMLSelectElement).value).toBe(
      'booster-loop'
    );
    expect((screen.getByLabelText(/Minus- \/ Shunt-Führung/i) as HTMLSelectElement).value).toBe('internal');

    render(
      <ReactFlowProvider>
        <ElectroblockNode
          id={updated.id}
          type="electroblock"
          data={updated.data}
          selected={false}
          dragging={false}
          zIndex={0}
          isConnectable
          positionAbsoluteX={0}
          positionAbsoluteY={0}
          selectable
          deletable
          draggable
        />
      </ReactFlowProvider>
    );
    expect(screen.getByText('Booster eingeschleift')).toBeInTheDocument();
    expect(screen.getByText('Interner Shunt aktiv')).toBeInTheDocument();
  });

  it('deaktiviert die gekoppelten Dropdowns beim Abwählen von Trennrelais/Shunt und aktualisiert ElectroblockNode', () => {
    seedElectroblockInStore({ trennrelaisMode: 'booster-loop', shuntRouting: 'internal' });
    const updateNodeData = usePlannerStore.getState().updateNodeData;

    const { rerender } = render(
      <ElectroblockInspector node={currentEblNode()} onUpdateNodeData={updateNodeData} />
    );

    const relayCheckbox = screen.getByLabelText(/EBL besitzt internes Trennrelais/i) as HTMLInputElement;
    const shuntCheckbox = screen.getByLabelText(/EBL besitzt internen Mess-Shunt/i) as HTMLInputElement;
    expect(relayCheckbox.checked).toBe(true);
    expect(shuntCheckbox.checked).toBe(true);

    fireEvent.click(relayCheckbox);
    fireEvent.click(shuntCheckbox);

    const updated = currentEblNode();
    expect(updated.data.hasInternalTrennrelais).toBe(false);
    expect(updated.data.hasInternalShunt).toBe(false);

    rerender(<ElectroblockInspector node={updated} onUpdateNodeData={updateNodeData} />);
    expect(screen.getByLabelText(/^Internes Trennrelais$/i)).toBeDisabled();
    expect(screen.getByLabelText(/Minus- \/ Shunt-Führung/i)).toBeDisabled();

    render(
      <ReactFlowProvider>
        <ElectroblockNode
          id={updated.id}
          type="electroblock"
          data={updated.data}
          selected={false}
          dragging={false}
          zIndex={0}
          isConnectable
          positionAbsoluteX={0}
          positionAbsoluteY={0}
          selectable
          deletable
          draggable
        />
      </ReactFlowProvider>
    );
    expect(screen.getByText('Kein Trennrelais')).toBeInTheDocument();
    expect(screen.getByText('Ohne internen Shunt')).toBeInTheDocument();
  });

  it('aktualisiert efficiency im Store und speist die AC-Stromberechnung (acLoadDemandOf)', () => {
    seedElectroblockInStore({ amps: 18, efficiency: 88 });
    const updateNodeData = usePlannerStore.getState().updateNodeData;

    render(<ElectroblockInspector node={currentEblNode()} onUpdateNodeData={updateNodeData} />);
    const effInput = screen.getByLabelText(/Wirkungsgrad \(%\)/i) as HTMLInputElement;
    expect(effInput.value).toBe('88');

    fireEvent.change(effInput, { target: { value: '75' } });
    const updated = currentEblNode();
    expect(updated.data.efficiency).toBe(75);

    const basePlan = (eff: number) =>
      computeCableCurrents({
        nodes: [
          { id: 'shore-1', type: 'shorePower', position: { x: 0, y: 0 }, data: { rating: 16 } },
          {
            id: 'ebl-1',
            type: 'electroblock',
            position: { x: 200, y: 0 },
            data: { amps: 18, efficiency: eff },
          },
          {
            id: 'bat-1',
            type: 'battery',
            position: { x: 400, y: 0 },
            data: { capacity: 200, nominalVoltage: 12.8 },
          },
        ],
        edges: [
          {
            id: 'e-ac',
            source: 'shore-1',
            sourceHandle: 'plus',
            target: 'ebl-1',
            targetHandle: 'ac_in',
            data: { edgeDomain: 'AC_230V' },
          },
          {
            id: 'e-dc',
            source: 'ebl-1',
            sourceHandle: 'plus',
            target: 'bat-1',
            targetHandle: 'plus',
            data: { edgeDomain: 'DC_12V' },
          },
        ],
      });

    const acAt88 = basePlan(88).byEdgeId.get('e-ac')?.operatingCurrent ?? 0;
    const acAt75 = basePlan(75).byEdgeId.get('e-ac')?.operatingCurrent ?? 0;
    expect(acAt75).toBeGreaterThan(acAt88);
  });
});

describe('PowerstationInspector, AcSourceSelector & PowerstationNode Parität', () => {
  it('bietet alle 8 bisher fehlenden elektrischen Felder und persistiert Änderungen', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const shoreNode: InspectorNode<'shorePower'> = {
      id: 'shore-1',
      type: 'shorePower',
      position: { x: 0, y: 0 },
      data: { label: 'Landstrom 16 A', rating: 16 },
    };
    const psNode: InspectorNode<'powerstation'> = {
      id: 'ps-1',
      type: 'powerstation',
      position: { x: 200, y: 0 },
      data: {
        label: 'EcoFlow DELTA 2 Max',
        capacityWh: 2048,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        continuousPower: 2400,
        hasRcd: true,
        rcdType: 'A',
        rcdProofNoSmoothDc: false,
        hasTransferSwitch: true,
        transferSwitchAmps: 10,
        acInputLimitAmps: 10,
        chargerAmps: 100,
        chargerEfficiency: 88,
        hours: 4,
        shoreHours: 2,
      },
    };

    render(
      <PowerstationInspector
        node={psNode}
        nodes={[shoreNode, psNode]}
        edges={[]}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    // 1. Nennspannung
    fireEvent.change(screen.getByLabelText(/Nennspannung \(V\)/i), { target: { value: '25.6' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('ps-1', { nominalVoltage: 25.6 });

    // 2. Speisende 230-V-Quelle
    fireEvent.change(screen.getByLabelText(/Speisende 230-V-Quelle/i), { target: { value: 'shore-1' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('ps-1', { acSourceId: 'shore-1' });

    // 3. AC-Betriebszeit (h/Tag)
    fireEvent.change(screen.getByLabelText(/AC-Betriebszeit \(h\/Tag\)/i), { target: { value: '6' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('ps-1', { hours: 6 });

    // 4. Herstellernachweis: keine glatten Gleichfehlerströme
    fireEvent.click(screen.getByLabelText(/Herstellernachweis: keine glatten Gleichfehlerströme/i));
    expect(onUpdateNodeData).toHaveBeenCalledWith('ps-1', { rcdProofNoSmoothDc: true });

    // 5. Transferschalter-Nennstrom (A)
    fireEvent.change(screen.getByLabelText(/Transferschalter-Nennstrom \(A\)/i), {
      target: { value: '16' },
    });
    expect(onUpdateNodeData).toHaveBeenCalledWith('ps-1', { transferSwitchAmps: 16 });

    // 6. AC-Eingangslimit (A)
    fireEvent.change(screen.getByLabelText(/AC-Eingangslimit \(A\)/i), { target: { value: '12' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('ps-1', { acInputLimitAmps: 12 });

    // 7. Integrierter Ladestrom (A)
    fireEvent.change(screen.getByLabelText(/Integrierter Ladestrom \(A\)/i), { target: { value: '80' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('ps-1', { chargerAmps: 80 });

    // 8. Lade-Wirkungsgrad (%)
    fireEvent.change(screen.getByLabelText(/Lade-Wirkungsgrad \(%\)/i), { target: { value: '92' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('ps-1', { chargerEfficiency: 92 });
  });

  it('leert transferSwitchAmps beim Deaktivieren von AC-Bypass, blendet das Feld aus und lehnt 0 A ab', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const psWithAts: InspectorNode<'powerstation'> = {
      id: 'ps-ats',
      type: 'powerstation',
      position: { x: 200, y: 0 },
      data: {
        label: 'EcoFlow DELTA 2 Max',
        capacityWh: 2048,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        continuousPower: 2400,
        hasTransferSwitch: true,
        transferSwitchAmps: 10,
      },
    };

    const { rerender } = render(
      <PowerstationInspector
        node={psWithAts}
        nodes={[psWithAts]}
        edges={[]}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    const atsInput = screen.getByLabelText(/Transferschalter-Nennstrom \(A\)/i);
    fireEvent.change(atsInput, { target: { value: '0' } });
    expect(screen.getByText(/Wert muss größer als 0 sein\./i)).toBeTruthy();
    expect(onUpdateNodeData).not.toHaveBeenCalledWith('ps-ats', { transferSwitchAmps: 0 });

    fireEvent.click(screen.getByLabelText(/Integrierter AC-Bypass \/ USV-Durchleitung/i));
    expect(onUpdateNodeData).toHaveBeenCalledWith('ps-ats', {
      hasTransferSwitch: false,
      transferSwitchAmps: undefined,
    });

    const psWithoutAts: InspectorNode<'powerstation'> = {
      ...psWithAts,
      data: {
        ...psWithAts.data,
        hasTransferSwitch: false,
        transferSwitchAmps: undefined,
      },
    };
    rerender(
      <PowerstationInspector
        node={psWithoutAts}
        nodes={[psWithoutAts]}
        edges={[]}
        onUpdateNodeData={onUpdateNodeData}
      />
    );
    expect(screen.queryByLabelText(/Transferschalter-Nennstrom \(A\)/i)).toBeNull();
  });

  it('listet Powerstations in AcSourceSelector auf und löst TEMPLATE_POWERSTATION_HYBRID ohne Unbekannte Quelle auf', () => {
    const coffeeNode = TEMPLATE_POWERSTATION_HYBRID.nodes.find((n) => n.id === 'cons-coffee') as
      InspectorNode<'consumer230v'> | undefined;
    expect(coffeeNode).toBeDefined();
    if (!coffeeNode) return;

    render(
      <Consumer230VInspector
        node={coffeeNode}
        nodes={TEMPLATE_POWERSTATION_HYBRID.nodes}
        onUpdateNodeData={vi.fn()}
      />
    );

    const acSourceSelect = screen.getByLabelText(/Speisende 230-V-Quelle/i) as HTMLSelectElement;
    expect(acSourceSelect.value).toBe('ps-1');
    expect(screen.getByRole('option', { name: 'EcoFlow DELTA 2 Max (Powerstation)' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Unbekannte Quelle/i })).not.toBeInTheDocument();
  });

  it('rendert auf PowerstationNode die aufgelöste Nennspannung statt hartcodiertem 12 V Out', () => {
    render(
      <ReactFlowProvider>
        <PowerstationNode
          id="ps-24"
          type="powerstation"
          data={{
            label: '24V Powerstation',
            capacityWh: 3072,
            chemistry: 'LiFePO4',
            nominalVoltage: 25.6,
            maxDcOutAmps: 30,
            continuousPower: 3000,
            neutralEarthBond: 'dynamic',
          }}
          isConnectable
          selected={false}
          dragging={false}
          zIndex={0}
          positionAbsoluteX={0}
          positionAbsoluteY={0}
          selectable
          deletable
          draggable
        />
      </ReactFlowProvider>
    );
    expect(screen.getByText('25,6 V Out (≤30 A)')).toBeInTheDocument();
  });

  it('zeigt bei unbestimmtem DC-Ausgangsstrom eine Warnung statt 0,0 A und behält 0,0 A ohne Leitung bei', () => {
    const psNode: InspectorNode<'powerstation'> = {
      id: 'ps-load',
      type: 'powerstation',
      position: { x: 0, y: 0 },
      data: {
        label: 'Test Powerstation',
        nominalVoltage: 12.8,
        maxDcOutAmps: 30,
      },
    };
    const unknownConsumer: InspectorNode<'consumer'> = {
      id: 'dc-unknown',
      type: 'consumer',
      position: { x: 250, y: 0 },
      data: { label: 'Unbekannter Verbraucher' },
    };

    // 1. Ohne angeschlossene DC-Ausgangsleitung: sauberer 0,0-A-Zustand
    const { rerender } = render(
      <PowerstationInspector node={psNode} nodes={[psNode, unknownConsumer]} edges={[]} />
    );
    const liveStatusDisconnected = screen.getByTestId('powerstation-live-status');
    const zeroLoadText = screen.getByText('0,0 A / 30 A');
    expect(liveStatusDisconnected).toContainElement(zeroLoadText);
    expect(zeroLoadText.className).toContain('text-foreground');
    expect(zeroLoadText.className).not.toContain('text-warn-warning');

    // 2. Mit angeschlossener DC-Ausgangsleitung ohne bestimmbaren Strom (operatingCurrent === null): Warnung
    const undeterminedEdge = {
      id: 'e-ps-dc',
      source: 'ps-load',
      sourceHandle: 'dc_out_plus',
      target: 'dc-unknown',
      targetHandle: 'plus',
    };
    rerender(
      <PowerstationInspector node={psNode} nodes={[psNode, unknownConsumer]} edges={[undeterminedEdge]} />
    );
    const undeterminedText = screen.getByText('Unbestimmt / 30 A');
    expect(screen.getByTestId('powerstation-live-status')).toContainElement(undeterminedText);
    expect(undeterminedText.className).toContain('text-warn-warning');
    expect(screen.queryByText('0,0 A / 30 A')).not.toBeInTheDocument();
  });

  it('erkennt umgekehrt gezogene DC-Out-Kanten (Überlast und Unbestimmt) und ignoriert Nicht-DC-Out-/AC-Handles', () => {
    const psNode: InspectorNode<'powerstation'> = {
      id: 'ps-rev',
      type: 'powerstation',
      position: { x: 0, y: 0 },
      data: {
        label: 'EcoFlow DELTA 2',
        capacityWh: 1024,
        chemistry: 'LiFePO4',
        nominalVoltage: 12,
        maxDcOutAmps: 10,
      },
    };
    const heavyConsumer: InspectorNode<'consumer'> = {
      id: 'load-heavy',
      type: 'consumer',
      position: { x: 250, y: 0 },
      data: { label: '12-V-Verbraucher', watts: 180, hours: 2 },
    };
    const lightConsumer: InspectorNode<'consumer'> = {
      id: 'load-light',
      type: 'consumer',
      position: { x: 250, y: 80 },
      data: { label: 'Kühlbox', watts: 60, hours: 4 },
    };
    const unknownConsumer: InspectorNode<'consumer'> = {
      id: 'load-unknown',
      type: 'consumer',
      position: { x: 250, y: 160 },
      data: { label: 'Unbekannter Verbraucher' },
    };
    const acConsumer: InspectorNode<'consumer230v'> = {
      id: 'load-ac',
      type: 'consumer230v',
      position: { x: 250, y: 240 },
      data: { label: 'Wasserkocher', watts: 1200, hours: 0.2 },
    };

    // 1. Umgekehrt gezogene Überlast-Kante (load-heavy:plus -> ps-rev:dc_out_plus): 16,0 A / 10 A in Rot
    //    Doppelte Kanten-ID darf den Strom nicht doppelt zählen.
    const reverseOverloadEdge = {
      id: 'e-dc-out-rev-over',
      source: 'load-heavy',
      sourceHandle: 'plus',
      target: 'ps-rev',
      targetHandle: 'dc_out_plus',
      data: { crossSection: 6, length: 2, fuseSize: 20, fuseType: 'ato' },
    };
    const reverseMinusEdge = {
      id: 'e-dc-minus-rev',
      source: 'load-heavy',
      sourceHandle: 'minus',
      target: 'ps-rev',
      targetHandle: 'dc_out_minus',
      data: { crossSection: 6, length: 2 },
    };
    const { rerender } = render(
      <PowerstationInspector
        node={psNode}
        nodes={[psNode, heavyConsumer]}
        edges={[reverseOverloadEdge, reverseOverloadEdge, reverseMinusEdge]}
      />
    );
    const overloadText = screen.getByText('16,0 A / 10 A');
    expect(screen.getByTestId('powerstation-live-status')).toContainElement(overloadText);
    expect(overloadText.className).toContain('text-destructive');
    expect(screen.queryByText('0,0 A / 10 A')).not.toBeInTheDocument();

    // 2. Umgekehrt gezogene Kante mit unbestimmtem Strom: Warnung statt 0,0 A
    const reverseUndeterminedEdge = {
      id: 'e-dc-out-rev-unknown',
      source: 'load-unknown',
      sourceHandle: 'plus',
      target: 'ps-rev',
      targetHandle: 'dc_out_plus',
    };
    rerender(
      <PowerstationInspector
        node={psNode}
        nodes={[psNode, unknownConsumer]}
        edges={[reverseUndeterminedEdge]}
      />
    );
    const undeterminedText = screen.getByText('Unbestimmt / 10 A');
    expect(screen.getByTestId('powerstation-live-status')).toContainElement(undeterminedText);
    expect(undeterminedText.className).toContain('text-warn-warning');

    // 3. Umgekehrt gezogene Nicht-DC-Out-Handles (dc_in_plus, dc_out_minus, ac_out) sowie AC_230V-Kanten werden ignoriert
    const reverseOkDcOutEdge = {
      id: 'e-dc-out-rev-ok',
      source: 'load-light',
      sourceHandle: 'plus',
      target: 'ps-rev',
      targetHandle: 'dc_out_plus',
      data: { crossSection: 2.5, length: 2 },
    };
    const ignoredEdges = [
      {
        id: 'e-dc-minus-ignored',
        source: 'load-light',
        sourceHandle: 'minus',
        target: 'ps-rev',
        targetHandle: 'dc_out_minus',
        data: { crossSection: 2.5, length: 2 },
      },
      {
        id: 'e-dc-in-ignored',
        source: 'load-heavy',
        sourceHandle: 'plus',
        target: 'ps-rev',
        targetHandle: 'dc_in_plus',
        data: { crossSection: 6, length: 2 },
      },
      {
        id: 'e-ac-out-ignored',
        source: 'load-ac',
        sourceHandle: 'ac_in',
        target: 'ps-rev',
        targetHandle: 'ac_out',
        data: { edgeDomain: 'AC_230V' as const, crossSection: 2.5, length: 2 },
      },
      {
        id: 'e-ac-domain-on-dc-handle-ignored',
        source: 'load-ac',
        sourceHandle: 'ac_in',
        target: 'ps-rev',
        targetHandle: 'dc_out_plus',
        data: { edgeDomain: 'AC_230V' as const, crossSection: 2.5, length: 2 },
      },
    ];
    rerender(
      <PowerstationInspector
        node={psNode}
        nodes={[psNode, lightConsumer, heavyConsumer, acConsumer]}
        edges={[reverseOkDcOutEdge, ...ignoredEdges]}
      />
    );
    const okLoadText = screen.getByText('5,3 A / 10 A');
    expect(screen.getByTestId('powerstation-live-status')).toContainElement(okLoadText);
    expect(okLoadText.className).toContain('text-foreground');
    expect(okLoadText.className).not.toContain('text-destructive');
  });

  it('passt DC-Last- und DC-Ausgang-Beschriftungen dynamisch an 25,6 V, 51,2 V und fehlende Nennspannung an', () => {
    const baseNode = (nominalVoltage?: number): InspectorNode<'powerstation'> => ({
      id: 'ps-volt',
      type: 'powerstation',
      position: { x: 0, y: 0 },
      data: {
        label: 'Spannungs-Test',
        nominalVoltage,
        maxDcOutAmps: 30,
      },
    });

    const { rerender } = render(<PowerstationInspector node={baseNode(25.6)} nodes={[]} edges={[]} />);
    expect(screen.getByText('24-V-Last')).toBeInTheDocument();
    expect(screen.getByLabelText('Max. 24-V-Ausgang (A)')).toBeInTheDocument();
    expect(screen.queryByText('12-V-Last')).not.toBeInTheDocument();

    rerender(<PowerstationInspector node={baseNode(51.2)} nodes={[]} edges={[]} />);
    expect(screen.getByText('48-V-Last')).toBeInTheDocument();
    expect(screen.getByLabelText('Max. 48-V-Ausgang (A)')).toBeInTheDocument();

    rerender(<PowerstationInspector node={baseNode(undefined)} nodes={[]} edges={[]} />);
    expect(screen.getByText('DC-Last')).toBeInTheDocument();
    expect(screen.getByLabelText('Max. DC-Ausgang (A)')).toBeInTheDocument();

    rerender(<PowerstationInspector node={baseNode(0)} nodes={[]} edges={[]} />);
    expect(screen.getByText('DC-Last')).toBeInTheDocument();
    expect(screen.getByLabelText('Max. DC-Ausgang (A)')).toBeInTheDocument();
  });

  it('verwendet SOLAR_DESIGN_MIN_TEMPERATURE_C (-20 °C) im Hilfetext und erzwingt das 1500-V-Schema-Limit für maxPvVoltage', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    const psNode: InspectorNode<'powerstation'> = {
      id: 'ps-pv',
      type: 'powerstation',
      position: { x: 0, y: 0 },
      data: { label: 'PV Powerstation', maxPvVoltage: 60 },
    };

    render(<PowerstationInspector node={psNode} onUpdateNodeData={onUpdateNodeData} />);

    expect(
      screen.getByText(new RegExp(`bei ${SOLAR_DESIGN_MIN_TEMPERATURE_C} °C geprüft`))
    ).toBeInTheDocument();
    expect(screen.queryByText(/−10 °C|-10 °C/)).not.toBeInTheDocument();

    const maxPvInput = screen.getByLabelText('Max. PV-Spannung (V)');
    expect(maxPvInput).not.toHaveAttribute('max', '300');

    // 600 V (über dem alten 300-V-Limit) und 1500 V (Schema-Obergrenze) werden akzeptiert
    fireEvent.change(maxPvInput, { target: { value: '600' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('ps-pv', { maxPvVoltage: 600 });

    fireEvent.change(maxPvInput, { target: { value: '1500' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('ps-pv', { maxPvVoltage: 1500 });

    // 1501 V überschreitet das Schema-Limit von 1.500 V und wird abgewiesen
    onUpdateNodeData.mockClear();
    fireEvent.change(maxPvInput, { target: { value: '1501' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/1\.500 V/);
  });

  it('übergibt die eigene positive nominalVoltage an sizeInverter und fällt sonst auf getSystemVoltage zurück', () => {
    const spy = vi.spyOn(inverterSizing, 'sizeInverter');
    try {
      const battery24: InspectorNode<'battery'> = {
        id: 'bat-24',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: '24V Batterie', nominalVoltage: 25.6, capacity: 200 },
      };
      const ps48: InspectorNode<'powerstation'> = {
        id: 'ps-48',
        type: 'powerstation',
        position: { x: 200, y: 0 },
        data: { label: '48V Powerstation', nominalVoltage: 51.2, continuousPower: 3000 },
      };

      const { rerender } = render(<PowerstationInspector node={ps48} nodes={[battery24, ps48]} edges={[]} />);
      expect(spy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          systemVoltageV: 51.2,
        })
      );

      // Ohne positive nominalVoltage fällt sizeInverter auf getSystemVoltage(nodes) (25,6 V) zurück
      const psUnset: InspectorNode<'powerstation'> = {
        ...ps48,
        data: { label: 'Unbekannte Powerstation', continuousPower: 3000 },
      };
      rerender(<PowerstationInspector node={psUnset} nodes={[battery24, psUnset]} edges={[]} />);
      expect(spy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          systemVoltageV: 25.6,
        })
      );
    } finally {
      spy.mockRestore();
    }
  });
});

describe('ConduitInspector — per-edge DC voltage island badges', () => {
  it('renders DC 12V and DC 48V badges separately for mixed starter and house cables in TEMPLATE_AUTARK_48V', () => {
    const conduit: InspectorNode<'conduit'> = {
      id: 'conduit-mixed',
      type: 'conduit',
      position: { x: 0, y: 0 },
      data: {
        label: 'Durchführung',
        conduitType: 'EN 32',
        assignedEdges: ['e-starter-dcdc', 'e-batt-plus'],
      },
    };

    render(
      <ConduitInspector
        node={conduit}
        nodes={TEMPLATE_AUTARK_48V.nodes}
        edges={TEMPLATE_AUTARK_48V.edges}
        onUpdateNodeData={vi.fn()}
      />
    );

    const starterRow = screen.getByText('Starterbatterie → DC-DC Ladebooster 48V').closest('label');
    const houseRow = screen.getByText('100Ah LiFePO4 (48V) → Plus Busbar').closest('label');
    expect(starterRow).not.toBeNull();
    expect(houseRow).not.toBeNull();
    expect(starterRow).toHaveTextContent('DC 12V +');
    expect(starterRow).not.toHaveTextContent('DC 48V');
    expect(houseRow).toHaveTextContent('DC 48V +');
    expect(houseRow).not.toHaveTextContent('DC 12V');
  });

  it('renders a neutral DC badge without a guessed voltage number on a conflicted voltage island', () => {
    const nodes = [
      {
        id: 'bat-12',
        type: 'battery' as const,
        position: { x: 0, y: 0 },
        data: { label: '12V', nominalVoltage: 12.8, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'bat-48',
        type: 'battery' as const,
        position: { x: 0, y: 120 },
        data: { label: '48V', nominalVoltage: 51.2, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'bus-conflict',
        type: 'busbar' as const,
        position: { x: 200, y: 60 },
        data: { label: 'Sammelschiene' },
      },
    ];
    const edges = [
      {
        id: 'e-conflict-1',
        source: 'bat-12',
        sourceHandle: 'plus',
        target: 'bus-conflict',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 16 },
      },
      {
        id: 'e-conflict-2',
        source: 'bat-48',
        sourceHandle: 'plus',
        target: 'bus-conflict',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 16 },
      },
    ];
    const conduit: InspectorNode<'conduit'> = {
      id: 'conduit-conflict',
      type: 'conduit',
      position: { x: 300, y: 60 },
      data: {
        label: 'Konflikt-Leerrohr',
        conduitType: 'EN 25',
        assignedEdges: ['e-conflict-1'],
      },
    };

    render(<ConduitInspector node={conduit} nodes={nodes} edges={edges} onUpdateNodeData={vi.fn()} />);

    expect(screen.getAllByText('DC +').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/DC (12|24|48)V/i)).not.toBeInTheDocument();
  });
});

describe('NodeInspectors — Klartext-Vertrag für Feldhinweise', () => {
  const INTERNAL_RULE_ID_PATTERN = /\b[A-Z]{2,5}-\d{3}\b/;

  it('enthält keine internen Regel-IDs in .insp-field__help von FusedBusbarInspector und InverterInspector', () => {
    const fusedBusbarNode: InspectorNode<'fusedBusbar'> = {
      id: 'fbus-plain',
      type: 'fusedBusbar',
      position: { x: 0, y: 0 },
      data: { label: 'Sicherungsverteiler', rating: 1000 },
    };
    const inverterNode: InspectorNode<'inverter'> = {
      id: 'inv-plain',
      type: 'inverter',
      position: { x: 0, y: 0 },
      data: { label: 'Wechselrichter', continuousPower: 1600, hasRcd: true },
    };

    const { container, rerender } = render(
      <FusedBusbarInspector node={fusedBusbarNode} onUpdateNodeData={vi.fn()} />
    );

    const busbarHelps = Array.from(container.querySelectorAll('.insp-field__help')).map(
      (el) => el.textContent ?? ''
    );
    expect(busbarHelps.length).toBeGreaterThan(0);
    for (const helpText of busbarHelps) {
      expect(helpText).not.toMatch(INTERNAL_RULE_ID_PATTERN);
    }
    expect(busbarHelps.some((text) => text.includes('Die Prüfung warnt bei Überschreitung.'))).toBe(true);

    rerender(<InverterInspector node={inverterNode} onUpdateNodeData={vi.fn()} />);

    const inverterHelps = Array.from(container.querySelectorAll('.insp-field__help')).map(
      (el) => el.textContent ?? ''
    );
    expect(inverterHelps.length).toBeGreaterThan(0);
    for (const helpText of inverterHelps) {
      expect(helpText).not.toMatch(INTERNAL_RULE_ID_PATTERN);
    }
    expect(inverterHelps.some((text) => text.includes('(FI-Auslösung im Inselbetrieb)'))).toBe(true);
  });
});

describe('PowerstationInspector — Schema-Grenzen (NODE_DATA_SCHEMA.powerstation)', () => {
  const powerstationNode: InspectorNode<'powerstation'> = {
    id: 'ps-bounds',
    type: 'powerstation',
    position: { x: 0, y: 0 },
    data: {
      label: 'Powerstation',
      capacityWh: 2048,
      maxPvIsc: 15,
      maxDcInAmps: 60,
      maxDcOutAmps: 30,
      continuousPower: 2400,
      surgePower: 4800,
      idleWatts: 25,
      chargerEfficiency: 90,
    },
  };

  it('lehnt Werte über dem Schema-Maximum auf allen 8 Powerstation-Feldern sowie 0,5 bei chargerEfficiency mit role=alert ab', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    render(<PowerstationInspector node={powerstationNode} onUpdateNodeData={onUpdateNodeData} />);

    // Zugeklappte Sektionen öffnen
    fireEvent.click(screen.getByRole('button', { name: /Speicher & Chemie/i }));
    fireEvent.click(screen.getByRole('button', { name: /230-V-Wechselrichter & Netzform/i }));
    fireEvent.click(screen.getByRole('button', { name: /Ladegerät & AC-Bypass/i }));

    const cases: Array<{
      id: string;
      invalid: string;
      valid: string;
      expectedPatch: Record<string, number | undefined>;
    }> = [
      {
        id: 'ps-bounds-capacityWh',
        invalid: '100001',
        valid: '100000',
        expectedPatch: { capacityWh: 100_000 },
      },
      { id: 'ps-bounds-maxPvIsc', invalid: '1001', valid: '1000', expectedPatch: { maxPvIsc: 1_000 } },
      { id: 'ps-bounds-maxDcInAmps', invalid: '1001', valid: '1000', expectedPatch: { maxDcInAmps: 1_000 } },
      {
        id: 'ps-bounds-maxDcOutAmps',
        invalid: '1001',
        valid: '1000',
        expectedPatch: { maxDcOutAmps: 1_000 },
      },
      {
        id: 'ps-bounds-continuousPower',
        invalid: '100001',
        valid: '100000',
        expectedPatch: { continuousPower: 100_000, watts: undefined },
      },
      {
        id: 'ps-bounds-surgePower',
        invalid: '100001',
        valid: '100000',
        expectedPatch: { surgePower: 100_000 },
      },
      { id: 'ps-bounds-idleWatts', invalid: '1001', valid: '1000', expectedPatch: { idleWatts: 1_000 } },
      {
        id: 'ps-bounds-chargerEfficiency',
        invalid: '0,5',
        valid: '1',
        expectedPatch: { chargerEfficiency: 1 },
      },
      {
        id: 'ps-bounds-chargerEfficiency',
        invalid: '101',
        valid: '100',
        expectedPatch: { chargerEfficiency: 100 },
      },
    ];

    for (const testCase of cases) {
      const input = document.getElementById(testCase.id) as HTMLInputElement | null;
      expect(input, `Input ${testCase.id} muss gerendert sein`).not.toBeNull();

      onUpdateNodeData.mockClear();
      fireEvent.change(input!, { target: { value: testCase.invalid } });
      expect(
        onUpdateNodeData,
        `${testCase.id}=${testCase.invalid} darf nicht speichern`
      ).not.toHaveBeenCalled();
      const errorEl = document.getElementById(`${testCase.id}-error`);
      expect(errorEl, `${testCase.id}=${testCase.invalid} muss Fehler-Alert zeigen`).toHaveAttribute(
        'role',
        'alert'
      );

      onUpdateNodeData.mockClear();
      fireEvent.change(input!, { target: { value: testCase.valid } });
      expect(onUpdateNodeData).toHaveBeenCalledWith('ps-bounds', testCase.expectedPatch);
      expect(document.getElementById(`${testCase.id}-error`)).toBeNull();
    }
  });
});
