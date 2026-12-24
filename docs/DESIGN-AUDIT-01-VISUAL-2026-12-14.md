# CAMP — Design-Audit 01 (visuell)

**Stand:** 2026-12-14 · Branch `arena/565ae6ef-camp`, Basis `dd89e189a9b853d8c18f4d17e9706113387da78d` · Repo `CAZE7/Camp`.
**Gegenstand:** alle 25 Inventarrouten plus `not-found` (55 Inventareinträge, davon 30 inhaltsgetriebene Seiten aus `lib/seo/content`, 16 davon über `/camper-elektrik/[slug]` und 3 über `/beispiele/[slug]`).
**Bindungsrichtung:** „Modern Classic Engineering“ — für Website-Seiten `docs/DESIGN-KONZEPT-2026-11.md` („Werkstattprotokoll“), für die Planer-App-Shell `docs/DESIGN-KONZEPT-2026-10.md`; Detailregeln in `docs/DESIGN-GUIDELINES-DOS-DONTS.md` und `docs/DARK-ENGINEERING-DESIGN-SYSTEM.md`.
**Methode:** Quell- und Token-Analyse (Komponenten, CSS-Tokens, Inventar, Type-Scale-Test). Kein Render möglich — siehe Abschnitt 7. Es wurde keine Datei außer dieser geändert; die Analyse ist rein lesend, keine Code-Änderung vorgeschlagen.
**Bezeichnungen:** Befund-IDs `V1`–`V13` (konsistente Referenz für die Priorisierung), Prioritäten `P0`–`P2`.

---

## 1. Seiteninventar

| Familie                   | Routen                                                                                                                                            | Shell / Template                                                                                                                                                   | Kopf- und H1-Behandlung                                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| A · Marketing & Editorial | `/`, `/camper-ausbau`, `/camper-elektrik` + 16 Slugs, `/beispiele` + 3 Slugs, `/heizung-daemmung` + `/diesel-standheizung`, `/wohnmobilzulassung` | `PageShell variant="article"`; 13 Seiten über `SeoPage` (H1 aus dem Inventar), `/` und `/camper-ausbau` mit eigenem Markup                                         | `h1.h1` (26 px → 32 px ab 768 px), Kicker darüber, Einleitung in `prose-measure` mit Trennlinie                                              |
| B · Guides                | `/guides`, `/guides/ausbau-fahrplan`, `/guides/camper-ausbauguide`, `/guides/holzausbau`                                                          | `PageShell variant="article"`, kein `SeoPage` — je eigene Seitenarchitektur                                                                                        | `.h1` auf Hub, Fahrplan und Holzausbau; Ausbauguide setzt `.h1` **innerhalb** einer Papier-Karte                                             |
| C · Rechner & Werkzeuge   | `/rechner` + `/batteriekapazitaet`, `/solaranlage`, `/spannungsabfall-12v`; `/elektrik-planung`; `/tools/dach`, `/tools/heizung`                  | Rechner-Hub und drei Rechner über `SeoPage`; `/elektrik-planung` als Artikel mit eingebettetem Widget; Dach und Heizung als `variant="tool"` mit React-Flow-Canvas | Rechner: `.h1` plus `RechnerLeiste` direkt unter der Einleitung. Werkzeuge: eigene Sub-Header-Leiste, teils `text-xl`/`text-2xl` statt `.h1` |
| D · Recht & Vertrauen     | `/impressum`, `/datenschutz`, `/ueber-12v-planer`                                                                                                 | `variant="article"` mit `container-page prose-measure`; Impressum und Datenschutz ohne `SeoPage`                                                                   | `h1.font-display text-2xl` (32 px flach, **nicht** `.h1`), `h2.text-base font-semibold` (14 px)                                              |
| E · Legacy-Adressen       | `/ueber-elektroplaner`, `/ueber-werft`                                                                                                            | Meta-Refresh plus sichtbarer Link, Canonical auf `/ueber-12v-planer/`; nicht im Sitemap-Index                                                                      | H1 „Weiterleitung: …“, bewusst kein eigener Inhalt                                                                                           |
| F · App & intern          | `/planer`, `/ki-assistent`, `/design-system`                                                                                                      | `/planer`: `variant="app"`, `h-dvh`, **kein** Site-Header/-Footer; `/ki-assistent`: `variant="tool"` mit Chat-Fallback; `/design-system`: interne Referenzansicht  | `/planer` und `/ki-assistent` mit sr-only-H1; `/design-system` mit H1 „DARK ENGINEERING DESIGN SYSTEM“                                       |
| Fehler                    | `not-found.tsx`                                                                                                                                   | `variant="article" center"`                                                                                                                                        | `.h1` plus Kicker „Fehler 404“, vertikal zentriert                                                                                           |

