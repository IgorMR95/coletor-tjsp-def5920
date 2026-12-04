// Relatório CNJ no app desktop: coleta + HTML (cnjReportRender) + PDF pelo Electron.
import { BrowserWindow } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'
import * as XLSX from 'xlsx'
import { coletarEntidade, type CnjProgress } from './scrapers/cnj'
import { makeThemes, renderEntidade, entidadeXlsx } from './cnjReportRender'
export { renderMercado, mercadoXlsx, renderEntidade } from './cnjReportRender'

// ---------------- PDF via Electron ----------------
async function renderHtmlToPdf(htmlPath: string, outPdf: string): Promise<void> {
  const win = new BrowserWindow({ show: false, width: 1000, height: 1300, webPreferences: { offscreen: true } })
  try {
    await win.loadFile(htmlPath)
    await new Promise((r) => setTimeout(r, 700))
    const data = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true, margins: { marginType: 'none' } })
    fs.writeFileSync(outPdf, data)
  } finally {
    win.destroy()
  }
}

function readLogo(p?: string): string {
  try { if (p && fs.existsSync(p)) return 'data:image/png;base64,' + fs.readFileSync(p).toString('base64') } catch { /* ignore */ }
  return ''
}

export interface CnjReportOpts {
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
  logoMr?: string
  logoEly?: string
  onProgress?: CnjProgress
}

export async function generateCnjReport(o: CnjReportOpts): Promise<{ ok: boolean; pdf?: string; html?: string; xlsx?: string; log: string }> {
  try {
    const themes = makeThemes(readLogo(o.logoMr), readLogo(o.logoEly))
    const theme = themes[o.theme || 'neutro'] || themes.neutro
    if (!o.query || !o.query.trim()) return { ok: false, log: 'Informe o termo (tema), o nome da parte ou a OAB/nome do advogado.' }
    const d = await coletarEntidade({
      tipo: o.kind, query: o.query, uf: o.uf, tribunais: o.tribunais, ufs: o.ufs,
      maxProcessos: o.maxProcessos, dataInicio: o.dataInicio, dataFim: o.dataFim, meio: o.meio
    }, o.onProgress)
    // Sem publicações no DJEN: distinguir instabilidade do servidor de "nenhum resultado real".
    if (d.processosDistintos === 0) {
      return {
        ok: false,
        log: d.djenServerErro
          ? 'O DJEN (comunicaapi.pje.jus.br) está instável agora e devolveu erro de servidor (504/5xx) durante a coleta — nenhuma publicação foi obtida. Isso é do lado do CNJ, não da busca. Tente novamente em alguns minutos.'
          : 'Nenhuma publicação encontrada no DJEN para esse termo nos últimos 12 meses. Confira a grafia do nome/tema, a OAB/UF, ou amplie o período e os tribunais.'
      }
    }
    o.onProgress?.('Montando o relatório…', 96)
    const html = renderEntidade(d, theme)
    const wb = entidadeXlsx(d)
    const tipoLabel = o.kind === 'tema' ? 'Tema' : o.kind === 'advogado' ? 'Advogado' : 'Parte'
    const nomeArq = `Relatorio CNJ - ${tipoLabel} ${d.alvo} (${theme.id})`
    const safe = nomeArq.replace(/[\\/:*?"<>|]/g, '').slice(0, 90)
    const dir = o.outDir && fs.existsSync(o.outDir) ? o.outDir : os.tmpdir()
    const htmlTmp = path.join(os.tmpdir(), `cnj-${Date.now()}.html`)
    fs.writeFileSync(htmlTmp, html, 'utf8')
    const outPdf = path.join(dir, `${safe}.pdf`)
    const outHtml = path.join(dir, `${safe}.html`)
    const outXlsx = path.join(dir, `${safe}.xlsx`)
    try { fs.copyFileSync(htmlTmp, outHtml) } catch { /* ignore */ }
    try { XLSX.writeFile(wb, outXlsx) } catch { /* ignore */ }
    await renderHtmlToPdf(htmlTmp, outPdf)
    try { fs.unlinkSync(htmlTmp) } catch { /* ignore */ }
    o.onProgress?.('Concluído.', 100)
    return { ok: true, pdf: outPdf, html: outHtml, xlsx: outXlsx, log: 'ok' }
  } catch (e) {
    return { ok: false, log: 'Falha ao gerar relatório CNJ: ' + (e as Error).message }
  }
}
