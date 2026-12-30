'use client';

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Battery,
  BatteryCharging,
  Cable,
  CheckCircle2,
  Compass,
  Cpu,
  Droplets,
  Earth,
  Gauge,
  Link2,
  Lightbulb,
  Plug,
  PlugZap,
  Power,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sun,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { PlannerState } from '../../store/slices/types';
import { usePlannerStore } from '../../store/usePlannerStore';
import { selectDomainCapabilities } from '../../store/plannerCapabilities';
import { useRevisionGatedSnapshot } from './hooks/useRevisionGatedSnapshot';
import { calculateCrossSection, calculateMaxFuse, getSingleConductorModelLimit } from '../../lib/electrical';
import { calculateInverterDcInputCurrent } from '../../lib/domain/converterEfficiency';
import { verificationReportFor } from './utils/verificationWarnings';
import { useCableRouteFinalValidation } from '../edges/utils/cableRouteStore';
import { VDE_SOLAR_VMP_VOLTAGE, dischargeFloorVoltage, getSystemVoltage } from '../../lib/vde-standards';
import { WATER_VERIFICATION_SCOPE_SHORT } from '../../lib/water/verificationScope';
import { cn } from '@/lib/utils';
import { type Node, type Edge } from '@xyflow/react';
import type { CableEdgeData } from '../edges/CableEdge';
import { AccessibleDialog } from '@/components/ui/AccessibleDialog';

/* ─── Knowledge Database ─── */

interface ExpertTip {
  title: string;
  /** Lucide statt Emoji: der Planer ist eine Ingenieur-Oberfläche (12V-Planer,
   *  D-2) — Icons bleiben in Farbe/Gewicht kontrollierbar und brauchen kein
   *  Emoji-Font auf dem Gerät. */
  icon: LucideIcon;
  color: string; // tailwind bg color (Token-Klasse)
  tips: {
    heading: string;
    body: string;
    bullets?: string[];
    norm?: string;
  }[];
}

const SINGLE_CONDUCTOR_LIMIT = getSingleConductorModelLimit();
const SINGLE_CONDUCTOR_DERATED_LABEL = SINGLE_CONDUCTOR_LIMIT.deratedAmpacityA.toFixed(1).replace('.', ',');

