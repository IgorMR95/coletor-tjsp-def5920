import React, { useEffect, useState } from 'react'
import { Loader2, Newspaper, MapPin, AlertTriangle, ExternalLink } from 'lucide-react'
import type { DiarioMencao } from '@shared/raiox'
import { BarH, BarV } from '../report/charts'

// cache por (cnpj|nome) — evita refazer a busca ao alternar de aba
const CACHE = new Map<string, DiarioMencao>()

const Card: React.FC<{ title: string; children: React.ReactNode; right?: React.ReactNode }> = ({ title, children, right }) => (
  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="mb-3 flex items-center justify-between">
      <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-500">{title}</h4>
      {right}
    </div>
    <div className="overflow-x-auto">{children}</div>
  </div>
)
const Kpi: React.FC<{ icon: React.ReactNode; label: string; value: string; sub?: string }> = ({ icon, label, value, sub }) => (
  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="mb-1.5 flex items-center gap-2 text-slate-400">
      {icon}
      <span className="text-[10px] font-black uppercase tracking-wider">{label}</span>
    </div>
    <div className="text-2xl font-bold leading-none text-slate-800">{value}</div>
    {sub && <div className="mt-1 text-[11px] text-slate-400">{sub}</div>}
  </div>
)

export const DiarioView: React.FC<{ cnpj: string | null; nome: string | null }> = ({ cnpj, nome }) => {
  const key = (cnpj || '') + '|' + (nome || '')
  const [dados, setDados] = useState<DiarioMencao | null>(() => CACHE.get(key) || null)
  const [loading, setLoading] = useState(!CACHE.get(key))

  useEffect(() => {
    if (CACHE.get(key)) {
      setDados(CACHE.get(key)!)
      setLoading(false)
      return
    }
    let cancel = false
    setLoading(true)
    window.api
      .raioxDiario({ cnpj: cnpj || undefined, nome: nome || undefined })
      .then((r) => {
        if (cancel) return
        CACHE.set(key, r)
        setDados(r)
      })
      .catch((e) => {
        if (cancel) return
        setDados({ termoCnpj: null, termoNome: null, totalCnpj: 0, totalNome: 0, porMunicipio: [], porUF: [], porAno: [], amostras: [], instavel: true, erro: 'Falha: ' + (e as Error).message })
      })
      .finally(() => !cancel && setLoading(false))
    return () => {
      cancel = true
    }
  }, [key, cnpj, nome])

  if (loading) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-6 text-slate-500 shadow-sm">
        <Loader2 size={20} className="animate-spin text-brand-600" />
        <div className="text-sm">Buscando menções nos diários oficiais…</div>
      </div>
    )
  }
  if (!dados) return null

  const kv = (a: { nome: string; n: number }[]): { key: string; value: number }[] => a.map((x) => ({ key: x.nome, value: x.n }))
  const semNada = dados.totalCnpj === 0 && dados.totalNome === 0 && dados.amostras.length === 0

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[12.5px] text-slate-500">
        Menções em <b>diários oficiais municipais</b> (fonte: Querido Diário). É contagem de aparições em texto — não traz
        valores/objetos de contrato estruturados. Termos buscados: {dados.termoCnpj ? <b>{dados.termoCnpj}</b> : null}
        {dados.termoCnpj && dados.termoNome ? ' e ' : null}
        {dados.termoNome ? <b>{dados.termoNome}</b> : null}.
      </div>

      {dados.instavel && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-700">
          <AlertTriangle size={15} /> {dados.erro || 'O Querido Diário oscilou — os números podem estar incompletos.'}
        </div>
      )}

      {!dados.instavel && semNada ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[13px] text-slate-500">
          Nenhuma menção encontrada nos diários oficiais indexados para {dados.termoCnpj || dados.termoNome}.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi icon={<Newspaper size={14} />} label="Publicações (CNPJ)" value={String(dados.totalCnpj)} sub={dados.termoCnpj || '—'} />
            <Kpi icon={<Newspaper size={14} />} label="Publicações (nome)" value={String(dados.totalNome)} sub={dados.termoNome ? 'por nome' : '—'} />
            <Kpi icon={<MapPin size={14} />} label="Municípios" value={String(dados.porMunicipio.length)} />
            <Kpi icon={<MapPin size={14} />} label="Estados" value={String(dados.porUF.length)} />
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Card title="Onde aparece (municípios)">
              {dados.porMunicipio.length ? (
                <BarH data={kv(dados.porMunicipio)} color="#0891b2" height={Math.max(200, dados.porMunicipio.length * 24)} />
              ) : (
                <p className="text-xs text-slate-400">Sem amostra de municípios.</p>
              )}
            </Card>
            <Card title="Ao longo do tempo (por ano)">
              {dados.porAno.length ? <BarV data={kv(dados.porAno)} color="#0891b2" /> : <p className="text-xs text-slate-400">Sem datas na amostra.</p>}
            </Card>
          </div>

          {dados.amostras.length > 0 && (
            <Card title="Trechos encontrados">
              <ul className="space-y-3">
                {dados.amostras.map((a, i) => (
                  <li key={i} className="border-b border-slate-100 pb-3 last:border-0 last:pb-0">
                    <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold text-slate-500">
                      <span>{a.municipio}{a.uf ? '/' + a.uf : ''}</span>
                      <span className="text-slate-300">·</span>
                      <span className="tabular-nums">{a.data ? a.data.split('-').reverse().join('/') : '—'}</span>
                      {a.url && (
                        <a href={a.url} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-brand-700 hover:underline">
                          abrir diário <ExternalLink size={12} />
                        </a>
                      )}
                    </div>
                    <p className="text-[13px] leading-relaxed text-slate-600">…{a.trecho}…</p>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-[11.5px] text-slate-400">
                A contagem total ({dados.totalCnpj + dados.totalNome} publicações) pode ser maior que os trechos exibidos —
                mostramos uma amostra recente.
              </p>
            </Card>
          )}
        </>
      )}
    </div>
  )
}

export default DiarioView
