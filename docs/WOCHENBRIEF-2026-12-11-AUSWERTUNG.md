# Auswertung Wochenbrief 04.–11.12.2026

**Gegenstand:** Die vorgeschlagene „Aktion der Woche" (p03: Kabelquerschnitt-Seite neu ausrichten) — geprüft gegen den Stand im Repository.

---

## 1. Die Aktion ist bereits umgesetzt

Der Wochenbrief schlägt vor: Titel und H1 mit „Kabelquerschnitt-Tabelle 12 V nach Ampere", oben eine kompakte Tabelle mit Ampere, Länge und mm².

Genau das steht seit `contentRevision: '2026-12'` in `lib/seo/content/kabelquerschnitt.ts`:

| Vorgabe aus dem Brief                                 | Ist-Stand im Repo                                                    |
| ----------------------------------------------------- | -------------------------------------------------------------------- |
| Titel mit „Kabelquerschnitt-Tabelle 12 V nach Ampere" | `Kabelquerschnitt-Tabelle 12 V nach Ampere: Rechner & Formel` ✓      |
| H1 mit demselben Wortlaut                             | `Kabelquerschnitt-Tabelle 12 V nach Ampere` ✓                        |
| Tabelle ganz oben                                     | erste Sektion `ampere-tabelle`, Tabelle mit Strom × Länge (1–10 m) ✓ |
| Ampere, Länge, mm²                                    | Kopfzeile `Strom · 1 m · 2 m · 3 m · 5 m · 7,5 m · 10 m` ✓           |

**Einschränkung:** geprüft im Repository, nicht auf der Live-Seite. Wenn die Live-Seite abweicht, ist nicht der Inhalt das Problem, sondern der Deploy.

**Konsequenz:** Die Aktion ein zweites Mal auszuführen, ändert nichts. Wer sie wiederholt, misst danach dasselbe.

---

## 2. Der Brief widerlegt seine eigene Empfehlung

Im selben Dokument stehen zwei Beobachtungen, die zusammen die Empfehlung entkräften:

| Prompt                                              | Seite                                | Ergebnis                |
| --------------------------------------------------- | ------------------------------------ | ----------------------- |
| **p21** „Spannungsabfall berechnen 12 V"            | `/camper-elektrik/spannungsabfall/`  | **Platz 1**             |
| **p03** „Kabelquerschnitt-Tabelle 12 V nach Ampere" | `/camper-elektrik/kabelquerschnitt/` | **nicht in den Top 10** |

Beide Seiten gehören derselben Domain, haben dieselbe technische Basis, dieselbe Autorität — und eine davon steht auf 1. **Autorität kann also nicht der Unterschied sein.** Der Unterschied ist, dass p03 gegen etablierte Tabellenseiten antritt (camperstyle.de, amumot-shop.de, campofant.com), während p21 offenbar weniger harte Konkurrenz hat.

**Das heißt:** On-Page ist bei p03 bereits ausgeschöpft. Der Titel ist exakt die Suchphrase, die Tabelle steht oben. Wer jetzt noch am Titel dreht, optimiert das einzige Bauteil, das schon stimmt.

---

## 3. Drei mögliche Ursachen — und wie man sie unterscheidet

| Ursache                                                                                                   | Prüfung                                                                                                                                           | Aufwand                  |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| **A. Noch nicht neu bewertet** — Titeländerung ist indiziert, aber Google hat die Seite nicht neu gerankt | Search Console → URL-Prüfung → „Gecrawlt am". Liegt der letzte Crawl **vor** `contentRevision 2026-12`, ist es A.                                 | 5 Minuten                |
| **B. Kannibalisierung** — beide Seiten bedienen dieselbe Absicht, Google wählt die stärkere               | Beide Seiten haben dieselbe Formel und Tabellen: `spannungsabfall.ts` 2 Tabellen, `kabelquerschnitt.ts` 3 Tabellen, beide mit Abschnitt „Formel". | 30 Minuten Textvergleich |
| **C. Wettbewerb** — die Gegenseite ist besser verlinkt, nicht besser geschrieben                          | Backlink-Vergleich der drei genannten Konkurrenzseiten (nicht öffentlich belegbar, nur Anzeichen: Shops mit eigener Domain-Autorität)             | nicht messbar ohne Tool  |

