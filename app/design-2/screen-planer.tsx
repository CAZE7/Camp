'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Boxes,
  Check,
  ChevronDown,
  ChevronRight,
  CircleX,
  Crosshair,
  FileStack,
  Info,
  Layers,
  Lock,
  Map as MapIcon,
  Maximize,
  Plus,
  Minus,
  Redo2,
  Ruler,
  Scan,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  Undo2,
  Wand2,
  X,
  Zap,
} from 'lucide-react';

import { CATALOG_GROUPS, PLAN_EDGES, PLAN_NODES, PLAN_SUMMARY, type PlanNode } from './planner-data';

/**
 * 12V-Planer im DS 2.0 — beurteilbar: Menüleiste, Gruppen-Werkzeugleiste,
 * Bauteilbibliothek, Blatt mit Raster/Trassen/Beschriftung, Inspector mit
 * Attributen und Verbindungen, Statusleiste. Der Zustand „Dunkelblatt“ ist die
 * optionalumgekehrte Zeichenfläche bei gleichbleibendem Chrom.
 *
 * Read-only-Studie: kein Store, kein Router, kein Validator, keine Rechnung.
 * Die Trassen sind die Studienanordnung aus `planner-data.ts`.
 */

const MODES = [
  { id: 'planung', label: 'Planung', icon: Layers },
  { id: 'physisch', label: 'Physisch', icon: MapIcon },
  { id: 'pruefung', label: 'Prüfung', icon: ShieldCheck },
] as const;

