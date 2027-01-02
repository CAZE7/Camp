import { useRef } from 'react';
import { act, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useDialogOpen } from './PlannerMessageSlot';
import {
  clampPointToViewport,
  computeChromeAnchoredTop,
  computeHorizontalOverflowShift,
  computeTriggerAnchoredPosition,
  useClampedPopoverPosition,
  type UseClampedPopoverPositionOptions,
} from './useClampedPopoverPosition';

function PositionHarness(props: UseClampedPopoverPositionOptions) {
  useClampedPopoverPosition(props);
  return null;
}

function DialogOpenHarness({ onRender }: { onRender?: (open: boolean) => void }) {
  const open = useDialogOpen();
  onRender?.(open);
  return null;
}

describe('useClampedPopoverPosition pure utilities', () => {
  it('computeHorizontalOverflowShift returns 0 when inside viewport and shifts left/right on overflow', () => {
    expect(computeHorizontalOverflowShift({ left: 100, right: 300 }, 768)).toBe(0);
    // 918 - (768 - 8) = 158 -> shift left by 158px
    expect(computeHorizontalOverflowShift({ left: 385, right: 918 }, 768)).toBe(-158);
    // Left overflow: -10 < 8 -> shift right by 18px
    expect(computeHorizontalOverflowShift({ left: -10, right: 190 }, 768)).toBe(18);
    // Wider than viewport: clamps left edge to margin (8 - 200 = -192)
    expect(computeHorizontalOverflowShift({ left: 200, right: 800 }, 400)).toBe(-192);
  });

  it('clampPointToViewport clamps x and y with an 8px margin', () => {
    expect(
      clampPointToViewport({
        x: 300,
        y: 420,
        width: 232,
        height: 464,
        viewportWidth: 360,
        viewportHeight: 480,
      })
    ).toEqual({ left: 120, top: 8 });

    expect(
      clampPointToViewport({ x: 2, y: 3, width: 100, height: 100, viewportWidth: 800, viewportHeight: 600 })
    ).toEqual({ left: 8, top: 8 });
  });

  it('computeTriggerAnchoredPosition anchors below trigger and clamps horizontally', () => {
    expect(
      computeTriggerAnchoredPosition({
        triggerRect: { left: 320, bottom: 52.4 },
        menuWidth: 200,
        viewportWidth: 400,
      })
    ).toEqual({ top: 56, left: 192 });

    expect(
      computeTriggerAnchoredPosition({
        triggerRect: { left: 2, bottom: 40 },
        menuWidth: 160,
        viewportWidth: 800,
      })
    ).toEqual({ top: 44, left: 8 });
  });

  it('computeChromeAnchoredTop anchors below the lowest visible chrome element', () => {
    expect(
      computeChromeAnchoredTop({
        triggerBottom: 94,
        chromeRects: [
          { height: 0, bottom: 200 }, // hidden element ignored
          { height: 40, bottom: 135 },
          { height: 32, bottom: 90 },
        ],
      })
    ).toBe(141);

    expect(computeChromeAnchoredTop({ triggerBottom: 94, chromeRects: [] })).toBe(100);
  });
});

