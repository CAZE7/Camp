# Audit: Warum Platz 1 kaum Besucher bringt — und was für KI-Sichtbarkeit fehlt

**Stand: 10.12.2026 | Geprüft am Code: `lib/seo/`, `app/`, `public/llms.txt`, 45 Seiten**

> **Kurzfassung, ohne Schönfärberei:** Die Seite ist technisch besser als fast alles im Markt. Trotzdem wird sie nicht deutlich wachsen — nicht wegen SEO-Fehlern, sondern weil **das Thema zu klein ist** und weil **die Rechenergebnisse für KI-Crawler unsichtbar sind**. Beides ist reparierbar, aber das eine kostet Monate, das andere Tage.

---

## 1) Was tatsächlich gut ist (damit du nicht das Falsche reparierst)

| Bereich             | Befund                                                                        |
| ------------------- | ----------------------------------------------------------------------------- |
| Seiteninventar      | 45 Seiten, eine Quelle (`inventory.ts`), Sitemap daraus abgeleitet            |
| Interne Verlinkung  | 0 Waisenseiten, Ø 14,9 Verweise, Tiefe max. 2                                 |
| Textmenge           | 1.000–3.400 Wörter pro Seite — **kein Thin Content**                          |
| Strukturierte Daten | WebPage, FAQPage, WebApplication, BreadcrumbList, Organization, Product/Offer |
| `llms.txt`          | vorhanden, gut gepflegt, mit Rechengrundlagen und Grenzen                     |
| Crawler-Zugang      | KI-Bots **nicht** blockiert (kein UA-Disallow) — das ist selten und richtig   |
| Rendering           | Inhalte im Roh-HTML, eine H1, ohne JS lesbar                                  |

**Fazit:** Wer hier „SEO nachrüsten" ruft, hat die Seite nicht angesehen. Die Basis ist stark.

---

## 2) Das eigentliche Problem: die Nachfrage, nicht die Sichtbarkeit

**Rechnung, die du nicht umgehen kannst:**

| Größe                                               | Wert                                           |
| --------------------------------------------------- | ---------------------------------------------- |
| Seiten                                              | 45                                             |
| Realistische Besucher pro Seite/Monat bei Platz 1–3 | 30–120                                         |
| **Summe**                                           | **1.400–5.400 Besucher/Monat**                 |
| Um 20.000/Monat zu erreichen                        | **~200 Seiten** oder ein Thema mit 10× Volumen |

**Warum Platz 1 so wenig bringt:** „kabelquerschnitt 12v berechnen" hat in Deutschland grob 300–800 Suchen/Monat. Platz 1 mit 30 % CTR = **90–240 Besucher**. Das ist kein Versagen — das ist die Größe des Lochs.

**Die harte Konsequenz:** Du hast den Camper-Elektrik-Markt in Deutschland **fast vollständig abgedeckt**. Mehr Seiten im gleichen Thema bringen ab hier nur noch 10–20 % mehr, nicht 10×.

---

## 3) KI-Sichtbarkeit: 8 konkrete Lücken (nach Wirkung sortiert)

### 🔴 Lücke 1 — Die Rechenergebnisse sind für KI unsichtbar

