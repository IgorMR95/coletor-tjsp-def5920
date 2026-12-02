// Testes automatizados das regras de sinal do Raio-X (projeto DEF5920, seção 6).
// Cobrem as 8 regras e os 4 vereditos com casos sintéticos, sem rede.
// Rodar: npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analisar } from '../src/main/raiox/sinais'
import type { ReceitaCNPJ } from '../src/shared/raiox'

const base = (x: Partial<ReceitaCNPJ> = {}): ReceitaCNPJ => ({
  razao_social: 'EMPRESA TESTE LTDA',
  descricao_situacao_cadastral: 'ATIVA',
  data_situacao_cadastral: '2010-05-01',
  data_inicio_atividade: '2010-05-01',
  capital_social: 500000,
  qsa: [{ nome_socio: 'FULANO', qualificacao_socio: 'Sócio-Administrador', data_entrada_sociedade: '2010-05-01' }],
  ...x
})
const titulos = (a: ReturnType<typeof analisar>): string[] => a.sinais.map((s) => s.titulo)

test('regra 1: baixa posterior ao ajuizamento → peso 100 e veredito Desconsideração', () => {
  const a = analisar(base({ descricao_situacao_cadastral: 'BAIXADA', data_situacao_cadastral: '2015-02-09' }), { ajuizamento: '2014-06-10', valor: 48000 })
  assert.equal(a.baixaPosterior, true)
  assert.equal(a.gapDias, 244)
  assert.equal(a.veredito, 'Desconsideração')
  assert.ok(a.peso >= 100)
  assert.match(a.sinais[0].fundamento, /Súmula 435/)
})

test('regra 2: empresa inativa com baixa ANTERIOR ao ajuizamento → peso 55, Atenção', () => {
  const a = analisar(base({ descricao_situacao_cadastral: 'BAIXADA', data_situacao_cadastral: '2012-01-01' }), { ajuizamento: '2014-06-10', valor: 1000 })
  assert.equal(a.baixaPosterior, false)
  assert.equal(a.peso, 55)
  assert.equal(a.veredito, 'Atenção')
})

test('regra 2: empresa inativa sem data de ajuizamento → sinal incompleto', () => {
  const a = analisar(base({ descricao_situacao_cadastral: 'INAPTA', data_situacao_cadastral: '2020-01-01' }), {})
  assert.equal(a.baixaPosterior, false)
  assert.ok(titulos(a).some((t) => /INAPTA/.test(t)))
  assert.match(a.sinais[0].fundamento, /incompleto/)
})

test('regra 3: capital menor que a execução → peso 30, Cautela', () => {
  const a = analisar(base({ capital_social: 10000 }), { ajuizamento: '2020-01-01', valor: 50000 })
  assert.equal(a.peso, 30)
  assert.equal(a.veredito, 'Cautela')
  assert.ok(titulos(a).includes('Capital social menor que a execução'))
})

test('regra 4: capital irrisório sem valor da execução → peso 18', () => {
  const a = analisar(base({ capital_social: 1000 }), { ajuizamento: '2020-01-01' })
  assert.equal(a.peso, 18)
  assert.ok(titulos(a).includes('Capital social irrisório'))
})

test('regra 5: sócio que entrou após o ajuizamento → peso 25', () => {
  const a = analisar(base({ qsa: [{ nome_socio: 'NOVO SÓCIO', qualificacao_socio: 'Sócio', data_entrada_sociedade: '2021-03-01' }] }), { ajuizamento: '2020-01-01' })
  assert.equal(a.peso, 25)
  assert.ok(titulos(a).some((t) => /após o ajuizamento/.test(t)))
})

test('regra 6: empresa constituída após o ajuizamento → peso 20', () => {
  const a = analisar(base({ data_inicio_atividade: '2021-01-01', data_situacao_cadastral: '2021-01-01', qsa: [{ nome_socio: 'X', data_entrada_sociedade: '2019-01-01' }] }), { ajuizamento: '2020-01-01' })
  assert.equal(a.peso, 20)
  assert.ok(titulos(a).includes('Empresa constituída após o ajuizamento'))
})

test('regra 7: sem quadro societário → sinal informativo, sem peso', () => {
  const a = analisar(base({ qsa: [] }), { ajuizamento: '2020-01-01' })
  assert.equal(a.peso, 0)
  assert.ok(a.sinais.some((s) => s.nivel === 'info'))
})

test('regra 8: empresa ativa sem sinais → peso 0 e veredito Executar', () => {
  const a = analisar(base(), { ajuizamento: '2020-01-01', valor: 1000 })
  assert.equal(a.peso, 0)
  assert.equal(a.veredito, 'Executar')
  assert.ok(a.sinais.some((s) => s.nivel === 'viav'))
})

test('limiar dos vereditos: peso ≥ 40 sem baixa posterior → Atenção', () => {
  // capital < execução (30) + sócio após ajuizamento (25) = 55
  const a = analisar(base({ capital_social: 10000, qsa: [{ nome_socio: 'N', data_entrada_sociedade: '2021-03-01' }] }), { ajuizamento: '2020-01-01', valor: 50000 })
  assert.equal(a.peso, 55)
  assert.equal(a.veredito, 'Atenção')
})

test('baixa no mesmo dia do ajuizamento NÃO é posterior', () => {
  const a = analisar(base({ descricao_situacao_cadastral: 'BAIXADA', data_situacao_cadastral: '2020-01-01' }), { ajuizamento: '2020-01-01' })
  assert.equal(a.baixaPosterior, false)
  assert.notEqual(a.veredito, 'Desconsideração')
})
