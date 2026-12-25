/**
 * Sitzungsgebundene Speicherung standardisierter UTM-Kampagnenparameter im
 * `sessionStorage` vor einer Einwilligung in Google Analytics.
 *
 * Es werden ausschließlich die fünf Standard-UTM-Zeichenketten gespeichert —
 * keine Cookies, keine personenbezogenen Daten, keine sitzungsübergreifenden
 * Kennungen und kein Kontakt zu Google vor ausdrücklicher Zustimmung.
 */
export const ANALYTICS_UTM_STORAGE_KEY = '12v-utm';

export const UTM_PARAM_KEYS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
] as const;

export type UtmParamKey = (typeof UTM_PARAM_KEYS)[number];
export type StoredUtmParams = Partial<Record<UtmParamKey, string>>;

const MAX_UTM_VALUE_LENGTH = 200;

function sanitizeUtmValue(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, MAX_UTM_VALUE_LENGTH);
}

/** Liest nur die fünf erlaubten `utm_*`-Parameter aus einer Query-Zeichenkette. */
export function extractUtmParams(search: string): StoredUtmParams {
  const params = new URLSearchParams(search);
  const result: StoredUtmParams = {};
  for (const key of UTM_PARAM_KEYS) {
    const clean = sanitizeUtmValue(params.get(key));
    if (clean !== null) {
      result[key] = clean;
    }
  }
  return result;
}

export function hasUtmParams(utm: StoredUtmParams): boolean {
  return UTM_PARAM_KEYS.some((key) => typeof utm[key] === 'string' && utm[key].length > 0);
}

/** Liest gespeicherte UTM-Parameter validiert aus dem `sessionStorage`. */
export function readStoredUtmParams(): StoredUtmParams {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(ANALYTICS_UTM_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const record = parsed as Record<string, unknown>;
    const result: StoredUtmParams = {};
    for (const key of UTM_PARAM_KEYS) {
      const clean = sanitizeUtmValue(record[key]);
      if (clean !== null) {
        result[key] = clean;
      }
    }
    return result;
  } catch {
    return {};
  }
}

/**
 * Sichert UTM-Parameter der aktuellen Einstiegs-URL im `sessionStorage`.
 * Sind in der aktuellen URL keine UTM-Parameter enthalten, bleiben bereits
 * zuvor in derselben Sitzung erfasste Werte unverändert erhalten.
 */
export function captureUtmParams(search?: string): StoredUtmParams {
  if (typeof window === 'undefined') return {};
  const fromUrl = extractUtmParams(search ?? window.location.search);
  if (!hasUtmParams(fromUrl)) {
    return readStoredUtmParams();
  }
  try {
    window.sessionStorage.setItem(ANALYTICS_UTM_STORAGE_KEY, JSON.stringify(fromUrl));
  } catch {
    // Blockierter Speicher (Privatmodus, Kontingent): Seite läuft ohne UTM-Persistenz weiter.
  }
  return fromUrl;
}

/** Entfernt gespeicherte UTM-Parameter (z. B. bei Ablehnung oder Widerruf). */
export function clearStoredUtmParams(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(ANALYTICS_UTM_STORAGE_KEY);
  } catch {
    // Ohne zugänglichen Speicher gibt es nichts zu löschen.
  }
}

const GA4_CAMPAIGN_FIELD_BY_UTM: Readonly<Record<UtmParamKey, string>> = {
  utm_source: 'campaign_source',
  utm_medium: 'campaign_medium',
  utm_campaign: 'campaign_name',
  utm_content: 'campaign_content',
  utm_term: 'campaign_term',
};

/**
 * Erzeugt GA4-`config`-Parameter mit gespeicherten UTM-Werten, damit
 * Kampagnen-Attribution auch nach clientseitiger Navigation vor der
 * Einwilligung erhalten bleibt.
 */
export function buildGa4ConfigParams(utm: StoredUtmParams, currentHref: string): Record<string, string> {
  if (!hasUtmParams(utm)) return {};

  const config: Record<string, string> = {};
  for (const key of UTM_PARAM_KEYS) {
    const value = utm[key];
    if (value) {
      config[GA4_CAMPAIGN_FIELD_BY_UTM[key]] = value;
    }
  }

  try {
    const url = new URL(currentHref);
    for (const key of UTM_PARAM_KEYS) {
      const value = utm[key];
      if (value && !url.searchParams.has(key)) {
        url.searchParams.set(key, value);
      }
    }
    config.page_location = url.toString();
  } catch {
    // Ungültige URL ignorieren; die expliziten campaign_*-Felder bleiben erhalten.
  }

  return config;
}
