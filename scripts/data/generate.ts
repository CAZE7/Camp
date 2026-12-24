/**
 * scripts/data/generate.ts — Erzeugt die maschinenlesbaren JSON-Datensätze
 * unter `public/data/`, damit `next build` sie unverändert nach `out/data/`
 * exportiert.
 *
 * Aufruf:
 *   npm run data:generate
 *   (läuft automatisch als erster Schritt in `npm run build`)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { DATA_FILE_NAMES, buildAllDatasets, resolveBuildId } from './datasets';

const OUTPUT_DIR = join(process.cwd(), 'public', 'data');

function main(): void {
  const buildId = resolveBuildId();
  const datasets = buildAllDatasets(buildId);

  mkdirSync(OUTPUT_DIR, { recursive: true });

  for (const fileName of DATA_FILE_NAMES) {
    const targetPath = join(OUTPUT_DIR, fileName);
    const json = `${JSON.stringify(datasets[fileName], null, 2)}\n`;
    writeFileSync(targetPath, json, 'utf8');
  }

  process.stdout.write(
    `data:generate: ${DATA_FILE_NAMES.length} Datensätze nach public/data/ geschrieben (buildId=${buildId}).\n`
  );
}

main();
