# VIS-PR-01 · Industrial Premium — Vergleich A/B/C

**Stand:** 15.12.2026 · **Status:** Exploration, keine Auswahl und keine Produktfreigabe.

Die Studie verändert weder Produktgestaltung noch Produkt-Routing, Zustandsspeicher, Rechenregeln, elektrische Validierung oder Sicherheitslogik. Es gibt keine stillschweigende Favoritenwahl.

## Browser-Preview

- **Übersicht:** <https://3001-i9vfp7xgdgt73echg8ik8.e2b.app/visual-lab/>
- **Beispielrouten:** `/visual-lab/a/start/`, `/visual-lab/b/ratgeber/`, `/visual-lab/c/rechner/`, `/visual-lab/a/planer/`.

Die Preview bedient den gebauten statischen Export auf Port 3001 — dieselbe Produktions-CSP und dieselben ausgelieferten Assets, nicht den Next.js-Entwicklungsserver. Die A/B/C- und Seitennavigation bleibt innerhalb des Visual Labs. Alle Studienrouten tragen `noindex` und sind aus der Sitemap ausgeschlossen.

## Bestand und Leitplanken

- Die redaktionellen Camp-Seiten verwenden bereits `PageShell`, `SeoPage` und `SiteSection`; der 12V-Planer hat eine eigene Anwendungsshell. Die Studie hält diese Seitenfamilien aufgabenbedingt auseinander, statt sie in eine erzwungene Einheitsvorlage zu bringen.
- Inter, Outfit und IBM Plex Mono sind bereits im Repository vorhanden. Bestehende `globals.css`-/Dark-Engineering-Regeln und ältere Konzepte weichen bei Token-Zuständigkeit, Farbwerten, Schrift, Radien, Schatten, Ebenen und Zuständen voneinander ab. Deshalb wurden keine Produkt-Tokens und keine Produkt-Stylesheets geändert.
- Als historische, nicht freigegebene Evidenz wurden `docs/DESIGN-KONZEPT-2026-10.md`, `docs/DESIGN-KONZEPT-2026-11.md`, `docs/DARK-ENGINEERING-DESIGN-SYSTEM.md`, `docs/DESIGN-GUIDELINES-DOS-DONTS.md` sowie die historischen Screenshot-Baselines unter `tests/e2e/visual.spec.ts-snapshots/` betrachtet. Baselines sind Vergleichsmaterial, keine aktuelle Abnahme.
- Die UX-, Komponenten- und visuellen Audit-PRs #637, #638 und #639 waren bei der Bestandsaufnahme offen; ihre Aussagen wurden nicht als bereits gemergte Produktentscheidungen behandelt. `docs/DESIGN-SYSTEM-1.0.md` bleibt die maßgebliche qualitative Vorgabe: **Industrial Premium**, ohne festgelegte Palette, Schrift, Skala oder Layoutfreigabe.

## Drei eigenständige Richtungen

| Variante                      | Gestalterische Hypothese                                                                                             | Mögliche Stärken                                                                                                                                           | Abwägungen, keine Wertung                                                                                                                                             |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A · Restrained Industrial** | Warme, zurückhaltende Werkstatt-Editorialität; feine Linien, ruhiger Lesefluss und sparsame Ziegelsignal-Farbe.      | Ruhige Inhaltsaufnahme; redaktionelle Seiten wirken wenig app-lastig; klare, unaufgeregte Hierarchie.                                                      | Zustände und technische Dichte treten weniger laut hervor; subtile Trennungen müssen bei langen Tabellen und Werkzeugen ausreichend Orientierung geben.               |
| **B · Engineering Workshop**  | Dunkler Anwendungschrom, ausdrücklich markierte Arbeitsbereiche, Metadaten, Koordinaten und technische Statusfarben. | Starkes Werkzeuggefühl; Bauteil-, Ergebnis- und Inspector-Zustände sind sehr präsent; der Planer wirkt wie eine technische Arbeitsfläche.                  | Höhere visuelle Dichte und durchgehend dunkle Flächen können bei längerer redaktioneller Lektüre anstrengender wirken; weniger zurückhaltend als die anderen Ansätze. |
| **C · Light Industrial**      | Offene helle Flächen, mehr Luft, größere Display-Typografie und kühler Petrol-Akzent.                                | Leichter Einstieg und großzügige Leseflächen; Inhalte und Werkzeuge wirken zugänglich; die helle Arbeitsfläche bleibt von Dark Engineering unterscheidbar. | Mehr vertikaler Platzbedarf; weniger Information passt gleichzeitig in dichte Werkzeug- und Inspector-Bereiche.                                                       |

