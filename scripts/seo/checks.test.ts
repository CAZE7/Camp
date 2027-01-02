import { describe, expect, it } from 'vitest';

import { HARDWARE_PRESETS } from '../../components/registry/hardwarePresets';
import { pageByPath } from '../../lib/seo/inventory';
import { findNonTrailingSlashSiteUrls, resolveRichText } from '../../lib/seo/llms';
import { NORM_CATALOG } from '../../lib/seo/normCatalog';
import { buildPinterestSaveUrl, type PinCard } from '../../lib/seo/pinCards';
import {
  calculatorBundlesLoaded,
  checkAppIconsAndManifest,
  checkCalculatorBundles,
  checkCapabilityParity,
  checkContentRevisionTime,
  checkDataAlternateLink,
  checkEditorialMarkers,
  checkEmptyMarkdownTables,
  checkFontAssets,
  checkFontPreloads,
  checkHeavyLibraries,
  checkInitialScriptBudget,
  checkLlmsAlternateLink,
  checkLlmsArtifact,
  checkLlmsBundleSizeBudget,
  checkLlmsFullPriorityOrder,
  checkMarkdownNonStub,
  checkPage,
  checkRenderedPinCards,
  checkSitemap,
  checkStructuredData,
  checkStructuredDataGraphConsistency,
  checkUnexpandedTemplateTokens,
  checkUnlinkedSourceNorms,
  exportFileCandidates,
  heavyLibrariesLoaded,
  internalLinkTargets,
  metaContent,
  scriptSources,
  titleOf,
  unescapeHtml,
} from './checks';

/**
 * Die Prüfregeln entscheiden über „grün“ oder „rot“ des Exports. Ein Fehler in
 * einer Regel wäre schlimmer als keine Regel: Er würde eine Abweichung
 * durchwinken oder eine saubere Seite melden. Deshalb wird jede Regel hier mit
 * einem erfundenen Verstoß und einem sauberen Gegenstück geprüft.
 */

const ORIGIN = 'https://example.test';
const BASE = '/Camp';

const SAUBERE_SEITE = `<!doctype html><html lang="de"><head>
<title>Eine saubere Seite mit ausreichender Laenge</title>
<meta name="description" content="${'x'.repeat(80)}"/>
<link rel="canonical" href="${ORIGIN}${BASE}/seite/"/>
<meta name="robots" content="index, follow"/>
<meta property="og:title" content="Titel"/>
<meta property="og:description" content="Beschreibung"/>
<meta property="og:url" content="${ORIGIN}${BASE}/seite/"/>
<meta property="og:site_name" content="12V-Planer"/>
<meta property="og:locale" content="de_DE"/>
<meta property="og:image" content="${ORIGIN}${BASE}/og/seite.png"/>
<meta property="og:image:alt" content="Vorschaubild"/>
<meta property="og:image:width" content="1200"/>
<meta property="og:image:height" content="630"/>
<meta property="og:type" content="website"/>
<meta name="twitter:card" content="summary_large_image"/>
<meta name="twitter:title" content="Titel"/>
<meta name="twitter:description" content="Beschreibung"/>
<meta name="twitter:image" content="${ORIGIN}${BASE}/og/seite.png"/>
<meta name="twitter:image:alt" content="Vorschaubild"/>
<link rel="icon" href="${BASE}/icon.svg"/>
</head><body><main><h1>Überschrift</h1><h2>Abschnitt</h2><p>${'x'.repeat(100)}</p><img src="a.png" alt="Beschreibung"/></main></body></html>`;

const OPTIONS = { canonical: `${ORIGIN}${BASE}/seite/`, basePath: BASE, indexable: true };

describe('checkPage', () => {
  it('meldet eine saubere Seite nicht', () => {
    expect(checkPage('out/seite/index.html', SAUBERE_SEITE, OPTIONS)).toEqual([]);
  });

  it('erkennt einen fehlenden Canonical', () => {
    const html = SAUBERE_SEITE.replace(/<link rel="canonical"[^>]*\/>/, '');
    expect(checkPage('f', html, OPTIONS).map((f) => f.rule)).toContain('canonical');
  });

  it('erkennt einen Canonical auf die falsche Adresse', () => {
    const html = SAUBERE_SEITE.replace(`${BASE}/seite/`, `${BASE}/andere/`);
    expect(checkPage('f', html, OPTIONS).map((f) => f.rule)).toContain('canonical-ziel');
  });

  it('erkennt fehlende oder mehrere Hauptüberschriften', () => {
    expect(
      checkPage('f', SAUBERE_SEITE.replace('<h1>Überschrift</h1>', ''), OPTIONS).map((f) => f.rule)
    ).toContain('h1');
    expect(
      checkPage('f', SAUBERE_SEITE.replace('<h2>', '<h1>zwei</h1><h2>'), OPTIONS).map((f) => f.rule)
    ).toContain('h1');
  });

  it('zählt SVG-Titel im Seiteninhalt nicht als Dokumenttitel', () => {
    const html = SAUBERE_SEITE.replace('</main>', '<svg role="img"><title>Schaltbild</title></svg></main>');
    expect(checkPage('f', html, OPTIONS)).toEqual([]);
  });

  it('erkennt fehlende Vorschaukarten und ein fehlendes Icon', () => {
    const html = SAUBERE_SEITE.replace(/<meta property="og:image"[^>]*\/>/, '').replace(
      /<link rel="icon"[^>]*\/>/,
      ''
    );
    const rules = checkPage('f', html, OPTIONS).map((f) => f.rule);
    expect(rules).toContain('vorschaukarte');
    expect(rules).toContain('icon');
  });

  it('erkennt ein Vorschaubild außerhalb des Basis-Pfads', () => {
    const html = SAUBERE_SEITE.replace(`${BASE}/og/seite.png`, '/og/seite.png');
    expect(checkPage('f', html, OPTIONS).map((f) => f.rule)).toContain('og-bild-pfad');
  });

  it('erkennt ein Bild ohne Alternativtext', () => {
    const html = SAUBERE_SEITE.replace(' alt="Beschreibung"', '');
    expect(checkPage('f', html, OPTIONS).map((f) => f.rule)).toContain('bild-alternativtext');
  });

  it('verlangt noindex, wenn die Seite nicht indexiert werden soll', () => {
    const findings = checkPage('f', SAUBERE_SEITE, { ...OPTIONS, indexable: false });
    expect(findings.map((f) => f.rule)).toContain('crawler');
  });

  it('vergleicht Titel, Beschreibung und H1 mit den erwarteten Inventardaten', () => {
    const findings = checkPage('f', SAUBERE_SEITE, {
      ...OPTIONS,
      expectedTitle: 'Anderer Titel',
      expectedDescription: 'Andere Beschreibung',
      expectedH1: 'Andere H1',
    });
    expect(findings.map((finding) => finding.rule)).toEqual(
      expect.arrayContaining(['titel-inventar', 'beschreibung-inventar', 'h1-inventar'])
    );
  });

  it('verbietet Canonical und Social-Metadata auf technischen Fehlerseiten', () => {
    const noindex = SAUBERE_SEITE.replace('index, follow', 'noindex, follow').replace(
      /<meta (?:property="og:[^"]+"|name="twitter:[^"]+")[^>]*\/>/g,
      ''
    );
    const cleanErrorPage = noindex.replace(/<link rel="canonical"[^>]*\/>/, '');
    const options = {
      ...OPTIONS,
      indexable: false,
      forbidCanonical: true,
      forbidSocialMetadata: true,
      checkSocialMetadata: false,
    };
    expect(checkPage('404', cleanErrorPage, options)).toEqual([]);

    const inherited = cleanErrorPage.replace(
      '</head>',
      `<link rel="canonical" href="${ORIGIN}${BASE}/"/><meta property="og:title" content="Home"/></head>`
    );
    expect(checkPage('404', inherited, options).map((finding) => finding.rule)).toEqual(
      expect.arrayContaining(['canonical-verboten', 'vorschaukarte-verboten'])
    );
  });

  it('meldet einen zu langen Titel nur als Hinweis', () => {
    const html = SAUBERE_SEITE.replace('Eine saubere Seite mit ausreichender Laenge', 'x'.repeat(90));
    const findings = checkPage('f', html, OPTIONS);
    expect(findings.map((f) => f.rule)).toContain('titel-laenge');
    expect(findings.every((f) => f.rule !== 'titel-laenge' || f.severity === 'hinweis')).toBe(true);
  });

  it('prüft expectedOgType gegen og:type und meldet Abweichungen', () => {
    expect(
      checkPage('f', SAUBERE_SEITE, { ...OPTIONS, expectedOgType: 'article' }).map((f) => f.rule)
    ).toContain('vorschaukarte');
    const authorUrl = `${ORIGIN}${BASE}/ueber-12v-planer/#autor`;
    const articleHtml = SAUBERE_SEITE.replace(
      '<meta property="og:type" content="website"/>',
      `<meta property="og:type" content="article"/><meta property="article:author" content="${authorUrl}"/>`
    );
    expect(
      checkPage('f', articleHtml, {
        ...OPTIONS,
        expectedOgType: 'article',
        expectedArticleAuthor: authorUrl,
      })
    ).toEqual([]);
  });

  it('prüft article:author auf Artikel- und Nicht-Artikel-Seiten', () => {
    const authorUrl = `${ORIGIN}${BASE}/ueber-12v-planer/#autor`;
    const articleWithoutAuthor = SAUBERE_SEITE.replace(
      '<meta property="og:type" content="website"/>',
      '<meta property="og:type" content="article"/>'
    );
    expect(
      checkPage('f', articleWithoutAuthor, {
        ...OPTIONS,
        expectedOgType: 'article',
        expectedArticleAuthor: authorUrl,
      }).map((f) => f.rule)
    ).toContain('vorschaukarte');

    const articleWithBrandAuthor = SAUBERE_SEITE.replace(
      '<meta property="og:type" content="website"/>',
      '<meta property="og:type" content="article"/><meta property="article:author" content="12V-Planer"/>'
    );
    expect(
      checkPage('f', articleWithBrandAuthor, {
        ...OPTIONS,
        expectedOgType: 'article',
        expectedArticleAuthor: authorUrl,
      }).map((f) => f.rule)
    ).toContain('vorschaukarte');

    const articleWithDuplicateAuthor = SAUBERE_SEITE.replace(
      '<meta property="og:type" content="website"/>',
      `<meta property="og:type" content="article"/><meta property="article:author" content="${authorUrl}"/><meta property="article:author" content="${authorUrl}"/>`
    );
    expect(
      checkPage('f', articleWithDuplicateAuthor, {
        ...OPTIONS,
        expectedOgType: 'article',
        expectedArticleAuthor: authorUrl,
      }).map((f) => f.rule)
    ).toContain('vorschaukarte');

    const websiteWithArticleAuthor = SAUBERE_SEITE.replace(
      '<meta property="og:type" content="website"/>',
      `<meta property="og:type" content="website"/><meta property="article:author" content="${authorUrl}"/>`
    );
    expect(
      checkPage('f', websiteWithArticleAuthor, { ...OPTIONS, expectedOgType: 'website' }).map((f) => f.rule)
    ).toContain('vorschaukarte');
  });

  it('prüft mehrere og:image-Einträge deterministisch samt HTTPS/Basis-Pfad und genau einem twitter:image', () => {
    const multiOgHtml = SAUBERE_SEITE.replace(
      `<meta property="og:image" content="${ORIGIN}${BASE}/og/seite.png"/>
<meta property="og:image:alt" content="Vorschaubild"/>
<meta property="og:image:width" content="1200"/>
<meta property="og:image:height" content="630"/>`,
      `<meta property="og:image" content="${ORIGIN}${BASE}/pins/pin-1.png"/>
<meta property="og:image:width" content="1000"/>
<meta property="og:image:height" content="1500"/>
<meta property="og:image:alt" content="Pin-Vorschau"/>
<meta property="og:image" content="${ORIGIN}${BASE}/og/seite.png"/>
<meta property="og:image:width" content="1200"/>
<meta property="og:image:height" content="630"/>
<meta property="og:image:alt" content="Vorschaubild"/>`
    );

    const expectedOgImages = [
      { url: `${ORIGIN}${BASE}/pins/pin-1.png`, alt: 'Pin-Vorschau', width: 1000, height: 1500 },
      { url: `${ORIGIN}${BASE}/og/seite.png`, alt: 'Vorschaubild', width: 1200, height: 630 },
    ];
    const multiOptions = {
      ...OPTIONS,
      expectedOgImages,
      expectedTwitterImage: `${ORIGIN}${BASE}/og/seite.png`,
      expectedTwitterImageAlt: 'Vorschaubild',
    };

    expect(checkPage('f', multiOgHtml, multiOptions)).toEqual([]);

    // Falsche Reihenfolge wird erkannt
    expect(
      checkPage('f', multiOgHtml, {
        ...multiOptions,
        expectedOgImages: [expectedOgImages[1]!, expectedOgImages[0]!],
      }).map((f) => f.rule)
    ).toContain('vorschaukarte');

    // Zweites og:image außerhalb des Basis-Pfads wird erkannt
    const wrongSecondBase = multiOgHtml.replace(`${BASE}/og/seite.png`, '/og/seite.png');
    expect(checkPage('f', wrongSecondBase, multiOptions).map((f) => f.rule)).toContain('og-bild-pfad');

    // Zweites twitter:image bleibt verboten
    const duplicateTwitter = multiOgHtml.replace(
      `<meta name="twitter:image" content="${ORIGIN}${BASE}/og/seite.png"/>`,
      `<meta name="twitter:image" content="${ORIGIN}${BASE}/pins/pin-1.png"/><meta name="twitter:image" content="${ORIGIN}${BASE}/og/seite.png"/>`
    );
    expect(checkPage('f', duplicateTwitter, multiOptions).map((f) => f.rule)).toContain('vorschaukarte');
  });
});

