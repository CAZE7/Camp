/**
 * scripts/ci/lighthouseGate.ts — Lighthouse-Budget (M11-5, Designkonzept §7/P4).
 *
 * Zwei Teile:
 *   1. `pruefeBudgets()` ist reine Logik und wird von
 *      `lighthouseGate.test.ts` ohne Browser geprüft.
 *   2. `haupt()` baut nichts, sondern vermisst den bereits gebauten Static
 *      Export in `out/` über einen gzip-Server. GitHub Pages liefert ebenfalls
 *      komprimiert aus; ein unkomprimierter lokaler Server würde systematisch
 *      zu schlechte Lab-Werte erzeugen.
 *
 * Ausführung: `npm run perf:lighthouse`
 *   - Nutzt standardmäßig die lokal gepinnte `lighthouse`-CLI aus `node_modules`;
 *     `LIGHTHOUSE_BIN` kann bei Bedarf auf eine alternative CLI zeigen.
 *   - `CHROME_PATH` wird durchgereicht; der Quality-Workflow setzt es auf das
 *     gepinnte Playwright-Chromium (deterministische Browserversion, auch bei
 *     Runner-Image-Updates).
 *
 * Messmethodik (Streuung der Shared Runner, Review-Befund 2026-12):
 *   - Ein verworfener Kaltstart-Lauf beruhigt Lighthouse-/Chrome-Systemzustand, bevor
 *     gemessen wird — der erste Route war bisher unmittelbar nach den
 *     Pixel-Tests und damit der am stärksten streuende.
 *   - Je Route werden `MESSLAEUFE` vollständige Läufe gemacht und pro Metrik
 *     die MEDIANE gebildet. Einzelne Ausreißer (z. B. LCP-Spike durch
 *     Runner-Last) bestimmen das Ergebnis nicht mehr; eine echte Regression
 *     zeigt sich in allen Läufen und bleibt damit weiterhin ein Verstoß.
 *   - Die Budget-Schwellen selbst sind unverändert. Der Median reduziert die
 *     Streuung, beseitigt aber keine systematische Last zur Stoßzeit — bei
 *     einem Befund weiterhin mit frischem Lauf prüfen statt Schwelle senken.
 *
 * Die Budgets sind konservativ und an der gemessenen, komprimierten
 * Auslieferung kalibriert (docs/design-2026-11/VERIFIKATION-2026-11-03.md).
 * Für die Startseite gilt ein höheres CLS-Limit: Dort verschieben sich
 * Navigationselemente beim Laden der selbst gehosteten Schriften um wenige
 * Pixel — ein vorbestehender Befund, der nicht aus dieser Arbeit stammt.
 * Das Limit steht ausdrücklich im Budget, statt den Wert zu beschönigen.
 */

import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';

const ROOT = join(process.cwd(), 'out');
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.avif': 'image/avif',
  '.jpg': 'image/jpeg',
  '.txt': 'text/plain',
  '.xml': 'application/xml',
};

export type LighthouseBericht = {
  runtimeError?: { code?: string; message?: string };
  categories: Record<string, { score: number | null } | undefined>;
  audits: Record<string, { numericValue?: number } | undefined>;
};

export type Budget = {
  /** Punkte 0–100. */
  performance: number;
  accessibility: number;
  bestPractices: number;
  seo: number;
  /** Millisekunden. */
  lcpMs: number;
  /** Einheitenlos. */
  cls: number;
};

