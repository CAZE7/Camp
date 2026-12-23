import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createDebouncedStorage,
  getSaveFailure,
  isEmptyPlannerSnapshot,
  resetSaveFailure,
  scheduleDeferredWrite,
  subscribeSaveFailure,
} from './storage';

describe('createDebouncedStorage', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('fasst mehrere setItem-Aufrufe zu einem Schreibvorgang zusammen', () => {
    const writes: Array<[string, string]> = [];
    const storage = createDebouncedStorage(() => ({
      getItem: () => null,
      setItem: (k, v) => {
        writes.push([k, v]);
      },
      removeItem: () => undefined,
    }));

    storage.setItem('plan', '{v:1}');
    storage.setItem('plan', '{v:2}');
    storage.setItem('plan', '{v:3}');
    expect(writes).toHaveLength(0);
    vi.advanceTimersByTime(200);
    expect(writes).toHaveLength(1);
    expect(writes[0]![0]).toBe('plan');
    expect(writes[0]![1]).toBe('{v:3}');
  });

  it('schreibt nach der Debounce-Zeit den Wert', () => {
    const writes: string[] = [];
    const storage = createDebouncedStorage(
      () => ({
        getItem: () => null,
        setItem: (_k, v) => {
          writes.push(v);
        },
        removeItem: () => undefined,
      }),
      100
    );
    storage.setItem('k', 'a');
    expect(writes).toHaveLength(0);
    vi.advanceTimersByTime(50);
    expect(writes).toHaveLength(0);
    vi.advanceTimersByTime(50);
    expect(writes).toEqual(['a']);
  });

  it('wirft nicht, wenn der Flush nach dem Wegfall von `window` feuert', () => {
    // Produktionsgetreu: `plannerDebouncedStorage` liest `window.localStorage`
    // im Flush. Läuft der Timer nach dem Abräumen der Seite (oder nach dem
    // jsdom-Teardown einer Testdatei) los, existiert `window` nicht mehr.
    const storage = createDebouncedStorage(() => {
      if (typeof window === 'undefined') throw new ReferenceError('window is not defined');
      return { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
    });
    storage.setItem('plan', '{v:1}');

    vi.stubGlobal('window', undefined);
    try {
      expect(() => vi.advanceTimersByTime(200)).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('gibt getItem unverzögert durch', () => {
    const storage = createDebouncedStorage(() => ({
      getItem: (k) => (k === 'plan' ? '{stored}' : null),
      setItem: () => undefined,
      removeItem: () => undefined,
    }));
    expect(storage.getItem('plan')).toBe('{stored}');
  });

  it('löscht unverzögert', () => {
    const removed: string[] = [];
    const storage = createDebouncedStorage(() => ({
      getItem: () => null,
      setItem: () => undefined,
      removeItem: (k) => {
        removed.push(k);
      },
    }));
    storage.removeItem('plan');
    expect(removed).toEqual(['plan']);
  });

  it('schreibt einen von außen geleerten Schlüssel nicht zurück', () => {
    const values = new Map<string, string>([['plan', '{alt}']]);
    const cleared: string[] = [];
    const storage = createDebouncedStorage(
      () => ({
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => {
          values.set(key, value);
        },
        removeItem: (key) => {
          values.delete(key);
        },
      }),
      200,
      (key) => cleared.push(key)
    );
    expect(storage.getItem('plan')).toBe('{alt}');
    values.delete('plan');
    storage.setItem('plan', '{noch-im-speicher}');
    vi.advanceTimersByTime(200);
    expect(values.has('plan')).toBe(false);
    expect(cleared).toEqual(['plan']);
  });
});

/**
 * AUDIT D3 — ein fehlgeschlagener Schreibvorgang darf nicht still sein.
 *
 * Vorher: `pending.forEach((value, key) => storage.setItem(key, value))` ohne
 * try/catch, danach `pending.clear()`. Ein QuotaExceededError brach den Flush
 * ab, der ausstehende Plan-Stand war weg, und der Nutzer sah einen Plan, der
 * nie gespeichert wurde.
 */
describe('createDebouncedStorage — Fehlerbehandlung (AUDIT D3)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetSaveFailure();
  });
  afterEach(() => {
    vi.useRealTimers();
    resetSaveFailure();
  });

  const quotaError = () => {
    const error = new Error('The quota has been exceeded.');
    error.name = 'QuotaExceededError';
    return error;
  };

  it('wirft nicht aus dem Debounce-Timer heraus und behält den Wert', () => {
    let failing = true;
    const written: string[] = [];
    const storage = createDebouncedStorage(() => ({
      getItem: () => null,
      setItem: (_key, value) => {
        if (failing) throw quotaError();
        written.push(value);
      },
      removeItem: () => undefined,
    }));

    storage.setItem('plan', '{v:1}');
    expect(() => vi.advanceTimersByTime(200)).not.toThrow();
    expect(written).toEqual([]); // noch nicht geschrieben …

    // … aber auch nicht weggeworfen: Sobald der Speicher wieder geht, landet
    // derselbe Wert beim nächsten Flush.
    failing = false;
    storage.setItem('plan', '{v:2}');
    vi.advanceTimersByTime(200);
    expect(written).toEqual(['{v:2}']);
  });

  it('ein voller Key blockiert die übrigen Keys nicht', () => {
    const written: string[] = [];
    const storage = createDebouncedStorage(() => ({
      getItem: () => null,
      setItem: (key, value) => {
        if (key === 'plan') throw quotaError();
        written.push(`${key}=${value}`);
      },
      removeItem: () => undefined,
    }));

    storage.setItem('plan', '{v:1}');
    storage.setItem('ui', '{panel:true}');
    expect(() => vi.advanceTimersByTime(200)).not.toThrow();
    expect(written).toEqual(['ui={panel:true}']);
  });

  it('meldet den Fehlschlag über das saveFailed-Signal und nimmt ihn zurück', () => {
    let failing = true;
    const storage = createDebouncedStorage(() => ({
      getItem: () => null,
      setItem: () => {
        if (failing) throw quotaError();
      },
      removeItem: () => undefined,
    }));
    const seen: (string | null)[] = [];
    subscribeSaveFailure((failure) => seen.push(failure ? failure.message : null));

    expect(getSaveFailure()).toBeNull();

    storage.setItem('plan', '{v:1}');
    vi.advanceTimersByTime(200);
    expect(getSaveFailure()).not.toBeNull();
    expect(getSaveFailure()!.key).toBe('plan');
    expect(getSaveFailure()!.message).toContain('QuotaExceededError');

    // Zweiter Fehlschlag derselben Art flackert nicht durch die UI …
    storage.setItem('plan', '{v:2}');
    vi.advanceTimersByTime(200);
    expect(seen.filter((entry) => entry !== null)).toHaveLength(1);

    // … und ein erfolgreicher Schreibvorgang nimmt die Meldung zurück.
    failing = false;
    storage.setItem('plan', '{v:3}');
    vi.advanceTimersByTime(200);
    expect(getSaveFailure()).toBeNull();
    expect(seen.at(-1)).toBeNull();
  });

  it('meldet einen nicht erreichbaren Storage statt den Wert zu verwerfen', () => {
    const storage = createDebouncedStorage(() => {
      throw new Error('localStorage is disabled');
    });
    storage.setItem('plan', '{v:1}');
    expect(() => vi.advanceTimersByTime(200)).not.toThrow();
    expect(getSaveFailure()?.key).toBe('(storage)');
  });

  it('flusht bei visibilitychange → hidden (mobil der letzte sichere Zeitpunkt)', () => {
    const written: string[] = [];
    // Realistischer Speicher: liest zurück, was geschrieben wurde (Compare-and-set).
    const values = new Map<string, string>();
    const storage = createDebouncedStorage(() => ({
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => {
        written.push(value);
        values.set(key, value);
      },
      removeItem: (key) => {
        values.delete(key);
      },
    }));

    storage.setItem('plan', '{v:1}');
    expect(written).toEqual([]);

    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    try {
      document.dispatchEvent(new Event('visibilitychange'));
    } finally {
      hidden.mockRestore();
    }
    expect(written).toEqual(['{v:1}']);

    // Sichtbar = kein Flush (sonst würde jeder Tab-Wechsel schreiben).
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    try {
      storage.setItem('plan', '{v:2}');
      document.dispatchEvent(new Event('visibilitychange'));
    } finally {
      visible.mockRestore();
    }
    expect(written).toEqual(['{v:1}']);
    vi.advanceTimersByTime(200);
    expect(written).toEqual(['{v:1}', '{v:2}']);
  });
});

