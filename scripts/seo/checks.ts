/**
 * scripts/seo/checks.ts
 *
 * Prüfregeln für den gebauten Static Export (`out/`) — als reine Funktionen,
 * damit sie ohne Browser und ohne Netz prüfbar bleiben (`checks.test.ts`).
 *
 * Warum ein eigenes Prüfwerkzeug: Kopfdaten, Verweise und strukturierte
 * Beschreibung entstehen aus mehreren Dateien (`app/siteMetadata.ts`,
 * `app/robots.ts`, `app/sitemap.ts`, `components/elektrik/structuredData.ts`).
 * Ein einzelner Blick auf eine Seite belegt nicht, dass auch die anderen zehn
 * stimmen — eine Regel ist erst dann etwas wert, wenn sie maschinell über das
 * ausgelieferte Artefakt läuft (dieselbe Haltung wie `routing:audit` für die
 * Kabelwege).
 *
 * Die Regeln prüfen das Ergebnis, nicht die Absicht: Titel- und
 * Beschreibungslängen, den Verweis auf die eigene Adresse, Vollständigkeit der
 * Vorschaukarten, Erreichbarkeit jeder Seite über interne Verweise und die
 * Übereinstimmung von Crawler-Anweisung und Sitemap.
 */

import { JSDOM } from 'jsdom';

import { HARDWARE_PRESETS } from '../../components/registry/hardwarePresets';
import { formatMaxCrossSectionLabel, formatMaxDesignCurrentLabel } from '../../lib/ampacityFormat';
import { MAX_STANDARD_CROSS_SECTION_MM2, SYSTEM_VOLTAGES } from '../../lib/cableSizing';
import { PLANNER_TEMPLATES } from '../../lib/planner/templateCatalog';
import { isNormalizedContentRevision } from '../../lib/seo/contentRevision';
import { LICENSE_ALLOWED_ORIGINS } from '../../lib/seo/datasetMeta';
import {
  CALCULATOR_DEEP_LINKS,
  findNonTrailingSlashSiteUrls,
  LLMS_FULL_FLAGSHIP_MAX_START_RATIO,
  LLMS_INTENT_ROUTING_HEADING,
  LLMS_STATIC_TOOLS_HEADING,
  LLMS_TOPIC_BUNDLE_MAX_BYTES,
} from '../../lib/seo/llms';
import { findUnlinkedSourceNorms, NORM_CATALOG } from '../../lib/seo/normCatalog';
import { buildPinterestSaveUrl, type PinCard } from '../../lib/seo/pinCards';
import type { CalculatorId, PageKind, SeoPageContent } from '../../lib/seo/types';
import { DEPRECATED_SITE_HOSTS, SITE_HOST } from '../../lib/site';

/** Kleinste und größte übliche Länge einer Beschreibung in Ergebnislisten. */
export const DESCRIPTION_MIN = 50;
export const DESCRIPTION_MAX = 160;

/** Üblicher Bereich für Titel in Ergebnislisten (Kürzen beginnt darüber). */
export const TITLE_MIN = 15;
export const TITLE_MAX = 65;

export type Severity = 'fehler' | 'hinweis';

export type Finding = {
  severity: Severity;
  /** Betroffene Datei im Export, z. B. `out/tools/dach/index.html`. */
  file: string;
  rule: string;
  message: string;
};

/** Zeichenketten ohne HTML-Maskierung — Längen zählen echte Zeichen. */
export function unescapeHtml(value: string): string {
  return value
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'");
}

/** Attribute eines einzelnen HTML-Tags (Reihenfolge und Anführungszeichen sind unerheblich). */
function tagAttribute(tag: string, name: string): string | null {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return match ? unescapeHtml(match[1] ?? match[2] ?? match[3] ?? '') : null;
}

/** Alle Werte eines `<meta name=…|property=… content=…>`-Typs. */
export function metaContents(html: string, attribute: 'name' | 'property', key: string): string[] {
  return [...html.matchAll(/<meta\b[^>]*>/gi)]
    .filter(
      (match) =>
        tagAttribute(match[0], attribute)?.toLocaleLowerCase('en-US') === key.toLocaleLowerCase('en-US')
    )
    .map((match) => tagAttribute(match[0], 'content') ?? '')
    .filter((value) => value.length > 0);
}

/** Wert eines `<meta name=…|property=… content=…>`-Tags, erstes Vorkommen. */
export function metaContent(html: string, attribute: 'name' | 'property', key: string): string | null {
  return metaContents(html, attribute, key)[0] ?? null;
}

/** Inhalt des `<title>`-Elements, ohne Maskierung. */
export function titleOf(html: string): string | null {
  const match = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return match ? unescapeHtml(match[1]!.trim()) : null;
}

/** Alle Verweise des `<link rel=…>`-Typs, absolut oder relativ. */
export function linkHrefs(html: string, rel: string): string[] {
  const wanted = rel.toLocaleLowerCase('en-US');
  return [...html.matchAll(/<link\b[^>]*>/gi)]
    .filter((match) =>
      (tagAttribute(match[0], 'rel') ?? '').toLocaleLowerCase('en-US').split(/\s+/).includes(wanted)
    )
    .map((match) => tagAttribute(match[0], 'href'))
    .filter((href): href is string => href !== null)
    .map(unescapeHtml);
}

/** Textinhalt ausgewählter Elemente, normalisiert für Inventar-Abgleiche. */
export function selectedText(html: string, selector: string): string[] {
  const dom = new JSDOM(html);
  try {
    return [...dom.window.document.querySelectorAll(selector)].map((node) =>
      (node.textContent ?? '').replace(/\s+/g, ' ').trim()
    );
  } finally {
    dom.window.close();
  }
}

/** Anzahl der Überschriften einer Ebene. */
export function headingCount(html: string, level: number): number {
  return (html.match(new RegExp(`<h${level}[\\s>]`, 'gi')) ?? []).length;
}

/** Reihenfolge der Überschriftenebenen (`h1`, `h2`, …) im Dokument. */
export function headingLevels(html: string): number[] {
  return [...html.matchAll(/<h([1-6])[\s>]/gi)].map((match) => Number(match[1]));
}

/**
 * Verweise, die im Export auf eine Datei zeigen müssen — in Export-Schreibweise
 * ohne Herkunft und Basis-Pfad (`/tools/dach/`), damit sie unmittelbar gegen
 * die Dateien in `out/` geprüft werden können.
 *
 * Ausgelassen werden Anker, Fremdadressen, `mailto:`/`tel:` und Adressen, die
 * keine Seite sind (Sitemap, Robots).
 */
export function internalLinkTargets(html: string, origin: string, basePath = ''): string[] {
  const targets = new Set<string>();
  const base = basePath.replace(/\/+$/, '');

  for (const match of html.matchAll(/href="([^"]+)"/gi)) {
    const href = unescapeHtml(match[1]!);
    if (href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) continue;
    if (!href.startsWith('/') && !href.startsWith(origin)) continue;

    const withoutOrigin = href.startsWith(origin) ? href.slice(origin.length) : href;
    let path = withoutOrigin.split('#')[0]!.split('?')[0]!;
    if (path === '' || path.endsWith('.xml') || path.endsWith('.txt')) continue;
    if (base && path.startsWith(base)) path = path.slice(base.length) || '/';
    targets.add(path.startsWith('/') ? path : `/${path}`);
  }
  return [...targets].sort();
}

/**
 * Dateien im Export, die eine Adresse ausliefern — in der Form, die GitHub
 * Pages tatsächlich bedient.
 *
 * Der Unterschied ist keine Feinheit: Pages stellt die Formen nicht
 * ineinander um, es kennt nur zwei Regeln — `a/b.html` beantwortet `/a/b`
 * (Endung fällt weg) und `a/b/index.html` beantwortet `/a/b/` (die
 * kürzere Adresse leitet per 308 dorthin um). Ein flaches `a/b.html`
 * beantwortet `/a/b/` deshalb mit 404.
 *
 * Genau daran scheiterte die Auslieferung am 2026-10-03: Die Pipeline baute
 * eine fremde `next.config.js` ohne `trailingSlash`, der Export lag flach vor,
 * und diese Prüfung akzeptierte die flache Datei auch für die Adresse mit
 * Schrägstrich — Sitemap, Canonicals und Verweise zeigten also auf 404, der
 * Lauf blieb grün. Für angekündigte Adressen mit Schrägstrich wird die
 * Verzeichnisform deshalb verlangt, ohne Ausweichlösung.
 */
export function exportFileCandidates(path: string): string[] {
  const relative = path.replace(/^\/+/, '');
  if (path.endsWith('/')) return [relative === '' ? 'index.html' : `${relative}index.html`];
  // Adressen mit Dateiendung (Bilder, Schriften, Symbole) liegen als Datei vor.
  if (/\.[a-z0-9]+$/i.test(relative)) return [relative];
  // Ohne Schrägstrich und ohne Endung: `a.html` ist die exakte Antwort,
  // `a/index.html` ist zulässig, weil Pages `/a` per 308 auf `/a/` umleitet.
  return [`${relative}.html`, `${relative}/index.html`];
}

/**
 * Große Abhängigkeiten aus dem Planer-Umfeld. Sie dürfen auf statischen
 * Inhaltsseiten nicht im Erstaufbau landen: Ein Kabelquerschnitt-Ratgeber, der
 * elkjs oder GSAP lädt, kostet auf Mobilfunk hunderte Kilobyte für eine
 * Leistung, die er nicht erbringt.
 *
 * Die Kennungen sind bewusst spezifisch (kein „ELK" — das wäre in einem
 * 1,4-MB-Bündel ein Zufallstreffer): gesucht wird nach Bibliotheksnamen, die
 * nur in der jeweiligen Abhängigkeit vorkommen.
 */
export const HEAVY_LIBRARIES = [
  { name: 'elkjs', markers: ['org.eclipse.elk', 'elkjs'] },
  { name: 'dagre', markers: ['dagre'] },
  { name: 'react-flow', markers: ['@xyflow', 'reactflow'] },
  { name: 'gsap', markers: ['gsap', 'GreenSock'] },
] as const;

export type HeavyLibrary = (typeof HEAVY_LIBRARIES)[number]['name'];

/** Skripte, die der Browser in der ersten Antwort lädt (inklusive Script-Preloads). */
export function scriptSources(html: string): string[] {
  const sources = [...html.matchAll(/<script\b[^>]*>/gi)]
    .map((match) => tagAttribute(match[0], 'src'))
    .filter((source): source is string => source !== null);

  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    const rel = (tagAttribute(tag, 'rel') ?? '').toLocaleLowerCase('en-US').split(/\s+/);
    const isScriptPreload =
      rel.includes('modulepreload') || (rel.includes('preload') && tagAttribute(tag, 'as') === 'script');
    const href = tagAttribute(tag, 'href');
    if (isScriptPreload && href) sources.push(href);
  }

  return [...new Set(sources.map(unescapeHtml))];
}

/**
 * Namen der großen Abhängigkeiten, die eine Seite lädt.
 *
 * `resolveChunk` liefert den Inhalt eines Bündels zu einer Quelladresse (oder
 * `null`, wenn die Datei nicht existiert). Als reine Funktion bleibt die
 * Erkennung ohne Dateisystem prüfbar.
 */
export function heavyLibrariesLoaded(
  html: string,
  resolveChunk: (source: string) => string | null
): HeavyLibrary[] {
  const loaded = new Set<HeavyLibrary>();
  for (const source of scriptSources(html)) {
    const code = resolveChunk(source);
    if (code === null) continue;
    for (const library of HEAVY_LIBRARIES) {
      if (library.markers.some((marker) => code.includes(marker))) loaded.add(library.name);
    }
  }
  return [...loaded].sort();
}

/**
 * Prüft, dass eine Inhaltsseite ohne die schweren Planer-Abhängigkeiten
 * auskommt. `allowed` nennt die Ausnahmen je Seite — eine Werkzeugseite darf
 * ihre eigene Bibliothek laden, eine Textseite keine.
 */
export function checkHeavyLibraries(
  file: string,
  html: string,
  options: { resolveChunk: (source: string) => string | null; allowed?: readonly HeavyLibrary[] }
): Finding[] {
  const allowed = new Set(options.allowed ?? []);
  const loaded = heavyLibrariesLoaded(html, options.resolveChunk).filter((library) => !allowed.has(library));
  return loaded.map((library) => ({
    severity: 'fehler' as const,
    file,
    rule: 'bundle-schwer',
    message: `${library} wird auf einer Inhaltsseite geladen — gehört nur in Werkzeug-Ansichten.`,
  }));
}

/** Eindeutige UI-Kennungen verhindern, dass Rechner wieder in den SEO-Basischunk rutschen. */
export const CALCULATOR_BUNDLE_MARKERS: readonly { id: CalculatorId; markers: readonly string[] }[] = [
  { id: 'kabelquerschnitt', markers: ['rechner-strom', 'rechner-laenge'] },
  { id: 'spannungsabfall', markers: ['spannung-strom', 'spannung-querschnitt'] },
  { id: 'batteriekapazitaet', markers: ['batterie-energie', 'batterie-tage'] },
  { id: 'solaranlage', markers: ['solar-energie', 'solar-ertrag'] },
  { id: 'wechselrichter', markers: ['wechselrichter-spannung', 'wechselrichter-geraet-hinzufuegen'] },
  { id: 'ladebooster', markers: ['ladebooster-kapazitaet', 'ladebooster-fahrzeit'] },
];

/**
 * Kennungen der serverseitig gerenderten Referenzrechnung (`CalculatorSummaryFallback` /
 * `lib/calculatorSummaries.ts`). Sie dürfen auf KEINER Route im initialen Client-JS
 * landen — auch nicht auf Rechnerseiten.
 */
export const CALCULATOR_SUMMARY_MARKERS: readonly string[] = [
  'Standard-Referenzrechnung',
  'data-calculator-summary',
  'Interaktiver Rechner wird geladen',
];

/**
 * Kennungen der Berechnungs- und VDE-Kernmodule (`lib/*Sizing.ts`, `lib/vde-standards.ts`).
 * Auf rechnerfreien Routen dürfen sie nicht im initialen Skriptbestand erscheinen.
 */
export const CALCULATOR_SIZING_MARKERS: readonly { module: string; markers: readonly string[] }[] = [
  { module: 'cableSizing', markers: ['VDE_SIZES ist leer'] },
  { module: 'batterySizing', markers: ['VDE_BATTERY_DOD kennt sie nicht'] },
  { module: 'vde-standards', markers: ['VDE_BATTERY_DOD ohne LiFePO4-Eintrag'] },
  { module: 'solarSizing', markers: ['Der angesetzte Ertrag ist nach Abschlag 0'] },
  { module: 'inverterSizing', markers: ['Verbraucherleistung muss eine endliche Zahl'] },
  { module: 'ladeboosterSizing', markers: ['über 120 A – Einzelfall prüfen'] },
];

/** Rechnerkomponenten, deren Code im initial geladenen Skriptbestand vorkommt. */
export function calculatorBundlesLoaded(
  html: string,
  resolveChunk: (source: string) => string | null
): CalculatorId[] {
  const loaded = new Set<CalculatorId>();
  for (const source of scriptSources(html)) {
    const code = resolveChunk(source);
    if (code === null) continue;
    for (const calculator of CALCULATOR_BUNDLE_MARKERS) {
      if (calculator.markers.some((marker) => code.includes(marker))) loaded.add(calculator.id);
    }
  }
  return [...loaded].sort();
}

/** Prüft, ob die serverseitige Rechner-Referenzrechnung in Client-Skripte geleakt ist. */
export function calculatorSummaryLoaded(
  html: string,
  resolveChunk: (source: string) => string | null
): boolean {
  for (const source of scriptSources(html)) {
    const code = resolveChunk(source);
    if (code === null) continue;
    if (CALCULATOR_SUMMARY_MARKERS.some((marker) => code.includes(marker))) return true;
  }
  return false;
}

/** Berechnungs- und VDE-Module, deren Code im initial geladenen Skriptbestand vorkommt. */
export function calculatorSizingModulesLoaded(
  html: string,
  resolveChunk: (source: string) => string | null
): string[] {
  const loaded = new Set<string>();
  for (const source of scriptSources(html)) {
    const code = resolveChunk(source);
    if (code === null) continue;
    for (const entry of CALCULATOR_SIZING_MARKERS) {
      if (entry.markers.some((marker) => code.includes(marker))) loaded.add(entry.module);
    }
  }
  return [...loaded].sort();
}

