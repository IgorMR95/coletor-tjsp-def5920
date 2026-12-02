// Bases públicas (dado aberto oficial, SEM raspagem) hospedadas no BigQuery e atualizadas
// sozinhas quando o app abre e a tabela está velha (mesmo padrão da socios_slim).
//   - Sanções: CEIS + CNEP (Portal da Transparência/CGU) — atualização diária, arquivos pequenos.
//   - Dívida Ativa da União: PGFN (Previdenciário + FGTS) — trimestral. (Não-Previdenciário, 1,3 GB,
//     fica para uma leva posterior por streaming.)
// Download via fetch (segue redirect); unzip com zlib nativo; carga por load job multipart (grátis).
import * as zlib from 'zlib'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import { app } from 'electron'
import { bq, proj, token, linhas, redeDisponivel } from './bigquery'
import type { Antecedentes, Sancao, DividaAtiva, Integridade, TrabalhoEscravo, IbamaItem, CguItem } from '../../shared/raiox'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
const soDigitos = (s: string): string => (s || '').replace(/\D/g, '')

// ---- HTTP ----
async function baixar(url: string): Promise<Buffer> {
  const r = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!r.ok) throw new Error(`HTTP ${r.status} em ${url}`)
  return Buffer.from(await r.arrayBuffer())
}
async function existe(url: string): Promise<boolean> {
  try {
    const ctrl = new AbortController()
    const r = await fetch(url, { headers: { 'User-Agent': UA, Range: 'bytes=0-0' }, signal: ctrl.signal })
    const ok = r.ok || r.status === 206
    ctrl.abort()
    return ok
  } catch {
    return false
  }
}

// ---- ZIP (só zlib): lê o diretório central e descompacta cada entrada ----
interface ZEntry { name: string; data: () => Buffer }
function zipEntradas(buf: Buffer): ZEntry[] {
  let p = buf.length - 22
  while (p >= 0 && buf.readUInt32LE(p) !== 0x06054b50) p--
  if (p < 0) throw new Error('ZIP inválido (EOCD)')
  const total = buf.readUInt16LE(p + 10)
  let cd = buf.readUInt32LE(p + 16)
  const out: ZEntry[] = []
  for (let i = 0; i < total; i++) {
    if (buf.readUInt32LE(cd) !== 0x02014b50) break
    const method = buf.readUInt16LE(cd + 10)
    const compSize = buf.readUInt32LE(cd + 20)
    const nameLen = buf.readUInt16LE(cd + 28)
    const extraLen = buf.readUInt16LE(cd + 30)
    const commentLen = buf.readUInt16LE(cd + 32)
    const lhOff = buf.readUInt32LE(cd + 42)
    const name = buf.slice(cd + 46, cd + 46 + nameLen).toString('latin1')
    out.push({
      name,
      data: () => {
        const lhNameLen = buf.readUInt16LE(lhOff + 26)
        const lhExtraLen = buf.readUInt16LE(lhOff + 28)
        const start = lhOff + 30 + lhNameLen + lhExtraLen
        const comp = buf.slice(start, start + compSize)
        return method === 8 ? zlib.inflateRawSync(comp) : comp
      }
    })
    cd += 46 + nameLen + extraLen + commentLen
  }
  return out
}

// itera linhas de um Buffer decodificando latin1 por linha (memória limitada)
function porLinha(buf: Buffer, cb: (linha: string) => void): void {
  let start = 0
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 10) {
      let end = i
      if (end > start && buf[end - 1] === 13) end--
      cb(buf.toString('latin1', start, end))
      start = i + 1
    }
  }
  if (start < buf.length) cb(buf.toString('latin1', start))
}
// split CSV com aspas opcionais
function splitCsv(line: string, sep: string): string[] {
  const out: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (q) {
      if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++ } else q = false } else cur += ch
    } else {
      if (ch === '"') q = true
      else if (ch === sep) { out.push(cur); cur = '' } else cur += ch
    }
  }
  out.push(cur)
  return out
}
function num(s: string): number {
  if (!s) return 0
  let t = s.trim()
  if (/,/.test(t) && /\./.test(t)) t = t.replace(/\./g, '').replace(',', '.')
  else if (/,/.test(t)) t = t.replace(',', '.')
  const n = parseFloat(t)
  return isNaN(n) ? 0 : n
}

