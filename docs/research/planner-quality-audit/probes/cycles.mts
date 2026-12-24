/**
 * probes/cycles.mts — Klassifiziert die von madge gemeldeten Modulzyklen:
 * reiner Typzyklus, Zyklus mit Typkante oder echter Laufzeitzyklus.
 *
 * Ausführen (aus dem Repository-Wurzelverzeichnis):
 *
 *     npx tsx docs/research/planner-quality-audit/probes/cycles.mts
 *
 * Die Zyklusliste unten ist die wörtliche Ausgabe von
 *
 *     npx madge@8 --circular --extensions ts,tsx --ts-config tsconfig.json components store lib app
 *
 * (702 Dateien, 10 Zyklen, Stand 2026-12-01). madge selbst hängt nicht im
 * Repository; das Skript prüft deshalb die *Bewertung* der Zyklen, nicht ihre
 * Auffindung: Es liest für jede Kante, ob der Import ein Wertimport oder ein
 * reiner Typimport ist.
 *
 * Warum das zählt: Ein Zyklus, den mindestens eine Typkante schließt, erzeugt
 * zur Laufzeit keine Initialisierungsreihenfolge — `import type` ist nach dem
 * Transpilieren weg. Er bleibt ein Strukturproblem, ist aber kein
 * Laufzeitrisiko. Nur ein Zyklus, in dem JEDE Kante ein Wertimport ist, kann
 * zur Laufzeit „undefined“ liefern.
 */

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

/** Wörtliche madge-Ausgabe (Reihenfolge wie dort). */
const CYCLES: string[][] = [
  ['lib/domain/cableEdgeData.ts', 'lib/electricalGraph/intent.ts', 'lib/autoWire/primitives.ts'],
  ['lib/verify/types.ts', 'lib/verify/rootCauses.ts', 'lib/verify/events.ts', 'lib/verify/rules.ts'],
  ['lib/verify/types.ts', 'lib/verify/rootCauses.ts', 'lib/verify/events.ts'],
  ['lib/verify/types.ts', 'lib/verify/rootCauses.ts'],
  ['components/edges/utils/pathfinding.ts', 'components/edges/utils/pathUtils.ts'],
  ['lib/routing/diagnostic/hooks.ts', 'lib/routing/diagnostic/index.ts'],
  ['components/edges/CableEdge.tsx', 'components/edges/utils/voltageDrop.ts'],
  [
    'store/usePlannerStore.ts',
    'store/slices/graphInternals.ts',
    'store/slices/types.ts',
    'components/edges/WaterPipeEdge.tsx',
  ],
  [
    'components/edges/CableEdge.tsx',
    'store/usePlannerStore.ts',
    'store/slices/graphSlice.ts',
    'components/planner/templates.ts',
  ],
  ['components/planner/utils/verificationWarnings.ts', 'components/planner/hooks/useLiveValidation.ts'],
];

type ImportKind = 'value' | 'type';

/** Kandidatenpfade für einen Import-Specifier (ohne/mit Endung, index). */
function candidates(fromFile: string, specifier: string): string[] {
  const base = normalize(join(dirname(fromFile), specifier));
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`];
}

/** Alle Importe einer Datei: Zielpfad und Art (Wert/Typ). */
function importsOf(file: string): Array<{ specifier: string; kind: ImportKind }> {
  const source = readFileSync(join(ROOT, file), 'utf8');
  const result: Array<{ specifier: string; kind: ImportKind }> = [];
  // `import ... from 'x'` UND `export ... from 'x'` (Re-Export ist eine
  // Wertabhängigkeit). Beides inkl. mehrzeiliger Klauseln.
  const pattern = /(?:import|export)\s+(type\s+)?([\s\S]*?)\s*from\s*['"]([^'"]+)['"]/g;
  for (const match of source.matchAll(pattern)) {
    const isTypeImport = Boolean(match[1]);
    const clause = match[2] ?? '';
    // `import { type A, type B } from` ist ebenfalls ein Typimport.
    const named = clause.match(/\{([\s\S]*?)\}/)?.[1] ?? '';
    const specifiers = named
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
    const allNamedAreTypes = specifiers.length > 0 && specifiers.every((entry) => entry.startsWith('type '));
    const hasDefaultOrDefaultNamespace =
      /^[A-Za-z_$][\w$]*\s*(,|$)/.test(clause.trim()) || clause.includes('* as');
    const kind: ImportKind =
      isTypeImport || (!hasDefaultOrDefaultNamespace && allNamedAreTypes) ? 'type' : 'value';
    result.push({ specifier: match[3]!, kind });
  }
  return result;
}

function edgeKind(fromFile: string, toFile: string): ImportKind | 'no-import' {
  const target = normalize(toFile);
  const kinds = importsOf(fromFile)
    .filter((entry) => candidates(fromFile, entry.specifier).map(normalize).includes(target))
    .map((entry) => entry.kind);
  if (kinds.length === 0) return 'no-import';
  return kinds.includes('value') ? 'value' : 'type';
}

function isLayeringViolation(fromFile: string, toFile: string): boolean {
  return fromFile.startsWith('store/') && toFile.startsWith('components/');
}

let runtimeCycles = 0;
let typeClosedCycles = 0;
let layeringViolations = 0;
const problems: string[] = [];

console.log('cycles — Bewertung der madge-Zyklen (702 Dateien, 10 Zyklen)\n');

CYCLES.forEach((cycle, index) => {
  const edges = cycle.map((from, position) => ({
    from,
    to: cycle[(position + 1) % cycle.length]!,
  }));
  const classified = edges.map((edge) => ({ ...edge, kind: edgeKind(edge.from, edge.to) }));
  const runtime = classified.every((edge) => edge.kind === 'value');
  const unreachable = classified.filter((edge) => edge.kind === 'no-import');
  if (runtime) runtimeCycles += 1;
  else typeClosedCycles += 1;

  console.log(`Zyklus ${index + 1}: ${cycle.join(' > ')}`);
  for (const edge of classified) {
    const flag = isLayeringViolation(edge.from, edge.to) ? '   <-- Schichtverstoß store → components' : '';
    if (isLayeringViolation(edge.from, edge.to) && edge.kind === 'value') layeringViolations += 1;
    console.log(`    ${edge.kind.padEnd(9)} ${edge.from} → ${edge.to}${flag}`);
  }
  console.log(
    `    Verdikt: ${runtime ? 'LAUFZEITZYKLUS' : 'durch Typkante geschlossen (kein Laufzeitzyklus)'}`
  );
  if (unreachable.length > 0) {
    problems.push(
      `Zyklus ${index + 1}: Kante ohne auflösbaren Import (${unreachable.map((edge) => edge.from).join(', ')})`
    );
  }
  console.log('');
});

console.log(`Zyklen gesamt: ${CYCLES.length}`);
console.log(`  echte Laufzeitzyklen: ${runtimeCycles}`);
console.log(`  durch Typkante geschlossen: ${typeClosedCycles}`);
console.log(`  Wertimport-Kanten store → components (Schichtverstoß): ${layeringViolations}`);
if (problems.length > 0) {
  console.log('\nHinweise:');
  for (const problem of problems) console.log(`  - ${problem}`);
}
if (!existsSync(join(ROOT, 'store'))) {
  console.log(
    '\nWarnung: Wurzelverzeichnis nicht gefunden — bitte aus dem Repository-Wurzelverzeichnis starten.'
  );
}
