/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment --
 * Altbestand der Vorgängerversion (übernommen 2026-09): nutzt noch `any` für AI-SDK-
 * Mocks/Datenstrukturen. FOLLOW-UP: typisieren, dann Disable entfernen.
 *
 * AUDIT T1 ergänzt die abgeleiteten Regeln: `no-unsafe-*` ist dieselbe
 * Entscheidung eine Ebene tiefer — jeder Zugriff auf ein `any`-Feld wäre ein
 * eigener Befund, solange die Typen fehlen. Die Teile einzeln zu verbieten,
 * ohne die Ursache zu beheben, hätte 100+ Einzel-Disables erzeugt und den
 * Aufschub unlesbar gemacht. Die Ursache (`any`) steht oben und bleibt ein
 * FOLLOW-UP; dieser Block ist die Grenze des aufgeschobenen Bereichs.
 *
 * Hinweis zum Kontext: Dieser Endpunkt läuft im Static Export
 * (`output: 'export'`) nicht — er ist nur über einen Same-Origin-Reverse-Proxy
 * erreichbar.
 */
import { createHmac } from 'node:crypto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { POST, pickForwardedIp, parseTrustedProxyHops } from './route';
import { streamText, embed, convertToModelMessages } from 'ai';

vi.mock('ai', () => ({
  streamText: vi.fn().mockReturnValue({
    toUIMessageStreamResponse: vi.fn().mockReturnValue(new Response('stream')),
  }),
  embed: vi.fn().mockResolvedValue({ embedding: [0.1, 0.2] }),
  convertToModelMessages: vi.fn().mockResolvedValue([{ role: 'user', content: 'What is a battery?' }]),
}));

// Mock createOpenAI correctly to return a callable function with an embedding method
vi.mock('@ai-sdk/openai', () => {
  const mockOpenAI = vi.fn().mockReturnValue({});
  (mockOpenAI as any).embedding = vi.fn().mockReturnValue({});
  return {
    createOpenAI: vi.fn().mockReturnValue(mockOpenAI),
  };
});

const { mockPoolQuery, mockPoolConnect } = vi.hoisted(() => ({
  mockPoolQuery: vi.fn().mockResolvedValue({ rows: [] }),
  mockPoolConnect: vi.fn(),
}));

vi.mock('../../../lib/db', () => ({
  default: {
    query: mockPoolQuery,
    connect: mockPoolConnect,
  },
}));

