import { app, shell, BrowserWindow, ipcMain, dialog } from 'electron'
import * as path from 'path'
import * as fs from 'fs'
import * as os from 'os'
import * as XLSX from 'xlsx'
import type { CollectionOptions, ProgressEvent } from '../shared/types'
import { runCollection } from './orchestrator'
import { exportExcel, writeItemsSheet } from './excelExport'
import { checkDeps, findRscript } from './deps'
import { runRAcordaos } from './rRunner'
import { instalarRegistro } from './registro'
import { generateReportPdf, generateEntityReportPdf, findPython } from './pyRunner'
import { generateCnjReport } from './cnjReport'
import { gerarAnaliseEstrategica } from './aiService'
import { analisarExecutados, perfil as raioxPerfil, ficha as raioxFicha, acoes as raioxAcoes } from './raiox/receitaClient'
import { menoesDiario } from './raiox/queridoDiario'
import {
  empresasPorSocio,
  empresasPorEndereco,
  sociosDaEmpresa,
  contagemPorSocio,
  patrimonioFicha,
  grupoEconomico,
  bensDeclarados,
  redeDisponivel
} from './raiox/bigquery'
import { antecedentes, integridade, atualizarSancoes, atualizarPgfn } from './raiox/basesPublicas'
import type { EntradaReu, PerfilQuery, DiarioQuery, EnderecoQuery } from '../shared/raiox'

// Folga de memória p/ a agregação da PGFN (arquivo Não-Previdenciário é grande).
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=4096')

let mainWindow: BrowserWindow | null = null

// Pasta resources (dev = raiz do projeto; empacotado = process.resourcesPath/resources).
function resourcesDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'resources')
    : path.join(__dirname, '../../resources')
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    title: 'Coletor TJSP',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())
  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  registerIpc()
  createWindow()
  // NOTE: a atualização automática das bases (ensureBasesPublicas) foi DESATIVADA — rodava no
  // processo principal e travava a UI ao parsear os arquivos grandes da PGFN. Será redesenhada
  // (worker/processo à parte) antes de religar. As tabelas já carregadas continuam sendo consultadas.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

