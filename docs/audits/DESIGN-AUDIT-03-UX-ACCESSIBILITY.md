# CAMP – DESIGN AUDIT 03: UX, Accessibility & Responsive Qualität

**Prüfgegenstand:** Quellcode und vorhandene Prüfbelege im Repository `CAZE7/Camp`  
**Datum:** 14.12.2026  
**Zielstandard:** WCAG 2.2 AA  
**Prüfmodus:** Read-only-Audit. In diesem Audit wurden keine Browserläufe, Builds oder Tests gestartet. Die Aussagen sind daher entweder Codebefunde oder ausdrücklich als vorhandene, dokumentierte Belege gekennzeichnet; sie sind keine aktuelle Bestätigung des Laufzeitverhaltens. Die angeforderte Auditdatei ist die einzige neu angelegte Datei.

## Kurzfazit

Camp hat im Planer eine ungewöhnlich breite UX-Testbasis: eigene Tastatur-, Touch-, Geometrie-, Überlappungs-, Canvas-A11y-, Kontrast- und Screenshot-Tests sowie eine dedizierte axe-Stufe in CI. Das ist ein starkes Fundament und belegt gezielte Arbeit an echten Fehlern (z. B. mobilen Panel-Überläufen, erreichbaren Aktionen und Touch-Zielen).

Die größte verbleibende Qualitätslücke ist **Abdeckung statt fehlender Technik**: Das allgemeine axe-Gate prüft zehn exemplarische URL-Einträge; für Planer-Blätter/Werkzeugmenü und eine Dark-Mode-Stichprobe gibt es zusätzliche Zustandsläufe. Das ist mehr als nur ein Initialzustand, deckt aber nicht alle Routen und Zustände ab. WCAG 2.2-Tags sind im allgemeinen Gate nicht aktiviert. Viele vorhandene URLs, Farb-/Darstellungsvarianten und interaktive Zustände sind damit nicht automatisiert auditiert. Der Planer-Canvas besitzt einen separaten Scan, aber auch dieser ist kein Ersatz für Screenreader- und manuelle Tastaturprüfung. Die Website-Mobile-Navigation hat keinen erkennbaren Escape-Schließpfad; das ist eine mögliche UX-Verbesserung, nicht automatisch ein WCAG-Verstoß. Ein globaler Skip-Link ist vorhanden; sein Laufzeitverhalten ist nicht mit Playwright belegt. Der große Planer ist erwartungsgemäß eine komplexe Desktop-Anwendung, aber mobile Informationsarchitektur blendet zugleich Funktionen als „Am Desktop verfügbar“ aus; Umfang und Alternativweg müssen für Einsteiger klarer erklärt werden.

## 1. UX-Bewertung je Seitenfamilie

