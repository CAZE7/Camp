import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import {
  addDaysToIsoDate,
  assertInteractiveApprovalAllowed,
  buildDachPublishBatch,
  buildPublishPlan,
  buildTractionReport,
  CANONICAL_DESTINATION_PATHS,
  computeMetricSummary,
  computePlanDigest,
  DACH_BOARDS,
  DACH_BOARD_SLUGS,
  DACH_TRACTION_THRESHOLDS,
  DEFAULT_DACH_CSV_PATH,
  derivePinKeywords,
  discoverPublishedPins,
  escapeCsvField,
  evaluateDachTractionGate,
  executeApprovedPublish,
  extractPublishedPins,
  formatTractionReportJson,
  formatTractionReportMarkdown,
  getDachBoardBySlug,
  LANDING_PAGE_QUALITY_PENDING,
  MANIFEST_PIN_FILENAMES,
  MAX_BOARD_DESCRIPTION_LENGTH,
  MAX_BOARD_NAME_LENGTH,
  MAX_BULK_CSV_DESCRIPTION_LENGTH,
  MAX_BULK_CSV_SCHEDULE_DAYS,
  MAX_PIN_ALT_TEXT_LENGTH,
  MAX_PIN_DESCRIPTION_LENGTH,
  MAX_PIN_TITLE_LENGTH,
  MAX_PINS_PER_RUN_HARD_CAP,
  mergePublishedPins,
  normalizeBoardName,
  normalizePinDestinationForDedup,
  parseIsoCalendarDate,
  parsePublishLogJsonl,
  PINTEREST_API_V5_BASE_URL,
  PINTEREST_BULK_CSV_HEADERS,
  PinterestV5Client,
  REQUIRED_COMPOSIO_READ_TOOLS,
  REQUIRED_COMPOSIO_TOOLS,
  REQUIRED_OAUTH_SCOPES,
  resolveDachBoardForRoute,
  serializePublishBatch,
  serializePublishBatchCsv,
  serializePublishBatchCsvWaves,
  sumMetricSummaries,
  VALID_PLANNER_TEMPLATE_KEYS,
  validateBoardDraft,
  validateBulkCsvPinDraft,
  validateBulkCsvScheduleOffset,
  validateImageUrl,
  validateOAuthScopes,
  validatePinDestinationUrl,
  validatePinDraft,
  verifyComposioCatalog,
  type PinterestAccountAnalyticsQuery,
  type PinterestAnalyticsQuery,
  type PinterestBoard,
  type PinterestPin,
  type PinterestTransport,
  type PublishBatchInput,
} from './index';
import { PIN_CARDS } from '../seo/pinCards';

function createMockTransport(
  initialBoards: PinterestBoard[] = [],
  initialPins: PinterestPin[] = []
): {
  transport: PinterestTransport;
  createBoard: ReturnType<typeof vi.fn>;
  updateBoard: ReturnType<typeof vi.fn>;
  createPin: ReturnType<typeof vi.fn>;
  listBoards: ReturnType<typeof vi.fn>;
  listPins: ReturnType<typeof vi.fn>;
} {
  let boardSeq = 1;
  let pinSeq = 1;

  const listBoards = vi.fn(() => Promise.resolve(initialBoards));
  const listPins = vi.fn(() => Promise.resolve(initialPins));
  const createBoard = vi.fn(
    (payload: { name: string; description?: string; privacy: 'PUBLIC' | 'PROTECTED' | 'SECRET' }) =>
      Promise.resolve({
        id: `board-new-${boardSeq++}`,
        name: payload.name,
        ...(payload.description ? { description: payload.description } : {}),
        privacy: payload.privacy,
      })
  );
  const updateBoard = vi.fn(
    (
      boardId: string,
      payload: { name?: string; description?: string; privacy?: 'PUBLIC' | 'PROTECTED' | 'SECRET' }
    ) =>
      Promise.resolve({
        id: boardId,
        name: payload.name ?? initialBoards.find((b) => b.id === boardId)?.name ?? 'Updated',
        ...(payload.description !== undefined ? { description: payload.description } : {}),
        ...(payload.privacy !== undefined ? { privacy: payload.privacy } : {}),
      })
  );
  const createPin = vi.fn((payload: { boardId: string; title: string; description: string; link: string }) =>
    Promise.resolve({
      id: `pin-new-${pinSeq++}`,
      boardId: payload.boardId,
      title: payload.title,
      description: payload.description,
      link: payload.link,
    })
  );
  const getAccountAnalytics = vi.fn((query: PinterestAccountAnalyticsQuery) =>
    Promise.resolve({
      startDate: query.startDate,
      endDate: query.endDate,
      summary: computeMetricSummary({ impressions: 0, saves: 0, pinClicks: 0, outboundClicks: 0 }),
      dailyMetrics: [],
    })
  );
  const getPinAnalytics = vi.fn((pinId: string, query: PinterestAnalyticsQuery) =>
    Promise.resolve({
      pinId,
      startDate: query.startDate,
      endDate: query.endDate,
      summary: computeMetricSummary({ impressions: 0, saves: 0, pinClicks: 0, outboundClicks: 0 }),
      dailyMetrics: [],
    })
  );

  return {
    transport: {
      listBoards,
      listPins,
      createBoard,
      updateBoard,
      createPin,
      getAccountAnalytics,
      getPinAnalytics,
    },
    createBoard,
    updateBoard,
    createPin,
    listBoards,
    listPins,
  };
}

describe('Pinterest OAuth scopes and composio:PINTEREST catalog verification', () => {
  it('accepts the required read + write scopes and rejects missing or ads:write scopes', () => {
    expect(validateOAuthScopes(REQUIRED_OAUTH_SCOPES)).toEqual({
      valid: true,
      missingScopes: [],
      forbiddenScopes: [],
    });

    const missingWrite = validateOAuthScopes(['user_accounts:read', 'boards:read', 'pins:read']);
    expect(missingWrite.valid).toBe(false);
    expect(missingWrite.missingScopes).toEqual(['boards:write', 'pins:write']);

    const withAdsWrite = validateOAuthScopes([...REQUIRED_OAUTH_SCOPES, 'ads:write']);
    expect(withAdsWrite.valid).toBe(false);
    expect(withAdsWrite.forbiddenScopes).toEqual(['ads:write']);
  });

  it('verifies composio:PINTEREST catalog for the 6 read tools + 3 write tools', () => {
    const readOnlyCatalog = verifyComposioCatalog(REQUIRED_COMPOSIO_READ_TOOLS);
    expect(readOnlyCatalog.ready).toBe(false);
    expect(readOnlyCatalog.missingReadTools).toEqual([]);
    expect(readOnlyCatalog.missingWriteTools).toEqual(['CREATE_BOARD', 'UPDATE_BOARD', 'CREATE_PIN']);

    const fullCatalog = verifyComposioCatalog(REQUIRED_COMPOSIO_TOOLS);
    expect(fullCatalog.ready).toBe(true);
    expect(fullCatalog.missingReadTools).toEqual([]);
    expect(fullCatalog.missingWriteTools).toEqual([]);
    expect(fullCatalog.presentTools).toHaveLength(9);
  });
});

