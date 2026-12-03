import type { SaveFailure } from '../../../store/storage';

/**
 * Deutsche Meldung zu einem Speicherproblem. Behauptet NUR, was tatsächlich zutrifft:
 * ein erneuter Versuch wird nur genannt, wenn er eingeplant ist (`retrying`), und
 * „in dieser Sitzung gesichert“ nur, wenn die Sicherung nachweislich gelang (`recoverable`).
 */
export function saveFailureNotice(failure: SaveFailure): string {
  const retry = failure.retrying ? ' Es wird erneut versucht.' : '';
  const saved = failure.recoverable ? ' Der Stand ist in dieser Sitzung gesichert.' : '';
  switch (failure.kind) {
    case 'conflict':
      return failure.message;
    case 'recovery':
      return `${failure.message}${retry}`;
    case 'read':
      return `Browser-Speicher nicht lesbar: ${failure.message}.${saved}${retry}`;
    case 'write':
      return `Plan konnte nicht gespeichert werden (${failure.message}).${saved}${retry}`;
    case 'access':
    default:
      return `Browser-Speicher nicht erreichbar (${failure.message}).${saved}${retry}`;
  }
}
