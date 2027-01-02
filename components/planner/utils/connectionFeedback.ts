import type { ConnectionRejectionReason } from '../../../lib/connectionRules';

export const GENERIC_CONNECTION_ERROR =
  'Diese Verbindung ist nicht möglich. Prüfe Spannung, Polung und Richtung; möglicherweise besteht die Verbindung bereits.';

export const SINGLE_LINE_WIRING_HINT =
  'Leitungen können nur im Detailplan verbunden werden. Wechsle dazu in den Detailplan.';

export const CONNECTION_REJECTION_MESSAGES: Record<ConnectionRejectionReason, string> = {
  'missing-endpoint': 'Verbindung unvollständig: Start- oder Zielanschluss fehlt.',
  'self-loop': 'Ein Bauteil kann nicht mit sich selbst verbunden werden.',
  'unknown-node': 'Verbindung nicht möglich: Eines der Bauteile wurde im Plan nicht gefunden.',
  'non-connectable-node': 'Dieses Bauteil hat im aktuellen Modus keinen passenden Anschluss.',
  'water-direction':
    'Falsche Flussrichtung: Abwasser aus Spüle, Dusche oder Grauwassertank darf nur in einen Grauwassertank führen.',
  'ac-dc-mismatch': '12-V-Gleichstrom (DC) und 230-V-Wechselstrom (AC) dürfen nicht direkt verbunden werden.',
  'polarity-mismatch': 'Falsche Polung: Plus und Minus dürfen im Gleichstromkreis nicht vertauscht werden.',
  'solar-requires-mppt':
    'Solarmodule müssen über einen MPPT- oder Solar-Laderegler angeschlossen werden — nicht direkt an Batterie oder Verbraucher.',
  'incompatible-battery-chemistry':
    'Batterien mit unterschiedlicher Chemie (z. B. LiFePO4 und AGM) dürfen nicht parallel geschaltet werden.',
  'incompatible-battery-voltage':
    'Batterien mit unterschiedlicher Nennspannung (z. B. 12 V und 24 V) dürfen nicht parallel geschaltet werden.',
  'busbar-short-circuit':
    'Kurzschlussgefahr: Plus- und Minus-Sammelschiene dürfen nicht direkt verbunden werden.',
  'ac-dual-source-backfeed':
    'Rückspeisungsgefahr: Zwei 230-V-Quellen (z. B. Landstrom und Wechselrichter) dürfen nicht ohne verriegelte Netzvorrangschaltung (ATS) parallel auf denselben Stromkreis geführt werden.',
  'duplicate-edge': 'Diese Verbindung besteht bereits.',
};

export function connectionRejectionMessage(reason: ConnectionRejectionReason): string {
  return CONNECTION_REJECTION_MESSAGES[reason];
}

export function sameHandleDirectionMessage(handleType: 'source' | 'target'): string {
  return `Das ist ebenfalls ein ${handleType === 'source' ? 'Ausgang' : 'Eingang'}. Wähle den passenden ${
    handleType === 'source' ? 'Eingang' : 'Ausgang'
  }.`;
}
