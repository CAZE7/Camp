import { render, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  resolveHandleAccessibleName,
  updateHandleHitTargetOffsets,
  useAccessibleHandles,
} from './useAccessibleHandles';

function makeRect(top: number, left: number): DOMRect {
  return {
    top,
    bottom: top + 8,
    left,
    right: left + 8,
    width: 8,
    height: 8,
    x: left,
    y: top,
    toJSON: () => ({}),
  };
}

function Harness({ zoom }: { zoom: number }) {
  useAccessibleHandles(zoom);
  return null;
}

describe('useAccessibleHandles', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  describe('resolveHandleAccessibleName', () => {
    it('prefers explicit data-handle-label over domain and legacy fallbacks', () => {
      const handle = document.createElement('div');
      handle.dataset.handleLabel = '  Sonderanschluss 12V  ';
      handle.dataset.handleid = 'plus';
      expect(resolveHandleAccessibleName(handle)).toBe('Sonderanschluss 12V');
    });

    it('resolves transferSwitch, inverter AC input, solar, and ground handles from enclosing node type', () => {
      const makeNodeHandle = (
        nodeType: string,
        handleId: string,
        direction: 'source' | 'target'
      ): HTMLElement => {
        const node = document.createElement('div');
        node.className = `react-flow__node react-flow__node-${nodeType}`;
        const handle = document.createElement('div');
        handle.className = `react-flow__handle ${direction}`;
        handle.dataset.handleid = handleId;
        node.appendChild(handle);
        return handle;
      };

      expect(resolveHandleAccessibleName(makeNodeHandle('transferSwitch', 'ac_shore_in', 'target'))).toBe(
        'Land – Landstrom 230V'
      );
      expect(resolveHandleAccessibleName(makeNodeHandle('transferSwitch', 'ac_inv_in', 'target'))).toBe(
        'WR – Wechselrichter 230V'
      );
      expect(resolveHandleAccessibleName(makeNodeHandle('transferSwitch', 'ac_out', 'source'))).toBe('230V');
      expect(resolveHandleAccessibleName(makeNodeHandle('inverter', 'ac_in', 'target'))).toBe(
        '230V Landstrom'
      );
      expect(resolveHandleAccessibleName(makeNodeHandle('solar', 'plus', 'source'))).toBe('PV+ Solar Plus');
      expect(resolveHandleAccessibleName(makeNodeHandle('solar', 'minus', 'source'))).toBe('PV− Solar Minus');
      expect(resolveHandleAccessibleName(makeNodeHandle('ground', 'minus', 'target'))).toBe('GND Masse');
    });

    it('falls back to legacy handle ID names when no node type is present', () => {
      const cases: Array<[string, string]> = [
        ['plus', 'Plus'],
        ['minus', 'Minus'],
        ['ac_out', '230V'],
        ['in', 'Wassereingang'],
        ['out', 'Wasserausgang'],
        ['custom-pin', 'custom-pin'],
      ];
      for (const [id, expected] of cases) {
        const handle = document.createElement('div');
        handle.dataset.handleid = id;
        expect(resolveHandleAccessibleName(handle)).toBe(expected);
      }
    });
  });

  describe('updateHandleHitTargetOffsets', () => {
    it('batches all getBoundingClientRect reads before inline style writes and clears stale offsets', () => {
      const root = document.createElement('div');

      const handleA = document.createElement('div');
      handleA.className = 'react-flow__handle react-flow__handle-right connectable source';
      handleA.dataset.nodeid = 'n1';
      handleA.style.setProperty('--planner-hit-offset-x', '10px');

      const handleB = document.createElement('div');
      handleB.className = 'react-flow__handle react-flow__handle-right connectable source';
      handleB.dataset.nodeid = 'n1';

      const nonConnectable = document.createElement('div');
      nonConnectable.className = 'react-flow__handle react-flow__handle-right source';
      nonConnectable.dataset.nodeid = 'n1';
      nonConnectable.style.setProperty('--planner-hit-offset-y', '12px');

      root.append(handleA, handleB, nonConnectable);

      const events: Array<'read' | 'write'> = [];
      vi.spyOn(handleA, 'getBoundingClientRect').mockImplementation(() => {
        events.push('read');
        return makeRect(100, 200);
      });
      vi.spyOn(handleB, 'getBoundingClientRect').mockImplementation(() => {
        events.push('read');
        return makeRect(110, 200);
      });

      for (const el of [handleA, handleB, nonConnectable]) {
        const origSet = el.style.setProperty.bind(el.style);
        const origRemove = el.style.removeProperty.bind(el.style);
        vi.spyOn(el.style, 'setProperty').mockImplementation((prop, val, priority) => {
          events.push('write');
          return origSet(prop, val, priority);
        });
        vi.spyOn(el.style, 'removeProperty').mockImplementation((prop) => {
          events.push('write');
          return origRemove(prop);
        });
      }

      updateHandleHitTargetOffsets(root, 0.5);

      expect(events.filter((e) => e === 'read')).toHaveLength(2);
      expect(events.lastIndexOf('read')).toBeLessThan(events.indexOf('write'));
      expect(handleA.style.getPropertyValue('--planner-hit-offset-x')).toBe('');
      expect(handleA.style.getPropertyValue('--planner-hit-offset-y')).not.toBe('');
      expect(handleB.style.getPropertyValue('--planner-hit-offset-y')).not.toBe('');
      expect(nonConnectable.style.getPropertyValue('--planner-hit-offset-y')).toBe('');
    });

    it('falls back to zoom=1 when viewportZoom is non-positive or NaN', () => {
      const root = document.createElement('div');
      const handleA = document.createElement('div');
      handleA.className = 'react-flow__handle react-flow__handle-right connectable source';
      handleA.dataset.nodeid = 'n1';
      const handleB = document.createElement('div');
      handleB.className = 'react-flow__handle react-flow__handle-right connectable source';
      handleB.dataset.nodeid = 'n1';
      root.append(handleA, handleB);

      vi.spyOn(handleA, 'getBoundingClientRect').mockReturnValue(makeRect(100, 200));
      vi.spyOn(handleB, 'getBoundingClientRect').mockReturnValue(makeRect(110, 200));

      updateHandleHitTargetOffsets(root, 1);
      const offsetAtZoom1 = handleA.style.getPropertyValue('--planner-hit-offset-y');

      updateHandleHitTargetOffsets(root, Number.NaN);
      expect(handleA.style.getPropertyValue('--planner-hit-offset-y')).toBe(offsetAtZoom1);

      updateHandleHitTargetOffsets(root, 0);
      expect(handleA.style.getPropertyValue('--planner-hit-offset-y')).toBe(offsetAtZoom1);
    });
  });

  describe('useAccessibleHandles hook', () => {
    it('enhances connectable handles, hides non-connectable handles, labels controls, and forwards Enter/Space', () => {
      const rfRoot = document.createElement('div');
      rfRoot.className = 'react-flow';

      const connectable = document.createElement('div');
      connectable.className = 'react-flow__handle react-flow__handle-right connectable source';
      connectable.dataset.nodeid = 'n1';
      connectable.dataset.handleid = 'plus';
      const clickSpy = vi.spyOn(connectable, 'click');

      const anchor = document.createElement('div');
      anchor.className = 'react-flow__handle react-flow__handle-left target';
      anchor.setAttribute('role', 'button');
      anchor.setAttribute('aria-label', 'stale');

      const zoomInBtn = document.createElement('button');
      zoomInBtn.className = 'react-flow__controls-zoomin';

      rfRoot.append(connectable, anchor, zoomInBtn);
      document.body.appendChild(rfRoot);

      const { unmount } = render(<Harness zoom={1} />);

      expect(connectable.tabIndex).toBe(0);
      expect(connectable.getAttribute('role')).toBe('button');
      expect(connectable.getAttribute('aria-hidden')).toBeNull();
      expect(connectable.getAttribute('aria-label')).toContain('Ausgang: Plus.');

      expect(anchor.tabIndex).toBe(-1);
      expect(anchor.getAttribute('role')).toBeNull();
      expect(anchor.getAttribute('aria-label')).toBeNull();
      expect(anchor.getAttribute('aria-hidden')).toBe('true');

      expect(zoomInBtn.getAttribute('aria-label')).toBe('Ansicht vergrößern');
      expect(zoomInBtn.getAttribute('title')).toBe('Ansicht vergrößern');

      fireEvent.keyDown(connectable, { key: 'Enter' });
      fireEvent.keyDown(connectable, { key: ' ' });
      expect(clickSpy).toHaveBeenCalledTimes(2);

      unmount();
      fireEvent.keyDown(connectable, { key: 'Enter' });
      expect(clickSpy).toHaveBeenCalledTimes(2);
    });

    it('cancels pending animation frames on unmount', () => {
      const rfRoot = document.createElement('div');
      rfRoot.className = 'react-flow';
      document.body.appendChild(rfRoot);

      const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
      vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(42);

      const { rerender, unmount } = render(<Harness zoom={1} />);
      rerender(<Harness zoom={1.5} />);
      unmount();

      expect(cancelSpy).toHaveBeenCalledWith(42);
    });
  });
});
