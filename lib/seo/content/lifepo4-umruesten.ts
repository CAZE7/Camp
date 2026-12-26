/**
 * lib/seo/content/lifepo4-umruesten.ts — Cluster-Seite `/camper-elektrik/lifepo4-umruesten/`.
 *
 * Praxis-Leitfaden für den Umstieg von AGM auf LiFePO4, BMS-Abschaltungen
 * (OVP, UVP, Zelldrift, Messschwellen) und die korrekte Einbindung eines
 * SmartShunts. Genaue BMS-Schwellen, Balancerströme und Ladeprofile sind
 * Herstellerangaben und kein Bestandteil des 12V-Planer-Rechenmodells.
 */

import type { SeoPageContent } from '../types';

export const LIFEPO4_UMRUESTEN_CONTENT: SeoPageContent = {
  path: '/camper-elektrik/lifepo4-umruesten/',
  slug: 'lifepo4-umruesten',
  topicId: 'lifepo4-umruesten',
  kind: 'cluster',
  title: 'LiFePO4 umrüsten im Camper: BMS, Ladebooster & SmartShunt',
  absoluteTitle: true,
  description:
    'AGM auf LiFePO4 umrüsten: Checkliste für EBL, Ladebooster und Sicherung, BMS-Abschaltung (OVP/UVP) verstehen und SmartShunt richtig anklemmen.',
  h1: 'Auf LiFePO4 umrüsten: Checkliste, BMS und SmartShunt',
  lead: 'Ein 1:1-Tausch von AGM auf LiFePO4 funktioniert selten ohne Nachprüfung: Ladekennlinien, Lichtmaschinenstrom, Hauptsicherung und Ladezustandsanzeige verhalten sich anders als bei Blei. Diese Seite führt durch die Umrüst-Checkliste, erklärt typische BMS-Abschaltungen (OVP, UVP, Zelldrift) und zeigt, wie ein SmartShunt auf der Minusseite richtig eingebunden wird.',
  priority: 'P1',
  changeFrequency: 'monthly',
  sitemapPriority: 0.8,
  contentRevision: '2026-12',
  sections: [
    {
      id: 'checkliste-umruestung',
      heading: 'Checkliste: AGM auf LiFePO4 umrüsten',
      body: [
        'Wer eine bestehende Blei- oder AGM-Aufbaubatterie gegen Lithium-Eisenphosphat tauscht, sollte vor dem Anklemmen fünf Punkte der Reihe nach prüfen. Die häufigsten Störungen nach einem „Drop-in“-Tausch entstehen nicht an der neuen Batterie selbst, sondern durch unveränderte Ladetechnik und Absicherung aus dem alten Blei-Aufbau.',
      ],
      list: {
        ordered: true,
        items: [
          'Landstrom-Ladegerät und Elektroblock (EBL) prüfen: Das Ladegerät muss eine LiFePO4-Kennlinie oder zumindest eine geeignete Gel-/CC-CV-Kennlinie ohne Desulfatierungs- und ohne Ausgleichsladung (Equalize) bieten. Hohe Pulsspannungen oder dauerhaft zu hohe Erhaltungsladespannung treiben das BMS in die Überspannungsabschaltung (OVP). Die zulässige Ladeschlussspannung steht im Datenblatt der Batterie; fahrzeugspezifische EBL-Belegungen sind je Modell direkt in der Herstelleranleitung zu prüfen.',
          'Ladung über die Lichtmaschine mit DC-DC-Ladebooster begrenzen: Ein einfaches Trennrelais schaltet Starter- und Aufbaubatterie hart zusammen. Durch den niedrigen Innenwiderstand zieht LiFePO4 sehr hohe Ladeströme, was Lichtmaschine, EBL-Kontakte und Leitungen überlasten kann — und bei modernen Euro-6-Lichtmaschinen fehlt ohnehin eine stabile Ladespannung. Ein passend bemessener [Ladebooster](/camper-elektrik/ladebooster/) begrenzt den Strom definiert und liefert die passende Kennlinie.',
          'Hauptsicherung am Batteriepol auf Abschaltvermögen prüfen: LiFePO4 liefert im Kurzschlussfall deutlich höhere Ströme als eine gleich große AGM-Batterie. Einfache Flachsicherungen reichen am Batteriepol regelmäßig nicht aus — nötig sind Bauformen mit hohem Abschaltvermögen wie MRBF oder Class T unmittelbar am Pluspol (höchstens 0,2 m als planerinterne Planungsvorgabe; ISO 13297:2020 Clause 12.1 nennt 175 mm für Small Craft, die zurückgezogene ISO 10133:2000 §8.1 nannte 200 mm).',
          'Kälteschutz beim Laden sicherstellen: Unter 0 °C darf eine LiFePO4-Zelle nicht geladen werden (einige Hersteller wie Victron nennen +5 °C als untere Grenze). Prüfe im Datenblatt, ob das BMS einen zuverlässigen Tieftemperatur-Ladestopp besitzt, ob eine integrierte Zellheizung verbaut ist oder ob Laderegler und Booster über einen Temperatursensor abgeschaltet werden müssen.',
          'Keine einfache Parallelschaltung von AGM und LiFePO4: AGM (Ruhespannung etwa 12,7 V) und LiFePO4 (Ruhespannung etwa 13,2–13,3 V) dürfen nicht einfach parallel auf dieselbe Sammelschiene geklemmt werden. Die höhere Ruhespannung der Lithiumbatterie treibt dauerhaft Ausgleichsströme in die AGM, beide Chemien verlangen unterschiedliche Ladekennlinien, und die AGM altert vorzeitig oder belastet das LiFePO4-BMS unkontrolliert.',
        ],
      },
      links: [
        {
          href: '/camper-elektrik/ladebooster/',
          label: 'Ladebooster für LiFePO4 dimensionieren',
          description: 'Trennrelais vs. DC-DC, 30 A oder 50 A und passende Kabelquerschnitte.',
        },
        {
          href: '/camper-elektrik/sicherungen/',
          label: 'Sicherungen nach Abschaltvermögen wählen',
          description: 'Warum am LiFePO4-Pol MRBF oder Class T statt Flachsicherung nötig ist.',
        },
      ],
    },
    {
      id: 'bms-diagnose',
      heading: 'BMS-Abschaltungen verstehen: OVP, UVP, Zelldrift und Messschwellen',
      body: [
        'Jede fertige 12-V-LiFePO4-Batterie enthält ein Batteriemanagementsystem (BMS), das die vier in Reihe geschalteten Zellen einzeln überwacht. Schaltet die Anlage nach einer Umrüstung plötzlich nicht mehr auf Ladung oder fällt komplett aus, steckt meist kein Defekt dahinter, sondern eine Schutzabschaltung des BMS.',
        'Wichtig für die Fehlersuche: Die genauen Abschalt- und Wiedereinschaltschwellen (Spannung je Zelle und Gesamtblock, Verzögerungszeiten, Balancerstrom und Ruhestrom-Erkennung) hängen vom jeweiligen Hersteller und BMS-Typ ab. Sie sind Produktdaten aus dem Datenblatt und keine Rechengrößen des 12V-Planer-Modells.',
      ],
      table: {
        caption: 'Typische BMS-Symptome nach einer LiFePO4-Umrüstung — Ursachen und erste Prüfschritte',
        head: ['Symptom in der Praxis', 'Mögliche BMS-Ursache', 'Typischer Auslöser & Prüfschritt'],
        rows: [
          [
            'Ladung bricht plötzlich ab, Verbraucher laufen aber weiter',
            'OVP (Überspannungsabschaltung / Overvoltage Protection)',
            'Ladespannung von EBL, Landstromlader, MPPT oder Booster zu hoch (z. B. AGM-/Desulfatierungsprofil) oder eine Einzelzelle läuft voraus. Ladezweig sperrt; Ladequelle trennen, Kennlinie korrigieren und Batterie laut Datenblatt entlasten bzw. leicht belasten.',
          ],
          [
            'Anlage schaltet unter Last schlagartig komplett ab',
            'UVP (Unterspannungsabschaltung / Undervoltage Protection)',
            'Batterie tiefentladen oder Spannungseinbruch durch hohen Einschaltstrom (z. B. Wechselrichter). Entladezweig sperrt; große Lasten trennen und mit geeignetem Ladegerät bzw. nach Hersteller-Aufweckprozedur wieder laden.',
          ],
          [
            'OVP löst schon bei 13,8–14,2 V Gesamtspannung aus, Kapazität wirkt zu klein',
            'Zellspannungsdrift (Cell Drift) & Balancing',
            'Eine Zelle erreicht ihre OVP-Schwelle, bevor die anderen drei voll sind. Ursache sind fehlende Vollladungen im Balancer-Fenster oder ungleiche Zellen. Ladespannung laut Datenblatt im Balancing-Bereich halten, damit der Balancer die Zellen angleichen kann.',
          ],
          [
            'BMS-App zeigt nach Tagen noch hohen Ladezustand, Batterie ist aber leer',
            'BMS-Messschwelle (Ruhestrom-Blindheit)',
            'Viele interne BMS-Messshunts erfassen sehr kleine Ströme (oft unterhalb von etwa 0,5 bis 1 A, je nach Modell) nicht zuverlässig. Dauerhafte Kleinverbraucher wie USB-Buchsen, Router oder Bedienpanels summieren sich unbemerkt — ein externer SmartShunt löst dieses Problem.',
          ],
        ],
        note: 'Alle genannten Spannungsgrenzen, Messschwellen und Erholungsabläufe sind herstellerabhängig — verbindlich ist ausschließlich das Datenblatt der konkreten Batterie.',
      },
      callout: {
        tone: 'warning',
        text: 'Bei einem harten OVP-Abschalten der Batterie trennt das BMS den Ladepfad abrupt. Ein laufendes Ladegerät oder eine Lichtmaschine ohne geeigneten Schutz kann dabei Spannungsspitzen ins Bordnetz drücken. Ladeprofil und Verkabelung deshalb vor dem ersten Vollladen prüfen — nicht erst nach der Abschaltung.',
      },
    },
    {
      id: 'smartshunt-soc',
      heading: 'Ladezustand richtig messen: Warum Panels versagen und wie der SmartShunt verdrahtet wird',
      body: [
        'Nach dem Umstieg von AGM auf LiFePO4 berichten viele Camper vom selben Phänomen: Das serienmäßige Fahrzeug-Bedienpanel zeigt drei Tage lang stur 100 % an — und stürzt dann innerhalb kurzer Zeit auf 0 % ab. Der Grund ist die extrem flache Spannungskurve von LiFePO4.',
        'Ein spannungsgesteuertes Blei-Panel ordnet etwa 12,7 V als „voll“ ein. Eine LiFePO4-Batterie hält jedoch zwischen rund 80 % und 20 % Ladezustand eine nahezu konstante Ruhespannung von etwa 13,2 bis 13,3 V. Für das alte Panel sieht die Batterie damit fast bis zum Schluss „randvoll“ aus, bis die Spannung am Entladeende steil abknickt und das BMS per UVP abschaltet.',
        'Eine verlässliche Restkapazitätsanzeige liefert nur ein Batteriemonitor mit Messshunt (Coulomb-Zähler, z. B. SmartShunt). Er misst nicht nur die Spannung, sondern zählt kontinuierlich alle ein- und ausfließenden Amperestunden über einen präzisen Messwiderstand in der Minusleitung — inklusive kleiner Ruheströme, die ein internes BMS oft übersieht.',
      ],
      subsections: [
        {
          heading: 'SmartShunt richtig dimensionieren',
          body: [
            'Der Messshunt muss nicht nach dem durchschnittlichen Tagesverbrauch, sondern nach dem maximal möglichen Dauer- und Spitzenstrom der Anlage bemessen werden. Dazu zählt insbesondere der größte gleichzeitig laufende Entladestrom — etwa ein 12-V-Wechselrichter unter Volllast plus laufende DC-Verbraucher.',
            'In der Praxis wird der Shunt mit Reserve über dem maximalen Betriebsstrom und der Hauptsicherung gewählt (gängige Baugrößen sind etwa 300 A oder 500 A). Ein zu knapp gewählter Shunt erwärmt sich unter Hochstromlast unnötig und verfälscht Messwerte oder bildet eine thermische Schwachstelle.',
          ],
        },
        {
          heading: 'Die goldene Regel der Minus-Verkabelung',
          body: [
            'Ein SmartShunt funktioniert nur dann genau, wenn ausnahmslos jeder Strom, der in die Batterie hinein- oder aus ihr herausfließt, durch den Shunt läuft. Deshalb gilt eine strikte Trennung der beiden Anschlüsse:',
            'Auf der Batterieseite des Shunts („Battery Minus“) hängt ausschließlich der Minuspol der Aufbaubatterie (bei einer Parallelbank die gebündelte Minus-Sammelleitung der Bank) — sonst nichts. Alle Verbraucher, Ladegeräte, MPPT-Solarregler, Ladebooster, Wechselrichter und eine eventuelle Verbindung zur Fahrzeugmasse gehören auf die Lastseite („Load / System Minus“), idealerweise sauber gesammelt über eine Minus-Sammelschiene.',
            'Klemmst du auch nur ein Ladegerät, einen Booster oder einen Massepunkt direkt an den Batterie-Minuspol vorbei am Shunt, „sieht“ der Batteriemonitor diesen Strom nicht mehr — der angezeigte Ladezustand (SOC) läuft dann unweigerlich davon.',
          ],
        },
        {
          heading: 'So ist der SmartShunt in den Vorlagen des 12V-Planers verdrahtet',
          body: [
            'Genau dieses Prinzip nutzen die LiFePO4-Vorlagen im 12V-Planer (etwa „Autarker Kastenwagen“ sowie die 24-V- und 48-V-Autark-Vorlagen): Vom Minuspol der Aufbaubatterie führt eine kurze, voll belastbare Hauptleitung (0,2 m, 70 mm² in der Kastenwagen-Vorlage) direkt auf den Smart Shunt, und erst von dessen Ausgang geht es weiter auf die Minus-Sammelschiene. Alle Verbraucher, Laderegler, Booster und Wechselrichter treffen sich erst dort — so erfasst der Shunt 100 % des Lade- und Entladestroms.',
          ],
        },
      ],
      links: [
        {
          href: '/planer/?template=kastenwagen',
          label: 'Kastenwagen-Vorlage mit Smart Shunt im 12V-Planer öffnen',
          description:
            '100 Ah LiFePO4, Smart Shunt vor der Minus-Sammelschiene, Class-T-Hauptsicherung und 30-A-Booster.',
        },
      ],
    },
    {
      id: 'naechster-schritt',
      heading: 'Nächster Schritt',
      body: [
        'Wenn du neben dem Umbau auch die benötigte Batteriegröße neu prüfen oder deinen Schaltplan mit Smart Shunt, Ladebooster und Hauptsicherung komplett durchrechnen willst, helfen diese Seiten weiter:',
      ],
      links: [
        {
          href: '/camper-elektrik/lifepo4/',
          label: 'LiFePO4 im Camper dimensionieren',
          description: '90 % Entladetiefe, Peukert-Faktor, Entladeschlussspannung und Kurzschlussstrom.',
        },
        {
          href: '/camper-elektrik/sicherungen/',
          label: 'Sicherungen im Camper richtig wählen',
          description: 'Abschaltvermögen, Bauformen (MRBF, Class T) und die Kette I_B ≤ I_n ≤ I_z.',
        },
        {
          href: '/camper-elektrik/ladebooster/',
          label: 'Ladebooster auslegen',
          description: 'DC-DC-Strombegrenzung, Kabelquerschnitte und Absicherung zur Starterbatterie.',
        },
        {
          href: '/planer/',
          label: '12V-Planer öffnen',
          description: 'Eigenen Schaltplan mit LiFePO4, Smart Shunt und Sicherungen prüfen.',
        },
      ],
    },
  ],
  faq: [
    {
      question: 'Kann ich meine AGM-Batterie einfach 1:1 gegen eine LiFePO4-Batterie tauschen?',
      answer:
        'Nur dann, wenn Landstrom-Ladegerät bzw. EBL eine geeignete Ladekennlinie ohne Desulfatierung liefern, der Ladestrom von der Lichtmaschine über einen Ladebooster begrenzt wird, die Hauptsicherung am Batteriepol das höhere Kurzschluss-Abschaltvermögen abdeckt (z. B. MRBF oder Class T) und ein Kälteschutz unter 0 °C vorhanden ist. Ohne diese Prüfung drohen BMS-Abschaltungen oder überlastete Komponenten.',
    },
    {
      question: 'Warum schaltet das BMS wegen Überspannung (OVP) ab und wie erholt sich die Batterie?',
      answer:
        'OVP löst aus, wenn die Ladespannung zu hoch ist (etwa durch ein altes AGM- oder Desulfatierungsprogramm) oder eine einzelne Zelle durch Zelldrift ihre obere Spannungsgrenze erreicht. Das BMS sperrt dann den Ladezweig. Trenne die Ladequelle, korrigiere die Ladekennlinie auf das Datenblatt der Batterie und entlaste die Batterie kurz (je nach Hersteller über einen kleinen Verbraucher oder Wartezeit), bis das BMS den Ladezweig wieder freigibt.',
    },
    {
      question: 'Warum zeigt mein Camper-Bedienpanel bei LiFePO4 tagelang 100 % an und fällt dann auf 0 %?',
      answer:
        'Serienmäßige Bedienpanels schätzen den Ladezustand über die Batteriespannung auf Basis von Blei-Kennlinien. Weil LiFePO4 über fast den gesamten nutzbaren Bereich eine sehr flache Spannung um 13,2 bis 13,3 V hält, meldet das Panel dauerhaft „voll“, bis die Spannung am Entladeende plötzlich abfällt. Eine zuverlässige Anzeige liefert erst ein Batteriemonitor mit Messshunt (Coulomb-Zähler).',
    },
    {
      question: 'Wie wird ein SmartShunt richtig angeschlossen und wie groß muss er sein?',
      answer:
        'Der SmartShunt kommt direkt in die Minusleitung der Aufbaubatterie: An seinen Batterieanschluss gehört ausschließlich der Batterie-Minuspol. Alle Verbraucher, Ladegeräte, Solarregler, Ladebooster, Wechselrichter und eine eventuelle Fahrzeugmasse werden hinter dem Shunt auf der Lastseite (meist über eine Minus-Sammelschiene) angeschlossen. Die Strombelastbarkeit des Shunts (z. B. 300 A oder 500 A) muss über dem maximalen Spitzen- und Dauerstrom der Anlage liegen.',
    },
  ],
  related: [
    { href: '/camper-elektrik/lifepo4/', label: 'LiFePO4 im Camper dimensionieren' },
    { href: '/camper-elektrik/sicherungen/', label: 'Sicherungen im Camper' },
    { href: '/camper-elektrik/ladebooster/', label: 'Ladebooster auslegen' },
    { href: '/camper-elektrik/fehler/', label: 'Die 15 häufigsten Elektrik-Fehler' },
    { href: '/camper-elektrik/batterie/', label: 'Camper-Batterie dimensionieren' },
    { href: '/planer/?template=kastenwagen', label: 'Vorlage mit Smart Shunt im Planer öffnen' },
  ],
  sources: [
    {
      label: 'Herstellerdatenblätter (BMS, Ladegeräte, SmartShunt)',
      detail:
        'Exakte BMS-Abschaltschwellen (OVP/UVP), Balancerströme, Ruhestrom-Messschwellen, Temperaturgrenzen und Ladeprofile stammen aus den jeweiligen Produktdatenblättern und sind nicht Teil des 12V-Planer-Rechenmodells.',
    },
    {
      label: 'Absicherung und Leitungsabstand am Batteriepol',
      detail:
        'ISO 13297:2020 Clause 12.1 (175 mm, Small Craft; Amd 1:2022); historisch ISO 10133:2000 §8.1 (200 mm, zurückgezogen); 0,2 m ist eine planerinterne Planungsvorgabe; für Caravans ist die Anwendbarkeit nicht nachgewiesen.',
      normId: 'iso-13297-2020',
    },
    {
      label: 'DIN VDE 0100-721 (230-V-Anlagen in Caravans und Motorcaravans)',
      detail:
        'Schutzanforderungen für 230-V-Landstromanschlüsse, Ladegeräte und Steckdosen hinter Wechselrichtern in Freizeitfahrzeugen (Errichtung und Prüfung durch eine Elektrofachkraft).',
      normId: 'din-vde-0100-721',
    },
    {
      label: 'Smart-Shunt-Topologie im 12V-Planer',
      detail:
        'Die LiFePO4-Vorlagen im 12V-Planer modellieren den Smart Shunt seriell zwischen Batterie-Minuspol und Minus-Sammelschiene, sodass sämtliche Lade- und Lastströme erfasst werden.',
    },
  ],
  assumptions: [
    'Die Checkliste gilt für typische 12-V-Aufbaubatterien im Camper; das Prinzip der Minus-seitigen Shunt-Einbindung gilt analog für 24-V- und 48-V-Systeme.',
    'Die genannten Spannungswerte für Ruhe- und Entladekurven dienen dem physikalischen Verständnis und ersetzen keine produktspezifische Kennlinie.',
  ],
  limits: [
    'Genaue BMS-OVP/UVP-Schwellen, Balancerströme, Messschwellen und Ladeprofile werden vom 12V-Planer nicht berechnet — hier gilt ausschließlich das Datenblatt des Herstellers.',
    'Fahrzeugspezifische EBL-Pinbelegungen, Trennrelais-Brücken oder Hersteller-Umbauanleitungen (etwa für bestimmte Elektroblock-Modelle) sind nicht Gegenstand dieser Seite.',
    'Arbeiten an der 230-V-Landstromseite des Ladegeräts oder an 230-V-Steckdosen hinter dem Wechselrichter gehören in die Hände einer Elektrofachkraft nach DIN VDE 0100-721.',
  ],
};
