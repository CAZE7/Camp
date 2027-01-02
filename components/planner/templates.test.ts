import { beforeEach, describe, expect, it } from 'vitest';

import { computeAutoFixPlan, verifyPlan } from '../../lib/verify';
import { performAutoWiring } from '../../lib/autoWire';
import { isFuseType, isFuseTypeRatedForCurrent, isFuseTypeRatedForVoltage } from '../../lib/shortCircuit';
import { buildAcSystem } from '../../lib/electricalGraph/acSystem';
import { classifySystemVoltage } from '../../lib/electricalGraph/powerSystem';
import {
  checkInvariants,
  type InvariantId,
  type NodeRect,
  type RoutedEdge,
} from '../../lib/routing/invariants';
import { volts } from '../../lib/units';
import { parsePlannerProject, serializePlannerProject } from '../../store/projectFile';
import {
  PLANNER_STORAGE_VERSION,
  migratePlannerPersisted,
  persistOptions,
} from '../../store/slices/persistence';
import { usePlannerStore } from '../../store/usePlannerStore';
import { nodeObstacleMap } from '../edges/utils/pathfinding';
import { routeAllCables } from '../edges/utils/routeAll';
import { compareNodeToPreset } from '../registry/hardwarePresets';
import {
  buildStructuredStarterPlan,
  isStarterPlan,
  PLANNER_TEMPLATES,
  resolvePlannerTemplateId,
  shouldLoadStarterPlan,
  STARTER_TEMPLATE_ID,
  TEMPLATE_ALLROUNDER,
  TEMPLATE_AUTARK_24V,
  TEMPLATE_AUTARK_48V,
  TEMPLATE_EBL_RETROFIT,
  TEMPLATE_KASTENWAGEN,
  TEMPLATE_NVS_230V,
  templateIdFromSearch,
  TEMPLATES_DICT,
} from './templates';

describe('PLANNER_TEMPLATES', () => {
  it('führt alle Ausbaustufen (12 V, 24 V und 48 V) mit auflösbaren Deep-Links', () => {
    expect(PLANNER_TEMPLATES.map((template) => template.id)).toEqual([
      'minimalist',
      'kastenwagen',
      'autark',
      'autark-24v',
      'autark-48v',
      'nvs-230v',
      'ebl-retrofit',
      'powerstation-hybrid',
    ]);
    for (const template of PLANNER_TEMPLATES) {
      expect(TEMPLATES_DICT[template.id], `Vorlage fehlt: ${template.id}`).toBeDefined();
      expect(templateIdFromSearch(template.href.slice(template.href.indexOf('?')))).toBe(template.id);
    }
  });

  it('enthält VDE-konforme 24-V- und 48-V-Vorlagen ohne kritische Verstöße', () => {
    for (const [id, template, expectedVoltage] of [
      ['autark-24v', TEMPLATE_AUTARK_24V, 25.6],
      ['autark-48v', TEMPLATE_AUTARK_48V, 51.2],
    ] as const) {
      const battery = template.nodes.find((node) => node.id === 'battery-1');
      expect(battery?.data?.nominalVoltage, id).toBe(expectedVoltage);
      expect(template.edges.length, id).toBeGreaterThan(8);

      const report = verifyPlan({
        nodes: template.nodes,
        edges: template.edges,
        options: { profile: 'PRACTICE', context: 'VEHICLE' },
      });
      expect(report.verdict, id).not.toBe('NON_COMPLIANT');
      expect(report.coverage.failed, id).toBe(0);
    }
  });

  it('beschreibt die Vorlagen mit den Werten, die im Graphen stehen', () => {
    const battery = TEMPLATE_KASTENWAGEN.nodes.find((node) => node.id === 'battery-1');
    const solar = TEMPLATE_KASTENWAGEN.nodes.find((node) => node.id === 'solar-1');
    const booster = TEMPLATE_KASTENWAGEN.nodes.find((node) => node.id === 'charger-2');

    expect(battery?.data).toMatchObject({ capacity: 100, chemistry: 'LiFePO4' });
    expect(solar?.data).toMatchObject({ watts: 200 });
    expect(booster?.data).toMatchObject({ amps: 30 });
    expect(TEMPLATE_KASTENWAGEN.edges.length).toBeGreaterThan(10);

    const autark24v = TEMPLATES_DICT['autark-24v']!;
    const autark48v = TEMPLATES_DICT['autark-48v']!;
    expect(autark24v.nodes.find((node) => node.id === 'inverter-1')?.data).toMatchObject({ watts: 1200 });
    expect(autark24v.nodes.find((node) => node.id === 'charger-2')?.data).toMatchObject({ amps: 20 });
    expect(PLANNER_TEMPLATES.find((t) => t.id === 'autark-24v')?.description).toContain(
      '1200 W Wechselrichter'
    );

    expect(autark48v.nodes.find((node) => node.id === 'inverter-1')?.data).toMatchObject({ watts: 2000 });
    expect(autark48v.nodes.find((node) => node.id === 'charger-2')?.data).toMatchObject({ amps: 15 });
    expect(PLANNER_TEMPLATES.find((t) => t.id === 'autark-48v')?.description).toContain(
      '2000 W Wechselrichter'
    );
  });
});

describe('resolvePlannerTemplateId', () => {
  it('löst Kennungen und Aliasse schreibungsunabhängig auf', () => {
    expect(resolvePlannerTemplateId('kastenwagen')).toBe('kastenwagen');
    expect(resolvePlannerTemplateId(' Ladebooster-Solar ')).toBe('kastenwagen');
    expect(resolvePlannerTemplateId('wochenende')).toBe('minimalist');
    expect(resolvePlannerTemplateId('winter-autark')).toBe('autark');
    expect(resolvePlannerTemplateId('allrounder')).toBe('kastenwagen');
    expect(resolvePlannerTemplateId('24v')).toBe('autark-24v');
    expect(resolvePlannerTemplateId('48v')).toBe('autark-48v');
    expect(resolvePlannerTemplateId('nvs-230v')).toBe('nvs-230v');
    expect(resolvePlannerTemplateId('nvs')).toBe('nvs-230v');
    expect(resolvePlannerTemplateId('Netzvorrangschaltung')).toBe('nvs-230v');
    expect(resolvePlannerTemplateId('ebl-retrofit')).toBe('ebl-retrofit');
    expect(resolvePlannerTemplateId('ebl')).toBe('ebl-retrofit');
    expect(resolvePlannerTemplateId('schaudt-ebl')).toBe('ebl-retrofit');
    expect(templateIdFromSearch('?template=ebl-retrofit')).toBe('ebl-retrofit');
    expect(templateIdFromSearch('?template=ebl')).toBe('ebl-retrofit');
  });

  it('lehnt unbekannte Werte ausdrücklich ab statt still eine Vorlage zu laden', () => {
    expect(resolvePlannerTemplateId('gibts-nicht')).toBeNull();
    expect(resolvePlannerTemplateId('')).toBeNull();
    expect(resolvePlannerTemplateId(null)).toBeNull();
    expect(templateIdFromSearch('?template=gibts-nicht')).toBeNull();
    expect(templateIdFromSearch('')).toBeNull();
  });
});

