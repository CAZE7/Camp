# Was die Messung ändert — 10.12.2026

**Grundlage:** Search Console `sc-domain:12v-planer.de`, 01.08.–07.12.2026 · Bot-AI-Sichtbarkeit (25 feste Fragen) · Wettbewerbsanalyse DACH
**Konsequenz:** Der 217-Seiten-Plan ist **nicht** der erste Schritt. Er ist der dritte.

---

## 1. Die gemessene Ausgangslage

| Kennzahl                                  | Wert                  |
| ----------------------------------------- | --------------------- |
| Klicks gesamt (4,2 Monate)                | **5**                 |
| Impressionen gesamt                       | **982**               |
| Ø Position                                | **41,6**              |
| Suchanfragen in Top 5                     | **0**                 |
| Indexierte URLs (Sitemap)                 | 41                    |
| KI-Antworten: empfohlen / zitiert / fehlt | **3 / 9 / 13** von 25 |
| Google KI-Übersicht                       | **0** von 25          |
| Google organisch in Top 10                | **4** von 25          |

**Das sind 234 Impressionen pro Monat und 1,2 Klicks pro Monat.**

### Die Seiten mit den meisten Impressionen

| Seite                                    | Impressionen | Ø Position | Bewertung                        |
| ---------------------------------------- | ------------ | ---------- | -------------------------------- |
| `/wohnmobilzulassung/`                   | 152          | **78**     | hohe Nachfrage, keine Passung    |
| `/camper-elektrik/spannungsabfall/`      | 147          | **58**     | konkurriert mit der Rechnerseite |
| `/heizung-daemmung/diesel-standheizung/` | 145          | **21**     | beste Position der Seite         |
| `/camper-elektrik/kabelquerschnitt/`     | 137          | **42**     | Kernseite, weit hinten           |
| `/camper-elektrik/stromverbrauch/`       | 73           | 24         |                                  |
| `/rechner/spannungsabfall-12v/`          | 70           | **57**     | Kannibalisierung vermutet        |
| `/camper-elektrik/230v/`                 | 58           | 24         | 1 Klick                          |

### Was überhaupt rankt

| Suchanfrage                        | Position | Impressionen       |
| ---------------------------------- | -------- | ------------------ |
| „12 volt planer"                   | 2        | Markenquery        |
| „selektivität sicherungen rechner" | 3        | sehr kleine Nische |
| „ist ein ladebooster sinnvoll?"    | 6        | Frage-Query        |

**Muster:** Es ranken **Marke**, **sehr spezifische Rechner-Queries** und **Fragen** — nicht die generischen Hauptkeywords. Genau dort liegt die Lücke.

---

## 2. Was das für meine früheren Aussagen bedeutet

| Frühere Aussage                                 | Korrektur                                                                                                                      |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| „Deckel bei 1.400–5.400 Besuchern/Monat"        | Das war der **theoretische** Deckel bei Position 1. Real: **1,2 Klicks/Monat**. Der Abstand ist Faktor ~1.000, nicht Faktor 3. |
| „45 Seiten × 30–120 Besucher"                   | Falsch. 982 Impressionen / 41 Seiten = **24 Impressionen pro Seite in 4 Monaten**.                                             |
| „217 Seiten bringen 3–5× Traffic"               | Nur wenn die Seiten **ranken**. Bei Ø Position 41 bringt die 218. Seite ≈ 20 Impressionen und 0 Klicks.                        |
| „Zitierfähigkeit ist der AI-Engpass"            | Teilweise. Der größere Engpass: 13 von 25 Fragen finden die Seite **gar nicht**.                                               |
| „Kill-Kriterium Tag 42: < 100 Impressionen/Tag" | **Bereits gerissen** — 982 Impressionen in 126 Tagen = 7,8/Tag. Das Kriterium war zu großzügig formuliert.                     |

**Ehrlichste Formulierung:** Die Seite hat kein Traffic-Problem, sondern ein **Sichtbarkeitsproblem**. Und das lässt sich nicht durch Volumen lösen, weil Volumen ohne Autorität bei Position 40 landet.

---

## 3. Was in dieser Nische tatsächlich rankt

Aus der Wettbewerbsanalyse — nicht Vermutung, sondern sichtbare Ergebnisse:

