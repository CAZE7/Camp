import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

import {
  APP_PREFERENCES_STORAGE_KEY,
  LEGACY_APP_PREFERENCES_STORAGE_KEY,
  withLegacyTakeover,
} from './storageKeys';

import {
  EMPTY_SIZING_HANDOFF,
  sanitizeSizingHandoff,
  type SizingHandoffKey,
  type SizingHandoffState,
} from './sizingHandoffCore';

export interface AppState {
  calculatedSolarWatts: number;
  setCalculatedSolarWatts: (watts: number) => void;
  hasOnboarded: boolean;
  setHasOnboarded: (val: boolean) => void;
  sizingHandoff: SizingHandoffState;
  /**
   * Markiert eine frische Übergabe aus einem der elektrischen Rechner oder dem
   * Dach-Planer, damit `/planer/` beim Einstieg einmalig in den Elektrik-Modus
   * wechselt und das Flag danach konsumiert.
   */
  pendingHandoffArrival: boolean;
  setSizingHandoff: <K extends SizingHandoffKey>(key: K, payload: NonNullable<SizingHandoffState[K]>) => void;
  markSizingHandoffArrival: () => void;
  consumeSizingHandoffArrival: () => void;
  clearSizingHandoff: (key?: SizingHandoffKey) => void;
}

const APP_STORAGE_VERSION = 3;

/**
 * Verteidigt die App-Präferenzen gegen veraltete/teilkorrupte localStorage-
 * Stände. Jeder Feldzugriff ist defensiv, damit ein alter Stand keinen
 * Laufzeitfehler auslöst.
 *
 * Versionsverlauf:
 *   1: ursprüngliche Felder isProMode, calculatedSolarWatts, hasOnboarded
 *   2: isProMode entfernt (alle Fach-Infos sind jetzt sichtbar); bereinigt
 *   3: sizingHandoff hinzugefügt (Übergabe aus Einzelrechnern & Dach-Planer)
 */
export function migrateAppPersisted(persisted: unknown, version: number): Partial<AppState> {
  const p = (persisted ?? {}) as Partial<AppState>;
  const safe: Partial<AppState> = {};

  if (
    typeof p.calculatedSolarWatts === 'number' &&
    Number.isFinite(p.calculatedSolarWatts) &&
    p.calculatedSolarWatts >= 0
  ) {
    safe.calculatedSolarWatts = p.calculatedSolarWatts;
  }
  if (typeof p.hasOnboarded === 'boolean') safe.hasOnboarded = p.hasOnboarded;
  if (typeof p.pendingHandoffArrival === 'boolean') safe.pendingHandoffArrival = p.pendingHandoffArrival;

  safe.sizingHandoff = sanitizeSizingHandoff(p.sizingHandoff);

  void version;
  return safe;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      calculatedSolarWatts: 0,
      setCalculatedSolarWatts: (watts) => set({ calculatedSolarWatts: watts }),
      hasOnboarded: false,
      setHasOnboarded: (val) => set({ hasOnboarded: val }),
      sizingHandoff: EMPTY_SIZING_HANDOFF,
      pendingHandoffArrival: false,
      setSizingHandoff: (key, payload) =>
        set((state) => ({
          sizingHandoff: {
            ...state.sizingHandoff,
            [key]: payload,
          },
        })),
      markSizingHandoffArrival: () => set({ pendingHandoffArrival: true }),
      consumeSizingHandoffArrival: () => set({ pendingHandoffArrival: false }),
      clearSizingHandoff: (key) =>
        set((state) => {
          if (!key) return { sizingHandoff: EMPTY_SIZING_HANDOFF, pendingHandoffArrival: false };
          const next = { ...state.sizingHandoff };
          delete next[key];
          return {
            sizingHandoff: next,
            ...(Object.keys(next).length === 0 ? { pendingHandoffArrival: false } : {}),
          };
        }),
    }),
    {
      name: APP_PREFERENCES_STORAGE_KEY,
      version: APP_STORAGE_VERSION,
      storage: createJSONStorage(() =>
        withLegacyTakeover(localStorage, APP_PREFERENCES_STORAGE_KEY, LEGACY_APP_PREFERENCES_STORAGE_KEY)
      ),
      migrate: (persisted, version) => migrateAppPersisted(persisted, version) as AppState,
      partialize: (state) => ({
        calculatedSolarWatts: state.calculatedSolarWatts,
        hasOnboarded: state.hasOnboarded,
        sizingHandoff: state.sizingHandoff,
        pendingHandoffArrival: state.pendingHandoffArrival,
      }),
    }
  )
);
