'use client';

import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  Background,
  ReactFlowProvider,
  useReactFlow,
  type FitViewOptions,
  type Node,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { useUnmountFocusHandoff } from '@/components/ui/useUnmountFocusHandoff';
import { cn } from '@/lib/utils';
import { DACH_ONBOARDING_DISMISSED_KEY } from '@/lib/storageKeys';
import { readSavedVehicleTemplateId, writeSavedVehicleTemplateId } from '@/lib/onboardingPlan';
import { evaluateRoofSolarTarget, type RoofSolarPlacementPlan } from '@/lib/roofSolarTarget';
import { useAppStore } from '@/lib/store';
import { vehicleTemplates, DEFAULT_VEHICLE_TEMPLATE } from '@/lib/vehicleTemplates';
import { useDachNodes } from './hooks/useDachNodes';
import { DachHandoffCard, DachPanel, DachSelectedNodeEditor } from './components/DachPanel';
import { useMediaQuery } from '@/components/planner/hooks/useMediaCapabilities';
import { LocalizedFlowControls } from '@/components/planner/ui/LocalizedFlowControls';
import { usePhoneSheetFocus } from '@/components/planner/ui/usePhoneSheetFocus';
import RoofBackgroundNode from '@/components/nodes/RoofBackgroundNode';
import RoofSolarNode from '@/components/nodes/RoofSolarNode';
import RoofWindowNode from '@/components/nodes/RoofWindowNode';
import { type RoofNodeData } from '@/components/nodes/types';
import { SAFE_MARGINS } from './validation';
import { withBauteilAria } from '@/components/planner/utils/bauteilAria';
import { track } from '@/components/analytics/Analytics';
import {
  Plus,
  AlertTriangle,
  CheckCircle2,
  Info,
  X as XIcon,
  SlidersHorizontal,
  ArrowRight,
  Zap,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';

const COMPACT_VIEWPORT_QUERY = '(max-width: 1023px)';

const DACH_FIT_VIEW_OPTIONS: FitViewOptions = {
  padding: {
    top: '88px',
    bottom: '56px',
    left: '24px',
    right: '24px',
  },
};

const nodeTypes = {
  roofBackground: RoofBackgroundNode,
  roofSolar: RoofSolarNode,
  roofWindow: RoofWindowNode,
};

type MobileSheetTab = 'components' | 'editor' | 'handoff' | 'warnings';

/** Berechnet einen laienverständlichen Text, wenn ein Node außerhalb der Safe
 *  Zone liegt. Rein anzeigend – die Regel-Logik in validation.ts bleibt
 *  unverändert. */
function describeOverrun(node: Node<RoofNodeData>, roofWidthCm: number, roofHeightCm: number): string | null {
  if (!node.data?.isInvalid) return null;
  if (node.type !== 'roofSolar' && node.type !== 'roofWindow') return null;

  const xCm = Math.round(node.position.x / 2);
  const yCm = Math.round(node.position.y / 2);
  const widthCm = Math.round(node.data.width ?? 0);
  const heightCm = Math.round(node.data.height ?? 0);

  const overruns: string[] = [];
  const overFront = SAFE_MARGINS.front - yCm;
  if (overFront > 0)
    overruns.push(`${overFront} cm über die vordere Kante (min. ${SAFE_MARGINS.front} cm Abstand)`);
  const overRear = yCm + heightCm - (roofHeightCm - SAFE_MARGINS.rear);
  if (overRear > 0) overruns.push(`${overRear} cm über die hintere Kante (min. ${SAFE_MARGINS.rear} cm)`);
  const overLeft = SAFE_MARGINS.left - xCm;
  if (overLeft > 0) overruns.push(`${overLeft} cm über die linke Kante (min. ${SAFE_MARGINS.left} cm)`);
  const overRight = xCm + widthCm - (roofWidthCm - SAFE_MARGINS.right);
  if (overRight > 0) overruns.push(`${overRight} cm über die rechte Kante (min. ${SAFE_MARGINS.right} cm)`);

  if (overruns.length === 0) return 'liegt außerhalb der Safe Zone';
  const label = node.data.label || (node.type === 'roofSolar' ? 'Solarpanel' : 'Dachfenster');
  return `${label} ragt ${overruns.join(', ')}.`;
}

function isPlacedRoofNode(node: Node<RoofNodeData>): boolean {
  return node.type === 'roofSolar' || node.type === 'roofWindow';
}

function getRoofNodeLabel(node: Node<RoofNodeData>): string {
  return node.data?.label || (node.type === 'roofSolar' ? 'Solarpanel' : 'Dachfenster');
}

function trackDachUsed(): void {
  if (typeof window === 'undefined') return;
  track('calc_used', { calc_name: 'dach', page_path: window.location.pathname });
}

function DachPlanerCanvas() {
  const [selectedVehicleId, setSelectedVehicleId] = useState(DEFAULT_VEHICLE_TEMPLATE.id);
  const [onboardingOpen, setOnboardingOpen] = useState(true);
  const [activeMobileSheet, setActiveMobileSheet] = useState<MobileSheetTab | null>(null);
  const isCompactViewport = useMediaQuery(COMPACT_VIEWPORT_QUERY);

  const selectedVehicle = useMemo(
    () => vehicleTemplates.find((v) => v.id === selectedVehicleId) ?? DEFAULT_VEHICLE_TEMPLATE,
    [selectedVehicleId]
  );

  const {
    nodes,
    setNodes,
    onNodesChange,
    selectedNode,
    updateSelectedNodeWatts,
    updateSelectedNodeWidth,
    updateSelectedNodeHeight,
    updateSelectedNodePosition,
    nudgeSelectedNode,
    deleteSelectedNode,
    totalRoofSolarWatts,
    hasCustomSolarLayout,
    placeSolarTargetPanels,
    validateNodes,
    onNodeResize,
    resetToDefaults,
  } = useDachNodes(selectedVehicle, setSelectedVehicleId);

  const sizingHandoff = useAppStore((state) => state.sizingHandoff);
  const solarTarget = sizingHandoff?.solar;
  const [statusAnnouncement, setStatusAnnouncement] = useState('');
  const [dismissedSolarUpdatedAt, setDismissedSolarUpdatedAt] = useState<number | null>(null);
  const [confirmReplaceOpen, setConfirmReplaceOpen] = useState(false);
  const [placementFeedback, setPlacementFeedback] = useState<{
    vehicleId: string;
    plan: RoofSolarPlacementPlan;
  } | null>(null);

  const solarTargetProgress = useMemo(
    () => (solarTarget ? evaluateRoofSolarTarget(solarTarget, totalRoofSolarWatts) : null),
    [solarTarget, totalRoofSolarWatts]
  );

  const showSolarTargetBanner = Boolean(
    solarTarget && solarTargetProgress && dismissedSolarUpdatedAt !== solarTarget.updatedAt
  );

  const activePlacementFeedback =
    placementFeedback && placementFeedback.vehicleId === selectedVehicleId ? placementFeedback.plan : null;

  // Hydrate vehicle from URL (?vehicle=) or shared planner profile after mount
  // to avoid SSR/client hydration mismatches.
  useEffect(() => {
    try {
      if (window.localStorage.getItem(DACH_ONBOARDING_DISMISSED_KEY) === '1') {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR-safe onboarding dismissal hydration from localStorage
        setOnboardingOpen(false);
      }
    } catch {
      // Speicher im Privatmodus ggf. blockiert — Banner verhält sich ohne Persistenz normal.
    }

    const param = new URLSearchParams(window.location.search).get('vehicle');
    if (param && vehicleTemplates.some((v) => v.id === param)) {
      setSelectedVehicleId(param);
      return;
    }
    const saved = readSavedVehicleTemplateId();
    if (saved) {
      setSelectedVehicleId(saved);
    }
  }, []);

  const handleSelectVehicle = useCallback((vehicleId: string) => {
    setSelectedVehicleId(vehicleId);
    writeSavedVehicleTemplateId(vehicleId);
    setConfirmReplaceOpen(false);
    setPlacementFeedback(null);
    trackDachUsed();
  }, []);

  const executePlaceSolarTarget = useCallback(() => {
    if (!solarTarget) return;
    const plan = placeSolarTargetPanels(solarTarget);
    setConfirmReplaceOpen(false);
    setPlacementFeedback({ vehicleId: selectedVehicleId, plan });
    if (plan.fitsAll) {
      setStatusAnnouncement(
        `${plan.placedCount} ${plan.placedCount === 1 ? 'Solarmodul' : 'Solarmodule'} (${plan.placedWatts} Wp) wurden in der Safe Zone platziert.`
      );
    } else if (plan.placedCount === 0) {
      setStatusAnnouncement(
        `Auf dem gewählten Fahrzeugdach passt kein Modul (${plan.targetWatts} Wp Ziel) ohne Überlappung in die Safe Zone.`
      );
    } else {
      setStatusAnnouncement(
        `Auf dem gewählten Fahrzeugdach passen nur ${plan.placedCount} von ${plan.requestedCount} Modulen (${plan.placedWatts} Wp statt ${plan.targetWatts} Wp) ohne Überlappung in die Safe Zone.`
      );
    }
    trackDachUsed();
  }, [placeSolarTargetPanels, selectedVehicleId, solarTarget]);

  const replaceConfirmPrompt = solarTargetProgress
    ? `Vorhandene Solarmodule durch ${solarTargetProgress.panelCount} × ${solarTargetProgress.panelWatts} Wp ersetzen? Dachfenster bleiben erhalten.`
    : '';

  const handleRequestPlaceSolarTarget = useCallback(() => {
    if (!solarTarget) return;
    if (hasCustomSolarLayout) {
      setConfirmReplaceOpen(true);
      if (replaceConfirmPrompt) {
        setStatusAnnouncement(replaceConfirmPrompt);
      }
      return;
    }
    executePlaceSolarTarget();
  }, [executePlaceSolarTarget, hasCustomSolarLayout, replaceConfirmPrompt, solarTarget]);

  const { screenToFlowPosition } = useReactFlow();
  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const desktopSidebarRef = useRef<HTMLElement>(null);
  const placeTargetPanelsButtonRef = useRef<HTMLButtonElement>(null);
  const nextNodeSeqRef = useRef(0);
  const pendingDeleteFocusRef = useRef<{ nextNodeId: string | null } | null>(null);
  const [deleteFocusSeq, setDeleteFocusSeq] = useState(0);

  const roofWidthCm = Math.round(selectedVehicle.roofWidth * 100);
  const roofHeightCm = Math.round(selectedVehicle.roofLength * 100);

  const invalidNodes = useMemo(
    () => nodes.filter((n) => n.data?.isInvalid && (n.type === 'roofSolar' || n.type === 'roofWindow')),
    [nodes]
  );

  const invalidOverrunItems = useMemo(
    () =>
      invalidNodes
        .map((n) => ({
          id: n.id,
          text: describeOverrun(n, roofWidthCm, roofHeightCm),
        }))
        .filter((item): item is { id: string; text: string } => Boolean(item.text)),
    [invalidNodes, roofWidthCm, roofHeightCm]
  );

  const overlappingNodes = useMemo(
    () => nodes.filter((n) => n.data?.isOverlapping && (n.type === 'roofSolar' || n.type === 'roofWindow')),
    [nodes]
  );

  const totalWarningCount = invalidNodes.length + overlappingNodes.length;
  const hasCriticalWarnings = invalidNodes.length > 0;
  const mobileWarningSummary = useMemo(() => {
    if (totalWarningCount === 0) return '';
    const countLabel = `${totalWarningCount} ${totalWarningCount === 1 ? 'Hinweis' : 'Hinweise'}`;
    if (invalidNodes.length > 0 && overlappingNodes.length > 0) {
      return `${countLabel} · Safe Zone & Überlappung`;
    }
    if (invalidNodes.length > 0) {
      return `${countLabel} · Safe Zone`;
    }
    return `${countLabel} · Überlappung`;
  }, [invalidNodes.length, overlappingNodes.length, totalWarningCount]);

  const placementCount = useMemo(
    () => nodes.filter((n) => n.type === 'roofSolar' || n.type === 'roofWindow').length,
    [nodes]
  );

  const validSolarPanelCount = useMemo(
    () => nodes.filter((n) => n.type === 'roofSolar' && !n.data?.isInvalid).length,
    [nodes]
  );

  // §3.6: Auch der Dachplaner malt React-Flow-Knoten — Name und
  // Rollenbeschreibung gehören an den Knoten, nicht an die Karte.
  const benannteNodes = useMemo(() => nodes.map((node) => withBauteilAria(node)), [nodes]);

  // Onboarding schließt automatisch, sobald der Nutzer platziert hat.
  // AUDIT T1 (react-hooks/set-state-in-effect): Der Abgleich läuft zur
  // Render-Zeit — ein setState im Effekt erzwingt einen zweiten Commit.
  const [syncedPlacementCount, setSyncedPlacementCount] = useState(placementCount);
  if (syncedPlacementCount !== placementCount) {
    setSyncedPlacementCount(placementCount);
    if (placementCount > 0) setOnboardingOpen(false);
  }

  // Kompakt-Ansicht (< lg): Warnungs-Übergänge zur Render-Zeit verfolgen, damit
  // Entwarnung nur nach echten Warnungen angesagt wird (WCAG 4.1.3 / ARIA19 & ARIA22).
  const [syncedWarningCount, setSyncedWarningCount] = useState(totalWarningCount);
  const [compactWarningRecoveryText, setCompactWarningRecoveryText] = useState('');
  if (syncedWarningCount !== totalWarningCount) {
    const hadWarnings = syncedWarningCount > 0;
    setSyncedWarningCount(totalWarningCount);
    if (hadWarnings && totalWarningCount === 0 && placementCount > 0 && activeMobileSheet !== 'warnings') {
      setCompactWarningRecoveryText('Alle Elemente liegen sicher und ohne Überlappung in der Safe Zone.');
    } else if (totalWarningCount > 0 || placementCount === 0) {
      setCompactWarningRecoveryText('');
    }
  }

  const compactWarningAlertText =
    totalWarningCount > 0 && activeMobileSheet !== 'warnings' ? `Dachprüfung: ${mobileWarningSummary}.` : '';
  const displayedCompactWarningRecoveryText =
    placementCount > 0 && totalWarningCount === 0 && activeMobileSheet !== 'warnings'
      ? compactWarningRecoveryText
      : '';

  const announceNodeAdded = useCallback((label: string, nextCount: number) => {
    setStatusAnnouncement(
      `${label} wurde auf das Dach gesetzt. ${nextCount} ${nextCount === 1 ? 'Element' : 'Elemente'} auf dem Dach.`
    );
  }, []);

  const addNode = useCallback(
    (type: 'roofSolar' | 'roofWindow') => {
      const isSolar = type === 'roofSolar';
      const label = isSolar ? 'Solarpanel' : 'Dachfenster';
      const widthPx = isSolar ? 200 : 80;
      const heightPx = isSolar ? 120 : 80;

      // Position innerhalb der Safe Zone gegen die aktuellen Dachmaße klemmen,
      // damit wiederholtes Hinzufügen keine Kantenüberschreitungen erzeugt.
      const roofWidthPx = selectedVehicle.roofWidth * 200;
      const roofLengthPx = selectedVehicle.roofLength * 200;
      const safeMinX = SAFE_MARGINS.left * 2;
      const safeMaxX = roofWidthPx - SAFE_MARGINS.right * 2;
      const safeMinY = SAFE_MARGINS.front * 2;
      const safeMaxY = roofLengthPx - SAFE_MARGINS.rear * 2;
      const maxX = Math.max(safeMinX, safeMaxX - widthPx);
      const maxY = Math.max(safeMinY, safeMaxY - heightPx);

      const stepPx = 20;
      const existing = nodes.filter((n) => n.type === type).length;
      const rangeX = maxX - safeMinX;
      const rangeY = maxY - safeMinY;
      const stepsX = Math.floor(rangeX / stepPx) + 1;
      const stepsY = Math.floor(rangeY / stepPx) + 1;
      const offsetX = (existing % stepsX) * stepPx;
      const offsetY = (existing % stepsY) * stepPx;
      const startX = Math.min(maxX, Math.max(safeMinX, safeMinX + offsetX));
      const startY = Math.min(maxY, Math.max(safeMinY, safeMinY + offsetY));

      const newNode: Node<RoofNodeData> = {
        id: `${type}-${Date.now()}-${nextNodeSeqRef.current++}`,
        type,
        position: { x: startX, y: startY },
        selected: true,
        width: widthPx,
        height: heightPx,
        style: { width: widthPx, height: heightPx },
        data: {
          label,
          watts: isSolar ? 200 : undefined,
          width: isSolar ? 100 : 40,
          height: isSolar ? 60 : 40,
          onNodeResize,
        },
      };
      setNodes((nds) =>
        validateNodes([...nds.map((n) => (n.selected ? { ...n, selected: false } : n)), newNode])
      );
      announceNodeAdded(label, placementCount + 1);
      if (isCompactViewport) {
        setActiveMobileSheet(null);
      }
      trackDachUsed();
    },
    [
      announceNodeAdded,
      isCompactViewport,
      nodes,
      onNodeResize,
      placementCount,
      selectedVehicle,
      setNodes,
      validateNodes,
    ]
  );

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const type = event.dataTransfer.getData('application/reactflow');
      if (type !== 'roofSolar' && type !== 'roofWindow') return;

      const isSolar = type === 'roofSolar';
      const label = isSolar ? 'Solarpanel' : 'Dachfenster';
      const widthPx = isSolar ? 200 : 80;
      const heightPx = isSolar ? 120 : 80;
      const flowPosition = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });
      const position = {
        x: flowPosition.x - widthPx / 2,
        y: flowPosition.y - heightPx / 2,
      };

      const newNode: Node<RoofNodeData> = {
        id: `${type}-${Date.now()}-${nextNodeSeqRef.current++}`,
        type,
        position,
        width: widthPx,
        height: heightPx,
        style: { width: widthPx, height: heightPx },
        data: {
          label,
          watts: isSolar ? 200 : undefined,
          width: isSolar ? 100 : 40,
          height: isSolar ? 60 : 40,
          onNodeResize,
        },
      };

      setNodes((nds) => validateNodes([...nds, newNode]));
      announceNodeAdded(label, placementCount + 1);
      trackDachUsed();
    },
    [announceNodeAdded, onNodeResize, placementCount, screenToFlowPosition, setNodes, validateNodes]
  );

  const handleResetCanvas = useCallback(
    (resetBoundary: () => void) => {
      setSelectedVehicleId(DEFAULT_VEHICLE_TEMPLATE.id);
      writeSavedVehicleTemplateId(DEFAULT_VEHICLE_TEMPLATE.id);
      resetToDefaults(DEFAULT_VEHICLE_TEMPLATE);
      resetBoundary();
    },
    [resetToDefaults]
  );

  const onDragStart = (event: React.DragEvent, nodeType: string) => {
    event.dataTransfer.setData('application/reactflow', nodeType);
    event.dataTransfer.effectAllowed = 'move';
  };

  const mobileSheetRef = useRef<HTMLDivElement>(null);
  const mobileDockTriggerRefs = useRef<Record<MobileSheetTab, HTMLButtonElement | null>>({
    components: null,
    editor: null,
    handoff: null,
    warnings: null,
  });
  const lastOpenedMobileSheetRef = useRef<MobileSheetTab | null>(null);

  const toggleMobileSheet = useCallback((tab: MobileSheetTab) => {
    lastOpenedMobileSheetRef.current = tab;
    setActiveMobileSheet((current) => (current === tab ? null : tab));
  }, []);

  const closeMobileSheet = useCallback(() => {
    setActiveMobileSheet(null);
  }, []);

  const handlePostDelete = useCallback(
    (
      deletedNodes: Node<RoofNodeData>[],
      remainingPlacedNodes: Node<RoofNodeData>[],
      options?: { closeMobileEditorSheet?: boolean }
    ) => {
      const deletedPlacedNodes = deletedNodes.filter(isPlacedRoofNode);
      if (deletedPlacedNodes.length === 0) return;

      const remainingCount = remainingPlacedNodes.length;
      const remainingSuffix =
        remainingCount === 0
          ? 'Keine Elemente mehr auf dem Dach.'
          : `Noch ${remainingCount} ${remainingCount === 1 ? 'Element' : 'Elemente'} auf dem Dach.`;

      if (deletedPlacedNodes.length === 1) {
        const label = getRoofNodeLabel(deletedPlacedNodes[0]!);
        setStatusAnnouncement(`${label} wurde entfernt. ${remainingSuffix}`);
      } else {
        setStatusAnnouncement(`${deletedPlacedNodes.length} Elemente wurden entfernt. ${remainingSuffix}`);
      }

      if (isCompactViewport && activeMobileSheet !== null) {
        if (options?.closeMobileEditorSheet) {
          lastOpenedMobileSheetRef.current = 'editor';
        }
        setActiveMobileSheet(null);
        return;
      }

      pendingDeleteFocusRef.current = {
        nextNodeId: remainingPlacedNodes[0]?.id ?? null,
      };
      setDeleteFocusSeq((seq) => seq + 1);
    },
    [activeMobileSheet, isCompactViewport]
  );

  const handleDeleteSelectedNode = useCallback(() => {
    if (!selectedNode) return;
    const remainingPlacedNodes = nodes.filter((n) => n.id !== selectedNode.id && isPlacedRoofNode(n));

    deleteSelectedNode();
    trackDachUsed();
    handlePostDelete([selectedNode], remainingPlacedNodes, { closeMobileEditorSheet: true });
  }, [deleteSelectedNode, handlePostDelete, nodes, selectedNode]);

  const handleNodesDelete = useCallback(
    (deletedNodes: Node<RoofNodeData>[]) => {
      const deletedPlacedNodes = deletedNodes.filter(isPlacedRoofNode);
      if (deletedPlacedNodes.length === 0) return;

      const deletedIds = new Set(deletedPlacedNodes.map((n) => n.id));
      const remainingPlacedNodes = nodes.filter((n) => isPlacedRoofNode(n) && !deletedIds.has(n.id));

      trackDachUsed();
      handlePostDelete(deletedPlacedNodes, remainingPlacedNodes);
    },
    [handlePostDelete, nodes]
  );

  useEffect(() => {
    if (deleteFocusSeq === 0) return;
    const pending = pendingDeleteFocusRef.current;
    if (!pending) return;
    pendingDeleteFocusRef.current = null;

    if (pending.nextNodeId && reactFlowWrapper.current) {
      const nodeElements = reactFlowWrapper.current.querySelectorAll<HTMLElement>('.react-flow__node');
      const nextNodeEl = Array.from(nodeElements).find((el) => el.dataset.id === pending.nextNodeId);
      if (nextNodeEl?.isConnected) {
        nextNodeEl.focus({ preventScroll: true });
        return;
      }
    }

    if (isCompactViewport) {
      if (mobileDockTriggerRefs.current.components?.isConnected) {
        mobileDockTriggerRefs.current.components.focus({ preventScroll: true });
      }
      return;
    }

    if (desktopSidebarRef.current?.isConnected) {
      desktopSidebarRef.current.focus({ preventScroll: true });
    }
  }, [deleteFocusSeq, isCompactViewport]);

  const resolveVehicleSelectReturnFocus = useCallback((): HTMLElement | null => {
    if (typeof document !== 'undefined') {
      const vehicleSelect = document.getElementById('dach-vehicle-select');
      if (vehicleSelect instanceof HTMLElement && !vehicleSelect.hasAttribute('disabled')) {
        return vehicleSelect;
      }
    }
    return desktopSidebarRef.current;
  }, []);

  const { triggerRef: dismissSolarTargetButtonRef, wrapAction: wrapDismissSolarTargetAction } =
    useUnmountFocusHandoff<HTMLButtonElement>({
      visible: showSolarTargetBanner,
      resolveReturnFocus: resolveVehicleSelectReturnFocus,
    });
  const handleDismissSolarTarget = wrapDismissSolarTargetAction(() => {
    if (!solarTarget) return;
    setDismissedSolarUpdatedAt(solarTarget.updatedAt);
    setConfirmReplaceOpen(false);
  });

  const { triggerRef: replaceSolarConfirmRef, wrapAction: wrapReplaceSolarConfirmAction } =
    useUnmountFocusHandoff<HTMLDivElement>({
      visible: showSolarTargetBanner && confirmReplaceOpen,
      resolveReturnFocus: () => {
        const placeButton = placeTargetPanelsButtonRef.current;
        if (placeButton?.isConnected && !placeButton.hasAttribute('disabled')) {
          return placeButton;
        }
        return resolveVehicleSelectReturnFocus();
      },
    });
  const handleCancelReplaceSolar = wrapReplaceSolarConfirmAction(() => {
    setConfirmReplaceOpen(false);
    setStatusAnnouncement('Ersetzen der Solarmodule abgebrochen.');
  });
  const handleConfirmReplaceSolar = wrapReplaceSolarConfirmAction(executePlaceSolarTarget);

  const isMobileSheetOpen = isCompactViewport && activeMobileSheet !== null;
  const showOnboardingBanner = onboardingOpen && placementCount === 0;
  const { triggerRef: dismissOnboardingButtonRef, wrapAction: wrapDismissOnboardingAction } =
    useUnmountFocusHandoff<HTMLButtonElement>({
      visible: showOnboardingBanner,
      resolveReturnFocus: resolveVehicleSelectReturnFocus,
    });
  const handleDismissOnboarding = wrapDismissOnboardingAction(() => {
    setOnboardingOpen(false);
    try {
      window.localStorage.setItem(DACH_ONBOARDING_DISMISSED_KEY, '1');
    } catch {
      // Speicher im Privatmodus ggf. blockiert — kein Abbruch.
    }
  });

  usePhoneSheetFocus({
    open: isMobileSheetOpen,
    focusKey: activeMobileSheet,
    sheetRef: mobileSheetRef,
    onClose: closeMobileSheet,
    returnFocusTo: () => {
      const tab = lastOpenedMobileSheetRef.current;
      const trigger = tab ? mobileDockTriggerRefs.current[tab] : null;
      if (trigger?.isConnected) return trigger;
      return mobileDockTriggerRefs.current.components;
    },
  });

  const vehicleSelectBlock = (
    <div className="space-y-2">
      <Label htmlFor="dach-vehicle-select" className="kicker text-ink-soft">
        Fahrzeug Modell
      </Label>
      <NativeSelect
        id="dach-vehicle-select"
        aria-label="Fahrzeug Modell"
        value={selectedVehicleId}
        onChange={(event) => {
          const val = event.target.value;
          if (!val) return;
          handleSelectVehicle(val);
        }}
        className="h-11 w-full border-control-border bg-bone text-[13px] font-medium lg:h-12"
      >
        {vehicleTemplates.map((vehicle) => (
          <option key={vehicle.id} value={vehicle.id}>
            {vehicle.brand} {vehicle.model} {vehicle.version}
          </option>
        ))}
      </NativeSelect>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <p className="caption-xs text-ink-soft">
          Nutzbare Dachfläche:{' '}
          <strong className="text-ink">
            {roofWidthCm} × {roofHeightCm} cm
          </strong>
        </p>
        <p className="caption-xs text-ink-soft">Mit Fahrzeugprofil synchronisiert</p>
      </div>
    </div>
  );

  const componentPickerCards = (
    <div className="space-y-3">
      {/* Solarpanel-Karte: Drag + Tap-to-place-Button */}
      <div
        className="cursor-grab border border-rule bg-paper p-3 text-sm font-medium text-ink transition-colors hover:border-copper"
        draggable
        onDragStart={(e) => onDragStart(e, 'roofSolar')}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div>Solarpanel</div>
            <div className="caption-xs measure whitespace-nowrap text-copper">200 W · 100 × 60 cm</div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => addNode('roofSolar')}
            aria-label="Solarpanel aufs Dach setzen"
            className="min-h-11 shrink-0 gap-1.5 border-copper text-copper hover:bg-paper"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            Aufs Dach
          </Button>
        </div>
        <p className="caption-xs mt-2 text-ink-soft">Ziehen oder tippen — auf Mobilgeräten nur der Button.</p>
      </div>

      {/* Dachfenster-Karte */}
      <div
        className="cursor-grab border border-rule bg-paper p-3 text-sm font-medium text-ink transition-colors hover:border-warn-info"
        draggable
        onDragStart={(e) => onDragStart(e, 'roofWindow')}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div>Dachfenster</div>
            <div className="caption-xs measure text-warn-info">40 × 40 cm</div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => addNode('roofWindow')}
            aria-label="Dachfenster aufs Dach setzen"
            className="min-h-11 shrink-0 gap-1.5 border-warn-info text-warn-info hover:bg-paper"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            Aufs Dach
          </Button>
        </div>
      </div>
    </div>
  );

  const validationStatusBlock = (
    <>
      {/* Validierungsliste */}
      {invalidOverrunItems.length > 0 && (
        <div className="space-y-2" role="alert">
          <h2 className="kicker flex items-center gap-2 text-sm leading-none font-medium text-warn-critical">
            Hinweise
          </h2>
          <ul className="space-y-2">
            {invalidOverrunItems.map(({ id, text }) => (
              <li key={id} className="warn-card warn-card-critical text-sm">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Überlappungswarnung */}
      {overlappingNodes.length > 0 && (
        <div className="space-y-2" role="alert">
          <h2 className="kicker flex items-center gap-2 text-sm leading-none font-medium text-warn-warning">
            Überlappung
          </h2>
          <ul className="space-y-2">
            {overlappingNodes.map((n) => (
              <li key={n.id} className="warn-card warn-card-warning text-sm">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <span>
                  {n.data.label || (n.type === 'roofSolar' ? 'Solarpanel' : 'Dachfenster')} überlappt sich mit
                  einem anderen Element. Verschiebe es, damit keine Abschattung oder Kollision entsteht.
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Empfehlungshinweis */}
      {placementCount > 0 && invalidNodes.length === 0 && overlappingNodes.length === 0 && (
        <div className="warn-card warn-card-ok text-sm" role="status" aria-live="polite">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <span>Alle Elemente liegen sicher und ohne Überlappung in der Safe Zone.</span>
        </div>
      )}
    </>
  );

  return (
    <div className="flex min-h-[78vh] flex-col">
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
        data-testid="dach-status-announcement"
      >
        {statusAnnouncement}
      </div>
      {isCompactViewport && (
        <>
          <div role="alert" aria-atomic="true" className="sr-only" data-testid="dach-mobile-warning-alert">
            {compactWarningAlertText}
          </div>
          <div
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className="sr-only"
            data-testid="dach-mobile-warning-status"
          >
            {displayedCompactWarningRecoveryText}
          </div>
        </>
      )}
      {/* Sub-Header mit Titel + Watt-KPI (einzelner primärer CTA liegt in der Schaltplan-Übergabe) */}
      <div className="border-b border-rule bg-bone px-4 py-2.5 lg:px-5 lg:py-3">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="kicker text-copper">Werkzeug</p>
            <h1 className="h1 mt-0.5">Dach-Planer</h1>
            <p className="mt-0.5 max-w-2xl text-xs text-ink-soft sm:text-sm">
              Solarmodule und Dachfenster maßstabsgetreu in der Safe Zone planen.
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className="kicker text-ink-soft">Solarleistung gesamt</p>
            <p className="measure text-xl font-semibold text-ink" aria-live="polite">
              {totalRoofSolarWatts} <span className="caption-xs font-semibold text-ink-soft">W</span>
            </p>
          </div>
        </div>
      </div>

      {/* Ziel-Banner vom Solarrechner */}
      {showSolarTargetBanner && solarTarget && solarTargetProgress && (
        <section
          data-testid="dach-solar-target-banner"
          aria-label="Solarziel vom Solarrechner"
          className="border-b border-rule bg-paper px-4 py-2.5 lg:px-5"
        >
          <div className="mx-auto flex max-w-6xl flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
                <div className="flex items-center gap-2 text-sm text-ink">
                  <Zap className="h-4 w-4 shrink-0 text-copper" aria-hidden="true" />
                  <span>
                    Ziel vom Solarrechner:{' '}
                    <strong className="font-semibold text-ink">{solarTargetProgress.targetWatts} Wp</strong>{' '}
                    <span className="measure font-mono text-xs text-ink-soft">
                      ({solarTargetProgress.panelCount} × {solarTargetProgress.panelWatts} Wp)
                    </span>
                  </span>
                </div>

                <div className="flex items-center gap-2.5">
                  <div
                    className="h-2 w-32 overflow-hidden border border-rule bg-bone sm:w-40"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={solarTargetProgress.percent}
                    aria-label="Fortschritt zum Solarziel"
                  >
                    <div
                      className={cn(
                        'h-full transition-[width] duration-300',
                        solarTargetProgress.isMet ? 'bg-ok' : 'bg-copper'
                      )}
                      style={{ width: `${solarTargetProgress.percent}%` }}
                    />
                  </div>
                  <span
                    data-testid="dach-solar-target-progress-text"
                    className={cn(
                      'measure font-mono text-xs font-medium whitespace-nowrap',
                      solarTargetProgress.isMet ? 'text-ok' : 'text-copper'
                    )}
                  >
                    {solarTargetProgress.currentWatts} / {solarTargetProgress.targetWatts} Wp (
                    {solarTargetProgress.percent} %)
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Button
                  ref={placeTargetPanelsButtonRef}
                  type="button"
                  size="sm"
                  data-testid="dach-place-target-panels"
                  onClick={handleRequestPlaceSolarTarget}
                  className="min-h-11 bg-copper px-3 text-xs font-medium text-on-signal hover:bg-copper/90"
                >
                  Module aufs Dach setzen
                </Button>
                <button
                  ref={dismissSolarTargetButtonRef}
                  type="button"
                  data-testid="dach-dismiss-target-banner"
                  onClick={handleDismissSolarTarget}
                  aria-label="Solarziel-Banner schließen"
                  className="flex h-11 w-11 shrink-0 items-center justify-center border border-control-border bg-surface-raised text-ink-soft transition-colors hover:bg-surface-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none"
                >
                  <XIcon className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {confirmReplaceOpen && (
              <div
                ref={replaceSolarConfirmRef}
                role="alert"
                data-testid="dach-replace-solar-confirm"
                className="warn-card warn-card-warning flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{replaceConfirmPrompt}</span>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="dach-replace-solar-cancel"
                    onClick={handleCancelReplaceSolar}
                    className="min-h-11 text-xs"
                  >
                    Abbrechen
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    data-testid="dach-replace-solar-confirm-btn"
                    onClick={handleConfirmReplaceSolar}
                    className="min-h-11 bg-copper text-xs font-medium text-on-signal hover:bg-copper/90"
                  >
                    Module ersetzen
                  </Button>
                </div>
              </div>
            )}

            {activePlacementFeedback && !activePlacementFeedback.fitsAll && (
              <div
                role="status"
                aria-live="polite"
                data-testid="dach-solar-shortfall-notice"
                className="warn-card warn-card-warning text-xs sm:text-sm"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {activePlacementFeedback.placedCount === 0
                    ? `Auf dem gewählten Fahrzeugdach passt kein Modul (${activePlacementFeedback.targetWatts} Wp Ziel) ohne Überlappung in die Safe Zone.`
                    : `Auf dem gewählten Fahrzeugdach passen nur ${activePlacementFeedback.placedCount} von ${activePlacementFeedback.requestedCount} Modulen (${activePlacementFeedback.placedWatts} Wp statt ${activePlacementFeedback.targetWatts} Wp) ohne Überlappung in die Safe Zone.`}
                </span>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Onboarding */}
      {showOnboardingBanner && (
        <div className="border-b border-rule bg-warn-info-bg px-4 py-3 lg:px-5">
          <div className="mx-auto flex max-w-6xl items-start justify-between gap-3">
            <div className="flex items-start gap-3 text-sm text-warn-info">
              <Info className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">So planst du dein Dach in 3 Schritten:</p>
                <ol className="mt-1 list-decimal pl-5">
                  <li>Fahrzeug auswählen.</li>
                  <li>
                    Solarpanel oder Dachfenster hinzufügen (Button „+ Aufs Dach&quot;) oder auf die Fläche
                    ziehen.
                  </li>
                  <li>
                    Position, Größe und Watt anpassen — über „Dach in Schaltplan übernehmen“ übergibst du die
                    Gesamtleistung gezielt an den Schaltplan.
                  </li>
                </ol>
              </div>
            </div>
            <button
              ref={dismissOnboardingButtonRef}
              type="button"
              onClick={handleDismissOnboarding}
              className="flex h-11 w-11 shrink-0 items-center justify-center text-warn-info hover:bg-surface-raised/60 focus-visible:ring-2 focus-visible:ring-warn-info focus-visible:outline-none"
              aria-label="Anleitung schließen"
            >
              <XIcon className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Kompakter Fahrzeug-Streifen direkt über dem Canvas auf Mobilgeräten (< lg) */}
      {isCompactViewport && (
        <div
          data-testid="dach-mobile-vehicle-bar"
          className="border-b border-rule bg-bone px-4 py-2.5 lg:hidden"
        >
          {vehicleSelectBlock}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Desktop-Sidebar (lg+) */}
        {!isCompactViewport && (
          <aside
            ref={desktopSidebarRef}
            tabIndex={0}
            aria-label="Dach-Planer Werkzeuge"
            className="w-full shrink-0 overflow-y-auto border-b border-rule bg-bone p-4 lg:w-80 lg:border-r lg:border-b-0"
          >
            {vehicleSelectBlock}

            <div className="mt-5 space-y-3">
              <h2 className="kicker flex items-center gap-2 text-sm leading-none font-medium text-ink-soft">
                Komponenten
              </h2>
              {componentPickerCards}
            </div>

            <div className="mt-5 space-y-4">{validationStatusBlock}</div>
          </aside>
        )}

        {/* Canvas */}
        <div
          className={cn(
            'react-flow-wrapper relative w-full',
            isCompactViewport ? 'h-[380px] shrink-0' : 'min-h-[60vh] flex-1'
          )}
          ref={reactFlowWrapper}
          onDrop={onDrop}
          onDragOver={onDragOver}
          inert={isMobileSheetOpen ? true : undefined}
          aria-hidden={isMobileSheetOpen ? true : undefined}
        >
          <ErrorBoundary
            fallback={(reset) => (
              <div
                role="alert"
                data-testid="dach-canvas-error-fallback"
                className="flex min-h-[320px] w-full flex-1 flex-col items-center justify-center gap-4 bg-bone p-6 text-center"
              >
                <p className="kicker text-ink-soft">Fehlerschutz</p>
                <p className="text-base font-semibold text-ink">
                  Die Dachansicht konnte nicht dargestellt werden.
                </p>
                <p className="max-w-lg text-sm text-ink-soft">
                  Ein unerwarteter Fehler oder ungültige gespeicherte Dachdaten haben die Ansicht
                  unterbrochen. Du kannst es erneut versuchen oder den Dach-Planer auf die Standardwerte
                  zurücksetzen.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    data-testid="dach-error-retry"
                    onClick={reset}
                    className="min-h-11"
                  >
                    Erneut versuchen
                  </Button>
                  <Button
                    type="button"
                    variant="default"
                    data-testid="dach-error-reset"
                    onClick={() => handleResetCanvas(reset)}
                    className="min-h-11"
                  >
                    Auf Standard zurücksetzen
                  </Button>
                </div>
              </div>
            )}
          >
            <ReactFlow
              nodes={benannteNodes}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onNodesDelete={handleNodesDelete}
              fitView
              fitViewOptions={DACH_FIT_VIEW_OPTIONS}
              minZoom={0.2}
              maxZoom={2}
            >
              <Background />
              {!isMobileSheetOpen && <LocalizedFlowControls fitViewOptions={DACH_FIT_VIEW_OPTIONS} />}
              {!isCompactViewport && (
                <DachPanel
                  selectedNode={selectedNode}
                  updateSelectedNodeWatts={updateSelectedNodeWatts}
                  updateSelectedNodeWidth={updateSelectedNodeWidth}
                  updateSelectedNodeHeight={updateSelectedNodeHeight}
                  updateSelectedNodePosition={updateSelectedNodePosition}
                  nudgeSelectedNode={nudgeSelectedNode}
                  deleteSelectedNode={handleDeleteSelectedNode}
                  totalRoofSolarWatts={totalRoofSolarWatts}
                  solarPanelCount={validSolarPanelCount}
                  vehicleId={selectedVehicleId}
                />
              )}
            </ReactFlow>
          </ErrorBoundary>
        </div>

        {/* Mobile/Tablet: Angedocktes Bottom-Sheet + Hinweis-Streifen (< lg) */}
        {isCompactViewport && (
          <div
            data-testid="dach-mobile-dock"
            className="sticky bottom-[var(--mobile-bottom-nav-height)] z-overlay flex flex-col-reverse border-t border-rule bg-bone md:bottom-0 lg:hidden"
          >
            <div className="grid grid-cols-3 gap-2 px-3 py-2">
              <button
                ref={(el) => {
                  mobileDockTriggerRefs.current.components = el;
                }}
                type="button"
                aria-expanded={activeMobileSheet === 'components'}
                aria-controls={activeMobileSheet === 'components' ? 'dach-mobile-sheet-panel' : undefined}
                onClick={() => toggleMobileSheet('components')}
                className={cn(
                  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded border px-2 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none',
                  activeMobileSheet === 'components'
                    ? 'border-surface-inverted bg-surface-inverted text-ink-on-inverted hover:bg-surface-inverted/90'
                    : 'border-control-border bg-surface-raised text-ink hover:bg-surface-hover'
                )}
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                Bauteile
              </button>
              <button
                ref={(el) => {
                  mobileDockTriggerRefs.current.editor = el;
                }}
                type="button"
                aria-expanded={activeMobileSheet === 'editor'}
                aria-controls={activeMobileSheet === 'editor' ? 'dach-mobile-sheet-panel' : undefined}
                onClick={() => toggleMobileSheet('editor')}
                className={cn(
                  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded border px-2 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none',
                  activeMobileSheet === 'editor'
                    ? 'border-surface-inverted bg-surface-inverted text-ink-on-inverted hover:bg-surface-inverted/90'
                    : selectedNode
                      ? 'border-copper bg-surface-raised text-copper hover:bg-surface-hover'
                      : 'border-control-border bg-surface-raised text-ink hover:bg-surface-hover'
                )}
              >
                <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
                Anpassen
              </button>
              <button
                ref={(el) => {
                  mobileDockTriggerRefs.current.handoff = el;
                }}
                type="button"
                aria-expanded={activeMobileSheet === 'handoff'}
                aria-controls={activeMobileSheet === 'handoff' ? 'dach-mobile-sheet-panel' : undefined}
                onClick={() => toggleMobileSheet('handoff')}
                className={cn(
                  'inline-flex min-h-11 flex-col items-center justify-center rounded border px-2 py-1 leading-tight transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none',
                  activeMobileSheet === 'handoff'
                    ? 'border-surface-inverted bg-surface-inverted text-ink-on-inverted hover:bg-surface-inverted/90'
                    : 'border-copper bg-copper text-on-signal hover:bg-copper/90'
                )}
              >
                <span className="text-[11px] font-semibold">Übernehmen</span>
                <span className="inline-flex items-center gap-1 text-xs font-bold">
                  <span>{totalRoofSolarWatts} W</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </span>
              </button>
            </div>

            {totalWarningCount > 0 && (
              <div className="px-3 pt-2">
                <button
                  ref={(el) => {
                    mobileDockTriggerRefs.current.warnings = el;
                  }}
                  type="button"
                  data-testid="dach-mobile-warning-strip"
                  aria-expanded={activeMobileSheet === 'warnings'}
                  aria-controls={activeMobileSheet === 'warnings' ? 'dach-mobile-sheet-panel' : undefined}
                  onClick={() => toggleMobileSheet('warnings')}
                  className={cn(
                    'flex min-h-11 w-full items-center justify-between gap-2 rounded border px-3 py-2 text-left text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none',
                    hasCriticalWarnings
                      ? 'border-warn-critical-border bg-warn-critical-bg text-warn-critical hover:bg-warn-critical-bg/80'
                      : 'border-warn-warning-border bg-warn-warning-bg text-warn-warning hover:bg-warn-warning-bg/80'
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate font-semibold">{mobileWarningSummary}</span>
                    <span
                      data-testid="dach-mobile-warning-count"
                      aria-hidden="true"
                      className={cn(
                        'inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] leading-none font-bold text-on-signal',
                        hasCriticalWarnings ? 'bg-warn-critical' : 'bg-warn-warning'
                      )}
                    >
                      {totalWarningCount}
                    </span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 font-semibold">
                    <span>{activeMobileSheet === 'warnings' ? 'Schließen' : 'Anzeigen'}</span>
                    {activeMobileSheet === 'warnings' ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                  </span>
                </button>
              </div>
            )}

            {activeMobileSheet !== null && (
              <div
                id="dach-mobile-sheet-panel"
                ref={mobileSheetRef}
                tabIndex={0}
                role="region"
                aria-label={
                  activeMobileSheet === 'components'
                    ? 'Komponenten hinzufügen'
                    : activeMobileSheet === 'editor'
                      ? 'Ausgewähltes Bauteil anpassen'
                      : activeMobileSheet === 'warnings'
                        ? 'Hinweise und Warnungen'
                        : 'Schaltplan-Übergabe'
                }
                data-testid="dach-mobile-sheet"
                className="max-h-[52vh] overflow-y-auto border-b border-rule bg-bone px-4 py-3 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="kicker text-ink-soft">
                    {activeMobileSheet === 'components'
                      ? 'Komponenten'
                      : activeMobileSheet === 'editor'
                        ? 'Bauteil anpassen'
                        : activeMobileSheet === 'warnings'
                          ? 'Dachprüfung'
                          : 'Schaltplan-Übergabe'}
                  </h2>
                  <button
                    type="button"
                    onClick={closeMobileSheet}
                    className="flex h-11 w-11 shrink-0 items-center justify-center border border-control-border bg-paper text-ink hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none"
                    aria-label="Unteres Panel schließen"
                  >
                    <XIcon className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                {activeMobileSheet === 'components' && componentPickerCards}

                {activeMobileSheet === 'editor' &&
                  (selectedNode &&
                  (selectedNode.type === 'roofSolar' || selectedNode.type === 'roofWindow') ? (
                    <DachSelectedNodeEditor
                      selectedNode={selectedNode}
                      updateSelectedNodeWatts={updateSelectedNodeWatts}
                      updateSelectedNodeWidth={updateSelectedNodeWidth}
                      updateSelectedNodeHeight={updateSelectedNodeHeight}
                      updateSelectedNodePosition={updateSelectedNodePosition}
                      nudgeSelectedNode={nudgeSelectedNode}
                      deleteSelectedNode={handleDeleteSelectedNode}
                      className="w-full border-0 shadow-none"
                    />
                  ) : (
                    <p className="border border-rule bg-paper p-3 text-sm text-ink-soft">
                      Tippe zuerst ein Solarpanel oder Dachfenster auf der Dachfläche an, um Leistung, Maße
                      oder Position anzupassen.
                    </p>
                  ))}

                {activeMobileSheet === 'warnings' && <div className="space-y-4">{validationStatusBlock}</div>}

                {activeMobileSheet === 'handoff' && (
                  <DachHandoffCard
                    totalRoofSolarWatts={totalRoofSolarWatts}
                    solarPanelCount={validSolarPanelCount}
                    vehicleId={selectedVehicleId}
                    className="w-full shadow-none"
                  />
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function DachPlanerInner() {
  return (
    <ReactFlowProvider>
      <DachPlanerCanvas />
    </ReactFlowProvider>
  );
}
