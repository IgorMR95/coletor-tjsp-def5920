import React, { useEffect, useState } from 'react'
import { X, ChevronLeft, ChevronRight, Scale, Building2, FileText, Share2, Users, ShieldAlert, Landmark, Gavel, Clock } from 'lucide-react'

// Guia de primeiro uso: abre sozinho na primeira visita à página dos aplicativos e pode ser
// reaberto pelo botão "Guia de uso". Cada passo diz a qual aplicativo pertence; ao avançar,
// a tela de fundo troca para esse aplicativo, para a pessoa ver de verdade o que o passo descreve.

export type AppGuia = 'jurimetria' | 'raiox'
const CHAVE = 'lastro:guia-visto'
export const guiaJaVisto = (): boolean => { try { return localStorage.getItem(CHAVE) === '1' } catch { return true } }
const marcarVisto = (): void => { try { localStorage.setItem(CHAVE, '1') } catch { /* navegador sem storage */ } }

type Passo = { app?: AppGuia; grupo: string; titulo: string; texto: React.ReactNode; visual: React.ReactNode }

const Pilula = ({ ativo, children }: { ativo?: boolean; children: React.ReactNode }): React.ReactElement => (
  <span className={`rounded-full px-3 py-1.5 text-[12px] font-bold ${ativo ? 'bg-brand-600 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200'}`}>{children}</span>
)
const Linha = ({ icone, titulo, texto }: { icone: React.ReactNode; titulo: string; texto: string }): React.ReactElement => (
  <div className="flex gap-3 rounded-2xl bg-white p-3 ring-1 ring-slate-200">
    <span className="mt-0.5 text-brand-600">{icone}</span>
    <span className="text-[12.5px] leading-snug"><b className="block text-tinta">{titulo}</b><span className="text-slate-500">{texto}</span></span>
  </div>
)

