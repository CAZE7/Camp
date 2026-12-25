import { describe, expect, it } from 'vitest';

import { generateStaticParams } from './page';

/**
 * `/camper-elektrik/ladebooster/` hat eine eigene statische Route unter
 * `app/camper-elektrik/ladebooster/page.tsx`, damit `LadeboosterVergleich`
 * und `app/ladebooster-vergleich.css` nicht auf den übrigen 15 Themenseiten
 * mitgebündelt werden.
 */
describe('Themenseite /camper-elektrik/[slug]/', () => {
  it('schließt ladebooster aus generateStaticParams aus', () => {
    const slugs = generateStaticParams().map((entry) => entry.slug);
    expect(slugs).not.toContain('ladebooster');
    expect(slugs).toContain('kabelquerschnitt');
    expect(slugs).toContain('solartasche-und-verschaltung');
    expect(slugs.length).toBe(16);
  });
});
