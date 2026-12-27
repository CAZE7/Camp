/**
 * lib/seo/content/index.ts — Sammelstelle aller inhaltsgetriebenen Seiten.
 *
 * Die Reihenfolge ist die Reihenfolge, in der die Seiten im Inventar und im
 * Pillar-Raster erscheinen: erst das Einstiegstor, dann die Elektrik-Themen in
 * Planungsreihenfolge, dann Rechner und Vertrauensseite.
 */

import { AUTARK_24V_CONTENT } from './beispiele/autark-24v';
import { AUTARKER_KASTENWAGEN_CONTENT } from './beispiele/autarker-kastenwagen';
import { BEISPIELE_HUB } from './beispiele/hub';
import { EBL_NACHRUESTUNG_CONTENT } from './beispiele/ebl-nachruestung';
import { EXPEDITION_48V_CONTENT } from './beispiele/expedition-48v';
import { GROSSES_AUTARK_CONTENT } from './beispiele/grosses-autark-setup';
import { NETZVORRANGSCHALTUNG_230V_CONTENT } from './beispiele/netzvorrangschaltung-230v';
import { POWERSTATION_HYBRID_CONTENT } from './beispiele/powerstation-hybrid';
import { WOCHENEND_CAMPER_CONTENT } from './beispiele/wochenend-camper';
import { AC_230V_CONTENT } from './230v';
import { AGM_CONTENT } from './agm';
import { AUSAUS_DOKUMENTATION_CONTENT } from './ausbau-dokumentation';
import { BATTERIE_CONTENT } from './batterie';
import { BATTERIEKAPAZITAET_CONTENT } from './batteriekapazitaet';
import { DIESEL_STANDHEIZUNG_CONTENT } from './diesel-standheizung';
import { EBL_INTEGRATION_CONTENT } from './ebl-integration';
import { ELEKTRIK_FEHLER_CONTENT } from './elektrik-fehler';
import { FIAT_DUCATO_CONTENT } from './fiat-ducato';
import { FORD_TRANSIT_CRAFTER_CONTENT } from './ford-transit-crafter';
import { HEIZUNG_CONTENT } from './heizung';
import { KABELQUERSCHNITT_CONTENT } from './kabelquerschnitt';
import { KUEHLSCHRANK_12V_CONTENT } from './kuehlschrank-12v';
import { LADEN_CONTENT } from './laden';
import { LADEBOOSTER_CONTENT } from './ladebooster';
import { LIFEPO4_CONTENT } from './lifepo4';
import { LIFEPO4_UMRUESTEN_CONTENT } from './lifepo4-umruesten';
import { MERCEDES_SPRINTER_CONTENT } from './mercedes-sprinter';
import { MPPT_CONTENT } from './mppt';
import { NETZVORRANGSCHALTUNG_CONTENT } from './netzvorrangschaltung';
import { CAMPER_ELEKTRIK_PILLAR } from './pillar';
import { POWERSTATION_ODER_FESTVERBAU_CONTENT } from './powerstation-oder-festverbau';
import { RECHNER_HUB_CONTENT } from './rechner-hub';
import { RECHNER_LADEBOOSTER_CONTENT } from './rechner-ladebooster';
import { RECHNER_WECHSELRICHTER_CONTENT } from './rechner-wechselrichter';
import { SCHALTPLAN_CONTENT } from './schaltplan';
import { SCHALTPLAN_PROGRAMME_CONTENT } from './schaltplan-programme';
import { SICHERUNGEN_CONTENT } from './sicherungen';
import { SOLARANLAGE_CONTENT } from './solaranlage';
import { SOLARTASCHE_UND_VERSCHALTUNG_CONTENT } from './solartasche-und-verschaltung';
import { SOLAR_CONTENT } from './solar';
import { SPANNUNGSABFALL_CONTENT } from './spannungsabfall';
import { SPANNUNGSABFALL_12V_CONTENT } from './spannungsabfall-12v';
import { STANDBY_CHARGER_CONTENT } from './standby-charger';
import { STROMVERBRAUCH_CONTENT } from './stromverbrauch';
import { UEBER_12V_PLANER_CONTENT } from './ueber-12v-planer';
import { VW_T6_CONTENT } from './vw-t6';
import { WECHSELRICHTER_CONTENT } from './wechselrichter';
import { WOHNMOBILZULASSUNG_CONTENT } from './wohnmobilzulassung';
import type { SeoPageContent } from '../types';

export const CONTENT_PAGES: readonly SeoPageContent[] = [
  CAMPER_ELEKTRIK_PILLAR,
  AUSAUS_DOKUMENTATION_CONTENT,
  KABELQUERSCHNITT_CONTENT,
  SPANNUNGSABFALL_CONTENT,
  SICHERUNGEN_CONTENT,
  BATTERIE_CONTENT,
  LIFEPO4_CONTENT,
  LIFEPO4_UMRUESTEN_CONTENT,
  AGM_CONTENT,
  SOLAR_CONTENT,
  MPPT_CONTENT,
  SOLARTASCHE_UND_VERSCHALTUNG_CONTENT,
  WECHSELRICHTER_CONTENT,
  AC_230V_CONTENT,
  NETZVORRANGSCHALTUNG_CONTENT,
  POWERSTATION_ODER_FESTVERBAU_CONTENT,
  SCHALTPLAN_CONTENT,
  SCHALTPLAN_PROGRAMME_CONTENT,
  BEISPIELE_HUB,
  WOCHENEND_CAMPER_CONTENT,
  AUTARKER_KASTENWAGEN_CONTENT,
  GROSSES_AUTARK_CONTENT,
  AUTARK_24V_CONTENT,
  EXPEDITION_48V_CONTENT,
  NETZVORRANGSCHALTUNG_230V_CONTENT,
  EBL_NACHRUESTUNG_CONTENT,
  POWERSTATION_HYBRID_CONTENT,
  RECHNER_HUB_CONTENT,
  SPANNUNGSABFALL_12V_CONTENT,
  BATTERIEKAPAZITAET_CONTENT,
  SOLARANLAGE_CONTENT,
  RECHNER_WECHSELRICHTER_CONTENT,
  RECHNER_LADEBOOSTER_CONTENT,
  STROMVERBRAUCH_CONTENT,
  KUEHLSCHRANK_12V_CONTENT,
  ELEKTRIK_FEHLER_CONTENT,
  LADEN_CONTENT,
  LADEBOOSTER_CONTENT,
  EBL_INTEGRATION_CONTENT,
  STANDBY_CHARGER_CONTENT,
  FIAT_DUCATO_CONTENT,
  VW_T6_CONTENT,
  MERCEDES_SPRINTER_CONTENT,
  FORD_TRANSIT_CRAFTER_CONTENT,
  UEBER_12V_PLANER_CONTENT,
  HEIZUNG_CONTENT,
  DIESEL_STANDHEIZUNG_CONTENT,
  WOHNMOBILZULASSUNG_CONTENT,
];