| Seitenfamilie / repräsentative Routen | Bewertung aus dem Quellcode | Beleg / Einschränkung |
|---|---|---|
| Marketing- und Einstiegsseiten (`/`, `/camper-ausbau/`, `/ueber-*`, `/wohnmobilzulassung/`) | **Gut angelegt, axe-Abdeckung lückenhaft.** Gemeinsame Shell, Hauptnavigation, mobile Navigation, Haupt-CTA und Footer fördern Orientierung. Für die meisten Einzelseiten fehlt ein eigener axe-Lauf; ausgewählte Routen sind visuell und funktional in anderen E2E-Specs vertreten. | `components/brand/PageShell.tsx`, `components/brand/SiteHeader.tsx`; `tests/e2e/a11y.spec.ts` scannt `/`, nicht alle Marketing-Routen. Start-CTA wird laut `tests/e2e/mobile-geometry.spec.ts` bei 375/768/1440 geprüft. Lauf nicht in diesem Audit ausgeführt. |
| Wissen, Guides, Themencluster (`/camper-elektrik/*`, `/guides/*`, `/heizung-daemmung/*`) | **Konsistente Basis, große Routenvielfalt nur exemplarisch geprüft.** Breadcrumbs sind in `PageShell` optional; Mobil wird laut Kommentar nur die letzte Breadcrumb-Ebene gezeigt. Inhalte mit langen Tabellen, FAQ und Rechnern benötigen eigene Prüfungen. | `components/brand/PageShell.tsx`, `components/seo/Breadcrumbs*`; axe-Stichproben `/camper-elektrik/`, `/camper-elektrik/kabelquerschnitt/`, `/camper-elektrik/ladebooster/`. Keine vollständige Route-Coverage im Test. |
| Rechner und Tools (`/rechner/*`, `/tools/dach/`, `/tools/heizung/`) | **Funktional fokussierte Familie; Formularzustände und mobile Lesbarkeit nicht flächendeckend abgedeckt.** Der axe-Test nimmt Dach, Heizlast und Spannungsabfall als Stichproben. Fehler-/Erfolgskommunikation, Invalid-Eingaben und State-Transitions über alle Rechner sind nicht durch diesen Gate-Scope garantiert. | `app/rechner/**/page.tsx`, `app/tools/{dach,heizung}/page.tsx`; `tests/e2e/a11y.spec.ts`. Für jedes Tool separat sichtbare Labels, Fehlerverknüpfung und 200%-Zoom manuell verifizieren. |
| Elektrikplaner (`/planer/`, `/elektrik-planung/`) | **Komplexeste, am besten getestete Familie; Restrisiko bleibt hoch wegen Kritikalität und Komplexität.** Mobile Shell verwendet Ansichten/Tabs statt verkleinerter Desktop-Spalten. Viele Touch- und Tastaturabläufe sind explizit getestet. Auf Smartphone gibt es nach Tests Bereiche/Funktionen, die bewusst nicht angeboten werden („Am Desktop verfügbar“); das ist ein Funktionsumfangsentscheid, der transparent sein muss. | `components/planner/ui/PlannerPhoneShell.tsx`, `components/planner/ui/PlannerMenubar.tsx`, `tests/e2e/planner-keyboard.spec.ts`, `touch.spec.ts`, `responsive.spec.ts`, `mobile-geometry.spec.ts`, `controls-overlap.spec.ts`, `planner-canvas-a11y.spec.ts`. In `a11y.spec.ts` ist `.react-flow` im Shell-Scan ausgeschlossen und separat behandelt. |
| Rechtliche Seiten (`/impressum/`, `/datenschutz/`) | **Gemeinsame Shell, aber keine eigene axe-Stichprobe im aktuellen Testarray.** Lange Rechtstexte sind auf schmalen Displays und bei Zoom auf Lesbarkeit/Linkumbrüche zu prüfen. | `app/impressum/page.tsx`, `app/datenschutz/page.tsx`, `PageShell`; Visual-Snapshots dokumentieren Impressum, aber Snapshot allein ist kein Accessibility-Test. |
| Chat/KI (`/ki-assistent/`) | **Besondere Fehler- und Offlinezustände relevant; eigene Route nicht in axe-PAGE-Liste.** Chat-Eingabe, Lade-/Fehler-/Antwortstatus müssen mit Screenreader nachvollziehbar sein. | `app/ki-assistent/page.tsx`, `components/Chat.tsx`, `components/chat/ChatWindow.tsx`, `ChatUnavailable*`; keine Chat-Zustandsabdeckung aus dem geprüften E2E-Inventar nachgewiesen. |
| Design-System (`/design-system/`) | **Entwicklungs-/Showcase-Seite, nicht gleichwertig abgedeckt.** Falls öffentlich erreichbar, gehört sie in Route-Audit oder muss als nicht-produktive Seite gekennzeichnet/ausgeschlossen sein. | `app/design-system/page.tsx`; nicht in `tests/e2e/a11y.spec.ts` enthalten. |

## 2. Responsive Befunde

### Vorhandene Belege und Testgrenzen

- `playwright.config.ts` definiert Projekte **1440×900**, **768×1024**, **375×812** und Pixel-5-Touch-Emulation. Die Testarchitektur prüft damit nicht eigenständig die verlangten konkreten Breiten **1024** und **390**. Manche einzelne Specs setzen eigene Breiten, z. B. `mobile-geometry.spec.ts` dokumentiert 375×667, 393×852 und 852×393; `rendered-contrast.spec.ts` erwähnt Messungen bei 375/768/1024/1440. Diese Belege sind einzelne Spezialmessungen und keine konsistente vollständige Responsive-Matrix.
- Vorhandene mobile Screenshots/Messbelege liegen unter `docs/qa/m12/` (u. a. 375, 320, Querformat 640×320, 768 und 1440) sowie `docs/design-2026-11/verifikation/` (375/768/1440 hell/dunkel). Das Audit hat sie nicht visuell geöffnet/neu vermessen.
- Historische Messwerte in `docs/qa/M12-UI-RETTUNG-2026-10-14.md` belegen zuvor behobene Fehler: Toolbar-Overflow, Menüdarstellung außerhalb des Fensters, kollidierende Status-/Aktionselemente und aus dem Bild ragende mobile Panels. Der Bericht führt konkrete damalige Messungen und Fixes an; das ist **historischer Nachweis**, keine aktuelle Regression-freie Aussage.

### Familienübergreifende Bewertung

