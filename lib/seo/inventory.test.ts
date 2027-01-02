import { describe, expect, it } from 'vitest';

import { SYSTEM_VOLTAGES } from '../cableSizing';
import { isValidContentRevision } from './contentRevision';
import { coverageMatrix, coverageSummary, openGaps, undeclaredTargets } from './coverage';
import {
  indexablePages,
  nonIndexablePages,
  PAGES,
  pageByPath,
  SITEMAP_ROUTES,
  webApplicationForCalculator,
} from './inventory';
import { OPPORTUNITIES } from './opportunities';
import { childTopics, topicOf, TOPICS, topicTrail } from './topics';
import { DESCRIPTION_MAX, TITLE_MAX } from '../../scripts/seo/checks';
import { THIN_CONTENT_KINDS } from './types';

/**
 * Der Vertrag der SEO-Datenebene.
 *
 * Diese Tests brauchen keinen Bau: Sie prüfen die Erklärungen selbst — dass
 * jede Seite genau einmal deklariert ist, jede Anfrage auf eine ausgelieferte
 * Seite zeigt, jede Themenkennung existiert und keine Pflichtangabe fehlt.
 * Die Prüfung des gebauten Exports leistet `scripts/seo/auditExport.ts`; hier
 * geht es um die Quelle, aus der Sitemap, Verlinkung und Bericht entstehen.
 */
