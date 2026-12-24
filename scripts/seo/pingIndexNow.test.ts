import { describe, expect, it } from 'vitest';

import { INDEXNOW_ENDPOINT, INDEXNOW_HOST, INDEXNOW_KEY, INDEXNOW_KEY_LOCATION } from '@/lib/seo/indexnow';

import {
  INDEXNOW_ENDPOINT as SCRIPT_ENDPOINT,
  INDEXNOW_HOST as SCRIPT_HOST,
  INDEXNOW_KEY as SCRIPT_KEY,
  INDEXNOW_KEY_LOCATION as SCRIPT_LOCATION,
  indexNowPayload,
  postIndexNow,
  runIndexNow,
  urlsFromSitemapXml,
} from './pingIndexNow.mjs';

const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>https://12v-planer.de/</loc></url>
<url><loc>https://12v-planer.de/camper-elektrik/kabelquerschnitt/</loc></url>
<url><loc>https://example.test/fremd/</loc></url>
<url><loc>kein-url</loc></url>
</urlset>`;

describe('IndexNow', () => {
  it('verwendet denselben Schlüssel und dieselbe keyLocation wie die ausgelieferte Datei', () => {
    expect(SCRIPT_KEY).toBe(INDEXNOW_KEY);
    expect(SCRIPT_HOST).toBe(INDEXNOW_HOST);
    expect(SCRIPT_ENDPOINT).toBe(INDEXNOW_ENDPOINT);
    expect(SCRIPT_LOCATION).toBe(INDEXNOW_KEY_LOCATION);
  });

  it('nimmt nur URLs von 12v-planer.de aus der Sitemap', () => {
    expect(urlsFromSitemapXml(SITEMAP)).toEqual([
      'https://12v-planer.de/',
      'https://12v-planer.de/camper-elektrik/kabelquerschnitt/',
    ]);
  });

  it('baut den POST-Körper mit Host, Schlüssel und keyLocation', () => {
    expect(indexNowPayload(['https://12v-planer.de/'])).toEqual({
      host: '12v-planer.de',
      key: INDEXNOW_KEY,
      keyLocation: 'https://12v-planer.de/37ce9e92b31c0d6f334d4d4a57b4f225.txt',
      urlList: ['https://12v-planer.de/'],
    });
  });

  it('toleriert nicht-2xx und loggt die Antwort, ohne zu werfen', async () => {
    const fetchImpl = () =>
      Promise.resolve(new Response('rejected', { status: 403, statusText: 'Forbidden' }));
    const result = await postIndexNow(indexNowPayload(['https://12v-planer.de/']), fetchImpl);
    expect(result.status).toBe(403);
    expect(result.body).toBe('rejected');

    const logs: string[] = [];
    const code = await runIndexNow(['node', 'pingIndexNow.mjs', 'ping'], {
      log: (message: string) => logs.push(message),
      env: {
        INDEXNOW_URLS_B64: Buffer.from(JSON.stringify(['https://12v-planer.de/']), 'utf8').toString('base64'),
      },
      fetchImpl,
    });
    expect(code).toBe(0);
    expect(logs.join('\n')).toContain('HTTP 403');
    expect(logs.join('\n')).toContain('rejected');
  });

  it('pingt nicht, wenn die URL-Liste leer oder kaputt ist', async () => {
    const logs: string[] = [];
    const code = await runIndexNow(['node', 'pingIndexNow.mjs', 'ping'], {
      log: (message: string) => logs.push(message),
      env: { INDEXNOW_URLS_B64: '' },
      fetchImpl: () => Promise.reject(new Error('fetch darf nicht laufen')),
    });
    expect(code).toBe(0);
    expect(logs.join('\n')).toContain('keine URL-Liste');
  });
});