describe('POST /api/chat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPoolQuery.mockResolvedValue({ rows: [] });
    delete process.env.CHAT_SHARED_SECRET; // S1: pro Test neu entscheiden
    delete process.env.CHAT_PROXY_IP_SECRET;
    process.env.OPENAI_API_KEY = 'test_key';
    // DB-Pfad in der Route ist per DATABASE_URL-Gate abgesichert; Tests
    // erwarten, dass die RAG-Pipeline durchlaufen wird.
    process.env.DATABASE_URL = 'postgres://test';
  });

  it('performs a successful RAG query and calls streamText', async () => {
    // Mock the database query specifically for this test
    mockPoolQuery.mockResolvedValueOnce({
      rows: [{ content: 'Context chunk 1' }, { content: 'Context chunk 2' }],
    });

    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            id: '3',
            role: 'user',
            content: 'What is a battery?',
          },
        ],
      }),
    });

    const response = await POST(req);

    expect(response).toBeInstanceOf(Response);

    // Verify embedding was called with the user query
    expect(embed).toHaveBeenCalledWith(
      expect.objectContaining({
        value: 'What is a battery?',
      })
    );

    // Verify the DB was queried via pool.query for vector similarity without pool.connect
    expect(mockPoolConnect).not.toHaveBeenCalled();
    expect(mockPoolQuery).toHaveBeenCalledWith(
      expect.stringContaining('SELECT content, metadata'),
      expect.any(Array)
    );

    // Verify streamText was called and system prompt includes the retrieved context
    expect(streamText).toHaveBeenCalled();
    const streamTextArgs = vi.mocked(streamText).mock.calls[0]![0];
    const systemMessage = streamTextArgs.messages?.find((m: any) => m.role === 'system');

    expect(systemMessage).toBeDefined();
    expect((systemMessage as any)?.content).toContain('Context chunk 1');
    expect((systemMessage as any)?.content).toContain('Context chunk 2');
  });

  it('handles database connection errors gracefully without crashing', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    // Force pool.query to throw a connection error
    mockPoolQuery.mockRejectedValueOnce(new Error('Database Connection Failed'));

    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            id: 'db-error',
            role: 'user',
            content: 'What is a battery?',
          },
        ],
      }),
    });

    const response = await POST(req);

    // It should NOT return a 500 status response, it should continue to streamText
    expect(response).toBeInstanceOf(Response);
    expect(response.status).toBe(200);

    // Ensure the error was caught and logged
    expect(consoleSpy).toHaveBeenCalledWith('Error during RAG pipeline:', expect.any(Error));

    // Verify streamText WAS called, ensuring graceful fallback
    expect(streamText).toHaveBeenCalled();

    consoleSpy.mockRestore();
  });

  it('handles embed (RAG embedding pipeline) errors gracefully without crashing', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    // Force the embed function to throw an error
    vi.mocked(embed).mockRejectedValueOnce(new Error('Embedding Service Failed'));

    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            id: 'embed-error',
            role: 'user',
            content: 'What is a battery?',
          },
        ],
      }),
    });

    const response = await POST(req);

    // It should NOT return a 500 status response, it should continue to streamText
    expect(response).toBeInstanceOf(Response);
    expect(response.status).toBe(200);

    // Ensure the error was caught and logged
    expect(consoleSpy).toHaveBeenCalledWith('Error during RAG pipeline:', expect.any(Error));

    // Verify streamText WAS called, ensuring graceful fallback
    expect(streamText).toHaveBeenCalled();

    consoleSpy.mockRestore();
  });

  it('robustly handles missing closing BOM tags', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            id: 'missing-end-tag',
            role: 'user',
            content: 'Here is my request \n```json\n{ "cables": [] }',
          },
        ],
      }),
    });

    const response = await POST(req);

    expect(response).toBeInstanceOf(Response);
    // Should NOT log failure because it shouldn't even try to parse if end tag is missing
    expect(consoleSpy).not.toHaveBeenCalled();

    consoleSpy.mockRestore();
  });

  it('handles large input without ReDoS', async () => {
    // Der Payload ist absichtlich kein gültiges BOM-JSON — der Parse-Fehler ist
    // hier Nebensache (asserted im eigenen Test unten) und gehört nicht auf stderr.
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const largeContent = '```json\n' + '{"cables": []}' + 'A'.repeat(5000) + '\n```';

    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            id: 'large-input',
            role: 'user',
            content: largeContent,
          },
        ],
      }),
    });

    const start = Date.now();
    const response = await POST(req);
    const end = Date.now();

    expect(response).toBeInstanceOf(Response);
    expect(end - start).toBeLessThan(1000); // Should be very fast
    consoleSpy.mockRestore();
  });

  it('handles DB connection or query errors gracefully without crashing', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    // Force the DB query to throw an error
    mockPoolQuery.mockRejectedValueOnce(new Error('DB Connection Failed'));

    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            id: '4',
            role: 'user',
            content: 'What is a battery?',
          },
        ],
      }),
    });

    const response = await POST(req);

    // It should NOT return a 500 status response, it should continue to streamText
    expect(response).toBeInstanceOf(Response);
    expect(response.status).toBe(200);

    // Ensure the error was caught and logged
    expect(consoleSpy).toHaveBeenCalledWith('Error during RAG pipeline:', expect.any(Error));

    // Verify streamText WAS called, ensuring graceful fallback
    expect(streamText).toHaveBeenCalled();

    consoleSpy.mockRestore();
  });

  it('parses valid BOM JSON with cables and provides product recommendations', async () => {
    // Mock pool.query by SQL statement so assertions are independent of concurrent resolution order
    mockPoolQuery.mockImplementation((sql: string) => {
      if (sql.includes('FROM Components')) {
        return Promise.resolve({
          rows: [
            { name: 'Cable A', brand: 'BrandX', price: 10.5, cross_section: 4 },
            { name: 'Cable B', brand: 'BrandY', price: 12.0, cross_section: 4 },
          ],
        });
      }
      return Promise.resolve({ rows: [] });
    });

    const bomJson = JSON.stringify({
      cables: [
        { crossSection: 4, length: 2 },
        { crossSection: null, length: 5 }, // to ensure null crossSections are handled
      ],
    });

    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            id: '5',
            role: 'user',
            content: `Here is my setup\n\`\`\`json\n${bomJson}\n\`\`\``,
          },
        ],
      }),
    });

    const response = await POST(req);

    expect(response).toBeInstanceOf(Response);

    // Verify DB was queried via pool.query without pool.connect
    expect(mockPoolConnect).not.toHaveBeenCalled();
    expect(mockPoolQuery).toHaveBeenCalledTimes(2);
    expect(mockPoolQuery).toHaveBeenCalledWith(
      expect.stringContaining('SELECT name, brand, price, cross_section'),
      [[4]]
    );

    // Verify streamText was called and system prompt includes product recommendations
    expect(streamText).toHaveBeenCalled();
    const streamTextArgs = vi.mocked(streamText).mock.calls[0]![0];
    const systemMessage = streamTextArgs.messages?.find((m: any) => m.role === 'system');

    expect(systemMessage).toBeDefined();
    expect((systemMessage as any)?.content).toContain('DER NUTZER HAT EINE STÜCKLISTE (BOM) GESENDET.');
    expect(systemMessage?.content).toContain('Cable A');
    expect(systemMessage?.content).toContain('BrandX');
  });

  it('runs pool.query only after embed() resolves and never calls pool.connect', async () => {
    let resolveEmbed!: (value: Awaited<ReturnType<typeof embed>>) => void;
    vi.mocked(embed).mockImplementationOnce(
      () =>
        new Promise<Awaited<ReturnType<typeof embed>>>((resolve) => {
          resolveEmbed = resolve;
        })
    );

    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            id: 'embed-before-query',
            role: 'user',
            content: 'Explain LiFePO4 charging',
          },
        ],
      }),
    });

    const responsePromise = POST(req);

    // Flush microtasks so handleChatRequest reaches await embed()
    await new Promise((r) => setTimeout(r, 10));

    expect(embed).toHaveBeenCalledTimes(1);
    expect(mockPoolConnect).not.toHaveBeenCalled();
    expect(mockPoolQuery).not.toHaveBeenCalled();

    resolveEmbed({ embedding: [0.3, 0.4] } as Awaited<ReturnType<typeof embed>>);
    const response = await responsePromise;

    expect(response.status).toBe(200);
    expect(mockPoolConnect).not.toHaveBeenCalled();
    expect(mockPoolQuery).toHaveBeenCalledTimes(1);
    expect(mockPoolQuery).toHaveBeenCalledWith(expect.stringContaining('FROM Knowledge_Chunks'), [
      JSON.stringify([0.3, 0.4]),
    ]);
  });

  it('executes BOM and RAG queries concurrently without pool.connect', async () => {
    let resolveEmbed!: (value: Awaited<ReturnType<typeof embed>>) => void;
    vi.mocked(embed).mockImplementationOnce(
      () =>
        new Promise<Awaited<ReturnType<typeof embed>>>((resolve) => {
          resolveEmbed = resolve;
        })
    );

    mockPoolQuery.mockImplementation((sql: string) => {
      if (sql.includes('FROM Components')) {
        return Promise.resolve({
          rows: [{ name: 'FLYY 6mm²', brand: 'Standard', price: 19.99, cross_section: 6 }],
        });
      }
      return Promise.resolve({
        rows: [{ content: 'VDE 0100-721 knowledge chunk' }],
      });
    });

    const bomJson = JSON.stringify({ cables: [{ crossSection: 6, length: 3 }] });
    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            id: 'parallel-bom-rag',
            role: 'user',
            content: `Check BOM\n\`\`\`json\n${bomJson}\n\`\`\``,
          },
        ],
      }),
    });

    const responsePromise = POST(req);

    // While embed() is still pending, BOM lookup must already have queried Components
    await new Promise((r) => setTimeout(r, 10));
    expect(mockPoolConnect).not.toHaveBeenCalled();
    expect(mockPoolQuery).toHaveBeenCalledTimes(1);
    expect(mockPoolQuery).toHaveBeenCalledWith(expect.stringContaining('FROM Components'), [[6]]);

    // Resolve embed() so RAG query completes
    resolveEmbed({ embedding: [0.5, 0.6] } as Awaited<ReturnType<typeof embed>>);
    const response = await responsePromise;

    expect(response.status).toBe(200);
    expect(mockPoolConnect).not.toHaveBeenCalled();
    expect(mockPoolQuery).toHaveBeenCalledTimes(2);
    expect(mockPoolQuery).toHaveBeenCalledWith(expect.stringContaining('FROM Knowledge_Chunks'), [
      JSON.stringify([0.5, 0.6]),
    ]);

    const streamTextArgs = vi.mocked(streamText).mock.calls[0]![0];
    const systemMessage = streamTextArgs.messages?.find((m: any) => m.role === 'system');
    expect((systemMessage as any)?.content).toContain('VDE 0100-721 knowledge chunk');
    expect((systemMessage as any)?.content).toContain('FLYY 6mm²');
  });

  it('skips BOM pool.query when BOM has zero valid cables', async () => {
    const bomJson = JSON.stringify({
      cables: [{ crossSection: -1, length: 2 }, { crossSection: 'invalid' }],
    });

    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            id: 'zero-valid-cables',
            role: 'user',
            content: `Check BOM\n\`\`\`json\n${bomJson}\n\`\`\``,
          },
        ],
      }),
    });

    const response = await POST(req);

    expect(response.status).toBe(200);
    expect(mockPoolConnect).not.toHaveBeenCalled();
    expect(mockPoolQuery).toHaveBeenCalledTimes(1);
    expect(mockPoolQuery).toHaveBeenCalledWith(
      expect.stringContaining('FROM Knowledge_Chunks'),
      expect.any(Array)
    );
  });

  it('degrades gracefully to streamText when pool.query rejects with a timeout error', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockPoolQuery.mockRejectedValueOnce(new Error('Query read timeout'));

    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            id: 'query-timeout',
            role: 'user',
            content: 'What fuse for 10mm2?',
          },
        ],
      }),
    });

    const response = await POST(req);

    expect(response).toBeInstanceOf(Response);
    expect(response.status).toBe(200);
    expect(consoleSpy).toHaveBeenCalledWith('Error during RAG pipeline:', expect.any(Error));
    expect(streamText).toHaveBeenCalled();

    const streamTextArgs = vi.mocked(streamText).mock.calls[0]![0];
    const systemMessage = streamTextArgs.messages?.find((m: any) => m.role === 'system');
    expect((systemMessage as any)?.content).toContain('Kein spezifischer Kontext gefunden.');

    consoleSpy.mockRestore();
  });

  it('returns 400 Bad Request if the JSON body is invalid', async () => {
    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'invalid-json',
    });

    const response = await POST(req);
    expect(response.status).toBe(400);

    const json = await response.json();
    expect(json.error).toBe('Invalid JSON body');
  });

  it('returns 400 Bad Request if messages array is missing', async () => {
    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        otherData: 'no messages here',
      }),
    });

    const response = await POST(req);
    expect(response.status).toBe(400);

    const json = await response.json();
    expect(json.error).toBe('messages must be a non-empty array');
  });

  it('returns 400 Bad Request if messages array is empty', async () => {
    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [],
      }),
    });

    const response = await POST(req);
    expect(response.status).toBe(400);

    const json = await response.json();
    expect(json.error).toBe('messages must be a non-empty array');
  });

  it('returns 400 Bad Request if messages array exceeds maximum length', async () => {
    const manyMessages = Array.from({ length: 101 }, (_, i) => ({
      id: i.toString(),
      role: 'user',
      content: 'test content',
    }));

    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: manyMessages,
      }),
    });

    const response = await POST(req);
    expect(response.status).toBe(400);

    const json = await response.json();
    expect(json.error).toContain('Too many messages');
  });

  it('returns 400 Bad Request if a message has an invalid role', async () => {
    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            id: '1',
            role: 'invalid_role',
            content: 'test content',
          },
        ],
      }),
    });

    const response = await POST(req);
    expect(response.status).toBe(400);

    const json = await response.json();
    expect(json.error).toBe('Invalid message role');
  });

  it('returns 400 Bad Request if a message content exceeds maximum length', async () => {
    const longContent = 'a'.repeat(10001);
    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            id: '1',
            role: 'user',
            content: longContent,
          },
        ],
      }),
    });

    const response = await POST(req);
    expect(response.status).toBe(400);

    const json = await response.json();
    expect(json.error).toContain('Message content too long');
  });

  it('returns 400 Bad Request if a message has too many parts', async () => {
    const tooManyParts = Array.from({ length: 11 }, () => ({
      type: 'text',
      text: 'test',
    }));

    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            id: '1',
            role: 'user',
            content: 'test',
            parts: tooManyParts,
          },
        ],
      }),
    });

    const response = await POST(req);
    expect(response.status).toBe(400);

    const json = await response.json();
    expect(json.error).toContain('Too many message parts');
  });

  it('returns 400 Bad Request if a message part text exceeds maximum length', async () => {
    const longPartText = 'a'.repeat(10001);
    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            id: '1',
            role: 'user',
            content: 'test',
            parts: [{ type: 'text', text: longPartText }],
          },
        ],
      }),
    });

    const response = await POST(req);
    expect(response.status).toBe(400);

    const json = await response.json();
    expect(json.error).toContain('Message part text too long');
  });

  it('rejects request bodies over the byte limit before message validation', async () => {
    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ id: 'large', role: 'user', content: 'x'.repeat(300_000) }] }),
    });

    const response = await POST(req);
    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({ error: 'Request body too large' });
  });

  it('enforces an aggregate text budget across individually valid messages', async () => {
    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: Array.from({ length: 5 }, (_, index) => ({
          id: `message-${index}`,
          role: 'user',
          content: 'x'.repeat(9000),
        })),
      }),
    });

    const response = await POST(req);
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: 'Total text too long. Maximum is 40000 characters',
    });
  });

  it('allows tool and data roles', async () => {
    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            id: '1',
            role: 'tool',
            content: 'tool output',
          },
          {
            id: '2',
            role: 'data',
            content: 'additional data',
          },
          {
            id: '3',
            role: 'user',
            content: 'what now?',
          },
        ],
      }),
    });

    const response = await POST(req);
    // Should proceed to RAG pipeline/LLM call (returning 200/stream in this mock setup)
    expect(response.status).not.toBe(400);
  });

  it('returns 400 Bad Request if a message format is invalid', async () => {
    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: ['not an object'],
      }),
    });

    const response = await POST(req);
    expect(response.status).toBe(400);

    const json = await response.json();
    expect(json.error).toBe('Invalid message format');
  });

  it('handles invalid JSON in BOM extraction gracefully', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            id: '1',
            role: 'user',
            content: 'Here is my request \n```json\n{ bad json \n```',
          },
        ],
      }),
    });

    const response = await POST(req);

    expect(response).toBeInstanceOf(Response);
    expect(consoleSpy).toHaveBeenCalledWith('Failed to parse BOM JSON:', expect.any(Error));

    consoleSpy.mockRestore();
  });

  it('handles valid JSON but missing cables array gracefully', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const req = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            id: '2',
            role: 'user',
            content: 'Here is my request \n```json\n{ "other": "data" }\n```',
          },
        ],
      }),
    });

    const response = await POST(req);

    expect(response).toBeInstanceOf(Response);
    expect(consoleSpy).not.toHaveBeenCalledWith('Failed to parse BOM JSON:', expect.any(Error));

    consoleSpy.mockRestore();
  });
});

