/**
 * AccraPulse — deterministic Ghana feeder & microgrid dispatch engine.
 *
 * Everything here is pure and deterministic: same inputs → same outputs.
 * Feeder figures are illustrative planning values modelled on publicly
 * described ECG/GRIDCo network structure (not live SCADA data).
 */

// ───────────────────────────── Assumptions ─────────────────────────────
export const ASSUMPTIONS = {
  /** Non-residential ECG tariff, GHS per kWh (planning assumption, PURC band). */
  tariffGHSPerKWh: 2.4,
  /** Pump price of diesel, GHS per litre (planning assumption). */
  dieselGHSPerL: 14.5,
  /** Genset Willans-line: no-load fuel, L per hour per kW rated. */
  gensetNoLoadLPerHPerKW: 0.0845,
  /** Genset Willans-line: marginal fuel, L per kWh generated. */
  gensetLPerKWh: 0.246,
  /** Combustion emission factor of diesel, kg CO2 per litre. */
  co2KgPerLDiesel: 2.68,
  /** Ghana grid emission factor, kg CO2 per kWh (planning assumption). */
  gridCo2KgPerKWh: 0.37,
  /** LFP round-trip efficiency (split equally charge/discharge). */
  batteryRoundTrip: 0.92,
  /** Minimum state of charge (fraction of nominal) — LFP depth-of-discharge floor. */
  batteryMinSoc: 0.1,
  /** Pre-outage grid top-up target (fraction of nominal capacity). */
  batteryReserveSoc: 0.8,
  /** Minimum floor for the commercial tier (fraction); a look-ahead reserve may raise it. */
  commercialSocFloor: 0.35,
  /** Max battery power as C-rate. */
  batteryCRate: 0.5,
  /** Installed cost, USD per kWp PV and USD per kWh LFP (turnkey, planning). */
  capexUSDPerKWp: 650,
  capexUSDPerKWh: 330,
  /** GHS per USD (planning assumption). */
  ghsPerUSD: 12.5,
  /** Genset sizing margin over peak served load. */
  gensetMargin: 1.25,
} as const;

// ───────────────────────────── Types ─────────────────────────────
export type Tier = 'critical' | 'essential' | 'commercial';
export const TIERS: Tier[] = ['critical', 'essential', 'commercial'];
export const TIER_LABEL: Record<Tier, string> = {
  critical: 'Critical (clinic / cold-chain)',
  essential: 'Essential (school / lab)',
  commercial: 'Commercial (SME)',
};

export type ShapeName = 'evening' | 'market' | 'hospital' | 'industrial' | 'campus';
export type FeederStatus = 'energised' | 'at-risk' | 'shed';

export interface Feeder {
  id: string;
  name: string;
  city: 'Accra' | 'Kumasi' | 'Takoradi' | 'Tema';
  bsp: string;
  peakKW: number;
  capacityKW: number;
  /** 0..1 outage-risk index (frequency × duration of load-shedding). */
  outageRisk: number;
  /** 1 (protect first) .. 5. */
  criticalPriority: 1 | 2 | 3 | 4 | 5;
  /** Local rotational load-shedding window start hour and length (hours). */
  shedStart: number;
  shedHours: number;
  /** Feeder-level demand shape. */
  shape: ShapeName;
  /** Installed peak kW of the facility cluster that the microgrid would protect. */
  tiers: Record<Tier, number>;
  tierShapes: Record<Tier, ShapeName>;
  /** Specific PV yield, kWh/kWp/day (site assumption). */
  pvYield: number;
  /** Estimated outage days per year used in payback maths. */
  outageDaysPerYear: number;
  /** Adjacent feeders with a switchable tie. */
  ties: string[];
  blurb: string;
}

const SHAPES: Record<ShapeName, number[]> = {
  evening: [.52,.48,.45,.44,.46,.52,.62,.70,.72,.70,.68,.68,.69,.68,.67,.69,.76,.88,1.0,.98,.90,.78,.65,.57],
  market: [.30,.27,.25,.25,.28,.40,.60,.80,.92,1.0,1.0,.98,.96,.95,.93,.92,.90,.88,.85,.70,.50,.40,.35,.32],
  hospital: [.70,.68,.66,.66,.68,.72,.80,.90,.97,1.0,1.0,.99,.97,.97,.96,.95,.93,.92,.94,.92,.88,.82,.76,.72],
  industrial: [.72,.70,.70,.70,.72,.78,.88,.97,1.0,1.0,.99,.98,.95,.97,.99,1.0,.97,.90,.84,.80,.78,.76,.75,.73],
  campus: [.35,.32,.30,.30,.32,.40,.55,.78,.95,1.0,1.0,.97,.92,.94,.96,.92,.85,.80,.85,.88,.80,.65,.50,.40],
};

