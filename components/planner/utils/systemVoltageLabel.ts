import type { Node } from '@xyflow/react';
import { getSystemVoltage } from '../../../lib/vde-standards';
import { classifySystemVoltage } from '../../../lib/electricalGraph/powerSystem';
import { volts } from '../../../lib/units';

/**
 * Normalisiert eine gemessene/nominale Batteriespannung (z. B. 12,8 V, 25,6 V,
 * 51,2 V) auf die gebräuchliche Anzeige-Spannungsklasse (12, 24 oder 48 V).
 *
 * Nutzt `classifySystemVoltage` aus `lib/electricalGraph/powerSystem.ts` als
 * einzige Klassifikationsquelle.
 */
export function normalizeDisplayVoltage(voltageV: number): number {
  const cls = classifySystemVoltage(volts(voltageV));
  if (cls === '12V') return 12;
  if (cls === '24V') return 24;
  if (cls === '48V') return 48;
  return Number.isFinite(voltageV) && voltageV > 0 ? Math.round(voltageV) : 12;
}

/**
 * Liest die aktive Systemspannung über `getSystemVoltage` (`lib/vde-standards.ts`)
 * und normalisiert sie für UI- und Export-Beschriftungen auf 12 / 24 / 48 V.
 */
export function getDisplaySystemVoltage(nodes: readonly Node[]): number {
  return normalizeDisplayVoltage(Number(getSystemVoltage(nodes as Node[])));
}
