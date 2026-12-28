/**
 * lib/seo/normCatalog.ts — Kuratierter Normen- und Quellenkatalog.
 *
 * Ordnet technische Normen und Rechtsgrundlagen, die in `lib/seo/content/`
 * zitiert werden, verifizierten offiziellen Herausgeber-Adressen zu.
 * `TrustBlock` (`components/seo/SeoPage.tsx`) rendert daraus klickbare
 * Quellenlinks (`rel="nofollow noopener noreferrer"`), und `techArticleNode`
 * (`lib/seo/jsonLd.ts`) leitet daraus `TechArticle.citation` ab.
 *
 * Kein React, keine App-Importe — die Schichtenregel `lib/` gilt auch hier
 * (ARCHITECTURE-RULES Rule A).
 */

export type NormId =
  | 'din-vde-0298-4'
  | 'din-vde-0100-721'
  | 'din-vde-0100-430'
  | 'din-vde-0100-520'
  | 'din-vde-0100-600'
  | 'din-en-1648'
  | 'din-iso-6722'
  | 'vde-0295'
  | 'iso-13297-2020'
  | 'iec-60364-5-54'
  | 'iec-60898-1'
  | 'iec-60364-4-41'
  | 'nec-690'
  | 'stvzo';

export type NormEntry = {
  readonly id: NormId;
  /** Normbezeichnung für Linktext und `citation.name`. */
  readonly code: string;
  /** Kurze Einordnung des Regelwerks. */
  readonly title: string;
  /** Offizieller Herausgeber / Normverlag. */
  readonly publisher: string;
  /** Verifizierte offizielle Katalog- oder Gesetzestext-Adresse (HTTPS). */
  readonly url: string;
};

/**
 * Kuratierte Zuordnung zitierter Normen zu offiziellen Herausgeberseiten.
 * Alle URLs liegen auf den in `NORM_PUBLISHER_ORIGINS` freigegebenen Origins.
 */
export const NORM_CATALOG: Readonly<Record<NormId, NormEntry>> = {
  'din-vde-0298-4': {
    id: 'din-vde-0298-4',
    code: 'DIN VDE 0298-4',
    title: 'Verwendung von Kabeln und isolierten Leitungen für Starkstromanlagen — Strombelastbarkeit',
    publisher: 'VDE Verlag',
    url: 'https://www.vde-verlag.de/normen/suchergebnis.html?search=DIN+VDE+0298-4',
  },
  'din-vde-0100-721': {
    id: 'din-vde-0100-721',
    code: 'DIN VDE 0100-721',
    title: 'Errichten von Niederspannungsanlagen — Elektrische Anlagen von Caravans und Motorcaravans',
    publisher: 'VDE Verlag',
    url: 'https://www.vde-verlag.de/normen/suchergebnis.html?search=DIN+VDE+0100-721',
  },
  'din-vde-0100-430': {
    id: 'din-vde-0100-430',
    code: 'DIN VDE 0100-430',
    title: 'Errichten von Niederspannungsanlagen — Schutz bei Überstrom',
    publisher: 'VDE Verlag',
    url: 'https://www.vde-verlag.de/normen/suchergebnis.html?search=DIN+VDE+0100-430',
  },
  'din-vde-0100-520': {
    id: 'din-vde-0100-520',
    code: 'DIN VDE 0100-520',
    title: 'Errichten von Niederspannungsanlagen — Kabel- und Leitungsanlagen, Spannungsfall',
    publisher: 'VDE Verlag',
    url: 'https://www.vde-verlag.de/normen/suchergebnis.html?search=DIN+VDE+0100-520',
  },
  'din-vde-0100-600': {
    id: 'din-vde-0100-600',
    code: 'DIN VDE 0100-600',
    title: 'Errichten von Niederspannungsanlagen — Prüfungen',
    publisher: 'VDE Verlag',
    url: 'https://www.vde-verlag.de/normen/suchergebnis.html?search=DIN+VDE+0100-600',
  },
  'din-en-1648': {
    id: 'din-en-1648',
    code: 'DIN EN 1648-1/-2',
    title: 'Bewohnbare Freizeitfahrzeuge — Elektrische Anlagen für Kleinspannung 12 V DC',
    publisher: 'DIN Media',
    url: 'https://www.dinmedia.de/de/suche?search=DIN+EN+1648',
  },
  'din-iso-6722': {
    id: 'din-iso-6722',
    code: 'DIN ISO 6722',
    title: 'Straßenfahrzeuge — 60-V- und 600-V-einadrige Leitungen',
    publisher: 'DIN Media',
    url: 'https://www.dinmedia.de/de/suche?search=DIN+ISO+6722',
  },
  'vde-0295': {
    id: 'vde-0295',
    code: 'VDE 0295 (DIN EN 60228)',
    title: 'Leiter für Kabel und isolierte Leitungen (Leiterklassen 1 bis 6)',
    publisher: 'VDE Verlag',
    url: 'https://www.vde-verlag.de/normen/suchergebnis.html?search=DIN+EN+60228+VDE+0295',
  },
  'iso-13297-2020': {
    id: 'iso-13297-2020',
    code: 'ISO 13297:2020',
    title: 'Small craft — Electrical systems — Alternating and direct current installations',
    publisher: 'ISO',
    url: 'https://www.iso.org/standard/75274.html',
  },
  'iec-60364-5-54': {
    id: 'iec-60364-5-54',
    code: 'IEC 60364-5-54',
    title: 'Low-voltage electrical installations — Earthing arrangements and protective conductors',
    publisher: 'IEC Webstore',
    url: 'https://webstore.iec.ch/en/search/?q=IEC+60364-5-54',
  },
  'iec-60898-1': {
    id: 'iec-60898-1',
    code: 'IEC 60898-1',
    title: 'Circuit-breakers for overcurrent protection for household and similar installations',
    publisher: 'IEC Webstore',
    url: 'https://webstore.iec.ch/en/search/?q=IEC+60898-1',
  },
  'iec-60364-4-41': {
    id: 'iec-60364-4-41',
    code: 'IEC 60364-4-41',
    title: 'Low-voltage electrical installations — Protection against electric shock',
    publisher: 'IEC Webstore',
    url: 'https://webstore.iec.ch/en/search/?q=IEC+60364-4-41',
  },
  'nec-690': {
    id: 'nec-690',
    code: 'NFPA 70 (NEC 690.8/690.9)',
    title: 'National Electrical Code — Solar Photovoltaic (PV) Systems',
    publisher: 'NFPA',
    url: 'https://www.nfpa.org/codes-and-standards/nfpa-70-standard-development/70',
  },
  stvzo: {
    id: 'stvzo',
    code: 'StVZO (§§ 19, 21)',
    title: 'Straßenverkehrs-Zulassungs-Ordnung — Betriebserlaubnis und Einzelgenehmigung',
    publisher: 'Gesetze im Internet (BMJ)',
    url: 'https://www.gesetze-im-internet.de/stvzo_2012/__19.html',
  },
};

