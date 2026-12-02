// Cliente do Querido Diário (queridodiario.ok.org.br) — menções em diários oficiais municipais.
// Dá CONTAGEM e TRECHOS (texto), não campos estruturados de contrato. O serviço é instável (503
// "no available server"), então cada busca tem retentativas; se cair de vez, sinaliza `instavel`.
import type { DiarioQuery, DiarioMencao, DiarioAmostra } from '../../shared/raiox'
import { fmtCNPJ } from '../../shared/raiox'

const QD = 'https://queridodiario.ok.org.br/api/gazettes'
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
const delay = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

interface Gazette {
  territory_name?: string
  state_code?: string
  date?: string
  excerpts?: string[]
  url?: string
  txt_url?: string
}
interface QDResp {
  total_gazettes?: number
  gazettes?: Gazette[]
}

// Uma busca por termo (frase exata), com retentativas contra 503/5xx/resposta não-JSON.
async function qdBuscar(termo: string, size: number): Promise<{ ok: boolean; total: number; gazettes: Gazette[] }> {
  const qs = new URLSearchParams({ querystring: `"${termo}"`, size: String(size) })
  const MAX = 3
  const TIMEOUT = 12_000
  for (let att = 1; att <= MAX; att++) {
    let res: Response
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT)
    try {
      res = await fetch(`${QD}?${qs.toString()}`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: controller.signal })
      clearTimeout(timer)
    } catch {
      clearTimeout(timer)
      await delay(1000 * att)
      continue
    }
    if (res.status >= 500) {
      await delay(1500 * att)
      continue
    }
    if (!res.ok) return { ok: true, total: 0, gazettes: [] } // 4xx: sem resultado, não é queda
    try {
      const j = (await res.json()) as QDResp
      return { ok: true, total: j.total_gazettes ?? 0, gazettes: j.gazettes ?? [] }
    } catch {
      await delay(1500 * att)
      continue
    }
  }
  return { ok: false, total: 0, gazettes: [] } // esgotou tentativas → serviço instável
}

export async function menoesDiario(q: DiarioQuery): Promise<DiarioMencao> {
  const cnpjDig = (q.cnpj || '').replace(/\D/g, '')
  const termoCnpj = cnpjDig.length === 14 ? fmtCNPJ(cnpjDig) : null
  const termoNome = (q.nome || '').trim() || null

  const vazio: DiarioMencao = {
    termoCnpj, termoNome, totalCnpj: 0, totalNome: 0,
    porMunicipio: [], porUF: [], porAno: [], amostras: [], instavel: false
  }
  if (!termoCnpj && !termoNome) return { ...vazio, erro: 'Sem CNPJ nem nome para buscar.' }

  const rCnpj = termoCnpj ? await qdBuscar(termoCnpj, 100) : { ok: true, total: 0, gazettes: [] }
  const rNome = termoNome ? await qdBuscar(termoNome, 100) : { ok: true, total: 0, gazettes: [] }

  // Se ambas as buscas que deveriam rodar falharam por instabilidade do serviço:
  const tentouCnpj = !!termoCnpj, tentouNome = !!termoNome
  const falhouCnpj = tentouCnpj && !rCnpj.ok
  const falhouNome = tentouNome && !rNome.ok
  if ((tentouCnpj ? falhouCnpj : true) && (tentouNome ? falhouNome : true) && (falhouCnpj || falhouNome)) {
    return { ...vazio, instavel: true, erro: 'O Querido Diário está instável agora (indisponível). Tente novamente em alguns minutos.' }
  }

  // Agrega municípios/UF/ano da UNIÃO dos diários retornados (dedup por url+data).
  const vistos = new Set<string>()
  const mun = new Map<string, number>(), uf = new Map<string, number>(), ano = new Map<string, number>()
  const amostras: DiarioAmostra[] = []
  const add = (g: Gazette): void => {
    const key = (g.url || g.txt_url || '') + '|' + (g.date || '')
    if (vistos.has(key)) return
    vistos.add(key)
    const municipio = g.territory_name || '—'
    const estado = g.state_code || '—'
    mun.set(municipio + '/' + estado, (mun.get(municipio + '/' + estado) ?? 0) + 1)
    uf.set(estado, (uf.get(estado) ?? 0) + 1)
    if (g.date) ano.set(g.date.slice(0, 4), (ano.get(g.date.slice(0, 4)) ?? 0) + 1)
    if (amostras.length < 12 && (g.excerpts?.length || 0) > 0) {
      amostras.push({ data: g.date || '', municipio, uf: estado, trecho: (g.excerpts as string[])[0].slice(0, 320), url: g.url || g.txt_url || '' })
    }
  }
  for (const g of rCnpj.gazettes) add(g)
  for (const g of rNome.gazettes) add(g)

  const toNV = (m: Map<string, number>): { nome: string; n: number }[] =>
    [...m.entries()].map(([nome, n]) => ({ nome, n })).sort((a, b) => b.n - a.n)
  const anoNV = toNV(ano).sort((a, b) => a.nome.localeCompare(b.nome))

  return {
    termoCnpj, termoNome,
    totalCnpj: rCnpj.total, totalNome: rNome.total,
    porMunicipio: toNV(mun).slice(0, 15),
    porUF: toNV(uf),
    porAno: anoNV,
    amostras: amostras.sort((a, b) => b.data.localeCompare(a.data)),
    instavel: falhouCnpj || falhouNome // parcial: uma das buscas caiu
  }
}
