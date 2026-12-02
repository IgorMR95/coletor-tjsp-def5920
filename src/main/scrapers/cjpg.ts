// CJPG — Consulta de Julgados de 1º Grau (sentenças/decisões em texto). Porte de cjpgScraper.ts.
import type { CJPGProcesso, CjpgFiltros } from '@shared/types'
import { fetchESAJWithRetry, delay } from './esajClient'
import { parseDoc, type Doc } from './htmlParser'

const BASE_URL = 'https://esaj.tjsp.jus.br/cjpg/pesquisar.do'
const TROCAR_URL = 'https://esaj.tjsp.jus.br/cjpg/trocarDePagina.do'

export interface CjpgParams {
  pesquisaLivre?: string
  aspas?: boolean
  numeroProcesso?: string
  classe?: string
  assunto?: string
  magistrado?: string
  dataInicio?: string
  dataFim?: string
  foro?: string
}

function buildQuery(p: CjpgParams): Record<string, string> {
  const hasNum = !!(p.numeroProcesso && p.numeroProcesso.length > 5)
  const cleanNum = hasNum ? p.numeroProcesso!.replace(/\D/g, '').padStart(20, '0') : ''
  const unificado = cleanNum ? cleanNum.substring(0, 13) : ''
  // foroNumeroUnificado é o código de origem de 4 dígitos (OOOO do CNJ). O foro escolhido
  // pelo usuário vem como cdForo sem zeros à esquerda (ex.: "100" = São Paulo Central);
  // padroniza para 4 dígitos. Sem foro, extrai do próprio número do processo.
  const foro = p.foro
    ? p.foro.padStart(4, '0')
    : cleanNum
      ? cleanNum.substring(16)
      : ''

  let livre = p.pesquisaLivre || ''
  if (livre && p.aspas) livre = `"${livre.replace(/"/g, '')}"`

  return {
    conversationId: '',
    'dadosConsulta.pesquisaLivre': livre,
    'dadosConsulta.nmMagistrado': p.magistrado || '',
    'dadosConsulta.nuProcesso': p.numeroProcesso || '',
    'dadosConsulta.dtInicio': p.dataInicio || '',
    'dadosConsulta.dtFim': p.dataFim || '',
    'dadosConsulta.ordenacao': 'DESC',
    'contadoragente.classe': p.classe || '',
    'classe.codigo': p.classe || '',
    'assunto.codigo': p.assunto || '',
    tipoNumero: hasNum ? 'UNIFICADO' : 'PADRAO',
    numeroDigitoAnoUnificado: unificado,
    foroNumeroUnificado: foro
  }
}

function extractTotal(doc: Doc): number {
  const countTd = doc.querySelector('td[bgcolor="#EEEEEE"]')
  if (countTd) {
    const m = countTd.textContent?.match(/de\s+([\d.,]+)/i)
    if (m) return parseInt(m[1].replace(/[.,]/g, ''))
  }
  const fullText = doc.body?.textContent || ''
  const m2 = fullText.match(/Resultados\s*\d+\s*a\s*\d+\s*de\s*([\d.,]+)/i)
  if (m2) return parseInt(m2[1].replace(/[.,]/g, ''))
  return 0
}

function parseSpans(doc: Doc): CJPGProcesso[] {
  const items: CJPGProcesso[] = []
  const spans = Array.from(doc.querySelectorAll('a > span.fonteNegrito'))

  for (const span of spans) {
    const numero = span.textContent?.trim() || ''
    const resultTable = span.parentElement?.closest('table')
    if (!resultTable) continue

    const data: Partial<CJPGProcesso> & { conteudo: string } = { numero, conteudo: '' }
    const rows = Array.from(resultTable.querySelectorAll('tr.fonte'))

    rows.forEach((row) => {
      const text = row.textContent?.replace(/\s+/g, ' ').trim() || ''
      const extract = (field: string): string => {
        const idx = text.indexOf(`${field}:`)
        if (idx === -1) return ''
        const after = text.substring(idx + field.length + 1).trim()
        const next = after.search(
          /\b(Classe|Assunto|Magistrado|Comarca|Foro|Vara|Data de Disponibilização):/
        )
        return (next === -1 ? after : after.substring(0, next)).trim()
      }
      if (text.includes('Classe:')) data.classe = extract('Classe')
      if (text.includes('Assunto:')) data.assunto = extract('Assunto')
      if (text.includes('Magistrado:')) data.magistrado = extract('Magistrado')
      if (text.includes('Comarca:')) data.comarca = extract('Comarca')
      if (text.includes('Foro:')) data.foro = extract('Foro')
      if (text.includes('Vara:')) data.vara = extract('Vara')
      if (text.includes('Data de Disponibilização:'))
        data.dataDisponibilizacao = extract('Data de Disponibilização')
    })

    const contentDiv =
      resultTable.querySelector('div[align="justify"][style*="display: none"]') ||
      resultTable.querySelector('div[align="justify"]')
    data.conteudo = contentDiv?.textContent?.trim() || ''

    items.push(data as CJPGProcesso)
  }
  return items
}

