import React from 'react'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  Cell,
  PieChart,
  Pie,
  LineChart,
  Line,
  ComposedChart,
  CartesianGrid,
  LabelList,
  ScatterChart,
  Scatter,
  Treemap,
  FunnelChart,
  Funnel
} from 'recharts'

const AXIS = { fontSize: 11, fill: '#475569' }
const GRID = '#e2e8f0'

const fmtInt = (n: number): string => n.toLocaleString('pt-BR')
export const fmtBRLshort = (n: number): string => {
  if (Math.abs(n) >= 1_000_000) return `R$ ${(n / 1_000_000).toFixed(1)}M`
  if (Math.abs(n) >= 1_000) return `R$ ${(n / 1_000).toFixed(0)}k`
  return `R$ ${n.toFixed(0)}`
}

// Barras horizontais simples
export const BarH: React.FC<{
  data: { key: string; value: number }[]
  width?: number
  height?: number
  color?: string
  valueFmt?: (n: number) => string
}> = ({ data, width = 520, height = 240, color = '#2f6df6', valueFmt = fmtInt }) => (
  <BarChart layout="vertical" width={width} height={height} data={data} margin={{ left: 8, right: 40, top: 4, bottom: 4 }}>
    <CartesianGrid horizontal={false} stroke={GRID} />
    <XAxis type="number" tick={AXIS} />
    <YAxis type="category" dataKey="key" width={160} tick={{ fontSize: 10, fill: '#475569' }} />
    <Tooltip formatter={(v: number) => valueFmt(v)} />
    <Bar dataKey="value" fill={color} radius={[0, 4, 4, 0]}>
      <LabelList dataKey="value" position="right" formatter={valueFmt} style={{ fontSize: 10, fill: '#334155' }} />
    </Bar>
  </BarChart>
)

// Barras verticais (histograma / categorias)
export const BarV: React.FC<{
  data: { key: string; value: number }[]
  width?: number
  height?: number
  color?: string
}> = ({ data, width = 520, height = 240, color = '#2f6df6' }) => (
  <BarChart width={width} height={height} data={data} margin={{ left: 0, right: 8, top: 12, bottom: 4 }}>
    <CartesianGrid vertical={false} stroke={GRID} />
    <XAxis dataKey="key" tick={AXIS} />
    <YAxis tick={AXIS} allowDecimals={false} />
    <Tooltip />
    <Bar dataKey="value" fill={color} radius={[4, 4, 0, 0]}>
      <LabelList dataKey="value" position="top" style={{ fontSize: 10, fill: '#334155' }} />
    </Bar>
  </BarChart>
)

// Barras empilhadas (absolutas ou 100%) por categorias
export const StackedBar: React.FC<{
  data: Record<string, string | number>[]
  xKey: string
  keys: string[]
  colors: Record<string, string>
  width?: number
  height?: number
  percent?: boolean
}> = ({ data, xKey, keys, colors, width = 520, height = 260, percent }) => {
  const norm = percent
    ? data.map((row) => {
        const total = keys.reduce((s, k) => s + (Number(row[k]) || 0), 0) || 1
        const out: Record<string, string | number> = { [xKey]: row[xKey] }
        keys.forEach((k) => (out[k] = Math.round(((Number(row[k]) || 0) / total) * 1000) / 10))
        return out
      })
    : data
  return (
    <BarChart width={width} height={height} data={norm} margin={{ left: 0, right: 8, top: 8, bottom: 4 }}>
      <CartesianGrid vertical={false} stroke={GRID} />
      <XAxis dataKey={xKey} tick={AXIS} />
      <YAxis tick={AXIS} allowDecimals={false} unit={percent ? '%' : ''} />
      <Tooltip />
      <Legend wrapperStyle={{ fontSize: 10 }} />
      {keys.map((k) => (
        <Bar key={k} dataKey={k} stackId="a" fill={colors[k] || '#94a3b8'} />
      ))}
    </BarChart>
  )
}

// Donut
export const Donut: React.FC<{
  data: { name: string; value: number }[]
  colors: Record<string, string>
  width?: number
  height?: number
}> = ({ data, colors, width = 360, height = 240 }) => (
  <PieChart width={width} height={height}>
    <Pie data={data} dataKey="value" nameKey="name" innerRadius={55} outerRadius={90} paddingAngle={2}>
      {data.map((d) => (
        <Cell key={d.name} fill={colors[d.name] || '#94a3b8'} />
      ))}
    </Pie>
    <Tooltip />
    <Legend wrapperStyle={{ fontSize: 10 }} />
  </PieChart>
)

