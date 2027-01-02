/**
 * Druckbericht des Planers (PDF über den Druckdialog des Browsers).
 *
 * Es entsteht kein eigenes PDF-Format: Der Bericht ist ein eigenständiges,
 * druckoptimiertes HTML-Dokument. Der Nutzer speichert es im Druckdialog als
 * PDF. So bleibt die Anwendung ohne Backend und ohne zusätzliche Abhängigkeit.
 *
 * Grundregeln:
 *  - Alle Zahlen und Befunde stammen aus EINEM Snapshot (Stückliste, Prüfbericht,
 *    Planstand). Der Bericht kombiniert keine Stände.
 *  - Ein gesperrter Plan erzeugt KEINEN Bericht mit Stückliste; nur die
 *    kritischen Befunde werden ausgegeben.
 *  - Jeder Bericht trägt Entwurf/Softwareprüfung-Status, Planstand, Engine-Version,
 *    Modellgrenzen und den Hinweis, dass dies keine normative Abnahme ist.
 */
import { formatFixedComma } from '../../nodes/formatNumber';
import { WATER_PRINT_DISCLAIMER, WATER_PRINT_PLAN_SCOPE_NOTE } from '../../../lib/water/verificationScope';
import type { BomData, ForumMarkdownWarning } from './bom';
import {
  componentTypeInfo,
  formatCrossSectionDe,
  formatScheduleEndpoint,
  lengthsDiverge,
  sortedCableEntries,
} from './bom';
import type { ReleaseAssessment } from './releaseStatus';
import type { VerificationSummary } from './verificationWarnings';
import { toPlainGerman } from './plainGerman';

/** Formatiert einen ISO-Zeitstempel oder ein Date-Objekt deutsch lesbar (N2). */
export function formatReportTimestamp(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return typeof value === 'string' ? value : '';
  return `${new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)} Uhr`;
}

export interface PrintReportInput {
  bom: BomData;
  summary: VerificationSummary | null;
  assessment: ReleaseAssessment;
  /** Zeitpunkt der Erzeugung (ISO), nur zur Anzeige. */
  generatedAt: string;
  projectName: string;
  /**
   * AUD-004: Schaltplan als eingebettetes Bild. Vorher war der Bericht eine
   * reine Stücklisten-/Prüfliste und der Plan musste separat als PNG exportiert
   * werden — zwei Dateien, die auseinanderlaufen konnten. Der Bericht ist jetzt
   * EIN Übergabedokument aus demselben Snapshot.
   */
  planImage?: PlanImageInput;
  /**
   * Grund, warum kein Schaltplan eingebettet werden konnte. Wird ausdrücklich
   * im Bericht genannt statt das Bild stillschweigend wegzulassen.
   */
  planImageError?: string;
  /**
   * Gewerk des aufgenommenen Bildes. `capturePlanImage` folgt dem
   * Ansichtsmodus, die Verifikation prüft immer die Elektrik. Ohne diese
   * Angabe entstünde im Wassermodus ein Dokument, das einen Wasser-Schaltplan
   * neben einen Elektrik-Prüfbericht stellt und beide für geprüft hält.
   */
  planViewMode?: 'electric' | 'water';
  /** Offene Hydraulik- und Frostschutzbefunde im Wassermodus (aus demselben Snapshot). */
  waterWarnings?: readonly ForumMarkdownWarning[];
}

export interface PlanImageInput {
  /** PNG-Data-URL aus `capturePlanImage()`. */
  dataUrl: string;
  width: number;
  height: number;
}