export const FEEDERS: Feeder[] = [
  {
    id: 'makola', name: 'Makola Market', city: 'Accra', bsp: 'bsp-achimota',
    peakKW: 5400, capacityKW: 6300, outageRisk: 0.82, criticalPriority: 3,
    shedStart: 18, shedHours: 5, shape: 'market',
    tiers: { critical: 40, essential: 20, commercial: 220 },
    tierShapes: { critical: 'hospital', essential: 'campus', commercial: 'market' },
    pvYield: 4.6, outageDaysPerYear: 82, ties: ['ridge', 'tema'],
    blurb: 'Dense traders, cold stalls and a polyclinic on an overloaded 11 kV feeder; frequent evening shedding.',
  },
  {
    id: 'ridge', name: 'Ridge Hospital Corridor', city: 'Accra', bsp: 'bsp-achimota',
    peakKW: 4200, capacityKW: 6000, outageRisk: 0.38, criticalPriority: 1,
    shedStart: 22, shedHours: 3, shape: 'hospital',
    tiers: { critical: 120, essential: 25, commercial: 40 },
    tierShapes: { critical: 'hospital', essential: 'campus', commercial: 'market' },
    pvYield: 4.6, outageDaysPerYear: 38, ties: ['makola', 'legon'],
    blurb: 'Teaching-hospital corridor: theatres, ICU, blood bank and vaccine cold-chain. Shed-exempt in policy, still hit by faults.',
  },
  {
    id: 'tema', name: 'Tema Industrial', city: 'Tema', bsp: 'bsp-tema',
    peakKW: 11800, capacityKW: 14000, outageRisk: 0.55, criticalPriority: 2,
    shedStart: 13, shedHours: 4, shape: 'industrial',
    tiers: { critical: 60, essential: 30, commercial: 260 },
    tierShapes: { critical: 'hospital', essential: 'campus', commercial: 'industrial' },
    pvYield: 4.7, outageDaysPerYear: 55, ties: ['makola'],
    blurb: 'Two-shift light industry and cold stores; large diesel footprint and long thermal start-up losses.',
  },
  {
    id: 'legon', name: 'Legon Campus', city: 'Accra', bsp: 'bsp-achimota',
    peakKW: 3600, capacityKW: 5000, outageRisk: 0.47, criticalPriority: 2,
    shedStart: 20, shedHours: 4, shape: 'campus',
    tiers: { critical: 70, essential: 180, commercial: 50 },
    tierShapes: { critical: 'hospital', essential: 'campus', commercial: 'market' },
    pvYield: 4.6, outageDaysPerYear: 47, ties: ['ridge'],
    blurb: 'Campus health centre, labs, lecture halls and halls of residence on a meshed 11 kV network.',
  },
  {
    id: 'adum', name: 'Kumasi Adum', city: 'Kumasi', bsp: 'bsp-kumasi',
    peakKW: 5100, capacityKW: 5800, outageRisk: 0.74, criticalPriority: 3,
    shedStart: 17, shedHours: 6, shape: 'evening',
    tiers: { critical: 55, essential: 40, commercial: 190 },
    tierShapes: { critical: 'hospital', essential: 'campus', commercial: 'evening' },
    pvYield: 4.3, outageDaysPerYear: 74, ties: [],
    blurb: 'Adum retail core and clinics with a strong 18:00–21:00 peak and little tie capacity.',
  },
  {
    id: 'takoradi', name: 'Takoradi Port', city: 'Takoradi', bsp: 'bsp-takoradi',
    peakKW: 6200, capacityKW: 8000, outageRisk: 0.61, criticalPriority: 2,
    shedStart: 10, shedHours: 4, shape: 'industrial',
    tiers: { critical: 40, essential: 35, commercial: 120 },
    tierShapes: { critical: 'hospital', essential: 'campus', commercial: 'industrial' },
    pvYield: 4.4, outageDaysPerYear: 61, ties: [],
    blurb: 'Port logistics, reefer yards and a port clinic near the Aboadze thermal complex.',
  },
];