describe('Canonical 12v-planer.de destination URL and draft validation', () => {
  it('validates canonical SITEMAP_ROUTES URLs with required UTM parameters and valid ?template= keys', () => {
    expect(CANONICAL_DESTINATION_PATHS.has('/planer/')).toBe(true);
    expect(CANONICAL_DESTINATION_PATHS.has('/elektrik-planung/')).toBe(true);
    expect(VALID_PLANNER_TEMPLATE_KEYS.has('kastenwagen')).toBe(true);
    expect(VALID_PLANNER_TEMPLATE_KEYS.has('wochenende')).toBe(true);

    expect(
      validatePinDestinationUrl(
        'https://12v-planer.de/planer/?template=kastenwagen&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen'
      )
    ).toEqual({
      valid: true,
      canonicalUrl:
        'https://12v-planer.de/planer/?template=kastenwagen&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
      routePath: '/planer/',
    });

    // Template alias (`wochenende` for `minimalist`) is also accepted on `/planer/`
    expect(
      validatePinDestinationUrl(
        'https://12v-planer.de/planer/?template=wochenende&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen'
      )
    ).toMatchObject({
      valid: true,
      routePath: '/planer/',
    });

    expect(
      validatePinDestinationUrl(
        'https://12v-planer.de/elektrik-planung/?utm_source=pinterest&utm_medium=organic&utm_campaign=kabel-sicherungen-rechner'
      )
    ).toEqual({
      valid: true,
      canonicalUrl:
        'https://12v-planer.de/elektrik-planung/?utm_source=pinterest&utm_medium=organic&utm_campaign=kabel-sicherungen-rechner',
      routePath: '/elektrik-planung/',
    });
  });

  it('rejects empty, malformed, non-HTTPS, wrong-host, credentialed, ported, hashed, and non-sitemap routes', () => {
    const validUtm = 'utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen';
    expect(validatePinDestinationUrl('')).toMatchObject({ valid: false });
    expect(validatePinDestinationUrl('not-a-url')).toMatchObject({ valid: false });
    expect(validatePinDestinationUrl(`http://12v-planer.de/planer/?${validUtm}`)).toMatchObject({
      valid: false,
    });
    expect(validatePinDestinationUrl(`https://caze7.github.io/Camp/planer/?${validUtm}`)).toMatchObject({
      valid: false,
    });
    expect(validatePinDestinationUrl(`https://user:pass@12v-planer.de/planer/?${validUtm}`)).toMatchObject({
      valid: false,
    });
    expect(validatePinDestinationUrl(`https://12v-planer.de:8443/planer/?${validUtm}`)).toMatchObject({
      valid: false,
    });
    expect(validatePinDestinationUrl(`https://12v-planer.de/planer/?${validUtm}#plan=abc`)).toMatchObject({
      valid: false,
    });
    // noindex / redirect / internal / missing trailing slash
    expect(validatePinDestinationUrl(`https://12v-planer.de/ki-assistent/?${validUtm}`)).toMatchObject({
      valid: false,
    });
    expect(validatePinDestinationUrl(`https://12v-planer.de/ueber-werft/?${validUtm}`)).toMatchObject({
      valid: false,
    });
    expect(validatePinDestinationUrl(`https://12v-planer.de/design-system/?${validUtm}`)).toMatchObject({
      valid: false,
    });
    expect(validatePinDestinationUrl(`https://12v-planer.de/planer?${validUtm}`)).toMatchObject({
      valid: false,
    });
  });

  it('rejects missing or invalid UTM parameters and invalid or misplaced ?template= parameters', () => {
    const cases: readonly { url: string; expectedMessage: string }[] = [
      {
        url: 'https://12v-planer.de/elektrik-planung/',
        expectedMessage: 'utm_source=pinterest',
      },
      {
        url: 'https://12v-planer.de/elektrik-planung/?utm_source=reddit&utm_medium=organic&utm_campaign=kabel-sicherungen-rechner',
        expectedMessage: 'utm_source=pinterest',
      },
      {
        url: 'https://12v-planer.de/elektrik-planung/?utm_source=pinterest&utm_medium=cpc&utm_campaign=kabel-sicherungen-rechner',
        expectedMessage: 'utm_medium=organic',
      },
      {
        url: 'https://12v-planer.de/elektrik-planung/?utm_source=pinterest&utm_medium=organic',
        expectedMessage: 'utm_campaign',
      },
      {
        url: 'https://12v-planer.de/elektrik-planung/?utm_source=pinterest&utm_medium=organic&utm_campaign=unknown-board',
        expectedMessage: 'utm_campaign',
      },
      {
        url: 'https://12v-planer.de/planer/?template=does-not-exist&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
        expectedMessage: 'Unknown planner template',
      },
      {
        url: 'https://12v-planer.de/elektrik-planung/?template=kastenwagen&utm_source=pinterest&utm_medium=organic&utm_campaign=kabel-sicherungen-rechner',
        expectedMessage: 'only allowed on "/planer/"',
      },
    ];

    for (const testCase of cases) {
      const result = validatePinDestinationUrl(testCase.url);
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.reason).toContain(testCase.expectedMessage);
      }
    }
  });

  it('validates image URLs require manifest-backed vertical /pins/*.png assets on 12v-planer.de', () => {
    expect(MANIFEST_PIN_FILENAMES.has('blueprint-kastenwagen.png')).toBe(true);
    expect(validateImageUrl('https://12v-planer.de/pins/blueprint-kastenwagen.png')).toEqual({
      valid: true,
      url: 'https://12v-planer.de/pins/blueprint-kastenwagen.png',
    });

    // Rejects landscape /og/*.png assets
    const ogResult = validateImageUrl('https://12v-planer.de/og/elektrik-planung.png');
    expect(ogResult.valid).toBe(false);
    if (!ogResult.valid) {
      expect(ogResult.reason).toContain('/pins/<filename>.png');
    }

    // Rejects unknown /pins/*.png not in pins.manifest.json
    const unknownPinResult = validateImageUrl('https://12v-planer.de/pins/not-in-manifest.png');
    expect(unknownPinResult.valid).toBe(false);
    if (!unknownPinResult.valid) {
      expect(unknownPinResult.reason).toContain('pins.manifest.json');
    }

    // Rejects empty, malformed, HTTP, wrong host, query/hash, credentials, port
    expect(validateImageUrl('')).toMatchObject({ valid: false });
    expect(validateImageUrl('bad-url')).toMatchObject({ valid: false });
    expect(validateImageUrl('http://12v-planer.de/pins/blueprint-kastenwagen.png')).toMatchObject({
      valid: false,
    });
    expect(validateImageUrl('https://example.com/pins/blueprint-kastenwagen.png')).toMatchObject({
      valid: false,
    });
    expect(validateImageUrl('https://12v-planer.de/pins/blueprint-kastenwagen.png?v=1')).toMatchObject({
      valid: false,
    });
    expect(validateImageUrl('https://user:pass@12v-planer.de/pins/blueprint-kastenwagen.png')).toMatchObject({
      valid: false,
    });
    expect(validateImageUrl('https://12v-planer.de:8443/pins/blueprint-kastenwagen.png')).toMatchObject({
      valid: false,
    });
  });

  it('normalizes board names across Unicode, whitespace, and case', () => {
    expect(normalizeBoardName('  Camper   12V\tElektrik ')).toBe('camper 12v elektrik');
  });
});

