import { describe, expect, it } from 'vitest';
import { usePlannerStore } from '../usePlannerStore';

describe('uiSlice initial state', () => {
  it('defaults isInspectorOpen to false so the lazy inspector stays unmounted on initial empty load', () => {
    expect(usePlannerStore.getInitialState().isInspectorOpen).toBe(false);
  });
});
