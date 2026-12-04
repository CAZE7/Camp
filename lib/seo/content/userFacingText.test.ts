import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { ELEKTRIK_FAQ } from '@/components/elektrik/electricContent';
import { PLANER_FAQ } from '@/components/planner/planerSeoTexte';

import { CONTENT_PAGES } from './index';

/**
 * Nutzertexte dürfen keine internen Modulpfade und nicht den Projektnamen
 * „Camp" zeigen. Die 0,2-m-Regel am Batteriepol zitiert ISO 13297:2020;
 * ISO 10133 darf nur noch als frühere Bezeichnung daneben stehen.
 */
const SICHTBAR = [
  JSON.stringify(CONTENT_PAGES),
  JSON.stringify(ELEKTRIK_FAQ),
  JSON.stringify(PLANER_FAQ),
  readFileSync(join(process.cwd(), 'lib/seo/content/fotos/sicherungsberechnung-10A.svg'), 'utf8'),
  readFileSync(join(process.cwd(), 'components/inspector/EdgeInspector.tsx'), 'utf8'),
];

describe('sichtbare Texte', () => {
  it('nennt keine internen Dateipfade und nicht den Projektnamen Camp', () => {
    for (const text of SICHTBAR) {
      expect(text).not.toMatch(/lib\/[A-Za-z0-9_./-]+\.ts/);
      expect(text).not.toMatch(/scripts\/[A-Za-z0-9_./-]+\.ts/);
      expect(text).not.toMatch(/\bCamp\b/);
    }
  });

  it('zitiert die 0,2-m-Regel mit ISO 13297:2020, ISO 10133 nur als Vorgänger', () => {
    const text = SICHTBAR.join('\n');
    expect(text).toContain('ISO 13297:2020');
    expect(text).not.toMatch(/\(ISO 10133\)/);
    expect(text).not.toMatch(/ISO 10133:2000 §8\.1(?!, früher)/);

    for (const match of text.matchAll(/ISO 10133/g)) {
      const davor = text.slice(Math.max(0, match.index - 40), match.index);
      expect(davor).toContain('ISO 13297:2020');
    }
  });
});
