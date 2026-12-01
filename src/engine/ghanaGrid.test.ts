import { describe, expect, it } from 'vitest';
import {
  ASSUMPTIONS, FEEDERS, SCENARIOS, DispatchParams, feederStatus, getFeeder, inOutage,
  linkFlows, pvProfile, recommendBalancing, simulate, telemetry,
} from './ghanaGrid';
import { buildReport, toMarkdown } from './report';

const base = (over: Partial<DispatchParams> = {}): DispatchParams => ({ ...SCENARIOS[1].params, ...over });
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe('feeder model', () => {
  it('defines the six Ghana feeder zones with valid parameters', () => {
    expect(FEEDERS.map((f) => f.name)).toEqual([
      'Makola Market', 'Ridge Hospital Corridor', 'Tema Industrial', 'Legon Campus', 'Kumasi Adum', 'Takoradi Port',
    ]);
    for (const f of FEEDERS) {
      expect(f.peakKW).toBeLessThan(f.capacityKW);
      expect(f.outageRisk).toBeGreaterThan(0);
      expect(f.outageRisk).toBeLessThanOrEqual(1);
    }
    expect(getFeeder('ridge').criticalPriority).toBe(1);
  });

  it('is deterministic and reports shed status inside the shedding window', () => {
    const f = getFeeder('makola');
    expect(feederStatus(f, 18)).toBe('shed');
    expect(feederStatus(f, 17)).toBe('at-risk');
    expect(feederStatus(f, 12)).toBe('energised');
    expect(telemetry(f, 20)).toEqual(telemetry(f, 20));
    expect(telemetry(f, 20).servedKW).toBe(0);
  });
});

describe('solar & outage windows', () => {
  it('PV daily energy equals kWp × site yield and is zero at night', () => {
    const pv = pvProfile(100, 4.6);
    expect(sum(pv)).toBeCloseTo(460, 6);
    expect(pv[0]).toBe(0);
    expect(pv[23]).toBe(0);
    expect(pv[12]).toBeGreaterThan(pv[8]);
  });

  it('handles outage windows that wrap past midnight', () => {
    expect(inOutage(2, 22, 6)).toBe(true);
    expect(inOutage(4, 22, 6)).toBe(false);
    expect(inOutage(5, 0, 24)).toBe(true);
    expect(inOutage(5, 3, 0)).toBe(false);
  });
});

describe('dispatch energy balance', () => {
  it.each(SCENARIOS)('balances load and PV every hour: $name', (s) => {
    const r = simulate(s.params);
    for (const h of r.hours) {
      const supplied = h.gridToLoad + h.pvToLoad + h.battDischarge + h.dieselKW + h.totalUnserved;
      expect(supplied).toBeCloseTo(h.totalDemand, 6);
      expect(h.pvToLoad + h.pvToBattery + h.curtailed).toBeCloseTo(h.pvKW, 6);
      expect(h.socPct).toBeGreaterThanOrEqual(ASSUMPTIONS.batteryMinSoc * 100 - 1e-6);
      expect(h.socPct).toBeLessThanOrEqual(100 + 1e-6);
    }
  });

  it('conserves battery energy across the steady-state day (net ≈ 0 with round-trip losses)', () => {
    const r = simulate(base());
    const eff = Math.sqrt(ASSUMPTIONS.batteryRoundTrip);
    const stored = sum(r.hours.map((h) => (h.pvToBattery + h.gridCharge) * eff - h.battDischarge / eff));
    expect(Math.abs(stored)).toBeLessThan(1e-6);
  });

  it('never grid-serves load or runs diesel when the grid is down / up respectively', () => {
    const r = simulate(base());
    for (const h of r.hours) {
      if (!h.gridOn) { expect(h.gridToLoad).toBe(0); expect(h.gridCharge).toBe(0); }
      else expect(h.dieselKW).toBe(0);
    }
  });
});

