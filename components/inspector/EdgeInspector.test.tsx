import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Edge } from '@xyflow/react';
import type { CableEdgeData } from '../edges/CableEdge';
import { clearCableRoutes, publishCableRoutes } from '../edges/utils/cableRouteStore';
import type { PlannerFlowNode } from '../nodes/types';
import { TEMPLATE_AUTARK_48V } from '../planner/templates';
import { sanitizeEdgeDataBySchema } from '../../lib/edgeSchema';
import Inspector from '../Inspector';
import { EdgeInspector } from './EdgeInspector';

describe('EdgeInspector Component', () => {
  const mockOnChangeLength = vi.fn();

  const defaultEdge: Edge<CableEdgeData> = {
    id: 'edge-1',
    source: 'node-1',
    target: 'node-2',
    data: {},
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders correctly with default length (3) when no data length provided', () => {
    render(<EdgeInspector edge={defaultEdge} onChangeLength={mockOnChangeLength} />);

    const input = screen.getByLabelText(/Länge/i) as HTMLInputElement;
    expect(input).toBeInTheDocument();
    expect(input.value).toBe('3');
  });

  it('nennt eine Planungsannahme beim Namen (dreißigste Fassung)', () => {
    // AutoWire legt Längen als Annahme an. Vorher stand so ein Wert im
    // Inspektor wie eine Nutzereingabe da; jetzt steht dabei, dass er keine ist.
    const edgeWithAssumption = { ...defaultEdge, data: { length: 3, lengthIsAssumption: true } };
    render(<EdgeInspector edge={edgeWithAssumption} onChangeLength={mockOnChangeLength} />);

    expect(screen.getByText(/Planungsannahme aus der Vorlage/i)).toBeInTheDocument();
  });

  it('schweigt über Annahmen, wenn der Wert vom Nutzer stammt', () => {
    const edgeWithOwnLength = { ...defaultEdge, data: { length: 3, lengthIsAssumption: false } };
    render(<EdgeInspector edge={edgeWithOwnLength} onChangeLength={mockOnChangeLength} />);

    expect(screen.queryByText(/Planungsannahme aus der Vorlage/i)).not.toBeInTheDocument();
  });

  it('renders correctly with provided length', () => {
    const edgeWithLength = { ...defaultEdge, data: { length: 5.5 } };
    render(<EdgeInspector edge={edgeWithLength} onChangeLength={mockOnChangeLength} />);

    const input = screen.getByLabelText(/Länge/i) as HTMLInputElement;
    expect(input.value).toBe('5.5');
  });

  it('calls onChangeLength when input value changes to a valid number', () => {
    render(<EdgeInspector edge={defaultEdge} onChangeLength={mockOnChangeLength} />);

    const input = screen.getByLabelText(/Länge/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '4.2' } });

    expect(mockOnChangeLength).toHaveBeenCalledTimes(1);
    expect(mockOnChangeLength).toHaveBeenCalledWith('edge-1', 4.2);
  });

  it('does not call onChangeLength when input value is invalid (NaN)', () => {
    render(<EdgeInspector edge={defaultEdge} onChangeLength={mockOnChangeLength} />);

    const input = screen.getByLabelText(/Länge/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '' } });

    expect(mockOnChangeLength).not.toHaveBeenCalled();
  });

  it('zeigt den Datenblatt-Prüfstrom I₂ und meldet Änderungen', () => {
    const onChangeFuseI2 = vi.fn();
    render(
      <EdgeInspector
        edge={{ ...defaultEdge, data: { fuseSize: 40, fuseType: 'midi', i2A: 54 } }}
        onChangeLength={mockOnChangeLength}
        onChangeFuseI2={onChangeFuseI2}
      />
    );

    const input = screen.getByLabelText(/Prüfstrom I₂/i) as HTMLInputElement;
    expect(input.value).toBe('54');

    fireEvent.change(input, { target: { value: '60' } });
    expect(onChangeFuseI2).toHaveBeenCalledWith('edge-1', 60);
  });

  it('leert den Prüfstrom, damit wieder die Produktnorm gilt', () => {
    const onChangeFuseI2 = vi.fn();
    render(
      <EdgeInspector
        edge={{ ...defaultEdge, data: { fuseSize: 40, fuseType: 'midi', i2A: 54 } }}
        onChangeLength={mockOnChangeLength}
        onChangeFuseI2={onChangeFuseI2}
      />
    );

    fireEvent.change(screen.getByLabelText(/Prüfstrom I₂/i), { target: { value: '' } });
    expect(onChangeFuseI2).toHaveBeenCalledWith('edge-1', 0);
  });
});

/**
 * V2-INTENT-002: Ohne diesen Schalter war die Absicht des Nutzers im Modell
 * vorhanden, aber unerreichbar — jede gezogene Leitung blieb Freiwild für
 * den nächsten Auto-Wire-Lauf.
 */
describe('V2-INTENT-002: Verbindlichkeit', () => {
  const edge = (data: CableEdgeData): Edge<CableEdgeData> => ({
    id: 'edge-1',
    source: 'node-1',
    target: 'node-2',
    data,
  });

  it('zeigt den Schalter nur, wenn der Aufrufer ihn bedienen kann', () => {
    render(<EdgeInspector edge={edge({})} onChangeLength={vi.fn()} />);
    expect(screen.queryByRole('radiogroup', { name: 'Verbindlichkeit' })).toBeNull();
  });

  it('eine selbst gezogene Leitung steht auf „Meine Entscheidung“', () => {
    render(
      <EdgeInspector edge={edge({ autoWired: false })} onChangeLength={vi.fn()} onChangeIntent={vi.fn()} />
    );
    expect(screen.getByTestId('edge-intent-user')).toHaveAttribute('aria-checked', 'true');
  });

  it('eine Auto-Kante steht auf „Automatik“', () => {
    render(
      <EdgeInspector edge={edge({ autoWired: true })} onChangeLength={vi.fn()} onChangeIntent={vi.fn()} />
    );
    expect(screen.getByTestId('edge-intent-auto')).toHaveAttribute('aria-checked', 'true');
  });

  it('die Sperre schlägt ein widersprüchliches Etikett (gleiche Ableitung wie AutoWire)', () => {
    render(
      <EdgeInspector
        edge={edge({ locked: true, intent: 'auto' })}
        onChangeLength={vi.fn()}
        onChangeIntent={vi.fn()}
      />
    );
    expect(screen.getByTestId('edge-intent-locked')).toHaveAttribute('aria-checked', 'true');
  });

  it('meldet die Wahl mit Kanten-ID weiter', () => {
    const onChangeIntent = vi.fn();
    render(<EdgeInspector edge={edge({})} onChangeLength={vi.fn()} onChangeIntent={onChangeIntent} />);
    fireEvent.click(screen.getByTestId('edge-intent-locked'));
    expect(onChangeIntent).toHaveBeenCalledWith('edge-1', 'locked');
  });

  it('unterstützt Roving-tabIndex und Pfeil-/Home-/End-Tasten in der Verbindlichkeits-Radiogroup', () => {
    const onChangeIntent = vi.fn();
    render(
      <EdgeInspector
        edge={edge({ autoWired: true })}
        onChangeLength={vi.fn()}
        onChangeIntent={onChangeIntent}
      />
    );

    const autoBtn = screen.getByTestId('edge-intent-auto');
    const userBtn = screen.getByTestId('edge-intent-user');
    const lockedBtn = screen.getByTestId('edge-intent-locked');

    expect(autoBtn).toHaveAttribute('tabindex', '0');
    expect(userBtn).toHaveAttribute('tabindex', '-1');
    expect(lockedBtn).toHaveAttribute('tabindex', '-1');

    autoBtn.focus();
    fireEvent.keyDown(autoBtn, { key: 'ArrowRight' });
    expect(userBtn).toHaveFocus();
    expect(onChangeIntent).toHaveBeenLastCalledWith('edge-1', 'user');

    fireEvent.keyDown(userBtn, { key: 'End' });
    expect(lockedBtn).toHaveFocus();
    expect(onChangeIntent).toHaveBeenLastCalledWith('edge-1', 'locked');

    fireEvent.keyDown(lockedBtn, { key: 'Home' });
    expect(autoBtn).toHaveFocus();
    expect(onChangeIntent).toHaveBeenLastCalledWith('edge-1', 'auto');
  });

  it('schützt im readOnly-Modus vor Änderungen bei Tastatur- und Klick-Interaktion', () => {
    const onChangeIntent = vi.fn();
    render(
      <EdgeInspector
        edge={edge({ autoWired: true })}
        onChangeLength={vi.fn()}
        onChangeIntent={onChangeIntent}
        readOnly
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Automatik & Routing/i }));
    const group = screen.getByRole('radiogroup', { name: 'Verbindlichkeit' });
    expect(group).toHaveAttribute('aria-readonly', 'true');

    const autoBtn = screen.getByTestId('edge-intent-auto');
    const userBtn = screen.getByTestId('edge-intent-user');
    expect(autoBtn).toHaveAttribute('tabindex', '0');
    expect(userBtn).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(autoBtn, { key: 'ArrowRight' });
    fireEvent.click(userBtn);
    expect(autoBtn).toHaveAttribute('aria-checked', 'true');
    expect(onChangeIntent).not.toHaveBeenCalled();
  });

  it('zeigt „Verlauf zurücksetzen“ sofort ohne Aufklappen von „Automatik & Routing“ und setzt auf Automatik zurück', () => {
    const onChangeIntent = vi.fn();
    const { rerender } = render(
      <EdgeInspector edge={edge({})} onChangeLength={vi.fn()} onChangeIntent={onChangeIntent} />
    );
    expect(screen.queryByTestId('edge-reset-route')).toBeNull();

    rerender(
      <EdgeInspector
        edge={edge({
          intent: 'locked',
          locked: true,
          lockedWaypoints: [
            { x: 100, y: 50 },
            { x: 100, y: 112 },
            { x: 300, y: 112 },
          ],
        })}
        onChangeLength={vi.fn()}
        onChangeIntent={onChangeIntent}
      />
    );
    const routingToggle = screen.getByRole('button', { name: /Automatik & Routing/i });
    expect(routingToggle).toHaveAttribute('aria-expanded', 'false');

    const resetButton = screen.getByTestId('edge-reset-route');
    expect(resetButton).toBeVisible();
    expect(resetButton).toHaveTextContent('Verlauf zurücksetzen');

    fireEvent.click(routingToggle);
    expect(routingToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByTestId('edge-reset-route')).toHaveLength(1);

    fireEvent.click(resetButton);
    expect(onChangeIntent).toHaveBeenCalledWith('edge-1', 'auto');
  });

  it('blendet „Verlauf zurücksetzen“ aus, wenn allowRouteReset false ist (z. B. Einlinienplan)', () => {
    render(
      <EdgeInspector
        edge={edge({
          intent: 'locked',
          locked: true,
          lockedWaypoints: [
            { x: 100, y: 50 },
            { x: 100, y: 112 },
          ],
        })}
        allowRouteReset={false}
        onChangeLength={vi.fn()}
        onChangeIntent={vi.fn()}
      />
    );
    expect(screen.queryByTestId('edge-reset-route')).toBeNull();
  });

  it('blendet „Verlauf zurücksetzen“ im readOnly-Modus aus', () => {
    render(
      <EdgeInspector
        edge={edge({
          intent: 'locked',
          locked: true,
          lockedWaypoints: [
            { x: 100, y: 50 },
            { x: 100, y: 112 },
          ],
        })}
        readOnly
        onChangeLength={vi.fn()}
        onChangeIntent={vi.fn()}
      />
    );
    expect(screen.queryByTestId('edge-reset-route')).toBeNull();
  });
});

