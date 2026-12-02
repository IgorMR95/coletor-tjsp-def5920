// Funções de análise puras, compartilhadas (classificação de sentença, datas, lapso, KPIs).
import type { RelatorioUnificado } from './types'

// Classificador de sentenças — porte do regex do reportOrchestratorNoAI.ts (baseado no R).
export function classifyDecision(text: string): string {
  if (!text) return 'NA'
  const x = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
  if (/(julgo parcial\w+|parcial\w+|julgo\s+procedente em parte|procedente em parte)/.test(x))
    return 'parcial'
  if (/\bhomolog\w+/.test(x)) return 'homologacao'
  if (/(julgo\s+procede\w+|\bproced\w+)/.test(x)) return 'procedente'
  if (/(julgo\s?improcede\w+|\bimproced\w+)/.test(x)) return 'improcedente'
  if (/prejudicad[ao]/.test(x)) return 'prejudicado'
  if (/(an)?nul[ao](do)?/.test(x)) return 'nulo'
  if (/extin\w+/.test(x)) return 'extinto'
  if (/(rejeit\w+ (os)? embargos|nao acolho os embargos)/.test(x)) return 'embargos rejeitados'
  if (/\bdefiro/.test(x)) return 'deferido'
  if (/\bindefiro/.test(x)) return 'indeferido'
  if (/\bdeneg\w+/.test(x)) return 'denegado'
  if (/desistencia/.test(x)) return 'desistencia'
  return 'NA'
}

// Classifica o resultado de um recurso (acórdão) a partir do texto da movimentação/decisão.
export function classifyRecurso(text: string): string {
  if (!text) return 'NA';
  const x = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
  if (/parcial/.test(x)) return 'parcial';
  if (/(negaram|nega-se|negou|nao\s+prov|improv|desprov|mantiv|mantida|rejeit)/.test(x))
    return 'improvido';
  if (/(deram|dou|da-se|deu-se|prov|reform|acolh)/.test(x)) return 'provido';
  if (/extin/.test(x)) return 'extinto';
  return 'NA';
}

// Extrai data e resultado do julgamento do recurso a partir das movimentações ("[dd/mm/aaaa] ...").
export function extractJudgmentFromMovs(movs: string): { data?: string; resultado?: string } {
  if (!movs) return {};
  const lines = movs.split(/\n+/);
  const re =
    /(julgad|ac[óo]rd[ãa]o|provimento|negaram|deram|turma julgadora|por (unanimidade|maioria)|votaç)/i;
  for (const line of lines) {
    if (re.test(line)) {
      const m = line.match(/(\d{2}\/\d{2}\/\d{4})/);
      return { data: m ? m[1] : undefined, resultado: classifyRecurso(line) };
    }
  }
  return {};
}

// Conta partes e partes sem advogado a partir do bloco "Tipo: Nome | Advogado: X".
export function analisarPartes(partesRaw: string): { total: number; semAdvogado: number } {
  if (!partesRaw || partesRaw === 'NA') return { total: 0, semAdvogado: 0 };
  const blocks = partesRaw.split(/\n+/).filter(Boolean);
  let semAdv = 0;
  blocks.forEach((b) => {
    if (!/advogad[ao]:/i.test(b)) semAdv++;
  });
  return { total: blocks.length, semAdvogado: semAdv };
}

// Detecta o polo do alvo pesquisado (autor/réu) comparando com os nomes das partes.
export function detectPolo(
  partesRaw: string,
  alvo: string
): 'autor' | 'reu' | 'outro' | 'indefinido' {
  if (!partesRaw || !alvo) return 'indefinido';
  const norm = (s: string): string =>
    s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const a = norm(alvo);
  const blocks = partesRaw.split(/\n+/).filter(Boolean);
  for (const b of blocks) {
    const nomePart = norm(b.split('|')[0]);
    if (a && nomePart.includes(a.slice(0, Math.min(a.length, 18)))) {
      const tipo = nomePart.split(':')[0];
      if (/(reqte|autor|exequente|requerente|agravante|apelante|impetrante|reclamante)/.test(tipo))
        return 'autor';
      if (/(reqdo|reu|réu|executado|requerido|agravado|apelado|impetrado|reclamad)/.test(tipo))
        return 'reu';
      return 'outro';
    }
  }
  return 'indefinido';
}

export function parseDateBR(dateStr?: string): Date | null {
  if (!dateStr) return null
  const m = dateStr.match(/(\d{2})\/(\d{2})\/(\d{4})/)
  if (!m) return null
  return new Date(parseInt(m[3]), parseInt(m[2]) - 1, parseInt(m[1]))
}

// Lapso temporal em meses entre duas datas (equivalente ao lapso() do R, unidade = "mes").
export function lapsoMeses(inicio?: string, fim?: string): number | null {
  const a = parseDateBR(inicio)
  const b = parseDateBR(fim)
  if (!a || !b || b < a) return null
  const dias = (b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24)
  return Math.round((dias / 30.4375) * 10) / 10
}