**Reihenfolge:** A zuerst prüfen (kostenlos, 5 Minuten). Ist der Crawl neuer als die Änderung, fällt A weg — und dann bleibt B oder C.

---

## 4. Der eigentliche Befund: zwei Seiten, eine Absicht

|                    | `/camper-elektrik/spannungsabfall/`                        | `/camper-elektrik/kabelquerschnitt/`                        |
| ------------------ | ---------------------------------------------------------- | ----------------------------------------------------------- |
| Titel              | Spannungsabfall 12 V berechnen: Formel, Beispiel & Tabelle | Kabelquerschnitt-Tabelle 12 V nach Ampere: Rechner & Formel |
| Abschnitt „Formel" | ja                                                         | ja                                                          |
| Tabelle            | 2                                                          | 3                                                           |
| Rechner            | ja                                                         | ja                                                          |
| **Ranking**        | **#1 (p21)**                                               | **keins (p03)**                                             |

Beide Seiten beantworten dieselbe Frage aus zwei Richtungen: „Welchen Querschnitt brauche ich?" Das ist genau der Fall, den ich in `MESSUNG-2026-12-10` als Kannibalisierung markiert hatte — **mit der falschen Schlussfolgerung.** Ich hatte empfohlen zu konsolidieren, ohne zu wissen, welche Seite gewinnt. Jetzt ist es klar: **Spannungsabfall gewinnt.** Also darf nicht diese Seite angefasst werden, sondern die andere.

---

## 5. Zwei Wege, beide vertretbar

### Weg 1 — Differenzieren (empfohlen)

`/kabelquerschnitt/` wird zur **reinen Nachschlagetabelle**:

