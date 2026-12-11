/**
 * probes/drag-profile.mts — Profiling-Plan für die Frage, die dieses Audit
 * NICHT beantworten konnte: Wie lange braucht ein Frame, während ein Bauteil
 * gezogen wird, und wie viel davon ist Prüfung?
 *
 * Voraussetzungen (deshalb ist das Skript in der Auditumgebung nicht gelaufen):
 *
 *     npm ci
 *     npx playwright install chromium     # Browser-Download
 *     npm run build                       # erzeugt out/ (Static Export)
 *     npx tsx docs/research/planner-quality-audit/probes/drag-profile.mts
 *
 * Das Skript startet einen statischen Server auf `out/`, öffnet `/planer/` mit
 * einem eingesetzten 60-Knoten-Plan und zieht einen Knoten 2 Sekunden lang.
 * Während des Ziehens misst die Seite selbst:
 *
 *   - die Abstände zwischen aufeinanderfolgenden `requestAnimationFrame`-Ticks
 *   - `longtask`-Einträge des PerformanceObserver (> 50 ms Blockade)
 *
 * Ausgegeben werden p50/p95/Max der Frame-Abstände, die Zahl der Long Tasks und
 * die Zahl der während des Ziehens gerenderten Frames. Damit lässt sich die
 * Hypothese aus REPORT.md §4.2 prüfen, ohne den Produktivcode anzufassen:
 *
 *   Verdacht: Die Planprüfung läuft bei jeder Positionsänderung erneut
 *   (gemessene Funktionsdauer: 151 ms bei 55 Knoten). Erwartung, wenn das
 *   zutrifft: p95-Frame-Abstand im Bereich der Prüfdauer, mehrere Long Tasks
 *   pro Sekunde. Erwartung, wenn es nicht zutrifft: p95 deutlich unter 50 ms.
 *
 * Das Skript ändert keine Datei im Repository. Es schreibt auch keinen Plan
 * in den Browser-Speicher des Nutzers — es arbeitet in einem temporären
 * Browserprofil.
 */

import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { PLANNER_STORAGE_KEY } from '../../../../lib/storageKeys.ts';

const ROOT = resolve(new URL('../../../../', import.meta.url).pathname);
const OUT = join(ROOT, 'out');
const PORT = 4173;

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
};

function startServer(): Promise<ReturnType<typeof createServer>> {
  const server = createServer((request, response) => {
    const url = decodeURIComponent((request.url ?? '/').split('?')[0] ?? '/');
    let file = join(OUT, url);
    try {
      if (statSync(file).isDirectory()) file = join(file, 'index.html');
      if (!statSync(file).isFile()) throw new Error('not a file');
    } catch {
      response.statusCode = 404;
      response.end('not found');
      return;
    }
    response.setHeader('content-type', MIME[extname(file)] ?? 'application/octet-stream');
    createReadStream(file).pipe(response);
  });
  return new Promise((done) => server.listen(PORT, '127.0.0.1', () => done(server)));
}

