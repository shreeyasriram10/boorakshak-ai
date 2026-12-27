import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BANDS, bandOf } from '../lib/risk';
import { fmtDay, fmtStamp, fmtTime } from '../lib/format';

export const RAIN = '#4d9de0'; export const SOIL = '#cf7a2c'; export const SCORE = '#19a87b';
const axis = { stroke: 'transparent', tick: { fill: '#9db1bb', fontSize: 12 }, tickLine: false } as const;
const box = { background: '#0b1826', border: '1px solid rgba(160,200,215,.22)', borderRadius: 8, color: '#eaf2f1', fontSize: 13 };
export type Point = { t: number; rain: number; score: number; soil: number };

/** One measure over time. Everything right of the "Now" line is forecast. */
export function TimeChart({ data, k, now, height = 190, unit, label, id }: { data: Point[]; k: 'rain' | 'score' | 'soil'; now?: number; height?: number; unit: string; label: string; id: string }) {
  const color = k === 'rain' ? RAIN : k === 'soil' ? SOIL : SCORE;
  const showNow = now != null && data.length > 0 && now > data[0].t && now < data[data.length - 1].t;
  const near = showNow ? data.reduce((a, b) => (Math.abs(b.t - now!) < Math.abs(a.t - now!) ? b : a)).t : undefined;
  const short = data.length > 1 && data[data.length - 1].t - data[0].t < 40 * 3600e3;
  const ticks = short ? undefined : data.filter((d, i) => i === 0 || fmtDay(d.t) !== fmtDay(data[i - 1].t)).map((d) => d.t);
  const common = { data, margin: { top: 18, right: 8, left: -18, bottom: 0 } };
  const inner = [
    <CartesianGrid key="g" stroke="rgba(160,200,215,.09)" vertical={false} />,
    <XAxis key="x" dataKey="t" {...axis} ticks={ticks} interval="preserveStart" tickFormatter={short ? fmtTime : fmtDay} minTickGap={24} />,
    <YAxis key="y" {...axis} width={52} domain={k === 'rain' ? [0, 'auto'] : [0, 100]} />,
    <Tooltip key="t" contentStyle={box} cursor={{ stroke: 'rgba(200,225,235,.4)', fill: 'rgba(160,200,215,.08)' }} labelFormatter={(t) => `${fmtStamp(Number(t))}${now && Number(t) > now ? ' (forecast)' : ''}`} formatter={(v) => [`${Number(v).toFixed(k === 'rain' ? 1 : 0)}${unit}`, label]} />,
    near != null && <ReferenceLine key="n" x={near} stroke="#eaf2f1" strokeDasharray="3 4" label={{ value: 'Now', position: 'top', fill: '#eaf2f1', fontSize: 12 }} />,
    k === 'score' && <ReferenceLine key="h" y={65} stroke={BANDS.high.color} strokeDasharray="2 4" label={{ value: 'High', position: 'insideTopLeft', fill: '#c9d6da', fontSize: 11 }} />,
  ];
  return (
    <div className="chart" role="img" aria-label={`${label} over time`}>
      <ResponsiveContainer width="100%" height={height}>
        {k === 'rain'
          ? <BarChart {...common} barCategoryGap={1}>{inner}<Bar dataKey="rain" fill={color} radius={[3, 3, 0, 0]} maxBarSize={22} isAnimationActive={false} /></BarChart>
          : <AreaChart {...common}><defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity={0.32} /><stop offset="1" stopColor={color} stopOpacity={0} /></linearGradient></defs>{inner}
            <Area dataKey={k} stroke={color} strokeWidth={2} fill={`url(#${id})`} dot={false} activeDot={{ r: 5, stroke: '#0c1a27', strokeWidth: 2 }} isAnimationActive={false} /></AreaChart>}
      </ResponsiveContainer>
    </div>
  );
}

export function RankBars({ rows, unit = '', byBand, max, height }: { rows: { name: string; value: number }[]; unit?: string; byBand?: boolean; max?: number; height?: number }) {
  return (
    <div className="chart" role="img" aria-label={rows.map((r) => `${r.name} ${r.value.toFixed(0)}${unit}`).join(', ')}>
      <ResponsiveContainer width="100%" height={height ?? rows.length * 30 + 12}>
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 48, left: 0, bottom: 0 }}>
          <XAxis type="number" hide domain={[0, max ?? 'dataMax']} /><YAxis type="category" dataKey="name" {...axis} width={92} interval={0} />
          <Tooltip contentStyle={box} cursor={{ fill: 'rgba(160,200,215,.08)' }} formatter={(v) => [`${Number(v).toFixed(byBand ? 0 : 1)}${unit}`, byBand ? 'Highest score' : 'Value']} />
          <Bar dataKey="value" fill={RAIN} radius={[0, 4, 4, 0]} barSize={14} isAnimationActive={false} label={{ position: 'right', fill: '#eaf2f1', fontSize: 12, formatter: (v: unknown) => `${Math.round(Number(v))}${unit}` }}>
            {byBand && rows.map((r) => <Cell key={r.name} fill={BANDS[bandOf(r.value)].color} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MonthBars({ rows }: { rows: { month: string; recent: number; usual: number }[] }) {
  return (
    <>
      <div className="legend"><span><i style={{ background: RAIN }} />Last 12 months</span><span><i style={{ background: '#6f8794' }} />Average of the 4 years before</span></div>
      <div className="chart" role="img" aria-label="Monthly rain compared with the average of the four years before">
        <ResponsiveContainer width="100%" height={250}>
          <BarChart data={rows} margin={{ top: 10, right: 8, left: -10, bottom: 0 }} barGap={2} barCategoryGap="22%">
            <CartesianGrid stroke="rgba(160,200,215,.09)" vertical={false} /><XAxis dataKey="month" {...axis} minTickGap={6} /><YAxis {...axis} width={52} />
            <Tooltip contentStyle={box} cursor={{ fill: 'rgba(160,200,215,.08)' }} formatter={(v, n) => [`${Number(v).toFixed(0)} mm`, n === 'recent' ? 'Last 12 months' : 'Usual']} />
            <Bar dataKey="recent" fill={RAIN} radius={[4, 4, 0, 0]} maxBarSize={20} isAnimationActive={false} /><Bar dataKey="usual" fill="#6f8794" radius={[4, 4, 0, 0]} maxBarSize={20} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}