- Formel-Abschnitt entfernen, stattdessen ein Satz mit Verweis auf `/camper-elektrik/spannungsabfall/` („die Rechnung steht dort")
- Der verbleibende Unterschied ist echt: p03 fragt **nachschlagen**, p21 fragt **rechnen**
- Zusätzliche Achse, die nur diese Seite haben kann: **Absicherung** (`FUSE_MAP`, `designAmpacity`) — Strom → Querschnitt → Sicherung in einer Tabelle
- Ergebnis: zwei Seiten, zwei Absichten, keine Überschneidung

**Risiko:** Wenn Google die Absichten nicht trennt, verliert man weiter. Kein Verlust, weil aktuell nichts zu verlieren ist.

### Weg 2 — Konsolidieren

`/kabelquerschnitt/` per 301 auf `/spannungsabfall/`, Sitemap und Inventar nachziehen.

**Risiko:** Die Suchphrase „Kabelquerschnitt-Tabelle nach Ampere" ist die kommerziellere von beiden. Sie aufzugeben, weil eine andere Seite gewinnt, ist ein dauerhafter Verzicht.

**Empfehlung:** Weg 1. Weg 2 bleibt der Ausweg, wenn Weg 1 nach acht Wochen keine Bewegung zeigt.

---

## 6. Was ich nicht empfehle

| Nicht tun                                                                      | Grund                                                                             |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| Titelphrasen ändern                                                            | Er ist bereits die exakte Suchphrase — nur das Suffix darf sich ändern, siehe § 8 |
| Zweite Tabelle ergänzen                                                        | Es sind schon drei                                                                |
| Neue Seite zum Thema anlegen                                                   | Es gibt bereits zwei — eine dritte macht es schlimmer                             |
| In der Search Console „neu zur Indexierung" anstoßen, ohne den Crawl zu prüfen | Ohne Diagnose ist das ein Ritual                                                  |

---

## 7. Die eine Zahl, die zählt

**p21 ist von #4 auf #1 gestiegen, ohne dass jemand die Seite angefasst hat.**

Das ist der Beweis, dass auf dieser Domain Bewegung möglich ist — und dass sie nicht von Titelarbeit kommt. Was auch immer p21 nach vorn gebracht hat (Alter, Indexierung, Wettbewerb, interne Verlinkung), ist der Hebel, den p03 braucht.

**Die erste Frage ist deshalb nicht „wie optimiere ich p03", sondern „was ist bei p21 passiert, das bei p03 nicht passiert ist".**

---

## 8. Umsetzung von Weg 1 (Stand 11.12.2026)

Geändert wurde ausschließlich `content/kabelquerschnitt.ts` — eine Datei, keine Struktur, kein Layout, keine neue Seite, keine neue Tabelle.

| Was                                   | Vorher                                                     | Nachher                                                                  | Warum                                                                                             |
| ------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `lead`                                | komplette Formelherleitung mit κ, ΔU und Zahlenbeispiel    | „zum Nachschlagen", Verweis auf die Rechnerseite                         | Die Formel im ersten Absatz war die stärkste Überschneidung mit `/spannungsabfall/`               |
| Abschnitt `formel`                    | Formel, κ- und ΔU-Definition, Handrechnung, 4-Punkte-Liste | Abschnitt `wie-gerechnet`: zwei Sätze Herkunft der Werte + interner Link | Formelduplikat entfernt, Autorität bleibt bei der #1-Seite                                        |
| Abschnitt `spannungsfall` (2 % / 3 %) | eigener Abschnitt zur Grenzwahl                            | entfernt, Verweis steht im Lead und in der Tabelle                       | Grenzdiskussion gehört zur Rechnerseite                                                           |
| H2 der Kopftabelle                    | identisch mit der H1                                       | „Tabelle: Strom über Leitungslänge"                                      | H1 bleibt die Suchphrase, die H2 beschreibt jetzt die Achse                                       |
| `title` (Suffix)                      | „… nach Ampere: Rechner & Formel"                          | „… nach Ampere: Werte 10–150 A"                                          | Die Phrase bleibt vorn unverändert; das Versprechen „Formel" ist auf dieser Seite nicht mehr wahr |
| `description`                         | Formel- und Rechner-Versprechen                            | mm²-Spanne, Belastbarkeit, größte Sicherung                              | Snippet muss die Nachschlage-Absicht bedienen                                                     |
| FAQ „Wie berechne ich …"              | Formelweg mit Buchstaben                                   | Tabellenweg mit zwei Beispielwerten                                      | Antwort auf der Seite, die die Frage stellt                                                       |
| FAQ „32 A bei 12 V"                   | enthielt `A = 64 / 20,88 = 3,07 mm²`                       | Rechnung entfernt, Ergebnis und Sicherungsbegründung bleiben             | Kein zweiter Rechenweg im Index                                                                   |

**Unverändert:** H1 (exakte Suchphrase), Position der Ampere-Tabelle direkt unter dem Lead, `absoluteTitle`, alle Modellzahlen, die Achse Querschnitt → Belastbarkeit → größte Sicherung in `normreihe`.

**Neu geschärft:** Der Abschnitt `normreihe` ist jetzt der Grund, diese Seite zu verlinken statt `spannungsabfall` — er beantwortet „welche Sicherung zu welchem Querschnitt", was die Rechnerseite nicht tut. Die Beispiel-Tabelle trägt die Sicherung als eigene Spalte.

**Prüfstand:** `npm run check` grün, `npm run build` inklusive Export-Prüfung grün (47 Seiten, 0 Verstöße), Export enthält die Seite unter `/camper-elektrik/kabelquerschnitt/`.

**Abbruchkriterium:** Wenn p03 in acht Wochen (also Anfang Februar 2027) weder in den Top 10 noch über Position 20 hinaus ist, wird Weg 2 gezogen (301 auf `/camper-elektrik/spannungsabfall/`, Inventar und Sitemap nachziehen). Vorher nicht.

**Schritt 0, vor jeder weiteren Änderung:** In der Search Console prüfen, ob die URL nach `contentRevision: 2026-12-11` überhaupt neu gecrawlt wurde. Ohne diesen Nachweis misst man acht Wochen lang einen Crawl-Rückstand und nennt es Strategie.
