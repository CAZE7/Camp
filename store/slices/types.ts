import { type Edge, type Connection } from '@xyflow/react';
import type { Volts } from '../../lib/units';
import { type CableEdgeData, type CableWaypoint } from '../../lib/domain/cableEdgeData';
import { type NodeDataPatch, type PlannerFlowNode } from '../../components/nodes/types';
import { type WaterPipeEdgeData } from '../../components/edges/WaterPipeEdge';
import type { AutoWireReport } from '../../lib/autoWire/conflicts';
import type { VoltageDropDomain } from '../../lib/autoWire/sizing';
import type { PlannerError } from '../../lib/planner/plannerError';
import type { PlannerOverlay, PlannerOverlayId } from '../../components/planner/ui/overlayRoute';
import type { PlannerMessage } from '../../components/planner/ui/PlannerMessageSlot';
import type { Domain } from '../../lib/domain/plannerDomains';
import type {
  SizingHandoffState,
  SolarHandoffSourceChoice,
  UndersizedMpptFinding,
  VoltageConflictPolicy,
} from '../../lib/sizingHandoff';
import type { ConnectionEvaluation, ConnectionRejectionReason } from '../../lib/connectionRules';
import type { AutoFixEdgePatch } from '../../lib/verify/autoFixPlan';
import type { AlignMode, DistributeMode } from '../../lib/planner/alignDistribute';
import type { SolarYieldPresetId } from '../../lib/energyBalance';
import type { SolarMonth, SolarRegionId } from '../../lib/solarIrradiance';

export type ReconnectEdgeResult =
  | { status: 'reconnected'; unlockedRoute: boolean }
  | { status: 'unchanged' }
  | { status: 'rejected'; reason: ConnectionRejectionReason }
  | { status: 'blocked'; reason: 'read-only' | 'single-line' | 'not-found' };

export type { PlannerFlowNode };

export type PowerstationHandoffTarget = 'powerstation' | 'discrete';

export interface ApplySizingHandoffOptions {
  /** Umgang mit Spannungskonflikten (Standard bei Konflikt: `'keep-schematic'`). */
  voltagePolicy?: VoltageConflictPolicy;
  /** Optionale DC-Zielkante für Kabelquerschnitt-/Spannungsfall-Übergaben. */
  targetEdgeId?: string | null;
  /**
   * Ziel für Batterie-/Wechselrichter-Übergaben bei vorhandener Powerstation
   * ohne getrenntes Einzelbauteil (Standard: `'powerstation'`).
   */
  powerstationTarget?: PowerstationHandoffTarget;
  /** Optionale explizite Auswahl zwischen Dachbelegung und Solarrechner-Ziel. */
  solarSource?: SolarHandoffSourceChoice;
}

export interface SizingHandoffFuseAdjustment {
  edgeId: string;
  previousFuseSize: number | null;
  nextFuseSize: number;
  clamped: boolean;
}

export interface SizingHandoffApplyResult {
  appliedCount: number;
  updatedNodeIds: string[];
  createdNodeIds: string[];
  updatedEdgeIds: string[];
  undersizedMppt: UndersizedMpptFinding[];
  voltageConflict: boolean;
  appliedVoltagePolicy: VoltageConflictPolicy | null;
  preservedVehicleId: string | null;
  cableSkippedExceedsStandardRange: boolean;
  adjustedFuseEdges: SizingHandoffFuseAdjustment[];
}

/** Wasserleitung mit ihrer Datenform (Rohrtyp, Länge). */
export type PlannerWaterEdge = Edge<WaterPipeEdgeData>;

export type GraphSnapshot = {
  nodes: PlannerFlowNode[];
  edges: Edge<CableEdgeData>[];
  waterNodes: PlannerFlowNode[];
  waterEdges: PlannerWaterEdge[];
};