describe('S1/S2 — Chat-Endpunkt ist nicht mehr offen (AUDIT-Befund)', () => {
  const body = (role = 'user') => JSON.stringify({ messages: [{ id: '1', role, content: 'Hallo' }] });

  const post = (headers: Record<string, string> = {}, role = 'user') =>
    POST(
      new Request('http://localhost/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: body(role),
      })
    );

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.OPENAI_API_KEY = 'test_key';
    delete process.env.CHAT_SHARED_SECRET;
    delete process.env.CHAT_PROXY_IP_SECRET;
  });

  it('weist Anfragen ohne gültiges Shared Secret ab, sobald eines konfiguriert ist', async () => {
    process.env.CHAT_SHARED_SECRET = 's3cret-token';

    expect((await post()).status).toBe(401);
    expect((await post({ 'x-chat-token': 'falsch' })).status).toBe(401);

    const ok = await post({ 'x-chat-token': 's3cret-token' });
    expect(ok.status).not.toBe(401);
  });

  it('vertraut Client-IP-Headern nur mit gültiger HMAC-Signatur des Proxys', async () => {
    process.env.CHAT_PROXY_IP_SECRET = 'proxy-test-secret';
    const ip = '203.0.113.8';

    const unsigned = await post({ 'x-chat-client-ip': ip });
    expect(unsigned.status).toBe(401);

    const signature = createHmac('sha256', process.env.CHAT_PROXY_IP_SECRET).update(ip).digest('hex');
    const signed = await post({
      'x-chat-client-ip': ip,
      'x-chat-client-ip-signature': signature,
    });
    expect(signed.status).not.toBe(401);
  });

  it('verbietet die System-Rolle aus dem Client (Prompt-Injektion auf Systemebene)', async () => {
    const response = await post({}, 'system');
    expect(response.status).toBe(400);
    const json = await response.json();
    expect(json.error).toBe('Message role not allowed');
  });

  it('liefert kein Secret im Client-Bundle (Kein NEXT_PUBLIC_CHAT_TOKEN mehr)', () => {
    const chatSource = readFileSync(resolve(process.cwd(), 'components/Chat.tsx'), 'utf8')
      // Kommentare dürfen die Historie erklären — geprüft wird der CODE.
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    // Alles mit NEXT_PUBLIC_ landet im Browser-Bundle. Ein „Token“ dort ist
    // kein Geheimnis, sondern eine Einladung — der Same-Origin-Proxy ergänzt
    // CHAT_SHARED_SECRET ausschließlich serverseitig.
    expect(chatSource).not.toContain('NEXT_PUBLIC_CHAT_TOKEN');
    expect(chatSource).not.toContain('CHAT_SHARED_SECRET');
  });
});

