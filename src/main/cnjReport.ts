// Renderizador do relatório CNJ (DJEN + DataJud) — mesmos PADRÕES ESTÉTICOS do módulo de
// scraping (temas neutro / MR / Elysium do report_full.py): fonte Segoe UI, capa com logo +
// gradiente, cards, KPIs, barras coloridas, tabelas. Exporta PDF (tema escolhido) + Excel.
import { BrowserWindow } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'
import * as XLSX from 'xlsx'
import {
  coletarEntidade,
  type RelatorioEntidade,
  type RelatorioMercado,
  type TribMetric,
  type Tempo,
  type Funil,
  type TribunalBloco,
  type CapituloRelatorio,
  type CnjProgress
} from './scrapers/cnj'
import { BR_MAP } from './brazilGeo'

const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)
const nf = (n: number): string => new Intl.NumberFormat('pt-BR').format(n)
const nfShort = (n: number): string => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace('.', ',') + 'k' : String(n))
function humano(d: number): string {
  if (d < 45) return `${d} dia${d === 1 ? '' : 's'}`
  const meses = Math.round(d / 30.4)
  if (meses < 24) return `${meses} ${meses === 1 ? 'mês' : 'meses'}`
  const anos = Math.floor(d / 365), rm = Math.round((d - anos * 365) / 30.4)
  return rm >= 1 ? `${anos} ano${anos > 1 ? 's' : ''} e ${rm} ${rm === 1 ? 'mês' : 'meses'}` : `${anos} ano${anos > 1 ? 's' : ''}`
}
function hexLerp(a: string, b: string, t: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16))
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16))
  return `#${pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, '0')).join('')}`
}

// ---------------- TEMAS (iguais ao report_full.py) ----------------
interface Theme {
  id: string; brand: string; logo: string; logoh: number
  pageBg: string; coverGrad: string; cardBg: string; cardBorder: string
  ink: string; body: string; muted: string; acc: string; acc2: string; numInk: string; track: string
  topbar: string; footBg: string; footText: string; coverInk: string; coverSub: string; footInk: string
}
const TRANSP = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
function makeThemes(logoMr: string, logoEly: string): Record<string, Theme> {
  return {
    neutro: {
      id: 'neutro', brand: 'Coletor TJSP', logo: TRANSP, logoh: 1,
      pageBg: '#ffffff', coverGrad: 'linear-gradient(135deg,#0f2a6b 0%,#1847b4 55%,#1f5ae0 100%)',
      cardBg: '#ffffff', cardBorder: '#e6e9ef', ink: '#1f2937', body: '#374151', muted: '#94a3b8',
      acc: '#1f5ae0', acc2: '#2f6df6', numInk: '#ffffff', track: '#eef1f5',
      topbar: 'linear-gradient(90deg,#0f2a6b,#1f5ae0,#2f6df6)', footBg: '#0f172a', footText: '#cbd5e1',
      coverInk: '#ffffff', coverSub: '#c7d6f5', footInk: '#ffffff'
    },
    mr: {
      id: 'mr', brand: 'Coletor TJSP', logo: logoMr || TRANSP, logoh: logoMr ? 96 : 1,
      pageBg: '#0e0e0e', coverGrad: 'linear-gradient(140deg,#000000 0%,#1d1d1d 45%,#000000 100%)',
      cardBg: '#1a1a1a', cardBorder: '#322d20', ink: '#f5f1e6', body: '#d8d2c2', muted: '#9b8f6c',
      acc: '#cda434', acc2: '#8a6d1a', numInk: '#0e0e0e', track: '#2a2a2a',
      topbar: 'linear-gradient(90deg,#000,#cda434,#e8cf7a)', footBg: '#000', footText: '#cfc9ba',
      coverInk: '#f5f1e6', coverSub: '#cda434', footInk: '#f5f1e6'
    },
    elysium: {
      id: 'elysium', brand: 'Coletor TJSP', logo: logoEly || TRANSP, logoh: logoEly ? 52 : 1,
      pageBg: '#353922', coverGrad: '#353922', cardBg: '#2b2f1b', cardBorder: '#4a5230',
      ink: '#f3f6e9', body: '#dde3cd', muted: '#aeba8e', acc: '#98D82C', acc2: '#6f8f2a', numInk: '#23270f', track: '#20240f',
      topbar: 'linear-gradient(90deg,#23270f,#6f8f2a,#98D82C)', footBg: '#262a17', footText: '#d2dab9',
      coverInk: '#f3f6e9', coverSub: '#98D82C', footInk: '#f3f6e9'
    }
  }
}

// ---------------- mapa do Brasil (contorno real) ----------------
function centroidOf(d: string): [number, number] {
  const nums = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)
  let sx = 0, sy = 0, n = 0
  for (let i = 0; i + 1 < nums.length; i += 2) { sx += nums[i]; sy += nums[i + 1]; n++ }
  return n ? [sx / n, sy / n] : [0, 0]
}
const CENTROIDES: Record<string, [number, number]> = Object.fromEntries(Object.entries(BR_MAP.ufs).map(([uf, d]) => [uf, centroidOf(d)]))
const UF_MINI = new Set(['DF', 'SE', 'AL', 'RJ', 'ES', 'RN', 'PB', 'PE'])

