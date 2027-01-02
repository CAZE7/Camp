import { describe, expect, it } from 'vitest';

import {
  bauteilTabelle,
  hydrateBeispielPage,
  leitungsTabelle,
  vorlagenKennwerte,
  type BeispielVorlageId,
} from '../../components/seo/beispielAusVorlage';
import {
  checkCapabilityParity,
  checkEmptyMarkdownTables,
  checkUnexpandedTemplateTokens,
} from '../../scripts/seo/checks';
import { SYSTEM_VOLTAGES } from '../cableSizing';
import { EBL_MODELS } from '../eblRetrofit';
import { HEATER_CATALOG } from '../heaterCatalog';
import { LADEBOOSTER_DEVICE_CLASS_THRESHOLDS } from '../ladeboosterSizing';
import { PLANNER_TEMPLATES } from '../planner/templateCatalog';
import { siteUrl } from '../site';
import { SOLAR_REGIONS } from '../solarIrradiance';
import { vehicleTemplates } from '../vehicleTemplates';
import { AC_230V_PRODUCT_SCOPE_NOTE } from '../verify/acScope';
import { RULE_IDS, RULE_MATRIX } from '../verify/rules';
import { WATER_RULE_IDS } from '../water/rules';
import { CONTENT_PAGES } from './content';
import { AUSAUS_DOKUMENTATION_CONTENT } from './content/ausbau-dokumentation';
import { KABELQUERSCHNITT_CONTENT } from './content/kabelquerschnitt';
import { UEBER_12V_PLANER_CONTENT } from './content/ueber-12v-planer';
import {
  EXCLUDED_INTERNAL_ROUTE_PREFIXES,
  nonIndexablePages,
  pageByPath,
  PAGES,
  SITEMAP_ROUTES,
  webApplicationForCalculator,
} from './inventory';
import { EINSATZFAELLE, GERAETE, PREISSTAND_LABEL } from './ladeboosterGeraete';
import {
  CALCULATOR_DEEP_LINKS,
  generateLlmsAusbauTxt,
  generateLlmsBeispieleTxt,
  generateLlmsElektrikPraxisTxt,
  generateLlmsElektrikTxt,
  generateLlmsFullTxt,
  generateLlmsToolsTxt,
  generateLlmsTopicBundles,
  generateLlmsTxt,
  generatePageMarkdownFiles,
  LLMS_DATA_DATASETS,
  LLMS_FULL_FLAGSHIP_MAX_START_RATIO,
  LLMS_INTENT_ROUTING_HEADING,
  LLMS_STATIC_TOOLS_HEADING,
  LLMS_TOPIC_BUNDLE_MAX_BYTES,
  LLMS_TOPIC_BUNDLES,
  markdownPathForRoute,
  resolveRichText,
} from './llms';
import { resolveNormCitations } from './normCatalog';
import {
  PLANNER_CAPABILITIES,
  PLANNER_CAPABILITY_INTENT_KEYWORDS,
  PLANNER_CAPABILITY_MANIFEST_FEATURES,
} from './plannerCapabilities';
import { RECHNER_LEISTE } from './rechnerLeiste';
import { flagshipStaticContentFor } from './staticContent';
import { DACH_FAQ, SAFE_MARGIN_ROWS } from './staticContent/dach';
import { HEIZUNG_FAQ, THERMO_CONSTANT_ROWS } from './staticContent/heizung';
import { HOME_TOOLS } from './staticContent/home';
import { STATIC_CONTENT_REVISIONS } from './staticRevisions';
import { TOOL_DEEP_LINKS, toolDeepLinkExampleUrl, toolDeepLinkTemplateUrl } from './toolDeepLinks';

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
    expect(output).toContain(`${PLANNER_TEMPLATES.length} Vorlagen`);
    expect(output).toContain('DIN VDE 0298-4');
    expect(output).toContain('llms-full.txt');
    expect(output).toContain('Wechselrichter, Ladebooster, Dachbelegung');
    expect(output).toContain('Ladebooster-Auslegung');
    expect(LLMS_TOPIC_BUNDLES[0]!.description).toContain(
      `alle ${CALCULATOR_DEEP_LINKS.length} Elektro-Rechner`
    );
    expect(checkCapabilityParity('public/llms.txt', output)).toEqual([]);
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
    for (const bundle of LLMS_TOPIC_BUNDLES) {
      expect(withBase).toContain(siteUrl(bundle.path, '/Camp'));
    }
    expect(withBase).toContain('https://12v-planer.de/Camp/camper-elektrik/kabelquerschnitt/');
    expect(withBase).toContain('https://12v-planer.de/Camp/data/capabilities.json');
  });

  it('verlinkt alle themenspezifischen llms-*.txt-Pakete im Kopfbereich', () => {
    for (const bundle of LLMS_TOPIC_BUNDLES) {
      expect(output).toContain(`[${bundle.label} (${bundle.fileName})](${siteUrl(bundle.path, '')})`);
    }
  });

  it('verlinkt alle maschinenlesbaren JSON-Referenzdatensätze', () => {
    expect(output).toContain('## Maschinenlesbare Datensätze (JSON)');
    expect(output).toContain('https://12v-planer.de/data/capabilities.json');
    expect(output).toContain('https://12v-planer.de/data/cable-sizing-tables.json');
    expect(output).toContain('https://12v-planer.de/data/battery-solar-constants.json');
    expect(output).toContain('https://12v-planer.de/data/heater-catalog.json');
    expect(output).toContain('https://12v-planer.de/data/ladebooster-catalog.json');
    expect(output).toContain('https://12v-planer.de/data/templates.json');
    expect(output).toContain('https://12v-planer.de/data/verification-rules.json');
    expect(output).toContain('https://12v-planer.de/data/hardware-presets.json');
    expect(output).toContain('https://12v-planer.de/data/water-rules.json');
    expect(output).toContain('https://12v-planer.de/data/ebl-retrofit-catalog.json');
  });
});

