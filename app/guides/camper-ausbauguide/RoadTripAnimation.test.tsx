import { act, render, waitFor } from '@testing-library/react';
import { useEffect, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface ScrollTriggerConfig {
  trigger: Element;
  start: string;
  end: string;
  scrub: number;
  snap?: unknown;
  onUpdate: (self: { progress: number }) => void;
}

interface TimelineConfig {
  scrollTrigger?: ScrollTriggerConfig;
}

const gsapMocks = vi.hoisted(() => {
  const timelineTo = vi.fn();
  const timeline = vi.fn((_config?: TimelineConfig) => ({
    to: timelineTo,
  }));
  const set = vi.fn();
  const to = vi.fn();
  const registerPlugin = vi.fn();
  const lagSmoothing = vi.fn();
  const scrollTriggerCreate = vi.fn();

  return {
    timelineTo,
    timeline,
    set,
    to,
    registerPlugin,
    lagSmoothing,
    scrollTriggerCreate,
  };
});

vi.mock('gsap', () => ({
  default: {
    registerPlugin: gsapMocks.registerPlugin,
    ticker: {
      lagSmoothing: gsapMocks.lagSmoothing,
    },
    timeline: gsapMocks.timeline,
    set: gsapMocks.set,
    to: gsapMocks.to,
  },
}));

vi.mock('gsap/ScrollTrigger', () => ({
  ScrollTrigger: {
    create: gsapMocks.scrollTriggerCreate,
  },
}));

vi.mock('gsap/MotionPathPlugin', () => ({
  MotionPathPlugin: {},
}));

vi.mock('@gsap/react', () => ({
  useGSAP: (callback: () => void | (() => void)) => {
    const callbackRef = useRef(callback);
    useEffect(() => callbackRef.current(), []);
  },
}));

import RoadTripAnimation from './RoadTripAnimation';
import RoadTripAnimationLazy from './RoadTripAnimationLazy';

type MediaChangeListener = (event: MediaQueryListEvent) => void;

interface MockMediaController {
  setDesktop: (matches: boolean) => void;
  setMotionAllowed: (matches: boolean) => void;
}

function installMatchMediaMock(initial: { desktop: boolean; motionAllowed: boolean }): MockMediaController {
  const state = { ...initial };
  const listenersByQuery = new Map<string, Set<MediaChangeListener>>();

  const getMatches = (query: string): boolean => {
    if (query === '(min-width: 1024px)') return state.desktop;
    if (query === '(prefers-reduced-motion: no-preference)') return state.motionAllowed;
    if (query === '(prefers-reduced-motion: reduce)') return !state.motionAllowed;
    return false;
  };

  const notify = (query: string) => {
    const listeners = listenersByQuery.get(query);
    if (!listeners) return;
    const event = { matches: getMatches(query), media: query } as MediaQueryListEvent;
    for (const listener of listeners) {
      listener(event);
    }
  };

  const matchMediaMock = vi.fn((query: string): MediaQueryList => {
    let listeners = listenersByQuery.get(query);
    if (!listeners) {
      listeners = new Set<MediaChangeListener>();
      listenersByQuery.set(query, listeners);
    }

    return {
      get matches() {
        return getMatches(query);
      },
      media: query,
      onchange: null,
      addEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
        if (type === 'change' && typeof listener === 'function') {
          listeners.add(listener as MediaChangeListener);
        }
      }),
      removeEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
        if (type === 'change' && typeof listener === 'function') {
          listeners.delete(listener as MediaChangeListener);
        }
      }),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(() => true),
    };
  });

  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: matchMediaMock,
  });

  return {
    setDesktop(matches: boolean) {
      state.desktop = matches;
      notify('(min-width: 1024px)');
    },
    setMotionAllowed(matches: boolean) {
      state.motionAllowed = matches;
      notify('(prefers-reduced-motion: no-preference)');
      notify('(prefers-reduced-motion: reduce)');
    },
  };
}

function renderInsideGuidePage(ui: React.ReactElement) {
  return render(
    <div id="ausbau-page">
      {ui}
      <h2>Kapitel 1</h2>
      <h3>Unterkapitel 1.1</h3>
      <h2>Kapitel 2</h2>
    </div>
  );
}

type SvgElementWithTotalLength = SVGElement & { getTotalLength?: () => number };

