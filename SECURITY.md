# Security Policy

**Schwachstellen bitte privat melden — nicht als öffentliches Issue.**
_Security vulnerabilities must be reported privately, not as a public issue._

---

## 1. Meldekanal

Der kürzeste Weg ist ein privater Sicherheitsbericht über GitHub:

<https://github.com/CAZE7/Camp/security/advisories/new>

Das hält die Diskussion vertraulich, bis eine Korrektur verfügbar ist. Bitte
enthaltene Informationen, die das Beheben beschleunigen:

- betroffene Route/Datei und Auslieferung (statische Seite oder Backend),
- reproduzierbare Schritte und die genutzte Viewport-/Browserkombination,
- ob Nutzerdaten betroffen sein können,
- ein Gegenvorschlag, falls einer naheliegt.

Ein öffentlicher Issue ist nur dann angemessen, wenn die Schwachstelle bereits
bekannt und ausgenutzt ist (z. B. ein CVE in einer Abhängigkeit) — dann kurz
gehalten und auf den privaten Bericht verwiesen.

**Keine Veröffentlichung vor der Abstimmung.** Bitte kein Public Disclosure,
keinen Blogbeitrag und keinen Writeup, bevor der Bericht bearbeitet ist oder
90 Tage vergangen sind.

## 2. Was dieses Produkt ist (und warum das die Angriffsfläche bestimmt)

Der 12V-Planer ist eine **statische Anwendung**: `next build` mit
`output: 'export'` (ADR 0001), ausgeliefert als GitHub Pages unter
`12v-planer.de`. Daraus folgt:

| Sachverhalt                                                                                      | Konsequenz für die Sicherheit                                                                                                                    |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Kein Konto, keine Sitzung, keine Datenbank in der ausgelieferten Seite                           | Kein Authentifizierungs- oder Sitzungsangriff auf die statische Auslieferung möglich.                                                            |
| Schaltpläne liegen ausschließlich im `localStorage` des Browsers (`store/slices/persistence.ts`) | Es werden keine Nutzerdaten an einen Server übertragen. Es gibt keinen Server-seitigen Datenbestand, aus dem Daten abfließen könnten.            |
| Keine eigenen Cookies, kein Token im Browser-Speicher für Zugriff                                | Kein CSRF-Objekt auf der statischen Seite.                                                                                                       |
| Auslieferung ohne Same-Origin-Backend                                                            | Ein `/api/chat`-Route Handler läuft im Export **nicht** (Details: [ADR 0021](docs/adr/0021-ki-assistent-und-api-route-im-statischen-export.md)). |

Sicherheitsrelevante Eingaben, die aus dem Browser kommen und wieder in den
Browser zurückgelangen — projekteigene `.json`-Dateien, geteilte Plan-Links
(`store/sharePlan.ts`), wiederhergestellte `localStorage`-Stände — werden gegen
Schemata geprüft und gegen Prototyp-Verseuchung abgewehrt
(`store/slices/persistence.ts`, `lib/nodeSchema.ts`, `lib/edgeSchema.ts`).

## 3. Umfang

### Im Umfang

- `app/**`, `components/**`, `lib/**`, `store/**` — ausgelieferter Client-Code.
- `app/api/chat/route.ts` **und** der dazugehörige Reverse-Proxy-Vertrag
  (`.env.example`), sofern ein Betreiber sie einsetzt.
- Build- und Auslieferungspipeline: `.github/workflows/*.yml`, `next.config.mjs`,
  `scripts/seo/**`, `scripts/e2e/static-server.mjs`.
- Abhängigkeiten mit Pfad in die ausgelieferte Datei (`@xyflow/react`, `ai`,
  `zustand`, …).

### Außerhalb des Umfangs

- Berichte gegen die offizielle Domain, die nur zeigen, dass die Seite statisch
  ist (kein Rate-Limit, keine CSP-Report-Endpunkte, keine Login-Härtung).
