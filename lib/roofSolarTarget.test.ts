import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SOLAR_PLACEHOLDER,
  evaluateRoofSolarTarget,
  isDefaultRoofSolarLayout,
  planRoofSolarPlacements,
  type RoofRectCm,
} from './roofSolarTarget';
import { SAFE_MARGINS } from './seo/staticContent/dach';
import { vehicleTemplates } from './vehicleTemplates';

function getVehicle(id: string) {
  const vehicle = vehicleTemplates.find((v) => v.id === id);
  if (!vehicle) throw new Error(`Unknown test vehicle: ${id}`);
  return vehicle;
}

function rectsOverlap(a: RoofRectCm, b: RoofRectCm): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

describe('lib/roofSolarTarget', () => {
  describe('evaluateRoofSolarTarget', () => {
    it('computes shortfall, delta, and clamped progress percent', () => {
      expect(
        evaluateRoofSolarTarget({ recommendedPeakWatts: 400, panelWatts: 200, panelCount: 2 }, 200)
      ).toEqual({
        targetWatts: 400,
        panelWatts: 200,
        panelCount: 2,
        currentWatts: 200,
        deltaWatts: -200,
        shortfallWatts: 200,
        percent: 50,
        isMet: false,
      });

      expect(
        evaluateRoofSolarTarget({ recommendedPeakWatts: 400, panelWatts: 200, panelCount: 2 }, 400)
      ).toEqual({
        targetWatts: 400,
        panelWatts: 200,
        panelCount: 2,
        currentWatts: 400,
        deltaWatts: 0,
        shortfallWatts: 0,
        percent: 100,
        isMet: true,
      });

      expect(
        evaluateRoofSolarTarget({ recommendedPeakWatts: 400, panelWatts: 200, panelCount: 2 }, 600)
      ).toEqual({
        targetWatts: 400,
        panelWatts: 200,
        panelCount: 2,
        currentWatts: 600,
        deltaWatts: 200,
        shortfallWatts: 0,
        percent: 100,
        isMet: true,
      });
    });
  });

  describe('isDefaultRoofSolarLayout', () => {
    it('returns true for empty roof or untouched default 200 W placeholder', () => {
      expect(isDefaultRoofSolarLayout([])).toBe(true);
      expect(
        isDefaultRoofSolarLayout([
          {
            id: DEFAULT_SOLAR_PLACEHOLDER.id,
            position: { x: DEFAULT_SOLAR_PLACEHOLDER.xPx, y: DEFAULT_SOLAR_PLACEHOLDER.yPx },
            widthCm: DEFAULT_SOLAR_PLACEHOLDER.widthCm,
            heightCm: DEFAULT_SOLAR_PLACEHOLDER.heightCm,
            watts: DEFAULT_SOLAR_PLACEHOLDER.watts,
          },
        ])
      ).toBe(true);
    });

    it('returns false when the user moved, resized, re-rated, or added solar panels', () => {
      expect(
        isDefaultRoofSolarLayout([
          {
            id: 'solar-1',
            position: { x: 60, y: 100 },
            widthCm: 100,
            heightCm: 60,
            watts: 200,
          },
        ])
      ).toBe(false);

      expect(
        isDefaultRoofSolarLayout([
          {
            id: 'solar-1',
            position: { x: 40, y: 100 },
            widthCm: 100,
            heightCm: 60,
            watts: 300,
          },
        ])
      ).toBe(false);

      expect(
        isDefaultRoofSolarLayout([
          { id: 'solar-1', position: { x: 40, y: 100 }, widthCm: 100, heightCm: 60, watts: 200 },
          { id: 'solar-2', position: { x: 40, y: 240 }, widthCm: 100, heightCm: 60, watts: 200 },
        ])
      ).toBe(false);
    });
  });

  describe('planRoofSolarPlacements', () => {
    it('places 2 x 200 Wp panels cleanly inside SAFE_MARGINS on Ducato L2H2 without overlap', () => {
      const vehicle = getVehicle('ducato-l2h2');
      const plan = planRoofSolarPlacements({
        vehicle,
        panelCount: 2,
        panelWatts: 200,
      });

      expect(plan.fitsAll).toBe(true);
      expect(plan.placedCount).toBe(2);
      expect(plan.placedWatts).toBe(400);
      expect(plan.shortfallWatts).toBe(0);

      const roofW = Math.round(vehicle.roofWidth * 100);
      const roofH = Math.round(vehicle.roofLength * 100);
      for (const p of plan.placements) {
        expect(p.xCm).toBeGreaterThanOrEqual(SAFE_MARGINS.left);
        expect(p.yCm).toBeGreaterThanOrEqual(SAFE_MARGINS.front);
        expect(p.xCm + p.widthCm).toBeLessThanOrEqual(roofW - SAFE_MARGINS.right);
        expect(p.yCm + p.heightCm).toBeLessThanOrEqual(roofH - SAFE_MARGINS.rear);
        expect(p.xPx).toBe(p.xCm * 2);
        expect(p.yPx).toBe(p.yCm * 2);
      }

      const [first, second] = plan.placements;
      expect(
        rectsOverlap(
          { x: first!.xCm, y: first!.yCm, width: first!.widthCm, height: first!.heightCm },
          { x: second!.xCm, y: second!.yCm, width: second!.widthCm, height: second!.heightCm }
        )
      ).toBe(false);
    });

    it('preserves existing roof windows as obstacles and avoids overlap', () => {
      const vehicle = getVehicle('ducato-l2h2');
      const roofWindow: RoofRectCm = { x: 50, y: 30, width: 40, height: 40 };
      const plan = planRoofSolarPlacements({
        vehicle,
        panelCount: 2,
        panelWatts: 200,
        obstacles: [roofWindow],
      });

      expect(plan.fitsAll).toBe(true);
      expect(plan.placedCount).toBe(2);
      for (const p of plan.placements) {
        expect(rectsOverlap({ x: p.xCm, y: p.yCm, width: p.widthCm, height: p.heightCm }, roofWindow)).toBe(
          false
        );
      }
    });

    it('places maximum valid panels and reports shortfall on a compact VW T6 KR roof', () => {
      const compactVan = getVehicle('vw-t6-kr'); // 125 x 245 cm -> safe 115 x 225 cm
      // Mit einem 40x40-Dachfenster in der Dachmitte passen nur 2 von 3 100x60-Modulen
      const middleWindow: RoofRectCm = { x: 42, y: 100, width: 40, height: 40 };
      const plan = planRoofSolarPlacements({
        vehicle: compactVan,
        panelCount: 3,
        panelWatts: 200,
        obstacles: [middleWindow],
      });

      expect(plan.fitsAll).toBe(false);
      expect(plan.requestedCount).toBe(3);
      expect(plan.placedCount).toBe(2);
      expect(plan.placedWatts).toBe(400);
      expect(plan.targetWatts).toBe(600);
      expect(plan.shortfallWatts).toBe(200);

      const roofW = Math.round(compactVan.roofWidth * 100);
      const roofH = Math.round(compactVan.roofLength * 100);
      for (const p of plan.placements) {
        expect(p.xCm).toBeGreaterThanOrEqual(SAFE_MARGINS.left);
        expect(p.yCm).toBeGreaterThanOrEqual(SAFE_MARGINS.front);
        expect(p.xCm + p.widthCm).toBeLessThanOrEqual(roofW - SAFE_MARGINS.right);
        expect(p.yCm + p.heightCm).toBeLessThanOrEqual(roofH - SAFE_MARGINS.rear);
        expect(rectsOverlap({ x: p.xCm, y: p.yCm, width: p.widthCm, height: p.heightCm }, middleWindow)).toBe(
          false
        );
      }
    });

    it('reports shortfall when requesting more panels than physically fit on any compact roof', () => {
      const compactVan = getVehicle('vw-t6-kr');
      const plan = planRoofSolarPlacements({
        vehicle: compactVan,
        panelCount: 5,
        panelWatts: 200,
      });

      expect(plan.fitsAll).toBe(false);
      expect(plan.placedCount).toBeLessThan(5);
      expect(plan.placedCount).toBeGreaterThanOrEqual(3);
      expect(plan.shortfallWatts).toBe((5 - plan.placedCount) * 200);
    });
  });
});
