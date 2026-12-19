# ADR 0021 — KI-Assistent und `/api/chat` im statischen Export

**Status:** Static-Export-Verhalten umgesetzt; KI-Assistent in der aktuellen Pages-Auslieferung deaktiviert · **Ursprung:** 2026-09-09 · **Aktualisiert:** 2026-12-16 · **Bezug:** ADR 0001, ARCH-001

## Kontext und aktueller Stand

Die Anwendung wird mit `output: 'export'` als statische Seite ausgeliefert. Der Export enthält keinen Route Handler. `app/api/chat/route.ts` läuft deshalb nicht auf GitHub Pages; sie ist in `next dev` lokal erreichbar und kann außerdem in einem separaten Node-Backend betrieben werden.

| Bereich              | Ist-Zustand                                                                                                                                                                   |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Statische Chat-Seite | `app/ki-assistent/page.tsx` zeigt nur dann den Launcher, wenn `NEXT_PUBLIC_CHAT_API_URL` gesetzt ist oder im Development-Modus gearbeitet wird.                               |
| Client-Endpunkt      | `components/Chat.tsx` verwendet den konfigurierten Endpunkt; ohne ihn ist der Chat in Produktion nicht verfügbar. Im Development-Modus ist `/api/chat` der lokale Fallback.   |
| Pages-Deployment     | `.github/workflows/deploy.yml` setzt `NEXT_PUBLIC_CHAT_API_URL` nicht. Es gibt im Pages-Workflow keinen `/api/chat`-Proxy. Der Chat ist damit in dieser Auslieferung inaktiv. |
| Datenschutz          | `app/datenschutz/page.tsx` erklärt den aktuellen Inaktiv-Status und verlangt eine Ergänzung vor Aktivierung eines externen Assistenten.                                       |
| Konfiguration        | `.env.example` dokumentiert optionale Client-URL und serverseitige Backend-/Proxy-Variablen.                                                                                  |

## Entscheidung

1. **Der Planner bleibt statisch.** Pläne und Einstellungen liegen im Browser-`localStorage`. Der Static Export stellt selbst keine API bereit.
2. **Der Chat ist optional und standardmäßig deaktiviert.** `NEXT_PUBLIC_CHAT_API_URL` darf erst beim Build gesetzt werden, wenn der konfigurierte Same-Origin-Pfad tatsächlich funktioniert. Ohne URL zeigt die Seite einen Hinweis statt eines funktionslosen Eingabefelds.
3. **Aktivierung erfolgt über einen Same-Origin-Reverse-Proxy.** Der Browser ruft `/api/chat` auf derselben Origin auf. Der Proxy leitet an ein separates Node-Backend weiter. Production verlangt immer ein gesetztes `CHAT_SHARED_SECRET` als `x-chat-token`; fehlendes oder falsches Token wird abgelehnt. Eine passende Origin-/Host-Kombination ersetzt Authentifizierung nicht. Direkte Cross-Origin-Aufrufe an `app/api/chat/route.ts` sind kein unterstützter Betriebsweg; die Route stellt selbst keine CORS-Freigabe bereit.
4. **Secrets bleiben serverseitig.** Der Proxy fügt `x-chat-token` aus `CHAT_SHARED_SECRET` hinzu; das Secret wird nie in den Client-Build eingebettet. Er überschreibt außerdem `x-chat-client-ip` und `x-chat-client-ip-signature`; die Signatur ist HMAC-SHA256 über die kanonische Client-IP mit `CHAT_PROXY_IP_SECRET`. Eingehende, vom Browser gesetzte Versionen dieser Header müssen vor dem Hinzufügen entfernt werden. Ein Betreiber, der diese Signierung nicht einrichten kann, darf die Ingress-Header ausdrücklich freigeben (`CHAT_TRUST_PROXY_IP_HEADERS=true` plus `CHAT_TRUSTED_PROXY_HOPS=<n>` für die eigene Kettentiefe). Das ist ein hinter die Signatur **zurückfallender** Betriebsweg, keine Gleichwertung: er verlagert das Vertrauen auf den Ingress und auf eine korrekt gezählte Hop-Anzahl (Vertrag und Begründung in `.env.example`). Ohne beides antwortet die Route in Produktion mit 503, statt alle Klienten in einen Zähler zu legen.
5. **Der Proxy muss ein gemeinsames ingress-weites Rate-Limit bereitstellen.** Die Map in der Route ist pro Prozess: 10 Anfragen pro identifizierter IP und Minute sowie ein globaler Zusatz-Cap von 120 Anfragen pro Prozess und Minute. Sie synchronisiert weder mehrere Instanzen noch Neustarts und ist daher keine alleinige Produktionsbremse.
6. **Datenschutzinformation ist Deployment-Bedingung.** Vor einer Aktivierung müssen die Datenschutzseite und die Betriebsdokumentation Betreiber, übertragene Chat-Inhalte, OpenAI-/Datenbank-Verarbeitung und Aufbewahrung entsprechend dem tatsächlichen Backend beschreiben.

