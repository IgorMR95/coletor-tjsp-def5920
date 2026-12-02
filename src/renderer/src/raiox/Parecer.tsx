import React, { useEffect, useState } from 'react'
import { Printer } from 'lucide-react'
import type { ResultadoReu } from '@shared/raiox'
import { COR, fmtCNPJ, fmtData, fmtBRL, anosDe } from '@shared/raiox'

// Parecer ao cliente — texto corrido, sem jargão de código de movimento. 4 variantes conforme o
// veredito. Sai em PDF por impressão (window.print) + CSS de impressão que esconde a interface.
// (Evita de propósito o caminho antigo html-to-image/jspdf, que gerava PDF gigante por screenshot.)

export const Parecer: React.FC<{ r: ResultadoReu | undefined }> = ({ r }) => {
  if (!r || r.erro || !r.api || !r.analise) {
    return (
      <div className="max-w-[60ch] py-12 text-slate-500">
        <strong className="mb-1.5 block text-[17px] text-slate-800">Selecione um executado.</strong>
        O parecer é a versão em linguagem simples, para o cliente ler e levar à assembleia. Use o botão de PDF para
        gerar a versão para arquivo.
      </div>
    )
  }
  return <ParecerRevisado r={r} />
}

const ParecerRevisado: React.FC<{ r: ResultadoReu }> = ({ r }) => {
  const [revisado, setRevisado] = useState(false)
  const [revisadoEm, setRevisadoEm] = useState<string | null>(null)
  useEffect(() => { setRevisado(false); setRevisadoEm(null) }, [r.entrada.cnpj])
  const a = r.analise!
  const api = r.api!
  const ctx = r.entrada
  const hoje = new Date().toISOString().slice(0, 10)

  let titulo: string, cor: string, corpo: React.ReactNode
  if (a.baixaPosterior) {
    titulo = 'Vale executar, com pedido de desconsideração'
    cor = COR.crit
    corpo = (
      <>
        <p>
          A empresa <strong>{api.razao_social}</strong> encerrou suas atividades perante a Receita Federal em{' '}
          <strong>{fmtData(a.dataSituacao)}</strong> — ou seja, <strong>{a.gapDias} dias depois</strong> de a ação ter
          sido proposta, em {fmtData(ctx.ajuizamento)}.
        </p>
        <p>
          Encerrar a empresa no curso de um processo, sem quitar as dívidas e sem o procedimento regular de liquidação, é
          o que a lei trata como dissolução irregular. Nessa situação, é possível pedir ao juiz que a cobrança alcance o
          patrimônio pessoal dos sócios.
        </p>
        <p>
          A recomendação é <strong>prosseguir com a execução acompanhada do pedido de desconsideração da personalidade
          jurídica</strong>, instruído com a certidão da situação cadastral.
        </p>
      </>
    )
  } else if (!a.ativa) {
    titulo = 'Executar com cautela'
    cor = COR.aten
    corpo = (
      <>
        <p>
          A empresa <strong>{api.razao_social}</strong> não está ativa na Receita Federal: consta como{' '}
          <strong>{a.situacao}</strong> desde {fmtData(a.dataSituacao)}.
        </p>
        <p>
          {ctx.ajuizamento
            ? 'Como essa mudança é anterior ao início da ação, ela não configura, por si só, dissolução no curso do processo.'
            : 'Não foi informada a data de ajuizamento, o que impede verificar se o encerramento ocorreu durante o processo — esse é o ponto que mudaria a estratégia.'}
        </p>
        <p>
          A recomendação é <strong>avaliar a relação entre o custo da execução e a chance concreta de recebimento</strong>{' '}
          antes de novos atos.
        </p>
      </>
    )
  } else if (a.peso > 0) {
    titulo = 'Executar, com ressalvas'
    cor = COR.aten
    const pontos = a.sinais.filter((s) => s.nivel === 'aten').map((s) => s.titulo.toLowerCase()).join('; ')
    corpo = (
      <>
        <p>
          A empresa <strong>{api.razao_social}</strong> está <strong>ativa</strong>, mas a análise encontrou pontos que
          merecem atenção: {pontos}.
        </p>
        <p>
          Nada disso impede a execução. São elementos a acompanhar, porque compõem o quadro caso mais à frente seja
          necessário pedir a responsabilização dos sócios.
        </p>
        <p>
          A recomendação é <strong>prosseguir com a execução e monitorar a situação cadastral</strong>.
        </p>
      </>
    )
  } else {
    titulo = 'Vale executar'
    cor = COR.viav
    const idade = anosDe(a.abertura)
    corpo = (
      <>
        <p>
          A empresa <strong>{api.razao_social}</strong> está <strong>ativa</strong> na Receita Federal desde{' '}
          {fmtData(a.dataSituacao)}
          {idade != null ? `, em funcionamento há ${idade} anos` : ''}, com capital social de {fmtBRL(a.capital)}.
        </p>
        <p>
          Não foram encontrados sinais de encerramento ou de esvaziamento patrimonial. É o cenário mais favorável: existe
          uma empresa em funcionamento contra a qual dirigir os atos de cobrança.
        </p>
        <p>
          A recomendação é <strong>prosseguir com a execução</strong> e com os pedidos de penhora cabíveis.
        </p>
      </>
    )
  }

  return (
    <>
      <style>{`@media print{
        body *{visibility:hidden!important}
        .raiox-print,.raiox-print *{visibility:visible!important}
        .raiox-print{position:absolute;left:0;top:0;width:100%;padding:0}
        .raiox-noprint{display:none!important}
      }`}</style>

      <div className="raiox-noprint mb-6">
        <label className="mb-3 flex max-w-[68ch] items-start gap-2 border border-amber-300 bg-amber-50 px-3 py-2.5 text-[13px] text-slate-700">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={revisado}
            onChange={async (e) => {
              setRevisado(e.target.checked)
              if (e.target.checked) {
                const quando = new Date().toLocaleString('pt-BR')
                setRevisadoEm(quando)
                await window.api.registrarRevisao({ cnpj: ctx.cnpj, processo: ctx.processo, veredito: a.veredito })
              } else setRevisadoEm(null)
            }}
          />
          <span>
            <strong>Revisão humana.</strong> Conferi a situação cadastral na fonte oficial (certidão da Receita) e os dados do
            processo, e revisei os sinais antes de emitir este parecer. A confirmação fica no registro de consultas.
          </span>
        </label>
        <button
          onClick={() => window.print()}
          disabled={!revisado}
          title={revisado ? '' : 'Confirme a revisão acima para liberar o parecer'}
          className="inline-flex items-center gap-2 bg-slate-900 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-white transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Printer size={15} /> Gerar PDF (imprimir)
        </button>
      </div>

      <div className="raiox-print max-w-[68ch] leading-relaxed text-slate-700 [&_p]:mb-3.5 [&_strong]:text-slate-900">
        <div className="mb-4 text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: cor }}>
          Conclusão
        </div>
        <h3 className="mb-4 text-[22px] font-bold tracking-tight text-slate-900">{titulo}</h3>
        {corpo}

        <div className="mt-6 border-t border-slate-200 pt-5">
          <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Como chegamos a isso</div>
          <p>
            Consultamos o cadastro público da Receita Federal em {fmtData(hoje)} e comparamos as datas com as do processo.
            São dados abertos, de consulta livre, sem uso de qualquer informação sigilosa.
          </p>
          <p className="tabular-nums">
            Empresa: {fmtCNPJ(ctx.cnpj)} · Situação: {a.situacao} desde {fmtData(a.dataSituacao)} · Capital:{' '}
            {fmtBRL(a.capital)} · Sócios registrados: {a.socios.length}
            {ctx.processo ? ` · Processo: ${ctx.processo}` : ''}
          </p>
        </div>

        <div className="mt-7 max-w-[72ch] border-l-4 border-slate-400 bg-slate-50 px-4 py-3.5 text-[13.5px] text-slate-600">
          <strong className="text-slate-900">Uso interno.</strong> Triagem automática sobre dados cadastrais públicos. Não
          substitui pesquisa patrimonial completa nem consulta aos sistemas de constrição. Confirme a situação cadastral
          com certidão oficial antes de instruir petição.
          {revisadoEm && <div className="mt-2 text-slate-900">Revisão humana confirmada em {revisadoEm}.</div>}
        </div>
      </div>
    </>
  )
}

export default Parecer
