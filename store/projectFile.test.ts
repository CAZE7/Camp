import { describe, it, expect } from 'vitest';
import {
  PROJECT_FILE_FORMAT,
  PROJECT_FILE_MAX_BYTES,
  PROJECT_FILE_VERSION,
  parsePlannerProject,
  projectFileName,
  serializePlannerProject,
  type PlannerProjectContent,
} from './projectFile';

/** Kleiner, vollständiger Beispielplan: Batterie → Sicherung → Verbraucher. */
function samplePlan(): PlannerProjectContent {
  return {
    viewMode: 'electric',
    season: 'winter',
    nodes: [
      {
        id: 'battery-1',
        type: 'battery',
        position: { x: 80, y: 160 },
        data: { label: '12V Batterie', capacity: 100, chemistry: 'AGM' },
        // Messwerte der Darstellung — dürfen NICHT in der Datei landen.
        measured: { width: 180, height: 90 },
        width: 180,
        height: 90,
      },
      { id: 'cons-1', type: 'consumer', position: { x: 400, y: 160 }, data: { label: 'Kühlbox', watts: 45 } },
    ],
    edges: [
      {
        id: 'e1',
        source: 'battery-1',
        target: 'cons-1',
        sourceHandle: 'plus',
        targetHandle: 'plus',
        type: 'cableEdge',
        data: { length: 2, crossSection: 4, fuseSize: 10 },
      },
    ],
    waterNodes: [],
    waterEdges: [],
  };
}

/** Ausschnitt der Datei, den die Tests lesen (kein `any`). */
interface TestDocument {
  format: string;
  formatVersion: number;
  savedAt: string;
  plan: {
    viewMode: string;
    season: string;
    nodes: Array<{
      id: string;
      position: unknown;
      data: Record<string, unknown>;
      measured?: unknown;
      width?: unknown;
      height?: unknown;
    }>;
    edges: Array<{ id: string; source: string; target: string; data: Record<string, unknown> }>;
    waterNodes?: unknown[];
    waterEdges?: unknown[];
  };
}

function readDoc(text: string): TestDocument {
  return JSON.parse(text) as TestDocument;
}

function docWith(mutate: (doc: Record<string, unknown>) => void): string {
  const doc = JSON.parse(serializePlannerProject(samplePlan(), '2026-10-12T10:00:00.000Z')) as Record<
    string,
    unknown
  >;
  mutate(doc);
  return JSON.stringify(doc);
}

describe('Projektdatei — Export', () => {
  it('schreibt Format, Version und Zeitstempel', () => {
    const doc = readDoc(serializePlannerProject(samplePlan(), '2026-10-12T10:00:00.000Z'));
    expect(doc.format).toBe(PROJECT_FILE_FORMAT);
    expect(doc.formatVersion).toBe(PROJECT_FILE_VERSION);
    expect(doc.savedAt).toBe('2026-10-12T10:00:00.000Z');
    expect(doc.plan.season).toBe('winter');
  });

  it('entfernt Messwerte der Darstellung (measured/width/height)', () => {
    const doc = readDoc(serializePlannerProject(samplePlan()));
    const battery = doc.plan.nodes[0]!;
    expect(battery).not.toHaveProperty('measured');
    expect(battery).not.toHaveProperty('width');
    expect(battery).not.toHaveProperty('height');
    // Nutzerangaben bleiben erhalten.
    expect(battery.data.capacity).toBe(100);
  });

  it('ist deterministisch: gleicher Plan ⇒ gleiche Bytes', () => {
    const a = serializePlannerProject(samplePlan(), '2026-10-12T10:00:00.000Z');
    const b = serializePlannerProject(samplePlan(), '2026-10-12T10:00:00.000Z');
    expect(a).toBe(b);
  });

  it('erzeugt einen Dateinamen mit Datum', () => {
    expect(projectFileName(new Date('2026-10-12T08:00:00Z'))).toBe('camp-plan-2026-10-12.json');
  });
});

