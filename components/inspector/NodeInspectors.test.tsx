import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  BatteryInspector,
  ChargerInspector,
  Consumer230VInspector,
  InverterInspector,
  ShorePowerInspector,
  SolarInspector,
} from './NodeInspectors';
import { type NodeDataPatch } from '../nodes/types'; // AUDIT T1: Mock-Signatur
import { closeTo } from '../../test-helpers/matchers'; // AUDIT T1
import type { InspectorNode } from './NodeInspectors';
import { solarColdVocOf } from '../../lib/solar';
import { evaluateAcEdgeProtection } from '../../lib/acProtection'; // AUDIT N1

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

describe('InverterInspector — Leistungs-Label & 100-A-Modellgrenze (H2 / M7 / M3)', () => {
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
    expect(screen.getByText(/Modellgrenze Einzelader/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Dauerleistung \(W\)/), { target: { value: '1200' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('inv-1', {
      continuousPower: 1200,
      watts: 1200,
    });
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
});

describe('ShorePowerInspector — Netzform der Einspeisung', () => {
  it('schreibt TN-S in das Bauteil und macht die PEN-Freiheit damit deklarierbar', () => {
    const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();
    render(<ShorePowerInspector node={shorePowerNode({})} onUpdateNodeData={onUpdateNodeData} />);

    fireEvent.change(screen.getByLabelText(/Netzform der Einspeisung/i), { target: { value: 'TN-S' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('shore-1', { systemForm: 'TN-S' });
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
