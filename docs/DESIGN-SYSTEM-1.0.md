# Camp Design System 1.0 — Entscheidungsgrundlage

- **Designrichtung:** Industrial Premium — verbindliche Auftraggeberpräferenz
- **Qualitative Ziele:** hochwertig, modern, technisch, reduziert und professionell
- **Visuelle Ausprägung:** noch nicht ausgewählt oder freigegeben
- **Stand:** 14.12.2026
- **Status:** Dokumentations- und Governance-Grundlage; konkrete visuelle Tokens und produktive Gestaltungsänderungen sind nicht freigegeben.
- **Umfang:** gemeinsame Foundations und Interaktionsverträge; redaktionelle, rechnerische und CAD-/Planer-Seitenfamilien dürfen unterschiedliche, auf ihre Aufgaben zugeschnittene Layouts behalten.

> **Wichtig:** Industrial Premium ist keine Festlegung auf eine vollständig dunkle Oberfläche. Dunkler Application Chrome mit hellen Arbeitsflächen ist eine mögliche, aber noch nicht ausgewählte Richtung. Ziel ist ein hochwertiges, eigenständiges Camp-Produkt — kein generisches SaaS- oder KI-Dashboard.

Die frühere Bezeichnung **Modern Classic Engineering** wird nicht als zusätzliche oder stillschweigend fortgeltende Designrichtung behandelt; sie ist durch die aktuelle Präferenz Industrial Premium ersetzt. Frühere Audit- und Dokumenttexte bleiben historische Evidenz, keine visuelle Freigabe.

