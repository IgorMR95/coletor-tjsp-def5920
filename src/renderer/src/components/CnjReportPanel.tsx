import { useEffect, useRef, useState } from 'react'
import { FileText, Loader2, FolderOpen, CheckCircle2, AlertTriangle } from 'lucide-react'

type Tipo = 'tema' | 'parte' | 'advogado'

const TEMAS = [
  { id: 'neutro', label: 'Neutro (azul)' }
]
const UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO']
const FEDERAIS = ['TRF1','TRF2','TRF3','TRF4','TRF5','TRF6','STJ']

export default function CnjReportPanel(): React.ReactElement {
  const [tipo, setTipo] = useState<Tipo>('tema')
  const [query, setQuery] = useState('')
  const [uf, setUf] = useState('SP')
  const [maxProc, setMaxProc] = useState('300')
  const [todosProc, setTodosProc] = useState(false)
  const [abrangencia, setAbrangencia] = useState<'todos' | 'selecionar'>('todos')
  const [ufsSel, setUfsSel] = useState<Set<string>>(new Set())
  const [incluirFederal, setIncluirFederal] = useState(false)
  const [dataInicio, setDataInicio] = useState('')
  const [dataFim, setDataFim] = useState('')
  const [meio, setMeio] = useState<'' | 'D' | 'E'>('')
  const [tema, setTema] = useState('neutro')
  const [outDir, setOutDir] = useState<string | null>(null)

  const [loading, setLoading] = useState(false)
  const [prog, setProg] = useState<{ message: string; percentage: number } | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [feito, setFeito] = useState<{ pdf?: string; html?: string; xlsx?: string } | null>(null)
  const unsubRef = useRef<(() => void) | null>(null)
  useEffect(() => () => unsubRef.current?.(), [])

  const placeholder = tipo === 'tema' ? 'ex.: alienação fiduciária' : tipo === 'parte' ? 'ex.: PORTO SEGURO' : 'ex.: 123456 (OAB) ou nome do advogado'
  const rotuloCampo = tipo === 'tema' ? 'Termo de busca (texto no DJEN)' : tipo === 'parte' ? 'Nome da parte / empresa' : 'OAB (só números) ou nome do advogado'
  const podeGerar = !loading && query.trim().length >= 2

  function toggleUf(u: string): void {
    setUfsSel((s) => { const n = new Set(s); n.has(u) ? n.delete(u) : n.add(u); return n })
  }

  async function gerar(): Promise<void> {
    setErro(null); setFeito(null); setProg({ message: 'Iniciando…', percentage: 1 }); setLoading(true)
    unsubRef.current = window.api.onCnjProgress((e) => setProg(e))
    try {
      const ufs = abrangencia === 'selecionar' ? [...ufsSel] : []
      const tribunais = abrangencia === 'selecionar' && incluirFederal ? FEDERAIS : []
      const res = await window.api.generateCnjReport({
        kind: tipo,
        theme: tema,
        query,
        uf,
        ufs,
        tribunais,
        maxProcessos: todosProc ? 0 : Math.max(20, Number(maxProc) || 300),
        dataInicio: dataInicio || undefined,
        dataFim: dataFim || undefined,
        meio: meio || undefined,
        outDir: outDir || undefined
      })
      if (res.ok) setFeito({ pdf: res.pdf, html: res.html, xlsx: res.xlsx })
      else setErro(res.log)
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setLoading(false); unsubRef.current?.(); unsubRef.current = null
    }
  }

  const lbl = 'text-[10px] font-semibold text-slate-500 uppercase tracking-wide'
  const inp = 'w-full mt-1 px-2.5 py-1.5 text-sm border border-slate-200 rounded-lg'
  const tipoBtn = (k: Tipo, label: string): React.ReactElement => (
    <button onClick={() => setTipo(k)} disabled={loading}
      className={`flex-1 px-2 py-1.5 rounded-lg text-xs font-bold border transition ${tipo === k ? 'border-indigo-500 bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>
      {label}
    </button>
  )

  return (
    <div className="flex flex-col gap-3 text-left">
      <div>
        <label className={lbl}>Tipo de pesquisa</label>
        <div className="flex gap-1.5 mt-1">
          {tipoBtn('tema', 'Tema')}
          {tipoBtn('parte', 'Parte')}
          {tipoBtn('advogado', 'Advogado')}
        </div>
        <p className="text-[10px] text-slate-400 mt-1">
          {tipo === 'tema' ? 'Busca textual das publicações no DJEN.' : tipo === 'parte' ? 'Por nome de pessoa/empresa (não aceita CPF/CNPJ).' : 'Por OAB (números) ou nome do advogado.'}
        </p>
      </div>

      <div>
        <label className={lbl}>{rotuloCampo}</label>
        <div className="flex gap-2">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={placeholder} className={inp} />
          {tipo === 'advogado' && (
            <div className="w-16 shrink-0">
              <input value={uf} onChange={(e) => setUf(e.target.value.toUpperCase().slice(0, 2))} maxLength={2}
                className={inp + ' uppercase text-center'} title="UF da OAB" />
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className={lbl}>Nº de processos</label>
          <input type="number" value={maxProc} onChange={(e) => setMaxProc(e.target.value)} min={20} step={50}
            disabled={todosProc} className={inp + (todosProc ? ' opacity-40' : '')} />
        </div>
        <div>
          <label className={lbl}>Meio</label>
          <select value={meio} onChange={(e) => setMeio(e.target.value as '' | 'D' | 'E')} className={inp + ' bg-white'}>
            <option value="">Todos</option>
            <option value="D">Diário</option>
            <option value="E">Edital</option>
          </select>
        </div>
      </div>
      <label className="flex items-center gap-1.5 text-[11px] text-slate-600 -mt-1">
        <input type="checkbox" checked={todosProc} onChange={(e) => setTodosProc(e.target.checked)} />
        Pesquisar <b>todos os processos</b> encontrados (ignora o limite; pode demorar bastante)
      </label>

      <div>
        <label className={lbl}>Abrangência</label>
        <div className="flex gap-1.5 mt-1">
          <button onClick={() => setAbrangencia('todos')} disabled={loading}
            className={`flex-1 px-2 py-1.5 rounded-lg text-xs font-semibold border ${abrangencia === 'todos' ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-white text-slate-600'}`}>Todo o Brasil</button>
          <button onClick={() => setAbrangencia('selecionar')} disabled={loading}
            className={`flex-1 px-2 py-1.5 rounded-lg text-xs font-semibold border ${abrangencia === 'selecionar' ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-white text-slate-600'}`}>Selecionar estados</button>
        </div>
        {abrangencia === 'selecionar' && (
          <div className="mt-2 border border-slate-200 rounded-lg p-2">
            <div className="grid grid-cols-6 gap-1">
              {UFS.map((u) => (
                <button key={u} onClick={() => toggleUf(u)} disabled={loading}
                  className={`text-[10px] py-1 rounded border ${ufsSel.has(u) ? 'border-indigo-500 bg-indigo-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>{u}</button>
              ))}
            </div>
            <label className="flex items-center gap-1.5 mt-2 text-[11px] text-slate-600">
              <input type="checkbox" checked={incluirFederal} onChange={(e) => setIncluirFederal(e.target.checked)} />
              Incluir Justiça Federal (TRFs) + STJ
            </label>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className={lbl}>Publicações de (início)</label>
          <input type="date" value={dataInicio} onChange={(e) => setDataInicio(e.target.value)} className={inp} />
        </div>
        <div>
          <label className={lbl}>até (fim)</label>
          <input type="date" value={dataFim} onChange={(e) => setDataFim(e.target.value)} className={inp} />
        </div>
      </div>
      <p className="text-[10px] text-slate-400 -mt-1">Se vazio, usa os últimos 12 meses.</p>

      <div>
        <label className={lbl}>Padrão visual do relatório</label>
        <select value={tema} onChange={(e) => setTema(e.target.value)} className={inp + ' bg-white'}>
          {TEMAS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </div>

      <button onClick={() => window.api.pickFolder().then(setOutDir)} disabled={loading}
        className="text-[11px] text-slate-600 flex items-center gap-1.5 hover:text-indigo-700">
        <FolderOpen size={13} /> {outDir ? <span className="truncate">{outDir}</span> : 'Pasta de saída (Excel + relatório)'}
      </button>

      <button onClick={gerar} disabled={!podeGerar}
        className={`w-full mt-1 py-2.5 rounded-lg text-sm font-bold flex items-center justify-center gap-2 transition ${podeGerar ? 'bg-indigo-600 text-white hover:bg-indigo-700' : 'bg-slate-200 text-slate-400 cursor-not-allowed'}`}>
        {loading ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />}
        {loading ? 'Coletando…' : 'Coletar e gerar relatório'}
      </button>

      {loading && prog && (
        <div>
          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div className="h-full bg-indigo-500 transition-all" style={{ width: `${prog.percentage}%` }} />
          </div>
          <p className="text-[11px] text-slate-500 mt-1">{prog.message}</p>
          <p className="text-[10px] text-slate-400 mt-0.5">Fluxo: DJEN (publicações) → complementa com DataJud. O DataJud é lento (~30s/tribunal).</p>
        </div>
      )}
      {feito && !loading && (
        <div className="flex items-start gap-2 text-[12px] text-emerald-800 bg-emerald-50 border border-emerald-200 p-2.5 rounded-lg">
          <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-600" />
          <div>
            Pronto e aberto.{' '}
            {feito.pdf && <button className="underline font-semibold" onClick={() => window.api.openPath(feito.pdf!)}>PDF</button>}
            {feito.xlsx && <> · <button className="underline font-semibold" onClick={() => window.api.openPath(feito.xlsx!)}>Excel</button></>}
          </div>
        </div>
      )}
      {erro && !loading && (
        <div className="flex items-start gap-2 text-[12px] text-red-700 bg-red-50 border border-red-200 p-2.5 rounded-lg">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" /> {erro}
        </div>
      )}
    </div>
  )
}