/**
 * Ergebnis der ELK-Layout-Action (ADR 0018). `elk`/`dagre` melden die
 * tatsächlich gelaufene Engine; `empty` (kein Bauteil), `stale` (neuere
 * Anfrage hat gewonnen) und `error` (beide Engines gescheitert) sind die
 * ehrlichen Verweigerungen — das UI sagt aus, was passiert ist.
 */
export type LayoutV2Outcome =
  | { applied: true; engine: 'elk' | 'dagre' }
  | { applied: false; reason: 'empty' | 'stale' | 'error' | 'locked-edge' | 'read-only' };

/**
 * Detailgrad der Bauteilkarten im Canvas (UX-Reset 2026-09, RECHERCHE C1).
 *
 * `overview` zeigt Symbol + Name, `detail` die volle Karte mit Messwerten.
 * Bewusst NUTZERGESTEUERT und nicht zoom-automatisch: M8-1 hat Zoom-Stufen
 * entfernt, weil beim Rauszoomen umschlagende Darstellungen desorientieren —
 * diese Erkenntnis bleibt gültig, der Schalter ist ein zweiter, expliziter Weg.
 */
export type PlannerDetailLevel = 'overview' | 'detail';

/**
 * Arbeitsmodus des 12V-Planers (V2).
 *
 * Der Planer beantwortet drei verschiedene Fragen, die bisher gleichzeitig auf
 * einem Bildschirm standen — mit dem Ergebnis, dass keine davon gut zu
 * beantworten war:
 *
 *   `planung`  WAS gehört zusammen? Elektrische Topologie, Bänke, Stromkreise.
 *              Kabelwege sind hier Nebensache.
 *   `physisch` WO liegt es? Einbauorte, Leitungslängen, Kabelführung.
 *   `pruefung` STIMMT es? Befunde, Grenzen, offene Entscheidungen.
 *
 * Der Modus ändert ausschließlich die ANZEIGE. Er verändert weder Topologie
 * noch Geometrie — sonst wäre er ein versteckter Editiermodus (ADR 0008).
 */
export type PlannerMode = 'planung' | 'physisch' | 'pruefung';

/**
 * Darstellungsart des Elektrikplans (DIN EN 61082):
 *
 *   `detail`      Vollständiger mehrpoliger Schaltplan (alle Einzeladern).
 *   `single-line` Einlinien-Übersicht (gebündelte Leitungen mit Adernzahl-Kerbe
 *                 und Funktionszonen-Bändern).
 *   `circuits`    Tabellarische Stromkreisliste (Sicherung, Verbraucher, Kabel,
 *                 Tagesverbrauch Ah/Tag, Status, CSV-Export).
 *
 * Alle drei Ansichten sind reine Lese-Ableitungen des kanonischen Graphen
 * (`nodes`, `edges`) und verändern weder Koordinaten noch Topologie.
 */
export type PlanView = 'detail' | 'single-line' | 'circuits';

export interface PlannerState {
  viewMode: 'electric' | 'water';
  setViewMode: (mode: 'electric' | 'water') => void;

  isSidebarOpen: boolean;
  setSidebarOpen: (isOpen: boolean) => void;
  toggleSidebar: () => void;

  isInspectorOpen: boolean;
  setInspectorOpen: (isOpen: boolean) => void;
  toggleInspector: () => void;

  isKabelplanOpen: boolean;
  setKabelplanOpen: (isOpen: boolean) => void;
  toggleKabelplan: () => void;

  isCanvasSearchOpen: boolean;
  setCanvasSearchOpen: (isOpen: boolean) => void;

  systemMessage: string | null;
  setSystemMessage: (msg: string | null) => void;