const EXPERT_KNOWLEDGE: Record<string, ExpertTip> = {
  battery: {
    title: 'Batterie — Fachwissen',
    icon: Battery,
    color: 'bg-moss',
    tips: [
      {
        heading: 'LiFePO4 vs. AGM',
        body: 'LiFePO4-Akkus dürfen zu ca. 90 % entladen werden (DoD), AGM nur ~50 %. Eine 100-Ah-LiFePO4 ersetzt damit rund 180 Ah AGM (Werte wie im Planer).',
      },
      {
        heading: 'Kabelquerschnitt zur Batterie',
        body: `Die Zuleitung zur Batterie muss den maximalen Entladestrom tragen. Der Planer unterstützt Einzeladern bis ${SINGLE_CONDUCTOR_LIMIT.maxCrossSectionMm2} mm² (bis ${SINGLE_CONDUCTOR_DERATED_LABEL} A Dauerstrom, max. ${SINGLE_CONDUCTOR_LIMIT.maxStandardFuseA} A Sicherung) — liegt der Strom darüber, warnt die App (Leitungen parallel legen oder auf 24 V / 48 V wechseln).`,
        norm: 'DIN VDE 0298-4',
      },
      {
        heading: 'Absicherung',
        body: 'Die Hauptsicherung (ANL/MIDI) muss so nah wie möglich am Plus-Pol sitzen (≤ 20 cm ungeschützt). Sie schützt das KABEL, nicht das Gerät! Maximale Sicherung je Querschnitt nach Planer-Regel (70 % Belastbarkeit): 25 mm² → 63 A, 70 mm² → 100 A.',
        norm: 'DIN VDE 0100-721',
      },
      {
        heading: 'Parallelschaltung',
        body: 'Zellen gleicher Kapazität und Alter verwenden. Gleichlange Kabel zwischen den Batterien (Symmetrische Verdrahtung), sonst fließen Ausgleichsströme.',
      },
    ],
  },
  charger: {
    title: 'Laderegler / Booster — Fachwissen',
    icon: Zap,
    color: 'bg-oak',
    tips: [
      {
        heading: 'Solar-Laderegler: MPPT oder PWM',
        body: 'Solar-Laderegler mit Maximum-Power-Point-Tracking (MPPT) sind ~30% effizienter als einfache Pulsweitenmodulation (PWM). Sie wandeln die höhere Panel-Spannung in mehr Ladestrom um. Ab 100W Solarleistung immer MPPT wählen.',
      },
      {
        heading: 'Dimensionierung',
        body: 'Der Solar-Laderegler mit Maximum-Power-Point-Tracking (MPPT) muss die Leerlaufspannung (Voc) aller Panels in Reihe verkraften. Bei 2× 100W Panels in Reihe: Leerlaufspannung (Voc) ≈ 2 × 22V = 44V → min. 50V Regler.',
      },
      {
        heading: 'Batterie-zu-Batterie-Ladebooster (B2B)',
        body: 'Moderner Euro 6d Lichtmaschinen liefern oft nur 14,0V. Ein Ladebooster (z.B. Victron Orion-Tr Smart 12/12-30) hebt die Spannung auf 14,4V für LiFePO4.',
      },
      {
        heading: 'Kabelquerschnitt',
        body: 'Von Lichtmaschine zum Ladebooster: min. 10mm² bei 30A und ≤3m. Vom Booster zur Batterie: gleicher Querschnitt. Immer beidseitig absichern!',
        norm: 'DIN VDE 0298-4',
      },
    ],
  },
  solar: {
    title: 'Solarpanel — Fachwissen',
    icon: Sun,
    color: 'bg-oxide',
    tips: [
      {
        heading: 'Ausrichtung',
        body: 'Panels flach auf dem Dach montiert verlieren ~30% Ertrag ggü. optimaler Neigung. Trotzdem besser als Falt-Panels, da immer bereit und diebstahlsicher.',
      },
      {
        heading: 'Parallel vs. Reihe',
        body: 'Parallelschaltung: Ströme addieren sich, Spannung bleibt gleich → besser bei Teilverschattung. Reihenschaltung: Spannungen addieren sich → effizienter für MPPT.',
      },
      {
        heading: 'Realistische Erträge',
        body: 'In Deutschland rechnet man mit ~3-4 Sonnenstunden/Tag (Sommer). Ein 200Wp Panel erzeugt real ca. 600-800Wh/Tag ≈ 50-65Ah bei 12V.',
      },
      {
        heading: 'Datenblattwerte Isc & Voc eintragen',
        body: 'Der Planer sichert Solar-Zuleitungen nach der 1,56 × Isc-Regel ab (NEC-Kontext) und prüft die Kalt-Leerlaufspannung Voc(−20 °C) gegen das Eingangsfenster des Ladereglers. Fehlt der Isc-Datenblattwert, schätzt er konservativ 1,25 × Imp — mit echten Werten wird die Absicherung passgenauer.',
      },
    ],
  },
  consumer: {
    title: '12V Verbraucher — Fachwissen',
    icon: Lightbulb,
    color: 'bg-copper',
    tips: [
      {
        heading: 'Querschnittberechnung',
        body: 'Formel: A = (I × L × 2) ÷ (κ × ΔU). Für Kupfer: κ = 58. Bei 5A, 3m und max. 3% Spannungsfall (0,36V): A = (5 × 6) ÷ (58 × 0,36) = 1,44mm² → 1,5mm² wählen.',
        norm: 'DIN VDE 0298-4',
      },
      {
        heading: 'Sicherungsgröße',
        body: 'Die Sicherung muss zwischen Kabelbelastbarkeit und Nennstrom des Geräts liegen. Nach der Planer-Regel (70 % der Tabellen-Belastbarkeit): 1,5 mm² → max. 10 A, 2,5 mm² → max. 16 A, 4 mm² → max. 20 A.',
      },
      {
        heading: 'Standby-Verbrauch beachten',
        body: 'Viele 12V-Geräte ziehen im Standby 10-50mA. Bei 5 Geräten summiert sich das auf 50-250mA → 1,2-6Ah pro Tag. Trennschalter einplanen!',
      },
    ],
  },
  consumer230v: {
    title: '230V Verbraucher — Fachwissen',
    icon: PlugZap,
    color: 'bg-signal',
    tips: [
      {
        heading: 'Wechselrichter-Dimensionierung',
        body: 'Induktionskochfeld (2000W) + Kaffeemaschine (1200W) = 3200W. Dein Wechselrichter muss min. 3500W Dauerleistung und >5000W Spitzenleistung haben.',
      },
      {
        heading: 'Batterie-Belastung',
        body: `Hohe 230-V-Leistungen ziehen auf der 12-V-Seite enorme Ströme (z. B. 2000 W ≈ 185 A inkl. ~15 % Verluste). Der Planer rechnet Einzeladern bis ${SINGLE_CONDUCTOR_LIMIT.maxCrossSectionMm2} mm² (${SINGLE_CONDUCTOR_DERATED_LABEL} A Dauerstrom, max. ${SINGLE_CONDUCTOR_LIMIT.maxStandardFuseA} A Sicherung) — darüber warnt die App. Abhilfe bei sehr großen Lasten: auf 24 V / 48 V wechseln, zwei parallele Leitungen gleicher Länge verlegen oder die Dauerleistung reduzieren.`,
      },
      {
        heading: 'Schutzmaßnahmen',
        body: 'Ein 2-poliger kombinierter Fehlerstrom- und Leitungsschutzschalter (FI/LS, auch RCBO, 30 mA, Typ A) ist Pflicht für die 230V-Anlage im Wohnmobil. Kabel: H07RN-F Gummischlauchleitung.',
        norm: 'DIN VDE 0100-721',
      },
    ],
  },
  fuse: {
    title: 'Sicherungskasten — Fachwissen',
    icon: Shield,
    color: 'bg-copper-deep',
    tips: [
      {
        heading: 'Richtige Reihenfolge',
        body: 'Batterie+ → Hauptsicherung (ANL, ≤20 cm) → Plus-Sammelschiene → Sicherungskasten → Verbraucher. Batterie- → Batteriemonitor (Shunt) → Minus-Sammelschiene. Der Shunt sitzt nur im Minus, die Hauptsicherung nur im Plus.',
      },
      {
        heading: 'Sicherungstypen',
        body: 'ATO/ATC (KFZ-Standard) für ≤30A. MIDI/ANL für Hauptleitungen (40-300A). Verwende Sicherungshalter mit Abdeckung gegen Kurzschluss.',
      },
      {
        heading: 'Selektivität',
        body: 'Einzelsicherungen müssen kleiner sein als die Hauptsicherung. Sonst löst bei Kurzschluss die Hauptsicherung aus, statt nur den betroffenen Zweig abzuschalten.',
      },
    ],
  },
  inverter: {
    title: 'Wechselrichter — Fachwissen',
    icon: RefreshCw,
    color: 'bg-ink',
    tips: [
      {
        heading: 'Reine Sinuswelle',
        body: 'Immer einen reinen Sinus-Wechselrichter verwenden. Modifizierter Sinus kann empfindliche Geräte (Induktionskochfeld, Kompressor-Kühlbox) beschädigen.',
      },
      {
        heading: 'Kabelführung',
        body: 'Die DC-Kabel zum Wechselrichter so kurz wie möglich halten (<1,5m). Bei 3000W Wechselrichter und 1m Kabel: min. 50mm² Querschnitt!',
      },
      {
        heading: 'Eigenverbrauch',
        body: 'Wechselrichter ziehen im Leerlauf 15-30W. Bei 24h: 360-720Wh ≈ 30-60Ah. Schalte ihn nur bei Bedarf ein oder nutze den Energiesparmodus.',
      },
    ],
  },
  shunt: {
    title: 'Batteriemonitor (Shunt) — Fachwissen',
    icon: Gauge,
    color: 'bg-oxide',
    tips: [
      {
        heading: 'Einbauort',
        body: 'Der Shunt kommt IMMER in die Minus-Leitung, direkt am Batterie-Minuspol. ALLE Minus-Leitungen müssen durch den Shunt laufen, sonst misst er falsch.',
      },
      {
        heading: 'Kalibrierung',
        body: 'Stelle die Batteriekapazität exakt ein (nicht den Nennwert!). Bei neuer LiFePO4 100Ah: trage 100Ah ein. Schweifstrom („Tail Current“) auf 4% und Ladeschlussspannung („Charged Voltage“) auf 14,2V.',
      },
    ],
  },
  busbar: {
    title: 'Sammelschiene (Busbar) — Fachwissen',
    icon: Link2,
    color: 'bg-clay',
    tips: [
      {
        heading: 'Warum ein Busbar?',
        body: 'Ein Busbar (Sammelschiene) vereinfacht die Verdrahtung. Statt alles an der Batterie anzuklemmen, geht nur ein dickes Kabel zum Busbar, und von dort verteilt es sich.',
      },
      {
        heading: 'Dimensionierung',
        body: 'Die Busbar muss den Gesamtstrom aller angeschlossenen Verbraucher + Ladequellen tragen können. Typisch: 250A-Busbar mit M8-Bolzen für Kabelschuhe.',
      },
    ],
  },
  shorePower: {
    title: 'Landstromanschluss — Fachwissen',
    icon: Plug,
    color: 'bg-oxide',
    tips: [
      {
        heading: 'CEE-Steckdose',
        body: 'Verwende eine blaue CEE 16A Außendose (IP44). Im Fahrzeuginneren einen 2-poligen FI/LS 30mA Typ A. Kabel: H07RN-F 3G2,5mm².',
        norm: 'DIN VDE 0100-721',
      },
      {
        heading: 'Galvanische Trennung',
        body: 'Ein Trenntrafo schützt vor Korrosion durch Ableitströme auf dem Campingplatz. Besonders wichtig bei Fahrzeugen am Wasser oder mit Aluminiumkarosserie.',
      },
    ],
  },
  ground: {
    title: 'Massepunkt — Fachwissen',
    icon: Earth,
    color: 'bg-clay',
    tips: [
      {
        heading: 'Sternförmige Masseführung',
        body: 'Alle Masse-Kabel an einem zentralen Punkt (Masseschiene) sammeln und von dort mit EINEM dicken Kabel zur Batterie-Minus führen.',
      },
      {
        heading: 'Karosserie-Masse',
        body: 'Im Camper möglichst KEINE Karosserie als Rückleiter nutzen. Übergangwiderstände an korrodierenden Schrauben verursachen Spannungsabfälle und Brand-Risiko.',
      },
    ],
  },
  water: {
    title: 'Wassersystem — Hilfe',
    icon: Droplets,
    color: 'bg-ink',
    tips: [
      {
        heading: 'Flussrichtung beachten',
        body: 'Frischwasser fließt vom Tank über Vorfilter, Pumpe und Druckausgleichsgefäß zu Spüle oder Dusche. Abwasser wird getrennt zum Abwassertank geführt.',
      },
      {
        heading: 'Pumpe schützen',
        body: 'Setze den Vorfilter vor die Pumpe und plane ihn gut erreichbar. Ein Druckausgleichsgefäß hinter der Pumpe reduziert Geräusche und häufiges Schalten.',
      },
      {
        heading: 'Leitungen markieren',
        body: 'Kennzeichne Frisch- und Abwasser auch bei der Montage eindeutig. Prüfe Rohrdurchmesser und Anschlüsse anhand der Herstellerangaben deiner Pumpe und Armaturen.',
      },
    ],
  },
  conduit: {
    title: 'Leerrohr / Kabelkanal — Fachwissen',
    icon: Cable,
    color: 'bg-clay',
    tips: [
      {
        heading: 'Wellrohr verwenden',
        body: 'Kabel im Fahrzeug immer in geschlitztem Wellrohr (NW 10-25) verlegen. Das schützt vor Scheuerstellen durch Vibrationen und erleichtert späteres Nachziehen.',
      },
      {
        heading: 'Füllgrad beachten',
        body: 'Max. 40% des Wellrohr-Querschnitts mit Kabeln füllen. Sonst lassen sich Kabel nicht mehr nachziehen und die Wärmeabfuhr ist eingeschränkt.',
      },
    ],
  },
  powerstation: {
    title: 'Powerstation — Fachwissen',
    icon: BatteryCharging,
    color: 'bg-moss',
    tips: [
      {
        heading: 'Anschluss & Ladeeingänge',
        body: 'Solar- und 12/24-V-DC-Eingang ermöglichen das Laden über Solarmodule oder während der Fahrt über die Lichtmaschine. Über den 230-V-Eingang lädt die Powerstation am Campingplatz schnell über Landstrom.',
      },
      {
        heading: `Absicherung & Kabelgrenze (bis ${SINGLE_CONDUCTOR_LIMIT.maxCrossSectionMm2} mm²)`,
        body: `Jede Plusleitung zur Batterie oder Verteilung gehört nah an der Quelle abgesichert. Der Planer unterstützt Einzeladern bis ${SINGLE_CONDUCTOR_LIMIT.maxCrossSectionMm2} mm² (${SINGLE_CONDUCTOR_DERATED_LABEL} A Dauerstrom, max. ${SINGLE_CONDUCTOR_LIMIT.maxStandardFuseA} A Sicherung).`,
        norm: 'DIN VDE 0298-4',
      },
      {
        heading: 'Wechselrichter & 230-V-Ausgang',
        body: 'Der integrierte Wechselrichter versorgt 230-V-Geräte direkt. Werden mehrere fest eingebaute Steckdosen im Fahrzeug gespeist, muss eine Elektrofachkraft die passenden Schutzmaßnahmen prüfen.',
      },
    ],
  },
  electroblock: {
    title: 'Elektroblock (EBL) — Fachwissen',
    icon: Cpu,
    color: 'bg-oak',
    tips: [
      {
        heading: 'Zentrale Werks-Verteilung',
        body: 'Ein Elektroblock (z. B. Schaudt, CBE oder Nordelettronica) bündelt 230-V-Ladegerät, 12-V-Verteilung, Trennrelais und oft einen Mess-Shunt in einem Gehäuse.',
      },
      {
        heading: 'Nachrüstung mit LiFePO4 & Ladebooster',
        body: 'Ältere EBL-Ladegeräte haben oft keine passende LiFePO4-Ladekennlinie. Ein externer Ladebooster (DC-DC) entlastet das interne Trennrelais und sorgt für eine zuverlässige Ladung während der Fahrt.',
      },
      {
        heading: 'Belastungsgrenzen einhalten',
        body: 'Beachte die vom Hersteller vorgegebenen Maximalströme pro Ausgang und am Batterieeingang. Große Verbraucher wie ein Wechselrichter gehören direkt an die Batterie mit eigener Sicherung — nicht über den EBL.',
      },
    ],
  },
  fusedBusbar: {
    title: 'Sicherungsverteiler — Fachwissen',
    icon: ShieldCheck,
    color: 'bg-copper-deep',
    tips: [
      {
        heading: 'Plus und Minus zentral gebündelt',
        body: 'Ein Sicherungsverteiler (z. B. Lynx Distributor) vereint Plus- und Minusschiene mit integrierten Abgangssicherungen in einem kompakten Modul — das spart Klemmstellen und Übergangswiderstände.',
      },
      {
        heading: 'Passende Sicherung je Abgang',
        body: 'Jede Abgangssicherung schützt die jeweils abgehende Leitung passend zu ihrem Querschnitt. Die Hauptsicherung vor dem Verteiler muss größer sein als die einzelnen Abgangssicherungen.',
      },
      {
        heading: 'Belastbarkeit & Drehmoment',
        body: 'Achte auf den zulässigen Gesamtstrom der Schiene und ziehe alle Kabelschuhe mit dem vorgegebenen Drehmoment fest, damit sich Verbindungen im Fahrzeug nicht lockern oder erwärmen.',
      },
    ],
  },
  transferSwitch: {
    title: 'Netzvorrangschaltung — Fachwissen',
    icon: ArrowLeftRight,
    color: 'bg-signal',
    tips: [
      {
        heading: 'Automatische Umschaltung',
        body: 'Eine Netzvorrangschaltung versorgt gemeinsame 230-V-Steckdosen automatisch mit Landstrom, sobald der Camper angeschlossen ist, und schaltet unterwegs auf den Wechselrichter um.',
      },
      {
        heading: 'Sichere Verriegelung beider Quellen',
        body: 'Landstrom und Wechselrichter dürfen niemals gleichzeitig auf denselben Stromkreis geschaltet sein. Die Vorrangschaltung trennt beide Quellen allpolig mit kurzer Umschaltpause.',
      },
      {
        heading: 'Schutz & Prüfung durch Fachkraft',
        body: 'Vor und hinter der Netzvorrangschaltung sind passende 2-polige Fehlerstrom- und Leitungsschutzschalter (FI/LS, 30 mA, Typ A) nötig. 230-V-Anlagen müssen immer von einer Elektrofachkraft geprüft werden.',
        norm: 'DIN VDE 0100-721',
      },
    ],
  },
  mainSwitch: {
    title: 'Batterie-Hauptschalter — Fachwissen',
    icon: Power,
    color: 'bg-copper-deep',
    tips: [
      {
        heading: 'Einbauort & Reihenfolge',
        body: 'Der Batterie-Hauptschalter sitzt in der Plus-Leitung direkt hinter der Hauptsicherung — nicht davor, damit die Leitung zwischen Batteriepol und Schalter geschützt bleibt.',
      },
      {
        heading: 'Wartung, Not-Aus & Winterpause',
        body: 'Mit einem Dreh trennst du das Bordnetz spannungsfrei für Umbauten, im Notfall oder gegen schleichende Entladung im Winterlager. Plane ihn gut erreichbar ein.',
      },
      {
        heading: 'Belastbarkeit & Schalten unter Last',
        body: 'Wähle einen Schalter, dessen Dauerstrom über dem maximalen Anlagenstrom liegt (typisch 250 A–300 A). Große Verbraucher wie Wechselrichter möglichst vorher abschalten, um die Kontakte zu schonen.',
      },
    ],
  },
};

