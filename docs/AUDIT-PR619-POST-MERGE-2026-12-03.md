# Post-Merge-Audit PR #619 (inkl. gestapeltem PR #621)

> Unabhängiges technisches Audit. Rolle: Principal Engineer als Auditor, nicht Entwickler.
> Datum: 2026-12-03. Modus: strikt lesend — keine Änderung an Projektdateien, keine Fixes, keine Commits
> am geprüften Stand. Dieser Bericht ist das einzige Artefakt, das nach dem Audit ins Repository gelangt.

## 1) Basis und Commit-SHA

| Merkmal                           | Wert                                                                                                                                |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Repository                        | `CAZE7/Camp`                                                                                                                        |
| Geprüfter Branch                  | `arena/48216d15-camp`                                                                                                               |
| HEAD (voll)                       | `7c5408890c0bdcf11a5321835204d12a08cdd7e8`                                                                                          |
| Baum von HEAD                     | `c0e2df71b0575eca1b198ff9d4c5d3be0b565323`                                                                                          |
| main zum Audit-Zeitpunkt          | identisch mit HEAD                                                                                                                  |
| `git status` vor / nach dem Audit | sauber / sauber (keine Änderung, keine unversionierten oder ignorierten Dateien)                                                    |
| Merge-Commit                      | `7c54088…`, Eltern `43ce7dcfb44b6bb97b612652c3cbee17cd54cecc` (main-Basis) und `9be382cc0c9246e042c540147451502366926e4f` (PR-Kopf) |
| PR #619                           | MERGED 2026-12-03T11:34:29Z, Basis `main`, Kopf `arena/4eaae927-camp`, 18 Commits, 92 Dateien, +11 241 / −1 618                     |
| PR #621                           | auf #619 gestapelt, in `9be382c…` gemergt (2026-12-03T11:08:47Z), 33 Dateien, +4 507 / −218                                         |
| Umgebung                          | Node v22.22.3, npm 10.9.8, `.nvmrc` 22, Next.js 16.4.6, React 19.2.8, Vitest 4.1.12, Playwright 1.63.0                              |

**Hinweis zum Stand von `main`:** Nach dem Audit ist `main` um PR #622 (`f6843a8`, 2026-12-04)
weitergelaufen. Dieser Stand ist nicht Teil des Audits; der Bericht bezieht sich unverändert auf `7c54088`.

**Abweichung (dokumentiert, nicht korrigiert):** Der Arbeitsbereich war ein flacher (shallow/grafted)
Einzel-Commit-Checkout. Historie-, Diff- und Testanalyse erfolgten deshalb in einem separaten Voll-Klon
(`/tmp/audit/camp-full`, Checkout von `7c54088`). Im geprüften Repository wurde keine Datei geändert, kein
Branch gewechselt, kein Reset durchgeführt. Die Audit-Reproduktionen liegen ausschließlich im Klon unter
`__audit_repro__/` und sind nicht Teil des Projekts.

### Merge-Integrität (belegt)

- `git merge-tree --write-tree 43ce7dc 9be382c` ergibt `c0e2df71…` = Baum von `7c54088`: Der Merge führt genau
  beide Eltern zusammen.
- `git diff 9be382c 7c54088` ist **leer**: Der Merge-Commit fügt gegenüber dem PR-Kopf nichts hinzu und nimmt
  nichts weg.
- `git diff --shortstat 43ce7dc 7c54088` = `43ce7dc 9be382c` = „92 files changed, 11241 insertions(+),
  1618 deletions(-)“ = GitHub-Angabe zu #619.
- Alle 92 geänderten Dateien sind im Merge enthalten; es gibt keine Datei, die nur auf einer Seite existiert.

## 2) Executive Summary

Die Integration von #619 ist **technisch sauber**: Der Merge ist konfliktfrei und vollständig, Typprüfung,
Lint, Format, 4 551 Unit-Tests, Build und die gezielten Routing-/Invarianten-Suiten sind grün, und der
CI-Lauf auf dem Merge-Commit war inklusive Playwright-E2E grün. Es gibt **keinen BLOCKER, keinen CRITICAL-
und keinen HIGH-Befund**.

Gefunden wurden **4 MEDIUM- und 4 LOW-Befunde**. Zwei MEDIUM-Befunde sind durch #619 eingeführt und
reproduziert: (1) Auf dem Handy lässt sich die Einstiegsmeldung nicht schließen, und ein alter Einstiegstext
kehrt nach dem Schließen von Aktionsmeldungen zurück; (2) unter React StrictMode (App-Router-Standard in
`next dev`) bricht die Einstiegslogik ab, sodass im Entwicklungsmodus weder Beispielplan noch `?template=`-
oder `#plan=`-Deep-Links ankommen. Ein dritter MEDIUM-Befund ist älter, seine in #619 eingebaute Korrektur ist
jedoch wirkungslos (falsche Erfolgsmeldung bei fixierten Leitungen). Der vierte MEDIUM-Befund betrifft die
Sichtbarkeit der Speicherfehler-Warnung auf dem Handy und ist statisch belegt, aber nicht im Browser
reproduziert.

Kein Befund führt zu Datenverlust, Projektverlust, fehlerhafter Berechnung oder nicht deterministischem
Verhalten. Die Berechnungs- und Routing-Pipeline ist durch Golden-Master-, Differential-, Orakel-, Property-,
Fuzz-, Replay- und Determinismus-Läufe abgesichert und unverändert grün.

**Abschlussurteil: ACCEPTABLE WITH RISKS.**

## 3) Befunde nach Schweregrad

### Übersicht

