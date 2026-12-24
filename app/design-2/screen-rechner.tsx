'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Check,
  CircleAlert,
  CircleX,
  Download,
  Info,
  RotateCcw,
  TriangleAlert,
  X,
} from 'lucide-react';

import { voltageDropFor, type VoltageDropResult } from '@/lib/cableSizing';
import { VDE_SIZES, VOLTAGE_DROP_PCT_CRITICAL, VOLTAGE_DROP_PCT_PLAN_LIMIT } from '@/lib/electrical';
import { SPANNUNGSABFALL_12V_CONTENT } from '@/lib/seo/content/spannungsabfall-12v';

import { BottomNav, Crumbs, SiteFooter, SiteHeader } from './chrome';

/**
 * Rechner im DS 2.0 — beurteilbar: Arbeitsblatt in drei Kolumnen (Eingabe,
 * Ergebnis, Zustände), alle Feld- und Knopfszustände, Tabs für die
 * Ergebnistiefe, Modellgrenzen als Blatt.
 *
 * Die Rechnung ist unverändert `voltageDropFor` aus `lib/cableSizing.ts`.
 */

const VERDICT: Record<string, { label: string; tone: 'ok' | 'caution' | 'fault' }> = {
  ziel: { label: 'Im Zielbereich', tone: 'ok' },
  planungsgrenze: { label: 'Innerhalb der Planungsgrenze', tone: 'caution' },
  verstoss: { label: 'Über der Planungsgrenze', tone: 'fault' },
  kritisch: { label: 'Kritisch', tone: 'fault' },
};

function verdictOf(key: string): { label: string; tone: 'ok' | 'caution' | 'fault' } {
  return VERDICT[key] ?? { label: key, tone: 'caution' };
}

const de = (value: number, digits: number) =>
  value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/**
 * Empfehlungstext — wörtlich wie im Produkt
 * (`components/rechner/SpannungsabfallRechner.tsx`): seit `lib/cableSizing.ts`
 * auf main ist `recommendedCrossSectionMm2` nullbar, weil die Normreihe oder die
 * Belastbarkeitstabelle enden kann. Dann darf keine Zahl stehen, die das Modell
 * nicht trägt — die Studie sagt es in Worten.
 */
const empfehlungText = (r: VoltageDropResult | null): string => {
  if (!r) return '—';
  if (r.recommendedCrossSectionMm2 === null) {
    return r.voltageDropRequiresBeyondStandard
      ? 'außerhalb der Normreihe'
      : 'außerhalb der Belastbarkeitstabelle';
  }
  return `${de(r.recommendedCrossSectionMm2, 1)} mm²`;
};

type TabId = 'bewertung' | 'normreihe' | 'protokoll';

