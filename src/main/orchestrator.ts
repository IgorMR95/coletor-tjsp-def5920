// Orquestrador da coleta (processo Node). Executa o pipeline conforme as opções
// escolhidas e reporta progresso. Equivale, em conjunto, ao Script Modelo.R + report orchestrators.
import type {
  CollectionOptions,
  CollectionResult,
  ProcessoBasico,
  ProcessoDetalhado,
  ProcessoSG,
  CJPGProcesso,
  RelatorioUnificado
} from '@shared/types'
import {
  classifyDecision,
  normalizePartiesAndLawyers,
  parseDateBR,
  diasEntre,
  parseMoneyBR,
  analisarPartes,
  detectPolo
} from '@shared/analysis'
import { discoverProcesses } from './scrapers/discovery'
import { searchCJPG, cjpgFiltrosToParams, type CjpgParams } from './scrapers/cjpg'
import { scrapeCpopg } from './scrapers/cpopg'
import { scrapeCposg, scrapeCposgcr } from './scrapers/sg'

export type ProgressFn = (p: {
  stage: string
  message: string
  percentage: number
  current?: number
  total?: number
  level?: 'info' | 'warn' | 'error' | 'success'
}) => void

function onlyDigits(s: string): string {
  return s.replace(/\D/g, '')
}

