# SEO-Roadmap: Was mit der vorhandenen Maschine jetzt zu tun ist

**Stand: 10.12.2026 | Grundlage: eigener Bestand (`lib/seo/`, `docs/seo/`) + AI-Overview-Daten 2026**

> **Der Befund:** Die SEO-Infrastruktur ist fertig — 28 indexierbare Seiten, 34/39 Intentionen abgedeckt, 0 Waisenseiten, Ø 14,9 interne Verweise, JSON-LD geprüft, Sitemap + IndexNow automatisiert. **Es fehlt nicht SEO. Es fehlt Geld pro Besucher und ein zweiter Cluster.**

---

## 1) Die Regel, die 2026 über Erfolg entscheidet

| Query-Typ                                         | AI-Overview-Anteil                                                   | CTR-Effekt                                                               | Für dich       |
| ------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------ | -------------- |
| Informational („was ist…")                        | 84–99 % [1](https://www.yotpo.com/blog/tools-find-new-keywords/)     | **−61 %** [2](https://pristren.com/blog/keyword-research-ai-tools-2026/) | ❌ nicht bauen |
| Commercial („bester…", Vergleich)                 | 18,6 % [1](https://www.yotpo.com/blog/tools-find-new-keywords/)      | stabil, braucht „human verification"                                     | ✅ bauen       |
| Transactional („kaufen", „anmelden", „berechnen") | **~4–12 %** [1](https://www.yotpo.com/blog/tools-find-new-keywords/) | **stabil**                                                               | ✅✅ Kern      |

**Konsequenz:** Jede neue Seite braucht ein **Werkzeug, eine Tabelle mit eigenen Daten oder eine Entscheidung** — keine Definition. Deine Rechner-Seiten sind genau deshalb richtig gebaut.

---

## 2) Wo du stehst (gemessen, nicht geschätzt)

| Kennzahl               | Ist                                                                                 |
| ---------------------- | ----------------------------------------------------------------------------------- |
| Indexierbare Seiten    | 28                                                                                  |
| Abgedeckte Intentionen | 34 von 39                                                                           |
| Offene Lücke           | 1 („elektrik vw t6 ausbau")                                                         |
| Teilweise abgedeckt    | 4 (Standheizung, Solarpanels aufs Dach, Ausbauguide Elektrik, Sinus-Wechselrichter) |
| Waisenseiten           | 0                                                                                   |
| Dünne Seiten           | 0                                                                                   |
| Automatisierung        | Sitemap, Robots, JSON-LD, Export-Audit, IndexNow                                    |

**Das heißt:** Stufe 1 und 2 kosten dich Tage, nicht Monate. Der Hebel liegt woanders.

---

## 3) Vier Stufen (nach Wirkung sortiert, nicht nach Reihenfolge im Lehrbuch)

### Stufe 1 — Geld auf die bestehenden Seiten (Woche 1–2)

**Kein neues SEO. Nur Monetarisierung von 28 Seiten, die schon ranken.**

| Einbau                                                                 | Wo                                  | Ertrag                 |
| ---------------------------------------------------------------------- | ----------------------------------- | ---------------------- |
| Amazon-PartnerNet-Blöcke (Batterie, Ladebooster, Solar, Sicherungen)   | `/camper-elektrik/*` Cluster        | 30–80 €/1.000 Besucher |
| 19 € PDF „Anlagendokumentation" (aus `lib/vde-standards.ts` generiert) | `/rechner/*` + `/planer/`           | ~95 €/1.000            |
| Stromtarif-Affiliate (Autarkie-Kontext)                                | `/camper-elektrik/solar/`, `/mppt/` | 20–40 €/1.000          |
| Affiliate-Kennzeichnung + `rel="sponsored"`                            | alle                                | Pflicht (§5a UWG)      |

**Warum zuerst:** Ohne das ist jeder zusätzliche Besucher unbezahlt. Reichweite ohne Monetarisierung ist Hobby.

### Stufe 2 — Lücken schließen (Woche 3–6)

Die 5 offenen/teilweisen Intents sind im System schon markiert (`lib/seo/opportunities.ts`):

- neu: `/camper-elektrik/vw-t6/` (Fahrzeug-spezifisch — hohe Kaufabsicht)
- erweitern: Standheizung, Dachbelegung, Ausbauguide, Sinus-Wechselrichter

**Aufwand:** je 1 Tag. **Wirkung:** 39/39 Intentionen, sauberer Cluster.

### Stufe 3 — Zweiter Cluster „Elektro zuhause" (Monat 2–4)

**Hier liegt das Geld.** Wallbox/Elektro-Intent ist transaktional, lokal fragmentiert (keine Portal-Dominanz, nur Elektrobetriebe mit SEO) und hat 70–120 € Lead-Wert bzw. hohe Affiliate-Sätze.

| Seite                                | Query                           | Intent        | AIO-Risiko       | Monetarisierung        |
| ------------------------------------ | ------------------------------- | ------------- | ---------------- | ---------------------- |
| `/wallbox/` (Pillar)                 | wallbox installieren kosten     | transactional | niedrig          | Lead/Affiliate         |
| `/wallbox/zaehlerschrank/`           | zähler zu klein für wallbox     | transactional | **sehr niedrig** | Lead 100 €             |
| `/wallbox/14a-enwg/`                 | wallbox §14a anmelden           | transactional | niedrig          | Affiliate (Stromtarif) |
| `/wallbox/11kw-oder-22kw/`           | 11 kw oder 22 kw wallbox        | commercial    | niedrig          | Lead                   |
| `/wallbox/kosten-rechner/`           | wallbox kosten rechner          | transactional | **sehr niedrig** | Lead                   |
| `/wallbox/foerderung/`               | wallbox förderung 2026          | commercial    | mittel           | Affiliate              |
| `/wallbox/wohnung-mehrfamilienhaus/` | wallbox mehrfamilienhaus weg    | commercial    | niedrig          | Lead 150–400 €         |
| `/wallbox/pv-ueberschuss/`           | wallbox mit pv überschuss laden | commercial    | niedrig          | Lead + PV-Affiliate    |

**Das Muster ist identisch zu deinem Camper-Cluster:** Pillar + Cluster + Rechner + Prüfungen. Nur die Datenquelle ist eine andere (`lib/vde-standards.ts` deckt Teile ab; TAB/§14a brauchen eine eigene, quellenbelegte Datendatei).

⚠️ **Guardrail:** Keine erfundenen Normen. §14a-Module, 12-kVA-Grenze, 4,2-kW-Schwelle nur mit Quellenangabe und Stand-Datum — dieselbe Regel wie bei VDE heute.

### Stufe 4 — Skalierung (Monat 4–12)

- Weitere Cluster auf derselben Maschine: Balkonkraftwerk, Speicher, Heizlast
- Fahrzeug-spezifische Seiten (T6, Sprinter, Ducato) — höchste Kaufabsicht, geringster Wettbewerb
- Linkaufbau über die Rechner (Foren, Reddit r/Camper, YouTube-Demo)

---

## 4) Realistische Zeitachse (keine Fantasiezahlen)

| Monat | Seiten                         | Erwartung                              |
| ----- | ------------------------------ | -------------------------------------- |
| 1     | 28 (bestand) + Monetarisierung | erste Affiliate-Klicks, 0–150 €        |
| 2–3   | +5 Lücken                      | 300–800 Besucher/Tag möglich, 50–200 € |
| 4–6   | +8 Wallbox-Seiten              | 150–400 €                              |
| 7–12  | +15 Seiten, 3 Cluster          | 400–1.200 €                            |

**Ehrlich:** SEO braucht 6–12 Monate bis es trägt. Die 28 Seiten von heute sind der Vorsprung — nicht die Zukunft.

---

## 5) Was du NICHT tun solltest

| Anti-Muster                                   | Warum                                                                |
| --------------------------------------------- | -------------------------------------------------------------------- |
| Neue Definitionsartikel („Was ist ein MPPT?") | AIO frisst 84–99 % dieser Queries                                    |
| Neue Domain für ein zweites Thema             | Autorität ist der teuerste Teil; nutze die bestehende                |
| 50 Seiten in einem Monat                      | Dünne Seiten, Qualitätsprüfung schlägt zu (deine eigene `checks.ts`) |
| Ohne Monetarisierung weiterbauen              | Jeder Besucher bleibt unbezahlt                                      |
| Affiliate ohne Kennzeichnung                  | Abmahnrisiko (§5a UWG)                                               |

---

## 6) Der nächste konkrete Schritt

**Stufe 1, heute:** Drei Amazon-Produktblöcke in den `camper-elektrik`-Cluster + ein 19-€-Checkout für die Anlagendokumentation. Zwei Tage Arbeit, kein neues SEO, sofort messbar.

**Danach Stufe 3:** Der Wallbox-Cluster ist der einzige Ort, an dem dein VDE-Kern einen Burggraben bildet — und wo die Intents transaktional (also AI-Overview-sicher) sind.
