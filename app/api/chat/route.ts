/*
 * Chat-Endpunkt (Development-Server oder separates Node-Backend, ADR 0021):
 * Läuft im Static Export (`output: 'export'`) nicht. Für die statische App ist
 * ein Same-Origin-Reverse-Proxy erforderlich; direkte Cross-Origin-Endpunkte
 * werden vom Client nicht unterstützt.
 *
 * Typisierung (FOLLOW-UP aus dem Altbestand, 2026-10-02 erledigt):
 * Client-Nachrichten kommen als `unknown` herein und werden in
 * `validateMessages` zur Laufzeit geprüft (Rollen, Längen, Parts inkl. ihrer
 * Payload-Pflichten); erst danach tragen sie den `Message`-Typ. Datenbankzeilen werden an der Kante in benannte Row-Typen
 * überführt — keine `any`-Flucht mehr (AGENTS.md M6-1).
 */
import { createHmac, timingSafeEqual as cryptoTimingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { createOpenAI } from '@ai-sdk/openai';
import { streamText, embed, convertToModelMessages } from 'ai';
import type { UIMessage } from 'ai';
import pool from '../../../lib/db';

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

/** Länge der Rate-Limit-Schlüssel nach oben begrenzen (Header sind Nutzereingabe). */
const MAX_IP_HEADER_LENGTH = 120;

/** Ein Ingress-Hop zwischen Klient und Route — der übliche Fall. */
const DEFAULT_TRUSTED_PROXY_HOPS = 1;
/**
 * Nach oben begrenzt. Tiefer als acht Ebenen baut niemand einen Ingress, und ein
 * Tippfehler (z. B. `88`) darf nicht still zu „Kette abschneiden" werden.
 */
const MAX_TRUSTED_PROXY_HOPS = 8;
/** Kettenlänge gedeckelt: `X-Forwarded-For` ist Nutzereingabe, solange kein Hop gefiltert wurde. */
const MAX_FORWARDED_CHAIN_ENTRIES = 32;

/**
 * Identität für das Rate-Limit — **nie** ein still geteilter Bucket.
 *
 * Befund 2026-12-15: ohne `CHAT_PROXY_IP_SECRET` lieferte `getClientIp` das
 * Konstant-Ergebnis `'anonymous'`. Alle Anfragen teilten sich damit einen
 * einzigen Zähler (`RATE_LIMIT_MAX_REQUESTS = 10`/min) — ein Klient konnte den
 * Assistenten für alle anderen lahmlegen, und das globale Limit (120) griff
 * nie. Der `CHAT_SHARED_SECRET`-Pfad ist an derselben Stelle fail-closed
 * (`assertAuthorized`), dieser war fail-open. Still.
 *
 * Stufen in dieser Reihenfolge:
 *   1. `CHAT_PROXY_IP_SECRET` — der Proxy signiert `x-chat-client-ip` per HMAC.
 *      Ungültige Signatur ⇒ 401. Die einzige Stufe, die gegen direktes Access
 *      absichert, deshalb die empfohlene und die einzige, die ADR 0021
 *      vorbehaltlos beschreibt.
 *   2. `CHAT_TRUST_PROXY_IP_HEADERS=true` **plus** `CHAT_TRUSTED_PROXY_HOPS=n` —
 *      ausdrückliche Erklärung des Betreibers über die Ingress-Topologie (n =
 *      Anzahl der Hops, die je ein `X-Forwarded-For`-Element anhängen). Ohne
 *      diese Erklärung wird kein Client-Header vertraut; kein verwertbarer Wert
 *      ⇒ 503, nie ein geteilter Bucket. Warum die Zahl nötig ist:
 *      `pickForwardedIp`.
 *   3. Weder noch — in Produktion **503, konfigurationsfehler** (fail-closed).
 *      Ein einzelner geteilter Bucket ist kein Sicherheitseratz, sondern eine
 *      Selbst-Sperre. Im Development (kein produktiver Traffic) bleibt ein
 *      gemeinsamer Schlüssel, damit `next dev` benutzbar ist.
 */
type ClientIdentity =
  | { ok: true; key: string }
  | {
      ok: false;
      reason: 'invalid-proxy-ip-signature' | 'unverifiable-client-ip' | 'rate-limit-unconfigured';
    };

function resolveClientIdentity(req: Request): ClientIdentity {
  const ipSecret = process.env.CHAT_PROXY_IP_SECRET;

  if (ipSecret) {
    const ip = req.headers.get('x-chat-client-ip') ?? '';
    const signature = req.headers.get('x-chat-client-ip-signature') ?? '';
    if (!ip || ip.length > MAX_IP_HEADER_LENGTH || !/^[a-f0-9]{64}$/i.test(signature)) {
      return { ok: false, reason: 'invalid-proxy-ip-signature' };
    }
    const expected = createHmac('sha256', ipSecret).update(ip).digest();
    const provided = Buffer.from(signature, 'hex');
    const verified = provided.length === expected.length && cryptoTimingSafeEqual(provided, expected);
    return verified ? { ok: true, key: ip } : { ok: false, reason: 'invalid-proxy-ip-signature' };
  }

  if (isTruthyFlag(process.env.CHAT_TRUST_PROXY_IP_HEADERS)) {
    const hops = parseTrustedProxyHops(process.env.CHAT_TRUSTED_PROXY_HOPS);
    // Kein verwertbarer Hop-Wert ist ein Konfigurationsfehler, keine
    // Client-Bedingung: Antwort wie in Stufe 3, damit der Betreiber es merkt.
    if (hops === null) return { ok: false, reason: 'rate-limit-unconfigured' };

    const candidate = pickForwardedIp(req.headers.get('x-real-ip'), req.headers.get('x-forwarded-for'), hops);
    if (candidate) return { ok: true, key: candidate };
    warnOnceUnverifiableClientIp(hops);
    return { ok: false, reason: 'unverifiable-client-ip' };
  }

  if (process.env.NODE_ENV === 'production') {
    return { ok: false, reason: 'rate-limit-unconfigured' };
  }

  // Development only: ein Nutzer auf dem eigenen Rechner, kein produktiver Traffic.
  return { ok: true, key: 'dev-shared' };
}

/**
 * Client-Adresse aus den Ingress-Headern — anhand der **konfigurierten** Hop-Anzahl,
 * nicht nach der Faustregel „rechts ist schon der Client".
 *
 * Befund 2026-12-16 (Nachbesserung zu Befund ARCH-001/Rate-Limit): die
 * vorherige Regel „nimm das rechte, valide Element" stimmt nur bei genau
 * **einem** Hop. In einer realistischen Kette `Klient → CDN → Lastverteiler →
 * Route` hängt der Lastverteiler die Ausgangsadresse des CDN an, das rechte
 * Element ist also die Adresse des CDN — und alle Besucher des Landes teilten
 * sich einen Bucket, also genau die Selbst-Sperre, die Stufe 2 vermeiden soll.
 *
 * Zerlegt man die Kette von rechts, ist das Bild eindeutig: Jeder vertrauenswürdige
 * Hop hängt **genau ein** Element an (die Adresse, von der er die Verbindung
 * angenommen hat). Bei `hops` vertrauenswürdigen Hops steht die Client-Adresse
 * deshalb an Position `länge - hops`:
 *
 *   hops = 1  `XFF: 203.0.113.9`                     → 203.0.113.9  (Client)
 *   hops = 2  `XFF: 203.0.113.9, 198.51.100.7`       → 203.0.113.9  (Client),
 *             rechts steht die CDN-Ausgangsadresse — sie war der alte Fehler.
 *   vorgebbar bleibende Elemente links davon sind egal: das Einschieben weiterer
 *   Werte verschiebt die Position **von rechts** nicht, deshalb kann ein Klient
 *   den Schlüssel nicht frei würfeln (was das Limit aushebeln würde).
 *
 * Drei Grenzen zusätzlich, alle fail-closed (`null` ⇒ 503):
 *   - Die `hops` rechten Elemente müssen IP-Literale sein. Ein Ingress, der
 *     `unknown` oder Text anhängt, entspricht nicht dem erklärten Vertrag.
 *     Zwischen den eigenen Hops darf dort gern eine interne Adresse stehen —
 *     nur die *gewählte* Klienten-Adresse muss nach außen zeigen.
 *   - Adressen, die kein Publikum sein können (Loopback, RFC-1918, Link-local,
 *     `::`/ULA/multicast/reserviert), sind als Schlüssel abgelehnt. Ein
 *     seitengleicher Sidecar-nginx mit `X-Real-IP: 127.0.0.1` oder ein zu
 *     niedrig gezählter Hop würden sonst alle Besucher in einen Bucket legen.
 *   - `X-Real-IP` und `X-Forwarded-For` dürfen bei einem Hop nicht
 *     widersprüchlich sein: dann ist unklar, welcher Wert überschrieben wurde.
 *
 * RFC-5737-Dokumentationsbereiche (192.0.2.0/24, 198.51.100.0/24,
 * 203.0.113.0/24) bleiben zulässig — kein reales Publikum, aber die Konvention
 * der Tests in diesem Repo.
 *
 * @param realIp `X-Real-IP` des Ingress (nur bei `hops === 1` als Quelle brauchbar)
 * @param forwardedFor `X-Forwarded-For`-Kette, roher Headerwert
 * @param hops vertrauenswürdige Hops zwischen Klient und Route
 */
export function pickForwardedIp(
  realIp: string | null,
  forwardedFor: string | null,
  hops: number = DEFAULT_TRUSTED_PROXY_HOPS
): string | null {
  if (!Number.isInteger(hops) || hops < 1 || hops > MAX_TRUSTED_PROXY_HOPS) return null;

  const chain = splitForwardedChain(forwardedFor);

  if (chain.length < hops) {
    // Kette zu kurz (oder fehlt). Nur bei einem Hop kann `X-Real-IP` allein die
    // Client-Adresse tragen — der übliche nginx-Fall ohne XFF-Ergänzung.
    return hops === 1 ? usableClientAddress(realIp) : null;
  }

  // Die rechten `hops` Elemente haben die eigenen Proxies gesetzt: sie müssen
  // IP-Literale sein (ein `unknown` dazwischen heißt: der Ingress ist nicht so,
  // wie die Konfiguration ihn beschreibt). Öffentlich müssen sie **nicht** sein —
  // die Ausgangsadressen *zwischen* zwei eigenen Hops liegen häufig im internen
  // Netz (VNet-/Rack-Adressen zwischen Lastverteiler und CDN).
  for (let index = chain.length - hops; index < chain.length; index += 1) {
    if (normalizeIpLiteral(chain[index]) === null) return null;
  }

  // Die gewählte Klienten-Adresse dagegen muss nach außen zeigen, sonst teilt sich
  // das ganze Publikum einen Bucket (Loopback-Sidecar, interner Ingress).
  const candidate = usableClientAddress(chain[chain.length - hops]);
  if (candidate === null) return null;

  const real = usableClientAddress(realIp);
  if (hops === 1 && real !== null && real !== candidate) return null;

  return candidate;
}

/** Kette in Elemente zerlegen; Leerstücke fallen, Müll bleibt stehen (und wird abgelehnt). */
function splitForwardedChain(forwardedFor: string | null): string[] {
  const raw = forwardedFor ?? '';
  if (raw.length > MAX_IP_HEADER_LENGTH * MAX_FORWARDED_CHAIN_ENTRIES) return [];
  const entries = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  // Abschneiden statt Ablehnen wäre ein Angriffsvektor: die Elemente rechts
  // außen sind die der eigenen Proxies, und ein Klient, der die Kette links
  // aufbläst, würde die echte Client-Adresse aus dem Fenster schieben.
  if (entries.length > MAX_FORWARDED_CHAIN_ENTRIES) return [];
  return entries;
}

/**
 * Verwertbare Adresse: IP-Literal, normalisiert, und keine interne Adresse.
 * Sonst `null` — nie die Eingabe selbst (Schlüsselraum aus Nutzereingabe).
 */
function usableClientAddress(raw: string | null | undefined): string | null {
  const ip = normalizeIpLiteral(raw);
  if (ip === null) return null;
  return isInternalAddress(ip) ? null : ip;
}

/**
 * Kleinformen auf eine kanonische Schreibweise bringen, damit ein Klient nicht
 * durch Umschreibung (Groß-/Kleinschreibung, IPv4-Mapped-Präfix, eckige Klammern)
 * mehrere Bucket-Schlüssel aus einer Adresse macht.
 */
export function normalizeIpLiteral(raw: string | null | undefined): string | null {
  const value = raw?.trim() ?? '';
  if (!value || value.length > MAX_IP_HEADER_LENGTH) return null;

  const unbracketed = value.startsWith('[') && value.endsWith(']') ? value.slice(1, -1) : value;
  if (!isIP(unbracketed)) return null;

  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(unbracketed);
  const mappedIp = mapped?.[1];
  if (mappedIp && isIP(mappedIp) === 4) return mappedIp.toLowerCase();

  return unbracketed.toLowerCase();
}

/** Vier Oktetten einer IPv4-Adresse, sonst `null`. */
function ipv4Octets(ip: string): number[] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const octets = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : Number.NaN));
  return octets.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255) ? octets : null;
}