/* Standardwert when nothing is selected */
export const DEFAULT_TIP: ExpertTip = {
  title: 'Fachwissen',
  icon: Compass,
  color: 'bg-ink',
  tips: [
    {
      heading: "So funktioniert's",
      body: 'Wähle eine Komponente im Plan aus (klicke auf Batterie, Solar, Verbraucher, etc.) und hier erscheint sofort passendes Fachwissen zu Kabelquerschnitten, Normen und Profi-Tipps.',
    },
    {
      heading: 'Profi-Tipp',
      body: 'Beginne immer mit der Batterie und arbeite dich von dort nach außen vor. So behältst du den Überblick über Ströme und Querschnitte.',
    },
    {
      // AUDIT DOM-001/002: Ehrliche Abgrenzung statt impliziter
      // Vollständigkeits-Anspruch — der Planer dimensioniert, er prüft nicht.
      heading: 'Was der Planer NICHT leistet (Modellgrenzen)',
      body: 'Der Planer ist ein Dimensionierungs-Hilfsmittel für deine Camper-Elektrik und ersetzt keine Elektrofachkraft.',
      bullets: [
        'Was abgedeckt ist: Kabelquerschnitte, Sicherungsgrößen, Spannungsfall und grundlegende Sicherheitsprüfungen für 12 V, 24 V, 48 V, Solar und 230 V.',
        '230-V-Anlagen: Schutzleiter, FI/LS-Auslegung und Abschaltbedingungen sind Planungsschätzungen — vor der Inbetriebnahme muss eine Elektrofachkraft die Anlage prüfen und vor Ort messen.',
        'Vereinfachte Annahmen: Kurzschlussströme, Batterie-Alterung, extreme Temperaturen, Anlaufströme sowie einzelne Trenn- und Umschalteinrichtungen sind vereinfacht oder nicht im Detail abgebildet.',
        'Verbindliche Grundlage: Für den endgültigen Einbau gelten immer die Herstellerangaben deiner Geräte und die Abnahme durch eine fachkundige Person.',
      ],
    },
  ],
};