function installSvgGetTotalLengthMock(length = 1000): () => void {
  const proto = SVGElement.prototype as SvgElementWithTotalLength;
  const original = proto.getTotalLength;
  proto.getTotalLength = vi.fn(() => length);
  return () => {
    proto.getTotalLength = original;
  };
}

describe('RoadTripAnimation', () => {
  let restoreSvgMock: (() => void) | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    restoreSvgMock = installSvgGetTotalLengthMock(1000);
  });

  afterEach(() => {
    restoreSvgMock?.();
    vi.useRealTimers();
  });

  it('creates a passive scrub timeline without ScrollTrigger snap on desktop viewports', () => {
    installMatchMediaMock({ desktop: true, motionAllowed: true });

    renderInsideGuidePage(<RoadTripAnimation />);

    expect(gsapMocks.timeline).toHaveBeenCalledTimes(1);
    const timelineConfig = gsapMocks.timeline.mock.calls[0]?.[0];
    expect(timelineConfig?.scrollTrigger).toBeDefined();
    expect(timelineConfig?.scrollTrigger?.scrub).toBe(2);
    expect(timelineConfig?.scrollTrigger?.start).toBe('top top');
    expect(timelineConfig?.scrollTrigger?.end).toBe('bottom bottom');
    expect(timelineConfig?.scrollTrigger).not.toHaveProperty('snap');

    // Per-chapter scale triggers remain active for the 3 h2/h3 headings
    expect(gsapMocks.scrollTriggerCreate).toHaveBeenCalledTimes(3);
  });

  it('skips GSAP setup below 1024 px viewports', () => {
    installMatchMediaMock({ desktop: false, motionAllowed: true });

    const { container } = renderInsideGuidePage(<RoadTripAnimation />);

    expect(gsapMocks.timeline).not.toHaveBeenCalled();
    expect(gsapMocks.set).not.toHaveBeenCalled();
    expect(gsapMocks.scrollTriggerCreate).not.toHaveBeenCalled();

    const camper = container.querySelector<HTMLElement>('.road-trip-camper');
    expect(camper?.style.opacity).toBe('0');
  });

  it('skips GSAP setup when prefers-reduced-motion is enabled', () => {
    installMatchMediaMock({ desktop: true, motionAllowed: false });

    const { container } = renderInsideGuidePage(<RoadTripAnimation />);

    expect(gsapMocks.timeline).not.toHaveBeenCalled();
    expect(gsapMocks.set).not.toHaveBeenCalled();
    expect(gsapMocks.scrollTriggerCreate).not.toHaveBeenCalled();

    const camper = container.querySelector<HTMLElement>('.road-trip-camper');
    expect(camper?.style.opacity).toBe('0');
  });

  it('caches DOM nodes outside onUpdate and only spawns gsap.to tweens on threshold crossings', () => {
    installMatchMediaMock({ desktop: true, motionAllowed: true });

    const { container } = renderInsideGuidePage(<RoadTripAnimation />);
    const animationContainer = container.querySelector('.road-trip-animation');
    expect(animationContainer).not.toBeNull();

    const onUpdate = gsapMocks.timeline.mock.calls[0]?.[0]?.scrollTrigger?.onUpdate;
    expect(onUpdate).toBeTypeOf('function');

    // Clear initial reveal tween call before exercising onUpdate
    gsapMocks.to.mockClear();
    gsapMocks.set.mockClear();

    const docQuerySpy = vi.spyOn(document, 'querySelectorAll');
    const containerQuerySpy = vi.spyOn(animationContainer!, 'querySelectorAll');

    // Below all thresholds (0.3, 0.6, 0.7): no gsap.to calls
    onUpdate!({ progress: 0.1 });
    onUpdate!({ progress: 0.25 });
    expect(gsapMocks.to).not.toHaveBeenCalled();

    // Cross first landmark threshold (0.3) once; subsequent ticks do not re-trigger
    onUpdate!({ progress: 0.35 });
    onUpdate!({ progress: 0.45 });
    onUpdate!({ progress: 0.55 });
    expect(gsapMocks.to).toHaveBeenCalledTimes(1);
    expect(gsapMocks.to.mock.calls[0]?.[1]).toMatchObject({ opacity: 1, duration: 0.5, force3D: true });

    // Cross second landmark (0.6) and headlights (0.7) once each
    onUpdate!({ progress: 0.65 });
    onUpdate!({ progress: 0.75 });
    onUpdate!({ progress: 0.9 });
    expect(gsapMocks.to).toHaveBeenCalledTimes(3);
    expect(gsapMocks.to.mock.calls[1]?.[1]).toMatchObject({ opacity: 1, duration: 0.5, force3D: true });
    expect(gsapMocks.to.mock.calls[2]?.[1]).toMatchObject({ opacity: 1, duration: 0.3, force3D: true });

    // Scroll back below 0.7 and 0.6: headlights and second landmark fade out once; first stays visible
    onUpdate!({ progress: 0.5 });
    onUpdate!({ progress: 0.4 });
    expect(gsapMocks.to).toHaveBeenCalledTimes(5);
    expect(gsapMocks.to.mock.calls[3]?.[1]).toMatchObject({ opacity: 0, duration: 0.3, force3D: true });
    expect(gsapMocks.to.mock.calls[4]?.[1]).toMatchObject({ opacity: 0, duration: 0.5, force3D: true });

    // Zero DOM queries inside onUpdate
    expect(docQuerySpy).not.toHaveBeenCalled();
    expect(containerQuerySpy).not.toHaveBeenCalled();

    docQuerySpy.mockRestore();
    containerQuerySpy.mockRestore();
  });

  it('clears pending scrollTimeout and removes scroll listener on unmount', () => {
    vi.useFakeTimers();
    installMatchMediaMock({ desktop: true, motionAllowed: true });

    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const removeListenerSpy = vi.spyOn(window, 'removeEventListener');

    const { unmount } = renderInsideGuidePage(<RoadTripAnimation />);

    window.dispatchEvent(new Event('scroll'));
    clearTimeoutSpy.mockClear();

    unmount();

    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
    expect(removeListenerSpy).toHaveBeenCalledWith('scroll', expect.any(Function));

    vi.runAllTimers();
    clearTimeoutSpy.mockRestore();
    removeListenerSpy.mockRestore();
  });
});

