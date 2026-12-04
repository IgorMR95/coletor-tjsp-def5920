import React, { useState } from 'react'
import { ArrowLeft, Scale, Building2, ClipboardCheck, Download } from 'lucide-react'
import CnjReportPanel from '@app/components/CnjReportPanel'
import { RaioXApp } from '@app/raiox/RaioXApp'
import { TriagemApp } from '@app/raiox/TriagemApp'
import { baixarRegistro, totalRegistros } from './registro'

type Ferramenta = 'jurimetria' | 'triagem' | 'raiox'

const TITULO: Record<Ferramenta, string> = {
  jurimetria: 'Jurimetria nacional (DJEN + DataJud)',
  triagem: 'Triagem de executados',
  raiox: 'Raio-X da empresa'
}

const AVISO =
  'Protótipo acadêmico da disciplina DEF5920 (FD-USP) · Igor Moraes Rocha · Uso exclusivamente acadêmico: é proibido vender, explorar comercialmente, reproduzir ou redistribuir sem autorização escrita do autor. Todos os direitos reservados.'

export default function WebShell(): React.ReactElement {
  const [aberto, setAberto] = useState<Ferramenta | null>(null)
  if (!aberto) return <Inicio onAbrir={setAberto} />
  return (
    <div className="flex h-screen flex-col bg-slate-50">
      <div className="flex shrink-0 items-center gap-2 bg-slate-900 px-3 py-1.5 text-xs text-slate-300">
        <button onClick={() => setAberto(null)} className="inline-flex items-center gap-1 rounded px-2 py-1 font-semibold text-slate-200 transition hover:bg-slate-700">
          <ArrowLeft size={14} /> Início
        </button>
        <span className="text-slate-600">·</span>
        <span className="font-semibold">{TITULO[aberto]}</span>
        <span className="ml-auto hidden text-[10.5px] text-slate-500 md:inline">Uso exclusivamente acadêmico · DEF5920</span>
      </div>
      <div className="min-h-0 flex-1">
        {aberto === 'jurimetria' && (
          <div className="h-full overflow-y-auto">
            <div className="mx-auto max-w-md p-5">
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <CnjReportPanel />
              </div>
              <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
                O relatório abre numa nova aba, com o botão “Salvar em PDF / imprimir”. A planilha com a lista de processos é baixada pelo link “Excel”.
                Se o navegador bloquear a nova aba, permita pop-ups para este site.
              </p>
            </div>
          </div>
        )}
        {aberto === 'triagem' && <TriagemApp />}
        {aberto === 'raiox' && <RaioXApp />}
      </div>
    </div>
  )
}

function Inicio({ onAbrir }: { onAbrir: (f: Ferramenta) => void }): React.ReactElement {
  const [n, setN] = useState(totalRegistros())
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-6 py-10">
      <div className="mb-8 max-w-2xl text-center">
        <div className="text-2xl font-black tracking-tight text-brand-900">Coletor TJSP</div>
        <div className="mt-1 text-sm text-slate-500">
          Jurimetria e triagem patrimonial com dados públicos · protótipo acadêmico (DEF5920, FD-USP)
        </div>
      </div>

      <div className="grid w-full max-w-4xl grid-cols-1 gap-5 md:grid-cols-3">
        <Card icon={<Scale size={28} />} titulo="Jurimetria nacional" onClick={() => onAbrir('jurimetria')}
          descricao="Relatório por parte, advogado ou tema, a partir das publicações do DJEN cruzadas com o DataJud (CNJ)." />
        <Card icon={<ClipboardCheck size={28} />} titulo="Triagem de executados" onClick={() => onAbrir('triagem')}
          descricao="CNPJ + data de ajuizamento → sinais, veredito, dossiê e parecer (com revisão humana obrigatória)." />
        <Card icon={<Building2 size={28} />} titulo="Raio-X da empresa" onClick={() => onAbrir('raiox')}
          descricao="Ficha da Receita, ações judiciais, rede societária, dívida ativa, sanções e integridade." />
      </div>

      <div className="mt-8 flex flex-col items-center gap-2 text-[11px] text-slate-500">
        <button onClick={() => { baixarRegistro(); setN(totalRegistros()) }}
          className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-1 text-slate-600 hover:bg-slate-100">
          <Download size={12} /> Baixar registro de consultas ({n})
        </button>
        <span className="max-w-xl text-center">O registro fica só neste navegador; nada é guardado em servidor.</span>
      </div>

      <footer className="mt-10 max-w-3xl border-t border-slate-200 pt-4 text-center text-[11px] leading-relaxed text-slate-500">
        {AVISO}{' '}
        <a className="underline" href="https://github.com/IgorMR95/coletor-tjsp-def5920" target="_blank" rel="noreferrer">Código e documentação</a>.
        <br />
        Fontes: DJEN e DataJud (CNJ), Receita Federal (BrasilAPI e base aberta do CNPJ), PGFN, CGU, MTE e IBAMA. Os resultados não constituem parecer jurídico e dependem de revisão humana.
      </footer>
    </div>
  )
}

function Card({ icon, titulo, descricao, onClick }: { icon: React.ReactNode; titulo: string; descricao: string; onClick: () => void }): React.ReactElement {
  return (
    <button onClick={onClick}
      className="group flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-6 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-brand-500 hover:shadow-md">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 text-brand-700 transition group-hover:bg-brand-600 group-hover:text-white">{icon}</div>
      <div className="text-lg font-bold text-slate-800">{titulo}</div>
      <div className="text-sm leading-snug text-slate-500">{descricao}</div>
    </button>
  )
}
