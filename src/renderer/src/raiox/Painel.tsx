import React, { useMemo } from 'react'
import { Building2, AlertTriangle, ShieldCheck, DollarSign, Users, XCircle } from 'lucide-react'
import type { ResultadoReu, Sinal } from '@shared/raiox'
import { fmtBRL } from '@shared/raiox'
import { Donut, BarH, BarV } from '../report/charts'

// Painel de gráficos do lote analisado — a leitura visual (não texto) que o app usa em toda parte.
// Reaproveita os mesmos componentes recharts do relatório (report/charts.tsx) p/ visual idêntico.

const CORV: Record<string, string> = {
  Desconsideração: '#dc2626',
  Atenção: '#d97706',
  Cautela: '#f59e0b',
  Executar: '#059669'
}
const CORS: Record<string, string> = {
  ATIVA: '#059669',
  BAIXADA: '#dc2626',
  INAPTA: '#d97706',
  SUSPENSA: '#f59e0b',
  NULA: '#6b7280'
}

function categoria(s: Sinal): string {
  const t = s.titulo.toLowerCase()
  if (t.includes('depois do ajuizamento')) return 'Baixa posterior ao ajuizamento'
  if (t.startsWith('empresa ') && /baixada|inapta|suspensa|nula/.test(t)) return 'Empresa inativa (baixa anterior)'
  if (t.includes('capital social menor')) return 'Capital menor que a execução'
  if (t.includes('capital social irris')) return 'Capital irrisório'
  if (t.includes('constituída após')) return 'Empresa criada após ajuizamento'
  if (t.includes('após o ajuizamento')) return 'Sócio entrou após ajuizamento'
  if (t.includes('sem quadro societ')) return 'Sem quadro societário'
  if (t.includes('sem sinal de esvaziamento')) return 'Sem sinais (favorável)'
  return s.titulo
}

const Kpi: React.FC<{ icon: React.ReactNode; label: string; value: string; sub?: string; cor?: string }> = ({
  icon,
  label,
  value,
  sub,
  cor
}) => (
  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="mb-1.5 flex items-center gap-2 text-slate-400">
      {icon}
      <span className="text-[10px] font-black uppercase tracking-wider">{label}</span>
    </div>
    <div className="text-2xl font-bold leading-none" style={{ color: cor || '#1e293b' }}>
      {value}
    </div>
    {sub && <div className="mt-1 text-[11px] text-slate-400">{sub}</div>}
  </div>
)

const Card: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <h4 className="mb-3 text-[11px] font-black uppercase tracking-wider text-slate-500">{title}</h4>
    <div className="overflow-x-auto">{children}</div>
  </div>
)

