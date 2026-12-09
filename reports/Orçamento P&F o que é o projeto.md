# Orçamento P&F: o que é o projeto

*Situação em 09/12/2026. Os números vêm do banco de produção do Orçamento e do código do app no `main` (commit `a8006af`).*

## Resumo

O **Orçamento P&F** é o app interno onde a P&F Brasil monta o **orçamento anual**, compara as versões e submete o resultado à **aprovação da matriz na Áustria**. Ele substitui a troca de planilhas por um lugar só, que guarda:

- **despesas** por centro de custo × classe × mês;
- **receita** calculada por premissas (quantidade × preço × câmbio, menos deduções);
- o **DRE** que fecha em Resultado;
- a **comparação** entre rodadas;
- **justificativas** das variações;
- a **cadeia de aprovação**.

O app funciona em português e em inglês britânico. Mostra valores em reais ou em euros (só como visão) e exporta para Excel.

O exercício em construção é **2027**. Já houve 4 rodadas; a **Rodada 4 está aberta**, com:

| Item | Valor |
|---|---|
| Custos e despesas | R$ 39,1 mi |
| Faturamento bruto | R$ 46,4 mi |
| Receita líquida | R$ 46,4 mi |
| Resultado | **≈ R$ 7,3 mi** |

## 1. Para que serve

| Necessidade | Como o app atende |
|---|---|
| Juntar as planilhas de orçamento de cada área | Cada centro de custo entrega a sua planilha, que é carregada no app e validada. O total da planilha tem de bater com o total carregado. |
| Ver o orçamento em versões fechadas | Cada **rodada** é uma foto congelada. Só a rodada aberta aceita mudança. |
| Saber o que mudou entre versões | É possível comparar com qualquer rodada anterior, por centro de custo, classe e mês, com diferença em valor e em %. |
| Explicar as variações | Variações acima de um limite (padrão: R$ 50 mil **e** 10%) aparecem como "sem justificativa" até alguém comentar. |
| Projetar a receita | Premissas por segmento (válvulas, serviços de P&D, reembolsos, bonificações…) viram linhas do DRE e deduções. A conciliação "das premissas à receita líquida" fecha em zero. |
| Aprovar com a Áustria | Cadeia de aprovação por alçada: fechar e enviar, aprovar, devolver e reabrir, com motivo e registro. A matriz vê os valores em euro. |
| Trabalhar com quem não fala português | O app inteiro, os nomes dos cadastros e o Excel saem em inglês britânico, e os números seguem o formato europeu. |

## 2. Quem usa

| Papel | O que pode fazer |
|---|---|
| **Administrador** | Tudo: usuários, rodadas (abrir, fechar, reabrir, cancelar), câmbio e aprovação. |
| **Editor** | Altera premissas de receita e comentários **na rodada aberta**. É o papel do usuário técnico que carrega as planilhas. |
| **Leitura** | Só consulta. |
| **Aprovador** | Usuário com **alçada** (nível 1 a 9) na cadeia de aprovação. |

- Gestores de área **não têm acesso**: as planilhas deles chegam pelo controller.
- Hoje há **2 usuários cadastrados**: o Pedro (administrador) e o usuário técnico de carga (editor).
- Os aprovadores (Fernando, Guilherme, Christopher) ainda **não foram convidados**. O convite gera um link que o administrador repassa.

## 3. Conceitos do modelo

- **Exercício.** O ano orçado (hoje só **2027**).
- **Rodada.** Uma versão do orçamento do exercício.
  - Ciclo de status: `aberta → fechada → aprovada`, com `cancelada` como saída.
  - Uma rodada **fechada** pode ser **reaberta** pelo administrador, com motivo e só se não houver rodada posterior.
  - Uma rodada **aprovada** ou **cancelada** não muda mais; o banco recusa a alteração.
  - Cada rodada nova nasce da anterior. As planilhas que não foram substituídas são **mantidas** da rodada anterior.
