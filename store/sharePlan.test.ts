import { describe, expect, it, vi } from 'vitest';

import { TEMPLATE_KASTENWAGEN } from '../components/planner/templates';
import { verifyPlan } from '../lib/verify/pipeline';
import { PROJECT_FILE_MAX_BYTES, type PlannerProjectContent } from './projectFile';
import {
  buildShareUrl,
  decodeSharePlan,
  encodeSharePlan,
  isReadOnlyShareHash,
  SHARE_HASH_MAX_LENGTH,
  shareLinkModeFromHash,
  shareValueFromHash,
} from './sharePlan';

const PLAN: PlannerProjectContent = {
  viewMode: 'electric',
  season: 'summer',
  nodes: TEMPLATE_KASTENWAGEN.nodes as PlannerProjectContent['nodes'],
  edges: TEMPLATE_KASTENWAGEN.edges as PlannerProjectContent['edges'],
  waterNodes: [],
  waterEdges: [],
};

describe('Plan-Link teilen (#plan=)', () => {
  it('überlebt die Runde Kodieren → Dekodieren ohne Server', async () => {
    const hash = `#${await encodeSharePlan(PLAN)}`;
    const result = await decodeSharePlan(hash);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.nodes.map((node) => node.id)).toEqual(PLAN.nodes.map((node) => node.id));
    expect(result.plan.edges.map((edge) => edge.id)).toEqual(PLAN.edges.map((edge) => edge.id));
    expect(result.plan.viewMode).toBe('electric');
  });

  it('baut eine vollständige Adresse und ersetzt einen alten Hash', async () => {
    const url = await buildShareUrl(PLAN, 'https://12v-planer.de/planer/#plan=alt');
    expect(url.startsWith('https://12v-planer.de/planer/#plan=')).toBe(true);
    expect(url).not.toContain('plan=alt');
    await expect(decodeSharePlan(new URL(url).hash)).resolves.toMatchObject({ ok: true });
  });

  it('komprimiert sichtbar kürzer als der reine JSON-Text', async () => {
    const value = shareValueFromHash(`#${await encodeSharePlan(PLAN)}`);
    expect(value).not.toBeNull();
    expect(value!.length).toBeLessThan(JSON.stringify(PLAN).length);
  });

  it('lehnt beschädigte und fremde Hashes mit Grund ab statt still zu scheitern', async () => {
    await expect(decodeSharePlan('#plan=z.kaputt!!!')).resolves.toMatchObject({ ok: false });
    await expect(decodeSharePlan('#plan=x.unbekannt')).resolves.toMatchObject({ ok: false });
    await expect(decodeSharePlan('#anderes=1')).resolves.toMatchObject({ ok: false });
    await expect(decodeSharePlan('')).resolves.toMatchObject({ ok: false });

    const truncated = `#${(await encodeSharePlan(PLAN)).slice(0, 40)}`;
    await expect(decodeSharePlan(truncated)).resolves.toMatchObject({ ok: false });
  });

  it('K3: ein manipulierter Link mit solar-1.data.watts = -5 crasht weder Decoder noch Prüf-Engine', async () => {
    const poisoned: PlannerProjectContent = {
      ...PLAN,
      nodes: PLAN.nodes.map((node) =>
        node.id === 'solar-1' ? { ...node, data: { ...node.data, watts: -5 } } : node
      ),
    };
    const hash = `#${await encodeSharePlan(poisoned)}`;
    const decoded = await decodeSharePlan(hash);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    const solar = decoded.plan.nodes.find((n) => n.id === 'solar-1');
    expect(solar?.data).not.toHaveProperty('watts');
    expect(decoded.warnings).toHaveLength(1);
    expect(decoded.warnings.join(' ')).toMatch(/ungültiger Wert|zurückgesetzt/i);
    expect(decoded.warnings.join(' ')).not.toMatch(/solar-1|watts/);
    expect(() => verifyPlan({ nodes: decoded.plan.nodes, edges: decoded.plan.edges })).not.toThrow();
    expect(() => verifyPlan({ nodes: poisoned.nodes, edges: poisoned.edges })).not.toThrow();
  });

  it('bricht beim Dekodieren ab, sobald die entpackte Ausgabe die Dateigrenze überschreitet', async () => {
    let pulls = 0;
    let cancelled = false;
    let readPastLimit = false;
    class OversizedOutputStream {
      writable = new WritableStream<BufferSource>();
      readable = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            if (pulls++ === 0) {
              controller.enqueue(new Uint8Array(PROJECT_FILE_MAX_BYTES + 1));
            } else {
              readPastLimit = true;
              controller.enqueue(new Uint8Array([0]));
            }
          },
          cancel() {
            cancelled = true;
          },
        },
        { highWaterMark: 0 }
      );
    }

    vi.stubGlobal('DecompressionStream', OversizedOutputStream);
    try {
      await expect(decodeSharePlan('#plan=z.AA')).resolves.toMatchObject({ ok: false });
      expect(cancelled).toBe(true);
      expect(readPastLimit).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('N9: prüft SHARE_HASH_MAX_LENGTH bereits beim Erzeugen des Links', async () => {
    const oversizedLabel = Array.from({ length: SHARE_HASH_MAX_LENGTH + 5000 }, (_, i) =>
      String.fromCharCode(65 + ((i * 7 + ((i >> 3) ^ (i * 13))) % 26))
    ).join('');
    const hugePlan: PlannerProjectContent = {
      ...PLAN,
      nodes: Array.from({ length: 40 }, (_, idx) => ({
        id: `n-${idx}`,
        type: 'consumer',
        position: { x: idx * 10, y: idx * 10 },
        data: { label: `${idx}-${oversizedLabel.slice(idx * 1500, (idx + 1) * 1500)}` },
      })) as PlannerProjectContent['nodes'],
      edges: [],
    };
    // Mit unkomprimiertem Pfad garantiert über der Grenze; auch falls CompressionStream aktiv ist,
    // testen wir zusätzlich mit temporär deaktiviertem CompressionStream.
    const originalCompression = globalThis.CompressionStream;
    try {
      // @ts-expect-error Simulation einer Umgebung ohne CompressionStream bzw. nicht weiter komprimierbarer Nutzlast
      delete globalThis.CompressionStream;
      await expect(encodeSharePlan(hugePlan)).rejects.toThrow(/zu groß/);
    } finally {
      if (originalCompression) globalThis.CompressionStream = originalCompression;
    }
  });

  it('kodiert und erkennt view=ro neben #plan= bei voller Rückwärtskompatibilität', async () => {
    const roHash = `#${await encodeSharePlan(PLAN, { readOnly: true })}`;
    const editHash = `#${await encodeSharePlan(PLAN)}`;
    const roUrl = await buildShareUrl(PLAN, 'https://12v-planer.de/planer/', { readOnly: true });

    expect(roHash).toContain('&view=ro');
    expect(editHash).not.toContain('view=ro');
    expect(roUrl).toContain('#plan=');
    expect(roUrl).toContain('&view=ro');

    expect(isReadOnlyShareHash(roHash)).toBe(true);
    expect(isReadOnlyShareHash('#view=ro&plan=abc')).toBe(true);
    expect(isReadOnlyShareHash(editHash)).toBe(false);
    expect(isReadOnlyShareHash('#plan=abc&view=edit')).toBe(false);
    expect(isReadOnlyShareHash('')).toBe(false);

    expect(shareLinkModeFromHash(roHash)).toBe('readonly');
    expect(shareLinkModeFromHash(editHash)).toBe('editable');

    const decodedRo = await decodeSharePlan(roHash);
    expect(decodedRo.ok).toBe(true);
    if (!decodedRo.ok) return;
    expect(decodedRo.plan.nodes.map((n) => n.id)).toEqual(PLAN.nodes.map((n) => n.id));
  });

  it('erhält energyBalanceRegionId und energyBalanceMonth im Teilen-Link-Roundtrip', async () => {
    const regionalPlan: PlannerProjectContent = {
      ...PLAN,
      energyBalanceRegionId: 'southern_europe',
      energyBalanceMonth: 3,
    };
    const hash = `#${await encodeSharePlan(regionalPlan, { readOnly: true })}`;
    const decoded = await decodeSharePlan(hash);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.plan.energyBalanceRegionId).toBe('southern_europe');
    expect(decoded.plan.energyBalanceMonth).toBe(3);
  });

  it('meldet fehlende oder ungültige Teilen-Links in klarem Deutsch ohne rohes plan= oder Schema-Schlüssel', async () => {
    const missing = await decodeSharePlan('#anderes=1');
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      const message = missing.errors.join(' ');
      expect(message).toMatch(/keinen geteilten Plan/i);
      expect(message).not.toContain('plan=');
    }

    const empty = await decodeSharePlan('');
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.errors.join(' ')).not.toContain('plan=');
    }
  });
});
