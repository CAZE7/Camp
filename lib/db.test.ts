/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment --
 * Altbestand der Vorgängerversion (übernommen 2026-09): nutzt noch `any` für AI-SDK-
 * Mocks/Datenstrukturen. FOLLOW-UP: typisieren, dann Disable entfernen.
 *
 * AUDIT T1 ergänzt die abgeleiteten Regeln: `no-unsafe-*` ist dieselbe
 * Entscheidung eine Ebene tiefer — jeder Zugriff auf ein `any`-Feld wäre ein
 * eigener Befund, solange die Typen fehlen. Die Teile einzeln zu verbieten,
 * ohne die Ursache zu beheben, hätte 100+ Einzel-Disables erzeugt und den
 * Aufschub unlesbar gemacht. Die Ursache (`any`) steht oben und bleibt ein
 * FOLLOW-UP; dieser Block ist die Grenze des aufgeschobenen Bereichs.
 *
 * Hinweis zum Kontext: Dieser Endpunkt läuft im Static Export
 * (`output: 'export'`) nicht — die App verweist ihn über
 * NEXT_PUBLIC_CHAT_API_URL auf einen externen Serverless-Endpoint.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Use vi.doMock so it doesn't get hoisted and we can control when it's used with resetModules
vi.doMock('pg', () => {
  const Pool = vi.fn().mockImplementation(function (this: any, config) {
    this.config = config;
    this.connect = vi.fn();
    this.end = vi.fn();
    this.query = vi.fn();
    this.on = vi.fn();
  });
  return {
    Pool,
  };
});

describe('db utility', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
    // Reset env for each test
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('should initialize Pool with connectionString when DATABASE_URL is set', async () => {
    process.env.DATABASE_URL = 'postgres://user:pass@host:5432/db';

    const { Pool } = await import('pg');
    const db = (await import('./db')).default;

    expect(Pool).toHaveBeenCalledWith({
      connectionString: 'postgres://user:pass@host:5432/db',
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 30_000,
      query_timeout: 10_000,
    });
    expect(db).toBeDefined();
  });

  it('should initialize Pool with empty object when DATABASE_URL is not set', async () => {
    // Ensure DATABASE_URL is not set
    delete process.env.DATABASE_URL;

    const { Pool } = await import('pg');
    const db = (await import('./db')).default;

    expect(Pool).toHaveBeenCalledWith({
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 30_000,
      query_timeout: 10_000,
    });
    expect(db).toBeDefined();
  });

  it('registriert einen error-Handler am Pool (idle-Client-Fehler crashen den Prozess nicht)', async () => {
    delete process.env.DATABASE_URL;

    const db = (await import('./db')).default as unknown as { on: ReturnType<typeof vi.fn> };

    expect(db.on).toHaveBeenCalledWith('error', expect.any(Function));

    const errorHandler = db.on.mock.calls.find((call) => call[0] === 'error')?.[1] as (error: Error) => void;
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() =>
      errorHandler(new Error('terminating connection due to administrator command'))
    ).not.toThrow();
    expect(consoleSpy).toHaveBeenCalledTimes(1);

    consoleSpy.mockRestore();
  });
});
