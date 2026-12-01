# AccraPulse

**Ghana feeder load-shedding resilience, solar-BESS microgrid & critical-facility dispatch planner.**
Built for the DoraHacks Hackathon 2026 — Tech Hub Africa, *Electricity Efficiency & Grid Resilience* track.

Live: https://nitnx.github.io/accra-pulse/ · Code: https://github.com/nitnx/accra-pulse · License: MIT

AccraPulse lets a planner pick an ECG feeder zone, see how it behaves through the day (loading, shedding windows, voltage, tie-switching options), then size a solar PV + LFP battery + diesel hybrid for the clinics, schools and SMEs on it, and read back what it saves in diesel, cedis and CO₂ — and whether the clinic cold-chain stays up.

## Why this is Ghana-specific

Ghana's recurring "dumsor" is a feeder-level problem: shedding is rotated feeder by feeder, evening peaks overload dense commercial feeders, and the people who suffer most are clinics (vaccine cold-chain, theatres), schools and market traders who already run diesel gensets at GHS ~14.5/L. The model reflects that:

| Feeder zone | City | Character | Peak / rating | Outage risk | Priority |
|---|---|---|---|---|---|
| Makola Market | Accra | Dense traders, polyclinic, cold stalls | 5.4 / 6.3 MW | 0.82 | P3 |
| Ridge Hospital Corridor | Accra | Teaching-hospital corridor, shed-exempt policy | 4.2 / 6.0 MW | 0.38 | **P1** |
| Tema Industrial | Tema | Two-shift light industry, cold stores | 11.8 / 14 MW | 0.55 | P2 |
| Legon Campus | Accra | Health centre, labs, halls | 3.6 / 5.0 MW | 0.47 | P2 |
| Kumasi Adum | Kumasi | Retail core, strong 18:00–21:00 peak, no ties | 5.1 / 5.8 MW | 0.74 | P3 |
| Takoradi Port | Takoradi | Port logistics, reefers, near Aboadze | 6.2 / 8.0 MW | 0.61 | P2 |

Each feeder carries three **load tiers** for the facility cluster a microgrid would protect — *critical* (clinic / cold-chain), *essential* (school / lab), *commercial* (SME) — with distinct hourly shapes, a rotational **shedding window**, switchable **ties** to neighbours, and a site PV yield (4.3–4.7 kWh/kWp/day, Kumasi lowest).

Modelling choices that mirror field practice:

- **Diesel baseline with a real fuel curve.** Gensets burn no-load fuel (Willans line: 0.0845 L/h per kW rated + 0.246 L/kWh), so running a big set for a small load is wasteful. Hybrid dispatch saves fuel by running fewer hours, not just fewer kWh.
- **Finite fuel.** The tank is a slider; when it runs out, load drops — exactly what happens during multi-day shortages.
- **EMS look-ahead.** The SME tier can only use the battery above a reserve that still covers critical + essential load until the outage ends.
- **LFP limits.** 92 % round trip, 10 % SoC floor, 0.5 C power cap, grid top-up to 80 % before outages.
- **Steady-state day.** The 24 h cycle is run twice so outages that wrap past midnight start from a realistic SoC and fuel state.
- **Payback** blends outage-day savings (feeder-specific outage days/year) with plain tariff offset on normal days.

All prices and factors are editable constants in `ASSUMPTIONS` (`src/engine/ghanaGrid.ts`): non-residential tariff GHS 2.40/kWh, diesel GHS 14.50/L, USD→GHS 12.5, capex USD 650/kWp and USD 330/kWh, diesel 2.68 kg CO₂/L, grid 0.37 kg CO₂/kWh. **These are planning assumptions, not quotes.** Feeder ratings, shedding windows and telemetry are illustrative and simulated — AccraPulse is not connected to ECG or GRIDCo SCADA. Validate with a site survey and current PURC tariffs before procurement.

## Features

- **Feeder topology & outage-risk map** — custom SVG: generation (Akosombo, Bui, Aboadze) → bulk supply points → six feeders, animated power-flow links coloured by loading, switchable tie links, risk rings, LIVE / AT RISK / SHED badges, keyboard-accessible clickable nodes with live telemetry (kW, loading, V pu, Hz, PF) and a time-of-day player.
- **24 h hybrid dispatch chart** — solar, battery SoC, diesel avoided vs. a diesel-only baseline, critical load, outage shading, hover/click inspection.
- **Controls** — solar kWp, battery kWh, outage duration (plus start hour, diesel on site, SME-on-genset toggle) and three scenarios: *Evening Peak Feeder Stress* (Adum), *Clinic Cold-Chain Protection* (Ridge), *SME Market Solar Co-op* (Makola).
- **Automated balancing plan** — tie transfers into shed or overloaded feeders (keeping donors ≤ 80 %), BESS pre-charge advice for high-risk feeders, shed-exemption for P1 corridors, SME peak-shifting.
- **Export** — JSON and Markdown reports (inputs, assumptions, KPIs, hourly dispatch, network recommendations).

## Architecture

```
src/
  engine/
    ghanaGrid.ts       pure, deterministic engine: feeders, telemetry, topology,
                       balancing rules, PV profile, hourly dispatch, KPIs, scenarios
    report.ts          JSON / Markdown report builders
    ghanaGrid.test.ts  Vitest suite (20 tests)
  components/
    FeederMap.tsx      SVG topology & risk map
    DispatchChart.tsx  SVG 24 h dispatch chart
  App.tsx              state, controls, KPIs, recommendations, export
  styles.css           dark studio UI (no external fonts or APIs)
```

The engine has no React or DOM dependency; the UI is a thin view over `simulate()`, `recommendBalancing()` and `telemetry()`. No network calls, no paid APIs.

Dispatch order per hour: PV serves load by tier priority (critical → essential → commercial) → PV surplus charges the battery (curtailed if full) → on grid: grid serves the remainder and tops the battery up → in outage: battery serves by priority within power/SoC limits, then the genset serves permitted tiers within fuel. Energy balance is asserted in tests every hour: `grid + PV + battery + diesel + unserved = demand` and `PV = to-load + to-battery + curtailed`.

## Run

```bash
npm install
npm run dev        # http://localhost:5173/accra-pulse/
npm test           # Vitest
npm run build      # type-check + production build to dist/
npm run preview
```

Deploy: `npx --yes gh-pages -d dist` (Vite `base` is `/accra-pulse/`).

## Tests

20 Vitest tests cover feeder data and determinism, PV energy normalisation, midnight-wrapping outages, per-hour energy balance for all scenarios, battery energy conservation, diesel displacement, GHS savings accounting, critical-load uptime vs. baseline, fuel-tank limits, zero-outage and no-asset edge cases, input clamping, balancing/flow output and report generation.

## License

MIT © 2026 nitnx