describe('Projektdatei — Round-trip', () => {
  it('erhält die fachlichen Daten exakt (Export → Import → Export)', () => {
    const first = serializePlannerProject(samplePlan(), '2026-10-12T10:00:00.000Z');
    const parsed = parsePlannerProject(first);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.warnings).toEqual([]);
    expect(parsed.plan.season).toBe('winter');
    expect(parsed.plan.nodes.map((n) => n.id)).toEqual(['battery-1', 'cons-1']);
    expect(parsed.plan.edges[0]?.data).toEqual({ length: 2, crossSection: 4, fuseSize: 10 });

    const second = serializePlannerProject(
      { ...parsed.plan, viewMode: parsed.plan.viewMode },
      '2026-10-12T10:00:00.000Z'
    );
    expect(second).toBe(first);
  });
});

describe('Projektdatei — Ablehnung fehlerhafter Dateien', () => {
  it('lehnt kein JSON ab', () => {
    const result = parsePlannerProject('{ kaputt');
    expect(result).toEqual({ ok: false, errors: ['Die Datei ist kein gültiges JSON.'] });
  });

  it('lehnt Fremdformate ab', () => {
    const result = parsePlannerProject(JSON.stringify({ format: 'andere-app', formatVersion: 1, plan: {} }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/keine Projektdatei/);
  });

  it('lehnt eine Datei ohne Versionsangabe ab', () => {
    const result = parsePlannerProject(docWith((doc) => delete doc.formatVersion));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/Dateiversion/);
  });

  it('lehnt eine NEUERE Dateiversion ab, statt sie zu raten', () => {
    const result = parsePlannerProject(docWith((doc) => (doc.formatVersion = PROJECT_FILE_VERSION + 1)));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/neueren Version/);
  });

  it('lehnt nicht ganzzahlige oder nicht-positive Versionen ab', () => {
    expect(parsePlannerProject(docWith((doc) => (doc.formatVersion = 1.5))).ok).toBe(false);
    expect(parsePlannerProject(docWith((doc) => (doc.formatVersion = 0))).ok).toBe(false);
  });

  it('lehnt zu große Dateien ab, bevor sie geparst werden', () => {
    const huge = ' '.repeat(PROJECT_FILE_MAX_BYTES + 1);
    const result = parsePlannerProject(huge);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/groß/);
  });

  it('lehnt ungültige Ansichts- und Jahreszeitwerte ab', () => {
    const badView = parsePlannerProject(
      docWith((doc) => ((doc.plan as Record<string, unknown>).viewMode = 'xray'))
    );
    expect(badView.ok).toBe(false);
    const badSeason = parsePlannerProject(
      docWith((doc) => ((doc.plan as Record<string, unknown>).season = 'spring'))
    );
    expect(badSeason.ok).toBe(false);
  });

  it('lehnt einen Knoten mit ungültiger Position ab (kein NaN-Rendering)', () => {
    const result = parsePlannerProject(
      docWith((doc) => {
        const plan = doc.plan as { nodes: Array<Record<string, unknown>> };
        plan.nodes[1]!.position = { x: 'links', y: 0 };
      })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const message = result.errors.join(' ');
      expect(message).toMatch(/Kühlbox/);
      expect(message).not.toMatch(/cons-1/);
    }
  });

  it('lehnt doppelte Knoten-IDs ab', () => {
    const result = parsePlannerProject(
      docWith((doc) => {
        const plan = doc.plan as { nodes: Array<Record<string, unknown>> };
        plan.nodes[1]!.id = 'battery-1';
      })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/mehrfach/);
  });

  it('lehnt Leitungen ab, die auf einen fehlenden Knoten verweisen', () => {
    const result = parsePlannerProject(
      docWith((doc) => {
        const plan = doc.plan as { edges: Array<Record<string, unknown>> };
        plan.edges[0]!.target = 'gibt-es-nicht';
      })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/fehlenden Knoten/);
  });

  it('ist bei Fehlern vollständig ablehnend: kein Teilimport', () => {
    // Ein gültiger Knoten plus ein kaputter ⇒ gesamter Import abgelehnt.
    const result = parsePlannerProject(
      docWith((doc) => {
        const plan = doc.plan as { nodes: unknown[] };
        plan.nodes.push({ id: '', type: 'consumer', position: { x: 0, y: 0 } });
      })
    );
    expect(result.ok).toBe(false);
  });
});