- **Centro de custo × classe × mês.** É a grade da despesa.
  - Centros de custo: 189 no cadastro, espelhado do Alvo. **29** têm valor no orçamento.
  - Classes: **149** no total, divididas em 108 de *custo e despesa* (entram no DRE), 26 de *movimentação patrimonial* (impostos recolhidos e imobilizado/capex, que ficam **fora do DRE**) e 15 de *receita*.
- **Receita por premissas.** Fica numa **versão de receita** ligada à rodada. Só uma versão é a oficial; rascunhos podem ser editados e depois publicados.
  - **20 segmentos**: TAVI Brasil, Tric Brasil, Tric LATAM, Tric Áustria (intercompany), serviços de P&D para a Áustria, bonificações, reembolsos, receitas financeiras etc.
  - Para cada mês, cada segmento tem quantidade × preço na moeda do segmento (BRL ou EUR) × câmbio.
  - **Destinos** repartem cada segmento entre as **31 contas contábeis** do DRE. Exemplo: Tric Áustria = 60% × 1 + 40% × 1,25 = 110%, regra que veio da planilha.
  - **Deduções** são um percentual sobre contas-base (devoluções, ISS, PIS/COFINS sobre bonificações).
- **DRE.** Receita (faturamento bruto, deduções, reembolsos intercompany, outras receitas, receitas financeiras, variação cambial) → receita líquida → custos e despesas → **Resultado**. O DRE termina no Resultado; a movimentação patrimonial aparece só na aba de centros de custo e nos cards.
- **Euro.** É uma **visão**: o banco guarda reais e a tela converte pela taxa informada (€ 1 = R$ 6 na versão oficial de receita). A aprovação grava reais.

## 4. Telas

| Tela | O que mostra |
|---|---|
| **Entrar / Criar nova senha** | Login por e-mail e senha, e recuperação por link. |
| **Rodadas** (início) | Cards das rodadas do exercício, **da mais recente para a mais antiga**, com custos e despesas, impostos e imobilizado (fora do DRE) e faturamento da versão oficial. |
| **Rodada** | Grade mensal em duas abas, **Centros de custo** (CC → classe) e **DRE**. Na barra: troca de rodada, "comparar com", escala (unidades, mil, milhões), real ou euro e exportar para Excel. |
| **Rodada → painel de Aprovação** | Variações sem justificativa, botões da cadeia (fechar e enviar, aprovar, devolver, reabrir), registro de eventos e nota da rodada. |
| **Receita** | Três abas: **Linhas do DRE**; **Premissas**, editável na rodada aberta, com a **conciliação** que fecha em zero; **Destinos e deduções**. |
| **Usuários** (só administrador) | Cadastro, papel, alçada, ativação e convite. |
| **Busca (Ctrl+K)** | Vai direto a uma rodada, centro de custo, classe ou tela, e lista os atalhos. |

Elementos comuns a todas as telas:

- **Comentários** em qualquer célula (CC × classe): marcador na grade e histórico de rodadas anteriores como referência.
- Seletor **PT/EN** (bandeiras) no topo, no login e na troca de senha.
- **Aviso de aprovação pendente** para quem é a vez na cadeia.

## 5. Como os dados entram

1. **Planilhas de despesa por centro de custo.**
   - Arquivos Excel de cada área são carregados pelo **usuário técnico** (eu, a pedido do Pedro). Nenhuma planilha é digitada na tela.
   - Cada carga guarda o arquivo (hash e Storage), as linhas CC × classe × mês e o total de referência da própria planilha.
   - Também guarda a **memória de cálculo**: os documentos que embasam o valor (15,8 mil, como notas e pedidos) e o **headcount** por cargo e mês (7,6 mil registros).
   - Total de cargas até agora: R1 = 9, R2 = 38, R3 = 32, R4 = 35, cobrindo 29 centros de custo.
2. **Validação da carga** (`carga_validar`).
   - Classes da planilha passam pelo **de-para** (245 pares) e são cruzadas com as **classes do Alvo** (271).
   - Linhas sem memória e os totais por ano são conferidos antes de gravar.
3. **Receita.**
   - As premissas vieram da planilha **Orçamento_PF_2027_V4.xlsx** (versão "Planilha V4", oficial na Rodada 4).
   - A partir daí são editadas na tela, com **Salvar rascunho** e **Publicar**.
   - Há também 623 registros de **histórico de receita** por conta e segmento, usados como referência.
