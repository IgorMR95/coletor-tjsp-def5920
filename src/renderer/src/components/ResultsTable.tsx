import React, { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import type { RelatorioUnificado } from '@shared/types'

const ResultsTable: React.FC<{ items: RelatorioUnificado[] }> = ({ items }) => {
  const [q, setQ] = useState('')
  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (!t) return items
    return items.filter((i) =>
      [i.numero, i.classe, i.assunto, i.vara_atual, i.partes_raw, i.resultado_sentenca]
        .join(' ')
        .toLowerCase()
        .includes(t)
    )
  }, [q, items])

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm flex flex-col h-full overflow-hidden">
      <div className="p-3 border-b border-slate-100 flex items-center gap-2">
        <Search size={15} className="text-slate-400" />
        <input
          className="flex-1 text-sm outline-none"
          placeholder="Filtrar por número, parte, assunto, vara, resultado..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="text-[11px] text-slate-400 font-semibold">{filtered.length} / {items.length}</span>
      </div>
      <div className="overflow-auto flex-1">
        <table className="w-full text-xs text-left min-w-[1000px]">
          <thead className="text-[10px] uppercase text-slate-400 bg-slate-50 font-black sticky top-0">
            <tr>
              <th className="px-3 py-2.5">Processo</th>
              <th className="px-3 py-2.5">Classe / Assunto</th>
              <th className="px-3 py-2.5">Vara / Comarca</th>
              <th className="px-3 py-2.5">Distrib.</th>
              <th className="px-3 py-2.5">Valor</th>
              <th className="px-3 py-2.5">Sentença</th>
              <th className="px-3 py-2.5">2º/TR</th>
              <th className="px-3 py-2.5">Partes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((r, i) => (
              <tr key={i} className="hover:bg-brand-50/40">
                <td className="px-3 py-2.5 font-bold text-brand-700 whitespace-nowrap">{r.numero}</td>
                <td className="px-3 py-2.5">
                  <div className="font-semibold text-slate-700 line-clamp-1" title={r.classe}>
                    {r.classe}
                  </div>
                  <div className="text-[10px] text-slate-400 line-clamp-1" title={r.assunto}>
                    {r.assunto}
                  </div>
                </td>
                <td className="px-3 py-2.5">
                  <div className="line-clamp-1" title={r.vara_atual}>
                    {r.vara_atual}
                  </div>
                  <div className="text-[10px] text-slate-400">{r.comarca}</div>
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">{r.data_distribuicao}</td>
                <td className="px-3 py-2.5 whitespace-nowrap">{r.valor_acao}</td>
                <td className="px-3 py-2.5">
                  {r.tem_sentenca ? (
                    <span className="inline-block px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                      {r.resultado_sentenca}
                    </span>
                  ) : (
                    <span className="text-slate-300">—</span>
                  )}
                </td>
                <td className="px-3 py-2.5 text-center">
                  {r.tem_segundo_grau ? '⬆️' : ''}
                  {r.tem_juizado_especial ? '🟣' : ''}
                </td>
                <td className="px-3 py-2.5">
                  <div className="line-clamp-2 text-[10px] max-w-[260px]" title={r.partes_raw}>
                    {r.partes_raw}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export default ResultsTable