// ---------------- CSS a partir do tema ----------------
function cssFor(t: Theme): string {
  return `@page{size:A4;margin:0}
*{margin:0;padding:0;box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;font-family:'Segoe UI',Arial,sans-serif}
html,body{background:${t.pageBg};color:${t.ink}}
/* Cada folha é um A4 fixo (210×297) com fundo full-bleed. O respiro vem do .phead/.body/.foot,
   como no módulo de scraping — nunca padding direto na folha. */
.page,.sheet{width:210mm;height:297mm;background:${t.pageBg};page-break-after:always;break-after:page;position:relative;overflow:hidden}
.page:last-child,.sheet:last-child{page-break-after:auto;break-after:auto}
.topbar{height:6px;background:${t.topbar}}
.phead{display:flex;justify-content:space-between;gap:16px;font-size:8.5px;letter-spacing:1.4px;text-transform:uppercase;color:${t.muted};font-weight:700;padding:20px 40px 0}
.body{padding:16px 40px 0}
.foot{position:absolute;bottom:0;left:0;right:0;text-align:center;font-size:8px;color:${t.muted};padding:9px 40px;border-top:1px solid ${t.cardBorder}}
/* página divisória de capítulo: SÓ o título do capítulo, centralizado na folha */
.dividersheet{display:flex;flex-direction:column}
.dividerwrap{flex:1;display:flex;align-items:center;justify-content:center;padding:0 22mm}
.divider{background:${t.coverGrad};border-radius:18px;padding:54px 46px;width:100%;text-align:center}
.divider .cnum{font-size:12px;font-weight:800;letter-spacing:2.5px;text-transform:uppercase;color:${t.coverSub}}
.divider h1{font-size:36px;font-weight:900;line-height:1.1;color:${t.coverInk};margin-top:10px}
.divider .csubt{font-size:14px;margin-top:14px;color:${t.coverSub}}
.cover-h{background:${t.coverGrad};padding:60px 48px 46px}
.cover-body{padding:38px 48px}
.cover-logo{height:${t.logoh}px;margin-bottom:20px;display:block}
.cover-h h1{font-size:38px;font-weight:800;line-height:1.08;color:${t.coverInk}}
.csubt{font-size:15px;margin-top:11px;color:${t.coverSub}}
.conf{position:absolute;bottom:0;left:0;right:0;background:${t.footBg};color:${t.footText};font-size:9.5px;line-height:1.5;padding:16px 48px;border-top:2px solid ${t.acc}}
.ficha{background:${t.cardBg};border:1px solid ${t.cardBorder};border-radius:16px;padding:24px 26px;max-width:560px}
.ficha h3{font-size:10px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase;color:${t.acc};margin-bottom:11px}
.frow{display:flex;justify-content:space-between;gap:16px;padding:6px 0;border-bottom:1px solid ${t.cardBorder}}
.frow:last-child{border:0}.fk{font-size:11px;color:${t.muted}}.fv{font-size:12.5px;font-weight:700;color:${t.ink}}
.block{margin-top:22px;break-inside:avoid}
.ptitle{display:flex;align-items:center;gap:11px;margin:16px 0 11px}
/* nas páginas de seção o título é filho direto da folha → alinhar com o corpo (respiro de 40px) */
.sheet>.ptitle{padding:0 40px}
.pnum{width:31px;height:31px;border-radius:9px;background:${t.acc};color:${t.numInk};display:flex;align-items:center;justify-content:center;font-weight:900;font-size:13px;flex-shrink:0}
.ptitle h2{font-size:16px;font-weight:900;text-transform:uppercase;letter-spacing:.4px;color:${t.ink}}
.psub{font-size:10px;color:${t.muted};margin-top:1px}
.card{background:${t.cardBg};border:1px solid ${t.cardBorder};border-radius:12px;padding:12px 14px;margin-bottom:10px;break-inside:avoid}
.card h3{font-size:9.5px;font-weight:800;text-transform:uppercase;letter-spacing:.6px;color:${t.ink};margin-bottom:9px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.kgrid{display:grid;grid-template-columns:repeat(4,1fr);gap:9px;margin-bottom:12px}
.kpi{background:${t.cardBg};border:1px solid ${t.cardBorder};border-radius:11px;padding:10px 10px 10px 14px;position:relative;overflow:hidden}
.kbar{position:absolute;left:0;top:0;bottom:0;width:4px}
.klab{font-size:8px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;color:${t.muted}}
.kval{font-size:19px;font-weight:900;color:${t.ink};margin-top:2px}.ksub{font-size:8px;color:${t.muted}}
/* rótulo pode quebrar em até 2 linhas (nomes de classe/assunto/advogado/parte são longos) */
.barrow{display:grid;grid-template-columns:168px 1fr 46px;align-items:center;gap:8px;margin-bottom:6px;min-height:16px}
.barlbl{font-size:9px;line-height:1.16;color:${t.body};display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}
.bartrack{height:13px;border-radius:5px;overflow:hidden;background:${t.track}}
.barfill{height:13px;border-radius:5px;background:${t.acc}}
.barval{font-size:10px;font-weight:700;color:${t.ink};text-align:right}
.tphead{font-size:12px;color:${t.body};margin-bottom:8px}.tphead b{color:${t.acc};font-size:14px}
.tpfoot{font-size:9.5px;color:${t.muted};margin-top:6px}
.mtab{width:100%;border-collapse:collapse;font-size:10.5px}
.mtab th{text-align:center;font-size:8px;font-weight:800;letter-spacing:.4px;text-transform:uppercase;color:${t.muted};padding:5px 4px;border-bottom:1px solid ${t.cardBorder}}
.mtab td{text-align:center;padding:5px 4px;border-bottom:1px solid ${t.cardBorder};color:${t.ink};font-weight:700}
.mtab td.tl,.mtab th.tl{text-align:left;color:${t.body};font-weight:600}
.mtab tbody tr:last-child td{border-bottom:0}
.caveat{border-left:3px solid ${t.acc2};background:${t.cardBg};padding:9px 12px;border-radius:0 8px 8px 0;margin:8px 0;font-size:10.5px;color:${t.body}}
.caveat b{color:${t.ink}}
.empty{font-size:10.5px;color:${t.muted};padding:10px;text-align:center}
.mapcap{font-size:11px;color:${t.body};margin-bottom:8px}
.note{font-size:10px;color:${t.body};margin-top:6px}
.nopewrap{background:${t.cardBg};border:1px solid ${t.cardBorder};border-top:3px solid ${t.acc};border-radius:10px;padding:13px 15px;break-inside:avoid}
.nopewrap h3{color:${t.acc};font-size:14px;margin-bottom:8px}
.nopegrid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.nopegrid>div{font-size:10px;color:${t.body}}.nopegrid b{color:${t.ink}}`
}

// ---------------- componentes ----------------
function kpis(t: Theme, items: { k: string; v: string; s?: string }[]): string {
  return `<div class="kgrid">${items.map((it, i) => `<div class="kpi"><div class="kbar" style="background:${i % 2 ? t.acc2 : t.acc}"></div><div class="klab">${esc(it.k)}</div><div class="kval">${esc(it.v)}</div>${it.s ? `<div class="ksub">${esc(it.s)}</div>` : ''}</div>`).join('')}</div>`
}
function blockHead(t: Theme, num: string, titulo: string, sub?: string): string {
  return `<div class="ptitle"><div class="pnum">${esc(num)}</div><div><h2>${esc(titulo)}</h2>${sub ? `<div class="psub">${esc(sub)}</div>` : ''}</div></div>`
}
function barChart(t: Theme, dados: { nome: string; n: number }[], fmt: (n: number) => string = nf, color?: string): string {
  if (!dados.length) return `<div class="empty">sem dados</div>`
  const max = Math.max(...dados.map((d) => d.n), 1)
  const col = color || t.acc
  return dados.map((d) => `<div class="barrow"><div class="barlbl">${esc(d.nome)}</div><div class="bartrack"><div class="barfill" style="width:${Math.max(2, (d.n / max) * 100).toFixed(1)}%;background:${col}"></div></div><div class="barval">${esc(fmt(d.n))}</div></div>`).join('')
}
function tabelaRank(t: Theme, titulo: string, rows: { nome: string; valor: string; base: number; baseUnit?: string }[], vlabel: string): string {
  const body = rows.length
    ? `<table class="mtab"><thead><tr><th class="tl">#</th><th class="tl">&nbsp;</th><th>${esc(vlabel)}</th><th>base</th></tr></thead><tbody>${rows.slice(0, 12).map((r, i) => `<tr><td class="tl" style="color:${t.muted}">${i + 1}</td><td class="tl">${esc(r.nome)}</td><td style="color:${t.acc}">${esc(r.valor)}</td><td style="color:${t.muted};font-weight:600">${nf(r.base)}${r.baseUnit ? ' ' + r.baseUnit : ''}</td></tr>`).join('')}</tbody></table>`
    : `<div class="empty">amostra insuficiente neste recorte</div>`
  return `<div class="card"><h3>${esc(titulo)}</h3>${body}</div>`
}
function chartTempo(t: Theme, tp: Tempo): string {
  if (!tp.p || !tp.p.n) return `<div class="empty">ainda sem casos suficientes com esse marco para medir</div>`
  const total = tp.hist.reduce((a, b) => a + b.n, 0) || 1
  const maxN = Math.max(...tp.hist.map((h) => h.n), 1)
  const bars = tp.hist.map((h) => `<div class="barrow"><div class="barlbl">${esc(h.faixa)}</div><div class="bartrack"><div class="barfill" style="width:${Math.max(2, (h.n / maxN) * 100).toFixed(1)}%"></div></div><div class="barval">${nf(h.n)} · ${Math.round((h.n / total) * 100)}%</div></div>`).join('')
  return `<div class="tphead">Metade dos casos se resolve em <b>até ${humano(tp.p.mediana)}</b>.</div>${bars}<div class="tpfoot">Com base em ${nf(tp.p.n)} casos que já chegaram a esse ponto. Os mais rápidos: até ${humano(tp.p.p25)}. Os mais demorados: passam de ${humano(tp.p.p75)}.</div>`
}
function lineChart(t: Theme, dados: { nome: string; n: number }[]): string {
  if (dados.length < 2) return barChart(t, dados, nfShort)
  const W = 620, H = 190, pad = 30
  const max = Math.max(...dados.map((d) => d.n), 1)
  const x = (i: number): number => pad + i * ((W - 2 * pad) / (dados.length - 1))
  const y = (v: number): number => H - pad - (v / max) * (H - 2 * pad)
  const pts = dados.map((d, i) => `${x(i).toFixed(0)},${y(d.n).toFixed(0)}`).join(' ')
  const marks = dados.map((d, i) => `<circle cx="${x(i).toFixed(0)}" cy="${y(d.n).toFixed(0)}" r="3.2" fill="${t.acc}"/>
    <text x="${x(i).toFixed(0)}" y="${(y(d.n) - 7).toFixed(0)}" text-anchor="middle" font-size="9" fill="${t.body}" font-weight="700">${nfShort(d.n)}</text>
    <text x="${x(i).toFixed(0)}" y="${H - pad + 14}" text-anchor="middle" font-size="9" fill="${t.muted}">${esc(d.nome)}</text>`).join('')
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block" role="img"><line x1="${pad}" y1="${H - pad}" x2="${W - pad}" y2="${H - pad}" stroke="${t.cardBorder}"/><polyline points="${pts}" fill="none" stroke="${t.acc}" stroke-width="2.5"/>${marks}</svg>`
}
type UnidadeMapa = 'num' | 'dias' | 'pct'
// dias compacto p/ caber dentro do estado: <60 = "45d", <24 meses = "10m", senão "2,5a"
function diasCurto(d: number): string {
  if (d < 60) return `${d}d`
  const m = Math.round(d / 30.4)
  if (m < 24) return `${m}m`
  const a = d / 365
  return `${a.toFixed(a >= 10 ? 0 : 1).replace('.', ',')}a`
}
function fmtMapVal(v: number, u: UnidadeMapa, curto: boolean): string {
  if (u === 'pct') return `${v}%`
  if (u === 'dias') return curto ? diasCurto(v) : humano(v)
  return curto ? nfShort(v) : nf(v)
}
function brazilMap(t: Theme, dados: Map<string, number>, titulo: string, invert = false, unidade: UnidadeMapa = 'num'): string {
  const vals = [...dados.values()]
  if (!vals.length) return `<div class="card"><h3>${esc(titulo)}</h3><div class="empty">sem dados</div></div>`
  const min = Math.min(...vals), max = Math.max(...vals)
  const shade = (v: number): number => { let s = max === min ? 0.6 : (v - min) / (max - min); if (invert) s = 1 - s; return 0.14 + s * 0.86 }
  const paths = Object.entries(BR_MAP.ufs).map(([uf, d]) => {
    const v = dados.get(uf)
    const fill = v == null ? t.track : hexLerp(t.track, t.acc, shade(v))
    return `<path d="${d}" fill="${fill}" stroke="${t.pageBg}" stroke-width="0.8"/>`
  }).join('')
  // rótulo em CADA estado com dado: valor (número) + sigla; estados minúsculos mostram só o valor
  const labels = Object.entries(BR_MAP.ufs).map(([uf]) => {
    const v = dados.get(uf); if (v == null) return ''
    const [cx, cy] = CENTROIDES[uf]
    const col = shade(v) > 0.5 ? t.numInk : t.ink
    const valTxt = esc(fmtMapVal(v, unidade, true))
    const x = cx.toFixed(0)
    if (UF_MINI.has(uf)) {
      return `<text x="${x}" y="${(cy + 3).toFixed(0)}" text-anchor="middle" font-size="9" font-weight="800" fill="${col}">${valTxt}</text>`
    }
    return `<text x="${x}" y="${(cy - 1).toFixed(0)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${col}">${uf}</text>` +
      `<text x="${x}" y="${(cy + 10).toFixed(0)}" text-anchor="middle" font-size="11" font-weight="800" fill="${col}">${valTxt}</text>`
  }).join('')
  const grad = `linear-gradient(90deg, ${hexLerp(t.track, t.acc, 0.14)}, ${t.acc})`
  const lo = invert ? 'mais lento' : 'menor', hi = invert ? 'mais rápido' : 'maior'
  // legenda com NÚMEROS nas pontas: p/ invert (tempo), a ponta clara é o MAIOR valor
  const leftV = invert ? max : min, rightV = invert ? min : max
  const loLab = `${lo} · ${esc(fmtMapVal(leftV, unidade, false))}`
  const hiLab = `${esc(fmtMapVal(rightV, unidade, false))} · ${hi}`
  const legenda = `<div style="display:flex;align-items:center;gap:6px;margin-top:6px;font-size:8.5px;color:${t.muted}">
    <span style="white-space:nowrap">${loLab}</span><span style="flex:1;height:8px;border-radius:4px;background:${grad}"></span><span style="white-space:nowrap">${hiLab}</span></div>`
  return `<div class="card"><h3>${esc(titulo)}</h3><svg viewBox="0 0 ${BR_MAP.W} ${BR_MAP.H}" width="100%" style="max-width:250px;display:block;margin:0 auto" role="img" aria-label="${esc(titulo)}">${paths}${labels}</svg>${legenda}</div>`
}

