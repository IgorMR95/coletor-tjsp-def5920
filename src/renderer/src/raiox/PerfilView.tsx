import React, { useEffect, useMemo, useState } from 'react'
import { Building2, Scale, Gavel, Users, ChevronRight, ChevronDown, FileText, AlertTriangle, Loader2, Share2, TrendingUp, ShieldAlert, ShieldCheck, Landmark, Leaf, HeartCrack } from 'lucide-react'
import type { PerfilProcesso, PerfilAcoes, ReceitaCNPJ, GrupoResultado, ContagemSocio, PatrimonioFicha, BensDeclarados, Antecedentes, Sancao, Integridade } from '@shared/raiox'
import { fmtCNPJ, fmtData, fmtBRL, anosDe } from '@shared/raiox'
import { Donut, BarH, BarV } from '../report/charts'
import { BotaoSocioEmpresas, BotaoEnderecoEmpresas, PainelSocioVinculos } from './Vinculos'
import { GrafoRede } from './GrafoRede'

const COR_POLO: Record<string, string> = { Ativo: '#1f5ae0', Passivo: '#dc2626', Indefinido: '#cbd5e1' }
const COR_RES: Record<string, string> = {
  Procedente: '#059669',
  'Procedente em parte': '#10b981',
  Improcedente: '#dc2626',
  'Acordo homologado': '#1f5ae0',
  'Extinto (sem mérito)': '#94a3b8'
}
const SITU: Record<string, string> = { '2': 'Ativa', '8': 'Baixada', '4': 'Inapta', '3': 'Suspensa', '1': 'Nula' }
const norm = (s: string): string => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim()

function tipoPrincipal(p: PerfilProcesso): string {
  const c = norm(p.classe)
  if (p.natureza !== 'originario') return 'Recurso (2º grau)'
  if (/EXECU\w* FISCAL/.test(c)) return 'Execução fiscal'
  if (p.tribunal.toUpperCase().startsWith('TRT') || /TRABALHISTA|RECLAMA/.test(c)) return 'Trabalhista'
  if (/RECUPERA/.test(c)) return 'Recuperação judicial'
  if (/FALENCIA/.test(c)) return 'Falência'
  if (/CUMPRIMENTO/.test(c)) return 'Cumprimento de sentença'
  if (/EXECU/.test(c)) return 'Execução cível'
  return 'Conhecimento / outras'
}
function marcadores(p: PerfilProcesso): string[] {
  const c = norm(p.classe)
  const a = p.assuntos.map(norm).join(' | ')
  const m: string[] = []
  if (/MONITORIA|COBRAN|DUPLICATA|BUSCA E APREENSAO|EXECU\w* DE TITULO/.test(c) || /COBRAN|DUPLICATA|CHEQUE|NOTA PROMISS|INADIMPL/.test(a)) m.push('Cobrança')
  if (/DESPEJO|RENOVATORIA|REINTEGRACAO|USUCAPIAO|ADJUDICACAO|IMISSAO|REIVINDICAT|POSSE/.test(c) || /LOCACAO|IMOVEL|CONDOMINI|ALUGUEL|ARRENDAMENTO/.test(a)) m.push('Imóveis')
  if (/CONTRAT/.test(c) || /CONTRAT/.test(a)) m.push('Contratos')
  if (/DESCONSIDERA/.test(c)) m.push('Desconsideração de PJ')
  if (p.acordo) m.push('Com acordo')
  if (p.frustrada) m.push('Execução frustrada')
  if (p.transito) m.push('Transitado em julgado')
  if (p.liminar) m.push('Com liminar/tutela')
  return m
}

