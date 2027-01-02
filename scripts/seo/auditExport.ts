/**
 * scripts/seo/auditExport.ts
 *
 * Prüft den gebauten Static Export (`out/`) gegen die Regeln in `checks.ts`.
 *
 *   npm run build && npm run seo:audit
 *
 * Exit-Code 1, sobald eine Regel der Stufe `fehler` verletzt ist. Hinweise
 * werden gemeldet, ohne den Lauf zu kippen — sie sind Entscheidungen des
 * Betreibers (z. B. ein längerer Titel), keine Defekte.
 *
 * Die Zusage, WELCHE Seiten es geben soll, kommt aus `lib/seo/inventory.ts` —
 * einer Erklärung des Betreibers, nicht aus dem Prüfling. Geprüft wird der
 * gebaute Export dagegen: Fehlt eine erklärte Seite, ist ein Titel doppelt
 * oder steht eine Seite auf noindex, obwohl sie indexierbar sein soll, meldet
 * das die Prüfung. Eine hier kopierte Liste wäre die dritte Stelle, an der
 * eine Seite vergessen werden kann.
 */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { hydrateBeispielPage } from '../../components/seo/beispielAusVorlage';
import { CONTENT_PAGES } from '../../lib/seo/content';
import { normalizeContentRevision } from '../../lib/seo/contentRevision';
import {
  generateLlmsFullTxt,
  generateLlmsTopicBundles,
  generateLlmsTxt,
  generatePageMarkdownFiles,
  LLMS_TOPIC_BUNDLE_MAX_BYTES,
  LLMS_TOPIC_BUNDLE_PATHS,
  markdownPathForRoute,
} from '../../lib/seo/llms';
import { PIN_CARDS, pinCardsForPath } from '../../lib/seo/pinCards';
import {
  DEFAULT_PREVIEW_IMAGE,
  previewImagesForPage,
  structuredDataImagesForPage,
} from '../../lib/seo/previewImages';
import { escapeXml, generateBoardPinsRssFeeds, generatePinsRssXml, generateRssXml } from '../../lib/seo/rss';
import { AI_CRAWLER_USER_AGENTS, robotsExportViolations } from '../../lib/seo/robotsPolicy';
import { homeCollectionItems } from '../../lib/seo/staticContent/home';
import { TOOL_DEEP_LINKS, toolDeepLinkByPath, toolDeepLinkTemplateUrl } from '../../lib/seo/toolDeepLinks';
import { SITE_AUTHOR_PROFILE_PATH, SITE_BASE_PATH, SITE_NAME, SITE_ORIGIN, siteUrl } from '../../lib/site';
import {
  EXCLUDED_INTERNAL_ROUTE_PREFIXES,
  expectedOgTypeFor,
  indexablePages,
  nonIndexablePages,
  pageByPath,
  SITEMAP_ROUTES,
  TECHNICAL_PAGES,
} from '../../lib/seo/inventory';
import { THIN_CONTENT_KINDS } from '../../lib/seo/types';
import {
  type Finding,
  type HeavyLibrary,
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
  checkMarkdownAlternateLink,
  checkMarkdownNonStub,
  checkPage,
  checkRenderedPinCards,
  checkRssAlternateLink,
  checkSitemap,
  checkStructuredData,
  checkStructuredDataGraphConsistency,
  checkUnexpandedTemplateTokens,
  checkUnlinkedSourceNorms,
  exportFileCandidates,
  internalLinkTargets,
  metaContent,
  scriptSources,
  titleOf,
} from './checks';
import { DATA_FILE_NAMES, validateExportedDatasets } from '../data/datasets';
import { analyzeInternalLinkGraph } from './linkGraph';

/** Seiten, die in den Index gehören — erklärt im Inventar, geprüft im Export. */
const INDEXIERBARE_SEITEN = indexablePages().map((page) => page.path);

/** Seiten ohne eigenen Inhalt für Ergebnislisten — sie tragen `noindex`. */
const NICHT_INDEXIERBARE_SEITEN = nonIndexablePages().map((page) => page.path);

/**
 * Technische Seiten der Auslieferung: von Next erzeugt, nirgends verlinkt und
 * nicht beworben. Für sie gilt nur eine Zusage — sie dürfen NICHT indexiert
 * werden. Prüfungen auf eigene Adresse, doppelte Titel und Erreichbarkeit
 * laufen ins Leere, weil alle drei Ausprägungen dieselbe Fehlerseite sind.
 */
const TECHNISCHE_SEITEN = TECHNICAL_PAGES;

/**
 * Werkzeugseiten dürfen ihre eigene schwere Bibliothek laden — die Ansicht
 * braucht sie. Für jede andere Seite ist eine solche Abhängigkeit ein Fehler:
 * Sie kostet Ladezeit und bringt der Seite nichts (§34, §35).
 */
const ERLAUBTE_BIBLIOTHEKEN: Record<string, readonly HeavyLibrary[]> = {
  '/tools/dach/': ['react-flow', 'dagre', 'elkjs'],
};

