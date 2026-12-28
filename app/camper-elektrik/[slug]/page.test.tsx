import { describe, expect, it } from 'vitest';

import { generateStaticParams } from './page';

/**
 * `/camper-elektrik/ladebooster/`, `/camper-elektrik/batterie/` und
 * `/camper-elektrik/kabelquerschnitt/` haben eigene statische Routen, damit
 * `LadeboosterVergleich`, `app/ladebooster-vergleich.css` und der
 * Rechner-Client-Loader nicht auf den übrigen 24 rechnerfreien Themenseiten
 * mitgebündelt werden.
 */
describe('Themenseite /camper-elektrik/[slug]/', () => {
  it('schließt ladebooster, batterie und kabelquerschnitt aus generateStaticParams aus', () => {
    const slugs = generateStaticParams().map((entry) => entry.slug);
    expect(slugs).not.toContain('ladebooster');
    expect(slugs).not.toContain('batterie');
    expect(slugs).not.toContain('kabelquerschnitt');
    expect(slugs).toContain('spannungsabfall');
    expect(slugs).toContain('netzvorrangschaltung');
    expect(slugs).toContain('solartasche-und-verschaltung');
    expect(slugs).toContain('ebl-integration');
    expect(slugs).toContain('lifepo4-umruesten');
    expect(slugs).toContain('standby-charger');
    expect(slugs).toContain('powerstation-oder-festverbau');
    expect(slugs).toContain('fiat-ducato');
    expect(slugs).toContain('vw-t6');
    expect(slugs).toContain('mercedes-sprinter');
    expect(slugs).toContain('ford-transit-crafter');
    expect(slugs).toContain('kuehlschrank-12v');
    expect(slugs.length).toBe(24);
  });
});
