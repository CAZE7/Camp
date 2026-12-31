import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { SITE_NAME } from '@/lib/site';

import manifest, { dynamic } from './manifest';

describe('manifest & App-Icons', () => {
  it('erzwingt force-static für den statischen Next.js-Export', () => {
    expect(dynamic).toBe('force-static');
  });

  it('liefert ein gültiges deutsches Web-App-Manifest mit Trailing-Slash-Start-URL und Icons', () => {
    const data = manifest();
    expect(data.short_name).toBe(SITE_NAME);
    expect(data.name).toContain(SITE_NAME);
    expect(data.lang).toBe('de');
    expect(data.start_url).toBe('/');
    expect(data.display).toBe('browser');
    expect(data.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }),
        expect.objectContaining({ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }),
        expect.objectContaining({ src: '/icon-512.png', sizes: '512x512', type: 'image/png' }),
      ])
    );
  });

  it('hinterlegt alle referenzierten Favicon- und App-Icon-Dateien nicht-leer im Repository', () => {
    const requiredFiles = [
      'app/favicon.ico',
      'app/icon.svg',
      'app/apple-icon.png',
      'public/icon-192.png',
      'public/icon-512.png',
    ];
    for (const relPath of requiredFiles) {
      const fullPath = join(process.cwd(), relPath);
      expect(existsSync(fullPath), `${relPath} fehlt`).toBe(true);
      expect(statSync(fullPath).size, `${relPath} ist leer`).toBeGreaterThan(0);
    }
  });
});
