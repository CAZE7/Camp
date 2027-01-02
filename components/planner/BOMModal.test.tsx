import { render, screen, act, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BOMModal } from './BOMModal';
import { usePlannerStore } from '../../store/usePlannerStore';
import { useProjectLibraryStore } from '../../store/useProjectLibraryStore';
import { PX_PER_METER } from '../../lib/units';
import { requestBomModalOpen } from './utils/modalEvents';
import * as sharePlanModule from '../../store/sharePlan';
import * as printReportModule from './utils/printReport';
import * as exportPlanImageModule from './utils/exportPlanImage';
import * as fileIOModule from './utils/fileIO';
import { planCaptureIdentity } from './utils/planCaptureIdentity';

/**
 * AUDIT L1 — die Stückliste nennt Längen und muss ihre Quelle kennen.
 *
 * Der Befund: Im Referenzplan `camper` standen 22,10 m als Länge eingetragen,
 * der Router kannte 38,05 m Verlegeweg — Faktor 1,72. Die Stückliste nannte
 * die eingetragene (kleinere) Zahl und schwieg über die zweite Quelle. Wer
 * danach bestellt, bestellt zu kurzes Kabel. Ursache war die Reihenfolge im
 * alten `edgeLengthM`: „eingetragen zuerst, sonst geroutet" — und AutoWire
 * trägt als Länge die **Luftlinie** ein, die systematisch kürzer ist als der
 * Verlegeweg.
 */

// Der Route-Store ist global und wird hier je Kante gesetzt (geteilter Store
// über beide Plan-Modi).
const routes = new Map<string, { length: number }>();
vi.mock('../edges/utils/cableRouteStore', () => ({
  getCableRoute: (edgeId: string) => routes.get(edgeId),
  getSettledCableRouteLengths: () =>
    new Map(
      Array.from(routes.entries())
        .filter(([, route]) => Number.isFinite(route.length) && route.length > 0)
        .map(([edgeId, route]) => [edgeId, route.length] as const)
    ),
  subscribeValidation: () => () => undefined,
  getCableRouteFinalValidation: () => undefined,
}));

const openBom = () => {
  act(() => {
    window.dispatchEvent(new CustomEvent('show-bom-modal'));
  });
};

const openExportMenu = async () => {
  const trigger = await screen.findByTestId('bom-export-menu-trigger');
  fireEvent.click(trigger);
  return trigger;
};

