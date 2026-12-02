import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Scale, Play, FolderOpen, CheckCircle2, AlertTriangle, RotateCcw, FileDown, Loader2, FileSpreadsheet } from 'lucide-react'
import type {
  CollectionOptions,
  CollectionResult,
  DepsStatus,
  ProgressEvent
} from '@shared/types'
import CollectionForm from './components/CollectionForm'
import ProgressPanel from './components/ProgressPanel'
import Dashboard from './components/Dashboard'
import ResultsTable from './components/ResultsTable'
import AIPanel from './components/AIPanel'
import CnjReportPanel from './components/CnjReportPanel'

const defaultOptions: CollectionOptions = {
  mode: 'NMPARTE',
  query: '',
  listaProcessos: '',
  foro: '-1',
  cjpg: {
    pesquisaLivre: '',
    aspas: true,
    classe: '',
    assunto: '',
    magistrado: '',
    dataInicio: '',
    dataFim: '',
    snapshot: true
  },
  sistemas: { cjpg: true, cpopg: true, cposg: false, cposgcr: false, acordaos: false },
  limites: { maxResultados: 50, linhaInicial: 0, linhaFinal: null, delayMin: 800, delayMax: 1500, retries: 3 },
  saida: {
    pasta: '',
    salvarHtmls: false,
    planilhasPorSistema: true,
    planilhaPrincipal: true,
    prospeccao: false
  },
  ia: {
    ativa: false,
    apiKey: '',
    modelo: 'gemini-2.0-flash',
    template: 'passivo',
    promptCustom: '',
    analisarSentencas: false
  }
}

type Tab = 'dashboard' | 'relatorio' | 'tabela' | 'ia'