describe('DACH board catalog and deterministic batch generator', () => {
  it('defines 6 German DACH boards that all satisfy validateBoardDraft (<= 50 chars)', () => {
    expect(DACH_BOARDS).toHaveLength(6);
    expect(DACH_BOARD_SLUGS.size).toBe(6);

    DACH_BOARDS.forEach((board, index) => {
      expect(board.name.length).toBeLessThanOrEqual(MAX_BOARD_NAME_LENGTH);
      expect(validateBoardDraft(board, index)).toEqual([]);
      expect(getDachBoardBySlug(board.slug)).toEqual(board);
    });

    expect(resolveDachBoardForRoute('/camper-elektrik/kabelquerschnitt/')?.slug).toBe(
      'kabel-sicherungen-rechner'
    );
    expect(resolveDachBoardForRoute('/beispiele/wochenend-camper/')?.slug).toBe('beispiel-schaltplaene');
  });

  it('generates a deterministic PublishBatchInput from pins.manifest.json that passes buildPublishPlan with zero issues', async () => {
    const batchA = buildDachPublishBatch();
    const batchB = buildDachPublishBatch();

    expect(serializePublishBatch(batchA)).toBe(serializePublishBatch(batchB));
    expect(batchA.boards).toHaveLength(6);
    expect(batchA.pins).toHaveLength(PIN_CARDS.length);
    expect(batchA.pins).toHaveLength(55);

    for (const board of DACH_BOARDS) {
      const boardPins = batchA.pins.filter((pin) => pin.boardName === board.name);
      expect(
        boardPins.length,
        `DACH board "${board.slug}" (${board.name}) must contain at least 4 pins`
      ).toBeGreaterThanOrEqual(4);
    }

    // All eight blueprint pins target their dedicated /beispiele/<slug>/ detail pages on beispiel-schaltplaene
    const beispielBoardName = getDachBoardBySlug('beispiel-schaltplaene')?.name;
    const pin24v = batchA.pins.find((pin) => pin.imageUrl.endsWith('/pins/blueprint-autark-24v.png'));
    expect(pin24v?.boardName).toBe(beispielBoardName);
    expect(pin24v?.destinationUrl).toBe(
      'https://12v-planer.de/beispiele/autark-24v/?utm_source=pinterest&utm_medium=organic&utm_campaign=beispiel-schaltplaene'
    );

    const blueprintPins = batchA.pins.filter((pin) => pin.imageUrl.includes('/pins/blueprint-'));
    expect(blueprintPins).toHaveLength(8);
    for (const blueprintPin of blueprintPins) {
      expect(blueprintPin.boardName).toBe(beispielBoardName);
      expect(blueprintPin.destinationUrl).toMatch(
        /^https:\/\/12v-planer\.de\/beispiele\/[a-z0-9-]+\/\?utm_source=pinterest&utm_medium=organic&utm_campaign=beispiel-schaltplaene$/
      );
    }

    const mock = createMockTransport();
    const plan = await buildPublishPlan(batchA, mock.transport, { maxPinsPerRun: 25 });
    expect(plan.valid).toBe(true);
    expect(plan.issues).toEqual([]);
    expect(plan.boards).toHaveLength(6);
    expect(plan.pinsToPublish).toHaveLength(25);
    expect(plan.deferredPins).toHaveLength(PIN_CARDS.length - 25);
  });

  it('keeps docs/marketing/pinterest-publishing-workflow.md in sync with buildDachPublishBatch() board counts and example payload', () => {
    const runbookPath = resolve(process.cwd(), 'docs/marketing/pinterest-publishing-workflow.md');
    const runbook = readFileSync(runbookPath, 'utf8');
    const batch = buildDachPublishBatch();
    const totalPins = batch.pins.length;

    // Every DACH board RSS feed line must list its exact board name and live pin count
    for (const board of DACH_BOARDS) {
      const expectedCount = batch.pins.filter((pin) => pin.boardName === board.name).length;
      const expectedLine = `- \`https://12v-planer.de/pins/rss/${board.slug}.xml\` -> **${board.name}** (${expectedCount} pins)`;
      expect(
        runbook,
        `Runbook drift in docs/marketing/pinterest-publishing-workflow.md for board "${board.slug}": update RSS line to "${expectedLine}"`
      ).toContain(expectedLine);
    }

    // No stale 43-pin count may remain anywhere in the runbook
    expect(
      runbook,
      'Stale 43-pin count found in docs/marketing/pinterest-publishing-workflow.md'
    ).not.toMatch(
      /\b43\s+(?:vertical\s+`\/pins\/\*\.png`\s+entries|pins|validated\s+rows|rows|PNG\s+files)\b/i
    );
    expect(
      runbook,
      'Stale "validated 43 pins" reference found in docs/marketing/pinterest-publishing-workflow.md'
    ).not.toContain('validated 43 pins');

    // All explicit total pin/row/PNG counts in the runbook must match buildDachPublishBatch().pins.length
    const totalCountPatterns = [
      /\ball (\d+) vertical `\/pins\/\*\.png` entries\b/g,
      /\bvalidated (\d+) pins\b/g,
      /\bwith (\d+) validated rows\b/g,
      /\ball (\d+) rows\b/g,
      /\ball (\d+) pins\b/g,
      /\ball (\d+) PNG files\b/g,
    ];
    let matchedTotals = 0;
    for (const pattern of totalCountPatterns) {
      for (const match of runbook.matchAll(pattern)) {
        matchedTotals++;
        expect(
          Number(match[1]),
          `Runbook total count "${match[0]}" in docs/marketing/pinterest-publishing-workflow.md drifted from buildDachPublishBatch() (${totalPins} pins)`
        ).toBe(totalPins);
      }
    }
    expect(matchedTotals).toBeGreaterThanOrEqual(8);

    // Example blueprint-autark-24v payload must match the live board and /beispiele/ destination URL
    const livePin24v = batch.pins.find((pin) => pin.imageUrl.endsWith('/pins/blueprint-autark-24v.png'));
    expect(livePin24v).toBeDefined();
    if (!livePin24v) return;
    expect(runbook).toContain(`"boardName": "${livePin24v.boardName}"`);
    expect(runbook).toContain(`"destinationUrl": "${livePin24v.destinationUrl}"`);
    expect(runbook).not.toContain('/planer/?template=autark-24v');
  });

  it('falls back to /planer/?template=<id> on schaltplan-vorlagen when a blueprint pin route does not match template.detailPath', () => {
    const blueprint24v = PIN_CARDS.find((card) => card.id === 'blueprint-autark-24v');
    expect(blueprint24v).toBeDefined();
    if (!blueprint24v) return;

    const fallbackBatch = buildDachPublishBatch([{ ...blueprint24v, route: '/beispiele/' }]);
    expect(fallbackBatch.pins).toHaveLength(1);
    expect(fallbackBatch.pins[0]?.boardName).toBe(getDachBoardBySlug('schaltplan-vorlagen')?.name);
    expect(fallbackBatch.pins[0]?.destinationUrl).toBe(
      'https://12v-planer.de/planer/?template=autark-24v&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen'
    );
  });

  it('throws on unknown templateId or unmapped route in buildDachPublishBatch', () => {
    const sampleCard = PIN_CARDS[0]!;
    expect(() =>
      buildDachPublishBatch([{ ...sampleCard, id: 'bad-template', templateId: 'nonexistent-template' }])
    ).toThrow(/unknown planner templateId/);
    expect(() =>
      buildDachPublishBatch([{ ...sampleCard, id: 'bad-route', route: '/unmapped-route/' }])
    ).toThrow(/no DACH board mapping/);
  });

  it('escapes RFC 4180 CSV fields containing commas, quotes, and line breaks', () => {
    expect(escapeCsvField('12V Schaltplan')).toBe('12V Schaltplan');
    expect(escapeCsvField('Spannungsfall, Sicherungen & Kabel')).toBe('"Spannungsfall, Sicherungen & Kabel"');
    expect(escapeCsvField('Titel mit "Anführungszeichen"')).toBe('"Titel mit ""Anführungszeichen"""');
    expect(escapeCsvField('Zeile 1\nZeile 2')).toBe('"Zeile 1\nZeile 2"');
    expect(escapeCsvField('Zeile 1\r\nZeile 2')).toBe('"Zeile 1\r\nZeile 2"');
  });

  it('serializes buildDachPublishBatch into deterministic Pinterest Bulk Create CSV with 55 valid rows across 6 boards', () => {
    expect(DEFAULT_DACH_CSV_PATH).toBe('docs/marketing/pinterest-dach-launch-batch.csv');
    const batch = buildDachPublishBatch();
    const csvA = serializePublishBatchCsv(batch);
    const csvB = serializePublishBatchCsv(batch);

    expect(csvA).toBe(csvB);
    expect(csvA.endsWith('\n')).toBe(true);

    const lines = csvA.trimEnd().split('\n');
    expect(lines[0]).toBe('Title,Media URL,Pinterest board,Thumbnail,Description,Link,Publish date,Keywords');
    expect(PINTEREST_BULK_CSV_HEADERS).toHaveLength(8);
    expect(lines).toHaveLength(56);

    // Every DACH board appears in the CSV rows and every row has UTM-tagged 12v-planer.de link & /pins/*.png media
    for (const board of DACH_BOARDS) {
      expect(csvA).toContain(board.name);
    }
    expect(csvA).toContain('utm_source=pinterest&utm_medium=organic&utm_campaign=');
    expect(csvA).toContain('https://12v-planer.de/pins/kabelquerschnitt-12v.png');

    // RFC 4180 quoting on custom pin with commas, double quotes, and newlines + German Keywords
    const specialCsv = serializePublishBatchCsv({
      boards: [{ name: 'Board, "Spezial"', privacy: 'PUBLIC' }],
      pins: [
        {
          boardName: 'Board, "Spezial"',
          title: '12V "Planer", kompakt',
          description: 'Zeile 1, mit "Zitat"\nZeile 2',
          destinationUrl:
            'https://12v-planer.de/planer/?utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
          imageUrl: 'https://12v-planer.de/pins/schaltplan-checkliste.png',
        },
      ],
    });
    expect(specialCsv).toContain(
      '"12V ""Planer"", kompakt",https://12v-planer.de/pins/schaltplan-checkliste.png,"Board, ""Spezial""",,"Zeile 1, mit ""Zitat""\nZeile 2",https://12v-planer.de/planer/?utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen,,"12V Schaltplan, Camper Elektrik, Schaltplan Vorlage, Kastenwagen Ausbau, Wohnmobil Elektrik, 12V Camper"'
    );

    // Rejects invalid pins before writing CSV
    expect(() =>
      serializePublishBatchCsv({
        boards: [],
        pins: [
          {
            boardName: 'Test',
            title: 'Ungültiger Pin',
            description: 'Ohne UTM und falsches Bild',
            destinationUrl: 'https://12v-planer.de/planer/',
            imageUrl: 'https://12v-planer.de/pins/not-in-manifest.png',
          },
        ],
      })
    ).toThrow(/Invalid pin at index 0/);
  });

  it('enforces the 500-char Bulk Create CSV description cap while keeping 800 chars for API v5', () => {
    expect(MAX_PIN_DESCRIPTION_LENGTH).toBe(800);
    expect(MAX_BULK_CSV_DESCRIPTION_LENGTH).toBe(500);

    const longDescription = 'a'.repeat(501);
    const pinDraft = {
      boardName: DACH_BOARDS[0]!.name,
      title: '12V Schaltplan Checkliste',
      description: longDescription,
      destinationUrl:
        'https://12v-planer.de/planer/?utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
      imageUrl: 'https://12v-planer.de/pins/schaltplan-checkliste.png',
    };

    // API v5 validator accepts 501..800 chars
    expect(validatePinDraft(pinDraft, 0).issues).toEqual([]);
    // Bulk Create CSV validator rejects > 500 chars
    const csvValidation = validateBulkCsvPinDraft(pinDraft, 0);
    expect(csvValidation.issues).toHaveLength(1);
    expect(csvValidation.issues[0]?.field).toBe('description');
    expect(csvValidation.issues[0]?.message).toContain('500');

    expect(() =>
      serializePublishBatchCsv({
        boards: [],
        pins: [pinDraft],
      })
    ).toThrow(/Bulk Create CSV limit of 500 characters/);

    // Exactly 500 chars succeeds
    expect(() =>
      serializePublishBatchCsv({
        boards: [],
        pins: [{ ...pinDraft, description: 'a'.repeat(500) }],
      })
    ).not.toThrow();
  });

  it('populates deterministic German keywords and paced round-robin Publish dates without new Date()', () => {
    expect(parseIsoCalendarDate('2024-02-29')).toEqual({ year: 2024, month: 2, day: 29 });
    expect(addDaysToIsoDate('2024-02-28', 2)).toBe('2024-03-01');
    expect(addDaysToIsoDate('2026-12-30', 5)).toBe('2027-01-04');
    expect(() => parseIsoCalendarDate('2026-02-29')).toThrow(/Invalid day/);
    expect(() => parseIsoCalendarDate('not-a-date')).toThrow(/Invalid ISO calendar date/);

    const batch = buildDachPublishBatch();
    for (const pin of batch.pins) {
      const keywords = derivePinKeywords(pin);
      expect(keywords.length).toBeGreaterThan(10);
      expect(keywords.split(', ').length).toBeGreaterThanOrEqual(5);
    }

    // Rejects scheduled single-file export when dates exceed Pinterest's 30-day window
    expect(() =>
      serializePublishBatchCsv(batch, {
        startDate: '2026-05-01',
        cadence: 'playbook',
      })
    ).toThrow(/exceeds Pinterest Bulk Create CSV scheduling limit of 30 days/);
    expect(() =>
      serializePublishBatchCsv(batch, {
        startDate: '2026-05-01',
        cadence: 'daily',
      })
    ).toThrow(/exceeds Pinterest Bulk Create CSV scheduling limit of 30 days/);
    expect(() =>
      serializePublishBatchCsv(batch, {
        startDate: '2026-05-01',
        cadence: 'every-2-days',
      })
    ).toThrow(/exceeds Pinterest Bulk Create CSV scheduling limit of 30 days/);

    // Single-file export succeeds when all scheduled pins fit within 30 days (31 daily pins -> offsets 0..30)
    const thirtyOneDailyBatch: PublishBatchInput = {
      boards: batch.boards,
      pins: batch.pins.slice(0, 31),
    };
    const withinWindowCsv = serializePublishBatchCsv(thirtyOneDailyBatch, {
      startDate: '2026-05-01',
      cadence: 'daily',
    });
    const withinWindowRows = withinWindowCsv.trimEnd().split('\n').slice(1);
    expect(withinWindowRows).toHaveLength(31);
    expect(withinWindowRows[0]).toContain(',2026-05-01T09:00:00,');
    expect(withinWindowRows[30]).toContain(',2026-05-31T09:00:00,');

    // 32 daily pins (offset 31) throws under default 30-day cap
    expect(() =>
      serializePublishBatchCsv(
        { boards: batch.boards, pins: batch.pins.slice(0, 32) },
        { startDate: '2026-05-01', cadence: 'daily' }
      )
    ).toThrow(/scheduling limit of 30 days/);

    // cadence without startDate throws
    expect(() => serializePublishBatchCsv(batch, { cadence: 'daily' })).toThrow(
      /requires an explicit "startDate"/
    );

    // Non-positive or non-integer maxWindowDays throws
    expect(() => serializePublishBatchCsv(batch, { startDate: '2026-05-01', maxWindowDays: 0 })).toThrow(
      /maxWindowDays/
    );
    expect(() => serializePublishBatchCsv(batch, { startDate: '2026-05-01', maxWindowDays: -5 })).toThrow(
      /maxWindowDays/
    );
    expect(() => serializePublishBatchCsv(batch, { startDate: '2026-05-01', maxWindowDays: 10.5 })).toThrow(
      /maxWindowDays/
    );
  });

  it('validates 30-day Bulk Create CSV schedule offsets at 0, 30, 31, and -1 day boundaries', () => {
    expect(MAX_BULK_CSV_SCHEDULE_DAYS).toBe(30);

    expect(validateBulkCsvScheduleOffset(0, 0)).toBeNull();
    expect(validateBulkCsvScheduleOffset(30, 5)).toBeNull();

    const overCap = validateBulkCsvScheduleOffset(31, 6);
    expect(overCap).not.toBeNull();
    expect(overCap?.field).toBe('publishDate');
    expect(overCap?.index).toBe(6);
    expect(overCap?.message).toContain('+31 days');
    expect(overCap?.message).toContain('30 days');

    const negative = validateBulkCsvScheduleOffset(-1, 2);
    expect(negative).not.toBeNull();
    expect(negative?.field).toBe('publishDate');
    expect(negative?.index).toBe(2);
    expect(negative?.message).toContain('-1');

    const nonInteger = validateBulkCsvScheduleOffset(1.5, 3);
    expect(nonInteger).not.toBeNull();
    expect(nonInteger?.field).toBe('publishDate');

    expect(() => validateBulkCsvScheduleOffset(0, 0, 0)).toThrow(/positive integer maxWindowDays/);
    expect(() => validateBulkCsvScheduleOffset(0, 0, -10)).toThrow(/positive integer maxWindowDays/);

    const pinDraft = buildDachPublishBatch().pins[0]!;
    expect(validateBulkCsvPinDraft(pinDraft, 0, { scheduleOffsetDays: 0 }).issues).toEqual([]);
    expect(validateBulkCsvPinDraft(pinDraft, 0, { scheduleOffsetDays: 30 }).issues).toEqual([]);

    const draftOverCap = validateBulkCsvPinDraft(pinDraft, 4, { scheduleOffsetDays: 31 });
    expect(draftOverCap.issues).toHaveLength(1);
    expect(draftOverCap.issues[0]?.field).toBe('publishDate');
    expect(draftOverCap.issues[0]?.index).toBe(4);

    const draftNegative = validateBulkCsvPinDraft(pinDraft, 7, { scheduleOffsetDays: -1 });
    expect(draftNegative.issues).toHaveLength(1);
    expect(draftNegative.issues[0]?.field).toBe('publishDate');
  });

  it('splits scheduled CSV exports into compliant 30-day waves across playbook, daily, and every-2-days cadences', () => {
    const batch = buildDachPublishBatch();

    // Helper to extract YYYY-MM-DD from each CSV data row
    const extractDates = (csv: string): string[] =>
      csv
        .trimEnd()
        .split('\n')
        .slice(1)
        .map((row) => {
          const match = /,(\d{4}-\d{2}-\d{2})T09:00:00,/.exec(row);
          if (!match?.[1]) {
            throw new Error(`Missing Publish date in row: ${row}`);
          }
          return match[1];
        });

    const daysBetween = (startIso: string, endIso: string): number => {
      for (let d = 0; d <= 120; d += 1) {
        if (addDaysToIsoDate(startIso, d) === endIso) return d;
      }
      throw new Error(`Date ${endIso} not within 120 days of ${startIso}`);
    };

    // 1. Playbook cadence: 55 pins across 3 compliant waves, preserving global dates and round-robin board order
    const playbookWaves = serializePublishBatchCsvWaves(batch, {
      startDate: '2026-05-01',
      cadence: 'playbook',
    });
    expect(playbookWaves).toHaveLength(3);
    expect(playbookWaves.reduce((sum, w) => sum + w.pinCount, 0)).toBe(55);

    const allPlaybookRows: string[] = [];
    for (const [idx, wave] of playbookWaves.entries()) {
      expect(wave.waveNumber).toBe(idx + 1);
      expect(wave.totalWaves).toBe(3);
      expect(wave.csv.endsWith('\n')).toBe(true);
      const lines = wave.csv.trimEnd().split('\n');
      expect(lines[0]).toBe(
        'Title,Media URL,Pinterest board,Thumbnail,Description,Link,Publish date,Keywords'
      );
      expect(lines.length - 1).toBe(wave.pinCount);
      const dates = extractDates(wave.csv);
      expect(dates[0]).toBe(wave.startDate);
      expect(dates[dates.length - 1]).toBe(wave.endDate);
      expect(daysBetween(wave.startDate, wave.endDate)).toBeLessThanOrEqual(MAX_BULK_CSV_SCHEDULE_DAYS);
      allPlaybookRows.push(...lines.slice(1));
    }
    expect(allPlaybookRows).toHaveLength(55);
    expect(new Set(allPlaybookRows).size).toBe(55);

    // First 6 scheduled rows rotate across all 6 distinct DACH boards (round-robin)
    const firstSixBoards = allPlaybookRows.slice(0, 6).map((row) => {
      const boardMatch = DACH_BOARDS.find((board) => row.includes(board.name));
      return boardMatch?.slug;
    });
    expect(new Set(firstSixBoards).size).toBe(6);

    // Weeks 1-2 (slots 0..13): 1 pin/day -> 2026-05-01..2026-05-14; slot 14: +2 days -> 2026-05-16
    expect(allPlaybookRows[0]).toContain(',2026-05-01T09:00:00,');
    expect(allPlaybookRows[13]).toContain(',2026-05-14T09:00:00,');
    expect(allPlaybookRows[14]).toContain(',2026-05-16T09:00:00,');
    // Wave 1 ends on 2026-05-30 (day +29), Wave 2 starts on 2026-06-01 (day +31, preserving +2 step)
    expect(playbookWaves[0]?.startDate).toBe('2026-05-01');
    expect(playbookWaves[0]?.endDate).toBe('2026-05-30');
    expect(playbookWaves[1]?.startDate).toBe('2026-06-01');

    // 2. Daily cadence: 55 pins -> Wave 1 (31 pins, days 0..30), Wave 2 (24 pins, days 31..54)
    const dailyWaves = serializePublishBatchCsvWaves(batch, {
      startDate: '2026-05-01',
      cadence: 'daily',
    });
    expect(dailyWaves).toHaveLength(2);
    expect(dailyWaves[0]?.pinCount).toBe(31);
    expect(dailyWaves[0]?.startDate).toBe('2026-05-01');
    expect(dailyWaves[0]?.endDate).toBe('2026-05-31');
    expect(dailyWaves[1]?.pinCount).toBe(24);
    expect(dailyWaves[1]?.startDate).toBe('2026-06-01');
    expect(dailyWaves[1]?.endDate).toBe('2026-06-24');
    const allDailyRows = dailyWaves.flatMap((w) => w.csv.trimEnd().split('\n').slice(1));
    expect(allDailyRows).toHaveLength(55);
    expect(allDailyRows[42]).toContain(',2026-06-12T09:00:00,');

    // 3. Every-2-days cadence: 55 pins -> 4 waves (16, 16, 16, 7), each <= 30 days
    const twoDayWaves = serializePublishBatchCsvWaves(batch, {
      startDate: '2026-05-01',
      cadence: 'every-2-days',
    });
    expect(twoDayWaves).toHaveLength(4);
    expect(twoDayWaves.map((w) => w.pinCount)).toEqual([16, 16, 16, 7]);
    for (const wave of twoDayWaves) {
      expect(daysBetween(wave.startDate, wave.endDate)).toBeLessThanOrEqual(MAX_BULK_CSV_SCHEDULE_DAYS);
    }
    const allTwoDayRows = twoDayWaves.flatMap((w) => w.csv.trimEnd().split('\n').slice(1));
    expect(allTwoDayRows[0]).toContain(',2026-05-01T09:00:00,');
    expect(allTwoDayRows[1]).toContain(',2026-05-03T09:00:00,');

    // Empty batch returns empty wave array; non-positive maxWindowDays throws
    expect(
      serializePublishBatchCsvWaves({ boards: batch.boards, pins: [] }, { startDate: '2026-05-01' })
    ).toEqual([]);
    expect(() => serializePublishBatchCsvWaves(batch, { startDate: '2026-05-01', maxWindowDays: 0 })).toThrow(
      /maxWindowDays/
    );
  });
});

