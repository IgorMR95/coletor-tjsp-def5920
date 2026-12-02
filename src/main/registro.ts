// Registro de consultas (prometido no projeto DEF5920, seção 7.2): cada consulta feita pelo app
// é anotada num arquivo local (uma linha JSON por consulta), com data, tipo, alvo, duração e
// resultado. Nunca grava chaves de API nem os dados retornados — só o que permite auditar o uso.
import { app, ipcMain, shell } from 'electron'
import * as fs from 'fs'
import * as path from 'path'

// Canais que representam CONSULTAS (os demais — diálogos, abrir pasta etc. — não são registrados).
const CONSULTAS: Record<string, string> = {
  'collection:run': 'Coleta e-SAJ (TJSP)',
  'cnj:generate': 'Jurimetria nacional (DJEN + DataJud)',
  'report:generate': 'Relatório e-SAJ (gerado a partir de coleta)',
  'ai:strategic': 'Síntese por IA (opcional)',
  'raiox:analisar': 'Raio-X: triagem de executados',
  'raiox:perfil': 'Raio-X: perfil',
  'raiox:ficha': 'Raio-X: ficha cadastral',
  'raiox:acoes': 'Raio-X: ações judiciais',
  'raiox:diario': 'Raio-X: diários oficiais',
  'raiox:socioEmpresas': 'Raio-X: empresas do sócio',
  'raiox:enderecoEmpresas': 'Raio-X: empresas no endereço',
  'raiox:sociosDaEmpresa': 'Raio-X: sócios da empresa',
  'raiox:grupoEconomico': 'Raio-X: grupo econômico',
  'raiox:contagemSocios': 'Raio-X: vínculos por sócio',
  'raiox:patrimonio': 'Raio-X: estabelecimentos',
  'raiox:bens': 'Raio-X: bens declarados (TSE)',
  'raiox:antecedentes': 'Raio-X: dívida ativa e sanções',
  'raiox:integridade': 'Raio-X: integridade (MTE, IBAMA, CGU)'
}

export const arquivoRegistro = (): string => path.join(app.getPath('userData'), 'registro-de-consultas.jsonl')

// Resumo seguro do que foi pedido: tira chaves/segredos e não copia listas de dados.
function resumo(v: unknown, prof = 0): unknown {
  if (v == null || typeof v !== 'object') return typeof v === 'string' && v.length > 200 ? v.slice(0, 200) + '…' : v
  if (Array.isArray(v)) return prof === 0 && v.length <= 50 ? v.map((x) => resumo(x, prof + 1)) : `[${v.length} itens]`
  if (prof > 2) return '{…}'
  const out: Record<string, unknown> = {}
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (/key|token|senha|password|secret/i.test(k)) { out[k] = x ? '(omitido)' : x; continue }
    if (k === 'data' || k === 'items') { out[k] = Array.isArray(x) ? `[${x.length} itens]` : '(omitido)'; continue }
    out[k] = resumo(x, prof + 1)
  }
  return out
}

export function registrar(evento: Record<string, unknown>): void {
  try {
    fs.mkdirSync(path.dirname(arquivoRegistro()), { recursive: true })
    fs.appendFileSync(arquivoRegistro(), JSON.stringify({ quando: new Date().toISOString(), ...evento }) + '\n', 'utf8')
  } catch {
    /* registro nunca derruba a consulta */
  }
}

// Envolve ipcMain.handle: todo canal de consulta passa a ser registrado (início, fim, duração, erro).
export function instalarRegistro(): void {
  const original = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = ((canal: string, fn: (...a: unknown[]) => unknown) => {
    const tipo = CONSULTAS[canal]
    if (!tipo) return original(canal, fn)
    return original(canal, async (...args: unknown[]) => {
      const t0 = Date.now()
      const pedido = resumo(args.length > 2 ? args.slice(1) : args[1])
      try {
        const r = await fn(...args)
        const n = Array.isArray(r) ? r.length : undefined
        registrar({ tipo, canal, pedido, ok: true, resultados: n, duracao_s: Math.round((Date.now() - t0) / 1000) })
        return r
      } catch (err) {
        registrar({ tipo, canal, pedido, ok: false, erro: (err as Error).message, duracao_s: Math.round((Date.now() - t0) / 1000) })
        throw err
      }
    })
  }) as typeof ipcMain.handle

  original('registro:abrir', () => {
    if (!fs.existsSync(arquivoRegistro())) registrar({ tipo: 'Registro criado' })
    return shell.openPath(arquivoRegistro())
  })
  // Confirmação humana antes de emitir o parecer do Raio-X (seção 7.2 do projeto).
  original('registro:revisao', (_e, info: Record<string, unknown>) => {
    registrar({ tipo: 'Revisão humana confirmada antes do parecer', ...((resumo(info) as Record<string, unknown>) || {}) })
    return true
  })
}
