import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useClipboardCopy } from './useClipboardCopy';

describe('useClipboardCopy', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('copies text, announces live-region status with repeat deduping, and resets copiedTarget after 2500 ms', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const { result } = renderHook(() => useClipboardCopy<'markdown' | 'json'>());

    await act(async () => {
      const ok = await result.current.copy({
        target: 'markdown',
        text: '# Plan',
        statusMessage: 'Kopiert.',
        errorMessage: 'Fehler',
      });
      expect(ok).toBe(true);
    });

    expect(writeText).toHaveBeenCalledWith('# Plan');
    expect(result.current.copiedTarget).toBe('markdown');
    expect(result.current.statusMessage).toBe('Kopiert.');
    expect(result.current.error).toBeNull();
    expect(result.current.fallbackText).toBe('');

    // Repeating the same message appends a non-breaking space so screen readers re-announce.
    await act(async () => {
      await result.current.copy({
        target: 'markdown',
        text: '# Plan',
        statusMessage: 'Kopiert.',
        errorMessage: 'Fehler',
      });
    });
    expect(result.current.statusMessage).toBe('Kopiert.\u00A0');

    act(() => {
      vi.advanceTimersByTime(2499);
    });
    expect(result.current.copiedTarget).toBe('markdown');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.copiedTarget).toBeNull();
  });

  it('handles clipboard errors with distinct fallbackText, clears statusMessage, and invokes onError', async () => {
    const failure = new Error('permission denied');
    const writeText = vi.fn().mockRejectedValue(failure);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const onError = vi.fn();

    const { result } = renderHook(() => useClipboardCopy<'json'>());

    await act(async () => {
      const ok = await result.current.copy({
        target: 'json',
        text: '```json\n{}\n```',
        fallbackText: 'raw-fallback',
        statusMessage: 'Erfolg',
        errorMessage: 'Kopieren nicht möglich',
        onError,
      });
      expect(ok).toBe(false);
    });

    expect(result.current.copiedTarget).toBeNull();
    expect(result.current.statusMessage).toBe('');
    expect(result.current.error).toBe('Kopieren nicht möglich');
    expect(result.current.fallbackText).toBe('raw-fallback');
    expect(onError).toHaveBeenCalledWith(failure);
  });

  it('handles missing navigator.clipboard and falls back to clipboard text when fallbackText is omitted', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });

    const { result } = renderHook(() => useClipboardCopy<'url'>());

    await act(async () => {
      const ok = await result.current.copy({
        target: 'url',
        text: 'https://example.test/#plan=abc',
        errorMessage: 'Nicht verfügbar',
      });
      expect(ok).toBe(false);
    });

    expect(result.current.error).toBe('Nicht verfügbar');
    expect(result.current.fallbackText).toBe('https://example.test/#plan=abc');
  });

  it('supports clearCopied(target) and reset()', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const { result } = renderHook(() => useClipboardCopy<'url' | 'markdown'>());

    await act(async () => {
      await result.current.copy({
        target: 'url',
        text: 'https://example.test',
        statusMessage: 'Link kopiert.',
        errorMessage: 'Fehler',
      });
    });

    // Clearing a different target leaves 'url' intact.
    act(() => {
      result.current.clearCopied('markdown');
    });
    expect(result.current.copiedTarget).toBe('url');

    act(() => {
      result.current.clearCopied('url');
    });
    expect(result.current.copiedTarget).toBeNull();

    act(() => {
      result.current.reset();
    });
    expect(result.current.statusMessage).toBe('');
    expect(result.current.error).toBeNull();
    expect(result.current.fallbackText).toBe('');
  });
});
