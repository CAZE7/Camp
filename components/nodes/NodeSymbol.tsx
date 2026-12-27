'use client';

import { cn } from '@/lib/utils';
import { IEC_SYMBOLS, type IecSymbolIcon, type NodeSymbolKind } from './iecSymbols';

/**
 * IEC-60617-Symbolik und IEC-81346-Kennbuchstaben.
 * Alle 19 elektrischen Knotentypen rendern ein eigenes Inline-SVG aus `iecSymbols.tsx`
 * (24×24, 1.5 px Strichstärke, currentColor, non-scaling-stroke) ohne Lucide-Fallback.
 */
const SYMBOLS: Record<
  NodeSymbolKind,
  { symbol: IecSymbolIcon; code: string; tone: string; dinCode: string }
> = {
  battery: { symbol: IEC_SYMBOLS.battery, code: 'BAT', dinCode: 'G1', tone: 'node-symbol--dc' },
  powerstation: {
    symbol: IEC_SYMBOLS.powerstation,
    code: 'PS',
    dinCode: 'G7',
    tone: 'node-symbol--dc',
  },
  charger: { symbol: IEC_SYMBOLS.charger, code: 'CHG', dinCode: 'G2', tone: 'node-symbol--measure' },
  mpptController: {
    symbol: IEC_SYMBOLS.mpptController,
    code: 'MPPT',
    dinCode: 'G4',
    tone: 'node-symbol--solar',
  },
  dcdcCharger: { symbol: IEC_SYMBOLS.dcdcCharger, code: 'DC-DC', dinCode: 'G5', tone: 'node-symbol--dc' },
  acBatteryCharger: {
    symbol: IEC_SYMBOLS.acBatteryCharger,
    code: 'AC CHG',
    dinCode: 'G6',
    tone: 'node-symbol--ac',
  },
  consumer: { symbol: IEC_SYMBOLS.consumer, code: 'LOAD', dinCode: 'E1', tone: 'node-symbol--load' },
  'consumer-ac': {
    symbol: IEC_SYMBOLS['consumer-ac'],
    code: 'AC LOAD',
    dinCode: 'E2',
    tone: 'node-symbol--ac',
  },
  fuse: { symbol: IEC_SYMBOLS.fuse, code: 'FUSE', dinCode: 'F1', tone: 'node-symbol--protect' },
  mainSwitch: {
    symbol: IEC_SYMBOLS.mainSwitch,
    code: 'SWITCH',
    dinCode: 'Q1',
    tone: 'node-symbol--protect',
  },
  ground: { symbol: IEC_SYMBOLS.ground, code: 'GND', dinCode: 'GND', tone: 'node-symbol--ground' },
  inverter: { symbol: IEC_SYMBOLS.inverter, code: 'INV', dinCode: 'T1', tone: 'node-symbol--ac' },
  shore: { symbol: IEC_SYMBOLS.shore, code: 'AC IN', dinCode: 'X1', tone: 'node-symbol--ac' },
  transferSwitch: { symbol: IEC_SYMBOLS.transferSwitch, code: 'ATS', dinCode: 'K1', tone: 'node-symbol--ac' },
  electroblock: {
    symbol: IEC_SYMBOLS.electroblock,
    code: 'EBL',
    dinCode: 'A1',
    tone: 'node-symbol--measure',
  },
  shunt: { symbol: IEC_SYMBOLS.shunt, code: 'SHUNT', dinCode: 'R1', tone: 'node-symbol--measure' },
  solar: { symbol: IEC_SYMBOLS.solar, code: 'PV', dinCode: 'G3', tone: 'node-symbol--solar' },
  busbar: { symbol: IEC_SYMBOLS.busbar, code: 'BUS', dinCode: 'W1', tone: 'node-symbol--measure' },
  fusedBusbar: { symbol: IEC_SYMBOLS.fusedBusbar, code: 'DIST', dinCode: 'W2', tone: 'node-symbol--protect' },
  conduit: { symbol: IEC_SYMBOLS.conduit, code: 'WIRE', dinCode: 'W3', tone: 'node-symbol--measure' },
};

export type { NodeSymbolKind };

export function NodeSymbol({ kind, dinCode: dinCodeOverride }: { kind: NodeSymbolKind; dinCode?: string }) {
  const { symbol: SymbolIcon, code, tone, dinCode: baseDinCode } = SYMBOLS[kind];
  const dinCode = dinCodeOverride ?? baseDinCode;

  return (
    <div className={cn('node-symbol', tone)} aria-hidden="true" data-din={dinCode} data-designator={dinCode}>
      <span className="node-symbol__icon">
        <SymbolIcon size={21} />
      </span>
      <span className="node-symbol__identity">
        <span className="node-symbol__code" data-testid="din-code">
          {code}
        </span>
        <span className="node-symbol__din-code" title={dinCode}>
          · {dinCode}
        </span>
      </span>
    </div>
  );
}
