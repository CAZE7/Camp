import { describe, expect, it } from 'vitest';
import {
  hasAcConverterTransferSwitchScope,
  hasExplicitAcConverterField,
  isAcConverterNodeType,
  isCombiAcConverterData,
  parsePositiveAcConverterRating,
  readAcConverterChargerAmps,
} from './acConverter';

describe('lib/domain/acConverter', () => {
  it('recognizes both inverter and powerstation as AC converter node types', () => {
    expect(isAcConverterNodeType('inverter')).toBe(true);
    expect(isAcConverterNodeType('powerstation')).toBe(true);
    expect(isAcConverterNodeType('transferSwitch')).toBe(false);
    expect(isAcConverterNodeType('battery')).toBe(false);
    expect(isAcConverterNodeType(undefined)).toBe(false);
    expect(isAcConverterNodeType(null)).toBe(false);
  });

  it('parses positive numeric and comma/dot string ratings and rejects invalid values', () => {
    expect(parsePositiveAcConverterRating(16)).toBe(16);
    expect(parsePositiveAcConverterRating('16,5')).toBe(16.5);
    expect(parsePositiveAcConverterRating(' 32 ')).toBe(32);
    expect(Number.isNaN(parsePositiveAcConverterRating(0))).toBe(true);
    expect(Number.isNaN(parsePositiveAcConverterRating(-10))).toBe(true);
    expect(Number.isNaN(parsePositiveAcConverterRating(''))).toBe(true);
    expect(Number.isNaN(parsePositiveAcConverterRating('abc'))).toBe(true);
    expect(Number.isNaN(parsePositiveAcConverterRating(undefined))).toBe(true);
  });

  it('detects explicit field presence without treating 0 as missing', () => {
    expect(hasExplicitAcConverterField(16)).toBe(true);
    expect(hasExplicitAcConverterField(0)).toBe(true);
    expect(hasExplicitAcConverterField('10')).toBe(true);
    expect(hasExplicitAcConverterField('')).toBe(false);
    expect(hasExplicitAcConverterField(null)).toBe(false);
    expect(hasExplicitAcConverterField(undefined)).toBe(false);
  });

  it('determines combi status from hasTransferSwitch or positive chargerAmps only (ignoring maxDcInAmps)', () => {
    expect(isCombiAcConverterData({ hasTransferSwitch: true })).toBe(true);
    expect(isCombiAcConverterData({ chargerAmps: 100 })).toBe(true);
    expect(isCombiAcConverterData({ chargerAmps: '70' })).toBe(true);
    // maxDcInAmps (Alternator Charger DC input) must NOT mark a powerstation as AC combi
    expect(isCombiAcConverterData({ maxDcInAmps: 60 })).toBe(false);
    expect(isCombiAcConverterData({ hasTransferSwitch: false, chargerAmps: 0 })).toBe(false);
    expect(isCombiAcConverterData(undefined)).toBe(false);
  });

  it('evaluates transfer-switch scope from hasTransferSwitch or explicit transferSwitchAmps', () => {
    expect(hasAcConverterTransferSwitchScope({ hasTransferSwitch: true })).toBe(true);
    expect(hasAcConverterTransferSwitchScope({ transferSwitchAmps: 16 })).toBe(true);
    expect(hasAcConverterTransferSwitchScope({ transferSwitchAmps: 0 })).toBe(true);
    expect(hasAcConverterTransferSwitchScope({ hasTransferSwitch: false })).toBe(false);
    expect(hasAcConverterTransferSwitchScope({ hasTransferSwitch: false, transferSwitchAmps: 16 })).toBe(
      false
    );
    expect(hasAcConverterTransferSwitchScope({ hasTransferSwitch: false, transferSwitchAmps: 0 })).toBe(
      false
    );
    expect(hasAcConverterTransferSwitchScope(undefined)).toBe(false);
  });

  it('reads positive chargerAmps or falls back to 0 for non-positive/missing values', () => {
    expect(readAcConverterChargerAmps({ chargerAmps: 100 })).toBe(100);
    expect(readAcConverterChargerAmps({ chargerAmps: '70,5' })).toBe(70.5);
    expect(readAcConverterChargerAmps({ chargerAmps: 0 })).toBe(0);
    expect(readAcConverterChargerAmps({ chargerAmps: -20 })).toBe(0);
    expect(readAcConverterChargerAmps({ maxDcInAmps: 60 })).toBe(0);
    expect(readAcConverterChargerAmps(undefined)).toBe(0);
  });
});
