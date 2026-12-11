# CONTENT-SPEZIFIKATION

## Verbindliche Vorgabe für jede Seite — so genau, dass eine KI ohne Rückfrage liefern kann

**Stand: 10.12.2026 · Gilt für alle 217 Seiten · Ergänzt `IMPLEMENTIERUNGSPLAN-CONTENT-PLATTFORM.md`**
**Rangfolge bei Konflikt: diese Datei > Generator-Code > Prompt.**

---

# TEIL 1 — DAS ZIEL

## 1.1 In einem Absatz

**12v-planer.de wird die deutschsprachige Referenz für die Elektrik im _bestehenden_ Camper.** Nicht für den Neubau — für das Fahrzeug, das schon da steht und nachgerüstet, repariert oder verstanden werden muss. Jede Seite beantwortet genau eine Frage vollständig, mit prüfbaren Zahlen, mit einer Quelle für jede Zahl, mit einer klaren Grenze, und mit einem Rechner, der die Antwort auf das konkrete Fahrzeug des Lesers überträgt. Die Seite ist so gebaut, dass ein Mensch sie nach zwei Sätzen versteht und eine KI sie zitieren kann, ohne zu raten.

## 1.2 Woran man erkennt, dass eine Seite richtig ist

Ein Leser soll nach dem Lesen **eine Entscheidung treffen können** — nicht „informiert sein".

| Seite      | Entscheidung, die danach möglich ist                                                     |
| ---------- | ---------------------------------------------------------------------------------------- |
| Fahrzeug   | „Ich weiß, ob ich einen Ladebooster brauche oder ein Trennrelais reicht."                |
| Symptom    | „Ich weiß, an welcher Stelle ich als Nächstes messe — oder dass ich zur Fachkraft muss." |
| Komponente | „Ich weiß, welche Größe ich brauche und was sie kosten darf."                            |
| Anlage     | „Ich weiß, ob mein Vorhaben mit 200 Ah geht oder nicht."                                 |

**Wenn eine Seite diese Entscheidung nicht ermöglicht, ist sie falsch — egal wie gut sie geschrieben ist.**

## 1.3 Für wen

**Persona A — Der Nachrüster (40 %)**
35–55, hat einen gebrauchten Kastenwagen gekauft, will LiFePO4 statt AGM, hat Werkzeug, aber keine Elektroausbildung. Sucht: „was brauche ich, was kostet es, was mache ich falsch". Angst: teuer kaufen, falsch anschließen, abbrennen.

**Persona B — Der Ratlose (35 %)**
Steht auf dem Campingplatz, etwas funktioniert nicht. Zeitdruck, schlechtes Internet, Handy. Sucht: „warum lädt meine Batterie nicht". Braucht **Reihenfolge**, nicht Theorie. Bricht nach 20 Sekunden ab, wenn die Antwort nicht oben steht.

**Persona C — Der Planer (25 %)**
Will eine Anlage dimensionieren, kennt Grundbegriffe, will Zahlen und Tabellen. Sucht: Rechner, Querschnitte, Absicherung. Prüft jede Zahl auf Plausibilität — **hier ist ein Fehler tödlich für das Vertrauen.**

## 1.4 Was alle Seiten gemeinsam haben (Nicht verhandelbar)

1. **Antwort zuerst.** Die Kernaussage steht in den ersten 200 Zeichen nach der H1. Immer.
2. **Jede Zahl hat eine Quelle mit Datum.** Keine Ausnahme. Keine Zahl ohne Beleg.
3. **Jede Seite nennt ihre Grenze.** Abschnitt „Was diese Seite nicht leistet" ist Pflicht.
4. **Du-Anrede.** Konsequent, ohne Ausnahme, auch in Tabellen.
5. **Keine Werbung, die sich als Rat tarnt.** Affiliate ist gekennzeichnet, immer.
6. **Ein Ziel pro Seite.** Kein Abschnitt, der nur der Vollständigkeit dient.
7. **Der Leser ist kein Idiot, aber auch kein Elektroingenieur.** Fachbegriffe werden beim ersten Vorkommen in Klammern erklärt — einmal, nicht bei jedem Mal.

---

# TEIL 2 — SCHREIBREGELN (gelten überall)

## 2.1 Sprache und Ton

| Regel                                            | Wert                                                                                        |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| Anrede                                           | **du**, klein, konsequent                                                                   |
| Satzlänge                                        | Durchschnitt ≤ 14 Wörter, **kein Satz über 25 Wörter**                                      |
| Absatzlänge                                      | 1–3 Sätze. Mehr ist ein Absatz zu viel.                                                     |
| Zeitform                                         | Präsens. Vergangenheit nur bei Ereignissen.                                                 |
| Aktiv statt Passiv                               | „Der Booster lädt" — nicht „die Batterie wird geladen"                                      |
| Fachbegriff beim ersten Mal                      | _Ladebooster (Gleichspannungswandler, der die Aufbaubatterie mit geregelter Spannung lädt)_ |
| Keine Anglizismen, wo es ein deutsches Wort gibt | „Rechner", nicht „Calculator"; „Stückliste", nicht „Bill of Materials"                      |

## 2.2 Verbotene Formulierungen (Build bricht bei Treffer)

```
In der heutigen Zeit · Es ist wichtig zu beachten · Nicht nur … sondern auch
In diesem Artikel · Wie wir alle wissen · Grundsätzlich lässt sich sagen
Fazit: · Zusammenfassend · Abschließend · Im Folgenden · Taucht man tiefer ein
revolutionär · ultimativ · der beste · garantiert · kinderleicht · in Sekunden
nahtlos · mühelos · bahnbrechend · State of the Art · Game Changer
```

**Grund:** Jede dieser Wendungen signalisiert „hier steht nichts Konkretes". Ein Leser, der den Satz überspringen kann, ohne etwas zu verlieren, sollte ihn nicht lesen müssen.

## 2.3 Zahlen und Einheiten

| Element          | Format                                         | Beispiel                            |
| ---------------- | ---------------------------------------------- | ----------------------------------- |
| Tausendertrenner | Punkt                                          | `1.240 Wh`                          |
| Dezimaltrenner   | Komma                                          | `12,8 V`                            |
| Einheit          | Leerzeichen davor, außer bei Grad und Prozent  | `200 Ah`, `40 mm²`, `75 %`, `20 °C` |
| Spannung         | eine Nachkommastelle                           | `13,8 V`                            |
| Strom            | ganzzahlig, außer unter 10 A                   | `30 A`, `2,5 A`                     |
| Leistung         | ganzzahlig                                     | `420 Wp`                            |
| Geld             | Euro, ganzzahlig, Spanne mit Halbgeviertstrich | `140–260 €`                         |
| Datum            | `TT.MM.JJJJ`                                   | `10.12.2026`                        |

**Rundungsregel:** Nie mehr Genauigkeit vortäuschen, als die Quelle hat. `1.240 Wh` ist ehrlich, `1.238,4 Wh` nicht.

## 2.4 Quellenangabe (Format ist Pflicht)

Jede Zahl trägt im Fließtext eine hochgestellte Marke, die auf den Quellenblock verweist:

```html
Der T6 hat serienmäßig eine Lichtmaschine mit 140 A<sup><a href="#q1">1</a></sup
>.
```

Der Quellenblock am Seitenende:

```html
<section id="quellen" aria-labelledby="quellen-h">
  <h2 id="quellen-h">Quellen und Prüfung</h2>
  <ol>
    <li id="q1">Volkswagen Nutzfahrzeuge: <em>Aufbaurichtlinie T6</em>, Stand 03/2019, S. 42.</li>
  </ol>
  <p>Alle Werte geprüft am 10.12.2026 von [Name], Verfahren: Quellenabgleich.</p>
  <p>
    Recherche und Text mit KI-Unterstützung erstellt. Fachlich geprüft von [Name].
    <a href="/ki-transparenz/">Wie wir prüfen</a>.
  </p>
</section>
```

**Regel:** Eine Quelle ohne Datum ist keine Quelle. Ein Link ohne Titel ist keine Quelle. „Herstellerangaben" ist keine Quelle.

## 2.5 Der Grenzen-Abschnitt (Pflicht, immer derselbe Bauplan)

```html
<section aria-labelledby="grenzen">
  <h2 id="grenzen">Was diese Seite nicht leistet</h2>
  <ul>
    <li>Sie ersetzt keine Prüfung durch eine Elektrofachkraft.</li>
    <li>Sie nennt Richtwerte, keine verbindliche Auslegung nach DIN VDE 0100.</li>
    <li>Sie berücksichtigt keine individuellen Einbaubedingungen (Wärme, Leitungslänge, Bündelung).</li>
  </ul>
</section>
```