describe('diesel displacement & savings', () => {
  it('saves diesel versus a diesel-only baseline and never burns more', () => {
    const r = simulate(base());
    expect(r.dieselSavedL).toBeGreaterThan(0);
    expect(r.dieselHybridL).toBeLessThan(r.dieselBaselineL);
    expect(r.dieselSavedL).toBeCloseTo(r.dieselBaselineL - r.dieselHybridL, 9);
  });

  it('prices savings in GHS from fuel, tariff offset and grid-charge cost', () => {
    const r = simulate(SCENARIOS[2].params);
    expect(r.fuelSavedGHS).toBeCloseTo(r.dieselSavedL * ASSUMPTIONS.dieselGHSPerL, 6);
    expect(r.ghsSaved).toBeCloseTo(r.fuelSavedGHS + r.tariffSavedGHS - r.gridChargeCostGHS, 6);
    expect(r.ghsSaved).toBeGreaterThan(0);
    expect(r.co2AvoidedKg).toBeGreaterThan(r.dieselSavedL * ASSUMPTIONS.co2KgPerLDiesel * 0.5);
  });

  it('more battery and solar never reduce diesel savings', () => {
    const small = simulate(base({ solarKWp: 20, batteryKWh: 50 }));
    const large = simulate(base({ solarKWp: 120, batteryKWh: 400 }));
    expect(large.dieselSavedL).toBeGreaterThanOrEqual(small.dieselSavedL);
  });
});

describe('critical-load uptime', () => {
  it('reaches 100% for the cold-chain scenario and beats a fuel-limited baseline', () => {
    const r = simulate(base());
    expect(r.criticalUptimePct).toBeGreaterThanOrEqual(99.9);
    expect(r.criticalUptimePct).toBeGreaterThan(r.baselineCriticalUptimePct);
  });

  it('reports autonomy hours bounded by the outage length', () => {
    const r = simulate(base({ outageHours: 6 }));
    expect(r.autonomyHours).toBeLessThanOrEqual(6);
    expect(r.solarBessAutonomyPct).toBeLessThanOrEqual(100);
  });
});

describe('edge cases', () => {
  it('handles zero outage: 100% uptime, no diesel, no unserved energy', () => {
    const r = simulate(base({ outageHours: 0 }));
    expect(r.criticalUptimePct).toBe(100);
    expect(r.dieselHybridL).toBe(0);
    expect(r.unservedKWh).toBe(0);
  });

  it('handles no assets and no fuel: loads drop and a warning is raised', () => {
    const r = simulate(base({ solarKWp: 0, batteryKWh: 0, dieselTankL: 0 }));
    expect(r.criticalUptimePct).toBe(0);
    expect(r.paybackYears).toBeNull();
    expect(r.warnings.length).toBeGreaterThan(0);
  });

  it('handles a full 24 h outage and clamps out-of-range inputs', () => {
    const r = simulate(base({ outageHours: 99, solarKWp: -5, batteryKWh: -1 }));
    expect(r.params.outageHours).toBe(24);
    expect(r.params.solarKWp).toBe(0);
    expect(r.hours.every((h) => !h.gridOn)).toBe(true);
  });

  it('limits diesel by the fuel tank', () => {
    const r = simulate(base({ solarKWp: 0, batteryKWh: 0, dieselTankL: 25 }));
    expect(r.dieselHybridL).toBeLessThanOrEqual(25 + 1e-9);
    expect(r.unservedKWh).toBeGreaterThan(0);
  });
});

describe('balancing, flows and reports', () => {
  it('proposes a tie transfer to a shed feeder and flows reflect it', () => {
    // 18:00 → Makola is in shed; Ridge/Tema energised ties with headroom.
    const actions = recommendBalancing(18);
    const t = actions.find((a) => a.kind === 'transfer' && a.to === 'makola');
    expect(t).toBeDefined();
    expect(t!.kW).toBeGreaterThan(0);
    const flows = linkFlows(18, actions);
    expect(flows.some((l) => l.linkId.startsWith('tie:') && l.kW > 0)).toBe(true);
    expect(actions.some((a) => a.kind === 'protect')).toBe(true);
  });

  it('builds JSON and Markdown reports that carry the key metrics', () => {
    const result = simulate(SCENARIOS[0].params);
    const input = { scenarioName: SCENARIOS[0].name, result, hour: 18, actions: recommendBalancing(18) };
    const json = buildReport(input);
    expect(json.results.dieselSavedL).toBeCloseTo(result.dieselSavedL, 0);
    expect(json.hourly).toHaveLength(24);
    const md = toMarkdown(input);
    expect(md).toContain('Evening Peak Feeder Stress');
    expect(md).toContain('Critical-load uptime');
  });
});
