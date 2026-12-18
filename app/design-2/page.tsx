import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Check, CircleAlert, Info, TriangleAlert } from 'lucide-react';

import { DESIGN_2_FACTS, DESIGN_2_SCREENS, DESIGN_2_VIEWPORTS } from './model';
import { chainHeader, contrastChain, contrastVersus, hexFor, unresolvedTokens } from './token-source';

/**
 * DS 2.0 · Systemtafel — die Entscheidungen, an denen die vier Seiten gemessen
 * werden: Farb- und Kontrastsystem, Typografie, Raster, Kanten, Zustände,
 * Responsive-Verhalten, Verhältnis zu A/B/C und offene Punkte.
 *
 * Die Tafel zeigt keine abgeschriebenen Werte: Die Fläche kommt über `data-tok`
 * aus `ds2.css`, der gedruckte Hexwert und jede Kontrastkette werden beim Build
 * aus demselben Stylesheet berechnet (`token-source.ts`). Ein Farbliteral liegt
 * hier nicht, und die Tafel kann nicht von ihren Tokens ablaufen
 * (Wächter: `app/design-2/ds2.test.ts`).
 */

export const metadata: Metadata = {
  title: 'DS 2.0 Werkbank — Vorschlag zur visuellen Freigabe',
  description:
    'Isolierter Prototyp des vorgeschlagenen Designsystems für Camp: Light Workspace, optionales Dunkelblatt, ein Akzent. Vorschlag, keine Produktfreigabe.',
  robots: { index: false, follow: false },
};

const SURFACES = [
  { tok: 'canvas', token: '--d2-canvas', use: 'Seitengrund, Umfeld des Blatts' },
  { tok: 'panel', token: '--d2-panel', use: 'Kopf, Leisten, Katalog, Status' },
  { tok: 'raised', token: '--d2-raised', use: 'Felder, Karten, Popover, Inspector' },
  { tok: 'recess', token: '--d2-recess', use: 'Tabellenkopf, Rinne, Maßband' },
  { tok: 'hover', token: '--d2-hover', use: 'Rückmeldung auf Zeile und Knopf' },
  { tok: 'selected', token: '--d2-selected', use: 'Auswahl in Liste und Katalog' },
  { tok: 'dc-bg', token: '--d2-dc-bg', use: 'Dunkelblatt — nur die Zeichenfläche' },
] as const;

/** Messgrund ist immer raised · canvas · panel — die Kette rechnet `token-source`. */
const INK_BGS = ['raised', 'canvas', 'panel'] as const;

const INK = [
  { tok: 'ink', token: '--d2-ink', use: 'Werte, Überschriften, Auswahloutline' },
  { tok: 'ink-2', token: '--d2-ink-2', use: 'UI-Text, Erläuterung, Hinweis' },
  { tok: 'ink-3', token: '--d2-ink-3', use: 'Meta, Labels, Maßband, Einheiten' },
] as const;

const SIGNALS = [
  {
    tok: 'oxide',
    token: '--d2-oxide',
    form: 'Linie + Fläche',
    use: 'Ein Akzent: Primäraktion, Fokus, Aktiv',
  },
  { tok: 'ok', token: '--d2-ok', form: 'Kreis', use: 'In Ordnung — nie als Knopffläche' },
  { tok: 'caution', token: '--d2-caution', form: 'Dreieck', use: 'Annahme, Grenze, Modellhinweis' },
  { tok: 'fault', token: '--d2-fault', form: 'Kreis mit Kreuz', use: 'Unzulässig, Falscheingabe' },
  { tok: 'info', token: '--d2-info', form: 'i in Linie', use: 'Neutral — Blau bleibt die AC-Leitung' },
] as const;

/* `bg` ist die Fläche, `need` der Anspruch; der gemessene Wert rechnet sich. */
const LINES = [
  {
    name: 'haare',
    spec: '1 px · hair',
    fg: 'hair',
    bg: 'raised',
    need: 'dekorativ',
    use: 'Trenner zwischen Zeilen und Zonen',
  },
  {
    name: 'kante',
    spec: '1 px · edge',
    fg: 'edge',
    bg: 'raised',
    need: '≥ 3:1',
    use: 'Bedienkante von Feld, Knopf und Selektion',
  },
  {
    name: 'kante-2',
    spec: '1 px · edge-2',
    fg: 'edge-2',
    bg: 'raised',
    need: '≥ 4,5:1',
    use: 'Feldrand im Ruhezustand, Kopfzeile',
  },
  {
    name: 'wahl',
    spec: '2 px outline · ink',
    fg: 'ink',
    bg: 'raised',
    need: '≥ 15:1',
    use: 'Auswahl auf dem Blatt — Form statt Farbe',
  },
] as const;