// Monta o CORPO (x-www-form-urlencoded) do formulário de busca. O e-SAJ passou a exigir
// que a busca do CJPG seja um POST do formulário completo para `pesquisar.do;jsessionid=XXX`
// (a sessão trafega no PATH da URL, não só em cookie). Um GET simples não executa mais a
// busca — retorna "Não foi encontrado nenhum resultado". (mudança do e-SAJ ~jul/2026)
function buildBody(p: CjpgParams): string {
  const q = buildQuery(p)
  const campos: Record<string, string> = {
    ...q,
    'dadosConsulta.sinonimos': 'true',
    'dadosConsulta.nuProcessoAntigo': '',
    'classeTreeSelection.values': p.classe || '',
    'classeTreeSelection.text': '',
    'assuntoTreeSelection.values': p.assunto || '',
    'assuntoTreeSelection.text': '',
    agenteSelectedEntitiesList: '',
    contadoragente: '0',
    contadorMaioragente: '0',
    cdAgente: '',
    nmAgente: '',
    'varasTreeSelection.values': '',
    'varasTreeSelection.text': ''
  }
  return new URLSearchParams(campos).toString()
}

// Extrai o `;jsessionid=XXX` que o formulário embute no action (sessão via PATH da URL).
function extractPathJsession(html: string): string {
  return html.match(/pesquisar\.do;jsessionid=([^"?]+)/)?.[1] || ''
}

const SEM_RESULTADO_RE = /Não foi encontrado nenhum resultado/i

export async function preflightCJPG(p: CjpgParams, retries = 3): Promise<number> {
  const form = await fetchESAJWithRetry(BASE_URL, null, retries)
  const pathJs = extractPathJsession(form.html)
  const url = pathJs ? `${BASE_URL};jsessionid=${pathJs}` : BASE_URL
  const { html } = await fetchESAJWithRetry(url, form.jsessionid, retries, 'POST', buildBody(p))
  return extractTotal(parseDoc(html))
}

export async function searchCJPG(
  p: CjpgParams,
  limit = 0,
  delayMs = 800,
  retries = 3,
  onProgress?: (page: number, totalPages: number, collected: number) => void
): Promise<CJPGProcesso[]> {
  // Sem teto fixo: limit <= 0 = "sem limite" (puxa todas as páginas até o total real).
  const unlimited = !limit || limit <= 0
  const results: CJPGProcesso[] = []
  const seen = new Set<string>()
  let jar: string | null = null // cookie jar completo (JSESSIONID + K-JSESSIONID de afinidade)
  let pathJs = '' // ;jsessionid= da URL (afinidade da busca no nó do balanceador)
  let totalPages = unlimited ? Number.MAX_SAFE_INTEGER : Math.ceil(limit / 10)
  let total = 0
  let semResultado = false // pág.1 confirmou "nenhum resultado" (vazio REAL, não transitório)
  const body = buildBody(p)

  // (Re)estabelece a sessão: GET no formulário (pega cookies + o ;jsessionid do path) e
  // POST do formulário completo para pesquisar.do;jsessionid=XXX. Retorna os spans da pág. 1.
  const estabelecerSessao = async (): Promise<CJPGProcesso[]> => {
    const form = await fetchESAJWithRetry(BASE_URL, null, retries)
    jar = form.jsessionid
    pathJs = extractPathJsession(form.html)
    const url = pathJs ? `${BASE_URL};jsessionid=${pathJs}` : BASE_URL
    const res = await fetchESAJWithRetry(url, jar, retries, 'POST', body)
    jar = res.jsessionid
    const doc = parseDoc(res.html)
    semResultado = SEM_RESULTADO_RE.test(res.html)
    if (!total) {
      total = extractTotal(doc)
      // páginas REAIS (o CJPG traz 1 linha por decisão; um processo repete em várias
      // páginas). O teto de PROCESSOS distintos é aplicado pelo `limit` no loop, não aqui.
      if (total > 0) totalPages = Math.ceil(total / 10)
    }
    return parseSpans(doc)
  }

  // Busca uma página específica via trocarDePagina (mesma sessão: jsessionid no path + jar).
  const buscarPagina = async (page: number): Promise<CJPGProcesso[]> => {
    const u = pathJs
      ? `${TROCAR_URL};jsessionid=${pathJs}?pagina=${page}&conversationId=`
      : `${TROCAR_URL}?pagina=${page}&conversationId=`
    const res = await fetchESAJWithRetry(u, jar, retries)
    jar = res.jsessionid
    return parseSpans(parseDoc(res.html))
  }

  let vaziasSeguidas = 0
  const MAX_VAZIAS = 3 // páginas GENUINAMENTE vazias seguidas (após retries) = fim real / erro

  for (let page = 1; page <= totalPages; page++) {
    onProgress?.(page, totalPages === Number.MAX_SAFE_INTEGER ? page : totalPages, results.length)

    let spans: CJPGProcesso[] | null = null
    const MAX_TENT = 4
    for (let tent = 0; tent < MAX_TENT; tent++) {
      try {
        if (page === 1) {
          spans = await estabelecerSessao()
          // "Nenhum resultado" confirmado = vazio REAL (processo sem sentença / termo sem
          // julgados): encerra JÁ, sem reestabelecer nem retentar (evita retry-storm).
          if (spans.length > 0 || semResultado) break
        } else {
          spans = await buscarPagina(page)
          if (spans.length > 0) break
          // Página vazia no meio: pode ser troca de nó do balanceador. Reestabelece e retenta.
          if (tent < MAX_TENT - 1) await estabelecerSessao()
        }
        if (tent < MAX_TENT - 1) await delay(1500 * (tent + 1))
      } catch (e) {
        console.error(`Erro CJPG página ${page} (tentativa ${tent + 1}):`, e)
        if (tent < MAX_TENT - 1) {
          await delay(2000 * (tent + 1))
          try {
            await estabelecerSessao()
          } catch {
            /* tenta de novo no próximo loop */
          }
        }
      }
    }

    // Vazio REAL confirmado na pág.1: zero resultados, encerra a busca sem mais páginas.
    if (page === 1 && semResultado && (!spans || spans.length === 0)) break

    // Página só de processos JÁ VISTOS é NORMAL (mesmo processo repete entre páginas) —
    // NÃO encerra por isso. Só encerra quando a página vem genuinamente VAZIA (fim real).
    if (!spans || spans.length === 0) {
      vaziasSeguidas++
      if (vaziasSeguidas >= MAX_VAZIAS) {
        console.warn(`CJPG: encerrando na página ${page} após ${MAX_VAZIAS} páginas vazias (fim dos resultados).`)
        break
      }
      await delay(delayMs + Math.floor(Math.random() * delayMs))
      continue
    }
    vaziasSeguidas = 0

    // Deduplica por processo (mantém 1 linha por processo, não por decisão).
    const fresh = spans.filter((s) => s.numero && !seen.has(s.numero))
    fresh.forEach((s) => seen.add(s.numero))
    results.push(...fresh)

    if (!unlimited && results.length >= limit) break // teto de PROCESSOS distintos atingido
    if (total > 0 && seen.size >= total) break // segurança (raríssimo com dedup)

    // delay com jitter entre páginas do CJPG
    await delay(delayMs + Math.floor(Math.random() * delayMs))
  }

  return unlimited ? results : results.slice(0, limit)
}

export function cjpgFiltrosToParams(f: CjpgFiltros, foro: string): CjpgParams {
  return {
    pesquisaLivre: f.pesquisaLivre,
    aspas: f.aspas,
    classe: f.classe,
    assunto: f.assunto,
    magistrado: f.magistrado,
    dataInicio: f.dataInicio,
    dataFim: f.dataFim,
    foro: foro && foro !== '-1' ? foro : ''
  }
}