Je Seitentyp wird Punkt 2 und 3 angepasst, Punkt 1 bleibt **wörtlich** gleich.

---

# TEIL 3 — DIE VIER SEITENTYPEN (exakte Struktur)

Jede Struktur ist verbindlich: Reihenfolge, Überschriften, Wortzahl, Pflichtelemente.

## 3.1 FAHRZEUGSEITE — `/fahrzeuge/[slug]/`

**Ziel:** „Brauche ich einen Ladebooster — ja oder nein?"
**Länge:** 400–600 Wörter. **Reihenfolge unverändert.**

| #   | Element                                   | Inhalt                                                                                                                                      | Pflicht     |
| --- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| 1   | H1                                        | `{Modell}: Batterie, Lichtmaschine und was du nachrüsten musst`                                                                             | ja          |
| 2   | Kurzantwort                               | 1–2 Sätze, ≤ 200 Zeichen, enthält die Kernzahl (Lichtmaschine oder Batteriekapazität) **und** die Empfehlung                                | ja          |
| 3   | H2 „Was ab Werk verbaut ist"              | Tabelle mit 5 Zeilen: Starterbatterie (Ort/Typ/Ah), Aufbaubatterie, Lichtmaschine (A), intelligente Lichtmaschine (ja/nein), Ladeweg Aufbau | ja          |
| 4   | H2 „Wo es eng wird"                       | 2–4 bekannte Schwachstellen, je: **Symptom** (fett) → warum → was hilft. Je 2–3 Sätze.                                                      | ja, ≥ 2     |
| 5   | H2 „Nachrüsten: drei Wege"                | Tabelle: Weg / Aufwand / Kosten / sinnvoll wenn                                                                                             | ja, genau 3 |
| 6   | H2 „Beispielrechnung für dieses Fahrzeug" | Serverseitig gerechnete Tabelle + Rechner mit Preset                                                                                        | ja          |
| 7   | H2 „Was diese Seite nicht leistet"        | Standard + fahrzeugspezifische Zeile                                                                                                        | ja          |
| 8   | Quellenblock                              | ≥ 2 Quellen mit Datum                                                                                                                       | ja          |
| 9   | Interne Verweise                          | ≥ 3: zur passenden Komponente, zum Symptom, zum Rechner                                                                                     | ja          |

### Mustertext (verbindliches Niveau — so sieht es aus)

> # VW T6: Batterie, Lichtmaschine und was du nachrüsten musst
>
> **Kurzantwort:** Der T6 hat eine 140-A-Lichtmaschine und eine intelligente Ladespannung. Für eine LiFePO4-Aufbaubatterie brauchst du deshalb einen Ladebooster — ein Trennrelais reicht nicht.
>
> ## Was ab Werk verbaut ist
>
> | Bauteil                    | Wert                                | Anmerkung                                           |
> | -------------------------- | ----------------------------------- | --------------------------------------------------- |
> | Starterbatterie            | 72 Ah, Fahrersitzkonsole            | je nach Ausstattung auch im Motorraum               |
> | Aufbaubatterie (ab Werk)   | 75 Ah AGM, hinter Fahrersitz        | nur bei Camping-Ausbau                              |
> | Lichtmaschine              | 140 A<sup><a href="#q1">1</a></sup> | größere Maschine optional                           |
> | Intelligente Lichtmaschine | ja                                  | Ladespannung sinkt im Schubbetrieb auf unter 12,5 V |
> | Ladeweg Aufbau             | Trennrelais                         | schaltet nur bei laufendem Motor                    |
>
> ## Wo es eng wird
>
> **Die Aufbaubatterie lädt im Stand nicht voll.** Die intelligente Lichtmaschine regelt die Spannung ab, wenn die Starterbatterie voll ist. Das Trennrelais folgt dieser Regelung — die Aufbaubatterie bekommt dann 12,4 V statt 14,4 V. Ein Ladebooster hebt die Spannung wieder an.
>
> **AGM hält bei häufigen Teilladungen kürzer.** Wer viel kurz fährt, lädt selten voll. AGM verliert dadurch schleichend Kapazität — nach drei bis vier Jahren oft ein Drittel.
>
> ## Nachrüsten: drei Wege
>
> | Weg                      | Aufwand | Kosten    | sinnvoll wenn                          |
> | ------------------------ | ------- | --------- | -------------------------------------- |
> | Trennrelais behalten     | 0,5 h   | 0 €       | nur Blei-Säure, nur lange Fahrten      |
> | Ladebooster 30 A         | 3 h     | 180–350 € | LiFePO4 bis 200 Ah                     |
> | Ladebooster 50 A + Solar | 6 h     | 400–800 € | mehr als 200 Ah oder wenig Fahrbetrieb |
>
> ## Beispielrechnung für dieses Fahrzeug
>
> Für 2 Personen, 3 Tage, 160 Ah Nutzkapazität:
>
> | Größe                               | Wert              |
> | ----------------------------------- | ----------------- |
> | Tagesverbrauch                      | 1.240 Wh          |
> | Empfohlene Kapazität                | 372 Ah            |
> | Ladezeit über 30-A-Booster          | 8,4 h Fahrbetrieb |
> | Solarleistung für 2 Tage ohne Fahrt | 420 Wp            |
>
> Gerechnet am 10.12.2026 nach <a href="/methodik/">unserer Methodik</a>.
>
> ## Was diese Seite nicht leistet
>
> - Sie ersetzt keine Prüfung durch eine Elektrofachkraft.
> - Sie nennt Richtwerte, keine verbindliche Auslegung nach DIN VDE 0100.
> - Sie berücksichtigt keine individuellen Einbaubedingungen (Wärme, Leitungslänge, Bündelung).
> - Sie gilt für den T6, nicht für T6.1 mit anderer Ladeelektronik.

## 3.2 SYMPTOMSEITE — `/fehler/[slug]/`

**Ziel:** „Wo messe ich als Nächstes?"
**Länge:** 650–900 Wörter. **Das ist die längste Textsorte — hier zählt Vollständigkeit.**

| #   | Element                                           | Inhalt                                                                                | Pflicht     |
| --- | ------------------------------------------------- | ------------------------------------------------------------------------------------- | ----------- |
| 1   | H1                                                | `{Symptom}: was es bedeutet und wie du es eingrenzt`                                  | ja          |
| 2   | Kurzantwort                                       | Ursache in einem Satz + wichtigster erster Prüfschritt                                | ja          |
| 3   | Sicherheitshinweis (falls `severity: sicherheit`) | Roter Kasten **vor** allem anderen: „Nicht weiterarbeiten, wenn …"                    | bedingt     |
| 4   | H2 „Fünf Prüfungen in dieser Reihenfolge"         | Nummerierte Liste, je: **Prüfung** (fett), Werkzeug, erwarteter Wert, was es bedeutet | ja, genau 5 |
| 5   | H2 „Die häufigsten Ursachen"                      | Tabelle: Ursache / Wahrscheinlichkeit / Messung / Abhilfe — 8–12 Zeilen               | ja          |
| 6   | H2 „Wann du aufhören musst"                       | 3–5 Punkte, ab wann Fachkraft zwingend                                                | ja          |
| 7   | H2 „Was diese Seite nicht leistet"                | Standard                                                                              | ja          |
| 8   | Quellenblock                                      | ≥ 2                                                                                   | ja          |
| 9   | Verweise                                          | zum Fahrzeug, zur betroffenen Komponente, zum Rechner                                 | ja          |

### Mustertext (Auszug, verbindliches Niveau)

