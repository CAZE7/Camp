import { act, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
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
  it('runs onPosition on open, resize, capture scroll, repositionKey change, and cleans up on close', () => {
    const onPosition = vi.fn();
    const { rerender, unmount } = render(
      <PositionHarness open={false} onPosition={onPosition} observeScroll repositionKey="a" />
    );

    expect(onPosition).not.toHaveBeenCalled();

    rerender(<PositionHarness open onPosition={onPosition} observeScroll repositionKey="a" />);
    expect(onPosition).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event('resize'));
    expect(onPosition).toHaveBeenCalledTimes(2);

    window.dispatchEvent(new Event('scroll'));
    expect(onPosition).toHaveBeenCalledTimes(3);

    rerender(<PositionHarness open onPosition={onPosition} observeScroll repositionKey="b" />);
    expect(onPosition).toHaveBeenCalledTimes(4);

    rerender(<PositionHarness open={false} onPosition={onPosition} observeScroll repositionKey="b" />);
    window.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new Event('scroll'));
    expect(onPosition).toHaveBeenCalledTimes(4);

    unmount();
  });

  it('subscribes and disconnects MutationObserver and ResizeObserver when configured', async () => {
    const onPosition = vi.fn();
    const chrome = document.createElement('div');
    chrome.setAttribute('data-testid', 'test-chrome-bar');
    document.body.appendChild(chrome);

    const observeSpy = vi.fn();
    const disconnectSpy = vi.fn();
    const OriginalResizeObserver = globalThis.ResizeObserver;
    class MockResizeObserver {
      observe = observeSpy;
      disconnect = disconnectSpy;
      unobserve = vi.fn();
    }
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

    try {
      const { unmount } = render(
        <PositionHarness
          open
          onPosition={onPosition}
          observeMutations
          resizeObserverSelector='[data-testid="test-chrome-bar"]'
        />
      );

      expect(onPosition).toHaveBeenCalledTimes(1);
      expect(observeSpy).toHaveBeenCalledWith(chrome);

      await act(async () => {
        chrome.setAttribute('data-state', 'updated');
        await Promise.resolve();
      });
      expect(onPosition).toHaveBeenCalledTimes(2);

      unmount();
      expect(disconnectSpy).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.ResizeObserver = OriginalResizeObserver;
      chrome.remove();
    }
  });
});
