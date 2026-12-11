# Prüfung: Wachstumsplan mit Messdaten — 10.12.2026

**Grundlage:** Zusammenfassung des Plans (Canvas-Link nicht abrufbar, Login-Wand) · geprüfte Messetermine · Search-Console-Basis 5 Klicks / 982 Impressionen

> **NACHTRAG 10.12.2026 — der Messdaten-Ansatz ist verworfen.**
> Ein Modell ist keine Konfiguration: Ein T6 existiert in Dutzenden Ausstattungsvarianten
> (Lichtmaschine 140/180 A, mit/ohne intelligente Regelung, mit/ohne Zweitbatterie).
> Eine Messung an einem Fahrzeug ist damit eine Aussage über alle — oder sie muss so eng
> eingeschränkt werden, dass sie niemanden mehr betrifft. Beides ist schlechter als keine
> Messung. **Ersatz: die Konfigurationsmatrix** (`CONTENT-SPEZIFIKATION.md` Teil 22).
> Der Typ `MeasurementProfile` und I-19…I-24 wurden entfernt.
> Gültig bleiben: die Titelregel für Symptomseiten und die Zeitrechnung in §3.

---

## 0. Zugriffsproblem, offen gesagt

Der Link `cursor.com/canvas/...` liefert ohne Anmeldung eine Login-Seite. Ich habe deshalb **nicht den Plan selbst geprüft**, sondern deine Zusammenfassung davon. Wenn dort Details stehen, die hier fehlen, sind sie nicht bewertet — nicht weil sie unwichtig sind, sondern weil ich sie nicht gesehen habe.

---

## 1. Was trägt — und warum

### 1.1 Messdaten als Burggraben: richtig

Das ist der stärkste Gedanke im ganzen Plan. Begründung, die über „ist halt einzigartig" hinausgeht:

| Was KI kann                                | Was KI nicht kann                                            |
| ------------------------------------------ | ------------------------------------------------------------ |
| Erklären, wie ein Ladebooster funktioniert | Den Spannungsverlauf einer T6-Lichtmaschine bei 90 °C messen |
| Eine Tabelle plausibel füllen              | Belegen, dass bei 12,4 V kein Ladestrom mehr fließt          |
| Einen Schaltplan beschreiben               | Zeigen, wo D+ tatsächlich liegt                              |

**Und der eigentliche Punkt:** Messdaten sind der **Link-Magnet**, der bisher fehlt. Bei 982 Impressionen und 5 Klicks ist das Problem nicht die Textqualität, sondern fehlende Autorität. Ein Spannungsverlauf, den niemand sonst hat, wird in Foren verlinkt, in Videos gezeigt, von Werkstätten zitiert — **das** bewegt Position 78 nach 25. Nicht die 218. Textseite.

### 1.2 „Wohnmobil" im Titel bei Symptom-Queries: richtig — und verallgemeinerbar

Deine Beobachtung zu „Sicherung fliegt raus" (Haushalt dominiert) gilt für **fast alle** Symptom-Queries:

| Query                   | konkurrierende Bedeutung | nötiges Kontextwort     |
| ----------------------- | ------------------------ | ----------------------- |
| „Sicherung fliegt raus" | Haushalt                 | Wohnmobil / Camper      |
| „Batterie lädt nicht"   | Auto, Handy, E-Bike      | Wohnmobil               |
| „Spannung bricht ein"   | Elektronik allgemein     | 12-V-Anlage, Camper     |
| „FI löst aus"           | Hausinstallation         | Landstrom, Campingplatz |
| „Licht flackert"        | Haus, Kfz                | 12 V, Aufbaubatterie    |

**Regel daraus:** Titel **und** H1 jeder Symptomseite enthalten ein Kontextwort aus `{Wohnmobil, Camper, Reisemobil}`. Das ist eine harte, prüfbare Regel — nicht Geschmack.

### 1.3 Fertige Fahrzeuge als Zielgruppe (Pössl, Knaus): richtig

Das ist das Bestandssegment. Wer ein fertiges Reisemobil kauft, rüstet später nach — und findet keine fahrzeugspezifische Elektrik-Seite, weil alle Seiten sich an Selbstausbauer richten.

### 1.4 Daten von Freunden, Werkstätten, Followern: pragmatisch richtig

Aber es erzeugt ein Problem, das im Plan fehlt: siehe §4.

---

## 2. Was nicht trägt

