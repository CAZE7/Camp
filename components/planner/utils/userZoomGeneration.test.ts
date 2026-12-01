import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bumpUserZoomGeneration, scheduleAutoFit } from './userZoomGeneration';

/**
 * AP-2: Verspätete automatische Einpass-Anforderungen dürfen eine Nutzer-
 * Zoomeingabe nach ihrer Planung nicht überschreiben. Deterministisch über
 * Fake-Timer; kein echter Zeitablauf.
 */
describe('scheduleAutoFit (AP-2)', () => {
  let dispatched: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    dispatched = [];
    vi.stubGlobal('window', {
      dispatchEvent: (event: Event) => {
        dispatched.push(event.type);
        return true;
      },
    });
    vi.stubGlobal(
      'CustomEvent',
      class extends Event {
        constructor(type: string) {
          super(type);
        }
      }
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('feuert den Einpass, wenn der Nutzer nach der Planung nicht gezoomt hat', () => {
    scheduleAutoFit((run) => setTimeout(run, 50));
    vi.advanceTimersByTime(50);
    expect(dispatched).toEqual(['planner-fit-view']);
  });

  it('verfällt, wenn der Nutzer zwischen Planung und Auslösung gezoomt hat', () => {
    scheduleAutoFit((run) => setTimeout(run, 50));
    bumpUserZoomGeneration();
    vi.advanceTimersByTime(50);
    expect(dispatched).toEqual([]);
  });

  it('ein Zoom vor der Planung verwirft den Einpass nicht', () => {
    bumpUserZoomGeneration();
    scheduleAutoFit((run) => setTimeout(run, 50));
    vi.advanceTimersByTime(50);
    expect(dispatched).toEqual(['planner-fit-view']);
  });

  it('zählt auch rAF-artige Planung korrekt', () => {
    scheduleAutoFit((run) => setTimeout(run, 0));
    bumpUserZoomGeneration();
    vi.advanceTimersByTime(0);
    expect(dispatched).toEqual([]);
  });
});
