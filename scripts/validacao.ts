// Validação da entrega final (DEF5920): (1) reprodutibilidade — o mesmo alvo coletado duas vezes;
// (2) conferência do polo inferido do DJEN contra a capa pública do processo no e-SAJ (TJSP).
// Rodar: npx esbuild scripts/validacao.ts --bundle --platform=node --format=cjs --outfile=out-tests/validacao.cjs && node out-tests/validacao.cjs
import { writeFileSync } from 'fs'
import { coletarEntidade } from '../src/main/scrapers/cnj'
import { scrapeCpopg } from '../src/main/scrapers/cpopg'

const ALVO = process.argv[2] || 'Jundiaí Shopping Center Ltda'
const MAX = Number(process.argv[3] || 150)
const fim = new Date(), ini = new Date(fim); ini.setFullYear(fim.getFullYear() - 5)
const iso = (d: Date) => d.toISOString().slice(0, 10)
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
const log = (m: string) => console.log(new Date().toLocaleTimeString('pt-BR'), m)

;(async () => {
  const opts = { tipo: 'parte' as const, query: ALVO, dataInicio: iso(ini), dataFim: iso(fim), maxProcessos: MAX }
  const resumo = (r: Awaited<ReturnType<typeof coletarEntidade>>) => ({
    distintos: r.processosDistintos, casados: r.processosCasados, cobertura: r.coberturaJoin,
    autor: r.processosDetalhe.filter((p) => p.polo === 'A').length, reu: r.processosDetalhe.filter((p) => p.polo === 'P').length,
    tribunais: r.porTribunal.slice(0, 5).map((t) => `${t.nome}:${t.n}`).join(' ')
  })
  log('coleta 1…'); const r1 = await coletarEntidade(opts, () => {}); const a = resumo(r1); log(JSON.stringify(a))
  const SO_POLO = process.argv[4] === 'polo'
  const r2 = SO_POLO ? r1 : (log('coleta 2…'), await coletarEntidade(opts, () => {})); const b = resumo(r2); if (!SO_POLO) log(JSON.stringify(b))
  const n1 = new Set(r1.listaProcessos.map((p) => p.numero)), n2 = new Set(r2.listaProcessos.map((p) => p.numero))
  const comuns = [...n1].filter((x) => n2.has(x)).length

  // conferência do polo: processos do TJSP com polo inferido, contra a capa do e-SAJ
  const base = r2.processosCasados > r1.processosCasados ? r2 : r1
  // polo inferido do DJEN (lados da publicação), para TODOS os processos vistos — não depende do DataJud
  const alvoK = norm(ALVO).split(' ').slice(0, 2).join(' ')
  const amostra = base.listaProcessos
    .filter((p) => /^TJSP$/i.test(p.tribunal))
    .map((p) => { const A = norm(p.parteAutora || '').includes(alvoK), P = norm(p.parteRe || '').includes(alvoK); return { numero: p.numero.replace(/D/g, ''), polo: A && !P ? 'A' : P && !A ? 'P' : null } })
    .filter((p) => p.polo).slice(0, 30)
  const fmtCNJ = (n: string) => n.replace(/^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/, '$1-$2.$3.$4.$5.$6')
  log(`conferência de polo: ${amostra.length} processos no e-SAJ…`)
  const capas = await scrapeCpopg(amostra.map((p) => fmtCNJ(p.numero)), { delayMin: 900, delayMax: 1500, retries: 3 })
  const alvoN = alvoK
  const ATIVO = /^(REQTE|REQUERENTE|AUTOR|AUTORA|EXEQTE|EXEQUENTE|EMBARGTE|EMBARGANTE|IMPTTE|IMPETRANTE|RECLAMANTE)/
  const PASSIVO = /^(REQDO|REQDA|REQUERIDO|REQUERIDA|REU|RE |EXECTDO|EXECTDA|EXECUTADO|EXECUTADA|EMBARGDO|EMBARGADO|IMPTDO|IMPETRADO|RECLAMADO)/
  const conferidos: { numero: string; inferido: string; capa: string; ok: boolean }[] = []
  for (const c of capas) {
    const num = c.numero.replace(/\D/g, '')
    const p = amostra.find((x) => x.numero === num); if (!p) continue
    let capa = ''
    for (const linha of c.partes.split('\n')) {
      const [tipo, resto = ''] = linha.split(':')
      if (!norm(resto).includes(alvoN)) continue
      const t = norm(tipo)
      capa = ATIVO.test(t) ? 'A' : PASSIVO.test(t) ? 'P' : '?'
      break
    }
    if (!capa || capa === '?') continue
    conferidos.push({ numero: c.numero, inferido: p.polo!, capa, ok: p.polo === capa })
  }
  const acertos = conferidos.filter((x) => x.ok).length
  const out = { alvo: ALVO, janela: [iso(ini), iso(fim)], max: MAX, coleta1: a, coleta2: b, processosEmComum: comuns, conferencia: { amostra: amostra.length, capasLidas: capas.length, conferidos: conferidos.length, acertos, itens: conferidos }, geradoEm: new Date().toISOString() }
  writeFileSync('out-tests/validacao.json', JSON.stringify(out, null, 2))
  log(`datajud falhas: ${JSON.stringify((base as any).datajudFalhas)} casados: ${base.processosCasados}`); log(`reprodutibilidade: ${a.distintos} × ${b.distintos} distintos, ${comuns} em comum | polo: ${acertos}/${conferidos.length} corretos`)
})().catch((e) => { console.error('ERRO', e); process.exit(1) })
