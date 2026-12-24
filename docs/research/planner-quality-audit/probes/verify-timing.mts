/**
 * probes/verify-timing.mts — Laufzeit der Planprüfung in Abhängigkeit von der
 * Plangröße.
 *
 * Ausführen (aus dem Repository-Wurzelverzeichnis):
 *
 *     npx tsx docs/research/planner-quality-audit/probes/verify-timing.mts
 *
 * Was hier gemessen wird
 * ----------------------
 * Die reine Funktion `verificationReportFor(...)` (die der Planner bei jeder
 * Planänderung aufruft) in **Node**, ohne DOM, ohne React, ohne Browser.
 * Gemessen wird die Wanduhr um den Funktionsaufruf (`performance.now()`),
 * nach zwei Aufwärmläufen, fünf Wiederholungen je Größe; ausgegeben werden
 * Minimum, Median und Maximum.
 *
 * Was hier NICHT gemessen wird
 * ----------------------------
 * - keine Browser-Frame-Zeit, keine Long Tasks, kein Layout/Paint
 * - keine React-Renderzeit (kein Profiler, keine Komponenten)
 * - keine Wirkung auf den Drag (dafür siehe REPORT.md §4.2, Testplan)
 *
 * Die Zahlen sind eine Obergrenze für den Rechenanteil, nicht die Antwort auf
 * die Frage „ruckelt das Ziehen?“. Diese Antwort braucht den Browser.
 *
 * Die Pläne werden im Skript erzeugt: eine Batterie speist über Sicherung und
 * Plus-Sammelschiene n Verbraucher; jeder Verbraucher hat eine eigene Plus- und
 * Minusleitung, der Minuspfad läuft über einen Shunt. Es ist damit ein
 * gültiger, aber bewusst einförmiger Plan — kein Referenzplan.
 */

import { performance } from 'node:perf_hooks';
import {
  verificationReportFor,
  verificationWarnings,
} from '../../../../components/planner/utils/verificationWarnings.ts';
import { fixtureEdge, fixtureNode, houseBattery } from '../../../../lib/verify/planFixtures.ts';

type Plan = { nodes: ReturnType<typeof fixtureNode>[]; edges: ReturnType<typeof fixtureEdge>[] };

/** Stern-Plan mit `consumers` Verbrauchern. */
function makePlan(consumers: number): Plan {
  const nodes: Plan['nodes'] = [
    houseBattery('bat1', 200, 15),
    fixtureNode('fuse1', 'fuse', { label: 'Hauptsicherung', amps: 100 }),
    fixtureNode('bus-plus', 'busbar', { label: 'Plus-Verteilung', role: 'positive' }),
    fixtureNode('bus-minus', 'busbar', { label: 'Minus-Verteilung', role: 'negative' }),
    fixtureNode('shunt1', 'shunt', { label: 'Shunt', maxAmps: 200 }),
  ];
  const edges: Plan['edges'] = [
    fixtureEdge('e-bat-fuse', 'bat1', 'plus', 'fuse1', 'plus', { crossSection: 16, length: 0.6 }),
    fixtureEdge('e-fuse-bus', 'fuse1', 'plus', 'bus-plus', 'plus', { crossSection: 16, length: 0.6 }),
    fixtureEdge('e-bat-minus-shunt', 'bat1', 'minus', 'shunt1', 'minus', {
      crossSection: 16,
      length: 0.6,
    }),
    fixtureEdge('e-shunt-minus', 'shunt1', 'minus', 'bus-minus', 'minus', {
      crossSection: 16,
      length: 0.6,
    }),
  ];

  for (let index = 0; index < consumers; index += 1) {
    const id = `load${String(index).padStart(3, '0')}`;
    nodes.push(fixtureNode(id, 'consumer', { label: `Verbraucher ${index + 1}`, watts: 24, hours: 2 }));
    edges.push(
      fixtureEdge(`e-plus-${id}`, 'bus-plus', 'plus', id, 'plus', { crossSection: 2.5, length: 2.5 }),
      fixtureEdge(`e-minus-${id}`, id, 'minus', 'bus-minus', 'minus', { crossSection: 2.5, length: 2.5 })
    );
  }

  return { nodes, edges };
}

/** Median einer Liste (sortiert eine Kopie). */
function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!;
}

const SIZES = [10, 50, 100, 250] as const;
const WARMUP = 2;
const REPETITIONS = 5;

console.log('verify-timing — verificationReportFor() in Node');
console.log(`Aufwärmläufe: ${WARMUP} · Wiederholungen: ${REPETITIONS} · Node ${process.version}`);
console.log('');

const results: Array<{
  size: number;
  nodes: number;
  edges: number;
  min: number;
  med: number;
  max: number;
  warnings: number;
}> = [];

for (const size of SIZES) {
  const plan = makePlan(size);
  // Aufwärmen: JIT, Caches, Lazy-Importe der Engine.
  for (let index = 0; index < WARMUP; index += 1) {
    verificationReportFor(plan.nodes, plan.edges);
  }

  const samples: number[] = [];
  let warningCount = 0;
  for (let index = 0; index < REPETITIONS; index += 1) {
    const started = performance.now();
    const report = verificationReportFor(plan.nodes, plan.edges);
    samples.push(performance.now() - started);
    warningCount = verificationWarnings(report).length;
  }

  results.push({
    size,
    nodes: plan.nodes.length,
    edges: plan.edges.length,
    min: Math.min(...samples),
    med: median(samples),
    max: Math.max(...samples),
    warnings: warningCount,
  });
}

console.log('Verbraucher | Knoten | Kanten | Min (ms) | Median (ms) | Max (ms) | Befunde');
for (const row of results) {
  console.log(
    `${String(row.size).padStart(11)} | ${String(row.nodes).padStart(6)} | ${String(row.edges).padStart(6)} | ${row.min
      .toFixed(1)
      .padStart(8)} | ${row.med.toFixed(1).padStart(11)} | ${row.max.toFixed(1).padStart(8)} | ${String(
      row.warnings
    ).padStart(7)}`
  );
}

const smallest = results[0]!;
const largest = results.at(-1)!;
console.log('');
console.log(
  `Wachstum ${smallest.size} → ${largest.size} Verbraucher: ${(largest.med / smallest.med).toFixed(1)}× (${smallest.med.toFixed(
    1
  )} ms → ${largest.med.toFixed(1)} ms)`
);
console.log('');
console.log('Einordnung: Ein 60-Hz-Frame hat 16,7 ms Budget für ALLES (React, Layout, Paint).');
console.log('Diese Zahlen sind reine Rechenzeit der Prüfung in Node — im Browser kommt Rendern hinzu.');
