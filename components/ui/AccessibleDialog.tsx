'use client';

import type React from 'react';
import { useCallback, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Dialog-Stapel für die Escape-/Tab-Behandlung und Hintergrund-`inert`:
 * Liegen zwei Dialoge übereinander (z. B. Rückfrage über dem Assistenten),
 * darf nur der oberste auf Escape/Tab reagieren — sonst schlösse ein Esc
 * beide Ebenen.
 */
interface OpenDialogEntry {
  key: string;
  getRoots: () => HTMLElement[];
  getPanel: () => HTMLElement | null;
}

const openDialogStack: OpenDialogEntry[] = [];
const dialogStackListeners = new Set<() => void>();
const inertByDialogs = new Set<HTMLElement>();
const INERT_IGNORED_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'TEMPLATE']);

function notifyDialogStackListeners(): void {
  for (const listener of dialogStackListeners) {
    listener();
  }
}

/**
 * Abonniert Änderungen am `AccessibleDialog`-Stapel (für `useSyncExternalStore`).
 */
export function subscribeDialogOpen(listener: () => void): () => void {
  dialogStackListeners.add(listener);
  return () => {
    dialogStackListeners.delete(listener);
  };
}

/**
 * Liefert `true`, solange mindestens ein `AccessibleDialog` geöffnet ist.
 */
export function getDialogOpenSnapshot(): boolean {
  return openDialogStack.length > 0;
}

export function getDialogOpenServerSnapshot(): boolean {
  return false;
}

function syncInertBackground(): void {
  if (typeof document === 'undefined' || !document.body) return;

  const desiredInert = new Set<HTMLElement>();
  let activeRoots: HTMLElement[] = [];

  for (let i = openDialogStack.length - 1; i >= 0; i -= 1) {
    const entry = openDialogStack[i];
    if (!entry) continue;
    const roots = entry.getRoots().filter((root) => document.body.contains(root));
    if (roots.length > 0) {
      activeRoots = roots;
      break;
    }
  }

  if (activeRoots.length > 0) {
    const keepActive = new Set<HTMLElement>();
    for (const root of activeRoots) {
      let current: HTMLElement | null = root;
      while (current && current !== document.body) {
        keepActive.add(current);
        current = current.parentElement;
      }
    }

    for (const activeNode of keepActive) {
      const parent = activeNode.parentElement;
      if (!parent) continue;
      for (const child of Array.from(parent.children)) {
        if (
          child instanceof HTMLElement &&
          !keepActive.has(child) &&
          !INERT_IGNORED_TAGS.has(child.tagName)
        ) {
          desiredInert.add(child);
        }
      }
    }
  }

  for (const element of Array.from(inertByDialogs)) {
    if (!desiredInert.has(element)) {
      element.removeAttribute('inert');
      inertByDialogs.delete(element);
    }
  }

  for (const element of desiredInert) {
    if (!element.hasAttribute('inert')) {
      element.setAttribute('inert', '');
      inertByDialogs.add(element);
    }
  }
}