export const getFeeder = (id: string): Feeder => {
  const f = FEEDERS.find((x) => x.id === id);
  if (!f) throw new Error(`Unknown feeder: ${id}`);
  return f;
};

export const shapeAt = (shape: ShapeName, hour: number): number => SHAPES[shape][((hour % 24) + 24) % 24];

// ───────────────────────────── Feeder telemetry ─────────────────────────────
export function feederStatus(f: Feeder, hour: number): FeederStatus {
  const h = ((hour % 24) + 24) % 24;
  const into = (h - f.shedStart + 24) % 24;
  if (into < f.shedHours) return 'shed';
  const toStart = (f.shedStart - h + 24) % 24;
  if (toStart === 1) return 'at-risk';
  return 'energised';
}

export interface Telemetry {
  feederId: string;
  hour: number;
  status: FeederStatus;
  demandKW: number;
  servedKW: number;
  shedKW: number;
  loadingPct: number;
  voltagePu: number;
  frequencyHz: number;
  powerFactor: number;
}

export function telemetry(f: Feeder, hour: number): Telemetry {
  const h = ((hour % 24) + 24) % 24;
  const status = feederStatus(f, h);
  const demandKW = Math.round(f.peakKW * shapeAt(f.shape, h));
  const shedKW = status === 'shed' ? demandKW : 0;
  const servedKW = demandKW - shedKW;
  const idx = FEEDERS.findIndex((x) => x.id === f.id);
  const loading = servedKW / f.capacityKW;
  const voltagePu = status === 'shed' ? 0 : round(1.02 - 0.075 * loading * loading - 0.006 * Math.abs(Math.sin(h * 0.9 + idx)), 3);
  const frequencyHz = status === 'shed' ? 0 : round(50 + 0.09 * Math.sin(h * 1.7 + idx * 2.1) - 0.05 * loading, 2);
  return {
    feederId: f.id, hour: h, status, demandKW, servedKW, shedKW,
    loadingPct: round((demandKW / f.capacityKW) * 100, 1),
    voltagePu, frequencyHz,
    powerFactor: status === 'shed' ? 0 : round(0.9 + 0.06 * (1 - Math.abs(Math.sin(h / 4 + idx))), 2),
  };
}

// ───────────────────────────── Topology ─────────────────────────────
export interface GridNode {
  id: string;
  label: string;
  kind: 'generation' | 'bsp' | 'feeder';
  x: number;
  y: number;
  detail?: string;
}
export interface GridLink {
  id: string;
  from: string;
  to: string;
  kind: 'backbone' | 'feeder' | 'tie';
}

export const GENERATION: GridNode[] = [
  { id: 'akosombo', label: 'Akosombo', kind: 'generation', x: 640, y: 118, detail: 'Hydro · Volta River' },
  { id: 'bui', label: 'Bui', kind: 'generation', x: 300, y: 70, detail: 'Hydro · Black Volta' },
  { id: 'aboadze', label: 'Aboadze', kind: 'generation', x: 110, y: 330, detail: 'Thermal · Takoradi' },
];
export const BSPS: GridNode[] = [
  { id: 'bsp-kumasi', label: 'Kumasi BSP', kind: 'bsp', x: 330, y: 180 },
  { id: 'bsp-achimota', label: 'Achimota BSP', kind: 'bsp', x: 470, y: 310 },
  { id: 'bsp-tema', label: 'Tema BSP', kind: 'bsp', x: 620, y: 300 },
  { id: 'bsp-takoradi', label: 'Takoradi BSP', kind: 'bsp', x: 190, y: 370 },
];
const FEEDER_POS: Record<string, { x: number; y: number }> = {
  makola: { x: 520, y: 400 },
  ridge: { x: 430, y: 430 },
  legon: { x: 380, y: 345 },
  tema: { x: 690, y: 395 },
  adum: { x: 360, y: 255 },
  takoradi: { x: 210, y: 450 },
};
export const FEEDER_NODES: GridNode[] = FEEDERS.map((f) => ({
  id: f.id, label: f.name, kind: 'feeder', ...FEEDER_POS[f.id], detail: f.city,
}));
export const NODES: GridNode[] = [...GENERATION, ...BSPS, ...FEEDER_NODES];