const WATER_NODE_TYPES = new Set([
  'freshWaterTank',
  'grayWaterTank',
  'pump',
  'accumulator',
  'preFilter',
  'boiler',
  'mixingValve',
  'drinkingFilter',
  'frostDrain',
  'sink',
  'shower',
]);

export function resolveExpertKnowledge(
  nodeType: string | undefined,
  hasElectricalVerification = true
): ExpertTip {
  if (!hasElectricalVerification) {
    return EXPERT_KNOWLEDGE.water ?? DEFAULT_TIP;
  }
  if (!nodeType) return DEFAULT_TIP;

  if (nodeType === 'mpptController' || nodeType === 'dcdcCharger' || nodeType === 'acBatteryCharger') {
    return EXPERT_KNOWLEDGE.charger ?? DEFAULT_TIP;
  }
  if (WATER_NODE_TYPES.has(nodeType)) {
    return EXPERT_KNOWLEDGE.water ?? DEFAULT_TIP;
  }

  return EXPERT_KNOWLEDGE[nodeType] ?? DEFAULT_TIP;
}

/* ─── Component ─── */

function LiveRecommendationCard({
  node,
  nodes,
  edges,
}: {
  node: Node;
  nodes: Node[];
  edges: Edge<CableEdgeData>[];
}) {
  if (!node || !(node.data?.watts || node.data?.amps || node.type === 'inverter' || node.type === 'solar'))
    return null;

  // Dieselbe Systemspannung wie in Kabel-Label und Auto-Wire (12,8 V LiFePO4,
  // 12,0 V Blei, explizite nominalVoltage) — vorher wurde hart mit 12 V
  // gerechnet und die Karte widersprach damit der Kantenbeschriftung.
  const sysVoltage = getSystemVoltage(nodes);
  const isAC = node.type === 'consumer230v';

  let I = 0;
  // AUDIT ELE-006: continuousPower zuerst — dieselbe Priorität wie calculateEdgeCurrent.
  // AUDIT ELE-005: Entladeschlussspannung statt Nennspannung (Strom-Maximum).
  if (node.type === 'inverter')
    I = calculateInverterDcInputCurrent(
      Number(node.data.continuousPower || node.data.watts) || 1000,
      dischargeFloorVoltage(sysVoltage),
      node.data.efficiency
    );
  else if (node.type === 'solar') I = (Number(node.data.watts) || 100) / VDE_SOLAR_VMP_VOLTAGE;
  else if (isAC)
    I = (Number(node.data.watts) || 0) / 230; // AC current at 230V
  else if (node.data?.watts) I = Number(node.data.watts) / sysVoltage;
  else if (node.data?.amps) I = Number(node.data.amps);

  const connectedEdges = edges.filter((e) => e.source === node.id || e.target === node.id);
  let length = 2; // Default assumption 2 meters
  let isStandardwert = true;
  if (connectedEdges.length > 0) {
    length = Math.max(...connectedEdges.map((e) => e.data?.length || 2));
    isStandardwert = false;
  }

  // Determine domain for cross-section calculation
  const domain: 'DC_12V' | 'AC_230V' = isAC ? 'AC_230V' : 'DC_12V';
  const crossSection = calculateCrossSection(I, length, undefined, domain, isAC ? undefined : sysVoltage);
  // 230-V-Leitungen werden nicht über die DC-FUSE_MAP abgesichert, sondern
  // über einen FI/LS (RCBO) — die DC-Tabelle wäre hier irreführend.
  const fuseLabel = isAC ? '16 A RCBO' : `${calculateMaxFuse(crossSection)} A`;

  if (I > 0) {
    return (
      <div className="relative mx-4 mt-4 overflow-hidden rounded border border-rule bg-surface-panel p-4">
        <h4 className="panel-title mb-3 flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-copper"></span>
          Aktuelle Empfehlung{' '}
          <span className="text-xs font-normal text-ink-soft normal-case">
            {isStandardwert
              ? '(Berechnung basiert auf 2m Standardwert – bitte Kabel verbinden!)'
              : `(bei ${length.toFixed(1).replace('.', ',')}m Kabel)`}
          </span>
        </h4>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col rounded border border-border bg-surface-raised p-2.5">
            <span className="text-muted-ink mb-1 text-xs font-semibold">Kabelquerschnitt</span>
            <span className="font-display text-lg font-bold text-ink">
              {String(crossSection).replace('.', ',')}{' '}
              <span className="text-muted-ink text-xs font-bold">mm²</span>
            </span>
          </div>
          <div className="flex flex-col rounded border border-border bg-surface-raised p-2.5">
            <span className="text-muted-ink mb-1 text-xs font-semibold">Sicherung</span>
            <span className="font-display text-lg font-bold text-ink">{fuseLabel}</span>
          </div>
          <div className="col-span-2 flex items-center justify-between rounded border border-border bg-surface-raised p-2">
            <span className="text-xs font-semibold text-ink-soft">Erwarteter Strom:</span>
            <span className="text-sm font-bold text-ink">{I.toFixed(1).replace('.', ',')} A</span>
          </div>
        </div>
      </div>
    );
  }
  return null;
}

