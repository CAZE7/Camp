import { describe, expect, it } from 'vitest';

import { PLANNER_TEMPLATES } from '@/lib/planner/templateCatalog';

import { TEMPLATES_DICT } from '../planner/templates';
import type { BeispielVorlageId } from './beispielAusVorlage';
import { vorlagenThumbnail } from './vorlagenThumbnail';

describe('vorlagenThumbnail', () => {
  it('projiziert alle 8 Planer-Vorlagen deterministisch in den SVG-ViewBox-Rahmen', () => {
    for (const template of PLANNER_TEMPLATES) {
      const id = template.id as BeispielVorlageId;
      const graph = TEMPLATES_DICT[id]!;
      const thumb = vorlagenThumbnail(id);

      expect(thumb.width, id).toBe(280);
      expect(thumb.height, id).toBe(128);
      expect(thumb.nodes, id).toHaveLength(graph.nodes.length);
      expect(thumb.edges, id).toHaveLength(graph.edges.length);

      for (const node of thumb.nodes) {
        expect(node.x, `${id}:${node.id}`).toBeGreaterThanOrEqual(0);
        expect(node.y, `${id}:${node.id}`).toBeGreaterThanOrEqual(0);
        expect(node.x + node.w, `${id}:${node.id}`).toBeLessThanOrEqual(thumb.width);
        expect(node.y + node.h, `${id}:${node.id}`).toBeLessThanOrEqual(thumb.height);
        expect(node.tag.length, `${id}:${node.id}`).toBeGreaterThan(0);
      }

      for (const edge of thumb.edges) {
        expect(edge.d, `${id}:${edge.id}`).toMatch(/^M /);
      }

      // Determinismus: zweiter Aufruf liefert identisches Modell
      expect(vorlagenThumbnail(id), id).toEqual(thumb);
    }
  });

  it('klassifiziert Quellen, Speicher, Verteilung, Verbraucher und Leitungsdomänen korrekt', () => {
    const kasten = vorlagenThumbnail('kastenwagen');
    const groups = new Set(kasten.nodes.map((node) => node.group));
    expect(groups).toEqual(new Set(['source', 'storage', 'distribution', 'load']));

    const domains = new Set(kasten.edges.map((edge) => edge.domain));
    expect(domains).toContain('dc');
    expect(domains).toContain('solar');
    expect(domains).toContain('ac');

    const powerstation = vorlagenThumbnail('powerstation-hybrid');
    expect(powerstation.nodes.find((node) => node.id === 'ps-1')?.group).toBe('storage');
    expect(powerstation.nodes.find((node) => node.id === 'ps-1')?.tag).toBe('PS');
  });

  it('trennt parallele Plus-/Minus-Leitungen geometrisch voneinander', () => {
    const ps = vorlagenThumbnail('powerstation-hybrid');
    const solarPlus = ps.edges.find((edge) => edge.id === 'e-solar-ps-plus');
    const solarMinus = ps.edges.find((edge) => edge.id === 'e-solar-ps-minus');

    expect(solarPlus).toBeDefined();
    expect(solarMinus).toBeDefined();
    expect(solarPlus?.d).not.toBe(solarMinus?.d);
  });

  it('wirft einen Fehler bei unbekannter Vorlagen-ID', () => {
    expect(() => vorlagenThumbnail('unbekannt' as BeispielVorlageId)).toThrow(/fehlt/);
  });
});
