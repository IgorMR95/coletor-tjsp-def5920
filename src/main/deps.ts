// Detecção de dependências externas (R + pacote tjsp) usadas só para acórdãos PDF.
import { execFile } from 'child_process'
import * as fs from 'fs'
import type { DepsStatus } from '@shared/types'

function tryExec(cmd: string, args: string[], timeout = 8000): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true }, (err, stdout, stderr) => {
      if (err) return resolve(null)
      resolve((stdout || stderr || '').toString())
    })
  })
}

const R_CANDIDATES = [
  'C:/Program Files/R/R-4.2.2/bin/Rscript.exe',
  'C:/Program Files/R/R-4.3.0/bin/Rscript.exe',
  'C:/Program Files/R/R-4.4.0/bin/Rscript.exe',
  'Rscript'
]

export async function findRscript(): Promise<string | null> {
  // procura versões instaladas em Program Files\R
  try {
    const baseDir = 'C:/Program Files/R'
    if (fs.existsSync(baseDir)) {
      for (const v of fs.readdirSync(baseDir)) {
        const candidate = `${baseDir}/${v}/bin/Rscript.exe`
        if (fs.existsSync(candidate)) return candidate
      }
    }
  } catch {
    /* ignore */
  }
  for (const c of R_CANDIDATES) {
    if (c.includes('/') && fs.existsSync(c)) return c
    const out = await tryExec(c, ['--version'])
    if (out) return c
  }
  return null
}

export async function checkDeps(): Promise<DepsStatus> {
  const rPath = await findRscript()
  const status: DepsStatus = {
    node: process.version,
    rDisponivel: !!rPath,
    rPath: rPath ?? undefined
  }
  if (rPath) {
    const ver = await tryExec(rPath, ['--version'])
    if (ver) status.rVersao = (ver.split('\n')[0] || '').trim()
    const tjsp = await tryExec(rPath, [
      '-e',
      'cat(requireNamespace("tjsp", quietly=TRUE))'
    ])
    status.tjspInstalado = !!tjsp && tjsp.includes('TRUE')
  }
  return status
}