Alle drei Richtungen variieren Komposition, Informationsdichte, Navigationsgewicht und Zustandsdarstellung — nicht lediglich die Farbpalette. Keine Richtung wird empfohlen oder ausgewählt.

## Vergleichsseiten und Begründung

| Camp-Aufgabe          | Reale Referenz                      | Was damit verglichen wird                                                                                                                               |
| --------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Startseite**        | `/`                                 | Echte Camp-Einstiegsaufgabe mit Werkzeugen, redaktionellen Einstiegen und Referenzplan. Prüft Markenauftakt und Informationshierarchie.                 |
| **Ratgeber**          | `/camper-elektrik/spannungsabfall/` | Echte redaktionelle Seite mit Herleitung, Formel, Tabellen, Warnhinweis, Quellen/Modellgrenzen und FAQ. Prüft längere Lektüre und technische Erklärung. |
| **Rechner**           | `/rechner/spannungsabfall-12v/`     | Echte Rechneraufgabe mit passenden Feldern, Eingabehilfe, Ergebnis und Modellgrenzen. Prüft Eingabe-, Fehler-, Leer- und Ergebniszustände.              |
| **12V-Elektroplaner** | `/planer/`                          | Eigenständige App statt redaktioneller Seite. Die Studie zeigt deshalb einen isolierten, schematischen Read-only-Ansichtsprototyp.                      |

Alle Varianten verwenden dieselben Inhaltsquellen `lib/seo/content/spannungsabfall.ts` und `lib/seo/content/spannungsabfall-12v.ts`. Der Rechner verwendet die vorhandene Funktion `lib/cableSizing.ts`; sie wurde nicht geändert. Die Prototypwerte sind in A/B/C identisch, einschließlich 8 A · 4 m · 2,5 mm² (0,44 V / 3,68 %), ungültigem Eingang, Leerzustand und Modellhinweis.

## Planer: bewusst begrenzte Aussage

`app/visual-lab/planner-data.ts` projiziert lesend die eingefrorene `knownPlans/solar.json`-Vorlage in eine schematisch angeordnete Anzeige. Bauteil-/Leitungswahl, Inspector, Annahmenhinweis, leerer Plan und mobile Bereiche sind UI-Studienzustände.

Das ist **keine** Ausgabe des produktiven Planer-Routing-Engines: Die Positionen und Verbindungspfade sind für die Vorschau arrangiert. Der Prototyp verwendet weder Planer-Store noch Router oder Validator, berechnet keine elektrischen Grenzwerte und bietet kein Speichern. Leitungslängen werden als Annahmen markiert; eine Live- oder Sicherheitsprüfung findet nicht statt. Diese Einschränkung ist in der Oberfläche sichtbar.

## Screenshot-Evidenz

Es liegen **74 JPEGs** vor (insgesamt **10.843.059 Bytes / ca. 10,8 MB**): 48 Route-/Viewport-Aufnahmen, 2 Übersichtsaufnahmen, 21 zusätzliche Rechner-/Planerzustände und 3 vollständige Ratgeber-Aufnahmen. Die Aufnahmen wurden am 15.12.2026 mit Chromium 153 aus dem gebauten Export aktualisiert. Die 48 Vergleichspaare wurden bei identischen Viewports und Ausgangszuständen aufgenommen. Der vollständige Dateisatz samt Pixelmaßen und Prüfdaten steht in [`evidence/capture-matrix.json`](evidence/capture-matrix.json); der aktualisierte Manifest-SHA-256 ist `7c1699cd5f4c802c5c8eb8fcc6ecbe4e017c126d0dec384106507310f3c4dc39`.

### Erste Ansicht · 1440 × 900