/** HTML-Escaping für jede Nutzer- oder Engine-Zeichenkette. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const DISCLAIMER =
  'Dieser Bericht ist eine Software-Auswertung des Planungsstands. Er ersetzt keine Prüfung durch eine qualifizierte Elektrofachkraft, keine normative Abnahme und keine Herstellerfreigabe. Offene Angaben und Modellgrenzen sind unten ausgewiesen.';

const WATER_DISCLAIMER = WATER_PRINT_DISCLAIMER;

function statusBlock(assessment: ReleaseAssessment): string {
  const cls = assessment.status === 'gesperrt' ? 'status status-blocked' : 'status';
  return `<section class="${cls}">
    <h2>Dokumentstatus: ${escapeHtml(assessment.label)}</h2>
    <p>${escapeHtml(assessment.explanation)}</p>
  </section>`;
}

function blockersBlock(assessment: ReleaseAssessment): string {
  if (assessment.blockers.length === 0) return '';
  return `<section>
    <h2>Kritische Befunde (sperren das Dokument)</h2>
    <ul>${assessment.blockers.map((message) => `<li>${escapeHtml(message)}</li>`).join('')}</ul>
  </section>`;
}

function waterFindingsBlock(warnings: readonly ForumMarkdownWarning[] | undefined): string {
  if (!warnings || warnings.length === 0) return '';
  const critical = warnings.filter((w) => w.severity === 'critical' || w.severity === 'error');
  const warning = warnings.filter((w) => w.severity === 'warning');
  const info = warnings.filter(
    (w) => w.severity !== 'critical' && w.severity !== 'error' && w.severity !== 'warning'
  );
  const renderGroup = (heading: string, badge: string, items: readonly ForumMarkdownWarning[]): string => {
    if (items.length === 0) return '';
    const rows = items
      .map(
        (item) =>
          `<li><strong>[${escapeHtml(badge)}]</strong> ${escapeHtml(toPlainGerman(item.message))}</li>`
      )
      .join('');
    return `<h3>${escapeHtml(heading)}</h3><ul>${rows}</ul>`;
  };
  const groups = [
    renderGroup('Kritische Befunde', 'KRITISCH', critical),
    renderGroup('Warnungen', 'WARNUNG', warning),
    renderGroup('Hinweise', 'HINWEIS', info),
  ]
    .filter(Boolean)
    .join('\n');
  return `<section>
    <h2>Prüfhinweise (Wasserplan)</h2>
    ${groups}
  </section>`;
}

function bomBlock(bom: BomData): string {
  const components =
    bom.componentItems && bom.componentItems.length > 0
      ? bom.componentItems
          .map((item) => {
            const meta =
              item.manufacturer || item.model
                ? `<br><span class="meta">${escapeHtml([item.manufacturer, item.model].filter(Boolean).join(' · '))}</span>`
                : '';
            return `<tr><td>${escapeHtml(item.label)}${meta}</td><td class="num">${item.count}</td><td>Stk</td></tr>`;
          })
          .join('')
      : Object.entries(bom.counts)
          .map(
            ([type, count]) =>
              `<tr><td>${escapeHtml(componentTypeInfo(type).label)}</td><td class="num">${count}</td><td>Stk</td></tr>`
          )
          .join('');
  const fuses = (bom.fuses ?? [])
    .map(
      (fuse) => `<tr><td>${escapeHtml(fuse.label)}</td><td class="num">${fuse.count}</td><td>Stk</td></tr>`
    )
    .join('');
  const dcReturn = bom.dcReturnLengths ?? {};
  const cables = sortedCableEntries(bom.cableLengths)
    .map(([cs, meters]) => {
      const ret = dcReturn[cs] ?? 0;
      const label =
        ret > 0
          ? `Leitung ${formatCrossSectionDe(cs)} mm² (inkl. ${formatFixedComma(ret)} m Minus-Rückleitung)`
          : `Leitung ${formatCrossSectionDe(cs)} mm²`;
      return `<tr><td>${escapeHtml(label)}</td><td class="num">${formatFixedComma(meters + ret)}</td><td>m</td></tr>`;
    })
    .join('');
  const acCables = bom.acCableLengths
    ? sortedCableEntries(bom.acCableLengths)
        .map(
          ([cs, meters]) =>
            `<tr><td>230-V-Mantelleitung 3G ${escapeHtml(formatCrossSectionDe(cs))} mm²</td><td class="num">${formatFixedComma(meters)}</td><td>m</td></tr>`
        )
        .join('')
    : '';
  const lugs = (bom.cableLugs ?? [])
    .map((lug) => `<tr><td>${escapeHtml(lug.label)}</td><td class="num">${lug.count}</td><td>Stk</td></tr>`)
    .join('');
  const recommended = (bom.recommendedItems ?? [])
    .map(
      (item) =>
        `<tr><td>${escapeHtml(item.label)} (Empfehlung)</td><td class="num">${item.count}</td><td>Stk</td></tr>`
    )
    .join('');
  const conduits = (bom.conduits ?? [])
    .map((entry) =>
      entry.estimatedLengthM !== null
        ? `<tr><td>${escapeHtml(entry.label)} (aus Kabelstrecken geschätzt)</td><td class="num">${formatFixedComma(entry.estimatedLengthM)}</td><td>m</td></tr>`
        : `<tr><td>${escapeHtml(entry.label)}</td><td class="num">${entry.count}</td><td>Stk</td></tr>`
    )
    .join('');
  const pipes =
    bom.waterPipes && bom.waterPipes.length > 0
      ? bom.waterPipes
          .map(
            (pipe) =>
              `<tr><td>${escapeHtml(pipe.label)}</td><td class="num">${formatFixedComma(pipe.meters)}</td><td>m</td></tr>`
          )
          .join('')
      : Object.entries(bom.pipeLengths)
          .map(
            ([type, meters]) =>
              `<tr><td>${type === 'gray' ? 'Abwasserrohr' : type === 'hot' ? 'Warmwasserrohr' : 'Frischwasserrohr'}</td><td class="num">${formatFixedComma(meters)}</td><td>m</td></tr>`
          )
          .join('');
  const waterFittings = (bom.waterFittings ?? [])
    .map((fitting) => {
      const dim = fitting.innerDiameterMm !== null ? `Ø ${fitting.innerDiameterMm} mm` : 'Ø nicht angegeben';
      return `<tr><td>Schlauchschellen (W4) &amp; ${fitting.fittingCount} × Fittings (${escapeHtml(dim)})</td><td class="num">${fitting.clampCount}</td><td>Stk</td></tr>`;
    })
    .join('');
  const rows = components + fuses + cables + acCables + conduits + lugs + recommended + pipes + waterFittings;
  const assumptions = bom.lengthAssumptions
    .map((entry) => {
      const text =
        entry.source === 'fallback'
          ? entry.meters === 0
            ? 'keine Kabellängen vorhanden'
            : `${formatFixedComma(entry.meters)} m Platzhalter (keine Länge eingetragen, keine Route)`
          : entry.source === 'assumed' && entry.storedM === undefined && entry.routedM === undefined
            ? `ca. ${formatFixedComma(entry.meters)} m (aus Kabelstrecken geschätzt)`
            : `${formatFixedComma(entry.meters)} m verwendet (eingetragen ${entry.storedM !== undefined ? formatFixedComma(entry.storedM) : '–'} m, geroutet ${entry.routedM !== undefined ? formatFixedComma(entry.routedM) : '–'} m${lengthsDiverge(entry) ? ', Abweichung > 10 %' : ''})`;
      return `<li><strong>${escapeHtml(entry.label)}</strong>: ${escapeHtml(text)}</li>`;
    })
    .join('');
  return `<section>
    <h2>Stückliste</h2>
    ${rows ? `<table><thead><tr><th>Position</th><th class="num">Menge</th><th>Einheit</th></tr></thead><tbody>${rows}</tbody></table>` : '<p>Keine Bauteile oder Leitungen im Plan.</p>'}
    ${assumptions ? `<h3>Längenhinweise</h3><ul>${assumptions}</ul>` : ''}
  </section>`;
}

function cableScheduleBlock(bom: BomData): string {
  const schedule = bom.cableSchedule ?? [];
  if (schedule.length === 0) return '';
  const rows = schedule
    .map((row) => {
      const dcVoltage = row.voltageUnverifiable ? undefined : (row.displayVoltageV ?? bom.systemVoltageV);
      const domainLabel =
        row.domain === 'AC_230V'
          ? '230 V AC'
          : row.domain === 'Solar'
            ? 'Solar'
            : dcVoltage !== undefined
              ? `${dcVoltage} V DC`
              : 'DC';
      const fromText = formatScheduleEndpoint(row.fromLabel, row.fromDesignator, row.fromPolarity);
      const toText = formatScheduleEndpoint(row.toLabel, row.toDesignator, row.toPolarity);
      const dropText =
        row.voltageDropPercent === null
          ? '—'
          : `${row.voltageDropPercent.toFixed(2).replace('.', ',')} %${row.hasDropError ? ' (!)' : ''}`;
      return `<tr>
        <td class="mono"><strong>${escapeHtml(row.wireId)}</strong></td>
        <td>${escapeHtml(fromText)}</td>
        <td>${escapeHtml(toText)}</td>
        <td>${escapeHtml(domainLabel)}</td>
        <td class="num mono">${escapeHtml(formatFixedComma(row.currentA))} A</td>
        <td class="num mono">${escapeHtml(formatFixedComma(row.lengthM))} m</td>
        <td class="num mono">${escapeHtml(formatCrossSectionDe(row.crossSectionMm2))} mm²</td>
        <td class="num mono">${escapeHtml(dropText)}</td>
        <td class="mono">${escapeHtml(row.fuseLabel)}</td>
        <td>${escapeHtml(row.terminationSummary)}</td>
      </tr>`;
    })
    .join('');
  return `<section class="cable-schedule-sheet">
    <h2>Kabelplan (Punkt-zu-Punkt)</h2>
    <table>
      <thead>
        <tr>
          <th>Kabel-ID</th>
          <th>Von</th>
          <th>Nach</th>
          <th>Domäne</th>
          <th class="num">Strom</th>
          <th class="num">Länge</th>
          <th class="num">Querschnitt</th>
          <th class="num">ΔU</th>
          <th>Sicherung</th>
          <th>Anschlüsse (Von / Nach)</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  </section>`;
}

function cableMarkersBlock(bom: BomData): string {
  const schedule = bom.cableSchedule ?? [];
  if (schedule.length === 0) return '';
  const cards = schedule
    .map((row) => {
      const cs = `${formatCrossSectionDe(row.crossSectionMm2)} mm²`;
      const fromText = formatScheduleEndpoint(row.fromLabel, row.fromDesignator, row.fromPolarity);
      const toText = formatScheduleEndpoint(row.toLabel, row.toDesignator, row.toPolarity);
      const endAHeader = row.fromPolarity
        ? `${row.wireId} · Ende A (${row.fromPolarity})`
        : `${row.wireId} · Ende A`;
      const endBHeader = row.toPolarity
        ? `${row.wireId} · Ende B (${row.toPolarity})`
        : `${row.wireId} · Ende B`;
      const endA = `<div class="marker-strip">
        <div class="marker-id">${escapeHtml(endAHeader)}</div>
        <div class="marker-route">${escapeHtml(fromText)} → ${escapeHtml(toText)}</div>
        <div class="marker-meta">${escapeHtml(cs)} · ${escapeHtml(row.fromTermination)}</div>
      </div>`;
      const endB = `<div class="marker-strip">
        <div class="marker-id">${escapeHtml(endBHeader)}</div>
        <div class="marker-route">${escapeHtml(toText)} ← ${escapeHtml(fromText)}</div>
        <div class="marker-meta">${escapeHtml(cs)} · ${escapeHtml(row.toTermination)}</div>
      </div>`;
      return `<div class="marker-pair">${endA}${endB}</div>`;
    })
    .join('');
  return `<section class="markers-sheet">
    <h2>Kabelmarker (beidseitig zum Ausschneiden)</h2>
    <p class="meta">Jede Leitung erhält zwei Markierungsstreifen (Ende A am Abgang, Ende B am Ziel) für die eindeutige Zuordnung bei Montage und Wartung.</p>
    <div class="marker-grid">${cards}</div>
  </section>`;
}

function verificationBlock(summary: VerificationSummary | null): string {
  if (summary === null) return '<section><h2>Prüfbericht</h2><p>Keine Prüfung vorhanden.</p></section>';
  const findings = summary.findings
    .map((finding) => {
      const plainSource = finding.source ? toPlainGerman(finding.source) : '';
      return `<li>${escapeHtml(toPlainGerman(finding.message))}${plainSource ? ` <em>(${escapeHtml(plainSource)})</em>` : ''}</li>`;
    })
    .join('');
  return `<section>
    <h2>Prüfbericht</h2>
    <p>${escapeHtml(summary.headline)}</p>
    <table>
      <tbody>
        <tr><th>Regeln angewandt</th><td class="num">${summary.exercised}</td></tr>
        <tr><th>bestanden</th><td class="num">${summary.passed}</td></tr>
        <tr><th>nicht erfüllt</th><td class="num">${summary.failed}</td></tr>
        <tr><th>Angaben fehlen (nicht prüfbar)</th><td class="num">${summary.unprovable}</td></tr>
        <tr><th>nicht zutreffend (kein Gegenstand im Plan)</th><td class="num">${summary.notApplicable}</td></tr>
      </tbody>
    </table>
    ${findings ? `<h3>Befunde</h3><ul>${findings}</ul>` : '<p>Keine offenen Befunde.</p>'}
    <h3>Modellgrenzen und Annahmen</h3>
    <ul>${summary.limitations.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>
  </section>`;
}

/**
 * AUD-004: Der Schaltplan als eigene Seite.
 *
 * Ein Übergabedokument ohne Plan ist eine Einkaufsliste. Das Bild steht auf
 * einer eigenen Seite (`break-before: page`), damit eine lange Stückliste den
 * Plan nicht auf Restzeilen quetscht, und wird proportional auf die Satzbreite
 * begrenzt. Ein fehlendes Bild wird BENANNT, nicht verschwiegen.
 */