| ID     | Titel                                                                                         | Schwere | Konfidenz                            | Bezug zu #619                                             |
| ------ | --------------------------------------------------------------------------------------------- | ------- | ------------------------------------ | --------------------------------------------------------- |
| PM-001 | Handy-Meldungsplatz: Einstiegsmeldung nicht schließbar, alter Text kehrt zurück               | MEDIUM  | Hoch (reproduziert)                  | eingeführt durch #619                                     |
| PM-002 | Einstiegslogik bricht unter React StrictMode ab (nur `next dev`)                              | MEDIUM  | Hoch (reproduziert)                  | eingeführt durch #619                                     |
| PM-003 | Falsche Erfolgsmeldung, wenn `applyTemplate` `false` liefert                                  | MEDIUM  | Hoch (reproduziert)                  | bereits vorher vorhanden; Korrektur in #619 wirkungslos   |
| PM-004 | Speicherfehler-Warnung und Wiederherstellungsliste auf dem Handy nur in „Schaltplan“ sichtbar | MEDIUM  | Mittel (statisch)                    | eingeführt durch #619                                     |
| PM-005 | „Leerer Plan gestartet.“ erscheint, obwohl fixierte Leitungen das Leeren verhindern           | LOW     | Hoch (Code)                          | Desktop: vorher vorhanden; Handy-Aufrufpunkt: neu in #619 |
| PM-006 | `restoreFirstVisit` lädt die Rohvorlage, der Erstbesuch die verdrahtete Variante              | LOW     | Hoch (Code)                          | eingeführt durch #619                                     |
| PM-007 | `OnboardingWizard` ignoriert den neuen Rückgabewert von `applyTemplate`                       | LOW     | Hoch (Code)                          | Muster vorher vorhanden; Signaturwechsel nicht übernommen |
| PM-008 | CI-Job „Update Golden Master Baseline“ schlägt bei jedem Push auf `main` fehl                 | LOW     | Hoch (Fehlschlag) / Mittel (Ursache) | bereits vorher vorhanden (seit 2026-10-13)                |

### PM-001 — Handy-Meldungsplatz: Einstiegsmeldung nicht schließbar, alter Einstiegstext kehrt zurück

- **Schwere:** MEDIUM · **Konfidenz:** Hoch (reproduziert mit echter Komponente und echtem Store)
- **Datei + Zeilen:** `components/planner/ui/PlannerPhoneShell.tsx:263–275`;
  `components/planner/ui/PlannerMessageSlot.tsx:128–135, 149–154`; `components/PlannerInner.tsx:277–284, 482,
728`; Desktop-Gegenstück `components/planner/PlannerDashboard.tsx:275–283`
- **Betroffene Funktion:** `PlannerPhoneMessageBar` (und `resolvePlannerMessage`)
- **Technische Beschreibung:** `PlannerInner` schreibt die Einstiegsmeldung als `persistent: true` in
  `plannerMessage` (277–284) und übergibt sie zusätzlich als Prop `entryMessage` (482, 728). Die Handy-Leiste
  rendert `resolvePlannerMessage(message, entryMessage)` und schließt mit `onDismiss={() => setMessage(null)}`
  (270). `resolvePlannerMessage` ist `actionMessage ?? entryMessage ?? null` (153). Der Schließen-Knopf löscht
  damit nur die Store-Meldung; die Einstiegsmeldung aus `usePlannerEntryPlan` bleibt gesetzt und wird sofort
  wieder angezeigt. Der Desktop-Pfad löst zusätzlich `planner-dismiss-entry-notice` aus (PlannerDashboard
  277–279), die Handy-Leiste nicht.
- **Erwartet:** Nach Klick auf „Meldung schließen“ ist der Meldungsplatz leer.
- **Tatsächlich:** Die Meldung bleibt sichtbar. Zusätzlich erscheint nach dem Schließen einer beliebigen
  Aktionsmeldung der alte Einstiegstext wieder.
- **Reproduktion / Evidenz:** `__audit_repro__/repro-messagebar-real.test.tsx` (echter Store, echte
  Komponente): beide Tests schlagen fehl — „expected true to be false“ bzw. „expected 'Beispiel geladen: …'
  to be null“. Kontrolle ohne `entryMessage` besteht (`repro-messagebar.test.tsx`). Testlücke im Projekt:
  `PlannerPhoneShell.test.tsx:314–324` prüft nur die Priorität, nicht das Schließen. Siehe Anhang A.
- **Auswirkung:** Auf Geräten mit `(max-width: 767px)` oder `(max-height: 500px)` bleibt der Meldungsplatz
  dauerhaft belegt (bis 4,5 rem, im flachen Querformat 3 rem), bis der Plan geleert wird. Aktionsmeldungen
  haben auf dem Handy keinen 5-s-Auto-Dismiss (der Timer liegt in `PlannerDashboard`, das dort nicht gerendert
  wird). Kein Datenverlust.
- **Ursache:** Der Handy-Pfad übernimmt die Schließen-Semantik des Desktop-Pfads nicht.
- **Klassifikation:** eingeführt durch #619 (Handy-Hülle ist neu).
- **Korrekturrichtung:** In `onDismiss` zusätzlich die Einstiegsmeldung verwerfen (z. B.
  `planner-dismiss-entry-notice` auslösen, wenn die angezeigte Meldung die Einstiegsmeldung ist) oder
  `entryMessage` nur als Initialwert verwenden.
- **Erforderlicher Regressionstest:** `PlannerPhoneMessageBar` mit `entryMessage` + persistenter Store-Meldung
  rendern, „Meldung schließen“ klicken, leeren Platz erwarten; zweiter Fall: Aktionsmeldung schließen, leeren
  Platz erwarten.

### PM-002 — Einstiegslogik bricht unter React StrictMode ab (nur `next dev`)

