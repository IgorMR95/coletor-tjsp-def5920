// Cliente HTTP do Raio-X (forward: CNPJ -> dados) + orquestração do lote com throttle.
// Segue o padrão do Coletor: fetch global no processo MAIN (Electron 31 / Node 18+), sem libs.
// A camada reversa (sócio->empresas, endereço->empresas) NÃO entra aqui ainda — quando entrar,
// será um provedor à parte, sem mexer neste arquivo (a decisão da fonte ficou para depois).
import type { EntradaReu, ResultadoReu, ReceitaCNPJ, PerfilResultado, PerfilFicha, PerfilQuery, PerfilAcoes } from '../../shared/raiox'
import { analisar } from './sinais'
import { coletarEntidade, type RelatorioEntidade } from '../scrapers/cnj'

const BRASILAPI = 'https://brasilapi.com.br/api/cnpj/v1'
// Espelho equivalente (mesmo schema), caso a BrasilAPI fique instável: https://minhareceita.org/<cnpj>
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
const THROTTLE_MS = 1200 // obrigatório: não paralelizar contra API pública (mesma lição do e-SAJ)

const delay = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export async function consultarCnpj(cnpj: string): Promise<ReceitaCNPJ> {
  const res = await fetch(`${BRASILAPI}/${cnpj}`, { headers: { 'User-Agent': UA, Accept: 'application/json' } })
  if (res.status === 404) throw new Error('CNPJ não encontrado na base da Receita')
  if (res.status === 429) throw new Error('Limite de requisições atingido — aguarde um minuto')
  if (!res.ok) throw new Error(`Erro ${res.status} na consulta`)
  return (await res.json()) as ReceitaCNPJ
}

export interface RaioxProgress {
  (message: string, percentage: number): void
}

// Mapeia o relatório completo do motor CNJ para o recorte que a tela do Raio-X consome.
function mapAcoes(d: RelatorioEntidade): PerfilAcoes {
  const nv = (arr: { nome: string; n: number }[]): { nome: string; n: number }[] => arr.map((x) => ({ nome: x.nome, n: x.n }))
  const polo = (nome: string): number => d.porPolo.find((p) => p.nome === nome)?.n ?? 0
  return {
    alvo: d.alvo,
    djenPublicacoes: d.djenTotalComunicacoes,
    processosDistintos: d.processosDistintos,
    processosCasados: d.processosCasados,
    coberturaJoin: d.coberturaJoin,
    totalAutor: polo('Ativo'),
    totalReu: polo('Passivo'),
    porPolo: nv(d.porPolo),
    porClasse: nv(d.composicaoGeral.porClasse),
    porTribunal: d.tribunais.map((t) => ({ nome: t.sigla, n: t.total })),
    porResultado: nv(d.funilGeral.resultadoSentenca),
    porAno: nv(d.volAno),
    processos: d.processosDetalhe,
    serverErro: d.djenServerErro,
    semResultado: d.processosDistintos === 0
  }
}

// ---- Carregamento em DUAS FASES (a tela mostra a ficha na hora e carrega as ações ao fundo) ----

// FASE 1 (rápida): só a ficha da Receita (BrasilAPI). Busca por nome não resolve CNPJ → sem ficha.
export async function ficha(q: PerfilQuery): Promise<PerfilFicha> {
  const cnpj = (q.cnpj || '').replace(/\D/g, '')
  let f: ReceitaCNPJ | undefined
  if (cnpj.length === 14) {
    try {
      f = await consultarCnpj(cnpj)
    } catch {
      /* ficha é opcional — a tela segue com as ações */
    }
  }
  const alvo = (q.nome || f?.razao_social || '').trim()
  if (!alvo) return { alvo: '', erro: 'Informe um CNPJ válido (14 dígitos) ou o nome.' }
  return { alvo, ficha: f }
}

// FASE 2 (lenta): ações judiciais pelo nome, via motor nacional (DJEN + DataJud) do Coletor.
export async function acoes(q: PerfilQuery, onProgress?: RaioxProgress): Promise<PerfilAcoes | { erro: string }> {
  const alvo = (q.nome || '').trim()
  if (!alvo) return { erro: 'Sem alvo para as ações.' }
  const maxProcessos = q.max === 0 ? 0 : q.max && q.max > 0 ? q.max : 300
  const d = await coletarEntidade({ tipo: 'parte', query: alvo, maxProcessos }, onProgress)
  return mapAcoes(d)
}

// Perfil completo em uma chamada (mantido p/ compatibilidade; a tela usa ficha()+acoes()).
export async function perfil(q: PerfilQuery, onProgress?: RaioxProgress): Promise<PerfilResultado> {
  const fase1 = await ficha(q)
  if (fase1.erro || !fase1.alvo) return { alvo: fase1.alvo, ficha: fase1.ficha, erro: fase1.erro }
  const a = await acoes({ ...q, nome: fase1.alvo }, onProgress)
  return { alvo: fase1.alvo, ficha: fase1.ficha, acoes: 'erro' in a ? undefined : a }
}

// Analisa o lote em série (throttle 1,2s). Erro é POR RÉU — nunca aborta o lote.
// Ordena por peso decrescente: o que exige petição hoje fica no topo.
export async function analisarExecutados(reus: EntradaReu[], onProgress?: RaioxProgress): Promise<ResultadoReu[]> {
  const out: ResultadoReu[] = []
  for (let i = 0; i < reus.length; i++) {
    const reu = reus[i]
    const cnpj = (reu.cnpj || '').replace(/\D/g, '')
    onProgress?.(`Consultando ${i + 1} de ${reus.length}…`, Math.round((i / Math.max(reus.length, 1)) * 100))
    if (cnpj.length !== 14) {
      out.push({ entrada: reu, erro: 'CNPJ inválido (precisa de 14 dígitos)' })
      continue
    }
    try {
      const api = await consultarCnpj(cnpj)
      out.push({ entrada: { ...reu, cnpj }, api, analise: analisar(api, { ajuizamento: reu.ajuizamento, valor: reu.valor }) })
    } catch (e) {
      out.push({ entrada: { ...reu, cnpj }, erro: (e as Error).message })
    }
    if (i < reus.length - 1) await delay(THROTTLE_MS)
  }
  out.sort((a, b) => (b.analise?.peso ?? -1) - (a.analise?.peso ?? -1))
  onProgress?.('Concluído.', 100)
  return out
}