## Request-Grenzen

Die Route begrenzt den eingehenden JSON-Body auf 256 KiB, die Anzahl der Nachrichten auf 100, Text auf 10.000 Zeichen je Feld/Part und 40.000 Zeichen insgesamt sowie Parts auf 10 je Nachricht. Zusätzlich prüft sie die Parts-Struktur gegen das SDK-Schema (`text`/`reasoning` mit Text, `file` mit `url`, `tool-*`/`dynamic-tool` mit `toolCallId` und dem zum Zustand gehörenden Payload, `data-*` mit Inhalt); unvollständige Parts sind ein 400, bevor das SDK aufgerufen wird. Diese Anwendungsgrenzen ersetzen weder ein ingress-weites Limit noch die Ratenbegrenzung am Proxy.

## Konsequenzen

- Der statische Planner bleibt ohne Chat-Backend lauffähig; eine nicht konfigurierte Chat-Seite behauptet keine Verfügbarkeit.
- Der Chat kann nicht allein durch das Setzen einer beliebigen Cross-Origin-URL aktiviert werden. Die Hosting-Schicht muss einen Same-Origin-Proxy samt Header-Signierung und gemeinsamem Rate-Limit bereitstellen.
- Die aktuelle GitHub-Pages-Konfiguration richtet diesen Proxy nicht ein und aktiviert den Chat nicht.
- Der lokale In-Memory-Limiter ist nur eine zusätzliche Schutzschicht; bei direktem Backend-Zugriff ohne Proxy-Signatur wird keine clientseitige IP als vertrauenswürdig behandelt. Die freigegebene Header-Stufe ersetzt die Signatur nicht: eine zu niedrig gezählte Kette legt wieder alle Besucher auf einen Schlüssel, deshalb ist sie eine Konfigurationsentscheidung des Betreibers und keine Automatisierung der Route.

## Aktivierungs-Checkliste

- [ ] Same-Origin `/api/chat`-Proxy bereitgestellt und gegen direkten Bypass des Backends abgesichert.
- [ ] Proxy entfernt clientseitige Proxy-Header, fügt `x-chat-token` ein und signiert die kanonische Client-IP.
- [ ] Ingress-weites Limit über alle Backend-Instanzen eingerichtet und getestet.
- [ ] `OPENAI_API_KEY`, `DATABASE_URL`, `CHAT_SHARED_SECRET` und `CHAT_PROXY_IP_SECRET` ausschließlich serverseitig gesetzt.
- [ ] `NEXT_PUBLIC_CHAT_API_URL=/api/chat` im Pages-Build gesetzt und ein Browser-E2E gegen den echten Proxy erfolgreich.
- [ ] Datenschutzseite vor Aktivierung aktualisiert und geprüft.
