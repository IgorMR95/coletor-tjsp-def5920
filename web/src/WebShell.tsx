import React, { useEffect, useState } from 'react'
import CnjReportPanel from '@app/components/CnjReportPanel'
import { RaioXApp } from '@app/raiox/RaioXApp'
import { baixarRegistro } from './registro'

// Lastro — trabalho final da disciplina DEF5920 (FD-USP), versão web.
// Só duas páginas: a apresentação (Landing) e a dos aplicativos (Apps), com a troca entre os dois no topo.
// A rota fica no hash (#jurimetria, #raiox) para o "voltar" do navegador funcionar e para dar link direto.

type App = 'jurimetria' | 'raiox'
const REPO = 'https://github.com/IgorMR95/coletor-tjsp-def5920'

function lerHash(): App | null {
  const h = window.location.hash.replace('#', '')
  return h === 'jurimetria' || h === 'raiox' ? h : null
}

export default function WebShell(): React.ReactElement {
  const [app, setApp] = useState<App | null>(lerHash())
  useEffect(() => {
    const f = (): void => setApp(lerHash())
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  const ir = (a: App | null): void => {
    if (a) window.location.hash = a
    else history.pushState(null, '', window.location.pathname)
    setApp(a)
    window.scrollTo(0, 0)
  }
  return app ? <Apps app={app} onIr={ir} /> : <Landing onIr={ir} />
}

// ---------------------------------------------------------------- peças
function Logo({ tamanho = 34 }: { tamanho?: number }): React.ReactElement {
  return (
    <span className="inline-flex items-center gap-2">
      <img src="/lastro.svg" width={tamanho} height={tamanho} alt="" />
      <span className="font-extrabold tracking-tight text-tinta" style={{ fontSize: Math.round(tamanho * 0.62) }}>Lastro</span>
    </span>
  )
}

function SeloDisciplina({ escuro = false }: { escuro?: boolean }): React.ReactElement {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-bold ${escuro ? 'bg-white/15 text-white' : 'bg-brand-50 text-brand-700'}`}>
      🎓 Trabalho final · DEF5920 · FD-USP
    </span>
  )
}

// ---------------------------------------------------------------- landing
function Landing({ onIr }: { onIr: (a: App) => void }): React.ReactElement {
  return (
    <div className="min-h-screen bg-white text-tinta">
      <header className="mx-auto flex max-w-6xl items-center gap-4 px-6 py-5">
        <Logo />
        <span className="hidden sm:inline"><SeloDisciplina /></span>
        <button onClick={() => onIr('jurimetria')} className="ml-auto rounded-full bg-brand-600 px-5 py-2.5 text-[14px] font-bold text-white hover:bg-brand-700">
          Abrir os aplicativos
        </button>
      </header>

      {/* hero */}
      <section className="mx-auto max-w-6xl px-6 pb-16 pt-6">
        <div className="grid items-center gap-10 rounded-[32px] bg-menta px-8 py-12 md:grid-cols-[1.15fr_1fr] md:px-14 md:py-16">
          <div>
            <SeloDisciplina />
            <h1 className="mt-5 text-[36px] font-extrabold leading-[1.08] tracking-tight md:text-[52px]">
              A entrega final de DEF5920, em forma de aplicativo.
            </h1>
            <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-slate-600">
              Este site é o trabalho final da disciplina <b className="text-tinta">DEF5920</b>, da Pós-Graduação em Direito da
              Faculdade de Direito da USP, feito por <b className="text-tinta">Igor Moraes Rocha</b>. São dois aplicativos que
              testam a pergunta do trabalho: dá para ajudar quem cobra e executa usando <b className="text-tinta">só dados públicos</b>?
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button onClick={() => onIr('jurimetria')} className="rounded-full bg-brand-600 px-6 py-3.5 text-[15px] font-bold text-white hover:bg-brand-700">
                Abrir os aplicativos
              </button>
              <a href={REPO} target="_blank" rel="noreferrer" className="rounded-full border-2 border-tinta/10 bg-white px-6 py-3 text-[15px] font-bold text-tinta hover:border-tinta/25">
                Ver o código do trabalho
              </a>
            </div>
          </div>
          <Celular />
        </div>
      </section>

      {/* os dois aplicativos */}
      <section className="mx-auto max-w-6xl px-6 pb-16">
        <h2 className="text-[28px] font-extrabold tracking-tight md:text-[34px]">Os dois aplicativos da entrega</h2>
        <p className="mt-2 text-[16px] text-slate-600">Cada um responde a uma pergunta da prática da execução, com a fonte de cada dado.</p>
        <div className="mt-8 grid gap-5 md:grid-cols-2">
          <CartaoApp
            icone="⚖️"
            nome="Jurimetria"
            pergunta="Como essa parte ou esse advogado se sai na Justiça?"
            texto="Junta as publicações do Diário de Justiça (DJEN) com os dados dos processos no CNJ (DataJud) e mostra a atuação como autor e como réu, com desfechos e tempos. Gera relatório em PDF e planilha."
            onAbrir={() => onIr('jurimetria')}
          />
          <CartaoApp
            icone="🏢"
            nome="Raio-X"
            pergunta="Essa empresa ainda existe? Quem está por trás dela?"
            texto="A partir do CNPJ, mostra a situação na Receita, os sócios, as filiais, as ações judiciais e os sinais que podem justificar pedir a desconsideração da personalidade jurídica."
            onAbrir={() => onIr('raiox')}
          />
        </div>
      </section>

      {/* como avaliar */}
      <section className="mx-auto max-w-6xl px-6 pb-16">
        <div className="rounded-[32px] border border-slate-200 px-8 py-10 md:px-14">
          <h2 className="text-[24px] font-extrabold tracking-tight md:text-[28px]">Como avaliar em 5 minutos</h2>
          <div className="mt-6 grid gap-8 md:grid-cols-2">
            <Passos titulo="Jurimetria" itens={[
              <>Abra a aba <b>Jurimetria</b> e escolha <b>Parte</b>.</>,
              <>Digite <Cod>Jundiaí Shopping Center Ltda</Cod> e deixe 50 processos.</>,
              <>Clique em <b>Coletar e gerar relatório</b>. O relatório abre em nova aba.</>
            ]} />
            <Passos titulo="Raio-X" itens={[
              <>Abra a aba <b>Raio-X</b>.</>,
              <>Digite o CNPJ <Cod>47.960.950/0001-21</Cod> e clique em <b>Consultar</b>.</>,
              <>Veja a ficha, as ações judiciais e os <b>Sinais de atenção</b>.</>
            ]} />
          </div>
        </div>
      </section>

      {/* aviso */}
      <footer className="bg-brand-900 text-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-10 md:flex-row md:items-center">
          <div className="max-w-3xl">
            <SeloDisciplina escuro />
            <p className="mt-3 text-[15px] leading-relaxed text-brand-100">
              Aplicativo de uso <b className="text-white">exclusivamente acadêmico</b>, criado para avaliação na disciplina DEF5920 (FD-USP).
              É proibido vender, explorar comercialmente, reproduzir ou redistribuir. Os resultados não são parecer jurídico e precisam ser
              conferidos na fonte oficial. Nada do que você consulta fica guardado no servidor.
            </p>
          </div>
          <div className="flex flex-col gap-1 text-[13px] text-brand-200 md:ml-auto md:items-end">
            <button onClick={() => baixarRegistro()} className="font-semibold underline-offset-4 hover:text-white hover:underline">Baixar registro das minhas consultas</button>
            <span>© 2026 Igor Moraes Rocha</span>
          </div>
        </div>
      </footer>
    </div>
  )
}

// Ilustração do hero: um celular com o resultado de um Raio-X (dados de exemplo, desenhados).
function Celular(): React.ReactElement {
  return (
    <div className="mx-auto w-[260px] rotate-[3deg] rounded-[40px] bg-tinta p-3 shadow-2xl shadow-brand-900/20">
      <div className="overflow-hidden rounded-[30px] bg-white">
        <div className="bg-brand-600 px-5 pb-6 pt-7 text-white">
          <div className="text-[11px] font-bold opacity-80">Raio-X · exemplo</div>
          <div className="mt-1 text-[17px] font-extrabold leading-tight">Empresa Exemplo Ltda</div>
          <div className="mt-3 inline-block rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold">Baixada após o processo</div>
        </div>
        <div className="space-y-2.5 p-4">
          {[
            ['Situação na Receita', 'Baixada'],
            ['Baixa', '244 dias após a ação'],
            ['Sócios', '2'],
            ['Ações judiciais', '18']
          ].map(([k, v]) => (
            <div key={k} className="flex items-center justify-between rounded-2xl bg-menta px-3.5 py-2.5 text-[12px]">
              <span className="text-slate-500">{k}</span><b>{v}</b>
            </div>
          ))}
          <div className="rounded-2xl border-2 border-brand-200 px-3.5 py-2.5 text-[12px]">
            <b className="text-brand-700">Sinal:</b> encerramento depois do ajuizamento (Súmula 435/STJ)
          </div>
        </div>
      </div>
    </div>
  )
}

function CartaoApp(p: { icone: string; nome: string; pergunta: string; texto: string; onAbrir: () => void }): React.ReactElement {
  return (
    <div className="flex flex-col rounded-[28px] bg-menta p-8">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-[28px]">{p.icone}</div>
      <h3 className="mt-5 text-[24px] font-extrabold tracking-tight">{p.nome}</h3>
      <p className="mt-1 text-[16px] font-bold text-brand-700">{p.pergunta}</p>
      <p className="mt-3 flex-1 text-[15px] leading-relaxed text-slate-600">{p.texto}</p>
      <button onClick={p.onAbrir} className="mt-6 self-start rounded-full bg-tinta px-5 py-2.5 text-[14px] font-bold text-white hover:bg-brand-900">
        Abrir {p.nome}
      </button>
    </div>
  )
}

function Passos({ titulo, itens }: { titulo: string; itens: React.ReactNode[] }): React.ReactElement {
  return (
    <div>
      <div className="text-[13px] font-extrabold uppercase tracking-wider text-brand-700">{titulo}</div>
      <ol className="mt-3 space-y-3">
        {itens.map((t, i) => (
          <li key={i} className="flex gap-3 text-[15px] leading-relaxed">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[13px] font-bold text-white">{i + 1}</span>
            <span className="pt-0.5">{t}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function Cod({ children }: { children: string }): React.ReactElement {
  const [ok, setOk] = useState(false)
  return (
    <button
      title="Clique para copiar"
      onClick={() => { void navigator.clipboard?.writeText(children); setOk(true); setTimeout(() => setOk(false), 1200) }}
      className="rounded-lg bg-menta px-2 py-0.5 font-bold text-brand-700 ring-1 ring-brand-200 hover:ring-brand-500"
    >
      {ok ? 'copiado ✓' : children}
    </button>
  )
}

// ---------------------------------------------------------------- página dos aplicativos
function Apps({ app, onIr }: { app: App; onIr: (a: App | null) => void }): React.ReactElement {
  return (
    <div className="flex h-screen flex-col bg-slate-50 text-tinta">
      <header className="flex shrink-0 items-center gap-4 border-b border-slate-200 bg-white px-5 py-3">
        <button onClick={() => onIr(null)} title="Voltar à apresentação"><Logo tamanho={30} /></button>
        <div className="mx-auto flex rounded-full bg-slate-100 p-1">
          {([['jurimetria', '⚖️ Jurimetria'], ['raiox', '🏢 Raio-X']] as [App, string][]).map(([a, rotulo]) => (
            <button
              key={a}
              onClick={() => onIr(a)}
              className={`rounded-full px-5 py-2 text-[14px] font-bold transition ${app === a ? 'bg-brand-600 text-white' : 'text-slate-600 hover:text-tinta'}`}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <span className="hidden lg:inline"><SeloDisciplina /></span>
      </header>
      <div className="min-h-0 flex-1">
        {app === 'jurimetria' && (
          <div className="h-full overflow-y-auto">
            <div className="mx-auto max-w-xl px-5 py-8">
              <div className="rounded-[24px] border border-slate-200 bg-white p-6">
                <CnjReportPanel />
              </div>
              <p className="mt-4 px-2 text-[13px] leading-relaxed text-slate-500">
                O relatório abre numa nova aba (permita pop-ups, se o navegador pedir), com o botão “Salvar em PDF”. A planilha sai pelo link “Excel”.
                Trabalho final da disciplina DEF5920 · uso exclusivamente acadêmico.
              </p>
            </div>
          </div>
        )}
        {app === 'raiox' && <RaioXApp />}
      </div>
    </div>
  )
}
