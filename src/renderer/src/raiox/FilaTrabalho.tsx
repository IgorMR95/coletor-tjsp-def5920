import React from 'react'
import type { ResultadoReu } from '@shared/raiox'
import { COR, COR_BG, nivelDoVeredito, fmtCNPJ, fmtData } from '@shared/raiox'

// Fila de trabalho — tabela densa, ordenada por gravidade (o que exige petição hoje no topo).
export const FilaTrabalho: React.FC<{ resultados: ResultadoReu[]; onAbrir: (idx: number) => void }> = ({
  resultados,
  onAbrir
}) => {
  if (!resultados.length) {
    return (
      <div className="max-w-[60ch] py-12 text-slate-500">
        <strong className="mb-1.5 block text-[17px] text-slate-800">Nenhum executado analisado ainda.</strong>
        Cole a lista acima e clique em Analisar. Os réus aparecem aqui ordenados por gravidade — o que exige petição hoje
        fica no topo.
      </div>
    )
  }

  const Th: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
    <th className="whitespace-nowrap border-b border-slate-300 px-3 pb-2.5 text-left text-[10.5px] font-semibold uppercase tracking-[0.14em] text-slate-500">
      {children}
    </th>
  )

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            <Th />
            <Th>Executado</Th>
            <Th>Processo</Th>
            <Th>Situação cadastral</Th>
            <Th>Sinal principal</Th>
            <Th>Veredito</Th>
          </tr>
        </thead>
        <tbody>
          {resultados.map((r, idx) => {
            const nivel = r.analise ? nivelDoVeredito(r.analise.veredito) : null
            const cor = r.erro ? '#BFBFB8' : nivel ? COR[nivel] : '#BFBFB8'
            const principal = r.erro ? '—' : r.analise?.sinais[0]?.titulo ?? '—'
            return (
              <tr
                key={idx}
                tabIndex={0}
                onClick={() => onAbrir(idx)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onAbrir(idx)
                  }
                }}
                className="cursor-pointer align-top hover:bg-slate-50"
              >
                <td className="w-[5px] p-0" style={{ background: cor }} />
                <td className="border-b border-slate-200 px-3 py-3">
                  <span className="font-semibold text-slate-800">{r.erro ? '—' : r.api?.razao_social || '—'}</span>
                  <div className="text-[12.5px] tabular-nums text-slate-500">{fmtCNPJ(r.entrada.cnpj) || r.entrada.cnpj}</div>
                </td>
                <td className="border-b border-slate-200 px-3 py-3 tabular-nums text-slate-600">
                  {r.entrada.processo || '—'}
                  <div className="text-[12.5px] text-slate-500">
                    {r.entrada.ajuizamento ? 'aj. ' + fmtData(r.entrada.ajuizamento) : 'sem data'}
                  </div>
                </td>
                <td className="border-b border-slate-200 px-3 py-3 text-slate-700">
                  {r.erro ? '—' : r.analise?.situacao}
                  <div className="text-[12.5px] text-slate-500">{r.erro ? '' : fmtData(r.analise?.dataSituacao)}</div>
                </td>
                <td className="max-w-[300px] border-b border-slate-200 px-3 py-3 text-slate-700">
                  {r.erro ? <span className="text-[12.5px] text-slate-500">{r.erro}</span> : principal}
                </td>
                <td className="border-b border-slate-200 px-3 py-3">
                  {r.erro ? (
                    <span className="whitespace-nowrap px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wide text-slate-500" style={{ background: '#E8E8E3' }}>
                      Erro
                    </span>
                  ) : (
                    nivel && (
                      <span
                        className="whitespace-nowrap px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wide"
                        style={{ background: COR_BG[nivel], color: COR[nivel] }}
                      >
                        {r.analise?.veredito}
                      </span>
                    )
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export default FilaTrabalho