export const BUDGETS: Readonly<Record<string, Budget>> = {
  '/camper-elektrik/ladebooster/': {
    // Der Performance-*Punktwert* dieser Route streut auf den Github-Runnern
    // deutlich: am 2026-12-16 und 2026-12-18 wurden fuer desselbe Strecke 68, 76,
    // 81, 82, 85, 87, 91, 98 und 100 gemessen, waehrend LCP (1356-1712 ms),
    // Accessibility (100), SEO (100) und CLS (0) stabil bleiben. Der Wert ist
    // damit nicht einmal gegen LCP monoton (Perf 100 bei 1505 ms, Perf 81 bei
    // 1356 ms). Grund ist die CPU-Belegung des
    // geteilten Laufers (Total Blocking Time, Speed Index), nicht der Code.
    // Das Budget bleibt bewusst auf 90 - es ist die Zusage aus M11-5 und wird
    // hier nicht an eine einzelne Messreihe angepasst. Dokumentation des
    // Befunds einschliesslich der nicht greifenden CHROME_PATH-Ableitung:
    // docs/ai/KNOWN-PROBLEMS.md, TEST-005.
    performance: 90,
    accessibility: 100,
    bestPractices: 95,
    seo: 100,
    lcpMs: 2500,
    cls: 0.1,
  },
  '/': {
    // M11-5 fordert Performance >= 90. Das Budget stand hier auf 85 und lag
    // damit unter der eigenen Zusage. Gemessen am gebauten Static Export
    // ueber den gzip-Server (npm run perf:lighthouse):
    //   /                             Perf 98 · LCP 1207 ms · CLS 0.063
    //   /camper-elektrik/ladebooster/  Perf 100 · LCP 1515 ms · CLS 0
    //   /impressum/                    Perf 99 · LCP 1063 ms · CLS 0.0003
    // 90 haelt damit 8 Punkte Abstand zum Messwert — genug fuer die
    // Streuung zwischen Laufumgebungen, ohne die Zusage zu unterschreiten.
    performance: 90,
    accessibility: 100,
    bestPractices: 95,
    seo: 100,
    lcpMs: 2500,
    // CLS bleibt bewusst grosszuegig: Beim Laden der selbst gehosteten
    // Schriften verschieben sich Navigationselemente um wenige Pixel
    // (vorbestehender Befund, siehe Dateikopf). Aktuell gemessen 0.063.
    // Das Limit wird erst angezogen, wenn die Ursache behoben ist — nicht
    // weil ein einzelner Lauf gerade gut aussah.
    cls: 0.25,
  },
  '/impressum/': {
    performance: 90,
    accessibility: 100,
    bestPractices: 95,
    seo: 100,
    lcpMs: 2500,
    cls: 0.1,
  },
};

/** Vollständige Messläufe je Route, deren Median bewertet wird. */
export const MESSLAEUFE = 3;

const medianDerZahlen = (werte: number[]): number => {
  const sortiert = [...werte].sort((a, b) => a - b);
  const mitte = Math.floor(sortiert.length / 2);
  // Aufrufer reichen nur nicht-leere Wertemengen ein (siehe medianeWerte).
  const oben = sortiert[mitte]!;
  if (sortiert.length % 2 === 1) return oben;
  return ((sortiert[mitte - 1] ?? oben) + oben) / 2;
};

/**
 * Bildet je Metrik den Median über mehrere vollständige Messläufe.
 *
 * Fehlt ein Wert in einzelnen Läufen (Audit gar nicht gemessen), fließen nur
 * die vorliegenden Werte in den Median ein; fehlt er in allen, bleibt die
 * Metrik absent — `pruefeBudgets` wertet das als Verstoß (fail-closed).
 * Eine leere Liste liefert einen berichtslosen Bericht, der ebenfalls nur
 * Verstöße erzeugt.
 */
export function medianeWerte(berichte: LighthouseBericht[]): LighthouseBericht {
  const kategorieen = new Set<string>();
  const auditKeys = new Set<string>();
  for (const bericht of berichte) {
    for (const k of Object.keys(bericht.categories)) kategorieen.add(k);
    for (const k of Object.keys(bericht.audits)) auditKeys.add(k);
  }

  const categories: LighthouseBericht['categories'] = {};
  for (const k of kategorieen) {
    const werte = berichte
      .map((b) => b.categories[k]?.score)
      .filter((s): s is number => typeof s === 'number');
    if (werte.length > 0) categories[k] = { score: medianDerZahlen(werte) };
  }

  const audits: LighthouseBericht['audits'] = {};
  for (const k of auditKeys) {
    const werte = berichte
      .map((b) => b.audits[k]?.numericValue)
      .filter((v): v is number => typeof v === 'number');
    if (werte.length > 0) audits[k] = { numericValue: medianDerZahlen(werte) };
  }

  return { categories, audits };
}

const punkte = (bericht: LighthouseBericht, kategorie: string): number =>
  Math.round((bericht.categories[kategorie]?.score ?? 0) * 100);

