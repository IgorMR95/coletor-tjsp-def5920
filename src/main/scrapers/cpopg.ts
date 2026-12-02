// CPOPG — capa/detalhe do processo de 1º grau. Porte de cpopgDetailsScraper.ts.
// MÉTODO HTTP (substitui o Selenium): 1 GET na busca pública por número, sem login, sem 2FA.
import type { ProcessoDetalhado } from '@shared/types'
import { fetchESAJWithRetry, randomDelay, delay } from './esajClient'
import { parseDoc, type Doc } from './htmlParser'

const BASE_SEARCH_URL = 'https://esaj.tjsp.jus.br/cpopg/search.do'

// Obtém o HTML da CAPA do processo em uma única passagem.
// Importante: NÃO refazer a requisição de busca (o e-SAJ devolve página diferente
// no 2º GET idêntico da mesma sessão). Parseamos o HTML já obtido.
async function fetchCapa(
  numero: string,
  jsessionid: string | null,
  retries: number
): Promise<{ html: string; jsessionid: string | null }> {
  // #2: se veio um link (capa direta da descoberta), vai direto; senão busca por número.
  let url: string
  if (numero.startsWith('http')) {
    url = numero
  } else {
    const qp = new URLSearchParams({
      conversationId: '',
      cbPesquisa: 'NUMPROC',
      'dadosConsulta.valorConsulta': numero.trim(),
      cdForo: '-1'
    })
    url = `${BASE_SEARCH_URL}?${qp.toString()}`
  }
  const res = await fetchESAJWithRetry(url, jsessionid, retries)
  const doc = parseDoc(res.html)

  // Capa já veio direto na resposta.
  if (doc.getElementById('numeroProcesso')) {
    return { html: res.html, jsessionid: res.jsessionid }
  }

  // Veio uma listagem (raro no link direto): segue o primeiro processo.
  const linkEl = doc.querySelector('a.linkProcesso')
  if (linkEl) {
    const href = linkEl.getAttribute('href') || ''
    const url2 = href.startsWith('http') ? href : `https://esaj.tjsp.jus.br${href}`
    const res2 = await fetchESAJWithRetry(url2, res.jsessionid, retries)
    return { html: res2.html, jsessionid: res2.jsessionid }
  }

  return { html: res.html, jsessionid: res.jsessionid }
}

function parseCapa(doc: Doc, numeroInput: string, link: string): ProcessoDetalhado | null {
  const numProcEl = doc.getElementById('numeroProcesso')
  if (!numProcEl) return null

  const txt = (id: string): string => doc.getElementById(id)?.textContent?.trim() || ''

  const partesArr: string[] = []
  const tablePartes = doc.getElementById('tablePartesPrincipais')
  if (tablePartes) {
    Array.from(tablePartes.querySelectorAll('tr')).forEach((row) => {
      const type =
        row.querySelector('.tipoDeParticipacao')?.textContent?.replace(/&nbsp;/g, '').trim() || ''
      const nameCol = row.querySelector('.nomeParteEAdvogado')
      let nameText = nameCol?.textContent?.replace(/[\n\r\t]+/g, ' ').trim() || ''
      nameText = nameText
        .replace(/Advogado:/g, ' | Advogado:')
        .replace(/Advogada:/g, ' | Advogada:')
      if (type && nameText) partesArr.push(`${type}: ${nameText}`)
    })
  }

  const movsArr: string[] = []
  const tableMovs =
    doc.getElementById('tabelaTodasMovimentacoes') ||
    doc.getElementById('tabelaUltimasMovimentacoes')
  if (tableMovs) {
    Array.from(
      tableMovs.querySelectorAll('tr.containerMovimentacao, tr.fundoClaro, tr.fundoEscuro')
    ).forEach((row) => {
      const data = row.querySelector('.dataMovimentacao')?.textContent?.trim()
      const descText = row
        .querySelector('.descricaoMovimentacao')
        ?.textContent?.replace(/[\n\r\t]+/g, ' ')
        .replace(/\s\s+/g, ' ')
        .trim()
      if (data && descText) movsArr.push(`[${data}] ${descText}`)
    })
  }

  return {
    numero: numProcEl.textContent?.trim() || numeroInput,
    classe: txt('classeProcesso'),
    assunto: txt('assuntoProcesso'),
    foro: txt('foroProcesso'),
    vara: txt('varaProcesso'),
    juiz: txt('juizProcesso'),
    distribuicao: txt('dataHoraDistribuicaoProcesso').replace('Livre', '').trim(),
    controle: txt('numeroControleProcesso'),
    area: txt('areaProcesso'),
    valorAcao: txt('valorAcaoProcesso'),
    partes: partesArr.join('\n'),
    movimentacoes: movsArr.join('\n'),
    link
  }
}

export interface CpopgConfig {
  delayMin: number
  delayMax: number
  retries: number
  onItem?: (numero: string, idx: number) => void
}

export async function scrapeCpopg(
  inputs: string[],
  cfg: CpopgConfig
): Promise<ProcessoDetalhado[]> {
  const results: ProcessoDetalhado[] = []
  let session: string | null = null
  let idx = 0

  for (const input of inputs) {
    if (!input.trim()) continue
    idx++
    cfg.onItem?.(input, idx)
    try {
      // Capa vazia costuma ser throttling transitório do e-SAJ na rajada:
      // tenta novamente com backoff crescente antes de desistir.
      let parsed: ProcessoDetalhado | null = null
      const maxTentativas = 3
      for (let t = 0; t < maxTentativas; t++) {
        const { html, jsessionid } = await fetchCapa(input, session, cfg.retries)
        session = jsessionid
        parsed = parseCapa(parseDoc(html), input, input.startsWith('http') ? input : BASE_SEARCH_URL)
        if (parsed) break
        // capa vazia = throttling transitório: backoff LOCAL só deste processo (não pausa os
        // outros workers — antes isso derrubava o sistema todo e deixava tudo mais lento).
        if (t < maxTentativas - 1) await delay(2500 * (t + 1)) // 2.5s, 5s
      }
      if (!parsed) {
        console.warn(`CPOPG sem dados para ${input} (após ${maxTentativas} tentativas)`)
        continue
      }
      results.push(parsed)
      await randomDelay(cfg.delayMin, cfg.delayMax)
    } catch (err) {
      console.error(`Falha CPOPG ${input}`, err)
    }
  }
  return results
}