/** Verhindert, dass ein Text-Ratgeber Rechner-, Summary- oder Berechnungs-Code herunterlädt. */
export function checkCalculatorBundles(
  file: string,
  html: string,
  options: { resolveChunk: (source: string) => string | null; allowed?: readonly CalculatorId[] }
): Finding[] {
  const allowed = new Set(options.allowed ?? []);
  const findings: Finding[] = calculatorBundlesLoaded(html, options.resolveChunk)
    .filter((calculator) => !allowed.has(calculator))
    .map((calculator) => ({
      severity: 'fehler' as const,
      file,
      rule: 'rechner-bundle',
      message: `Der ${calculator}-Rechner wird im initialen Skriptbestand geladen, obwohl die Seite ihn nicht rendert.`,
    }));

  if (calculatorSummaryLoaded(html, options.resolveChunk)) {
    findings.push({
      severity: 'fehler',
      file,
      rule: 'rechner-summary-bundle',
      message:
        'Die Rechner-Referenzrechnung (CalculatorSummaryFallback / calculatorSummaries) wird im initialen Client-Skriptbestand geladen — sie muss serverseitig gerendert bleiben.',
    });
  }

  if (allowed.size === 0) {
    for (const mod of calculatorSizingModulesLoaded(html, options.resolveChunk)) {
      findings.push({
        severity: 'fehler',
        file,
        rule: 'rechner-sizing-bundle',
        message: `Das Berechnungsmodul „${mod}“ wird im initialen Skriptbestand einer rechnerfreien Seite geladen.`,
      });
    }
  }

  return findings;
}

/** Gemessene unkomprimierte Erstaufbau-Skripte gegen ein Seitenbudget prüfen. */
export function checkInitialScriptBudget(file: string, bytes: number, budgetBytes: number): Finding[] {
  if (!Number.isFinite(bytes) || bytes < 0 || !Number.isFinite(budgetBytes) || budgetBytes < 0) {
    throw new RangeError('Script- und Budgetgröße müssen endliche, nicht-negative Bytewerte sein.');
  }
  if (bytes <= budgetBytes) return [];
  return [
    {
      severity: 'fehler',
      file,
      rule: 'initial-js-budget',
      message: `Initiale Skripte umfassen ${(bytes / 1024).toFixed(1)} KiB; Budget ${(budgetBytes / 1024).toFixed(0)} KiB.`,
    },
  ];
}

export type ExpectedSocialImage = {
  url: string;
  alt: string;
  width: number;
  height: number;
};

/**
 * Prüft eine Seite gegen die Regeln, die für sie allein entscheidbar sind.
 * Erwartete Kopfdaten und H1 stammen aus dem Inventar; technische Fehlerseiten
 * können Canonical ausdrücklich verbieten, statt eine geerbte Homepage-Adresse
 * durchzulassen.
 */
export function checkPage(
  file: string,
  html: string,
  options: {
    canonical: string;
    basePath: string;
    indexable: boolean;
    checkCanonical?: boolean;
    forbidCanonical?: boolean;
    expectedTitle?: string;
    expectedDescription?: string;
    expectedSocialTitle?: string;
    expectedSocialDescription?: string;
    expectedSocialImage?: string;
    expectedSocialImageAlt?: string;
    expectedSocialImageWidth?: number;
    expectedSocialImageHeight?: number;
    expectedOgImages?: readonly ExpectedSocialImage[];
    expectedTwitterImage?: string;
    expectedTwitterImageAlt?: string;
    expectedSocialSiteName?: string;
    expectedOgType?: 'website' | 'article';
    expectedArticleAuthor?: string;
    expectedH1?: string;
    checkSocialMetadata?: boolean;
    forbidSocialMetadata?: boolean;
  }
): Finding[] {
  const findings: Finding[] = [];
  const add = (severity: Severity, rule: string, message: string) =>
    findings.push({ severity, file, rule, message });
  const headEnd = html.toLowerCase().indexOf('</head>');
  const head = html.slice(0, headEnd === -1 ? html.length : headEnd);

  // SVG <title> elements name diagrams inside the body; only the document's
  // <head> title is a page title for SEO metadata and result lists.
  const titles = [...head.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>/gi)];
  const title = titleOf(head);
  if (titles.length !== 1) add('fehler', 'titel-anzahl', `${titles.length}× <title> (erwartet: genau 1).`);
  if (!title) add('fehler', 'titel', 'Kein <title> im Dokument.');
  else {
    if (title.length < TITLE_MIN || title.length > TITLE_MAX)
      add(
        'hinweis',
        'titel-laenge',
        `Titel misst ${title.length} Zeichen (üblich: ${TITLE_MIN}–${TITLE_MAX}).`
      );
    if (options.expectedTitle && title !== options.expectedTitle)
      add('fehler', 'titel-inventar', `Titel lautet "${title}", erwartet "${options.expectedTitle}".`);
  }

  const descriptions = metaContents(head, 'name', 'description');
  const description = descriptions[0] ?? null;
  if (descriptions.length !== 1)
    add('fehler', 'beschreibung-anzahl', `${descriptions.length}× meta description (erwartet: genau 1).`);
  if (!description) add('fehler', 'beschreibung', 'Keine Beschreibung im Dokument.');
  else {
    if (description.length < DESCRIPTION_MIN || description.length > DESCRIPTION_MAX)
      add(
        'hinweis',
        'beschreibung-laenge',
        `Beschreibung misst ${description.length} Zeichen (üblich: ${DESCRIPTION_MIN}–${DESCRIPTION_MAX}).`
      );
    if (options.expectedDescription && description !== options.expectedDescription)
      add('fehler', 'beschreibung-inventar', 'Meta description weicht von der Inventar-Beschreibung ab.');
  }

  const canonicals = linkHrefs(head, 'canonical');
  if (options.forbidCanonical) {
    if (canonicals.length > 0)
      add(
        'fehler',
        'canonical-verboten',
        `Technische Fehlerseite trägt ${canonicals.length} Canonical-Verweis(e).`
      );
  } else if (options.checkCanonical !== false) {
    if (canonicals.length !== 1) add('fehler', 'canonical', `${canonicals.length}× Canonical (erwartet: 1).`);
    else if (canonicals[0] !== options.canonical)
      add('fehler', 'canonical-ziel', `Canonical zeigt auf ${canonicals[0]}, erwartet ${options.canonical}.`);
  }

  const language = /<html\b[^>]*\blang=["']([^"']*)["']/i.exec(html)?.[1];
  if (!language) add('fehler', 'sprache', 'Kein lang-Attribut am <html>-Element.');
  else if (language.toLocaleLowerCase('en-US') !== 'de')
    add('hinweis', 'sprache', `Sprache ist "${language}".`);

  const h1Count = headingCount(html, 1);
  const h1s = selectedText(html, 'h1');
  if (h1Count !== 1) add('fehler', 'h1', `${h1Count}× <h1> (erwartet: genau 1).`);
  if (h1s.length === 1 && options.expectedH1 && h1s[0] !== options.expectedH1)
    add('fehler', 'h1-inventar', `H1 lautet "${h1s[0]}", erwartet "${options.expectedH1}".`);

  if (options.indexable) {
    const dom = new JSDOM(html);
    try {
      const main = dom.window.document.querySelector('main');
      const mainText = (main?.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!main) add('fehler', 'hauptinhalt', 'Indexierbare Seite hat kein <main>-Element.');
      else if (mainText.length < 80)
        add(
          'fehler',
          'hauptinhalt-duenn',
          `Sichtbarer <main>-Inhalt umfasst nur ${mainText.length} Zeichen.`
        );
    } finally {
      dom.window.close();
    }
  }

  const levels = headingLevels(html);
  for (let index = 1; index < levels.length; index += 1) {
    if (levels[index]! - levels[index - 1]! > 1) {
      add('hinweis', 'ueberschriften-sprung', `Sprung von h${levels[index - 1]} auf h${levels[index]}.`);
      break;
    }
  }

  const socialMetaTags = [...head.matchAll(/<meta\b[^>]*>/gi)].filter((match) => {
    const property = tagAttribute(match[0], 'property')?.toLocaleLowerCase('en-US') ?? '';
    const name = tagAttribute(match[0], 'name')?.toLocaleLowerCase('en-US') ?? '';
    return property.startsWith('og:') || property.startsWith('article:') || name.startsWith('twitter:');
  });
  if (options.forbidSocialMetadata && socialMetaTags.length > 0)
    add(
      'fehler',
      'vorschaukarte-verboten',
      `Technische Fehlerseite trägt ${socialMetaTags.length} Open-Graph-/Twitter-Tags.`
    );

  if (options.checkSocialMetadata !== false && !options.forbidSocialMetadata) {
    const expectedTwitterImage = options.expectedTwitterImage ?? options.expectedSocialImage;
    const expectedTwitterImageAlt = options.expectedTwitterImageAlt ?? options.expectedSocialImageAlt;
    const expectedOgType = options.expectedOgType ?? 'website';
    const socialSingleExpected: ReadonlyArray<readonly ['property' | 'name', string, string?]> = [
      ['property', 'og:title', options.expectedSocialTitle],
      ['property', 'og:description', options.expectedSocialDescription],
      ['property', 'og:url', options.canonical],
      ['property', 'og:site_name', options.expectedSocialSiteName],
      ['property', 'og:locale', 'de_DE'],
      ['property', 'og:type', expectedOgType],
      ['name', 'twitter:card', 'summary_large_image'],
      ['name', 'twitter:title', options.expectedSocialTitle],
      ['name', 'twitter:description', options.expectedSocialDescription],
      ['name', 'twitter:image', expectedTwitterImage],
      ['name', 'twitter:image:alt', expectedTwitterImageAlt],
    ];
    for (const [attribute, key, expected] of socialSingleExpected) {
      const values = metaContents(head, attribute, key);
      if (values.length !== 1)
        add('fehler', 'vorschaukarte', `${key}: ${values.length}× (erwartet: genau 1).`);
      else if (expected !== undefined && values[0] !== expected)
        add('fehler', key === 'og:url' ? 'og-url' : 'vorschaukarte', `${key} weicht vom erwarteten Wert ab.`);
    }

    const articleAuthors = metaContents(head, 'property', 'article:author');
    if (expectedOgType === 'article') {
      if (articleAuthors.length !== 1)
        add('fehler', 'vorschaukarte', `article:author: ${articleAuthors.length}× (erwartet: genau 1).`);
      else if (
        options.expectedArticleAuthor !== undefined &&
        articleAuthors[0] !== options.expectedArticleAuthor
      )
        add('fehler', 'vorschaukarte', 'article:author weicht vom erwarteten Wert ab.');
    } else if (articleAuthors.length > 0) {
      add(
        'fehler',
        'vorschaukarte',
        `article:author: ${articleAuthors.length}× auf Nicht-Artikel-Seite (erwartet: 0).`
      );
    }

    const expectedOgImages = options.expectedOgImages;
    const ogImageChecks: ReadonlyArray<readonly [string, readonly (string | undefined)[]]> =
      expectedOgImages && expectedOgImages.length > 0
        ? [
            ['og:image', expectedOgImages.map((image) => image.url)],
            ['og:image:alt', expectedOgImages.map((image) => image.alt)],
            ['og:image:width', expectedOgImages.map((image) => image.width.toString())],
            ['og:image:height', expectedOgImages.map((image) => image.height.toString())],
          ]
        : [
            ['og:image', [options.expectedSocialImage]],
            ['og:image:alt', [options.expectedSocialImageAlt]],
            ['og:image:width', [options.expectedSocialImageWidth?.toString()]],
            ['og:image:height', [options.expectedSocialImageHeight?.toString()]],
          ];

    for (const [key, expectedValues] of ogImageChecks) {
      const values = metaContents(head, 'property', key);
      if (values.length !== expectedValues.length) {
        add(
          'fehler',
          'vorschaukarte',
          `${key}: ${values.length}× (erwartet: genau ${expectedValues.length}).`
        );
      } else {
        for (let index = 0; index < expectedValues.length; index += 1) {
          const expected = expectedValues[index];
          if (expected !== undefined && values[index] !== expected) {
            const label = expectedValues.length > 1 ? `${key}[${index}]` : key;
            add('fehler', 'vorschaukarte', `${label} weicht vom erwarteten Wert ab.`);
          }
        }
      }
    }

    const ogUrl = metaContent(head, 'property', 'og:url');
    if (ogUrl && canonicals[0] && ogUrl !== canonicals[0])
      add('fehler', 'og-url', `og:url (${ogUrl}) weicht vom Canonical ab.`);

    for (const ogImage of metaContents(head, 'property', 'og:image')) {
      try {
        const parsedImage = new URL(ogImage);
        if (parsedImage.protocol !== 'https:')
          add('fehler', 'og-bild-absolut', `og:image ist nicht HTTPS: ${ogImage}`);
        if (options.basePath && !parsedImage.pathname.startsWith(`${options.basePath}/`))
          add('fehler', 'og-bild-pfad', `og:image liegt außerhalb des Basis-Pfads: ${ogImage}`);
      } catch {
        add('fehler', 'og-bild-absolut', `og:image ist keine gültige absolute Adresse: ${ogImage}`);
      }
    }
  }

  if (linkHrefs(head, 'icon').length === 0) add('fehler', 'icon', 'Kein Favicon-Verweis im Kopfbereich.');

  const robotsValues = metaContents(head, 'name', 'robots');
  if (robotsValues.length !== 1)
    add('fehler', 'crawler-anzahl', `${robotsValues.length}× robots-Anweisung (erwartet: genau 1).`);
  const robots = robotsValues[0] ?? '';
  const directives = robots.split(',').map((directive) => directive.trim().toLocaleLowerCase('en-US'));
  if (options.indexable && !directives.includes('index'))
    add('fehler', 'crawler', `Indexierbare Seite enthält keine index-Anweisung (robots="${robots}").`);
  if (options.indexable && directives.includes('noindex'))
    add('fehler', 'crawler', 'Seite steht auf noindex, ist aber als indexierbar geführt.');
  if (!options.indexable && !directives.includes('noindex'))
    add('fehler', 'crawler', `Seite soll nicht indexiert werden, Anweisung lautet "${robots}".`);
  if (!options.indexable && directives.includes('index'))
    add('fehler', 'crawler', 'Nicht indexierbare Seite enthält zusätzlich die index-Anweisung.');

  const dom = new JSDOM(html);
  try {
    const imagesWithoutAlt = [...dom.window.document.querySelectorAll('img:not([alt])')];
    if (imagesWithoutAlt.length > 0)
      add('fehler', 'bild-alternativtext', `${imagesWithoutAlt.length} Bild(er) ohne alt-Attribut.`);
  } finally {
    dom.window.close();
  }

  return findings;
}

function normalizeJsonLdId(rawId: string): string {
  const trimmed = rawId.trim();
  try {
    return new URL(trimmed).href;
  } catch {
    return trimmed;
  }
}

function normalizedJsonLdTypeSignature(record: Record<string, unknown>): string {
  const raw = record['@type'];
  const types = (Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [])
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  return [...new Set(types)].sort().join('|');
}

function isJsonLdReferenceStub(record: Record<string, unknown>): boolean {
  const keys = Object.keys(record);
  return keys.length === 1 && keys[0] === '@id';
}

function isInternalJsonLdId(rawId: string, origin: string): boolean {
  const trimmed = rawId.trim();
  if (trimmed.startsWith('#') || trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.origin === origin.replace(/\/+$/, '');
  } catch {
    return false;
  }
}

/**
 * Prüft JSON-LD gegen das Inventar und die auf der Seite sichtbare Darstellung.
 * Gültiges JSON allein reicht nicht: H1, Beschreibung, Brotkrumen und Fragen
 * müssen dieselben Texte und Ziele wie die sichtbare Seite beschreiben.
 */
