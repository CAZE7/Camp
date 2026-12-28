import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { InlineLink } from './InlineLink';
import { RichText } from './RichText';

describe('InlineLink', () => {
  it('rendert interne Links standardmäßig in der neutral-Variante mit dauerhafter Unterstreichung und Fokusring', () => {
    render(<InlineLink href="/ueber-12v-planer/">Über 12V-Planer</InlineLink>);

    const link = screen.getByRole('link', { name: 'Über 12V-Planer' });
    expect(link).toHaveAttribute('href', '/ueber-12v-planer');
    expect(link).toHaveClass(
      'underline',
      'underline-offset-2',
      'hover:text-ink',
      'focus-visible:outline-2',
      'focus-visible:outline-offset-2',
      'focus-visible:outline-oxide'
    );
    expect(link).not.toHaveAttribute('target');
    expect(link).not.toHaveAttribute('rel');
  });

  it('unterstützt die accent-Variante mit text-copper, dauerhafter Unterstreichung und Zusatzklassen', () => {
    render(
      <InlineLink href="/guides" variant="accent" className="font-semibold">
        Zur Guides-Übersicht
      </InlineLink>
    );

    const link = screen.getByRole('link', { name: 'Zur Guides-Übersicht' });
    expect(link).toHaveAttribute('href', '/guides');
    expect(link).toHaveClass(
      'text-copper',
      'underline',
      'underline-offset-4',
      'font-semibold',
      'focus-visible:outline-2',
      'focus-visible:outline-offset-2',
      'focus-visible:outline-oxide'
    );
  });

  it('rendert externe https-Links mit nofollow, target=_blank, dauerhafter Unterstreichung und Fokusring', () => {
    render(<InlineLink href="https://example.org/norm">DIN VDE 0100-721</InlineLink>);

    const link = screen.getByRole('link', { name: 'DIN VDE 0100-721' });
    expect(link).toHaveAttribute('href', 'https://example.org/norm');
    expect(link).toHaveAttribute('rel', 'nofollow noopener noreferrer');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveClass(
      'underline',
      'underline-offset-2',
      'hover:text-ink',
      'focus-visible:outline-2',
      'focus-visible:outline-offset-2',
      'focus-visible:outline-oxide'
    );
  });
});

describe('RichText mit InlineLink', () => {
  it('delegiert interne und externe https-Links an InlineLink und bewahrt nofollow/target', () => {
    render(
      <p>
        <RichText text="Siehe [Planer](/planer/) und [Quelle](https://example.org/quelle)." />
      </p>
    );

    const internal = screen.getByRole('link', { name: 'Planer' });
    expect(internal).toHaveAttribute('href', '/planer');
    expect(internal).toHaveClass('underline', 'underline-offset-2', 'focus-visible:outline-oxide');
    expect(internal).not.toHaveAttribute('target');
    expect(internal).not.toHaveAttribute('rel');

    const external = screen.getByRole('link', { name: 'Quelle' });
    expect(external).toHaveAttribute('href', 'https://example.org/quelle');
    expect(external).toHaveAttribute('rel', 'nofollow noopener noreferrer');
    expect(external).toHaveAttribute('target', '_blank');
    expect(external).toHaveClass('underline', 'underline-offset-2', 'focus-visible:outline-oxide');
  });
});
