import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_DACH_BATCH_PATH,
  DEFAULT_DACH_CSV_PATH,
  REQUIRED_COMPOSIO_TOOLS,
  REQUIRED_OAUTH_SCOPES,
  type CreateBoardPayload,
  type CreatePinPayload,
  type PinterestAccountAnalyticsQuery,
  type PinterestAnalyticsQuery,
  type PinterestTransport,
  type UpdateBoardPayload,
} from '@/lib/pinterest';

import { runGenerateBatchCli } from './generateBatch';
import { runPinterestCli } from './publish';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pinterest-cli-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('scripts/pinterest/publish.ts CLI', () => {
  it('verifies composio:PINTEREST catalog and OAuth scopes', async () => {
    const logs: string[] = [];
    const errors: string[] = [];

    const catalogOk = await runPinterestCli(
      ['node', 'publish.ts', 'verify-catalog', '--tools', REQUIRED_COMPOSIO_TOOLS.join(',')],
      { log: (l) => logs.push(l), error: (e) => errors.push(e) }
    );
    expect(catalogOk).toBe(0);
    expect(JSON.parse(logs[0] ?? '{}')).toMatchObject({ ready: true });

    const catalogMissing = await runPinterestCli(
      ['node', 'publish.ts', 'verify-catalog', '--tools', 'GET_PROFILE,LIST_BOARDS'],
      { log: (l) => logs.push(l), error: (e) => errors.push(e) }
    );
    expect(catalogMissing).toBe(1);

    const scopesOk = await runPinterestCli(
      ['node', 'publish.ts', 'verify-scopes', '--scopes', REQUIRED_OAUTH_SCOPES.join(',')],
      { log: (l) => logs.push(l), error: (e) => errors.push(e) }
    );
    expect(scopesOk).toBe(0);

    const scopesForbidden = await runPinterestCli(
      ['node', 'publish.ts', 'verify-scopes', '--scopes', `${REQUIRED_OAUTH_SCOPES.join(',')},ads:write`],
      { log: (l) => logs.push(l), error: (e) => errors.push(e) }
    );
    expect(scopesForbidden).toBe(1);
    expect(errors).toEqual([]);
  });

  it('runs offline dry-run with zero writes and executes approved publish with JSONL logging', async () => {
    const dir = createTempDir();
    const batchPath = join(dir, 'batch.json');
    const logPath = join(dir, 'logs', 'publish.jsonl');

    writeFileSync(
      batchPath,
      JSON.stringify({
        boards: [{ name: 'Camper 12V Elektrik', privacy: 'PUBLIC' }],
        pins: [
          {
            boardName: 'Camper 12V Elektrik',
            title: '12V Schaltplan',
            description: 'Kostenloser Schaltplan-Planer.',
            destinationUrl:
              'https://12v-planer.de/planer/?utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
            imageUrl: 'https://12v-planer.de/pins/schaltplan-checkliste.png',
          },
          {
            boardName: 'Camper 12V Elektrik',
            title: 'Dach-Planer',
            description: 'Solarpanels auf dem Camper-Dach planen.',
            destinationUrl:
              'https://12v-planer.de/tools/dach/?utm_source=pinterest&utm_medium=organic&utm_campaign=dach-heizung-rechner',
            imageUrl: 'https://12v-planer.de/pins/rechner-solaranlage.png',
          },
        ],
      }),
      'utf8'
    );

    const dryLogs: string[] = [];
    const dryErrors: string[] = [];
    const dryCode = await runPinterestCli(
      [
        'node',
        'publish.ts',
        'dry-run',
        '--batch',
        batchPath,
        '--offline',
        '--max-pins',
        '1',
        '--pace-ms',
        '0',
      ],
      { log: (l) => dryLogs.push(l), error: (e) => dryErrors.push(e), env: {} }
    );
    expect(dryCode).toBe(0);
    expect(dryErrors).toEqual([]);

    const dryOutput = JSON.parse(dryLogs[0] ?? '{}') as {
      mode: string;
      writesPerformed: number;
      plan: { planDigest: string; pinsToPublish: unknown[]; deferredPins: unknown[] };
    };
    expect(dryOutput.mode).toBe('dry-run');
    expect(dryOutput.writesPerformed).toBe(0);
    expect(dryOutput.plan.pinsToPublish).toHaveLength(1);
    expect(dryOutput.plan.deferredPins).toHaveLength(1);

    // Reject publish without --approve / --approved-by
    const missingApprovalErrors: string[] = [];
    const unapprovedCode = await runPinterestCli(['node', 'publish.ts', 'publish', '--batch', batchPath], {
      log: () => undefined,
      error: (e) => missingApprovalErrors.push(e),
      env: { PINTEREST_ACCESS_TOKEN: 'runtime-token' },
    });
    expect(unapprovedCode).toBe(1);
    expect(missingApprovalErrors[0]).toContain('Explicit human approval');

    // Execute approved publish with mock transport
    const transport: PinterestTransport = {
      listBoards: vi.fn(() => Promise.resolve([])),
      listPins: vi.fn(() => Promise.resolve([])),
      createBoard: vi.fn((payload: CreateBoardPayload) =>
        Promise.resolve({ id: 'board-101', name: payload.name, privacy: payload.privacy })
      ),
      updateBoard: vi.fn((id: string, payload: UpdateBoardPayload) =>
        Promise.resolve({ id, name: payload.name ?? 'Board' })
      ),
      createPin: vi.fn((payload: CreatePinPayload) =>
        Promise.resolve({ id: 'pin-202', boardId: payload.boardId, title: payload.title, link: payload.link })
      ),
      getAccountAnalytics: vi.fn((query: PinterestAccountAnalyticsQuery) =>
        Promise.resolve({
          startDate: query.startDate,
          endDate: query.endDate,
          summary: {
            impressions: 0,
            saves: 0,
            pinClicks: 0,
            outboundClicks: 0,
            saveRate: 0,
            outboundCtr: 0,
          },
          dailyMetrics: [],
        })
      ),
      getPinAnalytics: vi.fn((pinId: string, query: PinterestAnalyticsQuery) =>
        Promise.resolve({
          pinId,
          startDate: query.startDate,
          endDate: query.endDate,
          summary: {
            impressions: 0,
            saves: 0,
            pinClicks: 0,
            outboundClicks: 0,
            saveRate: 0,
            outboundCtr: 0,
          },
          dailyMetrics: [],
        })
      ),
    };

    const pubLogs: string[] = [];
    const pubErrors: string[] = [];
    const pubCode = await runPinterestCli(
      [
        'node',
        'publish.ts',
        'publish',
        '--batch',
        batchPath,
        '--approve',
        dryOutput.plan.planDigest,
        '--approved-by',
        'workspace-owner',
        '--max-pins',
        '1',
        '--pace-ms',
        '0',
        '--log',
        logPath,
      ],
      {
        log: (l) => pubLogs.push(l),
        error: (e) => pubErrors.push(e),
        env: { PINTEREST_ACCESS_TOKEN: 'runtime-token' },
        transportFactory: () => transport,
        now: () => new Date('2026-12-25T13:00:00.000Z'),
        runId: 'cli-run-1',
      }
    );

    expect(pubCode).toBe(0);
    expect(pubErrors).toEqual([]);
    const jsonlLines = readFileSync(logPath, 'utf8').trim().split('\n');
    expect(jsonlLines).toHaveLength(3);
    expect(JSON.parse(jsonlLines[1] ?? '{}')).toMatchObject({
      runId: 'cli-run-1',
      kind: 'pin_created',
      boardId: 'board-101',
      pinId: 'pin-202',
      destinationUrl:
        'https://12v-planer.de/planer/?utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
      approvedBy: 'workspace-owner',
    });
  });

  it('generates a deterministic DACH batch and passes offline dry-run with zero validation issues', async () => {
    const dir = createTempDir();
    const outPath = join(dir, 'generated-dach-batch.json');

    const genLogs: string[] = [];
    const genErrors: string[] = [];
    const genCode = runGenerateBatchCli(['node', 'generateBatch.ts', '--out', outPath], {
      log: (l) => genLogs.push(l),
      error: (e) => genErrors.push(e),
    });
    expect(genCode).toBe(0);
    expect(genErrors).toEqual([]);
    expect(genLogs[0]).toContain('6 boards, 55 pins');

    // --check passes on freshly generated file
    const checkLogs: string[] = [];
    const checkErrors: string[] = [];
    const checkCode = runGenerateBatchCli(['node', 'generateBatch.ts', '--out', outPath, '--check'], {
      log: (l) => checkLogs.push(l),
      error: (e) => checkErrors.push(e),
    });
    expect(checkCode).toBe(0);
    expect(checkErrors).toEqual([]);

    // Checked-in DACH launch batch stays synchronized with pins.manifest.json
    const repoCheckCode = runGenerateBatchCli(['node', 'generateBatch.ts', '--check'], {
      log: () => undefined,
      error: (e) => checkErrors.push(e),
    });
    expect(repoCheckCode).toBe(0);

    // Offline dry-run of the checked-in DACH launch batch succeeds with zero issues
    const dryLogs: string[] = [];
    const dryErrors: string[] = [];
    const dryCode = await runPinterestCli(
      ['node', 'publish.ts', 'dry-run', '--batch', DEFAULT_DACH_BATCH_PATH, '--offline'],
      { log: (l) => dryLogs.push(l), error: (e) => dryErrors.push(e), env: {} }
    );
    expect(dryCode).toBe(0);
    expect(dryErrors).toEqual([]);

    const dryOutput = JSON.parse(dryLogs[0] ?? '{}') as {
      mode: string;
      writesPerformed: number;
      plan: {
        valid: boolean;
        issues: unknown[];
        boards: unknown[];
        pinsToPublish: unknown[];
        deferredPins: unknown[];
        planDigest: string;
      };
    };
    expect(dryOutput.mode).toBe('dry-run');
    expect(dryOutput.writesPerformed).toBe(0);
    expect(dryOutput.plan.valid).toBe(true);
    expect(dryOutput.plan.issues).toEqual([]);
    expect(dryOutput.plan.boards).toHaveLength(6);
    expect(dryOutput.plan.pinsToPublish.length + dryOutput.plan.deferredPins.length).toBe(55);
    expect(dryOutput.plan.planDigest).toMatch(/^[a-f0-9]{64}$/);
  });

  it('supports --csv alongside --out, --stdout, and --check (exit 0 on match, exit 1 on missing/drift)', () => {
    const dir = createTempDir();
    const csvOutPath = join(dir, 'custom-batch.csv');

    // Missing file fails --csv --check with exit code 1
    const missingErrors: string[] = [];
    const missingCode = runGenerateBatchCli(
      ['node', 'generateBatch.ts', '--csv', '--out', csvOutPath, '--check'],
      { log: () => undefined, error: (e) => missingErrors.push(e) }
    );
    expect(missingCode).toBe(1);
    expect(missingErrors[0]).toContain('does not exist');
    expect(missingErrors[0]).toContain('--csv');

    // Generate CSV to custom path
    const genLogs: string[] = [];
    const genErrors: string[] = [];
    const genCode = runGenerateBatchCli(['node', 'generateBatch.ts', '--csv', '--out', csvOutPath], {
      log: (l) => genLogs.push(l),
      error: (e) => genErrors.push(e),
    });
    expect(genCode).toBe(0);
    expect(genErrors).toEqual([]);
    expect(genLogs[0]).toContain('6 boards, 55 pins');

    // --csv --check passes on freshly generated CSV
    const checkOkLogs: string[] = [];
    const checkOkErrors: string[] = [];
    const checkOkCode = runGenerateBatchCli(
      ['node', 'generateBatch.ts', '--csv', '--out', csvOutPath, '--check'],
      { log: (l) => checkOkLogs.push(l), error: (e) => checkOkErrors.push(e) }
    );
    expect(checkOkCode).toBe(0);
    expect(checkOkErrors).toEqual([]);
    expect(checkOkLogs[0]).toContain('OK:');

    // Drifted CSV fails --csv --check with exit code 1
    writeFileSync(csvOutPath, `${readFileSync(csvOutPath, 'utf8')}extra-drift\n`, 'utf8');
    const driftErrors: string[] = [];
    const driftCode = runGenerateBatchCli(
      ['node', 'generateBatch.ts', '--csv', '--out', csvOutPath, '--check'],
      { log: () => undefined, error: (e) => driftErrors.push(e) }
    );
    expect(driftCode).toBe(1);
    expect(driftErrors[0]).toContain('out of date');
    expect(driftErrors[0]).toContain('--csv');

    // --csv --stdout emits header and 55 rows
    const stdoutLogs: string[] = [];
    const stdoutCode = runGenerateBatchCli(['node', 'generateBatch.ts', '--csv', '--stdout'], {
      log: (l) => stdoutLogs.push(l),
      error: () => undefined,
    });
    expect(stdoutCode).toBe(0);
    const stdoutLines = (stdoutLogs[0] ?? '').split('\n');
    expect(stdoutLines[0]).toBe(
      'Title,Media URL,Pinterest board,Thumbnail,Description,Link,Publish date,Keywords'
    );
    expect(stdoutLines).toHaveLength(56);

    // Checked-in CSV artifact at DEFAULT_DACH_CSV_PATH stays synchronized
    const repoCsvErrors: string[] = [];
    const repoCsvCode = runGenerateBatchCli(['node', 'generateBatch.ts', '--csv', '--check'], {
      log: () => undefined,
      error: (e) => repoCsvErrors.push(e),
    });
    expect(repoCsvCode).toBe(0);
    expect(repoCsvErrors).toEqual([]);
    const checkedInCsvRows = readFileSync(DEFAULT_DACH_CSV_PATH, 'utf8').trimEnd().split('\n');
    expect(checkedInCsvRows).toHaveLength(56);
    for (const row of checkedInCsvRows.slice(1)) {
      expect(row.endsWith(',,')).toBe(false);
    }
  });

  it('supports --csv --start-date multi-wave file output, --wave --stdout, and rejects invalid flag combinations', () => {
    const dir = createTempDir();
    const outPath = join(dir, 'scheduled.csv');

    // Multi-wave scheduled file export writes <stem>-wave-<N>.csv and logs date ranges and pin counts
    const waveLogs: string[] = [];
    const waveErrors: string[] = [];
    const waveCode = runGenerateBatchCli(
      [
        'node',
        'generateBatch.ts',
        '--csv',
        '--start-date',
        '2026-05-01',
        '--cadence',
        'playbook',
        '--out',
        outPath,
      ],
      {
        log: (l) => waveLogs.push(l),
        error: (e) => waveErrors.push(e),
      }
    );
    expect(waveCode).toBe(0);
    expect(waveErrors).toEqual([]);
    expect(waveLogs).toHaveLength(3);
    expect(waveLogs[0]).toContain('wave 1/3');
    expect(waveLogs[0]).toContain('2026-05-01..2026-05-30');
    expect(waveLogs[1]).toContain('wave 2/3');
    expect(waveLogs[2]).toContain('wave 3/3');

    const wave1Content = readFileSync(join(dir, 'scheduled-wave-1.csv'), 'utf8');
    const wave2Content = readFileSync(join(dir, 'scheduled-wave-2.csv'), 'utf8');
    const wave3Content = readFileSync(join(dir, 'scheduled-wave-3.csv'), 'utf8');
    const totalRows =
      wave1Content.trimEnd().split('\n').slice(1).length +
      wave2Content.trimEnd().split('\n').slice(1).length +
      wave3Content.trimEnd().split('\n').slice(1).length;
    expect(totalRows).toBe(55);

    // --stdout without --wave on a multi-wave schedule exits 1 and instructs selecting a wave
    const multiStdoutErrors: string[] = [];
    expect(
      runGenerateBatchCli(
        [
          'node',
          'generateBatch.ts',
          '--csv',
          '--start-date',
          '2026-05-01',
          '--cadence',
          'playbook',
          '--stdout',
        ],
        {
          log: () => undefined,
          error: (e) => multiStdoutErrors.push(e),
        }
      )
    ).toBe(1);
    expect(multiStdoutErrors[0]).toContain('--wave');
    expect(multiStdoutErrors[0]).toContain('3 waves');

    // --wave 1 --stdout prints only Wave 1 with valid header and timestamps
    const scheduledLogs: string[] = [];
    const scheduledErrors: string[] = [];
    const code = runGenerateBatchCli(
      [
        'node',
        'generateBatch.ts',
        '--csv',
        '--start-date',
        '2026-05-01',
        '--cadence',
        'playbook',
        '--wave',
        '1',
        '--stdout',
      ],
      {
        log: (l) => scheduledLogs.push(l),
        error: (e) => scheduledErrors.push(e),
      }
    );
    expect(code).toBe(0);
    expect(scheduledErrors).toEqual([]);

    const lines = (scheduledLogs[0] ?? '').split('\n');
    expect(lines[0]).toBe('Title,Media URL,Pinterest board,Thumbnail,Description,Link,Publish date,Keywords');
    expect(`${scheduledLogs[0]}\n`).toBe(wave1Content);
    expect(lines[1]).toContain(',2026-05-01T09:00:00,');
    expect(lines[14]).toContain(',2026-05-14T09:00:00,');
    expect(lines[15]).toContain(',2026-05-16T09:00:00,');
    for (const row of lines.slice(1)) {
      expect(row).toMatch(/,\d{4}-\d{2}-\d{2}T09:00:00,"[^"]+"/);
    }

    // Rejects --start-date without --csv
    const noCsvErrors: string[] = [];
    expect(
      runGenerateBatchCli(['node', 'generateBatch.ts', '--start-date', '2026-05-01'], {
        log: () => undefined,
        error: (e) => noCsvErrors.push(e),
      })
    ).toBe(1);
    expect(noCsvErrors[0]).toContain('only supported together with --csv');

    // Rejects --wave without --csv
    const waveNoCsvErrors: string[] = [];
    expect(
      runGenerateBatchCli(['node', 'generateBatch.ts', '--wave', '1'], {
        log: () => undefined,
        error: (e) => waveNoCsvErrors.push(e),
      })
    ).toBe(1);
    expect(waveNoCsvErrors[0]).toContain('only supported together with --csv');

    // Rejects --cadence without --start-date
    const noStartErrors: string[] = [];
    expect(
      runGenerateBatchCli(['node', 'generateBatch.ts', '--csv', '--cadence', 'daily'], {
        log: () => undefined,
        error: (e) => noStartErrors.push(e),
      })
    ).toBe(1);
    expect(noStartErrors[0]).toContain('--cadence requires --start-date');

    // Rejects --wave without --start-date
    const waveNoStartErrors: string[] = [];
    expect(
      runGenerateBatchCli(['node', 'generateBatch.ts', '--csv', '--wave', '1'], {
        log: () => undefined,
        error: (e) => waveNoStartErrors.push(e),
      })
    ).toBe(1);
    expect(waveNoStartErrors[0]).toContain('--wave requires --start-date');

    // Rejects invalid --wave values (0, -1, 1.5, abc, out-of-range)
    for (const badWave of ['0', '-1', '1.5', 'abc']) {
      const badWaveErrors: string[] = [];
      expect(
        runGenerateBatchCli(
          ['node', 'generateBatch.ts', '--csv', '--start-date', '2026-05-01', '--wave', badWave, '--stdout'],
          {
            log: () => undefined,
            error: (e) => badWaveErrors.push(e),
          }
        )
      ).toBe(1);
      expect(badWaveErrors[0]).toContain('Invalid --wave');
    }

    const outOfRangeErrors: string[] = [];
    expect(
      runGenerateBatchCli(
        ['node', 'generateBatch.ts', '--csv', '--start-date', '2026-05-01', '--wave', '9', '--stdout'],
        {
          log: () => undefined,
          error: (e) => outOfRangeErrors.push(e),
        }
      )
    ).toBe(1);
    expect(outOfRangeErrors[0]).toContain('Invalid --wave 9');
    expect(outOfRangeErrors[0]).toContain('1..3');

    // Rejects invalid --cadence value
    const badCadenceErrors: string[] = [];
    expect(
      runGenerateBatchCli(
        ['node', 'generateBatch.ts', '--csv', '--start-date', '2026-05-01', '--cadence', 'hourly'],
        {
          log: () => undefined,
          error: (e) => badCadenceErrors.push(e),
        }
      )
    ).toBe(1);
    expect(badCadenceErrors[0]).toContain('Invalid --cadence');

    // Rejects invalid calendar date
    const badDateErrors: string[] = [];
    expect(
      runGenerateBatchCli(['node', 'generateBatch.ts', '--csv', '--start-date', '2026-02-30', '--stdout'], {
        log: () => undefined,
        error: (e) => badDateErrors.push(e),
      })
    ).toBe(1);
    expect(badDateErrors[0]).toContain('Invalid day');
  });
});
