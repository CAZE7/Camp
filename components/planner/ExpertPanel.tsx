'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { Info } from 'lucide-react';
import { usePlannerStore } from '../../store/usePlannerStore';
import { cn } from '@/lib/utils';
import { PHONE_EXPERT_OPEN_ATTRIBUTE } from './ui/breakpoints';
import type { ExpertAutoWireSummary } from './ExpertPanelDrawer';

const DynamicExpertPanelDrawer = dynamic(
  () => import('./ExpertPanelDrawer').then((mod) => mod.ExpertPanelDrawer),
  { ssr: false, loading: () => null }
);

function graphTopologyFingerprint(
  nodes: ReadonlyArray<{ id: string; type?: string }>,
  edges: ReadonlyArray<{
    id: string;
    source: string;
    target: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
  }>
) {
  return JSON.stringify({
    nodes: nodes.map((node) => `${node.id}:${node.type ?? ''}`).sort(),
    edges: edges
      .map(
        (edge) =>
          `${edge.id}:${edge.source}:${edge.sourceHandle ?? ''}>${edge.target}:${edge.targetHandle ?? ''}`
      )
      .sort(),
  });
}

export interface ExpertPanelProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  phoneSheet?: boolean;
}

export function ExpertPanel({ open, onOpenChange, phoneSheet = false }: ExpertPanelProps = {}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = open !== undefined;
  const isOpen = isControlled ? open : uncontrolledOpen;
  const [returnFocusTestId, setReturnFocusTestId] = useState<string | null>(null);
  const [autoWireSummary, setAutoWireSummary] = useState<ExpertAutoWireSummary | null>(null);
  const fabRef = useRef<HTMLButtonElement>(null);
  const shouldRestorePhoneFocusRef = useRef(false);
  const prevOpenRef = useRef(isOpen);
  const dialogId = useId();

  const setOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) {
        setUncontrolledOpen(next);
      }
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange]
  );

  const closePanel = useCallback(() => {
    if (phoneSheet) {
      shouldRestorePhoneFocusRef.current = true;
    }
    setOpen(false);
  }, [phoneSheet, setOpen]);
  const dismissAutoWireSummary = useCallback(() => setAutoWireSummary(null), []);

  const hasSelection = usePlannerStore((s) => s.selectedNodes.length > 0);
  const fabHint = hasSelection ? 'Tipps für deine Auswahl' : 'Details und Normen';

  /**
   * Merkt sich das Ergebnis der automatischen Verbindung — öffnet das Panel
   * aber NICHT mehr von selbst.
   *
   * Vorher schob sich nach „Automatisch verbinden“ das Fachwissen-Panel über
   * die rechte Planhälfte, direkt über das eben berechnete Ergebnis
   * (Ist-Befund 2026-11-10, AC-O3). Der Nutzer sieht jetzt den Plan und die
   * Meldung im Meldungsplatz; das Fachwissen öffnet nur auf ausdrücklichen
   * Ruf (Menü Hilfe, `⋯`, Hinweis in der Ansicht Prüfung).
   */
  useEffect(() => {
    const onAutoWired = (event: Event) => {
      const detail = (event as CustomEvent<{ edgeCount?: number }>).detail;
      const state = usePlannerStore.getState();
      setAutoWireSummary({
        edgeCount: Number(detail?.edgeCount) || 0,
        topology: graphTopologyFingerprint(state.nodes, state.edges),
      });
    };
    window.addEventListener('planner-auto-wired', onAutoWired);
    return () => window.removeEventListener('planner-auto-wired', onAutoWired);
  }, []);

  useEffect(() => {
    const openExpertPanel = () => {
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setReturnFocusTestId(active?.getAttribute('data-testid') ?? null);
      shouldRestorePhoneFocusRef.current = false;
      setOpen(true);
    };
    window.addEventListener('planner-open-expert-panel', openExpertPanel);
    return () => window.removeEventListener('planner-open-expert-panel', openExpertPanel);
  }, [setOpen]);

  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = isOpen;
    if (!wasOpen || isOpen || !phoneSheet || !shouldRestorePhoneFocusRef.current) return;
    shouldRestorePhoneFocusRef.current = false;

    const targetTestId = returnFocusTestId ?? 'action-help';
    const escapedTestId =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(targetTestId)
        : targetTestId.replace(/"/g, '\\"');
    const target = document.querySelector<HTMLElement>(`[data-testid="${escapedTestId}"]`);
    if (target) {
      target.focus({ preventScroll: true });
    }
  }, [isOpen, phoneSheet, returnFocusTestId]);

  return (
    <div
      data-testid="expert-panel"
      data-open={isOpen ? 'true' : 'false'}
      // Auf dem Handy ersetzt das offene Expertenblatt die Ansicht (Spec §7,
      // „genau eine Ebene“), ohne die Fußnavigation zu blockieren.
      {...{ [PHONE_EXPERT_OPEN_ATTRIBUTE]: isOpen ? 'true' : 'false' }}
      className={cn(
        // Kein `transition-all`: Ein Blatt, das seine Breite animiert, wirkt wie
        // eine Karte aus einer Marketing-Oberfläche. Bewegung gibt es nur als
        // kurzes Einblenden, damit der Blick nicht springt.
        'planner-expert-panel pointer-events-auto absolute z-sheet transition-opacity duration-150 ease-out',
        // Geschlossen: FAB unten rechts, ab md über der Statuszeile.
        // Offen: wächst nach oben (kein top+bottom-Stretch), max-h hält
        // MiniMap/Statuszeile/Bottom-Nav frei. Die CSS-Klasse ergänzt auf
        // iPhones zusätzlich die Safe-Area des Home-Indicators.
        // Nachtest Bug 18 (E2E-belegt, iPhone SE): Das offene Panel wuchs
        // von bottom-28 so weit nach oben, dass Kopfzeile samt Schließen-
        // Knopf UNTER der Werkzeugleiste verschwand (eigener Stapelkontext
        // der Canvas-Spalte) — nicht mehr schließbar. Der Rahmen ist jetzt
        // oben an der Canvas-Kante gedeckelt (top-2) und das Blatt wächst
        // darin von unten, ohne die Decke zu durchbrechen.
        isOpen
          ? phoneSheet
            ? 'planner-expert-panel--open pointer-events-auto inset-0 flex flex-col'
            : 'planner-expert-panel--open pointer-events-none top-2 right-4 bottom-28 flex w-11/12 max-w-sm flex-col justify-end md:bottom-20'
          : 'planner-expert-panel--closed right-4 bottom-20 w-auto max-w-xs md:bottom-16'
      )}
    >
      {/* Expanded Panel — lazy loaded on demand */}
      {isOpen && (
        <DynamicExpertPanelDrawer
          dialogId={dialogId}
          fabRef={fabRef}
          returnFocusTestId={returnFocusTestId}
          phoneSheet={phoneSheet}
          onClose={closePanel}
          autoWireSummary={autoWireSummary}
          onDismissAutoWireSummary={dismissAutoWireSummary}
        />
      )}

      {/* FAB Toggle Button — bewusst groß & auffällig („Fachwissen") */}
      {!isOpen && (
        <button
          ref={fabRef}
          type="button"
          onClick={() => {
            setReturnFocusTestId(null);
            shouldRestorePhoneFocusRef.current = false;
            setOpen(true);
          }}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          aria-controls={dialogId}
          className={cn(
            // L16 (Layout-Runde 27.10.2026): `bg-ink text-bone` kehrt im
            // Dunkelmodus um — `--ink` ist dort die HELLE Textfarbe und
            // `--bone` die dunkle Fläche, der Knopf leuchtete als helle
            // Kachel aus dem dunklen Canvas (Beleg lay_dark_fab.png).
            // `surface-panel` + `ink` sind in beiden Themes Fläche bzw. Text.
            'group relative flex items-center gap-2.5 rounded border border-copper bg-surface-panel py-3 pr-4 pl-3',
            'text-ink',
            'hover:border-copper hover:bg-surface-raised hover:text-ink',
            'transition-colors duration-200'
          )}
          // WCAG 2.5.3: wortgleich mit dem sichtbaren Text („&“ statt „und“).
          aria-label={`Hilfe & Fachwissen: ${fabHint} – öffnen`}
          title="Hilfe und Fachwissen öffnen"
        >
          {/* Die Auswahl wird über den Text angekündigt – ohne ablenkende Daueranimation. */}
          <span className="expert-fab__icon relative flex h-8 w-8 items-center justify-center rounded border border-copper/40 bg-copper/10 transition-colors group-hover:bg-copper/15">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-5 w-5"
            >
              <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
              <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
            </svg>
          </span>
          <span className="expert-fab__copy relative hidden flex-col items-start text-left sm:flex">
            <span className="text-sm leading-tight font-black">Hilfe &amp; Fachwissen</span>{' '}
            {/* Ebenfalls L16: `text-paper/80` ist im Dunkelmodus dunkle
                  Schrift auf dunkler Fläche — `ink-soft` bleibt in beiden
                  Themes die gedämpfte Textfarbe. */}
            <span className="text-xs leading-tight font-bold text-ink-soft">{fabHint}</span>
          </span>

          {/* Notification dot */}
          {hasSelection && (
            <span
              className="absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-surface-panel bg-oxide text-on-signal shadow-md"
              aria-hidden="true"
            >
              <Info size={12} strokeWidth={2.5} />
            </span>
          )}
        </button>
      )}
    </div>
  );
}