> # Sicherung fliegt raus: was es bedeutet und wie du es eingrenzt
>
> **Kurzantwort:** Eine Sicherung, die sofort wieder fliegt, zeigt einen Kurzschluss — nicht eine zu schwache Sicherung. Prüfe zuerst das Kabel, das zuletzt bewegt wurde.
>
> ## Fünf Prüfungen in dieser Reihenfolge
>
> 1. **Sicherung erneut einsetzen, ohne Verbraucher.** Werkzeug: keins. Erwartung: bleibt drin. Fliegt sie sofort, liegt der Fehler im Kabelweg, nicht im Gerät.
> 2. **Verbraucher einzeln zuschalten.** Werkzeug: keins. Erwartung: die Sicherung fliegt beim Zuschalten eines bestimmten Geräts. Damit ist der Kreis eingegrenzt.
> 3. **Widerstand des Kabels gegen Masse messen.** Werkzeug: Multimeter. Erwartung: unendlich. Ein Wert unter 1 Ω bedeutet Masseschluss.
> 4. **Sicherungswert gegen Kabelquerschnitt prüfen.** Werkzeug: Tabelle unten. Erwartung: die Sicherung schützt das Kabel, nicht das Gerät.
> 5. **Kabel auf Scheuerstellen prüfen.** Werkzeug: Sichtprüfung an Durchführungen. Erwartung: keine blanke Ader an Blech.
>
> ## Die häufigsten Ursachen
>
> | Ursache                        | Häufigkeit   | Messung                       | Abhilfe                  |
> | ------------------------------ | ------------ | ----------------------------- | ------------------------ |
> | Kabel an Blech durchgescheuert | häufig       | Widerstand gegen Masse < 1 Ω  | Kabel neu, Scheuerschutz |
> | Feuchtigkeit im Verteiler      | häufig       | optisch, Korrosion an Klemmen | trocknen, abdichten      |
> | Falscher Sicherungswert        | gelegentlich | Vergleich mit Tabelle         | passende Sicherung       |
> | Defektes Gerät                 | gelegentlich | Gerät einzeln abklemmen       | Gerät tauschen           |
> | Quetschung an Türdurchführung  | selten       | Sichtprüfung                  | Kabel erneuern           |
>
> ## Wann du aufhören musst
>
> - Wenn die Sicherung auch ohne Verbraucher fliegt und das Kabel nicht sichtbar beschädigt ist.
> - Wenn es nach verschmortem Kunststoff riecht.
> - Wenn du an 230 V arbeitest. Dort gilt: nur Fachkraft.

## 3.3 KOMPONENTENSEITE — `/komponenten/[slug]/`

**Ziel:** „Welche Größe, welcher Preis, was kaufe ich nicht?"
**Länge:** 500–750 Wörter.

| #   | Element                            | Inhalt                                                     | Pflicht               |
| --- | ---------------------------------- | ---------------------------------------------------------- | --------------------- |
| 1   | H1                                 | `{Bauteil}: wofür, welche Größe, was es kostet`            | ja                    |
| 2   | Kurzantwort                        | Zweck in einem Satz + Faustformel für die Größe            | ja                    |
| 3   | H2 „Wofür er da ist"               | 3 Sätze, keine Wiederholung der H1                         | ja                    |
| 4   | H2 „So bestimmst du die Größe"     | Formel (als Text) + Tabelle mit 4 Beispielgrößen           | ja                    |
| 5   | H2 „Wann du ihn nicht brauchst"    | 2–3 Fälle — **der ehrlichste Abschnitt der Seite**         | ja                    |
| 6   | H2 „Typische Fehlerbilder"         | 3–5 Zeilen: Fehlerbild → Ursache                           | ja                    |
| 7   | H2 „Preise"                        | Spanne mit Stand-Datum, Affiliate-Links **gekennzeichnet** | ja, wenn `priceRange` |
| 8   | H2 „Was diese Seite nicht leistet" | Standard                                                   | ja                    |
| 9   | Quellen + Verweise                 | ≥ 2 / ≥ 3                                                  | ja                    |

**Regel für Affiliate:** Vor dem ersten Affiliate-Link steht wörtlich:

> _Die folgenden Links sind Partnerlinks. Kaufst du darüber, erhalten wir eine Provision. Der Preis ändert sich für dich nicht. Wir empfehlen nur, was wir auch ohne Provision nennen würden — und sagen es, wenn wir etwas nicht empfehlen._

## 3.4 ANLAGENSEITE — `/anlagen/[slug]/`

**Ziel:** „Geht mein Vorhaben mit meiner Anlage — ja oder nein?"
**Länge:** 450–700 Wörter.

| #   | Element                                 | Inhalt                                                                                  | Pflicht     |
| --- | --------------------------------------- | --------------------------------------------------------------------------------------- | ----------- |
| 1   | H1                                      | `{Vorhaben}: Was es wirklich verbraucht und ob deine Anlage reicht`                     | ja          |
| 2   | Kurzantwort                             | Ja/Nein + die entscheidende Zahl                                                        | ja          |
| 3   | H2 „Was es wirklich zieht"              | Tabelle: Gerät / Leistung / Stunden pro Tag / Wh pro Tag — mit Mess- oder Rechenhinweis | ja          |
| 4   | H2 „Die Rechnung"                       | Serverseitig gerechnet: Tagesbedarf, benötigte Kapazität, Solarleistung                 | ja          |
| 5   | H2 „Drei Wege"                          | Tabelle: Weg / Aufwand / Kosten / passt wenn                                            | ja, genau 3 |
| 6   | H2 „Was diese Seite nicht leistet"      | Standard                                                                                | ja          |
| 7   | Quellen + Verweise + Rechner mit Preset | ja                                                                                      |

---

# TEIL 4 — SONDERSEITEN

| Seite              | Zweck               | Pflichtinhalt                                                                          |
| ------------------ | ------------------- | -------------------------------------------------------------------------------------- |
| `/ki-transparenz/` | Offenlegung         | Welche Schritte KI macht, welche nicht; wie geprüft wird; wie man Fehler meldet; Stand |
| `/korrekturen/`    | Korrekturlog        | Datum, Seite, alt → neu, Ursache, wer es gemeldet hat                                  |
| `/methodik/`       | Nachvollziehbarkeit | Woher die Formeln kommen, welche Normen zitiert werden, was ein Richtwert ist          |
| `/autor/[slug]/`   | E-A-T               | Wer prüft, welche Qualifikation, welche Grenzen der eigenen Qualifikation              |
| `/quellen/`        | Register            | Alle Quellen zentral, mit Datum und Verwendung                                         |

**`/ki-transparenz/` — verbindlicher Textkern:**

> Wir nutzen KI für Recherche-Struktur, Formulierungen und die Erstellung von Tabellen aus unseren Daten. Wir nutzen KI **nicht** für Normwerte, Preise, Messwerte oder Empfehlungen. Jede Zahl stammt aus einer Quelle, die im Quellenblock der Seite steht. Jede Seite wird vor Veröffentlichung von einer Person geprüft; das Prüfdatum steht auf der Seite. Wenn du einen Fehler findest, schreib an [Adresse] — wir korrigieren und dokumentieren es unter <a href="/korrekturen/">Korrekturen</a>.

---

# TEIL 5 — SEO-FELDER (exakt)

| Feld          | Regel                                                                                                  | Muster                                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `title`       | ≤ 60 Zeichen, beginnt mit dem Suchbegriff, kein Marken-Suffix                                          | `Sicherung fliegt raus: Ursachen eingrenzen`                                                                           |
| `description` | 140–155 Zeichen, enthält die Kurzantwort, keine Wiederholung des Titels                                | `Eine Sicherung, die sofort fliegt, zeigt einen Kurzschluss. Fünf Prüfungen in Reihenfolge, neun Ursachen, Messwerte.` |
| `slug`        | klein, Bindestrich, keine Umlaute, ≤ 4 Wörter                                                          | `sicherung-fliegt-raus`                                                                                                |
| H1            | 1× pro Seite, enthält den Suchbegriff, darf länger als der Titel sein                                  | `Sicherung fliegt raus: was es bedeutet und wie du es eingrenzt`                                                       |
| Canonical     | selbst                                                                                                 | `https://12v-planer.de/fehler/sicherung-fliegt-raus/`                                                                  |
| Schema        | `Article` + `Person` + `BreadcrumbList`; bei Komponenten zusätzlich `Product` **nur** bei echtem Preis | siehe `lib/seo/jsonLd.ts`                                                                                              |
| Interne Links | ≥ 3 rein, ≥ 3 raus, Ankertext beschreibend                                                             | „Ladebooster richtig auslegen" statt „hier klicken"                                                                    |
| Alt-Texte     | beschreiben den Inhalt, nicht das Bild                                                                 | `Sicherungshalter mit 15-A-Sicherung im Aufbauverteiler`                                                               |

---

# TEIL 6 — KOMPONENTEN (Props und Verhalten)

## 6.1 `SourceBlock`

```ts
type SourceBlockProps = {
  sources: readonly { id: string; title: string; publisher: string; date: string; url?: string }[];
  lastVerified: string;
  verifiedBy: string;
  method: 'quellenabgleich' | 'nachgerechnet' | 'eigene-messung' | 'gegenlesen';
};
```

