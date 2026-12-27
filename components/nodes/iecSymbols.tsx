import type React from 'react';

/**
 * Einheitliche IEC-60617-Schaltzeichen (24×24, 1.5 px Strichstärke, currentColor,
 * non-scaling-stroke) für Canvas (`NodeSymbol`) und Bauteil-Palette (`builtinComponents`).
 */

export interface IecSymbolProps {
  size?: number | string;
  className?: string;
  'aria-hidden'?: boolean | 'true' | 'false';
}

export type IecSymbolIcon = React.FC<IecSymbolProps>;

export type NodeSymbolKind =
  | 'battery'
  | 'powerstation'
  | 'charger'
  | 'mpptController'
  | 'dcdcCharger'
  | 'acBatteryCharger'
  | 'consumer'
  | 'consumer-ac'
  | 'fuse'
  | 'mainSwitch'
  | 'ground'
  | 'inverter'
  | 'shore'
  | 'transferSwitch'
  | 'electroblock'
  | 'shunt'
  | 'solar'
  | 'busbar'
  | 'fusedBusbar'
  | 'conduit';

const NON_SCALING_STYLE: React.CSSProperties = { vectorEffect: 'non-scaling-stroke' };

function IecSvg({
  size = 21,
  className,
  symbolKind,
  children,
  'aria-hidden': ariaHidden = true,
}: IecSymbolProps & { symbolKind: NodeSymbolKind; children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={NON_SCALING_STYLE}
      data-iec-symbol={symbolKind}
      aria-hidden={ariaHidden}
    >
      {children}
    </svg>
  );
}

/** IEC 60617-S00500: Mehrzellen-Batterie — vier massive Platten (lang dünn / kurz dick). */
export function IecBatteryIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="battery">
      <line x1="2" y1="12" x2="6" y2="12" vectorEffect="non-scaling-stroke" />
      <line x1="6" y1="5" x2="6" y2="19" vectorEffect="non-scaling-stroke" />
      <rect x="9.25" y="8" width="2" height="8" rx="0.4" fill="currentColor" stroke="none" />
      <line x1="14" y1="5" x2="14" y2="19" vectorEffect="non-scaling-stroke" />
      <rect x="17.25" y="8" width="2" height="8" rx="0.4" fill="currentColor" stroke="none" />
      <line x1="19.25" y1="12" x2="22" y2="12" vectorEffect="non-scaling-stroke" />
    </IecSvg>
  );
}

/** IEC 60617-S00579: Sicherung — durchgehender Schmelzleiter im Rechteck (kein ANSI-Zickzack). */
export function IecFuseIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="fuse">
      <line x1="2" y1="12" x2="22" y2="12" vectorEffect="non-scaling-stroke" />
      <rect x="6" y="8" width="12" height="8" rx="1" vectorEffect="non-scaling-stroke" />
    </IecSvg>
  );
}

/** IEC 60617-S00288: Trennschalter — offene Schaltstrecke mit senkrechtem Trennbalken. */
export function IecMainSwitchIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="mainSwitch">
      <line x1="2" y1="15" x2="8" y2="15" vectorEffect="non-scaling-stroke" />
      <circle cx="8" cy="15" r="1.25" fill="currentColor" stroke="none" />
      <line x1="8" y1="15" x2="15.5" y2="7.5" vectorEffect="non-scaling-stroke" />
      <line x1="16" y1="11.5" x2="16" y2="18.5" vectorEffect="non-scaling-stroke" />
      <line x1="16" y1="15" x2="22" y2="15" vectorEffect="non-scaling-stroke" />
    </IecSvg>
  );
}

/** IEC 60617-S00194: Masse / Karosserie — Rechensymbol statt Schutzerde (S00190). */
export function IecGroundIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="ground">
      <line x1="12" y1="4" x2="12" y2="13" vectorEffect="non-scaling-stroke" />
      <line x1="5" y1="13" x2="19" y2="13" vectorEffect="non-scaling-stroke" />
      <line x1="7" y1="13" x2="4.5" y2="19" vectorEffect="non-scaling-stroke" />
      <line x1="12" y1="13" x2="9.5" y2="19" vectorEffect="non-scaling-stroke" />
      <line x1="17" y1="13" x2="14.5" y2="19" vectorEffect="non-scaling-stroke" />
    </IecSvg>
  );
}