4. **Cadastros.** Centros de custo e classes seguem o Alvo. A tabela `traducao_nome` guarda os **nomes em inglês** dos 48 centros de custo usados no orçamento, das 149 classes, das 31 contas, dos 20 segmentos e das 3 unidades. Onde não há tradução, aparece o nome em português.

**O realizado (orçado × realizado) ainda não entra no app.** O Alvo e o Financial Hub são sistemas separados e não há integração automática.

## 6. Números atuais (exercício 2027)

| Rodada | Status | Custos e despesas | Impostos e imobilizado (fora do DRE) | Faturamento (versão oficial) |
|---|---|---:|---:|---:|
| 1 | Fechada | R$ 24.205.883 | R$ 1.065.300 | sem receita |
| 2 | Fechada | R$ 37.983.360 | R$ 1.834.095 | sem receita |
| 3 | Fechada | R$ 39.731.095 | R$ 1.834.095 | sem receita |
| 4 | **Aberta** | **R$ 39.089.116** | R$ 1.834.095 | **R$ 46.383.722** |

DRE da Rodada 4 (versão de receita oficial "Planilha V4"):

| Linha | Valor |
|---|---:|
| Faturamento bruto | 46.383.722 |
| Deduções da receita | −1.049.878 |
| Outras receitas e recuperações | 1.097.354 |
| **Receita líquida** | **46.431.197** |
| Custos e despesas | −39.089.116 |
| **Resultado** | **≈ 7.342.081** |

Nenhuma rodada foi aprovada pela matriz ainda: a tabela do orçamento aprovado e a de aprovações estão vazias. A Rodada 4 foi reaberta pelo Pedro para ajustar a receita e precisa ser fechada de novo para seguir para aprovação.

## 7. Como é construído

### Frontend

- **Repositório:** `financeiropfbrazil/or-amento`, conectado ao **Lovable**. O código é editado direto no GitHub, o `main` sincroniza com o Lovable e o app publicado só muda quando o Pedro clica em **Publish**. Endereço publicado: `budget-pef.lovable.app`.
- **Stack:** TanStack Start/Router, React 19, TanStack Query, shadcn/ui, Tailwind v4 e exceljs (Excel), com TypeScript estrito.
- **Testes:** 16 testes automatizados (vitest) cobrindo DRE, conciliação da receita, tradução de erros e rotas.
- **Idiomas:** português e inglês britânico em todas as telas. O idioma fica guardado na conta do usuário e os números seguem o formato europeu nos dois.
- **Histórico:** 20 commits entre 01/12 e 08/12/2026.

### Banco (Supabase, projeto `lqvuqlcbcguoaswnoedk`)

É um projeto **separado** do Financial Hub.

| Grupo | Tabelas |
|---|---|
| Rodadas e aprovação | `exercicio`, `rodada`, `rodada_evento`, `rodada_aprovacao`, `orcamento_aprovado` |
| Cargas de despesa | `carga`, `carga_linha`, `carga_linha_mes`, `carga_referencia_mes`, `carga_documento`, `carga_headcount` |
| Cadastros e de-para | `centro_custo`, `centro_custo_consolidado`, `classe`, `classe_alvo`, `classe_de_para`, `classe_alias`, `traducao_nome` |
| Receita | `receita_versao`, `receita_segmento`, `receita_premissa_mes`, `receita_destino`, `receita_deducao`, `receita_linha_dre`, `receita_historico_mes` |
| Pessoas e controle | `usuario`, `comentario`, `auditoria` |

- **Views de leitura:** `v_rodada_cc_classe_mes` (a grade de despesas), `v_rodada_cobertura` (qual planilha vale para cada CC), `v_receita_mes` e `v_receita_dre_mes` (receita por conta e mês) e `v_de_para`.
- **Escritas:** só por **24 funções (RPCs)** com verificação de papel no próprio banco. Exemplos: `rodada_abrir`, `rodada_fechar`, `rodada_aprovar`, `rodada_devolver`, `rodada_reabrir`, `receita_premissas_gravar`, `receita_versao_oficializar`, `comentario_criar`, `usuario_salvar` e `carga_importar`. A tela só esconde botões; quem decide é o banco.
- **Edge Function:** uma, `convidar-usuario`, que gera o link de convite e de acesso. Ela **não envia e-mail**; quem repassa o link é o administrador.
- **Sem rotinas agendadas:** não há `pg_cron` nem `pg_net` instalados, e nada roda sozinho.

