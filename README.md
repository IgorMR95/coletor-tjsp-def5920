# Coletor TJSP — protótipo acadêmico (DEF5920 · FD-USP)

Protótipo da entrega final da disciplina DEF5920 (modalidade D — aplicativo, protótipo ou ferramenta de apoio decisório).
Autor: Igor Moraes Rocha.

> **Uso exclusivamente acadêmico.** Este repositório está público apenas para a avaliação da disciplina. **É proibido vender, explorar comercialmente, reproduzir, modificar ou redistribuir** o código ou o programa, no todo ou em parte, sem autorização prévia e por escrito do autor. Todos os direitos reservados — veja [LICENSE](LICENSE).

**Pergunta orientadora:** é possível desenvolver uma aplicação útil para a prática jurídica do dia a dia, especialmente na execução, utilizando apenas bases de dados públicas?

## O que o aplicativo faz

Aplicativo desktop para Windows com dois módulos, abertos por um menu inicial:

| Módulo | O que faz | Fontes |
|---|---|---|
| **Jurimetria** | Coleta no portal público do TJSP (1º grau, sentenças, 2º grau, colégio recursal) com relatório em PDF e Excel; jurimetria nacional por parte, advogado (nome ou OAB) ou tema, separando a atuação como autor e como réu | e-SAJ (TJSP), DJEN e DataJud (CNJ) |
| **Raio-X Patrimonial** | Triagem de executados: recebe CNPJ, processo, data de ajuizamento e valor; aplica regras de sinal com fundamento jurídico (fila, dossiê, parecer); perfil com rede societária e antecedentes | Receita Federal (BrasilAPI e base aberta do CNPJ), PGFN, CGU, MTE, IBAMA, TSE, Querido Diário |

O núcleo opera por **regras determinísticas escritas por pessoas**. Há um componente **opcional** de IA generativa (síntese em texto, com a chave do próprio usuário), desligado por padrão, que nunca altera números, sinais ou vereditos.

## Governança implementada nesta versão

- **Registro de consultas:** toda consulta é anotada em `%APPDATA%\coletor-tjsp\registro-de-consultas.jsonl` (data, tipo, alvo, duração, resultado). Chaves de API e dados retornados não são gravados. Botão "Registro de consultas" no app.
- **Revisão humana antes do parecer:** o parecer do Raio-X só é liberado após a confirmação expressa de que a situação cadastral e os dados do processo foram conferidos na fonte oficial; a confirmação vai para o registro.
- **Sem roteiro de "captação"** na síntese por IA (vedação de captação de causas, Lei nº 8.906/1994, art. 34, IV).
- **Testes automatizados** das regras de sinal: `npm test` (cobre as 8 regras e os 4 vereditos).

## Regras de sinal do Raio-X

| Sinal | Condição | Peso |
|---|---|---|
| Baixa posterior ao ajuizamento | Empresa não ativa e situação alterada depois do ajuizamento (Súmula 435/STJ; CC, art. 50) | 100 |
| Empresa inativa | Não ativa, sem a relação temporal acima | 55 |
| Capital menor que a execução | Capital social inferior ao valor executado | 30 |
| Capital irrisório | Até R$ 1.000, sem valor executado informado | 18 |
| Sócio após o ajuizamento | Data de entrada posterior ao ajuizamento | 25 |
| Empresa constituída depois | Início de atividade posterior ao ajuizamento | 20 |
| Sem quadro societário / sem sinal | Informativos | 0 |

Veredito: baixa posterior → **Desconsideração**; peso ≥ 40 → **Atenção**; peso > 0 → **Cautela**; peso 0 → **Executar**. Código em `src/main/raiox/sinais.ts`.

## Instalar e usar

Baixe o instalador `Coletor-TJSP-DEF5920-Setup-1.0.2.exe` na página **Releases** do repositório e execute. O Windows pode avisar que o arquivo não é assinado: clique em "Mais informações" → "Executar assim mesmo". Não é preciso instalar Python, Node nem R: o Python usado nos relatórios já vem embutido.

### Roteiro rápido para avaliação (cerca de 5 minutos)

1. **Busca nacional (DJEN + DataJud):** na tela inicial, abra **Jurimetria**, escolha a aba **Coletar com API (DJEN + DataJud)**, tipo de pesquisa **Parte**, digite `Jundiaí Shopping Center Ltda`, mantenha 50 processos (a tela mostra o tempo estimado de cada opção) e gere o relatório. A coleta leva de 1 a 4 minutos, conforme a resposta do DataJud; a capa informa a cobertura obtida.
2. **Raio-X (triagem do devedor):** volte à tela inicial, abra **Raio-X Patrimonial** e consulte o CNPJ `47.960.950/0001-21`. O veredito esperado é **Executar** (empresa ativa). Cada sinal mostra a condição e o fundamento.
3. **Revisão humana e registro:** o parecer só pode ser impresso depois de marcada a caixa de revisão humana; o botão **Registro de consultas** abre o arquivo que registra cada consulta feita.

**Limitação conhecida:** as consultas de rede societária, grupo econômico, bens declarados e antecedentes (PGFN, CGU, MTE, IBAMA) usam um banco próprio no Google BigQuery, que exige credencial guardada apenas na máquina do autor. Em outras máquinas essas seções aparecem como indisponíveis; todo o restante funciona.

## Desenvolvimento

Requisitos: Node 20+.

```bash
npm install
npm test          # testes das regras de sinal
npm run dev       # roda em modo desenvolvimento
npm run dist      # gera o instalador em release/
```

O instalador oficial é montado pelo GitHub Actions (`.github/workflows/instalador.yml`) a cada tag `v*`, já com o Python dos relatórios embutido, e publicado em Releases. Para gerar localmente, coloque um CPython 3.12 com `pandas numpy openpyxl pillow` na pasta `python-runtime/` (fora do repositório).

## Nota sobre uso de IA

O código foi escrito com assistência do Claude Code (Anthropic), agente de programação; cada funcionalidade foi verificada por execução real contra as fontes, e as regras foram revisadas pelo autor.

## Licença

Todos os direitos reservados. Uso permitido apenas para avaliação, ensino e pesquisa acadêmica sem fins lucrativos; qualquer uso comercial, venda, reprodução ou redistribuição depende de autorização escrita do autor. Termos completos em [LICENSE](LICENSE).