describe('Seiteninventar', () => {
  it('deklariert jede Seite genau einmal', () => {
    const paths = PAGES.map((page) => page.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const path of paths) {
      expect(path.startsWith('/'), `Pfad ohne führenden Schrägstrich: ${path}`).toBe(true);
      expect(path.endsWith('/'), `Pfad ohne abschließenden Schrägstrich: ${path}`).toBe(true);
    }
  });

  it('wertet interaktive Werkzeuge nicht mit einem Artikel-Mindestwert ab', () => {
    expect(THIN_CONTENT_KINDS).not.toContain('werkzeug');
    expect(THIN_CONTENT_KINDS).toEqual(expect.arrayContaining(['pillar', 'cluster', 'rechner', 'ratgeber']));
  });

  it('führt indexierbare Seiten mit eindeutigen Kopfdaten; Aliase bleiben sitemap-frei', () => {
    const titles = indexablePages().map((page) => page.title);
    const descriptions = indexablePages().map((page) => page.description);
    expect(new Set(titles).size).toBe(titles.length);
    expect(new Set(descriptions).size).toBe(descriptions.length);

    for (const page of indexablePages()) {
      expect(page.title.trim(), `Titel fehlt: ${page.path}`).not.toBe('');
      expect(page.description.trim(), `Beschreibung fehlt: ${page.path}`).not.toBe('');
      expect(page.title.length).toBeLessThanOrEqual(TITLE_MAX);
      expect(page.description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
      if (page.canonicalPath) {
        expect(page.sitemap, `Alias in der Sitemap: ${page.path}`).toBeUndefined();
        expect(page.contentRevision, `Alias mit contentRevision: ${page.path}`).toBeUndefined();
      } else {
        expect(page.sitemap, `Sitemap-Angabe fehlt: ${page.path}`).toBeDefined();
        expect(
          typeof page.contentRevision === 'string' && isValidContentRevision(page.contentRevision),
          `Ungültiges oder fehlendes contentRevision: ${page.path}`
        ).toBe(true);
      }
    }
  });

  it('hält indexierbare Seitentitel frei von fest codierten Kalenderjahren (2010–2099)', () => {
    const hardcodedCalendarYear = /(?<!\d)20[1-9]\d(?!\d)(?!\s*-?\s*(?:W|Wh|kW|kWh|VA|V|A|Ah)\b)/;

    expect(hardcodedCalendarYear.test('Wohnmobilzulassung 2026: Voraussetzungen und Ablauf')).toBe(true);
    expect(hardcodedCalendarYear.test('48-V-Expeditionsmobil Schaltplan: 800 W Solar & 2000 W WR')).toBe(
      false
    );
    expect(hardcodedCalendarYear.test('Wechselrichter 2020 W im Camper')).toBe(false);

    for (const page of indexablePages()) {
      expect(
        hardcodedCalendarYear.test(page.title),
        `Fest codiertes Kalenderjahr im Seitentitel von ${page.path}: "${page.title}"`
      ).toBe(false);
    }
  });

  it('führt nur indexierbare Inventarziele in der Sitemap', () => {
    const sitemapPaths = new Set(SITEMAP_ROUTES.map((route) => route.path));
    for (const route of SITEMAP_ROUTES) {
      expect(pageByPath(route.path)?.indexability, `Noindex-Ziel in der Sitemap: ${route.path}`).toBe(
        'index'
      );
    }
    expect(sitemapPaths.has('/ueber-elektroplaner/')).toBe(false);
    expect(sitemapPaths.has('/ueber-werft/')).toBe(false);
  });

  it('verlangt Titel und Beschreibung auch für noindex-Routen, ohne sie in die Sitemap zu setzen', () => {
    const titles = nonIndexablePages().map((page) => page.title);
    const descriptions = nonIndexablePages().map((page) => page.description);
    expect(new Set(titles).size).toBe(titles.length);
    expect(new Set(descriptions).size).toBe(descriptions.length);

    for (const page of nonIndexablePages()) {
      expect(page.title.trim(), `Titel fehlt: ${page.path}`).not.toBe('');
      expect(page.description.trim(), `Beschreibung fehlt: ${page.path}`).not.toBe('');
      expect(page.sitemap, `Noindex-Seite in der Sitemap: ${page.path}`).toBeUndefined();
      expect(page.contentRevision, `Noindex-Seite mit contentRevision: ${page.path}`).toBeUndefined();
    }
  });

  it('führt Nicht-Indexierbares ohne Sitemap-Angabe', () => {
    for (const page of nonIndexablePages()) {
      expect(page.sitemap, `Noindex-Seite in der Sitemap: ${page.path}`).toBeUndefined();
    }
  });

  it('ordnet jede Seite einem bekannten Thema zu', () => {
    for (const page of PAGES) {
      expect(() => topicOf(page.topicId as Parameters<typeof topicOf>[0])).not.toThrow();
    }
  });

  it('löst jeden Pfad wieder auf', () => {
    for (const page of PAGES) {
      expect(pageByPath(page.path)?.path).toBe(page.path);
    }
  });

  it('stattet jede WebApplication-Seite mit nicht-leeren featureList- und browserRequirements-Angaben aus', () => {
    const appPages = PAGES.filter((page) => page.structuredData.includes('WebApplication'));
    expect(appPages.length).toBeGreaterThanOrEqual(9);
    for (const page of appPages) {
      expect(page.webApplication, `webApplication fehlt: ${page.path}`).toBeDefined();
      expect(page.webApplication!.features.length, `featureList leer: ${page.path}`).toBeGreaterThan(0);
      expect(
        page.webApplication!.browserRequirements.trim(),
        `browserRequirements leer: ${page.path}`
      ).not.toBe('');
    }
  });

  it('spiegelt SYSTEM_VOLTAGES (12 V, 24 V, 48 V) und Kombi-Wechselrichter/ATS in Rechner- und Planer-Fähigkeiten wider', () => {
    for (const calcId of [
      'kabelquerschnitt',
      'spannungsabfall',
      'batteriekapazitaet',
      'wechselrichter',
    ] as const) {
      const joined = webApplicationForCalculator(calcId).features.join(' ');
      for (const voltage of SYSTEM_VOLTAGES) {
        expect(joined, `${calcId} vermisst ${voltage} V`).toContain(String(voltage));
      }
    }

    for (const routePath of ['/elektrik-planung/', '/planer/'] as const) {
      const joined = pageByPath(routePath)?.webApplication?.features.join(' ') ?? '';
      for (const voltage of [...SYSTEM_VOLTAGES, 230]) {
        expect(joined, `${routePath} vermisst ${voltage} V`).toContain(String(voltage));
      }
      expect(joined, `${routePath} vermisst Kombi-Wechselrichter/Ladegerät`).toContain(
        'Kombi-Wechselrichter/Ladegerät'
      );
      expect(joined, `${routePath} vermisst ATS`).toContain('ATS');
    }

    expect(pageByPath('/guides/')?.structuredData).toEqual(['CollectionPage', 'BreadcrumbList', 'ItemList']);
    for (const hubPath of [
      '/rechner/',
      '/camper-elektrik/',
      '/heizung-daemmung/',
      '/camper-elektrik/laden/',
      '/wohnmobilzulassung/',
    ] as const) {
      expect(pageByPath(hubPath)?.structuredData, `Hub-Schema fehlt auf ${hubPath}`).toEqual(
        expect.arrayContaining(['WebPage', 'BreadcrumbList', 'TechArticle', 'ItemList'])
      );
      expect(pageByPath(hubPath)?.structuredData).not.toContain('CollectionPage');
    }
  });
});

describe('Themenbaum', () => {
  it('vergibt eindeutige Kennungen', () => {
    const ids = TOPICS.map((topic) => topic.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('bildet jeden Elternverweis auf ein vorhandenes Thema ab', () => {
    for (const topic of TOPICS) {
      if (topic.parent) expect(() => topicOf(topic.parent!)).not.toThrow();
    }
  });

  it('baut den Weg zur Wurzel ohne Schleife', () => {
    for (const topic of TOPICS) {
      const trail = topicTrail(topic.id);
      expect(trail[0]!.parent).toBeUndefined();
      expect(trail[trail.length - 1]!.id).toBe(topic.id);
    }
  });

  it('verbindet jedes Unterthema mit einer Seite', () => {
    for (const topic of TOPICS) {
      if (topic.role === 'cluster') {
        expect(topic.path, `Cluster ohne Seite: ${topic.id}`).toBeDefined();
        expect(pageByPath(topic.path!), `Cluster-Seite fehlt im Inventar: ${topic.path}`).toBeDefined();
      }
    }
  });

  it('findet das Pillar-Thema des Elektrik-Baums', () => {
    expect(topicOf('camper-elektrik').role).toBe('pillar');
    expect(childTopics('camper-elektrik').length).toBeGreaterThan(5);
  });
});

describe('Suchintentionen', () => {
  it('zeigt jede Anfrage auf eine deklarierte Seite', () => {
    expect(undeclaredTargets()).toEqual([]);
  });

  it('vergibt eindeutige Kennungen', () => {
    const ids = OPPORTUNITIES.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('lässt keine offene P0-Intention zu', () => {
    expect(coverageSummary().openPriority0).toEqual([]);
  });

  it('begründet jede nicht abgedeckte Anfrage mit einem nächsten Schritt', () => {
    for (const row of coverageMatrix()) {
      if (row.coverage === 'abgedeckt') {
        expect(row.action, `Abgedeckt, aber ohne Handlung: ${row.id}`).toBe('keine');
        expect(row.gap, `Abgedeckt, aber mit Lücke: ${row.id}`).toBeNull();
      } else {
        expect(row.action, `Lücke ohne Handlung: ${row.id}`).not.toBe('keine');
        expect(row.gap, `Lücke ohne Beschreibung: ${row.id}`).not.toBeNull();
      }
    }
  });

  it('führt jede Anfrage einer Zeile auf eine Seite, die es gibt', () => {
    for (const row of openGaps()) {
      if (row.page) expect(pageByPath(row.page), `Zielseite fehlt: ${row.page}`).toBeDefined();
    }
  });

  it('zählt die Abdeckung vollständig', () => {
    const summary = coverageSummary();
    expect(summary.covered + summary.partial + summary.missing).toBe(summary.total);
    expect(summary.total).toBe(OPPORTUNITIES.length);
  });
});