- **Schwere:** MEDIUM · **Konfidenz:** Hoch (reproduziert; Next-Standard belegt)
- **Datei + Zeilen:** `components/planner/hooks/usePlannerEntryPlan.ts:88–94, 285–287, 353–357`
- **Betroffene Funktion:** `usePlannerEntryPlan`
- **Technische Beschreibung:** Der Effekt läuft einmal (`handled.current`, 92–93) und startet eine asynchrone
  IIFE, die zuerst `await primeStarterPlanFingerprint()` abwartet und dann mit `if (!alive) return;` (287)
  abbricht, falls die Aufräumfunktion (353–357) `alive = false` gesetzt hat. Unter StrictMode führt React den
  Effekt in der Entwicklung doppelt aus: Der erste Lauf wird durch das Cleanup abgebrochen, der zweite Lauf
  kehrt wegen `handled.current` sofort zurück. Die Einstiegslogik kommt nie zur Ausführung.
- **Erwartet:** Der Einstieg läuft genau einmal vollständig durch (Beispielplan, `?template=`, `#plan=`).
- **Tatsächlich:** `applyTemplate` wird 0-mal aufgerufen (ohne StrictMode: 1-mal).
- **Reproduktion / Evidenz:** `__audit_repro__/repro-entry.test.tsx`: „[H3] applyTemplate-Aufrufe im
  StrictMode: 0“, Kontrolle ohne StrictMode besteht. Next.js 16.4.6:
  `node_modules/next/dist/build/define-env.js:150–151` setzt `__NEXT_STRICT_MODE_APP = true`, wenn
  `reactStrictMode` nicht gesetzt ist; `node_modules/next/dist/client/app-index.js:208` umschließt die App
  damit. `next.config.mjs` setzt `reactStrictMode` nicht. Die Projekt-Tests rendern den Hook ohne StrictMode
  (`usePlannerEntryPlan.test.tsx`) und können den Fehler daher nicht sehen. Siehe Anhang A.
- **Auswirkung:** Nur in `next dev`: Erstbesuch ohne Beispielplan und ohne Meldung, `?template=`-Links aus den
  Ratgeberseiten und `#plan=`-Share-Links werden ignoriert. **Produktion (statischer Export) ist nicht
  betroffen**, da StrictMode Effekte nur in der Entwicklung doppelt aufruft. Für Entwickler ist das Verhalten
  trotzdem relevant, weil Dev und Prod auseinanderlaufen.
- **Ursache:** Die neue Abbruchbedingung `if (!alive) return;` (in #619 hinzugefügt) kombiniert mit dem
  älteren `handled`-Ref; im Vorgängerstand (`43ce7dc`) lief der erste Lauf nach dem `await` weiter und lud die
  Vorlage.
- **Klassifikation:** eingeführt durch #619.
- **Korrekturrichtung:** `handled.current` in der Aufräumfunktion zurücksetzen oder die Einmal-Sperre erst
  nach Abschluss des asynchronen Laufs setzen.
- **Erforderlicher Regressionstest:** Hook in `<React.StrictMode>` rendern und erwarten, dass
  `applyTemplate('kastenwagen')` genau einmal aufgerufen wird.

### PM-003 — Falsche Erfolgsmeldung, wenn `applyTemplate` wegen fixierter Leitungen `false` liefert

- **Schwere:** MEDIUM · **Konfidenz:** Hoch (reproduziert; Vorgängerstand verglichen)
- **Datei + Zeilen:** `components/planner/hooks/usePlannerEntryPlan.ts:187–198, 296–303, 317–326, 342–351`;
  `store/slices/graphSlice.ts:1288–1330`
- **Betroffene Funktion:** `applyTemplateOrNotify` und ihre drei Aufrufer im Einstiegs-Hook
- **Technische Beschreibung:** `applyTemplateOrNotify` setzt bei `false` eine Fehlermeldung (190–197). Alle
  drei Aufrufer (298–301, 319–324, 344–350) ignorieren den Rückgabewert und überschreiben die Fehlermeldung
  unmittelbar mit `setNotice(...)`; zusätzlich werden `setHasOnboarded(true)` und `scheduleFit()` ausgeführt.
- **Erwartet:** Bei `false` bleibt die Fehlermeldung stehen, kein Fit, kein „geladen“.
- **Tatsächlich:** „Vorlage „Großes Autark-Setup“ geladen und automatisch verbunden — alle Werte lassen sich
  direkt anpassen.“
- **Reproduktion / Evidenz:** `__audit_repro__/repro-entry.test.tsx`: „[H2] Meldung nach fehlgeschlagenem
  applyTemplate: Vorlage „Großes Autark-Setup“ geladen und automatisch verbunden …“. Vorgängerstand `43ce7dc`
  zeigt dasselbe Muster (`applyTemplate(templateId); … setNotice({ type: 'success', … })`), und `applyTemplate`
  brach dort ebenfalls bei fixierten Leitungen ab. Siehe Anhang A.
- **Auswirkung:** Der Nutzer glaubt, die Vorlage sei geladen; der Plan bleibt unverändert. Nur die Warnzentrale
  nennt die fixierte Leitung. Kein Datenverlust.
- **Ursache:** Rückgabewert wird nicht geprüft; die neue Fehlermeldung wird sofort überschrieben.
- **Klassifikation:** Verhalten bereits vor #619 vorhanden; #619 hat die Korrektur (`applyTemplateOrNotify`,
  Rückgabe `boolean`) eingebaut, sie ist aber wirkungslos.
- **Korrekturrichtung:** In allen drei Zweigen `if (!applyTemplateOrNotify(id)) return;`.
- **Erforderlicher Regressionstest:** `applyTemplate` → `false` mocken, `?template=autark` setzen, Fehlertext
  „nicht geladen“ erwarten.

### PM-004 — Speicherfehler-Warnung und Wiederherstellungsliste auf dem Handy nur in „Schaltplan“ sichtbar

- **Schwere:** MEDIUM · **Konfidenz:** Mittel (statische Analyse; kein Browserlauf)
- **Datei + Zeilen:** `components/planner/FlowCanvas.tsx:1081–1103`; `components/PlannerInner.tsx:616–624`;
  `components/planner/ui/PlannerPhoneShell.tsx:231–234`; `app/globals.css:116–119`
