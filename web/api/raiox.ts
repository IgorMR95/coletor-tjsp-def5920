// Função da Vercel: consultas do Raio-X que dependem do BigQuery.
// A chave da service account fica só aqui (variável RAIOX_BQ_KEY); o navegador nunca a vê.
//
// Proteções de custo, já que o site é público:
//  - só ações de uma lista fechada, com entrada validada;
//  - toda consulta tem teto de bytes cobrados (5 GB por padrão; ver _lib/bigquery.ts);
//  - limite de requisições por IP nesta instância (best-effort);
//  - teto diário opcional via RAIOX_MAX_REQ_DIA (contado por instância).
import {
  redeDisponivel, empresasPorSocio, sociosDaEmpresa, contagemPorSocio, patrimonioFicha,
  bensDeclarados, grupoEconomico, empresasPorEndereco
} from './_lib/bigquery.js'
import { antecedentes, integridade } from './_lib/bases.js'

const JANELA_MS = 10 * 60 * 1000
const MAX_POR_IP = 60
const porIp = new Map<string, number[]>()
let dia = '', noDia = 0

const digitos = (v: unknown): string => (typeof v === 'string' ? v.replace(/\D/g, '') : '')
const texto = (v: unknown, max = 120): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')

function exigeNome(v: unknown): string {
  const s = texto(v)
  if (s.length < 4) throw new Error('Nome muito curto.')
  return s
}
function exigeBasico(v: unknown): string {
  const d = digitos(v)
  if (d.length !== 8) throw new Error('CNPJ básico inválido (8 dígitos).')
  return d
}
function exigeDoc(v: unknown): string {
  const d = digitos(v)
  if (d.length !== 14 && d.length !== 11) throw new Error('Documento inválido.')
  return d
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ACOES: Record<string, (arg: any) => Promise<unknown>> = {
  status: async () => ({ ok: redeDisponivel() }),
  socioEmpresas: (a) => empresasPorSocio(exigeNome(a)),
  sociosDaEmpresa: (a) => sociosDaEmpresa(exigeBasico(a)),
  grupoEconomico: (a) => grupoEconomico(exigeBasico(a)),
  patrimonio: (a) => patrimonioFicha(exigeBasico(a)),
  bens: (a) => bensDeclarados(exigeNome(a)),
  contagemSocios: (a) => {
    if (!Array.isArray(a)) throw new Error('Lista de nomes inválida.')
    return contagemPorSocio(a.slice(0, 30).map((n) => texto(n)).filter((n) => n.length >= 4))
  },
  enderecoEmpresas: (a) => {
    const uf = texto(a?.uf, 2).toUpperCase()
    const cep = digitos(a?.cep)
    if (!/^[A-Z]{2}$/.test(uf) || cep.length !== 8) throw new Error('Endereço inválido (UF + CEP).')
    return empresasPorEndereco({ uf, cep, numero: texto(a?.numero, 12) || undefined })
  },
  antecedentes: (a) => antecedentes(exigeDoc(a)),
  integridade: (a) => integridade(exigeDoc(a))
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function handler(req: any, res: any): Promise<void> {
  if (req.method !== 'POST') { res.status(405).json({ erro: 'Método não permitido' }); return }
  const { acao, arg } = req.body ?? {}
  const fn = typeof acao === 'string' ? ACOES[acao] : undefined
  if (!fn) { res.status(400).json({ erro: 'Ação desconhecida' }); return }

  if (acao !== 'status') {
    if (!redeDisponivel()) { res.status(503).json({ erro: 'Consulta ao BigQuery não configurada neste site.' }); return }
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'anon'
    const agora = Date.now()
    const hist = (porIp.get(ip) || []).filter((t) => agora - t < JANELA_MS)
    if (hist.length >= MAX_POR_IP) { res.status(429).json({ erro: 'Muitas consultas seguidas. Aguarde alguns minutos.' }); return }
    hist.push(agora)
    porIp.set(ip, hist)
    const hoje = new Date().toISOString().slice(0, 10)
    if (hoje !== dia) { dia = hoje; noDia = 0 }
    const teto = Number(process.env.RAIOX_MAX_REQ_DIA || 0)
    if (teto && ++noDia > teto) { res.status(429).json({ erro: 'Limite diário de consultas deste site atingido. Tente amanhã.' }); return }
  }

  try {
    res.status(200).json(await fn(arg))
  } catch (e) {
    res.status(400).json({ erro: (e as Error).message || 'Falha na consulta' })
  }
}
