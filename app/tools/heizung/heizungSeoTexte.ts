/**
 * app/tools/heizung/heizungSeoTexte.ts — gemeinsame Text- und FAQ-Quelle für
 * `HeizungSeoContent` und das `FAQPage`-Schema in `app/tools/heizung/layout.tsx`.
 *
 * Eine einzige Quelle stellt sicher, dass sichtbare Fragen und Antworten auf
 * `/tools/heizung/` exakt mit dem ausgelieferten JSON-LD übereinstimmen.
 */

import { HEIZLAST_CONSTANTS } from '@/lib/heizlast';
import type { FaqEntry } from '@/lib/seo/types';

export const HEIZUNG_FAQ: readonly FaqEntry[] = [
  {
    question: 'Reicht für meinen Camper eine 2-kW-Heizung oder brauche ich 4 kW?',
    answer:
      'Für gedämmte Kastenwagen bis etwa L2/L3 (19 mm Armaflex, moderate Fensterfläche) liegt die berechnete Heizlast bei −10 °C meist unter 2.000 W — hier arbeitet eine 2-kW-Heizung wie die Autoterm Air 2D sauber im Dauerbetrieb ohne häufiges Takten. Erst bei größeren L4-Fahrzeugen, geringer Dämmung, großen Glasflächen oder tiefen Wintertemperaturen über 2.200 W Bedarf ist ein 4-kW-Gerät sinnvoll.',
  },
  {
    question: 'Warum warnt der Rechner vor einer überdimensionierten Standheizung?',
    answer: `Diesel-Luftheizungen besitzen eine minimale Modulationsgrenze (z. B. 800 W bei 2-kW-Geräten, 1.000 W bis 1.500 W bei 4- bis 5-kW-Geräten). Liegt die Referenz-Heizlast bei ${HEIZLAST_CONSTANTS.REFERENZ_AUSSENTEMPERATUR_C} °C bereits unter dieser Mindestleistung, schaltet das Gerät ständig ein und aus. Häufiges Takten im Niedriglastbetrieb begünstigt Rußbildung in der Brennkammer und erhöht den Wartungsaufwand.`,
  },
  {
    question: 'Wie stark beeinflusst die Armaflex-Stärke den Wärmeverlust?',
    answer: `Im Modell wird für Armaflex eine Wärmeleitfähigkeit von λ = ${HEIZLAST_CONSTANTS.K_ARMAFLEX.toFixed(3).replace('.', ',')} W/(m·K) angesetzt. Der Sprung von ungedämmtem Blech (U = ${HEIZLAST_CONSTANTS.U_BLANK.toFixed(2).replace('.', ',')} W/(m²·K)) auf 19 mm Armaflex senkt den U-Wert der gedämmten Fläche auf etwa 1,43 W/(m²·K) — fast eine Viertelung des Transmissionsverlusts. Über 19 mm hinaus (25 mm oder 32 mm) nimmt der zusätzliche Gewinn pro Millimeter spürbar ab, während ungedämmte Holme und Fenster anteilig wichtiger werden.`,
  },
  {
    question: 'Was berücksichtigt der Abdeckungsgrad der Dämmung?',
    answer:
      'Kein Kastenwagen lässt sich zu 100 % lückenlos dämmen: Karosserieholme, Türrahmen, Schiebetür-Führungen und Fensterausschnitte bleiben als Wärmebrücken mit hohem U-Wert bestehen. Ein realistischer Abdeckungsgrad von 80 bis 90 % teilt die wand- und dachseitige Hüllfläche außerhalb der Glasflächen in gedämmte und blanke Blechanteile auf und verhindert zu optimistische Ergebnisse.',
  },
  {
    question: 'Wann sollte ich den Aufheizzuschlag von +30 % aktivieren?',
    answer:
      'Der Aufheizzuschlag multipliziert die stationäre Heizlast mit 1,3 (+30 % Leistungsreserve). Er ist hilfreich, wenn das Fahrzeug regelmäßig ausgekühlt gestartet wird (z. B. Wochenend-Trips im Winter) und schnell auf Zieltemperatur kommen soll. Für dauerhaft durchlaufenden Winterbetrieb genügt die stationäre Auslegung ohne Zuschlag.',
  },
];
