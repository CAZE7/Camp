import { expect, test, type Page } from '@playwright/test';
import complexPlan from '../../knownPlans/complex.json';
import { openCheckEntry, openPlanner, showCanvas } from './helpers';

const plan = complexPlan.autoWire as {
  nodes: Array<Record<string, unknown>>;
  edges: Array<Record<string, unknown>>;
};

type TraceEvent = Record<string, unknown> & {
  event?: string;
  epochMs?: number;
  cableCount?: number;
  triggerStateChange?: { kind?: string; routingInputChanged?: boolean };
};

async function readRoutingTrace(page: Page): Promise<TraceEvent[]> {
  return page.evaluate(() => {
    const debugWindow = window as unknown as { __PLANNER_ROUTING_TRACE__?: TraceEvent[] };
    return debugWindow.__PLANNER_ROUTING_TRACE__ ?? [];
  });
}

/** Wait for the real input/route trace to become quiescent (not a fixed sleep). */
async function waitForRoutingTraceToSettle(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const debugWindow = window as unknown as { __PLANNER_ROUTING_TRACE__?: TraceEvent[] };
      const events = debugWindow.__PLANNER_ROUTING_TRACE__ ?? [];
      const inputs = events.filter((event) => event.event === 'input-change');
      const lastInput = inputs.at(-1);
      const latestRoute = events.filter((event) => event.event === 'route-result').at(-1);
      const lastEvent = events.at(-1);
      const routeCaughtUp =
        lastInput?.triggerStateChange?.routingInputChanged !== true ||
        (latestRoute?.epochMs ?? 0) >= (lastInput?.epochMs ?? Number.POSITIVE_INFINITY);
      return (
        lastInput !== undefined &&
        latestRoute !== undefined &&
        routeCaughtUp &&
        Date.now() - (lastEvent?.epochMs ?? Date.now()) >= 300
      );
    },
    undefined,
    { timeout: 30_000 }
  );
}

async function routeResultCount(page: Page): Promise<number> {
  const events = await readRoutingTrace(page);
  return events.filter((event) => event.event === 'route-result').length;
}