/**
 * AP-3 — Frischstart-Race: Ein ausstehender Stand der Ausgangsseite (z. B. der
 * Leerstand beim allerersten Besuch) darf beim Verlassen der Seite keinen Wert
 * überschreiben, den inzwischen jemand anderes im Speicher abgelegt hat.
 */
describe('createDebouncedStorage — Compare-and-set gegen die Basis (AP-3)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('schreibt den Leerstand einer Erstbesuch-Seite nicht über einen danach gesetzten Plan', () => {
    const values = new Map<string, string>();
    const storage = createDebouncedStorage(() => ({
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => {
        values.set(key, value);
      },
      removeItem: (key) => {
        values.delete(key);
      },
    }));
    expect(storage.getItem('plan')).toBeNull(); // Erstbesuch: Basis = nichts
    storage.setItem('plan', '{"nodes":[]}'); // Leerstand, Flush noch ausstehend
    values.set('plan', '{"nodes":[{"id":"fremd"}]}'); // externer Stand
    vi.advanceTimersByTime(200);
    expect(values.get('plan')).toBe('{"nodes":[{"id":"fremd"}]}');
  });

  it('schreibt beim Erstbesuch normal, solange der Speicher leer bleibt', () => {
    const values = new Map<string, string>();
    const storage = createDebouncedStorage(() => ({
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => {
        values.set(key, value);
      },
      removeItem: (key) => {
        values.delete(key);
      },
    }));
    expect(storage.getItem('plan')).toBeNull();
    storage.setItem('plan', '{"nodes":[]}');
    vi.advanceTimersByTime(200);
    expect(values.get('plan')).toBe('{"nodes":[]}');
  });

  it('nach einer externen Änderung schreibt die Seite eigene neue Stände wieder', () => {
    const values = new Map<string, string>([['plan', '{"alt":true}']]);
    const storage = createDebouncedStorage(
      () => ({
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => {
          values.set(key, value);
        },
        removeItem: (key) => {
          values.delete(key);
        },
      }),
      200,
      undefined,
      undefined,
      () => true
    );
    expect(storage.getItem('plan')).toBe('{"alt":true}');
    values.set('plan', '{"extern":true}');
    storage.setItem('plan', '{"verworfen":true}');
    vi.advanceTimersByTime(200);
    expect(values.get('plan')).toBe('{"extern":true}');
    storage.setItem('plan', '{"neu":true}');
    vi.advanceTimersByTime(200);
    expect(values.get('plan')).toBe('{"neu":true}');
  });

  it('eine eigene Schreibung aktualisiert die Basis, ein späterer Flush bleibt erlaubt', () => {
    const values = new Map<string, string>();
    const writes: string[] = [];
    const storage = createDebouncedStorage(() => ({
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => {
        writes.push(value);
        values.set(key, value);
      },
      removeItem: (key) => {
        values.delete(key);
      },
    }));
    expect(storage.getItem('plan')).toBeNull();
    storage.setItem('plan', '{"eins":1}');
    vi.advanceTimersByTime(200);
    storage.setItem('plan', '{"zwei":2}');
    vi.advanceTimersByTime(200);
    expect(writes).toEqual(['{"eins":1}', '{"zwei":2}']);
  });

  it('überspringt localStorage.setItem, wenn der Wert der bekannten Basis entspricht, prüft aber weiter auf externe Konflikte', () => {
    const values = new Map<string, string>([['plan', '{"v":1}']]);
    const setItem = vi.fn((key: string, value: string) => {
      values.set(key, value);
    });
    const storage = createDebouncedStorage(
      () => ({
        getItem: (key) => values.get(key) ?? null,
        setItem,
        removeItem: (key) => {
          values.delete(key);
        },
      }),
      200,
      undefined,
      undefined,
      () => true
    );

    expect(storage.getItem('plan')).toBe('{"v":1}');

    // Identischer Inhalt bei unverändertem Speicher: kein redundantes setItem.
    storage.setItem('plan', '{"v":1}');
    vi.advanceTimersByTime(200);
    expect(setItem).not.toHaveBeenCalled();

    // Externer Tab ändert den Speicher: Konfliktprüfung greift weiterhin, obwohl eigener Wert der alten Basis entspricht.
    values.set('plan', '{"extern":2}');
    storage.setItem('plan', '{"v":1}');
    vi.advanceTimersByTime(200);
    expect(setItem).not.toHaveBeenCalled();
    expect(values.get('plan')).toBe('{"extern":2}');
  });

  it('scheduleDeferredWrite serialisiert erst beim Debounce-Flush und nur für den neuesten Stand', () => {
    const values = new Map<string, string>();
    const setItem = vi.fn((key: string, value: string) => {
      values.set(key, value);
    });
    const storage = createDebouncedStorage(() => ({
      getItem: (key) => values.get(key) ?? null,
      setItem,
      removeItem: (key) => {
        values.delete(key);
      },
    }));

    const first = vi.fn(() => '{"v":1}');
    const second = vi.fn(() => '{"v":2}');
    scheduleDeferredWrite(storage, 'plan', first);
    scheduleDeferredWrite(storage, 'plan', second);

    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();

    vi.advanceTimersByTime(200);

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(values.get('plan')).toBe('{"v":2}');
  });
});

