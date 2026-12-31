export interface LazyModalEvents {
  requestOpen: () => void;
  subscribe: (onOpen: () => void) => () => void;
  hasPendingOpen: () => boolean;
  ensureOpenPending: () => void;
}

/** Buffers one open request before a lazy modal mounts and cleans up listeners on unmount. */
export function createLazyModalEvents(eventName: string): LazyModalEvents {
  let listenerCount = 0;
  let pendingOpen = false;

  return {
    hasPendingOpen: () => pendingOpen,
    ensureOpenPending: () => {
      if (listenerCount === 0) pendingOpen = true;
    },
    requestOpen: () => {
      if (typeof window === 'undefined') return;
      if (listenerCount === 0) pendingOpen = true;
      window.dispatchEvent(new CustomEvent(eventName));
    },
    subscribe: (onOpen: () => void) => {
      if (typeof window === 'undefined') return () => undefined;
      const handleOpen = () => onOpen();
      window.addEventListener(eventName, handleOpen);
      listenerCount += 1;
      if (pendingOpen) {
        pendingOpen = false;
        onOpen();
      }
      return () => {
        window.removeEventListener(eventName, handleOpen);
        listenerCount = Math.max(0, listenerCount - 1);
      };
    },
  };
}

const bomModalEvents = createLazyModalEvents('show-bom-modal');
const shareModalEvents = createLazyModalEvents('show-share-modal');

export const {
  hasPendingOpen: hasPendingBomModalOpen,
  ensureOpenPending: ensureBomModalOpenPending,
  requestOpen: requestBomModalOpen,
  subscribe: subscribeToBomModalOpen,
} = bomModalEvents;
export const {
  hasPendingOpen: hasPendingShareModalOpen,
  ensureOpenPending: ensureShareModalOpenPending,
  requestOpen: requestShareModalOpen,
  subscribe: subscribeToShareModalOpen,
} = shareModalEvents;

export const OPEN_EBL_WIZARD_EVENT = 'open-ebl-wizard';

export function openEblRetrofitWizard(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(OPEN_EBL_WIZARD_EVENT));
}
