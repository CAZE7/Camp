const REPEAT_MARKER = '\u00A0';

/**
 * Garantiert bei direkt aufeinanderfolgenden identischen Meldungen eine echte
 * DOM-Textänderung, damit Screenreader (NVDA, VoiceOver, JAWS) auch wiederholte
 * Aktionen wie mehrfaches Strg+Z, Strg+V, Löschen oder Ausrichten erneut vorlesen.
 */
export function formatLiveRegionMessage(baseMessage: string, currentMessage?: string | null): string {
  return currentMessage === baseMessage ? `${baseMessage}${REPEAT_MARKER}` : baseMessage;
}