/** Erste Gruppe einer IPv6-Adresse, sonst `null`. */
function ipv6FirstGroup(ip: string): number | null {
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 ? (halves[1] ? halves[1].split(':') : []) : [];
  const fill = 8 - left.length - right.length;
  if (halves.length === 1 && left.length !== 8) return null;
  if (fill < 0) return null;
  const groups = [...left, ...Array.from({ length: fill }, () => '0'), ...right];
  const firstGroup = groups[0];
  if (firstGroup === undefined || !/^[0-9a-f]{1,4}$/.test(firstGroup)) return null;
  if (!groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) return null;
  return Number.parseInt(firstGroup, 16);
}

/**
 * Adressen, die in einer ausgelieferten Seite nie die Adresse eines Publikums
 * sind: sie gehören zum Ingress, zum Rechner oder sind reserviert. Erscheinen
 * sie als „Client-Adresse", zählt der Betreiber seine Hops falsch oder der
 * Proxy setzt die falsche Variable — beides Kollaps-Gründe für das Rate-Limit.
 *
 * Absichtlich **nicht** abgelehnt: 100.64.0.0/10 (Carrier-Grade-NAT). Mobile
 * Nutzer erscheinen dort zu Recht gemeinsam; ihnen den Chat zu sperren wäre ein
 * Auschluss mit Publikum, statt ein Konfigurationsfehler.
 */
