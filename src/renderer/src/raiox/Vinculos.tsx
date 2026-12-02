import React, { useEffect, useState } from 'react'
import { Loader2, Network, ChevronDown, ChevronRight, MapPin } from 'lucide-react'
import type { RedeResultado, EmpresaVinculo } from '@shared/raiox'

const SITU: Record<string, string> = { '2': 'Ativa', '8': 'Baixada', '4': 'Inapta', '3': 'Suspensa', '1': 'Nula' }
const corSitu = (s?: string): string => (s === '2' ? '#059669' : s === '8' ? '#dc2626' : '#8c5a00')
type OnEmpresa = (cnpjBasico: string, razao: string) => void
const basicoDe = (v: EmpresaVinculo): string => v.cnpjBasico || (v.cnpj || '').replace(/\D/g, '').slice(0, 8)

// Nome da empresa: clicável (abre o perfil) quando dá para derivar o cnpj_basico.
const NomeEmpresa: React.FC<{ v: EmpresaVinculo; onEmpresa?: OnEmpresa }> = ({ v, onEmpresa }) => {
  const cb = basicoDe(v)
  if (onEmpresa && cb.length === 8)
    return (
      <button onClick={() => onEmpresa(cb, v.razaoSocial)} className="truncate text-left text-[13px] font-medium text-brand-700 hover:underline">
        {v.razaoSocial}
      </button>
    )
  return <div className="truncate text-[13px] font-medium text-slate-700">{v.razaoSocial}</div>
}

const Lista: React.FC<{ res: RedeResultado; comEndereco?: boolean; onEmpresa?: OnEmpresa }> = ({ res, comEndereco, onEmpresa }) => {
  if (res.indisponivel) return <p className="py-1 text-[12px] text-slate-400">Rede não configurada (sem chave do BigQuery).</p>
  if (res.erro) return <p className="py-1 text-[12px] text-red-600">{res.erro}</p>
  if (!res.itens.length) return <p className="py-1 text-[12px] text-slate-400">Nada encontrado.</p>
  return (
    <ul className="mt-1 space-y-1">
      {res.itens.map((v: EmpresaVinculo, i) => (
        <li key={i} className="flex items-start justify-between gap-2 border-b border-slate-100 py-1 last:border-0">
          <div className="min-w-0">
            <NomeEmpresa v={v} onEmpresa={onEmpresa} />
            <div className="text-[11px] tabular-nums text-slate-400">
              {v.cnpj || v.cnpjBasico}
              {v.qualificacao ? ' · qualif. ' + v.qualificacao : ''}
              {comEndereco && v.numero ? ' · nº ' + v.numero : ''}
            </div>
          </div>
          {comEndereco && v.situacao && (
            <span className="shrink-0 text-[10.5px] font-semibold" style={{ color: corSitu(v.situacao) }}>
              {SITU[v.situacao] || v.situacao}
            </span>
          )}
        </li>
      ))}
      {res.itens.length >= 300 && <li className="text-[11px] text-slate-400">(mostrando os primeiros 300)</li>}
    </ul>
  )
}