/** Share of each BSP's demand sourced from each generation node. */
export const SUPPLY: Record<string, Array<{ from: string; share: number }>> = {
  'bsp-tema': [{ from: 'akosombo', share: 1 }],
  'bsp-achimota': [{ from: 'akosombo', share: 0.6 }, { from: 'aboadze', share: 0.4 }],
  'bsp-kumasi': [{ from: 'bui', share: 0.45 }, { from: 'akosombo', share: 0.55 }],
  'bsp-takoradi': [{ from: 'aboadze', share: 1 }],
};

export const LINKS: GridLink[] = [
  ...Object.entries(SUPPLY).flatMap(([bsp, srcs]) =>
    srcs.map((s) => ({ id: `${s.from}->${bsp}`, from: s.from, to: bsp, kind: 'backbone' as const }))),
  ...FEEDERS.map((f) => ({ id: `${f.bsp}->${f.id}`, from: f.bsp, to: f.id, kind: 'feeder' as const })),
  { id: 'tie:ridge-makola', from: 'ridge', to: 'makola', kind: 'tie' },
  { id: 'tie:legon-ridge', from: 'legon', to: 'ridge', kind: 'tie' },
  { id: 'tie:tema-makola', from: 'tema', to: 'makola', kind: 'tie' },
];

export interface LinkFlow { linkId: string; kW: number; loadingPct: number; }

/** Power-flow on every link at an hour; tie flows come from the balancing plan. */
export function linkFlows(hour: number, plan: BalancingAction[] = []): LinkFlow[] {
  const tel = Object.fromEntries(FEEDERS.map((f) => [f.id, telemetry(f, hour)]));
  const bspLoad: Record<string, number> = {};
  for (const f of FEEDERS) bspLoad[f.bsp] = (bspLoad[f.bsp] ?? 0) + tel[f.id].servedKW;
  return LINKS.map((l) => {
    let kW = 0;
    let cap = 1;
    if (l.kind === 'feeder') {
      kW = tel[l.to].servedKW; cap = getFeeder(l.to).capacityKW;
    } else if (l.kind === 'backbone') {
      const share = SUPPLY[l.to].find((s) => s.from === l.from)!.share;
      kW = bspLoad[l.to] * share; cap = Math.max(bspLoad[l.to] * 1.6, 1);
    } else {
      const a = plan.find((p) => p.kind === 'transfer' && ((p.from === l.from && p.to === l.to) || (p.from === l.to && p.to === l.from)));
      kW = a?.kW ?? 0; cap = 2500;
    }
    return { linkId: l.id, kW: Math.round(kW), loadingPct: round(Math.min(150, (kW / cap) * 100), 1) };
  });
}

// ───────────────────────────── Balancing recommendations ─────────────────────────────
export interface BalancingAction {
  kind: 'transfer' | 'bess' | 'protect' | 'shift';
  severity: 'high' | 'medium' | 'low';
  feederId: string;
  from?: string;
  to?: string;
  kW?: number;
  title: string;
  detail: string;
}

const SEVERITY_RANK = { high: 0, medium: 1, low: 2 } as const;

/**
 * Automated feeder load-balancing and shedding-mitigation plan for one hour.
 * Rules: (1) shed feeders ask energised ties to pick up what headroom allows
 * up to 80 % loading; (2) feeders ≥ 85 % loaded offload to ties with < 70 % load;
 * (3) high-risk feeders get BESS pre-charge advice; (4) priority-1 feeders are
 * flagged as shed-exempt; (5) peak-shaving shifts for commercial-heavy feeders.
 */