const NAO_DA: [string, string][] = [
  ['Valor da causa ou condenação', 'Não existe nas duas APIs.'],
  ['Nome do juiz', 'O sistema traz a vara/câmara, não o magistrado.'],
  ['Busca por CPF/CNPJ', 'A busca é por nome; documento retorna zero.'],
  ['Honorários e custas', 'Nenhum é campo estruturado.'],
  ['Teor integral da sentença', 'Só a publicação; o inteiro teor fica no sistema do tribunal.'],
  ['Chance de vitória de um caso', 'Sem partes e valor no DataJud, o sinal é fraco.'],
  ['Dados em tempo real pelo DataJud', 'Há defasagem de 2 a 4 semanas.'],
  ['Comparar tribunais sem ajuste', 'A padronização de movimentos varia entre tribunais.']
]
function naoDaSection(): string {
  return `<div class="nopewrap"><h3>O que estas fontes não respondem</h3><div class="nopegrid">${NAO_DA.map(([a, b]) => `<div><b>${esc(a)}</b> — ${esc(b)}</div>`).join('')}</div></div>`
}
function foot(t: Theme): string {
  return `<div class="foot">Fontes: DJEN (comunicaapi.pje.jus.br) e DataJud (api-publica.datajud.cnj.jus.br) — APIs públicas do CNJ · medido na geração deste relatório · ${esc(t.brand)}.</div>`
}
function page(t: Theme, corpo: string): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"/><style>${cssFor(t)}</style></head><body>${corpo}</body></html>`
}
function cover(t: Theme, titulo: string, subt: string, ficha: { k: string; v: string }[]): string {
  const logo = t.logoh > 1 ? `<img class="cover-logo" src="${t.logo}"/>` : ''
  const fich = ficha.map((f) => `<div class="frow"><span class="fk">${esc(f.k)}</span><span class="fv">${esc(f.v)}</span></div>`).join('')
  return `<div class="cover-h">${logo}<h1>${esc(titulo)}</h1><div class="csubt">${esc(subt)}</div></div>
    <div class="cover-body"><div class="ficha"><h3>Ficha técnica</h3>${fich}</div></div>
    <div class="conf"><b>Confidencial.</b> Documento gerado automaticamente a partir de dados públicos do CNJ (DJEN + DataJud) por ${esc(t.brand)}. Polo e nomes de partes/advogados são inferidos das publicações; métricas são estimativas — ver ressalvas ao final.</div>`
}
// Página divisória de capítulo: folha inteira só com o título do capítulo, centralizado.
function dividerSheet(t: Theme, cnum: string, titulo: string, sub: string): string {
  return `<div class="sheet dividersheet"><div class="topbar"></div>
    <div class="dividerwrap"><div class="divider"><div class="cnum">${esc(cnum)}</div><h1>${esc(titulo)}</h1><div class="csubt">${esc(sub)}</div></div></div></div>`
}

// ---------------- rankings (reaproveitado p/ estados e tribunais) ----------------
function rankingsDe(list: TribMetric[]): { titulo: string; vlabel: string; rows: { nome: string; valor: string; base: number; baseUnit?: string }[] }[] {
  const byNum = (f: (t: TribMetric) => number | null, dir: 'asc' | 'desc'): TribMetric[] =>
    list.filter((t) => f(t) != null).sort((a, b) => (dir === 'asc' ? (f(a) as number) - (f(b) as number) : (f(b) as number) - (f(a) as number)))
  return [
    { titulo: 'Onde há mais processos', vlabel: 'total', rows: [...list].sort((a, b) => b.total - a.total).map((t) => ({ nome: t.codigo, valor: nfShort(t.total), base: t.total })) },
    { titulo: 'Julga mais rápido (até a sentença)', vlabel: 'metade em', rows: byNum((t) => t.tempoSentenca, 'asc').map((t) => ({ nome: t.codigo, valor: humano(t.tempoSentenca as number), base: t.amostra, baseUnit: 'casos' })) },
    { titulo: 'Mais procedência', vlabel: '% proced.', rows: byNum((t) => t.procRate, 'desc').map((t) => ({ nome: t.codigo, valor: t.procRate + '%', base: t.julgados, baseUnit: 'julg.' })) },
    { titulo: 'Mais improcedência', vlabel: '% improc.', rows: byNum((t) => t.improcRate, 'desc').map((t) => ({ nome: t.codigo, valor: t.improcRate + '%', base: t.julgados, baseUnit: 'julg.' })) },
    { titulo: 'Mais acordo', vlabel: '% acordo', rows: byNum((t) => t.acordoRate, 'desc').map((t) => ({ nome: t.codigo, valor: t.acordoRate + '%', base: t.total })) },
    { titulo: 'Decide liminar mais rápido', vlabel: 'metade em', rows: byNum((t) => t.tempoLiminar, 'asc').map((t) => ({ nome: t.codigo, valor: humano(t.tempoLiminar as number), base: t.total })) },
    { titulo: 'Demora mais na liminar', vlabel: 'metade em', rows: byNum((t) => t.tempoLiminar, 'desc').map((t) => ({ nome: t.codigo, valor: humano(t.tempoLiminar as number), base: t.total })) },
    { titulo: 'Recurso julgado mais rápido', vlabel: 'metade em', rows: byNum((t) => t.tempoRecurso, 'asc').map((t) => ({ nome: t.codigo, valor: humano(t.tempoRecurso as number), base: t.g2, baseUnit: '2º grau' })) }
  ]
}