describe('EdgeInspector — AC-Schutzorgan: Polzahl und FI-Typ', () => {
  const acEdge = (data: CableEdgeData): Edge<CableEdgeData> => ({
    id: 'edge-1',
    source: 'node-1',
    target: 'node-2',
    data,
  });

  it('meldet die gewählte Polzahl und behält die übrigen Descriptor-Felder', () => {
    const onChangeAcProtection = vi.fn();
    render(
      <EdgeInspector
        edge={acEdge({
          edgeDomain: 'AC_230V',
          fuseSize: 16,
          acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
        })}
        onChangeLength={vi.fn()}
        onChangeAcProtection={onChangeAcProtection}
      />
    );

    fireEvent.change(screen.getByLabelText(/Polzahl/i), { target: { value: '2' } });
    expect(onChangeAcProtection).toHaveBeenCalledWith(
      'edge-1',
      expect.objectContaining({ kind: 'mcb', characteristic: 'B', poles: 2 })
    );
  });

  it('weist im 230-V-Block in Klartext auf die Modellgrenzen hin', () => {
    render(
      <EdgeInspector
        edge={acEdge({
          edgeDomain: 'AC_230V',
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
        })}
        onChangeLength={vi.fn()}
        onChangeAcProtection={vi.fn()}
      />
    );
    const note = screen.getByTestId('edge-230v-scope-note');
    expect(note).toHaveTextContent('Modellgrenze (230 V)');
    expect(note).not.toHaveTextContent('NET-003');
    expect(note).toHaveTextContent('Rückspeiseschutz');
    expect(note).toHaveTextContent('qualifiziertes Personal');
    expect(document.body.textContent).not.toContain('RCD-004');
  });

  it('meldet den Fehlerstromtyp des RCBO und behält die übrigen Felder', () => {
    const onChangeAcProtection = vi.fn();
    render(
      <EdgeInspector
        edge={acEdge({
          edgeDomain: 'AC_230V',
          fuseSize: 16,
          acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
        })}
        onChangeLength={vi.fn()}
        onChangeAcProtection={onChangeAcProtection}
      />
    );

    fireEvent.change(screen.getByLabelText(/Fehlerstromtyp/i), { target: { value: 'B' } });
    expect(onChangeAcProtection).toHaveBeenCalledWith(
      'edge-1',
      expect.objectContaining({ kind: 'rcbo', residualType: 'B' })
    );
  });
});

/** P0-3: Verlegebedingungen sind im Inspektor auswählbar und erklärt. */
describe('EdgeInspector — Verlegebedingungen (P0-3)', () => {
  const edge: Edge<CableEdgeData> = {
    id: 'edge-cond',
    source: 'n1',
    target: 'n2',
    data: { crossSection: 10, edgeDomain: 'DC_12V' },
  };

  it('zeigt Referenzmodell, I_z und einen Wechsel auf Motorraum an', () => {
    const onChange = vi.fn();
    render(<EdgeInspector edge={edge} onChangeLength={vi.fn()} onChangeCableConditions={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /Verlegebedingungen/i }));

    expect(screen.getByText(/rechnerisch mit Referenzmodell bewertet/i)).toBeInTheDocument();
    expect(screen.getByText(/36,4 A/)).toBeInTheDocument(); // 52 A × 0,7 für 10 mm²
    const select = screen.getByLabelText(/Einbausituation/i);
    fireEvent.change(select, { target: { value: 'engine-bay' } });
    expect(onChange).toHaveBeenCalledWith('edge-cond', { installationCondition: 'engine-bay' });
  });

  it('nennt bei gewählter Bedingung die Annahmen und Datengrundlage', () => {
    const withEngine: Edge<CableEdgeData> = {
      ...edge,
      data: { ...edge.data, installationCondition: 'engine-bay' },
    };
    render(<EdgeInspector edge={withEngine} onChangeLength={vi.fn()} onChangeCableConditions={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Verlegebedingungen/i }));
    expect(screen.getByText(/mit Annahmen bewertet/i)).toBeInTheDocument();
    expect(screen.getByText(/IEC 60364-5-52/)).toBeInTheDocument();
    expect(screen.getByText(/26,0 A/)).toBeInTheDocument(); // 52 A × 0,5 bei 60 °C
  });
});

/**
 * AUD-003 — die Herkunft der Belastbarkeitstabelle muss sichtbar sein.
 *
 * „Referenzmodell bewertet" sagt nicht, WOHER die Tabelle kommt. Die verwendete
 * Tabelle ist eine Hausinstallationstabelle (DIN VDE 0298-4, Verlegeart B2),
 * keine geprüfte Fahrzeugleitungs-Tabelle nach ISO 6722 / FLRY. Ohne diesen
 * Hinweis wirkt die Zahl fahrzeugspezifisch, obwohl sie es nicht ist.
 *
 * Es wird KEIN Zahlenwert geändert — nur die Herkunft benannt. Der Escape-Hatch
 * `manufacturerIzA` bleibt der Weg zu einer belegten Auslegung; bei gesetztem
 * Datenblattwert ist der Tabellenhinweis gegenstandslos und entfällt.
 */
describe('AUD-003 — Herkunft der Belastbarkeitstabelle', () => {
  const edge: Edge<CableEdgeData> = {
    id: 'edge-basis',
    source: 'n1',
    target: 'n2',
    data: { crossSection: 10, edgeDomain: 'DC_12V' },
  };

  it('nennt Hausinstallation und die fehlende Fahrzeugnorm bei Tabellenrechnung', () => {
    render(<EdgeInspector edge={edge} onChangeLength={vi.fn()} onChangeCableConditions={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Verlegebedingungen/i }));

    const basis = screen.getByTestId('cable-ampacity-basis');
    expect(basis.textContent).toMatch(/DIN VDE 0298-4/);
    expect(basis.textContent).toMatch(/ISO 6722/);
    expect(basis.textContent).toMatch(/Hausinstallation/);
  });

  it('nennt die Tabellengrenze auch bei gewählter Einbausituation', () => {
    const withEngine: Edge<CableEdgeData> = {
      ...edge,
      data: { ...edge.data, installationCondition: 'engine-bay' },
    };
    render(<EdgeInspector edge={withEngine} onChangeLength={vi.fn()} onChangeCableConditions={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Verlegebedingungen/i }));
    expect(screen.getByTestId('cable-ampacity-basis').textContent).toMatch(/ISO 6722/);
  });

  it('entfällt bei hinterlegter Herstellerangabe — dann gilt nicht die Tabelle', () => {
    const withDatasheet: Edge<CableEdgeData> = {
      ...edge,
      data: { ...edge.data, installationCondition: 'datasheet', manufacturerIzA: 70 },
    };
    render(<EdgeInspector edge={withDatasheet} onChangeLength={vi.fn()} onChangeCableConditions={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Verlegebedingungen/i }));
    expect(screen.getByText(/Herstellerangabe hinterlegt/i)).toBeInTheDocument();
    expect(screen.queryByTestId('cable-ampacity-basis')).not.toBeInTheDocument();
  });
});

