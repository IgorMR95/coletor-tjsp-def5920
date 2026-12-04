// Função da Vercel: intermediário navegador -> DataJud (CNJ).
// O DataJud não envia cabeçalhos CORS, então o navegador não pode chamá-lo direto.
// A APIKey do DataJud é pública (publicada pelo CNJ); fica aqui para poder ser trocada sem novo build.
const HOST = 'api-publica.datajud.cnj.jus.br'
const TRIBUNAL_RE = /^[a-z0-9]{3,12}$/ // o cliente só escolhe o tribunal; host e caminho são fixos
const DEFAULT_KEY = 'APIKey cDZHYzlZa0JadVREZDJCendQbXY6SkJlTzNjLV9TRENyQk1RdnFKZGRQdw=='

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function handler(req: any, res: any): Promise<void> {
  if (req.method !== 'POST') { res.status(405).json({ error: 'Método não permitido' }); return }
  const { tribunal, body } = req.body ?? {}
  if (!tribunal || typeof tribunal !== 'string' || !TRIBUNAL_RE.test(tribunal)) { res.status(400).json({ error: 'tribunal inválido' }); return }
  if (!body || typeof body !== 'object') { res.status(400).json({ error: 'consulta obrigatória' }); return }
  // trava simples: a consulta do motor pede no máximo algumas centenas de documentos
  if (typeof body.size === 'number' && body.size > 1000) body.size = 1000

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 55_000) // antes do teto da função (60 s)
  try {
    const r = await fetch(`https://${HOST}/api_publica_${tribunal}/_search`, {
      method: 'POST',
      headers: { Authorization: process.env.DATAJUD_API_KEY || DEFAULT_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal
    })
    clearTimeout(timer)
    const text = await r.text()
    // repassa o status: o motor decide se tenta de novo (429/5xx) ou desiste (4xx)
    if (!r.ok) { res.status(r.status).json({ error: `DataJud respondeu ${r.status}` }); return }
    res.setHeader('Content-Type', 'application/json')
    res.status(200).send(text)
  } catch (err) {
    clearTimeout(timer)
    const abortado = (err as Error)?.name === 'AbortError'
    res.status(abortado ? 504 : 502).json({ error: abortado ? 'DataJud demorou demais para responder' : 'Erro ao contatar o DataJud' })
  }
}