function registerIpc(): void {
  instalarRegistro()
  ipcMain.handle('deps:check', () => checkDeps())

  ipcMain.handle('dialog:pickFolder', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, { properties: ['openDirectory', 'createDirectory'] })
    if (res.canceled || res.filePaths.length === 0) return null
    return res.filePaths[0]
  })

  ipcMain.handle('shell:openPath', (_e, p: string) => {
    if (p && fs.existsSync(p)) shell.openPath(p)
  })

  ipcMain.handle('dialog:saveBinary', async (_e, { defaultName, base64 }: { defaultName: string; base64: string }) => {
    const res = await dialog.showSaveDialog(mainWindow!, { defaultPath: defaultName })
    if (res.canceled || !res.filePath) return null
    const data = base64.includes(',') ? base64.split(',')[1] : base64
    fs.writeFileSync(res.filePath, Buffer.from(data, 'base64'))
    return res.filePath
  })

  ipcMain.handle('ai:strategic', async (_e, { data, ia, query }) => {
    return gerarAnaliseEstrategica(data, ia, query)
  })

  // Raio-X Patrimonial (app irmão) — triagem de executados pela Receita (BrasilAPI).
  ipcMain.handle('raiox:analisar', async (e, reus: EntradaReu[]) => {
    return analisarExecutados(reus, (message, percentage) => {
      try {
        e.sender.send('raiox:progress', { message, percentage })
      } catch {
        /* janela fechada */
      }
    })
  })

  // Raio-X — perfil de empresa/sócio: ficha (Receita) + ações judiciais (motor CNJ DJEN+DataJud).
  ipcMain.handle('raiox:perfil', async (e, q: PerfilQuery) => {
    return raioxPerfil(q, (message, percentage) => {
      try {
        e.sender.send('raiox:progress', { message, percentage })
      } catch {
        /* janela fechada */
      }
    })
  })
  // Fase 1 (rápida): só a ficha da Receita.
  ipcMain.handle('raiox:ficha', async (_e, q: PerfilQuery) => raioxFicha(q))
  // Fase 2 (lenta): as ações judiciais (carrega ao fundo enquanto a ficha já aparece na tela).
  ipcMain.handle('raiox:acoes', async (e, q: PerfilQuery) => {
    return raioxAcoes(q, (message, percentage) => {
      try {
        e.sender.send('raiox:progress', { message, percentage })
      } catch {
        /* janela fechada */
      }
    })
  })

  // Raio-X — menções em diários oficiais (Querido Diário).
  ipcMain.handle('raiox:diario', async (_e, q: DiarioQuery) => menoesDiario(q))

  // Raio-X — rede/vínculos (BigQuery sobre a base aberta da Receita).
  ipcMain.handle('raiox:redeDisponivel', () => redeDisponivel())
  ipcMain.handle('raiox:socioEmpresas', async (_e, nome: string) => empresasPorSocio(nome))
  ipcMain.handle('raiox:enderecoEmpresas', async (_e, q: EnderecoQuery) => empresasPorEndereco(q))
  ipcMain.handle('raiox:sociosDaEmpresa', async (_e, cnpjBasico: string) => sociosDaEmpresa(cnpjBasico))
  // Bloco patrimonial (sob demanda): grupo econômico, hub de sócios, consolidação de filiais.
  ipcMain.handle('raiox:grupoEconomico', async (_e, cnpjBasico: string) => grupoEconomico(cnpjBasico))
  ipcMain.handle('raiox:contagemSocios', async (_e, nomes: string[]) => contagemPorSocio(nomes))
  ipcMain.handle('raiox:patrimonio', async (_e, cnpjBasico: string) => patrimonioFicha(cnpjBasico))
  ipcMain.handle('raiox:bens', async (_e, nome: string) => bensDeclarados(nome))
  // Antecedentes públicos (dívida ativa PGFN + sanções CEIS/CNEP) — bases hospedadas no BigQuery.
  ipcMain.handle('raiox:antecedentes', async (_e, cnpj: string) => antecedentes(cnpj))
  // Integridade: Lista Suja (trabalho escravo) + IBAMA (ambiental) + CGU (leniência/CEPIM).
  ipcMain.handle('raiox:integridade', async (_e, cnpj: string) => integridade(cnpj))
  // Atualização manual das bases (opcional; a automática roda ao abrir).
  ipcMain.handle('raiox:atualizarBases', async (e) => {
    const log = (message: string): void => {
      try { e.sender.send('raiox:basesProgress', { message }) } catch { /* ignore */ }
    }
    try { await atualizarSancoes(log) } catch (err) { log('falha sanções: ' + (err as Error).message) }
    try { await atualizarPgfn(log) } catch (err) { log('falha PGFN: ' + (err as Error).message) }
    try { e.sender.send('raiox:basesProgress', { message: '', done: true }) } catch { /* ignore */ }
    return { ok: true }
  })

  // Gera o relatório — TEMÁTICO (por tema) ou de PERFIL DE ENTIDADE (busca por
  // nome/CPF/CNPJ/OAB/advogado). Aceita os itens da coleta atual (em memória → grava xlsx
  // temporário) OU o caminho de um xlsx já salvo (recarregar coleta).
  ipcMain.handle(
    'report:generate',
    async (
      _e,
      {
        items,
        excelPath,
        outDir,
        theme,
        alvo,
        kind,
        mode,
        query,
        filtro
      }: {
        items?: unknown[]
        excelPath?: string
        outDir?: string
        theme: string
        alvo: string
        kind?: 'tema' | 'advogado' | 'parte'
        mode?: string
        query?: string
        filtro?: { comarca?: string; vara?: string; magistrado?: string }
      }
    ) => {
      let tempXlsx: string | null = null
      let inputXlsx = excelPath
      if (items && items.length) {
        tempXlsx = path.join(os.tmpdir(), `coletor-data-${Date.now()}.xlsx`)
        try {
          writeItemsSheet(items, tempXlsx)
        } catch (e) {
          return { ok: false, log: 'Falha ao preparar os dados: ' + (e as Error).message }
        }
        inputXlsx = tempXlsx
      }
      if (!inputXlsx || !fs.existsSync(inputXlsx))
        return { ok: false, log: 'Sem dados para o relatório (planilha não encontrada).' }

      const isEntidade = kind === 'advogado' || kind === 'parte'
      if (isEntidade && (!mode || !query || !query.trim())) {
        if (tempXlsx) try { fs.unlinkSync(tempXlsx) } catch { /* ignore */ }
        return {
          ok: false,
          log: 'Relatório de perfil requer o modo e o termo de busca (nome/CPF/CNPJ/OAB) usados na coleta.'
        }
      }

      const python = await findPython()
      if (!python) {
        if (tempXlsx) try { fs.unlinkSync(tempXlsx) } catch { /* ignore */ }
        return {
          ok: false,
          log: 'Python não encontrado. Instale o Python (com pandas, numpy, openpyxl e Pillow).'
        }
      }
      const rd = resourcesDir()
      const safe = (theme || 'neutro').replace(/[^a-z]/gi, '') || 'neutro'
      const baseDir = excelPath ? path.dirname(excelPath) : outDir || os.tmpdir()
      const logoMr = path.join(rd, 'report', 'logo_mr.png')
      const logoEly = path.join(rd, 'report', 'logo_ely.png')

      const entityKind = kind === 'advogado' ? 'adv' : 'parte'
      const perfilLabel = kind === 'advogado' ? 'Advogado' : 'Parte'
      // sufixo no nome do arquivo p/ não sobrescrever o relatório completo quando há recorte
      const recorteTxt = [filtro?.comarca, filtro?.vara, filtro?.magistrado].filter(Boolean).join(' - ')
      const suf = recorteTxt ? ` - ${recorteTxt.replace(/[\\/:*?"<>|]/g, '').slice(0, 60)}` : ''
      const rec = { comarca: filtro?.comarca, vara: filtro?.vara, magistrado: filtro?.magistrado }
      const res = isEntidade
        ? await generateEntityReportPdf({
            python,
            scriptPath: path.join(rd, 'report', 'report_entity.py'),
            excelPath: inputXlsx,
            theme: safe,
            mode: mode!,
            query: query!,
            kind: entityKind,
            ...rec,
            logoMr,
            logoEly,
            outPdf: path.join(baseDir, `Relatorio TJSP - Perfil ${perfilLabel} (${safe})${suf}.pdf`)
          })
        : await generateReportPdf({
            python,
            scriptPath: path.join(rd, 'report', 'report_full.py'),
            excelPath: inputXlsx,
            theme: safe,
            alvo: alvo || 'Pesquisa TJSP',
            ...rec,
            logoMr,
            logoEly,
            outPdf: path.join(baseDir, `Relatorio TJSP (${safe})${suf}.pdf`)
          })
      if (tempXlsx) try { fs.unlinkSync(tempXlsx) } catch { /* ignore */ }
      if (res.ok && res.pdf) shell.openPath(res.pdf)
      return res
    }
  )

  // Relatório CNJ (DJEN + DataJud) — NACIONAL, motor à parte do e-SAJ. Progresso via 'cnj:progress'.
  ipcMain.handle(
    'cnj:generate',
    async (
      e,
      opts: {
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
      }
    ) => {
      const rd = resourcesDir()
      // relatório CNJ usa o logo MR SEM fundo (transparente) na capa escura; fallback pro original
      const logoMrTransp = path.join(rd, 'report', 'logo_mr_transp.png')
      const logoMrCnj = fs.existsSync(logoMrTransp) ? logoMrTransp : path.join(rd, 'report', 'logo_mr.png')
      const res = await generateCnjReport({
        ...opts,
        logoMr: logoMrCnj,
        logoEly: path.join(rd, 'report', 'logo_ely.png'),
        onProgress: (message, percentage) => {
          try {
            e.sender.send('cnj:progress', { message, percentage })
          } catch {
            /* janela fechada */
          }
        }
      })
      if (res.ok && res.pdf) shell.openPath(res.pdf)
      return res
    }
  )

  // Facetas p/ o recorte do relatório: comarcas/foros, varas (por comarca) e magistrados
  // que EXISTEM no dataset (itens da coleta atual OU planilha carregada), com contagem.
  ipcMain.handle(
    'report:facets',
    async (_e, { items, excelPath }: { items?: unknown[]; excelPath?: string }) => {
      let rows: Record<string, unknown>[] = []
      if (items && items.length) rows = items as Record<string, unknown>[]
      else if (excelPath && fs.existsSync(excelPath)) {
        try {
          const wb = XLSX.readFile(excelPath)
          const sheet = wb.Sheets['dados'] || wb.Sheets[wb.SheetNames[0]]
          rows = XLSX.utils.sheet_to_json(sheet) as Record<string, unknown>[]
        } catch { rows = [] }
      }
      const cmap = new Map<string, { count: number; varas: Map<string, number> }>()
      const mmap = new Map<string, number>()
      for (const r of rows) {
        const co = String(r['comarca'] ?? '').trim()
        const va = String(r['vara_atual'] ?? '').trim()
        const mg = String(r['magistrado_sentenca'] ?? '').trim()
        if (co) {
          let e = cmap.get(co)
          if (!e) { e = { count: 0, varas: new Map() }; cmap.set(co, e) }
          e.count++
          if (va) e.varas.set(va, (e.varas.get(va) ?? 0) + 1)
        }
        if (mg) mmap.set(mg, (mmap.get(mg) ?? 0) + 1)
      }
      const comarcas = [...cmap.entries()]
        .sort((a, b) => b[1].count - a[1].count)
        .map(([nome, e]) => ({
          nome,
          count: e.count,
          varas: [...e.varas.entries()].sort((a, b) => b[1] - a[1]).map(([n, c]) => ({ nome: n, count: c }))
        }))
      const magistrados = [...mmap.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([nome, count]) => ({ nome, count }))
      return { total: rows.length, comarcas, magistrados }
    }
  )

  // Escolher um Excel já existente (recarregar coleta sem re-raspar).
  ipcMain.handle('dialog:pickExcel', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openFile'],
      filters: [{ name: 'Planilha de processos', extensions: ['xlsx'] }]
    })
    if (res.canceled || res.filePaths.length === 0) return null
    return res.filePaths[0]
  })

  ipcMain.handle('collection:run', async (e, opts: CollectionOptions) => {
    const runId = String(Date.now())
    const send = (p: Omit<ProgressEvent, 'runId'>): void => {
      e.sender.send('collection:progress', { runId, ...p })
    }

    // Garante pasta de saída
    if (!opts.saida.pasta) throw new Error('Selecione a pasta de saída.')
    fs.mkdirSync(opts.saida.pasta, { recursive: true })

    // 1-3. Coleta (descoberta + sistemas + merge)
    const result = await runCollection(opts, (p) => send(p))

    // 4. Exportação Excel
    send({ stage: 'export', message: 'Gerando planilhas Excel...', percentage: 84 })
    try {
      result.arquivos = exportExcel(result, opts)
    } catch (err) {
      send({ stage: 'export', message: `Falha ao gerar Excel: ${(err as Error).message}`, percentage: 84, level: 'error' })
    }

    // 5. Acórdãos PDF via R (opcional)
    if (opts.sistemas.acordaos && result.items.length) {
      send({ stage: 'acordaos', message: 'Baixando acórdãos em PDF (R)...', percentage: 88 })
      const rPath = await findRscript()
      if (!rPath) {
        send({ stage: 'acordaos', message: 'R não encontrado — pulando acórdãos.', percentage: 90, level: 'warn' })
      } else {
        await runRAcordaos({
          rscriptPath: rPath,
          processos: result.items.map((i) => i.numero),
          outputBase: opts.saida.pasta,
          cposg: opts.sistemas.cposg || opts.sistemas.acordaos,
          cposgcr: opts.sistemas.cposgcr,
          onLog: (line) => send({ stage: 'acordaos', message: line, percentage: 90 })
        })
      }
    }

    // 6. Análise estratégica por IA (opcional)
    if (opts.ia.ativa && opts.ia.apiKey && result.items.length) {
      send({ stage: 'ia', message: 'Gerando análise estratégica com IA...', percentage: 94 })
      try {
        result.strategy = await gerarAnaliseEstrategica(result.items, opts.ia, opts.query || opts.cjpg.pesquisaLivre)
      } catch (err) {
        send({ stage: 'ia', message: `Falha na IA: ${(err as Error).message}`, percentage: 95, level: 'error' })
      }
    }

    send({ stage: 'fim', message: `Concluído: ${result.items.length} processos.`, percentage: 100, level: 'success' })
    return result
  })
}