describe('EdgeInspector — Verbindlichkeit Umbruch & Touch-Ziel', () => {
  const edge: Edge<CableEdgeData> = {
    id: 'edge-intent',
    source: 'n1',
    target: 'n2',
    data: { crossSection: 10, edgeDomain: 'DC_12V', intent: 'user' },
  };

  it('hält alle Verbindlichkeit-Buttons mit min-w-0, Zeilenumbruch und min-h-11 im Rahmen', () => {
    render(<EdgeInspector edge={edge} onChangeLength={vi.fn()} onChangeIntent={vi.fn()} />);
    for (const testId of ['edge-intent-auto', 'edge-intent-user', 'edge-intent-locked']) {
      const btn = screen.getByTestId(testId);
      expect(btn).toHaveClass('min-w-0', 'min-h-11', 'break-words');
    }
  });
});

describe('EdgeInspector — Geschichtete Sektionen, Kurzhinweise und Klartext', () => {
  const dcEdge: Edge<CableEdgeData> = {
    id: 'edge-layered',
    source: 'n1',
    target: 'n2',
    data: {
      length: 1.5,
      crossSection: 16,
      fuseSize: 30,
      edgeDomain: 'DC_12V',
      locked: true,
      fuseType: 'midi',
      installationCondition: 'engine-bay',
    },
  };

  it('öffnet standardmäßig nur Basisdaten und zeigt Kurzhinweise an eingeklappten Fachsektionen', () => {
    render(
      <EdgeInspector
        edge={dcEdge}
        onChangeLength={vi.fn()}
        onChangeFuseSize={vi.fn()}
        onChangeIntent={vi.fn()}
        onChangeFuseOffset={vi.fn()}
        onChangeFuseType={vi.fn()}
        onChangeFuseI2={vi.fn()}
        onChangeCableConditions={vi.fn()}
      />
    );

    expect(screen.getByRole('button', { name: /Basisdaten/i })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText(/Länge \(m\)/i)).toBeVisible();
    expect(screen.getByLabelText(/Sicherung \(A\)/i)).toBeVisible();

    const routingToggle = screen.getByRole('button', { name: /Automatik & Routing/i });
    const protectionToggle = screen.getByRole('button', { name: /Schutz & Normdaten/i });
    const conditionsToggle = screen.getByRole('button', { name: /Verlegebedingungen/i });

    expect(routingToggle).toHaveAttribute('aria-expanded', 'false');
    expect(protectionToggle).toHaveAttribute('aria-expanded', 'false');
    expect(conditionsToggle).toHaveAttribute('aria-expanded', 'false');

    expect(routingToggle).toHaveTextContent('Fixiert');
    expect(protectionToggle).toHaveTextContent('MIDI');
    expect(conditionsToggle).toHaveTextContent(/Motorraum/i);

    expect(screen.getByLabelText(/Sicherungs-Bauform/i)).not.toBeVisible();
    fireEvent.click(protectionToggle);
    expect(screen.getByLabelText(/Sicherungs-Bauform/i)).toBeVisible();

    expect(document.body.textContent).not.toContain('docs/KABEL-VERLEGEBEDINGUNGEN.md');
    expect(document.body.textContent).not.toContain('RCD-004');
    expect(document.body.textContent).not.toContain('NET-003');
  });

  it('zeigt auf 230-V-Kabeln Bemessungsstrom In (A) in Basisdaten und Schutzorgan eingeklappt', () => {
    render(
      <EdgeInspector
        edge={{
          id: 'edge-ac',
          source: 'n1',
          target: 'n2',
          data: {
            length: 2,
            crossSection: 2.5,
            fuseSize: 16,
            edgeDomain: 'AC_230V',
            acProtection: { kind: 'rcbo', characteristic: 'B', breakingCapacityKA: 6 },
          },
        }}
        onChangeLength={vi.fn()}
        onChangeFuseSize={vi.fn()}
        onChangeAcProtection={vi.fn()}
      />
    );

    expect(screen.getByLabelText(/Bemessungsstrom In \(A\)/i)).toBeVisible();
    const protectionToggle = screen.getByRole('button', { name: /Schutz & Normdaten/i });
    expect(protectionToggle).toHaveAttribute('aria-expanded', 'false');
    expect(protectionToggle).toHaveTextContent('FI/LS B');
    expect(screen.getByLabelText(/Polzahl/i)).not.toBeVisible();
  });
});

