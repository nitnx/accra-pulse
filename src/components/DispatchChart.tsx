import { useState } from 'react';
import { DispatchResult, pad } from '../engine/ghanaGrid';
import { fmt } from './format';

interface Props {
  result: DispatchResult;
  hour: number;
  onHour: (h: number) => void;
}

const W = 900, H = 360;
const M = { l: 52, r: 52, t: 20, b: 34 };
const iw = W - M.l - M.r;
const ih = H - M.t - M.b;

export default function DispatchChart({ result, hour, onHour }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const hrs = result.hours;
  const base = result.baselineHours;
  const maxKW = Math.max(10, ...hrs.map((h) => Math.max(h.totalDemand, h.pvKW))) * 1.12;
  const x = (h: number) => M.l + (h / 24) * iw;
  const y = (kw: number) => M.t + ih - (kw / maxKW) * ih;
  const ySoc = (pct: number) => M.t + ih - (pct / 100) * ih;
  const bw = iw / 24;

  const area = (get: (i: number) => number) => {
    const pts = hrs.map((_, i) => `${x(i + 0.5)},${y(get(i))}`);
    return `M${x(0.5)},${y(0)} L${pts.join(' L')} L${x(23.5)},${y(0)} Z`;
  };
  const line = (get: (i: number) => number, yf: (v: number) => number, stepped = false) =>
    hrs.map((_, i) => {
      if (stepped) return `${i === 0 ? 'M' : 'L'}${x(i)},${yf(get(i))} L${x(i + 1)},${yf(get(i))}`;
      return `${i === 0 ? 'M' : 'L'}${x(i + 0.5)},${yf(get(i))}`;
    }).join(' ');

  const active = hover ?? hour;
  const rec = hrs[active];
  const baseRec = base[active];
  const avoided = (i: number) => Math.max(0, base[i].dieselKW - hrs[i].dieselKW);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * maxKW);

  return (
    <div className="chartwrap">
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label="24 hour hybrid dispatch: solar generation, battery state of charge, diesel avoided and critical load"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          const h = Math.floor(((px - M.l) / iw) * 24);
          setHover(h >= 0 && h < 24 ? h : null);
        }}
        onClick={() => hover !== null && onHour(hover)}>
        <defs>
          <linearGradient id="pvg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fcd116" stopOpacity=".55" />
            <stop offset="1" stopColor="#fcd116" stopOpacity=".04" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.l} x2={W - M.r} y1={y(t)} y2={y(t)} stroke="rgba(120,150,190,.12)" />
            <text x={M.l - 8} y={y(t) + 3} className="ax" textAnchor="end">{fmt(t)}</text>
          </g>
        ))}
        {[0, 25, 50, 75, 100].map((p) => (
          <text key={p} x={W - M.r + 8} y={ySoc(p) + 3} className="ax soc">{p}%</text>
        ))}
        <text x={M.l - 8} y={10} className="ax" textAnchor="end">kW</text>
        <text x={W - M.r + 8} y={10} className="ax soc">SoC</text>

        {hrs.map((h, i) => !h.gridOn && (
          <rect key={`o${i}`} x={x(i)} y={M.t} width={bw} height={ih} fill="var(--bad)" opacity=".1" />
        ))}
        {hrs.map((_, i) => avoided(i) > 0 && (
          <rect key={`a${i}`} x={x(i) + 3} y={y(avoided(i))} width={bw - 6} height={y(0) - y(avoided(i))} rx="2" fill="var(--ok)" opacity=".75" />
        ))}

        <path d={area((i) => hrs[i].pvKW)} fill="url(#pvg)" />
        <path d={line((i) => hrs[i].pvKW, y)} fill="none" stroke="var(--gold)" strokeWidth="2" />
        <path d={line((i) => hrs[i].totalDemand, y, true)} fill="none" stroke="rgba(200,215,235,.55)" strokeWidth="1.5" strokeDasharray="5 4" />
        <path d={line((i) => hrs[i].demand.critical, y, true)} fill="none" stroke="#ff6b7a" strokeWidth="2.6" />
        <path d={line((i) => hrs[i].socPct, ySoc)} fill="none" stroke="var(--soc)" strokeWidth="2.4" strokeLinejoin="round" />

        {hrs.map((_, i) => (i % 3 === 0 || i === 23) && (
          <text key={`t${i}`} x={x(i + 0.5)} y={H - 12} className="ax" textAnchor="middle">{pad(i)}</text>
        ))}

        <line x1={x(active + 0.5)} x2={x(active + 0.5)} y1={M.t} y2={M.t + ih} stroke="var(--gold)" strokeOpacity=".7" strokeDasharray="3 3" />
        <circle cx={x(active + 0.5)} cy={ySoc(rec.socPct)} r="4" fill="var(--soc)" stroke="#0b0f15" strokeWidth="2" />
      </svg>

      <div className="readout" aria-live="polite">
        <strong>{pad(active)}:00</strong>
        <span className={rec.gridOn ? 'tag ok' : 'tag bad'}>{rec.gridOn ? 'GRID ON' : 'GRID OUT'}</span>
        <span>Solar <b>{fmt(rec.pvKW)}</b> kW</span>
        <span>Battery <b>{fmt(rec.battDischarge)}</b> kW out · SoC <b>{fmt(rec.socPct)}</b>%</span>
        <span>Diesel <b>{fmt(rec.dieselKW)}</b> kW <i>(baseline {fmt(baseRec.dieselKW)})</i></span>
        <span>Critical <b>{fmt(rec.served.critical)}/{fmt(rec.demand.critical)}</b> kW</span>
        {rec.totalUnserved > 0.5 && <span className="tag bad">UNSERVED {fmt(rec.totalUnserved)} kW</span>}
      </div>

      <ul className="key">
        <li><i style={{ background: 'var(--gold)' }} />Solar PV (kW)</li>
        <li><i style={{ background: 'var(--soc)' }} />Battery SoC (%)</li>
        <li><i style={{ background: 'var(--ok)' }} />Diesel avoided (kW vs diesel-only)</li>
        <li><i style={{ background: '#ff6b7a' }} />Critical load (kW)</li>
        <li><i style={{ background: 'rgba(200,215,235,.55)' }} />Total protected load</li>
        <li><i style={{ background: 'rgba(255,90,100,.3)' }} />Grid outage</li>
      </ul>
    </div>
  );
}