/** IEC 60617-S00807: Wechselrichter — Umrichterblock mit Diagonale, DC (=) und AC (~). */
export function IecInverterIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="inverter">
      <rect x="3" y="4" width="18" height="16" rx="1" vectorEffect="non-scaling-stroke" />
      <line x1="3" y1="20" x2="21" y2="4" vectorEffect="non-scaling-stroke" />
      <line x1="6" y1="8" x2="10.5" y2="8" vectorEffect="non-scaling-stroke" />
      <line x1="6" y1="10.5" x2="10.5" y2="10.5" vectorEffect="non-scaling-stroke" />
      <path d="M12.5 16 Q14.2 13.5 16 16 T19.5 16" vectorEffect="non-scaling-stroke" />
    </IecSvg>
  );
}

/** IEC 60617: PV-Generator / Solarmodul mit 1.5 px Strichstärke und Lichteinfall. */
export function IecSolarIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="solar">
      <rect x="3" y="7" width="13" height="12" rx="1" vectorEffect="non-scaling-stroke" />
      <line x1="3" y1="13" x2="16" y2="13" vectorEffect="non-scaling-stroke" />
      <line x1="9.5" y1="7" x2="9.5" y2="19" vectorEffect="non-scaling-stroke" />
      <line x1="21" y1="4" x2="17.5" y2="7.5" vectorEffect="non-scaling-stroke" />
      <path d="M17.5 5.5 L17.5 7.5 L19.5 7.5" vectorEffect="non-scaling-stroke" />
      <line x1="21" y1="10" x2="17.5" y2="13.5" vectorEffect="non-scaling-stroke" />
      <path d="M17.5 11.5 L17.5 13.5 L19.5 13.5" vectorEffect="non-scaling-stroke" />
    </IecSvg>
  );
}

/** Multifunktions-Elektroblock (EBL): AC/DC-Umrichterblock mit Diagonale und Abgangszweigen. */
export function IecElectroblockIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="electroblock">
      <rect x="3" y="3" width="18" height="14.5" rx="1" vectorEffect="non-scaling-stroke" />
      <line x1="3" y1="17.5" x2="21" y2="3" vectorEffect="non-scaling-stroke" />
      <path d="M5.5 7.5 Q7 5.5 8.5 7.5 T11.5 7.5" vectorEffect="non-scaling-stroke" />
      <line x1="13.5" y1="12.5" x2="18.5" y2="12.5" vectorEffect="non-scaling-stroke" />
      <line x1="13.5" y1="14.8" x2="18.5" y2="14.8" vectorEffect="non-scaling-stroke" />
      <line x1="7" y1="17.5" x2="7" y2="21.5" vectorEffect="non-scaling-stroke" />
      <line x1="12" y1="17.5" x2="12" y2="21.5" vectorEffect="non-scaling-stroke" />
      <line x1="17" y1="17.5" x2="17" y2="21.5" vectorEffect="non-scaling-stroke" />
    </IecSvg>
  );
}

/** Sicherungsverteiler: Sammelschiene mit integrierten Schmelzsicherungen in den Abgängen. */
export function IecFusedBusbarIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="fusedBusbar">
      <line x1="3" y1="5" x2="21" y2="5" vectorEffect="non-scaling-stroke" />
      <line x1="8" y1="5" x2="8" y2="20.5" vectorEffect="non-scaling-stroke" />
      <line x1="16" y1="5" x2="16" y2="20.5" vectorEffect="non-scaling-stroke" />
      <rect x="5.75" y="10" width="4.5" height="6.5" rx="0.5" vectorEffect="non-scaling-stroke" />
      <rect x="13.75" y="10" width="4.5" height="6.5" rx="0.5" vectorEffect="non-scaling-stroke" />
    </IecSvg>
  );
}

/** Sammelschiene: Verteilerschiene mit Abgangsklemmen. */
export function IecBusbarIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="busbar">
      <line x1="3" y1="9" x2="21" y2="9" vectorEffect="non-scaling-stroke" />
      <line x1="7" y1="9" x2="7" y2="18" vectorEffect="non-scaling-stroke" />
      <line x1="12" y1="9" x2="12" y2="18" vectorEffect="non-scaling-stroke" />
      <line x1="17" y1="9" x2="17" y2="18" vectorEffect="non-scaling-stroke" />
      <circle cx="7" cy="9" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="12" cy="9" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="17" cy="9" r="1.25" fill="currentColor" stroke="none" />
    </IecSvg>
  );
}

