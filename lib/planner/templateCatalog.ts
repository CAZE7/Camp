/**
 * lib/planner/templateCatalog.ts — Reine Metadaten der Planer-Vorlagen.
 *
 * Bewusst unter `lib/` ohne React-, Store- oder Graph-Importe (ADR-0008),
 * damit sowohl die Planer-UI (`components/planner/templates.ts`) als auch
 * SEO-Inhalte, `CollectionPage`/`ItemList` und `scripts/seo/` dieselbe
 * Vorlagenliste und -anzahl nutzen.
 */

/** Eine anwählbare Vorlage: kanonische Kennung plus alle Deep-Link-Namen. */
export type PlannerTemplate = {
  /** Kanonische Kennung in `TEMPLATES_DICT` (wird auch persistiert/verlinkt). */
  id: string;
  /** Sichtbarer Name, z. B. in der Toolbar-Auswahl „Vorlage laden“. */
  label: string;
  /** Ein Satz, was die Vorlage enthält — ehrlich zu den Werten im Graphen. */
  description: string;
  /** Alle Namen, die `?template=` zusätzlich zur Kennung akzeptiert. */
  aliases: readonly string[];
  /** Fertiger Deep-Link auf den Planer mit genau dieser Vorlage. */
  href: string;
  /** Optionale Detailseite unter `/beispiele/…` für Vorlagen mit eigener Ratgeberseite. */
  detailPath?: string;
};

/**
 * Die Ausbaustufen der Vorlagen-Auswahl (12 V, 24 V und 48 V) — EINE Liste für
 * Toolbar, Onboarding, Deep-Links aus dem Ratgeber, `/beispiele/`-Übersicht und
 * den SEO-Text unter dem Planer. Zwei Listen wären zwei Gelegenheiten, einen
 * Namen zu verlinken, den der Planer nicht kennt.
 */
export const PLANNER_TEMPLATES: readonly PlannerTemplate[] = [
  {
    id: 'minimalist',
    label: 'Wochenend-Camper',
    description:
      'Minicamper und Bulli ohne 230 V: Batterie, Sicherungskasten, LED-Licht, USB-Anschlüsse und Kühlbox.',
    aliases: ['wochenende', 'wochenend-camper', 'minimal'],
    href: '/planer/?template=wochenende',
    detailPath: '/beispiele/wochenend-camper/',
  },
  {
    id: 'kastenwagen',
    label: 'Autarker Kastenwagen',
    description:
      'Sprinter und Ducato: 100 Ah LiFePO4, 200 W Solar mit MPPT, 30 A Ladebooster, Sicherungskasten und 500 W Wechselrichter.',
    aliases: ['ladebooster-solar', 'autarker-kastenwagen', 'allrounder'],
    href: '/planer/?template=kastenwagen',
    detailPath: '/beispiele/autarker-kastenwagen/',
  },
  {
    id: 'autark',
    label: 'Großes Autark-Setup',
    description:
      'Für lange Standzeiten und Winter: 200 Ah LiFePO4, 400 W Solar, Ladebooster, Landstrom, Standheizung und 600 W Wechselrichter für 230-V-Verbraucher.',
    aliases: ['winter-autark', 'grosses-autark-setup'],
    href: '/planer/?template=autark',
    detailPath: '/beispiele/grosses-autark-setup/',
  },
  {
    id: 'autark-24v',
    label: 'Autark 24 V',
    description:
      '24-V-Bordnetz für große Camper: 200 Ah LiFePO4 (25,6 V), 400 W Solar, 20 A Ladebooster, Landstrom und 1200 W Wechselrichter.',
    aliases: ['24v', '24v-autark'],
    href: '/planer/?template=autark-24v',
    detailPath: '/beispiele/autark-24v/',
  },
  {
    id: 'autark-48v',
    label: 'Expedition 48 V',
    description:
      '48-V-Bordnetz für maximale Leistung bei dünneren Kabeln: 100 Ah LiFePO4 (51,2 V), 800 W Solar, 15 A Ladebooster, Landstrom und 2000 W Wechselrichter.',
    aliases: ['48v', 'expedition-48v', '48v-autark'],
    href: '/planer/?template=autark-48v',
    detailPath: '/beispiele/expedition-48v/',
  },
  {
    id: 'nvs-230v',
    label: '230 V mit Netzvorrangschaltung',
    description:
      'Landstrom (TN-S, 30-mA-FI), vorgelagertes 20-A-Ladegerät vor der Umschaltung, verriegelte 16-A-NVS, 200 Ah LiFePO4 und 600 W Wechselrichter.',
    aliases: ['nvs', 'netzvorrangschaltung'],
    href: '/planer/?template=nvs-230v',
    detailPath: '/beispiele/netzvorrangschaltung-230v/',
  },
  {
    id: 'ebl-retrofit',
    label: 'EBL-Nachrüstung',
    description:
      'Serien-Wohnmobil mit Elektroblock (Schaudt EBL, CBE DS300): 200 Ah LiFePO4 mit Smart Shunt, 30 A Ladebooster, 200 W Solar mit MPPT, 230-V-Ladegerät und EBL-Verteilung.',
    aliases: ['ebl', 'schaudt-ebl'],
    href: '/planer/?template=ebl-retrofit',
    detailPath: '/beispiele/ebl-nachruestung/',
  },
  {
    id: 'powerstation-hybrid',
    label: 'Powerstation Hybrid',
    description:
      'Tragbare 2048-Wh-LiFePO4-Powerstation (EcoFlow DELTA 2 Max) mit 200 W Solar, 800 W Alternator Charger ab Starterbatterie, CEE-Landstrom, 12-V-Sicherungskasten und 230-V-Abgang.',
    aliases: ['powerstation', 'ecoflow'],
    href: '/planer/?template=powerstation-hybrid',
    detailPath: '/beispiele/powerstation-hybrid/',
  },
];
