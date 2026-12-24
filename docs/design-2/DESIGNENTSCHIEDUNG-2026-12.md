# Designentscheidungsbericht · Design System 2.0 — „Werkbank"

**Phase 1: Designentscheidung und visuelle Freigabe**
Stand: 16.12.2026 · Zweig: `arena/a0fc32f1-camp` · Ausgangspunkt: Merge von PR #642 (Industrial Premium Design Lab), Werkstand `776611c7`

> **Status dieses Berichts: Vorschlag, nicht freigegeben.**
> Phase 1 endet mit diesem Dokument und dem Prototyp unter `/design-2/`. Es wurde **keine** Produktseite, **kein** Token, **keine** Route, **keine** Validierung und **keine** elektrische Rechnung verändert. Die Produktmigration ist Phase 2 und beginnt erst nach ausdrücklichem visuellem Okay.

---

## Kurzfassung

1. **Der Bestand ist diszipliniert, wo er Helfer benutzt** — und beliebig, wo er Klassen direkt setzt: 128 `text-[…]`-Nennungen (72 freie Größen, 56 Token-Referenzen im Markup), 51 Radien über 4 px, 11 Schattennennungen, 320 Tokens mit 114 ungenutzten und 22 wertgleichen Doubles in zwei Stylesheets.
2. **DS 2.0 „Werkbank" erfindet keine neue Palette:** fast alle Werte sind unveränderte Bestandswerte. Neu sind Rollen (Auswahl, Kante, Rinne) und eine Dunkelblatt-Rampe — nicht die Farben.
3. **Struktur kommt aus Linie, Nummer, Fluchtlinie und Zustand:** ein Akzent, eine Schattentufe (nur Overlays), Radien 0/2/4, drei Tintenstufen ≥ 5,1:1, Bedienkanten ≥ 5,2:1, Zahlen rechtsbündig mit Einheiten.
4. **Beurteilbar an echter Bedienung:** fünf Routen unter `/design-2/` zeigen Systemtafel, Startseite, Ratgeber, Rechner und Planer in denselben Inhalten und Rechnungen wie das Produkt — mit Zustandsgitter, Dunkelblatt, Selektion, Fehler und Leerheit.
5. **Nichts am Produkt ist geändert** außer einem Eintrag im SEO-Inventar. **Freigabe fehlt:** §6 listet neun Punkte, §4 die 36 Aufnahmen, Anhang A die grünen Prüfungen.
6. **Jede Zahl ist gemessen, nicht gesetzt:** Kontraste, Flächenwerte und Kantenhärten kommen aus `ds2.css` (`contrast-ds2.mjs`, `token-source.ts`); beim Gegenlesen der Aufnahmen fiel dabei eine gealterte Tafelbeschriftung auf — §2.2 nennt Fund, Korrektur und Wächter.

**Was zum Okay nötig ist:** die fünf Routen im Browser ansehen (Port 3001) und die neun offenen Punkte §6 beantworten — mindestens O1 (Token-SSOT), O2 (Dunkelblatt), O5 (Inspector andocken ab 1200 px).

---

## Inhalt