/** IEC 60617-S00555: Messwiderstand (Shunt) mit zwei Spannungsabgriffen. */
export function IecShuntIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="shunt">
      <line x1="2" y1="10" x2="6" y2="10" vectorEffect="non-scaling-stroke" />
      <rect x="6" y="7" width="12" height="6" rx="0.75" vectorEffect="non-scaling-stroke" />
      <line x1="18" y1="10" x2="22" y2="10" vectorEffect="non-scaling-stroke" />
      <line x1="8.5" y1="13" x2="8.5" y2="19" vectorEffect="non-scaling-stroke" />
      <line x1="15.5" y1="13" x2="15.5" y2="19" vectorEffect="non-scaling-stroke" />
      <circle cx="8.5" cy="19" r="1" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="19" r="1" fill="currentColor" stroke="none" />
    </IecSvg>
  );
}

/** Solar-Laderegler (MPPT): DC-DC-Wandlerblock mit PV-Strahlungsmarkierung. */
export function IecMpptControllerIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="mpptController">
      <rect x="3" y="4" width="18" height="16" rx="1" vectorEffect="non-scaling-stroke" />
      <line x1="3" y1="20" x2="21" y2="4" vectorEffect="non-scaling-stroke" />
      <circle cx="8" cy="8.5" r="2" vectorEffect="non-scaling-stroke" />
      <line x1="8" y1="5.25" x2="8" y2="5.75" vectorEffect="non-scaling-stroke" />
      <line x1="11.25" y1="8.5" x2="11.75" y2="8.5" vectorEffect="non-scaling-stroke" />
      <line x1="13.5" y1="14.5" x2="18.5" y2="14.5" vectorEffect="non-scaling-stroke" />
      <line x1="13.5" y1="17" x2="18.5" y2="17" vectorEffect="non-scaling-stroke" />
    </IecSvg>
  );
}

/** IEC 60617-S00806: DC-DC-Wandler / Ladebooster (= / =). */
export function IecDcdcChargerIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="dcdcCharger">
      <rect x="3" y="4" width="18" height="16" rx="1" vectorEffect="non-scaling-stroke" />
      <line x1="3" y1="20" x2="21" y2="4" vectorEffect="non-scaling-stroke" />
      <line x1="5.5" y1="8" x2="10.5" y2="8" vectorEffect="non-scaling-stroke" />
      <line x1="5.5" y1="10.5" x2="10.5" y2="10.5" vectorEffect="non-scaling-stroke" />
      <line x1="13.5" y1="14.5" x2="18.5" y2="14.5" vectorEffect="non-scaling-stroke" />
      <line x1="13.5" y1="17" x2="18.5" y2="17" vectorEffect="non-scaling-stroke" />
    </IecSvg>
  );
}

/** IEC 60617-S00805: AC-DC-Gleichrichter / 230-V-Ladegerät (~ / =). */
export function IecAcBatteryChargerIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="acBatteryCharger">
      <rect x="3" y="4" width="18" height="16" rx="1" vectorEffect="non-scaling-stroke" />
      <line x1="3" y1="20" x2="21" y2="4" vectorEffect="non-scaling-stroke" />
      <path d="M5.5 9 Q7 6.5 8.5 9 T11.5 9" vectorEffect="non-scaling-stroke" />
      <line x1="13.5" y1="14.5" x2="18.5" y2="14.5" vectorEffect="non-scaling-stroke" />
      <line x1="13.5" y1="17" x2="18.5" y2="17" vectorEffect="non-scaling-stroke" />
    </IecSvg>
  );
}

/** Alt-Typ Ladegerät (`charger`): eigenständiger Umrichterblock mit Flussrichtung. */
export function IecChargerIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="charger">
      <rect x="3" y="4" width="18" height="16" rx="1" vectorEffect="non-scaling-stroke" />
      <line x1="3" y1="20" x2="21" y2="4" vectorEffect="non-scaling-stroke" />
      <line x1="6" y1="9" x2="10.5" y2="9" vectorEffect="non-scaling-stroke" />
      <line x1="13" y1="15.5" x2="18.5" y2="15.5" vectorEffect="non-scaling-stroke" />
      <path d="M16.5 13.5 L18.5 15.5 L16.5 17.5" vectorEffect="non-scaling-stroke" />
    </IecSvg>
  );
}

/** IEC 60617: AC-Steckverbinder / Landstrom-Einspeisung. */
export function IecShoreIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="shore">
      <path d="M8 6.5 Q10 4 12 6.5 T16 6.5" vectorEffect="non-scaling-stroke" />
      <line x1="2" y1="14.5" x2="11" y2="14.5" vectorEffect="non-scaling-stroke" />
      <path d="M14.5 11 A3.5 3.5 0 0 0 14.5 18" vectorEffect="non-scaling-stroke" />
      <line x1="14.5" y1="14.5" x2="22" y2="14.5" vectorEffect="non-scaling-stroke" />
    </IecSvg>
  );
}

