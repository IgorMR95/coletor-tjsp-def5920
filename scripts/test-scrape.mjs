// Validação real do motor: fetch direto ao e-SAJ (sem proxy) + parse com linkedom.
import { parseHTML } from 'linkedom'

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

async function get(url, jsession) {
  const headers = { 'User-Agent': UA, 'Accept-Language': 'pt-BR,pt;q=0.9' }
  if (jsession) headers['Cookie'] = `JSESSIONID=${jsession}`
  const res = await fetch(url, { headers, redirect: 'follow' })
  const html = await res.text()
  let js = jsession || null
  const sc = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : []
  const joined = sc.join('; ') || res.headers.get('set-cookie') || ''
  const m = joined.match(/JSESSIONID=([^;]+)/i)
  if (m) js = m[1]
  return { html, js, status: res.status }
}

async function testCpopg(numero) {
  console.log(`\n--- CPOPG capa: ${numero} ---`)
  const qp = new URLSearchParams({
    conversationId: '',
    cbPesquisa: 'NUMPROC',
    'dadosConsulta.valorConsulta': numero,
    cdForo: '-1'
  })
  const url = `https://esaj.tjsp.jus.br/cpopg/search.do?${qp.toString()}`
  let { html, js, status } = await get(url)
  let { document } = parseHTML(html)
  if (!document.getElementById('numeroProcesso')) {
    const link = document.querySelector('a.linkProcesso')
    if (link) {
      const href = link.getAttribute('href')
      const u = href.startsWith('http') ? href : `https://esaj.tjsp.jus.br${href}`
      ;({ html, js, status } = await get(u, js))
      ;({ document } = parseHTML(html))
    }
  }
  const txt = (id) => document.getElementById(id)?.textContent?.trim() || '(vazio)'
  console.log('status:', status)
  console.log('numero :', txt('numeroProcesso'))
  console.log('classe :', txt('classeProcesso'))
  console.log('assunto:', txt('assuntoProcesso'))
  console.log('foro   :', txt('foroProcesso'))
  console.log('vara   :', txt('varaProcesso'))
  console.log('juiz   :', txt('juizProcesso'))
  console.log('valor  :', txt('valorAcaoProcesso'))
  const tp = document.getElementById('tablePartesPrincipais')
  console.log('partes :', tp ? tp.querySelectorAll('tr').length + ' linhas' : 'sem tabela')
}

async function testCjpg(termo) {
  console.log(`\n--- CJPG preflight: "${termo}" ---`)
  const qp = new URLSearchParams({
    conversationId: '',
    'dadosConsulta.pesquisaLivre': `"${termo}"`,
    'dadosConsulta.ordenacao': 'DESC',
    tipoNumero: 'PADRAO',
    paginaConsulta: '1'
  })
  const url = `https://esaj.tjsp.jus.br/cjpg/pesquisar.do?${qp.toString()}`
  const { html, status } = await get(url)
  const { document } = parseHTML(html)
  let total = 0
  const countTd = document.querySelector('td[bgcolor="#EEEEEE"]')
  if (countTd) {
    const m = countTd.textContent?.match(/de\s+([\d.,]+)/i)
    if (m) total = parseInt(m[1].replace(/[.,]/g, ''))
  }
  const spans = document.querySelectorAll('a > span.fonteNegrito')
  console.log('status:', status, '| total estimado:', total, '| spans na pág1:', spans.length)
  if (spans.length) console.log('primeiro processo:', spans[0].textContent?.trim())
}

const proc = process.argv[2] || '1036403-68.2024.8.26.0564'
await testCpopg(proc)
await testCjpg('alienação fiduciária')
console.log('\nOK')
