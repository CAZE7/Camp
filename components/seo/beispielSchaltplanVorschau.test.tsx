import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import BeispielSeite from '@/app/beispiele/[slug]/page';
import { TEMPLATES_DICT } from '@/components/planner/templates';
import {
  beispielVorlageIdForPath,
  vorlagenKennwerte,
  type BeispielVorlageId,
} from '@/components/seo/beispielAusVorlage';
import {
  buildBeispielSchaltplan,
  compactNodeRating,
  SCHALTPLAN_DOMAENEN,
} from '@/components/seo/beispielSchaltplanGeometrie';
import { BeispielSchaltplanVorschau } from '@/components/seo/BeispielSchaltplanVorschau';
import { AUTARK_24V_CONTENT } from '@/lib/seo/content/beispiele/autark-24v';
import { AUTARKER_KASTENWAGEN_CONTENT } from '@/lib/seo/content/beispiele/autarker-kastenwagen';
import { EBL_NACHRUESTUNG_CONTENT } from '@/lib/seo/content/beispiele/ebl-nachruestung';
import { EXPEDITION_48V_CONTENT } from '@/lib/seo/content/beispiele/expedition-48v';
import { GROSSES_AUTARK_CONTENT } from '@/lib/seo/content/beispiele/grosses-autark-setup';
import { NETZVORRANGSCHALTUNG_230V_CONTENT } from '@/lib/seo/content/beispiele/netzvorrangschaltung-230v';
import { POWERSTATION_HYBRID_CONTENT } from '@/lib/seo/content/beispiele/powerstation-hybrid';
import { WOCHENEND_CAMPER_CONTENT } from '@/lib/seo/content/beispiele/wochenend-camper';
import type { SeoPageContent } from '@/lib/seo/types';

const ALLE_BEISPIELE: readonly { id: BeispielVorlageId; page: SeoPageContent }[] = [
  { id: 'minimalist', page: WOCHENEND_CAMPER_CONTENT },
  { id: 'kastenwagen', page: AUTARKER_KASTENWAGEN_CONTENT },
  { id: 'autark', page: GROSSES_AUTARK_CONTENT },
  { id: 'autark-24v', page: AUTARK_24V_CONTENT },
  { id: 'autark-48v', page: EXPEDITION_48V_CONTENT },
  { id: 'nvs-230v', page: NETZVORRANGSCHALTUNG_230V_CONTENT },
  { id: 'ebl-retrofit', page: EBL_NACHRUESTUNG_CONTENT },
  { id: 'powerstation-hybrid', page: POWERSTATION_HYBRID_CONTENT },
];

describe('Schaltplan-Geometrie der Beispielseiten', () => {
  it.each(ALLE_BEISPIELE)(
    'erzeugt deterministische, überlappungsfreie und orthogonale SVG-Geometrie für $id',
    ({ id, page }) => {
      expect(beispielVorlageIdForPath(page.path)).toBe(id);

      const first = buildBeispielSchaltplan(id);
      const second = buildBeispielSchaltplan(id);
      expect(first).toEqual(second);

      const template = TEMPLATES_DICT[id]!;
      expect(first.nodes.length).toBe(template.nodes.length);
      expect(first.edges.length).toBe(template.edges.length);
      expect(first.nodes.length).toBeGreaterThan(0);
      expect(first.edges.length).toBeGreaterThan(0);

      // Gültige, normierte viewBox
      expect(first.viewBox).toBe(`0 0 ${first.width} ${first.height}`);
      expect(Number.isFinite(first.width) && first.width > 0).toBe(true);
      expect(Number.isFinite(first.height) && first.height > 0).toBe(true);

      // Alle Knoten liegen vollständig innerhalb der viewBox und überlappen nicht
      for (const node of first.nodes) {
        expect(node.x).toBeGreaterThanOrEqual(0);
        expect(node.y).toBeGreaterThanOrEqual(0);
        expect(node.x + node.width).toBeLessThanOrEqual(first.width);
        expect(node.y + node.height).toBeLessThanOrEqual(first.height);
        expect(node.label.length).toBeGreaterThan(0);
        expect(node.rating.length).toBeGreaterThan(0);
      }

      for (let i = 0; i < first.nodes.length; i += 1) {
        const a = first.nodes[i]!;
        for (let j = i + 1; j < first.nodes.length; j += 1) {
          const b = first.nodes[j]!;
          const overlaps =
            a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
          expect(overlaps, `${id}: Knoten ${a.id} und ${b.id} überlappen`).toBe(false);
        }
      }

      // Alle Kanten sind strikt orthogonal (Manhattan) und liegen in der viewBox
      for (const edge of first.edges) {
        expect(edge.points.length).toBeGreaterThanOrEqual(2);
        expect(edge.path.startsWith('M ')).toBe(true);
        for (let p = 0; p < edge.points.length; p += 1) {
          const pt = edge.points[p]!;
          expect(pt.x).toBeGreaterThanOrEqual(0);
          expect(pt.x).toBeLessThanOrEqual(first.width);
          expect(pt.y).toBeGreaterThanOrEqual(0);
          expect(pt.y).toBeLessThanOrEqual(first.height);
          if (p > 0) {
            const prev = edge.points[p - 1]!;
            const isHorizontal = Math.abs(pt.y - prev.y) < 0.01;
            const isVertical = Math.abs(pt.x - prev.x) < 0.01;
            expect(
              isHorizontal || isVertical,
              `${id}: Kante ${edge.id} Segment ${p - 1}→${p} ist nicht orthogonal`
            ).toBe(true);
          }
        }
      }
    }
  );

  it('kodiert alle vier Leitungsdomänen über eigene Wire-Tokens ohne Statusrollen', () => {
    const tokens = Object.values(SCHALTPLAN_DOMAENEN).map((entry) => entry.strokeToken);
    expect(tokens).toEqual(['var(--wire-dc)', 'var(--wire-dc-minus)', 'var(--wire-solar)', 'var(--wire-ac)']);
    // Unterschiedliche Strichmuster je Domäne für farbenblinde Lesbarkeit
    const dashes = Object.values(SCHALTPLAN_DOMAENEN).map((entry) => entry.dashArray ?? 'solid');
    expect(new Set(dashes).size).toBe(4);
  });

  it('formatiert gpv-Sicherungen und abgesicherte Busbars in der Vorschau als gPV statt rohem gpv', () => {
    expect(
      compactNodeRating({
        id: 'fuse-pv-1',
        type: 'fuse',
        position: { x: 0, y: 0 },
        data: { rating: 15, fuseType: 'gpv' },
      })
    ).toBe('15 A gPV');

    expect(
      compactNodeRating({
        id: 'busbar-pv-1',
        type: 'busbar',
        position: { x: 0, y: 0 },
        data: { fused: true, rating: 30, fuseType: 'gpv' },
      })
    ).toBe('30 A gPV');
  });
});

