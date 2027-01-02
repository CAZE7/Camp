/** AUDIT T1: `mockImplementation` gibt `any` zurück — benannte, typisierte Factory. */
const createMatchMediaStub = (query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  dispatchEvent: vi.fn(),
});

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn(createMatchMediaStub),
});
import React from 'react';
import { afterEach, describe, it, expect, vi } from 'vitest';

import { Analytics } from '@/components/analytics/Analytics';

import RootLayout, { metadata } from './layout';

describe('RootLayout', () => {
  it('renders children correctly', () => {
    // Because RootLayout returns <html> and <body>, and testing-library/react wraps with <div>,
    // it complains about <html> inside <div>.
    // However, we can just call RootLayout as a function to inspect its output React elements instead of rendering it.

    // `RootLayout` liefert ein JSX-Element, dessen `props` typseitig `any`
    // sind (AUDIT T1) — die erwartete Form wird hier ausdrücklich benannt.
    const element = RootLayout({
      children: <div data-testid="child">Test Child</div>,
    }) as React.ReactElement<{ lang?: string; children?: React.ReactNode }>;

    expect(element.type).toBe('html');
    expect(element.props.lang).toBe('de');

    // html enthält <head> (Dark-Mode-Inline-Skript) und <body>.
    const htmlChildren = React.Children.toArray(element.props.children);
    const bodyElement = htmlChildren.find(
      (child): child is React.ReactElement<{ className: string; children: React.ReactNode }> =>
        React.isValidElement(child) && child.type === 'body'
    );
    expect(bodyElement).toBeDefined();
    expect(bodyElement!.props.className).toContain('font-sans');
    expect(bodyElement!.props.className).toContain('min-h-dvh');

    const headElement = htmlChildren.find(
      (child): child is React.ReactElement<{ children: React.ReactNode }> =>
        React.isValidElement(child) && child.type === 'head'
    );
    expect(headElement).toBeDefined();
    const headChildren = React.Children.toArray(headElement!.props.children);
    const cspMeta = headChildren.find(
      (child) =>
        React.isValidElement(child) &&
        child.type === 'meta' &&
        (child.props as { httpEquiv?: string }).httpEquiv === 'Content-Security-Policy'
    );
    expect(cspMeta).toBeDefined();
    const cspContent = (cspMeta as React.ReactElement<{ content: string }>).props.content;
    expect(cspContent).toContain('https://www.googletagmanager.com');
    expect(cspContent).toContain('https://*.google-analytics.com');

    const inlineScripts = headChildren
      .filter(
        (child): child is React.ReactElement<{ dangerouslySetInnerHTML?: { __html?: string } }> =>
          React.isValidElement(child) && child.type === 'script'
      )
      .map((script) => script.props.dangerouslySetInnerHTML?.__html ?? '');
    const consentIndex = inlineScripts.findIndex((script) => script.includes("gtag('consent','default'"));
    const darkModeIndex = inlineScripts.findIndex((script) => script.includes('prefers-color-scheme'));
    expect(consentIndex).toBeGreaterThanOrEqual(0);
    expect(consentIndex).toBeLessThan(darkModeIndex);
    expect(inlineScripts[consentIndex]).toContain("analytics_storage:'denied'");

    const rssLink = headChildren.find(
      (child) =>
        React.isValidElement(child) &&
        child.type === 'link' &&
        (child.props as { rel?: string; type?: string }).rel === 'alternate' &&
        (child.props as { type?: string }).type === 'application/rss+xml'
    );
    expect(rssLink).toBeDefined();
    expect((rssLink as React.ReactElement<{ href: string }>).props.href).toBe('/rss.xml');

    // Body enthält SystemThemeSync, den Skip-Link (a) und die Children —
    // gesucht wird per Typ/Props, nicht per Index.
    const bodyChildren = React.Children.toArray(bodyElement!.props.children);
    const skipLink = bodyChildren.find(
      (child): child is React.ReactElement<{ href: string; className?: string }> =>
        React.isValidElement(child) && child.type === 'a'
    );
    expect(skipLink).toBeDefined();
    expect(skipLink?.props.href).toBe('#main');
    expect(skipLink?.props.className).not.toContain('focus:outline-none');
    expect(skipLink?.props.className).toContain('focus:ring-2');
    expect(skipLink?.props.className).toContain('focus:ring-paper');
    expect(skipLink?.props.className).toContain('focus:outline-2');
    expect(skipLink?.props.className).toContain('focus:outline-offset-2');
    expect(skipLink?.props.className).toContain('focus:outline-oxide');

    const childElement = bodyChildren.find(
      (child): child is React.ReactElement<{ 'data-testid': string; children: string }> =>
        React.isValidElement(child) && (child.props as { 'data-testid'?: string })['data-testid'] === 'child'
    );
    expect(childElement).toBeDefined();
    expect(childElement?.props.children).toBe('Test Child');

    const skipLinkIndex = bodyChildren.indexOf(skipLink!);
    const childIndex = bodyChildren.indexOf(childElement!);
    const analyticsIndex = bodyChildren.findIndex(
      (child) => React.isValidElement(child) && child.type === Analytics
    );
    expect(analyticsIndex).toBeGreaterThan(skipLinkIndex);
    expect(analyticsIndex).toBeLessThan(childIndex);
  });

  it('liefert nur globale Standards; Canonical und Vorschaukarten gehören zur jeweiligen Route', () => {
    expect(metadata.metadataBase?.toString()).toBe('https://12v-planer.de/');
    expect(metadata.title).toEqual({
      default: '12V-Planer – Camper-Elektrik, 12V-Schaltplan & Elektroplaner',
      template: '%s | 12V-Planer',
    });
    // Ein vererbter Homepage-Canonical oder ein Homepage-Open-Graph auf einer
    // Fehlerroute wäre widersprüchlich. Indexierbare Seiten setzen beides über
    // metadataForPage() selbst.
    expect(metadata.alternates).toBeUndefined();
    expect(metadata.openGraph).toBeUndefined();
    expect(metadata.twitter).toBeUndefined();
  });

  it('nennt in der Organisation die realen Profile', () => {
    const element = RootLayout({ children: null }) as React.ReactElement<{ children?: React.ReactNode }>;
    const htmlChildren = React.Children.toArray(element.props.children);
    const headElement = htmlChildren.find(
      (child): child is React.ReactElement<{ children: React.ReactNode }> =>
        React.isValidElement(child) && child.type === 'head'
    );
    const scripts = React.Children.toArray(headElement?.props.children).filter(
      (
        child
      ): child is React.ReactElement<{ type?: string; dangerouslySetInnerHTML?: { __html?: string } }> =>
        React.isValidElement(child) && child.type === 'script'
    );
    const jsonLd = scripts
      .map((script) => script.props.dangerouslySetInnerHTML?.__html ?? '')
      .find((source) => source.includes('"@type":"Organization"'));
    expect(jsonLd).toBeDefined();
    const graph = JSON.parse(jsonLd!) as {
      '@graph': Array<Record<string, unknown>>;
    };
    const website = graph['@graph'].find((node) => node['@type'] === 'WebSite');
    const organization = graph['@graph'].find((node) => node['@type'] === 'Organization');
    expect(website?.['alternateName']).toEqual([
      '12v-planer.de',
      '12V Planer',
      'Elektroplaner Camper',
      'elektroplaner-camper.de',
    ]);
    expect(typeof website?.['description']).toBe('string');
    expect((website?.['description'] as string).length).toBeGreaterThan(20);
    expect(organization?.['sameAs']).toEqual([
      'https://github.com/CAZE7/Camp',
      'https://www.reddit.com/user/12V-Planer/',
      'https://www.pinterest.com/elektroplanercamper/',
    ]);
    expect(organization?.['inLanguage']).toBeUndefined();
    expect(organization?.['knowsLanguage']).toBe('de');
    expect(typeof organization?.['description']).toBe('string');
    expect(Array.isArray(organization?.['knowsAbout'])).toBe(true);
    expect((organization?.['knowsAbout'] as string[]).length).toBeGreaterThan(0);
    expect(organization?.['areaServed']).toEqual([
      { '@type': 'Country', name: 'Deutschland' },
      { '@type': 'Country', name: 'Österreich' },
      { '@type': 'Country', name: 'Schweiz' },
    ]);
  });

  describe('Pinterest-Domain-Verifizierung (NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY)', () => {
    afterEach(() => {
      vi.unstubAllEnvs();
      vi.resetModules();
    });

    it('lässt metadata.other weg, wenn die Variable fehlt oder nur Leerzeichen enthält', async () => {
      vi.stubEnv('NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY', undefined);
      vi.resetModules();
      const unsetLayout = await import('./layout');
      expect(unsetLayout.metadata.other).toBeUndefined();

      vi.stubEnv('NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY', '');
      vi.resetModules();
      const emptyLayout = await import('./layout');
      expect(emptyLayout.metadata.other).toBeUndefined();

      vi.stubEnv('NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY', '   ');
      vi.resetModules();
      const whitespaceLayout = await import('./layout');
      expect(whitespaceLayout.metadata.other).toBeUndefined();
    });

    it('setzt p:domain_verify getrimmt, wenn NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY gesetzt ist', async () => {
      vi.stubEnv('NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY', '  d336473fe6874733003fe3380832862e  ');
      vi.resetModules();
      const configuredLayout = await import('./layout');
      expect(configuredLayout.metadata.other).toEqual({
        'p:domain_verify': 'd336473fe6874733003fe3380832862e',
      });
    });
  });
});
