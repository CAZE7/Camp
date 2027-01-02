import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { buildMainRulesetPayload, REQUIRED_STATUS_CHECK_CONTEXTS } from '../maintenance/syncMainRuleset';
import { DATA_FILE_NAMES } from '../data/datasets';
import { LLMS_TOPIC_BUNDLES } from '../../lib/seo/llms';
import {
  CANONICAL_PLANNER_TEMPLATE_IDS,
  ELECTRICAL_CALCULATOR_DEEP_LINKS,
} from '../../lib/seo/toolDeepLinks';

/**
 * Doku-Integrität: Der ADR-Index darf nicht auseinanderlaufen.
 *
 * Anlass (Befund 2026-09-28): `AGENTS.md` nannte „ADRs 0001–0021“, während
 * `docs/adr/` bereits 0022–0025 und 0027–0029 enthielt; und es gab **keinen**
 * Test, der eine Lücke in der Nummerierung überhaupt sichtbar macht. Genau die
 * Sorte Zahl, die still veraltet — deshalb hier maschinell geprüft statt
 * gepflegt.
 *
 * Die Prüfung ist bewusst schmal: Sie verlangt nicht „lückenlos“ (ADR 0026 ist
 * nummerierungshistorisch nicht vergeben), sondern **dokumentierte**
 * Lücken — eine Lücke ohne Vermerk in `AGENTS.md` ist der Fehler.
 */

const REPO_ROOT = resolve(__dirname, '..', '..');
const ADR_DIR = join(REPO_ROOT, 'docs', 'adr');

const adrFiles = readdirSync(ADR_DIR)
  .filter((file) => file.endsWith('.md'))
  .sort();
const readme = readFileSync(join(REPO_ROOT, 'README.md'), 'utf8');
const agents = readFileSync(join(REPO_ROOT, 'AGENTS.md'), 'utf8');

const numberOf = (file: string): number => Number(file.slice(0, 4));

describe('ADR-Index (Doku-Integrität)', () => {
  it('jede ADR-Datei trägt eine eindeutige vierstellige Nummer', () => {
    expect(adrFiles.length).toBeGreaterThan(20);
    for (const file of adrFiles) {
      expect(file, `ADR-Dateiname ohne Nummer: ${file}`).toMatch(/^\d{4}-[a-z0-9-]+\.md$/);
    }
    const numbers = adrFiles.map(numberOf);
    expect(new Set(numbers).size, 'doppelte ADR-Nummer').toBe(numbers.length);
  });

  it('jede ADR ist im README verlinkt — und jeder README-Link existiert', () => {
    const linked = [...readme.matchAll(/docs\/adr\/(\d{4}-[a-z0-9-]+\.md)/g)].map((match) => match[1]!);
    const uniqueLinked = [...new Set(linked)].sort();

    const notLinked = adrFiles.filter((file) => !uniqueLinked.includes(file));
    const deadLinks = uniqueLinked.filter((file) => !adrFiles.includes(file));

    expect(notLinked, `ADR ohne README-Zeile: ${notLinked.join(', ')}`).toEqual([]);
    expect(deadLinks, `README verlinkt fehlende ADR: ${deadLinks.join(', ')}`).toEqual([]);
  });

  it('Lücken in der Nummerierung sind in AGENTS.md benannt', () => {
    const numbers = adrFiles.map(numberOf).sort((a, b) => a - b);
    const first = numbers[0]!;
    const last = numbers[numbers.length - 1]!;
    const gaps: number[] = [];
    for (let n = first; n <= last; n += 1) {
      if (!numbers.includes(n)) gaps.push(n);
    }
    for (const gap of gaps) {
      const label = String(gap).padStart(4, '0');
      expect(agents, `ADR ${label} fehlt in docs/adr/, ist aber in AGENTS.md nicht vermerkt`).toContain(
        label
      );
    }
  });
});

/**
 * AUD-010 — die Agenten-Dokus nannten eine tote Stromquelle.
 *
 * `AGENTS.md` §4 und `ELECTRICAL-CONTEXT.md` verlangten „eine Stromquelle:
 * calculateEdgeCurrent (DC) bzw. acCurrentA (AC)". Beide sind durch das
 * Topologie-Strommodell ersetzt: `calculateEdgeCurrent` hat keine Produktiv-
 * Aufrufer mehr, `acCurrentA` ist entfernt. Ein Agent, der nur nach Doku
 * arbeitet, hätte die tote Funktion reaktiviert oder einen zweiten Strompfad
 * gebaut — genau das, was die Regel verhindern soll.
 *
 * Dieser Wächter hält die Doku an den Code, statt sie von Hand zu pflegen.
 */
