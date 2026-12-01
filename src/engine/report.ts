import { ASSUMPTIONS, DispatchResult, BalancingAction, pad, round, telemetry, FEEDERS } from './ghanaGrid';

export interface ReportInput {
  scenarioName: string | null;
  result: DispatchResult;
  hour: number;
  actions: BalancingAction[];
}

export function buildReport({ scenarioName, result: r, hour, actions }: ReportInput) {
  return {
    tool: 'AccraPulse',
    scenario: scenarioName ?? 'Custom',
    feeder: { id: r.feeder.id, name: r.feeder.name, city: r.feeder.city, outageRisk: r.feeder.outageRisk },
    inputs: r.params,
    assumptions: ASSUMPTIONS,
    results: {
      gensetRatedKW: r.gensetRatedKW,
      dieselBaselineL: round(r.dieselBaselineL, 1),
      dieselHybridL: round(r.dieselHybridL, 1),
      dieselSavedL: round(r.dieselSavedL, 1),
      ghsSaved: round(r.ghsSaved),
      fuelSavedGHS: round(r.fuelSavedGHS),
      tariffSavedGHS: round(r.tariffSavedGHS),
      gridChargeCostGHS: round(r.gridChargeCostGHS),
      co2AvoidedKg: round(r.co2AvoidedKg),
      criticalUptimePct: round(r.criticalUptimePct, 1),
      baselineCriticalUptimePct: round(r.baselineCriticalUptimePct, 1),
      solarBessAutonomyPct: round(r.solarBessAutonomyPct, 1),
      autonomyHours: r.autonomyHours,
      capexGHS: round(r.capexGHS),
      annualSavingsGHS: round(r.annualSavingsGHS),
      paybackYears: r.paybackYears === null ? null : round(r.paybackYears, 1),
      warnings: r.warnings,
    },
    hourly: r.hours.map((h) => ({
      hour: h.hour, gridOn: h.gridOn, demandKW: round(h.totalDemand, 1), pvKW: round(h.pvKW, 1),
      battDischargeKW: round(h.battDischarge, 1), dieselKW: round(h.dieselKW, 1),
      unservedKW: round(h.totalUnserved, 1), socPct: round(h.socPct, 1),
    })),
    network: { hour, feeders: FEEDERS.map((f) => telemetry(f, hour)), recommendations: actions },
  };
}

export const toJSON = (i: ReportInput): string => JSON.stringify(buildReport(i), null, 2);

export function toMarkdown(i: ReportInput): string {
  const b = buildReport(i);
  const r = b.results;
  const p = b.inputs;
  const L: string[] = [];
  L.push(`# AccraPulse Resilience Report — ${b.scenario}`, '');
  L.push(`**Feeder:** ${b.feeder.name} (${b.feeder.city}) · outage-risk index ${b.feeder.outageRisk.toFixed(2)}`, '');
  L.push('## Configuration', '');
  L.push(`- Solar PV: **${p.solarKWp} kWp**`, `- LFP battery: **${p.batteryKWh} kWh**`);
  L.push(`- Outage: **${p.outageHours} h** starting ${pad(p.outageStart)}:00`);
  L.push(`- Diesel on site: ${p.dieselTankL} L (genset ${r.gensetRatedKW} kW${p.dieselServesCommercial ? ', serves SME tier' : ', critical + essential only'})`, '');
  L.push('## Results', '', '| Metric | Value |', '|---|---|');
  L.push(`| Critical-load uptime | ${r.criticalUptimePct}% (diesel-only baseline ${r.baselineCriticalUptimePct}%) |`);
  L.push(`| Solar+BESS autonomy (no diesel) | ${r.solarBessAutonomyPct}% · ${r.autonomyHours} h |`);
  L.push(`| Diesel burned | ${r.dieselHybridL} L vs ${r.dieselBaselineL} L baseline |`);
  L.push(`| Diesel saved | **${r.dieselSavedL} L** |`);
  L.push(`| Net saving per outage day | **GHS ${r.ghsSaved.toLocaleString('en-GH')}** (fuel ${r.fuelSavedGHS}, tariff ${r.tariffSavedGHS}, grid-charge −${r.gridChargeCostGHS}) |`);
  L.push(`| CO₂ avoided | ${r.co2AvoidedKg} kg |`);
  L.push(`| Capex | GHS ${r.capexGHS.toLocaleString('en-GH')} |`);
  L.push(`| Annual savings | GHS ${r.annualSavingsGHS.toLocaleString('en-GH')} |`);
  L.push(`| Simple payback | ${r.paybackYears === null ? 'n/a' : r.paybackYears + ' years'} |`, '');
  if (r.warnings.length) L.push('## Warnings', '', ...r.warnings.map((w) => `- ${w}`), '');
  L.push(`## Network recommendations at ${pad(b.network.hour)}:00`, '');
  if (b.network.recommendations.length === 0) L.push('_No actions required._');
  for (const a of b.network.recommendations) L.push(`- **[${a.severity.toUpperCase()}] ${a.title}** — ${a.detail}`);
  L.push('', '## Hourly dispatch (kW)', '', '| Hour | Grid | Demand | PV | Battery | Diesel | Unserved | SoC % |', '|---|---|---|---|---|---|---|---|');
  for (const h of b.hourly) {
    L.push(`| ${pad(h.hour)}:00 | ${h.gridOn ? 'on' : 'OUT'} | ${h.demandKW} | ${h.pvKW} | ${h.battDischargeKW} | ${h.dieselKW} | ${h.unservedKW} | ${h.socPct} |`);
  }
  L.push('', '_Planning-grade figures with stated assumptions; validate with site survey and ECG/PURC tariffs before procurement._');
  return L.join('\n');
}