// Linha (uma ou mais séries)
export const LineSeries: React.FC<{
  data: Record<string, string | number>[]
  xKey: string
  lines: { key: string; color: string; name?: string }[]
  width?: number
  height?: number
  yUnit?: string
}> = ({ data, xKey, lines, width = 520, height = 240, yUnit }) => (
  <LineChart width={width} height={height} data={data} margin={{ left: 0, right: 16, top: 8, bottom: 4 }}>
    <CartesianGrid stroke={GRID} />
    <XAxis dataKey={xKey} tick={AXIS} />
    <YAxis tick={AXIS} unit={yUnit} />
    <Tooltip />
    {lines.length > 1 && <Legend wrapperStyle={{ fontSize: 10 }} />}
    {lines.map((l) => (
      <Line key={l.key} type="monotone" dataKey={l.key} stroke={l.color} strokeWidth={2} dot={{ r: 3 }} name={l.name || l.key} />
    ))}
  </LineChart>
)

// Pareto (barras + linha de % acumulado, dois eixos)
export const Pareto: React.FC<{
  data: { label: string; valor: number; cumPct: number }[]
  width?: number
  height?: number
}> = ({ data, width = 540, height = 260 }) => (
  <ComposedChart width={width} height={height} data={data} margin={{ left: 8, right: 16, top: 8, bottom: 30 }}>
    <CartesianGrid stroke={GRID} />
    <XAxis dataKey="label" tick={{ fontSize: 8, fill: '#475569' }} angle={-35} textAnchor="end" interval={0} height={40} />
    <YAxis yAxisId="l" tick={AXIS} tickFormatter={fmtBRLshort} />
    <YAxis yAxisId="r" orientation="right" tick={AXIS} unit="%" domain={[0, 100]} />
    <Tooltip formatter={(v: number, n: string) => (n === 'cumPct' ? `${v}%` : fmtBRLshort(v))} />
    <Bar yAxisId="l" dataKey="valor" fill="#2f6df6" radius={[3, 3, 0, 0]} />
    <Line yAxisId="r" type="monotone" dataKey="cumPct" stroke="#ef4444" strokeWidth={2} dot={{ r: 2 }} />
  </ComposedChart>
)

// Heatmap mês × ano (HTML/CSS — exporta bem em PNG)
const MESES = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D']
export const Heatmap: React.FC<{
  anos: number[]
  matrix: number[][]
  max: number
}> = ({ anos, matrix, max }) => {
  const color = (v: number): string => {
    if (v === 0) return '#f1f5f9'
    const t = max ? v / max : 0
    const light = 92 - Math.round(t * 55)
    return `hsl(217, 80%, ${light}%)`
  }
  return (
    <div className="inline-block">
      <div className="grid" style={{ gridTemplateColumns: `40px repeat(12, 24px)`, gap: 2 }}>
        <div />
        {MESES.map((m, i) => (
          <div key={i} className="text-[9px] text-center text-slate-400 font-bold">
            {m}
          </div>
        ))}
        {anos.map((ano, r) => (
          <React.Fragment key={ano}>
            <div className="text-[10px] text-slate-500 font-bold flex items-center">{ano}</div>
            {matrix[r].map((v, c) => (
              <div
                key={c}
                title={`${v} processos`}
                className="rounded-sm flex items-center justify-center"
                style={{ width: 24, height: 20, background: color(v) }}
              >
                {v > 0 && <span className="text-[8px] text-slate-700">{v}</span>}
              </div>
            ))}
          </React.Fragment>
        ))}
      </div>
    </div>
  )
}

// Combo: barras (eixo esq.) + linha (eixo dir.)
export const ComboBarLine: React.FC<{
  data: Record<string, string | number | null>[]
  xKey: string
  barKey: string
  lineKey: string
  barName?: string
  lineName?: string
  lineUnit?: string
  barColor?: string
  lineColor?: string
  barFmt?: (n: number) => string
  width?: number
  height?: number
}> = ({
  data,
  xKey,
  barKey,
  lineKey,
  barName,
  lineName,
  lineUnit,
  barColor = '#2f6df6',
  lineColor = '#ef4444',
  barFmt,
  width = 540,
  height = 250
}) => (
  <ComposedChart width={width} height={height} data={data} margin={{ left: 4, right: 16, top: 12, bottom: 4 }}>
    <CartesianGrid stroke={GRID} />
    <XAxis dataKey={xKey} tick={AXIS} />
    <YAxis yAxisId="l" tick={AXIS} tickFormatter={barFmt} />
    <YAxis yAxisId="r" orientation="right" tick={AXIS} unit={lineUnit} />
    <Tooltip formatter={(v: number, n: string) => (barFmt && n === barName ? barFmt(v) : v)} />
    <Legend wrapperStyle={{ fontSize: 10 }} />
    <Bar yAxisId="l" dataKey={barKey} name={barName || barKey} fill={barColor} radius={[3, 3, 0, 0]} />
    <Line yAxisId="r" type="monotone" dataKey={lineKey} name={lineName || lineKey} stroke={lineColor} strokeWidth={2} dot={{ r: 3 }} connectNulls />
  </ComposedChart>
)