describe('Starter-Plan', () => {
  it('ist das Kastenwagen-Setup und wird als unverändert erkannt', () => {
    expect(STARTER_TEMPLATE_ID).toBe('kastenwagen');
    expect(isStarterPlan(TEMPLATE_KASTENWAGEN.nodes, TEMPLATE_KASTENWAGEN.edges)).toBe(true);
    expect(isStarterPlan([], [])).toBe(false);
    expect(
      isStarterPlan(
        [...TEMPLATE_KASTENWAGEN.nodes, { id: 'extra', position: { x: 0, y: 0 }, data: {} }],
        TEMPLATE_KASTENWAGEN.edges
      )
    ).toBe(false);
    // H5: Ein geänderter Datenwert (z. B. Batterie von 100 Ah auf 300 Ah) oder
    // eine verschobene Position gilt NICHT mehr als unveränderter Starter-Plan.
    const editedNodes = TEMPLATE_KASTENWAGEN.nodes.map((node) =>
      node.id === 'battery-1' ? { ...node, data: { ...node.data, capacity: 300 } } : node
    );
    expect(isStarterPlan(editedNodes, TEMPLATE_KASTENWAGEN.edges)).toBe(false);

    const movedNodes = TEMPLATE_KASTENWAGEN.nodes.map((node) =>
      node.id === 'battery-1' ? { ...node, position: { x: node.position.x + 32, y: node.position.y } } : node
    );
    expect(isStarterPlan(movedNodes, TEMPLATE_KASTENWAGEN.edges)).toBe(false);

    // Reine React-Flow-Laufzeitfelder (measured, selected) ändern den Status dagegen nicht.
    const measuredNodes = TEMPLATE_KASTENWAGEN.nodes.map((node) => ({
      ...node,
      selected: node.id === 'battery-1',
      measured: { width: 192, height: 140 },
    }));
    expect(isStarterPlan(measuredNodes, TEMPLATE_KASTENWAGEN.edges)).toBe(true);
  });

  it('lädt nur ohne gespeicherten Plan, ohne Deep-Link und bei leerer Fläche', () => {
    const basis = { hasPersistedPlan: false, nodeCount: 0, waterNodeCount: 0, hasEntryPlan: false };
    expect(shouldLoadStarterPlan(basis)).toBe(true);
    expect(shouldLoadStarterPlan({ ...basis, hasPersistedPlan: true })).toBe(false);
    expect(shouldLoadStarterPlan({ ...basis, hasEntryPlan: true })).toBe(false);
    expect(shouldLoadStarterPlan({ ...basis, nodeCount: 1 })).toBe(false);
    expect(shouldLoadStarterPlan({ ...basis, waterNodeCount: 1 })).toBe(false);
  });
});

