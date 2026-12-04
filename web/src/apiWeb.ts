// Ponte web: implementa no navegador o mesmo `window.api` que o app desktop recebe do Electron.
// As telas (../src/renderer) e o motor de coleta (../src/main/scrapers/cnj.ts) são os MESMOS
// arquivos do app; aqui só muda o transporte:
//  - DJEN e BrasilAPI: chamados direto do navegador (liberam CORS), cada usuário gasta a própria cota.
//  - DataJud: não libera CORS -> passa pela função /api/datajud (Vercel).
//  - BigQuery (rede societária, antecedentes, integridade): função /api/raiox, com a chave só no servidor.
import * as XLSX from 'xlsx'
import { ficha, acoes, analisarExecutados } from '@main/raiox/receitaClient'
import { coletarEntidade } from '@main/scrapers/cnj'
import { makeThemes, renderEntidade, entidadeXlsx } from '@main/cnjReportRender'
import { registrar, baixarRegistro } from './registro'

// ---------- transporte ----------
const nativeFetch = window.fetch.bind(window)
const urlDe = (input: RequestInfo | URL): string => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)

window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = urlDe(input)
  const dj = url.match(/^https:\/\/api-publica\.datajud\.cnj\.jus\.br\/api_publica_([a-z0-9]+)\/_search/)
  if (dj) {
    return nativeFetch('/api/datajud', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tribunal: dj[1], body: JSON.parse(String(init?.body || '{}')) }),
      signal: init?.signal
    })
  }
  // APIs públicas com CORS: sem cabeçalhos extras (User-Agent etc.), para não disparar preflight.
  if (/^https:\/\/(comunicaapi\.pje\.jus\.br|brasilapi\.com\.br)\//.test(url)) {
    return nativeFetch(url, { method: init?.method || 'GET', headers: { Accept: 'application/json' }, signal: init?.signal })
  }
  return nativeFetch(input, init)
}

// ---------- eventos de progresso ----------
type Prog = { message: string; percentage: number }
function canal<T>() {
  const subs = new Set<(e: T) => void>()
  return {
    on: (cb: (e: T) => void) => { subs.add(cb); return () => { subs.delete(cb) } },
    emit: (e: T) => subs.forEach((cb) => cb(e))
  }
}
const cnjProg = canal<Prog>()
const raioxProg = canal<Prog>()

// ---------- BigQuery via função do servidor ----------
async function bq<T>(acao: string, arg?: unknown): Promise<T> {
  const res = await nativeFetch('/api/raiox', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ acao, arg })
  })
  const j = await res.json().catch(() => ({ erro: `Erro ${res.status}` }))
  if (!res.ok) throw new Error(j.erro || `Erro ${res.status}`)
  return j as T
}
let _bqOk: Promise<boolean> | null = null
const bqDisponivel = (): Promise<boolean> =>
  (_bqOk ??= bq<{ ok: boolean }>('status').then((r) => r.ok).catch(() => false))

// Embrulha cada chamada de consulta no registro (o que foi pedido e quando; nunca os dados devolvidos).
function reg<A extends unknown[], R>(nome: string, fn: (...a: A) => Promise<R>): (...a: A) => Promise<R> {
  return async (...a: A) => {
    const t0 = Date.now()
    try {
      const r = await fn(...a)
      registrar({ canal: nome, args: a, ok: true, ms: Date.now() - t0 })
      return r
    } catch (e) {
      registrar({ canal: nome, args: a, ok: false, ms: Date.now() - t0, erro: (e as Error).message })
      throw e
    }
  }
}

// Planilhas geradas nesta sessão: openPath baixa em vez de abrir.
const xlsxUrls = new Set<string>()
const blobUrl = (data: BlobPart, type: string): string => URL.createObjectURL(new Blob([data], { type }))

// Barra de ações inserida no HTML do relatório (some na impressão).
const BARRA = `<div class="no-print" style="position:sticky;top:0;z-index:9;background:#0b4d2f;color:#fff;padding:10px 16px;font:600 13px system-ui;display:flex;gap:12px;align-items:center">
<span style="font-weight:800">Lastro</span><span style="opacity:.8;font-weight:400">· trabalho final DEF5920 (FD-USP) ·</span><span>Relatório pronto.</span><button onclick="window.print()" style="background:#16b866;color:#fff;border:0;border-radius:999px;padding:6px 14px;font-weight:700;cursor:pointer">Salvar em PDF / imprimir</button>
<span style="opacity:.7;font-weight:400">No diálogo, escolha "Salvar como PDF".</span></div>
<style>@media print{.no-print{display:none!important}}</style>`

