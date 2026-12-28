import { describe, expect, it } from 'vitest';

import { PLANNER_TEMPLATES } from './templateCatalog';

describe('PLANNER_TEMPLATES (lib/planner/templateCatalog)', () => {
  it('führt alle 8 kanonischen Vorlagen mit eindeutigen Kennungen und Planer-Deep-Links', () => {
    expect(PLANNER_TEMPLATES).toHaveLength(8);
    const ids = PLANNER_TEMPLATES.map((template) => template.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const template of PLANNER_TEMPLATES) {
      expect(template.label.length).toBeGreaterThan(0);
      expect(template.description.length).toBeGreaterThan(0);
      expect(template.href.startsWith('/planer/?template=')).toBe(true);
      if (template.detailPath !== undefined) {
        expect(template.detailPath.startsWith('/beispiele/')).toBe(true);
        expect(template.detailPath.endsWith('/')).toBe(true);
      }
    }
  });

  it('hinterlegt Detailseiten-Pfade für alle 8 Beispiel-Detailseiten', () => {
    const withDetail = PLANNER_TEMPLATES.filter((template) => template.detailPath !== undefined);
    expect(withDetail.map((template) => ({ id: template.id, detailPath: template.detailPath }))).toEqual([
      { id: 'minimalist', detailPath: '/beispiele/wochenend-camper/' },
      { id: 'kastenwagen', detailPath: '/beispiele/autarker-kastenwagen/' },
      { id: 'autark', detailPath: '/beispiele/grosses-autark-setup/' },
      { id: 'autark-24v', detailPath: '/beispiele/autark-24v/' },
      { id: 'autark-48v', detailPath: '/beispiele/expedition-48v/' },
      { id: 'nvs-230v', detailPath: '/beispiele/netzvorrangschaltung-230v/' },
      { id: 'ebl-retrofit', detailPath: '/beispiele/ebl-nachruestung/' },
      { id: 'powerstation-hybrid', detailPath: '/beispiele/powerstation-hybrid/' },
    ]);
  });
});