describe('Projektdatei — Bereinigung bekannter Felder', () => {
  it('verwirft Felder mit falschem Typ und meldet sie als Hinweis', () => {
    const result = parsePlannerProject(
      docWith((doc) => {
        const plan = doc.plan as { nodes: Array<{ data: Record<string, unknown> }> };
        plan.nodes[1]!.data.watts = 'viel';
      })
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.nodes[1]?.data).not.toHaveProperty('watts');
    const message = result.warnings.join(' ');
    expect(message).toMatch(/Kühlbox/);
    expect(message).toMatch(/ungültiger Wert/i);
    expect(message).not.toMatch(/watts|cons-1/);
  });

  it('akzeptiert Dateien ohne Wasserbereich (ältere Pläne)', () => {
    const result = parsePlannerProject(
      docWith((doc) => {
        delete (doc.plan as Record<string, unknown>).waterNodes;
        delete (doc.plan as Record<string, unknown>).waterEdges;
      })
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.plan.waterNodes).toEqual([]);
  });

  it('N9: filtert unbekannte Bauteiltypen samt hängender Leitungen mit Warnhinweis', () => {
    const result = parsePlannerProject(
      docWith((doc) => {
        const plan = doc.plan as {
          nodes: Array<Record<string, unknown>>;
          edges: Array<Record<string, unknown>>;
        };
        plan.nodes.push({
          id: 'evil-1',
          type: 'warpDrive',
          position: { x: 200, y: 200 },
          data: { watts: 500 },
        });
        plan.edges.push({
          id: 'e-evil',
          source: 'battery-1',
          target: 'evil-1',
          data: {},
        });
      })
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.nodes.map((n) => n.id)).toEqual(['battery-1', 'cons-1']);
    expect(result.plan.edges.map((e) => e.id)).toEqual(['e1']);
    expect(result.warnings).toHaveLength(2);
    const message = result.warnings.join(' ');
    expect(message).toMatch(/nicht unterstütztem Typ/i);
    expect(message).toMatch(/Leitung.*entfernt/i);
    expect(message).not.toMatch(/warpDrive|evil-1|e-evil|battery-1/);
  });

  it('K3: verwirft negative Leistungswerte (z. B. watts = -5) beim Import mit Hinweis', () => {
    const result = parsePlannerProject(
      docWith((doc) => {
        const plan = doc.plan as { nodes: Array<{ data: Record<string, unknown> }> };
        plan.nodes[1]!.data.watts = -5;
      })
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.nodes[1]?.data).not.toHaveProperty('watts');
    const message = result.warnings.join(' ');
    expect(message).toMatch(/Kühlbox/);
    expect(message).toMatch(/zurückgesetzt/i);
    expect(message).not.toMatch(/watts|cons-1/);
  });

  it('lässt customPresets beim Export weg, wenn keine vorhanden sind, und bereinigt sie beim Import', () => {
    const withoutPresets = serializePlannerProject({
      viewMode: 'electric',
      season: 'summer',
      nodes: [],
      edges: [],
      waterNodes: [],
      waterEdges: [],
    });
    const parsedWithout = JSON.parse(withoutPresets) as { plan: Record<string, unknown> };
    expect(parsedWithout.plan).not.toHaveProperty('customPresets');

    const withPresets = serializePlannerProject({
      viewMode: 'electric',
      season: 'summer',
      nodes: [],
      edges: [],
      waterNodes: [],
      waterEdges: [],
      customPresets: [
        {
          id: 'custom:lynx-1',
          type: 'busbar',
          mode: 'electric',
          label: 'Mein Lynx',
          manufacturer: 'Victron Energy',
          model: 'Lynx Custom',
          category: 'Eigene Modelle',
          description: 'Eigenes Modell: Mein Lynx.',
          specsSummary: 'Zweipolig (+/-) · 1000 A',
          supportedVoltages: [12, 24, 48],
          data: {
            role: 'dual',
            rating: 1000,
            fused: true,
            fuseSlots: 4,
            branchFuseRating: 100,
            fuseType: 'mega',
          },
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    });
    const parsedValid = parsePlannerProject(withPresets);
    expect(parsedValid.ok).toBe(true);
    if (parsedValid.ok) {
      expect(parsedValid.plan.customPresets).toHaveLength(1);
      expect(parsedValid.plan.customPresets?.[0]?.id).toBe('custom:lynx-1');
    }

    const parsedWithBadEntry = parsePlannerProject(
      docWith((doc) => {
        (doc.plan as Record<string, unknown>).customPresets = [
          { id: 'bad', type: 'warpDrive', label: 'Ungültig', data: {} },
        ];
      })
    );
    expect(parsedWithBadEntry.ok).toBe(true);
    if (parsedWithBadEntry.ok) {
      expect(parsedWithBadEntry.plan.customPresets).toBeUndefined();
      expect(parsedWithBadEntry.warnings.join(' ')).toMatch(/eigenes Modell/i);
    }
  });

  it('migriert Legacy-Elektroblock-Enums (bypassed / ebl_internal) beim Projekt-Import ohne Warnungen', () => {
    const legacyProject = docWith((doc) => {
      (doc.plan as Record<string, unknown>).nodes = [
        {
          id: 'ebl-legacy',
          type: 'electroblock',
          position: { x: 200, y: 120 },
          data: {
            label: 'Schaudt EBL 99',
            eblModel: 'schaudt-ebl-99',
            amps: 18,
            efficiency: 88,
            hasInternalTrennrelais: true,
            trennrelaisMode: 'bypassed',
            trennrelaisDisabled: true,
            hasInternalShunt: true,
            shuntRouting: 'ebl_internal',
          },
        },
      ];
      (doc.plan as Record<string, unknown>).edges = [];
    });

    const parsed = parsePlannerProject(legacyProject);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.warnings).toEqual([]);
      const ebl = parsed.plan.nodes.find((n) => n.id === 'ebl-legacy');
      expect(ebl?.data.trennrelaisMode).toBe('booster-loop');
      expect(ebl?.data.shuntRouting).toBe('internal');
    }
  });

  it('erhält energyBalanceRegionId und energyBalanceMonth im Round-trip, lässt Defaults weg und warnt bei ungültigen Werten', () => {
    const withScenario = serializePlannerProject(
      {
        ...samplePlan(),
        energyBalanceRegionId: 'southern_europe',
        energyBalanceMonth: 3,
      },
      '2026-10-12T10:00:00.000Z'
    );
    const parsed = parsePlannerProject(withScenario);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.warnings).toEqual([]);
      expect(parsed.plan.energyBalanceRegionId).toBe('southern_europe');
      expect(parsed.plan.energyBalanceMonth).toBe(3);
    }

    // Default-Region und null-Monat werden kompakt ausgelassen.
    const withDefaults = serializePlannerProject(
      {
        ...samplePlan(),
        energyBalanceRegionId: 'central_europe',
        energyBalanceMonth: null,
      },
      '2026-10-12T10:00:00.000Z'
    );
    const defaultDoc = JSON.parse(withDefaults) as { plan: Record<string, unknown> };
    expect(defaultDoc.plan).not.toHaveProperty('energyBalanceRegionId');
    expect(defaultDoc.plan).not.toHaveProperty('energyBalanceMonth');

    // Ungültige Werte werden mit Warnung verworfen.
    const withInvalid = parsePlannerProject(
      docWith((doc) => {
        (doc.plan as Record<string, unknown>).energyBalanceRegionId = 'mars';
        (doc.plan as Record<string, unknown>).energyBalanceMonth = 15;
      })
    );
    expect(withInvalid.ok).toBe(true);
    if (withInvalid.ok) {
      expect(withInvalid.plan.energyBalanceRegionId).toBeUndefined();
      expect(withInvalid.plan.energyBalanceMonth).toBeUndefined();
      expect(withInvalid.warnings).toHaveLength(2);
    }
  });
});