Rendert `<section id="quellen">` mit nummerierter Liste, Prüfzeile, KI-Hinweis. **Ohne JavaScript vollständig lesbar.**

## 6.2 `PresetCalculator`

```ts
type PresetCalculatorProps = {
  calculatorId: 'kabelquerschnitt' | 'spannungsabfall' | 'batteriekapazitaet' | 'solaranlage';
  preset: { dailyWh: number; days: number; solarW: number; inverterW: number };
  /** Serverseitig gerechnet — steht VOR dem interaktiven Teil im HTML. */
  exampleResult: { label: string; value: string }[];
};
```

**Regel:** `exampleResult` wird zur Buildzeit berechnet und serverseitig gerendert. Der interaktive Rechner steht **darunter**, nicht darüber. Wer kein JS hat, bekommt trotzdem die Antwort.

## 6.3 `SafetyBox`

Nur bei `severity: sicherheit`. Erscheint **vor** der Kurzantwort, rot umrandet, `role="alert"`. Maximal 3 Punkte, jeder mit „wenn …".

## 6.4 `AffiliateDisclosure`

Erscheint **vor** dem ersten Partnerlink, nie darunter. Wortlaut verbindlich (siehe 3.3).

---

# TEIL 7 — DER PROMPT-VERTRAG

Damit jede KI dasselbe Ergebnis liefert, bekommt sie genau diesen Block plus ein Profil.

```
ROLLE
Du schreibst eine Seite für 12v-planer.de. Du bist kein Marketingschreiber.
Du bist jemand, der einem erwachsenen Menschen mit Werkzeug erklärt, was er
als Nächstes tun soll.

EINGABE
Ein JSON-Profil (kind, slug, Felder, provenance). Du erfindest NICHTS hinzu.
Jede Zahl im Text muss im Profil stehen oder aus provenance.refs belegt sein.

AUSGABE
Markdown mit exakt diesen Überschriften in dieser Reihenfolge:
  # {H1}
  **Kurzantwort:** {≤ 200 Zeichen}
  ## Was ab Werk verbaut ist        (nur Fahrzeug)
  ## Wo es eng wird                 (nur Fahrzeug)
  ## Nachrüsten: drei Wege          (nur Fahrzeug)
  ## Fünf Prüfungen in dieser Reihenfolge  (nur Symptom)
  ## Die häufigsten Ursachen        (nur Symptom)
  ## Wann du aufhören musst         (nur Symptom)
  ## Wofür er da ist                (nur Komponente)
  ## So bestimmst du die Größe      (nur Komponente)
  ## Wann du ihn nicht brauchst     (nur Komponente)
  ## Typische Fehlerbilder          (nur Komponente)
  ## Preise                         (nur Komponente, wenn priceRange)
  ## Was es wirklich zieht          (nur Anlage)
  ## Die Rechnung                   (nur Anlage)
  ## Drei Wege                      (nur Anlage)
  ## Was diese Seite nicht leistet  (immer)

VERBOTEN
- Zahlen, die nicht im Profil stehen
- Normzitate ohne Quelle
- Superlative, Werbesprache, Füllsätze (Liste in Teil 2.2)
- Sätze über 25 Wörter
- Behauptungen über eigene Tests, die es nicht gab
- Empfehlungen ohne Bedingung („nimm X" → „nimm X, wenn …")

PRÜFUNG VOR ABGABE
1. Steht die Antwort in den ersten 200 Zeichen?
2. Hat jede Zahl eine Quellenmarke?
3. Steht im Grenzen-Abschnitt die Standardzeile wörtlich?
4. Ist jeder Satz unter 25 Wörtern?
5. Würde ein Leser nach dem Text eine Entscheidung treffen können?
Wenn eine Antwort „nein" ist: überarbeiten, nicht abgeben.
```

---

# TEIL 8 — ABNAHME-CHECKLISTE (pro Seite, vor Veröffentlichung)

**Inhalt**

- [ ] Kurzantwort ≤ 200 Zeichen, enthält eine Zahl und eine Empfehlung
- [ ] Alle Pflichtabschnitte des Typs vorhanden, in der vorgegebenen Reihenfolge
- [ ] Jede Zahl hat eine Quellenmarke
- [ ] Quellenblock mit Datum je Quelle, Prüfdatum, Prüfer, Verfahren
- [ ] „Was diese Seite nicht leistet" vorhanden, Standardzeile wörtlich
- [ ] Kein Satz über 25 Wörter (maschinell geprüft)
- [ ] Keine verbotene Formulierung (maschinell geprüft)
- [ ] Wortzahl im Korridor des Typs

**Technik**

- [ ] `title` ≤ 60 Zeichen, `description` 140–155
- [ ] H1 genau einmal, enthält den Suchbegriff
- [ ] Canonical korrekt
- [ ] Schema valide (`Article` + `Person` + `BreadcrumbList`)
- [ ] ≥ 3 interne Verweise rein, ≥ 3 raus, Ankertexte beschreibend
- [ ] Ergebnis-Tabelle serverseitig im HTML (per `curl` geprüft)
- [ ] Ohne JavaScript sind ≥ 60 % des Textes lesbar
- [ ] axe ohne Befund
- [ ] HTML ≤ 60 KB gzip, JS ≤ 120 KB gzip
- [ ] KI-Hinweis sichtbar

**Ethik**

- [ ] Kein Affiliate-Link ohne Kennzeichnung davor
- [ ] Kein Preis ohne Stand-Datum
- [ ] Keine Empfehlung ohne Bedingung
- [ ] Keine Normaussage außerhalb von `lib/vde-standards.ts`

---

# TEIL 9 — DAS ZIELBILD JE CLUSTER

Damit klar ist, **was** entsteht — nicht nur wie es aussieht.

| Cluster              | Was danach existiert                                                                                                              | Was der Leser danach kann                                       |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| **Fahrzeuge (32)**   | Für die 32 häufigsten Basisfahrzeuge ein Steckbrief mit Werkszustand, Schwachstellen, drei Nachrüstwegen und vorbefülltem Rechner | „Ich weiß, ob mein Fahrzeug einen Booster braucht."             |
| **Symptome (60)**    | Für die 60 häufigsten Ausfälle ein Diagnoseweg mit fünf Prüfungen in Reihenfolge und einer Abbruchbedingung                       | „Ich weiß, wo ich morgen messe."                                |
| **Komponenten (40)** | Für 40 Bauteile: Zweck, Größenbestimmung, Fehlerbilder, Preispanne, wann man es **nicht** braucht                                 | „Ich weiß, was ich kaufe — und was nicht."                      |
| **Anlagen (28)**     | Für 28 Vorhaben: echter Verbrauch, Rechnung, drei Wege, Kosten                                                                    | „Ich weiß, ob mein Plan realistisch ist."                       |
| **Rechner (12)**     | Zwölf Werkzeuge, die die Antwort auf das konkrete Fahrzeug übertragen                                                             | „Ich habe eine Zahl für **mein** Setup, nicht eine allgemeine." |

**Die Summe:** 217 Seiten, auf denen jeder Satz eine Quelle hat, jede Seite eine Entscheidung ermöglicht und keine Seite behauptet, mehr zu sein, als sie ist.

---

# TEIL 10 — WAS DIESE SPEZIFIKATION NICHT REGELT

- Design, Farben, Abstände → `GOVERNANCE.md` und Design-Token (Bestand, unverändert)
- Routing-Details → `lib/seo/topics.ts` und `inventory.ts`
- Rechenlogik → `lib/electrical.ts` und `lib/vde-standards.ts` (nie dupliziert)
- Deployment → `deploy.yml` (Bestand)

**Bei Widerspruch gilt der Bestand.** Diese Spezifikation beschreibt Inhalt, nicht Architektur.

---

---

# TEIL 11 — DIE PRODUKTIONSKETTE

Jede Seite durchläuft sechs Stufen. **Keine Stufe darf übersprungen werden, jede hat eine Abbruchbedingung.**

