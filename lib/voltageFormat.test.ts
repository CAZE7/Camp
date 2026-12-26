import { describe, expect, it } from 'vitest';

import { SYSTEM_VOLTAGES } from './cableSizing';
import {
  formatAllowedVoltageDropList,
  formatCompactVoltageList,
  formatHyphenatedVoltageList,
  formatSlashVoltageList,
  formatVoltageList,
} from './voltageFormat';

describe('lib/voltageFormat', () => {
  it('formatiert Systemspannungen als lesbare Liste mit und/oder', () => {
    expect(formatVoltageList()).toBe('12 V, 24 V und 48 V');
    expect(formatVoltageList(SYSTEM_VOLTAGES, 'oder')).toBe('12 V, 24 V oder 48 V');
    expect(formatVoltageList([12, 24], 'und')).toBe('12 V und 24 V');
    expect(formatVoltageList([12])).toBe('12 V');
    expect(formatVoltageList([])).toBe('');
  });

  it('formatiert Systemspannungen kompakt mit einmaliger Einheit', () => {
    expect(formatCompactVoltageList()).toBe('12, 24 und 48 V');
    expect(formatCompactVoltageList(SYSTEM_VOLTAGES, 'oder')).toBe('12, 24 oder 48 V');
    expect(formatCompactVoltageList([12, 24])).toBe('12 und 24 V');
    expect(formatCompactVoltageList([12])).toBe('12 V');
    expect(formatCompactVoltageList([])).toBe('');
  });

  it('formatiert Systemspannungen als gekoppelte Vorsilbe', () => {
    expect(formatHyphenatedVoltageList()).toBe('12-V-, 24-V- und 48-V-');
    expect(formatHyphenatedVoltageList(SYSTEM_VOLTAGES, 'oder')).toBe('12-V-, 24-V- oder 48-V-');
    expect(formatHyphenatedVoltageList([...SYSTEM_VOLTAGES, 230], 'und')).toBe(
      '12-V-, 24-V-, 48-V- und 230-V-'
    );
    expect(formatHyphenatedVoltageList([12])).toBe('12-V-');
    expect(formatHyphenatedVoltageList([])).toBe('');
  });

  it('formatiert Systemspannungen mit Schrägstrich für Wasserzeichen', () => {
    expect(formatSlashVoltageList()).toBe('12V/24V/48V');
    expect(formatSlashVoltageList([12])).toBe('12V');
    expect(formatSlashVoltageList([])).toBe('');
  });

  it('leitet die 3-%-Spannungsfallwerte aus allowedVoltageDropFor ab', () => {
    expect(formatAllowedVoltageDropList()).toBe('0,36 V bei 12 V, 0,72 V bei 24 V, 1,44 V bei 48 V');
    expect(formatAllowedVoltageDropList([12])).toBe('0,36 V bei 12 V');
    expect(formatAllowedVoltageDropList([])).toBe('');
  });
});
