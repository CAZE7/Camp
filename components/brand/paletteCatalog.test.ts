import { describe, expect, it } from 'vitest';

import { PAGES } from '@/lib/seo/inventory';
import { PALETTE_ENTRIES, filterPaletteEntries } from './paletteCatalog';

/**
 * Die Palette verweist auf Seiten der Auslieferung. Ein Tippfehler in der
 * Liste wäre eine stille Sackgasse — deshalb wird jeder Zielpfad gegen das
 * Seiteninventar geprüft (die Quelle, aus der Sitemap und Export-Audit ihre
 * Erwartungen lesen).
 */
function pfadVon(href: string): string {
  const ohneQuery = href.split('?')[0] ?? href;
  return ohneQuery.endsWith('/') ? ohneQuery : `${ohneQuery}/`;
}

describe('paletteCatalog', () => {
  it('verweist nur auf Seiten, die es im Inventar gibt', () => {
    const bekanntePfade = new Set(PAGES.map((seite) => seite.path));

    for (const eintrag of PALETTE_ENTRIES) {
      expect(bekanntePfade.has(pfadVon(eintrag.href)), `${eintrag.id} → ${eintrag.href}`).toBe(true);
    }
  });

  it('gibt jedem Eintrag eine eindeutige Kennung', () => {
    const kennungen = PALETTE_ENTRIES.map((eintrag) => eintrag.id);
    expect(new Set(kennungen).size).toBe(kennungen.length);
  });

  it('nimmt Rechner und Vorlagen aus den bestehenden Listen auf', () => {
    // Die fünf Rechner und die drei Vorlagen sind bereits an anderer Stelle
    // verlinkt — die Palette muss sie nicht neu erfinden.
    expect(PALETTE_ENTRIES.filter((eintrag) => eintrag.group === 'rechner')).toHaveLength(5);
    expect(PALETTE_ENTRIES.filter((eintrag) => eintrag.group === 'vorlage')).toHaveLength(3);
  });

  it('findet Einträge über Name, Beschreibung und Zusatzbegriffe', () => {
    expect(filterPaletteEntries(PALETTE_ENTRIES, 'batterie').length).toBeGreaterThan(0);
    expect(filterPaletteEntries(PALETTE_ENTRIES, 'DACh').length).toBeGreaterThan(0);
    expect(filterPaletteEntries(PALETTE_ENTRIES, 'kastenwagen').length).toBeGreaterThan(0);
  });

  it('liefert bei leerer Suche alles und bei Unsinn nichts', () => {
    expect(filterPaletteEntries(PALETTE_ENTRIES, '')).toHaveLength(PALETTE_ENTRIES.length);
    expect(filterPaletteEntries(PALETTE_ENTRIES, 'xyz-ohne-treffer')).toHaveLength(0);
  });
});
