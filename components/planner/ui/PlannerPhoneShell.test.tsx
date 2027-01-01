import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';
import {
  PLANNER_DISABLED_COPY,
  resolvePlannerDisabledReasons,
  type PlannerBusyState,
  type PlannerDisabledReasons,
} from '../../../store/plannerCapabilities';

/**
 * Handy-Hülle — Vertrag aus Spezifikation §5–§8.
 *
 * Geprüft wird, was der Auftrag verlangt und was in einer Unit-Suite prüfbar
 * ist: vier Ansichten, genau eine Meldung, ein Meldungsplatz, die Fußleiste
 * als einziger Wechsel, „Mehr“ als einzige Stelle für Aktionen. Geometrie und
 * Sichtbarkeit bei echten Viewports sind Aufgabe der E2E-Suite
 * (`tests/e2e/mobile-views.spec.ts`).
 */

const planState = vi.hoisted(() => ({
  nodes: [] as Array<{ id: string; type?: string; data?: Record<string, unknown> }>,
  edges: [] as Array<{ id: string }>,
  waterNodes: [] as Array<{ id: string; type?: string; data?: Record<string, unknown> }>,
  waterEdges: [] as Array<{ id: string }>,
  viewMode: 'electric' as 'electric' | 'water',
  planView: 'detail' as 'detail' | 'single-line' | 'circuits',
  selectedNodes: [] as Array<{ id: string }>,
  selectedEdges: [] as Array<{ id: string }>,
  plannerMessage: null as null | { type: 'success' | 'error' | 'info'; message: string },
  plannerErrors: [] as Array<{ severity: string }>,
  lockedMutationErrors: [] as string[],
  waterWarning: null as string | null,
  routingStatus: null,
  edgesWithRouting: [] as Array<{ id: string }>,
  autoWireReport: null,
  detailLevel: 'detail' as 'detail' | 'overview',
  season: 'summer' as 'summer' | 'winter',
  focusMode: false,
  plannerMode: 'planung' as 'planung' | 'physisch' | 'pruefung',
  trunkMode: false,
  backboneGrouping: true,
  activeDomains: ['DC_12V', 'AC_230V', 'Solar'] as string[],
  canUndo: false,
  canRedo: false,
  readOnlyShare: false,
  electricalRevision: 1,
}));

const spies = vi.hoisted(() => ({
  setPlannerMessage: vi.fn(),
  applyAutoFixPlan: vi.fn(() => 0),
  setSelectedNodes: vi.fn(),
  setSelectedEdges: vi.fn(),
  focusElement: vi.fn(),
  toggleDomain: vi.fn(),
  setDetailLevel: vi.fn(),
  setSeason: vi.fn(),
  setFocusMode: vi.fn(),
  setViewMode: vi.fn(),
  clearPlan: vi.fn(),
  undo: vi.fn(),
  redo: vi.fn(),
}));

vi.mock('../../../store/usePlannerStore', () => {
  const state = () => ({
    ...planState,
    ...spies,
    setPlannerMode: vi.fn(),
    setTrunkMode: vi.fn(),
    setBackboneGrouping: vi.fn(),
  });
  return {
    usePlannerStore: Object.assign(
      vi.fn((selector: (value: ReturnType<typeof state>) => unknown) => selector(state())),
      { getState: state }
    ),
  };
});

vi.mock('../../../lib/store', () => ({
  useAppStore: Object.assign(
    vi.fn((selector: (value: { hasOnboarded: boolean; setHasOnboarded: () => void }) => unknown) =>
      selector({ hasOnboarded: true, setHasOnboarded: vi.fn() })
    ),
    { getState: () => ({ setHasOnboarded: vi.fn() }) }
  ),
}));

// Prüf-Engine: Die Suite interessiert der AUFBAU der Ansicht, nicht die Zahl
// der Befunde. Ein Befund genügt, um Liste und „Im Schaltplan zeigen“ zu prüfen.
const warning = vi.hoisted(() => ({
  id: 'w1',
  category: 'safety',
  type: 'critical',
  title: 'Sicherung zu klein',
  message: 'Der Nennstrom liegt über der Sicherung.',
  remedy: 'Größere Sicherung einsetzen.',
  focusId: 'battery-1',
  focusType: 'node',
}));
const liveWarnings = vi.hoisted(() => ({
  current: [warning] as Array<Record<string, unknown>>,
}));
vi.mock('../hooks/useLiveValidation', () => ({
  useLiveValidation: () => liveWarnings.current,
  useVerificationReport: () => ({ verdict: 'ok', coverage: [], findings: [] }),
}));
vi.mock('../utils/verificationWarnings', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/verificationWarnings')>();
  return {
    ...actual,
    // `tone` ist 'ok' | 'warn' | 'bad' (`verificationWarnings.ts`). Der Mock stand
    // auf 'good' — das fiel nicht auf, solange die Hülle kein Siegel rendert.
    verificationSummary: () => ({
      label: 'Alles geprüft',
      headline: 'Alle geprüften Regeln sind erfüllt.',
      tone: 'ok',
      passed: 28,
      failed: 0,
      unprovable: 0,
      exercised: 28,
      notApplicable: 11,
      decisionRatio: 0.89,
      passes: [],
      notAppliedRules: [],
      limitations: [],
      certificateHash: 'cert-mock',
      planFingerprintHash: 'plan-mock',
      engineVersion: '1.0.0',
    }),
  };
});
vi.mock('../utils/verificationActions', () => ({
  nextStepSummary: () => 'Als Nächstes: Verbraucher ergänzen.',
}));

// Aktionen der Hülle: dieselben testids, hier als Stubs mit Zähler.
const actionSpies = vi.hoisted(() => ({
  busy: null as PlannerBusyState,
  disabledReasons: undefined as PlannerDisabledReasons | undefined,
  runAutoWire: vi.fn(),
  runLayoutV2: vi.fn().mockResolvedValue({ applied: true }),
  runOptimizeRouting: vi.fn(),
  exportDisabled: false,
  autoWireDisabled: false,
  exportMenuDisabled: undefined as boolean | undefined,
  autoWireMenuDisabled: undefined as boolean | undefined,
  layoutMenuDisabled: undefined as boolean | undefined,
  optimizeRoutingMenuDisabled: undefined as boolean | undefined,
  layoutDisabled: false,
  optimizeRoutingDisabled: false,
  runCheck: vi.fn(),
  runGridLayout: vi.fn(),
  copySelected: vi.fn(),
  pasteClipboard: vi.fn(),
  duplicateSelected: vi.fn(),
  copyDisabled: false,
  pasteDisabled: false,
  duplicateDisabled: false,
  openBom: vi.fn(),
  toggleKabelplan: vi.fn(),
  kabelplanDisabled: false,
  exportImage: vi.fn().mockResolvedValue(undefined),
  exportSvg: vi.fn().mockResolvedValue(undefined),
  exportPinterest: vi.fn().mockResolvedValue(undefined),
  sharePlan: vi.fn().mockResolvedValue(undefined),
  saveProject: vi.fn(),
  openProject: vi.fn().mockResolvedValue(undefined),
  openShortcuts: vi.fn(),
  loadTemplate: vi.fn(),
  openEblWizard: vi.fn(),
}));
vi.mock('../hooks/usePlannerActions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../hooks/usePlannerActions')>();
  return {
    ...actual,
    usePlannerActions: () => ({
      menus: { datei: [], bearbeiten: [], ansicht: [], werkzeuge: [], planung: [], hilfe: [] },
      overflow: [],
      ...actionSpies,
      openWarnings: actionSpies.runCheck,
      openCatalog: vi.fn(),
      requestReset: vi.fn(),
    }),
  };
});

vi.mock('./SaveIndicator', () => ({ SaveIndicator: () => <span data-testid="save-indicator" /> }));

import {
  PlannerPhoneHeader,
  PlannerPhoneLayer,
  PlannerPhoneMessageBar,
  PlannerPhoneNav,
} from './PlannerPhoneShell';
import { PHONE_CHROME_QUERY, PHONE_VIEW_TESTIDS } from './PlannerPhoneShell';
import { PHONE_CHROME_QUERY as QUERY_FROM_BREAKPOINTS } from './breakpoints';
import { clearCableRoutes, publishCableRouteFinalValidation } from '../../edges/utils/cableRouteStore';
import { validateFinalRouting } from '../../../lib/routing/finalValidation';

