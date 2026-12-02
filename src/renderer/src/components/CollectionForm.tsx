import React, { useMemo, useState } from 'react'
import { Search, Filter, Boxes, SlidersHorizontal, FileSpreadsheet, Sparkles } from 'lucide-react'
import type { CollectionOptions, SearchMode, IaTemplate } from '@shared/types'
import SearchableSelect, { type Item } from './SearchableSelect'
import forosData from '../data/foros.json'
import assuntosData from '../data/assuntos.json'
import classesData from '../data/classes.json'

interface Props {
  options: CollectionOptions
  setOptions: React.Dispatch<React.SetStateAction<CollectionOptions>>
  disabled?: boolean
}

const MODES: [SearchMode, string][] = [
  ['NMPARTE', 'Nome da parte'],
  ['DOCPARTE', 'CPF / CNPJ'],
  ['NMADVOGADO', 'Nome do advogado'],
  ['NUMOAB', 'OAB'],
  ['NUMPROC', 'Número do processo'],
  ['CJPG_LIVRE', 'Busca textual (CJPG)'],
  ['LISTA', 'Lista de processos']
]

const IA_TEMPLATES: [IaTemplate, string][] = [
  ['passivo', 'Análise de passivo / risco'],
  ['exito', 'Taxa de êxito por assunto/vara'],
  ['tempo', 'Tempo de tramitação'],
  ['custom', 'Prompt personalizado']
]

const Section: React.FC<{ icon: React.ReactNode; title: string; children: React.ReactNode }> = ({
  icon,
  title,
  children
}) => (
  <div className="px-4 py-3 border-b border-slate-100">
    <div className="flex items-center gap-2 mb-2.5 text-slate-700">
      {icon}
      <h3 className="text-[11px] font-black uppercase tracking-wider">{title}</h3>
    </div>
    <div className="space-y-2.5">{children}</div>
  </div>
)

const Label: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">{children}</label>
)

const inputCls =
  'w-full p-2 bg-white border border-slate-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-brand-500'

const Check: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }> = ({
  checked,
  onChange,
  label,
  hint
}) => (
  <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer select-none">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="w-4 h-4 accent-brand-600" />
    <span>{label}</span>
    {hint && <span className="text-[10px] text-slate-400">{hint}</span>}
  </label>
)

