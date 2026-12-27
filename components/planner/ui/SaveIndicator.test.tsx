import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaveFailure } from '../../../store/storage';
import { saveFailureNotice } from '../utils/saveFailureText';
import { SaveIndicator } from './SaveIndicator';

const saveFailureMock = vi.hoisted(() => ({
  current: null as SaveFailure | null,
}));

vi.mock('../hooks/useSaveFailure', () => ({
  useSaveFailure: () => saveFailureMock.current,
}));

const QUOTA_FAILURE: SaveFailure = {
  key: 'elektroplaner-planner-v1',
  message: 'QuotaExceededError',
  at: 1_700_000_000_000,
  kind: 'write',
  recoverable: true,
  retrying: true,
};

describe('SaveIndicator', () => {
  beforeEach(() => {
    saveFailureMock.current = null;
  });

  afterEach(() => {
    vi.useRealTimers();
    saveFailureMock.current = null;
  });

  it('shows Gespeichert in editable mode', () => {
    render(<SaveIndicator revision={[[], [], [], []]} />);
    const indicator = screen.getByTestId('save-indicator');
    expect(indicator).toHaveTextContent('Gespeichert');
    expect(indicator).not.toHaveTextContent('Schreibgeschützt');
    expect(indicator).not.toHaveAttribute('data-readonly');
  });

  it('renders error icon, Speicherfehler text, and saveFailureNotice even after 450ms elapse', () => {
    vi.useFakeTimers();
    saveFailureMock.current = QUOTA_FAILURE;

    const { rerender } = render(<SaveIndicator revision={[[], [], [], []]} />);
    const indicator = screen.getByTestId('save-indicator');
    const expectedNotice = saveFailureNotice(QUOTA_FAILURE);

    expect(indicator).toHaveTextContent('Speicherfehler');
    expect(indicator).not.toHaveTextContent('Gespeichert');
    expect(indicator).toHaveAttribute('aria-label', expectedNotice);
    expect(indicator).toHaveAttribute('title', expectedNotice);
    expect(indicator.querySelector('svg')).toHaveClass('text-destructive');

    rerender(<SaveIndicator revision={[[{ id: 'n1' }], [], [], []]} />);
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(indicator).toHaveTextContent('Speicherfehler');
    expect(indicator).not.toHaveTextContent('Gespeichert');
    expect(indicator).toHaveAttribute('aria-label', expectedNotice);
  });

  it('cancels the 450ms saved transition if a storage failure arrives before it completes', () => {
    vi.useFakeTimers();
    const initialRevision = [[], [], [], []];
    const editedRevision = [[{ id: 'n1' }], [], [], []];
    const { rerender } = render(<SaveIndicator revision={initialRevision} />);
    const indicator = screen.getByTestId('save-indicator');

    rerender(<SaveIndicator revision={editedRevision} />);
    expect(indicator).toHaveTextContent('Ungespeichert');

    act(() => {
      vi.advanceTimersByTime(200);
    });

    saveFailureMock.current = QUOTA_FAILURE;
    rerender(<SaveIndicator revision={editedRevision} />);
    expect(indicator).toHaveTextContent('Speicherfehler');

    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(indicator).toHaveTextContent('Speicherfehler');
    expect(indicator).not.toHaveTextContent('Gespeichert');
  });

  it('restores green Gespeichert state and fresh timestamp when SaveFailure clears', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T10:00:00.000Z'));

    const initialRevision = [[], [], [], []];
    const editedRevision = [[{ id: 'n1' }], [], [], []];
    const { rerender } = render(<SaveIndicator revision={initialRevision} />);
    const indicator = screen.getByTestId('save-indicator');
    expect(indicator).toHaveTextContent('Gespeichert');
    expect(indicator).toHaveAttribute('aria-label', 'Zuletzt gespeichert: gerade eben');

    // Advance 5 minutes so the old savedAt would say "vor 5 Minuten".
    act(() => {
      vi.advanceTimersByTime(5 * 60_000);
    });
    expect(indicator).toHaveAttribute('aria-label', 'Zuletzt gespeichert: vor 5 Minuten');

    saveFailureMock.current = QUOTA_FAILURE;
    rerender(<SaveIndicator revision={editedRevision} />);
    expect(indicator).toHaveTextContent('Speicherfehler');

    // Clear failure: should immediately restore Gespeichert with a fresh timestamp.
    saveFailureMock.current = null;
    rerender(<SaveIndicator revision={editedRevision} />);

    expect(indicator).toHaveTextContent('Gespeichert');
    expect(indicator).toHaveAttribute('aria-label', 'Zuletzt gespeichert: gerade eben');
    expect(indicator).toHaveAttribute('title', 'Zuletzt gespeichert: gerade eben');
    expect(indicator.querySelector('svg')).toHaveClass('text-success');
  });

  it('shows static Schreibgeschützt status in read-only mode even when revision changes or storage fails', () => {
    saveFailureMock.current = QUOTA_FAILURE;
    const { rerender } = render(<SaveIndicator revision={[[], [], [], []]} readOnly />);
    const indicator = screen.getByTestId('save-indicator');
    expect(indicator).toHaveTextContent('Schreibgeschützt');
    expect(indicator).not.toHaveTextContent('Gespeichert');
    expect(indicator).not.toHaveTextContent('Ungespeichert');
    expect(indicator).not.toHaveTextContent('Speicherfehler');
    expect(indicator).toHaveAttribute('data-readonly', 'true');
    expect(indicator).toHaveAttribute('aria-label', expect.stringContaining('Schreibgeschützte Ansicht'));

    rerender(<SaveIndicator revision={[[{ id: 'n1' }], [], [], []]} readOnly />);
    expect(screen.getByTestId('save-indicator')).toHaveTextContent('Schreibgeschützt');
    expect(screen.getByTestId('save-indicator')).not.toHaveTextContent('Ungespeichert');
    expect(screen.getByTestId('save-indicator')).not.toHaveTextContent('Speicherfehler');
  });
});