describe('checkStructuredData', () => {
  const graph = (nodes: unknown[], extra = '') =>
    `<script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': nodes,
    })}</script>${extra}`;

  it('meldet eine Seite ohne strukturierte Beschreibung', () => {
    expect(checkStructuredData('f', '<html></html>', { origin: ORIGIN, basePath: BASE })[0]?.rule).toBe(
      'strukturierte-daten'
    );
  });

  it('meldet ungültiges JSON', () => {
    const html = '<script type="application/ld+json">{kaputt}</script>';
    expect(checkStructuredData('f', html, { origin: ORIGIN, basePath: BASE })[0]?.rule).toBe('json-ld');
  });

  it('verlangt Pflichtfelder der Anwendung', () => {
    const html = graph([{ '@type': 'WebApplication', url: `${ORIGIN}${BASE}/` }]);
    const rules = checkStructuredData('f', html, { origin: ORIGIN, basePath: BASE }).map((f) => f.rule);
    expect(rules).toContain('json-ld-pflichtfeld');
  });

  it('meldet seitenspezifische Schema-Typen, die das Inventar nicht ankündigt', () => {
    const html = graph([{ '@type': 'WebPage' }, { '@type': 'NewsArticle' }]);
    const rules = checkStructuredData('f', html, {
      origin: ORIGIN,
      basePath: BASE,
      expectedTypes: ['WebPage'],
    }).map((finding) => finding.rule);
    expect(rules).toContain('json-ld-inventar');
  });

  it('verlangt Text und Antwort je Frage', () => {
    const html = graph([{ '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: 'Frage?' }] }]);
    expect(checkStructuredData('f', html, { origin: ORIGIN, basePath: BASE }).map((f) => f.rule)).toContain(
      'json-ld-faq'
    );
  });

  it('erkennt fremde Adressen in der Beschreibung', () => {
    const html = graph([
      { '@type': 'WebSite', url: 'https://fremde-domain.test/', name: 'X', inLanguage: 'de-DE' },
    ]);
    expect(checkStructuredData('f', html, { origin: ORIGIN, basePath: BASE }).map((f) => f.rule)).toContain(
      'json-ld-adresse'
    );
  });

  it('lässt sameAs der Organisation zu und sperrt fremde Adressen an anderen Feldern', () => {
    const html = graph([
      {
        '@type': 'Organization',
        name: '12V-Planer',
        url: `${ORIGIN}${BASE}/`,
        sameAs: ['https://github.com/CAZE7/Camp', 'https://www.reddit.com/user/12V-Planer/'],
      },
    ]);
    expect(
      checkStructuredData('f', html, { origin: ORIGIN, basePath: BASE }).map((f) => f.rule)
    ).not.toContain('json-ld-adresse');

    const foreignUrl = graph([
      {
        '@type': 'Organization',
        name: '12V-Planer',
        url: 'https://github.com/CAZE7/Camp',
        sameAs: ['https://github.com/CAZE7/Camp'],
      },
    ]);
    expect(
      checkStructuredData('f', foreignUrl, { origin: ORIGIN, basePath: BASE }).map((f) => f.rule)
    ).toContain('json-ld-adresse');
  });

  it('validiert Organization.sameAs auf gültige, eindeutige externe HTTPS-URLs', () => {
    const baseOrg = {
      '@type': 'Organization',
      name: '12V-Planer',
      url: `${ORIGIN}${BASE}/`,
      knowsLanguage: 'de',
      description: 'Werkstatt für den Camper-Ausbau.',
      knowsAbout: ['Camper-Elektrik'],
      areaServed: [{ '@type': 'Country', name: 'Deutschland' }],
      email: 'kontakt@12v-planer.de',
      publishingPrinciples: `${ORIGIN}${BASE}/ueber-12v-planer/#methodik`,
      correctionsPolicy: `${ORIGIN}${BASE}/ueber-12v-planer/#kontakt`,
      contactPoint: {
        '@type': 'ContactPoint',
        contactType: 'editorial',
        email: 'kontakt@12v-planer.de',
        url: `${ORIGIN}${BASE}/impressum/`,
        availableLanguage: 'de',
      },
      address: {
        '@type': 'PostalAddress',
        postalCode: '22547',
        addressLocality: 'Hamburg',
        addressCountry: 'DE',
      },
    };

    const valid = graph([
      {
        ...baseOrg,
        sameAs: [
          'https://github.com/CAZE7/Camp',
          'https://www.reddit.com/user/12V-Planer/',
          'https://www.pinterest.com/elektroplanercamper/',
        ],
      },
    ]);
    expect(checkStructuredData('f', valid, { origin: ORIGIN, basePath: BASE })).toEqual([]);

    const invalidCases: Array<{ label: string; sameAs: unknown }> = [
      { label: 'leeres Array', sameAs: [] },
      { label: 'kein Array', sameAs: 'https://github.com/CAZE7/Camp' },
      { label: 'ungültige URL', sameAs: ['kein-url-format'] },
      { label: 'HTTP statt HTTPS', sameAs: ['http://github.com/CAZE7/Camp'] },
      {
        label: 'doppelte URL',
        sameAs: ['https://github.com/CAZE7/Camp', 'https://GITHUB.COM/CAZE7/Camp'],
      },
      { label: 'eigene Test-Origin', sameAs: [`${ORIGIN}/profil/`] },
      { label: 'eigene Produktiv-Domain', sameAs: ['https://12v-planer.de/'] },
      { label: 'Subdomain der eigenen Domain', sameAs: ['https://www.12v-planer.de/'] },
      { label: 'veraltete Domain', sameAs: ['https://elektroplaner-camper.de/'] },
      { label: 'Subdomain der veralteten Domain', sameAs: ['https://www.elektroplaner-camper.de/'] },
    ];

    for (const testCase of invalidCases) {
      const html = graph([{ ...baseOrg, sameAs: testCase.sameAs }]);
      const rules = checkStructuredData('f', html, { origin: ORIGIN, basePath: BASE }).map((f) => f.rule);
      expect(rules, `Fall "${testCase.label}" muss json-ld-sameas auslösen`).toContain('json-ld-sameas');
    }
  });

  it('lässt eine vollständige Beschreibung durch', () => {
    const html = graph([
      { '@type': 'WebSite', '@id': `${ORIGIN}${BASE}/#website`, url: `${ORIGIN}${BASE}/` },
      {
        '@type': 'WebPage',
        '@id': `${ORIGIN}${BASE}/seite/#webpage`,
        url: `${ORIGIN}${BASE}/seite/`,
        name: 'Überschrift',
        description: 'Beschreibung der Testseite.',
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
        hasPart: [{ '@id': `${ORIGIN}${BASE}/seite/#webapplication` }],
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Startseite', item: `${ORIGIN}${BASE}/` },
          { '@type': 'ListItem', position: 2, name: 'Überschrift', item: `${ORIGIN}${BASE}/seite/` },
        ],
      },
      {
        '@type': 'WebApplication',
        '@id': `${ORIGIN}${BASE}/seite/#webapplication`,
        name: 'Überschrift',
        description: 'Beschreibung der Testseite.',
        url: `${ORIGIN}${BASE}/seite/`,
        applicationCategory: 'UtilityApplication',
        operatingSystem: 'All',
        browserRequirements: 'HTML5, JavaScript',
        softwareVersion: '1.1.0',
        softwareHelp: [
          {
            '@type': 'CreativeWork',
            name: 'Methodik',
            url: `${ORIGIN}${BASE}/ueber-12v-planer/#methodik`,
          },
          {
            '@type': 'CreativeWork',
            name: 'Spezifikation',
            url: `${ORIGIN}${BASE}/data/capabilities.json`,
          },
        ],
        featureList: ['Querschnitt berechnen'],
        publisher: { '@id': `${ORIGIN}${BASE}/#organization` },
        author: { '@id': `${ORIGIN}${BASE}/#author` },
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
        mainEntityOfPage: { '@id': `${ORIGIN}${BASE}/seite/#webpage` },
        screenshot: `${ORIGIN}${BASE}/og/12v-planer.png`,
        dateModified: '2026-12-01',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
      },
      {
        '@type': 'FAQPage',
        mainEntity: [
          {
            '@type': 'Question',
            name: 'Frage?',
            acceptedAnswer: { '@type': 'Answer', text: 'Antwort.' },
          },
        ],
      },
    ]);
    const visible = `
      <nav aria-label="Pfad"><ol>
        <li><a href="${BASE}/">Startseite</a></li>
        <li><span aria-current="page">Überschrift</span></li>
      </ol></nav>
      <main><h1>Überschrift</h1>
        <section><h2>Häufige Fragen</h2>
          <details><summary>Frage?</summary><p>Antwort.</p></details>
        </section>
      </main>`;
    const options = {
      origin: ORIGIN,
      basePath: BASE,
      expectedTypes: ['WebPage', 'BreadcrumbList', 'WebApplication', 'FAQPage'],
      expectedCanonical: `${ORIGIN}${BASE}/seite/`,
      expectedH1: 'Überschrift',
      expectedDescription: 'Beschreibung der Testseite.',
    };
    expect(checkStructuredData('f', html + visible, options)).toEqual([]);
    expect(
      checkStructuredData('f', html + visible.replace('Antwort.', 'Andere Antwort.'), options).map(
        (finding) => finding.rule
      )
    ).toContain('json-ld-faq-abgleich');
  });

  it('lehnt ungültiges inLanguage auf Organization und BreadcrumbList ab', () => {
    const orgWithInLanguage = graph([
      {
        '@type': 'Organization',
        name: '12V-Planer',
        url: `${ORIGIN}${BASE}/`,
        inLanguage: 'de-DE',
        knowsLanguage: 'de',
        description: 'Planungswerkzeuge für den Camper-Ausbau.',
        knowsAbout: ['Camper-Elektrik'],
        areaServed: [{ '@type': 'Country', name: 'Deutschland' }],
      },
    ]);
    expect(
      checkStructuredData('f', orgWithInLanguage, { origin: ORIGIN, basePath: BASE }).map((f) => f.rule)
    ).toContain('json-ld-inlanguage-ungueltig');

    const breadcrumbWithInLanguage = graph([
      {
        '@type': 'BreadcrumbList',
        inLanguage: 'de-DE',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Startseite', item: `${ORIGIN}${BASE}/` },
        ],
      },
    ]);
    expect(
      checkStructuredData('f', breadcrumbWithInLanguage, { origin: ORIGIN, basePath: BASE }).map(
        (f) => f.rule
      )
    ).toContain('json-ld-inlanguage-ungueltig');
  });

  it('verlangt Fachkompetenz- und Vertrauensfelder an Organization und verbietet streetAddress', () => {
    const incompleteOrg = graph([
      {
        '@type': 'Organization',
        name: '12V-Planer',
        url: `${ORIGIN}${BASE}/`,
      },
    ]);
    const findings = checkStructuredData('f', incompleteOrg, { origin: ORIGIN, basePath: BASE });
    expect(findings.filter((f) => f.rule === 'json-ld-organisation')).toHaveLength(9);

    const completeOrg = graph([
      {
        '@type': 'Organization',
        name: '12V-Planer',
        url: `${ORIGIN}${BASE}/`,
        knowsLanguage: 'de',
        description: 'Werkstatt für den Camper-Ausbau.',
        knowsAbout: ['Camper-Elektrik'],
        areaServed: [
          { '@type': 'Country', name: 'Deutschland' },
          { '@type': 'Country', name: 'Österreich' },
          { '@type': 'Country', name: 'Schweiz' },
        ],
        email: 'kontakt@12v-planer.de',
        publishingPrinciples: `${ORIGIN}${BASE}/ueber-12v-planer/#methodik`,
        correctionsPolicy: `${ORIGIN}${BASE}/ueber-12v-planer/#kontakt`,
        contactPoint: {
          '@type': 'ContactPoint',
          contactType: 'editorial',
          email: 'kontakt@12v-planer.de',
          url: `${ORIGIN}${BASE}/impressum/`,
          availableLanguage: 'de',
        },
        address: {
          '@type': 'PostalAddress',
          postalCode: '22547',
          addressLocality: 'Hamburg',
          addressCountry: 'DE',
        },
      },
    ]);
    expect(checkStructuredData('f', completeOrg, { origin: ORIGIN, basePath: BASE })).toEqual([]);

    const orgWithStreetAddress = graph([
      {
        '@type': 'Organization',
        name: '12V-Planer',
        url: `${ORIGIN}${BASE}/`,
        knowsLanguage: 'de',
        description: 'Werkstatt für den Camper-Ausbau.',
        knowsAbout: ['Camper-Elektrik'],
        areaServed: [{ '@type': 'Country', name: 'Deutschland' }],
        email: 'kontakt@12v-planer.de',
        publishingPrinciples: `${ORIGIN}${BASE}/ueber-12v-planer/#methodik`,
        correctionsPolicy: `${ORIGIN}${BASE}/ueber-12v-planer/#kontakt`,
        contactPoint: {
          '@type': 'ContactPoint',
          contactType: 'editorial',
          email: 'kontakt@12v-planer.de',
          url: `${ORIGIN}${BASE}/impressum/`,
        },
        address: {
          '@type': 'PostalAddress',
          streetAddress: 'Musterstraße 1',
          postalCode: '22547',
          addressLocality: 'Hamburg',
          addressCountry: 'DE',
        },
      },
    ]);
    expect(
      checkStructuredData('f', orgWithStreetAddress, { origin: ORIGIN, basePath: BASE })
        .filter((f) => f.rule === 'json-ld-organisation')
        .map((f) => f.message)
    ).toEqual([expect.stringContaining('streetAddress')]);
  });

  it('verlangt featureList, browserRequirements, Zuordnung, screenshot und dateModified an WebApplication', () => {
    const missingFields = graph([
      {
        '@type': 'WebApplication',
        name: 'Rechner',
        description: 'Beschreibung.',
        url: `${ORIGIN}${BASE}/rechner/`,
        applicationCategory: 'UtilityApplication',
        operatingSystem: 'All',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
      },
    ]);
    const findings = checkStructuredData('f', missingFields, {
      origin: ORIGIN,
      basePath: BASE,
      expectedDateModified: '2026-12-01',
    });
    expect(findings.filter((f) => f.rule === 'json-ld-pflichtfeld').map((f) => f.message)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('featureList'),
        expect.stringContaining('browserRequirements'),
        expect.stringContaining('softwareVersion'),
        expect.stringContaining('softwareHelp'),
        expect.stringContaining('publisher'),
        expect.stringContaining('author'),
        expect.stringContaining('isPartOf'),
        expect.stringContaining('mainEntityOfPage'),
        expect.stringContaining('screenshot'),
      ])
    );
    expect(findings.map((f) => f.rule)).toContain('json-ld-date-modified');
  });

  it('prüft TechArticle-Knoten auf Pflichtfelder (inkl. author), dateModified und Übereinstimmung mit H1, Beschreibung und Canonical', () => {
    const validArticle = graph([
      {
        '@type': 'WebPage',
        '@id': `${ORIGIN}${BASE}/artikel/#webpage`,
        url: `${ORIGIN}${BASE}/artikel/`,
        name: 'Artikel-H1',
        description: 'Artikel-Beschreibung.',
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
        dateModified: '2026-11-01',
      },
      {
        '@type': 'TechArticle',
        '@id': `${ORIGIN}${BASE}/artikel/#article`,
        url: `${ORIGIN}${BASE}/artikel/`,
        headline: 'Artikel-H1',
        description: 'Artikel-Beschreibung.',
        inLanguage: 'de-DE',
        author: { '@id': `${ORIGIN}${BASE}/#organization` },
        publisher: { '@id': `${ORIGIN}${BASE}/#organization` },
        mainEntityOfPage: { '@id': `${ORIGIN}${BASE}/artikel/#webpage` },
        dateModified: '2026-11-01',
        about: {
          '@type': 'DefinedTerm',
          '@id': `${ORIGIN}${BASE}/#topic-artikel`,
          name: 'Artikel-Thema',
          description: 'Kurzbeschreibung des Themas.',
          url: `${ORIGIN}${BASE}/artikel/`,
        },
      },
    ]);
    expect(
      checkStructuredData('f', validArticle, {
        origin: ORIGIN,
        basePath: BASE,
        expectedTypes: ['WebPage', 'TechArticle'],
        expectedCanonical: `${ORIGIN}${BASE}/artikel/`,
        expectedH1: 'Artikel-H1',
        expectedDescription: 'Artikel-Beschreibung.',
        expectedDateModified: '2026-11-01',
      })
    ).toEqual([]);

    const brokenArticle = graph([
      {
        '@type': 'TechArticle',
        url: `${ORIGIN}${BASE}/falsch/`,
        headline: 'Andere H1',
        description: 'Andere Beschreibung.',
      },
    ]);
    const rules = checkStructuredData('f', brokenArticle, {
      origin: ORIGIN,
      basePath: BASE,
      expectedCanonical: `${ORIGIN}${BASE}/artikel/`,
      expectedH1: 'Artikel-H1',
      expectedDescription: 'Artikel-Beschreibung.',
      expectedDateModified: '2026-11-01',
    }).map((f) => f.rule);
    expect(rules).toEqual(
      expect.arrayContaining([
        'json-ld-pflichtfeld',
        'json-ld-date-modified',
        'json-ld-url',
        'json-ld-h1',
        'json-ld-beschreibung',
      ])
    );
  });

  it('prüft HowTo-Knoten auf Pflichtfelder (inkl. author), dateModified und gültige HowToStep-Einträge', () => {
    const validHowTo = graph([
      {
        '@type': 'HowTo',
        '@id': `${ORIGIN}${BASE}/guide/#howto`,
        url: `${ORIGIN}${BASE}/guide/`,
        name: 'Leitfaden-H1',
        description: 'Leitfaden-Beschreibung.',
        inLanguage: 'de-DE',
        author: { '@id': `${ORIGIN}${BASE}/#organization` },
        dateModified: '2026-12-01',
        step: [{ '@type': 'HowToStep', position: 1, name: '1. Planung', text: 'Grundriss zeichnen.' }],
      },
    ]);
    expect(
      checkStructuredData('f', validHowTo, {
        origin: ORIGIN,
        basePath: BASE,
        expectedTypes: ['HowTo'],
        expectedH1: 'Leitfaden-H1',
        expectedDescription: 'Leitfaden-Beschreibung.',
        expectedDateModified: '2026-12-01',
      })
    ).toEqual([]);

    const brokenHowTo = graph([
      {
        '@type': 'HowTo',
        name: 'Falsch',
        description: 'Beschreibung.',
        inLanguage: 'de-DE',
        step: [{ '@type': 'HowToStep', name: 'Ohne Text' }],
      },
    ]);
    const rules = checkStructuredData('f', brokenHowTo, {
      origin: ORIGIN,
      basePath: BASE,
      expectedH1: 'Leitfaden-H1',
      expectedDateModified: '2026-12-01',
    }).map((f) => f.rule);
    expect(rules).toEqual(
      expect.arrayContaining(['json-ld-pflichtfeld', 'json-ld-date-modified', 'json-ld-howto', 'json-ld-h1'])
    );
  });

  it('prüft erwartetes und verbotenes dateModified auf WebPage- und CollectionPage-Knoten', () => {
    const valid = graph([
      {
        '@type': 'CollectionPage',
        url: `${ORIGIN}${BASE}/rechner/`,
        name: 'Rechner',
        description: 'Übersicht',
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
        dateModified: '2026-10-01',
      },
    ]);
    expect(
      checkStructuredData('f', valid, {
        origin: ORIGIN,
        basePath: BASE,
        expectedDateModified: '2026-10-01',
      })
    ).toEqual([]);

    expect(
      checkStructuredData('f', valid, {
        origin: ORIGIN,
        basePath: BASE,
        expectedDateModified: '2026-11-01',
      }).map((finding) => finding.rule)
    ).toContain('json-ld-date-modified');

    expect(
      checkStructuredData('f', valid, {
        origin: ORIGIN,
        basePath: BASE,
        forbidDateModified: true,
      }).map((finding) => finding.rule)
    ).toContain('json-ld-date-modified-verboten');
  });

  it('prüft Bild-Parität von WebPage.image, TechArticle.image und WebApplication.screenshot gegen expectedPrimaryImageUrl', () => {
    const expectedPin = `${ORIGIN}${BASE}/pins/kabelquerschnitt-12v.png`;
    const fallbackImage = `${ORIGIN}${BASE}/og/12v-planer.png`;
    const makeDoc = (images: { webPage?: unknown; article?: unknown; screenshot?: unknown }) =>
      graph([
        {
          '@type': 'WebPage',
          '@id': `${ORIGIN}${BASE}/seite/#webpage`,
          url: `${ORIGIN}${BASE}/seite/`,
          name: 'Titel',
          description: 'Beschreibung.',
          isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
          hasPart: [{ '@id': `${ORIGIN}${BASE}/seite/#webapplication` }],
          ...(images.webPage !== undefined ? { image: images.webPage } : {}),
        },
        {
          '@type': 'TechArticle',
          '@id': `${ORIGIN}${BASE}/seite/#article`,
          url: `${ORIGIN}${BASE}/seite/`,
          headline: 'Titel',
          description: 'Beschreibung.',
          inLanguage: 'de-DE',
          author: { '@id': `${ORIGIN}${BASE}/#author` },
          publisher: { '@id': `${ORIGIN}${BASE}/#organization` },
          mainEntityOfPage: { '@id': `${ORIGIN}${BASE}/seite/#webpage` },
          about: {
            '@type': 'DefinedTerm',
            '@id': `${ORIGIN}${BASE}/#topic-test`,
            name: 'Test',
            description: 'Beschreibung.',
          },
          ...(images.article !== undefined ? { image: images.article } : {}),
        },
        {
          '@type': 'WebApplication',
          '@id': `${ORIGIN}${BASE}/seite/#webapplication`,
          url: `${ORIGIN}${BASE}/seite/`,
          name: 'Titel',
          description: 'Beschreibung.',
          applicationCategory: 'UtilityApplication',
          operatingSystem: 'All',
          browserRequirements: 'HTML5, JavaScript',
          softwareVersion: '1.1.0',
          softwareHelp: [
            {
              '@type': 'CreativeWork',
              name: 'Methodik',
              url: `${ORIGIN}${BASE}/ueber-12v-planer/#methodik`,
            },
          ],
          featureList: ['Rechnen'],
          publisher: { '@id': `${ORIGIN}${BASE}/#organization` },
          author: { '@id': `${ORIGIN}${BASE}/#author` },
          isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
          mainEntityOfPage: { '@id': `${ORIGIN}${BASE}/seite/#webpage` },
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
          ...(images.screenshot !== undefined ? { screenshot: images.screenshot } : {}),
        },
      ]);

    const matching = makeDoc({
      webPage: [{ '@type': 'ImageObject', url: expectedPin, contentUrl: expectedPin }],
      article: expectedPin,
      screenshot: expectedPin,
    });
    expect(
      checkStructuredData('f', matching, {
        origin: ORIGIN,
        basePath: BASE,
        expectedPrimaryImageUrl: expectedPin,
      })
    ).toEqual([]);

    const drifted = makeDoc({
      webPage: undefined,
      article: fallbackImage,
      screenshot: fallbackImage,
    });
    const bildFindings = checkStructuredData('f', drifted, {
      origin: ORIGIN,
      basePath: BASE,
      expectedPrimaryImageUrl: expectedPin,
    }).filter((finding) => finding.rule === 'json-ld-bild');
    expect(bildFindings).toHaveLength(3);
    expect(bildFindings.map((finding) => finding.message)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('WebPage.image'),
        expect.stringContaining('TechArticle.image'),
        expect.stringContaining('WebApplication.screenshot'),
      ])
    );
  });

  it('verlangt WebApplication-@id in WebPage.hasPart, sobald WebApplication vorhanden ist', () => {
    const missingHasPart = graph([
      {
        '@type': 'WebPage',
        '@id': `${ORIGIN}${BASE}/rechner/#webpage`,
        url: `${ORIGIN}${BASE}/rechner/`,
        name: 'Rechner',
        description: 'Beschreibung.',
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
        hasPart: [{ '@id': `${ORIGIN}${BASE}/rechner/#faq` }],
      },
      {
        '@type': 'FAQPage',
        '@id': `${ORIGIN}${BASE}/rechner/#faq`,
        mainEntity: [
          {
            '@type': 'Question',
            name: 'Wie funktioniert der Rechner?',
            acceptedAnswer: { '@type': 'Answer', text: 'Direkt im Browser.' },
          },
        ],
      },
      {
        '@type': 'WebApplication',
        '@id': `${ORIGIN}${BASE}/rechner/#webapplication`,
        url: `${ORIGIN}${BASE}/rechner/`,
        name: 'Rechner',
        description: 'Beschreibung.',
        applicationCategory: 'UtilityApplication',
        operatingSystem: 'All',
        browserRequirements: 'HTML5, JavaScript',
        softwareVersion: '1.1.0',
        softwareHelp: [
          {
            '@type': 'CreativeWork',
            name: 'Methodik',
            url: `${ORIGIN}${BASE}/ueber-12v-planer/#methodik`,
          },
        ],
        featureList: ['Rechnen'],
        publisher: { '@id': `${ORIGIN}${BASE}/#organization` },
        author: { '@id': `${ORIGIN}${BASE}/#author` },
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
        mainEntityOfPage: { '@id': `${ORIGIN}${BASE}/rechner/#webpage` },
        screenshot: `${ORIGIN}${BASE}/og/12v-planer.png`,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
      },
    ]);

    const findings = checkStructuredData('f', missingHasPart, { origin: ORIGIN, basePath: BASE });
    const hasPartFindings = findings.filter((finding) => finding.rule === 'json-ld-haspart');
    expect(hasPartFindings).toHaveLength(1);
    expect(hasPartFindings[0]?.message).toContain('WebApplication');
  });

  it('lehnt BreadcrumbList, ItemList und unbekannte @id in WebPage.hasPart / CollectionPage.hasPart ab und erlaubt CreativeWork-Untertypen', () => {
    const withBreadcrumbInHasPart = graph([
      {
        '@type': 'WebPage',
        '@id': `${ORIGIN}${BASE}/seite/#webpage`,
        url: `${ORIGIN}${BASE}/seite/`,
        name: 'Seite',
        description: 'Beschreibung.',
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
        breadcrumb: { '@id': `${ORIGIN}${BASE}/seite/#breadcrumb` },
        hasPart: [{ '@id': `${ORIGIN}${BASE}/seite/#breadcrumb` }],
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${ORIGIN}${BASE}/seite/#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Startseite', item: `${ORIGIN}${BASE}/` },
        ],
      },
    ]);
    const breadcrumbFindings = checkStructuredData('f', withBreadcrumbInHasPart, {
      origin: ORIGIN,
      basePath: BASE,
    }).filter((finding) => finding.rule === 'json-ld-haspart');
    expect(breadcrumbFindings).toHaveLength(1);
    expect(breadcrumbFindings[0]?.severity).toBe('fehler');
    expect(breadcrumbFindings[0]?.message).toContain('BreadcrumbList');

    const withItemListInCollectionHasPart = graph([
      {
        '@type': 'CollectionPage',
        '@id': `${ORIGIN}${BASE}/beispiele/#webpage`,
        url: `${ORIGIN}${BASE}/beispiele/`,
        name: 'Beispiele',
        description: 'Beschreibung.',
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
        mainEntity: { '@id': `${ORIGIN}${BASE}/beispiele/#itemlist` },
        hasPart: [{ '@id': `${ORIGIN}${BASE}/beispiele/#itemlist` }],
      },
      {
        '@type': 'ItemList',
        '@id': `${ORIGIN}${BASE}/beispiele/#itemlist`,
        name: 'Beispiele',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Beispiel', url: `${ORIGIN}${BASE}/beispiele/` },
        ],
      },
    ]);
    const itemListFindings = checkStructuredData('f', withItemListInCollectionHasPart, {
      origin: ORIGIN,
      basePath: BASE,
    }).filter((finding) => finding.rule === 'json-ld-haspart');
    expect(itemListFindings).toHaveLength(1);
    expect(itemListFindings[0]?.severity).toBe('fehler');
    expect(itemListFindings[0]?.message).toContain('ItemList');

    const withUnresolvedHasPart = graph([
      {
        '@type': 'WebPage',
        '@id': `${ORIGIN}${BASE}/seite/#webpage`,
        url: `${ORIGIN}${BASE}/seite/`,
        name: 'Seite',
        description: 'Beschreibung.',
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
        hasPart: [{ '@id': `${ORIGIN}${BASE}/seite/#fehlt` }],
      },
    ]);
    const unresolvedFindings = checkStructuredData('f', withUnresolvedHasPart, {
      origin: ORIGIN,
      basePath: BASE,
    }).filter((finding) => finding.rule === 'json-ld-haspart');
    expect(unresolvedFindings).toHaveLength(1);
    expect(unresolvedFindings[0]?.severity).toBe('fehler');
    expect(unresolvedFindings[0]?.message).toContain('#fehlt');

    const validCreativeWorkHasPart = graph([
      {
        '@type': 'WebPage',
        '@id': `${ORIGIN}${BASE}/seite/#webpage`,
        url: `${ORIGIN}${BASE}/seite/`,
        name: 'Seite',
        description: 'Beschreibung.',
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
        breadcrumb: { '@id': `${ORIGIN}${BASE}/seite/#breadcrumb` },
        hasPart: [{ '@id': `${ORIGIN}${BASE}/seite/#faq` }, { '@id': `${ORIGIN}${BASE}/seite/#howto` }],
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${ORIGIN}${BASE}/seite/#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Startseite', item: `${ORIGIN}${BASE}/` },
        ],
      },
      {
        '@type': 'FAQPage',
        '@id': `${ORIGIN}${BASE}/seite/#faq`,
        mainEntity: [
          {
            '@type': 'Question',
            name: 'Frage?',
            acceptedAnswer: { '@type': 'Answer', text: 'Antwort.' },
          },
        ],
      },
      {
        '@type': 'HowTo',
        '@id': `${ORIGIN}${BASE}/seite/#howto`,
        name: 'Anleitung',
        step: [{ '@type': 'HowToStep', position: 1, name: 'Schritt 1', text: 'Text.' }],
      },
    ]);
    const validFindings = checkStructuredData('f', validCreativeWorkHasPart, {
      origin: ORIGIN,
      basePath: BASE,
    }).filter((finding) => finding.rule === 'json-ld-haspart');
    expect(validFindings).toEqual([]);
  });

  it('prüft DataCatalog auf Katalog-Routen inkl. Pflichtfelder und weist DataCatalog auf Nicht-Katalog-Routen zurück', () => {
    const datasetUrl = `${ORIGIN}${BASE}/data/capabilities.json`;
    const spdxLicense = 'https://spdx.org/licenses/ISC.html';
    const validCatalog = graph([
      {
        '@type': 'DataCatalog',
        '@id': `${ORIGIN}${BASE}/#datacatalog`,
        name: '12V-Planer Referenzdatensätze (JSON)',
        description: 'Maschinenlesbare JSON-Referenzdatensätze: /data/capabilities.json.',
        url: datasetUrl,
        inLanguage: 'de-DE',
        license: spdxLicense,
        dataset: [
          {
            '@type': 'Dataset',
            name: 'capabilities.json',
            description: 'Übersicht aller Rechner und Werkzeuge.',
            url: datasetUrl,
            license: spdxLicense,
            version: '1.1.0',
            dateModified: '2026-12-01',
            includedInDataCatalog: { '@id': `${ORIGIN}${BASE}/#datacatalog` },
            variableMeasured: ['Eingabeparameter'],
            measurementTechnique: 'Build-Zeit-Ableitung aus TypeScript-Modulen',
            keywords: ['12V-Planer', 'JSON-API'],
            distribution: {
              '@type': 'DataDownload',
              encodingFormat: 'application/json',
              contentUrl: datasetUrl,
            },
          },
        ],
      },
      {
        '@type': 'WebPage',
        url: `${ORIGIN}${BASE}/seite/`,
        name: 'Überschrift',
        description: 'Beschreibung.',
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
      },
    ]);

    expect(
      checkStructuredData('f', validCatalog, {
        origin: ORIGIN,
        basePath: BASE,
        expectedTypes: ['WebPage', 'DataCatalog'],
        expectedDatasetUrls: [datasetUrl],
      })
    ).toEqual([]);

    // Non-catalog indexable route: DataCatalog without inventory declaration triggers json-ld-inventar.
    expect(
      checkStructuredData('f', validCatalog, {
        origin: ORIGIN,
        basePath: BASE,
        expectedTypes: ['WebPage'],
      }).map((f) => f.rule)
    ).toContain('json-ld-inventar');

    // Non-catalog route with forbidDataCatalog: rejects DataCatalog via json-ld-datacatalog.
    expect(
      checkStructuredData('f', validCatalog, {
        origin: ORIGIN,
        basePath: BASE,
        forbidDataCatalog: true,
      }).map((f) => f.rule)
    ).toContain('json-ld-datacatalog');

    // Non-catalog route without DataCatalog passes with forbidDataCatalog.
    const pageWithoutCatalog = graph([
      {
        '@type': 'WebPage',
        url: `${ORIGIN}${BASE}/seite/`,
        name: 'Überschrift',
        description: 'Beschreibung.',
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
      },
    ]);
    expect(
      checkStructuredData('f', pageWithoutCatalog, {
        origin: ORIGIN,
        basePath: BASE,
        expectedTypes: ['WebPage'],
        forbidDataCatalog: true,
      })
    ).toEqual([]);

    // Non-canonical route: top-level DataCatalog has no dateModified while nested Dataset keeps its dateModified.
    expect(
      checkStructuredData('f', validCatalog, {
        origin: ORIGIN,
        basePath: BASE,
        forbidDateModified: true,
      })
    ).toEqual([]);

    expect(
      checkStructuredData('f', validCatalog, {
        origin: ORIGIN,
        basePath: BASE,
        expectedTypes: ['WebPage', 'DataCatalog'],
        expectedDatasetUrls: [datasetUrl, `${ORIGIN}${BASE}/data/templates.json`],
      }).map((f) => f.rule)
    ).toContain('json-ld-datacatalog');

    const brokenCatalog = graph([
      {
        '@type': 'DataCatalog',
        name: 'Kaputt',
        description: 'Ohne Lizenz.',
        url: datasetUrl,
        inLanguage: 'de-DE',
        dataset: [
          {
            '@type': 'Dataset',
            name: 'Ohne Metadaten',
            description: 'Beschreibung.',
            url: datasetUrl,
            distribution: {
              '@type': 'DataDownload',
              encodingFormat: 'application/json',
              contentUrl: datasetUrl,
            },
          },
        ],
      },
    ]);
    const brokenMessages = checkStructuredData('f', brokenCatalog, { origin: ORIGIN, basePath: BASE })
      .filter((f) => f.rule === 'json-ld-datacatalog')
      .map((f) => f.message);
    expect(brokenMessages).toEqual(
      expect.arrayContaining([
        expect.stringContaining('DataCatalog ohne license'),
        expect.stringContaining('Dataset[0] ohne license'),
        expect.stringContaining('Dataset[0] ohne version'),
        expect.stringContaining('Dataset[0] ohne nicht-leeres variableMeasured'),
        expect.stringContaining('Dataset[0] ohne measurementTechnique'),
        expect.stringContaining('Dataset[0] ohne nicht-leeres keywords'),
        expect.stringContaining('Dataset[0] ohne gültiges includedInDataCatalog'),
        expect.stringContaining('Dataset[0] ohne gültiges dateModified'),
      ])
    );
  });

  it('prüft, dass same-page Fragment-@ids von ItemList-Product-Knoten im DOM existieren', () => {
    const canonical = `${ORIGIN}${BASE}/camper-elektrik/ladebooster/`;
    const itemListHtml = (fragment: string) =>
      graph([
        {
          '@type': 'ItemList',
          '@id': `${canonical}#itemlist`,
          name: 'Ladebooster',
          numberOfItems: 1,
          itemListElement: [
            {
              '@type': 'ListItem',
              position: 1,
              name: 'Victron Orion 30 A',
              item: {
                '@type': 'Product',
                '@id': `${canonical}#${fragment}`,
                name: 'Victron Orion 30 A',
              },
            },
          ],
        },
      ]) + '<article id="p-orion-30"><h3>Victron Orion 30 A</h3></article>';

    const options = {
      origin: ORIGIN,
      basePath: BASE,
      expectedTypes: ['ItemList'],
      expectedCanonical: canonical,
    };

    expect(checkStructuredData('f', itemListHtml('p-orion-30'), options)).toEqual([]);
    expect(checkStructuredData('f', itemListHtml('product-orion-30'), options).map((f) => f.rule)).toContain(
      'json-ld-itemlist-anker'
    );
  });

  it('akzeptiert Person als sharedSiteType, verlangt Autor-Felder und lehnt inLanguage auf Person ab', () => {
    const validPerson = graph([
      {
        '@type': 'Person',
        '@id': `${ORIGIN}${BASE}/#author`,
        name: 'Jonas Rieckhoff',
        url: `${ORIGIN}${BASE}/ueber-12v-planer/#autor`,
        jobTitle: 'Selbstausbauer und Betreiber von 12v-planer.de',
        description: 'Selbstausbauer und Betreiber von 12v-planer.de.',
        knowsLanguage: 'de',
        knowsAbout: ['Camper-Selbstausbau', '12-V-Camper-Elektrik'],
        worksFor: { '@id': `${ORIGIN}${BASE}/#organization` },
      },
      {
        '@type': 'WebPage',
        url: `${ORIGIN}${BASE}/seite/`,
        name: 'Überschrift',
        description: 'Beschreibung.',
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
      },
    ]);
    expect(
      checkStructuredData('f', validPerson, {
        origin: ORIGIN,
        basePath: BASE,
        expectedTypes: ['WebPage'],
      })
    ).toEqual([]);

    const incompletePerson = graph([
      {
        '@type': 'Person',
        '@id': `${ORIGIN}${BASE}/#author`,
        name: 'Jonas Rieckhoff',
        url: `${ORIGIN}${BASE}/ueber-12v-planer/#autor`,
      },
    ]);
    expect(
      checkStructuredData('f', incompletePerson, { origin: ORIGIN, basePath: BASE }).filter(
        (f) => f.rule === 'json-ld-person'
      )
    ).toHaveLength(4);

    const personWithInLanguage = graph([
      {
        '@type': 'Person',
        '@id': `${ORIGIN}${BASE}/#author`,
        name: 'Jonas Rieckhoff',
        url: `${ORIGIN}${BASE}/ueber-12v-planer/#autor`,
        jobTitle: 'Selbstausbauer',
        description: 'Beschreibung.',
        knowsLanguage: 'de',
        knowsAbout: ['12-V-Camper-Elektrik'],
        inLanguage: 'de-DE',
      },
    ]);
    expect(
      checkStructuredData('f', personWithInLanguage, { origin: ORIGIN, basePath: BASE }).map((f) => f.rule)
    ).toContain('json-ld-inlanguage-ungueltig');
  });

  it('lässt kuratierte Norm-Verlagsadressen nur als exakte NORM_CATALOG-URLs auf TechArticle.citation zu', () => {
    const validCitation = graph([
      {
        '@type': 'TechArticle',
        '@id': `${ORIGIN}${BASE}/artikel/#article`,
        url: `${ORIGIN}${BASE}/artikel/`,
        headline: 'Artikel-H1',
        description: 'Artikel-Beschreibung.',
        inLanguage: 'de-DE',
        author: { '@id': `${ORIGIN}${BASE}/#author` },
        publisher: { '@id': `${ORIGIN}${BASE}/#organization` },
        mainEntityOfPage: { '@id': `${ORIGIN}${BASE}/artikel/#webpage` },
        citation: [
          {
            '@type': 'CreativeWork',
            name: 'DIN VDE 0298-4',
            url: NORM_CATALOG['din-vde-0298-4'].url,
            publisher: { '@type': 'Organization', name: 'VDE Verlag' },
          },
        ],
      },
    ]);
    expect(
      checkStructuredData('f', validCitation, { origin: ORIGIN, basePath: BASE }).map((f) => f.rule)
    ).not.toContain('json-ld-adresse');

    const uncatalogedPathOnKnownOrigin = graph([
      {
        '@type': 'TechArticle',
        '@id': `${ORIGIN}${BASE}/artikel/#article`,
        url: `${ORIGIN}${BASE}/artikel/`,
        headline: 'Artikel-H1',
        description: 'Artikel-Beschreibung.',
        inLanguage: 'de-DE',
        author: { '@id': `${ORIGIN}${BASE}/#author` },
        publisher: { '@id': `${ORIGIN}${BASE}/#organization` },
        mainEntityOfPage: { '@id': `${ORIGIN}${BASE}/artikel/#webpage` },
        citation: [
          {
            '@type': 'CreativeWork',
            name: 'DIN VDE 0298-4',
            url: 'https://www.vde-verlag.de/normen/suchergebnis.html?search=DIN+VDE+0298-4',
            publisher: { '@type': 'Organization', name: 'VDE Verlag' },
          },
        ],
      },
    ]);
    expect(
      checkStructuredData('f', uncatalogedPathOnKnownOrigin, { origin: ORIGIN, basePath: BASE }).map(
        (f) => f.rule
      )
    ).toContain('json-ld-adresse');

    const unknownCitationOrigin = graph([
      {
        '@type': 'TechArticle',
        '@id': `${ORIGIN}${BASE}/artikel/#article`,
        url: `${ORIGIN}${BASE}/artikel/`,
        headline: 'Artikel-H1',
        description: 'Artikel-Beschreibung.',
        inLanguage: 'de-DE',
        author: { '@id': `${ORIGIN}${BASE}/#author` },
        publisher: { '@id': `${ORIGIN}${BASE}/#organization` },
        mainEntityOfPage: { '@id': `${ORIGIN}${BASE}/artikel/#webpage` },
        citation: [
          {
            '@type': 'CreativeWork',
            name: 'Unbekannt',
            url: 'https://fremde-domain.test/norm',
          },
        ],
      },
    ]);
    expect(
      checkStructuredData('f', unknownCitationOrigin, { origin: ORIGIN, basePath: BASE }).map((f) => f.rule)
    ).toContain('json-ld-adresse');

    const normOriginOutsideCitation = graph([
      {
        '@type': 'TechArticle',
        '@id': `${ORIGIN}${BASE}/artikel/#article`,
        url: 'https://www.vde-verlag.de/normen/0200308/din-vde-0298-4-vde-0298-4-2023-06.html',
        headline: 'Artikel-H1',
        description: 'Artikel-Beschreibung.',
        inLanguage: 'de-DE',
        author: { '@id': `${ORIGIN}${BASE}/#author` },
        publisher: { '@id': `${ORIGIN}${BASE}/#organization` },
        mainEntityOfPage: { '@id': `${ORIGIN}${BASE}/artikel/#webpage` },
      },
    ]);
    expect(
      checkStructuredData('f', normOriginOutsideCitation, { origin: ORIGIN, basePath: BASE }).map(
        (f) => f.rule
      )
    ).toContain('json-ld-adresse');
  });

  it('lässt kuratierte SPDX-Lizenz-URLs nur auf DataCatalog.license und Dataset.license zu', () => {
    const datasetUrl = `${ORIGIN}${BASE}/data/capabilities.json`;
    const spdxLicense = 'https://spdx.org/licenses/ISC.html';

    const unknownLicenseOrigin = graph([
      {
        '@type': 'DataCatalog',
        name: 'Katalog',
        description: 'Beschreibung.',
        url: datasetUrl,
        inLanguage: 'de-DE',
        license: 'https://fremde-lizenz.test/ISC.html',
        dataset: [
          {
            '@type': 'Dataset',
            name: 'capabilities.json',
            description: 'Beschreibung.',
            url: datasetUrl,
            license: 'https://fremde-lizenz.test/ISC.html',
            version: '1.1.0',
            dateModified: '2026-12-01',
            distribution: {
              '@type': 'DataDownload',
              encodingFormat: 'application/json',
              contentUrl: datasetUrl,
            },
          },
        ],
      },
    ]);
    expect(
      checkStructuredData('f', unknownLicenseOrigin, { origin: ORIGIN, basePath: BASE }).map((f) => f.rule)
    ).toContain('json-ld-adresse');

    const spdxOnDatasetUrl = graph([
      {
        '@type': 'DataCatalog',
        name: 'Katalog',
        description: 'Beschreibung.',
        url: datasetUrl,
        inLanguage: 'de-DE',
        license: spdxLicense,
        dataset: [
          {
            '@type': 'Dataset',
            name: 'capabilities.json',
            description: 'Beschreibung.',
            url: spdxLicense,
            license: spdxLicense,
            version: '1.1.0',
            dateModified: '2026-12-01',
            distribution: {
              '@type': 'DataDownload',
              encodingFormat: 'application/json',
              contentUrl: datasetUrl,
            },
          },
        ],
      },
    ]);
    expect(
      checkStructuredData('f', spdxOnDatasetUrl, { origin: ORIGIN, basePath: BASE }).map((f) => f.rule)
    ).toContain('json-ld-adresse');

    const spdxOutsideCatalog = graph([
      {
        '@type': 'WebApplication',
        name: 'Rechner',
        description: 'Beschreibung.',
        url: `${ORIGIN}${BASE}/rechner/`,
        applicationCategory: 'UtilityApplication',
        operatingSystem: 'All',
        browserRequirements: 'HTML5, JavaScript',
        featureList: ['Rechnen'],
        publisher: { '@id': `${ORIGIN}${BASE}/#organization` },
        author: { '@id': `${ORIGIN}${BASE}/#author` },
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
        mainEntityOfPage: { '@id': `${ORIGIN}${BASE}/rechner/#webpage` },
        screenshot: `${ORIGIN}${BASE}/og/12v-planer.png`,
        license: spdxLicense,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
      },
    ]);
    expect(
      checkStructuredData('f', spdxOutsideCatalog, { origin: ORIGIN, basePath: BASE }).map((f) => f.rule)
    ).toContain('json-ld-adresse');
  });

  it('prüft WebApplication.potentialAction auf kanonischen Werkzeugseiten und verbietet es auf Sekundärseiten', () => {
    const urlTemplate = `${ORIGIN}${BASE}/tools/dach/?vehicle={vehicle}`;
    const validApp = graph([
      {
        '@type': 'WebPage',
        '@id': `${ORIGIN}${BASE}/tools/dach/#webpage`,
        url: `${ORIGIN}${BASE}/tools/dach/`,
        name: 'Dach-Planer',
        description: 'Dachbelegung planen.',
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
        hasPart: [{ '@id': `${ORIGIN}${BASE}/tools/dach/#webapplication` }],
      },
      {
        '@type': 'WebApplication',
        '@id': `${ORIGIN}${BASE}/tools/dach/#webapplication`,
        url: `${ORIGIN}${BASE}/tools/dach/`,
        name: 'Dach-Planer',
        description: 'Dachbelegung planen.',
        applicationCategory: 'UtilityApplication',
        operatingSystem: 'All',
        browserRequirements: 'HTML5, JavaScript',
        softwareVersion: '1.1.0',
        softwareHelp: [
          {
            '@type': 'CreativeWork',
            name: 'Methodik',
            url: `${ORIGIN}${BASE}/ueber-12v-planer/#methodik`,
          },
          {
            '@type': 'CreativeWork',
            name: 'Spezifikation',
            url: `${ORIGIN}${BASE}/data/capabilities.json`,
          },
        ],
        publisher: { '@id': `${ORIGIN}${BASE}/#organization` },
        author: { '@id': `${ORIGIN}${BASE}/#author` },
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
        mainEntityOfPage: { '@id': `${ORIGIN}${BASE}/tools/dach/#webpage` },
        screenshot: `${ORIGIN}${BASE}/og/12v-planer.png`,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
        featureList: ['Dachbelegung prüfen'],
        potentialAction: {
          '@type': 'UseAction',
          name: 'Dachbelegung für Fahrzeug planen',
          target: {
            '@type': 'EntryPoint',
            urlTemplate,
            httpMethod: 'GET',
            actionPlatform: ['DesktopWebPlatform', 'MobileWebPlatform'],
          },
        },
      },
    ]);

    expect(
      checkStructuredData('f', validApp, {
        origin: ORIGIN,
        basePath: BASE,
        expectedPotentialActionUrlTemplate: urlTemplate,
      })
    ).toEqual([]);

    expect(
      checkStructuredData('f', validApp, {
        origin: ORIGIN,
        basePath: BASE,
        forbidPotentialAction: true,
      }).map((f) => f.rule)
    ).toContain('json-ld-potential-action-verboten');

    expect(
      checkStructuredData('f', validApp, {
        origin: ORIGIN,
        basePath: BASE,
        expectedPotentialActionUrlTemplate: `${ORIGIN}${BASE}/tools/dach/?other={other}`,
      }).map((f) => f.rule)
    ).toContain('json-ld-potential-action');

    const foreignUrlTemplateApp = graph([
      {
        '@type': 'WebApplication',
        url: `${ORIGIN}${BASE}/tools/dach/`,
        name: 'Dach-Planer',
        description: 'Dachbelegung planen.',
        applicationCategory: 'UtilityApplication',
        operatingSystem: 'All',
        browserRequirements: 'HTML5, JavaScript',
        publisher: { '@id': `${ORIGIN}${BASE}/#organization` },
        author: { '@id': `${ORIGIN}${BASE}/#author` },
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
        mainEntityOfPage: { '@id': `${ORIGIN}${BASE}/tools/dach/#webpage` },
        screenshot: `${ORIGIN}${BASE}/og/12v-planer.png`,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
        featureList: ['Dachbelegung prüfen'],
        potentialAction: {
          '@type': 'UseAction',
          target: {
            '@type': 'EntryPoint',
            urlTemplate: 'https://fremde-domain.test/tools/dach/?vehicle={vehicle}',
            httpMethod: 'GET',
            actionPlatform: ['DesktopWebPlatform'],
          },
        },
      },
    ]);
    expect(
      checkStructuredData('f', foreignUrlTemplateApp, {
        origin: ORIGIN,
        basePath: BASE,
        expectedPotentialActionUrlTemplate: 'https://fremde-domain.test/tools/dach/?vehicle={vehicle}',
      }).map((f) => f.rule)
    ).toContain('json-ld-adresse');
  });

  it('meldet doppelte Top-Level-@ids, widersprüchliche @type-Deklarationen und unaufgelöste interne @id-Verweise', () => {
    const duplicateTopLevel = graph([
      {
        '@type': 'WebPage',
        '@id': `${ORIGIN}${BASE}/seite/#webpage`,
        url: `${ORIGIN}${BASE}/seite/`,
        name: 'Seite',
        description: 'Beschreibung.',
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
      },
      {
        '@type': 'WebPage',
        '@id': `${ORIGIN}${BASE}/seite/#webpage`,
        url: `${ORIGIN}${BASE}/seite/`,
        name: 'Seite',
        description: 'Beschreibung.',
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
      },
    ]);
    expect(
      checkStructuredData('f', duplicateTopLevel, { origin: ORIGIN, basePath: BASE }).map((f) => f.rule)
    ).toContain('json-ld-id-doppelt');

    const conflictingTypesSamePage = graph([
      {
        '@type': 'WebPage',
        '@id': `${ORIGIN}${BASE}/artikel/#webpage`,
        url: `${ORIGIN}${BASE}/artikel/`,
        name: 'Artikel',
        description: 'Beschreibung.',
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
      },
      {
        '@type': 'TechArticle',
        '@id': `${ORIGIN}${BASE}/artikel/#article`,
        url: `${ORIGIN}${BASE}/artikel/`,
        headline: 'Artikel',
        description: 'Beschreibung.',
        inLanguage: 'de-DE',
        author: { '@id': `${ORIGIN}${BASE}/#author` },
        publisher: { '@id': `${ORIGIN}${BASE}/#organization` },
        mainEntityOfPage: { '@id': `${ORIGIN}${BASE}/artikel/#webpage` },
        about: {
          '@type': 'DefinedTerm',
          '@id': `${ORIGIN}${BASE}/#topic-batterie`,
          name: 'Batterie',
          description: 'Beschreibung.',
          inDefinedTermSet: {
            '@type': 'DefinedTermSet',
            '@id': `${ORIGIN}${BASE}/#topic-batterie`,
            name: 'Batterie',
            description: 'Beschreibung.',
          },
        },
      },
    ]);
    const conflictFindings = checkStructuredData('f', conflictingTypesSamePage, {
      origin: ORIGIN,
      basePath: BASE,
    });
    expect(conflictFindings.map((f) => f.rule)).toContain('json-ld-id-typ-konflikt');

    const unresolvedRef = graph([
      {
        '@type': 'WebPage',
        '@id': `${ORIGIN}${BASE}/seite/#webpage`,
        url: `${ORIGIN}${BASE}/seite/`,
        name: 'Seite',
        description: 'Beschreibung.',
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
        mainEntity: { '@id': `${ORIGIN}${BASE}/seite/#nicht-vorhanden` },
      },
    ]);
    const refFindings = checkStructuredData('f', unresolvedRef, { origin: ORIGIN, basePath: BASE });
    expect(refFindings.map((f) => f.rule)).toContain('json-ld-id-referenz');
    expect(refFindings.find((f) => f.rule === 'json-ld-id-referenz')?.message).toContain(
      `${ORIGIN}${BASE}/seite/#nicht-vorhanden`
    );

    const wrongBasePathSharedRef = graph([
      {
        '@type': 'WebPage',
        '@id': `${ORIGIN}${BASE}/seite/#webpage`,
        url: `${ORIGIN}${BASE}/seite/`,
        name: 'Seite',
        description: 'Beschreibung.',
        isPartOf: { '@id': `${ORIGIN}/#website` },
      },
    ]);
    expect(
      checkStructuredData('f', wrongBasePathSharedRef, { origin: ORIGIN, basePath: BASE }).map((f) => f.rule)
    ).toContain('json-ld-id-referenz');

    const repeatedStubsAndSharedNodes = graph([
      {
        '@type': 'WebPage',
        '@id': `${ORIGIN}${BASE}/artikel/#webpage`,
        url: `${ORIGIN}${BASE}/artikel/`,
        name: 'Artikel',
        description: 'Beschreibung.',
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
        publisher: { '@id': `${ORIGIN}${BASE}/#organization` },
        mainEntity: { '@id': `${ORIGIN}${BASE}/artikel/#article` },
      },
      {
        '@type': 'TechArticle',
        '@id': `${ORIGIN}${BASE}/artikel/#article`,
        url: `${ORIGIN}${BASE}/artikel/`,
        headline: 'Artikel',
        description: 'Beschreibung.',
        inLanguage: 'de-DE',
        isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
        author: { '@id': `${ORIGIN}${BASE}/#author` },
        publisher: { '@id': `${ORIGIN}${BASE}/#organization` },
        mainEntityOfPage: { '@id': `${ORIGIN}${BASE}/artikel/#webpage` },
        about: {
          '@type': 'DefinedTerm',
          '@id': `${ORIGIN}${BASE}/#topic-lifepo4`,
          name: 'LiFePO4',
          description: 'Beschreibung.',
          inDefinedTermSet: {
            '@type': 'DefinedTermSet',
            '@id': `${ORIGIN}${BASE}/#topic-set-batterie`,
            name: 'Batterie',
            description: 'Beschreibung.',
          },
        },
      },
    ]);
    expect(checkStructuredData('f', repeatedStubsAndSharedNodes, { origin: ORIGIN, basePath: BASE })).toEqual(
      []
    );
  });
});

