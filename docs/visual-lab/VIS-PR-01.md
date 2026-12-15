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

Es liegen **74 JPEGs** vor (insgesamt rund 8,3 MB): 48 Route-/Viewport-Aufnahmen, 2 Übersichtsaufnahmen, 21 zusätzliche Rechner-/Planerzustände und 3 vollständige Ratgeber-Aufnahmen. Die 48 Vergleichspaare wurden bei identischen Viewports und Ausgangszuständen aufgenommen. Der vollständige Dateisatz samt Pixelmaßen und Prüfdaten steht in [`evidence/capture-matrix.json`](evidence/capture-matrix.json).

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

## Isolation, Checks und Grenzen

- Prototypenselektoren liegen in `app/visual-lab/prototype.css` unter `.cp-*`; die Route hat ein eigenes Stylesheet-Layout. `app/globals.css`, Produktkomponenten/-routen und Domainlogik wurden nicht umgebaut. Das gemeinsame Next-Root-Layout stellt weiterhin globale Basisstile, Schriften und CSP bereit; die vollständige Entkopplung der Laufzeitumgebung war nicht Ziel dieser Studie.
- Die SEO-Inventur behandelt `/visual-lab/` und die zwölf Variantenrouten als interne technische Ansichten: `noindex`, nicht in der Sitemap, keine Canonical- oder Social-Preview-Tags. Der Export-Auditor zählt den Dokumenttitel jetzt nur noch im `<head>`; zugängliche SVG-`<title>`-Beschriftungen im Seiteninhalt sind keine zusätzlichen HTML-Seitentitel.
- Der Build-/Export-Audit ist grün: **60 geprüfte Seiten**, Robots-Export **298 Textdateien / 0 Regelverstöße**. `npm run build` schließt mit „Export-Prüfung grün“ ab.
- `npm run check` ist grün: ESLint, Prettier, beide Typechecks sowie **342 Testdateien / 4.543 Tests bestanden, 1 übersprungen**.
- Die gezielte Playwright-Suite `tests/e2e/visual-lab.spec.ts` ist grün (**5 Tests**) und deckt alle zwölf Routen an den vier vereinbarten Viewports, gleiche Inhalte pro Seitenfamilie, Ratgeber-Bausteine, Rechnerzustände, Read-only-Planerinteraktionen und mobile Planerbereiche ab.
- Die Playwright-CDN-Browserinstallation war im Sandbox-Netz nicht erreichbar. Für diese einmalige Browserprüfung wurde Chromium 153 temporär aus der npm-Registry bezogen; es wurde **keine** Projektabhängigkeit hinzugefügt.
- `npm ci` meldete bereits vorhandene npm-Audit-Befunde (9 moderat, 2 hoch, 1 kritisch); für VIS-PR-01 wurden keine Dependencies geändert und diese Befunde nicht untersucht.

## Feedback und offene Entscheidungen

Es ist **keine** Farbwelt, Schrift, Typografieskala, Shell, Seite oder Variante freigegeben. Du kannst pro Seite und Element Rückmeldung geben und kombinieren, zum Beispiel: „A-Navigation, B-Planer-Canvas, C-Rechner-Eingaben; Tabellenlayout aus A behalten.“ Auch ein gemischtes oder viertes Modell bleibt möglich. Erst nach ausdrücklicher Zustimmung wäre eine separate Produktmigration zu planen.