| Seite      | A · Restrained                                 | B · Workshop                                   | C · Light                                      |
| ---------- | ---------------------------------------------- | ---------------------------------------------- | ---------------------------------------------- |
| Startseite | [Screenshot](evidence/a-start-1440x900.jpg)    | [Screenshot](evidence/b-start-1440x900.jpg)    | [Screenshot](evidence/c-start-1440x900.jpg)    |
| Ratgeber   | [Screenshot](evidence/a-ratgeber-1440x900.jpg) | [Screenshot](evidence/b-ratgeber-1440x900.jpg) | [Screenshot](evidence/c-ratgeber-1440x900.jpg) |
| Rechner    | [Screenshot](evidence/a-rechner-1440x900.jpg)  | [Screenshot](evidence/b-rechner-1440x900.jpg)  | [Screenshot](evidence/c-rechner-1440x900.jpg)  |
| Planer     | [Screenshot](evidence/a-planer-1440x900.jpg)   | [Screenshot](evidence/b-planer-1440x900.jpg)   | [Screenshot](evidence/c-planer-1440x900.jpg)   |

### Mobil · 390 × 844

| Seite      | A · Restrained                                | B · Workshop                                  | C · Light                                     |
| ---------- | --------------------------------------------- | --------------------------------------------- | --------------------------------------------- |
| Startseite | [Screenshot](evidence/a-start-390x844.jpg)    | [Screenshot](evidence/b-start-390x844.jpg)    | [Screenshot](evidence/c-start-390x844.jpg)    |
| Ratgeber   | [Screenshot](evidence/a-ratgeber-390x844.jpg) | [Screenshot](evidence/b-ratgeber-390x844.jpg) | [Screenshot](evidence/c-ratgeber-390x844.jpg) |
| Rechner    | [Screenshot](evidence/a-rechner-390x844.jpg)  | [Screenshot](evidence/b-rechner-390x844.jpg)  | [Screenshot](evidence/c-rechner-390x844.jpg)  |
| Planer     | [Screenshot](evidence/a-planer-390x844.jpg)   | [Screenshot](evidence/b-planer-390x844.jpg)   | [Screenshot](evidence/c-planer-390x844.jpg)   |

### Weitere Zustände und Breiten

- **1024 × 768** und **768 × 1024:** Für jede der zwölf Routen vorhanden, z. B. [`a-start-1024x768.jpg`](evidence/a-start-1024x768.jpg), [`b-ratgeber-768x1024.jpg`](evidence/b-ratgeber-768x1024.jpg) und [`c-planer-768x1024.jpg`](evidence/c-planer-768x1024.jpg). Alle übrigen Dateinamen stehen im Manifest.
- **Ratgeber vollständig:** [A](evidence/a-ratgeber-fullpage.jpg) · [B](evidence/b-ratgeber-fullpage.jpg) · [C](evidence/c-ratgeber-fullpage.jpg) — einschließlich Tabellen, Warnhinweis, Quellen und FAQ.
- **Rechnerzustände je Variante:** `*-rechner-invalid-1440x900.jpg`, `*-rechner-empty-1440x900.jpg` und `*-rechner-model-dialog-1440x900.jpg`.
- **Planerzustände je Variante:** `*-planer-solar-selected-1440x900.jpg`, `*-planer-warning-open-1440x900.jpg`, `*-planer-empty-1440x900.jpg` und `*-planer-mobile-checks-390x844.jpg`.
- Übersichtsansichten: [`overview-1440x900.jpg`](evidence/overview-1440x900.jpg) und [`overview-390x844.jpg`](evidence/overview-390x844.jpg).

## Korrektur- und Verifikationsrunde · 15.12.2026

### Ratgeber und Responsive-Layout

- In Variante B war das Desktop-Inhaltsverzeichnis in einer 55-px-Spalte auf eine schmale Leiste zusammengedrückt. Die TOC-Spalte nutzt jetzt 180–190 px; bei Tabletbreiten stehen TOC und Artikel in einem zweispaltigen Raster, die Randnotiz wird ausgeblendet. Auf Mobilgeräten ordnet sich das TOC vor dem Artikel in einem zweispaltigen Linkraster an.
- Der Bounding-Box-Test prüft in A/B/C bei **1440 × 900, 1024 × 768, 768 × 1024 und 390 × 844** die Ratgeber-Spalten, Textfragmente, TOC-Links, Überlappungen und die mobilen Lab-Beschriftungen. Er findet keine abgeschnittenen oder überlagerten Ratgeber-Texte.
- Ein zusätzlicher Test sichert den Planer-Kopf und den äußeren Rahmen bei Tablet/Mobil ab. Die schmale Werkzeugleiste ist dort absichtlich intern horizontal scrollbar; Dokument und Planer-Rahmen laufen nicht seitlich aus dem Viewport.

