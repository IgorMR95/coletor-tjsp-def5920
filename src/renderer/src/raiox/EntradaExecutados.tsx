import React from 'react'
import { Search } from 'lucide-react'

// Formulário lateral (sidebar) — mesmo lugar/estilo do formulário do Coletor.
export const EntradaExecutados: React.FC<{
  value: string
  onChange: (v: string) => void
  onAnalisar: () => void
  onLimpar: () => void
  running: boolean
  status: string
}> = ({ value, onChange, onAnalisar, onLimpar, running, status }) => {
  return (
    <div className="flex flex-col gap-4 p-4">
      <div>
        <h2 className="text-sm font-bold text-slate-800">Executados</h2>
        <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
          Uma linha por réu, campos separados por <code className="bg-slate-100 px-1 text-[11px]">;</code> — CNPJ ; nº do
          processo ; data de ajuizamento ; valor. A <strong className="text-slate-700">data de ajuizamento</strong>{' '}
          destrava o sinal principal.
        </p>
      </div>

      <textarea
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={running}
        placeholder={'00.000.000/0001-00 ; 1234567-89.2020.8.26.0100 ; 10/06/2020 ; 50000'}
        className="min-h-[150px] w-full resize-y rounded-lg border border-slate-300 bg-white p-3 font-mono text-[13px] leading-relaxed text-slate-800 outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500 disabled:opacity-60"
      />

      <button
        onClick={onAnalisar}
        disabled={running}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Search size={16} /> {running ? 'Analisando…' : 'Analisar'}
      </button>

      <div className="flex items-center justify-between">
        <button
          onClick={onLimpar}
          disabled={running}
          className="text-xs font-semibold text-slate-500 hover:text-slate-700 disabled:opacity-40"
        >
          Limpar
        </button>
        <span className="text-[11px] text-slate-400">consulta ~1,2 s por CNPJ</span>
      </div>

      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[12px] text-slate-500">{status}</div>
    </div>
  )
}

export default EntradaExecutados