function graphTopologyFingerprint(
  nodes: ReadonlyArray<{ id: string; type?: string }>,
  edges: ReadonlyArray<{
    id: string;
    source: string;
    target: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
  }>
) {
  return JSON.stringify({
    nodes: nodes.map((node) => `${node.id}:${node.type ?? ''}`).sort(),
    edges: edges
      .map(
        (edge) =>
          `${edge.id}:${edge.source}:${edge.sourceHandle ?? ''}>${edge.target}:${edge.targetHandle ?? ''}`
      )
      .sort(),
  });
}

const EMPTY_NODES: PlannerState['nodes'] = [];
const EMPTY_EDGES: PlannerState['edges'] = [];

function readElectricGraph(state: PlannerState) {
  return {
    nodes: state.nodes ?? EMPTY_NODES,
    edges: state.edges ?? EMPTY_EDGES,
  };
}

function selectElectricGraphCountsKey(state: PlannerState): string {
  return `${state.nodes?.length ?? 0}:${state.edges?.length ?? 0}`;
}

export interface ExpertAutoWireSummary {
  edgeCount: number;
  topology: string;
}

export interface ExpertPanelDrawerProps {
  dialogId: string;
  fabRef: RefObject<HTMLButtonElement | null>;
  returnFocusTestId?: string | null;
  phoneSheet?: boolean;
  onClose: () => void;
  autoWireSummary: ExpertAutoWireSummary | null;
  onDismissAutoWireSummary: () => void;
}

