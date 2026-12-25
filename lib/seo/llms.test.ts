import { describe, expect, it } from 'vitest';

import { SYSTEM_VOLTAGES } from '../cableSizing';
import { siteUrl } from '../site';
import { CONTENT_PAGES } from './content';
import { KABELQUERSCHNITT_CONTENT } from './content/kabelquerschnitt';
import {
  EXCLUDED_INTERNAL_ROUTE_PREFIXES,
  nonIndexablePages,
  pageByPath,
  PAGES,
  SITEMAP_ROUTES,
} from './inventory';
import { EINSATZFAELLE, GERAETE, PREISSTAND_LABEL } from './ladeboosterGeraete';
import { generateLlmsFullTxt, generateLlmsTxt, resolveRichText } from './llms';

describe('resolveRichText', () => {
  it('löst interne Markdown-Links zu vollständigen siteUrl-Adressen auf', () => {
    expect(
      resolveRichText(
        'Siehe [Kabel](/camper-elektrik/kabelquerschnitt/) und [Planer](/planer/?template=autark).',
        ''
      )
    ).toBe(
      'Siehe [Kabel](https://12v-planer.de/camper-elektrik/kabelquerschnitt/) und [Planer](https://12v-planer.de/planer/?template=autark).'
    );
  });

  it('berücksichtigt einen Basis-Pfad und belässt externe Links unverändert', () => {
    expect(resolveRichText('Intern [Start](/) und extern [Norm](https://example.org/norm).', '/Camp')).toBe(
      'Intern [Start](https://12v-planer.de/Camp/) und extern [Norm](https://example.org/norm).'
    );
  });

  it('entfernt rohe HTML-Tags, lässt aber Vergleichsoperatoren wie < 12 V und > 3 % intakt', () => {
    expect(resolveRichText('Spannung < 12 V und Abfall > 3 % <strong>wichtig</strong><br/>.', '')).toBe(
      'Spannung < 12 V und Abfall > 3 % wichtig.'
    );
  });
});

describe('generateLlmsTxt', () => {
  const output = generateLlmsTxt('');

  it('erzeugt deterministische, byte-identische Ausgaben', () => {
    expect(generateLlmsTxt('')).toBe(output);
    expect(generateLlmsTxt('/Camp')).toBe(generateLlmsTxt('/Camp'));
  });

  it('nennt alle unterstützten Systemspannungen (12 V, 24 V und 48 V) und DIN VDE 0298-4', () => {
    for (const voltage of SYSTEM_VOLTAGES) {
      expect(output).toContain(`${voltage} V`);
    }
    expect(output).toContain('12 V, 24 V und 48 V');
    expect(output).toContain('DIN VDE 0298-4');
    expect(output).toContain('llms-full.txt');
  });

  it('enthält jede kanonische Route aus SITEMAP_ROUTES inklusive / mit Titel und Beschreibung', () => {
    expect(output).toContain(`](${siteUrl('/', '')})`);
    for (const route of SITEMAP_ROUTES) {
      const entry = pageByPath(route.path);
      expect(entry, `Inventareintrag fehlt für ${route.path}`).toBeDefined();
      const expectedLine = `- [${entry!.title}](${siteUrl(entry!.path, '')}): ${entry!.description}`;
      expect(output, `Zeile fehlt für ${route.path}`).toContain(expectedLine);
    }
  });

  it('stimmt mit lib/seo/content/kabelquerschnitt.ts (10 bis 150 A) überein', () => {
    expect(output).toContain(KABELQUERSCHNITT_CONTENT.description);
    expect(output).toContain('10 bis 150 A');
    expect(output).not.toContain('5 bis 100 A');
  });

  it('schließt noindex-, Weiterleitungs- und interne Entwurfsrouten aus', () => {
    for (const page of nonIndexablePages()) {
      expect(output).not.toContain(siteUrl(page.path, ''));
    }
    for (const page of PAGES.filter((entry) => entry.canonicalPath !== undefined)) {
      expect(output).not.toContain(siteUrl(page.path, ''));
    }
    for (const prefix of EXCLUDED_INTERNAL_ROUTE_PREFIXES) {
      expect(output).not.toContain(prefix);
    }
    expect(output).not.toContain('/ki-assistent/');
    expect(output).not.toContain('/ueber-werft/');
    expect(output).not.toContain('/ueber-elektroplaner/');
  });

  it('übernimmt einen Basis-Pfad für alle generierten URLs', () => {
    const withBase = generateLlmsTxt('/Camp');
    expect(withBase).toContain('https://12v-planer.de/Camp/');
    expect(withBase).toContain('https://12v-planer.de/Camp/llms-full.txt');
    expect(withBase).toContain('https://12v-planer.de/Camp/camper-elektrik/kabelquerschnitt/');
    expect(withBase).toContain('https://12v-planer.de/Camp/data/capabilities.json');
  });

  it('verlinkt alle maschinenlesbaren JSON-Referenzdatensätze', () => {
    expect(output).toContain('## Maschinenlesbare Datensätze (JSON)');
    expect(output).toContain('https://12v-planer.de/data/capabilities.json');
    expect(output).toContain('https://12v-planer.de/data/cable-sizing-tables.json');
    expect(output).toContain('https://12v-planer.de/data/battery-solar-constants.json');
    expect(output).toContain('https://12v-planer.de/data/heater-catalog.json');
    expect(output).toContain('https://12v-planer.de/data/ladebooster-catalog.json');
    expect(output).toContain('https://12v-planer.de/data/templates.json');
  });
});

