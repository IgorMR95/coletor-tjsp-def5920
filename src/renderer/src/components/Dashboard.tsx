import React, { useMemo, useRef } from 'react'
import { Download, FileText, Gavel, Layers, Clock, DollarSign, Scale, TrendingUp } from 'lucide-react'
import type { CollectionResult } from '@shared/types'
import { computeKpis } from '@shared/analysis'
import { exportElementPDF, exportElementPNG } from '../report/exportClient'

const brl = (n: number): string =>
  n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })

const Kpi: React.FC<{ icon: React.ReactNode; label: string; value: string; sub?: string }> = ({
  icon,
  label,
  value,
  sub
}) => (
  <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
    <div className="flex items-center gap-2 text-slate-400 mb-1.5">
      {icon}
      <span className="text-[10px] font-black uppercase tracking-wider">{label}</span>
    </div>
    <div className="text-2xl font-bold text-slate-800 leading-none">{value}</div>
    {sub && <div className="text-[11px] text-slate-400 mt-1">{sub}</div>}
  </div>
)

const BarList: React.FC<{ title: string; data: [string, number][]; color?: string }> = ({
  title,
  data,
  color = 'bg-brand-500'
}) => {
  const max = Math.max(1, ...data.map((d) => d[1]))
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
      <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-3">{title}</h4>
      {data.length === 0 ? (
        <p className="text-xs text-slate-400">Sem dados.</p>
      ) : (
        <div className="space-y-2">
          {data.map(([k, v]) => (
            <div key={k}>
              <div className="flex justify-between text-[11px] text-slate-600 mb-0.5">
                <span className="truncate pr-2" title={k}>
                  {k}
                </span>
                <span className="font-bold shrink-0">{v}</span>
              </div>
              <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                <div className={`h-full ${color}`} style={{ width: `${(v / max) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const Dashboard: React.FC<{ result: CollectionResult }> = ({ result }) => {
  const kpis = useMemo(() => computeKpis(result.items), [result.items])
  const ref = useRef<HTMLDivElement | null>(null)
  const stamp = new Date().toISOString().slice(0, 10)

  return (
    <div className="space-y-4">
      <div className="flex justify-end gap-2">
        <button
          onClick={() => ref.current && exportElementPNG(ref.current, `dashboard_tjsp_${stamp}.png`)}
          className="flex items-center gap-1.5 text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-100 px-3 py-1.5 rounded-lg"
        >
          <Download size={14} /> PNG
        </button>
        <button
          onClick={() => ref.current && exportElementPDF(ref.current, `dashboard_tjsp_${stamp}.pdf`, 'p')}
          className="flex items-center gap-1.5 text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-100 px-3 py-1.5 rounded-lg"
        >
          <FileText size={14} /> PDF
        </button>
      </div>

      <div ref={ref} className="space-y-4 bg-slate-50 p-1">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Kpi icon={<Layers size={14} />} label="Processos" value={String(kpis.totalProcs)} />
          <Kpi
            icon={<Gavel size={14} />}
            label="Com sentença"
            value={String(kpis.comSentenca)}
            sub={`${kpis.totalProcs ? Math.round((kpis.comSentenca / kpis.totalProcs) * 100) : 0}%`}
          />
          <Kpi icon={<Scale size={14} />} label="Com 2º grau" value={String(kpis.com2grau)} />
          <Kpi icon={<TrendingUp size={14} />} label="Turma recursal" value={String(kpis.comTurmaRecursal)} />
          <Kpi icon={<DollarSign size={14} />} label="Valor envolvido" value={brl(kpis.valorTotalEnvolvido)} />
          <Kpi icon={<DollarSign size={14} />} label="Condenações (IA)" value={brl(kpis.valorTotalCondenacoes)} />
          <Kpi icon={<DollarSign size={14} />} label="Média condenação" value={brl(kpis.mediaCondenacao)} />
          <Kpi
            icon={<Clock size={14} />}
            label="Tempo médio sentença"
            value={`${Math.round(kpis.mediaTempoSentencaDias)} d`}
            sub={`${(kpis.mediaTempoSentencaDias / 30.44).toFixed(1)} meses`}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <BarList title="Resultados das sentenças" data={kpis.resultadosSentenca} color="bg-emerald-500" />
          <BarList title="Distribuição por ano" data={kpis.porAno} color="bg-indigo-500" />
          <BarList title="Top assuntos" data={kpis.topAssuntos} />
          <BarList title="Top classes" data={kpis.topClasses} color="bg-amber-500" />
          <BarList title="Top varas" data={kpis.topVaras} color="bg-rose-500" />
          <BarList title="Top comarcas" data={kpis.topComarcas} color="bg-cyan-500" />
        </div>
      </div>
    </div>
  )
}

export default Dashboard