/** Leere Rückgabe = alles grün. Jeder Eintrag nennt die Zusage und den Wert. */
export function pruefeBudgets(bericht: LighthouseBericht, budget: Budget): string[] {
  const verstoesze: string[] = [];
  const pruefen = (name: string, wert: number, grenze: number, einheit: string, kleiner: boolean) => {
    const ok = kleiner ? wert <= grenze : wert >= grenze;
    if (!ok)
      verstoesze.push(`${name}: ${wert}${einheit} (Zusage ${kleiner ? '≤' : '≥'} ${grenze}${einheit})`);
  };

  pruefen('Performance', punkte(bericht, 'performance'), budget.performance, '', false);
  pruefen('Accessibility', punkte(bericht, 'accessibility'), budget.accessibility, '', false);
  pruefen('Best Practices', punkte(bericht, 'best-practices'), budget.bestPractices, '', false);
  pruefen('SEO', punkte(bericht, 'seo'), budget.seo, '', false);
  pruefen(
    'LCP',
    bericht.audits['largest-contentful-paint']?.numericValue ?? Infinity,
    budget.lcpMs,
    ' ms',
    true
  );
  pruefen('CLS', bericht.audits['cumulative-layout-shift']?.numericValue ?? Infinity, budget.cls, '', true);
  return verstoesze;
}