describe('Starter-Erkennung — Schutz gegen manuelle Positionsänderungen (Regressionssuite)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    usePlannerStore.getState().clearPlan();
    usePlannerStore.setState({
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
      autoStructurePending: false,
      templateStructurePending: false,
    });
  });

  const loadMeasuredStructuredStarter = async () => {
    const applied = usePlannerStore.getState().applyTemplate(STARTER_TEMPLATE_ID);
    expect(applied).toBe(true);
    // Simuliert echte Browser-DOM-Messung (z. B. abweichende Schrifthöhen +8 px),
    // damit ELK andere Koordinaten als die statische Schätz-Tabelle liefert.
    usePlannerStore.setState((state) => ({
      nodes: state.nodes.map((node, index) => ({
        ...node,
        measured: { width: 196, height: 138 + (index % 3) * 14 },
      })),
    }));
    await usePlannerStore.getState().structureAutoWiring();
  };

  it('1. erkennt den unveränderten Rohstarter zuverlässig als Starter', () => {
    expect(isStarterPlan(TEMPLATE_KASTENWAGEN.nodes, TEMPLATE_KASTENWAGEN.edges)).toBe(true);
  });

  it('2. erkennt den automatisch per ELK/Dagre strukturierten Starter (auch mit abweichenden Browser-DOM-Maßen und nach onLayout/onLayoutV2)', async () => {
    const canonicalStructured = await buildStructuredStarterPlan();
    expect(isStarterPlan(canonicalStructured.nodes, canonicalStructured.edges)).toBe(true);

    await loadMeasuredStructuredStarter();
    const afterInitialStructure = usePlannerStore.getState();
    expect(afterInitialStructure.templateStructurePending).toBe(false);
    expect(
      isStarterPlan(afterInitialStructure.nodes, afterInitialStructure.edges, {
        layoutPending: afterInitialStructure.templateStructurePending,
      })
    ).toBe(true);

    // Auch ein erneutes automatisches Layout auf dem unveränderten Starter bleibt Starter:
    usePlannerStore.getState().onLayout();
    const afterGridLayout = usePlannerStore.getState();
    expect(
      isStarterPlan(afterGridLayout.nodes, afterGridLayout.edges, {
        layoutPending: afterGridLayout.templateStructurePending,
      })
    ).toBe(true);

    const v2Outcome = await usePlannerStore.getState().onLayoutV2();
    expect(v2Outcome.applied).toBe(true);
    const afterV2Layout = usePlannerStore.getState();
    expect(
      isStarterPlan(afterV2Layout.nodes, afterV2Layout.edges, {
        layoutPending: afterV2Layout.templateStructurePending,
      })
    ).toBe(true);
  });

  it('3. erkennt bereits EIN einzelnes manuell verschobenes Bauteil als eigenen Nutzerplan', async () => {
    await loadMeasuredStructuredStarter();
    const before = usePlannerStore.getState();
    const firstNode = before.nodes[0]!;

    usePlannerStore.getState().onNodesChange([
      {
        type: 'position',
        id: firstNode.id,
        position: { x: firstNode.position.x + 24, y: firstNode.position.y },
        dragging: false,
      },
    ]);

    const after = usePlannerStore.getState();
    expect(isStarterPlan(after.nodes, after.edges, { layoutPending: after.templateStructurePending })).toBe(
      false
    );
  });

  it('4. erkennt mindestens die Hälfte (und auch alle) manuell verschobenen Bauteile als eigenen Nutzerplan — keine Knoten-Zählheuristik', async () => {
    // Fall A: Mindestens die Hälfte der Knoten vom Roh- bzw. AutoWire-Stand manuell verschoben (ohne Auto-Layout)
    usePlannerStore.getState().applyTemplate(STARTER_TEMPLATE_ID);
    const rawWired = usePlannerStore.getState();
    const halfCount = Math.ceil(rawWired.nodes.length / 2);
    usePlannerStore.getState().onNodesChange(
      rawWired.nodes.slice(0, halfCount).map((node, index) => ({
        type: 'position' as const,
        id: node.id,
        position: { x: node.position.x + 120 + index * 16, y: node.position.y + 80 },
        dragging: false,
      }))
    );
    const movedHalfFromWired = usePlannerStore.getState();
    expect(isStarterPlan(movedHalfFromWired.nodes, movedHalfFromWired.edges, { layoutPending: false })).toBe(
      false
    );
    expect(isStarterPlan(movedHalfFromWired.nodes, movedHalfFromWired.edges, { layoutPending: true })).toBe(
      false
    );

    // Fall B: Alle Knoten nach dem automatischen ELK-Layout manuell umgeordnet
    await loadMeasuredStructuredStarter();
    const structured = usePlannerStore.getState();
    usePlannerStore.getState().onNodesChange(
      structured.nodes.map((node, index) => ({
        type: 'position' as const,
        id: node.id,
        position: { x: 100 + (index % 4) * 260, y: 120 + Math.floor(index / 4) * 220 },
        dragging: false,
      }))
    );
    const movedAllStructured = usePlannerStore.getState();
    expect(
      isStarterPlan(movedAllStructured.nodes, movedAllStructured.edges, {
        layoutPending: movedAllStructured.templateStructurePending,
      })
    ).toBe(false);

    // Selbst ein nachträglicher Aufruf von „Plan ordnen“ auf dem bereits eigenen Plan
    // macht ihn NICHT wieder stillschweigend zum überschreibbaren Starter:
    await usePlannerStore.getState().onLayoutV2();
    const afterReLayout = usePlannerStore.getState();
    expect(
      isStarterPlan(afterReLayout.nodes, afterReLayout.edges, {
        layoutPending: afterReLayout.templateStructurePending,
      })
    ).toBe(false);
  });

  it('5. behält den Status „eigener Nutzerplan“ für manuell verschobene Pläne über Persistenz, Reload und Projektdatei-Export/Import hinweg (und erhält unveränderten Starter über Reload)', async () => {
    await loadMeasuredStructuredStarter();

    // Gegenprobe: Ein unveränderter strukturierter Starter bleibt nach localStorage-Roundtrip Starter
    const untouchedPartial = persistOptions.partialize?.(usePlannerStore.getState() as never);
    const untouchedHydrated = migratePlannerPersisted(
      JSON.parse(JSON.stringify(untouchedPartial)) as unknown,
      PLANNER_STORAGE_VERSION
    );
    expect(
      isStarterPlan(untouchedHydrated.nodes ?? [], untouchedHydrated.edges ?? [], { layoutPending: false })
    ).toBe(true);

    // Jetzt die Hälfte der Knoten manuell verschieben und persistieren/rehydrieren
    const current = usePlannerStore.getState();
    const half = Math.ceil(current.nodes.length / 2);
    usePlannerStore.getState().onNodesChange(
      current.nodes.slice(0, half).map((node) => ({
        type: 'position' as const,
        id: node.id,
        position: { x: node.position.x + 64, y: node.position.y + 48 },
        dragging: false,
      }))
    );

    const movedState = usePlannerStore.getState();
    const partial = persistOptions.partialize?.(movedState as never);
    const hydrated = migratePlannerPersisted(
      JSON.parse(JSON.stringify(partial)) as unknown,
      PLANNER_STORAGE_VERSION
    );
    expect(isStarterPlan(hydrated.nodes ?? [], hydrated.edges ?? [], { layoutPending: false })).toBe(false);

    // Ebenso über Projektdatei-Serialisierung (.json / Share-Link-Basis):
    const exportedJson = serializePlannerProject({
      viewMode: movedState.viewMode,
      season: movedState.season,
      nodes: movedState.nodes,
      edges: movedState.edges,
      waterNodes: movedState.waterNodes,
      waterEdges: movedState.waterEdges,
    });
    const parsed = parsePlannerProject(exportedJson);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(isStarterPlan(parsed.plan.nodes, parsed.plan.edges, { layoutPending: false })).toBe(false);
    }
  });

  it('6. verhält sich über Undo und Redo deterministisch ohne unzulässige Statusänderung', async () => {
    await loadMeasuredStructuredStarter();
    expect(
      isStarterPlan(usePlannerStore.getState().nodes, usePlannerStore.getState().edges, {
        layoutPending: usePlannerStore.getState().templateStructurePending,
      })
    ).toBe(true);

    const target = usePlannerStore.getState().nodes[0]!;
    usePlannerStore.getState().onNodesChange([
      {
        type: 'position',
        id: target.id,
        position: { x: target.position.x + 96, y: target.position.y + 32 },
        dragging: false,
      },
    ]);
    expect(
      isStarterPlan(usePlannerStore.getState().nodes, usePlannerStore.getState().edges, {
        layoutPending: usePlannerStore.getState().templateStructurePending,
      })
    ).toBe(false);

    // Undo stellt exakt den automatisch strukturierten Starter wieder her:
    usePlannerStore.getState().undo();
    expect(
      isStarterPlan(usePlannerStore.getState().nodes, usePlannerStore.getState().edges, {
        layoutPending: usePlannerStore.getState().templateStructurePending,
      })
    ).toBe(true);

    // Redo stellt die manuelle Verschiebung wieder her — Plan ist wieder eigener Nutzerplan:
    usePlannerStore.getState().redo();
    expect(
      isStarterPlan(usePlannerStore.getState().nodes, usePlannerStore.getState().edges, {
        layoutPending: usePlannerStore.getState().templateStructurePending,
      })
    ).toBe(false);
  });

  it('7. behandelt geänderte Bauteildaten (data) niemals als unveränderten Starter — auch nicht nach Auto-Layout', async () => {
    await loadMeasuredStructuredStarter();
    usePlannerStore.getState().updateNodeData('battery-1', { capacity: 280 });

    const edited = usePlannerStore.getState();
    expect(
      isStarterPlan(edited.nodes, edited.edges, { layoutPending: edited.templateStructurePending })
    ).toBe(false);

    // Selbst wenn die Positionen unverändert auf dem Starter-Anker stehen oder neu geordnet werden:
    await usePlannerStore.getState().onLayoutV2();
    const afterLayout = usePlannerStore.getState();
    expect(
      isStarterPlan(afterLayout.nodes, afterLayout.edges, {
        layoutPending: afterLayout.templateStructurePending,
      })
    ).toBe(false);
  });
});