  /**
   * Strukturierte Fehler (Spec #36). Ersetzt den freien String in
   * `systemMessage` schrittweise: ein `PlannerError` trägt Code, Schweregrad,
   * Kategorie, betroffene IDs, Nachricht, Erklärung und Lösungsvorschlag.
   *
   * Gesetzt werden die Fehler von den Aktionen, die sie erzeugen (z. B.
   * autoWireSystem bei fehlender Batterie, useLiveValidation). Das
   * Warn-Center rendert sie strukturiert; Klick springt zum betroffenen
   * Bauteil.
   */
  plannerErrors: readonly PlannerError[];
  addPlannerError: (error: PlannerError) => void;
  clearPlannerErrors: () => void;
  setPlannerErrors: (errors: readonly PlannerError[]) => void;
  /** Ephemere, nicht von der Live-Validierung überschriebene Lock-Mutationsbefunde. */
  lockedMutationErrors: readonly PlannerError[];
  addLockedMutationError: (error: PlannerError) => void;
  clearLockedMutationErrors: (edgeId?: string) => void;

  /**
   * Overlay-Manager: die eine offene Ebene (Menü, Bericht, Hilfe, Handy-Ebene,
   * Dialog). `null` = keine. Siehe `components/planner/ui/overlayRoute.ts`.
   */
  overlay: PlannerOverlay | null;
  openOverlay: (overlay: PlannerOverlay) => void;
  /** Schließt die Ebene — nur, wenn sie der genannten ID entspricht (falls angegeben). */
  closeOverlay: (id?: PlannerOverlayId) => void;
  /**
   * Die eine Meldung im Meldungsplatz (Erfolg, Fehler, Hinweis). Nicht
   * persistiert; `null` = Platz leer (Höhe 0).
   */
  plannerMessage: PlannerMessage | null;
  setPlannerMessage: (message: PlannerMessage | null) => void;

  nodes: PlannerFlowNode[];
  edges: Edge<CableEdgeData>[];
  /**
   * Monoton steigender Revisionszähler ausschließlich für elektrische
   * Graph-Änderungen (Bauteil-/Leitungs-Mitgliedschaft, Typ, Daten, Endpunkte,
   * Undo/Redo, Plan-Laden, Reset). Reine Positions-, Auswahl- und
   * Dimensions-Updates lassen den Zähler unverändert, damit Validierung und
   * Verifikation beim Ziehen nicht laufen.
   */
  electricalRevision: number;
  /**
   * Monoton steigender Revisionszähler für inhaltliche Graph-Änderungen in
   * Elektrik ODER Wasser (Topologie, Bauteil-/Leitungsdaten, Undo/Redo,
   * Hydration, Planwechsel). Bleibt bei reinen Positions-, Auswahl- und
   * Dimensions-Updates unverändert.
   */
  contentRevision: number;
  /**
   * Monoton steigender Revisionszähler für persistierte Speicher-Checkpoints
   * (inkl. Drag-Ende, Undo/Redo, Hydration sowie Elektrik- und Wasser-Edits).
   * Bleibt während laufender Drag-Frames (`dragging: true`) unverändert.
   */
  saveRevision: number;
  setNodes: (nodes: PlannerFlowNode[] | ((nds: PlannerFlowNode[]) => PlannerFlowNode[])) => void;
  setEdges: (edges: Edge<CableEdgeData>[] | ((eds: Edge<CableEdgeData>[]) => Edge<CableEdgeData>[])) => void;

  waterNodes: PlannerFlowNode[];
  waterEdges: PlannerWaterEdge[];
  setWaterNodes: (nodes: PlannerFlowNode[] | ((nds: PlannerFlowNode[]) => PlannerFlowNode[])) => void;
  setWaterEdges: (edges: PlannerWaterEdge[] | ((eds: PlannerWaterEdge[]) => PlannerWaterEdge[])) => void;

  season: 'summer' | 'winter';
  setSeason: (season: 'summer' | 'winter') => void;