| Stufe | Name      | Eingabe              | Ausgabe                       | Bricht ab, wenn                                  |
| ----- | --------- | -------------------- | ----------------------------- | ------------------------------------------------ |
| **1** | Profil    | Handarbeit + Quellen | `content/data/**/*.ts`        | Datei nicht typkonform                           |
| **2** | Guard     | Profil               | `ok` oder Fehlerliste         | ein Feld ungültig **oder** eine Zahl ohne Quelle |
| **3** | Generator | valides Profil       | `ContentModule` (reine Daten) | Pflichtfeld für eine Sektion fehlt               |
| **4** | Render    | `ContentModule`      | HTML im Export                | Sektion leer                                     |
| **5** | Prüfung   | HTML im Export       | Bericht                       | eine der 22 Prüfungen rot                        |
| **6** | Freigabe  | grüner Bericht       | Sitemap-Eintrag               | `lastVerified` > 180 Tage                        |

**Warum diese Reihenfolge logisch ist:** Stufe 2 kann nur prüfen, was Stufe 1 geliefert hat. Stufe 3 kann nur bauen, was Stufe 2 freigegeben hat. Stufe 5 kann nur prüfen, was tatsächlich ausgeliefert wurde — nicht, was beabsichtigt war. **Eine Prüfung vor dem Export prüft Absichten; eine Prüfung nach dem Export prüft das Artefakt.** Deshalb liegt Stufe 5 nach Stufe 4.

**Grundsatz:** Fällt Stufe 5 rot aus, wird **nicht** die Prüfung gelockert, sondern Stufe 1 oder 3 korrigiert.

---

# TEIL 12 — DIE 22 PRÜFUNGEN

Alle Prüfungen sind wiederverwendbar und werden über ihre ID referenziert. Jede hat eine Schwelle und eine Fehlerklasse.

| ID       | Prüft                    | Wie                                         | Schwelle                                          | Klasse  |
| -------- | ------------------------ | ------------------------------------------- | ------------------------------------------------- | ------- |
| **V-01** | Kurzantwort              | Text nach H1 bis zur ersten H2              | vorhanden, ≤ 200 Zeichen, enthält ≥ 1 Ziffer      | Build   |
| **V-02** | Pflichtabschnitte        | Liste der H2 gegen Typ-Soll                 | vollständig, Reihenfolge exakt                    | Build   |
| **V-03** | Quellenmarke je Zahl     | jede Zahl im Fließtext, gefolgt von `<sup>` | 0 Zahlen ohne Marke                               | Build   |
| **V-04** | Quellenblock             | `<section id="quellen">`                    | ≥ 2 Quellen, jede mit Datum                       | Build   |
| **V-05** | Grenzen                  | Abschnitt + Standardzeile                   | Standardzeile wörtlich vorhanden                  | Build   |
| **V-06** | Satzlänge                | Sätze splitten, zählen                      | kein Satz > 25 Wörter                             | Build   |
| **V-07** | Verbotene Formulierungen | Liste aus Teil 2.2                          | 0 Treffer                                         | Build   |
| **V-08** | Wortzahl                 | Text ohne Navigation                        | im Korridor des Typs                              | Build   |
| **V-09** | Titel/Description        | `<title>`, `<meta name="description">`      | Title ≤ 60, Desc 140–155                          | Build   |
| **V-10** | H1                       | `<h1>` zählen                               | genau 1                                           | Build   |
| **V-11** | Canonical                | `<link rel="canonical">`                    | = eigene URL, mit `/` am Ende                     | Build   |
| **V-12** | Schema                   | JSON-LD parsen                              | `Article` + `Person` + `BreadcrumbList` vorhanden | Build   |
| **V-13** | Interne Verweise         | `linkGraph`                                 | ≥ 3 rein, ≥ 3 raus                                | Build   |
| **V-14** | Beispieltabelle ohne JS  | HTML mit deaktiviertem JS                   | Tabelle + ≥ 3 Zahlen vorhanden                    | Build   |
| **V-15** | Statischer Textanteil    | Text mit/ohne `<script>`                    | ≥ 60 % lesbar                                     | Build   |
| **V-16** | Barrierefreiheit         | axe-core                                    | 0 Verstöße (serious/critical)                     | Build   |
| **V-17** | Größenbudget             | gzip                                        | HTML ≤ 60 KB, JS ≤ 120 KB                         | Build   |
| **V-18** | KI-Hinweis               | Quellenblock                                | Satz vorhanden                                    | Build   |
| **V-19** | Affiliate-Offenlegung    | Position im DOM                             | Offenlegung **vor** erstem Partnerlink            | Build   |
| **V-20** | Normaussage              | Abgleich mit `lib/vde-standards.ts`         | jede Norm nur mit Quelle aus dem Register         | Build   |
| **V-21** | Duplikat                 | 8-Gramm-Jaccard gegen alle Seiten           | < 0,30                                            | Build   |
| **V-22** | Aktualität               | `lastVerified`                              | ≤ 180 Tage, nicht in der Zukunft                  | Sitemap |

**Klassen:**

- **Build** — Seite wird nicht gebaut, Deployment bricht ab.
- **Sitemap** — Seite bleibt erreichbar, verschwindet aber aus der Sitemap.

**Regel:** Keine Prüfung ist „Warnung". Es gibt genau zwei Zustände: grün oder nicht ausgeliefert.

---

# TEIL 13 — FELD → ABSCHNITT → PRÜFUNG

Damit kein Satz aus dem Nichts entsteht: Jede Sektion hat eine Datenquelle.

## 13.1 Fahrzeug

| Abschnitt              | Quelle im Profil                                                                                          | Prüfungen  |
| ---------------------- | --------------------------------------------------------------------------------------------------------- | ---------- |
| Kurzantwort            | `model`, `alternator.amps`, `alternator.smartAlternator`, `charging.dcDcRequired`, `battery.type`         | V-01, V-03 |
| Werkszustand (Tabelle) | `battery.*`, `alternator.*`, `charging.*`                                                                 | V-02, V-03 |
| Schwachstellen         | `knownIssues[].issue/.causeClass/.fix`                                                                    | V-03, V-06 |
| Drei Wege              | `charging.relayPossible`, `charging.dcDcRequired`, `charging.maxChargeA` + Preise aus Komponentenprofilen | V-03, V-19 |
| Beispielrechnung       | `preset.*` → `lib/electrical.ts`                                                                          | V-14       |
| Grenzen                | statisch + `model`                                                                                        | V-05       |

## 13.2 Symptom

| Abschnitt          | Quelle                                         | Prüfungen  |
| ------------------ | ---------------------------------------------- | ---------- |
| Kurzantwort        | `symptom`, `causes[0]`                         | V-01       |
| Sicherheitshinweis | `severity`, `stopCondition`                    | V-02       |
| Fünf Prüfungen     | `checks[].step/.tool/.expected`                | V-02, V-06 |
| Ursachen           | `causes[].cause/.likelihood/.measurement/.fix` | V-03       |
| Aufhören           | `stopCondition`                                | V-05       |

## 13.3 Komponente

| Abschnitt        | Quelle                                      | Prüfungen  |
| ---------------- | ------------------------------------------- | ---------- |
| Kurzantwort      | `function`, `sizing.formula`                | V-01       |
| Größe bestimmen  | `sizing.calculatorId` → `lib/electrical.ts` | V-14       |
| Wann nicht nötig | `failureModes`, `category`                  | V-02       |
| Fehlerbilder     | `failureModes[].mode/.sign`                 | V-06       |
| Preise           | `priceRange`, `affiliate[]`                 | V-19, V-03 |

## 13.4 Anlage

| Abschnitt   | Quelle                              | Prüfungen |
| ----------- | ----------------------------------- | --------- |
| Kurzantwort | `goal`, `loads[]` Summe             | V-01      |
| Verbrauch   | `loads[].device/.watt/.hoursPerDay` | V-03      |
| Rechnung    | `preset.*` → `lib/electrical.ts`    | V-14      |
| Drei Wege   | `costRange`                         | V-03      |

---

# TEIL 14 — PRODUKTIONSPROTOKOLL FAHRZEUGSEITE

**Reihenfolge ist verbindlich. Jeder Schritt nennt Eingabe, Ausgabe, Prüfung und Verhalten bei Fehler.**

### FZ-01 · Profil laden und validieren

- **Eingabe:** `content/data/vehicles/{slug}.ts`
- **Ausgabe:** typisiertes `VehicleProfile`
- **Prüfung:** `guardProfile()` → `{ ok: true }`
- **Fehler:** Build bricht, Fehlerliste mit Feldpfad. Kein Weitermachen.

### FZ-02 · Slug und Route prüfen

- **Eingabe:** `slug`
- **Regel:** `^[a-z0-9]+(-[a-z0-9]+){0,3}$`, global eindeutig
- **Prüfung:** Duplikat-Test über alle Profile
- **Fehler:** Build bricht (kollidierende Route wäre ein stiller Überschreiber)

