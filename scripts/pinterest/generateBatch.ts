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
 *
 * Performs zero Pinterest API calls and zero network writes.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  buildDachPublishBatch,
  CSV_PUBLISH_CADENCES,
  DEFAULT_DACH_BATCH_PATH,
  DEFAULT_DACH_CSV_PATH,
  serializePublishBatch,
  serializePublishBatchCsv,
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
}

function isCsvPublishCadence(value: string): value is CsvPublishCadence {
  return (CSV_PUBLISH_CADENCES as readonly string[]).includes(value);
}

export function parseGeneratorArgs(argv: readonly string[]): ParsedGeneratorArgs {
  let explicitOutPath: string | undefined;
  let check = false;
  let stdout = false;
  let csv = false;
  let startDate: string | undefined;
  let cadence: CsvPublishCadence | undefined;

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
    } else if (token?.startsWith('--')) {
      throw new Error(
        'Unknown option "' +
          token +
          '". Supported options: --csv, --out <path>, --check, --stdout, --start-date <YYYY-MM-DD>, --cadence <playbook|daily|every-2-days>.'
      );
    }
  }

  if ((startDate !== undefined || cadence !== undefined) && !csv) {
    throw new Error('--start-date and --cadence are only supported together with --csv.');
  }
  if (cadence !== undefined && startDate === undefined) {
    throw new Error('--cadence requires --start-date <YYYY-MM-DD>.');
  }

  const outPath = explicitOutPath ?? (csv ? DEFAULT_DACH_CSV_PATH : DEFAULT_DACH_BATCH_PATH);
  return {
    outPath,
    check,
    stdout,
    csv,
    ...(startDate !== undefined ? { startDate } : {}),
    ...(cadence !== undefined ? { cadence } : {}),
  };
}

export function runGenerateBatchCli(argv: readonly string[], io: GenerateBatchCliIo): number {
  try {
    const { outPath, check, stdout, csv, startDate, cadence } = parseGeneratorArgs(argv);
    const batch = buildDachPublishBatch();
    const serialized = csv
      ? serializePublishBatchCsv(batch, {
          ...(startDate !== undefined ? { startDate } : {}),
          ...(cadence !== undefined ? { cadence } : {}),
        })
      : serializePublishBatch(batch);
    const regenCommand = csv
      ? 'npm run pinterest:generate-batch -- --csv'
      : 'npm run pinterest:generate-batch';

    if (stdout) {
      io.log(serialized.trimEnd());
      return 0;
    }

    const targetPath = resolve(io.cwd ?? process.cwd(), outPath);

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