export interface AccessibleDialogProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  /** Expliziter barrierefreier Name, wenn `hideHeader` aktiv ist. */
  ariaLabel?: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
  /** Ersetzt die Standard-Panel-Klassen für verankerte Blätter statt zentrierter Modale. */
  unstyledPanel?: boolean;
  /** Optionaler Wrapper um Backdrop und Panel (z. B. `planner-phone-menu-layer`). */
  backdropClassName?: string;
  /** Rendert einen beschrifteten Schließen-Knopf als Backdrop (Blatt-Pattern). */
  backdropButtonClassName?: string;
  /** Zugänglicher Name des Backdrop-Knopfes (nur mit `backdropButtonClassName`). */
  backdropLabel?: string;
  /** Portal-Ziel (`document.body` als Standard; `null` rendert inline im aktuellen Baum). */
  portalContainer?: Element | null;
  /** Optionales `id`-Attribut auf dem `role="dialog"`-Element (für `aria-controls`). */
  dialogId?: string;
  /** Optionales `data-testid` auf dem `role="dialog"`-Element. */
  'data-testid'?: string;
  /** Blendet den Standard-Dialogkopf aus, wenn das Blatt einen eigenen Header rendert. */
  hideHeader?: boolean;
  /** Verhindert Scroll-Sprünge beim Fokussieren (z. B. verankerte Blätter). */
  preventScroll?: boolean;
  /** Sperrt `document.body.style.overflow` während der Dialog offen ist (Standard: `true`). */
  lockBodyScroll?: boolean;
  /** Explizites Rücksprungziel für den Fokus, falls der Auslöser beim Öffnen aus- und wieder eingehängt wird. */
  returnFocusRef?: React.RefObject<HTMLElement | null>;
  /**
   * Optionaler Fallback-Resolver für den Fokus beim Schließen, falls der ursprüngliche
   * Auslöser beim Schließen ausgehängt oder ausgeblendet wurde.
   */
  resolveReturnFocus?: () => HTMLElement | null;
  /**
   * Optionales `data-testid` des Auslösers für verzögert gemountete Dialoge
   * (`next/dynamic`), falls der Auslöser vor dem Dialog-Mount ausgehängt wurde.
   */
  returnFocusTestId?: string | null;
  /** Optionales Ref auf das `role="dialog"`-Panel-Element. */
  panelRef?: React.RefObject<HTMLDivElement | null>;
  showClose?: boolean;
  /** Rendert `description` kompakt neben dem Titel statt darunter (z. B. Modus-Label). */
  inlineDescription?: boolean;
  /** Zugänglicher Name des Schließen-Knopfes im Dialogkopf (Standard: „Dialog schließen“). */
  closeLabel?: string;
  closeOnBackdrop?: boolean;
}

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'details > summary:first-of-type',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function isFocusableVisible(element: HTMLElement, boundary: HTMLElement): boolean {
  if (element.closest('[inert], [hidden], [aria-hidden="true"]')) return false;
  if ('disabled' in element && Boolean((element as HTMLButtonElement).disabled)) return false;

  if (typeof element.checkVisibility === 'function') {
    return element.checkVisibility({ checkVisibilityCSS: true });
  }

  let current: HTMLElement | null = element;
  while (current) {
    const style = window.getComputedStyle(current);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    if (current === boundary) break;
    current = current.parentElement;
  }
  return true;
}

function getFocusableElements(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((element) =>
    isFocusableVisible(element, panel)
  );
}

/**
 * Liefert das erste sichtbare, fokussierbare Element innerhalb von `container`.
 */
export function findFirstFocusableElement(container: HTMLElement): HTMLElement | null {
  return getFocusableElements(container).at(0) ?? null;
}

function getTopmostOpenDialogPanel(): HTMLElement | null {
  for (let i = openDialogStack.length - 1; i >= 0; i -= 1) {
    const entry = openDialogStack[i];
    if (!entry) continue;
    const panel = entry.getPanel();
    if (panel && document.body.contains(panel) && isFocusableVisible(panel, document.body)) {
      return panel;
    }
  }
  return null;
}

function resolveTopmostOpenDialogFocusTarget(): HTMLElement | null {
  const panel = getTopmostOpenDialogPanel();
  if (!panel) return null;
  return findFirstFocusableElement(panel) ?? panel;
}

function focusIfRestorable(element: HTMLElement | null | undefined, preventScroll: boolean): boolean {
  if (!element || !document.body.contains(element) || element === document.body) return false;
  if (!isFocusableVisible(element, document.body)) return false;
  element.focus({ preventScroll });
  return document.activeElement === element;
}

function focusByTestId(testId: string | null | undefined, preventScroll: boolean): boolean {
  if (!testId) return false;
  const escaped =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(testId)
      : testId.replaceAll('"', '\\"');
  const target = document.querySelector<HTMLElement>(`[data-testid="${escaped}"]`);
  return focusIfRestorable(target, preventScroll);
}

