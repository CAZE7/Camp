# Token-Zuordnung Bestand → DS 2.0 („Werkbank")

**Zweck:** Vorbereitende Arbeitsgrundlage für Phase 2 (siehe `DESIGNENTSCHIEDUNG-2026-12.md` §6 O1 und §7 Phase 2). Diese Datei **ändert nichts** am Produkt; sie schreibt vor, wie die 320 Tokens des Bestands auf die 88 Tokens der Studie treffen (ein 89. war ein reines Label-Artefakt der Tafel und ist entfernt — §2.2 des Berichts).

**Zahlenquelle:** `scripts/design/audit-tokens.mjs` → `docs/design-2/evidence/token-inventory.json` (448 Quelldateien, 320 Tokens im Bestand, 114 ohne jede Verwendung, 23 wertgleiche Gruppen — 22 davon zwischen den beiden Bestandsserien). Spalten mit „Nennungen" zählen `var(…)`-Aufrufe in `app/`, `components/`, `lib/`, `store/` (ohne Tests).

**Regel 1 — Wert bleibt, Name wird semantisch.** Wo ein Bestandswert die gemessenen Grenzen erfüllt (Text ≥ 4,5:1, Graphik/Bediengrenze ≥ 3:1), übernimmt DS 2.0 ihn **zahlengleich**. Die Migration ist dann eine Umbenennung, keine Umfärbung.

**Regel 2 — eine Rolle, ein Token.** Werte, die im Bestand zwei Rollen tragen (Akzent = 24-V-Leitung, Status = Leiter), bekommen im DS 2.0 getrennte Tokens. Die alte Verwendung läuft aus, sie wird nicht mitgenommen.

**Regel 3 — was die Studie nicht ins Produkt mitnimmt:** `--d2-study-*` (Studienchrom), `--d2-only-narrow`-Schalter und das Zustandsgitter. Das sind Freigabemittel, keine Produktbausteine.

---

## 1. Flächen

| DS 2.0          | Wert      | Bestand Hell (Nennungen)                                                                                                      | Bestand Dunkel (Nennungen)                | Maßnahme                                                                                                             |
| --------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `--d2-canvas`   | `#eceef0` | `--surface-canvas` (10)                                                                                                       | `--de-canvas-base`, `--de-surface-0` (15) | zahlengleich übernehmen, Namen zusammenführen                                                                        |
| `--d2-panel`    | `#f9fafb` | `--surface-panel` (49)                                                                                                        | `--de-surface-1` (20)                     | zahlengleich übernehmen                                                                                              |
| `--d2-raised`   | `#ffffff` | `--surface-raised` (26)                                                                                                       | `--de-surface-2`, `--de-surface-overlay`  | zahlengleich übernehmen                                                                                              |
| `--d2-hover`    | `#e7eaed` | `--surface-hover` (13)                                                                                                        | —                                         | zahlengleich übernehmen                                                                                              |
| `--d2-recess`   | `#e3e7ea` | _kein Äquivalent_                                                                                                             | —                                         | **neu**: Tabellenkopf, Maßband, Inset                                                                                |
| `--d2-selected` | `#e6edf1` | _fehlt — Selektion lief über `--wire-selected: var(--oxide)`_                                                                 | `--de-wire-*-selected`                    | **neu**: entkoppelt Auswahl vom Akzent (Regel 2)                                                                     |
| — (auslaufend)  |           | `--surface-page`, `--surface-0/1/2`, `--background`, `--card`, `--popover`, `--muted`, `--accent`, `--primary`, `--secondary` |                                           | Ersatzlos streichen: 0–2 Nennungen, Rest eines shadcn-Satzes, den kein Baustein nutzt (114 ungenutzte Tokens gesamt) |

## 2. Tinte

