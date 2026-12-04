import React, { useState } from 'react'
import type { EntradaReu, ResultadoReu } from '@shared/raiox'
import { EntradaExecutados } from './EntradaExecutados'
import { FilaTrabalho } from './FilaTrabalho'
import { Painel } from './Painel'
import { Dossie } from './Dossie'
import { Parecer } from './Parecer'

// Triagem de executados: CNPJ + data de ajuizamento -> sinais, veredito, dossiê e parecer.
// É o fluxo de decisão do projeto: a ferramenta aponta o veredito e o fundamento; o parecer
// só sai depois que alguém confirma a revisão humana (ver Parecer.tsx).

const EXEMPLO = '47.960.950/0001-21 ; 0000000-00.2023.8.26.0100 ; 15/03/2023 ; 25000'

// "dd/mm/aaaa" ou "aaaa-mm-dd" -> "aaaa-mm-dd"; qualquer outra coisa -> null
function dataISO(s: string): string | null {
  const t = s.trim()
  let m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return m ? t : null
}

// "50.000,00" / "50000" / "R$ 50.000" -> número
function valorNum(s: string): number | null {
  const t = s.replace(/[R$\s]/g, '')
  if (!t) return null
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/\.(?=\d{3}(\D|$))/g, ''))
  return isFinite(n) ? n : null
}

export function lerEntrada(texto: string): EntradaReu[] {
  return texto
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [cnpj = '', processo = '', data = '', valor = ''] = l.split(';').map((x) => x.trim())
      return { cnpj: cnpj.replace(/\D/g, ''), processo: processo || undefined, ajuizamento: dataISO(data), valor: valorNum(valor) }
    })
}

type Aba = 'fila' | 'painel' | 'dossie' | 'parecer'

export const TriagemApp: React.FC = () => {
  const [texto, setTexto] = useState('')
  const [running, setRunning] = useState(false)
  const [status, setStatus] = useState('Uma linha por executado. Até 20 por vez.')
  const [res, setRes] = useState<ResultadoReu[]>([])
  const [sel, setSel] = useState<number | null>(null)
  const [aba, setAba] = useState<Aba>('fila')

  async function analisar(): Promise<void> {
    const reus = lerEntrada(texto).slice(0, 20)
    if (!reus.length) {
      setStatus('Cole ao menos uma linha (ou use o exemplo).')
      return
    }
    setRunning(true)
    setRes([])
    setSel(null)
    setAba('fila')
    const off = window.api.onRaioxProgress((e) => setStatus(e.message))
    try {
      const r = await window.api.analisarExecutados(reus)
      setRes(r)
      const comErro = r.filter((x) => x.erro).length
      setStatus(`${r.length} analisado(s)${comErro ? ` · ${comErro} com erro` : ''}. Clique numa linha para o dossiê.`)
    } catch (e) {
      setStatus('Falha na análise: ' + (e as Error).message)
    } finally {
      off()
      setRunning(false)
    }
  }

  const abrir = (i: number): void => {
    setSel(i)
    setAba('dossie')
  }
  const r = sel != null ? res[sel] : undefined
  const Tab: React.FC<{ id: Aba; children: React.ReactNode; off?: boolean }> = ({ id, children, off }) => (
    <button
      onClick={() => setAba(id)}
      disabled={off}
      className={`rounded-md px-4 py-1.5 text-xs font-bold transition disabled:opacity-40 ${aba === id ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
    >
      {children}
    </button>
  )

  return (
    <div className="flex h-full min-h-0">
      <aside className="w-80 shrink-0 overflow-y-auto border-r border-slate-200 bg-white">
        <EntradaExecutados value={texto} onChange={setTexto} onAnalisar={analisar} onLimpar={() => { setTexto(''); setRes([]); setSel(null) }} running={running} status={status} />
        <div className="px-4 pb-4">
          <button onClick={() => setTexto(EXEMPLO)} disabled={running} className="text-[11.5px] font-semibold text-brand-700 underline disabled:opacity-40">
            Preencher com um exemplo
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto p-6">
        <div className="mb-5 flex gap-1 rounded-lg border border-slate-200 bg-white p-1 w-fit">
          <Tab id="fila">Fila de trabalho</Tab>
          <Tab id="painel" off={!res.length}>Painel</Tab>
          <Tab id="dossie" off={!r}>Dossiê</Tab>
          <Tab id="parecer" off={!r}>Parecer</Tab>
        </div>
        {aba === 'fila' && <FilaTrabalho resultados={res} onAbrir={abrir} />}
        {aba === 'painel' && <Painel resultados={res} />}
        {aba === 'dossie' && <Dossie r={r} />}
        {aba === 'parecer' && <Parecer r={r} />}
      </main>
    </div>
  )
}

export default TriagemApp
