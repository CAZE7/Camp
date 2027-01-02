import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { WarningCenter, consequence, nextStep, valueWithUnit } from './WarningCenter';
import type { ValidationWarning } from '../hooks/useLiveValidation';
import { AC_230V_SCOPE_ITEMS } from '../../../lib/verify/acScope';
import { clearCableRoutes, publishCableRouteFinalValidation } from '../../edges/utils/cableRouteStore';
import { validateFinalRouting } from '../../../lib/routing/finalValidation';
import type { NodeRect, RoutedEdge } from '../../../lib/routing/invariants';
import { usePlannerStore } from '../../../store/usePlannerStore';

/**
 * AUDIT A5/A6 — die Warn-Zentrale muss auch ohne Sehen und ohne Maus lesbar sein.
 *
 * Der Audit hat zwei konkrete Ausfälle gemessen:
 *
 *  · **A6 (Screenreader):** Die Live-Region (`role="status"`,
 *    `aria-live="polite"`) stand HINTER dem frühen `return` für „keine
 *    Hinweise“. Ein neu hinzugekommener kritischer Hinweis wurde dadurch nie
 *    angesagt: Der Knoten erschien mit seinem Inhalt zusammen, statt seinen
 *    Inhalt zu wechseln — Screenreader lesen live-Regionen aber nur vor, wenn
 *    sich der Text IN einem bereits vorhandenen Knoten ändert.
 *  · **A5 (Schwere ohne Farbe):** Die Schwere hing unter 1280 px allein am
 *    Hintergrund (rot/gelb/blau). Wer Rot nicht unterscheiden kann, sah die
 *    Zahl, aber nicht, dass es kritisch ist.
 */

const warning = (over: Partial<ValidationWarning> = {}): ValidationWarning => ({
  id: 'w1',
  category: 'safety',
  type: 'critical',
  title: 'Leitung thermisch überlastet',
  message: 'Kritisch: Die Leitung führt zu viel Strom.',
  ...over,
});

/** Panel öffnen — die Wert-/Lösungszeilen existieren nur im aufgeklappten Zustand. */
function openPanel(warnings: ValidationWarning[]) {
  render(<WarningCenter warnings={warnings} />);
  fireEvent.click(screen.getByRole('button', { name: /Planungsprüfung öffnen/ }));
}