- Angriffe, die physischen Zugriff auf das Gerät des Nutzers voraussetzen
  (`localStorage` ist kein Vertrauenspeicher — das ist dokumentierte Annahme).
- Veraltete Browser ohne WebGL/ES2020; unterstützt werden die aktuellen
  Versionen von Chromium, Firefox, Safari und Edge.
- Inhalte dritter Seiten, auf die verlinkt wird.
- Schwachstellen in Abhängigkeiten, die nur im Dev-Tooling laufen und nicht in
  den Export (`knip`, `vitest`, `playwright`) — bitte trotzdem melden, aber ohne
  Eile.

### Kontext, der bei Bewertungen hilft

- Die Seite trifft **Sicherheitsempfehlungen für Elektroinstallationen**
  (Strombelastbarkeit, Sicherungsgrößen, RCD). Ein Fehler darin ist ein
  Produktsicherheitsproblem, kein reines IT-Problem — bitte entsprechend
  behandeln. Die Rechenregeln stehen in `lib/electrical.ts`,
  `lib/vde-standards.ts`, `lib/shortCircuit.ts`, `lib/acProtection.ts` und sind
  gegen Referenzmodelle, Property-Tests und Golden Master abgesichert.
- Das Impressum wird öffentlich ausgeliefert; ein unvollständiges Impressum ist
  ein rechtliches, kein technisches Problem und läuft über den Wartungsprozess
  (`npm run ci:verify-legal-notice`).

## 4. Was wir nicht versprechen

Diese Anwendung ist ein Planungswerkzeug. Elektrische Auslegung ersetzt keine
Prüfung durch eine Elektrofachkraft; normative Aussagen, die keine Quelle haben,
sind im Code als `UNVERIFIED` und in der Doku als `UNKNOWN` gekennzeichnet
(siehe [`AGENTS.md`](AGENTS.md) §5). Ein Bericht, der lautet „die Empfehlung ist in der
realen Installation nicht sicher", ist willkommen — bitte mit den tatsächlichen
Anlagenparametern.

## 5. Ablauf und Gegenleistung

1. **Eingang** innerhalb von 3 Arbeitstagen (Zielgröße, keine Zusage).
2. **Bewertung**: reproduzierbar? betroffen? ausgeliefert oder nur im Baum?
3. **Korrektur** mit Regressionstest — die Konvention dieses Repos ist „jeder
   Bugfix mit Regressionstest" ([`AGENTS.md`](AGENTS.md) §8).
4. **Rückmeldung** an dich, inklusive Credits auf Wunsch.

Eine Geldprämie gibt es nicht; der Project-Status ist ein kostenloses Werkzeug.
Wir versuchen, auf jede Meldung zu antworten, auch bei abgelehntem Befund.

## 6. Bestehende Härtungen (zur Orientierung)

- Chat-Endpunkt: serverseitiges Shared Secret (`x-chat-token`), Timing-safe
  Vergleich, HMAC-signierte Proxy-Client-IP, Body-Limit vor dem Parsen,
  Nachrichtengrößen-/Rollenprüfung, processlokale Ratengrenze,
  `X-Content-Type-Options`/`Referrer-Policy` auf allen Antworten der Route.
- `Store`-Wiederherstellung: Schema-Prüfung, Entfernen von
  `__proto__`/`constructor`/`prototype`, Verwerfen unbrauchbarer Elemente.
- CI: Actions per Commit-SHA gepinnt, `persist-credentials: false`, minimale
  Berechtigungen pro Job, Lockfile-Gate ohne `npm install`-Rückfall.
- Deployment: Quality-Gate identisch für Pull Request und Deploy
  (`.github/workflows/quality.yml`), Smoke-Check gegen die tatsächlich
  ausgelieferten Bundles.

---

Stand: 2026-12-15 · Betrifft: `AGENTS.md` §5, §6
