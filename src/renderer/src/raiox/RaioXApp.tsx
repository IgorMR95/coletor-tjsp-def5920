import React, { useEffect, useRef, useState } from 'react'
import { Building2, Search, ChevronRight, Loader2 } from 'lucide-react'
import type { PerfilFicha, PerfilAcoes } from '@shared/raiox'
import { digitos, fmtCNPJ, cnpjMatriz } from '@shared/raiox'
import { PerfilView } from './PerfilView'

type No = { kind: 'empresa' | 'socio'; label: string; cnpj?: string; nome?: string; max: number }
const chave = (n: No): string => (n.cnpj ? 'c:' + n.cnpj : 'n:' + (n.nome || '').toUpperCase()) + '|' + n.max
type AcoesRes = PerfilAcoes | { erro: string }

export const RaioXApp: React.FC = () => {
  const [busca, setBusca] = useState('')
  const [limite, setLimite] = useState(200) // campo aberto; 0 = todos
  const [trilha, setTrilha] = useState<No[]>([])
  // Fase 1 (rápida): ficha da Receita. Fase 2 (lenta): ações judiciais (ao fundo).
  const [ficha, setFicha] = useState<PerfilFicha | null>(null)
  const [fichaLoading, setFichaLoading] = useState(false)
  const [acoes, setAcoes] = useState<PerfilAcoes | null>(null)
  const [acoesLoading, setAcoesLoading] = useState(false)
  const [acoesErro, setAcoesErro] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const [basesMsg, setBasesMsg] = useState('')
  const fichaCache = useRef(new Map<string, PerfilFicha>())
  const acoesCache = useRef(new Map<string, AcoesRes>())

  const atual = trilha[trilha.length - 1]

  // Indicador da atualização automática das bases públicas (roda ao abrir o app).
  useEffect(() => {
    const off = window.api.onBasesProgress((e) => setBasesMsg(e.done ? '' : e.message))
    return off
  }, [])

  useEffect(() => {
    if (!atual) {
      setFicha(null)
      setAcoes(null)
      return
    }
    const k = chave(atual)
    let cancel = false
    setAcoes(null)
    setAcoesErro(null)

    // ---- Fase 1: ficha (rápida) ----
    const fCached = fichaCache.current.get(k)
    const aplicaFicha = (f: PerfilFicha): void => {
      if (cancel) return
      setFicha(f)
      // ---- Fase 2: ações (lenta, ao fundo). alvo vem da ficha (ou do nome do nó) ----
      const alvo = atual.nome || f.alvo
      if (!alvo) return
      const aCached = acoesCache.current.get(k)
      if (aCached) {
        setAcoes('erro' in aCached ? null : aCached)
        setAcoesErro('erro' in aCached ? aCached.erro : null)
        return
      }
      setAcoesLoading(true)
      setStatus('')
      const off = window.api.onRaioxProgress((e) => !cancel && setStatus(e.message))
      window.api
        .raioxAcoes({ cnpj: atual.cnpj, nome: alvo, max: atual.max })
        .then((res) => {
          if (cancel) return
          acoesCache.current.set(k, res)
          if ('erro' in res) {
            setAcoes(null)
            setAcoesErro(res.erro)
          } else {
            setAcoes(res)
          }
        })
        .catch((e) => {
          if (cancel) return
          setAcoesErro('Falha ao levantar as ações: ' + (e as Error).message)
        })
        .finally(() => {
          if (cancel) return
          off()
          setAcoesLoading(false)
        })
    }

    if (fCached) {
      setFichaLoading(false)
      aplicaFicha(fCached)
    } else {
      setFichaLoading(true)
      setFicha(null)
      window.api
        .raioxFicha({ cnpj: atual.cnpj, nome: atual.nome, max: atual.max })
        .then((f) => {
          if (cancel) return
          fichaCache.current.set(k, f)
          aplicaFicha(f)
        })
        .catch((e) => {
          if (cancel) return
          setFicha({ alvo: atual.label, erro: 'Falha na consulta: ' + (e as Error).message })
        })
        .finally(() => {
          if (cancel) return
          setFichaLoading(false)
        })
    }

    return () => {
      cancel = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atual?.cnpj, atual?.nome, atual?.max])

  function consultar(): void {
    const termo = busca.trim()
    if (!termo) return
    const d = digitos(termo)
    const no: No = d.length === 14 ? { kind: 'empresa', cnpj: d, label: fmtCNPJ(d), max: limite } : { kind: 'empresa', nome: termo, label: termo, max: limite }
    setTrilha([no])
  }

  function abrirSocio(nome: string): void {
    setTrilha((t) => [...t, { kind: 'socio', nome, label: nome, max: limite }])
  }
  // Abre a página de uma empresa a partir do cnpj_basico (8 díg.) — calcula a matriz p/ a ficha.
  function abrirEmpresa(cnpjBasico: string, razao: string): void {
    const cnpj = cnpjMatriz(cnpjBasico)
    if (!cnpj) return
    setTrilha((t) => [...t, { kind: 'empresa', cnpj, nome: razao, label: razao || fmtCNPJ(cnpj), max: limite }])
  }

  return (
    <div className="flex h-full flex-col bg-slate-100">
      {/* Header */}
      <header className="flex items-center gap-3 bg-brand-900 px-5 py-3 text-white shadow-md">
        <Building2 size={26} className="text-brand-100" />
        <div>
          <h1 className="text-lg font-bold leading-tight">Raio-X Patrimonial</h1>
          <p className="-mt-0.5 text-[11px] text-brand-100/80">Ficha da Receita + ações judiciais (DJEN + DataJud)</p>
        </div>
      </header>

      {/* Barra de busca */}
      <div className="border-b border-slate-200 bg-white px-5 py-4">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && consultar()}
              placeholder="CNPJ (14 dígitos) ou nome da empresa"
              className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-800 outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500"
            />
          </div>
          <div className="flex items-center gap-1.5" title="Máximo de processos distintos a analisar. 0 = todos. Quanto maior, mais completo e mais lento.">
            <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Máx.</label>
            <input
              type="number"
              min={0}
              value={limite}
              onChange={(e) => setLimite(Math.max(0, Number(e.target.value) || 0))}
              className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-2.5 text-sm text-slate-700 outline-none focus:border-brand-500"
            />
          </div>
          <button
            onClick={consultar}
            className="flex items-center gap-2 rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-brand-700"
          >
            <Search size={16} /> Consultar
          </button>
        </div>
        <p className="mt-2 text-[11.5px] text-slate-400">
          <b>Máx.</b> = quantos processos distintos analisar (0 = todos). A ficha aparece na hora; as ações carregam ao
          fundo (o DataJud é lento). Padrão: 200.
        </p>
        {basesMsg && (
          <div className="mt-2 flex items-center gap-2 rounded-md bg-brand-50 px-3 py-1.5 text-[11.5px] text-brand-700">
            <Loader2 size={13} className="animate-spin" /> Atualizando bases públicas ao fundo: {basesMsg}
          </div>
        )}
      </div>

      {/* Conteúdo */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {trilha.length === 0 && (
          <div className="mx-auto max-w-3xl py-6">
            <h2 className="text-xl font-bold text-slate-800">Como funciona</h2>
            <p className="mt-1 text-sm text-slate-500">Um raio-x da empresa (ou pessoa) juntando o cadastro na Receita com as ações judiciais dela.</p>
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="mb-1 text-[11px] font-black uppercase tracking-wider text-brand-700">O que pesquisar</div>
                <p className="text-[13px] leading-relaxed text-slate-600">
                  Um <b>CNPJ</b> (14 dígitos, como está nos autos) — traz tudo. Ou o <b>nome</b> de uma empresa/pessoa —
                  traz só as ações judiciais (o nome não resolve o CNPJ na base pública).
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="mb-1 text-[11px] font-black uppercase tracking-wider text-brand-700">De onde vêm os dados</div>
                <p className="text-[13px] leading-relaxed text-slate-600">
                  A <b>ficha e os sócios</b> vêm da <b>Receita Federal</b>. As <b>ações judiciais</b> vêm do{' '}
                  <b>DJEN + DataJud</b> (CNJ). A <b>rede de sócios/empresas</b> vem da base aberta da Receita (BigQuery).
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="mb-1 text-[11px] font-black uppercase tracking-wider text-brand-700">Navegação</div>
                <p className="text-[13px] leading-relaxed text-slate-600">
                  Clique em <b>qualquer nome</b> (sócio ou empresa) para abrir o perfil dele — e siga a rede: sócio →
                  empresas → sócios… Há também o <b>grafo</b> de rede em cada perfil.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Breadcrumb */}
        {trilha.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center gap-1 text-[13px]">
            {trilha.map((n, i) => (
              <React.Fragment key={i}>
                {i > 0 && <ChevronRight size={14} className="text-slate-400" />}
                <button
                  onClick={() => setTrilha((t) => t.slice(0, i + 1))}
                  className={`max-w-[280px] truncate rounded px-2 py-1 ${
                    i === trilha.length - 1 ? 'font-semibold text-slate-800' : 'text-brand-700 hover:bg-slate-100'
                  }`}
                >
                  {n.label}
                </button>
              </React.Fragment>
            ))}
          </div>
        )}

        {fichaLoading && (
          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-6 text-slate-500 shadow-sm">
            <Loader2 size={20} className="animate-spin text-brand-600" />
            <div className="text-sm font-semibold text-slate-700">Abrindo a ficha…</div>
          </div>
        )}

        {!fichaLoading && ficha && atual && (
          <PerfilView
            key={chave(atual)}
            alvo={ficha.alvo || atual.label}
            ficha={ficha.ficha}
            fichaErro={ficha.erro}
            kind={atual.kind}
            acoes={acoes}
            acoesLoading={acoesLoading}
            acoesErro={acoesErro}
            status={status}
            onSocio={abrirSocio}
            onEmpresa={abrirEmpresa}
          />
        )}
      </div>
    </div>
  )
}

export default RaioXApp