| Breite | Code-/Testbefund | Risiko |
|---|---|---|
| 1440 px | Desktop-Projekt und zahlreiche Planer-Geometrietests. Planer mit drei Spalten ist bewusste Desktop-Informationsarchitektur. Allgemeine Content-Seiten haben Snapshot-Abdeckung für zentrale Routen, nicht für alle. | Mittleres Restrisiko: lange Seiten, Dialoge und verschiedene Themes/Zustände nicht in allen Routen visuell oder funktional geprüft. |
| 1024 px | Kein Standardprojekt bei 1024. Historische M12-Berichte messen einzelne Elemente dort; die Breakpoint-Definition des Planers nennt 768–1279 Tablet-Verhalten. | **Hohe Abdeckungslücke** an einem realistischen kleineren Laptop-/Querformat-Breakpoint: Spaltenverteilung und erreichbare Aktionen nicht durch ein eigenes Suite-Projekt abgesichert. |
| 768 px | Dediziertes Tablet-Projekt und Tests für den Wechsel der Bereiche, Wasserplan-Zugang und Mindesthöhe von Controls. | Gute gezielte Planerabdeckung; allgemeine Seitenfamilien sowie 200%-Zoom und Querformat weiterhin nicht systematisch. |
| 390 px | Keine dedizierte Projektbreite; ein Geometriekommentar verweist auf 393×852 als Einzelmessung. | **Mittlere Lücke** zwischen 375 und 393; keine verlässliche Aussage für 390 px bzw. Notch-/Safe-Area-Verhalten. |
| 375 px | Mobiles E2E-Projekt, Touch-Emulation, Overflow-, Panel- und Menütests, visuelle Baselines. | Beste Smartphone-Abdeckung. Chromium emuliert weder echte Fingerfläche noch iOS-Adressleisten, Safari, dynamische Viewporthöhe oder OS-Zurück-Gesten (`docs/E2E-TESTS.md`). |

**Komplexe Werkzeuge:** Diagrammfläche, Sidebar und Inspector sind nicht einfach geschrumpft, sondern werden laut Tests auf mobilen Geräten in einzelne Ansichten/Blätter aufgeteilt. Das ist eine sinnvolle Smartphone-Einschränkung, sofern alle kritischen Aufgaben weiterhin erreichbar sind. Für einzelne Optionen gibt es explizit einen Abschnitt „Am Desktop verfügbar“ in `PlannerPhoneShell.tsx`; Produkttext sollte erklären, welche Aufgaben dort fehlen und wo/wie man sie fortsetzt. Der vorhandene Test prüft den Wechsel bestimmter Ansichten, aber keinen vollständigen Feature-Paritätskatalog.

**Konkrete visuelle Aussagen zu Abgeschnittenem/Unleserlichem:** In diesem Durchgang keine neuen Laufzeitmessungen durchgeführt; daher keine Behauptung, dass die aktuellen Seiten bei 1024/390 px abgeschnitten sind oder überlaufen. Historische M12-Befunde sind als behoben dokumentiert und dürfen nicht als aktueller Defekt fehlzitiert werden.

## 3. Accessibility-Befunde

### Positiv belegt

- `PageShell` rendert ein `<main id="main">`; die Hauptnavigation verwendet ein benanntes `<nav>`. `SiteHeader` weist für den aktiven Haupt- und Mobil-Link `aria-current="page"` aus.
- Mobiler Menütoggle hat dynamischen Namen, `aria-expanded`, `aria-controls`; Ziele sind `min-h-11` (44 px). Aktive Links sind nicht nur farblich anders, sondern zusätzlich typografisch/mit Fläche bzw. Unterstrich dargestellt.
- Planer-Menüs implementieren laut `PlannerMenubar.tsx` Escape-Schließlogik; E2E/Unit-Tests prüfen bei Planer-Hilfe Fokuswechsel, Tab-Falle und Fokuswiederherstellung. Planer-Toolbar-Tests sichern ebenfalls Escape und Rückgabe zum Auslöser.
- `tests/e2e/planner-canvas-a11y.spec.ts` prüft Accessible Names, Rollen/Deskriptionen der Bauteile und Anschlussflächen, axe-Regeln inkl. `wcag22aa` sowie Tastaturzustände. `tests/e2e/rendered-contrast.spec.ts` misst berechnete Darstellung tatsächlicher Canvas-Leitungen statt nur Tokenwerte.
- Touch-Zielgrößen werden für Planer-Navigation explizit auf 44×44 px geprüft (`tests/e2e/touch.spec.ts`). `tests/e2e/controls-overlap.spec.ts` und `mobile-geometry.spec.ts` prüfen Sichtbarkeit/Überlappung bestimmter Zustände.

### Befunde und Einschränkungen

