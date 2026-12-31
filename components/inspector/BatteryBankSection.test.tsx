import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BatteryBankSection } from './BatteryBankSection';
import { InspectorReadOnlyContext } from './InspectorSection';
import { type NodeDataPatch, type PlannerFlowNode, type TypedNode } from '../nodes/types';
import { deriveBatteryBanks } from '../../lib/electricalGraph/batteryBank';
import { getSystemVoltage } from '../../lib/vde-standards';
import { performAutoWiring } from '../../lib/autoWire';

/**
 * AUD-001 — der Release-Blocker des Product-Readiness-Audits.
 *
 * Das Bank-Modell verlangte eine ERKLÄRTE Verschaltung (`bankId` +
 * `bankTopology`), aber keine Oberfläche konnte sie setzen. AutoWire lief
 * deshalb in `AUTO-BANK-001` und ließ die zweite Aufbaubatterie unverbunden;
 * der Konflikttext verlangte Felder, die es in der UI nicht gab. Der Normalfall
 * „zwei Aufbaubatterien" war nur durch Editieren der Projektdatei lösbar.
 *
 * Diese Tests nageln die geschlossene Kette fest: UI schreibt die Felder →
 * Modell leitet die Bank ab → AutoWire verdrahtet sie. Und sie halten die
 * fachliche Grenze fest: eine Serienbank wird NICHT als wählbar angeboten,
 * sondern sichtbar als nicht unterstützt ausgewiesen.
 */

const battery = (id: string, data: Record<string, unknown> = {}): PlannerFlowNode =>
  ({
    id,
    type: 'battery',
    position: { x: 0, y: 0 },
    data: { label: id, capacity: 100, chemistry: 'LiFePO4', role: 'house', ...data },
  }) as PlannerFlowNode;

const asBatteryNode = (node: PlannerFlowNode): TypedNode<'battery'> =>
  node as unknown as TypedNode<'battery'>;