export function ExpertPanelDrawer({
  dialogId,
  fabRef,
  returnFocusTestId,
  phoneSheet = false,
  onClose,
  autoWireSummary,
  onDismissAutoWireSummary,
}: ExpertPanelDrawerProps) {
  const [expandedTip, setExpandedTip] = useState<number | null>(0);
  const phoneSheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!phoneSheet) return;
    phoneSheetRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phoneSheet, onClose]);

  // Read-only subscription to selection state
  const domainCapabilities = usePlannerStore(selectDomainCapabilities);
  const selectedNodes = usePlannerStore((s) => s.selectedNodes);
  const { snapshot: electricGraph } = useRevisionGatedSnapshot(
    'electricalRevision',
    readElectricGraph,
    selectElectricGraphCountsKey
  );
  const { nodes, edges } = electricGraph;
  const routingValidation = useCableRouteFinalValidation();
  const currentTopology = useMemo(() => graphTopologyFingerprint(nodes, edges), [nodes, edges]);
  const autoWireIssues = useMemo(() => {
    if (!autoWireSummary) return { hasIssues: false, edgeWarnings: 0, failedRules: 0, routingInvalid: false };
    const edgeWarnings = edges.filter((e) => Boolean(e.data?.fuseWarning || e.data?.dropWarning)).length;
    const failedRules = verificationReportFor(nodes, edges).coverage.failed;
    const routingInvalid = routingValidation?.status === 'INVALID';
    return {
      hasIssues: edgeWarnings > 0 || failedRules > 0 || routingInvalid,
      edgeWarnings,
      failedRules,
      routingInvalid,
    };
  }, [autoWireSummary, edges, nodes, routingValidation]);

  const currentKnowledge = useMemo(
    () => resolveExpertKnowledge(selectedNodes.at(0)?.type, domainCapabilities.hasElectricalVerification),
    [domainCapabilities.hasElectricalVerification, selectedNodes]
  );

  // Reset expanded tip when the knowledge context changes
  // AUDIT T1 (react-hooks/set-state-in-effect): zur Render-Zeit statt in einem
  // zweiten Commit.
  const [syncedKnowledge, setSyncedKnowledge] = useState(currentKnowledge);
  if (syncedKnowledge !== currentKnowledge) {
    setSyncedKnowledge(currentKnowledge);
    setExpandedTip(0);
  }

  const content = (
    <>
      {/* Header — sticky, Token-Farben (bg-ink / text-bone) in hell und dunkel. */}
      <div className="sticky top-0 z-10 flex shrink-0 items-center gap-3 bg-ink px-5 py-4 text-bone">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded border-bone/25 bg-bone/10">
          <currentKnowledge.icon size={17} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-black break-words text-bone">{currentKnowledge.title}</h3>
          <p className="flex items-center gap-1.5 text-xs font-bold tracking-wider text-bone/80 uppercase">
            {domainCapabilities.hasElectricalVerification ? 'Fachwissen & Normen' : 'Wasserplan · Hilfe'}
          </p>
        </div>
        <button
          type="button"
          data-testid="expert-panel-close"
          onClick={onClose}
          className="flex h-11 w-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-bone transition-colors hover:bg-bone/15 hover:text-bone focus-visible:ring-2 focus-visible:ring-bone focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
          aria-label="Panel schließen"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-4 w-4"
          >
            <path d="M18 6 6 18" />
            <path d="m6 6 12 12" />
          </svg>
        </button>
      </div>

      {/* Automatische Verbindung Zusammenfassung (grün nur ohne offene Fehler) */}
      {domainCapabilities.canAutoWire && autoWireSummary && autoWireSummary.topology === currentTopology && (
        <div
          data-testid="autowire-summary-banner"
          className={`mx-4 mt-4 ui-animate-fade-in rounded border p-3.5 ${
            autoWireIssues.hasIssues
              ? 'border-oxide/50 bg-oxide/10 text-oxide'
              : 'border-moss bg-moss/10 text-moss'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {autoWireIssues.hasIssues ? (
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-oxide" aria-hidden="true" />
            ) : (
              <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-moss" aria-hidden="true" />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-black">
                {autoWireIssues.hasIssues
                  ? 'Automatische Verbindung mit Prüfpunkten'
                  : 'Automatische Verbindung abgeschlossen'}
              </p>
              <p className="mt-1 text-xs leading-snug">
                {autoWireIssues.hasIssues
                  ? `${autoWireSummary.edgeCount} Kabel verlegt · einige Leitungen oder Prüfregeln erfordern noch Nachkontrolle. Bitte die Prüfliste oben beachten.`
                  : `${autoWireSummary.edgeCount} Kabel verlegt · Sicherungen & Querschnitte dimensioniert (DIN VDE 0298-4 / 0100-721). Klicke auf eine Komponente für Details.`}
              </p>
            </div>
            <button
              onClick={onDismissAutoWireSummary}
              className={`flex h-11 w-11 min-w-11 shrink-0 items-center justify-center rounded-md transition-colors ${
                autoWireIssues.hasIssues
                  ? 'text-oxide/70 hover:bg-oxide/10 hover:text-oxide'
                  : 'text-moss/60 hover:bg-moss/10 hover:text-moss'
              }`}
              aria-label="Automatische Verbindung Zusammenfassung schließen"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-3.5 w-3.5"
              >
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </div>
        </div>
      )}

      {/* Dynamic Calculation Card */}
      {domainCapabilities.hasElectricalVerification &&
        (() => {
          const first = selectedNodes.at(0);
          return first ? <LiveRecommendationCard node={first} nodes={nodes} edges={edges} /> : null;
        })()}

      {/* Tip Accordion */}
      <div data-testid="expert-sheet-body" className="mt-2 min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {currentKnowledge.tips.map((tip, idx) => {
          const isExpanded = expandedTip === idx;
          return (
            <div key={idx} className="border-b border-rule/40 last:border-b-0">
              <button
                onClick={() => setExpandedTip(isExpanded ? null : idx)}
                className="group flex min-h-11 w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-paper focus-visible:ring-2 focus-visible:ring-ink focus-visible:outline-none focus-visible:ring-inset"
                aria-expanded={isExpanded}
                aria-controls={`tip-content-${idx}`}
              >
                {/* Accent dot */}
                <span
                  className={cn(
                    'h-2 w-2 flex-shrink-0 rounded-full transition-all',
                    isExpanded ? currentKnowledge.color : 'bg-clay group-hover:bg-ink'
                  )}
                />
                <span
                  className={cn(
                    'flex-1 text-sm font-bold transition-colors',
                    isExpanded ? 'text-ink' : 'text-ink-soft'
                  )}
                >
                  {tip.heading}
                </span>
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={cn(
                    'h-4 w-4 text-ink-soft transition-transform duration-200',
                    isExpanded && 'rotate-180'
                  )}
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>

              {/* Expanded content */}
              {isExpanded && (
                <div id={`tip-content-${idx}`} className="ui-animate-fade-in px-5 pb-4 pl-10">
                  <p className="text-sm leading-relaxed text-ink-soft">{tip.body}</p>
                  {tip.bullets && tip.bullets.length > 0 && (
                    <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm leading-relaxed text-ink-soft">
                      {tip.bullets.map((bullet, bulletIdx) => (
                        <li key={bulletIdx}>{bullet}</li>
                      ))}
                    </ul>
                  )}
                  {tip.norm && (
                    <span className="mt-2 inline-flex items-center gap-1 rounded-md border border-oxide/20 bg-oxide/10 px-2 py-0.5 text-xs font-bold tracking-wider text-oxide uppercase">
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        className="h-3 w-3"
                      >
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                      </svg>
                      {tip.norm}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Footer */}
      <div className="shrink-0 border-t border-rule bg-paper px-5 py-3">
        {domainCapabilities.hasElectricalVerification ? (
          <>
            {currentKnowledge === DEFAULT_TIP ? (
              <p className="text-xs font-medium text-ink-soft">Wähle eine Komponente für passende Tipps.</p>
            ) : (
              <p className="text-xs font-medium text-ink-soft">Tipps zur ausgewählten Komponente.</p>
            )}
            <p className="mt-1 text-xs font-semibold text-signal">
              230-V-Anlagen müssen von einer Elektrofachkraft geprüft und angeschlossen werden.
            </p>
          </>
        ) : (
          <>
            <p className="text-xs font-medium text-ink-soft">
              Hinweise zum Wassersystem (Frisch- und Abwasser).
            </p>
            <p className="mt-1 text-xs font-semibold text-ink-soft" data-testid="expert-water-no-check">
              {WATER_VERIFICATION_SCOPE_SHORT}
            </p>
          </>
        )}
      </div>
    </>
  );

  if (phoneSheet) {
    return (
      <div
        ref={phoneSheetRef}
        id={dialogId}
        data-testid="expert-panel-open"
        role="region"
        aria-label={currentKnowledge.title}
        tabIndex={-1}
        className="pointer-events-auto relative z-sheet flex h-full min-h-0 w-full ui-animate-fade-in flex-col overflow-hidden bg-surface-panel focus:outline-none"
      >
        {content}
      </div>
    );
  }

  return (
    <AccessibleDialog
      open
      onClose={onClose}
      ariaLabel={currentKnowledge.title}
      dialogId={dialogId}
      data-testid="expert-panel-open"
      portalContainer={null}
      unstyledPanel
      hideHeader
      preventScroll
      lockBodyScroll={false}
      backdropButtonClassName="planner-sheet-backdrop pointer-events-auto"
      backdropLabel="Fachwissen zuklappen"
      returnFocusRef={fabRef}
      returnFocusTestId={returnFocusTestId}
      // Nachtest Bug 18: 28 rem zwangen den Fachwissen-Text in einen
      // schmalen Schlitz mit Dauer-Scrollen. Auf Desktop darf das
      // Panel deutlich höher wachsen (36 rem), begrenzt bleibt die
      // Fensterhöhe minus Leisten.
      className="pointer-events-auto relative z-sheet flex max-h-[min(28rem,100%)] min-h-0 ui-animate-fade-in flex-col overflow-hidden rounded border border-rule-strong bg-surface-panel focus:outline-none md:max-h-[min(36rem,100%)]"
    >
      {content}
    </AccessibleDialog>
  );
}
