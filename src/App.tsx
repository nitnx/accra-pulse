import { useEffect, useMemo, useState } from 'react';
import FeederMap from './components/FeederMap';
import DispatchChart from './components/DispatchChart';
import { fmt } from './components/format';
import {
  ASSUMPTIONS, BSPS, DispatchParams, FEEDERS, GENERATION, SCENARIOS, TIERS, TIER_LABEL,
  getFeeder, linkFlows, pad, recommendBalancing, simulate, telemetry, tierDemand,
} from './engine/ghanaGrid';
import { toJSON, toMarkdown } from './engine/report';

function download(name: string, body: string, mime: string) {
  const url = URL.createObjectURL(new Blob([body], { type: mime }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

export default function App() {
  const [scenarioId, setScenarioId] = useState<string | null>(SCENARIOS[0].id);
  const [params, setParams] = useState<DispatchParams>(SCENARIOS[0].params);
  const [hour, setHour] = useState(18);
  const [playing, setPlaying] = useState(false);
  const [nodeId, setNodeId] = useState<string>(SCENARIOS[0].params.feederId);

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setHour((h) => (h + 1) % 24), 900);
    return () => clearInterval(t);
  }, [playing]);

  const result = useMemo(() => simulate(params), [params]);
  const plan = useMemo(() => recommendBalancing(hour), [hour]);
  const scenario = SCENARIOS.find((s) => s.id === scenarioId) ?? null;

  const set = (patch: Partial<DispatchParams>) => { setParams((p) => ({ ...p, ...patch })); setScenarioId(null); };
  const loadScenario = (id: string) => {
    const s = SCENARIOS.find((x) => x.id === id)!;
    setScenarioId(id); setParams(s.params); setNodeId(s.params.feederId); setHour(s.params.outageStart);
  };
  const select = (id: string) => {
    setNodeId(id);
    if (FEEDERS.some((f) => f.id === id)) set({ feederId: id });
  };

  const reportInput = { scenarioName: scenario?.name ?? null, result, hour, actions: plan };
  const slug = `accrapulse-${result.feeder.id}-${params.outageHours}h`;
  const feeder = result.feeder;

  return (
    <div className="app">
      <div className="flagbar" aria-hidden />
      <header className="top">
        <div className="brand">
          <svg viewBox="0 0 32 32" width="34" height="34" aria-hidden>
            <rect width="32" height="32" rx="8" fill="#10161f" stroke="rgba(120,150,190,.3)" />
            <path d="M3 17h7l3-9 5 17 3-8h8" fill="none" stroke="#fcd116" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div>
            <h1>AccraPulse</h1>
            <p>Feeder load-shedding resilience · Solar-BESS microgrid · Critical-facility dispatch</p>
          </div>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => download(`${slug}.json`, toJSON(reportInput), 'application/json')}>Export JSON</button>
          <button className="btn primary" onClick={() => download(`${slug}.md`, toMarkdown(reportInput), 'text/markdown')}>Export Markdown</button>
        </div>
      </header>

      <main className="layout">
        <section className="col main">
          <div className="card mapcard">
            <div className="cardhead">
              <h2>Feeder topology &amp; outage-risk map</h2>
              <span className="hint">Accra · Tema · Kumasi · Takoradi — click any node</span>
            </div>
            <FeederMap hour={hour} plan={plan} selectedId={nodeId} onSelect={select} />
            <div className="scrub">
              <button className="btn small" onClick={() => setPlaying((p) => !p)} aria-pressed={playing}>{playing ? '❚❚ Pause' : '▶ Play day'}</button>
              <label>
                <span>Time of day</span>
                <input type="range" min={0} max={23} value={hour} onChange={(e) => { setHour(+e.target.value); setPlaying(false); }} aria-label="Time of day" />
              </label>
              <b className="mono">{pad(hour)}:00</b>
            </div>
          </div>

          <div className="card">
            <div className="cardhead">
              <h2>24 h hybrid dispatch — {feeder.name}</h2>
              <span className="hint">hover to inspect · click to move the map clock</span>
            </div>
            <DispatchChart result={result} hour={hour} onHour={setHour} />
          </div>

          <div className="card">
            <div className="cardhead">
              <h2>Load-balancing &amp; shedding-mitigation plan</h2>
              <span className="hint">for {pad(hour)}:00 — updates with the map clock</span>
            </div>
            <ul className="recs">
              {plan.length === 0 && <li className="rec low"><div><b>No intervention needed</b><p>All feeders are below 85% loading and outside shedding windows.</p></div></li>}
              {plan.map((a, i) => (
                <li key={i} className={`rec ${a.severity}`}>
                  <span className="sev">{a.severity}</span>
                  <div><b>{a.title}</b><p>{a.detail}</p></div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <aside className="col side">
          <div className="card">
            <div className="cardhead"><h2>Ghana scenarios</h2></div>
            <div className="scenarios">
              {SCENARIOS.map((s) => (
                <button key={s.id} className={`scn ${scenarioId === s.id ? 'on' : ''}`} onClick={() => loadScenario(s.id)}>
                  <b>{s.name}</b><span>{s.tagline}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="cardhead"><h2>Microgrid sizing</h2><span className="hint">{feeder.name}</span></div>
            <Slider label="Solar PV" unit="kWp" min={0} max={400} step={5} value={params.solarKWp} onChange={(v) => set({ solarKWp: v })} />
            <Slider label="LFP battery" unit="kWh" min={0} max={1000} step={10} value={params.batteryKWh} onChange={(v) => set({ batteryKWh: v })} />
            <Slider label="Outage duration" unit="h" min={0} max={24} step={1} value={params.outageHours} onChange={(v) => set({ outageHours: v })} />
            <Slider label="Outage starts" unit=":00" min={0} max={23} step={1} value={params.outageStart} onChange={(v) => { set({ outageStart: v }); setHour(v); }} />
            <Slider label="Diesel on site" unit="L" min={0} max={1000} step={10} value={params.dieselTankL} onChange={(v) => set({ dieselTankL: v })} />
            <label className="check">
              <input type="checkbox" checked={params.dieselServesCommercial} onChange={(e) => set({ dieselServesCommercial: e.target.checked })} />
              Generator may also serve SME tier
            </label>
          </div>

          <div className="kpis">
            <Kpi tone="ok" label="Critical-load uptime" value={`${result.criticalUptimePct.toFixed(1)}%`} sub={`diesel-only: ${result.baselineCriticalUptimePct.toFixed(1)}%`} />
            <Kpi tone="gold" label="Diesel saved" value={`${fmt(result.dieselSavedL)} L`} sub={`${fmt(result.dieselHybridL)} L vs ${fmt(result.dieselBaselineL)} L`} />
            <Kpi tone="ok" label="Net saving / outage day" value={`GHS ${fmt(result.ghsSaved)}`} sub={`fuel ${fmt(result.fuelSavedGHS)} · tariff ${fmt(result.tariffSavedGHS)} · grid-charge −${fmt(result.gridChargeCostGHS)}`} />
            <Kpi tone="soc" label="CO₂ avoided" value={`${fmt(result.co2AvoidedKg)} kg`} sub={`${ASSUMPTIONS.co2KgPerLDiesel} kg/L diesel`} />
            <Kpi tone="soc" label="Solar+BESS autonomy" value={`${result.autonomyHours} h`} sub={`${result.solarBessAutonomyPct.toFixed(0)}% of critical load, no diesel`} />
            <Kpi tone="gold" label="Simple payback" value={result.paybackYears === null ? '—' : `${result.paybackYears.toFixed(1)} yr`} sub={`capex GHS ${fmt(result.capexGHS)}`} />
          </div>
          {result.warnings.map((w) => <div key={w} className="warn" role="alert">⚠ {w}</div>)}

          <NodePanel nodeId={nodeId} hour={hour} plan={plan} />
        </aside>
      </main>

      <footer>
        Planning-grade model with stated assumptions (tariff GHS {ASSUMPTIONS.tariffGHSPerKWh}/kWh, diesel GHS {ASSUMPTIONS.dieselGHSPerL}/L, USD→GHS {ASSUMPTIONS.ghsPerUSD}).
        Feeder telemetry is simulated — not live ECG/GRIDCo SCADA. MIT licensed.
      </footer>
    </div>
  );
}

function Slider(p: { label: string; unit: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void }) {
  const id = `s-${p.label.replace(/\s/g, '')}`;
  return (
    <div className="slider">
      <label htmlFor={id}><span>{p.label}</span><b className="mono">{p.unit === ':00' ? pad(p.value) + ':00' : `${fmt(p.value)} ${p.unit}`}</b></label>
      <input id={id} type="range" min={p.min} max={p.max} step={p.step} value={p.value} onChange={(e) => p.onChange(+e.target.value)}
        style={{ ['--pct' as string]: `${((p.value - p.min) / (p.max - p.min)) * 100}%` }} />
    </div>
  );
}

function Kpi(p: { label: string; value: string; sub: string; tone: 'ok' | 'gold' | 'soc' }) {
  return (
    <div className={`kpi ${p.tone}`}>
      <span>{p.label}</span>
      <b>{p.value}</b>
      <small>{p.sub}</small>
    </div>
  );
}

function NodePanel({ nodeId, hour, plan }: { nodeId: string; hour: number; plan: ReturnType<typeof recommendBalancing> }) {
  const feeder = FEEDERS.find((f) => f.id === nodeId);
  if (feeder) {
    const t = telemetry(feeder, hour);
    const tiers = tierDemand(feeder, hour);
    return (
      <div className="card tele">
        <div className="cardhead"><h2>{feeder.name}</h2><span className={`tag ${t.status === 'shed' ? 'bad' : t.status === 'at-risk' ? 'warn' : 'ok'}`}>{t.status.toUpperCase()}</span></div>
        <p className="blurb">{feeder.blurb}</p>
        <div className="bar" title={`${t.loadingPct}% of ${fmt(feeder.capacityKW)} kW`}><i style={{ width: `${Math.min(100, t.loadingPct)}%`, background: t.loadingPct > 85 ? 'var(--bad)' : t.loadingPct > 70 ? 'var(--warn)' : 'var(--ok)' }} /></div>
        <dl>
          <div><dt>Demand</dt><dd>{fmt(t.demandKW)} kW</dd></div>
          <div><dt>Served</dt><dd>{fmt(t.servedKW)} kW</dd></div>
          <div><dt>Shed</dt><dd>{fmt(t.shedKW)} kW</dd></div>
          <div><dt>Loading</dt><dd>{t.loadingPct}%</dd></div>
          <div><dt>Voltage</dt><dd>{t.voltagePu.toFixed(3)} pu</dd></div>
          <div><dt>Frequency</dt><dd>{t.frequencyHz.toFixed(2)} Hz</dd></div>
          <div><dt>Power factor</dt><dd>{t.powerFactor.toFixed(2)}</dd></div>
          <div><dt>Outage risk</dt><dd>{feeder.outageRisk.toFixed(2)}</dd></div>
          <div><dt>Priority</dt><dd>P{feeder.criticalPriority}</dd></div>
          <div><dt>Shed window</dt><dd>{pad(feeder.shedStart)}:00 +{feeder.shedHours} h</dd></div>
        </dl>
        <h3>Protected facility cluster now</h3>
        <ul className="tiers">
          {TIERS.map((k) => <li key={k}><span>{TIER_LABEL[k]}</span><b>{fmt(tiers[k])} kW</b></li>)}
        </ul>
      </div>
    );
  }
  const flows = linkFlows(hour, plan);
  const node = [...GENERATION, ...BSPS].find((n) => n.id === nodeId);
  if (!node) return null;
  const through = flows.filter((l) => l.linkId.includes(nodeId) && !l.linkId.startsWith('tie')).filter((l) => l.linkId.startsWith(`${nodeId}->`));
  const out = through.reduce((a, b) => a + b.kW, 0);
  return (
    <div className="card tele">
      <div className="cardhead"><h2>{node.label}</h2><span className="tag ok">{node.kind === 'generation' ? 'GENERATION' : 'BULK SUPPLY'}</span></div>
      <p className="blurb">{node.detail ?? 'Bulk supply point stepping 161/33 kV transmission down to 11/33 kV feeders.'}</p>
      <dl><div><dt>Outgoing flow</dt><dd>{fmt(out)} kW</dd></div><div><dt>Downstream feeders</dt><dd>{FEEDERS.filter((f) => f.bsp === nodeId).map((f) => getFeeder(f.id).name).join(', ') || '—'}</dd></div></dl>
    </div>
  );
}