### Controles que já existem

- **Trilha de auditoria imutável.** A tabela `auditoria` não aceita alteração nem exclusão. Cerca de 20 tabelas gravam nela por trigger: rodada, premissas, deduções, destinos, versões, comentários, cadastros e usuários. Hoje são 1.192 registros.
- **Guardas por trigger.** Barram edição fora da rodada aberta, exclusão de rodada, mudança de status inválida e qualquer alteração de rodada aprovada ou cancelada.
- **Imutáveis por trigger:** o registro de eventos da rodada, as aprovações e o snapshot do orçamento aprovado.
- **Acesso:** acesso anônimo revogado e RLS nas tabelas. As funções novas nascem com `revoke ... from anon`.

## 8. Relação com os outros sistemas

| Sistema | Papel hoje |
|---|---|
| **Alvo (Riosoft)**, o ERP | Origem dos cadastros de centros de custo e classes, e do realizado. Não há ligação automática com o Orçamento. |
| **Financial Hub** (`finances-pf`, outro Supabase) | Espelha o Alvo: lançamentos, notas, DocFin e intercompany. É produção e independente; os crons de sync estão desligados desde 06/10/2026 por decisão do Pedro. O Orçamento **não lê** o Hub. |
| **Balancete P&F** (conector) | Contabilidade mensal da Alfacont. Serviu de referência para validar a receita; não alimenta o Orçamento automaticamente. |
| **Lovable** | Hospeda e publica o frontend. Por ordem do Pedro, nada é pedido ao Lovable por prompt: o código muda pelo GitHub e o banco pelo Supabase. |

## 9. Pendências e decisões em aberto

| Ponto | Situação |
|---|---|
| Aprovadores na cadeia | Fernando, Guilherme e Christopher ainda não foram convidados; falta definir as alçadas e testar o convite. |
| Rodada 4 | Reaberta para editar a receita; precisa ser **fechada de novo** para ir à aprovação. |
| Tric Áustria a 110% (60% + 40% × 1,25) | Regra herdada da planilha; **confirmar** se está correta. O efeito no ano é de +R$ 2,6 mi de faturamento. |
| PIS/COFINS → CBS em 2027 | A versão oficial ainda deduz PIS e COFINS sobre bonificações. A CBS ficou "para depois" por decisão do Pedro, mas em 2027 a reforma troca esses tributos. |
| ISS na exportação de serviços | Confirmar com o tributário. |
| Glossário em inglês | Proposto e carregado, mas ainda **não revisado** pelo Pedro. Ajustes vão direto na tabela, sem mexer no código. |
| E-mail de convite do Supabase | O modelo do painel de autenticação continua só em português. |
| Orçado × realizado | Não existe ainda; depende de integração com o balancete ou com o Hub. |
| Automações | Nenhuma rotina agendada. As sugestões estão no relatório "Automações de backend para o orçamento", que traz só sugestões. |
| Teste com usuário sem admin | O Pedro é o único administrador. As telas e RPCs só ficam validadas de verdade com um teste feito por quem não tem a flag. |

## 10. Como o projeto é mantido

- **Código:** alterações saem no branch de trabalho e seguem para o `main` do `or-amento`; o Lovable sincroniza e o Pedro publica. Antes de cada envio rodam tipos, lint, testes e build. Para desfazer: `git revert` e push.
- **Banco:** mudanças aplicadas pelo conector do Supabase, sempre com `revoke` de `anon` nas funções novas e RLS nas tabelas novas. Não há pasta de migrations no repositório.
- **Cargas de planilha:** feitas pelo usuário técnico, cuja senha fica fora do chat e do repositório.
- **Rodadas:** só mudam de status por ordem do Pedro.