// ---- streaming p/ arquivos grandes (PGFN Não-Previdenciário, ~1,3 GB) ----
async function baixarParaArquivo(url: string, dest: string): Promise<void> {
  const r = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!r.ok || !r.body) throw new Error(`HTTP ${r.status} em ${url}`)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await pipeline(Readable.fromWeb(r.body as any), fs.createWriteStream(dest))
}
// Lê um ZIP em disco entrada por entrada, descompactando em streaming (memória limitada),
// chamando onLinha para cada linha. Cada CSV-parte traz seu próprio cabeçalho.
async function lerZipArquivo(dest: string, onLinha: (linha: string) => void): Promise<void> {
  const fd = await fs.promises.open(dest, 'r')
  try {
    const { size } = await fd.stat()
    const tailLen = Math.min(65557, size)
    const tail = Buffer.alloc(tailLen)
    await fd.read(tail, 0, tailLen, size - tailLen)
    let p = tail.length - 22
    while (p >= 0 && tail.readUInt32LE(p) !== 0x06054b50) p--
    if (p < 0) throw new Error('ZIP inválido (EOCD)')
    const total = tail.readUInt16LE(p + 10)
    const cdSize = tail.readUInt32LE(p + 12)
    const cdOff = tail.readUInt32LE(p + 16)
    const cd = Buffer.alloc(cdSize)
    await fd.read(cd, 0, cdSize, cdOff)
    let c = 0
    for (let i = 0; i < total; i++) {
      if (cd.readUInt32LE(c) !== 0x02014b50) break
      const method = cd.readUInt16LE(c + 10)
      const compSize = cd.readUInt32LE(c + 20)
      const nameLen = cd.readUInt16LE(c + 28)
      const extraLen = cd.readUInt16LE(c + 30)
      const commentLen = cd.readUInt16LE(c + 32)
      const lhOff = cd.readUInt32LE(c + 42)
      const name = cd.slice(c + 46, c + 46 + nameLen).toString('latin1')
      c += 46 + nameLen + extraLen + commentLen
      if (!/\.csv$/i.test(name) || compSize === 0) continue
      const lh = Buffer.alloc(30)
      await fd.read(lh, 0, 30, lhOff)
      const dataStart = lhOff + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28)
      await new Promise<void>((resolve, reject) => {
        const rs = fs.createReadStream(dest, { start: dataStart, end: dataStart + compSize - 1 })
        const src = method === 8 ? rs.pipe(zlib.createInflateRaw()) : rs
        let leftover = ''
        src.on('data', (d: Buffer) => {
          leftover += d.toString('latin1')
          let idx: number
          while ((idx = leftover.indexOf('\n')) >= 0) {
            let line = leftover.slice(0, idx)
            leftover = leftover.slice(idx + 1)
            if (line.endsWith('\r')) line = line.slice(0, -1)
            onLinha(line)
          }
        })
        src.on('end', () => { if (leftover) onLinha(leftover.endsWith('\r') ? leftover.slice(0, -1) : leftover); resolve() })
        src.on('error', reject)
        rs.on('error', reject)
      })
    }
  } finally {
    await fd.close()
  }
}