// ==================== RELATÓRIO DE MERCADO ====================
export function renderMercado(d: RelatorioMercado, t: Theme): string {
  const est = d.tribs.filter((x) => x.uf)
  const mm = (f: (t: TribMetric) => number | null): Map<string, number> => new Map(est.filter((x) => f(x) != null).map((x) => [x.uf as string, f(x) as number]))
  const totG1 = d.tribs.reduce((a, b) => a + b.g1, 0), totG2 = d.tribs.reduce((a, b) => a + b.g2, 0)

  const cov = cover(t, `${d.alvo}`, 'Panorama nacional do Judiciário — DJEN + DataJud (CNJ)', [
    { k: 'Tema', v: d.alvo },
    { k: 'Abrangência', v: `${d.tribunaisConsultados} tribunais consultados · ${d.tribs.length} com resultado` },
    { k: 'Processos no país', v: nf(d.totalNacional) },
    { k: 'Gerado em', v: d.geradoEm }
  ])

  const bEscala = `<div class="block">${blockHead(t, '1', 'A dimensão do tema', `${d.tribs.length} tribunais`)}
    ${kpis(t, [
      { k: 'Processos no país', v: nfShort(d.totalNacional), s: 'todos os graus' },
      { k: '1ª instância', v: nfShort(totG1), s: 'onde começa' },
      { k: '2ª instância', v: nfShort(totG2), s: 'recursos' },
      { k: 'Tribunais c/ o tema', v: String(d.tribs.length), s: `de ${d.tribunaisConsultados}` }
    ])}
    ${tabelaRank(t, 'Volume por tribunal', d.tribs.map((x) => ({ nome: `${x.codigo}`, valor: nfShort(x.total), base: x.g1, baseUnit: '1º grau' })), 'total')}`

  const bMapa = `<div class="block">${blockHead(t, '2', 'O mapa do Brasil', 'por estado')}
    <div class="mapcap">Cor mais forte = maior valor. Nos mapas de tempo, o título diz se cor forte é “mais rápido” ou “mais demorado”. Estados em cinza não tiveram amostra suficiente.</div>
    <div class="grid2">
      ${brazilMap(t, mm((x) => x.total), 'Onde há mais processos', false, 'num')}
      ${brazilMap(t, mm((x) => x.tempoSentenca), 'Onde julga mais rápido (sentença)', true, 'dias')}
      ${brazilMap(t, mm((x) => x.procRate), 'Onde mais se julga procedente', false, 'pct')}
      ${brazilMap(t, mm((x) => x.improcRate), 'Onde mais se julga improcedente', false, 'pct')}
      ${brazilMap(t, mm((x) => x.acordoRate), 'Onde há mais acordo', false, 'pct')}
      ${brazilMap(t, mm((x) => x.tempoLiminar), 'Onde decide liminar mais rápido', true, 'dias')}
      ${brazilMap(t, mm((x) => x.tempoLiminar), 'Onde demora mais na liminar', false, 'dias')}
      ${brazilMap(t, mm((x) => x.tempoRecurso), 'Onde o recurso é julgado mais rápido', true, 'dias')}
    </div></div>`

  const bEstados = `<div class="block">${blockHead(t, '3', 'Ranking entre estados', 'os mesmos dados do mapa, em números')}
    <div class="grid2">${rankingsDe(est).map((r) => tabelaRank(t, r.titulo, r.rows, r.vlabel)).join('')}</div></div>`

  const bTribunais = `<div class="block">${blockHead(t, '4', 'Ranking entre tribunais', 'inclui Justiça Federal e STJ')}
    <div class="grid2">${rankingsDe(d.tribs).map((r) => tabelaRank(t, r.titulo, r.rows, r.vlabel)).join('')}</div></div>`

  const bDesf = `<div class="block">${blockHead(t, '5', 'Como esses processos terminam', 'no país')}
    <div class="card"><h3>Resultados mais comuns</h3>${barChart(t, d.desfechosNacional.map((x) => ({ nome: x.nome, n: x.n })), nfShort)}
      <div class="note">Cada barra conta quantos processos registraram aquele resultado. Acordo costuma superar a sentença de mérito — a maioria se resolve por composição.</div></div>`

  const bTempo = `<div class="block">${blockHead(t, '6', 'Quanto tempo leva', 'do início ao fim')}
    ${d.tempos.map((tp) => `<div class="card"><h3>${esc(tp.rotulo)}</h3>${chartTempo(t, tp)}</div>`).join('')}`

  const bVaras = `<div class="block">${blockHead(t, '7', 'Varas de 1º grau', 'quem julga o quê')}
    <div class="grid2">
      <div class="card"><h3>Varas que mais julgam</h3>${barChart(t, d.varasMaisJulgam, nfShort)}</div>
      ${tabelaRank(t, 'Varas que julgam mais rápido', d.varasRapidas.map((r) => ({ nome: r.nome, valor: humano(r.valorDias), base: r.n, baseUnit: 'casos' })), 'metade em')}
    </div>
    <div class="grid2">
      ${tabelaRank(t, 'Varas que mais julgam procedente', d.varasProcedentes.map((r) => ({ nome: r.nome, valor: r.valorPct + '%', base: r.n, baseUnit: 'julg.' })), '% proced.')}
      ${tabelaRank(t, 'Varas que mais julgam improcedente', d.varasImprocedentes.map((r) => ({ nome: r.nome, valor: r.valorPct + '%', base: r.n, baseUnit: 'julg.' })), '% improc.')}
    </div>
    <div class="note">O sistema informa a <b>vara</b>, nunca o nome do juiz.</div>`

  const bCamaras = `<div class="block">${blockHead(t, '8', 'Câmaras de 2º grau', 'os recursos')}
    <div class="grid2">
      <div class="card"><h3>Câmaras que mais julgam</h3>${barChart(t, d.camarasMaisJulgam, nfShort)}</div>
      ${tabelaRank(t, 'Câmaras que mais dão procedência', d.camarasProcedentes.map((r) => ({ nome: r.nome, valor: r.valorPct + '%', base: r.n, baseUnit: 'julg.' })), '% proced.')}
    </div>
    ${tabelaRank(t, 'Câmaras que mais dão improcedência', d.camarasImprocedentes.map((r) => ({ nome: r.nome, valor: r.valorPct + '%', base: r.n, baseUnit: 'julg.' })), '% improc.')}`

  const bAno = d.volAno.length ? `<div class="block">${blockHead(t, '9', 'Novos processos por ano', 'contagem exata')}<div class="card">${lineChart(t, d.volAno)}</div></div>` : ''

  const bNomes = d.amostraNomes ? `<div class="block">${blockHead(t, '10', 'Partes & advogados no tema', `amostra de ${d.amostraNomes} processos (via DJEN)`)}
    <div class="grid2">
      <div class="card"><h3>Partes que mais processam (autores)</h3>${barChart(t, d.partesAutoras)}</div>
      <div class="card"><h3>Partes mais processadas (réus)</h3>${barChart(t, d.partesRes)}</div>
    </div>
    <div class="card"><h3>Advogados mais atuantes no tema</h3>${barChart(t, d.advogadosTema)}</div>
    <div class="caveat">Os nomes vêm do <b>DJEN</b> (o DataJud não tem partes/advogados). Amostra de ${d.amostraNomes} processos — leitura de tendência, não da base inteira.</div></div>` : ''

  return page(t, `<div class="page"><div class="topbar"></div>${cov + bEscala + bMapa + bEstados + bTribunais + bDesf + bTempo + bVaras + bCamaras + bAno + bNomes + naoDaSection() + foot(t)}</div>`)
}