function planImageBlock(
  image: PlanImageInput | undefined,
  error: string | undefined,
  viewMode: 'electric' | 'water' = 'electric'
): string {
  if (image) {
    const ratio = image.width > 0 && image.height > 0 ? image.height / image.width : 0;
    // Querformatige Pläne dürfen die Seite nicht überlaufen lassen: die Höhe
    // wird gegen das nutzbare A4-Fenster begrenzt (297mm − 2×16mm Rand,
    // abzüglich Überschrift). Beide Grenzen greifen über max-*, das Seiten-
    // verhältnis bleibt über das Attribut-Verhältnis erhalten.
    const maxHeightMm = ratio > 1.2 ? 240 : 200;
    const isWater = viewMode === 'water';
    const heading = isWater ? 'Wasserplan (Übersicht)' : 'Schaltplan';
    const alt = isWater
      ? 'Übersicht der geplanten Wasserinstallation'
      : 'Schaltplan der geplanten Elektroinstallation';
    const scopeNote = isWater
      ? `<p class="meta">${escapeHtml(WATER_PRINT_PLAN_SCOPE_NOTE)}</p>`
      : '<p class="meta">Aufnahme desselben Planstands wie Stückliste und Prüfbericht.</p>';
    return `<section class="plan-sheet">
    <h2>${escapeHtml(heading)}</h2>
    ${scopeNote}
    <img class="plan-image" src="${escapeHtml(image.dataUrl)}" alt="${escapeHtml(alt)}" width="${image.width}" height="${image.height}" style="max-height:${maxHeightMm}mm">
  </section>`;
  }
  const isWater = viewMode === 'water';
  const reason =
    error ??
    (isWater
      ? 'Der Wasserplan konnte nicht eingebettet werden. Erzeuge ihn zusätzlich über „Plan als Bild exportieren".'
      : 'Der Schaltplan konnte nicht eingebettet werden. Erzeuge ihn zusätzlich über „Plan als Bild exportieren".');
  return `<section class="plan-sheet">
    <h2>${isWater ? 'Wasserplan (Übersicht)' : 'Schaltplan'}</h2>
    <p><strong>${isWater ? 'Kein Wasserplanbild in diesem Bericht.' : 'Kein Schaltplanbild in diesem Bericht.'}</strong> ${escapeHtml(reason)}</p>
    <p class="meta">${isWater ? 'Die Stückliste bezieht sich dennoch auf den aktuellen Wasserplan.' : 'Stückliste und Prüfbericht beziehen sich dennoch auf den oben genannten Planstand.'}</p>
  </section>`;
}