// ---- carga no BigQuery (load job multipart, sem GCS, grátis) ----
async function bqLoad(tableId: string, fields: { name: string; type: string }[], ndjson: string, clustering: string[]): Promise<void> {
  const tok = await token()
  const cfg = {
    configuration: {
      load: {
        destinationTable: { projectId: proj(), datasetId: 'raiox', tableId },
        sourceFormat: 'NEWLINE_DELIMITED_JSON',
        schema: { fields },
        writeDisposition: 'WRITE_TRUNCATE',
        createDisposition: 'CREATE_IF_NEEDED',
        clustering: { fields: clustering }
      }
    }
  }
  const boundary = 'bq' + Date.now()
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(cfg)}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`),
    Buffer.from(ndjson, 'utf8'),
    Buffer.from(`\r\n--${boundary}--\r\n`)
  ])
  const up = await fetch(`https://bigquery.googleapis.com/upload/bigquery/v2/projects/${proj()}/jobs?uploadType=multipart`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + tok, 'Content-Type': `multipart/related; boundary=${boundary}` },
    body
  })
  const job = (await up.json()) as { jobReference?: { jobId?: string }; error?: { message?: string } }
  if (job.error) throw new Error(job.error.message || 'erro no load')
  const jobId = job.jobReference?.jobId
  if (!jobId) throw new Error('load sem jobId')
  for (let i = 0; i < 60; i++) {
    const g = await fetch(`https://bigquery.googleapis.com/bigquery/v2/projects/${proj()}/jobs/${jobId}`, { headers: { Authorization: 'Bearer ' + tok } })
    const st = (await g.json()) as { status?: { state?: string; errorResult?: { message?: string } } }
    if (st.status?.state === 'DONE') {
      if (st.status.errorResult) throw new Error(st.status.errorResult.message || 'load falhou')
      return
    }
    await new Promise((r) => setTimeout(r, 2000))
  }
  throw new Error('load não concluiu a tempo')
}

async function tabelaIdadeDias(tableId: string): Promise<number> {
  try {
    const j = await bq(`SELECT last_modified_time FROM \`${proj()}.raiox.__TABLES__\` WHERE table_id='${tableId}'`)
    const ms = Number(linhas(j)[0]?.last_modified_time)
    return ms ? (Date.now() - ms) / 86_400_000 : Infinity
  } catch {
    return Infinity
  }
}

// ---- Sanções (CEIS + CNEP) ----
function idxDe(header: string[], nome: string): number {
  const alvo = nome.toUpperCase()
  return header.findIndex((h) => h.toUpperCase().trim() === alvo)
}
async function baixarSancoesArquivo(cadastro: 'ceis' | 'cnep'): Promise<Buffer | null> {
  const suf = cadastro.toUpperCase()
  const hoje = new Date()
  for (let i = 0; i < 15; i++) {
    const d = new Date(hoje.getTime() - i * 86_400_000)
    const s = d.toISOString().slice(0, 10).replace(/-/g, '')
    const url = `https://dadosabertos-download.cgu.gov.br/PortalDaTransparencia/saida/${cadastro}/${s}_${suf}.zip`
    if (await existe(url)) return baixar(url)
  }
  return null
}
export async function atualizarSancoes(onLog?: (m: string) => void): Promise<void> {
  const rows: string[] = []
  for (const cadastro of ['ceis', 'cnep'] as const) {
    onLog?.(`baixando ${cadastro.toUpperCase()}…`)
    const zip = await baixarSancoesArquivo(cadastro)
    if (!zip) { onLog?.(`${cadastro.toUpperCase()} indisponível`); continue }
    for (const ent of zipEntradas(zip)) {
      if (!/\.csv$/i.test(ent.name)) continue
      const data = ent.data()
      let header: string[] | null = null
      let ix: Record<string, number> = {}
      porLinha(data, (line) => {
        if (!line) return
        const c = splitCsv(line, ';')
        if (!header) {
          header = c
          ix = {
            doc: idxDe(header, 'CPF OU CNPJ DO SANCIONADO'),
            tipo: idxDe(header, 'TIPO DE PESSOA'),
            nome: idxDe(header, 'NOME DO SANCIONADO'),
            categoria: idxDe(header, 'CATEGORIA DA SANÇÃO'),
            inicio: idxDe(header, 'DATA INÍCIO SANÇÃO'),
            fim: idxDe(header, 'DATA FINAL SANÇÃO'),
            orgao: idxDe(header, 'ÓRGÃO SANCIONADOR'),
            uf: idxDe(header, 'UF ÓRGÃO SANCIONADOR'),
            esfera: idxDe(header, 'ESFERA ÓRGÃO SANCIONADOR'),
            fund: idxDe(header, 'FUNDAMENTAÇÃO LEGAL')
          }
          return
        }
        const doc = soDigitos(c[ix.doc] || '')
        if (doc.length !== 11 && doc.length !== 14) return
        rows.push(
          JSON.stringify({
            doc,
            cadastro: suf(cadastro),
            tipo: (c[ix.tipo] || '').slice(0, 40),
            nome: (c[ix.nome] || '').slice(0, 200),
            categoria: (c[ix.categoria] || '').slice(0, 200),
            orgao: (c[ix.orgao] || '').slice(0, 200),
            uf: (c[ix.uf] || '').slice(0, 4),
            esfera: (c[ix.esfera] || '').slice(0, 40),
            data_inicio: (c[ix.inicio] || '').slice(0, 20),
            data_fim: (c[ix.fim] || '').slice(0, 20),
            fundamentacao: (c[ix.fund] || '').slice(0, 300)
          })
        )
      })
    }
  }
  if (!rows.length) throw new Error('nenhuma sanção lida')
  onLog?.(`carregando ${rows.length} sanções…`)
  await bqLoad(
    'sancoes',
    [
      { name: 'doc', type: 'STRING' },
      { name: 'cadastro', type: 'STRING' },
      { name: 'tipo', type: 'STRING' },
      { name: 'nome', type: 'STRING' },
      { name: 'categoria', type: 'STRING' },
      { name: 'orgao', type: 'STRING' },
      { name: 'uf', type: 'STRING' },
      { name: 'esfera', type: 'STRING' },
      { name: 'data_inicio', type: 'STRING' },
      { name: 'data_fim', type: 'STRING' },
      { name: 'fundamentacao', type: 'STRING' }
    ],
    rows.join('\n'),
    ['doc']
  )
  onLog?.('sanções atualizadas.')
}
function suf(c: 'ceis' | 'cnep'): string {
  return c.toUpperCase()
}

