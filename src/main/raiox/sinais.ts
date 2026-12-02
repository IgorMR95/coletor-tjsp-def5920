// Motor de sinais do Raio-X — FUNÇÃO PURA, sem I/O (testável sem rede). Portado 1:1 do
// protótipo raio-x-patrimonial.html (analisar()). O sinal principal é temporal: baixa na
// Receita posterior ao ajuizamento = dissolução irregular (Súmula 435/STJ, art. 50 CC).
import type { ReceitaCNPJ, Analise, Sinal, Socio } from '../../shared/raiox'
import { fmtData, fmtBRL, diasEntre, anosDe } from '../../shared/raiox'

export interface CtxAnalise {
  ajuizamento?: string | null // aaaa-mm-dd
  valor?: number | null
}

export function analisar(api: ReceitaCNPJ, ctx: CtxAnalise): Analise {
  const situacao = (api.descricao_situacao_cadastral || '').toUpperCase()
  const ativa = situacao === 'ATIVA'
  const dataSituacao = api.data_situacao_cadastral || null
  const abertura = api.data_inicio_atividade || null
  const capital = Number(api.capital_social)
  const socios: Socio[] = Array.isArray(api.qsa) ? api.qsa : []
  const sinais: Sinal[] = []
  let peso = 0
  const ajuiz = ctx.ajuizamento || null
  const valor = ctx.valor ?? null

  // 1. cruzamento temporal — o sinal que justifica o produto
  let baixaPosterior = false
  let gapDias: number | null = null
  if (ajuiz && !ativa && dataSituacao && dataSituacao > ajuiz) {
    baixaPosterior = true
    gapDias = diasEntre(ajuiz, dataSituacao)
    peso += 100
    sinais.push({
      nivel: 'crit',
      titulo: `Empresa ${situacao.toLowerCase()} depois do ajuizamento`,
      detalhe: `A ação foi ajuizada em ${fmtData(ajuiz)} e a empresa passou a ${situacao} em ${fmtData(dataSituacao)} — ${gapDias} dias depois. Motivo declarado: ${api.descricao_motivo_situacao_cadastral || 'não informado'}.`,
      fundamento: 'Dissolução irregular. Súmula 435/STJ; art. 50 do Código Civil.'
    })
  } else if (!ativa) {
    peso += 55
    sinais.push({
      nivel: 'aten',
      titulo: `Empresa ${situacao}`,
      detalhe:
        `Situação cadastral ${situacao} desde ${fmtData(dataSituacao)}. Motivo: ${api.descricao_motivo_situacao_cadastral || 'não informado'}.` +
        (ajuiz
          ? ' A mudança é anterior ao ajuizamento, então não caracteriza dissolução no curso do processo.'
          : ' Informe a data de ajuizamento para verificar se a baixa é posterior ao início da ação.'),
      fundamento: ajuiz ? 'Verificar se já havia dívida constituída na época.' : 'Sinal incompleto sem a data de ajuizamento.'
    })
  }

  // 2. capital social
  if (!isNaN(capital)) {
    if (valor && capital < valor) {
      peso += 30
      sinais.push({
        nivel: 'aten',
        titulo: 'Capital social menor que a execução',
        detalhe: `Capital declarado de ${fmtBRL(capital)} contra execução de ${fmtBRL(valor)}.`,
        fundamento: 'Indício de subcapitalização. Não é fraude por si só, mas pesa no conjunto.'
      })
    } else if (capital <= 1000 && !valor) {
      peso += 18
      sinais.push({
        nivel: 'aten',
        titulo: 'Capital social irrisório',
        detalhe: `Capital declarado de ${fmtBRL(capital)}. Informe o valor da execução para comparação direta.`,
        fundamento: 'Indício de subcapitalização.'
      })
    }
  }

  // 3. sócio que entrou depois do ajuizamento
  const novos = ajuiz ? socios.filter((s) => s.data_entrada_sociedade && s.data_entrada_sociedade > ajuiz) : []
  if (novos.length) {
    peso += 25
    sinais.push({
      nivel: 'aten',
      titulo: `${novos.length} ${novos.length > 1 ? 'sócios entraram' : 'sócio entrou'} após o ajuizamento`,
      detalhe: novos.map((s) => `${s.nome_socio} (${s.qualificacao_socio}) em ${fmtData(s.data_entrada_sociedade)}`).join(' · '),
      fundamento: 'Alteração societária no curso da ação. Verificar quem saiu no mesmo período — a API traz apenas o quadro atual.'
    })
  }

  // 4. empresa aberta depois do ajuizamento
  if (ajuiz && abertura && abertura > ajuiz) {
    peso += 20
    sinais.push({
      nivel: 'aten',
      titulo: 'Empresa constituída após o ajuizamento',
      detalhe: `Início de atividade em ${fmtData(abertura)}, posterior ao ajuizamento em ${fmtData(ajuiz)}.`,
      fundamento: 'Verificar sucessão de fato em relação à executada original.'
    })
  }

  // 5. sem quadro societário
  if (!socios.length) {
    sinais.push({
      nivel: 'info',
      titulo: 'Sem quadro societário registrado',
      detalhe: 'Típico de empresário individual, MEI ou empresa já baixada. Não há sócios para alcançar por desconsideração.',
      fundamento: 'Nesses casos a responsabilidade recai sobre a própria pessoa física titular.'
    })
  }

  // 6. situação favorável
  if (ativa && !sinais.some((s) => s.nivel === 'crit' || s.nivel === 'aten')) {
    sinais.push({
      nivel: 'viav',
      titulo: 'Empresa ativa, sem sinal de esvaziamento',
      detalhe: `Ativa desde ${fmtData(dataSituacao)}, em atividade há ${anosDe(abertura)} anos, capital de ${fmtBRL(capital)}.`,
      fundamento: 'Execução com perspectiva concreta. Seguir com pedidos de constrição.'
    })
  }

  let veredito: Analise['veredito']
  if (baixaPosterior) veredito = 'Desconsideração'
  else if (peso >= 40) veredito = 'Atenção'
  else if (peso > 0) veredito = 'Cautela'
  else veredito = 'Executar'

  return { situacao, ativa, dataSituacao, abertura, capital, socios, sinais, peso, veredito, baixaPosterior, gapDias }
}