export function checkStructuredData(
  file: string,
  html: string,
  options: {
    origin: string;
    basePath: string;
    expectedTypes?: readonly string[];
    expectedCanonical?: string;
    expectedH1?: string;
    expectedDescription?: string;
    expectedDateModified?: string;
    forbidDateModified?: boolean;
    expectedDatasetUrls?: readonly string[];
    forbidDataCatalog?: boolean;
    expectedItemListCount?: number;
    expectedSoftwareHelpUrls?: readonly string[];
    expectedPotentialActionUrlTemplate?: string;
    forbidPotentialAction?: boolean;
    expectedPrimaryImageUrl?: string;
  }
): Finding[] {
  const findings: Finding[] = [];
  const add = (severity: Severity, rule: string, message: string) =>
    findings.push({ severity, file, rule, message });
  const blocks = [
    ...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi),
  ];
  if (blocks.length === 0) {
    add('fehler', 'strukturierte-daten', 'Keine strukturierte Beschreibung im Dokument.');
    return findings;
  }

  const nodes: Array<Record<string, unknown>> = [];
  for (const [index, block] of blocks.entries()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(block[1]!);
    } catch (error) {
      add('fehler', 'json-ld', `Block ${index + 1} ist kein gültiges JSON: ${String(error)}`);
      continue;
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      add('fehler', 'json-ld', `Block ${index + 1} ist kein JSON-LD-Graph-Objekt.`);
      continue;
    }
    const graphObject = parsed as { '@context'?: unknown; '@graph'?: unknown };
    if (graphObject['@context'] !== 'https://schema.org')
      add('fehler', 'json-ld-kontext', `Block ${index + 1} hat keinen schema.org-@context.`);
    if (!Array.isArray(graphObject['@graph']) || graphObject['@graph'].length === 0) {
      add('fehler', 'json-ld', `Block ${index + 1} hat keinen @graph.`);
      continue;
    }
    for (const node of graphObject['@graph']) {
      if (!node || typeof node !== 'object' || Array.isArray(node)) {
        add('fehler', 'json-ld', `Nicht-objektförmiger Knoten in Block ${index + 1}.`);
        continue;
      }
      nodes.push(node as Record<string, unknown>);
    }
  }

  const nodeTypes = nodes.map((node) => {
    const value = node['@type'];
    return Array.isArray(value)
      ? value.map((entry) => (typeof entry === 'string' ? entry : ''))
      : typeof value === 'string'
        ? [value]
        : [];
  });
  const sharedSiteTypes = new Set(['WebSite', 'Organization', 'Person']);
  const actualPageTypes = new Set(nodeTypes.flat().filter((type) => !sharedSiteTypes.has(type)));
  const normalizedOrigin = options.origin.replace(/\/+$/, '');
  const normalizedBase = options.basePath.replace(/\/+$/, '');
  const sharedSiteNodeIds = new Set([
    normalizeJsonLdId(`${normalizedOrigin}${normalizedBase}/#website`),
    normalizeJsonLdId(`${normalizedOrigin}${normalizedBase}/#organization`),
    normalizeJsonLdId(`${normalizedOrigin}${normalizedBase}/#author`),
    normalizeJsonLdId(`${normalizedOrigin}${normalizedBase}/#datacatalog`),
  ]);

  // Prüft @id-Eindeutigkeit, Typkonsistenz und Auflösung interner Verweise im Seitengraphen.
  const topLevelIds = new Set<string>();
  const declaredNodeTypes = new Map<string, string>();
  const internalReferences = new Set<string>();
  const reportedTypeConflicts = new Set<string>();

  for (const node of nodes) {
    const rawId = node['@id'];
    if (typeof rawId === 'string' && rawId.trim().length > 0 && !isJsonLdReferenceStub(node)) {
      const normalizedId = normalizeJsonLdId(rawId);
      if (topLevelIds.has(normalizedId)) {
        add(
          'fehler',
          'json-ld-id-doppelt',
          `Doppelter Top-Level-Knoten mit @id "${normalizedId}" auf derselben Seite.`
        );
      } else {
        topLevelIds.add(normalizedId);
      }
    }
  }

  const walkGraphIds = (item: unknown): void => {
    if (Array.isArray(item)) {
      for (const entry of item) walkGraphIds(entry);
      return;
    }
    if (!item || typeof item !== 'object') return;
    const record = item as Record<string, unknown>;
    const rawId = record['@id'];
    if (typeof rawId === 'string' && rawId.trim().length > 0) {
      const normalizedId = normalizeJsonLdId(rawId);
      if (isJsonLdReferenceStub(record)) {
        if (isInternalJsonLdId(rawId, options.origin)) {
          internalReferences.add(normalizedId);
        }
        return;
      }
      const typeSignature = normalizedJsonLdTypeSignature(record);
      const existingTypeSignature = declaredNodeTypes.get(normalizedId);
      if (existingTypeSignature === undefined) {
        declaredNodeTypes.set(normalizedId, typeSignature);
      } else if (existingTypeSignature !== typeSignature) {
        const conflictKey = `${normalizedId}\0${existingTypeSignature}\0${typeSignature}`;
        if (!reportedTypeConflicts.has(conflictKey)) {
          reportedTypeConflicts.add(conflictKey);
          add(
            'fehler',
            'json-ld-id-typ-konflikt',
            `@id "${normalizedId}" wird auf derselben Seite mit widersprüchlichen @type-Werten deklariert ("${existingTypeSignature || 'ohne @type'}" vs. "${typeSignature || 'ohne @type'}").`
          );
        }
      }
    }
    for (const [key, value] of Object.entries(record)) {
      if (key === '@id' || key === '@type') continue;
      walkGraphIds(value);
    }
  };
  for (const node of nodes) {
    walkGraphIds(node);
  }
  for (const refId of internalReferences) {
    if (!declaredNodeTypes.has(refId) && !sharedSiteNodeIds.has(refId)) {
      add(
        'fehler',
        'json-ld-id-referenz',
        `Interner @id-Verweis "${refId}" zeigt auf keinen deklarierten Knoten im Seitengraphen oder gemeinsamen Site-Knoten.`
      );
    }
  }
  const citationAllowedUrls = new Set(Object.values(NORM_CATALOG).map((entry) => new URL(entry.url).href));
  const licenseAllowedOrigins = new Set([options.origin, ...LICENSE_ALLOWED_ORIGINS]);
  const nodeTypesOf = (record: Record<string, unknown>): string[] => {
    const raw = record['@type'];
    return Array.isArray(raw)
      ? raw.map((entry) => (typeof entry === 'string' ? entry : ''))
      : typeof raw === 'string'
        ? [raw]
        : [];
  };
  const isLicenseAllowed = (parentTypes: readonly string[], propKey: string): boolean =>
    propKey === 'license' && (parentTypes.includes('DataCatalog') || parentTypes.includes('Dataset'));
  for (const [index, types] of nodeTypes.entries()) {
    if (types.length === 0) add('fehler', 'json-ld', `Knoten ${index + 1} ohne @type.`);

    if (
      (types.includes('Organization') || types.includes('BreadcrumbList') || types.includes('Person')) &&
      'inLanguage' in nodes[index]! &&
      nodes[index]!['inLanguage'] !== undefined
    ) {
      const invalidType = types.includes('Organization')
        ? 'Organization'
        : types.includes('BreadcrumbList')
          ? 'BreadcrumbList'
          : 'Person';
      add(
        'fehler',
        'json-ld-inlanguage-ungueltig',
        `${invalidType} darf kein inLanguage tragen (Schema.org beschränkt inLanguage auf CreativeWork).`
      );
    }

    for (const [key, value] of Object.entries(nodes[index]!)) {
      // sameAs nennt fremde Profile (GitHub, Reddit, Pinterest). Das sind
      // Identitäten, keine Seiten, die diese Auslieferung beansprucht.
      // Sie werden explizit auf Format, Eindeutigkeit und zulässige Hosts
      // geprüft. TechArticle.citation darf ausschließlich exakte kuratierte
      // Norm-URLs aus NORM_CATALOG (oder die eigene Origin) tragen; jede andere
      // URL bleibt an die eigene Origin gebunden.
      if (key === 'sameAs' && types.includes('Organization')) {
        if (!Array.isArray(value) || value.length === 0) {
          add(
            'fehler',
            'json-ld-sameas',
            'Organization.sameAs muss ein nicht-leeres Array aus HTTPS-URLs sein.'
          );
          continue;
        }
        const seen = new Set<string>();
        let originHostname = '';
        try {
          originHostname = new URL(options.origin).hostname.toLowerCase();
        } catch {
          // Ungültige options.origin bleibt leer; SITE_HOST wird weiterhin geprüft.
        }
        const matchesHost = (hostname: string, target: string): boolean => {
          const normalizedTarget = target.toLowerCase();
          return hostname === normalizedTarget || hostname.endsWith(`.${normalizedTarget}`);
        };
        for (const [entryIndex, entry] of value.entries()) {
          if (typeof entry !== 'string' || entry.trim().length === 0 || entry !== entry.trim()) {
            add(
              'fehler',
              'json-ld-sameas',
              `Organization.sameAs[${entryIndex}] muss eine getrimmte, nicht-leere URL-Zeichenkette sein.`
            );
            continue;
          }
          let parsed: URL;
          try {
            parsed = new URL(entry);
          } catch {
            add(
              'fehler',
              'json-ld-sameas',
              `Organization.sameAs[${entryIndex}] ist keine gültige URL: ${entry}`
            );
            continue;
          }
          if (parsed.protocol !== 'https:') {
            add(
              'fehler',
              'json-ld-sameas',
              `Organization.sameAs[${entryIndex}] muss HTTPS verwenden: ${entry}`
            );
            continue;
          }
          const normalizedHref = parsed.href;
          if (seen.has(normalizedHref)) {
            add('fehler', 'json-ld-sameas', `Organization.sameAs enthält eine doppelte URL: ${entry}`);
            continue;
          }
          seen.add(normalizedHref);

          const hostname = parsed.hostname.toLowerCase();
          if (
            parsed.origin === options.origin ||
            (originHostname !== '' && matchesHost(hostname, originHostname)) ||
            matchesHost(hostname, SITE_HOST)
          ) {
            add(
              'fehler',
              'json-ld-sameas',
              `Organization.sameAs darf nicht auf die eigene Domain zeigen: ${entry}`
            );
            continue;
          }
          if (DEPRECATED_SITE_HOSTS.some((host) => matchesHost(hostname, host))) {
            add(
              'fehler',
              'json-ld-sameas',
              `Organization.sameAs darf nicht auf die veraltete Domain zeigen: ${entry}`
            );
          }
        }
        continue;
      }
      const allowNormCitations = key === 'citation' && types.includes('TechArticle');
      const visit = (item: unknown, allowLicenseOrigin: boolean): void => {
        if (typeof item === 'string' && /^https?:\/\//i.test(item)) {
          try {
            const parsed = new URL(item);
            const origin = parsed.origin;
            const allowed = allowNormCitations
              ? origin === options.origin || citationAllowedUrls.has(parsed.href)
              : allowLicenseOrigin
                ? licenseAllowedOrigins.has(origin)
                : origin === options.origin;
            if (!allowed) add('fehler', 'json-ld-adresse', `${types[0] ?? 'Knoten'}: fremde Adresse ${item}`);
          } catch {
            add('fehler', 'json-ld-adresse', `${types[0] ?? 'Knoten'}: ungültige Adresse ${item}`);
          }
        } else if (Array.isArray(item)) {
          item.forEach((entry) => visit(entry, allowLicenseOrigin));
        } else if (item && typeof item === 'object') {
          const record = item as Record<string, unknown>;
          const nestedTypes = nodeTypesOf(record);
          for (const [nestedKey, nestedValue] of Object.entries(record)) {
            visit(nestedValue, isLicenseAllowed(nestedTypes, nestedKey));
          }
        }
      };
      visit(value, isLicenseAllowed(types, key));
    }
  }

  if (options.expectedTypes) {
    for (const type of options.expectedTypes) {
      const count = nodeTypes.filter((types) => types.includes(type)).length;
      if (count !== 1)
        add('fehler', 'json-ld-inventar', `${type}: ${count} Knoten (im Inventar erwartet: genau 1).`);
    }
    for (const type of actualPageTypes) {
      if (!options.expectedTypes.includes(type))
        add(
          'fehler',
          'json-ld-inventar',
          `${type} ist im Markup vorhanden, aber im Inventar nicht angekündigt.`
        );
    }
  }

  if (options.forbidDateModified) {
    for (const node of nodes) {
      if (node['dateModified'] !== undefined) {
        add(
          'fehler',
          'json-ld-date-modified-verboten',
          `${typeof node['@type'] === 'string' ? node['@type'] : 'Knoten'} darf auf dieser Route kein dateModified tragen.`
        );
      }
    }
  }

  const extractImageUrls = (value: unknown): string[] => {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed.length > 0 ? [trimmed] : [];
    }
    if (Array.isArray(value)) {
      return value.flatMap((entry) => extractImageUrls(entry));
    }
    if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>;
      const url = typeof record['url'] === 'string' ? record['url'].trim() : '';
      const contentUrl = typeof record['contentUrl'] === 'string' ? record['contentUrl'].trim() : '';
      if (url && contentUrl && url !== contentUrl) {
        return [url, contentUrl];
      }
      return url ? [url] : contentUrl ? [contentUrl] : [];
    }
    return [];
  };

  const webPages = nodes.filter((node) => {
    const type = node['@type'];
    return type === 'WebPage' || type === 'CollectionPage';
  });
  for (const node of webPages) {
    if (!node['isPartOf'])
      add('hinweis', 'json-ld-verweis', 'WebPage ohne isPartOf-Verweis auf die Website.');
    if (options.expectedCanonical && node['url'] !== options.expectedCanonical)
      add(
        'fehler',
        'json-ld-url',
        `WebPage-URL ${typeof node['url'] === 'string' ? node['url'] : ''} weicht vom Canonical ab.`
      );
    if (options.expectedH1 && node['name'] !== options.expectedH1)
      add(
        'fehler',
        'json-ld-h1',
        `WebPage.name stimmt nicht mit der sichtbaren H1 "${options.expectedH1}" überein.`
      );
    if (options.expectedDescription && node['description'] !== options.expectedDescription)
      add('fehler', 'json-ld-beschreibung', 'WebPage.description weicht von der Inventar-Beschreibung ab.');
    if (options.expectedDateModified) {
      const actual = node['dateModified'];
      if (
        typeof actual !== 'string' ||
        !isNormalizedContentRevision(actual) ||
        actual !== options.expectedDateModified
      ) {
        add(
          'fehler',
          'json-ld-date-modified',
          `WebPage.dateModified ist "${typeof actual === 'string' ? actual : ''}" (erwartet: "${options.expectedDateModified}").`
        );
      }
    }
    if (options.expectedPrimaryImageUrl) {
      const imageUrls = extractImageUrls(node['image']);
      if (imageUrls.length === 0 || imageUrls[0] !== options.expectedPrimaryImageUrl) {
        add(
          'fehler',
          'json-ld-bild',
          `WebPage.image beginnt mit "${imageUrls[0] ?? ''}" (erwartet: "${options.expectedPrimaryImageUrl}").`
        );
      }
    }
  }

  if (options.expectedItemListCount !== undefined) {
    const itemLists = nodes.filter((node) => node['@type'] === 'ItemList');
    if (itemLists.length === 0) {
      add(
        'fehler',
        'json-ld-itemlist-anzahl',
        `Kein ItemList-Knoten im JSON-LD gefunden (erwartet: ${options.expectedItemListCount} Einträge).`
      );
    }
    for (const node of itemLists) {
      const numberOfItems = node['numberOfItems'];
      const elements = Array.isArray(node['itemListElement']) ? node['itemListElement'] : [];
      if (
        numberOfItems !== options.expectedItemListCount ||
        elements.length !== options.expectedItemListCount
      ) {
        add(
          'fehler',
          'json-ld-itemlist-anzahl',
          `ItemList nennt numberOfItems=${String(numberOfItems)} und ${elements.length} Einträge (erwartet: ${options.expectedItemListCount}).`
        );
      }
    }
  }

  const hasNonEmptyString = (val: unknown): val is string => typeof val === 'string' && val.trim().length > 0;
  const hasNonEmptyList = (val: unknown): boolean =>
    Array.isArray(val) &&
    val.length > 0 &&
    val.every((item) =>
      typeof item === 'string'
        ? item.trim().length > 0
        : Boolean(
            item && typeof item === 'object' && hasNonEmptyString((item as Record<string, unknown>)['name'])
          )
    );

  const organizations = nodes.filter((node) => node['@type'] === 'Organization');
  for (const node of organizations) {
    if (!hasNonEmptyString(node['knowsLanguage']) && !hasNonEmptyList(node['knowsLanguage']))
      add('fehler', 'json-ld-organisation', 'Organization ohne knowsLanguage.');
    if (!hasNonEmptyString(node['description']))
      add('fehler', 'json-ld-organisation', 'Organization ohne description.');
    if (!hasNonEmptyList(node['knowsAbout']))
      add('fehler', 'json-ld-organisation', 'Organization ohne nicht-leeres knowsAbout.');
    if (!hasNonEmptyString(node['areaServed']) && !hasNonEmptyList(node['areaServed']))
      add('fehler', 'json-ld-organisation', 'Organization ohne areaServed.');
    if (!hasNonEmptyString(node['email'])) add('fehler', 'json-ld-organisation', 'Organization ohne email.');
    if (!hasNonEmptyString(node['publishingPrinciples']))
      add('fehler', 'json-ld-organisation', 'Organization ohne publishingPrinciples.');
    if (!hasNonEmptyString(node['correctionsPolicy']))
      add('fehler', 'json-ld-organisation', 'Organization ohne correctionsPolicy.');

    const rawContact = node['contactPoint'];
    const contact =
      rawContact && typeof rawContact === 'object' && !Array.isArray(rawContact)
        ? (rawContact as Record<string, unknown>)
        : undefined;
    if (
      !contact ||
      contact['@type'] !== 'ContactPoint' ||
      !hasNonEmptyString(contact['contactType']) ||
      !hasNonEmptyString(contact['email']) ||
      !hasNonEmptyString(contact['url'])
    ) {
      add(
        'fehler',
        'json-ld-organisation',
        'Organization ohne vollständiges contactPoint (ContactPoint mit contactType, email, url).'
      );
    }

    const rawAddress = node['address'];
    const address =
      rawAddress && typeof rawAddress === 'object' && !Array.isArray(rawAddress)
        ? (rawAddress as Record<string, unknown>)
        : undefined;
    if (
      !address ||
      address['@type'] !== 'PostalAddress' ||
      !hasNonEmptyString(address['postalCode']) ||
      !hasNonEmptyString(address['addressLocality']) ||
      !hasNonEmptyString(address['addressCountry'])
    ) {
      add(
        'fehler',
        'json-ld-organisation',
        'Organization ohne vollständige Ortsebene-Adresse (PostalAddress mit postalCode, addressLocality, addressCountry).'
      );
    } else if ('streetAddress' in address && address['streetAddress'] !== undefined) {
      add(
        'fehler',
        'json-ld-organisation',
        'Organization.address darf keine streetAddress tragen (nur Ortsebene).'
      );
    }
  }

  const persons = nodes.filter((node) => node['@type'] === 'Person');
  for (const node of persons) {
    if (!hasNonEmptyString(node['jobTitle'])) add('fehler', 'json-ld-person', 'Person ohne jobTitle.');
    if (!hasNonEmptyString(node['description'])) add('fehler', 'json-ld-person', 'Person ohne description.');
    if (!hasNonEmptyString(node['knowsLanguage']) && !hasNonEmptyList(node['knowsLanguage']))
      add('fehler', 'json-ld-person', 'Person ohne knowsLanguage.');
    if (!hasNonEmptyList(node['knowsAbout']))
      add('fehler', 'json-ld-person', 'Person ohne nicht-leeres knowsAbout.');
  }

  const dataCatalogs = nodes.filter((node) => node['@type'] === 'DataCatalog');
  if (options.forbidDataCatalog && dataCatalogs.length > 0) {
    add(
      'fehler',
      'json-ld-datacatalog',
      `Unerwarteter DataCatalog-Knoten (${dataCatalogs.length}) auf einer Nicht-Katalog-Route.`
    );
  }
  if (options.expectedDatasetUrls && options.expectedDatasetUrls.length > 0) {
    if (dataCatalogs.length === 0) {
      add('fehler', 'json-ld-datacatalog', 'Kein DataCatalog-Knoten im JSON-LD gefunden.');
    } else if (dataCatalogs.length > 1) {
      add(
        'fehler',
        'json-ld-datacatalog',
        `${dataCatalogs.length} DataCatalog-Knoten im JSON-LD gefunden (erwartet: genau 1).`
      );
    }
  }
  for (const node of dataCatalogs) {
    const isNonEmptyString = (val: unknown): val is string =>
      typeof val === 'string' && val.trim().length > 0;
    const isNonEmptyStringArray = (val: unknown): val is string[] =>
      Array.isArray(val) && val.length > 0 && val.every((item) => isNonEmptyString(item));
    for (const field of ['name', 'description', 'url', 'inLanguage', 'license']) {
      if (!isNonEmptyString(node[field])) {
        add('fehler', 'json-ld-datacatalog', `DataCatalog ohne ${field}.`);
      }
    }
    const catalogId = isNonEmptyString(node['@id']) ? node['@id'] : undefined;
    const catalogDescription = isNonEmptyString(node['description']) ? node['description'] : '';
    const datasets = Array.isArray(node['dataset']) ? node['dataset'] : [];
    if (datasets.length === 0) {
      add('fehler', 'json-ld-datacatalog', 'DataCatalog ohne dataset-Einträge.');
      continue;
    }
    const foundContentUrls = new Set<string>();
    for (const [index, entry] of datasets.entries()) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        add('fehler', 'json-ld-datacatalog', `DataCatalog.dataset[${index}] ist kein Objekt.`);
        continue;
      }
      const dataset = entry as Record<string, unknown>;
      if (dataset['@type'] !== 'Dataset') {
        add('fehler', 'json-ld-datacatalog', `DataCatalog.dataset[${index}] hat nicht @type="Dataset".`);
      }
      for (const field of ['name', 'description', 'url', 'license', 'version']) {
        if (!isNonEmptyString(dataset[field])) {
          add('fehler', 'json-ld-datacatalog', `Dataset[${index}] ohne ${field}.`);
        }
      }
      if (!isNonEmptyStringArray(dataset['variableMeasured'])) {
        add('fehler', 'json-ld-datacatalog', `Dataset[${index}] ohne nicht-leeres variableMeasured.`);
      }
      if (!isNonEmptyString(dataset['measurementTechnique'])) {
        add('fehler', 'json-ld-datacatalog', `Dataset[${index}] ohne measurementTechnique.`);
      }
      if (!isNonEmptyStringArray(dataset['keywords'])) {
        add('fehler', 'json-ld-datacatalog', `Dataset[${index}] ohne nicht-leeres keywords.`);
      }
      const includedIn = dataset['includedInDataCatalog'];
      const includedInId =
        includedIn && typeof includedIn === 'object' && !Array.isArray(includedIn)
          ? (includedIn as Record<string, unknown>)['@id']
          : undefined;
      if (!isNonEmptyString(includedInId) || (catalogId && includedInId !== catalogId)) {
        add('fehler', 'json-ld-datacatalog', `Dataset[${index}] ohne gültiges includedInDataCatalog.`);
      }
      const datasetDateModified = dataset['dateModified'];
      if (typeof datasetDateModified !== 'string' || !isNormalizedContentRevision(datasetDateModified)) {
        add(
          'fehler',
          'json-ld-datacatalog',
          `Dataset[${index}] ohne gültiges dateModified (erwartet YYYY-MM-DD).`
        );
      }
      const rawDistribution = dataset['distribution'];
      const distributions = Array.isArray(rawDistribution)
        ? rawDistribution
        : rawDistribution && typeof rawDistribution === 'object'
          ? [rawDistribution]
          : [];
      if (distributions.length === 0) {
        add('fehler', 'json-ld-datacatalog', `Dataset[${index}] ohne DataDownload-distribution.`);
        continue;
      }
      for (const distEntry of distributions) {
        if (!distEntry || typeof distEntry !== 'object' || Array.isArray(distEntry)) {
          add('fehler', 'json-ld-datacatalog', `Dataset[${index}].distribution ist kein Objekt.`);
          continue;
        }
        const dist = distEntry as Record<string, unknown>;
        if (dist['@type'] !== 'DataDownload') {
          add(
            'fehler',
            'json-ld-datacatalog',
            `Dataset[${index}].distribution hat nicht @type="DataDownload".`
          );
        }
        if (dist['encodingFormat'] !== 'application/json') {
          add(
            'fehler',
            'json-ld-datacatalog',
            `Dataset[${index}].distribution ohne encodingFormat="application/json".`
          );
        }
        if (!isNonEmptyString(dist['contentUrl'])) {
          add('fehler', 'json-ld-datacatalog', `Dataset[${index}].distribution ohne contentUrl.`);
        } else {
          foundContentUrls.add(dist['contentUrl']);
        }
      }
    }
    if (options.expectedDatasetUrls) {
      for (const expectedUrl of options.expectedDatasetUrls) {
        if (!foundContentUrls.has(expectedUrl)) {
          add(
            'fehler',
            'json-ld-datacatalog',
            `DataCatalog enthält keine DataDownload-Distribution für ${expectedUrl}.`
          );
        }
        const fileName = expectedUrl.split('/').pop();
        if (fileName && catalogDescription !== '' && !catalogDescription.includes(fileName)) {
          add(
            'fehler',
            'json-ld-datacatalog',
            `DataCatalog.description nennt Datensatz "${fileName}" nicht.`
          );
        }
      }
    }
  }

  const applications = nodes.filter((node) => node['@type'] === 'WebApplication');
  for (const node of applications) {
    for (const field of [
      'name',
      'applicationCategory',
      'operatingSystem',
      'url',
      'publisher',
      'author',
      'isPartOf',
      'mainEntityOfPage',
    ]) {
      const value = node[field];
      const missing =
        value === undefined || value === null || (typeof value === 'string' && value.trim().length === 0);
      if (missing) add('fehler', 'json-ld-pflichtfeld', `WebApplication ohne ${field}.`);
    }
    const screenshot = node['screenshot'];
    const hasValidScreenshot =
      (typeof screenshot === 'string' && screenshot.trim().length > 0) ||
      (Array.isArray(screenshot) &&
        screenshot.length > 0 &&
        screenshot.every(
          (item) =>
            item !== null &&
            typeof item === 'object' &&
            !Array.isArray(item) &&
            typeof (item as Record<string, unknown>)['url'] === 'string' &&
            ((item as Record<string, unknown>)['url'] as string).trim().length > 0
        ));
    if (!hasValidScreenshot) add('fehler', 'json-ld-pflichtfeld', 'WebApplication ohne screenshot.');
    if (options.expectedPrimaryImageUrl) {
      const screenshotUrls = extractImageUrls(screenshot);
      if (screenshotUrls.length === 0 || screenshotUrls[0] !== options.expectedPrimaryImageUrl) {
        add(
          'fehler',
          'json-ld-bild',
          `WebApplication.screenshot beginnt mit "${screenshotUrls[0] ?? ''}" (erwartet: "${options.expectedPrimaryImageUrl}").`
        );
      }
    }
    const features = node['featureList'];
    const hasValidFeatureList =
      Array.isArray(features) &&
      features.length > 0 &&
      features.every((item) => typeof item === 'string' && item.trim().length > 0);
    if (!hasValidFeatureList)
      add('fehler', 'json-ld-pflichtfeld', 'WebApplication ohne nicht-leeres featureList.');
    if (typeof node['browserRequirements'] !== 'string' || node['browserRequirements'].trim().length === 0)
      add('fehler', 'json-ld-pflichtfeld', 'WebApplication ohne browserRequirements.');
    if (typeof node['softwareVersion'] !== 'string' || node['softwareVersion'].trim().length === 0)
      add('fehler', 'json-ld-pflichtfeld', 'WebApplication ohne softwareVersion.');
    const rawSoftwareHelp = node['softwareHelp'];
    const softwareHelpList = Array.isArray(rawSoftwareHelp)
      ? rawSoftwareHelp
      : rawSoftwareHelp && typeof rawSoftwareHelp === 'object'
        ? [rawSoftwareHelp]
        : [];
    const hasValidSoftwareHelp =
      softwareHelpList.length > 0 &&
      softwareHelpList.every(
        (entry) =>
          entry !== null &&
          typeof entry === 'object' &&
          !Array.isArray(entry) &&
          (entry as Record<string, unknown>)['@type'] === 'CreativeWork' &&
          typeof (entry as Record<string, unknown>)['name'] === 'string' &&
          ((entry as Record<string, unknown>)['name'] as string).trim().length > 0 &&
          typeof (entry as Record<string, unknown>)['url'] === 'string' &&
          ((entry as Record<string, unknown>)['url'] as string).trim().length > 0
      );
    if (!hasValidSoftwareHelp) {
      add('fehler', 'json-ld-pflichtfeld', 'WebApplication ohne gültiges softwareHelp.');
    } else if (options.expectedSoftwareHelpUrls) {
      const helpUrls = new Set(
        softwareHelpList.map((entry) => (entry as Record<string, unknown>)['url'] as string)
      );
      for (const expectedHelpUrl of options.expectedSoftwareHelpUrls) {
        if (!helpUrls.has(expectedHelpUrl)) {
          add(
            'fehler',
            'json-ld-pflichtfeld',
            `WebApplication.softwareHelp fehlt Verweis auf ${expectedHelpUrl}.`
          );
        }
      }
    }
    if (!node['offers']) add('hinweis', 'json-ld-angebot', 'WebApplication ohne offers (Preisangabe).');
    if (options.expectedDateModified) {
      const actual = node['dateModified'];
      if (
        typeof actual !== 'string' ||
        !isNormalizedContentRevision(actual) ||
        actual !== options.expectedDateModified
      ) {
        add(
          'fehler',
          'json-ld-date-modified',
          `WebApplication.dateModified ist "${typeof actual === 'string' ? actual : ''}" (erwartet: "${options.expectedDateModified}").`
        );
      }
    }
    if (options.expectedCanonical && node['url'] !== options.expectedCanonical)
      add(
        'fehler',
        'json-ld-url',
        `WebApplication-URL ${typeof node['url'] === 'string' ? node['url'] : ''} weicht vom Canonical ab.`
      );
    if (options.expectedH1 && node['name'] !== options.expectedH1)
      add('fehler', 'json-ld-h1', 'WebApplication.name stimmt nicht mit der sichtbaren H1 überein.');
    if (options.expectedDescription && node['description'] !== options.expectedDescription)
      add(
        'fehler',
        'json-ld-beschreibung',
        'WebApplication.description weicht von der Inventar-Beschreibung ab.'
      );
    if (options.forbidPotentialAction && node['potentialAction'] !== undefined) {
      add(
        'fehler',
        'json-ld-potential-action-verboten',
        'Sekundäre WebApplication-Seite darf kein potentialAction ausgeben.'
      );
    }
    if (options.expectedPotentialActionUrlTemplate) {
      const action = node['potentialAction'];
      if (!action || typeof action !== 'object' || Array.isArray(action)) {
        add(
          'fehler',
          'json-ld-potential-action',
          `WebApplication ohne potentialAction (erwartet urlTemplate "${options.expectedPotentialActionUrlTemplate}").`
        );
      } else {
        const actionRecord = action as Record<string, unknown>;
        if (actionRecord['@type'] !== 'UseAction') {
          add(
            'fehler',
            'json-ld-potential-action',
            'WebApplication.potentialAction muss @type="UseAction" tragen.'
          );
        }
        const target = actionRecord['target'];
        if (!target || typeof target !== 'object' || Array.isArray(target)) {
          add(
            'fehler',
            'json-ld-potential-action',
            'WebApplication.potentialAction ohne target (EntryPoint).'
          );
        } else {
          const targetRecord = target as Record<string, unknown>;
          if (targetRecord['@type'] !== 'EntryPoint') {
            add(
              'fehler',
              'json-ld-potential-action',
              'WebApplication.potentialAction.target muss @type="EntryPoint" tragen.'
            );
          }
          if (targetRecord['urlTemplate'] !== options.expectedPotentialActionUrlTemplate) {
            add(
              'fehler',
              'json-ld-potential-action',
              `WebApplication.potentialAction.target.urlTemplate ist "${typeof targetRecord['urlTemplate'] === 'string' ? targetRecord['urlTemplate'] : ''}" (erwartet: "${options.expectedPotentialActionUrlTemplate}").`
            );
          }
          if (targetRecord['httpMethod'] !== 'GET') {
            add(
              'fehler',
              'json-ld-potential-action',
              'WebApplication.potentialAction.target muss httpMethod="GET" tragen.'
            );
          }
          const platforms = targetRecord['actionPlatform'];
          const hasValidPlatforms =
            Array.isArray(platforms) &&
            platforms.length > 0 &&
            platforms.every((item) => typeof item === 'string' && item.trim().length > 0);
          if (!hasValidPlatforms) {
            add(
              'fehler',
              'json-ld-potential-action',
              'WebApplication.potentialAction.target ohne nicht-leeres actionPlatform.'
            );
          }
        }
      }
    }
  }

  const hasPartCreativeWorkTypes = new Set([
    'CreativeWork',
    'WebPage',
    'CollectionPage',
    'FAQPage',
    'TechArticle',
    'Article',
    'HowTo',
    'WebApplication',
    'SoftwareApplication',
    'DataCatalog',
    'Dataset',
  ]);
  const nodesById = new Map<string, Record<string, unknown>>();
  for (const node of nodes) {
    const id = typeof node['@id'] === 'string' ? node['@id'].trim() : '';
    if (id.length > 0 && !nodesById.has(id)) {
      nodesById.set(id, node);
    }
  }
  for (const webPage of webPages) {
    const pageType = webPage['@type'] === 'CollectionPage' ? 'CollectionPage' : 'WebPage';
    const rawHasPart = webPage['hasPart'];
    if (rawHasPart === undefined || rawHasPart === null) continue;
    const hasPartEntries = Array.isArray(rawHasPart) ? rawHasPart : [rawHasPart];
    for (const entry of hasPartEntries) {
      if (typeof entry === 'string') {
        const targetId = entry.trim();
        if (targetId.length === 0) {
          add('fehler', 'json-ld-haspart', `${pageType}.hasPart enthält einen leeren Verweis.`);
          continue;
        }
        const target = nodesById.get(targetId);
        if (!target) {
          add('fehler', 'json-ld-haspart', `${pageType}.hasPart verweist auf unbekannte @id "${targetId}".`);
          continue;
        }
        const targetTypes = nodeTypesOf(target);
        if (!targetTypes.some((type) => hasPartCreativeWorkTypes.has(type))) {
          add(
            'fehler',
            'json-ld-haspart',
            `${pageType}.hasPart verweist auf "${targetId}" mit unzulässigem Typ ${targetTypes.join(', ') || 'unbekannt'} (Schema.org erwartet CreativeWork).`
          );
        }
        continue;
      }
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const record = entry as Record<string, unknown>;
        const rawId = record['@id'];
        const targetId = typeof rawId === 'string' ? rawId.trim() : '';
        if (targetId.length > 0) {
          const target = nodesById.get(targetId);
          if (!target) {
            add(
              'fehler',
              'json-ld-haspart',
              `${pageType}.hasPart verweist auf unbekannte @id "${targetId}".`
            );
            continue;
          }
          const targetTypes = nodeTypesOf(target);
          if (!targetTypes.some((type) => hasPartCreativeWorkTypes.has(type))) {
            add(
              'fehler',
              'json-ld-haspart',
              `${pageType}.hasPart verweist auf "${targetId}" mit unzulässigem Typ ${targetTypes.join(', ') || 'unbekannt'} (Schema.org erwartet CreativeWork).`
            );
          }
          continue;
        }
        const inlineTypes = nodeTypesOf(record);
        if (inlineTypes.length > 0) {
          if (!inlineTypes.some((type) => hasPartCreativeWorkTypes.has(type))) {
            add(
              'fehler',
              'json-ld-haspart',
              `${pageType}.hasPart enthält Inline-Knoten mit unzulässigem Typ ${inlineTypes.join(', ')} (Schema.org erwartet CreativeWork).`
            );
          }
          continue;
        }
      }
      add(
        'fehler',
        'json-ld-haspart',
        `${pageType}.hasPart enthält einen ungültigen Eintrag ohne auflösbare @id.`
      );
    }
  }

  if (webPages.length > 0 && applications.length > 0) {
    const appIds = applications.map((app) =>
      typeof app['@id'] === 'string' && app['@id'].trim().length > 0 ? app['@id'].trim() : undefined
    );
    for (const appId of appIds) {
      if (!appId) {
        add(
          'fehler',
          'json-ld-haspart',
          'WebApplication ohne @id kann nicht über WebPage.hasPart verknüpft werden.'
        );
        continue;
      }
      for (const webPage of webPages) {
        const rawHasPart = webPage['hasPart'];
        const hasPartEntries = Array.isArray(rawHasPart)
          ? rawHasPart
          : rawHasPart && typeof rawHasPart === 'object'
            ? [rawHasPart]
            : [];
        const hasPartIds = new Set(
          hasPartEntries.flatMap((entry) => {
            if (typeof entry === 'string' && entry.trim().length > 0) return [entry.trim()];
            if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
              const id = (entry as Record<string, unknown>)['@id'];
              return typeof id === 'string' && id.trim().length > 0 ? [id.trim()] : [];
            }
            return [];
          })
        );
        if (!hasPartIds.has(appId)) {
          add('fehler', 'json-ld-haspart', `WebPage.hasPart fehlt Verweis auf WebApplication (${appId}).`);
        }
      }
    }
  }

  const techArticles = nodes.filter((node) => node['@type'] === 'TechArticle');
  for (const node of techArticles) {
    for (const field of [
      'headline',
      'description',
      'url',
      'inLanguage',
      'author',
      'publisher',
      'mainEntityOfPage',
    ]) {
      const value = node[field];
      const missing =
        value === undefined || value === null || (typeof value === 'string' && value.trim().length === 0);
      if (missing) add('fehler', 'json-ld-pflichtfeld', `TechArticle ohne ${field}.`);
    }
    const isNonEmptyText = (val: unknown): val is string => typeof val === 'string' && val.trim().length > 0;
    const validateTermSet = (val: unknown, label: string): void => {
      if (!val || typeof val !== 'object' || Array.isArray(val)) {
        add('fehler', 'json-ld-pflichtfeld', `${label} muss ein DefinedTermSet-Objekt sein.`);
        return;
      }
      const record = val as Record<string, unknown>;
      if (
        record['@type'] !== 'DefinedTermSet' ||
        !isNonEmptyText(record['@id']) ||
        !isNonEmptyText(record['name']) ||
        !isNonEmptyText(record['description'])
      ) {
        add(
          'fehler',
          'json-ld-pflichtfeld',
          `${label} benötigt @type="DefinedTermSet", @id, name und description.`
        );
      }
      if (record['isPartOf'] !== undefined) {
        validateTermSet(record['isPartOf'], `${label}.isPartOf`);
      }
    };
    const about = node['about'];
    if (!about || typeof about !== 'object' || Array.isArray(about)) {
      add(
        'fehler',
        'json-ld-pflichtfeld',
        'TechArticle ohne strukturiertes about-Objekt (DefinedTerm oder Thing).'
      );
    } else {
      const aboutRecord = about as Record<string, unknown>;
      const aboutType = aboutRecord['@type'];
      if (
        (aboutType !== 'DefinedTerm' && aboutType !== 'Thing') ||
        !isNonEmptyText(aboutRecord['@id']) ||
        !isNonEmptyText(aboutRecord['name']) ||
        !isNonEmptyText(aboutRecord['description'])
      ) {
        add(
          'fehler',
          'json-ld-pflichtfeld',
          'TechArticle.about benötigt @type ("DefinedTerm" oder "Thing"), @id, name und description.'
        );
      }
      if (aboutRecord['inDefinedTermSet'] !== undefined) {
        validateTermSet(aboutRecord['inDefinedTermSet'], 'TechArticle.about.inDefinedTermSet');
      }
    }
    if (options.expectedDateModified) {
      const actual = node['dateModified'];
      if (
        typeof actual !== 'string' ||
        !isNormalizedContentRevision(actual) ||
        actual !== options.expectedDateModified
      ) {
        add(
          'fehler',
          'json-ld-date-modified',
          `TechArticle.dateModified ist "${typeof actual === 'string' ? actual : ''}" (erwartet: "${options.expectedDateModified}").`
        );
      }
    }
    if (options.expectedCanonical && node['url'] !== options.expectedCanonical)
      add(
        'fehler',
        'json-ld-url',
        `TechArticle-URL ${typeof node['url'] === 'string' ? node['url'] : ''} weicht vom Canonical ab.`
      );
    if (options.expectedH1 && node['headline'] !== options.expectedH1)
      add('fehler', 'json-ld-h1', 'TechArticle.headline stimmt nicht mit der sichtbaren H1 überein.');
    if (options.expectedDescription && node['description'] !== options.expectedDescription)
      add(
        'fehler',
        'json-ld-beschreibung',
        'TechArticle.description weicht von der Inventar-Beschreibung ab.'
      );
    if (options.expectedPrimaryImageUrl) {
      const imageUrls = extractImageUrls(node['image']);
      if (imageUrls.length === 0 || imageUrls[0] !== options.expectedPrimaryImageUrl) {
        add(
          'fehler',
          'json-ld-bild',
          `TechArticle.image beginnt mit "${imageUrls[0] ?? ''}" (erwartet: "${options.expectedPrimaryImageUrl}").`
        );
      }
    }
  }

  const howTos = nodes.filter((node) => node['@type'] === 'HowTo');
  for (const node of howTos) {
    for (const field of ['name', 'description', 'inLanguage']) {
      const value = node[field];
      if (typeof value !== 'string' || value.trim().length === 0)
        add('fehler', 'json-ld-pflichtfeld', `HowTo ohne ${field}.`);
    }
    const author = node['author'];
    const authorMissing =
      author === undefined || author === null || (typeof author === 'string' && author.trim().length === 0);
    if (authorMissing) add('fehler', 'json-ld-pflichtfeld', 'HowTo ohne author.');
    if (options.expectedDateModified) {
      const actual = node['dateModified'];
      if (
        typeof actual !== 'string' ||
        !isNormalizedContentRevision(actual) ||
        actual !== options.expectedDateModified
      ) {
        add(
          'fehler',
          'json-ld-date-modified',
          `HowTo.dateModified ist "${typeof actual === 'string' ? actual : ''}" (erwartet: "${options.expectedDateModified}").`
        );
      }
    }
    const steps = Array.isArray(node['step']) ? (node['step'] as Array<Record<string, unknown>>) : [];
    if (steps.length === 0) {
      add('fehler', 'json-ld-howto', 'HowTo ohne Schritte (step).');
    } else {
      const invalidStep = steps.find(
        (step) =>
          !step ||
          typeof step !== 'object' ||
          step['@type'] !== 'HowToStep' ||
          typeof step['name'] !== 'string' ||
          step['name'].trim().length === 0 ||
          typeof step['text'] !== 'string' ||
          step['text'].trim().length === 0
      );
      if (invalidStep) add('fehler', 'json-ld-howto', 'HowToStep ohne @type="HowToStep", name oder text.');
    }
    if (options.expectedH1 && node['name'] !== options.expectedH1)
      add('fehler', 'json-ld-h1', 'HowTo.name stimmt nicht mit der sichtbaren H1 überein.');
    if (options.expectedDescription && node['description'] !== options.expectedDescription)
      add('fehler', 'json-ld-beschreibung', 'HowTo.description weicht von der Inventar-Beschreibung ab.');
  }

  const dom = new JSDOM(html, { url: options.origin });
  try {
    const visibleBreadcrumbNav = dom.window.document.querySelector('nav[aria-label="Pfad"]');
    const visibleBreadcrumbs = visibleBreadcrumbNav
      ? [...visibleBreadcrumbNav.querySelectorAll('li')].flatMap((listItem) => {
          // Die aktuelle Station ist Text mit `aria-current="page"`. Mobil
          // steht davor noch ein „←"-Verweis zurück zur Elternseite; der ist
          // Bedienhilfe, keine Brotkrume, und darf den Abgleich nicht
          // verschieben. Deshalb zuerst die aktuelle Station, dann der Link.
          const labelElement = listItem.matches('[aria-current="page"]')
            ? listItem
            : (listItem.querySelector('[aria-current="page"]') ?? listItem.querySelector('a'));
          if (!labelElement) return [];
          const name = (labelElement.textContent ?? '').replace(/\s+/g, ' ').trim();
          const rawHref =
            labelElement instanceof dom.window.HTMLAnchorElement ? labelElement.getAttribute('href') : null;
          let item = options.expectedCanonical ?? '';
          if (rawHref) {
            try {
              item = new URL(rawHref, options.origin).href;
            } catch {
              add(
                'fehler',
                'json-ld-brotkrumen-sichtbar',
                `Sichtbarer Breadcrumb-Link ist ungültig: ${rawHref}`
              );
            }
          }
          return [{ name, item }];
        })
      : [];

    const breadcrumbNodes = nodes.filter((node) => node['@type'] === 'BreadcrumbList');
    for (const node of breadcrumbNodes) {
      const items = Array.isArray(node['itemListElement'])
        ? (node['itemListElement'] as Array<Record<string, unknown>>)
        : [];
      if (items.length === 0) {
        add('fehler', 'json-ld-brotkrumen', 'BreadcrumbList ohne Einträge.');
        continue;
      }
      if (!visibleBreadcrumbNav || visibleBreadcrumbs.length === 0) {
        add(
          'fehler',
          'json-ld-brotkrumen-sichtbar',
          'BreadcrumbList ist vorhanden, aber keine sichtbare Brotkrumenspur.'
        );
        continue;
      }
      if (items.length !== visibleBreadcrumbs.length) {
        add(
          'fehler',
          'json-ld-brotkrumen-abgleich',
          'Anzahl der JSON-LD-Brotkrumen weicht von der sichtbaren Spur ab.'
        );
        continue;
      }
      items.forEach((item, index) => {
        const expected = visibleBreadcrumbs[index]!;
        const itemValue = item['item'];
        const rawItemUrl =
          itemValue && typeof itemValue === 'object'
            ? ((itemValue as Record<string, unknown>)['@id'] ?? (itemValue as Record<string, unknown>)['url'])
            : undefined;
        const itemUrl =
          typeof itemValue === 'string' ? itemValue : typeof rawItemUrl === 'string' ? rawItemUrl : '';
        if (item['name'] !== expected.name || itemUrl !== expected.item)
          add(
            'fehler',
            'json-ld-brotkrumen-abgleich',
            `Breadcrumb ${index + 1} stimmt nicht mit der sichtbaren Spur überein.`
          );
      });
    }

    const faqSections = [...dom.window.document.querySelectorAll('section')];
    const faqSection = faqSections.find((section) => {
      const heading = (section.querySelector('h2')?.textContent ?? '').replace(/\s+/g, ' ').trim();
      return heading.startsWith('Häufige Fragen');
    });
    const visibleFaqs = faqSection
      ? [...faqSection.querySelectorAll('details')].map((detail) => ({
          question: (detail.querySelector('summary')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
          answer: (detail.querySelector('p')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
        }))
      : [];
    const faqNodes = nodes.filter((node) => node['@type'] === 'FAQPage');
    for (const node of faqNodes) {
      const questions = Array.isArray(node['mainEntity'])
        ? (node['mainEntity'] as Array<Record<string, unknown>>)
        : [];
      if (questions.length === 0) {
        add('fehler', 'json-ld-faq', 'FAQPage ohne Fragen.');
        continue;
      }
      const incompleteQuestion = questions.find((question) => {
        const answer = (question['acceptedAnswer'] ?? {}) as Record<string, unknown>;
        return !question['name'] || !answer['text'];
      });
      if (incompleteQuestion) add('fehler', 'json-ld-faq', 'Frage ohne Text oder ohne Antwort.');
      if (questions.length !== visibleFaqs.length) {
        add(
          'fehler',
          'json-ld-faq-abgleich',
          'Anzahl der JSON-LD-Fragen weicht vom sichtbaren FAQ-Akkordeon ab.'
        );
        continue;
      }
      questions.forEach((question, index) => {
        const answer = (question['acceptedAnswer'] ?? {}) as Record<string, unknown>;
        const visible = visibleFaqs[index]!;
        if (
          question['name'] &&
          answer['text'] &&
          (question['name'] !== visible.question || answer['text'] !== visible.answer)
        ) {
          add(
            'fehler',
            'json-ld-faq-abgleich',
            `FAQ ${index + 1} weicht von Frage oder Antwort im sichtbaren Akkordeon ab.`
          );
        }
      });
    }

    const expectedPageUrl = options.expectedCanonical ? new URL(options.expectedCanonical) : undefined;
    const itemListNodes = nodes.filter((node) => node['@type'] === 'ItemList');
    for (const node of itemListNodes) {
      const elements = Array.isArray(node['itemListElement'])
        ? (node['itemListElement'] as Array<Record<string, unknown>>)
        : [];
      for (const listItem of elements) {
        const product = listItem?.['item'];
        if (!product || typeof product !== 'object' || Array.isArray(product)) continue;
        const productRecord = product as Record<string, unknown>;
        if (productRecord['@type'] !== 'Product' || typeof productRecord['@id'] !== 'string') continue;
        let parsed: URL;
        try {
          parsed = new URL(productRecord['@id']);
        } catch {
          continue;
        }
        if (parsed.hash.length <= 1) continue;
        const isSamePage = expectedPageUrl
          ? parsed.origin === expectedPageUrl.origin && parsed.pathname === expectedPageUrl.pathname
          : parsed.origin === options.origin;
        if (!isSamePage) continue;
        const fragmentId = decodeURIComponent(parsed.hash.slice(1));
        if (!dom.window.document.getElementById(fragmentId)) {
          add(
            'fehler',
            'json-ld-itemlist-anker',
            `ItemList-Produkt ${productRecord['@id']} verweist auf fehlenden DOM-Anker #${fragmentId}.`
          );
        }
      }
    }
  } finally {
    dom.window.close();
  }

  return findings;
}

/**
 * Aggregiert alle deklarierten JSON-LD-`@id`-Knoten und ihre normierten
 * `@type`-Mengen über alle exportierten HTML-Seiten und meldet Konflikte, sobald
 * dieselbe `@id` seitenübergreifend mit unterschiedlichen `@type`-Mengen
 * deklariert wird.
 *
 * Gemeinsame Site-Knoten (`WebSite`, `Organization`, `Person`, `DataCatalog`)
 * mit identischem `@type` sowie reine Verweis-Objekte (`{ "@id": "..." }` ohne
 * `@type`) bleiben dabei konfliktfrei.
 */
export function checkStructuredDataGraphConsistency(
  pages: readonly { file: string; html: string }[]
): Finding[] {
  const declarationsById = new Map<string, Map<string, Set<string>>>();

  const walk = (item: unknown, file: string): void => {
    if (Array.isArray(item)) {
      for (const entry of item) walk(entry, file);
      return;
    }
    if (!item || typeof item !== 'object') return;
    const record = item as Record<string, unknown>;
    const rawId = record['@id'];
    if (typeof rawId === 'string' && rawId.trim().length > 0 && !isJsonLdReferenceStub(record)) {
      const normalizedId = normalizeJsonLdId(rawId);
      const typeSignature = normalizedJsonLdTypeSignature(record);
      let byType = declarationsById.get(normalizedId);
      if (!byType) {
        byType = new Map<string, Set<string>>();
        declarationsById.set(normalizedId, byType);
      }
      let files = byType.get(typeSignature);
      if (!files) {
        files = new Set<string>();
        byType.set(typeSignature, files);
      }
      files.add(file);
    }
    for (const [key, value] of Object.entries(record)) {
      if (key === '@id' || key === '@type') continue;
      walk(value, file);
    }
  };

  for (const { file, html } of pages) {
    const blocks = [
      ...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi),
    ];
    for (const block of blocks) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(block[1]!);
      } catch {
        continue;
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      const graph = (parsed as { '@graph'?: unknown })['@graph'];
      if (!Array.isArray(graph)) continue;
      for (const node of graph) {
        walk(node, file);
      }
    }
  }

  const findings: Finding[] = [];
  for (const [id, byType] of declarationsById.entries()) {
    if (byType.size <= 1) continue;
    const sortedEntries = [...byType.entries()].sort(([a], [b]) => a.localeCompare(b));
    const details = sortedEntries
      .map(([typeSig, files]) => `"${typeSig || 'ohne @type'}" (${[...files].sort().join(', ')})`)
      .join(' vs. ');
    const firstFile = [...sortedEntries[0]![1]].sort()[0] ?? '';
    findings.push({
      severity: 'fehler',
      file: firstFile,
      rule: 'json-ld-id-typ-konflikt-global',
      message: `@id "${id}" wird seitenübergreifend mit widersprüchlichen @type-Werten deklariert: ${details}.`,
    });
  }
  return findings;
}

