import { describe, expect, it } from 'vitest';
import { formatLiveRegionMessage } from './liveRegionMessage';

describe('formatLiveRegionMessage', () => {
  it('returns the base message when current message differs or is empty', () => {
    expect(formatLiveRegionMessage('1 Element gelöscht.')).toBe('1 Element gelöscht.');
    expect(formatLiveRegionMessage('1 Element gelöscht.', null)).toBe('1 Element gelöscht.');
    expect(formatLiveRegionMessage('1 Element gelöscht.', '')).toBe('1 Element gelöscht.');
    expect(formatLiveRegionMessage('1 Element gelöscht.', 'Andere Meldung.')).toBe('1 Element gelöscht.');
  });

  it('toggles a trailing NBSP when the same message repeats consecutively', () => {
    const first = formatLiveRegionMessage('1 Element gelöscht.', null);
    const second = formatLiveRegionMessage('1 Element gelöscht.', first);
    const third = formatLiveRegionMessage('1 Element gelöscht.', second);

    expect(first).toBe('1 Element gelöscht.');
    expect(second).toBe('1 Element gelöscht.\u00A0');
    expect(third).toBe('1 Element gelöscht.');
  });
});
