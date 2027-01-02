import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  computeMetricSummary,
  type PinterestAccountAnalyticsQuery,
  type PinterestAnalyticsQuery,
  type PinterestTractionReport,
} from '@/lib/pinterest';

import {
  parseAnalyticsReportArgs,
  runAnalyticsReportCli,
  type AnalyticsReadTransport,
} from './analyticsReport';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pinterest-report-cli-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function makePinLogEntry(pinId: string, boardName: string, destinationUrl: string): string {
  return JSON.stringify({
    timestamp: '2026-10-01T12:00:00.000Z',
    runId: 'run-1',
    kind: 'pin_created',
    boardName,
    boardId: 'board-1',
    pinId,
    destinationUrl,
    approvedBy: 'workspace-owner',
    planDigest: 'digest-1',
  });
}

describe('scripts/pinterest/analyticsReport.ts CLI', () => {
  it('parses defaults and explicit CLI flags accurately', () => {
    const parsed = parseAnalyticsReportArgs(
      ['node', 'analyticsReport.ts', '--offline', '--snapshot', 'snap.json', '--checkpoint', '60'],
      new Date('2026-11-30T12:00:00.000Z')
    );
    expect(parsed).toEqual({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      checkpoint: 60,
      format: 'markdown',
      offline: true,
      skipDiscovery: false,
      snapshotPath: 'snap.json',
    });

    const withSkip = parseAnalyticsReportArgs(
      ['node', 'analyticsReport.ts', '--skip-discovery', '--log', 'pub.jsonl'],
      new Date('2026-11-30T12:00:00.000Z')
    );
    expect(withSkip.skipDiscovery).toBe(true);
    expect(withSkip.logPath).toBe('pub.jsonl');
  });

  it('generates deterministic Markdown and JSON reports offline with zero network calls and writes --out', async () => {
    const dir = createTempDir();
    const logPath = join(dir, 'publish-log.jsonl');
    const snapshotPath = join(dir, 'snapshot.json');
    const outJsonPath = join(dir, 'out', 'report.json');

    writeFileSync(
      logPath,
      [
        makePinLogEntry(
          'pin-1',
          '12V Schaltplan Vorlagen für Camper & Kastenwagen',
          'https://12v-planer.de/planer/?template=kastenwagen&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen'
        ),
        makePinLogEntry(
          'pin-2',
          '12V Kabelquerschnitt, Spannungsfall & Sicherungen',
          'https://12v-planer.de/elektrik-planung/?utm_source=pinterest&utm_medium=organic&utm_campaign=kabel-sicherungen-rechner'
        ),
        'malformed-json-line',
      ].join('\n'),
      'utf8'
    );

    writeFileSync(
      snapshotPath,
      JSON.stringify({
        accountAnalytics: {
          startDate: '2026-11-01',
          endDate: '2026-11-30',
          summary: { impressions: 12_000, saves: 210, pinClicks: 480, outboundClicks: 360 },
        },
        pins: {
          'pin-1': { impressions: 8_000, saves: 140, pinClicks: 300, outboundClicks: 240 },
          'pin-2': { impressions: 4_000, saves: 70, pinClicks: 180, outboundClicks: 120 },
        },
      }),
      'utf8'
    );

    const mdLogs: string[] = [];
    const mdErrors: string[] = [];
    const mdCode = await runAnalyticsReportCli(
      [
        'node',
        'analyticsReport.ts',
        '--offline',
        '--snapshot',
        snapshotPath,
        '--log',
        logPath,
        '--start-date',
        '2026-11-01',
        '--end-date',
        '2026-11-30',
        '--checkpoint',
        '90',
        '--format',
        'markdown',
      ],
      { log: (l) => mdLogs.push(l), error: (e) => mdErrors.push(e), env: {} }
    );

    expect(mdCode).toBe(0);
    expect(mdErrors).toEqual([]);
    const markdown = mdLogs[0] ?? '';
    expect(markdown).toContain('# Pinterest DACH Traction Report');
    expect(markdown).toContain('**GO**');
    expect(markdown).toContain('pending GA4 approval');
    expect(markdown).toContain('12V Schaltplan Vorlagen für Camper & Kastenwagen');
    expect(markdown).toContain('Line 3: Invalid JSON');

    const jsonLogs: string[] = [];
    const jsonErrors: string[] = [];
    const jsonCode = await runAnalyticsReportCli(
      [
        'node',
        'analyticsReport.ts',
        '--offline',
        '--snapshot',
        snapshotPath,
        '--log',
        logPath,
        '--start-date',
        '2026-11-01',
        '--end-date',
        '2026-11-30',
        '--checkpoint',
        '90',
        '--format',
        'json',
        '--out',
        outJsonPath,
      ],
      { log: (l) => jsonLogs.push(l), error: (e) => jsonErrors.push(e), env: {} }
    );

    expect(jsonCode).toBe(0);
    expect(jsonErrors).toEqual([]);
    expect(jsonLogs[0]).toContain('verdict=GO');

    const written = JSON.parse(readFileSync(outJsonPath, 'utf8')) as PinterestTractionReport;
    expect(written.gate.verdict).toBe('GO');
    expect(written.gate.landingPageQuality).toBe('pending GA4 approval');
    expect(written.boards).toHaveLength(2);
    expect(written.pins).toHaveLength(2);
    expect(written.malformedLogLines).toHaveLength(1);
  });

  it('evaluates NO-GO at Day 90 when >= 60 pins are published and saves < 75 & outbound clicks < 150', async () => {
    const dir = createTempDir();
    const logPath = join(dir, 'publish-60.jsonl');
    const snapshotPath = join(dir, 'snapshot-nogo.json');

    const lines: string[] = [];
    for (let i = 1; i <= 60; i += 1) {
      lines.push(
        makePinLogEntry(
          `pin-${i}`,
          '12V Schaltplan Vorlagen für Camper & Kastenwagen',
          'https://12v-planer.de/planer/?utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen'
        )
      );
    }
    writeFileSync(logPath, `${lines.join('\n')}\n`, 'utf8');
    writeFileSync(
      snapshotPath,
      JSON.stringify({
        account: { impressions: 4_000, saves: 30, pinClicks: 50, outboundClicks: 40 },
        pinAnalytics: [
          { pinId: 'pin-1', summary: { impressions: 0, saves: 0, pinClicks: 0, outboundClicks: 0 } },
        ],
      }),
      'utf8'
    );

    const logs: string[] = [];
    const errors: string[] = [];
    const code = await runAnalyticsReportCli(
      [
        'node',
        'analyticsReport.ts',
        '--offline',
        '--snapshot',
        snapshotPath,
        '--log',
        logPath,
        '--checkpoint',
        '90',
        '--format',
        'json',
      ],
      { log: (l) => logs.push(l), error: (e) => errors.push(e), env: {} }
    );

    expect(code).toBe(0);
    expect(errors).toEqual([]);
    const parsed = JSON.parse(logs[0] ?? '{}') as PinterestTractionReport;
    expect(parsed.gate.verdict).toBe('NO-GO');
    expect(parsed.gate.publishedPinCount).toBe(60);
    expect(parsed.pins.find((p) => p.pinId === 'pin-1')?.metrics.saveRate).toBe(0);
  });

  it('uses runtime PINTEREST_ACCESS_TOKEN in live mode and never leaks the token', async () => {
    const dir = createTempDir();
    const logPath = join(dir, 'live.jsonl');
    writeFileSync(
      logPath,
      `${makePinLogEntry(
        'live-pin-1',
        'Camper Dachplanung & Standheizung berechnen',
        'https://12v-planer.de/tools/dach/?utm_source=pinterest&utm_medium=organic&utm_campaign=dach-heizung-rechner'
      )}\n`,
      'utf8'
    );

    const transport: AnalyticsReadTransport = {
      listBoards: vi.fn(() => Promise.resolve([])),
      listPins: vi.fn(() => Promise.resolve([])),
      getAccountAnalytics: vi.fn((query: PinterestAccountAnalyticsQuery) =>
        Promise.resolve({
          startDate: query.startDate,
          endDate: query.endDate,
          summary: computeMetricSummary({
            impressions: 5000,
            saves: 80,
            pinClicks: 150,
            outboundClicks: 160,
          }),
          dailyMetrics: [],
        })
      ),
      getPinAnalytics: vi.fn((pinId: string, query: PinterestAnalyticsQuery) =>
        Promise.resolve({
          pinId,
          startDate: query.startDate,
          endDate: query.endDate,
          summary: computeMetricSummary({
            impressions: 5000,
            saves: 80,
            pinClicks: 150,
            outboundClicks: 160,
          }),
          dailyMetrics: [],
        })
      ),
    };

    const transportFactory = vi.fn(() => transport);
    const logs: string[] = [];
    const errors: string[] = [];
    const secretToken = 'super-secret-live-token';

    const code = await runAnalyticsReportCli(
      [
        'node',
        'analyticsReport.ts',
        '--log',
        logPath,
        '--start-date',
        '2026-11-01',
        '--end-date',
        '2026-11-30',
        '--checkpoint',
        '30',
        '--format',
        'json',
      ],
      {
        log: (l) => logs.push(l),
        error: (e) => errors.push(e),
        env: { PINTEREST_ACCESS_TOKEN: secretToken },
        transportFactory,
      }
    );

    expect(code).toBe(0);
    expect(errors).toEqual([]);
    expect(transportFactory).toHaveBeenCalledWith(secretToken);
    expect(logs[0]).not.toContain(secretToken);
    const report = JSON.parse(logs[0] ?? '{}') as PinterestTractionReport;
    expect(report.gate.verdict).toBe('ITERATE');
    expect(report.checkpointDay).toBe(30);
  });

  it('returns exit code 1 with clear errors on missing token, missing snapshot, missing log, or invalid flags', async () => {
    const runAndCapture = async (argv: readonly string[], env: Record<string, string | undefined> = {}) => {
      const errors: string[] = [];
      const code = await runAnalyticsReportCli(argv, {
        log: () => undefined,
        error: (e) => errors.push(e),
        env,
      });
      return { code, error: errors[0] ?? '' };
    };

    const missingToken = await runAndCapture(['node', 'analyticsReport.ts']);
    expect(missingToken.code).toBe(1);
    expect(missingToken.error).toContain('PINTEREST_ACCESS_TOKEN');

    const missingSnapshot = await runAndCapture(['node', 'analyticsReport.ts', '--offline']);
    expect(missingSnapshot.code).toBe(1);
    expect(missingSnapshot.error).toContain('--snapshot');

    const missingLog = await runAndCapture([
      'node',
      'analyticsReport.ts',
      '--offline',
      '--snapshot',
      '/tmp/does-not-exist.json',
      '--log',
      '/tmp/does-not-exist.jsonl',
    ]);
    expect(missingLog.code).toBe(1);
    expect(missingLog.error).toContain('does not exist');

    const badCheckpoint = await runAndCapture(['node', 'analyticsReport.ts', '--checkpoint', '45']);
    expect(badCheckpoint.code).toBe(1);
    expect(badCheckpoint.error).toContain('--checkpoint');

    const badFormat = await runAndCapture(['node', 'analyticsReport.ts', '--format', 'xml']);
    expect(badFormat.code).toBe(1);
    expect(badFormat.error).toContain('--format');

    const badDateOrder = await runAndCapture([
      'node',
      'analyticsReport.ts',
      '--start-date',
      '2026-11-30',
      '--end-date',
      '2026-11-01',
    ]);
    expect(badDateOrder.code).toBe(1);
    expect(badDateOrder.error).toContain('after --end-date');

    const unknownFlag = await runAndCapture(['node', 'analyticsReport.ts', '--bogus']);
    expect(unknownFlag.code).toBe(1);
    expect(unknownFlag.error).toContain('Unknown option');
  });

  it('discovers live CSV/RSS pins without --log, merges with --log when provided, and handles per-pin analytics fetch failures gracefully', async () => {
    const boards = [
      { id: 'b-1', name: '12V Schaltplan Vorlagen für Camper & Kastenwagen', privacy: 'PUBLIC' as const },
      { id: 'b-2', name: '12V Kabelquerschnitt, Spannungsfall & Sicherungen', privacy: 'PUBLIC' as const },
      { id: 'b-other', name: 'Private Inspiration', privacy: 'SECRET' as const },
    ];
    const livePins = [
      {
        id: 'csv-pin-1',
        boardId: 'b-1',
        title: 'Kastenwagen 12V',
        link: 'https://12v-planer.de/planer/?template=kastenwagen&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
      },
      {
        id: 'rss-pin-2',
        boardId: 'b-2',
        title: 'Kabelquerschnitt',
        link: 'https://12v-planer.de/elektrik-planung/?utm_source=pinterest&utm_medium=organic&utm_campaign=kabel-sicherungen-rechner',
      },
      {
        id: 'unrelated-pin',
        boardId: 'b-other',
        title: 'Not 12v-planer',
        link: 'https://example.com/unrelated',
      },
    ];

    const listBoards = vi.fn(() => Promise.resolve(boards));
    const listPins = vi.fn(() => Promise.resolve(livePins));
    const getAccountAnalytics = vi.fn((query: PinterestAccountAnalyticsQuery) =>
      Promise.resolve({
        startDate: query.startDate,
        endDate: query.endDate,
        summary: computeMetricSummary({
          impressions: 10_000,
          saves: 180,
          pinClicks: 300,
          outboundClicks: 320,
        }),
        dailyMetrics: [],
      })
    );
    const getPinAnalytics = vi.fn((pinId: string, query: PinterestAnalyticsQuery) => {
      if (pinId === 'rss-pin-2') {
        return Promise.reject(new Error('Pinterest API GET /pins/rss-pin-2/analytics failed with HTTP 404'));
      }
      return Promise.resolve({
        pinId,
        startDate: query.startDate,
        endDate: query.endDate,
        summary: computeMetricSummary({
          impressions: 6_000,
          saves: 120,
          pinClicks: 200,
          outboundClicks: 220,
        }),
        dailyMetrics: [],
      });
    });

    const logs: string[] = [];
    const errors: string[] = [];
    const code = await runAnalyticsReportCli(
      [
        'node',
        'analyticsReport.ts',
        '--start-date',
        '2026-11-01',
        '--end-date',
        '2026-11-30',
        '--checkpoint',
        '90',
        '--format',
        'json',
      ],
      {
        log: (l) => logs.push(l),
        error: (e) => errors.push(e),
        env: { PINTEREST_ACCESS_TOKEN: 'live-discovery-token' },
        transportFactory: () => ({ listBoards, listPins, getAccountAnalytics, getPinAnalytics }),
      }
    );

    expect(code).toBe(0);
    expect(errors).toEqual([]);
    expect(listBoards).toHaveBeenCalledTimes(1);
    expect(listPins).toHaveBeenCalledTimes(1);
    expect(getPinAnalytics).toHaveBeenCalledTimes(2);

    const report = JSON.parse(logs[0] ?? '{}') as PinterestTractionReport;
    expect(report.gate.publishedPinCount).toBe(2);
    expect(report.gate.verdict).toBe('GO');
    expect(report.boards).toHaveLength(2);
    expect(report.pins.map((p) => p.pinId)).toEqual(['csv-pin-1', 'rss-pin-2']);
    expect(report.pins.find((p) => p.pinId === 'csv-pin-1')?.destinationUrl).toBe(
      'https://12v-planer.de/planer/?template=kastenwagen'
    );
    expect(report.missingAnalyticsPinIds).toEqual(['rss-pin-2']);
  });

  it('skips listBoards and listPins when --skip-discovery is passed', async () => {
    const dir = createTempDir();
    const logPath = join(dir, 'log-only.jsonl');
    writeFileSync(
      logPath,
      `${makePinLogEntry(
        'log-pin-1',
        '12V Schaltplan Vorlagen für Camper & Kastenwagen',
        'https://12v-planer.de/planer/?utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen'
      )}\n`,
      'utf8'
    );

    const listBoards = vi.fn(() => Promise.resolve([]));
    const listPins = vi.fn(() => Promise.resolve([]));
    const getAccountAnalytics = vi.fn((query: PinterestAccountAnalyticsQuery) =>
      Promise.resolve({
        startDate: query.startDate,
        endDate: query.endDate,
        summary: computeMetricSummary({ impressions: 1_000, saves: 10, pinClicks: 20, outboundClicks: 15 }),
        dailyMetrics: [],
      })
    );
    const getPinAnalytics = vi.fn((pinId: string, query: PinterestAnalyticsQuery) =>
      Promise.resolve({
        pinId,
        startDate: query.startDate,
        endDate: query.endDate,
        summary: computeMetricSummary({ impressions: 1_000, saves: 10, pinClicks: 20, outboundClicks: 15 }),
        dailyMetrics: [],
      })
    );

    const logs: string[] = [];
    const errors: string[] = [];
    const code = await runAnalyticsReportCli(
      [
        'node',
        'analyticsReport.ts',
        '--log',
        logPath,
        '--skip-discovery',
        '--start-date',
        '2026-11-01',
        '--end-date',
        '2026-11-30',
        '--format',
        'json',
      ],
      {
        log: (l) => logs.push(l),
        error: (e) => errors.push(e),
        env: { PINTEREST_ACCESS_TOKEN: 'live-token' },
        transportFactory: () => ({ listBoards, listPins, getAccountAnalytics, getPinAnalytics }),
      }
    );

    expect(code).toBe(0);
    expect(errors).toEqual([]);
    expect(listBoards).not.toHaveBeenCalled();
    expect(listPins).not.toHaveBeenCalled();
    const report = JSON.parse(logs[0] ?? '{}') as PinterestTractionReport;
    expect(report.gate.publishedPinCount).toBe(1);
    expect(report.pins[0]?.pinId).toBe('log-pin-1');
  });

  it('supports offline snapshot boards and discoveredPins without --log and triggers Day 90 NO-GO at 60 pins with zero network calls', async () => {
    const dir = createTempDir();
    const snapshotPath = join(dir, 'offline-discovery-snapshot.json');

    const discoveredPins = Array.from({ length: 60 }, (_, idx) => ({
      id: `snap-pin-${idx + 1}`,
      boardId: 'b-1',
      title: `Snapshot Pin ${idx + 1}`,
      link: 'https://12v-planer.de/planer/?template=kastenwagen&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
    }));

    writeFileSync(
      snapshotPath,
      JSON.stringify({
        accountAnalytics: {
          startDate: '2026-11-01',
          endDate: '2026-11-30',
          summary: { impressions: 3_500, saves: 25, pinClicks: 40, outboundClicks: 35 },
        },
        boards: [
          {
            id: 'b-1',
            name: '12V Schaltplan Vorlagen für Camper & Kastenwagen',
            privacy: 'PUBLIC',
          },
        ],
        discoveredPins: [
          ...discoveredPins,
          {
            id: 'ignored-external',
            boardId: 'b-other',
            title: 'Unrelated',
            link: 'https://other.example/page',
          },
        ],
        pins: {
          'snap-pin-1': { impressions: 500, saves: 5, pinClicks: 10, outboundClicks: 8 },
        },
      }),
      'utf8'
    );

    const transportFactory = vi.fn();
    const logs: string[] = [];
    const errors: string[] = [];
    const code = await runAnalyticsReportCli(
      [
        'node',
        'analyticsReport.ts',
        '--offline',
        '--snapshot',
        snapshotPath,
        '--checkpoint',
        '90',
        '--format',
        'json',
      ],
      {
        log: (l) => logs.push(l),
        error: (e) => errors.push(e),
        env: {},
        transportFactory,
      }
    );

    expect(code).toBe(0);
    expect(errors).toEqual([]);
    expect(transportFactory).not.toHaveBeenCalled();

    const report = JSON.parse(logs[0] ?? '{}') as PinterestTractionReport;
    expect(report.gate.publishedPinCount).toBe(60);
    expect(report.gate.verdict).toBe('NO-GO');
    expect(report.boards).toHaveLength(1);
    expect(report.boards[0]?.boardSlug).toBe('schaltplan-vorlagen');
    expect(report.topRoutes[0]?.routePath).toBe('/planer/');
    expect(report.missingAnalyticsPinIds).toHaveLength(59);
  });
});
