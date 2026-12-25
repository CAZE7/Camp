/**
 * app/tools/dach/dachSeoTexte.ts — gemeinsame Text- und FAQ-Quelle für
 * `DachSeoContent` und das `FAQPage`-Schema in `app/tools/dach/layout.tsx`.
 *
 * Eine einzige Quelle stellt sicher, dass sichtbare Fragen und Antworten auf
 * `/tools/dach/` exakt mit dem ausgelieferten JSON-LD übereinstimmen.
 */

import type { FaqEntry } from '@/lib/seo/types';
import { SAFE_MARGINS } from './validation';

export const DACH_FAQ: readonly FaqEntry[] = [
  {
    question: 'Warum hält die Safe Zone vorne mehr Abstand als hinten und seitlich?',
    answer: `An der Vorderkante verlangt die Prüfung ${SAFE_MARGINS.front} cm Abstand, während hinten, links und rechts jeweils ${SAFE_MARGINS.rear} cm genügen. Grund ist die stärkere Wölbung des Fahrerhaus-Übergangs sowie die Luftströmung an der Windschutzscheibe: Zu weit vorne montierte Solarmodule oder Dachluken erzeugen Windgeräusche, bieten Angriffsfläche für Fahrtwind und lassen sich auf dem gewölbten Blech schlechter dicht verkleben.`,
  },
  {
    question: 'Welche Fahrzeuge und Dachmaße sind im Werkzeug hinterlegt?',
    answer:
      'Hinterlegt sind zwölf gängige Kastenwagen- und Bus-Vorlagen: Fiat Ducato / Peugeot Boxer / Citroën Jumper (L1H1 bis L4H2 mit 140 cm nutzbarer Dachbreite), Mercedes-Benz Sprinter 906/907 (L1 bis L4 mit 135 cm Dachbreite), Ford Transit L2H2 und L3H3 (138 cm Dachbreite) sowie VW T6/T6.1 KR und LR (125 cm Dachbreite). Alle Werte bilden die nutzbare, ebene Dachfläche innerhalb der Dachsicken ab.',
  },
  {
    question: 'Wie werden Überlappungen und ungültige Platzierungen behandelt?',
    answer:
      'Jedes platzierte Solarmodul und Dachfenster wird live gegen die Safe-Zone-Grenzen und gegen alle übrigen Elemente geprüft. Ragt ein Modul über einen Rand hinaus, wird es als ungültig markiert und seine Wattzahl aus der Gesamtleistung herausgerechnet. Überschneiden sich zwei Elemente, erscheint eine Überlappungswarnung, damit keine mechanische Kollision oder dauerhafte Teilabschattung entsteht.',
  },
  {
    question: 'Wie viele Watt Solarleistung passen typischerweise auf einen Kastenwagen?',
    answer:
      'Das hängt von der Dachlänge und der Zahl der Dachfenster ab. Auf einem kompakten L1H1-Dach (267 × 140 cm) passen neben einer 40 × 40 cm Dachluke meist ein bis zwei Module mit zusammen 200 bis 300 Wp. Auf einem L3- oder L4-Sprinter oder Ducato mit über 370 cm Dachlänge lassen sich oft 500 bis 600 Wp unterbringen, wenn Luken und Lüfter kompakt angeordnet werden.',
  },
  {
    question: 'Wie übernehme ich die geplante Solarleistung in den 12V-Schaltplan?',
    answer:
      'Alle gültig innerhalb der Safe Zone platzierten Solarmodule werden automatisch zur gesamten Solarleistung summiert. Mit einem Klick auf den Schaltplan-Button wird dieser Wert lokal im Browser an den 12V-Planer übergeben, sodass MPPT-Laderegler, Leitungsquerschnitte und Sicherungen direkt auf deine Dachbelegung abgestimmt werden können.',
  },
];