function focusMainLandmark(preventScroll: boolean): boolean {
  const main = document.querySelector<HTMLElement>('main#main');
  if (!main) return false;
  if (focusIfRestorable(main, preventScroll)) return true;
  return focusIfRestorable(findFirstFocusableElement(main), preventScroll);
}

export interface FallbackFocusOptions {
  resolveReturnFocus?: () => HTMLElement | null;
  preventScroll?: boolean;
}

/**
 * Prüft, ob aktuell ein gültiges, sichtbares Element (und bei offenem Dialog ein Element
 * innerhalb des obersten Dialogs) den Tastaturfokus trägt.
 */
export function hasValidActiveFocus(): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) return false;
  if (!document.body.contains(active) || !isFocusableVisible(active, document.body)) return false;

  const topmostPanel = getTopmostOpenDialogPanel();
  if (topmostPanel && !topmostPanel.contains(active)) {
    return false;
  }
  return true;
}

/**
 * Stellt den Fokus über die gemeinsame Fallback-Kette wieder her:
 * 1. `resolveReturnFocus` (falls übergeben)
 * 2. oberster noch geöffneter Dialog im `openDialogStack`
 * 3. `<main id="main">`
 */
export function restoreFallbackFocus(options?: FallbackFocusOptions): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  const preventScroll = options?.preventScroll ?? false;

  if (focusIfRestorable(options?.resolveReturnFocus?.() ?? null, preventScroll)) {
    return true;
  }
  if (focusIfRestorable(resolveTopmostOpenDialogFocusTarget(), preventScroll)) {
    return true;
  }
  return focusMainLandmark(preventScroll);
}

/**
 * Kleiner, dependency-freier Dialog mit Fokusfalle, Hintergrund-`inert`,
 * Escape-Schließen und Fokus-Rückgabe. Für zentrierte Modale und verankerte
 * Planner-Blätter (WCAG 2.2 SC 2.4.3 / SC 4.1.2).
 */