// ==================== RELATÓRIO DE ENTIDADE (carteira / perfil) ====================
const subh = (t: Theme, s: string): string => `<div style="font-weight:700;font-size:10px;color:${t.muted};margin:8px 0 3px;text-transform:uppercase;letter-spacing:.4px">${esc(s)}</div>`

// ---- Páginas AUTORADAS por seção (como o report_full.py): o título da seção viaja SEMPRE
// com seus gráficos, na mesma folha. Se a seção não cabe num A4, vira "(1/2)", "(2/2)"…
// Nunca título numa página e gráfico na outra. ----
interface Cell { html: string; h: number }
interface Row { html: string; h: number }
interface Section { num: string; title: string; sub: string; rows: Row[] }
// rótulos podem ocupar 2 linhas → orçamento por barra um pouco maior (evita sobreposição/estouro)
const hBar = (n: number): number => 16 + Math.max(1, n) * 8.5 + 12

function builders(t: Theme): {
  bar: (title: string, data: { nome: string; n: number }[], fmt?: (n: number) => string, color?: string) => Cell
  tempo: (title: string, tp: Tempo) => Cell
  line: (title: string, data: { nome: string; n: number }[]) => Cell
  mapa: (title: string, m: Map<string, number>, invert?: boolean, unidade?: UnidadeMapa) => Cell
  plain: (title: string, inner: string, h: number) => Cell
  grid: (a: Cell, b?: Cell) => Row
  full: (c: Cell) => Row
  raw: (html: string, h: number) => Row
  pair: (cells: Cell[]) => Row[]
} {
  const bd = {
    bar: (title: string, data: { nome: string; n: number }[], fmt = nf, color?: string): Cell => ({ html: `<div class="card"><h3>${esc(title)}</h3>${barChart(t, data, fmt, color)}</div>`, h: hBar(data.length) }),
    tempo: (title: string, tp: Tempo): Cell => ({ html: `<div class="card"><h3>${esc(title)}</h3>${chartTempo(t, tp)}</div>`, h: tp && tp.p ? 76 : 28 }),
    line: (title: string, data: { nome: string; n: number }[]): Cell => ({ html: `<div class="card"><h3>${esc(title)}</h3>${lineChart(t, data)}</div>`, h: 68 }),
    mapa: (title: string, m: Map<string, number>, invert = false, unidade: UnidadeMapa = 'num'): Cell => ({ html: brazilMap(t, m, title, invert, unidade), h: 100 }),
    plain: (title: string, inner: string, h: number): Cell => ({ html: `<div class="card"><h3>${esc(title)}</h3>${inner}</div>`, h }),
    grid: (a: Cell, b?: Cell): Row => ({ html: `<div class="grid2">${a.html}${b ? b.html : ''}</div>`, h: Math.max(a.h, b ? b.h : 0) + 2 }),
    full: (c: Cell): Row => ({ html: c.html, h: c.h }),
    raw: (html: string, h: number): Row => ({ html, h }),
    pair: (cells: Cell[]): Row[] => { const out: Row[] = []; for (let i = 0; i < cells.length; i += 2) out.push(bd.grid(cells[i], cells[i + 1])); return out }
  }
  return bd
}
function rowsToPages(rows: Row[], budget = 232): Row[][] {
  const pages: Row[][] = [[]]
  let used = 0
  for (const r of rows) {
    const last = pages[pages.length - 1]
    if (last.length && used + r.h > budget) { pages.push([]); used = 0 }
    pages[pages.length - 1].push(r); used += r.h
  }
  return pages
}
function secPage(t: Theme, ctx: string, alvo: string, num: string, title: string, sub: string, inner: string): string {
  return `<div class="sheet"><div class="topbar"></div>
    <div class="phead"><span>${esc(ctx)}</span><span>${esc(alvo)}</span></div>
    <div class="ptitle"><div class="pnum">${esc(num)}</div><div><h2>${esc(title)}</h2><div class="psub">${esc(sub)}</div></div></div>
    <div class="body">${inner}</div>
    <div class="foot">${esc(t.brand)} · DJEN + DataJud (CNJ) · pág. __PGN__/__TOT__</div></div>`
}
function renderSection(t: Theme, ctx: string, alvo: string, sec: Section): string[] {
  const pages = rowsToPages(sec.rows)
  return pages.map((pg, k) => secPage(t, ctx, alvo, sec.num, sec.title + (pages.length > 1 ? ` (${k + 1}/${pages.length})` : ''), sec.sub, pg.map((r) => r.html).join('')))
}

// Cards do funil (sentença → recurso → agravo → liminar), tudo por PROCESSO.
function funilCells(t: Theme, bd: ReturnType<typeof builders>, f: Funil): Cell[] {
  const semSent = Math.max(0, f.originariosN - f.sentenciadosN)
  const cells: Cell[] = []
  cells.push(bd.plain('Quantos foram sentenciados', barChart(t, [{ nome: 'Com sentença', n: f.sentenciadosN }, { nome: 'Ainda sem sentença', n: semSent }]) + `<div class="note">De ${nf(f.originariosN)} processos originários (1º grau), ${nf(f.sentenciadosN)} já têm sentença.</div>`, hBar(2) + 14))
  cells.push(bd.bar('Resultado das sentenças', f.resultadoSentenca))
  cells.push(bd.tempo('Tempo entre a inicial e a sentença (casos com sentença)', f.tempoSentenca))
  cells.push(bd.plain('Quantos têm recurso contra a sentença (apelação)', barChart(t, [{ nome: 'Com apelação', n: f.recursoN }, { nome: 'Sem apelação', n: Math.max(0, f.sentenciadosN - f.recursoN) }]) + `<div class="note">${nf(f.recursoN)} apelações${f.sentenciadosN ? ` — ${Math.round((f.recursoN / f.sentenciadosN) * 100)}% dos sentenciados` : ''}.</div>`, hBar(2) + 14))
  if (f.resultadoRecurso.length) cells.push(bd.bar('Resultado dos recursos contra as sentenças', f.resultadoRecurso))
  cells.push(bd.tempo('Tempo entre a interposição e o julgamento do recurso', f.tempoRecurso))
  cells.push(bd.plain('Quantos têm agravo de instrumento', barChart(t, [{ nome: 'Com agravo de instrumento', n: f.agravoN }]) + `<div class="note">${nf(f.agravoN)} agravos identificados.</div>`, hBar(1) + 14))
  if (f.resultadoAgravo.length) cells.push(bd.bar('Resultado dos agravos de instrumento', f.resultadoAgravo))
  if (f.agravoN) cells.push(bd.tempo('Tempo entre a interposição e o julgamento do agravo', f.tempoAgravo))
  cells.push(bd.plain('Liminar / tutela de urgência', barChart(t, [{ nome: 'Com decisão sobre liminar/tutela', n: f.liminarN }]) + `<div class="note">A base pública do CNJ registra que <b>houve</b> decisão de liminar/tutela, mas <b>não</b> se foi concedida ou negada — por isso mostramos volume e tempo, não o placar.</div>`, hBar(1) + 20))
  cells.push(bd.tempo('Tempo entre a inicial e a decisão da liminar', f.tempoLiminar))
  return cells
}
function funilTribCell(t: Theme, bd: ReturnType<typeof builders>, tb: TribunalBloco): Cell {
  const f = tb.funil
  const rot = tb.uf ? `${tb.sigla} · ${tb.uf}` : tb.sigla
  const inner = `<div class="note">Sentenciados: <b>${nf(f.sentenciadosN)}/${nf(f.originariosN)}</b> · recursos: <b>${nf(f.recursoN)}</b> · agravos: <b>${nf(f.agravoN)}</b> · liminar: <b>${nf(f.liminarN)}</b>${f.tempoSentenca.p ? ` · sentença em ~${humano(f.tempoSentenca.p.mediana)}` : ''}</div>${f.resultadoSentenca.length ? subh(t, 'Resultado das sentenças') + barChart(t, f.resultadoSentenca) : ''}`
  return bd.plain(`${rot} — ${nf(tb.total)} processos`, inner, hBar(f.resultadoSentenca.length) + 18)
}
function redeTribCell(t: Theme, bd: ReturnType<typeof builders>, r: RelatorioEntidade['redePorTribunal'][number], kind: RelatorioEntidade['kind']): Cell {
  const rot = r.uf ? `${r.sigla} · ${r.uf}` : r.sigla
  if (kind === 'tema') return bd.plain(rot, subh(t, 'Partes autoras') + barChart(t, r.partesAutoras.slice(0, 5)) + subh(t, 'Advogados mais atuantes') + barChart(t, r.advogadosTema.slice(0, 5)), hBar(5) + hBar(5) + 14)
  const L = r.lados
  return bd.plain(rot, subh(t, 'Partes adversárias') + barChart(t, L.contraAlvoPartes.slice(0, 5)) + subh(t, 'Advogados adversários') + barChart(t, L.contraAlvoAdvs.slice(0, 5)), hBar(5) + hBar(5) + 14)
}