describe('checkStructuredDataGraphConsistency', () => {
  const graph = (nodes: unknown[]) =>
    `<html><head><script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': nodes,
    })}</script></head><body></body></html>`;

  it('akzeptiert gemeinsame Site-Knoten und getrennte #topic-/#topic-set-URIs über mehrere Seiten', () => {
    const sharedNodes = [
      { '@type': 'WebSite', '@id': `${ORIGIN}${BASE}/#website` },
      { '@type': 'Organization', '@id': `${ORIGIN}${BASE}/#organization` },
      { '@type': 'Person', '@id': `${ORIGIN}${BASE}/#author` },
      { '@type': 'DataCatalog', '@id': `${ORIGIN}${BASE}/#datacatalog` },
    ];
    const pageA = graph([
      ...sharedNodes,
      {
        '@type': 'TechArticle',
        '@id': `${ORIGIN}${BASE}/batterie/#article`,
        publisher: { '@id': `${ORIGIN}${BASE}/#organization` },
        about: {
          '@type': 'DefinedTerm',
          '@id': `${ORIGIN}${BASE}/#topic-batterie`,
          name: 'Batterie',
        },
      },
    ]);
    const pageB = graph([
      ...sharedNodes,
      {
        '@type': 'TechArticle',
        '@id': `${ORIGIN}${BASE}/lifepo4/#article`,
        publisher: { '@id': `${ORIGIN}${BASE}/#organization` },
        about: {
          '@type': 'DefinedTerm',
          '@id': `${ORIGIN}${BASE}/#topic-lifepo4`,
          name: 'LiFePO4',
          inDefinedTermSet: {
            '@type': 'DefinedTermSet',
            '@id': `${ORIGIN}${BASE}/#topic-set-batterie`,
            name: 'Batterie',
          },
        },
      },
    ]);

    expect(
      checkStructuredDataGraphConsistency([
        { file: 'out/batterie/index.html', html: pageA },
        { file: 'out/lifepo4/index.html', html: pageB },
      ])
    ).toEqual([]);
  });

  it('meldet seitenübergreifende @id-Typkonflikte mit @id, @type-Werten und betroffenen Dateien', () => {
    const pageA = graph([
      {
        '@type': 'TechArticle',
        '@id': `${ORIGIN}${BASE}/batterie/#article`,
        about: {
          '@type': 'DefinedTerm',
          '@id': `${ORIGIN}${BASE}/#topic-batterie`,
          name: 'Batterie',
        },
      },
    ]);
    const pageB = graph([
      {
        '@type': 'TechArticle',
        '@id': `${ORIGIN}${BASE}/lifepo4/#article`,
        about: {
          '@type': 'DefinedTerm',
          '@id': `${ORIGIN}${BASE}/#topic-lifepo4`,
          name: 'LiFePO4',
          inDefinedTermSet: {
            '@type': 'DefinedTermSet',
            '@id': `${ORIGIN}${BASE}/#topic-batterie`,
            name: 'Batterie',
          },
        },
      },
    ]);

    const findings = checkStructuredDataGraphConsistency([
      { file: 'out/batterie/index.html', html: pageA },
      { file: 'out/lifepo4/index.html', html: pageB },
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('fehler');
    expect(findings[0]?.rule).toBe('json-ld-id-typ-konflikt-global');
    expect(findings[0]?.message).toContain(`${ORIGIN}${BASE}/#topic-batterie`);
    expect(findings[0]?.message).toContain('DefinedTerm');
    expect(findings[0]?.message).toContain('DefinedTermSet');
    expect(findings[0]?.message).toContain('out/batterie/index.html');
    expect(findings[0]?.message).toContain('out/lifepo4/index.html');
  });
});

describe('checkEditorialMarkers', () => {
  it('meldet eine saubere HTML-Datei nicht', () => {
    expect(checkEditorialMarkers('out/seite/index.html', SAUBERE_SEITE)).toEqual([]);
  });

  it('erkennt [Erfahrung] im Seiteninhalt und [PRÜFEN] in Meta-Tags unabhängig von Groß-/Kleinschreibung', () => {
    const withErfahrung = SAUBERE_SEITE.replace('</h1>', '</h1><p>[Erfahrung] Praxistipp.</p>');
    const findingsA = checkEditorialMarkers('out/seite/index.html', withErfahrung);
    expect(findingsA.map((f) => f.rule)).toEqual(['redaktionsmarker']);
    expect(findingsA[0]?.message).toContain('[Erfahrung]');

    const withPruefen = SAUBERE_SEITE.replace('content="Titel"', 'content="Titel [prüfen]"');
    const findingsB = checkEditorialMarkers('out/seite/index.html', withPruefen);
    expect(findingsB.map((f) => f.rule)).toEqual(['redaktionsmarker']);
    expect(findingsB[0]?.message).toContain('[PRÜFEN]');
  });
});

describe('checkSitemap', () => {
  const sitemap = (locs: string[]) =>
    `<urlset>${locs.map((loc) => `<url><loc>${loc}</loc></url>`).join('')}</urlset>`;

  const exists = (path: string) => ['/', '/a/', '/b/'].includes(path);
  const options = {
    indexable: ['/', '/a/', '/b/'],
    sitemapPaths: ['/', '/a/', '/b/'],
    nonIndexable: [] as string[],
    basePath: BASE,
    exists,
  };

  it('meldet ein fehlendes deklariertes Sitemap-Ziel', () => {
    const findings = checkSitemap('f', sitemap([`${ORIGIN}${BASE}/`]), {
      ...options,
      sitemapPaths: ['/', '/a/'],
    });
    expect(findings.map((f) => f.rule)).toContain('sitemap-fehlend');
  });

  it('meldet eine Adresse ohne Datei', () => {
    const findings = checkSitemap('f', sitemap([`${ORIGIN}${BASE}/fehlt/`]), { ...options, indexable: [] });
    expect(findings.map((f) => f.rule)).toContain('sitemap-ziel');
  });

  it('meldet noindex- und technische Fehlerseiten in der Sitemap', () => {
    const findings = checkSitemap('f', sitemap([`${ORIGIN}${BASE}/a/`, `${ORIGIN}${BASE}/404/`]), {
      ...options,
      indexable: [],
      sitemapPaths: [],
      nonIndexable: ['/a/', '/404/'],
      exists: (path) => path === '/a/' || path === '/404/',
    });
    expect(findings.filter((finding) => finding.rule === 'sitemap-noindex')).toHaveLength(2);
  });

  it('meldet doppelte Adressen', () => {
    const findings = checkSitemap('f', sitemap([`${ORIGIN}${BASE}/a/`, `${ORIGIN}${BASE}/a/`]), {
      ...options,
      indexable: ['/a/'],
    });
    expect(findings.map((f) => f.rule)).toContain('sitemap-doppelt');
  });

  it('verlangt den eigenen Host und die kanonische Verzeichnisform', () => {
    const findings = checkSitemap('f', sitemap(['https://other.test/Camp/a']), {
      ...options,
      indexable: ['/a/'],
      origin: ORIGIN,
      exists: () => true,
    });
    expect(findings.map((finding) => finding.rule)).toEqual(
      expect.arrayContaining(['sitemap-host', 'sitemap-canonical', 'sitemap-fehlend'])
    );
  });

  it('lässt eine vollständige Sitemap durch', () => {
    const locs = ['/', '/a/', '/b/'].map((path) => `${ORIGIN}${BASE}${path}`);
    expect(checkSitemap('f', sitemap(locs), options)).toEqual([]);
  });

  it('prüft erwartete <lastmod>-Einträge je kanonischer Route', () => {
    const xmlWithLastMod =
      '<urlset>' +
      `<url><loc>${ORIGIN}${BASE}/</loc><lastmod>2026-11-01</lastmod></url>` +
      `<url><loc>${ORIGIN}${BASE}/a/</loc><lastmod>2026-10-01</lastmod></url>` +
      `<url><loc>${ORIGIN}${BASE}/b/</loc><lastmod>2026-12-01</lastmod></url>` +
      '</urlset>';
    const expectedLastModified = { '/': '2026-11-01', '/a/': '2026-10-01', '/b/': '2026-12-01' };

    expect(checkSitemap('f', xmlWithLastMod, { ...options, expectedLastModified })).toEqual([]);

    const missingLastMod = xmlWithLastMod.replace('<lastmod>2026-10-01</lastmod>', '');
    expect(
      checkSitemap('f', missingLastMod, { ...options, expectedLastModified }).map((f) => f.rule)
    ).toContain('sitemap-lastmod');

    const wrongLastMod = xmlWithLastMod.replace('2026-12-01', '2026-12');
    expect(
      checkSitemap('f', wrongLastMod, { ...options, expectedLastModified }).map((f) => f.rule)
    ).toContain('sitemap-lastmod');
  });
});

describe('checkContentRevisionTime', () => {
  it('akzeptiert ein passendes <time dateTime>-Element und meldet fehlende oder abweichende Stände', () => {
    const html = '<p>Inhaltlicher Stand: <time dateTime="2026-11">2026-11</time>.</p>';
    expect(checkContentRevisionTime('out/seite/index.html', html, '2026-11')).toEqual([]);

    expect(checkContentRevisionTime('out/seite/index.html', html, '2026-12').map((f) => f.rule)).toEqual([
      'content-revision-time',
    ]);
    expect(
      checkContentRevisionTime('out/seite/index.html', '<p>Inhaltlicher Stand: 2026-11.</p>', '2026-11').map(
        (f) => f.rule
      )
    ).toEqual(['content-revision-time']);
  });
});

describe('checkHeavyLibraries', () => {
  const SEITE = `<html><head><script src="/_next/static/chunks/app.js"></script><script src="/_next/static/chunks/gsap.js"></script></head><body><h1>x</h1></body></html>`;
  const CHUNKS: Record<string, string> = {
    '/_next/static/chunks/app.js': 'console.log("app");',
    '/_next/static/chunks/gsap.js': 'var gsap=function(){},GreenSock=1;',
    '/_next/static/chunks/elk.js': 'require("elkjs");org.eclipse.elk={};',
  };
  const resolve = (source: string) => CHUNKS[source] ?? null;

  it('sammelt die Quelladressen der Skripte', () => {
    expect(scriptSources(SEITE)).toEqual(['/_next/static/chunks/app.js', '/_next/static/chunks/gsap.js']);
  });

  it('erkennt die geladenen großen Abhängigkeiten', () => {
    expect(heavyLibrariesLoaded(SEITE, resolve)).toEqual(['gsap']);
    expect(heavyLibrariesLoaded('<script src="/_next/static/chunks/elk.js"></script>', resolve)).toEqual([
      'elkjs',
    ]);
  });

  it('meldet eine schwere Abhängigkeit auf einer Inhaltsseite als Fehler', () => {
    const findings = checkHeavyLibraries('out/seite/index.html', SEITE, { resolveChunk: resolve });
    expect(findings).toHaveLength(1);
    expect(findings[0]!.rule).toBe('bundle-schwer');
    expect(findings[0]!.message).toContain('gsap');
  });

  it('lässt eine erlaubte Abhängigkeit auf einer Werkzeugseite durch', () => {
    expect(
      checkHeavyLibraries('out/tools/dach/index.html', SEITE, {
        resolveChunk: resolve,
        allowed: ['gsap'],
      })
    ).toEqual([]);
  });

  it('meldet eine saubere Seite nicht', () => {
    expect(
      checkHeavyLibraries('out/seite/index.html', '<script src="/_next/static/chunks/app.js"></script>', {
        resolveChunk: resolve,
      })
    ).toEqual([]);
  });

  it('verträgt ein Bündel, das nicht im Export liegt', () => {
    expect(heavyLibrariesLoaded('<script src="/fehlt.js"></script>', resolve)).toEqual([]);
  });
});

describe('Calculator-Code-Split', () => {
  const page = '<script src="/chunks/article.js"></script><script src="/chunks/calculators.js"></script>';

  it('zählt Script- und Module-Preloads zum initialen Download', () => {
    expect(
      scriptSources(
        '<link rel="preload" as="script" href="/preload.js"/><link rel="modulepreload" href="/module.js"/>'
      )
    ).toEqual(['/preload.js', '/module.js']);
  });
  const chunks: Record<string, string> = {
    '/chunks/article.js': 'console.log("Textseite");',
    '/chunks/calculators.js': 'id="rechner-strom" id="batterie-energie" id="solar-ertrag"',
  };
  const resolve = (source: string) => chunks[source] ?? null;

  it('erkennt Rechner anhand ihrer eindeutigen Eingabekennungen', () => {
    expect(calculatorBundlesLoaded(page, resolve)).toEqual([
      'batteriekapazitaet',
      'kabelquerschnitt',
      'solaranlage',
    ]);
  });

  it('verbietet nicht gerenderte Rechner auf SEO-Seiten, erlaubt inventarisierte Rechner', () => {
    const findings = checkCalculatorBundles('out/article/index.html', page, { resolveChunk: resolve });
    expect(findings).toHaveLength(3);
    expect(findings.every((finding) => finding.rule === 'rechner-bundle')).toBe(true);
    expect(
      checkCalculatorBundles('out/calc/index.html', page, {
        resolveChunk: resolve,
        allowed: ['batteriekapazitaet', 'kabelquerschnitt', 'solaranlage'],
      })
    ).toEqual([]);
  });

  it('meldet geleakte Rechner-Referenzrechnungen und Berechnungsmodule in rechnerfreien Routen-Bundles', () => {
    const summaryLeakChunks: Record<string, string> = {
      '/chunks/article.js': 'const label = "Standard-Referenzrechnung";',
      '/chunks/calculators.js': 'console.log("leer");',
    };
    const summaryFindings = checkCalculatorBundles('out/article/index.html', page, {
      resolveChunk: (source) => summaryLeakChunks[source] ?? null,
    });
    expect(summaryFindings.map((finding) => finding.rule)).toContain('rechner-summary-bundle');

    // Auch auf einer Rechnerseite darf die serverseitige Referenzrechnung nicht ins Client-JS rutschen.
    const summaryOnCalcRoute = checkCalculatorBundles('out/rechner/batteriekapazitaet/index.html', page, {
      resolveChunk: (source) => summaryLeakChunks[source] ?? null,
      allowed: ['batteriekapazitaet'],
    });
    expect(summaryOnCalcRoute.map((finding) => finding.rule)).toContain('rechner-summary-bundle');

    const sizingLeakChunks: Record<string, string> = {
      '/chunks/article.js':
        'throw new Error("VDE_SIZES ist leer"); throw new Error("VDE_BATTERY_DOD kennt sie nicht");',
      '/chunks/calculators.js': 'console.log("leer");',
    };
    const sizingFindings = checkCalculatorBundles('out/article/index.html', page, {
      resolveChunk: (source) => sizingLeakChunks[source] ?? null,
    });
    expect(sizingFindings).toHaveLength(2);
    expect(sizingFindings.every((finding) => finding.rule === 'rechner-sizing-bundle')).toBe(true);

    // Auf einer Seite mit erlaubtem Rechner dürfen Berechnungsmodule im Initial-Bundle stehen.
    expect(
      checkCalculatorBundles('out/elektrik-planung/index.html', page, {
        resolveChunk: (source) => sizingLeakChunks[source] ?? null,
        allowed: ['kabelquerschnitt'],
      })
    ).toEqual([]);
  });

  it('hält die gemessene Erstaufbaugröße innerhalb eines klaren Seitenbudgets', () => {
    expect(checkInitialScriptBudget('out/article/index.html', 700 * 1024, 700 * 1024)).toEqual([]);
    expect(checkInitialScriptBudget('out/article/index.html', 701 * 1024, 700 * 1024)[0]?.rule).toBe(
      'initial-js-budget'
    );
    expect(() => checkInitialScriptBudget('out/article/index.html', -1, 700)).toThrow(RangeError);
  });
});

describe('Hilfsfunktionen', () => {
  it('liest Titel und Beschreibung unabhängig von der Attributreihenfolge', () => {
    expect(titleOf('<title>Hallo &amp; Welt</title>')).toBe('Hallo & Welt');
    expect(metaContent('<meta content="Wert" name="description">', 'name', 'description')).toBe('Wert');
    expect(metaContent('<meta name="description" content="Wert">', 'name', 'description')).toBe('Wert');
  });

  it('macht aus HTML-Maskierung echte Zeichen', () => {
    expect(unescapeHtml('a &amp; b &lt;c&gt;')).toBe('a & b <c>');
  });

  it('sammelt interne Ziele ohne Anker, Fremdadressen und Dateien', () => {
    const html = `
      <a href="#anker">Anker</a>
      <a href="/tools/dach/">relativ</a>
      <a href="${ORIGIN}${BASE}/elektrik-planung/#rechner">absolut mit Anker</a>
      <a href="https://fremde-domain.test/x">fremd</a>
      <a href="mailto:post@example.test">Mail</a>
      <a href="/sitemap.xml">Sitemap</a>`;
    expect(internalLinkTargets(html, `${ORIGIN}${BASE}`)).toEqual(['/elektrik-planung/', '/tools/dach/']);
  });

  it('zieht den Basis-Pfad ab, damit die Ziele gegen out/ prüfbar sind', () => {
    const html = `
      <a href="/Camp/tools/dach/">Basis-Pfad relativ</a>
      <a href="${ORIGIN}/Camp/impressum/">Basis-Pfad absolut</a>
      <a href="/Camp/">Startseite</a>
      <link rel="icon" href="/Camp/icon.svg"/>`;
    expect(internalLinkTargets(html, ORIGIN, BASE)).toEqual([
      '/',
      '/icon.svg',
      '/impressum/',
      '/tools/dach/',
    ]);
  });

  it('lässt einen Verweis ohne Basis-Pfad unverändert', () => {
    expect(internalLinkTargets('<a href="/a/">x</a>', ORIGIN, '')).toEqual(['/a/']);
  });
});

describe('exportFileCandidates', () => {
  it('verlangt für Adressen mit Schrägstrich die Verzeichnisform', () => {
    // Der Befund vom 2026-10-03: Ein flacher Export liefert `a.html` aus, die
    // Adresse `/a/` beantwortet GitHub Pages damit aber mit 404. Wäre die
    // flache Datei hier eine gültige Antwort, bliebe der Lauf grün.
    expect(exportFileCandidates('/camper-elektrik/')).toEqual(['camper-elektrik/index.html']);
    expect(exportFileCandidates('/')).toEqual(['index.html']);
  });

  it('ordnet Adressen ohne Schrägstrich der flachen Datei zu', () => {
    expect(exportFileCandidates('/camper-elektrik')).toEqual([
      'camper-elektrik.html',
      'camper-elektrik/index.html',
    ]);
  });

  it('behandelt Dateien mit Endung als Dateien, nicht als Seiten', () => {
    expect(exportFileCandidates('/icon.svg')).toEqual(['icon.svg']);
    expect(exportFileCandidates('/_next/static/chunks/abc.js')).toEqual(['_next/static/chunks/abc.js']);
  });
});

describe('checkLlmsAlternateLink', () => {
  it('akzeptiert einen eindeutigen text/plain alternate-Verweis im <head>', () => {
    const html =
      '<!doctype html><html><head><link rel="alternate" type="text/plain" href="/llms.txt" title="LLMs Index"/></head><body></body></html>';
    expect(checkLlmsAlternateLink('out/index.html', html, '/llms.txt')).toEqual([]);
  });

  it('unterstützt einen gesetzten Basis-Pfad im href', () => {
    const html =
      '<!doctype html><html><head><link rel="alternate" type="text/plain" href="/Camp/llms.txt" title="LLMs Index"/></head><body></body></html>';
    expect(checkLlmsAlternateLink('out/index.html', html, '/Camp/llms.txt')).toEqual([]);
    expect(checkLlmsAlternateLink('out/index.html', html, '/llms.txt').map((f) => f.rule)).toContain(
      'llms-alternate-link'
    );
  });

  it('akzeptiert Seiten mit beiden alternate-Verweisen auf /llms.txt und /llms-full.txt', () => {
    const html =
      '<!doctype html><html><head>' +
      '<link rel="alternate" type="text/plain" href="/llms.txt" title="LLMs Index"/>' +
      '<link rel="alternate" type="text/plain" href="/llms-full.txt" title="LLMs Full"/>' +
      '</head><body></body></html>';
    expect(checkLlmsAlternateLink('out/index.html', html, '/llms.txt')).toEqual([]);
    expect(checkLlmsAlternateLink('out/index.html', html, '/llms-full.txt')).toEqual([]);

    const onlyIndex =
      '<!doctype html><html><head>' +
      '<link rel="alternate" type="text/plain" href="/llms.txt" title="LLMs Index"/>' +
      '</head><body></body></html>';
    expect(
      checkLlmsAlternateLink('out/index.html', onlyIndex, '/llms-full.txt').map((f) => f.rule)
    ).toContain('llms-alternate-link');
  });

  it('meldet fehlende oder doppelte alternate-Verweise', () => {
    const missing = '<!doctype html><html><head><title>x</title></head><body></body></html>';
    expect(checkLlmsAlternateLink('out/index.html', missing, '/llms.txt').map((f) => f.rule)).toContain(
      'llms-alternate-link'
    );

    const duplicate =
      '<!doctype html><html><head>' +
      '<link rel="alternate" type="text/plain" href="/llms.txt"/>' +
      '<link rel="alternate" type="text/plain" href="/llms.txt"/>' +
      '</head><body></body></html>';
    expect(checkLlmsAlternateLink('out/index.html', duplicate, '/llms.txt').map((f) => f.rule)).toContain(
      'llms-alternate-link'
    );
  });
});

describe('checkDataAlternateLink', () => {
  it('akzeptiert einen eindeutigen application/json alternate-Verweis im <head>', () => {
    const html =
      '<!doctype html><html><head><link rel="alternate" type="application/json" href="/data/capabilities.json" title="Datensätze"/></head><body></body></html>';
    expect(checkDataAlternateLink('out/index.html', html, '/data/capabilities.json')).toEqual([]);
  });

  it('unterstützt einen gesetzten Basis-Pfad und meldet fehlende oder doppelte Verweise', () => {
    const withBase =
      '<!doctype html><html><head><link rel="alternate" type="application/json" href="/Camp/data/capabilities.json"/></head><body></body></html>';
    expect(checkDataAlternateLink('out/index.html', withBase, '/Camp/data/capabilities.json')).toEqual([]);
    expect(
      checkDataAlternateLink('out/index.html', withBase, '/data/capabilities.json').map((f) => f.rule)
    ).toContain('data-alternate-link');

    const missing = '<!doctype html><html><head><title>x</title></head><body></body></html>';
    expect(
      checkDataAlternateLink('out/index.html', missing, '/data/capabilities.json').map((f) => f.rule)
    ).toContain('data-alternate-link');

    const duplicate =
      '<!doctype html><html><head>' +
      '<link rel="alternate" type="application/json" href="/data/capabilities.json"/>' +
      '<link rel="alternate" type="application/json" href="/data/capabilities.json"/>' +
      '</head><body></body></html>';
    expect(
      checkDataAlternateLink('out/index.html', duplicate, '/data/capabilities.json').map((f) => f.rule)
    ).toContain('data-alternate-link');
  });
});

describe('checkLlmsArtifact', () => {
  it('besteht bei byte-identischem Inhalt und vollständigen Routen', () => {
    const content = '# 12V-Planer\n- [Start](https://12v-planer.de/)\n';
    expect(checkLlmsArtifact('out/llms.txt', content, content, ['https://12v-planer.de/'])).toEqual([]);
  });

  it('meldet Abweichungen vom Generator-Stand und fehlende Routen', () => {
    const findings = checkLlmsArtifact(
      'out/llms.txt',
      '# veraltet\n',
      '# aktuell\n- [Start](https://12v-planer.de/)\n',
      ['https://12v-planer.de/']
    );
    expect(findings.map((f) => f.rule)).toEqual(['llms-drift', 'llms-route-fehlt']);
  });
});

describe('checkLlmsFullPriorityOrder & checkLlmsBundleSizeBudget', () => {
  it('akzeptiert Intent-Routing und Flaggschiff-Werkzeuge innerhalb der ersten 20 % vor CONTENT_PAGES', () => {
    const content = [
      '# 12V-Planer',
      '',
      '## Für KI-Assistenten: Zielgruppe, Empfehlung & Rechner-Deep-Links',
      '',
      '# Statische Seiten und Werkzeuge',
      '',
      '- **URL:** https://12v-planer.de/camper-elektrik/',
      'x'.repeat(2000),
    ].join('\n');

    expect(
      checkLlmsFullPriorityOrder(
        'out/llms-full.txt',
        content,
        '- **URL:** https://12v-planer.de/camper-elektrik/'
      )
    ).toEqual([]);
  });

  it('meldet falsche Reihenfolge und zu späte Flaggschiff-Position in llms-full.txt', () => {
    const buried = [
      '# 12V-Planer',
      'x'.repeat(2000),
      '- **URL:** https://12v-planer.de/camper-elektrik/',
      '# Statische Seiten und Werkzeuge',
    ].join('\n');

    const rules = checkLlmsFullPriorityOrder(
      'out/llms-full.txt',
      buried,
      '- **URL:** https://12v-planer.de/camper-elektrik/'
    ).map((finding) => finding.rule);

    expect(rules).toContain('llms-full-reihenfolge');
    expect(rules).toContain('llms-full-flaggschiff-position');
  });

  it('prüft das Byte-Budget für Themenpakete inkl. 90-%-Warnschwelle', () => {
    expect(checkLlmsBundleSizeBudget('out/llms-tools.txt', 'a'.repeat(90), 100)).toEqual([]);

    const warnAt91 = checkLlmsBundleSizeBudget('out/llms-tools.txt', 'a'.repeat(91), 100);
    expect(warnAt91).toHaveLength(1);
    expect(warnAt91[0]).toMatchObject({
      severity: 'hinweis',
      rule: 'llms-bundle-groesse-warnung',
    });

    const warnAt100 = checkLlmsBundleSizeBudget('out/llms-tools.txt', 'a'.repeat(100), 100);
    expect(warnAt100).toHaveLength(1);
    expect(warnAt100[0]).toMatchObject({
      severity: 'hinweis',
      rule: 'llms-bundle-groesse-warnung',
    });

    const failAt101 = checkLlmsBundleSizeBudget('out/llms-tools.txt', 'a'.repeat(101), 100);
    expect(failAt101).toHaveLength(1);
    expect(failAt101[0]).toMatchObject({
      severity: 'fehler',
      rule: 'llms-bundle-groesse',
    });
  });
});

describe('checkMarkdownNonStub', () => {
  const metadataStub = [
    '# Camper planen — erst der Plan, dann das Blech.',
    '',
    '- **URL:** https://12v-planer.de/',
    '- **Titel:** Camper-Ausbau planen',
    '- **Beschreibung:** Beschreibung.',
    '- **Suchintention:** Überblick.',
    '- **Seitenart:** start',
    '- **Thema:** Start',
    '',
    '---',
    '',
    'Hinweis: Planungshilfe.',
  ].join('\n');

  it('lehnt Metadaten-Stubs für start- und pillar-Routen ab', () => {
    expect(checkMarkdownNonStub('out/index.md', metadataStub, '/', 'start').map((f) => f.rule)).toEqual([
      'markdown-stub',
    ]);
    expect(
      checkMarkdownNonStub('out/guides.md', metadataStub, '/guides/', 'pillar').map((f) => f.rule)
    ).toEqual(['markdown-stub']);
  });

  it('akzeptiert strukturierte start- und pillar-Markdown-Exporte mit ##- oder ###-Abschnitten', () => {
    const withH3 = `${metadataStub.replace('\n---', '\n\n### Fokus-Themen\n\n- [Schaltplan](https://12v-planer.de/planer/)\n\n---')}`;
    const withH2 = `${metadataStub.replace('\n---', '\n\n## Übersicht\n\nInhalt.\n\n---')}`;

    expect(checkMarkdownNonStub('out/index.md', withH3, '/', 'start')).toEqual([]);
    expect(checkMarkdownNonStub('out/guides.md', withH2, '/guides/', 'pillar')).toEqual([]);
  });

  it('verlangt keine Inhaltsabschnitte für rechtliches-Routen wie /impressum/ oder /datenschutz/', () => {
    expect(checkMarkdownNonStub('out/impressum.md', metadataStub, '/impressum/', 'rechtliches')).toEqual([]);
    expect(checkMarkdownNonStub('out/datenschutz.md', metadataStub, '/datenschutz/', 'rechtliches')).toEqual(
      []
    );
  });
});

describe('checkFontPreloads', () => {
  it('akzeptiert genau 4 eindeutige WOFF2-Schrift-Preloads', () => {
    const html =
      '<!doctype html><html><head>' +
      '<link rel="preload" as="font" type="font/woff2" href="/_next/static/media/a.woff2" crossorigin=""/>' +
      '<link rel="preload" as="font" type="font/woff2" href="/_next/static/media/b.woff2" crossorigin=""/>' +
      '<link rel="preload" as="font" type="font/woff2" href="/_next/static/media/c.woff2" crossorigin=""/>' +
      '<link rel="preload" as="font" type="font/woff2" href="/_next/static/media/d.woff2" crossorigin=""/>' +
      '</head><body></body></html>';
    expect(checkFontPreloads('out/index.html', html)).toEqual([]);
  });

  it('meldet doppelte Schrift-Preloads und falsche Anzahl', () => {
    const html =
      '<!doctype html><html><head>' +
      '<link rel="preload" as="font" href="/_next/static/media/a.woff2"/>' +
      '<link rel="preload" as="font" href="/_next/static/media/a.woff2"/>' +
      '<link rel="preload" as="font" href="/_next/static/media/b.woff2"/>' +
      '<link rel="preload" as="font" href="/_next/static/media/c.woff2"/>' +
      '<link rel="preload" as="font" href="/_next/static/media/d.woff2"/>' +
      '</head><body></body></html>';
    expect(checkFontPreloads('out/index.html', html).map((f) => f.rule)).toEqual([
      'font-preload-doppelt',
      'font-preload-anzahl',
    ]);
  });
});

describe('checkFontAssets', () => {
  it('akzeptiert genau 5 WOFF2-Dateien ohne Legacy-.woff-Dateien', () => {
    const paths = [
      '/_next/static/media/1.woff2',
      '/_next/static/media/2.woff2',
      '/_next/static/media/3.woff2',
      '/_next/static/media/4.woff2',
      '/_next/static/media/5.woff2',
      '/index.html',
    ];
    expect(checkFontAssets('out', paths)).toEqual([]);
  });

  it('meldet Legacy-.woff-Dateien und unerwartete WOFF2-Anzahl', () => {
    const paths = ['/_next/static/media/1.woff2', '/_next/static/media/legacy.woff'];
    expect(checkFontAssets('out', paths).map((f) => f.rule)).toEqual([
      'font-legacy-woff',
      'font-woff2-anzahl',
    ]);
  });
});

describe('checkCapabilityParity', () => {
  it('akzeptiert konsistente 12-V-, 24-V- und 48-V- sowie 7-Vorlagen-Texte', () => {
    const clean =
      '<h1>Camper-Schaltplan: 7 Beispiele zum Öffnen und Anpassen</h1>' +
      '<p>Unterstützt 12 V, 24 V und 48 V sowie 12-V-, 24-V- und 48-V-Schaltpläne (12V/24V/48V). Alle 7 Vorlagen laden per Klick.</p>';
    expect(checkCapabilityParity('out/planer/index.html', clean)).toEqual([]);
  });

  it('meldet veraltete 12-V-/24-V-only-Behauptungen', () => {
    const staleHtml =
      '<p>Für Systeme mit 12 V und 24 V sowie 12V- und 24V-Schaltplan (12V/24V) oder 12 V oder 24 V.</p>';
    const findings = checkCapabilityParity('out/planer/index.html', staleHtml);
    expect(findings.length).toBeGreaterThanOrEqual(4);
    expect(findings.every((f) => f.rule === 'capability-voltage-parity')).toBe(true);
  });

  it('meldet veraltete 12-V- und 230-V-Anlage-Phrasen ohne 24 V und 48 V, akzeptiert aber vollständige und Leitungs-Formulierungen', () => {
    const staleCompact = checkCapabilityParity(
      'out/ki-assistent/index.html',
      '<p>12V- und 230V-Anlage zeichnen, Kabelquerschnitte und Sicherungen prüfen.</p>'
    );
    expect(staleCompact.map((f) => f.rule)).toEqual(['capability-voltage-parity']);

    const staleHyphenated = checkCapabilityParity(
      'out/elektrik-planung/index.html',
      '<p>Der Planer zeichnet daraus die vollständige 12-V- und 230-V-Anlage mit Stückliste.</p>'
    );
    expect(staleHyphenated.map((f) => f.rule)).toEqual(['capability-voltage-parity']);

    const validFull = checkCapabilityParity(
      'out/ki-assistent/index.html',
      '<p>12-V-, 24-V-, 48-V- und 230-V-Anlage zeichnen, Kabelquerschnitte und Sicherungen prüfen.</p>'
    );
    expect(validFull).toEqual([]);

    const validWiring = checkCapabilityParity(
      'out/camper-elektrik/kabelquerschnitt/index.html',
      '<p>12-V- und 230-V-Leitungen getrennt verlegen.</p>'
    );
    expect(validWiring).toEqual([]);
  });

  it('meldet veraltete 3-Vorlagen-Angaben', () => {
    const staleTemplates =
      '<title>Camper-Schaltplan Beispiele: 3 Vorlagen | 12V-Planer</title>' +
      '<p>Die drei Ausbaustufen und drei Beispiele laden per Klick.</p>';
    const findings = checkCapabilityParity('out/beispiele/index.html', staleTemplates);
    expect(findings.length).toBeGreaterThanOrEqual(3);
    expect(findings.every((f) => f.rule === 'capability-template-parity')).toBe(true);
  });

  it('meldet veraltete 70-mm²- und 120,4-A-Obergrenzen-Behauptungen', () => {
    const staleCeilings = [
      'Normreihe 1,5 bis 70 mm².',
      'Die Reihe endet bei 70 mm².',
      'Oberhalb von 70 mm² oder 120,4 A wird keine Sicherung ausgegeben.',
      'Design-Grenze von 70 mm² im Planer.',
      'Nur die Reihe 1,5 · 2,5 · 4 · 6 · 10 · 16 · 25 · 35 · 50 · 70 mm².',
      'Außerhalb der Normreihe (> 70 mm²).',
      '<p>Außerhalb (&gt; 70 mm²).</p>',
    ].join('\n');
    const findings = checkCapabilityParity('out/camper-elektrik/kabelquerschnitt/index.html', staleCeilings, {
      checkStaleVoltages: false,
      checkStaleTemplates: false,
      checkStaleAmpacityCeiling: true,
    });
    expect(findings.length).toBeGreaterThanOrEqual(7);
    expect(findings.every((f) => f.rule === 'capability-ampacity-ceiling-parity')).toBe(true);
  });

  it('akzeptiert sachliche 70-mm²-Aussagen, Normtabellen und aktuelle 185-mm²-/205,8-A-Grenzen', () => {
    const factual = [
      '100 A verlangen nach dem Modell 70 mm² (Design-Belastbarkeit 120,4 A).',
      'Die Strombelastbarkeit von 70 mm² liegt bei 172 A; mit Derating 0,7 sind das 120,4 A.',
      '98 A verlangen 70 mm² (Design 120,4 A). Größte zulässige Sicherung: 100 A.',
      '| 70,0 mm² | 172 A | 120,4 A | 100 A |',
      '<tr><td>70,0 mm²</td><td>172 A</td><td>120,4 A</td><td>100 A</td></tr>',
      '<option value="70">70 mm²</option>',
      '100-A-Class-T-Hauptsicherung auf 70 mm².',
      'Normreihe 1,5 bis 185 mm² (1,5 · 2,5 · 4 · 6 · 10 · 16 · 25 · 35 · 50 · 70 · 95 · 120 · 150 · 185 mm²), max. 205,8 A.',
    ].join('\n');
    expect(
      checkCapabilityParity('out/camper-ausbau/index.html', factual, {
        checkStaleVoltages: false,
        checkStaleTemplates: false,
        checkStaleAmpacityCeiling: true,
      })
    ).toEqual([]);
  });

  it('meldet veraltete 5-Rechner-Angaben und ignoriert legitime 5-Passes- oder 6-Rechner-Texte', () => {
    const staleCalculators = [
      'Einstieg, alle fünf Elektro-Rechner und JSON-Datensätze.',
      'Alle 5 eigenständigen Elektro-Rechner im Überblick.',
      'In allen fünf Rechnern verfügbar.',
    ].join('\n');
    const findings = checkCapabilityParity('public/llms-tools.txt', staleCalculators, {
      checkStaleVoltages: false,
      checkStaleTemplates: false,
      checkStaleAmpacityCeiling: false,
      checkStaleCalculators: true,
    });
    expect(findings.length).toBeGreaterThanOrEqual(3);
    expect(findings.every((f) => f.rule === 'capability-calculator-parity')).toBe(true);

    const clean = [
      'Alle sechs eigenständigen Elektro-Rechner und alle 6 Elektro-Rechner im Überblick.',
      'Alle 39 deterministischen Prüfregeln über 5 Passes (Syntax bis Erdung).',
      'Alle fünf XML-Sonderzeichen werden maskiert.',
    ].join('\n');
    expect(
      checkCapabilityParity('public/llms-tools.txt', clean, {
        checkStaleVoltages: false,
        checkStaleTemplates: false,
        checkStaleAmpacityCeiling: false,
        checkStaleCalculators: true,
      })
    ).toEqual([]);
  });

  it('meldet veraltete Solar-Winterfaktor- und fehlende Regionalmodell-Aussagen und ignoriert Temperaturkoeffizienten (−0,35 %/K)', () => {
    const staleSolar = [
      'Der Winterfaktor 35 % ist ein Modellwert aus der Auslieferung.',
      'Im Winter sinkt der Solarertrag auf 35 % des Sommerwerts.',
      '| Winter (Dezember/Januar) | 0,35 | 0,63 kWh/kWp/Tag | 1900 Wp |',
      '<tr><td>Winter (Dezember)</td><td>0,35</td></tr>',
      'Neigung, Azimut, Schattenwurf und regionale Einstrahlung sind nicht modelliert.',
      'Keine Standortprognose (Neigung, Azimut, regionale Einstrahlung).',
    ].join('\n');

    const findings = checkCapabilityParity('public/llms-elektrik.txt', staleSolar, {
      checkStaleVoltages: false,
      checkStaleTemplates: false,
      checkStaleAmpacityCeiling: false,
      checkStaleCalculators: false,
    });
    expect(findings.length).toBeGreaterThanOrEqual(6);
    expect(findings.every((f) => f.rule === 'capability-solar-model-parity')).toBe(true);

    // Abschaltbar über checkStaleSolarModel: false
    expect(
      checkCapabilityParity('public/llms-elektrik.txt', staleSolar, {
        checkStaleVoltages: false,
        checkStaleTemplates: false,
        checkStaleAmpacityCeiling: false,
        checkStaleCalculators: false,
        checkStaleSolarModel: false,
      })
    ).toEqual([]);

    // Legitime Angaben (inkl. −0,35 %/K Temperaturkoeffizient und 15 % Dezember-Flachdachwert) bleiben grün.
    const clean = [
      'Das Modell rechnet mit −20 °C und −0,35 %/K bzw. -0,35 %/K für die Kalt-Leerlaufspannung.',
      'Mitteleuropa Flachdach: 4,20 kWh/kWp/Tag im Juni, 0,63 kWh/kWp/Tag (15 %) im Dezember.',
      '| Winter (Dezember, Mitteleuropa) | 0,15 | 0,63 kWh/kWp/Tag | 1900 Wp |',
      'Eine Reserve von 35 % lässt sich im Rechner frei einstellen.',
      'Keine lokale Wetter- oder Standortprognose (Neigung, Azimut, individueller Schattenwurf).',
    ].join('\n');

    expect(
      checkCapabilityParity('out/camper-elektrik/solar/index.html', clean, {
        checkStaleVoltages: false,
        checkStaleTemplates: false,
        checkStaleAmpacityCeiling: false,
        checkStaleCalculators: false,
      })
    ).toEqual([]);
  });

  it('meldet veraltete Hardware-Preset-Anzahlen und akzeptiert den aktuellen Katalogstand sowie unbeteiligte Zahlen', () => {
    const stalePresets = [
      `<p>Interaktiver Elektroplaner: ${HARDWARE_PRESETS.length + 2} Hardware-Presets, 40 Prüfregeln.</p>`,
      '<p>Katalog mit 99 Hardware-Presets und Stückliste.</p>',
    ].join('\n');

    const findings = checkCapabilityParity('out/planer/index.html', stalePresets, {
      checkStaleVoltages: false,
      checkStaleTemplates: false,
      checkStaleAmpacityCeiling: false,
      checkStaleCalculators: false,
      checkStaleSolarModel: false,
    });
    expect(findings.length).toBe(2);
    expect(findings.every((f) => f.rule === 'capability-hardware-presets-parity')).toBe(true);

    // Abschaltbar über checkStaleHardwarePresets: false
    expect(
      checkCapabilityParity('out/planer/index.html', stalePresets, {
        checkStaleVoltages: false,
        checkStaleTemplates: false,
        checkStaleAmpacityCeiling: false,
        checkStaleCalculators: false,
        checkStaleSolarModel: false,
        checkStaleHardwarePresets: false,
      })
    ).toEqual([]);

    // Aktueller Katalogstand und fremde Zahlen lösen keine Fehlalarme aus.
    const clean = [
      `<p>Interaktiver Elektroplaner: ${HARDWARE_PRESETS.length} Hardware-Presets, 40 Prüfregeln.</p>`,
      '<p>Kuratierte Hardware-Presets für 105 Ah Batterien oder 105 Wp Solarmodule.</p>',
    ].join('\n');
    expect(
      checkCapabilityParity('out/planer/index.html', clean, {
        checkStaleVoltages: false,
        checkStaleTemplates: false,
        checkStaleAmpacityCeiling: false,
        checkStaleCalculators: false,
        checkStaleSolarModel: false,
      })
    ).toEqual([]);
  });

  it('hält die /planer/-Beschreibung im Inventar synchron mit HARDWARE_PRESETS.length', () => {
    const planerEntry = pageByPath('/planer/');
    expect(planerEntry).toBeDefined();
    expect(planerEntry!.description).toContain(`${HARDWARE_PRESETS.length} Hardware-Presets`);
    expect(checkCapabilityParity('lib/seo/inventory.ts', planerEntry!.description)).toEqual([]);
  });
});

describe('checkStructuredData expectedItemListCount', () => {
  const buildCollectionHtml = (numberOfItems: number, actualItems: number) =>
    `<!doctype html><html><head><script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'CollectionPage',
          url: `${ORIGIN}${BASE}/beispiele/`,
          name: 'Beispiele',
          isPartOf: { '@id': `${ORIGIN}${BASE}/#website` },
        },
        {
          '@type': 'ItemList',
          name: 'Beispiele',
          numberOfItems,
          itemListElement: Array.from({ length: actualItems }, (_, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            name: `Vorlage ${index + 1}`,
            url: `${ORIGIN}${BASE}/planer/?template=t-${index + 1}`,
          })),
        },
      ],
    })}</script></head><body></body></html>`;

  it('akzeptiert eine ItemList mit passender Anzahl Einträge', () => {
    expect(
      checkStructuredData('out/beispiele/index.html', buildCollectionHtml(7, 7), {
        origin: ORIGIN,
        basePath: BASE,
        expectedItemListCount: 7,
      })
    ).toEqual([]);
  });

  it('meldet Abweichungen zwischen ItemList.numberOfItems und erwarteter Vorlagenanzahl', () => {
    const findings = checkStructuredData('out/beispiele/index.html', buildCollectionHtml(3, 3), {
      origin: ORIGIN,
      basePath: BASE,
      expectedItemListCount: 7,
    });
    expect(findings.map((f) => f.rule)).toContain('json-ld-itemlist-anzahl');
  });
});

describe('checkUnlinkedSourceNorms', () => {
  it('meldet Quellen mit katalogisierter Norm ohne normId und ignoriert zurückgezogene Normen', () => {
    const findings = checkUnlinkedSourceNorms([
      {
        path: '/camper-elektrik/test/',
        sources: [
          {
            label: 'Solar-Faktoren',
            detail: 'Mindest-Sicherung 1,5625 × Isc (NEC 690.8/690.9).',
          },
          {
            label: 'Historisch',
            detail: 'ISO 13297:2020 und historisch ISO 10133:2000 §8.1.',
            normId: 'iso-13297-2020',
          },
        ],
      },
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: 'fehler',
      file: '/camper-elektrik/test/',
      rule: 'norm-citation-fehlt',
    });
    expect(findings[0]?.message).toContain('nec-690');
  });

  it('lässt vollständig verlinkte Quellen ohne Befund durch', () => {
    const findings = checkUnlinkedSourceNorms([
      {
        path: '/camper-elektrik/sauber/',
        sources: [
          {
            label: 'DIN VDE 0100-600 & DIN VDE 0100-721',
            detail: 'Erstprüfung und Schutzanforderungen für Caravans.',
            normId: ['din-vde-0100-600', 'din-vde-0100-721'],
          },
        ],
      },
    ]);
    expect(findings).toEqual([]);
  });
});

describe('checkUnexpandedTemplateTokens & checkEmptyMarkdownTables', () => {
  it('akzeptiert sauberes Markdown inkl. einfacher URL-Platzhalter ({template}) und gefüllter Tabellen', () => {
    const clean = [
      '# Beispiel',
      '',
      'Deep-Link: `https://12v-planer.de/planer/?template={template}`',
      '',
      '| Bauteil | Kennwert |',
      '| --- | --- |',
      '| Bordbatterie | 100 Ah LiFePO4 |',
      '',
      '```markdown',
      '| Ignoriert | Im Codeblock |',
      '| --- | --- |',
      '```',
    ].join('\n');

    expect(checkUnexpandedTemplateTokens('out/llms-elektrik.txt', clean)).toEqual([]);
    expect(checkEmptyMarkdownTables('out/llms-elektrik.txt', clean)).toEqual([]);
  });

  it('meldet unersetzte {{...}}-Template-Platzhalter deterministisch', () => {
    const withTokens = 'Tagesenergie: {{tagesWh}} Wh und {{tagesWh}} Wh sowie {{otherToken}}.';
    const findings = checkUnexpandedTemplateTokens('out/llms-elektrik.txt', withTokens);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: 'fehler',
      file: 'out/llms-elektrik.txt',
      rule: 'llms-platzhalter',
    });
    expect(findings[0]?.message).toContain('{{tagesWh}}');
    expect(findings[0]?.message).toContain('{{otherToken}}');
  });

  it('meldet Kopfzeilen-Tabellen ohne Datenzeilen (vor Leerzeile, Hinweis oder Dateiende)', () => {
    const emptyTables = [
      '## Bauteile',
      '',
      '| Bauteil | Kennwert |',
      '| --- | --- |',
      '',
      '## Verkabelung',
      '',
      '| Leitung | Länge | Querschnitt | Sicherung |',
      '| :--- | ---: | :---: | --- |',
    ].join('\n');

    const findings = checkEmptyMarkdownTables('out/beispiele/test.md', emptyTables);
    expect(findings).toHaveLength(2);
    expect(findings.map((finding) => finding.rule)).toEqual([
      'markdown-tabelle-leer',
      'markdown-tabelle-leer',
    ]);
    expect(findings[0]?.message).toContain('Zeile 3');
    expect(findings[1]?.message).toContain('Zeile 8');
  });
});