/**
 * Prüft die Sitemap gegen die ausdrücklich deklarierten Ziele und den
 * Indexstatus: noindex-Routen dürfen nicht vorkommen, jedes deklariertes
 * Sitemap-Ziel muss vorhanden sein und eine ausgelieferte Datei besitzen.
 * Indexierbare Alias-Routen dürfen bewusst ohne Sitemap-Eintrag bleiben.
 *
 * Die Adressen in der Sitemap sind absolut und enthalten den Basis-Pfad der
 * Auslieferung; verglichen wird deshalb immer der Pfad OHNE diesen Präfix,
 * damit `indexable`, `sitemapPaths`, `nonIndexable` und `exists` in
 * Export-Schreibweise (`/tools/dach/`) übergeben werden können.
 */
export function checkSitemap(
  file: string,
  sitemapXml: string,
  options: {
    /** Every route whose robots metadata allows indexing (for canonical checks). */
    indexable: string[];
    /** Subset explicitly declared for the sitemap; indexable aliases may be omitted. */
    sitemapPaths: string[];
    nonIndexable: string[];
    basePath: string;
    origin?: string;
    exists: (path: string) => boolean;
    /** Erwartete normierte `<lastmod>`-Daten je kanonischem Pfad (`YYYY-MM-DD`). */
    expectedLastModified?: Record<string, string>;
  }
): Finding[] {
  const findings: Finding[] = [];
  const add = (severity: Severity, rule: string, message: string) =>
    findings.push({ severity, file, rule, message });

  const locs = [...sitemapXml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => unescapeHtml(match[1]!));
  if (locs.length === 0) add('fehler', 'sitemap-leer', 'Die Sitemap enthält keine Adressen.');

  const duplicates = locs.filter((loc, index) => locs.indexOf(loc) !== index);
  if (duplicates.length > 0) add('fehler', 'sitemap-doppelt', `Doppelte Adressen: ${duplicates.join(', ')}`);

  const toPath = (loc: string): string | null => {
    let url: URL;
    try {
      url = new URL(loc);
    } catch {
      add('fehler', 'sitemap-url', `Ungültige Sitemap-Adresse: ${loc}`);
      return null;
    }
    if (!/^https?:$/.test(url.protocol)) {
      add('fehler', 'sitemap-url', `Nicht-HTTP-Adresse in der Sitemap: ${loc}`);
      return null;
    }
    if (options.origin && url.origin !== options.origin)
      add('fehler', 'sitemap-host', `${loc} liegt außerhalb der Site-Origin ${options.origin}.`);

    let path = url.pathname || '/';
    const base = options.basePath.replace(/\/+$/, '');
    if (base) {
      if (path === base || path === `${base}/`) path = '/';
      else if (path.startsWith(`${base}/`)) path = path.slice(base.length) || '/';
      else add('fehler', 'sitemap-basepath', `${loc} liegt nicht unter dem Basis-Pfad ${base}.`);
    }
    return path;
  };

  const paths = locs.map(toPath);
  for (const [index, loc] of locs.entries()) {
    const path = paths[index];
    if (!path) continue;
    if (!options.exists(path)) add('fehler', 'sitemap-ziel', `${loc} hat keine ausgelieferte Datei.`);
    if (options.nonIndexable.includes(path))
      add('fehler', 'sitemap-noindex', `${loc} steht auf noindex, ist aber in der Sitemap.`);

    const knownCanonical = [...options.indexable, ...options.nonIndexable].find(
      (candidate) => candidate.replace(/\/+$/, '') === path.replace(/\/+$/, '')
    );
    if (knownCanonical && knownCanonical !== path)
      add('fehler', 'sitemap-canonical', `${loc} ist nicht kanonisch; erwartet wird ${knownCanonical}.`);
  }

  for (const path of options.sitemapPaths) {
    if (!paths.includes(path))
      add('fehler', 'sitemap-fehlend', `Deklariertes Sitemap-Ziel ${path} fehlt in der Sitemap.`);
  }

  if (options.expectedLastModified) {
    const lastModByPath = new Map<string, string | null>();
    for (const block of sitemapXml.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/g)) {
      const inner = block[1] ?? '';
      const locMatch = /<loc>([^<]*)<\/loc>/.exec(inner);
      if (!locMatch?.[1]) continue;
      const resolvedPath = toPath(unescapeHtml(locMatch[1]));
      if (!resolvedPath) continue;
      const lastModMatch = /<lastmod>([^<]*)<\/lastmod>/.exec(inner);
      lastModByPath.set(resolvedPath, lastModMatch?.[1] ? unescapeHtml(lastModMatch[1].trim()) : null);
    }

    for (const [path, expected] of Object.entries(options.expectedLastModified)) {
      if (!lastModByPath.has(path)) continue;
      const actual = lastModByPath.get(path);
      if (!actual) {
        add('fehler', 'sitemap-lastmod', `Sitemap-Eintrag ${path} hat kein <lastmod>.`);
      } else if (!isNormalizedContentRevision(actual) || actual !== expected) {
        add(
          'fehler',
          'sitemap-lastmod',
          `Sitemap-Eintrag ${path} hat <lastmod>${actual}</lastmod> (erwartet: ${expected}).`
        );
      }
    }
  }

  return findings;
}