describe('Projektdatei — Klartext-Vertrag ohne rohe Schema-Schlüssel, Enums oder IDs', () => {
  const RAW_TOKEN_PATTERN =
    /\b(format|formatVersion|plan|viewMode|season|nodes|edges|waterNodes|waterEdges|electric|water|summer|winter|watts|hours|capacity|crossSection|fuseSize|length|warpDrive|battery-1|cons-1|e1|evil-1|e-evil|gibt-es-nicht|anon-node|anon-edge)\b/;

  it('enthält in keinem Validierungsfehler rohe JSON-Schlüssel, englische Enum-Werte oder interne IDs', () => {
    const invalidDocs: string[] = [
      JSON.stringify({ format: 'fremd', formatVersion: 1, plan: {} }),
      docWith((doc) => delete doc.formatVersion),
      docWith((doc) => (doc.formatVersion = PROJECT_FILE_VERSION + 2)),
      docWith((doc) => delete doc.plan),
      docWith((doc) => {
        const plan = doc.plan as Record<string, unknown>;
        plan.viewMode = 'xray';
        plan.season = 'spring';
        plan.nodes = 'keine-liste';
        plan.edges = null;
        plan.waterNodes = 123;
        plan.waterEdges = {};
      }),
      docWith((doc) => {
        const plan = doc.plan as { nodes: Array<Record<string, unknown>> };
        plan.nodes[1]!.position = { x: 'kaputt', y: 0 };
      }),
      docWith((doc) => {
        const plan = doc.plan as { nodes: Array<Record<string, unknown>> };
        plan.nodes.push({
          id: 'anon-node',
          type: 'consumer',
          position: { x: 'x', y: 0 },
          data: { label: '   ' },
        });
      }),
      docWith((doc) => {
        const plan = doc.plan as { nodes: Array<Record<string, unknown>> };
        plan.nodes[1]!.id = 'battery-1';
      }),
      docWith((doc) => {
        const plan = doc.plan as { edges: Array<Record<string, unknown>> };
        plan.edges[0]!.target = 'gibt-es-nicht';
      }),
    ];

    for (const rawDoc of invalidDocs) {
      const result = parsePlannerProject(rawDoc);
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.errors.length).toBeGreaterThan(0);
      for (const message of result.errors) {
        expect(message).not.toMatch(RAW_TOKEN_PATTERN);
      }
    }
  });

  it('enthält in Bereinigungshinweisen keine internen IDs, Typ-Schlüssel oder Feldnamen und fällt ohne Label auf Bauteil/Leitung zurück', () => {
    const result = parsePlannerProject(
      docWith((doc) => {
        const plan = doc.plan as {
          nodes: Array<Record<string, unknown>>;
          edges: Array<Record<string, unknown>>;
        };
        // Knoten ohne Label (bzw. Leerzeichen) mit mehreren ungültigen Feldern
        plan.nodes.push({
          id: 'anon-node',
          type: 'consumer',
          position: { x: 100, y: 100 },
          data: { label: '   ', watts: -10, hours: 'immer' },
        });
        // Unbekannter Bauteiltyp mit Label + hängende Leitung
        plan.nodes.push({
          id: 'evil-1',
          type: 'warpDrive',
          position: { x: 200, y: 200 },
          data: { label: 'Fluxkompensator' },
        });
        plan.edges.push({
          id: 'e-evil',
          source: 'battery-1',
          target: 'evil-1',
          data: {},
        });
        // Leitung mit ungültigen Feldern
        plan.edges[0]!.data = { length: -2, crossSection: 'dick', fuseSize: -1 };
      })
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // 4 Hinweise: 1 unbekannter Typ, 1 hängende Leitung, 1 Knoten-Bereinigung, 1 Leitungs-Bereinigung
    expect(result.warnings).toHaveLength(4);
    for (const warning of result.warnings) {
      expect(warning).not.toMatch(RAW_TOKEN_PATTERN);
    }
    const joined = result.warnings.join(' ');
    expect(joined).toMatch(/Fluxkompensator/);
    expect(joined).toMatch(/Bei einem Bauteil wurden ungültige Werte zurückgesetzt/);
    expect(joined).toMatch(/Bei einer Leitung wurden ungültige Werte zurückgesetzt/);
  });
});