describe('useClampedPopoverPosition hook lifecycle', () => {
  it('runs onPosition on open and repositionKey change, coalesces resize/scroll via rAF, and cancels pending frame on close', () => {
    const onPosition = vi.fn();
    const rafQueue = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextRafId;
      nextRafId += 1;
      rafQueue.set(id, cb);
      return id;
    });
    const cancelRafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      rafQueue.delete(id);
    });

    const flushRaf = () => {
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      entries.forEach(([, cb]) => cb(16));
    };

    try {
      const { rerender, unmount } = render(
        <PositionHarness open={false} onPosition={onPosition} observeScroll repositionKey="a" />
      );

      expect(onPosition).not.toHaveBeenCalled();

      rerender(<PositionHarness open onPosition={onPosition} observeScroll repositionKey="a" />);
      expect(onPosition).toHaveBeenCalledTimes(1);

      // Burst of resize + scroll events in the same frame coalesces into one rAF callback
      window.dispatchEvent(new Event('resize'));
      window.dispatchEvent(new Event('resize'));
      window.dispatchEvent(new Event('scroll'));
      expect(onPosition).toHaveBeenCalledTimes(1);
      expect(rafSpy).toHaveBeenCalledTimes(1);

      flushRaf();
      expect(onPosition).toHaveBeenCalledTimes(2);

      // Next frame schedules again
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
      expect(onPosition).toHaveBeenCalledTimes(3);

      rerender(<PositionHarness open onPosition={onPosition} observeScroll repositionKey="b" />);
      expect(onPosition).toHaveBeenCalledTimes(4);

      // Closing while a frame is pending cancels it and removes listeners
      window.dispatchEvent(new Event('resize'));
      expect(rafQueue.size).toBe(1);
      rerender(<PositionHarness open={false} onPosition={onPosition} observeScroll repositionKey="b" />);
      expect(cancelRafSpy).toHaveBeenCalledTimes(1);
      expect(rafQueue.size).toBe(0);

      window.dispatchEvent(new Event('resize'));
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
      expect(onPosition).toHaveBeenCalledTimes(4);

      unmount();
    } finally {
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
    }
  });

  it('observes resizeObserverSelector and resizeObserverTargetRef via ResizeObserver with rAF coalescing and attaches no document.body MutationObserver', () => {
    const onPosition = vi.fn();
    const chrome = document.createElement('div');
    chrome.setAttribute('data-testid', 'test-chrome-bar');
    document.body.appendChild(chrome);

    const observeSpy = vi.fn();
    const disconnectSpy = vi.fn();
    let resizeCallback: ResizeObserverCallback | null = null;
    const OriginalResizeObserver = globalThis.ResizeObserver;
    class MockResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        resizeCallback = callback;
      }
      observe = observeSpy;
      disconnect = disconnectSpy;
      unobserve = vi.fn();
    }
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

    const rafQueue: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    const mutationObserveSpy = vi.spyOn(MutationObserver.prototype, 'observe');

    function TargetRefHarness() {
      const triggerRef = useRef<HTMLButtonElement>(null);
      useClampedPopoverPosition({
        open: true,
        onPosition,
        resizeObserverSelector: '[data-testid="test-chrome-bar"]',
        resizeObserverTargetRef: triggerRef,
      });
      return <button ref={triggerRef} type="button" data-testid="test-trigger" />;
    }

    try {
      const { getByTestId, unmount } = render(<TargetRefHarness />);
      const trigger = getByTestId('test-trigger');

      expect(onPosition).toHaveBeenCalledTimes(1);
      expect(observeSpy).toHaveBeenCalledWith(trigger);
      expect(observeSpy).toHaveBeenCalledWith(chrome);
      expect(mutationObserveSpy).not.toHaveBeenCalledWith(document.body, expect.anything());

      // Multiple ResizeObserver notifications in the same frame coalesce to one onPosition call
      const fireResize = resizeCallback as ResizeObserverCallback | null;
      expect(fireResize).not.toBeNull();
      fireResize?.([], {} as ResizeObserver);
      fireResize?.([], {} as ResizeObserver);
      expect(onPosition).toHaveBeenCalledTimes(1);
      expect(rafSpy).toHaveBeenCalledTimes(1);

      act(() => {
        const queued = rafQueue.splice(0, rafQueue.length);
        queued.forEach((cb) => cb(16));
      });
      expect(onPosition).toHaveBeenCalledTimes(2);

      unmount();
      expect(disconnectSpy).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.ResizeObserver = OriginalResizeObserver;
      rafSpy.mockRestore();
      mutationObserveSpy.mockRestore();
      chrome.remove();
    }
  });

  it('records zero callbacks during 100 synthetic canvas mutations compared to a legacy document.body MutationObserver', async () => {
    const MUTATION_COUNT = 100;
    const canvasRoot = document.createElement('div');
    canvasRoot.className = 'react-flow';
    document.body.appendChild(canvasRoot);

    const mutationObserveSpy = vi.spyOn(MutationObserver.prototype, 'observe');
    const onPosition = vi.fn();
    const dialogRenderSpy = vi.fn();

    try {
      const { unmount } = render(
        <>
          <PositionHarness open onPosition={onPosition} observeScroll />
          <DialogOpenHarness onRender={dialogRenderSpy} />
        </>
      );

      expect(mutationObserveSpy).not.toHaveBeenCalledWith(document.body, expect.anything());
      onPosition.mockClear();
      dialogRenderSpy.mockClear();

      // Measure baseline legacy document.body MutationObserver callback count vs. new hooks
      let legacyBodyObserverCallbacks = 0;
      const legacyObserver = new MutationObserver(() => {
        legacyBodyObserverCallbacks += 1;
      });
      legacyObserver.observe(document.body, { childList: true, subtree: true, attributes: true });

      const querySelectorSpy = vi.spyOn(document, 'querySelector');

      try {
        await act(async () => {
          for (let i = 0; i < MUTATION_COUNT; i += 1) {
            canvasRoot.setAttribute('data-frame', String(i));
            const ghost = document.createElement('div');
            canvasRoot.appendChild(ghost);
            ghost.remove();
            await Promise.resolve();
          }
        });

        // Baseline legacy observer fires once per mutation tick (100 callbacks),
        // while the new ResizeObserver + AccessibleDialog store hooks fire 0 callbacks and 0 dialog scans.
        expect(legacyBodyObserverCallbacks).toBe(MUTATION_COUNT);
        expect(onPosition).toHaveBeenCalledTimes(0);
        expect(dialogRenderSpy).toHaveBeenCalledTimes(0);
        expect(querySelectorSpy).not.toHaveBeenCalledWith('[role="dialog"]');
      } finally {
        legacyObserver.disconnect();
        querySelectorSpy.mockRestore();
      }

      unmount();
    } finally {
      mutationObserveSpy.mockRestore();
      canvasRoot.remove();
    }
  });
});