describe('AP-2 — Produktionsauthentifizierung der Chat-API', () => {
  const payload = JSON.stringify({ messages: [{ id: 'production-auth', role: 'user', content: 'Hallo' }] });

  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'production');
    process.env.OPENAI_API_KEY = 'test_key';
    delete process.env.DATABASE_URL;
    delete process.env.CHAT_SHARED_SECRET;
    delete process.env.CHAT_PROXY_IP_SECRET;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  let rateLimitTestClock = Date.UTC(2030, 0, 1);

  const postProduction = (headers: Record<string, string> = {}) =>
    POST(
      new Request('http://localhost/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost',
          Host: 'localhost',
          ...headers,
        },
        body: payload,
      })
    );

  const signedPost = (ip: string, requestBody = payload) => {
    const signature = createHmac('sha256', process.env.CHAT_PROXY_IP_SECRET!).update(ip).digest('hex');
    return POST(
      new Request('http://localhost/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost',
          Host: 'localhost',
          'x-chat-token': process.env.CHAT_SHARED_SECRET!,
          'x-chat-client-ip': ip,
          'x-chat-client-ip-signature': signature,
        },
        body: requestBody,
      })
    );
  };

  it('lehnt Production ohne Secret auch bei passender Origin/Host-Kombination ab', async () => {
    const response = await postProduction();

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ reason: 'missing-shared-secret' });
  });

  it('lehnt in Production ein falsches Token ab', async () => {
    process.env.CHAT_SHARED_SECRET = 'server-only-secret';

    const response = await postProduction({ 'x-chat-token': 'wrong-token' });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ reason: 'invalid-token' });
  });

  it('autorisiert in Production ein gültiges serverseitig ergänztes Token', async () => {
    process.env.CHAT_SHARED_SECRET = 'server-only-secret';
    // Härtung 2026-12-15 (Befund „gemeinsamer Bucket"): eine Produktions-Instanz
    // ohne bestimmbare Client-Identität antwortet nicht mehr. Das Token allein
    // autorisiert also nicht mehr — der Test fährt deshalb die vollständige,
    // korrekt konfigurierte Produktion (Token + signierte Proxy-IP) und prüft
    // damit weiterhin genau die Token-Autorisierung, nur in einem realen Setup.
    process.env.CHAT_PROXY_IP_SECRET = 'proxy-only-secret';

    const response = await signedPost('203.0.113.7');

    expect(response.status).toBe(200);
  });

  it('lehnt einen gefälschten Origin-Header ohne Secret ab', async () => {
    const response = await postProduction({ Origin: 'https://attacker.example' });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ reason: 'missing-shared-secret' });
  });

  it('lehnt eine ungültige Proxy-IP-Signatur trotz gültigem Chat-Token ab', async () => {
    process.env.CHAT_SHARED_SECRET = 'server-only-secret';
    process.env.CHAT_PROXY_IP_SECRET = 'proxy-only-secret';

    const response = await postProduction({
      'x-chat-token': 'server-only-secret',
      'x-chat-client-ip': '203.0.113.42',
      'x-chat-client-ip-signature': '0'.repeat(64),
    });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ reason: 'invalid-proxy-ip-signature' });
  });

  it('IP-Limits werden zuerst geprüft und verbrauchen bei 429 kein globales Client-Budget', async () => {
    process.env.CHAT_SHARED_SECRET = 'server-only-secret';
    process.env.CHAT_PROXY_IP_SECRET = 'proxy-only-secret';
    rateLimitTestClock += 61_000;
    vi.useFakeTimers();
    vi.setSystemTime(new Date(rateLimitTestClock));

    const sameClientResponses = [];
    for (let attempt = 0; attempt < 10; attempt += 1) {
      sameClientResponses.push(await signedPost('203.0.113.101'));
    }
    expect(sameClientResponses.every((response) => response.status === 200)).toBe(true);

    // Excess requests from this already-throttled client do not drain the
    // shared budget; another HMAC-authenticated IP still gets its allowance.
    for (let attempt = 0; attempt < 120; attempt += 1) {
      expect((await signedPost('203.0.113.101')).status).toBe(429);
    }
    expect((await signedPost('203.0.113.102')).status).toBe(200);

    // Ten requests for the first IP plus one for the second leave 109 of 120.
    // Distinct correctly signed clients still hit the shared cap at 120.
    for (let client = 1; client <= 109; client += 1) {
      expect((await signedPost(`198.51.100.${client}`)).status).toBe(200);
    }
    expect((await signedPost('198.51.100.110')).status).toBe(429);
  });

  it('begrenzt massenhaft ungültige Payloads auch über viele signierte IPs', async () => {
    process.env.CHAT_SHARED_SECRET = 'server-only-secret';
    process.env.CHAT_PROXY_IP_SECRET = 'proxy-only-secret';
    rateLimitTestClock += 61_000;
    vi.useFakeTimers();
    vi.setSystemTime(new Date(rateLimitTestClock));

    for (let client = 1; client <= 120; client += 1) {
      expect((await signedPost(`203.0.113.${client}`, 'not-json')).status).toBe(400);
    }
    expect((await signedPost('203.0.113.121', 'not-json')).status).toBe(429);
  });
});