### FZ-03 · Titel bauen

- **Eingabe:** `model`
- **Muster:** `{model}: Batterie, Lichtmaschine und Nachrüstung`
- **Prüfung:** V-09 (≤ 60 Zeichen), kein Modell doppelt
- **Fehler:** Kürzen auf `{model}: Elektrik und Nachrüstung`

### FZ-04 · Description bauen

- **Eingabe:** Kurzantwort aus FZ-06
- **Muster:** `{Kurzantwort ohne Punkt}. Werte, drei Nachrüstwege, Rechner.`
- **Prüfung:** V-09 (140–155 Zeichen)
- **Fehler:** Wenn < 140: zweiten Satz aus `knownIssues[0].issue` anhängen. Wenn > 155: kürzen, nie abschneiden.

### FZ-05 · H1 bauen

- **Muster:** `{model}: Batterie, Lichtmaschine und was du nachrüsten musst`
- **Prüfung:** V-10
- **Fehler:** Build bricht

### FZ-06 · Kurzantwort schreiben ★

- **Eingabe:** `model`, `alternator.amps`, `alternator.smartAlternator`, `charging.dcDcRequired`, `battery.type`
- **Muster (wörtlich, nur Einsetzungen):**
  `{model} hat eine {amps}-A-Lichtmaschine{smart ? ' mit intelligenter Ladespannung' : ''}. Für eine {batteryLabel}-Aufbaubatterie {dcDc ? 'brauchst du einen Ladebooster' : 'reicht ein Trennrelais'}.`
- **Invariante I-01:** Enthält der Satz „Ladebooster", muss `dcDcRequired === true` sein. Enthält er „Trennrelais", muss `dcDcRequired === false` sein.
- **Prüfung:** V-01 + I-01
- **Fehler:** Build bricht. **Die Empfehlung darf nicht frei formuliert werden.**

### FZ-07 · Tabelle Werkszustand

- **Eingabe:** `battery.*`, `alternator.*`, `charging.*`
- **Regel:** Genau 5 Zeilen in fester Reihenfolge: Starterbatterie · Aufbaubatterie · Lichtmaschine · Intelligente Lichtmaschine · Ladeweg Aufbau
- **Prüfung:** V-02 (Zeilenzahl), V-03 (jede Zahl mit Marke)
- **Fehler:** Fehlt ein Wert → Zeile entfällt **nicht**, sondern Build bricht (sonst entsteht eine unvollständige Tabelle, die wie Vollständigkeit aussieht)

### FZ-08 · Schwachstellen (je Eintrag ein Block)

- **Eingabe:** `knownIssues[i]` mit `issue`, `causeClass`, `fix`
- **Erlaubte `causeClass`:** `lichtmaschine` · `teilladung` · `alter` · `verkabelung` · `waerme`
- **Muster je Klasse (wörtlich):**
  - `lichtmaschine` → „Die intelligente Lichtmaschine regelt die Spannung ab, wenn die Starterbatterie voll ist."
  - `teilladung` → „Wer viel kurz fährt, lädt selten voll."
  - `alter` → „Die Kapazität sinkt mit jedem Jahr, in dem selten voll geladen wird."
  - `verkabelung` → „Der Querschnitt begrenzt den Ladestrom stärker als die Lichtmaschine."
  - `waerme` → „Bei Wärme sinkt die Ladespannung, bei Kälte die Aufnahmefähigkeit."
- **Aufbau:** `<p><strong>{issue}.</strong> {Klassensatz} {fix}</p>`
- **Invariante I-02:** `causeClass === 'lichtmaschine'` nur zulässig, wenn `smartAlternator === true`
- **Prüfung:** V-03, V-06, I-02
- **Fehler:** Build bricht

### FZ-09 · Drei Wege

- **Eingabe:** `charging.*` + Preise aus `/komponenten/ladebooster` und `/komponenten/solarpanel`
- **Regel:** Genau 3 Zeilen in fester Reihenfolge:
  1. Status quo (nur wenn `relayPossible`) — Kosten `0 €`
  2. Ladebooster — Kosten = `priceRange` des Ladebooster-Profils
  3. Ladebooster + Solar — Kosten = Booster + Panel