| DS 2.0         | Wert      | Bestand (Nennungen)                                              | Kontrast raised · canvas · panel | Maßnahme                                                        |
| -------------- | --------- | ---------------------------------------------------------------- | -------------------------------- | --------------------------------------------------------------- |
| `--d2-ink`     | `#16181a` | `--text-high` = `--ink` = `--de-text-high` (65 + 7 + 6)          | 17,80 · 15,30 · 17,03            | zahlengleich, drei Namen → einer                                |
| `--d2-ink-2`   | `#4a5158` | `--text-med` = `--muted-ink` = `--de-text-med` (31 + 3 + 11)     | 8,05 · 6,92 · 7,70               | zahlengleich, drei Namen → einer                                |
| `--d2-ink-3`   | `#5c646b` | `--text-low` = `--control-border` = `--de-text-low` (13 + 4 + …) | 6,02 · 5,17 · 5,76               | zahlengleich; **Rollen trennen** (siehe §4)                     |
| — (auslaufend) | `#8b939a` | `--de-text-dim` (9)                                              | 3,12 auf `#ffffff`               | als Text auf Hell unzulässig; bleibt Grafikton im Dunkel-Chrome |

## 3. Linien

| DS 2.0         | Wert      | Bestand (Nennungen)                               | Kontrast         | Maßnahme                                                                                                                  |
| -------------- | --------- | ------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `--d2-hair`    | `#d3d7db` | `--rule` = `--border` = `--de-rule` (38 + 1 + 32) | 1,45 (dekorativ) | zahlengleich; Rolle „Trenner"                                                                                             |
| `--d2-edge`    | `#5c646b` | `--control-border` (4)                            | 6,02             | **Kante wird aufgewertet**: sie erbt `--text-low`, weil nur dieser Wert 3:1 auf allen Flächen hält                        |
| `--d2-edge-2`  | `#4a5158` | `--text-med`                                      | 8,05             | **neu in der Kantenrolle**: Feldrand, Aktiv, Kopfzeile                                                                    |
| — (auslaufend) | `#b4bac1` | `--rule-strong` (30)                              | 1,96             | bleibt dekorativ; die 30 Nennungen müssen einzeln geprüft werden — wo sie Bediengrenze sind, auf `--d2-edge` (Befund B11) |

## 4. Signal und Status

| DS 2.0            | Wert                            | Bestand (Nennungen)                                            | Kontrast                         | Maßnahme                                                                               |
| ----------------- | ------------------------------- | -------------------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------- |
| `--d2-oxide`      | `#a34a24`                       | `--oxide` (32), `--de-accent` (19), **`--de-wire-dc-24v` (2)** | 5,90 · 5,07 · 5,64               | Zahl bleibt; **Leiterrolle wird abgegeben** — 24 V braucht einen eigenen Ton (Regel 2) |
| `--d2-oxide-ink`  | `#ffffff`                       | `--on-signal`                                                  | 5,90 auf Oxid                    | zahlengleich übernehmen                                                                |
| `--d2-oxide-tint` | `#f5ede8`                       | _fehlt_                                                        | —                                | **neu** für Aktive-Zustand-Flächen                                                     |
| `--d2-ok`         | `#1e6b4f`                       | `--ok` (19), `--de-ok` (17), **`--de-wire-ac-pe` (6)**         | 6,42 (Tonung 5,59)               | Zahl bleibt; PE-Leitung bekommt eigenen Ton                                            |
| `--d2-caution`    | `#8a5a0a`                       | `--warn` (8), `--de-warn` (9), **`--de-wire-dc-48v` (2)**      | 5,92 (Tonung 5,26)               | Zahl bleibt; 48-V-Leitung bekommt eigenen Ton                                          |
| `--d2-fault`      | `#b3261e`                       | `--error` (25), `--de-error` (23), **`--de-pipe-hot` (?)**     | 6,54 (Tonung 5,77)               | Zahl bleibt; Heißleitung bekommt eigenen Ton                                           |
| `--d2-info`       | `= --d2-ink-2`                  | _fehlt (Blau war Hinweis *und* Wechselstrom)_                  | 8,05                             | **neu**: Hinweis ist Neutralgrau, Blau gehört der AC-Leitung                           |
| Tonungen          | `#e9f1ed`, `#f8f1e0`, `#fbeeec` | `--warn-warning-bg` (3), `--warn-critical-bg` (3)              | 5,26–5,77 auf der eigenen Tonung | zahlengleich übernehmen                                                                |