/**
 * Gemessene Erstaufbau-Budgets (unkomprimierte Skripte inkl. Script-Preloads).
 *
 * Ein Eintrag ist ein Ratchet: Er hält den gemessenen Zustand und verbietet den
 * Rückfall. Wer eine Seite leichter macht, zieht den Wert nach — so wie hier
 * geschehen, als die Zeichenanwendung auf die eigene Route `/planer/` umzog.
 */
const INITIAL_SCRIPT_BUDGETS: Record<string, number> = {
  /**
   * Standardbudget nach Entkopplung der Rechner-Slots aus `SeoPage` und
   * Serverseitig-Rendering von `CalculatorSummaryFallback`: rechnerfreie
   * `SeoPage`-Routen liegen bei ~633,1 KiB, die 7 `SeoPage`-Rechnerrouten bei
   * ~634,9 KiB und `/planer/` bei ~657,9 KiB.
   */
  default: 660 * 1024,
  /**
   * `/camper-elektrik/ladebooster/` bündelt zusätzlich das interaktive
   * Vergleichs-Skript (`LadeboosterVergleichBehavior`): gemessen ~682,0 KiB.
   */
  '/camper-elektrik/ladebooster/': 695 * 1024,
  /**
   * `/elektrik-planung/` bettet `KabelquerschnittRechner` direkt ohne `SeoPage`
   * ein: gemessen ~710,3 KiB (inkl. fokus-sicherem `busy`-Zustand in `Button`).
   */
  '/elektrik-planung/': 715 * 1024,
  '/tools/heizung/': 900 * 1024,
  '/tools/dach/': 1100 * 1024,
  '/ki-assistent/': 700 * 1024,
};

const CAPABILITY_PARITY_ROUTES = new Set<string>([
  '/planer/',
  '/beispiele/',
  '/camper-elektrik/schaltplan-programme/',
  '/ki-assistent/',
]);

/** Wortzahl, unter der eine Inhaltsseite als dünn gilt (Hinweis, kein Fehler). */
const WOERTER_MINDESTBESTAND = 300;

const OUT = 'out';

const BASE = SITE_BASE_PATH ? `${SITE_ORIGIN}${SITE_BASE_PATH}` : SITE_ORIGIN;

/** URL-Pfade aller Dateien im Export, z. B. `/index.txt`, `/_next/static/a.js`. */
function listExportPaths(dir: string): string[] {
  const paths: string[] = [];
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) paths.push(`/${relative(dir, full).split(sep).join('/')}`);
    }
  };
  if (existsSync(dir)) walk(dir);
  return paths.sort();
}

/** Seitenadresse einer Export-Datei (`out/a/index.html` → `/a/`). */
function pagePathOf(file: string): string {
  // `relative()` liefert unter Windows Rückstriche; Adressen im HTML stehen mit
  // Vorstrichen — ohne Normierung gilt dort jede Unterseite als unerreichbar.
  return `/${relative(OUT, file)
    .replace(/index\.html$/, '')
    .split(sep)
    .join('/')}`;
}

/**
 * Datei, die eine Seitenadresse bedient (`/a/` → `out/a/index.html`).
 *
 * Die Zuordnung ist formtreu: Adressen mit Schrägstrich verlangen die
 * Verzeichnisform (`exportFileCandidates` in `checks.ts` erklärt, warum eine
 * flache Datei diese Adresse auf GitHub Pages nicht bedient).
 */
function fileForPath(path: string): string | null {
  for (const candidate of exportFileCandidates(path)) {
    const file = join(OUT, candidate);
    if (existsSync(file) && statSync(file).isFile()) return file;
  }
  return null;
}

function listPages(): string[] {
  const pages: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (entry === 'index.html') pages.push(full);
    }
  };
  walk(OUT);
  return pages;
}

/** Tatsächliche Sitemap-Ziele in Export-Schreibweise für den Linkgraph-Bericht. */
function sitemapPathsFromXml(xml: string): string[] {
  return [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].flatMap((match) => {
    try {
      const url = new URL(match[1]!);
      let path = url.pathname || '/';
      if (SITE_BASE_PATH) {
        if (path === SITE_BASE_PATH || path === `${SITE_BASE_PATH}/`) path = '/';
        else if (path.startsWith(`${SITE_BASE_PATH}/`)) path = path.slice(SITE_BASE_PATH.length) || '/';
      }
      return [path];
    } catch {
      return [];
    }
  });
}

