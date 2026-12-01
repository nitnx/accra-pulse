import { useMemo } from 'react';
import {
  BalancingAction, FEEDERS, FeederStatus, LINKS, NODES, GridNode, getFeeder, linkFlows, pad, telemetry,
} from '../engine/ghanaGrid';
import { fmt } from './format';

interface Props {
  hour: number;
  plan: BalancingAction[];
  selectedId: string;
  onSelect: (id: string) => void;
}

const STATUS_COLOR: Record<FeederStatus, string> = {
  energised: 'var(--ok)',
  'at-risk': 'var(--warn)',
  shed: 'var(--bad)',
};
const STATUS_LABEL: Record<FeederStatus, string> = { energised: 'LIVE', 'at-risk': 'AT RISK', shed: 'SHED' };

const nodeById = Object.fromEntries(NODES.map((n) => [n.id, n]));

function linkColor(pct: number, kind: string): string {
  if (kind === 'tie') return 'var(--tie)';
  if (pct > 100) return 'var(--bad)';
  if (pct > 80) return 'var(--warn)';
  return 'var(--flow)';
}

function linkPath(a: GridNode, b: GridNode, kind: string): string {
  if (kind !== 'tie') return `M${a.x},${a.y} L${b.x},${b.y}`;
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.y - a.y;
  const dy = a.x - b.x;
  const len = Math.hypot(dx, dy) || 1;
  return `M${a.x},${a.y} Q${mx + (dx / len) * 34},${my + (dy / len) * 34} ${b.x},${b.y}`;
}

