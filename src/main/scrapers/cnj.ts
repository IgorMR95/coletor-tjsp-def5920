// Motor de coleta CNJ — DJEN (Comunicações) + DataJud (Metadados), para o relatório
// alternativo de jurimetria NACIONAL. NÃO substitui a raspagem do e-SAJ; é um motor à parte.
//
// DJEN  (https://comunicaapi.pje.jus.br)  — feed de publicações; TEM nome de parte/advogado;
//        tempo real; nacional; rate limit de 20 req/janela por IP (ler x-ratelimit-remaining).
// DataJud (https://api-publica.datajud.cnj.jus.br) — metadados/movimentos por tribunal
//        (Elasticsearch); NÃO tem nome de parte; defasagem de 2–4 semanas; ~30s por query.
// Chave de junção: numeroProcesso (20 dígitos sem máscara).

export const delay = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, Math.floor(ms)))

const DJEN_BASE = 'https://comunicaapi.pje.jus.br/api/v1/comunicacao'
const DATAJUD_BASE = 'https://api-publica.datajud.cnj.jus.br'
// Chave PÚBLICA publicada pelo CNJ (não é segredo — ver wiki datajud).
const DATAJUD_KEY = 'APIKey cDZHYzlZa0JadVREZDJCendQbXY6SkJlTzNjLV9TRENyQk1RdnFKZGRQdw=='

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

// ---- Vocabulário de movimentos (TPU/CNJ) usados nas métricas ----
export const MOV = {
  distribuicao: 26,
  procedencia: 219,
  procedenciaParte: 221, // TPU: 221 = Procedência em Parte (NÃO 218)
  improcedencia: 220,
  decisaoMerito: 12185,
  acordo: 466, // Homologação de Transação
  extincaoExec: 196,
  transito: 848,
  baixa: 22,
  liminar: 339,
  tutela: 332,
  audiencia: 970
}
const MERITO = [MOV.procedencia, MOV.procedenciaParte, MOV.improcedencia, MOV.decisaoMerito]

// ---- Conjuntos de códigos de movimento (TPU/CNJ), validados na API pública ----
// Sentença de 1º grau (qualquer): mérito + acordo homologado + extinção.
const COD_ACORDO = [466, 14099] // Homologação de Transação / de Acordo em execução
const COD_EXTINCAO = [385, 454, 456, 196] // extinção s/ mérito, indef. inicial, extinção, extinção exec.
const COD_SENTENCA = [...MERITO, ...COD_ACORDO, ...COD_EXTINCAO]
// Resultado de recurso (apelação/agravo): são processos próprios no 2º grau.
const COD_REC_PROVIDO = [237]
const COD_REC_PROVIDO_PARTE = [238]
const COD_REC_NAO_PROVIDO = [239, 12266] // Não-Provimento / Confirmada (mantida)
const COD_REC_NAO_CONHECIDO = [235]
const COD_REC_PREJUDICADO = [230]
const COD_RECURSO_RESULTADO = [
  ...COD_REC_PROVIDO, ...COD_REC_PROVIDO_PARTE, ...COD_REC_NAO_PROVIDO, ...COD_REC_NAO_CONHECIDO, ...COD_REC_PREJUDICADO
]
// Liminar/tutela de urgência (decisão proferida — concedida×negada não é exposto na base pública).
const COD_LIMINAR = [339, 332, 785, 889, 348, 892, 792, 347]
// Execução frustrada / não localização de bens (TPU 276) — validado ao vivo no DataJud (1,5M no TJSP).
const COD_FRUSTRADA = [276]

export interface CnjProgress {
  (msg: string, pct: number): void
}

// ============================ DJEN ============================

export interface DjenAdvogado {
  nome: string
  numero_oab?: string
  uf_oab?: string
}
export interface DjenItem {
  numero_processo: string
  numeroprocessocommascara?: string
  siglaTribunal: string
  tipoComunicacao?: string
  nomeClasse?: string
  data_disponibilizacao?: string
  destinatarios?: { nome: string; polo?: string }[]
  destinatarioadvogados?: { advogado: DjenAdvogado }[]
}

interface DjenParams {
  numeroOab?: string
  ufOab?: string
  nomeParte?: string
  nomeAdvogado?: string
  texto?: string
  meio?: string
  numeroProcesso?: string
  dataDisponibilizacaoInicio?: string
  dataDisponibilizacaoFim?: string
  siglaTribunal?: string
}

// Pagina o DJEN respeitando o rate limit (20/janela). `maxItens` limita o volume p/ o relatório.
// IMPORTANTE: o gateway do DJEN devolve com frequência 5xx (504/502/500) com uma PÁGINA HTML de
// erro (não-JSON). Cada PÁGINA é buscada com retentativas + backoff — sem isso, um único 504
// transitório zerava o relatório inteiro. `serverErro` sinaliza falha do servidor (≠ "sem resultado").
async function djenBuscar(
  params: DjenParams,
  maxItens: number,
  onProgress?: CnjProgress
): Promise<{ items: DjenItem[]; count: number; serverErro: boolean }> {
  const out: DjenItem[] = []
  let count = 0
  let serverErro = false
  const MAX_PAG = Math.max(1, Math.ceil(maxItens / 100))
  const MAX_TENT = 6
  for (let pagina = 1; pagina <= MAX_PAG; pagina++) {
    const qs = new URLSearchParams({
      ...Object.fromEntries(Object.entries(params).filter(([, v]) => v)),
      itensPorPagina: '100',
      pagina: String(pagina)
    })
    // Busca desta página, com retentativas contra 5xx / 429 / resposta não-JSON / rede.
    let data: { count?: number; items?: DjenItem[] } | null = null
    let restante = 99
    let falhaServidor = false
    for (let att = 1; att <= MAX_TENT; att++) {
      let res: Response
      try {
        res = await fetch(`${DJEN_BASE}?${qs.toString()}`, {
          headers: { 'User-Agent': UA, Accept: 'application/json' }
        })
      } catch {
        falhaServidor = true
        onProgress?.(`DJEN: rede instável, tentando de novo (${att}/${MAX_TENT})…`, 8)
        await delay(2500 * att)
        continue
      }
      if (res.status === 429) {
        onProgress?.('DJEN: limite de requisições atingido, aguardando 60s…', 8)
        await delay(60_000)
        continue
      }
      if (res.status >= 500) {
        // Gateway timeout / indisponível — resposta costuma ser HTML. Insistir com backoff.
        falhaServidor = true
        onProgress?.(`DJEN: servidor instável (${res.status}), tentando de novo (${att}/${MAX_TENT})…`, 8)
        await delay(3500 * att)
        continue
      }
      if (!res.ok) return { items: out.slice(0, maxItens), count, serverErro } // 4xx (≠429): não adianta insistir
      restante = Number(res.headers.get('x-ratelimit-remaining') ?? 99)
      try {
        data = (await res.json()) as { count?: number; items?: DjenItem[] }
        falhaServidor = false
        break
      } catch {
        // resposta não-JSON (página de erro do gateway) → tratar como 5xx e insistir
        falhaServidor = true
        onProgress?.(`DJEN: resposta inválida do servidor, tentando de novo (${att}/${MAX_TENT})…`, 8)
        await delay(3500 * att)
        continue
      }
    }
    if (!data) { if (falhaServidor) serverErro = true; break } // esgotou as tentativas desta página
    if (!count) count = data.count ?? 0
    const items = data.items ?? []
    out.push(...items)
    onProgress?.(`DJEN: ${out.length} publicações coletadas…`, Math.min(20, 4 + pagina))
    if (items.length < 100 || out.length >= maxItens) break
    if (restante <= 2) {
      onProgress?.('DJEN: preservando o rate limit, aguardando 60s…', 12)
      await delay(60_000)
    } else {
      await delay(300)
    }
  }
  return { items: out.slice(0, maxItens), count, serverErro }
}

// ============================ DataJud ============================

// Consulta o DataJud com RETENTATIVAS. O DataJud é instável (timeouts, 429, 5xx); sem
// retry, um tribunal que falha some da amostra e a contagem muda a cada execução.
async function datajudSearch(
  tribunal: string,
  body: object,
  timeoutMs = 90_000,
  tentativas = 4
): Promise<Record<string, unknown> | null> {
  for (let att = 1; att <= tentativas; att++) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const res = await fetch(`${DATAJUD_BASE}/api_publica_${tribunal}/_search`, {
        method: 'POST',
        headers: { Authorization: DATAJUD_KEY, 'Content-Type': 'application/json', 'User-Agent': UA },
        body: JSON.stringify(body),
        signal: controller.signal
      })
      clearTimeout(timer)
      if (res.status === 429 || res.status >= 500) { await delay(1500 * att); continue }
      if (!res.ok) return null
      return (await res.json()) as Record<string, unknown>
    } catch {
      clearTimeout(timer)
      await delay(1500 * att)
      continue
    }
  }
  return null
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function hitsTotal(r: any): number {
  return Number(r?.hits?.total?.value ?? 0)
}

export interface DataJudDoc {
  numeroProcesso: string
  tribunal?: string
  grau?: string
  dataAjuizamento?: string
  classe?: { codigo?: number; nome?: string }
  assuntos?: { codigo?: number; nome?: string }[]
  orgaoJulgador?: { nome?: string }
  movimentos?: { codigo: number; nome?: string; dataHora?: string }[]
}

// Busca metadados de vários processos (join vindo do DJEN), em lotes de 50.
// size alto: um mesmo número pode voltar em G1 e G2 (vários docs) — com size baixo a
// resposta truncava e “perdia” processos de forma não-determinística.
async function datajudPorProcessos(tribunal: string, numeros: string[], falhas?: Set<string>): Promise<DataJudDoc[]> {
  const out: DataJudDoc[] = []
  const LOTE = 50
  for (let i = 0; i < numeros.length; i += LOTE) {
    const lote = numeros.slice(i, i + LOTE)
    const r = await datajudSearch(tribunal, {
      size: 1000,
      track_total_hits: true,
      _source: ['numeroProcesso', 'tribunal', 'grau', 'dataAjuizamento', 'classe', 'assuntos', 'orgaoJulgador', 'movimentos.codigo', 'movimentos.nome', 'movimentos.dataHora'],
      query: { terms: { numeroProcesso: lote } }
    })
    if (r === null) falhas?.add(tribunal) // não respondeu nem após as retentativas
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const hits = (r?.hits as any)?.hits ?? []
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const h of hits) out.push(h._source as DataJudDoc)
  }
  return out
}

// Executa tarefas com concorrência limitada (DataJud é lento; paraleliza entre tribunais).
async function pool<T, R>(itens: T[], limite: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const res: R[] = new Array(itens.length)
  let i = 0
  const workers = Array.from({ length: Math.min(limite, itens.length) }, async () => {
    while (i < itens.length) {
      const idx = i++
      res[idx] = await fn(itens[idx])
    }
  })
  await Promise.all(workers)
  return res
}

// ============================ MÉTRICAS ============================