- **Invariante I-03:** Jede Kostenangabe muss im referenzierten Komponentenprofil als `priceRange` existieren (± 5 %). Keine erfundene Zahl.
- **Invariante I-04:** Ist `relayPossible === false`, entfällt Zeile 1 — dann genau 2 Zeilen, und das muss im Text benannt werden („ein Trennrelais ist bei diesem Fahrzeug nicht sinnvoll, weil …").
- **Prüfung:** V-03, I-03, I-04
- **Fehler:** Build bricht

### FZ-10 · Beispielrechnung

- **Eingabe:** `preset.dailyWh`, `preset.days`, `preset.solarW`, `preset.inverterW`
- **Berechnung:** `lib/electrical.ts`, keine eigene Formel
- **Ausgabe:** Tabelle mit 4 Zeilen: Tagesverbrauch · Empfohlene Kapazität · Ladezeit über Booster · Solarleistung
- **Prüfung:** V-14 (ohne JS vorhanden), Nachrechnung stimmt mit `lib/` überein
- **Fehler:** Build bricht

### FZ-11 · Grenzen

- Standardzeile aus Teil 2.5 **wörtlich** + eine fahrzeugspezifische Zeile: „Sie gilt für den {model}, nicht für andere Modelljahre mit abweichender Ladeelektronik."
- **Prüfung:** V-05

### FZ-12 · Quellen

- `provenance.refs` auflösen gegen `content/sources/registry.ts`
- **Prüfung:** V-04, V-20
- **Fehler:** Unbekannte `SourceId` → Build bricht

### FZ-13 · Interne Verweise

- Genau 3 Pflichtverweise: passende Komponente, passendes Symptom, Rechner mit Preset
- **Prüfung:** V-13
- **Fehler:** Build bricht

### FZ-14 · Schema

- `Article` + `Person` + `BreadcrumbList`; `dateModified` = `lastVerified`
- **Prüfung:** V-12

### FZ-15 · Sammelprüfung

- V-01 bis V-21 in einem Lauf
- **Fehler:** Bericht mit Seiten-ID und Prüfungs-ID, Exit 1

---

# TEIL 15 — PRODUKTIONSPROTOKOLL SYMPTOMSEITE

### SY-01 · Profil validieren

wie FZ-01, Typ `SymptomProfile`

### SY-02 · Sicherheitsstufe auswerten

- **Eingabe:** `severity` ∈ {`sicherheit`, `funktion`, `komfort`}
- **Regel:** Bei `sicherheit` erscheint `SafetyBox` **vor** der Kurzantwort im DOM
- **Invariante I-05:** `severity === 'sicherheit'` ⇒ `stopCondition` muss ≥ 3 Punkte enthalten
- **Prüfung:** V-02, I-05

### SY-03 · Titel

- Muster: `{Kurzform des Symptoms}: Ursachen eingrenzen`
- **Prüfung:** V-09

### SY-04 · H1

- Muster: `{Symptom}: was es bedeutet und wie du es eingrenzt`
- **Prüfung:** V-10

### SY-05 · Kurzantwort ★

- **Eingabe:** `causes[0].cause`, `checks[0].step/.tool`
- **Muster:** „{causes[0].cause} — nicht {häufigste Fehlannahme}. Prüfe zuerst {checks[0].step}."
- **Invariante I-06:** Die genannte Ursache muss `causes[0]` sein (höchste Wahrscheinlichkeit). Kein freier Text.
- **Prüfung:** V-01, I-06

### SY-06 · Fünf Prüfungen ★

- **Eingabe:** `checks[]`
- **Regel:** Genau 5, `step` lückenlos 1–5
- **Werkzeug-Vokabular mit Rang:** `keins`(0) · `sicht`(1) · `multimeter`(2) · `zange`(3) · `demontage`(4)
- **Invariante I-07:** Die Ränge müssen über die Schritte **monoton nicht fallend** sein — von harmlos zu invasiv. Ein Demontageschritt darf nie vor einer Sichtprüfung stehen.
- **Prüfung:** V-02, I-07
- **Fehler:** Build bricht (falsche Reihenfolge kostet den Leser Zeit oder Sicherheit)

### SY-07 · Ursachen-Tabelle

- **Regel:** 8–12 Zeilen, sortiert nach `likelihood` (häufig → gelegentlich → selten)
- **Invariante I-08:** Jede `measurement` muss eine Einheit oder einen Vergleichsoperator enthalten (`< 1 Ω`, `12,4 V`, `> 30 min`)
- **Invariante I-09:** Jede `fix` beginnt mit einem Verb im Imperativ („Tausche", „Prüfe", „Dichte")
- **Prüfung:** V-03, I-08, I-09

### SY-08 · Aufhören-Abschnitt

- **Eingabe:** `stopCondition[]`
- **Regel:** 3–5 Punkte, jeder beginnt mit „Wenn"
- **Prüfung:** V-05

### SY-09 … SY-16

Quellen, Verweise, Grenzen, Schema, Beispiel, Sammelprüfung — analog FZ-11 bis FZ-15.

---

# TEIL 16 — PRODUKTIONSPROTOKOLL KOMPONENTENSEITE

### KO-01 · Profil validieren

Typ `ComponentProfile`

### KO-02 · Titel

`{Bauteil}: wofür, welche Größe, was es kostet` — V-09

### KO-03 · H1

gleich dem Titel-Muster in Langform — V-10

### KO-04 · Kurzantwort

- **Eingabe:** `function`, `sizing.formula`
- **Muster:** „{function} — die Größe folgt aus {Formel in Worten}. Bei {Beispielwert} sind das {Ergebnis}."
- **Invariante I-10:** Das Ergebnis muss aus `lib/electrical.ts` stammen, nicht geschätzt
- **Prüfung:** V-01, V-14

### KO-05 · „Wofür er da ist"

- 3 Sätze, keine Wiederholung der H1 (Jaccard gegen H1 < 0,2)

### KO-06 · „So bestimmst du die Größe" ★

- **Eingabe:** `sizing.formula`, `sizing.calculatorId`
- **Invariante I-11:** `sizing.formula` muss den Namen einer Funktion aus `lib/electrical.ts` nennen (Whitelist-Prüfung)
- **Tabelle:** 4 Beispielgrößen, jede mit Eingangswert und Ergebnis
- **Prüfung:** I-11, V-14

### KO-07 · „Wann du ihn nicht brauchst"

- **Regel:** ≥ 2 Punkte, jeder ist ein Bedingungssatz mit „wenn"
- **Zweck:** Das ist der ehrlichste Abschnitt der Seite. Er darf nicht leer sein.
- **Invariante I-12:** Abschnitt vorhanden und ≥ 2 Punkte
- **Prüfung:** I-12

### KO-08 · Fehlerbilder

- 3–5 Zeilen: `mode` → `sign`
- **Prüfung:** V-06

### KO-09 · Preise ★

- **Eingabe:** `priceRange {minEur, maxEur, asOf}`, `affiliate[]`
- **Invariante I-13:** `asOf` ≤ 90 Tage alt, `minEur < maxEur`, beide ganzzahlig
- **Invariante I-14:** `AffiliateDisclosure` steht **vor** dem ersten Partnerlink (DOM-Reihenfolge)
- **Invariante I-15:** jede `affiliate[].url` beginnt mit `https://` und der Partner steht in der Allowlist
- **Prüfung:** I-13, I-14, I-15, V-19

### KO-10 … KO-17

Grenzen, Quellen, Verweise, Schema, Sammelprüfung.

---

# TEIL 17 — PRODUKTIONSPROTOKOLL ANLAGENSEITE

### AN-01 · Profil validieren

Typ `ScenarioProfile`

### AN-02 · Titel / AN-03 · H1

`{Vorhaben}: Was es wirklich verbraucht und ob deine Anlage reicht`

### AN-04 · Kurzantwort

- **Eingabe:** Summe der `loads`, `preset.dailyWh`, benötigte Kapazität
- **Muster:** „{Vorhaben} braucht {dailyWh} Wh am Tag. Mit {X} Ah Nutzkapazität {geht es / geht es nicht ohne {Y}}."
- **Invariante I-16:** Ja/Nein-Aussage muss aus dem Vergleich `preset.dailyWh × days ≤ Kapazität × Entladetiefe` folgen, nicht gesetzt sein
- **Prüfung:** V-01, I-16

### AN-05 · Verbrauchstabelle ★

- **Eingabe:** `loads[]`
- **Regel:** Gerät · Leistung · Stunden/Tag · Wh/Tag, letzte Zeile Summe

### AN-06 · Konsistenz der Verbrauchswerte ★★

- **Invariante I-17:** `Σ (watt × hoursPerDay)` muss `preset.dailyWh` mit **± 5 %** entsprechen
- **Begründung:** Die Tabelle ist die sichtbare Begründung der Rechnung. Weichen beide Zahlen ab, widerspricht sich die Seite selbst — der häufigste und schädlichste Fehler solcher Seiten.
- **Prüfung:** Build bricht bei Abweichung

### AN-07 · Die Rechnung

- `lib/electrical.ts`, 4 Zeilen: Tagesbedarf · benötigte Kapazität · Solarleistung · Autarkie-Tage
- **Prüfung:** V-14

### AN-08 · Drei Wege

- **Eingabe:** `costRange`
- **Regel:** Genau 3 Zeilen, jede mit Aufwand, Kosten, „passt wenn"
- **Invariante I-18:** Gesamtkosten der Zeilen müssen in `costRange` liegen (± 10 %)
- **Prüfung:** I-18

### AN-09 … AN-16

Grenzen, Quellen, Verweise, Schema, Sammelprüfung.

---

# TEIL 18 — DIE 18 INVARIANTEN

**Eine Invariante ist eine Regel, die nicht durch gutes Zureden, sondern nur durch Code gebrochen werden kann.**

| ID   | Typ        | Regel                                                 | Verhalten    |
| ---- | ---------- | ----------------------------------------------------- | ------------ |
| I-01 | Fahrzeug   | Empfehlung in Kurzantwort = `dcDcRequired`            | Build bricht |
| I-02 | Fahrzeug   | `causeClass: lichtmaschine` nur bei `smartAlternator` | Build bricht |
| I-03 | Fahrzeug   | Kosten stammen aus Komponentenprofilen (± 5 %)        | Build bricht |
| I-04 | Fahrzeug   | `relayPossible: false` ⇒ 2 Wege + Begründung          | Build bricht |
| I-05 | Symptom    | `severity: sicherheit` ⇒ ≥ 3 Stopp-Punkte             | Build bricht |
| I-06 | Symptom    | Kurzantwort nennt `causes[0]`                         | Build bricht |
| I-07 | Symptom    | Werkzeug-Rang monoton steigend                        | Build bricht |
| I-08 | Symptom    | jede Messung mit Einheit/Operator                     | Build bricht |
| I-09 | Symptom    | jede Abhilfe im Imperativ                             | Build bricht |
| I-10 | Komponente | Ergebnis aus `lib/`, nicht geschätzt                  | Build bricht |
| I-11 | Komponente | Formel nennt Funktion aus Whitelist                   | Build bricht |
| I-12 | Komponente | „Wann nicht nötig" ≥ 2 Punkte                         | Build bricht |
| I-13 | Komponente | Preis-Stand ≤ 90 Tage, `min < max`                    | Build bricht |
| I-14 | Komponente | Offenlegung vor erstem Partnerlink                    | Build bricht |
| I-15 | Komponente | Partner in Allowlist, `https`                         | Build bricht |
| I-16 | Anlage     | Ja/Nein folgt aus der Rechnung                        | Build bricht |
| I-17 | Anlage     | `Σ loads` = `preset.dailyWh` ± 5 %                    | Build bricht |
| I-18 | Anlage     | Wege-Kosten in `costRange` ± 10 %                     | Build bricht |

**Zu jeder Invariante gehört ein Negativ-Fixture** in `content/gate/fixtures/invalid/`, das genau diese Invariante verletzt und genau diese Fehlermeldung erzeugt.

---

# TEIL 19 — FEHLERFÄLLE

Was passiert, wenn etwas fehlt. **Kein Fall darf stillschweigend zu einer unvollständigen Seite führen.**

| Fall                      | Stufe | Verhalten                                 | Begründung                                        |
| ------------------------- | ----- | ----------------------------------------- | ------------------------------------------------- |
| Feld fehlt                | 2     | Build bricht, Feldpfad in Meldung         | Ein leeres Feld wird sonst zu einer Lücke im Text |
| Zahl ohne Quelle          | 2     | Build bricht                              | Kernversprechen der Seite                         |
| Quelle nicht im Register  | 2     | Build bricht                              | Toter Verweis im Quellenblock                     |
| `lastVerified` > 180 Tage | 6     | Seite raus aus Sitemap, bleibt erreichbar | Nutzen bleibt, Indexierung nicht                  |
| Invariante verletzt       | 3     | Build bricht                              | Widersprüchliche Seite ist schlimmer als keine    |
| Wortzahl zu niedrig       | 5     | Build bricht                              | Dünne Seite schwächt die Domain                   |
| Satz > 25 Wörter          | 5     | Build bricht                              | Lesbarkeit ist Teil der Spezifikation             |
| Duplikat > 0,30           | 5     | Build bricht                              | Zwei halbe Seiten statt einer ganzen              |
| axe-Verstoß               | 5     | Build bricht                              | Barrierefreiheit ist keine Option                 |
| Budget überschritten      | 5     | Build bricht                              | Langsame Seite verliert gegen schnelle            |

**Ausnahme, ausdrücklich:** Es gibt **keinen** Fall, in dem eine Seite mit Warnung ausgeliefert wird. Wer eine Warnung will, will in Wahrheit eine Ausnahme — und die ist der Anfang vom Ende der Prüfung.

---

# TEIL 20 — REIHENFOLGE UND ZUORDNUNG

## 20.1 Abhängigkeiten

```
P0  Guards ──► Invarianten I-01..I-18 ──► Prüfungen V-01..V-22
                    │
P1  Templates ◄─────┘
     │
P2  Fahrzeuge (FZ-01..FZ-15) ──► Komponentenpreise nötig (I-03)
     │
P3  Symptome (SY-01..SY-16) ──► Verweise auf Fahrzeuge
     │
P4  Komponenten (KO-01..KO-17) ──► liefert Preise für P2 (Rückkopplung!)
     │
P5  Anlagen (AN-01..AN-16) ──► nutzt Rechner aus P0
```

**Logische Konsequenz:** Die Komponentenseite liefert die Preise, die die Fahrzeugseite braucht. Deshalb kann P2 nicht vollständig abgeschlossen werden, bevor P4 die Preisstände hat. **Reihenfolge in der Praxis:** Komponenten zuerst anlegen (nur `priceRange`), dann Fahrzeuge, dann die Komponenten-Texte.

Das ist eine Korrektur gegenüber der Tagesplanung in Teil 12 des Implementierungsplans — sie wird dort nachgezogen.

## 20.2 Zuordnung zu Arbeitstagen

| Tag | Schritte                                                         | Ergebnis                   |
| --- | ---------------------------------------------------------------- | -------------------------- |
| 1   | V-01…V-22 als Code, I-01…I-18 als Guard-Regeln, Negativ-Fixtures | Gate steht                 |
| 2   | FZ-01…FZ-06 an 3 Profilen                                        | Kurzantwort-Logik bewiesen |
| 3   | Komponenten-`priceRange` für 10 Bauteile                         | Preise für I-03 vorhanden  |
| 4   | FZ-07…FZ-15, 12 Fahrzeuge                                        | erste Welle                |
| 5   | 20 weitere Fahrzeuge                                             | 32 komplett                |
| 6   | SY-01…SY-08 an 20 Symptomen                                      | Muster steht               |
| 7   | 40 weitere Symptome                                              | 60 komplett                |
| 8   | KO-01…KO-09 an 20 Komponenten                                    | Affiliate + Preise         |
| 9   | 20 weitere Komponenten                                           | 40 komplett                |
| 10  | AN-01…AN-08 an 28 Anlagen                                        | 172 Seiten                 |

## 20.3 Die eine Regel über allem

**Wenn eine Seite nicht beweisen kann, dass sie stimmt, wird sie nicht ausgeliefert.** Lieber 100 belegte Seiten als 217 behauptete.

---

# TEIL 21 — WAS DIESE SPEZIFIKATION NOCH NICHT REGELT

Offen, bewusst, mit Grund:

| Offen                                                       | Warum noch offen                             | Wann entschieden           |
| ----------------------------------------------------------- | -------------------------------------------- | -------------------------- |
| Genaue Wortlaut-Templates für Komponenten (KO-05 bis KO-08) | hängen vom jeweiligen Bauteil ab             | nach den ersten 5 Profilen |
| Anlagentypen mit 230-V-Anteil                               | sicherheitskritisch, braucht eigene Freigabe | nach P5                    |
| Übersetzung                                                 | kein Ziel vor Monat 6                        | Monat 6                    |
| Bilder pro Seite                                            | Budget und Rechte ungeklärt                  | nach P2                    |
| Verhalten bei Saisonware (Gasprüfung)                       | Datenlage dünn                               | nach 3 Monaten Messung     |

---

# TEIL 22 — KONFIGURATIONSVARIANTEN

**Der Befund, der diesen Teil ausgelöst hat:** Ein Modell ist keine Konfiguration. Ein T6 kann je nach Ausstattung eine 140-A- oder 180-A-Lichtmaschine haben, mit oder ohne intelligente Regelung, mit oder ohne Zweitbatterie ab Werk. Das sind keine Feinheiten — das sind unterschiedliche Empfehlungen.

## 22.1 Warum eine einzelne Messung nichts beweist

Eine Messung an _einem_ Fahrzeug ist eine Aussage über _alle_ Fahrzeuge, solange sie nicht eingeschränkt wird. Sobald sie eingeschränkt wird („gilt nur für T6 mit 180-A-LiMa, Bj. 2016–2019, ohne Zweitbatterie"), ist sie für die meisten Leser nicht mehr relevant.

**Daraus folgt:** Eigene Messwerte sind kein Burggraben, sondern ein Haftungsrisiko — eine falsche Spannung auf einer Seite, die Vertrauen aufbauen soll, richtet mehr Schaden an als zehn fehlende Seiten. Deshalb wurde der Messdatenblatt-Ansatz **verworfen** (siehe `PRUEFUNG-WACHSTUMSPLAN-MESSDATEN.md`, Nachtrag).

## 22.2 Was stattdessen der Burggraben ist: die vollständige Matrix

Die Konkurrenz schreibt **eine** generische Seite pro Modell. Du schreibst **alle Varianten** — mit dem Merkmal, an dem der Leser seine eigene erkennt.

| Variante    | erkennbar an                             | Lichtmaschine                | Ladebooster nötig? | Empfehlung           |
| ----------- | ---------------------------------------- | ---------------------------- | ------------------ | -------------------- |
| Basis       | kein Start-Stopp, keine Rekuperation     | 140 A, fest                  | nein               | Trennrelais genügt   |
| Bluemotion  | Start-Stopp im Display                   | 180 A, geregelt              | **ja**             | 30 A Booster         |
| Werksausbau | Zweitbatterie ab Werk unter Sitzbank     | 180 A, geregelt + Trenndiode | **ja**             | 50 A Booster         |
| Reimport    | abweichende Ausstattung, kein Datenblatt | prüfen                       | unklar             | Messung beim Händler |

**Das ist der Unterschied:** Nicht „der T6 hat 140 A", sondern _„so erkennst du, welchen T6 du hast, und das bedeutet er"_.

### Invariante (Vorschlag, noch nicht im Code)

> **Jede Variante braucht ein Erkennungsmerkmal.** Eine Zeile ohne „erkennbar an" ist für den Leser wertlos — sie sagt ihm nicht, ob sie auf ihn zutrifft. Fehlt das Merkmal, bricht der Build.

Das ist maschinell prüfbar und in einem Tag umgesetzt, wenn die Matrix-Entscheidung fällt.

## 22.3 Titelregel für Symptomseiten

Jede Symptom-Query ist mehrdeutig (Haushalt, Kfz, Elektronik). Deshalb gilt:

> **Titel und H1 jeder Symptomseite enthalten ein Kontextwort aus `{Wohnmobil, Camper, Reisemobil}`.**

Beispiel: nicht „Sicherung fliegt raus", sondern **„Sicherung fliegt raus im Wohnmobil: Ursachen eingrenzen"**.

## 22.4 Was mit dem Messdatenblatt passiert ist

Der Typ `MeasurementProfile` und die Invarianten I-19 bis I-24 wurden gebaut, getestet und **wieder entfernt**. Ein Profiltyp für eine verworfene Idee ist toter Code — und toter Code in einem Gate-System ist schlimmer als keiner, weil er später als „das war mal geplant" gelesen wird.

**Was bleibt:** die Erkenntnis, dass Variantenvielfalt das eigentliche Problem dieser Nische ist — nicht fehlende Messwerte.