/** 60-Knoten-Plan im gespeicherten Format (`{ state, version }`). */
function seedPlan() {
  const nodes: Array<Record<string, unknown>> = [
    { id: 'bat1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie', capacity: 200 } },
    { id: 'bus1', type: 'busbar', position: { x: 340, y: 0 }, data: { label: 'Plus', role: 'positive' } },
    { id: 'gnd1', type: 'busbar', position: { x: 340, y: 200 }, data: { label: 'Minus', role: 'negative' } },
  ];
  const edges: Array<Record<string, unknown>> = [
    {
      id: 'e-bat-bus',
      source: 'bat1',
      sourceHandle: 'plus',
      target: 'bus1',
      targetHandle: 'plus',
      data: { crossSection: 16, length: 0.5 },
    },
    {
      id: 'e-bat-gnd',
      source: 'bat1',
      sourceHandle: 'minus',
      target: 'gnd1',
      targetHandle: 'minus',
      data: { crossSection: 16, length: 0.5 },
    },
  ];
  for (let index = 0; index < 57; index += 1) {
    const id = `load${String(index).padStart(3, '0')}`;
    nodes.push({
      id,
      type: 'consumer',
      position: { x: 700 + (index % 6) * 220, y: Math.floor(index / 6) * 160 },
      data: { label: `Verbraucher ${index + 1}`, watts: 18, hours: 2 },
    });
    edges.push(
      {
        id: `e-plus-${id}`,
        source: 'bus1',
        sourceHandle: 'plus',
        target: id,
        targetHandle: 'plus',
        data: { crossSection: 2.5, length: 2 },
      },
      {
        id: `e-minus-${id}`,
        source: id,
        sourceHandle: 'minus',
        target: 'gnd1',
        targetHandle: 'minus',
        data: { crossSection: 2.5, length: 2 },
      }
    );
  }
  return {
    state: {
      viewMode: 'electric',
      season: 'summer',
      nodes,
      edges,
      waterNodes: [],
      waterEdges: [],
      isSidebarOpen: false,
      isInspectorOpen: false,
      backboneGrouping: false,
      guidedMode: false,
      detailLevel: 'detail',
    },
    version: 1,
  };
}

const server = await startServer();
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
  PLANNER_STORAGE_KEY,
  JSON.stringify(seedPlan()),
] as const);
const page = await context.newPage();

await page.goto(`http://127.0.0.1:${PORT}/planer/`, { waitUntil: 'networkidle' });
await page.waitForSelector('.react-flow__node', { timeout: 30_000 });

// Frame-Messung in der Seite starten.
await page.evaluate(() => {
  const state = { frames: [] as number[], longTasks: 0, measuring: false };
  (window as unknown as { __profile: typeof state }).__profile = state;
  let last = performance.now();
  const tick = (now: number) => {
    if (state.measuring) state.frames.push(now - last);
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  if ('PerformanceObserver' in window) {
    new PerformanceObserver((list) => {
      if (state.measuring) state.longTasks += list.getEntries().length;
    }).observe({ entryTypes: ['longtask'] });
  }
});

const node = page.locator('.react-flow__node').nth(3);
const box = await node.boundingBox();
if (!box) throw new Error('Kein Knoten sichtbar — Plan oder Ansicht prüfen.');

await page.evaluate(() => {
  (window as unknown as { __profile: { measuring: boolean } }).__profile.measuring = true;
});

const startX = box.x + box.width / 2;
const startY = box.y + box.height / 2;
await page.mouse.move(startX, startY);
await page.mouse.down();
for (let step = 0; step < 120; step += 1) {
  // 120 Schritte à 16 ms ≈ 2 s Ziehen mit je einem Pointer-Event.
  await page.mouse.move(startX + Math.sin(step / 8) * 120, startY + step * 1.5);
  await page.waitForTimeout(16);
}
await page.mouse.up();

const result = await page.evaluate(() => {
  const state = (
    window as unknown as { __profile: { frames: number[]; longTasks: number; measuring: boolean } }
  ).__profile;
  state.measuring = false;
  const sorted = [...state.frames].sort((a, b) => a - b);
  const at = (quantile: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * quantile))] ?? 0;
  return {
    frames: sorted.length,
    p50: at(0.5),
    p95: at(0.95),
    max: sorted.at(-1) ?? 0,
    longTasks: state.longTasks,
  };
});

console.log('drag-profile — 60-Knoten-Plan, 2 s Ziehen, Viewport 1440×900');
console.log(`Frames gemessen: ${result.frames}`);
console.log(`Frame-Abstand p50: ${result.p50.toFixed(1)} ms`);
console.log(`Frame-Abstand p95: ${result.p95.toFixed(1)} ms`);
console.log(`Frame-Abstand max: ${result.max.toFixed(1)} ms`);
console.log(`Long Tasks (> 50 ms): ${result.longTasks}`);

await browser.close();
server.close();