Diese Grundlage führt die drei Design-Audits zusammen: [Audit 01 — visuelle Konsistenz](https://github.com/CAZE7/Camp/pull/639), [Audit 02 — Design-System-Grundlagen und Frontend-Architektur](https://github.com/CAZE7/Camp/pull/638) und [Audit 03 — UX, Accessibility und Responsive-Qualität](https://github.com/CAZE7/Camp/pull/637). Die Audits sind statische Bestandsaufnahmen, keine aktuelle Abnahme.

## 1. Executive Summary

Camp braucht keinen Austausch seiner Seitenarchitektur und kein Big-Bang-Redesign. `PageShell`, `SeoPage`, `SiteSection` und die separate Planer-/CAD-Shell lösen unterschiedliche Aufgaben und sollen als bestehende Architektur erhalten bleiben.

Die verbindliche Auftraggeberpräferenz ist **Industrial Premium**: hochwertig, modern, technisch, reduziert und professionell. Das beschreibt die angestrebte Produktqualität, noch keine fertige visuelle Sprache. Insbesondere sind weder ein dunkles Gesamtprodukt noch eine bestimmte Kombination aus dunklem Chrome und hellen Arbeitsflächen beschlossen.

Der Handlungsbedarf liegt in vier Bereichen:

1. **Regelklarheit:** Dokumente widersprechen sich bei Typografie, Farben, Flächen, Radien, Abständen, Schatten, Z-Ebenen und Tokenquelle. Diese Konflikte sind sichtbar, aber in dieser Grundlage nicht visuell entschieden.
2. **Visuelle Freigabe:** Drei Ausprägungen innerhalb von Industrial Premium müssen anhand derselben repräsentativen Camp-Seiten und vergleichbarer Browser-Zustände erprobt werden, bevor visuelle Tokens verbindlich werden.
3. **Gemeinsame Verträge:** Farben, Fokus, Formulare und Dialoge sind teils doppelt implementiert oder nur teilweise durch Guards abgesichert. Technische Konsolidierung darf nicht als Vorwand für eine ungeprüfte visuelle Migration dienen.
4. **Nachweis:** Vorhandene Tests sind gezielt und wertvoll, belegen aber keine vollständige Routen-/Zustandsabdeckung und wurden in den Audits nicht ausgeführt. Daraus folgt ausdrücklich **keine Aussage, Camp sei WCAG-konform**.

Gemeinsame Interaktions- und Qualitätsanforderungen sind möglich, ohne Layouts oder Komponentenvarianten von Redaktion, Rechnern/Werkzeugen und CAD/Planer gleichzuschalten. Das visuelle Ergebnis soll Camp als eigenständiges Produkt erkennbar machen und sich an realen Aufgaben orientieren — nicht an einem generischen SaaS- oder KI-Dashboard-Muster.

**In dieser Grundlage werden keine konkreten Farben, Typografiewerte, Radien, Abstände, Schatten oder Komponentenvarianten verbindlich festgelegt.** Eine solche Festlegung setzt die dokumentierte visuelle Freigabe voraus.

## 2. Evidenz und Prüfgrenzen

### 2.1 Quellenstatus

| Quelle  | Gegenstand                                                                 | Grenze                                                                                                                                 |
| ------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| PR #639 | Seiteninventar, visuelle Konsistenz, V1–V13                                | Keine neuen Screenshots; Headless-Render scheiterte laut Audit an ANGLE/Vulkan. Vorhandene Baselines wurden nicht visuell ausgewertet. |
| PR #638 | Tokens, Komponenten, technische Inkonsistenzen, Zielarchitektur und Guards | Statische Analyse; Tests und Builds nicht ausgeführt.                                                                                  |
| PR #637 | UX, Accessibility, Responsive und Testabdeckung                            | Keine Browser-, axe-, Screenreader- oder Buildläufe; historische Nachweise sind nicht aktuelle Ergebnisse.                             |

Die PRs sind als Quellen offen und nicht Teil des damaligen Checkouts. PR #637 bezieht sich auf `dd89e18`; PR #638/#639 basieren auf `ebeb704`, während ihre Dokumente teils `dd89e18` als Stand nennen. Der Vergleich von `dd89e18` zu `ebeb704` zeigt als Produktcode-Unterschied nur eine Auditdokumentdatei. Die Codebefunde sind daher nicht durch eine dazwischenliegende Produktänderung entwertet; die unterschiedlichen Stände bleiben trotzdem als Quellenhinweis dokumentiert.

### 2.2 Evidenzklassen

- **K — Quelltext-/Konfigurationsbefund:** statisch im Code, in Tests oder in CI-Definitionen erkennbar; kein Laufzeitnachweis.
- **H — Historischer Beleg:** ältere Messung, Screenshotdokumentation oder damaliger Fix; kein Beleg für den heutigen Zustand.
- **U — Nicht verifiziert:** Browserverhalten, reale Assistenztechnik, tatsächliche Lesbarkeit, aktuelle CI-Ergebnisse oder konkrete Darstellung wurden nicht neu geprüft.
- **D — Entscheidung:** fachliche bzw. gestalterische Festlegung ist noch offen.

Ein deklarierter Test zählt als im Repository vorhandene Abdeckung, nicht als in dieser Prüfung erfolgreich ausgeführter Test.

## 3. Zusammengeführtes Befundregister

Die IDs in der ersten Spalte sind die kanonischen Cross-Audit-IDs. Originalreferenzen aus den Audits bleiben in der zweiten Spalte erhalten.

| ID                                                 | Befund und Originalbelege                                                                                                                                                                                                                                                                                                                                                                 | Evidenz / Folgerung                                                                                                                                                                 |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **DS-01 — Tokenquellen**                           | Audit 02 zählt 169 `:root`- und 87 `.dark`-Deklarationen in `globals.css`, 129/71 in `dark-engineering.css`, 55 RGB-Zwillinge, 48 ungenutzte globale Tokens und keine Importe aus `lib/design-system/*`. `--lb-*` ist eine funktionierende lokale Alias-Schicht. A02 §§1.1–1.4, §3 #8/#11/#14, D9, W8–W10.                                                                                | **K.** Eine gemeinsame Quelle für UI-Rollen fehlt; tote Dateien nicht ungeprüft als aktive Quelle behandeln.                                                                        |
| **DS-02 — Themes und Farbbedeutung**               | Im dunklen Theme weichen `--oxide` und `--de-accent` voneinander ab. `--wire-*`/`--de-wire-*` sind doppelt definiert; `--copper`/`--oak` bezeichnen Oxid. Die Audits nennen außerdem Farbwertkollisionen zwischen Status- und Leiterrollen. A02 §1.3, §3 #1/#8, W5; V13; AP-2.                                                                                                            | **K/H/U.** Eine zweite dunkle Akzentfarbe ist Codebefund; die dokumentierten Status-/Leiterkollisionen sind als latentes Risiko zu behandeln, nicht als aktuell gerenderter Defekt. |
| **DS-03 — Typografie und Hierarchie**              | Dokumentation widerspricht sich bei 11/12 px, 24/26 px, fluiden Stufen und Mono. Codebefunde: H2/H3 auf der Ausbauguide übertreffen mobil die H1; H3 als Kicker im Ausbau-Fahrplan; 14-px-H2 auf Rechtsseiten; Ladebooster-Schrift bis etwa 9,3 px; 10-px-Text in `VerificationSeal`, 11-px-Text in `WarningCenter`. V2–V5, V8–V9; A02 §3 #4/#5; W1–W4.                                   | **K/U.** Codewerte sind statisch bestätigt; tatsächliche Lesbarkeit und Kontrast je Theme/Viewport sind nicht neu gemessen.                                                         |
| **DS-04 — Kicker und Tool-Köpfe**                  | Dekorative `//`-Kicker, Kicker als Formular-/Kartenlabel und zwei unterschiedliche Kopfaufbauten innerhalb `PageShell variant="tool"`. V1, V6–V7.                                                                                                                                                                                                                                         | **K.** Konsistenzkorrektur; kein Nachweis für den Austausch der Tool-Shell.                                                                                                         |
| **DS-05 — Flächen, Radien, Schatten und Ebenen**   | Unregistrierte 6-/8-/12-px-Radien, mehrere Schattenrezepte neben `--cad-shadow-overlay` und ein zweites Z-System. Statischer CTA-Schatten ist anders zu bewerten als schwebende Tool-Overlays. Runde Marker können fachlich sinnvoll sein. V10, V12; A02 §3 #3/#6/#7; W6–W7.                                                                                                              | **K.** Nicht jede lokale Ausnahme ist ein Defekt; fehlendes Ausnahme- und Guardregister ist das gemeinsame Problem.                                                                 |
| **DS-06 — Doppelte Komponentenverträge**           | Audit 02 zählt `ui/button` in 13 produktiven Dateien gegenüber rohen Buttons in 43 Dateien; ein wiederkehrendes Inspector-Muster 35-mal. Daneben mehrere Input-/Number-Pfade, drei Checkbox-Eigenbauten, zwei Planer-Tab-Implementierungen und fünf UI-Komponenten ohne Test (`input`, `label`, `select`, `switch`, `Skeleton`). A02 §§2–4, D1–D8, §3 #13.                                | **K.** Konsolidierung schrittweise über Piloten; die Zählung ist kein Auftrag zur Komplettmigration.                                                                                |
| **DS-07 — Fokus, Dialoge und Site-Navigation**     | Vier Fokusrezepte und sechs eigene `role="dialog"`-Implementierungen. `VerificationSeal` setzt `aria-modal="true"`; statisch erkennbar sind Escape-Behandlung, aber kein Fokusfang bzw. keine explizite Fokuswiederherstellung. `WarningCenter` hat ein anderes Bedienmuster. Skip-Link ist vorhanden, seine tatsächliche Fokusübergabe nicht browsergeprüft. A02 §3 #2, D2/D4; UX §§3–5. | **K/U.** Interaktionsvertrag und Laufzeittest erforderlich; daraus allein folgt kein bestätigter WCAG-Verstoß.                                                                      |
| **DS-08 — Responsive und Breakpoints**             | Audit 02 zählt 43 Media-Query-Parameter in 90 Einsätzen; die Planer-Phone-Query ist zentralisiert. Standardprojekte decken 375/768/1440 px und Touch ab, aber nicht gleichwertig 390/1024 px. M12 dokumentiert frühere, behobene Überläufe. A02 §1.3/#10, D10; UX §§2/6.                                                                                                                  | **K/H/U.** Abdeckungslücke bestätigt; heutiges Abschneiden bei 390/1024 px nicht nachgewiesen.                                                                                      |
| **DS-09 — Motion**                                 | Scroll-getriebene GSAP-/ScrollTrigger-Animation in der Ausbauguide trotz Anti-Referenz; Reduced-Motion-Pfad ist im Code vorgesehen, aber nicht ausgeführt. V11; A02 §1.3, W2.                                                                                                                                                                                                             | **K/U.** Regelkonflikt im Quelltext; tatsächliche Laufzeitwirkung nicht verifiziert.                                                                                                |
| **DS-10 — Bewährte Seitenarchitektur**             | `PageShell` kapselt Artikel-, Tool- und App-Shells; Audit 02 zählt sie bei 24 von 28 `page.tsx`-Dateien. `SeoPage` standardisiert 13 Inhaltsseiten; `SiteSection` bündelt Abschnittssemantik. A01 §§1/4; A02 §§2.1/3 #12; UX §§1/5.                                                                                                                                                       | **K.** Positiver Befund: erhalten und als Migrationsziel schützen. Zwei Legacy-Routen und der Showroom mit `min-h-screen` sind lokale Ausnahmen, kein Beleg für einen Ersatz.       |
| **DS-11 — Status und Fachsemantik**                | Der gefüllte Überlastungshinweis in `components/nodes/InverterNode.tsx` ist im aktuellen Checkout statisch bestätigt; ältere Dokumentation verweist die Produktentscheidung an AP-6. A02 §§1.3/6A7; B28/AP-3; A01 positives Planerbeispiel.                                                                                                                                               | **K/H/D.** Vor einer CSS-Konsolidierung Produktsemantik entscheiden; Warnhinweis nicht beiläufig entfernen.                                                                         |
| **DS-12 — Accessibility-Nachweis**                 | Das allgemeine axe-Testarray umfasst zehn URL-Stichproben und WCAG-Regeln bis 2.1; `wcag22aa` ist im separaten Planer-Canvas-Scan enthalten. Screenreader, Zoom/Reflow und alle Route-/Zustandskombinationen sind nicht umfassend belegt. UX §§3–8.                                                                                                                                       | **K/U.** Prozess- und Nachweislücke, keine Aussage über globale Konformität.                                                                                                        |
| **DS-13 — Dokumentation und Showroom**             | Elf Dokumentationswidersprüche W1–W11. `/design-system` enthält laut Audit 01 11-px-Beispiele und eine „WCAG AAA“-Aussage ohne hier vorliegenden Nachweis. A02 §5, D11; A01 §7.                                                                                                                                                                                                           | **K.** Regelquelle klären; keine Konformitätsaussage ohne dokumentierten Scope und Nachweis.                                                                                        |
| **DS-14 — Historische und uneinheitliche Evidenz** | „25 Inventarrouten“, „28 `page.tsx`-Dateien“ und „10 axe-URLs“ sind verschiedene Nenner. AP-2/AP-3/M12 und frühere Testzahlen sind historische Belege. Kein Audit hat Tests/Builds ausgeführt oder aktuelle Screenshots/Assistenztechnik bewertet.                                                                                                                                        | **H/U.** Historie nicht als aktuelle Regression oder aktuelle Pass-Quote ausgeben.                                                                                                  |

## 4. Visuelle Konflikte — Status: nicht freigegeben

Die folgenden Punkte fassen widersprüchliche oder ungeklärte Quellen zusammen. Genannte Zahlen und Token-Namen sind Bestandsbefunde aus Code oder Dokumenten, keine Empfehlungen und keine verbindlichen Zielwerte.

| Bereich                                | Befund                                                                                                                                                                                        | Status dieser Grundlage                                                                                                                                            |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Typografie                             | Dokumente widersprechen sich unter anderem bei Schriftboden, Überschriftenstufen, fluiden Größen und Mono-Einsatz.                                                                            | Keine Schriftfamilie, Skala, Mindestgröße oder Gewichtung ausgewählt. Bewertung erst anhand vergleichbarer Prototypen.                                             |
| Farbe und Theme                        | `--oxide` und `--de-accent` weichen im dunklen Theme ab; `--wire-*`/`--de-wire-*` sind doppelt definiert. Auditquellen nennen außerdem Farbwertkollisionen zwischen Status- und Leiterrollen. | Keine Palette, Akzentfarbe oder Light-/Dark-Verteilung freigegeben. Dunkler Application Chrome mit hellen Arbeitsflächen ist nur eine zu prüfende Möglichkeit.     |
| Flächen, Radien, Abstände und Schatten | Dokumente nennen mehrere, teils widersprüchliche Radien, Raster, Schattenrezepte und Tiefenmodelle.                                                                                           | Keine visuellen Skalen oder Oberflächenbehandlung verbindlich. CAD-Geometrie, redaktionelle Leseflächen und Tools müssen in ihren realen Aufgaben bewertet werden. |
| Ebenen und Interaktionszustände        | Es bestehen mehrere Z-Systeme sowie unterschiedliche Fokus-, Dialog-, Formular- und Tool-Kopfbehandlungen.                                                                                    | Keine visuellen Komponentenvarianten oder globale Ebenenskala freigegeben. Semantik, Tastaturbedienung und Zugänglichkeit bleiben unabhängig davon zu prüfen.      |
| Tokenquelle                            | `globals.css`, `dark-engineering.css`, die Architektur-Dokumente und `lib/design-system/*` enthalten widersprüchliche Aussagen zur Zuständigkeit bzw. Quelle der Wahrheit.                    | Architekturkonflikt offen; keine Quelle wird durch diese Dokumentation einseitig als SSOT festgelegt. Vor DS-PR-02 gesondert analysieren.                          |
| Seitenfamilien                         | Redaktion, Rechner/Werkzeuge und CAD/Planer haben unterschiedliche Aufgaben, Shells und Zustände.                                                                                             | Unterschiedliche Layouts bleiben zulässig. Eine gemeinsame visuelle Freigabe darf keine identischen Seitenlayouts erzwingen.                                       |
| Statusgestaltung                       | Der gefüllte Überlastungshinweis in `InverterNode` ist im aktuellen Checkout statisch bestätigt; ältere Dokumentation verweist die Produktentscheidung an AP-6.                               | Statusform und visuelle Behandlung sind nicht freigegeben. Produktsemantik vor einer Änderung separat entscheiden.                                                 |

## 5. Leitplanken für Industrial Premium

Die verbindliche Präferenz beschreibt eine Qualitätsrichtung, keine visuelle Rezeptur:

- **Hochwertig und professionell:** konsistente Ausführung, nachvollziehbare Hierarchie und sorgfältig ausgearbeitete Zustände sollen Vertrauen in Camp und seine fachlichen Werkzeuge unterstützen.
- **Modern, technisch und reduziert:** visuelle Mittel sollen realen Produktaufgaben dienen. Technische Eigenständigkeit ist erwünscht, dekorative Komplexität ohne Nutzwert nicht.
- **Eigenständig für Camp:** keine ungeprüfte Übernahme generischer SaaS-/KI-Dashboard-Muster. Kartenraster, Kennzahlen-Chrome, Navigation und andere Muster sind nur sinnvoll, wenn sie zu Camp und der jeweiligen Aufgabe passen.
- **Keine Gleichsetzung mit „dunkel“:** Light, Dark oder eine Kombination davon sind erst in den späteren Ausprägungen zu vergleichen. Dunkler Application Chrome und helle Arbeitsflächen sind eine Option, kein Beschluss.
- **Layouts nach Aufgabe:** CAD/Planer, Rechner/Werkzeuge und redaktionelle Seiten dürfen unterschiedliche Layouts und Interaktionsmodelle behalten. Gemeinsame Grundlagen bedeuten nicht identische Shells oder Komponentenvarianten.
- **Zugänglichkeit und Funktion:** Status dürfen nicht nur durch Farbe vermittelt werden; Fokus, Tastatur, verständliche Fehlerbeziehungen, Motion-Präferenzen und Kontrast sind in den tatsächlichen Zuständen zu prüfen. Das ist kein Nachweis globaler WCAG-Konformität.

Diese Leitplanken geben keine konkreten Farbwerte, Typografiewerte, Radien, Abstände, Schatten, Flächenbehandlungen oder Komponentenvarianten vor. Solche Festlegungen werden erst nach dem visuellen Vergleich und der ausdrücklichen Freigabe dokumentiert.

## 6. Vorhandene Sonderfälle und Prüfbedarf

Die folgende Tabelle dokumentiert bestehende Befunde und nötige Prüfungen. Sie genehmigt keine konkrete visuelle Behandlung und begründet keine dauerhafte Ausnahme von einer später freigegebenen Grundlage.

| Bereich                              | Bestandsbefund / Prüfbedarf                                                                                | Behandlung nach Freigabe                                                                                                                        |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| CAD-/Planer-Shell                    | Zeichenfläche, Node-/Port-Geometrie, Planer-Interaktionen und Phone-Shell sind fachlich spezialisiert.     | Als eigene Aufgabenfamilie prototypisieren; keine Website-Chrome- oder Layoutgleichheit voraussetzen.                                           |
| `PageShell`-Varianten                | Artikel, Tool und App haben unterschiedliche Aufgaben; Toolseiten dürfen unterschiedliche Abläufe zeigen.  | Semantik, Fokus und erreichbare Aktionen prüfen; visuelle Varianten nicht vorab vereinheitlichen.                                               |
| CAD-Geometrie und technische Glyphen | Ports, Marker und technische Symbole unterscheiden sich funktional von Text und üblichen Website-Controls. | In echten Planerzuständen beurteilen; Namen, Sichtbarkeit, Kontrast und Bedienbarkeit prüfen. Konkrete Größen oder Formen hier nicht festlegen. |
| `--lb-*`-Aliase                      | In `app/ladebooster-vergleich.css` existiert ein lokaler Alias-Namensraum.                                 | Als Bestandsbefund dokumentieren; seine Rolle im Tokenmodell erst nach Klärung der Tokenquelle festlegen.                                       |
| DiagnosticViewer-Farbpalette         | Erledigt: `DiagnosticViewer` (samt `WERFT_LEGACY_TOKEN_DEBT`-Eintrag) wurde entfernt.                      | Keine offene Altlast mehr; historische Fassung bei Bedarf im Git-Log.                                                                           |
| Lokale Stapelkontexte                | Einzelne lokale Ebenen sind nicht automatisch globale Designtokens.                                        | An den betreffenden Interaktionen prüfen und erst nach geklärter Tokenarchitektur in Guards einordnen.                                          |
| Dialoge und Overlays                 | Vorhandene modale und nichtmodale Muster unterscheiden sich in Semantik und Verhalten.                     | Modalität, Fokus, Escape und Schließverhalten testen; visuelle Overlay-Varianten separat freigeben.                                             |
| B28-Überlastungshinweis              | Gefüllter Statushinweis; die Produktentscheidung ist offen.                                                | AP-6-Entscheidung vor einer Änderung; danach mit Text/Symbol und tatsächlichen Statuszuständen bewerten.                                        |

Bestehende Werte oder Screenshots sind keine implizite Freigabe. Nach der Auswahl einer Ausprägung werden notwendige Ausnahmen mit Begründung, Scope und Test dokumentiert; vorher bleibt ihre visuelle Bewertung offen.

## 7. Arbeitsmodell — Tokenarchitektur noch offen

Der aktuelle Code und die Dokumentation zeigen mehrere mögliche Zuständigkeiten, aber keine konfliktfreie, verbindlich beschlossene Quelle der Wahrheit:

| Gegenstand                                | Bestandsbefund                                                                                                                                                                                                     | Status                                                                                                                  |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Gemeinsame und CAD-spezifische CSS-Tokens | `app/globals.css` importiert `app/dark-engineering.css`; beide Dateien definieren aktive Theme-/Tokenrollen. Kommentare und Tests beschreiben unterschiedliche Grenzen zwischen gemeinsamen Rollen und CAD-Tokens. | Zuständigkeiten und Aliasvertrag vor DS-PR-02 gesondert klären. Keine Werte oder Definitionen in diesem PR verschieben. |
| SSOT-Dokumentation                        | `SYSTEM-ARCHITECTURE.md`, ADR 0005, AP-2 und weitere Design-System-Dokumente benennen unterschiedliche Quellen bzw. Migrationen.                                                                                   | Offener Architekturkonflikt; weder `globals.css` noch `dark-engineering.css` wird hier zur alleinigen Quelle erklärt.   |
| Tailwind-Abbildung                        | `tailwind.config.ts` enthält Abbildungen auf CSS-Variablen.                                                                                                                                                        | Bestehender Codebefund; keine neue Palette und kein Umbau in diesem PR.                                                 |
| `lib/design-system/*`                     | Token-API, JSON und Style-Dictionary-Konfiguration sind vorhanden; im vorigen Scan wurden keine Laufzeitimporte der Token-API und keine Style-Dictionary-Abhängigkeit gefunden.                                    | Nicht als aktive Laufzeitquelle voraussetzen; Reaktivierung oder Entfernung erfordert eine spätere Referenzprüfung.     |
| Produktlayouts                            | `PageShell`, `SeoPage`, `SiteSection` und die separate Planer-/CAD-Shell bedienen unterschiedliche Aufgaben.                                                                                                       | Bestehende Familien erhalten; nur gemeinsame, belegte Verträge schrittweise ändern.                                     |

Für die weitere Arbeit sind drei Dinge auseinanderzuhalten: (1) die freigegebene qualitative Designrichtung, (2) die noch offene visuelle Ausprägung samt Tokenwerten und (3) die technische SSOT-/Aliasarchitektur. Diese Dokumentation entscheidet nur Punkt 1 auf hoher Ebene und dokumentiert den Freigabeweg für Punkt 2. Punkt 3 bleibt offen. Es gibt in diesem PR weder eine Tokenmigration noch eine Umsetzung von DS-PR-02.

## 8. Verbindlicher visueller Freigabeprozess

Die Auftraggeberpräferenz Industrial Premium ist bestätigt. Eine konkrete visuelle Ausprägung, ein Tokenwert oder eine produktive Gestaltung ist damit **nicht** freigegeben. Vor solchen Festlegungen gilt der folgende Prozess:

1. **Bestandsaufnahme der vorhandenen Gestaltung.** Die spätere Arbeitsaufgabe aktualisiert das Inventar der repräsentativen Camp-Seiten, Seitenfamilien, Themes, Viewports, Interaktions- und Fehlerzustände. Historische Audits und Screenshots werden als historische Evidenz markiert und nicht mit einer aktuellen visuellen Abnahme verwechselt.
2. **Drei Ausprägungen innerhalb von Industrial Premium entwickeln.** Verglichen werden **Restrained Industrial**, **Engineering Workshop** und **Light Industrial**. Es sind Explorationsrichtungen, keine vorab festgelegten Paletten, Typografien, Oberflächen oder Komponentenrezepte.
3. **Prototypen anhand derselben repräsentativen Camp-Seiten erstellen.** Ein vorab eingefrorener Seitensatz deckt mindestens redaktionelle Inhalte, Rechner/Werkzeuge und CAD/Planer ab. Jede Ausprägung verwendet denselben Seitensatz, vergleichbare Inhalte und denselben fachlichen Kontext; die Layouts dürfen pro Seitenfamilie unterschiedlich bleiben.
4. **Vergleichbare Browser-Previews und echte UI-Zustände bereitstellen.** Varianten werden unter gleichen Browser-, Viewport- und Datenbedingungen gezeigt. Zu vergleichen sind nicht nur statische Einstiegsansichten, sondern für die jeweilige Seite passende echte Zustände, etwa Fokus/Tastatur, leere oder befüllte Eingaben, Validierung/Fehler, Ergebnisse und interaktive Planerzustände.
5. **Feedbackschleifen mit dem Auftraggeber durchführen.** Rückmeldungen, offene Punkte und Änderungen werden je Variante festgehalten. Die Prototypen werden überarbeitet und erneut verglichen, bis offene Einwände geklärt sind; es gibt keine stillschweigende Auswahl.
6. **Explizite visuelle Freigabe dokumentieren.** Der Auftraggeber bestätigt ausdrücklich die ausgewählte Ausprägung und ihren geprüften Umfang, schriftlich in der zugehörigen PR oder Entscheidungsdokumentation. Schweigen, ein bestehender Screenshot, ein technischer Merge oder die Bestätigung der allgemeinen Richtung zählen nicht als visuelle Freigabe.
7. **Erst danach visuelle Tokens verbindlich festlegen und produktiv migrieren.** Die freigegebenen Entscheidungen werden dokumentiert und in separaten Implementierungs-PRs umgesetzt. Tokenwerte, Komponentenvarianten, CSS und Seitenmigrationen dürfen der Freigabe nicht vorgreifen.

**Paketgrenze:** Prototypen, Browser-Previews und Feedbackrunden sind ein eigenes späteres Arbeitspaket. Sie gehören nicht in PR #641. PR #641 dokumentiert ausschließlich Richtung, offene Entscheidungen und den Prozess. Zum Zeitpunkt dieser Grundlage ist keine der drei Ausprägungen und kein konkreter visueller Wert freigegeben.

## 9. Prioritäten und unabhängige PR-Pakete

### Prioritäten

- **P0 — Governance:** Industrial Premium als qualitative Richtung festhalten, Konflikte offen benennen und den visuellen Freigabeprozess vereinbaren.
- **P1 — Visuelle Exploration:** drei Ausprägungen an denselben repräsentativen Seiten prototypisieren, vergleichen und ausdrücklich freigeben. Keine produktive Migration.
- **P2 — Tokenarchitektur und Guards:** bestehende SSOT-/Alias-Konflikte klären; Tokenparität und Guards ohne ungeprüfte visuelle Wertänderungen behandeln. Visuelle Änderungen bleiben an die Freigabe gebunden.
- **P3 — gezielte Produktkorrekturen und Hygiene:** erst nach Freigabe und jeweils über unabhängige, begrenzte PRs. Keine gleichzeitige Änderung von Fachlogik oder Routing.

### Pakete

#### DS-PR-01 — Dokumentations- und Governance-Grundlage (P0)

- **Scope/Dateien:** dieses Dokument; `AGENTS.md` erhält den Design-Verweis.
- **Abhängigkeiten:** keine. **Risiko:** die allgemeine Designrichtung mit einer konkreten visuellen Auswahl zu verwechseln.
- **Prüfung/Abnahme:** Industrial Premium ist als qualitative Präferenz dokumentiert; offene visuelle Entscheidungen sind ausdrücklich nicht freigegeben; der siebenstufige Prozess und die Grenzen des PR sind festgehalten.
- **Nicht-Ziele:** keine produktiven CSS-/Komponentenänderungen, keine Seitenmigration, keine Prototypen oder Browser-Previews und keine Umsetzung von DS-PR-02.

#### VIS-PR-01 — Industrial-Premium-Ausprägungen und visuelle Freigabe (eigenständiges späteres Paket)

- **Scope:** aktualisierte Bestandsaufnahme; die drei Ausprägungen; Prototypen auf demselben Seitensatz; vergleichbare Browser-Previews mit echten Zuständen; dokumentierte Auftraggeber-Feedbackschleifen und ausdrückliche Auswahl.
- **Abhängigkeiten:** DS-PR-01 und Beteiligung des Auftraggebers. **Risiko:** ein nicht vergleichbarer Seitensatz oder unterschiedliche UI-Zustände verzerren die Auswahl.
- **Prüfung/Abnahme:** alle drei Richtungen sind gleichwertig vergleichbar; Auswahl und geprüfter Umfang sind ausdrücklich schriftlich freigegeben. Ohne Freigabe keine verbindlichen visuellen Tokens oder produktive Migration.
- **Nicht-Ziele:** keine Produktionsmigration; keine Festlegung vor Feedback; kein unkontrolliertes Prototyping im PR #641.

#### DS-PR-02 — Tokenparität und Guards (P2; nicht Teil von PR #641)

- **Scope/Dateien:** `app/globals.css`, `app/dark-engineering.css`, `tailwind.config.ts`, `lib/designTokens.test.ts`.
- **Abhängigkeiten:** separate Klärung der Tokenquelle/Aliasrollen und visuelle Freigabe für jede Änderung an sichtbaren Tokenwerten. **Risiko:** Theme-Kaskade und dunkle Kontrastwerte.
- **Prüfung/Abnahme:** bestehende Tests bleiben erhalten; Vollständigkeit, erlaubte Aliasbeziehungen und Parität sind gezielt abgesichert; Light Workspace, Dark Engineering Canvas und Seitentypen regressieren nicht. Keine visuellen Werte ohne Freigabe ändern.
- **Nicht-Ziele:** keine Massenmigration von Komponenten, keine eigenmächtige Wahl einer SSOT, keine produktive Designänderung in diesem PR.

#### DS-PR-03 — A11y-/Responsive-Testabdeckung (P1)

- **Scope/Dateien:** `tests/e2e/a11y.spec.ts`, Planer-Canvas-A11y, Responsive-/Geometrietests, `playwright.config.ts`, `.github/workflows/quality.yml`.
- **Abhängigkeiten:** unabhängig für reine Testabdeckung; visuelle Korrekturen benötigen die Freigabe. **Risiko:** Laufzeit, Flakiness, vorhandene Befunde.
- **Prüfung/Abnahme:** WCAG-2.2-Regelset und getestete Routen/Viewports im CI-Bericht nennen; 390-/1024-px-Szenarien gezielt ergänzen.
- **Nicht-Ziele:** keine Vollmatrix aller Routen/States; keine Massenproduktion von Screenshots; kein Ersatz für manuelle Assistenztechnik-Prüfung.

#### DS-PR-04 — Fokus, Skip-Link und Overlay-Semantik (P1)

- **Scope/Dateien:** `app/layout.tsx`, `components/brand/SiteHeader.tsx`, `components/ui/AccessibleDialog.tsx`, `VerificationSeal.tsx`, `WarningCenter.tsx` und gezielte Tests.
- **Abhängigkeiten:** DS-PR-01; DS-PR-03 liefert Abdeckung. Visuelle Overlay-Änderungen erst nach visueller Freigabe. **Risiko:** Fokusregressionen in Planer-Overlays.
- **Prüfung/Abnahme:** Tastaturtests für Skip-Link, Start-/Rückfokus, Escape und Modalität.
- **Nicht-Ziele:** nicht jedes Overlay zwangsweise in `AccessibleDialog` überführen; kein Redesign in diesem Paket.

#### DS-PR-05 — Button-/Field-Pilot (P2)

- **Scope/Dateien:** `components/ui/button.tsx`, `input.tsx`, `label.tsx`, `select.tsx`, `ValidatingInput.tsx`, `DecimalInput.tsx` und ein abgegrenzter Inspector-Pfad samt Tests.
- **Abhängigkeiten:** DS-PR-02; visuelle Freigabe für Styling oder Varianten. **Risiko:** Validierungs-, Dezimal- und Touchverhalten.
- **Prüfung/Abnahme:** Labels, Fehlerbeziehungen, Fokus und Dezimalformat abdecken; kopierte Muster dürfen nur sinken.
- **Nicht-Ziele:** keine globale Umstellung aller Rohbuttons oder Tool-Layouts; keine ungeprüfte Komponentenvariante.

#### DS-PR-06 — Redaktionelle Hierarchie (P2)

- **Scope/Dateien:** betroffene Guide-/Rechtsseiten, insbesondere Ausbauguide, Ausbau-Fahrplan, Impressum und Datenschutz; Start-/Guide-Kicker nur dort, wo V1 vorliegt.
- **Abhängigkeiten:** DS-PR-01; konkrete Typografiewerte und visuelle Korrekturen erst nach Freigabe. **Risiko:** Umbrüche und Überschriftenhierarchie.
- **Prüfung/Abnahme:** Lesbarkeit und H1/H2/H3-Hierarchie mit der freigegebenen Ausprägung prüfen; nur betroffene vorhandene Baselines gezielt verwenden.
- **Nicht-Ziele:** `PageShell`, `SeoPage` oder `SiteSection` ersetzen; Inhalte oder Routing neu strukturieren.

#### DS-PR-07 — Tool-Kopfvertrag (P2, separat mergebar)

- **Scope/Dateien:** `app/tools/dach/page.tsx`, `app/tools/heizung/page.tsx`; gemeinsame Semantik/Slots, unterschiedliche Anordnung weiterhin zulässig.
- **Abhängigkeiten:** DS-PR-01; eine Komponentenvariante nicht vor Prototypvergleich festlegen. **Risiko:** Aktionen oder Sticky-Navigation werden verdrängt.
- **Prüfung/Abnahme:** Fokus, Tastatur und Erreichbarkeit bei schmalem Desktop/Tablet prüfen.
- **Nicht-Ziele:** identische Werkzeugseiten oder neue globale Shell.

#### DS-PR-08 — Fachspezifische Korrekturen (P2; jeweils eigene kleine PR)

- **Ladebooster:** `app/ladebooster-vergleich.css` und `LadeboosterVergleich`-Komponente; Lesbarkeit anhand der freigegebenen Ausprägung prüfen, `--lb-*`-Rolle erst nach Klärung der Tokenarchitektur festlegen.
- **Planer:** `VerificationSeal.tsx`, `WarningCenter.tsx`, `InverterNode.tsx`; Statussemantik vor visueller Änderung entscheiden. Keine Änderung der Prüf-/Verifikationslogik.
- **Motion:** `RoadTripAnimation.tsx`; Scroll-Scrubbing entfernen oder auf einmaligen Auftritt begrenzen; Reduced Motion gezielt testen.

#### DS-PR-09 — Dead-Code-/Showroom-Hygiene (P3)

- **Scope/Dateien:** `lib/design-system/*`, `components/design-system/*`, `app/design-system/page.tsx`, zugehörige Dokumente/`knip.ts`; `min-h-screen`-Altstellen einzeln bewerten.
- **Abhängigkeiten:** Referenzprüfung und geklärte Tokenarchitektur. **Risiko:** eine externe/noch benötigte Quelle versehentlich entfernen.
- **Prüfung/Abnahme:** Import- und Referenzsuche; tote Dateien entfernt oder mit echtem Konsumenten reaktiviert; unbelegte Konformitätsaussage nicht als Produktversprechen stehen lassen.
- **Nicht-Ziele:** kein neues Style-Dictionary ohne konkreten Konsumenten; keine Änderung visueller Werte.

## 10. Offene visuelle und architektonische Entscheidungen

**Freigegeben ist ausschließlich die qualitative Auftraggeberpräferenz Industrial Premium. Keine der folgenden visuellen Entscheidungen ist bislang ausdrücklich freigegeben:**

1. Welche der drei Ausprägungen — **Restrained Industrial**, **Engineering Workshop** oder **Light Industrial** — Camp am besten dient.
2. Ob und wie Light/Dark-Anteile kombiniert werden. Dunkler Application Chrome mit hellen Arbeitsflächen bleibt eine Option, nicht die Festlegung.
3. Farbpalette, Marken-/Akzentfarben, Statusfarben und Theme-Zuordnung.
4. Schriftfamilien, Typografiestufen, Größen, Gewichte, Zeilenlängen und Mono-Einsatz.
5. Radien, Abstände, Raster, Schatten, Oberflächen, Dichte und Ebenen.
6. Konkrete Komponentenvarianten, Navigations- oder Application-Chrome-Muster und deren Einsatz je Seitenfamilie.
7. Welche gemeinsamen visuellen Tokens tatsächlich produktweit gelten und welche fachbereichsspezifisch bleiben.

Zusätzlich offen und gesondert zu entscheiden:

8. **Token-SSOT/Aliasarchitektur:** widersprüchliche Aussagen zu `globals.css`, `dark-engineering.css`, `SYSTEM-ARCHITECTURE.md`, ADR 0005 und AP-2. Keine Auflösung durch diesen PR.
9. **B28:** Soll der Überlastungshinweis als getönte Fläche bleiben oder eine andere Statusform erhalten? AP-6-Produktentscheidung erforderlich.
10. **`lib/design-system/*`:** Entfernen oder zu einer echten Pipeline mit Konsumenten machen? Empfehlung: keine weitere Nutzung; Löschung erst nach Referenzprüfung.
11. **Mobile Planner-Parität:** Welche Aufgaben fehlen tatsächlich auf dem Smartphone, und welcher Fortsetzungsweg wird Nutzenden angeboten?
12. **CI:** Wann darf der visuelle Job, der derzeit laut Checkout nicht blockierend ist, nach stabiler Baseline verbindlich werden?

Die Bestätigung von Industrial Premium ist keine Bestätigung von „Modern Classic Engineering“, keiner konkreten der drei Ausprägungen und keinem Screenshot, Tokenwert oder Komponentenstil. Es liegt in dieser Grundlage **keine visuelle Freigabe** vor.

## 11. Beweisgrenzen

- Die drei referenzierten Audits sind statische bzw. historische Bestandsaufnahmen. Sie sind kein aktueller visueller Vergleich und keine Produktabnahme.
- Keine Prototypen der drei Ausprägungen, vergleichbaren Browser-Previews oder Feedbackrunden sind Bestandteil dieser Grundlage.
- Es wurde keine konkrete visuelle Ausprägung, kein Tokenwert und keine produktive Gestaltung durch den Auftraggeber freigegeben. Die qualitative Präferenz Industrial Premium ist die einzige bestätigte Designrichtung.
- Historische M12-/AP-2-/AP-3-Befunde und Screenshots sind keine aktuellen Pass-/Fail-Nachweise und keine visuelle Freigabe.
- Die allgemeinen axe-Stichproben und der separate Canvas-Scan belegen keine globale WCAG-2.2-AA-Konformität.
- 390-/1024-px-Abdeckungslücken belegen keine aktuellen Darstellungsfehler bei diesen Breiten.
- Die Dokumente in den referenzierten PRs sind Auditquellen, nicht bereits gemergte DS-1.0-Entscheidungen.
