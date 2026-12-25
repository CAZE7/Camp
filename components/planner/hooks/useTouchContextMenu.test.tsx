import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOUCH_CONTEXT_MENU_MS, useTouchContextMenu } from './useTouchContextMenu';
import type { ContextMenuState } from '../ui/CanvasContextMenu';

function Probe({ enabled, onOpen }: { enabled: boolean; onOpen: (state: ContextMenuState) => void }) {
  useTouchContextMenu(enabled, onOpen);
  return null;
}

const makeNode = () => {
  // §3.6: Rolle und Accessible Name sitzen am Node-Wrapper, die Karte trägt
  // beides nicht mehr. Der Long-Press beginnt auf der Karte — das Menü muss den
  // Namen des Wrappers finden.
  const node = document.createElement('div');
  node.className = 'react-flow__node';
  node.dataset.id = 'battery-1';
  node.setAttribute('role', 'group');
  node.setAttribute('aria-roledescription', 'Bauteil');
  node.setAttribute('aria-label', 'Batterie B1, Aufbaubatterie');
  const body = document.createElement('div');
  body.className = 'node-card';
  node.appendChild(body);
  document.body.appendChild(node);
  return body;
};

describe('useTouchContextMenu', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('opens for a node after a stationary 500 ms hold and vibrates', () => {
    const body = makeNode();
    const onOpen = vi.fn();
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
    render(<Probe enabled onOpen={onOpen} />);

    act(() => {
      fireEvent.pointerDown(body, { clientX: 80, clientY: 120, isPrimary: true });
      vi.advanceTimersByTime(TOUCH_CONTEXT_MENU_MS - 1);
    });
    expect(onOpen).not.toHaveBeenCalled();

    void act(() => vi.advanceTimersByTime(1));
    expect(onOpen).toHaveBeenCalledWith({
      x: 80,
      y: 120,
      targetType: 'node',
      targetId: 'battery-1',
      label: 'Batterie B1',
    });
    expect(vibrate).toHaveBeenCalledWith(15);
  });

  it('cancels when the finger moves or is released early', () => {
    const body = makeNode();
    const onOpen = vi.fn();
    render(<Probe enabled onOpen={onOpen} />);
    act(() => {
      fireEvent.pointerDown(body, { clientX: 10, clientY: 10, isPrimary: true });
      fireEvent.pointerMove(body, { clientX: 40, clientY: 10, isPrimary: true });
      vi.advanceTimersByTime(600);
      fireEvent.pointerDown(body, { clientX: 10, clientY: 10, isPrimary: true });
      fireEvent.pointerUp(body, { clientX: 10, clientY: 10, isPrimary: true });
      vi.advanceTimersByTime(600);
    });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('does not mistake a mouse hold or a two-finger pinch for a touch context menu', () => {
    const body = makeNode();
    const onOpen = vi.fn();
    render(<Probe enabled onOpen={onOpen} />);

    act(() => {
      fireEvent.pointerDown(body, { pointerType: 'mouse', isPrimary: true });
      vi.advanceTimersByTime(TOUCH_CONTEXT_MENU_MS + 1);
      fireEvent.pointerDown(body, { pointerType: 'touch', isPrimary: true, clientX: 10, clientY: 10 });
      fireEvent.pointerDown(body, { pointerType: 'touch', isPrimary: false, clientX: 11, clientY: 11 });
      vi.advanceTimersByTime(TOUCH_CONTEXT_MENU_MS + 1);
    });

    expect(onOpen).not.toHaveBeenCalled();
  });

  it('does nothing for a fine pointer mode', () => {
    const body = makeNode();
    const onOpen = vi.fn();
    render(<Probe enabled={false} onOpen={onOpen} />);
    act(() => {
      fireEvent.pointerDown(body, { isPrimary: true });
      vi.advanceTimersByTime(600);
    });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('opens the pane context menu after a stationary 500 ms hold on empty canvas space', () => {
    const flow = document.createElement('div');
    flow.className = 'react-flow';
    const pane = document.createElement('div');
    pane.className = 'react-flow__pane';
    flow.appendChild(pane);
    document.body.appendChild(flow);

    const onOpen = vi.fn();
    render(<Probe enabled onOpen={onOpen} />);

    act(() => {
      fireEvent.pointerDown(pane, { pointerType: 'touch', clientX: 150, clientY: 210, isPrimary: true });
      vi.advanceTimersByTime(TOUCH_CONTEXT_MENU_MS);
    });

    expect(onOpen).toHaveBeenCalledWith({ x: 150, y: 210, targetType: 'pane' });
  });

  it('excludes zone-band and backbone-group presentation nodes and delegates to the pane menu', () => {
    const flow = document.createElement('div');
    flow.className = 'react-flow';
    const pane = document.createElement('div');
    pane.className = 'react-flow__pane';

    const zoneBand = document.createElement('div');
    zoneBand.className = 'react-flow__node planner-zone-band-node';
    zoneBand.dataset.id = '__planner-zone-band-erzeugung';

    const backboneGroup = document.createElement('div');
    backboneGroup.className = 'react-flow__node planner-backbone-group-node';
    backboneGroup.dataset.id = '__planner-backbone-group';

    pane.append(zoneBand, backboneGroup);
    flow.appendChild(pane);
    document.body.appendChild(flow);

    const onOpen = vi.fn();
    render(<Probe enabled onOpen={onOpen} />);

    act(() => {
      fireEvent.pointerDown(zoneBand, { pointerType: 'touch', clientX: 40, clientY: 60, isPrimary: true });
      vi.advanceTimersByTime(TOUCH_CONTEXT_MENU_MS);
    });
    expect(onOpen).toHaveBeenLastCalledWith({ x: 40, y: 60, targetType: 'pane' });

    act(() => {
      fireEvent.pointerDown(backboneGroup, {
        pointerType: 'touch',
        clientX: 90,
        clientY: 110,
        isPrimary: true,
      });
      vi.advanceTimersByTime(TOUCH_CONTEXT_MENU_MS);
    });
    expect(onOpen).toHaveBeenLastCalledWith({ x: 90, y: 110, targetType: 'pane' });
  });

  it('suppresses native contextmenu only for recent touch/pen pointers so mouse right-click works on hybrid devices', () => {
    const flow = document.createElement('div');
    flow.className = 'react-flow';
    const pane = document.createElement('div');
    pane.className = 'react-flow__pane';
    flow.appendChild(pane);
    document.body.appendChild(flow);

    render(<Probe enabled onOpen={vi.fn()} />);

    // Mouse right-click without prior touch should NOT be prevented.
    fireEvent.pointerDown(pane, { pointerType: 'mouse', isPrimary: true });
    const mouseEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    pane.dispatchEvent(mouseEvent);
    expect(mouseEvent.defaultPrevented).toBe(false);

    // Touch hold should prevent the native browser contextmenu.
    fireEvent.pointerDown(pane, { pointerType: 'touch', isPrimary: true });
    const touchEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    pane.dispatchEvent(touchEvent);
    expect(touchEvent.defaultPrevented).toBe(true);

    // Subsequent mouse right-click on the same hybrid laptop should NOT be prevented.
    fireEvent.pointerUp(pane, { pointerType: 'touch', isPrimary: true });
    fireEvent.pointerDown(pane, { pointerType: 'mouse', isPrimary: true });
    const nextMouseEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    pane.dispatchEvent(nextMouseEvent);
    expect(nextMouseEvent.defaultPrevented).toBe(false);
  });
});
