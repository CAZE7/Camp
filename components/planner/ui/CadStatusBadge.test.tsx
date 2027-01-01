import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CadStatusBadge } from './CadStatusBadge';

describe('CadStatusBadge', () => {
  it('rendert das ok-Abzeichen mit 4-px-Radius, dezenter Moss-Tönung und dekorativem Symbol', () => {
    render(
      <CadStatusBadge tone="ok" data-testid="cad-badge">
        Empfohlen
      </CadStatusBadge>
    );

    const badge = screen.getByTestId('cad-badge');
    expect(badge).toHaveTextContent('Empfohlen');
    expect(badge.className).toContain('rounded');
    expect(badge.className).not.toContain('rounded-full');
    expect(badge.className).toContain('border-moss/40');
    expect(badge.className).toContain('bg-moss/10');
    expect(badge.className).toContain('text-ink');
    expect(badge.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('unterstützt warn- und bad-Tönungen mit semantischen Tokens', () => {
    const { rerender } = render(
      <CadStatusBadge tone="warn" data-testid="cad-badge">
        Hinweis
      </CadStatusBadge>
    );
    expect(screen.getByTestId('cad-badge').className).toContain('bg-warn-warning-bg');

    rerender(
      <CadStatusBadge tone="bad" data-testid="cad-badge">
        Kritisch
      </CadStatusBadge>
    );
    expect(screen.getByTestId('cad-badge').className).toContain('bg-warn-critical-bg');
  });
});
