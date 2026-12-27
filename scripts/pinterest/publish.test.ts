import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_DACH_BATCH_PATH,
  REQUIRED_COMPOSIO_TOOLS,
  REQUIRED_OAUTH_SCOPES,
  type CreateBoardPayload,
  type CreatePinPayload,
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
    expect(genLogs[0]).toContain('6 boards, 14 pins');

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
    expect(dryOutput.plan.pinsToPublish.length + dryOutput.plan.deferredPins.length).toBe(14);
    expect(dryOutput.plan.planDigest).toMatch(/^[a-f0-9]{64}$/);
  });
});