// ---- Dívida Ativa (PGFN: Previdenciário + FGTS) ----
function trimestreAtual(): { ano: number; tri: number } {
  const d = new Date()
  return { ano: d.getFullYear(), tri: Math.floor(d.getMonth() / 3) + 1 }
}
type PgfnArq = 'Previdenciario' | 'FGTS' | 'Nao_Previdenciario'
async function pgfnUrl(tipoArq: PgfnArq): Promise<string | null> {
  let { ano, tri } = trimestreAtual()
  for (let i = 0; i < 6; i++) {
    const pasta = `${ano}_trimestre_${String(tri).padStart(2, '0')}`
    const url = `https://dadosabertos.pgfn.gov.br/${pasta}/Dados_abertos_${tipoArq}.zip`
    if (await existe(url)) return url
    tri--
    if (tri < 1) { tri = 4; ano-- }
  }
  const raiz = `https://dadosabertos.pgfn.gov.br/Dados_abertos_${tipoArq}.zip`
  return (await existe(raiz)) ? raiz : null
}
// Só PJ (14 dígitos) e só números por doc — mantém a memória baixa mesmo com o arquivo grande.
export async function atualizarPgfn(onLog?: (m: string) => void): Promise<void> {
  const agg = new Map<string, { t: number; n: number; uf: string; f: Set<string> }>()
  const fontes: [PgfnArq, string][] = [['Previdenciario', 'PREV'], ['FGTS', 'FGTS'], ['Nao_Previdenciario', 'NAOPREV']]
  for (const [tipoArq, fonte] of fontes) {
    const url = await pgfnUrl(tipoArq)
    if (!url) { onLog?.(`PGFN ${tipoArq} indisponível`); continue }
    const tmp = path.join(os.tmpdir(), `pgfn-${fonte}-${Date.now()}.zip`)
    onLog?.(`baixando PGFN ${tipoArq}…`)
    try {
      await baixarParaArquivo(url, tmp)
      onLog?.(`lendo PGFN ${tipoArq}…`)
      let ix: Record<string, number> | null = null
      await lerZipArquivo(tmp, (line) => {
        if (!line) return
        const c = splitCsv(line, ';')
        if (!ix) { ix = { doc: idxDe(c, 'CPF_CNPJ'), uf: idxDe(c, 'UF_DEVEDOR'), valor: idxDe(c, 'VALOR_CONSOLIDADO') }; return }
        const doc = soDigitos(c[ix.doc] || '')
        if (doc.length !== 14) return // só PJ
        const v = num(c[ix.valor] || '')
        let a = agg.get(doc)
        if (!a) { a = { t: 0, n: 0, uf: (c[ix.uf] || '').slice(0, 4), f: new Set() }; agg.set(doc, a) }
        a.t += v
        a.n += 1
        a.f.add(fonte)
      })
    } finally {
      try { await fs.promises.unlink(tmp) } catch { /* ignore */ }
    }
  }
  const rows: string[] = []
  for (const [doc, a] of agg) {
    if (a.t <= 0) continue
    rows.push(JSON.stringify({ doc, uf: a.uf, total: Math.round(a.t * 100) / 100, n: a.n, fontes: [...a.f].join(',') }))
  }
  if (!rows.length) throw new Error('nenhuma inscrição PGFN lida')
  onLog?.(`carregando ${rows.length} devedores…`)
  await bqLoad(
    'pgfn',
    [
      { name: 'doc', type: 'STRING' },
      { name: 'uf', type: 'STRING' },
      { name: 'total', type: 'FLOAT' },
      { name: 'n', type: 'INTEGER' },
      { name: 'fontes', type: 'STRING' }
    ],
    rows.join('\n'),
    ['doc']
  )
  onLog?.('dívida ativa (PGFN) atualizada.')
}