Deine Rechner rendern clientseitig (`CalculatorRenderer`). Ein KI-Crawler, der kein JS ausführt, sieht **das Formular, aber nie das Ergebnis**. Genau das Ergebnis wäre aber der zitierfähige Satz („10 A über 5 m bei 2,5 mm² ergeben 0,69 V = 5,7 % — zu viel").

**Fix:** Pro Rechner 10–20 **vorgerechnete Beispielzeilen als statische Tabelle im HTML**. Aufwand: 1 Tag pro Rechner, 4 Rechner = 4 Tage. **Wirkung: hoch** — das ist der Unterschied zwischen „wird gefunden" und „wird zitiert".

### 🔴 Lücke 2 — Keine externe Existenz (der eigentliche KI-Faktor)

KI-Modelle zitieren, was **auch woanders** steht. Deine `sameAs`-Liste enthält ein GitHub-Repo und einen Reddit-Account — das ist keine Präsenz, das ist ein Platzhalter. Kein Forumsthread, kein YouTube-Video, kein Wikipedia-Eintrag, keine Erwähnung in einer Camping-Community.

**Fix:** 20 echte Erwähnungen in 6 Monaten — Reddit r/Camper, Camper-Foren, 3 YouTube-Videos (Bildschirmaufnahme des Planers), Gastbeiträge auf 2 Camping-Blogs, Eintrag in 2 Verzeichnisse.

**Wirkung: sehr hoch, Aufwand: hoch (das ist Arbeit, nicht Code).** Ohne das bleibt KI-Sichtbarkeit Zufall.

### 🟠 Lücke 3 — Keine benennbare Expertise

Kein `Person`-Knoten, kein Autor, kein „wer hat das geschrieben". Kommentar in `jsonLd.ts`: _„keine Autoren"_ — bewusst, aber 2026 der falsche Weg. KI und Google bewerten **wer** eine Normaussage macht.

**Fix:** Eine reale Person mit Name, Foto, Qualifikation, `Person`-Schema, `author` an jedem Ratgeber. Wenn du keine Elektro-Qualifikation hast: **ehrlich benennen** („Softwareentwickler, kein Elektriker — Quellen und Grenzen sind auf jeder Seite genannt"). Das ist stärker als Anonymität.

### 🟠 Lücke 4 — Antworten stehen nicht oben

KI extrahiert den **ersten Absatz nach der H2**. Deine Seiten argumentieren, statt zu antworten. Die Struktur ist gut für Menschen, schlecht für Extraktion.

**Fix:** Pro H2 ein 1–2-Satz-„Kurzantwort"-Absatz (`<p class="answer">`), dann die Erklärung. Kein Umbau des Inhalts, nur ein Satz pro Abschnitt.

### 🟡 Lücke 5 — `llms.txt` ist eine Liste, kein Antwortvorrat

Deine `llms.txt` nennt Titel und Beschreibungen. Ein Modell, das „wie viel Watt Solar brauche ich im Winter" beantwortet, findet dort keine Zahl.

**Fix:** Abschnitt „Antworten" mit 20–30 Sätzen im Format _Frage → Antwort mit Zahl und Quelle_. Statische Datei heißt: bei jeder Inhaltsänderung manuell nachziehen — oder aus `content/` generieren.

### 🟡 Lücke 6 — Kein `Dataset`/`HowTo`/`DefinedTerm`

Die Rechentabellen sind ein Datensatz, den niemand sonst hat (`κ = 58`, 3-%-Grenze, 70-%-Derating). Das ist zitierbares Material — aber nicht als `Dataset` ausgezeichnet.

**Fix:** `Dataset`-Knoten für die Querschnittstabelle, `HowTo` für die Auslegungsschritte. 1 Tag.

### 🟡 Lücke 7 — Marken-/Vergleichsanfragen ungenutzt

Du hast eine Seite „Schaltplan-Programme im Vergleich" (12V-Planer, VoltPlan, OCIP, draw.io, KiCad). Das ist **die einzige Seite, die bei Wettbewerber-Suchen auftauchen kann** — und sie ist zu kurz (1.325 Wörter, keine Einzeltabellen pro Programm).

**Fix:** Ausbau zu „VoltPlan Alternative", „OCIP Erfahrungen", „12V-Planer vs. VoltPlan" — je eine eigene Seite mit echter Tabelle. Das sind die wenigen Queries, bei denen **Kaufabsicht** auf **schwachen Wettbewerb** trifft.

### 🟡 Lücke 8 — Keine Aktualitätssignale

Kein sichtbares „Zuletzt geprüft am" pro Seite, kein `dateModified` in der Auszeichnung.

**Fix:** Ein Datum pro Seite, sichtbar und im Schema. 2 Stunden.

---

## 4) Themen, die mehr Menschen bringen (mit ehrlicher Einschätzung)

| Thema                                                               | Warum es zieht                                                                                        | Realistisch für dich            | Urteil                       |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------- | ---------------------------- |
| **Wallbox / §14a / Zählerschrank**                                  | 10–30× Volumen von Camper-Elektrik, kaufkräftige Zielgruppe, Wettbewerb nur lokal                     | neue Cluster, 8–12 Seiten       | ✅ **stärkster Hebel**       |
| **Fahrzeug-spezifisch** (T6, Sprinter, Ducato, Transit)             | „elektrik vw t6 ausbau" ist in deinem System schon als **Lücke** markiert — 30 Fahrzeuge × 200 Suchen | 30 Seiten, je 1 Tag             | ✅ günstig, sicher           |
| **Fehler & Schäden** („Kabelbrand Camper", „Sicherung fliegt raus") | Angst-Suchen, hohe Verweildauer, kaum gute Treffer                                                    | 10 Seiten                       | ✅ schnell                   |
| **Kosten** („Camper Elektrik Kosten", „Solaranlage Camper Kosten")  | Kaufabsicht, kommerzielle Intention, AI-Overview-arm                                                  | 8 Seiten                        | ✅ mittel                    |
| **Balkonkraftwerk / Speicher / PV**                                 | großes Volumen                                                                                        | neuer Markt, starker Wettbewerb | ⚠️ nur mit Rechner-Vorsprung |
| **Weitere Definitionen** („Was ist ein MPPT")                       | 84–99 % AI-Overview                                                                                   | —                               | ❌ nicht bauen               |
| **Mehr Camper-Elektrik-Detailseiten**                               | Thema ist ausgeschöpft                                                                                | —                               | ❌ bringt 10 %, nicht 10×    |

---

## 5) Die unangenehme Gesamtrechnung

| Szenario                              | Aufwand   | Besucher/Monat | Ertrag (30 €/1.000) |
| ------------------------------------- | --------- | -------------- | ------------------- |
| Nur Feinschliff + KI-Fixes            | 3 Wochen  | 2.000–5.000    | 60–150 €            |
| + 30 Fahrzeugseiten + 10 Fehlerseiten | 3 Monate  | 6.000–10.000   | 180–300 €           |
| + Wallbox-Cluster (12 Seiten)         | 6 Monate  | 15.000–25.000  | 450–750 €           |
| Nur wenn Wallbox skaliert (40 Seiten) | 12 Monate | 40.000+        | 1.200 €+            |

**Das ist die Wahrheit:** SEO auf dieser Seite ist kein Einkommensmodell für die nächsten 6 Monate. Es ist ein **Asset-Aufbau**, der nach einem Jahr vielleicht 500–800 €/Monat trägt — vorausgesetzt, du baust das größere Thema.

---

## 6) Was ich dir nicht erzähle

- „Mit ein paar Optimierungen explodiert der Traffic" — nein. Das Thema ist zu klein.
- „KI-Sichtbarkeit bringt bald Kunden" — nein. KI-Referrals liegen aktuell im niedrigen einstelligen Prozentbereich. Das ist Markenverteidigung, kein Wachstumskanal.
- „Mehr Content löst es" — nein. Du hast mehr Content als der Markt Nachfrage hat.

## 7) Was ich dir stattdessen sage

**Die Reihenfolge, die ich vertreten würde:**

1. **4 Tage:** Rechenergebnisse statisch ins HTML (Lücke 1) — das ist der einzige KI-Fix mit sofortiger Wirkung.
2. **1 Woche:** Autorenseite + `Person`-Schema + Kurzantworten + `dateModified` (Lücken 3, 4, 8).
3. **3 Monate:** 30 Fahrzeugseiten + 10 Fehlerseiten (vorhandene Maschinerie, sichere Nachfrage).
4. **Ab Monat 4:** Wallbox-Cluster. **Das** ist die Entscheidung, die über Umsatz entscheidet — nicht SEO-Feinschliff am Camper-Thema.

Wenn du bei Camper bleibst, bleibt es bei 150–300 €/Monat. Wenn du wachsen willst, musst du das Thema wechseln — nicht die Technik.