export function recommendBalancing(hour: number): BalancingAction[] {
  const h = ((hour % 24) + 24) % 24;
  const tel = Object.fromEntries(FEEDERS.map((f) => [f.id, telemetry(f, h)]));
  const headroom: Record<string, number> = {};
  for (const f of FEEDERS) headroom[f.id] = Math.max(0, f.capacityKW * 0.8 - tel[f.id].servedKW);
  const actions: BalancingAction[] = [];

  for (const f of FEEDERS) {
    const t = tel[f.id];
    const critKW = Math.round(f.tiers.critical * shapeAt(f.tierShapes.critical, h));
    // Rule 1/2 — transfers
    const overloadKW = t.status === 'shed' ? Math.round(t.demandKW * 0.25) : Math.max(0, t.servedKW - f.capacityKW * 0.8);
    if ((t.status === 'shed' || t.loadingPct >= 85) && overloadKW > 0) {
      const ties = f.ties
        .map((id) => getFeeder(id))
        .filter((n) => tel[n.id].status === 'energised' && tel[n.id].servedKW / n.capacityKW < 0.7)
        .sort((a, b) => headroom[b.id] - headroom[a.id]);
      const target = ties[0];
      if (target && headroom[target.id] > 100) {
        const kW = Math.round(Math.min(overloadKW, headroom[target.id]));
        headroom[target.id] -= kW;
        actions.push({
          kind: 'transfer', severity: t.status === 'shed' ? 'high' : 'medium', feederId: f.id,
          from: target.id, to: f.id, kW,
          title: `Transfer ${kW.toLocaleString('en-GH')} kW: ${target.name} → ${f.name}`,
          detail: t.status === 'shed'
            ? `${f.name} is in its load-shedding window. Close the ${target.name} tie to restore the priority sub-feeder (clinics first) while ${target.name} stays below 80 % loading.`
            : `${f.name} is at ${t.loadingPct}% of rating. Moving ${kW} kW to ${target.name} (now ${round((tel[target.id].servedKW / target.capacityKW) * 100, 0)}% loaded) avoids a thermal-limit trip.`,
        });
      }
    }
    // Rule 3 — BESS pre-charge
    if (f.outageRisk >= 0.6 && (t.status === 'at-risk' || (f.shedStart - h + 24) % 24 <= 3) && t.status !== 'shed') {
      actions.push({
        kind: 'bess', severity: t.status === 'at-risk' ? 'high' : 'medium', feederId: f.id,
        title: `Pre-charge BESS at ${f.name} before ${pad(f.shedStart)}:00`,
        detail: `Outage-risk index ${f.outageRisk.toFixed(2)}. Top up LFP to ${Math.round(ASSUMPTIONS.batteryReserveSoc * 100)}% SoC from the grid now so ${critKW} kW of critical load rides through the ${f.shedHours} h shedding window without diesel.`,
      });
    }
    // Rule 4 — protect priority-1
    if (f.criticalPriority === 1) {
      actions.push({
        kind: 'protect', severity: t.status === 'shed' ? 'high' : 'low', feederId: f.id,
        title: `Keep ${f.name} shed-exempt`,
        detail: `Priority-1 corridor (${f.tiers.critical} kW critical). Exclude from rotational shedding; shed Makola/Tema commercial blocks first if system deficit grows.`,
      });
    }
    // Rule 5 — peak shifting
    if (t.loadingPct >= 90 && t.status === 'energised') {
      actions.push({
        kind: 'shift', severity: 'medium', feederId: f.id,
        title: `Shift ${Math.round(f.tiers.commercial * 0.2)} kW of SME load off-peak at ${f.name}`,
        detail: 'Delay ice-making, water pumping and EV/phone-charging hubs by 90 minutes; solar-backed SMEs self-supply the peak.',
      });
    }
  }
  return actions.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}

// ───────────────────────────── Dispatch simulation ─────────────────────────────
export interface DispatchParams {
  feederId: string;
  solarKWp: number;
  batteryKWh: number;
  outageHours: number;
  outageStart: number;
  /** Fuel on site at the start of the outage, litres. */
  dieselTankL: number;
  /** Whether diesel is allowed to serve the commercial tier. */
  dieselServesCommercial: boolean;
}

export interface HourRecord {
  hour: number;
  gridOn: boolean;
  demand: Record<Tier, number>;
  totalDemand: number;
  pvKW: number;
  pvToLoad: number;
  pvToBattery: number;
  curtailed: number;
  battDischarge: number;
  gridCharge: number;
  gridToLoad: number;
  dieselKW: number;
  dieselL: number;
  served: Record<Tier, number>;
  unserved: Record<Tier, number>;
  totalUnserved: number;
  socKWh: number;
  socPct: number;
}

const zeroTiers = (): Record<Tier, number> => ({ critical: 0, essential: 0, commercial: 0 });

export const inOutage = (hour: number, start: number, duration: number): boolean => {
  if (duration <= 0) return false;
  if (duration >= 24) return true;
  return (((hour - start) % 24) + 24) % 24 < duration;
};

/** Hourly PV output (kW) normalised so the daily sum equals kWp × yield. */
export function pvProfile(kWp: number, yieldKWhPerKWp: number): number[] {
  const raw = Array.from({ length: 24 }, (_, h) => {
    const x = (h + 0.5 - 6) / 12;
    return x > 0 && x < 1 ? Math.pow(Math.sin(Math.PI * x), 1.2) : 0;
  });
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map((r) => (kWp * yieldKWhPerKWp * r) / sum);
}

