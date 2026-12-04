import type {
  CollectionOptions,
  CollectionResult,
  DepsStatus,
  ProgressEvent,
  AnaliseEstrategica,
  IaConfig,
  RelatorioUnificado
} from '@shared/types'
import type {
  EntradaReu,
  ResultadoReu,
  PerfilQuery,
  PerfilResultado,
  PerfilFicha,
  PerfilAcoes,
  DiarioQuery,
  DiarioMencao,
  EnderecoQuery,
  RedeResultado,
  GrupoResultado,
  ContagemSocio,
  PatrimonioFicha,
  BensDeclarados,
  Antecedentes,
  Integridade
} from '@shared/raiox'

declare global {
  interface Window {
    api: {
      web?: boolean // true na versão web (site); ausente no app desktop
      checkDeps: () => Promise<DepsStatus>
      abrirRegistro: () => Promise<string>
      registrarRevisao: (info: Record<string, unknown>) => Promise<boolean>
      pickFolder: () => Promise<string | null>
      runCollection: (opts: CollectionOptions) => Promise<CollectionResult>
      cancelCollection: () => Promise<void>
      aiStrategic: (
        data: RelatorioUnificado[],
        ia: IaConfig,
        query: string
      ) => Promise<AnaliseEstrategica>
      openPath: (p: string) => Promise<void>
      saveBinary: (defaultName: string, base64: string) => Promise<string | null>
      generateReport: (opts: {
        items?: RelatorioUnificado[]
        excelPath?: string
        outDir?: string
        theme: string
        alvo: string
        kind?: 'tema' | 'advogado' | 'parte'
        mode?: string
        query?: string
        filtro?: { comarca?: string; vara?: string; magistrado?: string }
      }) => Promise<{ ok: boolean; pdf?: string; log: string }>
      getReportFacets: (opts: { items?: RelatorioUnificado[]; excelPath?: string }) => Promise<{
        total: number
        comarcas: { nome: string; count: number; varas: { nome: string; count: number }[] }[]
        magistrados: { nome: string; count: number }[]
      }>
      pickExcelFile: () => Promise<string | null>
      onProgress: (cb: (e: ProgressEvent) => void) => () => void
      generateCnjReport: (opts: {
        kind: 'tema' | 'parte' | 'advogado'
        theme?: string
        query?: string
        uf?: string
        tribunais?: string[]
        ufs?: string[]
        maxProcessos?: number
        dataInicio?: string
        dataFim?: string
        meio?: 'D' | 'E'
        outDir?: string
      }) => Promise<{ ok: boolean; pdf?: string; html?: string; xlsx?: string; log: string }>
      onCnjProgress: (cb: (e: { message: string; percentage: number }) => void) => () => void
      analisarExecutados: (reus: EntradaReu[]) => Promise<ResultadoReu[]>
      raioxPerfil: (q: PerfilQuery) => Promise<PerfilResultado>
      raioxFicha: (q: PerfilQuery) => Promise<PerfilFicha>
      raioxAcoes: (q: PerfilQuery) => Promise<PerfilAcoes | { erro: string }>
      raioxDiario: (q: DiarioQuery) => Promise<DiarioMencao>
      raioxRedeDisponivel: () => Promise<boolean>
      raioxSocioEmpresas: (nome: string) => Promise<RedeResultado>
      raioxEnderecoEmpresas: (q: EnderecoQuery) => Promise<RedeResultado>
      raioxSociosDaEmpresa: (cnpjBasico: string) => Promise<RedeResultado>
      raioxGrupoEconomico: (cnpjBasico: string) => Promise<GrupoResultado>
      raioxContagemSocios: (nomes: string[]) => Promise<ContagemSocio[]>
      raioxPatrimonio: (cnpjBasico: string) => Promise<PatrimonioFicha>
      raioxBens: (nome: string) => Promise<BensDeclarados>
      raioxAntecedentes: (cnpj: string) => Promise<Antecedentes>
      raioxIntegridade: (cnpj: string) => Promise<Integridade>
      raioxAtualizarBases: () => Promise<{ ok: boolean }>
      onBasesProgress: (cb: (e: { message: string; done?: boolean }) => void) => () => void
      onRaioxProgress: (cb: (e: { message: string; percentage: number }) => void) => () => void
    }
  }
}

export {}