## 5. Leiterfarben

| DS 2.0 Hell       | Wert      | Bestand                                              | DS 2.0 Dunkel | Kontrast hell / dunkel | Maßnahme                                                                                                                        |
| ----------------- | --------- | ---------------------------------------------------- | ------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `--d2-wire-plus`  | `#c62f21` | `--wire-dc` (27), `--de-wire-dc-12v-plus` (11)       | `#d0402f`     | 5,48 / 3,86            | zahlengleich; Dunkelrampe neu                                                                                                   |
| `--d2-wire-minus` | `#3f4750` | `--wire-dc-minus` (20), `--de-wire-dc-12v-minus` (4) | `#7d8b96`     | 9,42 / 5,20            | zahlengleich; Dunkelrampe neu                                                                                                   |
| `--d2-wire-ac`    | `#2563eb` | `--wire-ac` (14), `--de-wire-ac-l` (10)              | `#3f7dc4`     | 5,17 / 4,28            | zahlengleich; `--pipe-fresh` `#1d4ed8` (6) läuft aus                                                                            |
| `--d2-wire-solar` | `#a2761a` | _abweichend von_ `--wire-solar` `#b45309` (6)        | `#c08f22`     | 4,08 / 6,23            | **einzige bewusste Farbänderung**: `#b45309` ist von Plus (`#c62f21`) und Oxid (`#a34a24`) auf dem Blatt nicht zu unterscheiden |
| `--d2-wire-can`   | `#6b4fa0` | _kein Token im Bestand_                              | —             | 6,46                   | **neu**: CAN-Bus braucht eine eigene, nicht-doppelte Farbe                                                                      |

## 6. Dunkelblatt (nur Zeichenfläche)

Neu gegenüber dem Bestand: Der Bestand kennt „ganze Anwendung dunkel" (`de-*`), nicht „Blatt dunkel, Chrome hell". Die Rampen `--d2-dc-*` (13 Tokens) sind deshalb vollständig neu und bleiben an `.d2-canvas[data-canvas='dark']` gebunden: `#12161a` · `#1a2026` · `#1d2429` · `#242c33` · `#2a3238` · `#66727e` · `#e6eaed` · `#a8b3bb` · `#8b969f` · `#e08a5a` + vier Leiterfarben. Kontrastwerte: `docs/design-2/evidence/kontraste.json`.

## 7. Struktur

