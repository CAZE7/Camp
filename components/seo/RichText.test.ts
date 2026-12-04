import { describe, expect, it } from 'vitest';

import { richTextSegments, richTextToPlain } from './RichText';

describe('RichText', () => {
  it('lässt interne Verweise als Link und https-Quellen als eigenen Verweis stehen', () => {
    const segments = richTextSegments(
      'Siehe [Planer](/planer/) und [VoltPlan](https://voltplan.app/de/schaltplan-online-erstellen).'
    );
    expect(segments).toEqual([
      { kind: 'text', value: 'Siehe ' },
      { kind: 'link', value: 'Planer', href: '/planer/' },
      { kind: 'text', value: ' und ' },
      {
        kind: 'link',
        value: 'VoltPlan',
        href: 'https://voltplan.app/de/schaltplan-online-erstellen',
      },
      { kind: 'text', value: '.' },
    ]);
  });

  it('entfernt das Markup, ohne den sichtbaren Satz zu ändern', () => {
    const text = 'steht im [Vergleich](/camper-elektrik/schaltplan-programme/).';
    expect(richTextToPlain(text)).toBe('steht im Vergleich.');
  });
});