## 2. Familienbildung

**A — Redaktionelle Artikel (13× `SeoPage`).** Eine einzige Grammatik: Kicker (Topic-Label) → `h1.h1` → Einleitung mit Trennlinie → Abschnitte → FAQ-Akkordeon → `TrustBlock` → „Weiter im Thema“ → abschließende Planer-Karte. Das ist die stärkste Konsistenzachse des Projekts.

**B — Leitfäden (4× eigene Shell).** Gemeinsam: `.h1`, Trennlinie unter der Kopfzeile, „Alle Guides“-Rücklink, Endblock „Weiter …“. Differieren: Fahrplan mit festem Kapitel-Layout und Sticky-TOC, Holzausbau mit sechs `node-card`-Schritten, Ausbauguide als umschlossene Papier-Karte mit Scroll-Animation.

**C — Werkzeuge.** Zwei Unterfamilien mit bewusst anderem Ziel: die drei Rechner sind redaktionelle Seiten mit Widget (Artikel-Shell), Dach und Heizung sind vollflächige `tool`-Shells mit Canvas, KPI-Zeile und Onboarding.

**D — Recht/Über.** Eigene, ruhige Grammatik: `container-page prose-measure`, große H1, kurze Absätze, keine Karten — bewusst zurückhaltend.

**E/F — Randfälle.** Zwei Meta-Refresh-Adressen (kein Designgegenstand), `/planer` als App-Shell mit eigenem Chrom, `/design-system` als interne Referenz (noindex), `/ki-assistent` als nahezu leerer Platzhalter mit Hinweistext.

## 3. Konkrete Inkonsistenzen

**V1 · Zwei Kicker-Grammatiken — `//` auf vier Routen.** Auf `/` (5 Vorkommen), `/guides` (4), `/guides/holzausbau` (3) und `/guides/ausbau-fahrplan` (1) stehen Kicker als „TECHNISCHE PRAXIS // CAMPER-AUSBAU“, „RATGEBER // ÜBERSICHT“, „SECHS SCHRITTE // 01—06“. Die 13 `SeoPage`-Seiten rendern denselben Kicker (`components/seo/SeoPage.tsx:135`) mit schlichtem Topic-Label ohne Separator. Je nach Familie entsteht also ein anderes Kicker-Vokabular. Die Bindungsrichtung listet „Dekorative `//`-Kicker in Versalien“ ausdrücklich als Anti-Referenz (§3, Zeile 95). _Einordnung:_ Das Konzept ist mit Stand 2026-11-02 als „Konzept, keine Code-Änderung“ deklariert — dies ist eine dokumentierte, noch nicht übernommene Regel, kein Einzelfehler.

**V2 · Hierarchie-Inversion auf der Ausbauguide.** `app/guides/camper-ausbauguide/page.tsx:55` setzt die H1 auf `.h1` (26 px mobil), die H2s auf `text-2xl` (32 px, Zeilen 61, 78, 143 …) und die H3s auf `text-xl md:text-2xl` (24 px → 32 px, Zeile 86). Folge: Auf schmalen Viewports sind Abschnittsüberschriften **größer als die Seitentitelzeile**; ab 768 px sind H1, H2 und H3 gleich groß (je 32 px). Derselbe Fehler ist auf `/guides`, `/guides/ausbau-fahrplan` (H1 `.h1`, H2 `.h2` = 20 px) und `/guides/holzausbau` (`h2.font-display text-lg` = 20 px) nicht vorhanden.