// Dispersão valor × tempo
export const ScatterValTempo: React.FC<{
  data: { x: number; y: number }[]
  width?: number
  height?: number
}> = ({ data, width = 540, height = 250 }) => (
  <ScatterChart width={width} height={height} margin={{ left: 8, right: 16, top: 12, bottom: 16 }}>
    <CartesianGrid stroke={GRID} />
    <XAxis type="number" dataKey="x" name="Tempo" unit="m" tick={AXIS} label={{ value: 'meses até sentença', position: 'insideBottom', offset: -8, fontSize: 10, fill: '#64748b' }} />
    <YAxis type="number" dataKey="y" name="Valor" tick={AXIS} tickFormatter={fmtBRLshort} width={70} />
    <Tooltip formatter={(v: number, n: string) => (n === 'Valor' ? fmtBRLshort(v) : `${v} m`)} />
    <Scatter data={data} fill="#2f6df6" fillOpacity={0.5} />
  </ScatterChart>
)

// Funil de fase processual
export const FunnelW: React.FC<{
  data: { name: string; value: number; fill: string }[]
  width?: number
  height?: number
}> = ({ data, width = 420, height = 240 }) => (
  <FunnelChart width={width} height={height}>
    <Tooltip />
    <Funnel data={data} dataKey="value" isAnimationActive={false}>
      <LabelList position="right" dataKey="name" style={{ fontSize: 11, fill: '#334155' }} />
      <LabelList position="center" dataKey="value" style={{ fontSize: 11, fill: '#fff', fontWeight: 700 }} />
    </Funnel>
  </FunnelChart>
)

// Treemap (assuntos por volume)
const TM_COLORS = ['#1f5ae0', '#2f6df6', '#3b82f6', '#60a5fa', '#0ea5e9', '#6366f1', '#7c3aed', '#0891b2']
interface TMNodeProps {
  x?: number
  y?: number
  width?: number
  height?: number
  index?: number
  name?: string
  size?: number
}
const TreemapNode: React.FC<TMNodeProps> = ({ x = 0, y = 0, width = 0, height = 0, index = 0, name, size }) => (
  <g>
    <rect x={x} y={y} width={width} height={height} style={{ fill: TM_COLORS[index % TM_COLORS.length], stroke: '#fff', strokeWidth: 2 }} />
    {width > 60 && height > 26 && (
      <text x={x + 5} y={y + 15} fill="#fff" fontSize={9} fontWeight={600}>
        {(name || '').slice(0, Math.floor(width / 6))}
      </text>
    )}
    {width > 40 && height > 26 && (
      <text x={x + 5} y={y + 28} fill="#e0e7ff" fontSize={9}>
        {size}
      </text>
    )}
  </g>
)
export const TreemapChart: React.FC<{
  data: { name: string; size: number }[]
  width?: number
  height?: number
}> = ({ data, width = 540, height = 260 }) => (
  <Treemap
    width={width}
    height={height}
    data={data}
    dataKey="size"
    isAnimationActive={false}
    content={<TreemapNode /> as unknown as React.ReactElement}
  />
)

// Barras de dispersão (boxplot simplificado: min–p90 com caixa p25–p75 e mediana)
export const SpreadBars: React.FC<{
  data: { key: string; min: number; p25: number; median: number; p75: number; p90: number; count: number }[]
}> = ({ data }) => {
  const max = Math.max(1, ...data.map((d) => d.p90))
  const pos = (v: number): number => (v / max) * 100
  return (
    <div className="space-y-3 pt-1">
      {data.map((d) => (
        <div key={d.key}>
          <div className="flex justify-between text-[10px] text-slate-600 mb-1">
            <span className="truncate pr-2" title={d.key}>{d.key}</span>
            <span className="text-slate-400 shrink-0">mediana {d.median}m · n={d.count}</span>
          </div>
          <div className="relative h-4 bg-slate-100 rounded">
            {/* whisker min–p90 */}
            <div className="absolute top-1/2 h-px bg-slate-300" style={{ left: `${pos(d.min)}%`, width: `${pos(d.p90) - pos(d.min)}%` }} />
            {/* caixa p25–p75 */}
            <div className="absolute top-0 h-4 bg-brand-500/30 border border-brand-500 rounded-sm" style={{ left: `${pos(d.p25)}%`, width: `${Math.max(1, pos(d.p75) - pos(d.p25))}%` }} />
            {/* mediana */}
            <div className="absolute top-0 h-4 w-0.5 bg-brand-700" style={{ left: `${pos(d.median)}%` }} />
          </div>
        </div>
      ))}
      <div className="text-[9px] text-slate-400 pt-1">Eixo: meses (0 a {max}). Caixa = p25–p75, traço = mediana, linha fina = min–p90.</div>
    </div>
  )
}
