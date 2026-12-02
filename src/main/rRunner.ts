// Integração com R via Rscript — usado APENAS para baixar acórdãos em PDF (cposg/cposgcr),
// que é a parte que o Node não cobre. Gera um script parametrizado e o executa.
import { spawn } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'

export interface RAcordaosOptions {
  rscriptPath: string
  processos: string[]
  outputBase: string // pasta de saída (criará documentos/acordaos cposg|cposgcr)
  cposg: boolean
  cposgcr: boolean
  onLog?: (line: string) => void
}

function buildRScript(procFile: string, outBase: string, cposg: boolean, cposgcr: boolean): string {
  const outBaseR = outBase.replace(/\\/g, '/')
  const procFileR = procFile.replace(/\\/g, '/')
  return `
suppressMessages(suppressWarnings(library(tjsp)))
suppressMessages(suppressWarnings(library(httr)))
suppressMessages(suppressWarnings(library(xml2)))
suppressMessages(suppressWarnings(library(purrr)))
suppressMessages(suppressWarnings(library(stringr)))
suppressMessages(suppressWarnings(library(lubridate)))

processos <- readLines("${procFileR}", warn = FALSE)
processos <- processos[nchar(trimws(processos)) > 0]
cat("R: ", length(processos), " processos para acordaos\\n", sep = "")

dir_cposg <- file.path("${outBaseR}", "documentos", "acordaos cposg")
dir_cposgcr <- file.path("${outBaseR}", "documentos", "acordaos cposgcr")
dir.create(dir_cposg, recursive = TRUE, showWarnings = FALSE)
dir.create(dir_cposgcr, recursive = TRUE, showWarnings = FALSE)

${
  cposg
    ? `cat("R: baixando acordaos CPOSG...\\n")
res_cposg <- tryCatch(tjsp_baixar_acordaos_cposg(processos = processos, diretorio = dir_cposg),
                      error = function(e) { cat("R ERRO cposg:", conditionMessage(e), "\\n"); NULL })
cat("R: CPOSG concluido\\n")`
    : ''
}

${
  cposgcr
    ? `cat("R: baixando acordaos CPOSGCR...\\n")
httr::set_config(httr::config(ssl_verifypeer = FALSE))
baixar_acordaos_cposgcr <- function(processos, diretorio) {
  purrr::walk(processos, purrr::possibly(function(p) {
    httr::GET("https://esaj.tjsp.jus.br/cposgcr/open.do?gateway=true")
    unificado <- stringr::str_extract(p, ".{15}")
    foro <- stringr::str_extract(gsub("\\\\D","",p), "\\\\d{4}$")
    query1 <- list(conversationId = "", paginaConsulta = "1", "localPesquisa.cdLocal" = "-1",
                   cbPesquisa = "NUMPROC", tipoNuProcesso = "UNIFICADO",
                   numeroDigitoAnoUnificado = unificado, foroNumeroUnificado = foro,
                   dePesquisaNuUnificado = p, dePesquisa = "", uuidCaptcha = "", pbEnviar = "Pesquisar")
    r1 <- httr::RETRY("GET", url = "https://esaj.tjsp.jus.br/cposgcr/search.do?", query = query1, quiet = TRUE, httr::timeout(5))
    c1 <- httr::content(r1)
    if (xml2::xml_find_first(c1, "boolean(//div[@id='listagemDeProcessos'])")) {
      hrefs <- xml2::url_absolute(xml2::xml_attr(xml2::xml_find_all(c1, "//a[@class='linkProcesso']"), "href"), "https://esaj.tjsp.jus.br")
      pages <- purrr::map(hrefs, ~httr::content(httr::RETRY("GET", .x, httr::timeout(5))))
    } else { pages <- list(c1) }
    purrr::walk(pages, purrr::possibly(function(cc) {
      doc <- cc %>% xml2::xml_find_all("//a[@class='linkMovVincProc' and (contains(normalize-space(.), 'Julgado Virtualmente') or contains(normalize-space(.), 'Acordao Finalizado') or contains(normalize-space(.), 'Acordão Finalizado'))]")
      doc_num <- doc %>% xml2::xml_attr("href") %>% stringr::str_extract("\\\\d+")
      cdProcesso <- cc %>% xml2::xml_find_all("//input[@name='cdProcesso']") %>% xml2::xml_attr("value")
      tempo <- as.character(floor(as.numeric(lubridate::now())*1000))
      purrr::walk(doc_num, purrr::possibly(function(num) {
        uri <- httr::parse_url("https://esaj.tjsp.jus.br/cposgcr/verificarAcessoMovimentacao.do?")
        uri$query <- list(cdDocumento = num, origemRecurso = "M", cdProcesso = cdProcesso[1], conversationId = "", "_" = tempo)
        u <- httr::build_url(uri)
        cverif <- httr::content(httr::RETRY("GET", u, httr::timeout(5), quiet = TRUE), "text")
        cfinal <- httr::content(httr::RETRY("GET", url = cverif, httr::timeout(5), quiet = TRUE), "text")
        parametro <- stringr::str_extract(cfinal, "nuSeq.+?(?=.,)")
        if (is.na(parametro)) return(invisible())
        urlpdf <- paste0("https://esaj.tjsp.jus.br/pastadigital/getPDF.do?", parametro)
        nome <- file.path(diretorio, paste0(stringr::str_remove_all(p, "\\\\D+"), "_", num, ".pdf"))
        httr::GET(urlpdf, httr::write_disk(nome, overwrite = TRUE))
      }, otherwise = NULL))
    }, otherwise = NULL))
  }, otherwise = NULL))
}
tryCatch(baixar_acordaos_cposgcr(processos, dir_cposgcr),
         error = function(e) cat("R ERRO cposgcr:", conditionMessage(e), "\\n"))
cat("R: CPOSGCR concluido\\n")`
    : ''
}

cat("R: FIM\\n")
`
}

export function runRAcordaos(opts: RAcordaosOptions): Promise<{ ok: boolean; log: string }> {
  return new Promise((resolve) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'coletor-tjsp-'))
    const procFile = path.join(tmpDir, 'processos.txt')
    const scriptFile = path.join(tmpDir, 'acordaos.R')
    fs.writeFileSync(procFile, opts.processos.join('\n'), 'utf-8')
    fs.writeFileSync(scriptFile, buildRScript(procFile, opts.outputBase, opts.cposg, opts.cposgcr), 'utf-8')

    let log = ''
    const child = spawn(opts.rscriptPath, ['--vanilla', scriptFile], { windowsHide: true })
    const handle = (buf: Buffer): void => {
      const s = buf.toString()
      log += s
      s.split(/\r?\n/).forEach((line) => {
        if (line.trim()) opts.onLog?.(line.trim())
      })
    }
    child.stdout.on('data', handle)
    child.stderr.on('data', handle)
    child.on('error', (e) => {
      opts.onLog?.(`Erro ao iniciar R: ${e.message}`)
      resolve({ ok: false, log: log + '\n' + e.message })
    })
    child.on('close', (code) => {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true })
      } catch {
        /* ignore */
      }
      resolve({ ok: code === 0, log })
    })
  })
}