/** Kein Token der Tafel darf ungelöst bleiben: lieber Buildfehler als Blindwert. */
const UNGELÖSTE_TOKENS = unresolvedTokens([
  ...SURFACES.map((row) => row.tok),
  ...INK.map((row) => row.tok),
  ...SIGNALS.map((row) => row.tok),
  ...LINES.map((row) => row.fg),
  ...LINES.map((row) => row.bg),
]);
if (UNGELÖSTE_TOKENS.length > 0) {
  throw new Error(`Systemtafel: Tokens ohne Wert in ds2.css: ${UNGELÖSTE_TOKENS.join(', ')}`);
}

const TYPE = [
  { role: 'Micro', size: '12 / 16', px: 12, use: 'Labels, Chips, Maßband, Tabellenkopf in Versalien' },
  { role: 'Caption', size: '13 / 20', px: 13, use: 'Meta, Hinweistexte, dichte Tabellenzellen' },
  { role: 'UI', size: '14 / 20', px: 14, use: 'Grundtext der Werkzeuge, Knöpfe, Inspector' },
  { role: 'Body', size: '16 / 26', px: 16, use: 'Fließtext der Ratgeber, Wert in Eingabefeldern' },
  { role: 'Lead', size: '18 / 28', px: 18, use: 'Einleitung unter der H1, nur Redaktion' },
  { role: 'H3', size: '16 / 24 · 600', px: 16, use: 'Blattüberschrift, Dialogtitel, Gruppenkopf' },
  { role: 'H2', size: '20 / 28 · 600', px: 20, display: true, use: 'Abschnitt der Redaktion, Outfit' },
  { role: 'H1', size: '24 · 28 · 32', px: 28, display: true, use: 'Seitentitel nach Breite, Outfit' },
] as const;

const SPACES = [4, 8, 12, 16, 20, 24, 32, 48, 64] as const;

const STATE_MATRIX = [
  {
    zustand: 'Hover',
    mittel: 'fläche → hover · kante → edge-2',
    regel: 'Nur Fläche und Kante ändern sich, niemals die Position.',
  },
  {
    zustand: 'Fokus',
    mittel: 'outline 2 px oxide · offset 2 px',
    regel: 'Tastaturfokus ist auf heller wie dunkler Fläche sichtbar; Outline verschiebt nichts.',
  },
  {
    zustand: 'Aktiv',
    mittel: 'translateY(1 px) · dunklere stufe',
    regel: 'Knöpfe sinken 1 px, Werkzeugknöpfe und Zeilen bleiben stehen.',
  },
  {
    zustand: 'Ausgewählt',
    mittel: 'outline 2 px ink · fläche selected',
    regel: 'Auf dem Blatt entscheidet die Form — Oxid wäre von einer Plusleitung nicht zu unterscheiden.',
  },
  {
    zustand: 'Deaktiviert',
    mittel: 'fläche recess · kante hair · text ink-3',
    regel: 'Kein opacity-Dimmen: der Text bleibt gemessen ≥ 4,5:1.',
  },
  {
    zustand: 'Fehler',
    mittel: 'kante fault · tint · ikon · text',
    regel: 'Die Meldung nennt das Feld und ersetzt den Hinweis, statt ihn zu verdoppeln.',
  },
  {
    zustand: 'Warnung',
    mittel: 'kante caution · tint · dreieck',
    regel: 'Annahmen und Grenzen sind Hinweise mit Form — nie rote Alarme.',
  },
  {
    zustand: 'Erfolg',
    mittel: 'kante ok · tint · haken',
    regel: 'Erfolg ist kurz: Zeichen am Feld, kein Banner, das das Blatt verschiebt.',
  },
  {
    zustand: 'Laden',
    mittel: 'skeleton in recess',
    regel: 'Skeleton statt Zähleranimation — Zahlen erscheinen fertig, nicht gezählt.',
  },
  {
    zustand: 'Leer',
    mittel: '1 px dashed edge · fläche panel',
    regel: 'Der Leerzustand zeigt, wohin der Inhalt kommt: gleiche Höhe wie der gefüllte.',
  },
] as const;

const BREAKPOINTS = [
  {
    name: '1440 × 900',
    verhalten:
      'Planer drei Spalten: Katalog 288 · Blatt frei · Inspector 320. Redaktion 1216 mit Gliederungsschiene 260, Rechner drei Kolumnen.',
  },
  {
    name: '1024 × 768',
    verhalten:
      'Inspector wird Slide-over, Katalog bleibt 288. Rechner zwei Kolumnen, Zustandsgitter darunter.',
  },
  {
    name: '768 × 1024',
    verhalten:
      'Gliederung als zweispaltiges Linkraster über dem Text; Lesespalte bleibt linksbündig. Planer: Katalog als Band, Blatt scrollt seitlich.',
  },
  {
    name: '390 × 844',
    verhalten:
      'Ein Strang, Kopf 56, Schnellnavigation 56 am unteren Rand, Blatt seitlich scrollbar mit Maßstabshinweis.',
  },
] as const;