**V3 · Überschrift als Kicker-Label auf dem Ausbau-Fahrplan.** Sieben `h3` tragen `className="kicker …"` (`app/guides/ausbau-fahrplan/page.tsx:41, 45, 51, 60, 72, 79, 107`): „Ziel“, „Warum jetzt?“, „Werkzeug & Material“, „Schritt für Schritt“, „Zusatzinfo“, Vergleichstitel, „Kaufhilfe“. Ein `h3` ist damit auf 12 px Uppercase-Setzung reduziert — kleiner als der 14–16 px-Fließtext, den er einleitet. Gleichzeitig ist Zeile 45 mit `text-moss` die einzige Überschrift der Seite, die nicht im Oxid-Ton steht; `--moss` ist als `--ok` definiert (`globals.css:141`), also die Erfolgs-/OK-Farbe, und wird hier dekorativ als zweite Akzentfarbe verwendet.

**V4 · Nicht-kanonische H1-Maße.** `.h1` ist 26 px mobil und 32 px ab 768 px (`globals.css:495–525`). Abweichungen: `/impressum` und `/datenschutz` (`h1.font-display text-2xl`, 32 px flach), `/tools/heizung` (`text-2xl`, 32 px flach), `/tools/dach` (`text-xl md:text-2xl`, also 24 px mobil). 24 px ist in der dokumentierten Skala (DOS-DONTS §2: 12/13/14/16/20/26/32 px) nicht enthalten; die Utility-Skala in `tailwind.config.ts` kennt dafür 24 px (`xl`). Die beiden Listen widersprechen sich damit bereits auf Dokumentationsebene.

**V5 · Abschnittsüberschriften der Rechtsseiten auf Body-Größe.** Impressum und Datenschutz setzen `h2 className="text-base font-semibold"` (14 px). Damit liegt die Abschnittsebene auf derselben Textgröße wie der Fließtext; die Hierarchie trägt allein das Gewicht. Auf allen Redaktionsseiten ist dieselbe Ebene `.h2` (20 px, Outfit, `-0.01em`). Zusätzlich fehlt auf diesen Seiten der Trenner unter jeder Überschrift, den die Redaktionsseiten uniform einsetzen.

**V6 · Kicker als Formular-Label in den Werkzeugen.** `/tools/dach` bekleidet vier Formular-/Statuslabels mit `kicker` (`Label className="kicker …"`, Zeilen 263, 291, 350, 369), `/tools/heizung` fünf Kartenüberschriften (`CardTitle className="kicker …"`, Zeilen 253, 303, 385, 430, 489). Der Kicker ist damit doppelt belegt: einmal als Abschnittsmarker (SiteSection, Redaktionsseiten), einmal als Feld- bzw. Kartenlabel. Sichtbar wird das als identische Typografie für „Fahrzeug Modell“ und für einen Kapitelkicker.

**V7 · Zwei Kopf-Schemata innerhalb derselben `tool`-Variante.** `/tools/dach` platziert H1, Rücklink und „← Zurück“ in einer Sub-Header-Leiste mit vertikaler Trennlinie, daneben die Solar-KPI. `/tools/heizung` setzt die Rücklinkzeile als eigenen Block, H1 und Unterzeile in `max-w-3xl`, darunter einen sticky horizontal scrollenden Kapitel-Navigator. Beide Seiten sind `PageShell variant="tool"`; der Kopf ist dennoch nicht austauschbar.

**V8 · Eigenes Typografie-System im Ladebooster-Vergleich.** `app/ladebooster-vergleich.css` (1.216 Zeilen, 59 `font-size`-Deklarationen, eine `clamp()`-Regel) führt eine eigene Skala: 33 Deklarationen unter 0,8 rem, darunter 0,58 rem (≈ 9,3 px), 0,6 rem (9,6 px) und 0,62 rem (9,9 px). Betroffen sind Geräte-Rangliste, Vergleichs-Labels und die Kurzentscheidung. Das verletzt die 12-px-Untergrenze (DOS-DONTS §2) und die Regel „Skala statt Fluid — keine `clamp()`-Sonderwege“ (Zeile 114: `clamp(1.6rem, 4vw, 2.15rem)` für die Ampere-Anzeige). Die Seite nutzt die Tokens korrekt (`--lb-*`-Aliase auf `--surface-panel`, `--oxide`, `--soot`); der Umstand, dass hier ein zweiter Stilblock existiert, ist für sich genommen kein Fehler.