1. **Website-Mobilnavigation: Escape-/Fokusverhalten nicht getestet – UX-Verbesserung.** `components/brand/SiteHeader.tsx`: Menü wird per Toggle oder Link-Klick geschlossen; ein Escape-Handler ist nicht implementiert. Als Disclosure (nicht Dialog/ARIA-Menü) muss es nicht zwingend Escape unterstützen. Ein Test für Tastaturbedienung, Toggle-Zustand, Escape-Verhalten (falls ergänzt) und Linknavigation fehlt. Kein bestätigter WCAG-Verstoß.
2. **WCAG-2.2-Abdeckung des allgemeinen axe-Gates ist unvollständig – hohe Priorität als Prozessrisiko.** `tests/e2e/a11y.spec.ts` bindet nur `wcag2a/aa` und `wcag21a/aa` ein. Nur der separate Canvas-Scan führt `wcag22aa`. Insbesondere 2.5.8 (Target Size Minimum) wird damit nicht routenweit durch axe überwacht. Eine 44-px-Messung im Planer ersetzt weder die 24-px-WCAG-2.2-Mindestanforderung für andere Controls noch deren Ausnahmenprüfung.
3. **Gate deckt nur 10 URL-Stichproben, nicht alle öffentlich vorhandenen Routen – hohe Priorität.** Das Testarray zählt selbst Beispiele/Repräsentanten auf. Rechner-Unterseiten, Legal-, Chat-, Guide-, Dach-/Heizungs-Unterseiten und weitere Content-Routen sind nicht alle im Gate. Die dokumentierte „36 Läufe, 0 kritische/schwere Verstöße“ in `docs/E2E-TESTS.md` ist ein historisches Ergebnis von 9 Seiten × 4 Viewports, nicht ein aktueller vollständiger Routen- oder Zustandsnachweis.
4. **Axe ist Zustandsaufnahme, kein Interaktions- oder Screenreader-Nachweis – hohe fachliche Einschränkung.** `a11y.spec.ts` scannt überwiegend den initialen DOM-Zustand. Ein Teil der Planer-Blätter und Werkzeugmenüs wird extra gescannt, aber Fehler-/Erfolg, disabled, Eingabevalidierung, Lade-/Leerzustände, dynamische Ansagen und geöffnete Dialoge aller Familien nicht flächendeckend. Axe kann Fokusreihenfolge, Verständlichkeit, Reflow oder korrekte Statusansage nicht vollständig beurteilen.
5. **Canvas-Ausschluss ist nachvollziehbar, aber nicht gleichwertiger Ersatz – mittlere bis hohe Priorität.** `a11y.spec.ts` schließt `.react-flow` aus und verweist auf separaten Scan. Dieser prüft axe auf repräsentativem Canvas und Metadaten; manuelle Screenreader-Bedienung, vollständige Planaktionen mit Screenreader sowie Touch-Screenreader sind aus den vorliegenden Testbelegen nicht ersichtlich.
6. **Kontrastziel uneinheitlich dokumentiert – mittlere Priorität.** `docs/verification/VERIFICATION-STRATEGY.md` nennt Fließtext ≥4,5:1, Alarm ≥7:1, Grafik ≥3:1; Designsystem-Dokumente formulieren teils AAA/7:1 allgemeiner. Die gemessenen Sonderfälle im Canvas sind gut, aber keine vollständige Textkontrastprüfung für alle Kombinationen, Zustände, Links, deaktivierten Controls und Themes. Weder ein aktueller systematischer Textkontrastbericht noch ein vollständiger manueller Nachweis wurde für dieses Audit gefunden.
7. **Statusmeldungen/Fehlerkommunikation nur punktuell belegt – mittlere Priorität.** Planer-Meldungsslot und `role=status`/`role=alert` werden im Code/Testbestand punktuell verwendet. Kein gemeinsamer E2E-Vertrag belegt, dass Formularfehler, Berechnungsergebnisse, Chat-Lade-/Fehlerzustände und Speicherausfälle konsistent programmatisch angekündigt werden.

**Axe-Ergebnisse:** Es wurden in diesem Auftrag keine axe-Ergebnisse erzeugt. Vorhandene historische Ergebnisse dürfen nicht als aktueller Prüflauf ausgegeben werden. CI-Job M-14 führt `npx playwright test tests/e2e/a11y.spec.ts` aus (`docs/ci/workflows/quality.yml`); ob dieser Job im aktuellen Branch tatsächlich erfolgreich lief, wurde nicht geprüft.

## 4. Interaktionsprobleme und Zustandsabdeckung