function main(): void {
  if (!existsSync(OUT)) {
    process.stderr.write(
      `\nDer Export fehlt. Erst bauen: NEXT_PUBLIC_BASE_PATH=${SITE_BASE_PATH || '/Camp'} npm run build\n`
    );
    process.exitCode = 1;
    return;
  }

  const findings: Finding[] = [];
  for (const prefix of EXCLUDED_INTERNAL_ROUTE_PREFIXES) {
    const dir = join(OUT, prefix.replace(/^\/|\/$/g, ''));
    if (existsSync(dir)) {
      findings.push({
        severity: 'fehler',
        file: dir,
        rule: 'interne-route-exportiert',
        message: `Interne Entwurfsroute ${prefix} darf im Produktions-Export (${OUT}/) nicht ausgeliefert werden.`,
      });
    }
  }
  const pages = listPages();
  const indexablePaths = new Set(INDEXIERBARE_SEITEN);

  const titles = new Map<string, string>();
  const descriptions = new Map<string, string>();
  const exportedHtmlPages: Array<{ file: string; html: string }> = [];

  const expectedLlmsHref = `${SITE_BASE_PATH}/llms.txt`;
  const expectedLlmsFullHref = `${SITE_BASE_PATH}/llms-full.txt`;
  const expectedRssHref = `${SITE_BASE_PATH}/rss.xml`;
  const expectedDataHref = `${SITE_BASE_PATH}/data/capabilities.json`;
  const expectedDatasetUrls = DATA_FILE_NAMES.map((fileName) => siteUrl(`/data/${fileName}`));
  const dataCatalogRoutes = new Set(['/', '/ueber-12v-planer/']);
  const expectedSoftwareHelpUrls = [
    siteUrl('/ueber-12v-planer/#methodik'),
    siteUrl('/data/capabilities.json'),
  ];
  const expectedItemListCounts = new Map<string, number>([['/', homeCollectionItems().length]]);
  for (const contentPage of CONTENT_PAGES) {
    const list = contentPage.collection ?? contentPage.itemList;
    if (list && list.length > 0) {
      expectedItemListCounts.set(contentPage.path, list.length);
    }
  }

  for (const page of pages) {
    const html = readFileSync(page, 'utf8');
    const path = pagePathOf(page);
    const indexable = indexablePaths.has(path);
    const technisch = TECHNISCHE_SEITEN.includes(path);

    findings.push(...checkLlmsAlternateLink(page, html, expectedLlmsHref));
    findings.push(...checkLlmsAlternateLink(page, html, expectedLlmsFullHref));
    findings.push(...checkRssAlternateLink(page, html, expectedRssHref));
    findings.push(...checkDataAlternateLink(page, html, expectedDataHref));
    findings.push(...checkEditorialMarkers(page, html));
    if (CAPABILITY_PARITY_ROUTES.has(path)) {
      findings.push(...checkCapabilityParity(page, html));
    } else {
      findings.push(
        ...checkCapabilityParity(page, html, {
          checkStaleVoltages: false,
          checkStaleTemplates: false,
          checkStaleAmpacityCeiling: true,
        })
      );
    }
    findings.push(...checkFontPreloads(page, html, technisch ? null : 4));

    const entry = pageByPath(path);
    const expectedTitle = entry
      ? entry.absoluteTitle
        ? entry.title
        : `${entry.title} | ${SITE_NAME}`
      : undefined;
    const canonical = entry?.canonicalPath ? siteUrl(entry.canonicalPath) : `${BASE}${path}`;
    const preview = entry
      ? previewImagesForPage(entry)
      : { openGraphImages: [DEFAULT_PREVIEW_IMAGE], twitterImage: DEFAULT_PREVIEW_IMAGE };
    const expectedOgType = entry ? expectedOgTypeFor(entry) : 'website';
    findings.push(
      ...checkPage(page, html, {
        canonical,
        basePath: SITE_BASE_PATH,
        indexable,
        forbidCanonical: technisch,
        forbidSocialMetadata: technisch,
        checkSocialMetadata: !technisch,
        expectedTitle,
        expectedDescription: entry?.description,
        expectedSocialTitle: entry?.title,
        expectedSocialDescription: entry?.description,
        expectedOgImages: preview.openGraphImages.map((image) => ({
          url: siteUrl(image.path),
          alt: image.alt,
          width: image.width,
          height: image.height,
        })),
        expectedTwitterImage: siteUrl(preview.twitterImage.path),
        expectedTwitterImageAlt: preview.twitterImage.alt,
        expectedSocialSiteName: SITE_NAME,
        expectedOgType,
        expectedArticleAuthor: expectedOgType === 'article' ? siteUrl(SITE_AUTHOR_PROFILE_PATH) : undefined,
        expectedH1: entry?.h1,
      })
    );
    const isCanonical = entry?.indexability === 'index' && !entry.canonicalPath;
    if (isCanonical) {
      findings.push(...checkMarkdownAlternateLink(page, html, siteUrl(markdownPathForRoute(path))));
    }
    if (isCanonical && !entry.contentRevision) {
      findings.push({
        severity: 'fehler',
        file: page,
        rule: 'content-revision-fehlt',
        message: `Kanonische Route ${path} hat keinen redaktionellen contentRevision-Wert im Inventar.`,
      });
    }
    const expectedDateModified =
      isCanonical && entry.contentRevision ? normalizeContentRevision(entry.contentRevision) : undefined;
    const expectedDeepLink = toolDeepLinkByPath(path);
    const hasWebApplication = entry?.structuredData.includes('WebApplication') ?? false;
    const expectedItemListCount = expectedItemListCounts.get(path);
    const expectedPrimaryImageUrl = entry ? structuredDataImagesForPage(entry).primaryImageUrl : undefined;
    const hasDataCatalog = dataCatalogRoutes.has(path);
    findings.push(
      ...checkStructuredData(page, html, {
        origin: SITE_ORIGIN,
        basePath: SITE_BASE_PATH,
        ...(hasDataCatalog ? { expectedDatasetUrls } : { forbidDataCatalog: true }),
        ...(entry?.indexability === 'index'
          ? {
              expectedTypes: entry.structuredData,
              expectedCanonical: canonical,
              expectedH1: entry.h1,
              expectedDescription: entry.description,
              ...(expectedPrimaryImageUrl ? { expectedPrimaryImageUrl } : {}),
              ...(expectedDateModified ? { expectedDateModified } : {}),
              ...(expectedItemListCount !== undefined ? { expectedItemListCount } : {}),
            }
          : {}),
        ...(hasWebApplication ? { expectedSoftwareHelpUrls } : {}),
        ...(expectedDeepLink
          ? { expectedPotentialActionUrlTemplate: toolDeepLinkTemplateUrl(expectedDeepLink, SITE_BASE_PATH) }
          : hasWebApplication
            ? { forbidPotentialAction: true }
            : {}),
        ...(entry && !isCanonical ? { forbidDateModified: true } : {}),
      })
    );
    exportedHtmlPages.push({ file: page, html });
    if (isCanonical && entry.contentRevision) {
      findings.push(...checkContentRevisionTime(page, html, entry.contentRevision));
    }
    const expectedPinCards = pinCardsForPath(path);
    if (expectedPinCards.length > 0) {
      findings.push(...checkRenderedPinCards(page, html, expectedPinCards, SITE_BASE_PATH));
    }
    const resolveChunk = (source: string) => {
      const withoutOrigin = source.replace(/^https?:\/\/[^/]+/i, '');
      const relative = withoutOrigin.split('?')[0]!.replace(/^\/+/, '');
      const withoutBase =
        SITE_BASE_PATH && relative.startsWith(SITE_BASE_PATH.replace(/^\//, ''))
          ? relative.slice(SITE_BASE_PATH.replace(/^\//, '').length + 1)
          : relative;
      const file = join(OUT, withoutBase);
      return existsSync(file) ? readFileSync(file, 'utf8') : null;
    };
    findings.push(
      ...checkHeavyLibraries(page, html, {
        resolveChunk,
        allowed: ERLAUBTE_BIBLIOTHEKEN[path] ?? [],
      })
    );
    findings.push(
      ...checkCalculatorBundles(page, html, {
        resolveChunk,
        allowed: entry?.calculators ?? [],
      })
    );
    const hasExplicitScriptBudget = INITIAL_SCRIPT_BUDGETS[path] !== undefined;
    if (indexable || hasExplicitScriptBudget) {
      const initialScriptBytes = scriptSources(html).reduce((total, source) => {
        const code = resolveChunk(source);
        return code === null ? total : total + Buffer.byteLength(code, 'utf8');
      }, 0);
      findings.push(
        ...checkInitialScriptBudget(
          page,
          initialScriptBytes,
          INITIAL_SCRIPT_BUDGETS[path] ?? INITIAL_SCRIPT_BUDGETS.default!
        )
      );
    }

    // Dünne Seiten: Ein Hinweis, kein Fehler — die Entscheidung, ob eine kurze
    // Seite ihren Zweck erfüllt, ist eine redaktionelle, keine technische.
    if (!entry && !technisch) {
      findings.push({
        severity: 'fehler',
        file: page,
        rule: 'route-ohne-inventar',
        message: `${path} liefert HTML aus, fehlt aber im SEO-Inventar.`,
      });
    }
    if (entry && THIN_CONTENT_KINDS.includes(entry.kind) && entry.indexability === 'index') {
      const words = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .split(/\s+/)
        .filter((token) => token.length > 0).length;
      if (words < WOERTER_MINDESTBESTAND) {
        findings.push({
          severity: 'hinweis',
          file: page,
          rule: 'seite-duenn',
          message: `${words} Wörter — unter dem Mindestbestand von ${WOERTER_MINDESTBESTAND} für Seitenart "${entry.kind}".`,
        });
      }
    }

    // Technische Seiten (Fehlerseite) sind dreimal dieselbe Datei: Sie werden
    // weder auf doppelte Titel geprüft noch verlinkt oder beworben.
    if (technisch) continue;

    const title = titleOf(html) ?? '';
    const description = metaContent(html, 'name', 'description') ?? '';
    if (titles.has(title)) {
      findings.push({
        severity: 'fehler',
        file: page,
        rule: 'titel-doppelt',
        message: `Titel identisch mit ${titles.get(title)}.`,
      });
    } else titles.set(title, path);
    if (descriptions.has(description)) {
      findings.push({
        severity: 'fehler',
        file: page,
        rule: 'beschreibung-doppelt',
        message: `Beschreibung identisch mit ${descriptions.get(description)}.`,
      });
    } else descriptions.set(description, path);
  }

  findings.push(...checkStructuredDataGraphConsistency(exportedHtmlPages));

  const sitemapFile = join(OUT, 'sitemap.xml');
  const sitemapPaths: string[] = [];
  if (existsSync(sitemapFile)) {
    const sitemapXml = readFileSync(sitemapFile, 'utf8');
    const expectedLastModified: Record<string, string> = {};
    for (const route of SITEMAP_ROUTES) {
      if (route.contentRevision) {
        expectedLastModified[route.path] = normalizeContentRevision(route.contentRevision);
      }
    }
    findings.push(
      ...checkSitemap(sitemapFile, sitemapXml, {
        indexable: INDEXIERBARE_SEITEN,
        sitemapPaths: SITEMAP_ROUTES.map((route) => route.path),
        nonIndexable: [...NICHT_INDEXIERBARE_SEITEN, ...TECHNISCHE_SEITEN],
        basePath: SITE_BASE_PATH,
        origin: SITE_ORIGIN,
        exists: (path) => fileForPath(path) !== null,
        expectedLastModified,
      })
    );
    sitemapPaths.push(...sitemapPathsFromXml(sitemapXml));
  } else {
    findings.push({ severity: 'fehler', file: OUT, rule: 'sitemap', message: 'sitemap.xml fehlt.' });
  }

  const graph = analyzeInternalLinkGraph({
    pages: pages.map((file) => {
      const path = pagePathOf(file);
      return { path, html: readFileSync(file, 'utf8'), entry: pageByPath(path) };
    }),
    origin: SITE_ORIGIN,
    basePath: SITE_BASE_PATH,
    sitemapPaths,
    technicalPaths: TECHNISCHE_SEITEN,
  });
  for (const finding of graph.findings) {
    findings.push({
      severity: finding.severity,
      file: fileForPath(finding.path) ?? OUT,
      rule: finding.rule,
      message: finding.message,
    });
  }

  // Verweise auf exportierte Dateien (Skripte, Styles, Icons, Bilder) werden
  // zusätzlich zum HTML-Seiten-Graph gegen out/ geprüft. Seitenlinks und
  // Fragmente prüft der Graph präziser und ohne Canonicals als Link zu zählen.
  for (const page of pages) {
    for (const target of internalLinkTargets(readFileSync(page, 'utf8'), SITE_ORIGIN, SITE_BASE_PATH)) {
      if (!/\.[a-z0-9]+$/i.test(target)) continue;
      if (!fileForPath(target)) {
        findings.push({
          severity: 'fehler',
          file: page,
          rule: 'verweis-ohne-ziel',
          message: `${target} wird als interne Datei referenziert, aber nicht ausgeliefert.`,
        });
      }
    }
  }

  // Auch das soziale Vorschau-Bild muss als Datei im Export vorhanden sein.
  for (const page of pages) {
    const html = readFileSync(page, 'utf8');
    const image = metaContent(html, 'property', 'og:image');
    if (!image) continue;
    try {
      const imageUrl = new URL(image);
      const pathname =
        SITE_BASE_PATH && imageUrl.pathname.startsWith(`${SITE_BASE_PATH}/`)
          ? imageUrl.pathname.slice(SITE_BASE_PATH.length)
          : imageUrl.pathname;
      if (!fileForPath(pathname)) {
        findings.push({
          severity: 'fehler',
          file: page,
          rule: 'og-bild-ziel',
          message: `${image} wird als Vorschaubild referenziert, aber nicht exportiert.`,
        });
      }
    } catch {
      // checkPage meldet bereits ungültige oder nicht absolute Open-Graph-Bilder.
    }
  }

  if (!existsSync(join(OUT, 'robots.txt'))) {
    findings.push({ severity: 'fehler', file: OUT, rule: 'robots', message: 'robots.txt fehlt.' });
  } else {
    const robots = readFileSync(join(OUT, 'robots.txt'), 'utf8');
    if (!robots.includes(`${BASE}/sitemap.xml`)) {
      findings.push({
        severity: 'fehler',
        file: join(OUT, 'robots.txt'),
        rule: 'robots-sitemap',
        message: 'robots.txt verweist nicht auf die Sitemap unter dem Basis-Pfad.',
      });
    }
    const exportPaths = listExportPaths(OUT);
    const robotViolations = robotsExportViolations(exportPaths);
    for (const violation of robotViolations) {
      findings.push({
        severity: 'fehler',
        file: join(OUT, 'robots.txt'),
        rule: 'robots-nutzlast',
        message: violation.message,
      });
    }
    const textFiles = exportPaths.filter((path) => path.endsWith('.txt'));
    process.stdout.write(
      `robots: ${textFiles.length} Textdateien im Export, ${robotViolations.length} Regelverstöße.\n`
    );
    const disallowTxtIndex = robots.indexOf('Disallow: /*.txt$');
    const requiredLlmsAllowPaths = [
      '/llms.txt',
      '/llms-full.txt',
      ...LLMS_TOPIC_BUNDLE_PATHS,
      '/.well-known/llms.txt',
    ];
    for (const allowedPath of requiredLlmsAllowPaths) {
      const allowIndex = robots.indexOf(`Allow: ${allowedPath}`);
      if (allowIndex === -1 || (disallowTxtIndex !== -1 && allowIndex > disallowTxtIndex)) {
        findings.push({
          severity: 'fehler',
          file: join(OUT, 'robots.txt'),
          rule: 'robots-llms',
          message: `robots.txt muss "Allow: ${allowedPath}" vor "Disallow: /*.txt$" aufführen.`,
        });
      }
    }
    for (const bot of AI_CRAWLER_USER_AGENTS) {
      if (!new RegExp(`^User-Agent:\\s*${bot}$`, 'mi').test(robots)) {
        findings.push({
          severity: 'fehler',
          file: join(OUT, 'robots.txt'),
          rule: 'robots-ai-crawler',
          message: `robots.txt enthält keine explizite User-Agent-Regel für KI-Crawler "${bot}".`,
        });
      }
    }
  }

  const expectedLlmsTxt = generateLlmsTxt(SITE_BASE_PATH);
  const expectedLlmsFullTxt = generateLlmsFullTxt(SITE_BASE_PATH, hydrateBeispielPage);
  const expectedTopicBundles = generateLlmsTopicBundles(SITE_BASE_PATH, hydrateBeispielPage);
  const requiredLlmsUrls = SITEMAP_ROUTES.map((route) => siteUrl(route.path));
  const llmsTargets: readonly {
    file: string;
    expected: string;
    requiredUrls: readonly string[];
    maxBytes?: number;
    checkPriorityOrder?: boolean;
  }[] = [
    { file: join(OUT, 'llms.txt'), expected: expectedLlmsTxt, requiredUrls: requiredLlmsUrls },
    {
      file: join(OUT, '.well-known', 'llms.txt'),
      expected: expectedLlmsTxt,
      requiredUrls: requiredLlmsUrls,
    },
    {
      file: join(OUT, 'llms-full.txt'),
      expected: expectedLlmsFullTxt,
      requiredUrls: requiredLlmsUrls,
      checkPriorityOrder: true,
    },
    ...expectedTopicBundles.map((bundle) => ({
      file: join(OUT, bundle.fileName),
      expected: bundle.content,
      requiredUrls: bundle.routePaths.map((routePath) => siteUrl(routePath)),
      maxBytes: LLMS_TOPIC_BUNDLE_MAX_BYTES,
    })),
  ];
  const contentPathSet = new Set(CONTENT_PAGES.map((page) => page.path));
  const firstContentRoute = SITEMAP_ROUTES.find((route) => contentPathSet.has(route.path));
  const firstContentMarker = firstContentRoute ? `- **URL:** ${siteUrl(firstContentRoute.path)}` : '';
  for (const target of llmsTargets) {
    if (!existsSync(target.file)) {
      findings.push({
        severity: 'fehler',
        file: target.file,
        rule: 'llms-fehlt',
        message: `${target.file} fehlt im Export.`,
      });
    } else {
      const actual = readFileSync(target.file, 'utf8');
      findings.push(...checkLlmsArtifact(target.file, actual, target.expected, target.requiredUrls));
      findings.push(...checkCapabilityParity(target.file, actual));
      findings.push(...checkUnexpandedTemplateTokens(target.file, actual));
      findings.push(...checkEmptyMarkdownTables(target.file, actual));
      if (target.checkPriorityOrder && firstContentMarker) {
        findings.push(...checkLlmsFullPriorityOrder(target.file, actual, firstContentMarker));
      }
      if (target.maxBytes !== undefined) {
        findings.push(...checkLlmsBundleSizeBudget(target.file, actual, target.maxBytes));
      }
    }
  }

  const expectedMarkdownFiles = generatePageMarkdownFiles(SITE_BASE_PATH, hydrateBeispielPage);
  for (const entry of expectedMarkdownFiles) {
    const file = join(OUT, entry.markdownPath.replace(/^\/+/, ''));
    if (!existsSync(file)) {
      findings.push({
        severity: 'fehler',
        file,
        rule: 'markdown-fehlt',
        message: `Statische Markdown-Datei ${entry.markdownPath} für ${entry.routePath} fehlt im Export.`,
      });
    } else {
      const actual = readFileSync(file, 'utf8');
      if (Buffer.compare(Buffer.from(actual, 'utf8'), Buffer.from(entry.content, 'utf8')) !== 0) {
        findings.push({
          severity: 'fehler',
          file,
          rule: 'markdown-drift',
          message: `${file} weicht vom deterministischen Generator-Stand ab. Mit "npm run seo:llms" neu erzeugen.`,
        });
      }
      findings.push(...checkUnexpandedTemplateTokens(file, actual));
      findings.push(...checkEmptyMarkdownTables(file, actual));
      const pageEntry = pageByPath(entry.routePath);
      if (pageEntry) {
        findings.push(...checkMarkdownNonStub(file, actual, entry.routePath, pageEntry.kind));
      }
      if (CAPABILITY_PARITY_ROUTES.has(entry.routePath)) {
        findings.push(...checkCapabilityParity(file, actual));
      } else {
        findings.push(
          ...checkCapabilityParity(file, actual, {
            checkStaleVoltages: false,
            checkStaleTemplates: false,
            checkStaleAmpacityCeiling: true,
          })
        );
      }
    }
  }
  process.stdout.write(`markdown: ${expectedMarkdownFiles.length} kanonische .md-Dateien geprüft.\n`);

  const rssFile = join(OUT, 'rss.xml');
  const expectedRssXml = generateRssXml(SITE_BASE_PATH);
  if (!existsSync(rssFile)) {
    findings.push({
      severity: 'fehler',
      file: rssFile,
      rule: 'rss-fehlt',
      message: `${rssFile} fehlt im Export.`,
    });
  } else {
    const actualRss = readFileSync(rssFile, 'utf8');
    if (Buffer.compare(Buffer.from(actualRss, 'utf8'), Buffer.from(expectedRssXml, 'utf8')) !== 0) {
      findings.push({
        severity: 'fehler',
        file: rssFile,
        rule: 'rss-drift',
        message: `${rssFile} weicht vom deterministischen RSS-Generator ab. Mit "npm run seo:llms" neu erzeugen.`,
      });
    }

    const rssItemLinks = new Set(
      [...actualRss.matchAll(/<item>([\s\S]*?)<\/item>/g)]
        .map((match) => /<link>([^<]+)<\/link>/.exec(match[1]!)?.[1])
        .filter((link): link is string => link !== undefined)
    );

    const eligibleSitemapRoutes = SITEMAP_ROUTES.filter(
      (route) => !EXCLUDED_INTERNAL_ROUTE_PREFIXES.some((prefix) => route.path.startsWith(prefix))
    );
    for (const route of eligibleSitemapRoutes) {
      const entry = pageByPath(route.path);
      const itemUrl = escapeXml(siteUrl(route.path, SITE_BASE_PATH));
      const isForbidden = route.path === '/' || entry?.kind === 'start' || entry?.kind === 'rechtliches';
      if (isForbidden) {
        if (rssItemLinks.has(itemUrl)) {
          findings.push({
            severity: 'fehler',
            file: rssFile,
            rule: 'rss-verbotene-route',
            message: `${route.path} darf nicht als <item> in ${rssFile} erscheinen.`,
          });
        }
      } else if (!rssItemLinks.has(itemUrl)) {
        findings.push({
          severity: 'fehler',
          file: rssFile,
          rule: 'rss-abdeckung',
          message: `Kanonische Sitemap-Route ${route.path} fehlt als <item> in ${rssFile}.`,
        });
      }
    }
    process.stdout.write(`rss: ${rssItemLinks.size} Einträge geprüft.\n`);
  }

  const pinRssFindings = auditPinsRssExports(OUT, SITE_BASE_PATH);
  findings.push(...pinRssFindings);
  process.stdout.write(`pins-rss: Sammel-Feed + 6 Board-Feeds geprüft, ${pinRssFindings.length} Befunde.\n`);

  const dataFindings = validateExportedDatasets(OUT);
  findings.push(...dataFindings);
  process.stdout.write(
    `data: ${DATA_FILE_NAMES.length} JSON-Referenzdatensätze geprüft, ${dataFindings.length} Befunde (${TOOL_DEEP_LINKS.length} Werkzeug-Deep-Links).\n`
  );

  const exportPathsForAssets = listExportPaths(OUT);
  const rootIndexFile = join(OUT, 'index.html');
  const manifestFile = join(OUT, 'manifest.webmanifest');
  if (existsSync(rootIndexFile)) {
    findings.push(
      ...checkAppIconsAndManifest({
        rootFile: rootIndexFile,
        rootHtml: readFileSync(rootIndexFile, 'utf8'),
        manifestFile,
        manifestRaw: existsSync(manifestFile) ? readFileSync(manifestFile, 'utf8') : null,
        exportPaths: exportPathsForAssets,
        basePath: SITE_BASE_PATH,
      })
    );
  }

  findings.push(...checkFontAssets(OUT, exportPathsForAssets));
  findings.push(...checkUnlinkedSourceNorms(CONTENT_PAGES));

  if (!existsSync(join(OUT, '.nojekyll'))) {
    findings.push({
      severity: 'hinweis',
      file: OUT,
      rule: 'nojekyll',
      message: '.nojekyll fehlt im Export (der Deploy-Workflow legt es an).',
    });
  }

  const failed = findings.filter((finding) => finding.severity === 'fehler');
  const notices = findings.filter((finding) => finding.severity === 'hinweis');

  process.stdout.write(`\nPrüfgrundlage: ${BASE}\nGeprüfte Seiten: ${pages.length}\n`);
  if (notices.length > 0) {
    process.stdout.write(`\nHinweise (${notices.length}):\n`);
    for (const notice of notices) {
      process.stdout.write(`  · ${notice.file} [${notice.rule}] ${notice.message}\n`);
    }
  }
  if (failed.length > 0) {
    process.stderr.write(`\nFehler (${failed.length}):\n`);
    for (const finding of failed) {
      process.stderr.write(`  × ${finding.file} [${finding.rule}] ${finding.message}\n`);
    }
    process.stderr.write('\nExport-Prüfung ROT.\n');
    process.exitCode = 1;
    return;
  }

  process.stdout.write(
    '\nExport-Prüfung grün: Kopfdaten, strukturierte Beschreibung, Verweise und Sitemap stimmen.\n'
  );
}

function verifyEnclosuresAgainstOutPins(
  feedFile: string,
  xml: string,
  outPinByteSizes: ReadonlyMap<string, number>,
  findings: Finding[]
): void {
  const enclosureMatches = [...xml.matchAll(/<enclosure\b([^>]*)\/>/g)];
  if (enclosureMatches.length === 0) {
    findings.push({
      severity: 'fehler',
      file: feedFile,
      rule: 'pins-rss-enclosure',
      message: `${feedFile} enthält keine <enclosure>-Elemente.`,
    });
    return;
  }

  for (const match of enclosureMatches) {
    const attrs = match[1] ?? '';
    const url = /\burl="([^"]+)"/.exec(attrs)?.[1];
    const rawLength = /\blength="([^"]+)"/.exec(attrs)?.[1];
    const parsedLength = rawLength !== undefined && /^\d+$/.test(rawLength) ? Number(rawLength) : NaN;

    if (!Number.isInteger(parsedLength) || parsedLength <= 0) {
      findings.push({
        severity: 'fehler',
        file: feedFile,
        rule: 'pins-rss-enclosure',
        message: `Ungültige oder leere <enclosure length="${rawLength ?? ''}"> in ${feedFile} (${url ?? 'unbekannte URL'}).`,
      });
      continue;
    }

    if (url) {
      const filename = url.split('/pins/')[1];
      const expectedSize = filename ? outPinByteSizes.get(filename) : undefined;
      if (expectedSize !== undefined && parsedLength !== expectedSize) {
        findings.push({
          severity: 'fehler',
          file: feedFile,
          rule: 'pins-rss-enclosure',
          message: `<enclosure length="${parsedLength}"> für "${filename}" in ${feedFile} weicht von out/pins/${filename} (${expectedSize} B) ab.`,
        });
      }
    }
  }
}