**V9 · Unter-12-px-Text im Planer.** `components/planner/ui/VerificationSeal.tsx:261, 267` rendert `text-[10px]` (Zertifikat-Hash, Engine-Version, nicht angewandte Regeln), `WarningCenter.tsx:836` ein `text-[11px]`-Chip („N× gleichartiger Hinweis“). DOS-DONTS §2 nennt ausdrücklich „auch nicht in Statusleiste und Etiketten“. Auf den indexierbaren Website-Seiten kommt kein Text unter 12 px vor; die 51 Vorkommen verteilen sich auf Planer-Komponenten, die interne Referenzseite (`app/design-system/page.tsx`, `text-[11px]`, noindex) und die Storybook-Blueprints (nicht ausgeliefert).

**V10 · Schatten als Struktur.** `app/guides/camper-ausbauguide/page.tsx:480` gibt dem statischen CTA-Block `shadow-lg`; `DachPanel.tsx:33, 133` setzt `shadow-xl` auf zwei Karten, die als Canvas-Overlay schweben. Die Richtung erlaubt „transparente Schatten für Höhe“, verbietet „weiche Schlagschatten als Struktur“ (§3, Zeile 103). Für die schwebenden Overlays ist die Lesart vertretbar, für den CTA-Block im Fließtext nicht — dort konkurriert der Schatten mit der 1-px-Kante, die das System sonst überall verwendet.

**V11 · Scroll-getriebene Animation trotz ausdrücklichem Ausschluss.** `app/guides/camper-ausbauguide/RoadTripAnimation.tsx` bindet eine GSAP-Timeline mit `ScrollTrigger` (`scrub: 2`, `snapTo` über alle H2/H3) und `motionPath`; beim Durchlaufen von Kapiteln wird zusätzlich per `gsap.to(..., { scale: 1.2, yoyo: true })` skaliert. §3 (Zeile 97) schließt „Parallax, Scroll-Hijacking, Animationen beim Scrollen“ aus; zulässig ist „ein Auftritt beim ersten Laden“. Positiv zu vermerken: der Reduced-Motion-Pfad ist doppelt abgesichert (`matchMedia` im Code plus CSS-Kill-Switch `.road-trip-animation .road-trip-camper { opacity: 0 !important }`), und die Ladezeit wird durch `dynamic(..., { ssr: false })` mit reservierter Fläche abgesichert.

**V12 · Formensprache der Status-Glyphen.** Runde Status-Badges (`rounded-full`, 6×6 px) auf `/guides/camper-ausbauguide` (zweimal) und am Info-Trigger von `/tools/heizung` sowie als Node-Handles im Canvas stehen neben dem durchgängig eckigen Vokabular (4 px Radius, 2-px-Statusleiste unter `.node-card::before`). Als Icon-Form ist die Ausnahme unter dem „Farbe + Form“-Prinzip der DOS/DON'TS verteidigbar; sie ist aber nirgends als Ausnahme dokumentiert, und im Planer werden Statusanzeigen stattdessen als eckige Leiste geführt.

**V13 · Doppelte Farbnamen, ein Akzent.** `--copper`, `--copper-deep` und `--oak` sind Aliase auf `--oxide` (`globals.css:138–140`). `text-copper` (30×) und `text-oxide` (49×) bezeichnen daher dieselbe Farbe. Kein sichtbarer Fehler, aber zwei Vokabulare für dieselbe Rolle — auf `/guides/ausbau-fahrplan` ist `text-oxide` die aktive Navigationsfarbe, während dieselbe Seite intern `text-copper` nutzt.

## 4. Positive Beispiele