// Seções de um CAPÍTULO (cada uma vira 1+ páginas autoradas).
function sectionsCapitulo(t: Theme, cap: CapituloRelatorio, kind: RelatorioEntidade['kind'], tipos: { nome: string; n: number }[]): Section[] {
  const bd = builders(t)
  const secs: Section[] = []
  // Volume
  const esq = kind === 'tema' ? bd.bar('Tipos de comunicação (DJEN)', tipos.slice(0, 8)) : bd.bar('Polo do alvo (por processo)', cap.porPolo)
  secs.push({ num: 'V', title: 'Volume & distribuição de processos', sub: `${nf(cap.totalProcessos)} processos`, rows: [
    bd.grid(bd.bar('Processos por tribunal', cap.porTribunalProc.slice(0, 12), nfShort), bd.bar('Natureza dos processos', cap.porGrau, nfShort)),
    bd.grid(esq, bd.line('Novos processos por ano (1º grau, exato)', cap.volAno))
  ] })
  // Mapa
  if (cap.ufsMapa.length) {
    const mm = (fn: (u: (typeof cap.ufsMapa)[number]) => number | null): Map<string, number> => new Map(cap.ufsMapa.filter((u) => fn(u) != null).map((u) => [u.uf, fn(u) as number]))
    const maps = [
      bd.mapa('Onde há mais processos', mm((u) => u.total), false, 'num'),
      bd.mapa('Onde julga mais rápido (sentença)', mm((u) => u.tempoSentenca), true, 'dias'),
      bd.mapa('Onde mais se julga procedente', mm((u) => u.procRate), false, 'pct'),
      bd.mapa('Onde mais se julga improcedente', mm((u) => u.improcRate), false, 'pct'),
      bd.mapa('Onde há mais acordo', mm((u) => u.acordoRate), false, 'pct'),
      bd.mapa('Onde decide a liminar mais rápido', mm((u) => u.tempoLiminar), true, 'dias')
    ]
    secs.push({ num: 'G', title: 'No mapa do Brasil', sub: 'contagem por processo', rows: [bd.raw(`<div class="mapcap">Volume conta processos distintos; taxas/tempos usam os originários. Cor mais forte = maior; nos mapas de tempo, mais forte = mais rápido. Cinza = amostra insuficiente.</div>`, 12), ...bd.pair(maps)] })
  }
  // Composição geral
  secs.push({ num: 'C', title: 'Composição da carteira — geral', sub: `${nf(cap.totalProcessos)} processos`, rows: [bd.grid(bd.bar('Por classe', cap.composicao.porClasse), bd.bar('Por assunto', cap.composicao.porAssunto))] })
  // Composição por tribunal
  const tribsComp = cap.tribunais.filter((x) => x.total >= 5).slice(0, 8)
  if (tribsComp.length > 1) {
    const cells = tribsComp.map((tb) => bd.plain(`${tb.uf ? `${tb.sigla} · ${tb.uf}` : tb.sigla} — ${nf(tb.total)}`, subh(t, 'Classes mais frequentes') + barChart(t, tb.composicao.porClasse.slice(0, 6), nfShort), hBar(6) + 14))
    secs.push({ num: 'C2', title: 'Composição da carteira — por tribunal', sub: `${tribsComp.length} tribunais`, rows: bd.pair(cells) })
  }
  // Funil geral
  secs.push({ num: 'F', title: 'O caminho do processo', sub: 'sentença → recurso → agravo → liminar', rows: funilCells(t, bd, cap.funil).map((c) => bd.full(c)) })
  // Funil por tribunal
  const tribsFun = cap.tribunais.filter((x) => x.total >= 8).slice(0, 6)
  if (tribsFun.length > 1) secs.push({ num: 'F2', title: 'O caminho do processo — por tribunal', sub: `${tribsFun.length} tribunais`, rows: bd.pair(tribsFun.map((tb) => funilTribCell(t, bd, tb))) })
  // Rede de litigância
  const L = cap.redeLados
  if (kind === 'tema') {
    secs.push({ num: 'R', title: 'Partes & advogados no tema', sub: 'por processo', rows: [
      bd.grid(bd.bar('Partes que mais processam (autores)', cap.partesAutoras), bd.bar('Partes mais processadas (réus)', cap.partesRes)),
      bd.full(bd.bar('Advogados mais atuantes no tema', cap.advogadosTema))
    ] })
  } else if (kind === 'advogado') {
    secs.push({ num: 'R', title: 'Partes adversárias & advogados', sub: 'por processo, inferido do DJEN', rows: [
      bd.grid(bd.bar('Para quem mais advoga (clientes)', L.aliadosPartes), bd.bar('Partes adversárias mais frequentes', L.contraAlvoPartes)),
      bd.full(bd.bar('Advogados adversários mais frequentes', L.contraAlvoAdvs)),
      bd.grid(bd.bar('Adversários contra quem mais GANHA', L.ganhaContraAdvs, nf, t.acc), bd.bar('Adversários contra quem mais PERDE', L.perdeContraAdvs, nf, t.acc2))
    ] })
  } else {
    secs.push({ num: 'R', title: 'Partes adversárias & advogados', sub: 'por processo, inferido do DJEN', rows: [
      bd.grid(bd.bar('Quem mais move ações contra o alvo', L.quemProcessaAlvo), bd.bar('Contra quem o alvo mais entra com ações', L.alvoProcessaQuem)),
      bd.full(bd.bar('Advogados que mais litigam contra o alvo', L.contraAlvoAdvs)),
      bd.grid(bd.bar('Adversários contra quem o alvo mais GANHA', L.ganhaContraAdvs, nf, t.acc), bd.bar('Adversários contra quem o alvo mais PERDE', L.perdeContraAdvs, nf, t.acc2))
    ] })
  }
  // Rede por tribunal
  const redeTribs = cap.redePorTribunal.slice(0, 6)
  if (redeTribs.length > 1) secs.push({ num: 'R2', title: 'Rede de litigância — por tribunal', sub: `${redeTribs.length} tribunais`, rows: bd.pair(redeTribs.map((r) => redeTribCell(t, bd, r, kind))) })
  // Partes sem advogado
  const sa = cap.semAdvogado
  if (sa.totalProcessos > 0) {
    secs.push({ num: 'S', title: 'Partes sem advogado', sub: 'litigância sem defesa técnica', rows: [
      bd.raw(kpis(t, [
        { k: 'Processos', v: nf(sa.totalProcessos), s: `${sa.pctCarteira}% da carteira` },
        { k: 'Autor sem adv.', v: nf(sa.autorSemAdv), s: 'polo ativo' },
        { k: 'Réu sem adv.', v: nf(sa.reuSemAdv), s: 'polo passivo' },
        { k: 'Ambos sem adv.', v: nf(sa.ambosSemAdv), s: 'os dois lados' }
      ]), 40),
      bd.grid(bd.bar('Classes mais comuns', sa.porClasse, nfShort), bd.bar('Assuntos mais comuns', sa.porAssunto, nfShort)),
      bd.grid(bd.bar('Tribunais mais comuns', sa.porTribunal, nfShort), bd.bar('Estados mais comuns', sa.porUF, nfShort)),
      bd.full(bd.bar('Partes que mais litigam sem advogado', sa.partes.slice(0, 10))),
      bd.raw(`<div class="caveat">Aproximação: um processo entra aqui quando, em nenhuma publicação coletada dele, aparece advogado para um dos polos que tem parte. Típico de <b>Juizado Especial</b>. Como o DJEN às vezes não lista o advogado de um lado, é <b>tendência</b>, não número absoluto.</div>`, 24)
    ] })
  }
  return secs
}