// ---- Restauração a partir do snapshot que viaja com o app ----
//
// POR QUE ISTO EXISTE
//
// Quatro das sete tabelas `raiox.*` foram carregadas à mão numa sessão de setembro e não
// têm código que as recrie: `ibama`, `cgu_integridade`, `trabalho_escravo` e
// `pgfn_inscricoes`. O projeto está em SANDBOX, onde toda tabela nasce com validade de 60
// dias — as quatro expiravam em 16/11/2026, e com elas o Raio-X perderia autuação
// ambiental, leniência/CEPIM, lista suja e o detalhe das inscrições em dívida ativa.
//
// Escrever os quatro raspadores antes daquela data era corrida contra o relógio por fonte
// oficial cujo endereço muda. Copiar as linhas para disco custou minutos e tirou o prazo
// do caminho: as quatro viajam em `resources/raiox-snapshot/` e voltam por load job, que
// é grátis.
//
// `pgfn_inscricoes` quase não entrou aqui: ela sai dos MESMOS zips que `atualizarPgfn` já
// baixa, então derivá-la parecia mais limpo que copiá-la. Mas são 4 milhões de linhas de
// detalhe, e o `bqLoad` recebe a carga como STRING — montar isso em memória na máquina de
// quem usa o app é pedir para estourar. Derivar exige antes um load por arquivo; até lá,
// a cópia é o que existe.
//
// Isto é rede de segurança, não a fonte. O dado congela na data do snapshot, e é por isso
// que `ensureBasesPublicas` só restaura quando a tabela está AUSENTE: havendo tabela viva,
// mesmo velha, ela é melhor que a cópia. A ingestão de verdade continua devendo.

const SNAPSHOT_TABELAS = ['ibama', 'cgu_integridade', 'trabalho_escravo', 'pgfn_inscricoes'] as const

/** Pasta resources (dev = raiz do projeto; empacotado = process.resourcesPath/resources). */
function snapshotDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'resources', 'raiox-snapshot')
    : path.join(__dirname, '../../resources/raiox-snapshot')
}

async function restaurarDoSnapshot(tabela: string, onLog?: (m: string) => void): Promise<boolean> {
  const dir = snapshotDir()
  const gz = path.join(dir, `${tabela}.ndjson.gz`)
  const esquema = path.join(dir, `${tabela}.schema.json`)
  if (!fs.existsSync(gz) || !fs.existsSync(esquema)) {
    onLog?.(`sem snapshot de ${tabela}`)
    return false
  }
  const fields = JSON.parse(await fs.promises.readFile(esquema, 'utf8')) as { name: string; type: string }[]
  const ndjson = zlib.gunzipSync(await fs.promises.readFile(gz)).toString('utf8')
  const n = ndjson ? ndjson.split('\n').length : 0
  if (!n) { onLog?.(`snapshot de ${tabela} vazio`); return false }
  onLog?.(`restaurando ${tabela} do snapshot (${n} linhas)…`)
  await bqLoad(tabela, fields, ndjson, ['doc'])
  onLog?.(`${tabela} restaurada.`)
  return true
}