  /**
   * Nicht persistierte Szenario-Overrides für die Energiebilanz.
   * Liegen im UI-Slice, damit mobile Tab-Wechsel (Unmount von PhoneCheckView)
   * gewählte Presets und Reglerwerte nicht verwerfen.
   */
  energyBalancePresetId: SolarYieldPresetId | null;
  setEnergyBalancePresetId: (presetId: SolarYieldPresetId | null) => void;
  energyBalanceRegionId: SolarRegionId;
  setEnergyBalanceRegionId: (regionId: SolarRegionId) => void;
  energyBalanceMonth: SolarMonth | null;
  setEnergyBalanceMonth: (month: SolarMonth | null) => void;
  energyBalanceManualYieldOpen: boolean;
  setEnergyBalanceManualYieldOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  energyBalanceManualYieldInput: string;
  setEnergyBalanceManualYieldInput: (value: string) => void;
  energyBalanceDrivingHoursOverride: number | undefined;
  setEnergyBalanceDrivingHoursOverride: (hours: number | undefined) => void;
  energyBalanceShoreEnabled: boolean;
  setEnergyBalanceShoreEnabled: (enabled: boolean | ((prev: boolean) => boolean)) => void;
  energyBalanceShoreHoursOverride: number | undefined;
  setEnergyBalanceShoreHoursOverride: (hours: number | undefined) => void;

  /**
   * Optionales Fahrzeugprofil aus `lib/vehicleTemplates.ts` (z. B. `'sprinter-l3'`).
   * Wird im Onboarding gewählt, im Plan mitgespeichert und von Auto-Wire sowie
   * Dach-/Heizlast-Werkzeugen für realistische Leitungslängen genutzt.
   */
  vehicleTemplateId: string | null;
  setVehicleTemplateId: (vehicleTemplateId: string | null) => void;

  waterWarning: string | null;
  setWaterWarning: (warning: string | null, autoClearMs?: number) => void;

  firstTappedHandle: { nodeId: string; handleId: string; handleType: string } | null;
  setFirstTappedHandle: (
    handle:
      | { nodeId: string; handleId: string; handleType: string }
      | null
      | ((
          prev: { nodeId: string; handleId: string; handleType: string } | null
        ) => { nodeId: string; handleId: string; handleType: string } | null)
  ) => void;

  selectedNodes: PlannerFlowNode[];
  selectedEdges: Edge[];
  setSelectedNodes: (nodes: PlannerFlowNode[]) => void;
  setSelectedEdges: (edges: Edge[]) => void;
  clearSelection: () => void;

  highlightedNodeId: string | null;
  highlightedEdgeId: string | null;
  setHighlightedNodeId: (id: string | null) => void;
  setHighlightedEdgeId: (id: string | null) => void;

  /**
   * Domänen-Filter des Elektrikplans (12V / 230V / Solar).
   *
   * Vorher war der Filter lokaler `useState` IN `FlowCanvas` — die
   * Werkzeugzone der Handy-Hülle konnte ihn deshalb nicht bedienen, obwohl
   * die Schalter dort stehen (Spec §6.2). Jetzt liegt er im Store: beide
   * Leisten schreiben, der Canvas liest.
   */
  activeDomains: Domain[];
  toggleDomain: (domain: Domain) => void;
  trunkMode: boolean;
  setTrunkMode: (enabled: boolean) => void;
  backboneGrouping: boolean;
  setBackboneGrouping: (enabled: boolean) => void;

  /**
   * Geführter Planungsmodus (UX-Reset 2026-09): Die Schrittleiste sagt, was
   * als Nächstes zu tun ist, und blendet die Werkzeugkasten-Aktionen aus.
   * `false` = Expertenmodus (freier React-Flow-Editor ohne Schrittleiste).
   */
  guidedMode: boolean;
  setGuidedMode: (enabled: boolean) => void;

  /** Detailgrad der Bauteilkarten — siehe `PlannerDetailLevel`. */
  detailLevel: PlannerDetailLevel;
  setDetailLevel: (level: PlannerDetailLevel) => void;