// Befund 2026-12-15 — zwei Absicherungen des Endpunkts.
//
// 1. Rate-Limit: ohne `CHAT_PROXY_IP_SECRET` fiel jede Anfrage in den einen
//    Bucket `'anonymous'`. Ein Klient reichten 10 Anfragen pro Minute, um den
//    Assistenten für alle anderen zu sperren — fail-open an derselben Stelle,
//    an der `CHAT_SHARED_SECRET` fail-closed arbeitet.
// 2. Kein Top-Level-Fehlerfall: ein Wurf nach der Eingabeprüfung (z. B. in
//    `convertToModelMessages`) antwortete als Framework-500 ohne die Header der
//    Route und mit einem Body, den der Stream-Client nicht lesen kann.
// ---------------------------------------------------------------------------
describe('S3 — Client-Identität für das Rate-Limit ist nie still geteilt', () => {
  const payload = JSON.stringify({ messages: [{ id: 'rate-identity', role: 'user', content: 'Hallo' }] });

  const post = (headers: Record<string, string> = {}) =>
    POST(
      new Request('http://localhost/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-chat-token': 'server-only-secret', ...headers },
        body: payload,
      })
    );

  // Die Tests laufen in Produktion (sonst greift der Test-Freifahrtschein von
  // `checkRateLimit`), also zählt der Begrenzer wirklich. Pro Test ein Takt
  // 61 s weiter: das 60-s-Fenster ist damit garantiert leer, egal was die
  // AP-2-Suite vorher verbraucht hat.
  let identityClock = Date.UTC(2031, 0, 1);

  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.clearAllMocks();
    vi.useFakeTimers();
    identityClock += 61_000;
    vi.setSystemTime(new Date(identityClock));
    process.env.OPENAI_API_KEY = 'test_key';
    process.env.CHAT_SHARED_SECRET = 'server-only-secret';
    delete process.env.CHAT_PROXY_IP_SECRET;
    delete process.env.CHAT_TRUST_PROXY_IP_HEADERS;
    delete process.env.CHAT_TRUSTED_PROXY_HOPS;
    delete process.env.DATABASE_URL;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('Production ohne jede Client-Identität: 503 statt gemeinsamer Bucket', async () => {
    const response = await post();

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ reason: 'rate-limit-unconfigured' });
    // Kein Durchreichen bis zum LLM — die Absage sitzt vor dem Modellaufruf.
    expect(streamText).not.toHaveBeenCalled();
  });

  it('ausdrückliches Proxy-Vertrauen gibt jede Adresse ihren eigenen Zähler', async () => {
    process.env.CHAT_TRUST_PROXY_IP_HEADERS = 'true';

    // Der Beleg, dass die Identität wirklich greift: ein Klient erschöpft sein
    // eigenes Kontingent, ohne das eines anderen anzufassen. Vor der Härtung
    // landeten beide im Bucket `'anonymous'` — der zweite Klient wäre von hier
    // aus mitgesperrt worden.
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect((await post({ 'x-forwarded-for': '203.0.113.11' })).status).toBe(200);
    }
    expect((await post({ 'x-forwarded-for': '203.0.113.11' })).status).toBe(429);
    expect((await post({ 'x-real-ip': '2001:db8::42' })).status).toBe(200);
  });

  it('vertraut einem Client-Header erst nach ausdrücklicher Freigabe', async () => {
    // Ohne CHAT_TRUST_PROXY_IP_HEADERS darf ein vorgebliches XFF keine Identität
    // stiften — sonst wäre die 503-Absage mit einem Header-Trick umgangen.
    const spoofed = await post({ 'x-forwarded-for': '203.0.113.11' });

    expect(spoofed.status).toBe(503);
    await expect(spoofed.json()).resolves.toMatchObject({ reason: 'rate-limit-unconfigured' });
  });

  it('lehnt bei gesetzter Freigabe einen unbrauchbaren Header ab, statt zu teilen', async () => {
    process.env.CHAT_TRUST_PROXY_IP_HEADERS = 'true';

    const response = await post({ 'x-forwarded-for': 'not-an-ip' });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ reason: 'unverifiable-client-ip' });
  });

  it('zwei Hops: Besucher hinter einem CDN behalten je ihr eigenes Kontingent', async () => {
    // Der Fall aus dem Befund: `Klient → CDN → Lastverteiler → Route`. Mit der
    // alten Regel („rechtes Glied") wären beide Anfragen auf dem Bucket
    // 198.51.100.7 gelandet — der erste Besucher hätte den zweiten ausgesperrt.
    process.env.CHAT_TRUST_PROXY_IP_HEADERS = 'true';
    process.env.CHAT_TRUSTED_PROXY_HOPS = '2';

    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect((await post({ 'x-forwarded-for': '203.0.113.9, 198.51.100.7' })).status).toBe(200);
    }
    // Erster Besucher am Anschlag …
    expect((await post({ 'x-forwarded-for': '203.0.113.9, 198.51.100.7' })).status).toBe(429);
    // … zweiter Besucher über dasselbe CDN unbehelligt.
    expect((await post({ 'x-forwarded-for': '203.0.113.24, 198.51.100.7' })).status).toBe(200);
  });

  it('zu niedrig gezählte Hops werden nicht still zum geteilten Bucket', async () => {
    // Derselbe Verkehr, aber der Betreiber hat `hops=1` erklärt. Das rechte Glied
    // ist die CDN-Adresse — genau der Kollaps. Er ist hier *konfiguriert*, nicht
    // erratenbar; der Test hält fest, dass die Zahl die Entscheidung trägt.
    process.env.CHAT_TRUST_PROXY_IP_HEADERS = 'true';
    process.env.CHAT_TRUSTED_PROXY_HOPS = '1';

    for (let attempt = 0; attempt < 10; attempt += 1) {
      await post({ 'x-forwarded-for': '203.0.113.9, 198.51.100.7' });
    }
    expect((await post({ 'x-forwarded-for': '203.0.113.9, 198.51.100.7' })).status).toBe(429);
    // Zweiter Besucher über dieselbe CDN-Ausgangsadresse → dieselbe Blockade. Das
    // ist der Beweis, dass die Hop-Zahl die Entscheidung trägt, nicht der Code.
    expect((await post({ 'x-forwarded-for': '203.0.113.24, 198.51.100.7' })).status).toBe(429);
  });

  it('Kette kürzer als die erklärten Hops: 503 statt Rücken auf das linke Glied', async () => {
    process.env.CHAT_TRUST_PROXY_IP_HEADERS = 'true';
    process.env.CHAT_TRUSTED_PROXY_HOPS = '2';

    const response = await post({ 'x-forwarded-for': '203.0.113.9' });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ reason: 'unverifiable-client-ip' });
  });

  it('Sidecar-nginx mit interner Adresse: 503 statt Bucket für alle', async () => {
    // Der häufigste Kollaps im Eigenhosting: nginx und App auf einem Rechner,
    // X-Real-IP ist 127.0.0.1. Ohne diese Sperre teilten sich alle Besucher einen
    // Zähler — derselbe Fehler, den `'anonymous'` vorher machte, nur verkleidet.
    process.env.CHAT_TRUST_PROXY_IP_HEADERS = 'true';

    expect((await post({ 'x-real-ip': '127.0.0.1' })).status).toBe(503);
    expect((await post({ 'x-forwarded-for': '10.0.0.5' })).status).toBe(503);
    await expect((await post({ 'x-forwarded-for': '::1' })).json()).resolves.toMatchObject({
      reason: 'unverifiable-client-ip',
    });
  });

  it('unbrauchbare Hop-Konfiguration ist ein Konfigurationsfehler, kein Client-Problem', async () => {
    process.env.CHAT_TRUST_PROXY_IP_HEADERS = 'true';
    process.env.CHAT_TRUSTED_PROXY_HOPS = 'zwei';

    const response = await post({ 'x-forwarded-for': '203.0.113.9' });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ reason: 'rate-limit-unconfigured' });
    expect(streamText).not.toHaveBeenCalled();
  });

  it('die signierte Proxy-IP ignoriert die Header-Stufe vollständig', async () => {
    // Stufe 1 hat Vorrang: Ist die Chiffre gesetzt, darf ein zusätzlicher,
    // vorgeblicher XFF-Header die Identität nicht ersetzen oder ergänzen.
    process.env.CHAT_PROXY_IP_SECRET = 'proxy-only-secret';
    process.env.CHAT_TRUST_PROXY_IP_HEADERS = 'true';
    process.env.CHAT_TRUSTED_PROXY_HOPS = '1';

    const response = await post({ 'x-forwarded-for': '203.0.113.9' });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ reason: 'invalid-proxy-ip-signature' });
  });

  it('die signierte Proxy-IP bleibt die empfohlene Stufe', async () => {
    process.env.CHAT_PROXY_IP_SECRET = 'proxy-only-secret';
    process.env.CHAT_TRUST_PROXY_IP_HEADERS = 'true';

    const ip = '203.0.113.8';
    const signature = createHmac('sha256', 'proxy-only-secret').update(ip).digest('hex');
    const unsigned = await post({ 'x-forwarded-for': ip });

    expect(unsigned.status).toBe(401);
    await expect(unsigned.json()).resolves.toMatchObject({ reason: 'invalid-proxy-ip-signature' });
    expect((await post({ 'x-chat-client-ip': ip, 'x-chat-client-ip-signature': signature })).status).toBe(
      200
    );
  });

  it('Development bleibt ohne Proxy-Konfiguration benutzbar (bewusst keine Sperre)', async () => {
    vi.stubEnv('NODE_ENV', 'development');

    expect((await post()).status).toBe(200);
  });
});

