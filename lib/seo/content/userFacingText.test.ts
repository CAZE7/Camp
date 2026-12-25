import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { ELEKTRIK_FAQ } from '@/components/elektrik/electricContent';
import { PLANER_FAQ } from '@/components/planner/planerSeoTexte';

import { CONTENT_PAGES } from './index';

/**
 * Nutzertexte dürfen keine internen Modulpfade und nicht den Projektnamen
 * „Camp" zeigen. Die 0,2-m-Regel am Batteriepol ist eine planerinterne
 * Planungsvorgabe; ISO 13297:2020 Clause 12.1 (175 mm) und die historische
 * ISO 10133:2000 §8.1 (200 mm) müssen getrennt bleiben.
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

  it('zitiert die 0,2-m-Regel mit Clause 12.1 und getrennter historischer Quelle', () => {
    const text = SICHTBAR.join('\n');
    expect(text).toContain('ISO 13297:2020 Clause 12.1');
    expect(text).toContain('ISO 10133:2000 §8.1');
    expect(text).toContain('planerinterne Planungsvorgabe');
    expect(text).not.toMatch(/ISO 13297:2020 § ?8\.1/);
  });

  it('enthält keine internen Redaktionsmarker wie [Erfahrung] oder [PRÜFEN]', () => {
    for (const text of SICHTBAR) {
      expect(text).not.toMatch(/\[Erfahrung\]/i);
      expect(text).not.toMatch(/\[PRÜFEN\]/i);
    }
  });
});
