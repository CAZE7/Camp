import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Analytics, CookieSettingsLink, track } from './Analytics';
import * as consent from './consent';
import {
  ANALYTICS_CONSENT_KEY,
  clearAnalyticsConsent,
  isAnalyticsLiveHost,
  readAnalyticsConsent,
  saveAnalyticsConsent,
} from './consent';
import {
  ANALYTICS_UTM_STORAGE_KEY,
  buildGa4ConfigParams,
  captureUtmParams,
  clearStoredUtmParams,
  extractUtmParams,
  readStoredUtmParams,
} from './utm';

describe('GA4 consent boundary', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    document.head.querySelector('#ga4-src')?.remove();
    delete window.gtag;
    delete window.dataLayer;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('allows only the exact production hostname', () => {
    expect(isAnalyticsLiveHost('12v-planer.de')).toBe(true);
    expect(isAnalyticsLiveHost('localhost')).toBe(false);
    expect(isAnalyticsLiveHost('127.0.0.1')).toBe(false);
    expect(isAnalyticsLiveHost('www.12v-planer.de')).toBe(false);
    expect(isAnalyticsLiveHost('preview.12v-planer.de')).toBe(false);
  });

  it('does not show a consent banner, cookie-settings link, or load Google Analytics on local/test hosts', () => {
    render(
      <>
        <Analytics />
        <ul>
          <CookieSettingsLink />
        </ul>
      </>
    );

    expect(screen.queryByRole('dialog', { name: /reichweitenmessung/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /cookie-einstellungen/i })).not.toBeInTheDocument();
    expect(document.head.querySelector('#ga4-src')).toBeNull();
    expect(window.localStorage.getItem(ANALYTICS_CONSENT_KEY)).toBeNull();
  });

  it('never sends events on a local/test host, even with a stored grant', () => {
    window.localStorage.setItem(ANALYTICS_CONSENT_KEY, 'granted');
    window.gtag = vi.fn();

    track('pdf_export', { report: 'druckbericht' });

    expect(window.gtag).not.toHaveBeenCalled();
  });

  it('reads, saves and clears only the documented consent choices', () => {
    expect(readAnalyticsConsent()).toBeNull();
    expect(saveAnalyticsConsent('granted')).toBe(true);
    expect(readAnalyticsConsent()).toBe('granted');
    expect(saveAnalyticsConsent('denied')).toBe(true);
    expect(readAnalyticsConsent()).toBe('denied');

    window.localStorage.setItem(ANALYTICS_CONSENT_KEY, 'unexpected');
    expect(readAnalyticsConsent()).toBeNull();
    saveAnalyticsConsent('granted');
    clearAnalyticsConsent();
    expect(readAnalyticsConsent()).toBeNull();
  });
});

