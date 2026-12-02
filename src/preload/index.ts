import { contextBridge, ipcRenderer } from 'electron'
import type {
  CollectionOptions,
  CollectionResult,
  DepsStatus,
  ProgressEvent,
  AnaliseEstrategica,
  IaConfig,
  RelatorioUnificado
} from '../shared/types'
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
} from '../shared/raiox'

const api = {
  checkDeps: (): Promise<DepsStatus> => ipcRenderer.invoke('deps:check'),
  abrirRegistro: (): Promise<string> => ipcRenderer.invoke('registro:abrir'),
  registrarRevisao: (info: Record<string, unknown>): Promise<boolean> => ipcRenderer.invoke('registro:revisao', info),
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke('dialog:pickFolder'),
  runCollection: (opts: CollectionOptions): Promise<CollectionResult> =>
    ipcRenderer.invoke('collection:run', opts),
  cancelCollection: (): Promise<void> => ipcRenderer.invoke('collection:cancel'),
  aiStrategic: (
    data: RelatorioUnificado[],
    ia: IaConfig,
    query: string
  ): Promise<AnaliseEstrategica> => ipcRenderer.invoke('ai:strategic', { data, ia, query }),
  openPath: (p: string): Promise<void> => ipcRenderer.invoke('shell:openPath', p),
  saveBinary: (defaultName: string, base64: string): Promise<string | null> =>
    ipcRenderer.invoke('dialog:saveBinary', { defaultName, base64 }),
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
  }): Promise<{ ok: boolean; pdf?: string; log: string }> =>
    ipcRenderer.invoke('report:generate', opts),
  getReportFacets: (opts: {
    items?: RelatorioUnificado[]
    excelPath?: string
  }): Promise<{
    total: number
    comarcas: { nome: string; count: number; varas: { nome: string; count: number }[] }[]
    magistrados: { nome: string; count: number }[]
  }> => ipcRenderer.invoke('report:facets', opts),
  pickExcelFile: (): Promise<string | null> => ipcRenderer.invoke('dialog:pickExcel'),
  onProgress: (cb: (e: ProgressEvent) => void): (() => void) => {
    const listener = (_: unknown, payload: ProgressEvent): void => cb(payload)
    ipcRenderer.on('collection:progress', listener)
    return () => ipcRenderer.removeListener('collection:progress', listener)
  },
  // Relatório CNJ (DJEN + DataJud) — motor NACIONAL à parte do e-SAJ.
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
  }): Promise<{ ok: boolean; pdf?: string; html?: string; xlsx?: string; log: string }> =>
    ipcRenderer.invoke('cnj:generate', opts),
  onCnjProgress: (cb: (e: { message: string; percentage: number }) => void): (() => void) => {
    const listener = (_: unknown, payload: { message: string; percentage: number }): void => cb(payload)
    ipcRenderer.on('cnj:progress', listener)
    return () => ipcRenderer.removeListener('cnj:progress', listener)
  },
  // Raio-X Patrimonial
  analisarExecutados: (reus: EntradaReu[]): Promise<ResultadoReu[]> =>
    ipcRenderer.invoke('raiox:analisar', reus),
  raioxPerfil: (q: PerfilQuery): Promise<PerfilResultado> => ipcRenderer.invoke('raiox:perfil', q),
  raioxFicha: (q: PerfilQuery): Promise<PerfilFicha> => ipcRenderer.invoke('raiox:ficha', q),
  raioxAcoes: (q: PerfilQuery): Promise<PerfilAcoes | { erro: string }> => ipcRenderer.invoke('raiox:acoes', q),
  raioxDiario: (q: DiarioQuery): Promise<DiarioMencao> => ipcRenderer.invoke('raiox:diario', q),
  raioxRedeDisponivel: (): Promise<boolean> => ipcRenderer.invoke('raiox:redeDisponivel'),
  raioxSocioEmpresas: (nome: string): Promise<RedeResultado> => ipcRenderer.invoke('raiox:socioEmpresas', nome),
  raioxEnderecoEmpresas: (q: EnderecoQuery): Promise<RedeResultado> => ipcRenderer.invoke('raiox:enderecoEmpresas', q),
  raioxSociosDaEmpresa: (cnpjBasico: string): Promise<RedeResultado> => ipcRenderer.invoke('raiox:sociosDaEmpresa', cnpjBasico),
  raioxGrupoEconomico: (cnpjBasico: string): Promise<GrupoResultado> => ipcRenderer.invoke('raiox:grupoEconomico', cnpjBasico),
  raioxContagemSocios: (nomes: string[]): Promise<ContagemSocio[]> => ipcRenderer.invoke('raiox:contagemSocios', nomes),
  raioxPatrimonio: (cnpjBasico: string): Promise<PatrimonioFicha> => ipcRenderer.invoke('raiox:patrimonio', cnpjBasico),
  raioxBens: (nome: string): Promise<BensDeclarados> => ipcRenderer.invoke('raiox:bens', nome),
  raioxAntecedentes: (cnpj: string): Promise<Antecedentes> => ipcRenderer.invoke('raiox:antecedentes', cnpj),
  raioxIntegridade: (cnpj: string): Promise<Integridade> => ipcRenderer.invoke('raiox:integridade', cnpj),
  raioxAtualizarBases: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('raiox:atualizarBases'),
  onBasesProgress: (cb: (e: { message: string; done?: boolean }) => void): (() => void) => {
    const listener = (_: unknown, payload: { message: string; done?: boolean }): void => cb(payload)
    ipcRenderer.on('raiox:basesProgress', listener)
    return () => ipcRenderer.removeListener('raiox:basesProgress', listener)
  },
  onRaioxProgress: (cb: (e: { message: string; percentage: number }) => void): (() => void) => {
    const listener = (_: unknown, payload: { message: string; percentage: number }): void => cb(payload)
    ipcRenderer.on('raiox:progress', listener)
    return () => ipcRenderer.removeListener('raiox:progress', listener)
  }
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)