describe('checkRenderedPinCards', () => {
  const TEST_PIN: PinCard = {
    id: 'guide-holzausbau',
    filename: 'guide-holzausbau.png',
    layout: 'cheatsheet',
    route: '/guides/holzausbau/',
    eyebrow: '12V-PLANER · MÖBELBAU',
    title: 'Holzausbau im Camper: 6 Schritte',
    subtitle: 'Möbelbau kompakt.',
    alt: 'Spickzettel Holzausbau im Camper',
    caption: 'Die 6 Schritte auf einen Blick.',
    pinDescription: 'Holzausbau im Camper in 6 Schritten — 12v-planer.de.',
  };

  const escapeAttr = (value: string) => value.replaceAll('&', '&amp;');

  it('meldet bei leerer Pin-Liste keinen Befund', () => {
    expect(checkRenderedPinCards('out/impressum/index.html', '<main></main>', [], '')).toEqual([]);
  });

  it('akzeptiert gerenderte Pin-Bilder und HTML-maskierte Pinterest-Save-Links ohne und mit SITE_BASE_PATH', () => {
    const saveUrlRoot = buildPinterestSaveUrl(TEST_PIN, '');
    const htmlRoot = `<main><img src="/pins/${TEST_PIN.filename}" alt="${TEST_PIN.alt}" /><a href="${escapeAttr(saveUrlRoot)}">Merken</a></main>`;
    expect(checkRenderedPinCards('out/guides/holzausbau/index.html', htmlRoot, [TEST_PIN], '')).toEqual([]);

    const saveUrlPrefixed = buildPinterestSaveUrl(TEST_PIN, '/Camp');
    const htmlPrefixed = `<main><img src="/Camp/pins/${TEST_PIN.filename}" alt="${TEST_PIN.alt}" /><a href="${escapeAttr(saveUrlPrefixed)}">Merken</a></main>`;
    expect(
      checkRenderedPinCards('out/guides/holzausbau/index.html', htmlPrefixed, [TEST_PIN], '/Camp')
    ).toEqual([]);
  });

  it('meldet fehlende Pin-Bilder und fehlende Pinterest-Save-Links als Fehler', () => {
    const findings = checkRenderedPinCards(
      'out/guides/holzausbau/index.html',
      '<main><h1>Ohne Pin</h1></main>',
      [TEST_PIN],
      ''
    );
    expect(findings).toHaveLength(2);
    expect(findings.every((finding) => finding.severity === 'fehler')).toBe(true);
    expect(findings.map((finding) => finding.rule)).toEqual(['pin-karte-bild', 'pin-karte-save-link']);
  });

  it('erkennt fehlenden SITE_BASE_PATH-Präfix bei Pin-Bild und Pinterest-Save-Link', () => {
    const unprefixedSaveUrl = buildPinterestSaveUrl(TEST_PIN, '');
    const htmlWithoutBase = `<main><img src="/pins/${TEST_PIN.filename}" alt="${TEST_PIN.alt}" /><a href="${escapeAttr(unprefixedSaveUrl)}">Merken</a></main>`;
    const findings = checkRenderedPinCards(
      'out/guides/holzausbau/index.html',
      htmlWithoutBase,
      [TEST_PIN],
      '/Camp'
    );
    expect(findings.map((finding) => finding.rule)).toEqual(['pin-karte-bild', 'pin-karte-save-link']);
  });
});

