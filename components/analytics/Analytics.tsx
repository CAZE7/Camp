'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';

import { isGa4ReleaseConfigured } from '@/lib/sitePrivacy';
import {
  clearAnalyticsConsent,
  isAnalyticsLiveHost,
  readAnalyticsConsent,
  saveAnalyticsConsent,
} from './consent';
import { buildGa4ConfigParams, captureUtmParams, clearStoredUtmParams, readStoredUtmParams } from './utm';

const GA_ID = 'G-Q7E3XL4T34';

/** Einmaliges Sitzungs-Flag, damit das erneut geöffnete Banner nach Reload den Fokus erhält. */
export const ANALYTICS_CONSENT_FOCUS_KEY = '12v-consent-focus';

const FOCUSABLE_SELECTOR =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

function consumeConsentFocusFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const pending = window.sessionStorage.getItem(ANALYTICS_CONSENT_FOCUS_KEY) === '1';
    if (pending) {
      window.sessionStorage.removeItem(ANALYTICS_CONSENT_FOCUS_KEY);
    }
    return pending;
  } catch {
    return false;
  }
}

function restoreFocusAfterDismiss(): void {
  if (typeof document === 'undefined') return;
  const main = document.getElementById('main');
  if (main instanceof HTMLElement) {
    if (!main.hasAttribute('tabindex')) {
      main.setAttribute('tabindex', '-1');
    }
    main.focus();
    return;
  }
  const candidates = document.body.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
  for (const candidate of candidates) {
    if (
      !candidate.closest('.analytics-consent') &&
      !candidate.hasAttribute('hidden') &&
      candidate.getAttribute('aria-hidden') !== 'true'
    ) {
      candidate.focus();
      return;
    }
  }
}

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

function isLive(): boolean {
  return typeof window !== 'undefined' && isAnalyticsLiveHost(window.location.hostname);
}

function ensureGtagQueue(): NonNullable<Window['gtag']> {
  window.dataLayer ??= [];
  if (typeof window.gtag !== 'function') {
    const dataLayer = window.dataLayer;
    window.gtag = (...args: unknown[]) => dataLayer.push(args);
  }
  return window.gtag;
}

/** Lädt das Google-Tag nur nach gespeicherter Zustimmung auf der Live-Domain. */
function loadGtag(): void {
  if (!isGa4ReleaseConfigured() || !isLive() || readAnalyticsConsent() !== 'granted') return;

  const gtag = ensureGtagQueue();
  gtag('consent', 'update', { analytics_storage: 'granted' });
  if (document.getElementById('ga4-src')) return;

  const script = document.createElement('script');
  script.id = 'ga4-src';
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;
  document.head.appendChild(script);
  gtag('js', new Date());
  // GA4 verarbeitet die IP-Adresse nicht als gespeichertes Nutzungsmerkmal;
  // `anonymize_ip` ist für GA4 wirkungslos und wird daher nicht gesetzt.
  captureUtmParams();
  const configParams = buildGa4ConfigParams(readStoredUtmParams(), window.location.href);
  if (Object.keys(configParams).length > 0) {
    gtag('config', GA_ID, configParams);
  } else {
    gtag('config', GA_ID);
  }
}

export type AnalyticsEvent = 'planner_start' | 'pdf_export' | 'calc_used';

/** Event-IDs werden pro Seitenaufruf dedupliziert; Exporte dürfen mehrfach zählen. */
const sent = new Set<string>();
export function track(event: AnalyticsEvent, params: Record<string, string> = {}): void {
  if (
    !isGa4ReleaseConfigured() ||
    !isLive() ||
    readAnalyticsConsent() !== 'granted' ||
    typeof window.gtag !== 'function'
  ) {
    return;
  }

  const pagePath = params.page_path ?? window.location.pathname;
  const key =
    event === 'pdf_export'
      ? null
      : event === 'calc_used'
        ? `${event}:${params.calc_name ?? 'unknown'}:${pagePath}`
        : event;
  if (key !== null && sent.has(key)) return;
  if (key !== null) sent.add(key);
  window.gtag('event', event, params);
}