/**
 * Prüft `out/pins/rss.xml` sowie alle 6 Board-Feeds unter `out/pins/rss/<board-slug>.xml`
 * gegen die PNG-Dateigrößen in `out/pins/` und den deterministischen RSS-Generator.
 */
export function auditPinsRssExports(outDir: string, basePath: string = SITE_BASE_PATH): Finding[] {
  const findings: Finding[] = [];
  const outPinByteSizes = new Map<string, number>();

  for (const card of PIN_CARDS) {
    const pinFile = join(outDir, 'pins', card.filename);
    if (!existsSync(pinFile)) {
      findings.push({
        severity: 'fehler',
        file: pinFile,
        rule: 'pins-bild-fehlt',
        message: `Pin-Grafik ${pinFile} fehlt im Export.`,
      });
      continue;
    }
    const stat = statSync(pinFile);
    if (!stat.isFile() || stat.size <= 0) {
      findings.push({
        severity: 'fehler',
        file: pinFile,
        rule: 'pins-rss-enclosure',
        message: `Pin-Grafik ${pinFile} hat eine ungültige Dateigröße (${stat.size} B).`,
      });
      continue;
    }
    outPinByteSizes.set(card.filename, stat.size);
  }

  if (outPinByteSizes.size !== PIN_CARDS.length) {
    return findings;
  }

  const feedsToVerify: readonly {
    file: string;
    expectedXml: string;
    missingRule: string;
    driftRule: string;
  }[] = [
    {
      file: join(outDir, 'pins', 'rss.xml'),
      expectedXml: generatePinsRssXml(outPinByteSizes, basePath),
      missingRule: 'pins-rss-fehlt',
      driftRule: 'pins-rss-drift',
    },
    ...generateBoardPinsRssFeeds(outPinByteSizes, basePath).map((feed) => ({
      file: join(outDir, feed.feedPath.replace(/^\/+/, '')),
      expectedXml: feed.xml,
      missingRule: 'pins-board-rss-fehlt',
      driftRule: 'pins-board-rss-drift',
    })),
  ];

  for (const entry of feedsToVerify) {
    if (!existsSync(entry.file)) {
      findings.push({
        severity: 'fehler',
        file: entry.file,
        rule: entry.missingRule,
        message: `${entry.file} fehlt im Export.`,
      });
      continue;
    }

    const actualXml = readFileSync(entry.file, 'utf8');
    verifyEnclosuresAgainstOutPins(entry.file, actualXml, outPinByteSizes, findings);

    if (Buffer.compare(Buffer.from(actualXml, 'utf8'), Buffer.from(entry.expectedXml, 'utf8')) !== 0) {
      findings.push({
        severity: 'fehler',
        file: entry.file,
        rule: entry.driftRule,
        message: `${entry.file} weicht vom deterministischen Pinterest-RSS-Generator ab. Mit "npm run seo:llms" neu erzeugen.`,
      });
    }
  }

  return findings;
}

const invokedPath = process.argv[1];
if (invokedPath && resolve(invokedPath) === fileURLToPath(import.meta.url)) {
  main();
}