describe('generateLlmsFullTxt', () => {
  const full = generateLlmsFullTxt('');

  it('erzeugt deterministische, byte-identische Ausgaben', () => {
    expect(generateLlmsFullTxt('')).toBe(full);
  });

  it('stellt Intent-Routing, Deep-Links, Datensätze und Flaggschiff-Werkzeuge in den ersten 20 % vor CONTENT_PAGES', () => {
    const intentIndex = full.indexOf(LLMS_INTENT_ROUTING_HEADING);
    const datasetsIndex = full.indexOf('## Maschinenlesbare Datensätze (JSON)');
    const staticToolsIndex = full.indexOf(LLMS_STATIC_TOOLS_HEADING);
    const contentPaths = new Set(CONTENT_PAGES.map((page) => page.path));
    const firstContentRoute = SITEMAP_ROUTES.find((route) => contentPaths.has(route.path));
    expect(firstContentRoute).toBeDefined();
    const firstContentIndex = full.indexOf(`- **URL:** ${siteUrl(firstContentRoute!.path, '')}`);

    expect(intentIndex).toBeGreaterThan(-1);
    expect(datasetsIndex).toBeGreaterThan(intentIndex);
    expect(staticToolsIndex).toBeGreaterThan(datasetsIndex);
    expect(firstContentIndex).toBeGreaterThan(staticToolsIndex);

    const totalBytes = Buffer.byteLength(full, 'utf8');
    const staticToolsStartBytes = Buffer.byteLength(full.slice(0, staticToolsIndex), 'utf8');
    expect(staticToolsStartBytes / totalBytes).toBeLessThan(LLMS_FULL_FLAGSHIP_MAX_START_RATIO);

    // Alle 8 Werkzeug-Deep-Links und alle Themenpaket-Links stehen im Kopfbereich bzw. Intent-Routing
    for (const spec of TOOL_DEEP_LINKS) {
      expect(full.slice(0, staticToolsIndex)).toContain(toolDeepLinkTemplateUrl(spec, ''));
    }
    for (const bundle of LLMS_TOPIC_BUNDLES) {
      expect(full.slice(0, intentIndex)).toContain(siteUrl(bundle.path, ''));
    }

    const withBase = generateLlmsFullTxt('/Camp');
    for (const bundle of LLMS_TOPIC_BUNDLES) {
      expect(withBase).toContain(siteUrl(bundle.path, '/Camp'));
    }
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
        const expectedPrefix = `- **${source.label}:** ${resolveRichText(source.detail, '')}`;
        const norms = resolveNormCitations(source.normId);
        if (norms.length > 0) {
          const expectedLinks = norms
            .map((norm) => `[${norm.code} (${norm.publisher})](${norm.url})`)
            .join(' · ');
          expect(full, `Norm-Zitate fehlen für ${page.path} (${source.label})`).toContain(
            `${expectedPrefix} — ${expectedLinks}\n`
          );
        } else {
          expect(full, `Quelle ohne normId verändert für ${page.path} (${source.label})`).toContain(
            `${expectedPrefix}\n`
          );
        }
      }
    }

    // Externe Norm-URLs bleiben auch mit Basis-Pfad unverändert (kein /Camp-Präfix)
    const withBase = generateLlmsFullTxt('/Camp');
    const cableNorms = resolveNormCitations(['din-vde-0298-4', 'din-en-1648', 'din-iso-6722']);
    for (const norm of cableNorms) {
      expect(withBase).toContain(`[${norm.code} (${norm.publisher})](${norm.url})`);
      expect(withBase).not.toContain(`/Camp${norm.url}`);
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

  it('exportiert vollständige Inhalte, Normen, Funktionen, Schritte und FAQs der fünf Flaggschiff-Statikseiten', () => {
    // /elektrik-planung/
    expect(full).toContain('### Leitungsquerschnitt über den Spannungsfall');
    expect(full).toContain('### Strombelastbarkeit der Normquerschnitte');
    expect(full).toContain('### Absicherung und Normen');
    expect(full).toContain('**DIN VDE 0298-4:**');
    expect(full).toContain('**DIN VDE 0100-430:**');
    expect(full).toContain('**DIN VDE 0100-520:**');
    expect(full).toContain('**DIN VDE 0100-721:**');
    expect(full).toContain('**ISO 13297:2020 Clause 12.1 / ABYC E-11:**');
    expect(full).toContain('#### Wie hoch darf der Spannungsabfall in einem 12-V-Kreis sein?');
    expect(full).toContain('#### Wo muss die Sicherung in der 12-V-Anlage sitzen?');

    // /planer/
    expect(full).toContain('### Camper-Schaltplan online zeichnen — so funktioniert der 12V-Planer');
    expect(full).toContain('### 12 V und 230 V im Plan: Unterlagen für den Prüfer');
    expect(full).toContain('### Was der Planer berechnet und zeichnet');
    expect(full).toContain(
      'Ladebooster statt Trennrelais: geregelte Ladung der Bordbatterie während der Fahrt'
    );
    expect(full).toContain('#### Gibt es ein kostenloses Programm für den Camper-Schaltplan?');
    expect(full).toContain('#### Bleibt mein Schaltplan privat, und was kostet der Planer?');

    // /guides/ausbau-fahrplan/
    expect(full).toContain('### 1. Planung');
    expect(full).toContain('### 4. Elektrik-Vorbereitung');
    expect(full).toContain('### 9. Küche & Kühlschrank');
    expect(full).toContain('#### Vergleich: Dämmstoffe');

    // /guides/camper-ausbauguide/
    expect(full).toContain('### Worum es in diesem Guide geht');
    expect(full).toContain('### 1. Bauablauf und Reihenfolge');
    expect(full).toContain('### 5. Elektrik');
    expect(full).toContain('### 8. Zulassung & Sicherheit');
    expect(full).toContain('https://12v-planer.de/camper-elektrik/kabelquerschnitt/');

    // /guides/holzausbau/
    expect(full).toContain('### 01 Trennwand entfernen, Rost behandeln');
    expect(full).toContain('### 06 Wandverkleidung und Möbelbau');

    // Basis-Pfad wird auch in Flaggschiff-Links aufgelöst
    const withBase = generateLlmsFullTxt('/Camp');
    expect(withBase).toContain('https://12v-planer.de/Camp/camper-elektrik/sicherungen/');
    expect(withBase).toContain('https://12v-planer.de/Camp/guides/ausbau-fahrplan/');
  });

  it('exportiert vollständige Abschnitte, Tabellen, 12 Fahrzeuge, 6 Heizgeräte und 10 FAQs für /tools/dach/ und /tools/heizung/', () => {
    // /tools/dach/
    expect(full).toContain('### Methodik der Dachplanung: Safe Zone, Belegung und Solarleistung');
    expect(full).toContain('### Safe-Zone-Randabstände (SAFE_MARGINS)');
    expect(full).toContain('### Fahrzeug-Dachmaße im Überblick');
    expect(SAFE_MARGIN_ROWS).toHaveLength(4);
    for (const row of SAFE_MARGIN_ROWS) {
      expect(full).toContain(`| ${row.edge} | ${row.marginCm} cm |`);
    }
    expect(vehicleTemplates).toHaveLength(12);
    for (const vehicle of vehicleTemplates) {
      expect(full).toContain(`| ${vehicle.brand} ${vehicle.model} | ${vehicle.version} |`);
    }
    expect(DACH_FAQ).toHaveLength(5);
    for (const entry of DACH_FAQ) {
      expect(full).toContain(`#### ${entry.question}`);
    }

    // /tools/heizung/
    expect(full).toContain('### Thermodynamische Berechnungsgrundlage und Modellannahmen');
    expect(full).toContain('### Heizgeräte-Vergleich: Leistungsbereiche aller sechs Katalogmodelle');
    expect(full).toContain('Q_total = (Q_trans + Q_luft) · Zuschlag');
    expect(THERMO_CONSTANT_ROWS).toHaveLength(8);
    for (const row of THERMO_CONSTANT_ROWS) {
      expect(full).toContain(`| ${row.symbol} | ${row.value} |`);
    }
    expect(HEATER_CATALOG).toHaveLength(6);
    for (const heater of HEATER_CATALOG) {
      expect(full).toContain(
        `| ${heater.name} | ${heater.type} | ${heater.minPower} W | ${heater.maxPower} W |`
      );
    }
    expect(HEIZUNG_FAQ).toHaveLength(5);
    for (const entry of HEIZUNG_FAQ) {
      expect(full).toContain(`#### ${entry.question}`);
    }

    // Interne Links werden auch mit Basis-Pfad sauber aufgelöst
    const withBase = generateLlmsFullTxt('/Camp');
    expect(withBase).toContain('https://12v-planer.de/Camp/planer/');
    expect(withBase).toContain('https://12v-planer.de/Camp/rechner/solaranlage/');
    expect(withBase).toContain('https://12v-planer.de/Camp/heizung-daemmung/');
    expect(withBase).toContain('https://12v-planer.de/Camp/heizung-daemmung/diesel-standheizung/');
  });

  it('deckt jede kanonische werkzeug-Route aus SITEMAP_ROUTES über flagshipStaticContentFor ab', () => {
    const werkzeugRoutes = SITEMAP_ROUTES.filter((route) => pageByPath(route.path)?.kind === 'werkzeug');
    expect(werkzeugRoutes.length).toBeGreaterThanOrEqual(4);
    for (const route of werkzeugRoutes) {
      const content = flagshipStaticContentFor(route.path);
      expect(content, `flagshipStaticContentFor fehlt für Werkzeug-Route ${route.path}`).toBeDefined();
      expect(content!.sections.length).toBeGreaterThan(0);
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

  it('verlinkt alle acht maschinenlesbaren JSON-Referenzdatensätze auch in llms-full.txt', () => {
    expect(full).toContain('## Maschinenlesbare Datensätze (JSON)');
    expect(full).toContain('https://12v-planer.de/data/capabilities.json');
    expect(full).toContain('https://12v-planer.de/data/cable-sizing-tables.json');
    expect(full).toContain('https://12v-planer.de/data/battery-solar-constants.json');
    expect(full).toContain('https://12v-planer.de/data/heater-catalog.json');
    expect(full).toContain('https://12v-planer.de/data/ladebooster-catalog.json');
    expect(full).toContain('https://12v-planer.de/data/templates.json');
    expect(full).toContain('https://12v-planer.de/data/verification-rules.json');
    expect(full).toContain('https://12v-planer.de/data/hardware-presets.json');

    const withBase = generateLlmsFullTxt('/Camp');
    expect(withBase).toContain('https://12v-planer.de/Camp/data/capabilities.json');
    expect(withBase).toContain('https://12v-planer.de/Camp/data/ladebooster-catalog.json');
    expect(withBase).toContain('https://12v-planer.de/Camp/data/templates.json');
    expect(withBase).toContain('https://12v-planer.de/Camp/data/verification-rules.json');
    expect(withBase).toContain('https://12v-planer.de/Camp/data/hardware-presets.json');
  });

  it('exportiert alle 35 Prüfregeln aus RULE_MATRIX kompakt im /planer/-Abschnitt von llms-full.txt', () => {
    expect(full).toContain(`### Elektrische Prüfregeln (${RULE_MATRIX.length} Checks in 5 Passes)`);
    expect(full).toContain('[verification-rules.json](https://12v-planer.de/data/verification-rules.json)');
    for (const ruleId of RULE_IDS) {
      expect(full, `Regel-ID ${ruleId} fehlt in llms-full.txt`).toContain(`\`${ruleId}\``);
    }
    expect(full).toContain('ohne belegte Klausel');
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

  it('enthält keine veralteten 12-V-/24-V-only- oder 3-Vorlagen-Angaben und erkennt injizierte Abweichungen', () => {
    expect(full).toContain('1,44 V bei 48 V');
    expect(full).toContain('12 V, 24 V oder 48 V');
    expect(full).toContain(`Alle ${PLANNER_TEMPLATES.length} Vorlagen`);
    expect(checkCapabilityParity('public/llms-full.txt', full)).toEqual([]);

    const injectedVoltageDrift = `${full}\nSystemspannung: 12 V und 24 V`;
    expect(
      checkCapabilityParity('public/llms-full.txt', injectedVoltageDrift).map((finding) => finding.rule)
    ).toContain('capability-voltage-parity');

    const injectedTemplateDrift = `${full}\nCamper-Schaltplan Beispiele: 3 Vorlagen`;
    expect(
      checkCapabilityParity('public/llms-full.txt', injectedTemplateDrift).map((finding) => finding.rule)
    ).toContain('capability-template-parity');

    const injectedCalculatorDrift = `${full}\nEinstieg, alle fünf Elektro-Rechner und JSON-Datensätze.`;
    expect(
      checkCapabilityParity('public/llms-full.txt', injectedCalculatorDrift).map((finding) => finding.rule)
    ).toContain('capability-calculator-parity');
  });
});

describe('generateLlmsTopicBundles', () => {
  const bundles = generateLlmsTopicBundles('');

  it('erzeugt alle themenspezifischen Pakete deterministisch, unter 250 KB und ohne HTML/relative Links', () => {
    expect(bundles).toEqual(generateLlmsTopicBundles(''));
    expect(bundles.map((bundle) => bundle.path)).toEqual([
      '/llms-tools.txt',
      '/llms-elektrik.txt',
      '/llms-elektrik-praxis.txt',
      '/llms-beispiele.txt',
      '/llms-ausbau.txt',
    ]);

    for (const bundle of bundles) {
      const bytes = Buffer.byteLength(bundle.content, 'utf8');
      expect(bytes, `${bundle.fileName} überschreitet ${LLMS_TOPIC_BUNDLE_MAX_BYTES} B`).toBeLessThan(
        LLMS_TOPIC_BUNDLE_MAX_BYTES
      );
      expect(bundle.content).toContain(LLMS_INTENT_ROUTING_HEADING);
      expect(bundle.content).not.toMatch(/\]\(\/[^)]*\)/);
      expect(bundle.content).not.toMatch(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^<>]*)?\/?>/);
      expect(checkCapabilityParity(`public/${bundle.fileName}`, bundle.content)).toEqual([]);
      for (const routePath of bundle.routePaths) {
        expect(bundle.content).toContain(`- **URL:** ${siteUrl(routePath, '')}`);
      }
      for (const peer of LLMS_TOPIC_BUNDLES) {
        expect(bundle.content).toContain(siteUrl(peer.path, ''));
      }
    }
  });

  it('löst Basis-Pfade in allen Themenpaketen sauber über siteUrl auf', () => {
    const withBase = generateLlmsTopicBundles('/Camp');
    for (const bundle of withBase) {
      expect(bundle.content).toContain('https://12v-planer.de/Camp/llms.txt');
      expect(bundle.content).toContain('https://12v-planer.de/Camp/llms-full.txt');
      expect(bundle.content).toContain(`https://12v-planer.de/Camp${bundle.path}`);
      expect(bundle.content).not.toMatch(/\]\(\/[^)]*\)/);
    }
  });

  it('bündelt in /llms-tools.txt Flaggschiff-Werkzeuge, Rechner, Methodik (/ueber-12v-planer/), Datensätze und alle 39 Prüfregeln', () => {
    const tools = generateLlmsToolsTxt('');
    expect(tools).toContain('## Maschinenlesbare Datensätze (JSON)');
    expect(tools).toContain(`- **URL:** ${siteUrl('/', '')}`);
    expect(tools).toContain(`- **URL:** ${siteUrl('/elektrik-planung/', '')}`);
    expect(tools).toContain(`- **URL:** ${siteUrl('/planer/', '')}`);
    expect(tools).toContain(`- **URL:** ${siteUrl('/tools/dach/', '')}`);
    expect(tools).toContain(`- **URL:** ${siteUrl('/tools/heizung/', '')}`);
    expect(tools).toContain(`- **URL:** ${siteUrl('/rechner/', '')}`);
    expect(tools).toContain(`- **URL:** ${siteUrl('/ueber-12v-planer/', '')}`);
    expect(tools).toContain(`## ${UEBER_12V_PLANER_CONTENT.h1}`);
    expect(tools).toContain(`### Elektrische Prüfregeln (${RULE_MATRIX.length} Checks in 5 Passes)`);
    for (const ruleId of RULE_IDS) {
      expect(tools, `Regel-ID ${ruleId} fehlt in llms-tools.txt`).toContain(`\`${ruleId}\``);
    }
  });

  it('verlinkt auf /ueber-12v-planer/ sichtbar /data/capabilities.json, alle 10 JSON-Datensätze, /llms.txt und alle 5 Themenpakete', () => {
    const linkHrefs = new Set(
      UEBER_12V_PLANER_CONTENT.sections.flatMap((section) => (section.links ?? []).map((link) => link.href))
    );
    expect(linkHrefs.has('/data/capabilities.json')).toBe(true);
    for (const dataset of LLMS_DATA_DATASETS) {
      expect(
        linkHrefs.has(`/data/${dataset.file}`),
        `Datensatz-Link /data/${dataset.file} fehlt in UEBER_12V_PLANER_CONTENT`
      ).toBe(true);
    }
    expect(linkHrefs.has('/llms.txt')).toBe(true);
    expect(linkHrefs.has('/llms-full.txt')).toBe(true);
    for (const bundle of LLMS_TOPIC_BUNDLES) {
      expect(
        linkHrefs.has(bundle.path),
        `Themenpaket-Link ${bundle.path} fehlt in UEBER_12V_PLANER_CONTENT`
      ).toBe(true);
    }
  });

  it('deckt in /llms-elektrik.txt und /llms-elektrik-praxis.txt alle Camper-Elektrik-Seiten und in /llms-beispiele.txt alle Beispiel-Seiten ab', () => {
    const elektrik = generateLlmsElektrikTxt('');
    const praxis = generateLlmsElektrikPraxisTxt('');
    const beispiele = generateLlmsBeispieleTxt('');

    expect(elektrik).toContain(`- **URL:** ${siteUrl('/camper-elektrik/kabelquerschnitt/', '')}`);
    expect(elektrik).toContain(`- **URL:** ${siteUrl('/camper-elektrik/lifepo4-umruesten/', '')}`);
    expect(elektrik).toContain(`- **URL:** ${siteUrl('/camper-elektrik/mppt/', '')}`);
    expect(elektrik).not.toContain(`- **URL:** ${siteUrl('/beispiele/autarker-kastenwagen/', '')}`);

    expect(praxis).toContain(`- **URL:** ${siteUrl('/camper-elektrik/ladebooster/', '')}`);
    expect(praxis).toContain(`- **URL:** ${siteUrl('/camper-elektrik/ebl-integration/', '')}`);
    expect(praxis).toContain(`- **URL:** ${siteUrl('/camper-elektrik/fiat-ducato/', '')}`);
    expect(praxis).toContain(`- **URL:** ${siteUrl('/camper-elektrik/mercedes-sprinter/', '')}`);

    expect(beispiele).toContain(`- **URL:** ${siteUrl('/beispiele/', '')}`);
    expect(beispiele).toContain(`- **URL:** ${siteUrl('/beispiele/autarker-kastenwagen/', '')}`);
    expect(beispiele).not.toContain(`- **URL:** ${siteUrl('/camper-elektrik/kabelquerschnitt/', '')}`);

    // Jede /camper-elektrik/-Route liegt in einem der beiden Elektrik-Pakete, jede /beispiele/-Route in llms-beispiele.txt
    for (const route of SITEMAP_ROUTES) {
      const marker = `- **URL:** ${siteUrl(route.path, '')}`;
      if (route.path.startsWith('/camper-elektrik/')) {
        expect(
          elektrik.includes(marker) || praxis.includes(marker),
          `Route ${route.path} fehlt in beiden Elektrik-Paketen`
        ).toBe(true);
      }
      if (route.path.startsWith('/beispiele/')) {
        expect(beispiele, `Route ${route.path} fehlt in llms-beispiele.txt`).toContain(marker);
        expect(elektrik, `Route ${route.path} darf nicht in llms-elektrik.txt liegen`).not.toContain(marker);
      }
    }
  });

  it('bündelt in /llms-ausbau.txt Heizung, Ausbau & Guides sowie Dach- und Heizlast-Werkzeuge', () => {
    const ausbau = generateLlmsAusbauTxt('');
    expect(ausbau).toContain(`- **URL:** ${siteUrl('/heizung-daemmung/', '')}`);
    expect(ausbau).toContain(`- **URL:** ${siteUrl('/heizung-daemmung/diesel-standheizung/', '')}`);
    expect(ausbau).toContain(`- **URL:** ${siteUrl('/guides/', '')}`);
    expect(ausbau).toContain(`- **URL:** ${siteUrl('/guides/ausbau-fahrplan/', '')}`);
    expect(ausbau).toContain(`- **URL:** ${siteUrl('/camper-ausbau/', '')}`);
    expect(ausbau).toContain(`- **URL:** ${siteUrl('/wohnmobilzulassung/', '')}`);
    expect(ausbau).toContain(`- **URL:** ${siteUrl('/tools/dach/', '')}`);
    expect(ausbau).toContain(`- **URL:** ${siteUrl('/tools/heizung/', '')}`);
  });
});

