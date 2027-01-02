import { describe, expect, it } from 'vitest';

import { NORM_CATALOG } from '../../lib/seo/normCatalog';
import {
  classifyNormHttpStatus,
  decideNormCatalogUrls,
  normUrlsGateModeFromEnv,
  probeNormCatalogUrl,
  runNormCatalogUrlCheck,
  type NormUrlCheckItem,
} from './verifyNormCatalogUrls';

const SAMPLE_ENTRY = NORM_CATALOG['din-vde-0298-4'];

describe('normUrlsGateModeFromEnv', () => {
  it('verwendet warn als Default und akzeptiert block case-insensitiv', () => {
    expect(normUrlsGateModeFromEnv({})).toEqual({ mode: 'warn', notice: null });
    expect(normUrlsGateModeFromEnv({ NORM_URLS_GATE: 'warn' })).toEqual({ mode: 'warn', notice: null });
    expect(normUrlsGateModeFromEnv({ NORM_URLS_GATE: ' BLOCK ' })).toEqual({ mode: 'block', notice: null });
  });

  it('fällt bei unbekanntem Wert mit Hinweis auf warn zurück', () => {
    const result = normUrlsGateModeFromEnv({ NORM_URLS_GATE: 'strict' });
    expect(result.mode).toBe('warn');
    expect(result.notice).toContain('strict');
  });
});

describe('classifyNormHttpStatus', () => {
  it('wertet 2xx als ok', () => {
    expect(classifyNormHttpStatus(200, 'VDE Verlag').status).toBe('ok');
    expect(classifyNormHttpStatus(204, 'VDE Verlag').status).toBe('ok');
  });

  it('wertet 404 und 410 als fail', () => {
    expect(classifyNormHttpStatus(404, 'VDE Verlag').status).toBe('fail');
    expect(classifyNormHttpStatus(410, 'DIN Media').status).toBe('fail');
  });

  it('wertet 403, 429 und 5xx als inconclusive', () => {
    expect(classifyNormHttpStatus(403, 'ISO').status).toBe('inconclusive');
    expect(classifyNormHttpStatus(429, 'IEC Webstore').status).toBe('inconclusive');
    expect(classifyNormHttpStatus(503, 'Gesetze im Internet').status).toBe('inconclusive');
  });
});

describe('probeNormCatalogUrl', () => {
  it('meldet ok bei HTTP 200', async () => {
    const mockFetch: typeof fetch = () => Promise.resolve(new Response('ok', { status: 200 }));
    const item = await probeNormCatalogUrl({ entry: SAMPLE_ENTRY, fetchImpl: mockFetch });
    expect(item.status).toBe('ok');
    expect(item.httpStatus).toBe(200);
    expect(item.warningTitle).toBeUndefined();
  });

  it('meldet fail mit Warnungs-Metadaten bei HTTP 404 und 410', async () => {
    const mock404: typeof fetch = () => Promise.resolve(new Response('not found', { status: 404 }));
    const item404 = await probeNormCatalogUrl({ entry: SAMPLE_ENTRY, fetchImpl: mock404 });
    expect(item404.status).toBe('fail');
    expect(item404.httpStatus).toBe(404);
    expect(item404.warningTitle).toContain(SAMPLE_ENTRY.id);
    expect(item404.warningMessage).toContain('HTTP 404');

    const mock410: typeof fetch = () => Promise.resolve(new Response('gone', { status: 410 }));
    const item410 = await probeNormCatalogUrl({ entry: SAMPLE_ENTRY, fetchImpl: mock410 });
    expect(item410.status).toBe('fail');
    expect(item410.httpStatus).toBe(410);
  });

  it('meldet inconclusive bei HTTP 403, HTTP 429 und Timeouts/Netzwerkfehlern', async () => {
    const mock403: typeof fetch = () => Promise.resolve(new Response('forbidden', { status: 403 }));
    const item403 = await probeNormCatalogUrl({ entry: SAMPLE_ENTRY, fetchImpl: mock403 });
    expect(item403.status).toBe('inconclusive');
    expect(item403.httpStatus).toBe(403);

    const mock429: typeof fetch = () => Promise.resolve(new Response('rate limit', { status: 429 }));
    const item429 = await probeNormCatalogUrl({ entry: SAMPLE_ENTRY, fetchImpl: mock429 });
    expect(item429.status).toBe('inconclusive');
    expect(item429.httpStatus).toBe(429);

    const mockTimeout: typeof fetch = () =>
      Promise.reject(new Error('The operation was aborted due to timeout'));
    const itemTimeout = await probeNormCatalogUrl({ entry: SAMPLE_ENTRY, fetchImpl: mockTimeout });
    expect(itemTimeout.status).toBe('inconclusive');
    expect(itemTimeout.httpStatus).toBeUndefined();
    expect(itemTimeout.summary).toContain('timeout');
  });
});

