// CPOSG (2º grau) e CPOSGCR (colégio recursal / turmas recursais).
// Porte de cposgScraper.ts e cposgcrScraper.ts — proxies CORS substituídos por fetch direto.
import type { ProcessoSG } from '@shared/types'
import { fetchESAJWithRetry, randomDelay } from './esajClient'
import { parseDoc, type Doc } from './htmlParser'
import { extractJudgmentFromMovs } from '@shared/analysis'

function parseSGDocument(doc: Doc, url: string, input: string): ProcessoSG {
  const txt = (id: string): string => doc.getElementById(id)?.textContent?.trim() || ''
  const numero = txt('numeroProcesso') || input

  const partesArr: string[] = []
  const tablePartes = doc.getElementById('tablePartesPrincipais')
  if (tablePartes) {
    tablePartes.querySelectorAll('tr').forEach((row) => {
      const type = row.querySelector('.tipoDeParticipacao')?.textContent?.trim() || ''
      const name =
        row.querySelector('.nomeParteEAdvogado')?.textContent?.replace(/[\n\r\t]+/g, ' ').trim() ||
        ''
      if (type && name) partesArr.push(`${type}: ${name}`)
    })
  }

  const movsArr: string[] = []
  const tableMovs =
    doc.getElementById('tabelaTodasMovimentacoes') ||
    doc.getElementById('tabelaUltimasMovimentacoes')
  if (tableMovs) {
    tableMovs
      .querySelectorAll('tr.movimentacaoProcesso, tr.containerMovimentacao')
      .forEach((row) => {
        const dataEl = row.querySelector('.dataMovimentacaoProcesso, .dataMovimentacao')
        const descEl = row.querySelector('.descricaoMovimentacaoProcesso, .descricaoMovimentacao')
        if (dataEl && descEl) {
          const data = dataEl.textContent?.trim() || ''
          const desc = (descEl.textContent || '')
            .replace(/[\t]+/g, '')
            .replace(/[\n\r]+/g, ' ')
            .replace(/\s\s+/g, ' ')
            .trim()
          if (data && desc) movsArr.push(`[${data}] ${desc}`)
        }
      })
  }

  const movsText = movsArr.join('\n')
  const julg = extractJudgmentFromMovs(movsText)

  return {
    numero,
    classe: txt('classeProcesso'),
    assunto: txt('assuntoProcesso'),
    relator: txt('relatorProcesso'),
    orgaoJulgador: txt('orgaoJulgadorProcesso'),
    comarcaOrigem: txt('comarcaOrigemProcesso'),
    distribuicao: txt('dataHoraDistribuicaoProcesso'),
    dataJulgamento: julg.data,
    resultadoRecurso: julg.resultado,
    partes: partesArr.join('\n'),
    movimentacoes: movsText,
    link: url
  }
}

export interface SgConfig {
  delayMin: number
  delayMax: number
  retries: number
  onItem?: (numero: string, idx: number) => void
}

async function scrapeSG(
  inputs: string[],
  base: 'cposg' | 'cposgcr',
  cfg: SgConfig
): Promise<ProcessoSG[]> {
  const BASE_URL = `https://esaj.tjsp.jus.br/${base}/search.do`
  const results: ProcessoSG[] = []
  let session: string | null = null
  let idx = 0

  for (const input of inputs) {
    if (!input.trim()) continue
    idx++
    cfg.onItem?.(input, idx)
    try {
      let targetUrl = input
      if (!input.startsWith('http')) {
        const cleanNum = input.replace(/\D/g, '').padStart(20, '0')
        const unificado = cleanNum.substring(0, 15)
        const foro = cleanNum.substring(cleanNum.length - 4)
        const qp = new URLSearchParams({
          conversationId: '',
          paginaConsulta: '1',
          'localPesquisa.cdLocal': '-1',
          cbPesquisa: 'NUMPROC',
          tipoNuProcesso: 'UNIFICADO',
          numeroDigitoAnoUnificado: unificado,
          foroNumeroUnificado: foro,
          dePesquisaNuUnificado: input.trim(),
          dePesquisa: '',
          uuidCaptcha: '',
          pbEnviar: 'Pesquisar'
        })
        targetUrl = `${BASE_URL}?${qp.toString()}`
      }

      const res = await fetchESAJWithRetry(targetUrl, session, cfg.retries)
      session = res.jsessionid
      const doc = parseDoc(res.html)

      if (doc.getElementById('listagemDeProcessos')) {
        const links = Array.from(doc.querySelectorAll('a.linkProcesso'))
        for (const link of links) {
          const href = link.getAttribute('href')
          if (!href) continue
          const detailUrl = href.startsWith('http') ? href : `https://esaj.tjsp.jus.br${href}`
          const detailRes = await fetchESAJWithRetry(detailUrl, session, cfg.retries)
          session = detailRes.jsessionid
          results.push(parseSGDocument(parseDoc(detailRes.html), detailUrl, input))
          await randomDelay(cfg.delayMin, cfg.delayMax)
        }
      } else if (doc.getElementById('modalIncidentes')) {
        const incs = Array.from(doc.querySelectorAll('input#processoSelecionado'))
        for (const inc of incs) {
          const codigo = (inc as unknown as { value: string }).value
          const detailUrl = `https://esaj.tjsp.jus.br/${base}/show.do?processo.codigo=${codigo}&gateway=true`
          const detailRes = await fetchESAJWithRetry(detailUrl, session, cfg.retries)
          session = detailRes.jsessionid
          results.push(parseSGDocument(parseDoc(detailRes.html), detailUrl, input))
          await randomDelay(cfg.delayMin, cfg.delayMax)
        }
      } else {
        results.push(parseSGDocument(doc, targetUrl, input))
      }

      await randomDelay(cfg.delayMin, cfg.delayMax)
    } catch (err) {
      console.error(`Falha ${base.toUpperCase()} ${input}`, err)
    }
  }
  return results
}

export const scrapeCposg = (inputs: string[], cfg: SgConfig): Promise<ProcessoSG[]> =>
  scrapeSG(inputs, 'cposg', cfg)

export const scrapeCposgcr = (inputs: string[], cfg: SgConfig): Promise<ProcessoSG[]> =>
  scrapeSG(inputs, 'cposgcr', cfg)
