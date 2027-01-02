/**
 * scripts/pinterest/generateBatch.ts — Deterministic generator CLI that builds
 * the DACH Pinterest `PublishBatchInput` JSON or Business Hub Bulk Create CSV
 * from `lib/seo/pins.manifest.json` and `lib/pinterest/dachCatalog.ts`.
 *
 * Usage:
 *   npm run pinterest:generate-batch
 *   npm run pinterest:generate-batch -- --out docs/marketing/pinterest-dach-launch-batch.json
 *   npm run pinterest:generate-batch -- --check
 *   npm run pinterest:generate-batch -- --stdout
 *   npm run pinterest:generate-batch -- --csv
 *   npm run pinterest:generate-batch -- --csv --check
 *   npm run pinterest:generate-batch -- --csv --out docs/marketing/pinterest-dach-launch-batch.csv
 *   npm run pinterest:generate-batch -- --csv --stdout
 *   npm run pinterest:generate-batch -- --csv --start-date 2026-05-01
 *   npm run pinterest:generate-batch -- --csv --start-date 2026-05-01 --cadence playbook
 *   npm run pinterest:generate-batch -- --csv --start-date 2026-05-01 --wave 1 --stdout
 *
 * Performs zero Pinterest API calls and zero network writes.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  buildDachPublishBatch,
  CSV_PUBLISH_CADENCES,
  DEFAULT_DACH_BATCH_PATH,
  DEFAULT_DACH_CSV_PATH,
  serializePublishBatch,
  serializePublishBatchCsv,
  serializePublishBatchCsvWaves,
  type CsvPublishCadence,
} from '@/lib/pinterest';

export interface GenerateBatchCliIo {
  log: (line: string) => void;
  error: (line: string) => void;
  cwd?: string;
}

interface ParsedGeneratorArgs {
  outPath: string;
  check: boolean;
  stdout: boolean;
  csv: boolean;
  startDate?: string;
  cadence?: CsvPublishCadence;
  wave?: number;
}

function isCsvPublishCadence(value: string): value is CsvPublishCadence {
  return (CSV_PUBLISH_CADENCES as readonly string[]).includes(value);
}

function buildWaveOutPath(outPath: string, waveNumber: number): string {
  const ext = extname(outPath);
  if (ext) {
    return `${outPath.slice(0, -ext.length)}-wave-${waveNumber}${ext}`;
  }
  return `${outPath}-wave-${waveNumber}.csv`;
}

export function parseGeneratorArgs(argv: readonly string[]): ParsedGeneratorArgs {
  let explicitOutPath: string | undefined;
  let check = false;
  let stdout = false;
  let csv = false;
  let startDate: string | undefined;
  let cadence: CsvPublishCadence | undefined;
  let wave: number | undefined;

  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--check') {
      check = true;
    } else if (token === '--stdout') {
      stdout = true;
    } else if (token === '--csv') {
      csv = true;
    } else if (token === '--out') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('Missing value for --out <path>.');
      }
      explicitOutPath = next;
      i += 1;
    } else if (token === '--start-date') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('Missing value for --start-date <YYYY-MM-DD>.');
      }
      startDate = next;
      i += 1;
    } else if (token === '--cadence') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error(`Missing value for --cadence <${CSV_PUBLISH_CADENCES.join('|')}>.`);
      }
      if (!isCsvPublishCadence(next)) {
        throw new Error(
          `Invalid --cadence "${next}". Supported cadences: ${CSV_PUBLISH_CADENCES.join(', ')}.`
        );
      }
      cadence = next;
      i += 1;
    } else if (token === '--wave') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('Missing value for --wave <N>.');
      }
      if (!/^[1-9]\d*$/.test(next)) {
        throw new Error(`Invalid --wave "${next}". Expected a positive integer (1, 2, ...).`);
      }
      wave = Number(next);
      i += 1;
    } else if (token?.startsWith('--')) {
      throw new Error(
        'Unknown option "' +
          token +
          '". Supported options: --csv, --out <path>, --check, --stdout, --start-date <YYYY-MM-DD>, --cadence <playbook|daily|every-2-days>, --wave <N>.'
      );
    }
  }

  if ((startDate !== undefined || cadence !== undefined || wave !== undefined) && !csv) {
    throw new Error('--start-date, --cadence, and --wave are only supported together with --csv.');
  }
  if (cadence !== undefined && startDate === undefined) {
    throw new Error('--cadence requires --start-date <YYYY-MM-DD>.');
  }
  if (wave !== undefined && startDate === undefined) {
    throw new Error('--wave requires --start-date <YYYY-MM-DD>.');
  }

  const outPath = explicitOutPath ?? (csv ? DEFAULT_DACH_CSV_PATH : DEFAULT_DACH_BATCH_PATH);
  return {
    outPath,
    check,
    stdout,
    csv,
    ...(startDate !== undefined ? { startDate } : {}),
    ...(cadence !== undefined ? { cadence } : {}),
    ...(wave !== undefined ? { wave } : {}),
  };
}

export function runGenerateBatchCli(argv: readonly string[], io: GenerateBatchCliIo): number {
  try {
    const { outPath, check, stdout, csv, startDate, cadence, wave } = parseGeneratorArgs(argv);
    const batch = buildDachPublishBatch();
    const cwd = io.cwd ?? process.cwd();

    if (csv && startDate !== undefined) {
      const waves = serializePublishBatchCsvWaves(batch, {
        startDate,
        ...(cadence !== undefined ? { cadence } : {}),
      });

      if (wave !== undefined) {
        if (wave < 1 || wave > waves.length) {
          io.error(
            `Invalid --wave ${wave}: schedule has ${waves.length} wave${waves.length === 1 ? '' : 's'} (valid range: 1..${waves.length}).`
          );
          return 1;
        }
        const selectedWave = waves[wave - 1]!;
        if (stdout) {
          io.log(selectedWave.csv.trimEnd());
          return 0;
        }

        const waveOutPath = waves.length > 1 ? buildWaveOutPath(outPath, selectedWave.waveNumber) : outPath;
        const targetPath = resolve(cwd, waveOutPath);
        if (check) {
          if (!existsSync(targetPath)) {
            io.error(`Wave file "${waveOutPath}" does not exist.`);
            return 1;
          }
          if (readFileSync(targetPath, 'utf8') !== selectedWave.csv) {
            io.error(`Wave file "${waveOutPath}" is out of date with lib/seo/pins.manifest.json.`);
            return 1;
          }
          io.log(
            `OK: ${waveOutPath} is up to date (wave ${selectedWave.waveNumber}/${selectedWave.totalWaves}, ${selectedWave.startDate}..${selectedWave.endDate}, ${selectedWave.pinCount} pins).`
          );
          return 0;
        }

        mkdirSync(dirname(targetPath), { recursive: true });
        writeFileSync(targetPath, selectedWave.csv, 'utf8');
        io.log(
          `Generated ${waveOutPath} (wave ${selectedWave.waveNumber}/${selectedWave.totalWaves}, ${selectedWave.startDate}..${selectedWave.endDate}, ${selectedWave.pinCount} pins).`
        );
        return 0;
      }

      if (waves.length > 1) {
        if (stdout) {
          io.error(
            `Scheduled export spans ${waves.length} waves (Pinterest Bulk Create CSV allows at most 30 days per upload). Select a single wave with --wave <1..${waves.length}> when using --stdout, or omit --stdout to write wave files.`
          );
          return 1;
        }

        if (check) {
          for (const currentWave of waves) {
            const waveOutPath = buildWaveOutPath(outPath, currentWave.waveNumber);
            const targetPath = resolve(cwd, waveOutPath);
            if (!existsSync(targetPath)) {
              io.error(`Wave file "${waveOutPath}" does not exist.`);
              return 1;
            }
            if (readFileSync(targetPath, 'utf8') !== currentWave.csv) {
              io.error(`Wave file "${waveOutPath}" is out of date with lib/seo/pins.manifest.json.`);
              return 1;
            }
          }
          for (const currentWave of waves) {
            const waveOutPath = buildWaveOutPath(outPath, currentWave.waveNumber);
            io.log(
              `OK: ${waveOutPath} is up to date (wave ${currentWave.waveNumber}/${currentWave.totalWaves}, ${currentWave.startDate}..${currentWave.endDate}, ${currentWave.pinCount} pins).`
            );
          }
          return 0;
        }

        for (const currentWave of waves) {
          const waveOutPath = buildWaveOutPath(outPath, currentWave.waveNumber);
          const targetPath = resolve(cwd, waveOutPath);
          mkdirSync(dirname(targetPath), { recursive: true });
          writeFileSync(targetPath, currentWave.csv, 'utf8');
          io.log(
            `Generated ${waveOutPath} (wave ${currentWave.waveNumber}/${currentWave.totalWaves}, ${currentWave.startDate}..${currentWave.endDate}, ${currentWave.pinCount} pins).`
          );
        }
        return 0;
      }

      const singleWave = waves[0];
      const serializedSingle = singleWave ? singleWave.csv : serializePublishBatchCsv(batch, { startDate });
      if (stdout) {
        io.log(serializedSingle.trimEnd());
        return 0;
      }

      const targetPath = resolve(cwd, outPath);
      if (check) {
        if (!existsSync(targetPath)) {
          io.error(`Batch file "${outPath}" does not exist.`);
          return 1;
        }
        if (readFileSync(targetPath, 'utf8') !== serializedSingle) {
          io.error(`Batch file "${outPath}" is out of date with lib/seo/pins.manifest.json.`);
          return 1;
        }
        io.log(`OK: ${outPath} is up to date (${batch.boards.length} boards, ${batch.pins.length} pins).`);
        return 0;
      }

      mkdirSync(dirname(targetPath), { recursive: true });
      writeFileSync(targetPath, serializedSingle, 'utf8');
      if (singleWave) {
        io.log(
          `Generated ${outPath} (wave 1/1, ${singleWave.startDate}..${singleWave.endDate}, ${singleWave.pinCount} pins).`
        );
      } else {
        io.log(`Generated ${outPath} (${batch.boards.length} boards, ${batch.pins.length} pins).`);
      }
      return 0;
    }

    const serialized = csv ? serializePublishBatchCsv(batch) : serializePublishBatch(batch);
    const regenCommand = csv
      ? 'npm run pinterest:generate-batch -- --csv'
      : 'npm run pinterest:generate-batch';

    if (stdout) {
      io.log(serialized.trimEnd());
      return 0;
    }

    const targetPath = resolve(cwd, outPath);

    if (check) {
      if (!existsSync(targetPath)) {
        io.error(`Batch file "${outPath}" does not exist. Run "${regenCommand}" to generate it.`);
        return 1;
      }
      const existing = readFileSync(targetPath, 'utf8');
      if (existing !== serialized) {
        io.error(
          `Batch file "${outPath}" is out of date with lib/seo/pins.manifest.json. Run "${regenCommand}" to regenerate it.`
        );
        return 1;
      }
      io.log(`OK: ${outPath} is up to date (${batch.boards.length} boards, ${batch.pins.length} pins).`);
      return 0;
    }

    mkdirSync(dirname(targetPath), { recursive: true });
    writeFileSync(targetPath, serialized, 'utf8');
    io.log(`Generated ${outPath} (${batch.boards.length} boards, ${batch.pins.length} pins).`);
    return 0;
  } catch (err) {
    io.error(err instanceof Error ? err.message : String(err));
    return 1;
  }
}

const isCli = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCli) {
  process.exitCode = runGenerateBatchCli(process.argv, {
    log: (line) => {
      process.stdout.write(`${line}\n`);
    },
    error: (line) => {
      process.stderr.write(`${line}\n`);
    },
  });
}
