import { describe, expect, it, vi } from 'vitest';
import { addAtVisibleCenter, DESKTOP_CATALOG_DRAG_MIN_WIDTH, shouldStartCatalogDrag } from './drag';
import type { Comp } from './catalog';

describe('shouldStartCatalogDrag', () => {
  it('starts the ghost drag only for a mouse with sufficient canvas room', () => {
    expect(shouldStartCatalogDrag('mouse', DESKTOP_CATALOG_DRAG_MIN_WIDTH)).toBe(true);
    expect(shouldStartCatalogDrag('mouse', DESKTOP_CATALOG_DRAG_MIN_WIDTH - 1)).toBe(false);
  });

  it('keeps one-tap adding available for touch and pen on a landscape tablet', () => {
    expect(shouldStartCatalogDrag('touch', 1024)).toBe(false);
    expect(shouldStartCatalogDrag('pen', 1366)).toBe(false);
  });
});

describe('addAtVisibleCenter', () => {
  it('forwards full preset data payload in planner-add-at-canvas-center', () => {
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        cb(0);
        return 1;
      });
    const dispatchSpy = vi.spyOn(window, 'dispatchEvent');

    const presetComp = {
      type: 'battery',
      label: 'Victron LiFePO4 12,8V 200Ah Smart',
      category: 'Modelle: Batterien',
      description: 'Test',
      icon: () => null,
      presetId: 'victron-lifepo4-12-200-smart',
      data: {
        presetId: 'victron-lifepo4-12-200-smart',
        manufacturer: 'Victron Energy',
        model: 'LiFePO4 Battery 12,8V/200Ah Smart',
        capacity: 200,
        chemistry: 'LiFePO4',
        nominalVoltage: 12.8,
        bmsContinuousDischarge: 400,
      },
    } as unknown as Comp;

    addAtVisibleCenter(presetComp);

    const addCall = dispatchSpy.mock.calls.find(
      (call) => (call[0] as CustomEvent).type === 'planner-add-at-canvas-center'
    );
    expect(addCall).toBeDefined();
    expect((addCall![0] as CustomEvent).detail).toEqual({
      type: 'battery',
      label: 'Victron LiFePO4 12,8V 200Ah Smart',
      watts: undefined,
      data: presetComp.data,
    });

    rafSpy.mockRestore();
    dispatchSpy.mockRestore();
  });
});