### 2.1 „Eine Seite ohne Messdaten bleibt für Google unsichtbar" — das ist falsch

Google hat keinen solchen Mechanismus. Es gibt keine „Messdaten-Bedingung" im Ranking. Das ist eine plausible Faustregel, die als Gesetz formuliert wurde.

**Warum das schadet:** Von den geplanten 217 Seiten können nur die **32 Fahrzeugseiten** echte Messdaten tragen. Die 60 Symptome, 40 Komponenten und 28 Anlagen nicht — dort gibt es nichts zu messen, was nicht schon gemessen wurde. Nach dieser Regel wären 185 Seiten von vornherein „unsichtbar", also nicht baubar.

**Korrekte Formulierung:**

> Messdaten erhöhen Einzigartigkeit und Verlinkbarkeit. Sie sind **keine** Ranking-Voraussetzung, aber der stärkste Hebel gegen Position 40+.

### 2.2 VCDS-, ODIS-, XENTRY-Screenshots als Kern des Burggrabens — drei Probleme

| Problem         | Erläuterung                                                                                                                                                                                                                                  |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Rechtlich**   | Screenshots proprietärer Diagnosesoftware und herstellerbezogener Datenbanken sind nicht deine Inhalte. Editoriale Nutzung ist meist tolerierbar, die Nutzungsbedingungen der Werkzeuge können es einschränken. Vor Veröffentlichung klären. |
| **Strategisch** | Ein Screenshot ist **nicht dein Burggraben**. Er zeigt fremde Daten. Wenn ein Konkurrent dasselbe Fahrzeug hat, macht er denselben Screenshot.                                                                                               |
| **Beweiswert**  | Ein Screenshot ohne Messbedingungen ist nicht zitierfähig. „So sieht es aus" ist keine Aussage, auf die jemand verlinkt.                                                                                                                     |

**Empfehlung:** Kern ist die **eigene Messung** — Multimeter/Oszilloskop, eigene Fotos, dokumentierte Bedingungen (Temperatur, Drehzahl, Last, Batterietyp). Screenshots nur ergänzend, mit Quelle, und nicht als Hauptbeweis.

### 2.3 „Höchstens 5 Seiten pro Woche, damit sie nicht als Massenware gelten" — richtige Schlussfolgerung, falscher Grund

Google bestraft nicht die **Rate**, sondern den **fehlenden Mehrwert** pro Seite. Fünf identisch aufgebaute Seiten pro Woche sind genauso Massenware wie 50.

**Trotzdem ist die Grenze richtig** — aus einem anderen Grund: 41 Seiten mit 5 Klicks, dann 20 neue in einer Woche, sieht wie ein Ausbruch aus. Die Rate ist **Risikomanagement**, nicht Ranking-Regel. Behalten, aber so begründen.

Zahlen dazu: 5/Woche × 32 Fahrzeuge = **6,4 Wochen** nur für Fahrzeuge.

---

## 3. Die Rechnung, die im Plan fehlt

Der Plan sagt: „Wie schnell die Seiten live gehen, hängt davon ab, wie leicht du an Fahrzeuge kommst." Richtig — aber nicht beziffert. Hier ist sie:

| Schritt je Fahrzeug                                  | realistisch              |
| ---------------------------------------------------- | ------------------------ |
| Fahrzeug organisieren (Termin, Anfahrt, Besitzer)    | 1–3 h + Wartezeit        |
| Messung vor Ort (kalt/warm, Leerlauf/Drehzahl, Last) | 1–2 h                    |
| Fotos: D+, Batterie, Massepunkte, Einbaulage         | 0,5–1 h                  |
| Messprotokoll + Diagramm + Prüfung                   | 1–2 h                    |
| Seite schreiben und gegen Gate prüfen                | 0,5 h                    |
| **Summe**                                            | **4–8 h + Koordination** |

**32 Fahrzeuge = 130–260 Stunden.** Bei 20–30 h/Woche sind das **6 bis 13 Wochen**, bevor die erste Welle vollständig ist — und das ist der optimistische Fall ohne Absagen.

**Der kritische Pfad ist nicht das Schreiben. Es ist der Zugang zum Fahrzeug.** Das sollte im Plan ganz oben stehen, nicht als Fußnote.

---

## 4. Was bei Fremdmessungen geregelt sein muss

Wenn Daten von Freunden, Werkstätten oder Followern kommen, braucht jede Messung:

