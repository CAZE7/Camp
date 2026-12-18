# Phasenplan 2–7 · Umsetzung von DS 2.0 im Produkt

**Voraussetzung:** ausdrückliches visuelles Okay auf `DESIGNENTSCHIEDUNG-2026-12.md` §4 (36 Vorschlagsaufnahmen gegen 16 Bestands- und 48 Lab-Aufnahmen) und Entscheidung der neun offenen Punkte §6. **Ohne dieses Okay beginnt Phase 2 nicht** — dieser Plan ist Vorbereitung, keine Umsetzung.

Phasen 2–5 sind in §7 des Berichts begründet; Phasen 6–7 sind die daraus folgende rollout- und Übergabestufe. Schneidet die Aufgabenstellung 6/7 anders, bleibt die Prüfreihenfolge (§ jede Phase „Prüfung") gültig.

---

## Grundregeln für alle Phasen

| Regel                            | Bedeutung                                                                                                                                                                                                                                                            |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Diff-Schutz**                  | `lib/cableSizing.ts`, `lib/electrical.ts`, `lib/validation/**`, `lib/routing/**`, `store/**`, `knownPlans/**` bleiben unangetastet. Jeder Phase-Commit wird mit `git diff --name-only` gegen diese Pfade geprüft; Treffer = Commit zurück.                           |
| **Ein Commit pro Schritt**       | Rücknahme ist ein `git revert`, nicht ein Umbau.                                                                                                                                                                                                                     |
| **Kein Sicht- ohne Prüfschritt** | Jede Phase endet mit dem in ihrer Tabelle genannten Befehl; `npm run check` bleibt grün.                                                                                                                                                                             |
| **Screenshots als Verträge**     | Nach jeder Phase: `node scripts/design/capture-design-2.mjs --series proposal --out /tmp/ds2-kontrolle --states`, Vergleich gegen `docs/design-2/evidence/proposal/`. Abweichung heißt: entweder Bildserie aktualisieren (bewusst) oder Code zurück (unbewusst).     |
| **E2E-Matrix**                   | `tests/e2e/design-2.spec.ts` (Studie) bleibt grün; `tests/e2e/layout-geometry.spec.ts`, `mobile-geometry.spec.ts`, `scroll-architecture.spec.ts`, `controls-overlap.spec.ts`, `touch.spec.ts`, `a11y.spec.ts`, `rendered-contrast.spec.ts` sind die Produkt-Wächter. |

---

## Phase 2 · Grundlagen (Tokens, Typo, Raster) — 1 Arbeitstag

Grundlage: `docs/design-2/TOKEN-MAP.md`, Schritte 1–6.

| #   | Datei                      | Änderung                                                                                                                                                                                                                                                                       | Prüfung                                                                                                  |
| --- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| 2.1 | `app/globals.css`          | neuer semantischer Block `--canvas --panel --raised --hover --recess --selected --ink --ink-2 --ink-3 --hair --edge --edge-2 --signal --ok --caution --fault --info` (Werte aus TOKEN-MAP §1–§4), **zusätzlich** zu den bestehenden; die 193 bestehenden Values bleiben lesbar | `npx next build` · `npx vitest run lib/designTokens.test.ts`                                             |
| 2.2 | `app/globals.css`          | Alias-Umstellung: `--surface-*`, `--text-*`, `--rule*`, `--oxide`, `--ok/--warn/--error`, `--wire-*` verweisen auf die neuen Tokens (zahlengleich)                                                                                                                             | Diff gegen `token-inventory.json`: Nennungen unverändert, Werte identisch                                |
| 2.3 | `app/dark-engineering.css` | `--de-*` auf dieselben Tokens gemappt; `--de-text-dim` bleibt Grafikton (3,12:1 auf Hell, §2 TOKEN-MAP)                                                                                                                                                                        | `npx vitest run lib/designTokens.test.ts` · 62 Literale zählen (soll fallen)                             |
| 2.4 | Rollenkorrektur            | `--de-wire-dc-24v`, `--de-wire-ac-pe`, `--de-wire-dc-48v`, `--de-pipe-hot`, `--wire-selected`, `--pipe-selected` erhalten eigene Werte (Leitung ≠ Status ≠ Akzent)                                                                                                             | `node scripts/design/contrast-ds2.mjs` auf die Leitungswerte erweitert; `tests/e2e/planner-flow.spec.ts` |
| 2.5 | Aufräumen                  | 114 ungenutzte Tokens löschen (shadcn-Satz, `--font-heading`, `--surface-page`)                                                                                                                                                                                                | `node scripts/design/audit-tokens.mjs` → `bestand.tokens_ungenutzt: 0`                                   |
| 2.6 | `tailwind.config.ts`       | Radien 0/2/4, Textstufen 12·13·14·16·18·20·24·28·32 (`text-md` streichen), sechs benannte Z-Ebenen, Schatten nur `overlay`; Werte aus `globals.css` ableiten                                                                                                                   | `npx tsc --noEmit -p tsconfig.json`                                                                      |
| 2.7 | `app/globals.css` (Helfer) | `.h1` 24/28/32 nach Breite, `.lead`, `.micro`, `.ui`, `.mono-id`; Maß 42 rem; Schiene 260 px                                                                                                                                                                                   | `tests/e2e/visual-de.spec.ts`, `responsive.spec.ts` (bewusste Diff-Prüfung der Snapshots)                |
| 2.8 | Wächter                    | Radius-Oberteil ≤ 4 px, `backdrop-filter`-Verbot, `text-[…]`-Budget (71 → 0 in Etappen), Kontrastskript als Schritt in `package.json` → `npm run check`                                                                                                                        | `npm run check`                                                                                          |

**Sichtwirkung:** 2.1–2.3, 2.5–2.7 unsichtbar (Zahlen gleich); 2.4 ändert vier Leiterfarben im Planer; 2.7 ändert Kopfgrößen auf Redaktionsoseiten.
**Rücknahme:** Commits 2.4 und 2.7 einzeln revertierbar.

---

## Phase 3 · Bausteine — 1–2 Arbeitstage

| #   | Datei                                                       | Änderung                                                                                                                                                                            | Prüfung                                                            |
| --- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 3.1 | `components/ui/button.tsx`                                  | vier Rollen (`primary secondary ghost danger`) + `disabled` über `--recess`/`--ink-3` statt `opacity`; Höhe 44, small 32; Aktiv 1 px `translateY`; Fokus 2 px Outline in `--signal` | `npx vitest run components` · `tests/e2e/a11y.spec.ts`             |
| 3.2 | `components/ui/input.tsx`, `components/ui/DecimalInput.tsx` | 44 px, Einheits-Suffix in der Box, Hilfetext unter dem Feld, Fehler ersetzt Hinweis; Komma→Punkt bleibt                                                                             | `lib`-Tests der Eingabe, `tests/e2e/controls-overlap.spec.ts`      |
| 3.3 | neu: `components/ui/chip.tsx`                               | Tonung + Form + Text (Kreis/Dreieck/Kreuz/i), kein Status als Knopffläche                                                                                                           | Snapshot neuer Storybook-freier Test `components/ui/chip.test.tsx` |
| 3.4 | neu: `components/ui/data-table.tsx`                         | Kopf `--recess` + Micro-Versalien, Zeilentrenner `--hair`, Zahlen rechtsbündig `tabular-nums`, Einheiten Mono, `caption-side: top`                                                  | neue Testdatei + `tests/e2e/rendered-contrast.spec.ts`             |
| 3.5 | neu: `components/ui/toolbar.tsx` (+ `ToolGroup`)            | 32-px-Knöpfe in 44-px-Reihe, Gruppen mit Trenner, `overflow-x: auto` als eine Zeile                                                                                                 | `tests/e2e/controls-overlap.spec.ts`                               |
| 3.6 | `components/ui/AccessibleDialog.tsx`                        | `z-200` → `--z-sheet` (40), ein Schattentyp, Fuß mit max. einer Primär- und zwei Sekundäraktionen                                                                                   | `tests/e2e/planner-keyboard.spec.ts`                               |
| 3.7 | Schatten zusammenführen                                     | 11 Nennungen `shadow-lg/xl/2xl/md/sm` → Kante oder `shadow-overlay`                                                                                                                 | `node scripts/design/audit-tokens.mjs` → `umgehungen["shadow-lg    | xl                                                                                            | 2xl                                                                | md                  | sm"].nennungen: 0` |
| 3.8 | Radien                                                      | 51 Nennungen `rounded-lg/xl` → 0/2/4                                                                                                                                                | ebenso, `umgehungen["rounded-lg                                    | xl                                                                                            | 2xl                                                                | 3xl"].nennungen: 0` |
| 3.9 | `components/PageShell.tsx` (bzw. Seitenbasis wie bestehend) | Varianten `article                                                                                                                                                                  | tool                                                               | app` behalten; Kopf 56, Brotkrumen 36, Gliederungsschiene 260, Lesespalte 42 rem, Fuß überall | `tests/e2e/layout-geometry.spec.ts`, `scroll-architecture.spec.ts` |

**Freigabepunkt nach Phase 3:** Bausteine in einer kurzen Musterstrecke ansehen (die Systemtafel `/design-2/` kann dafür als Referenz dienen, ohne ins Produkt zu wandern).

---

## Phase 4 · Seiten in Risiko-Reihenfolge — 2–3 Arbeitstage

### 4a · Rechner (`app/rechner/**`, `components/rechner/**`)

1. Arbeitsblatt drei Kolumnen (`minmax(340px,420px) · 1fr · 300px`), Ergebnis und Protokoll als Tabs, Normreihe als `data-table`.
2. Rechenaufruf bleibt `voltageDropFor(...)`; **keine** Änderung an `lib/cableSizing.ts`.
3. Grenzwörter aus `lib/electrical.ts` (`VOLTAGE_DROP_PCT_TARGET 1`, `_PLAN_LIMIT 3`, `_CRITICAL 4`) — die DS-2.0-Studie bezieht sie bereits genau so.
4. CLS 0 halten: Ergebnismodul mit fester Mindesthöhe (Bestand `min-h-64` + `role="status"`).
5. Prüfung: `npx vitest run components/rechner` · `tests/e2e/visual.spec.ts` · Bildserie 4a gegen `evidence/proposal/rechner-*.jpg`.

### 4b · Ratgeber (`app/camper-elektrik/[slug]`, `app/guides/**`, `components/seo/**`)

1. Titelblock: Kicker (ohne `//`, O9), H1 nach Rampe, Lead 18/28, Regel darunter.
2. Gliederungsschiene sticky 260, aktueller Abschnitt toniert; unter 768 zweispaltiges Linkraster über dem Text.
3. Tabellen/Fluchtlinien nach 3.4; Bilder `RichText` unverändert.
4. Warnungen/Grenzen im Warnton (Dreieck), Fehler bleiben Fault-Kreis (E17).
5. Prüfung: `npx vitest run app/camper-elektrik` (bestehender Test „Vergleich als erste H2") · `tests/e2e/seo-nojs.spec.ts` · `responsive.spec.ts`.

### 4c · Startseite (`app/page.tsx`, `components/home/**`)

1. Nummern statt `//`-Kicker (O9), ein Primärknopf „Schaltplan starten".
2. Werkzeug- und Guide-Karten auf Listengeometrie (Zeile + rechte Meta-Spalte), Planvorschau bleibt `PlanPreview` (SVG, kein Screenshot).
3. Schnellnavigation mobil behalten (O6).
4. Prüfung: `tests/e2e/mobile-views.spec.ts`, `mobile-geometry.spec.ts`, `touch.spec.ts`.

### 4d · Planer (`components/PlannerInner.tsx`, `components/planner/ui/**`)

1. Leistenhöhen 48 · 44 · 28 (O4), Inspektor 320/352, Katalog 288 (O5: andocken ab 1200 nur nach Entscheidung).
2. Auswahl als 2 px Outline in Tinte (E5) statt Akzentton; `--selected` nur in Liste/Katalog.
3. Dunkelblatt-Schalter (O2) mit Persistenz im UI-Store; Reakt-Flow-Hintergrund `--d2-dc-*`-Rampe; Blattrand `--d2-dc-raised` (Muster: `app/design-2/screen-planer.tsx`).
4. Leiterfarben nach TOKEN-MAP §5 (2.4), Randbemerkungen/Maßstab bleiben, `React Flow`-Kennung aus der Produktflächen entfernen (Studienlabel bleibt in der Studie).
5. **Nicht anfangen** mit: AutoWire, Routing-Engine, Validierungsreihenfolge, Stückliste, Projektdatei-Format.
6. Prüfung: `tests/e2e/planner-flow.spec.ts`, `planner-keyboard.spec.ts`, `planner-canvas-a11y.spec.ts`, `controls-overlap.spec.ts`, `routing-stability.spec.ts`, `persistence.spec.ts`.

---

## Phase 5 · Nachweis — 1 Arbeitstag

1. Bildserien neu: `--series baseline` (von `main`-Archivkopie), `--series proposal` (migrierter Stand), Manifeste vergleichen; Abweichungen im Bericht vermerken.
2. E2E-Snapshot-Pflege bewusst: `tests/e2e/visual.spec.ts` und `visual-de.spec.ts` nur mit Begründung aktualisieren, nie im Commit rauschen lassen.
3. Leistung: `npm run build` + Lighthouse — Ziel bleibt der Bestandswert (LCP ≤ 1,4 s, CLS 0, Score 99); Schriftlast prüfen (O3: Outfit nur Redaktion → eine Familie weniger, falls abgelehnt wird, bleibt sie).
4. Barrierefreiheit: Tastaturdurchgang aller vier Aufgaben, `tests/e2e/a11y.spec.ts`, `rendered-contrast.spec.ts`, `prefers-contrast: more`-Prüfung.
5. `npm run check` und `npm run e2e` vollständig grün.

---

## Phase 6 · Rollout und Beobachtung

| #   | Schritt                                                                                                | Prüfung / Messung                                               |
| --- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| 6.1 | Merge in `main` über PR, Squash je Phase, Referenz auf diesen Bericht                                  | PR-Beschreibung mit Bildvergleich                               |
| 6.2 | `docs/UI-BASELINE.md` auf neue Zahlen schreiben (Leistenhöhen, Radien, Typo-Rampe, Kontrastwerte)      | Diff der Baseline-Tabelle                                       |
| 6.3 | `docs/COMPONENT-REGISTRY.md` um `Chip`, `DataTable`, `Toolbar`, `Sheet` ergänzen                       | Zähler im Dokument                                              |
| 6.4 | Restliche Umgehungen abarbeiten (freie `text-[…]` 128 → 0, `rounded-*` 51 → 0) in maximal drei Commits | `node scripts/design/audit-tokens.mjs` als Trendwert im PR-Text |
| 6.5 | Beobachtung nach Release: Router-/Klickmetriken der vier Aufgaben, keine neue Zählung erfinden         | bestehende Kennzahlen                                           |
| 6.6 | Studienchrom `/design-2/` stilllegen **oder** als Systemtafel behalten (Entscheidung nötig)            | `lib/seo/inventory.ts` muss dazugehören bleiben                 |

---

## Phase 7 · Dokumentation und Übergabe

1. `docs/DESIGN-SYSTEM-2.0.md`: Regeln (Flächen, Tinten, Linien, Signal, Leiter, Typo, Raster, Ebenen, Zustände, Responsive) — jeweils mit Token, Wert und gemessenem Kontrast; Ableitung aus `app/design-2/ds2.css`, damit Code und Dokument nicht auseinanderlaufen.
2. `docs/DESIGN-KONZEPT-2026-11.md`: Vermerk, dass der `//`-Kicker entfällt (E15/O9) und das Dunkelblatt als Option existiert (O2).
3. Entscheidungsprotokoll: die neun offenen Punkte §6 mit Antwort, Datum und Begründung — das ist die eigentliche Freigabe-Urkunde.
4. Übergabe-Checkliste für die nächste Person: Befehle aus Anhang A des Berichts, Verzeichnis `docs/design-2/evidence/`, Regel „kein Farbliteral im Markup, keine Ebene als Zahl, keine Fläche ohne Rolle".
5. Abschlussprüfung: `git log --oneline` zeigt pro Phase einen Commit; `git diff --name-only main..HEAD` berührt keine Datei aus dem Diff-Schutz.

---

## Was dieser Plan **nicht** vorsieht

Kein neues Farbsystem neben `--oxide`. Kein durchgehend dunkles Produkt. Keine Glass-/Blur-Flächen. Keine Animation über 150 ms, kein Count-up, kein Autoplay. Keine Migration von Rechenlogik, Validierung oder Routing — DS 2.0 ist eine Darstellungsschicht, und dieser Plan hält sie dort.