export function renderEntidade(d: RelatorioEntidade, t: Theme): string {
  const kindLabel = d.kind === 'advogado' ? 'Perfil do advogado' : d.kind === 'tema' ? 'Panorama do tema' : 'Perfil de litigância'
  const f = d.funilGeral
  const pctSent = f.originariosN ? Math.round((f.sentenciadosN / f.originariosN) * 100) : 0
  const bd = builders(t)
  const cov = cover(t, `${kindLabel}`, `${d.alvo} — DJEN + DataJud (CNJ)`, [
    { k: 'Alvo', v: d.alvo },
    { k: 'Publicações (DJEN, 12 meses)', v: nf(d.djenTotalComunicacoes) },
    { k: 'Processos distintos', v: nf(d.processosDistintos) },
    { k: 'Cobertura no DataJud', v: `${d.coberturaJoin}% (${nf(d.processosCasados)})${d.datajudFalhas?.length ? ` — sem resposta do DataJud: ${d.datajudFalhas.join(', ')}` : ''}` },
    { k: 'Gerado em', v: d.geradoEm }
  ])
  const sheets: string[] = [`<div class="sheet"><div class="topbar"></div>${cov}</div>`]
  const ctxBase = kindLabel
  // Numeração sequencial das seções (badge com NÚMERO, em ordem — não letras).
  let secNo = 0
  const emit = (ctx: string, sec: Section): void => {
    secNo++
    sec.num = String(secNo)
    for (const s of renderSection(t, ctx, d.alvo, sec)) sheets.push(s)
  }

  // Cobertura & qualidade (após a capa). ADVOGADO usa o universo DJEN nos gráficos de volume/
  // partes/advogados (cobertura DataJud costuma ser baixa); só desfechos/tempos ficam no DataJud.
  const adv = d.kind === 'advogado'
  const cobSec: Section = { num: '', title: 'Cobertura & qualidade', sub: adv ? 'volume pelo DJEN; desfechos e tempos pelo DataJud' : 'os gráficos usam só o que foi confirmado no DataJud', rows: [
    bd.raw(kpis(t, [
      { k: adv ? 'Processos (DJEN)' : 'Processos analisados', v: nf(adv ? d.processosDistintos : d.processosCasados), s: adv ? 'distintos, todos os tribunais' : 'confirmados no DataJud' },
      { k: 'No DataJud', v: nf(d.processosCasados), s: `desfechos e tempos` },
      { k: 'Cobertura', v: d.coberturaJoin + '%', s: adv ? 'dos processos do DJEN' : `de ${nf(d.processosDistintos)} no DJEN` },
      { k: 'Sentenciados', v: pctSent + '%', s: 'dos originários (DataJud)' }
    ]), 40),
    bd.raw(adv
      ? `<div class="caveat"><b>Volume, partes e advogados usam os ${nf(d.processosDistintos)} processos vistos no DJEN</b> (todos os tribunais). Já <b>desfechos, tempos e composição</b> só existem para os ${nf(d.processosCasados)} confirmados no DataJud (${d.coberturaJoin}% — o DataJud tem defasagem e nem todo processo do advogado está indexado). Tudo contado por PROCESSO, nunca por publicação.</div>`
      : `<div class="caveat"><b>Todos os gráficos e cards contam apenas os ${nf(d.processosCasados)} processos confirmados no DataJud</b> (${d.coberturaJoin}% dos ${nf(d.processosDistintos)} processos distintos vistos no DJEN), sempre por PROCESSO (número único), nunca por publicação. ${d.kind !== 'tema' ? 'Os capítulos separam os mesmos gráficos por polo do alvo (autor × réu). ' : ''}Só a capa e a planilha trazem os números completos do DJEN.</div>`, 40)
  ] }

  // Fluxo: capa → (tema: cobertura) → por capítulo: PÁGINA DIVISÓRIA → conteúdo.
  // No 1º capítulo, a página de cobertura entra logo após a divisória.
  const multi = d.capitulos.length > 1
  if (!multi) emit(ctxBase, cobSec)
  d.capitulos.forEach((cap, i) => {
    const ctx = multi ? `${ctxBase} · ${cap.rotulo}` : ctxBase
    if (multi) sheets.push(dividerSheet(t, `Capítulo ${i + 1} de ${d.capitulos.length}`, cap.rotulo, `${cap.descricao} · ${nf(cap.totalProcessos)} processos`))
    if (multi && i === 0) emit(ctx, cobSec)
    for (const sec of sectionsCapitulo(t, cap, d.kind, d.tiposComunicacao)) emit(ctx, sec)
  })

  // Encerramento: advogados (resultado) + ressalvas
  const advR = d.advogadosResultado.filter((a) => a.casos >= 3)
  const fimRows: Row[] = []
  if (advR.length) {
    const topN = (key: 'procedencia' | 'acordo' | 'improcedencia'): { nome: string; n: number }[] =>
      [...advR].sort((a, b) => b[key] - a[key]).filter((a) => a[key] > 0).slice(0, 10).map((a) => ({ nome: a.nome, n: a[key] }))
    fimRows.push(bd.grid(bd.bar('Mais procedências nos seus casos', topN('procedencia')), bd.bar('Mais acordos nos seus casos', topN('acordo'))))
    fimRows.push(bd.full(bd.bar('Mais improcedências nos seus casos', topN('improcedencia'))))
  }
  fimRows.push(bd.raw(naoDaSection(), 72))
  const fimSec: Section = { num: '', title: 'Advogados & ressalvas', sub: 'resultado dos casos e o que as fontes não respondem', rows: fimRows }
  emit(`${ctxBase} · encerramento`, fimSec)

  const tot = sheets.length
  const numbered = sheets.map((s, i) => s.replace('__PGN__', String(i + 1)).replace('__TOT__', String(tot)))
  return page(t, numbered.join(''))
}

