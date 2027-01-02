import { describe, expect, it, vi } from 'vitest';
import {
  createLazyModalEvents,
  ensureBomModalOpenPending,
  ensureShareModalOpenPending,
  hasPendingBomModalOpen,
  hasPendingShareModalOpen,
  OPEN_EBL_WIZARD_EVENT,
  openEblRetrofitWizard,
  requestBomModalOpen,
  requestShareModalOpen,
  subscribeToBomModalOpen,
  subscribeToShareModalOpen,
} from './modalEvents';

describe('createLazyModalEvents', () => {
  it('buffers one pending open request before a subscriber mounts and delivers it once on subscribe', () => {
    const events = createLazyModalEvents('test-lazy-modal-buffer');
    expect(events.hasPendingOpen()).toBe(false);

    events.requestOpen();
    events.requestOpen();
    expect(events.hasPendingOpen()).toBe(true);

    const onOpen = vi.fn();
    const unsubscribe = events.subscribe(onOpen);

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(events.hasPendingOpen()).toBe(false);

    unsubscribe();
  });

  it('delivers subsequent events directly while subscribed and cleans up listeners on unmount', () => {
    const events = createLazyModalEvents('test-lazy-modal-live');
    const onOpen = vi.fn();
    const unsubscribe = events.subscribe(onOpen);

    events.requestOpen();
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(events.hasPendingOpen()).toBe(false);

    // Calling ensureOpenPending while a listener is active must not queue a duplicate open.
    events.ensureOpenPending();
    expect(events.hasPendingOpen()).toBe(false);

    unsubscribe();

    // After unmount, events no longer fire the unsubscribed listener and buffer again.
    events.requestOpen();
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(events.hasPendingOpen()).toBe(true);

    // Drain pending state for clean isolation.
    const secondUnsub = events.subscribe(() => undefined);
    secondUnsub();
  });

  it('dispatches exact CustomEvent names for BOM and Share modal buses', () => {
    const bomListener = vi.fn();
    const shareListener = vi.fn();
    window.addEventListener('show-bom-modal', bomListener);
    window.addEventListener('show-share-modal', shareListener);

    const bomHandler = vi.fn();
    const shareHandler = vi.fn();
    const unsubBom = subscribeToBomModalOpen(bomHandler);
    const unsubShare = subscribeToShareModalOpen(shareHandler);

    requestBomModalOpen();
    requestShareModalOpen();

    expect(bomListener).toHaveBeenCalledTimes(1);
    expect(bomHandler).toHaveBeenCalledTimes(1);
    expect(shareListener).toHaveBeenCalledTimes(1);
    expect(shareHandler).toHaveBeenCalledTimes(1);

    unsubBom();
    unsubShare();
    window.removeEventListener('show-bom-modal', bomListener);
    window.removeEventListener('show-share-modal', shareListener);

    ensureBomModalOpenPending();
    expect(hasPendingBomModalOpen()).toBe(true);
    const drainBomUnsub = subscribeToBomModalOpen(() => undefined);
    drainBomUnsub();
    expect(hasPendingBomModalOpen()).toBe(false);

    ensureShareModalOpenPending();
    expect(hasPendingShareModalOpen()).toBe(true);
    const drainUnsub = subscribeToShareModalOpen(() => undefined);
    drainUnsub();
    expect(hasPendingShareModalOpen()).toBe(false);
  });

  it('dispatches OPEN_EBL_WIZARD_EVENT via openEblRetrofitWizard', () => {
    const listener = vi.fn();
    window.addEventListener(OPEN_EBL_WIZARD_EVENT, listener);

    openEblRetrofitWizard();

    expect(OPEN_EBL_WIZARD_EVENT).toBe('open-ebl-wizard');
    expect(listener).toHaveBeenCalledTimes(1);
    window.removeEventListener(OPEN_EBL_WIZARD_EVENT, listener);
  });
});