export default function FeederMap({ hour, plan, selectedId, onSelect }: Props) {
  const tel = useMemo(() => Object.fromEntries(FEEDERS.map((f) => [f.id, telemetry(f, hour)])), [hour]);
  const flows = useMemo(() => Object.fromEntries(linkFlows(hour, plan).map((l) => [l.linkId, l])), [hour, plan]);

  return (
    <svg className="map" viewBox="0 0 780 540" role="group" aria-label="Accra–Kumasi–Takoradi feeder topology and outage-risk map">
      <defs>
        <linearGradient id="land" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#141b26" />
          <stop offset="1" stopColor="#101620" />
        </linearGradient>
        <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
          <path d="M40 0H0V40" fill="none" stroke="rgba(120,150,190,.07)" strokeWidth="1" />
        </pattern>
        <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="4" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>
      <rect width="780" height="540" fill="#0b0f15" />
      <rect width="780" height="540" fill="url(#grid)" />
      <path
        d="M36 450 C120 480 200 505 300 498 C420 490 540 478 640 462 C700 452 745 446 756 436 L756 60 C700 28 560 18 420 22 C300 26 180 40 96 92 C58 190 36 310 36 450 Z"
        fill="url(#land)" stroke="rgba(120,150,190,.28)" strokeWidth="1.5"
      />
      <text x="400" y="526" className="geo" textAnchor="middle">GULF OF GUINEA</text>
      <text x="560" y="64" className="geo" textAnchor="middle">NORTHERN SAVANNA ↑</text>

      {/* risk heat halos */}
      {FEEDERS.map((f) => {
        const n = nodeById[f.id];
        return <circle key={`h-${f.id}`} cx={n.x} cy={n.y} r={30 + f.outageRisk * 46} fill="var(--bad)" opacity={0.05 + f.outageRisk * 0.14} />;
      })}

      {/* links */}
      {LINKS.map((l) => {
        const a = nodeById[l.from];
        const b = nodeById[l.to];
        const fl = flows[l.id];
        const active = fl.kW > 0;
        const w = l.kind === 'tie' ? 2.4 : 1.4 + Math.min(5, fl.kW / 2600);
        const d = linkPath(a, b, l.kind);
        return (
          <g key={l.id}>
            <path d={d} fill="none" stroke="rgba(120,150,190,.18)" strokeWidth={w + 2} strokeLinecap="round" />
            <path
              d={d} fill="none" stroke={active ? linkColor(fl.loadingPct, l.kind) : 'rgba(120,150,190,.35)'}
              strokeWidth={w} strokeLinecap="round"
              className={active ? 'flow' : undefined}
              strokeDasharray={active ? '7 7' : '2 7'}
              opacity={active ? 0.95 : 0.6}
            >
              <title>{`${nodeById[l.from].label} → ${nodeById[l.to].label}: ${fmt(fl.kW)} kW`}</title>
            </path>
          </g>
        );
      })}

      {/* nodes */}
      {NODES.map((n) => {
        const selected = n.id === selectedId;
        if (n.kind === 'generation') {
          return (
            <g key={n.id} className="node" tabIndex={0} role="button" aria-label={`${n.label} generation`}
              onClick={() => onSelect(n.id)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect(n.id)}>
              <rect x={n.x - 15} y={n.y - 15} width="30" height="30" rx="7" fill="#0f1620" stroke={selected ? 'var(--gold)' : 'var(--gen)'} strokeWidth={selected ? 2.5 : 1.6} />
              <path d={`M${n.x - 7},${n.y + 3} l5,-11 l3,7 l4,-4 l3,8`} fill="none" stroke="var(--gen)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              <text x={n.x} y={n.y + 31} className="lbl" textAnchor="middle">{n.label}</text>
              <text x={n.x} y={n.y + 43} className="sub" textAnchor="middle">{n.detail}</text>
            </g>
          );
        }
        if (n.kind === 'bsp') {
          return (
            <g key={n.id} className="node" tabIndex={0} role="button" aria-label={n.label}
              onClick={() => onSelect(n.id)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect(n.id)}>
              <path d={`M${n.x},${n.y - 15} L${n.x + 15},${n.y} L${n.x},${n.y + 15} L${n.x - 15},${n.y} Z`} fill="#0f1620" stroke={selected ? 'var(--gold)' : 'var(--bsp)'} strokeWidth={selected ? 2.5 : 1.6} />
              <text x={n.x} y={n.y + 4} className="glyph" textAnchor="middle">kV</text>
              <text x={n.x} y={n.y - 22} className="lbl" textAnchor="middle">{n.label}</text>
            </g>
          );
        }
        const f = getFeeder(n.id);
        const t = tel[n.id];
        const color = STATUS_COLOR[t.status];
        const R = 22;
        const circ = 2 * Math.PI * (R + 6);
        return (
          <g key={n.id} className="node feeder" tabIndex={0} role="button"
            aria-label={`${f.name}: ${STATUS_LABEL[t.status]}, ${fmt(t.servedKW)} kW served, outage risk ${f.outageRisk.toFixed(2)}`}
            onClick={() => onSelect(n.id)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect(n.id)}>
            <circle cx={n.x} cy={n.y} r={R + 6} fill="none" stroke="rgba(120,150,190,.18)" strokeWidth="3" />
            <circle cx={n.x} cy={n.y} r={R + 6} fill="none" stroke="var(--risk)" strokeWidth="3" strokeLinecap="round"
              strokeDasharray={`${circ * f.outageRisk} ${circ}`} transform={`rotate(-90 ${n.x} ${n.y})`} />
            <circle cx={n.x} cy={n.y} r={R} fill="#0f1620" stroke={selected ? 'var(--gold)' : color} strokeWidth={selected ? 3 : 2}
              filter={t.status === 'shed' ? 'url(#glow)' : undefined} className={t.status === 'shed' ? 'pulse' : undefined} />
            <text x={n.x} y={n.y - 2} className="kw" textAnchor="middle">{t.servedKW >= 1000 ? (t.servedKW / 1000).toFixed(1) : t.servedKW}</text>
            <text x={n.x} y={n.y + 9} className="unit" textAnchor="middle">{t.servedKW >= 1000 ? 'MW' : 'kW'}</text>
            <g transform={`translate(${n.x},${n.y + R + 18})`}>
              <rect x="-27" y="-9" width="54" height="15" rx="7.5" fill={color} opacity="0.16" stroke={color} strokeWidth="1" />
              <text y="2.5" className="badge" textAnchor="middle" fill={color}>{STATUS_LABEL[t.status]}</text>
            </g>
            <text x={n.x} y={n.y + R + 40} className="lbl" textAnchor="middle">{f.name}</text>
          </g>
        );
      })}

      {/* legend + clock */}
      <g transform="translate(52,40)" className="legend">
        <text className="sub" y="-14">LEGEND</text>
        <circle r="5" cx="6" cy="2" fill="none" stroke="var(--ok)" strokeWidth="2" /><text x="18" y="5" className="sub">live</text>
        <circle r="5" cx="6" cy="20" fill="none" stroke="var(--warn)" strokeWidth="2" /><text x="18" y="23" className="sub">at risk (&lt;1 h)</text>
        <circle r="5" cx="6" cy="38" fill="none" stroke="var(--bad)" strokeWidth="2" /><text x="18" y="41" className="sub">load-shedding</text>
        <path d="M0 56 h12" stroke="var(--risk)" strokeWidth="3" /><text x="18" y="59" className="sub">ring = outage risk</text>
        <path d="M0 72 h12" stroke="var(--tie)" strokeWidth="2.4" strokeDasharray="4 3" /><text x="18" y="75" className="sub">switchable tie</text>
      </g>
      <text x="740" y="46" className="clock" textAnchor="end">{pad(hour)}:00</text>
      <text x="740" y="62" className="sub" textAnchor="end">GMT · Ghana</text>
    </svg>
  );
}
