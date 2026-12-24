import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COARSE_POINTER_QUERY, MOBILE_QUERY, useCoarsePointer, useMediaQuery } from './useMediaCapabilities';

type ChangeListener = (event: { matches: boolean; media: string }) => void;

interface MockMediaController {
  mql: {
    matches: boolean;
    media: string;
    addEventListener: ReturnType<typeof vi.fn>;
    removeEventListener: ReturnType<typeof vi.fn>;
  };
  emit: (nextMatches: boolean) => void;
}

function createMockMatchMedia(initialByQuery: Record<string, boolean> = {}) {
  const controllers = new Map<string, MockMediaController>();

  const spy = vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => {
    let matches = initialByQuery[query] ?? false;
    const listeners = new Set<ChangeListener>();

    const addEventListener = vi.fn((event: string, listener: ChangeListener) => {
      if (event === 'change') listeners.add(listener);
    });
    const removeEventListener = vi.fn((event: string, listener: ChangeListener) => {
      if (event === 'change') listeners.delete(listener);
    });

    const mql = {
      get matches() {
        return matches;
      },
      media: query,
      addEventListener,
      removeEventListener,
    };

    const controller: MockMediaController = {
      mql,
      emit(nextMatches: boolean) {
        matches = nextMatches;
        for (const listener of listeners) {
          act(() => {
            listener({ matches, media: query });
          });
        }
      },
    };
    controllers.set(query, controller);
    return mql as unknown as MediaQueryList;
  });
  spy.mockClear();

  return {
    spy,
    getController(query: string) {
      return controllers.get(query);
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useMediaCapabilities', () => {
  it('reads initial match state and updates reactively on change events', () => {
    const media = createMockMatchMedia({ [MOBILE_QUERY]: true });

    const { result, unmount } = renderHook(() => useMediaQuery(MOBILE_QUERY));
    expect(result.current).toBe(true);

    const controller = media.getController(MOBILE_QUERY);
    expect(controller).toBeDefined();
    expect(controller!.mql.addEventListener).toHaveBeenCalledTimes(1);
    expect(controller!.mql.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));

    controller!.emit(false);
    expect(result.current).toBe(false);

    controller!.emit(true);
    expect(result.current).toBe(true);

    unmount();
    expect(controller!.mql.removeEventListener).toHaveBeenCalledTimes(1);
    expect(controller!.mql.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function));
  });

  it('reuses a shared registry entry across subscribers and cleans up only after final unmount', () => {
    const media = createMockMatchMedia({ [COARSE_POINTER_QUERY]: false });

    const first = renderHook(() => useCoarsePointer());
    const second = renderHook(() => useMediaQuery(COARSE_POINTER_QUERY));

    expect(media.spy).toHaveBeenCalledTimes(1);
    expect(media.spy).toHaveBeenCalledWith(COARSE_POINTER_QUERY);

    const controller = media.getController(COARSE_POINTER_QUERY)!;
    expect(controller.mql.addEventListener).toHaveBeenCalledTimes(1);
    expect(first.result.current).toBe(false);
    expect(second.result.current).toBe(false);

    controller.emit(true);
    expect(first.result.current).toBe(true);
    expect(second.result.current).toBe(true);

    // Unmounting the first subscriber must keep the shared listener active.
    first.unmount();
    expect(controller.mql.removeEventListener).not.toHaveBeenCalled();

    controller.emit(false);
    expect(second.result.current).toBe(false);

    // Unmounting the last subscriber removes the listener and evicts the registry entry.
    second.unmount();
    expect(controller.mql.removeEventListener).toHaveBeenCalledTimes(1);

    // Re-mounting after final unmount creates a fresh MediaQueryList subscription.
    const third = renderHook(() => useCoarsePointer());
    expect(media.spy).toHaveBeenCalledTimes(2);
    third.unmount();
  });

  it('falls back to false when window.matchMedia is unavailable', () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: undefined,
    });

    try {
      const { result, unmount } = renderHook(() => useMediaQuery('(min-width: 1024px)'));
      expect(result.current).toBe(false);
      unmount();
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(window, 'matchMedia', originalDescriptor);
      }
    }
  });
});