const COMPARE = [
  {
    key: 'A',
    name: 'Restrained Industrial',
    uebernommen: [
      'Ruhige Hierarchie und Lesefluss auf redaktionellen Seiten',
      'Feine Linien statt Kartengelände',
      'Zurückhaltender Signalton statt Bunt',
    ],
    anders: [
      'Kein warmes Papier — kühles Neutral, damit Zahlen nicht vergilben',
      'Oxid bleibt Markenakzent statt neuer Ziegelfarbe',
      'Werkzeuge bleiben bei 12–14 px Dichte statt editorialer Luft',
    ],
  },
  {
    key: 'B',
    name: 'Engineering Workshop',
    uebernommen: [
      'Technische Metadaten: Kennungen, Koordinaten, Maßstäbe',
      'Als Arbeitsfläche ausdrücklich markierte Bereiche',
      'Präsenze Zustände an Feld, Bauteil und Inspector',
    ],
    anders: [
      'Chrome bleibt hell — Lektüre und Rechner nicht durchgehend dunkel',
      'Dunkel nur das Blatt, umschaltbar (Dunkelblatt)',
      'Kein Bernstein-Akzent: ein Oxid in hell und dunkel',
    ],
  },
  {
    key: 'C',
    name: 'Light Industrial',
    uebernommen: ['Helle, offene Flächen für den Einstieg', 'Leichte Orientierung ohne Werkzeuglärm'],
    anders: [
      'Weniger Luft in Werkzeugen: 4-px-Raster statt großzügiger Abstände',
      'Kein zweiter Akzent (Petrol) neben Oxid',
      'Tabellen und Fluchtlinien statt großer Karten',
    ],
  },
  {
    key: 'W',
    name: 'Werkbank (Vorschlag)',
    now: true,
    uebernommen: [
      'Light Workspace aus kühlem Neutral mit genau einem Oxid-Akzent',
      'CAD-Signale: Nummerierung, Maßband, Kennung, Statusleiste',
      'Zustände als festes Vokabular, kontrastgemessen',
    ],
    anders: [
      'Dunkelblatt nur für die Zeichenfläche, nicht für das Produkt',
      'Zahlen in Tabellen mit rechtem Abschluss, Karten nur für Bediengruppen',
      'Ein Schattentyp, ausschließlich für Overlays',
    ],
  },
] as const;

const OFFEN = [
  [
    'Dunkelblatt: Standard, Option oder gar nicht?',
    'Vorschlag: umschaltbar, hell als Standard. Beurteilbar im Planer über den Werkzeugknopf „Dunkelblatt“.',
  ],
  [
    'Outfit bleibt Display-Schrift der Redaktion?',
    'Ohne Outfit trägt Inter alles — dann fehlt der Redaktion die Unterscheidung vom Werkzeug.',
  ],
  [
    'Statusleiste im Planer 28 px oder 32 px?',
    '28 px hält das 4-px-Raster und 12 px Text; 32 px ist auf Touch angenehmer.',
  ],
  [
    'Inspector ab 1200 px andocken wie hier oder ab 1280 px wie heute?',
    '1200 px gewinnt Blattbreite, 1280 px erhält die bestehende Regel aus AGENTS.md.',
  ],
  [
    'Schnellnavigation auf dem Handy behalten?',
    'Sie ersetzt kein Menü, sondern ist der Werkzeugzugriff; der Bestand hat sie bereits.',
  ],
  [
    'Maßband (Ruler) auch auf Redaktion oder nur in Blatt und Rechner?',
    'Vorschlag: nur dort, wo gemessen wird — auf Ratgeberseiten wäre es Dekoration.',
  ],
] as const;