const api = {
  web: true,

  // ---- jurimetria (DJEN + DataJud) ----
  onCnjProgress: (cb: (e: Prog) => void) => cnjProg.on(cb),
  generateCnjReport: reg('cnj:report', async (o: {
    kind: 'tema' | 'parte' | 'advogado'; theme?: string; query?: string; uf?: string; tribunais?: string[]; ufs?: string[]
    maxProcessos?: number; dataInicio?: string; dataFim?: string; meio?: 'D' | 'E'
  }) => {
    try {
      if (!o.query || !o.query.trim()) return { ok: false, log: 'Informe o termo (tema), o nome da parte ou a OAB/nome do advogado.' }
      const onProgress = (message: string, percentage: number): void => cnjProg.emit({ message, percentage })
      const d = await coletarEntidade({
        tipo: o.kind, query: o.query, uf: o.uf, tribunais: o.tribunais, ufs: o.ufs,
        maxProcessos: Math.min(200, o.maxProcessos || 50), dataInicio: o.dataInicio, dataFim: o.dataFim, meio: o.meio
      }, onProgress)
      if (d.processosDistintos === 0) {
        return {
          ok: false,
          log: d.djenServerErro
            ? 'O DJEN está instável agora e devolveu erro de servidor durante a coleta; nenhuma publicação foi obtida. Isso é do lado do CNJ. Tente de novo em alguns minutos.'
            : 'Nenhuma publicação encontrada no DJEN para esse termo no período. Confira a grafia, a OAB/UF, ou amplie o período.'
        }
      }
      onProgress('Montando o relatório…', 96)
      const themes = makeThemes('', '')
      const html = renderEntidade(d, { ...(themes[o.theme || 'neutro'] || themes.neutro), brand: 'Lastro' }).replace(/<body([^>]*)>/i, `<body$1>${BARRA}`)
      const xlsx = XLSX.write(entidadeXlsx(d), { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
      onProgress('Concluído.', 100)
      const xlsxUrl = blobUrl(xlsx, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      xlsxUrls.add(xlsxUrl)
      return { ok: true, pdf: blobUrl(html, 'text/html'), xlsx: xlsxUrl, log: 'ok' }
    } catch (e) {
      return { ok: false, log: 'Falha ao gerar o relatório: ' + (e as Error).message }
    }
  }),
  openPath: async (p: string) => {
    if (!p.startsWith('blob:')) return
    if (xlsxUrls.has(p)) {
      const a = document.createElement('a')
      a.href = p
      a.download = 'relatorio-jurimetria.xlsx'
      a.click()
    } else {
      window.open(p, '_blank')
    }
  },
  pickFolder: async () => null,

  // ---- Raio-X ----
  onRaioxProgress: (cb: (e: Prog) => void) => raioxProg.on(cb),
  onBasesProgress: (_cb: (e: { message: string; done?: boolean }) => void) => () => {},
  raioxFicha: reg('raiox:ficha', ficha),
  raioxAcoes: reg('raiox:acoes', (q: Parameters<typeof acoes>[0]) =>
    acoes({ ...q, max: Math.min(200, q.max || 50) }, (message, percentage) => raioxProg.emit({ message, percentage }))),
  analisarExecutados: reg('raiox:analisar', (reus: Parameters<typeof analisarExecutados>[0]) =>
    analisarExecutados(reus.slice(0, 20), (message, percentage) => raioxProg.emit({ message, percentage }))),
  raioxRedeDisponivel: bqDisponivel,
  raioxSocioEmpresas: reg('raiox:socioEmpresas', (nome: string) => bq('socioEmpresas', nome)),
  raioxEnderecoEmpresas: reg('raiox:enderecoEmpresas', (q: unknown) => bq('enderecoEmpresas', q)),
  raioxSociosDaEmpresa: reg('raiox:sociosDaEmpresa', (c: string) => bq('sociosDaEmpresa', c)),
  raioxGrupoEconomico: reg('raiox:grupoEconomico', (c: string) => bq('grupoEconomico', c)),
  raioxContagemSocios: reg('raiox:contagemSocios', (n: string[]) => bq('contagemSocios', n)),
  raioxPatrimonio: reg('raiox:patrimonio', (c: string) => bq('patrimonio', c)),
  raioxBens: reg('raiox:bens', (nome: string) => bq('bens', nome)),
  raioxAntecedentes: reg('raiox:antecedentes', (c: string) => bq('antecedentes', c)),
  raioxIntegridade: reg('raiox:integridade', (c: string) => bq('integridade', c)),
  raioxAtualizarBases: async () => ({ ok: false }),

  // ---- governança ----
  abrirRegistro: async () => baixarRegistro(),
  registrarRevisao: async (info: Record<string, unknown>) => {
    registrar({ canal: 'revisao-humana', args: [info], ok: true, ms: 0 })
    return true
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
;(window as any).api = api