describe('UTM session persistence and GA4 activation on live host', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    document.head.querySelector('#ga4-src')?.remove();
    delete window.gtag;
    delete window.dataLayer;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('extracts and persists only the five standard UTM parameters', () => {
    const extracted = extractUtmParams(
      '?utm_source=pinterest&utm_medium=organic&utm_campaign=vanlife&utm_content=pin1&utm_term=solar&email=test@example.com&gclid=123'
    );
    expect(extracted).toEqual({
      utm_source: 'pinterest',
      utm_medium: 'organic',
      utm_campaign: 'vanlife',
      utm_content: 'pin1',
      utm_term: 'solar',
    });

    captureUtmParams('?utm_source=pinterest&utm_medium=organic&secret=ignore');
    expect(readStoredUtmParams()).toEqual({
      utm_source: 'pinterest',
      utm_medium: 'organic',
    });

    // Navigating to a route without UTM params keeps the session's landing UTMs.
    expect(captureUtmParams('')).toEqual({
      utm_source: 'pinterest',
      utm_medium: 'organic',
    });

    clearStoredUtmParams();
    expect(readStoredUtmParams()).toEqual({});
  });

  it('builds GA4 config params with page_location and campaign_* fields', () => {
    const config = buildGa4ConfigParams(
      { utm_source: 'pinterest', utm_medium: 'organic', utm_campaign: 'test' },
      'https://12v-planer.de/planer/'
    );
    expect(config).toEqual({
      campaign_source: 'pinterest',
      campaign_medium: 'organic',
      campaign_name: 'test',
      page_location:
        'https://12v-planer.de/planer/?utm_source=pinterest&utm_medium=organic&utm_campaign=test',
    });
    expect(buildGa4ConfigParams({}, 'https://12v-planer.de/planer/')).toEqual({});
  });

  it('captures UTMs before consent without contacting Google, then passes them to GA4 after navigation and opt-in', async () => {
    vi.spyOn(consent, 'isAnalyticsLiveHost').mockReturnValue(true);
    window.history.replaceState(
      null,
      '',
      '/ratgeber/?utm_source=pinterest&utm_medium=organic&utm_campaign=test'
    );

    render(<Analytics />);

    // Consent banner appears, UTMs are persisted in sessionStorage, zero Google scripts or gtag calls before consent.
    const acceptButton = await screen.findByRole('button', { name: 'Akzeptieren' });
    expect(document.head.querySelector('#ga4-src')).toBeNull();
    expect(window.gtag).toBeUndefined();
    expect(readStoredUtmParams()).toEqual({
      utm_source: 'pinterest',
      utm_medium: 'organic',
      utm_campaign: 'test',
    });

    // Simulate client-side navigation to /planer/ (URL no longer contains UTM params).
    window.history.replaceState(null, '', '/planer/');

    fireEvent.click(acceptButton);

    const script = document.head.querySelector('#ga4-src') as HTMLScriptElement | null;
    expect(script).not.toBeNull();
    expect(script?.src).toBe('https://www.googletagmanager.com/gtag/js?id=G-Q7E3XL4T34');

    const configCall = (window.dataLayer ?? []).find(
      (entry) => Array.isArray(entry) && entry[0] === 'config' && entry[1] === 'G-Q7E3XL4T34'
    ) as [string, string, Record<string, string>] | undefined;

    expect(configCall).toBeDefined();
    expect(configCall?.[2]).toMatchObject({
      campaign_source: 'pinterest',
      campaign_medium: 'organic',
      campaign_name: 'test',
    });
    expect(configCall?.[2]?.page_location).toContain('/planer/');
    expect(configCall?.[2]?.page_location).toContain('utm_source=pinterest');
    expect(configCall?.[2]?.page_location).toContain('utm_medium=organic');
    expect(configCall?.[2]?.page_location).toContain('utm_campaign=test');
  });

  it('clears stored UTMs and never loads GA4 when consent is denied', async () => {
    vi.spyOn(consent, 'isAnalyticsLiveHost').mockReturnValue(true);
    window.history.replaceState(null, '', '/?utm_source=pinterest&utm_campaign=denied-test');

    render(<Analytics />);

    const denyButton = await screen.findByRole('button', { name: 'Ablehnen' });
    expect(window.sessionStorage.getItem(ANALYTICS_UTM_STORAGE_KEY)).not.toBeNull();

    fireEvent.click(denyButton);

    expect(document.head.querySelector('#ga4-src')).toBeNull();
    expect(window.gtag).toBeUndefined();
    expect(window.sessionStorage.getItem(ANALYTICS_UTM_STORAGE_KEY)).toBeNull();
    expect(readAnalyticsConsent()).toBe('denied');
  });

  it('clears stored UTMs and consent on revocation via CookieSettingsLink', async () => {
    vi.spyOn(consent, 'isAnalyticsLiveHost').mockReturnValue(true);
    saveAnalyticsConsent('granted');
    captureUtmParams('?utm_source=pinterest&utm_campaign=revoke-test');

    // Suppress jsdom unimplemented reload error if triggered
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <ul>
        <CookieSettingsLink />
      </ul>
    );

    const link = await screen.findByRole('link', { name: /cookie-einstellungen/i });
    fireEvent.click(link);

    await waitFor(() => {
      expect(readAnalyticsConsent()).toBeNull();
      expect(window.sessionStorage.getItem(ANALYTICS_UTM_STORAGE_KEY)).toBeNull();
    });
    consoleErrorSpy.mockRestore();
  });
});

describe('Calculator tracking mappings (wechselrichter and dach)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    document.head.querySelector('#ga4-src')?.remove();
    delete window.gtag;
    delete window.dataLayer;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('emits deduplicated calc_used with calc_name wechselrichter for wechselrichter- inputs', () => {
    vi.spyOn(consent, 'isAnalyticsLiveHost').mockReturnValue(true);
    saveAnalyticsConsent('granted');
    const gtagMock = vi.fn();
    window.gtag = gtagMock;
    window.history.replaceState(null, '', '/rechner/wechselrichter/');

    render(
      <>
        <Analytics />
        <select id="wechselrichter-spannung" defaultValue="12">
          <option value="12">12 V</option>
          <option value="24">24 V</option>
        </select>
        <input id="wechselrichter-leistung-1" defaultValue="100" />
      </>
    );

    gtagMock.mockClear();

    fireEvent.change(document.getElementById('wechselrichter-spannung')!, { target: { value: '24' } });
    fireEvent.input(document.getElementById('wechselrichter-leistung-1')!, { target: { value: '500' } });

    const calcCalls = gtagMock.mock.calls.filter((call) => call[0] === 'event' && call[1] === 'calc_used');
    expect(calcCalls).toHaveLength(1);
    expect(calcCalls[0]).toEqual([
      'event',
      'calc_used',
      { calc_name: 'wechselrichter', page_path: '/rechner/wechselrichter/' },
    ]);
  });

  it('emits deduplicated calc_used with calc_name dach for dach- inputs', () => {
    vi.spyOn(consent, 'isAnalyticsLiveHost').mockReturnValue(true);
    saveAnalyticsConsent('granted');
    const gtagMock = vi.fn();
    window.gtag = gtagMock;
    window.history.replaceState(null, '', '/tools/dach/');

    render(
      <>
        <Analytics />
        <input id="dach-watts-input" defaultValue="200" />
        <input id="dach-width-input" defaultValue="100" />
      </>
    );

    gtagMock.mockClear();

    fireEvent.input(document.getElementById('dach-watts-input')!, { target: { value: '250' } });
    fireEvent.change(document.getElementById('dach-width-input')!, { target: { value: '120' } });

    const calcCalls = gtagMock.mock.calls.filter((call) => call[0] === 'event' && call[1] === 'calc_used');
    expect(calcCalls).toHaveLength(1);
    expect(calcCalls[0]).toEqual(['event', 'calc_used', { calc_name: 'dach', page_path: '/tools/dach/' }]);
  });
});
