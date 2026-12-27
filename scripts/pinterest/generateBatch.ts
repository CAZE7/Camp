/**
 * scripts/pinterest/generateBatch.ts — Deterministic generator CLI that builds
 * the DACH Pinterest `PublishBatchInput` JSON from `lib/seo/pins.manifest.json`
 * and `lib/pinterest/dachCatalog.ts`.
 *
 * Usage:
 *   npm run pinterest:generate-batch
 *   npm run pinterest:generate-batch -- --out docs/marketing/pinterest-dach-launch-batch.json
 *   npm run pinterest:generate-batch -- --check
 *   npm run pinterest:generate-batch -- --stdout
 *
 * Performs zero Pinterest API calls and zero network writes.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { buildDachPublishBatch, DEFAULT_DACH_BATCH_PATH, serializePublishBatch } from '@/lib/pinterest';

export interface GenerateBatchCliIo {
  log: (line: string) => void;
  error: (line: string) => void;
  cwd?: string;
}

interface ParsedGeneratorArgs {
  outPath: string;
  check: boolean;
  stdout: boolean;
}

export function parseGeneratorArgs(argv: readonly string[]): ParsedGeneratorArgs {
  let outPath = DEFAULT_DACH_BATCH_PATH;
  let check = false;
  let stdout = false;

  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--check') {
      check = true;
    } else if (token === '--stdout') {
      stdout = true;
    } else if (token === '--out') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('Missing value for --out <path>.');
      }
      outPath = next;
      i += 1;
    } else if (token?.startsWith('--')) {
      throw new Error(`Unknown option "${token}". Supported options: --out <path>, --check, --stdout.`);
    }
  }

  return { outPath, check, stdout };
}

export function runGenerateBatchCli(argv: readonly string[], io: GenerateBatchCliIo): number {
  try {
    const { outPath, check, stdout } = parseGeneratorArgs(argv);
    const batch = buildDachPublishBatch();
    const serialized = serializePublishBatch(batch);

    if (stdout) {
      io.log(serialized.trimEnd());
      return 0;
    }

    const targetPath = resolve(io.cwd ?? process.cwd(), outPath);

    if (check) {
      if (!existsSync(targetPath)) {
        io.error(
          `Batch file "${outPath}" does not exist. Run "npm run pinterest:generate-batch" to generate it.`
        );
        return 1;
      }
      const existing = readFileSync(targetPath, 'utf8');
      if (existing !== serialized) {
        io.error(
          `Batch file "${outPath}" is out of date with lib/seo/pins.manifest.json. Run "npm run pinterest:generate-batch" to regenerate it.`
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
