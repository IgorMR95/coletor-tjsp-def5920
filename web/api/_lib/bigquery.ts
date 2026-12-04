// Consultas ao BigQuery do Raio-X (rede societária, bens, grupo econômico), portadas de
// src/main/raiox/bigquery.ts do app desktop. Diferença: a chave da service account vem da
// variável de ambiente RAIOX_BQ_KEY (JSON puro ou em base64), configurada no painel da Vercel.
// Nunca é enviada ao navegador.
import * as crypto from 'crypto'
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type EmpresaVinculo = any; type RedeResultado = any; type EnderecoQuery = any; type GrupoEmpresa = any; type GrupoResultado = any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ContagemSocio = any; type PatrimonioFicha = any; type EstabItem = any; type BensDeclarados = any; type BemDeclarado = any

interface SAKey { project_id: string; client_email: string; private_key: string; token_uri?: string }

let KEY: SAKey | null | undefined
function loadKey(): SAKey | null {
  if (KEY !== undefined) return KEY
  const raw = (process.env.RAIOX_BQ_KEY || '').trim()
  try {
    KEY = raw ? (JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8')) as SAKey) : null
  } catch {
    KEY = null
  }
  return KEY
}
export function redeDisponivel(): boolean {
  return !!loadKey()
}

const b64url = (b: Buffer | string): string => Buffer.from(b).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
let _tok: string | null = null
let _exp = 0
export async function token(): Promise<string> {
  const key = loadKey()
  if (!key) throw new Error('BigQuery não configurado (chave ausente).')
  if (_tok && Date.now() < _exp) return _tok
  const now = Math.floor(Date.now() / 1000)
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claim = b64url(JSON.stringify({ iss: key.client_email, scope: 'https://www.googleapis.com/auth/bigquery', aud: key.token_uri || 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }))
  const input = header + '.' + claim
  const sig = crypto.createSign('RSA-SHA256').update(input).sign(key.private_key)
  const jwt = input + '.' + b64url(sig)
  const res = await fetch(key.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt })
  })
  const j = (await res.json()) as { access_token?: string }
  if (!j.access_token) throw new Error('Falha de autenticação no BigQuery.')
  _tok = j.access_token
  _exp = Date.now() + 50 * 60 * 1000
  return _tok
}

