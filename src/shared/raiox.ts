// Tipos e helpers puros do módulo Raio-X Patrimonial. Fica em arquivo próprio (não em
// shared/types.ts) para não encostar no contrato do Coletor. Importado por main e renderer.

export type EntradaReu = {
  cnpj: string // dígitos (normalizado no renderer); o main valida se tem 14
  processo?: string
  ajuizamento?: string | null // aaaa-mm-dd
  valor?: number | null
}

export type NivelSinal = 'crit' | 'aten' | 'viav' | 'info'

export type Sinal = { nivel: NivelSinal; titulo: string; detalhe: string; fundamento: string }

export type Socio = {
  nome_socio?: string
  cnpj_cpf_do_socio?: string // mascarado (6 dígitos) como a Receita divulga
  qualificacao_socio?: string
  data_entrada_sociedade?: string
  identificador_de_socio?: number // 1 = sócio PJ, 2 = PF
}

// Subconjunto da resposta da BrasilAPI que consumimos (todos confirmados na resposta real).
export type ReceitaCNPJ = {
  cnpj?: string
  razao_social?: string
  nome_fantasia?: string
  descricao_situacao_cadastral?: string
  data_situacao_cadastral?: string
  descricao_motivo_situacao_cadastral?: string
  data_inicio_atividade?: string
  capital_social?: number | string
  porte?: string
  cnae_fiscal_descricao?: string // atividade principal (BrasilAPI já traz legível)
  natureza_juridica?: string
  municipio?: string
  uf?: string
  descricao_tipo_de_logradouro?: string
  logradouro?: string
  numero?: string
  bairro?: string
  cep?: string
  ddd_telefone_1?: string
  ddd_telefone_2?: string
  email?: string
  qsa?: Socio[]
}

export type Analise = {
  situacao: string
  ativa: boolean
  dataSituacao: string | null
  abertura: string | null
  capital: number // pode ser NaN quando a Receita não informa
  socios: Socio[]
  sinais: Sinal[]
  peso: number
  veredito: 'Desconsideração' | 'Atenção' | 'Cautela' | 'Executar'
  baixaPosterior: boolean
  gapDias: number | null
}

// Erro é POR RÉU — nunca aborta o lote.
export type ResultadoReu = { entrada: EntradaReu; api?: ReceitaCNPJ; analise?: Analise; erro?: string }

