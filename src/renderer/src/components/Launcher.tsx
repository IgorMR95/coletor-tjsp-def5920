import React from 'react'
import { Scale, Building2, ClipboardCheck } from 'lucide-react'

// Identificador de cada app-irmão. O 'coletor' é o App atual (intocado); 'raiox' é o novo.
export type AppId = 'coletor' | 'triagem' | 'raiox'

// Menu inicial: escolhe qual dos dois apps abrir. Não guarda estado — apenas dispara onAbrir.
export const Launcher: React.FC<{ onAbrir: (id: AppId) => void }> = ({ onAbrir }) => {
  return (
    <div className="h-screen flex flex-col items-center justify-center bg-slate-50 px-6">
      <div className="mb-10 text-center">
        <div className="text-2xl font-black tracking-tight text-brand-900">Coletor TJSP</div>
        <div className="mt-1 text-sm text-slate-500">Jurimetria e triagem patrimonial com dados públicos · escolha a ferramenta</div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 w-full max-w-4xl">
        <Card
          icon={<Scale size={30} />}
          titulo="Jurimetria"
          descricao="Raspagem do e-SAJ e jurimetria nacional pelas APIs do CNJ (DJEN + DataJud)."
          onClick={() => onAbrir('coletor')}
        />
        <Card
          icon={<ClipboardCheck size={30} />}
          titulo="Triagem de executados"
          descricao="CNPJ + data de ajuizamento: sinais, veredito, dossiê e parecer com revisão humana."
          onClick={() => onAbrir('triagem')}
        />
        <Card
          icon={<Building2 size={30} />}
          titulo="Raio-X Patrimonial"
          descricao="Triagem de executados pela Receita: aponta baixa posterior ao ajuizamento e fundamenta a desconsideração da personalidade jurídica."
          onClick={() => onAbrir('raiox')}
        />
      </div>

      <div className="mt-10 flex flex-col items-center gap-2 text-[11px] text-slate-400">
        <button onClick={() => window.api.abrirRegistro()} className="rounded border border-slate-300 px-3 py-1 text-slate-600 hover:bg-white">Abrir registro de consultas</button>
        <span>Dados públicos · CNJ, TJSP, Receita Federal e bases abertas · Protótipo acadêmico DEF5920 (FD-USP) · Igor Moraes Rocha</span>
      </div>
    </div>
  )
}

const Card: React.FC<{ icon: React.ReactNode; titulo: string; descricao: string; onClick: () => void }> = ({
  icon,
  titulo,
  descricao,
  onClick
}) => (
  <button
    onClick={onClick}
    className="group text-left rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:border-brand-500 hover:shadow-md flex flex-col gap-3"
  >
    <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-brand-50 text-brand-700 transition group-hover:bg-brand-600 group-hover:text-white">
      {icon}
    </div>
    <div className="text-lg font-bold text-slate-800">{titulo}</div>
    <div className="text-sm leading-snug text-slate-500">{descricao}</div>
  </button>
)

export default Launcher