/** Statikserver mit gzip, wie ihn die Auslieferung liefert. */
async function starteServer(): Promise<{ origin: string; server: Server }> {
  const server = createServer((req, res) => {
    void (async () => {
      let pfad = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
      if (pfad.endsWith('/')) pfad += 'index.html';
      let datei = join(ROOT, pfad);
      try {
        const info = await stat(datei);
        if (info.isDirectory()) datei = join(datei, 'index.html');
      } catch {
        res.writeHead(404);
        res.end();
        return;
      }
      try {
        let inhalt = await readFile(datei);
        const endung = extname(datei);
        const kopf: Record<string, string> = {
          'Content-Type': MIME[endung] ?? 'application/octet-stream',
          'Cache-Control': 'public, max-age=3600',
        };
        if (
          /\.(html|css|js|json|svg|txt|xml)$/.test(endung) &&
          (req.headers['accept-encoding'] ?? '').includes('gzip')
        ) {
          inhalt = gzipSync(inhalt, { level: 9 });
          kopf['Content-Encoding'] = 'gzip';
        }
        res.writeHead(200, kopf);
        res.end(inhalt);
      } catch (fehler) {
        res.writeHead(500);
        res.end(String(fehler));
      }
    })();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const adresse = server.address();
  if (!adresse || typeof adresse === 'string') throw new Error('Kein Port für den Prüfserver.');
  return { origin: `http://127.0.0.1:${adresse.port}`, server };
}

export type LighthouseKommando = {
  befehl: string;
  parameter: string[];
};

const requireFromHere = createRequire(import.meta.url);

/**
 * Löst das ausführbare Kommando für Lighthouse auf.
 *
 * Nutzt `LIGHTHOUSE_BIN`, falls gesetzt, und andernfalls direkt die lokal
 * gepinnte CLI aus `node_modules` — ohne Download-Fallback (AGENTS.md K6).
 */
export function loeseLighthouseKommando(
  ziel: string,
  ausgabe: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
  resolveCli: (specifier: string) => string = (specifier) => requireFromHere.resolve(specifier)
): LighthouseKommando {
  const args = [
    ziel,
    '--only-categories=performance,accessibility,best-practices,seo',
    '--output=json',
    `--output-path=${ausgabe}`,
    '--chrome-flags=--headless --no-sandbox --disable-dev-shm-usage --disable-gpu',
    '--quiet',
  ];
  const bin = env.LIGHTHOUSE_BIN?.trim();
  const cliPfad = bin || resolveCli('lighthouse/cli/index.js');
  return {
    befehl: process.execPath,
    parameter: [cliPfad, ...args],
  };
}

/**
 * Asynchron — `spawnSync` würde die Eventloop blockieren und damit den
 * eigenen Statikserver lahmlegen: Lighthouse bekäme keine Antwort und bräche
 * mit „Target closed" ab. Der Server MUSS während des Laufs antworten können.
 */
function lighthouseAufruf(ziel: string, ausgabe: string): Promise<number> {
  const { befehl, parameter } = loeseLighthouseKommando(ziel, ausgabe);
  return new Promise((resolve) => {
    const kind = spawn(befehl, parameter, { stdio: 'inherit', env: process.env });
    kind.on('error', () => resolve(-1));
    kind.on('close', (code) => resolve(code ?? -1));
  });
}

export async function haupt(): Promise<void> {
  const { origin, server } = await starteServer();
  const temporaer = mkdtempSync(join(tmpdir(), 'lh-budget-'));
  let verstoesze = 0;

  try {
    // Kaltstart-Lauf: einmal misst und verwirft, bis Lighthouse-/Chrome-Systemzustand
    // und die unmittelbar vorangegangenen Pixel-Tests abgesetzt haben.
    const warmup = join(temporaer, '_warmup.json');
    const warmupStatus = await lighthouseAufruf(`${origin}/`, warmup);
    console.log(
      `[lighthouse] Kaltstart-Lauf verworfen (exit ${warmupStatus}) — jetzt ${MESSLAEUFE} Messläufe je Route.`
    );

    for (const [route, budget] of Object.entries(BUDGETS)) {
      const vollstaendig: LighthouseBericht[] = [];
      let unvollstaendig: LighthouseBericht | null = null;
      const maxVersuche = 2;

      for (let lauf = 1; lauf <= MESSLAEUFE; lauf += 1) {
        const ausgabe = join(temporaer, `${route.replaceAll('/', '_')}-${lauf}.json`);

        for (let versuch = 1; versuch <= maxVersuche; versuch += 1) {
          const status = await lighthouseAufruf(`${origin}${route}`, ausgabe);
          if (status !== 0) {
            console.error(
              `[lighthouse] Lauf für ${route} (${lauf}/${MESSLAEUFE}, Versuch ${versuch}/${maxVersuche}) fehlgeschlagen (exit ${status}).`
            );
            continue;
          }
          const geladen = JSON.parse(readFileSync(ausgabe, 'utf8')) as LighthouseBericht;
          const hatNullScore = ['performance', 'accessibility', 'best-practices', 'seo'].some(
            (kat) => geladen.categories[kat]?.score == null
          );
          if (geladen.runtimeError || hatNullScore) {
            const grund = geladen.runtimeError
              ? `${geladen.runtimeError.code ?? 'RUNTIME_ERROR'}: ${geladen.runtimeError.message ?? ''}`
              : 'Kategorie-Score null (z. B. NO_SCREENSHOTS beim Kaltstart)';
            console.warn(
              `[lighthouse] ${route} (${lauf}/${MESSLAEUFE}, Versuch ${versuch}/${maxVersuche}) unvollständig (${grund}).`
            );
            unvollstaendig = geladen;
            continue;
          }
          vollstaendig.push(geladen);
          break;
        }
      }

      // Median über die vollständigen Läufe; ohne einen vollständigen Lauf
      // greift der letzte unvollständige Bericht (fail-closed wie bisher),
      // und ganz ohne Bericht zählt der Route als Verstoß.
      const bericht = vollstaendig.length > 0 ? medianeWerte(vollstaendig) : unvollstaendig;
      if (!bericht) {
        verstoesze += 1;
        continue;
      }
      if (vollstaendig.length === 0) {
        console.warn(
          `[lighthouse] ${route}: kein vollständiger Lauf — ausgewertet wird der unvollständige Bericht.`
        );
      } else if (vollstaendig.length < MESSLAEUFE) {
        console.warn(
          `[lighthouse] ${route}: nur ${vollstaendig.length}/${MESSLAEUFE} vollständige Läufe — Median aus ${vollstaendig.length}.`
        );
      }
      const meldungen = pruefeBudgets(bericht, budget);
      console.log(
        `[lighthouse] ${route.padEnd(36)} Perf ${punkte(bericht, 'performance')} · A11y ${punkte(bericht, 'accessibility')} · SEO ${punkte(bericht, 'seo')} · LCP ${Math.round(bericht.audits['largest-contentful-paint']?.numericValue ?? 0)} ms · CLS ${bericht.audits['cumulative-layout-shift']?.numericValue ?? 0} · Median n=${vollstaendig.length}/${MESSLAEUFE}`
      );
      for (const meldung of meldungen) console.error(`  VERSTOSS ${route}: ${meldung}`);
      verstoesze += meldungen.length;
    }
  } finally {
    server.close();
    rmSync(temporaer, { recursive: true, force: true });
  }

  if (verstoesze > 0) {
    console.error(`[lighthouse] ${verstoesze} Budgetverstoß/-verstöße.`);
    process.exitCode = 1;
  } else {
    console.log('[lighthouse] Alle Budgets eingehalten.');
  }
}

if (process.argv[1] && /lighthouseGate\.ts$/.test(process.argv[1])) {
  haupt().catch((fehler: unknown) => {
    console.error(fehler);
    process.exitCode = 1;
  });
}