// ---- auto-atualização ao abrir (velho ou ausente) ----
let _rodando = false
export async function ensureBasesPublicas(onLog?: (m: string) => void): Promise<void> {
  if (!redeDisponivel() || _rodando) return
  _rodando = true
  try {
    const sanc = await tabelaIdadeDias('sancoes')
    if (sanc > 20) {
      try { await atualizarSancoes(onLog) } catch (e) { onLog?.('falha sanções: ' + (e as Error).message) }
    }
    const pgfn = await tabelaIdadeDias('pgfn')
    let precisaPgfn = pgfn > 85
    if (!precisaPgfn && isFinite(pgfn)) {
      // tabela existe mas ainda sem o Não-Previdenciário? então completa.
      try {
        const j = await bq(`SELECT COUNT(*) c FROM \`${proj()}.raiox.pgfn\` WHERE fontes LIKE '%NAOPREV%'`)
        if ((Number(linhas(j)[0]?.c) || 0) === 0) precisaPgfn = true
      } catch { /* se falhar, não força */ }
    }
    if (precisaPgfn) {
      try { await atualizarPgfn(onLog) } catch (e) { onLog?.('falha PGFN: ' + (e as Error).message) }
    }
    // As tres sem pipeline proprio: so voltam do snapshot, e so quando sumiram de vez.
    // Tabela viva, ainda que velha, vale mais que copia congelada.
    for (const t of SNAPSHOT_TABELAS) {
      if (isFinite(await tabelaIdadeDias(t))) continue
      try { await restaurarDoSnapshot(t, onLog) } catch (e) { onLog?.(`falha ao restaurar ${t}: ` + (e as Error).message) }
    }
  } finally {
    _rodando = false
  }
}

// ---- Integridade: Lista Suja + IBAMA + CGU (leniência/CEPIM). Tabelas ausentes degradam sem quebrar.
export async function integridade(cnpj: string): Promise<Integridade> {
  const vazio: Integridade = { trabalhoEscravo: [], ibama: [], ibamaMultas: 0, ibamaAutos: 0, ibamaEmbargos: 0, cgu: [] }
  if (!redeDisponivel()) return { ...vazio, indisponivel: true }
  const doc = soDigitos(cnpj)
  if (doc.length !== 14) return { ...vazio, erro: 'CNPJ inválido.' }
  const out: Integridade = { ...vazio }
  const P = proj()
  // Lista Suja do Trabalho Escravo
  try {
    const j = await bq(`SELECT nome, uf, ano, estabelecimento, trabalhadores, cnae, decisao, inclusao FROM \`${P}.raiox.trabalho_escravo\` WHERE doc='${doc}' LIMIT 20`, { maxBytes: 2e9 })
    out.trabalhoEscravo = linhas(j).map((r) => ({
      nome: r.nome || '', uf: r.uf || '', ano: r.ano || '', estabelecimento: r.estabelecimento || '',
      trabalhadores: r.trabalhadores || '', cnae: r.cnae || '', decisao: r.decisao || '', inclusao: r.inclusao || ''
    })) as TrabalhoEscravo[]
  } catch { /* tabela ausente */ }
  // IBAMA (autos + embargos) — janela traz os totais exatos junto da amostra
  try {
    const j = await bq(
      `SELECT tipo, numero, data, valor, area, municipio, uf, descricao, gravidade, situacao,
         SUM(IF(tipo='AUTO', valor, 0)) OVER() AS multas,
         COUNTIF(tipo='AUTO') OVER() AS autos,
         COUNTIF(tipo='EMBARGO') OVER() AS embargos
       FROM \`${P}.raiox.ibama\` WHERE doc='${doc}' ORDER BY data DESC LIMIT 200`,
      { maxBytes: 3e9 }
    )
    const rows = linhas(j)
    if (rows.length) {
      out.ibamaMultas = Number(rows[0].multas) || 0
      out.ibamaAutos = Number(rows[0].autos) || 0
      out.ibamaEmbargos = Number(rows[0].embargos) || 0
      out.ibama = rows.map((r) => ({
        tipo: r.tipo || '', numero: r.numero || '', data: r.data || '',
        valor: r.valor != null ? Number(r.valor) : null, area: r.area != null ? Number(r.area) : null,
        municipio: r.municipio || '', uf: r.uf || '', descricao: r.descricao || '',
        gravidade: r.gravidade || '', situacao: r.situacao || ''
      })) as IbamaItem[]
    }
  } catch { /* tabela ausente */ }
  // CGU: acordos de leniência + CEPIM
  try {
    const j = await bq(`SELECT cadastro, nome, detalhe, orgao, data FROM \`${P}.raiox.cgu_integridade\` WHERE doc='${doc}' LIMIT 50`, { maxBytes: 2e9 })
    out.cgu = linhas(j).map((r) => ({ cadastro: r.cadastro || '', nome: r.nome || '', detalhe: r.detalhe || '', orgao: r.orgao || '', data: r.data || '' })) as CguItem[]
  } catch { /* tabela ausente */ }
  return out
}

