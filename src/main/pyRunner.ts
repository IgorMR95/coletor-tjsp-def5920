// Geração do relatório temático via Python (report_full.py) + render em PDF pelo próprio
// Electron (webContents.printToPDF). O Python só lê o Excel e produz o HTML; o Electron
// renderiza — sem depender de navegador externo. Espelha o padrão do rRunner.
import { spawn, execFile } from 'child_process'
import { BrowserWindow } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'

// Resolve o caminho COMPLETO de um comando via where.exe (spawn no Windows não
// resolve nome simples por PATH/PATHEXT de forma confiável — por isso usamos full path,
// igual o rRunner faz com o Rscript.exe). Ignora o stub da Microsoft Store.
function resolveFull(name: string): Promise<string | null> {
  const whereExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'where.exe')
  return new Promise((resolve) => {
    execFile(whereExe, [name], { timeout: 12000, windowsHide: true }, (err, stdout) => {
      if (err) return resolve(null)
      const paths = stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
      resolve(paths.find((p) => !/WindowsApps/i.test(p)) || null)
    })
  })
}

// Cache do Python descoberto NESTA sessão do app. A checagem de import abaixo é cara
// (carrega pandas/numpy) e, com o Defender escaneando a frio, pode passar de 15s;
// como o handler chamava findPython A CADA clique em "Gerar relatório", a detecção falhava
// de forma intermitente. Achado uma vez, reusa — só a 1ª geração paga o custo.
let cachedPython: string | null = null

// Confirma que o interpretador tem as libs necessárias (pandas, numpy, openpyxl, Pillow).
// 60s (era 15s): a 1ª importação a frio com o Defender escaneando as .pyd do numpy/pandas
// pode ultrapassar 15s. Só ocorre uma vez por sessão (depois vem do cache).
function hasReportLibs(exe: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(
      exe,
      ['-c', 'import pandas, numpy, openpyxl, PIL'],
      { timeout: 60000, windowsHide: true },
      (err) => resolve(!err)
    )
  })
}

// Python EMBUTIDO na versão compartilhável (shipado via extraResources → resources/python).
// Torna o app autossuficiente: NÃO depende de Python instalado nem do PATH na máquina de
// destino. Em dev (não empacotado) tenta a pasta python-runtime na raiz do projeto.
function bundledPythonCandidates(): string[] {
  const c: string[] = []
  if (process.resourcesPath) c.push(path.join(process.resourcesPath, 'python', 'python.exe'))
  c.push(path.join(__dirname, '..', '..', 'python-runtime', 'python.exe'))
  return c
}

// Acha um Python (caminho completo) que tenha as libs necessárias (pandas, numpy, openpyxl, Pillow).
export async function findPython(): Promise<string | null> {
  if (cachedPython && fs.existsSync(cachedPython)) return cachedPython

  // 1) PREFERE o Python embutido (autossuficiente na versão compartilhável).
  for (const exe of bundledPythonCandidates()) {
    if (fs.existsSync(exe) && (await hasReportLibs(exe))) {
      cachedPython = exe
      return exe
    }
  }

  // 2) Fallback: Python do sistema (py/python/python3) que tenha as libs.
  const direct = [path.join(process.env.SystemRoot || 'C:\\Windows', 'py.exe')]
  const resolved: string[] = []
  for (const n of ['py', 'python', 'python3']) {
    const f = await resolveFull(n)
    if (f) resolved.push(f)
  }
  for (const exe of [...new Set([...direct, ...resolved])]) {
    if (fs.existsSync(exe) && (await hasReportLibs(exe))) {
      cachedPython = exe
      return exe
    }
  }
  return null
}

// Roda `python scriptPath <args...>` e espera o HTML de saída ser escrito.
async function runPythonScript(
  python: string,
  args: string[],
  onLog?: (line: string) => void
): Promise<{ ok: boolean; log: string }> {
  let log = ''
  const ok = await new Promise<boolean>((resolve) => {
    const child = spawn(python, args, { windowsHide: true })
    const handle = (buf: Buffer): void => {
      const s = buf.toString()
      log += s
      s.split(/\r?\n/).forEach((l) => l.trim() && onLog?.(l.trim()))
    }
    child.stdout.on('data', handle)
    child.stderr.on('data', handle)
    child.on('error', (e) => {
      log += `\nErro ao iniciar Python: ${e.message}`
      resolve(false)
    })
    child.on('close', (code) => resolve(code === 0))
  })
  return { ok, log }
}

