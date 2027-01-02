import { describe, expect, it } from 'vitest';

import { TEMPLATES_DICT } from '../../components/planner/templates';
import manifest from '../../lib/seo/pins.manifest.json';
import { isFuseTypeRatedForCurrent, type FuseType } from '../../lib/shortCircuit';

type BlueprintManifestEntry = {
  readonly id: string;
  readonly filename: string;
  readonly layout: 'blueprint';
  readonly templateId: string;
  readonly route: string;
  readonly eyebrow: string;
  readonly title: string;
  readonly subtitle: string;
  readonly badge?: string;
  readonly specs: ReadonlyArray<readonly string[]>;
  readonly bullets?: readonly string[];
  readonly flow?: readonly string[];
  readonly alt: string;
  readonly caption: string;
  readonly pinDescription: string;
};

type FuseClaim = {
  readonly currentA: number;
  readonly fuseType: FuseType;
  readonly raw: string;
};

type FuseWithSectionClaim = FuseClaim & {
  readonly crossSectionMm2: number;
};

type TemplateGraph = (typeof TEMPLATES_DICT)[string];

const FUSE_LABEL_TO_TYPE: Readonly<Record<string, FuseType>> = {
  'class t': 'classT',
  'class-t': 'classT',
  mrbf: 'mrbf',
  midi: 'midi',
  mega: 'mega',
  anl: 'anl',
  ato: 'ato',
};

const FUSE_CLAIM_PATTERN = /(\d+)\s*(?:A|-A-)\s*(Class[\s-]T|MRBF|MIDI|MEGA|ANL|ATO)\b/gi;
const FUSE_WITH_SECTION_PATTERN =
  /(\d+)\s*A\s*(Class[\s-]T|MRBF|MIDI|MEGA|ANL|ATO)\s*\(\s*(\d+(?:[.,]\d+)?)\s*mm²\s*\)/gi;

function isBlueprintEntry(entry: unknown): entry is BlueprintManifestEntry {
  if (typeof entry !== 'object' || entry === null) return false;
  const candidate = entry as Record<string, unknown>;
  return candidate.layout === 'blueprint' && typeof candidate.templateId === 'string';
}

function normalizeGermanNumber(raw: string): number {
  return Number(raw.replace(',', '.'));
}

function parseFuseTypeLabel(rawLabel: string): FuseType | null {
  const normalized = rawLabel.trim().toLowerCase().replace(/\s+/g, ' ');
  return FUSE_LABEL_TO_TYPE[normalized] ?? null;
}

function parseFuseClaims(text: string): FuseClaim[] {
  const claims: FuseClaim[] = [];
  for (const match of text.matchAll(FUSE_CLAIM_PATTERN)) {
    const rawCurrent = match[1];
    const rawLabel = match[2];
    if (!rawCurrent || !rawLabel) continue;
    const fuseType = parseFuseTypeLabel(rawLabel);
    if (!fuseType) continue;
    claims.push({
      currentA: Number(rawCurrent),
      fuseType,
      raw: match[0],
    });
  }
  return claims;
}

function parseFuseWithSectionClaims(text: string): FuseWithSectionClaim[] {
  const claims: FuseWithSectionClaim[] = [];
  for (const match of text.matchAll(FUSE_WITH_SECTION_PATTERN)) {
    const rawCurrent = match[1];
    const rawLabel = match[2];
    const rawSection = match[3];
    if (!rawCurrent || !rawLabel || !rawSection) continue;
    const fuseType = parseFuseTypeLabel(rawLabel);
    if (!fuseType) continue;
    claims.push({
      currentA: Number(rawCurrent),
      fuseType,
      crossSectionMm2: normalizeGermanNumber(rawSection),
      raw: match[0],
    });
  }
  return claims;
}