| Zustand / Interaktion | Beleglage | Auditbewertung |
|---|---|---|
| Menü geöffnet / Escape | Planer-Menüs mit expliziter Escape-Logik und Fokus-Tests; Site-Mobile-Menü ohne Escape-Handler erkennbar. | Site-Disclosure hat anderes, grundsätzlich zulässiges Bedienmodell. Einheitliches, dokumentiertes Verhalten und ein Tastatur-E2E-Test fehlen. Escape-Schließen wäre eine UX-Verbesserung, kein belegter WCAG-Verstoß. |
| Tastatur | Vollständiger Planer-Mini-Plan per Tastatur in `planner-keyboard.spec.ts`; weitere Menü-/Canvas-Tests. | Stark für zentrale Planeraktionen; allgemeine Site-Navigation, alle Rechner und Dialoge nicht mit durchgängigem Tastaturpfad belegt. |
| Touch / Disabled | `touch.spec.ts` testet Hinzufügen, Bereiche, Tap-to-Connect; Detail-Schaltfläche wird vor Auswahl als disabled geprüft. | Gut für ausgewählte Kernaktionen; keine vollständige Touch-Parität und reale Geräteprüfung. |
| Fokus / Dialog | Planer-Hilfe: Fokus im Dialog, Tab-Begrenzung, Escape und Rückgabe; Bestätigung: initialer Fokus und Abbruch/Fortfahren. | Starker Einzelbeleg. Dialoge außerhalb des Planers und alle Fehlerdialoge nicht inventarisiert/abgesichert. |
| Loading / Empty / Error / Success | Planer prüft leerer und gefüllter Plan, Save-Fehler-Komponente hat Unit-Test; Chat-Unavailable-Komponenten vorhanden. | Kein familienübergreifender Statuszustandskatalog und keine umfassenden E2E-Tests für Retry, erfolgreiches Abschicken, Rechenfehler und Live-Ansage nachweisbar. |
| Formular ungültig / erfolgreich | ValidatingInput und Rechnerkomponenten besitzen Unit-Tests; `components/ui/ValidatingInput.test.tsx`. | Unit-Tests belegen Eingabevalidierung auf Komponentenebene, nicht zwingend sichtbare Fehlerverknüpfung, Fokus auf Fehler, Screenreader-Ansage oder erfolgreiche Formulare in jeder Route. |
| Hover / Focus / Active | Visuelle Snapshots sowie einzelne Tastaturtests. | Keine globale Zustandsmatrix; Hover nicht als alleiniger Hinweis zulässig, aber kein systematischer Review sämtlicher interaktiver Controls im Audit ausgeführt. |
| Zurück-Navigation | `SiteHeader` nutzt Next-Links, Planer besitzt eigene Ansichten. | Browser-Zurück-Verhalten, Fokus-/Scroll-Wiederherstellung und Wiederaufnahme nach Navigationswechsel nicht als End-to-End-Anforderung belegt. |

## 5. Navigation und Orientierung

### Stärken

- `SiteHeader` hat klar benannte Desktop- und Mobilnavigation; aktive Kategorien bleiben über Unterrouten hinweg aktiv (z. B. `/guides/*`).
- `PageShell` vereinheitlicht Header/Footer/Main und optional Breadcrumbs; `Breadcrumbs` liegt außerhalb des Hauptinhalts und nutzt eine eigene Komponente.
- Planer hat eigenes Menü, mobile Tabs und `aria-current`-Zustände; `PlannerPhoneShell.test.tsx` sichert ausgewählte Zustände.

### Probleme / Risiken