describe('RoadTripAnimationLazy', () => {
  let restoreSvgMock: (() => void) | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    restoreSvgMock = installSvgGetTotalLengthMock(1000);
  });

  afterEach(() => {
    restoreSvgMock?.();
  });

  it('renders only the aria-hidden placeholder and defers loading on mobile viewports', async () => {
    installMatchMediaMock({ desktop: false, motionAllowed: true });

    const { container } = renderInsideGuidePage(<RoadTripAnimationLazy />);

    await Promise.resolve();

    expect(container.querySelector('.road-trip-animation')).toBeNull();
    expect(container.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(gsapMocks.timeline).not.toHaveBeenCalled();
  });

  it('renders only the placeholder when prefers-reduced-motion is enabled on desktop', async () => {
    installMatchMediaMock({ desktop: true, motionAllowed: false });

    const { container } = renderInsideGuidePage(<RoadTripAnimationLazy />);

    await Promise.resolve();

    expect(container.querySelector('.road-trip-animation')).toBeNull();
    expect(container.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(gsapMocks.timeline).not.toHaveBeenCalled();
  });

  it('loads on desktop and cleanly unmounts when resizing to mobile or enabling reduced motion', async () => {
    const media = installMatchMediaMock({ desktop: true, motionAllowed: true });

    const { container } = renderInsideGuidePage(<RoadTripAnimationLazy />);

    await waitFor(() => {
      expect(container.querySelector('.road-trip-animation')).not.toBeNull();
    });
    expect(gsapMocks.timeline).toHaveBeenCalledTimes(1);

    // Resize to mobile: unmounts animation and renders placeholder
    act(() => {
      media.setDesktop(false);
    });
    expect(container.querySelector('.road-trip-animation')).toBeNull();
    expect(container.querySelector('[aria-hidden="true"]')).not.toBeNull();

    // Resize back to desktop: remounts animation
    act(() => {
      media.setDesktop(true);
    });
    await waitFor(() => {
      expect(container.querySelector('.road-trip-animation')).not.toBeNull();
    });

    // Enable reduced motion: unmounts animation
    act(() => {
      media.setMotionAllowed(false);
    });
    expect(container.querySelector('.road-trip-animation')).toBeNull();
  });
});