function parseAjuiz(s?: string): Date | null {
  if (!s || s.length < 8) return null
  const y = +s.slice(0, 4), mo = +s.slice(4, 6), d = +s.slice(6, 8)
  const h = +(s.slice(8, 10) || '0'), mi = +(s.slice(10, 12) || '0')
  const dt = new Date(y, mo - 1, d, h, mi)
  return isNaN(dt.getTime()) ? null : dt
}
function primeiroMov(doc: DataJudDoc, codigos: number[]): Date | null {
  const cand = (doc.movimentos ?? [])
    .filter((m) => codigos.includes(m.codigo) && m.dataHora)
    .map((m) => new Date(m.dataHora as string))
    .filter((d) => !isNaN(d.getTime()))
    .sort((a, b) => a.getTime() - b.getTime())
  return cand[0] ?? null
}
function temMov(doc: DataJudDoc, codigos: number[]): boolean {
  return (doc.movimentos ?? []).some((m) => codigos.includes(m.codigo))
}
function diasEntre(a: Date | null, b: Date | null): number | null {
  if (!a || !b) return null
  const d = (b.getTime() - a.getTime()) / 86_400_000
  return d >= 0 ? Math.round(d) : null
}
export interface Percentis { n: number; p25: number; mediana: number; p75: number; p90: number; media: number }
function percentis(vals: number[]): Percentis | null {
  const v = vals.filter((x) => x != null && !isNaN(x)).sort((a, b) => a - b)
  if (!v.length) return null
  const q = (p: number): number => {
    const idx = (v.length - 1) * p
    const lo = Math.floor(idx), hi = Math.ceil(idx)
    return Math.round(v[lo] + (v[hi] - v[lo]) * (idx - lo))
  }
  return { n: v.length, p25: q(0.25), mediana: q(0.5), p75: q(0.75), p90: q(0.9), media: Math.round(v.reduce((a, b) => a + b, 0) / v.length) }
}
export interface FaixaTempo { faixa: string; n: number }
export interface Tempo { rotulo: string; p: Percentis | null; hist: FaixaTempo[] }
const FAIXAS: [number, string][] = [
  [182, 'até 6 meses'], [365, '6 meses a 1 ano'], [730, '1 a 2 anos'],
  [1095, '2 a 3 anos'], [1825, '3 a 5 anos'], [Infinity, 'mais de 5 anos']
]
function histograma(a: number[]): FaixaTempo[] {
  const c = FAIXAS.map(() => 0)
  for (const d of a) for (let i = 0; i < FAIXAS.length; i++) if (d <= FAIXAS[i][0]) { c[i]++; break }
  return FAIXAS.map((f, i) => ({ faixa: f[1], n: c[i] }))
}
function tempoDe(rotulo: string, arr: number[]): Tempo {
  return { rotulo, p: percentis(arr), hist: histograma(arr) }
}
function contar<T>(arr: T[], chave: (t: T) => string | undefined): { nome: string; n: number }[] {
  const m = new Map<string, number>()
  for (const it of arr) {
    const k = chave(it)
    if (!k) continue
    m.set(k, (m.get(k) ?? 0) + 1)
  }
  return [...m.entries()].map(([nome, n]) => ({ nome, n })).sort((a, b) => b.n - a.n)
}
function norm(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim()
}
// ---- Identidade CANÔNICA de advogado ----
// O DJEN devolve o mesmo advogado com grafias diferentes: acento ("SERGIO"/"SÉRGIO") e
// número de OAB ora com UF colada ("SP356244") ora sem ("356244"). Sem normalizar, o mesmo
// profissional vira várias linhas e subconta. Chave = OAB (só dígitos)/UF; senão o nome sem acento.
function advKeyOf(a: DjenAdvogado): string {
  const oab = (a.numero_oab || '').replace(/\D/g, '')
  const uf = (a.uf_oab || '').toUpperCase()
  return oab ? `OAB:${oab}/${uf}` : `NOME:${norm(a.nome || '')}`
}
function advLabelOf(a: DjenAdvogado): string {
  const oab = (a.numero_oab || '').replace(/\D/g, '')
  return (a.nome || '') + (a.uf_oab ? ` (${oab}/${a.uf_oab})` : '')
}

// ---- Análise de LADOS (polo) a partir do DJEN ----
// Heurística: numa mesma publicação, os advogados listados estão do lado das partes
// daquela publicação (é a intimação daquela parte). Assim inferimos o polo do advogado.
const OPP: Record<string, string> = { A: 'P', P: 'A' }
function modaPolo(polos: (string | undefined)[]): string | undefined {
  const c = new Map<string, number>()
  for (const p of polos) if (p) c.set(p, (c.get(p) ?? 0) + 1)
  let best: string | undefined, bn = 0
  for (const [k, v] of c) if (v > bn) { bn = v; best = k }
  return best
}
interface LadoProc { parts: Map<string, string | undefined>; advs: Map<string, string | undefined>; label: Map<string, string> }
export function ladosPorProcesso(items: DjenItem[]): Map<string, LadoProc> {
  const m = new Map<string, LadoProc>()
  for (const it of items) {
    if (!it.numero_processo) continue
    let e = m.get(it.numero_processo)
    if (!e) { e = { parts: new Map(), advs: new Map(), label: new Map() }; m.set(it.numero_processo, e) }
    const poloCom = modaPolo((it.destinatarios ?? []).map((d) => d.polo))
    for (const d of it.destinatarios ?? []) {
      if (!d.nome) continue
      const k = norm(d.nome)
      if (!e.parts.has(k) || d.polo) e.parts.set(k, d.polo || poloCom)
      e.label.set(k, d.nome)
    }
    for (const a of it.destinatarioadvogados ?? []) {
      const nome = a.advogado?.nome; if (!nome) continue
      const k = advKeyOf(a.advogado) // canônica (OAB dígitos/UF; senão nome sem acento)
      if (!e.advs.has(k)) e.advs.set(k, poloCom)
      if (!e.label.has(k)) e.label.set(k, advLabelOf(a.advogado))
    }
  }
  return m
}