// ---- consulta usada pela tela ----
export async function antecedentes(cnpj: string): Promise<Antecedentes> {
  if (!redeDisponivel()) return { sancoes: [], indisponivel: true }
  const doc = soDigitos(cnpj)
  if (doc.length !== 14 && doc.length !== 11) return { sancoes: [], erro: 'Documento inválido.' }
  try {
    const [idadeP, idadeS] = await Promise.all([tabelaIdadeDias('pgfn'), tabelaIdadeDias('sancoes')])
    if (!isFinite(idadeP) && !isFinite(idadeS)) return { sancoes: [], pendente: true }
    let divida: DividaAtiva | undefined
    let sancoes: Sancao[] = []
    if (isFinite(idadeP)) {
      const j = await bq(`SELECT total, n, fontes, uf FROM \`${proj()}.raiox.pgfn\` WHERE doc='${doc}' LIMIT 1`, { maxBytes: 2e9 })
      const r = linhas(j)[0]
      if (r) {
        divida = { total: Number(r.total) || 0, inscricoes: Number(r.n) || 0, fontes: r.fontes || '', uf: r.uf || undefined }
        // detalhe: lista das inscrições (tabela pgfn_inscricoes, clusterizada por doc)
        try {
          const ij = await bq(
            `SELECT numero, tipo_credito, situacao, data, ajuizado, valor, fonte FROM \`${proj()}.raiox.pgfn_inscricoes\` WHERE doc='${doc}' ORDER BY valor DESC LIMIT 300`,
            { maxBytes: 3e9 }
          )
          divida.itens = linhas(ij).map((x) => ({
            numero: x.numero || '',
            tipoCredito: x.tipo_credito || '',
            situacao: x.situacao || '',
            data: x.data || '',
            ajuizado: x.ajuizado === 'true',
            valor: Number(x.valor) || 0,
            fonte: x.fonte || ''
          }))
        } catch { /* tabela de detalhe ainda não carregada */ }
      }
    }
    if (isFinite(idadeS)) {
      const j = await bq(
        `SELECT cadastro, categoria, orgao, uf, esfera, data_inicio, data_fim, fundamentacao FROM \`${proj()}.raiox.sancoes\` WHERE doc='${doc}' ORDER BY data_inicio DESC LIMIT 50`,
        { maxBytes: 2e9 }
      )
      sancoes = linhas(j).map((r) => ({
        cadastro: r.cadastro || '',
        categoria: r.categoria || '',
        orgao: r.orgao || '',
        uf: r.uf || '',
        esfera: r.esfera || '',
        inicio: r.data_inicio || '',
        fim: r.data_fim || '',
        fundamentacao: r.fundamentacao || ''
      }))
    }
    return { divida, sancoes }
  } catch (e) {
    return { sancoes: [], erro: (e as Error).message }
  }
}