describe('pickForwardedIp — Vertrauensvertrag nach Hop-Anzahl, nicht nach Faustregel', () => {
  it('ein Hop: x-real-ip und die Kette nennen dieselbe Adresse', () => {
    // nginx-Klassiker: X-Real-IP aus $remote_addr, XFF um denselben Wert ergänzt.
    expect(pickForwardedIp('203.0.113.9', '203.0.113.9')).toBe('203.0.113.9');
    expect(pickForwardedIp('203.0.113.9', null)).toBe('203.0.113.9');
  });

  it('ein Hop: widersprechen sich beide Header, wird nicht geraten', () => {
    // Bei einem Hop müssen beide Werte dieselbe Adresse nennen. Tun sie es nicht,
    // wurde mindestens einer von ihnen nicht vom Ingress gesetzt — welche Adresse
    // „echt" ist, lässt sich dann nicht sagen. Also Ablehnung (503), kein Raten.
    expect(pickForwardedIp('203.0.113.9', '198.51.100.1')).toBeNull();
  });

  it('ein Hop: das rechte Glied der Kette ist die Client-Adresse', () => {
    expect(pickForwardedIp(null, '198.51.100.7, 203.0.113.5')).toBe('203.0.113.5');
  });

  it('liest IPv6 ebenfalls', () => {
    expect(pickForwardedIp(null, '2001:db8::42')).toBe('2001:db8::42');
  });

  it('verwirft Nicht-IP-Werte, leere Ketten und übergroße Header', () => {
    expect(pickForwardedIp(null, 'not-an-ip')).toBeNull();
    expect(pickForwardedIp('', '')).toBeNull();
    expect(pickForwardedIp(null, '1.2.3.999')).toBeNull();
    expect(pickForwardedIp('a'.repeat(200), null)).toBeNull();
    expect(pickForwardedIp(null, '1.1.1.1, '.repeat(400) + '2.2.2.2')).toBeNull();
  });
});