1. [Bestandsaufnahme](#1-bestandsaufnahme)
2. [Vorgeschlagenes Designsystem: „Werkbank" (DS 2.0)](#2-vorgeschlagenes-designsystem-werkbank-ds-20)
3. [Begründung jeder wesentlichen Entscheidung](#3-begründung-jeder-wesentlichen-entscheidung)
4. [Screenshots aller Seiten](#4-screenshots-aller-seiten)
5. [Vergleich zu A / B / C](#5-vergleich-zu-a--b--c)
6. [Offene Designentscheidungen](#6-offene-designentscheidungen)
7. [Konkreter Implementierungsplan](#7-konkreter-implementierungsplan)
   · [Anhang A: Prüfstand](#anhang-a-prüfstand-und-nachvollziehbarkeit)
   · [Anhang B: Änderungen im Repository](#anhang-b-änderungen-im-repository)

---

## 1. Bestandsaufnahme

### 1.1 Umfang der Inventur

| Gegenstand                             | Menge                                                                                                          | Quelle                                |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| React-Komponenten und Seiten           | 260 `.tsx`: 250 Bestand + 10 Studie                                                                            | `app/`, `components/`                 |
| Indexseiten im statischen Export       | 65: 60 Produkt + 5 Studie                                                                                      | `out/**/index.html`                   |
| Ratgeber-/Guide-Seiten                 | 6                                                                                                              | `app/camper-elektrik/`, `app/guides/` |
| Einzelrechner                          | 4                                                                                                              | `app/rechner/`                        |
| Stylesheets mit Farbdefinition         | 2 (`globals.css` 5 408 Zeilen, `dark-engineering.css` 615 Zeilen)                                              | `app/`                                |
| Eigene Custom Properties               | 320: 186 (`globals.css`) + 134 (`dark-engineering.css`)                                                        | `scripts/design/audit-tokens.mjs`     |
| Farbliterale in den Stylesheets        | 120 Vorkommen (58 + 62), davon 67 als Token-Wert                                                               | `grep '#…'`, Audit                    |
| Tokens ohne jede Verwendung            | 114 von 320 (85 + 29)                                                                                          | Audit                                 |
| Gleicher Farbwert in mehreren Systemen | 23 wertgleiche Gruppen, davon 22 zwischen den Bestandsserien (u. a. `#a34a24` als Akzent **und** 24-V-Leitung) | Audit, `token-inventory.json`         |
| Design- und Konzeptdokumente           | 8 (`DESIGN-KONZEPT-2026-10/-11`, `DESIGN-SYSTEM-1.0`, `UI-BASELINE`, `COMPONENT-REGISTRY` u. a.)               | `docs/`                               |
| E2E-Specs                              | 31: 30 Bestand + 1 Studie                                                                                      | `tests/e2e/`                          |
| Testdateien / Tests (Vitest)           | 347 Dateien / 4 616 Tests — davon Studie 1 Datei / 7 Tests                                                     | `npx vitest run`                      |

Untersucht wurden alle drei Visual-Lab-Richtungen (`/visual-lab/{a,b,c}/{start,ratgeber,rechner,planer}/` — die Richtungen selbst haben keine Seite, nur ihre vier Motive), die vier Produktaufgaben (Startseite, Ratgeber, Rechner, 12V-Planer), das produktive Designsystem und seine Historie — jeweils in 1440×900, 1024×768, 768×1024 und 390×844. Die Bildnachweise liegen in `docs/design-2/evidence/` (100 JPEGs, siehe §4).

### 1.2 Das vorhandene Designsystem — eine Quelle, drei Eigentümer

Der Bestand trägt seine Gestaltung an vier Orten, die sich gegenseitig nicht referenzieren:

| Ort                                                                              | Inhalt                                                                                                                                                                                           | Problem                                                                                     |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `app/globals.css`                                                                | 186 Tokens (85 ungenutzt), 27 Hex-Werte als Token, Typo-Helfer (`.h1`, `.h2`, `.kicker`, `.panel-title`, `.caption-xs`, `.prose-measure`), `.cad-btn`, `--cad-shadow-overlay`, `--cad-menubar-h` | Single Source of Truth **für Hell**; 5 408 Zeilen ohne Schnittstellenmarkierung             |
| `app/dark-engineering.css`                                                       | eigener Namespace `de-*`, 134 Tokens (29 ungenutzt), 40 Hex-Werte als Token, 29 Klassen                                                                                                          | zweites, vom ersten unabhängiges Farbssystem (Dunkel-Modus) — dieselben Werte, andere Namen |
| `tailwind.config.ts`                                                             | 4-px-Raster, Stufen 12/13/14/16/20/24/32, `--radius: .25rem`, fünf Z-Ebenen                                                                                                                      | Radien und Ebenen stehen hier, werden im Markup aber nicht durchgehalten                    |
| `docs/DESIGN-SYSTEM-1.0.md`, `docs/UI-BASELINE.md`, `docs/COMPONENT-REGISTRY.md` | Regeln und Komponentenverzeichnis                                                                                                                                                                | Beschreibungen ohne Maschinelenkung; Abweichungen fallen erst beim Sehen auf                |

**Folge:** Ein Wert wie „Akzent" existiert mehrfach (`--oxide`, `--de-accent` — und `--de-wire-dc-24v`, dieselbe Leitung wie der Akzent). Vier Statuswerte sind zugleich Leiterfarben: `#a34a24` (24 V), `#1e6b4f` (PE), `#8a5a0a` (48 V), `#b3261e` (Heißleitung). Eine Farbkorrektur ist heute kein Einzeiler, und der Wächter `lib/designTokens.test.ts` kann nur verbieten, was in `.ts(x)` steht — CSS-Literale lässt er bewusst durch. Diese Spaltung ist die wichtigste struktureliche Baustelle vor jeder Migration (offener Punkt O1).

### 1.3 Historische Festlegungen, die tragen — und eine, die nicht

Getragen und in DS 2.0 übernommen:

- **2026-10 §1** — Oxid ist Marke, nicht Farbe der Auswahl; „Auswahl ≠ Akzent".
- **2026-10 §3** — 44 px Trefferhöhe, 4 px Radius, genau ein Primärknopf pro Ansicht.
- **2026-10 §4** — Seitenbasis `PageShell` mit drei Varianten (`article|tool|app`), Brotkrumen unter dem Kopf, Fuß auf jeder Seite, Lesespalte linksbündig.
- **2026-10 §5** — 4/8/12/16/24-Raster, 44×44 Touch mit 8 px Abstand, 28-px-Reglerdaumen in 44-px-Schiene, fünf Z-Ebenen, eine Höhen-Brechstelle (`landscape and (max-height: 500px)`).
- **2026-10 §6** — Planer: eine 48-px-Menüleiste, 44-px-Werkzeugleiste, 28-px-Statusleiste, opake Panels mit 1 px `--rule`, ein Scrollbereich pro Blatt, maximal ein Primär- und zwei Sekundäraktionen im Fuß, auf dem Canvas schwimmen nur Zoom und Übersicht.
- **2026-11 §3** — Anti-Referenz-Verbotstabelle: keine Verläufe, kein Glas/Blur, keine 3D/KI-Bilder, keine Emojis, keine `//`-Kicker, kein Bounce/Spring, kein Parallax, keine Count-up-Zahlen, kein Autoplay, keine Trust-Badges, Text nicht in Bildern, Radius nicht über 4 px, kein Hero-Fade-in.
- **2026-11 §2** — Bildkonzept „Werkstattprotokoll": Fotografie als Beleg, Plan als Gegenstück, Text als Antwort.

Nicht gehalten: **2026-11 §3 verbietet den `//`-Kicker — die Startseite trägt ihn** (`DIREKTZUGRIFF // WERKZEUGE`, `LESESTOFF // ANLEITUNGEN`, Chip `12V-PLANER // WERKSTATT`). Regel und Bestand widersprechen sich; DS 2.0 entscheidet zugunsten der Regel (§3, E15).

### 1.4 Produktkomponenten und ihre tatsächliche Nutzung

Gemessen über alle 260 `.tsx` (Häufigkeit = Anzahl der Klassennennungen):

**Schriftgrößen** — die Skala existiert, wird aber umgangen:

| Klasse                          | Nutzung | Bewertung                                                                                                                                                                                                                                                                |
| ------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `text-sm` (14)                  | 325     | Grundtext der Werkzeuge, ok                                                                                                                                                                                                                                              |
| `text-xs` (12)                  | 268     | Meta, ok                                                                                                                                                                                                                                                                 |
| `text-base` (16)                | 67      | Fließtext, ok                                                                                                                                                                                                                                                            |
| `text-md` (15)                  | 54      | **Stufe außerhalb des Rasters** (Tailwind-Default 0.9375 rem)                                                                                                                                                                                                            |
| `text-2xl` (24)                 | 45      | Redaktions-Überschriften                                                                                                                                                                                                                                                 |
| `text-lg` (18) / `text-xl` (20) | 42 / 25 | vermischt mit `.h1`/`.h2`                                                                                                                                                                                                                                                |
| `text-[…]` frei                 | **128** | 72 echte Größen (46× `text-[11px]`, 11× `text-[12px]`, **6× `text-[10px]`**, 5× `text-[13px]`, je 1× `24px`, `8px`, `0.65rem`, `1.05rem`), 56 Token-Referenzen im Markup; die 2 Farbliterale `text-[#fff]` stehen nur in `lib/utils.test.ts`, nicht in Produktmarkierung |

`text-[10px]` unterschreitet jede Lesbarkeitsuntergrenze; die 26-px-H1 von `.h1` (`globals.css:497`) steht neben `text-2xl` (24) und `text-3xl`-freien Titeln — die Hierarchie ist da, aber nicht skaliert.

**Radien** — Regel 4 px, Praxis gemischt: `rounded` 202, `rounded-lg` (8 px) **50**, `rounded-full` 30, `rounded-none` 14, `rounded-md` 3, `rounded-xl` 1, `rounded-t` 4, `rounded-b` 2.

**Schatten** — `shadow` 53, `shadow-none` 9, `shadow-overlay` 3, `shadow-lg` 3, `shadow-2xl` **3**, `shadow-xl` 2, `shadow-md` 2, `shadow-sm` 1. Fünf verschiedene Schattenstufen statt der einen vorgesehenen Overlay-Kante.

**Frei im Kopf:** `backdrop-blur` **0** — die opake Fläche ist im Bestand bereits sauber.

**Bewegung:** `transition-shadow` 45, `transition-colors` 37, `transition-transform` 16, `transition-all` 7, `animate-in` 4, `animate-spin` 2.

**Abstände:** `gap-2` (8) 110, `gap-3` (12) 106, `gap-1` (4) 102, `gap-4` (16) 45, `gap-6` (24) 13, `gap-8` (32) 9 — das 4/8-Raster ist real vorhanden.

**Typo-Helfer:** `cad-btn` 67, `caption-xs` 53, `kicker` 48, `panel-title` 39, `h2` 28, `prose-measure` 21, `h1` 11, `caption-sm` 2, `range-slider` 1.

**Ebenen:** keine numerischen `z-`-Klassen über 40 im Code; die Werte 200/40 stehen nur als Kommentar in `components/ui/AccessibleDialog.tsx:107` und erklären den Stapel. Die Fünf-Ebenen-Regel ist also eingehalten, aber nirgends als benannte Stufen gesetzt.

**Bausteine, die DS 2.0 übernehmen muss** (weil produktiv und gut): `PageShell`, `SiteHeader`, `SiteSection`, `SiteFooter`, `GuideCard`, `ToolCard`, `PlanPreview`, `Mark`, `components/seo/{SeoPage,Breadcrumbs,RechnerLeiste,RichText}`, `components/rechner/SpannungsabfallRechner` (`role="status"` + `min-h-64` → CLS 0), `components/ui/{button,input,DecimalInput}` (Deutsche Kommaeingabe, `inputMode="decimal"`), `components/PlannerInner` (Spaltengeometrie ab 1280 px), `AccessibleDialog`.

### 1.5 Rendering in vier Viewports — Befund aus dem Bestand

Bildnachweis: `docs/design-2/evidence/baseline/` (16 Aufnahmen, §4.1).

| Seite      | 1440×900                                                                                                                                                                                                                                                                                                              | 1024×768 | 768×1024                                           | 390×844                                      |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------- | -------------------------------------------- |
| Startseite | 48 px weißer Kopf, Kupfer-Knopf „Planer öffnen", `//`-Chip, Outfit-Hero, rechte Schiene „AUF DIESER SEITE 01—03", Knotenketten-Kärtchen, Mono-Chip `Querschnitt · Länge`                                                                                                                                              | haltbar  | Zwei-Spalten-Reste, Schiene rutscht unter den Text | OK, aber vier Kartensäulen stapeln lang      |
| Ratgeber   | Brotkrumenband, Kupfer-Kicker, 26 px H1, breite Einleitung, gerahmte Karten                                                                                                                                                                                                                                           | OK       | OK                                                 | Lesespalte gut, Tabellen brauchen Querscroll |
| Rechner    | „Leitung bewerten" als breit gerahmte Karte, Ergebnisfeld mit `min-h-64`                                                                                                                                                                                                                                              | OK       | OK                                                 | OK                                           |
| Planer     | dichte CAD-Schale: `Vorlage laden`, Kupfer „Automatisch verbinden", Chips `Gespeichert` / `Unvollständig belegt` / `1 von 8 kritisch`, Tabs Planung/Physisch/Prüfung, Minimap, `React Flow`-Kennung, Statusleiste `x 688 · y 144 · 14 Bauteile · 22 Leitungen · 12 V / 230 V · Raster 16 mm · Zoom 47 % · Snap aktiv` | gut      | Inspector als Slide-over                           | Ladekarte, Blatt seitlich scrollbar          |

**Der Befund in einem Satz:** Der Bestand ist diszipliniert, wo er Helfer benutzt, und beliebig, wo er Klassen direkt setzt. Der Planer ist die stärkste Seite im Haus — die redaktionellen Seiten sind es nicht, weil ihnen die Zahlengeometrie fehlt.

### 1.6 Die drei Visual-Lab-Richtungen

|                               | Palette                                                                                 | Eindruck                              | Tragfähiges                                                | Bruch mit den Leitplanken                                                                                                       |
| ----------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **A · Restrained Industrial** | Papier `#fcfbf7`, Grund `#f1efe8`, Tinte `#242d30`, Ziegel `#9a4f32`                    | ruhig, redaktionell, feine Linien     | Lesefluss, Linien statt Karten, zurückhaltender Ton        | warmes Geläuf für technische Werte; Akzent weicht vom Markenoxid ab; Werkzeuge atmen zu weit                                    |
| **B · Engineering Workshop**  | Papier `#1a2428`, Grund `#141b1e`, Tinte `#e8edeb`, Bernstein `#e0a05d`, Plus `#ff7f70` | konzentriert, maschinell, hohe Dichte | Kennungen, Koordinaten, Maßstäbe, Arbeitsflächen-Charakter | durchgehend dunkel heißt: lange Lektüre und Rechner auf Schwarz; zweiter Akzent; Kontraste der dünnen Linien grenzwertig        |
| **C · Light Industrial**      | Weiß `#ffffff`, Grund `#eff5f2`, Tinte `#173037`, Petrol `#1b7276`, Blau `#4f7a91`      | hell, freundlich, einstiegstauglich   | offene Flächen, leichte Orientierung                       | Mint-Grund verschiebt die Marke; Petrol + Blau + Rot = drei Signaltöne; Karten statt Tabellen; Dichte zu niedrig für den Planer |

Keine der drei Richtungen ist übernahmefähig, weil jede eine der drei Grundfragen anders falsch beantwortet: A nimmt dem Werkzeug die Kühle, B nimmt dem Lesen die Helligkeit, C nimmt dem Ganzen die Disziplin.

### 1.7 Schwachstellenliste (Belege)

| #   | Befund                                                                                                                                                                                                                        | Beleg                                           | Wirkung                                                                   |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------- |
| B1  | Fünf Schattenstufen statt einer Overlay-Kante                                                                                                                                                                                 | `shadow-2xl` 3×, `shadow-lg` 3×, `shadow-xl` 2× | Flächen konkurrieren, Tiefe wird Dekoration                               |
| B2  | Radien über 4 px                                                                                                                                                                                                              | `rounded-lg` 50×, `rounded-xl` 1×               | bricht Regel 2026-10 §3 und die CAD-Anmutung                              |
| B3  | 128 `text-[…]`-Nennungen: 72 freie Größen (46× 11 px, 11× 12 px, 6× 10 px), 56 Token-Referenzen im Markup; Farbliterale nur im Test                                                                                           | `text-[…]`-Zählung im Audit                     | keine verlässliche Hierarchie, Lesbarkeit am Rand, Farbe im Markup        |
| B4  | `.h1` = 26 px außerhalb der Stufen                                                                                                                                                                                            | `app/globals.css:497`                           | Titelfeld passt nicht zum 4-px-Raster                                     |
| B5  | Zwei Farbsysteme (Hell + `de-*`) ohne gemeinsame Abstammung: 320 Tokens, 114 ungenutzt (darunter ein ganzer shadcn-Satz `--primary`, `--muted`, `--popover`, `--card-foreground`), 22 wertgleiche Doubles zwischen den Serien | `token-inventory.json`                          | jede Korrektur ist ein Doppelgriff; die Namen sagen nichts über die Rolle |
| B6  | `//`-Kicker im Bestand trotz Verbot                                                                                                                                                                                           | `app/page.tsx` `SiteSection`                    | Signal für Fülltext, vom Konzept 2026-11 verboten                         |
| B7  | Zahlen ohne Fluchtlinie in Redaktions-Tabellen                                                                                                                                                                                | Baseline-Ratgeber                               | Vergleichen erfordert Augenspringen                                       |
| B8  | Auswahl über Akzentton                                                                                                                                                                                                        | Baseline-Planer, Lab B                          | nicht von Plusleitung/Aktivknopf zu unterscheiden                         |
| B9  | Rote Meldungen für Modellgrenzen                                                                                                                                                                                              | Baseline-Rechner (Verstoß = Alarm)              | Annahme und Fehler wirken gleich wichtig                                  |
| B10 | Kopf/Leiste 48 px, aber Seitenwechsel ohne Distanzmarke                                                                                                                                                                       | Baseline Start ↔ Planer                         | User verliert den Rahmen der Anwendung                                    |
| B11 | `--rule-strong` (1,96:1) dient als Bedienkante, `--control-border` (6,02:1) nur an 4 Stellen                                                                                                                                  | Audit, `app/globals.css`                        | Bediengrenzen unter der geforderten 3:1-Kante (WCAG 1,4,11)               |

---

## 2. Vorgeschlagenes Designsystem: „Werkbank" (DS 2.0)

### 2.1 Grundthese

**Struktur entsteht aus Linie, Nummer, Fluchtlinie und Zustand — nicht aus Flächenfarbe.**

DS 2.0 ist deshalb kein viertes Farbschema, sondern eine Setzung in fünf Sätzen:

1. **Light Workspace.** Gearbeitet wird auf kühlem Neutral in Helligkeit; Dunkel ist optional und gehört nur der Zeichenfläche („Dunkelblatt").
2. **Ein Akzent.** Oxid `#a34a24` bleibt alleiniger Markenakzent und ist nie das Zeichen für „ausgewählt".
3. **Linie statt Fläche.** 1 px trägt Trennung und Bedienkante; Schatten gibt es ausschließlich für Overlays.
4. **Zahlengeometrie.** Werte stehen rechtsbündig in Spalten mit Einheiten, Kennungen in Mono, Abschnitte sind nummeriert.
5. **Zustände sind Vokabular.** Zehn Zustände, auf jeder Fläche mit denselben Mitteln, kontrastgemessen.

Umgesetzt und beurteilbar in `app/design-2/` (15 Dateien, davon 14 TypeScript/TSX; `ds2.css` mit 2 797 Zeilen) auf fünf Routen: `/design-2/` (Systemtafel), `/design-2/start/`, `/design-2/ratgeber/`, `/design-2/rechner/`, `/design-2/planer/`.

### 2.2 Farb- und Kontrastsystem

**Ableitungsregel.** Die Messung über das Token-Inventar (`scripts/design/audit-tokens.mjs`, §1.2) zeigt: Hell- und Dunkel-System verwenden bereits dieselben _Werte_ — nur unter anderen Namen (`#16181a` = `--text-high` = `--de-text-high`, `#d3d7db` = `--rule` = `--de-rule`, `#a34a24` = `--oxide` = `--de-accent`). DS 2.0 erfindet deshalb keine neue Palette: **Jeder Bestandswert, der die gemessenen Grenzen erfüllt, wird unverändert übernommen — neu benannt, nicht neu gefärbt.** Einen eigenen Wert bekommt nur, was der Bestand nicht vorweisen kann: die Bedienkante mit ≥ 3:1 (§2.2 Linien), die abweichende Solar-Rampe und die Flächen Hover/Selected/Recess.

Alle Werte liegen als `--d2-*` im Namespace `.d2` ausschließlich in `app/design-2/ds2.css`. Kein TSX trägt ein Farbliteral; die Systemtafel zeigt ihre Werte über `data-tok` (Fläche **und** Label aus derselben Regel), damit Tafel und Tokens nicht auseinanderlaufen können.

**Flächen (Hell)**

| Token           | Wert      | Bestand            | Wofür                                                       |
| --------------- | --------- | ------------------ | ----------------------------------------------------------- |
| `--d2-canvas`   | `#eceef0` | `--surface-canvas` | Seitengrund, Umfeld des Blatts                              |
| `--d2-panel`    | `#f9fafb` | `--surface-panel`  | Kopf, Leisten, Katalog, Status                              |
| `--d2-raised`   | `#ffffff` | `--surface-raised` | Felder, Karten, Popover, Inspector                          |
| `--d2-recess`   | `#e3e7ea` | _neu_              | Tabellenkopf, Rinne, Maßband                                |
| `--d2-hover`    | `#e7eaed` | `--surface-hover`  | Rückmeldung auf Zeile und Knopf                             |
| `--d2-selected` | `#e6edf1` | _neu_              | Auswahl in Liste und Katalog (der Bestand tonierte in Oxid) |

**Tinten (drei Stufen)** — alle drei sind unveränderte Bestandswerte; gemessen auf raised · canvas · panel:

| Token        | Wert      | Bestand             | Kontrast              | Einsatz                              |
| ------------ | --------- | ------------------- | --------------------- | ------------------------------------ |
| `--d2-ink`   | `#16181a` | `--text-high` (65×) | 17,80 · 15,30 · 17,03 | Werte, Überschriften, Auswahloutline |
| `--d2-ink-2` | `#4a5158` | `--text-med` (31×)  | 8,05 · 6,92 · 7,70    | UI-Text, Erläuterung, Hinweise       |
| `--d2-ink-3` | `#5c646b` | `--text-low` (13×)  | 6,02 · 5,17 · 5,76    | Meta, Labels, Maßband, Einheiten     |

**Signal und Status** — vier Werte, alle aus dem Bestand, keiner neu gemischt:

| Token          | Wert           | Bestand         | Kontrast                               | Form            | Regel                               |
| -------------- | -------------- | --------------- | -------------------------------------- | --------------- | ----------------------------------- |
| `--d2-oxide`   | `#a34a24`      | `--oxide` (32×) | 5,90 · 5,07 · 5,64; Weiß auf Oxid 5,90 | Linie + Fläche  | ein Akzent pro Ansicht              |
| `--d2-ok`      | `#1e6b4f`      | `--ok` (19×)    | 6,42 (Tonung 5,59)                     | Kreis           | nie als Knopffläche                 |
| `--d2-caution` | `#8a5a0a`      | `--warn` (8×)   | 5,92 (Tonung 5,26)                     | Dreieck         | Annahmen und Grenzen                |
| `--d2-fault`   | `#b3261e`      | `--error` (25×) | 6,54 (Tonung 5,77)                     | Kreis mit Kreuz | unzulässige Eingabe                 |
| `--d2-info`    | `= --d2-ink-2` | —               | 8,05                                   | i in Linie      | Blau bleibt die Wechselstromleitung |

Die Tonungen `--d2-ok-tint #e9f1ed`, `--d2-caution-tint #f8f1e0`, `--d2-fault-tint #fbeeec` folgen den Bestands-Tonungen `--warn-*`; `--d2-oxide-tint #f5ede8` ist neu, weil es den Aktiven Zustand nur als 12 %-Abstufung des Oxid gab.

**Linien** — hier erfüllt der Bestand die Grenze nicht, deshalb zwei neue Werte:

| Token         | Wert                     | Bestand                           | Kontrast           | Rolle                             |
| ------------- | ------------------------ | --------------------------------- | ------------------ | --------------------------------- |
| `--d2-hair`   | `#d3d7db`                | `--rule` (38×)                    | 1,45 (dekorativ)   | Trenner zwischen Zeilen und Zonen |
| `--d2-edge`   | `#5c646b`                | `--control-border` → `--text-low` | 6,02 · 5,17 · 5,76 | Bedienkante (WCAG 1,4,11 erfüllt) |
| `--d2-edge-2` | `#4a5158`                | `--text-med`                      | 8,05               | Feldrand, Kopfzeile, Nachdruck    |
| Auswahl       | `--d2-ink`, 2 px Outline | —                                 | ≥ 15               | Form statt Farbe                  |

Der Bestand zieht `--rule-strong` (`#b4bac1`, 1,96:1) als „starke" Linie **und** `--control-border` (`--text-low`, 6,02:1) als Bedienkante — beides nebeneinander, an 30 bzw. 4 Stellen. DS 2.0 trennt die Rollen: die Bedienkante erbt den Wert, der die Grenze erfüllt; `--rule-strong` bleibt dekorativ und wird nicht Bediengrenze.

**Leiterfarben — zwei Rampen, weil ein Wert nicht beide Gründe gewinnt.** Die Messung zeigt: `#c62f21` erreicht auf Weiß 5,48:1, auf dem Dunkelblatt `#12161a` aber nur 3,02:1 — zu knapp für eine 1-px-Linie. Dieselbe Leitung braucht also je Grund einen eigenen Ton. Vier der fünf Töne sind Bestandswerte:

| Leiter       | Hell (`--d2-wire-*`) | Bestand                                 | Dunkel (`--d2-dc-wire-*`) | Kontrast hell / dunkel |
| ------------ | -------------------- | --------------------------------------- | ------------------------- | ---------------------- |
| Plus         | `#c62f21`            | `--wire-dc`                             | `#d0402f`                 | 5,48 / 3,86            |
| Rückleiter   | `#3f4750`            | `--wire-dc-minus`                       | `#7d8b96`                 | 9,42 / 5,20            |
| Wechselstrom | `#2563eb`            | `--wire-ac`                             | `#3f7dc4`                 | 5,17 / 4,28            |
| Solar        | `#a2761a`            | _abweichend von `--wire-solar #b45309`_ | `#c08f22`                 | 4,08 / 6,23            |
| Bussignal    | `#6b4fa0`            | _neu (Bestand: kein Token)_             | —                         | 6,46                   |

Solar ist die einzige bewusste Farbänderung: `#b45309` steht zu dicht an Plusleitung (`#c62f21`) und Akzent (`#a34a24`) und ist auf dem Blatt damit nicht unterscheidbar. Der Hinweis auf §1.2 bleibt: im Dunkel-System sind `--de-wire-dc-24v`, `--de-wire-ac-pe`, `--de-wire-dc-48v` und `--de-pipe-hot` dieselben Hex-Werte wie Akzent und die drei Statusfarben — vier Rollenkonflikte, die DS 2.0 mit eigenen Leitertokens auflöst.

**Dunkelblatt (nur Zeichenfläche)** `--d2-dc-bg #12161a`, `--d2-dc-panel #1a2026` (Bauteilkarte), `--d2-dc-raised #1d2429` (Feld auf der Karte), `--d2-dc-grid #242c33`, `--d2-dc-hair #2a3238`, `--d2-dc-edge #66727e` (3,70 auf dem Blatt · 3,34 auf der Karte · 3,20 am Feld), `--d2-dc-ink #e6eaed` (15,02 · 13,58 · 12,99), `--d2-dc-ink-2 #a8b3bb` (8,51 · 7,69 · 7,35), `--d2-dc-ink-3 #8b969f` (6,02 · 5,44 · 5,21), `--d2-dc-oxide #e08a5a` (6,88 · 6,22).

**Studienrahmen** (Abgrenzung des Prototyps, nicht Produkt): `--d2-study-bg #1b1f24` mit `--d2-study-ink #e6eaed` (13,69), `--d2-study-mute #a8b3bb` (7,75), `--d2-study-faint #8b969f` (5,49), `--d2-study-signal #e08a5a` (6,27), `--d2-study-caution #d9a441` (7,36). Auf diesem Chrom ist Oxid als Text nicht zulässig (2,81:1) — der Rahmen zeichnet Oxid deshalb nur als 2 px Marke.

Nachweis: **60 Paarungen, 0 Verstöße** (seit dem letzten Nachlauf auch die deaktivierte Knopfbeschriftung auf der Rinne, 4,84:1) — `node scripts/design/contrast-ds2.mjs`, JSON in `docs/design-2/evidence/kontraste.json`. Die Werte werden von dem Skript _aus dem Stylesheet gelesen_, der Wächter `app/design-2/ds2.test.ts` prüft zusätzlich, dass die Evidence-Datei nicht veraltet.

**Korrektur aus dem Bildnachlesen.** Beim Durchsehen von `system-1440x900.jpg` fiel auf, dass die Tafel ihre Flächenlabel und Kontrastketten als Text trug (`--d2-hex` im Stylesheet, `ratio:` in `page.tsx`) — und dass diese Texte nach der Umstellung auf die Bestandsfarben gealtert waren: `#eceef1` statt `#eceef0`, `#f6f7f9` statt `#f9fafb`, `5,6 · 4,8 · 5,2` statt `6,0 · 5,2 · 5,8`. Seit diesem Nachlauf rechnet `app/design-2/token-source.ts` beide aus `ds2.css` (inklusive `var()`-Ketten wie `--d2-info`), die Label-Literale sind aus dem Stylesheet entfernt, und ein Wächter verbietet sie wieder. Die 36 Vorschlagsaufnahmen sind neu gemacht; kein Farbton hat sich dabei geändert, nur die Beschriftung der Tafel.

**Zweite Korrektur derselben Art.** Der Hochkontrast-Zweig (`prefers-contrast: more`) zeichnete vier Töne, die weder der Bestand noch die Vorschlagspalette nennt (`#b9c1c8`, `#5f6a74`, `#2c3338`, `#3f4952`) — gesetzt, nicht abgeleitet. Er benutzt jetzt ausschließlich bestehende Stufen: Haarlinie `--rule-strong` `#b4bac1`, Bedienkante `--d2-ink-2` `#4a5158`, Kante mit Nachdruck `--d2-ink` `#16181a`, Meta auf `#4a5158`. Die Rampe fällt in diesem Modus von drei Tinten auf zwei zusammen, statt neue zu erfinden (§2.9).

### 2.3 Typografie und Größen

Rollen statt Klassen. Familien bleiben, was der Bestand hat: **Inter** (UI und Zahlen, `tabular-nums`), **Outfit** (Display nur in der Redaktion), **IBM Plex Mono** (Kennungen, Koordinaten, Kürzel, Protokoll).

| Rolle   | Größe / Zeile          | Wo                                                                                   |
| ------- | ---------------------- | ------------------------------------------------------------------------------------ |
| Micro   | 12 / 16                | Labels, Chips, Maßband, Tabellenkopf in Versalien                                    |
| Caption | 13 / 20                | Meta, Hinweistexte, dichte Tabellenzellen                                            |
| UI      | 14 / 20                | Grundtext der Werkzeuge, Knöpfe, Inspector                                           |
| Body    | 16 / 26                | Ratgeber-Fließtext, Wert in Eingabefeldern                                           |
| Lead    | 18 / 28                | Einleitung unter der H1, nur Redaktion                                               |
| H3      | 16 / 24 · 600          | Blattüberschrift, Dialogtitel, Gruppenkopf                                           |
| H2      | 20 / 28 · 600 (Outfit) | Abschnitt                                                                            |
| H1      | 24 · 28 · 32 (Outfit)  | Seitentitel nach Breite: <768 / <1200 / ≥1200                                        |
| Blatt   | **11 / 14 (Mono)**     | einzige Ausnahme von der Rampe: Knotenkürzel, Trassenlabel, Randangabe, HUD, Maßband |

Zusätze: Zahlenwerte in Tabellen und Attributlisten immer rechtsbündig mit eigener Einheitenspalte; `text-[10px]` und `text-md` entfallen; Mono beginnt bei 11 px im Blatt (dort Kennung, nicht Lesetext) und bei 12 px sonst. Die Rampe gilt auch für die Studie selbst: ein Wächter (`app/design-2/ds2.test.ts`, „hält die Typo-Rampe auch im eigenen Stylesheet ein") liest jede `font-size`-Zeile von `ds2.css` und erlaubt außerhalb der Rampenwerte ausschließlich die 11 px der fünf Blattselektoren.

### 2.4 Abstand und Layoutraster

- Grundmaß **4 px**, Layoutmaß **8 px**; Stufen 4 · 8 · 12 · 16 · 20 · 24 · 32 · 48 · 64.
- Redaktion: Container 76 rem (1 216 px), Gliederungsschiene 260 px, Abstand Schiene↔Text 48 px, Lesemaß **42 rem** für Absatz, Liste, Definitionstext, Hinweis — Tabellen, Formelblock und Bilder dürfen die Spalte full ausnutzen.
- Werkzeuge: Container 88 rem; Arbeitsblatt drei Kolumnen: Eingabe `minmax(340,420)` · Ergebnis frei · Zustände 300.
- Planer: Katalog 288 · Blatt frei · Inspector 320 (ab 1600 px 352); Abstände in den Leisten 8, im Blatt 24-px-Raster mit 96-px-Major.
- Höhen: Feld und Primärknopf 44, sichtbarer Werkzeugknopf 32 in 44-px-Reihe, Menüleiste 48, Werkzeugleiste 44, Statusleiste 28, Website-Kopf 56, Brotkrumen 36.

### 2.5 Kanten, Flächen, Linien, Schatten

| Mittel    | Spec                                                                           | Wo                                                       |
| --------- | ------------------------------------------------------------------------------ | -------------------------------------------------------- |
| Radius    | 0 (Flächen, Zellen) · 2 (Chips, Felder im Blatt) · 4 (Knöpfe, Felder, Sheets)  | nirgends darüber; Wächter im Test                        |
| Kante     | 1 px `--d2-edge` um Bedienelemente, 1 px `--d2-hair` als Trenner               | Blatt: 1 px `--d2-hair` außen, `--d2-edge` für Selektion |
| Schatten  | **ein Typ** `--d2-shadow-overlay`, nur Dialog, Sheet über Canvas, Toast        | keine Karten-Schatten                                    |
| Blur/Glas | nicht vorhanden                                                                | `backdrop-filter` im Test verboten                       |
| Ebenen    | canvas 0 · overlay 10 · chrome 20 · popover 30 · sheet 40 · toast 50 (benannt) | keine freien Zahlen                                      |

### 2.6 Buttons, Felder, Tabellen

- **Knöpfe:** vier Rollen (`primary` Oxid-Fläche, `secondary` raised + `--d2-edge`, `ghost` kantenlos, `danger` Fault-Kante auf raised) + `disabled` über `--d2-recess`/`--d2-ink-3` statt `opacity`. Höhe 44 (small 32 in Leisten). Aktiv: 1 px `translateY`. Kein Button wechselt beim Hover die Breite.
- **Felder:** 44 px, Einheits-Suffix in der Box, Symbol rechts in der Beschriftung (nie beides dasselbe), Hilfetext unter dem Feld mit `i`-Linienikon; Fehlerzustand ersetzt den Hilfetext (kein Doppelformular), Warnton für Annahmen, Grünton nur als kurzes Zeichen am Feld. `DecimalInput` bleibt: Textfeld + `inputMode="decimal"`, Komma→Punkt.
- **Tabellen:** Kopf in `--d2-recess` mit Micro-Versalien, Zeilentrenner `--d2-hair`, Zeilenhover `--d2-hover`, Zahlen rechtsbündig tabellarisch, Einheiten in Mono, Fußzeile für Quelle und Randbedingungen. Zahlen sind Tabellen, keine Karten — Karten bleiben Bediengruppen (Werkzeugliste, Ratgeberliste, Inspektionsblöcke) vorbehalten.
- **Chips:** 2 px Radius, Tonung + Form + Text; `signal` für Selektion im Katalog (Fläche), die Selektion **auf dem Blatt** bleibt die 2 px Outline in Tinte.

### 2.7 Navigation und Seitenstruktur

```
Redaktion: Studien-/Produktkopf 56 · Brotkrumen 36 · Titelblock (Kicker, H1, Lead, Regel) · Inhalt 1216 mit Schiene 260 · Fuß
Werkzeug:   Kopf 56 · Brotkrumen 36 · Titelblock · Arbeitsblatt (Eingabe · Ergebnis · Zustände) · Erklärtext darunter · Fuß
Planer:     Menüleiste 48 · Werkzeugleiste 44 (Gruppen) · [Katalog 288 | Blatt frei | Inspector 320] · Statusleiste 28
```

- Der Studienrahmen (dunkle Leiste, Flagge „Nicht freigegeben", Route/Viewport-Zeile) ist bewusst **nicht** die Produktkopfzeile: 52 px dunkles Chrom, eigene Tinten, und auf Anwendungsrouten auf eine kompakte Notizzeile verdichtet, damit die CAD-Höhe dem Produkt entspricht.
- Navigation: fünf Ziele im Kopf, ein Primärknopf rechts. Der Ratgeber führt über die Gliederungsschiene (nummeriert, aktueller Abschnitt toniert), der Planer über Menü + Werkzeuggruppen.
- Schaltung der Primäraktion pro Ansicht: Startseite „Schaltplan starten", Ratgeber „Rechner öffnen", Rechner „Beispiel laden", Planer „Automatisch verbinden".

### 2.8 Zustände

| Zustand     | Mittel                                       | Regel                                                  |
| ----------- | -------------------------------------------- | ------------------------------------------------------ |
| Hover       | Fläche `--d2-hover`, Kante `--d2-edge-2`     | Position bleibt                                        |
| Fokus       | `outline: 2 px --d2-oxide`, Offset 2 px      | Outline statt Ring, auf hell und dunkel sichtbar       |
| Aktiv       | 1 px `translateY`, dunklere Stufe            | nur Knöpfe sinken                                      |
| Ausgewählt  | 2 px Outline `--d2-ink` + Tonung             | Form entscheidet, nicht Akzent                         |
| Deaktiviert | Fläche `--d2-recess`, Text `--d2-ink-3`      | kein `opacity` — gemessen 4,84:1 statt blass gerechnet |
| Fehler      | Kante `--d2-fault` + Tonung + Icon + Text    | nennt das Feld, ersetzt den Hinweis                    |
| Warnung     | Kante `--d2-caution` + Tonung + Dreieck      | Annahmen sind Hinweise, keine Alarme                   |
| Erfolg      | Kante `--d2-ok` + Tonung + Haken             | kurz, ohne Layoutsprung                                |
| Laden       | Skeleton in `--d2-recess`                    | keine Zählanimation                                    |
| Leer        | 1 px dashed `--d2-edge`, Fläche `--d2-panel` | gleiche Höhe wie der gefüllte Zustand                  |

Belegbilder: `rechner-1440x900-{ergebnis-ok,ergebnis-fehler,ungueltig,leer,fokus-tastatur}.jpg`, `planer-1440x900-{baustein-selektiert,bibliothek-hover,dunkelblatt,dialog-offen,inspector-leer,blatt-leer}.jpg`.

### 2.9 Responsive Verhalten

| Breite                             | Verhalten                                                                                                                                                                                                     |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ≥ 1600                             | Planer: Katalog 320, Inspector 352                                                                                                                                                                            |
| 1440–1599                          | Planer: Katalog 288 · Blatt · Inspector 320; Rechner drei Kolumnen; Redaktion Schiene 260                                                                                                                     |
| 1200–1439                          | Rechner: Zustandsgitter unter Eingabe/Ergebnis; Redaktion Schiene 240                                                                                                                                         |
| 1024–1199                          | Planer: Inspector wird Slide-over (Öffnen durch Bauteilauswahl, Schließen durch ×), Katalog bleibt 288                                                                                                        |
| 900–1023                           | Planer: Werkzeugleiste und Blatt-Kopf als je eine scrollende Zeile                                                                                                                                            |
| 768–899                            | Planer gestapelt: Katalog-Band 232 px, Blatt eigener Scrollbereich; Redaktion: Gliederung als zweispaltiges Linkraster über dem Text                                                                          |
| ≤ 767                              | Website-Kopf 56 mit Wortmarke + Primäraktion (Flächenhinweis-Chip entfällt), Navigation durch Schnellnavigation 56 am unteren Rand, Notiz auf eine Zeile verkürzt, Blatt seitlich scrollbar mit Zoomangabe    |
| `landscape and (max-height ≤ 500)` | Planer: Menüleiste 44, Statusleiste entfällt, Werkzeugleiste bleibt                                                                                                                                           |
| `prefers-reduced-motion`           | Übergangs- und Animationsdauer 1 ms                                                                                                                                                                           |
| `prefers-contrast: more`           | Haarlinie `#b4bac1` (= `--rule-strong`, 1,9:1), Kante `#4a5158` (= `--d2-ink-2`, 8,0:1), Kante mit Nachdruck `#16181a` (17,8:1), Meta rückt auf `#4a5158` — aus drei Tintenstufen werden zwei, kein neuer Ton |

### 2.10 Light Workspace + optionales Dunkelblatt

Heller Grund für Kopf, Leisten, Katalog, Inspector und Status; **umschaltbare dunkle Zeichenfläche** über den Werkzeugknopf „Dunkelblatt". Grund: Der Planer lebt von Blatt-Kontrast, die Lektüre und die Zahlenkolonnen leben von Papierhelligkeit. Ein durchgehend dunkles Produkt (Lab B) bezahlt die Arbeitsflächen-Ästhetik mit Lesequalität; ein durchgehend helles Blatt (Bestand) bezahlt sie mit Rahmenlosigkeit. Das Dunkelblatt behält dieselben Strukturlinien bei, kippt nur Fläche, Tinte und die Leiterfarben auf ihre eigene Rampe (§2.2).

### 2.11 Was DS 2.0 explizit nicht will

Keine Verläufe · kein Glas/Blur · keine 3D-/KI-Bilder · keine Emojis · keine `//`-Kicker · kein Bounce/Spring · kein Parallax · keine Count-up-Zahlen · kein Autoplay · keine Trust-Badges · kein Text in Bildern · kein Radius über 4 px · kein Hero-Fade-in · kein zweiter Akzent · keine sechs identischen Icon-Karten · keine Karte für Zahlen.

---

## 3. Begründung jeder wesentlichen Entscheidung

| #   | Entscheidung                                                                     | Alternative geprüft                                                               | Begründung                                                                                                                                                                                                                                                                                                                                               | Beleg                                                                                                                                                                                                                                |
| --- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| E1  | **Hell als Arbeitsgrund, Dunkel nur als Blatt**                                  | durchgehend dunkel (Lab B), durchgehend hell (Bestand)                            | Lektüre, Tabellen und Rechner brauchen 15–18:1 Tinte auf Hell; das Blatt braucht Abgrenzung vom Chrome. Beides zusammen geht nur mit umschaltbarer Zeichenfläche                                                                                                                                                                                         | §2.10, `planer-1440x900[-dunkelblatt].jpg`                                                                                                                                                                                           |
| E2  | **Oxid bleibt der einzige Akzent, unverändert `#a34a24`**                        | Ziegel `#9a4f32` (A), Bernstein `#e0a05d` (B), Petrol `#1b7276` (C)               | Der Markenwert steht im Bestand (`--oxide`, 32 Nennungen) und ist gemessen 5,90:1 als Text auf allen Flächen sowie 5,90:1 Weiß auf Oxid — er deckt Fokus, Primäraktion und Aktivzustand allein ab. Zwei Akzente erzeugen Rangfragen. Im Dunkel-System ist derselbe Wert zugleich die 24-V-Leitung: DS 2.0 entlässt ihn aus dieser Rolle                  | §2.2, `kontraste.json`                                                                                                                                                                                                               |
| E3  | **Kühles Neutral statt warmem Papier**                                           | A-Papier `#fcfbf7`, C-Grund `#eff5f2`                                             | Technische Werte wirken auf warmem Gelb vergilbt und auf Mint grünstichig. `#eceef0`/`#f9fafb`/`#ffffff` sind die Bestandsflächen und halten die Neutralität, ohne grau zu wirken — die Übernahme kostet hier keinen einzigen neuen Wert                                                                                                                 | `start-1440x900.jpg`, `ratgeber-1440x900.jpg`                                                                                                                                                                                        |
| E4  | **Drei Tintenstufen, alle ≥ 5,1:1 — es sind die Bestandsstufen**                 | zwei Stufen (wie im Markup üblich), vier Stufen, `--de-text-dim #8b939a` als Meta | Meta braucht Abstand von Wert und Text, aber nicht vier Stufen. `--text-high/med/low` (`#16181a` · `#4a5158` · `#5c646b`) erfüllen das mit 17,80 / 8,05 / 6,02 auf der Bedienfläche; der Dunkelnachbar `#8b939a` fällt auf 3,12 durch und bleibt Grafikton auf dunklem Grund                                                                             | §2.2, Messlauf                                                                                                                                                                                                                       |
| E5  | **Auswahl = 2 px Outline in Tinte, nicht Oxid**                                  | Oxid-Ring (Bestandsidee), Lab B                                                   | Oxid markiert Aktion und Plusleitung. Auswahl muss _Form_ sein, damit sie auf dem Blatt, in der Liste und im Dialog gleich funktioniert und mit `prefers-contrast` hält                                                                                                                                                                                  | §2.8, `planer-1440x900-baustein-selektiert.jpg`                                                                                                                                                                                      |
| E6  | **Kante ≥ 3:1 für Bedienelemente — und eine Linie weniger**                      | `--rule-strong #b4bac1` (1,96:1) weiter als Kante benutzen                        | WCAG 1,4,11 verlangt 3:1 für Bediengrenzen. Die Kante erbt `--control-border` (`#5c646b`, 6,02:1); `--rule-strong` bleibt dekorativ. Die Entwurfswerte `#98a2ac` (2,23) und `#7e8890` (3,11–3,61) fielen durch, weil sie auf der Rinne unter 3 rutschten                                                                                                 | §2.2 Linientabelle, B11                                                                                                                                                                                                              |
| E7  | **Leiterfarben in zwei Rampen**                                                  | ein Ton pro Leiter                                                                | Eine Farbe kann Weiß _und_ `#12161a` nicht gleichzeitig mit ≥ 3:1 bedienen (Plus: 5,48 vs. 3,02; der Dunkelton `#d0402f` holt die Grenze auf 3,86)                                                                                                                                                                                                       | §2.2 Leitertabelle                                                                                                                                                                                                                   |
| E8  | **Zahlen in Tabellen mit rechtem Abschluss, Einheiten in Spalten**               | Karten mit großen Zahlen (C), proportionale Ziffern                               | Dichte ohne Überlastung entsteht durch Fluchtlinien (B7). Der Rechner zeigt jetzt 0,44 V · 3,68 % in einer Zeile, Normreihe und Protokoll als benachbarte Spalten                                                                                                                                                                                        | `rechner-1440x900.jpg`, `rechner-1440x900-ergebnis-ok.jpg` (Tabellenblatt „Normreihe“), `ratgeber-1440x900.jpg`                                                                                                                      |
| E9  | **Eine Schattentufe, nur für Overlays**                                          | fünf Stufen im Bestand                                                            | Tiefe signalisiert „schwebt", nicht „wichtig". Karten trennen über Kante und Flächenwechsel                                                                                                                                                                                                                                                              | §2.5, B1                                                                                                                                                                                                                             |
| E10 | **Radien 0 · 2 · 4**                                                             | `rounded-lg` 50× im Bestand                                                       | 4 px ist die obere Kante der Festlegung 2026-10 §3; mehr Rundung macht das Werkzeug weicher, als es gemessen wird                                                                                                                                                                                                                                        | §2.5, B2                                                                                                                                                                                                                             |
| E11 | **Typo-Rampe 12·13·14·16·18·20·24·28·32 statt `.h1`=26 px und 72 freien Größen** | Bestand unverändert                                                               | Jede Stufe ist durchgehend benannt und hilft damit der Übersetzbarkeit; 12 px ist Untergrenze, 10 px entfällt Beim Nachprüfen erwischte der Wächter die Studie selbst: zehn Größen außerhalb der eigenen Rampe (22 · 15 · 15 · 10 px und sechs 11 px in Bedienoberfläche) — korrigiert auf 24 · 16 · 16 · 11 (Blatt) · 12 px; die 36 Aufnahmen sind neu. | §2.3, Messlauf, `ds2.test.ts`                                                                                                                                                                                                        |
| E12 | **Outfit nur in der Redaktion**                                                  | Outfit auch im Planer (Bestandsidee)                                              | Im Blatt konkurriert Outfit mit den Maßbandzahlen; Inter + Mono tragen Dichte ruhiger                                                                                                                                                                                                                                                                    | `planer-*.jpg` vs. `ratgeber-*.jpg`                                                                                                                                                                                                  |
| E13 | **Nummerierte Abschnitte und Maßstab im Blatt (CAD-Signale)**                    | Lab B durchgehend dunkel                                                          | Die Wirksamkeit von B (Kennungen, Koordinaten, Modus-Tabs) ist unabhängig von seiner Fläche. DS 2.0 übernimmt die Signale auf hellen Grund                                                                                                                                                                                                               | §1.5, `system-1440x900.jpg` §06                                                                                                                                                                                                      |
| E14 | **Zustandsgitter als eigene Spalte im Rechner**                                  | Muster nur im Styleguide                                                          | Freigabe heißt: Zustände an echter Bedienung beurteilen, nicht an Farbklötzchen. Das Gitter zeigt Knopf-, Feld-, Chip-, Werkzeug-, Lade- und Leerzustand nebeneinander                                                                                                                                                                                   | `rechner-1440x900.jpg` rechts                                                                                                                                                                                                        |
| E15 | **`//`-Kicker fallen weg, Nummern kommen**                                       | Bestand fortsetzen                                                                | Regelkonflikt aus §1.3 entschieden: Nummern (01 · 02 · 03) tragen Hierarchie ohne Fülltext-Signal; Kicker bleiben als Sachtext erhalten                                                                                                                                                                                                                  | §1.3, `start-1440x900.jpg`                                                                                                                                                                                                           |
| E16 | **Studienrahmen dunkel und ausdrücklich beflaggt**                               | Prototyp wie Produkt aussehen lassen                                              | Eine Freigabeentscheidung braucht Distanz: wer `/design-2/` öffnet, sieht in 52 px Höhe, dass dies Vorschlag ist. Die Flagge „Nicht freigegeben" ist Teil des Prototyps                                                                                                                                                                                  | `prototype.tsx`, alle Proposal-Aufnahmen                                                                                                                                                                                             |
| E17 | **Warnung ≠ Fehler: Modellgrenzen im Warnton**                                   | Bestand: Verstoß = rot (B9)                                                       | Annahmen (11 Leitungslängen) und Grenzen sind Hinweise mit Form; Rot bleibt unzulässigen Eingaben vorbehalten. Dazu gehört der Fall „keine Zahl": seit `lib/cableSizing.ts` (`recommendedCrossSectionMm2: number                                                                                                                                         | null`, main seit #645) endet die Normreihe oder die Belastbarkeitstabelle vor einer gültigen Empfehlung — dann steht ein Zustand in Worten („außerhalb der Normreihe") und kein Zahlplatz mit einer Zahl, die das Modell nicht trägt | `planer-1440x900.jpg` Chips, `rechner-1440x900.jpg` Callout |

---

## 4. Screenshots aller Seiten

Alle Aufnahmen: JPEG q82, 1:1 Pixel, identische Warte- und Encoding-Logik in `scripts/design/capture-design-2.mjs` — deshalb sind die drei Serien untereinander pixelvergleichbar. Pro Aufnahme stehen Dateiname, Viewport, Route und SHA-256 in `capture-matrix.json`.

### 4.1 Vorschlag DS 2.0 — 36 Aufnahmen (`docs/design-2/evidence/proposal/`)

**Erste Ansicht, je vier Viewports**

| Seite       | 1440×900                | 1024×768                | 768×1024                | 390×844                |
| ----------- | ----------------------- | ----------------------- | ----------------------- | ---------------------- |
| Systemtafel | `system-1440x900.jpg`   | `system-1024x768.jpg`   | `system-768x1024.jpg`   | `system-390x844.jpg`   |
| Startseite  | `start-1440x900.jpg`    | `start-1024x768.jpg`    | `start-768x1024.jpg`    | `start-390x844.jpg`    |
| Ratgeber    | `ratgeber-1440x900.jpg` | `ratgeber-1024x768.jpg` | `ratgeber-768x1024.jpg` | `ratgeber-390x844.jpg` |
| Rechner     | `rechner-1440x900.jpg`  | `rechner-1024x768.jpg`  | `rechner-768x1024.jpg`  | `rechner-390x844.jpg`  |
| 12V-Planer  | `planer-1440x900.jpg`   | `planer-1024x768.jpg`   | `planer-768x1024.jpg`   | `planer-390x844.jpg`   |

**Zustände (1440×900)**

| Aufnahme                                        | Was zu beurteilen ist                                          |
| ----------------------------------------------- | -------------------------------------------------------------- |
| `rechner-1440x900-ergebnis-ok.jpg`              | Ergebnis im Zielbereich, Haken, Tab „Bewertung"                |
| `rechner-1440x900-ergebnis-fehler.jpg`          | über der Planungsgrenze: Fault-Kante, Hinweis statt Alarm      |
| `rechner-1440x900-ungueltig.jpg`                | Falscheingabe: Fehlerfeld + Liste, Rechnung bleibt aus         |
| `rechner-1440x900-leer.jpg`                     | Leer: Platzhalter an gleicher Stelle, keine Verschiebung       |
| `rechner-1440x900-fokus-tastatur.jpg`           | Tastaturfokus als 2 px Outline                                 |
| `planer-1440x900-baustein-selektiert.jpg`       | Auswahl über Outline, Inspector füllt sich                     |
| `planer-1440x900-bibliothek-hover.jpg`          | Katalog-Hover ohne Positionswechsel                            |
| `planer-1440x900-dunkelblatt.jpg`               | Blatt dunkel, Chrome hell — die Option aus E1                  |
| `planer-1440x900-dialog-offen.jpg`              | Overlay mit einem Schattentyp, ein Primär- + ein Sekundärknopf |
| `planer-1440x900-inspector-leer.jpg`            | Leerzustand des Inspectors, gleiche Breite                     |
| `planer-1440x900-blatt-leer.jpg`                | Leerer Plan: Blatt, Raster, Statusleiste bleiben stehen        |
| `ratgeber-1440x900-anker-aktiv.jpg`             | aktiver Abschnitt in der Gliederungsschiene                    |
| `system-1440x900-details-offen.jpg`             | offene Entscheidung als Detailzeile                            |
| `start- · ratgeber- · system-1440x900-ganz.jpg` | Ganze Seite: Seitenbasis, Lesespalte, Fuß (3 Ganzaufnahmen)    |

### 4.2 Produktbestand — 16 Aufnahmen (`docs/design-2/evidence/baseline/`)

`{start,ratgeber,rechner,planer}-{1440x900,1024x768,768x1024,390x844}.jpg` — Vergleichsbasis für §1.5. Gegenpaare für die Beurteilung: `baseline/planer-1440x900.jpg` ↔ `proposal/planer-1440x900.jpg`, `baseline/rechner-1440x900.jpg` ↔ `proposal/rechner-1440x900.jpg`, `baseline/start-390x844.jpg` ↔ `proposal/start-390x844.jpg`.

### 4.3 Visual Lab A/B/C — 48 Aufnahmen (`docs/design-2/evidence/lab/`)

`{a,b,c}-{start,ratgeber,rechner,planer}-{vier Viewports}.jpg`. Damit liegt zu jeder Vorschlagsaufnahme dasselbe Motiv in allen drei Richtungen und im Bestand vor — die Vergleichskette ist vollständig, ohne dass eine Serie nachträglich ins rechte Licht gerückt wird.

### 4.4 Kontrastnachweis

`docs/design-2/evidence/kontraste.json` — 60 Paarungen (Text ≥ 4,5:1, Grafik ≥ 3:1, dekorative Linien ausdrücklich als solche markiert), erzeugt von `scripts/design/contrast-ds2.mjs` direkt aus `ds2.css`.

---

## 5. Vergleich zu A / B / C

DS 2.0 ist **nicht** eine vierte Variante derselben Übung: A, B und C unterscheiden sich in der Fläche, „Werkbank" unterscheidet sich in der Struktur. Was aus jeder Richtung übernommen wurde und wo bewusst abgewichen wird:

| Richtung                      | Übernommen                                                                                                                   | Bewusst anders                                                                                        | Warum anders                                                                                                  |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **A · Restrained Industrial** | ruhige Hierarchie und Lesefluss; feine Linien statt Kartengelände; zurückhaltender Signalton                                 | kein warmes Papier (kühles Neutral); Oxid statt Ziegel; Werkzeugdichte 12–14 px statt editoriale Luft | A liest sich wie ein Magazin; die Aufgaben sind ein Messplatz. E3, E10, E11                                   |
| **B · Engineering Workshop**  | technische Metadaten (Kennungen, Koordinaten, Maßstab); ausdrücklich als Arbeitsfläche markierte Bereiche; präsente Zustände | Chrome bleibt hell, Dunkel nur das Blatt; ein Oxid statt Bernstein + Plusrot; Kanten ≥ 3:1            | B verliert auf dunklem Grund die Lesequalität und braucht mehr Kontrast für dieselbe Information. E1, E7, E13 |
| **C · Light Industrial**      | helle, offene Flächen für den Einstieg; leichte Orientierung ohne Werkzeuglärm                                               | 4-px-Raster statt großzügiger Abstände; kein zweiter Akzent (Petrol); Tabellen statt großer Karten    | C nimmt dem Werkzeug die Dichte und der Marke die Farbe. E2, E8, E10                                          |

**Eigenständiger Kern von DS 2.0** — nichts davon kommt in A, B oder C vor:

1. Auswahl als Form (2 px Tinten-Outline) statt Farbe — löst B8 und den Konflikt mit der Plusleitung.
2. Zwei Rampen für dieselben Leiter — gemessen, nicht gefühlt (E7).
3. Ein Zahlengerüst (rechte Abschlüsse, Einheiten-Spalten, Mono-Kennungen) über Redaktion, Rechner und Planer hinweg — das Zusammenführen von B's Signalik und C's Lesequalität.
4. Zustandsgitter in der Werkzeugseite selbst — Freigabe an Bedienung, nicht an Palette.
5. Studienchrom als eigene, dunkle und beflaggte Ebene — der Vorschlag zeigt, dass er ein Vorschlag ist (E16).

Bildvergleiche (gleiche Route, vier Systeme, gleicher Viewport):

- Planer 1440×900: `lab/a-planer-1440x900.jpg` · `lab/b-planer-1440x900.jpg` · `lab/c-planer-1440x900.jpg` · `baseline/planer-1440x900.jpg` · `proposal/planer-1440x900.jpg`
- Startseite 1440×900: entsprechende Folge in `…/start-1440x900.jpg`
- Ratgeber 1440×900: `…/ratgeber-1440x900.jpg`
- Rechner 390×844 (Mobil): `…/rechner-390x844.jpg`

---

## 6. Offene Designentscheidungen

Freigabepflichtig, weil sie Produktsubstanz berühren. Empfehlung des Agenten ist genannt, entschieden wird nicht hier.

| #   | Punkt                                                                                                                                                                     | Empfehlung                                                                                             | Alternative                               | Auswirkung bei Entscheidung                                                           |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------- | ------------------------------------------------------------------------------------- |
| O1  | **Token-SSOT**: 320 Tokens, verteilt auf `globals.css` (186), `dark-engineering.css` (134), `tailwind.config.ts` und `lib/design-system/`; 114 davon ohne jede Verwendung | Ein semantischer Layer in `globals.css`, `de-*` wird auf diese Tokens gemappt, Konfig-Werte abgeleitet | Alles wie gehabt, DS 2.0 als dritte Insel | Ohne Klärung verdoppelt sich jede Korrektur; betrifft ~2 Dateien, aber jede Migration |
| O2  | **Dunkelblatt**: Option, Standard oder gar nicht                                                                                                                          | umschaltbar, hell als Standard                                                                         | dunkel als Standard im Planer             | Entscheidungsfolge: betrifft `PlannerInner`, React-Flow-Hintergrund, 4 Tests          |
| O3  | **Outfit bleibt Display-Schrift der Redaktion**                                                                                                                           | ja, nur Redaktion                                                                                      | Inter allein (eine Familie weniger)       | Ladegewicht −1 Font-Datei, Redaktion verliert Unterscheidung                          |
| O4  | **Statusleiste 28 px oder 32 px**                                                                                                                                         | 28 px (rastertreu, 12 px Text)                                                                         | 32 px (Touch-sicherer)                    | Planerhöhe, zwei Baseline-Tests                                                       |
| O5  | **Inspector andocken ab 1200 px statt 1280 px**                                                                                                                           | 1200 px (gewinnt 80 px Blattbreite)                                                                    | 1280 px wie heute (AGENTS-Regel)          | bricht mit dokumentierter Geometrie, `layout-geometry.spec.ts`                        |
| O6  | **Schnellnavigation mobil behalten**                                                                                                                                      | ja (44 px Ziele, ersetzt kein Menü)                                                                    | nur Kopf-Menü                             | betrifft `PageShell`, `mobile-views.spec.ts`                                          |
| O7  | **Maßband (Ruler) nur im Blatt und Rechner oder auch auf Ratgebern**                                                                                                      | nur dort, wo gemessen wird                                                                             | durchgängig                               | Neugewicht der Ratgeberseiten                                                         |
| O8  | **Fehler-Ansprache: „Zahl erwartet" vs. heutige Formulierungen**                                                                                                          | DS-2.0-Formulierung mit Feldnamen                                                                      | Bestandstexte unverändert                 | betrifft 3 Rechner, 8 Meldungen                                                       |
| O9  | **`//`-Kicker: entfernen (E15) oder Regel 2026-11 §3 lockern**                                                                                                            | entfernen                                                                                              | Regel ändern                              | Startseite, vier SiteSection-Köpfe, ein Baseline-Erwartungstest                       |

---

## 7. Konkreter Implementierungsplan

Voraussetzung: **visuelle Freigabe dieses Berichts und der Bilder aus §4.** Ohne sie beginnt Phase 2 nicht.

### Phase 2 · Grundlagen (1 Arbeitstag)

1. `app/globals.css`: DS-2.0-Tokens als semantischer Layer (`--surface-*`, `--text-*`, `--rule*`, `--edge`, `--selected`, `--hair`, `--wire-*`), `--oxide` bleibt; `de-*` auf diese Werte umstellen (O1).
2. `tailwind.config.ts`: Stufen auf 12·13·14·16·18·20·24·28·32, Radius 0/2/4, sechs benannte Z-Ebenen.
3. Typo-Helfer ergänzen/ändern: `.h1` 24/28/32, `.lead`, `.micro`, `.ui`; die 71 freien `text-[…]`-Größen und 56 Token-Referenzen im Markup in Rollen überführen (Aufstellung unter `umgehungen` in `token-inventory.json`), `text-md` und `text-[10px]` streichen.
4. Wächter ausweiten: Radius ≤ 4 px, `backdrop-filter`-Verbot, `text-[…]`-Budget, Kontrastskript in `npm run check` (O-Ton: `scripts/design/contrast-ds2.mjs` mit Exit-Code).

### Phase 3 · Bausteine (1–2 Arbeitstage)

1. `components/ui/{button,input}`: Rollen nach §2.6, `disabled` ohne `opacity`, Fokus als Outline.
2. Neueprimitive: `Chip` (Tonung+Form), `DataTable` (rechter Abschluss + Einheiten), `Toolbar`/`ToolGroup` (32 in 44), `StateGrid` für Tests/Doku, `Sheet` (Overlay mit einem Schattentyp).
3. Schattenklassen zusammenführen: `shadow-lg|md|sm|2xl` → `shadow-overlay` nur für Overlay, sonst Kante (B1).
4. `PageShell`-Varianten behalten (`article|tool|app`), Kopf 56/Brotkrumen 36/Maß 42 rem/Schiene 260/Fuß wie in §2.7.

### Phase 4 · Seiten (2–3 Arbeitstage, Reihenfolge nach Risiko)

1. **Rechner** (`/rechner/*`): Arbeitsblatt drei Kolumnen, Normreihe und Protokoll als Tabs, Zustandsgitter **nicht** ins Produkt übernehmen (Studienmittel). Rechenaufruf bleibt `voltageDropFor` — kein Eingriff.
2. **Ratgeber** (`/camper-elektrik/*`, `/guides/*`): Titelblock mit Nummerierung, Schiene sticky, Tabellenflucht, Grenzen/Warnung nach E17, `RichText` unverändert.
3. **Startseite**: `//`-Kicker → Nummern (O9), Werkzeug- und Guidekarten auf Tabellen-/Listengeometrie, Planvorschau bleibt `PlanPreview` (kein Screenshot).
4. **Planer** (`components/PlannerInner.tsx` + `components/planner/ui/*`): Leistenhöhen 48/44/28 (O4), Katalog 288, Inspector 320/352 (O5), Auswahl als Outline (E5), Dunkelblatt-Schalter (O2) mit Persistenz im UI-Store — Canvas-Geometrie und Routing-Engine bleiben unangetastet.

### Phase 5 · Nachweis und Rollout (1 Arbeitstag)

1. Screenshots neu erzeugen: `--series baseline` gegen den alten Stand (Archiv), `--series proposal` gegen den migrierten Stand; Delta-Betrachtung mit `pixelMarker.ts`-Konvention.
2. E2E: `tests/e2e/design-2.spec.ts` bleibt als Studienwächter, `visual-lab.spec.ts` bleibt unverändert,neu `visual-ds2.spec.ts` erst nach Freigabe (kein Snapshot-Churn vor der Entscheidung).
3. `npm run check` + Lighthouse-Budget (LCP ≤ 1,4 s, CLS 0 — Bestand: 99/1,213 s/0).
4. Dokumentation: `docs/DESIGN-SYSTEM-2.0.md` (Regeln), `docs/UI-BASELINE.md` (neue Zahlen), `docs/COMPONENT-REGISTRY.md` (neue Primitives), Vermerk in `docs/DESIGN-KONZEPT-2026-11.md` zur Kicker-Entscheidung.
5. Merge erst nach: visuellem Okay (§6 erledigt), grünem `npm run check`, grüner E2E-Matrix und Bestätigung, dass keine elektrische Rechnung, kein Routing und keine Validierung geändert ist (Diff-Prüfung `lib/cableSizing.ts`, `lib/electrical.ts`, `lib/validation/**`, `app/**/route*`).

**Aufwand gesamt:** 4–7 Arbeitstage, davon 3 in Phase 4. **Risiko:** am höchsten in Phase 2/3 (Token-Layer) — deshalb dort zuerst, und deshalb O1 als erster offener Punkt.

**Rollback:** jeder Phase-Schritt bleibt in einem eigenen, rücknehmbaren Commit; Tokens in `globals.css` sind ohne Markup-Änderung rückgängig zu machen, weil die Bausteine Rollen (`.h2`, `.field`) statt Rohklassen tragen.

---

## Anhang A: Prüfstand und Nachvollziehbarkeit

| Prüfen                            | Befehl                                                                                 | Stand bei Übergabe                                                                                                                                                                                        |
| --------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kontrastnachweis                  | `node scripts/design/contrast-ds2.mjs`                                                 | 60 Paarungen, 0 Verstöße                                                                                                                                                                                  |
| Token-Inventar (Grundlage von O1) | `node scripts/design/audit-tokens.mjs`                                                 | 320 Tokens Bestand, 114 ungenutzt, 23 wertgleiche Gruppen (22 zwischen Bestandsserien), 128 `text-[…]`-Nennungen, 51 Radien über 4 px                                                                     |
| Kapselungs-Wächter der Studie     | `npx vitest run app/design-2/ds2.test.ts`                                              | 9 Tests grün (Farbe im Markup, Blur/Radien/Ebenen, Token-Vollständigkeit, Routen im Inventar, Datenisolation, Evidence-Frische, Tafel ohne abgeschriebene Werte, Typo-Rampe)                              |
| Produkt-Token-Wächter             | `npx vitest run lib/designTokens.test.ts`                                              | 244 Tests grün                                                                                                                                                                                            |
| Volle Suite                       | `npx vitest run`                                                                       | 346 Dateien, 4 609 Tests grün, Coverage-Schwellen erreicht                                                                                                                                                |
| Statische Prüfung                 | `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm run typecheck:tests` | grün                                                                                                                                                                                                      |
| Vollständiger Prüflauf            | `npm run check`                                                                        | grün                                                                                                                                                                                                      |
| Statische Auslieferung            | `npx next build`                                                                       | Exit 0, alle fünf Studienrouten im Export                                                                                                                                                                 |
| Bildserien                        | `node scripts/design/capture-design-2.mjs --series baseline                            | lab                                                                                                                                                                                                       | proposal [--states]` | 16 + 48 + 36 = 100 JPEGs mit SHA-256 |
| E2E-Wächter der Studie            | `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=… npx playwright test tests/e2e/design-2.spec.ts` | 4 Szenarien grün (Projekt `desktop-1440`; die Projekte `tablet-768`, `mobile-375`, `touch-pixel5` überspringen wie in `visual-lab.spec.ts` üblich), 0 Fehler, kein Seitensprung in 5 Routen × 4 Viewports |

**Grenzen dieses Nachweises.** Die E2E-Suite prüft die Studie, nicht das Produkt: Der Bestand bleibt in seinen 31 Specs unangetastet und wurde in dieser Phase nicht erneut durchlaufen, weil kein Produktcode geändert ist (Diff-Prüfung in Anhang B). Die Beurteilung der Entwürfe ist damit nicht ersetzt — sie ist Sache der Freigabe (§ Freigabe).

## Anhang B: Änderungen im Repository

Neu:

- `app/design-2/` — isolierter Prototyp: `ds2.css`, `layout.tsx`, `page.tsx` (Systemtafel), `token-source.ts` (rechnet Werte und Kontraste aus dem Stylesheet), `prototype.tsx`, `[screen]/page.tsx`, `model.ts`, `chrome.tsx`, `screen-{start,ratgeber,rechner,planer}.tsx`, `home-content.ts`, `planner-data.ts`, `sheet-preview.tsx`, `ds2.test.ts`
- `scripts/design/capture-design-2.mjs` — dreiseriesige Screenshot-Matrix (baseline/lab/proposal) mit Zustands-Aufnahmen und Manifest
- `scripts/design/contrast-ds2.mjs` — WCAG-Nachweis aus dem Stylesheet
- `scripts/design/audit-tokens.mjs` — Token-Inventar und Umgehungszählung über den Quellbaum
- `docs/design-2/TOKEN-MAP.md` — Zuordnung Bestand → DS 2.0,Zuordnung auf Ebene der Tokens (Phase-2-Vorbereitung)
- `docs/design-2/PHASENPLAN-2-7.md` — Datei- für Datei-Plan der Phasen 2–7, bereit für das Okay
- `tests/e2e/design-2.spec.ts` — Kapselungs-, Inhalts-, Zustands- und Bestandschutz-Wächter
- `docs/design-2/` — dieser Bericht + `evidence/{baseline,lab,proposal}/*.jpg`, `evidence/*/capture-matrix.json`, `evidence/kontraste.json`, `evidence/token-inventory.json`

Geändert (eine Datei, ohne Produkt- oder Logikwirkung):

- `lib/seo/inventory.ts` — `DESIGN_2_PAGES` in `TECHNICAL_PAGES` (damit Export-Audit, Sitemap und Linkgraph die Studie als nicht-indexierbare technische Routen führen)

**Nicht verändert:** `app/globals.css`, `app/dark-engineering.css`, `tailwind.config.ts`, `app/visual-lab/**`, alle Produktseiten und -komponenten, `lib/cableSizing.ts`, `lib/electrical.ts`, `lib/validation/**`, `lib/routing/**`, `store/**`, `app/planer/**`, alle bestehenden Tests und Snapshots.

---

## Freigabe

Der Bericht endet hier. **Ich gebe dieses Designsystem nicht selbst frei.**

Für die Freigabe bitte ich um ein ausdrückliches, visuelles Okay auf Basis von §4 — konkret:

1. `/design-2/` (Systemtafel), `/design-2/start/`, `/design-2/ratgeber/`, `/design-2/rechner/`, `/design-2/planer/` im Browser ansehen (statischer Export, Port 3001),
2. die 36 Vorschlagsaufnahmen den 16 Bestands- und 48 Lab-Aufnahmen gegenüberstellen (§4),
3. die neun offenen Punkte §6 beantworten (mindestens O1, O2, O5),
4. und dann Phase 2 freigeben — oder Ablehnung/Punktänderung nennen, wonach ich diese Studie nachführe, ohne das Produkt anzufassen.