const PASSOS: Passo[] = [
  {
    grupo: 'Boas-vindas',
    titulo: 'Este é o trabalho final de DEF5920',
    texto: <>O Lastro reúne os <b>dois aplicativos</b> entregues na disciplina DEF5920 (FD-USP). Use o seletor no topo da tela para trocar entre <b>Jurimetria</b> e <b>Raio-X</b>. Este guia mostra, em poucos passos, o que cada um faz.</>,
    visual: <div className="flex justify-center gap-2 rounded-full bg-slate-100 p-1.5"><Pilula ativo><Scale size={13} className="mr-1 inline" />Jurimetria</Pilula><Pilula><Building2 size={13} className="mr-1 inline" />Raio-X</Pilula></div>
  },
  {
    app: 'jurimetria',
    grupo: 'Jurimetria',
    titulo: 'Escolha o que pesquisar',
    texto: <><b>Parte</b> busca uma pessoa ou empresa pelo nome; <b>Advogado</b> busca pela OAB com UF (mais preciso) ou pelo nome; <b>Tema</b> busca um termo livre no texto das publicações, útil para mapear uma tese.</>,
    visual: <div className="flex justify-center gap-2"><Pilula>Tema</Pilula><Pilula ativo>Parte</Pilula><Pilula>Advogado</Pilula></div>
  },
  {
    app: 'jurimetria',
    grupo: 'Jurimetria',
    titulo: 'Defina o tamanho e o recorte',
    texto: <>Escolha <b>20, 50, 100 ou 200 processos</b>: o tempo estimado aparece antes de começar. Também dá para limitar por <b>meio</b> (diário ou edital), por <b>estados e tribunais federais</b> e por <b>período</b> das publicações (vazio = últimos 12 meses).</>,
    visual: (
      <div className="space-y-2">
        <div className="flex gap-2"><Pilula>20</Pilula><Pilula ativo>50</Pilula><Pilula>100</Pilula><Pilula>200</Pilula></div>
        <div className="flex items-center gap-1.5 text-[12px] text-slate-500"><Clock size={13} /> Tempo estimado: 50 s a 2 min</div>
      </div>
    )
  },
  {
    app: 'jurimetria',
    grupo: 'Jurimetria',
    titulo: 'Leia o relatório e baixe a planilha',
    texto: <>O relatório abre em nova aba e pode ser salvo em PDF. Ele separa a atuação <b>como autor e como réu</b> e traz classes, assuntos, desfechos, tempos de tramitação e adversários frequentes. A capa informa a <b>cobertura do DataJud</b>. A planilha Excel lista processo a processo, para conferência.</>,
    visual: <div className="grid grid-cols-2 gap-2"><Linha icone={<FileText size={16} />} titulo="Relatório" texto="Autor × réu, desfechos, tempos" /><Linha icone={<FileText size={16} />} titulo="Planilha" texto="Um processo por linha" /></div>
  },
  {
    app: 'raiox',
    grupo: 'Raio-X',
    titulo: 'Pesquise por CNPJ ou por nome',
    texto: <>Com o <b>CNPJ</b> (14 dígitos), o Raio-X monta o perfil completo da empresa. Com o <b>nome</b>, traz só as ações judiciais, porque a base pública não converte nome em CNPJ. A ficha aparece na hora; as ações carregam ao fundo.</>,
    visual: <div className="rounded-2xl bg-white px-4 py-3 text-[13px] text-slate-400 ring-1 ring-slate-200">47.960.950/0001-21</div>
  },
  {
    app: 'raiox',
    grupo: 'Raio-X',
    titulo: 'Cinco abas, cinco perguntas',
    texto: <><b>Ficha do CNPJ</b>: situação, capital, sócios e empresas correlatas. <b>Ações judiciais</b>: autor × réu, resultado das sentenças, tipos de ação, tribunais e processos por ano. <b>Sanções e dívida</b>: Dívida Ativa da União e cadastros CEIS/CNEP. <b>Integridade</b>: Lista Suja do trabalho escravo, IBAMA e CGU. <b>Sinais de atenção</b>: os indícios reunidos.</>,
    visual: <div className="flex flex-wrap justify-center gap-1.5"><Pilula ativo>Ficha do CNPJ</Pilula><Pilula>Ações judiciais</Pilula><Pilula>Sanções e dívida</Pilula><Pilula>Integridade</Pilula><Pilula>Sinais de atenção</Pilula></div>
  },
  {
    app: 'raiox',
    grupo: 'Raio-X',
    titulo: 'Grafo de rede: as ligações em um desenho',
    texto: <>No perfil da empresa, o botão <b>Grafo de rede</b> abre um gráfico de ligações entre a empresa, seus sócios e as outras empresas desses sócios. Clicar num ponto expande as ligações dele; dá para seguir a rede quantos saltos quiser e abrir qualquer ponto como perfil.</>,
    visual: (
      <svg viewBox="0 0 260 110" className="mx-auto h-[110px] w-full">
        <g stroke="#9fe3bb" strokeWidth="2">
          <line x1="130" y1="55" x2="55" y2="25" /><line x1="130" y1="55" x2="55" y2="88" /><line x1="130" y1="55" x2="205" y2="30" />
          <line x1="205" y1="30" x2="240" y2="85" /><line x1="55" y1="88" x2="150" y2="100" />
        </g>
        <circle cx="130" cy="55" r="15" fill="#11a65e" />
        {[[55, 25], [55, 88], [205, 30]].map(([x, y]) => <circle key={x + '-' + y} cx={x} cy={y} r="10" fill="#0b4d2f" />)}
        {[[240, 85], [150, 100]].map(([x, y]) => <circle key={x + '-' + y} cx={x} cy={y} r="8" fill="#cdf1dc" stroke="#11a65e" strokeWidth="2" />)}
      </svg>
    )
  },
  {
    app: 'raiox',
    grupo: 'Raio-X',
    titulo: 'Siga a rede pelos nomes',
    texto: <>Clique em qualquer <b>sócio</b> para abrir a página dele: as empresas em que aparece e, sob demanda, os <b>bens declarados à Justiça Eleitoral</b> (TSE), se já foi candidato. Na ficha, há ainda as <b>empresas correlatas</b> (mesmos sócios) e as <b>empresas no mesmo endereço</b>. A trilha no alto mostra o caminho percorrido.</>,
    visual: <div className="grid grid-cols-2 gap-2"><Linha icone={<Users size={16} />} titulo="Página do sócio" texto="Empresas vinculadas" /><Linha icone={<Landmark size={16} />} titulo="Bens no TSE" texto="Só se foi candidato" /></div>
  },
  {
    app: 'raiox',
    grupo: 'Raio-X',
    titulo: 'Sinais de atenção, com a condição e a fonte',
    texto: <>A aba reúne os indícios encontrados, como empresa baixada, capital irrisório, sócio em muitas empresas, pedido de desconsideração já feito, execução frustrada e dívida ativa. Cada sinal diz <b>o que o disparou</b>. São indícios para orientar a análise, <b>não conclusões</b>: confira na fonte oficial.</>,
    visual: <div className="space-y-2"><Linha icone={<ShieldAlert size={16} />} titulo="Pedido de desconsideração de PJ (2)" texto="Já se buscou atingir o patrimônio dos sócios" /><Linha icone={<Gavel size={16} />} titulo="Execução frustrada (1)" texto="Credores não encontraram bens penhoráveis" /></div>
  },
  {
    grupo: 'Antes de começar',
    titulo: 'Três cuidados',
    texto: <>Ligações feitas só por <b>nome</b> (sócio em outra empresa, bens no TSE) são <b>vínculos possíveis</b>, porque há homônimos. A rede societária usa a base aberta do CNPJ, com cerca de <b>6 meses de atraso</b>. E nada do que você consulta fica no servidor: o registro de uso fica só neste navegador. Uso exclusivamente acadêmico.</>,
    visual: <div className="flex justify-center"><Share2 size={34} className="text-brand-600" /></div>
  }
]

