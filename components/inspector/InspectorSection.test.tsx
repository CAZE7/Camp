import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import Inspector from '../Inspector';
import { InspectorReadOnlyContext, InspectorSection } from './InspectorSection';
import { type PlannerFlowNode } from '../nodes/types';

/**
 * Eigenschafts-Sektionen: Schlüsselwerte stehen offen, erweiterte Werte sind
 * eingeklappt. Geprüft wird die Bedienung (aria-expanded + Sichtbarkeit des
 * Rumpfes) und die Zuordnung der Batteriefelder auf die Sektionen.
 */
describe('InspectorSection', () => {
  it('startet eingeklappt und lässt sich öffnen und schließen', () => {
    render(
      <InspectorSection title="Berechnung">
        <span>Peukert-Exponent (k)</span>
      </InspectorSection>
    );

    const toggle = screen.getByRole('button', { name: /Berechnung/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('Peukert-Exponent (k)')).not.toBeVisible();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Peukert-Exponent (k)')).toBeVisible();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('Peukert-Exponent (k)')).not.toBeVisible();
  });

  it('ist mit defaultOpen sofort offen', () => {
    render(
      <InspectorSection title="Elektrisch" defaultOpen>
        <span>Kapazität (Ah)</span>
      </InspectorSection>
    );

    expect(screen.getByRole('button', { name: /Elektrisch/i })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Kapazität (Ah)')).toBeVisible();
  });

  it('verbindet Kopf und Rumpf über aria-controls', () => {
    render(
      <InspectorSection title="Anschluss" defaultOpen>
        <span>BMS Dauerentladung (A)</span>
      </InspectorSection>
    );

    const toggle = screen.getByRole('button', { name: /Anschluss/i });
    const controls = toggle.getAttribute('aria-controls');
    expect(controls).toBeTruthy();
    expect(document.getElementById(controls as string)).toBeTruthy();
  });

  it('zeigt eine kurze Zusammenfassung im eingeklappten Zustand und blendet sie beim Öffnen aus', () => {
    render(
      <InspectorSection title="Schutz & Normdaten" summary="MIDI">
        <span>Sicherungs-Bauform</span>
      </InspectorSection>
    );

    const toggle = screen.getByRole('button', { name: /Schutz & Normdaten/i });
    expect(toggle).toHaveTextContent('MIDI');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).not.toHaveTextContent('MIDI');
  });

  it('unterstützt gesteuertes open/onOpenChange ohne den internen Zustand zu verwenden', () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <InspectorSection
        title="Anschlüsse"
        summary="Batterie → Verbraucher"
        open={false}
        onOpenChange={onOpenChange}
      >
        <span>Ziel (Eingang)</span>
      </InspectorSection>
    );

    const toggle = screen.getByRole('button', { name: /Anschlüsse/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent('Batterie → Verbraucher');
    expect(screen.getByText('Ziel (Eingang)')).not.toBeVisible();

    fireEvent.click(toggle);
    expect(onOpenChange).toHaveBeenCalledWith(true);
    // Ohne Prop-Update bleibt der gesteuerte Zustand eingeklappt.
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    rerender(
      <InspectorSection
        title="Anschlüsse"
        summary="Batterie → Verbraucher"
        open={true}
        onOpenChange={onOpenChange}
      >
        <span>Ziel (Eingang)</span>
      </InspectorSection>
    );
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).not.toHaveTextContent('Batterie → Verbraucher');
    expect(screen.getByText('Ziel (Eingang)')).toBeVisible();

    fireEvent.click(toggle);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });
});