/** Rechner-Nutzung: erste Eingabe je Rechner und Seite, erkannt an den Feld-IDs. */
const CALC_BY_ID_PREFIX: ReadonlyArray<readonly [string, string]> = [
  ['spannung-', 'spannungsabfall'],
  ['rechner-', 'kabelquerschnitt'],
  ['batterie-', 'batteriekapazitaet'],
  ['solar-', 'solaranlage'],
  ['temp-', 'heizlast'],
  ['window-area', 'heizlast'],
  ['insulation-coverage', 'heizlast'],
  ['wechselrichter-', 'wechselrichter'],
  ['ladebooster-', 'ladebooster'],
  ['dach-', 'dach'],
];

function calcNameFor(element: Element | null): string | null {
  const id = (element as HTMLElement | null)?.id ?? '';
  return CALC_BY_ID_PREFIX.find(([prefix]) => id.startsWith(prefix))?.[1] ?? null;
}

export function Analytics() {
  const [ask, setAsk] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const asideRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isLive()) return;

    let active = true;
    const choice = readAnalyticsConsent();
    if (choice === 'denied') {
      clearStoredUtmParams();
    } else {
      captureUtmParams();
    }
    if (choice === 'granted') loadGtag();
    else if (choice !== 'denied') {
      // Defer the first UI state update past the effect's synchronous phase;
      // this keeps hydration deterministic and avoids a cascading render.
      window.queueMicrotask(() => {
        if (active) setAsk(true);
      });
    }

    const onInput = (event: Event) => {
      const name = calcNameFor(event.target as Element | null);
      if (name) track('calc_used', { calc_name: name, page_path: window.location.pathname });
    };
    document.addEventListener('change', onInput, true);
    document.addEventListener('input', onInput, true);
    return () => {
      active = false;
      document.removeEventListener('change', onInput, true);
      document.removeEventListener('input', onInput, true);
    };
  }, []);

  useEffect(() => {
    if (!ask) return;
    if (consumeConsentFocusFlag()) {
      asideRef.current?.focus();
    }
  }, [ask]);

  if (!ask) return null;

  const decide = (granted: boolean) => {
    const saved = saveAnalyticsConsent(granted ? 'granted' : 'denied');
    if (granted && !saved) {
      setStorageError(true);
      return;
    }
    setAsk(false);
    setStorageError(false);
    if (granted) loadGtag();
    else clearStoredUtmParams();
    restoreFocusAfterDismiss();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      decide(false);
    }
  };

  return (
    <aside
      ref={asideRef}
      tabIndex={-1}
      className="analytics-consent"
      aria-label="Einwilligung in die Reichweitenmessung"
      aria-describedby="analytics-consent-copy"
      onKeyDown={onKeyDown}
    >
      <p id="analytics-consent-copy">
        Darf 12V-Planer mit Google Analytics statistisch zählen, welche Seiten und Rechner genutzt werden?
        Ohne Zustimmung wird nichts an Google gesendet. Details stehen in der{' '}
        <a href="/datenschutz/">Datenschutzerklärung</a>.
      </p>
      {storageError && (
        <p className="analytics-consent-error" role="status">
          Deine Zustimmung konnte nicht gespeichert werden. Analytics bleibt deshalb ausgeschaltet.
        </p>
      )}
      <div className="analytics-consent-actions">
        <button type="button" onClick={() => decide(false)}>
          Ablehnen
        </button>
        <button type="button" onClick={() => decide(true)}>
          Akzeptieren
        </button>
      </div>
    </aside>
  );
}

/** Link im Footer: widerruft die Einwilligung und öffnet das Banner erneut. */
export function CookieSettingsLink() {
  const [live, setLive] = useState(false);

  useEffect(() => {
    if (isLive()) {
      window.queueMicrotask(() => {
        setLive(true);
      });
    }
  }, []);

  if (!live) return null;

  const openSettings = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    // Die GA-Cookies werden nach dem Widerruf nicht mehr gelesen; beim Neuladen
    // bleibt das Google-Tag wegen fehlender Einwilligung ungeladen.
    clearAnalyticsConsent();
    clearStoredUtmParams();
    try {
      window.sessionStorage.setItem(ANALYTICS_CONSENT_FOCUS_KEY, '1');
    } catch {
      // Blockierter Speicher darf Widerruf und Neuladen nicht verhindern.
    }
    window.location.reload();
  };

  return (
    <li>
      <a
        href="/datenschutz/"
        onClick={openSettings}
        className="inline-flex min-h-11 items-center text-sm text-ink-soft underline underline-offset-2 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-oxide"
      >
        Cookie-Einstellungen
      </a>
    </li>
  );
}