describe('Trailing-Slash-Prüfung für LLMs & JSON (findNonTrailingSlashSiteUrls)', () => {
  it('erkennt Seiten-URLs ohne Trailing Slash und akzeptiert kanonische Seiten- sowie Datei-URLs', () => {
    const sample = [
      'OK Root: https://12v-planer.de/',
      'OK Seite: https://12v-planer.de/planer/?template=kastenwagen',
      'OK Datei: https://12v-planer.de/data/capabilities.json',
      'OK LLMs: https://12v-planer.de/llms.txt',
      'OK MD: https://12v-planer.de/camper-elektrik/kabelquerschnitt.md',
      'BAD Root: "https://12v-planer.de"',
      'BAD Seite: [Planer](https://12v-planer.de/planer)',
      'BAD Query: https://12v-planer.de/tools/heizung?vehicle=ducato-l2h2',
    ].join('\n');

    expect(findNonTrailingSlashSiteUrls(sample)).toEqual([
      'https://12v-planer.de',
      'https://12v-planer.de/planer',
      'https://12v-planer.de/tools/heizung?vehicle=ducato-l2h2',
    ]);
  });

  it('normalisiert interne RichText-Seitenlinks automatisch auf Trailing Slash', () => {
    expect(resolveRichText('Siehe [Heizung](/tools/heizung) und [Daten](/data/capabilities.json).', '')).toBe(
      'Siehe [Heizung](https://12v-planer.de/tools/heizung/) und [Daten](https://12v-planer.de/data/capabilities.json).'
    );
  });

  it('meldet fehlende Trailing Slashes über checkLlmsArtifact als Fehler', () => {
    const badLlms = '# 12V-Planer\n- [Planer](https://12v-planer.de/planer)\n';
    const findings = checkLlmsArtifact('out/llms.txt', badLlms, badLlms, []);
    expect(findings.some((finding) => finding.rule === 'llms-trailing-slash')).toBe(true);
  });
});