// ---------------- Excel ----------------
export function mercadoXlsx(d: RelatorioMercado): XLSX.WorkBook {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.tribs.map((x) => ({
    Tribunal: x.codigo, UF: x.uf ?? '', Total: x.total, '1_grau': x.g1, '2_grau': x.g2, Julgados: x.julgados,
    Procedencia: x.procedencia, Proc_parte: x.procParte, Improcedencia: x.improcedencia, Acordo: x.acordo,
    'Proc_%': x.procRate ?? '', 'Improc_%': x.improcRate ?? '', 'Acordo_%': x.acordoRate ?? '',
    Dias_ate_sentenca: x.tempoSentenca ?? '', Dias_ate_liminar: x.tempoLiminar ?? '', Dias_recurso: x.tempoRecurso ?? ''
  }))), 'Tribunais')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.desfechosNacional.map((x) => ({ Resultado: x.nome, Codigo_TPU: x.codigo, Processos: x.n }))), 'Desfechos')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.tempos.map((tp) => ({ Marco: tp.rotulo, Metade_dias: tp.p?.mediana ?? '', Rapidos_dias: tp.p?.p25 ?? '', Lentos_dias: tp.p?.p75 ?? '', n: tp.p?.n ?? 0 }))), 'Tempos')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.varasMaisJulgam.map((v) => ({ Vara: v.nome, Casos: v.n }))), 'Varas')
  return wb
}
function entidadeXlsx(d: RelatorioEntidade): XLSX.WorkBook {
  const wb = XLSX.utils.book_new()
  // Aba principal: TODOS os processos (sem duplicados), com todas as informações coletadas.
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.listaProcessos.map((r) => ({
    'Número do processo': r.numero, Tribunal: r.tribunal, UF: r.uf, Grau: r.grau, Classe: r.classe,
    'Vara / Órgão julgador': r.orgaoJulgador, Comarca: r.comarca,
    'Parte(s) autora(s)': r.parteAutora, 'Parte(s) ré(s)': r.parteRe, 'Advogados': r.advogados,
    'Momento do processo': r.momento, 'Teve liminar/tutela': r.teveLiminar,
    'Teve sentença': r.teveSentenca, 'Resultado da sentença': r.resultadoSentenca,
    'Teve recurso': r.teveRecurso, 'Resultado do recurso': r.resultadoRecurso,
    'Teve agravo de instrumento': r.teveAgravo, 'Teve acordo': r.teveAcordo,
    'Transitou em julgado': r.transitoEmJulgado, 'Ano de ajuizamento': r.anoAjuizamento
  }))), 'Processos')
  const f = d.funilGeral
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
    { Metrica: 'Alvo', Valor: d.alvo }, { Metrica: 'Publicacoes DJEN', Valor: d.djenTotalComunicacoes },
    { Metrica: 'Processos distintos', Valor: d.processosDistintos }, { Metrica: 'Processos originarios (1o grau)', Valor: f.originariosN },
    { Metrica: 'Casados no DataJud', Valor: d.processosCasados }, { Metrica: 'Cobertura %', Valor: d.coberturaJoin },
    { Metrica: 'Sentenciados', Valor: f.sentenciadosN }, { Metrica: 'Recursos (apelacao)', Valor: f.recursoN },
    { Metrica: 'Agravos de instrumento', Valor: f.agravoN }, { Metrica: 'Com decisao de liminar/tutela', Valor: f.liminarN }
  ]), 'Resumo')
  // Funil (tudo por PROCESSO)
  const nDias = (tp: Tempo): number | string => tp.p ? tp.p.mediana : '-'
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
    { Etapa: 'Sentenciados', Quantidade: f.sentenciadosN, 'Mediana dias': nDias(f.tempoSentenca) },
    ...f.resultadoSentenca.map((x) => ({ Etapa: 'Sentenca: ' + x.nome, Quantidade: x.n, 'Mediana dias': '' })),
    { Etapa: 'Recursos (apelacao)', Quantidade: f.recursoN, 'Mediana dias': nDias(f.tempoRecurso) },
    ...f.resultadoRecurso.map((x) => ({ Etapa: 'Recurso: ' + x.nome, Quantidade: x.n, 'Mediana dias': '' })),
    { Etapa: 'Agravos de instrumento', Quantidade: f.agravoN, 'Mediana dias': nDias(f.tempoAgravo) },
    ...f.resultadoAgravo.map((x) => ({ Etapa: 'Agravo: ' + x.nome, Quantidade: x.n, 'Mediana dias': '' })),
    { Etapa: 'Decisao de liminar/tutela', Quantidade: f.liminarN, 'Mediana dias': nDias(f.tempoLiminar) }
  ]), 'Funil')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.tribunais.map((x) => ({
    Tribunal: x.sigla, UF: x.uf || '', Processos: x.total, Originarios: x.funil.originariosN,
    Sentenciados: x.funil.sentenciadosN, Recursos: x.funil.recursoN, Agravos: x.funil.agravoN, Liminar: x.funil.liminarN
  }))), 'PorTribunal')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.composicaoGeral.porClasse.map((x) => ({ Classe: x.nome, Processos: x.n }))), 'Composicao')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.ufsMapa.map((u) => ({
    UF: u.uf, Processos: u.total, 'Proced %': u.procRate ?? '', 'Improc %': u.improcRate ?? '', 'Acordo %': u.acordoRate ?? '',
    'Sentenca (dias)': u.tempoSentenca ?? '', 'Liminar (dias)': u.tempoLiminar ?? ''
  }))), 'PorEstado')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.advogadosResultado.map((a) => ({ Advogado: a.nome, Casos: a.casos, Procedencia: a.procedencia, Acordo: a.acordo, Improcedencia: a.improcedencia }))), 'Advogados')
  const sa = d.capitulos[0]?.semAdvogado
  if (sa) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
      { Metrica: 'Processos com parte sem advogado', Valor: sa.totalProcessos }, { Metrica: '% da carteira', Valor: sa.pctCarteira },
      { Metrica: 'Autor sem advogado', Valor: sa.autorSemAdv }, { Metrica: 'Reu sem advogado', Valor: sa.reuSemAdv }, { Metrica: 'Ambos sem advogado', Valor: sa.ambosSemAdv },
      ...sa.porClasse.map((x) => ({ Metrica: 'Classe: ' + x.nome, Valor: x.n })),
      ...sa.porTribunal.map((x) => ({ Metrica: 'Tribunal: ' + x.nome, Valor: x.n }))
    ]), 'SemAdvogado')
  }
  if (d.kind === 'tema') {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.partesAutoras.map((c) => ({ Parte: c.nome, Processos: c.n }))), 'PartesAutoras')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.partesRes.map((c) => ({ Parte: c.nome, Processos: c.n }))), 'PartesReus')
  } else {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.lados.contraAlvoPartes.map((c) => ({ Parte: c.nome, Processos: c.n }))), 'PartesAdversarias')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.lados.contraAlvoAdvs.map((c) => ({ Advogado: c.nome, Processos: c.n }))), 'AdvAdversarios')
  }
  return wb
}

// ---------------- PDF via Electron ----------------
async function renderHtmlToPdf(htmlPath: string, outPdf: string): Promise<void> {
  const win = new BrowserWindow({ show: false, width: 1000, height: 1300, webPreferences: { offscreen: true } })
  try {
    await win.loadFile(htmlPath)
    await new Promise((r) => setTimeout(r, 700))
    const data = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true, margins: { marginType: 'none' } })
    fs.writeFileSync(outPdf, data)
  } finally {
    win.destroy()
  }
}

function readLogo(p?: string): string {
  try { if (p && fs.existsSync(p)) return 'data:image/png;base64,' + fs.readFileSync(p).toString('base64') } catch { /* ignore */ }
  return ''
}

export interface CnjReportOpts {
  kind: 'tema' | 'parte' | 'advogado'
  theme?: string
  query?: string
  uf?: string
  tribunais?: string[]
  ufs?: string[]
  maxProcessos?: number
  dataInicio?: string
  dataFim?: string
  meio?: 'D' | 'E'
  outDir?: string
  logoMr?: string
  logoEly?: string
  onProgress?: CnjProgress
}

export async function generateCnjReport(o: CnjReportOpts): Promise<{ ok: boolean; pdf?: string; html?: string; xlsx?: string; log: string }> {
  try {
    const themes = makeThemes(readLogo(o.logoMr), readLogo(o.logoEly))
    const theme = themes[o.theme || 'neutro'] || themes.neutro
    if (!o.query || !o.query.trim()) return { ok: false, log: 'Informe o termo (tema), o nome da parte ou a OAB/nome do advogado.' }
    const d = await coletarEntidade({
      tipo: o.kind, query: o.query, uf: o.uf, tribunais: o.tribunais, ufs: o.ufs,
      maxProcessos: o.maxProcessos, dataInicio: o.dataInicio, dataFim: o.dataFim, meio: o.meio
    }, o.onProgress)
    // Sem publicações no DJEN: distinguir instabilidade do servidor de "nenhum resultado real".
    if (d.processosDistintos === 0) {
      return {
        ok: false,
        log: d.djenServerErro
          ? 'O DJEN (comunicaapi.pje.jus.br) está instável agora e devolveu erro de servidor (504/5xx) durante a coleta — nenhuma publicação foi obtida. Isso é do lado do CNJ, não da busca. Tente novamente em alguns minutos.'
          : 'Nenhuma publicação encontrada no DJEN para esse termo nos últimos 12 meses. Confira a grafia do nome/tema, a OAB/UF, ou amplie o período e os tribunais.'
      }
    }
    o.onProgress?.('Montando o relatório…', 96)
    const html = renderEntidade(d, theme)
    const wb = entidadeXlsx(d)
    const tipoLabel = o.kind === 'tema' ? 'Tema' : o.kind === 'advogado' ? 'Advogado' : 'Parte'
    const nomeArq = `Relatorio CNJ - ${tipoLabel} ${d.alvo} (${theme.id})`
    const safe = nomeArq.replace(/[\\/:*?"<>|]/g, '').slice(0, 90)
    const dir = o.outDir && fs.existsSync(o.outDir) ? o.outDir : os.tmpdir()
    const htmlTmp = path.join(os.tmpdir(), `cnj-${Date.now()}.html`)
    fs.writeFileSync(htmlTmp, html, 'utf8')
    const outPdf = path.join(dir, `${safe}.pdf`)
    const outHtml = path.join(dir, `${safe}.html`)
    const outXlsx = path.join(dir, `${safe}.xlsx`)
    try { fs.copyFileSync(htmlTmp, outHtml) } catch { /* ignore */ }
    try { XLSX.writeFile(wb, outXlsx) } catch { /* ignore */ }
    await renderHtmlToPdf(htmlTmp, outPdf)
    try { fs.unlinkSync(htmlTmp) } catch { /* ignore */ }
    o.onProgress?.('Concluído.', 100)
    return { ok: true, pdf: outPdf, html: outHtml, xlsx: outXlsx, log: 'ok' }
  } catch (e) {
    return { ok: false, log: 'Falha ao gerar relatório CNJ: ' + (e as Error).message }
  }
}