describe('generateLlmsFullTxt', () => {
  const full = generateLlmsFullTxt('');

  it('erzeugt deterministische, byte-identische Ausgaben', () => {
    expect(generateLlmsFullTxt('')).toBe(full);
  });

  it('exportiert alle CONTENT_PAGES mit Überschrift, Abschnitten, Formeln, Tabellen, FAQs und Quellen', () => {
    for (const page of CONTENT_PAGES) {
      expect(full).toContain(`## ${page.h1}`);
      expect(full).toContain(`- **URL:** ${siteUrl(page.path, '')}`);
      for (const section of page.sections) {
        expect(full).toContain(`### ${section.heading}`);
        if (section.formula) {
          expect(full).toContain(section.formula.expression);
        }
        if (section.table) {
          expect(full).toContain(`| ${section.table.head.join(' | ')} |`);
        }
      }
      for (const faq of page.faq ?? []) {
        expect(full).toContain(`#### ${faq.question}`);
      }
      for (const source of page.sources ?? []) {
        expect(full).toContain(`**${source.label}:**`);
      }
    }
  });

  it('enthält strukturierte Metadaten-Zusammenfassungen für alle statischen Sitemap-Routen', () => {
    const contentPaths = new Set(CONTENT_PAGES.map((page) => page.path));
    const staticRoutes = SITEMAP_ROUTES.filter((route) => !contentPaths.has(route.path));
    expect(staticRoutes.length).toBeGreaterThan(0);

    for (const route of staticRoutes) {
      const entry = pageByPath(route.path);
      expect(entry).toBeDefined();
      expect(full).toContain(`- **URL:** ${siteUrl(entry!.path, '')}`);
      expect(full).toContain(`- **Titel:** ${entry!.title}`);
      expect(full).toContain(`- **Beschreibung:** ${entry!.description}`);
      expect(full).toContain(`- **Suchintention:** ${entry!.searchIntent}`);
    }
  });

  it('löst alle internen Markdown-Links auf und enthält keine rohen HTML-Tags', () => {
    expect(full).not.toMatch(/\]\(\/[^)]*\)/);
    expect(full).not.toMatch(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^<>]*)?\/?>/);
  });

  it('schließt noindex-, Weiterleitungs- und interne Routen aus', () => {
    expect(full).not.toContain('https://12v-planer.de/ki-assistent/');
    expect(full).not.toContain('https://12v-planer.de/ueber-werft/');
    expect(full).not.toContain('https://12v-planer.de/ueber-elektroplaner/');
    for (const prefix of EXCLUDED_INTERNAL_ROUTE_PREFIXES) {
      expect(full).not.toContain(prefix);
    }
  });

  it('verlinkt alle sechs maschinenlesbaren JSON-Referenzdatensätze auch in llms-full.txt', () => {
    expect(full).toContain('## Maschinenlesbare Datensätze (JSON)');
    expect(full).toContain('https://12v-planer.de/data/capabilities.json');
    expect(full).toContain('https://12v-planer.de/data/cable-sizing-tables.json');
    expect(full).toContain('https://12v-planer.de/data/battery-solar-constants.json');
    expect(full).toContain('https://12v-planer.de/data/heater-catalog.json');
    expect(full).toContain('https://12v-planer.de/data/ladebooster-catalog.json');
    expect(full).toContain('https://12v-planer.de/data/templates.json');

    const withBase = generateLlmsFullTxt('/Camp');
    expect(withBase).toContain('https://12v-planer.de/Camp/data/capabilities.json');
    expect(withBase).toContain('https://12v-planer.de/Camp/data/ladebooster-catalog.json');
    expect(withBase).toContain('https://12v-planer.de/Camp/data/templates.json');
  });

  it('exportiert den strukturierten Ladebooster-Vergleich mit 9 Geräten, 4 Einsatzfällen und 12 Quellenlinks', () => {
    expect(full).toContain('### Ladebooster im Vergleich: 30, 60 oder 90 A?');
    expect(full).toContain(PREISSTAND_LABEL);
    expect(full).toContain('nicht belegt');

    expect(EINSATZFAELLE).toHaveLength(4);
    for (const einsatzfall of EINSATZFAELLE) {
      expect(full).toContain(einsatzfall.index);
      expect(full).toContain(einsatzfall.titel);
      expect(full).toContain(einsatzfall.grenze);
    }

    expect(GERAETE).toHaveLength(9);
    const allLinks = GERAETE.flatMap((geraet) => geraet.links);
    expect(allLinks).toHaveLength(12);
    for (const geraet of GERAETE) {
      expect(full).toContain(`${geraet.brand} ${geraet.name}`);
      expect(full).toContain(geraet.einordnung);
      expect(full).toContain(geraet.haken);
      for (const link of geraet.links) {
        expect(full).toContain(`[${link.label}](${link.href})`);
      }
    }
  });
});