function parseCrossSections(text: string): number[] {
  const values: number[] = [];
  for (const match of text.matchAll(/(\d+(?:[.,]\d+)?)\s*mm²/g)) {
    const raw = match[1];
    if (raw) values.push(normalizeGermanNumber(raw));
  }
  return values;
}

function parseWatts(text: string): number[] {
  const values: number[] = [];
  for (const match of text.matchAll(/(\d+)\s*W\b/g)) {
    const raw = match[1];
    if (raw) values.push(Number(raw));
  }
  return values;
}

function collectBlueprintTextFields(pin: BlueprintManifestEntry): Array<{ field: string; text: string }> {
  const fields: Array<{ field: string; text: string }> = [
    { field: 'title', text: pin.title },
    { field: 'subtitle', text: pin.subtitle },
    ...(pin.badge ? [{ field: 'badge', text: pin.badge }] : []),
    ...pin.specs.map(([key, value], index) => ({
      field: `specs[${index}] (${key})`,
      text: `${key}: ${value}`,
    })),
    ...(pin.bullets ?? []).map((text, index) => ({ field: `bullets[${index}]`, text })),
    ...(pin.flow ?? []).map((text, index) => ({ field: `flow[${index}]`, text })),
    { field: 'alt', text: pin.alt },
    { field: 'caption', text: pin.caption },
    { field: 'pinDescription', text: pin.pinDescription },
  ];
  return fields;
}