describe('UX-009: Anschlüsse im EdgeInspector umhängen', () => {
  const dcNodes = [
    {
      id: 'bus-a',
      type: 'busbar' as const,
      position: { x: 0, y: 0 },
      data: { label: 'Schiene A', role: 'plus' as const },
    },
    {
      id: 'bus-b',
      type: 'busbar' as const,
      position: { x: 0, y: 120 },
      data: { label: 'Schiene B', role: 'plus' as const },
    },
    {
      id: 'cons-1',
      type: 'consumer' as const,
      position: { x: 240, y: 0 },
      data: { label: 'Kühlschrank', watts: 60 },
    },
    {
      id: 'ac-1',
      type: 'consumer230v' as const,
      position: { x: 240, y: 200 },
      data: { label: 'Steckdose 230 V', watts: 500 },
    },
  ];

  it('lists only compatible source/target terminals and calls onReconnectEdge on change', () => {
    const onReconnectEdge = vi.fn().mockReturnValue({ status: 'reconnected', unlockedRoute: false });
    const edge: Edge<CableEdgeData> = {
      id: 'e-1',
      source: 'bus-a',
      target: 'cons-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 3.5, crossSection: 2.5, fuseSize: 15, edgeDomain: 'DC_12V' },
    };

    render(
      <EdgeInspector
        edge={edge}
        nodes={dcNodes}
        edges={[edge]}
        onChangeLength={vi.fn()}
        onReconnectEdge={onReconnectEdge}
      />
    );

    const endpointsToggle = screen.getByRole('button', { name: /Anschlüsse/i });
    expect(endpointsToggle).toHaveAttribute('aria-expanded', 'false');
    expect(endpointsToggle).toHaveTextContent('Schiene A → Kühlschrank');
    fireEvent.click(endpointsToggle);
    expect(endpointsToggle).toHaveAttribute('aria-expanded', 'true');

    const sourceSelect = screen.getByTestId('edge-source-endpoint') as HTMLSelectElement;
    const targetSelect = screen.getByTestId('edge-target-endpoint') as HTMLSelectElement;

    const sourceLabels = Array.from(sourceSelect.options).map((o) => o.textContent);
    const targetLabels = Array.from(targetSelect.options).map((o) => o.textContent);

    expect(sourceLabels).toContain('Schiene A — Plus (+)');
    expect(sourceLabels).toContain('Schiene B — Plus (+)');
    // 230V consumer must not appear as a valid DC target
    expect(targetLabels.some((l) => l?.includes('Steckdose 230 V'))).toBe(false);

    const busBOption = Array.from(sourceSelect.options).find((o) => o.textContent?.includes('Schiene B'));
    expect(busBOption).toBeDefined();
    fireEvent.change(sourceSelect, { target: { value: busBOption!.value } });

    expect(onReconnectEdge).toHaveBeenCalledWith('e-1', {
      source: 'bus-b',
      sourceHandle: 'plus',
      target: 'cons-1',
      targetHandle: 'plus',
    });
  });

  it('dispatches a route-lock release feedback message when a locked cable is reconnected', () => {
    const onReconnectEdge = vi.fn().mockReturnValue({ status: 'reconnected', unlockedRoute: true });
    const feedbackSpy = vi.fn();
    window.addEventListener('planner-action-feedback', feedbackSpy);

    const edge: Edge<CableEdgeData> = {
      id: 'e-locked',
      source: 'bus-a',
      target: 'cons-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { locked: true, intent: 'locked', edgeDomain: 'DC_12V' },
    };

    try {
      render(
        <EdgeInspector
          edge={edge}
          nodes={dcNodes}
          edges={[edge]}
          onChangeLength={vi.fn()}
          onReconnectEdge={onReconnectEdge}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /Anschlüsse/i }));

      const sourceSelect = screen.getByTestId('edge-source-endpoint') as HTMLSelectElement;
      const busBOption = Array.from(sourceSelect.options).find((o) => o.textContent?.includes('Schiene B'));
      fireEvent.change(sourceSelect, { target: { value: busBOption!.value } });

      expect(feedbackSpy).toHaveBeenCalledTimes(1);
      const event = feedbackSpy.mock.calls[0]?.[0] as CustomEvent<{ message: string }>;
      expect(event.detail.message).toMatch(/Fixierung wurde gelöst/i);
    } finally {
      window.removeEventListener('planner-action-feedback', feedbackSpy);
    }
  });

  it('rendert Basisdaten zuerst offen und klappt Anschlüsse sowie Kabelverlauf standardmäßig mit Zusammenfassung ein', () => {
    act(() => {
      publishCableRoutes(
        new Map([
          [
            'e-order',
            {
              path: 'M 176 320 L 176 368 L 496 368',
              waypoints: [
                { x: 176, y: 320 },
                { x: 176, y: 368 },
                { x: 496, y: 368 },
              ],
              labelX: 336,
              labelY: 368,
              offsetX: 0,
              offsetY: 0,
              length: 368,
              bends: 1,
              crossings: 0,
              usedSearch: 'astar',
            },
          ],
        ])
      );
    });

    const edge: Edge<CableEdgeData> = {
      id: 'e-order',
      source: 'bus-a',
      target: 'cons-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 3.5, crossSection: 2.5, fuseSize: 15, edgeDomain: 'DC_12V' },
    };

    try {
      const { container } = render(
        <EdgeInspector
          edge={edge}
          nodes={dcNodes}
          edges={[edge]}
          onChangeLength={vi.fn()}
          onChangeFuseSize={vi.fn()}
          onChangeFuseOffset={vi.fn()}
          onChangeIntent={vi.fn()}
          onChangeLockedWaypoints={vi.fn()}
          onChangeCableConditions={vi.fn()}
          onReconnectEdge={vi.fn()}
        />
      );

      const sections = Array.from(container.querySelectorAll('section.de-inspector__group'));
      const titles = sections.map((section) => section.getAttribute('data-testid'));
      expect(titles.slice(0, 3)).toEqual([
        'inspector-section-basisdaten',
        'inspector-section-anschl-sse',
        'inspector-section-kabelverlauf',
      ]);

      const openSections = sections.filter((section) => section.getAttribute('data-open') === 'true');
      expect(openSections).toHaveLength(1);
      expect(openSections[0]?.getAttribute('data-testid')).toBe('inspector-section-basisdaten');

      const endpointsToggle = screen.getByRole('button', { name: /Anschlüsse/i });
      expect(endpointsToggle).toHaveAttribute('aria-expanded', 'false');
      expect(endpointsToggle).toHaveTextContent('Schiene A → Kühlschrank');
      expect(screen.getByTestId('edge-target-endpoint')).not.toBeVisible();

      const routeToggle = screen.getByRole('button', { name: /Kabelverlauf/i });
      expect(routeToggle).toHaveAttribute('aria-expanded', 'false');
      expect(routeToggle).toHaveTextContent('2 Segmente');
    } finally {
      act(() => {
        clearCableRoutes();
      });
    }
  });

  it('öffnet Anschlüsse automatisch bei endpointsOpenRequest und setzt den Zustand bei Kantenwechsel zurück', () => {
    const edgeA: Edge<CableEdgeData> = {
      id: 'e-a',
      source: 'bus-a',
      target: 'cons-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 2, crossSection: 2.5, fuseSize: 15, edgeDomain: 'DC_12V' },
    };
    const edgeB: Edge<CableEdgeData> = {
      id: 'e-b',
      source: 'bus-b',
      target: 'cons-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 3, crossSection: 2.5, fuseSize: 15, edgeDomain: 'DC_12V' },
    };
    const onConsume = vi.fn();

    const { rerender } = render(
      <EdgeInspector
        edge={edgeA}
        nodes={dcNodes}
        edges={[edgeA, edgeB]}
        onChangeLength={vi.fn()}
        onReconnectEdge={vi.fn()}
        endpointsOpenRequest={{ edgeId: 'e-a', nonce: 1 }}
        onConsumeEndpointsOpenRequest={onConsume}
      />
    );

    const endpointsToggle = screen.getByRole('button', { name: /Anschlüsse/i });
    expect(endpointsToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('edge-target-endpoint')).toBeVisible();
    expect(onConsume).toHaveBeenCalledWith(1);

    // Nach dem Wechsel auf eine andere Kante ohne aktive Anfrage klappt Anschlüsse wieder ein.
    rerender(
      <EdgeInspector
        edge={edgeB}
        nodes={dcNodes}
        edges={[edgeA, edgeB]}
        onChangeLength={vi.fn()}
        onReconnectEdge={vi.fn()}
        endpointsOpenRequest={null}
        onConsumeEndpointsOpenRequest={onConsume}
      />
    );
    expect(screen.getByRole('button', { name: /Anschlüsse/i })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('edge-target-endpoint')).not.toBeVisible();

    // Ein erneutes Event mit neuer Nonce öffnet Anschlüsse für edgeB wieder.
    rerender(
      <EdgeInspector
        edge={edgeB}
        nodes={dcNodes}
        edges={[edgeA, edgeB]}
        onChangeLength={vi.fn()}
        onReconnectEdge={vi.fn()}
        endpointsOpenRequest={{ edgeId: 'e-b', nonce: 2 }}
        onConsumeEndpointsOpenRequest={onConsume}
      />
    );
    expect(screen.getByRole('button', { name: /Anschlüsse/i })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('edge-target-endpoint')).toBeVisible();
  });

  it('öffnet Anschlüsse im Standalone-Betrieb bei direktem planner-open-edge-endpoints Window-Event', () => {
    const edge: Edge<CableEdgeData> = {
      id: 'e-standalone',
      source: 'bus-a',
      target: 'cons-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
      data: { length: 2, crossSection: 2.5, fuseSize: 15, edgeDomain: 'DC_12V' },
    };

    render(
      <EdgeInspector
        edge={edge}
        nodes={dcNodes}
        edges={[edge]}
        onChangeLength={vi.fn()}
        onReconnectEdge={vi.fn()}
      />
    );

    const endpointsToggle = screen.getByRole('button', { name: /Anschlüsse/i });
    expect(endpointsToggle).toHaveAttribute('aria-expanded', 'false');

    // Event für eine andere Kante bleibt ohne Wirkung.
    act(() => {
      window.dispatchEvent(
        new CustomEvent('planner-open-edge-endpoints', { detail: { edgeId: 'other-edge' } })
      );
    });
    expect(endpointsToggle).toHaveAttribute('aria-expanded', 'false');

    // Event für die aktive Kante öffnet Anschlüsse.
    act(() => {
      window.dispatchEvent(
        new CustomEvent('planner-open-edge-endpoints', { detail: { edgeId: 'e-standalone' } })
      );
    });
    expect(endpointsToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('edge-target-endpoint')).toBeVisible();
  });
});