| Feld                                                                         | Warum                                                                    |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Wer gemessen hat (Name, ggf. Werkstatt)                                      | Nachvollziehbarkeit                                                      |
| Wann                                                                         | Alter der Messung                                                        |
| Womit (Gerät, Toleranz)                                                      | „12,4 V" mit Baumarktmultimeter ist etwas anderes als mit Labormessgerät |
| Unter welchen Bedingungen (Temperatur, Drehzahl, Last, Batterietyp/-zustand) | ohne das ist der Wert wertlos                                            |
| Freigabe zur Veröffentlichung von Text **und** Fotos                         | rechtlich zwingend                                                       |
| Erlaubnis zur Namensnennung                                                  | sonst „Messung einer Werkstatt in Norddeutschland"                       |

**Ohne diese sechs Felder ist die Messung kein Beweis, sondern eine Behauptung** — und eine falsche Spannung auf einer Seite, die Vertrauen aufbauen soll, richtet mehr Schaden an als zehn fehlende Seiten.

---

## 5. Der Schritt, der im Plan fehlt: Verteilung

Ein Messdatenblatt bei Position 78 wird nicht gefunden. Es muss **verteilt** werden:

| Kanal                                                | konkreter Schritt                                                                         |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Forum `forum.camper-bauen.de`, Bereich „Schaltpläne" | Messung als Beitrag, mit Pflichtangaben (Länge, Querschnitt, Sicherung) — dort akzeptiert |
| Eigene Kanäle (laut Analyse 100k+)                   | ein Video „Spannungsverlauf T6 gemessen" mit Link auf das Datenblatt                      |
| Werkstätten, die mitgemessen haben                   | sie verlinken „ihre" Messung — das ist der natürliche Backlink                            |
| YouTuber (frelsi, Lehmann Vlogs, Outdoornomaden)     | Datenblatt als Quelle anbieten, nicht als Werbung                                         |

**Ohne diesen Schritt bleibt es beim Burggraben ohne Zugbrücke.**

---

## 6. Saison: Termine belegt, Nachfrage geschätzt

### Geprüfte Messetermine 2027

| Messe                       | Ort             | Termin                                | Quelle              |
| --------------------------- | --------------- | ------------------------------------- | ------------------- |
| CMT                         | Stuttgart       | **16.–24.01.2027** (Pressetag 15.01.) | Messe Stuttgart     |
| CFR Caravan Freizeit Reisen | Oldenburg       | 15.–17.01.2027                        | PiNCAMP             |
| Caravana                    | Leeuwarden (NL) | 27.–31.01.2027                        | PiNCAMP             |
| Abenteuer Allrad            | Bad Kissingen   | **27.–30.05.2027**                    | Messe Bad Kissingen |
| Caravan Salon               | Düsseldorf      | **27.08.–05.09.2027**                 | Messe Düsseldorf    |

**Fehlt in deiner Liste:** Abenteuer Allrad (Mai, Bad Kissingen) — für 4x4-/Offroad-Ausbau die relevanteste Messe nach dem Caravan Salon.

### Aber: Messe ≠ Suchnachfrage

Die CMT ist im Januar. Die **Suchnachfrage** nach Camper-Elektrik liegt im **Aufbau-Frühjahr (Februar bis Mai)** — dann wird gebaut, bevor die Saison startet. Messe-Termine sind PR-Anlässe, keine Content-Termine.

**Besser als Schätzung:** Du hast die Search Console. Impressionen **nach Monat** auswerten ( `sc-domain:12v-planer.de` → Leistung → Monate), drei Jahre falls vorhanden. Das ist gemessene Saisonalität statt geratener — und deckt sich möglicherweise nicht mit der Schätzung.

---

## 7. Neun Videoformate sind acht zu viel

Bei 100k Followern gilt: **drei Formate, zwanzig Mal**, nicht neun einmal.

| Format                            | Länge   | Einstiegssatz                                                                                | Zweck                |
| --------------------------------- | ------- | -------------------------------------------------------------------------------------------- | -------------------- |
| **Messung am Fahrzeug**           | 3–5 min | „Ich messe, was die Lichtmaschine im T6 wirklich liefert — bei kaltem und bei warmem Motor." | Datenblatt verlinken |
| **Fehlerdiagnose in 60 Sekunden** | 60 s    | „Sicherung fliegt raus? Drei Messungen, und du weißt, wo."                                   | Symptomseiten        |
| **Planer-Bildschirm**             | 60–90 s | „Das ist mein Kabelquerschnitt — hier steht, warum."                                         | Tool-Nutzung         |