/**
 * Freigegebene Herausgeber-Origins für `TechArticle.citation` in `json-ld-adresse`.
 * Abgeleitet aus `NORM_CATALOG`, damit Allowlist und Katalog nicht auseinanderlaufen.
 */
export const NORM_PUBLISHER_ORIGINS: readonly string[] = [
  ...new Set(Object.values(NORM_CATALOG).map((entry) => new URL(entry.url).origin)),
];

/** Löst eine einzelne `NormId` oder eine Liste dedupliziert in Katalogeinträge auf. */
export function resolveNormCitations(normId?: NormId | readonly NormId[]): NormEntry[] {
  if (!normId) return [];
  const ids: readonly NormId[] = typeof normId === 'string' ? [normId] : normId;
  const seen = new Set<NormId>();
  const entries: NormEntry[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    entries.push(NORM_CATALOG[id]);
  }
  return entries;
}

/** Sammelt alle eindeutigen Norm-Zitate aus den `sources`-Einträgen einer Seite. */
export function collectPageNormCitations(
  sources?: readonly { normId?: NormId | readonly NormId[] }[]
): NormEntry[] {
  if (!sources || sources.length === 0) return [];
  const seen = new Set<NormId>();
  const entries: NormEntry[] = [];
  for (const source of sources) {
    for (const entry of resolveNormCitations(source.normId)) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      entries.push(entry);
    }
  }
  return entries;
}

/**
 * Erkennungsmuster je aktivem Katalogeintrag für die Vollständigkeitsprüfung.
 * Deckt ausschließlich aktive Normcodes aus `NORM_CATALOG` ab, sodass
 * zurückgezogene historische Referenzen (z. B. `ISO 10133:2000`) oder
 * Freitext ohne Katalogeintrag keine Fehlalarme auslösen.
 */
const NORM_MENTION_PATTERNS: Readonly<Record<NormId, RegExp>> = {
  'din-vde-0298-4': /\bDIN\s+VDE\s+0298-4\b/i,
  'din-vde-0100-721': /\b(?:DIN\s+VDE\s+)?0100-721\b/i,
  'din-vde-0100-430': /\b(?:DIN\s+VDE\s+)?0100-430\b/i,
  'din-vde-0100-520': /\b(?:DIN\s+VDE\s+)?0100-520\b/i,
  'din-vde-0100-600': /\b(?:DIN\s+VDE\s+)?0100-600\b/i,
  'din-en-1648': /\bDIN\s+EN\s+1648\b/i,
  'din-iso-6722': /\bDIN\s+ISO\s+6722\b/i,
  'vde-0295': /\b(?:VDE\s+0295|DIN\s+EN\s+60228)\b/i,
  'iso-13297-2020': /\bISO\s+13297(?::2020)?\b/i,
  'iec-60364-5-54': /\bIEC\s+60364-5-54\b/i,
  'iec-60898-1': /\bIEC\s+60898-1\b/i,
  'iec-60364-4-41': /\bIEC\s+60364-4-41\b/i,
  'nec-690': /\b(?:NEC\s+690|NFPA\s+70)\b/i,
  stvzo: /\bStVZO\b/i,
};

/** Findet alle aktiven Katalog-Normen, die im übergebenen Text genannt werden. */
export function findCatalogedNormMentions(text: string): NormId[] {
  const matches: NormId[] = [];
  for (const [id, pattern] of Object.entries(NORM_MENTION_PATTERNS) as Array<[NormId, RegExp]>) {
    if (pattern.test(text)) matches.push(id);
  }
  return matches;
}

export type UnlinkedSourceNorm = {
  readonly sourceLabel: string;
  readonly missingNormId: NormId;
};

/**
 * Prüft `sources`-Einträge einer Seite auf Nennungen katalogisierter Normen
 * in `label` oder `detail`, für die keine passende `normId` hinterlegt ist.
 */
export function findUnlinkedSourceNorms(
  sources?: readonly { label: string; detail: string; normId?: NormId | readonly NormId[] }[]
): UnlinkedSourceNorm[] {
  if (!sources || sources.length === 0) return [];
  const findings: UnlinkedSourceNorm[] = [];
  for (const source of sources) {
    const linked = new Set(resolveNormCitations(source.normId).map((entry) => entry.id));
    const mentioned = findCatalogedNormMentions(`${source.label}\n${source.detail}`);
    for (const normId of mentioned) {
      if (!linked.has(normId)) {
        findings.push({ sourceLabel: source.label, missingNormId: normId });
      }
    }
  }
  return findings;
}
