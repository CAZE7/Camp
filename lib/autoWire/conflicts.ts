/**
 * lib/autoWire/conflicts.ts — WAS AUTOWIRE GETAN HAT UND WARUM.
 *
 * Befund V2-AUTO-001: `performAutoWiring` war eine stille Funktion. Sie hat
 * Nutzerkanten umgehängt (Shunt-Bypass → Shunt), gelöscht (Serienkurzschluss,
 * Solar-Direktanschluss) und AC-Verbraucher an den ersten Wechselrichter
 * gehängt — und davon erfuhr der Nutzer NICHTS. Er sah nur, dass sein Plan
 * nach dem Klick anders aussah. Für eine Planungssoftware ist das der
 * schlimmste Zustand: Die Software hatte sogar recht, aber sie hat es nicht
 * gesagt.
 *
 * Ab hier gilt: **Jeder Eingriff in eine Nutzerkante erzeugt einen Eintrag.**
 * Gepinnte Kanten (`locked` / ausdrücklich erklärte Absicht,
 * `lib/electricalGraph/intent.ts`) werden GAR NICHT angefasst — ihr
 * Regelkonflikt wird gemeldet und der Nutzer entscheidet.
 *
 * Der Report ist Teil des Rückgabewerts von `performAutoWiring`. Er ersetzt
 * keine Validierung (die läuft weiterhin in `useLiveValidation` /
 * `lib/verify`), sondern beantwortet die andere Frage: *Was hat dieser
 * Knopfdruck mit meinem Plan gemacht?*
 */

import { compareIds } from '../sortOrder';

export type AutoWireConflictKind =
  /** Gepinnte Kante widerspricht einer Regel — NICHT geändert, nur gemeldet. */
  | 'pinned-edge-violates-rule'
  /** Nutzerkante wurde in die Zieltopologie eingefädelt (umgehängt). */
  | 'healed-user-edge'
  /** Nutzerkante wurde entfernt (fachlich unzulässig). */
  | 'dropped-user-edge'
  /** Verschaltung mehrerer Batterien ist nicht erklärt — nicht geraten. */
  | 'ambiguous-battery-topology'
  /** 230-V-Verbraucher ohne eindeutige Quelle — nicht verdrahtet. */
  | 'ambiguous-ac-source'
  /** Last übersteigt die zulässige Belastbarkeit (BMS/Bauteil/System). */
  | 'load-exceeds-limit'
  /** Bauteil passt nicht zur Spannungsebene der Anlage. */
  | 'voltage-mismatch'
  /** Mehr Zweige als freie Sicherungsplätze am Sicherungsverteiler — Überlauf auf Durchgangsklemme. */
  | 'fused-busbar-slot-overflow'
  /** 230-V-Verbraucher an AC-Quelle ohne deklarierten 30-mA-FI/RCBO-Schutz. */
  | 'missing-ac-rcd'
  /** Nutzer-Querschnitt oder -Sicherung musste wegen Sicherheits-/Spannungsfallregel vergrößert werden. */
  | 'upsized-user-edge';

export type AutoWireConflictSeverity = 'info' | 'warning' | 'critical';

export interface AutoWireConflict {
  kind: AutoWireConflictKind;
  severity: AutoWireConflictSeverity;
  /** Maschinenlesbare Regel-ID für Tests und die Warnzentrale. */
  ruleId: string;
  /** Nutzertext (deutsch), vollständig ohne weiteren Kontext lesbar. */
  message: string;
  edgeIds: readonly string[];
  nodeIds: readonly string[];
}

/** Ergebnisbericht eines AutoWire-Laufs. */
export interface AutoWireReport {
  conflicts: readonly AutoWireConflict[];
  /** Offene Entscheidungen (Batteriebank, AC-Zuordnung) als Nutzerfragen. */
  questions: readonly string[];
}

const SEVERITY_RANK: Readonly<Record<AutoWireConflictSeverity, number>> = {
  critical: 0,
  warning: 1,
  info: 2,
};

export interface ConflictCollector {
  add: (conflict: AutoWireConflict) => void;
  ask: (question: string) => void;
  /** Deterministisch sortierter, duplikatfreier Bericht. */
  report: () => AutoWireReport;
}

/**
 * Sammler für einen Lauf. Deduplizierung über
 * `kind|ruleId|edgeIds|nodeIds` — dieselbe Regel an derselben Kante ist EIN
 * Befund, auch wenn zwei Phasen sie melden.
 */
export function createConflictCollector(): ConflictCollector {
  const byKey = new Map<string, AutoWireConflict>();
  const questions = new Set<string>();

  return {
    add(conflict) {
      const key = `${conflict.kind}|${conflict.ruleId}|${[...conflict.edgeIds].sort(compareIds).join(',')}|${[
        ...conflict.nodeIds,
      ]
        .sort(compareIds)
        .join(',')}`;
      const normalised: AutoWireConflict = {
        ...conflict,
        edgeIds: [...conflict.edgeIds].sort(compareIds),
        nodeIds: [...conflict.nodeIds].sort(compareIds),
      };
      const existing = byKey.get(key);
      if (existing === undefined) {
        byKey.set(key, normalised);
        return;
      }
      // BEFUND V2-CONFLICT-002 (Eigenschaftstest E9): Der Schlüssel enthält
      // die Schwere NICHT. „Erster gewinnt" hieß deshalb: Meldet Phase 1
      // dieselbe Tatsache als Hinweis und Phase 2 als kritisch, sah der
      // Nutzer einen Hinweis — und beim Umsortieren der Phasen plötzlich
      // einen kritischen Befund. Das verletzt DETERMINISMUS und SICHERHEIT
      // zugleich. Deshalb gewinnt die STÄRKERE Aussage über dieselbe Sache,
      // bei Gleichstand die lexikografisch kleinere Meldung (eine Wahl, die
      // nicht von der Aufrufreihenfolge abhängt).
      const strongerSeverity = SEVERITY_RANK[normalised.severity] < SEVERITY_RANK[existing.severity];
      const sameSeverityEarlierMessage =
        normalised.severity === existing.severity && compareIds(normalised.message, existing.message) < 0;
      if (strongerSeverity || sameSeverityEarlierMessage) byKey.set(key, normalised);
    },
    ask(question) {
      questions.add(question);
    },
    report() {
      const conflicts = [...byKey.values()].sort(
        (left, right) =>
          SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity] ||
          compareIds(left.ruleId, right.ruleId) ||
          compareIds(left.edgeIds.join(','), right.edgeIds.join(',')) ||
          compareIds(left.nodeIds.join(','), right.nodeIds.join(','))
      );
      return { conflicts, questions: [...questions].sort(compareIds) };
    },
  };
}

/** Leerer Bericht — für Aufrufer ohne Sammler (Tests, Teilpfade). */
export const EMPTY_AUTO_WIRE_REPORT: AutoWireReport = { conflicts: [], questions: [] };

/** Gibt es mindestens einen kritischen Befund? */
export const hasCriticalConflict = (report: AutoWireReport): boolean =>
  report.conflicts.some((conflict) => conflict.severity === 'critical');
