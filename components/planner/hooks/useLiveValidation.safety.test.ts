import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Edge, Node } from '@xyflow/react';

import type { CableEdgeData } from '../../edges/CableEdge';
import { clearCableRoutes, publishCableRouteFinalValidation } from '../../edges/utils/cableRouteStore';
import { useLiveValidation, useVerificationReport } from './useLiveValidation';

function validateWithRealReport(nodes: Node[], edges: Edge<CableEdgeData>[]) {
  return renderHook(() => useLiveValidation(nodes, edges, useVerificationReport(nodes, edges))).result
    .current;
}

describe('useLiveValidation — Sicherheitszweige (Transfer Switch, Batteriebank, Euro-6 BFS, Lock-Routen)', () => {
  describe('Transfer Switch (AMP-008) & Kombi-Wechselrichter (AMP-008 / AMP-009) via Verifikations-Engine', () => {
    it('meldet fehlenden und ungültigen transferSwitchAmps am separaten Transferschalter', () => {
      const missingNode: Node[] = [
        {
          id: 'ts-missing',
          type: 'transferSwitch',
          position: { x: 0, y: 0 },
          data: { label: 'NVS Ohne Nennstrom' },
        },
        {
          id: 'ts-invalid',
          type: 'transferSwitch',
          position: { x: 0, y: 120 },
          data: { label: 'NVS Ungültig', transferSwitchAmps: -16 },
        },
      ];
      const warnings = validateWithRealReport(missingNode, []);
      const missingWarning = warnings.find(
        (w) => w.ruleId === 'AMP-008-transfer-switch-ampacity' && w.focusId === 'ts-missing'
      );
      const invalidWarning = warnings.find(
        (w) => w.ruleId === 'AMP-008-transfer-switch-ampacity' && w.focusId === 'ts-invalid'
      );

      expect(missingWarning).toEqual(
        expect.objectContaining({
          ruleId: 'AMP-008-transfer-switch-ampacity',
          focusId: 'ts-missing',
          type: 'info',
          status: 'incomplete',
          unverified: true,
        })
      );
      expect(invalidWarning).toEqual(
        expect.objectContaining({
          ruleId: 'AMP-008-transfer-switch-ampacity',
          focusId: 'ts-invalid',
          type: 'info',
          status: 'incomplete',
          unverified: true,
        })
      );
    });

    it('prüft separaten Transferschalter ohne AC-Kanten, mit unbestimmtem Strom, eingehend-only und Überlast/OK', () => {
      // 1. Keine AC-Kanten -> kein AMP-008-Befund
      const isolatedNodes: Node[] = [
        {
          id: 'ts-iso',
          type: 'transferSwitch',
          position: { x: 0, y: 0 },
          data: { label: 'NVS Isoliert', transferSwitchAmps: 16 },
        },
      ];
      const isolated = validateWithRealReport(isolatedNodes, []);
      expect(
        isolated.filter((w) => w.focusId === 'ts-iso' && w.ruleId === 'AMP-008-transfer-switch-ampacity')
      ).toHaveLength(0);

      // 2. Unbestimmter AC-Strom (Verbraucher ohne watts)
      const unknownNodes: Node[] = [
        { id: 'shore', type: 'shorePower', position: { x: 0, y: 0 }, data: { label: 'Landstrom' } },
        {
          id: 'ts-unk',
          type: 'transferSwitch',
          position: { x: 200, y: 0 },
          data: { label: 'NVS Unbekannt', transferSwitchAmps: 16 },
        },
        { id: 'load-unk', type: 'consumer230v', position: { x: 400, y: 0 }, data: { label: 'Steckdose' } },
      ];
      const unknownEdges: Edge<CableEdgeData>[] = [
        {
          id: 'e-in',
          source: 'shore',
          target: 'ts-unk',
          sourceHandle: 'plus',
          targetHandle: 'ac_in_1',
          data: { edgeDomain: 'AC_230V', length: 2 },
        },
        {
          id: 'e-out',
          source: 'ts-unk',
          target: 'load-unk',
          sourceHandle: 'ac_out',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V', length: 2 },
        },
      ];
      const unkWarnings = validateWithRealReport(unknownNodes, unknownEdges);
      expect(
        unkWarnings.find((w) => w.ruleId === 'AMP-008-transfer-switch-ampacity' && w.focusId === 'ts-unk')
      ).toEqual(
        expect.objectContaining({
          ruleId: 'AMP-008-transfer-switch-ampacity',
          focusId: 'ts-unk',
          type: 'info',
          status: 'incomplete',
          unverified: true,
        })
      );

      // 3. Überlasteter separater Transferschalter (4600 W = 20 A > 16 A)
      const overloadNodes: Node[] = [
        { id: 'shore', type: 'shorePower', position: { x: 0, y: 0 }, data: { label: 'Landstrom' } },
        {
          id: 'ts-ov',
          type: 'transferSwitch',
          position: { x: 200, y: 0 },
          data: { label: 'NVS 16A', transferSwitchAmps: 16 },
        },
        {
          id: 'load-ov',
          type: 'consumer230v',
          position: { x: 400, y: 0 },
          data: { label: 'Heizlüfter', watts: 4600 },
        },
      ];
      const overloadEdges: Edge<CableEdgeData>[] = [
        {
          id: 'e-in',
          source: 'shore',
          target: 'ts-ov',
          sourceHandle: 'plus',
          targetHandle: 'ac_in_1',
          data: { edgeDomain: 'AC_230V', length: 2 },
        },
        {
          id: 'e-out',
          source: 'ts-ov',
          target: 'load-ov',
          sourceHandle: 'ac_out',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V', length: 2 },
        },
      ];
      const ovWarnings = validateWithRealReport(overloadNodes, overloadEdges);
      expect(
        ovWarnings.find((w) => w.ruleId === 'AMP-008-transfer-switch-ampacity' && w.focusId === 'ts-ov')
      ).toEqual(
        expect.objectContaining({
          ruleId: 'AMP-008-transfer-switch-ampacity',
          focusId: 'ts-ov',
          type: 'warning',
          status: 'violated',
        })
      );

      // 4. Nur eingehende AC-Kante (outgoing.length === 0) mit zulässigem Strom -> kein AMP-008-Overload
      const incomingOnlyNodes: Node[] = [
        { id: 'shore', type: 'shorePower', position: { x: 0, y: 0 }, data: { label: 'Landstrom' } },
        {
          id: 'ts-in',
          type: 'transferSwitch',
          position: { x: 200, y: 0 },
          data: { label: 'NVS 16A', transferSwitchAmps: 16 },
        },
      ];
      const incomingOnlyEdges: Edge<CableEdgeData>[] = [
        {
          id: 'e-in-only',
          source: 'shore',
          target: 'ts-in',
          sourceHandle: 'plus',
          targetHandle: 'ac_in_1',
          data: { edgeDomain: 'AC_230V', length: 2, totalAmps: 10 } as CableEdgeData,
        },
      ];
      const inOnlyWarnings = validateWithRealReport(incomingOnlyNodes, incomingOnlyEdges);
      expect(
        inOnlyWarnings.filter((w) => w.focusId === 'ts-in' && w.ruleId === 'AMP-008-transfer-switch-ampacity')
      ).toHaveLength(0);
    });

    it('prüft Kombi-Wechselrichter transferSwitchAmps und acInputLimitAmps (fehlend, ungültig, unbekannt, Überlast, OK)', () => {
      // 1. Fehlende und ungültige Werte am Kombi-WR
      const badCombiNodes: Node[] = [
        { id: 'shore', type: 'shorePower', position: { x: 0, y: 0 }, data: { label: 'Landstrom' } },
        {
          id: 'mp-missing',
          type: 'inverter',
          position: { x: 200, y: 0 },
          data: { label: 'MultiPlus Fehlend', continuousPower: 1600, hasTransferSwitch: true },
        },
        {
          id: 'mp-invalid',
          type: 'inverter',
          position: { x: 200, y: 160 },
          data: {
            label: 'MultiPlus Ungültig',
            continuousPower: 1600,
            hasTransferSwitch: true,
            transferSwitchAmps: -10,
            acInputLimitAmps: 0,
          },
        },
      ];
      const badCombiEdges: Edge<CableEdgeData>[] = [
        {
          id: 'e-in-missing',
          source: 'shore',
          target: 'mp-missing',
          sourceHandle: 'plus',
          targetHandle: 'ac_in',
          data: { edgeDomain: 'AC_230V', length: 2 },
        },
        {
          id: 'e-in-invalid',
          source: 'shore',
          target: 'mp-invalid',
          sourceHandle: 'plus',
          targetHandle: 'ac_in',
          data: { edgeDomain: 'AC_230V', length: 2 },
        },
      ];
      const badWarnings = validateWithRealReport(badCombiNodes, badCombiEdges);
      expect(
        badWarnings.find((w) => w.ruleId === 'AMP-008-transfer-switch-ampacity' && w.focusId === 'mp-missing')
      ).toEqual(
        expect.objectContaining({
          ruleId: 'AMP-008-transfer-switch-ampacity',
          focusId: 'mp-missing',
          type: 'info',
          status: 'incomplete',
          unverified: true,
        })
      );
      expect(
        badWarnings.find((w) => w.ruleId === 'AMP-008-transfer-switch-ampacity' && w.focusId === 'mp-invalid')
      ).toEqual(
        expect.objectContaining({
          ruleId: 'AMP-008-transfer-switch-ampacity',
          focusId: 'mp-invalid',
          type: 'info',
          status: 'incomplete',
          unverified: true,
        })
      );
      expect(
        badWarnings.find((w) => w.ruleId === 'AMP-009-ac-input-limit' && w.focusId === 'mp-missing')
      ).toEqual(
        expect.objectContaining({
          ruleId: 'AMP-009-ac-input-limit',
          focusId: 'mp-missing',
          type: 'info',
          status: 'incomplete',
          unverified: true,
        })
      );
      expect(
        badWarnings.find((w) => w.ruleId === 'AMP-009-ac-input-limit' && w.focusId === 'mp-invalid')
      ).toEqual(
        expect.objectContaining({
          ruleId: 'AMP-009-ac-input-limit',
          focusId: 'mp-invalid',
          type: 'info',
          status: 'incomplete',
          unverified: true,
        })
      );

      // 2. Unbestimmter AC-Strom am Kombi-WR
      const unkCombiNodes: Node[] = [
        { id: 'shore', type: 'shorePower', position: { x: 0, y: 0 }, data: { label: 'Landstrom' } },
        {
          id: 'mp-unk',
          type: 'inverter',
          position: { x: 200, y: 0 },
          data: {
            label: 'MultiPlus Unbekannt',
            continuousPower: 1600,
            hasTransferSwitch: true,
            transferSwitchAmps: 16,
            acInputLimitAmps: 16,
          },
        },
        { id: 'load-unk', type: 'consumer230v', position: { x: 400, y: 0 }, data: { label: 'Steckdose' } },
      ];
      const unkCombiEdges: Edge<CableEdgeData>[] = [
        {
          id: 'e-in-unk',
          source: 'shore',
          target: 'mp-unk',
          sourceHandle: 'plus',
          targetHandle: 'ac_in',
          data: { edgeDomain: 'AC_230V', length: 2 },
        },
        {
          id: 'e-out-unk',
          source: 'mp-unk',
          target: 'load-unk',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V', length: 2 },
        },
      ];
      const unkCombiWarnings = validateWithRealReport(unkCombiNodes, unkCombiEdges);
      expect(
        unkCombiWarnings.find(
          (w) => w.ruleId === 'AMP-008-transfer-switch-ampacity' && w.focusId === 'mp-unk'
        )
      ).toEqual(
        expect.objectContaining({
          ruleId: 'AMP-008-transfer-switch-ampacity',
          focusId: 'mp-unk',
          type: 'info',
          status: 'incomplete',
          unverified: true,
        })
      );
      expect(
        unkCombiWarnings.find((w) => w.ruleId === 'AMP-009-ac-input-limit' && w.focusId === 'mp-unk')
      ).toEqual(
        expect.objectContaining({
          ruleId: 'AMP-009-ac-input-limit',
          focusId: 'mp-unk',
          type: 'info',
          status: 'incomplete',
          unverified: true,
        })
      );

      // 3. Überlast am Kombi-WR (ATS & AC-Input > 16 A)
      const ovCombiNodes: Node[] = [
        {
          id: 'bat',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            label: 'LiFePO4',
            capacity: 200,
            chemistry: 'LiFePO4',
            nominalVoltage: 12.8,
            role: 'house',
          },
        },
        { id: 'shore', type: 'shorePower', position: { x: 0, y: 160 }, data: { label: 'Landstrom' } },
        {
          id: 'mp-ov',
          type: 'inverter',
          position: { x: 240, y: 80 },
          data: {
            label: 'MultiPlus 16A',
            continuousPower: 1600,
            chargerAmps: 70,
            chargerEfficiency: 90,
            hasTransferSwitch: true,
            transferSwitchAmps: 16,
            acInputLimitAmps: 16,
          },
        },
        {
          id: 'load-ov',
          type: 'consumer230v',
          position: { x: 480, y: 80 },
          data: { label: 'Induktion', watts: 3500 },
        },
      ];
      const ovCombiEdges: Edge<CableEdgeData>[] = [
        {
          id: 'e-dc',
          source: 'bat',
          target: 'mp-ov',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 1, crossSection: 50 },
        },
        {
          id: 'e-in',
          source: 'shore',
          target: 'mp-ov',
          sourceHandle: 'plus',
          targetHandle: 'ac_in',
          data: { edgeDomain: 'AC_230V', length: 2 },
        },
        {
          id: 'e-out',
          source: 'mp-ov',
          target: 'load-ov',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V', length: 2 },
        },
      ];
      const ovCombiWarnings = validateWithRealReport(ovCombiNodes, ovCombiEdges);
      expect(
        ovCombiWarnings.find((w) => w.ruleId === 'AMP-008-transfer-switch-ampacity' && w.focusId === 'mp-ov')
      ).toEqual(
        expect.objectContaining({
          ruleId: 'AMP-008-transfer-switch-ampacity',
          focusId: 'mp-ov',
          type: 'warning',
          status: 'violated',
        })
      );
      expect(
        ovCombiWarnings.find((w) => w.ruleId === 'AMP-009-ac-input-limit' && w.focusId === 'mp-ov')
      ).toEqual(
        expect.objectContaining({
          ruleId: 'AMP-009-ac-input-limit',
          focusId: 'mp-ov',
          type: 'warning',
          status: 'violated',
        })
      );

      // 4. Kombi-WR innerhalb des Limits (200 W = 0,87 A <= 16 A) -> keine Überlast
      const okCombiNodes: Node[] = [
        { id: 'shore', type: 'shorePower', position: { x: 0, y: 160 }, data: { label: 'Landstrom' } },
        {
          id: 'mp-ok',
          type: 'inverter',
          position: { x: 240, y: 80 },
          data: {
            label: 'MultiPlus OK',
            continuousPower: 1600,
            hasTransferSwitch: true,
            transferSwitchAmps: 16,
            acInputLimitAmps: 16,
          },
        },
        {
          id: 'load-ok',
          type: 'consumer230v',
          position: { x: 480, y: 80 },
          data: { label: 'Laptop', watts: 200 },
        },
      ];
      const okCombiEdges: Edge<CableEdgeData>[] = [
        {
          id: 'e-in-ok',
          source: 'shore',
          target: 'mp-ok',
          sourceHandle: 'plus',
          targetHandle: 'ac_in',
          data: { edgeDomain: 'AC_230V', length: 2 },
        },
        {
          id: 'e-out-ok',
          source: 'mp-ok',
          target: 'load-ok',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'AC_230V', length: 2 },
        },
      ];
      const okCombiWarnings = validateWithRealReport(okCombiNodes, okCombiEdges);
      expect(
        okCombiWarnings.filter(
          (w) =>
            w.focusId === 'mp-ok' &&
            (w.ruleId === 'AMP-008-transfer-switch-ampacity' || w.ruleId === 'AMP-009-ac-input-limit')
        )
      ).toHaveLength(0);

      // 5. Kombi-WR mit gültigen Limits aber ohne AC-Kanten -> kein AMP-008/AMP-009-Befund
      const isolatedCombiNodes: Node[] = [
        {
          id: 'mp-iso',
          type: 'inverter',
          position: { x: 240, y: 80 },
          data: {
            label: 'MultiPlus Isoliert',
            continuousPower: 1600,
            hasTransferSwitch: true,
            transferSwitchAmps: 16,
            acInputLimitAmps: 16,
          },
        },
      ];
      const isoCombiWarnings = validateWithRealReport(isolatedCombiNodes, []);
      expect(
        isoCombiWarnings.filter(
          (w) =>
            w.focusId === 'mp-iso' &&
            (w.ruleId === 'AMP-008-transfer-switch-ampacity' || w.ruleId === 'AMP-009-ac-input-limit')
        )
      ).toHaveLength(0);
    });
  });

  describe('Batteriebank-Widersprüche & Einpolige DC-Polungsfehler (L463-L558)', () => {
    it('meldet ambiguous-topology, member-count-mismatch, declaration-mismatch und missing-counts', () => {
      // 1. Zwei Hausbatterien ohne Bank-Deklaration -> ambiguous-topology
      const ambiguousNodes: Node[] = [
        {
          id: 'b1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: { label: 'Haus 1', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8, role: 'house' },
        },
        {
          id: 'b2',
          type: 'battery',
          position: { x: 120, y: 0 },
          data: { label: 'Haus 2', capacity: 100, chemistry: 'LiFePO4', nominalVoltage: 12.8, role: 'house' },
        },
      ];
      const ambWarnings = renderHook(() => useLiveValidation(ambiguousNodes, [])).result.current;
      expect(ambWarnings.some((w) => w.ruleId === 'BANK-AMBIGUOUS-TOPOLOGY')).toBe(true);

      // 2. series-parallel ohne bankSeries/bankParallel -> missing-counts
      const missingCountsNodes: Node[] = [
        {
          id: 'b1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            label: 'Haus 1',
            capacity: 100,
            nominalVoltage: 12.8,
            role: 'house',
            bankId: 'bank-sp',
            bankTopology: 'series-parallel',
          },
        },
        {
          id: 'b2',
          type: 'battery',
          position: { x: 120, y: 0 },
          data: {
            label: 'Haus 2',
            capacity: 100,
            nominalVoltage: 12.8,
            role: 'house',
            bankId: 'bank-sp',
            bankTopology: 'series-parallel',
          },
        },
      ];
      const mcWarnings = renderHook(() => useLiveValidation(missingCountsNodes, [])).result.current;
      expect(mcWarnings.some((w) => w.ruleId === 'BANK-MISSING-COUNTS' && w.type === 'warning')).toBe(true);

      // 3. member-count-mismatch (2s2p = 4 erwartet, aber nur 2 Blöcke)
      const countMismatchNodes: Node[] = [
        {
          id: 'b1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            label: 'Haus 1',
            capacity: 100,
            nominalVoltage: 12.8,
            role: 'house',
            bankId: 'bank-2s2p',
            bankTopology: 'series-parallel',
            bankSeries: 2,
            bankParallel: 2,
          },
        },
        {
          id: 'b2',
          type: 'battery',
          position: { x: 120, y: 0 },
          data: {
            label: 'Haus 2',
            capacity: 100,
            nominalVoltage: 12.8,
            role: 'house',
            bankId: 'bank-2s2p',
            bankTopology: 'series-parallel',
            bankSeries: 2,
            bankParallel: 2,
          },
        },
      ];
      const cmWarnings = renderHook(() => useLiveValidation(countMismatchNodes, [])).result.current;
      expect(cmWarnings.some((w) => w.ruleId === 'BANK-COUNT-MISMATCH' && w.type === 'critical')).toBe(true);

      // 4. declaration-mismatch (b1 sagt parallel, b2 sagt series in derselben bankId)
      const declMismatchNodes: Node[] = [
        {
          id: 'b1',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            label: 'Haus 1',
            capacity: 100,
            nominalVoltage: 12.8,
            role: 'house',
            bankId: 'bank-conflict',
            bankTopology: 'parallel',
          },
        },
        {
          id: 'b2',
          type: 'battery',
          position: { x: 120, y: 0 },
          data: {
            label: 'Haus 2',
            capacity: 100,
            nominalVoltage: 12.8,
            role: 'house',
            bankId: 'bank-conflict',
            bankTopology: 'series',
          },
        },
      ];
      const dmWarnings = renderHook(() => useLiveValidation(declMismatchNodes, [])).result.current;
      expect(dmWarnings.some((w) => w.ruleId === 'BANK-DECLARATION-MISMATCH' && w.type === 'critical')).toBe(
        true
      );
    });

    it('meldet falsche Polung an einpoligen DC-Bauteilen (Sicherung, Shunt, typisierte Busbar, Hauptschalter)', () => {
      const nodes: Node[] = [
        { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie', capacity: 100 } },
        {
          id: 'fuse',
          type: 'fuse',
          position: { x: 120, y: 0 },
          data: { label: 'Sicherung 30A', rating: 30 },
        },
        { id: 'shunt', type: 'shunt', position: { x: 120, y: 120 }, data: { label: 'SmartShunt' } },
        {
          id: 'bus-plus',
          type: 'busbar',
          position: { x: 240, y: 0 },
          data: { label: 'Plus-Schiene', polarity: 'plus' },
        },
        { id: 'sw', type: 'mainSwitch', position: { x: 240, y: 120 }, data: { label: 'Hauptschalter' } },
      ];
      const edges: Edge<CableEdgeData>[] = [
        // Minus an Sicherung (erwartet Plus)
        {
          id: 'e-fuse-minus',
          source: 'bat',
          target: 'fuse',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { length: 1, crossSection: 6 },
        },
        // Plus an Shunt (erwartet Minus)
        {
          id: 'e-shunt-plus',
          source: 'shunt',
          target: 'bat',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 1, crossSection: 16 },
        },
        // Minus an Plus-Sammelschiene
        {
          id: 'e-bus-minus',
          source: 'bat',
          target: 'bus-plus',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { length: 1, crossSection: 16 },
        },
        // Minus an Hauptschalter (erwartet Plus)
        {
          id: 'e-sw-minus',
          source: 'bat',
          target: 'sw',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { length: 1, crossSection: 16 },
        },
      ];
      const warnings = renderHook(() => useLiveValidation(nodes, edges)).result.current;
      const fuseWarn = warnings.find((w) => w.id === 'single-pole-mismatch-e-fuse-minus');
      const shuntWarn = warnings.find((w) => w.id === 'single-pole-mismatch-e-shunt-plus');
      const busWarn = warnings.find((w) => w.id === 'single-pole-mismatch-e-bus-minus');
      const swWarn = warnings.find((w) => w.id === 'single-pole-mismatch-e-sw-minus');

      expect(fuseWarn?.ruleId).toBe('ELE-012-single-pole-mismatch');
      expect(fuseWarn?.remedy).toContain('Plus-Pfad');
      expect(shuntWarn?.ruleId).toBe('ELE-012-single-pole-mismatch');
      expect(shuntWarn?.remedy).toContain('Minus-Rückleitung');
      expect(busWarn?.ruleId).toBe('ELE-012-single-pole-mismatch');
      expect(busWarn?.remedy).toContain('Sammelschiene');
      expect(swWarn?.ruleId).toBe('ELE-012-single-pole-mismatch');
      expect(swWarn?.remedy).toContain('Plus (+)');
    });
  });

  describe('Euro-6 D+ Ladebooster BFS über Zwischenbauteile (L1520-L1580)', () => {
    it('findet Starterbatterie über Zwischen-Sicherung/Sammelschiene und prüft Lichtmaschinen-Reserve', () => {
      const nodes: Node[] = [
        {
          id: 'starter',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            label: 'Starterbatterie Euro 6',
            role: 'starter',
            capacity: 90,
            nominalVoltage: 12,
            alternatorAmps: 110,
            vehicleBaseLoadAmps: 60,
            euro6SmartAlternator: true,
          },
        },
        {
          id: 'fuse-st',
          type: 'fuse',
          position: { x: 150, y: 0 },
          data: { label: 'Vorsicherung', rating: 80 },
        },
        {
          id: 'b2b',
          type: 'dcdcCharger',
          position: { x: 300, y: 0 },
          data: { label: 'Orion 50A', amps: 50, efficiency: 0.87, hasDPlus: false },
        },
        {
          id: 'house',
          type: 'battery',
          position: { x: 450, y: 0 },
          data: { label: 'LiFePO4', role: 'house', capacity: 200, nominalVoltage: 12.8 },
        },
        { id: 'pv', type: 'solar', position: { x: 150, y: 150 }, data: { label: 'Solar', watts: 200 } },
      ];
      const edges: Edge<CableEdgeData>[] = [
        {
          id: 'e-st-fuse',
          source: 'starter',
          target: 'fuse-st',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 1, crossSection: 16 },
        },
        {
          id: 'e-fuse-b2b',
          source: 'fuse-st',
          target: 'b2b',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 1, crossSection: 16 },
        },
        // Solar-Kante an Zwischenknoten muss von BFS übersprungen werden
        {
          id: 'e-pv-fuse',
          source: 'pv',
          target: 'fuse-st',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { edgeDomain: 'Solar', length: 1, crossSection: 4 },
        },
        {
          id: 'e-b2b-house',
          source: 'b2b',
          target: 'house',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 1, crossSection: 16 },
        },
      ];
      const warnings = renderHook(() => useLiveValidation(nodes, edges)).result.current;
      // 50 A / 0.87 ≈ 57.5 A > 50 A (110 - 60 A Lichtmaschinen-Reserve)
      expect(warnings.some((w) => w.id.includes('alternator') || w.ruleId?.includes('ALT'))).toBe(true);
    });
  });

  describe('Fixierte Routen & Eingabevertrag-Verletzungen (L1750-L1835)', () => {
    it('meldet I2/I3 Lock-Verletzungen, Contract-Verletzungen und alle ROUTE-LOCK-* Codes', () => {
      act(() => clearCableRoutes());
      publishCableRouteFinalValidation({
        status: 'INVALID',
        counts: {
          edgeNodeCollisions: 0,
          edgeEdgeOverlaps: 1,
          clearanceViolations: 1,
          lockedRouteViolations: 3,
        },
        violations: [
          {
            invariant: 'I2',
            edgeId: 'locked-1',
            otherId: 'other-edge',
            detail: 'Segment überdeckt other-edge.',
          },
          {
            invariant: 'I3',
            edgeId: 'untracked',
            otherId: 'locked-1',
            detail: 'Mindestabstand zu locked-1 unterschritten.',
          },
          {
            invariant: 'I1',
            edgeId: 'not-locked',
            otherId: 'obstacle',
            detail: 'Nicht fixierte Kante — darf keine Lock-Warnung auslösen.',
          },
        ],
        contractViolations: [
          {
            code: 'ROUTE-MISSING-NODE',
            edgeId: 'locked-1',
            nodeId: 'ghost-node',
            detail: 'Zielknoten ghost-node existiert nicht.',
          },
          {
            code: 'ROUTE-UNKNOWN-HANDLE',
            edgeId: 'locked-1',
            handleId: 'bad-handle',
            detail: 'Handle bad-handle fehlt.',
            remedy: 'Handle korrigieren.',
          },
          {
            code: 'ROUTE-OWN-NODE',
            edgeId: 'locked-1',
            detail: 'Layout-Vertrag (wird nicht als kritischer Planbefund doppelt gezählt).',
          },
        ],
        lockedRouteViolations: [
          {
            code: 'ROUTE-LOCK-MISSING',
            edgeId: 'locked-1',
            detail: 'Kein Wegpunktsnapshot gespeichert.',
          },
          {
            code: 'ROUTE-LOCK-GEOMETRY',
            edgeId: 'locked-2',
            detail: 'Geometrie verändert.',
          },
          {
            code: 'ROUTE-LOCK-INVALID',
            edgeId: 'locked-3',
            detail: 'Weg ungültig.',
          },
          {
            code: 'ROUTE-LOCK-MISSING',
            edgeId: 'unlocked-edge',
            detail: 'Nicht fixiert -> ignorieren.',
          },
        ],
        edgeCount: 3,
      });

      const nodes: Node[] = [
        { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { capacity: 100 } },
        { id: 'c1', type: 'consumer', position: { x: 200, y: 0 }, data: { watts: 60 } },
      ];
      const lockedData = {
        intent: 'locked' as const,
        locked: true,
        lockedWaypoints: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
        ],
      };
      const edges: Edge<CableEdgeData>[] = [
        { id: 'locked-1', source: 'bat', target: 'c1', data: lockedData },
        { id: 'locked-2', source: 'bat', target: 'c1', data: lockedData },
        { id: 'locked-3', source: 'bat', target: 'c1', data: lockedData },
        { id: 'unlocked-edge', source: 'bat', target: 'c1', data: {} },
      ];

      const warnings = renderHook(() => useLiveValidation(nodes, edges)).result.current;

      expect(warnings.find((w) => w.ruleId === 'ROUTE-LOCK-I2')?.type).toBe('critical');
      expect(warnings.find((w) => w.ruleId === 'ROUTE-LOCK-I3')?.type).toBe('warning');
      expect(warnings.some((w) => w.ruleId === 'ROUTE-LOCK-I1')).toBe(false);
      expect(warnings.find((w) => w.ruleId === 'ROUTE-MISSING-NODE')?.focusType).toBe('node');
      expect(warnings.find((w) => w.ruleId === 'ROUTE-UNKNOWN-HANDLE')?.remedy).toBe('Handle korrigieren.');
      expect(warnings.some((w) => w.ruleId === 'ROUTE-OWN-NODE')).toBe(false);
      expect(warnings.find((w) => w.id === 'ROUTE-LOCK-MISSING-locked-1')?.remedy).toContain(
        'Wegpunktsnapshot'
      );
      expect(warnings.find((w) => w.id === 'ROUTE-LOCK-GEOMETRY-locked-2')?.title).toContain('verändert');
      expect(warnings.find((w) => w.id === 'ROUTE-LOCK-INVALID-locked-3')?.title).toContain('ungültig');
      expect(warnings.some((w) => w.id === 'ROUTE-LOCK-MISSING-unlocked-edge')).toBe(false);

      act(() => clearCableRoutes());
    });
  });

  describe('Sammelschienen- & Shunt-Belastbarkeit (AMP-010, AMP-011)', () => {
    it('meldet unbekannten Nennstrom, unbestimmten Strom und Überlast an Sammelschiene und Shunt', () => {
      const nodes: Node[] = [
        { id: 'bat', type: 'battery', position: { x: 0, y: 0 }, data: { label: 'Batterie', capacity: 200 } },
        // Busbars: fehlendes/ungültiges Rating, unbestimmter Strom, Überlast
        {
          id: 'bus-no-rating',
          type: 'busbar',
          position: { x: 100, y: 0 },
          data: { label: 'Schiene A', rating: 'abc' },
        },
        {
          id: 'bus-no-current',
          type: 'busbar',
          position: { x: 100, y: 80 },
          data: { label: 'Schiene B', rating: 100 },
        },
        {
          id: 'bus-over',
          type: 'busbar',
          position: { x: 100, y: 160 },
          data: { label: 'Schiene C', rating: 50 },
        },
        // Shunts: fehlendes Rating, unbestimmter Strom, Überlast
        { id: 'shunt-no-rating', type: 'shunt', position: { x: 200, y: 0 }, data: { label: 'Shunt A' } },
        {
          id: 'shunt-no-current',
          type: 'shunt',
          position: { x: 200, y: 80 },
          data: { label: 'Shunt B', rating: 100 },
        },
        {
          id: 'shunt-over',
          type: 'shunt',
          position: { x: 200, y: 160 },
          data: { label: 'Shunt C', rating: 50 },
        },
        // Verbraucher: einmal ohne Leistungsangabe, einmal 1200 W (100 A @ 12 V)
        { id: 'load-unknown', type: 'consumer', position: { x: 320, y: 80 }, data: { label: 'Unbekannt' } },
        {
          id: 'load-heavy',
          type: 'consumer',
          position: { x: 320, y: 160 },
          data: { label: 'Großlast', watts: 1200 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        {
          id: 'e-b-u1',
          source: 'bat',
          target: 'bus-no-current',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 1, crossSection: 16 },
        },
        {
          id: 'e-b-u2',
          source: 'bus-no-current',
          target: 'load-unknown',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 1, crossSection: 6 },
        },
        {
          id: 'e-b-o1',
          source: 'bat',
          target: 'bus-over',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 1, crossSection: 35 },
        },
        {
          id: 'e-b-o2',
          source: 'bus-over',
          target: 'load-heavy',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 1, crossSection: 35 },
        },
        {
          id: 'e-s-u1',
          source: 'load-unknown',
          target: 'shunt-no-current',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { length: 1, crossSection: 6 },
        },
        {
          id: 'e-s-u2',
          source: 'shunt-no-current',
          target: 'bat',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { length: 1, crossSection: 16 },
        },
        {
          id: 'e-s-o1',
          source: 'load-heavy',
          target: 'shunt-over',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { length: 1, crossSection: 35 },
        },
        {
          id: 'e-s-o2',
          source: 'shunt-over',
          target: 'bat',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { length: 1, crossSection: 35 },
        },
      ];

      const warnings = validateWithRealReport(nodes, edges);

      expect(
        warnings.find((w) => w.ruleId === 'AMP-010-busbar-ampacity' && w.focusId === 'bus-no-rating')
      ).toEqual(
        expect.objectContaining({
          ruleId: 'AMP-010-busbar-ampacity',
          focusId: 'bus-no-rating',
          type: 'info',
          status: 'incomplete',
          unverified: true,
        })
      );
      expect(
        warnings.find((w) => w.ruleId === 'AMP-010-busbar-ampacity' && w.focusId === 'bus-no-current')
      ).toEqual(
        expect.objectContaining({
          ruleId: 'AMP-010-busbar-ampacity',
          focusId: 'bus-no-current',
          type: 'info',
          status: 'incomplete',
          unverified: true,
        })
      );
      expect(
        warnings.find((w) => w.ruleId === 'AMP-010-busbar-ampacity' && w.focusId === 'bus-over')
      ).toEqual(
        expect.objectContaining({
          ruleId: 'AMP-010-busbar-ampacity',
          focusId: 'bus-over',
          type: 'warning',
          status: 'violated',
        })
      );

      expect(
        warnings.find((w) => w.ruleId === 'AMP-011-shunt-ampacity' && w.focusId === 'shunt-no-rating')
      ).toEqual(
        expect.objectContaining({
          ruleId: 'AMP-011-shunt-ampacity',
          focusId: 'shunt-no-rating',
          type: 'info',
          status: 'incomplete',
          unverified: true,
        })
      );
      expect(
        warnings.find((w) => w.ruleId === 'AMP-011-shunt-ampacity' && w.focusId === 'shunt-no-current')
      ).toEqual(
        expect.objectContaining({
          ruleId: 'AMP-011-shunt-ampacity',
          focusId: 'shunt-no-current',
          type: 'info',
          status: 'incomplete',
          unverified: true,
        })
      );
      expect(
        warnings.find((w) => w.ruleId === 'AMP-011-shunt-ampacity' && w.focusId === 'shunt-over')
      ).toEqual(
        expect.objectContaining({
          ruleId: 'AMP-011-shunt-ampacity',
          focusId: 'shunt-over',
          type: 'warning',
          status: 'violated',
        })
      );
    });

    it('erzeugt keine falsche AMP-010-Überlastwarnung an einer bestandenen zweipoligen Sammelschiene (role: dual)', () => {
      // 960 W @ 12 V = 80 A auf Plus- UND Minus-Schiene gleichzeitig.
      // Nennstrom pro Schiene: 100 A -> 80 A <= 100 A (bestanden).
      // Der frühere Duplikat-Block summierte Plus + Minus (160 A > 100 A) fälschlich zu einer Überlast.
      const nodes: Node[] = [
        {
          id: 'bat',
          type: 'battery',
          position: { x: 0, y: 0 },
          data: {
            label: 'Aufbaubatterie',
            capacity: 200,
            chemistry: 'LiFePO4',
            nominalVoltage: 12,
            role: 'house',
          },
        },
        {
          id: 'bus-dual',
          type: 'busbar',
          position: { x: 200, y: 0 },
          data: { label: 'Doppel-Sammelschiene 100 A', role: 'dual', rating: 100 },
        },
        {
          id: 'load-80a',
          type: 'consumer',
          position: { x: 400, y: 0 },
          data: { label: 'Großverbraucher 80 A', watts: 960 },
        },
      ];
      const edges: Edge<CableEdgeData>[] = [
        {
          id: 'e-bat-plus',
          source: 'bat',
          target: 'bus-dual',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 1, crossSection: 35, fuseSize: 100 },
        },
        {
          id: 'e-load-plus',
          source: 'bus-dual',
          target: 'load-80a',
          sourceHandle: 'plus',
          targetHandle: 'plus',
          data: { length: 1, crossSection: 35, fuseSize: 100 },
        },
        {
          id: 'e-load-minus',
          source: 'load-80a',
          target: 'bus-dual',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { length: 1, crossSection: 35 },
        },
        {
          id: 'e-bat-minus',
          source: 'bus-dual',
          target: 'bat',
          sourceHandle: 'minus',
          targetHandle: 'minus',
          data: { length: 1, crossSection: 35 },
        },
      ];

      const warnings = validateWithRealReport(nodes, edges);
      expect(
        warnings.filter((w) => w.ruleId === 'AMP-010-busbar-ampacity' && w.focusId === 'bus-dual')
      ).toHaveLength(0);
    });
  });
});