export function isInternalAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const octets = ipv4Octets(ip);
    if (!octets) return true;
    const first = octets[0] ?? -1;
    const second = octets[1] ?? -1;
    if (first === 0 || first === 127) return true; // „this network", Loopback
    if (first === 10) return true;
    if (first === 172 && second >= 16 && second <= 31) return true;
    if (first === 192 && second === 168) return true;
    if (first === 169 && second === 254) return true; // Link-local
    if (first >= 224) return true; // multicast, reserviert, Broadcast
    return false;
  }

  const group = ipv6FirstGroup(ip);
  if (group === null) return true;
  if (group === 0) return true; // :: und ::1 (Loopback, unterdrückt)
  if (group >= 0xfc00 && group <= 0xfdff) return true; // ULA fc00::/7
  if (group >= 0xfe80 && group <= 0xfebf) return true; // Link-local fe80::/10
  if (group >= 0xff00) return true; // multicast ff00::/8
  return false;
}

/** `CHAT_TRUSTED_PROXY_HOPS` lesen: ganze Zahl 1–8, leer ⇒ 1, sonst `null`. */
export function parseTrustedProxyHops(raw: string | undefined): number | null {
  const value = raw?.trim() ?? '';
  if (!value) return DEFAULT_TRUSTED_PROXY_HOPS;
  if (!/^\d+$/.test(value)) return null;
  const hops = Number(value);
  return hops >= 1 && hops <= MAX_TRUSTED_PROXY_HOPS ? hops : null;
}

