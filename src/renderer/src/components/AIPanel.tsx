import React, { useState } from 'react'
import { Sparkles, Loader2, Copy, Check } from 'lucide-react'
import type { CollectionOptions, CollectionResult, AnaliseEstrategica, IaTemplate } from '@shared/types'

interface Props {
  result: CollectionResult
  options: CollectionOptions
  setOptions: React.Dispatch<React.SetStateAction<CollectionOptions>>
}

const IA_TEMPLATES: [IaTemplate, string][] = [
  ['passivo', 'Análise de passivo / risco'],
  ['exito', 'Taxa de êxito por assunto/vara'],
  ['tempo', 'Tempo de tramitação'],
  ['custom', 'Prompt personalizado']
]

// Renderizador de markdown minimalista (títulos, negrito, listas).
function renderMarkdown(md: string): React.ReactNode {
  const lines = md.split(/\r?\n/)
  const out: React.ReactNode[] = []
  let list: string[] = []
  const flush = (): void => {
    if (list.length) {
      out.push(
        <ul key={`ul-${out.length}`} className="list-disc pl-5 space-y-1 my-2">
          {list.map((li, i) => (
            <li key={i} dangerouslySetInnerHTML={{ __html: inline(li) }} />
          ))}
        </ul>
      )
      list = []
    }
  }
  const inline = (s: string): string =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
  lines.forEach((raw, idx) => {
    const line = raw.trimEnd()
    if (/^#{1,6}\s/.test(line)) {
      flush()
      const level = line.match(/^#+/)![0].length
      const text = line.replace(/^#+\s/, '')
      const cls = level <= 1 ? 'text-lg font-bold mt-3' : level === 2 ? 'text-base font-bold mt-3' : 'text-sm font-bold mt-2'
      out.push(
        <p key={`h-${idx}`} className={`${cls} text-slate-800`} dangerouslySetInnerHTML={{ __html: inline(text) }} />
      )
    } else if (/^[-*]\s/.test(line)) {
      list.push(line.replace(/^[-*]\s/, ''))
    } else if (line === '') {
      flush()
    } else {
      flush()
      out.push(
        <p key={`p-${idx}`} className="text-sm text-slate-600 my-1.5" dangerouslySetInnerHTML={{ __html: inline(line) }} />
      )
    }
  })
  flush()
  return out
}

const AIPanel: React.FC<Props> = ({ result, options, setOptions }) => {
  const [analysis, setAnalysis] = useState<AnaliseEstrategica | undefined>(result.strategy)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const ia = options.ia

  const setIa = (patch: Partial<typeof ia>): void =>
    setOptions((p) => ({ ...p, ia: { ...p.ia, ...patch } }))

  const generate = async (): Promise<void> => {
    setErr(null)
    if (!ia.apiKey) {
      setErr('Informe a API key do Gemini.')
      return
    }
    setLoading(true)
    try {
      const r = await window.api.aiStrategic(
        result.items,
        { ...ia, ativa: true },
        options.query || options.cjpg.pesquisaLivre
      )
      setAnalysis(r)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 h-full">
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex items-center gap-2 text-slate-700">
          <Sparkles size={16} className="text-brand-600" />
          <h3 className="text-sm font-bold">Análise por IA</h3>
        </div>
        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">API key (Gemini)</label>
          <input
            type="password"
            className="w-full p-2 border border-slate-300 rounded-lg text-sm"
            placeholder="AIza..."
            value={ia.apiKey}
            onChange={(e) => setIa({ apiKey: e.target.value })}
          />
        </div>
        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Modelo de análise</label>
          <select
            className="w-full p-2 border border-slate-300 rounded-lg text-sm"
            value={ia.template}
            onChange={(e) => setIa({ template: e.target.value as IaTemplate })}
          >
            {IA_TEMPLATES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
        {ia.template === 'custom' && (
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Prompt</label>
            <textarea
              className="w-full p-2 border border-slate-300 rounded-lg text-xs h-28"
              placeholder="Descreva a análise que você quer..."
              value={ia.promptCustom}
              onChange={(e) => setIa({ promptCustom: e.target.value })}
            />
          </div>
        )}
        {err && <p className="text-[11px] text-red-600">{err}</p>}
        <button
          onClick={generate}
          disabled={loading}
          className="w-full flex items-center justify-center gap-2 bg-brand-600 hover:bg-brand-700 text-white font-bold py-2.5 rounded-lg disabled:opacity-60"
        >
          {loading ? <Loader2 className="animate-spin" size={16} /> : <Sparkles size={16} />}
          Gerar análise
        </button>
        <p className="text-[10px] text-slate-400">
          Baseado em {result.items.length} processos coletados (amostra de até 60 enviada à IA).
        </p>
      </div>

      <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5 shadow-sm overflow-auto">
        {analysis ? (
          <>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-base font-bold text-slate-800">{analysis.titulo}</h2>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(analysis.texto_markdown)
                  setCopied(true)
                  setTimeout(() => setCopied(false), 1500)
                }}
                className="flex items-center gap-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 px-2.5 py-1 rounded-lg"
              >
                {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copiado' : 'Copiar'}
              </button>
            </div>
            <div className="prose-sm max-w-none">{renderMarkdown(analysis.texto_markdown)}</div>
          </>
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-slate-400">
            <Sparkles size={48} className="opacity-20 mb-3" />
            <p className="text-sm font-semibold">Configure e gere a análise estratégica.</p>
          </div>
        )}
      </div>
    </div>
  )
}

export default AIPanel