  /**
   * Fokusmodus: Der Planer liegt als eigenständige Anwendung über der Seite
   * (Application Shell). Reine Anzeigeentscheidung — nicht persistiert.
   */
  focusMode: boolean;
  setFocusMode: (enabled: boolean) => void;

  /** Arbeitsmodus Planung / Physisch / Prüfung — siehe `PlannerMode`. */
  plannerMode: PlannerMode;
  setPlannerMode: (mode: PlannerMode) => void;

  /** Darstellungsart Detailplan / Einlinien / Stromkreise — siehe `PlanView`. */
  planView: PlanView;
  /** Zuletzt aktive Zeichenflächen-Ansicht (für Rückkehr aus `circuits`). */
  lastCanvasView: Exclude<PlanView, 'circuits'>;
  setPlanView: (view: PlanView) => void;

  /**
   * Bericht des letzten Auto-Wire-Laufs (V2).
   *
   * Auto-Wire darf Nutzerentscheidungen nicht stillschweigend überschreiben.
   * Der Bericht trägt genau die Fälle, in denen der Automat etwas NICHT
   * entschieden hat (offene Fragen) oder in denen seine Regel der Eingabe des
   * Nutzers widerspricht. Er liegt im Store, weil ihn das Warn-Center zeigt —
   * sonst stünde die Erkenntnis nur in der Konsole.
   */
  autoWireReport: AutoWireReport | null;

  onNodesChange: (changes: import('@xyflow/react').NodeChange[]) => void;
  onEdgesChange: (changes: import('@xyflow/react').EdgeChange[]) => void;
  onWaterNodesChange: (changes: import('@xyflow/react').NodeChange[]) => void;
  onWaterEdgesChange: (changes: import('@xyflow/react').EdgeChange[]) => void;
  onSelectionChange: (params: import('@xyflow/react').OnSelectionChangeParams) => void;
  focusElement: (id: string, elementType: 'node' | 'edge') => void;
  deleteSelected: () => void;
  /** Zwischenablage für kopierte Bauteile (nur im Arbeitsspeicher, nicht persistiert). */
  clipboardNodes: PlannerFlowNode[];
  /** Planbereich (`electric` | `water`), aus dem `clipboardNodes` kopiert wurden. */
  clipboardDomain: 'electric' | 'water' | null;
  duplicateSelected: () => void;
  copySelected: () => void;
  pasteClipboard: () => void;
  alignSelectedNodes: (mode: AlignMode) => void;
  distributeSelectedNodes: (mode: DistributeMode) => void;
  updateNodeData: (id: string, data: NodeDataPatch) => void;
  handleChangeLength: (id: string, length: number) => void;
  handleChangeCrossSection: (id: string, crossSection: number) => void;
  handleChangeFuseSize: (id: string, fuseSize: number) => void;
  handleChangeFuseType: (id: string, fuseType: string | undefined) => void;
  /** P0-3: Verlegebedingungen einer Leitung setzen/zurücksetzen. */
  handleChangeCableConditions: (
    id: string,
    patch: import('../../lib/cableConditions').CableConditionPatch
  ) => void;
  /**
   * Konventioneller Auslösestrom I₂ (A) des konkreten Sicherungsprodukts.
   * 0/ungültig setzt den Wert zurück; dann gilt die Produktnorm der Bauform.
   */
  handleChangeFuseI2: (id: string, i2A: number) => void;
  /**
   * V2-INTENT-002: Verbindlichkeit einer Leitung setzen (Inspector).
   *
   * `'auto'` gibt die Leitung wieder an die Automatik zurück (Pin lösen),
   * `'user'` erklärt sie zur bewussten Entscheidung (AutoWire meldet
   * Regelkonflikte, ändert aber nichts), `'locked'` nagelt zusätzlich die
   * Route fest. Mehr Stufen bietet die Oberfläche nicht an: `required` setzt
   * eine Regel, `suggested` ein Vorschlag — beides nicht von Hand.
   */
  setEdgeIntent: (
    id: string,
    intent: 'auto' | 'user' | 'locked',
    lockedWaypoints?: readonly CableWaypoint[]
  ) => void;
  /** Speichert den deterministisch ermittelten Startweg für eine gesperrte Alt-Kante ohne Snapshot. */
  captureLockedWaypoints: (id: string, lockedWaypoints: readonly CableWaypoint[]) => void;
  /**
   * Aktualisiert die manuell gezogenen Wegpunkte einer Leitung, normalisiert
   * kollineare Zwischenpunkte, fixiert die Leitung (`intent: 'locked'`,
   * `locked: true`) und schreibt genau einen Undo-Schritt.
   */
  setEdgeLockedWaypoints: (id: string, lockedWaypoints: readonly CableWaypoint[]) => void;
  /**
   * AUDIT DOM-001: AC-Schutzorgan an einer AC-Kante ändern
   * (Bauform/Charakteristik/Abschaltvermögen nach IEC 60898-1).
   * `undefined` setzt das Feld zurück (kein Stempel mehr).
   */
  handleChangeAcProtection: (id: string, acProtection: CableEdgeData['acProtection']) => void;
  /**
   * AUDIT ELE-004: Position der Sicherung entlang der Kante in Metern ab
   * Batteriepol — Grundlage der 20-cm-Regel in collectEdgeErrors.
   */
  handleChangeFuseOffset: (id: string, fuseOffset: number) => void;
  /**
   * Wendet ausgewählte Auto-Fix-Kanten-Patches atomar in einem einzigen
   * Undo-Schritt an. Sperrt bei `readOnlyShare`, validiert Zahlenfelder und
   * leert `i2A` bei geändertem `fuseSize`. Gibt die Anzahl geänderter Kanten zurück.
   */
  applyAutoFixPlan: (patches: readonly AutoFixEdgePatch[]) => number;