export function PlanerScreen() {
  const [selectedId, setSelectedId] = useState<string>('battery-1');
  const [darkCanvas, setDarkCanvas] = useState(false);
  const [mode, setMode] = useState<string>('planung');
  const [gridOn, setGridOn] = useState(true);
  const [snapOn, setSnapOn] = useState(true);
  const [empty, setEmpty] = useState(false);
  const [query, setQuery] = useState('');
  const [zoom, setZoom] = useState(100);
  const [cursor, setCursor] = useState({ x: 688, y: 144 });
  const canvasRef = useRef<HTMLDivElement>(null);
  const [dialog, setDialog] = useState<'none' | 'autowire' | 'hint'>('none');
  /* Schmal ist der Inspector ein Overlay — auf dem Telefon öffnet die Auswahl, nicht die Breite. */
  const [inspectOpen, setInspectOpen] = useState(false);

  /* Einpassen beim Öffnen: das Blatt füllt die Zeichenfläche, Chrome bleibt stehen. */
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const fit = () => {
      const spare = 24;
      const scale = Math.min(
        1,
        (el.clientWidth - spare) / (PLAN_SUMMARY.sheet.width + 16),
        (el.clientHeight - spare) / (PLAN_SUMMARY.sheet.height + 16)
      );
      setZoom(Math.max(40, Math.round((scale * 100) / 4) * 4));
      setCursor({ x: 688, y: 144 });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const selected = PLAN_NODES.find((node) => node.id === selectedId) ?? null;
  const connections = useMemo(
    () => PLAN_EDGES.filter((edge) => edge.from === selectedId || edge.to === selectedId),
    [selectedId]
  );

  const catalog = CATALOG_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) =>
        query === '' ||
        item.name.toLowerCase().includes(query.toLowerCase()) ||
        item.meta.toLowerCase().includes(query.toLowerCase())
    ),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="d2-app" data-ds2="planer-shell">
      {/* Menüleiste */}
      <div className="d2-menu">
        <span className="d2-menu__brand">
          <span className="d2-mark__glyph" aria-hidden="true">
            12
          </span>
          Camper-Solaranlage
          <span className="d2-chip d2-chip--signal" title="Studienzustand: ungespeicherte Änderung">
            <span className="d2-chip__glyph" aria-hidden="true" />
            geändert
          </span>
        </span>
        <nav className="d2-menu__file" aria-label="Anwendungsmenü">
          {['Datei', 'Bearbeiten', 'Ansicht', 'Werkzeuge', 'Plan', 'Hilfe'].map((entry) => (
            <button key={entry} type="button">
              {entry}
            </button>
          ))}
        </nav>
        <div className="d2-menu__readout">
          <span>
            {PLAN_SUMMARY.nodes} Bauteile · {PLAN_SUMMARY.edges} Leitungen
          </span>
          <span className="d2-statusbar__sep">|</span>
          <span style={{ color: 'var(--d2-caution)' }}>1 Modellhinweis</span>
        </div>
      </div>

      {/* Werkzeugleiste */}
      <div className="d2-tools">
        <div className="d2-tool-group">
          <button type="button" className="d2-tool" aria-pressed="true">
            <Scan size={15} aria-hidden="true" />
            Auswahl
          </button>
          <button type="button" className="d2-tool">
            <Crosshair size={15} aria-hidden="true" />
            Fadenkreuz
          </button>
        </div>
        <div className="d2-tool-group">
          <button type="button" className="d2-tool">
            <Plus size={15} aria-hidden="true" />
            Bauteil
          </button>
          <button type="button" className="d2-tool">
            <Zap size={15} aria-hidden="true" />
            Leitung
          </button>
        </div>
        <div className="d2-tool-group">
          <button type="button" className="d2-tool" disabled>
            <Undo2 size={15} aria-hidden="true" />
          </button>
          <button type="button" className="d2-tool">
            <Redo2 size={15} aria-hidden="true" />
          </button>
        </div>
        <div className="d2-tool-group">
          <button
            type="button"
            className="d2-btn d2-btn--primary d2-btn--sm"
            onClick={() => setDialog('autowire')}
          >
            <Wand2 size={15} aria-hidden="true" />
            Automatisch verbinden
          </button>
          <button
            type="button"
            className="d2-btn d2-btn--secondary d2-btn--sm"
            onClick={() => setDialog('hint')}
          >
            <FileStack size={15} aria-hidden="true" />
            Stückliste
          </button>
        </div>
        <div className="d2-tool-group">
          <button type="button" className="d2-tool" aria-pressed={gridOn} onClick={() => setGridOn(!gridOn)}>
            <Ruler size={15} aria-hidden="true" />
            Raster
          </button>
          <button type="button" className="d2-tool" aria-pressed={snapOn} onClick={() => setSnapOn(!snapOn)}>
            <Lock size={15} aria-hidden="true" />
            Einrasten
          </button>
          <button
            type="button"
            className="d2-tool"
            aria-pressed={darkCanvas}
            onClick={() => setDarkCanvas(!darkCanvas)}
          >
            <Sparkles size={15} aria-hidden="true" />
            Dunkelblatt
          </button>
        </div>
        <div className="d2-tool-group" style={{ marginLeft: 'auto', borderRight: 0 }}>
          <div className="d2-tabs" role="tablist" aria-label="Ansichtsmodus">
            {MODES.map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={mode === entry.id}
                onClick={() => setMode(entry.id)}
              >
                <entry.icon size={13} aria-hidden="true" style={{ display: 'inline', marginRight: 4 }} />
                {entry.label}
              </button>
            ))}
          </div>
          <button type="button" className="d2-tool" aria-label="Einstellungen">
            <Settings2 size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Körper: Bibliothek | Blatt | Inspector */}
      <div className="d2-app__body">
        <aside className="d2-rail" aria-label="Bauteilbibliothek">
          <div className="d2-rail__head">
            <span className="d2-eyebrow">Katalog</span>
            <span className="d2-micro d2-mono-id">
              {catalog.reduce((sum, g) => sum + g.items.length, 0)} Treffer
            </span>
          </div>
          <label className="d2-rail__search">
            <Search size={14} aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Bauteil suchen"
              aria-label="Bauteil suchen"
            />
            <span className="d2-part__key">/</span>
          </label>
          <div className="d2-rail__list">
            {catalog.length === 0 ? (
              <p className="d2-micro" style={{ padding: 'var(--d2-s-3)', color: 'var(--d2-ink-3)' }}>
                Kein Bauteil passt zu „{query}“.
              </p>
            ) : (
              catalog.map((group) => (
                <div className="d2-cat" key={group.name}>
                  <button type="button" className="d2-cat__head">
                    <ChevronDown size={13} aria-hidden="true" />
                    {group.name}
                    <span className="d2-cat__count">{group.items.length}</span>
                  </button>
                  <div className="d2-cat__items">
                    {group.items.map((item) => (
                      <button type="button" className="d2-part" key={item.id} data-ds2="catalog-item">
                        <span className="d2-part__glyph" aria-hidden="true">
                          <Boxes size={14} />
                        </span>
                        <span style={{ minWidth: 0 }}>
                          <span className="d2-part__name">{item.name}</span>
                          <span className="d2-part__meta">{item.meta}</span>
                        </span>
                        <span className="d2-part__key">{item.key}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>

        <div className="d2-canvaswrap">
          <div className="d2-canvasbar">
            <h1 className="d2-canvasbar__title">{PLAN_SUMMARY.title}</h1>
            <span className="d2-statusbar__sep">|</span>
            <span>Blatt A3 · Raster 16 mm</span>
            <div className="d2-canvasbar__right">
              <span className="d2-chip">
                <Info size={12} aria-hidden="true" />
                {PLAN_SUMMARY.assumedLengths} Leitungslängen sind Annahmen
              </span>
              <span className="d2-chip" title="Read-only-Studie ohne elektrische Validierung">
                UI-Studie
              </span>
              <button
                type="button"
                className="d2-btn d2-btn--ghost d2-btn--sm d2-only-narrow"
                onClick={() => setInspectOpen(true)}
              >
                Eigenschaften
              </button>
              <button
                type="button"
                className="d2-btn d2-btn--ghost d2-btn--sm"
                onClick={() => setEmpty(!empty)}
                title="Studiensteuerung, kein Produktwerkzeug"
              >
                {empty ? 'Plan zeigen' : 'Leerzustand'}
              </button>
            </div>
          </div>

          <div
            ref={canvasRef}
            className="d2-canvas"
            data-canvas={darkCanvas ? 'dark' : 'light'}
            data-ds2="canvas"
            onMouseMove={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              setCursor({
                x: Math.round(event.clientX - rect.left),
                y: Math.round(event.clientY - rect.top),
              });
            }}
          >
            {empty ? (
              <div style={{ padding: 'var(--d2-s-12) var(--d2-s-6)' }}>
                <div className="d2-empty">
                  <FileStack size={22} aria-hidden="true" style={{ color: 'var(--d2-ink-3)' }} />
                  <span className="d2-empty__title">Leerer Plan</span>
                  <span className="d2-empty__hint">
                    Bauteil aus dem Katalog ziehen oder Vorlage laden. Blatt, Raster und Statusleiste bleiben
                    an ihrer Stelle — der leere Zustand verschiebt nichts.
                  </span>
                  <button
                    type="button"
                    className="d2-btn d2-btn--primary d2-btn--sm"
                    onClick={() => setEmpty(false)}
                  >
                    Vorlage laden
                  </button>
                </div>
              </div>
            ) : (
              <div
                style={{
                  width: Math.round(((PLAN_SUMMARY.sheet.width + 16) * zoom) / 100),
                  height: Math.round(((PLAN_SUMMARY.sheet.height + 16) * zoom) / 100),
                }}
              >
                <div
                  className="d2-canvas__sheet"
                  style={{
                    width: PLAN_SUMMARY.sheet.width + 16,
                    height: PLAN_SUMMARY.sheet.height + 16,
                    transform: `scale(${zoom / 100})`,
                  }}
                >
                  <PlanSheet
                    selectedId={selectedId}
                    onSelect={setSelectedId}
                    onInspect={() => setInspectOpen(true)}
                    gridOn={gridOn}
                    mode={mode}
                  />
                </div>
              </div>
            )}

            {!empty ? (
              <>
                <div className="d2-overview" aria-hidden="true">
                  <div className="d2-overview__head">
                    <span>Übersicht</span>
                    <span>{zoom} %</span>
                  </div>
                  <svg
                    viewBox={`0 0 ${PLAN_SUMMARY.sheet.width} ${PLAN_SUMMARY.sheet.height}`}
                    style={{ display: 'block', width: '100%' }}
                  >
                    {PLAN_EDGES.map((edge) => (
                      <path
                        key={edge.id}
                        className={`d2-wire d2-wire--${edge.wire}`}
                        d={edge.path}
                        strokeWidth="6"
                        strokeDasharray={edge.assumed ? '8 6' : undefined}
                      />
                    ))}
                    {PLAN_NODES.map((node) => (
                      <rect
                        key={node.id}
                        x={node.x}
                        y={node.y}
                        width={node.w}
                        height={node.h}
                        rx="6"
                        fill={node.id === selectedId ? 'var(--d2-ink)' : 'var(--d2-edge)'}
                        opacity="0.85"
                      />
                    ))}
                  </svg>
                </div>

                <div className="d2-hud d2-hud--zoom" role="group" aria-label="Zoom">
                  <button
                    type="button"
                    aria-label="Vergrößern"
                    onClick={() => setZoom((z) => Math.min(140, z + 20))}
                  >
                    <Plus size={15} />
                  </button>
                  <button
                    type="button"
                    aria-label="Verkleinern"
                    onClick={() => setZoom((z) => Math.max(60, z - 20))}
                  >
                    <Minus size={15} />
                  </button>
                  <button type="button" aria-label="Einpassen" onClick={() => setZoom(100)}>
                    <Maximize size={15} />
                  </button>
                  <span className="d2-hud__read">{zoom} %</span>
                </div>
              </>
            ) : null}

            {dialog === 'autowire' ? (
              <div className="d2-dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-auto">
                <div className="d2-dialog__box">
                  <div className="d2-dialog__head">
                    <h2 className="d2-h3" id="dlg-auto" style={{ margin: 0 }}>
                      Automatisch verbinden
                    </h2>
                    <button
                      type="button"
                      className="d2-tool"
                      aria-label="Schließen"
                      onClick={() => setDialog('none')}
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="d2-dialog__body">
                    Die Studie löst keine Verbindung und rechnet nicht. Das Blatt zeigt den Zustand, nachdem
                    das Produktwerkzeug gearbeitet hätte: Bauteile gruppiert, Trassen orthogonal, Längen als
                    Annahme markiert.
                  </div>
                  <div className="d2-dialog__foot">
                    <button
                      type="button"
                      className="d2-btn d2-btn--secondary d2-btn--sm"
                      onClick={() => setDialog('none')}
                    >
                      Abbrechen
                    </button>
                    <button
                      type="button"
                      className="d2-btn d2-btn--primary d2-btn--sm"
                      onClick={() => setDialog('none')}
                    >
                      <Check size={15} aria-hidden="true" />
                      Zustand ansehen
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {dialog === 'hint' ? (
              <div
                className="d2-overlay-card"
                style={{ right: 'var(--d2-s-3)', top: 'var(--d2-s-3)', width: 288 }}
              >
                <div className="d2-eyebrow">Stückliste — Studienstand</div>
                {PLAN_NODES.slice(0, 4).map((node) => (
                  <div className="d2-attr" key={node.id}>
                    <b>{node.label}</b>
                    <span>{node.code}</span>
                  </div>
                ))}
                <button
                  type="button"
                  className="d2-btn d2-btn--ghost d2-btn--sm"
                  onClick={() => setDialog('none')}
                >
                  Schließen
                </button>
              </div>
            ) : null}
          </div>
        </div>

        <Inspector
          node={selected}
          connections={connections}
          open={inspectOpen}
          onClose={() => setInspectOpen(false)}
          onClear={() => setSelectedId('')}
          darkCanvas={darkCanvas}
        />
      </div>

      <div className="d2-statusbar">
        <span>
          x {cursor.x} · y {cursor.y}
        </span>
        <span className="d2-statusbar__sep">|</span>
        <b>
          {PLAN_SUMMARY.nodes} Bauteile · {PLAN_SUMMARY.edges} Leitungen
        </b>
        <span className="d2-statusbar__sep">|</span>
        <span>12 V / 230 V</span>
        <span className="d2-statusbar__sep">|</span>
        <span>Raster 16 mm</span>
        <span className="d2-statusbar__sep">|</span>
        <span>Zoom {zoom} %</span>
        <span className="d2-statusbar__sep">|</span>
        <span>{snapOn ? 'Snap aktiv' : 'Snap aus'}</span>
        <div className="d2-statusbar__right">
          <span data-tone="caution">{PLAN_SUMMARY.assumedLengths} Annahmen</span>
          <span className="d2-statusbar__sep">|</span>
          <span>Zeichenfläche {darkCanvas ? 'dunkel' : 'hell'}</span>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- Blatt */

function PlanSheet({
  selectedId,
  onSelect,
  onInspect,
  gridOn,
  mode,
}: {
  selectedId: string;
  onSelect: (id: string) => void;
  onInspect: () => void;
  gridOn: boolean;
  mode: string;
}) {
  return (
    <>
      <svg
        width={PLAN_SUMMARY.sheet.width}
        height={PLAN_SUMMARY.sheet.height}
        viewBox={`0 0 ${PLAN_SUMMARY.sheet.width} ${PLAN_SUMMARY.sheet.height}`}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none', display: 'block' }}
        aria-hidden="true"
      >
        {PLAN_EDGES.map((edge) => (
          <path
            key={edge.id}
            id={`wire-${edge.id}`}
            className={[
              'd2-wire',
              `d2-wire--${edge.wire}`,
              edge.from === selectedId || edge.to === selectedId ? 'd2-wire--selected' : '',
            ].join(' ')}
            d={edge.path}
          />
        ))}
      </svg>

      <span className="d2-annot" style={{ left: 48, top: 24 }}>
        Gruppe 01 · Quelle und Ladung
      </span>
      <span className="d2-annot" style={{ left: 48, top: 216 }}>
        Gruppe 02 · Speicher und Messung
      </span>
      <span className="d2-annot" style={{ left: 840, top: 408 }}>
        {mode === 'pruefung'
          ? 'Prüfung: 1 Hinweis, keine Validierung'
          : 'Trassen: orthogonal, 1 Querung gebrückt'}
      </span>

      {PLAN_EDGES.map((edge) => (
        <span
          key={edge.id}
          className={`d2-edgelabel ${edge.assumed ? 'd2-edgelabel--assumed' : ''}`}
          style={{ left: edge.label.x, top: edge.label.y }}
          data-ds2="edge-label"
        >
          {edge.text}
        </span>
      ))}

      {PLAN_NODES.map((node) => (
        <NodeCard
          key={node.id}
          node={node}
          selected={node.id === selectedId}
          onSelect={onSelect}
          onInspect={onInspect}
        />
      ))}

      {gridOn ? (
        <span className="d2-annot" style={{ left: 840, top: 24 }}>
          16-mm-Raster
        </span>
      ) : null}
    </>
  );
}

function NodeCard({
  node,
  selected,
  onSelect,
  onInspect,
}: {
  node: PlanNode;
  selected: boolean;
  onSelect: (id: string) => void;
  onInspect: () => void;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      onClick={() => {
        onSelect(node.id);
        onInspect();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect(node.id);
          onInspect();
        }
      }}
      className={`d2-node ${selected ? 'd2-node--selected' : ''}`}
      data-ds2="planer-node"
      style={{ left: node.x, top: node.y, width: node.w, height: node.h }}
    >
      <span className="d2-port d2-port--in d2-port--plus" aria-hidden="true" />
      <span className="d2-port d2-port--out d2-port--minus" aria-hidden="true" />
      <span className="d2-node__head">
        <span className="d2-node__code" data-ds2="planer-node-id">
          {node.code}
        </span>
        <span className="d2-node__kind">{node.group}</span>
        <span className="d2-node__status" data-status={statusOf(node)} aria-label={statusOf(node)} />
      </span>
      <span className="d2-node__body">
        <span className="d2-node__name" data-ds2="planer-node-name">
          {node.label}
        </span>
        <span className="d2-node__row">
          <span>{node.values[0] ?? node.group}</span>
          <span>{node.values[1] ?? node.code}</span>
        </span>
      </span>
    </div>
  );
}

/** Studiensicht: Status ist ein UI-Zustand, kein elektrisches Urteil. */
function statusOf(node: PlanNode): 'ok' | 'caution' | 'idle' {
  if (node.type === 'consumer') return 'caution';
  if (node.id === 'battery-1') return 'ok';
  return 'idle';
}

/* ---------------------------------------------------------- Inspector */

function Inspector({
  node,
  connections,
  onClear,
  onClose,
  open,
  darkCanvas,
}: {
  node: PlanNode | null;
  connections: typeof PLAN_EDGES;
  onClear: () => void;
  onClose: () => void;
  open: boolean;
  darkCanvas: boolean;
}) {
  return (
    <aside className="d2-inspect" data-open={open ? 'true' : 'false'} aria-label="Eigenschaften">
      <div className="d2-inspect__head">
        <span className="d2-eyebrow">Inspector</span>
        <span className="d2-chip d2-chip--signal">
          <span className="d2-chip__glyph" aria-hidden="true" />
          {node ? node.code : 'Keine Auswahl'}
        </span>
        {node ? (
          <button
            type="button"
            className="d2-tool"
            style={{ marginLeft: 'auto' }}
            onClick={() => {
              onClear();
              onClose();
            }}
            aria-label="Auswahl aufheben"
          >
            <X size={15} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div className="d2-inspect__body">
        {!node ? (
          <div style={{ padding: 'var(--d2-s-4)' }}>
            <div className="d2-empty">
              <CircleX size={20} aria-hidden="true" style={{ color: 'var(--d2-ink-3)' }} />
              <span className="d2-empty__title">Nichts ausgewählt</span>
              <span className="d2-empty__hint">
                Bauteil auf dem Blatt anklicken. Der Inspector behält seine Breite, egal was ausgewählt ist.
              </span>
            </div>
          </div>
        ) : (
          <>
            <section className="d2-section">
              <button type="button" className="d2-section__head">
                <ChevronRight size={13} aria-hidden="true" />
                Eigenschaften
                <span className="d2-count">{node.values.length + 2}</span>
              </button>
              <div className="d2-section__body">
                <div className="d2-attr">
                  <b>Bezeichnung</b>
                  <span>{node.label}</span>
                </div>
                <div className="d2-attr">
                  <b>Kennung</b>
                  <span>{node.id}</span>
                </div>
                <div className="d2-attr">
                  <b>Gruppe</b>
                  <span>{node.group}</span>
                </div>
                {node.values.map((value, index) => (
                  <div className="d2-attr" key={value}>
                    <b>{index === 0 ? 'Wert 1' : 'Wert 2'}</b>
                    <span>{value}</span>
                  </div>
                ))}
                <div className="d2-attr">
                  <b>Nennstrom anpassen</b>
                  <input type="text" defaultValue="20" inputMode="decimal" aria-label="Nennstrom anpassen" />
                </div>
              </div>
            </section>

            <section className="d2-section">
              <button type="button" className="d2-section__head">
                <ChevronRight size={13} aria-hidden="true" />
                Verbindungen
                <span className="d2-count">{connections.length}</span>
              </button>
              <div className="d2-section__body">
                {connections.length === 0 ? (
                  <p className="d2-caption" style={{ margin: 0 }}>
                    Diese Studie zeigt das Blatt read-only; die Verbindungstabelle bleibt leer.
                  </p>
                ) : (
                  connections.map((edge) => (
                    <div className="d2-attr" key={edge.id}>
                      <b>
                        {edge.from === node.id ? edge.toLabel : edge.fromLabel}
                        {edge.assumed ? ' *' : ''}
                      </b>
                      <span>
                        {edge.crossSection ? `${String(edge.crossSection).replace('.', ',')} mm²` : '—'}
                        {edge.fuse ? ` · ${edge.fuse} A` : ''}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="d2-section">
              <button type="button" className="d2-section__head">
                <TriangleAlert size={13} aria-hidden="true" />
                Hinweise
                <span className="d2-count">1</span>
              </button>
              <div className="d2-section__body">
                <div className="d2-issue d2-issue--caution">
                  <TriangleAlert size={16} aria-hidden="true" style={{ color: 'var(--d2-caution)' }} />
                  <span>
                    <span className="d2-issue__rule">MOD-01</span>
                    <br />
                    Leitungslängen in der Vorlage sind Annahmen. Im Produkt prüft der Validator — hier nicht.
                  </span>
                </div>
                <div className="d2-issue">
                  <Info size={16} aria-hidden="true" style={{ color: 'var(--d2-ink-3)' }} />
                  <span>
                    <span className="d2-issue__rule">UI-STUDIE</span>
                    <br />
                    Schale und Inspector sind Designansichten; kein Speichern, keine Validierung, kein
                    Routing.
                  </span>
                </div>
              </div>
            </section>
          </>
        )}
      </div>

      <div
        className="d2-inspect__head"
        style={{ borderTop: '1px solid var(--d2-hair)', borderBottom: 0, whiteSpace: 'nowrap' }}
      >
        <span className="d2-micro d2-mono-id" style={{ color: 'var(--d2-ink-3)' }}>
          Blatt {darkCanvas ? 'dunkel' : 'hell'} · Chrome hell
        </span>
        <button
          type="button"
          className="d2-btn d2-btn--secondary d2-btn--sm"
          style={{ marginLeft: 'auto', flexShrink: 0 }}
        >
          Fixieren
        </button>
      </div>
    </aside>
  );
}
