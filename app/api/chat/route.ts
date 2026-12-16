/*
 * Chat-Endpunkt (Development-Server oder separates Node-Backend, ADR 0021):
 * Läuft im Static Export (`output: 'export'`) nicht. Für die statische App ist
 * ein Same-Origin-Reverse-Proxy erforderlich; direkte Cross-Origin-Endpunkte
 * werden vom Client nicht unterstützt.
 *
 * Typisierung (FOLLOW-UP aus dem Altbestand, 2026-10-02 erledigt):
 * Client-Nachrichten kommen als `unknown` herein und werden in
 * `validateMessages` zur Laufzeit geprüft; erst danach tragen sie den
 * `Message`-Typ. Datenbankzeilen werden an der Kante in benannte Row-Typen
 * überführt — keine `any`-Flucht mehr (AGENTS.md M6-1).
 */
import { createHmac, timingSafeEqual as cryptoTimingSafeEqual } from 'node:crypto';
import { createOpenAI } from '@ai-sdk/openai';
import { streamText, embed, convertToModelMessages } from 'ai';
import type { UIMessage } from 'ai';
import pool from '../../../lib/db';
import type { PoolClient } from 'pg';

interface Message {
  id: string;
  role: 'system' | 'user' | 'assistant' | 'tool' | 'data';
  content: string;
  parts?: UIMessage['parts'];
}

/** Zeile der Knowledge-Chunks-Tabelle (nur die gelesenen Spalten). */
type KnowledgeRow = { content: unknown };

/** Zeile der Produktabfrage (nur die gelesenen Spalten). */
type ProductRow = {
  name: string;
  brand: string;
  price: number;
  cross_section: number;
};

/** Validiertes Kabel aus einer Nutzer-Stückliste. */
type BomCable = { crossSection: number; length?: number };

/** Empfehlung für die Antwort, gruppiert nach Querschnitt. */
type BomRecommendation = {
  needed_crossSection: number;
  length: number | undefined;
  recommendations: ProductRow[];
};

const openai = createOpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

// Allow streaming responses up to 30 seconds
export const maxDuration = 30;

// ---------------------------------------------------------------------------
// Prozesslokale Zusatzbremse, KEIN Ersatz für ein ingress-weites Limit:
// mehrere Instanzen teilen diesen Zustand nicht. Produktionsbetrieb braucht
// zusätzlich ein gemeinsames Limit am vertrauenswürdigen Reverse-Proxy.
// ---------------------------------------------------------------------------
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 10;
const RATE_LIMIT_MAX_KEYS = 2_000;
const RATE_LIMIT_GLOBAL_MAX = 120;
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
let globalWindow = { count: 0, resetAt: 0 };

function pruneRateLimitMap(now: number): void {
  if (rateLimitMap.size < RATE_LIMIT_MAX_KEYS) return;
  for (const [key, value] of rateLimitMap) {
    if (value.resetAt < now) rateLimitMap.delete(key);
  }
  // Immer noch zu groß (alle Einträge frisch): die ältesten zuerst räumen.
  while (rateLimitMap.size >= RATE_LIMIT_MAX_KEYS) {
    const oldest = rateLimitMap.keys().next();
    if (oldest.done) break;
    rateLimitMap.delete(oldest.value);
  }
}

/**
 * Uses a client IP only when a trusted same-origin proxy signs it. Raw
 * X-Forwarded-For/X-Real-IP headers are client-controlled on direct access.
 * The proxy must overwrite these application headers and keep the HMAC key
 * server-side; without that contract every request shares the anonymous bucket.
 */
function getClientIp(req: Request): string | null {
  const secret = process.env.CHAT_PROXY_IP_SECRET;
  if (!secret) return 'anonymous';

  const ip = req.headers.get('x-chat-client-ip') ?? '';
  const signature = req.headers.get('x-chat-client-ip-signature') ?? '';
  if (!ip || !/^[a-f0-9]{64}$/i.test(signature)) return null;

  const expected = createHmac('sha256', secret).update(ip).digest();
  const provided = Buffer.from(signature, 'hex');
  return provided.length === expected.length && cryptoTimingSafeEqual(provided, expected) ? ip : null;
}