/**
 * Baut das vollständige HTML-Dokument. Die Funktion ist rein: gleicher Input,
 * gleiches Ergebnis (bis auf nichts — der Zeitstempel kommt von außen).
 */
export function buildPrintReportHtml(input: PrintReportInput): string {
  const { assessment, bom, summary } = input;
  const isWater = input.planViewMode === 'water';
  const blocked = !isWater && assessment.status === 'gesperrt';
  const planRef = assessment.planFingerprintHash ?? 'kein Planstand (leerer Plan)';
  const body = isWater
    ? [
        statusBlock(assessment),
        waterFindingsBlock(input.waterWarnings),
        planImageBlock(input.planImage, input.planImageError, 'water'),
        bomBlock(bom),
      ]
        .filter(Boolean)
        .join('\n')
    : [
        statusBlock(assessment),
        blockersBlock(assessment),
        blocked
          ? '<section><p><strong>Stückliste und Dokument werden nicht ausgegeben, solange kritische Befunde offen sind.</strong></p></section>'
          : // AUD-004: Plan vor die Stückliste — der Leser sieht zuerst die Anlage,
            // dann die Materialliste. Bei gesperrtem Plan kein Bild (wie keine BOM).
            planImageBlock(input.planImage, input.planImageError, input.planViewMode),
        blocked ? '' : bomBlock(bom),
        blocked ? '' : cableScheduleBlock(bom),
        blocked ? '' : cableMarkersBlock(bom),
        verificationBlock(summary),
      ].join('\n');
  const reportTitle = isWater
    ? `${input.projectName} – Planungsbericht (Wasser)`
    : `${input.projectName} – Planungsbericht`;
  const metaLine = isWater
    ? `Erzeugt: ${escapeHtml(formatReportTimestamp(input.generatedAt))} · Gewerk: Wasser`
    : `Erzeugt: ${escapeHtml(formatReportTimestamp(input.generatedAt))} · Planstand: <code>${escapeHtml(planRef)}</code>${summary ? ` · Engine ${escapeHtml(summary.engineVersion)} · Zertifikat ${escapeHtml(summary.certificateHash)}` : ''}`;
  const disclaimerText = isWater ? WATER_DISCLAIMER : DISCLAIMER;

  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<title>${escapeHtml(reportTitle)}</title>
<style>
  /* Monochromer Druckstil: Der Bericht läuft in einem eigenen Fenster ohne
     App-CSS und ist für Schwarz-Weiß-Druck gedacht. Farbliterale sind hier
     bewusst vermieden (Design-Token-Regel D-1); der gesperrte Status ist durch
     Text und doppelten Rahmen gekennzeichnet, nicht nur durch Farbe. */
  @page { size: A4; margin: 16mm; }
  body { font-family: system-ui, -apple-system, 'Segoe UI', Arial, sans-serif; color: black; font-size: 11pt; line-height: 1.4; }
  h1 { font-size: 18pt; margin: 0 0 4pt; }
  h2 { font-size: 13pt; margin: 14pt 0 6pt; border-bottom: 1px solid gray; padding-bottom: 2pt; }
  h3 { font-size: 11pt; margin: 10pt 0 4pt; }
  table { width: 100%; border-collapse: collapse; margin: 4pt 0; }
  th, td { border: 1px solid gray; padding: 3pt 5pt; text-align: left; vertical-align: top; }
  th { background: whitesmoke; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 9.5pt; }
  .meta { color: dimgray; font-size: 9pt; }
  .status { border: 1px solid black; padding: 6pt 8pt; margin-top: 8pt; }
  .status-blocked { border: 4px double black; }
  .disclaimer { font-size: 9pt; color: dimgray; border-top: 1px solid gray; margin-top: 16pt; padding-top: 6pt; }
  /* Nachtest Bug 8: break-inside:avoid-page auf JEDER Sektion drückte
     die lange Stückliste komplett auf Seite 2+ — Seite 1 zeigte nur die
     Statusbox. Jetzt: nur Status/Zeilen unzertrennlich, Tabellen dürfen
     umbrechen und ihr Kopf wiederholt sich auf jeder Seite. */
  .status { break-inside: avoid-page; }
  thead { display: table-header-group; }
  tr { break-inside: avoid-page; }
  h2, h3 { break-after: avoid-page; }
  .print-actions { margin: 12pt 0; }
  .print-actions button { font-size: 12pt; padding: 8pt 16pt; cursor: pointer; }
  /* AUD-004: Der Schaltplan bekommt eine eigene Seite und bleibt proportional.
     Kein Beschnitt (object-fit: contain), damit keine Leitung abgeschnitten
     wird — ein unvollständiger Plan ist schlechter als ein kleinerer. */
  .plan-sheet { break-before: page; }
  .plan-image { display: block; width: 100%; height: auto; object-fit: contain; border: 1px solid gray; }
  .cable-schedule-sheet table { font-size: 9pt; }
  .markers-sheet { break-before: page; }
  .marker-grid { display: grid; grid-template-columns: 1fr; gap: 6pt; margin-top: 6pt; }
  .marker-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 6pt; break-inside: avoid-page; }
  .marker-strip { border: 1px dashed black; padding: 4pt 6pt; }
  .marker-id { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-weight: 700; font-size: 10pt; }
  .marker-route { font-size: 8.5pt; margin-top: 1pt; }
  .marker-meta { font-size: 8pt; color: dimgray; margin-top: 1pt; }
  @media print { .print-actions { display: none; } }