| Was rankt                                                       | Beleg                                               | Übertragbar?                     |
| --------------------------------------------------------------- | --------------------------------------------------- | -------------------------------- |
| **PDFs als Link-Magnet** (Sicherungstabelle, Kabel-Spickzettel) | AMUMOT rankt damit bei „sicherung berechnen 12v"    | **ja, sofort**                   |
| **PDF-Schaltpläne ohne Anmeldung**                              | VoltPlan, CamperPower, bynomads                     | ja                               |
| **Einbettbare Rechner**                                         | VoltPlan `/tools/embed/...`                         | ja, vorhanden                    |
| **Öffentliche API + MCP-Server**                                | VoltPlan `/llms`                                    | **ja — das ist der AI-Hebel**    |
| **Presse mit Datenstory**                                       | VoltPlan „20.000 planning sessions"                 | später, braucht Daten            |
| **Shop-Autorität + VDE-Bescheinigung**                          | CamperPower                                         | nein (kein Shop)                 |
| **YouTuber-Kooperation**                                        | BärenSquad → CamperPower (Affiliate)                | ja (eigene Reichweite vorhanden) |
| **Foren-Tool-Empfehlung**                                       | forum.camper-bauen.de, „Tool-Tipp"-Thread, 21 Likes | ja                               |

**Und was nicht rankt:** weitere Textseiten im gleichen Muster. Die Konkurrenz hat 37–102 Seiten — die Zahl ist nicht der Unterschied, die **Form** ist es.

---

## 4. Die neue Reihenfolge

### Stufe A — Sichtbarkeit reparieren (Woche 1–2), vor jedem neuen Inhalt

| #      | Maßnahme                                                                                              | Warum zuerst                                                | Messbar an                                                |
| ------ | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------- |
| **A1** | `/wohnmobilzulassung/` neu schreiben: 152 Impressionen bei Position 78 = Query-Passung verfehlt       | größter Einzelhebel der Seite                               | Position < 30 in 6 Wochen                                 |
| **A2** | `/kabelquerschnitt/` differenzieren: reine Nachschlagetabelle, Formel raus — **umgesetzt 11.12.2026** | Kannibalisierung, 217 Impressionen auf zwei Seiten verteilt | p03 Top 10 in 8 Wochen, sonst 301 auf `/spannungsabfall/` |
| **A3** | 3 PDF-Link-Magnete: Schaltplan-Vorlagen, Sicherungstabelle, Querschnitt-Spickzettel                   | das Format, mit dem AMUMOT rankt                            | 10 Backlinks in 8 Wochen                                  |
| **A4** | Einbettbarer Rechner + `llms.txt`-Erweiterung um Tools                                                | VoltPlans KI-Sichtbarkeit kommt aus API/MCP                 | Zitierungen 9/25 → 14/25                                  |

### Stufe B — Autorität (Woche 3–8)

- 3 Videos (eigene Reichweite 100k+ laut Analyse) mit Link auf das Tool
- 1 Forenbeitrag im Schaltplan-Bereich (nur mit Freigabe)
- 2 Blogger-/YouTuber-Angebote: einbettbarer Rechner gegen Nennung

### Stufe C — Volumen (ab Woche 9)

**Erst jetzt** die Fahrzeug-/Symptom-Seiten. Aber: 32 Fahrzeuge statt 172 Seiten, und nur solche mit belegter Nachfrage.

---

## 5. Neue Erwartung, mit Rechnung

| Szenario                                   | Impressionen/Monat | Klicks/Monat (3 % CTR) |
| ------------------------------------------ | ------------------ | ---------------------- |
| heute                                      | 234                | **1,2**                |
| nach Stufe A (Position 20–30 auf 5 Seiten) | 1.200–2.000        | **35–60**              |
| nach Stufe B + C (40 Seiten mit Rang)      | 4.000–8.000        | **120–240**            |

**Das ist die ehrliche Größenordnung:** 120–240 Besucher/Monat nach 6–9 Monaten harter Arbeit sind ein Erfolg — kein Einkommen, aber eine Basis, auf der Affiliate überhaupt erst messbar wird.

---

## 6. Was vom bisherigen Plan gültig bleibt

| Bestandteil                                    | Status                                                            |
| ---------------------------------------------- | ----------------------------------------------------------------- |
| 18 Invarianten + 22 Prüfungen als Code         | **fertig und grün** (127 Tests, Coverage 99,6 / 92,4 / 100 / 100) |
| Datenmodell, Quellenregister, Negativ-Fixtures | fertig                                                            |
| Content-Spezifikation (906 Zeilen)             | gültig                                                            |
| 217-Seiten-Architektur                         | **verschoben** auf Stufe C, nicht gestrichen                      |
| Produktleiter / Paywall-Ideen                  | verworfen (5 % Zahlungsbereitschaft)                              |

---

## 7. Die eine Zahl, die alles zusammenfasst

**982 Impressionen in 126 Tagen.**

Bei dieser Basis ist jede Diskussion über Seitenzahlen verfrüht. Die nächste Zahl, die zählt, ist nicht „217 Seiten", sondern **„Position 78 → Position 25"** auf einer einzigen Seite.
