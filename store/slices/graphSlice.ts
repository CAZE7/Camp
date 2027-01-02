import { createAutoWireSlice } from './graph/autoWire';
import { createConnectionsSlice } from './graph/connections';
import { createCoreChangesSlice } from './graph/coreChanges';
import { createLayoutHistoryImportSlice } from './graph/layoutHistoryImport';
import { createMutationsAutoFixSlice } from './graph/mutationsAutoFix';
import { createSelectionClipboardSlice } from './graph/selectionClipboard';
import { createSizingHandoffSlice } from './graph/sizingHandoff';
import { createTemplatesAndPlacementSlice } from './graph/templatesAndPlacement';
import type { PlannerSlice, PlannerState } from './types';

/**
 * Graph-Slice: Knoten, Kanten (Strom + Wasser), Selektions-Mutationen,
 * Auto-Wire, Layout, Stückgut-Aktionen und die Undo-History.
 *
 * History, Spannungsfall-Cache und Node-Maps gehören hierher, weil jede
 * dieser Operationen die vier Graph-Arrays atomar verändert: ein Undo-Snapshot
 * muss alle vier treffen, sonst entsteht ein gemischter Zustand (Pfade aus
 * Vergangenheit, Knoten aus Zukunft).
 */
export type GraphSlice = Pick<
  PlannerState,
  | 'nodes'
  | 'edges'
  | 'electricalRevision'
  | 'contentRevision'
  | 'saveRevision'
  | 'setNodes'
  | 'setEdges'
  | 'waterNodes'
  | 'waterEdges'
  | 'setWaterNodes'
  | 'setWaterEdges'
  | 'importProject'
  | 'historyPast'
  | 'historyFuture'
  | 'canUndo'
  | 'canRedo'
  | 'onNodesChange'
  | 'onEdgesChange'
  | 'onWaterNodesChange'
  | 'onWaterEdgesChange'
  | 'onSelectionChange'
  | 'focusElement'
  | 'deleteSelected'
  | 'clipboardNodes'
  | 'clipboardDomain'
  | 'duplicateSelected'
  | 'copySelected'
  | 'pasteClipboard'
  | 'alignSelectedNodes'
  | 'distributeSelectedNodes'
  | 'updateNodeData'
  | 'handleChangeLength'
  | 'handleChangeCrossSection'
  | 'handleChangeFuseSize'
  | 'handleChangeFuseOffset'
  | 'applyAutoFixPlan'
  | 'handleChangeFuseType'
  | 'handleChangeCableConditions'
  | 'handleChangeFuseI2'
  | 'setEdgeIntent'
  | 'captureLockedWaypoints'
  | 'setEdgeLockedWaypoints'
  | 'handleChangeAcProtection'
  | 'evaluateConnection'
  | 'isValidConnection'
  | 'onConnect'
  | 'reconnectEdge'
  | 'autoWireSystem'
  | 'previewAutoWire'
  | 'applyAutoWirePreview'
  | 'dismissAutoWirePreview'
  | 'autoWirePreview'
  | 'structureAutoWiring'
  | 'autoStructurePending'
  | 'templateStructurePending'
  | 'activeTemplateId'
  | 'onLayout'
  | 'applyTemplate'
  | 'applyCustomPlan'
  | 'onDrop'
  | 'onCustomDrop'
  | 'addNode'
  | 'applySizingHandoff'
  | 'undo'
  | 'redo'
  | 'clearPlan'
  | 'calculatePathVoltageDrop'
  | 'onLayoutV2'
>;

export const createGraphSlice: PlannerSlice<GraphSlice> = (set, get, store) => ({
  ...createCoreChangesSlice(set, get, store),
  ...createSelectionClipboardSlice(set, get, store),
  ...createMutationsAutoFixSlice(set, get, store),
  ...createConnectionsSlice(set, get, store),
  ...createAutoWireSlice(set, get, store),
  ...createTemplatesAndPlacementSlice(set, get, store),
  ...createSizingHandoffSlice(set, get, store),
  ...createLayoutHistoryImportSlice(set, get, store),
});