/**
 * Prüft, ob eine Inhaltsseite ihren redaktionellen Stand in einem semantischen
 * `<time dateTime="...">`-Element ausgibt.
 */
export function checkContentRevisionTime(file: string, html: string, expectedRevision: string): Finding[] {
  const dom = new JSDOM(html);
  try {
    const timeElements = [...dom.window.document.querySelectorAll('time')];
    const hasMatch = timeElements.some(
      (el) =>
        el.getAttribute('datetime') === expectedRevision && (el.textContent ?? '').trim() === expectedRevision
    );
    if (hasMatch) return [];
    return [
      {
        severity: 'fehler',
        file,
        rule: 'content-revision-time',
        message: `Kein passendes <time dateTime="${expectedRevision}">${expectedRevision}</time> im Export gefunden.`,
      },
    ];
  } finally {
    dom.window.close();
  }
}

/**
 * Prüft, ob `<head>` den alternativen Textverweis auf `llms.txt`
 * (`<link rel="alternate" type="text/plain" href="...">`) trägt.
 */
export function checkLlmsAlternateLink(file: string, html: string, expectedHref: string): Finding[] {
  const headEnd = html.toLowerCase().indexOf('</head>');
  const head = html.slice(0, headEnd === -1 ? html.length : headEnd);
  const matchingLinks = [...head.matchAll(/<link\b[^>]*>/gi)].filter((match) => {
    const tag = match[0];
    const rel = (tagAttribute(tag, 'rel') ?? '').toLocaleLowerCase('en-US').split(/\s+/);
    const type = (tagAttribute(tag, 'type') ?? '').toLocaleLowerCase('en-US').trim();
    const href = tagAttribute(tag, 'href');
    return rel.includes('alternate') && type === 'text/plain' && href === expectedHref;
  });

  if (matchingLinks.length === 1) return [];
  return [
    {
      severity: 'fehler',
      file,
      rule: 'llms-alternate-link',
      message:
        matchingLinks.length === 0
          ? `Alternativer Verweis <link rel="alternate" type="text/plain" href="${expectedHref}"> fehlt im <head>.`
          : `${matchingLinks.length}× <link rel="alternate" type="text/plain" href="${expectedHref}"> (erwartet: genau 1).`,
    },
  ];
}