describe('BOMModal — Längen mit Quelle (AUDIT L1)', () => {
  beforeEach(() => {
    routes.clear();
    act(() => {
      usePlannerStore.getState().setNodes([
        { id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
        { id: 'c1', type: 'consumer', position: { x: 400, y: 0 }, data: { label: 'Kühlbox' } },
      ]);
      usePlannerStore.getState().setEdges([
        {
          id: 'e1',
          source: 'b1',
          target: 'c1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          type: 'cableEdge',
          // Eingetragen: 22,10 m (Luftlinie aus der Geometrie).
          data: { length: 22.1, crossSection: 4, edgeDomain: 'DC_12V' },
        },
      ]);
    });
  });

  it('verwendet die eingetragene Länge und meldet den Widerspruch (Nachtest Bug 7)', async () => {
    // Geroutet: 38,10 m — derselbe Befund wie im Referenzplan `camper`
    // (dort 38,05 m gegen 22,10 m eingetragen). Auf eine Nachkommastelle
    // gerundet, damit die Assertion nicht an der Binärdarstellung von 38.05
    // hängt (38.05 · 100 = 3804.9999… px).
    routes.set('e1', { length: 38.1 * PX_PER_METER });
    render(<BOMModal />);
    openBom();

    expect(await screen.findByText('Stückliste')).toBeInTheDocument();
    // Nachtest Bug 7: Der Zeichenweg (100 px = 1 m, mit Umwegen) zeigte
    // zwischen Nachbarn 6,4 m und schlug per max() den Nutzereintrag.
    // Jetzt gewinnt der Eintrag (22,1 m + 22,1 m Rückleitung = 44,2 m);
    // der Widerspruch bleibt gemeldet.
    expect(screen.getByText('44,2 m Kabel mit 4 mm²')).toBeInTheDocument();
    expect(screen.queryByText('76,2 m Kabel mit 4 mm²')).not.toBeInTheDocument();
    // Und der Widerspruch wird gesagt, mit beiden Zahlen.
    expect(
      screen.getByText(/widersprechen sich eingetragene Länge und gerouteter Verlegeweg/i)
    ).toBeInTheDocument();
    // Der Strecken-Name steht jetzt auch im Freigabe-Banner (kritischer Befund),
    // daher: mindestens ein Treffer statt eindeutig.
    expect(screen.getAllByText(/Batterie → Kühlbox/).length).toBeGreaterThan(0);
    expect(screen.getByText(/eingetragen 22,1 m, geroutet 38,1 m/i)).toBeInTheDocument();
  });

  it('kleine Abweichungen sind kein Widerspruch (Rundung/Toleranz)', async () => {
    routes.set('e1', { length: 22.5 * PX_PER_METER }); // 1,8 % über dem Eintrag
    render(<BOMModal />);
    openBom();

    expect(await screen.findByText('Stückliste')).toBeInTheDocument();
    // Verwendet wird der Eintrag (22,1 m + 22,1 m Rückleitung = 44,2 m);
    // innerhalb der Toleranz entsteht kein Widerspruchshinweis.
    expect(screen.getByText('44,2 m Kabel mit 4 mm²')).toBeInTheDocument();
    expect(
      screen.queryByText(/widersprechen sich eingetragene Länge und gerouteter Verlegeweg/i)
    ).not.toBeInTheDocument();
  });

  it('ohne Eintrag und ohne Route wird die Platzhalterlänge als erfunden gekennzeichnet', async () => {
    act(() => {
      usePlannerStore.getState().setEdges([
        {
          id: 'e1',
          source: 'b1',
          target: 'c1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          type: 'cableEdge',
          data: { crossSection: 4, edgeDomain: 'DC_12V' }, // keine Länge
        },
      ]);
    });
    render(<BOMModal />);
    openBom();

    expect(await screen.findByText('Stückliste')).toBeInTheDocument();
    expect(screen.getByText(/Platzhalter — Länge im Leitungs-Inspektor eintragen/i)).toBeInTheDocument();
    expect(screen.getByText(/weder ein Längeneintrag noch eine Route vor/i)).toBeInTheDocument();
  });

  it('eine Route ohne Eintrag ist keine Annahme, sondern der Verlegeweg', async () => {
    routes.set('e1', { length: 30 * PX_PER_METER });
    act(() => {
      usePlannerStore.getState().setEdges([
        {
          id: 'e1',
          source: 'b1',
          target: 'c1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          type: 'cableEdge',
          data: { crossSection: 4, edgeDomain: 'DC_12V' }, // keine Länge
        },
      ]);
    });
    render(<BOMModal />);
    openBom();

    expect(await screen.findByText('Stückliste')).toBeInTheDocument();
    expect(screen.getByText('60,0 m Kabel mit 4 mm²')).toBeInTheDocument();
    expect(screen.queryByText(/Platzhalter/i)).not.toBeInTheDocument();
  });

  it('schließt den Dialog', async () => {
    render(<BOMModal />);
    openBom();
    expect(await screen.findByText('Stückliste')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Schließen'));
    expect(screen.queryByText('Stückliste')).not.toBeInTheDocument();
  });

  it('öffnet sich, wenn die Aktion vor dem Lazy-Import des Dialogs ausgelöst wurde', async () => {
    act(() => requestBomModalOpen());
    render(<BOMModal />);
    expect(await screen.findByText('Stückliste')).toBeInTheDocument();
  });

  it('hält den Stücklisteninhalt in einem begrenzten vertikalen Scrollbereich', async () => {
    render(<BOMModal />);
    openBom();

    expect(await screen.findByText('Stückliste')).toBeInTheDocument();
    const body = screen.getByTestId('bom-scroll-body');
    expect(body.className).toContain('min-h-0');
    expect(body.className).toContain('overflow-y-auto');
    expect(body.className).toContain('overflow-x-hidden');
  });
});

describe('BOMModal — Dokumentstatus und CSV-Freigabe', () => {
  beforeEach(() => {
    routes.clear();
    act(() => {
      usePlannerStore.setState({ viewMode: 'electric', planView: 'detail' });
      usePlannerStore.getState().setNodes([
        { id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
        { id: 'c1', type: 'consumer', position: { x: 400, y: 0 }, data: { label: 'Kühlbox' } },
      ]);
      // 22,10 m ohne Schutzorgan ⇒ kritischer Befund (Grenze 200 mm) ⇒ gesperrt.
      usePlannerStore.getState().setEdges([
        {
          id: 'e1',
          source: 'b1',
          target: 'c1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          type: 'cableEdge',
          data: { length: 22.1, crossSection: 4, edgeDomain: 'DC_12V' },
        },
      ]);
    });
  });

  it('sperrt den CSV-Export, solange ein kritischer Befund offen ist, und nennt ihn', async () => {
    render(<BOMModal />);
    openBom();
    const status = await screen.findByTestId('bom-release-status');
    expect(status).toHaveAttribute('data-status', 'gesperrt');
    expect(screen.getByTestId('bom-blockers')).toHaveTextContent(/Leitung Batterie → Kühlbox/);
    await openExportMenu();
    expect(screen.getByTestId('bom-export-csv')).toBeDisabled();
  });

  it('erlaubt den CSV-Export ohne kritischen Befund (Entwurf-Kennzeichnung bleibt sichtbar)', async () => {
    act(() => {
      usePlannerStore.getState().setEdges([]);
    });
    render(<BOMModal />);
    openBom();
    const status = await screen.findByTestId('bom-release-status');
    expect(status).not.toHaveAttribute('data-status', 'gesperrt');
    // Ein Plan mit nur Bauteilen, ohne Leitungen, gilt nicht als geprüft.
    expect(status).toHaveTextContent(/Dokumentstatus/);
    await openExportMenu();
    expect(screen.getByTestId('bom-export-csv')).not.toBeDisabled();
  });

  it('rendert eine kompakte einzeilige Fußleiste mit Druckbericht als einzigem Primär-CTA, Exportieren-Menü und Schließen als Ghost-Button links', async () => {
    act(() => {
      usePlannerStore.getState().setEdges([]);
    });
    render(<BOMModal />);
    openBom();
    const actions = await screen.findByTestId('bom-actions');
    expect(actions.className).toContain('flex-row');
    expect(actions.className).toContain('sm:justify-between');

    const closeBtn = screen.getByRole('button', { name: 'Schließen' });
    const exportTrigger = screen.getByTestId('bom-export-menu-trigger');
    const printBtn = screen.getByTestId('bom-print-report');

    // Schließen ist Ghost-Button (kein bg-primary), Druckbericht ist der einzige Primär-CTA (bg-primary)
    expect(closeBtn.className).not.toContain('bg-primary');
    expect(closeBtn.className).toContain('hover:bg-accent');
    expect(closeBtn.className).toContain('hidden');
    expect(closeBtn.className).toContain('sm:inline-flex');
    expect(printBtn.className).toContain('bg-primary');
    expect(exportTrigger.className).not.toContain('bg-primary');
    expect(exportTrigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(exportTrigger);
    expect(exportTrigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('bom-export-csv').className).not.toContain('bg-primary');
    expect(screen.getByTestId('bom-copy-markdown').className).not.toContain('bg-primary');
    expect(screen.getByTestId('bom-copy-json').className).not.toContain('bg-primary');

    // Einheitliche Zählerzeile ist im Dokumentstatus sichtbar
    expect(screen.getByTestId('bom-finding-counts')).toHaveTextContent('0 kritisch');
  });

  it('erlaubt Forum-Zusammenfassung kopieren (Markdown) und JSON kopieren auch bei kritischen Befunden, während CSV/PDF gesperrt bleiben', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    // Kante mit kritischem Befund (z. B. fehlende Sicherung bei hoher Stromlast)
    act(() => {
      usePlannerStore.setState({
        nodes: [
          {
            id: 'bat',
            type: 'battery',
            position: { x: 0, y: 0 },
            data: { label: 'Batterie', capacity: 200 },
          },
          {
            id: 'inv',
            type: 'inverter',
            position: { x: 200, y: 0 },
            data: { label: 'Wechselrichter', watts: 2000 },
          },
        ],
        edges: [
          {
            id: 'e-crit',
            source: 'bat',
            target: 'inv',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            data: { length: 2, crossSection: 1.5 },
          },
        ],
      });
    });

    render(<BOMModal />);
    openBom();

    expect(await screen.findByTestId('bom-print-report')).toBeDisabled();
    await openExportMenu();
    const copyMdBtn = screen.getByTestId('bom-copy-markdown');
    const copyJsonBtn = screen.getByTestId('bom-copy-json');
    expect(screen.getByTestId('bom-export-csv')).toBeDisabled();
    await waitFor(() => expect(copyMdBtn).not.toBeDisabled());
    expect(copyJsonBtn).not.toBeDisabled();

    fireEvent.click(copyMdBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const md = String(writeText.mock.calls[0]?.[0]);
    expect(md).toContain('### Camper-Elektrikplan (Entwurf)');
    expect(md).toContain('**Bauteile:**');

    await openExportMenu();
    fireEvent.click(screen.getByTestId('bom-copy-json'));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(String(writeText.mock.calls[1]?.[0])).toContain('```json');
  });

  it('rendert eine persistente role="status"-Region im Dialog, kündigt Kopier-Erfolge ohne Fokusverlust an und behält role="alert" für Fehler', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<BOMModal />);
    openBom();

    const status = await screen.findByTestId('bom-copy-status');
    expect(status).toHaveAttribute('role', 'status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveAttribute('aria-atomic', 'true');
    expect(status.textContent).toBe('');

    // Warten bis AccessibleDialog seinen initialen Fokus gesetzt hat
    await waitFor(() => expect(screen.getByRole('button', { name: 'Dialog schließen' })).toHaveFocus());

    const exportTrigger = await openExportMenu();
    const copyMdBtn = screen.getByTestId('bom-copy-markdown');
    await waitFor(() => expect(copyMdBtn).not.toBeDisabled());
    fireEvent.click(copyMdBtn);
    await waitFor(() =>
      expect(status.textContent).toBe('Forum-Zusammenfassung in die Zwischenablage kopiert.')
    );
    expect(document.activeElement).toBe(exportTrigger);

    // Wiederholtes Kopieren ändert den DOM-Text, damit Screenreader erneut vorlesen
    fireEvent.click(exportTrigger);
    fireEvent.click(screen.getByTestId('bom-copy-markdown'));
    await waitFor(() =>
      expect(status.textContent).toBe('Forum-Zusammenfassung in die Zwischenablage kopiert.\u00A0')
    );

    fireEvent.click(exportTrigger);
    fireEvent.click(screen.getByTestId('bom-copy-json'));
    await waitFor(() =>
      expect(status.textContent).toBe('Stückliste als JSON in die Zwischenablage kopiert.')
    );
    expect(document.activeElement).toBe(exportTrigger);

    // Fehlerfall nutzt weiterhin role="alert" und leert die Erfolgs-Statusregion
    writeText.mockRejectedValueOnce(new Error('denied'));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fireEvent.click(exportTrigger);
    fireEvent.click(screen.getByTestId('bom-copy-json'));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/Kopieren nicht möglich/));
    expect(status.textContent).toBe('');
    warnSpy.mockRestore();
  });

  it('zeigt im Karosseriemasse-Hinweis die aktive Systemspannung (24 V) statt festem 12 V', async () => {
    act(() => {
      usePlannerStore.setState({
        nodes: [
          {
            id: 'bat',
            type: 'battery',
            position: { x: 0, y: 0 },
            data: { label: '24V LiFePO4', capacity: 200, chemistry: 'LiFePO4', nominalVoltage: 25.6 },
          },
          {
            id: 'c1',
            type: 'consumer',
            position: { x: 200, y: 0 },
            data: { label: 'Kühlschrank', watts: 45, hours: 8 },
          },
          {
            id: 'gnd',
            type: 'ground',
            position: { x: 0, y: 100 },
            data: { label: 'Karosseriemasse' },
          },
        ],
        edges: [
          {
            id: 'e1',
            source: 'bat',
            target: 'c1',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            data: { length: 2, crossSection: 2.5, fuseSize: 10 },
          },
        ],
      });
    });

    render(<BOMModal />);
    openBom();

    expect(await screen.findByText(/einpolig gezeichneter 24-V-Verbraucher führt/)).toBeInTheDocument();
    expect(screen.queryByText(/12-V-Verbraucher/)).not.toBeInTheDocument();
  });

  it('deaktiviert Exportieren-Menü und Druckbericht auf leerem Plan ohne falsche Kritisch-Tooltips', async () => {
    act(() => {
      usePlannerStore.setState({ nodes: [], edges: [], waterNodes: [], waterEdges: [] });
    });

    render(<BOMModal />);
    openBom();

    const printBtn = await screen.findByTestId('bom-print-report');
    const exportTrigger = screen.getByTestId('bom-export-menu-trigger');
    expect(exportTrigger).toBeDisabled();
    expect(printBtn).toBeDisabled();
    expect(exportTrigger.getAttribute('title')).not.toMatch(/kritische Befunde/i);
    expect(printBtn.getAttribute('title')).not.toMatch(/kritische Befunde/i);
    expect(exportTrigger.getAttribute('title')).toMatch(/Keine Bauteile/i);
    expect(printBtn.getAttribute('title')).toMatch(/Keine Bauteile/i);

    fireEvent.click(exportTrigger);
    expect(screen.queryByTestId('bom-export-menu')).not.toBeInTheDocument();
  });

  it('deaktiviert bom-copy-markdown bis buildShareUrl abgeschlossen ist, zeigt Pending-Tooltip und kopiert danach inkl. Share-Link', async () => {
    let resolveShareUrl!: (url: string) => void;
    const buildSpy = vi.spyOn(sharePlanModule, 'buildShareUrl').mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveShareUrl = resolve;
        })
    );
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    try {
      render(<BOMModal />);
      openBom();

      await openExportMenu();
      const copyMdBtn = screen.getByTestId('bom-copy-markdown');
      expect(copyMdBtn).toBeDisabled();
      expect(copyMdBtn.getAttribute('title')).toMatch(/Nur-Lese-Link wird vorbereitet/i);

      await act(async () => {
        resolveShareUrl('https://12v-planer.de/planer/#plan=test-link&view=ro');
        await Promise.resolve();
      });

      await waitFor(() => expect(copyMdBtn).not.toBeDisabled());
      expect(copyMdBtn.getAttribute('title')).toMatch(/Markdown-Zusammenfassung/i);
      fireEvent.click(copyMdBtn);
      await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      expect(String(writeText.mock.calls[0]?.[0])).toContain(
        'https://12v-planer.de/planer/#plan=test-link&view=ro'
      );
    } finally {
      buildSpy.mockRestore();
    }
  });

  it('aktiviert bom-copy-markdown wieder ohne Link, wenn buildShareUrl bei zu großem Plan fehlschlägt', async () => {
    let rejectShareUrl!: (reason?: unknown) => void;
    const buildSpy = vi.spyOn(sharePlanModule, 'buildShareUrl').mockImplementation(
      () =>
        new Promise<string>((_resolve, reject) => {
          rejectShareUrl = reject;
        })
    );
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    try {
      render(<BOMModal />);
      openBom();

      await openExportMenu();
      const copyMdBtn = screen.getByTestId('bom-copy-markdown');
      expect(copyMdBtn).toBeDisabled();

      await act(async () => {
        rejectShareUrl(new Error('Plan zu groß'));
        await Promise.resolve();
      });

      await waitFor(() => expect(copyMdBtn).not.toBeDisabled());
      fireEvent.click(copyMdBtn);
      await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      expect(String(writeText.mock.calls[0]?.[0])).not.toContain('#plan=');
    } finally {
      buildSpy.mockRestore();
    }
  });

  it('zeigt hersteller-/modellgruppierte Komponenten und den Kabelplan mit Anschlüssen', async () => {
    act(() => {
      usePlannerStore.getState().setNodes([
        {
          id: 'b1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            label: 'Aufbaubatterie',
            manufacturer: 'Victron Energy',
            model: 'LiFePO4 12,8V 200Ah',
          },
        },
        {
          id: 'inv1',
          type: 'inverter',
          position: { x: 400, y: 0 },
          data: {
            label: 'Wechselrichter',
            manufacturer: 'Victron Energy',
            model: 'MultiPlus 12/1600',
          },
        },
      ]);
      usePlannerStore.getState().setEdges([
        {
          id: 'e1',
          source: 'b1',
          target: 'inv1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          type: 'cableEdge',
          data: { length: 2.5, crossSection: 16, edgeDomain: 'DC_12V', fuseSize: 100 },
        },
      ]);
    });

    render(<BOMModal />);
    openBom();

    expect(await screen.findByText('Victron Energy · LiFePO4 12,8V 200Ah')).toBeInTheDocument();
    expect(screen.getByText('Victron Energy · MultiPlus 12/1600')).toBeInTheDocument();

    const scheduleSection = screen.getByTestId('bom-cable-schedule');
    expect(scheduleSection).toHaveTextContent('-W01');
    expect(scheduleSection).toHaveTextContent('Rohrkabelschuh 16 mm² M8');
    expect(scheduleSection).toHaveTextContent('100 A');
    const scrollRegion = within(scheduleSection).getByRole('region', { name: 'Kabelplan und Anschlüsse' });
    expect(scrollRegion).toHaveAttribute('tabindex', '0');
  });

  it('hält die Längen-Methodik in einem aufklappbaren Hinweis im Scrollbereich und schließt das Exportieren-Menü per Escape ohne den Dialog zu schließen', async () => {
    render(<BOMModal />);
    openBom();

    expect(await screen.findByText('Elektrikplan')).toBeInTheDocument();
    const notesToggle = screen.getByTestId('bom-length-notes-toggle');
    expect(notesToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('bom-length-notes-content')).not.toBeInTheDocument();

    fireEvent.click(notesToggle);
    expect(notesToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('bom-length-notes-content')).toHaveTextContent(/100 px im Plan = 1 m/i);

    const exportTrigger = await openExportMenu();
    expect(screen.getByTestId('bom-export-menu')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('bom-export-menu')).not.toBeInTheDocument();
    expect(screen.getByText('Stückliste')).toBeInTheDocument();
    expect(document.activeElement).toBe(exportTrigger);
  });

  it('zeigt im Wasserplan nur Wasserbauteile, blockiert CSV/PDF nicht durch Elektrikbefunde und kopiert Wasser-Markdown', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    act(() => {
      usePlannerStore.setState({
        viewMode: 'water',
        nodes: [
          {
            id: 'bat',
            type: 'battery',
            position: { x: 0, y: 0 },
            data: { label: 'Batterie', capacity: 200 },
          },
          {
            id: 'inv',
            type: 'inverter',
            position: { x: 200, y: 0 },
            data: { label: 'Wechselrichter', watts: 2000 },
          },
        ],
        edges: [
          {
            id: 'e-crit',
            source: 'bat',
            target: 'inv',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            data: { length: 2, crossSection: 1.5 },
          },
        ],
        waterNodes: [
          {
            id: 'tank-1',
            type: 'freshWaterTank',
            position: { x: 0, y: 0 },
            data: { label: 'Frischwassertank' },
          },
          {
            id: 'pump-1',
            type: 'waterPump',
            position: { x: 200, y: 0 },
            data: { label: 'Druckwasserpumpe' },
          },
        ],
        waterEdges: [
          {
            id: 'we-1',
            source: 'tank-1',
            target: 'pump-1',
            data: { pipeType: 'fresh', length: 3 },
          },
        ],
      });
    });

    render(<BOMModal />);
    openBom();

    expect(await screen.findByText('Wasserplan')).toBeInTheDocument();
    const status = screen.getByTestId('bom-release-status');
    expect(status).toHaveAttribute('data-status', 'entwurf');
    expect(status).toHaveTextContent('Live-Plausibilitätsprüfung aktiv');
    expect(status).not.toHaveTextContent('nicht fachlich geprüft');
    expect(screen.queryByTestId('bom-blockers')).not.toBeInTheDocument();
    expect(screen.getByTestId('bom-print-report')).not.toBeDisabled();

    // Keine elektrischen Bauteile im Wasserplan
    expect(screen.queryByText('Wechselrichter')).not.toBeInTheDocument();
    expect(screen.getByText(/Frischwassertank/)).toBeInTheDocument();

    await openExportMenu();
    expect(screen.getByTestId('bom-export-csv')).not.toBeDisabled();
    const copyMdBtn = screen.getByTestId('bom-copy-markdown');
    await waitFor(() => expect(copyMdBtn).not.toBeDisabled());
    fireEvent.click(copyMdBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const md = String(writeText.mock.calls[0]?.[0]);
    expect(md).toContain('### Camper-Wasserplan');
    expect(md).toContain('Live-Plausibilitätsprüfung aktiv');
    expect(md).not.toContain('nicht fachlich geprüft');
    expect(md).not.toContain('### Camper-Elektrikplan');
    expect(md).not.toContain('Systemspannung:');

    act(() => {
      usePlannerStore.setState({ viewMode: 'electric', waterNodes: [], waterEdges: [] });
    });
  });

  it('zeigt kritische Wasser-Befunde im BOMModal und übergibt waterWarnings an buildPrintReportHtml', async () => {
    const buildHtmlSpy = vi.spyOn(printReportModule, 'buildPrintReportHtml');
    const openWindowSpy = vi.spyOn(printReportModule, 'openPrintReportWindow').mockReturnValue({
      close: vi.fn(),
    } as unknown as Window);
    const openReportSpy = vi.spyOn(printReportModule, 'openPrintReport').mockReturnValue(true);

    act(() => {
      usePlannerStore.setState({
        viewMode: 'water',
        nodes: [],
        edges: [],
        waterNodes: [
          {
            id: 'pump-1',
            type: 'pump',
            position: { x: 0, y: 0 },
            data: { label: 'Druckpumpe', cutoffPressureBar: 3.5 },
          },
          {
            id: 'boiler-1',
            type: 'boiler',
            position: { x: 200, y: 0 },
            data: { label: 'Boiler 10 L', maxPressureBar: 2.8 },
          },
        ],
        waterEdges: [
          {
            id: 'we-1',
            source: 'pump-1',
            target: 'boiler-1',
            data: { pipeType: 'fresh', innerDiameterMm: 12, length: 2 },
          },
        ],
      });
    });

    try {
      render(<BOMModal />);
      openBom();

      const status = await screen.findByTestId('bom-release-status');
      expect(status).toHaveAttribute('data-status', 'entwurf');
      expect(status).toHaveTextContent('1 kritischer Befund im Wasserplan');

      const blockers = screen.getByTestId('bom-blockers');
      expect(blockers).toHaveTextContent('Abschaltdruck');
      expect(blockers).not.toHaveTextContent('WATER-BOILER-OVERPRESSURE');

      const printBtn = screen.getByTestId('bom-print-report');
      expect(printBtn).not.toBeDisabled();
      fireEvent.click(printBtn);

      await waitFor(() => expect(buildHtmlSpy).toHaveBeenCalledTimes(1));
      const reportArg = buildHtmlSpy.mock.calls[0]?.[0];
      expect(reportArg?.planViewMode).toBe('water');
      expect(reportArg?.waterWarnings?.some((w) => w.severity === 'critical')).toBe(true);
    } finally {
      buildHtmlSpy.mockRestore();
      openWindowSpy.mockRestore();
      openReportSpy.mockRestore();
      act(() => {
        usePlannerStore.setState({ viewMode: 'electric', waterNodes: [], waterEdges: [] });
      });
    }
  });

  it('listet Leerrohre nur unter Leerrohre und nicht zusätzlich unter Bauteile', async () => {
    act(() => {
      usePlannerStore.setState({
        viewMode: 'electric',
        nodes: [
          { id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
          { id: 'c1', type: 'consumer', position: { x: 200, y: 0 }, data: { label: 'Kühlbox' } },
          {
            id: 'k1',
            type: 'conduit',
            position: { x: 100, y: 0 },
            data: { label: 'Hauptkanal', conduitType: 'EN 20', assignedEdges: ['e1'] },
          },
          {
            id: 'k2',
            type: 'conduit',
            position: { x: 150, y: 0 },
            data: { label: 'Reserve', conduitType: 'EN 32', assignedEdges: [] },
          },
        ],
        edges: [
          {
            id: 'e1',
            source: 'b1',
            target: 'c1',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            type: 'cableEdge',
            data: { length: 3.5, crossSection: 4, edgeDomain: 'DC_12V' },
          },
        ],
        waterNodes: [],
        waterEdges: [],
      });
    });

    render(<BOMModal />);
    openBom();

    expect(await screen.findByText('Stückliste')).toBeInTheDocument();
    const componentsSection = screen.getByRole('heading', { name: 'Bauteile' }).closest('section');
    expect(componentsSection).not.toBeNull();
    expect(within(componentsSection!).queryByText(/Leerrohr/)).not.toBeInTheDocument();

    const conduitsSection = screen.getByTestId('bom-conduits');
    expect(within(conduitsSection).getByText('Leerrohr (EN 20)')).toBeInTheDocument();
    expect(within(conduitsSection).getByText(/ca\. 3,5 m/)).toBeInTheDocument();
    expect(within(conduitsSection).getByText('Leerrohr (EN 32)')).toBeInTheDocument();
  });

  it('zeigt bei einem reinen Leerrohr-Plan die Leerrohre-Sektion statt des Leer-Hinweises', async () => {
    act(() => {
      usePlannerStore.setState({
        viewMode: 'electric',
        nodes: [
          {
            id: 'k1',
            type: 'conduit',
            position: { x: 0, y: 0 },
            data: { label: 'Hauptkanal', conduitType: 'EN 20', assignedEdges: [] },
          },
        ],
        edges: [],
        waterNodes: [],
        waterEdges: [],
      });
    });

    render(<BOMModal />);
    openBom();

    expect(await screen.findByText('Stückliste')).toBeInTheDocument();
    expect(screen.queryByText('Dein Plan ist noch leer.')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Bauteile' })).not.toBeInTheDocument();

    const conduitsSection = screen.getByTestId('bom-conduits');
    expect(within(conduitsSection).getByText('Leerrohr (EN 20)')).toBeInTheDocument();
    expect(within(conduitsSection).getByText('1 ×')).toBeInTheDocument();
  });

  it('deaktiviert den Druckbericht in der Stromkreise-Ansicht (Elektrik) mit klarem Hinweis auf Detailplan oder Einlinien', async () => {
    act(() => {
      usePlannerStore.setState({ viewMode: 'electric', planView: 'circuits', edges: [] });
    });

    render(<BOMModal />);
    openBom();

    const printBtn = await screen.findByTestId('bom-print-report');
    expect(printBtn).toBeDisabled();
    expect(printBtn.getAttribute('title')).toMatch(/Detailplan oder Einlinien/i);
  });

  it('lässt den Druckbericht im Wasserplan auch dann aktiv, wenn planView auf circuits steht', async () => {
    act(() => {
      usePlannerStore.setState({
        viewMode: 'water',
        planView: 'circuits',
        waterNodes: [
          {
            id: 'tank-1',
            type: 'freshWaterTank',
            position: { x: 0, y: 0 },
            data: { label: 'Frischwassertank' },
          },
        ],
        waterEdges: [],
      });
    });

    try {
      render(<BOMModal />);
      openBom();

      const printBtn = await screen.findByTestId('bom-print-report');
      expect(printBtn).not.toBeDisabled();
      expect(printBtn.getAttribute('title')).toMatch(/Druckbericht mit Schaltplan/i);
    } finally {
      act(() => {
        usePlannerStore.setState({
          viewMode: 'electric',
          planView: 'detail',
          waterNodes: [],
          waterEdges: [],
        });
      });
    }
  });

  it('öffnet kein Druckfenster und zeigt einen Fehler, wenn während offenem Dialog in die Stromkreise-Ansicht gewechselt wird', async () => {
    const windowSpy = vi.spyOn(printReportModule, 'openPrintReportWindow');
    act(() => {
      usePlannerStore.setState({ viewMode: 'electric', planView: 'detail', edges: [] });
    });

    try {
      render(<BOMModal />);
      openBom();

      const printBtn = await screen.findByTestId('bom-print-report');
      expect(printBtn).not.toBeDisabled();

      act(() => {
        usePlannerStore.setState({ planView: 'circuits' });
      });

      fireEvent.click(printBtn);

      const errorBox = await screen.findByTestId('bom-report-error');
      expect(errorBox).toHaveTextContent(/Detailplan oder Einlinien/i);
      expect(windowSpy).not.toHaveBeenCalled();
    } finally {
      windowSpy.mockRestore();
      act(() => {
        usePlannerStore.setState({ viewMode: 'electric', planView: 'detail' });
      });
    }
  });

  it('übergibt den aktiven Projekttitel aus useProjectLibraryStore (getrimmt) an buildPrintReportHtml', async () => {
    const buildHtmlSpy = vi.spyOn(printReportModule, 'buildPrintReportHtml');
    const openWindowSpy = vi.spyOn(printReportModule, 'openPrintReportWindow').mockReturnValue({
      close: vi.fn(),
    } as unknown as Window);
    const openReportSpy = vi.spyOn(printReportModule, 'openPrintReport').mockReturnValue(true);

    act(() => {
      usePlannerStore.setState({ viewMode: 'electric', planView: 'detail', edges: [] });
      useProjectLibraryStore.setState({
        activeProjectId: 'proj-1',
        projects: [
          {
            id: 'proj-1',
            title: '  Sprinter L3H2 Autark  ',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
            nodeCount: 2,
            edgeCount: 0,
          },
        ],
      });
    });

    try {
      render(<BOMModal />);
      openBom();

      const printBtn = await screen.findByTestId('bom-print-report');
      fireEvent.click(printBtn);

      await waitFor(() => expect(buildHtmlSpy).toHaveBeenCalledTimes(1));
      expect(buildHtmlSpy.mock.calls[0]?.[0]?.projectName).toBe('Sprinter L3H2 Autark');
    } finally {
      buildHtmlSpy.mockRestore();
      openWindowSpy.mockRestore();
      openReportSpy.mockRestore();
      act(() => {
        useProjectLibraryStore.setState({ activeProjectId: null, projects: [] });
      });
    }
  });

  it('fällt bei fehlendem oder leerem Projekttitel auf 12V-Planer zurück', async () => {
    const buildHtmlSpy = vi.spyOn(printReportModule, 'buildPrintReportHtml');
    const openWindowSpy = vi.spyOn(printReportModule, 'openPrintReportWindow').mockReturnValue({
      close: vi.fn(),
    } as unknown as Window);
    const openReportSpy = vi.spyOn(printReportModule, 'openPrintReport').mockReturnValue(true);

    act(() => {
      usePlannerStore.setState({ viewMode: 'electric', planView: 'detail', edges: [] });
      useProjectLibraryStore.setState({ activeProjectId: null, projects: [] });
    });

    try {
      render(<BOMModal />);
      openBom();

      const printBtn = await screen.findByTestId('bom-print-report');
      fireEvent.click(printBtn);

      await waitFor(() => expect(buildHtmlSpy).toHaveBeenCalledTimes(1));
      expect(buildHtmlSpy.mock.calls[0]?.[0]?.projectName).toBe('12V-Planer');

      // Whitespace-only Titel fällt ebenfalls auf '12V-Planer' zurück
      act(() => {
        useProjectLibraryStore.setState({
          activeProjectId: 'proj-empty',
          projects: [
            {
              id: 'proj-empty',
              title: '   ',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
              nodeCount: 2,
              edgeCount: 0,
            },
          ],
        });
      });

      fireEvent.click(printBtn);
      await waitFor(() => expect(buildHtmlSpy).toHaveBeenCalledTimes(2));
      expect(buildHtmlSpy.mock.calls[1]?.[0]?.projectName).toBe('12V-Planer');
    } finally {
      buildHtmlSpy.mockRestore();
      openWindowSpy.mockRestore();
      openReportSpy.mockRestore();
      act(() => {
        useProjectLibraryStore.setState({ activeProjectId: null, projects: [] });
      });
    }
  });
});