describe('Stromquelle in der Doku (AUD-010)', () => {
  const electricalContext = readFileSync(join(REPO_ROOT, 'docs', 'ai', 'ELECTRICAL-CONTEXT.md'), 'utf8');

  it('AGENTS.md §4 nennt getCableCurrents als die eine Stromquelle', () => {
    expect(agents).toContain('getCableCurrents');
    // Die alten Namen dürfen nur noch als „ersetzt/veraltet" auftauchen,
    // nicht als Handlungsaufforderung.
    expect(agents).not.toMatch(/\*\*Eine\*\* Stromquelle: `calculateEdgeCurrent`/);
  });

  it('ELECTRICAL-CONTEXT nennt getCableCurrents und markiert die alten Namen als veraltet', () => {
    expect(electricalContext).toContain('getCableCurrents');
    expect(electricalContext).toMatch(/Veraltet:\*\* `calculateEdgeCurrent`/);
    // Die Rechenkette darf nicht mehr auf die tote Funktion zeigen.
    expect(electricalContext).not.toMatch(/→ calculateEdgeCurrent\(\)/);
  });

  it('die Produktiv-Konsumenten nutzen tatsächlich getCableCurrents', () => {
    const consumers = [
      'components/edges/CableEdge.tsx',
      'components/planner/hooks/useLiveValidation.ts',
      'components/planner/utils/bom.ts',
      'lib/verify/graph.ts',
      'lib/autoWire/sizing.ts',
    ];
    for (const file of consumers) {
      const source = readFileSync(join(REPO_ROOT, file), 'utf8');
      expect(source, `${file} nutzt nicht die eine Stromquelle`).toContain('getCableCurrents');
    }
  });
});

/**
 * Datenfluss-Doku (Befund 2026-12-16): `SECURITY.md` fasste „Planerdaten bleiben
 * lokal" und „es werden keine Nutzerdaten übertragen" zu einer Aussage zusammen.
 * Das ist für den optionalen KI-Chat falsch — dort verlässt der Verlauf das Gerät.
 * Die Prüfung hält die Trennung fest und prüft sie gegen die zwei Stellen, die
 * dieselbe Aussage treffen: README §Daten im Browser und ADR 0021.
 */
const security = readFileSync(join(REPO_ROOT, 'SECURITY.md'), 'utf8');
const adr0021 = readFileSync(
  join(REPO_ROOT, 'docs/adr', '0021-ki-assistent-und-api-route-im-statischen-export.md'),
  'utf8'
);
const envExample = readFileSync(join(REPO_ROOT, '.env.example'), 'utf8');