Alles andere (Unboxing, Vergleiche, Reaktionen) ist bereits von anderen besetzt und bringt keine Links auf die Seite.

---

## 8. Datenmodell: Messdatenblatt als fünfter Profiltyp

Damit die Messung nicht in Prosa verschwindet, sondern prüfbar wird — als Erweiterung zu `content/schema/types.ts`:

```ts
export type MeasurementPoint = {
  /** Bedingung, unter der gemessen wurde. Ohne sie ist der Wert wertlos. */
  condition: { engine: 'aus' | 'leerlauf' | 'drehzahl'; rpm?: number; loadW?: number; tempC: number };
  voltageV: number;
  currentA?: number;
  toleranceV: number;
};

export type MeasurementProfile = {
  kind: 'measurement';
  slug: Slug; // z. B. "vw-t6-lichtmaschine-spannungsverlauf"
  vehicleSlug: Slug; // Verweis auf das Fahrzeugprofil
  subject: 'lichtmaschine' | 'd-plus' | 'massepunkt' | 'ladebooster-eingang' | 'landstrom';
  points: readonly MeasurementPoint[]; // mindestens 3, sonst kein Verlauf
  instrument: { name: string; tolerance: string };
  performed: {
    by: string;
    date: IsoDate;
    /** eigen | fremd — bei fremd sind Freigabe und Bedingungen Pflicht */
    origin: 'eigen' | 'fremd';
    releaseForPublication: boolean;
    releaseForNaming: boolean;
  };
  photos: readonly { file: string; alt: string; shows: string }[]; // alt ist Pflicht
  finding: string; // ein Satz: was folgt daraus
  provenance: Provenance;
};
```

**Neue Invarianten dazu:**

| ID       | Regel                                                                                        |
| -------- | -------------------------------------------------------------------------------------------- |
| **I-19** | `points.length ≥ 3` — zwei Punkte sind kein Verlauf                                          |
| **I-20** | jeder Punkt hat `tempC` und `engine` — ohne Bedingung keine Messung                          |
| **I-21** | `origin: 'fremd'` ⇒ `releaseForPublication === true` **und** `releaseForNaming` dokumentiert |
| **I-22** | jedes Foto hat einen `alt`-Text, der beschreibt, **was zu sehen ist** (nicht „Bild 1")       |
| **I-23** | `finding` ist ein Satz mit Zahl und Einheit — keine Behauptung ohne Messwert                 |
| **I-24** | die Seite enthält einen Verweis auf das zugehörige Fahrzeugprofil und umgekehrt              |

---

## 9. Was ich übernehme

| Aus deinem Plan                           | Status                                                                   |
| ----------------------------------------- | ------------------------------------------------------------------------ |
| Messdatenblatt als Kern der Fahrzeugseite | **übernommen**, als eigener Profiltyp mit 6 Invarianten                  |
| „Wohnmobil" im Titel                      | **übernommen**, verallgemeinert auf alle Symptomseiten                   |
| 5 Seiten pro Woche                        | **übernommen**, mit korrigierter Begründung                              |
| Fertige Reisemobile als Zielgruppe        | **übernommen**                                                           |
| Fremdmessungen von Werkstätten/Followern  | **übernommen**, mit sechs Pflichtfeldern                                 |
| Saisonkalender mit Messeterminen          | **teilweise** — Termine belegt, Nachfrage über GSC messen statt schätzen |
| 9 Videoformate                            | **gekürzt auf 3**                                                        |
| „Seite ohne Messdaten unsichtbar"         | **verworfen** — falscher Mechanismus, würde 185 Seiten blockieren        |
| Screenshots als Kern                      | **abgeschwächt** — ergänzend, nicht als Beweis                           |

---

## 10. Die eine Entscheidung

**Bevor irgendetwas gebaut wird:** Wie viele Fahrzeuge kannst du in den nächsten **vier Wochen** tatsächlich messen?

- **≥ 3** → Wellenplan startet, Messdatenblatt wird fünfter Profiltyp, dann Seiten.
- **1–2** → eine Welle, dann Verteilung (Forum, Video), dann weitermessen.
- **0** → Messdaten sind kein Startpunkt. Dann bleibt Stufe A aus `MESSUNG-2026-12-10`: `/wohnmobilzulassung/` neu, Spannungsabfall konsolidieren, PDF-Magnete.

Diese Zahl entscheidet den Plan — nicht die Seitenzahl.