describe('EdgeInspector — DC-Spannungsfestigkeit der Sicherungs-Bauform', () => {
  const dcEdge48V = (extra: Partial<CableEdgeData> = {}): Edge<CableEdgeData> => ({
    id: 'edge-48v',
    source: 'b4',
    target: 'bus1',
    data: {
      length: 1.5,
      crossSection: 25,
      fuseSize: 100,
      edgeDomain: 'DC_12V',
      fuseType: 'anl',
      ...extra,
    },
  });

  it('zeigt DC-Spannungsgrenzen (inkl. MRBF 48-V-Band) und warnt bei 32-V-Sicherung auf 51,2 V', () => {
    render(
      <EdgeInspector
        edge={dcEdge48V({ fuseType: 'anl' })}
        systemVoltage={51.2}
        onChangeLength={vi.fn()}
        onChangeFuseType={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Schutz & Normdaten/i }));
    const select = screen.getByLabelText(/Sicherungs-Bauform/i) as HTMLSelectElement;
    const optionTexts = Array.from(select.options).map((o) => o.text);

    expect(optionTexts.find((t) => t.includes('ANL'))).toContain('bis 32 V DC');
    expect(optionTexts.find((t) => t.includes('ANL'))).toContain('nicht für 51,2 V geeignet');
    expect(optionTexts.find((t) => t.includes('MRBF'))).toContain('bis 58 V DC');
    expect(optionTexts.find((t) => t.includes('MRBF'))).toContain('2 kA @ 48 V');
    expect(optionTexts.find((t) => t.includes('MRBF'))).not.toContain('nicht für');
    expect(optionTexts.find((t) => t.includes('Class T'))).toContain('bis 160 V DC');
    expect(optionTexts.find((t) => t.includes('Class T'))).not.toContain('nicht für');

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('32 V DC');
    expect(alert.textContent).toContain('51,2 V');
    expect(alert.textContent).toMatch(/MRBF|Class T/);
  });

  it('zeigt keine Spannungswarnung bei MRBF/Class T oder expliziter Datenblatt-Spannung ≥ 51,2 V', () => {
    const { rerender } = render(
      <EdgeInspector
        edge={dcEdge48V({ fuseType: 'classT' })}
        systemVoltage={51.2}
        onChangeLength={vi.fn()}
        onChangeFuseType={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Schutz & Normdaten/i }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    rerender(
      <EdgeInspector
        edge={dcEdge48V({ fuseType: 'mega', fuseMaxVoltageV: 70 })}
        systemVoltage={51.2}
        onChangeLength={vi.fn()}
        onChangeFuseType={vi.fn()}
      />
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('EdgeInspector — Schreibschutz-Modus (readOnly)', () => {
  const dcEdge: Edge<CableEdgeData> = {
    id: 'edge-ro-dc',
    source: 'bat-1',
    target: 'bus-1',
    data: {
      length: 2.5,
      crossSection: 16,
      fuseSize: 60,
      fuseOffset: 0.15,
      fuseType: 'midi',
      i2A: 96,
      edgeDomain: 'DC_12V',
      locked: true,
      installationCondition: 'engine-bay',
    },
  };

  const acEdge: Edge<CableEdgeData> = {
    id: 'edge-ro-ac',
    source: 'shore-1',
    target: 'c230-1',
    data: {
      length: 4,
      crossSection: 2.5,
      fuseSize: 16,
      edgeDomain: 'AC_230V',
      acProtection: {
        kind: 'rcbo',
        characteristic: 'B',
        breakingCapacityKA: 6,
        poles: 2,
        residualType: 'A',
      },
    },
  };

  it('zeigt auf DC-Kabeln im readOnly-Modus über Inspector alle Sektionen aufklappbar und gesperrt', () => {
    const callbacks = {
      onChangeLength: vi.fn(),
      onChangeFuseSize: vi.fn(),
      onChangeFuseOffset: vi.fn(),
      onChangeFuseType: vi.fn(),
      onChangeCableConditions: vi.fn(),
      onChangeFuseI2: vi.fn(),
      onChangeAcProtection: vi.fn(),
      onChangeIntent: vi.fn(),
      onDelete: vi.fn(),
    };

    render(<Inspector selectedEdge={dcEdge} readOnly {...callbacks} />);

    expect(screen.getByTestId('inspector-readonly-badge')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Löschen/i })).not.toBeInTheDocument();

    const lengthInput = screen.getByLabelText(/Länge \(m\)/i) as HTMLInputElement;
    const fuseInput = screen.getByLabelText(/Sicherung \(A\)/i) as HTMLInputElement;
    expect(lengthInput).toBeVisible();
    expect(lengthInput.value).toBe('2.5');
    expect(lengthInput).toBeDisabled();
    expect(fuseInput).toBeVisible();
    expect(fuseInput.value).toBe('60');
    expect(fuseInput).toBeDisabled();

    const routingToggle = screen.getByRole('button', { name: /Automatik & Routing/i });
    const protectionToggle = screen.getByRole('button', { name: /Schutz & Normdaten/i });
    const conditionsToggle = screen.getByRole('button', { name: /Verlegebedingungen/i });
    const calcToggle = screen.getByRole('button', { name: /^Berechnung$/i });

    expect(routingToggle).toBeEnabled();
    expect(protectionToggle).toBeEnabled();
    expect(conditionsToggle).toBeEnabled();
    expect(calcToggle).toBeEnabled();

    fireEvent.click(routingToggle);
    expect(routingToggle).toHaveAttribute('aria-expanded', 'true');
    const lockedRadio = screen.getByTestId('edge-intent-locked');
    expect(lockedRadio).toHaveAttribute('aria-checked', 'true');
    expect(lockedRadio).toBeDisabled();
    fireEvent.click(screen.getByTestId('edge-intent-auto'));

    fireEvent.click(protectionToggle);
    expect(protectionToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText(/Abstand Sicherung/i)).toBeDisabled();
    expect(screen.getByLabelText(/Sicherungs-Bauform/i)).toBeDisabled();
    expect(screen.getByLabelText(/Prüfstrom I₂/i)).toBeDisabled();

    fireEvent.click(conditionsToggle);
    expect(conditionsToggle).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.queryByText(/Verlegebedingungen sind in dieser Ansicht nicht editierbar/i)
    ).not.toBeInTheDocument();
    const conditionSelect = screen.getByLabelText(/Einbausituation/i) as HTMLSelectElement;
    expect(conditionSelect).toBeDisabled();
    expect(conditionSelect.value).toBe('engine-bay');
    expect(screen.getByText(/Zulässige Strombelastbarkeit für 16 mm²/i)).toBeVisible();
    expect(screen.getByText(/größte zulässige Sicherung/i)).toBeVisible();
    expect(screen.getByText('Rechenweg und Datengrundlage')).toBeVisible();

    fireEvent.click(calcToggle);
    expect(calcToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/Der Kabelquerschnitt wird automatisch/i)).toBeVisible();

    // Versuch einer Änderung darf keinen Callback auslösen
    fireEvent.change(lengthInput, { target: { value: '9' } });
    fireEvent.change(fuseInput, { target: { value: '80' } });
    fireEvent.change(conditionSelect, { target: { value: 'reference' } });

    expect(callbacks.onChangeLength).not.toHaveBeenCalled();
    expect(callbacks.onChangeFuseSize).not.toHaveBeenCalled();
    expect(callbacks.onChangeFuseOffset).not.toHaveBeenCalled();
    expect(callbacks.onChangeFuseType).not.toHaveBeenCalled();
    expect(callbacks.onChangeCableConditions).not.toHaveBeenCalled();
    expect(callbacks.onChangeFuseI2).not.toHaveBeenCalled();
    expect(callbacks.onChangeIntent).not.toHaveBeenCalled();
    expect(callbacks.onDelete).not.toHaveBeenCalled();
  });

  it('zeigt auf 230-V-Kabeln im readOnly-Modus Bemessungsstrom In, Schutzorgan, Mehrleiter und Abschaltbewertung', () => {
    const onChangeFuseSize = vi.fn();
    const onChangeAcProtection = vi.fn();

    render(
      <EdgeInspector
        edge={acEdge}
        readOnly
        onChangeLength={vi.fn()}
        onChangeFuseSize={onChangeFuseSize}
        onChangeAcProtection={onChangeAcProtection}
      />
    );

    const acFuseInput = screen.getByLabelText(/Bemessungsstrom In \(A\)/i) as HTMLInputElement;
    expect(acFuseInput).toBeVisible();
    expect(acFuseInput.value).toBe('16');
    expect(acFuseInput).toBeDisabled();

    const protectionToggle = screen.getByRole('button', { name: /Schutz & Normdaten/i });
    expect(protectionToggle).toBeEnabled();
    fireEvent.click(protectionToggle);
    expect(protectionToggle).toHaveAttribute('aria-expanded', 'true');

    expect(screen.getByText('Schutzorgan (230 V)')).toBeVisible();
    expect(screen.getByLabelText(/^Bauform$/i)).toBeDisabled();
    expect(screen.getByLabelText(/Charakteristik/i)).toBeDisabled();
    expect(screen.getByLabelText(/Abschaltvermögen Icn/i)).toBeDisabled();
    expect(screen.getByLabelText(/Polzahl/i)).toBeDisabled();
    expect(screen.getByLabelText(/Fehlerstromtyp/i)).toBeDisabled();
    expect(screen.getByText(/Mehrleiter:/i)).toBeVisible();
    expect(screen.getByText(/3G2\.5|3G2,5/i)).toBeVisible();
    expect(screen.getByTestId('edge-230v-scope-note')).toBeVisible();

    fireEvent.change(acFuseInput, { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText(/Polzahl/i), { target: { value: '1' } });
    expect(onChangeFuseSize).not.toHaveBeenCalled();
    expect(onChangeAcProtection).not.toHaveBeenCalled();
  });
});

describe('Single-line bundled cable indicator and delete label', () => {
  const dcEdge: Edge<CableEdgeData> = {
    id: 'e-inv-plus',
    source: 'bus-plus',
    target: 'inv-1',
    data: { edgeDomain: 'DC_12V', length: 2.5, crossSection: 35, fuseSize: 150 },
  };

  it('shows bundled conductor notice in EdgeInspector when bundledConductorCount > 1 and hides it for unbundled edges', () => {
    const { rerender } = render(<EdgeInspector edge={dcEdge} onChangeLength={vi.fn()} />);
    expect(screen.queryByTestId('edge-single-line-bundle-notice')).not.toBeInTheDocument();

    rerender(<EdgeInspector edge={dcEdge} bundledConductorCount={2} onChangeLength={vi.fn()} />);
    const notice = screen.getByTestId('edge-single-line-bundle-notice');
    expect(notice).toBeVisible();
    expect(notice).toHaveTextContent('Gebündelte Leitung · 2 Leiter (Plus + Minus)');
    expect(notice).toHaveTextContent(
      'Länge, Querschnitt und Verlegebedingungen gelten für alle Leiter im Bündel. Sicherungsdaten gelten für den Plusleiter.'
    );
  });

  it('shows AC sync scope notice when an AC bundled cable is edited in single-line view', () => {
    const acEdge: Edge<CableEdgeData> = {
      id: 'e-ac-l',
      source: 'inv-1',
      target: 'sock-1',
      data: { edgeDomain: 'AC_230V', length: 3, crossSection: 2.5, fuseSize: 16 },
    };
    render(<EdgeInspector edge={acEdge} bundledConductorCount={3} onChangeLength={vi.fn()} />);
    const notice = screen.getByTestId('edge-single-line-bundle-notice');
    expect(notice).toHaveTextContent('Gebündelte Leitung · 3 Leiter (L/N/PE)');
    expect(notice).toHaveTextContent(
      'Länge, Querschnitt, Verlegebedingungen und AC-Schutzorgan gelten für alle Leiter im Bündel.'
    );
  });

  it('renders bundle delete button label in Inspector when bundledConductorCount > 1', () => {
    render(
      <Inspector
        selectedEdge={dcEdge}
        bundledConductorCount={2}
        onChangeLength={vi.fn()}
        onDelete={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { name: /Bündel löschen \(2 Leiter\)/i })).toBeInTheDocument();
  });
});

describe('Inspector -> EdgeInspector — DC voltage island fuse checks', () => {
  it('evaluates e-starter-dcdc against 12V and e-batt-plus against 51.2V in TEMPLATE_AUTARK_48V', () => {
    const nodes = TEMPLATE_AUTARK_48V.nodes as PlannerFlowNode[];
    const baseEdges = TEMPLATE_AUTARK_48V.edges as Edge<CableEdgeData>[];
    const starterEdgeBase = baseEdges.find((e) => e.id === 'e-starter-dcdc');
    const houseEdgeBase = baseEdges.find((e) => e.id === 'e-batt-plus');
    expect(starterEdgeBase).toBeDefined();
    expect(houseEdgeBase).toBeDefined();
    if (!starterEdgeBase || !houseEdgeBase) return;

    const starterEdgeWithMidi: Edge<CableEdgeData> = {
      ...starterEdgeBase,
      data: { ...starterEdgeBase.data, fuseType: 'midi' },
    };
    const houseEdgeWithAnl: Edge<CableEdgeData> = {
      ...houseEdgeBase,
      data: { ...houseEdgeBase.data, fuseType: 'anl' },
    };
    const edges = baseEdges.map((edge) =>
      edge.id === 'e-starter-dcdc' ? starterEdgeWithMidi : edge.id === 'e-batt-plus' ? houseEdgeWithAnl : edge
    );

    const { rerender } = render(
      <Inspector
        selectedEdge={starterEdgeWithMidi}
        nodes={nodes}
        edges={edges}
        onChangeLength={vi.fn()}
        onChangeFuseType={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Schutz & Normdaten/i }));
    const starterSelect = screen.getByLabelText(/Sicherungs-Bauform/i) as HTMLSelectElement;
    const starterOptions = Array.from(starterSelect.options).map((o) => o.text);
    expect(starterOptions.find((t) => t.includes('MIDI'))).not.toContain('nicht für');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    rerender(
      <Inspector
        selectedEdge={houseEdgeWithAnl}
        nodes={nodes}
        edges={edges}
        onChangeLength={vi.fn()}
        onChangeFuseType={vi.fn()}
      />
    );
    const houseSelect = screen.getByLabelText(/Sicherungs-Bauform/i) as HTMLSelectElement;
    const houseOptions = Array.from(houseSelect.options).map((o) => o.text);
    expect(houseOptions.find((t) => t.includes('ANL'))).toContain('nicht für 51,2 V geeignet');
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/51,2 V/i);
    expect(alert).toHaveTextContent(/Lichtbogengefahr/i);
  });

  it('triggers red arc-flash alert for a 32V fuse on a 48V secondary island inside a 12V plan', () => {
    const nodes: PlannerFlowNode[] = [
      {
        id: 'bat-12',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: '12V Aufbau',
          role: 'house',
          nominalVoltage: 12.8,
          capacity: 200,
          chemistry: 'LiFePO4',
        },
      },
      {
        id: 'dcdc-48',
        type: 'dcdcCharger',
        position: { x: 200, y: 0 },
        data: { label: 'DC-DC 12/48', amps: 15 },
      },
      {
        id: 'bat-48-sec',
        type: 'battery',
        position: { x: 400, y: 0 },
        data: {
          label: '48V Sekundär',
          role: 'starter',
          nominalVoltage: 51.2,
          capacity: 50,
          chemistry: 'LiFePO4',
        },
      },
      {
        id: 'bus-48',
        type: 'busbar',
        position: { x: 600, y: 0 },
        data: { label: '48V Busbar' },
      },
    ];
    const edge48: Edge<CableEdgeData> = {
      id: 'e-48-bus',
      source: 'bat-48-sec',
      sourceHandle: 'plus',
      target: 'bus-48',
      targetHandle: 'plus',
      data: { edgeDomain: 'DC_12V', length: 1, crossSection: 25, fuseSize: 80, fuseType: 'anl' },
    };
    const edges: Edge<CableEdgeData>[] = [
      {
        id: 'e-12-dcdc',
        source: 'bat-12',
        sourceHandle: 'plus',
        target: 'dcdc-48',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
      {
        id: 'e-dcdc-48',
        source: 'dcdc-48',
        sourceHandle: 'plus',
        target: 'bat-48-sec',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V' },
      },
      edge48,
    ];

    render(
      <Inspector
        selectedEdge={edge48}
        nodes={nodes}
        edges={edges}
        onChangeLength={vi.fn()}
        onChangeFuseType={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Schutz & Normdaten/i }));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/51,2 V/i);
    expect(alert).toHaveTextContent(/Lichtbogengefahr/i);
  });

  it('suppresses guessed arc-flash alerts when the selected edge belongs to a conflicted island', () => {
    const nodes: PlannerFlowNode[] = [
      {
        id: 'bat-12',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: '12V', nominalVoltage: 12.8, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'bat-48',
        type: 'battery',
        position: { x: 0, y: 120 },
        data: { label: '48V', nominalVoltage: 51.2, capacity: 100, chemistry: 'LiFePO4' },
      },
      {
        id: 'bus-conflict',
        type: 'busbar',
        position: { x: 200, y: 60 },
        data: { label: 'Busbar' },
      },
    ];
    const conflictEdge: Edge<CableEdgeData> = {
      id: 'e-conflict-1',
      source: 'bat-12',
      sourceHandle: 'plus',
      target: 'bus-conflict',
      targetHandle: 'plus',
      data: { edgeDomain: 'DC_12V', length: 1, crossSection: 16, fuseSize: 60, fuseType: 'midi' },
    };
    const edges: Edge<CableEdgeData>[] = [
      conflictEdge,
      {
        id: 'e-conflict-2',
        source: 'bat-48',
        sourceHandle: 'plus',
        target: 'bus-conflict',
        targetHandle: 'plus',
        data: { edgeDomain: 'DC_12V', length: 1, crossSection: 16 },
      },
    ];

    render(
      <Inspector
        selectedEdge={conflictEdge}
        nodes={nodes}
        edges={edges}
        onChangeLength={vi.fn()}
        onChangeFuseType={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Schutz & Normdaten/i }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('EdgeInspector — WCAG 2.5.7 Einzelzeiger-Verschiebung für Kabelsegmente', () => {
  const uWaypoints = [
    { x: 176, y: 320 },
    { x: 176, y: 368 },
    { x: 496, y: 368 },
    { x: 496, y: 320 },
  ];

  const baseEdge: Edge<CableEdgeData> = {
    id: 'edge-nudge',
    source: 'node-1',
    target: 'node-2',
    data: { length: 2, crossSection: 6, edgeDomain: 'DC_12V' },
  };

  const publishURoute = () => {
    act(() => {
      publishCableRoutes(
        new Map([
          [
            'edge-nudge',
            {
              path: 'M 176 320 L 176 368 L 496 368 L 496 320',
              waypoints: uWaypoints,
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
  };

  afterEach(() => {
    act(() => {
      clearCableRoutes();
    });
  });

  it('rendert 44×44-px-Schaltflächen je Segment und verschiebt Segmente per Klick um 16 px', () => {
    publishURoute();
    const onChangeLockedWaypoints = vi.fn();

    render(
      <EdgeInspector
        edge={baseEdge}
        onChangeLength={vi.fn()}
        onChangeIntent={vi.fn()}
        onChangeLockedWaypoints={onChangeLockedWaypoints}
      />
    );

    const routeToggle = screen.getByRole('button', { name: /Kabelverlauf/i });
    expect(routeToggle).toHaveAttribute('aria-expanded', 'false');
    expect(routeToggle).toHaveTextContent('3 Segmente');
    fireEvent.click(routeToggle);
    expect(routeToggle).toHaveAttribute('aria-expanded', 'true');

    expect(screen.getByTestId('edge-segment-nudge-section')).toBeVisible();

    const seg1Left = screen.getByRole('button', { name: 'Segment 1 nach links verschieben' });
    const seg1Right = screen.getByRole('button', { name: 'Segment 1 nach rechts verschieben' });
    const seg2Up = screen.getByRole('button', { name: 'Segment 2 nach oben verschieben' });
    const seg2Down = screen.getByRole('button', { name: 'Segment 2 nach unten verschieben' });

    for (const btn of [seg1Left, seg1Right, seg2Up, seg2Down]) {
      expect(btn.tagName).toBe('BUTTON');
      expect(btn.className).toContain('min-h-11');
      expect(btn.className).toContain('min-w-11');
    }

    fireEvent.click(seg2Down);
    expect(onChangeLockedWaypoints).toHaveBeenCalledWith('edge-nudge', [
      { x: 176, y: 320 },
      { x: 176, y: 384 },
      { x: 496, y: 384 },
      { x: 496, y: 320 },
    ]);

    fireEvent.click(seg1Left);
    expect(onChangeLockedWaypoints).toHaveBeenLastCalledWith('edge-nudge', [
      { x: 176, y: 320 },
      { x: 160, y: 320 },
      { x: 160, y: 368 },
      { x: 496, y: 368 },
      { x: 496, y: 320 },
    ]);
  });

  it('blendet Segment-Schaltflächen im readOnly-Modus und bei allowRouteReset={false} (Einlinienplan) aus', () => {
    publishURoute();

    const { rerender } = render(
      <EdgeInspector edge={baseEdge} readOnly onChangeLength={vi.fn()} onChangeLockedWaypoints={vi.fn()} />
    );
    expect(screen.queryByTestId('edge-segment-nudge-section')).toBeNull();

    rerender(
      <EdgeInspector
        edge={baseEdge}
        allowRouteReset={false}
        onChangeLength={vi.fn()}
        onChangeLockedWaypoints={vi.fn()}
      />
    );
    expect(screen.queryByTestId('edge-segment-nudge-section')).toBeNull();
  });

  it('leitet onChangeLockedWaypoints über Inspector an EdgeInspector weiter und sperrt es bei readOnly', () => {
    publishURoute();
    const onChangeLockedWaypoints = vi.fn();

    const { rerender } = render(
      <Inspector
        selectedEdge={baseEdge}
        onChangeLength={vi.fn()}
        onChangeLockedWaypoints={onChangeLockedWaypoints}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Kabelverlauf/i }));
    fireEvent.click(screen.getByTestId('edge-segment-nudge-1-up'));
    expect(onChangeLockedWaypoints).toHaveBeenCalledWith('edge-nudge', [
      { x: 176, y: 320 },
      { x: 176, y: 352 },
      { x: 496, y: 352 },
      { x: 496, y: 320 },
    ]);

    rerender(
      <Inspector
        selectedEdge={baseEdge}
        readOnly
        onChangeLength={vi.fn()}
        onChangeLockedWaypoints={onChangeLockedWaypoints}
      />
    );
    expect(screen.queryByTestId('edge-segment-nudge-section')).toBeNull();
  });

  const publishWaypoints = (edgeId: string, waypoints: readonly { x: number; y: number }[]) => {
    act(() => {
      publishCableRoutes(
        new Map([
          [
            edgeId,
            {
              path: waypoints
                .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
                .join(' '),
              waypoints: waypoints.map((point) => ({ ...point })),
              labelX: 336,
              labelY: 368,
              offsetX: 0,
              offsetY: 0,
              length: 416,
              bends: Math.max(0, waypoints.length - 2),
              crossings: 0,
              usedSearch: 'astar',
            },
          ],
        ])
      );
    });
  };

  it('erhält den Tastaturfokus beim Einfügen und Zusammenklappen eines Doglegs (vertikales Segment)', () => {
    publishURoute();
    const onChangeLockedWaypoints = vi.fn(
      (id: string, nextWaypoints: readonly { x: number; y: number }[]) => {
        publishWaypoints(id, nextWaypoints);
      }
    );

    render(
      <EdgeInspector
        edge={baseEdge}
        onChangeLength={vi.fn()}
        onChangeLockedWaypoints={onChangeLockedWaypoints}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Kabelverlauf/i }));
    const seg0Left = screen.getByTestId('edge-segment-nudge-0-left');
    seg0Left.focus();
    expect(document.activeElement).toBe(seg0Left);

    // Verschieben des ersten vertikalen Segments fügt einen Stub am Index 0 ein;
    // das Segment wandert von Index 0 auf Index 1.
    fireEvent.click(seg0Left);
    const seg1Left = screen.getByTestId('edge-segment-nudge-1-left');
    expect(document.activeElement).toBe(seg1Left);

    // Zurückschieben klappt den Stub wieder zusammen; das Segment wandert
    // von Index 1 zurück auf Index 0.
    const seg1Right = screen.getByTestId('edge-segment-nudge-1-right');
    seg1Right.focus();
    expect(document.activeElement).toBe(seg1Right);

    fireEvent.click(seg1Right);
    const seg0Right = screen.getByTestId('edge-segment-nudge-0-right');
    expect(document.activeElement).toBe(seg0Right);
  });

  it('erhält den Tastaturfokus beim Einfügen eines Doglegs an einem horizontalen Startsegment', () => {
    const horizontalFirstWaypoints = [
      { x: 160, y: 320 },
      { x: 320, y: 320 },
      { x: 320, y: 400 },
    ];
    publishWaypoints('edge-nudge', horizontalFirstWaypoints);
    const onChangeLockedWaypoints = vi.fn(
      (id: string, nextWaypoints: readonly { x: number; y: number }[]) => {
        publishWaypoints(id, nextWaypoints);
      }
    );

    render(
      <EdgeInspector
        edge={baseEdge}
        onChangeLength={vi.fn()}
        onChangeLockedWaypoints={onChangeLockedWaypoints}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Kabelverlauf/i }));
    const seg0Up = screen.getByTestId('edge-segment-nudge-0-up');
    seg0Up.focus();
    expect(document.activeElement).toBe(seg0Up);

    fireEvent.click(seg0Up);
    const seg1Up = screen.getByTestId('edge-segment-nudge-1-up');
    expect(document.activeElement).toBe(seg1Up);
  });

  it('stellt den Fokus auch nach einem Zwischen-Render vor verzögerter Routen-Publikation wieder her', () => {
    publishURoute();
    let pendingNext: readonly { x: number; y: number }[] | null = null;
    const onChangeLockedWaypoints = vi.fn(
      (_id: string, nextWaypoints: readonly { x: number; y: number }[]) => {
        pendingNext = nextWaypoints;
      }
    );

    const { rerender } = render(
      <EdgeInspector
        edge={baseEdge}
        onChangeLength={vi.fn()}
        onChangeLockedWaypoints={onChangeLockedWaypoints}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Kabelverlauf/i }));
    const seg0Left = screen.getByTestId('edge-segment-nudge-0-left');
    seg0Left.focus();
    fireEvent.click(seg0Left);
    expect(pendingNext).not.toBeNull();

    // Zwischen-Render mit geänderter Prop-Referenz, bevor die neue Route ankommt
    rerender(
      <EdgeInspector
        edge={{ ...baseEdge, data: { ...baseEdge.data, length: 2.5 } }}
        onChangeLength={vi.fn()}
        onChangeLockedWaypoints={onChangeLockedWaypoints}
      />
    );

    // Jetzt veröffentlicht der Router die verschobenen Wegpunkte
    publishWaypoints('edge-nudge', pendingNext!);
    expect(document.activeElement).toBe(screen.getByTestId('edge-segment-nudge-1-left'));
  });

  it('verwirft ausstehende Fokus-Keys beim Wechsel auf eine andere Leitung', () => {
    publishURoute();
    const otherEdge: Edge<CableEdgeData> = {
      id: 'edge-other',
      source: 'node-3',
      target: 'node-4',
      data: { length: 1.5, crossSection: 4, edgeDomain: 'DC_12V' },
    };
    const onChangeLockedWaypoints = vi.fn();

    const { rerender } = render(
      <EdgeInspector
        edge={baseEdge}
        onChangeLength={vi.fn()}
        onChangeLockedWaypoints={onChangeLockedWaypoints}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Kabelverlauf/i }));
    const seg0Left = screen.getByTestId('edge-segment-nudge-0-left');
    seg0Left.focus();
    fireEvent.click(seg0Left);

    // Nutzer wechselt auf eine andere Leitung, bevor die Route veröffentlicht wird
    publishWaypoints('edge-other', [
      { x: 176, y: 320 },
      { x: 160, y: 320 },
      { x: 160, y: 368 },
      { x: 496, y: 368 },
      { x: 496, y: 320 },
    ]);
    rerender(
      <EdgeInspector
        edge={otherEdge}
        onChangeLength={vi.fn()}
        onChangeLockedWaypoints={onChangeLockedWaypoints}
      />
    );

    expect(document.activeElement).not.toBe(screen.getByTestId('edge-segment-nudge-1-left'));
  });

  it('blendet Anschlüsse und Kabelverlauf im readOnly- und Einlinien-Modus aus, während Basisdaten zuerst offen bleibt', () => {
    publishURoute();

    const { container, rerender } = render(
      <EdgeInspector edge={baseEdge} readOnly onChangeLength={vi.fn()} onChangeLockedWaypoints={vi.fn()} />
    );

    const readOnlySections = Array.from(container.querySelectorAll('section.de-inspector__group'));
    expect(readOnlySections[0]?.getAttribute('data-testid')).toBe('inspector-section-basisdaten');
    expect(readOnlySections[0]?.getAttribute('data-open')).toBe('true');
    expect(screen.queryByRole('button', { name: /Anschlüsse/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Kabelverlauf/i })).toBeNull();

    rerender(
      <EdgeInspector
        edge={baseEdge}
        allowRouteReset={false}
        onChangeLength={vi.fn()}
        onChangeLockedWaypoints={vi.fn()}
      />
    );
    const singleLineSections = Array.from(container.querySelectorAll('section.de-inspector__group'));
    expect(singleLineSections[0]?.getAttribute('data-testid')).toBe('inspector-section-basisdaten');
    expect(singleLineSections[0]?.getAttribute('data-open')).toBe('true');
    expect(screen.queryByRole('button', { name: /Kabelverlauf/i })).toBeNull();
  });
});

