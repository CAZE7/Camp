import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SaveIndicator } from './SaveIndicator';

describe('SaveIndicator', () => {
  it('shows Gespeichert in editable mode', () => {
    render(<SaveIndicator revision={[[], [], [], []]} />);
    const indicator = screen.getByTestId('save-indicator');
    expect(indicator).toHaveTextContent('Gespeichert');
    expect(indicator).not.toHaveTextContent('Schreibgeschützt');
    expect(indicator).not.toHaveAttribute('data-readonly');
  });

  it('shows static Schreibgeschützt status in read-only mode even when revision changes', () => {
    const { rerender } = render(<SaveIndicator revision={[[], [], [], []]} readOnly />);
    const indicator = screen.getByTestId('save-indicator');
    expect(indicator).toHaveTextContent('Schreibgeschützt');
    expect(indicator).not.toHaveTextContent('Gespeichert');
    expect(indicator).not.toHaveTextContent('Ungespeichert');
    expect(indicator).toHaveAttribute('data-readonly', 'true');
    expect(indicator).toHaveAttribute('aria-label', expect.stringContaining('Schreibgeschützte Ansicht'));

    rerender(<SaveIndicator revision={[[{ id: 'n1' }], [], [], []]} readOnly />);
    expect(screen.getByTestId('save-indicator')).toHaveTextContent('Schreibgeschützt');
    expect(screen.getByTestId('save-indicator')).not.toHaveTextContent('Ungespeichert');
  });
});