describe('BOMModal — Exportieren-Menü Tastaturfokus', () => {
  beforeEach(() => {
    routes.clear();
    act(() => {
      usePlannerStore.setState({
        viewMode: 'electric',
        planView: 'detail',
        nodes: [
          { id: 'b1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie' } },
          { id: 'c1', type: 'consumer', position: { x: 400, y: 0 }, data: { label: 'Kühlbox' } },
        ],
        edges: [],
        waterNodes: [],
        waterEdges: [],
      });
    });
  });

  it('setzt den Fokus beim Öffnen per Klick auf den ersten aktiven Eintrag und vergibt tabIndex=-1', async () => {
    const shareSpy = vi
      .spyOn(sharePlanModule, 'buildShareUrl')
      .mockResolvedValue('https://12v-planer.de/planer/#ok');
    try {
      render(<BOMModal />);
      openBom();

      const trigger = await screen.findByTestId('bom-export-menu-trigger');
      await waitFor(() => expect(shareSpy).toHaveBeenCalled());

      fireEvent.click(trigger);

      const csvItem = screen.getByTestId('bom-export-csv');
      const mdItem = screen.getByTestId('bom-copy-markdown');
      const jsonItem = screen.getByTestId('bom-copy-json');

      expect(csvItem).toHaveAttribute('tabindex', '-1');
      expect(mdItem).toHaveAttribute('tabindex', '-1');
      expect(jsonItem).toHaveAttribute('tabindex', '-1');
      expect(document.activeElement).toBe(csvItem);
    } finally {
      shareSpy.mockRestore();
    }
  });

  it('öffnet das Menü per ArrowDown auf dem ersten und per ArrowUp auf dem letzten aktiven Eintrag', async () => {
    const shareSpy = vi
      .spyOn(sharePlanModule, 'buildShareUrl')
      .mockResolvedValue('https://12v-planer.de/planer/#ok');
    try {
      render(<BOMModal />);
      openBom();

      const trigger = await screen.findByTestId('bom-export-menu-trigger');
      await waitFor(() => expect(shareSpy).toHaveBeenCalled());

      trigger.focus();
      fireEvent.keyDown(trigger, { key: 'ArrowDown' });
      expect(screen.getByTestId('bom-export-menu')).toBeInTheDocument();
      expect(document.activeElement).toBe(screen.getByTestId('bom-export-csv'));

      fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' });
      expect(screen.queryByTestId('bom-export-menu')).not.toBeInTheDocument();
      expect(screen.getByText('Stückliste')).toBeInTheDocument();
      expect(document.activeElement).toBe(trigger);

      fireEvent.keyDown(trigger, { key: 'ArrowUp' });
      expect(screen.getByTestId('bom-export-menu')).toBeInTheDocument();
      expect(document.activeElement).toBe(screen.getByTestId('bom-copy-json'));
    } finally {
      shareSpy.mockRestore();
    }
  });

  it('navigiert im Menü mit ArrowDown, ArrowUp, Home, End und schließt bei Tab ohne Fokus-Rücksprung', async () => {
    const shareSpy = vi
      .spyOn(sharePlanModule, 'buildShareUrl')
      .mockResolvedValue('https://12v-planer.de/planer/#ok');
    try {
      render(<BOMModal />);
      openBom();

      const trigger = await screen.findByTestId('bom-export-menu-trigger');
      await waitFor(() => expect(shareSpy).toHaveBeenCalled());

      fireEvent.keyDown(trigger, { key: 'ArrowDown' });
      const csvItem = screen.getByTestId('bom-export-csv');
      const mdItem = screen.getByTestId('bom-copy-markdown');
      const jsonItem = screen.getByTestId('bom-copy-json');

      expect(document.activeElement).toBe(csvItem);

      fireEvent.keyDown(csvItem, { key: 'ArrowDown' });
      expect(document.activeElement).toBe(mdItem);

      fireEvent.keyDown(mdItem, { key: 'End' });
      expect(document.activeElement).toBe(jsonItem);

      fireEvent.keyDown(jsonItem, { key: 'ArrowDown' });
      expect(document.activeElement).toBe(csvItem);

      fireEvent.keyDown(csvItem, { key: 'ArrowUp' });
      expect(document.activeElement).toBe(jsonItem);

      fireEvent.keyDown(jsonItem, { key: 'Home' });
      expect(document.activeElement).toBe(csvItem);

      fireEvent.keyDown(csvItem, { key: 'Tab' });
      expect(screen.queryByTestId('bom-export-menu')).not.toBeInTheDocument();
      expect(screen.getByText('Stückliste')).toBeInTheDocument();
      expect(document.activeElement).not.toBe(trigger);
    } finally {
      shareSpy.mockRestore();
    }
  });

  it('überspringt deaktivierte Einträge (CSV gesperrt / Share-Link lädt) beim Fokussieren und schließt per Außenklick', async () => {
    let resolveShare!: (url: string) => void;
    const shareSpy = vi.spyOn(sharePlanModule, 'buildShareUrl').mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveShare = resolve;
        })
    );

    // Kritischer Befund sperrt CSV-Export; ausstehender Share-Link sperrt Forum-Markdown.
    act(() => {
      usePlannerStore.setState({
        viewMode: 'electric',
        planView: 'detail',
        nodes: [
          {
            id: 'bat',
            type: 'battery',
            position: { x: 0, y: 0 },
            data: { label: 'Batterie', capacity: 200 },
          },
          {
            id: 'inv',
            type: 'inverter',
            position: { x: 200, y: 0 },
            data: { label: 'Wechselrichter', watts: 2000 },
          },
        ],
        edges: [
          {
            id: 'e-crit',
            source: 'bat',
            target: 'inv',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            data: { length: 2, crossSection: 1.5 },
          },
        ],
      });
    });

    try {
      render(<BOMModal />);
      openBom();

      const trigger = await screen.findByTestId('bom-export-menu-trigger');
      fireEvent.keyDown(trigger, { key: 'ArrowDown' });

      expect(screen.getByTestId('bom-export-csv')).toBeDisabled();
      expect(screen.getByTestId('bom-copy-markdown')).toBeDisabled();
      expect(document.activeElement).toBe(screen.getByTestId('bom-copy-json'));

      // Außenklick (pointerdown) schließt das Menü ohne den Dialog zu schließen.
      fireEvent.pointerDown(screen.getByText('Stückliste'));
      expect(screen.queryByTestId('bom-export-menu')).not.toBeInTheDocument();
      expect(screen.getByText('Stückliste')).toBeInTheDocument();

      // Sobald der Share-Link bereit ist, wird Forum-Markdown aktiv und beim Öffnen zuerst fokussiert.
      await act(async () => {
        resolveShare('https://12v-planer.de/planer/#ready');
        await Promise.resolve();
      });

      fireEvent.click(trigger);
      expect(screen.getByTestId('bom-export-csv')).toBeDisabled();
      expect(screen.getByTestId('bom-copy-markdown')).not.toBeDisabled();
      expect(document.activeElement).toBe(screen.getByTestId('bom-copy-markdown'));
    } finally {
      shareSpy.mockRestore();
    }
  });
});

