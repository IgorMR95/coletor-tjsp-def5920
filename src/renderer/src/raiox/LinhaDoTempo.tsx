import React from 'react'
import type { ResultadoReu } from '@shared/raiox'
import { fmtData } from '@shared/raiox'

// Linha do tempo (SVG) portada 1:1 do protótipo. Requisito não óbvio: a ESCALA é ancorada na
// janela PROCESSUAL (ajuizamento → hoje, +10% de folga), NÃO na vida inteira da empresa — senão
// uma executada de 1971 com baixa 244 dias após o ajuizamento comprime o intervalo crítico a <1px.
// Eventos anteriores à janela ficam fixados à esquerda, em linha própria, com quebra de escala (//).

const INK = '#1e293b', INK3 = '#64748b', LINE2 = '#cbd5e1', CRIT = '#dc2626', BRAND = '#1f5ae0'
const esc = (s: string): string =>
  String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] as string)

function montarSvg(r: ResultadoReu): string {
  const an = r.analise
  if (!an) return ''
  const ctx = r.entrada
  const hoje = new Date().toISOString().slice(0, 10)

  const rel: string[] = []
  if (ctx.ajuizamento) rel.push(ctx.ajuizamento)
  if (an.dataSituacao) rel.push(an.dataSituacao)
  rel.push(hoje)
  rel.sort()
  if (rel[0] === rel[rel.length - 1]) return ''

  const W = 940, L = 86, R = 110, y = 100
  const ini = new Date(rel[0]).getTime(), fim = new Date(rel[rel.length - 1]).getTime()
  const pad = Math.max((fim - ini) * 0.1, 86_400_000 * 20)
  const t0 = ini - pad, t1 = fim + pad, span = Math.max(t1 - t0, 1)
  const x = (d: string): number => L + ((new Date(d).getTime() - t0) / span) * (W - L - R)
  const dentro = (d: string): boolean => new Date(d).getTime() >= t0

  const ev: { d: string; t: string; c: string }[] = []
  if (an.abertura) ev.push({ d: an.abertura, t: 'Empresa constituída', c: INK3 })
  if (ctx.ajuizamento) ev.push({ d: ctx.ajuizamento, t: 'Ação ajuizada', c: BRAND })
  if (an.dataSituacao) ev.push({ d: an.dataSituacao, t: `Situação: ${an.situacao}`, c: an.baixaPosterior ? CRIT : INK3 })
  ev.push({ d: hoje, t: 'Hoje', c: INK3 })
  ev.sort((a, b) => a.d.localeCompare(b.d))

  let s = `<svg viewBox="0 0 ${W} 178" role="img" aria-label="Linha do tempo do executado">`
  s += `<line x1="${L - 14}" y1="${y}" x2="${W - R + 30}" y2="${y}" stroke="${LINE2}" stroke-width="2"/>`

  const foraEv = ev.filter((e) => !dentro(e.d))
  const dentroEv = ev.filter((e) => dentro(e.d))

  if (foraEv.length) {
    s += `<path d="M ${L - 34} ${y + 8} L ${L - 26} ${y - 8} M ${L - 27} ${y + 8} L ${L - 19} ${y - 8}" stroke="${LINE2}" stroke-width="2" fill="none"/>`
    foraEv.forEach((e, i) => {
      const cx = L - 50, ty = y - 66 - i * 17
      s += `<line x1="${cx}" y1="${ty + 4}" x2="${cx}" y2="${y - 6}" stroke="${e.c}" stroke-width="1" stroke-dasharray="2 3"/>`
      s += `<rect x="${cx - 4}" y="${y - 4}" width="8" height="8" fill="${e.c}"/>`
      s += `<text x="${cx - 14}" y="${ty}" text-anchor="start" font-family="Archivo,Segoe UI,sans-serif" font-size="11.5" fill="${INK3}">${esc(e.t)} em ${fmtData(e.d)} · fora de escala</text>`
    })
  }

  dentroEv.forEach((e, i) => {
    const cx = x(e.d), alto = i % 2 === 0
    const yt = alto ? y - 42 : y + 32, yl = alto ? y - 48 : y + 48
    const anc = cx < 112 ? 'start' : cx > W - 128 ? 'end' : 'middle'
    const tx = anc === 'start' ? cx - 8 : anc === 'end' ? cx + 8 : cx
    s += `<line x1="${cx}" y1="${alto ? yt : y}" x2="${cx}" y2="${alto ? y : yt}" stroke="${e.c}" stroke-width="1" stroke-dasharray="2 3"/>`
    s += `<rect x="${cx - 4}" y="${y - 4}" width="8" height="8" fill="${e.c}"/>`
    s += `<text x="${tx}" y="${yl}" text-anchor="${anc}" font-family="Archivo,Segoe UI,sans-serif" font-size="12.5" font-weight="600" fill="${e.c}">${esc(e.t)}</text>`
    s += `<text x="${tx}" y="${yl + 15}" text-anchor="${anc}" font-family="Archivo,Segoe UI,sans-serif" font-size="11.5" fill="${INK3}">${fmtData(e.d)}</text>`
  })

  if (an.baixaPosterior && ctx.ajuizamento && an.dataSituacao) {
    const a = x(ctx.ajuizamento), b = x(an.dataSituacao), w = Math.max(b - a, 3)
    s += `<rect x="${a}" y="${y - 8}" width="${w}" height="16" fill="${CRIT}" opacity="0.16"/>`
    const cabe = w >= 70
    s += `<text x="${cabe ? a + w / 2 : b + 9}" y="${y + 21}" text-anchor="${cabe ? 'middle' : 'start'}" font-family="Archivo,Segoe UI,sans-serif" font-size="11.5" font-weight="600" fill="${CRIT}">${an.gapDias} dias</text>`
  }
  return s + `</svg>`
}

export const LinhaDoTempo: React.FC<{ r: ResultadoReu }> = ({ r }) => {
  const svg = montarSvg(r)
  if (!svg) return <div className="text-sm text-slate-400">Sem datas suficientes para a linha do tempo.</div>
  return (
    <div className="overflow-x-auto">
      <div className="[&>svg]:block [&>svg]:h-auto [&>svg]:w-full [&>svg]:min-w-[520px]" dangerouslySetInnerHTML={{ __html: svg }} />
    </div>
  )
}

export default LinhaDoTempo