/**
 * AP-3 — Speicher löschen darf nicht durch den leeren Anfangsstand der
 * offenen Seite wieder einen (leeren) Planeintrag anlegen. Sonst erkennt der
 * nächste Start einen „gespeicherten Plan“ und lädt den Starter nicht.
 */
describe('createDebouncedStorage — leerer Anfangsstand (AP-3)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('legt ohne Basis keinen leeren Planeintrag an', () => {
    const values = new Map<string, string>();
    const storage = createDebouncedStorage(
      () => ({
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => {
          values.set(key, value);
        },
        removeItem: (key) => {
          values.delete(key);
        },
      }),
      200,
      undefined,
      (key, value) => key === 'plan' && isEmptyPlannerSnapshot(value)
    );
    expect(storage.getItem('plan')).toBeNull();
    storage.setItem('plan', '{"state":{"nodes":[],"edges":[],"waterNodes":[],"waterEdges":[]},"version":1}');
    vi.advanceTimersByTime(200);
    expect(values.has('plan')).toBe(false);
  });

  it('schreibt einen leeren Stand, wenn der Schlüssel schon einen Plan hatte (bewusst geleert)', () => {
    const values = new Map<string, string>([['plan', '{"state":{"nodes":[{"id":"a"}]},"version":1}']]);
    const storage = createDebouncedStorage(
      () => ({
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => {
          values.set(key, value);
        },
        removeItem: (key) => {
          values.delete(key);
        },
      }),
      200,
      undefined,
      (key, value) => key === 'plan' && isEmptyPlannerSnapshot(value)
    );
    expect(storage.getItem('plan')).not.toBeNull();
    storage.setItem('plan', '{"state":{"nodes":[],"edges":[],"waterNodes":[],"waterEdges":[]},"version":1}');
    vi.advanceTimersByTime(200);
    expect(values.get('plan')).toContain('"nodes":[]');
  });

  it('isEmptyPlannerSnapshot erkennt nur Stände ganz ohne Knoten und Kanten', () => {
    expect(isEmptyPlannerSnapshot('{"state":{"nodes":[],"edges":[],"waterNodes":[],"waterEdges":[]}}')).toBe(
      true
    );
    expect(isEmptyPlannerSnapshot('{"state":{"nodes":[{"id":"a"}],"edges":[]}}')).toBe(false);
    expect(isEmptyPlannerSnapshot('{"state":{"nodes":[],"edges":[{"id":"e"}]}}')).toBe(false);
    expect(isEmptyPlannerSnapshot('{"state":{"nodes":[]},"waterNodes":[]}')).toBe(false);
    expect(isEmptyPlannerSnapshot('kein json')).toBe(false);
  });
});