describe('pickForwardedIp — reale Multi-Proxy-Ketten (Befund 2026-12-16)', () => {
  // Kette `Klient → CDN → Lastverteiler → Route`: der Lastverteiler hängt die
  // CDN-Ausgangsadresse an. Das rechte Glied ist also NICHT der Klient — die
  // alte Regel „rechts ist der Client" hätte allen Besuchern des CDN einen
  // gemeinsamen Bucket gegeben.
  const cdnChain = '203.0.113.9, 198.51.100.7';

  it('zwei Hops: die Klienten-Adresse steht zwei Glieder von rechts', () => {
    expect(pickForwardedIp(null, cdnChain, 2)).toBe('203.0.113.9');
  });

  it('zwei Hops: verschiedene Besucher hinter demselben CDN bekommen verschiedene Schlüssel', () => {
    const firstVisitor = pickForwardedIp(null, '203.0.113.9, 198.51.100.7', 2);
    const secondVisitor = pickForwardedIp(null, '203.0.113.24, 198.51.100.7', 2);

    expect(firstVisitor).toBe('203.0.113.9');
    expect(secondVisitor).toBe('203.0.113.24');
    expect(firstVisitor).not.toBe(secondVisitor);
  });

  it('dokumentiert die Gefahr: ein zu niedrig gezählter Hop landet bei der CDN-Adresse', () => {
    // Wäre hops=1, teilten sich alle Besucher des CDN einen Bucket. Der Test hält
    // fest, dass die Hop-Zahl keine Dekoration ist — sie entscheidet über Kollaps.
    expect(pickForwardedIp(null, cdnChain, 1)).toBe('198.51.100.7');
  });

  it('drei Hops (CDN → LB → Sidecar) zählen von rechts weiter durch', () => {
    const chain = '203.0.113.9, 198.51.100.7, 198.51.100.9';
    expect(pickForwardedIp(null, chain, 3)).toBe('203.0.113.9');
  });

  it('vorgebbare Glieder links verschieben den Schlüssel nicht', () => {
    // Ein Klient, der selbst XFF-Einträge mitschickt, bläst nur die Kette auf.
    // Gezählt wird von rechts, deshalb bleibt die Antwort dieselbe.
    const padded = '8.8.8.8, 9.9.9.9, 203.0.113.9, 198.51.100.7';
    expect(pickForwardedIp(null, padded, 2)).toBe('203.0.113.9');
  });

  it('Kette kürzer als die deklarierten Hops: Ablehnung statt Rückfall aufs linke Glied', () => {
    expect(pickForwardedIp(null, '203.0.113.9', 2)).toBeNull();
    expect(pickForwardedIp('203.0.113.9', null, 2)).toBeNull();
  });

  it('ein nicht-IP-Glied in den eigenen Hops heißt: Ingress anders als erklärt', () => {
    expect(pickForwardedIp(null, '203.0.113.9, unknown', 2)).toBeNull();
    expect(pickForwardedIp(null, '203.0.113.9, unknown', 1)).toBeNull();
  });

  it('Klammer- und Mapped-Schreibweise ergeben denselben Schlüssel', () => {
    // Sonst macht sich ein Klient aus einer Adresse mehrere Bucket (Limit umgangen).
    expect(pickForwardedIp(null, '[2001:DB8::42]')).toBe('2001:db8::42');
    expect(pickForwardedIp(null, '::FFFF:203.0.113.5')).toBe('203.0.113.5');
    // Führende Nullen in v6-Gruppen werden nicht weiter kanonisiert: die schreibt
    // der Ingress selbst, nicht der Klient — eine volle v6-Normalisierung wäre
    // Extra-Zustand ohne Gewinn gegen die eigentliche Frage (wer ist der Klient?).
    expect(pickForwardedIp(null, '2001:0DB8::42')).toBe('2001:0db8::42');
  });

  it.each([
    ['Loopback v4', '127.0.0.1'],
    ['this-network', '0.0.0.0'],
    ['RFC-1918 /8', '10.1.2.3'],
    ['RFC-1918 /12', '172.20.5.6'],
    ['RFC-1918 /16', '192.168.1.9'],
    ['Link-local', '169.254.5.5'],
    ['Multicast', '224.0.0.5'],
    ['Broadcast', '255.255.255.255'],
    ['Loopback v6', '::1'],
    ['Unspecified v6', '::'],
    ['ULA', 'fd12::1'],
    ['Link-local v6', 'fe80::1'],
    ['Multicast v6', 'ff02::1'],
    ['Mapped-Loopback', '::ffff:127.0.0.1'],
  ])('interne Adresse %s ist kein Bucket-Schlüssel', (_label, ip) => {
    // Der häufigste Kollaps-Grund: ein Sidecar-nginx auf demselben Rechner setzt
    // X-Real-IP: 127.0.0.1, und alle Besucher teilen sich einen Zähler.
    expect(pickForwardedIp(ip, null)).toBeNull();
    expect(pickForwardedIp(null, ip)).toBeNull();
    // Und an der Stelle, die bei zwei Hops als Klient gelesen würde.
    expect(pickForwardedIp(null, `${ip}, 198.51.100.7`, 2)).toBeNull();
  });

  it('interne Adresse zwischen zwei eigenen Hops stört nicht', () => {
    // Üblich in Cloud-Netzen: der Lastverteiler sieht die VNet-Ausgangsadresse des
    // CDN. Die Klienten-Adresse bleibt außen — nur sie darf nicht intern sein.
    expect(pickForwardedIp(null, '203.0.113.9, 10.1.2.3', 2)).toBe('203.0.113.9');
    expect(pickForwardedIp(null, '203.0.113.9, 198.51.100.7, 127.0.0.1', 3)).toBe('203.0.113.9');
  });

  it('Carrier-Grade-NAT bleibt zulässig (gemeinsamer Schlüssel ist dort die Realität)', () => {
    // 100.64.0.0/10 ist kein Ingress-Interne, sondern echte Mobilnutzer. Ihnen
    // den Chat zu sperren wäre Ausschluss mit Publikum, kein Konfigurationsfehler.
    expect(pickForwardedIp(null, '100.64.0.1')).toBe('100.64.0.1');
  });
});

describe('parseTrustedProxyHops — CHAT_TRUSTED_PROXY_HOPS', () => {
  it('leer heißt ein Hop', () => {
    expect(parseTrustedProxyHops(undefined)).toBe(1);
    expect(parseTrustedProxyHops('')).toBe(1);
    expect(parseTrustedProxyHops('   ')).toBe(1);
  });

  it('nimmt ganze Zahlen 1 bis 8', () => {
    expect(parseTrustedProxyHops('2')).toBe(2);
    expect(parseTrustedProxyHops(' 3 ')).toBe(3);
    expect(parseTrustedProxyHops('8')).toBe(8);
  });

  it.each(['0', '9', '-1', '1.5', 'zwei', '12', '2.0', '+2'])('lehnt „%s" ab', (raw) => {
    expect(parseTrustedProxyHops(raw)).toBeNull();
  });
});

describe('S3 — unbehandelte Ausnahmen werden zu einem sauberen 500', () => {
  const payload = JSON.stringify({ messages: [{ id: 'crash', role: 'user', content: 'Hallo' }] });

  const post = () =>
    POST(
      new Request('http://localhost/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      })
    );

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.OPENAI_API_KEY = 'test_key';
    delete process.env.CHAT_SHARED_SECRET;
    delete process.env.CHAT_PROXY_IP_SECRET;
    delete process.env.DATABASE_URL;
  });

  it('fängt einen Wurf aus convertToModelMessages zu JSON mit Sicherheitsheadern ab', async () => {
    // validateMessages prüft Rolle und Länge, nicht die Payload-Form eines
    // tool-/data-Parts — das SDK wirft erst danach.
    vi.mocked(convertToModelMessages).mockRejectedValueOnce(new Error('invalid part payload'));

    const response = await post();

    expect(response.status).toBe(500);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');

    const body = await response.json();
    expect(body).toEqual({ error: 'Internal Server Error' });
    // interne Meldung nach außen: nein
    expect(JSON.stringify(body)).not.toContain('invalid part payload');
  });

  it('fängt auch einen Wurf aus streamText ab', async () => {
    vi.mocked(streamText).mockImplementationOnce(() => {
      throw new Error('provider exploded');
    });

    const response = await post();

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: 'Internal Server Error' });
  });
});