- **Betroffene Funktion:** `FlowCanvas` (Alert), `PlannerInner` (Canvas-Fläche), `PlannerPhoneLayer`
- **Technische Beschreibung:** Die einzige Speicherfehler-Warnung (`role="alert"`, `z-overlay` = 10) und die
  Wiederherstellungsliste liegen in der Zeichenfläche. Liegt eine Handy-Ansicht oder ein Blatt darüber, wird
  die Fläche `inert` und `aria-hidden` gesetzt (622–623) und von der Handy-Ebene (`absolute inset-0 z-sheet`
  = 40, deckender Hintergrund) überdeckt. Beide Elemente sind dann weder sichtbar noch für assistive Technik
  erreichbar.
- **Erwartet:** Eine Warnung über drohenden Datenverlust ist in jeder Ansicht sichtbar und wird angesagt.
- **Tatsächlich:** In „Bauteile“, „Prüfung“, „Mehr“ sowie bei offenem Katalog, Detail oder Expertenblatt ist
  sie verdeckt und aus dem Accessibility-Tree entfernt.
- **Evidenz:** Code- und CSS-Analyse (z-Index-Skala, `isolate` der Canvas-Spalte, `inert`/`aria-hidden`). Kein
  Browserlauf, daher keine Messung.
- **Auswirkung:** Tritt ein Speicherfehler auf, während der Nutzer nicht in „Schaltplan“ ist, wird er nicht
  bemerkt; beim Neuladen gehen Änderungen verloren. Der Fehlerfall selbst ist selten (Quota, blockierter
  Speicher).
- **Ursache:** Die Warnung wurde nicht in die Handy-Hülle (Meldungsplatz oder Kopfzeile) gespiegelt.
- **Klassifikation:** eingeführt durch #619 (Handy-Ebene ist neu; die Warnung selbst ist älter).
- **Korrekturrichtung:** Speicherfehler zusätzlich im Meldungsplatz der Hülle anzeigen oder die Warnung aus
  der `inert`-Fläche heraus in die Shell heben.
- **Erforderlicher Regressionstest:** Komponententest mit ausgelöstem Speicherfehler und aktiver Handy-Ansicht
  „Prüfung“: Warnung muss im DOM außerhalb der `inert`-Fläche liegen; E2E-Prüfung der Sichtbarkeit.

### PM-005 — „Leerer Plan gestartet.“ erscheint, obwohl fixierte Leitungen das Leeren verhindern

- **Schwere:** LOW · **Konfidenz:** Hoch (Code)
- **Datei + Zeilen:** `store/slices/graphSlice.ts:1608–1614`; `components/planner/ui/PlannerPhoneShell.tsx:744–758`;
  `components/planner/PlannerDashboard.tsx:303–311`
- **Betroffene Funktion:** `clearPlan` und seine Aufrufer
- **Technische Beschreibung:** `clearPlan` kehrt bei fixierten Leitungen kommentarlos zurück (nur ein
  Warn-Eintrag im Store). Beide Aufrufer zeigen danach „Leerer Plan gestartet.“ mit einer „Rückgängig“-Aktion,
  die nichts rückgängig machen kann.
- **Erwartet:** Keine Erfolgsmeldung oder eine Fehlermeldung.
- **Tatsächlich:** Erfolgsmeldung bei unverändertem Plan.
- **Auswirkung:** Irreführende Rückmeldung; der Plan bleibt erhalten, die Warnzentrale nennt den Grund. Kein
  Datenverlust.
- **Ursache:** `clearPlan` liefert keinen Status; Aufrufer prüfen nichts.
- **Klassifikation:** Desktop-Verhalten bereits vor #619 (identisch in `43ce7dc`); der Handy-Aufrufpunkt ist neu
  und übernimmt das Muster.
- **Korrekturrichtung:** `clearPlan` auf `boolean` umstellen und an beiden Aufrufstellen prüfen.
- **Erforderlicher Regressionstest:** Plan mit fixierter Leitung, „Plan leeren“ auslösen, keine Erfolgsmeldung
  erwarten.

### PM-006 — `restoreFirstVisit` lädt die Rohvorlage, der Erstbesuch die verdrahtete Variante

- **Schwere:** LOW · **Konfidenz:** Hoch (Code)
- **Datei + Zeilen:** `store/freshVisit.ts:17–34`; `store/slices/graphSlice.ts:1288–1330`; Aufrufer
  `components/planner/ui/PlannerCrashFallback.tsx:41`, `components/PlannerInner.tsx:309`
- **Betroffene Funktion:** `restoreFirstVisit` vs. `applyTemplate`
- **Technische Beschreibung:** Der Erstbesuch lädt über `applyTemplate` die automatisch verdrahtete Vorlage
  (14 Knoten, 22 Kanten) und strukturiert sie per ELK. `restoreFirstVisit` setzt dagegen die Rohvorlage
  (13 Knoten, 13 Kanten) und `templateStructurePending: false`.
- **Erwartet:** Nach „Plan zurücksetzen“ oder extern gelöschtem Speicher erscheint derselbe Beispielplan wie
  beim Erstbesuch.
- **Tatsächlich:** Ein unverkabelter, unstrukturierter Plan; die Meldungstexte des Einstiegs („bereits
  automatisch verbunden und angeordnet“) treffen auf ihn nicht zu.
- **Auswirkung:** Uneinheitliches Bild nach einem Reset; der Plan ist gültig und als Starter erkannt, also ohne
  Rückfrage ersetzbar.
- **Ursache:** Der Reset-Pfad wurde an die neue Vorlagenlogik nicht angepasst.
- **Klassifikation:** eingeführt durch #619 (die Divergenz entsteht erst durch den geänderten Erstbesuchspfad).
- **Korrekturrichtung:** `restoreFirstVisit` über `applyTemplate(STARTER_TEMPLATE_ID)` führen oder dieselbe
  verdrahtete Struktur setzen.