// Painel que carrega SOZINHO as empresas vinculadas a um sócio (usado na página do sócio).
export const PainelSocioVinculos: React.FC<{ nome: string; onEmpresa?: OnEmpresa }> = ({ nome, onEmpresa }) => {
  const [res, setRes] = useState<RedeResultado | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let cancel = false
    setLoading(true)
    window.api.raioxSocioEmpresas(nome).then((r) => !cancel && setRes(r)).catch((e) => !cancel && setRes({ itens: [], erro: (e as Error).message })).finally(() => !cancel && setLoading(false))
    return () => { cancel = true }
  }, [nome])
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-center gap-2">
        <Network size={15} className="text-brand-700" />
        <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-500">Empresas vinculadas a este sócio</h4>
        {res?.itens.length ? <span className="text-[11px] text-slate-400">({res.itens.length})</span> : null}
      </div>
      {loading ? (
        <div className="flex items-center gap-2 py-1 text-[12px] text-slate-400"><Loader2 size={14} className="animate-spin" /> consultando a base da Receita…</div>
      ) : res ? (
        res.indisponivel ? (
          <p className="text-[12px] text-slate-400">Rede não configurada.</p>
        ) : res.erro ? (
          <p className="text-[12px] text-red-600">{res.erro}</p>
        ) : !res.itens.length ? (
          <p className="text-[12px] text-slate-400">Nenhum vínculo encontrado no nome exato.</p>
        ) : (
          <ul className="space-y-1">
            {res.itens.map((v, i) => (
              <li key={i} className="flex items-center justify-between gap-2 border-b border-slate-100 py-1 last:border-0">
                <div className="min-w-0">
                  <NomeEmpresa v={v} onEmpresa={onEmpresa} />
                  <div className="text-[11px] tabular-nums text-slate-400">{v.cnpjBasico}{v.qualificacao ? ' · qualif. ' + v.qualificacao : ''}</div>
                </div>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </div>
  )
}

// Botão on-click: empresas de um sócio (por nome). `excluir` remove a própria empresa pesquisada.
export const BotaoSocioEmpresas: React.FC<{ nome: string; onEmpresa?: OnEmpresa; excluir?: string }> = ({ nome, onEmpresa, excluir }) => {
  const [open, setOpen] = useState(false)
  const [res, setRes] = useState<RedeResultado | null>(null)
  const [loading, setLoading] = useState(false)
  async function abrir(): Promise<void> {
    setOpen((o) => !o)
    if (res || loading) return
    setLoading(true)
    try {
      const r = await window.api.raioxSocioEmpresas(nome)
      const ex = (excluir || '').replace(/\D/g, '').slice(0, 8)
      const itens = ex ? r.itens.filter((v) => basicoDe(v) !== ex) : r.itens
      setRes({ ...r, itens, total: itens.length })
    } catch (e) {
      setRes({ itens: [], erro: (e as Error).message })
    } finally {
      setLoading(false)
    }
  }
  return (
    <div>
      <button onClick={abrir} className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-brand-700 hover:underline">
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <Network size={12} /> outras empresas deste sócio
        {res?.itens.length ? <span className="text-slate-400">({res.itens.length})</span> : null}
      </button>
      {open && (loading ? <div className="flex items-center gap-2 py-1 text-[12px] text-slate-400"><Loader2 size={13} className="animate-spin" /> consultando a base da Receita…</div> : res && <Lista res={res} onEmpresa={onEmpresa} />)}
    </div>
  )
}

// Botão on-click: empresas no mesmo endereço
export const BotaoEnderecoEmpresas: React.FC<{ uf?: string; cep?: string; numero?: string; onEmpresa?: OnEmpresa }> = ({ uf, cep, numero, onEmpresa }) => {
  const [open, setOpen] = useState(false)
  const [res, setRes] = useState<RedeResultado | null>(null)
  const [loading, setLoading] = useState(false)
  async function abrir(): Promise<void> {
    setOpen((o) => !o)
    if (res || loading) return
    setLoading(true)
    try {
      setRes(await window.api.raioxEnderecoEmpresas({ uf, cep, numero }))
    } catch (e) {
      setRes({ itens: [], erro: (e as Error).message })
    } finally {
      setLoading(false)
    }
  }
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
      <button onClick={abrir} className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-brand-700 hover:underline">
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <MapPin size={13} /> Outras empresas neste endereço
        {res?.itens.length ? <span className="text-slate-400">({res.itens.length})</span> : null}
      </button>
      {open && (loading ? <div className="flex items-center gap-2 py-1 text-[12px] text-slate-400"><Loader2 size={14} className="animate-spin" /> consultando a base da Receita…</div> : res && <Lista res={res} comEndereco onEmpresa={onEmpresa} />)}
    </div>
  )
}