describe('decideNormCatalogUrls & runNormCatalogUrlCheck', () => {
  it('warn-Modus liefert Exit-Code 0 und ::warning:: bei HTTP 404', async () => {
    const mockFetch: typeof fetch = (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === NORM_CATALOG['din-vde-0298-4'].url) {
        return Promise.resolve(new Response('not found', { status: 404 }));
      }
      if (url === NORM_CATALOG['iso-13297-2020'].url) {
        return Promise.resolve(new Response('cloudflare', { status: 403 }));
      }
      return Promise.resolve(new Response('ok', { status: 200 }));
    };

    const decision = await runNormCatalogUrlCheck({
      entries: [NORM_CATALOG['din-vde-0298-4'], NORM_CATALOG['iso-13297-2020'], NORM_CATALOG['nec-690']],
      fetchImpl: mockFetch,
      mode: 'warn',
    });

    expect(decision.exitCode).toBe(0);
    expect(decision.annotations).toHaveLength(1);
    expect(decision.annotations[0]).toMatch(/^::warning title=Tote Norm-URL \(din-vde-0298-4\)::/);
    expect(decision.summary).toContain('Deploy läuft weiter');
  });

  it('block-Modus liefert Exit-Code 1 und ::error:: bei bestätigtem 404/410', async () => {
    const mockFetch: typeof fetch = (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === NORM_CATALOG['din-en-1648'].url) {
        return Promise.resolve(new Response('gone', { status: 410 }));
      }
      return Promise.resolve(new Response('ok', { status: 200 }));
    };

    const decision = await runNormCatalogUrlCheck({
      entries: [NORM_CATALOG['din-en-1648'], NORM_CATALOG['nec-690']],
      fetchImpl: mockFetch,
      mode: 'block',
    });

    expect(decision.exitCode).toBe(1);
    expect(decision.annotations).toHaveLength(1);
    expect(decision.annotations[0]).toMatch(/^::error title=Tote Norm-URL \(din-en-1648\)::/);
    expect(decision.summary).toContain('Deploy gestoppt');
  });

  it('block-Modus bleibt bei Exit-Code 0, wenn nur ok oder inconclusive vorliegen', () => {
    const items: NormUrlCheckItem[] = [
      {
        id: 'nec-690',
        code: 'NFPA 70',
        publisher: 'NFPA',
        url: NORM_CATALOG['nec-690'].url,
        status: 'ok',
        httpStatus: 200,
        summary: 'HTTP 200 (NFPA).',
      },
      {
        id: 'iso-13297-2020',
        code: 'ISO 13297:2020',
        publisher: 'ISO',
        url: NORM_CATALOG['iso-13297-2020'].url,
        status: 'inconclusive',
        httpStatus: 403,
        summary:
          'HTTP 403 (Zugriffsschutz/Rate-Limit bei ISO) — nicht abschließend prüfbar, kein Deploy-Fehler.',
      },
    ];

    const decision = decideNormCatalogUrls(items, 'block');
    expect(decision.exitCode).toBe(0);
    expect(decision.annotations).toEqual([]);
  });
});