export function diasEntre(inicio?: string, fim?: string): number | null {
  const a = parseDateBR(inicio)
  const b = parseDateBR(fim)
  if (!a || !b || b < a) return null
  return Math.floor((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24))
}

// Normaliza "Tipo: Nome | Advogado: X" em colunas wide. Porte do reportOrchestratorNoAI.ts.
export function normalizePartiesAndLawyers(
  rawText: string,
  target: Record<string, unknown>,
  prefix = ''
): void {
  if (!rawText || rawText === 'NA') return
  const blocks = rawText.trim().split(/\n+/)
  let partyIndex = 1
  const splitByColon = (text: string): [string, string] => {
    const p = text.split(':')
    if (p.length === 1) return [p[0].trim(), 'NA']
    return [p[0].trim(), p.slice(1).join(':').trim()]
  }
  blocks.forEach((block) => {
    const parts = block.split('|').map((p) => p.trim())
    if (parts.length >= 1) {
      const [pTipo, pNome] = splitByColon(parts[0])
      target[`${prefix}Parte_${partyIndex}_Tipo`] = pTipo
      target[`${prefix}Parte_${partyIndex}_Nome`] = pNome
      if (parts.length >= 2) {
        const [rTipo, rNome] = splitByColon(parts[1])
        target[`${prefix}Adv_${partyIndex}_Tipo`] = rTipo
        target[`${prefix}Adv_${partyIndex}_Nome`] = rNome
      }
      partyIndex++
    }
  })
}

export function parseMoneyBR(val?: string): number {
  if (!val) return 0
  const num = parseFloat(
    val
      .replace('R$', '')
      .replace(/\./g, '')
      .replace(',', '.')
      .trim()
  )
  return isNaN(num) ? 0 : num
}

export interface Kpis {
  totalProcs: number
  comSentenca: number
  com2grau: number
  comTurmaRecursal: number
  valorTotalEnvolvido: number
  valorTotalCondenacoes: number
  mediaCondenacao: number
  mediaTempoSentencaDias: number
  topAssuntos: [string, number][]
  topClasses: [string, number][]
  topVaras: [string, number][]
  topComarcas: [string, number][]
  resultadosSentenca: [string, number][]
  sentimentos: { favoravel: number; desfavoravel: number; parcial: number; indefinido: number }
  porAno: [string, number][]
}

function topN(items: (string | undefined)[], limit = 8): [string, number][] {
  const map = items.reduce((acc: Record<string, number>, cur) => {
    const k = (cur && cur.trim()) || 'N/I'
    acc[k] = (acc[k] || 0) + 1
    return acc
  }, {})
  return Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
}

export function computeKpis(data: RelatorioUnificado[]): Kpis {
  const totalProcs = data.length
  const comSentenca = data.filter((r) => r.tem_sentenca).length
  const com2grau = data.filter((r) => r.tem_segundo_grau).length
  const comTurmaRecursal = data.filter((r) => r.tem_juizado_especial).length

  const valorTotalEnvolvido = data.reduce((acc, c) => acc + parseMoneyBR(c.valor_acao), 0)
  const condenacoes = data.filter((r) => (r.analise_ia?.valor_condenacao || 0) > 0)
  const valorTotalCondenacoes = condenacoes.reduce(
    (acc, c) => acc + (c.analise_ia?.valor_condenacao || 0),
    0
  )
  const mediaCondenacao = condenacoes.length ? valorTotalCondenacoes / condenacoes.length : 0

  let totalDur = 0
  let countDur = 0
  data.forEach((r) => {
    const d = r.tempo_ate_sentenca_dias
    if (typeof d === 'number' && d > 0) {
      totalDur += d
      countDur++
    }
  })
  const mediaTempoSentencaDias = countDur ? totalDur / countDur : 0

  const sentimentos = {
    favoravel: data.filter((r) => r.analise_ia?.parecer === 'Favorável').length,
    desfavoravel: data.filter((r) => r.analise_ia?.parecer === 'Desfavorável').length,
    parcial: data.filter((r) => r.analise_ia?.parecer === 'Parcial').length,
    indefinido: data.filter((r) => !r.analise_ia || r.analise_ia.parecer === 'Indefinido').length
  }

  return {
    totalProcs,
    comSentenca,
    com2grau,
    comTurmaRecursal,
    valorTotalEnvolvido,
    valorTotalCondenacoes,
    mediaCondenacao,
    mediaTempoSentencaDias,
    topAssuntos: topN(data.map((r) => r.assunto)),
    topClasses: topN(data.map((r) => r.classe)),
    topVaras: topN(data.map((r) => r.vara_atual)),
    topComarcas: topN(data.map((r) => r.comarca || r.vara_atual)),
    resultadosSentenca: topN(data.map((r) => r.resultado_sentenca)).filter(([k]) => k !== 'NA'),
    sentimentos,
    porAno: topN(data.map((r) => (r.ano_distribuicao ? String(r.ano_distribuicao) : undefined)))
      .filter(([k]) => k !== 'N/I')
      .sort((a, b) => a[0].localeCompare(b[0]))
  }
}