export interface LadosEntidade {
  contraAlvoPartes: { nome: string; n: number }[]
  aliadosPartes: { nome: string; n: number }[]
  contraAlvoAdvs: { nome: string; n: number }[]
  ganhaContraAdvs: { nome: string; n: number }[]
  perdeContraAdvs: { nome: string; n: number }[]
  quemProcessaAlvo: { nome: string; n: number }[]
  alvoProcessaQuem: { nome: string; n: number }[]
}
function analisarLadosEntidade(
  items: DjenItem[], kind: 'advogado' | 'parte', query: string, porOab: boolean, docByNum: Map<string, DataJudDoc>
): LadosEntidade {
  const lados = ladosPorProcesso(items)
  const alvoNorm = norm(query)
  const oabTag = `(${query.replace(/\D/g, '')}/`
  const ehAlvoAdv = (lab: string): boolean => (porOab ? lab.includes(oabTag) : norm(lab).includes(alvoNorm))
  // Acumula, por entidade (chave canônica), quantas vezes aparece do MESMO lado do alvo
  // (same) e do lado OPOSTO (opp). A classificação final usa o lado PREDOMINANTE — assim o
  // advogado do próprio alvo (quase sempre "same") não é confundido com adversário por ruído
  // de polo do DJEN, que é one-sided.
  interface Ag { same: number; opp: number; won: number; lost: number; sueAlvo: number; alvoSue: number; label: string }
  const partAg = new Map<string, Ag>(), advAg = new Map<string, Ag>()
  const bump = (m: Map<string, Ag>, k: string, lab: string): Ag => {
    let e = m.get(k); if (!e) { e = { same: 0, opp: 0, won: 0, lost: 0, sueAlvo: 0, alvoSue: 0, label: lab }; m.set(k, e) } return e
  }
  for (const [numero, e] of lados) {
    let alvoPolo: string | undefined
    if (kind === 'parte') { for (const [k, p] of e.parts) if (k.includes(alvoNorm)) { alvoPolo = p; break } }
    else { for (const [k, p] of e.advs) if (ehAlvoAdv(e.label.get(k) || '')) { alvoPolo = p; break } }
    if (!alvoPolo || !(alvoPolo in OPP)) continue
    const opp = OPP[alvoPolo]
    const doc = docByNum.get(numero)
    const proced = doc ? temMov(doc, [MOV.procedencia, MOV.procedenciaParte]) : false
    const improc = doc ? temMov(doc, [MOV.improcedencia]) : false
    const won = (alvoPolo === 'A' && proced) || (alvoPolo === 'P' && improc)
    const lost = (alvoPolo === 'A' && improc) || (alvoPolo === 'P' && proced)
    for (const [k, p] of e.parts) {
      if (k.includes(alvoNorm)) continue
      const ag = bump(partAg, k, e.label.get(k) || k)
      if (p === opp) { ag.opp++; if (alvoPolo === 'P') ag.sueAlvo++; else ag.alvoSue++ }
      else if (p === alvoPolo) ag.same++
    }
    for (const [k, p] of e.advs) {
      const lab = e.label.get(k) || k
      if (kind === 'advogado' && ehAlvoAdv(lab)) continue
      const ag = bump(advAg, k, lab)
      if (p === opp) { ag.opp++; if (won) ag.won++; if (lost) ag.lost++ }
      else if (p === alvoPolo) ag.same++
    }
  }
  // Adversário DE VERDADE = aparece contra o alvo em pelo menos o DOBRO das vezes que aparece a
  // favor. Como o polo do DJEN é one-sided e ruidoso, o advogado do próprio alvo cai ~metade/metade
  // (same≈opp) — a margem 2× o exclui dos adversários. Aliado = aparece mais (ou igual) a favor.
  const adversarios = (m: Map<string, Ag>): Ag[] => [...m.values()].filter((a) => a.opp > 0 && a.opp >= 2 * a.same)
  const aliados = (m: Map<string, Ag>): Ag[] => [...m.values()].filter((a) => a.same > 0 && a.same >= a.opp)
  const rank = (arr: Ag[], val: (a: Ag) => number): { nome: string; n: number }[] =>
    arr.map((a) => ({ nome: a.label, n: val(a) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 12)
  const advAdv = adversarios(advAg), partAdv = adversarios(partAg)
  return {
    contraAlvoPartes: rank(partAdv, (a) => a.opp),
    aliadosPartes: rank(aliados(partAg), (a) => a.same),
    contraAlvoAdvs: rank(advAdv, (a) => a.opp),
    ganhaContraAdvs: rank(advAdv, (a) => a.won),
    perdeContraAdvs: rank(advAdv, (a) => a.lost),
    quemProcessaAlvo: rank(partAdv, (a) => a.sueAlvo),
    alvoProcessaQuem: rank(partAdv, (a) => a.alvoSue)
  }
}

// Métricas de desfecho/tempo a partir dos docs DataJud (join).
function metricasDataJud(docs: DataJudDoc[]): {
  desfechos: { nome: string; codigo: number; n: number }[]
  comDesfecho: number
  tempos: Tempo[]
  volAno: { nome: string; n: number }[]
  porGrau: { nome: string; n: number }[]
} {
  const cont = (cods: number[]): number => docs.filter((d) => temMov(d, cods)).length
  const desfechos = [
    { nome: 'Acordo (homologação de transação)', codigo: MOV.acordo, n: cont([MOV.acordo]) },
    { nome: 'Procedência', codigo: MOV.procedencia, n: cont([MOV.procedencia]) },
    { nome: 'Procedência em parte', codigo: MOV.procedenciaParte, n: cont([MOV.procedenciaParte]) },
    { nome: 'Improcedência', codigo: MOV.improcedencia, n: cont([MOV.improcedencia]) },
    { nome: 'Extinção da execução/cumprimento', codigo: MOV.extincaoExec, n: cont([MOV.extincaoExec]) },
    { nome: 'Trânsito em julgado', codigo: MOV.transito, n: cont([MOV.transito]) },
    { nome: 'Baixa definitiva', codigo: MOV.baixa, n: cont([MOV.baixa]) }
  ]
  const comDesfecho = docs.filter((d) => temMov(d, [...MERITO, MOV.acordo, MOV.extincaoExec])).length
  const tSent: number[] = [], tAcordo: number[] = [], tCiclo: number[] = [], tLim: number[] = []
  for (const d of docs) {
    const aj = parseAjuiz(d.dataAjuizamento)
    const s = diasEntre(aj, primeiroMov(d, MERITO)); if (s != null) tSent.push(s)
    const ac = diasEntre(aj, primeiroMov(d, [MOV.acordo])); if (ac != null) tAcordo.push(ac)
    const ci = diasEntre(aj, primeiroMov(d, [MOV.baixa])); if (ci != null) tCiclo.push(ci)
    const li = diasEntre(aj, primeiroMov(d, [MOV.liminar, MOV.tutela])); if (li != null) tLim.push(li)
  }
  const tempos: Tempo[] = [
    tempoDe('Do início até a liminar/tutela', tLim),
    tempoDe('Do início até a sentença', tSent),
    tempoDe('Do início até o acordo', tAcordo),
    tempoDe('Do início até o fim do processo (baixa)', tCiclo)
  ]
  // volume por ano de ajuizamento (bucket no cliente — nunca date_histogram nesse campo)
  const anos = new Map<string, number>()
  for (const d of docs) { const a = parseAjuiz(d.dataAjuizamento); if (a) { const y = String(a.getFullYear()); anos.set(y, (anos.get(y) ?? 0) + 1) } }
  const volAno = [...anos.entries()].map(([nome, n]) => ({ nome, n })).sort((a, b) => a.nome.localeCompare(b.nome))
  const porGrau = contar(docs, (d) => d.grau)
  return { desfechos, comDesfecho, tempos, volAno, porGrau }
}

// ============================ VISÃO POR PROCESSO ============================
// Tudo daqui em diante conta por PROCESSO (numeroProcesso), não por publicação/menção
// nem por doc (um mesmo processo pode voltar do DataJud em G1 e G2). Mesclamos os
// movimentos de todos os docs do mesmo número.

type NaturezaProc = 'originario' | 'apelacao' | 'agravo'
interface ProcInfo {
  numero: string
  tribunalSigla: string // ex.: TJSP
  uf: string | null
  natureza: NaturezaProc
  classe?: string
  assuntos: string[]
  orgaos: string[]
  ajuiz: Date | null
  movCods: Set<number>
  movDatas: Map<number, Date> // primeira data por código
}
function naturezaDe(classe?: string): NaturezaProc {
  const c = norm(classe || '')
  if (/AGRAVO DE INSTRUMENTO/.test(c)) return 'agravo'
  if (/APELA|RECURSO INOMINADO/.test(c)) return 'apelacao'
  return 'originario'
}
function ufDaSigla(sig: string): string | null {
  const s = sig.toUpperCase()
  if (s === 'TJDFT') return 'DF'
  return s.startsWith('TJ') ? s.slice(2, 4) : null
}
function agruparProcessos(docs: DataJudDoc[]): ProcInfo[] {
  const m = new Map<string, ProcInfo>()
  for (const d of docs) {
    const num = d.numeroProcesso
    if (!num) continue
    let p = m.get(num)
    if (!p) {
      const sig = (d.tribunal || '').toUpperCase()
      p = { numero: num, tribunalSigla: sig, uf: ufDaSigla(sig), natureza: naturezaDe(d.classe?.nome), classe: d.classe?.nome, assuntos: [], orgaos: [], ajuiz: null, movCods: new Set(), movDatas: new Map() }
      m.set(num, p)
    }
    // natureza: um doc de recurso “vence” (define a natureza do número)
    const nd = naturezaDe(d.classe?.nome)
    if (nd !== 'originario') { p.natureza = nd; p.classe = d.classe?.nome }
    const aj = parseAjuiz(d.dataAjuizamento)
    if (aj && (!p.ajuiz || aj < p.ajuiz)) p.ajuiz = aj
    for (const a of d.assuntos ?? []) if (a.nome && !p.assuntos.includes(a.nome)) p.assuntos.push(a.nome)
    const org = d.orgaoJulgador?.nome; if (org && !p.orgaos.includes(org)) p.orgaos.push(org)
    for (const mv of d.movimentos ?? []) {
      p.movCods.add(mv.codigo)
      if (mv.dataHora) {
        const dt = new Date(mv.dataHora)
        if (!isNaN(dt.getTime())) { const prev = p.movDatas.get(mv.codigo); if (!prev || dt < prev) p.movDatas.set(mv.codigo, dt) }
      }
    }
  }
  return [...m.values()]
}
const pHas = (p: ProcInfo, cods: number[]): boolean => cods.some((c) => p.movCods.has(c))
function pPrimeira(p: ProcInfo, cods: number[]): Date | null {
  let best: Date | null = null
  for (const c of cods) { const d = p.movDatas.get(c); if (d && (!best || d < best)) best = d }
  return best
}
function pDias(p: ProcInfo, cods: number[]): number | null {
  return diasEntre(p.ajuiz, pPrimeira(p, cods))
}

export interface ResultadoBar { nome: string; n: number }
export interface Funil {
  originariosN: number
  sentenciadosN: number
  resultadoSentenca: ResultadoBar[]
  tempoSentenca: Tempo
  recursoN: number
  resultadoRecurso: ResultadoBar[]
  tempoRecurso: Tempo
  agravoN: number
  resultadoAgravo: ResultadoBar[]
  tempoAgravo: Tempo
  liminarN: number
  tempoLiminar: Tempo
}
function resultadoRecursoDe(procs: ProcInfo[]): ResultadoBar[] {
  const c = (cods: number[]): number => procs.filter((p) => pHas(p, cods)).length
  return [
    { nome: 'Provido', n: c(COD_REC_PROVIDO) },
    { nome: 'Provido em parte', n: c(COD_REC_PROVIDO_PARTE) },
    { nome: 'Não provido / mantida', n: c(COD_REC_NAO_PROVIDO) },
    { nome: 'Não conhecido', n: c(COD_REC_NAO_CONHECIDO) },
    { nome: 'Prejudicado', n: c(COD_REC_PREJUDICADO) }
  ].filter((x) => x.n > 0)
}
function tempoRecursoDe(procs: ProcInfo[], rotulo: string): Tempo {
  const arr: number[] = []
  for (const p of procs) { const d = pDias(p, COD_RECURSO_RESULTADO); if (d != null) arr.push(d) }
  return tempoDe(rotulo, arr)
}
function calcFunil(procs: ProcInfo[]): Funil {
  const orig = procs.filter((p) => p.natureza === 'originario')
  const apel = procs.filter((p) => p.natureza === 'apelacao')
  const agr = procs.filter((p) => p.natureza === 'agravo')
  const sentenciados = orig.filter((p) => pHas(p, COD_SENTENCA))
  const cOrig = (cods: number[]): number => orig.filter((p) => pHas(p, cods)).length
  const resultadoSentenca: ResultadoBar[] = [
    { nome: 'Procedente', n: cOrig([MOV.procedencia]) },
    { nome: 'Procedente em parte', n: cOrig([MOV.procedenciaParte]) },
    { nome: 'Improcedente', n: cOrig([MOV.improcedencia]) },
    { nome: 'Acordo homologado', n: cOrig(COD_ACORDO) },
    { nome: 'Extinto (sem análise do mérito)', n: cOrig(COD_EXTINCAO) }
  ].filter((x) => x.n > 0)
  const tSent: number[] = []
  for (const p of sentenciados) { const d = pDias(p, COD_SENTENCA); if (d != null) tSent.push(d) }
  const tLim: number[] = []
  for (const p of orig) { const d = pDias(p, COD_LIMINAR); if (d != null) tLim.push(d) }
  return {
    originariosN: orig.length,
    sentenciadosN: sentenciados.length,
    resultadoSentenca,
    tempoSentenca: tempoDe('Entre a inicial e a sentença (casos com sentença)', tSent),
    recursoN: apel.length,
    resultadoRecurso: resultadoRecursoDe(apel),
    tempoRecurso: tempoRecursoDe(apel, 'Entre a interposição e o julgamento do recurso'),
    agravoN: agr.length,
    resultadoAgravo: resultadoRecursoDe(agr),
    tempoAgravo: tempoRecursoDe(agr, 'Entre a interposição e o julgamento do agravo'),
    liminarN: orig.filter((p) => pHas(p, COD_LIMINAR)).length,
    tempoLiminar: tempoDe('Entre a inicial e a decisão da liminar/tutela', tLim)
  }
}
export interface Composicao { porClasse: ResultadoBar[]; porAssunto: ResultadoBar[] }
function composicaoDe(procs: ProcInfo[]): Composicao {
  return {
    porClasse: contar(procs, (p) => p.classe).slice(0, 12),
    porAssunto: contar(procs.flatMap((p) => p.assuntos.map((a) => ({ a }))), (x) => x.a).slice(0, 12)
  }
}
export interface TribunalBloco {
  sigla: string // TJSP
  uf: string | null
  total: number
  composicao: Composicao
  funil: Funil
}

// ============================ PIPELINE ENTIDADE (carteira / perfil) ============================

export interface UFMapa {
  uf: string
  total: number
  procRate: number | null
  improcRate: number | null
  acordoRate: number | null
  tempoSentenca: number | null
  tempoLiminar: number | null
}
export interface RedeTribunal {
  sigla: string
  uf: string | null
  lados: LadosEntidade
  partesAutoras: ResultadoBar[]
  partesRes: ResultadoBar[]
  advogadosTema: ResultadoBar[]
}
// Casos em que uma das partes litiga SEM advogado (jus postulandi — típico de Juizado
// Especial). Aproximação: um polo com parte(s) e nenhum advogado nas publicações coletadas.
export interface SemAdvogado {
  totalProcessos: number
  autorSemAdv: number
  reuSemAdv: number
  ambosSemAdv: number
  pctCarteira: number
  porClasse: ResultadoBar[]
  porAssunto: ResultadoBar[]
  porTribunal: ResultadoBar[]
  porUF: ResultadoBar[]
  partes: ResultadoBar[]
}
// Um CAPÍTULO do relatório: mesma bateria de gráficos, computada sobre um recorte de
// processos (todos / só como autor / só como réu). Tudo por PROCESSO.
export interface CapituloRelatorio {
  rotulo: string
  descricao: string
  totalProcessos: number
  porTribunalProc: ResultadoBar[]
  porGrau: ResultadoBar[]
  porPolo: ResultadoBar[]
  volAno: ResultadoBar[]
  ufsMapa: UFMapa[]
  composicao: Composicao
  tribunais: TribunalBloco[]
  funil: Funil
  redeLados: LadosEntidade
  partesAutoras: ResultadoBar[]
  partesRes: ResultadoBar[]
  advogadosTema: ResultadoBar[]
  redePorTribunal: RedeTribunal[]
  semAdvogado: SemAdvogado
}
// Uma linha da planilha "Processos" (1 por processo distinto, sem duplicados).
export interface ProcRow {
  numero: string
  tribunal: string
  uf: string
  grau: string
  classe: string
  orgaoJulgador: string
  comarca: string
  parteAutora: string
  parteRe: string
  advogados: string
  momento: string
  teveLiminar: string
  teveSentenca: string
  resultadoSentenca: string
  teveRecurso: string
  resultadoRecurso: string
  teveAgravo: string
  teveAcordo: string
  transitoEmJulgado: string
  anoAjuizamento: string
}
// Detalhe por PROCESSO (casados no DataJud) — consumido pelo Raio-X para cards por tipo, flags de
// movimento e filtro por UF. ADITIVO: não altera nada do relatório do Coletor.
export interface ProcDetalhe {
  numero: string
  tribunal: string
  uf: string | null
  natureza: 'originario' | 'apelacao' | 'agravo'
  classe: string
  assuntos: string[]
  ano: number | null
  polo: 'A' | 'P' | null
  frustrada: boolean
  acordo: boolean
  sentenca: boolean
  procedente: boolean
  procedenteParte: boolean
  improcedente: boolean
  extinto: boolean
  transito: boolean
  liminar: boolean
  recurso: boolean
  agravo: boolean
}
export interface RelatorioEntidade {
  kind: 'advogado' | 'parte' | 'tema'
  alvo: string
  geradoEm: string
  djenTotalComunicacoes: number
  djenCountBruto: number
  processosDistintos: number
  processosCasados: number
  coberturaJoin: number
  djenServerErro: boolean // o gateway do DJEN falhou (5xx) durante a coleta — resultado pode estar incompleto
  datajudFalhas: string[] // tribunais cujo DataJud não respondeu nem na segunda passada
  porTribunal: { nome: string; n: number }[]
  porPolo: { nome: string; n: number }[]
  tiposComunicacao: { nome: string; n: number }[]
  porClasse: { nome: string; n: number }[]
  porAssunto: { nome: string; n: number }[]
  contrapartes: { nome: string; n: number }[]
  advogadosAdversos: { nome: string; n: number }[]
  advogadosMaisAtuantes: { nome: string; n: number }[]
  advogadosResultado: { nome: string; casos: number; procedencia: number; acordo: number; improcedencia: number }[]
  lados: LadosEntidade
  partesAutoras: { nome: string; n: number }[]
  partesRes: { nome: string; n: number }[]
  advogadosTema: { nome: string; n: number }[]
  ufsMapa: UFMapa[]
  camaras: { nome: string; n: number }[]
  desfechos: { nome: string; codigo: number; n: number }[]
  comDesfecho: number
  tempos: Tempo[]
  volAno: { nome: string; n: number }[]
  porGrau: { nome: string; n: number }[]
  // ---- visão por PROCESSO (nova) ----
  processosOriginarios: number
  funilGeral: Funil
  composicaoGeral: Composicao
  tribunais: TribunalBloco[] // por tribunal analisado
  redePorTribunal: { sigla: string; uf: string | null; lados: LadosEntidade; partesAutoras: ResultadoBar[]; partesRes: ResultadoBar[]; advogadosTema: ResultadoBar[] }[]
  partesAdversarias: { nome: string; n: number }[] // contado por processo
  advogadosAdversariosProc: { nome: string; n: number }[] // contado por processo
  processosDetalhe: ProcDetalhe[] // ADITIVO (Raio-X): 1 por processo casado no DataJud
  // ---- capítulos por polo (Geral / Como autor / Como réu). tema = só [Geral] ----
  capitulos: CapituloRelatorio[]
  listaProcessos: ProcRow[] // planilha: 1 linha por processo distinto
}

const POLO_NOME: Record<string, string> = { A: 'Ativo', P: 'Passivo', T: 'Terceiro', D: 'Outros' }

// ---- helpers de módulo (reusados por capítulo: geral / autor / réu) ----
const LADOS_VAZIO: LadosEntidade = { contraAlvoPartes: [], aliadosPartes: [], contraAlvoAdvs: [], ganhaContraAdvs: [], perdeContraAdvs: [], quemProcessaAlvo: [], alvoProcessaQuem: [] }
const topG = (mm: Map<string, number>): ResultadoBar[] => [...mm.entries()].map(([nome, n]) => ({ nome, n })).sort((a, b) => b.n - a.n).slice(0, 12)
function globaisDe(its: DjenItem[]): { aut: ResultadoBar[]; reu: ResultadoBar[]; adv: ResultadoBar[] } {
  const lp = ladosPorProcesso(its)
  // agrega por CHAVE canônica (não pelo label), guardando um label p/ exibição — senão o mesmo
  // advogado/parte com grafia variável vira linhas separadas.
  const aut = new Map<string, { n: number; lab: string }>(), reu = new Map<string, { n: number; lab: string }>(), adv = new Map<string, { n: number; lab: string }>()
  const bump = (m: Map<string, { n: number; lab: string }>, k: string, lab: string): void => { const e = m.get(k); if (e) e.n++; else m.set(k, { n: 1, lab }) }
  for (const [, e] of lp) {
    for (const [k, p] of e.parts) { const lab = e.label.get(k) || k; if (p === 'A') bump(aut, k, lab); else if (p === 'P') bump(reu, k, lab) }
    for (const [k] of e.advs) bump(adv, k, e.label.get(k) || k)
  }
  const topM = (m: Map<string, { n: number; lab: string }>): ResultadoBar[] => [...m.values()].map((e) => ({ nome: e.lab, n: e.n })).sort((a, b) => b.n - a.n).slice(0, 12)
  return { aut: topM(aut), reu: topM(reu), adv: topM(adv) }
}
// Lista completa de processos (1 linha por número distinto), combinando DataJud (movimentos,
// classe, órgão) com DJEN (partes/advogados). Sem duplicados.
function momentoDe(p: ProcInfo): string {
  if (p.natureza !== 'originario') return 'Recurso / 2º grau'
  if (pHas(p, [MOV.transito])) return 'Transitado em julgado'
  if (pHas(p, COD_SENTENCA)) return 'Sentenciado (1º grau)'
  if (pHas(p, COD_LIMINAR)) return 'Com liminar/tutela'
  if (pHas(p, [MOV.distribuicao]) || p.movCods.size) return 'Em andamento'
  return 'Em andamento'
}
function resultadoSentencaLabel(p: ProcInfo): string {
  const r: string[] = []
  if (p.movCods.has(MOV.procedencia)) r.push('Procedente')
  if (p.movCods.has(MOV.procedenciaParte)) r.push('Procedente em parte')
  if (p.movCods.has(MOV.improcedencia)) r.push('Improcedente')
  if (pHas(p, COD_ACORDO)) r.push('Acordo homologado')
  if (pHas(p, COD_EXTINCAO)) r.push('Extinto (sem mérito)')
  return r.join('; ')
}
function resultadoRecursoLabel(p: ProcInfo): string {
  const r: string[] = []
  if (pHas(p, COD_REC_PROVIDO)) r.push('Provido')
  if (pHas(p, COD_REC_PROVIDO_PARTE)) r.push('Provido em parte')
  if (pHas(p, COD_REC_NAO_PROVIDO)) r.push('Não provido / mantida')
  if (pHas(p, COD_REC_NAO_CONHECIDO)) r.push('Não conhecido')
  if (pHas(p, COD_REC_PREJUDICADO)) r.push('Prejudicado')
  return r.join('; ')
}
function comarcaDe(orgao: string): string {
  const m = orgao.match(/(?:Comarca|Foro|Regi[ãa]o|Se[çc][ãa]o|Subse[çc][ãa]o)\s+(?:Judici[áa]ria\s+)?(?:de\s+|da\s+|do\s+)?([^-–—]+)/i)
  return m ? m[1].trim() : ''
}
// ADITIVO (Raio-X): detalhe por processo casado (natureza, classe, assuntos, UF, flags de movimento).
function montarProcessosDetalhe(procs: ProcInfo[], poloMap: Map<string, 'A' | 'P'>): ProcDetalhe[] {
  return procs.map((p) => ({
    numero: p.numero,
    tribunal: p.tribunalSigla,
    uf: p.uf,
    natureza: p.natureza,
    classe: p.classe || '',
    assuntos: p.assuntos,
    ano: p.ajuiz ? p.ajuiz.getFullYear() : null,
    polo: poloMap.get(p.numero) ?? null,
    frustrada: pHas(p, COD_FRUSTRADA),
    acordo: pHas(p, COD_ACORDO),
    sentenca: p.natureza === 'originario' && pHas(p, COD_SENTENCA),
    procedente: p.movCods.has(MOV.procedencia),
    procedenteParte: p.movCods.has(MOV.procedenciaParte),
    improcedente: p.movCods.has(MOV.improcedencia),
    extinto: pHas(p, COD_EXTINCAO),
    transito: pHas(p, [MOV.transito]),
    liminar: pHas(p, COD_LIMINAR),
    recurso: p.natureza === 'apelacao' || pHas(p, COD_RECURSO_RESULTADO),
    agravo: p.natureza === 'agravo'
  }))
}
function montarListaProcessos(procs: ProcInfo[], items: DjenItem[]): ProcRow[] {
  const lados = ladosPorProcesso(items)
  const sigByNum = new Map<string, string>()
  for (const it of items) if (it.numero_processo && it.siglaTribunal && !sigByNum.has(it.numero_processo)) sigByNum.set(it.numero_processo, it.siglaTribunal.toUpperCase())
  const procByNum = new Map(procs.map((p) => [p.numero, p]))
  const nums = new Set<string>([...procByNum.keys(), ...lados.keys()])
  const rows: ProcRow[] = []
  const sn = (b: boolean): string => (b ? 'Sim' : 'Não')
  for (const numero of nums) {
    const p = procByNum.get(numero)
    const ld = lados.get(numero)
    const autoras: string[] = [], reus: string[] = [], advs: string[] = []
    if (ld) {
      for (const [k, pol] of ld.parts) { const lab = ld.label.get(k) || k; if (pol === 'A') autoras.push(lab); else if (pol === 'P') reus.push(lab) }
      for (const [k] of ld.advs) advs.push(ld.label.get(k) || k)
    }
    const sig = p?.tribunalSigla || sigByNum.get(numero) || ''
    const orgao = p?.orgaos[0] || ''
    rows.push({
      numero,
      tribunal: sig,
      uf: (p?.uf || ufDaSigla(sig) || '') as string,
      grau: p ? (p.natureza === 'originario' ? '1º grau (originário)' : p.natureza === 'apelacao' ? 'Apelação/recurso' : 'Agravo de instrumento') : '',
      classe: p?.classe || '',
      orgaoJulgador: p?.orgaos.join(' | ') || '',
      comarca: comarcaDe(orgao),
      parteAutora: autoras.join('; '),
      parteRe: reus.join('; '),
      advogados: advs.join('; '),
      momento: p ? momentoDe(p) : 'Sem dados no DataJud',
      teveLiminar: p ? sn(pHas(p, COD_LIMINAR)) : '',
      teveSentenca: p ? sn(p.natureza === 'originario' && pHas(p, COD_SENTENCA)) : '',
      resultadoSentenca: p ? resultadoSentencaLabel(p) : '',
      teveRecurso: p ? sn(p.natureza === 'apelacao' || pHas(p, COD_RECURSO_RESULTADO)) : '',
      resultadoRecurso: p ? resultadoRecursoLabel(p) : '',
      teveAgravo: p ? sn(p.natureza === 'agravo') : '',
      teveAcordo: p ? sn(pHas(p, COD_ACORDO)) : '',
      transitoEmJulgado: p ? sn(pHas(p, [MOV.transito])) : '',
      anoAjuizamento: p?.ajuiz ? String(p.ajuiz.getFullYear()) : ''
    })
  }
  rows.sort((a, b) => a.tribunal.localeCompare(b.tribunal) || a.numero.localeCompare(b.numero))
  return rows
}
// Casos com parte SEM advogado (por processo). Usa os dois lados (DJEN enriquecido):
// um polo tem parte(s) e nenhum advogado → aquela parte litiga sem advogado.
function analisarSemAdvogado(its: DjenItem[], procByNum: Map<string, ProcInfo>): SemAdvogado {
  const lados = ladosPorProcesso(its)
  const sigByNum = new Map<string, string>()
  for (const it of its) if (it.numero_processo && it.siglaTribunal && !sigByNum.has(it.numero_processo)) sigByNum.set(it.numero_processo, it.siglaTribunal.toUpperCase())
  let total = 0, autorSem = 0, reuSem = 0, ambos = 0
  const cls = new Map<string, number>(), ass = new Map<string, number>(), trib = new Map<string, number>(), uf = new Map<string, number>(), partesM = new Map<string, number>()
  const inc = (mm: Map<string, number>, k?: string): void => { if (k) mm.set(k, (mm.get(k) ?? 0) + 1) }
  for (const [numero, e] of lados) {
    let pa = 0, pp = 0, aa = 0, ap = 0
    for (const [, p] of e.parts) { if (p === 'A') pa++; else if (p === 'P') pp++ }
    for (const [, p] of e.advs) { if (p === 'A') aa++; else if (p === 'P') ap++ }
    const aSem = pa > 0 && aa === 0
    const pSem = pp > 0 && ap === 0
    if (!aSem && !pSem) continue
    total++
    if (aSem) autorSem++
    if (pSem) reuSem++
    if (aSem && pSem) ambos++
    const pi = procByNum.get(numero)
    if (pi) { inc(cls, pi.classe); for (const a of pi.assuntos) inc(ass, a) }
    const sig = pi?.tribunalSigla || sigByNum.get(numero)
    if (sig) { inc(trib, sig); const u = ufDaSigla(sig); if (u) inc(uf, u) }
    for (const [k, p] of e.parts) { const lab = e.label.get(k) || k; if ((p === 'A' && aSem) || (p === 'P' && pSem)) inc(partesM, lab) }
  }
  return {
    totalProcessos: total, autorSemAdv: autorSem, reuSemAdv: reuSem, ambosSemAdv: ambos,
    pctCarteira: lados.size ? Math.round((total / lados.size) * 100) : 0,
    porClasse: topG(cls), porAssunto: topG(ass), porTribunal: topG(trib), porUF: topG(uf), partes: topG(partesM)
  }
}
// Polo do ALVO por processo (A/P), inferido do DJEN — base da separação autor × réu.
function poloDoAlvoPorProcesso(its: DjenItem[], kind: 'advogado' | 'parte' | 'tema', query: string, porOab: boolean): Map<string, 'A' | 'P'> {
  const lados = ladosPorProcesso(its)
  const alvoNorm = norm(query)
  const oabTag = `(${query.replace(/\D/g, '')}/`
  const ehAlvoAdv = (lab: string): boolean => (porOab ? lab.includes(oabTag) : norm(lab).includes(alvoNorm))
  const m = new Map<string, 'A' | 'P'>()
  for (const [numero, e] of lados) {
    let ap: string | undefined
    if (kind === 'parte') { for (const [k, p] of e.parts) if (k.includes(alvoNorm)) { ap = p; break } }
    else { for (const [k, p] of e.advs) if (ehAlvoAdv(e.label.get(k) || '')) { ap = p; break } }
    if (ap === 'A' || ap === 'P') m.set(numero, ap)
  }
  return m
}
function ufMapaDe(procsSub: ProcInfo[]): UFMapa[] {
  const medU = (a: number[]): number | null => percentis(a)?.mediana ?? null
  const ufAgg = new Map<string, { total: number; proc: number; improc: number; acordo: number; sent: number[]; lim: number[] }>()
  for (const p of procsSub) {
    if (!p.uf) continue
    let e = ufAgg.get(p.uf); if (!e) { e = { total: 0, proc: 0, improc: 0, acordo: 0, sent: [], lim: [] }; ufAgg.set(p.uf, e) }
    e.total++
    if (p.natureza !== 'originario') continue
    if (pHas(p, [MOV.procedencia, MOV.procedenciaParte])) e.proc++
    if (pHas(p, [MOV.improcedencia])) e.improc++
    if (pHas(p, COD_ACORDO)) e.acordo++
    const s = pDias(p, COD_SENTENCA); if (s != null) e.sent.push(s)
    const li = pDias(p, COD_LIMINAR); if (li != null) e.lim.push(li)
  }
  return [...ufAgg.entries()].map(([uf, e]) => {
    const jul = e.proc + e.improc
    return { uf, total: e.total, procRate: jul >= 8 ? Math.round((e.proc / jul) * 100) : null, improcRate: jul >= 8 ? Math.round((e.improc / jul) * 100) : null, acordoRate: e.total >= 8 ? Math.round((e.acordo / e.total) * 100) : null, tempoSentenca: e.sent.length >= 5 ? medU(e.sent) : null, tempoLiminar: e.lim.length >= 5 ? medU(e.lim) : null }
  })
}
function volAnoDe(procsSub: ProcInfo[]): ResultadoBar[] {
  const anos = new Map<string, number>()
  for (const p of procsSub) if (p.natureza === 'originario' && p.ajuiz) { const y = String(p.ajuiz.getFullYear()); anos.set(y, (anos.get(y) ?? 0) + 1) }
  return [...anos.entries()].map(([nome, n]) => ({ nome, n })).sort((a, b) => a.nome.localeCompare(b.nome))
}
function porGrauDe(procsSub: ProcInfo[]): ResultadoBar[] {
  return [
    { nome: 'Originário (1º grau)', n: procsSub.filter((p) => p.natureza === 'originario').length },
    { nome: 'Apelação / recurso', n: procsSub.filter((p) => p.natureza === 'apelacao').length },
    { nome: 'Agravo de instrumento', n: procsSub.filter((p) => p.natureza === 'agravo').length }
  ].filter((x) => x.n > 0)
}
function tribunaisDe(procsSub: ProcInfo[]): TribunalBloco[] {
  const porTribProc = new Map<string, ProcInfo[]>()
  for (const p of procsSub) { const s = p.tribunalSigla || '?'; if (!porTribProc.has(s)) porTribProc.set(s, []); porTribProc.get(s)!.push(p) }
  return [...porTribProc.entries()]
    .map(([sigla, ps]) => ({ sigla, uf: ufDaSigla(sigla), total: ps.length, composicao: composicaoDe(ps), funil: calcFunil(ps) }))
    .sort((a, b) => b.total - a.total)
}
function redePorTribunalDe(itemsSub: DjenItem[], kind: 'advogado' | 'parte' | 'tema', query: string, porOab: boolean, docByNum: Map<string, DataJudDoc>): RedeTribunal[] {
  const itemsPorTrib = new Map<string, DjenItem[]>()
  for (const it of itemsSub) { const s = (it.siglaTribunal || '').toUpperCase(); if (!s) continue; if (!itemsPorTrib.has(s)) itemsPorTrib.set(s, []); itemsPorTrib.get(s)!.push(it) }
  return [...itemsPorTrib.entries()]
    .map(([sigla, its]) => ({ sigla, its, nproc: new Set(its.map((i) => i.numero_processo)).size }))
    .filter((x) => x.nproc >= 5)
    .sort((a, b) => b.nproc - a.nproc)
    .map(({ sigla, its }) => {
      const g = globaisDe(its)
      const ld = kind === 'tema' ? LADOS_VAZIO : analisarLadosEntidade(its, kind, query, porOab, docByNum)
      return { sigla, uf: ufDaSigla(sigla), lados: ld, partesAutoras: g.aut, partesRes: g.reu, advogadosTema: g.adv }
    })
}
// Monta um capítulo completo a partir de um recorte de processos + suas publicações DJEN.
function montarCapitulo(
  rotulo: string, descricao: string, procsSub: ProcInfo[], itemsSub: DjenItem[],
  poloMap: Map<string, 'A' | 'P'>, kind: 'advogado' | 'parte' | 'tema', query: string, porOab: boolean, docByNum: Map<string, DataJudDoc>, procByNum: Map<string, ProcInfo>,
  universo = false
): CapituloRelatorio {
  const g = globaisDe(itemsSub)
  // universo=true (advogado): total/polo/tribunal contam o UNIVERSO do DJEN (todos os nº distintos),
  // não só os casados no DataJud — senão o corpo do relatório de advogado fica quase vazio.
  const numsUniv = new Set<string>(); const sigUniv = new Map<string, Set<string>>()
  if (universo) for (const it of itemsSub) {
    const n = it.numero_processo; if (!n) continue
    numsUniv.add(n)
    const s = (it.siglaTribunal || '').toUpperCase(); if (s) { if (!sigUniv.has(s)) sigUniv.set(s, new Set()); sigUniv.get(s)!.add(n) }
  }
  const polo = new Map<string, number>()
  if (universo) for (const n of numsUniv) { const ap = poloMap.get(n); const nome = ap ? POLO_NOME[ap] : 'Indefinido'; polo.set(nome, (polo.get(nome) ?? 0) + 1) }
  else for (const p of procsSub) { const ap = poloMap.get(p.numero); const nome = ap ? POLO_NOME[ap] : 'Indefinido'; polo.set(nome, (polo.get(nome) ?? 0) + 1) }
  const semAdvogado = analisarSemAdvogado(itemsSub, procByNum)
  return {
    rotulo,
    descricao,
    totalProcessos: universo ? numsUniv.size : procsSub.length,
    porTribunalProc: universo
      ? [...sigUniv.entries()].map(([nome, s]) => ({ nome, n: s.size })).sort((a, b) => b.n - a.n)
      : tribunaisDe(procsSub).map((t) => ({ nome: t.sigla, n: t.total })),
    porGrau: porGrauDe(procsSub),
    porPolo: [...polo.entries()].map(([nome, n]) => ({ nome, n })).sort((a, b) => b.n - a.n),
    volAno: volAnoDe(procsSub),
    ufsMapa: ufMapaDe(procsSub),
    composicao: composicaoDe(procsSub),
    tribunais: tribunaisDe(procsSub),
    funil: calcFunil(procsSub),
    redeLados: kind === 'tema' ? LADOS_VAZIO : analisarLadosEntidade(itemsSub, kind, query, porOab, docByNum),
    partesAutoras: g.aut,
    partesRes: g.reu,
    advogadosTema: g.adv,
    redePorTribunal: redePorTribunalDe(itemsSub, kind, query, porOab, docByNum),
    semAdvogado
  }
}

export async function coletarEntidade(
  opts: { tipo: 'advogado' | 'parte' | 'tema'; query: string; uf?: string; tribunais?: string[]; ufs?: string[]; maxProcessos?: number; dataInicio?: string; dataFim?: string; meio?: 'D' | 'E' },
  onProgress?: CnjProgress
): Promise<RelatorioEntidade> {
  const iniD = new Date(); iniD.setMonth(iniD.getMonth() - 12)
  const dataParams: Record<string, string> = {
    dataDisponibilizacaoInicio: opts.dataInicio || iniD.toISOString().slice(0, 10),
    dataDisponibilizacaoFim: opts.dataFim || new Date().toISOString().slice(0, 10)
  }
  if (opts.meio) dataParams.meio = opts.meio
  const soDigitos = opts.query.replace(/\D/g, '')
  const porOab = opts.tipo === 'advogado' && soDigitos.length >= 3 && soDigitos.length <= 6
  const djenParams: DjenParams =
    opts.tipo === 'tema'
      ? { texto: opts.query, ...dataParams }
      : opts.tipo === 'advogado'
        ? porOab
          ? { numeroOab: soDigitos, ufOab: (opts.uf || 'SP').toUpperCase(), ...dataParams }
          : { nomeAdvogado: opts.query, ...dataParams }
        : { nomeParte: opts.query, ...dataParams }
  // maxProcessos === 0 → "todos os processos" (sem limite prático)
  // versão acadêmica: sem opção "todos" e teto de 200 processos, para a busca não durar sem aviso
  const semLimite = false
  const maxProc = Math.min(200, opts.maxProcessos && opts.maxProcessos > 0 ? opts.maxProcessos : 50)

  onProgress?.('Consultando o DJEN…', 4)
  const bruto = await djenBuscar(djenParams, semLimite ? 200000 : maxProc * 3, onProgress)
  const count = bruto.count
  const djenServerErro = bruto.serverErro
  // filtro por tribunais/UFs selecionados (o DJEN é nacional; filtramos no cliente)
  const tribSel = new Set((opts.tribunais || []).map((s) => s.toUpperCase()))
  const ufSel = new Set((opts.ufs || []).map((s) => s.toUpperCase()))
  const ufDe = (sig: string): string => (sig.startsWith('TJ') ? (sig === 'TJDFT' ? 'DF' : sig.slice(2, 4)) : sig)
  let items = bruto.items
  const temFiltro = tribSel.size > 0 || ufSel.size > 0
  if (temFiltro) items = items.filter((it) => {
    const sig = (it.siglaTribunal || '').toUpperCase()
    return tribSel.has(sig) || ufSel.has(ufDe(sig))
  })
  // limita a maxProc processos DISTINTOS (mantém todas as comunicações desses processos)
  const vistosLim = new Set<string>()
  items = items.filter((it) => {
    if (!it.numero_processo) return false
    if (vistosLim.has(it.numero_processo)) return true
    if (vistosLim.size >= maxProc) return false
    vistosLim.add(it.numero_processo); return true
  })

  // dedup por processo
  const porProc = new Map<string, DjenItem>()
  for (const it of items) if (it.numero_processo && !porProc.has(it.numero_processo)) porProc.set(it.numero_processo, it)
  const distintos = [...porProc.values()]

  // join com DataJud por tribunal
  onProgress?.('Cruzando com o DataJud (metadados e movimentos)…', 24)
  const porTrib = new Map<string, string[]>()
  for (const it of distintos) {
    const trib = (it.siglaTribunal || '').toLowerCase()
    if (!trib) continue
    if (!porTrib.has(trib)) porTrib.set(trib, [])
    porTrib.get(trib)!.push(it.numero_processo)
  }
  const tribs = [...porTrib.keys()]
  let feito = 0
  const falhasDJ = new Set<string>()
  const docsPorTrib = await pool(tribs, 4, async (trib) => {
    const docs = await datajudPorProcessos(trib, porTrib.get(trib)!, falhasDJ)
    feito++
    onProgress?.(`DataJud: ${trib.toUpperCase()} (${feito}/${tribs.length})…`, 24 + Math.floor((feito / tribs.length) * 50))
    return docs
  })
  const docs = docsPorTrib.flat()
  // Segunda passada: a 1ª consulta a um índice grande (ex.: TJSP) costuma estourar o tempo e a
  // seguinte responder. Sem isso, os processos do tribunal ficavam sem dados, sem aviso.
  for (const trib of [...falhasDJ]) {
    onProgress?.(`DataJud: ${trib.toUpperCase()} não respondeu; tentando de novo…`, 74)
    const segunda = new Set<string>()
    const vistos = new Set(docs.map((d) => d.numeroProcesso))
    const faltam = porTrib.get(trib)!.filter((n) => !vistos.has(n))
    const extra = await datajudPorProcessos(trib, faltam, segunda)
    docs.push(...extra)
    if (!segunda.size) falhasDJ.delete(trib)
  }

  const casadosSet = new Set(docs.map((d) => d.numeroProcesso))
  const m = metricasDataJud(docs) // compat (desfechos/tempos legados no Excel)
  const procs = agruparProcessos(docs)
  const docByNum = new Map(docs.map((d) => [d.numeroProcesso, d]))
  const camaras = contar(procs.filter((p) => p.natureza !== 'originario').flatMap((p) => p.orgaos.map((o) => ({ o }))), (x) => x.o).slice(0, 12)

  // Resultado dos casos por advogado (cruza advogados do DJEN com desfechos do DataJud pelo nº).
  // Agrega por identidade CANÔNICA (OAB/nome sem acento) e guarda um label p/ exibição.
  const advLabelByKey = new Map<string, string>()
  const advPorProc = new Map<string, Set<string>>()
  for (const it of items) {
    if (!it.numero_processo) continue
    if (!advPorProc.has(it.numero_processo)) advPorProc.set(it.numero_processo, new Set())
    const s = advPorProc.get(it.numero_processo)!
    for (const a of it.destinatarioadvogados ?? []) {
      const k = advKeyOf(a.advogado); s.add(k); if (!advLabelByKey.has(k)) advLabelByKey.set(k, advLabelOf(a.advogado))
    }
  }
  const advAgg = new Map<string, { casos: number; proc: number; acordo: number; improc: number }>()
  for (const [num, advs] of advPorProc) {
    const doc = docByNum.get(num)
    if (!doc) continue
    const p = temMov(doc, [MOV.procedencia, MOV.procedenciaParte]), im = temMov(doc, [MOV.improcedencia]), ac = temMov(doc, [MOV.acordo])
    for (const k of advs) {
      const e = advAgg.get(k) ?? { casos: 0, proc: 0, acordo: 0, improc: 0 }
      e.casos++; if (p) e.proc++; if (ac) e.acordo++; if (im) e.improc++
      advAgg.set(k, e)
    }
  }
  const advogadosResultado = [...advAgg.entries()]
    .map(([k, e]) => ({ nome: advLabelByKey.get(k) || k, casos: e.casos, procedencia: e.proc, acordo: e.acordo, improcedencia: e.improc }))
    .sort((a, b) => b.casos - a.casos).slice(0, 20)

  // Enriquecimento: o DJEN por nomeParte/nomeAdvogado traz publicações de UM lado só.
  // Buscar por NÚMERO DO PROCESSO traz as dos dois lados (melhora partes/advogados
  // adversários). Limitado a CAP processos p/ respeitar o rate limit do DJEN.
  if (casadosSet.size) {
    const CAP = 20 // versão acadêmica: cabe em uma janela do limite do DJEN (sem espera de 60 s)
    const nums = [...casadosSet] // enriquece só os processos confirmados no DataJud (os que aparecem nos gráficos)
    const step = Math.max(1, Math.ceil(nums.length / CAP))
    const amostra = nums.filter((_, i) => i % step === 0).slice(0, CAP)
    const hashItem = (it: DjenItem): string => `${it.numero_processo}|${it.data_disponibilizacao || ''}|${(it.destinatarios || []).map((d) => d.nome).join(',')}`
    const seen = new Set(items.map(hashItem))
    let ei = 0
    for (const np of amostra) {
      const r = await djenBuscar({ numeroProcesso: np, ...dataParams }, 100)
      for (const it of r.items) { const h = hashItem(it); if (!seen.has(h)) { seen.add(h); items.push(it) } }
      ei++
      if (ei % 5 === 0 || ei === amostra.length) onProgress?.(`Enriquecendo partes e advogados (dois lados): ${ei}/${amostra.length}…`, 76 + Math.floor((ei / amostra.length) * 12))
    }
  }

  // === FILTRO CENTRAL: só o que foi CONFIRMADO no DataJud alimenta gráficos e cards ===
  // A capa mostra os totais do DJEN + a cobertura; daqui em diante, TUDO (capítulos, partes,
  // advogados, rede, sem-advogado, campos de topo) usa apenas os processos casados no DataJud.
  // A planilha "Processos" (montarListaProcessos) segue completa, com todos os processos.
  const itemsDJ = items.filter((it) => it.numero_processo && casadosSet.has(it.numero_processo))
  // ADVOGADO: a cobertura DataJud costuma ser baixa (o DJEN traz muito processo que o DataJud
  // ainda não indexou), então o corpo do relatório usa o UNIVERSO do DJEN (partes, advogados,
  // rede, volume) — só desfechos/tempos ficam restritos ao DataJud. Parte/Tema seguem só DataJud.
  const universoDJEN = opts.tipo === 'advogado'
  const itemsGraf = universoDJEN ? items : itemsDJ
  const porTribunal = contar(itemsGraf, (i) => i.siglaTribunal)
  const tiposComunicacao = contar(itemsGraf, (i) => i.tipoComunicacao)
  const alvoNorm = norm(opts.query)
  const contrapartesRaw: { nome: string }[] = []
  const advTodos = new Map<string, { n: number; lab: string }>(), advAdv = new Map<string, { n: number; lab: string }>()
  const bumpA = (m: Map<string, { n: number; lab: string }>, k: string, lab: string): void => { const e = m.get(k); if (e) e.n++; else m.set(k, { n: 1, lab }) }
  for (const it of itemsGraf) {
    for (const dd of it.destinatarios ?? []) {
      if (!(opts.tipo === 'parte' && norm(dd.nome).includes(alvoNorm))) contrapartesRaw.push({ nome: dd.nome })
    }
    for (const a of it.destinatarioadvogados ?? []) {
      const k = advKeyOf(a.advogado), lab = advLabelOf(a.advogado)
      bumpA(advTodos, k, lab)
      const oabAlvo = opts.tipo === 'advogado' && (porOab ? (a.advogado.numero_oab || '').replace(/\D/g, '') === soDigitos : norm(a.advogado.nome || '').includes(alvoNorm))
      if (!oabAlvo) bumpA(advAdv, k, lab)
    }
  }
  const topA = (m: Map<string, { n: number; lab: string }>): { nome: string; n: number }[] => [...m.values()].map((e) => ({ nome: e.lab, n: e.n })).sort((a, b) => b.n - a.n).slice(0, 15)
  const contrapartes = contar(contrapartesRaw, (c) => c.nome).slice(0, 15)
  const advogadosAdversos = topA(advAdv)
  const advogadosMaisAtuantes = topA(advTodos)

  // ---- CAPÍTULOS por polo (Geral / Como autor / Como réu). tema = só [Geral] ----
  onProgress?.('Separando por polo (autor × réu)…', 90)
  const procByNum = new Map(procs.map((p) => [p.numero, p]))
  const poloMap = opts.tipo === 'tema' ? new Map<string, 'A' | 'P'>() : poloDoAlvoPorProcesso(itemsGraf, opts.tipo, opts.query, porOab)
  const autorNums = new Set([...poloMap].filter(([, p]) => p === 'A').map(([n]) => n))
  const reuNums = new Set([...poloMap].filter(([, p]) => p === 'P').map(([n]) => n))
  const descGeral = universoDJEN
    ? 'Todos os processos do DJEN; desfechos e tempos só dos confirmados no DataJud.'
    : 'Todos os processos confirmados no DataJud, sem separar autor e réu.'
  const capGeral = montarCapitulo('Visão geral', descGeral, procs, itemsGraf, poloMap, opts.tipo, opts.query, porOab, docByNum, procByNum, universoDJEN)
  const capitulos: CapituloRelatorio[] = [capGeral]
  if (opts.tipo !== 'tema') {
    const ehAdv = opts.tipo === 'advogado'
    const rotA = ehAdv ? 'Quando representa o autor (polo ativo)' : 'Quando o alvo é autor (polo ativo)'
    const rotR = ehAdv ? 'Quando representa o réu (polo passivo)' : 'Quando o alvo é réu (polo passivo)'
    const descHint = 'Polo inferido do DJEN em cada processo (inclui os recursos conforme o polo do alvo naquele processo).'
    capitulos.push(montarCapitulo(rotA, `Só os processos em que ${ehAdv ? 'o advogado representa o polo ativo' : 'o alvo figura como autor'}. ${descHint}`,
      procs.filter((p) => autorNums.has(p.numero)), itemsGraf.filter((it) => autorNums.has(it.numero_processo)), poloMap, opts.tipo, opts.query, porOab, docByNum, procByNum, universoDJEN))
    capitulos.push(montarCapitulo(rotR, `Só os processos em que ${ehAdv ? 'o advogado representa o polo passivo' : 'o alvo figura como réu'}. ${descHint}`,
      procs.filter((p) => reuNums.has(p.numero)), itemsGraf.filter((it) => reuNums.has(it.numero_processo)), poloMap, opts.tipo, opts.query, porOab, docByNum, procByNum, universoDJEN))
  }

  return {
    kind: opts.tipo,
    alvo: opts.tipo === 'advogado' && porOab ? `OAB ${soDigitos}/${(opts.uf || 'SP').toUpperCase()}` : opts.query,
    geradoEm: new Date().toLocaleDateString('pt-BR'),
    djenTotalComunicacoes: items.length,
    djenCountBruto: count,
    processosDistintos: distintos.length,
    processosCasados: casadosSet.size,
    coberturaJoin: distintos.length ? Math.round((casadosSet.size / distintos.length) * 100) : 0,
    djenServerErro,
    datajudFalhas: [...falhasDJ].map((t) => t.toUpperCase()),
    porTribunal,
    porPolo: capGeral.porPolo,
    tiposComunicacao,
    porClasse: capGeral.composicao.porClasse,
    porAssunto: capGeral.composicao.porAssunto,
    contrapartes,
    advogadosAdversos,
    advogadosMaisAtuantes,
    advogadosResultado,
    lados: capGeral.redeLados,
    partesAutoras: capGeral.partesAutoras,
    partesRes: capGeral.partesRes,
    advogadosTema: capGeral.advogadosTema,
    ufsMapa: capGeral.ufsMapa,
    camaras,
    desfechos: m.desfechos,
    comDesfecho: m.comDesfecho,
    tempos: m.tempos,
    volAno: capGeral.volAno,
    porGrau: capGeral.porGrau,
    processosOriginarios: capGeral.funil.originariosN,
    funilGeral: capGeral.funil,
    composicaoGeral: capGeral.composicao,
    tribunais: capGeral.tribunais,
    redePorTribunal: capGeral.redePorTribunal,
    partesAdversarias: capGeral.redeLados.contraAlvoPartes,
    advogadosAdversariosProc: capGeral.redeLados.contraAlvoAdvs,
    capitulos,
    listaProcessos: montarListaProcessos(procs, items),
    processosDetalhe: montarProcessosDetalhe(procs, poloMap)
  }
}

// ============================ PIPELINE MERCADO (assunto/classe, nacional) ============================

// tribunal DataJud (tjsp) → UF do mapa (SP). tjdft = Distrito Federal.
export function ufFromTribunal(trib: string): string {
  const t = trib.toLowerCase()
  if (t === 'tjdft') return 'DF'
  return t.replace(/^tj/, '').toUpperCase().slice(0, 2)
}
const isEstadual = (t: string): boolean => t.toLowerCase().startsWith('tj')
// rótulo de exibição do tribunal: estadual → UF (SP); demais → sigla (TRF1, STJ).
export function codigoTribunal(trib: string): string {
  const t = trib.toLowerCase()
  return isEstadual(t) ? ufFromTribunal(t) : t.replace(/-/g, '').toUpperCase()
}

export interface TribMetric {
  tribunal: string // índice DataJud (tjsp, trf1, stj)
  codigo: string // exibição (SP, TRF1, STJ)
  uf: string | null // UF (só estaduais) — usado no mapa do Brasil
  total: number
  g1: number
  g2: number
  julgados: number
  procedencia: number
  procParte: number
  improcedencia: number
  acordo: number
  procRate: number | null
  improcRate: number | null
  acordoRate: number | null
  tempoSentenca: number | null
  tempoLiminar: number | null
  tempoRecurso: number | null
  amostra: number
}

export interface RelatorioMercado {
  kind: 'mercado'
  alvo: string
  geradoEm: string
  filtro: { assuntoCodigo?: number; classeCodigo?: number }
  totalNacional: number
  tribunaisConsultados: number
  tribs: TribMetric[] // todos os tribunais com resultado (estaduais + federais + STJ)
  varasMaisJulgam: { nome: string; n: number }[]
  varasRapidas: { nome: string; valorDias: number; n: number }[]
  varasProcedentes: { nome: string; valorPct: number; n: number }[]
  varasImprocedentes: { nome: string; valorPct: number; n: number }[]
  camarasMaisJulgam: { nome: string; n: number }[]
  camarasProcedentes: { nome: string; valorPct: number; n: number }[]
  camarasImprocedentes: { nome: string; valorPct: number; n: number }[]
  desfechosNacional: { nome: string; codigo: number; n: number }[]
  comDesfecho: number
  amostraTotal: number
  tempos: Tempo[]
  volAno: { nome: string; n: number }[]
  // nomes (via amostra DJEN — o DataJud não tem nomes)
  partesAutoras: { nome: string; n: number }[]
  partesRes: { nome: string; n: number }[]
  advogadosTema: { nome: string; n: number }[]
  amostraNomes: number
}

// 27 tribunais estaduais.
export const TRIBUNAIS_ESTADUAIS = [
  'tjsp','tjrj','tjmg','tjrs','tjpr','tjba','tjsc','tjgo','tjpe','tjce','tjdft','tjes','tjpa','tjmt','tjms','tjpb','tjrn','tjal','tjpi','tjse','tjro','tjam','tjto','tjac','tjap','tjrr','tjma'
]
// Todos: 27 estaduais + Justiça Federal (TRF1–6) + STJ.
export const TRIBUNAIS_TODOS = [...TRIBUNAIS_ESTADUAIS, 'trf1', 'trf2', 'trf3', 'trf4', 'trf5', 'trf6', 'stj']

const eCamara = (nome: string): boolean => /C[ÂA]MARA|TURMA|COL[ÉE]GIO|GRUPO/i.test(nome)
// span (dias) do 1º ao último movimento — proxy da duração do recurso num registro G2.
function spanMovs(doc: DataJudDoc): number | null {
  const ds = (doc.movimentos ?? []).map((m) => m.dataHora).filter(Boolean).map((x) => new Date(x as string))
    .filter((d) => !isNaN(d.getTime())).sort((a, b) => a.getTime() - b.getTime())
  if (ds.length < 2) return null
  const d = (ds[ds.length - 1].getTime() - ds[0].getTime()) / 86_400_000
  return d >= 1 ? Math.round(d) : null
}

export async function coletarMercado(
  opts: { assuntoCodigo?: number; classeCodigo?: number; assuntoNome?: string; tribunais?: string[] },
  onProgress?: CnjProgress
): Promise<RelatorioMercado> {
  const tribunais = opts.tribunais && opts.tribunais.length ? opts.tribunais : TRIBUNAIS_TODOS
  const termo = opts.assuntoCodigo
    ? { term: { 'assuntos.codigo': opts.assuntoCodigo } }
    : { term: { 'classe.codigo': opts.classeCodigo } }

  // Volume EXATO por ano (não amostra): filtra dataAjuizamento por faixas com `format` —
  // evita o bug do date_histogram nesse campo (que joga tudo p/ os anos 2584+).
  const anoAtual = new Date().getFullYear()
  const ANOS = Array.from({ length: 9 }, (_, i) => anoAtual - 8 + i)
  const anosFilters: Record<string, object> = Object.fromEntries(
    ANOS.map((y) => [String(y), { range: { dataAjuizamento: { gte: `${y}0101000000`, lte: `${y}1231235959`, format: 'yyyyMMddHHmmss' } } }])
  )

  // PASSO 1 — por tribunal: total + grau + top órgãos + CONTAGEM EXATA de desfechos (filters agg).
  let feito = 0
  const base = await pool(tribunais, 6, async (trib) => {
    const r = await datajudSearch(trib, {
      size: 0,
      track_total_hits: true,
      query: termo,
      aggs: {
        grau: { terms: { field: 'grau.keyword', size: 5 } },
        varas: {
          terms: { field: 'orgaoJulgador.nome.keyword', size: 30 },
          aggs: {
            d: {
              filters: {
                filters: {
                  proc: { term: { 'movimentos.codigo': MOV.procedencia } },
                  procParte: { term: { 'movimentos.codigo': MOV.procedenciaParte } },
                  improc: { term: { 'movimentos.codigo': MOV.improcedencia } }
                }
              }
            }
          }
        },
        desf: {
          filters: {
            filters: {
              acordo: { term: { 'movimentos.codigo': MOV.acordo } },
              proc: { term: { 'movimentos.codigo': MOV.procedencia } },
              procParte: { term: { 'movimentos.codigo': MOV.procedenciaParte } },
              improc: { term: { 'movimentos.codigo': MOV.improcedencia } }
            }
          }
        },
        anos: { filters: { filters: anosFilters } }
      }
    })
    feito++
    onProgress?.(`Volume e desfechos: ${trib.toUpperCase()} (${feito}/${tribunais.length})…`, 6 + Math.floor((feito / tribunais.length) * 45))
    const total = hitsTotal(r)
    if (!total) return null
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const agg = (r?.aggregations as any) ?? {}
    const grauB = (agg.grau?.buckets ?? []) as { key: string; doc_count: number }[]
    const gget = (k: string): number => grauB.find((b) => b.key === k)?.doc_count ?? 0
    const df = agg.desf?.buckets ?? {}
    const dget = (k: string): number => df[k]?.doc_count ?? 0
    const varasB = (agg.varas?.buckets ?? []) as { key: string; doc_count: number; d?: { buckets?: Record<string, { doc_count: number }> } }[]
    const proc = dget('proc'), procParte = dget('procParte'), improc = dget('improc'), acordo = dget('acordo')
    const julgados = proc + procParte + improc
    return {
      trib,
      codigo: codigoTribunal(trib),
      uf: isEstadual(trib) ? ufFromTribunal(trib) : null,
      total,
      g1: gget('G1'), g2: gget('G2'), je: gget('JE'), tr: gget('TR'),
      proc, procParte, improc, acordo, julgados,
      anos: Object.fromEntries(ANOS.map((y) => [String(y), (agg.anos?.buckets?.[String(y)]?.doc_count ?? 0) as number])) as Record<string, number>,
      varas: varasB.map((b) => {
        const bd = b.d?.buckets ?? {}
        const vp = (bd.proc?.doc_count ?? 0) + (bd.procParte?.doc_count ?? 0)
        const vi = bd.improc?.doc_count ?? 0
        return { nome: b.key, tribUF: codigoTribunal(trib), n: b.doc_count, proc: vp, improc: vi }
      })
    }
  })
  const validos = base.filter((x): x is NonNullable<typeof x> => !!x).sort((a, b) => b.total - a.total)

  // PASSO 2 — amostra por tribunal p/ os TEMPOS (sentença, liminar, recurso).
  const sentByTrib = new Map<string, number[]>()
  const limByTrib = new Map<string, number[]>()
  const recByTrib = new Map<string, number[]>()
  const varasTempo = new Map<string, number[]>()
  const tSent: number[] = [], tAcordo: number[] = [], tLim: number[] = [], tAud: number[] = [], tTran: number[] = [], tBaixa: number[] = []
  let amostraTotal = 0, comDesfecho = 0
  feito = 0
  const pushMap = (m: Map<string, number[]>, k: string, val: number): void => { if (!m.has(k)) m.set(k, []); m.get(k)!.push(val) }
  const amostras = await pool(validos, 6, async (v) => {
    const r = await datajudSearch(v.trib, {
      size: 220,
      query: termo,
      _source: ['numeroProcesso', 'dataAjuizamento', 'grau', 'orgaoJulgador.nome', 'movimentos.codigo', 'movimentos.dataHora']
    })
    feito++
    onProgress?.(`Tempos (amostra): ${v.codigo} (${feito}/${validos.length})…`, 52 + Math.floor((feito / validos.length) * 40))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const docs = ((r?.hits as any)?.hits ?? []).map((h: any) => h._source as DataJudDoc)
    return { trib: v.trib, codigo: v.codigo, docs }
  })
  for (const { trib, codigo, docs } of amostras) {
    for (const d of docs) {
      amostraTotal++
      const aj = parseAjuiz(d.dataAjuizamento)
      const s = diasEntre(aj, primeiroMov(d, MERITO))
      if (s != null) { tSent.push(s); pushMap(sentByTrib, trib, s); const vn = d.orgaoJulgador?.nome; if (vn) pushMap(varasTempo, `${vn} · ${codigo}`, s) }
      const li = diasEntre(aj, primeiroMov(d, [MOV.liminar, MOV.tutela])); if (li != null) { tLim.push(li); pushMap(limByTrib, trib, li) }
      if (d.grau === 'G2') { const rc = spanMovs(d); if (rc != null) pushMap(recByTrib, trib, rc) }
      const ac = diasEntre(aj, primeiroMov(d, [MOV.acordo])); if (ac != null) tAcordo.push(ac)
      const au = diasEntre(aj, primeiroMov(d, [MOV.audiencia])); if (au != null) tAud.push(au)
      const tr = diasEntre(aj, primeiroMov(d, [MOV.transito])); if (tr != null) tTran.push(tr)
      const bx = diasEntre(aj, primeiroMov(d, [MOV.baixa])); if (bx != null) tBaixa.push(bx)
      if (temMov(d, [...MERITO, MOV.acordo, MOV.extincaoExec])) comDesfecho++
    }
  }
  const med = (a: number[]): number | null => percentis(a)?.mediana ?? null

  const tribs: TribMetric[] = validos.map((v) => {
    const sent = sentByTrib.get(v.trib) ?? [], lim = limByTrib.get(v.trib) ?? [], rec = recByTrib.get(v.trib) ?? []
    return {
      tribunal: v.trib, codigo: v.codigo, uf: v.uf, total: v.total, g1: v.g1, g2: v.g2,
      julgados: v.julgados, procedencia: v.proc, procParte: v.procParte, improcedencia: v.improc, acordo: v.acordo,
      procRate: v.julgados >= 30 ? Math.round(((v.proc + v.procParte) / v.julgados) * 100) : null,
      improcRate: v.julgados >= 30 ? Math.round((v.improc / v.julgados) * 100) : null,
      acordoRate: v.total >= 30 ? Math.round((v.acordo / v.total) * 100) : null,
      tempoSentenca: sent.length >= 12 ? med(sent) : null,
      tempoLiminar: lim.length >= 10 ? med(lim) : null,
      tempoRecurso: rec.length >= 10 ? med(rec) : null,
      amostra: sent.length
    }
  })

  type Org = { nome: string; n: number; proc: number; improc: number; jul: number; camara: boolean }
  const orgs: Org[] = validos.flatMap((v) => v.varas.map((x) => ({ nome: `${x.nome} · ${x.tribUF}`, n: x.n, proc: x.proc, improc: x.improc, jul: x.proc + x.improc, camara: eCamara(x.nome) })))
  const varasArr = orgs.filter((o) => !o.camara)
  const camarasArr = orgs.filter((o) => o.camara)
  const porVolume = (arr: Org[]): { nome: string; n: number }[] => [...arr].sort((a, b) => b.n - a.n).slice(0, 12).map(({ nome, n }) => ({ nome, n }))
  const porProc = (arr: Org[], min: number): { nome: string; valorPct: number; n: number }[] => arr.filter((o) => o.jul >= min).map((o) => ({ nome: o.nome, valorPct: Math.round((o.proc / o.jul) * 100), n: o.jul })).sort((a, b) => b.valorPct - a.valorPct).slice(0, 12)
  const porImproc = (arr: Org[], min: number): { nome: string; valorPct: number; n: number }[] => arr.filter((o) => o.jul >= min).map((o) => ({ nome: o.nome, valorPct: Math.round((o.improc / o.jul) * 100), n: o.jul })).sort((a, b) => b.valorPct - a.valorPct).slice(0, 12)
  const varasMaisJulgam = porVolume(varasArr)
  const camarasMaisJulgam = porVolume(camarasArr)
  const varasProcedentes = porProc(varasArr, 20)
  const varasImprocedentes = porImproc(varasArr, 20)
  const camarasProcedentes = porProc(camarasArr, 15)
  const camarasImprocedentes = porImproc(camarasArr, 15)
  const varasRapidas = [...varasTempo.entries()].filter(([, a]) => a.length >= 8)
    .map(([nome, a]) => ({ nome, valorDias: med(a) as number, n: a.length })).sort((a, b) => a.valorDias - b.valorDias).slice(0, 12)

  const desfechosNacional = [
    { nome: 'Acordo (homologação de transação)', codigo: MOV.acordo, n: validos.reduce((s, v) => s + v.acordo, 0) },
    { nome: 'Procedência', codigo: MOV.procedencia, n: validos.reduce((s, v) => s + v.proc, 0) },
    { nome: 'Procedência em parte', codigo: MOV.procedenciaParte, n: validos.reduce((s, v) => s + v.procParte, 0) },
    { nome: 'Improcedência', codigo: MOV.improcedencia, n: validos.reduce((s, v) => s + v.improc, 0) }
  ]
  const volAno = ANOS.map((y) => ({ nome: String(y), n: validos.reduce((s, v) => s + (v.anos[String(y)] ?? 0), 0) })).filter((x) => x.n > 0)

  // NOMES via DJEN (amostra) — o DataJud não traz partes/advogados. Consulta processo a
  // processo (respeitando o rate limit do DJEN), limitada a ~60 p/ não estourar o tempo.
  const nomesProcs = (amostras.flatMap((a) => a.docs.map((d: DataJudDoc) => d.numeroProcesso)).filter(Boolean) as string[])
  const passoN = Math.max(1, Math.ceil(nomesProcs.length / 60))
  const alvoLookup = nomesProcs.filter((_, i) => i % passoN === 0).slice(0, 60)
  const djenItens: DjenItem[] = []
  let feitoDj = 0
  for (const np of alvoLookup) {
    const r = await djenBuscar({ numeroProcesso: np }, 100)
    djenItens.push(...r.items)
    feitoDj++
    onProgress?.(`Nomes de partes/advogados (DJEN): ${feitoDj}/${alvoLookup.length}…`, 92 + Math.floor((feitoDj / Math.max(1, alvoLookup.length)) * 6))
  }
  const ladosTema = ladosPorProcesso(djenItens)
  const autores = new Map<string, number>(), reus = new Map<string, number>(), advTema = new Map<string, number>()
  for (const [, e] of ladosTema) {
    for (const [k, p] of e.parts) { const lab = e.label.get(k) || k; if (p === 'A') autores.set(lab, (autores.get(lab) ?? 0) + 1); else if (p === 'P') reus.set(lab, (reus.get(lab) ?? 0) + 1) }
    for (const [k] of e.advs) { const lab = e.label.get(k) || k; advTema.set(lab, (advTema.get(lab) ?? 0) + 1) }
  }
  const topMap = (mm: Map<string, number>): { nome: string; n: number }[] => [...mm.entries()].map(([nome, n]) => ({ nome, n })).sort((a, b) => b.n - a.n).slice(0, 12)

  return {
    kind: 'mercado',
    alvo: opts.assuntoNome || (opts.assuntoCodigo ? `Assunto ${opts.assuntoCodigo}` : `Classe ${opts.classeCodigo}`),
    geradoEm: new Date().toLocaleDateString('pt-BR'),
    filtro: { assuntoCodigo: opts.assuntoCodigo, classeCodigo: opts.classeCodigo },
    totalNacional: validos.reduce((a, b) => a + b.total, 0),
    tribunaisConsultados: tribunais.length,
    tribs,
    varasMaisJulgam, varasRapidas, varasProcedentes, varasImprocedentes,
    camarasMaisJulgam, camarasProcedentes, camarasImprocedentes,
    desfechosNacional, comDesfecho, amostraTotal,
    tempos: [
      tempoDe('Do início até a liminar/tutela', tLim),
      tempoDe('Do início até a audiência', tAud),
      tempoDe('Do início até a sentença', tSent),
      tempoDe('Do início até o acordo', tAcordo),
      tempoDe('Do início até o trânsito em julgado', tTran),
      tempoDe('Do início até o fim do processo (baixa)', tBaixa)
    ],
    volAno,
    partesAutoras: topMap(autores),
    partesRes: topMap(reus),
    advogadosTema: topMap(advTema),
    amostraNomes: ladosTema.size
  }
}