- **Erforderlicher Regressionstest:** Nach `restoreFirstVisit()` Knoten- und Kantenzahl mit dem Einstiegspfad
  vergleichen.

### PM-007 — `OnboardingWizard` ignoriert den neuen Rückgabewert von `applyTemplate`

- **Schwere:** LOW · **Konfidenz:** Hoch (Code)
- **Datei + Zeilen:** `components/planner/OnboardingWizard.tsx:101–113`
- **Betroffene Funktion:** `handleApplyTemplate`
- **Technische Beschreibung:** `applyTemplate(templateId); setHasOnboarded(true); requestAutoFit({ delayMs: 50 });`
  ohne Prüfung des Rückgabewerts.
- **Erwartet:** Bei `false` kein Schließen des Assistenten, kein Fit, ein Hinweis.
- **Tatsächlich:** Der Assistent schließt und passt die Ansicht an, ohne dass die Vorlage geladen wurde.
- **Auswirkung:** Gering; im Assistenten-Kontext sind fixierte Leitungen praktisch ausgeschlossen.
- **Ursache:** Signaturwechsel (`void` → `boolean` in #619) an diesem Aufrufer nicht übernommen.
- **Klassifikation:** Muster bereits vorher vorhanden; durch #619 nicht angepasst.
- **Korrekturrichtung:** Rückgabewert prüfen und bei `false` abbrechen.
- **Erforderlicher Regressionstest:** `applyTemplate` → `false` mocken, Assistent bleibt offen, kein Fit.

### PM-008 — CI-Job „Update Golden Master Baseline“ schlägt bei jedem Push auf `main` fehl

- **Schwere:** LOW · **Konfidenz:** Hoch für den Fehlschlag, Mittel für die Ursache
- **Datei + Zeilen:** `.github/workflows/routing-diagnostic.yml:18` (`permissions: contents: read`), `99–102`
  (`persist-credentials: false`), `126–132` (`git push`)
- **Betroffene Funktion:** Job `update-golden-master`
- **Technische Beschreibung:** Der Job erzeugt die Baseline, legt sie in den Actions-Cache und will sie
  anschließend ins Repository pushen. Der Workflow hat nur Leserechte und keine persistierten Zugangsdaten.
- **Erwartet:** Der Job läuft grün oder entfällt.
- **Tatsächlich:** Schritt „Commit Golden Master“ schlägt fehl, Annotation „Process completed with exit code
  128“. Betroffen ist auch der Merge-Commit `7c54088` (Check `Update Golden Master Baseline`: failure,
  2026-12-03T11:36:53Z). Alle `main`-Pushes seit mindestens 2026-10-22 zeigen dasselbe Bild.
- **Auswirkung:** Roter Check auf `main`, der nicht blockiert. Die Routing-Baseline liegt nur im Cache; die
  eigentliche Prüfung „Routing Quality Regression Check“ war auf dem Merge-Commit grün.
- **Ursache:** Wahrscheinlich fehlende Schreibrechte und Zugangsdaten für `git push` (aus der
  Workflow-Konfiguration abgeleitet; das Job-Log war nicht abrufbar).
- **Klassifikation:** bereits vorher vorhanden (Konfiguration seit Commit `ec60aeef`, 2026-10-13; von #619
  nicht berührt).
- **Korrekturrichtung:** Dem Job `permissions: contents: write` geben und `persist-credentials: false` dort
  entfernen oder den Commit-Schritt streichen und die Baseline nur im Cache führen.
- **Erforderlicher Regressionstest:** Workflow-Lauf auf `main` mit erfolgreichem Schritt „Commit Golden
  Master“.

## 4) Erfolgreich geprüfte Bereiche

**Merge und Struktur**

- Merge-Baum, Diff-Leere und Dateizahlen wie in Kapitel 1.
- Signaturwechsel `applyTemplate: void → boolean` ist typseitig überall durchgekommen;
  `usePlannerActions.loadTemplateAsync` (417–437) wertet den Rückgabewert korrekt aus.
- Keine verwaisten Aufrufe: `planner-fit-view` wird für automatische Einpässe ausschließlich über
  `lib/planner/viewportIntent.ts` ausgelöst; die einzigen weiteren Auslöser sind die bewusste Gesamtübersicht
  (`requestFullFit`).
- Keine doppelte Geschäftslogik bei Layout und Starter-Erkennung: `structureAutoWiring` bedient beide
  Auslöser, `isStarterPlan` und `planFingerprint` haben je eine Quelle; Anker-Felder sind in
  `lib/nodeSchema.ts`, `lib/verify/pipeline.ts` und `planCaptureIdentity.ts` konsistent ausgenommen.
- Keine alten Feature-Flags oder Konfigurationsreste in `next.config.mjs`, `app/layout.tsx`,
  `app/globals.css` gefunden.

**Projektverwaltung und Persistenz**

- `store/storage.ts` (841 Zeilen) und `store/usePlannerStore.ts` (248 Zeilen) vollständig gelesen: entprellter
  Adapter, Konflikt-, Lese- und Schreibfehlerpfade, Single-Flight-Recovery, Wiederherstellungsliste mit
  Grenze 20.
- Migration und Formprüfung (`store/slices/persistence.ts`): korrupte Knoten und Kanten werden gefiltert,
  Prototyp-Schlüssel entfernt, Alt-Schlüssel übernommen; 24 Tests in `persistence.test.ts`.
- Wiederherstellung: 4 Rehydrate-, 15 Recovery- und 1 Retention-Test grün.

**Elektrik-Planer und Datenpipeline**

- `graphSlice.ts` (1 678 Zeilen) vollständig geprüft, Diff vollständig gesichtet: `layoutV2Seq`,
  Baseline-Vergleich, Auswahlübernahme, Pending-Flags, History-Verhalten.
- Veraltete asynchrone Layout-Ergebnisse werden verworfen, ohne History-Schritt und ohne Pending-Flags
  neuerer Läufe zu löschen; 24 Tests in `graphLayoutStaleResult.test.ts`.
- Viewport-Zuständigkeit (`viewportIntent.ts`): ein automatischer Einpass pro Burst, Nutzerzoom verwirft ältere
  Aufträge; 9 Tests.
- Zentrale Validierung (`usePlannerValidation.tsx`): genau eine Berechnung pro Graph-Stand für Desktop und
  Handy; 3 Tests.
- Alle drei Vorlagen enthalten eine Batterie; `performAutoWiring` liefert für jede ein Ergebnis (Sonde:
  6/13/14 Knoten → 9/14/15 Knoten, 12/22/23 Kanten).

**Frontend-Hooks und Seiteneffekte**

- `PlannerInner.tsx`, `PlannerPhoneShell.tsx`, `PlannerMessageSlot.tsx`, `PhoneCanvasTools.tsx`,
  `RecoverySnapshotsPanel.tsx`, `overlayRoute.ts`, `FlowCanvas.tsx`, `useSequentialTapConnect.ts`,
  `usePlannerActions.ts`, `OnboardingWizard.tsx`, `Analytics.tsx`, `SiteFooter.tsx` gelesen.
- `Analytics.track` dedupliziert weiterhin pro Seitenaufruf; `CookieSettingsLink` rendert erst nach
  Client-Effekt.
- Keine ungefangenen Promise-Ablehnungen in den geprüften Pfaden: `primeStarterPlanFingerprint` fängt intern,
  `requestConfirm` lehnt nie ab, `recoverPlannerFromStorage` hat `try/finally`.

## 5) Testprotokoll

Alle Läufe im Klon `/tmp/audit/camp-full` (Checkout `7c54088`), ohne Änderung am geprüften Repository.

| Prüfung                            | Ergebnis                   | Details                                                                                                                                                                                      |
| ---------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci`                           | Exit 0                     | 427 Pakete                                                                                                                                                                                   |
| `npm run typecheck`                | Exit 0                     | —                                                                                                                                                                                            |
| `npm run typecheck:tests`          | Exit 0                     | —                                                                                                                                                                                            |
| `npm run test`                     | Exit 0                     | 342 Dateien, 4 551 bestanden, 1 übersprungen, 481,95 s                                                                                                                                       |
| `npm run lint`                     | Exit 0                     | —                                                                                                                                                                                            |
| `npm run format:check`             | Exit 0                     | —                                                                                                                                                                                            |
| `npm run build`                    | Exit 0                     | Next.js 16.4.6, 47 statische Seiten, SEO-Exportprüfung „Geprüfte Seiten: 42“ grün                                                                                                            |
| `npm run test:goldenmaster`        | Exit 0                     | 13 Tests                                                                                                                                                                                     |
| `npm run test:differential`        | Exit 0                     | 55 Tests                                                                                                                                                                                     |
| `npm run test:invariants`          | Exit 0                     | 8 Dateien, 163 Tests                                                                                                                                                                         |
| `npm run test:regression`          | Exit 0                     | 68 Tests                                                                                                                                                                                     |
| `npm run test:oracle`              | Exit 0                     | 19 Tests                                                                                                                                                                                     |
| `npm run test:properties:routing`  | Exit 0                     | 10 Tests                                                                                                                                                                                     |
| `npm run test:fuzz:routing`        | Exit 0                     | 11 Tests                                                                                                                                                                                     |
| `npm run test:failure-records`     | Exit 0                     | 26 Tests                                                                                                                                                                                     |
| `npm run test:replay`              | Exit 0                     | 5 Fehlerakten reproduzieren wie erwartet                                                                                                                                                     |
| `npm run test:determinism:process` | Exit 0                     | 3 Pläne, identische Hashes über zwei Prozesse                                                                                                                                                |
| `npm run audit:dead-code`          | **nicht ausführbar**       | `RangeError: Array buffer allocation failed` in `oxc-parser` (2 GiB-Puffer); zweimal reproduziert, auch mit 3 GB Heap. Umgebungsgrenze, kein Projektfehler; von keinem Workflow referenziert |
| Playwright E2E                     | **lokal nicht ausgeführt** | Playwright 1.63.0 vorhanden, keine Browser-Binaries                                                                                                                                          |

**CI auf dem Merge-Commit `7c54088` (GitHub):**

| Check                                             | Ergebnis                               |
| ------------------------------------------------- | -------------------------------------- |
| Quality Gate / Typecheck, Tests & Build           | success (11:45:03Z)                    |
| Quality Gate / End-to-End (Playwright)            | success (12:04:07Z)                    |
| Quality Gate / Requirements-Matrix                | success                                |
| Quality Gate / Visuelles Gate (nicht blockierend) | success                                |
| Routing Quality Regression Check                  | success                                |
| Pages-Build / Deploy                              | success                                |
| Update Golden Master Baseline                     | **failure** (PM-008, vorher vorhanden) |

**Audit-Reproduktionen (nur im Klon, erwartungsgemäß fehlschlagend):** `repro-messagebar.test.tsx` 1 von 3,
`repro-messagebar-real.test.tsx` 2 von 2, `repro-entry.test.tsx` 1 von 3.

**Einordnung der Testabdeckung:** Die grünen Läufe belegen, dass die vorhandenen Tests die Integration nicht
brechen. Sie decken die reale Integration an drei Stellen nicht ab: Handy-Schließen-Semantik,
StrictMode-Doppelausführung des Einstiegs, Rückgabewert von `applyTemplate` im Einstieg und im Assistenten.
Das sind Testlücken; die zugehörigen Defekte sind durch die Reproduktionen belegt.

## 6) Nachgewiesene Regressionen (durch #619 eingeführt)

| ID                 | Nachweis                                                    | Umfang                                                 |
| ------------------ | ----------------------------------------------------------- | ------------------------------------------------------ |
| PM-001             | Reproduziert mit echter Komponente und echtem Store         | Handy-Ansicht (`≤ 767 px` Breite oder `≤ 500 px` Höhe) |
| PM-002             | Reproduziert unter `React.StrictMode`; Next-Standard belegt | nur `next dev`                                         |
| PM-004             | Statische Analyse (kein Browser)                            | Handy-Ansichten außer „Schaltplan“                     |
| PM-006             | Codevergleich `restoreFirstVisit` vs. `applyTemplate`       | Reset-Pfade                                            |
| PM-005 (teilweise) | Code                                                        | nur der Handy-Aufrufpunkt                              |

Nicht eindeutig zuzuordnen: keine.

## 7) Offene Risiken

1. **Wiederherstellungsgrenze 20:** Ist die Liste voll, schlägt jede weitere Konfliktsicherung fehl, und der
   Adapter überschreibt fremde Daten nicht mehr, bis ein Eintrag entfernt wird. Das ist dokumentierte Absicht;
   die Meldung nennt aber nicht, dass die Liste voll ist. Ohne Reproduktion, Verhalten durch
   `usePlannerStore.retention.test.ts` abgedeckt.
2. **Einstiegs-IIFE ohne `.catch`:** Wirft im Einstiegspfad etwas synchron, entsteht eine unbehandelte
   Promise-Ablehnung ohne Nutzerhinweis. Muster aus dem Vorgängerstand; keine Reproduktion.
3. **E2E lokal nicht ausgeführt:** Die Handy-Hülle ist im Wesentlichen E2E-abgedeckt; der CI-Lauf auf dem
   Merge-Commit war grün. PM-004 konnte deshalb nicht im Browser geprüft werden.
4. **Reload während des Vorlagen-Strukturlaufs:** Der Plan bleibt verdrahtet, aber unstrukturiert, und gilt als
   eigener Plan (konservativ, mit Rückfrage).
5. **Handy ohne Auto-Dismiss:** Aktionsmeldungen verschwinden auf dem Handy nicht nach 5 s wie am Desktop;
   zusammen mit PM-001 bleibt der Meldungsplatz praktisch nie leer.
6. **`audit:dead-code`** ist in der Audit-Umgebung nicht ausführbar und in keinem Workflow referenziert; tote
   Exporte wurden deshalb nicht maschinell geprüft.

## 8) Priorisierte Empfehlungen

1. **PM-001 beheben** und mit einem Komponententest absichern (Handy-Schließen-Semantik inklusive
   Einstiegsmeldung).
2. **PM-002 beheben** und den Einstiegs-Hook in StrictMode testen; damit laufen Dev und Prod wieder gleich.
3. **PM-003 beheben**: Rückgabewert von `applyTemplateOrNotify` an allen drei Stellen prüfen; dieselbe Prüfung
   in `OnboardingWizard` (PM-007) und bei `clearPlan` (PM-005) ergänzen.
4. **PM-004 beheben**: Speicherfehler-Warnung in der Handy-Hülle sichtbar und ansagbar machen, unabhängig von
   der aktiven Ansicht.
5. **PM-006 angleichen**: `restoreFirstVisit` auf denselben Starter-Zustand bringen wie den Erstbesuch.
6. **PM-008 bereinigen**: Rechte des Golden-Master-Jobs korrigieren oder den Commit-Schritt entfernen.
7. **Testlücken schließen**: StrictMode-Variante des Einstiegs, Rückgabewert-Pfade von `applyTemplate` und
   `clearPlan`, Sichtbarkeit der Speicherfehler-Warnung in jeder Handy-Ansicht.

## 9) Abschlussurteil

**ACCEPTABLE WITH RISKS**

Begründung: Die Merge-Integrität ist nachgewiesen, alle vorhandenen Prüfungen (Typ, Lint, Format, 4 551
Unit-Tests, Build, Routing- und Invarianten-Suiten, CI-E2E) sind grün, und es gibt keinen Befund mit
Datenverlust, Projektverlust, fehlerhafter Berechnung oder Nichtdeterminismus. Die vier MEDIUM-Befunde
betreffen die Handy-Bedienung (PM-001, PM-004), die Entwicklungsumgebung (PM-002) und eine irreführende
Meldung (PM-003). Zwei davon sind reproduziert und durch #619 eingeführt; sie sind vor dem nächsten Release zu
beheben, blockieren die aktuelle Auslieferung aber nicht. Die LOW-Befunde sind kosmetisch oder bestanden bereits
vor #619.

**Das geprüfte Repository war am Ende des Audits unverändert:** `git status` sauber, HEAD
`7c5408890c0bdcf11a5321835204d12a08cdd7e8`, Baum `c0e2df71b0575eca1b198ff9d4c5d3be0b565323`. Es wurden keine
Fixes, Commits oder Codeänderungen am geprüften Stand vorgenommen.

## Anhang A — Reproduktionen (nur im Audit-Klon, nicht im Projekt)

Die folgenden Dateien lagen unter `/tmp/audit/camp-full/__audit_repro__/`. Sie enthalten bewusst
fehlschlagende Erwartungen (Soll-Verhalten) und sind Reproduktionen, keine Regressions des Projekts.

### A.1 PM-001 — `repro-messagebar-real.test.tsx`

```tsx
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { PlannerPhoneMessageBar } from '../components/planner/ui/PlannerPhoneShell';
import { usePlannerStore } from '../store/usePlannerStore';

describe('AUDIT: Meldungsplatz der Handy-Hülle (echter Store)', () => {
  it('H1: Einstiegsmeldung bleibt nach „Meldung schließen“ stehen', () => {
    const text = 'Beispiel geladen: klassisches Kastenwagen-Setup …';
    usePlannerStore.getState().setPlannerMessage({ type: 'info', message: text, persistent: true });
    render(<PlannerPhoneMessageBar entryMessage={{ type: 'info', message: text }} />);
    expect(screen.getByTestId('action-feedback')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Meldung schließen' }));

    const stillVisible = screen.queryByTestId('action-feedback') !== null;
    expect(stillVisible).toBe(false); // schlägt fehl: Meldung steht weiterhin
  });

  it('H1-Folge: nach dem Schließen einer Aktionsmeldung erscheint der alte Einstiegstext wieder', () => {
    const entry = { type: 'info' as const, message: 'Beispiel geladen: …' };
    usePlannerStore.getState().setPlannerMessage({ type: 'success', message: 'Verbindung erstellt.' });
    render(<PlannerPhoneMessageBar entryMessage={entry} />);
    expect(screen.getByTestId('action-feedback')).toHaveTextContent('Verbindung erstellt.');

    fireEvent.click(screen.getByRole('button', { name: 'Meldung schließen' }));

    const shown = screen.queryByTestId('action-feedback')?.textContent ?? null;
    expect(shown).toBeNull(); // schlägt fehl: „Beispiel geladen: …“
  });
});
```

Ergebnis: 2 von 2 Tests fehlgeschlagen.

### A.2 PM-002 und PM-003 — `repro-entry.test.tsx`

```tsx
import { render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TEMPLATE_KASTENWAGEN } from '../components/planner/templates';
import { usePlannerEntryPlan } from '../components/planner/hooks/usePlannerEntryPlan';

const applyTemplate = vi.fn(() => true);
const importProject = vi.fn(() => true);
const setHasOnboarded = vi.fn();
const requestConfirm = vi.fn((_message: string): Promise<boolean> => Promise.resolve(true));

vi.mock('../components/ui/ConfirmDialog', () => ({
  requestConfirm: (message: string) => requestConfirm(message),
}));

const plannerState = {
  nodes: [] as unknown[],
  edges: [] as unknown[],
  waterNodes: [] as unknown[],
  waterEdges: [] as unknown[],
  viewMode: 'electric',
  season: 'summer',
  templateStructurePending: false,
  applyTemplate,
  importProject,
};

vi.mock('../store/usePlannerStore', () => ({ usePlannerStore: { getState: () => plannerState } }));
vi.mock('../lib/store', () => ({
  useAppStore: (selector: (state: { setHasOnboarded: typeof setHasOnboarded }) => unknown) =>
    selector({ setHasOnboarded }),
}));

function Probe() {
  const { notice } = usePlannerEntryPlan();
  return notice ? <p data-testid="notice">{notice.message}</p> : null;
}

describe('AUDIT: Einstiegslogik', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    applyTemplate.mockReturnValue(true);
    plannerState.nodes = [];
    plannerState.edges = [];
    plannerState.waterNodes = [];
    plannerState.waterEdges = [];
    window.localStorage.clear();
    window.history.pushState({}, '', '/planer/');
  });

  it('H3: lädt im StrictMode (dev) den Beispielplan NICHT', async () => {
    render(
      <React.StrictMode>
        <Probe />
      </React.StrictMode>
    );
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(applyTemplate).not.toHaveBeenCalled(); // besteht: 0 Aufrufe statt 1
  });

  it('H3-Kontrolle: ohne StrictMode wird der Beispielplan geladen', async () => {
    render(<Probe />);
    await waitFor(() => expect(applyTemplate).toHaveBeenCalledWith('kastenwagen'), { timeout: 5000 });
  });

  it('H2: meldet fälschlich Erfolg, wenn die Vorlage wegen fixierter Leitungen NICHT geladen wurde', async () => {
    plannerState.nodes = TEMPLATE_KASTENWAGEN.nodes.map((node) =>
      node.id === 'battery-1' ? { ...node, data: { ...node.data, capacity: 300 } } : node
    );
    plannerState.edges = [...TEMPLATE_KASTENWAGEN.edges];
    applyTemplate.mockReturnValue(false);
    window.history.pushState({}, '', '/planer/?template=autark');

    render(<Probe />);
    await waitFor(() => expect(applyTemplate).toHaveBeenCalled(), { timeout: 5000 });
    const text = (await screen.findByTestId('notice')).textContent ?? '';
    expect(text).toMatch(/nicht geladen/); // schlägt fehl: Erfolgsmeldung
  });
});
```

Ergebnis: 1 von 3 Tests fehlgeschlagen (H2); H3 besteht, weil das Fehlverhalten dort die Erwartung ist
(0 Aufrufe). Kontrolle ohne StrictMode besteht.

### A.3 Ausführung

```bash
npx vitest run __audit_repro__/repro-messagebar-real.test.tsx
npx vitest run __audit_repro__/repro-entry.test.tsx
```

## Anhang B — Umgebung und Methodik

- **Arbeitsweise:** Lesen des Quellcodes, Git-Historie, Ausführen der vorhandenen Skripte, Reproduktion der
  Fehler in einem Klon. Keine automatischen Fixes, keine Abhängigkeits-Updates, kein Eingriff in die
  Projektdateien des geprüften Stands.
- **Klon:** `/tmp/audit/camp-full`, Checkout `7c54088`, `npm ci` mit 427 Paketen.
- **Befundkriterien:** Jeder Befund nennt Datei und Zeilenbereich, betroffene Funktion, erwartetes und
  tatsächliches Verhalten, Evidenz, Auswirkung, Ursache, Klassifikation gegenüber #619 (eingeführt, sichtbar
  gemacht, bereits vorher vorhanden, nicht eindeutig zuzuordnen), Korrekturrichtung und erforderlichen
  Regressionstest. Fehlende Tests sind Testlücken, keine belegten Defekte.
- **Grenzen:** Kein Browser für E2E vorhanden; `audit:dead-code` in der Sandbox nicht ausführbar; PM-004 beruht
  auf statischer Analyse.