/**
 * AP-3 — Lesefehler, Konflikte und Wiederherstellung. Ein technischer Lesefehler
 * ist KEIN leerer Speicher; ein extern neuer Stand gewinnt, der eigene Stand wird
 * gesichert und als Konflikt gemeldet — nie still verworfen, nie als Erfolg gemeldet.
 */
describe('createDebouncedStorage — Lesefehler und Konflikte (AP-3)', () => {
  type Backup = { key: string; value: string; reason: string };

  function memoryStore(initial: Record<string, string> = {}) {
    const values = new Map<string, string>(Object.entries(initial));
    const state = { failRead: false, failWrite: false };
    const storage = {
      getItem: (key: string) => {
        if (state.failRead) throw new Error('read boom');
        return values.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (state.failWrite) throw new Error('write boom');
        values.set(key, value);
      },
      removeItem: (key: string) => {
        values.delete(key);
      },
    };
    return { values, state, storage };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    resetSaveFailure();
  });
  afterEach(() => {
    vi.useRealTimers();
    resetSaveFailure();
  });

  it('getItem wirft nach erfolgreicher Rehydration → Fehler nach außen, kein Verwerfen', () => {
    const mem = memoryStore({ plan: '{"alt":1}' });
    const cleared: string[] = [];
    const backups: Backup[] = [];
    const storage = createDebouncedStorage(
      () => mem.storage,
      200,
      (key) => cleared.push(key),
      undefined,
      (key, value, reason) => {
        backups.push({ key, value, reason });
        return true;
      }
    );
    expect(storage.getItem('plan')).toBe('{"alt":1}');
    mem.state.failRead = true;
    expect(() => storage.getItem('plan')).toThrow('read boom');
    expect(getSaveFailure()?.kind).toBe('read');
    expect(cleared).toEqual([]);
  });

  it('technischer Lesefehler beim Flush löst KEIN onExternalClear aus und verwirft den Stand nicht', () => {
    const mem = memoryStore({ plan: '{"alt":1}' });
    const cleared: string[] = [];
    const backups: Backup[] = [];
    const storage = createDebouncedStorage(
      () => mem.storage,
      200,
      (key) => cleared.push(key),
      undefined,
      (key, value, reason) => {
        backups.push({ key, value, reason });
        return true;
      }
    );
    expect(storage.getItem('plan')).toBe('{"alt":1}');
    mem.state.failRead = true;
    storage.setItem('plan', '{"neu":1}');
    vi.advanceTimersByTime(200);
    expect(cleared).toEqual([]);
    expect(backups).toEqual([{ key: 'plan', value: '{"neu":1}', reason: 'read-failed' }]);
    expect(getSaveFailure()).toMatchObject({ kind: 'read', recoverable: true });
  });

  it('der ausstehende Nutzerstand bleibt nach einem Lesefehler wiederherstellbar und wird nach Erholung geschrieben', () => {
    const mem = memoryStore({ plan: '{"alt":1}' });
    const storage = createDebouncedStorage(() => mem.storage);
    expect(storage.getItem('plan')).toBe('{"alt":1}');
    mem.state.failRead = true;
    storage.setItem('plan', '{"neu":1}');
    vi.advanceTimersByTime(200); // Lesefehler, Stand bleibt ausstehend
    mem.state.failRead = false;
    vi.advanceTimersByTime(1_000); // Wiederholung nach Backoff
    expect(mem.values.get('plan')).toBe('{"neu":1}');
    expect(getSaveFailure()).toBeNull();
  });

  it('ein externer neuer Plan wird nicht überschrieben (Konflikt)', () => {
    const mem = memoryStore();
    const storage = createDebouncedStorage(() => mem.storage);
    expect(storage.getItem('plan')).toBeNull(); // Basis: leer
    mem.values.set('plan', '{"fremd":true}'); // anderer Tab schreibt
    storage.setItem('plan', '{"eigen":true}');
    vi.advanceTimersByTime(200);
    expect(mem.values.get('plan')).toBe('{"fremd":true}');
  });

  it('ein Konflikt wird nicht als erfolgreicher Save dargestellt und bleibt sichtbar', () => {
    const mem = memoryStore();
    const storage = createDebouncedStorage(
      () => mem.storage,
      200,
      undefined,
      undefined,
      () => true
    );
    expect(storage.getItem('plan')).toBeNull();
    mem.values.set('plan', '{"fremd":true}');
    storage.setItem('plan', '{"eigen":true}');
    vi.advanceTimersByTime(200);
    expect(getSaveFailure()).toMatchObject({ key: 'plan', kind: 'conflict', recoverable: true });
    vi.advanceTimersByTime(5_000); // Wiederholung darf den Konflikt nicht stillschweigend löschen
    expect(getSaveFailure()?.kind).toBe('conflict');
  });

  it('der verworfene Konfliktstand wird gesichert', () => {
    const mem = memoryStore();
    const backups: Array<{ value: string; reason: string }> = [];
    const storage = createDebouncedStorage(
      () => mem.storage,
      200,
      undefined,
      undefined,
      (_key, value, reason) => {
        backups.push({ value, reason });
        return true;
      }
    );
    expect(storage.getItem('plan')).toBeNull();
    mem.values.set('plan', '{"fremd":true}');
    storage.setItem('plan', '{"eigen":true}');
    vi.advanceTimersByTime(200);
    // Beide Seiten sind gesichert: der eigene Stand und der externe, der sonst beim
    // nächsten eigenen Schreiben überschrieben würde.
    expect(backups).toEqual([
      { value: '{"eigen":true}', reason: 'conflict' },
      { value: '{"fremd":true}', reason: 'conflict' },
    ]);
  });

  it('ein absichtlich geleerter Plan bleibt speicherbar, wenn eine Basis mit Inhalt bestand', () => {
    const mem = memoryStore({ plan: '{"nodes":[{"id":"a"}]}' });
    const storage = createDebouncedStorage(
      () => mem.storage,
      200,
      undefined,
      (key, value) => key === 'plan' && isEmptyPlannerSnapshot(value)
    );
    expect(storage.getItem('plan')).not.toBeNull();
    storage.setItem('plan', '{"state":{"nodes":[],"edges":[],"waterNodes":[],"waterEdges":[]}}');
    vi.advanceTimersByTime(200);
    expect(mem.values.get('plan')).toContain('"nodes":[]');
    expect(getSaveFailure()).toBeNull();
  });

  it('ein Erstbesuch mit Lesefehler erzeugt keinen leeren Planeintrag und keine Sicherung', () => {
    const mem = memoryStore();
    const backups: string[] = [];
    mem.state.failRead = true;
    const storage = createDebouncedStorage(
      () => mem.storage,
      200,
      undefined,
      (key, value) => key === 'plan' && isEmptyPlannerSnapshot(value),
      (_key, value) => {
        backups.push(value);
        return true;
      }
    );
    expect(() => storage.getItem('plan')).toThrow();
    storage.setItem('plan', '{"state":{"nodes":[],"edges":[],"waterNodes":[],"waterEdges":[]}}');
    vi.advanceTimersByTime(200);
    expect(mem.values.has('plan')).toBe(false);
    expect(backups).toEqual([]);
  });

  it('erfolgreicher Save meldet Erfolg erst, wenn nichts verworfen wurde', () => {
    const mem = memoryStore({ a: '{"v":0}' });
    const storage = createDebouncedStorage(() => mem.storage);
    expect(storage.getItem('a')).toBe('{"v":0}');
    storage.setItem('a', '{"v":1}');
    vi.advanceTimersByTime(200);
    expect(mem.values.get('a')).toBe('{"v":1}');
    expect(getSaveFailure()).toBeNull();
  });
});