describe('BatteryBankSection — AUD-001 Bank-Erklärung in der Oberfläche', () => {
  const onUpdateNodeData = vi.fn<(id: string, patch: NodeDataPatch) => void>();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('bietet die Verschaltung als Feld an (das fehlende Eingabefeld des Befunds)', () => {
    render(<BatteryBankSection node={asBatteryNode(battery('bat1'))} onUpdateNodeData={onUpdateNodeData} />);
    expect(screen.getByLabelText('Verschaltung')).toBeTruthy();
  });

  it('schreibt beim Wechsel auf „parallel" bankTopology UND einen Bank-Namen', () => {
    render(<BatteryBankSection node={asBatteryNode(battery('bat1'))} onUpdateNodeData={onUpdateNodeData} />);

    fireEvent.change(screen.getByLabelText('Verschaltung'), { target: { value: 'parallel' } });

    expect(onUpdateNodeData).toHaveBeenCalledWith(
      'bat1',
      expect.objectContaining({ bankTopology: 'parallel', bankId: 'Aufbau' })
    );
  });

  it('übernimmt eine bereits erklärte Bank statt einen zweiten Namen zu erfinden', () => {
    const first = battery('bat1', { bankId: 'Wohnen', bankTopology: 'parallel' });
    const second = battery('bat2');
    render(
      <BatteryBankSection
        node={asBatteryNode(second)}
        nodes={[first, second]}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    fireEvent.change(screen.getByLabelText('Verschaltung'), { target: { value: 'parallel' } });

    expect(onUpdateNodeData).toHaveBeenCalledWith(
      'bat2',
      expect.objectContaining({ bankTopology: 'parallel', bankId: 'Wohnen' })
    );
  });

  it('entfernt die Bank-Zugehörigkeit beim Wechsel auf „single" (keine stille Parallel-Behauptung)', () => {
    const node = battery('bat1', { bankId: 'Aufbau', bankTopology: 'parallel' });
    render(<BatteryBankSection node={asBatteryNode(node)} onUpdateNodeData={onUpdateNodeData} />);

    fireEvent.change(screen.getByLabelText('Verschaltung'), { target: { value: 'single' } });

    expect(onUpdateNodeData).toHaveBeenCalledWith(
      'bat1',
      expect.objectContaining({ bankTopology: 'single', bankId: undefined })
    );
  });

  it('zeigt die abgeleiteten Bank-Kennwerte aus DEMSELBEN Modell (Anzeige folgt der Rechnung)', () => {
    const first = battery('bat1', {
      bankId: 'Aufbau',
      bankTopology: 'parallel',
      bmsContinuousDischarge: 100,
    });
    const second = battery('bat2', {
      bankId: 'Aufbau',
      bankTopology: 'parallel',
      bmsContinuousDischarge: 100,
    });
    const nodes = [first, second];
    const model = deriveBatteryBanks(nodes, getSystemVoltage(nodes));
    const bank = model.banks.find((candidate) => candidate.id === 'Aufbau');

    render(
      <BatteryBankSection node={asBatteryNode(first)} nodes={nodes} onUpdateNodeData={onUpdateNodeData} />
    );

    const summary = screen.getByTestId('battery-bank-summary');
    // 2 × 100 Ah parallel ⇒ 200 Ah; BMS-Grenzen addieren nur vollständig.
    expect(bank?.capacityAh).toBe(200);
    expect(summary.textContent).toContain('200 Ah');
    expect(summary.textContent).toContain('2 Batterien');
  });

  it('bietet alle unterstützten Verschaltungen inklusive Reihe und Reihe-Parallel an', () => {
    render(<BatteryBankSection node={asBatteryNode(battery('bat1'))} onUpdateNodeData={onUpdateNodeData} />);
    const select = screen.getByLabelText('Verschaltung') as HTMLSelectElement;
    const values = [...select.options].map((option) => option.value);
    expect(values).toContain('parallel');
    expect(values).toContain('single');
    expect(values).toContain('series');
    expect(values).toContain('series-parallel');
  });

  it('zeigt für eine 2S-Reihenschaltung 24 V Bankspannung ohne Blocker an', () => {
    const first = battery('bat1', { nominalVoltage: 12, bankId: '24V', bankTopology: 'series' });
    const second = battery('bat2', { nominalVoltage: 12, bankId: '24V', bankTopology: 'series' });
    render(
      <BatteryBankSection
        node={asBatteryNode(first)}
        nodes={[first, second]}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    expect(screen.queryByTestId('battery-bank-series-unsupported')).toBeNull();
    expect((screen.getByLabelText('Verschaltung') as HTMLSelectElement).value).toBe('series');
    const summary = screen.getByTestId('battery-bank-summary');
    expect(summary.textContent).toContain('24 V');
    expect(summary.textContent).toContain('100 Ah');
    expect(summary.textContent).toContain('2 Batterien');
  });

  it('bietet für series-parallel numerische Felder für bankSeries und bankParallel an', () => {
    const b1 = battery('b1', {
      nominalVoltage: 12,
      bankId: '24V-Bank',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    });
    const b2 = battery('b2', {
      nominalVoltage: 12,
      bankId: '24V-Bank',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    });
    const b3 = battery('b3', {
      nominalVoltage: 12,
      bankId: '24V-Bank',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    });
    const b4 = battery('b4', {
      nominalVoltage: 12,
      bankId: '24V-Bank',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    });

    render(
      <BatteryBankSection
        node={asBatteryNode(b1)}
        nodes={[b1, b2, b3, b4]}
        onUpdateNodeData={onUpdateNodeData}
      />
    );

    const seriesInput = screen.getByLabelText('In Reihe (S)') as HTMLInputElement;
    const parallelInput = screen.getByLabelText('Parallel (P)') as HTMLInputElement;
    expect(seriesInput.value).toBe('2');
    expect(parallelInput.value).toBe('2');

    fireEvent.change(seriesInput, { target: { value: '4' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('b1', { bankSeries: 4 });

    fireEvent.change(parallelInput, { target: { value: '3' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('b1', { bankParallel: 3 });

    const summary = screen.getByTestId('battery-bank-summary');
    expect(summary.textContent).toContain('24 V');
    expect(summary.textContent).toContain('200 Ah');
    expect(summary.textContent).toContain('4 Batterien');
  });

  it('lehnt Werte außerhalb 1–64 für bankSeries und bankParallel mit Alert ab und setzt bei Blur zurück', () => {
    const b1 = battery('b1', {
      nominalVoltage: 12,
      bankId: '24V-Bank',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    });

    render(<BatteryBankSection node={asBatteryNode(b1)} nodes={[b1]} onUpdateNodeData={onUpdateNodeData} />);

    const seriesInput = screen.getByLabelText('In Reihe (S)') as HTMLInputElement;
    const parallelInput = screen.getByLabelText('Parallel (P)') as HTMLInputElement;

    fireEvent.focus(seriesInput);
    fireEvent.change(seriesInput, { target: { value: '0' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    expect(seriesInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Wert muss zwischen 1 und 64 liegen.');

    fireEvent.blur(seriesInput);
    expect(seriesInput.value).toBe('2');
    expect(seriesInput).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.focus(parallelInput);
    fireEvent.change(parallelInput, { target: { value: '65' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    expect(parallelInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Wert muss zwischen 1 und 64 liegen.');

    fireEvent.blur(parallelInput);
    expect(parallelInput.value).toBe('2');
    expect(parallelInput).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('lehnt Dezimalzahlen für bankSeries und bankParallel mit Ganzzahl-Hinweis ab', () => {
    const b1 = battery('b1', {
      nominalVoltage: 12,
      bankId: '24V-Bank',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    });

    render(<BatteryBankSection node={asBatteryNode(b1)} nodes={[b1]} onUpdateNodeData={onUpdateNodeData} />);

    const seriesInput = screen.getByLabelText('In Reihe (S)') as HTMLInputElement;
    const parallelInput = screen.getByLabelText('Parallel (P)') as HTMLInputElement;

    fireEvent.focus(seriesInput);
    fireEvent.change(seriesInput, { target: { value: '2.5' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    expect(seriesInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Bitte eine ganze Zahl eingeben.');

    fireEvent.blur(seriesInput);
    expect(seriesInput.value).toBe('2');
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.focus(parallelInput);
    fireEvent.change(parallelInput, { target: { value: '2,5' } });
    expect(onUpdateNodeData).not.toHaveBeenCalled();
    expect(parallelInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Bitte eine ganze Zahl eingeben.');

    fireEvent.blur(parallelInput);
    expect(parallelInput.value).toBe('2');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('schreibt beim bewussten Leeren undefined ohne Fehlermeldung und ohne Blur-Rollback', () => {
    const b1 = battery('b1', {
      nominalVoltage: 12,
      bankId: '24V-Bank',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    });

    render(<BatteryBankSection node={asBatteryNode(b1)} nodes={[b1]} onUpdateNodeData={onUpdateNodeData} />);

    const seriesInput = screen.getByLabelText('In Reihe (S)') as HTMLInputElement;
    const parallelInput = screen.getByLabelText('Parallel (P)') as HTMLInputElement;

    fireEvent.focus(seriesInput);
    fireEvent.change(seriesInput, { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('b1', { bankSeries: undefined });
    expect(seriesInput).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.blur(seriesInput);
    expect(seriesInput.value).toBe('');

    fireEvent.focus(parallelInput);
    fireEvent.change(parallelInput, { target: { value: '' } });
    expect(onUpdateNodeData).toHaveBeenCalledWith('b1', { bankParallel: undefined });
    expect(parallelInput).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.blur(parallelInput);
    expect(parallelInput.value).toBe('');
  });

  it('sperrt die Matrix-Felder im Read-Only-Modus über InspectorReadOnlyContext', () => {
    const b1 = battery('b1', {
      nominalVoltage: 12,
      bankId: '24V-Bank',
      bankTopology: 'series-parallel',
      bankSeries: 2,
      bankParallel: 2,
    });

    render(
      <InspectorReadOnlyContext.Provider value={true}>
        <BatteryBankSection node={asBatteryNode(b1)} nodes={[b1]} onUpdateNodeData={onUpdateNodeData} />
      </InspectorReadOnlyContext.Provider>
    );

    expect(screen.getByLabelText('In Reihe (S)')).toBeDisabled();
    expect(screen.getByLabelText('Parallel (P)')).toBeDisabled();
  });

  it('erklärt Starterbatterien statt Bank-Felder anzubieten', () => {
    const node = battery('starter', { role: 'starter' });
    render(<BatteryBankSection node={asBatteryNode(node)} onUpdateNodeData={onUpdateNodeData} />);
    expect(screen.queryByLabelText('Verschaltung')).toBeNull();
    expect(screen.getByText(/nicht Teil der Aufbaubank/i)).toBeTruthy();
  });

  it('zeigt bei gemischten Bank-Spannungen keine erfundene Spannung und kein null V an', () => {
    const b1 = battery('b1', { nominalVoltage: 12, bankId: 'Mix', bankTopology: 'series' });
    const b2 = battery('b2', { nominalVoltage: 24, bankId: 'Mix', bankTopology: 'series' });
    render(
      <BatteryBankSection node={asBatteryNode(b1)} nodes={[b1, b2]} onUpdateNodeData={onUpdateNodeData} />
    );
    const summary = screen.getByTestId('battery-bank-summary');
    expect(summary.textContent).toContain('Unklar (abweichende Spannungen)');
    expect(summary.textContent).not.toContain('24 V');
    expect(summary.textContent).not.toContain('null V');
  });
});

describe('AUD-001 — geschlossene Kette: UI-Eingabe → Modell → AutoWire', () => {
  it('verdrahtet zwei Aufbaubatterien, sobald die Parallelbank erklärt ist', () => {
    const base = [
      battery('bat1', { capacity: 100 }),
      battery('bat2', { capacity: 100 }),
      { id: 'load', type: 'consumer', position: { x: 400, y: 0 }, data: { watts: 120 } } as PlannerFlowNode,
    ];

    // Vorher: ohne Erklärung bleibt die zweite Batterie unverbunden.
    const before = performAutoWiring(base, []);
    const bat2Before = before!.edges.filter((edge) => edge.source === 'bat2' || edge.target === 'bat2');
    expect(bat2Before).toHaveLength(0);
    expect(before!.report.conflicts.some((conflict) => conflict.ruleId === 'AUTO-BANK-001')).toBe(true);

    // Nachher: genau die Felder, die BatteryBankSection schreibt.
    const declared = base.map((node) =>
      node.type === 'battery'
        ? ({ ...node, data: { ...node.data, bankId: 'Aufbau', bankTopology: 'parallel' } } as PlannerFlowNode)
        : node
    );
    const after = performAutoWiring(declared, []);
    const bat2After = after!.edges.filter((edge) => edge.source === 'bat2' || edge.target === 'bat2');

    expect(bat2After.length).toBeGreaterThan(0);
    expect(after!.report.conflicts.some((conflict) => conflict.ruleId === 'AUTO-BANK-001')).toBe(false);

    // Und das Modell leitet dieselbe Bank ab, die die UI anzeigt.
    const model = deriveBatteryBanks(declared, getSystemVoltage(declared));
    const bank = model.banks.find((candidate) => candidate.id === 'Aufbau');
    expect(bank?.topology).toBe('parallel');
    expect(bank?.capacityAh).toBe(200);
  });

  it('nennt im Konflikttext den Weg in der Oberfläche statt roher Feldnamen', () => {
    const nodes = [battery('bat1'), battery('bat2')];
    const result = performAutoWiring(nodes, []);
    const conflict = result!.report.conflicts.find((candidate) => candidate.ruleId === 'AUTO-BANK-001');

    expect(conflict).toBeDefined();
    expect(conflict?.message).toContain('Batteriebank');
    expect(conflict?.message).not.toContain('„bankId"');
    expect(conflict?.message).not.toContain('„bankTopology"');
  });
});