describe('BeispielSchaltplanVorschau (Server-Komponente)', () => {
  it.each(ALLE_BEISPIELE)(
    'rendert Kennwerte, barrierefreies SVG, Legende und Sprunglinks für $id',
    ({ id, page }) => {
      const { container } = render(<BeispielSchaltplanVorschau templateId={id} title={page.h1} />);
      const kennwerte = vorlagenKennwerte(id);
      const geometry = buildBeispielSchaltplan(id);

      // Werkstatt-Kicker ohne dekorative Schrägstrich-Trenner
      const kicker = container.querySelector('.kicker');
      expect(kicker).not.toBeNull();
      expect(kicker).toHaveTextContent('Schaltplan und Kennwerte');
      expect(kicker?.textContent ?? '').not.toContain('//');

      // Kennwerte-Leiste
      const specs = screen.getByLabelText('Technische Eckdaten der Vorlage');
      expect(specs).toHaveTextContent(`${kennwerte.systemVoltage} V`);
      expect(specs).toHaveTextContent(kennwerte.batterySummary);
      expect(specs).toHaveTextContent(
        `${kennwerte.dailyEnergyWh.toLocaleString('de-DE', { maximumFractionDigits: 0 })} Wh/Tag`
      );
      expect(specs).toHaveTextContent(String(kennwerte.componentCount));
      expect(specs).toHaveTextContent(String(kennwerte.cableCount));

      // Tastaturfokussierbarer Scrollcontainer
      const scrollGroup = screen.getByRole('group', {
        name: `Schaltplan-Vorschau: ${page.h1} (horizontal scrollbar)`,
      });
      expect(scrollGroup).toHaveAttribute('tabindex', '0');

      // Barrierefreies SVG mit title und desc
      const svg = screen.getByRole('img', { name: `Schaltplan-Vorschau: ${page.h1}` });
      expect(svg).toHaveAttribute('viewBox', geometry.viewBox);
      expect(svg.querySelector('title')?.textContent).toContain(page.h1);
      expect(svg.querySelector('desc')?.textContent).toContain(`${kennwerte.systemVoltage}-V-Bordnetz`);
      expect(svg.querySelectorAll('[data-node-id]').length).toBe(geometry.nodes.length);
      expect(svg.querySelectorAll('[data-edge-id]').length).toBe(geometry.edges.length);

      // Legende + Sprunglinks
      const legend = screen.getByLabelText('Legende der Leitungsbereiche');
      for (const domain of geometry.activeDomains) {
        expect(legend).toHaveTextContent(SCHALTPLAN_DOMAENEN[domain].label);
      }
      expect(screen.getByRole('link', { name: 'Zur Bauteilliste' })).toHaveAttribute('href', '#bauteile');
      expect(screen.getByRole('link', { name: 'Zur Leitungsliste' })).toHaveAttribute('href', '#verkabelung');

      // Klartext-Vertrag: keine verbotenen Zusicherungen
      const text = container.textContent ?? '';
      expect(text).not.toContain('geprüfter Aufbau');
      expect(text).not.toContain('ohne Befund');
    }
  );

  it.each(ALLE_BEISPIELE)(
    'bindet die Schaltplan-Vorschau im afterHeader-Slot direkt unter dem Seitenkopf ein ($id)',
    async ({ page }) => {
      const element = await BeispielSeite({
        params: Promise.resolve({ slug: page.slug }),
      });
      const { container } = render(element);

      const articleHeader = container.querySelector('main header');
      const previewHeading = screen.getByRole('heading', { name: 'Schaltplan-Vorschau und Eckdaten' });
      const bauteileSection = container.querySelector('#bauteile');
      expect(articleHeader).not.toBeNull();
      expect(bauteileSection).not.toBeNull();

      // Reihenfolge im DOM: <main> <header> → Schaltplan-Vorschau → #bauteile
      expect(
        articleHeader!.compareDocumentPosition(previewHeading) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(
        previewHeading.compareDocumentPosition(bauteileSection!) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
  );
});
