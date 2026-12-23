import { fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { describe, expect, it, vi } from 'vitest';

import { CommandPalette } from './CommandPalette';

vi.mock('next/link', () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

/**
 * ARIA-Regeln, die die Struktur der Palette betreffen (Rolle, Elternrolle,
 * erlaubte Attribute, gültige Werte, Fokus). Farb- und Kontrastregeln prüft
 * der Browser-Gate (tests/e2e/a11y.spec.ts) am gebauten Export.
 */
const REGELN = [
  'aria-required-parent',
  'aria-required-children',
  'aria-allowed-role',
  'aria-allowed-attr',
  'aria-valid-attr-value',
  'aria-required-attr',
  'aria-roles',
  'aria-hidden-focus',
  'nested-interactive',
  'duplicate-id',
  'duplicate-id-aria',
  'list',
  'listitem',
  'aria-command-name',
  'button-name',
  'label',
];

describe('CommandPalette — ARIA-Struktur', () => {
  it('hält die Liste in der Combobox-Regel', async () => {
    const { container } = render(<CommandPalette />);
    fireEvent.keyDown(document.body, { key: 'k', metaKey: true });

    const results = await axe.run(container, {
      runOnly: { type: 'rule', values: REGELN },
    });

    expect(
      results.violations.map((verstoss) => ({
        regel: verstoss.id,
        knoten: verstoss.nodes.map((knoten) => knoten.html).join(' | '),
      }))
    ).toEqual([]);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