describe('Inspector — Sektionen je Knotentyp', () => {
  const batteryNode = {
    id: 'bat-1',
    type: 'battery',
    position: { x: 0, y: 0 },
    data: { label: 'Batterie', capacity: 100 },
  } as unknown as PlannerFlowNode;

  it('gruppiert die Batterie in Elektrisch, Anschluss und Berechnung', () => {
    render(<Inspector selectedNode={batteryNode} onDelete={vi.fn()} onUpdateNodeData={vi.fn()} />);

    // Schlüsselwerte offen …
    expect(screen.getByRole('button', { name: /^Elektrisch$/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Kapazität (Ah)')).toBeVisible();

    // … Spezialwerte erst auf Klick.
    const anschluss = screen.getByRole('button', { name: /^Anschluss$/ });
    const berechnung = screen.getByRole('button', { name: /^Berechnung$/ });
    expect(anschluss).toHaveAttribute('aria-expanded', 'false');
    expect(berechnung).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByLabelText('Peukert-Exponent (k)')).not.toBeVisible();

    fireEvent.click(berechnung);
    expect(screen.getByLabelText('Peukert-Exponent (k)')).toBeVisible();
  });

  it('lässt einfache Verbraucher in einer offenen Sektion', () => {
    const consumerNode = {
      id: 'con-1',
      type: 'consumer',
      position: { x: 0, y: 0 },
      data: { label: 'Kühlschrank', watts: 60, hours: 8 },
    } as unknown as PlannerFlowNode;

    render(<Inspector selectedNode={consumerNode} onDelete={vi.fn()} onUpdateNodeData={vi.fn()} />);

    expect(screen.getByRole('button', { name: /^Elektrisch$/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Leistung (W)')).toBeVisible();
    expect(screen.getByLabelText('Nutzung (h/Tag)')).toBeVisible();
  });

  it('hält Akkordeon-Schalter im Schreibschutz bedienbar, sperrt aber Eingaben im Rumpf', () => {
    render(
      <InspectorReadOnlyContext.Provider value={true}>
        <InspectorSection title="Berechnung">
          <label htmlFor="ro-input">Peukert-Exponent (k)</label>
          <input id="ro-input" defaultValue="1.05" />
          <button type="button">Aktion</button>
        </InspectorSection>
      </InspectorReadOnlyContext.Provider>
    );

    const toggle = screen.getByRole('button', { name: /Berechnung/i });
    expect(toggle).toBeEnabled();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Peukert-Exponent (k)')).toBeVisible();
    expect(screen.getByLabelText('Peukert-Exponent (k)')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Aktion' })).toBeDisabled();
  });

  it('erlaubt das Aufklappen von Batteriebank, Anschluss und Berechnung im readOnly-Modus ohne Mutationen', () => {
    const onUpdateNodeData = vi.fn();
    render(
      <Inspector selectedNode={batteryNode} onDelete={vi.fn()} onUpdateNodeData={onUpdateNodeData} readOnly />
    );

    const labelInput = screen.getByLabelText('Bezeichnung');
    expect(labelInput).toBeDisabled();
    fireEvent.change(labelInput, { target: { value: 'Geändert' } });
    fireEvent.blur(labelInput);
    expect(onUpdateNodeData).not.toHaveBeenCalled();

    const bankToggle = screen.getByRole('button', { name: /^Batteriebank$/ });
    const anschlussToggle = screen.getByRole('button', { name: /^Anschluss$/ });
    const berechnungToggle = screen.getByRole('button', { name: /^Berechnung$/ });

    expect(bankToggle).toBeEnabled();
    expect(anschlussToggle).toBeEnabled();
    expect(berechnungToggle).toBeEnabled();

    fireEvent.click(bankToggle);
    expect(bankToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText(/Verschaltung/i)).toBeVisible();
    expect(screen.getByLabelText(/Verschaltung/i)).toBeDisabled();

    fireEvent.click(anschlussToggle);
    expect(anschlussToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText(/BMS Dauerentladung \(A\)/i)).toBeVisible();
    expect(screen.getByLabelText(/BMS Dauerentladung \(A\)/i)).toBeDisabled();

    fireEvent.click(berechnungToggle);
    expect(berechnungToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Peukert-Exponent (k)')).toBeVisible();
    expect(screen.getByLabelText('Peukert-Exponent (k)')).toBeDisabled();

    expect(onUpdateNodeData).not.toHaveBeenCalled();
  });
});