function checkRateLimit(
  req: Request,
  ip = getClientIp(req) ?? 'anonymous'
): { allowed: boolean; retryAfter: number } {
  // Rate-Limiting wird in der Test-Umgebung deaktiviert, damit deterministische
  // Integrationstests nicht durch den gemeinsamen In-Memory-Zähler blockieren.
  if (process.env.NODE_ENV === 'test') {
    return { allowed: true, retryAfter: 0 };
  }
  const now = Date.now();
  if (globalWindow.resetAt < now) globalWindow = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
  pruneRateLimitMap(now);

  // Check the authenticated per-IP bucket first. A client already over its
  // individual allowance must not drain the shared budget for other clients.
  const existing = rateLimitMap.get(ip);
  if (existing && existing.resetAt >= now && existing.count >= RATE_LIMIT_MAX_REQUESTS) {
    return { allowed: false, retryAfter: Math.ceil((existing.resetAt - now) / 1000) };
  }

  // Count every request that passes the per-IP check before parsing its body:
  // this also bounds floods of malformed payloads from many distinct clients.
  if (globalWindow.count >= RATE_LIMIT_GLOBAL_MAX) {
    return { allowed: false, retryAfter: Math.ceil((globalWindow.resetAt - now) / 1000) };
  }

  if (!existing || existing.resetAt < now) {
    rateLimitMap.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
  } else {
    existing.count += 1;
  }
  globalWindow.count += 1;
  return { allowed: true, retryAfter: 0 };
}

/**
 * S1 (AUDIT): Die Route war **fail-open** — ohne gesetztes `CHAT_SHARED_SECRET`
 * durfte jeder, der den Endpunkt erreicht, auf Kosten des Betreibers Tokens
 * verbrauchen. Schlimmer: Der Schlüssel wurde als `NEXT_PUBLIC_CHAT_TOKEN`
 * ausgeliefert und landete damit im Client-Bundle — ein „Secret“, das jeder
 * Besucher im Quelltext lesen kann (und das in einer statisch gehosteten
 * Variante zwangsläufig öffentlich ist).
 *
 * Production verlangt ausnahmslos ein serverseitiges `CHAT_SHARED_SECRET`,
 * das der vertrauenswürdige Same-Origin-Proxy als `x-chat-token` ergänzt.
 * Origin/Host-Header sind keine Authentifizierung und ersetzen das Secret nie.
 */
function unauthorized(reason: string): Response {
  return new Response(JSON.stringify({ error: 'Unauthorized', reason }), {
    status: 401,
    headers: applySecurityHeaders(new Headers({ 'Content-Type': 'application/json' })),
  });
}

/** Vergleich ohne frühen Abbruch (Timing-Seite bei Shared Secrets). */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function assertAuthorized(req: Request): Response | null {
  const expected = process.env.CHAT_SHARED_SECRET;
  if (!expected) {
    // Production is never authorized by Origin/Host alone. Same-origin routing
    // is not authentication; the trusted proxy must inject the server secret.
    if (process.env.NODE_ENV === 'production') return unauthorized('missing-shared-secret');
    // Review-Fund5: Der normale Dev-Server lauscht nur auf 127.0.0.1
    // (`npm run dev`) — Loopback-Betrieb bleibt ohne Secret komfortabel
    // offen. Wird der Dev-Server bewusst exponiert (`npm run dev:preview`
    // bindet 0.0.0.0 und setzt DEV_SERVER_EXPOSED=1), greift hier dieselbe
    // Fail-Closed-Regel wie in Production: ohne Secret darf niemand, der den
    // Server über das Netz erreicht, den OPENAI_API_KEY über /api/chat
    // verbrennen. Das Flag lebt in der Server-Environment und ist vom Client
    // nicht umschaltbar; ein Host-Header wäre es (nicht verlässlich).
    if (process.env.DEV_SERVER_EXPOSED === '1') {
      return unauthorized('dev-server-exposed-missing-shared-secret');
    }
    return null;
  }

  const provided = req.headers.get('x-chat-token') ?? '';
  return timingSafeEqual(provided, expected) ? null : unauthorized('invalid-token');
}

function applySecurityHeaders(headers: Headers): Headers {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  return headers;
}

const badRequest = (error: string, status = 400): Response =>
  new Response(JSON.stringify({ error }), {
    status,
    headers: applySecurityHeaders(new Headers({ 'Content-Type': 'application/json' })),
  });

const MAX_REQUEST_BODY_BYTES = 256 * 1024;

