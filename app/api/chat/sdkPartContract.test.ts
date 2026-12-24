import { describe, expect, it } from 'vitest';
import { convertToModelMessages, type UIMessage } from 'ai';

/**
 * Gemessener Vertrag des installierten `ai`-Pakets — die Begründung für die
 * Prüfregeln in `app/api/chat/route.ts` (`validateMessagePart`,
 * `withConversionParts`).
 *
 * Diese Datei **mockt nichts**: `route.test.ts` mockt `ai`, weil dort der
 * Endpunkt geprüft wird. Hier steht die Frage, was das SDK mit den Nachrichten
 * tatsächlich macht. Sie ist der Grund, warum die Eingabeprüfung so streng ist,
 * und sie bricht, wenn ein SDK-Upgrade diesen Vertrag ändert — dann ist die
 * Prüfung in der Route anzupassen, nicht dieser Test.
 *
 * Stand: ai 7.0.176 (2026-12-24). Gegenüber ai 6 geändert: `file.url` wird mit
 * `new URL()` geparst und wirft, statt still einen Part ohne Daten zu erzeugen.
 */

const asUiMessages = (messages: unknown[]) => messages as UIMessage[];

describe('ai@7 konvertiert, was die Route durchlässt', () => {
  it.each([
    ['step-start', { type: 'step-start' }],
    ['text', { type: 'text', text: 'Antwort', state: 'done' }],
    ['reasoning', { type: 'reasoning', text: 'Überlegung', state: 'streaming' }],
    [
      'tool-Part vollständig',
      { type: 'tool-search', toolCallId: 'c1', state: 'output-available', input: { q: 'a' }, output: 3 },
    ],
    [
      'tool-Part beim Streaming ohne input',
      { type: 'tool-search', toolCallId: 'c2', state: 'input-streaming' },
    ],
    [
      'dynamic-tool mit Fehler',
      {
        type: 'dynamic-tool',
        toolName: 'x',
        toolCallId: 'c3',
        state: 'output-error',
        input: {},
        errorText: 'boom',
      },
    ],
    [
      'tool-Part mit Approval',
      {
        type: 'tool-search',
        toolCallId: 'c4',
        state: 'approval-responded',
        input: {},
        approval: { id: 'a1', approved: true },
      },
    ],
    ['data-Part mit Inhalt', { type: 'data-plan', id: 'd1', data: { nodes: 4 } }],
    ['file-Part mit url', { type: 'file', mediaType: 'image/png', url: 'https://example.test/a.png' }],
    ['source-url', { type: 'source-url', sourceId: 's1', url: 'https://example.test' }],
  ])('%s läuft durch den Konverter', async (_label, part) => {
    await expect(
      convertToModelMessages(asUiMessages([{ id: '1', role: 'assistant', parts: [part] }]))
    ).resolves.toBeInstanceOf(Array);
  });
});

describe('ai@7 scheitert oder verliert still, was die Route jetzt als 400 ablehnt', () => {
  it('ein tool-Part ohne toolCallId erzeugt einen Tool-Aufruf ohne Referenz', async () => {
    // Der Model-Part verliert `toolCallId` — die Zuordnung Antwort ↔ Ergebnis ist
    // damit weg, und der Anbieter lehnt die Struktur ab.
    const modelMessages = await convertToModelMessages(
      asUiMessages([
        {
          id: '1',
          role: 'assistant',
          parts: [{ type: 'tool-search', state: 'output-available', input: {}, output: 1 }],
        },
      ])
    );

    const serialized = JSON.stringify(modelMessages);
    expect(serialized).toContain('"type":"tool-call"');
    expect(serialized).not.toContain('toolCallId');
  });

  it('ein tool-Part mit unbekanntem Zustand verschwindet als Ergebnis', async () => {
    // `state: 'fertig'` trifft keine Fallunterscheidung: es entsteht ein
    // tool-call, aber nie ein tool-result. Der Chat verliert die Information
    // ohne jede Meldung — schlechter als ein 400.
    const modelMessages = await convertToModelMessages(
      asUiMessages([
        {
          id: '1',
          role: 'assistant',
          parts: [{ type: 'tool-search', toolCallId: 'c1', state: 'fertig', input: {} }],
        },
      ])
    );

    expect(JSON.stringify(modelMessages)).not.toContain('tool-result');
  });

  it('ein data-Part ohne Inhalt wird fallengelassen', async () => {
    const modelMessages = await convertToModelMessages(
      asUiMessages([{ id: '1', role: 'assistant', parts: [{ type: 'data-plan' }] }])
    );

    expect(modelMessages).toEqual([]);
  });

  it.each([
    ['ohne url', { type: 'file', mediaType: 'image/png' }],
    ['mit relativer url', { type: 'file', mediaType: 'image/png', url: 'bilder/plan.png' }],
  ])('ein file-Part %s wirft (Grund für die URL-Prüfung)', async (_label, part) => {
    await expect(
      convertToModelMessages(asUiMessages([{ id: '1', role: 'assistant', parts: [part] }]))
    ).rejects.toThrow(TypeError);
  });

  it('eine Nutzer-Nachricht ohne parts wirft (Grund für content → parts)', async () => {
    // Genau dieser Fall war bisher ein 500: die Route akzeptiert `content` als
    // Legacy-Format, das SDK kennt nur `parts`.
    await expect(
      convertToModelMessages(asUiMessages([{ id: '1', role: 'user', content: 'Hallo' }]))
    ).rejects.toThrow(TypeError);
  });

  it('dieselbe Nachricht mit überführtem content funktioniert', async () => {
    const modelMessages = await convertToModelMessages(
      asUiMessages([{ id: '1', role: 'user', content: 'Hallo', parts: [{ type: 'text', text: 'Hallo' }] }])
    );

    expect(modelMessages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'Hallo' }] }]);
  });

  it('die Rollen tool und data kennt der Konverter nicht (bekannt, bewusst offen)', async () => {
    // Die Route lässt diese Rollen weiterhin durch — ein bestehender
    // Vertragstest in `route.test.ts` hält sie offen. Der Top-Level-Fänger macht
    // daraus ein kontrolliertes 500. Dieser Test pinnt den Ist-Zustand des SDK.
    await expect(
      convertToModelMessages(asUiMessages([{ id: '1', role: 'tool', parts: [{ type: 'text', text: 'x' }] }]))
    ).rejects.toThrow(/Unsupported role/);
  });
});