1. **Eine Seitenbasis statt 25 Eigenbauten.** `PageShell` trägt Kopf, Brotkrume, Haupt- und Fußbereich für alle Varianten; die Dateikommentare dokumentieren die vorherige Zersplitterung (fehlende Füße, leere Bänder, wechselnde Lesekante). Auf 25 Routen identischer Chrome, inklusive sticky `h-12`-Kopf und Burger unter `sm`.
2. **Durchgesetzte Redaktionsgrammatik.** `SeoPage` erzwingt auf allen 13 Seiten dieselbe Sektionsfolge (Annahmen/Grenzen → Quellen → FAQ → TrustBlock → „Weiter im Thema“ → Planer-Karte). Das ist der klarste Hebel gegen Drift und erklärt, warum diese Seiten trotz langer Inhalte gleich wirken.
3. **Eine Quelle für Überschriften und Metadaten.** H1, Titel und Beschreibung kommen aus `lib/seo/inventory.ts`; der Export-Audit vergleicht sichtbare H1 und Metadaten mit dem Inventar. Keine zweite Zeichenkette, kein Abstimmungsproblem.
4. **Ein Abschnittskopf.** `SiteSection` bündelt Kicker + `h2.h2` + Lead + Stempel (`aside`) inklusive Ankerlogik (`${id}-heading`, `scroll-mt`). Genau der Baustein, dessen Fehlen auf `/tools/dach` und `/tools/heizung` auffällt.
5. **Token-Disziplin im Planer.** `.node-card` (1-px-Kante, 4 px Radius, 2-px-Statusleiste, ausgewählt = 2-px-Outline plus 4-px-Oxid-Halo statt Farbwechsel), `.warn-card` (4 px, Text + Symbol + Ton), `.measure` und `.font-mono` mit `tabular-nums`. Die Entscheidung, Oxid nicht als Auswahlrahmen zu nutzen (1,08:1 zur Plus-Leitung), ist dokumentiert und nachvollziehbar.
6. **Bewusster Scope-Schnitt der Schrift.** `.planner-shell` setzt `--font-display` lokal auf Inter zurück (`globals.css:1455–1458`), weil „im Planer alles UI“ ist; Website-Headlines bleiben Outfit. Das ist genau die Art expliziter Ausnahme, die an anderer Stelle fehlt.

## 5. Problematische Seiten (Rangfolge)

1. **`/guides/camper-ausbauguide/`** — drei Auffälligkeiten gleichzeitig: H2 ≥ H1 (V2), `shadow-lg` auf statischem Block (V10) und scroll-getriebene Animation (V11). Zudem zwei ineinanderliegende Oberflächen (Papier-Karte plus vollflächige Animation links).
2. **`/camper-elektrik/ladebooster/`** — zweiter Typo-Fremdbody mit Werten bis 9,3 px (V8); optisch das dichteste Blatt der Auslieferung.
3. **`/guides/ausbau-fahrplan/`** — H3 auf Kicker-Größe (V3) plus Grün als Überschriftsfarbe; trotz korrekter H1/H2-Hierarchie wirkt die Kapiteltypografie hier am wenigsten „klassisch“.
4. **`/tools/heizung` und `/tools/dach`** — gleiches Shell-Label, zwei Kopf-Schemata (V7); Kicker doppelt belegt (V6); Dach zusätzlich 24-px-H1 (V4) und `shadow-xl`.
5. **`/impressum` und `/datenschutz`** — H1 32 px flach, H2 auf 14 px (V4, V5). Funktional korrekt, aber der einzige Ort, an dem Überschriftenhierarchie und Abstandsrhythmus von der Linie abweichen.
6. **`/planer`** — bewusst abweichend (App-Shell), aber die 10/11-px-Labels (V9) und die `rounded-lg`-Dialogflächen liegen außerhalb der 4-px-Regel.
7. **`/ki-assistent`** — nahezu inhaltsleerer Platzhalter mit Hinweistext; visuell ein leeres Werkzeug-Blatt ohne eigenen Gestaltungsauftrag.

## 6. Priorisierte Verbesserungen

**P0 — Bindungskonflikt, geringer Aufwand**

- `//` aus den vier Routen entfernen oder als bewusste Ausnahme im Konzept dokumentieren (V1). Rein textlich, keine Layoutänderung.
- Ausbauguide: H2 auf `.h2` (20 px) bzw. `text-xl` setzen, H3 unter 24 px halten (V2). Einzeilige Änderung in zehn JSX-Stellen.

**P1 — Hierarchie und Lesbarkeit**

- Ausbau-Fahrplan: `kicker` aus `h3` entfernen, stattdessen eigene `h3`-Variante mit 16–20 px; `text-moss` durch Oxid ersetzen (V3).
- Ladebooster: Skala auf mindestens 12 px normalisieren, `clamp()` durch eine Skalenstufe ersetzen oder begründen (V8).
- Planer: 10 px in `VerificationSeal` und 11 px in `WarningCenter` auf 12 px anheben (V9).
- Rechtsseiten und Werkzeuge auf `.h1`-Maß ziehen (V4), H2 auf `.h2` (V5).

**P2 — Konsistenz und Nachhaltigkeit**