describe('WarningCenter — Barrierefreiheit (AUDIT A5/A6)', () => {
  // Regression #633: Die Werkzeugleiste ist Graphit. Der Chip trug weiter die
  // Seitenfarbe `text-moss` und kam dort auf 2,17:1 (axe, WCAG 1.4.3).
  it('zeigt „Keine Hinweise“ in den Statusfarben der dunklen Leiste', () => {
    render(<WarningCenter warnings={[]} />);

    const chip = screen.getByText('Keine Hinweise');
    expect(chip).toHaveClass('text-chrome-ok', 'border-chrome-ok');
    expect(chip.className).not.toMatch(/moss/);
  });

  it('A6: die Live-Region existiert AUCH im Zustand „keine Hinweise“', () => {
    render(<WarningCenter warnings={[]} />);

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('Keine Prüfhinweise im Plan.');
  });

  it('A6: dieselbe Live-Region meldet Anzahl und kritische Treffer', () => {
    const { rerender } = render(<WarningCenter warnings={[]} />);
    expect(screen.getByRole('status')).toHaveTextContent('Keine Prüfhinweise im Plan.');

    rerender(
      <WarningCenter warnings={[warning(), warning({ id: 'w2', type: 'info', category: 'estimation' })]} />
    );

    // Der Knoten bleibt bestehen, nur sein Inhalt wechselt — genau das löst die
    // Ansage aus. Zusätzlich wird die kritische Zahl genannt, nicht nur „2“.
    expect(screen.getByRole('status')).toHaveTextContent('2 Prüfhinweise im Plan, davon 1 kritisch.');
  });

  it('A5: die Schwere steht als Wort im Abzeichen, nicht nur als Rotton', () => {
    render(<WarningCenter warnings={[warning()]} />);

    expect(screen.getByRole('button', { name: /Planungsprüfung öffnen/ })).toHaveTextContent('1 kritisch');
  });

  it('A5: bei bloßen Hinweisen steht die Schwere ebenfalls als Wort da', () => {
    render(<WarningCenter warnings={[warning({ type: 'info', category: 'estimation' })]} />);

    const badge = screen.getByRole('button', { name: /Planungsprüfung öffnen/ });
    expect(badge).toHaveTextContent('1 Hinweis');
    expect(badge).not.toHaveTextContent('kritisch');
  });

  it('die Zahl im Abzeichen ist die Zahl der KRITISCHEN Hinweise, nicht die Gesamtzahl', () => {
    // Vorher stand hier `warnings.length` mit dem Wort der schwersten Stufe:
    // 3 Hinweise (2 kritisch) lasen sich als „3 Kritisch“, während die
    // Leiste darunter „2 kritische Probleme offen“ meldete.
    render(
      <WarningCenter
        warnings={[
          warning(),
          warning({ id: 'w2' }),
          warning({ id: 'w3', type: 'info', category: 'estimation' }),
        ]}
      />
    );

    const badge = screen.getByRole('button', { name: /Planungsprüfung öffnen/ });
    // Genau diese Zeile war vorher „3 Kritisch“ — die Gesamtzahl mit dem
    // Wort der schwersten Stufe.
    expect(badge).toHaveTextContent(/^2 von 3 kritisch$/);
  });

  it('zeigt einen Routing-Lock-Konflikt anklickbar im Plan', () => {
    const warningForLockedEdge = warning({
      id: 'route-lock-I1-locked-wire-obstacle',
      category: 'routing',
      type: 'critical',
      title: 'Fixierte Leitung kollidiert mit einem Bauteil',
      focusId: 'locked-wire',
      focusType: 'edge',
      ruleId: 'ROUTE-LOCK-I1',
      remedy: 'Leitung entsperren und die Bauteile anpassen.',
      message: 'Segment trifft das Bauteil obstacle.',
    });
    const fixed: ValidationWarning[] = [];
    render(<WarningCenter warnings={[warningForLockedEdge]} onFix={(value) => fixed.push(value)} />);
    fireEvent.click(screen.getByRole('button', { name: /Planungsprüfung öffnen/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Im Plan zeigen' }));

    expect(fixed).toEqual([warningForLockedEdge]);
  });

  it('Warnstufe ohne kritische Hinweise nennt sich „Warnung“, nicht „Hinweis“', () => {
    render(
      <WarningCenter
        warnings={[
          warning({ type: 'warning', category: 'estimation' }),
          warning({ id: 'w2', type: 'warning' }),
        ]}
      />
    );

    expect(screen.getByRole('button', { name: /Planungsprüfung öffnen/ })).toHaveTextContent('2 Warnungen');
  });
});

describe('WarningCenter — Wert/Einheit und Lösungshinweis (AUDIT UX-001)', () => {
  it('hängt die Einheit NICHT doppelt an, wenn der Wert sie schon trägt', () => {
    // „Ist: 306 A A“ aus dem Prüfbericht: der Melder schreibt die Einheit in
    // `measuredValue`, `unit` wiederholte sie.
    openPanel([
      warning({
        measuredValue: '306 A',
        expectedValue: '≤ 120 A',
        unit: 'A',
      }),
    ]);

    expect(screen.getByText(/Ist:/)).toHaveTextContent('Ist: 306 A · Soll: ≤ 120 A');
    expect(screen.getByText(/Ist:/).textContent).not.toContain('306 A A');
  });

  it('ergänzt die Einheit bei einem nackten Zahlenwert weiterhin', () => {
    openPanel([warning({ measuredValue: '306', unit: 'A' })]);

    expect(screen.getByText(/Ist:/)).toHaveTextContent('Ist: 306 A');
  });

  it('hängt die Einheit nicht an beschreibende Texte und bereinigt Roh-Feldnamen („maxPvVoltage fehlt“)', () => {
    openPanel([
      warning({
        measuredValue: 'maxPvVoltage fehlt',
        expectedValue: 'maxPvIsc laut Datenblatt',
        unit: 'V',
      }),
    ]);

    const line = screen.getByText(/Ist:/);
    expect(line).toHaveTextContent(
      'Ist: max. PV-Eingangsspannung fehlt · Soll: max. PV-Kurzschlussstrom laut Datenblatt'
    );
    expect(line.textContent).not.toContain('maxPvVoltage');
    expect(line.textContent).not.toContain('maxPvIsc');
    expect(line.textContent).not.toContain('fehlt V');
  });

  it('H7: zeigt bei überlasteter Sicherung (I_b > I_n, aber I_b ≤ I_z) niemals „Leitung im grünen Bereich“', () => {
    openPanel([
      warning({
        id: 'verify-AMP-001-ib-in-iz-edge-e-inv-0',
        type: 'critical',
        title: 'Überlastschutz & Leitungsbelastbarkeit',
        message: 'Kritisch: Betriebsstrom 52,3 A übersteigt die 50-A-Sicherung.',
        details: { ibA: 52.29, inA: 50, izA: 84 },
      }),
    ]);

    expect(screen.getByText(/Sicherung überlastet/)).toBeInTheDocument();
    expect(screen.queryByText(/Leitung im grünen Bereich/)).toBeNull();
  });

  it('B-04: bündelt wiederholte unprovable-Datenblatthinweise derselben Prüfregel aufklappbar', () => {
    openPanel([
      warning({
        id: 'verify-AMP-002-1',
        type: 'info',
        status: 'incomplete',
        ruleId: 'AMP-002-i2-coord',
        title: 'Auslöseverhalten (I₂-Koordination)',
        message: 'Herstellerkennlinie fehlt für Sicherung 1.',
      }),
      warning({
        id: 'verify-AMP-002-2',
        type: 'info',
        status: 'incomplete',
        ruleId: 'AMP-002-i2-coord',
        title: 'Auslöseverhalten (I₂-Koordination)',
        message: 'Herstellerkennlinie fehlt für Sicherung 2.',
      }),
    ]);

    expect(screen.getByTestId('warning-group-AMP-002-i2-coord')).toHaveTextContent(
      '2× gleichartiger Hinweis'
    );
    fireEvent.click(screen.getByRole('button', { name: /Alle 2 betroffenen Stellen einzeln anzeigen/ }));
    expect(screen.getByText(/Sicherung 1/)).toBeInTheDocument();
    expect(screen.getByText(/Sicherung 2/)).toBeInTheDocument();
  });
});

describe('nextStep — der Lösungshinweis muss zum Befund passen', () => {
  it('UNBEKANNTES MPPT-Fenster → Eingabe anfordern (nicht: Panels reduzieren)', () => {
    // Vorher traf `startsWith('solar-voc-window')` beide Fälle: Die Warnung
    // „maximale PV-Eingangsspannung nicht eingetragen“ bekam die Anleitung
    // „weniger Panels in Serie“ — ein Ratschlag zum falschen Problem.
    const unknown = nextStep(warning({ id: 'solar-voc-window-unknown-mppt-1' }));
    expect(unknown).toContain('maximale PV-Eingangsspannung');
    expect(unknown).not.toContain('Anzahl der Panels');

    const exceeded = nextStep(warning({ id: 'solar-voc-window-mppt-1' }));
    expect(exceeded).toContain('Anzahl der Panels');
  });

  it('MPPT-Isc-Lücke und Startspannung nennen die sichtbaren Inspektor-Felder ohne starre 5-V-Regel', () => {
    const iscUnknown = nextStep(warning({ id: 'solar-isc-limit-unknown-mppt-1' }));
    expect(iscUnknown).toContain('Max. PV-Kurzschlussstrom (A)');
    expect(iscUnknown).not.toContain('maxPvIsc');

    const startup = nextStep(warning({ id: 'solar-startup-voltage-mppt-1' }));
    expect(startup).toContain('Startspannungs-Offset (V)');
    expect(startup).toContain('Inspektor des Ladereglers');
    expect(startup).not.toContain('mindestens 5 V');
  });

  it('thermische Überlast → nennt keine Normstufe über 70 mm²', () => {
    const text = nextStep(warning({ id: 'thermal-overload-e-1' }));

    expect(text).not.toContain('über 70 mm² wählen');
    expect(text).toContain('oberhalb von 70 mm² kennt der Planer keinen Normquerschnitt');
    expect(text).toContain('parallel');
  });

  it('nicht absicherbare Leitung, Querschnitt und Spannungsfall haben eigene Hinweise', () => {
    expect(nextStep(warning({ id: 'fuse-not-possible-e-1' }))).toContain('Last aufteilen');
    expect(nextStep(warning({ id: 'cross-section-undersized-e-1' }))).toContain('Querschnitt');
    expect(nextStep(warning({ id: 'drop-not-solvable-e-1' }))).toContain('24/48 V');
  });

  it('AC-Schutzorgan ohne Datenblatt → Datenblattwerte eintragen', () => {
    for (const id of ['ac-descriptor-assumed', 'ac-protection-not-modeled']) {
      expect(nextStep(warning({ id }))).toContain('Leitungs-Inspektor');
    }
  });

  it('fehlende Batterie-Nennspannung → nennt Feld und Inspektor statt des Auffangtextes', () => {
    // Der Hinweis trug keine eigene Vorgabe und fiel in „Zeige die betroffene
    // Stelle im Plan und ergänze die dort beschriebene Komponente." — die Karte
    // nannte Feld (`battery.nominalVoltage`) und Inspektor längst im Problemtext,
    // die Lösungszeile wiederholte davon nichts.
    const text = nextStep(warning({ id: 'mixed-voltage-unknown' }));
    expect(text).toContain('Nennspannung');
    expect(text).toContain('Inspektor jeder Batterie');
    expect(text).not.toContain('Zeige die betroffene Stelle im Plan');
  });

  it('Wechselrichter-Ausgang → Modellgrenze statt FI-Auftrag', () => {
    const text = nextStep(
      warning({
        id: 'verify-RCD-005-loop-impedance-edge-e-inv-induct-5',
        ruleId: 'RCD-005-loop-impedance',
        message:
          'Hinweis: Abschaltbedingung auf Leitung e-inv-induct nicht entscheidbar (inverter-limited): Wechselrichter-Ausgänge sind elektronisch strombegrenzt.',
      })
    );
    expect(text).toContain('Kein Fehler im Plan');
    expect(text).toContain('Datenblatt');
    expect(text).not.toContain('FI/LS-Schutz durch eine Elektrofachkraft');
  });

  it('jeder Altbefund hat eine eigene Vorgabe — der Auffangtext bleibt die Ausnahme', () => {
    const legacyIds = ['mixed-voltage-unknown', 'mixed-voltage-batteries', 'solar-overload'];
    for (const id of legacyIds) {
      expect(nextStep(warning({ id })), id).not.toContain('Zeige die betroffene Stelle im Plan');
    }
  });
});

describe('valueWithUnit', () => {
  it('liefert den Platzhalter für einen fehlenden Wert', () => {
    expect(valueWithUnit(undefined, 'A')).toBe('—');
  });

  it('ergänzt nur nackte Zahlen (auch mit ≈/≤)', () => {
    expect(valueWithUnit('12', 'A')).toBe('12 A');
    expect(valueWithUnit('≈ 12', 'A')).toBe('≈ 12 A');
    expect(valueWithUnit('12 A', 'A')).toBe('12 A');
    expect(valueWithUnit('Voc fehlt', 'V')).toBe('Voc fehlt');
    expect(valueWithUnit('2 × ohne Angabe', 'V')).toBe('2 × ohne Angabe');
  });
});

describe('consequence — Folge-Zeile passt zum Befund', () => {
  const gaps = [
    'mixed-voltage-unknown',
    'solar-voc-window-unknown-charger-1',
    'solar-voc-missing-solar-1',
    'solar-voc-uncomputable-solar-1',
    'ac-descriptor-assumed',
    'ac-protection-not-modeled',
    'ac-breaking-capacity-reach',
    'ac-missing-input-missing-length',
    'sc-bank-unknown',
    'sc-fuse-type-unknown',
  ];

  it('Datenlücken melden „ungeprüft“ statt einer falschen Schätzfolge', () => {
    for (const id of gaps) {
      const text = consequence(warning({ id, category: 'estimation' }));
      expect(text, id).toContain('ungeprüft');
      expect(text, id).not.toContain('Reichweite');
    }
  });

  it('echte Defekte behalten die Kategorie-Folge', () => {
    // „missing-fuse“/„missing-rcd“ klingen wie die Lücken, sind aber Defekte:
    // Ihre Folge ist die Sicherheitsfolge, nicht „ungeprüft“.
    for (const id of ['missing-fuse-e1', 'missing-rcd-shore-1', 'inverter-missing-rcd-inv-1']) {
      const text = consequence(warning({ id }));
      expect(text, id).toContain('Stromschlaggefahr');
    }
    expect(consequence(warning({ id: 'battery-capacity', category: 'estimation' }))).toContain('Reichweite');
  });
});

/**
 * Nutzer-Rückmeldung 2026-10-26: Rechts in der Werkzeugleiste standen zwei
 * Zahl-Plaketten mit Warndreieck — „2 Regelverl.“ (Kabeltrassen) und „20“
 * (Planungsprüfung). Beides sind Prüfbefunde, beide sahen gleich aus, keine
 * sagte, was sie zählt. Jetzt gibt es EINEN Einstieg: eine Zahl über beide
 * Quellen und im Bericht zwei Abschnitte.
 */
describe('WarningCenter — gemeinsamer Prüf-Einstieg mit Kabeltrassen', () => {
  const crossingNodes: NodeRect[] = [
    { id: 'a', x: 0, y: 0, width: 100, height: 100 },
    { id: 'b', x: 200, y: 0, width: 100, height: 100 },
    { id: 'obstacle', x: 140, y: 0, width: 100, height: 100 },
  ];
  const routedEdge: RoutedEdge[] = [
    {
      id: 'e1',
      source: 'a',
      target: 'b',
      waypoints: [
        { x: 0, y: 70 },
        { x: 300, y: 70 },
      ],
    },
  ];

  afterEach(() => {
    cleanup();
    clearCableRoutes();
  });

  const publishInvalidRouting = () =>
    act(() => {
      publishCableRouteFinalValidation(validateFinalRouting(routedEdge, crossingNodes));
    });

  it('zählt Trassen-Regelverletzungen in dieselbe Zahl wie die Planungsbefunde', () => {
    publishInvalidRouting();
    render(<WarningCenter warnings={[warning({ type: 'info', category: 'estimation' })]} />);

    // 1 Planungshinweis + 1 Regelverletzung = EINE Zahl, ein Einstieg.
    const chip = screen.getByRole('button', { name: /Planungsprüfung öffnen/ });
    expect(chip).toHaveTextContent('2 Befunde');
    expect(chip.getAttribute('aria-label')).toContain('davon 1 im Kabelrouting');
    expect(chip.getAttribute('aria-label')).not.toContain('Regelverl.');
  });

  it('zeigt die Trassen-Regelverletzungen als eigenen Abschnitt im Bericht', () => {
    publishInvalidRouting();
    render(<WarningCenter warnings={[warning()]} />);
    fireEvent.click(screen.getByRole('button', { name: /Planungsprüfung öffnen/ }));

    const section = screen.getByTestId('routing-status-invalid');
    expect(section).toHaveTextContent('Kabeltrassen');
    expect(section).toHaveTextContent('Routing nicht verifiziert: 1 Regelverletzung');
    expect(section).toHaveTextContent('Bauteil-Kollisionen: 1');
    expect(section.textContent).not.toMatch(/\bI[123]\b/);
  });

  it('zeigt den Einstieg auch ohne Planungsbefunde, wenn die Trassen Befunde haben', () => {
    publishInvalidRouting();
    render(<WarningCenter warnings={[]} />);

    // Vorher stand hier „Keine Hinweise“ — ein Plan mit 2 Kabelfehlern hätte
    // damit „alles in Ordnung“ gemeldet.
    expect(screen.queryByText('Keine Hinweise')).not.toBeInTheDocument();
    const chip = screen.getByRole('button', { name: /Planungsprüfung öffnen/ });
    expect(chip).toHaveTextContent('1 Befund');
  });

  it('lässt die Trassen im Wasserplan außen vor (includeRouting=false)', () => {
    publishInvalidRouting();
    render(<WarningCenter warnings={[]} includeRouting={false} />);

    expect(screen.getByText('Keine Hinweise')).toBeInTheDocument();
    expect(screen.queryByTestId('routing-status-invalid')).not.toBeInTheDocument();
  });

  it('nennt bei kritischen Planungsbefunden weiter beide Zahlen', () => {
    publishInvalidRouting();
    render(<WarningCenter warnings={[warning(), warning({ id: 'w2', type: 'info' })]} />);

    const chip = screen.getByRole('button', { name: /Planungsprüfung öffnen/ });
    expect(chip).toHaveTextContent(/^1 von 3 kritisch$/);
  });

  it('bleibt geöffnet, wenn Planungsbefunde auf 0 fallen, solange Routing-Befunde aktiv sind, und schließt erst wenn auch diese behoben sind', () => {
    publishInvalidRouting();
    const { rerender } = render(<WarningCenter warnings={[warning()]} />);

    fireEvent.click(screen.getByRole('button', { name: /Planungsprüfung öffnen/ }));
    expect(screen.getByRole('dialog', { name: 'Planungsprüfung' })).toBeInTheDocument();

    rerender(<WarningCenter warnings={[]} />);
    expect(screen.getByRole('dialog', { name: 'Planungsprüfung' })).toBeInTheDocument();
    expect(screen.getByTestId('routing-status-invalid')).toBeInTheDocument();

    act(() => {
      clearCableRoutes();
    });
    expect(screen.queryByRole('dialog', { name: 'Planungsprüfung' })).not.toBeInTheDocument();
    expect(screen.getByText('Keine Hinweise')).toBeInTheDocument();
  });
});

describe('WarningCenter — NET-003 (230-V-Modellgrenzen)', () => {
  it('zeigt die nicht überprüfbaren Gegenstände einzeln mit Bewertungsstufe', () => {
    const scopeWarning = warning({
      id: 'w-ac',
      type: 'info',
      category: 'estimation',
      title: '230-V-Modellgrenzen sind ausgewiesen',
      message: 'Hinweis: 230 V · Leiter & Netzform — nicht überprüfbar.',
      unverified: true,
      ruleId: 'NET-003-ac-model-scope',
      details: {
        acAssessment: 'unverifiable',
        acScopeItems: [
          {
            id: 'separate-conductors',
            group: 'conductors',
            assessment: 'unverifiable',
            title: 'L/N/PE als getrennte Leiter',
            basis: 'Der Plan ist einleiterig.',
            remedy: 'Verdrahtung am Aufbau durch qualifiziertes Personal prüfen.',
          },
          {
            id: 'assumed-network',
            group: 'conductors',
            assessment: 'assumption-based',
            title: 'Netzform aus deklarierten Feldern',
            basis: 'NET-001/002 werten systemForm aus.',
            remedy: 'Datenblattangaben eintragen.',
          },
        ],
      },
    });
    openPanel([scopeWarning]);
    fireEvent.click(screen.getByRole('button', { name: /Warum\? Technische Details/ }));

    const block = screen.getByTestId('ac-scope-items');
    expect(block).toHaveTextContent('230-V-Modellgrenzen');
    expect(block).toHaveTextContent('nicht überprüfbar');
    expect(block).toHaveTextContent('mit Annahmen bewertet');
    expect(block).toHaveTextContent('L/N/PE als getrennte Leiter');
    expect(block).toHaveTextContent('Der Plan ist einleiterig.');
    expect(block).toHaveTextContent('qualifiziertes Personal');
  });
});

describe('WarningCenter — NET-003 Klartext-Vertrag (E2E fresh-session-retest)', () => {
  it('zeigt im Primärpanel keine Regel-Codes oder Formelzeichen', () => {
    const scopeWarning = warning({
      id: 'w-ac-real',
      type: 'info',
      category: 'estimation',
      title: '230-V-Modellgrenzen sind ausgewiesen',
      message: 'Hinweis: 230 V · Leiter & Netzform — nicht überprüfbar.',
      unverified: true,
      ruleId: 'NET-003-ac-model-scope',
      details: {
        acAssessment: 'unverifiable',
        // Echte Datengrundlage, damit eine neue technische Formulierung den
        // Test sofort bricht statt nur eine handgeschriebene Test-Fixture.
        acScopeItems: AC_230V_SCOPE_ITEMS,
      },
    });
    openPanel([scopeWarning]);

    expect(screen.queryByTestId('ac-scope-items')).not.toBeInTheDocument();
    expect(screen.getByText(/Punkte dieser 230-V-Modellgrenze/)).toBeInTheDocument();
    // jsdom kennt kein `innerText`; textContent ist hier dieselbe Sicht auf den Baum.
    const text = screen.getByRole('dialog', { name: 'Planungsprüfung' }).textContent ?? '';
    expect(text).not.toMatch(/I_[bnz2]|AMP-\d{3}|\(In\s*[≤≥]/);

    fireEvent.click(screen.getByRole('button', { name: /Warum\? Technische Details/ }));
    expect(screen.getByTestId('ac-scope-items')).toHaveTextContent('L/N/PE');
    expect(screen.getByTestId('ac-scope-items')).toHaveTextContent('AMP-001');
  });
});

describe('WarningCenter — Portal & Desktop-Inspector-Offset', () => {
  afterEach(() => {
    cleanup();
    usePlannerStore.setState({ isInspectorOpen: false });
  });

  it('portaliert Dialog und Backdrop außerhalb von .cad-toolbar in .planner-shell', () => {
    usePlannerStore.setState({ isInspectorOpen: true });
    render(
      <div className="planner-shell">
        <div className="cad-toolbar">
          <WarningCenter warnings={[warning()]} />
        </div>
      </div>
    );

    const trigger = screen.getByRole('button', { name: /Planungsprüfung öffnen/ });
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Planungsprüfung' });
    const backdrop = screen.getByRole('button', { name: 'Prüfliste zuklappen' });
    expect(dialog.closest('.cad-toolbar')).toBeNull();
    expect(dialog.closest('.planner-shell')).not.toBeNull();
    expect(backdrop.closest('.cad-toolbar')).toBeNull();
    expect(dialog).toHaveClass('planner-warning-dialog--inspector-open');

    // Klick im portalierten Dialog darf ihn nicht vorzeitig schließen
    fireEvent.mouseDown(dialog);
    expect(screen.getByRole('dialog', { name: 'Planungsprüfung' })).toBeInTheDocument();

    // Escape schließt den Dialog und stellt den Fokus auf den Auslöser wieder her
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Planungsprüfung' })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('setzt keinen Inspector-Offset-Modifier, wenn der Inspector geschlossen ist', () => {
    usePlannerStore.setState({ isInspectorOpen: false });
    openPanel([warning()]);

    const dialog = screen.getByRole('dialog', { name: 'Planungsprüfung' });
    expect(dialog).not.toHaveClass('planner-warning-dialog--inspector-open');
  });

  it('verknüpft Auslöser per aria-controls mit dem modalen Dialog und hält Tab-Fokus im Dialog', () => {
    render(<WarningCenter warnings={[warning()]} />);
    const trigger = screen.getByRole('button', { name: /Planungsprüfung öffnen/ });
    const controlsId = trigger.getAttribute('aria-controls');
    expect(controlsId).toBeTruthy();

    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Planungsprüfung' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('id', controlsId);

    dialog.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(dialog);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Planungsprüfung' })).toBeNull();
    expect(trigger).toHaveFocus();
  });
});

describe('WarningCenter — Klartext-Titel & AutoFix-Fokus-Rückgabe', () => {
  afterEach(() => {
    cleanup();
    usePlannerStore.setState({
      nodes: [],
      edges: [],
      waterNodes: [],
      waterEdges: [],
      viewMode: 'electric',
      planView: 'detail',
      readOnlyShare: false,
      electricalRevision: 1,
    });
  });

  it('formatiert Einzeltitel und unbetitelte Gruppenmeldungen über toPlainGerman', () => {
    openPanel([
      warning({
        id: 'single-tech-title',
        title: 'Regel AMP-001 verletzt: I_b > I_z',
        message: 'Betriebsstrom überschreitet die Belastbarkeit.',
      }),
      warning({
        id: 'group-untitled-1',
        type: 'info',
        status: 'incomplete',
        ruleId: 'AMP-002-i2-coord',
        title: undefined,
        message: 'AMP-002: I_2-Prüfstrom für Sicherung 1 fehlt',
      }),
      warning({
        id: 'group-untitled-2',
        type: 'info',
        status: 'incomplete',
        ruleId: 'AMP-002-i2-coord',
        title: undefined,
        message: 'AMP-002: I_2-Prüfstrom für Sicherung 2 fehlt',
      }),
    ]);

    const dialogText = screen.getByRole('dialog', { name: 'Planungsprüfung' }).textContent ?? '';
    expect(dialogText).not.toMatch(/AMP-\d{3}|I_b|I_z|I_2/);
  });

  it('blendet den AutoFix-Einstieg in der Stromkreise-Ansicht aus und gibt Fokus nach dem Schließen des AutoFix-Dialogs zurück', async () => {
    const { fixtureEdge, fixtureNode, houseBattery } = await import('../../../lib/verify/planFixtures');
    const { verificationReportFor, verificationWarnings } = await import('../utils/verificationWarnings');

    const nodes = [
      houseBattery('bat1', 200, 15),
      fixtureNode('bus1', 'busbar', { label: 'Verteiler', role: 'plus', rating: 250 }),
      fixtureNode('load1', 'consumer', { label: 'Standheizung', watts: 240, hours: 2 }),
      fixtureNode('shunt1', 'shunt', { label: 'Shunt', rating: 500 }),
      fixtureNode('gnd1', 'ground', { label: 'Massepunkt' }),
    ] as unknown as ReturnType<typeof usePlannerStore.getState>['nodes'];
    const edges = [
      fixtureEdge('e-bat-bus', 'bat1', 'plus', 'bus1', 'plus', {
        crossSection: 16,
        length: 2,
        fuseSize: 40,
        fuseType: 'ato',
        fuseOffset: 0.45,
      }),
      fixtureEdge('e-bus-load1', 'bus1', 'plus', 'load1', 'plus', {
        crossSection: 1.5,
        length: 2,
        fuseSize: 15,
        fuseType: 'ato',
      }),
      fixtureEdge('e-bat-shunt', 'bat1', 'minus', 'shunt1', 'minus', { crossSection: 16, length: 0.5 }),
      fixtureEdge('e-shunt-load1', 'shunt1', 'minus', 'load1', 'minus', { crossSection: 10, length: 3 }),
      fixtureEdge('e-bond', 'bat1', 'minus', 'gnd1', 'minus', { crossSection: 16, length: 0.4 }),
    ] as unknown as ReturnType<typeof usePlannerStore.getState>['edges'];

    const warnings = verificationWarnings(verificationReportFor(nodes, edges));

    // In der Stromkreise-Ansicht darf der AutoFix-Knopf nicht erscheinen
    usePlannerStore.setState({
      nodes,
      edges,
      viewMode: 'electric',
      planView: 'circuits',
      readOnlyShare: false,
      electricalRevision: 1,
    });
    const { rerender } = render(<WarningCenter warnings={warnings} />);
    fireEvent.click(screen.getByRole('button', { name: /Planungsprüfung öffnen/ }));
    expect(screen.queryByTestId('open-auto-fix-review')).toBeNull();

    // Im Detailplan öffnen -> Escape gibt Fokus an den Trigger zurück
    act(() => {
      usePlannerStore.getState().setPlanView('detail');
    });
    const openAutoFixBtn = screen.getByTestId('open-auto-fix-review');
    fireEvent.click(openAutoFixBtn);
    expect(screen.getByTestId('auto-fix-review-dialog')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('auto-fix-review-dialog')).toBeNull();
    expect(screen.getByRole('button', { name: /Planungsprüfung öffnen/ })).toHaveFocus();

    // Erneut öffnen, alle Warnungen leeren (z. B. nach Übernahme) -> Fokus landet auf dem Status-Chip statt auf document.body
    fireEvent.click(screen.getByRole('button', { name: /Planungsprüfung öffnen/ }));
    fireEvent.click(screen.getByTestId('open-auto-fix-review'));
    expect(screen.getByTestId('auto-fix-review-dialog')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('auto-fix-apply-btn'));
    rerender(<WarningCenter warnings={[]} />);

    expect(screen.queryByTestId('auto-fix-review-dialog')).toBeNull();
    expect(screen.getByText('Keine Hinweise')).toHaveFocus();
  });

  it('bereinigt warning.source in „Warum? Technische Details“ und löst Betroffene Leitungen zu lesbaren Bauteilpaaren auf', () => {
    usePlannerStore.setState({
      nodes: [
        { id: 'bat-1', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Aufbaubatterie' } },
        { id: 'bus-1', type: 'busbar', position: { x: 100, y: 0 }, data: { label: 'Plus-Verteiler' } },
        { id: 'load-1', type: 'consumer', position: { x: 200, y: 0 }, data: { label: 'Kühlbox' } },
      ] as unknown as ReturnType<typeof usePlannerStore.getState>['nodes'],
      edges: [
        { id: 'rf-edge-101', source: 'bat-1', target: 'bus-1', data: {} },
        { id: 'rf-edge-202', source: 'bus-1', target: 'load-1', data: {} },
      ] as unknown as ReturnType<typeof usePlannerStore.getState>['edges'],
      viewMode: 'electric',
    });

    openPanel([
      warning({
        id: 'w-rc-1',
        type: 'warning',
        focusId: 'rf-edge-101',
        focusType: 'edge',
        rootCauseId: 'rc-drop-1',
        title: 'Spannungsfall überschritten',
        message: 'Spannungsfall überschreitet das Budget der Lastklasse „charging“.',
        remedy:
          'Bitte `fuseType`, `fuseMaxVoltageV`, `fuseBreakingCapacity`, `preArcingI2tA2s`, `clearingI2tA2s` und `assignedEdges` prüfen.',
        source:
          'Regel M: fehlende Eingabe ⇒ UNKNOWN; Regel E2: Pfadprüfung (VDE_AMPACITY) nach VDE 0100-410 für Class T / MRBF bei Isc = 12 A',
      }),
      warning({
        id: 'w-rc-2',
        type: 'warning',
        focusId: 'rf-edge-202',
        focusType: 'edge',
        rootCauseId: 'rc-drop-1',
        title: 'Spannungsfall überschritten (Folgeleitung)',
        message: 'Spannungsfall auf zweiter Leitung.',
      }),
      warning({
        id: 'w-rc-3',
        type: 'warning',
        focusId: 'auto-node:fuse:Haupt%201',
        focusType: 'edge',
        rootCauseId: 'rc-drop-1',
        title: 'Spannungsfall (fehlende Kante)',
        message: 'Spannungsfall auf nicht mehr vorhandener Kante.',
      }),
    ]);

    const expandButtons = screen.getAllByRole('button', { name: /Warum\? Technische Details/ });
    fireEvent.click(expandButtons[0]!);

    const dialogText = screen.getByRole('dialog', { name: 'Planungsprüfung' }).textContent ?? '';
    expect(dialogText).toContain('Lastklasse „Ladekreis“');
    expect(dialogText).toContain('Sicherungsbauform');
    expect(dialogText).toContain('max. Sicherungsspannung');
    expect(dialogText).toContain('Abschaltvermögen');
    expect(dialogText).toContain('Schmelzintegral');
    expect(dialogText).toContain('Ausschaltintegral');
    expect(dialogText).toContain('zugeordnete Leitungen');
    expect(dialogText).toContain('VDE 0100-410');
    expect(dialogText).toContain('Class T');
    expect(dialogText).toContain('MRBF');
    expect(dialogText).toContain('Isc = 12 A');
    expect(dialogText).toContain('Aufbaubatterie → Plus-Verteiler');
    expect(dialogText).toContain('Plus-Verteiler → Kühlbox');
    expect(dialogText).toContain('Sicherung „Haupt 1“');

    expect(dialogText).not.toMatch(
      /fuseType|fuseMaxVoltageV|fuseBreakingCapacity|preArcingI2tA2s|clearingI2tA2s|assignedEdges/
    );
    expect(dialogText).not.toMatch(/\b(charging|sensitive|standard|safety)\b/);
    expect(dialogText).not.toMatch(/Regel\s+M:|Regel\s+E2:|\bUNKNOWN\b|VDE_AMPACITY/);
    expect(dialogText).not.toContain('rf-edge-101');
    expect(dialogText).not.toContain('rf-edge-202');
    expect(dialogText).not.toContain('auto-node:');
  });
});
