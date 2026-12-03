// Seletor de quantidade de processos com tempo estimado (versão acadêmica).
// Em vez de um campo aberto ("0 = todos"), o usuário escolhe entre poucas opções e vê,
// antes de começar, quanto a busca deve demorar — para não disparar sem saber uma coleta enorme.
import React from 'react'
import { Clock } from 'lucide-react'

export const OPCOES_QTD = [20, 50, 100, 200] as const
export const MAX_QTD = 200

export type Modo = 'api' | 'scraping'

// Estimativas medidas em coletas reais (dez/2026):
// - API (DJEN + DataJud): 30 processos em ~47 s; o DataJud oscila, por isso a faixa é larga.
// - Scraping (e-SAJ): cada processo abre 1 página por sistema marcado, com pausa de cortesia
//   entre requisições (delay médio + tempo de resposta ≈ 2,3 s por página).
export function estimarSegundos(n: number, modo: Modo, paginasPorProcesso = 1, delayMedioMs = 1150): [number, number] {
  if (modo === 'api') {
    const base = 15 + 1.1 * n
    return [base * 0.7, base * 1.8]
  }
  const porPagina = delayMedioMs / 1000 + 1.2
  const base = 5 + Math.ceil(n / 10) * porPagina + n * paginasPorProcesso * porPagina
  return [base * 0.8, base * 1.5]
}

const fmt = (s: number): string => {
  if (s < 60) return `${Math.max(10, Math.round(s / 10) * 10)} s`
  const m = s / 60
  return `${m < 10 ? Math.round(m * 2) / 2 : Math.round(m)} min`.replace('.', ',')
}

export function textoEstimativa(n: number, modo: Modo, paginasPorProcesso?: number, delayMedioMs?: number): string {
  const [a, b] = estimarSegundos(n, modo, paginasPorProcesso, delayMedioMs)
  const fa = fmt(a), fb = fmt(b)
  return fa === fb ? `≈ ${fa}` : `${fa} a ${fb}`
}

interface Props {
  valor: number
  onChange: (n: number) => void
  modo: Modo
  paginasPorProcesso?: number
  delayMedioMs?: number
  disabled?: boolean
  rotulo?: string
}

export default function QuantidadeProcessos({ valor, onChange, modo, paginasPorProcesso, delayMedioMs, disabled, rotulo = 'Nº de processos' }: Props): React.ReactElement {
  const longa = valor >= 100
  return (
    <div>
      <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{rotulo}</div>
      <div className="flex gap-1">
        {OPCOES_QTD.map((n) => (
          <button
            key={n}
            type="button"
            disabled={disabled}
            onClick={() => onChange(n)}
            className={`flex-1 rounded-lg border px-2 py-1.5 text-xs font-semibold transition ${
              valor === n ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
            }`}
          >
            {n}
          </button>
        ))}
      </div>
      <div className={`mt-1.5 flex items-center gap-1.5 text-[11px] ${longa ? 'text-amber-700' : 'text-slate-500'}`}>
        <Clock size={12} />
        <span>
          Tempo estimado: <b>{textoEstimativa(valor, modo, paginasPorProcesso, delayMedioMs)}</b>
          {longa ? ' · busca longa; para um teste rápido, use 20 ou 50' : ''}
        </span>
      </div>
    </div>
  )
}