const CollectionForm: React.FC<Props> = ({ options, setOptions, disabled }) => {
  const o = options
  const set = (patch: Partial<CollectionOptions>): void => setOptions((p) => ({ ...p, ...patch }))

  const foros = forosData as { codigo: string; comarca: string; nome: string }[]
  // Comarca selecionada é derivada do foro atual (o.foro guarda o cdForo que vai na URL).
  const comarcaAtual = useMemo(
    () => foros.find((f) => f.codigo === o.foro)?.comarca ?? '',
    [o.foro]
  )
  const [comarcaSel, setComarcaSel] = useState<string>(comarcaAtual)
  const comarca = comarcaSel || comarcaAtual

  const comarcaItems: Item[] = useMemo(() => {
    const nomes = Array.from(new Set(foros.map((f) => f.comarca))).filter(Boolean)
    nomes.sort((a, b) => a.localeCompare(b, 'pt'))
    return [{ value: '', label: 'Todas as comarcas' }, ...nomes.map((c) => ({ value: c, label: c }))]
  }, [])

  const foroItems: Item[] = useMemo(() => {
    if (!comarca) return []
    return foros
      .filter((f) => f.comarca === comarca)
      .map((f) => ({ value: f.codigo, label: `${f.nome} (${f.codigo})` }))
  }, [comarca])

  const onComarcaChange = (c: string): void => {
    setComarcaSel(c)
    if (!c) {
      set({ foro: '-1' }) // todas as comarcas
    } else {
      const list = foros.filter((f) => f.comarca === c)
      set({ foro: list[0]?.codigo ?? '-1' }) // pré-seleciona o 1º foro da comarca
    }
  }
  const assuntoItems: Item[] = useMemo(
    () =>
      (assuntosData as { codigo: string; nome: string; area: string }[]).map((a) => ({
        value: a.codigo,
        label: `${a.nome} — ${a.area} (${a.codigo})`
      })),
    []
  )
  const classeItems: Item[] = useMemo(
    () =>
      (classesData as { codigo: string; nome: string; area: string }[]).map((c) => ({
        value: c.codigo,
        label: `${c.nome} — ${c.area} (${c.codigo})`
      })),
    []
  )

  return (
    <fieldset disabled={disabled} className="disabled:opacity-60">
      {/* Modo de busca */}
      <Section icon={<Search size={15} />} title="Busca">
        <div>
          <Label>Modo</Label>
          <select className={inputCls} value={o.mode} onChange={(e) => set({ mode: e.target.value as SearchMode })}>
            {MODES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>

        {o.mode === 'LISTA' ? (
          <div>
            <Label>Processos (um por linha)</Label>
            <textarea
              className={`${inputCls} h-28 font-mono text-xs`}
              placeholder="0000000-00.0000.8.26.0000"
              value={o.listaProcessos}
              onChange={(e) => set({ listaProcessos: e.target.value })}
            />
          </div>
        ) : o.mode === 'CJPG_LIVRE' ? null : (
          <div>
            <Label>Termo</Label>
            <input
              className={inputCls}
              placeholder="Digite o alvo da busca..."
              value={o.query}
              onChange={(e) => set({ query: e.target.value })}
            />
          </div>
        )}

        {o.mode !== 'LISTA' && (
          <div>
            <Label>Comarca</Label>
            <SearchableSelect
              items={comarcaItems}
              value={comarca}
              onChange={onComarcaChange}
              placeholder="Todas as comarcas — digite para buscar"
            />
            {comarca && (
              <div className="mt-2">
                <Label>Foro</Label>
                <SearchableSelect
                  items={foroItems}
                  value={o.foro}
                  onChange={(v) => set({ foro: v || (foroItems[0]?.value ?? '-1') })}
                  placeholder="Foro da comarca"
                />
              </div>
            )}
          </div>
        )}
      </Section>

      {/* Filtros CJPG */}
      {(o.mode === 'CJPG_LIVRE' || o.sistemas.cjpg) && (
        <Section icon={<Filter size={15} />} title={o.mode === 'CJPG_LIVRE' ? 'Filtros CJPG (busca)' : 'Filtros CJPG (sentenças)'}>
          <div>
            <Label>Pesquisa livre (texto da decisão)</Label>
            <input
              className={inputCls}
              placeholder="ex.: alienação fiduciária"
              value={o.cjpg.pesquisaLivre}
              onChange={(e) => set({ cjpg: { ...o.cjpg, pesquisaLivre: e.target.value } })}
            />
          </div>
          <Check
            checked={o.cjpg.aspas}
            onChange={(v) => set({ cjpg: { ...o.cjpg, aspas: v } })}
            label="Busca exata (entre aspas)"
          />
          <div>
            <Label>Assunto</Label>
            <SearchableSelect
              items={assuntoItems}
              value={o.cjpg.assunto}
              onChange={(v) => set({ cjpg: { ...o.cjpg, assunto: v } })}
              placeholder="Buscar assunto por nome..."
            />
          </div>
          <div>
            <Label>Classe</Label>
            <SearchableSelect
              items={classeItems}
              value={o.cjpg.classe}
              onChange={(v) => set({ cjpg: { ...o.cjpg, classe: v } })}
              placeholder="Buscar classe por nome..."
            />
          </div>
          <div>
            <Label>Magistrado</Label>
            <input
              className={inputCls}
              value={o.cjpg.magistrado}
              onChange={(e) => set({ cjpg: { ...o.cjpg, magistrado: e.target.value } })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Data início</Label>
              <input
                className={inputCls}
                placeholder="dd/mm/aaaa"
                value={o.cjpg.dataInicio}
                onChange={(e) => set({ cjpg: { ...o.cjpg, dataInicio: e.target.value } })}
              />
            </div>
            <div>
              <Label>Data fim</Label>
              <input
                className={inputCls}
                placeholder="dd/mm/aaaa"
                value={o.cjpg.dataFim}
                onChange={(e) => set({ cjpg: { ...o.cjpg, dataFim: e.target.value } })}
              />
            </div>
          </div>
          <Check
            checked={o.cjpg.snapshot}
            onChange={(v) => set({ cjpg: { ...o.cjpg, snapshot: v } })}
            label="Snapshot (busca estável)"
            hint="congela a data final p/ coletas grandes"
          />
        </Section>
      )}

      {/* Sistemas */}
      <Section icon={<Boxes size={15} />} title="Sistemas a coletar">
        <Check checked={o.sistemas.cpopg} onChange={(v) => set({ sistemas: { ...o.sistemas, cpopg: v } })} label="CPOPG — capa 1º grau (HTTP)" />
        <Check checked={o.sistemas.cjpg} onChange={(v) => set({ sistemas: { ...o.sistemas, cjpg: v } })} label="CJPG — sentenças / julgados" />
        <Check checked={o.sistemas.cposg} onChange={(v) => set({ sistemas: { ...o.sistemas, cposg: v } })} label="CPOSG — 2º grau" />
        <Check checked={o.sistemas.cposgcr} onChange={(v) => set({ sistemas: { ...o.sistemas, cposgcr: v } })} label="CPOSGCR — colégio recursal" />
      </Section>

      {/* Limites */}
      <Section icon={<SlidersHorizontal size={15} />} title="Limites e velocidade">
        <div className="grid grid-cols-3 gap-2">
          <div>
            <Label>Máx. (0 = tudo)</Label>
            <input
              type="number"
              min={0}
              className={inputCls}
              title="Máximo de processos a coletar. 0 = sem limite (puxa tudo o que a busca retornar)."
              value={o.limites.maxResultados}
              onChange={(e) => set({ limites: { ...o.limites, maxResultados: Number(e.target.value) } })}
            />
          </div>
          <div>
            <Label>Linha inicial</Label>
            <input
              type="number"
              className={inputCls}
              value={o.limites.linhaInicial}
              onChange={(e) => set({ limites: { ...o.limites, linhaInicial: Number(e.target.value) } })}
            />
          </div>
          <div>
            <Label>Linha final</Label>
            <input
              type="number"
              className={inputCls}
              placeholder="fim"
              value={o.limites.linhaFinal ?? ''}
              onChange={(e) =>
                set({ limites: { ...o.limites, linhaFinal: e.target.value ? Number(e.target.value) : null } })
              }
            />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div>
            <Label>Delay mín (ms)</Label>
            <input
              type="number"
              className={inputCls}
              value={o.limites.delayMin}
              onChange={(e) => set({ limites: { ...o.limites, delayMin: Number(e.target.value) } })}
            />
          </div>
          <div>
            <Label>Delay máx (ms)</Label>
            <input
              type="number"
              className={inputCls}
              value={o.limites.delayMax}
              onChange={(e) => set({ limites: { ...o.limites, delayMax: Number(e.target.value) } })}
            />
          </div>
          <div>
            <Label>Retries</Label>
            <input
              type="number"
              className={inputCls}
              value={o.limites.retries}
              onChange={(e) => set({ limites: { ...o.limites, retries: Number(e.target.value) } })}
            />
          </div>
        </div>
      </Section>

      {/* Saída */}
      <Section icon={<FileSpreadsheet size={15} />} title="Saída (planilhas)">
        <Check
          checked={o.saida.planilhasPorSistema}
          onChange={(v) => set({ saida: { ...o.saida, planilhasPorSistema: v } })}
          label="Planilha por sistema (cpopg, cposg, ...)"
        />
        <Check
          checked={o.saida.planilhaPrincipal}
          onChange={(v) => set({ saida: { ...o.saida, planilhaPrincipal: v } })}
          label="Planilha principal (multi-aba)"
        />
        <Check
          checked={o.saida.prospeccao}
          onChange={(v) => set({ saida: { ...o.saida, prospeccao: v } })}
          label="Planilha de prospecção (1 linha/parte)"
        />
      </Section>

      {/* IA */}
      <Section icon={<Sparkles size={15} />} title="Análise por IA (opcional)">
        <Check
          checked={o.ia.ativa}
          onChange={(v) => set({ ia: { ...o.ia, ativa: v } })}
          label="Ativar análise estratégica por IA (Gemini)"
        />
        {o.ia.ativa && (
          <>
            <div>
              <Label>API key (Gemini)</Label>
              <input
                type="password"
                className={inputCls}
                placeholder="AIza..."
                value={o.ia.apiKey}
                onChange={(e) => set({ ia: { ...o.ia, apiKey: e.target.value } })}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label>Modelo</Label>
                <select
                  className={inputCls}
                  value={o.ia.modelo}
                  onChange={(e) => set({ ia: { ...o.ia, modelo: e.target.value } })}
                >
                  <option value="gemini-2.0-flash">gemini-2.0-flash</option>
                  <option value="gemini-2.5-flash">gemini-2.5-flash</option>
                  <option value="gemini-2.5-pro">gemini-2.5-pro</option>
                </select>
              </div>
              <div>
                <Label>Modelo de análise</Label>
                <select
                  className={inputCls}
                  value={o.ia.template}
                  onChange={(e) => set({ ia: { ...o.ia, template: e.target.value as IaTemplate } })}
                >
                  {IA_TEMPLATES.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {o.ia.template === 'custom' && (
              <div>
                <Label>Prompt da análise</Label>
                <textarea
                  className={`${inputCls} h-24 text-xs`}
                  placeholder="Descreva a análise que você quer que a IA faça..."
                  value={o.ia.promptCustom}
                  onChange={(e) => set({ ia: { ...o.ia, promptCustom: e.target.value } })}
                />
              </div>
            )}
          </>
        )}
      </Section>
    </fieldset>
  )
}

export default CollectionForm
