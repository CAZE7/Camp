import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  ensureShareModalOpenPending,
  hasPendingShareModalOpen,
  requestShareModalOpen,
} from './utils/modalEvents';
import { SharePlanModal } from './ui/SharePlanModal';
import { ProjectImportDialogHost } from '../ui/ProjectImportDialog';
import { getPendingProjectImport, requestProjectImportChoice } from '../ui/projectImportEvents';
import { ShortcutOverlay } from './ui/ShortcutOverlay';
import { ShortcutOverlayShell } from '../PlannerInner';
import { Sidebar } from '../Sidebar';
import { restoreKabelplanTriggerFocus } from './utils/kabelplanFocus';
import { AccessibleDialog } from '../ui/AccessibleDialog';

const ROOT = resolve(process.cwd());

function readSource(relativePath: string): string {
  return readFileSync(resolve(ROOT, relativePath), 'utf8');
}

function staticValueImportSources(source: string): string[] {
  const results: string[] = [];
  const pattern = /^\s*import\s+(?!type\b)[\s\S]*?\s+from\s+['"]([^'"]+)['"]\s*;/gm;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    if (match[1]) results.push(match[1]);
  }
  return results;
}

describe('Lazy-loading regression guard for planner overlays and secondary views', () => {
  it('PlannerInner.tsx does not statically import deferred overlays', () => {
    const imports = staticValueImportSources(readSource('components/PlannerInner.tsx'));
    const forbidden = [
      './planner/EblRetrofitWizard',
      './planner/OnboardingWizard',
      './planner/ui/KabelplanDrawer',
      './planner/ui/ProjectLibraryModal',
      './planner/ui/SharePlanModal',
      './planner/ui/ShortcutOverlay',
      './ui/ProjectImportDialog',
      './planner/utils/bom',
      './planner/utils/releaseStatus',
    ];
    for (const mod of forbidden) {
      expect(imports).not.toContain(mod);
    }
  });

  it('Sidebar.tsx does not statically import CustomPresetManagerModal', () => {
    const imports = staticValueImportSources(readSource('components/Sidebar.tsx'));
    expect(imports).not.toContain('./sidebar/CustomPresetManagerModal');
  });

  it('FlowCanvas.tsx does not statically import CircuitTableView or singleLineProjection', () => {
    const imports = staticValueImportSources(readSource('components/planner/FlowCanvas.tsx'));
    const forbidden = [
      './AutoWireReviewModal',
      './BOMModal',
      './ui/CircuitTableView',
      './utils/circuitTable',
      './utils/singleLineProjection',
      './utils/bom',
      './utils/releaseStatus',
    ];
    for (const mod of forbidden) {
      expect(imports).not.toContain(mod);
    }
  });

  it('FlowCanvasShells.tsx does not statically import deferred overlays or singleLineProjection', () => {
    const imports = staticValueImportSources(readSource('components/planner/ui/FlowCanvasShells.tsx'));
    const forbidden = [
      '../AutoWireReviewModal',
      '../BOMModal',
      './CircuitTableView',
      '../utils/circuitTable',
      '../utils/singleLineProjection',
      '../utils/bom',
      '../utils/releaseStatus',
    ];
    for (const mod of forbidden) {
      expect(imports).not.toContain(mod);
    }
  });

  it('useCanvasGraphProjection.ts does not statically import deferred overlays or singleLineProjection', () => {
    const imports = staticValueImportSources(
      readSource('components/planner/hooks/useCanvasGraphProjection.ts')
    );
    const forbidden = [
      '../AutoWireReviewModal',
      '../BOMModal',
      '../ui/CircuitTableView',
      '../utils/circuitTable',
      '../utils/singleLineProjection',
      '../utils/bom',
      '../utils/releaseStatus',
    ];
    for (const mod of forbidden) {
      expect(imports).not.toContain(mod);
    }
  });

  it('ExpertPanel.tsx shell does not statically import ExpertPanelDrawer or AccessibleDialog', () => {
    const source = readSource('components/planner/ExpertPanel.tsx');
    const imports = staticValueImportSources(source);
    expect(imports).not.toContain('./ExpertPanelDrawer');
    expect(imports).not.toContain('@/components/ui/AccessibleDialog');
    expect(imports).not.toContain('./utils/verificationWarnings');
    expect(source).not.toContain('EXPERT_KNOWLEDGE');
  });

  it('usePlannerActions.ts and PlannerToolbar.tsx import event helpers instead of eager dialog UIs', () => {
    const actionImports = staticValueImportSources(
      readSource('components/planner/hooks/usePlannerActions.ts')
    );
    expect(actionImports).not.toContain('../../ui/ProjectImportDialog');
    expect(actionImports).not.toContain('../EblRetrofitWizard');
    expect(actionImports).toContain('../../ui/projectImportEvents');
    expect(actionImports).toContain('../utils/modalEvents');

    const toolbarImports = staticValueImportSources(readSource('components/planner/ui/PlannerToolbar.tsx'));
    expect(toolbarImports).not.toContain('../EblRetrofitWizard');
    expect(toolbarImports).toContain('../utils/modalEvents');
  });

  it('drains pending share modal request when SharePlanModal mounts lazily after the first trigger', async () => {
    act(() => {
      requestShareModalOpen();
    });
    expect(hasPendingShareModalOpen()).toBe(true);

    const { unmount } = render(<SharePlanModal />);
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Teilen & Forum-Export' })).toBeInTheDocument();
    });
    expect(hasPendingShareModalOpen()).toBe(false);
    unmount();

    // Also verify ensureShareModalOpenPending sets pending state for raw show-share-modal events
    ensureShareModalOpenPending();
    expect(hasPendingShareModalOpen()).toBe(true);
    const second = render(<SharePlanModal />);
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Teilen & Forum-Export' })).toBeInTheDocument();
    });
    second.unmount();
  });

  it('renders pending ProjectImportDialogHost immediately when mounted lazily after requestProjectImportChoice', async () => {
    const choicePromise = requestProjectImportChoice({
      fileName: 'van-plan.json',
      suggestedTitle: 'Van Plan',
      hasContent: true,
    });
    expect(getPendingProjectImport()).not.toBeNull();

    const { unmount } = render(<ProjectImportDialogHost />);
    expect(screen.getByRole('dialog', { name: 'Projektdatei importieren' })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('project-import-as-new'));
    await expect(choicePromise).resolves.toBe('new');
    expect(getPendingProjectImport()).toBeNull();
    unmount();
  });

  it('supports controlled ShortcutOverlay mode and restores focus on close', () => {
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    trigger.focus();

    let closed = false;
    const returnFocusRef = { current: trigger };
    const { rerender, unmount } = render(
      <ShortcutOverlay
        open
        onClose={() => {
          closed = true;
        }}
        returnFocusRef={returnFocusRef}
      />
    );

    expect(screen.getByRole('dialog', { name: 'Tastaturkürzel' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(closed).toBe(true);

    rerender(<ShortcutOverlay open={false} onClose={() => {}} returnFocusRef={returnFocusRef} />);
    expect(document.activeElement).toBe(trigger);

    unmount();
    trigger.remove();
  });

  it('ShortcutOverlayShell ignores bare ? and toggles the dialog on Ctrl + /', async () => {
    const { unmount } = render(<ShortcutOverlayShell />);

    fireEvent.keyDown(window, { key: '?' });
    expect(screen.queryByRole('dialog', { name: 'Tastaturkürzel' })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: '/', ctrlKey: true });
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Tastaturkürzel' })).toBeInTheDocument();
    });

    fireEvent.keyDown(window, { key: '/', ctrlKey: true });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Tastaturkürzel' })).not.toBeInTheDocument();
    });

    unmount();
  });

  it('restores focus via returnFocusTestId when trigger unmounted before a lazy dialog mounted', async () => {
    // Simulate trigger already unmounted (activeElement === document.body) when lazy dialog mounts
    document.body.focus();
    const { rerender, unmount } = render(
      <AccessibleDialog open onClose={() => {}} title="Fachwissen" returnFocusTestId="action-help">
        <button type="button">Inhalt</button>
      </AccessibleDialog>
    );

    // Remount the trigger element before/as the dialog closes
    const remountedTrigger = document.createElement('button');
    remountedTrigger.setAttribute('data-testid', 'action-help');
    document.body.appendChild(remountedTrigger);

    rerender(
      <AccessibleDialog open={false} onClose={() => {}} title="Fachwissen" returnFocusTestId="action-help">
        <button type="button">Inhalt</button>
      </AccessibleDialog>
    );

    await waitFor(() => {
      expect(document.activeElement).toBe(remountedTrigger);
    });

    unmount();
    remountedTrigger.remove();
  });

  it('restores focus to the Kabelplan trigger via the extracted kabelplanFocus helper', () => {
    const trigger = document.createElement('button');
    trigger.setAttribute('data-testid', 'action-kabelplan');
    document.body.appendChild(trigger);

    const ref = { current: trigger };
    expect(restoreKabelplanTriggerFocus(ref)).toBe(true);
    expect(document.activeElement).toBe(trigger);

    trigger.blur();
    expect(restoreKabelplanTriggerFocus({ current: null })).toBe(true);
    expect(document.activeElement).toBe(trigger);

    trigger.remove();
  });

  it('lazily mounts CustomPresetManagerModal from Sidebar and restores focus + clears inert on close', async () => {
    const { container, unmount } = render(<Sidebar mode="electric" />);
    expect(screen.queryByTestId('custom-preset-manager-modal')).not.toBeInTheDocument();

    const manageButton = screen.getByTestId('sidebar-manage-custom-presets');
    manageButton.focus();
    fireEvent.click(manageButton);

    await waitFor(() => {
      expect(screen.getByTestId('custom-preset-manager-modal')).toBeInTheDocument();
    });

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByTestId('custom-preset-manager-modal')).not.toBeInTheDocument();
    });

    expect(container.querySelector('[inert]')).toBeNull();
    expect(document.body.querySelector('[inert]')).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(manageButton);
    });

    unmount();
  });
});
