/**
 * AP-2: Eine einzige Zuständigkeit für automatische Einpass-Aufträge.
 * Frames werden manuell gesteuert (keine Zeit, kein sleep).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  cancelAutoFit,
  currentUserViewportGeneration,
  noteUserViewportChange,
  requestAutoFit,
  requestFullFit,
  resetViewportIntentForTests,
} from './viewportIntent';

let frames: Array<() => void> = [];
let timers: Array<{ at: number; run: () => void }> = [];
let clock = 0;
let fits: Array<unknown> = [];
const onFit = (event: Event) => fits.push((event as CustomEvent).detail ?? null);

function flushFrames(): void {
  const queued = frames;
  frames = [];
  queued.forEach((run) => run());
}
function advance(ms: number): void {
  clock += ms;
  const due = timers.filter((t) => t.at <= clock);
  timers = timers.filter((t) => t.at > clock);
  due.forEach((t) => t.run());
}

beforeEach(() => {
  frames = [];
  timers = [];
  clock = 0;
  fits = [];
  resetViewportIntentForTests();
  window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
    frames.push(() => cb(0));
    return frames.length;
  }) as typeof window.requestAnimationFrame;
  window.cancelAnimationFrame = (() => {
    frames = [];
  }) as typeof window.cancelAnimationFrame;
  window.setTimeout = ((cb: () => void, ms: number) => {
    timers.push({ at: clock + ms, run: cb });
    return timers.length as unknown as ReturnType<typeof setTimeout>;
  }) as unknown as typeof window.setTimeout;
  window.clearTimeout = (() => undefined) as typeof window.clearTimeout;
  window.addEventListener('planner-fit-view', onFit);
});

afterEach(() => {
  window.removeEventListener('planner-fit-view', onFit);
  resetViewportIntentForTests();
});

describe('viewportIntent — automatischer Einpass (AP-2)', () => {
  it('feuert genau einen automatischen Einpass pro Burst', () => {
    requestAutoFit();
    requestAutoFit();
    requestAutoFit({ since: currentUserViewportGeneration() });
    flushFrames();
    expect(fits).toEqual([null]);
  });

  it('verwirft den Einpass, wenn der Nutzer vor dem Frame gezoomt hat', () => {
    requestAutoFit();
    noteUserViewportChange();
    flushFrames();
    expect(fits).toEqual([]);
  });

  it('respektiert einen Zoom seit dem frühesten Auftrag, auch wenn ein späterer Auftrag neu ist', () => {
    requestAutoFit({ since: currentUserViewportGeneration() }); // Layout-Start
    noteUserViewportChange(); // Nutzer zoomt während des Layouts
    requestAutoFit(); // Abschluss: neuer Stand, aber frühester gewinnt
    flushFrames();
    expect(fits).toEqual([]);
  });

  it('feuert ohne Nutzerzoom trotz Zusammenlegung genau einmal', () => {
    requestAutoFit({ since: currentUserViewportGeneration() });
    requestAutoFit();
    flushFrames();
    expect(fits).toHaveLength(1);
  });

  it('unterstützt eine Verzögerung über Timer (Einstieg)', () => {
    requestAutoFit({ delayMs: 50 });
    advance(49);
    expect(fits).toEqual([]);
    advance(1);
    expect(fits).toEqual([null]);
  });

  it('ein Nutzerzoom während der Verzögerung verwirft den Timer-Einpass', () => {
    requestAutoFit({ delayMs: 50 });
    noteUserViewportChange();
    advance(50);
    expect(fits).toEqual([]);
  });

  it('cancelAutoFit hebt einen wartenden Einpass auf', () => {
    requestAutoFit();
    cancelAutoFit();
    flushFrames();
    expect(fits).toEqual([]);
  });

  it('die bewusste Gesamtübersicht wirkt sofort, auch nach einem Nutzerzoom', () => {
    requestAutoFit();
    noteUserViewportChange();
    requestFullFit();
    expect(fits).toEqual([{ full: true }]);
    flushFrames();
    expect(fits).toEqual([{ full: true }]); // der automatische Auftrag ist verdrängt
  });

  it('Nutzer-Generation zählt nur echte Nutzeränderungen', () => {
    const before = currentUserViewportGeneration();
    noteUserViewportChange();
    expect(currentUserViewportGeneration()).toBe(before + 1);
  });
});

describe('viewportIntent — synchron ausgeführte Frames (Regression)', () => {
  it('ein sofort ausgeführter Frame blockiert spätere Einpässe nicht', () => {
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    }) as typeof window.requestAnimationFrame;
    requestAutoFit();
    expect(fits).toEqual([null]);
    requestAutoFit();
    expect(fits).toEqual([null, null]);
  });
});