</style>
</head>
<body>
<h1>${escapeHtml(reportTitle)}</h1>
<p class="meta">${metaLine}</p>
${body}
<p class="disclaimer">${escapeHtml(disclaimerText)}</p>
<div class="print-actions"><button type="button" onclick="window.print()">Diesen Bericht drucken / als PDF speichern</button></div>
</body>
</html>`;
}

/**
 * Öffnet den Bericht in einem neuen Fenster und startet den Druckdialog.
 * Gibt `false` zurück, wenn der Browser das Fenster blockiert.
 */
/**
 * Öffnet das Druckfenster SYNCHRON im Klick.
 *
 * Browser binden `window.open` an eine laufende Nutzeraktivierung. Die
 * Berichtserzeugung wartet aber auf dynamische Importe, einen Frame und
 * `toPng` — bei großen Plänen dauert das länger als das Aktivierungsfenster.
 * Ein danach geöffnetes Fenster wird kommentarlos blockiert, und der Nutzer
 * hält den Knopf für kaputt.
 *
 * Deshalb wird das Fenster sofort geöffnet und später gefüllt. Scheitert die
 * Erzeugung, schließt der Aufrufer es wieder und meldet den Grund.
 */
export function openPrintReportWindow(): Window | null {
  // Kein `noopener` im Feature-String: Dann liefert `window.open` immer `null`.
  // Stattdessen die Verbindung nach dem Öffnen kappen.
  const win = window.open('', '_blank');
  if (!win) return null;
  win.opener = null;
  try {
    win.document.title = 'Planungsbericht wird erstellt…';
    win.document.open();
    win.document.write(
      '<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Planungsbericht wird erstellt…</title></head>' +
        '<body style="font-family:system-ui,sans-serif;padding:2rem;color:#333">' +
        '<p><strong>Planungsbericht wird erstellt…</strong></p>' +
        '<p>Der Schaltplan wird aufgenommen. Bitte dieses Fenster geöffnet lassen.</p>' +
        '</body></html>'
    );
    win.document.close();
  } catch {
    /* Ein Fenster ohne Platzhalter ist noch kein Fehler — es wird gleich gefüllt. */
  }
  return win;
}

export function openPrintReport(html: string, targetWindow?: Window | null): boolean {
  const win = targetWindow ?? openPrintReportWindow();
  if (!win) return false;
  win.opener = null;
  // Nachtest Bug 8: Titel vor dem Schreiben, Druck genau einmal nach load.
  // Ein fester Timer druckte bei langsamem Rendern „about:blank“.
  const title = /<title>([\s\S]*?)<\/title>/.exec(html)?.[1];
  if (title) win.document.title = title.replace(/&amp;/g, '&');
  let printed = false;
  const printOnce = () => {
    if (printed) return;
    printed = true;
    try {
      win.focus?.();
    } catch {
      /* Fokus ist Komfort; der Druck darf daran nicht scheitern. */
    }
    try {
      win.print();
    } catch {
      /* Der Knopf im Dokument bleibt als manueller Ausweg. */
    }
  };
  win.document.open();
  win.document.write(html);
  win.document.close();
  if (win.document.readyState === 'complete') printOnce();
  else win.addEventListener('load', printOnce, { once: true });
  // Absicherung, falls `load` nicht mehr feuert.
  win.setTimeout(printOnce, 1500);
  return true;
}
