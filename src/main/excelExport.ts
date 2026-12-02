// Exportação das planilhas (espelha as saídas do Script Modelo.R).
import * as path from 'path'
import * as fs from 'fs'
import * as XLSX from 'xlsx'
import type { CollectionOptions, CollectionResult } from '@shared/types'

const EXCEL_CHAR_LIMIT = 32700

function sanitizeRows(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows.map((r) => {
    const out: Record<string, unknown> = {}
    for (const key in r) {
      const v = r[key]
      if (typeof v === 'string' && v.length > EXCEL_CHAR_LIMIT) {
        out[key] = v.substring(0, EXCEL_CHAR_LIMIT) + ' [TRUNCADO]'
      } else if (typeof v === 'object' && v !== null) {
        out[key] = JSON.stringify(v).substring(0, EXCEL_CHAR_LIMIT)
      } else {
        out[key] = v
      }
    }
    return out
  })
}

function writeSheet(rows: Record<string, unknown>[], file: string): string {
  const ws = XLSX.utils.json_to_sheet(sanitizeRows(rows))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'dados')
  XLSX.writeFile(wb, file)
  return file
}

// Escreve os itens em memória num xlsx (mesmo formato do processos_arrumados) — usado
// para gerar o relatório direto da coleta atual, sem depender de um arquivo já salvo.
export function writeItemsSheet(items: unknown[], file: string): string {
  return writeSheet(items as Record<string, unknown>[], file)
}

export function exportExcel(result: CollectionResult, opts: CollectionOptions): string[] {
  const dir = path.join(opts.saida.pasta, 'tabelas')
  fs.mkdirSync(dir, { recursive: true })
  const arquivos: string[] = []
  const p = (name: string): string => path.join(dir, name)

  // Planilha principal — processos_arrumados (wide)
  arquivos.push(writeSheet(result.items as unknown as Record<string, unknown>[], p('processos_arrumados.xlsx')))

  if (opts.saida.planilhasPorSistema) {
    if (result.cjpg.length)
      arquivos.push(writeSheet(result.cjpg as unknown as Record<string, unknown>[], p('cjpg.xlsx')))
    if (result.cpopg.length)
      arquivos.push(writeSheet(result.cpopg as unknown as Record<string, unknown>[], p('cpopg.xlsx')))
    if (result.cposg.length)
      arquivos.push(writeSheet(result.cposg as unknown as Record<string, unknown>[], p('cposg.xlsx')))
    if (result.cposgcr.length)
      arquivos.push(
        writeSheet(result.cposgcr as unknown as Record<string, unknown>[], p('cposgcr.xlsx'))
      )
  }

  if (opts.saida.planilhaPrincipal) {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(sanitizeRows(result.items as unknown as Record<string, unknown>[])),
      'processos_arrumados'
    )
    if (result.cpopg.length)
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(sanitizeRows(result.cpopg as unknown as Record<string, unknown>[])),
        'cpopg'
      )
    if (result.cposg.length)
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(sanitizeRows(result.cposg as unknown as Record<string, unknown>[])),
        'cposg'
      )
    const file = p('planilha_principal.xlsx')
    XLSX.writeFile(wb, file)
    arquivos.push(file)
  }

  if (opts.saida.prospeccao) {
    // Uma linha por parte (explode partes_raw) — útil para captação.
    const rows: Record<string, unknown>[] = []
    for (const it of result.items) {
      const blocks = String(it.partes_raw || '')
        .split(/\n+/)
        .filter(Boolean)
      if (blocks.length === 0) {
        rows.push({ processo: it.numero, parte: 'NA', valor_acao: it.valor_acao, classe: it.classe, assunto: it.assunto, vara: it.vara_atual })
      }
      for (const b of blocks) {
        rows.push({
          processo: it.numero,
          parte: b.split('|')[0].trim(),
          valor_acao: it.valor_acao,
          classe: it.classe,
          assunto: it.assunto,
          vara: it.vara_atual,
          comarca: it.comarca,
          resultado: it.resultado_sentenca,
          link: it.link
        })
      }
    }
    arquivos.push(writeSheet(rows, p('prospeccao.xlsx')))
  }

  return arquivos
}