/** IEC 60617: Verriegelter Zweiquellen-Umschalter (Netzvorrangschaltung / ATS). */
export function IecTransferSwitchIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="transferSwitch">
      <line x1="2" y1="7" x2="7" y2="7" vectorEffect="non-scaling-stroke" />
      <circle cx="7" cy="7" r="1.25" fill="currentColor" stroke="none" />
      <line x1="2" y1="17" x2="7" y2="17" vectorEffect="non-scaling-stroke" />
      <circle cx="7" cy="17" r="1.25" fill="currentColor" stroke="none" />
      <line x1="5" y1="9.5" x2="5" y2="14.5" strokeDasharray="2 1.5" vectorEffect="non-scaling-stroke" />
      <line x1="17" y1="12" x2="8.25" y2="7.5" vectorEffect="non-scaling-stroke" />
      <circle cx="17" cy="12" r="1.25" fill="currentColor" stroke="none" />
      <line x1="17" y1="12" x2="22" y2="12" vectorEffect="non-scaling-stroke" />
    </IecSvg>
  );
}

/** DC-Verbraucherblock mit Gleichstrom-Kennzeichnung (=). */
export function IecConsumerIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="consumer">
      <line x1="2" y1="12" x2="5" y2="12" vectorEffect="non-scaling-stroke" />
      <rect x="5" y="6" width="14" height="12" rx="1" vectorEffect="non-scaling-stroke" />
      <line x1="9" y1="10.5" x2="15" y2="10.5" vectorEffect="non-scaling-stroke" />
      <line x1="9" y1="13.5" x2="15" y2="13.5" vectorEffect="non-scaling-stroke" />
      <line x1="19" y1="12" x2="22" y2="12" vectorEffect="non-scaling-stroke" />
    </IecSvg>
  );
}

/** AC-Verbraucherblock mit Wechselstrom-Sinuswelle (~). */
export function IecConsumerAcIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="consumer-ac">
      <line x1="2" y1="12" x2="5" y2="12" vectorEffect="non-scaling-stroke" />
      <rect x="5" y="6" width="14" height="12" rx="1" vectorEffect="non-scaling-stroke" />
      <path d="M8 12 Q10 9 12 12 T16 12" vectorEffect="non-scaling-stroke" />
      <line x1="19" y1="12" x2="22" y2="12" vectorEffect="non-scaling-stroke" />
    </IecSvg>
  );
}

/** Leerrohr / Schutzrohr: gestrichelte Schutzhülle um durchgehenden Leiter. */
export function IecConduitIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="conduit">
      <rect
        x="5"
        y="7"
        width="14"
        height="10"
        rx="5"
        strokeDasharray="3 2"
        vectorEffect="non-scaling-stroke"
      />
      <line x1="2" y1="12" x2="22" y2="12" vectorEffect="non-scaling-stroke" />
    </IecSvg>
  );
}

/** Powerstation: tragbares All-in-One-Gehäuse mit Batterie- und Blitz-Symbol. */
export function IecPowerstationIcon(props: IecSymbolProps) {
  return (
    <IecSvg {...props} symbolKind="powerstation">
      <rect x="4" y="6" width="16" height="13" rx="2" vectorEffect="non-scaling-stroke" />
      <path d="M8 6 V4 H16 V6" vectorEffect="non-scaling-stroke" />
      <path d="M13 9 L10 13 H12.5 L11 16 L14 12 H11.5 Z" vectorEffect="non-scaling-stroke" />
    </IecSvg>
  );
}

export const IEC_SYMBOLS: Readonly<Record<NodeSymbolKind, IecSymbolIcon>> = {
  battery: IecBatteryIcon,
  powerstation: IecPowerstationIcon,
  charger: IecChargerIcon,
  mpptController: IecMpptControllerIcon,
  dcdcCharger: IecDcdcChargerIcon,
  acBatteryCharger: IecAcBatteryChargerIcon,
  consumer: IecConsumerIcon,
  'consumer-ac': IecConsumerAcIcon,
  fuse: IecFuseIcon,
  mainSwitch: IecMainSwitchIcon,
  ground: IecGroundIcon,
  inverter: IecInverterIcon,
  shore: IecShoreIcon,
  transferSwitch: IecTransferSwitchIcon,
  electroblock: IecElectroblockIcon,
  shunt: IecShuntIcon,
  solar: IecSolarIcon,
  busbar: IecBusbarIcon,
  fusedBusbar: IecFusedBusbarIcon,
  conduit: IecConduitIcon,
};
