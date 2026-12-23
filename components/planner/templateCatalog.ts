/**
 * components/planner/templateCatalog.ts — die Vorlagen-Metadaten OHNE Graph.
 *
 * Warum ein eigenes Modul: `templates.ts` trägt die vollständigen Knoten- und
 * Kantendaten und zieht dafür `lib/autoWire` (Auto-Verdrahtung) und die
 * Layout-Hilfen mit. Wer nur Name, Beschreibung und Deep-Link einer Vorlage
 * braucht — die Befehlspalette der Website etwa —, würde mit diesem Import
 * den halben Planer in das Startseiten-Bundle ziehen.
 *
 * Die Liste selbst bleibt hier und wird von `templates.ts` weiter
 * ausgeliefert: Toolbar, Onboarding, Deep-Links und SEO-Text lesen dieselbe
 * Quelle. Zwei Listen wären zwei Gelegenheiten, einen Namen zu verlinken, den
 * der Planer nicht kennt.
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
};

/**
 * Die drei Ausbaustufen der Vorlagen-Auswahl — EINE Liste für Toolbar,
 * Onboarding, Deep-Links aus dem Ratgeber und den SEO-Text unter dem Planer.
 */
export const PLANNER_TEMPLATES: readonly PlannerTemplate[] = [
  {
    id: 'minimalist',
    label: 'Wochenend-Camper',
    description:
      'Minicamper und Bulli ohne 230 V: Batterie, Sicherungskasten, LED-Licht, USB-Anschlüsse und Kühlbox.',
    aliases: ['wochenende', 'wochenend-camper', 'minimal'],
    href: '/planer/?template=wochenende',
  },
  {
    id: 'kastenwagen',
    label: 'Autarker Kastenwagen',
    description:
      'Sprinter und Ducato: 100 Ah LiFePO4, 200 W Solar mit MPPT, 30 A Ladebooster, Sicherungskasten und 500 W Wechselrichter.',
    aliases: ['ladebooster-solar', 'autarker-kastenwagen', 'allrounder'],
    href: '/planer/?template=kastenwagen',
  },
  {
    id: 'autark',
    label: 'Großes Autark-Setup',
    description:
      'Für lange Standzeiten und Winter: 200 Ah LiFePO4, 400 W Solar, Ladebooster, Landstrom, Standheizung und 600 W Wechselrichter für 230-V-Verbraucher.',
    aliases: ['winter-autark', 'grosses-autark-setup'],
    href: '/planer/?template=autark',
  },
];

/**
 * Vorlage des ersten Starts. Wer noch keinen eigenen Plan gespeichert hat,
 * sieht dieses komplett verkabelte Setup statt einer leeren Fläche — Kabel,
 * Querschnitte und Bauteile sind sofort anklick- und änderbar.
 */
export const STARTER_TEMPLATE_ID = 'kastenwagen';
