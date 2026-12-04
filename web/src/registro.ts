// Registro de consultas (projeto DEF5920, seção 7.2) na versão web: cada consulta vira uma linha
// guardada NO PRÓPRIO NAVEGADOR de quem usa (localStorage). Nada vai para servidor.
// Grava o que foi pedido, quando, quanto demorou e se deu certo; nunca os dados devolvidos.
const CHAVE = 'coletor-tjsp:registro-de-consultas'
const MAX_LINHAS = 2000

function resumo(v: unknown, prof = 0): unknown {
  if (v == null || typeof v !== 'object') return typeof v === 'string' && v.length > 200 ? v.slice(0, 200) + '…' : v
  if (Array.isArray(v)) return prof === 0 && v.length <= 50 ? v.map((x) => resumo(x, prof + 1)) : `[${v.length} itens]`
  if (prof > 2) return '{…}'
  const out: Record<string, unknown> = {}
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (/key|token|senha|password|secret/i.test(k)) { out[k] = x ? '(omitido)' : x; continue }
    out[k] = resumo(x, prof + 1)
  }
  return out
}

export function registrar(e: { canal: string; args: unknown[]; ok: boolean; ms: number; erro?: string }): void {
  try {
    const linha = JSON.stringify({ quando: new Date().toISOString(), canal: e.canal, pedido: resumo(e.args), ok: e.ok, duracaoMs: e.ms, ...(e.erro ? { erro: e.erro.slice(0, 300) } : {}) })
    const atual = (localStorage.getItem(CHAVE) || '').split('\n').filter(Boolean)
    atual.push(linha)
    localStorage.setItem(CHAVE, atual.slice(-MAX_LINHAS).join('\n'))
  } catch { /* navegador sem armazenamento: segue sem registrar */ }
}

export function totalRegistros(): number {
  try { return (localStorage.getItem(CHAVE) || '').split('\n').filter(Boolean).length } catch { return 0 }
}

// Baixa o registro como arquivo .jsonl (uma consulta por linha).
export function baixarRegistro(): string {
  const txt = (localStorage.getItem(CHAVE) || '') + '\n'
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([txt], { type: 'application/x-ndjson' }))
  a.download = `registro-de-consultas-${new Date().toISOString().slice(0, 10)}.jsonl`
  a.click()
  return a.download
}

export function limparRegistro(): void {
  try { localStorage.removeItem(CHAVE) } catch { /* ignore */ }
}