- Schatten-Regel schriftlich festlegen (nur Overlays und Popovers, keine Schatten auf statischen Karten) und den CTA-Block entschärfen (V10).
- Scroll-Animation entweder als dokumentierte Ausnahme führen oder auf den einmaligen Auftritt reduzieren (V11).
- `text-copper`/`text-oxide` sowie `--copper`/`--oak` auf einen Namen zusammenführen (V13).
- Status-Glyphen als bewusste Ausnahme („Kreis = Status“) in den Guidelines verankern (V12).

## 7. Fehlende visuelle Evidenz

Es wurden keine neuen Screenshots erzeugt. Der Stand ist ein Chromium-158-Binary aus `@sparticuz/chromium`, das `--version` ausgibt; jeder Headless-Render (Screenshot wie `--dump-dom`) bricht nach Timeout ab, mit `ANGLE Display::initialize error … Vulkan`, `eglInitialize failed` und Zygote-Fehlern. Installationswege für Systembibliotheken sind gesperrt (kein Root, HTTPS zu Debian- und Playwright-CDN blockiert). Daher:

- **Bestehende Baselines** liegen als PNGs unter `tests/e2e/visual.spec.ts-snapshots/` und `tests/e2e/visual-de-pixel.spec.ts-snapshots/` vor (je Route Licht/Dunkel × 375/768/1440). Pixel-Inhalt ist in dieser Sitzung nicht lesbar; `identify` lieferte nur Geometrie (z. B. `route-start-light-desktop-1440` 1440×2775, `route-impressum-light-desktop-1440` 1440×1264). Höhen über 900 px zeigen Vollseiten-Captures für `/` und `/impressum`.
- **Nicht verifiziert:** ob `.h1` mit 26 px mobil tatsächlich so rendert; ob die 9,3-px-Labels im Ladebooster-Block lesbar bleiben; ob `shadow-lg` am CTA-Block im Hell-Modus als „weich“ empfunden wird; ob die Oxid-Töne im Dunkel (`#e2885f`) auf `--surface-panel` die 4,5:1-Schwelle halten. Letzteres ist nur durch den Token-Test `lib/designTokens.test.ts` abgedeckt, nicht für den konkreten Seitenkontext.
- **Nicht abgedeckt:** Hover-, Fokus- und `prefers-reduced-motion`-Zustände; 375-px-Layouts außerhalb der vorhandenen Snapshots; `/planer` mit aufgeklapptem Inspector-Slide-over (< 1280 px).

Falls die Lücke geschlossen werden soll: maximal zehn gezielte Captures wären ausreichend — Ausbauguide mobil (H1/H2-Verhältnis), Ausbau-Fahrplan-Kapitel (H3-Behandlung), Ladebooster-Kurzentscheidung, Heizlast-Kopf plus Sticky-Nav, Impressum, Planer-Verifikationsseal, Design-System-Seite, Chat-Fallback. Keine der vorhandenen Aufnahmen wäre doppelt.

## 8. Gesamtbewertung

**3,0 von 5.**

Das Fundament ist solide und in der Redaktion sehr konsistent: eine Seitenbasis, ein Inventar als einzige Quelle, ein erzwungenes Sektionsraster, konsequente Tokens und eine nachvollziehbare Typo-Skala. Diese Seiten wirken wie aus einer Hand — das ist die Stärke, die man zuerst schützen sollte.

Die Abweichungen konzentrieren sich auf zwei Stellen: die **Leitfaden-Familie** (falsche Größenrelation auf der Ausbauguide, H3-als-Kicker, Scroll-Animation trotz Anti-Referenz) und den **Ladebooster-Vergleich** (eigenes Typografiesystem mit Werten unter der Lesbarkeitsgrenze). Beide sind lokalisierbar und ohne Strukturbruch behebbar; keines ist ein Grund, das Gerüst umzubauen. Im Planer bleibt die Spannung zwischen App-Ergonomie (10/11 px, Overlay-Schatten) und der 12-px-Regel bestehen — hier ist weniger ein Fehler als eine ungeschriebene Ausnahme.

**Nicht** als Mangel zu werten: die bewusst bildfreie Startseite (testverankert), das Fehlen von Header/Footer auf `/planer` (testverankert), die 26-px-H1 mobil (in DOS-DONTS §2 ausdrücklich vorgesehen) und fehlende Fotografie (P2, im Konzept als offen deklariert).