describe('Guarded dry-run planner and human-approved executor', () => {
  const sampleBatch: PublishBatchInput = {
    boards: [
      {
        name: 'Camper 12V Elektrik',
        description: 'Schaltpläne und Querschnitte nach DIN.',
        privacy: 'PUBLIC',
      },
    ],
    pins: [
      {
        boardName: 'Camper 12V Elektrik',
        title: '12V Schaltplan kostenlos erstellen',
        description: 'Kabelquerschnitt, Sicherung und Spannungsfall im Browser planen.',
        destinationUrl:
          'https://12v-planer.de/planer/?template=kastenwagen&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
        imageUrl: 'https://12v-planer.de/pins/blueprint-kastenwagen.png',
        altText: '12V-Planer Schaltplan',
      },
    ],
  };

  it('performs zero writes during dry-run and produces a deterministic plan digest', async () => {
    const mock = createMockTransport();
    const planA = await buildPublishPlan(sampleBatch, mock.transport);
    const planB = await buildPublishPlan(sampleBatch, mock.transport);

    expect(planA.valid).toBe(true);
    expect(planA.planDigest).toBe(planB.planDigest);
    expect(planA.planDigest).toBe(computePlanDigest(planA.boards, planA.pinsToPublish));
    expect(planA.boards).toHaveLength(1);
    expect(planA.boards[0]?.action).toBe('create');
    expect(planA.pinsToPublish).toHaveLength(1);

    expect(mock.createBoard).not.toHaveBeenCalled();
    expect(mock.updateBoard).not.toHaveBeenCalled();
    expect(mock.createPin).not.toHaveBeenCalled();
  });

  it('reuses existing board ID by normalized name instead of creating duplicates', async () => {
    const existingBoards: PinterestBoard[] = [
      {
        id: 'existing-board-42',
        name: '  camper  12v elektrik ',
        description: 'Schaltpläne und Querschnitte nach DIN.',
        privacy: 'PUBLIC',
      },
    ];
    const mock = createMockTransport(existingBoards);
    const plan = await buildPublishPlan(sampleBatch, mock.transport);

    expect(plan.valid).toBe(true);
    expect(plan.boards).toEqual([
      {
        action: 'reuse',
        boardName: 'Camper 12V Elektrik',
        normalizedName: 'camper 12v elektrik',
        existingBoardId: 'existing-board-42',
      },
    ]);

    const result = await executeApprovedPublish(
      plan,
      {
        approved: true,
        approvedBy: 'owner@12v-planer.de',
        approvedAt: '2026-12-25T12:00:00.000Z',
        planDigest: plan.planDigest,
      },
      mock.transport,
      { env: {}, sleep: vi.fn(() => Promise.resolve()), now: () => new Date('2026-12-25T12:05:00.000Z') }
    );

    expect(mock.createBoard).not.toHaveBeenCalled();
    expect(mock.createPin).toHaveBeenCalledWith(
      expect.objectContaining({
        boardId: 'existing-board-42',
        link: 'https://12v-planer.de/planer/?template=kastenwagen&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
      })
    );
    expect(result.boardsReused).toEqual([{ boardName: 'Camper 12V Elektrik', boardId: 'existing-board-42' }]);
    expect(result.pinsCreated).toHaveLength(1);
    expect(result.logs.map((entry) => entry.kind)).toEqual(['board_reused', 'pin_created']);
  });

  it('updates an existing board when updateIfExists is true and metadata changed', async () => {
    const existingBoards: PinterestBoard[] = [
      {
        id: 'existing-board-99',
        name: 'Camper 12V Elektrik',
        description: 'Old description',
        privacy: 'SECRET',
      },
    ];
    const mock = createMockTransport(existingBoards);
    const plan = await buildPublishPlan(
      {
        boards: [
          {
            name: 'Camper 12V Elektrik',
            description: 'Updated description',
            privacy: 'PUBLIC',
            updateIfExists: true,
          },
        ],
        pins: [],
      },
      mock.transport
    );

    expect(plan.valid).toBe(true);
    expect(plan.boards[0]?.action).toBe('update');

    const result = await executeApprovedPublish(
      plan,
      {
        approved: true,
        approvedBy: 'editor',
        approvedAt: '2026-12-25T12:00:00.000Z',
        planDigest: plan.planDigest,
      },
      mock.transport,
      { env: {}, now: () => new Date('2026-12-25T12:01:00.000Z') }
    );

    expect(mock.updateBoard).toHaveBeenCalledWith('existing-board-99', {
      description: 'Updated description',
      privacy: 'PUBLIC',
    });
    expect(result.boardsUpdated).toHaveLength(1);
    expect(result.logs[0]?.kind).toBe('board_updated');
  });

  it('skips already-published pins on retry (including across differing UTM query params) and detects UTM-variant intra-batch duplicates', async () => {
    expect(
      normalizePinDestinationForDedup(
        'https://12v-planer.de/planer/?utm_campaign=old&template=kastenwagen&utm_source=pinterest&utm_medium=organic'
      )
    ).toBe('https://12v-planer.de/planer/?template=kastenwagen');
    expect(normalizePinDestinationForDedup('not-a-valid-url')).toBe('not-a-valid-url');

    const existingBoards: PinterestBoard[] = [{ id: 'b-1', name: 'Camper 12V Elektrik', privacy: 'PUBLIC' }];
    const existingPins: PinterestPin[] = [
      {
        id: 'pin-already-1',
        boardId: 'b-1',
        title: '12V Schaltplan kostenlos erstellen',
        // Different utm_campaign and query param order than the incoming draft
        link: 'https://12v-planer.de/planer/?utm_source=pinterest&utm_medium=organic&utm_campaign=legacy-wave&template=kastenwagen',
      },
    ];
    const mock = createMockTransport(existingBoards, existingPins);
    const batch: PublishBatchInput = {
      boards: [],
      pins: [
        {
          boardName: 'Camper 12V Elektrik',
          title: '12V Schaltplan kostenlos erstellen',
          description: 'Bereits veröffentlicht.',
          destinationUrl:
            'https://12v-planer.de/planer/?template=kastenwagen&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
          imageUrl: 'https://12v-planer.de/pins/blueprint-kastenwagen.png',
        },
        {
          boardName: 'Camper 12V Elektrik',
          title: 'Dach-Planer für Solarpanels',
          description: 'Solarpanels und Dachluken maßstabsgetreu platzieren.',
          destinationUrl:
            'https://12v-planer.de/tools/dach/?utm_source=pinterest&utm_medium=organic&utm_campaign=dach-heizung-rechner',
          imageUrl: 'https://12v-planer.de/pins/rechner-solaranlage.png',
        },
      ],
    };

    const plan = await buildPublishPlan(batch, mock.transport);
    expect(plan.valid).toBe(true);
    expect(plan.skippedPins).toHaveLength(1);
    expect(plan.skippedPins[0]?.existingPinId).toBe('pin-already-1');
    expect(plan.skippedPins[0]?.reason).toBe('already_exists');
    expect(plan.pinsToPublish).toHaveLength(1);
    expect(plan.pinsToPublish[0]?.title).toBe('Dach-Planer für Solarpanels');

    // Intra-batch duplicate detection strips utm_* parameters as well
    const dupBatchPlan = await buildPublishPlan(
      {
        boards: [{ name: 'Camper 12V Elektrik', privacy: 'PUBLIC' }],
        pins: [
          {
            boardName: 'Camper 12V Elektrik',
            title: 'Kabelquerschnitt',
            description: 'Erster Entwurf.',
            destinationUrl:
              'https://12v-planer.de/camper-elektrik/kabelquerschnitt/?utm_source=pinterest&utm_medium=organic&utm_campaign=kabel-sicherungen-rechner',
            imageUrl: 'https://12v-planer.de/pins/kabelquerschnitt-12v.png',
          },
          {
            boardName: 'Camper 12V Elektrik',
            title: 'Kabelquerschnitt',
            description: 'Zweiter Entwurf mit anderer UTM-Kampagne.',
            destinationUrl:
              'https://12v-planer.de/camper-elektrik/kabelquerschnitt/?utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
            imageUrl: 'https://12v-planer.de/pins/kabelquerschnitt-12v.png',
          },
        ],
      },
      createMockTransport().transport
    );
    expect(dupBatchPlan.valid).toBe(false);
    expect(dupBatchPlan.issues.some((issue) => issue.message.includes('Duplicate pin draft'))).toBe(true);

    const result = await executeApprovedPublish(
      plan,
      {
        approved: true,
        approvedBy: 'operator',
        approvedAt: '2026-12-25T12:00:00.000Z',
        planDigest: plan.planDigest,
      },
      mock.transport,
      { env: {}, now: () => new Date('2026-12-25T12:02:00.000Z') }
    );

    expect(mock.createPin).toHaveBeenCalledTimes(1);
    expect(result.pinsCreated).toHaveLength(1);
    expect(result.skippedPins).toHaveLength(1);
    expect(result.logs.map((entry) => entry.kind)).toEqual(['pin_skipped_existing', 'pin_created']);
  });

  it('enforces per-run pin cap cleanly and paces consecutive pin writes', async () => {
    const mock = createMockTransport();
    const sleep = vi.fn(() => Promise.resolve());
    const batch: PublishBatchInput = {
      boards: [{ name: 'Camper Elektrik', privacy: 'PUBLIC' }],
      pins: [
        {
          boardName: 'Camper Elektrik',
          title: 'Pin 1',
          description: 'Beschreibung 1',
          destinationUrl:
            'https://12v-planer.de/planer/?utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
          imageUrl: 'https://12v-planer.de/pins/schaltplan-checkliste.png',
        },
        {
          boardName: 'Camper Elektrik',
          title: 'Pin 2',
          description: 'Beschreibung 2',
          destinationUrl:
            'https://12v-planer.de/tools/dach/?utm_source=pinterest&utm_medium=organic&utm_campaign=dach-heizung-rechner',
          imageUrl: 'https://12v-planer.de/pins/rechner-solaranlage.png',
        },
        {
          boardName: 'Camper Elektrik',
          title: 'Pin 3',
          description: 'Beschreibung 3',
          destinationUrl:
            'https://12v-planer.de/tools/heizung/?utm_source=pinterest&utm_medium=organic&utm_campaign=dach-heizung-rechner',
          imageUrl: 'https://12v-planer.de/pins/rechner-spannungsabfall.png',
        },
      ],
    };

    const plan = await buildPublishPlan(batch, mock.transport, { maxPinsPerRun: 2, paceIntervalMs: 3_000 });
    expect(plan.valid).toBe(true);
    expect(plan.pinsToPublish).toHaveLength(2);
    expect(plan.deferredPins).toHaveLength(1);
    expect(plan.deferredPins[0]?.title).toBe('Pin 3');

    const result = await executeApprovedPublish(
      plan,
      {
        approved: true,
        approvedBy: 'editor',
        approvedAt: '2026-12-25T12:00:00.000Z',
        planDigest: plan.planDigest,
      },
      mock.transport,
      { env: {}, sleep, now: () => new Date('2026-12-25T12:10:00.000Z'), runId: 'run-cap-1' }
    );

    expect(result.stoppedByCap).toBe(true);
    expect(result.boardsCreated).toHaveLength(1);
    expect(result.pinsCreated).toHaveLength(2);
    expect(result.deferredPins).toHaveLength(1);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(3_000);
    expect(result.logs.map((entry) => entry.kind)).toEqual([
      'board_created',
      'pin_created',
      'pin_created',
      'pin_deferred_cap',
    ]);
    expect(result.logs.every((entry) => entry.runId === 'run-cap-1')).toBe(true);
  });

  it('blocks writes without approval, on digest mismatch, invalid plan, or in CI/background env', async () => {
    expect(() => assertInteractiveApprovalAllowed({ CI: 'true' })).toThrow(/CI/);
    expect(() => assertInteractiveApprovalAllowed({ GITHUB_ACTIONS: '1' })).toThrow(/GITHUB_ACTIONS/);
    expect(() => assertInteractiveApprovalAllowed({ AUTOMATED_LOOP: 'yes' })).toThrow(/AUTOMATED_LOOP/);
    expect(() => assertInteractiveApprovalAllowed({ BACKGROUND_RUN: 'true' })).toThrow(/BACKGROUND_RUN/);
    expect(() => assertInteractiveApprovalAllowed({})).not.toThrow();

    const mock = createMockTransport();
    const plan = await buildPublishPlan(sampleBatch, mock.transport);

    await expect(
      executeApprovedPublish(
        plan,
        {
          approved: false,
          approvedBy: 'editor',
          approvedAt: '2026-12-25T12:00:00.000Z',
          planDigest: plan.planDigest,
        },
        mock.transport,
        { env: {} }
      )
    ).rejects.toThrow(/Explicit human approval/);

    await expect(
      executeApprovedPublish(
        plan,
        {
          approved: true,
          approvedBy: '   ',
          approvedAt: '2026-12-25T12:00:00.000Z',
          planDigest: plan.planDigest,
        },
        mock.transport,
        { env: {} }
      )
    ).rejects.toThrow(/approvedBy/);

    await expect(
      executeApprovedPublish(
        plan,
        {
          approved: true,
          approvedBy: 'editor',
          approvedAt: 'not-a-date',
          planDigest: plan.planDigest,
        },
        mock.transport,
        { env: {} }
      )
    ).rejects.toThrow(/ISO timestamp/);

    await expect(
      executeApprovedPublish(
        plan,
        {
          approved: true,
          approvedBy: 'editor',
          approvedAt: '2026-12-25T12:00:00.000Z',
          planDigest: 'deadbeef',
        },
        mock.transport,
        { env: {} }
      )
    ).rejects.toThrow(/Approval digest mismatch/);

    const invalidPlan = await buildPublishPlan(
      {
        boards: [
          { name: '' },
          {
            name: 'x'.repeat(MAX_BOARD_NAME_LENGTH + 1),
            description: 'd'.repeat(MAX_BOARD_DESCRIPTION_LENGTH + 1),
          },
          { name: 'Dup Board' },
          { name: 'dup  board' },
        ],
        pins: [
          {
            boardName: '',
            title: '',
            description: '',
            destinationUrl: 'https://example.com/',
            imageUrl: 'http://example.com/a.png',
            altText: 'a'.repeat(MAX_PIN_ALT_TEXT_LENGTH + 1),
          },
          {
            boardName: 'Unknown Board',
            title: 't'.repeat(MAX_PIN_TITLE_LENGTH + 1),
            description: 'd'.repeat(MAX_PIN_DESCRIPTION_LENGTH + 1),
            destinationUrl:
              'https://12v-planer.de/planer/?utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
            imageUrl: 'https://12v-planer.de/pins/schaltplan-checkliste.png',
          },
          {
            boardName: 'Missing Board',
            title: 'Valid Pin Missing Board',
            description: 'Valid description',
            destinationUrl:
              'https://12v-planer.de/planer/?utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
            imageUrl: 'https://12v-planer.de/pins/schaltplan-checkliste.png',
          },
          {
            boardName: 'Dup Board',
            title: 'Same Pin',
            description: 'Desc',
            destinationUrl:
              'https://12v-planer.de/planer/?utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
            imageUrl: 'https://12v-planer.de/pins/schaltplan-checkliste.png',
          },
          {
            boardName: 'Dup Board',
            title: 'Same Pin',
            description: 'Desc',
            destinationUrl:
              'https://12v-planer.de/planer/?utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
            imageUrl: 'https://12v-planer.de/pins/schaltplan-checkliste.png',
          },
        ],
      },
      mock.transport,
      { maxPinsPerRun: MAX_PINS_PER_RUN_HARD_CAP + 1, paceIntervalMs: -1 }
    );

    expect(invalidPlan.valid).toBe(false);
    expect(invalidPlan.issues.length).toBeGreaterThanOrEqual(8);

    await expect(
      executeApprovedPublish(
        invalidPlan,
        {
          approved: true,
          approvedBy: 'editor',
          approvedAt: '2026-12-25T12:00:00.000Z',
          planDigest: invalidPlan.planDigest,
        },
        mock.transport,
        { env: {} }
      )
    ).rejects.toThrow(/invalid publish plan/);
  });
});