async function verifyPresentationInteractions(page: Page): Promise<void> {
  const persistedState = JSON.stringify({
    state: {
      nodes: plan.nodes,
      edges: plan.edges,
      viewMode: 'electric',
      backboneGrouping: true,
    },
    version: 1,
  });

  const appPreferences = JSON.stringify({
    state: { calculatedSolarWatts: 0, hasOnboarded: true },
    version: 2,
  });

  await page.addInitScript(
    ({ plannerState, preferences }) => {
      localStorage.setItem('elektroplaner-planner-v1', plannerState);
      localStorage.setItem('elektroplaner-preferences-v1', preferences);
      const debugWindow = window as unknown as {
        __PLANNER_ROUTING_DEBUG__?: boolean;
        __PLANNER_ROUTING_TRACE__?: TraceEvent[];
      };
      debugWindow.__PLANNER_ROUTING_DEBUG__ = true;
      debugWindow.__PLANNER_ROUTING_TRACE__ = [];
    },
    { plannerState: persistedState, preferences: appPreferences }
  );

  await openPlanner(page);
  await showCanvas(page);
  // Seit 2026-10-26 gibt es keine eigene Routing-Plakette mehr in der
  // Werkzeugleiste: Der Zustand steht im gemeinsamen Prüf-Einstieg als
  // Abschnitt „Kabeltrassen“. Deshalb erst den Bericht öffnen, dann prüfen.
  // Die Spur bleibt die Prüfung, dass das Routing fertig und danach stabil ist.
  const status = page.locator(
    '[data-testid="routing-status-valid"], [data-testid="routing-status-invalid"], [data-testid="routing-status-not-converged"], [data-testid="routing-status-error"]'
  );
  if (await openCheckEntry(page)) {
    await expect(status).toBeVisible();
    await page.keyboard.press('Escape');
  }
  await showCanvas(page);
  await waitForRoutingTraceToSettle(page);

  const beforePresentation = await routeResultCount(page);
  expect(beforePresentation).toBeGreaterThan(0);

  const phoneControlsToggle = page.getByTestId('phone-controls-toggle');
  const phoneDisplayToggle = page.getByTestId('phone-display-toggle');
  const displayOptions = page.getByTestId('canvas-display-options');
  const hasPhoneControlsToggle = await phoneControlsToggle.isVisible();
  const hasPhoneDisplayToggle = !hasPhoneControlsToggle && (await phoneDisplayToggle.isVisible());
  const hasCompactDisplayOptions =
    !hasPhoneControlsToggle && !hasPhoneDisplayToggle && (await displayOptions.isVisible());
  if (hasPhoneControlsToggle) {
    await phoneControlsToggle.click();
  } else if (hasPhoneDisplayToggle) {
    await phoneDisplayToggle.click();
  } else if (hasCompactDisplayOptions) {
    await displayOptions.click();
  }
  const backboneToggle = page.getByRole('button', { name: 'Hauptstromkreis' });
  await expect(backboneToggle).toBeVisible();

  await backboneToggle.click();
  await expect(page.locator('.react-flow__node[data-id="__planner-backbone-group"]')).toHaveCount(0);
  await waitForRoutingTraceToSettle(page);
  expect(await routeResultCount(page)).toBe(beforePresentation);

  let trace = await readRoutingTrace(page);
  expect(
    trace.some(
      (event) =>
        event.event === 'input-change' &&
        event.triggerStateChange?.kind === 'presentation-only-change' &&
        event.triggerStateChange.routingInputChanged === false
    )
  ).toBe(true);

  // Das Ansichts-Popover bleibt über mehrere Umschalter offen; nur öffnen,
  // falls es zwischenzeitlich geschlossen wurde.
  if (hasCompactDisplayOptions && (await displayOptions.getAttribute('aria-expanded')) !== 'true') {
    await displayOptions.click();
  }
  await backboneToggle.click();
  await expect(page.locator('.react-flow__node[data-id="__planner-backbone-group"]')).toHaveCount(1);
  await waitForRoutingTraceToSettle(page);
  expect(await routeResultCount(page)).toBe(beforePresentation);

  // The compact mobile/tablet display controls stay open after a toggle. Close
  // them before selecting a node so the click cannot hit an overlapping
  // detail-level button instead of the node.
  // B-22: Eine Auswahl schließt das Popover bereits; nur schließen, falls offen.
  if (hasPhoneControlsToggle && (await phoneControlsToggle.getAttribute('aria-expanded')) === 'true') {
    await phoneControlsToggle.click();
    await expect(phoneControlsToggle).toHaveAttribute('aria-expanded', 'false');
  } else if (hasPhoneDisplayToggle && (await phoneDisplayToggle.getAttribute('aria-expanded')) === 'true') {
    await phoneDisplayToggle.click();
    await expect(phoneDisplayToggle).toHaveAttribute('aria-expanded', 'false');
  } else if (hasCompactDisplayOptions && (await displayOptions.getAttribute('aria-expanded')) === 'true') {
    await page.getByRole('button', { name: 'Ansichtsoptionen schließen' }).click();
    await expect(displayOptions).toHaveAttribute('aria-expanded', 'false');
  }
  await expect(page.locator('.planner-canvas')).toHaveClass(/planner-detail-detail/);

  // Selecting and visually tracing a real component may replace presentation
  // wrappers, but must not cause the planner to recalculate cable geometry.
  const batteryNode = page.locator('.react-flow__node[data-id="battery-1"]');
  await batteryNode.click();
  await expect(page.locator('.react-flow__node[data-id="battery-1"].selected')).toHaveCount(1);
  await expect(page.locator('.planner-canvas')).toHaveClass(/planner-detail-detail/);
  await waitForRoutingTraceToSettle(page);
  expect(await routeResultCount(page)).toBe(beforePresentation);

  const pane = page.locator('.react-flow__pane');
  const bounds = await pane.boundingBox();
  expect(bounds).not.toBeNull();
  if (bounds) {
    await page.mouse.move(bounds.x + bounds.width - 24, bounds.y + bounds.height - 24);
    await page.mouse.wheel(0, -240);
    await page.mouse.move(bounds.x + bounds.width - 32, bounds.y + bounds.height - 32);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width - 72, bounds.y + bounds.height - 60);
    await page.mouse.up();
  }
  await waitForRoutingTraceToSettle(page);
  expect(await routeResultCount(page)).toBe(beforePresentation);

  trace = await readRoutingTrace(page);
  const routeResult = trace.filter((event) => event.event === 'route-result').at(-1);
  expect(routeResult?.cableCount).toBe(plan.edges.length);
}

test('presentation interactions do not re-route the electrical graph', async ({ page }, testInfo) => {
  let events: TraceEvent[] = [];
  let traceCaptureError: string | null = null;

  try {
    await verifyPresentationInteractions(page);
  } finally {
    if (!page.isClosed()) {
      try {
        events = await readRoutingTrace(page);
      } catch (error) {
        traceCaptureError = error instanceof Error ? error.message : String(error);
      }
    } else {
      traceCaptureError = 'Page closed before the routing trace could be read.';
    }

    await testInfo.attach('routing-trace', {
      body: JSON.stringify(
        {
          schemaVersion: 1,
          test: testInfo.title,
          project: testInfo.project.name,
          retry: testInfo.retry,
          status: testInfo.status,
          expectedStatus: testInfo.expectedStatus,
          durationMs: testInfo.duration,
          traceCaptureError,
          events,
        },
        null,
        2
      ),
      contentType: 'application/json',
    });
  }
});