- **Escape-Verhalten des Website-Mobilmenüs nicht abgesichert (UX-Verbesserung, kein belegter WCAG-Verstoß):** `components/brand/SiteHeader.tsx` schließt per Toggle oder Link-Klick; ein Escape-Handler ist dort nicht implementiert. Da dies ein Disclosure und kein Dialog/ARIA-Menü ist, verlangt WCAG nicht pauschal Escape-Schließen. Als vorhersehbare Bedienung kann Escape angeboten werden; vorrangig fehlt ein E2E-Test, der Toggle, Fokus und Linknavigation abdeckt.
- **Skip-Link vorhanden, tatsächliche Fokusübergabe ungeklärt (P2-Test-/potenzielles Funktionsrisiko):** `app/layout.tsx` rendert vor den Seiten „Zum Hauptinhalt springen“ → `#main`; `app/layout.test.tsx` prüft nur Link und `href`. Sowohl `PageShell` als auch `/planer/` liefern `<main id="main">`, aber kein `tabIndex`/`tabindex` ist am Ziel im Quellcode erkennbar. Ein Fragment-Link scrollt zum Ziel; ob der Fokus dabei für Tastatur-Nutzende tatsächlich im Hauptinhalt landet, wurde nicht per Browser geprüft. E2E-Anforderung: Tab zum Skip-Link, Enter, Fokusziel und nächster Tab müssen den Website-Chrome überspringen. Falls Fokus nicht im Main landet, Main fokussierbar machen (z. B. `tabIndex={-1}`) und Test ergänzen; nicht pauschal als bereits bestätigten WCAG-Verstoß ausgeben.
- **Breadcrumbs optional (P2):** Nicht jede Route übergibt Breadcrumbs. Kategorie-Tab zeigt für Unterrouten die aktive Sektion, aber keine zwingende vollständige Hierarchie. Für Guide-/Themen-/Rechner-Unterseiten systematische Breadcrumb-Regel festlegen; Ausnahmen begründen.
- **Kleine Site-Navigation mit nur 5 Hauptkategorien (P3):** Unterseiten wie Rechner, Guides und Camper-Elektrik sind über die Landing- bzw. Inhaltsseiten auffindbar, nicht über globale Untermenüs. Die Navigation ist übersichtlich, kann für Einsteiger aber die Existenz passender Untertools verbergen. Sichtbare Weiterleitungen/„Alle Rechner“-Einstiege konsistent halten.
- **Separate Bedienmodelle (P2):** Marketing-Shell verwendet Links/Disclosure, Planer verwendet menubar-/tab-/canvas-Semantik. Das ist durch unterschiedliche Aufgaben gerechtfertigt, sollte aber nicht mit inkonsistenten Bezeichnungen, Fokusindikatoren oder Close-Verhalten einhergehen.
- **Zurück/Fokuswiederherstellung (P2, nicht belegt):** Interne Links und Next-Routing sind vorhanden; keine route-übergreifende Prüfung des Fokusziels nach Navigation, Browser-Zurück oder Wiederherstellung der Scrollposition gefunden. Das ist eine Testlücke, kein bestätigter Defekt.

## 6. Testarchitektur und fehlende Abdeckung

### Tatsächlich vorhandene automatisierte Prüfungen (Quellcode-Inventar)

- **Routenbestand:** Im Dateiinventar dieses Checkout liegen 28 `page.tsx`-Dateien, darunter dynamische Templates (`/beispiele/[slug]`, `/camper-elektrik/[slug]`); die tatsächliche Zahl veröffentlichter URLs kann deshalb größer sein. `tests/e2e/a11y.spec.ts` definiert zehn konkrete URL-Einträge, keine automatische Iteration über den vollständigen Seitenbestand. Es gibt somit eine klare Scope-Differenz, ohne dass die 28 Dateipfade fälschlich als 28 konkrete öffentliche URL-Instanzen gezählt werden.
- **Accessibility:** `tests/e2e/a11y.spec.ts` (axe gegen ausgewählte URLs, critical/serious blockierend); `planner-canvas-a11y.spec.ts` (Planer-Canvas, WCAG 2.2 Tags); `rendered-contrast.spec.ts` (berechnete Canvas-Farben). In `docs/ci/workflows/quality.yml` ist ein M-14-Playwright-axe-Schritt sichtbar.
- **Responsive/Geometrie:** `responsive.spec.ts`, `mobile-geometry.spec.ts`, `controls-overlap.spec.ts`, `layout-geometry.spec.ts`, `scroll-architecture.spec.ts`, `mobile-views.spec.ts`, `ui-audit-overlaps.spec.ts`.
- **Touch/Tastatur:** `touch.spec.ts`, `planner-keyboard.spec.ts`, `planner-canvas-a11y.spec.ts`; mehrere Komponenten-Tests auf Escape/Fokus.
- **Visuell:** `tests/e2e/visual.spec.ts` samt Baselines für ausgewählte Routen in hell/dunkel und Desktop/Tablet/Mobil; `visual-de*.spec.ts`, Screenshotbelege unter `docs/qa/m12/` und `docs/design-2026-11/verifikation/`.
- **CI:** `quality.yml` enthält Accessibility-Schritt; Projektbeschreibung in `playwright.config.ts` testet gebauten Static Export. `docs/E2E-TESTS.md` beschreibt historische lokale Laufzahlen, die in diesem Audit nicht erneut ausgeführt wurden.

### Vorhanden, aber unzureichend