export function RechnerScreen() {
  const [strom, setStrom] = useState('8');
  const [laenge, setLaenge] = useState('4');
  const [querschnitt, setQuerschnitt] = useState('2.5');
  const [tab, setTab] = useState<TabId>('bewertung');
  const [dialogOpen, setDialogOpen] = useState(false);

  const stromWert = parseZahl(strom);
  const laengeWert = parseZahl(laenge);
  const querschnittWert = Number(querschnitt);

  const fehler: string[] = [];
  if (strom.trim() !== '' && stromWert === null) fehler.push('Betriebsstrom ist keine Zahl.');
  if (laenge.trim() !== '' && laengeWert === null) fehler.push('Leitungslänge ist keine Zahl.');
  if (stromWert !== null && stromWert <= 0) fehler.push('Betriebsstrom muss größer als 0 A sein.');
  if (laengeWert !== null && laengeWert <= 0) fehler.push('Leitungslänge muss größer als 0 m sein.');

  const vollstaendig = strom.trim() !== '' && laenge.trim() !== '';
  const gueltig = fehler.length === 0 && vollstaendig;
  const ergebnis = gueltig ? voltageDropFor(stromWert ?? 0, laengeWert ?? 0, querschnittWert) : null;
  const bewertung = ergebnis ? verdictOf(ergebnis.verdict) : null;

  return (
    <div className="d2-site">
      <SiteHeader active="Rechner" />
      <Crumbs
        items={[
          { label: 'Startseite', href: '/design-2/start/' },
          { label: 'Rechner', href: '/rechner/' },
          { label: 'Spannungsabfall 12 V' },
        ]}
      />

      <div className="d2-doc d2-doc--tool">
        <header className="d2-titleblock">
          <div className="d2-titleblock__row">
            <span className="d2-eyebrow d2-eyebrow--signal">Rechner · 12 V Gleichspannung</span>
            <dl>
              <dt>Formel</dt>
              <dd className="d2-mono-id">ΔU = (I · 2 · L) / (κ · A)</dd>
            </dl>
            <dl>
              <dt>Grenze</dt>
              <dd className="d2-mono-id">
                {VOLTAGE_DROP_PCT_PLAN_LIMIT} % · {VOLTAGE_DROP_PCT_CRITICAL} % kritisch
              </dd>
            </dl>
          </div>
          <h1 className="d2-h1">{SPANNUNGSABFALL_12V_CONTENT.h1}</h1>
          <p className="d2-lead">{SPANNUNGSABFALL_12V_CONTENT.lead}</p>
        </header>

        <div className="d2-work" style={{ marginTop: 'var(--d2-s-6)' }}>
          {/* Spalte 1 — Eingabe */}
          <section className="d2-work__col" aria-labelledby="eingabe-h">
            <div className="d2-work__head">
              <h2 className="d2-h3" id="eingabe-h" style={{ margin: 0 }}>
                Leitung bewerten
              </h2>
              <span className="d2-micro d2-mono-id">3 Felder</span>
            </div>

            <div
              className={`d2-field ${strom.trim() !== '' && (stromWert === null || stromWert <= 0) ? 'd2-field--error' : ''}`}
              data-ds2="feld-strom"
            >
              <label className="d2-field__label" htmlFor="r-strom">
                Betriebsstrom<span>I</span>
              </label>
              <div className="d2-field__box">
                <input
                  id="r-strom"
                  value={strom}
                  onChange={(event) => setStrom(event.target.value)}
                  inputMode="decimal"
                  placeholder="z. B. 10"
                  aria-invalid={stromWert === null || stromWert <= 0}
                />
                <span className="d2-field__unit">A</span>
              </div>
              {strom.trim() !== '' && (stromWert === null || stromWert <= 0) ? (
                <p className="d2-field__error" role="alert">
                  <CircleX size={14} aria-hidden="true" />
                  Zahl größer 0 erwartet — der Wert bleibt ungenutzt.
                </p>
              ) : (
                <p className="d2-field__hint">
                  <Info size={14} aria-hidden="true" />
                  Nennstrom des Verbrauchers oder Summe eines Strangs.
                </p>
              )}
            </div>

            <div
              className={`d2-field ${laenge.trim() !== '' && (laengeWert === null || laengeWert <= 0) ? 'd2-field--error' : ''}`}
              data-ds2="feld-laenge"
            >
              <label className="d2-field__label" htmlFor="r-laenge">
                Einfache Länge<span>L</span>
              </label>
              <div className="d2-field__box">
                <input
                  id="r-laenge"
                  value={laenge}
                  onChange={(event) => setLaenge(event.target.value)}
                  inputMode="decimal"
                  placeholder="z. B. 5"
                />
                <span className="d2-field__unit">m</span>
              </div>
              <p className="d2-field__hint">
                <Info size={14} aria-hidden="true" />
                Weg von der Batterie zum Verbraucher. Hin- und Rückleitung stecken im Faktor 2.
              </p>
            </div>

            <div className="d2-field d2-field--warn" data-ds2="feld-querschnitt">
              <label className="d2-field__label" htmlFor="r-querschnitt">
                Vorhandener Querschnitt<span>A</span>
              </label>
              <select
                id="r-querschnitt"
                className="d2-select"
                value={querschnitt}
                onChange={(event) => setQuerschnitt(event.target.value)}
              >
                {VDE_SIZES.map((size) => (
                  <option key={size} value={String(size)}>
                    {de(size, 1)} mm²
                  </option>
                ))}
              </select>
              <p className="d2-field__hint">
                <TriangleAlert size={14} aria-hidden="true" />
                Normreihe — Zwischengrößen gibt es nicht. Werte über 16 mm² sind als Annahme markiert.
              </p>
            </div>

            <div className="d2-field d2-field--disabled">
              <span className="d2-field__label">
                Länge aus Plan<span>DEMO</span>
              </span>
              <div className="d2-field__box">
                <input value="aus Planer übernehmen" disabled readOnly />
                <span className="d2-field__unit">—</span>
              </div>
              <p className="d2-field__hint">
                <Info size={14} aria-hidden="true" />
                Deaktivierter Zustand: im Rechner ohne geöffneten Plan.
              </p>
            </div>

            <div style={{ display: 'flex', gap: 'var(--d2-s-2)', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="d2-btn d2-btn--primary"
                onClick={() => {
                  setStrom('8');
                  setLaenge('4');
                  setQuerschnitt('2.5');
                }}
              >
                Beispiel laden
              </button>
              <button
                type="button"
                className="d2-btn d2-btn--secondary"
                onClick={() => {
                  setStrom('');
                  setLaenge('');
                  setQuerschnitt('2.5');
                }}
              >
                <RotateCcw size={15} aria-hidden="true" />
                Zurücksetzen
              </button>
            </div>
          </section>

          {/* Spalte 2 — Ergebnisblatt */}
          <section className="d2-work__col" aria-labelledby="ergebnis-h">
            <div className="d2-work__head">
              <h2 className="d2-h3" id="ergebnis-h" style={{ margin: 0 }}>
                Ergebnis
              </h2>
              <span className="d2-micro d2-mono-id" role="status" aria-live="polite">
                {vollstaendig ? (gueltig ? 'gerechnet' : 'Eingabe prüfen') : 'wartet auf Eingabe'}
              </span>
            </div>

            <div
              className={`d2-readout ${bewertung ? `d2-readout--${bewertung.tone}` : 'd2-readout--empty'}`}
              data-ds2="readout"
            >
              <span className="d2-readout__label">Spannungsfall der Leitung</span>
              {ergebnis ? (
                <>
                  <span className="d2-num d2-num--xl">
                    {de(ergebnis.dropV, 2)} V · {de(ergebnis.dropPercent, 2)} %
                  </span>
                  <span className="d2-caption" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {bewertung?.tone === 'ok' ? (
                      <Check size={14} aria-hidden="true" />
                    ) : (
                      <CircleAlert size={14} aria-hidden="true" />
                    )}
                    {bewertung?.label} · Grenze {VOLTAGE_DROP_PCT_PLAN_LIMIT} % (0,36 V)
                  </span>
                </>
              ) : fehler.length > 0 ? (
                <ul style={{ margin: 0, paddingLeft: 'var(--d2-s-4)', fontSize: 14, lineHeight: '22px' }}>
                  {fehler.map((text) => (
                    <li key={text} style={{ color: 'var(--d2-fault)' }}>
                      {text}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="d2-num" style={{ color: 'var(--d2-ink-3)' }}>
                  — V · — %
                </span>
              )}
              {!vollstaendig ? (
                <span className="d2-caption">
                  Strom und Länge eintragen. Der Wert erscheint sofort, ohne Zählanimation.
                </span>
              ) : null}
            </div>

            <div className="d2-tabs" role="tablist" aria-label="Ergebnistiefe">
              {(
                [
                  ['bewertung', 'Bewertung'],
                  ['normreihe', 'Normreihe'],
                  ['protokoll', 'Protokoll'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  onClick={() => setTab(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === 'bewertung' ? (
              <div>
                <div className="d2-attr">
                  <b>Empfohlener Querschnitt</b>
                  <span>{empfehlungText(ergebnis)}</span>
                </div>
                <div className="d2-attr">
                  <b>Leitungsparameter</b>
                  <span>
                    {strom || '—'} A · {laenge || '—'} m · {de(querschnittWert, 1)} mm²
                  </span>
                </div>
                <div className="d2-attr">
                  <b>Systemspannung</b>
                  <span>12 V</span>
                </div>
                <div className="d2-attr">
                  <b>Kritische Grenze</b>
                  <span>{VOLTAGE_DROP_PCT_CRITICAL} %</span>
                </div>
                {ergebnis?.exceedsPlanLimit ? (
                  <div className="d2-issue d2-issue--fault" style={{ marginTop: 'var(--d2-s-3)' }}>
                    <TriangleAlert size={16} aria-hidden="true" style={{ color: 'var(--d2-fault)' }} />
                    <span>
                      Über der Planungsgrenze: nächste Normgröße wählen, Strecke verkürzen oder Empfehlung
                      übernehmen.
                    </span>
                  </div>
                ) : null}
              </div>
            ) : null}

            {tab === 'normreihe' ? (
              <div className="d2-scrollx">
                <table className="d2-table">
                  <caption>Tab. 02 — Spannungsfall je Normquerschnitt</caption>
                  <thead>
                    <tr>
                      <th scope="col">A</th>
                      <th scope="col" className="td--num">
                        ΔU in V
                      </th>
                      <th scope="col" className="td--num">
                        ΔU in %
                      </th>
                      <th scope="col">Bewertung</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vollstaendig && gueltig
                      ? VDE_SIZES.filter((size) => size <= 16).map((size) => {
                          const row = voltageDropFor(stromWert ?? 0, laengeWert ?? 0, size);
                          const tone = verdictOf(row.verdict).tone;
                          return (
                            <tr
                              key={size}
                              data-tone={tone === 'ok' ? 'ok' : tone === 'fault' ? 'fault' : undefined}
                            >
                              <th scope="row" style={{ fontWeight: 600 }}>
                                {de(size, 1)} mm²
                              </th>
                              <td className="td--num">{de(row.dropV, 2)}</td>
                              <td className="td--num">{de(row.dropPercent, 2)}</td>
                              <td>
                                <span className={`d2-chip d2-chip--${tone}`}>
                                  <span className="d2-chip__glyph" aria-hidden="true" />
                                  {verdictOf(row.verdict).label}
                                </span>
                              </td>
                            </tr>
                          );
                        })
                      : null}
                  </tbody>
                  {!vollstaendig || !gueltig ? (
                    <tfoot>
                      <tr>
                        <td colSpan={4}>Tabelle folgt, sobald Strom und Länge gültig sind.</td>
                      </tr>
                    </tfoot>
                  ) : null}
                </table>
              </div>
            ) : null}

            {tab === 'protokoll' ? (
              <pre
                className="d2-mono-id"
                style={{
                  margin: 0,
                  padding: 'var(--d2-s-3)',
                  border: '1px solid var(--d2-hair)',
                  borderRadius: 'var(--d2-r-2)',
                  background: 'var(--d2-recess)',
                  fontSize: 12,
                  lineHeight: '20px',
                  overflowX: 'auto',
                  color: 'var(--d2-ink)',
                }}
              >
                {`feld;wert;einheit
betriebsstrom;${strom.replace('.', ',')};A
laenge_einfach;${laenge.replace('.', ',')};m
querschnitt;${querschnitt.replace('.', ',')};mm2
spannungsfall;${ergebnis ? de(ergebnis.dropV, 2) : ''};V
spannungsfall_prozent;${ergebnis ? de(ergebnis.dropPercent, 2) : ''};%
empfehlung;${ergebnis && ergebnis.recommendedCrossSectionMm2 !== null ? de(ergebnis.recommendedCrossSectionMm2, 1) : ''};mm2
quelle;lib/cableSizing.ts;;`}
              </pre>
            ) : null}

            <div className="d2-callout d2-callout--warn" style={{ marginTop: 'var(--d2-s-2)' }}>
              <TriangleAlert
                size={18}
                aria-hidden="true"
                style={{ color: 'var(--d2-caution)', flexShrink: 0 }}
              />
              <div>
                <p className="d2-callout__title">Modellgrenzen</p>
                <p style={{ margin: 0 }}>
                  Einteilerige Rechnung mit κ = 58 m/(Ω·mm²) bei 20 °C. Keine Bundung, keine Anlaufströme,
                  keine Temperatureinflüsse — die vollständige Bemessung bleibt im Planer.
                </p>
                <button
                  type="button"
                  className="d2-btn d2-btn--ghost d2-btn--sm"
                  style={{ marginTop: 6, paddingInline: 0 }}
                  onClick={() => setDialogOpen(true)}
                >
                  Alle Annahmen ansehen
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
          </section>

          {/* Spalte 3 — Zustände und Signale (das Zustandsgitter des Berichts) */}
          <section className="d2-work__col d2-work__col--inset" aria-labelledby="zustand-h">
            <div className="d2-work__head">
              <h2 className="d2-h3" id="zustand-h" style={{ margin: 0 }}>
                Zustände und Signale
              </h2>
              <span className="d2-micro d2-mono-id">DS 2.0</span>
            </div>

            <div className="d2-stategrid">
              <div className="d2-stategrid__cell">
                <b>Buttons</b>
                <button type="button" className="d2-btn d2-btn--primary d2-btn--sm" data-ds2="state-primary">
                  Primär
                </button>
                <button type="button" className="d2-btn d2-btn--secondary d2-btn--sm">
                  Sekundär
                </button>
                <button type="button" className="d2-btn d2-btn--danger d2-btn--sm">
                  Gefahr
                </button>
                <button type="button" className="d2-btn d2-btn--sm" disabled>
                  Deaktiviert
                </button>
              </div>

              <div className="d2-stategrid__cell">
                <b>Feldzustände</b>
                <div className="d2-field">
                  <span className="d2-field__label">Normal</span>
                  <div className="d2-field__box">
                    <input defaultValue="12,8" />
                    <span className="d2-field__unit">V</span>
                  </div>
                </div>
                <div className="d2-field d2-field--error">
                  <span className="d2-field__label">Fehler</span>
                  <div className="d2-field__box">
                    <input defaultValue="12.8" />
                    <span className="d2-field__unit">V</span>
                  </div>
                </div>
                <div className="d2-field d2-field--ok">
                  <span className="d2-field__label">Bestätigt</span>
                  <div className="d2-field__box">
                    <input defaultValue="4" />
                    <span className="d2-field__unit">mm²</span>
                  </div>
                </div>
              </div>

              <div className="d2-stategrid__cell">
                <b>Statuschips</b>
                <span className="d2-chip d2-chip--ok">
                  <span className="d2-chip__glyph" aria-hidden="true" />
                  In Ordnung
                </span>
                <span className="d2-chip d2-chip--caution">
                  <span className="d2-chip__glyph" aria-hidden="true" />
                  Achtung
                </span>
                <span className="d2-chip d2-chip--fault">
                  <span className="d2-chip__glyph" aria-hidden="true" />
                  Fehler
                </span>
                <span className="d2-chip d2-chip--signal">
                  <span className="d2-chip__glyph" aria-hidden="true" />
                  Ausgewählt
                </span>
              </div>

              <div className="d2-stategrid__cell">
                <b>Werkzeuge</b>
                <div style={{ display: 'flex', gap: 2 }}>
                  <button type="button" className="d2-tool" aria-pressed="true">
                    <ZapIcon /> Auswahl
                  </button>
                  <button type="button" className="d2-tool">
                    <GridIcon /> Raster
                  </button>
                  <button type="button" className="d2-tool" disabled>
                    <Download /> Sperre
                  </button>
                </div>
                <span className="d2-micro" style={{ color: 'var(--d2-ink-3)' }}>
                  32 px sichtbar, 44 px Zeilenhöhe.
                </span>
              </div>

              <div className="d2-stategrid__cell">
                <b>Ladezustand</b>
                <div className="d2-skeleton" style={{ width: '70%' }} />
                <div className="d2-skeleton" style={{ width: '45%' }} />
                <span className="d2-micro" style={{ color: 'var(--d2-ink-3)' }}>
                  Skeleton statt Zählanimation.
                </span>
              </div>

              <div className="d2-stategrid__cell">
                <b>Leerzustand</b>
                <div className="d2-empty" style={{ padding: 'var(--d2-s-4)' }}>
                  <span className="d2-empty__title">Noch keine Messung</span>
                  <span className="d2-empty__hint">
                    Wert eingeben — das Blatt füllt sich an derselben Stelle.
                  </span>
                </div>
              </div>
            </div>
          </section>
        </div>

        <section style={{ marginTop: 'var(--d2-s-12)' }} className="d2-article">
          <div className="d2-sec">
            <span className="d2-sec__no">H</span>
            <h2 className="d2-h2" style={{ margin: 0 }}>
              Wie der Rechner rechnet
            </h2>
          </div>
          <p>
            Der Rechner nutzt dieselbe Funktion wie der Planer:{' '}
            <code className="d2-mono-id">voltageDropFor</code> aus{' '}
            <code className="d2-mono-id">lib/cableSizing.ts</code>. Die Normreihe, die Zielwerte und die
            kritische Grenze kommen aus <code className="d2-mono-id">lib/electrical.ts</code>. Diese Studie
            hat weder die Rechnung noch die Grenzwerte verändert — sie zeigt nur, wie sie dargestellt werden.
          </p>
          <div className="d2-facts">
            <div className="d2-fact">
              <b>Beispiel der Studie</b>
              <span className="d2-measure">8 A · 4 m · 2,5 mm²</span>
              <span className="d2-caption">
                {(() => {
                  const r = voltageDropFor(8, 4, 2.5);
                  return `${de(r.dropV, 2)} V · ${de(r.dropPercent, 2)} % — Empfehlung ${empfehlungText(r)}`;
                })()}
              </span>
            </div>
            <div className="d2-fact">
              <b>Vertiefung</b>
              <Link href="/design-2/ratgeber/" className="d2-ui" style={{ color: 'var(--d2-oxide)' }}>
                Ratgeber Spannungsabfall
              </Link>
              <span className="d2-caption">Herleitung, Tabellen und Grenzen desselben Themas.</span>
            </div>
          </div>
        </section>
      </div>

      {dialogOpen ? (
        <div className="d2-dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-h">
          <div className="d2-dialog__box">
            <div className="d2-dialog__head">
              <h2 className="d2-h3" id="dlg-h" style={{ margin: 0 }}>
                Annahmen des Rechners
              </h2>
              <button
                type="button"
                className="d2-tool"
                onClick={() => setDialogOpen(false)}
                aria-label="Schließen"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="d2-dialog__body">
              <ul style={{ paddingLeft: 'var(--d2-s-4)', margin: 0 }}>
                {(
                  SPANNUNGSABFALL_12V_CONTENT.assumptions ?? ['Kupfer bei 20 °C.', 'Einteilerige Rechnung.']
                ).map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="d2-dialog__foot">
              <button
                type="button"
                className="d2-btn d2-btn--secondary d2-btn--sm"
                onClick={() => setDialogOpen(false)}
              >
                Schließen
              </button>
              <button
                type="button"
                className="d2-btn d2-btn--primary d2-btn--sm"
                onClick={() => setDialogOpen(false)}
              >
                Verstanden
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <SiteFooter />
      <BottomNav />
    </div>
  );
}

function parseZahl(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

function ZapIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M7 1 3 8h3l-1 5 6-8H8l1-4z" fill="currentColor" />
    </svg>
  );
}

function GridIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M1 5h12M1 9h12M5 1v12M9 1v12" stroke="currentColor" strokeWidth="1" fill="none" />
    </svg>
  );
}
