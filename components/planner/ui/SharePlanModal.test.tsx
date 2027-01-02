import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveShareBaseUrl, SharePlanModal } from './SharePlanModal';
import { requestShareModalOpen } from '../utils/modalEvents';
import { usePlannerStore } from '../../../store/usePlannerStore';
import * as sharePlan from '../../../store/sharePlan';
import { siteUrl } from '@/lib/site';

const exportPlanImageMock = vi.hoisted(() =>
  vi.fn<
    (format?: 'png' | 'svg' | 'pinterest') => Promise<{ type: 'success' | 'error' | 'info'; message: string }>
  >()
);

vi.mock('../utils/exportPlanImage', () => ({
  exportPlanImage: (format?: 'png' | 'svg' | 'pinterest') => exportPlanImageMock(format),
}));

describe('SharePlanModal', () => {
  beforeEach(() => {
    exportPlanImageMock.mockReset();
    usePlannerStore.setState({
      readOnlyShare: false,
      readOnlySharePlan: null,
      readOnlyShareBackup: null,
      viewMode: 'electric',
      planView: 'detail',
      season: 'summer',
      nodes: [
        {
          id: 'bat-1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Aufbaubatterie', capacity: 200 },
        },
        {
          id: 'c-1',
          type: 'consumer',
          position: { x: 240, y: 0 },
          data: { label: 'Kühlbox', watts: 45, hours: 8 },
        },
      ],
      edges: [
        {
          id: 'e-1',
          source: 'bat-1',
          target: 'c-1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'DC_12V', crossSection: 4, length: 2.5, fuseSize: 15, fuseType: 'ato' },
        },
      ],
      waterNodes: [],
      waterEdges: [],
    });
  });

  it('startet im Nur-Lese-Modus (&view=ro), wechselt auf Bearbeitbaren Link und kopiert URL sowie Forum-Markdown', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<SharePlanModal />);
    act(() => {
      requestShareModalOpen();
    });

    const urlInput = (await screen.findByTestId('share-url-input')) as HTMLInputElement;
    await waitFor(() => expect(urlInput.value).toContain('#plan='));
    expect(urlInput.value).toContain('&view=ro');
    expect(screen.getByTestId('share-mode-ro')).toHaveAttribute('aria-checked', 'true');

    const copyStatus = screen.getByTestId('share-copy-status');
    expect(copyStatus).toHaveAttribute('role', 'status');
    expect(copyStatus).toHaveAttribute('aria-live', 'polite');
    expect(copyStatus).toHaveAttribute('aria-atomic', 'true');
    expect(copyStatus.textContent).toBe('');

    // Warten bis AccessibleDialog seinen initialen Fokus gesetzt hat
    await waitFor(() => expect(screen.getByRole('button', { name: 'Dialog schließen' })).toHaveFocus());

    // Link kopieren (Nur-Lese)
    const copyUrlBtn = screen.getByTestId('share-copy-url');
    copyUrlBtn.focus();
    fireEvent.click(copyUrlBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain('&view=ro');
    expect(copyStatus.textContent).toBe('Freigabe-Link in die Zwischenablage kopiert.');
    expect(document.activeElement).toBe(copyUrlBtn);

    // Wechsel auf bearbeitbaren Link
    fireEvent.click(screen.getByTestId('share-mode-edit'));
    expect(screen.getByTestId('share-mode-edit')).toHaveAttribute('aria-checked', 'true');
    expect(urlInput.value).toContain('#plan=');
    expect(urlInput.value).not.toContain('view=ro');

    // Forum-Zusammenfassung (Markdown) enthält immer den schreibgeschützten Link
    const preview = screen.getByTestId('share-markdown-preview');
    expect(preview.textContent).toContain('### Camper-Elektrikplan');
    expect(preview.textContent).toContain('&view=ro');

    const copyMarkdownBtn = screen.getByTestId('share-copy-markdown');
    const shareActions = screen.getByTestId('share-actions');
    expect(shareActions).toContainElement(copyMarkdownBtn);
    expect(shareActions).toContainElement(screen.getByRole('button', { name: 'Schließen' }));
    copyMarkdownBtn.focus();
    fireEvent.click(copyMarkdownBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(String(writeText.mock.calls[1]?.[0])).toContain('**Bauteile:**');
    expect(String(writeText.mock.calls[1]?.[0])).toContain('&view=ro');
    expect(copyStatus.textContent).toBe('Forum-Zusammenfassung in die Zwischenablage kopiert.');
    expect(document.activeElement).toBe(copyMarkdownBtn);
  });

  it('wertet im Wasserplan Warnungen und Forum-Markdown mit viewMode water aus', async () => {
    usePlannerStore.setState({
      viewMode: 'water',
      waterWarning: null,
      nodes: [
        {
          id: 'bat-1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Aufbaubatterie', capacity: 200 },
        },
        {
          id: 'inv-1',
          type: 'inverter',
          position: { x: 240, y: 0 },
          data: { label: 'Wechselrichter', watts: 2000 },
        },
      ],
      edges: [
        {
          id: 'e-crit',
          source: 'bat-1',
          target: 'inv-1',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'DC_12V', crossSection: 1.5, length: 2 },
        },
      ],
      waterNodes: [
        {
          id: 'tank-1',
          type: 'freshWaterTank',
          position: { x: 0, y: 0 },
          data: { label: 'Frischwassertank', capacityLiters: 100 },
        },
      ],
      waterEdges: [],
    });

    render(<SharePlanModal />);
    act(() => {
      requestShareModalOpen();
    });

    const preview = await screen.findByTestId('share-markdown-preview');
    expect(preview.textContent).toContain('### Camper-Wasserplan');
    expect(preview.textContent).not.toContain('### Camper-Wasserplan (Entwurf)');
    expect(preview.textContent).toContain('Live-Plausibilitätsprüfung aktiv');
    expect(preview.textContent).not.toContain('Der Wasserplan wird nicht fachlich geprüft');
    expect(preview.textContent).not.toContain('### Camper-Elektrikplan');
    expect(preview.textContent).not.toContain('Systemspannung:');
    expect(screen.queryByTestId('share-warnings-badge')).not.toBeInTheDocument();
  });

  it('markiert im Wasserplan-Modus kritische Hydraulikbefunde im Share-Badge und Forum-Markdown als Entwurf', async () => {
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
          position: { x: 240, y: 0 },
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

    render(<SharePlanModal />);
    act(() => {
      requestShareModalOpen();
    });

    const badge = await screen.findByTestId('share-warnings-badge');
    expect(badge.textContent).toMatch(/^Entwurf · \d+ Befund\(e\)$/);

    const preview = screen.getByTestId('share-markdown-preview');
    expect(preview.textContent).toContain('### Camper-Wasserplan (Entwurf)');
    expect(preview.textContent).toContain(
      '> **Entwurf:** Der Wasserplan enthält noch offene kritische Befunde'
    );
    expect(preview.textContent).toContain('Live-Plausibilitätsprüfung aktiv');
    expect(preview.textContent).toContain('[KRITISCH]');
    expect(preview.textContent).not.toContain('WATER-BOILER-OVERPRESSURE');
  });

  it('unterstützt Roving-tabIndex und Pfeil-/Home-/End-Tasten beim Freigabe-Modus', async () => {
    render(<SharePlanModal />);
    act(() => {
      requestShareModalOpen();
    });

    const roRadio = await screen.findByTestId('share-mode-ro');
    const editRadio = screen.getByTestId('share-mode-edit');

    expect(roRadio).toHaveAttribute('tabindex', '0');
    expect(editRadio).toHaveAttribute('tabindex', '-1');

    roRadio.focus();
    fireEvent.keyDown(roRadio, { key: 'ArrowRight' });
    expect(editRadio).toHaveFocus();
    expect(editRadio).toHaveAttribute('aria-checked', 'true');
    expect(editRadio).toHaveAttribute('tabindex', '0');
    expect(roRadio).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(editRadio, { key: 'Home' });
    expect(roRadio).toHaveFocus();
    expect(roRadio).toHaveAttribute('aria-checked', 'true');

    fireEvent.keyDown(roRadio, { key: 'End' });
    expect(editRadio).toHaveFocus();
    expect(editRadio).toHaveAttribute('aria-checked', 'true');
  });

  it('bietet den Pinterest-Pin-Export an, meldet Fortschritt und Ergebnis über die Live-Region und behandelt Abbruch ohne Fehler', async () => {
    let resolveExport: ((value: { type: 'success' | 'error' | 'info'; message: string }) => void) | null =
      null;
    exportPlanImageMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveExport = resolve;
        })
    );

    render(<SharePlanModal />);
    act(() => {
      requestShareModalOpen();
    });

    const pinterestBtn = await screen.findByTestId('share-export-pinterest');
    // Warten bis AccessibleDialog seinen initialen Fokus gesetzt hat
    await waitFor(() => expect(screen.getByRole('button', { name: 'Dialog schließen' })).toHaveFocus());
    expect(pinterestBtn).not.toBeDisabled();
    expect(pinterestBtn).not.toHaveAttribute('aria-disabled');
    expect(pinterestBtn).not.toHaveAttribute('aria-busy');

    pinterestBtn.focus();
    expect(document.activeElement).toBe(pinterestBtn);
    fireEvent.click(pinterestBtn);

    const statusRegion = screen.getByTestId('share-copy-status');
    expect(statusRegion.textContent).toBe('Pinterest-Pin wird erstellt…');
    expect(pinterestBtn).not.toBeDisabled();
    expect(pinterestBtn).toHaveAttribute('aria-disabled', 'true');
    expect(pinterestBtn).toHaveAttribute('aria-busy', 'true');
    expect(document.activeElement).toBe(pinterestBtn);

    // Wiederholte Aktivierung während des Exports wird ignoriert
    fireEvent.click(pinterestBtn);

    await waitFor(() => expect(exportPlanImageMock).toHaveBeenCalledTimes(1));
    expect(exportPlanImageMock).toHaveBeenCalledWith('pinterest');

    await act(async () => {
      resolveExport?.({
        type: 'success',
        message: 'Pinterest-Pin (1000 × 1500 px, 2:3) über das Teilen-Menü übergeben.',
      });
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(statusRegion.textContent).toBe(
        'Pinterest-Pin (1000 × 1500 px, 2:3) über das Teilen-Menü übergeben.'
      )
    );
    expect(screen.getByTestId('share-pinterest-feedback')).toHaveTextContent(
      'Pinterest-Pin (1000 × 1500 px, 2:3) über das Teilen-Menü übergeben.'
    );
    expect(pinterestBtn).not.toBeDisabled();
    expect(pinterestBtn).not.toHaveAttribute('aria-disabled');
    expect(pinterestBtn).not.toHaveAttribute('aria-busy');
    expect(document.activeElement).toBe(pinterestBtn);

    // Neutraler Abbruch (AbortError -> info) erzeugt keinen Fehler-Alert
    exportPlanImageMock.mockResolvedValueOnce({
      type: 'info',
      message: 'Teilen des Pinterest-Pins abgebrochen.',
    });
    fireEvent.click(pinterestBtn);
    await waitFor(() => expect(statusRegion.textContent).toBe('Teilen des Pinterest-Pins abgebrochen.'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sperrt den Pinterest-Pin-Export in der Stromkreise-Ansicht mit deutschem Hinweis', async () => {
    usePlannerStore.setState({ viewMode: 'electric', planView: 'circuits' });

    render(<SharePlanModal />);
    act(() => {
      requestShareModalOpen();
    });

    const pinterestBtn = await screen.findByTestId('share-export-pinterest');
    expect(pinterestBtn).toBeDisabled();
    expect(pinterestBtn).toHaveAttribute(
      'title',
      'Bildexport erfordert eine Schaltplan-Ansicht (Detailplan oder Einlinien).'
    );
    expect(screen.getByTestId('share-pinterest-circuits-hint')).toHaveTextContent(
      'Bildexport erfordert eine Schaltplan-Ansicht (Detailplan oder Einlinien).'
    );
    fireEvent.click(pinterestBtn);
    expect(exportPlanImageMock).not.toHaveBeenCalled();
  });

  it('blendet den Pinterest-Pin-Export bei leerem Plan aus', async () => {
    usePlannerStore.setState({ nodes: [], edges: [], waterNodes: [], waterEdges: [] });

    render(<SharePlanModal />);
    act(() => {
      requestShareModalOpen();
    });

    await screen.findByText(/Der Plan ist noch leer/);
    expect(screen.queryByTestId('share-url-input')).not.toBeInTheDocument();
    expect(screen.queryByTestId('share-copy-markdown')).not.toBeInTheDocument();
    expect(screen.queryByTestId('share-export-pinterest')).not.toBeInTheDocument();
  });

  it('erzeugt Freigabe-Links in der Wasser-Ansicht, wenn nur Elektrik-Bauteile vorhanden sind, und zeigt deutsche Hinweise für Exporte der aktiven Ansicht', async () => {
    usePlannerStore.setState({
      viewMode: 'water',
      waterNodes: [],
      waterEdges: [],
    });

    render(<SharePlanModal />);
    act(() => {
      requestShareModalOpen();
    });

    const urlInput = (await screen.findByTestId('share-url-input')) as HTMLInputElement;
    await waitFor(() => expect(urlInput.value).toContain('#plan='));
    expect(urlInput.value).toContain('&view=ro');
    expect(screen.queryByText(/Der Plan ist noch leer/)).not.toBeInTheDocument();

    expect(screen.queryByTestId('share-markdown-preview')).not.toBeInTheDocument();
    expect(screen.queryByTestId('share-copy-markdown')).not.toBeInTheDocument();
    expect(screen.getByTestId('share-markdown-empty-hint')).toHaveTextContent(
      'Der aktive Wasserplan ist leer — wechsle in den Bereich „Elektrik“, um eine Forum-Zusammenfassung zu erzeugen.'
    );

    const pinterestBtn = screen.getByTestId('share-export-pinterest');
    expect(pinterestBtn).toBeDisabled();
    expect(pinterestBtn).toHaveAttribute(
      'title',
      'Der aktive Wasserplan ist leer — wechsle in den Bereich „Elektrik“, um einen Pinterest-Pin zu exportieren.'
    );
    expect(screen.getByTestId('share-pinterest-empty-hint')).toHaveTextContent(
      'Der aktive Wasserplan ist leer — wechsle in den Bereich „Elektrik“, um einen Pinterest-Pin zu exportieren.'
    );
  });

  it('erzeugt Freigabe-Links in der Elektrik-Ansicht, wenn nur Wasser-Bauteile vorhanden sind, und priorisiert den Leer-Hinweis auch in der Stromkreise-Ansicht', async () => {
    usePlannerStore.setState({
      viewMode: 'electric',
      planView: 'circuits',
      nodes: [],
      edges: [],
      waterNodes: [
        {
          id: 'tank-1',
          type: 'freshWaterTank',
          position: { x: 0, y: 0 },
          data: { label: 'Frischwassertank', capacityLiters: 100 },
        },
      ],
      waterEdges: [],
    });

    render(<SharePlanModal />);
    act(() => {
      requestShareModalOpen();
    });

    const urlInput = (await screen.findByTestId('share-url-input')) as HTMLInputElement;
    await waitFor(() => expect(urlInput.value).toContain('#plan='));
    expect(urlInput.value).toContain('&view=ro');
    expect(screen.queryByText(/Der Plan ist noch leer/)).not.toBeInTheDocument();

    expect(screen.queryByTestId('share-markdown-preview')).not.toBeInTheDocument();
    expect(screen.queryByTestId('share-copy-markdown')).not.toBeInTheDocument();
    expect(screen.getByTestId('share-markdown-empty-hint')).toHaveTextContent(
      'Der aktive Elektrikplan ist leer — wechsle in den Bereich „Wasser“, um eine Forum-Zusammenfassung zu erzeugen.'
    );

    const pinterestBtn = screen.getByTestId('share-export-pinterest');
    expect(pinterestBtn).toBeDisabled();
    expect(pinterestBtn).toHaveAttribute(
      'title',
      'Der aktive Elektrikplan ist leer — wechsle in den Bereich „Wasser“, um einen Pinterest-Pin zu exportieren.'
    );
    expect(screen.getByTestId('share-pinterest-empty-hint')).toHaveTextContent(
      'Der aktive Elektrikplan ist leer — wechsle in den Bereich „Wasser“, um einen Pinterest-Pin zu exportieren.'
    );
    expect(screen.queryByTestId('share-pinterest-circuits-hint')).not.toBeInTheDocument();
  });

  it('macht die Markdown-Vorschau per Tastatur fokussierbar und benennt sie als Region', async () => {
    render(<SharePlanModal />);
    act(() => {
      requestShareModalOpen();
    });

    const preview = await screen.findByTestId('share-markdown-preview');
    expect(preview).toHaveAttribute('tabindex', '0');
    expect(preview).toHaveAttribute('role', 'region');
    expect(preview).toHaveAccessibleName('Forum-Zusammenfassung (Markdown)');
    expect(screen.getByRole('region', { name: 'Forum-Zusammenfassung (Markdown)' })).toBe(preview);
  });

  it('verknüpft das Zwischenablage-Fallback-Textarea mit einem expliziten deutschen Label', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('Clipboard unavailable'));
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<SharePlanModal />);
    act(() => {
      requestShareModalOpen();
    });

    const copyMarkdownBtn = await screen.findByTestId('share-copy-markdown');
    fireEvent.click(copyMarkdownBtn);

    const fallbackTextarea = (await screen.findByLabelText(
      'Alternativ zum manuellen Kopieren (bereits vorausgewählt):'
    )) as HTMLTextAreaElement;
    expect(fallbackTextarea).toBe(screen.getByTestId('share-copy-fallback'));
    expect(fallbackTextarea).toHaveAttribute('readonly');
    expect(fallbackTextarea.value).toContain('### Camper-Elektrikplan');

    // Auch beim Scheitern des URL-Kopierens bleibt dasselbe Label mit der Freigabe-URL verbunden
    const copyUrlBtn = screen.getByTestId('share-copy-url');
    fireEvent.click(copyUrlBtn);

    await waitFor(() => expect(fallbackTextarea.value).toContain('#plan='));
    expect(fallbackTextarea.value).toContain('&view=ro');
  });

  it('blendet Freigabe-Modus und htmlFor-Label bei URL-Fehler aus, behält Markdown und Pinterest-Export und stellt alles beim erneuten Öffnen wieder her', async () => {
    const buildShareUrlSpy = vi
      .spyOn(sharePlan, 'buildShareUrl')
      .mockRejectedValue(new Error('Plan überschreitet das Link-Limit.'));

    try {
      render(<SharePlanModal />);
      act(() => {
        requestShareModalOpen();
      });

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('Plan überschreitet das Link-Limit.');

      expect(screen.queryByTestId('share-mode-ro')).not.toBeInTheDocument();
      expect(screen.queryByTestId('share-mode-edit')).not.toBeInTheDocument();
      expect(screen.queryByTestId('share-url-input')).not.toBeInTheDocument();
      expect(document.querySelector('label[for="share-plan-url-input"]')).toBeNull();
      expect(screen.getByText('Freigabe-URL').tagName).toBe('SPAN');

      expect(screen.getByTestId('share-markdown-preview').textContent).toContain('### Camper-Elektrikplan');
      expect(screen.getByTestId('share-copy-markdown')).not.toBeDisabled();
      expect(screen.getByTestId('share-export-pinterest')).not.toBeDisabled();

      // Schließen, Fehler beheben und erneut öffnen stellt Modus-Auswahl und URL-Feld wieder her
      fireEvent.click(screen.getByRole('button', { name: 'Schließen' }));
      buildShareUrlSpy.mockRestore();

      act(() => {
        requestShareModalOpen();
      });

      const restoredInput = (await screen.findByTestId('share-url-input')) as HTMLInputElement;
      expect(restoredInput.value).toContain('#plan=');
      expect(screen.getByTestId('share-mode-ro')).toBeInTheDocument();
      expect(screen.getByTestId('share-mode-edit')).toBeInTheDocument();
      expect(document.querySelector('label[for="share-plan-url-input"]')).not.toBeNull();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      buildShareUrlSpy.mockRestore();
    }
  });

  it('nutzt ohne Browser-Window den kanonischen siteUrl-Fallback auf 12v-planer.de statt camper-elektrik.de', () => {
    expect(resolveShareBaseUrl()).toBe(`${window.location.origin}${window.location.pathname}`);

    vi.stubGlobal('window', undefined);
    try {
      const fallbackUrl = resolveShareBaseUrl();
      expect(fallbackUrl).toBe(siteUrl('/planer/'));
      expect(fallbackUrl).toBe('https://12v-planer.de/planer/');
      expect(fallbackUrl).not.toContain('camper-elektrik.de');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