interface BQParam { name: string; parameterType: { type: string }; parameterValue: { value: string } }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function bq(sql: string, opts: { params?: BQParam[]; maxBytes?: number } = {}): Promise<any> {
  const key = loadKey()!
  const tok = await token()
  const body: Record<string, unknown> = { query: sql, useLegacySql: false, location: 'US', timeoutMs: 120000 }
  body.maximumBytesBilled = String(opts.maxBytes || 5e9)
  if (opts.params) { body.parameterMode = 'NAMED'; body.queryParameters = opts.params }
  const res = await fetch(`https://bigquery.googleapis.com/bigquery/v2/projects/${key.project_id}/queries`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  const j = await res.json()
  if (j.error) throw new Error(j.error.message || 'Erro no BigQuery')
  return j
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function linhas(j: any): Record<string, string>[] {
  const cols: string[] = (j.schema?.fields || []).map((f: { name: string }) => f.name)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (j.rows || []).map((r: any) => Object.fromEntries(r.f.map((c: { v: string }, i: number) => [cols[i], c.v])))
}
const P = (name: string, value: string): BQParam => ({ name, parameterType: { type: 'STRING' }, parameterValue: { value } })
const normNome = (s: string): string => (s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()

export function proj(): string {
  return loadKey()!.project_id
}

// ---- última partição da base pública (barato via INFORMATION_SCHEMA.PARTITIONS) ----
let _ref: string | null = null
let _refAt = 0
async function latestRef(): Promise<string> {
  if (_ref && Date.now() - _refAt < 24 * 3600 * 1000) return _ref
  // A Base dos Dados esconde dos usuários gratuitos os meses mais recentes (política de linhas):
  // a partição existe e tem linhas, mas a consulta volta vazia. Por isso testa, do mais novo para
  // o mais antigo, a primeira partição que de fato devolve linhas (cada teste lê só a coluna de data
  // de uma partição da tabela de sócios, ~0,2 GB).
  const j = await bq("SELECT partition_id AS p FROM `basedosdados.br_rf_cnpj.INFORMATION_SCHEMA.PARTITIONS` WHERE table_name='socios' AND REGEXP_CONTAINS(partition_id, r'^\\d{6}$') ORDER BY partition_id DESC LIMIT 12")
  let achada: string | null = null
  for (const { p } of linhas(j)) {
    const c = await bq(
      'SELECT COUNT(*) AS n FROM `basedosdados.br_rf_cnpj.socios` WHERE data_referencia=PARSE_DATE(\'%Y%m\',@p)',
      { params: [P('p', p)], maxBytes: 1e9 }
    )
    if (Number(linhas(c)[0]?.n) > 0) { achada = p; break }
  }
  if (!achada) throw new Error('Não foi possível achar um mês disponível da base do CNPJ.')
  _ref = achada
  _refAt = Date.now()
  return _ref
}

// ---- rebuild automático da socios_slim (>25 dias ou ausente) ----
let _slimOK = false
async function ensureSlim(): Promise<void> {
  if (_slimOK) return
  const pr = proj()
  let idadeDias = Infinity
  let existe = false
  try {
    const j = await bq(`SELECT last_modified_time, row_count FROM \`${pr}.raiox.__TABLES__\` WHERE table_id='socios_slim'`)
    const ms = Number(linhas(j)[0]?.last_modified_time)
    // tabela vazia (ex.: montada com um mês que a fonte esconde) conta como ausente
    if (ms && Number(linhas(j)[0]?.row_count) > 0) { existe = true; idadeDias = (Date.now() - ms) / 86_400_000 }
  } catch {
    /* dataset/tabela ainda não existe */
  }
  if (existe && idadeDias <= 25) { _slimOK = true; return }
  // (re)constrói
  await bq(`CREATE SCHEMA IF NOT EXISTS \`${pr}.raiox\``)
  const ref = await latestRef()
  await bq(
    `CREATE OR REPLACE TABLE \`${pr}.raiox.socios_slim\` CLUSTER BY nome_norm AS
     SELECT s.cnpj_basico,
       REGEXP_REPLACE(NORMALIZE(UPPER(s.nome), NFD), r'\\p{Mn}', '') AS nome_norm,
       s.nome, s.tipo, s.documento AS cpf_mascara, s.qualificacao, s.data_entrada_sociedade, e.razao_social
     FROM \`basedosdados.br_rf_cnpj.socios\` s
     LEFT JOIN (SELECT cnpj_basico, razao_social FROM \`basedosdados.br_rf_cnpj.empresas\` WHERE data_referencia=PARSE_DATE('%Y%m',@ref)) e USING (cnpj_basico)
     WHERE s.data_referencia=PARSE_DATE('%Y%m',@ref)`,
    { params: [P('ref', ref)], maxBytes: 30e9 }
  )
  _slimOK = true
}

// ---- API pública do módulo ----
export async function empresasPorSocio(nome: string): Promise<RedeResultado> {
  if (!redeDisponivel()) return { itens: [], indisponivel: true }
  const n = normNome(nome)
  if (n.length < 4) return { itens: [], erro: 'Nome muito curto para busca.' }
  try {
    await ensureSlim()
    const j = await bq(
      `SELECT razao_social, cnpj_basico, qualificacao, data_entrada_sociedade
       FROM \`${proj()}.raiox.socios_slim\` WHERE nome_norm=@n ORDER BY razao_social LIMIT 300`,
      { params: [P('n', n)], maxBytes: 4e9 }
    )
    const itens: EmpresaVinculo[] = linhas(j).map((r) => ({
      cnpjBasico: r.cnpj_basico,
      razaoSocial: r.razao_social || '(sem razão social)',
      qualificacao: r.qualificacao,
      dataEntrada: r.data_entrada_sociedade
    }))
    return { itens, total: itens.length }
  } catch (e) {
    return { itens: [], erro: (e as Error).message }
  }
}

// Sócios de uma empresa (por cnpj_basico) — usado no grafo de rede para expandir empresa → sócios.
// Sócio PJ (tipo='1') traz o cnpj_basico do controlador em cpf_mascara → dá para "subir a cadeia".
export async function sociosDaEmpresa(cnpjBasico: string): Promise<RedeResultado> {
  if (!redeDisponivel()) return { itens: [], indisponivel: true }
  const cb = (cnpjBasico || '').replace(/\D/g, '').slice(0, 8)
  if (cb.length !== 8) return { itens: [], erro: 'CNPJ base inválido.' }
  try {
    await ensureSlim()
    const j = await bq(
      `SELECT nome, qualificacao, tipo, cpf_mascara FROM \`${proj()}.raiox.socios_slim\` WHERE cnpj_basico=@cb ORDER BY nome LIMIT 80`,
      { params: [P('cb', cb)], maxBytes: 3e9 }
    )
    const itens: EmpresaVinculo[] = linhas(j).map((r) => {
      const pj = r.tipo === '1'
      const cbSocio = pj ? (r.cpf_mascara || '').replace(/\D/g, '').slice(0, 8) : ''
      return {
        razaoSocial: r.nome,
        qualificacao: r.qualificacao,
        tipoSocio: r.tipo,
        cnpjBasico: cbSocio.length === 8 ? cbSocio : undefined
      }
    })
    return { itens, total: itens.length }
  } catch (e) {
    return { itens: [], erro: (e as Error).message }
  }
}

// Contagem de vínculos societários por sócio (detector de "sócio-hub"/laranja).
// Lote em 1 consulta com IN-list sobre a chave de cluster (nome_norm) → poda barata (~MB).
export async function contagemPorSocio(nomes: string[]): Promise<ContagemSocio[]> {
  if (!redeDisponivel()) return []
  const alvos = [...new Set(nomes.map(normNome).filter((n) => n.length >= 4))]
  if (!alvos.length) return []
  try {
    await ensureSlim()
    const params = alvos.map((n, i) => P('n' + i, n))
    const inList = alvos.map((_, i) => '@n' + i).join(',')
    const j = await bq(
      `SELECT nome_norm, COUNT(DISTINCT cnpj_basico) AS n
       FROM \`${proj()}.raiox.socios_slim\` WHERE nome_norm IN (${inList}) GROUP BY nome_norm`,
      { params, maxBytes: 3e9 }
    )
    return linhas(j).map((r) => ({ nomeNorm: r.nome_norm, n: Number(r.n) || 0 }))
  } catch {
    return []
  }
}

// Consolidação do próprio alvo: contagem (janela = exata) + amostra de estabelecimentos numa varredura só.
export async function patrimonioFicha(cnpjBasico: string): Promise<PatrimonioFicha> {
  const vazio: PatrimonioFicha = { estabelecimentos: 0, filiais: 0, ativos: 0, baixados: 0, itens: [] }
  if (!redeDisponivel()) return { ...vazio, indisponivel: true }
  const cb = (cnpjBasico || '').replace(/\D/g, '').slice(0, 8)
  if (cb.length !== 8) return { ...vazio, erro: 'CNPJ base inválido.' }
  try {
    const ref = await latestRef()
    const j = await bq(
      `SELECT cnpj, sigla_uf, situacao_cadastral, CAST(data_situacao_cadastral AS STRING) AS data_situacao, identificador_matriz_filial,
         COUNT(*) OVER() AS total,
         COUNTIF(identificador_matriz_filial='2') OVER() AS filiais,
         COUNTIF(situacao_cadastral='2') OVER() AS ativos,
         COUNTIF(situacao_cadastral='8') OVER() AS baixados
       FROM \`basedosdados.br_rf_cnpj.estabelecimentos\`
       WHERE data_referencia=PARSE_DATE('%Y%m',@ref) AND cnpj_basico=@cb
       ORDER BY (situacao_cadastral='8') DESC, cnpj
       LIMIT 300`,
      { params: [P('ref', ref), P('cb', cb)], maxBytes: 6e9 }
    )
    const rows = linhas(j)
    const r0 = rows[0] || {}
    const itens: EstabItem[] = rows.map((r) => ({
      cnpj: r.cnpj,
      uf: r.sigla_uf || null,
      situacao: r.situacao_cadastral || null,
      dataSituacao: r.data_situacao || null,
      nomeFantasia: r.nome_fantasia,
      matriz: r.identificador_matriz_filial === '1'
    }))
    return {
      estabelecimentos: Number(r0.total) || 0,
      filiais: Number(r0.filiais) || 0,
      ativos: Number(r0.ativos) || 0,
      baixados: Number(r0.baixados) || 0,
      itens
    }
  } catch (e) {
    return { ...vazio, erro: (e as Error).message }
  }
}

// Bens declarados à Justiça Eleitoral (TSE) por nome — quando a pessoa já foi candidata.
// Consulta direta (tabelas pequenas, ~0,7 GB); pega a declaração mais recente + histórico por ano.
export async function bensDeclarados(nome: string): Promise<BensDeclarados> {
  if (!redeDisponivel()) return { achou: false, total: 0, itens: [], indisponivel: true }
  const n = normNome(nome)
  if (n.length < 5) return { achou: false, total: 0, itens: [], erro: 'Nome muito curto.' }
  try {
    const j = await bq(
      `SELECT c.nome, b.ano, b.sigla_uf, c.cargo, b.tipo_item, b.descricao_item, b.valor_item
       FROM \`basedosdados.br_tse_eleicoes.bens_candidato\` b
       JOIN \`basedosdados.br_tse_eleicoes.candidatos\` c
         ON b.ano=c.ano AND b.sigla_uf=c.sigla_uf AND b.sequencial_candidato=c.sequencial
       WHERE REGEXP_REPLACE(NORMALIZE(UPPER(c.nome), NFD), r'\\p{Mn}', '') = @n
       ORDER BY b.ano DESC LIMIT 400`,
      { params: [P('n', n)], maxBytes: 3e9 }
    )
    const rows = linhas(j)
    if (!rows.length) return { achou: false, total: 0, itens: [] }
    // total por ano (evolução) e detalhe da declaração mais recente
    const porAno = new Map<number, number>()
    for (const r of rows) { const a = Number(r.ano); porAno.set(a, (porAno.get(a) ?? 0) + (Number(r.valor_item) || 0)) }
    const historico = [...porAno.entries()].map(([ano, total]) => ({ ano, total })).sort((a, b) => b.ano - a.ano)
    const anoMax = historico[0].ano
    const recentes = rows.filter((r) => Number(r.ano) === anoMax)
    const itens: BemDeclarado[] = recentes.map((r) => ({ tipo: r.tipo_item || '—', descricao: r.descricao_item || '', valor: Number(r.valor_item) || 0 }))
      .sort((a, b) => b.valor - a.valor)
    return {
      achou: true,
      nome: recentes[0]?.nome,
      ano: anoMax,
      uf: recentes[0]?.sigla_uf,
      cargo: recentes[0]?.cargo,
      total: itens.reduce((s, x) => s + x.valor, 0),
      itens,
      historico
    }
  } catch (e) {
    return { achou: false, total: 0, itens: [], erro: (e as Error).message }
  }
}

// Grupo econômico: empresas ligadas ao alvo por sócios em comum (1 salto).
//  - sócio PF → empresas onde o MESMO nome_norm aparece como sócio (poda por cluster, barato/sócio)
//  - sócio PJ → o próprio cnpj_basico do controlador entra no grupo
// Depois agrega capital/situação/UF numa consulta à partição atual (empresas + estabelecimentos matriz).
export async function grupoEconomico(cnpjBasico: string): Promise<GrupoResultado> {
  const vazio: GrupoResultado = { itens: [], totalEmpresas: 0, capitalSomado: 0, ativas: 0 }
  if (!redeDisponivel()) return { ...vazio, indisponivel: true }
  const cb = (cnpjBasico || '').replace(/\D/g, '').slice(0, 8)
  if (cb.length !== 8) return { ...vazio, erro: 'CNPJ base inválido.' }
  try {
    await ensureSlim()
    // 1) sócios do alvo
    const socios = await sociosDaEmpresa(cb)
    // vínculo: cnpj_basico → nome do sócio que ligou
    const via = new Map<string, string>()
    via.set(cb, 'alvo')
    for (const s of socios.itens) {
      if (s.tipoSocio === '1' && s.cnpjBasico) via.set(s.cnpjBasico, s.razaoSocial) // sócio PJ
    }
    // 2) para cada sócio PF, empresas com o mesmo nome_norm (poda por cluster)
    const pfs = socios.itens.filter((s) => s.tipoSocio !== '1' && s.razaoSocial)
    const nomes: string[] = [...new Set<string>(pfs.map((s) => normNome(s.razaoSocial)).filter((n) => n.length >= 4))]
    if (nomes.length) {
      const params = nomes.map((n, i) => P('n' + i, n))
      const inList = nomes.map((_, i) => '@n' + i).join(',')
      const j = await bq(
        `SELECT DISTINCT cnpj_basico, nome_norm FROM \`${proj()}.raiox.socios_slim\` WHERE nome_norm IN (${inList}) LIMIT 400`,
        { params, maxBytes: 3e9 }
      )
      for (const r of linhas(j)) if (r.cnpj_basico && !via.has(r.cnpj_basico)) via.set(r.cnpj_basico, r.nome_norm)
    }
    const cbs = [...via.keys()]
    const truncado = cbs.length > 300
    const alvoList = cbs.slice(0, 300)
    // 3) agrega dados cadastrais do grupo (empresas + matriz p/ UF/situação)
    const ref = await latestRef()
    const params = alvoList.map((c, i) => P('c' + i, c)).concat([P('ref', ref)])
    const inList = alvoList.map((_, i) => '@c' + i).join(',')
    const j2 = await bq(
      `SELECT emp.cnpj_basico, emp.razao_social, emp.capital_social, est.sigla_uf, est.situacao_cadastral
       FROM \`basedosdados.br_rf_cnpj.empresas\` emp
       LEFT JOIN (
         SELECT cnpj_basico, sigla_uf, situacao_cadastral FROM \`basedosdados.br_rf_cnpj.estabelecimentos\`
         WHERE data_referencia=PARSE_DATE('%Y%m',@ref) AND identificador_matriz_filial='1' AND cnpj_basico IN (${inList})
       ) est USING (cnpj_basico)
       WHERE emp.data_referencia=PARSE_DATE('%Y%m',@ref) AND emp.cnpj_basico IN (${inList})`,
      { params, maxBytes: 12e9 }
    )
    const itens: GrupoEmpresa[] = linhas(j2).map((r) => ({
      cnpjBasico: r.cnpj_basico,
      razaoSocial: r.razao_social || '(sem razão social)',
      capital: r.capital_social != null ? Number(r.capital_social) : null,
      uf: r.sigla_uf || null,
      situacao: r.situacao_cadastral || null,
      viaSocio: via.get(r.cnpj_basico)
    }))
    itens.sort((a, b) => (b.capital || 0) - (a.capital || 0))
    const capitalSomado = itens.reduce((s, e) => s + (e.capital || 0), 0)
    const ativas = itens.filter((e) => e.situacao === '2').length
    return { itens, totalEmpresas: itens.length, capitalSomado, ativas, truncado }
  } catch (e) {
    return { ...vazio, erro: (e as Error).message }
  }
}

export async function empresasPorEndereco(q: EnderecoQuery): Promise<RedeResultado> {
  if (!redeDisponivel()) return { itens: [], indisponivel: true }
  const uf = (q.uf || '').toUpperCase().trim()
  const cep = (q.cep || '').replace(/\D/g, '')
  const numero = (q.numero || '').trim()
  if (uf.length !== 2 || cep.length !== 8) return { itens: [], erro: 'Informe UF (2 letras) e CEP (8 dígitos).' }
  try {
    const ref = await latestRef()
    const params = [P('uf', uf), P('cep', cep), P('ref', ref)]
    let filtroNum = ''
    if (numero) { filtroNum = ' AND e.numero=@num'; params.push(P('num', numero)) }
    const j = await bq(
      `SELECT e.cnpj, emp.razao_social, e.nome_fantasia, e.logradouro, e.numero, e.bairro, e.situacao_cadastral
       FROM \`basedosdados.br_rf_cnpj.estabelecimentos\` e
       LEFT JOIN (SELECT cnpj_basico, razao_social FROM \`basedosdados.br_rf_cnpj.empresas\` WHERE data_referencia=PARSE_DATE('%Y%m',@ref)) emp USING (cnpj_basico)
       WHERE e.data_referencia=PARSE_DATE('%Y%m',@ref) AND e.sigla_uf=@uf AND e.cep=@cep${filtroNum}
       ORDER BY e.situacao_cadastral, emp.razao_social LIMIT 300`,
      { params, maxBytes: 8e9 }
    )
    const itens: EmpresaVinculo[] = linhas(j).map((r) => ({
      cnpj: r.cnpj,
      razaoSocial: r.razao_social || r.nome_fantasia || '(sem nome)',
      nomeFantasia: r.nome_fantasia,
      logradouro: r.logradouro,
      numero: r.numero,
      bairro: r.bairro,
      situacao: r.situacao_cadastral
    }))
    return { itens, total: itens.length }
  } catch (e) {
    return { itens: [], erro: (e as Error).message }
  }
}