- Routen-Axe deckt zehn exemplarische URL-Varianten statt alle gerenderten Seiten ab. Shared Shell wird damit gut gestützt, aber route-spezifische Rechner-/Formular-/Tabelle-/Dialoginhalte können ausfallen.
- Allgemeiner axe-Lauf deckt initialen Zustand und WCAG bis 2.1 ab. Der Planer-Canvas-Scan ist gezielter, aber nur repräsentativ und nicht für alle Canvas-Zustände.
- Responsive Projekte sind 375/768/1440 plus Touch-Profil; 1024 und 390 sind nicht gleichwertig als Suite-Breakpoints verankert. Projektbreite allein garantiert zudem keinen Test jeder Route an jeder Breite.
- Visual Snapshots kontrollieren Pixelabweichungen, aber nicht automatisch Bedienbarkeit, Semantik, Reflow bei 200% Zoom oder Nutzbarkeit mit Screenreader. Sie existieren nur für ausgewählte URL-/Theme-/Viewport-Kombinationen.
- Unit-Tests prüfen zahlreiche UI-Komponenten und Eingaben, aber ersetzt nicht den Browser-End-to-End-Nachweis für invalid/success, Labels, Fokus und Statusansage.

### Vollständig fehlend oder nicht im Repo belegt

- Kein Nachweis eines routenweiten WCAG-2.2-AA-axe-Laufs inkl. nicht-textueller Zielgrößenanforderung.
- Kein vollständiger Screenreader-Testplan/-Lauf (NVDA/Firefox, VoiceOver/Safari oder TalkBack) im betrachteten Bestand belegt.
- Keine browserübergreifende E2E-Matrix (Playwright-Konfiguration enthält Chromium-Projekte, keine Firefox-/WebKit-Projekte).
- Keine systematische 200%-/400%-Zoom-, Textabstands- oder Reflow-Prüfung über Website und komplexe Tools.
- Kein zentrales E2E-Vertragsset für Loading/Empty/Error/Success/Disabled, Live-Regionen und ungültige Formulare über Rechner, Chat und Planner.
- Kein automatisierter Escape-/Fokus-/Zurück-Test für das Website-Mobilmenü; keine allgemeine interne Navigation-/Skip-Link-Prüfung.
- Kein systematischer Textkontrastlauf über Light/Dark, Hover/Focus/Disabled und alle Content-Routen belegt. Der vorhandene Render-Kontrasttest ist auf gezeichnete Planner-Inhalte spezialisiert.

## 7. Konkrete Verbesserungsvorschläge

1. **WCAG 2.2 routenweit automatisieren:** `wcag22aa` zum allgemeinen Axe-Profil hinzufügen; Seitenfamilien-/Route-Liste aus der tatsächlichen Export-/Sitemap-Inventur generieren oder alle eindeutigen Templates als explizite Tests abbilden. Für axe-Verstöße weiterhin fail-closed bei critical/serious; keine Regeln ausschließen oder Schwellen absenken.
2. **Interaktionszustände als Testmatrix ergänzen:** Pro Familie mindestens initial, leer, ungültig, loading, error, success, disabled sowie Dialog-/Menü-offen. In jedem Zustand axe plus gezielte Assertion auf Fokus, `aria-invalid`/`aria-describedby`, `role=alert`/`status` bzw. Live-Ansage. Async-Statuswechsel testen, nicht nur den statischen DOM.
3. **Site-Navigation absichern:** Den bereits vorhandenen Skip-Link aus `app/layout.tsx` per Browser-/Tastaturtest prüfen (Fokus sichtbar, Sprung auf `#main`, Ziel auf allen Shell-Varianten vorhanden). Playwright-Test für Mobilnavigation mit Tastatur allein ergänzen; Escape-Schließen als konsistente UX-Option entscheiden, nicht als ungeprüfte WCAG-Pflicht behandeln.
4. **Responsive Tests gezielt erweitern, ohne vollständige Matrix zu erzeugen:** Ein 1024px-Szenario für Tool-/Planner-Breakpoint und ein 390px-Smartphone-Szenario für globale Shell/Navigation. Ergänzend 200%-Zoom und ein flaches Querformat für die jeweils riskantesten Werkzeug-/Dialogseiten. Screenshots nicht duplizieren; Geometrie-/Bedienassertionen bevorzugen.
5. **Mobile Capability-Parität sichtbar machen:** Im `PlannerPhoneShell` die Desktop-only-Funktionen mit konkreter Auswirkung benennen und Nutzerweg (Desktop fortsetzen/exportieren) erklären; zentrale Aufgaben anhand einer Feature-Checkliste gegen Desktop abgleichen. Keine bloße „nicht verfügbar“-Meldung ohne nächste Handlung.
6. **Fehlerkommunikation vereinheitlichen:** Gemeinsame Feldfehler- und Statuskonvention (Text + Programmbeziehung + Fokus/Ansage), konsistente Erfolgsmeldung, Retry und leere Zustände. Einsteiger erhalten verständliche Handlung; technische Details bleiben aufklappbar/verlinkt statt verborgen.
7. **Manuelle Prüfungen ergänzen:** Tastatur-only und Screenreader-Stichproben je Familie, mindestens Planner, Rechnerformular, Chat und Navigation. Mit echten Geräten/Safari die Safe-Area, virtuelle Tastatur, dynamische Browserleisten, Zurück-Geste und Touch treffen prüfen.
8. **Ehrliche CI-Berichterstattung:** CI-Artefakt/Jobsummary soll Scope, getestete URLs, Viewports, axe-Regelsets sowie übersprungene Tests ausweisen. Historische grüne Läufe nicht als aktuellen Abdeckungsnachweis formulieren.

