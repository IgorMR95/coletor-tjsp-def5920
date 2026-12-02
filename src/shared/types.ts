// Tipos compartilhados entre processo principal (Node) e renderer (React).

export type SearchMode =
  | 'DOCPARTE' // CPF/CNPJ
  | 'NMPARTE' // Nome da parte
  | 'NMADVOGADO' // Nome do advogado
  | 'NUMOAB' // OAB
  | 'NUMPROC' // Número do processo
  | 'CJPG_LIVRE' // Busca textual no CJPG (jurisprudência 1º grau)
  | 'LISTA'; // Lista colada de números de processo

export interface CjpgFiltros {
  pesquisaLivre: string;
  aspas: boolean;
  classe: string; // código (ex.: 8501)
  assunto: string; // código (ex.: 6715)
  magistrado: string;
  dataInicio: string; // dd/mm/aaaa
  dataFim: string; // dd/mm/aaaa
  snapshot: boolean; // congela dtFim no início para estabilizar a ordenação em buscas grandes
}

export interface SistemasSelecionados {
  cjpg: boolean;
  cpopg: boolean;
  cposg: boolean;
  cposgcr: boolean;
  acordaos: boolean; // PDFs via R
}

export interface LimitesColeta {
  maxResultados: number; // teto da descoberta
  linhaInicial: number; // índice inicial (0-based) — equivale a linha_inicial do .py
  linhaFinal: number | null; // índice final (null = até o fim)
  delayMin: number; // ms entre requisições
  delayMax: number; // ms entre requisições
  retries: number;
}

export interface SaidaConfig {
  pasta: string;
  salvarHtmls: boolean;
  planilhasPorSistema: boolean;
  planilhaPrincipal: boolean;
  prospeccao: boolean;
}

export type IaTemplate = 'passivo' | 'exito' | 'tempo' | 'custom';

export interface IaConfig {
  ativa: boolean;
  apiKey: string;
  modelo: string;
  template: IaTemplate;
  promptCustom: string;
  analisarSentencas: boolean; // micro-análise por processo
}

export interface CollectionOptions {
  mode: SearchMode;
  query: string;
  listaProcessos?: string; // quando mode === LISTA (um por linha)
  foro: string; // cdForo, '-1' = todas
  cjpg: CjpgFiltros;
  sistemas: SistemasSelecionados;
  limites: LimitesColeta;
  saida: SaidaConfig;
  ia: IaConfig;
}

export interface ProgressEvent {
  runId: string;
  stage: string;
  message: string;
  percentage: number;
  current?: number;
  total?: number;
  level?: 'info' | 'warn' | 'error' | 'success';
}

// ----- Estruturas de dados coletados -----

export interface ProcessoBasico {
  numero: string;
  classe: string;
  assunto: string;
  vara: string;
  juiz: string;
  dataDistribuicao: string;
  partes: string;
  link: string;
}

export interface CJPGProcesso {
  numero: string;
  classe: string;
  assunto: string;
  magistrado: string;
  comarca: string;
  foro: string;
  vara: string;
  dataDisponibilizacao: string;
  conteudo: string;
}

export interface ProcessoDetalhado {
  numero: string;
  classe: string;
  assunto: string;
  foro: string;
  vara: string;
  juiz: string;
  distribuicao: string;
  controle: string;
  area: string;
  valorAcao: string;
  partes: string;
  movimentacoes: string;
  link: string;
}

export interface ProcessoSG {
  numero: string;
  classe: string;
  assunto: string;
  relator: string;
  orgaoJulgador: string;
  comarcaOrigem: string;
  distribuicao: string;
  dataJulgamento?: string;
  resultadoRecurso?: string;
  partes: string;
  movimentacoes: string;
  link: string;
}

export interface AnaliseSentenca {
  parecer: 'Favorável' | 'Desfavorável' | 'Parcial' | 'Indefinido';
  valor_condenacao: number;
  resumo: string;
}

export interface AnaliseEstrategica {
  titulo: string;
  texto_markdown: string;
}

export interface RelatorioUnificado {
  numero: string;
  status_coleta: 'Completo' | 'Parcial' | 'Erro';
  classe: string;
  assunto: string;
  data_distribuicao: string;
  ano_distribuicao?: number;
  mes_distribuicao?: number;
  valor_acao: string;
  valor_acao_num?: number;
  area?: string;
  juiz_atual: string;
  vara_atual: string;
  comarca?: string;
  tem_segundo_grau: boolean;
  tem_juizado_especial: boolean;
  partes_raw: string;
  qtd_partes?: number;
  qtd_partes_sem_advogado?: number;
  polo_alvo?: 'autor' | 'reu' | 'outro' | 'indefinido';
  ultimas_movimentacoes?: string;
  tem_sentenca?: boolean;
  data_sentenca?: string;
  magistrado_sentenca?: string;
  inteiro_teor_sentenca?: string;
  resultado_sentenca?: string;
  tempo_ate_sentenca_dias?: number;
  // 2º grau
  SG_Relator?: string;
  SG_Orgao?: string;
  SG_Partes_Raw?: string;
  SG_Movs?: string;
  data_julgamento_recurso?: string;
  resultado_recurso?: string;
  tempo_ate_julgamento_recurso_dias?: number;
  tempo_sentenca_julgamento_dias?: number;
  // Turma recursal
  SGCR_Relator?: string;
  SGCR_Partes_Raw?: string;
  analise_ia?: AnaliseSentenca;
  link?: string;
  [key: string]: unknown;
}

export interface CollectionResult {
  items: RelatorioUnificado[];
  cjpg: CJPGProcesso[];
  cpopg: ProcessoDetalhado[];
  cposg: ProcessoSG[];
  cposgcr: ProcessoSG[];
  arquivos: string[]; // caminhos dos xlsx gerados
  strategy?: AnaliseEstrategica;
  outputDir: string;
}

export interface DepsStatus {
  node: string;
  rDisponivel: boolean;
  rPath?: string;
  rVersao?: string;
  tjspInstalado?: boolean;
}

export interface Foro {
  codigo: string;
  nome: string;
}

export interface Assunto {
  codigo: string;
  nome: string;
  area: string;
}
