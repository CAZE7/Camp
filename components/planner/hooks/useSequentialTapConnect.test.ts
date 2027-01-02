import { renderHook } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useSequentialTapConnect } from './useSequentialTapConnect';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { withSelector } from '../../../test-helpers/reactflowMocks';
import { SINGLE_LINE_WIRING_HINT, connectionRejectionMessage } from '../utils/connectionFeedback';

// Mock the store
vi.mock('../../../store/usePlannerStore', () => ({
  usePlannerStore: vi.fn(),
}));

describe('useSequentialTapConnect', () => {
  let mockOnConnect: ReturnType<typeof vi.fn>;
  let mockEvaluateConnection: ReturnType<typeof vi.fn>;
  let mockSetFirstTappedHandle: ReturnType<typeof vi.fn>;

  type FirstTapped = { nodeId: string; handleId: string; handleType: string };
  let currentFirstTappedHandle: FirstTapped | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    currentFirstTappedHandle = null;

    mockOnConnect = vi.fn();
    mockEvaluateConnection = vi.fn().mockReturnValue({ allowed: true });
    mockSetFirstTappedHandle = vi
      .fn()
      .mockImplementation(
        (update: FirstTapped | null | ((prev: FirstTapped | null) => FirstTapped | null)) => {
          if (typeof update === 'function') {
            currentFirstTappedHandle = update(currentFirstTappedHandle);
          } else {
            currentFirstTappedHandle = update;
          }
        }
      );

    // Mock implementation of usePlannerStore to return our mock functions based on the selector
    vi.mocked(usePlannerStore).mockImplementation(
      withSelector({
        onConnect: mockOnConnect,
        evaluateConnection: mockEvaluateConnection,
        setFirstTappedHandle: mockSetFirstTappedHandle,
      }) as typeof usePlannerStore
    );
  });

  afterEach(() => {
    // Clean up body
    document.body.innerHTML = '';
  });

  it('should attach and detach global click listener on mount and unmount', () => {
    const addEventListenerSpy = vi.spyOn(document, 'addEventListener');
    const removeEventListenerSpy = vi.spyOn(document, 'removeEventListener');

    const { unmount } = renderHook(() => useSequentialTapConnect());

    expect(addEventListenerSpy).toHaveBeenCalledWith('click', expect.any(Function), true);

    unmount();

    expect(removeEventListenerSpy).toHaveBeenCalledWith('click', expect.any(Function), true);
  });

  it('should reset tap state if clicking somewhere else (not a handle)', () => {
    renderHook(() => useSequentialTapConnect());

    const div = document.createElement('div');
    document.body.appendChild(div);
    div.click();

    expect(mockSetFirstTappedHandle).toHaveBeenCalledWith(null);
  });

  it('should ignore clicks on elements with .react-flow__handle but no nodeId/handleId', () => {
    renderHook(() => useSequentialTapConnect());

    const handle = document.createElement('div');
    handle.classList.add('react-flow__handle', 'connectable');
    // Intentionally omit data-nodeid and data-handleid
    document.body.appendChild(handle);

    handle.click();

    // The setFirstTappedHandle should not be called with an updater function,
    // it will just not reach the `if (nodeId && handleId)` block.
    expect(mockSetFirstTappedHandle).not.toHaveBeenCalled();
  });

  it('should ignore clicks on .react-flow__handle elements without .connectable', () => {
    const onFeedback = vi.fn();
    renderHook(() => useSequentialTapConnect(onFeedback));

    const nonConnectableHandle = document.createElement('div');
    nonConnectableHandle.classList.add('react-flow__handle', 'source');
    nonConnectableHandle.setAttribute('data-nodeid', 'conduit-1');
    nonConnectableHandle.setAttribute('data-handleid', 'out');
    document.body.appendChild(nonConnectableHandle);

    nonConnectableHandle.click();

    expect(mockSetFirstTappedHandle).not.toHaveBeenCalled();
    expect(currentFirstTappedHandle).toBeNull();
    expect(mockEvaluateConnection).not.toHaveBeenCalled();
    expect(mockOnConnect).not.toHaveBeenCalled();
    expect(onFeedback).not.toHaveBeenCalled();

    // Also verify tapping a non-connectable handle as a second tap does not connect.
    const validSource = document.createElement('div');
    validSource.classList.add('react-flow__handle', 'connectable', 'source');
    validSource.setAttribute('data-nodeid', 'battery-1');
    validSource.setAttribute('data-handleid', 'plus');
    document.body.appendChild(validSource);
    validSource.click();

    const nonConnectableTarget = document.createElement('div');
    nonConnectableTarget.classList.add('react-flow__handle', 'target');
    nonConnectableTarget.setAttribute('data-nodeid', 'conduit-1');
    nonConnectableTarget.setAttribute('data-handleid', 'in');
    document.body.appendChild(nonConnectableTarget);
    nonConnectableTarget.click();

    expect(mockEvaluateConnection).not.toHaveBeenCalled();
    expect(mockOnConnect).not.toHaveBeenCalled();
    expect(currentFirstTappedHandle).toEqual({
      nodeId: 'battery-1',
      handleId: 'plus',
      handleType: 'source',
    });
  });

  it('should register first tapped handle', () => {
    renderHook(() => useSequentialTapConnect());

    const handle = document.createElement('div');
    handle.classList.add('react-flow__handle', 'connectable', 'source');
    handle.setAttribute('data-nodeid', 'node-1');
    handle.setAttribute('data-handleid', 'handle-1');
    document.body.appendChild(handle);

    handle.click();

    expect(mockSetFirstTappedHandle).toHaveBeenCalled();
    expect(currentFirstTappedHandle).toEqual({
      nodeId: 'node-1',
      handleId: 'handle-1',
      handleType: 'source',
    });
  });

  it('should cancel and reset state if the exact same handle is tapped twice', () => {
    renderHook(() => useSequentialTapConnect());

    const handle = document.createElement('div');
    handle.classList.add('react-flow__handle', 'connectable', 'source');
    handle.setAttribute('data-nodeid', 'node-1');
    handle.setAttribute('data-handleid', 'handle-1');
    document.body.appendChild(handle);

    handle.click(); // First tap
    expect(currentFirstTappedHandle).toEqual({
      nodeId: 'node-1',
      handleId: 'handle-1',
      handleType: 'source',
    });

    handle.click(); // Second tap on same handle
    expect(currentFirstTappedHandle).toBeNull();
    expect(mockOnConnect).not.toHaveBeenCalled();
  });

  it('should attempt connection on second tap if valid and reset state', () => {
    renderHook(() => useSequentialTapConnect());

    // First tap
    const handle1 = document.createElement('div');
    handle1.classList.add('react-flow__handle', 'connectable', 'source');
    handle1.setAttribute('data-nodeid', 'node-1');
    handle1.setAttribute('data-handleid', 'source-1');
    document.body.appendChild(handle1);

    handle1.click();
    expect(currentFirstTappedHandle).toEqual({
      nodeId: 'node-1',
      handleId: 'source-1',
      handleType: 'source',
    });

    // Second tap
    const handle2 = document.createElement('div');
    handle2.classList.add('react-flow__handle', 'connectable', 'target'); // target is implied if not source
    handle2.setAttribute('data-nodeid', 'node-2');
    handle2.setAttribute('data-handleid', 'target-2');
    document.body.appendChild(handle2);

    handle2.click();

    expect(mockEvaluateConnection).toHaveBeenCalledWith({
      source: 'node-1',
      target: 'node-2',
      sourceHandle: 'source-1',
      targetHandle: 'target-2',
    });

    expect(mockOnConnect).toHaveBeenCalledWith({
      source: 'node-1',
      target: 'node-2',
      sourceHandle: 'source-1',
      targetHandle: 'target-2',
    });

    expect(currentFirstTappedHandle).toBeNull(); // Reset after successful connection
  });

  it('should show specific German reason and preserve firstTappedHandle when second tap is rejected', () => {
    mockEvaluateConnection
      .mockReturnValueOnce({ allowed: false, reason: 'solar-requires-mppt' })
      .mockReturnValueOnce({ allowed: true });
    const onFeedback = vi.fn();

    renderHook(() => useSequentialTapConnect(onFeedback));

    // First tap
    const handle1 = document.createElement('div');
    handle1.classList.add('react-flow__handle', 'connectable', 'source');
    handle1.setAttribute('data-nodeid', 'solar-1');
    handle1.setAttribute('data-handleid', 'plus');
    document.body.appendChild(handle1);

    handle1.click();

    // Invalid second tap (e.g. battery directly)
    const handle2 = document.createElement('div');
    handle2.classList.add('react-flow__handle', 'connectable', 'target');
    handle2.setAttribute('data-nodeid', 'battery-1');
    handle2.setAttribute('data-handleid', 'plus');
    document.body.appendChild(handle2);

    handle2.click();

    expect(mockEvaluateConnection).toHaveBeenCalledWith({
      source: 'solar-1',
      target: 'battery-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
    });
    expect(mockOnConnect).not.toHaveBeenCalled();
    expect(onFeedback).toHaveBeenCalledWith(connectionRejectionMessage('solar-requires-mppt'), 4000);
    // First tapped handle must stay selected so the user can tap a valid target next.
    expect(currentFirstTappedHandle).toEqual({
      nodeId: 'solar-1',
      handleId: 'plus',
      handleType: 'source',
    });

    // Follow-up valid second tap (MPPT) completes the wire without re-selecting the first handle.
    const handle3 = document.createElement('div');
    handle3.classList.add('react-flow__handle', 'connectable', 'target');
    handle3.setAttribute('data-nodeid', 'mppt-1');
    handle3.setAttribute('data-handleid', 'plus');
    document.body.appendChild(handle3);

    handle3.click();

    expect(mockOnConnect).toHaveBeenCalledWith({
      source: 'solar-1',
      target: 'mppt-1',
      sourceHandle: 'plus',
      targetHandle: 'plus',
    });
    expect(currentFirstTappedHandle).toBeNull();
  });

  it('should skip handle pairing in single-line view and display SINGLE_LINE_WIRING_HINT', () => {
    vi.mocked(usePlannerStore).mockImplementation(
      withSelector({
        onConnect: mockOnConnect,
        evaluateConnection: mockEvaluateConnection,
        setFirstTappedHandle: mockSetFirstTappedHandle,
        viewMode: 'electric',
        planView: 'single-line',
        readOnlyShare: false,
      }) as typeof usePlannerStore
    );

    const onFeedback = vi.fn();
    renderHook(() => useSequentialTapConnect(onFeedback));

    // Handle without .connectable (as rendered when nodesConnectable={false})
    const handle1 = document.createElement('div');
    handle1.classList.add('react-flow__handle', 'source');
    handle1.setAttribute('data-nodeid', 'bat-1');
    handle1.setAttribute('data-handleid', 'plus');
    document.body.appendChild(handle1);

    // Handle even if .connectable were still present
    const handle2 = document.createElement('div');
    handle2.classList.add('react-flow__handle', 'connectable', 'target');
    handle2.setAttribute('data-nodeid', 'cons-1');
    handle2.setAttribute('data-handleid', 'plus');
    document.body.appendChild(handle2);

    handle1.click();
    handle2.click();

    expect(mockEvaluateConnection).not.toHaveBeenCalled();
    expect(mockOnConnect).not.toHaveBeenCalled();
    expect(currentFirstTappedHandle).toBeNull();
    expect(onFeedback).toHaveBeenCalledWith(SINGLE_LINE_WIRING_HINT, 3500);
    expect(onFeedback).toHaveBeenCalledTimes(2);
  });

  it('should clear pending firstTappedHandle immediately when switching from detail to single-line view', () => {
    const storeState = {
      onConnect: mockOnConnect,
      evaluateConnection: mockEvaluateConnection,
      setFirstTappedHandle: mockSetFirstTappedHandle,
      viewMode: 'electric' as const,
      planView: 'detail' as 'detail' | 'single-line',
      readOnlyShare: false,
    };
    vi.mocked(usePlannerStore).mockImplementation(withSelector(storeState) as typeof usePlannerStore);

    const onFeedback = vi.fn();
    const { rerender } = renderHook(() => useSequentialTapConnect(onFeedback));

    const handle1 = document.createElement('div');
    handle1.classList.add('react-flow__handle', 'connectable', 'source');
    handle1.setAttribute('data-nodeid', 'bat-1');
    handle1.setAttribute('data-handleid', 'plus');
    document.body.appendChild(handle1);

    handle1.click();
    expect(currentFirstTappedHandle).toEqual({
      nodeId: 'bat-1',
      handleId: 'plus',
      handleType: 'source',
    });

    // Switch to single-line view mid-tap
    storeState.planView = 'single-line';
    rerender();

    expect(currentFirstTappedHandle).toBeNull();
  });

  it('should ignore handle taps silently in readOnlyShare mode and allow tap-connect in water view', () => {
    vi.mocked(usePlannerStore).mockImplementation(
      withSelector({
        onConnect: mockOnConnect,
        evaluateConnection: mockEvaluateConnection,
        setFirstTappedHandle: mockSetFirstTappedHandle,
        viewMode: 'electric',
        planView: 'single-line',
        readOnlyShare: true,
      }) as typeof usePlannerStore
    );

    const onFeedback = vi.fn();
    const { unmount } = renderHook(() => useSequentialTapConnect(onFeedback));

    const handle = document.createElement('div');
    handle.classList.add('react-flow__handle', 'source');
    handle.setAttribute('data-nodeid', 'bat-1');
    handle.setAttribute('data-handleid', 'plus');
    document.body.appendChild(handle);

    handle.click();
    expect(onFeedback).not.toHaveBeenCalled();
    expect(mockOnConnect).not.toHaveBeenCalled();
    unmount();

    // Water mode keeps tap-to-connect working even when planView is 'single-line'
    vi.mocked(usePlannerStore).mockImplementation(
      withSelector({
        onConnect: mockOnConnect,
        evaluateConnection: mockEvaluateConnection,
        setFirstTappedHandle: mockSetFirstTappedHandle,
        viewMode: 'water',
        planView: 'single-line',
        readOnlyShare: false,
      }) as typeof usePlannerStore
    );
    renderHook(() => useSequentialTapConnect(onFeedback));

    const waterOut = document.createElement('div');
    waterOut.classList.add('react-flow__handle', 'connectable', 'source');
    waterOut.setAttribute('data-nodeid', 'tank-1');
    waterOut.setAttribute('data-handleid', 'out');
    document.body.appendChild(waterOut);

    const waterIn = document.createElement('div');
    waterIn.classList.add('react-flow__handle', 'connectable', 'target');
    waterIn.setAttribute('data-nodeid', 'pump-1');
    waterIn.setAttribute('data-handleid', 'in');
    document.body.appendChild(waterIn);

    waterOut.click();
    waterIn.click();

    expect(mockOnConnect).toHaveBeenCalledWith({
      source: 'tank-1',
      target: 'pump-1',
      sourceHandle: 'out',
      targetHandle: 'in',
    });
  });

  it('should stop click propagation on connectable handles so parent .react-flow__node is not selected', () => {
    renderHook(() => useSequentialTapConnect());

    const node = document.createElement('div');
    node.classList.add('react-flow__node');
    const nodeClickSpy = vi.fn();
    node.addEventListener('click', nodeClickSpy);

    const connectableHandle = document.createElement('div');
    connectableHandle.classList.add('react-flow__handle', 'connectable', 'source');
    connectableHandle.setAttribute('data-nodeid', 'bat-1');
    connectableHandle.setAttribute('data-handleid', 'plus');

    const nonConnectableHandle = document.createElement('div');
    nonConnectableHandle.classList.add('react-flow__handle', 'source');
    nonConnectableHandle.setAttribute('data-nodeid', 'conduit-1');
    nonConnectableHandle.setAttribute('data-handleid', 'out');

    node.append(connectableHandle, nonConnectableHandle);
    document.body.appendChild(node);

    connectableHandle.click();
    expect(nodeClickSpy).not.toHaveBeenCalled();
    expect(currentFirstTappedHandle).toEqual({
      nodeId: 'bat-1',
      handleId: 'plus',
      handleType: 'source',
    });

    nonConnectableHandle.click();
    expect(nodeClickSpy).toHaveBeenCalledTimes(1);
  });
});
