# Camp Design System 1.0 — Entscheidungsgrundlage

**Designrichtung:** Modern Classic Engineering
**Stand:** 14.12.2026
**Status:** Vorschlag für den DS-1.0-Regelvertrag; offene Produktentscheidungen sind in §10 ausgewiesen.
**Umfang:** gemeinsame Foundations und Interaktionsverträge; redaktionelle, rechnerische und CAD-/Planer-Seitenfamilien dürfen ihre bewährten Layouts behalten.

Diese Grundlage führt die drei Design-Audits zusammen: [Audit 01 — visuelle Konsistenz](https://github.com/CAZE7/Camp/pull/639), [Audit 02 — Design-System-Grundlagen und Frontend-Architektur](https://github.com/CAZE7/Camp/pull/638) und [Audit 03 — UX, Accessibility und Responsive-Qualität](https://github.com/CAZE7/Camp/pull/637). Die Audits sind statische Bestandsaufnahmen, keine aktuelle Abnahme.

## 1. Executive Summary

Camp braucht keinen Austausch seiner Seitenarchitektur und kein Big-Bang-Redesign. `PageShell`, `SeoPage`, `SiteSection` und die separate Planer-/CAD-Shell lösen unterschiedliche Aufgaben und sollen erhalten bleiben.

Der Handlungsbedarf liegt in drei Bereichen:

1. **Regelklarheit:** Die Dokumentation widerspricht sich bei Schriftboden, Typografieskala, Mono-/Fluidregeln, Akzentfarbe, Schatten, Z-Ebenen und Tokenquelle.
2. **Gemeinsame Verträge:** Farben, Fokus, Radien, Formulare und Dialoge sind teils doppelt implementiert oder nur teilweise durch Guards abgesichert.
3. **Nachweis:** Vorhandene Tests sind gezielt und wertvoll, belegen aber keine vollständige Routen-/Zustandsabdeckung und wurden in den Audits nicht ausgeführt. Daraus folgt ausdrücklich **keine Aussage, Camp sei WCAG-konform**.

Modern Classic Engineering bedeutet hier: klare technische Hierarchie, maßvolle Typografie, 1-px-Kanten statt dekorativer Kartenschatten, ein zurückhaltender Oxid-Akzent und fachlich begründete CAD-Geometrie. Eine gemeinsame Grundlage ist verbindlich; identische Layouts für Redaktion, Rechner und Planer sind es nicht.

## 2. Evidenz und Prüfgrenzen

### 2.1 Quellenstatus

| Quelle | Gegenstand | Grenze |
|---|---|---|
| PR #639 | Seiteninventar, visuelle Konsistenz, V1–V13 | Keine neuen Screenshots; Headless-Render scheiterte laut Audit an ANGLE/Vulkan. Vorhandene Baselines wurden nicht visuell ausgewertet. |
| PR #638 | Tokens, Komponenten, technische Inkonsistenzen, Zielarchitektur und Guards | Statische Analyse; Tests und Builds nicht ausgeführt. |
| PR #637 | UX, Accessibility, Responsive und Testabdeckung | Keine Browser-, axe-, Screenreader- oder Buildläufe; historische Nachweise sind nicht aktuelle Ergebnisse. |

Die PRs sind als Quellen offen und nicht Teil des damaligen Checkouts. PR #637 bezieht sich auf `dd89e18`; PR #638/#639 basieren auf `ebeb704`, während ihre Dokumente teils `dd89e18` als Stand nennen. Der Vergleich von `dd89e18` zu `ebeb704` zeigt als Produktcode-Unterschied nur eine Auditdokumentdatei. Die Codebefunde sind daher nicht durch eine dazwischenliegende Produktänderung entwertet; die unterschiedlichen Stände bleiben trotzdem als Quellenhinweis dokumentiert.

### 2.2 Evidenzklassen

- **K — Quelltext-/Konfigurationsbefund:** statisch im Code, in Tests oder in CI-Definitionen erkennbar; kein Laufzeitnachweis.
- **H — Historischer Beleg:** ältere Messung, Screenshotdokumentation oder damaliger Fix; kein Beleg für den heutigen Zustand.
- **U — Nicht verifiziert:** Browserverhalten, reale Assistenztechnik, tatsächliche Lesbarkeit, aktuelle CI-Ergebnisse oder konkrete Darstellung wurden nicht neu geprüft.
- **D — Entscheidung:** fachliche bzw. gestalterische Festlegung ist noch offen.

Ein deklarierter Test zählt als im Repository vorhandene Abdeckung, nicht als in dieser Prüfung erfolgreich ausgeführter Test.

## 3. Zusammengeführtes Befundregister

Die IDs in der ersten Spalte sind die kanonischen Cross-Audit-IDs. Originalreferenzen aus den Audits bleiben in der zweiten Spalte erhalten.

| ID | Befund und Originalbelege | Evidenz / Folgerung |
|---|---|---|
| **DS-01 — Tokenquellen** | Audit 02 zählt 169 `:root`- und 87 `.dark`-Deklarationen in `globals.css`, 129/71 in `dark-engineering.css`, 55 RGB-Zwillinge, 48 ungenutzte globale Tokens und keine Importe aus `lib/design-system/*`. `--lb-*` ist eine funktionierende lokale Alias-Schicht. A02 §§1.1–1.4, §3 #8/#11/#14, D9, W8–W10. | **K.** Eine gemeinsame Quelle für UI-Rollen fehlt; tote Dateien nicht ungeprüft als aktive Quelle behandeln. |
| **DS-02 — Themes und Farbbedeutung** | Im dunklen Theme weichen `--oxide` und `--de-accent` voneinander ab. `--wire-*`/`--de-wire-*` sind doppelt definiert; `--copper`/`--oak` bezeichnen Oxid. Die Audits nennen außerdem Farbwertkollisionen zwischen Status- und Leiterrollen. A02 §1.3, §3 #1/#8, W5; V13; AP-2. | **K/H/U.** Eine zweite dunkle Akzentfarbe ist Codebefund; die dokumentierten Status-/Leiterkollisionen sind als latentes Risiko zu behandeln, nicht als aktuell gerenderter Defekt. |
| **DS-03 — Typografie und Hierarchie** | Dokumentation widerspricht sich bei 11/12 px, 24/26 px, fluiden Stufen und Mono. Codebefunde: H2/H3 auf der Ausbauguide übertreffen mobil die H1; H3 als Kicker im Ausbau-Fahrplan; 14-px-H2 auf Rechtsseiten; Ladebooster-Schrift bis etwa 9,3 px; 10-px-Text in `VerificationSeal`, 11-px-Text in `WarningCenter`. V2–V5, V8–V9; A02 §3 #4/#5; W1–W4. | **K/U.** Codewerte sind statisch bestätigt; tatsächliche Lesbarkeit und Kontrast je Theme/Viewport sind nicht neu gemessen. |
| **DS-04 — Kicker und Tool-Köpfe** | Dekorative `//`-Kicker, Kicker als Formular-/Kartenlabel und zwei unterschiedliche Kopfaufbauten innerhalb `PageShell variant="tool"`. V1, V6–V7. | **K.** Konsistenzkorrektur; kein Nachweis für den Austausch der Tool-Shell. |
| **DS-05 — Flächen, Radien, Schatten und Ebenen** | Unregistrierte 6-/8-/12-px-Radien, mehrere Schattenrezepte neben `--cad-shadow-overlay` und ein zweites Z-System. Statischer CTA-Schatten ist anders zu bewerten als schwebende Tool-Overlays. Runde Marker können fachlich sinnvoll sein. V10, V12; A02 §3 #3/#6/#7; W6–W7. | **K.** Nicht jede lokale Ausnahme ist ein Defekt; fehlendes Ausnahme- und Guardregister ist das gemeinsame Problem. |
| **DS-06 — Doppelte Komponentenverträge** | Audit 02 zählt `ui/button` in 13 produktiven Dateien gegenüber rohen Buttons in 43 Dateien; ein wiederkehrendes Inspector-Muster 35-mal. Daneben mehrere Input-/Number-Pfade, drei Checkbox-Eigenbauten, zwei Planer-Tab-Implementierungen und fünf UI-Komponenten ohne Test (`input`, `label`, `select`, `switch`, `Skeleton`). A02 §§2–4, D1–D8, §3 #13. | **K.** Konsolidierung schrittweise über Piloten; die Zählung ist kein Auftrag zur Komplettmigration. |
| **DS-07 — Fokus, Dialoge und Site-Navigation** | Vier Fokusrezepte und sechs eigene `role="dialog"`-Implementierungen. `VerificationSeal` setzt `aria-modal="true"`; statisch erkennbar sind Escape-Behandlung, aber kein Fokusfang bzw. keine explizite Fokuswiederherstellung. `WarningCenter` hat ein anderes Bedienmuster. Skip-Link ist vorhanden, seine tatsächliche Fokusübergabe nicht browsergeprüft. A02 §3 #2, D2/D4; UX §§3–5. | **K/U.** Interaktionsvertrag und Laufzeittest erforderlich; daraus allein folgt kein bestätigter WCAG-Verstoß. |
| **DS-08 — Responsive und Breakpoints** | Audit 02 zählt 43 Media-Query-Parameter in 90 Einsätzen; die Planer-Phone-Query ist zentralisiert. Standardprojekte decken 375/768/1440 px und Touch ab, aber nicht gleichwertig 390/1024 px. M12 dokumentiert frühere, behobene Überläufe. A02 §1.3/#10, D10; UX §§2/6. | **K/H/U.** Abdeckungslücke bestätigt; heutiges Abschneiden bei 390/1024 px nicht nachgewiesen. |
| **DS-09 — Motion** | Scroll-getriebene GSAP-/ScrollTrigger-Animation in der Ausbauguide trotz Anti-Referenz; Reduced-Motion-Pfad ist im Code vorgesehen, aber nicht ausgeführt. V11; A02 §1.3, W2. | **K/U.** Regelkonflikt im Quelltext; tatsächliche Laufzeitwirkung nicht verifiziert. |
| **DS-10 — Bewährte Seitenarchitektur** | `PageShell` kapselt Artikel-, Tool- und App-Shells; Audit 02 zählt sie bei 24 von 28 `page.tsx`-Dateien. `SeoPage` standardisiert 13 Inhaltsseiten; `SiteSection` bündelt Abschnittssemantik. A01 §§1/4; A02 §§2.1/3 #12; UX §§1/5. | **K.** Positiver Befund: erhalten und als Migrationsziel schützen. Zwei Legacy-Routen und der Showroom mit `min-h-screen` sind lokale Ausnahmen, kein Beleg für einen Ersatz. |
| **DS-11 — Status und Fachsemantik** | Der gefüllte Überlastungshinweis in `components/nodes/InverterNode.tsx` ist im aktuellen Checkout statisch bestätigt; ältere Dokumentation verweist die Produktentscheidung an AP-6. A02 §§1.3/6A7; B28/AP-3; A01 positives Planerbeispiel. | **K/H/D.** Vor einer CSS-Konsolidierung Produktsemantik entscheiden; Warnhinweis nicht beiläufig entfernen. |
| **DS-12 — Accessibility-Nachweis** | Das allgemeine axe-Testarray umfasst zehn URL-Stichproben und WCAG-Regeln bis 2.1; `wcag22aa` ist im separaten Planer-Canvas-Scan enthalten. Screenreader, Zoom/Reflow und alle Route-/Zustandskombinationen sind nicht umfassend belegt. UX §§3–8. | **K/U.** Prozess- und Nachweislücke, keine Aussage über globale Konformität. |
| **DS-13 — Dokumentation und Showroom** | Elf Dokumentationswidersprüche W1–W11. `/design-system` enthält laut Audit 01 11-px-Beispiele und eine „WCAG AAA“-Aussage ohne hier vorliegenden Nachweis. A02 §5, D11; A01 §7. | **K.** Regelquelle klären; keine Konformitätsaussage ohne dokumentierten Scope und Nachweis. |
| **DS-14 — Historische und uneinheitliche Evidenz** | „25 Inventarrouten“, „28 `page.tsx`-Dateien“ und „10 axe-URLs“ sind verschiedene Nenner. AP-2/AP-3/M12 und frühere Testzahlen sind historische Belege. Kein Audit hat Tests/Builds ausgeführt oder aktuelle Screenshots/Assistenztechnik bewertet. | **H/U.** Historie nicht als aktuelle Regression oder aktuelle Pass-Quote ausgeben. |

## 4. Auflösung widersprüchlicher Regeln

| Widerspruch | DS-1.0-Entscheidung |
|---|---|
| 11 px vs. 12 px | Sichtbarer Text mindestens **12 px** — auch Labels und Status. Nur registrierte nichttextuelle Glyphen in technischen Symbolen dürfen kleiner sein. |
| 24 px vs. 26 px | Skala **12/13/14/16/20/24/26/32 px**. 26 px ist ausschließlich die semantische mobile H1-Stufe; 24 px ersetzt keine H1. |
| Fluid vs. feste Skala | Keine `clamp()`-Sonderwege für Fließtext oder Controls. Eine dokumentierte Display-Hero-Ausnahme ist möglich. |
| Mono-Regel | Mono für Zahlen/Messwerte mit `tabular-nums`; nicht für Überschriften, Labels oder Status. |
| Zwei dunkle Akzente | Ein Oxid-Akzent als Quelle; `--de-accent` als Alias. Leiterfarben und Statusfarben bleiben semantisch getrennt. |
| Schatten und Z-Systeme | Struktur über 1-px-Kanten; Schatten nur für schwebende Overlays über `--cad-shadow-overlay`; eine globale Z-Skala 0–50. |
| Einheitliches System vs. Speziallayouts | Einheitliche Foundations und Interaktionsverträge, keine erzwungene Layoutgleichheit zwischen Redaktion, Rechnern und CAD. |
| Unterschiedliche Inventarzahlen | Immer den Nenner benennen: URL-Inventar, Route-Dateien und Test-URLs sind nicht austauschbar. |

## 5. Verbindliche Gestaltungsregeln

### Farben, Status und Themes

- Gemeinsam genutzte UI-Rollen zentral definieren; CAD-Leiter-/Rohrfarben als Fachdomäne führen.
- Status nie ausschließlich über Farbton vermitteln: Text oder Symbol und erkennbare Form ergänzen.
- Statusindikatoren nicht wie gefüllte Aktionsbuttons gestalten. Eine getönte Warnfläche mit Kante kann für einen ausführlichen Hinweis begründet sein.
- Light/Dark-Tokenwerte und Kontrast in realen Komponenten prüfen. Ziel ist WCAG 2.2 AA, aber **keine Konformitätsbehauptung** ohne abgeschlossene Prüfung. Keine pauschale AAA-/7:1-Aussage für das ganze Produkt.

### Typografie, Raster und Flächen

- Schriftstufen: 12/13/14/16/20/24/26/32 px; 26 px ausschließlich für mobile `.h1`, ab Tablet 32 px.
- H1 > H2 > H3. Kicker sind Themen-/Abschnittsmarker, keine Überschriften und keine Formularlabels. Dekorative `//`-Kicker nicht als Standard verwenden.
- 4-px-Abstandsbasis mit den Stufen 4/8/12/16/24/32/48/64 px. Gemessene Ausnahmen registrieren; keine pauschale Rasterkorrektur bestehender CAD-Geometrie.
- Standardflächen: 1-px-Kante, 4-px-Radius; 2 px für CAD-Mikrogeometrie. 6-/8-px-Radien nur über ein begründetes Touch-Chrome-Token; Kreise bleiben funktionalen Markern vorbehalten.
- Schatten nur für echte Overlays/Popovers. Eine globale Z-Skala 0–50; lokale Stapelwerte sind keine globalen Ebenen.

### Interaktion und Komponenten

- Fokus: ein sichtbarer 2-px-Oxid-Ring mit Abstand; genau eine dokumentierte CAD-/xyflow-Ausnahme.
- 44 px bevorzugte Touch-Zielfläche; kleinere Ziele nur mit dokumentierter Ausnahmeprüfung.
- `ui/button` und gemeinsamer Feldvertrag als Standard. Felder benötigen programmatische Label-/Fehlerbeziehungen; lokalisierte Dezimaleingaben behalten den `DecimalInput`-Vertrag. Keine ungeprüften Roh-`type="number"`-Felder.
- `AccessibleDialog` ist Standard für modale Dialoge: sinnvoller Startfokus, Fokusbegrenzung, Escape und Fokuswiederherstellung. Nichtmodale Panels tragen passende Semantik und behaupten nicht `aria-modal="true"`.
- Tabs teilen ARIA- und Tastaturverhalten, nicht zwingend Layout oder Styling.

### Navigation, Responsive und Motion

- `PageShell` behält `article`/`tool`/`app`; `SeoPage` und `SiteSection` bleiben erhalten. Tool-Köpfe teilen semantische Slots, dürfen aber unterschiedliche Anordnungen haben.
- Gemeinsame Bezugspunkte: Tailwind-Standard 640/768/1024/1280/1536 px; Planer-Phone-Grenze unter 768/ab 768 px zentral halten. Gemessene Einzelfälle brauchen Registereintrag und Test.
- Gezielte Responsive-Prüfpunkte: 375, 390, 768, 1024 und 1440 px. Keine vollständige Route×Viewport×Theme×State-Matrix erzeugen.
- Press-/Feedback-Bewegung kurz und Zustandswechsel zurückhaltend. `prefers-reduced-motion` global beachten. Kein Scroll-Scrubbing, Scroll-Hijacking oder Parallax als Standard; ein einmaliger Auftritt darf reduziert/abgeschaltet werden.

### Fachbereiche

- **CAD/Planer:** `.planner-*`/`.cad-*`, Node-/Port-Geometrie, Leiterfarben, Phone-Shell und Printregeln dürfen spezialisiert bleiben. Keine unabhängige globale Farb-, Fokus- oder Z-Skala.
- **Rechner/Werkzeuge:** Ergebnis- und Dichtelayouts bleiben fachlich frei; gemeinsame Field-, Button-, Fehler- und Statusverträge gelten.
- **Redaktion:** `PageShell`, `SeoPage`, `SiteSection`, kanonische H1/H2-Grammatik und Lesemaß bleiben Grundlage. Keine neue Seitenarchitektur ohne belegten Bedarf.

## 6. Begründetes Ausnahmenregister

| Ausnahme | Begründung und Grenze | Guard/Test |
|---|---|---|
| CAD-/Planer-Shell | Zeichenfläche, Node-/Port-Geometrie, Planer-Schrift und Phone-Shell sind fachlich begründet; keine globale Foundation-Kopie. | Geometrie-, Touch-, Tastatur-, Canvas-A11y- und Kontrastprüfungen; CSS-Scope darf nicht in Website-Chrome auslaufen. |
| `PageShell`-Varianten | Artikel, Tool und App haben unterschiedliche Aufgaben; Toolseiten dürfen unterschiedliche Abläufe zeigen. | Routen-/Shell-Inventar; H1, Hauptinhalt, Fokus und erreichbare Aktionen pro Variante prüfen. |
| CAD-Mikroformen | 2-px-Radius, kleine `+ − ~`-Glyphen und runde Marker sind technische Geometrie bzw. nichttextuelle Symbole. | Symbol/Glyph registrieren; zugängliche Namen, Sichtbarkeit und Kontrast prüfen. Keine Textausnahme unter 12 px. |
| `--lb-*`-Aliase | Lokaler Namensraum ist zulässig, solange er nur gemeinsame Tokens referenziert. | Guard gegen neue lokale Farb-/Typoliterale; Alias-Parität. |
| DiagnosticViewer-Farbpalette | Bestehende `WERFT_LEGACY_TOKEN_DEBT`-Altlast, keine neue Nutzung. | Enge Allowlist mit Owner/Reviewtermin; globale Guards nicht schwächen. |
| Lokaler Z-Wert im Node-Stack | Kleiner Wert innerhalb eines lokalen Stapelkontexts ist keine globale Ebene. | Kommentar/Stacktest; kein Überschreiten der globalen Z-Skala. |
| Eigenes Overlay | Nur wenn es tatsächlich nichtmodal oder fachlich anders ist. | Modalität, Fokus, Escape und Schließverhalten testen; `aria-modal` muss Bedienverhalten entsprechen. |
| B28-Überlastungshinweis | Bestehender gefüllter Statushinweis; Produktsemantik noch zu entscheiden. | AP-6-Entscheidung vor Änderung; anschließend Text/Symbol/Form und Statusvertrag absichern. |

Keine dauerhafte Ausnahme sind Text unter 12 px, unregistrierte Farbliterale, statische weiche Kartenschatten oder Scroll-Scrubbing. Eine Reduced-Motion-Verzweigung allein legitimiert keine Scroll-Animation.

## 7. Zielarchitektur

1. **Foundations:** `globals.css` für gemeinsame UI-Rollen; `dark-engineering.css` für CAD-/Zeichenflächen-Primitive; `tailwind.config.ts` als semantische Abbildung. `lib/design-system/*` ist bis zu einer belegten Reaktivierung keine aktive Quelle.
2. **Gemeinsame Verträge:** `components/ui` für Buttons, Felder, modale Dialoge, Panels sowie perspektivisch Checkbox-/Tab-Verträge. Änderungen inkrementell über Piloten und Ratchets.
3. **Produktlayouts:** `PageShell`/`SeoPage`/`SiteSection` für Redaktion; Tool- und Rechnerlayouts für ihre Aufgaben; `.planner-*`/`.cad-*` für den Planer. Gemeinsame Foundations, spezialisierte Flächen.

## 8. Prioritäten und unabhängige PR-Pakete

### Prioritäten

- **P0 — Regelvertrag:** Konflikte und Ausnahmeweg entscheiden, bevor Komponenten migriert werden.
- **P1 — Risiko/Nachweis:** Theme-/Tokenparität und Guards; Dialog-/Fokusverträge; belastbare A11y- und Responsive-Prüfungen. Dies sind Prozessprioritäten, keine bestätigten WCAG-Verstöße.
- **P2 — gezielte Produktkorrekturen:** typografische/semantische Seitenabweichungen, Shared-Control-Pilot, Ladebooster-Schrift, Planerlabels und Motion. Keine gleichzeitige Änderung von Fachlogik oder Routing.
- **P3 — Hygiene:** Showroom, tote Tokens, veraltete Kommentare und fehlende Kleinprimitiven nach Stabilisierung des Vertrags.

### Pakete

#### DS-PR-01 — Regelvertrag (P0)
- **Scope/Dateien:** dieses Dokument; `AGENTS.md` erhält den Design-Verweis.
- **Abhängigkeiten:** keine. **Risiko:** konkurrierende Dokumente bleiben gleichrangig.
- **Prüfung/Abnahme:** W1–W11 entschieden; Skala, Tokenquelle, Ausnahmen und WCAG-Aussagen benannt.
- **Nicht-Ziele:** keine CSS-/Komponentenänderung, keine Screenshots, kein Seitenumbau.

#### DS-PR-02 — Tokenparität und Guards (P1)
- **Scope/Dateien:** `app/globals.css`, `app/dark-engineering.css`, `tailwind.config.ts`, `lib/designTokens.test.ts`.
- **Abhängigkeiten:** DS-PR-01. **Risiko:** Kaskade und dunkle Kontrastwerte.
- **Prüfung/Abnahme:** beide Themes, Rollenparität, Kontrast, Radius und globale Z-Ebenen durch Tests/Guards absichern.
- **Nicht-Ziele:** keine Massenmigration von Komponenten; tote Token nicht beiläufig löschen.

#### DS-PR-03 — A11y-/Responsive-Testabdeckung (P1)
- **Scope/Dateien:** `tests/e2e/a11y.spec.ts`, Planer-Canvas-A11y, Responsive-/Geometrietests, `playwright.config.ts`, `.github/workflows/quality.yml`.
- **Abhängigkeiten:** unabhängig; kann Folgefixes auslösen. **Risiko:** Laufzeit, Flakiness, vorhandene Befunde.
- **Prüfung/Abnahme:** WCAG-2.2-Regelset und getestete Routen/Viewports im CI-Bericht nennen; 390-/1024-px-Szenarien gezielt ergänzen.
- **Nicht-Ziele:** keine Vollmatrix aller Routen/States; keine Massenproduktion von Screenshots; kein Ersatz für manuelle Assistenztechnik-Prüfung.

#### DS-PR-04 — Fokus, Skip-Link und Overlay-Semantik (P1)
- **Scope/Dateien:** `app/layout.tsx`, `components/brand/SiteHeader.tsx`, `components/ui/AccessibleDialog.tsx`, `VerificationSeal.tsx`, `WarningCenter.tsx` und gezielte Tests.
- **Abhängigkeiten:** DS-PR-01; DS-PR-03 liefert Abdeckung. **Risiko:** Fokusregressionen in Planer-Overlays.
- **Prüfung/Abnahme:** Tastaturtests für Skip-Link, Start-/Rückfokus, Escape und Modalität.
- **Nicht-Ziele:** nicht jedes Overlay zwangsweise in `AccessibleDialog` überführen; kein Redesign.

#### DS-PR-05 — Button-/Field-Pilot (P2)
- **Scope/Dateien:** `components/ui/button.tsx`, `input.tsx`, `label.tsx`, `select.tsx`, `ValidatingInput.tsx`, `DecimalInput.tsx` und ein abgegrenzter Inspector-Pfad samt Tests.
- **Abhängigkeiten:** DS-PR-01/02. **Risiko:** Validierungs-, Dezimal- und Touchverhalten.
- **Prüfung/Abnahme:** Labels, Fehlerbeziehungen, Fokus und Dezimalformat abdecken; kopierte Muster dürfen nur sinken.
- **Nicht-Ziele:** keine globale Umstellung aller Rohbuttons oder Tool-Layouts.

#### DS-PR-06 — Redaktionelle Hierarchie (P2)
- **Scope/Dateien:** betroffene Guide-/Rechtsseiten, insbesondere Ausbauguide, Ausbau-Fahrplan, Impressum und Datenschutz; Start-/Guide-Kicker nur dort, wo V1 vorliegt.
- **Abhängigkeiten:** DS-PR-01. **Risiko:** Umbrüche und Überschriftengrößen.
- **Prüfung/Abnahme:** H1/H2/H3-Hierarchie, 12-px-Floor und Kicker-Rolle; nur betroffene vorhandene Baselines gezielt verwenden.
- **Nicht-Ziele:** `PageShell`, `SeoPage` oder `SiteSection` ersetzen; Inhalte oder Routing neu strukturieren.

#### DS-PR-07 — Tool-Kopfvertrag (P2, separat mergebar)
- **Scope/Dateien:** `app/tools/dach/page.tsx`, `app/tools/heizung/page.tsx`; gemeinsame Semantik/Slots, unterschiedliche Anordnung weiterhin zulässig.
- **Abhängigkeiten:** DS-PR-01. **Risiko:** Aktionen oder Sticky-Navigation werden verdrängt.
- **Prüfung/Abnahme:** Fokus, Tastatur und Erreichbarkeit bei schmalem Desktop/Tablet prüfen.
- **Nicht-Ziele:** identische Werkzeugseiten oder neue globale Shell.

#### DS-PR-08 — Fachspezifische Korrekturen (P2; jeweils eigene kleine PR)
- **Ladebooster:** `app/ladebooster-vergleich.css` und `LadeboosterVergleich`-Komponente; Schriftstufen normalisieren, `--lb-*`-Aliasprinzip erhalten.
- **Planer:** `VerificationSeal.tsx`, `WarningCenter.tsx`, `InverterNode.tsx`; Text-Floor und Statusform erst nach AP-6-Entscheidung. Keine Änderung der Prüf-/Verifikationslogik.
- **Motion:** `RoadTripAnimation.tsx`; Scroll-Scrubbing entfernen oder auf einmaligen Auftritt begrenzen; Reduced Motion gezielt testen.

#### DS-PR-09 — Dead-Code-/Showroom-Hygiene (P3)
- **Scope/Dateien:** `lib/design-system/*`, `components/design-system/*`, `app/design-system/page.tsx`, zugehörige Dokumente/`knip.ts`; `min-h-screen`-Altstellen einzeln bewerten.
- **Abhängigkeiten:** DS-PR-01 und Referenzprüfung. **Risiko:** eine externe/noch benötigte Quelle versehentlich entfernen.
- **Prüfung/Abnahme:** Import- und Referenzsuche; totes System entfernt oder mit echtem Konsumenten reaktiviert; unbelegte Konformitätsaussage nicht als Produktversprechen stehen lassen.
- **Nicht-Ziele:** kein neues Style-Dictionary ohne konkreten Konsumenten.

## 9. Offene Entscheidungen

Die empfohlenen Defaults dieses Dokuments sind: 12-px-Textboden, 26 px ausschließlich als mobile H1, ein dunkler Oxid-Akzent, 4-px-Standardradius und Overlay-Schatten nur für schwebende Flächen.

Vor Produktänderungen bleiben zu entscheiden:

1. **B28:** Soll der Überlastungshinweis als getönte Fläche bleiben oder in eine Kontur-/Statusform wechseln? AP-6-Entscheidung erforderlich.
2. **Werkzeugköpfe:** Gemeinsame Komponente mit Varianten oder getrennte Implementierungen mit gemeinsamem Semantikvertrag?
3. **`lib/design-system/*`:** Entfernen oder zu einer echten Pipeline mit Konsumenten machen? Empfehlung: keine weitere Nutzung; Löschung erst nach Referenzprüfung.
4. **Mobile Planner-Parität:** Welche Aufgaben fehlen tatsächlich auf dem Smartphone, und welcher Fortsetzungsweg wird Nutzenden angeboten?
5. **CI:** Wann darf der visuelle Job, der derzeit laut Checkout nicht blockierend ist, nach stabiler Baseline verbindlich werden?

## 10. Beweisgrenzen

- Keine aktuellen Tests, Builds, Browser-/axe-Läufe, Screenreader- oder Gerätemessungen wurden ausgeführt.
- Historische M12-/AP-2-/AP-3-Befunde und Screenshots sind keine aktuellen Pass-/Fail-Nachweise.
- Die allgemeinen axe-Stichproben und der separate Canvas-Scan belegen keine globale WCAG-2.2-AA-Konformität.
- 390-/1024-px-Abdeckungslücken belegen keine aktuellen Darstellungsfehler bei diesen Breiten.
- Die Dokumente in den referenzierten PRs sind Auditquellen, nicht bereits gemergte DS-1.0-Entscheidungen.