export const Painel: React.FC<{ resultados: ResultadoReu[] }> = ({ resultados }) => {
  const ag = useMemo(() => {
    const ok = resultados.filter((r) => r.analise)
    const criticos = ok.filter((r) => r.analise!.baixaPosterior).length
    const ativas = ok.filter((r) => r.analise!.ativa).length
    const erros = resultados.length - ok.length
    const valorTotal = resultados.reduce((s, r) => s + (r.entrada.valor || 0), 0)

    const cont = (fn: (r: ResultadoReu) => string | undefined): { key: string; value: number }[] => {
      const m = new Map<string, number>()
      for (const r of ok) {
        const k = fn(r)
        if (!k) continue
        m.set(k, (m.get(k) ?? 0) + 1)
      }
      return [...m.entries()].map(([key, value]) => ({ key, value })).sort((a, b) => b.value - a.value)
    }

    const vered = cont((r) => r.analise!.veredito)
    const situ = cont((r) => r.analise!.situacao)
    const sinaisMap = new Map<string, number>()
    for (const r of ok) for (const s of r.analise!.sinais) sinaisMap.set(categoria(s), (sinaisMap.get(categoria(s)) ?? 0) + 1)
    const sinais = [...sinaisMap.entries()].map(([key, value]) => ({ key, value })).sort((a, b) => b.value - a.value)
    const porUF = cont((r) => r.api?.uf || undefined)

    // faixas do gap (dias entre ajuizamento e baixa) dos casos críticos
    const faixas = [
      { key: 'até 6 meses', lim: 182 },
      { key: '6 m – 1 ano', lim: 365 },
      { key: '1 – 2 anos', lim: 730 },
      { key: '+ de 2 anos', lim: Infinity }
    ]
    const gapCont = faixas.map((f) => ({ key: f.key, value: 0 }))
    for (const r of ok) {
      const g = r.analise!.gapDias
      if (g == null) continue
      for (let i = 0; i < faixas.length; i++) if (g <= faixas[i].lim) { gapCont[i].value++; break }
    }
    const temGap = gapCont.some((g) => g.value > 0)

    return { total: resultados.length, comAnalise: ok.length, criticos, ativas, erros, valorTotal, vered, situ, sinais, porUF, gapCont, temGap }
  }, [resultados])

  if (!resultados.length) {
    return (
      <div className="max-w-[60ch] py-12 text-slate-500">
        <strong className="mb-1.5 block text-[17px] text-slate-800">Nenhum executado analisado ainda.</strong>
        Cole a lista de CNPJs na barra à esquerda e clique em Analisar. O painel monta os gráficos do lote — e a Fila
        traz réu por réu, ordenado por gravidade.
      </div>
    )
  }

  const pct = (n: number): string => (ag.comAnalise ? Math.round((n / ag.comAnalise) * 100) + '%' : '—')

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi icon={<Building2 size={14} />} label="Executados" value={String(ag.total)} sub={`${ag.comAnalise} consultados`} />
        <Kpi icon={<AlertTriangle size={14} />} label="Baixa posterior" value={String(ag.criticos)} sub={`${pct(ag.criticos)} — desconsideração`} cor="#dc2626" />
        <Kpi icon={<ShieldCheck size={14} />} label="Ativas" value={String(ag.ativas)} sub={pct(ag.ativas)} cor="#059669" />
        <Kpi icon={<DollarSign size={14} />} label="Valor em execução" value={fmtBRL(ag.valorTotal)} />
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Card title="Veredito da triagem">
          <Donut data={ag.vered.map((v) => ({ name: v.key, value: v.value }))} colors={CORV} />
        </Card>
        <Card title="Situação cadastral">
          <Donut data={ag.situ.map((v) => ({ name: v.key, value: v.value }))} colors={CORS} />
        </Card>
        <Card title="Sinais encontrados no lote">
          <BarH data={ag.sinais} color="#dc2626" />
        </Card>
        {ag.temGap ? (
          <Card title="Tempo entre ajuizamento e baixa (casos críticos)">
            <BarV data={ag.gapCont} color="#d97706" />
          </Card>
        ) : (
          <Card title="Concentração por estado (UF)">
            <BarH data={ag.porUF} color="#1f5ae0" />
          </Card>
        )}
      </div>

      {ag.temGap && ag.porUF.length > 0 && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Card title="Concentração por estado (UF)">
            <BarH data={ag.porUF} color="#1f5ae0" />
          </Card>
          {ag.erros > 0 && (
            <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <XCircle size={18} className="text-slate-400" />
              <span className="text-sm text-slate-500">
                {ag.erros} {ag.erros > 1 ? 'CNPJs não puderam ser consultados' : 'CNPJ não pôde ser consultado'} — veja o
                motivo na Fila.
              </span>
            </div>
          )}
        </div>
      )}

      <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[12.5px] text-slate-500">
        <Users size={15} className="mt-0.5 shrink-0" />
        <span>
          Cruzamentos por sócio e por endereço (quais outras empresas cada sócio integra, quantas dividem o mesmo
          endereço) entram numa fase seguinte — dependem de uma base reversa da Receita, ainda a definir.
        </span>
      </div>
    </div>
  )
}

export default Painel
