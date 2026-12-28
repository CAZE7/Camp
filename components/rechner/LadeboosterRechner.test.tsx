import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LadeboosterRechner } from './LadeboosterRechner';
import { EMPTY_SIZING_HANDOFF } from '@/lib/sizingHandoff';
import { useAppStore } from '@/lib/store';

describe('LadeboosterRechner', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/rechner/ladebooster/');
    useAppStore.setState({ sizingHandoff: EMPTY_SIZING_HANDOFF });
  });

  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('hydriert Query-Parameter und zeigt Live-Ergebnisse ohne Berechnen-Button', () => {
    window.history.replaceState(
      null,
      '',
      '/rechner/ladebooster/?batteryAh=330&chemistry=lifepo4&driveHours=5&alternatorA=180'
    );

    render(<LadeboosterRechner />);

    expect(screen.getByLabelText('Batteriekapazität (Ah)')).toHaveValue('330');
    expect(screen.getByLabelText('Batteriechemie')).toHaveValue('lifepo4');
    expect(screen.getByLabelText('Gewünschte Fahrzeit (h)')).toHaveValue('5');
    expect(screen.getByLabelText('Lichtmaschine (A)')).toHaveValue('180');

    expect(screen.getByText('90-A-Klasse')).toBeInTheDocument();
    expect(screen.getByText('79 A · 0,24 C')).toBeInTheDocument();
    expect(screen.getByText(/130 A · 72 %/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Berechnen/i })).not.toBeInTheDocument();
  });

  it('akzeptiert deutsches Dezimalkomma (2,5 h) und rechnet live neu', () => {
    render(<LadeboosterRechner />);

    const hours = screen.getByLabelText('Gewünschte Fahrzeit (h)');
    fireEvent.change(hours, { target: { value: '2,5' } });

    expect(screen.getByText('über 120 A – Einzelfall prüfen')).toBeInTheDocument();
    expect(screen.getByText('158 A · 0,48 C')).toBeInTheDocument();
    expect(hours).not.toHaveAttribute('aria-invalid');
  });

  it('leert veraltete Ausgaben bei ungültiger Eingabe (10 Ah) und markiert das Feld mit aria-invalid', () => {
    const { container } = render(<LadeboosterRechner />);

    expect(screen.getByText('90-A-Klasse')).toBeInTheDocument();
    expect(screen.getByText('79 A · 0,24 C')).toBeInTheDocument();
    expect(screen.getByText(/130 A · 72 %/)).toBeInTheDocument();

    const capacity = screen.getByLabelText('Batteriekapazität (Ah)');
    fireEvent.change(capacity, { target: { value: '10' } });

    expect(screen.queryByText('90-A-Klasse')).not.toBeInTheDocument();
    expect(screen.queryByText('79 A · 0,24 C')).not.toBeInTheDocument();
    expect(screen.queryByText(/130 A · 72 %/)).not.toBeInTheDocument();

    const errorEl = container.querySelector('#ladebooster-fehler');
    expect(errorEl).toBeInTheDocument();
    expect(errorEl).toHaveClass('text-signal');
    expect(capacity).toHaveAttribute('aria-invalid', 'true');
    expect(capacity).toHaveAttribute('aria-describedby', 'ladebooster-fehler');
  });

  it('schreibt einen validierten ladebooster-Eintrag in sizingHandoff bei Klick auf Übernehmen', () => {
    render(<LadeboosterRechner />);

    const handoffLink = screen.getByRole('link', { name: /In den Schaltplan übernehmen/i });
    expect(handoffLink).toHaveAttribute('href', expect.stringMatching(/^\/planer\/?$/));
    fireEvent.click(handoffLink);

    const handoff = useAppStore.getState().sizingHandoff.ladebooster;
    expect(handoff).toBeDefined();
    expect(handoff?.deviceClass).toBe('90-A-Klasse');
    expect(handoff?.sizedCurrentA).toBeCloseTo(99, 1);
    expect(handoff?.targetCurrentA).toBeCloseTo(79.2, 1);
    expect(handoff?.totalAlternatorLoadA).toBeCloseTo(130, 1);
    expect(handoff?.batteryAh).toBe(330);
    expect(handoff?.chemistry).toBe('lifepo4');
    expect(handoff?.driveHours).toBe(5);
    expect(handoff?.alternatorA).toBe(180);
  });

  it('zeigt geklemmten Auslegungsstrom, konsistente 30-A-Klasse und passenden Hinweistext oberhalb des Blei-Fensters', () => {
    render(<LadeboosterRechner />);

    fireEvent.change(screen.getByLabelText('Batteriekapazität (Ah)'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('Batteriechemie'), { target: { value: 'lead' } });
    fireEvent.change(screen.getByLabelText('Gewünschte Fahrzeit (h)'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Lichtmaschine (A)'), { target: { value: '90' } });

    expect(screen.getByText('30-A-Klasse')).toBeInTheDocument();
    expect(screen.getByText('120 A · 1,20 C')).toBeInTheDocument();
    expect(screen.getByText('Auslegungsstrom (im C-Fenster)')).toBeInTheDocument();
    expect(screen.getByText(/30 A \(begrenzt auf 0,3 C\)/)).toBeInTheDocument();
    expect(screen.getByText(/53 A · 59 % \(Reserve\)/)).toBeInTheDocument();
    expect(
      screen.getByText(
        /Für 1,0 Stunden wären 120 A nötig\. Das obere Blei-Fenster begrenzt den Auslegungsstrom auf 30 A \(0,30 C\) — daraus ergibt sich die 30-A-Klasse\./
      )
    ).toBeInTheDocument();
  });

  it('zeigt angehobenen Auslegungsstrom und 100–120-A-Klasse unterhalb des LiFePO4-Fensters', () => {
    render(<LadeboosterRechner />);

    fireEvent.change(screen.getByLabelText('Batteriekapazität (Ah)'), { target: { value: '400' } });
    fireEvent.change(screen.getByLabelText('Batteriechemie'), { target: { value: 'lifepo4' } });
    fireEvent.change(screen.getByLabelText('Gewünschte Fahrzeit (h)'), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText('Lichtmaschine (A)'), { target: { value: '180' } });

    expect(screen.getByText('100–120-A-Klasse')).toBeInTheDocument();
    expect(screen.getByText('40 A · 0,10 C')).toBeInTheDocument();
    expect(screen.getByText('Auslegungsstrom (im C-Fenster)')).toBeInTheDocument();
    expect(screen.getByText(/120 A \(angehoben auf 0,3 C\)/)).toBeInTheDocument();
    expect(
      screen.getByText(
        /Das untere LiFePO4-Fenster hebt den Auslegungsstrom auf 120 A \(0,30 C\) an — daraus ergibt sich die 100–120-A-Klasse\./
      )
    ).toBeInTheDocument();
  });
});