/**
 * Prüft, ob `<head>` den alternativen JSON-Verweis auf `data/capabilities.json`
 * (`<link rel="alternate" type="application/json" href="...">`) trägt.
 */
export function checkDataAlternateLink(file: string, html: string, expectedHref: string): Finding[] {
  const headEnd = html.toLowerCase().indexOf('</head>');
  const head = html.slice(0, headEnd === -1 ? html.length : headEnd);
  const matchingLinks = [...head.matchAll(/<link\b[^>]*>/gi)].filter((match) => {
    const tag = match[0];
    const rel = (tagAttribute(tag, 'rel') ?? '').toLocaleLowerCase('en-US').split(/\s+/);
    const type = (tagAttribute(tag, 'type') ?? '').toLocaleLowerCase('en-US').trim();
    const href = tagAttribute(tag, 'href');
    return rel.includes('alternate') && type === 'application/json' && href === expectedHref;
  });

  if (matchingLinks.length === 1) return [];
  return [
    {
      severity: 'fehler',
      file,
      rule: 'data-alternate-link',
      message:
        matchingLinks.length === 0
          ? `Alternativer Verweis <link rel="alternate" type="application/json" href="${expectedHref}"> fehlt im <head>.`
          : `${matchingLinks.length}× <link rel="alternate" type="application/json" href="${expectedHref}"> (erwartet: genau 1).`,
    },
  ];
}

/**
 * Prüft, ob `<head>` den alternativen RSS-Verweis (`<link rel="alternate" type="application/rss+xml" href="...">`) trägt.
 */
export function checkRssAlternateLink(file: string, html: string, expectedHref: string): Finding[] {
  const headEnd = html.toLowerCase().indexOf('</head>');
  const head = html.slice(0, headEnd === -1 ? html.length : headEnd);
  const matchingLinks = [...head.matchAll(/<link\b[^>]*>/gi)].filter((match) => {
    const tag = match[0];
    const rel = (tagAttribute(tag, 'rel') ?? '').toLocaleLowerCase('en-US').split(/\s+/);
    const type = (tagAttribute(tag, 'type') ?? '').toLocaleLowerCase('en-US').trim();
    const href = tagAttribute(tag, 'href');
    return rel.includes('alternate') && type === 'application/rss+xml' && href === expectedHref;
  });

  if (matchingLinks.length === 1) return [];
  return [
    {
      severity: 'fehler',
      file,
      rule: 'rss-alternate-link',
      message:
        matchingLinks.length === 0
          ? `Alternativer Verweis <link rel="alternate" type="application/rss+xml" href="${expectedHref}"> fehlt im <head>.`
          : `${matchingLinks.length}× <link rel="alternate" type="application/rss+xml" href="${expectedHref}"> (erwartet: genau 1).`,
    },
  ];
}

/**
 * Prüft, ob `<head>` den alternativen Markdown-Verweis (`<link rel="alternate" type="text/markdown" href="...">`) trägt.
 */
export function checkMarkdownAlternateLink(file: string, html: string, expectedHref: string): Finding[] {
  const headEnd = html.toLowerCase().indexOf('</head>');
  const head = html.slice(0, headEnd === -1 ? html.length : headEnd);
  const matchingLinks = [...head.matchAll(/<link\b[^>]*>/gi)].filter((match) => {
    const tag = match[0];
    const rel = (tagAttribute(tag, 'rel') ?? '').toLocaleLowerCase('en-US').split(/\s+/);
    const type = (tagAttribute(tag, 'type') ?? '').toLocaleLowerCase('en-US').trim();
    const href = tagAttribute(tag, 'href');
    return rel.includes('alternate') && type === 'text/markdown' && href === expectedHref;
  });

  if (matchingLinks.length === 1) return [];
  return [
    {
      severity: 'fehler',
      file,
      rule: 'markdown-alternate-link',
      message:
        matchingLinks.length === 0
          ? `Alternativer Verweis <link rel="alternate" type="text/markdown" href="${expectedHref}"> fehlt im <head>.`
          : `${matchingLinks.length}× <link rel="alternate" type="text/markdown" href="${expectedHref}"> (erwartet: genau 1).`,
    },
  ];
}