export function tierDemand(f: Feeder, hour: number): Record<Tier, number> {
  const d = zeroTiers();
  for (const t of TIERS) d[t] = f.tiers[t] * shapeAt(f.tierShapes[t], hour);
  return d;
}

/** Diesel fuel for one hour of running at `kW` output (Willans line). */
export const gensetFuelL = (kW: number, ratedKW: number): number =>
  kW > 0 ? ASSUMPTIONS.gensetNoLoadLPerHPerKW * ratedKW + ASSUMPTIONS.gensetLPerKWh * kW : 0;

/**
 * EMS look-ahead: critical + essential energy still needed from this hour to
 * the end of the outage. The commercial tier may not dip into this reserve.
 */
function lookAheadReserve(f: Feeder, hour: number, p: DispatchParams): number {
  let e = 0;
  for (let k = 0; k < 24; k++) {
    const hh = (hour + k) % 24;
    if (!inOutage(hh, p.outageStart, p.outageHours)) break;
    const d = tierDemand(f, hh);
    e += d.critical + d.essential;
  }
  return e;
}

interface SimState { stored: number; tank: number; }

function runDay(f: Feeder, p: DispatchParams, st: SimState, ratedKW: number): HourRecord[] {
  const A = ASSUMPTIONS;
  const cap = Math.max(0, p.batteryKWh);
  const eff = Math.sqrt(A.batteryRoundTrip);
  const minStored = cap * A.batteryMinSoc;
  const maxP = cap * A.batteryCRate;
  const pv = pvProfile(Math.max(0, p.solarKWp), f.pvYield);
  const dieselTiers: Tier[] = p.dieselServesCommercial ? TIERS : ['critical', 'essential'];
  const out: HourRecord[] = [];

  for (let h = 0; h < 24; h++) {
    const outage = inOutage(h, p.outageStart, p.outageHours);
    if (h === p.outageStart % 24) st.tank = p.dieselTankL;
    const d = tierDemand(f, h);
    const rem = { ...d };
    const served = zeroTiers();
    let pvLeft = pv[h];
    let pvToLoad = 0;
    for (const t of TIERS) {
      const take = Math.min(rem[t], pvLeft);
      rem[t] -= take; served[t] += take; pvLeft -= take; pvToLoad += take;
    }
    // PV surplus → battery
    const maxStored = cap;
    const chargeIn = Math.min(pvLeft, maxP, Math.max(0, (maxStored - st.stored) / eff));
    st.stored += chargeIn * eff;
    const curtailed = pvLeft - chargeIn;

    let gridToLoad = 0, gridCharge = 0, battDischarge = 0, dieselKW = 0, dieselL = 0;
    if (!outage) {
      for (const t of TIERS) { gridToLoad += rem[t]; served[t] += rem[t]; rem[t] = 0; }
      const target = cap * A.batteryReserveSoc;
      gridCharge = Math.min(Math.max(0, (target - st.stored) / eff), Math.max(0, maxP - chargeIn));
      st.stored += gridCharge * eff;
    } else {
      let powerLeft = maxP;
      for (const t of TIERS) {
        const floor = t === 'commercial' ? Math.min(cap, Math.max(minStored, cap * A.commercialSocFloor, minStored + lookAheadReserve(f, h, p) / eff)) : minStored;
        const energyAvail = Math.max(0, st.stored - floor) * eff;
        const take = Math.min(rem[t], powerLeft, energyAvail);
        rem[t] -= take; served[t] += take; powerLeft -= take; battDischarge += take;
        st.stored -= take / eff;
      }
      // Diesel for permitted tiers, fuel-limited.
      const need = dieselTiers.reduce((a, t) => a + rem[t], 0);
      if (need > 1e-9) {
        const fuelNeeded = gensetFuelL(need, ratedKW);
        let kW = need;
        if (fuelNeeded > st.tank) {
          kW = Math.max(0, (st.tank - A.gensetNoLoadLPerHPerKW * ratedKW) / A.gensetLPerKWh);
        }
        if (kW > 1e-9) {
          dieselKW = kW; dieselL = gensetFuelL(kW, ratedKW); st.tank -= dieselL;
          let left = kW;
          for (const t of dieselTiers) {
            const take = Math.min(rem[t], left);
            rem[t] -= take; served[t] += take; left -= take;
          }
        }
      }
    }
    out.push({
      hour: h, gridOn: !outage, demand: d,
      totalDemand: d.critical + d.essential + d.commercial,
      pvKW: pv[h], pvToLoad, pvToBattery: chargeIn, curtailed,
      battDischarge, gridCharge, gridToLoad, dieselKW, dieselL,
      served, unserved: rem, totalUnserved: rem.critical + rem.essential + rem.commercial,
      socKWh: st.stored, socPct: cap > 0 ? (st.stored / cap) * 100 : 0,
    });
  }
  return out;
}