/** Einmaliger Hinweis im Log — der Zustand ist Betreiber-Sache, nicht Client-Sache. */
let unverifiableIpWarningEmitted = false;
function warnOnceUnverifiableClientIp(hops: number): void {
  if (unverifiableIpWarningEmitted) return;
  unverifiableIpWarningEmitted = true;
  console.warn(
    `[chat] CHAT_TRUST_PROXY_IP_HEADERS=true, aber keine verwertbare Client-Adresse im Ingress. ` +
      `Erwartet: ${hops} vertrauenswürdige ${hops === 1 ? 'Hop' : 'Hops'}, die X-Forwarded-For um je ein ` +
      `IP-Element ergänzen; Loopback-/interne Adressen zählen nicht als Publikum. ` +
      `Empfohlen bleibt die signierte Proxy-IP (CHAT_PROXY_IP_SECRET, ADR 0021).`
  );
}

function isTruthyFlag(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === 'true';
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfter: number } {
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

/**
 * Der Endpunkt kann seine eigene Schutzfunktion nicht erfüllen — statt zu raten, Schluss.
 *
 * `Retry-After` ist gesetzt, weil der Zustand durch eine Konfigurationsänderung
 * am Ingress verschwindet, nicht durch erneutes Probieren des Klienten.
 */
function serviceUnavailable(reason: string): Response {
  return new Response(JSON.stringify({ error: 'Service Unavailable', reason }), {
    status: 503,
    headers: applySecurityHeaders(new Headers({ 'Content-Type': 'application/json', 'Retry-After': '300' })),
  });
}

/** Sammel-Antwort für unbehandelte Ausnahmen (kein Leak interner Meldungen). */
function internalError(): Response {
  return new Response(JSON.stringify({ error: 'Internal Server Error' }), {
    status: 500,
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

/**
 * Werkzeug-Zustände, die das SDK kennt (`uiMessagesSchema` in `ai@7`).
 * Jeder Zustand verlangt einen anderen Payload — und genau daran ist die
 * bisherige Prüfung vorbeigelaufen.
 */
const TOOL_PART_STATES = [
  'input-streaming',
  'input-available',
  'approval-requested',
  'approval-responded',
  'output-available',
  'output-error',
  'output-denied',
] as const;

/**
 * Strukturprüfung eines Einzel-Parts gegen das, was `convertToModelMessages`
 * und danach der Anbieter verlangen.
 *
 * Befund 2026-12-16 (Nachbesserung zu S3): die Prüfung prüfte bisher nur
 * `type` und bei Text die Länge. Alles andere — ein `tool-*`-Part ohne
 * `toolCallId`, ein `dynamic-tool` ohne `toolName`, ein `file` ohne `url`, ein
 * unbekannter Part-Typ — passierte und warf erst im SDK. Die Route antwortete
 * dann mit 500 (gefangen), obwohl der Fehler in der *Eingabe* lag: ein 500
 * sagt dem Betreiber „mein Dienst ist kaputt“, richtig wäre
 * „deine Nachricht ist unvollständig“ (400). Der Top-Level-Fänger bleibt trotzdem stehen — er ist
 * die Rückversicherung gegen alles, was diese Liste noch nicht kennt.
 *
 * Gemessen am SDK-Schema, nicht am Gefühl: `node_modules/ai` → `uiMessagesSchema`.
 */
function validateMessagePart(part: Record<string, unknown>): string | null {
  const type = part.type as string;

  if (type === 'text' || type === 'reasoning') {
    const label = type === 'text' ? 'Text' : 'Reasoning';
    if (typeof part.text !== 'string') return `${label} message part must contain a string`;
    if (part.state !== undefined && part.state !== 'streaming' && part.state !== 'done') {
      return `${label} message part has an unknown state`;
    }
    if (part.id !== undefined && typeof part.id !== 'string') {
      return `${label} message part id must be a string`;
    }
    return null;
  }

  // Der einzige Teil ohne Payload.
  if (type === 'step-start') return null;

  if (type === 'file') {
    if (typeof part.mediaType !== 'string' || part.mediaType.length === 0) {
      return 'File message part requires a mediaType';
    }
    // `convertToModelMessages` liest `url` (Data-URL oder https) und parst ihn
    // seit ai 7 mit `new URL()`: Ein fehlender oder nicht absoluter Wert wirft
    // dort `TypeError: Invalid URL` — aus der Nutzereingabe würde ein 500.
    if (typeof part.url !== 'string' || part.url.length === 0) {
      return 'File message part requires a url';
    }
    if (!URL.canParse(part.url)) {
      return 'File message part requires an absolute url';
    }
    if (part.filename !== undefined && typeof part.filename !== 'string') {
      return 'File message part filename must be a string';
    }
    return null;
  }

  if (type === 'source-url' || type === 'source-document') {
    if (typeof part.sourceId !== 'string' || part.sourceId.length === 0) {
      return 'Source message part requires a sourceId';
    }
    if (type === 'source-url' && typeof part.url !== 'string') {
      return 'Source-url message part requires a url';
    }
    if (type === 'source-document' && typeof part.mediaType !== 'string') {
      return 'Source-document message part requires a mediaType';
    }
    if (type === 'source-document' && typeof part.title !== 'string') {
      return 'Source-document message part requires a title';
    }
    return null;
  }

  if (type === 'dynamic-tool') return validateToolPart(part, true);

  if (type.startsWith('tool-')) {
    // `tool-` ist das Präfix; der Name steht danach. Ein leerer Name würde zu
    // `toolName: ''` im Modell-Part — den lehnt der Anbieter später ab.
    if (type.length <= 'tool-'.length) return 'Tool message part requires a tool name';
    return validateToolPart(part, false);
  }

  if (type.startsWith('data-')) {
    if (type.length <= 'data-'.length) return 'Data message part requires a data name';
    if (part.id !== undefined && typeof part.id !== 'string') return 'Data message part id must be a string';
    // Diese Route übergibt keine `convertDataPart`-Funktion — ein Data-Part würde
    // still verschwinden. Er darf deshalb zumindest wohlgeformt sein.
    if (!('data' in part) || part.data === undefined) return 'Data message part requires its data payload';
    return null;
  }

  return `Unknown message part type: ${type}`;
}

/**
 * Payload-Pflichten eines `tool-*`-/`dynamic-tool`-Parts, je Zustand.
 *
 * `toolCallId` fehlt in der Ausgabe von `convertToModelMessages` schlicht — das
 * Modell bekommt einen Tool-Aufruf ohne Referenz, und der Anbieter wirft.
 */
function validateToolPart(part: Record<string, unknown>, requiresToolName: boolean): string | null {
  if (requiresToolName && (typeof part.toolName !== 'string' || part.toolName.length === 0)) {
    return 'Dynamic tool message part requires a toolName';
  }
  if (typeof part.toolCallId !== 'string' || part.toolCallId.length === 0) {
    return 'Tool message part requires a toolCallId';
  }
  if (typeof part.state !== 'string' || !TOOL_PART_STATES.includes(part.state as never)) {
    return 'Tool message part requires a known state';
  }
  if (part.providerExecuted !== undefined && typeof part.providerExecuted !== 'boolean') {
    return 'Tool message part providerExecuted must be a boolean';
  }

  // `input-streaming` darf ein teilweise gefülltes oder fehlendes Input haben.
  if (part.state !== 'input-streaming' && !('input' in part)) {
    return 'Tool message part requires its input';
  }
  if (part.state === 'output-available' && !('output' in part)) {
    return 'Tool message part in state output-available requires its output';
  }
  if (part.state === 'output-error' && typeof part.errorText !== 'string') {
    return 'Tool message part in state output-error requires errorText';
  }

  const needsApproval =
    part.state === 'approval-requested' ||
    part.state === 'approval-responded' ||
    part.state === 'output-denied';
  if (needsApproval) {
    if (!isRecord(part.approval) || typeof part.approval.id !== 'string' || part.approval.id.length === 0) {
      return 'Tool message part requires its approval descriptor';
    }
    if (part.state !== 'approval-requested' && typeof part.approval.approved !== 'boolean') {
      return 'Tool approval requires the approved decision';
    }
    if (part.state === 'output-denied' && part.approval.approved !== false) {
      return 'Tool message part in state output-denied requires a denied approval';
    }
  }

  return null;
}

/**
 * Legacy-Nachrichtenformat (`content`) in die Struktur bringen, die das SDK erwartet.
 *
 * `content` statt `parts` war vor ai@4 das Format des Clients, und diese Route
 * akzeptiert es weiterhin (bestehende Vertrags-Tests senden genau so). Der
 * Rechner im SDK kennt den Fall nicht: `convertToModelMessages` liest
 * `message.parts` und wirft für eine Nutzer-Nachricht ohne `parts` mit
 * `TypeError: Cannot read properties of undefined (reading 'map')` — gemessen am
 * installierten Paket, nicht vermutet. Ohne diese Überführung wäre jede Anfrage
 * eines von Hand geschriebenen Klienten ein 500.
 */
function withConversionParts(messages: Message[]): UIMessage[] {
  return messages.map((message) =>
    Array.isArray(message.parts)
      ? (message as unknown as UIMessage)
      : ({ ...message, parts: [{ type: 'text', text: message.content ?? '' }] } as unknown as UIMessage)
  );
}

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

    // Eine Nachricht ohne beides würde im SDK zu einem leeren Modell-Part; die
    // Legacy-Form (`content` statt `parts`) ist dagegen ausdrücklich erlaubt und
    // wird vor der Umrechnung normalisiert (`withConversionParts`).
    if (msg.parts === undefined && typeof msg.content !== 'string') {
      return badRequest('Message requires content or parts');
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

        // Neu (Befund 2026-12-16): die Payload-Pflichten des Parts, nicht nur sein
        // Name. Wirft das SDK später über einen fehlenden Eintrag, war es eine
        // unvollständige Eingabe — die Antwort heißt 400, nicht 500.
        const partError = validateMessagePart(part);
        if (partError) return badRequest(partError);

        // Längenbudget für alles Texttragende. `reasoning` zählt mit: der Text
        // wandert genauso ins Modell wie der Antworttext.
        if (part.type === 'text' || part.type === 'reasoning') {
          const text = part.text as string;
          if (text.length > MAX_CONTENT_LENGTH) {
            return badRequest(`Message part text too long. Maximum is ${MAX_CONTENT_LENGTH} characters`);
          }
          totalTextLength += text.length;
          if (totalTextLength > MAX_TOTAL_TEXT_LENGTH) {
            return badRequest(`Total text too long. Maximum is ${MAX_TOTAL_TEXT_LENGTH} characters`);
          }
        }
      }
    }
  }

  return null;
}

async function performKnowledgeRAG(userQuery: string): Promise<string> {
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
  const knowledgeRes = await pool.query(knowledgeQuery, [JSON.stringify(embedding)]);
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

async function extractAndProcessBOM(userQuery: string): Promise<string> {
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
    const productRes = await pool.query(productQuery, [uniqueCrossSections]);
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

/**
 * Handler ohne Gerüst. Der Export unten fängt alles, was hier herausfällt.
 */
async function handleChatRequest(req: Request): Promise<Response> {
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

  const identity = resolveClientIdentity(req);
  if (!identity.ok) {
    return identity.reason === 'invalid-proxy-ip-signature'
      ? unauthorized(identity.reason)
      : serviceUnavailable(identity.reason);
  }
  const rate = checkRateLimit(identity.key);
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
    try {
      [contextText, productRecommendations] = await Promise.all([
        performKnowledgeRAG(userQuery),
        extractAndProcessBOM(userQuery),
      ]);
    } catch (error) {
      console.error('Error during RAG pipeline:', error);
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
  // Die Nachrichten sind laufzeitgeprüft (validateMessages) und auf die Struktur
  // des SDK gebracht (`withConversionParts`, inkl. Legacy-`content`). Der Cast
  // über unknown macht die geprüfte Annahme sichtbar, statt `any` durchzureichen.
  const conversionMessages = withConversionParts(messages);
  const modelMessages = await convertToModelMessages(conversionMessages);
  const result = streamText({
    model: openai('gpt-4o-mini'),
    messages: [{ role: 'system', content: systemPrompt }, ...modelMessages],
  });

  const response = result.toUIMessageStreamResponse({
    originalMessages: conversionMessages,
    generateMessageId: () => `msg_${Date.now()}`,
  });

  applySecurityHeaders(response.headers);
  return response;
}

/**
 * S3 (Befund 2026-12-15): die Route hatte keinen Top-Level-Fehlerfall.
 *
 * `convertToModelMessages` und `streamText` werden nach der Eingabeprüfung
 * aufgerufen. Die Prüfung deckt Rollen, Längen und die Payload-Pflichten der
 * Parts ab (`validateMessagePart`) — ein `tool-*`-Teil ohne `toolCallId` wird
 * deshalb seit der Nachbesserung 2026-12-16 als 400 zurückgewiesen, nicht erst
 * im SDK zu einem Wurf. Ein Fänger bleibt trotzdem nötig: Das SDK kann über
 * Formen stolpern, die diese Liste noch nicht kennt (etwa eine Message-Rolle,
 * die `convertToModelMessages` nicht abbildet). Ohne Fänger antwortet Next mit
 * einem framework-eigenen 500 — ohne die Sicherheitsheader der Route und mit
 * einem Body, den der `useChat`-Client nicht als UI-Message-Stream lesen kann.
 * Der Fehler wird protokolliert, nach außen geht nur ein generisches 500 mit
 * JSON und Header.
 */
export async function POST(req: Request): Promise<Response> {
  try {
    return await handleChatRequest(req);
  } catch (error) {
    console.error(
      'Unhandled error in POST /api/chat:',
      error instanceof Error ? error.message : String(error)
    );
    return internalError();
  }
}
