import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { APP_PREFERENCES_STORAGE_KEY } from './storageKeys';
import { EMPTY_SIZING_HANDOFF } from './sizingHandoff';
import { migrateAppPersisted, useAppStore } from './store';

describe('useAppStore', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useAppStore.setState({
      calculatedSolarWatts: 0,
      hasOnboarded: false,
      sizingHandoff: EMPTY_SIZING_HANDOFF,
      pendingHandoffArrival: false,
    });
  });

  it('should initialize with default values', () => {
    const { result } = renderHook(() => useAppStore());
    expect(result.current.calculatedSolarWatts).toBe(0);
    expect(result.current.sizingHandoff).toEqual({});
    expect(result.current.pendingHandoffArrival).toBe(false);
  });

  it('marks, persists, consumes, and clears pendingHandoffArrival', () => {
    const { result } = renderHook(() => useAppStore());

    act(() => {
      result.current.setSizingHandoff('roofSolar', { totalWatts: 300, panelCount: 2, updatedAt: 99 });
      result.current.markSizingHandoffArrival();
    });
    expect(result.current.pendingHandoffArrival).toBe(true);
    expect(window.localStorage.getItem(APP_PREFERENCES_STORAGE_KEY)).toContain(
      '"pendingHandoffArrival":true'
    );

    act(() => {
      result.current.consumeSizingHandoffArrival();
    });
    expect(result.current.pendingHandoffArrival).toBe(false);

    act(() => {
      result.current.markSizingHandoffArrival();
      result.current.clearSizingHandoff();
    });
    expect(result.current.pendingHandoffArrival).toBe(false);
    expect(result.current.sizingHandoff).toEqual({});

    // Valid persisted boolean survives migration; invalid values are ignored.
    expect(migrateAppPersisted({ pendingHandoffArrival: true }, 3).pendingHandoffArrival).toBe(true);
    expect(migrateAppPersisted({ pendingHandoffArrival: 'yes' }, 3).pendingHandoffArrival).toBeUndefined();
  });

  it('should set calculatedSolarWatts', () => {
    const { result } = renderHook(() => useAppStore());

    act(() => {
      result.current.setCalculatedSolarWatts(400);
    });

    expect(result.current.calculatedSolarWatts).toBe(400);
  });

  it('should retain state changes in memory across calls', () => {
    const { result } = renderHook(() => useAppStore());

    act(() => {
      result.current.setCalculatedSolarWatts(400);
    });

    expect(result.current.calculatedSolarWatts).toBe(400);
    expect(window.localStorage.getItem(APP_PREFERENCES_STORAGE_KEY)).toContain('400');
  });

  it('persists onboarding, solar wattage, and sizingHandoff payloads', () => {
    const { result } = renderHook(() => useAppStore());
    act(() => {
      result.current.setHasOnboarded(true);
      result.current.setCalculatedSolarWatts(320);
      result.current.setSizingHandoff('battery', {
        recommendedNominalAh: 200,
        chemistry: 'LiFePO4',
        systemVoltageV: 12,
        chargeCurrentA: 40,
        dailyEnergyWh: 1200,
        autonomyDays: 2,
        updatedAt: 12345,
      });
    });
    const saved = window.localStorage.getItem(APP_PREFERENCES_STORAGE_KEY);
    expect(saved).toContain('"hasOnboarded":true');
    expect(saved).toContain('"calculatedSolarWatts":320');
    expect(saved).toContain('"recommendedNominalAh":200');

    act(() => {
      result.current.clearSizingHandoff('battery');
    });
    expect(result.current.sizingHandoff.battery).toBeUndefined();

    act(() => {
      result.current.setSizingHandoff('roofSolar', { totalWatts: 300, panelCount: 2, updatedAt: 99 });
      result.current.clearSizingHandoff();
    });
    expect(result.current.sizingHandoff).toEqual({});
  });

  it('migrates v1/v2 persisted state to v3 without losing calculatedSolarWatts or hasOnboarded', () => {
    expect(migrateAppPersisted(null, 1)).toEqual({ sizingHandoff: {} });
    expect(migrateAppPersisted({ calculatedSolarWatts: -5, hasOnboarded: 'yes' }, 1)).toEqual({
      sizingHandoff: {},
    });

    const migratedV1 = migrateAppPersisted(
      { isProMode: true, calculatedSolarWatts: 400, hasOnboarded: true },
      1
    );
    expect(migratedV1).toEqual({
      calculatedSolarWatts: 400,
      hasOnboarded: true,
      sizingHandoff: {},
    });

    const migratedV2 = migrateAppPersisted(
      {
        calculatedSolarWatts: 250,
        hasOnboarded: false,
        sizingHandoff: {
          roofSolar: { totalWatts: 250, panelCount: 1, updatedAt: 999 },
          battery: { recommendedNominalAh: 'corrupt' },
        },
      },
      2
    );
    expect(migratedV2.calculatedSolarWatts).toBe(250);
    expect(migratedV2.hasOnboarded).toBe(false);
    expect(migratedV2.sizingHandoff).toEqual({
      roofSolar: { totalWatts: 250, panelCount: 1, updatedAt: 999 },
    });
  });
});