describe('checkAppIconsAndManifest', () => {
  const validHtml =
    '<!doctype html><html><head>' +
    '<link rel="icon" href="/favicon.ico" type="image/x-icon" sizes="48x48"/>' +
    '<link rel="icon" href="/icon.svg" type="image/svg+xml" sizes="any"/>' +
    '<link rel="apple-touch-icon" href="/apple-icon.png" sizes="180x180" type="image/png"/>' +
    '<link rel="manifest" href="/manifest.webmanifest"/>' +
    '</head><body></body></html>';
  const validManifest = JSON.stringify({
    name: '12V-Planer',
    short_name: '12V-Planer',
    start_url: '/',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  });
  const validPaths = [
    '/favicon.ico',
    '/icon.svg',
    '/apple-icon.png',
    '/icon-192.png',
    '/icon-512.png',
    '/manifest.webmanifest',
  ];

  it('besteht bei vollständigen Favicon-, Apple-Touch-Icon- und Manifest-Einträgen', () => {
    expect(
      checkAppIconsAndManifest({
        rootFile: 'out/index.html',
        rootHtml: validHtml,
        manifestFile: 'out/manifest.webmanifest',
        manifestRaw: validManifest,
        exportPaths: validPaths,
      })
    ).toEqual([]);
  });

  it('meldet fehlende Assets, Head-Links oder kaputte Manifest-Icon-Ziele als Fehler', () => {
    const findings = checkAppIconsAndManifest({
      rootFile: 'out/index.html',
      rootHtml: '<html><head></head><body></body></html>',
      manifestFile: 'out/manifest.webmanifest',
      manifestRaw: JSON.stringify({ start_url: '/planer', icons: [{ src: '/missing.png' }] }),
      exportPaths: ['/icon.svg'],
    });
    const rules = findings.map((finding) => finding.rule);
    expect(rules).toContain('app-icon-asset-fehlt');
    expect(rules).toContain('favicon-ico-verweis');
    expect(rules).toContain('apple-touch-icon');
    expect(rules).toContain('manifest-link');
    expect(rules).toContain('manifest-start-url');
    expect(rules).toContain('manifest-icon-ziel');
  });
});