/**
 * Nachtest 2026-10-16: „Vorlage: 0 h / 0 V / Nicht bestanden“.
 * Die drei kanonischen Vorlagen (plus der Allrounder, aus dem der
 * Kastenwagen abgeleitet ist) starten mit vollständigen Werten.
 * Aliasse im Dict zeigen auf dieselben Graphen und werden nicht doppelt geprüft.
 */
describe('Vorlagen tragen vollständige Startwerte (Nachtest)', () => {
  const entries = (['minimalist', 'kastenwagen', 'autark', 'ebl-retrofit'] as const).map((name) => {
    const template = TEMPLATES_DICT[name];
    if (!template) throw new Error(`Vorlage fehlt: ${name}`);
    return [name, template] as const;
  });

  for (const [name, template] of entries) {
    it(`${name}: jeder Verbraucher hat Leistung und Nutzungsdauer > 0`, () => {
      const consumers = template.nodes.filter(
        (node) => node.type === 'consumer' || node.type === 'consumer230v'
      );
      expect(consumers.length).toBeGreaterThan(0);
      for (const node of consumers) {
        const data = node.data as { watts?: number; hours?: number; label?: string };
        expect(data.watts ?? 0, `${data.label} watts`).toBeGreaterThan(0);
        expect(data.hours ?? 0, `${data.label} hours`).toBeGreaterThan(0);
        expect(data.hours ?? 0, `${data.label} hours ≤ 24`).toBeLessThanOrEqual(24);
      }
    });

    it(`${name}: Solarmodule haben Arbeitsspannung/-strom, Batterien eine Kapazität und klare Spannung`, () => {
      const batteryVoltages: number[] = [];
      for (const node of template.nodes) {
        const data = node.data as Record<string, number | string | undefined>;
        if (node.type === 'solar') {
          expect(Number(data.voltage ?? 0), 'solar voltage').toBeGreaterThan(0);
          expect(Number(data.amps ?? 0), 'solar amps').toBeGreaterThan(0);
          expect(Number(data.watts ?? 0), 'solar watts').toBeGreaterThan(0);
        }
        if (node.type === 'battery') {
          // ELE-008: Eine fehlende Nennspannung macht die Mischspannungs-
          // Prüfung unbewertbar. Die Vorlagen tragen die Werte deshalb
          // ausdrücklich (12,0 V Blei, 12,8 V LiFePO4) — beide fallen in
          // dieselbe 12-V-Ebene, ein Mischspannungsalarm entsteht nicht.
          const nominalVoltage = Number(data.nominalVoltage);
          expect(nominalVoltage, `battery nominalVoltage (${data.label})`).toBeGreaterThan(0);
          batteryVoltages.push(nominalVoltage);
          expect(Number(data.capacity ?? 0), 'battery capacity').toBeGreaterThan(0);
        }
        if (node.type === 'mpptController') {
          expect(Number(data.maxPvVoltage ?? 0), 'mppt maxPvVoltage').toBeGreaterThan(0);
        }
      }
      const voltageClasses = new Set(batteryVoltages.map((voltage) => classifySystemVoltage(volts(voltage))));
      expect(voltageClasses.size, 'Batterien liegen in einer Spannungsebene').toBe(1);
      expect(voltageClasses.has('unknown'), 'keine unbekannte Spannungsebene').toBe(false);
    });

    it(`${name}: Bolzensicherungen tragen einen belegten Datenblatt-I₂`, () => {
      const boltDown = new Set(['midi', 'mega', 'anl', 'mrbf']);
      const fuseEntries = [
        ...template.nodes
          .filter((node) => node.type === 'fuse')
          .map((node) => node.data as Record<string, unknown>),
        ...template.edges.map((edge) => (edge.data ?? {}) as Record<string, unknown>),
      ];
      for (const data of fuseEntries) {
        if (typeof data.fuseSize !== 'number' && typeof data.rating !== 'number') continue;
        const fuseType = typeof data.fuseType === 'string' ? data.fuseType : null;
        if (!fuseType || !boltDown.has(fuseType)) continue;
        expect(Number(data.i2A), `i2A für ${fuseType}-Sicherung`).toBeGreaterThan(0);
      }
    });

    it(`${name}: Knoten-IDs sind eindeutig und Kanten zeigen auf vorhandene Knoten`, () => {
      const ids = template.nodes.map((node) => node.id);
      expect(new Set(ids).size).toBe(ids.length);
      const idSet = new Set(ids);
      for (const edge of template.edges) {
        expect(idSet.has(edge.source), `source ${edge.source}`).toBe(true);
        expect(idSet.has(edge.target), `target ${edge.target}`).toBe(true);
      }
    });
  }
});