### Visuelle Prüfung und Kontrast

- Die Browsermatrix umfasst **12 Routen × 4 Viewports = 48 Kombinationen**. In keiner Kombination gibt es Dokument-Horizontaloverflow.
- Der Kontrasttest bewertet sichtbare Textknoten und Eingabe-Platzhalter nach WCAG-AA-Ratios (4,5:1 für normalen Text, 3:1 für großen Text). Nach den lokalen Anpassungen in `prototype.css` bestehen alle 48 Kombinationen ohne verbleibenden Kontrastbefund. Die Metadatenfarben, der CTA-Text in B, Warnfarben, C-Muted-Ton, deaktivierte Prototyp-Schaltfläche und Platzhalter wurden angepasst; globale/productive Tokens blieben unangetastet.
- Der ergänzende Clipping-Heuristiklauf markiert den absichtlich nur für Tastaturfokus sichtbaren `sr-only`-Skip-Link und Ellipsen in den schmalen Planer-Bauteilkarten. Letztere sind eine begrenzte Canvas-Darstellung; der jeweilige vollständige Bauteilname und die Werte bleiben im `aria-label` verfügbar. Das sind klassifizierte Darstellungsentscheidungen, keine abgeschnittenen Ratgeber-Inhalte. Der Zeichenflächen-Canvas bleibt intern scrollbar.

### Lighthouse-Regressionsprüfung

Die Referenzmessung vergleicht die statischen Exporte des Basis-Commits `d86125740ad8cf8b0542cbee56d14a3f64a2776b` und des aktuellen Arbeitsstands. `npm run perf:lighthouse` wurde lokal auf beiden Exporten mit Chromium 153 ausgeführt; sämtliche gesetzten Budgets bestanden. Die einzelnen Gate-Läufe ergaben:

| Route                           | Basis: Perf / LCP / CLS | Arbeitsstand: Perf / LCP / CLS | A11y / SEO        |
| ------------------------------- | ----------------------- | ------------------------------ | ----------------- |
| `/camper-elektrik/ladebooster/` | 99 / 1.516 ms / 0       | 99 / 1.517 ms / 0              | 100 / 100 (beide) |
| `/`                             | 100 / 1.210 ms / 0      | 99 / 1.213 ms / 0              | 100 / 100 (beide) |
| `/impressum/`                   | 100 / 1.060 ms / 0      | 99 / 1.066 ms / 0              | 100 / 100 (beide) |

Der finale Gate-Lauf auf dem frisch gebauten Arbeitsstand endete mit „Alle Budgets eingehalten“; Best Practices (Budget ≥95) bestanden ebenfalls. Ein früherer Lauf auf demselben Arbeitsstand ergab Perf **100 / 100 / 99** und LCP **1.511 / 1.211 / 1.062 ms** für die drei Routen; beide Läufe blieben grün. Eine frühere Dreifachmessung der Ladebooster-Seite ergab Performance 99 in allen sechs Basis-/PR-Läufen. TBT lag beim Basis-Export bei **93 / 94 / 106 ms**, beim PR-Export bei **80 / 91 / 86 ms**; LCP und Speed Index lagen je Lauf ungefähr bei **1.364–1.365 s** (Basis) beziehungsweise **1.513–1.517 s** (PR). Lighthouse meldete in beiden Ständen 25 Anfragen, darunter 10 JS- und 3 CSS-Anfragen, bei nahezu gleichem Transferumfang.