| DS 2.0                                          | Werte                                    | Bestand / Konfiguration                                                                                      | Maßnahme                                                                                     |
| ----------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `--d2-s-1 … --d2-s-16`                          | 4 · 8 · 12 · 16 · 20 · 24 · 32 · 48 · 64 | `tailwind.config.ts` Raster 4 px, Stufen 12/13/14/16/20/24/32                                                | Abgleich: `10` und `40` fehlen im Bestand, `12/13/14` sind Schriftgrößen, keine Abstände     |
| `--d2-r-0/1/2`                                  | 0 · 2 · 4 px                             | `--radius: 0.25rem` (4 px) ✓, `rounded-lg` 50 Nennungen (8 px) ✗                                             | Radien auf drei Stufen schließen; 51 Umgehungen (Befund B2)                                  |
| `--d2-h-field/tool/menubar/toolbar/status/site` | 44 · 32 · 48 · 44 · 28 · 56              | `--cad-menubar-h` (48), 44-px-Regel 2026-10 §3                                                               | Zahl bleibt, Name wird Token statt Kommentar                                                 |
| `--d2-w-rail/inspect/measure/content/tool`      | 288 · 320 · 42rem · 76rem · 88rem        | Seitenbasis 1216 px, Lesespalte 65ch, Planerspalten 300/320                                                  | Zuordnung prüfen, bevor Seiten umziehen (§7 Phase 3)                                         |
| `--d2-z-canvas … --d2-z-toast`                  | 0 · 10 · 20 · 30 · 40 · 50               | fünf Z-Ebenen aus 2026-10 §5; im Markup `z-10` 12×, `z-20` 3×, `z-50` 2×, `z-200` 1×                         | benannte Stufen ersetzen die Zahlen; `z-200` (Dialog am Body) muss auf `--d2-z-sheet` fallen |
| `--d2-shadow-overlay`                           | ein Schatten                             | `--cad-shadow-overlay` ✓, daneben `shadow-lg` 3, `shadow-xl` 2, `shadow-2xl` 3, `shadow-md` 2, `shadow-sm` 1 | nur Overlay behält Schatten (B1)                                                             |
| `--d2-ease`, `--d2-t`, `--d2-t-fast`            | `cubic-bezier(.2,0,.2,1)`, 150 ms, 90 ms | Transition-Klassen `transition-colors` 37, `-shadow` 45, `-all` 7                                            | `transition-all` streichen, Dauer aus Token                                                  |
| `--d2-sans/display/mono`                        | Inter · Outfit · IBM Plex Mono           | `--font-sans`, `--font-display`, `--font-mono` (42), `--font-heading` (ungenutzt)                            | `--font-heading` ersatzlos streichen; Outfit nur Redaktion (O3)                              |

## 8. Migrationsreihenfolge (Phase 2, ohne Sichtwechsel zu erzwingen)

1. **Neue Names-Zeile neben die alte.** `--canvas/--panel/--raised/--hover/--recess/--selected`, `--ink/--ink-2/--ink-3`, `--hair/--edge/--edge-2`, `--signal/--ok/--caution/--fault/--info` in `app/globals.css` anlegen, Werte aus §1–§4. Altes bleibt stehen, nichts bricht.
2. **Alias-Umstellung im alten Blatt.** Die bestehenden Tokens auf die neuen Werte verweisen lassen (`--surface-panel: var(--panel)` usw.). Damit ist die Reihenfolge der Dateien egal und `dark-engineering.css` zieht automatisch mit.
3. **Rollenkorrektur.** `--de-wire-dc-24v`, `--de-wire-ac-pe`, `--de-wire-dc-48v`, `--de-pipe-hot`, `--wire-selected`, `--pipe-selected` auf eigene Werte setzen (§4, §5). Das ist der einzige Schritt, der sichtbare Farben ändert — kleinteilig prüfbar, weil nur Leitungen betroffen sind.
4. **Ausmisten.** 114 ungenutzte Tokens löschen (§1 „auslaufend"). Danach ist die Zahl der Tokens die Zahl der Rollen.
5. **Tailwind-Brücke.** `tailwind.config.ts` liest die neuen Tokens; Radien auf 0/2/4, Z-Ebenen benannt, Schattenskala auf `overlay` reduzieren.
6. **Wächter anziehen.** `lib/designTokens.test.ts` um Radius-Oberteil, `backdrop-filter`-Verbot, `text-[…]`-Budget und das Kontrastskript in `npm run check` erweitern; `app/design-2/ds2.test.ts` bleibt als Vergleichsmaßstab, weil die Studie dieselben Regeln einhalten muss wie das Ziel.

**Rücknahme:** Schritt 1–2 sind reine Zusätze (mit einem Commit rückholbar), Schritt 3–5 sind die einzigen mit Sichtwirkung, Schritt 6 ist Prüfwert. Kein Schritt verändert `lib/cableSizing.ts`, `lib/electrical.ts`, `lib/validation/**`, `lib/routing/**` oder `store/**`.