describe('PlannerPhoneShell — Handy-Hülle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    liveWarnings.current = [warning];
    planState.nodes = [];
    planState.edges = [];
    planState.waterNodes = [];
    planState.waterEdges = [];
    planState.viewMode = 'electric';
    planState.planView = 'detail';
    planState.selectedNodes = [];
    planState.selectedEdges = [];
    planState.plannerMessage = null;
    planState.plannerErrors = [];
    planState.detailLevel = 'detail';
    planState.season = 'summer';
    planState.focusMode = false;
    actionSpies.busy = null;
    actionSpies.disabledReasons = undefined;
    actionSpies.exportDisabled = false;
    actionSpies.autoWireDisabled = false;
    actionSpies.exportMenuDisabled = undefined;
    actionSpies.autoWireMenuDisabled = undefined;
    actionSpies.layoutMenuDisabled = undefined;
    actionSpies.optimizeRoutingMenuDisabled = undefined;
    actionSpies.layoutDisabled = false;
    actionSpies.optimizeRoutingDisabled = false;
    actionSpies.copyDisabled = false;
    actionSpies.pasteDisabled = false;
    actionSpies.duplicateDisabled = false;
  });

  it('nutzt für CSS und JS dieselbe Gerätegrenze', () => {
    expect(PHONE_CHROME_QUERY).toBe(QUERY_FROM_BREAKPOINTS);
    expect(PHONE_CHROME_QUERY).toContain('(max-width: 767px)');
    expect(PHONE_CHROME_QUERY).toContain('(max-height: 500px)');
  });

  it('Kopf: Home-Verweis, Projektname und Speicherzustand — sonst nichts', () => {
    render(<PlannerPhoneHeader projectName="Elektrikplan" />);
    const header = screen.getByTestId('planner-phone-header');
    expect(within(header).getByRole('link', { name: 'Zur Startseite' })).toHaveAttribute('href', '/');
    expect(within(header).getByText('Elektrikplan')).toBeInTheDocument();
    expect(within(header).getByTestId('save-indicator')).toBeInTheDocument();
    // Keine Menü-Auslöser in der Kopfzeile (Spec §5.1).
    expect(within(header).queryByRole('button')).not.toBeInTheDocument();
  });

  it('Fuß: vier Ziele mit den vereinbarten Kennungen und `aria-current`', () => {
    const onSelect = vi.fn();
    render(<PlannerPhoneNav activeView="bauteile" onSelectView={onSelect} />);

    const nav = screen.getByRole('navigation', { name: 'Planerbereiche' });
    expect(nav).toHaveClass('planner-bottom-nav');
    for (const [view, testId] of Object.entries(PHONE_VIEW_TESTIDS)) {
      expect(within(nav).getByTestId(testId)).toBeInTheDocument();
      void view;
    }
    expect(within(nav).getByTestId('nav-tab-bauteile')).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByTestId('nav-tab-mehr')).not.toHaveAttribute('aria-current');

    fireEvent.click(within(nav).getByTestId('nav-tab-pruefung'));
    expect(onSelect).toHaveBeenCalledWith('pruefung');
  });

  it('Fuß: die Zahl kritischer Befunde steht am Prüf-Ziel, nicht nur als Farbe', () => {
    planState.plannerErrors = [{ severity: 'critical' }, { severity: 'critical' }, { severity: 'warning' }];
    render(<PlannerPhoneNav activeView="bauteile" onSelectView={vi.fn()} />);
    const tab = screen.getByTestId('nav-tab-pruefung');
    expect(tab).toHaveAccessibleName('Prüfung, 2 kritisch');
    expect(tab).toHaveTextContent('2');
  });

  it('Fuß: ab zehn Befunden enthält der Name das sichtbare „9+“ und die genaue Zahl (WCAG 2.5.3)', () => {
    planState.plannerErrors = Array.from({ length: 12 }, () => ({ severity: 'critical' }));
    render(<PlannerPhoneNav activeView="bauteile" onSelectView={vi.fn()} />);
    const tab = screen.getByTestId('nav-tab-pruefung');
    expect(tab.textContent).toBe('Prüfung 9+');
    expect(tab).toHaveAccessibleName('Prüfung, 9+ kritisch, genau 12');
  });

  it('Bauteile: leerer Plan zeigt den Einstieg „Fang mit deiner Batterie an“ und Bereichsumschalter', () => {
    render(
      <PlannerPhoneLayer
        view="bauteile"
        onSelectView={vi.fn()}
        onOpenCatalog={vi.fn()}
        onOpenDetail={vi.fn()}
      />
    );
    expect(screen.getByRole('heading', { name: 'Fang mit deiner Batterie an' })).toBeInTheDocument();
    expect(screen.getByTestId('phone-add-battery')).toHaveTextContent('Batterie hinzufügen');

    const switcher = screen.getByTestId('phone-parts-domain-switch');
    expect(within(switcher).getByTestId('phone-parts-viewmode-electric')).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(within(switcher).getByTestId('phone-parts-viewmode-water')).toHaveAttribute(
      'aria-selected',
      'false'
    );
    fireEvent.click(within(switcher).getByTestId('phone-parts-viewmode-water'));
    expect(spies.setViewMode).toHaveBeenCalledWith('water');
  });

  it('Bauteile: leerer Wasserplan zeigt wasser-spezifische Texte statt Batterie-Aufforderung', () => {
    planState.viewMode = 'water';
    render(
      <PlannerPhoneLayer
        view="bauteile"
        onSelectView={vi.fn()}
        onOpenCatalog={vi.fn()}
        onOpenDetail={vi.fn()}
      />
    );
    expect(screen.getByRole('heading', { name: 'Fang mit deinem Frischwassertank an' })).toBeInTheDocument();
    expect(screen.queryByText(/Batterie/)).not.toBeInTheDocument();
    expect(screen.getByTestId('phone-add-battery')).toHaveTextContent('Wasserquelle hinzufügen');

    const switcher = screen.getByTestId('phone-parts-domain-switch');
    expect(within(switcher).getByTestId('phone-parts-viewmode-water')).toHaveAttribute(
      'aria-selected',
      'true'
    );
    fireEvent.click(within(switcher).getByTestId('phone-parts-viewmode-electric'));
    expect(spies.setViewMode).toHaveBeenCalledWith('electric');
  });

  it('Bauteile: Bereichs-Tablist verknüpft tabpanel in leerem und befülltem Zustand und unterstützt Pfeiltasten', () => {
    const { rerender } = render(
      <PlannerPhoneLayer
        view="bauteile"
        onSelectView={vi.fn()}
        onOpenCatalog={vi.fn()}
        onOpenDetail={vi.fn()}
      />
    );

    const electricTab = screen.getByTestId('phone-parts-viewmode-electric');
    const waterTab = screen.getByTestId('phone-parts-viewmode-water');
    const emptyPanel = screen.getByRole('tabpanel');

    expect(electricTab).toHaveAttribute('tabindex', '0');
    expect(waterTab).toHaveAttribute('tabindex', '-1');
    expect(electricTab).toHaveAttribute('aria-controls', emptyPanel.id);
    expect(waterTab).toHaveAttribute('aria-controls', emptyPanel.id);
    expect(emptyPanel).toHaveAttribute('aria-labelledby', electricTab.id);

    electricTab.focus();
    fireEvent.keyDown(electricTab, { key: 'ArrowRight' });
    expect(spies.setViewMode).toHaveBeenLastCalledWith('water');
    expect(waterTab).toHaveFocus();

    fireEvent.keyDown(waterTab, { key: 'Home' });
    expect(spies.setViewMode).toHaveBeenLastCalledWith('electric');
    expect(electricTab).toHaveFocus();

    fireEvent.keyDown(electricTab, { key: 'End' });
    expect(spies.setViewMode).toHaveBeenLastCalledWith('water');
    expect(waterTab).toHaveFocus();

    planState.viewMode = 'water';
    planState.waterNodes = [{ id: 'tank-1', type: 'freshWaterTank', data: { label: 'Frischwassertank' } }];
    rerender(
      <PlannerPhoneLayer
        view="bauteile"
        onSelectView={vi.fn()}
        onOpenCatalog={vi.fn()}
        onOpenDetail={vi.fn()}
      />
    );

    const populatedPanel = screen.getByRole('tabpanel');
    expect(waterTab).toHaveAttribute('tabindex', '0');
    expect(electricTab).toHaveAttribute('tabindex', '-1');
    expect(populatedPanel).toHaveAttribute('aria-labelledby', waterTab.id);
    expect(waterTab).toHaveAttribute('aria-controls', populatedPanel.id);
  });

  it('Bauteile: Zeilen sind die gesetzten Bauteile mit deutschen Typnamen; Antippen setzt die Auswahl und öffnet das Detail', () => {
    planState.nodes = [
      { id: 'solar-1', type: 'solar', data: { label: '200W Solar' } },
      { id: 'battery-1', type: 'battery', data: { label: '12V Batterie' } },
      { id: 'mppt-1', type: 'mpptController', data: { label: 'MPPT Solarregler' } },
      { id: 'b2b-1', type: 'dcdcCharger', data: { label: 'DC-DC Ladebooster' } },
      { id: 'busbar-1', type: 'busbar', data: { label: 'Plus Busbar' } },
      { id: 'fuse-1', type: 'fuse', data: { label: 'Sicherungskasten' } },
      { id: 'inverter-1', type: 'inverter', data: { label: '500W Inverter' } },
      { id: 'consumer-1', type: 'consumer', data: { label: 'Kompressorkühlschrank' } },
    ];
    planState.edges = [{ id: 'e1' }];
    const onOpenDetail = vi.fn();
    render(
      <PlannerPhoneLayer
        view="bauteile"
        onSelectView={vi.fn()}
        onOpenCatalog={vi.fn()}
        onOpenDetail={onOpenDetail}
      />
    );

    const list = screen.getByTestId('phone-parts-list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(8);
    expect(within(list).getByTestId('phone-part-solar-1')).toHaveTextContent('Solarmodul');
    expect(within(list).getByTestId('phone-part-battery-1')).toHaveTextContent('Batterie');
    expect(within(list).getByTestId('phone-part-mppt-1')).toHaveTextContent('Solar-Laderegler (MPPT)');
    expect(within(list).getByTestId('phone-part-b2b-1')).toHaveTextContent('Ladebooster (DC-DC)');
    expect(within(list).getByTestId('phone-part-busbar-1')).toHaveTextContent('Sammelschiene');
    expect(within(list).getByTestId('phone-part-fuse-1')).toHaveTextContent('Sicherungskasten');
    expect(within(list).getByTestId('phone-part-inverter-1')).toHaveTextContent('Wechselrichter');
    expect(within(list).getByTestId('phone-part-consumer-1')).toHaveTextContent('DC-Gerät');

    for (const rawKey of [
      'solar',
      'battery',
      'mpptController',
      'dcdcCharger',
      'busbar',
      'fuse',
      'inverter',
      'consumer',
    ]) {
      expect(list.textContent).not.toContain(rawKey);
    }

    fireEvent.click(screen.getByTestId('phone-part-battery-1'));

    // EINE Auswahl im Store — die Ansicht führt keine zweite (Spec §6).
    expect(spies.setSelectedNodes).toHaveBeenCalledWith([planState.nodes[1]]);
    expect(spies.setSelectedEdges).toHaveBeenCalledWith([]);
    expect(onOpenDetail).toHaveBeenCalledTimes(1);
  });

  it('Bauteile: im Wasserplan zeigt die Liste die Wasser-Bauteile mit deutschen Typnamen', () => {
    planState.viewMode = 'water';
    planState.nodes = [{ id: 'battery-1', type: 'battery', data: { label: '12V Batterie' } }];
    planState.waterNodes = [{ id: 'tank-1', type: 'freshWaterTank', data: { label: 'Haupttank 100L' } }];
    render(
      <PlannerPhoneLayer
        view="bauteile"
        onSelectView={vi.fn()}
        onOpenCatalog={vi.fn()}
        onOpenDetail={vi.fn()}
      />
    );
    const list = screen.getByTestId('phone-parts-list');
    expect(within(list).getByTestId('phone-part-tank-1')).toHaveTextContent('Frischwassertank');
    expect(list.textContent).not.toContain('freshWaterTank');
    expect(screen.queryByTestId('phone-part-battery-1')).not.toBeInTheDocument();
    expect(list.className).toContain('pb-6');
    expect(list.className).toContain('scroll-pb-6');
    expect(screen.getByTestId('phone-selection-hint')).toBeInTheDocument();
  });

  it('Prüfung: zeigt Befunde und springt über „Im Schaltplan zeigen“ zur Fläche', () => {
    const onSelectView = vi.fn();
    render(
      <PlannerPhoneLayer
        view="pruefung"
        onSelectView={onSelectView}
        onOpenCatalog={vi.fn()}
        onOpenDetail={vi.fn()}
      />
    );

    expect(screen.getByTestId('phone-check-list')).toBeInTheDocument();
    expect(screen.getByText('Sicherung zu klein')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Im Schaltplan zeigen' }));
    // Derselbe Weg wie am Desktop: Store-Auswahl fokussieren, dann Ansicht wechseln.
    expect(spies.focusElement).toHaveBeenCalledWith('battery-1', 'node');
    expect(onSelectView).toHaveBeenCalledWith('schaltplan');
  });

  it('Prüfung: bietet im Elektrikmodus den aufklappbaren Energiebilanz-Einstieg (FloatingMetricsCard)', () => {
    planState.nodes = [
      { id: 'b1', type: 'battery', data: { capacity: 100, chemistry: 'LiFePO4' } },
      { id: 'c1', type: 'consumer', data: { label: 'Kühlbox', watts: 45, hours: 10 } },
    ];
    render(
      <PlannerPhoneLayer
        view="pruefung"
        onSelectView={vi.fn()}
        onOpenCatalog={vi.fn()}
        onOpenDetail={vi.fn()}
      />
    );

    const card = screen.getByTestId('phone-floating-metrics-card');
    expect(card).not.toHaveClass('hidden');
    const toggle = within(card).getByRole('button', { name: /Energiebilanz/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(within(card).getByTestId('eb-five-day-soc')).toBeInTheDocument();
  });

  it('Prüfung: rendert die Kabeltrassen-Überschrift ohne Ebenensprung als h3 unter h2', () => {
    const report = validateFinalRouting(
      [
        {
          id: 'e1',
          source: 'a',
          target: 'b',
          waypoints: [
            { x: 0, y: 70 },
            { x: 300, y: 70 },
          ],
        },
      ],
      [
        { id: 'a', x: 0, y: 0, width: 100, height: 100 },
        { id: 'b', x: 200, y: 0, width: 100, height: 100 },
      ]
    );
    publishCableRouteFinalValidation(report);
    let unmount: (() => void) | undefined;
    try {
      ({ unmount } = render(
        <PlannerPhoneLayer
          view="pruefung"
          onSelectView={vi.fn()}
          onOpenCatalog={vi.fn()}
          onOpenDetail={vi.fn()}
        />
      ));

      expect(screen.getByRole('heading', { level: 2, name: 'Prüfung' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { level: 3, name: 'Kabeltrassen' })).toBeInTheDocument();
      expect(screen.queryByRole('heading', { level: 4 })).not.toBeInTheDocument();
    } finally {
      unmount?.();
      clearCableRoutes();
    }
  });

  it('Prüfung: zeigt im Elektrikmodus Verdikt, nächsten Schritt und Prüfsiegel und blendet sie im Wassermodus zugunsten von Wasser-Hinweisen aus', () => {
    const { rerender } = render(
      <PlannerPhoneLayer
        view="pruefung"
        onSelectView={vi.fn()}
        onOpenCatalog={vi.fn()}
        onOpenDetail={vi.fn()}
      />
    );

    expect(screen.getByTestId('phone-check-verdict')).toHaveTextContent('Alles geprüft');
    expect(screen.getByText('Als Nächstes: Verbraucher ergänzen.')).toBeInTheDocument();
    const sealToggle = screen.getByTestId('verification-seal-toggle');
    expect(sealToggle).toBeInTheDocument();
    expect(screen.queryByTestId('phone-check-water-note')).not.toBeInTheDocument();

    // Siegel-Popover im Elektrikmodus öffnen und anschließend in den Wassermodus wechseln:
    // Das Siegel und sein offenes Popover müssen ausgehängt werden.
    fireEvent.click(sealToggle);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    planState.viewMode = 'water';
    planState.waterWarning = 'Rückschlagventil nach der Druckpumpe fehlt.';
    rerender(
      <PlannerPhoneLayer
        view="pruefung"
        onSelectView={vi.fn()}
        onOpenCatalog={vi.fn()}
        onOpenDetail={vi.fn()}
      />
    );

    expect(screen.queryByTestId('phone-check-verdict')).not.toBeInTheDocument();
    expect(screen.queryByText('Als Nächstes: Verbraucher ergänzen.')).not.toBeInTheDocument();
    expect(screen.queryByTestId('verification-seal-toggle')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('phone-check-water-note')).toHaveTextContent(
      'Im Wasserplan gibt es kein elektrisches Prüfsiegel'
    );
    expect(screen.getByTestId('phone-check-list')).toHaveTextContent(
      'Rückschlagventil nach der Druckpumpe fehlt.'
    );
    expect(
      screen.getByText(
        'Wasserplan: Es gelten die Wasser-Hinweise; die elektrische Trassenprüfung läuft hier nicht.'
      )
    ).toBeInTheDocument();
  });

  it('Prüfung: leerer Wasserplan zeigt „Keine offenen Befunde.“ ohne elektrisches Verdikt', () => {
    planState.viewMode = 'water';
    planState.waterNodes = [];
    planState.waterEdges = [];
    planState.waterWarning = null;

    render(
      <PlannerPhoneLayer
        view="pruefung"
        onSelectView={vi.fn()}
        onOpenCatalog={vi.fn()}
        onOpenDetail={vi.fn()}
      />
    );

    expect(screen.getByText('Keine offenen Befunde.')).toBeInTheDocument();
    expect(screen.getByTestId('phone-check-water-note')).toBeInTheDocument();
    expect(screen.queryByTestId('phone-check-verdict')).not.toBeInTheDocument();
    expect(screen.queryByText('Als Nächstes: Verbraucher ergänzen.')).not.toBeInTheDocument();
    expect(screen.queryByTestId('verification-seal-toggle')).not.toBeInTheDocument();
  });

  it('Mehr: jede Aktion genau einmal, mit den Kennungen des Desktops inklusive SVG-Export, Teilen und Zwischenablage', () => {
    actionSpies.copyDisabled = false;
    actionSpies.pasteDisabled = true;
    actionSpies.duplicateDisabled = false;
    render(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );

    const expected = [
      'phone-energy-balance',
      'action-copy',
      'action-paste',
      'action-duplicate',
      'action-autowire',
      'action-layout-v2-menu',
      'action-optimize-routing',
      'action-check',
      'action-layout',
      'action-bom',
      'action-export-image',
      'action-export-svg',
      'action-export-pinterest',
      'action-share-plan',
      'action-project-save',
      'action-project-open',
    ];
    for (const testId of expected) {
      expect(screen.getAllByTestId(testId)).toHaveLength(1);
    }

    expect(screen.getByTestId('action-copy')).not.toBeDisabled();
    expect(screen.getByTestId('action-paste')).toBeDisabled();
    expect(screen.getByTestId('action-duplicate')).not.toBeDisabled();

    fireEvent.click(screen.getByTestId('action-copy'));
    expect(actionSpies.copySelected).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('action-duplicate'));
    expect(actionSpies.duplicateSelected).toHaveBeenCalledTimes(1);

    const svgRow = screen.getByTestId('action-export-svg');
    expect(svgRow).toHaveTextContent('Plan als Vektorgrafik exportieren (SVG)');
    fireEvent.click(svgRow);
    expect(actionSpies.exportSvg).toHaveBeenCalledTimes(1);

    const pinterestRow = screen.getByTestId('action-export-pinterest');
    expect(pinterestRow).toHaveTextContent('Pinterest-Pin exportieren (2:3, 1000 × 1500)');
    fireEvent.click(pinterestRow);
    expect(actionSpies.exportPinterest).toHaveBeenCalledTimes(1);

    const shareRow = screen.getByTestId('action-share-plan');
    expect(shareRow).toHaveTextContent('Teilen & Forum-Export…');
    expect(shareRow).toHaveTextContent('Nur-Lese-Link & Forum-Markdown');
    fireEvent.click(shareRow);
    expect(actionSpies.sharePlan).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('action-autowire'));
    expect(actionSpies.runAutoWire).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('action-check'));
    expect(actionSpies.runCheck).toHaveBeenCalledTimes(1);

    // Automatik und Vorlagen stehen vor Bearbeiten, damit zentrale Aktionen
    // (Automatisch verbinden, Vorlagen) auch auf kompakten Viewports direkt im Bild liegen.
    const sections = Array.from(document.querySelectorAll('section[aria-label]')).map((el) =>
      el.getAttribute('aria-label')
    );
    expect(sections.indexOf('Automatik')).toBeGreaterThan(-1);
    expect(sections.indexOf('Vorlagen')).toBeGreaterThan(sections.indexOf('Automatik'));
    expect(sections.indexOf('Bearbeiten')).toBeGreaterThan(sections.indexOf('Vorlagen'));
    expect(sections.indexOf('Ausgabe')).toBeGreaterThan(sections.indexOf('Bearbeiten'));
  });

  it('Mehr: Energiebilanz öffnet das mobile Sheet im Elektrikmodus mit Presets und Reglern', () => {
    planState.nodes = [
      { id: 'b1', type: 'battery', data: { capacity: 100, chemistry: 'LiFePO4' } },
      { id: 's1', type: 'solar', data: { watts: 200, voltage: 20, amps: 10 } },
      { id: 'mppt', type: 'mpptController', data: { amps: 20, efficiency: 98 } },
      { id: 'c1', type: 'consumer', data: { label: 'Kühlbox', watts: 45, hours: 10 } },
    ];
    render(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );

    fireEvent.click(screen.getByTestId('phone-energy-balance'));
    const sheet = screen.getByTestId('phone-energy-balance-sheet');
    expect(sheet).toBeInTheDocument();
    expect(within(sheet).getByTestId('eb-five-day-soc')).toBeInTheDocument();
    expect(within(sheet).getByTestId('eb-month-12')).toBeInTheDocument();
    expect(within(sheet).getByLabelText('Fahrzeit (Ladebooster)')).toBeInTheDocument();

    fireEvent.click(within(sheet).getByTestId('eb-month-12'));
    expect(within(sheet).getByTestId('eb-yield-caption')).toHaveTextContent('0,63 kWh/kWp/Tag');

    // Sichtbarer Accessible Name inkl. Zustand via aria-labelledby + eigener Slider-Name
    const shoreSwitch = within(sheet).getByRole('switch', { name: 'Landstrom Aus' });
    expect(shoreSwitch).toHaveAttribute('aria-labelledby', 'eb-shore-label eb-shore-switch-state');
    expect(shoreSwitch).not.toHaveAttribute('aria-label');
    expect(shoreSwitch).toHaveAttribute('aria-checked', 'false');
    expect(shoreSwitch).toHaveTextContent('Aus');
    const shoreSlider = within(sheet).getByRole('slider', { name: 'Landstrom (h/Tag)' });
    expect(shoreSlider).toBeDisabled();
    fireEvent.click(shoreSwitch);
    expect(shoreSwitch).toHaveAttribute('aria-checked', 'true');
    expect(within(sheet).getByRole('switch', { name: 'Landstrom Aktiv' })).toBe(shoreSwitch);
    expect(shoreSwitch).toHaveTextContent('Aktiv');
    expect(shoreSlider).not.toBeDisabled();

    fireEvent.click(screen.getByTestId('phone-energy-balance-close'));
    expect(screen.queryByTestId('phone-energy-balance-sheet')).not.toBeInTheDocument();
    expect(screen.getByTestId('phone-energy-balance')).toBeInTheDocument();
  });

  it('Mehr: Energiebilanz-Sheet übernimmt den Fokus beim Öffnen, schützt Escape vor Modalen und stellt den Fokus beim Schließen wieder her', () => {
    render(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );

    const trigger = screen.getByTestId('phone-energy-balance');
    trigger.focus();
    fireEvent.click(trigger);

    const sheet = screen.getByTestId('phone-energy-balance-sheet');
    expect(sheet).toHaveAttribute('tabindex', '-1');
    expect(document.activeElement).toBe(sheet);

    const bubbleEscapeSpy = vi.fn();
    const onBubbleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') bubbleEscapeSpy(event.defaultPrevented);
    };
    document.addEventListener('keydown', onBubbleKeyDown);

    try {
      // Ein geöffneter Modal-Dialog über dem Sheet schützt das Sheet vor Escape.
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      document.body.appendChild(modal);
      try {
        fireEvent.keyDown(modal, { key: 'Escape' });
        expect(screen.getByTestId('phone-energy-balance-sheet')).toBeInTheDocument();
        expect(bubbleEscapeSpy).toHaveBeenCalledTimes(1);
        expect(bubbleEscapeSpy).toHaveBeenCalledWith(false);
      } finally {
        modal.remove();
      }

      bubbleEscapeSpy.mockClear();

      // Escape ohne Modal fängt im Capture-Phase-Listener vor Document-Bubble-Handlern ab,
      // schließt das Sheet und stellt den Fokus auf den Auslöser zurück.
      fireEvent.keyDown(sheet, { key: 'Escape' });
      expect(screen.queryByTestId('phone-energy-balance-sheet')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(screen.getByTestId('phone-energy-balance'));
      expect(bubbleEscapeSpy).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('keydown', onBubbleKeyDown);
    }

    // Erneut öffnen und über den Schließen-Knopf schließen -> Fokus kehrt zurück.
    fireEvent.click(screen.getByTestId('phone-energy-balance'));
    expect(document.activeElement).toBe(screen.getByTestId('phone-energy-balance-sheet'));

    const closeBtn = screen.getByTestId('phone-energy-balance-close');
    closeBtn.focus();
    fireEvent.click(closeBtn);
    expect(screen.queryByTestId('phone-energy-balance-sheet')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('phone-energy-balance'));
  });

  it('Mehr: Energiebilanz bleibt im Wassermodus ausgeblendet', () => {
    planState.viewMode = 'water';
    render(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );
    expect(screen.queryByTestId('phone-energy-balance')).not.toBeInTheDocument();
  });

  it('Mehr: nennt die Desktop-Funktionen, die hier fehlen („Am Desktop verfügbar“)', () => {
    render(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );
    const section = screen.getByRole('region', { name: 'Am Desktop verfügbar' });
    expect(section).toHaveTextContent('MiniMap');
    expect(section).toHaveTextContent('Menüleiste');
  });

  it('Meldungsplatz: eine Meldung, Aktionsmeldung vor Einstiegstext (AC-O2)', () => {
    planState.plannerMessage = { type: 'success', message: 'Vorlage geladen und automatisch verbunden.' };
    render(<PlannerPhoneMessageBar entryMessage={{ type: 'info', message: 'Beispielplan geladen.' }} />);

    const slot = screen.getByTestId('planner-message-slot');
    expect(slot).toHaveAttribute('data-empty', 'false');
    expect(slot).toHaveTextContent('Vorlage geladen und automatisch verbunden.');
    expect(slot).not.toHaveTextContent('Beispielplan geladen.');
    expect(screen.getAllByTestId('action-feedback')).toHaveLength(1);
  });

  it('Meldungsplatz: leer heißt Höhe 0 — der Platz bleibt als Live-Region im DOM', () => {
    render(<PlannerPhoneMessageBar entryMessage={null} />);
    const slot = screen.getByTestId('planner-message-slot');
    expect(slot).toHaveAttribute('data-empty', 'true');
    expect(slot).toHaveClass('planner-message-slot--empty');
    expect(slot).toHaveAttribute('role', 'status');
  });

  it('Meldungsplatz: ein offener Dialog gewinnt — die Meldung bleibt gespeichert und es wird kein Body-Observer angehängt', () => {
    planState.plannerMessage = { type: 'error', message: 'Export fehlgeschlagen.' };
    const observeSpy = vi.spyOn(MutationObserver.prototype, 'observe');

    try {
      const { rerender, unmount } = render(
        <>
          <PlannerPhoneMessageBar entryMessage={null} />
          <AccessibleDialog open onClose={vi.fn()} title="Testdialog">
            <p>Dialoginhalt</p>
          </AccessibleDialog>
        </>
      );
      expect(screen.getByTestId('planner-message-slot')).toHaveAttribute('data-empty', 'true');
      expect(observeSpy).not.toHaveBeenCalledWith(document.body, expect.anything());

      rerender(
        <>
          <PlannerPhoneMessageBar entryMessage={null} />
          <AccessibleDialog open={false} onClose={vi.fn()} title="Testdialog">
            <p>Dialoginhalt</p>
          </AccessibleDialog>
        </>
      );
      const slot = screen.getByTestId('planner-message-slot');
      expect(slot).toHaveAttribute('data-empty', 'false');
      expect(slot).toHaveTextContent('Export fehlgeschlagen.');

      unmount();
    } finally {
      observeSpy.mockRestore();
    }
  });

  it('Schreibgeschützte Ansicht: Bauteile blendet Hinzufügen und Batterie hinzufügen aus', () => {
    planState.readOnlyShare = true;
    planState.nodes = [];
    const { rerender } = render(
      <PlannerPhoneLayer
        view="bauteile"
        onSelectView={vi.fn()}
        onOpenCatalog={vi.fn()}
        onOpenDetail={vi.fn()}
      />
    );
    expect(screen.queryByTestId('phone-add-battery')).not.toBeInTheDocument();
    expect(screen.queryByTestId('phone-add')).not.toBeInTheDocument();

    planState.nodes = [{ id: 'battery-1', type: 'battery', data: { label: '12V Batterie' } }];
    rerender(
      <PlannerPhoneLayer
        view="bauteile"
        onSelectView={vi.fn()}
        onOpenCatalog={vi.fn()}
        onOpenDetail={vi.fn()}
      />
    );
    expect(screen.getByTestId('phone-part-battery-1')).toBeInTheDocument();
    expect(screen.queryByTestId('phone-add')).not.toBeInTheDocument();
    planState.readOnlyShare = false;
  });

  it.each(['single-line', 'circuits'] as const)(
    'Bauteile (%s): deaktiviert Hinzufügen-Knöpfe mit deutschem Grund im leeren und befüllten Plan',
    (nonDetailView) => {
      const onOpenCatalog = vi.fn();
      planState.viewMode = 'electric';
      planState.planView = nonDetailView;
      planState.nodes = [];

      const { rerender } = render(
        <PlannerPhoneLayer
          view="bauteile"
          onSelectView={vi.fn()}
          onOpenCatalog={onOpenCatalog}
          onOpenDetail={vi.fn()}
        />
      );

      const addBatteryBtn = screen.getByTestId('phone-add-battery');
      expect(addBatteryBtn).toBeDisabled();
      expect(addBatteryBtn).toHaveAttribute('title', PLANNER_DISABLED_COPY.detailPlanOnlyReason);
      expect(screen.getByText(PLANNER_DISABLED_COPY.detailPlanOnlyReason)).toBeVisible();
      fireEvent.click(addBatteryBtn);
      expect(onOpenCatalog).not.toHaveBeenCalled();

      planState.nodes = [{ id: 'battery-1', type: 'battery', data: { label: '12V Batterie' } }];
      rerender(
        <PlannerPhoneLayer
          view="bauteile"
          onSelectView={vi.fn()}
          onOpenCatalog={onOpenCatalog}
          onOpenDetail={vi.fn()}
        />
      );

      const addBtn = screen.getByTestId('phone-add');
      expect(addBtn).toBeDisabled();
      expect(addBtn).toHaveAttribute('title', PLANNER_DISABLED_COPY.detailPlanOnlyReason);
      expect(screen.getByText(PLANNER_DISABLED_COPY.detailPlanOnlyReason)).toBeVisible();
      fireEvent.click(addBtn);
      expect(onOpenCatalog).not.toHaveBeenCalled();
    }
  );

  it('Bauteile: lässt Hinzufügen-Knöpfe im Elektrik-Detailplan und im Wasserplan aktiv', () => {
    const onOpenCatalog = vi.fn();
    planState.viewMode = 'electric';
    planState.planView = 'detail';
    planState.nodes = [];

    const { rerender } = render(
      <PlannerPhoneLayer
        view="bauteile"
        onSelectView={vi.fn()}
        onOpenCatalog={onOpenCatalog}
        onOpenDetail={vi.fn()}
      />
    );

    const addBatteryBtn = screen.getByTestId('phone-add-battery');
    expect(addBatteryBtn).toBeEnabled();
    expect(addBatteryBtn).not.toHaveAttribute('title');
    expect(screen.queryByText(PLANNER_DISABLED_COPY.detailPlanOnlyReason)).not.toBeInTheDocument();
    fireEvent.click(addBatteryBtn);
    expect(onOpenCatalog).toHaveBeenCalledTimes(1);

    planState.viewMode = 'water';
    planState.planView = 'single-line';
    planState.waterNodes = [{ id: 'tank-1', type: 'water_tank', data: { label: 'Frischwassertank' } }];
    rerender(
      <PlannerPhoneLayer
        view="bauteile"
        onSelectView={vi.fn()}
        onOpenCatalog={onOpenCatalog}
        onOpenDetail={vi.fn()}
      />
    );

    const addWaterBtn = screen.getByTestId('phone-add');
    expect(addWaterBtn).toBeEnabled();
    expect(addWaterBtn).not.toHaveAttribute('title');
    expect(screen.queryByText(PLANNER_DISABLED_COPY.detailPlanOnlyReason)).not.toBeInTheDocument();
    fireEvent.click(addWaterBtn);
    expect(onOpenCatalog).toHaveBeenCalledTimes(2);
  });

  it('Schreibgeschützte Ansicht: Mehr blendet alle Mutationen und Vorlagen aus, lässt Prüfung/Export/Darstellung/Hilfe erreichbar', () => {
    planState.readOnlyShare = true;
    render(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );

    const hiddenTestIds = [
      'action-copy',
      'action-paste',
      'action-duplicate',
      'action-autowire',
      'action-layout-v2-menu',
      'action-optimize-routing',
      'action-layout',
      'action-project-open',
      'action-projects',
      'action-reset',
      'action-template-ebl-wizard',
      'action-template-minimalist',
      'action-template-kastenwagen',
      'action-template-allrounder',
      'action-template-expedition',
      'action-template-wintercamper',
    ];
    for (const testId of hiddenTestIds) {
      expect(screen.queryByTestId(testId)).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('region', { name: 'Vorlagen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Plan' })).not.toBeInTheDocument();

    const visibleTestIds = [
      'action-check',
      'action-bom',
      'action-export-image',
      'action-share-plan',
      'action-project-save',
      'phone-detail-level',
      'action-help',
      'action-shortcuts',
    ];
    for (const testId of visibleTestIds) {
      expect(screen.getByTestId(testId)).toBeInTheDocument();
    }
    expect(screen.getByTestId('phone-onboarding')).toBeDisabled();
    planState.readOnlyShare = false;
  });

  it('Mehr: übernimmt die gemeinsamen Sperrzustände für Export, Auto-Wire, Layout und Kabeloptimierung', () => {
    actionSpies.exportDisabled = true;
    actionSpies.autoWireDisabled = true;
    actionSpies.layoutDisabled = true;
    actionSpies.optimizeRoutingDisabled = true;

    render(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );

    for (const testId of [
      'action-autowire',
      'action-layout-v2-menu',
      'action-optimize-routing',
      'action-layout',
      'action-export-image',
      'action-export-svg',
      'action-export-pinterest',
    ]) {
      expect(screen.getByTestId(testId)).toBeDisabled();
    }
  });

  it('Mehr: bietet Kabelplan unter Ausgabe im Elektrikplan an und deaktiviert ihn im Wasserplan', () => {
    const { rerender } = render(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );

    const ausgabe = screen.getByRole('region', { name: 'Ausgabe' });
    const kabelplanBtn = within(ausgabe).getByTestId('action-kabelplan');
    expect(kabelplanBtn).toHaveTextContent('Kabelplan');
    expect(kabelplanBtn).not.toBeDisabled();
    fireEvent.click(kabelplanBtn);
    expect(actionSpies.toggleKabelplan).toHaveBeenCalledTimes(1);

    planState.viewMode = 'water';
    rerender(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );
    expect(
      within(screen.getByRole('region', { name: 'Ausgabe' })).getByTestId('action-kabelplan')
    ).toBeDisabled();
  });

  it('Mehr: blendet im Wasserplan Energie, Vorlagen und Darstellung aus und zeigt „nur im Elektrikplan“ bei gesperrter Elektrik-Automatik', () => {
    planState.viewMode = 'water';
    planState.waterNodes = [{ id: 'tank-1', type: 'waterTank', data: { label: 'Frischwassertank' } }];
    actionSpies.autoWireDisabled = true;
    actionSpies.optimizeRoutingDisabled = true;

    render(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );

    expect(screen.queryByRole('region', { name: 'Energie' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Vorlagen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Darstellung' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('phone-detail-level')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sommer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Winter' })).not.toBeInTheDocument();
    expect(document.querySelectorAll('[data-testid^="action-template-"]')).toHaveLength(0);

    const autoWire = screen.getByTestId('action-autowire');
    const layoutV2 = screen.getByTestId('action-layout-v2-menu');
    const optimizeRouting = screen.getByTestId('action-optimize-routing');
    const gridLayout = screen.getByTestId('action-layout');

    expect(autoWire).toBeDisabled();
    expect(autoWire).toHaveTextContent('nur im Elektrikplan');
    expect(optimizeRouting).toBeDisabled();
    expect(optimizeRouting).toHaveTextContent('nur im Elektrikplan');
    expect(layoutV2).toHaveTextContent('Leitungen bleiben, wie sie sind');
    expect(gridLayout).toHaveTextContent('einfache Raster-Ordnung');

    const sections = Array.from(document.querySelectorAll('section[aria-label]')).map((el) =>
      el.getAttribute('aria-label')
    );
    expect(sections).toEqual([
      'Mehr',
      'Automatik',
      'Bearbeiten',
      'Ausgabe',
      'Hilfe',
      'Plan',
      'Am Desktop verfügbar',
    ]);
  });

  it('Mehr: zeigt in der Einlinien-Ansicht „Nur im Detailplan“ für gesperrte Automatik-Zeilen und behält Darstellung aktiv', () => {
    planState.viewMode = 'electric';
    planState.planView = 'single-line';
    actionSpies.autoWireDisabled = true;
    actionSpies.layoutDisabled = true;
    actionSpies.optimizeRoutingDisabled = true;

    render(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );

    for (const testId of [
      'action-autowire',
      'action-layout-v2-menu',
      'action-optimize-routing',
      'action-layout',
    ]) {
      const btn = screen.getByTestId(testId);
      expect(btn).toBeDisabled();
      expect(btn).toHaveTextContent('Nur im Detailplan');
    }

    const detailBtn = screen.getByTestId('phone-detail-level');
    expect(detailBtn).not.toBeDisabled();
    expect(detailBtn).toHaveTextContent('Detailgrad der Bauteilkarte');
    expect(screen.getByRole('button', { name: 'Sommer' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Winter' })).not.toBeDisabled();
  });

  it('Mehr: sperrt in der Stromkreise-Ansicht phone-detail-level mit Schaltplan-Hinweis und behält Sommer/Winter aktiv', () => {
    planState.viewMode = 'electric';
    planState.planView = 'circuits';
    actionSpies.autoWireDisabled = true;
    actionSpies.layoutDisabled = true;
    actionSpies.optimizeRoutingDisabled = true;

    render(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );

    const darstellung = screen.getByRole('region', { name: 'Darstellung' });
    const detailBtn = within(darstellung).getByTestId('phone-detail-level');
    expect(detailBtn).toBeDisabled();
    expect(detailBtn).toHaveTextContent(PLANNER_DISABLED_COPY.schematicViewOnlyReason);
    fireEvent.click(detailBtn);
    expect(spies.setDetailLevel).not.toHaveBeenCalled();

    const sommerBtn = within(darstellung).getByRole('button', { name: 'Sommer' });
    const winterBtn = within(darstellung).getByRole('button', { name: 'Winter' });
    expect(sommerBtn).not.toBeDisabled();
    expect(winterBtn).not.toBeDisabled();
    fireEvent.click(winterBtn);
    expect(spies.setSeason).toHaveBeenCalledWith('winter');

    for (const testId of [
      'action-autowire',
      'action-layout-v2-menu',
      'action-optimize-routing',
      'action-layout',
    ]) {
      expect(screen.getByTestId(testId)).toHaveTextContent('Nur im Detailplan');
    }
  });

  it('Mehr: rendert im Elektrik-Detailplan Energie, Automatik, alle Vorlagen und Darstellung aktiv', () => {
    planState.viewMode = 'electric';
    planState.planView = 'detail';
    planState.nodes = [
      { id: 'battery-1', type: 'battery', data: { label: '12V Batterie' } },
      { id: 'consumer-1', type: 'consumer', data: { label: 'Kühlbox' } },
    ];
    planState.edges = [{ id: 'edge-1' }];

    render(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );

    expect(screen.getByRole('region', { name: 'Energie' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Vorlagen' })).toBeInTheDocument();
    expect(screen.getByTestId('action-template-ebl-wizard')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-testid^="action-template-"]')).toHaveLength(9);

    expect(screen.getByTestId('action-autowire')).not.toBeDisabled();
    expect(screen.getByTestId('action-autowire')).toHaveTextContent('Übernahme erst nach Bestätigung');
    expect(screen.getByTestId('action-layout-v2-menu')).toHaveTextContent('Leitungen bleiben, wie sie sind');
    expect(screen.getByTestId('action-optimize-routing')).toHaveTextContent('Geräte bleiben stehen');
    expect(screen.getByTestId('action-layout')).toHaveTextContent('einfache Raster-Ordnung');

    const detailBtn = screen.getByTestId('phone-detail-level');
    expect(detailBtn).not.toBeDisabled();
    expect(detailBtn).toHaveTextContent('Detailgrad der Bauteilkarte');
    fireEvent.click(detailBtn);
    expect(spies.setDetailLevel).toHaveBeenCalledWith('overview');
  });

  it('Mehr: zeigt EBL-Umrüstung planen über den statischen Vorlagen im Elektrikplan und blendet Vorlagen im Wasserplan aus', () => {
    const { rerender } = render(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );

    const vorlagen = screen.getByRole('region', { name: 'Vorlagen' });
    const buttons = within(vorlagen).getAllByRole('button');
    expect(buttons[0]).toHaveAttribute('data-testid', 'action-template-ebl-wizard');
    expect(buttons[0]).toHaveTextContent('EBL-Umrüstung planen');

    fireEvent.click(buttons[0]!);
    expect(actionSpies.openEblWizard).toHaveBeenCalledTimes(1);

    planState.viewMode = 'water';
    rerender(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );
    expect(screen.queryByRole('region', { name: 'Vorlagen' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('action-template-ebl-wizard')).not.toBeInTheDocument();
  });

  it('Prüfung: gruppiert gleichartige unvollständige Hinweise, zeigt Abhilfezeilen und beschriftetes Prüfsiegel', () => {
    liveWarnings.current = [
      {
        id: 'mega-1',
        category: 'safety',
        type: 'info',
        status: 'incomplete',
        ruleId: 'PRO-003-tripping-current',
        title: 'Großer Prüfstrom ≤ 1,45 × Belastbarkeit',
        message: 'Hersteller-Auslösekennlinie fehlt an Sicherung 1.',
        remedy: 'Auslöse-Prüfstrom aus dem Hersteller-Datenblatt im Sicherungs-Inspektor eintragen.',
        focusId: 'edge-1',
        focusType: 'edge',
      },
      {
        id: 'mega-2',
        category: 'safety',
        type: 'info',
        status: 'incomplete',
        ruleId: 'PRO-003-tripping-current',
        title: 'Großer Prüfstrom ≤ 1,45 × Belastbarkeit',
        message: 'Hersteller-Auslösekennlinie fehlt an Sicherung 2.',
        remedy: 'Auslöse-Prüfstrom aus dem Hersteller-Datenblatt im Sicherungs-Inspektor eintragen.',
        focusId: 'edge-2',
        focusType: 'edge',
      },
      warning,
    ];

    render(
      <PlannerPhoneLayer
        view="pruefung"
        onSelectView={vi.fn()}
        onOpenCatalog={vi.fn()}
        onOpenDetail={vi.fn()}
      />
    );

    const seal = screen.getByTestId('verification-seal-toggle');
    expect(seal).toHaveClass('w-full', 'min-h-11');
    expect(seal).toHaveTextContent('Prüfbericht · Alles geprüft');
    expect(seal).toHaveTextContent('28/39 Regeln · 89 %');

    const group = screen.getByTestId('phone-check-group-PRO-003-tripping-current');
    expect(group).toHaveTextContent('2× gleichartiger Hinweis');
    expect(group).toHaveTextContent(
      'So löst du es: Auslöse-Prüfstrom aus dem Hersteller-Datenblatt im Sicherungs-Inspektor eintragen.'
    );
    expect(screen.getByTestId('phone-check-list')).toHaveTextContent(
      'So löst du es: Größere Sicherung einsetzen.'
    );

    const toggleBtn = within(group).getByRole('button', {
      name: 'Alle 2 betroffenen Stellen einzeln anzeigen',
    });
    expect(toggleBtn).toHaveClass('min-h-11');
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    expect(toggleBtn).toHaveTextContent('Einzelne Leitungen einklappen');
    expect(within(group).getAllByRole('button', { name: 'Im Schaltplan zeigen' })).toHaveLength(2);
  });

  it('zeigt auf dem Schaltplan-Tab ein Übergabe-Badge mit barrierefreiem Namen, wenn pendingHandoffCount > 0 ist', () => {
    const { rerender } = render(
      <PlannerPhoneNav activeView="bauteile" onSelectView={vi.fn()} pendingHandoffCount={0} />
    );
    expect(screen.queryByTestId('nav-tab-schaltplan-handoff-badge')).not.toBeInTheDocument();

    rerender(<PlannerPhoneNav activeView="bauteile" onSelectView={vi.fn()} pendingHandoffCount={1} />);
    expect(screen.getByTestId('nav-tab-schaltplan-handoff-badge')).toHaveTextContent('1');
    expect(screen.getByTestId('nav-tab-schaltplan')).toHaveAttribute(
      'aria-label',
      'Schaltplan, 1 vorgemerkte Übergabe'
    );

    rerender(<PlannerPhoneNav activeView="bauteile" onSelectView={vi.fn()} pendingHandoffCount={12} />);
    expect(screen.getByTestId('nav-tab-schaltplan-handoff-badge')).toHaveTextContent('9+');
    expect(screen.getByTestId('nav-tab-schaltplan')).toHaveAttribute(
      'aria-label',
      'Schaltplan, 9+ vorgemerkte Übergaben, genau 12'
    );
  });

  it('Mehr: deaktiviert Kopieren, Einfügen und Duplizieren in Einlinien- und Stromkreise-Ansicht mit Detailplan-Hinweis', () => {
    for (const planView of ['single-line', 'circuits'] as const) {
      planState.viewMode = 'electric';
      planState.planView = planView;
      actionSpies.copyDisabled = false;
      actionSpies.pasteDisabled = false;
      actionSpies.duplicateDisabled = false;

      const { unmount } = render(
        <PlannerPhoneLayer
          view="mehr"
          onSelectView={vi.fn()}
          onOpenCatalog={vi.fn()}
          onOpenDetail={vi.fn()}
        />
      );

      for (const testId of ['action-copy', 'action-paste', 'action-duplicate']) {
        const button = screen.getByTestId(testId);
        expect(button).toBeDisabled();
        expect(button).toHaveTextContent('Nur im Detailplan verfügbar');
      }

      unmount();
    }
  });

  it('Mehr: zeigt zentrale Sperrhinweise auf Export-Zeilen bei leerem Plan, laufendem Export und Stromkreise-Ansicht sowie normale Untertitel im aktiven Zustand', () => {
    const exportRows = [
      { testId: 'action-export-image', enabledHint: 'PNG, für Foren und Doku' },
      { testId: 'action-export-svg', enabledHint: 'Skalierbarer Schaltplan für Druck & Doku' },
      { testId: 'action-export-pinterest', enabledHint: 'Hochformat-Karte zum Teilen oder Hochladen' },
    ];

    // 1. Aktiver Export behält die beschreibenden Untertitel.
    planState.nodes = [{ id: 'battery-1', type: 'battery', data: { label: '12V Batterie' } }];
    planState.planView = 'detail';
    actionSpies.exportDisabled = false;
    const { rerender } = render(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );
    for (const { testId, enabledHint } of exportRows) {
      const btn = screen.getByTestId(testId);
      expect(btn).not.toBeDisabled();
      expect(btn).toHaveTextContent(enabledHint);
    }

    // 2. Leerer Plan → „Plan ist leer“ über Fallback aus selectPlannerContentCapabilities.
    planState.nodes = [];
    actionSpies.exportDisabled = true;
    rerender(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );
    for (const { testId } of exportRows) {
      const btn = screen.getByTestId(testId);
      expect(btn).toBeDisabled();
      expect(btn).toHaveTextContent(PLANNER_DISABLED_COPY.emptyPlanHint);
    }

    // 3. Laufender Export → „Läuft gerade“ hat Vorrang vor leerem Plan.
    actionSpies.busy = 'export';
    rerender(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );
    for (const { testId } of exportRows) {
      const btn = screen.getByTestId(testId);
      expect(btn).toBeDisabled();
      expect(btn).toHaveTextContent(PLANNER_DISABLED_COPY.busyHint);
    }

    // 4. Stromkreise-Ansicht → „Nur im Schaltplan“ auf allen drei Export-Zeilen.
    actionSpies.busy = null;
    planState.nodes = [{ id: 'battery-1', type: 'battery', data: { label: '12V Batterie' } }];
    planState.planView = 'circuits';
    rerender(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );
    for (const { testId } of exportRows) {
      const btn = screen.getByTestId(testId);
      expect(btn).toBeDisabled();
      expect(btn).toHaveTextContent(PLANNER_DISABLED_COPY.exportCircuitsHint);
    }

    // 5. Explizit von usePlannerActions gelieferte disabledReasons werden direkt übernommen.
    planState.planView = 'detail';
    actionSpies.disabledReasons = resolvePlannerDisabledReasons({
      viewMode: 'electric',
      planView: 'detail',
      hasActiveNodes: false,
      busy: null,
    });
    rerender(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );
    for (const { testId } of exportRows) {
      expect(screen.getByTestId(testId)).toHaveTextContent(PLANNER_DISABLED_COPY.emptyPlanHint);
      expect(screen.getByTestId(testId)).toHaveAttribute('title', PLANNER_DISABLED_COPY.emptyPlanHint);
    }
  });

  it('Mehr: zeigt zentrale Sperrbegründungen und title-Attribute für Kopieren, Einfügen, Duplizieren, Kabelplan und Einführung', () => {
    // 1. Leere Auswahl und leere Zwischenablage im Detailplan
    planState.viewMode = 'electric';
    planState.planView = 'detail';
    planState.readOnlyShare = false;
    actionSpies.copyDisabled = true;
    actionSpies.pasteDisabled = true;
    actionSpies.duplicateDisabled = true;

    const { rerender } = render(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );

    const copyBtn = screen.getByTestId('action-copy');
    const pasteBtn = screen.getByTestId('action-paste');
    const duplicateBtn = screen.getByTestId('action-duplicate');
    expect(copyBtn).toBeDisabled();
    expect(copyBtn).toHaveTextContent(PLANNER_DISABLED_COPY.noNodeSelectionReason);
    expect(copyBtn).toHaveAttribute('title', PLANNER_DISABLED_COPY.noNodeSelectionReason);
    expect(pasteBtn).toBeDisabled();
    expect(pasteBtn).toHaveTextContent(PLANNER_DISABLED_COPY.emptyClipboardReason);
    expect(pasteBtn).toHaveAttribute('title', PLANNER_DISABLED_COPY.emptyClipboardReason);
    expect(duplicateBtn).toBeDisabled();
    expect(duplicateBtn).toHaveTextContent(PLANNER_DISABLED_COPY.noNodeSelectionReason);
    expect(duplicateBtn).toHaveAttribute('title', PLANNER_DISABLED_COPY.noNodeSelectionReason);

    // Aktive Zeilen tragen kein title-Attribut
    const kabelplanActive = screen.getByTestId('action-kabelplan');
    expect(kabelplanActive).not.toBeDisabled();
    expect(kabelplanActive).not.toHaveAttribute('title');
    const onboardingActive = screen.getByTestId('phone-onboarding');
    expect(onboardingActive).not.toBeDisabled();
    expect(onboardingActive).not.toHaveAttribute('title');

    // 2. Einlinien-Ansicht → Detailplan-Grund hat Vorrang und setzt title
    planState.planView = 'single-line';
    rerender(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );
    for (const testId of ['action-copy', 'action-paste', 'action-duplicate']) {
      const btn = screen.getByTestId(testId);
      expect(btn).toBeDisabled();
      expect(btn).toHaveTextContent(PLANNER_DISABLED_COPY.detailPlanOnlyReason);
      expect(btn).toHaveAttribute('title', PLANNER_DISABLED_COPY.detailPlanOnlyReason);
    }

    // 3. Wasserplan → Kabelplan gesperrt mit zentralem Grund und title
    planState.viewMode = 'water';
    planState.planView = 'detail';
    rerender(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );
    const kabelplanWater = screen.getByTestId('action-kabelplan');
    expect(kabelplanWater).toBeDisabled();
    expect(kabelplanWater).toHaveTextContent(PLANNER_DISABLED_COPY.waterElectricOnlyReason);
    expect(kabelplanWater).toHaveAttribute('title', PLANNER_DISABLED_COPY.waterElectricOnlyReason);

    // 4. Schreibgeschützte Teilen-Ansicht → Einführung zeigt Schreibschutz-Grund und title
    planState.viewMode = 'electric';
    planState.readOnlyShare = true;
    rerender(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );
    const onboardingReadOnly = screen.getByTestId('phone-onboarding');
    expect(onboardingReadOnly).toBeDisabled();
    expect(onboardingReadOnly).toHaveTextContent(PLANNER_DISABLED_COPY.readOnlyReason);
    expect(onboardingReadOnly).toHaveAttribute('title', PLANNER_DISABLED_COPY.readOnlyReason);
    planState.readOnlyShare = false;
  });

  it('Mehr: sperrt Automatisch verbinden und Export-Zeilen auf gefülltem Plan bei laufender Aktion mit busyHint', () => {
    const exportRows = [
      { testId: 'action-export-image', enabledHint: 'PNG, für Foren und Doku' },
      { testId: 'action-export-svg', enabledHint: 'Skalierbarer Schaltplan für Druck & Doku' },
      { testId: 'action-export-pinterest', enabledHint: 'Hochformat-Karte zum Teilen oder Hochladen' },
    ];

    planState.nodes = [{ id: 'battery-1', type: 'battery', data: { label: '12V Batterie' } }];
    planState.viewMode = 'electric';
    planState.planView = 'detail';
    actionSpies.exportDisabled = false;
    actionSpies.autoWireDisabled = false;
    actionSpies.busy = 'export';

    const { rerender } = render(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );

    // 1. busy === 'export' (Fallback ohne explizite Menü-Flags): alle vier Zeilen gesperrt mit busyHint.
    const autoWireDuringExport = screen.getByTestId('action-autowire');
    expect(autoWireDuringExport).toBeDisabled();
    expect(autoWireDuringExport).toHaveTextContent(PLANNER_DISABLED_COPY.busyHint);
    expect(autoWireDuringExport).toHaveAttribute('title', PLANNER_DISABLED_COPY.busyHint);
    for (const { testId } of exportRows) {
      const btn = screen.getByTestId(testId);
      expect(btn).toBeDisabled();
      expect(btn).toHaveTextContent(PLANNER_DISABLED_COPY.busyHint);
      expect(btn).toHaveAttribute('title', PLANNER_DISABLED_COPY.busyHint);
    }

    // 2. Nicht-Export-Aktion (busy === 'wire'): nur Automatisch verbinden gesperrt, Exporte bleiben aktiv.
    actionSpies.busy = 'wire';
    rerender(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );
    const autoWireDuringWire = screen.getByTestId('action-autowire');
    expect(autoWireDuringWire).toBeDisabled();
    expect(autoWireDuringWire).toHaveTextContent(PLANNER_DISABLED_COPY.busyHint);
    for (const { testId, enabledHint } of exportRows) {
      const btn = screen.getByTestId(testId);
      expect(btn).not.toBeDisabled();
      expect(btn).toHaveTextContent(enabledHint);
    }

    // 3. Explizite busy-aware Flags aus usePlannerActions sperren alle vier Zeilen auf gefülltem Plan.
    actionSpies.busy = 'export';
    actionSpies.exportMenuDisabled = true;
    actionSpies.autoWireMenuDisabled = true;
    rerender(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );
    expect(screen.getByTestId('action-autowire')).toBeDisabled();
    expect(screen.getByTestId('action-autowire')).toHaveTextContent(PLANNER_DISABLED_COPY.busyHint);
    for (const { testId } of exportRows) {
      const btn = screen.getByTestId(testId);
      expect(btn).toBeDisabled();
      expect(btn).toHaveTextContent(PLANNER_DISABLED_COPY.busyHint);
    }
  });

  it('Mehr: sperrt Layout- und Kabeloptimierungs-Zeilen bei aktiven busy-Zuständen mit „Läuft gerade“ statt „Plan ist leer“', () => {
    planState.nodes = [
      { id: 'battery-1', type: 'battery', data: { label: '12V Batterie' } },
      { id: 'consumer-1', type: 'consumer', data: { label: 'Kühlbox' } },
    ];
    planState.edges = [{ id: 'edge-1' }];
    planState.viewMode = 'electric';
    planState.planView = 'detail';
    actionSpies.layoutDisabled = false;
    actionSpies.optimizeRoutingDisabled = false;

    const { rerender } = render(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );

    const automationRowTestIds = [
      'action-layout-v2-menu',
      'action-optimize-routing',
      'action-layout',
    ] as const;

    // 1. Im Ruhezustand sind alle drei Zeilen aktiv.
    for (const testId of automationRowTestIds) {
      expect(screen.getByTestId(testId)).not.toBeDisabled();
    }

    // 2. Fallback ohne explizite Menü-Flags bei aktivem busy (z. B. layoutV2, export, wire).
    for (const busy of ['layoutV2', 'export', 'wire', 'layout', 'check'] as const) {
      actionSpies.busy = busy;
      actionSpies.layoutMenuDisabled = undefined;
      actionSpies.optimizeRoutingMenuDisabled = undefined;
      rerender(
        <PlannerPhoneLayer
          view="mehr"
          onSelectView={vi.fn()}
          onOpenCatalog={vi.fn()}
          onOpenDetail={vi.fn()}
        />
      );
      for (const testId of automationRowTestIds) {
        const btn = screen.getByTestId(testId);
        expect(btn).toBeDisabled();
        expect(btn).toHaveTextContent(PLANNER_DISABLED_COPY.busyHint);
        expect(btn).not.toHaveTextContent(PLANNER_DISABLED_COPY.emptyPlanHint);
        expect(btn).toHaveAttribute('title', PLANNER_DISABLED_COPY.busyHint);
      }
    }

    // 3. Explizite busy-aware Flags aus usePlannerActions (layoutMenuDisabled/optimizeRoutingMenuDisabled).
    actionSpies.busy = 'layoutV2';
    actionSpies.layoutMenuDisabled = true;
    actionSpies.optimizeRoutingMenuDisabled = true;
    rerender(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );
    for (const testId of automationRowTestIds) {
      const btn = screen.getByTestId(testId);
      expect(btn).toBeDisabled();
      expect(btn).toHaveTextContent(PLANNER_DISABLED_COPY.busyHint);
    }

    // 4. Nach Abschluss der Aktion werden alle drei Zeilen wieder frei.
    actionSpies.busy = null;
    actionSpies.layoutMenuDisabled = false;
    actionSpies.optimizeRoutingMenuDisabled = false;
    rerender(
      <PlannerPhoneLayer view="mehr" onSelectView={vi.fn()} onOpenCatalog={vi.fn()} onOpenDetail={vi.fn()} />
    );
    for (const testId of automationRowTestIds) {
      expect(screen.getByTestId(testId)).not.toBeDisabled();
    }
  });

  it('Fokusübergabe: In-View-Wechsel von Mehr zu Prüfung fokussiert den Ansichtscontainer, Fußleiste behält Fokus und Modale bleiben geschützt', () => {
    const onSelectView = vi.fn();
    const { rerender } = render(
      <>
        <PlannerPhoneLayer
          view="mehr"
          onSelectView={onSelectView}
          onOpenCatalog={vi.fn()}
          onOpenDetail={vi.fn()}
        />
        <PlannerPhoneNav activeView="mehr" onSelectView={onSelectView} />
      </>
    );

    // 1. In-View-Aktion „Prüfung“ in Mehr → Fokus wechselt auf planner-phone-view statt BODY.
    const checkAction = screen.getByTestId('action-check');
    checkAction.focus();
    expect(document.activeElement).toBe(checkAction);

    fireEvent.click(checkAction);
    expect(actionSpies.runCheck).toHaveBeenCalledTimes(1);
    expect(onSelectView).toHaveBeenCalledWith('pruefung');

    rerender(
      <>
        <PlannerPhoneLayer
          view="pruefung"
          onSelectView={onSelectView}
          onOpenCatalog={vi.fn()}
          onOpenDetail={vi.fn()}
        />
        <PlannerPhoneNav activeView="pruefung" onSelectView={onSelectView} />
      </>
    );

    const viewSection = screen.getByTestId('planner-phone-view');
    expect(viewSection).toHaveAttribute('data-phone-view', 'pruefung');
    expect(viewSection).toHaveAttribute('tabindex', '-1');
    expect(document.activeElement).toBe(viewSection);

    // 2. Wechsel über die Fußnavigation lässt den Fokus auf dem Tab-Button.
    const mehrTab = screen.getByTestId('nav-tab-mehr');
    mehrTab.focus();
    fireEvent.click(mehrTab);
    expect(onSelectView).toHaveBeenLastCalledWith('mehr');

    rerender(
      <>
        <PlannerPhoneLayer
          view="mehr"
          onSelectView={onSelectView}
          onOpenCatalog={vi.fn()}
          onOpenDetail={vi.fn()}
        />
        <PlannerPhoneNav activeView="mehr" onSelectView={onSelectView} />
      </>
    );

    expect(screen.getByTestId('planner-phone-view')).toHaveAttribute('data-phone-view', 'mehr');
    expect(document.activeElement).toBe(mehrTab);

    // 3. Ein geöffneter Modal-Dialog verhindert Fokus-Diebstahl durch die Ansicht.
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    const modalButton = document.createElement('button');
    modalButton.type = 'button';
    modalButton.textContent = 'Dialog-Aktion';
    modal.appendChild(modalButton);
    document.body.appendChild(modal);
    try {
      const checkActionAgain = screen.getByTestId('action-check');
      checkActionAgain.focus();
      fireEvent.click(checkActionAgain);
      modalButton.focus();

      rerender(
        <>
          <PlannerPhoneLayer
            view="pruefung"
            onSelectView={onSelectView}
            onOpenCatalog={vi.fn()}
            onOpenDetail={vi.fn()}
          />
          <PlannerPhoneNav activeView="pruefung" onSelectView={onSelectView} />
        </>
      );

      expect(document.activeElement).toBe(modalButton);
    } finally {
      modal.remove();
    }
  });
});