const App: React.FC = () => {
  const [options, setOptions] = useState<CollectionOptions>(defaultOptions)
  const [sideMode, setSideMode] = useState<'scraping' | 'api'>('scraping')
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<ProgressEvent | null>(null)
  const [log, setLog] = useState<ProgressEvent[]>([])
  const [result, setResult] = useState<CollectionResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [deps, setDeps] = useState<DepsStatus | null>(null)
  const [tab, setTab] = useState<Tab>('dashboard')
  const [reportTheme, setReportTheme] = useState<'neutro' | 'mr' | 'elysium'>('neutro')
  const [reportKind, setReportKind] = useState<'tema' | 'advogado' | 'parte'>('tema')
  const [genReport, setGenReport] = useState(false)
  // Recorte do relatório (comarca/vara/magistrado) — facetas vindas dos dados da coleta.
  type Facets = {
    total: number
    comarcas: { nome: string; count: number; varas: { nome: string; count: number }[] }[]
    magistrados: { nome: string; count: number }[]
  }
  const [facets, setFacets] = useState<Facets | null>(null)
  const [recComarca, setRecComarca] = useState('')
  const [recVara, setRecVara] = useState('')
  const [recMag, setRecMag] = useState('')
  // Planilha antiga carregada via "Recarregar coleta" (relatório sem re-raspar).
  const [loadedXlsx, setLoadedXlsx] = useState<string | null>(null)

  const alvo = options.query || options.cjpg.pesquisaLivre || 'Pesquisa TJSP'
  // Advogado: busca por OAB / nome de advogado. Parte: busca por nome / CPF / CNPJ.
  const ADV_MODES: CollectionOptions['mode'][] = ['NUMOAB', 'NMADVOGADO']
  const PARTE_MODES: CollectionOptions['mode'][] = ['NMPARTE', 'DOCPARTE']
  const isAdvMode = ADV_MODES.includes(options.mode)
  const isParteMode = PARTE_MODES.includes(options.mode)

  // Seleciona automaticamente o tipo de relatório conforme o modo de coleta.
  useEffect(() => {
    setReportKind(isAdvMode ? 'advogado' : isParteMode ? 'parte' : 'tema')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.mode])

  // Carrega as facetas (comarcas/varas/magistrados existentes) da coleta atual OU da
  // planilha antiga carregada.
  useEffect(() => {
    setRecComarca('')
    setRecVara('')
    setRecMag('')
    if (result?.items?.length) {
      window.api
        .getReportFacets({ items: result.items })
        .then(setFacets)
        .catch(() => setFacets(null))
    } else if (loadedXlsx) {
      window.api
        .getReportFacets({ excelPath: loadedXlsx })
        .then(setFacets)
        .catch(() => setFacets(null))
    } else setFacets(null)
  }, [result, loadedXlsx])

  const varasDaComarca = useMemo(
    () => facets?.comarcas.find((c) => c.nome === recComarca)?.varas ?? [],
    [facets, recComarca]
  )

  const runGenerate = useCallback(
    async (payload: { items?: CollectionResult['items']; excelPath?: string; outDir?: string }) => {
      setError(null)
      setGenReport(true)
      try {
        const filtro =
          recComarca || recVara || recMag
            ? {
                comarca: recComarca || undefined,
                vara: recVara || undefined,
                magistrado: recMag || undefined
              }
            : undefined
        const res = await window.api.generateReport({
          ...payload,
          theme: reportTheme,
          alvo,
          kind: reportKind,
          ...(reportKind !== 'tema' ? { mode: options.mode, query: options.query } : {}),
          ...(filtro ? { filtro } : {})
        })
        if (!res.ok) setError(res.log || 'Falha ao gerar o relatório.')
      } catch (e) {
        setError((e as Error).message)
      } finally {
        setGenReport(false)
      }
    },
    [reportTheme, reportKind, alvo, options.mode, options.query, recComarca, recVara, recMag]
  )

  const handleGenerateReport = useCallback(() => {
    if (!result) return
    runGenerate({ items: result.items, outDir: result.outputDir })
  }, [result, runGenerate])

  // Carrega uma planilha antiga e abre a aba de relatório com os controles de recorte
  // (não gera na hora — deixa você escolher tipo/tema/recorte antes).
  const handleReloadCollection = useCallback(async () => {
    const excelPath = await window.api.pickExcelFile()
    if (!excelPath) return
    setResult(null)
    setLog([])
    setError(null)
    setLoadedXlsx(excelPath)
    setTab('relatorio')
  }, [])

  const handleGenerateFromXlsx = useCallback(() => {
    if (loadedXlsx) runGenerate({ excelPath: loadedXlsx })
  }, [loadedXlsx, runGenerate])

  useEffect(() => {
    window.api.checkDeps().then(setDeps).catch(() => setDeps(null))
    const unsub = window.api.onProgress((e) => {
      setProgress(e)
      setLog((prev) => [...prev.slice(-400), e])
    })
    return unsub
  }, [])

  const handleRun = useCallback(async () => {
    setError(null)
    if (!options.saida.pasta) {
      setError('Selecione a pasta de saída antes de iniciar.')
      return
    }
    const hasTarget =
      options.mode === 'CJPG_LIVRE'
        ? !!options.cjpg.pesquisaLivre || !!options.cjpg.assunto || !!options.cjpg.classe
        : options.mode === 'LISTA'
          ? !!options.listaProcessos?.trim()
          : !!options.query.trim()
    if (!hasTarget) {
      setError('Informe o alvo da busca (termo, filtros CJPG ou lista de processos).')
      return
    }

    setRunning(true)
    setResult(null)
    setLoadedXlsx(null)
    setLog([])
    setProgress({ runId: '', stage: 'init', message: 'Iniciando...', percentage: 0 })
    try {
      const res = await window.api.runCollection(options)
      setResult(res)
      setTab('dashboard')
    } catch (err) {
      setError((err as Error).message || 'Falha na coleta.')
    } finally {
      setRunning(false)
    }
  }, [options])

  const pickFolder = useCallback(async () => {
    const folder = await window.api.pickFolder()
    if (folder) setOptions((o) => ({ ...o, saida: { ...o.saida, pasta: folder } }))
  }, [])

  // Controles de relatório (tipo, tema, recorte, gerar) — reutilizados na coleta atual e
  // na planilha carregada.
  const renderReportControls = (onGenerate: () => void): React.ReactElement => (
    <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
      <select
        value={reportKind}
        onChange={(e) => setReportKind(e.target.value as 'tema' | 'advogado' | 'parte')}
        disabled={genReport}
        title="Tema: jurisprudência. Advogado: coleta por OAB/nome de advogado. Pessoa/Empresa: coleta por nome, CPF ou CNPJ."
        className="text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg px-2 py-1.5"
      >
        <option value="tema">Relatório: Jurisprudência (tema)</option>
        <option value="advogado" disabled={!isAdvMode}>
          Relatório: Advogado{!isAdvMode ? ' (coleta por OAB/advogado)' : ''}
        </option>
        <option value="parte" disabled={!isParteMode}>
          Relatório: Pessoa/Empresa{!isParteMode ? ' (coleta por nome/CPF/CNPJ)' : ''}
        </option>
      </select>
      <select
        value={reportTheme}
        onChange={(e) => setReportTheme(e.target.value as 'neutro' | 'mr' | 'elysium')}
        disabled={genReport}
        className="text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg px-2 py-1.5"
      >
        <option value="neutro">Tema: Neutro</option>
      </select>
      {facets && facets.comarcas.length > 0 && (
        <select
          value={recComarca}
          onChange={(e) => {
            setRecComarca(e.target.value)
            setRecVara('')
          }}
          disabled={genReport}
          title="Recorte: gera o relatório só com os processos deste foro/comarca"
          className="text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg px-2 py-1.5 max-w-[220px]"
        >
          <option value="">Recorte: todas as comarcas</option>
          {facets.comarcas.map((c) => (
            <option key={c.nome} value={c.nome}>
              {c.nome} ({c.count})
            </option>
          ))}
        </select>
      )}
      {recComarca && varasDaComarca.length > 0 && (
        <select
          value={recVara}
          onChange={(e) => setRecVara(e.target.value)}
          disabled={genReport}
          className="text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg px-2 py-1.5 max-w-[180px]"
        >
          <option value="">Todas as varas</option>
          {varasDaComarca.map((v) => (
            <option key={v.nome} value={v.nome}>
              {v.nome} ({v.count})
            </option>
          ))}
        </select>
      )}
      {facets && facets.magistrados.length > 0 && (
        <select
          value={recMag}
          onChange={(e) => setRecMag(e.target.value)}
          disabled={genReport}
          title="Recorte por magistrado (só processos com sentença deste juiz)"
          className="text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg px-2 py-1.5 max-w-[200px]"
        >
          <option value="">Todos os magistrados</option>
          {facets.magistrados.map((mg) => (
            <option key={mg.nome} value={mg.nome}>
              {mg.nome} ({mg.count})
            </option>
          ))}
        </select>
      )}
      <button
        onClick={onGenerate}
        disabled={
          genReport ||
          (reportKind === 'advogado' && !isAdvMode) ||
          (reportKind === 'parte' && !isParteMode)
        }
        className="text-xs font-semibold text-white bg-brand-600 hover:bg-brand-700 px-3 py-1.5 rounded-lg flex items-center gap-1.5 disabled:opacity-60"
      >
        {genReport ? <Loader2 size={14} className="animate-spin" /> : <FileDown size={14} />}
        {genReport ? 'Gerando...' : 'Gerar relatório'}
      </button>
    </div>
  )

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <header className="flex items-center justify-between px-5 py-3 bg-brand-900 text-white shadow-md">
        <div className="flex items-center gap-3">
          <Scale size={26} className="text-brand-100" />
          <div>
            <h1 className="text-lg font-bold leading-tight">Coletor TJSP</h1>
            <p className="text-[11px] text-brand-100/80 -mt-0.5">Protótipo DEF5920 · e-SAJ + CNJ</p>
          </div>
        </div>
        <div className="flex items-center gap-4 text-[11px]">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400" /> Node {deps?.node ?? '...'}
          </span>
          <button onClick={() => window.api.abrirRegistro()} className="rounded border border-white/30 px-2 py-0.5 hover:bg-white/10" title="Abre o registro local de todas as consultas feitas">
            Registro de consultas
          </button>
        </div>
      </header>

      {/* Body */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left: form */}
        <aside className="w-[440px] shrink-0 border-r border-slate-200 bg-white overflow-y-auto flex flex-col">
          <div className="flex shrink-0 border-b border-slate-200 bg-slate-50">
            <button
              onClick={() => setSideMode('scraping')}
              disabled={running}
              className={`flex-1 px-3 py-2.5 text-xs font-bold transition ${sideMode === 'scraping' ? 'bg-white text-brand-700 border-b-2 border-brand-600' : 'text-slate-500 hover:text-slate-700'}`}
            >
              Coletar com scraping
            </button>
            <button
              onClick={() => setSideMode('api')}
              disabled={running}
              className={`flex-1 px-3 py-2.5 text-xs font-bold transition ${sideMode === 'api' ? 'bg-white text-brand-700 border-b-2 border-brand-600' : 'text-slate-500 hover:text-slate-700'}`}
            >
              Coletar com API (DJEN + DataJud)
            </button>
          </div>

          {sideMode === 'api' ? (
            <div className="p-4">
              <CnjReportPanel />
            </div>
          ) : (
            <>
          <CollectionForm options={options} setOptions={setOptions} disabled={running} />
          <div className="sticky bottom-0 bg-white border-t border-slate-200 p-4 space-y-2">
            <div className="flex items-center gap-2">
              <button
                onClick={pickFolder}
                disabled={running}
                className="flex items-center gap-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 px-3 py-2 rounded-lg disabled:opacity-50"
              >
                <FolderOpen size={15} /> Pasta de saída
              </button>
              <span className="text-[11px] text-slate-500 truncate flex-1" title={options.saida.pasta}>
                {options.saida.pasta || 'nenhuma selecionada'}
              </span>
            </div>
            {error && (
              <div className="flex items-start gap-2 text-[11px] text-red-600 bg-red-50 p-2 rounded-lg">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {error}
              </div>
            )}
            <button
              onClick={handleRun}
              disabled={running}
              className="w-full flex items-center justify-center gap-2 bg-brand-600 hover:bg-brand-700 text-white font-bold py-3 rounded-lg shadow disabled:opacity-60"
            >
              <Play size={18} /> {running ? 'Coletando...' : 'Iniciar coleta'}
            </button>
            <button
              onClick={handleReloadCollection}
              disabled={running || genReport}
              title="Abre um processos_arrumados.xlsx já existente e mostra os controles de relatório (tipo, tema e recorte por comarca/vara/magistrado), sem re-raspar."
              className="w-full flex items-center justify-center gap-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 py-2 rounded-lg disabled:opacity-50"
            >
              <FileSpreadsheet size={15} /> Carregar planilha → relatório
            </button>
          </div>
            </>
          )}
        </aside>

        {/* Right: progress / results */}
        <main className="flex-1 overflow-hidden flex flex-col bg-slate-50">
          {running || (log.length > 0 && !result) ? (
            <ProgressPanel progress={progress} log={log} />
          ) : result ? (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="flex items-center justify-between px-5 pt-4">
                <div className="flex gap-1 bg-white rounded-lg p-1 border border-slate-200">
                  {(
                    [
                      ['dashboard', 'Dashboard'],
                      ['relatorio', 'Relatório'],
                      ['tabela', 'Tabela'],
                      ['ia', 'Análise IA']
                    ] as [Tab, string][]
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      onClick={() => setTab(k)}
                      className={`px-4 py-1.5 text-xs font-bold rounded-md transition ${
                        tab === k ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-3">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600">
                    <CheckCircle2 size={15} /> {result.items.length} processos
                  </span>
                  <button
                    onClick={() => window.api.openPath(result.outputDir)}
                    className="text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 px-3 py-1.5 rounded-lg flex items-center gap-1.5"
                  >
                    <FolderOpen size={14} /> Abrir pasta
                  </button>
                  <button
                    onClick={() => {
                      setResult(null)
                      setLog([])
                    }}
                    className="text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 px-3 py-1.5 rounded-lg flex items-center gap-1.5"
                  >
                    <RotateCcw size={14} /> Nova coleta
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-auto p-5">
                {tab === 'dashboard' && <Dashboard result={result} />}
                {tab === 'relatorio' && (
                  <div className="flex flex-col items-center justify-center text-center h-full text-slate-500 gap-3 py-16">
                    <FileDown size={48} className="opacity-20" />
                    <p className="text-sm font-semibold text-slate-700">
                      {reportKind === 'advogado'
                        ? `Perfil do Advogado — ${alvo}`
                        : reportKind === 'parte'
                          ? `Perfil de Litigância — ${alvo}`
                          : 'Relatório de Inteligência Processual (23 páginas)'}
                    </p>
                    <p className="text-xs max-w-md">
                      {reportKind === 'advogado' ? (
                        <>
                          Analisa o advogado pesquisado: em quantos processos representou{' '}
                          <b>autores × réus</b>, êxito sob a ótica do cliente, clientes que
                          patrocina e advogados adversários — a partir dos {result.items.length}{' '}
                          processos. Requer coleta por OAB ou nome de advogado.
                        </>
                      ) : reportKind === 'parte' ? (
                        <>
                          Analisa a pessoa/empresa pesquisada: se aparece mais como{' '}
                          <b>autor ou réu</b>, êxito sob a ótica dela, contrapartes e advogados
                          (próprios × adversários) — a partir dos {result.items.length} processos.
                          Requer coleta por nome, CPF ou CNPJ.
                        </>
                      ) : (
                        <>
                          Clique em{' '}
                          <b>Gerar relatório</b>. O PDF completo é gerado a partir dos{' '}
                          {result.items.length} processos e aberto automaticamente.
                        </>
                      )}
                    </p>
                    {renderReportControls(handleGenerateReport)}
                  </div>
                )}
                {tab === 'tabela' && <ResultsTable items={result.items} />}
                {tab === 'ia' && (
                  <AIPanel result={result} options={options} setOptions={setOptions} />
                )}
              </div>
            </div>
          ) : loadedXlsx ? (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="flex items-center justify-between px-5 pt-4">
                <span className="text-sm font-bold text-slate-700 flex items-center gap-2">
                  <FileSpreadsheet size={16} className="text-brand-600" /> Planilha carregada
                </span>
                <button
                  onClick={() => setLoadedXlsx(null)}
                  className="text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 px-3 py-1.5 rounded-lg flex items-center gap-1.5"
                >
                  <RotateCcw size={14} /> Fechar planilha
                </button>
              </div>
              <div className="flex-1 overflow-auto p-5">
                <div className="flex flex-col items-center justify-center text-center h-full text-slate-500 gap-3 py-16">
                  <FileDown size={48} className="opacity-20" />
                  <p className="text-sm font-semibold text-slate-700 break-all max-w-lg">
                    {loadedXlsx.split(/[\\/]/).pop()}
                  </p>
                  <p className="text-xs max-w-md">
                    {facets
                      ? `${facets.total} processos · ${facets.comarcas.length} comarcas/foros · ${facets.magistrados.length} magistrados. `
                      : 'Lendo a planilha… '}
                    Escolha o tipo, o tema e o <b>recorte</b> (opcional) e clique em Gerar relatório.
                  </p>
                  {renderReportControls(handleGenerateFromXlsx)}
                  {reportKind !== 'tema' && (
                    <div className="flex items-start gap-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 p-2.5 rounded-lg mt-1 max-w-md text-left">
                      <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-600" />
                      <span>
                        Relatório de <b>{reportKind === 'advogado' ? 'advogado' : 'pessoa/empresa'}</b> a
                        partir de planilha: ele precisa saber <b>quem é o alvo</b>. Ajuste o{' '}
                        <b>modo de busca</b> e o <b>termo</b> no formulário à esquerda para casar com a
                        entidade da planilha (ex.: modo <b>NMADVOGADO</b> + o nome do advogado). Atual:{' '}
                        <b>{options.mode}</b>
                        {options.query ? (
                          <>
                            {' · '}“{options.query}”
                          </>
                        ) : (
                          <>
                            {' · '}
                            <i>sem termo definido</i>
                          </>
                        )}
                        . O relatório de <b>tema</b> não precisa disso.
                      </span>
                    </div>
                  )}
                  {error && (
                    <div className="flex items-start gap-2 text-[11px] text-red-600 bg-red-50 p-2 rounded-lg mt-2 max-w-md">
                      <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {error}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1 overflow-auto flex flex-col items-center justify-start text-slate-400 p-6 gap-6">
              <div className="flex flex-col items-center text-center mt-6">
                <Scale size={56} className="opacity-20 mb-3" />
                <p className="text-sm font-semibold">Configure a coleta à esquerda e clique em “Iniciar coleta”.</p>
                <p className="text-xs mt-1 max-w-md">
                  Descoberta + CPOPG + CJPG + CPOSG + CPOSGCR via HTTP direto (sem Selenium/login).
                  Acórdãos PDF via R. Relatórios e IA opcional.
                </p>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  )
}

export default App