export function AccessibleDialog({
  open,
  onClose,
  title,
  ariaLabel,
  description,
  children,
  className,
  unstyledPanel = false,
  backdropClassName,
  backdropButtonClassName,
  backdropLabel,
  portalContainer,
  dialogId,
  'data-testid': dialogTestId,
  hideHeader = false,
  preventScroll = false,
  lockBodyScroll = true,
  returnFocusRef: explicitReturnFocusRef,
  resolveReturnFocus,
  returnFocusTestId,
  panelRef: externalPanelRef,
  showClose = true,
  inlineDescription = false,
  closeLabel = 'Dialog schließen',
  closeOnBackdrop = true,
}: AccessibleDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogKey = useId();
  const internalPanelRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const backdropButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const explicitReturnFocusRefLatest = useRef(explicitReturnFocusRef);
  const resolveReturnFocusLatest = useRef(resolveReturnFocus);
  const returnFocusTestIdLatest = useRef(returnFocusTestId);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    explicitReturnFocusRefLatest.current = explicitReturnFocusRef;
  }, [explicitReturnFocusRef]);

  useEffect(() => {
    resolveReturnFocusLatest.current = resolveReturnFocus;
  }, [resolveReturnFocus]);

  useEffect(() => {
    returnFocusTestIdLatest.current = returnFocusTestId;
  }, [returnFocusTestId]);

  const setPanelNode = useCallback(
    (node: HTMLDivElement | null) => {
      internalPanelRef.current = node;
      if (externalPanelRef) {
        externalPanelRef.current = node;
      }
    },
    [externalPanelRef]
  );

  useEffect(() => {
    if (!open) return;

    const getRoots = () => {
      if (wrapperRef.current) return [wrapperRef.current];
      const roots: HTMLElement[] = [];
      if (backdropButtonRef.current) roots.push(backdropButtonRef.current);
      if (internalPanelRef.current) roots.push(internalPanelRef.current);
      return roots;
    };

    openDialogStack.push({
      key: dialogKey,
      getRoots,
      getPanel: () => internalPanelRef.current,
    });
    syncInertBackground();
    notifyDialogStackListeners();

    const isTopmost = () => openDialogStack.at(-1)?.key === dialogKey;
    const previousElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    previousFocusRef.current = previousElement;
    const previousElementTestId = previousElement?.getAttribute('data-testid') ?? null;

    const rafId = window.requestAnimationFrame(() => {
      const panel = internalPanelRef.current;
      if (!panel) return;
      const first = getFocusableElements(panel).at(0);
      (first ?? panel).focus({ preventScroll });
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTopmost()) return;
      if (event.key === 'Escape') {
        if (event.defaultPrevented) return;
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const panel = internalPanelRef.current;
      if (!panel) return;

      const focusable = getFocusableElements(panel);
      if (focusable.length === 0) {
        event.preventDefault();
        panel.focus({ preventScroll });
        return;
      }

      const firstElement = focusable.at(0);
      const lastElement = focusable.at(-1);
      if (!firstElement || !lastElement) return;

      const active = document.activeElement;
      const inside = active instanceof Node && panel.contains(active);

      if (event.shiftKey) {
        if (!inside || active === panel || active === firstElement) {
          event.preventDefault();
          lastElement.focus({ preventScroll });
        }
      } else if (!inside || active === panel || active === lastElement) {
        event.preventDefault();
        firstElement.focus({ preventScroll });
      }
    };

    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = lockBodyScroll ? document.body.style.overflow : null;
    if (lockBodyScroll) {
      document.body.style.overflow = 'hidden';
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('keydown', onKeyDown);
      if (previousOverflow !== null) {
        document.body.style.overflow = previousOverflow;
      }

      const index = openDialogStack.findIndex((entry) => entry.key === dialogKey);
      if (index >= 0) openDialogStack.splice(index, 1);
      syncInertBackground();
      if (index >= 0) notifyDialogStackListeners();

      const remainingTopmostKey = openDialogStack.at(-1)?.key ?? null;
      const previous = previousFocusRef.current;
      const tryRestoreSpecificTarget = (): boolean => {
        if (focusIfRestorable(previous, preventScroll)) {
          return true;
        }
        if (focusIfRestorable(resolveReturnFocusLatest.current?.() ?? null, preventScroll)) {
          return true;
        }
        if (focusIfRestorable(explicitReturnFocusRefLatest.current?.current ?? null, preventScroll)) {
          return true;
        }
        const explicitTestId = returnFocusTestIdLatest.current ?? null;
        if (focusByTestId(explicitTestId, preventScroll)) {
          return true;
        }
        if (
          previousElementTestId &&
          previousElementTestId !== explicitTestId &&
          focusByTestId(previousElementTestId, preventScroll)
        ) {
          return true;
        }
        return focusIfRestorable(resolveTopmostOpenDialogFocusTarget(), preventScroll);
      };

      if (!tryRestoreSpecificTarget()) {
        window.requestAnimationFrame(() => {
          if ((openDialogStack.at(-1)?.key ?? null) !== remainingTopmostKey) return;
          if (hasValidActiveFocus()) return;
          if (!tryRestoreSpecificTarget()) {
            focusMainLandmark(preventScroll);
          }
        });
      }
    };
  }, [open, dialogKey, preventScroll, lockBodyScroll]);

  if (!open) return null;

  const hasVisibleTitle = !hideHeader && Boolean(title);
  const resolvedAriaLabel = hasVisibleTitle ? undefined : (ariaLabel ?? title);

  const panelNode = (
    <div
      ref={setPanelNode}
      id={dialogId}
      data-testid={dialogTestId}
      role="dialog"
      aria-modal="true"
      aria-labelledby={hasVisibleTitle ? titleId : undefined}
      aria-label={resolvedAriaLabel}
      aria-describedby={hasVisibleTitle && description ? descriptionId : undefined}
      tabIndex={-1}
      className={
        unstyledPanel
          ? cn(className)
          : cn(
              // Ein Scrollbereich pro Blatt: Kopf und Fußleiste bleiben stehen,
              // nur der Inhalt scrollt (Designkonzept 2026-10, Planer-Regel 5).
              // Radius 4 px wie alles andere; die Höhe folgt dem Fenster.
              'planner-dialog relative flex max-h-[min(100dvh-1rem,90dvh)] w-full max-w-lg flex-col overflow-hidden rounded border border-border bg-card text-foreground shadow-[var(--cad-shadow-overlay)] focus:outline-none [@media(max-height:500px)]:max-h-[calc(100dvh-0.5rem)]',
              className
            )
      }
    >
      {!hideHeader && (
        <div
          className={cn(
            'flex justify-between gap-4 border-b border-border [@media(max-height:500px)]:items-center [@media(max-height:500px)]:py-2',
            inlineDescription ? 'items-center px-4 py-2.5 sm:px-5' : 'items-start px-5 py-4'
          )}
        >
          <div
            className={cn(
              'min-w-0 flex-1',
              inlineDescription && 'flex flex-wrap items-baseline gap-x-2 gap-y-0.5'
            )}
          >
            {/* Blatt- und Dialogtitel: 16 px, 600, Satzschreibung — nicht mono,
                nicht 24 px (Planer-Regel 2). */}
            <h2 id={titleId} className="text-md font-semibold break-words text-foreground">
              {title}
            </h2>
            {description && (
              /* Die Erklärung bleibt vollständig lesbar. Ein Abschneiden auf
                 zwei Zeilen hat im BOM-Dialog genau den Satz verschluckt, der
                 die Freigabe begründet — Regel „Kopf kurz halten" gilt für
                 selbst geschriebene Texte, nicht für Pflichtangaben. */
              <p
                id={descriptionId}
                className={cn(
                  'planner-dialog__description text-sm break-words text-muted-foreground',
                  !inlineDescription && 'mt-1'
                )}
              >
                {description}
              </p>
            )}
          </div>
          {showClose && (
            <button
              type="button"
              onClick={onClose}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              aria-label={closeLabel}
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
      )}
      {children}
    </div>
  );

  const content = backdropButtonClassName ? (
    backdropClassName ? (
      <div ref={wrapperRef} className={backdropClassName}>
        <button
          ref={backdropButtonRef}
          type="button"
          tabIndex={-1}
          className={backdropButtonClassName}
          aria-label={backdropLabel ?? 'Dialog schließen'}
          onClick={() => {
            if (closeOnBackdrop) onClose();
          }}
        />
        {panelNode}
      </div>
    ) : (
      <>
        <button
          ref={backdropButtonRef}
          type="button"
          tabIndex={-1}
          className={backdropButtonClassName}
          aria-label={backdropLabel ?? 'Dialog schließen'}
          onClick={() => {
            if (closeOnBackdrop) onClose();
          }}
        />
        {panelNode}
      </>
    )
  ) : (
    // Backdrop-Klick ist nur ein Zeiger-Shortcut; der tastaturzugängliche Weg
    // ist Escape (onKeyDown) plus Focus-Trap — das Dialog-Pattern (WAI-APG).
    // Das a11y-Gate darüber liegt bei axe (tests/e2e/a11y.spec.ts).
    <div
      ref={wrapperRef}
      className={
        backdropClassName ??
        'planner-dialog-backdrop fixed inset-0 z-sheet flex items-center justify-center bg-scrim p-4 [@media(max-height:500px)]:p-1'
      }
      onMouseDown={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) onClose();
      }}
    >
      {panelNode}
    </div>
  );

  if (portalContainer === null) {
    return content;
  }

  const target = portalContainer ?? (typeof document !== 'undefined' ? document.body : null);
  if (!target) return null;

  // Portal an `document.body` (Standard) oder an das explizit angegebene Ziel
  // (z. B. `.planner-shell` für verankerte Blätter mit Shell-CSS-Regeln).
  return createPortal(content, target);
}