// ---- Perfil (empresa OU sócio): ficha + ações judiciais (via motor CNJ DJEN+DataJud) ----
export type ContagemNV = { nome: string; n: number }
// 1 por processo casado no DataJud — base p/ cards por tipo, flags e filtro por UF (client-side).
export type PerfilProcesso = {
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
export type PerfilAcoes = {
  alvo: string
  djenPublicacoes: number
  processosDistintos: number
  processosCasados: number
  coberturaJoin: number
  totalAutor: number
  totalReu: number
  porPolo: ContagemNV[] // Ativo / Passivo / …
  porClasse: ContagemNV[]
  porTribunal: ContagemNV[]
  porResultado: ContagemNV[] // resultado das sentenças
  porAno: ContagemNV[]
  processos: PerfilProcesso[] // detalhe por processo (cards por tipo, flags, filtro por UF)
  serverErro: boolean
  semResultado: boolean
}
export type PerfilQuery = { cnpj?: string; nome?: string; max?: number } // max: 0 = todos
export type PerfilResultado = { alvo: string; ficha?: ReceitaCNPJ; acoes?: PerfilAcoes; erro?: string }
// Carregamento em duas fases: a ficha vem rápido (Receita); as ações carregam ao fundo (DJEN+DataJud).
export type PerfilFicha = { alvo: string; ficha?: ReceitaCNPJ; erro?: string }

// ---- Menções em Diários Oficiais (Querido Diário) ----
export type DiarioAmostra = { data: string; municipio: string; uf: string; trecho: string; url: string }
export type DiarioMencao = {
  termoCnpj: string | null // CNPJ formatado usado na busca
  termoNome: string | null
  totalCnpj: number
  totalNome: number
  porMunicipio: ContagemNV[]
  porUF: ContagemNV[]
  porAno: ContagemNV[]
  amostras: DiarioAmostra[]
  instavel: boolean // serviço do Querido Diário indisponível/instável
  erro?: string
}
export type DiarioQuery = { cnpj?: string; nome?: string }

// ---- Rede / vínculos (BigQuery + base aberta da Receita): sócio→empresas, endereço→empresas ----
export type EmpresaVinculo = {
  cnpjBasico?: string
  cnpj?: string
  razaoSocial: string
  nomeFantasia?: string
  qualificacao?: string // qualificação do sócio naquela empresa
  dataEntrada?: string
  logradouro?: string
  numero?: string
  bairro?: string
  situacao?: string // código Receita: 2=Ativa, 8=Baixada, 4=Inapta, 3=Suspensa, 1=Nula
  tipoSocio?: string // ao listar sócios de uma empresa: '1'=PJ, '2'=PF, '3'=estrangeiro
}
export type RedeResultado = { itens: EmpresaVinculo[]; total?: number; indisponivel?: boolean; erro?: string }
export type EnderecoQuery = { uf?: string; cep?: string; numero?: string }

// ---- Grupo econômico / patrimônio (agregações sobre a base da Receita, sob demanda) ----
export type GrupoEmpresa = {
  cnpjBasico: string
  razaoSocial: string
  capital: number | null
  uf: string | null
  situacao: string | null // código Receita
  viaSocio?: string // por qual sócio o vínculo chegou
}
export type GrupoResultado = {
  itens: GrupoEmpresa[]
  totalEmpresas: number
  capitalSomado: number
  ativas: number
  indisponivel?: boolean
  erro?: string
  truncado?: boolean
}
// Contagem de vínculos por sócio (detector de "sócio-hub"/laranja) — lote em 1 consulta.
export type ContagemSocio = { nomeNorm: string; n: number }
// Consolidação do próprio alvo: nº de estabelecimentos (matriz + filiais) e situação.
export type EstabItem = {
  cnpj: string
  uf: string | null
  situacao: string | null // código Receita
  dataSituacao: string | null
  nomeFantasia?: string
  matriz?: boolean
}
export type PatrimonioFicha = {
  estabelecimentos: number
  filiais: number
  ativos: number
  baixados: number
  itens: EstabItem[] // amostra (baixados primeiro) para a sanfona de detalhes
  indisponivel?: boolean
  erro?: string
}

// ---- Antecedentes públicos: Dívida Ativa da União (PGFN) + Sanções (CEIS/CNEP) ----
export type Sancao = {
  cadastro: string // CEIS | CNEP
  categoria: string
  orgao: string
  uf: string
  esfera: string
  inicio: string
  fim: string
  fundamentacao: string
}
export type InscricaoDivida = {
  numero: string
  tipoCredito: string
  situacao: string
  data: string
  ajuizado: boolean
  valor: number
  fonte: string // PREV | FGTS | NAOPREV
}
export type DividaAtiva = { total: number; inscricoes: number; fontes: string; uf?: string; itens?: InscricaoDivida[] }
export type Antecedentes = {
  divida?: DividaAtiva
  sancoes: Sancao[]
  pendente?: boolean // base ainda sendo baixada pela primeira vez
  indisponivel?: boolean // rede não configurada
  erro?: string
}

// ---- Integridade: Lista Suja (trabalho escravo) + IBAMA (ambiental) + CGU (leniência/CEPIM) ----
export type TrabalhoEscravo = {
  nome: string
  uf: string
  ano: string
  estabelecimento: string
  trabalhadores: string
  cnae: string
  decisao: string
  inclusao: string
}
export type IbamaItem = {
  tipo: string // AUTO (auto de infração) | EMBARGO
  numero: string
  data: string
  valor: number | null // multa (autos)
  area: number | null // hectares embargados
  municipio: string
  uf: string
  descricao: string
  gravidade: string
  situacao: string
}
export type CguItem = { cadastro: string; nome: string; detalhe: string; orgao: string; data: string } // LENIENCIA | CEPIM
export type Integridade = {
  trabalhoEscravo: TrabalhoEscravo[]
  ibama: IbamaItem[]
  ibamaMultas: number // soma das multas (autos)
  ibamaAutos: number
  ibamaEmbargos: number
  cgu: CguItem[]
  indisponivel?: boolean
  erro?: string
}

// Bens declarados à Justiça Eleitoral (TSE), quando a pessoa já foi candidata.
export type BemDeclarado = { tipo: string; descricao: string; valor: number }
export type BensDeclarados = {
  achou: boolean
  nome?: string
  ano?: number // ano da declaração mais recente encontrada
  uf?: string
  cargo?: string
  total: number
  itens: BemDeclarado[]
  historico?: { ano: number; total: number }[] // total por ano (evolução patrimonial declarada)
  indisponivel?: boolean
  erro?: string
}

// ---- cores semânticas (mesmas do protótipo) ----
export const COR: Record<NivelSinal, string> = { crit: '#B02A1F', aten: '#8C5A00', viav: '#1E5A3C', info: '#6E6E6A' }
export const COR_BG: Record<NivelSinal, string> = { crit: '#F6E4E1', aten: '#F6ECD8', viav: '#E2EFE8', info: '#E8E8E3' }
export function nivelDoVeredito(v: Analise['veredito']): NivelSinal {
  return v === 'Desconsideração' ? 'crit' : v === 'Executar' ? 'viav' : 'aten'
}

// ---- formatação / parse (puros) ----
export const digitos = (s: string): string => (s || '').replace(/\D/g, '')
export const fmtCNPJ = (c: string): string => c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')

// CNPJ completo da MATRIZ (ordem 0001) a partir do cnpj_basico (8 dígitos), com os 2 DV (mód-11).
// Usado para abrir a ficha da Receita quando só temos os 8 dígitos (grafo / vínculos de sócio).
export function cnpjMatriz(basico: string): string {
  const b = digitos(basico).slice(0, 8)
  if (b.length !== 8) return ''
  const base = b + '0001'
  const dv = (nums: string): number => {
    const pesos = nums.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    let soma = 0
    for (let i = 0; i < nums.length; i++) soma += Number(nums[i]) * pesos[i]
    const r = soma % 11
    return r < 2 ? 0 : 11 - r
  }
  const d1 = dv(base)
  const d2 = dv(base + d1)
  return base + d1 + d2
}
export const fmtData = (d?: string | null): string => (d ? d.split('-').reverse().join('/') : '—')
export const fmtBRL = (n: number | null | undefined): string =>
  n == null || isNaN(n) ? '—' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
export const diasEntre = (a: string, b: string): number => Math.round((new Date(b).getTime() - new Date(a).getTime()) / 86_400_000)
export const anosDe = (a?: string | null): number | null => (a ? Math.floor(diasEntre(a, new Date().toISOString().slice(0, 10)) / 365.25) : null)

export function parseData(s?: string): string | null {
  if (!s) return null
  const t = s.trim()
  let m = t.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (m) return `${m[3]}-${m[2]}-${m[1]}`
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return m ? t : null
}
export function parseValor(s?: string): number | null {
  if (!s) return null
  const t = s.trim().replace(/[R$\s.]/g, '').replace(',', '.')
  const n = parseFloat(t)
  return isNaN(n) ? null : n
}