  /**
   * Bewertet eine geplante Verbindung gegen den aktiven Modus, Knoten und
   * Kanten und liefert bei Ablehnung den konkreten Regelgrund.
   */
  evaluateConnection: (
    connection: Connection | Edge<CableEdgeData>,
    options?: { ignoreEdgeId?: string }
  ) => ConnectionEvaluation;
  /**
   * v12: React Flow prüft mit `IsValidConnection<EdgeType>` — der Callback
   * bekommt beim Verschieben eines Kantenendes die bestehende Kante statt
   * einer reinen `Connection`. Beide Formen tragen source/target/Handles.
   */
  isValidConnection: (connection: Connection | Edge<CableEdgeData>) => boolean;
  onConnect: (connection: Connection) => void;
  /**
   * Hängt eine bestehende elektrische oder Wasser-Leitung zerstörungsfrei an
   * einen neuen Quell- oder Zielanschluss um (UX-009). Behält Kanten-ID und
   * konfigurierte Kabeldaten bei und erzeugt bei No-Op keinen History-Eintrag.
   */
  reconnectEdge: (edgeId: string, newConnection: Connection) => ReconnectEdgeResult;
  autoWireSystem: () => void;
  /**
   * AUTO-WIRE-REVIEW (Spec #29): Berechnet den Auto-Wire-Vorschlag, wendet
   * ihn aber NOCH NICHT an. Stattdessen liegt der Vorschlag als Preview
   * im Store; der Nutzer sieht im Review-Dialog, was passiert (sichere
   * Verbindungen, Konflikte, Fragen), und entscheidet per Apply/Cancel.
   */
  previewAutoWire: () => void;
  applyAutoWirePreview: () => void;
  dismissAutoWirePreview: () => void;
  autoWirePreview: {
    nodes: PlannerFlowNode[];
    edges: Edge<CableEdgeData>[];
    report: AutoWireReport;
    previousEdgeCount: number;
    previousNodeCount: number;
  } | null;
  /**
   * ELK-Strukturierung nach dem automatischen Verbinden (Wunsch 2026-09-28:
   * „Automatisch verbinden soll auch nach ELK strukturiert werden").
   *
   * Wartet auf die Messung: Ein frisch erzeugtes Bauteil hat noch keine
   * Kartenbox; ELK würde mit den Engine-Defaults (120 × 80) rechnen und Karten
   * übereinanderlegen. Der Aufrufer (FlowCanvas) startet den Lauf, sobald der
   * Store für alle Knoten gemessene Maße kennt — siehe `autoStructurePending`.
   *
   * Ohne eigenen Undo-Schritt: Der Snapshot VOR dem Verbinden steht bereits in
   * `historyPast`; ein Undo macht Verbinden UND Strukturieren zusammen
   * rückgängig.
   */
  structureAutoWiring: () => Promise<void>;
  /**
   * Steht nach `autoWireSystem()` auf `true`, bis die ELK-Strukturierung
   * gelaufen ist (oder verworfen wurde — Undo, Template, anderes Layout).
   */
  autoStructurePending: boolean;
  /**
   * Steht nach dem Laden einer offiziellen Vorlage auf `true`, bis die
   * ELK-Strukturierung gelaufen ist. Getrennt von `autoStructurePending`, weil
   * der Starter-Fingerprint eine fertig strukturierte Vorlage erkennen muss —
   * ein noch nicht strukturierter Zwischenstand wäre sonst schon „Starter“.
   */
  templateStructurePending: boolean;
  /** Zuletzt geladene Vorlagen-ID (nicht persistiert; z. B. als Titel-Quelle im Pinterest-Pin-Export). */
  activeTemplateId: string | null;
  onLayout: () => void;
  /**
   * ELK-Layout (ADR 0018): globaler Layout-Pass für Knotenpositionen.
   * Ergebnis ist transparent — `engine` sagt, ob ELK gelaufen ist oder der
   * Dagre-Fallback; `applied: false` bei leerem Plan, veralteter Anfrage
   * (letzte Anfrage gewinnt) oder bei Versagen beider Engines.
   */
  onLayoutV2: () => Promise<LayoutV2Outcome>;
  onDrop: (
    event: React.DragEvent,
    screenToFlowPosition: (client: { x: number; y: number }) => { x: number; y: number }
  ) => void;
  onCustomDrop: (
    event: Event,
    screenToFlowPosition: (client: { x: number; y: number }) => { x: number; y: number }
  ) => void;
  addNode: (
    type: string,
    label: string,
    position: { x: number; y: number },
    watts?: number,
    initialData?: NodeDataPatch,
    options?: { select?: boolean }
  ) => void;
  /**
   * Übernimmt vorgemerkte Rechner-/Dach-Ergebnisse atomar in den Schaltplan
   * (aktualisiert passende Knoten oder legt fehlende kollisionsfrei an) und
   * schreibt genau einen Undo-Snapshot in die Historie.
   */
  applySizingHandoff: (
    handoff: SizingHandoffState,
    fallbackCalculatedSolarWatts?: number,
    options?: ApplySizingHandoffOptions
  ) => SizingHandoffApplyResult;
  /** Lädt eine offizielle Vorlage über den Auto-Wire-Pfad; `false`, wenn sie nicht ersetzt werden durfte. */
  applyTemplate: (
    templateId: string,
    options?: {
      vehicleTemplateId?: string | null;
    }
  ) => boolean;
  /**
   * Erzeugt einen individuellen Plan aus einer synthetisierten Knotenliste über
   * denselben Auto-Wire- und ELK-Strukturpfad wie Vorlagen (ein Undo-Eintrag).
   * Gibt `false` zurück, wenn die Liste leer ist oder fixierte Leitungen das
   * Ersetzen blockieren.
   */
  applyCustomPlan: (
    nodes: PlannerFlowNode[],
    options?: {
      vehicleTemplateId?: string | null;
      edges?: Edge<CableEdgeData>[];
    }
  ) => boolean;
  /**
   * Kumulierter Spannungsfall bis zu einem Knoten — in Volt (typsicher).
   * Aufrufer, die weiterhin mit `number` rechnen, funktionieren unverändert,
   * weil `Volts` zur Laufzeit eine Zahl ist.
   */
  calculatePathVoltageDrop: (
    targetNodeId: string,
    customNodes?: PlannerFlowNode[],
    customEdges?: Edge<CableEdgeData>[],
    domain?: VoltageDropDomain
  ) => Volts;
  isLayoutPending: boolean;
  setIsLayoutPending: (pending: boolean) => void;