describe('S4 — unvollständige Tool-/Data-Parts enden bei der Eingabeprüfung (400)', () => {
  /** Eine Nachricht mit genau einem Part, wie der Client sie schicken würde. */
  const postPart = async (part: unknown, role = 'assistant') =>
    POST(
      new Request('http://localhost/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [
            { id: 'p-1', role: 'user', content: 'Hallo' },
            { id: 'p-2', role, parts: [part] },
          ],
        }),
      })
    );

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.OPENAI_API_KEY = 'test_key';
    delete process.env.CHAT_SHARED_SECRET;
    delete process.env.CHAT_PROXY_IP_SECRET;
    delete process.env.DATABASE_URL;
  });

  /**
   * Der Kern des Befunds: vorher warf das SDK über diesen Payload, die Route
   * antwortete 500. Jetzt lehnt die Eingabeprüfung — also darf das SDK nie
   * erreichbar sein, und der Top-Level-Fänger bleibt ungenutzt.
   */
  it.each([
    ['tool-Part ohne toolCallId', { type: 'tool-search', state: 'output-available', input: {}, output: 1 }],
    ['tool-Part ohne Namen', { type: 'tool-', toolCallId: 'c1', state: 'input-available', input: {} }],
    [
      'dynamic-tool ohne toolName',
      { type: 'dynamic-tool', toolCallId: 'c1', state: 'input-available', input: {} },
    ],
    [
      'tool-Part mit unbekanntem Zustand',
      { type: 'tool-search', toolCallId: 'c1', state: 'fertig', input: {} },
    ],
    ['tool-Part ohne input', { type: 'tool-search', toolCallId: 'c1', state: 'input-available' }],
    [
      'output-available ohne output',
      { type: 'tool-search', toolCallId: 'c1', state: 'output-available', input: {} },
    ],
    [
      'output-error ohne errorText',
      { type: 'tool-search', toolCallId: 'c1', state: 'output-error', input: {} },
    ],
    [
      'approval-responded ohne approval',
      { type: 'tool-search', toolCallId: 'c1', state: 'approval-responded', input: {} },
    ],
    [
      'output-denied ohne Entscheidung',
      {
        type: 'tool-search',
        toolCallId: 'c1',
        state: 'output-denied',
        input: {},
        approval: { id: 'a1' },
      },
    ],
    ['data-Part ohne Namen', { type: 'data-', data: { plan: 1 } }],
    ['data-Part ohne Payload', { type: 'data-plan' }],
    ['data-Part mit undefined-Payload', { type: 'data-plan', data: undefined }],
    ['file-Part ohne url', { type: 'file', mediaType: 'image/png' }],
    ['file-Part mit relativer url', { type: 'file', mediaType: 'image/png', url: 'bilder/plan.png' }],
    ['file-Part ohne mediaType', { type: 'file', url: 'https://example.test/a.png' }],
    ['source-url ohne sourceId', { type: 'source-url', url: 'https://example.test' }],
    ['source-document ohne title', { type: 'source-document', sourceId: 's1', mediaType: 'text/markdown' }],
    ['reasoning ohne text', { type: 'reasoning' }],
    ['text-Part mit unbekanntem state', { type: 'text', text: 'a', state: 'fertig' }],
    ['unbekannter Part-Typ', { type: 'chart', spec: {} }],
  ])('weist %s als 400 zurück', async (_label, part) => {
    const response = await postPart(part);

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(typeof body.error).toBe('string');
    expect(body.error.length).toBeGreaterThan(0);
    // Nachweis, dass die Absage aus der Eingabeprüfung kommt: Das SDK wurde
    // nie aufgerufen, der Top-Level-Fänger hatte nichts zu tun.
    expect(convertToModelMessages).not.toHaveBeenCalled();
    expect(streamText).not.toHaveBeenCalled();
  });

  it('nennt den fehlenden Eintrag beim Namen', async () => {
    const response = await postPart({ type: 'tool-search', state: 'input-available', input: {} });

    await expect(response.json()).resolves.toEqual({
      error: 'Tool message part requires a toolCallId',
    });
  });

  it('lehnt eine Nachricht ohne content und ohne parts ab', async () => {
    const response = await POST(
      new Request('http://localhost/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ id: 'leer', role: 'user' }] }),
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'Message requires content or parts' });
    expect(convertToModelMessages).not.toHaveBeenCalled();
  });

  it.each([
    ['step-start', { type: 'step-start' }],
    ['text', { type: 'text', text: 'Antwort', state: 'done' }],
    ['reasoning', { type: 'reasoning', text: 'Überlegung', state: 'streaming' }],
    [
      'tool-Part vollständig',
      { type: 'tool-search', toolCallId: 'c1', state: 'output-available', input: { q: 'a' }, output: 3 },
    ],
    [
      'tool-Part input-streaming ohne input',
      { type: 'tool-search', toolCallId: 'c1', state: 'input-streaming' },
    ],
    [
      'dynamic-tool vollständig',
      {
        type: 'dynamic-tool',
        toolName: 'querschnitt',
        toolCallId: 'c2',
        state: 'output-error',
        input: {},
        errorText: 'Zeitüberschreitung',
      },
    ],
    [
      'tool-Part mit Approval',
      {
        type: 'tool-search',
        toolCallId: 'c3',
        state: 'approval-responded',
        input: {},
        approval: { id: 'a1', approved: true },
      },
    ],
    ['data-Part mit Payload', { type: 'data-plan', id: 'd1', data: { nodes: 4 } }],
    ['file-Part mit url', { type: 'file', mediaType: 'image/png', url: 'https://example.test/a.png' }],
    ['source-url vollständig', { type: 'source-url', sourceId: 's1', url: 'https://example.test' }],
  ])('lässt den wohlgeformten %s-Part durch', async (_label, part) => {
    const response = await postPart(part);

    expect(response.status).not.toBe(400);
    expect(convertToModelMessages).toHaveBeenCalled();
  });

  it('zählt reasoning-Text in dasselbe Budget wie text', async () => {
    const response = await POST(
      new Request('http://localhost/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: Array.from({ length: 5 }, (_unused, index) => ({
            id: `r-${index}`,
            role: 'assistant',
            parts: [{ type: 'reasoning', text: 'x'.repeat(9000) }],
          })),
        }),
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: 'Total text too long. Maximum is 40000 characters',
    });
  });

  it('übersetzt das Legacy-Format content → parts, bevor das SDK liest', async () => {
    // Gemessen am installierten `ai@7`: eine Nutzer-Nachricht ohne `parts` wirft
    // dort `TypeError: Cannot read properties of undefined (reading 'map')`.
    // Die Route akzeptiert die Form weiter, stellt sie aber vorher um.
    const response = await POST(
      new Request('http://localhost/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ id: 'legacy', role: 'user', content: 'Hallo' }] }),
      })
    );

    expect(response.status).toBe(200);
    expect(convertToModelMessages).toHaveBeenCalledWith([
      { id: 'legacy', role: 'user', content: 'Hallo', parts: [{ type: 'text', text: 'Hallo' }] },
    ]);
  });

  it('lässt Rollen tool und data unverändert durch die Prüfung', async () => {
    // Bewusst keine Änderung in dieser Runde: `convertToModelMessages` kennt diese
    // Rollen nicht (gemessen: MessageConversionError), der Top-Level-Fänger macht
    // daraus ein kontrolliertes 500. Die Statuscodes der Validierung sind hier
    // überlagert von einem bestehenden Vertragstest — siehe PR-Bericht.
    const response = await POST(
      new Request('http://localhost/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ id: 't1', role: 'tool', content: 'tool output' }] }),
      })
    );

    expect(response.status).not.toBe(400);
  });
});

describe('Dev-Server-Exposition (Review-Fund5)', () => {
  const payload = JSON.stringify({ messages: [{ id: 'dev-exposed', role: 'user', content: 'Hallo' }] });

  const postDev = () =>
    POST(
      new Request('http://localhost/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://localhost', Host: 'localhost' },
        body: payload,
      })
    );

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.OPENAI_API_KEY = 'test_key';
    delete process.env.DATABASE_URL;
    delete process.env.CHAT_SHARED_SECRET;
    delete process.env.CHAT_PROXY_IP_SECRET;
    // Bewusst exponierter Dev-Server (npm run dev:preview).
    vi.stubEnv('DEV_SERVER_EXPOSED', '1');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('lehnt ohne Shared Secret ab, sobald der Dev-Server bewusst exponiert ist', async () => {
    const response = await postDev();

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      reason: 'dev-server-exposed-missing-shared-secret',
    });
  });

  it('bleibt ohne Expositions-Flag offen — Loopback-Dev braucht weiterhin kein Secret', async () => {
    delete process.env.DEV_SERVER_EXPOSED;

    const response = await postDev();

    expect(response.status).not.toBe(401);
  });
});