describe('BOMModal — Sichtbare Kopierbestätigung und Prüfungs-CTA', () => {
  beforeEach(() => {
    routes.clear();
    act(() => {
      usePlannerStore.setState({
        viewMode: 'electric',
        planView: 'detail',
        nodes: [
          {
            id: 'bat',
            type: 'battery',
            position: { x: 0, y: 0 },
            data: { label: 'Batterie', capacity: 200 },
          },
          {
            id: 'inv',
            type: 'inverter',
            position: { x: 200, y: 0 },
            data: { label: 'Wechselrichter', watts: 2000 },
          },
        ],
        edges: [
          {
            id: 'e-crit',
            source: 'bat',
            target: 'inv',
            sourceHandle: 'plus',
            targetHandle: 'plus',
            data: { length: 2, crossSection: 1.5 },
          },
        ],
      });
    });
  });

  it('zeigt nach dem Kopieren eine sichtbare Bestätigungspille in bom-copy-status und blendet sie nach 2500 ms wieder auf sr-only aus', async () => {
    const shareSpy = vi
      .spyOn(sharePlanModule, 'buildShareUrl')
      .mockResolvedValue('https://12v-planer.de/planer/#ready');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    vi.useFakeTimers();
    try {
      render(<BOMModal />);
      openBom();

      await act(async () => {
        await Promise.resolve();
      });

      const status = screen.getByTestId('bom-copy-status');
      expect(status).toHaveClass('sr-only');
      expect(status.querySelector('svg')).toBeNull();

      // Forum-Zusammenfassung kopieren -> sichtbare Pille mit Check-Icon
      const exportTrigger = screen.getByTestId('bom-export-menu-trigger');
      fireEvent.click(exportTrigger);
      fireEvent.click(screen.getByTestId('bom-copy-markdown'));
      await act(async () => {
        await Promise.resolve();
      });

      expect(status).not.toHaveClass('sr-only');
      expect(status).toHaveTextContent('Forum-Zusammenfassung in die Zwischenablage kopiert.');
      expect(status.querySelector('svg')).not.toBeNull();

      // Wechsel auf JSON vor Ablauf der 2500 ms setzt Timer zurück und aktualisiert den Text
      act(() => {
        vi.advanceTimersByTime(1500);
      });
      expect(status).not.toHaveClass('sr-only');

      fireEvent.click(exportTrigger);
      fireEvent.click(screen.getByTestId('bom-copy-json'));
      await act(async () => {
        await Promise.resolve();
      });

      expect(status).not.toHaveClass('sr-only');
      expect(status).toHaveTextContent('Stückliste als JSON in die Zwischenablage kopiert.');

      // 1500 ms nach dem zweiten Klick noch sichtbar (alter Timer wurde gelöscht)
      act(() => {
        vi.advanceTimersByTime(1500);
      });
      expect(status).not.toHaveClass('sr-only');

      // Nach Ablauf der vollen 2500 ms kehrt bom-copy-status zu sr-only zurück
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(status).toHaveClass('sr-only');
      expect(status.querySelector('svg')).toBeNull();
    } finally {
      vi.useRealTimers();
      shareSpy.mockRestore();
    }
  });

  it('zeigt „Prüfung öffnen“ nur im gesperrten Zustand, schließt den Dialog und sendet open-warning-center', async () => {
    const openWarningsSpy = vi.fn();
    window.addEventListener('open-warning-center', openWarningsSpy);

    try {
      render(<BOMModal />);
      openBom();

      const status = await screen.findByTestId('bom-release-status');
      expect(status).toHaveAttribute('data-status', 'gesperrt');

      const openWarningsBtn = within(status).getByTestId('bom-open-warnings');
      expect(openWarningsBtn).toHaveTextContent('Prüfung öffnen');
      expect(openWarningsBtn.className).toContain('min-h-11');

      fireEvent.click(openWarningsBtn);
      expect(screen.queryByText('Stückliste')).not.toBeInTheDocument();
      expect(openWarningsSpy).toHaveBeenCalledTimes(1);

      // Ohne kritischen Befund (nicht gesperrt) wird der Button nicht gerendert
      act(() => {
        usePlannerStore.getState().setEdges([]);
      });
      openBom();

      const unblockedStatus = await screen.findByTestId('bom-release-status');
      expect(unblockedStatus).not.toHaveAttribute('data-status', 'gesperrt');
      expect(screen.queryByTestId('bom-open-warnings')).not.toBeInTheDocument();
    } finally {
      window.removeEventListener('open-warning-center', openWarningsSpy);
    }
  });

  it('hält Fokus auf bom-print-report während reportBusy, blockiert Doppelklicks und kündigt Start sowie Abschluss über bom-copy-status an', async () => {
    let resolveCapture:
      | ((value: {
          dataUrl: string;
          width: number;
          height: number;
          viewMode: 'electric' | 'water';
          identity: string;
        }) => void)
      | null = null;
    const captureSpy = vi.spyOn(exportPlanImageModule, 'capturePlanImage').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCapture = resolve;
        })
    );
    const openWindowSpy = vi.spyOn(printReportModule, 'openPrintReportWindow').mockReturnValue({
      close: vi.fn(),
    } as unknown as Window);
    const openReportSpy = vi.spyOn(printReportModule, 'openPrintReport').mockReturnValue(true);

    act(() => {
      usePlannerStore.getState().setEdges([]);
    });

    try {
      render(<BOMModal />);
      openBom();

      const printBtn = await screen.findByTestId('bom-print-report');
      // Warten bis AccessibleDialog seinen initialen Fokus gesetzt hat
      await waitFor(() => expect(screen.getByRole('button', { name: 'Dialog schließen' })).toHaveFocus());
      const status = screen.getByTestId('bom-copy-status');
      expect(printBtn).not.toBeDisabled();
      expect(printBtn).not.toHaveAttribute('aria-disabled');
      expect(printBtn).not.toHaveAttribute('aria-busy');

      printBtn.focus();
      expect(document.activeElement).toBe(printBtn);
      fireEvent.click(printBtn);

      expect(openWindowSpy).toHaveBeenCalledTimes(1);
      expect(printBtn).not.toBeDisabled();
      expect(printBtn).toHaveAttribute('aria-disabled', 'true');
      expect(printBtn).toHaveAttribute('aria-busy', 'true');
      expect(document.activeElement).toBe(printBtn);
      expect(status).toHaveClass('sr-only');
      expect(status).toHaveTextContent('Schaltplan wird für den Druckbericht aufgenommen…');

      // Doppelte Aktivierung während der laufenden Aufnahme öffnet kein zweites Fenster
      fireEvent.click(printBtn);
      expect(openWindowSpy).toHaveBeenCalledTimes(1);

      await waitFor(() => expect(captureSpy).toHaveBeenCalledTimes(1));

      const identity = planCaptureIdentity(usePlannerStore.getState());
      await act(async () => {
        resolveCapture?.({
          dataUrl: 'data:image/png;base64,AAAA',
          width: 800,
          height: 600,
          viewMode: 'electric',
          identity,
        });
        await Promise.resolve();
      });

      await waitFor(() => expect(openReportSpy).toHaveBeenCalledTimes(1));
      expect(printBtn).not.toBeDisabled();
      expect(printBtn).not.toHaveAttribute('aria-disabled');
      expect(printBtn).not.toHaveAttribute('aria-busy');
      expect(document.activeElement).toBe(printBtn);
      expect(status).toHaveClass('sr-only');
      expect(status).toHaveTextContent('Druckbericht im neuen Fenster geöffnet.');

      // Fehler-Alert leert den vorherigen Export-Status
      openWindowSpy.mockReturnValueOnce(null);
      fireEvent.click(printBtn);
      expect(await screen.findByTestId('bom-report-error')).toBeInTheDocument();
      expect(status.textContent).toBe('');

      // Erneutes Öffnen des Dialogs startet mit leerem Status
      openBom();
      expect(screen.getByTestId('bom-copy-status').textContent).toBe('');
    } finally {
      captureSpy.mockRestore();
      openWindowSpy.mockRestore();
      openReportSpy.mockRestore();
    }
  });

  it('kündigt den CSV-Download über bom-copy-status an, erhält Fokus auf bom-export-menu-trigger und leert Export-Status bei Kopieraktion', async () => {
    const downloadSpy = vi.spyOn(fileIOModule, 'downloadTextFile').mockImplementation(() => undefined);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    act(() => {
      usePlannerStore.getState().setEdges([]);
    });

    try {
      render(<BOMModal />);
      openBom();

      const status = await screen.findByTestId('bom-copy-status');
      const exportTrigger = await openExportMenu();
      fireEvent.click(screen.getByTestId('bom-export-csv'));

      expect(downloadSpy).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(exportTrigger);
      expect(status).toHaveClass('sr-only');
      expect(status).toHaveTextContent('Stückliste als CSV-Datei heruntergeladen.');

      // Nachfolgende Kopieraktion ersetzt den Export-Status durch die sichtbare Bestätigungspille
      fireEvent.click(exportTrigger);
      fireEvent.click(screen.getByTestId('bom-copy-json'));
      await waitFor(() =>
        expect(status).toHaveTextContent('Stückliste als JSON in die Zwischenablage kopiert.')
      );
      expect(status).not.toHaveClass('sr-only');
    } finally {
      downloadSpy.mockRestore();
    }
  });
});
