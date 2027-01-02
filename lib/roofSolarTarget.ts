/**
 * lib/roofSolarTarget.ts — Reine Domänenlogik für Solarziel-Fortschritt und
 * überlappungsfreie Modul-Platzierung innerhalb der Safe Zone (`/tools/dach/`).
 *
 * Frei von React-, React-Flow-, Store- und App-Importen (Rule A & B).
 */

import { SAFE_MARGINS } from './seo/staticContent/dach';
import type { SolarHandoff } from './sizingHandoffCore';
import type { VehicleTemplate } from './vehicleTemplates';

export const ROOF_PX_PER_CM = 2;
export const DEFAULT_SOLAR_PANEL_WIDTH_CM = 100;
export const DEFAULT_SOLAR_PANEL_HEIGHT_CM = 60;
export const DEFAULT_SOLAR_PANEL_GAP_CM = 5;

export const DEFAULT_SOLAR_PLACEHOLDER = {
  id: 'solar-1',
  xPx: 40,
  yPx: 100,
  widthCm: DEFAULT_SOLAR_PANEL_WIDTH_CM,
  heightCm: DEFAULT_SOLAR_PANEL_HEIGHT_CM,
  watts: 200,
} as const;

export interface RoofRectCm {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RoofSolarTargetProgress {
  targetWatts: number;
  panelWatts: number;
  panelCount: number;
  currentWatts: number;
  deltaWatts: number;
  shortfallWatts: number;
  percent: number;
  isMet: boolean;
}

export interface RoofSolarNodeSummary {
  id: string;
  position: { x: number; y: number };
  widthCm: number;
  heightCm: number;
  watts: number;
}

export interface RoofSolarPanelPlacement {
  xCm: number;
  yCm: number;
  widthCm: number;
  heightCm: number;
  xPx: number;
  yPx: number;
  widthPx: number;
  heightPx: number;
  watts: number;
}

export interface RoofSolarPlacementPlan {
  placements: RoofSolarPanelPlacement[];
  requestedCount: number;
  placedCount: number;
  placedWatts: number;
  targetWatts: number;
  shortfallWatts: number;
  fitsAll: boolean;
}

export interface PlanRoofSolarPlacementsInput {
  vehicle: VehicleTemplate;
  panelCount: number;
  panelWatts: number;
  obstacles?: readonly RoofRectCm[];
  panelWidthCm?: number;
  panelHeightCm?: number;
  gapCm?: number;
}

/**
 * Berechnet Fortschritt und mögliche Unterdeckung der aktuellen Dach-Leistung
 * gegenüber dem Zielwert aus dem Solarrechner.
 */
export function evaluateRoofSolarTarget(
  solar: Pick<SolarHandoff, 'recommendedPeakWatts' | 'panelWatts' | 'panelCount'>,
  currentRoofWatts: number
): RoofSolarTargetProgress {
  const targetWatts = Math.max(0, Math.round(solar.recommendedPeakWatts));
  const panelWatts = Math.max(0, Math.round(solar.panelWatts));
  const panelCount = Math.max(0, Math.round(solar.panelCount));
  const currentWatts = Number.isFinite(currentRoofWatts) ? Math.max(0, Math.round(currentRoofWatts)) : 0;
  const deltaWatts = currentWatts - targetWatts;
  const shortfallWatts = Math.max(0, targetWatts - currentWatts);
  const percent = targetWatts > 0 ? Math.min(100, Math.round((currentWatts / targetWatts) * 100)) : 0;

  return {
    targetWatts,
    panelWatts,
    panelCount,
    currentWatts,
    deltaWatts,
    shortfallWatts,
    percent,
    isMet: targetWatts > 0 && currentWatts >= targetWatts,
  };
}

/**
 * Prüft, ob auf dem Dach noch kein individuelles Solar-Layout vorliegt
 * (entweder keine Module oder genau das unveränderte Standard-Platzhaltermodul).
 */
export function isDefaultRoofSolarLayout(solarNodes: readonly RoofSolarNodeSummary[]): boolean {
  if (solarNodes.length === 0) return true;
  if (solarNodes.length !== 1) return false;
  const only = solarNodes[0]!;
  return (
    only.id === DEFAULT_SOLAR_PLACEHOLDER.id &&
    Math.round(only.position.x) === DEFAULT_SOLAR_PLACEHOLDER.xPx &&
    Math.round(only.position.y) === DEFAULT_SOLAR_PLACEHOLDER.yPx &&
    Math.round(only.widthCm) === DEFAULT_SOLAR_PLACEHOLDER.widthCm &&
    Math.round(only.heightCm) === DEFAULT_SOLAR_PLACEHOLDER.heightCm &&
    Math.round(only.watts) === DEFAULT_SOLAR_PLACEHOLDER.watts
  );
}

function rectsOverlapCm(a: RoofRectCm, b: RoofRectCm, gapCm = 0): boolean {
  return (
    a.x < b.x + b.width + gapCm &&
    a.x + a.width + gapCm > b.x &&
    a.y < b.y + b.height + gapCm &&
    a.y + a.height + gapCm > b.y
  );
}

function isWithinSafeZone(
  rect: RoofRectCm,
  safeMinX: number,
  safeMaxX: number,
  safeMinY: number,
  safeMaxY: number
): boolean {
  return (
    rect.x >= safeMinX &&
    rect.y >= safeMinY &&
    rect.x + rect.width <= safeMaxX &&
    rect.y + rect.height <= safeMaxY
  );
}

function uniqueSortedNumbers(values: number[]): number[] {
  return Array.from(new Set(values)).sort((a, b) => a - b);
}

function greedyPlaceOrientation(params: {
  panelCount: number;
  panelWidthCm: number;
  panelHeightCm: number;
  safeMinX: number;
  safeMaxX: number;
  safeMinY: number;
  safeMaxY: number;
  obstacles: readonly RoofRectCm[];
  gapCm: number;
}): RoofRectCm[] {
  const {
    panelCount,
    panelWidthCm,
    panelHeightCm,
    safeMinX,
    safeMaxX,
    safeMinY,
    safeMaxY,
    obstacles,
    gapCm,
  } = params;

  const maxX = safeMaxX - panelWidthCm;
  const maxY = safeMaxY - panelHeightCm;
  if (maxX < safeMinX || maxY < safeMinY || panelCount <= 0) {
    return [];
  }

  const placed: RoofRectCm[] = [];
  const stepCm = 5;
  const centeredX = Math.round((safeMinX + maxX) / 2);

  for (let index = 0; index < panelCount; index++) {
    const xCandidatesRaw: number[] = [centeredX, safeMinX, maxX];
    const yCandidatesRaw: number[] = [safeMinY, maxY];

    for (let x = safeMinX; x <= maxX; x += stepCm) {
      xCandidatesRaw.push(x);
    }
    for (let y = safeMinY; y <= maxY; y += stepCm) {
      yCandidatesRaw.push(y);
    }

    for (const blocker of [...obstacles, ...placed]) {
      const rightOfBlocker = Math.ceil(blocker.x + blocker.width + gapCm);
      const leftOfBlocker = Math.floor(blocker.x - panelWidthCm - gapCm);
      const belowBlocker = Math.ceil(blocker.y + blocker.height + gapCm);
      const aboveBlocker = Math.floor(blocker.y - panelHeightCm - gapCm);
      if (rightOfBlocker >= safeMinX && rightOfBlocker <= maxX) xCandidatesRaw.push(rightOfBlocker);
      if (leftOfBlocker >= safeMinX && leftOfBlocker <= maxX) xCandidatesRaw.push(leftOfBlocker);
      if (belowBlocker >= safeMinY && belowBlocker <= maxY) yCandidatesRaw.push(belowBlocker);
      if (aboveBlocker >= safeMinY && aboveBlocker <= maxY) yCandidatesRaw.push(aboveBlocker);
    }

    const yCandidates = uniqueSortedNumbers(yCandidatesRaw.filter((y) => y >= safeMinY && y <= maxY));
    // Zentrierte X-Position bevorzugen, danach deterministisch von links nach rechts.
    const sortedX = uniqueSortedNumbers(xCandidatesRaw.filter((x) => x >= safeMinX && x <= maxX));
    const xCandidates = [centeredX, ...sortedX.filter((x) => x !== centeredX)];

    let found: RoofRectCm | null = null;
    for (const y of yCandidates) {
      for (const x of xCandidates) {
        const candidate: RoofRectCm = { x, y, width: panelWidthCm, height: panelHeightCm };
        if (!isWithinSafeZone(candidate, safeMinX, safeMaxX, safeMinY, safeMaxY)) continue;
        const hitsObstacle = obstacles.some((obs) => rectsOverlapCm(candidate, obs, 0));
        if (hitsObstacle) continue;
        const hitsPlaced = placed.some((p) => rectsOverlapCm(candidate, p, gapCm));
        if (hitsPlaced) continue;
        found = candidate;
        break;
      }
      if (found) break;
    }

    if (!found) break;
    placed.push(found);
  }

  return placed;
}

/**
 * Plant bis zu `panelCount` überlappungsfreie Solarmodule innerhalb von
 * `SAFE_MARGINS` unter Berücksichtigung vorhandener Hindernisse (z. B. Dachfenster).
 * Bevorzugt die Standard-Ausrichtung (100 × 60 cm) mit sauberem Abstand und
 * prüft bei Platzmangel kompaktere Abstände sowie gedrehte Ausrichtung.
 */
export function planRoofSolarPlacements(input: PlanRoofSolarPlacementsInput): RoofSolarPlacementPlan {
  const requestedCount = Math.max(0, Math.floor(input.panelCount));
  const panelWatts = Math.max(0, Math.round(input.panelWatts));
  const panelWidthCm = input.panelWidthCm ?? DEFAULT_SOLAR_PANEL_WIDTH_CM;
  const panelHeightCm = input.panelHeightCm ?? DEFAULT_SOLAR_PANEL_HEIGHT_CM;
  const preferredGapCm = input.gapCm ?? DEFAULT_SOLAR_PANEL_GAP_CM;
  const obstacles = input.obstacles ?? [];

  const roofWidthCm = Math.round(input.vehicle.roofWidth * 100);
  const roofLengthCm = Math.round(input.vehicle.roofLength * 100);
  const safeMinX = SAFE_MARGINS.left;
  const safeMaxX = roofWidthCm - SAFE_MARGINS.right;
  const safeMinY = SAFE_MARGINS.front;
  const safeMaxY = roofLengthCm - SAFE_MARGINS.rear;

  const targetWatts = requestedCount * panelWatts;
  if (requestedCount === 0 || panelWidthCm <= 0 || panelHeightCm <= 0) {
    return {
      placements: [],
      requestedCount,
      placedCount: 0,
      placedWatts: 0,
      targetWatts,
      shortfallWatts: targetWatts,
      fitsAll: requestedCount === 0,
    };
  }

  const gapCandidates = uniqueSortedNumbers([preferredGapCm, 2, 0]).reverse();
  const orientations: Array<{ widthCm: number; heightCm: number }> = [
    { widthCm: panelWidthCm, heightCm: panelHeightCm },
  ];
  if (panelWidthCm !== panelHeightCm) {
    orientations.push({ widthCm: panelHeightCm, heightCm: panelWidthCm });
  }

  let bestRects: RoofRectCm[] = [];
  for (const gapCm of gapCandidates) {
    for (const orientation of orientations) {
      const candidate = greedyPlaceOrientation({
        panelCount: requestedCount,
        panelWidthCm: orientation.widthCm,
        panelHeightCm: orientation.heightCm,
        safeMinX,
        safeMaxX,
        safeMinY,
        safeMaxY,
        obstacles,
        gapCm,
      });
      if (candidate.length > bestRects.length) {
        bestRects = candidate;
      }
      if (bestRects.length === requestedCount) {
        break;
      }
    }
    if (bestRects.length === requestedCount) {
      break;
    }
  }

  const placements: RoofSolarPanelPlacement[] = bestRects.map((rect) => ({
    xCm: rect.x,
    yCm: rect.y,
    widthCm: rect.width,
    heightCm: rect.height,
    xPx: Math.round(rect.x * ROOF_PX_PER_CM),
    yPx: Math.round(rect.y * ROOF_PX_PER_CM),
    widthPx: Math.round(rect.width * ROOF_PX_PER_CM),
    heightPx: Math.round(rect.height * ROOF_PX_PER_CM),
    watts: panelWatts,
  }));

  const placedCount = placements.length;
  const placedWatts = placedCount * panelWatts;

  return {
    placements,
    requestedCount,
    placedCount,
    placedWatts,
    targetWatts,
    shortfallWatts: Math.max(0, targetWatts - placedWatts),
    fitsAll: placedCount >= requestedCount,
  };
}
