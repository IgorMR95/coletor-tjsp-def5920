import React from 'react'
import type { ResultadoReu } from '@shared/raiox'
import { COR, fmtCNPJ, fmtData, fmtBRL, anosDe } from '@shared/raiox'
import { LinhaDoTempo } from './LinhaDoTempo'

// Dossiê de um executado — para instruir a petição.
const Secao: React.FC<{ rotulo: string; children: React.ReactNode }> = ({ rotulo, children }) => (
  <div className="grid grid-cols-1 gap-4 border-b border-slate-200 py-7 md:grid-cols-[210px_1fr]">
    <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
      <span className="mb-2 block h-[3px] w-8 bg-brand-600" />
      {rotulo}
    </div>
    <div className="min-w-0">{children}</div>
  </div>
)

const Campo: React.FC<{ dt: string; children: React.ReactNode; cor?: string; small?: boolean }> = ({ dt, children, cor, small }) => (
  <div className="bg-white p-3">
    <dt className="mb-1 text-[10.5px] font-semibold uppercase tracking-[0.13em] text-slate-500">{dt}</dt>
    <dd className={`m-0 font-semibold tabular-nums ${small ? 'text-sm' : 'text-base'}`} style={cor ? { color: cor } : undefined}>
      {children}
    </dd>
  </div>
)

export const Dossie: React.FC<{ r: ResultadoReu | undefined }> = ({ r }) => {
  if (!r || r.erro || !r.api || !r.analise) {
    return (
      <div className="max-w-[60ch] py-12 text-slate-500">
        <strong className="mb-1.5 block text-[17px] text-slate-800">Selecione um executado.</strong>
        Rode a análise e clique numa linha da fila para abrir o dossiê com a linha do tempo, o quadro societário e os fundamentos.
      </div>
    )
  }
  const a = r.analise
  const api = r.api
  const ctx = r.entrada
  const ender = [api.descricao_tipo_de_logradouro, api.logradouro, api.numero].filter(Boolean).join(' ') || '—'

  return (
    <div>
      <Secao rotulo="Executado">
        <h2 className="mb-1.5 text-[27px] font-bold tracking-tight text-slate-900">{api.razao_social || '—'}</h2>
        <p className="mb-4 text-slate-500 tabular-nums">
          {fmtCNPJ(ctx.cnpj)}
          {ctx.processo ? ` · processo ${ctx.processo}` : ''}
        </p>
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-px bg-slate-200">
          <Campo dt="Situação" cor={a.ativa ? COR.viav : COR.crit}>{a.situacao}</Campo>
          <Campo dt="Desde">{fmtData(a.dataSituacao)}</Campo>
          <Campo dt="Capital social">{fmtBRL(a.capital)}</Campo>
          <Campo dt="Em atividade há">{anosDe(a.abertura) != null ? `${anosDe(a.abertura)} anos` : '—'}</Campo>
          <Campo dt="Sócios">{a.socios.length}</Campo>
          <Campo dt="Município" small>{(api.municipio || '—') + '/' + (api.uf || '—')}</Campo>
        </dl>
      </Secao>

      <Secao rotulo="Linha do tempo">
        <LinhaDoTempo r={r} />
        <p className="mt-2.5 text-[12.5px] text-slate-500">
          {a.baixaPosterior
            ? 'A faixa marca o intervalo entre o ajuizamento e a mudança de situação cadastral — é esse intervalo que sustenta a tese.'
            : 'Sem cruzamento crítico entre as datas disponíveis.'}
        </p>
      </Secao>

      {a.socios.length > 0 && (
        <Secao rotulo="Quadro societário">
          <ul className="divide-y divide-slate-200 border-y border-slate-200">
            {a.socios.map((s, i) => {
              const novo = !!ctx.ajuizamento && !!s.data_entrada_sociedade && s.data_entrada_sociedade > ctx.ajuizamento
              return (
                <li key={i} className="flex items-start gap-3 py-2.5">
                  <span className="mt-0.5 h-6 w-[6px] shrink-0" style={{ background: novo ? COR.aten : '#BFBFB8' }} />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-800">
                      {s.nome_socio || '—'}
                      {novo && (
                        <span className="ml-2 text-[10px] font-semibold uppercase tracking-wide" style={{ color: COR.aten }}>
                          entrou após o ajuizamento
                        </span>
                      )}
                    </div>
                    <div className="text-[12.5px] text-slate-500">
                      {(s.qualificacao_socio || '—') + ' · desde ' + fmtData(s.data_entrada_sociedade) + ' · CPF ' + (s.cnpj_cpf_do_socio || '—')}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
          <p className="mt-2.5 text-[12.5px] text-slate-500">
            CPF parcial como divulgado pela Receita (6 dígitos). <strong>Não confirma identidade</strong> — cada máscara é
            compartilhada por muitas pessoas. Cruzar sócio com outras empresas (rede societária) é uma fase seguinte.
          </p>
        </Secao>
      )}

      <Secao rotulo="Sinais e fundamentos">
        {a.sinais.map((s, i) => (
          <div key={i} className="mb-5 border-l-4 pl-4 last:mb-0" style={{ borderColor: COR[s.nivel] }}>
            <h4 className="mb-1 text-[15.5px] font-semibold text-slate-800">{s.titulo}</h4>
            <p className="m-0 max-w-[70ch] text-sm text-slate-600">
              {s.detalhe}
              <span className="mt-1.5 block text-[12.5px] text-slate-500">{s.fundamento}</span>
            </p>
          </div>
        ))}
      </Secao>

      <Secao rotulo="Endereço e contato">
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-px bg-slate-200">
          <Campo dt="Logradouro" small>{ender}</Campo>
          <Campo dt="Bairro / CEP" small>{(api.bairro || '—') + ' · ' + (api.cep || '—')}</Campo>
          <Campo dt="Telefone" small>{api.ddd_telefone_1 || '—'}</Campo>
          <Campo dt="E-mail" small>{api.email || '—'}</Campo>
        </dl>
        <p className="mt-2.5 text-[12.5px] text-slate-500">
          Endereço e telefone servem para conferir a tentativa de citação e, numa fase seguinte, para achar empresas
          que dividem o mesmo contato.
        </p>
      </Secao>
    </div>
  )
}

export default Dossie
