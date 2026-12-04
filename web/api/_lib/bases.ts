// Antecedentes (PGFN + sanções CEIS/CNEP) e integridade (MTE, IBAMA, CGU), portados de
// src/main/raiox/basesPublicas.ts. Só as CONSULTAS: a atualização das bases continua no app desktop.
import { bq, linhas, proj, redeDisponivel } from './bigquery.js'
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Antecedentes = any; type Sancao = any; type DividaAtiva = any; type Integridade = any; type TrabalhoEscravo = any; type IbamaItem = any; type CguItem = any
const soDigitos = (s: string): string => (s || '').replace(/\D/g, '')

async function tabelaIdadeDias(tableId: string): Promise<number> {
  try {
    const j = await bq(`SELECT last_modified_time FROM \`${proj()}.raiox.__TABLES__\` WHERE table_id='${tableId}'`)
    const ms = Number(linhas(j)[0]?.last_modified_time)
    return ms ? (Date.now() - ms) / 86_400_000 : Infinity
  } catch {
    return Infinity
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