  historyPast: GraphSnapshot[];
  historyFuture: GraphSnapshot[];
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  clearPlan: () => void;
  /**
   * Isolierter Nur-Lese-Modus für geteilte Pläne (`#plan=…&view=ro`).
   * Nicht persistiert: `PLANNER_STORAGE_KEY` und IndexedDB bleiben unberührt.
   */
  readOnlyShare: boolean;
  /** Dekodierter Inhalt des aktuell betrachteten Nur-Lese-Plans (für „Als Kopie bearbeiten“). */
  readOnlySharePlan: ImportedProjectPlan | null;
  /** Gesicherter Nutzerplan im Arbeitsspeicher für „Zurück zu meinem Plan“. */
  readOnlyShareBackup: ReadOnlyShareBackup | null;
  /** Lädt einen geteilten Plan in eine isolierte, nicht persistierte Nur-Lese-Sitzung. */
  enterReadOnlyShare: (plan: ImportedProjectPlan) => void;
  /** Beendet den Nur-Lese-Modus und stellt den unveränderten Nutzerplan wieder her. */
  exitReadOnlyShare: () => void;
  /**
   * Überführt den aktuell angezeigten Nur-Lese-Plan im Fallback-Modus (ohne IndexedDB)
   * als rückgängig machbare Kopie in den bearbeitbaren Editor.
   */
  promoteReadOnlyShareToEditable: () => void;