/** Enforces a byte budget while streaming, before JSON.parse allocates the full payload. */
async function readJsonBody(req: Request): Promise<{ body: unknown } | { response: Response }> {
  const declaredLength = Number(req.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BODY_BYTES) {
    return { response: badRequest('Request body too large', 413) };
  }

  if (!req.body) return { response: badRequest('Invalid JSON body') };
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > MAX_REQUEST_BODY_BYTES) {
        await reader.cancel();
        return { response: badRequest('Request body too large', 413) };
      }
      chunks.push(value);
    }

    const bytes = new Uint8Array(byteLength);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { body: JSON.parse(new TextDecoder().decode(bytes)) as unknown };
  } catch {
    return { response: badRequest('Invalid JSON body') };
  } finally {
    reader.releaseLock();
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

function validateMessages(messages: unknown[]): Response | null {
  const MAX_MESSAGES = 100;
  const MAX_CONTENT_LENGTH = 10000;
  const MAX_TOTAL_TEXT_LENGTH = 40000;
  const MAX_PARTS = 10;
  let totalTextLength = 0;

  if (!Array.isArray(messages) || messages.length === 0) {
    return badRequest('messages must be a non-empty array');
  }

  if (messages.length > MAX_MESSAGES) {
    return badRequest(`Too many messages. Maximum is ${MAX_MESSAGES}`);
  }

  for (const msg of messages) {
    if (!isRecord(msg)) {
      return badRequest('Invalid message format');
    }

    if (typeof msg.id !== 'string' || msg.id.length === 0) {
      return badRequest('Message id is required and must be a string');
    }

    // S2 (AUDIT): Der Client konnte `role: 'system'` mitschicken und damit
    // eigene Anweisungen auf Systemebene in den Prompt legen. Die Rolle des
    // Systemprompts vergibt ausschließlich der Server (siehe unten).
    if (msg.role === 'system') {
      return badRequest('Message role not allowed');
    }

    if (msg.role !== 'user' && msg.role !== 'assistant' && msg.role !== 'tool' && msg.role !== 'data') {
      return badRequest('Invalid message role');
    }

    if (msg.content !== undefined && typeof msg.content !== 'string') {
      return badRequest('Message content must be a string');
    }

    if (typeof msg.content === 'string') {
      if (msg.content.length > MAX_CONTENT_LENGTH) {
        return badRequest(`Message content too long. Maximum is ${MAX_CONTENT_LENGTH} characters`);
      }
      totalTextLength += msg.content.length;
      if (totalTextLength > MAX_TOTAL_TEXT_LENGTH) {
        return badRequest(`Total text too long. Maximum is ${MAX_TOTAL_TEXT_LENGTH} characters`);
      }
    }

    if (msg.parts !== undefined) {
      if (!Array.isArray(msg.parts)) {
        return badRequest('Message parts must be an array');
      }

      if (msg.parts.length > MAX_PARTS) {
        return badRequest(`Too many message parts. Maximum is ${MAX_PARTS}`);
      }

      for (const part of msg.parts) {
        if (!isRecord(part) || typeof part.type !== 'string' || part.type.length === 0) {
          return badRequest('Invalid message part format');
        }
        if (part.type === 'text') {
          if (typeof part.text !== 'string') return badRequest('Text message part must contain a string');
          if (part.text.length > MAX_CONTENT_LENGTH) {
            return badRequest(`Message part text too long. Maximum is ${MAX_CONTENT_LENGTH} characters`);
          }
          totalTextLength += part.text.length;
          if (totalTextLength > MAX_TOTAL_TEXT_LENGTH) {
            return badRequest(`Total text too long. Maximum is ${MAX_TOTAL_TEXT_LENGTH} characters`);
          }
        }
      }
    }
  }

  return null;
}

async function performKnowledgeRAG(client: PoolClient, userQuery: string): Promise<string> {
  const { embedding } = await embed({
    model: openai.embedding('text-embedding-3-small'),
    value: userQuery,
  });

  const knowledgeQuery = `
    SELECT content, metadata
    FROM Knowledge_Chunks
    ORDER BY embedding <-> $1::vector
    LIMIT 3
  `;
  const knowledgeRes = await client.query(knowledgeQuery, [JSON.stringify(embedding)]);
  const rows = knowledgeRes.rows as KnowledgeRow[];
  return rows.map((row) => String(row.content)).join('\n\n');
}

/**
 * Robustes BOM-Parsing: Akzeptiert ```json ... ``` sowohl mit LF als auch
 * CRLF, mit oder ohne Sprache, mit beliebiger Einrückung und erlaubt
 * vor-/nachgestellten Text im selben User-Part.
 */
function extractBomJson(userQuery: string): string | null {
  if (!userQuery) return null;
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/i;
  const match = userQuery.match(fenceRegex);
  if (!match || !match[1]) return null;
  return match[1].trim();
}

/** Querschnitt ist eine endliche, positive Zahl in einem plausiblen Bereich (mm²). */
const isValidCrossSection = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 1000;

/** Länge ist optional; wenn vorhanden, eine endliche, nicht-negative Zahl (m). */
const isValidLength = (value: unknown): boolean =>
  value === undefined || (typeof value === 'number' && Number.isFinite(value) && value >= 0);

/** Type-Guard für ein Kabelobjekt aus der Nutzer-Stückliste. */
function isBomCable(value: unknown): value is BomCable {
  return isRecord(value) && isValidCrossSection(value.crossSection) && isValidLength(value.length);
}

async function extractAndProcessBOM(client: PoolClient, userQuery: string): Promise<string> {
  const bomContent = extractBomJson(userQuery);
  if (!bomContent) {
    return '';
  }

  let bom: unknown;
  try {
    bom = JSON.parse(bomContent);
  } catch (e) {
    console.error('Failed to parse BOM JSON:', e);
    return '';
  }
  // Security: Validate parsed JSON structure and types
  if (!isRecord(bom) || !Array.isArray(bom.cables)) {
    return '';
  }

  // DoS Protection: Limit the number of items processed
  const MAX_BOM_CABLES = 50;
  const rawCables: unknown[] = bom.cables.slice(0, MAX_BOM_CABLES);

  // Input Validation: Filter for valid cable objects with numeric cross-sections
  const validCables = rawCables.filter(isBomCable);

  const uniqueCrossSections = Array.from(new Set(validCables.map((cable) => cable.crossSection)));

  const recommendedProducts: BomRecommendation[] = [];

  if (uniqueCrossSections.length > 0) {
    // Optimized: Fetch all matching products for all unique crossSections in a single query
    // Using a Window Function (ROW_NUMBER) to get the top 2 cheapest products per cross_section
    const productQuery = `
      WITH RankedProducts AS (
        SELECT name, brand, price, cross_section,
               ROW_NUMBER() OVER(PARTITION BY cross_section ORDER BY price ASC) as rank
        FROM Components
        WHERE type = 'cable' AND cross_section = ANY($1)
      )
      SELECT name, brand, price, cross_section
      FROM RankedProducts
      WHERE rank <= 2
      ORDER BY cross_section, price ASC
    `;
    const productRes = await client.query(productQuery, [uniqueCrossSections]);
    const productRows = productRes.rows as ProductRow[];

    // Group the database results by cross_section for efficient lookup
    const productsByCrossSection = new Map<number, ProductRow[]>();
    for (const row of productRows) {
      const cs = row.cross_section;
      const arr = productsByCrossSection.get(cs) ?? [];
      arr.push(row);
      productsByCrossSection.set(cs, arr);
    }

    // Map back to the validated cables list to preserve order and include lengths
    for (const cable of validCables) {
      const recommendations = productsByCrossSection.get(cable.crossSection);
      if (recommendations) {
        recommendedProducts.push({
          needed_crossSection: cable.crossSection,
          length: cable.length,
          recommendations,
        });
      }
    }
  }

  if (recommendedProducts.length > 0) {
    return JSON.stringify(recommendedProducts, null, 2);
  }

  return '';
}

/** Erster nicht-leerer Text-Part der Nachricht, sonst der Inhalt (Legacy-Format). */
function userQueryOf(message: Message | undefined): string {
  if (!message) return '';
  const textParts = message.parts
    ?.map((part) => (part.type === 'text' ? part.text : null))
    .filter((text): text is string => Boolean(text));
  return (textParts && textParts.length > 0 ? textParts[0] : message.content) || '';
}

export async function POST(req: Request) {
  if (!process.env.OPENAI_API_KEY) {
    const headers = applySecurityHeaders(new Headers());
    return new Response(JSON.stringify({ error: 'Missing OpenAI API Key configuration' }), {
      status: 500,
      headers,
    });
  }

  // Auth + Rate-Limit
  const authError = assertAuthorized(req);
  if (authError) return authError;

  const clientIp = getClientIp(req);
  if (process.env.CHAT_PROXY_IP_SECRET && clientIp === null) {
    return unauthorized('invalid-proxy-ip-signature');
  }
  const rate = checkRateLimit(req, clientIp ?? 'anonymous');
  if (!rate.allowed) {
    const headers = applySecurityHeaders(new Headers({ 'Retry-After': String(rate.retryAfter) }));
    return new Response(JSON.stringify({ error: 'Too many requests' }), {
      status: 429,
      headers,
    });
  }

  const parsedBody = await readJsonBody(req);
  if ('response' in parsedBody) return parsedBody.response;
  const body = parsedBody.body;

  if (!isRecord(body) || !Array.isArray(body.messages) || body.messages.length === 0) {
    const headers = applySecurityHeaders(new Headers());
    return new Response(JSON.stringify({ error: 'messages must be a non-empty array' }), {
      status: 400,
      headers,
    });
  }

  // Die Laufzeitprüfung in validateMessages ist die Quelle dieses Typs: Sie
  // prüft id (nicht-leerer String), Rolle (user/assistant/tool/data — system
  // wird zurückgewiesen), content (String, Länge) und parts (Array, Text-Länge).
  const messages = body.messages as Message[];

  const validationError = validateMessages(messages);
  if (validationError) {
    return validationError;
  }

  const latestMessage = messages[messages.length - 1];
  const userQuery = userQueryOf(latestMessage);

  let contextText = '';
  let productRecommendations = '';

  // Datenbank nur anfassen, wenn eine DATABASE_URL konfiguriert ist. Im
  // Static-Export ohne Backend schlägt die RAG-Pipeline sonst stillschweigend
  // pro Request fehl.
  if (process.env.DATABASE_URL) {
    let dbClient;
    try {
      dbClient = await pool.connect();
      contextText = await performKnowledgeRAG(dbClient, userQuery);
      productRecommendations = await extractAndProcessBOM(dbClient, userQuery);
    } catch (error) {
      console.error('Error during RAG pipeline:', error);
    } finally {
      if (dbClient) {
        dbClient.release();
      }
    }
  }

  // 4. Construct System Prompt
  const systemPrompt = `
Du bist ein erfahrener Camper-Ausbau Assistent und Senior Elektriker.
Beantworte die Fragen des Nutzers basierend auf deinem Wissen und dem folgenden Kontext aus unserer Datenbank.

Prüfe den Schaltplan auf folgende Fehler nach VDE-Norm:
- Fehlt ein FI-Schutzschalter (RCD mit ≤ 30 mA) nach dem Landstrom-Eingang? Falls ja, warne den Nutzer, da dies nach DIN VDE 0100-721 illegal ist.
- Werden starre NYM-Kabel verwendet? Erinnere den Nutzer, dass massive Klasse-1-Leiter im Fahrzeug unzulässig sind; zulässig sind Leiter der Klasse 5 oder Klasse 2 (mind. 7 Drähte) bzw. umhüllte flexible Leitungen.
- Prüfe, ob der Wechselrichter-Verlust von ca. 15% (Faktor 0.85) bei 230V-Geräten beachtet wurde.

Formatiere dein KI-Gutachten übersichtlich und verwende Warn-Icons bei gefundenen Fehlern.

WICHTIGER KONTEXT AUS DER DATENBANK:
${contextText ? contextText : 'Kein spezifischer Kontext gefunden.'}

${
  productRecommendations
    ? `
DER NUTZER HAT EINE STÜCKLISTE (BOM) GESENDET.
HIER SIND VERIFIZIERTE PRODUKT-EMPFEHLUNGEN AUS UNSERER DATENBANK, PASSEND ZUR STÜCKLISTE:
${productRecommendations}

Bitte beziehe diese günstigen, passenden Produkte in deine Antwort ein und schlage sie dem Nutzer vor.
`
    : ''
}

Antworte auf Deutsch, sei hilfreich und verständlich.
  `;

  // 5. Call LLM with the injected system prompt
  // Die Nachrichten sind laufzeitgeprüft (validateMessages); die SDK-Typen
  // verlangen die vollständige UIMessage-Struktur, die der Client zusätzlich
  // mitschickt — der Cast über unknown macht die geprüfte Annahme sichtbar,
  // statt `any` durchzureichen.
  const modelMessages = await convertToModelMessages(messages as unknown as UIMessage[]);
  const result = streamText({
    model: openai('gpt-4o-mini'),
    messages: [{ role: 'system', content: systemPrompt }, ...modelMessages],
  });

  const response = result.toUIMessageStreamResponse({
    originalMessages: messages as unknown as UIMessage[],
    generateMessageId: () => `msg_${Date.now()}`,
  });

  applySecurityHeaders(response.headers);
  return response;
}
