// Serviço de IA (Gemini) — análise estratégica opcional. A API key vem do usuário.
import { GoogleGenAI, Type } from '@google/genai'
import type {
  AnaliseEstrategica,
  AnaliseSentenca,
  IaConfig,
  IaTemplate,
  RelatorioUnificado
} from '@shared/types'

const TEMPLATES: Record<Exclude<IaTemplate, 'custom'>, { titulo: string; instrucao: string }> = {
  passivo: {
    titulo: 'Análise de Passivo / Risco',
    instrucao:
      'Atue como consultor de gestão de passivo judicial. Estime a exposição e o risco da parte-alvo a partir do volume de processos, resultados das sentenças e condenações. Aponte padrões de risco, concentração por assunto/vara, e 3 a 5 ações concretas de mitigação.'
  },
  exito: {
    titulo: 'Taxa de Êxito por Assunto/Vara',
    instrucao:
      'Atue como analista de jurimetria. Resuma as taxas de procedência/improcedência/parcial por assunto, classe, vara e magistrado. Aponte tendências, onde há maior e menor êxito, e recomendações estratégicas de teses e foros.'
  },
  tempo: {
    titulo: 'Tempo de Tramitação',
    instrucao:
      'Atue como analista de jurimetria temporal. Analise o tempo médio até a sentença (e até julgamento de recurso, quando houver) por assunto, classe e vara. Identifique gargalos, varas mais rápidas/lentas e implicações estratégicas.'
  }
}

function buildSummary(data: RelatorioUnificado[]): unknown[] {
  return data.slice(0, 60).map((d) => ({
    processo: d.numero,
    classe: d.classe,
    assunto: d.assunto,
    vara: d.vara_atual,
    comarca: d.comarca,
    valor_acao: d.valor_acao,
    resultado: d.resultado_sentenca,
    tem_2grau: d.tem_segundo_grau,
    tempo_dias: d.tempo_ate_sentenca_dias,
    partes: d.partes_raw
  }))
}

export async function gerarAnaliseEstrategica(
  data: RelatorioUnificado[],
  ia: IaConfig,
  queryAlvo: string
): Promise<AnaliseEstrategica> {
  if (!ia.apiKey) throw new Error('API key do Gemini não informada.')
  const ai = new GoogleGenAI({ apiKey: ia.apiKey })
  const model = ia.modelo || 'gemini-2.0-flash'

  const tplInstrucao =
    ia.template === 'custom'
      ? ia.promptCustom || 'Faça uma análise jurídica estratégica geral dos dados.'
      : TEMPLATES[ia.template].instrucao
  const titulo =
    ia.template === 'custom' ? 'Análise personalizada' : TEMPLATES[ia.template].titulo

  const stats = {
    total: data.length,
    com_sentenca: data.filter((d) => d.tem_sentenca).length,
    com_2grau: data.filter((d) => d.tem_segundo_grau).length
  }

  const prompt = `Você é um consultor jurídico sênior. Alvo da pesquisa: "${queryAlvo}".

TAREFA:
${tplInstrucao}

Dados consolidados (estatísticas): ${JSON.stringify(stats)}
Amostra de processos (até 60): ${JSON.stringify(buildSummary(data))}

Responda em português, formato Markdown, bem estruturado (títulos, listas, tabelas quando útil). Não invente números: baseie-se nos dados fornecidos.`

  const response = await ai.models.generateContent({ model, contents: prompt })
  const texto = response.text || 'Sem resposta da IA.'
  return { titulo, texto_markdown: texto }
}

export async function analisarSentenca(
  fullText: string,
  targetName: string,
  ia: IaConfig
): Promise<AnaliseSentenca> {
  if (!fullText || fullText.length < 50)
    return { parecer: 'Indefinido', valor_condenacao: 0, resumo: 'Texto insuficiente' }
  if (!ia.apiKey) return { parecer: 'Indefinido', valor_condenacao: 0, resumo: 'Sem API key' }

  const ai = new GoogleGenAI({ apiKey: ia.apiKey })
  const model = ia.modelo || 'gemini-2.0-flash'
  const textToAnalyze =
    fullText.length > 15000 ? fullText.substring(fullText.length - 15000) : fullText

  const prompt = `Analise a sentença abaixo focando na parte "${targetName}".
Responda em JSON: parecer (Favorável/Desfavorável/Parcial/Indefinido para o alvo), valor_condenacao (número, 0 se não houver), resumo (até 15 palavras).

Sentença:
${textToAnalyze}`

  try {
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            parecer: {
              type: Type.STRING,
              enum: ['Favorável', 'Desfavorável', 'Parcial', 'Indefinido']
            },
            valor_condenacao: { type: Type.NUMBER },
            resumo: { type: Type.STRING }
          }
        }
      }
    })
    if (response.text) return JSON.parse(response.text) as AnaliseSentenca
  } catch (e) {
    console.error('Erro IA sentença', e)
  }
  return { parecer: 'Indefinido', valor_condenacao: 0, resumo: 'Falha na IA' }
}