export default function Design2SystemBoard() {
  return (
    <main id="main" className="d2" data-ds2="systemtafel">
      <div className="d2-studybar">
        <Link className="d2-studybar__brand" href="/design-2/" aria-label="Camp DS 2.0 — Systemtafel">
          <span className="d2-studybar__mark" aria-hidden="true">
            2.0
          </span>
          <span>
            Camp <span style={{ color: 'var(--d2-ink-3)' }}>/</span> Werkbank
          </span>
        </Link>
        <span className="d2-studybar__id">DS-2.0 · Industrial Premium · Vorschlag</span>
        <nav className="d2-studybar__nav" aria-label="Seiten der Studie">
          <Link href="/design-2/" aria-current="page">
            Systemtafel
          </Link>
          {DESIGN_2_SCREENS.map((screen) => (
            <Link key={screen.id} href={screen.route}>
              {screen.label}
            </Link>
          ))}
        </nav>
        <span className="d2-studybar__flag">Nicht freigegeben</span>
      </div>

      <div className="d2-board">
        <header className="d2-titleblock">
          <div className="d2-titleblock__row">
            <span className="d2-eyebrow d2-eyebrow--signal">Designsystem 2.0 · Phase 1</span>
            <span className="d2-micro d2-mono-id">Ausgang: Visual Lab A/B/C, Werkstand PR 642</span>
            <span className="d2-micro d2-mono-id" style={{ marginLeft: 'auto' }}>
              Stand 16.12.2026
            </span>
          </div>
          <h1 className="d2-h1">Werkbank: heller Workspace, dunkles Blatt, ein Akzent.</h1>
          <p className="d2-lead">
            Der Vorschlag ist keine vierte Farbpalette, sondern eine Setzung: Struktur entsteht aus Linien,
            Nummern, Fluchtlinien und Zuständen — nicht aus Flächenfarbe. Vier echte Camp-Aufgaben zeigen das
            nebeneinander, damit Freigabe und Begründung am selben Stand beurteilt werden.
          </p>
          <div className="d2-facts">
            {DESIGN_2_FACTS.map((fact) => (
              <div className="d2-fact" key={fact.label}>
                <b>{fact.label}</b>
                <span className="d2-measure">{fact.value}</span>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 'var(--d2-s-2)', flexWrap: 'wrap' }}>
            {DESIGN_2_SCREENS.map((screen) => (
              <Link key={screen.id} className="d2-btn d2-btn--secondary d2-btn--sm" href={screen.route}>
                {screen.label}
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            ))}
          </div>
        </header>

        <section aria-labelledby="farbe">
          <div className="d2-sec">
            <span className="d2-sec__no">01</span>
            <h2 className="d2-h2" id="farbe" style={{ margin: 0 }}>
              Farb- und Kontrastsystem
            </h2>
            <span className="d2-micro d2-mono-id" style={{ marginLeft: 'auto' }}>
              7 Flächen · 3 Tinten · 5 Signale
            </span>
          </div>
          <p className="d2-body" style={{ maxWidth: '68ch' }}>
            Flächen tragen die Hierarchie, Linien tragen die Struktur, Signale tragen den Status. Es gibt
            genau einen Akzent — Oxid, unverändert aus dem Bestand — und er wird im Dunkelblatt nur in der
            Leuchtkraft angepasst, nie im Ton. Blau bleibt ausschließlich der Wechselstromleitung vorbehalten.
          </p>
          <div className="d2-swatches">
            {SURFACES.map((swatch) => (
              <div className="d2-swatch" key={swatch.tok}>
                <span className="d2-tokchip" data-tok={swatch.tok} />
                <b>{swatch.token}</b>
                <span className="d2-tokhex">{hexFor(swatch.tok)}</span>
                <span className="d2-caption" style={{ fontSize: 12 }}>
                  {swatch.use}
                </span>
              </div>
            ))}
          </div>
          <div style={{ display: 'grid', gap: 'var(--d2-s-4)', marginTop: 'var(--d2-s-6)' }}>
            <div className="d2-scrollx">
              <table className="d2-table">
                <caption>Tab. 01 — Tintenstufen, gemessen auf {chainHeader(INK_BGS)}</caption>
                <thead>
                  <tr>
                    <th scope="col">Rolle</th>
                    <th scope="col">Token</th>
                    <th scope="col">Wert</th>
                    <th scope="col" className="td--num">
                      Kontrast
                    </th>
                    <th scope="col">Einsatz</th>
                  </tr>
                </thead>
                <tbody>
                  {INK.map((ink) => (
                    <tr key={ink.tok}>
                      <th scope="row" style={{ fontWeight: 600 }}>
                        {ink.token}
                      </th>
                      <td className="td--num">
                        <span className="d2-tokhex">{hexFor(ink.tok)}</span>
                      </td>
                      <td>
                        <span className="d2-tokchip d2-tokchip--inline" data-tok={ink.tok} />
                        Textprobe
                      </td>
                      <td className="td--num">{contrastChain(ink.tok, INK_BGS)}</td>
                      <td>{ink.use}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="d2-scrollx">
              <table className="d2-table">
                <caption>Tab. 02 — Signale: nie nur Farbe</caption>
                <thead>
                  <tr>
                    <th scope="col">Signal</th>
                    <th scope="col">Token</th>
                    <th scope="col">Wert</th>
                    <th scope="col">Form</th>
                    <th scope="col">Einsatz</th>
                  </tr>
                </thead>
                <tbody>
                  {SIGNALS.map((signal) => (
                    <tr key={signal.tok}>
                      <th scope="row" className={`d2-txt--${signal.tok}`} style={{ fontWeight: 600 }}>
                        {signal.token}
                      </th>
                      <td className="td--num">
                        <span className="d2-tokhex">{hexFor(signal.tok)}</span>
                      </td>
                      <td>
                        <span className="d2-tokchip d2-tokchip--inline" data-tok={signal.tok} />
                      </td>
                      <td>{signal.form}</td>
                      <td>{signal.use}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="d2-legend">
              <span className="d2-txt--wire-plus">
                <i /> Plusleitung
              </span>
              <span className="d2-txt--wire-minus">
                <i /> Rückleiter
              </span>
              <span className="d2-txt--wire-ac">
                <i /> Wechselstrom
              </span>
              <span className="d2-txt--wire-solar">
                <i /> Solar
              </span>
              <span className="d2-txt--wire-can">
                <i /> Bussignal
              </span>
            </div>
          </div>
        </section>

        <section aria-labelledby="typo">
          <div className="d2-sec">
            <span className="d2-sec__no">02</span>
            <h2 className="d2-h2" id="typo" style={{ margin: 0 }}>
              Typografie und Schriftgrößen
            </h2>
            <span className="d2-micro d2-mono-id" style={{ marginLeft: 'auto' }}>
              Inter · Outfit · IBM Plex Mono
            </span>
          </div>
          <div className="d2-scale">
            {TYPE.map((step) => (
              <div className="d2-scale__row" key={step.role}>
                <b>{step.role}</b>
                <i>{step.size}</i>
                <span
                  style={{
                    fontSize: step.px,
                    lineHeight: 1.4,
                    fontWeight: step.role === 'H1' || step.role === 'H2' || step.role === 'H3' ? 600 : 400,
                    fontFamily: 'display' in step && step.display ? 'var(--d2-display)' : 'var(--d2-sans)',
                    color: step.px >= 16 ? 'var(--d2-ink)' : 'var(--d2-ink-2)',
                  }}
                >
                  {step.use}
                </span>
              </div>
            ))}
          </div>
          <div className="d2-rules" style={{ marginTop: 'var(--d2-s-4)' }}>
            <div>
              <span>
                <Check size={14} aria-hidden="true" />
              </span>
              <span>
                <b>Zahlen immer tabellarisch.</b> Inter mit <code className="d2-mono-id">tabular-nums</code>{' '}
                für Werte, Einheiten in einer eigenen, rechtsbündigen Spalte.
              </span>
            </div>
            <div>
              <span>
                <Check size={14} aria-hidden="true" />
              </span>
              <span>
                <b>Mono für Kennungen, nicht für Titel.</b> IBM Plex Mono trägt Bauteil-IDs, Leitungslabels,
                Koordinaten, Tastenkürzel und Protokollausgabe.
              </span>
            </div>
            <div>
              <span>
                <Check size={14} aria-hidden="true" />
              </span>
              <span>
                <b>Outfit nur in der Redaktion.</b> H1 und H2 auf Start, Ratgeber und Guides — niemals im
                Blatt, Inspector oder in Tabellenköpfen.
              </span>
            </div>
            <div>
              <span>
                <CircleAlert size={14} aria-hidden="true" />
              </span>
              <span>
                <b>12 px ist die Untergrenze.</b> Statusleiste, Maßband und Chips bleiben darüber; die
                26-px-H1 des Bestands entfällt zugunsten von 24 · 28 · 32 nach Breite.
              </span>
            </div>
          </div>
        </section>

        <section aria-labelledby="raster">
          <div className="d2-sec">
            <span className="d2-sec__no">03</span>
            <h2 className="d2-h2" id="raster" style={{ margin: 0 }}>
              Abstände, Raster und Kanten
            </h2>
            <span className="d2-micro d2-mono-id" style={{ marginLeft: 'auto' }}>
              Grundmaß 4 px · Layout 8 px
            </span>
          </div>
          <div className="d2-spaces">
            {SPACES.map((space) => (
              <span key={space} style={{ width: Math.max(space, 28) }}>
                <i style={{ width: Math.min(space, 40) }} />
                {space}
              </span>
            ))}
          </div>
          <div className="d2-ruler d2-ruler--major" style={{ marginTop: 'var(--d2-s-4)' }}>
            <span className="d2-ruler__tag">40 px · Rastermaß des Blatts</span>
          </div>
          <div style={{ display: 'grid', gap: 'var(--d2-s-4)', marginTop: 'var(--d2-s-4)' }}>
            <div className="d2-scrollx">
              <table className="d2-table">
                <caption>Tab. 03 — Kantenvokabular</caption>
                <thead>
                  <tr>
                    <th scope="col">Kante</th>
                    <th scope="col">Spec</th>
                    <th scope="col" className="td--num">
                      Kontrast
                    </th>
                    <th scope="col">Einsatz</th>
                  </tr>
                </thead>
                <tbody>
                  {LINES.map((line) => (
                    <tr key={line.name}>
                      <th scope="row" style={{ fontWeight: 600 }}>
                        {line.spec}
                      </th>
                      <td>
                        <span className={`d2-linesample d2-linesample--${line.name}`} />
                      </td>
                      <td className="td--num">{contrastVersus(line.fg, line.bg, line.need)}</td>
                      <td>{line.use}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div
              style={{
                display: 'grid',
                gap: 'var(--d2-s-3)',
                gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              }}
            >
              <div className="d2-sheet" style={{ padding: 'var(--d2-s-3)' }}>
                <div className="d2-eyebrow" style={{ marginBottom: 8 }}>
                  Radien 0 · 2 · 4
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {[0, 2, 4].map((radius) => (
                    <span
                      key={radius}
                      style={{
                        width: 48,
                        height: 28,
                        borderRadius: radius,
                        border: '1px solid var(--d2-edge)',
                        background: 'var(--d2-raised)',
                      }}
                    />
                  ))}
                </div>
                <p className="d2-micro" style={{ color: 'var(--d2-ink-3)', margin: '8px 0 0' }}>
                  0 für Flächen und Zellen, 2 für Chips und Felder im Blatt, 4 für Knöpfe, Felder und Sheets.
                </p>
              </div>
              <div className="d2-sheet" style={{ padding: 'var(--d2-s-3)' }}>
                <div className="d2-eyebrow" style={{ marginBottom: 8 }}>
                  Schatten: ein Typ
                </div>
                <div
                  className="d2-overlay-card"
                  style={{ position: 'static', transform: 'none', width: '100%' }}
                >
                  <b className="d2-ui">Overlay</b>
                  <span className="d2-micro" style={{ color: 'var(--d2-ink-3)' }}>
                    Nur Dialog, Blatt über dem Canvas, Toast. Karten und Panels bleiben kantig — die Kante
                    trennt.
                  </span>
                </div>
              </div>
              <div className="d2-sheet" style={{ padding: 'var(--d2-s-3)' }}>
                <div className="d2-eyebrow" style={{ marginBottom: 8 }}>
                  Ebenen
                </div>
                <div className="d2-mono-id" style={{ display: 'grid', gap: 4 }}>
                  <span>canvas 0 · overlay 10 · chrome 20</span>
                  <span>popover 30 · sheet 40 · toast 50</span>
                </div>
                <p className="d2-micro" style={{ color: 'var(--d2-ink-3)', margin: '8px 0 0' }}>
                  Übernommen aus dem Bestand: sechs benannte Stufen, keine freien Zahlen.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="zustaende">
          <div className="d2-sec">
            <span className="d2-sec__no">04</span>
            <h2 className="d2-h2" id="zustaende" style={{ margin: 0 }}>
              Zustände
            </h2>
            <span className="d2-micro d2-mono-id" style={{ marginLeft: 'auto' }}>
              10 Zustände · 1 Vokabular
            </span>
          </div>
          <div className="d2-scrollx">
            <table className="d2-table">
              <caption>Tab. 04 — Zustandsmatrix für Knopf, Feld, Zeile, Bauteil und Fläche</caption>
              <thead>
                <tr>
                  <th scope="col">Zustand</th>
                  <th scope="col">Mittel</th>
                  <th scope="col">Regel</th>
                </tr>
              </thead>
              <tbody>
                {STATE_MATRIX.map((state) => (
                  <tr key={state.zustand}>
                    <th scope="row" style={{ fontWeight: 600 }}>
                      {state.zustand}
                    </th>
                    <td className="td--num">{state.mittel}</td>
                    <td>{state.regel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="d2-stategrid" style={{ marginTop: 'var(--d2-s-4)' }}>
            <div className="d2-stategrid__cell">
              <b>Knöpfe</b>
              <button type="button" className="d2-btn d2-btn--primary d2-btn--sm">
                Primär
              </button>
              <button type="button" className="d2-btn d2-btn--secondary d2-btn--sm">
                Sekundär
              </button>
              <button type="button" className="d2-btn d2-btn--ghost d2-btn--sm">
                Ghost
              </button>
              <button type="button" className="d2-btn d2-btn--danger d2-btn--sm">
                Gefahr
              </button>
              <button type="button" className="d2-btn d2-btn--sm" disabled>
                Deaktiviert
              </button>
            </div>
            <div className="d2-stategrid__cell">
              <b>Felder</b>
              <div className="d2-field">
                <span className="d2-field__label">Normal</span>
                <div className="d2-field__box">
                  <input placeholder="z. B. 10" />
                  <span className="d2-field__unit">A</span>
                </div>
                <span className="d2-field__hint">
                  <Info size={14} aria-hidden="true" /> Hinweis steht unter dem Feld.
                </span>
              </div>
              <div className="d2-field d2-field--error">
                <span className="d2-field__label">Fehler</span>
                <div className="d2-field__box">
                  <input defaultValue="acht" />
                  <span className="d2-field__unit">A</span>
                </div>
                <span className="d2-field__error">
                  <TriangleAlert size={14} aria-hidden="true" /> Zahl erwartet — die Rechnung bleibt aus.
                </span>
              </div>
            </div>
            <div className="d2-stategrid__cell">
              <b>Chips</b>
              <span className="d2-chip d2-chip--ok">
                <span className="d2-chip__glyph" aria-hidden="true" />
                In Ordnung
              </span>
              <span className="d2-chip d2-chip--caution">
                <span className="d2-chip__glyph" aria-hidden="true" />
                Annahme
              </span>
              <span className="d2-chip d2-chip--fault">
                <span className="d2-chip__glyph" aria-hidden="true" />
                Unzulässig
              </span>
              <span className="d2-chip d2-chip--signal">
                <span className="d2-chip__glyph" aria-hidden="true" />
                Selektiert
              </span>
            </div>
            <div className="d2-stategrid__cell">
              <b>Werkzeuge</b>
              <div style={{ display: 'flex', gap: 2 }}>
                <button type="button" className="d2-tool" aria-pressed="true">
                  Auswahl
                </button>
                <button type="button" className="d2-tool">
                  Raster
                </button>
                <button type="button" className="d2-tool" disabled>
                  Sperre
                </button>
              </div>
              <span className="d2-micro" style={{ color: 'var(--d2-ink-3)' }}>
                32 px sichtbarer Knopf in 44 px Reihe: Dichte ohne Verlust der Trefferfläche.
              </span>
            </div>
          </div>
        </section>

        <section aria-labelledby="navigation">
          <div className="d2-sec">
            <span className="d2-sec__no">05</span>
            <h2 className="d2-h2" id="navigation" style={{ margin: 0 }}>
              Navigation, Seitenstruktur, Responsive
            </h2>
          </div>
          <div
            style={{
              display: 'grid',
              gap: 'var(--d2-s-4)',
              gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            }}
          >
            <div className="d2-card">
              <div className="d2-eyebrow" style={{ marginBottom: 8 }}>
                Redaktion
              </div>
              <p className="d2-caption" style={{ margin: 0 }}>
                Kopf 56 px (Wortmarke · fünf Ziele · ein Primärknopf), Brotkrumen 36 px darunter, Inhalt 1216
                px, Lesespalte 42 rem linksbündig an derselben Kante wie die H1, Gliederungsschiene 260 px
                sticky, Fuß mit Rechtslinks.
              </p>
            </div>
            <div className="d2-card">
              <div className="d2-eyebrow" style={{ marginBottom: 8 }}>
                Werkzeuge
              </div>
              <p className="d2-caption" style={{ margin: 0 }}>
                Gleiches Gerüst wie die Redaktion, darunter das Arbeitsblatt in drei Kolumnen (Eingabe ·
                Ergebnis · Zustände). Erklärtext steht unter dem Blatt, nie darüber — die Rechnung bleibt auf
                dem ersten Bildschirm.
              </p>
            </div>
            <div className="d2-card">
              <div className="d2-eyebrow" style={{ marginBottom: 8 }}>
                Planer
              </div>
              <p className="d2-caption" style={{ margin: 0 }}>
                Eigene Anwendung: Menüleiste 48, Werkzeugleiste 44 in Gruppen, Katalog 288, Blatt frei,
                Inspector 320 (ab 1600 px 352), Statusleiste 28. Unter 1200 px Slide-over, unter 900 px
                Stapelung.
              </p>
            </div>
          </div>
          <table className="d2-table" style={{ marginTop: 'var(--d2-s-4)' }}>
            <caption>Tab. 05 — Die vier beurteilten Breiten</caption>
            <thead>
              <tr>
                <th scope="col">Viewport</th>
                <th scope="col">Verhalten</th>
              </tr>
            </thead>
            <tbody>
              {BREAKPOINTS.map((bp) => (
                <tr key={bp.name}>
                  <th scope="row" style={{ fontWeight: 600 }}>
                    {bp.name}
                  </th>
                  <td>{bp.verhalten}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2}>
                  Querformat mit ≤ 500 px Höhe: Werkzeug- und Statusleiste bleiben, die Menüleiste sinkt auf
                  44 px.
                </td>
              </tr>
            </tfoot>
          </table>
        </section>

        <section aria-labelledby="vergleich">
          <div className="d2-sec">
            <span className="d2-sec__no">06</span>
            <h2 className="d2-h2" id="vergleich" style={{ margin: 0 }}>
              Verhältnis zu A · B · C
            </h2>
            <span className="d2-micro d2-mono-id" style={{ marginLeft: 'auto' }}>
              Quelle: /visual-lab/
            </span>
          </div>
          <div className="d2-compare">
            {COMPARE.map((column) => (
              <div className="d2-compare__col" key={column.key} data-now={'now' in column ? 'true' : 'false'}>
                <div className="d2-eyebrow">
                  {column.key} · {column.name}
                </div>
                <b
                  style={{
                    fontSize: 12,
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase',
                    color: 'var(--d2-ink-3)',
                  }}
                >
                  Übernommen
                </b>
                <ul style={{ margin: 0, paddingLeft: 'var(--d2-s-4)' }}>
                  {column.uebernommen.map((item) => (
                    <li key={item} className="d2-caption" style={{ marginBottom: 4 }}>
                      {item}
                    </li>
                  ))}
                </ul>
                <b
                  style={{
                    fontSize: 12,
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase',
                    color: 'var(--d2-ink-3)',
                    marginTop: 8,
                  }}
                >
                  Bewusst anders
                </b>
                <ul style={{ margin: 0, paddingLeft: 'var(--d2-s-4)' }}>
                  {column.anders.map((item) => (
                    <li key={item} className="d2-caption" style={{ marginBottom: 4 }}>
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="leitplanken">
          <div className="d2-sec">
            <span className="d2-sec__no">07</span>
            <h2 className="d2-h2" id="leitplanken" style={{ margin: 0 }}>
              Gestalterische Leitplanken
            </h2>
          </div>
          <div className="d2-rules">
            <div>
              <span>
                <Check size={14} aria-hidden="true" />
              </span>
              <span>Ein Akzent pro Ansicht, höchstens ein Primärknopf pro Bildschirm.</span>
            </div>
            <div>
              <span>
                <Check size={14} aria-hidden="true" />
              </span>
              <span>1 px Kante trägt Struktur; Schatten nur für Overlays; kein Blur, kein Glas.</span>
            </div>
            <div>
              <span>
                <Check size={14} aria-hidden="true" />
              </span>
              <span>Zahlen rechtsbündig in Spalten mit Einheit, Kennungen in Mono, alles tabellarisch.</span>
            </div>
            <div>
              <span>
                <Check size={14} aria-hidden="true" />
              </span>
              <span>
                Zustände als festes Vokabular — dieselben Mittel auf jeder Seite, nie neue pro Route.
              </span>
            </div>
            <div>
              <span>
                <CircleAlert size={14} aria-hidden="true" />
              </span>
              <span>
                Keine Verläufe, keine Emojis, keine sechs identischen Icon-Karten, keine Count-up-Zahlen.
              </span>
            </div>
            <div>
              <span>
                <CircleAlert size={14} aria-hidden="true" />
              </span>
              <span>
                Keine freien z-Zahlen: Ebenen heißen canvas, overlay, chrome, popover, sheet, toast.
              </span>
            </div>
            <div>
              <span>
                <TriangleAlert size={14} aria-hidden="true" />
              </span>
              <span>
                Dekorative <code className="d2-mono-id">//</code>-Kicker entfallen — sie stehen heute auf der
                Startseite und sind im Konzept 2026-11 als Fülltext-Signal verboten.
              </span>
            </div>
          </div>
        </section>

        <section aria-labelledby="streit">
          <div className="d2-sec">
            <span className="d2-sec__no">08</span>
            <h2 className="d2-h2" id="streit" style={{ margin: 0 }}>
              Offene Entscheidungen
            </h2>
            <span className="d2-micro d2-mono-id" style={{ marginLeft: 'auto' }}>
              {OFFEN.length} Punkte · freigabepflichtig
            </span>
          </div>
          <div className="d2-faq">
            {OFFEN.map(([frage, antwort]) => (
              <details key={frage}>
                <summary>{frage}</summary>
                <p>{antwort}</p>
              </details>
            ))}
          </div>
        </section>

        <section aria-labelledby="freigabe">
          <div className="d2-sec">
            <span className="d2-sec__no">09</span>
            <h2 className="d2-h2" id="freigabe" style={{ margin: 0 }}>
              Wie freigegeben wird
            </h2>
          </div>
          <div className="d2-callout d2-callout--warn">
            <TriangleAlert
              size={18}
              aria-hidden="true"
              style={{ color: 'var(--d2-caution)', flexShrink: 0 }}
            />
            <div>
              <p className="d2-callout__title">Keine Freigabe durch den Agenten</p>
              <p style={{ margin: 0 }}>
                Produktseiten, Tokens, Routing und elektrische Rechnung sind unverändert. Freigabe erfolgt
                ausdrücklich visuell an den vier Routen dieser Studie und an den Aufnahmen in{' '}
                <code className="d2-mono-id">docs/design-2/evidence/</code>. Erst danach wird eine
                Produktmigration als eigener, abzweigender Schritt geplant.
              </p>
              <div
                style={{
                  display: 'flex',
                  gap: 'var(--d2-s-2)',
                  flexWrap: 'wrap',
                  marginTop: 'var(--d2-s-3)',
                }}
              >
                {DESIGN_2_VIEWPORTS.map((viewport) => (
                  <span className="d2-chip" key={viewport}>
                    {viewport}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
