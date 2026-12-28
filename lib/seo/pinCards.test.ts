import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { PLANNER_TEMPLATES } from '@/components/planner/templates';
import { buildDachPublishBatch } from '../pinterest/batchGenerator';
import { DACH_BOARD_SLUGS } from '../pinterest/dachCatalog';
import { siteUrl } from '../site';
import { SITEMAP_ROUTES } from './inventory';
import {
  buildPinterestSaveUrl,
  PIN_CARDS,
  PIN_DOMAIN,
  PIN_HEIGHT,
  PIN_WIDTH,
  pinCardsForPath,
  PINTEREST_CREATE_PIN_BASE_URL,
} from './pinCards';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PINS_DIR = join(process.cwd(), 'public', 'pins');

/** Liest Breite, Höhe und Farbtyp direkt aus dem PNG-IHDR-Header. */
function readPngIhdr(filePath: string): { width: number; height: number; colorType: number } {
  const buf = readFileSync(filePath);
  expect(buf.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  expect(buf.subarray(12, 16).toString('ascii')).toBe('IHDR');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    colorType: buf.readUInt8(25),
  };
}

describe('pinCards manifest & generated PNG assets', () => {
  it('verwendet das Pinterest-2:3-Format 1000×1500 und die kanonische Domain', () => {
    expect(PIN_WIDTH).toBe(1000);
    expect(PIN_HEIGHT).toBe(1500);
    expect(PIN_DOMAIN).toBe('12v-planer.de');
    expect(PIN_CARDS.length).toBeGreaterThanOrEqual(8);
  });

  it('deckt alle PLANNER_TEMPLATES-Vorlagen sowie Spickzettel und Rechner ab', () => {
    const blueprintTemplateIds = new Set(
      PIN_CARDS.filter((card) => card.layout === 'blueprint')
        .map((card) => card.templateId)
        .filter((id): id is string => typeof id === 'string')
    );
    for (const template of PLANNER_TEMPLATES) {
      expect(blueprintTemplateIds.has(template.id), `Vorlage ${template.id} fehlt im Pin-Manifest`).toBe(
        true
      );
    }

    const layouts = new Set(PIN_CARDS.map((card) => card.layout));
    expect(layouts.has('cheatsheet')).toBe(true);
    expect(layouts.has('blueprint')).toBe(true);
    expect(layouts.has('calculator')).toBe(true);
  });

  it('besitzt eindeutige Dateinamen, gültige Routen und deutsche Beschreibungen', () => {
    const knownRoutes = new Set(SITEMAP_ROUTES.map((route) => route.path));
    const filenames = new Set<string>();
    const ids = new Set<string>();

    for (const card of PIN_CARDS) {
      expect(ids.has(card.id), `Doppelte Pin-ID: ${card.id}`).toBe(false);
      ids.add(card.id);

      expect(filenames.has(card.filename), `Doppelter Dateiname: ${card.filename}`).toBe(false);
      filenames.add(card.filename);
      expect(card.filename).toMatch(/^[a-z0-9-]+\.png$/);

      expect(knownRoutes.has(card.route), `Unbekannte Zielroute: ${card.route}`).toBe(true);
      expect(card.alt.trim().length).toBeGreaterThan(20);
      expect(card.caption.trim().length).toBeGreaterThan(10);
      expect(card.pinDescription.trim().length).toBeGreaterThan(20);
    }
  });

  it('liefert für jeden Eintrag eine existierende 1000×1500-RGB-PNG-Datei unter public/pins/', () => {
    for (const card of PIN_CARDS) {
      const filePath = join(PINS_DIR, card.filename);
      expect(existsSync(filePath), `Pin-Datei fehlt: ${filePath}`).toBe(true);
      const ihdr = readPngIhdr(filePath);
      expect(ihdr.width).toBe(1000);
      expect(ihdr.height).toBe(1500);
      // PNG colorType 2 = Truecolour RGB (sRGB)
      expect(ihdr.colorType).toBe(2);
    }
  });

  it('ordnet Routen über pinCardsForPath zuverlässig zu', () => {
    expect(pinCardsForPath('/camper-elektrik/kabelquerschnitt/')).toHaveLength(1);
    expect(pinCardsForPath('/beispiele/autarker-kastenwagen/')).toHaveLength(1);
    expect(pinCardsForPath('/beispiele/')).toHaveLength(2);
    expect(pinCardsForPath('/nicht-vorhanden/')).toHaveLength(0);

    const requiredCoveredRoutes = [
      '/elektrik-planung/',
      '/rechner/',
      '/rechner/ladebooster/',
      '/tools/dach/',
      '/tools/heizung/',
      '/camper-elektrik/fehler/',
      '/guides/',
      '/guides/ausbau-fahrplan/',
      '/guides/camper-ausbauguide/',
      '/guides/holzausbau/',
      '/wohnmobilzulassung/',
      '/heizung-daemmung/',
      '/heizung-daemmung/diesel-standheizung/',
      '/camper-ausbau/',
      '/camper-elektrik/lifepo4/',
      '/camper-elektrik/solar/',
      '/camper-elektrik/mppt/',
      '/camper-elektrik/ladebooster/',
      '/camper-elektrik/230v/',
      '/camper-elektrik/mercedes-sprinter/',
      '/camper-elektrik/ford-transit-crafter/',
      '/camper-elektrik/fiat-ducato/',
      '/camper-elektrik/vw-t6/',
      '/camper-elektrik/kuehlschrank-12v/',
      '/camper-elektrik/solartasche-und-verschaltung/',
      '/camper-elektrik/lifepo4-umruesten/',
      '/camper-elektrik/standby-charger/',
      '/camper-elektrik/powerstation-oder-festverbau/',
    ];
    for (const route of requiredCoveredRoutes) {
      expect(pinCardsForPath(route).length, `Keine Pin-Karte für Route ${route}`).toBeGreaterThanOrEqual(1);
    }
  });

  it('erzeugt cookiefreie Pinterest-Save-Intent-URLs mit kanonischen UTM-Parametern für alle Manifest-Pins', () => {
    const batch = buildDachPublishBatch(PIN_CARDS);
    expect(batch.pins).toHaveLength(PIN_CARDS.length);

    PIN_CARDS.forEach((card, index) => {
      const saveUrl = buildPinterestSaveUrl(card, '');
      expect(saveUrl.startsWith(`${PINTEREST_CREATE_PIN_BASE_URL}?`), card.id).toBe(true);

      const parsed = new URL(saveUrl);
      expect(`${parsed.origin}${parsed.pathname}`, card.id).toBe(PINTEREST_CREATE_PIN_BASE_URL);

      const destinationRaw = parsed.searchParams.get('url');
      expect(destinationRaw, card.id).not.toBeNull();
      const destination = new URL(destinationRaw!);
      expect(destination.searchParams.get('utm_source'), card.id).toBe('pinterest');
      expect(destination.searchParams.get('utm_medium'), card.id).toBe('organic');
      const campaign = destination.searchParams.get('utm_campaign');
      expect(campaign && DACH_BOARD_SLUGS.has(campaign), `${card.id}: ${campaign}`).toBe(true);
      // Einheitliche Ziel-URL zu Batch-Publishing (inkl. templateId-Routing und Powerstation-Route)
      expect(destinationRaw, card.id).toBe(batch.pins[index]?.destinationUrl);

      expect(parsed.searchParams.get('media'), card.id).toBe(siteUrl(`/pins/${card.filename}`, ''));
      expect(parsed.searchParams.get('description'), card.id).toBe(card.pinDescription);
    });
  });

  it('berücksichtigt einen gesetzten Basis-Pfad in Pinterest-Ziel- und Medien-URLs inklusive UTMs', () => {
    const card = PIN_CARDS[0];
    expect(card).toBeDefined();
    if (!card) return;

    const parsed = new URL(buildPinterestSaveUrl(card, '/Camp'));
    const destination = new URL(parsed.searchParams.get('url')!);
    expect(`${destination.origin}${destination.pathname}`).toBe(`https://12v-planer.de/Camp${card.route}`);
    expect(destination.searchParams.get('utm_source')).toBe('pinterest');
    expect(destination.searchParams.get('utm_medium')).toBe('organic');
    expect(destination.searchParams.get('utm_campaign')).toBe('kabel-sicherungen-rechner');
    expect(parsed.searchParams.get('media')).toBe(`https://12v-planer.de/Camp/pins/${card.filename}`);
    expect(parsed.searchParams.get('description')).toBe(card.pinDescription);
  });

  it('wirft einen klaren Fehler ohne stilles Fallback bei unbekannter Route oder unbekannter templateId', () => {
    const base = PIN_CARDS[0]!;
    expect(() =>
      buildPinterestSaveUrl({ ...base, id: 'unmapped-route', route: '/nicht-im-katalog/' }, '')
    ).toThrow(/no DACH board mapping/);
    expect(() =>
      buildPinterestSaveUrl({ ...base, id: 'unknown-template', templateId: 'gibts-nicht' }, '')
    ).toThrow(/unknown planner templateId/);
  });
});
