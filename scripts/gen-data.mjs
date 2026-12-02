// Gera foros.json e assuntos.json (para os dropdowns) a partir dos CSVs extraídos do pacote R.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const codigosDir = path.join(root, 'resources', 'codigos')
const outDir = path.join(root, 'src', 'renderer', 'src', 'data')
fs.mkdirSync(outDir, { recursive: true })

// Parser CSV simples com suporte a aspas (formato do write.csv do R)
function parseCSV(text) {
  const rows = []
  let row = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else inQuotes = false
      } else field += c
    } else {
      if (c === '"') inQuotes = true
      else if (c === ',') {
        row.push(field)
        field = ''
      } else if (c === '\n') {
        row.push(field)
        rows.push(row)
        row = []
        field = ''
      } else if (c === '\r') {
        // ignore
      } else field += c
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

function readCSV(name) {
  const file = path.join(codigosDir, name)
  if (!fs.existsSync(file)) {
    console.warn('CSV ausente:', name)
    return { header: [], rows: [] }
  }
  const text = fs.readFileSync(file, 'utf-8')
  const all = parseCSV(text).filter((r) => r.length > 1)
  const header = all[0]
  const rows = all.slice(1)
  return { header, rows }
}

// ---- FOROS (codigos2: distribuidor = cdForo, descricao) ----
const foros = []
const seenForo = new Set()
{
  const { header, rows } = readCSV('codigos2.csv')
  const iCod = header.indexOf('distribuidor')
  const iDesc = header.indexOf('descricao')
  for (const r of rows) {
    const codigo = (r[iCod] || '').trim()
    const nome = (r[iDesc] || '').trim()
    if (!codigo || seenForo.has(codigo)) continue
    seenForo.add(codigo)
    foros.push({ codigo, nome })
  }
}
foros.sort((a, b) => a.nome.localeCompare(b.nome, 'pt'))
fs.writeFileSync(path.join(outDir, 'foros.json'), JSON.stringify(foros, null, 0), 'utf-8')

// ---- ASSUNTOS (assuntos: area, assunto="codigo - nome") ----
const assuntos = []
{
  const { header, rows } = readCSV('assuntos.csv')
  const iArea = header.indexOf('area')
  const iAss = header.indexOf('assunto')
  for (const r of rows) {
    const raw = (r[iAss] || '').trim()
    const area = (r[iArea] || '').trim()
    const m = raw.match(/^(\d+)\s*-\s*(.+)$/)
    if (!m) continue
    assuntos.push({ codigo: m[1], nome: m[2], area })
  }
}
fs.writeFileSync(path.join(outDir, 'assuntos.json'), JSON.stringify(assuntos, null, 0), 'utf-8')

const sbc = foros.find((f) => /bernardo/i.test(f.nome))
console.log(`foros: ${foros.length} | assuntos: ${assuntos.length}`)
console.log('exemplo São Bernardo =>', sbc)
console.log('exemplo assunto[0] =>', assuntos[0])