describe('PinterestV5Client HTTP transport', () => {
  it('rejects empty accessToken', () => {
    expect(() => new PinterestV5Client({ accessToken: '   ' })).toThrow(/accessToken/);
  });

  it('supports paginated listBoards/listPins, createBoard, updateBoard, and createPin without delete methods', async () => {
    const calls: { url: string; method: string; body?: string }[] = [];
    const fetchImpl: typeof fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? init.body : undefined;
      calls.push({ url, method, ...(body ? { body } : {}) });

      if (url.includes('/boards?') && !url.includes('bookmark=')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              items: [{ id: 'b1', name: 'Board 1', description: 'Desc 1', privacy: 'PUBLIC' }],
              bookmark: 'next-b',
            }),
            { status: 200 }
          )
        );
      }
      if (url.includes('/boards?') && url.includes('bookmark=next-b')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ items: [{ id: 'b2', name: 'Board 2', privacy: 'SECRET' }], bookmark: null }),
            {
              status: 200,
            }
          )
        );
      }
      if (url.includes('/boards/b1/pins?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              items: [
                {
                  id: 'p1',
                  board_id: 'b1',
                  title: 'Pin 1',
                  description: 'D1',
                  link: 'https://12v-planer.de/planer/',
                },
              ],
              bookmark: null,
            }),
            { status: 200 }
          )
        );
      }
      if (url.includes('/pins?') && method === 'GET') {
        return Promise.resolve(new Response(JSON.stringify({ items: [], bookmark: null }), { status: 200 }));
      }
      if (url.endsWith('/boards') && method === 'POST') {
        return Promise.resolve(
          new Response(JSON.stringify({ id: 'b3', name: 'Board 3', description: 'D3', privacy: 'PUBLIC' }), {
            status: 201,
          })
        );
      }
      if (url.endsWith('/boards/b3') && method === 'PATCH') {
        return Promise.resolve(
          new Response(
            JSON.stringify({ id: 'b3', name: 'Board 3', description: 'Updated', privacy: 'PUBLIC' }),
            {
              status: 200,
            }
          )
        );
      }
      if (url.endsWith('/pins') && method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: 'p2',
              board_id: 'b3',
              title: 'Pin 2',
              description: 'D2',
              link: 'https://12v-planer.de/planer/',
            }),
            { status: 201 }
          )
        );
      }
      return Promise.resolve(new Response('forbidden', { status: 403 }));
    };

    const client = new PinterestV5Client({ accessToken: 'secret-runtime-token', fetchImpl });
    expect('deleteBoard' in client).toBe(false);
    expect('deletePin' in client).toBe(false);

    const boards = await client.listBoards();
    expect(boards.map((b) => b.id)).toEqual(['b1', 'b2']);

    const boardPins = await client.listPins('b1');
    expect(boardPins).toHaveLength(1);
    expect(await client.listPins()).toEqual([]);

    const createdBoard = await client.createBoard({ name: 'Board 3', description: 'D3', privacy: 'PUBLIC' });
    expect(createdBoard.id).toBe('b3');

    const updatedBoard = await client.updateBoard('b3', { description: 'Updated' });
    expect(updatedBoard.description).toBe('Updated');

    const createdPin = await client.createPin({
      boardId: 'b3',
      title: 'Pin 2',
      description: 'D2',
      link: 'https://12v-planer.de/planer/',
      imageUrl: 'https://12v-planer.de/og/elektrik-planung.png',
      altText: 'Alt',
    });
    expect(createdPin.id).toBe('p2');
    expect(calls[0]?.url.startsWith(PINTEREST_API_V5_BASE_URL)).toBe(true);

    const failingClient = new PinterestV5Client({
      accessToken: 'never-leak-this-token',
      fetchImpl: () => Promise.resolve(new Response('rate limited', { status: 429 })),
    });
    await expect(failingClient.listBoards()).rejects.toThrow(/HTTP 429/);
    await expect(failingClient.listBoards()).rejects.not.toThrow(/never-leak-this-token/);
  });

  it('fetches and parses /user_account/analytics and /pins/{pin_id}/analytics with summary, daily, lifetime, and error handling', async () => {
    const calls: string[] = [];
    const fetchImpl: typeof fetch = (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);

      if (url.includes('/user_account/analytics?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              all: {
                daily_metrics: [
                  {
                    date: '2026-11-01',
                    data_status: 'READY',
                    metrics: { IMPRESSION: 1000, SAVE: 20, PIN_CLICK: 35, OUTBOUND_CLICK: 15 },
                  },
                ],
                summary_metrics: { IMPRESSION: 10000, SAVE: 200, PIN_CLICK: 500, OUTBOUND_CLICK: 350 },
              },
            }),
            { status: 200 }
          )
        );
      }

      if (url.includes('/pins/pin-daily/analytics?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              all: {
                daily_metrics: [
                  {
                    date: '2026-11-01',
                    metrics: { IMPRESSION: 400, SAVE: 10, PIN_CLICK: 15, OUTBOUND_CLICK: 8 },
                  },
                  {
                    date: '2026-11-02',
                    metrics: { IMPRESSION: 600, SAVE: 5, PIN_CLICK: 20, OUTBOUND_CLICK: 12 },
                  },
                ],
              },
            }),
            { status: 200 }
          )
        );
      }

      if (url.includes('/pins/pin-lifetime/analytics?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              all: {
                lifetime_metrics: { IMPRESSION: 0, SAVE: 0, PIN_CLICK: 0, OUTBOUND_CLICK: 0 },
              },
            }),
            { status: 200 }
          )
        );
      }

      if (url.includes('/pins/pin-empty/analytics?')) {
        return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
      }

      return Promise.resolve(new Response('not found', { status: 404 }));
    };

    const client = new PinterestV5Client({ accessToken: 'analytics-runtime-token', fetchImpl });

    const account = await client.getAccountAnalytics({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      appTypes: 'ALL',
      fromClaimedContent: 'OUR',
      contentType: 'ORGANIC',
      source: 'YOUR_PINS',
    });
    expect(account.summary).toEqual({
      impressions: 10000,
      saves: 200,
      pinClicks: 500,
      outboundClicks: 350,
      saveRate: 0.02,
      outboundCtr: 0.035,
    });
    expect(account.dailyMetrics).toHaveLength(1);
    expect(account.dailyMetrics[0]?.dataStatus).toBe('READY');
    expect(calls[0]).toContain('/user_account/analytics?');
    expect(calls[0]).toContain('from_claimed_content=OUR');
    expect(calls[0]).toContain('content_type=ORGANIC');
    expect(calls[0]).toContain('source=YOUR_PINS');

    const dailyPin = await client.getPinAnalytics('pin-daily', {
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      metricTypes: ['IMPRESSION', 'SAVE', 'OUTBOUND_CLICK'],
      appTypes: 'WEB',
    });
    expect(dailyPin.summary).toEqual({
      impressions: 1000,
      saves: 15,
      pinClicks: 35,
      outboundClicks: 20,
      saveRate: 0.015,
      outboundCtr: 0.02,
    });
    expect(calls[1]).toContain('/pins/pin-daily/analytics?');
    expect(calls[1]).toContain('app_types=WEB');

    const lifetimePin = await client.getPinAnalytics('pin-lifetime', {
      startDate: '2026-11-01',
      endDate: '2026-11-30',
    });
    expect(lifetimePin.summary.saveRate).toBe(0);
    expect(lifetimePin.summary.outboundCtr).toBe(0);

    const emptyPin = await client.getPinAnalytics('pin-empty', {
      startDate: '2026-11-01',
      endDate: '2026-11-30',
    });
    expect(emptyPin.summary.impressions).toBe(0);

    await expect(
      client.getPinAnalytics('missing-pin', { startDate: '2026-11-01', endDate: '2026-11-30' })
    ).rejects.toThrow(/HTTP 404/);
    await expect(
      client.getPinAnalytics('missing-pin', { startDate: '2026-11-01', endDate: '2026-11-30' })
    ).rejects.not.toThrow(/analytics-runtime-token/);

    await expect(
      client.getPinAnalytics('   ', { startDate: '2026-11-01', endDate: '2026-11-30' })
    ).rejects.toThrow(/pinId/);
    await expect(
      client.getAccountAnalytics({ startDate: '2026/11/01', endDate: '2026-11-30' })
    ).rejects.toThrow(/startDate/);
    await expect(
      client.getAccountAnalytics({ startDate: '2026-11-01', endDate: 'bad-date' })
    ).rejects.toThrow(/endDate/);
    await expect(
      client.getAccountAnalytics({ startDate: '2026-11-30', endDate: '2026-11-01' })
    ).rejects.toThrow(/after endDate/);
  });
});

