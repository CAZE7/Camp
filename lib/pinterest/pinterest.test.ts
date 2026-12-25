import { describe, expect, it, vi } from 'vitest';

import {
  assertInteractiveApprovalAllowed,
  buildPublishPlan,
  CANONICAL_DESTINATION_PATHS,
  computePlanDigest,
  executeApprovedPublish,
  MAX_BOARD_DESCRIPTION_LENGTH,
  MAX_BOARD_NAME_LENGTH,
  MAX_PIN_ALT_TEXT_LENGTH,
  MAX_PIN_DESCRIPTION_LENGTH,
  MAX_PIN_TITLE_LENGTH,
  MAX_PINS_PER_RUN_HARD_CAP,
  normalizeBoardName,
  PINTEREST_API_V5_BASE_URL,
  PinterestV5Client,
  REQUIRED_COMPOSIO_READ_TOOLS,
  REQUIRED_COMPOSIO_TOOLS,
  REQUIRED_OAUTH_SCOPES,
  validateImageUrl,
  validateOAuthScopes,
  validatePinDestinationUrl,
  verifyComposioCatalog,
  type PinterestBoard,
  type PinterestPin,
  type PinterestTransport,
  type PublishBatchInput,
} from './index';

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

  return {
    transport: {
      listBoards,
      listPins,
      createBoard,
      updateBoard,
      createPin,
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
  it('validates canonical SITEMAP_ROUTES URLs and preserves query parameters', () => {
    expect(CANONICAL_DESTINATION_PATHS.has('/planer/')).toBe(true);
    expect(CANONICAL_DESTINATION_PATHS.has('/elektrik-planung/')).toBe(true);

    expect(validatePinDestinationUrl('https://12v-planer.de/planer/?template=kastenwagen')).toEqual({
      valid: true,
      canonicalUrl: 'https://12v-planer.de/planer/?template=kastenwagen',
      routePath: '/planer/',
    });

    expect(validatePinDestinationUrl('https://12v-planer.de/elektrik-planung/')).toEqual({
      valid: true,
      canonicalUrl: 'https://12v-planer.de/elektrik-planung/',
      routePath: '/elektrik-planung/',
    });
  });

  it('rejects empty, malformed, non-HTTPS, wrong-host, credentialed, ported, hashed, and non-sitemap routes', () => {
    expect(validatePinDestinationUrl('')).toMatchObject({ valid: false });
    expect(validatePinDestinationUrl('not-a-url')).toMatchObject({ valid: false });
    expect(validatePinDestinationUrl('http://12v-planer.de/planer/')).toMatchObject({ valid: false });
    expect(validatePinDestinationUrl('https://caze7.github.io/Camp/planer/')).toMatchObject({ valid: false });
    expect(validatePinDestinationUrl('https://user:pass@12v-planer.de/planer/')).toMatchObject({
      valid: false,
    });
    expect(validatePinDestinationUrl('https://12v-planer.de:8443/planer/')).toMatchObject({ valid: false });
    expect(validatePinDestinationUrl('https://12v-planer.de/planer/#plan=abc')).toMatchObject({
      valid: false,
    });
    // noindex / redirect / internal / missing trailing slash
    expect(validatePinDestinationUrl('https://12v-planer.de/ki-assistent/')).toMatchObject({ valid: false });
    expect(validatePinDestinationUrl('https://12v-planer.de/ueber-werft/')).toMatchObject({ valid: false });
    expect(validatePinDestinationUrl('https://12v-planer.de/design-system/')).toMatchObject({ valid: false });
    expect(validatePinDestinationUrl('https://12v-planer.de/planer')).toMatchObject({ valid: false });
  });

  it('validates image URLs require valid HTTPS', () => {
    expect(validateImageUrl('https://12v-planer.de/og/elektrik-planung.png')).toEqual({
      valid: true,
      url: 'https://12v-planer.de/og/elektrik-planung.png',
    });
    expect(validateImageUrl('')).toMatchObject({ valid: false });
    expect(validateImageUrl('bad-url')).toMatchObject({ valid: false });
    expect(validateImageUrl('http://12v-planer.de/og/elektrik-planung.png')).toMatchObject({ valid: false });
  });

  it('normalizes board names across Unicode, whitespace, and case', () => {
    expect(normalizeBoardName('  Camper   12V\tElektrik ')).toBe('camper 12v elektrik');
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
        destinationUrl: 'https://12v-planer.de/planer/?template=kastenwagen',
        imageUrl: 'https://12v-planer.de/og/elektrik-planung.png',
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
        link: 'https://12v-planer.de/planer/?template=kastenwagen',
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

  it('skips already-published pins on retry and publishes only remaining approved pins', async () => {
    const existingBoards: PinterestBoard[] = [{ id: 'b-1', name: 'Camper 12V Elektrik', privacy: 'PUBLIC' }];
    const existingPins: PinterestPin[] = [
      {
        id: 'pin-already-1',
        boardId: 'b-1',
        title: '12V Schaltplan kostenlos erstellen',
        link: 'https://12v-planer.de/planer/?template=kastenwagen',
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
          destinationUrl: 'https://12v-planer.de/planer/?template=kastenwagen',
          imageUrl: 'https://12v-planer.de/og/elektrik-planung.png',
        },
        {
          boardName: 'Camper 12V Elektrik',
          title: 'Dach-Planer für Solarpanels',
          description: 'Solarpanels und Dachluken maßstabsgetreu platzieren.',
          destinationUrl: 'https://12v-planer.de/tools/dach/',
          imageUrl: 'https://12v-planer.de/og/dach.png',
        },
      ],
    };

    const plan = await buildPublishPlan(batch, mock.transport);
    expect(plan.valid).toBe(true);
    expect(plan.skippedPins).toHaveLength(1);
    expect(plan.skippedPins[0]?.existingPinId).toBe('pin-already-1');
    expect(plan.pinsToPublish).toHaveLength(1);
    expect(plan.pinsToPublish[0]?.title).toBe('Dach-Planer für Solarpanels');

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
          destinationUrl: 'https://12v-planer.de/planer/',
          imageUrl: 'https://12v-planer.de/og/elektrik-planung.png',
        },
        {
          boardName: 'Camper Elektrik',
          title: 'Pin 2',
          description: 'Beschreibung 2',
          destinationUrl: 'https://12v-planer.de/tools/dach/',
          imageUrl: 'https://12v-planer.de/og/dach.png',
        },
        {
          boardName: 'Camper Elektrik',
          title: 'Pin 3',
          description: 'Beschreibung 3',
          destinationUrl: 'https://12v-planer.de/tools/heizung/',
          imageUrl: 'https://12v-planer.de/og/heizung.png',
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
            destinationUrl: 'https://12v-planer.de/planer/',
            imageUrl: 'https://12v-planer.de/og/elektrik-planung.png',
          },
          {
            boardName: 'Missing Board',
            title: 'Valid Pin Missing Board',
            description: 'Valid description',
            destinationUrl: 'https://12v-planer.de/planer/',
            imageUrl: 'https://12v-planer.de/og/elektrik-planung.png',
          },
          {
            boardName: 'Dup Board',
            title: 'Same Pin',
            description: 'Desc',
            destinationUrl: 'https://12v-planer.de/planer/',
            imageUrl: 'https://12v-planer.de/og/elektrik-planung.png',
          },
          {
            boardName: 'Dup Board',
            title: 'Same Pin',
            description: 'Desc',
            destinationUrl: 'https://12v-planer.de/planer/',
            imageUrl: 'https://12v-planer.de/og/elektrik-planung.png',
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
});