  /**
   * Ersetzt den Planinhalt durch eine geprüfte Projektdatei (siehe
   * `store/projectFile.ts`). Undo-fähig. Gibt `false` zurück, wenn der Import
   * wegen fest verdrahteter Leitungen abgelehnt wurde (Meldung im Store).
   */
  importProject: (plan: ImportedProjectPlan) => boolean;
}

/** Gesicherter In-Memory-Stand des Nutzerplans während einer Nur-Lese-Sitzung. */
export interface ReadOnlyShareBackup {
  viewMode: 'electric' | 'water';
  season: 'summer' | 'winter';
  energyBalanceRegionId: SolarRegionId;
  energyBalanceMonth: SolarMonth | null;
  nodes: PlannerFlowNode[];
  edges: Edge<CableEdgeData>[];
  waterNodes: PlannerFlowNode[];
  waterEdges: PlannerWaterEdge[];
  historyPast: GraphSnapshot[];
  historyFuture: GraphSnapshot[];
  canUndo: boolean;
  canRedo: boolean;
  lockedMutationErrors: readonly PlannerError[];
}

/** Der Teil einer geprüften Projektdatei, den der Store übernimmt. */
export interface ImportedProjectPlan {
  viewMode: 'electric' | 'water';
  season: 'summer' | 'winter';
  energyBalanceRegionId?: SolarRegionId;
  energyBalanceMonth?: SolarMonth | null;
  nodes: PlannerFlowNode[];
  edges: Edge<CableEdgeData>[];
  waterNodes: PlannerFlowNode[];
  waterEdges: PlannerWaterEdge[];
}

/**
 * State-Creator mit persist-Middleware, der einen Slice beiträgt.
 */
export type PlannerSlice<T> = import('zustand').StateCreator<
  PlannerState,
  [['zustand/persist', unknown]],
  [],
  T
>;