## 8. Priorisierte Risiken

| Priorität | Risiko | Betroffene Bereiche | Begründung / nächster Schritt |
|---|---|---|---|
| **P1 – hoch** | WCAG 2.2 AA wird nicht global nachgewiesen; allgemeines Axe-Profil endet bei WCAG 2.1, und nur zehn URL-Stichproben. | Alle Routen, besonders Formulare und Inhaltsseiten | Ein grüner CI-Job kann nicht als vollständige AA-Konformität interpretiert werden. Profil und Routenabdeckung erweitern; manuelle Verifikation ausdrücklich nachführen. |
| **P1 – hoch** | Dynamische Zustände und Screenreader-Bedienung sind nicht familienübergreifend belegt. | Rechner, Chat, Planer, Dialoge | Fehler-/Erfolg-/Ladezustände können visuell erkennbar, aber programmatisch unverständlich bleiben. Zustandsorientierte Tests plus Screenreader-Stichproben priorisieren. |
| **P2 – mittel** | Website-Mobilmenü hat keinen belegten Tastatur-E2E-Test; Escape-Schließen wäre eine UX-Verbesserung. Der globale Skip-Link ist vorhanden, sein Browserverhalten ist nicht E2E-abgesichert. | Alle Seiten mit `PageShell`; Site-Navigation | Keine bestätigte WCAG-Verletzung. Vorhandenen Skip-Link praktisch testen; Disclosure-Verhalten einschließlich Fokuszustand gegen Tastatur absichern. |
| **P2 – mittel** | 1024/390px, Zoom/Reflow und Browser-/Gerätevarianten sind nicht als konsistente Testabdeckung abgesichert. | Tools, Content, Planner | Bestehende 375/768/1440-/Touch-Belege sind hilfreich, decken aber genannte Randbreiten und reale Gerätebeschränkungen nicht zuverlässig ab. |
| **P2 – mittel** | Smartphone-Funktionsumfang des Planers ist bewusst reduziert, aber Parität/Alternativweg nicht vollständig als Nutzeraufgabe nachgewiesen. | `/planer/`, `PlannerPhoneShell` | Gefahr, dass Einsteiger eine Aktion für verloren statt kontextabhängig halten. Desktop-only-Liste und Aufgabenpfade dokumentieren/testen. |
| **P3 – niedrig bis mittel** | Breadcrumbs sind optional und Orientierungs-/Zurückverhalten ist nicht systematisch geprüft. | Tief verschachtelte Guides, Rechner, Themen | Kategorienavigation hilft, garantiert aber keine verständliche Hierarchie oder Fokus-/Scroll-Wiederherstellung. Einheitliche Breadcrumb-Regel und Navigationstest definieren. |

## Prüfprotokoll und Grenzen

- **Tatsächlich ausgeführt:** Quellcode- und Dateiinventur, gezieltes Lesen von Site-Shell, Planer-Accessibility-/Responsive-Tests, Playwright-Konfiguration und CI-Konfiguration. Git-Status war zu Beginn sauber (abgesehen von dieser neu anzulegenden Auditdatei nach Erstellung).
- **Nicht ausgeführt:** `npm test`, `npm run build`, Playwright, axe, Kontrastmessung, echte Browser-Interaktion, Screenreader, manuelle Sichtprüfung der Screenshots. Daher keine aktuellen Pass-/Fail-Aussagen und keine neuen Messwerte.
- **Wiederverwendete Belege:** Testcode und vorhandene Dokumentation/Screenshots; insbesondere `docs/qa/M12-UI-RETTUNG-2026-10-14.md`, `docs/E2E-TESTS.md`, `docs/ci/workflows/quality.yml`, `playwright.config.ts` sowie `docs/design-2026-11/verifikation/`.
- **Interpretation:** Ein vorhandener Test gilt hier als Abdeckung im Quellcode, nicht als aktuell erfolgreich ausgeführter CI-Nachweis. Historische Screenshots und Messergebnisse belegen den damaligen Zustand, nicht zwingend den heutigen.