// Electron renderiza um HTML já pronto em PDF (janela oculta, honra o @page A4 do CSS).
async function renderHtmlToPdf(htmlPath: string, outPdf: string): Promise<void> {
  const win = new BrowserWindow({ show: false, width: 900, height: 1200 })
  try {
    await win.loadFile(htmlPath)
    await new Promise((r) => setTimeout(r, 500)) // garante o paint das fontes/SVGs
    const data = await win.webContents.printToPDF({
      pageSize: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      margins: { marginType: 'none' }
    })
    fs.writeFileSync(outPdf, data)
  } finally {
    win.destroy()
  }
}

// Recorte opcional do relatório (comarca/vara/magistrado) — filtra a base no Python.
export interface Recorte {
  comarca?: string
  vara?: string
  magistrado?: string
}
function filtroArgs(o: Recorte): string[] {
  const a: string[] = []
  if (o.comarca) a.push('--comarca', o.comarca)
  if (o.vara) a.push('--vara', o.vara)
  if (o.magistrado) a.push('--magistrado', o.magistrado)
  return a
}

export interface GenReportOpts extends Recorte {
  python: string
  scriptPath: string
  excelPath: string
  theme: string // neutro | mr | elysium
  alvo: string
  logoMr: string
  logoEly: string
  outPdf: string
  onLog?: (line: string) => void
}

// Relatório TEMÁTICO (report_full.py) — por tema (cobrança de cotas, despejo, etc.).
export async function generateReportPdf(
  o: GenReportOpts
): Promise<{ ok: boolean; pdf?: string; log: string }> {
  const tmpHtml = path.join(os.tmpdir(), `coletor-report-${Date.now()}.html`)
  const { ok, log } = await runPythonScript(
    o.python,
    [
      o.scriptPath,
      '--excel', o.excelPath,
      '--theme', o.theme,
      '--alvo', o.alvo,
      '--out-html', tmpHtml,
      '--logo-mr', o.logoMr,
      '--logo-ely', o.logoEly,
      ...filtroArgs(o)
    ],
    o.onLog
  )
  if (!ok || !fs.existsSync(tmpHtml)) return { ok: false, log: log || 'Python não gerou o HTML.' }
  try {
    await renderHtmlToPdf(tmpHtml, o.outPdf)
  } catch (e) {
    return { ok: false, log: log + `\nErro ao gerar PDF: ${(e as Error).message}` }
  } finally {
    try { fs.unlinkSync(tmpHtml) } catch { /* ignore */ }
  }
  return { ok: true, pdf: o.outPdf, log }
}

export interface GenEntityReportOpts extends Recorte {
  python: string
  scriptPath: string
  excelPath: string
  theme: string // neutro | mr | elysium
  mode: string // NMPARTE | DOCPARTE | NUMOAB | NMADVOGADO
  query: string
  kind?: 'adv' | 'parte' // força o tipo de relatório (advogado vs pessoa/empresa)
  logoMr: string
  logoEly: string
  outPdf: string
  onLog?: (line: string) => void
}

// Relatório de PERFIL DE ENTIDADE (report_entity.py) — busca por nome/CPF/CNPJ/OAB/advogado.
export async function generateEntityReportPdf(
  o: GenEntityReportOpts
): Promise<{ ok: boolean; pdf?: string; log: string }> {
  const tmpHtml = path.join(os.tmpdir(), `coletor-report-entity-${Date.now()}.html`)
  const { ok, log } = await runPythonScript(
    o.python,
    [
      o.scriptPath,
      '--excel', o.excelPath,
      '--theme', o.theme,
      '--mode', o.mode,
      '--query', o.query,
      ...(o.kind ? ['--kind', o.kind] : []),
      '--out-html', tmpHtml,
      '--logo-mr', o.logoMr,
      '--logo-ely', o.logoEly,
      ...filtroArgs(o)
    ],
    o.onLog
  )
  if (!ok || !fs.existsSync(tmpHtml)) return { ok: false, log: log || 'Python não gerou o HTML.' }
  try {
    await renderHtmlToPdf(tmpHtml, o.outPdf)
  } catch (e) {
    return { ok: false, log: log + `\nErro ao gerar PDF: ${(e as Error).message}` }
  } finally {
    try { fs.unlinkSync(tmpHtml) } catch { /* ignore */ }
  }
  return { ok: true, pdf: o.outPdf, log }
}