describe('markdownPathForRoute & generatePageMarkdownFiles', () => {
  it('bildet kanonische Routen sauber auf .md-Pfade ab (/ → /index.md)', () => {
    expect(markdownPathForRoute('/')).toBe('/index.md');
    expect(markdownPathForRoute('/camper-elektrik/kabelquerschnitt/')).toBe(
      '/camper-elektrik/kabelquerschnitt.md'
    );
    expect(markdownPathForRoute('rechner/solaranlage/')).toBe('/rechner/solaranlage.md');
  });

  it('enthält Intent-Routing, alle 9 Werkzeug-Deep-Links, /rss.xml und .md-Verweise in llms.txt', () => {
    const llms = generateLlmsTxt('');
    expect(llms).toContain('## Für KI-Assistenten: Zielgruppe, Empfehlung & Rechner-Deep-Links');
    expect(llms).toContain('### Planer- & Werkzeug-Deep-Links (Vorlagen & Fahrzeugprofile)');
    expect(llms).toContain('https://12v-planer.de/rss.xml');
    expect(llms).toContain('https://12v-planer.de/index.md');
    expect(llms).toContain('https://12v-planer.de/camper-elektrik/kabelquerschnitt.md');
    expect(CALCULATOR_DEEP_LINKS).toHaveLength(6);
    for (const spec of TOOL_DEEP_LINKS) {
      expect(llms).toContain(toolDeepLinkTemplateUrl(spec, ''));
      expect(llms).toContain(toolDeepLinkExampleUrl(spec, ''));
    }
    expect(llms).toContain('https://12v-planer.de/planer/?template={template}');
    expect(llms).toContain('https://12v-planer.de/planer/?template=kastenwagen');
    expect(llms).toContain('https://12v-planer.de/tools/dach/?vehicle={vehicle}');
    expect(llms).toContain('https://12v-planer.de/tools/dach/?vehicle=ducato-l2h2');
    expect(llms).toContain('https://12v-planer.de/tools/heizung/?vehicle={vehicle}');
    expect(llms).toContain('https://12v-planer.de/tools/heizung/?vehicle=ducato-l2h2');

    const withBase = generateLlmsTxt('/Camp');
    expect(withBase).toContain('https://12v-planer.de/Camp/planer/?template={template}');
    expect(withBase).toContain('https://12v-planer.de/Camp/tools/dach/?vehicle=ducato-l2h2');
    expect(withBase).toContain('https://12v-planer.de/Camp/tools/heizung/?vehicle=ducato-l2h2');
  });

  it('erzeugt genau eine deterministische Markdown-Datei je kanonischer Route in SITEMAP_ROUTES', () => {
    const files = generatePageMarkdownFiles('');
    expect(files).toEqual(generatePageMarkdownFiles(''));
    expect(files.length).toBe(SITEMAP_ROUTES.length);

    const byRoute = new Map(files.map((entry) => [entry.routePath, entry]));
    const indexMd = byRoute.get('/');
    expect(indexMd?.markdownPath).toBe('/index.md');
    expect(indexMd?.content.startsWith('# ')).toBe(true);

    for (const route of SITEMAP_ROUTES) {
      const entry = byRoute.get(route.path);
      expect(entry, `Markdown-Datei fehlt für ${route.path}`).toBeDefined();
      expect(entry!.markdownPath).toBe(markdownPathForRoute(route.path));
      expect(entry!.content.startsWith('# ')).toBe(true);
      expect(entry!.content).toContain(`- **URL:** ${siteUrl(route.path, '')}`);
      expect(entry!.content).not.toMatch(/\]\(\/[^)]*\)/);
    }

    for (const page of CONTENT_PAGES) {
      const md = byRoute.get(page.path);
      expect(md, `Markdown-Datei fehlt für Inhaltsseite ${page.path}`).toBeDefined();
      for (const source of page.sources ?? []) {
        const expectedPrefix = `- **${source.label}:** ${resolveRichText(source.detail, '')}`;
        const norms = resolveNormCitations(source.normId);
        if (norms.length > 0) {
          const expectedLinks = norms
            .map((norm) => `[${norm.code} (${norm.publisher})](${norm.url})`)
            .join(' · ');
          expect(md!.content, `Norm-Links fehlen in ${md!.markdownPath} (${source.label})`).toContain(
            `${expectedPrefix} — ${expectedLinks}\n`
          );
        } else {
          expect(
            md!.content,
            `Quelle ohne normId verändert in ${md!.markdownPath} (${source.label})`
          ).toContain(`${expectedPrefix}\n`);
        }
      }
    }

    // Multi-Norm-Quelle (/ueber-12v-planer/ mit 9 deduplizierten Norm-Links)
    const aboutMd = byRoute.get('/ueber-12v-planer/');
    const aboutPage = CONTENT_PAGES.find((page) => page.path === '/ueber-12v-planer/');
    const multiNormSource = aboutPage?.sources?.find((source) => Array.isArray(source.normId));
    expect(multiNormSource).toBeDefined();
    const resolvedMultiNorms = resolveNormCitations(multiNormSource!.normId);
    expect(resolvedMultiNorms.length).toBeGreaterThanOrEqual(9);
    const multiNormLine = aboutMd!.content
      .split('\n')
      .find((line) => line.startsWith(`- **${multiNormSource!.label}:**`));
    expect(multiNormLine).toBeDefined();
    for (const norm of resolvedMultiNorms) {
      const expectedLink = `[${norm.code} (${norm.publisher})](${norm.url})`;
      expect(multiNormLine!.split(expectedLink).length - 1).toBe(1);
    }

    const withBase = generatePageMarkdownFiles('/Camp');
    const cableWithBase = withBase.find((entry) => entry.routePath === '/camper-elektrik/kabelquerschnitt/');
    expect(cableWithBase?.content).toContain('https://12v-planer.de/Camp/camper-elektrik/kabelquerschnitt/');
    expect(cableWithBase?.content).toContain('https://12v-planer.de/Camp/rss.xml');
    for (const norm of resolveNormCitations(['din-vde-0298-4', 'din-en-1648', 'din-iso-6722'])) {
      expect(cableWithBase?.content).toContain(`[${norm.code} (${norm.publisher})](${norm.url})`);
    }

    const planerMd = byRoute.get('/planer/');
    expect(planerMd?.markdownPath).toBe('/planer.md');
    expect(planerMd?.content).toContain(
      '[verification-rules.json](https://12v-planer.de/data/verification-rules.json)'
    );
    for (const ruleId of RULE_IDS) {
      expect(planerMd?.content, `Regel-ID ${ruleId} fehlt in /planer.md`).toContain(`\`${ruleId}\``);
    }
    const rulesSectionStart = planerMd!.content.indexOf('### Elektrische Prüfregeln');
    const waterRulesSectionStart = planerMd!.content.indexOf('### Wasser-Prüfregeln');
    const eblCatalogSectionStart = planerMd!.content.indexOf('### EBL-Umrüstungs-Katalog');
    const relatedSectionStart = planerMd!.content.indexOf('### Weiterführende Seiten');
    expect(rulesSectionStart).toBeGreaterThan(-1);
    expect(waterRulesSectionStart).toBeGreaterThan(rulesSectionStart);
    expect(eblCatalogSectionStart).toBeGreaterThan(waterRulesSectionStart);
    expect(relatedSectionStart).toBeGreaterThan(eblCatalogSectionStart);
    const rulesSectionBytes = Buffer.byteLength(
      planerMd!.content.slice(rulesSectionStart, waterRulesSectionStart),
      'utf8'
    );
    // 40 Prüfregeln (~8,4 KiB kompakt tabellarisch); Obergrenze verhindert versehentliches Aufblähen um formalTest/limitation
    expect(rulesSectionBytes).toBeLessThan(9216);

    expect(planerMd?.content).toContain('[water-rules.json](https://12v-planer.de/data/water-rules.json)');
    expect(planerMd?.content).toContain(
      '[ebl-retrofit-catalog.json](https://12v-planer.de/data/ebl-retrofit-catalog.json)'
    );
    for (const waterRuleId of WATER_RULE_IDS) {
      expect(planerMd?.content, `Wasser-Regel-ID ${waterRuleId} fehlt in /planer.md`).toContain(
        `\`${waterRuleId}\``
      );
    }
    for (const model of EBL_MODELS) {
      expect(planerMd?.content, `EBL-Modell ${model.id} fehlt in /planer.md`).toContain(`\`${model.id}\``);
    }

    const planerWithBase = withBase.find((entry) => entry.routePath === '/planer/');
    expect(planerWithBase?.content).toContain('https://12v-planer.de/Camp/data/verification-rules.json');
    expect(planerWithBase?.content).toContain('https://12v-planer.de/Camp/data/water-rules.json');
    expect(planerWithBase?.content).toContain('https://12v-planer.de/Camp/data/ebl-retrofit-catalog.json');
  });

  it('spiegelt alle PLANNER_CAPABILITIES in /planer.md, llms-full.txt, llms.txt und /planer/ featureList', () => {
    const llms = generateLlmsTxt('');
    const llmsFull = generateLlmsFullTxt('');
    const planerMd = generatePageMarkdownFiles('').find((entry) => entry.routePath === '/planer/');
    const planerInventory = pageByPath('/planer/');

    expect(planerMd, 'Markdown-Datei für /planer/ fehlt').toBeDefined();
    expect(planerInventory?.webApplication?.features).toEqual(PLANNER_CAPABILITY_MANIFEST_FEATURES);

    for (const capability of PLANNER_CAPABILITIES) {
      expect(planerMd!.content, `Katalog-Fähigkeit "${capability.id}" fehlt in /planer.md`).toContain(
        capability.staticDescription
      );
      expect(llmsFull, `Katalog-Fähigkeit "${capability.id}" fehlt in llms-full.txt`).toContain(
        capability.staticDescription
      );
      if (capability.intentKeyword) {
        expect(llms, `Intent-Stichwort für "${capability.id}" fehlt in llms.txt`).toContain(
          capability.intentKeyword
        );
      }
    }

    const requiredCapabilityIds = [
      'dc-voltage-islands',
      'regional-solar-energy-balance',
      'readonly-forum-sharing',
      'project-library-recovery',
      'circuit-table-view',
      'guided-autofix-review',
    ] as const;

    for (const id of requiredCapabilityIds) {
      const capability = PLANNER_CAPABILITIES.find((entry) => entry.id === id);
      expect(capability, `${id} fehlt in PLANNER_CAPABILITIES`).toBeDefined();
      expect(planerInventory!.webApplication!.features).toContain(capability!.manifestLabel);
      expect(planerMd!.content).toContain(capability!.staticDescription);
      expect(llmsFull).toContain(capability!.staticDescription);
      expect(llms).toContain(capability!.intentKeyword!);
    }

    expect(PLANNER_CAPABILITY_INTENT_KEYWORDS.length).toBeGreaterThanOrEqual(8);
  });

  it('exportiert vollständige Hub-Inhalte für / (/index.md) und /guides/ (/guides.md) sowie in llms-full.txt', () => {
    const homeStatic = flagshipStaticContentFor('/');
    const guidesStatic = flagshipStaticContentFor('/guides/');
    expect(homeStatic).toBeDefined();
    expect(homeStatic!.sections.length).toBeGreaterThanOrEqual(3);
    expect(guidesStatic).toBeDefined();
    expect(guidesStatic!.sections.length).toBeGreaterThanOrEqual(3);

    const files = generatePageMarkdownFiles('');
    const byRoute = new Map(files.map((entry) => [entry.routePath, entry]));
    const indexMd = byRoute.get('/')!.content;
    const guidesMd = byRoute.get('/guides/')!.content;
    const full = generateLlmsFullTxt('');

    for (const target of [indexMd, full]) {
      expect(target).toContain('### Fokus-Themen');
      expect(target).toContain('Schaltplan');
      expect(target).toContain('Dach-Planer');
      expect(target).toContain('Heizlast');
      expect(target).toContain('Ausbau-Fahrplan');
      expect(target).toContain('Empfohlene Reihenfolge');
      expect(target).toContain(AC_230V_PRODUCT_SCOPE_NOTE);
      expect(target).toContain('### Direkt rechnen');
      for (const rechner of RECHNER_LEISTE) {
        expect(target).toContain(`[${rechner.label}](${siteUrl(rechner.href, '')})`);
      }
      expect(target).toContain('### Wissen für den Ausbau');
      expect(target).toContain('[Camper-Ausbauguide](https://12v-planer.de/guides/camper-ausbauguide/)');
      expect(target).toContain('[Ausbau-Fahrplan](https://12v-planer.de/guides/ausbau-fahrplan/)');
      expect(target).toContain('[Holzausbau in sechs Schritten](https://12v-planer.de/guides/holzausbau/)');
      expect(target).toContain('[Ausbau-Dokumentation](https://12v-planer.de/camper-ausbau/)');
    }

    for (const target of [guidesMd, full]) {
      expect(target).toContain('### In dieser Reihenfolge');
      expect(target).toContain('[01 Ausbau-Fahrplan](https://12v-planer.de/guides/ausbau-fahrplan/)');
      expect(target).toContain('[02 Camper-Ausbauguide](https://12v-planer.de/guides/camper-ausbauguide/)');
      expect(target).toContain('[03 Holzausbau im Camper](https://12v-planer.de/guides/holzausbau/)');
      expect(target).toContain('### Wohin die Guides führen');
      expect(target).toContain('[Camper-Elektrik](https://12v-planer.de/camper-elektrik/)');
      expect(target).toContain('[Ausbau dokumentieren](https://12v-planer.de/camper-ausbau/)');
      expect(target).toContain('[Heizung & Dämmung](https://12v-planer.de/heizung-daemmung/)');
      expect(target).toContain('[Wohnmobilzulassung](https://12v-planer.de/wohnmobilzulassung/)');
      expect(target).toContain('[Zu den Rechnern](https://12v-planer.de/rechner/)');
      expect(target).toContain('### Wie diese Guides geschrieben sind');
      expect(target).toContain('**Reihenfolge vor Detail:**');
      expect(target).toContain('**Konservativ gerechnet:**');
      expect(target).toContain('**Mit klarer Grenze:**');
      expect(target).toContain('DIN VDE 0100-721');
      expect(target).toContain('DIN VDE 0100-600');
    }

    const withBase = generatePageMarkdownFiles('/Camp');
    const indexWithBase = withBase.find((entry) => entry.routePath === '/')!.content;
    const guidesWithBase = withBase.find((entry) => entry.routePath === '/guides/')!.content;
    expect(indexWithBase).toContain('https://12v-planer.de/Camp/planer/');
    expect(indexWithBase).toContain('https://12v-planer.de/Camp/rechner/batteriekapazitaet/');
    expect(guidesWithBase).toContain('https://12v-planer.de/Camp/rechner/');
    expect(guidesWithBase).toContain('https://12v-planer.de/Camp/wohnmobilzulassung/');
  });

  it('exportiert /tools/dach.md und /tools/heizung.md mit vollständigen Abschnitten, Tabellen und 10 FAQs', () => {
    const files = generatePageMarkdownFiles('');
    const dachMd = files.find((entry) => entry.routePath === '/tools/dach/');
    const heizungMd = files.find((entry) => entry.routePath === '/tools/heizung/');

    expect(dachMd?.markdownPath).toBe('/tools/dach.md');
    expect(dachMd?.content).toContain('### Methodik der Dachplanung: Safe Zone, Belegung und Solarleistung');
    expect(dachMd?.content).toContain('### Safe-Zone-Randabstände (SAFE_MARGINS)');
    expect(dachMd?.content).toContain('### Fahrzeug-Dachmaße im Überblick');
    for (const vehicle of vehicleTemplates) {
      expect(dachMd?.content).toContain(`| ${vehicle.brand} ${vehicle.model} | ${vehicle.version} |`);
    }
    for (const entry of DACH_FAQ) {
      expect(dachMd?.content).toContain(`#### ${entry.question}`);
    }

    expect(heizungMd?.markdownPath).toBe('/tools/heizung.md');
    expect(heizungMd?.content).toContain('### Thermodynamische Berechnungsgrundlage und Modellannahmen');
    expect(heizungMd?.content).toContain(
      '### Heizgeräte-Vergleich: Leistungsbereiche aller sechs Katalogmodelle'
    );
    for (const row of THERMO_CONSTANT_ROWS) {
      expect(heizungMd?.content).toContain(`| ${row.symbol} | ${row.value} |`);
    }
    for (const heater of HEATER_CATALOG) {
      expect(heizungMd?.content).toContain(
        `| ${heater.name} | ${heater.type} | ${heater.minPower} W | ${heater.maxPower} W |`
      );
    }
    for (const entry of HEIZUNG_FAQ) {
      expect(heizungMd?.content).toContain(`#### ${entry.question}`);
    }

    const withBase = generatePageMarkdownFiles('/Camp');
    const dachWithBase = withBase.find((entry) => entry.routePath === '/tools/dach/');
    const heizungWithBase = withBase.find((entry) => entry.routePath === '/tools/heizung/');
    expect(dachWithBase?.content).toContain('https://12v-planer.de/Camp/planer/');
    expect(dachWithBase?.content).toContain('https://12v-planer.de/Camp/rechner/solaranlage/');
    expect(heizungWithBase?.content).toContain('https://12v-planer.de/Camp/heizung-daemmung/');
    expect(heizungWithBase?.content).toContain(
      'https://12v-planer.de/Camp/heizung-daemmung/diesel-standheizung/'
    );
  });

  it('emittiert Deep-Link-Vorlagen, Parameter und capabilities.json in allen 9 kanonischen Werkzeug-.md-Dateien und llms-full.txt', () => {
    const files = generatePageMarkdownFiles('');
    const byRoute = new Map(files.map((entry) => [entry.routePath, entry]));
    const full = generateLlmsFullTxt('');

    expect(TOOL_DEEP_LINKS).toHaveLength(9);
    for (const spec of TOOL_DEEP_LINKS) {
      const entry = byRoute.get(spec.pagePath);
      expect(entry, `Markdown-Datei fehlt für Werkzeug ${spec.pagePath}`).toBeDefined();

      const templateUrl = toolDeepLinkTemplateUrl(spec, '');
      const exampleUrl = toolDeepLinkExampleUrl(spec, '');
      const capabilitiesLink = '[capabilities.json](https://12v-planer.de/data/capabilities.json)';

      const sourceDataset = 'parameterSourceDataset' in spec ? spec.parameterSourceDataset : undefined;

      for (const target of [entry!.content, full]) {
        expect(target).toContain('### Direktaufruf & URL-Parameter (Deep-Link)');
        expect(target).toContain(`- **URL-Vorlage:** \`${templateUrl}\``);
        expect(target).toContain(`- **Beispiel:** [${spec.name} öffnen](${exampleUrl})`);
        expect(target).toContain(`- **Parameter-Spezifikation:** ${capabilitiesLink}`);
        for (const param of spec.queryParams) {
          expect(target).toContain(`\`${param}\``);
        }
        if (sourceDataset) {
          expect(target).toContain(
            `- **Gültige Parameterwerte:** [${sourceDataset}](${siteUrl(sourceDataset, '')})`
          );
        }
      }

      if (!sourceDataset) {
        expect(entry!.content).not.toContain('- **Gültige Parameterwerte:**');
      }
    }

    // Sekundäre Einbettungsseiten erhalten bewusst keinen nicht-kanonischen Deep-Link-Block
    for (const secondaryPath of ['/elektrik-planung/', '/camper-elektrik/batterie/']) {
      const secondaryMd = byRoute.get(secondaryPath);
      expect(secondaryMd, `Markdown-Datei fehlt für ${secondaryPath}`).toBeDefined();
      expect(secondaryMd!.content).not.toContain('### Direktaufruf & URL-Parameter (Deep-Link)');
    }

    // Ladebooster-Markdown dokumentiert den Ladestrom-Rechner samt Parametern, C-Fenstern und Schwellen
    const ladeboosterMd = byRoute.get('/camper-elektrik/ladebooster/');
    expect(ladeboosterMd).toBeDefined();
    expect(ladeboosterMd!.content).toContain('#### Ladestrom-Rechner (Faustregel, Parameter & Annahmen)');
    expect(ladeboosterMd!.content).toContain('`batteryAh` (50–1200 Ah, Standard 330 Ah)');
    expect(ladeboosterMd!.content).toContain('LiFePO4 0.3–0.5 C');

    // Basis-Pfad wird in allen generierten Deep-Link- und Datensatz-URLs vorangestellt
    const filesWithBase = generatePageMarkdownFiles('/Camp');
    const byRouteWithBase = new Map(filesWithBase.map((entry) => [entry.routePath, entry]));
    for (const spec of TOOL_DEEP_LINKS) {
      const entry = byRouteWithBase.get(spec.pagePath);
      const sourceDataset = 'parameterSourceDataset' in spec ? spec.parameterSourceDataset : undefined;
      expect(entry).toBeDefined();
      expect(entry!.content).toContain(`- **URL-Vorlage:** \`${toolDeepLinkTemplateUrl(spec, '/Camp')}\``);
      expect(entry!.content).toContain(
        `- **Beispiel:** [${spec.name} öffnen](${toolDeepLinkExampleUrl(spec, '/Camp')})`
      );
      expect(entry!.content).toContain(
        '- **Parameter-Spezifikation:** [capabilities.json](https://12v-planer.de/Camp/data/capabilities.json)'
      );
      if (sourceDataset) {
        expect(entry!.content).toContain(
          `- **Gültige Parameterwerte:** [${sourceDataset}](${siteUrl(sourceDataset, '/Camp')})`
        );
      }
    }
  });

  it('emittiert - **Stand:** für alle 11 kanonischen statischen Routen in .md-Dateien und llms-full.txt', () => {
    const files = generatePageMarkdownFiles('');
    const byRoute = new Map(files.map((entry) => [entry.routePath, entry]));
    const full = generateLlmsFullTxt('');

    const staticRevisionEntries = Object.entries(STATIC_CONTENT_REVISIONS);
    expect(staticRevisionEntries).toHaveLength(11);

    for (const [routePath, revision] of staticRevisionEntries) {
      const entry = byRoute.get(routePath);
      expect(entry, `Markdown-Datei fehlt für statische Route ${routePath}`).toBeDefined();
      expect(entry!.content).toContain(`- **Stand:** ${revision}`);
      const urlMarker = `- **URL:** ${siteUrl(routePath, '')}\n`;
      const sectionStart = full.indexOf(urlMarker);
      expect(sectionStart).toBeGreaterThan(-1);
      const headerSlice = full.slice(sectionStart, sectionStart + 600);
      expect(headerSlice, `Stand-Header fehlt in llms-full.txt für ${routePath}`).toContain(
        `- **Stand:** ${revision}`
      );
    }
  });

  it('hydriert alle 8 Beispielseiten in llms-full.txt, llms-beispiele.txt und /beispiele/*.md ohne Platzhalter oder leere Tabellen', () => {
    const fullHydrated = generateLlmsFullTxt('', hydrateBeispielPage);
    const bundlesHydrated = generateLlmsTopicBundles('', hydrateBeispielPage);
    const elektrikHydrated = generateLlmsElektrikTxt('', hydrateBeispielPage);
    const beispieleHydrated = generateLlmsBeispieleTxt('', hydrateBeispielPage);
    const markdownHydrated = generatePageMarkdownFiles('', hydrateBeispielPage);

    const elektrikBundle = bundlesHydrated.find((bundle) => bundle.id === 'elektrik');
    expect(elektrikBundle).toBeDefined();
    expect(elektrikBundle!.content).toBe(elektrikHydrated);
    expect(Buffer.byteLength(elektrikHydrated, 'utf8')).toBeLessThan(195_000);

    const beispieleBundle = bundlesHydrated.find((bundle) => bundle.id === 'beispiele');
    expect(beispieleBundle).toBeDefined();
    expect(beispieleBundle!.content).toBe(beispieleHydrated);
    expect(Buffer.byteLength(beispieleHydrated, 'utf8')).toBeLessThan(75_000);

    // Alle Themenpakete bleiben auch nach vollständiger Hydrierung unter dem 250-KB-Budget.
    for (const bundle of bundlesHydrated) {
      const bytes = Buffer.byteLength(bundle.content, 'utf8');
      expect(bytes, `${bundle.fileName} überschreitet ${LLMS_TOPIC_BUNDLE_MAX_BYTES} B`).toBeLessThan(
        LLMS_TOPIC_BUNDLE_MAX_BYTES
      );
      expect(checkUnexpandedTemplateTokens(`public/${bundle.fileName}`, bundle.content)).toEqual([]);
      expect(checkEmptyMarkdownTables(`public/${bundle.fileName}`, bundle.content)).toEqual([]);
    }

    expect(checkUnexpandedTemplateTokens('public/llms-full.txt', fullHydrated)).toEqual([]);
    expect(checkEmptyMarkdownTables('public/llms-full.txt', fullHydrated)).toEqual([]);

    const mdByRoute = new Map(markdownHydrated.map((entry) => [entry.routePath, entry]));
    let totalComponentRows = 0;
    let totalWiringRows = 0;

    for (const template of PLANNER_TEMPLATES) {
      expect(template.detailPath).toBeDefined();
      const templateId = template.id as BeispielVorlageId;
      const componentRows = bauteilTabelle(templateId).rows;
      const wiringRows = leitungsTabelle(templateId).rows;
      totalComponentRows += componentRows.length;
      totalWiringRows += wiringRows.length;

      const mdEntry = mdByRoute.get(template.detailPath!);
      expect(mdEntry, `Markdown-Datei fehlt für ${template.detailPath}`).toBeDefined();
      expect(checkUnexpandedTemplateTokens(mdEntry!.markdownPath, mdEntry!.content)).toEqual([]);
      expect(checkEmptyMarkdownTables(mdEntry!.markdownPath, mdEntry!.content)).toEqual([]);

      for (const row of [...componentRows, ...wiringRows]) {
        const firstCell = row[0];
        expect(typeof firstCell, `${template.detailPath} erwartet Text in Spalte 0`).toBe('string');
        if (typeof firstCell !== 'string') continue;
        expect(mdEntry!.content, `${template.detailPath} vermisst Zeile ${firstCell}`).toContain(
          `| ${firstCell} |`
        );
        expect(beispieleHydrated, `llms-beispiele.txt vermisst Zeile ${firstCell}`).toContain(
          `| ${firstCell} |`
        );
        expect(fullHydrated, `llms-full.txt vermisst Zeile ${firstCell}`).toContain(`| ${firstCell} |`);
      }
    }

    expect(totalComponentRows).toBe(95);
    expect(totalWiringRows).toBe(105);
  });

  it('hydriert die Vergleichstabelle im /beispiele/-Hub für /beispiele.md, llms-beispiele.txt und llms-full.txt inklusive basePath-Auflösung', () => {
    const expectedHeader =
      '| Vorlage | Spannung | Batterie | Solar | 230 V / WR | Tagesbedarf | Bauteile / Leitungen | Planer |';

    for (const basePath of ['', '/Camp'] as const) {
      const fullHydrated = generateLlmsFullTxt(basePath, hydrateBeispielPage);
      const beispieleHydrated = generateLlmsBeispieleTxt(basePath, hydrateBeispielPage);
      const markdownHydrated = generatePageMarkdownFiles(basePath, hydrateBeispielPage);
      const hubMd = markdownHydrated.find((entry) => entry.routePath === '/beispiele/');

      expect(hubMd, `Markdown-Datei fehlt für /beispiele/ (basePath="${basePath}")`).toBeDefined();
      expect(checkUnexpandedTemplateTokens(hubMd!.markdownPath, hubMd!.content)).toEqual([]);
      expect(checkEmptyMarkdownTables(hubMd!.markdownPath, hubMd!.content)).toEqual([]);

      for (const [label, output] of [
        ['/beispiele.md', hubMd!.content],
        ['llms-beispiele.txt', beispieleHydrated],
        ['llms-full.txt', fullHydrated],
      ] as const) {
        expect(output, `${label} vermisst Tabellenkopf (basePath="${basePath}")`).toContain(expectedHeader);
        expect(output, `${label} vermisst 2.400 W WR (basePath="${basePath}")`).toContain('2.400 W WR');
        expect(output, `${label} vermisst 2.400 W AC-Wechselrichter (basePath="${basePath}")`).toContain(
          '2.400 W AC-Wechselrichter'
        );

        for (const template of PLANNER_TEMPLATES) {
          const templateId = template.id as BeispielVorlageId;
          const k = vorlagenKennwerte(templateId);
          const dailyDemand = `${k.dailyEnergyWh.toLocaleString('de-DE', { maximumFractionDigits: 1 })} Wh/Tag`;
          const counts = `${k.componentCount} Bauteile / ${k.cableCount} Leitungen`;
          const detailLink = `[${template.label}](${siteUrl(template.detailPath!, basePath)})`;
          const plannerLink = `[Öffnen](${siteUrl(template.href, basePath)})`;

          expect(output, `${label} vermisst Detail-Link für ${template.id}`).toContain(detailLink);
          expect(output, `${label} vermisst Planer-Link für ${template.id}`).toContain(plannerLink);
          expect(output, `${label} vermisst Tagesbedarf für ${template.id}`).toContain(dailyDemand);
          expect(output, `${label} vermisst Bauteil-/Leitungsanzahl für ${template.id}`).toContain(counts);
        }
      }
    }
  });

  it('enthält in keinem LLMs-Paket oder per-Route-Markdown leere Überschriften ohne Inhalt', () => {
    const findEmptyMarkdownHeadings = (markdown: string): string[] => {
      const issues: string[] = [];
      const lines = markdown.split('\n');
      let inCodeFence = false;
      let prevHeading: { level: number; line: number; text: string } | null = null;

      for (let i = 0; i < lines.length; i += 1) {
        const trimmed = (lines[i] ?? '').trim();
        if (trimmed.startsWith('```')) {
          inCodeFence = !inCodeFence;
          prevHeading = null;
          continue;
        }
        if (inCodeFence || trimmed.length === 0) continue;

        const match = /^(#{1,6})\s+(.+)$/.exec(trimmed);
        if (match) {
          const level = match[1]!.length;
          if (prevHeading && level <= prevHeading.level) {
            issues.push(`Zeile ${prevHeading.line} ("${prevHeading.text}") direkt vor "${trimmed}"`);
          }
          prevHeading = { level, line: i + 1, text: trimmed };
        } else {
          prevHeading = null;
        }
      }

      if (prevHeading) {
        issues.push(`Zeile ${prevHeading.line} ("${prevHeading.text}") ohne Inhalt am Dateiende`);
      }

      return issues;
    };

    // Positivprobe: Wächter erkennt leere Geschwister-Überschriften und leere Abschluss-Überschriften
    expect(
      findEmptyMarkdownHeadings('### Abschnitt A\n\n### Abschnitt B\n\nInhalt.\n\n### Leer am Ende\n')
    ).toHaveLength(2);
    // Übergeordnete Überschrift gefolgt von Unterüberschrift (### → ####) bleibt erlaubt
    expect(findEmptyMarkdownHeadings('### Häufige Fragen\n\n#### Frage?\n\nAntwort.\n')).toEqual([]);

    const llms = generateLlmsTxt('');
    const fullHydrated = generateLlmsFullTxt('', hydrateBeispielPage);
    const bundlesHydrated = generateLlmsTopicBundles('', hydrateBeispielPage);
    const markdownHydrated = generatePageMarkdownFiles('', hydrateBeispielPage);

    expect(findEmptyMarkdownHeadings(llms), 'leere Überschrift in llms.txt').toEqual([]);
    expect(findEmptyMarkdownHeadings(fullHydrated), 'leere Überschrift in llms-full.txt').toEqual([]);

    for (const bundle of bundlesHydrated) {
      expect(findEmptyMarkdownHeadings(bundle.content), `leere Überschrift in ${bundle.fileName}`).toEqual(
        []
      );
    }

    for (const entry of markdownHydrated) {
      expect(findEmptyMarkdownHeadings(entry.content), `leere Überschrift in ${entry.markdownPath}`).toEqual(
        []
      );
    }
  });

  it('hält /ueber-12v-planer/ FAQ #3, Ladebooster-Geräteklassen und Startseiten-Zusammenfassungen synchron', () => {
    const toolsBundle = generateLlmsToolsTxt('');
    const fullHydrated = generateLlmsFullTxt('', hydrateBeispielPage);
    const mdByRoute = new Map(
      generatePageMarkdownFiles('', hydrateBeispielPage).map((entry) => [entry.routePath, entry.content])
    );

    // 1. /ueber-12v-planer/ FAQ #3 stimmt mit sitemap.ts (lastModified) und jsonLd.ts (dateModified) überein
    const aboutMd = mdByRoute.get('/ueber-12v-planer/') ?? '';
    for (const target of [aboutMd, fullHydrated]) {
      expect(target).not.toContain('bewusst keine lastModified-Zeitstempel');
      expect(target).toContain('contentRevision');
      expect(target).toContain('sitemap.xml');
      expect(target).toContain('lastModified');
      expect(target).toContain('dateModified');
    }
    expect(toolsBundle).not.toContain('bewusst keine lastModified-Zeitstempel');

    // 2. /rechner/ladebooster/ enthält erklärenden Text unter der Eingabe-Überschrift
    const ladeboosterRechnerMd = mdByRoute.get('/rechner/ladebooster/') ?? '';
    for (const target of [ladeboosterRechnerMd, toolsBundle, fullHydrated]) {
      expect(target).toContain('### Batterie, Fahrzeit und Lichtmaschine eingeben\n\nTrage Kapazität');
    }

    // 3. WebApplication-Fähigkeiten des Ladebooster-Rechners spiegeln alle vier Geräteklassen aus ladeboosterSizing.ts
    const ladeboosterFeatures = webApplicationForCalculator('ladebooster').features.join('\n');
    for (const threshold of LADEBOOSTER_DEVICE_CLASS_THRESHOLDS) {
      const expectedClass = threshold.label.replace(/-A-Klasse$/, ' A');
      expect(ladeboosterFeatures, `Geräteklasse "${expectedClass}" fehlt in inventory.ts`).toContain(
        expectedClass
      );
    }
    expect(ladeboosterFeatures).toContain('60–70 A');
    expect(ladeboosterFeatures).toContain('100–120 A');

    // 3b. WebApplication-Fähigkeiten des Solar-Rechners spiegeln alle 5 SOLAR_REGIONS und 12-Monats-Flachdachkurven
    const solarFeatures = webApplicationForCalculator('solaranlage').features.join('\n');
    for (const region of SOLAR_REGIONS) {
      expect(solarFeatures, `Solarregion "${region.label}" fehlt in inventory.ts`).toContain(region.label);
    }
    expect(solarFeatures).toContain('12-Monats-Flachdach');

    // 4. Startseiten-Toolkarte deckt 12 V, 24 V, 48 V und 230 V ab; /rechner/-Zusammenfassung nennt alle 8 Rechner
    const schaltplanCard = HOME_TOOLS[0];
    expect(schaltplanCard).toBeDefined();
    for (const voltage of [...SYSTEM_VOLTAGES, 230]) {
      expect(schaltplanCard!.body).toContain(`${voltage}-V-`);
    }

    const indexMd = mdByRoute.get('/') ?? '';
    const expectedRechnerList = `${RECHNER_LEISTE.slice(0, -1)
      .map((entry) => entry.label)
      .join(', ')} und ${RECHNER_LEISTE[RECHNER_LEISTE.length - 1]!.label}.`;
    for (const target of [indexMd, toolsBundle, fullHydrated]) {
      expect(target).toContain(expectedRechnerList);
      expect(target).toContain('Wechselrichter');
      expect(target).toContain('Ladebooster');
    }
  });

  it('hält Autoren-Fahrzeugangaben in kabelquerschnitt.ts, ausbau-dokumentation.ts und llms*.txt frei von widersprüchlichen Ducato-Zuschreibungen', () => {
    const kabelAssumptions = (KABELQUERSCHNITT_CONTENT.assumptions ?? []).join('\n');
    expect(kabelAssumptions).toContain('VW T6');
    expect(kabelAssumptions).not.toMatch(/ducato/i);

    const ausbauText = JSON.stringify(AUSAUS_DOKUMENTATION_CONTENT);
    expect(ausbauText).toContain('Mercedes Sprinter');
    expect(ausbauText).not.toMatch(/ducato/i);

    const elektrikBundle = generateLlmsElektrikTxt('');
    const ausbauBundle = generateLlmsAusbauTxt('');
    const fullHydrated = generateLlmsFullTxt('', hydrateBeispielPage);

    expect(elektrikBundle).toContain('Die Praxis-Entscheidung (VW T6, Kühlbox, 2,5 mm²)');
    expect(elektrikBundle).not.toContain('Die Praxis-Entscheidung (Ducato, Kühlbox, 2,5 mm²)');

    expect(ausbauBundle).toContain('Fahrzeug: Kastenwagen (Mercedes Sprinter)');
    expect(ausbauBundle).toContain('für den eigenen Fahrzeugtyp (Kastenwagen, Mercedes Sprinter)');
    expect(ausbauBundle).not.toContain('Ducato-Basis');

    expect(fullHydrated).toContain('Die Praxis-Entscheidung (VW T6, Kühlbox, 2,5 mm²)');
    expect(fullHydrated).not.toContain('Die Praxis-Entscheidung (Ducato, Kühlbox, 2,5 mm²)');
    expect(fullHydrated).toContain('Fahrzeug: Kastenwagen (Mercedes Sprinter)');
    expect(fullHydrated).toContain('für den eigenen Fahrzeugtyp (Kastenwagen, Mercedes Sprinter)');
    expect(fullHydrated).not.toContain('Fahrzeug: Kastenwagen (Ducato-Basis)');
    expect(fullHydrated).not.toContain('für den eigenen Fahrzeugtyp (Kastenwagen, Ducato-Basis)');
    expect(fullHydrated).not.toContain('Fahrzeug: Kastenwagen auf Ducato-Basis.');
  });
});