function readNumericField(data: Record<string, unknown>, key: string): number | undefined {
  const value = data[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function findSpecValue(pin: BlueprintManifestEntry, key: string): string | undefined {
  const entry = pin.specs.find(([specKey]) => specKey === key);
  return entry?.[1];
}

function findBlueprintParityViolations(
  pin: BlueprintManifestEntry,
  templatesDict: Readonly<Record<string, TemplateGraph>>
): string[] {
  const violations: string[] = [];
  const template = templatesDict[pin.templateId];
  if (!template) {
    violations.push(`${pin.id}: templateId "${pin.templateId}" fehlt in TEMPLATES_DICT`);
    return violations;
  }

  // 1. Alle Sicherungsangaben über sämtliche Textfelder gegen FUSE_SPECS und Template-Kanten prüfen
  for (const { field, text } of collectBlueprintTextFields(pin)) {
    for (const claim of parseFuseClaims(text)) {
      if (!isFuseTypeRatedForCurrent(claim.fuseType, claim.currentA)) {
        violations.push(
          `${pin.id}.${field}: Sicherung "${claim.raw}" liegt außerhalb des zulässigen Strombereichs in FUSE_SPECS`
        );
      }

      const matchingEdge = template.edges.find(
        (edge) => edge.data?.fuseSize === claim.currentA && edge.data?.fuseType === claim.fuseType
      );
      if (!matchingEdge) {
        violations.push(
          `${pin.id}.${field}: Sicherung "${claim.raw}" existiert nicht in TEMPLATES_DICT["${pin.templateId}"]`
        );
      }
    }
  }

  // 2. Hauptsicherung (Bordbatterie / Hauptsicherung / Flow)
  const mainEdge = template.edges.find((edge) => edge.source === 'battery-1' && edge.sourceHandle === 'plus');
  if (mainEdge?.data) {
    const mainSpecSources: Array<{ field: string; text: string }> = [];
    const hauptSpec = findSpecValue(pin, 'Hauptsicherung');
    if (hauptSpec) mainSpecSources.push({ field: 'specs (Hauptsicherung)', text: hauptSpec });
    const battSpec = findSpecValue(pin, 'Bordbatterie');
    if (battSpec) mainSpecSources.push({ field: 'specs (Bordbatterie)', text: battSpec });

    for (const { field, text } of mainSpecSources) {
      const claims = parseFuseClaims(text);
      for (const claim of claims) {
        if (mainEdge.data.fuseSize !== claim.currentA || mainEdge.data.fuseType !== claim.fuseType) {
          violations.push(
            `${pin.id}.${field}: Hauptsicherung "${claim.raw}" weicht von Kante ${mainEdge.id} (${mainEdge.data.fuseSize ?? '?'} A ${mainEdge.data.fuseType ?? 'Datenblatt'}) ab`
          );
        }
      }

      const polMatch = /(\d+)\s*A\s*Polsicherung(?:\s*\((\d+)\s*kA\))?/i.exec(text);
      if (polMatch) {
        const claimedA = Number(polMatch[1]);
        if (mainEdge.data.fuseSize !== claimedA) {
          violations.push(
            `${pin.id}.${field}: Polsicherung ${claimedA} A weicht von ${mainEdge.id} (${mainEdge.data.fuseSize ?? '?'} A) ab`
          );
        }
        if (polMatch[2]) {
          const claimedKa = Number(polMatch[2]);
          const actualKa =
            typeof mainEdge.data.fuseBreakingCapacity === 'number'
              ? mainEdge.data.fuseBreakingCapacity / 1000
              : undefined;
          if (actualKa !== claimedKa) {
            violations.push(
              `${pin.id}.${field}: Abschaltvermögen ${claimedKa} kA weicht von ${mainEdge.id} (${actualKa ?? '?'} kA) ab`
            );
          }
        }
      }

      for (const section of parseCrossSections(text)) {
        if (mainEdge.data.crossSection !== section) {
          violations.push(
            `${pin.id}.${field}: Querschnitt ${section} mm² weicht von ${mainEdge.id} (${mainEdge.data.crossSection ?? '?'} mm²) ab`
          );
        }
      }
    }
  }

  // 3. Wechselrichter (Leistung, Querschnitt, Sicherung)
  const inverterSpec = findSpecValue(pin, 'Wechselrichter');
  if (inverterSpec) {
    const inverterNode = template.nodes.find((node) => node.type === 'inverter');
    const inverterEdge = inverterNode
      ? template.edges.find((edge) => edge.target === inverterNode.id && edge.targetHandle === 'plus')
      : undefined;

    if (!inverterNode || !inverterEdge?.data) {
      violations.push(
        `${pin.id}.specs (Wechselrichter): Vorlage "${pin.templateId}" enthält keinen Wechselrichter mit DC-Plus-Zuleitung`
      );
    } else {
      const nodeData = inverterNode.data as Record<string, unknown>;
      const actualWatts =
        readNumericField(nodeData, 'continuousPower') ?? readNumericField(nodeData, 'watts');
      for (const claimedWatts of parseWatts(inverterSpec)) {
        if (actualWatts !== claimedWatts) {
          violations.push(
            `${pin.id}.specs (Wechselrichter): Leistung ${claimedWatts} W weicht von ${inverterNode.id} (${actualWatts ?? '?'} W) ab`
          );
        }
      }

      for (const section of parseCrossSections(inverterSpec)) {
        if (inverterEdge.data.crossSection !== section) {
          violations.push(
            `${pin.id}.specs (Wechselrichter): Querschnitt ${section} mm² weicht von ${inverterEdge.id} (${inverterEdge.data.crossSection ?? '?'} mm²) ab`
          );
        }
      }

      for (const claim of parseFuseClaims(inverterSpec)) {
        if (inverterEdge.data.fuseSize !== claim.currentA || inverterEdge.data.fuseType !== claim.fuseType) {
          violations.push(
            `${pin.id}.specs (Wechselrichter): Sicherung "${claim.raw}" weicht von ${inverterEdge.id} (${inverterEdge.data.fuseSize ?? '?'} A ${inverterEdge.data.fuseType ?? 'Datenblatt'}) ab`
          );
        }
      }
    }
  }

  // 4. Ladebooster (Starter- & Bordseite: Strom, Sicherung, Querschnitt)
  const boosterSpec = findSpecValue(pin, 'Ladebooster');
  if (boosterSpec) {
    const dcdcNode = template.nodes.find((node) => node.type === 'dcdcCharger');
    if (!dcdcNode) {
      violations.push(
        `${pin.id}.specs (Ladebooster): Vorlage "${pin.templateId}" enthält keinen DC-DC-Ladebooster`
      );
    } else {
      const nodeData = dcdcNode.data as Record<string, unknown>;
      const actualAmps = readNumericField(nodeData, 'amps');
      const leadingAmpsMatch = /^(\d+)\s*A\b/.exec(boosterSpec.trim());
      if (leadingAmpsMatch && actualAmps !== Number(leadingAmpsMatch[1])) {
        violations.push(
          `${pin.id}.specs (Ladebooster): Nennstrom ${leadingAmpsMatch[1]} A weicht von ${dcdcNode.id} (${actualAmps ?? '?'} A) ab`
        );
      }

      const starterEdge = template.edges.find(
        (edge) => edge.source === 'starter-1' && edge.target === dcdcNode.id && edge.sourceHandle === 'plus'
      );
      const houseEdge = template.edges.find(
        (edge) => edge.source === dcdcNode.id && edge.sourceHandle === 'plus'
      );

      if (starterEdge?.data && houseEdge?.data) {
        if (/beidseitig/i.test(boosterSpec)) {
          const identicalBothSides =
            starterEdge.data.fuseSize === houseEdge.data.fuseSize &&
            starterEdge.data.fuseType === houseEdge.data.fuseType &&
            starterEdge.data.crossSection === houseEdge.data.crossSection;
          if (!identicalBothSides) {
            violations.push(
              `${pin.id}.specs (Ladebooster): "beidseitig" widerspricht ungleichen Kanten ${starterEdge.id} (${starterEdge.data.fuseSize ?? '?'} A ${starterEdge.data.fuseType ?? '?'}, ${starterEdge.data.crossSection ?? '?'} mm²) vs. ${houseEdge.id} (${houseEdge.data.fuseSize ?? '?'} A ${houseEdge.data.fuseType ?? '?'}, ${houseEdge.data.crossSection ?? '?'} mm²)`
            );
          }
        }

        const sideClaims = parseFuseWithSectionClaims(boosterSpec);
        for (const sideClaim of sideClaims) {
          const matchesStarter =
            starterEdge.data.fuseSize === sideClaim.currentA &&
            starterEdge.data.fuseType === sideClaim.fuseType &&
            starterEdge.data.crossSection === sideClaim.crossSectionMm2;
          const matchesHouse =
            houseEdge.data.fuseSize === sideClaim.currentA &&
            houseEdge.data.fuseType === sideClaim.fuseType &&
            houseEdge.data.crossSection === sideClaim.crossSectionMm2;
          if (!matchesStarter && !matchesHouse) {
            violations.push(
              `${pin.id}.specs (Ladebooster): Angabe "${sideClaim.raw}" stimmt weder mit ${starterEdge.id} noch mit ${houseEdge.id} überein`
            );
          }
        }
      }
    }
  }

  // 5. 230-V-Abgang (Verbraucherleistung)
  const acOutSpec = findSpecValue(pin, '230-V-Abgang');
  if (acOutSpec) {
    const acConsumers = template.nodes.filter((node) => node.type === 'consumer230v');
    const actualWattValues = acConsumers
      .map((node) => readNumericField(node.data as Record<string, unknown>, 'watts'))
      .filter((watts): watts is number => watts !== undefined);

    for (const claimedWatts of parseWatts(acOutSpec)) {
      if (!actualWattValues.includes(claimedWatts)) {
        violations.push(
          `${pin.id}.specs (230-V-Abgang): Verbraucherleistung ${claimedWatts} W weicht von consumer230v-Knoten [${actualWattValues.join(', ')}] W in "${pin.templateId}" ab`
        );
      }
    }
  }

  return violations;
}

const BLUEPRINT_PINS: readonly BlueprintManifestEntry[] = (manifest.pins as readonly unknown[]).filter(
  isBlueprintEntry
);

describe('blueprintPinParity — Blueprint-Pins vs. TEMPLATES_DICT & FUSE_SPECS', () => {
  it('deckt alle 8 Blueprint-Einträge im Pin-Manifest mit gültiger Vorlage in TEMPLATES_DICT ab', () => {
    expect(BLUEPRINT_PINS).toHaveLength(8);
    for (const pin of BLUEPRINT_PINS) {
      expect(
        TEMPLATES_DICT[pin.templateId],
        `Blueprint-Pin ${pin.id} verweist auf unbekannte Vorlage "${pin.templateId}"`
      ).toBeDefined();
    }
  });

  it('enthält keine Sicherungsangabe außerhalb von FUSE_SPECS und keine Abweichung von TEMPLATES_DICT', () => {
    const allViolations = BLUEPRINT_PINS.flatMap((pin) => findBlueprintParityViolations(pin, TEMPLATES_DICT));
    expect(allViolations, allViolations.join('\n')).toEqual([]);
  });

  it('meldet gezielt verbotene Class-T-Nennströme unter 100 A (isFuseTypeRatedForCurrent)', () => {
    const minimalist = BLUEPRINT_PINS.find((pin) => pin.id === 'blueprint-minimalist');
    expect(minimalist).toBeDefined();
    if (!minimalist) return;

    const drifted: BlueprintManifestEntry = {
      ...minimalist,
      specs: minimalist.specs.map((entry) =>
        entry[0] === 'Hauptsicherung' ? ['Hauptsicherung', '25 A Class T · 16 mm² (0,2 m am Pol)'] : entry
      ),
    };

    const violations = findBlueprintParityViolations(drifted, TEMPLATES_DICT);
    expect(violations.some((msg) => msg.includes('25 A Class T') && msg.includes('FUSE_SPECS'))).toBe(true);
  });

  it('meldet Abweichungen bei Wechselrichter-Sicherung und Ladebooster-Kabeln', () => {
    const kastenwagen = BLUEPRINT_PINS.find((pin) => pin.id === 'blueprint-kastenwagen');
    expect(kastenwagen).toBeDefined();
    if (!kastenwagen) return;

    const drifted: BlueprintManifestEntry = {
      ...kastenwagen,
      specs: kastenwagen.specs.map((entry) => {
        if (entry[0] === 'Ladebooster') return ['Ladebooster', '30 A (beidseitig 40 A MIDI, 16 mm²)'];
        if (entry[0] === 'Wechselrichter') return ['Wechselrichter', '500 W · 25 mm² · 60 A Class T'];
        return entry;
      }),
    };

    const violations = findBlueprintParityViolations(drifted, TEMPLATES_DICT);
    expect(violations.some((msg) => msg.includes('Ladebooster') && msg.includes('beidseitig'))).toBe(true);
    expect(violations.some((msg) => msg.includes('Wechselrichter') && msg.includes('60 A Class T'))).toBe(
      true
    );
  });

  it('meldet Abweichungen bei der 230-V-Verbraucherleistung', () => {
    const hybrid = BLUEPRINT_PINS.find((pin) => pin.id === 'blueprint-powerstation-hybrid');
    expect(hybrid).toBeDefined();
    if (!hybrid) return;

    const drifted: BlueprintManifestEntry = {
      ...hybrid,
      specs: hybrid.specs.map((entry) =>
        entry[0] === '230-V-Abgang' ? ['230-V-Abgang', 'Einzelverbraucher 1200 W (FI/LS Typ B)'] : entry
      ),
    };

    const violations = findBlueprintParityViolations(drifted, TEMPLATES_DICT);
    expect(violations.some((msg) => msg.includes('230-V-Abgang') && msg.includes('1200 W'))).toBe(true);
  });
});