describe('Pinterest analytics aggregation and DACH traction gate evaluation', () => {
  it('parses JSONL publish logs, tolerates blank lines, records malformed lines, and deduplicates published pins', () => {
    const jsonl = [
      '',
      JSON.stringify({
        timestamp: '2026-10-01T10:00:00.000Z',
        runId: 'run-1',
        kind: 'board_created',
        boardName: '12V Schaltplan Vorlagen für Camper & Kastenwagen',
        boardId: 'b-1',
        approvedBy: 'owner',
        planDigest: 'abc',
      }),
      JSON.stringify({
        timestamp: '2026-10-01T10:01:00.000Z',
        runId: 'run-1',
        kind: 'pin_created',
        boardName: '12V Schaltplan Vorlagen für Camper & Kastenwagen',
        boardId: 'b-1',
        pinId: 'pin-1',
        destinationUrl:
          'https://12v-planer.de/planer/?template=kastenwagen&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
        approvedBy: 'owner',
        planDigest: 'abc',
      }),
      JSON.stringify({
        timestamp: '2026-10-02T10:01:00.000Z',
        runId: 'run-2',
        kind: 'pin_skipped_existing',
        boardName: '12V Schaltplan Vorlagen für Camper & Kastenwagen',
        pinId: 'pin-1',
        destinationUrl: 'https://12v-planer.de/planer/',
        approvedBy: 'owner',
        planDigest: 'def',
      }),
      '{not-valid-json',
      '[]',
      JSON.stringify({ timestamp: '', runId: 'r', kind: 'pin_created', boardName: 'B' }),
      JSON.stringify({ timestamp: '2026-10-01T00:00:00Z', runId: '', kind: 'pin_created', boardName: 'B' }),
      JSON.stringify({ timestamp: '2026-10-01T00:00:00Z', runId: 'r', kind: 'unknown_kind', boardName: 'B' }),
      JSON.stringify({ timestamp: '2026-10-01T00:00:00Z', runId: 'r', kind: 'pin_created', boardName: '' }),
    ].join('\n');

    const parsed = parsePublishLogJsonl(jsonl);
    expect(parsed.entries).toHaveLength(3);
    expect(parsed.malformedLines).toHaveLength(6);
    expect(parsed.malformedLines[0]?.lineNumber).toBe(5);

    const pins = extractPublishedPins(parsed.entries);
    expect(pins).toHaveLength(1);
    expect(pins[0]).toMatchObject({
      pinId: 'pin-1',
      boardSlug: 'schaltplan-vorlagen',
      routePath: '/planer/',
      runId: 'run-1',
    });
  });

  it('guards zero-impression divisions so saveRate and outboundCtr are 0 instead of NaN', () => {
    const zero = computeMetricSummary({ impressions: 0, saves: 10, pinClicks: 5, outboundClicks: 3 });
    expect(zero.saveRate).toBe(0);
    expect(zero.outboundCtr).toBe(0);
    expect(Number.isNaN(zero.saveRate)).toBe(false);
    expect(Number.isNaN(zero.outboundCtr)).toBe(false);

    const negative = computeMetricSummary({
      impressions: -100,
      saves: Number.NaN,
      pinClicks: Number.POSITIVE_INFINITY,
      outboundClicks: -5,
    });
    expect(negative).toEqual({
      impressions: 0,
      saves: 0,
      pinClicks: 0,
      outboundClicks: 0,
      saveRate: 0,
      outboundCtr: 0,
    });

    const summed = sumMetricSummaries([
      computeMetricSummary({ impressions: 1000, saves: 20, pinClicks: 30, outboundClicks: 10 }),
      computeMetricSummary({ impressions: 1000, saves: 10, pinClicks: 20, outboundClicks: 10 }),
    ]);
    expect(summed.impressions).toBe(2000);
    expect(summed.saveRate).toBe(0.015);
    expect(summed.outboundCtr).toBe(0.01);
  });

  it('evaluates Day 30, 60, and 90 checkpoints across GO, ITERATE, and NO-GO transitions with pending GA4 approval', () => {
    const goMetrics = computeMetricSummary({
      impressions: 10_000,
      saves: DACH_TRACTION_THRESHOLDS.minSaves,
      pinClicks: 500,
      outboundClicks: DACH_TRACTION_THRESHOLDS.minOutboundClicks,
    });
    const goEval = evaluateDachTractionGate(goMetrics, 90, 60);
    expect(goEval.verdict).toBe('GO');
    expect(goEval.allPinterestThresholdsMet).toBe(true);
    expect(goEval.landingPageQuality).toBe(LANDING_PAGE_QUALITY_PENDING);
    expect(goEval.englishExpansionUnlocked).toBe(false);

    const interimGo = evaluateDachTractionGate(goMetrics, 60, 40);
    expect(interimGo.verdict).toBe('GO');
    expect(interimGo.summary).toContain('Tag-60');

    // Day 90 ITERATE: meets iterate floor (saves >= 75 or outboundClicks >= 150) but misses Go-Gate
    const iterateMetrics = computeMetricSummary({
      impressions: 10_000,
      saves: 90,
      pinClicks: 250,
      outboundClicks: 180,
    });
    const iterateEval = evaluateDachTractionGate(iterateMetrics, 90, 65);
    expect(iterateEval.verdict).toBe('ITERATE');
    expect(iterateEval.allPinterestThresholdsMet).toBe(false);

    // Day 90 below iterate floor with >= 60 pins -> NO-GO
    const lowMetrics = computeMetricSummary({
      impressions: 5_000,
      saves: 40,
      pinClicks: 80,
      outboundClicks: 60,
    });
    const noGoEval = evaluateDachTractionGate(lowMetrics, 90, 60);
    expect(noGoEval.verdict).toBe('NO-GO');

    // Day 90 below iterate floor with < 60 pins -> ITERATE (playbook requires >= 60 pins for NO-GO)
    const tooFewPinsEval = evaluateDachTractionGate(lowMetrics, 90, 25);
    expect(tooFewPinsEval.verdict).toBe('ITERATE');
    expect(tooFewPinsEval.summary).toContain('25');

    // Day 30 and Day 60 interim checkpoints stay ITERATE when below Go-Gate
    expect(evaluateDachTractionGate(lowMetrics, 30, 60).verdict).toBe('ITERATE');
    expect(evaluateDachTractionGate(lowMetrics, 60, 60).verdict).toBe('ITERATE');
  });

  it('builds per-board and per-pin rollups, flags missing analytics, and formats Markdown and JSON reports', () => {
    const report = buildTractionReport({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      checkpointDay: 90,
      loggedPins: [
        {
          pinId: 'p-1',
          boardName: '12V Schaltplan Vorlagen für Camper & Kastenwagen',
          boardSlug: 'schaltplan-vorlagen',
          destinationUrl: 'https://12v-planer.de/planer/?template=kastenwagen',
          routePath: '/planer/',
          timestamp: '2026-10-01T10:00:00Z',
          runId: 'r-1',
        },
        {
          pinId: 'p-2',
          boardName: '12V Schaltplan Vorlagen für Camper & Kastenwagen',
          boardSlug: 'schaltplan-vorlagen',
          destinationUrl: 'https://12v-planer.de/planer/?template=autark-24v',
          routePath: '/planer/',
          timestamp: '2026-10-02T10:00:00Z',
          runId: 'r-1',
        },
        {
          pinId: 'p-3',
          boardName: '12V Kabelquerschnitt, Spannungsfall & Sicherungen',
          boardSlug: 'kabel-sicherungen-rechner',
          destinationUrl: 'https://12v-planer.de/elektrik-planung/',
          routePath: '/elektrik-planung/',
          timestamp: '2026-10-03T10:00:00Z',
          runId: 'r-1',
        },
      ],
      pinAnalytics: [
        {
          pinId: 'p-1',
          startDate: '2026-11-01',
          endDate: '2026-11-30',
          summary: computeMetricSummary({
            impressions: 4000,
            saves: 100,
            pinClicks: 180,
            outboundClicks: 160,
          }),
          dailyMetrics: [],
        },
        {
          pinId: 'p-2',
          startDate: '2026-11-01',
          endDate: '2026-11-30',
          summary: computeMetricSummary({
            impressions: 6000,
            saves: 80,
            pinClicks: 220,
            outboundClicks: 190,
          }),
          dailyMetrics: [],
        },
      ],
      malformedLogLines: [{ lineNumber: 4, raw: 'bad', reason: 'Invalid JSON' }],
    });

    expect(report.totalsSource).toBe('pin_rollup');
    expect(report.totals.saves).toBe(180);
    expect(report.totals.outboundClicks).toBe(350);
    expect(report.gate.verdict).toBe('GO');
    expect(report.boards).toHaveLength(2);
    expect(report.boards[0]?.boardSlug).toBe('schaltplan-vorlagen');
    expect(report.boards[0]?.pinCount).toBe(2);
    expect(report.boards[0]?.metrics.outboundClicks).toBe(350);
    expect(report.missingAnalyticsPinIds).toEqual(['p-3']);

    const md = formatTractionReportMarkdown(report);
    expect(md).toContain('# Pinterest DACH Traction Report');
    expect(md).toContain('**GO**');
    expect(md).toContain('pending GA4 approval');
    expect(md).toContain('`p-3`');
    expect(md).toContain('Line 4: Invalid JSON');

    const json = formatTractionReportJson(report);
    expect(JSON.parse(json)).toMatchObject({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      checkpointDay: 90,
      gate: { verdict: 'GO', landingPageQuality: 'pending GA4 approval' },
    });

    // Empty report formatting + route-based board slug fallback + tie-breaker sorting
    const emptyReport = buildTractionReport({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      checkpointDay: 30,
      loggedPins: [],
      pinAnalytics: [],
    });
    const emptyMd = formatTractionReportMarkdown(emptyReport);
    expect(emptyMd).toContain('_No published pins found in publish log or live pin discovery._');
    expect(emptyMd).toContain('_No pins to report._');

    const fallbackLog = parsePublishLogJsonl(
      [
        JSON.stringify({
          timestamp: '2026-10-01T10:00:00Z',
          runId: 'r-2',
          kind: 'pin_created',
          boardName: 'Custom Board Alias',
          pinId: 'p-b',
          destinationUrl: 'https://12v-planer.de/tools/dach/',
          approvedBy: 'owner',
          planDigest: 'd',
        }),
        JSON.stringify({
          timestamp: '2026-10-01T10:01:00Z',
          runId: 'r-2',
          kind: 'pin_created',
          boardName: 'Unmatched Board',
          pinId: 'p-a',
          destinationUrl: 'not-a-valid-url',
          approvedBy: 'owner',
          planDigest: 'd',
        }),
      ].join('\n')
    );
    const extracted = extractPublishedPins(fallbackLog.entries);
    expect(extracted.find((p) => p.pinId === 'p-b')?.boardSlug).toBe('dach-heizung-rechner');
    expect(extracted.find((p) => p.pinId === 'p-a')?.routePath).toBeUndefined();

    const tiedReport = buildTractionReport({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      checkpointDay: 60,
      loggedPins: extracted,
      pinAnalytics: [
        {
          pinId: 'p-a',
          startDate: '2026-11-01',
          endDate: '2026-11-30',
          summary: computeMetricSummary({ impressions: 100, saves: 5, pinClicks: 2, outboundClicks: 1 }),
          dailyMetrics: [],
        },
        {
          pinId: 'p-b',
          startDate: '2026-11-01',
          endDate: '2026-11-30',
          summary: computeMetricSummary({ impressions: 100, saves: 5, pinClicks: 2, outboundClicks: 1 }),
          dailyMetrics: [],
        },
      ],
    });
    expect(tiedReport.pins.map((p) => p.pinId)).toEqual(['p-a', 'p-b']);
    expect(tiedReport.boards.map((b) => b.boardName)).toEqual(['Custom Board Alias', 'Unmatched Board']);
  });

  it('discovers live 12v-planer.de pins, strips utm_* while preserving ?template=, filters unrelated links, and merges with --log precedence', () => {
    const boards: PinterestBoard[] = [
      { id: 'b-vorlagen', name: '12V Schaltplan Vorlagen für Camper & Kastenwagen', privacy: 'PUBLIC' },
      { id: 'b-kabel', name: '  12V Kabelquerschnitt,   Spannungsfall & Sicherungen ', privacy: 'PUBLIC' },
      { id: 'b-unrelated', name: 'Rezepte & Sonstiges', privacy: 'PUBLIC' },
    ];
    const livePins: PinterestPin[] = [
      {
        id: 'pin-planer',
        boardId: 'b-vorlagen',
        title: 'Kastenwagen 12V Schaltplan',
        link: 'https://12v-planer.de/planer/?utm_campaign=schaltplan-vorlagen&template=kastenwagen&utm_source=pinterest&utm_medium=organic',
      },
      {
        id: 'pin-kabel',
        boardId: 'b-kabel',
        title: 'Kabelquerschnitt Tabelle',
        link: 'https://12v-planer.de/camper-elektrik/kabelquerschnitt?utm_source=pinterest&utm_medium=organic&utm_campaign=kabel-sicherungen-rechner',
      },
      {
        // Duplicate pinId in live response should be deduplicated
        id: 'pin-kabel',
        boardId: 'b-kabel',
        title: 'Duplicate ignored',
        link: 'https://12v-planer.de/camper-elektrik/kabelquerschnitt/',
      },
      {
        // Pin whose boardId is absent from boards list still attributes via manifest/DACH route
        id: 'pin-fallback-board',
        boardId: 'b-missing',
        title: 'Autark 24 V',
        link: 'https://12v-planer.de/beispiele/autark-24v/?utm_source=pinterest&utm_medium=organic&utm_campaign=beispiel-schaltplaene',
      },
      {
        // Unrelated external link on unrelated board must be filtered out
        id: 'pin-external',
        boardId: 'b-unrelated',
        title: 'External Recipe',
        link: 'https://example.com/recipe',
      },
      {
        // Pin without link must be filtered out
        id: 'pin-no-link',
        boardId: 'b-vorlagen',
        title: 'No link',
      },
    ];

    const discovered = discoverPublishedPins(boards, livePins, { discoveredAt: '2026-11-30T00:00:00.000Z' });
    expect(discovered).toHaveLength(3);

    expect(discovered[0]).toEqual({
      pinId: 'pin-planer',
      boardName: '12V Schaltplan Vorlagen für Camper & Kastenwagen',
      boardId: 'b-vorlagen',
      destinationUrl: 'https://12v-planer.de/planer/?template=kastenwagen',
      routePath: '/planer/',
      boardSlug: 'schaltplan-vorlagen',
      timestamp: '2026-11-30T00:00:00.000Z',
      runId: 'live-discovery',
    });

    expect(discovered[1]).toEqual({
      pinId: 'pin-kabel',
      boardName: '12V Kabelquerschnitt,   Spannungsfall & Sicherungen',
      boardId: 'b-kabel',
      destinationUrl: 'https://12v-planer.de/camper-elektrik/kabelquerschnitt',
      routePath: '/camper-elektrik/kabelquerschnitt/',
      boardSlug: 'kabel-sicherungen-rechner',
      timestamp: '2026-11-30T00:00:00.000Z',
      runId: 'live-discovery',
    });

    expect(discovered[2]).toEqual({
      pinId: 'pin-fallback-board',
      boardName: 'Fertige Camper-Schaltpläne & Beispiel-Setups',
      boardId: 'b-missing',
      destinationUrl: 'https://12v-planer.de/beispiele/autark-24v/',
      routePath: '/beispiele/autark-24v/',
      boardSlug: 'beispiel-schaltplaene',
      timestamp: '2026-11-30T00:00:00.000Z',
      runId: 'live-discovery',
    });

    // Merging keeps --log metadata for overlapping pinId and appends newly discovered pins
    const logged = [
      {
        pinId: 'pin-planer',
        boardName: '12V Schaltplan Vorlagen für Camper & Kastenwagen',
        boardId: 'b-vorlagen',
        destinationUrl:
          'https://12v-planer.de/planer/?template=kastenwagen&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
        routePath: '/planer/',
        boardSlug: 'schaltplan-vorlagen',
        timestamp: '2026-10-01T10:00:00.000Z',
        runId: 'api-run-42',
      },
    ];

    const merged = mergePublishedPins(logged, discovered);
    expect(merged).toHaveLength(3);
    expect(merged[0]?.runId).toBe('api-run-42');
    expect(merged[0]?.timestamp).toBe('2026-10-01T10:00:00.000Z');
    expect(merged[1]?.pinId).toBe('pin-kabel');
    expect(merged[2]?.pinId).toBe('pin-fallback-board');
  });

  it('triggers Day 90 NO-GO gate at 60 discovered pins without any publish log entries', () => {
    const boards: PinterestBoard[] = [
      { id: 'b-1', name: '12V Schaltplan Vorlagen für Camper & Kastenwagen', privacy: 'PUBLIC' },
    ];
    const pins: PinterestPin[] = Array.from({ length: 60 }, (_, idx) => ({
      id: `csv-pin-${idx + 1}`,
      boardId: 'b-1',
      title: `CSV Pin ${idx + 1}`,
      link: 'https://12v-planer.de/planer/?template=kastenwagen&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen',
    }));

    const discovered = discoverPublishedPins(boards, pins);
    const merged = mergePublishedPins([], discovered);
    expect(merged).toHaveLength(60);

    const report = buildTractionReport({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      checkpointDay: 90,
      loggedPins: merged,
      pinAnalytics: [],
      accountAnalytics: {
        startDate: '2026-11-01',
        endDate: '2026-11-30',
        summary: computeMetricSummary({ impressions: 4000, saves: 20, pinClicks: 40, outboundClicks: 30 }),
        dailyMetrics: [],
      },
    });

    expect(report.gate.publishedPinCount).toBe(60);
    expect(report.gate.verdict).toBe('NO-GO');
    expect(report.boards).toHaveLength(1);
    expect(report.boards[0]?.boardSlug).toBe('schaltplan-vorlagen');
    expect(report.topRoutes[0]?.routePath).toBe('/planer/');
  });
});