describe('plannerDebouncedStorage — Wiederherstellung im Session-Speicher (AP-3)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetSaveFailure();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    resetSaveFailure();
    window.sessionStorage.clear();
  });

  it('ein verworfener Konfliktstand ist danach über readPlannerRecoverySnapshots abrufbar', async () => {
    const { plannerDebouncedStorage, readPlannerRecoverySnapshots } = await import('./storage');
    const { PLANNER_STORAGE_KEY } = await import('../lib/storageKeys');
    expect(plannerDebouncedStorage.getItem(PLANNER_STORAGE_KEY)).toBeNull();
    window.localStorage.setItem(PLANNER_STORAGE_KEY, '{"state":{"nodes":[{"id":"fremd"}]},"version":1}');
    plannerDebouncedStorage.setItem(PLANNER_STORAGE_KEY, '{"state":{"nodes":[{"id":"eigen"}]},"version":1}');
    vi.advanceTimersByTime(200);
    expect(window.localStorage.getItem(PLANNER_STORAGE_KEY)).toContain('fremd');
    const recovered = readPlannerRecoverySnapshots();
    // Eigener Stand und der externe Stand (vor dem Überschreiben) sind beide gesichert.
    expect(recovered).toHaveLength(2);
    expect(recovered.every((entry) => entry.key === PLANNER_STORAGE_KEY && entry.reason === 'conflict')).toBe(
      true
    );
    expect(recovered.map((entry) => entry.value).join('|')).toContain('eigen');
    expect(recovered.map((entry) => entry.value).join('|')).toContain('fremd');
  });
});
