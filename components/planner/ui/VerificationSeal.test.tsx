import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import { VerificationSeal } from './VerificationSeal';
import { verificationSummary } from '../utils/verificationWarnings';
import { verifyPlan } from '@/lib/verify';
import { healthyDcPlan, islandPlan, type FixturePlan } from '@/lib/verify/planFixtures';

/**
 * PRÜFSIEGEL — was der Nutzer über den Prüfstand erfährt.
 *
 * Die Warn-Zentrale kann nur zeigen, was sie GEFUNDEN hat. Sie kann nicht
 * zeigen, was sie NICHT geprüft hat: »keine Hinweise« sah aus wie »alles in
 * Ordnung«. Das Siegel macht die Lücke sichtbar — Verdikt, Abdeckung,
 * Modellgrenzen, Zertifikat — und benennt die Zahlen der Engine, ohne sie
 * umzudeuten (»ohne Gegenstand« ist NICHT »bestanden«).
 */
const summaryFor = (fixture: FixturePlan) =>
  verificationSummary(
    verifyPlan({
      nodes: fixture.nodes as never,
      edges: fixture.edges as never,
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    })
  );

const open = (fixture: FixturePlan) => {
  render(<VerificationSeal summary={summaryFor(fixture)} />);
  fireEvent.click(screen.getByTestId('verification-seal-toggle'));
};

describe('VerificationSeal', () => {
  it('zeigt das Verdikt und die Zahl der angewandten Regeln', () => {
    render(<VerificationSeal summary={summaryFor(healthyDcPlan())} />);
    const button = screen.getByTestId('verification-seal-toggle');
    expect(button).toHaveTextContent('Prüfbericht:');
    expect(button).toHaveTextContent('Bestanden');
    const gesund = summaryFor(healthyDcPlan());
    expect(button.textContent).toMatch(
      // Der Katalog nennt alle Regeln, angewandt nur die mit Gegenstand im Plan.
      new RegExp(`${gesund.exercised} von ${gesund.exercised + gesund.notApplicable} Regeln angewandt`)
    );
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('klappt den Bericht auf und wieder zu', () => {
    render(<VerificationSeal summary={summaryFor(healthyDcPlan())} />);
    const button = screen.getByTestId('verification-seal-toggle');
    expect(screen.queryByTestId('verification-seal-panel')).not.toBeInTheDocument();
    fireEvent.click(button);
    expect(screen.getByTestId('verification-seal-panel')).toBeInTheDocument();
    expect(button).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(button);
    expect(screen.queryByTestId('verification-seal-panel')).not.toBeInTheDocument();
  });

  it('weist »kommt nicht vor« getrennt von »erfüllt« aus', () => {
    open(healthyDcPlan());
    const panel = screen.getByTestId('verification-seal-panel');
    expect(panel).toHaveTextContent('kommt nicht vor');
    // Die Kennzahl sagt im Klartext, dass »nicht angewandt« kein »bestanden«
    // ist — sonst läse sich ein Plan mit neun ungeprüften Regeln als grün.
    expect(screen.getByTitle(/NICHT als erfüllt/)).toBeInTheDocument();
  });

  it('nennt die fünf Durchgänge mit ihrem Zustand', () => {
    open(islandPlan());
    const panel = screen.getByTestId('verification-seal-panel');
    expect(panel).toHaveTextContent('1. Syntax & Konnektivität');
    expect(panel).toHaveTextContent('5. Erdung & Personenschutz');
    expect(panel).toHaveTextContent('nicht erfüllt');
    expect(panel).toHaveTextContent(/10 Regeln/);
  });

  it('zeigt die Modellgrenzen und das Zertifikat', () => {
    const summary = summaryFor(healthyDcPlan());
    render(<VerificationSeal summary={summary} />);
    fireEvent.click(screen.getByTestId('verification-seal-toggle'));
    const panel = screen.getByTestId('verification-seal-panel');
    expect(panel).toHaveTextContent('Modellgrenzen');
    expect(panel).toHaveTextContent('EINLEITERIG');
    expect(panel).toHaveTextContent(summary.certificateHash);
    expect(panel).toHaveTextContent(summary.planFingerprintHash);
    expect(panel).toHaveTextContent('PRACTICE');
    expect(panel).toHaveTextContent('VEHICLE');
  });

  it('meldet ein negatives Verdikt farblich und im Klartext', () => {
    render(<VerificationSeal summary={summaryFor(islandPlan())} />);
    const button = screen.getByTestId('verification-seal-toggle');
    expect(button).toHaveTextContent('Nicht bestanden');
    expect(button.className).toContain('border-warn-critical');
  });

  it('zeigt das Verdikt genau so, wie der Adapter es ausgibt (keine Zweitdeutung)', () => {
    // Die Bewertung eines unbekannten Verdikts prüft der Adapter
    // (`verificationWarnings.test.ts`); hier gilt nur: Das Siegel zeigt die
    // übergebene Beschriftung und Färbung unverändert an.
    const healthy = summaryFor(healthyDcPlan());
    render(
      <VerificationSeal
        summary={{ ...healthy, verdict: 'UNKNOWN_VERDICT' as never, label: 'Nicht bestanden', tone: 'bad' }}
      />
    );
    const button = screen.getByTestId('verification-seal-toggle');
    expect(button).toHaveTextContent('Nicht bestanden');
    expect(button.className).toContain('border-warn-critical');
  });
});

describe('VerificationSeal — nächster Schritt', () => {
  it('zeigt den Handlungssatz im Bericht, wenn er übergeben wird', () => {
    render(
      <VerificationSeal
        summary={summaryFor(islandPlan())}
        nextStep="3 Angabe(n) fehlen oder sind zu korrigieren. Erster Schritt: Länge eintragen."
      />
    );
    fireEvent.click(screen.getByTestId('verification-seal-toggle'));
    expect(screen.getByTestId('verification-next-step')).toHaveTextContent('Erster Schritt');
  });

  it('ohne Handlungssatz bleibt das Siegel unverändert (kein leerer Platzhalter)', () => {
    render(<VerificationSeal summary={summaryFor(healthyDcPlan())} />);
    fireEvent.click(screen.getByTestId('verification-seal-toggle'));
    expect(screen.queryByTestId('verification-next-step')).toBeNull();
  });
});

describe('VerificationSeal — Portal & dynamische Verankerung', () => {
  it('rendert das Panel als Portal am Body und verankert es unter aktiven Bannern', () => {
    const banner = document.createElement('div');
    banner.setAttribute('data-testid', 'readonly-share-banner');
    banner.getBoundingClientRect = () =>
      ({ top: 95, bottom: 135, left: 0, right: 1280, width: 1280, height: 40 }) as DOMRect;
    document.body.appendChild(banner);

    try {
      const { container } = render(<VerificationSeal summary={summaryFor(healthyDcPlan())} />);
      const trigger = screen.getByTestId('verification-seal-toggle');
      trigger.getBoundingClientRect = () =>
        ({ top: 50, bottom: 94, left: 1000, right: 1060, width: 60, height: 44 }) as DOMRect;

      fireEvent.click(trigger);

      const panel = screen.getByTestId('verification-seal-panel');
      expect(panel.parentElement).toBe(document.body);
      expect(container.contains(panel)).toBe(false);
      expect(panel.style.getPropertyValue('--planner-verification-top')).toBe('141px');
    } finally {
      banner.remove();
    }
  });
});