/** Genset rating: peak diesel-eligible demand across the day × margin. */
export function gensetRatedKW(f: Feeder, dieselServesCommercial: boolean): number {
  let peak = 0;
  for (let h = 0; h < 24; h++) {
    const d = tierDemand(f, h);
    peak = Math.max(peak, d.critical + d.essential + (dieselServesCommercial ? d.commercial : 0));
  }
  return Math.max(5, Math.ceil((peak * ASSUMPTIONS.gensetMargin) / 5) * 5);
}

/** Steady-state 24 h cycle: runs the day twice and reports the second pass. */
export function simulateDay(p: DispatchParams): HourRecord[] {
  const f = getFeeder(p.feederId);
  const cap = Math.max(0, p.batteryKWh);
  const ratedKW = gensetRatedKW(f, p.dieselServesCommercial);
  const st: SimState = { stored: cap * ASSUMPTIONS.batteryReserveSoc, tank: p.dieselTankL };
  runDay(f, p, st, ratedKW);
  return runDay(f, p, st, ratedKW);
}

export interface DispatchResult {
  params: DispatchParams;
  feeder: Feeder;
  hours: HourRecord[];
  baselineHours: HourRecord[];
  gensetRatedKW: number;
  dieselBaselineL: number;
  dieselHybridL: number;
  dieselSavedL: number;
  fuelSavedGHS: number;
  tariffSavedGHS: number;
  gridChargeCostGHS: number;
  ghsSaved: number;
  co2AvoidedKg: number;
  criticalUptimePct: number;
  baselineCriticalUptimePct: number;
  /** Critical uptime with the generator off (solar + battery only). */
  solarBessAutonomyPct: number;
  autonomyHours: number;
  unservedKWh: number;
  baselineUnservedKWh: number;
  pvYieldKWh: number;
  curtailedKWh: number;
  capexGHS: number;
  annualSavingsGHS: number;
  paybackYears: number | null;
  warnings: string[];
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

function criticalUptime(hours: HourRecord[]): number {
  const out = hours.filter((h) => !h.gridOn);
  const demand = sum(out.map((h) => h.demand.critical));
  if (demand <= 0) return 100;
  return (sum(out.map((h) => h.served.critical)) / demand) * 100;
}

export function simulate(raw: DispatchParams): DispatchResult {
  const A = ASSUMPTIONS;
  const p: DispatchParams = {
    ...raw,
    solarKWp: clamp(raw.solarKWp, 0, 5000),
    batteryKWh: clamp(raw.batteryKWh, 0, 20000),
    outageHours: clamp(Math.round(raw.outageHours), 0, 24),
    outageStart: ((Math.round(raw.outageStart) % 24) + 24) % 24,
    dieselTankL: Math.max(0, raw.dieselTankL),
  };
  const f = getFeeder(p.feederId);
  const ratedKW = gensetRatedKW(f, p.dieselServesCommercial);
  const hours = simulateDay(p);
  const baselineHours = simulateDay({ ...p, solarKWp: 0, batteryKWh: 0 });
  const noDiesel = simulateDay({ ...p, dieselTankL: 0 });
  const noOutage = simulateDay({ ...p, outageHours: 0 });

  const dieselHybridL = sum(hours.map((h) => h.dieselL));
  const dieselBaselineL = sum(baselineHours.map((h) => h.dieselL));
  const dieselSavedL = dieselBaselineL - dieselHybridL;
  const fuelSavedGHS = dieselSavedL * A.dieselGHSPerL;
  const gridPV = sum(hours.filter((h) => h.gridOn).map((h) => h.pvToLoad));
  const gridChargeKWh = sum(hours.map((h) => h.gridCharge));
  const tariffSavedGHS = gridPV * A.tariffGHSPerKWh;
  const gridChargeCostGHS = gridChargeKWh * A.tariffGHSPerKWh;
  const ghsSaved = fuelSavedGHS + tariffSavedGHS - gridChargeCostGHS;
  const co2AvoidedKg = dieselSavedL * A.co2KgPerLDiesel + (gridPV - gridChargeKWh) * A.gridCo2KgPerKWh;

  // Autonomy: consecutive outage hours from start with full critical service on PV + battery only.
  let autonomyHours = 0;
  for (let i = 0; i < p.outageHours; i++) {
    const h = noDiesel[(p.outageStart + i) % 24];
    if (h.demand.critical - h.served.critical > 0.01) break;
    autonomyHours++;
  }

  // Payback: outage days valued by this scenario, other days by tariff offset only.
  const normalNet = sum(noOutage.map((h) => h.pvToLoad)) * A.tariffGHSPerKWh -
    sum(noOutage.map((h) => h.gridCharge)) * A.tariffGHSPerKWh;
  const outageDays = p.outageHours > 0 ? f.outageDaysPerYear : 0;
  const annualSavingsGHS = outageDays * ghsSaved + (365 - outageDays) * normalNet;
  const capexGHS = (p.solarKWp * A.capexUSDPerKWp + p.batteryKWh * A.capexUSDPerKWh) * A.ghsPerUSD;
  const paybackYears = capexGHS > 0 && annualSavingsGHS > 0 ? capexGHS / annualSavingsGHS : null;

  const uptime = criticalUptime(hours);
  const warnings: string[] = [];
  if (p.outageHours > 0 && uptime < 99.9) warnings.push(`Critical load is only ${uptime.toFixed(1)}% served — add battery, solar or fuel.`);
  if (sum(hours.map((h) => h.curtailed)) > sum(hours.map((h) => h.pvKW)) * 0.15) warnings.push('More than 15% of PV is curtailed — battery is undersized for this array.');
  if (p.outageHours > 0 && p.dieselTankL === 0 && p.batteryKWh === 0 && p.solarKWp === 0) warnings.push('No backup resources configured: all loads drop at outage start.');

  return {
    params: p, feeder: f, hours, baselineHours, gensetRatedKW: ratedKW,
    dieselBaselineL, dieselHybridL, dieselSavedL, fuelSavedGHS, tariffSavedGHS, gridChargeCostGHS,
    ghsSaved, co2AvoidedKg,
    criticalUptimePct: uptime,
    baselineCriticalUptimePct: criticalUptime(baselineHours),
    solarBessAutonomyPct: criticalUptime(noDiesel),
    autonomyHours,
    unservedKWh: sum(hours.map((h) => h.totalUnserved)),
    baselineUnservedKWh: sum(baselineHours.map((h) => h.totalUnserved)),
    pvYieldKWh: sum(hours.map((h) => h.pvKW)),
    curtailedKWh: sum(hours.map((h) => h.curtailed)),
    capexGHS, annualSavingsGHS, paybackYears, warnings,
  };
}

// ───────────────────────────── Scenarios ─────────────────────────────
export interface Scenario {
  id: string;
  name: string;
  tagline: string;
  params: DispatchParams;
}

export const SCENARIOS: Scenario[] = [
  {
    id: 'evening-peak', name: 'Evening Peak Feeder Stress',
    tagline: 'Adum retail core loses supply 18:00–23:00 as the feeder hits its evening peak.',
    params: { feederId: 'adum', solarKWp: 90, batteryKWh: 380, outageHours: 6, outageStart: 17, dieselTankL: 220, dieselServesCommercial: false },
  },
  {
    id: 'cold-chain', name: 'Clinic Cold-Chain Protection',
    tagline: 'Evening-to-dawn fault on the Ridge corridor: vaccines, blood bank and theatres must never drop.',
    params: { feederId: 'ridge', solarKWp: 150, batteryKWh: 600, outageHours: 10, outageStart: 20, dieselTankL: 300, dieselServesCommercial: false },
  },
  {
    id: 'sme-coop', name: 'SME Market Solar Co-op',
    tagline: 'Makola traders pool rooftops and a shared BESS to ride through a daytime outage.',
    params: { feederId: 'makola', solarKWp: 220, batteryKWh: 360, outageHours: 8, outageStart: 10, dieselTankL: 800, dieselServesCommercial: true },
  },
];

// ───────────────────────────── Utils ─────────────────────────────
export function round(n: number, dp = 0): number {
  const m = Math.pow(10, dp);
  return Math.round(n * m) / m;
}
export const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
export const pad = (n: number): string => String(n).padStart(2, '0');