/**
 * Prüft ein exportiertes KI-Index-Artefakt (`out/llms.txt` oder `out/llms-full.txt`):
 * byte-identischer Abgleich gegen den Generator sowie Abdeckung aller Sitemap-URLs.
 */
export function checkLlmsArtifact(
  file: string,
  actual: string,
  expected: string,
  requiredUrls: readonly string[]
): Finding[] {
  const findings: Finding[] = [];
  if (Buffer.compare(Buffer.from(actual, 'utf8'), Buffer.from(expected, 'utf8')) !== 0) {
    findings.push({
      severity: 'fehler',
      file,
      rule: 'llms-drift',
      message: `${file} weicht vom deterministischen Generator-Stand ab. Mit "npm run seo:llms" neu erzeugen.`,
    });
  }
  for (const url of requiredUrls) {
    if (!actual.includes(url)) {
      findings.push({
        severity: 'fehler',
        file,
        rule: 'llms-route-fehlt',
        message: `Kanonische Route ${url} fehlt in ${file}.`,
      });
    }
  }
  const nonTrailingUrls = findNonTrailingSlashSiteUrls(actual);
  if (nonTrailingUrls.length > 0) {
    findings.push({
      severity: 'fehler',
      file,
      rule: 'llms-trailing-slash',
      message: `Seiten-URL(s) ohne Trailing Slash in ${file}: ${nonTrailingUrls.join(', ')}`,
    });
  }
  return findings;
}

/**
 * Prüft Favicon, Apple-Touch-Icon, Web-App-Manifest und App-Icons im Export.
 */