describe('SECURITY.md — Datenflüsse getrennt, nicht pauschal', () => {
  it('die Abschnitte zählen lückenlos durch', () => {
    const headings = [...security.matchAll(/^## (\d+)\./gm)].map((match) => Number(match[1]));
    expect(headings.length).toBeGreaterThan(3);
    expect(headings).toEqual(headings.map((_unused, index) => index + 1));
  });

  it('kein pauschaler Satz „keine Nutzerdaten an einen Server" mehr', () => {
    // Der Satz war zu weit: er gültig für Pläne, ungültig für Chat-Inhalte.
    expect(security).not.toContain('Es werden keine Nutzerdaten an einen Server übertragen');
  });

  it('Planerdaten und Chat werden ausdrücklich unterschieden', () => {
    expect(security).toMatch(/Zwei Datenflüsse/);
    expect(security).toContain('localStorage');
    expect(security).toContain('elektroplaner-planner-v1');
    expect(security).toContain('NEXT_PUBLIC_CHAT_API_URL');
    // Der Chat-Datenfluss muss beim Namen genannt werden, nicht als Fußnote.
    expect(security).toMatch(/Optionaler KI-Chat/);
    expect(security).toMatch(/OpenAI/);
    // Und die Datenbank-Aussage ist eine Behauptung über Lesezugriff, kein Schweigen.
    expect(security).toMatch(/nur gelesen/);
  });

  it('der geteilte Plan-Link ist als eigener Fluss benannt', () => {
    // Der URL-Hash verlässt das Gerät bei der Weitergabe — für Bewertungen der
    // Angriffsfläche ist das ein Unterschied zu „lokal".
    expect(security).toContain('store/sharePlan.ts');
    expect(security).toMatch(/URL-Hash/);
  });

  it('README, ADR 0021 und SECURITY.md beschreiben denselben Aktivierungsstatus', () => {
    // Drei Dateien, eine Aussage: Pages liefert keinen Chat, Aktivierung ist ein
    // Proxy-Thema, und ohne sie geht nichts nach draußen.
    for (const [label, source] of [
      ['README.md', readme],
      ['ADR 0021', adr0021],
      ['SECURITY.md', security],
    ] as const) {
      expect(source, `${label} nennt NEXT_PUBLIC_CHAT_API_URL nicht`).toContain('NEXT_PUBLIC_CHAT_API_URL');
      expect(source, `${label} nennt den Shared-Secret-Zwang nicht`).toContain('CHAT_SHARED_SECRET');
    }
    // Querverweis: README und SECURITY zeigen auf die ADR, die ADR nicht auf sich selbst.
    for (const [label, source] of [
      ['README.md', readme],
      ['SECURITY.md', security],
    ] as const) {
      expect(source, `${label} verlinkt ADR 0021 nicht`).toContain('0021-ki-assistent-und-api-route');
    }
    expect(readme).toMatch(/Planerdaten\*\*?\s*werden nicht an einen Server gesendet/);
  });

  it('SECURITY.md verweist für Details auf README und ADR statt sie zu duplizieren', () => {
    expect(security).toContain('README.md#daten-im-browser');
    expect(security).toMatch(/Datenschutzinformation ist Deployment-Bedingung/);
  });
});

describe('.env.example — Vertrauensvertrag der Ingress-Header', () => {
  it('die Hop-Zahl ist dokumentiert und nicht das „rechte Glied"', () => {
    expect(envExample).toContain('CHAT_TRUSTED_PROXY_HOPS=');
    expect(envExample).toMatch(/number of ingress hops/i);
    // Die alte Regel war der Fehler: bei CDN + Lastverteiler steht rechts die
    // CDN-Adresse, nicht die der Klientin.
    expect(envExample).not.toMatch(/the rightmost valid address/i);
    expect(envExample).toMatch(/from the RIGHT end/);
  });

  it('die signierte Proxy-IP bleibt als empfohlener Weg genannt', () => {
    expect(envExample).toMatch(/CHAT_PROXY_IP_SECRET \(recommended/);
    expect(envExample).toMatch(/only path ADR 0021 assumes/i);
  });

  it('ADR 0021 kennzeichnet die Header-Freigabe als Rückfall, nicht als Gleichwertigkeit', () => {
    expect(adr0021).toContain('CHAT_TRUST_PROXY_IP_HEADERS');
    expect(adr0021).toContain('CHAT_TRUSTED_PROXY_HOPS');
    expect(adr0021).toMatch(/zurückfallender/i);
  });
});

describe('Lighthouse-Gate — Befund dokumentiert, Budget unverändert', () => {
  it('hält die Messstreuung als eigenen bekannten Befund fest', () => {
    const knownProblems = readFileSync(join(REPO_ROOT, 'docs', 'ai', 'KNOWN-PROBLEMS.md'), 'utf8');
    // Eigener Abschnitt mit den Messwerten, ausdrücklich offen — der Befund wurde
    // nicht durch eine Budgetsenkung unsichtbar gemacht.
    expect(knownProblems).toMatch(/^## TEST-005 —.*Lighthouse-Gate.*OFFEN/m);
    expect(knownProblems).toContain('CHROME_PATH');
  });

  it('lässt das Performance-Budget auf der Zusage und notiert die Streuung daneben', () => {
    const gate = readFileSync(join(REPO_ROOT, 'scripts', 'ci', 'lighthouseGate.ts'), 'utf8');
    // 90 ist die Zusage aus M11-5; sie wurde trotz roter Läufe nicht gesenkt.
    expect(gate).toMatch(/'\/camper-elektrik\/ladebooster\/':\s*\{[\s\S]{0,900}?performance: 90,/);
    expect(gate).toContain('TEST-005');
  });
});

describe('docs/CI.md — Repository Ruleset & Merge Queue auf main', () => {
  const ciDoc = readFileSync(join(REPO_ROOT, 'docs', 'CI.md'), 'utf8');

  it('referenziert den abgelösten Feature-Branch nicht mehr als aktiven Ziel-Branch', () => {
    expect(ciDoc).not.toContain('feature/react-flow-cable-editor-7322653268250495059');
    expect(ciDoc).not.toContain('feature%2Freact-flow-cable-editor-7322653268250495059');
  });

  it('dokumentiert das admin-inklusive Repository-Ruleset mit Merge Queue und exakten Check-Namen für main', () => {
    expect(ciDoc).toContain('repos/CAZE7/Camp/rulesets');
    expect(ciDoc).toContain('~DEFAULT_BRANCH');
    expect(ciDoc).toContain('"bypass_actors": []');
    expect(ciDoc).toContain('"merge_queue"');
    expect(ciDoc).toContain('"grouping_strategy": "ALLGREEN"');
    expect(ciDoc).toContain('"merge_method": "SQUASH"');
    expect(ciDoc).not.toContain('"merge_method": "MERGE"');
    expect(ciDoc).toContain('"strict_required_status_checks_policy": true');
    for (const context of REQUIRED_STATUS_CHECK_CONTEXTS) {
      expect(ciDoc, `docs/CI.md nennt Pflicht-Check "${context}" nicht`).toContain(context);
    }
    expect(ciDoc).toContain('Quality Gate / Typecheck, Tests & Build');
    expect(ciDoc).toContain('Quality Gate / End-to-End (Playwright)');
    expect(ciDoc).toContain('Quality Gate / Workflow & Shell Lint');
    expect(ciDoc).toContain('Quality Gate / Requirements-Matrix Konsistenzcheck');
    expect(ciDoc).toContain('CodeQL (javascript-typescript)');
    expect(ciDoc).toContain('CodeQL (actions)');
    expect(ciDoc).toContain('Quality Gate / Visuelles Gate (Pixel & Lighthouse)');
    expect(ciDoc).toContain('run-visual: false');
    expect(ciDoc).toContain('TEST-005');
    expect(ciDoc).toContain('merge_group');
  });

  it('hält SQUASH-Parität zwischen docs/CI.md, auto-merge-stitch.yml und syncMainRuleset.ts ein', () => {
    const autoMergeWorkflow = readFileSync(
      join(REPO_ROOT, '.github', 'workflows', 'auto-merge-stitch.yml'),
      'utf8'
    );
    expect(autoMergeWorkflow).toContain('--squash');

    const payloadMatch = ciDoc.match(/--input - <<'EOF'\n([\s\S]*?)\nEOF/);
    expect(payloadMatch, 'Ruleset-JSON-Block in docs/CI.md nicht gefunden').not.toBeNull();
    const docPayload = JSON.parse(payloadMatch![1]!) as unknown;
    expect(docPayload).toEqual(buildMainRulesetPayload());
  });

  it('dokumentiert den lokalen Ruleset-Drift-Check in docs/CI.md und AGENTS.md', () => {
    expect(ciDoc).toContain('npm run maintenance:sync-main-ruleset -- --dry-run');
    expect(ciDoc).toContain('npm run maintenance:sync-main-ruleset -- --execute');
    expect(agents).toContain('npm run maintenance:sync-main-ruleset -- --dry-run');
    expect(agents).toContain(
      'npx vitest run scripts/ci/workflows.test.ts scripts/ci/docsIntegrity.test.ts scripts/maintenance/syncMainRuleset.test.ts'
    );
  });
});

interface PackageJsonShape {
  devDependencies?: Record<string, string>;
}

describe('README.md & AGENTS.md — Parität mit Live-Registries', () => {
  const packageJson = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as PackageJsonShape;
  const playwrightVersion = packageJson.devDependencies?.['@playwright/test']?.replace(/^[~^]/, '');
  const totalLlmsBundles = LLMS_TOPIC_BUNDLES.length + 2;

  it('README.md listet alle Build-Zeit-Datensätze aus DATA_FILE_NAMES samt aktueller Anzahl', () => {
    for (const fileName of DATA_FILE_NAMES) {
      expect(readme, `README.md listet Datensatz "/data/${fileName}" nicht`).toContain(`/data/${fileName}`);
    }
    expect(readme, `README.md nennt nicht ${DATA_FILE_NAMES.length} /data/*.json-Datensätze`).toMatch(
      new RegExp(
        `\\b${DATA_FILE_NAMES.length}\\s+(?:Build-Zeit-Datensätze|\`/data/\\*\\.json\`-Datensätze|statische JSON-Datensätze)`
      )
    );
  });

  it('README.md listet alle Starter-Vorlagen aus CANONICAL_PLANNER_TEMPLATE_IDS samt aktueller Anzahl', () => {
    for (const templateId of CANONICAL_PLANNER_TEMPLATE_IDS) {
      expect(readme, `README.md nennt Starter-Vorlage "${templateId}" nicht`).toContain(`\`${templateId}\``);
    }
    expect(readme, `README.md nennt nicht ${CANONICAL_PLANNER_TEMPLATE_IDS.length} Starter-Vorlagen`).toMatch(
      new RegExp(`Starter-Vorlagen \\(${CANONICAL_PLANNER_TEMPLATE_IDS.length}\\)`)
    );
    expect(
      readme,
      `README.md Funktions-Tabelle nennt nicht ${CANONICAL_PLANNER_TEMPLATE_IDS.length} Starter-Vorlagen`
    ).toMatch(new RegExp(`\\*\\*${CANONICAL_PLANNER_TEMPLATE_IDS.length} Starter-Vorlagen\\*\\*`));
  });

  it('README.md nennt die aktuelle Anzahl eigenständiger Elektro-Rechner', () => {
    expect(
      readme,
      `README.md nennt nicht ${ELECTRICAL_CALCULATOR_DEEP_LINKS.length} eigenständige Elektro-Rechner`
    ).toMatch(
      new RegExp(`\\b${ELECTRICAL_CALCULATOR_DEEP_LINKS.length}\\s+eigenständige Elektro-Rechner\\b`)
    );
  });

  it('README.md verwendet nicht mehr das veraltete Label „Solar-Winterfaktor“', () => {
    expect(readme).not.toContain('Solar-Winterfaktor');
    expect(readme).toMatch(/12-Monats-Solar-Flachdachkurven/);
  });

  it('README.md dokumentiert alle public/llms*.txt-Pakete samt Themenpaketen', () => {
    expect(readme).toContain('llms.txt');
    expect(readme).toContain('llms-full.txt');
    for (const bundle of LLMS_TOPIC_BUNDLES) {
      expect(readme, `README.md nennt Themenpaket "${bundle.fileName}" nicht`).toContain(bundle.fileName);
    }
    expect(readme, `README.md nennt nicht ${totalLlmsBundles} llms*.txt-Pakete`).toMatch(
      new RegExp(`\\b${totalLlmsBundles}\\s+\`(?:public/)?llms\\*\\.txt\`-Pakete`)
    );
    expect(readme, `README.md nennt nicht ${LLMS_TOPIC_BUNDLES.length} Themenpakete`).toMatch(
      new RegExp(`\\b${LLMS_TOPIC_BUNDLES.length}\\s+Themenpakete`)
    );
  });

  it('README.md nennt die in package.json gepinnte Playwright-Version', () => {
    expect(playwrightVersion, '@playwright/test fehlt in package.json').toBeDefined();
    expect(readme, `README.md nennt nicht Playwright ${playwrightVersion} aus package.json`).toMatch(
      new RegExp(
        `\\|\\s*E2E\\s*\\|[^\\n]*Playwright[^\\n]*\\|\\s*${playwrightVersion!.replaceAll('.', '\\.')}\\s*\\|`
      )
    );
  });

  it('AGENTS.md nennt die exakte Anzahl aller public/llms*.txt-Pakete und Themenpakete', () => {
    expect(agents, `AGENTS.md nennt nicht ${totalLlmsBundles} public/llms*.txt-Pakete`).toMatch(
      new RegExp(`aller\\s+${totalLlmsBundles}\\s+\`public/llms\\*\\.txt\`-Pakete`)
    );
    expect(
      agents,
      `AGENTS.md nennt in den Pflicht-Checks nicht ${totalLlmsBundles} public/llms*.txt-Pakete`
    ).toMatch(new RegExp(`für alle\\s+${totalLlmsBundles}\\s+\`public/llms\\*\\.txt\`-Pakete`));
    expect(agents, `AGENTS.md nennt nicht ${LLMS_TOPIC_BUNDLES.length} Themenpakete`).toMatch(
      new RegExp(`\\b${LLMS_TOPIC_BUNDLES.length}\\s+Themenpakete\\b`)
    );
  });
});