describe('Beispielplan des Erststarts (Nachtest live)', () => {
  it('vergibt jede Bezeichnung nur einmal', () => {
    for (const template of [TEMPLATE_KASTENWAGEN, TEMPLATE_ALLROUNDER]) {
      const designators = template.nodes.map((node) => (node.data as { designator?: string }).designator);
      expect(designators.every((value) => typeof value === 'string' && value !== '')).toBe(true);
      expect(new Set(designators).size).toBe(designators.length);
    }
    const starter = TEMPLATE_KASTENWAGEN.nodes.map(
      (node) => (node.data as { designator: string }).designator
    );
    expect(starter.filter((value) => value === 'G1')).toHaveLength(1);
    expect(starter.filter((value) => value === 'G4')).toHaveLength(1);
    expect(starter.filter((value) => value === 'G5')).toHaveLength(1);
    expect(starter.filter((value) => value === 'W1')).toHaveLength(1);
    expect(starter.filter((value) => value === 'E1')).toHaveLength(1);
    expect(starter).toEqual(
      expect.arrayContaining(['G1', 'G2', 'G3', 'G4', 'G5', 'W1', 'W2', 'T1', 'E1', 'E2', 'E3', 'E4'])
    );
    expect(starter.every((value) => !value.includes('.'))).toBe(true);
  });

  it('besteht den eigenen Prüfbericht ohne Fehlschlag und ohne Sicherung 0 auf allen Vorlagen (H1/H6/H7/M13)', () => {
    for (const name of ['minimalist', 'kastenwagen', 'autark', 'allrounder'] as const) {
      const template = TEMPLATES_DICT[name]!;
      const fuse = template.nodes.find((node) => node.id === 'fusebox-1');
      expect((fuse?.data as { rating?: number }).rating, `${name} fusebox rating`).toBeGreaterThan(0);
      const report = verifyPlan({
        nodes: template.nodes,
        edges: template.edges,
        options: { profile: 'PRACTICE', context: 'VEHICLE' },
      });
      expect(report.verdict, `${name} verdict`).not.toBe('NON_COMPLIANT');
      expect(report.coverage.failed, `${name} failed rules`).toBe(0);
    }

    // H7: Selbst bei eingetragener 12,0-V-Nennspannung auf der Aufbaubatterie
    // (I_b = 52,29 A am 500-W-WR) bleibt der 60-A-Zweig im Kastenwagen normkonform.
    const nodes12v = TEMPLATE_KASTENWAGEN.nodes.map((node) =>
      node.id === 'battery-1' ? { ...node, data: { ...node.data, nominalVoltage: 12 } } : node
    );
    const report12v = verifyPlan({
      nodes: nodes12v,
      edges: TEMPLATE_KASTENWAGEN.edges,
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    });
    expect(report12v.verdict).not.toBe('NON_COMPLIANT');
    expect(report12v.coverage.failed).toBe(0);
  });

  it('Autarker Kastenwagen lädt über applyTemplate ohne kritische Befunde, BMS-Lücken oder Shunt-Umlegung', () => {
    usePlannerStore.getState().clearPlan();
    expect(usePlannerStore.getState().applyTemplate('kastenwagen')).toBe(true);
    const state = usePlannerStore.getState();
    const conflicts = state.autoWireReport?.conflicts ?? [];
    expect(conflicts.filter((c) => c.ruleId === 'AUTO-BMS-000')).toHaveLength(0);
    expect(conflicts.filter((c) => c.ruleId === 'AUTO-SHUNT-BYPASS')).toHaveLength(0);
    expect(state.autoWireReport?.questions ?? []).toHaveLength(0);

    const report = verifyPlan({
      nodes: state.nodes,
      edges: state.edges,
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    });
    expect(report.coverage.failed).toBe(0);
    expect(report.verdict).not.toBe('NON_COMPLIANT');
  });

  it('24V- und 48V-Vorlagen bestehen den eigenen Prüfbericht und laden über applyTemplate ohne kritische Befunde', () => {
    for (const [templateId, expectedVoltage] of [
      ['autark-24v', 25.6],
      ['autark-48v', 51.2],
    ] as const) {
      const template = TEMPLATES_DICT[templateId]!;
      const battery = template.nodes.find((node) => node.id === 'battery-1');
      expect((battery?.data as { nominalVoltage?: number }).nominalVoltage).toBe(expectedVoltage);

      const rawReport = verifyPlan({
        nodes: template.nodes,
        edges: template.edges,
        options: { profile: 'PRACTICE', context: 'VEHICLE' },
      });
      expect(
        rawReport.events.filter((event) => event.kind === 'VIOLATION'),
        `${templateId} raw VDE violations`
      ).toHaveLength(0);
      expect(rawReport.verdict, `${templateId} raw verdict`).not.toBe('NON_COMPLIANT');
      expect(rawReport.coverage.failed, `${templateId} raw failed rules`).toBe(0);

      usePlannerStore.getState().clearPlan();
      expect(usePlannerStore.getState().applyTemplate(templateId)).toBe(true);
      const state = usePlannerStore.getState();
      expect(state.autoWireReport?.questions ?? [], `${templateId} questions`).toHaveLength(0);

      const wiredReport = verifyPlan({
        nodes: state.nodes,
        edges: state.edges,
        options: { profile: 'PRACTICE', context: 'VEHICLE' },
      });
      expect(
        wiredReport.events.filter((event) => event.kind === 'VIOLATION'),
        `${templateId} wired VDE violations`
      ).toHaveLength(0);
      expect(wiredReport.verdict, `${templateId} wired verdict`).not.toBe('NON_COMPLIANT');
      expect(wiredReport.coverage.failed, `${templateId} wired failed rules`).toBe(0);
    }
  });

  it('NVS-Vorlage (nvs-230v) trennt Landstrom, Ladegerät und Wechselrichter ohne AC-Quellenkonflikt und ohne VDE-Verstöße', () => {
    const acModel = buildAcSystem(TEMPLATE_NVS_230V.nodes, TEMPLATE_NVS_230V.edges);
    expect(acModel.conflicts).toEqual([]);
    expect(acModel.sourceOfLoad.get('ac-charger-1')).toBe('shore-1');
    expect(acModel.sourceOfLoad.get('cons-230v')).toBe('ats-1');

    const rawReport = verifyPlan({
      nodes: TEMPLATE_NVS_230V.nodes,
      edges: TEMPLATE_NVS_230V.edges,
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    });
    expect(rawReport.events.filter((event) => event.kind === 'VIOLATION')).toHaveLength(0);
    expect(rawReport.verdict).not.toBe('NON_COMPLIANT');
    expect(rawReport.coverage.failed).toBe(0);

    usePlannerStore.getState().clearPlan();
    expect(usePlannerStore.getState().applyTemplate('nvs-230v')).toBe(true);
    const state = usePlannerStore.getState();
    expect(state.autoWireReport?.questions ?? []).toHaveLength(0);

    const wiredAc = buildAcSystem(state.nodes, state.edges);
    expect(wiredAc.conflicts).toEqual([]);
    expect(state.edges.some((e) => e.source === 'ats-1' && e.sourceHandle === 'plus')).toBe(false);
    expect(state.edges.some((e) => e.source === 'shore-1' && e.target === 'inverter-1')).toBe(false);

    const wiredReport = verifyPlan({
      nodes: state.nodes,
      edges: state.edges,
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    });
    expect(wiredReport.events.filter((event) => event.kind === 'VIOLATION')).toHaveLength(0);
    expect(wiredReport.events.filter((event) => event.ruleId === 'SYN-003-unknown-port')).toHaveLength(0);
    expect(wiredReport.verdict).not.toBe('NON_COMPLIANT');
    expect(wiredReport.coverage.failed).toBe(0);
  });

  it('EBL-Nachrüstung (ebl-retrofit) besteht verifyPlan ohne Verstöße und lädt über applyTemplate sauber', () => {
    const eblNode = TEMPLATE_EBL_RETROFIT.nodes.find((node) => node.type === 'electroblock');
    expect(eblNode).toBeDefined();
    expect(eblNode?.id).toBe('ebl-block');
    const eblData = eblNode?.data as {
      label?: string;
      eblModel?: string;
      manufacturer?: string;
      model?: string;
      hasInternalTrennrelais?: boolean;
      trennrelaisMode?: string;
      hasInternalShunt?: boolean;
      shuntRouting?: string;
    };
    expect(eblData.label).toContain('EBL');
    expect(eblData.eblModel).toBe('schaudt-ebl-99');
    expect(eblData.manufacturer).toBe('Schaudt / Lippert');
    expect(eblData.model).toBe('EBL 99');
    expect(eblData.hasInternalTrennrelais).toBe(true);
    expect(eblData.trennrelaisMode).toBe('disabled');
    expect(eblData.hasInternalShunt).toBe(true);
    expect(eblData.shuntRouting).toBe('external');

    const rawReport = verifyPlan({
      nodes: TEMPLATE_EBL_RETROFIT.nodes,
      edges: TEMPLATE_EBL_RETROFIT.edges,
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    });
    expect(
      rawReport.events.filter((event) => event.kind === 'VIOLATION'),
      'ebl-retrofit raw VDE violations'
    ).toHaveLength(0);
    expect(rawReport.verdict).not.toBe('NON_COMPLIANT');
    expect(rawReport.coverage.failed).toBe(0);

    usePlannerStore.getState().clearPlan();
    expect(usePlannerStore.getState().applyTemplate('ebl-retrofit')).toBe(true);
    const state = usePlannerStore.getState();
    expect(state.autoWireReport?.questions ?? []).toHaveLength(0);

    const wiredReport = verifyPlan({
      nodes: state.nodes,
      edges: state.edges,
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    });
    expect(
      wiredReport.events.filter((event) => event.kind === 'VIOLATION'),
      'ebl-retrofit wired VDE violations'
    ).toHaveLength(0);
    expect(wiredReport.verdict).not.toBe('NON_COMPLIANT');
    expect(wiredReport.coverage.failed).toBe(0);
  });

  it('alle eingebauten Vorlagen tragen explizite Busbar- und Shunt-Ratings und erzeugen keine AMP-010/AMP-011-Lücken', () => {
    for (const template of PLANNER_TEMPLATES) {
      const plan = TEMPLATES_DICT[template.id]!;
      for (const node of plan.nodes) {
        if (node.type === 'busbar' || node.type === 'shunt') {
          const rating = (node.data as { rating?: unknown }).rating;
          expect(
            typeof rating === 'number' && rating > 0,
            `${template.id}/${node.id} fehlt explizites rating`
          ).toBe(true);
        }
      }
      const report = verifyPlan({
        nodes: plan.nodes,
        edges: plan.edges,
        options: { profile: 'PRACTICE', context: 'VEHICLE' },
      });
      const ampBusbarShunt = report.events.filter(
        (ev) => ev.ruleId === 'AMP-010-busbar-ampacity' || ev.ruleId === 'AMP-011-shunt-ampacity'
      );
      expect(ampBusbarShunt, `${template.id} AMP-010/011 Befunde`).toEqual([]);
    }
  });

  it('alle Knoten mit presetId in eingebauten Vorlagen entsprechen ihrem Hardware-Preset ohne Drift', () => {
    let checkedPresetNodes = 0;
    for (const [templateId, template] of Object.entries(TEMPLATES_DICT)) {
      for (const node of template.nodes) {
        const presetId = (node.data as { presetId?: unknown } | undefined)?.presetId;
        if (typeof presetId !== 'string' || presetId.trim() === '') continue;
        checkedPresetNodes += 1;
        const comparison = compareNodeToPreset(node);
        expect(
          comparison.preset,
          `${templateId}/${node.id}: unbekanntes Preset "${presetId}"`
        ).not.toBeNull();
        expect(
          comparison.isModified,
          `${templateId}/${node.id} (${presetId}) weicht vom Preset ab: ${JSON.stringify(comparison.changedFields)}`
        ).toBe(false);
      }
    }
    expect(checkedPresetNodes).toBeGreaterThan(0);
  });

  it('alle 9 eingebauten Vorlagen haben nach AutoWire und AutoFix keine VDR-001/VDR-002-Verstöße bei 70 °C Vollkreisprüfung', () => {
    const templateIds = Object.keys(TEMPLATES_DICT);
    expect(templateIds.length).toBeGreaterThanOrEqual(9);
    for (const [templateId, template] of Object.entries(TEMPLATES_DICT)) {
      const wired = performAutoWiring(template.nodes, template.edges);
      expect(wired, `${templateId}: performAutoWiring darf nicht null sein`).not.toBeNull();
      if (!wired) continue;
      const afterWire = verifyPlan({
        nodes: template.nodes,
        edges: wired.edges,
        options: { profile: 'PRACTICE', context: 'VEHICLE' },
      });
      const vdrAfterWire = afterWire.events.filter(
        (ev) =>
          ev.kind === 'VIOLATION' &&
          (ev.ruleId === 'VDR-001-voltage-drop-edge' || ev.ruleId === 'VDR-002-voltage-drop-path')
      );
      expect(vdrAfterWire, `${templateId}: VDR-Verstöße nach AutoWire`).toEqual([]);

      const autoFix = computeAutoFixPlan(template.nodes, wired.edges, {
        profile: 'PRACTICE',
        context: 'VEHICLE',
      });
      const vdrAfterFix = autoFix.simulatedReport.events.filter(
        (ev) =>
          ev.kind === 'VIOLATION' &&
          (ev.ruleId === 'VDR-001-voltage-drop-edge' || ev.ruleId === 'VDR-002-voltage-drop-path')
      );
      expect(vdrAfterFix, `${templateId}: VDR-Verstöße nach AutoFix`).toEqual([]);
    }
  });

  it('realistischer 200-Ah-LiFePO4-Campervan-Ausbau besteht verifyPlan nach AutoWire und AutoFix ohne kritische Befunde oder VDR-Verstöße', () => {
    // 200 Ah LiFePO4 + Starterbatterie, Haupt-Sicherung, Plus-/Minus-Sammelschiene,
    // SmartShunt, ATO-Sicherungsverteiler, 30-A-Ladebooster, MPPT + 200-W-Solar,
    // 230-V-Ladegerät und typische Verbraucher (Kühlbox, Licht, Standheizung).
    const nodes = [
      {
        id: 'bat-house',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: {
          label: 'Aufbaubatterie 200 Ah LiFePO4',
          role: 'house',
          capacity: 200,
          chemistry: 'LiFePO4',
          nominalVoltage: 12.8,
          internalResistance: 5,
        },
      },
      {
        id: 'bat-starter',
        type: 'battery',
        position: { x: 0, y: 360 },
        data: {
          label: 'Starterbatterie',
          role: 'starter',
          capacity: 95,
          chemistry: 'AGM',
          nominalVoltage: 12.6,
          internalResistance: 15,
        },
      },
      {
        id: 'bus-plus',
        type: 'busbar',
        position: { x: 220, y: 0 },
        data: { label: 'Plus-Sammelschiene', role: 'plus', rating: 250 },
      },
      {
        id: 'shunt',
        type: 'shunt',
        position: { x: 140, y: 160 },
        data: { label: 'SmartShunt 500 A', rating: 500 },
      },
      {
        id: 'bus-minus',
        type: 'busbar',
        position: { x: 260, y: 160 },
        data: { label: 'Minus-Sammelschiene', role: 'minus', rating: 250 },
      },
      {
        id: 'gnd',
        type: 'ground',
        position: { x: 260, y: 280 },
        data: { label: 'Fahrzeugmasse' },
      },
      {
        id: 'fusebox',
        type: 'fuseBox',
        position: { x: 400, y: 0 },
        data: { label: 'ATO-Sicherungsverteiler', rating: 100 },
      },
      {
        id: 'dcdc',
        type: 'dcdcCharger',
        position: { x: 180, y: 360 },
        data: { label: 'Ladebooster 30 A', amps: 30, outputVoltageV: 12.8 },
      },
      {
        id: 'pv',
        type: 'solar',
        position: { x: 440, y: 340 },
        data: { label: '200 W Solarmodul', watts: 200, vmp: 19.4, voc: 23.2, isc: 11.2 },
      },
      {
        id: 'mppt',
        type: 'mpptController',
        position: { x: 440, y: 200 },
        data: { label: 'MPPT 75/15', amps: 15, maxPvVoltage: 75, maxPvIsc: 15 },
      },
      {
        id: 'fridge',
        type: 'consumer',
        position: { x: 560, y: -60 },
        data: { label: 'Kompressor-Kühlbox', watts: 60, hours: 10 },
      },
      {
        id: 'lights',
        type: 'consumer',
        position: { x: 560, y: 20 },
        data: { label: 'LED-Beleuchtung', watts: 24, hours: 5 },
      },
      {
        id: 'heater',
        type: 'consumer',
        position: { x: 560, y: 100 },
        data: { label: 'Diesel-Standheizung', watts: 40, hours: 6 },
      },
    ];

    const wired = performAutoWiring(nodes, []);
    expect(wired).not.toBeNull();
    if (!wired) return;
    const afterWire = verifyPlan({
      nodes: wired.nodes,
      edges: wired.edges,
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    });
    expect(
      afterWire.events.filter(
        (ev) =>
          ev.kind === 'VIOLATION' &&
          (ev.ruleId === 'VDR-001-voltage-drop-edge' || ev.ruleId === 'VDR-002-voltage-drop-path')
      )
    ).toEqual([]);

    const autoFix = computeAutoFixPlan(wired.nodes, wired.edges, {
      profile: 'PRACTICE',
      context: 'VEHICLE',
    });
    expect(
      autoFix.simulatedReport.events.filter(
        (ev) =>
          ev.kind === 'VIOLATION' &&
          (ev.severity === 'CRITICAL_SAFETY' ||
            ev.ruleId === 'VDR-001-voltage-drop-edge' ||
            ev.ruleId === 'VDR-002-voltage-drop-path')
      )
    ).toEqual([]);
  });

  it('AutoWire stempelt katalogkonforme fuseType-Werte auf frischer 200-Ah-LiFePO4-, 24-V- und 48-V-Anlage ohne AMP-004-Verstöße', () => {
    // 1. Frisches 12-V-200-Ah-LiFePO4-Setup ohne bestehende Kanten
    const fresh12vNodes = [
      {
        id: 'battery-1',
        type: 'battery',
        position: { x: 0, y: 0 },
        data: { label: 'Aufbaubatterie 200Ah', capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 12.8 },
      },
      {
        id: 'inverter-1',
        type: 'inverter',
        position: { x: 400, y: 0 },
        data: { label: 'Wechselrichter 1200W', watts: 1200 },
      },
      {
        id: 'cons-fridge',
        type: 'consumer',
        position: { x: 400, y: 200 },
        data: { label: 'Kühlbox', watts: 60, hours: 8 },
      },
      {
        id: 'cons-light',
        type: 'consumer',
        position: { x: 400, y: 360 },
        data: { label: 'LED-Licht', watts: 24, hours: 4 },
      },
    ];
    const wired12v = performAutoWiring(fresh12vNodes, []);
    expect(wired12v).not.toBeNull();
    const dcFused12v = wired12v!.edges.filter(
      (e) => e.data?.edgeDomain === 'DC_12V' && typeof e.data.fuseSize === 'number' && e.data.fuseSize > 0
    );
    expect(dcFused12v.length).toBeGreaterThan(0);
    for (const edge of dcFused12v) {
      expect(isFuseType(edge.data?.fuseType), `12V ${edge.id} fuseType`).toBe(true);
      expect(isFuseTypeRatedForVoltage(edge.data?.fuseType, 12.8), `12V ${edge.id} voltage`).toBe(true);
      expect(
        isFuseTypeRatedForCurrent(edge.data?.fuseType, edge.data!.fuseSize as number),
        `12V ${edge.id} current`
      ).toBe(true);
    }
    const report12v = verifyPlan({
      nodes: wired12v!.nodes,
      edges: wired12v!.edges,
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    });
    expect(
      report12v.events.filter((ev) => ev.ruleId === 'AMP-004-breaking-capacity' && ev.kind === 'VIOLATION')
    ).toEqual([]);

    // 2. autark-24v nach AutoWire (frisch verdrahtet aus den Vorlagen-Knoten)
    const wired24v = performAutoWiring(TEMPLATE_AUTARK_24V.nodes, []);
    expect(wired24v).not.toBeNull();
    const dcFused24v = wired24v!.edges.filter(
      (e) => e.data?.edgeDomain === 'DC_12V' && typeof e.data.fuseSize === 'number' && e.data.fuseSize > 0
    );
    expect(dcFused24v.length).toBeGreaterThan(0);
    for (const edge of dcFused24v) {
      expect(isFuseType(edge.data?.fuseType), `24V ${edge.id} fuseType`).toBe(true);
      expect(isFuseTypeRatedForVoltage(edge.data?.fuseType, 25.6), `24V ${edge.id} voltage`).toBe(true);
      expect(
        isFuseTypeRatedForCurrent(edge.data?.fuseType, edge.data!.fuseSize as number),
        `24V ${edge.id} current`
      ).toBe(true);
    }
    const report24v = verifyPlan({
      nodes: wired24v!.nodes,
      edges: wired24v!.edges,
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    });
    expect(
      report24v.events.filter((ev) => ev.ruleId === 'AMP-004-breaking-capacity' && ev.kind === 'VIOLATION')
    ).toEqual([]);

    // 3. autark-48v nach AutoWire: >= 30 A auf 48 V erhält mrbf/classT, < 30 A bleibt ehrlich ungesetzt (nie 32-V-Kfz)
    const wired48v = performAutoWiring(TEMPLATE_AUTARK_48V.nodes, []);
    expect(wired48v).not.toBeNull();
    const dcFused48v = wired48v!.edges.filter(
      (e) => e.data?.edgeDomain === 'DC_12V' && typeof e.data.fuseSize === 'number' && e.data.fuseSize > 0
    );
    expect(dcFused48v.length).toBeGreaterThan(0);
    let stamped48vHighCurrent = 0;
    let unset48vLowCurrent = 0;
    for (const edge of dcFused48v) {
      const fuseSize = edge.data!.fuseSize as number;
      const fuseType = edge.data?.fuseType;
      // Prüfe nur 48-V-Insel-Kanten (nicht 12-V-Starter-Eingang, falls vorhanden)
      const isStarterSide = edge.source === 'starter-1' || edge.target === 'starter-1';
      if (isStarterSide) continue;
      if (fuseSize >= 30) {
        expect(['mrbf', 'classT']).toContain(fuseType);
        expect(isFuseTypeRatedForCurrent(fuseType, fuseSize), `48V ${edge.id} current`).toBe(true);
        stamped48vHighCurrent += 1;
      } else {
        expect(fuseType, `48V <30A ${edge.id} darf keine 32-V-Bauform erhalten`).toBeUndefined();
        unset48vLowCurrent += 1;
      }
    }
    expect(stamped48vHighCurrent).toBeGreaterThan(0);
    expect(unset48vLowCurrent).toBeGreaterThan(0);
    const report48v = verifyPlan({
      nodes: wired48v!.nodes,
      edges: wired48v!.edges,
      options: { profile: 'PRACTICE', context: 'VEHICLE' },
    });
    expect(
      report48v.events.filter((ev) => ev.ruleId === 'AMP-004-breaking-capacity' && ev.kind === 'VIOLATION')
    ).toEqual([]);
  });

  it('alle 9 kanonischen Vorlagen routen ohne Invarianten-Verstöße (I1–I7) und ohne Hindernis-Fallbacks', () => {
    const canonicalTemplateIds = [
      'minimalist',
      'allrounder',
      'autark',
      'kastenwagen',
      'autark-24v',
      'autark-48v',
      'nvs-230v',
      'ebl-retrofit',
      'powerstation-hybrid',
    ] as const;
    const invariantIds: readonly InvariantId[] = ['I1', 'I2', 'I3', 'I4', 'I5', 'I6', 'I7'];

    for (const templateId of canonicalTemplateIds) {
      const template = TEMPLATES_DICT[templateId];
      expect(template, `Vorlage fehlt: ${templateId}`).toBeDefined();
      if (!template) continue;

      const routes = routeAllCables(template.nodes, template.edges);
      const obstacleMap = nodeObstacleMap(template.nodes);
      const rects: NodeRect[] = [...obstacleMap.entries()].map(([id, rect]) => ({ id, ...rect }));

      const routed: RoutedEdge[] = [];
      const missingEdgeIds: string[] = [];
      const fallbackEdgeIds: string[] = [];

      for (const edge of template.edges) {
        const result = routes.get(edge.id);
        if (!result) {
          missingEdgeIds.push(edge.id);
          continue;
        }
        if (result.fallbackHitsObstacles) {
          fallbackEdgeIds.push(edge.id);
        }
        routed.push({
          id: edge.id,
          source: edge.source,
          target: edge.target,
          waypoints: result.waypoints,
        });
      }

      expect(missingEdgeIds, `${templateId}: fehlende Routen`).toEqual([]);
      expect(fallbackEdgeIds, `${templateId}: Hindernis-Fallbacks`).toEqual([]);

      const report = checkInvariants(routed, rects);
      for (const invariantId of invariantIds) {
        expect(
          report[invariantId],
          `${templateId}: ${invariantId}-Verstöße: ${report[invariantId].map((v) => `${v.edgeId} (${v.detail})`).join('; ')}`
        ).toEqual([]);
      }
    }
  });
});