export function checkAppIconsAndManifest(options: {
  rootFile: string;
  rootHtml: string;
  manifestFile: string;
  manifestRaw: string | null;
  exportPaths: readonly string[];
  basePath?: string;
}): Finding[] {
  const findings: Finding[] = [];
  const exportSet = new Set(options.exportPaths);
  const base = (options.basePath ?? '').replace(/\/+$/, '');
  const headEnd = options.rootHtml.toLowerCase().indexOf('</head>');
  const head = options.rootHtml.slice(0, headEnd === -1 ? options.rootHtml.length : headEnd);

  const requiredAssets = [
    '/favicon.ico',
    '/icon.svg',
    '/apple-icon.png',
    '/icon-192.png',
    '/icon-512.png',
    '/manifest.webmanifest',
  ];
  for (const asset of requiredAssets) {
    if (!exportSet.has(asset)) {
      findings.push({
        severity: 'fehler',
        file: options.rootFile,
        rule: 'app-icon-asset-fehlt',
        message: `Icon-/Manifest-Datei ${asset} fehlt im Export.`,
      });
    }
  }

  const iconLinks = linkHrefs(head, 'icon');
  if (!iconLinks.some((href) => href.includes('icon.svg'))) {
    findings.push({
      severity: 'fehler',
      file: options.rootFile,
      rule: 'icon-svg-verweis',
      message: 'SVG-Favicon (<link rel="icon" href="...icon.svg">) fehlt im <head>.',
    });
  }
  if (!iconLinks.some((href) => href.includes('favicon.ico'))) {
    findings.push({
      severity: 'fehler',
      file: options.rootFile,
      rule: 'favicon-ico-verweis',
      message: 'ICO-Favicon (<link rel="icon" href="...favicon.ico">) fehlt im <head>.',
    });
  }
  if (linkHrefs(head, 'apple-touch-icon').length === 0) {
    findings.push({
      severity: 'fehler',
      file: options.rootFile,
      rule: 'apple-touch-icon',
      message: 'Apple-Touch-Icon (<link rel="apple-touch-icon">) fehlt im <head>.',
    });
  }
  const manifestLinks = linkHrefs(head, 'manifest');
  if (manifestLinks.length === 0) {
    findings.push({
      severity: 'fehler',
      file: options.rootFile,
      rule: 'manifest-link',
      message: 'Web-App-Manifest-Verweis (<link rel="manifest">) fehlt im <head>.',
    });
  }

  if (options.manifestRaw === null) {
    return findings;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(options.manifestRaw);
  } catch (error) {
    findings.push({
      severity: 'fehler',
      file: options.manifestFile,
      rule: 'manifest-json',
      message: `manifest.webmanifest ist kein gültiges JSON: ${error instanceof Error ? error.message : String(error)}`,
    });
    return findings;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    findings.push({
      severity: 'fehler',
      file: options.manifestFile,
      rule: 'manifest-json',
      message: 'manifest.webmanifest muss ein JSON-Objekt sein.',
    });
    return findings;
  }

  const record = parsed as Record<string, unknown>;
  if (typeof record['start_url'] !== 'string' || !record['start_url'].endsWith('/')) {
    findings.push({
      severity: 'fehler',
      file: options.manifestFile,
      rule: 'manifest-start-url',
      message: `manifest.webmanifest start_url muss auf "/" enden (gefunden: ${JSON.stringify(record['start_url'])}).`,
    });
  }

  const icons = Array.isArray(record['icons']) ? record['icons'] : [];
  if (icons.length === 0) {
    findings.push({
      severity: 'fehler',
      file: options.manifestFile,
      rule: 'manifest-icons',
      message: 'manifest.webmanifest enthält keine icons-Einträge.',
    });
  } else {
    for (const icon of icons) {
      if (!icon || typeof icon !== 'object') continue;
      const src = (icon as Record<string, unknown>)['src'];
      if (typeof src !== 'string') continue;
      const withoutQuery = src.split(/[?#]/)[0] ?? src;
      const normalized =
        base && withoutQuery.startsWith(`${base}/`) ? withoutQuery.slice(base.length) : withoutQuery;
      if (!exportSet.has(normalized)) {
        findings.push({
          severity: 'fehler',
          file: options.manifestFile,
          rule: 'manifest-icon-ziel',
          message: `Manifest-Icon ${src} verweist auf fehlende Export-Datei ${normalized}.`,
        });
      }
    }
  }

  return findings;
}

/**
 * Prüft für `out/llms-full.txt`, dass KI-Intent-Routing und
 * `# Statische Seiten und Werkzeuge` vor dem ersten `CONTENT_PAGES`-Eintrag
 * stehen und die Flaggschiff-Werkzeuge innerhalb der ersten 20 % der Dateigröße
 * beginnen.
 */
export function checkLlmsFullPriorityOrder(
  file: string,
  content: string,
  firstContentMarker: string,
  maxFlagshipStartRatio: number = LLMS_FULL_FLAGSHIP_MAX_START_RATIO
): Finding[] {
  const findings: Finding[] = [];
  const totalBytes = Buffer.byteLength(content, 'utf8');
  const intentIndex = content.indexOf(LLMS_INTENT_ROUTING_HEADING);
  const staticIndex = content.indexOf(LLMS_STATIC_TOOLS_HEADING);
  const firstContentIndex = content.indexOf(firstContentMarker);

  if (intentIndex === -1) {
    findings.push({
      severity: 'fehler',
      file,
      rule: 'llms-full-reihenfolge',
      message: `Intent-Routing-Abschnitt "${LLMS_INTENT_ROUTING_HEADING}" fehlt in ${file}.`,
    });
  }
  if (staticIndex === -1) {
    findings.push({
      severity: 'fehler',
      file,
      rule: 'llms-full-reihenfolge',
      message: `Flaggschiff-Abschnitt "${LLMS_STATIC_TOOLS_HEADING}" fehlt in ${file}.`,
    });
  }
  if (firstContentIndex === -1) {
    findings.push({
      severity: 'fehler',
      file,
      rule: 'llms-full-reihenfolge',
      message: `Erster CONTENT_PAGES-Eintrag (${firstContentMarker}) fehlt in ${file}.`,
    });
  }

  if (intentIndex !== -1 && staticIndex !== -1 && intentIndex >= staticIndex) {
    findings.push({
      severity: 'fehler',
      file,
      rule: 'llms-full-reihenfolge',
      message: `Intent-Routing muss in ${file} vor "${LLMS_STATIC_TOOLS_HEADING}" stehen.`,
    });
  }
  if (staticIndex !== -1 && firstContentIndex !== -1 && staticIndex >= firstContentIndex) {
    findings.push({
      severity: 'fehler',
      file,
      rule: 'llms-full-reihenfolge',
      message: `"${LLMS_STATIC_TOOLS_HEADING}" muss in ${file} vor dem ersten CONTENT_PAGES-Eintrag stehen.`,
    });
  }
  if (staticIndex !== -1 && totalBytes > 0) {
    const staticStartBytes = Buffer.byteLength(content.slice(0, staticIndex), 'utf8');
    const ratio = staticStartBytes / totalBytes;
    if (ratio > maxFlagshipStartRatio) {
      findings.push({
        severity: 'fehler',
        file,
        rule: 'llms-full-flaggschiff-position',
        message: `"${LLMS_STATIC_TOOLS_HEADING}" beginnt erst bei ${(ratio * 100).toFixed(1)} % von ${file} (Limit: ${(maxFlagshipStartRatio * 100).toFixed(0)} %).`,
      });
    }
  }

  return findings;
}

/** Warnschwelle (90 %) für das Byte-Budget themenspezifischer `llms-*.txt`-Pakete. */
export const LLMS_TOPIC_BUNDLE_WARN_RATIO = 0.9;

/**
 * Prüft das Byte-Budget für ein themenspezifisches `llms-*.txt`-Paket
 * (Standard: 250.000 Bytes ≈ < 75.000 deutsche Tokens; Hinweis ab > 90 %).
 */
export function checkLlmsBundleSizeBudget(
  file: string,
  content: string,
  maxBytes: number = LLMS_TOPIC_BUNDLE_MAX_BYTES,
  warnRatio: number = LLMS_TOPIC_BUNDLE_WARN_RATIO
): Finding[] {
  const bytes = Buffer.byteLength(content, 'utf8');
  if (bytes > maxBytes) {
    return [
      {
        severity: 'fehler',
        file,
        rule: 'llms-bundle-groesse',
        message: `${file} umfasst ${bytes} Bytes und überschreitet das Themenpaket-Budget von ${maxBytes} Bytes.`,
      },
    ];
  }
  const warnBytes = Math.floor(maxBytes * warnRatio);
  if (bytes > warnBytes) {
    const percent = ((bytes / maxBytes) * 100).toFixed(1);
    return [
      {
        severity: 'hinweis',
        file,
        rule: 'llms-bundle-groesse-warnung',
        message: `${file} umfasst ${bytes} Bytes (${percent} % des Themenpaket-Budgets von ${maxBytes} Bytes; Warnschwelle ${(warnRatio * 100).toFixed(0)} %).`,
      },
    ];
  }
  return [];
}

/** Seitenarten, deren statische `.md`-Exporte über den Metadaten-Block hinaus strukturierte Abschnitte (`##`/`###`) tragen müssen. */
export const MARKDOWN_NON_STUB_KINDS: readonly PageKind[] = ['start', 'pillar'];

/**
 * Prüft, dass kanonische `start`- und `pillar`-Markdown-Exporte keine bloßen
 * Metadaten-Stubs sind, sondern mindestens eine strukturierte `##`- oder
 * `###`-Abschnittsüberschrift enthalten. Rechtliche Seiten (`rechtliches`)
 * werden bewusst nicht beanstandet.
 */
export function checkMarkdownNonStub(
  file: string,
  markdown: string,
  routePath: string,
  kind: PageKind
): Finding[] {
  if (!MARKDOWN_NON_STUB_KINDS.includes(kind)) return [];
  if (/^(?:##|###)\s+\S/m.test(markdown)) return [];
  return [
    {
      severity: 'fehler',
      file,
      rule: 'markdown-stub',
      message: `Statische Markdown-Datei für ${kind}-Route ${routePath} enthält nur Metadaten ohne strukturierte ##/###-Abschnitte. Inhalte in CONTENT_PAGES oder lib/seo/staticContent/index.ts registrieren.`,
    },
  ];
}

const UNEXPANDED_TEMPLATE_TOKEN_RE = /\{\{[^{}\r\n]+\}\}/g;
const MARKDOWN_TABLE_ROW_RE = /^\s*\|.+\|\s*$/;
const MARKDOWN_TABLE_SEPARATOR_RE = /^\s*\|(?:\s*:?-{3,}:?\s*\|)+\s*$/;
const MARKDOWN_FENCE_RE = /^\s*(?:```|~~~)/;

/**
 * Erkennt unersetzte Template-Platzhalter wie `{{tagesWh}}` in exportierten
 * LLMs- oder Markdown-Dateien. Einfache URL-Parameter-Platzhalter (`{template}`)
 * bleiben unberührt.
 */
export function checkUnexpandedTemplateTokens(file: string, content: string): Finding[] {
  const matches = content.match(UNEXPANDED_TEMPLATE_TOKEN_RE);
  if (!matches || matches.length === 0) return [];
  const uniqueTokens = [...new Set(matches)];
  return [
    {
      severity: 'fehler',
      file,
      rule: 'llms-platzhalter',
      message: `${file} enthält unersetzte Template-Platzhalter: ${uniqueTokens.join(', ')}.`,
    },
  ];
}

/**
 * Erkennt reine Kopfzeilen-Markdown-Tabellen ohne Datenzeilen (Header-Zeile +
 * Trennzeile ohne unmittelbar folgende Datenzeile). Fenced-Codeblöcke werden
 * ignoriert.
 */
export function checkEmptyMarkdownTables(file: string, content: string): Finding[] {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const findings: Finding[] = [];
  let inFence = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (MARKDOWN_FENCE_RE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const nextLine = lines[i + 1];
    if (
      nextLine !== undefined &&
      MARKDOWN_TABLE_ROW_RE.test(line) &&
      !MARKDOWN_TABLE_SEPARATOR_RE.test(line) &&
      MARKDOWN_TABLE_SEPARATOR_RE.test(nextLine)
    ) {
      const dataLine = lines[i + 2];
      const hasDataRow =
        dataLine !== undefined &&
        MARKDOWN_TABLE_ROW_RE.test(dataLine) &&
        !MARKDOWN_TABLE_SEPARATOR_RE.test(dataLine);
      if (!hasDataRow) {
        findings.push({
          severity: 'fehler',
          file,
          rule: 'markdown-tabelle-leer',
          message: `${file} (Zeile ${i + 1}) enthält eine Markdown-Tabelle ohne Datenzeilen: ${line.trim()}`,
        });
      }
      // Trennzeile überspringen, damit sie nicht erneut als Kopfzeile geprüft wird.
      i += 1;
    }
  }

  return findings;
}

/** Alle `<link rel="preload" as="font" href="...">`-Adressen einer HTML-Seite. */
export function fontPreloadHrefs(html: string): string[] {
  return [...html.matchAll(/<link\b[^>]*>/gi)]
    .filter((match) => {
      const tag = match[0];
      const rel = (tagAttribute(tag, 'rel') ?? '').toLocaleLowerCase('en-US').split(/\s+/);
      const asAttr = (tagAttribute(tag, 'as') ?? '').toLocaleLowerCase('en-US').trim();
      return rel.includes('preload') && asAttr === 'font';
    })
    .map((match) => tagAttribute(match[0], 'href'))
    .filter((href): href is string => href !== null);
}

/**
 * Prüft, dass jede gebaute HTML-Seite genau die erwartete Anzahl eindeutiger
 * Schrift-Preloads (Standard: 4 lateinische WOFF2-Schnitte) ohne Duplikate trägt.
 */
export function checkFontPreloads(file: string, html: string, expectedCount: number | null = 4): Finding[] {
  const findings: Finding[] = [];
  const hrefs = fontPreloadHrefs(html);
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const href of hrefs) {
    if (seen.has(href)) duplicates.add(href);
    else seen.add(href);
  }
  if (duplicates.size > 0) {
    findings.push({
      severity: 'fehler',
      file,
      rule: 'font-preload-doppelt',
      message: `Doppelte Schrift-Preloads im HTML: ${[...duplicates].join(', ')}.`,
    });
  }
  if (expectedCount !== null && hrefs.length !== expectedCount) {
    findings.push({
      severity: 'fehler',
      file,
      rule: 'font-preload-anzahl',
      message: `${hrefs.length} Schrift-Preloads gefunden (erwartet: genau ${expectedCount}).`,
    });
  }
  return findings;
}

/**
 * Prüft die exportierten Schriftdateien unter `out/_next/static/media/`:
 * keine Legacy-`.woff`-Dateien und genau die erwartete Anzahl `.woff2`-Subsets.
 */
export function checkFontAssets(
  outDir: string,
  exportPaths: readonly string[],
  expectedWoff2Count = 5
): Finding[] {
  const findings: Finding[] = [];
  const mediaPaths = exportPaths.filter((p) => p.startsWith('/_next/static/media/'));
  const legacyWoff = mediaPaths.filter((p) => p.toLowerCase().endsWith('.woff'));
  if (legacyWoff.length > 0) {
    findings.push({
      severity: 'fehler',
      file: outDir,
      rule: 'font-legacy-woff',
      message: `Legacy-.woff-Dateien im Export gefunden (${legacyWoff.length}): ${legacyWoff.join(', ')}.`,
    });
  }
  const woff2Files = mediaPaths.filter((p) => p.toLowerCase().endsWith('.woff2'));
  if (woff2Files.length !== expectedWoff2Count) {
    findings.push({
      severity: 'fehler',
      file: outDir,
      rule: 'font-woff2-anzahl',
      message: `${woff2Files.length} .woff2-Schriftdateien in _next/static/media/ gefunden (erwartet: genau ${expectedWoff2Count}).`,
    });
  }
  return findings;
}

/** Roh-Redaktionsmarker, die in keiner ausgelieferten HTML-Datei oder Meta-Angabe vorkommen dürfen. */
export const FORBIDDEN_EDITORIAL_MARKERS = ['[Erfahrung]', '[PRÜFEN]'] as const;

const STALE_12V_24V_ONLY_PATTERNS: readonly RegExp[] = [
  /\b12\s*-?\s*V-?\s+(?:und|oder)\s+24\s*-?\s*V(?![^.\n]{0,20}\b48\s*-?\s*V)/gi,
  /\b12\s*V\s*\/\s*24\s*V(?!\s*\/\s*48\s*V)/gi,
  /\b12\s*-?\s*V-?\s+(?:und|oder)\s+230\s*-?\s*V-?Anlage(?:n)?\b(?![^.\n]{0,20}\b(?:24|48)\s*-?\s*V)/gi,
];

const STALE_THREE_TEMPLATE_PATTERNS: readonly RegExp[] = [
  /\b(?:drei|3)\s+(?:Vorlagen|Ausbaustufen|Beispiele|echte\s+Camper-Schaltplan-Beispiele|vollständig\s+verkabelte\s+Camper-Schaltpläne)\b/gi,
];

/**
 * Veraltete Obergrenzen-Aussagen für das alte 70-mm²-/120,4-A-Modell.
 * Bewusst schmal formuliert, damit sachlich korrekte Aussagen über einen
 * einzelnen 70-mm²-Leiter (z. B. „70 mm² (Design-Belastbarkeit 120,4 A)“
 * oder Tabellenzeilen für 70,0 mm²) niemals fehlschlagen.
 */
const STALE_70MM2_CEILING_PATTERNS: readonly RegExp[] = [
  /\b1[,.]5\s*(?:bis|–|-)\s*70(?:[,.]0)?\s*mm²/gi,
  /\b(?:Normreihe|Tabellenreihe|Belastbarkeitsreihe|Reihe|Leitung)\s+(?:bis|endet\s+bei)\s+70(?:[,.]0)?\s*mm²/gi,
  /\b(?:Oberhalb\s+von|Über|Mehr\s+als)\s+70(?:[,.]0)?\s*mm²/gi,
  /(?:^|[\s(])(?:>|&gt;)\s*70(?:[,.]0)?\s*mm²/gi,
  /\b(?:Design-Grenze|Modellgrenze|Modellstufe|Obergrenze)\s*(?:von|ist|\()?\s*70(?:[,.]0)?\s*mm²/gi,
  /\b50\s*[·/,]\s*70(?:[,.]0)?\s*mm²(?!\s*[·/,]\s*95)/gi,
  /\b(?:Oberhalb\s+von|Modellgrenze|Design-Grenze)[^.\n]{0,60}120[,.]4\s*A\b/gi,
  /\b70(?:[,.]0)?\s*mm²\s*(?:oder|\/)\s*120[,.]4\s*A\b/gi,
];

/**
 * Veraltete Anzahl-Angaben für das alte 5-Rechner-Modell (vor dem Ladebooster-Rechner).
 * Bewusst schmal auf den Rechner-Kontext beschränkt, damit legitime Nennungen
 * von „5 Passes“ (Prüfregeln) oder anderen Fünfer-Gruppen niemals fehlschlagen.
 */
const STALE_FIVE_CALCULATOR_PATTERNS: readonly RegExp[] = [
  /\b(?:alle\s+)?(?:fünf|5)\s+(?:eigenständige[n]?\s+)?(?:Elektro-)?Rechner(?:n)?\b/gi,
];

/**
 * Veraltete Solar-Modell-Behauptungen aus der Zeit vor den 5-Regionen-Flachdachkurven
 * (`lib/solarIrradiance.ts`: Mitteleuropa Juni 4,20 kWh/kWp/Tag, Dezember 0,63 kWh/kWp/Tag = 15 %).
 * Bewusst schmal formuliert, damit Temperaturkoeffizienten (−0,35 %/K) oder
 * themenfremde Prozentwerte niemals fehlschlagen.
 */
const STALE_SOLAR_MODEL_PATTERNS: readonly RegExp[] = [
  /\b(?:Winterfaktor|Winterertrag|Winterfall|Winterauslegung|Solarertrag)[^.\n]{0,60}(?:35\s*%|(?<![-−])0[,.]35\b)/gi,
  /(?<![-−])\b(?:35\s*%|0[,.]35)\s+des\s+Sommer(?:werts|ertrags)\b/gi,
  /\bWinter\b[^|\n]{0,40}\|\s*0[,.]35\s*\|/gi,
  /\bWinter\b[^<\n]{0,40}<\/td>\s*<td[^>]*>\s*0[,.]35\s*<\/td>/gi,
  /regionale\s+Einstrahlung\s+(?:ist|sind)\s+nicht\s+modelliert/gi,
  /Keine\s+Standortprognose\s*\([^)\n]*regionale\s+Einstrahlung[^)\n]*\)/gi,
];

/**
 * Erkennt explizite `<N> Hardware-Presets`-Angaben und gleicht sie gegen
 * `HARDWARE_PRESETS.length` ab. Bewusst schmal formuliert, damit andere
 * Zahlen in Ratgebern oder Tabellen keine Fehlalarme auslösen.
 */
const HARDWARE_PRESET_COUNT_PATTERN = /\b(\d+)\s+Hardware-Presets\b/gi;

/**
 * Prüft HTML- oder Markdown-/llms-Artefakte auf veraltete Fähigkeitsangaben,
 * die den kanonischen `SYSTEM_VOLTAGES` (`lib/cableSizing.ts`),
 * `PLANNER_TEMPLATES` (`lib/planner/templateCatalog.ts`),
 * `CALCULATOR_DEEP_LINKS` (`lib/seo/llms.ts`),
 * `SOLAR_REGIONS` (`lib/solarIrradiance.ts`),
 * `HARDWARE_PRESETS` (`components/registry/hardwarePresets.ts`) oder der
 * modellierten Querschnitts-/Stromobergrenze (`MAX_STANDARD_CROSS_SECTION_MM2`)
 * widersprechen.
 */
export function checkCapabilityParity(
  file: string,
  content: string,
  options: {
    checkStaleVoltages?: boolean;
    checkStaleTemplates?: boolean;
    checkStaleAmpacityCeiling?: boolean;
    checkStaleCalculators?: boolean;
    checkStaleSolarModel?: boolean;
    checkStaleHardwarePresets?: boolean;
  } = {}
): Finding[] {
  const {
    checkStaleVoltages = true,
    checkStaleTemplates = true,
    checkStaleAmpacityCeiling = true,
    checkStaleCalculators = true,
    checkStaleSolarModel = true,
    checkStaleHardwarePresets = true,
  } = options;
  const findings: Finding[] = [];

  if (checkStaleVoltages && SYSTEM_VOLTAGES.length > 2) {
    const matched = new Set<string>();
    for (const pattern of STALE_12V_24V_ONLY_PATTERNS) {
      pattern.lastIndex = 0;
      for (const hit of content.matchAll(pattern)) {
        const snippet = hit[0].trim();
        if (!matched.has(snippet.toLowerCase())) {
          matched.add(snippet.toLowerCase());
          findings.push({
            severity: 'fehler',
            file,
            rule: 'capability-voltage-parity',
            message: `Veraltete Spannungsangabe "${snippet}" ohne 48 V gefunden (kanonisch: ${SYSTEM_VOLTAGES.join('/')} V).`,
          });
        }
      }
    }
  }

  if (checkStaleTemplates && PLANNER_TEMPLATES.length !== 3) {
    const matched = new Set<string>();
    for (const pattern of STALE_THREE_TEMPLATE_PATTERNS) {
      pattern.lastIndex = 0;
      for (const hit of content.matchAll(pattern)) {
        const snippet = hit[0].trim();
        if (!matched.has(snippet.toLowerCase())) {
          matched.add(snippet.toLowerCase());
          findings.push({
            severity: 'fehler',
            file,
            rule: 'capability-template-parity',
            message: `Veraltete Vorlagen-Anzahl "${snippet}" gefunden (kanonisch: ${PLANNER_TEMPLATES.length} Vorlagen).`,
          });
        }
      }
    }
  }

  if (checkStaleAmpacityCeiling && MAX_STANDARD_CROSS_SECTION_MM2 > 70) {
    const matched = new Set<string>();
    const canonicalCeiling = `${formatMaxCrossSectionLabel()} / ${formatMaxDesignCurrentLabel()}`;
    for (const pattern of STALE_70MM2_CEILING_PATTERNS) {
      pattern.lastIndex = 0;
      for (const hit of content.matchAll(pattern)) {
        const snippet = hit[0].trim();
        if (!matched.has(snippet.toLowerCase())) {
          matched.add(snippet.toLowerCase());
          findings.push({
            severity: 'fehler',
            file,
            rule: 'capability-ampacity-ceiling-parity',
            message: `Veraltete Querschnitts-/Strom-Obergrenze "${snippet}" gefunden (kanonisch: bis ${canonicalCeiling}).`,
          });
        }
      }
    }
  }

  if (checkStaleCalculators && CALCULATOR_DEEP_LINKS.length > 5) {
    const matched = new Set<string>();
    for (const pattern of STALE_FIVE_CALCULATOR_PATTERNS) {
      pattern.lastIndex = 0;
      for (const hit of content.matchAll(pattern)) {
        const snippet = hit[0].trim();
        if (!matched.has(snippet.toLowerCase())) {
          matched.add(snippet.toLowerCase());
          findings.push({
            severity: 'fehler',
            file,
            rule: 'capability-calculator-parity',
            message: `Veraltete Rechner-Anzahl "${snippet}" gefunden (kanonisch: ${CALCULATOR_DEEP_LINKS.length} Elektro-Rechner).`,
          });
        }
      }
    }
  }

  if (checkStaleSolarModel) {
    const matched = new Set<string>();
    for (const pattern of STALE_SOLAR_MODEL_PATTERNS) {
      pattern.lastIndex = 0;
      for (const hit of content.matchAll(pattern)) {
        const snippet = hit[0].trim();
        if (!matched.has(snippet.toLowerCase())) {
          matched.add(snippet.toLowerCase());
          findings.push({
            severity: 'fehler',
            file,
            rule: 'capability-solar-model-parity',
            message: `Veraltete Solar-Modell-Aussage "${snippet}" gefunden (kanonisch: 5-Regionen-Flachdachkurven, Mitteleuropa Juni 4,20 / Dezember 0,63 kWh/kWp/Tag = 15 %).`,
          });
        }
      }
    }
  }

  if (checkStaleHardwarePresets) {
    const matched = new Set<string>();
    HARDWARE_PRESET_COUNT_PATTERN.lastIndex = 0;
    for (const hit of content.matchAll(HARDWARE_PRESET_COUNT_PATTERN)) {
      const advertisedCount = Number.parseInt(hit[1] ?? '', 10);
      if (advertisedCount === HARDWARE_PRESETS.length) continue;
      const snippet = hit[0].trim();
      if (!matched.has(snippet.toLowerCase())) {
        matched.add(snippet.toLowerCase());
        findings.push({
          severity: 'fehler',
          file,
          rule: 'capability-hardware-presets-parity',
          message: `Veraltete Hardware-Preset-Anzahl "${snippet}" gefunden (kanonisch: ${HARDWARE_PRESETS.length} Hardware-Presets).`,
        });
      }
    }
  }

  return findings;
}

/**
 * Prüft, dass keine rohen Redaktionsmarker (`[Erfahrung]`, `[PRÜFEN]`) im
 * ausgelieferten HTML oder in Meta-Tags landen.
 */
export function checkEditorialMarkers(file: string, html: string): Finding[] {
  const findings: Finding[] = [];
  const lower = html.toLocaleLowerCase('de-DE');
  for (const marker of FORBIDDEN_EDITORIAL_MARKERS) {
    if (lower.includes(marker.toLocaleLowerCase('de-DE'))) {
      findings.push({
        severity: 'fehler',
        file,
        rule: 'redaktionsmarker',
        message: `Roher Redaktionsmarker "${marker}" im ausgelieferten HTML oder in Meta-Tags gefunden.`,
      });
    }
  }
  return findings;
}

/**
 * Prüft, dass jede für diese Route im Manifest (`lib/seo/pins.manifest.json`)
 * definierte Pinterest-Merkkarte im ausgelieferten HTML sowohl als Bild
 * (`<img src="…/pins/<datei>">`) als auch mit ihrer cookiefreien
 * Pinterest-Save-Intent-URL (`<a href="https://www.pinterest.com/pin/create/button/…">`)
 * gerendert wird.
 */
export function checkRenderedPinCards(
  file: string,
  html: string,
  pins: readonly PinCard[],
  basePath = ''
): Finding[] {
  if (pins.length === 0) return [];

  const normalizedBase = basePath.replace(/\/+$/, '');
  const findings: Finding[] = [];
  const dom = new JSDOM(html);
  try {
    const doc = dom.window.document;
    const imgSrcs = new Set(
      [...doc.querySelectorAll('img[src]')].map((img) => img.getAttribute('src') ?? '')
    );
    const linkHrefs = new Set(
      [...doc.querySelectorAll('a[href]')].map((link) => link.getAttribute('href') ?? '')
    );

    for (const pin of pins) {
      const expectedPinSrc = `${normalizedBase}/pins/${pin.filename}`;
      if (!imgSrcs.has(expectedPinSrc)) {
        findings.push({
          severity: 'fehler',
          file,
          rule: 'pin-karte-bild',
          message: `Pin-Karte "${pin.id}" (${expectedPinSrc}) wird nicht als Bild im HTML gerendert.`,
        });
      }

      const expectedSaveUrl = buildPinterestSaveUrl(pin, normalizedBase);
      if (!linkHrefs.has(expectedSaveUrl)) {
        findings.push({
          severity: 'fehler',
          file,
          rule: 'pin-karte-save-link',
          message: `Pinterest-Save-Link für Pin-Karte "${pin.id}" fehlt im HTML.`,
        });
      }
    }
  } finally {
    dom.window.close();
  }

  return findings;
}

/**
 * Prüft alle `sources`-Einträge der Inhaltsseiten auf Nennungen aktiver
 * Normen aus `NORM_CATALOG`, denen die zugehörige `normId` fehlt.
 */
export function checkUnlinkedSourceNorms(
  pages: readonly Pick<SeoPageContent, 'path' | 'sources'>[]
): Finding[] {
  const findings: Finding[] = [];
  for (const page of pages) {
    for (const unlinked of findUnlinkedSourceNorms(page.sources)) {
      findings.push({
        severity: 'fehler',
        file: page.path,
        rule: 'norm-citation-fehlt',
        message: `Quelle "${unlinked.sourceLabel}" nennt katalogisierte Norm "${unlinked.missingNormId}" ohne normId.`,
      });
    }
  }
  return findings;
}
