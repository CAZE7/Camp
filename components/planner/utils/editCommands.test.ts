import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlannerStore } from '../../../store/usePlannerStore';
import {
  confirmDeleteSelection,
  executePlannerEditCommand,
  formatDeleteSelectionConfirmMessage,
  formatLiveRegionMessage,
} from './editCommands';
import type { PlannerFlowNode } from '../../../store/slices/types';
import type { ConfirmDialogOptions } from '../../ui/ConfirmDialog';

const { requestConfirmMock } = vi.hoisted(() => ({
  requestConfirmMock: vi.fn((_message: string, _options?: ConfirmDialogOptions) => Promise.resolve(false)),
}));

vi.mock('../../ui/ConfirmDialog', () => ({
  requestConfirm: (message: string, options?: ConfirmDialogOptions) => requestConfirmMock(message, options),
}));

function makeBattery(id: string, x = 0): PlannerFlowNode {
  return {
    id,
    type: 'battery',
    position: { x, y: 0 },
    data: { label: `Batterie ${id}`, capacity: 100 },
  };
}

describe('editCommands', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requestConfirmMock.mockResolvedValue(false);
    usePlannerStore.setState({
      readOnlyShare: false,
      viewMode: 'electric',
      nodes: [],
      edges: [],
      waterNodes: [],
      waterEdges: [],
      selectedNodes: [],
      selectedEdges: [],
      clipboardNodes: [],
      clipboardDomain: null,
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
      plannerMessage: null,
      lockedMutationErrors: [],
    });
  });

  it('emits polite status messages for copy, paste, duplicate, undo, and redo when state changes', () => {
    const bat = makeBattery('b1');
    usePlannerStore.getState().setNodes([bat]);
    usePlannerStore.getState().setSelectedNodes([bat]);

    expect(executePlannerEditCommand('copy')).toBe(true);
    expect(usePlannerStore.getState().plannerMessage).toEqual({
      type: 'info',
      message: '1 Bauteil kopiert.',
    });

    expect(executePlannerEditCommand('paste')).toBe(true);
    expect(usePlannerStore.getState().plannerMessage).toEqual({
      type: 'info',
      message: '1 Bauteil eingefügt.',
    });
    expect(usePlannerStore.getState().nodes).toHaveLength(2);

    expect(executePlannerEditCommand('duplicate')).toBe(true);
    expect(usePlannerStore.getState().plannerMessage).toEqual({
      type: 'info',
      message: '1 Bauteil dupliziert.',
    });
    expect(usePlannerStore.getState().nodes).toHaveLength(3);

    expect(executePlannerEditCommand('undo')).toBe(true);
    expect(usePlannerStore.getState().plannerMessage).toEqual({
      type: 'info',
      message: 'Letzte Änderung rückgängig gemacht.',
    });
    expect(usePlannerStore.getState().nodes).toHaveLength(2);

    expect(executePlannerEditCommand('redo')).toBe(true);
    expect(usePlannerStore.getState().plannerMessage).toEqual({
      type: 'info',
      message: 'Änderung wiederholt.',
    });
    expect(usePlannerStore.getState().nodes).toHaveLength(3);
  });

  it('uses plural wording when multiple components are copied, pasted, or duplicated', () => {
    const b1 = makeBattery('b1', 0);
    const b2 = makeBattery('b2', 200);
    usePlannerStore.getState().setNodes([b1, b2]);
    usePlannerStore.getState().setSelectedNodes([b1, b2]);

    expect(executePlannerEditCommand('copy')).toBe(true);
    expect(usePlannerStore.getState().plannerMessage?.message).toBe('2 Bauteile kopiert.');

    expect(executePlannerEditCommand('paste')).toBe(true);
    expect(usePlannerStore.getState().plannerMessage?.message).toBe('2 Bauteile eingefügt.');

    usePlannerStore.getState().setSelectedNodes([b1, b2]);
    expect(executePlannerEditCommand('duplicate')).toBe(true);
    expect(usePlannerStore.getState().plannerMessage?.message).toBe('2 Bauteile dupliziert.');
  });

  it('alternates trailing NBSP so repeated identical commands trigger DOM text changes', () => {
    const bat = makeBattery('b1');
    usePlannerStore.getState().setNodes([bat]);
    usePlannerStore.getState().setSelectedNodes([bat]);
    expect(executePlannerEditCommand('copy')).toBe(true);

    expect(executePlannerEditCommand('paste')).toBe(true);
    const firstPaste = usePlannerStore.getState().plannerMessage?.message;

    expect(executePlannerEditCommand('paste')).toBe(true);
    const secondPaste = usePlannerStore.getState().plannerMessage?.message;

    expect(executePlannerEditCommand('paste')).toBe(true);
    const thirdPaste = usePlannerStore.getState().plannerMessage?.message;

    expect(firstPaste).toBe('1 Bauteil eingefügt.');
    expect(secondPaste).toBe('1 Bauteil eingefügt.\u00A0');
    expect(thirdPaste).toBe('1 Bauteil eingefügt.');
    expect(secondPaste).not.toBe(firstPaste);

    expect(executePlannerEditCommand('undo')).toBe(true);
    const firstUndo = usePlannerStore.getState().plannerMessage?.message;

    expect(executePlannerEditCommand('undo')).toBe(true);
    const secondUndo = usePlannerStore.getState().plannerMessage?.message;

    expect(firstUndo).toBe('Letzte Änderung rückgängig gemacht.');
    expect(secondUndo).toBe('Letzte Änderung rückgängig gemacht.\u00A0');
  });

  it('suppresses false announcements for no-op commands (empty history, selection, clipboard, read-only)', () => {
    const onFeedback = vi.fn();

    expect(executePlannerEditCommand('undo', { onFeedback })).toBe(false);
    expect(executePlannerEditCommand('redo', { onFeedback })).toBe(false);
    expect(executePlannerEditCommand('copy', { onFeedback })).toBe(false);
    expect(executePlannerEditCommand('duplicate', { onFeedback })).toBe(false);
    expect(executePlannerEditCommand('paste', { onFeedback })).toBe(false);

    expect(onFeedback).not.toHaveBeenCalled();
    expect(usePlannerStore.getState().plannerMessage).toBeNull();
  });

  it('suppresses false undo announcement when blocked by a locked edge', () => {
    const b1 = makeBattery('b1', 0);
    const c1: PlannerFlowNode = {
      id: 'c1',
      type: 'consumer',
      position: { x: 240, y: 0 },
      data: { label: 'Kühlbox', watts: 45, hours: 8 },
    };
    usePlannerStore.setState({
      nodes: [b1, c1],
      edges: [
        {
          id: 'e-locked',
          source: 'b1',
          target: 'c1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'DC_12V', crossSection: 4, length: 2, locked: true },
        },
      ],
      historyPast: [
        {
          nodes: [b1],
          edges: [],
          waterNodes: [],
          waterEdges: [],
        },
      ],
      canUndo: true,
    });

    const onFeedback = vi.fn();
    expect(executePlannerEditCommand('undo', { onFeedback })).toBe(false);
    expect(onFeedback).not.toHaveBeenCalled();
    expect(usePlannerStore.getState().plannerMessage).toBeNull();
  });

  it('formatLiveRegionMessage alternates cleanly on identical strings', () => {
    expect(formatLiveRegionMessage('Kopiert.', '')).toBe('Kopiert.');
    expect(formatLiveRegionMessage('Kopiert.', 'Kopiert.')).toBe('Kopiert.\u00A0');
    expect(formatLiveRegionMessage('Kopiert.', 'Kopiert.\u00A0')).toBe('Kopiert.');
  });

  it('formats singular and plural delete selection confirmation messages', () => {
    expect(formatDeleteSelectionConfirmMessage(1)).toBe(
      '1 ausgewähltes Element wirklich löschen? Du kannst die Aktion anschließend rückgängig machen.'
    );
    expect(formatDeleteSelectionConfirmMessage(4)).toBe(
      '4 ausgewählte Elemente wirklich löschen? Du kannst die Aktion anschließend rückgängig machen.'
    );
  });

  it('confirmDeleteSelection skips dialog on empty selection or readOnlyShare', async () => {
    expect(await confirmDeleteSelection()).toBe(false);
    expect(requestConfirmMock).not.toHaveBeenCalled();

    const bat = makeBattery('b1');
    usePlannerStore.setState({
      readOnlyShare: true,
      nodes: [bat],
      selectedNodes: [bat],
    });
    expect(await confirmDeleteSelection()).toBe(false);
    expect(requestConfirmMock).not.toHaveBeenCalled();
  });

  it('confirmDeleteSelection deletes selected items only when confirmed and still selected', async () => {
    const b1 = makeBattery('b1', 0);
    const b2 = makeBattery('b2', 200);
    usePlannerStore.setState({
      nodes: [b1, b2],
      selectedNodes: [b1, b2],
    });

    // Cancelled confirmation
    requestConfirmMock.mockResolvedValueOnce(false);
    expect(await confirmDeleteSelection()).toBe(false);
    expect(requestConfirmMock).toHaveBeenCalledTimes(1);
    expect(requestConfirmMock.mock.calls[0]?.[0]).toBe(
      '2 ausgewählte Elemente wirklich löschen? Du kannst die Aktion anschließend rückgängig machen.'
    );
    expect(typeof requestConfirmMock.mock.calls[0]?.[1]?.returnFocusOnConfirm).toBe('function');
    expect(usePlannerStore.getState().nodes).toHaveLength(2);
    expect(usePlannerStore.getState().plannerMessage).toBeNull();

    // Selection cleared while confirmation dialog is open -> no-op
    requestConfirmMock.mockImplementationOnce(() => {
      usePlannerStore.setState({ selectedNodes: [], selectedEdges: [] });
      return Promise.resolve(true);
    });
    expect(await confirmDeleteSelection()).toBe(false);
    expect(usePlannerStore.getState().nodes).toHaveLength(2);
    expect(usePlannerStore.getState().plannerMessage).toBeNull();

    // Confirmed with active selection -> deletes and emits plural status announcement
    usePlannerStore.setState({ selectedNodes: [b1, b2] });
    requestConfirmMock.mockResolvedValueOnce(true);
    expect(await confirmDeleteSelection()).toBe(true);
    expect(usePlannerStore.getState().nodes).toHaveLength(0);
    expect(usePlannerStore.getState().plannerMessage).toEqual({
      type: 'info',
      message: '2 Elemente gelöscht.',
    });
  });

  it('confirmDeleteSelection passes canvas returnFocusOnConfirm resolver and toggles repeat marker on repeated singular deletes', async () => {
    const canvas = document.createElement('div');
    canvas.className = 'de-canvas';
    canvas.tabIndex = -1;
    document.body.appendChild(canvas);

    try {
      const b1 = makeBattery('b1', 0);
      const b2 = makeBattery('b2', 200);
      usePlannerStore.setState({
        nodes: [b1, b2],
        selectedNodes: [b1],
      });

      requestConfirmMock.mockResolvedValueOnce(true);
      expect(await confirmDeleteSelection()).toBe(true);

      const firstOptions = requestConfirmMock.mock.calls[0]?.[1];
      expect(firstOptions?.returnFocusOnConfirm?.()).toBe(canvas);
      const firstMessage = usePlannerStore.getState().plannerMessage?.message;
      expect(firstMessage).toBe('1 Element gelöscht.');

      usePlannerStore.setState({ selectedNodes: [b2] });
      requestConfirmMock.mockResolvedValueOnce(true);
      expect(await confirmDeleteSelection()).toBe(true);

      const secondMessage = usePlannerStore.getState().plannerMessage?.message;
      expect(secondMessage).toBe('1 Element gelöscht.\u00A0');
      expect(secondMessage).not.toBe(firstMessage);
    } finally {
      canvas.remove();
    }
  });

  it('confirmDeleteSelection stays silent when locked edges block deletion', async () => {
    const b1 = makeBattery('b1', 0);
    const c1: PlannerFlowNode = {
      id: 'c1',
      type: 'consumer',
      position: { x: 240, y: 0 },
      data: { label: 'Kühlbox', watts: 45, hours: 8 },
    };
    usePlannerStore.setState({
      nodes: [b1, c1],
      edges: [
        {
          id: 'e-locked',
          source: 'b1',
          target: 'c1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: {
            edgeDomain: 'DC_12V',
            crossSection: 4,
            length: 2,
            intent: 'locked',
            lockedWaypoints: [
              { x: 0, y: 0 },
              { x: 240, y: 0 },
            ],
          },
        },
      ],
      selectedNodes: [b1],
      plannerMessage: null,
    });

    requestConfirmMock.mockResolvedValueOnce(true);
    expect(await confirmDeleteSelection()).toBe(true);
    expect(usePlannerStore.getState().nodes).toHaveLength(2);
    expect(usePlannerStore.getState().plannerMessage).toBeNull();
    expect(usePlannerStore.getState().lockedMutationErrors).toHaveLength(1);
  });

  it('blocks confirmDeleteSelection and element edit commands in single-line and circuits views while keeping undo/redo active', async () => {
    const bat = makeBattery('b1', 0);
    const inv: PlannerFlowNode = {
      id: 'inv-1',
      type: 'inverter',
      position: { x: 240, y: 0 },
      data: { label: 'Wechselrichter', power: 1200 },
    };
    const ePlus = {
      id: 'e-plus',
      source: 'b1',
      sourceHandle: 'plus',
      target: 'inv-1',
      targetHandle: 'plus',
      data: { edgeDomain: 'DC_12V' as const },
    };
    const eMinus = {
      id: 'e-minus',
      source: 'b1',
      sourceHandle: 'minus',
      target: 'inv-1',
      targetHandle: 'minus',
      data: { edgeDomain: 'DC_12V' as const },
    };

    for (const planView of ['single-line', 'circuits'] as const) {
      vi.clearAllMocks();
      usePlannerStore.setState({
        readOnlyShare: false,
        viewMode: 'electric',
        planView,
        nodes: [bat, inv],
        edges: [ePlus, eMinus],
        selectedNodes: [bat],
        selectedEdges: [ePlus],
        clipboardNodes: [bat],
        clipboardDomain: 'electric',
        historyPast: [
          {
            nodes: [bat],
            edges: [],
            waterNodes: [],
            waterEdges: [],
          },
        ],
        historyFuture: [],
        canUndo: true,
        canRedo: false,
        plannerMessage: null,
        electricalRevision: 10,
      });

      const onFeedback = vi.fn();
      expect(await confirmDeleteSelection()).toBe(false);
      expect(requestConfirmMock).not.toHaveBeenCalled();
      expect(executePlannerEditCommand('duplicate', { onFeedback })).toBe(false);
      expect(executePlannerEditCommand('copy', { onFeedback })).toBe(false);
      expect(executePlannerEditCommand('paste', { onFeedback })).toBe(false);
      expect(onFeedback).not.toHaveBeenCalled();
      expect(usePlannerStore.getState().nodes).toHaveLength(2);
      expect(usePlannerStore.getState().edges).toHaveLength(2);

      // Workspace-level undo/redo stays allowed in non-detail views.
      expect(executePlannerEditCommand('undo', { onFeedback })).toBe(true);
      expect(usePlannerStore.getState().nodes).toHaveLength(1);
      expect(executePlannerEditCommand('redo', { onFeedback })).toBe(true);
      expect(usePlannerStore.getState().nodes).toHaveLength(2);
    }
  });
});