describe('EdgeInspector — Schema-Grenzen (EDGE_DATA_SCHEMA)', () => {
  it('zeigt role=alert und verhindert Updates bei Überschreitung der Schema-Obergrenzen auf DC-Leitungsfeldern', () => {
    const onChangeLength = vi.fn();
    const onChangeFuseSize = vi.fn();
    const onChangeFuseOffset = vi.fn();
    const onChangeFuseI2 = vi.fn();
    const onChangeCableConditions = vi.fn();

    render(
      <EdgeInspector
        edge={{
          id: 'edge-schema-dc',
          source: 'n1',
          target: 'n2',
          data: {
            edgeDomain: 'DC_12V',
            length: 3,
            crossSection: 10,
            fuseSize: 40,
            fuseOffset: 0.1,
            fuseType: 'midi',
            i2A: 54,
            installationCondition: 'datasheet',
            ambientC: 30,
            bundledCircuits: 2,
            manufacturerIzA: 60,
          },
        }}
        onChangeLength={onChangeLength}
        onChangeFuseSize={onChangeFuseSize}
        onChangeFuseOffset={onChangeFuseOffset}
        onChangeFuseI2={onChangeFuseI2}
        onChangeCableConditions={onChangeCableConditions}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Schutz & Normdaten/i }));
    fireEvent.click(screen.getByRole('button', { name: /Verlegebedingungen/i }));

    // length-input > 1000
    fireEvent.change(document.getElementById('length-input')!, { target: { value: '1001' } });
    expect(onChangeLength).not.toHaveBeenCalled();
    expect(document.getElementById('length-input-error')).toHaveAttribute('role', 'alert');

    // fuse-input > 10000
    fireEvent.change(document.getElementById('fuse-input')!, { target: { value: '10001' } });
    expect(onChangeFuseSize).not.toHaveBeenCalled();
    expect(document.getElementById('fuse-input-error')).toHaveAttribute('role', 'alert');

    // fuse-offset-input > 100
    fireEvent.change(document.getElementById('fuse-offset-input')!, { target: { value: '101' } });
    expect(onChangeFuseOffset).not.toHaveBeenCalled();
    expect(document.getElementById('fuse-offset-input-error')).toHaveAttribute('role', 'alert');

    // fuse-i2-input > 100000 blockiert, 0 und leer setzen zurück
    fireEvent.change(document.getElementById('fuse-i2-input')!, { target: { value: '100001' } });
    expect(onChangeFuseI2).not.toHaveBeenCalled();
    expect(document.getElementById('fuse-i2-input-error')).toHaveAttribute('role', 'alert');

    fireEvent.change(document.getElementById('fuse-i2-input')!, { target: { value: '0' } });
    expect(onChangeFuseI2).toHaveBeenLastCalledWith('edge-schema-dc', 0);
    expect(document.getElementById('fuse-i2-input-error')).toBeNull();

    // cable-datasheet-iz > 100000
    fireEvent.change(document.getElementById('cable-datasheet-iz')!, { target: { value: '100001' } });
    expect(onChangeCableConditions).not.toHaveBeenCalled();
    expect(document.getElementById('cable-datasheet-iz-error')).toHaveAttribute('role', 'alert');

    // cable-bundle-input > 9
    fireEvent.change(document.getElementById('cable-bundle-input')!, { target: { value: '10' } });
    expect(onChangeCableConditions).not.toHaveBeenCalled();
    expect(document.getElementById('cable-bundle-input-error')).toHaveAttribute('role', 'alert');
  });

  it('zeigt role=alert bei ac-fuse-input über 10.000 A', () => {
    const onChangeFuseSize = vi.fn();
    render(
      <EdgeInspector
        edge={{
          id: 'edge-schema-ac',
          source: 'n1',
          target: 'n2',
          data: { edgeDomain: 'AC_230V', fuseSize: 16 },
        }}
        onChangeLength={vi.fn()}
        onChangeFuseSize={onChangeFuseSize}
      />
    );

    fireEvent.change(document.getElementById('ac-fuse-input')!, { target: { value: '10001' } });
    expect(onChangeFuseSize).not.toHaveBeenCalled();
    expect(document.getElementById('ac-fuse-input-error')).toHaveAttribute('role', 'alert');
  });

  it('erlaubt -40, 90 und 120 °C in cable-ambient-input und Werte überleben sanitizeEdgeDataBySchema', () => {
    const onChangeCableConditions = vi.fn();
    render(
      <EdgeInspector
        edge={{
          id: 'edge-ambient',
          source: 'n1',
          target: 'n2',
          data: {
            edgeDomain: 'DC_12V',
            crossSection: 10,
            installationCondition: 'custom',
            ambientC: 30,
          },
        }}
        onChangeLength={vi.fn()}
        onChangeCableConditions={onChangeCableConditions}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Verlegebedingungen/i }));
    const ambientInput = document.getElementById('cable-ambient-input')!;

    for (const temp of [-40, 90, 120]) {
      onChangeCableConditions.mockClear();
      fireEvent.change(ambientInput, { target: { value: String(temp) } });
      expect(onChangeCableConditions).toHaveBeenCalledWith('edge-ambient', { ambientC: temp });
      expect(document.getElementById('cable-ambient-input-error')).toBeNull();

      const sanitized = sanitizeEdgeDataBySchema({ installationCondition: 'custom', ambientC: temp });
      expect(sanitized.removedFields).toEqual([]);
      expect(sanitized.data.ambientC).toBe(temp);
    }

    onChangeCableConditions.mockClear();
    fireEvent.change(ambientInput, { target: { value: '-41' } });
    expect(onChangeCableConditions).not.toHaveBeenCalled();
    expect(document.getElementById('cable-ambient-input-error')).toHaveAttribute('role', 'alert');

    fireEvent.change(ambientInput, { target: { value: '121' } });
    expect(onChangeCableConditions).not.toHaveBeenCalled();
    expect(document.getElementById('cable-ambient-input-error')).toHaveAttribute('role', 'alert');
  });

  it('formatiert 230-V-Querschnitte, Impedanzen und Begründungen konsistent mit deutschem Komma', () => {
    const acEdge: Edge<CableEdgeData> = {
      id: 'e-ac-de-format',
      source: 'shore-1',
      target: 'sock-1',
      data: {
        edgeDomain: 'AC_230V',
        length: 5,
        crossSection: 2.5,
        fuseSize: 16,
        acProtection: { kind: 'mcb', characteristic: 'B', breakingCapacityKA: 6 },
      },
    };
    const { container } = render(
      <EdgeInspector edge={acEdge} onChangeLength={vi.fn()} onChangeAcProtection={vi.fn()} />
    );

    const text = container.textContent ?? '';
    expect(text).toContain('L/N je 2,5 mm², PE = 2,5 mm² (IEC 60364-5-54, Tabelle 54.2)');
    expect(text).toContain('vorgelagert ≈ 0,8 Ω');
    expect(text).toContain('≈ 0,87 Ω ≤ 1,92 Ω');
    expect(text).not.toMatch(/\d+\.\d+\s*(mm²|Ω|kA)/);
    expect(text).not.toContain('(fuseSize)');
    expect(text).not.toContain('AC-Kante');
    expect(text).not.toContain('(UNKNOWN)');
  });
});