Der gesonderte Vergleich der exportierten Referenzen für `/camper-elektrik/ladebooster/` fand in beiden Ständen 12 eindeutige Asset-Verweise: 9 JS-Dateien mit insgesamt 623.017 Bytes (gzip **193.352 Bytes Basis / 193.351 Bytes PR**) und 3 CSS-Dateien mit 229.642 Bytes (gzip **40.164 Bytes in beiden Ständen**). Das HTML umfasst jeweils 329.042 Bytes (gzip **66.118 / 66.120 Bytes**). Ein JS-Chunk hat einen anderen Hash, die aggregierten Größen sind praktisch unverändert.

Der GitHub-Lauf `49640003076` auf dem damaligen PR-Commit `a5bc4054e17fd8511e5e1570a002f106b9b4b343` bestand den Pixel-Schritt (**76 Tests**); ausschließlich **„Lighthouse-Budget (M11-5)“** schlug fehl. Die GitHub-API meldet den Schrittstatus, aber der Actions-Logabruf endete mit `EOF`; damit sind die konkrete URL und Budgetabweichung nicht verifizierbar. Die lokalen Basis- und Arbeitsstandsläufe reproduzierten keinen Verstoß. Der nächste CI-Lauf muss daher zeigen, ob es sich um Laufzeit-/Runner-Streuung handelt; **Budgets werden nicht gesenkt**.

## Isolation, Checks und Grenzen

- Prototypenselektoren liegen in `app/visual-lab/prototype.css` unter `.cp-*`; die Route hat ein eigenes Stylesheet-Layout. `app/globals.css`, Produktkomponenten/-routen und Domainlogik wurden nicht umgebaut. Das gemeinsame Next-Root-Layout stellt weiterhin globale Basisstile, Schriften und CSP bereit; die vollständige Entkopplung der Laufzeitumgebung war nicht Ziel dieser Studie.
- Die SEO-Inventur behandelt `/visual-lab/` und die zwölf Variantenrouten als interne technische Ansichten: `noindex`, nicht in der Sitemap, keine Canonical- oder Social-Preview-Tags. Der Export-Auditor zählt den Dokumenttitel jetzt nur noch im `<head>`; zugängliche SVG-`<title>`-Beschriftungen im Seiteninhalt sind keine zusätzlichen HTML-Seitentitel.
- Der Build-/Export-Audit ist grün: **60 geprüfte Seiten**, Robots-Export **298 Textdateien / 0 Regelverstöße**. `npm run build` schließt mit „Export-Prüfung grün“ ab.
- `npm run check` ist grün: ESLint, Prettier, beide Typechecks sowie **342 Testdateien / 4.543 Tests bestanden, 1 übersprungen**.
- Die gezielte Playwright-Suite `tests/e2e/visual-lab.spec.ts` ist grün (**8 Tests**) und deckt alle zwölf Routen an den vier vereinbarten Viewports, gleiche Inhalte pro Seitenfamilie, Ratgeber-Bausteine und Bounding-Boxen, WCAG-AA-Textkontrast, Rechnerzustände, Read-only-Planerinteraktionen, mobile Planerbereiche sowie Kopf-/Rahmen-Überläufe auf Tablet und Mobil ab.
- Die vollständige lokale E2E-Suite ist abgeschlossen: **964 Fälle, 634 bestanden, 330 übersprungen, 0 fehlgeschlagen** (37,4 Minuten).
- Die Playwright-CDN-Browserinstallation war im Sandbox-Netz nicht erreichbar. Für diese einmalige Browserprüfung wurde Chromium 153 temporär aus der npm-Registry bezogen; es wurde **keine** Projektabhängigkeit hinzugefügt.
- `npm ci` meldete bereits vorhandene npm-Audit-Befunde (9 moderat, 2 hoch, 1 kritisch); für VIS-PR-01 wurden keine Dependencies geändert und diese Befunde nicht untersucht.

## Feedback und offene Entscheidungen

Es ist **keine** Farbwelt, Schrift, Typografieskala, Shell, Seite oder Variante freigegeben. Du kannst pro Seite und Element Rückmeldung geben und kombinieren, zum Beispiel: „A-Navigation, B-Planer-Canvas, C-Rechner-Eingaben; Tabellenlayout aus A behalten.“ Auch ein gemischtes oder viertes Modell bleibt möglich. Erst nach ausdrücklicher Zustimmung wäre eine separate Produktmigration zu planen.
