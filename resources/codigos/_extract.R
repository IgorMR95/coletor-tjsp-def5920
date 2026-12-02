options(width = 200, stringsAsFactors = FALSE)
suppressMessages(suppressWarnings(library(tjsp)))

out <- "C:/Users/Admin/Documents/Profissional/Elysium Legal Inteligence/App/resources/codigos"

dump_ds <- function(name) {
  cat("\n@@@@@@@@@@ DATASET:", name, "@@@@@@@@@@\n")
  ok <- tryCatch({ data(list = name, package = "tjsp", envir = environment()); TRUE },
                 error = function(e) FALSE)
  if (!ok || !exists(name, envir = environment())) { cat("  <indisponível>\n"); return(invisible()) }
  obj <- get(name, envir = environment())
  cat("class:", paste(class(obj), collapse=","), "\n")
  if (is.data.frame(obj)) {
    cat("dim:", nrow(obj), "x", ncol(obj), "\n")
    cat("cols:", paste(names(obj), collapse=" | "), "\n")
    print(utils::head(obj, 6))
    write.csv(obj, file.path(out, paste0(name, ".csv")), row.names = FALSE, fileEncoding = "UTF-8")
    cat(">> salvo:", paste0(name, ".csv"), "\n")
  } else {
    cat("length:", length(obj), "\n")
    print(utils::head(obj, 10))
  }
}
for (n in c("assuntos","codigos","codigos2","municipios","tpu","imoveis")) dump_ds(n)

# Assinaturas das funções R que VAMOS usar (acórdãos + leitores ricos)
ns <- getNamespace("tjsp")
sig <- function(name) {
  cat("\n========== formals:", name, "==========\n")
  f <- tryCatch(get(name, envir = ns), error = function(e) NULL)
  if (is.null(f)) { cat("  <não encontrada>\n"); return(invisible()) }
  print(args(f))
}
for (n in c("tjsp_baixar_acordaos_cposg","tjsp_baixar_acordaos_cposg2","tjsp_baixar_acordaos_cjsg",
            "tjsp_ler_acordaos_cjsg","ler_acordaos","tjsp_ler_dispositivo","tjsp_ler_decisoes_cposg",
            "ler_entrada","tjsp_ler_partes","ajustar_assuntos")) sig(n)