const Card: React.FC<{ title: string; children: React.ReactNode; right?: React.ReactNode }> = ({ title, children, right }) => (
  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="mb-3 flex items-center justify-between">
      <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-500">{title}</h4>
      {right}
    </div>
    <div className="overflow-x-auto">{children}</div>
  </div>
)
const Kpi: React.FC<{ icon: React.ReactNode; label: string; value: string; sub?: string; cor?: string }> = ({ icon, label, value, sub, cor }) => (
  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="mb-1.5 flex items-center gap-2 text-slate-400">
      {icon}
      <span className="text-[10px] font-black uppercase tracking-wider">{label}</span>
    </div>
    <div className="text-2xl font-bold leading-none" style={{ color: cor || '#1e293b' }}>{value}</div>
    {sub && <div className="mt-1 text-[11px] text-slate-400">{sub}</div>}
  </div>
)
const FichaItem: React.FC<{ dt: string; children: React.ReactNode; cor?: string }> = ({ dt, children, cor }) => (
  <div className="bg-white p-3">
    <dt className="mb-1 text-[10.5px] font-semibold uppercase tracking-[0.13em] text-slate-500">{dt}</dt>
    <dd className="m-0 text-sm font-semibold tabular-nums" style={cor ? { color: cor } : undefined}>{children}</dd>
  </div>
)
const StatTable: React.FC<{ rows: { nome: string; n: number }[]; total: number; max?: number; vazio?: string }> = ({ rows, total, max = 12, vazio }) => {
  if (!rows.length) return <p className="text-xs text-slate-400">{vazio || 'Sem dados no recorte.'}</p>
  return (
    <table className="w-full text-sm">
      <tbody>
        {rows.slice(0, max).map((r, i) => (
          <tr key={i} className="border-b border-slate-100 last:border-0">
            <td className="py-1.5 pr-2 text-slate-700">{r.nome}</td>
            <td className="w-12 py-1.5 text-right font-bold tabular-nums text-slate-800">{r.n}</td>
            <td className="w-12 py-1.5 pl-2 text-right text-[11px] tabular-nums text-slate-400">{total ? Math.round((r.n / total) * 100) : 0}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// ---- Card sob demanda: empresas correlatas (sócios em comum) + consolidação do alvo (filiais) ----
const GrupoPatrimonio: React.FC<{ cnpjBasico: string; pat: PatrimonioFicha | null; onNeedPat: () => void; onEmpresa: (cnpjBasico: string, razao: string) => void }> = ({ cnpjBasico, pat, onNeedPat, onEmpresa }) => {
  const [open, setOpen] = useState(false)
  const [grupo, setGrupo] = useState<GrupoResultado | null>(null)
  const [loading, setLoading] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  async function analisar(): Promise<void> {
    setOpen(true)
    onNeedPat() // consolidação de filiais (fetch único, compartilhado com a aba Sinais)
    if (grupo || loading) return
    setLoading(true)
    setErro(null)
    try {
      const g = await window.api.raioxGrupoEconomico(cnpjBasico)
      if (g.erro) setErro(g.erro)
      setGrupo(g)
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setLoading(false)
    }
  }
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-1 flex items-center justify-between">
        <h4 className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-slate-500">
          <TrendingUp size={14} className="text-brand-700" /> Empresas correlatas (sócios em comum)
        </h4>
        {!open && (
          <button onClick={analisar} className="rounded-md border border-brand-600 bg-brand-50 px-3 py-1 text-[11.5px] font-bold text-brand-700 hover:bg-brand-600 hover:text-white">
            Analisar correlatas
          </button>
        )}
      </div>
      {!open ? (
        <p className="text-[12px] text-slate-500">
          Outras empresas onde os <b>mesmos sócios</b> aparecem (1 salto) + consolidação de filiais desta empresa. É um
          indício de proximidade — <b>não</b> é declaração de grupo econômico formal. Consulta mais pesada na Receita, sob
          demanda.
        </p>
      ) : loading ? (
        <div className="flex items-center gap-2 py-2 text-[12.5px] text-slate-500">
          <Loader2 size={15} className="animate-spin" /> cruzando sócios e somando o capital das correlatas…
        </div>
      ) : (
        <>
          {erro && <p className="mb-2 text-[12px] text-red-600">{erro}</p>}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi icon={<Building2 size={13} />} label="Empresas correlatas" value={String(grupo?.totalEmpresas ?? 0)} sub={grupo?.truncado ? '(amostra limitada)' : `${grupo?.ativas ?? 0} ativas`} />
            <Kpi icon={<TrendingUp size={13} />} label="Capital somado" value={fmtBRL(grupo?.capitalSomado ?? 0)} cor="#1f5ae0" />
            {pat && <Kpi icon={<Building2 size={13} />} label="Estabelecimentos" value={String(pat.estabelecimentos)} sub={`${pat.filiais} filiais`} />}
            {pat && <Kpi icon={<Building2 size={13} />} label="Ativos / baixados" value={`${pat.ativos} / ${pat.baixados}`} cor={pat.baixados > pat.ativos ? '#dc2626' : '#059669'} />}
          </div>
          {grupo && grupo.itens.length > 0 && (
            <div className="mt-3 max-h-72 overflow-y-auto">
              <table className="w-full text-sm">
                <tbody>
                  {grupo.itens.map((e, i) => (
                    <tr key={i} className="border-b border-slate-100 last:border-0">
                      <td className="py-1.5">
                        <button onClick={() => onEmpresa(e.cnpjBasico, e.razaoSocial)} className="text-left text-[13px] font-medium text-brand-700 hover:underline">
                          {e.razaoSocial}
                        </button>
                        <div className="text-[11px] text-slate-400">
                          {(e.uf || '—') + ' · ' + (SITU[e.situacao || ''] || '—') + (e.viaSocio && e.viaSocio !== 'alvo' ? ' · via ' + e.viaSocio : '')}
                        </div>
                      </td>
                      <td className="w-28 py-1.5 text-right text-[12px] tabular-nums text-slate-600">{fmtBRL(e.capital)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {grupo.truncado && <p className="mt-1 text-[11px] text-slate-400">Grupo grande — mostrando uma amostra.</p>}
            </div>
          )}
          {grupo && grupo.itens.length === 0 && !erro && <p className="mt-2 text-[12px] text-slate-400">Nenhuma empresa ligada por sócios em comum encontrada.</p>}
        </>
      )}
    </div>
  )
}

// ---- Sinais de blindagem: tipo + cartão-sanfona + tabela de processos + painel de bens (TSE) ----
type Sinal = {
  nivel: 'crit' | 'aten' | 'ok'
  titulo: string
  detalhe: string
  processos?: PerfilProcesso[]
  socios?: { nome: string; n?: number }[]
  estabBaixados?: boolean
  sancoes?: Sancao[]
}
const fmtProc = (n: string): string => {
  const d = (n || '').replace(/\D/g, '')
  return d.length === 20 ? d.replace(/^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/, '$1-$2.$3.$4.$5.$6') : n || '—'
}
const ProcTabela: React.FC<{ procs: PerfilProcesso[] }> = ({ procs }) => (
  <div className="max-h-64 overflow-y-auto">
    <table className="w-full text-[12px]">
      <thead>
        <tr className="text-left text-[10px] uppercase tracking-wide text-slate-400">
          <th className="py-1 pr-2">Processo</th>
          <th className="py-1 pr-2">Tribunal</th>
          <th className="py-1 pr-2">Classe</th>
          <th className="py-1 text-right">Ano</th>
        </tr>
      </thead>
      <tbody>
        {procs.slice(0, 40).map((p, i) => (
          <tr key={i} className="border-t border-slate-100">
            <td className="py-1 pr-2 font-mono text-[11px] tabular-nums text-slate-600">{fmtProc(p.numero)}</td>
            <td className="py-1 pr-2 text-slate-700">{p.tribunal}{p.uf ? `/${p.uf}` : ''}</td>
            <td className="py-1 pr-2 text-slate-600">{p.classe || '—'}</td>
            <td className="py-1 text-right tabular-nums text-slate-500">{p.ano ?? '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
    {procs.length > 40 && <p className="pt-1 text-[11px] text-slate-400">+{procs.length - 40} não exibidos</p>}
  </div>
)
const SinalCard: React.FC<{ s: Sinal; pat: PatrimonioFicha | null; onSocio: (n: string) => void }> = ({ s, pat, onSocio }) => {
  const [open, setOpen] = useState(false)
  const cor = s.nivel === 'crit' ? '#fecaca' : s.nivel === 'aten' ? '#fde68a' : '#bbf7d0'
  const icon = s.nivel === 'crit' ? <ShieldAlert size={18} className="text-red-600" /> : s.nivel === 'aten' ? <AlertTriangle size={18} className="text-amber-600" /> : <ShieldCheck size={18} className="text-emerald-600" />
  const baixados = s.estabBaixados ? (pat?.itens || []).filter((x) => x.situacao === '8') : []
  const temDrill = !!(s.processos?.length || s.socios?.length || s.estabBaixados || s.sancoes?.length)
  return (
    <div className="rounded-xl border bg-white shadow-sm" style={{ borderColor: cor }}>
      <button disabled={!temDrill} onClick={() => setOpen((o) => !o)} className="flex w-full items-start gap-3 p-3 text-left disabled:cursor-default">
        <div className="mt-0.5 shrink-0">{icon}</div>
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-bold text-slate-800">{s.titulo}</div>
          <div className="text-[12.5px] text-slate-500">{s.detalhe}</div>
        </div>
        {temDrill && <div className="mt-0.5 shrink-0 text-slate-400">{open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</div>}
      </button>
      {open && temDrill && (
        <div className="border-t border-slate-100 p-3 pt-2">
          {s.processos && <ProcTabela procs={s.processos} />}
          {s.socios && (
            <ul className="space-y-1">
              {s.socios.map((x, i) => (
                <li key={i}>
                  <button onClick={() => onSocio(x.nome)} className="text-[13px] font-medium text-brand-700 hover:underline">{x.nome}</button>
                  {x.n != null && <span className="ml-2 text-[11px] text-slate-400">{x.n} empresas</span>}
                </li>
              ))}
            </ul>
          )}
          {s.sancoes && (
            <ul className="space-y-1.5">
              {s.sancoes.map((x, i) => (
                <li key={i} className="border-b border-slate-100 pb-1.5 text-[12px] last:border-0">
                  <div className="font-semibold text-slate-700">{x.cadastro} · {x.categoria || 'sanção'}</div>
                  <div className="text-slate-500">{x.orgao}{x.uf ? `/${x.uf}` : ''} · {x.inicio || '—'}{x.fim ? ` até ${x.fim}` : ''}</div>
                  {x.fundamentacao && <div className="text-[11px] text-slate-400">{x.fundamentacao}</div>}
                </li>
              ))}
            </ul>
          )}
          {s.estabBaixados &&
            (baixados.length ? (
              <ul className="max-h-64 space-y-1 overflow-y-auto">
                {baixados.map((e, i) => (
                  <li key={i} className="flex items-center justify-between border-b border-slate-100 py-1 text-[12px] last:border-0">
                    <span className="font-mono tabular-nums text-slate-600">{fmtCNPJ(e.cnpj)}{e.matriz ? ' (matriz)' : ''}</span>
                    <span className="text-slate-400">{e.uf || '—'} · baixado {fmtData(e.dataSituacao)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[12px] text-slate-400">Carregando estabelecimentos…</p>
            ))}
        </div>
      )}
    </div>
  )
}
// Painel sob demanda: bens declarados à Justiça Eleitoral (TSE), na página da pessoa.
const BensPanel: React.FC<{ nome: string }> = ({ nome }) => {
  const [open, setOpen] = useState(false)
  const [res, setRes] = useState<BensDeclarados | null>(null)
  const [loading, setLoading] = useState(false)
  async function abrir(): Promise<void> {
    setOpen((o) => !o)
    if (res || loading) return
    setLoading(true)
    try {
      setRes(await window.api.raioxBens(nome))
    } catch (e) {
      setRes({ achou: false, total: 0, itens: [], erro: (e as Error).message })
    } finally {
      setLoading(false)
    }
  }
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <button onClick={abrir} className="flex items-center gap-2 text-[11px] font-black uppercase tracking-wider text-slate-500">
        <Landmark size={15} className="text-brand-700" /> Bens declarados (TSE) {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
      </button>
      {open &&
        (loading ? (
          <div className="mt-2 flex items-center gap-2 text-[12px] text-slate-400"><Loader2 size={13} className="animate-spin" /> buscando declarações de candidato…</div>
        ) : res ? (
          res.erro ? (
            <p className="mt-2 text-[12px] text-red-600">{res.erro}</p>
          ) : !res.achou ? (
            <p className="mt-2 text-[12px] text-slate-400">Sem declaração de bens no TSE para este nome (não consta como candidato).</p>
          ) : (
            <div className="mt-2">
              <div className="text-sm text-slate-700">
                <b>{fmtBRL(res.total)}</b> declarados em {res.ano}
                {res.cargo ? ` · candidatura a ${res.cargo}` : ''} {res.uf ? `(${res.uf})` : ''}
              </div>
              <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto">
                {res.itens.map((b, i) => (
                  <li key={i} className="flex items-start justify-between gap-3 border-b border-slate-100 py-1 text-[12px] last:border-0">
                    <span className="min-w-0 text-slate-600"><b className="text-slate-700">{b.tipo}</b> — {b.descricao}</span>
                    <span className="shrink-0 tabular-nums text-slate-700">{fmtBRL(b.valor)}</span>
                  </li>
                ))}
              </ul>
              {res.historico && res.historico.length > 1 && (
                <p className="mt-2 text-[11px] text-slate-400">Evolução declarada: {res.historico.map((h) => `${h.ano}: ${fmtBRL(h.total)}`).join(' · ')}</p>
              )}
              <p className="mt-1 text-[11px] text-slate-400">Fonte: bens declarados à Justiça Eleitoral. Cobre só quem já foi candidato.</p>
            </div>
          )
        ) : null)}
    </div>
  )
}

type Props = {
  alvo: string
  ficha?: ReceitaCNPJ
  fichaErro?: string
  kind: 'empresa' | 'socio'
  acoes: PerfilAcoes | null
  acoesLoading: boolean
  acoesErro: string | null
  status: string
  onSocio: (nome: string) => void
  onEmpresa: (cnpjBasico: string, razao: string) => void
}

export const PerfilView: React.FC<Props> = ({ alvo, ficha: f, fichaErro, kind, acoes: ac, acoesLoading, acoesErro, status, onSocio, onEmpresa }) => {
  const [tab, setTab] = useState<'ficha' | 'acoes' | 'sancoes' | 'integridade' | 'sinais'>(kind === 'empresa' && f ? 'ficha' : 'acoes')
  const [uf, setUf] = useState('')
  const [tribAll, setTribAll] = useState(false)
  const [redeOn, setRedeOn] = useState(false)
  const [grafoOpen, setGrafoOpen] = useState(false)
  const [hub, setHub] = useState<Map<string, number>>(new Map())
  const [pat, setPat] = useState<PatrimonioFicha | null>(null)
  const [patLoading, setPatLoading] = useState(false)
  const [antec, setAntec] = useState<Antecedentes | null>(null)
  const [integ, setInteg] = useState<Integridade | null>(null)
  useEffect(() => {
    window.api.raioxRedeDisponivel().then(setRedeOn).catch(() => setRedeOn(false))
  }, [])

  const cnpjBasico = (f?.cnpj || '').replace(/\D/g, '').slice(0, 8)

  // Consolidação de filiais (patrimônio do alvo) — 1 fetch, compartilhado por Correlatas e Sinais.
  const carregarPat = React.useCallback((): void => {
    if (pat || patLoading || !redeOn || !cnpjBasico) return
    setPatLoading(true)
    window.api
      .raioxPatrimonio(cnpjBasico)
      .then((p) => { if (!p.erro && !p.indisponivel) setPat(p) })
      .catch(() => {})
      .finally(() => setPatLoading(false))
  }, [pat, patLoading, redeOn, cnpjBasico])

  // Sócio-hub: conta vínculos de cada sócio do QSA (barato, poda por cluster) e marca os "hubs".
  useEffect(() => {
    if (!redeOn || !f?.qsa?.length) return
    const nomes = f.qsa.map((s) => s.nome_socio || '').filter(Boolean)
    if (!nomes.length) return
    let cancel = false
    window.api
      .raioxContagemSocios(nomes)
      .then((cs: ContagemSocio[]) => {
        if (cancel) return
        setHub(new Map(cs.map((c) => [c.nomeNorm, c.n])))
      })
      .catch(() => {})
    return () => {
      cancel = true
    }
  }, [redeOn, f])

  // Ao abrir a aba Sinais, garante a consolidação de filiais.
  useEffect(() => {
    if (tab === 'sinais') carregarPat()
  }, [tab, carregarPat])

  // Antecedentes públicos (dívida ativa + sanções) — consulta barata, carrega junto com a ficha.
  useEffect(() => {
    const cnpj = (f?.cnpj || '').replace(/\D/g, '')
    if (!redeOn || cnpj.length !== 14) return
    let cancel = false
    window.api.raioxAntecedentes(cnpj).then((a) => !cancel && setAntec(a)).catch(() => {})
    return () => { cancel = true }
  }, [redeOn, f])

  // Integridade (Lista Suja + IBAMA + CGU) — mesma lógica: consulta barata, junto com a ficha.
  useEffect(() => {
    const cnpj = (f?.cnpj || '').replace(/\D/g, '')
    if (!redeOn || cnpj.length !== 14) return
    let cancel = false
    window.api.raioxIntegridade(cnpj).then((a) => !cancel && setInteg(a)).catch(() => {})
    return () => { cancel = true }
  }, [redeOn, f])

  // Sinais de blindagem patrimonial (indícios, a partir da ficha + rede + ações). Cada sinal
  // pode carregar um "drill": lista de processos, sócios clicáveis ou estabelecimentos baixados.
  const sinais = useMemo(() => {
    if (!f) return null
    const out: Sinal[] = []
    const situ = (f.descricao_situacao_cadastral || '').toUpperCase()
    if (situ && situ !== 'ATIVA') out.push({ nivel: 'crit', titulo: `Empresa ${f.descricao_situacao_cadastral}`, detalhe: `${f.descricao_motivo_situacao_cadastral || 'motivo não informado'} · desde ${fmtData(f.data_situacao_cadastral)}` })
    else if (situ) out.push({ nivel: 'ok', titulo: 'Situação cadastral ativa', detalhe: 'A empresa consta ativa na Receita.' })
    const cap = Number(f.capital_social)
    if (!isNaN(cap)) {
      if (cap === 0) out.push({ nivel: 'aten', titulo: 'Capital social zerado', detalhe: 'Capital declarado de R$ 0 — possível subcapitalização.' })
      else if (cap < 1000) out.push({ nivel: 'aten', titulo: 'Capital social irrisório', detalhe: `Apenas ${fmtBRL(cap)} — desproporção pode indicar blindagem.` })
    }
    const anos = anosDe(f.data_inicio_atividade)
    if (anos != null && anos < 2) out.push({ nivel: 'aten', titulo: 'Empresa recém-aberta', detalhe: `Aberta há ${anos} ${anos === 1 ? 'ano' : 'anos'} — atenção a sucessão/esvaziamento.` })
    if (f.qsa?.length) {
      const hoje = Date.now()
      const rec = f.qsa
        .filter((s) => { const d = s.data_entrada_sociedade; if (!d) return false; const t = new Date(d).getTime(); return !isNaN(t) && hoje - t < 365 * 86_400_000 })
        .map((s) => ({ nome: s.nome_socio || '' }))
        .filter((x) => x.nome)
      if (rec.length) out.push({ nivel: 'aten', titulo: `Entrada recente de sócio (${rec.length})`, detalhe: 'Sócios que entraram nos últimos 12 meses — clique para abrir o perfil.', socios: rec })
      const hubNomes = f.qsa
        .map((s) => ({ nome: s.nome_socio || '', n: hub.get(norm(s.nome_socio || '')) ?? 0 }))
        .filter((x) => x.nome && x.n >= 10)
      if (hubNomes.length) out.push({ nivel: 'aten', titulo: `Sócio em muitas empresas (${hubNomes.length})`, detalhe: 'Possível laranja/testa-de-ferro — clique no nome para ver a rede dele.', socios: hubNomes })
    }
    if (pat && pat.estabelecimentos > 0 && pat.baixados > 0) {
      const crit = pat.baixados > pat.ativos
      out.push({
        nivel: crit ? 'crit' : 'aten',
        titulo: crit ? `Mais estabelecimentos baixados que ativos (${pat.baixados}×${pat.ativos})` : `${pat.baixados} estabelecimento(s) baixado(s)`,
        detalhe: `De ${pat.estabelecimentos} no total — abra para ver quais foram baixados.`,
        estabBaixados: true
      })
    }
    if (ac) {
      const desc = ac.processos.filter((p) => /DESCONSIDERA/.test(norm(p.classe)))
      if (desc.length) out.push({ nivel: 'crit', titulo: `Pedido(s) de desconsideração de PJ (${desc.length})`, detalhe: 'Já se buscou atingir o patrimônio dos sócios.', processos: desc })
      const frus = ac.processos.filter((p) => p.frustrada)
      if (frus.length) out.push({ nivel: 'aten', titulo: `Execução(ões) frustrada(s) (${frus.length})`, detalhe: 'Credores já não encontraram bens penhoráveis.', processos: frus })
      const reu = ac.processos.filter((p) => p.polo === 'P')
      if (reu.length) out.push({ nivel: reu.length >= 10 ? 'aten' : 'ok', titulo: `Figura como réu em ${reu.length} ação(ões)`, detalhe: 'Processos em que é executada/demandada — abra a lista com tribunal e classe.', processos: reu })
      const autor = ac.processos.filter((p) => p.polo === 'A')
      if (autor.length) out.push({ nivel: 'ok', titulo: `Figura como autor em ${autor.length} ação(ões)`, detalhe: 'Processos que move — abra a lista com tribunal e classe.', processos: autor })
    }
    if (antec) {
      if (antec.divida && antec.divida.total > 0)
        out.push({ nivel: 'crit', titulo: `Dívida Ativa da União: ${fmtBRL(antec.divida.total)}`, detalhe: `${antec.divida.inscricoes} inscrição(ões) na PGFN${antec.divida.fontes ? ' · ' + antec.divida.fontes : ''}.` })
      if (antec.sancoes.length)
        out.push({ nivel: 'crit', titulo: `${antec.sancoes.length} sanção(ões) (CEIS/CNEP)`, detalhe: 'Empresa inidônea/suspensa/punida — abra para ver órgão e fundamento.', sancoes: antec.sancoes })
    }
    if (integ) {
      if (integ.trabalhoEscravo.length)
        out.push({ nivel: 'crit', titulo: `Na Lista Suja do Trabalho Escravo (${integ.trabalhoEscravo.length})`, detalhe: 'Cadastro de empregadores com trabalho análogo à escravidão — veja a aba Integridade.' })
      if (integ.cgu.length)
        out.push({ nivel: 'crit', titulo: `${integ.cgu.length} registro(s) CGU (leniência/CEPIM)`, detalhe: 'Acordo de leniência ou impedimento de convênio — veja a aba Integridade.' })
      if (integ.ibamaEmbargos > 0)
        out.push({ nivel: 'aten', titulo: `${integ.ibamaEmbargos} área(s) embargada(s) pelo IBAMA`, detalhe: 'Restrição ambiental sobre imóvel/atividade — veja a aba Integridade.' })
      if (integ.ibamaMultas > 0)
        out.push({ nivel: 'aten', titulo: `Multas ambientais: ${fmtBRL(integ.ibamaMultas)}`, detalhe: `${integ.ibamaAutos} auto(s) de infração do IBAMA.` })
    }
    const ord = { crit: 0, aten: 1, ok: 2 }
    return out.sort((a, b) => ord[a.nivel] - ord[b.nivel])
  }, [f, hub, ac, pat, antec, integ])

  const der = useMemo(() => {
    if (!ac) return null
    const procs = ac.processos
    const filtered = uf ? procs.filter((p) => (p.uf || '—') === uf) : procs
    const cont = (fn: (p: PerfilProcesso) => string | null | undefined): { nome: string; n: number }[] => {
      const m = new Map<string, number>()
      for (const p of filtered) { const k = fn(p); if (!k) continue; m.set(k, (m.get(k) ?? 0) + 1) }
      return [...m.entries()].map(([nome, n]) => ({ nome, n })).sort((a, b) => b.n - a.n)
    }
    const ufs = (() => {
      const m = new Map<string, number>()
      for (const p of procs) { const k = p.uf || '—'; m.set(k, (m.get(k) ?? 0) + 1) }
      return [...m.entries()].map(([u, n]) => ({ u, n })).sort((a, b) => b.n - a.n)
    })()
    const MARC = ['Cobrança', 'Imóveis', 'Contratos', 'Com acordo', 'Execução frustrada', 'Desconsideração de PJ', 'Com liminar/tutela', 'Transitado em julgado']
    const marcMap = new Map<string, number>()
    for (const p of filtered) for (const k of marcadores(p)) marcMap.set(k, (marcMap.get(k) ?? 0) + 1)
    const resultado = [
      { nome: 'Procedente', n: filtered.filter((p) => p.procedente).length },
      { nome: 'Procedente em parte', n: filtered.filter((p) => p.procedenteParte).length },
      { nome: 'Improcedente', n: filtered.filter((p) => p.improcedente).length },
      { nome: 'Acordo homologado', n: filtered.filter((p) => p.acordo).length },
      { nome: 'Extinto (sem mérito)', n: filtered.filter((p) => p.extinto).length }
    ].filter((x) => x.n > 0)
    const polo = [
      { nome: 'Ativo', n: filtered.filter((p) => p.polo === 'A').length },
      { nome: 'Passivo', n: filtered.filter((p) => p.polo === 'P').length },
      { nome: 'Indefinido', n: filtered.filter((p) => !p.polo).length }
    ].filter((x) => x.n > 0)
    return {
      total: filtered.length,
      autor: filtered.filter((p) => p.polo === 'A').length,
      reu: filtered.filter((p) => p.polo === 'P').length,
      ufs,
      tipos: cont(tipoPrincipal),
      marcadores: MARC.map((nome) => ({ nome, n: marcMap.get(nome) ?? 0 })).filter((x) => x.n > 0),
      resultado,
      polo,
      porClasse: cont((p) => p.classe || 'Sem classe'),
      porTribunal: cont((p) => p.tribunal),
      porAno: cont((p) => (p.ano ? String(p.ano) : null)).sort((a, b) => a.nome.localeCompare(b.nome))
    }
  }, [ac, uf])

  if (fichaErro && !f) return <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{fichaErro}</div>

  const ativa = (f?.descricao_situacao_cadastral || '').toUpperCase() === 'ATIVA'
  const ender = f ? [f.descricao_tipo_de_logradouro, f.logradouro, f.numero].filter(Boolean).join(' ') : ''
  const kv = (a: { nome: string; n: number }[]): { key: string; value: number }[] => a.map((x) => ({ key: x.nome, value: x.n }))
  const podeGrafo = redeOn && (kind === 'empresa' ? !!cnpjBasico : !!alvo)

  return (
    <div className="space-y-4">
      {/* Cabeçalho do alvo */}
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
          {kind === 'empresa' ? <Building2 size={22} /> : <Users size={22} />}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-bold text-slate-900">{f?.razao_social || alvo}</h2>
          <p className="text-[12.5px] text-slate-500">
            {kind === 'socio' ? 'Pessoa · ações por nome + rede de empresas' : f ? fmtCNPJ(f.cnpj || '') || 'Empresa' : 'Empresa (busca por nome)'}
          </p>
        </div>
        {podeGrafo && (
          <button
            onClick={() => setGrafoOpen(true)}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-brand-600 bg-brand-50 px-3.5 py-2 text-[13px] font-bold text-brand-700 transition hover:bg-brand-600 hover:text-white"
          >
            <Share2 size={15} /> Grafo de rede
          </button>
        )}
      </div>

      {/* Página do sócio: empresas vinculadas (auto) + bens declarados (TSE, sob demanda) */}
      {kind === 'socio' && redeOn && (
        <>
          <PainelSocioVinculos nome={alvo} onEmpresa={onEmpresa} />
          <BensPanel nome={alvo} />
        </>
      )}

      {/* Abas internas */}
      <div className="flex gap-1 rounded-lg border border-slate-200 bg-white p-1">
        <button
          onClick={() => setTab('ficha')}
          className={`flex items-center gap-1.5 rounded-md px-4 py-1.5 text-xs font-bold transition ${tab === 'ficha' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
        >
          <FileText size={14} /> Ficha do CNPJ
        </button>
        <button
          onClick={() => setTab('acoes')}
          className={`flex items-center gap-1.5 rounded-md px-4 py-1.5 text-xs font-bold transition ${tab === 'acoes' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
        >
          <Gavel size={14} /> Ações judiciais {acoesLoading && <Loader2 size={12} className="animate-spin" />}
        </button>
        {kind === 'empresa' && f && (
          <>
            <button
              onClick={() => setTab('sancoes')}
              className={`flex items-center gap-1.5 rounded-md px-4 py-1.5 text-xs font-bold transition ${tab === 'sancoes' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
            >
              <Landmark size={14} /> Sanções e dívida
            </button>
            <button
              onClick={() => setTab('integridade')}
              className={`flex items-center gap-1.5 rounded-md px-4 py-1.5 text-xs font-bold transition ${tab === 'integridade' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
            >
              <Leaf size={14} /> Integridade
            </button>
            <button
              onClick={() => setTab('sinais')}
              className={`flex items-center gap-1.5 rounded-md px-4 py-1.5 text-xs font-bold transition ${tab === 'sinais' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
            >
              <ShieldAlert size={14} /> Sinais de atenção
            </button>
          </>
        )}
      </div>

      {/* ---------------- ABA: FICHA ---------------- */}
      {tab === 'ficha' &&
        (f ? (
          <>
            {redeOn && cnpjBasico && <GrupoPatrimonio cnpjBasico={cnpjBasico} pat={pat} onNeedPat={carregarPat} onEmpresa={onEmpresa} />}

            <Card title="Ficha cadastral (Receita Federal)">
              <dl className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-px bg-slate-200">
                <FichaItem dt="Situação" cor={ativa ? '#059669' : '#dc2626'}>{f.descricao_situacao_cadastral || '—'}</FichaItem>
                <FichaItem dt="Desde">{fmtData(f.data_situacao_cadastral)}</FichaItem>
                <FichaItem dt="Capital social">{fmtBRL(Number(f.capital_social))}</FichaItem>
                <FichaItem dt="Em atividade há">{anosDe(f.data_inicio_atividade) != null ? `${anosDe(f.data_inicio_atividade)} anos` : '—'}</FichaItem>
                <FichaItem dt="Porte">{f.porte || '—'}</FichaItem>
                <FichaItem dt="Atividade principal">{f.cnae_fiscal_descricao || '—'}</FichaItem>
                <FichaItem dt="Natureza jurídica">{f.natureza_juridica || '—'}</FichaItem>
                <FichaItem dt="Município">{(f.municipio || '—') + '/' + (f.uf || '—')}</FichaItem>
                <FichaItem dt="Endereço">{ender || '—'}</FichaItem>
                <FichaItem dt="Contato">{[f.ddd_telefone_1, f.email].filter(Boolean).join(' · ') || '—'}</FichaItem>
              </dl>
            </Card>

            {redeOn && f.cep && <BotaoEnderecoEmpresas uf={f.uf} cep={f.cep} numero={f.numero} onEmpresa={onEmpresa} />}

            {f.qsa && f.qsa.length > 0 && (
              <Card title={`Quadro societário (${f.qsa.length})`}>
                <ul className="divide-y divide-slate-100">
                  {f.qsa.map((s, i) => {
                    const n = hub.get(norm(s.nome_socio || ''))
                    const isHub = (n ?? 0) >= 10
                    return (
                      <li key={i}>
                        <button onClick={() => s.nome_socio && onSocio(s.nome_socio)} className="flex w-full items-center justify-between gap-3 py-2.5 text-left transition hover:bg-slate-50">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-semibold text-brand-700">{s.nome_socio || '—'}</span>
                              {n != null && (
                                <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${isHub ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-500'}`} title="Empresas em que este nome é sócio">
                                  {n} {n === 1 ? 'empresa' : 'empresas'}{isHub ? ' · atenção' : ''}
                                </span>
                              )}
                            </div>
                            <div className="text-[12px] text-slate-500">{(s.qualificacao_socio || '—') + ' · desde ' + fmtData(s.data_entrada_sociedade) + ' · doc ' + (s.cnpj_cpf_do_socio || '—')}</div>
                          </div>
                          <ChevronRight size={16} className="shrink-0 text-slate-400" />
                        </button>
                        {redeOn && s.nome_socio && (
                          <div className="pb-2 pl-1">
                            <BotaoSocioEmpresas nome={s.nome_socio} onEmpresa={onEmpresa} excluir={cnpjBasico} />
                          </div>
                        )}
                      </li>
                    )
                  })}
                </ul>
                <p className="mt-2 text-[11.5px] text-slate-400">
                  Clique no nome para o perfil do sócio (ações + rede). O selo mostra em quantas empresas o nome é sócio —
                  <b className="text-red-600"> · atenção</b> marca possível "sócio-hub".
                </p>
              </Card>
            )}
          </>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-500">
            Ficha da Receita indisponível {kind === 'socio' ? 'para pessoa (documento vem mascarado) — veja a rede de empresas acima e as ações abaixo' : 'na busca por nome (nome→CNPJ não é aberto). Veja as ações na outra aba.'}
          </div>
        ))}

      {/* ---------------- ABA: AÇÕES ---------------- */}
      {tab === 'acoes' && (
        <>
          {acoesLoading ? (
            <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-6 text-slate-500 shadow-sm">
              <Loader2 size={20} className="animate-spin text-brand-600" />
              <div>
                <div className="text-sm font-semibold text-slate-700">Levantando as ações…</div>
                <div className="text-[12.5px] text-slate-500">{status || 'consultando DJEN + DataJud (pode levar 1–2 min)'}</div>
              </div>
            </div>
          ) : acoesErro ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-700">{acoesErro}</div>
          ) : !ac || ac.semResultado ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[13px] text-slate-500">
              {ac?.serverErro
                ? 'O DJEN está instável agora — não foi possível levantar as ações. Tente de novo em alguns minutos.'
                : `Nenhuma ação encontrada no DJEN para "${alvo}" nos últimos 12 meses.`}
            </div>
          ) : (
            der && (
              <>
                {/* Filtro por estado (dropdown) */}
                {der.ufs.length > 1 && (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Estado</span>
                    <select
                      value={uf}
                      onChange={(e) => setUf(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 outline-none focus:border-brand-500"
                    >
                      <option value="">Todos os estados ({ac.processos.length})</option>
                      {der.ufs.map((x) => (
                        <option key={x.u} value={x.u}>
                          {x.u} ({x.n})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {ac.serverErro && (
                  <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-700">
                    <AlertTriangle size={15} /> O DJEN oscilou durante a coleta — os números podem estar incompletos.
                  </div>
                )}

                {/* KPIs */}
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  <Kpi icon={<Scale size={14} />} label="Processos" value={String(der.total)} sub={uf ? `em ${uf}` : `${ac.processosCasados} no DataJud · ${ac.coberturaJoin}%`} />
                  <Kpi icon={<Gavel size={14} />} label="Como autor" value={String(der.autor)} cor="#1f5ae0" />
                  <Kpi icon={<Gavel size={14} />} label="Como réu" value={String(der.reu)} cor="#dc2626" />
                  <Kpi icon={<Building2 size={14} />} label="Publicações DJEN" value={String(ac.djenPublicacoes)} sub="12 meses" />
                </div>

                {/* Donuts */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <Card title="Autor × Réu">
                    <Donut data={der.polo.map((x) => ({ name: x.nome, value: x.n }))} colors={COR_POLO} />
                  </Card>
                  <Card title="Resultado das sentenças">
                    {der.resultado.length ? <Donut data={der.resultado.map((x) => ({ name: x.nome, value: x.n }))} colors={COR_RES} /> : <p className="text-xs text-slate-400">Sem sentença registrada no recorte.</p>}
                  </Card>
                </div>

                {/* Tipos (gráfico) + Marcadores (tabela) */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <Card title="Tipos de ação">
                    <BarH data={kv(der.tipos)} color="#1f5ae0" height={Math.max(200, der.tipos.length * 26)} />
                  </Card>
                  <Card title="Marcadores relevantes">
                    <StatTable rows={der.marcadores} total={der.total} vazio="Nenhum marcador no recorte." />
                  </Card>
                </div>

                {/* Tribunal (gráfico, top10/todos) */}
                <Card
                  title="Por tribunal"
                  right={
                    der.porTribunal.length > 10 ? (
                      <button onClick={() => setTribAll((v) => !v)} className="text-[11px] font-semibold text-brand-700 hover:underline">
                        {tribAll ? 'Top 10' : `Ver todos (${der.porTribunal.length})`}
                      </button>
                    ) : undefined
                  }
                >
                  <BarH data={kv(tribAll ? der.porTribunal : der.porTribunal.slice(0, 10))} color="#7c3aed" height={Math.max(220, (tribAll ? der.porTribunal.length : Math.min(10, der.porTribunal.length)) * 26)} />
                </Card>

                {/* Classes (tabela) + Ano (gráfico) */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <Card title="Classes processuais (detalhado)">
                    <StatTable rows={der.porClasse} total={der.total} max={14} />
                  </Card>
                  {der.porAno.length > 1 && (
                    <Card title="Novos processos por ano">
                      <BarV data={kv(der.porAno)} color="#059669" />
                    </Card>
                  )}
                </div>
              </>
            )
          )}
        </>
      )}

      {/* ---------------- ABA: SANÇÕES E DÍVIDA ---------------- */}
      {tab === 'sancoes' && (
        <>
          {!f ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[13px] text-slate-500">Antecedentes só para empresa com CNPJ.</div>
          ) : !antec ? (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-4 text-[13px] text-slate-500 shadow-sm"><Loader2 size={16} className="animate-spin text-brand-600" /> consultando as bases públicas…</div>
          ) : antec.indisponivel ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[13px] text-slate-500">Rede não configurada (sem chave do BigQuery).</div>
          ) : antec.pendente ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-700">As bases públicas estão sendo baixadas pela primeira vez ao fundo — reabra este CNPJ em alguns minutos.</div>
          ) : antec.erro ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700">{antec.erro}</div>
          ) : (
            <>
              <Card title="Dívida Ativa da União (PGFN)">
                {antec.divida && antec.divida.total > 0 ? (
                  <>
                    <div className="flex flex-wrap items-baseline gap-3">
                      <span className="text-2xl font-bold text-red-700">{fmtBRL(antec.divida.total)}</span>
                      <span className="text-[12px] text-slate-500">{antec.divida.inscricoes} inscrição(ões){antec.divida.fontes ? ` · ${antec.divida.fontes}` : ''}{antec.divida.uf ? ` · ${antec.divida.uf}` : ''}</span>
                    </div>
                    {antec.divida.itens && antec.divida.itens.length > 0 && (
                      <div className="mt-3 max-h-96 overflow-y-auto">
                        <table className="w-full text-[12px]">
                          <thead>
                            <tr className="text-left text-[10px] uppercase tracking-wide text-slate-400">
                              <th className="py-1 pr-2">Inscrição</th>
                              <th className="py-1 pr-2">Crédito</th>
                              <th className="py-1 pr-2">Situação</th>
                              <th className="py-1 pr-2">Fonte</th>
                              <th className="py-1 text-right">Valor</th>
                            </tr>
                          </thead>
                          <tbody>
                            {antec.divida.itens.map((x, i) => (
                              <tr key={i} className="border-t border-slate-100">
                                <td className="py-1 pr-2 font-mono text-[11px] text-slate-600" title={x.ajuizado ? 'Ajuizada' : 'Não ajuizada'}>{x.numero || '—'}{x.ajuizado ? ' (aj.)' : ''}</td>
                                <td className="py-1 pr-2 text-slate-600">{x.tipoCredito || '—'}</td>
                                <td className="py-1 pr-2 text-slate-500">{x.situacao || '—'}</td>
                                <td className="py-1 pr-2 text-[11px] text-slate-400">{x.fonte}</td>
                                <td className="py-1 text-right font-semibold tabular-nums text-slate-700">{fmtBRL(x.valor)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {antec.divida.inscricoes > antec.divida.itens.length && (
                          <p className="pt-1 text-[11px] text-slate-400">Mostrando as {antec.divida.itens.length} maiores de {antec.divida.inscricoes} inscrições. (aj.) = já ajuizada.</p>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-[13px] text-emerald-700">Sem dívida ativa (Previdenciário/FGTS) registrada.</p>
                )}
                <p className="mt-2 text-[11px] text-slate-400">Fontes: Previdenciário + FGTS. (Não-Previdenciário entra no redesenho da atualização.)</p>
              </Card>

              <Card title={`Sanções — CEIS / CNEP (${antec.sancoes.length})`}>
                {antec.sancoes.length ? (
                  <ul className="divide-y divide-slate-100">
                    {antec.sancoes.map((x, i) => (
                      <li key={i} className="py-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">{x.cadastro}</span>
                          <span className="text-[13px] font-semibold text-slate-800">{x.categoria || 'sanção'}</span>
                        </div>
                        <div className="text-[12px] text-slate-500">{x.orgao}{x.uf ? `/${x.uf}` : ''}{x.esfera ? ` · ${x.esfera}` : ''} · {x.inicio || '—'}{x.fim ? ` até ${x.fim}` : ''}</div>
                        {x.fundamentacao && <div className="text-[11px] text-slate-400">{x.fundamentacao}</div>}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[13px] text-emerald-700">Nenhuma sanção vigente (CEIS/CNEP).</p>
                )}
              </Card>
              <p className="text-[11.5px] text-slate-400">Fonte: PGFN (dívida ativa) + Portal da Transparência/CGU (CEIS/CNEP). Bases hospedadas no BigQuery e atualizadas sozinhas quando o app abre.</p>
            </>
          )}
        </>
      )}

      {/* ---------------- ABA: INTEGRIDADE (Lista Suja + IBAMA + CGU) ---------------- */}
      {tab === 'integridade' && (
        <>
          {!f ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[13px] text-slate-500">Integridade só para empresa com CNPJ.</div>
          ) : !integ ? (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-4 text-[13px] text-slate-500 shadow-sm"><Loader2 size={16} className="animate-spin text-brand-600" /> consultando as bases de integridade…</div>
          ) : integ.indisponivel ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[13px] text-slate-500">Rede não configurada (sem chave do BigQuery).</div>
          ) : integ.erro ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700">{integ.erro}</div>
          ) : (
            <>
              <Card title="Lista Suja do Trabalho Escravo (MTE)">
                {integ.trabalhoEscravo.length ? (
                  <ul className="divide-y divide-slate-100">
                    {integ.trabalhoEscravo.map((x, i) => (
                      <li key={i} className="flex items-start gap-2 py-2">
                        <HeartCrack size={15} className="mt-0.5 shrink-0 text-red-600" />
                        <div className="text-[13px]">
                          <div className="font-semibold text-slate-800">Inclusão em {x.inclusao || x.ano} — {x.uf}</div>
                          <div className="text-[12px] text-slate-500">Estabelecimento: {x.estabelecimento || '—'} · Trabalhadores envolvidos: {x.trabalhadores || '—'} · CNAE: {x.cnae || '—'}</div>
                          {x.decisao && <div className="text-[11px] text-slate-400">{x.decisao}</div>}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[13px] text-emerald-700">Não consta no Cadastro de Empregadores (trabalho análogo à escravidão).</p>
                )}
              </Card>

              <Card title="IBAMA — Autuações e embargos ambientais">
                <div className="mb-2 grid grid-cols-2 gap-3 md:grid-cols-3">
                  <Kpi icon={<Leaf size={13} />} label="Multas (autos)" value={fmtBRL(integ.ibamaMultas)} sub={`${integ.ibamaAutos} auto(s)`} cor={integ.ibamaMultas > 0 ? '#dc2626' : undefined} />
                  <Kpi icon={<Leaf size={13} />} label="Áreas embargadas" value={String(integ.ibamaEmbargos)} cor={integ.ibamaEmbargos > 0 ? '#dc2626' : undefined} />
                </div>
                {integ.ibama.length ? (
                  <div className="max-h-72 overflow-y-auto">
                    <table className="w-full text-[12px]">
                      <thead>
                        <tr className="text-left text-[10px] uppercase tracking-wide text-slate-400">
                          <th className="py-1 pr-2">Tipo</th>
                          <th className="py-1 pr-2">Data</th>
                          <th className="py-1 pr-2">Local</th>
                          <th className="py-1 pr-2">Descrição</th>
                          <th className="py-1 text-right">Valor/Área</th>
                        </tr>
                      </thead>
                      <tbody>
                        {integ.ibama.map((x, i) => (
                          <tr key={i} className="border-t border-slate-100">
                            <td className="py-1 pr-2"><span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${x.tipo === 'AUTO' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>{x.tipo}</span></td>
                            <td className="py-1 pr-2 text-slate-500">{x.data || '—'}</td>
                            <td className="py-1 pr-2 text-slate-600">{x.municipio}{x.uf ? `/${x.uf}` : ''}</td>
                            <td className="py-1 pr-2 text-slate-600">{x.descricao || '—'}{x.situacao ? ` (${x.situacao})` : ''}</td>
                            <td className="py-1 text-right font-semibold tabular-nums text-slate-700">{x.valor != null ? fmtBRL(x.valor) : x.area != null ? `${x.area.toLocaleString('pt-BR')} ha` : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-[13px] text-emerald-700">Sem autuações ou embargos ambientais do IBAMA.</p>
                )}
              </Card>

              <Card title="CGU — Acordos de leniência e CEPIM">
                {integ.cgu.length ? (
                  <ul className="divide-y divide-slate-100">
                    {integ.cgu.map((x, i) => (
                      <li key={i} className="py-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">{x.cadastro}</span>
                          <span className="text-[13px] font-semibold text-slate-800">{x.orgao || '—'}</span>
                        </div>
                        <div className="text-[12px] text-slate-500">{x.detalhe}{x.data ? ` · ${x.data}` : ''}</div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[13px] text-emerald-700">Sem acordos de leniência ou impedimento (CEPIM).</p>
                )}
              </Card>
              <p className="text-[11.5px] text-slate-400">Fontes: Ministério do Trabalho e Emprego (Cadastro de Empregadores), IBAMA (dados abertos) e CGU/Portal da Transparência (leniência, CEPIM). Bases hospedadas no BigQuery.</p>
            </>
          )}
        </>
      )}

      {/* ---------------- ABA: SINAIS DE ATENÇÃO ---------------- */}
      {tab === 'sinais' && (
        <>
          {!f ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[13px] text-slate-500">Sinais só para empresa com CNPJ (a ficha alimenta os indícios).</div>
          ) : (
            <>
              {sinais && (
                <div className="flex flex-wrap gap-2">
                  <span className="rounded-full bg-red-100 px-3 py-1 text-[12px] font-bold text-red-700">{sinais.filter((s) => s.nivel === 'crit').length} críticos</span>
                  <span className="rounded-full bg-amber-100 px-3 py-1 text-[12px] font-bold text-amber-700">{sinais.filter((s) => s.nivel === 'aten').length} de atenção</span>
                </div>
              )}
              {(acoesLoading || patLoading) && (
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[12.5px] text-slate-500">
                  <Loader2 size={14} className="animate-spin" /> {acoesLoading ? 'ações ainda carregando' : 'consolidando filiais'} — alguns sinais podem aparecer em seguida.
                </div>
              )}
              <div className="space-y-2">
                {sinais && sinais.map((s, i) => <SinalCard key={i} s={s} pat={pat} onSocio={onSocio} />)}
                {sinais && sinais.filter((s) => s.nivel !== 'ok').length === 0 && !acoesLoading && !patLoading && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-700">Nenhum sinal de alerta com os dados disponíveis.</div>
                )}
              </div>

              {/* Cruzamento de endereço (sob demanda): outras empresas no mesmo endereço */}
              {redeOn && f.cep && (
                <div>
                  <div className="mb-1 mt-1 text-[11px] font-black uppercase tracking-wider text-slate-500">Mais cruzamentos</div>
                  <BotaoEnderecoEmpresas uf={f.uf} cep={f.cep} numero={f.numero} onEmpresa={onEmpresa} />
                </div>
              )}
              <p className="text-[11.5px] text-slate-400">
                São <b>indícios</b> a partir de dados públicos (Receita + rede + DJEN/DataJud), não prova de fraude. Servem para
                orientar diligência (pedido de desconsideração, penhora, investigação patrimonial).
              </p>
            </>
          )}
        </>
      )}

      {grafoOpen && (
        <GrafoRede
          root={
            kind === 'empresa'
              ? { tipo: 'empresa', label: f?.razao_social || alvo, cnpjBasico }
              : { tipo: 'socio', label: alvo, nome: alvo }
          }
          onOpenNode={(nd) => {
            setGrafoOpen(false)
            if (nd.tipo === 'empresa' && nd.cnpjBasico) onEmpresa(nd.cnpjBasico, nd.label)
            else if (nd.tipo === 'socio' && nd.nome) onSocio(nd.nome)
          }}
          onClose={() => setGrafoOpen(false)}
        />
      )}
    </div>
  )
}

export default PerfilView
