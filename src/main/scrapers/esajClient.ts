// Cliente e-SAJ para o processo Node do Electron.
// Diferente do TetsuoHUB (browser + proxy Vercel/CORS): aqui chamamos o e-SAJ
// DIRETAMENTE, sem proxy, porque o Node não tem restrição de CORS.
//
// IMPORTANTE: o e-SAJ usa um balanceador de carga com cookie de afinidade
// (ex.: K-JSESSIONID-xxxx) ALÉM do JSESSIONID. A paginação (trocarDePagina,
// paginaConsulta) depende de TODOS esses cookies — por isso mantemos um cookie jar
// completo e reenviamos tudo. O token de sessão trafegado entre chamadas
// (campo `jsessionid` por compatibilidade) carrega a STRING COMPLETA de cookies.

export const delay = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, Math.floor(ms)))

export const randomDelay = (min: number, max: number): Promise<void> =>
  delay(Math.floor(Math.random() * (max - min + 1) + min))

export interface ESAJResponse {
  html: string
  /** String completa de cookies (jar serializado), reaproveitada nas próximas chamadas. */
  jsessionid: string | null
  status: number
}

const DEFAULT_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'pt-BR,pt;q=0.9',
  Connection: 'keep-alive',
  'Upgrade-Insecure-Requests': '1'
}

function parseCookieString(str: string | null | undefined): Map<string, string> {
  const jar = new Map<string, string>()
  if (!str) return jar
  for (const part of str.split(';')) {
    const s = part.trim()
    if (!s) continue
    const i = s.indexOf('=')
    if (i > 0) jar.set(s.slice(0, i).trim(), s.slice(i + 1).trim())
  }
  return jar
}

function mergeSetCookie(jar: Map<string, string>, res: Response): void {
  let arr: string[] = []
  const anyHeaders = res.headers as unknown as { getSetCookie?: () => string[] }
  if (typeof anyHeaders.getSetCookie === 'function') {
    arr = anyHeaders.getSetCookie()
  } else {
    const sc = res.headers.get('set-cookie')
    if (sc) arr = [sc]
  }
  for (const c of arr) {
    const first = c.split(';')[0]
    const i = first.indexOf('=')
    if (i > 0) jar.set(first.slice(0, i).trim(), first.slice(i + 1).trim())
  }
}

function serializeJar(jar: Map<string, string>): string | null {
  if (!jar.size) return null
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
}

export async function fetchESAJ(
  url: string,
  jsessionid?: string | null,
  method: 'GET' | 'POST' = 'GET',
  body?: string
): Promise<ESAJResponse> {
  const jar = parseCookieString(jsessionid)
  const headers: Record<string, string> = { ...DEFAULT_HEADERS }
  const cookieHeader = serializeJar(jar)
  if (cookieHeader) headers['Cookie'] = cookieHeader
  if (method === 'POST' && body) headers['Content-Type'] = 'application/x-www-form-urlencoded'

  const controller = new AbortController()
  // 60s: o e-SAJ às vezes responde a busca do CJPG em ~30s+ em horários de pico.
  const timeout = setTimeout(() => controller.abort(), 60_000)
  try {
    const res = await fetch(url, {
      method,
      headers,
      body: method === 'POST' && body ? body : undefined,
      signal: controller.signal,
      redirect: 'follow'
    })
    const html = await res.text()
    mergeSetCookie(jar, res)
    return { html, jsessionid: serializeJar(jar), status: res.status }
  } finally {
    clearTimeout(timeout)
  }
}

export async function fetchESAJWithRetry(
  url: string,
  jsessionid?: string | null,
  retries = 3,
  method: 'GET' | 'POST' = 'GET',
  body?: string
): Promise<ESAJResponse> {
  let lastError: Error = new Error('Falha desconhecida')
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const r = await fetchESAJ(url, jsessionid, method, body)
      if (r.status >= 500) throw new Error(`e-SAJ retornou status ${r.status}`)
      return r
    } catch (err) {
      lastError = err as Error
      // erro de rede/timeout: backoff LOCAL só desta requisição (não pausa os outros workers)
      if (attempt < retries - 1) await delay(1500 * (attempt + 1))
    }
  }
  throw new Error(`Falha ao conectar com o TJSP após ${retries} tentativas: ${lastError.message}`)
}