export async function runCollection(
  opts: CollectionOptions,
  progress: ProgressFn
): Promise<CollectionResult> {
  const { limites, sistemas } = opts
  const dMin = limites.delayMin
  const dMax = limites.delayMax
  const retries = limites.retries

  // -------- 1. DESCOBERTA: lista de processos --------
  progress({ stage: 'descoberta', message: 'Iniciando descoberta de processos...', percentage: 2 })

  let lista: ProcessoBasico[] = []
  let cjpgGlobal: CJPGProcesso[] = []

  if (opts.mode === 'LISTA') {
    const nums = (opts.listaProcessos || '')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
    lista = nums.map((n) => ({
      numero: n,
      link: '',
      classe: '',
      assunto: '',
      vara: '',
      juiz: '',
      dataDistribuicao: '',
      partes: ''
    }))
    progress({ stage: 'descoberta', message: `${lista.length} processos na lista.`, percentage: 8 })
  } else if (opts.mode === 'CJPG_LIVRE') {
    const params: CjpgParams = cjpgFiltrosToParams(opts.cjpg, opts.foro)
    // Snapshot: congela a data final no início para estabilizar a ordenação (DESC por data)
    // durante coletas grandes — evita que novos julgados publicados no meio do scrape desloquem as páginas.
    if (opts.cjpg.snapshot && !params.dataFim) {
      params.dataFim = new Date().toLocaleDateString('pt-BR')
      progress({
        stage: 'cjpg',
        message: `Snapshot ativo: data final congelada em ${params.dataFim} (busca estável).`,
        percentage: 4
      })
    }
    progress({ stage: 'cjpg', message: 'Buscando julgados no CJPG...', percentage: 5 })
    cjpgGlobal = await searchCJPG(
      params,
      Math.min(200, limites.maxResultados > 0 ? limites.maxResultados : 50), // versão acadêmica: teto de 200
      dMax,
      retries,
      (page, totalPages, collected) =>
        progress({
          stage: 'cjpg',
          message: `CJPG: página ${page}/${totalPages} — ${collected} julgados`,
          percentage: Math.min(8, 2 + page),
          current: collected
        })
    )
    const seen = new Set<string>()
    lista = cjpgGlobal
      .filter((j) => {
        const k = onlyDigits(j.numero)
        if (seen.has(k)) return false
        seen.add(k)
        return true
      })
      .map((j) => ({
        numero: j.numero,
        link: '',
        classe: j.classe,
        assunto: j.assunto,
        vara: j.vara,
        juiz: j.magistrado,
        dataDistribuicao: '',
        partes: ''
      }))
    progress({
      stage: 'cjpg',
      message: `${lista.length} processos únicos a partir do CJPG.`,
      percentage: 10
    })
  } else {
    lista = await discoverProcesses({
      mode: opts.mode,
      query: opts.query,
      foro: opts.foro,
      maxResultados: Math.min(200, limites.maxResultados > 0 ? limites.maxResultados : 50),
      delayMin: dMin,
      delayMax: dMax,
      retries,
      onProgress: (page, found) =>
        progress({
          stage: 'descoberta',
          message: `Descoberta: página ${page} — ${found} processos`,
          percentage: Math.min(10, 2 + page),
          current: found
        })
    })
    progress({
      stage: 'descoberta',
      message: `${lista.length} processos encontrados.`,
      percentage: 10
    })
  }

  // Aplica faixa de linhas (linhaInicial / linhaFinal)
  const ini = Math.max(0, limites.linhaInicial || 0)
  const fim = limites.linhaFinal != null ? limites.linhaFinal : lista.length
  lista = lista.slice(ini, fim)

  if (lista.length === 0) {
    progress({ stage: 'fim', message: 'Nenhum processo para coletar.', percentage: 100, level: 'warn' })
    return {
      items: [],
      cjpg: cjpgGlobal,
      cpopg: [],
      cposg: [],
      cposgcr: [],
      arquivos: [],
      outputDir: opts.saida.pasta
    }
  }

  const total = lista.length
  const cpopgAll: ProcessoDetalhado[] = []
  const cposgAll: ProcessoSG[] = []
  const cposgcrAll: ProcessoSG[] = []
  const cjpgByProc = new Map<string, CJPGProcesso>()
  cjpgGlobal.forEach((j) => cjpgByProc.set(onlyDigits(j.numero), j))

  const items: RelatorioUnificado[] = []

  // -------- 2. POR PROCESSO (sequencial): CPOPG / CJPG / CPOSG / CPOSGCR --------
  for (let i = 0; i < total; i++) {
    const base = lista[i]
    const numero = base.numero
    const key = onlyDigits(numero)
    const baseProgress = 10 + Math.floor((i / total) * 70) // 10% → 80%
    progress({
      stage: 'coleta',
      message: `[${i + 1}/${total}] Coletando ${numero}...`,
      percentage: baseProgress,
      current: i + 1,
      total
    })

    let cpopg: ProcessoDetalhado | undefined
    let cposg: ProcessoSG[] = []
    let cposgcr: ProcessoSG[] = []
    let cjpgItem: CJPGProcesso | undefined = cjpgByProc.get(key)

    if (sistemas.cpopg) {
      try {
        // #2: usa o link da capa que a descoberta já capturou (evita o re-search).
        const alvo = base.link && base.link.startsWith('http') ? base.link : numero
        const d = await scrapeCpopg([alvo], { delayMin: dMin, delayMax: dMax, retries })
        if (d.length) {
          cpopg = d[0]
          cpopgAll.push(d[0])
        }
      } catch (e) {
        progress({ stage: 'coleta', message: `CPOPG falhou em ${numero}`, percentage: baseProgress, level: 'warn' })
      }
    }

    if (sistemas.cjpg && opts.mode !== 'CJPG_LIVRE' && !cjpgItem) {
      try {
        const r = await searchCJPG({ numeroProcesso: numero }, 10, dMax, retries)
        if (r.length) {
          cjpgItem = r[0]
          cjpgByProc.set(key, r[0])
        }
      } catch {
        /* ignore */
      }
    }

    if (sistemas.cposg) {
      try {
        cposg = await scrapeCposg([numero], { delayMin: dMin, delayMax: dMax, retries })
        cposgAll.push(...cposg)
      } catch {
        progress({ stage: 'coleta', message: `CPOSG falhou em ${numero}`, percentage: baseProgress, level: 'warn' })
      }
    }

    if (sistemas.cposgcr) {
      try {
        cposgcr = await scrapeCposgcr([numero], { delayMin: dMin, delayMax: dMax, retries })
        cposgcrAll.push(...cposgcr)
      } catch {
        /* ignore */
      }
    }

    // -------- CONSOLIDAÇÃO (merge wide) --------
    const item: RelatorioUnificado = {
      numero,
      status_coleta: cpopg || cjpgItem || cposg.length ? 'Completo' : 'Parcial',
      classe: cpopg?.classe || base.classe || cjpgItem?.classe || 'NA',
      assunto: cpopg?.assunto || base.assunto || cjpgItem?.assunto || 'NA',
      area: cpopg?.area || 'NA',
      data_distribuicao: cpopg?.distribuicao || base.dataDistribuicao || 'NA',
      valor_acao: cpopg?.valorAcao || 'NA',
      valor_acao_num: parseMoneyBR(cpopg?.valorAcao),
      juiz_atual: cpopg?.juiz || base.juiz || 'NA',
      vara_atual: cpopg?.vara || base.vara || 'NA',
      comarca: cpopg?.foro || cjpgItem?.comarca || '',
      // Estar na lista do cposg/cposgcr (só o nº) NÃO significa recurso/juizado:
      // só conta quando há dados reais de 2º grau (relator/órgão) além do número.
      tem_segundo_grau:
        cposg.length > 0 &&
        [cposg[0].relator, cposg[0].orgaoJulgador].some(
          (s) => !!s && s.trim() !== '' && s.trim().toUpperCase() !== 'NA'
        ),
      tem_juizado_especial:
        cposgcr.length > 0 &&
        [cposgcr[0].relator, cposgcr[0].partes].some(
          (s) => !!s && s.trim() !== '' && s.trim().toUpperCase() !== 'NA'
        ),
      partes_raw: cpopg?.partes || base.partes || 'NA',
      ultimas_movimentacoes: cpopg?.movimentacoes || 'NA',
      tem_sentenca: !!cjpgItem,
      data_sentenca: cjpgItem?.dataDisponibilizacao || 'NA',
      magistrado_sentenca: cjpgItem?.magistrado || 'NA',
      inteiro_teor_sentenca: cjpgItem?.conteudo || '',
      resultado_sentenca: cjpgItem ? classifyDecision(cjpgItem.conteudo) : 'NA',
      SG_Relator: cposg.length ? cposg[0].relator : 'NA',
      SG_Orgao: cposg.length ? cposg[0].orgaoJulgador : 'NA',
      SG_Partes_Raw: cposg.length ? cposg[0].partes : 'NA',
      SG_Movs: cposg.length ? cposg[0].movimentacoes : 'NA',
      data_julgamento_recurso: cposg.length ? cposg[0].dataJulgamento || 'NA' : 'NA',
      resultado_recurso: cposg.length ? cposg[0].resultadoRecurso || 'NA' : 'NA',
      SGCR_Relator: cposgcr.length ? cposgcr[0].relator : 'NA',
      SGCR_Partes_Raw: cposgcr.length ? cposgcr[0].partes : 'NA',
      link: cpopg?.link || base.link
    }

    const distDate = parseDateBR(item.data_distribuicao)
    if (distDate) {
      item.ano_distribuicao = distDate.getFullYear()
      item.mes_distribuicao = distDate.getMonth() + 1
    }
    const dias = diasEntre(item.data_distribuicao, item.data_sentenca)
    if (dias != null) item.tempo_ate_sentenca_dias = dias
    const diasRec = diasEntre(item.data_distribuicao, item.data_julgamento_recurso)
    if (diasRec != null) item.tempo_ate_julgamento_recurso_dias = diasRec
    const diasSentRec = diasEntre(item.data_sentenca, item.data_julgamento_recurso)
    if (diasSentRec != null) item.tempo_sentenca_julgamento_dias = diasSentRec

    const partesInfo = analisarPartes(item.partes_raw)
    item.qtd_partes = partesInfo.total
    item.qtd_partes_sem_advogado = partesInfo.semAdvogado
    item.polo_alvo = detectPolo(item.partes_raw, opts.query || '')

    normalizePartiesAndLawyers(item.partes_raw, item, 'P1_')
    if (item.SG_Partes_Raw) normalizePartiesAndLawyers(item.SG_Partes_Raw, item, 'P2_')

    items.push(item)
  }

  progress({ stage: 'consolidacao', message: 'Consolidando dados...', percentage: 82 })

  return {
    items,
    cjpg: cjpgGlobal.length ? cjpgGlobal : Array.from(cjpgByProc.values()),
    cpopg: cpopgAll,
    cposg: cposgAll,
    cposgcr: cposgcrAll,
    arquivos: [],
    outputDir: opts.saida.pasta
  }
}
