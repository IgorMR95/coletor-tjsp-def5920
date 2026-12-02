// Descoberta de processos no CPOPG (lista) — porte de tjspScraper.ts do TetsuoHUB.
// Busca por CPF/CNPJ, nome da parte, nome do advogado, OAB ou número.
import type { ProcessoBasico, SearchMode } from '@shared/types'
import { fetchESAJWithRetry, randomDelay } from './esajClient'
import { parseDoc } from './htmlParser'

const BASE_URL = 'https://esaj.tjsp.jus.br/cpopg/search.do'

const CB_MAP: Record<string, string> = {
  NUMPROC: 'NUMPROC',
  NMPARTE: 'NMPARTE',
  NMADVOGADO: 'NMADVOGADO',
  NUMOAB: 'NUMOAB',
  DOCPARTE: 'DOCPARTE'
}

export interface DiscoveryConfig {
  mode: SearchMode
  query: string
  foro: string
  maxResultados: number
  delayMin: number
  delayMax: number
  retries: number
  onProgress?: (page: number, found: number) => void
}

export async function discoverProcesses(cfg: DiscoveryConfig): Promise<ProcessoBasico[]> {
  const cbPesquisa = CB_MAP[cfg.mode] ?? 'DOCPARTE'

  let page = 1
  let consecutiveEmpty = 0
  const maxConsecutiveEmpty = 2
  const results: ProcessoBasico[] = []
  const seen = new Set<string>()
  let jsessionid: string | null = null

  while (consecutiveEmpty < maxConsecutiveEmpty) {
    if (cfg.maxResultados > 0 && results.length >= cfg.maxResultados) break
    try {
      const qp = new URLSearchParams({
        conversationId: '',
        cbPesquisa,
        'dadosConsulta.valorConsulta': cfg.query,
        cdForo: cfg.foro || '-1',
        paginaConsulta: String(page)
      })
      const url = `${BASE_URL}?${qp.toString()}`
      const res = await fetchESAJWithRetry(url, jsessionid, cfg.retries)
      jsessionid = res.jsessionid
      const doc = parseDoc(res.html)

      const linkNodes = Array.from(doc.querySelectorAll('a.linkProcesso'))
      if (linkNodes.length === 0) {
        const msg = doc.getElementById('mensagemRetorno')
        if (msg?.textContent?.includes('Não existem dados')) break
        consecutiveEmpty++
        page++
        await randomDelay(cfg.delayMin, cfg.delayMax)
        continue
      }

      let newCount = 0
      for (const linkNode of linkNodes) {
        const numero = linkNode.textContent?.trim() || ''
        const href = linkNode.getAttribute('href') || ''
        const isValid = /^\d{7}-\d{2}\.\d{4}\.8\.26\.\d{4}$/.test(numero)
        if (!isValid || seen.has(numero)) continue
        seen.add(numero)
        newCount++

        const row =
          linkNode.closest('.row') ||
          linkNode.closest('tr') ||
          linkNode.parentElement?.parentElement

        let classe = 'Não informado'
        let assunto = 'Não informado'
        let dataDistribuicao = '-'
        let vara = '-'
        let partes = '-'

        if (row) {
          classe = row.querySelector('.classeProcesso')?.textContent?.trim() || classe
          assunto =
            row.querySelector('.assuntoPrincipalProcesso')?.textContent?.trim() || assunto

          const distEl = row.querySelector('.dataLocalDistribuicaoProcesso')
          if (distEl) {
            const distText = distEl.textContent?.trim() || ''
            if (distText.includes(' - ')) {
              const parts = distText.split(' - ')
              dataDistribuicao = parts[0].trim()
              vara = parts.slice(1).join(' - ').trim()
            } else {
              dataDistribuicao = distText
            }
          }

          const participation: string[] = []
          row.querySelectorAll('.tipoDeParticipacao').forEach((labelEl) => {
            const parentCol = labelEl.parentElement
            if (!parentCol) return
            const labelText = labelEl.textContent?.replace(':', '').trim()
            const nameText = parentCol
              .querySelector('.nomeParte')
              ?.textContent?.replace(/[\n\r\t]+/g, ' ')
              .trim()
            if (nameText) participation.push(`${labelText}: ${nameText}`)
          })
          if (participation.length === 0) {
            row.querySelectorAll('.nomeParte').forEach((el) => {
              const t = el.textContent?.replace(/[\n\r\t]+/g, ' ').trim()
              if (t) participation.push(t)
            })
          }
          if (participation.length > 0) partes = participation.join(' | ')
        }

        results.push({
          numero,
          link: href.startsWith('http') ? href : `https://esaj.tjsp.jus.br${href}`,
          classe,
          assunto,
          vara,
          juiz: '-',
          dataDistribuicao,
          partes
        })
        if (cfg.maxResultados > 0 && results.length >= cfg.maxResultados) break
      }

      cfg.onProgress?.(page, results.length)
      consecutiveEmpty = newCount === 0 ? consecutiveEmpty + 1 : 0
      page++
      await randomDelay(cfg.delayMin, cfg.delayMax)
    } catch (e) {
      console.error('Erro na descoberta CPOPG:', e)
      break
    }
  }

  return cfg.maxResultados > 0 ? results.slice(0, cfg.maxResultados) : results
}
