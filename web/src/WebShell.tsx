import React, { useEffect, useState } from 'react'
import CnjReportPanel from '@app/components/CnjReportPanel'
import { RaioXApp } from '@app/raiox/RaioXApp'
import { baixarRegistro, totalRegistros } from './registro'

// Lastro — versão web do protótipo da disciplina DEF5920.
// Duas telas: a página de apresentação (Landing) e a área de trabalho (Area), com troca entre
// as duas ferramentas no topo. A navegação usa o hash da URL (#jurimetria, #raiox), para que o
// botão "voltar" do navegador funcione e o avaliador possa abrir uma ferramenta por link direto.

type Ferramenta = 'jurimetria' | 'raiox'
const REPO = 'https://github.com/IgorMR95/coletor-tjsp-def5920'

const FERRAMENTAS: Record<Ferramenta, { nome: string; curto: string }> = {
  jurimetria: { nome: 'Jurimetria nacional', curto: 'Jurimetria' },
  raiox: { nome: 'Raio-X Patrimonial', curto: 'Raio-X' }
}

function lerHash(): Ferramenta | null {
  const h = window.location.hash.replace('#', '')
  return h === 'jurimetria' || h === 'raiox' ? h : null
}

export default function WebShell(): React.ReactElement {
  const [aberto, setAberto] = useState<Ferramenta | null>(lerHash())
  useEffect(() => {
    const f = (): void => setAberto(lerHash())
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  const abrir = (f: Ferramenta | null): void => {
    if (f) window.location.hash = f
    else history.pushState(null, '', window.location.pathname)
    setAberto(f)
    window.scrollTo(0, 0)
  }
  return aberto ? <Area aberto={aberto} onAbrir={abrir} /> : <Landing onAbrir={abrir} />
}

// ---------------------------------------------------------------- marca
function Marca({ claro = false, tamanho = 28 }: { claro?: boolean; tamanho?: number }): React.ReactElement {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg width={tamanho} height={tamanho} viewBox="0 0 32 32" aria-hidden>
        <rect width="32" height="32" fill={claro ? '#ffffff' : '#0F5160'} />
        <rect x="7" y="8" width="11" height="3" fill={claro ? '#0F5160' : '#ffffff'} />
        <rect x="7" y="14" width="15" height="3" fill={claro ? '#0F5160' : '#ffffff'} />
        <rect x="7" y="20" width="18" height="4" fill="#E4572E" />
      </svg>
      <span className={`font-black uppercase tracking-[.14em] ${claro ? 'text-white' : 'text-tinta'}`} style={{ fontSize: Math.round(tamanho * 0.68) }}>Lastro</span>
    </span>
  )
}

function Rotulo({ children, claro = false }: { children: React.ReactNode; claro?: boolean }): React.ReactElement {
  return (
    <div className={`flex items-center gap-3 text-[11px] font-bold uppercase tracking-[.18em] ${claro ? 'text-brand-100' : 'text-brand-700'}`}>
      <span className="h-[2px] w-6 shrink-0 bg-lacre-500" />
      {children}
    </div>
  )
}

function Seta({ onClick, href, children, claro = false }: { onClick?: () => void; href?: string; children: React.ReactNode; claro?: boolean }): React.ReactElement {
  const cls = `group inline-flex items-center gap-1.5 font-bold underline-offset-4 hover:underline ${claro ? 'text-white' : 'text-brand-700'}`
  const conteudo = <>{children} <span aria-hidden className="transition-transform group-hover:translate-x-0.5">→</span></>
  return href
    ? <a className={cls} href={href} target="_blank" rel="noreferrer">{conteudo}</a>
    : <button className={cls} onClick={onClick}>{conteudo}</button>
}

// ---------------------------------------------------------------- landing
function Landing({ onAbrir }: { onAbrir: (f: Ferramenta) => void }): React.ReactElement {
  const [n, setN] = useState(totalRegistros())
  const ir = (id: string) => (e: React.MouseEvent): void => {
    e.preventDefault()
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
  }
  return (
    <div className="min-h-screen bg-white text-[15px] leading-[1.6] text-tinta">
      {/* barra utilitária */}
      <div className="bg-tinta text-[12px] text-slate-300">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-6 py-2">
          <span>Projeto de conclusão da disciplina <b className="font-semibold text-white">DEF5920</b> · Pós-Graduação em Direito · Faculdade de Direito da USP · 2026</span>
          <a className="ml-auto hover:text-white" href={REPO} target="_blank" rel="noreferrer">Código-fonte no GitHub →</a>
        </div>
      </div>

      {/* cabeçalho */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center gap-8 px-6 py-4">
          <Marca />
          <nav className="hidden items-center gap-6 text-[13px] font-semibold text-slate-600 md:flex">
            <a href="#ferramentas" onClick={ir('ferramentas')} className="hover:text-tinta">Ferramentas</a>
            <a href="#como-usar" onClick={ir('como-usar')} className="hover:text-tinta">Como usar</a>
            <a href="#fontes" onClick={ir('fontes')} className="hover:text-tinta">Fontes e limites</a>
            <a href="#projeto" onClick={ir('projeto')} className="hover:text-tinta">O projeto</a>
          </nav>
          <div className="ml-auto flex">
            <button onClick={() => onAbrir('jurimetria')} className="bg-brand-700 px-4 py-2 text-[13px] font-bold text-white hover:bg-brand-900">Jurimetria</button>
            <button onClick={() => onAbrir('raiox')} className="border-l border-brand-600 bg-brand-700 px-4 py-2 text-[13px] font-bold text-white hover:bg-brand-900">Raio-X</button>
          </div>
        </div>
      </header>

      {/* hero */}
      <section className="bg-brand-900 text-white">
        <div className="mx-auto grid max-w-6xl gap-10 px-6 py-16 md:grid-cols-[1fr_320px] md:py-20">
          <div>
            <Rotulo claro>Dados públicos do Estado a serviço da execução</Rotulo>
            <h1 className="mt-5 text-[32px] font-extrabold leading-[1.12] tracking-[-.01em] md:text-[44px]">
              Antes de insistir na execução, veja o que os dados públicos já dizem sobre o devedor e sobre quem litiga contra você.
            </h1>
            <p className="mt-6 max-w-2xl text-[16px] leading-[1.65] text-brand-100">
              O <b className="text-white">Lastro</b> cruza as publicações do DJEN, os metadados do DataJud e o cadastro do CNPJ
              para responder, em minutos e com a fonte de cada dado, duas perguntas da prática: <i>como essa parte ou esse
              advogado costuma se sair em juízo?</i> e <i>essa empresa ainda existe, e fechou depois de acionada?</i>
            </p>
            <div className="mt-8 flex flex-wrap gap-x-8 gap-y-3 text-[15px]">
              <Seta claro onClick={() => onAbrir('jurimetria')}>Abrir a Jurimetria nacional</Seta>
              <Seta claro onClick={() => onAbrir('raiox')}>Abrir o Raio-X Patrimonial</Seta>
            </div>
          </div>
          <dl className="grid grid-cols-2 self-end border-t border-brand-600 text-[13px] md:grid-cols-1">
            {[
              ['Fontes', 'DJEN, DataJud, Receita Federal e bases abertas'],
              ['Acesso', 'Sem login, sem convênio, sem base paga'],
              ['Regras', 'Escritas e auditáveis; sem IA no núcleo'],
              ['Saída', 'Tela, relatório em PDF e planilha Excel']
            ].map(([k, v]) => (
              <div key={k} className="border-b border-brand-600 py-3 pr-4">
                <dt className="text-[11px] font-bold uppercase tracking-[.16em] text-brand-200">{k}</dt>
                <dd className="mt-0.5 font-semibold text-white">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* faixa de aviso */}
      <section className="bg-lacre-500 text-tinta">
        <div className="mx-auto flex max-w-6xl flex-col gap-1 px-6 py-4 text-[14px] md:flex-row md:items-center md:gap-6">
          <b className="shrink-0 text-[12px] font-black uppercase tracking-[.16em]">Uso exclusivamente acadêmico</b>
          <span className="font-medium">
            Protótipo avaliativo. É proibido vender, explorar comercialmente, reproduzir ou redistribuir sem autorização escrita do autor.
            Os resultados não constituem parecer jurídico e dependem de conferência na fonte oficial.
          </span>
        </div>
      </section>

      {/* ferramentas */}
      <section id="ferramentas" className="scroll-mt-20 border-b border-slate-200">
        <div className="mx-auto grid max-w-6xl gap-8 px-6 py-14 md:grid-cols-[230px_1fr]">
          <div><Rotulo>Ferramentas</Rotulo></div>
          <div className="grid border-t border-tinta md:grid-cols-2">
            <Ferr
              n="01"
              titulo="Jurimetria nacional"
              pergunta="Como essa parte, esse advogado ou esse tema se comporta nos tribunais?"
              texto="Busca as publicações no DJEN, cruza cada processo com o DataJud e separa a atuação do alvo como autor e como réu: classes, assuntos, órgãos, desfechos, tempos e adversários frequentes. A capa do relatório declara quanto do resultado o DataJud conseguiu cobrir."
              entrada="Nome da parte; OAB ou nome do advogado; ou termo do tema"
              saida="Relatório em PDF e planilha com processo a processo"
              tempo="De 30 segundos (20 processos) a 7 minutos (200)"
              onAbrir={() => onAbrir('jurimetria')}
            />
            <Ferr
              n="02"
              titulo="Raio-X Patrimonial"
              pergunta="Essa empresa ainda existe, quem está por trás dela e o que pesa contra ela?"
              texto="A partir do CNPJ, reúne a ficha da Receita (situação, data da baixa, capital, sócios e datas de entrada), as ações judiciais, as filiais, a rede societária e os sinais de atenção que podem fundamentar um pedido de desconsideração, cada um com a condição que o disparou e o fundamento jurídico."
              entrada="CNPJ ou nome da empresa; nome de sócio"
              saida="Ficha, ações, rede societária e sinais, na tela"
              tempo="Ficha em segundos; ações de 30 segundos a 7 minutos"
              onAbrir={() => onAbrir('raiox')}
              borda
            />
          </div>
        </div>
      </section>

      {/* como usar */}
      <section id="como-usar" className="scroll-mt-20 bg-papel">
        <div className="mx-auto grid max-w-6xl gap-8 px-6 py-14 md:grid-cols-[230px_1fr]">
          <div>
            <Rotulo>Como usar</Rotulo>
            <p className="mt-4 text-[13px] text-slate-600">Roteiro de avaliação: dois testes curtos, com valores prontos para copiar (clique no valor).</p>
          </div>
          <div className="grid gap-10 md:grid-cols-2">
            <Passos
              titulo="Teste 1 · Jurimetria"
              passos={[
                <>Clique em <b>Jurimetria</b>, no topo da página.</>,
                <>Em <b>Tipo de pesquisa</b>, escolha <b>Parte</b> e digite <Cod>Jundiaí Shopping Center Ltda</Cod></>,
                <>Deixe <b>50 processos</b>. A tela mostra o tempo estimado antes da busca.</>,
                <>Clique em <b>Coletar e gerar relatório</b> e acompanhe a barra de progresso.</>,
                <>O relatório abre em nova aba, com o botão <b>Salvar em PDF</b>; a planilha sai pelo link <b>Excel</b>. Se a aba não abrir, permita pop-ups para o site.</>
              ]}
              obs="Confira na capa a cobertura do DataJud: ela diz quantos dos processos encontrados no DJEN tiveram classe, assuntos e movimentos."
            />
            <Passos
              titulo="Teste 2 · Raio-X"
              passos={[
                <>Clique em <b>Raio-X</b>, no topo da página.</>,
                <>Digite o CNPJ <Cod>47.960.950/0001-21</Cod> e pesquise.</>,
                <>Em <b>Ficha do CNPJ</b>, veja situação cadastral, capital e quadro societário.</>,
                <>Abra <b>Ações judiciais</b> e, depois, <b>Sinais de atenção</b>: cada indício traz a condição e o fundamento.</>,
                <>Clique no nome de um sócio para ver as outras empresas em que ele aparece.</>
              ]}
              obs="Ligações feitas só por nome (sócio em outra empresa, bens declarados) aparecem como vínculo possível, nunca como fato: há homônimos."
            />
          </div>
        </div>
      </section>

      {/* fontes */}
      <section id="fontes" className="scroll-mt-20 border-b border-slate-200">
        <div className="mx-auto grid max-w-6xl gap-8 px-6 py-14 md:grid-cols-[230px_1fr]">
          <div>
            <Rotulo>Fontes e limites</Rotulo>
            <p className="mt-4 text-[13px] text-slate-600">Todas públicas e de acesso livre. Cada uma traz uma peça; nenhuma, sozinha, responde à pergunta.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-t border-tinta text-left text-[14px]">
              <thead>
                <tr className="text-[11px] uppercase tracking-[.14em] text-slate-500">
                  <th className="py-2.5 pr-4 font-bold">Fonte</th><th className="py-2.5 pr-4 font-bold">O que traz</th><th className="py-2.5 font-bold">Limite que você deve saber</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ['DJEN (CNJ)', 'Publicações com partes, advogados, OAB e polo', 'Cada busca por nome traz um só lado do processo'],
                  ['DataJud (CNJ)', 'Classe, assuntos, órgão julgador e movimentos', 'Sem nomes e sem valor da causa; cobertura varia por tribunal; atraso de 2 a 4 semanas'],
                  ['Receita Federal (BrasilAPI)', 'Ficha do CNPJ: situação, data da baixa, capital, sócios', 'Só o quadro societário atual; CPF do sócio mascarado'],
                  ['Base do CNPJ (Base dos Dados)', 'Rede societária, grupo econômico e filiais', 'No acesso gratuito, os dados chegam com cerca de 6 meses de atraso'],
                  ['PGFN, CGU, MTE, IBAMA', 'Dívida ativa, sanções e antecedentes de integridade', 'Defasagem própria de cada órgão; disponibilidade depende da carga das bases']
                ].map((r) => (
                  <tr key={r[0]} className="border-t border-slate-200 align-top">
                    <td className="py-3 pr-4 font-bold">{r[0]}</td><td className="py-3 pr-4">{r[1]}</td><td className="py-3 text-slate-600">{r[2]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* o projeto */}
      <section id="projeto" className="scroll-mt-20 bg-tinta text-slate-300">
        <div className="mx-auto grid max-w-6xl gap-8 px-6 py-14 md:grid-cols-[230px_1fr]">
          <div><Rotulo claro>O projeto</Rotulo></div>
          <div className="grid gap-10 md:grid-cols-2">
            <div className="space-y-4">
              <p>
                O Lastro é o protótipo entregue como trabalho final da disciplina <b className="text-white">DEF5920</b>, do Programa
                de Pós-Graduação em Direito da Faculdade de Direito da Universidade de São Paulo, na modalidade de ferramenta de apoio
                decisório. Autor: <b className="text-white">Igor Moraes Rocha</b>.
              </p>
              <p>
                A pergunta do trabalho é se é possível construir uma aplicação útil para a execução usando apenas bases públicas. A hipótese
                é que sim, desde que as bases sejam cruzadas por chaves seguras, transformadas por regras escritas e acompanhadas da
                declaração de seus limites, com toda saída sujeita à revisão de um profissional.
              </p>
              <Seta claro href={REPO}>Código-fonte, testes e documentação</Seta>
            </div>
            <div className="space-y-4">
              <p>
                <b className="text-white">O que fica guardado.</b> Nada no servidor. Os resultados ficam só na sua tela e nos arquivos que
                você exportar. Cada consulta é anotada num registro de uso que fica neste navegador (data, tipo, alvo e duração, sem os
                dados retornados) e que pode ser baixado a qualquer momento.
              </p>
              <button
                onClick={() => { baixarRegistro(); setN(totalRegistros()) }}
                className="border border-slate-500 px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-white hover:text-tinta"
              >
                Baixar registro de consultas ({n})
              </button>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-800 bg-tinta text-[12px] text-slate-500">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-6 py-5">
          <Marca claro tamanho={20} />
          <span>© 2026 Igor Moraes Rocha. Todos os direitos reservados. Uso exclusivamente acadêmico.</span>
          <span className="md:ml-auto">Fontes: DJEN e DataJud (CNJ), Receita Federal, Base dos Dados, PGFN, CGU, MTE e IBAMA.</span>
        </div>
      </footer>
    </div>
  )
}

function Ferr(p: { n: string; titulo: string; pergunta: string; texto: string; entrada: string; saida: string; tempo: string; onAbrir: () => void; borda?: boolean }): React.ReactElement {
  return (
    <div className={`flex flex-col gap-4 py-7 ${p.borda ? 'border-t border-slate-200 md:border-l md:border-t-0 md:pl-8' : 'md:pr-8'}`}>
      <div className="flex items-baseline gap-3">
        <span className="text-[12px] font-black text-lacre-500">{p.n}</span>
        <h3 className="text-[22px] font-extrabold tracking-[-.01em]">{p.titulo}</h3>
      </div>
      <p className="text-[16px] font-semibold leading-snug text-brand-700">{p.pergunta}</p>
      <p className="text-slate-700">{p.texto}</p>
      <dl className="mt-1 border-t border-slate-200 text-[13px]">
        {[['Entrada', p.entrada], ['Saída', p.saida], ['Tempo', p.tempo]].map(([k, v]) => (
          <div key={k} className="grid grid-cols-[80px_1fr] border-b border-slate-200 py-2">
            <dt className="pt-px text-[11px] font-bold uppercase tracking-[.12em] text-slate-500">{k}</dt><dd>{v}</dd>
          </div>
        ))}
      </dl>
      <div className="pt-1"><Seta onClick={p.onAbrir}>Abrir {p.titulo}</Seta></div>
    </div>
  )
}

function Passos({ titulo, passos, obs }: { titulo: string; passos: React.ReactNode[]; obs: string }): React.ReactElement {
  return (
    <div>
      <h3 className="border-b border-tinta pb-2 text-[13px] font-black uppercase tracking-[.14em]">{titulo}</h3>
      <ol className="mt-1">
        {passos.map((t, i) => (
          <li key={i} className="grid grid-cols-[28px_1fr] border-b border-slate-300 py-2.5">
            <span className="font-black text-lacre-500">{i + 1}</span><span>{t}</span>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-[13px] text-slate-600">{obs}</p>
    </div>
  )
}

function Cod({ children }: { children: string }): React.ReactElement {
  const [ok, setOk] = useState(false)
  return (
    <button
      title="Clique para copiar"
      onClick={() => { void navigator.clipboard?.writeText(children); setOk(true); setTimeout(() => setOk(false), 1200) }}
      className="bg-white px-1.5 py-px font-mono text-[13px] font-semibold text-brand-900 ring-1 ring-slate-300 hover:ring-brand-500"
    >
      {children}{ok ? ' ✓ copiado' : ''}
    </button>
  )
}

// ---------------------------------------------------------------- área de trabalho
function Area({ aberto, onAbrir }: { aberto: Ferramenta; onAbrir: (f: Ferramenta | null) => void }): React.ReactElement {
  return (
    <div className="flex h-screen flex-col bg-slate-50 text-tinta">
      <header className="flex shrink-0 items-stretch border-b border-slate-200 bg-white">
        <button onClick={() => onAbrir(null)} className="flex items-center border-r border-slate-200 px-5 hover:bg-slate-50" title="Voltar à página inicial">
          <Marca tamanho={22} />
        </button>
        <nav className="flex">
          {(Object.keys(FERRAMENTAS) as Ferramenta[]).map((f) => (
            <button
              key={f}
              onClick={() => onAbrir(f)}
              className={`border-b-[3px] px-5 py-3 text-[13px] font-bold transition-colors ${aberto === f ? 'border-lacre-500 text-tinta' : 'border-transparent text-slate-500 hover:text-tinta'}`}
            >
              <span className="hidden sm:inline">{FERRAMENTAS[f].nome}</span>
              <span className="sm:hidden">{FERRAMENTAS[f].curto}</span>
            </button>
          ))}
        </nav>
        <div className="ml-auto hidden items-center gap-5 px-5 text-[11.5px] text-slate-500 md:flex">
          <span className="font-bold uppercase tracking-[.14em] text-lacre-600">Uso acadêmico · DEF5920</span>
          <button onClick={() => onAbrir(null)} className="font-semibold text-brand-700 hover:underline">← Início e instruções</button>
        </div>
      </header>
      <div className="min-h-0 flex-1">
        {aberto === 'jurimetria' && <Jurimetria />}
        {aberto === 'raiox' && <RaioXApp />}
      </div>
    </div>
  )
}

function Jurimetria(): React.ReactElement {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-6xl gap-8 px-6 py-8 lg:grid-cols-[440px_1fr]">
        <div className="self-start border border-slate-200 bg-white p-5">
          <CnjReportPanel />
        </div>
        <aside className="text-[14px] leading-[1.6]">
          <Rotulo>Como preencher e como ler</Rotulo>
          <dl className="mt-4 border-t border-tinta">
            {[
              ['Parte', 'Nome como aparece nas publicações. Para empresas, a razão social, com ou sem "Ltda".'],
              ['Advogado', 'Número da OAB com UF (mais preciso) ou nome. A identidade é a OAB, porque o DJEN grafa o mesmo nome de formas diferentes.'],
              ['Tema', 'Termo livre buscado no texto das publicações; útil para mapear uma tese.'],
              ['Quantidade', 'Comece com 20 ou 50 processos. O tempo estimado aparece antes de você iniciar.'],
              ['Cobertura', 'Parte dos processos do DJEN que o DataJud conhece. Percentuais só aparecem com amostra mínima: 8 julgados para taxas e 5 casos para tempos.'],
              ['Polo', 'Autor ou réu é inferido das publicações. Confira na capa do processo antes de usar em juízo.']
            ].map(([k, v]) => (
              <div key={k} className="grid grid-cols-[110px_1fr] border-b border-slate-200 py-2.5">
                <dt className="font-bold">{k}</dt><dd className="text-slate-700">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-[13px] text-slate-500">
            O relatório abre numa nova aba, com o botão “Salvar em PDF / imprimir”. A planilha com a lista de processos é baixada pelo link “Excel”.
          </p>
        </aside>
      </div>
    </div>
  )
}
