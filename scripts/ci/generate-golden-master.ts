#!/usr/bin/env node
/**
 * Adapter für die bestehende eingefrorene knownPlans-Referenz, KEIN Recapture.
 * --plan=simple|camper|solar|inverter|acdc|complex --output=baseline.json
 * Historische A–D-Zustände existieren nicht; nur E wird vergleichbar exportiert.
 */
import { diagnosticArgs, writeDiagnostic } from './diagnosticPlan';
import { readFrozenDiagnostic } from './frozenDiagnostic';

try {
  const { planId, outputPath } = diagnosticArgs('golden-master/baseline.json');
  writeDiagnostic(outputPath, readFrozenDiagnostic(planId));
  console.log(`E-Referenz für ${planId} aus unverändertem knownPlans-Fixture: ${outputPath}`);
} catch (error) {
  console.error('Eingefrorene Routing-Referenz nicht lesbar:', error);
  process.exitCode = 2;
}