export function Guia({ aberto, onFechar, onApp }: { aberto: boolean; onFechar: () => void; onApp: (a: AppGuia) => void }): React.ReactElement | null {
  const [i, setI] = useState(0)
  useEffect(() => { if (aberto) setI(0) }, [aberto])
  useEffect(() => {
    const a = PASSOS[i].app
    if (aberto && a) onApp(a)
  }, [i, aberto]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!aberto) return null
  const p = PASSOS[i]
  const fechar = (): void => { marcarVisto(); onFechar() }
  const ultimo = i === PASSOS.length - 1
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-tinta/40 p-4 sm:items-center" onClick={fechar}>
      <div className="w-full max-w-[460px] overflow-hidden rounded-[28px] bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="bg-menta px-6 pb-5 pt-5">
          <div className="flex items-center">
            <span className="rounded-full bg-white px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-brand-700">{p.grupo}</span>
            <span className="ml-3 text-[12px] font-semibold text-slate-500">{i + 1} de {PASSOS.length}</span>
            <button onClick={fechar} className="ml-auto rounded-full p-1.5 text-slate-500 hover:bg-white" aria-label="Fechar guia"><X size={18} /></button>
          </div>
          <div className="mt-5 min-h-[72px]">{p.visual}</div>
        </div>
        <div className="px-6 pb-6 pt-5">
          <h3 className="text-[20px] font-extrabold leading-tight tracking-tight text-tinta">{p.titulo}</h3>
          <p className="mt-2 min-h-[110px] text-[14.5px] leading-relaxed text-slate-600">{p.texto}</p>
          <div className="mt-4 flex items-center gap-1.5">
            {PASSOS.map((_, k) => (
              <button key={k} onClick={() => setI(k)} aria-label={`Passo ${k + 1}`}
                className={`h-2 rounded-full transition-all ${k === i ? 'w-6 bg-brand-600' : 'w-2 bg-slate-200 hover:bg-slate-300'}`} />
            ))}
            <div className="ml-auto flex gap-2">
              {i > 0 && (
                <button onClick={() => setI(i - 1)} className="flex items-center rounded-full px-3 py-2 text-[14px] font-bold text-slate-600 hover:bg-slate-100">
                  <ChevronLeft size={16} /> Voltar
                </button>
              )}
              <button onClick={() => (ultimo ? fechar() : setI(i + 1))} className="flex items-center rounded-full bg-brand-600 px-5 py-2 text-[14px] font-bold text-white hover:bg-brand-700">
                {ultimo ? 'Começar a usar' : <>Próximo <ChevronRight size={16} /></>}
              </button>
            </div>
          </div>
          {i === 0 && <button onClick={fechar} className="mt-3 text-[12.5px] font-semibold text-slate-400 hover:text-slate-600">Pular o guia</button>}
        </div>
      </div>
    </div>
  )
}
