import React from 'react';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Edge } from '@xyflow/react';
import { PhoneCanvasTools } from './PhoneCanvasTools';
import { usePlannerStore } from '../../../store/usePlannerStore';
import type { PlannerFlowNode } from '../../../store/slices/types';
import type { Domain } from '../utils/domainFilter';

const sampleNode = (id: string): PlannerFlowNode => ({
  id,
  type: 'battery',
  position: { x: 0, y: 0 },
  data: { label: `Batterie ${id}`, capacity: 100 },
});

const sampleEdge = (id: string): Edge => ({
  id,
  source: 'n1',
  target: 'n2',
});

function renderPhoneCanvasTools() {
  return render(
    <PhoneCanvasTools
      zoomPercent={100}
      onFitView={vi.fn()}
      onOpenDetail={vi.fn()}
      activeDomains={new Set<Domain>(['DC_12V'])}
      onToggleDomain={vi.fn()}
    />
  );
}

describe('PhoneCanvasTools — WCAG 2.5.3 Label in Name', () => {
  beforeEach(() => {
    usePlannerStore.setState({
      selectedNodes: [],
      selectedEdges: [],
      plannerMode: 'planung',
      viewMode: 'electric',
      focusMode: false,
    });
  });

  it('enthält den sichtbaren Text „Details“ im aria-label ohne Auswahl', () => {
    renderPhoneCanvasTools();

    const detailButton = screen.getByTestId('phone-open-detail');
    const visibleText = detailButton.textContent?.trim() ?? '';
    const ariaLabel = detailButton.getAttribute('aria-label') ?? '';

    expect(visibleText).toBe('Details');
    expect(ariaLabel).toBe('Details: Eigenschaften der Auswahl öffnen');
    expect(ariaLabel).toContain(visibleText);
  });

  it('enthält den sichtbaren Text „Details (N)“ im aria-label mit Auswahl', () => {
    usePlannerStore.setState({
      selectedNodes: [sampleNode('n1'), sampleNode('n2')],
      selectedEdges: [sampleEdge('e1')],
    });

    renderPhoneCanvasTools();

    const detailButton = screen.getByTestId('phone-open-detail');
    const visibleText = detailButton.textContent?.trim() ?? '';
    const ariaLabel = detailButton.getAttribute('aria-label') ?? '';

    expect(visibleText).toBe('Details (3)');
    expect(ariaLabel).toBe('Details (3): Eigenschaften der Auswahl öffnen');
    expect(ariaLabel).toContain(visibleText);
  });

  it('hält bei allen beschrifteten Knöpfen mit aria-label den sichtbaren Text im Namen', () => {
    usePlannerStore.setState({
      selectedNodes: [sampleNode('n1')],
      selectedEdges: [],
    });

    renderPhoneCanvasTools();

    const toolbar = screen.getByTestId('phone-canvas-toolbar');
    const buttons = Array.from(toolbar.querySelectorAll('button'));

    for (const button of buttons) {
      const ariaLabel = button.getAttribute('aria-label');
      if (!ariaLabel) continue;

      const spans = Array.from(button.querySelectorAll('span'))
        .map((span) => span.textContent?.trim() ?? '')
        .filter((text) => text.length > 0);

      if (spans.length > 0) {
        for (const spanText of spans) {
          expect(ariaLabel).toContain(spanText);
        }
        continue;
      }

      const directText = button.textContent?.trim() ?? '';
      // Symbol-only buttons (− / +) are non-text symbols, not text labels under SC 2.5.3.
      if (directText.length > 0 && /[A-Za-zÄÖÜäöüß]/.test(directText)) {
        expect(ariaLabel).toContain(directText);
      }
    }
  });
});
