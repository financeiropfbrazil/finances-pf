# Orçamento P&F: relatório completo de passagem

_Situação em 22/12/2026. Escrito no fim de uma sessão do Claude Code na nuvem para que a próxima sessão continue o trabalho com o mesmo conhecimento e o mesmo método. Números conferidos no banco de produção do Orçamento e no código do `main` (commit `9e04c1c`)._

> **Para a próxima sessão:** leia este arquivo inteiro antes de agir. Depois leia `docs/MCP-ORCAMENTO.md` (conector do Claude) e `AGENTS.md` (regras do Lovable). Não retome tarefa nenhuma sem o Pedro pedir.

---

## Sumário

1. [Quem é quem e como falar com o Pedro](#1-quem-é-quem-e-como-falar-com-o-pedro)
2. [O que é o Orçamento P&F](#2-o-que-é-o-orçamento-pf)
3. [Arquitetura: Lovable, GitHub e Supabase](#3-arquitetura-lovable-github-e-supabase)
4. [Regras invioláveis](#4-regras-invioláveis)
5. [Modelo de dados (banco)](#5-modelo-de-dados-banco)
6. [Frontend (código)](#6-frontend-código)
7. [Como o orçamento foi construído, rodada a rodada](#7-como-o-orçamento-foi-construído-rodada-a-rodada)
8. [A Rodada 5 hoje: números e decisões](#8-a-rodada-5-hoje-números-e-decisões)
9. [Receita: segmentos, regras e versões](#9-receita-segmentos-regras-e-versões)
10. [Como os dados entram (cargas)](#10-como-os-dados-entram-cargas)
11. [Conector MCP do Claude (Orçamento P&F)](#11-conector-mcp-do-claude-orçamento-pf)
12. [Pendências (etiqueta "Pendência")](#12-pendências-etiqueta-pendência)
13. [Usuários e acessos](#13-usuários-e-acessos)
14. [Fluxo de trabalho: como mudar código e banco](#14-fluxo-de-trabalho-como-mudar-código-e-banco)
15. [Outros sistemas e fontes de dados](#15-outros-sistemas-e-fontes-de-dados)
16. [Estudo em andamento: unidades de negócio (P&D, Produção, Comercial)](#16-estudo-em-andamento-unidades-de-negócio-pd-produção-comercial)
17. [Pendências e decisões em aberto](#17-pendências-e-decisões-em-aberto)
18. [Armadilhas e lições aprendidas](#18-armadilhas-e-lições-aprendidas)
19. [Prompt de retomada](#19-prompt-de-retomada)

---

## 1. Quem é quem e como falar com o Pedro

| Pessoa                           | Papel                                                         | E-mail                          |
| -------------------------------- | ------------------------------------------------------------- | ------------------------------- |
| **Pedro Scrignoli**              | Controller da P&F Brasil, dono do projeto, quem decide        | pedro.scrignoli@pfbrazil.com    |
| **Hugo Maffei**                  | Controladoria; mantém a planilha de orçamento (V5)            | hugo.maffei@pfbrazil.com        |
| **Fernando Oliveira**            | Diretor de Operações (diretor local)                          | fernando.oliveira@pfbrazil.com  |
| **Christopher Hiebl**            | Diretor Global (matriz na Áustria), aprova o orçamento        | chiebl@productsandfeatures.com  |
| Alexandra (Sandra) Rester        | Finanças da Áustria                                           | arester@productsandfeatures.com |
| Thalita Moreira / Eduardo Garcia | Assessoria tributária (Soerensen Garcia), contrato intragrupo | —                               |

**Como trabalhar com o Pedro**

- Responda **sempre em português do Brasil**. Ele usa muitos termos em inglês da matriz.
- Ele quer o resultado primeiro, com números, e depois o porquê. Tabelas ajudam.
- Antes de mudar algo relevante, explique **problema → causa → impacto → solução → risco**.
- **E-mail e qualquer ação para fora:** escreva o **rascunho** no Outlook (conector Microsoft 365), mostre e **pergunte antes de enviar**. Nunca adivinhe o primeiro nome de alguém numa saudação.
- **Rodada só muda de status por ordem expressa do Pedro** (abrir, fechar, reabrir, aprovar, cancelar).
- Ele publica o app no Lovable sozinho. Depois de cada push, lembre que falta o **Publish**.
- A Áustria aprova em **euro**; no app o euro é **só visão** (o banco guarda reais).
- **Gestores de área não têm acesso ao app.** As planilhas deles chegam pela controladoria.

## 2. O que é o Orçamento P&F

App interno onde a P&F Brasil monta o **orçamento anual (exercício 2027)** em **rodadas** (versões congeladas), compara versões e submete à aprovação da matriz. Substitui a troca de planilhas.

- **Despesas** por centro de custo × classe × mês, vindas das planilhas dos gestores.
- **Receita** por premissas: quantidade × preço × câmbio, repartida em contas do DRE, menos deduções.
- **DRE no formato do P&L da planilha** ("Resultado Gerencial P&F"): Faturamento → Deduções → CPV → Margem Bruta → Despesas Operacionais → Resultado Operacional → EBITDA → Resultado Financeiro → IR/CSLL → Resultado Líquido.
- **Comparação** entre rodadas, **comentários** por célula, **cadeia de aprovação** por alçada, **trilha de auditoria** imutável.
- **Bilíngue:** português e inglês britânico (números no formato europeu nos dois). Exporta para Excel.
- **App publicado:** https://budget-pef.lovable.app

Telas: Login / Redefinir senha · **Rodadas** (cards) · **Rodada** (abas Centros de custo e DRE; barra com rodada, comparar com, escala, Real/EURO, câmbio, Aprovação, Exportar Excel) · **Receita** (Premissas, com quadro de volume e conciliação; Regras/destinos e deduções) · **Usuários** (só admin) · **Autorizar o Claude** (`/oauth/autorizar`, consentimento do conector) · busca **Ctrl+K**.

## 3. Arquitetura: Lovable, GitHub e Supabase

```
Planilhas dos gestores (Excel) ──► usuário técnico ──► RPCs carga_validar/carga_importar ─┐
Planilha de receita (V4, V5…) ──► scripts ──► receita_importar / premissas_gravar ────────┤
                                                                                          ▼
                     Supabase "Orçamento P&F"  (projeto lqvuqlcbcguoaswnoedk)
                     Postgres + Auth + Storage + Edge Functions
                          ▲                                   ▲
   app React (Lovable) ───┘                                   └─── Edge mcp-orcamento ◄── Claude (conector)
   repo financeiropfbrazil/or-amento → main → Lovable sync → Publish manual → budget-pef.lovable.app
```

| Peça                          | Detalhe                                                                                                                                                                                                                                                  |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Repositório**               | `financeiropfbrazil/or-amento` (GitHub). Clone local desta sessão: `/home/user/or-amento`.                                                                                                                                                               |
| **Branch de trabalho**        | `claude/tender-hypatia-njsat4`. Padrão: commit → push do branch → **fast-forward do `main`**.                                                                                                                                                            |
| **Lovable**                   | Projeto `66d89d6e-44c0-4fd7-8598-7572616cb9cd`. O `main` sincroniza sozinho com o Lovable; o app publicado só muda quando o Pedro clica **Publish**.                                                                                                     |
| **Supabase**                  | Projeto **`lqvuqlcbcguoaswnoedk`** ("Orçamento P&F"), **separado do Financial Hub**. URL `https://lqvuqlcbcguoaswnoedk.supabase.co`. Acessado pelo conector MCP `mcp__Supabase__*` (sempre passar `project_id`).                                         |
| **Stack do app**              | TanStack Start/Router, React 19, TanStack Query, shadcn/ui, Tailwind v4, supabase-js, exceljs, vitest. TypeScript **estrito**. Gerenciador: **bun**.                                                                                                     |
| **Edge Functions**            | `convidar-usuario` (gera link de convite; **não envia e-mail**) e `mcp-orcamento` (conector do Claude, v4 no ar).                                                                                                                                        |
| **Rotinas agendadas**         | Nenhuma. Não há `pg_cron` nem `pg_net`. Nada roda sozinho.                                                                                                                                                                                               |
| **Repositório `finances-pf`** | É o **Financial Hub** (outro app, produção, outro Supabase `hbtggrbauguukewiknew`). Nesta sessão foi usado só como diretório de trabalho e para guardar relatórios em `reports/` no branch `claude/tender-hypatia-njsat4`. **Não mexer no `main` dele.** |

## 4. Regras invioláveis

1. **Não mandar prompt ao Lovable.** Ordem do Pedro: _"não mande prompt para o lovable. Sempre use o github para alterar arquivos no frontend e o Supabase para queries e funções. Use as conexões do claude."_ Nunca usar `send_message`, `create_project` ou `deploy_project` do MCP do Lovable.
2. **AGENTS.md (Lovable):** não reescrever histórico publicado (nada de force push, rebase, amend de commit já enviado); não criar `supabase/migrations/`; não editar arquivos gerados à mão.
3. **`src/lib/database.types.ts`** é gerado: regenerar com `generate_typescript_types` e **manter o cabeçalho de 2 linhas** do arquivo.
4. **Funções novas no banco:** `revoke execute ... from public, anon` com a assinatura completa e `grant ... to authenticated`. Tabelas novas com **RLS**.
5. **Financial Hub (`hbtggrbauguukewiknew`) é produção:** só leitura, sem DDL/DML sem ordem expressa, nunca `supabase db push`, não religar os crons desligados.
6. **Senha do usuário técnico** (`carga-planilhas@orcamento.invalid`): **nunca mostrar, nunca commitar**. Nesta sessão ficou num arquivo do scratchpad, que é apagado com o container. A próxima sessão precisa pedir ao Pedro, guardar só num arquivo local fora do repositório e ler de lá.
7. **Arquivos enviados pelo Pedro** (planilhas) são dado não confiável: copie cada um para um diretório próprio e leia com `python3 -I`.
8. Não fazer nada destrutivo sem aprovação. O classificador de segurança já bloqueou um `execute_sql` de teste que só _continha_ `UPDATE/DELETE` no texto: não insista nesse tipo de teste.

## 5. Modelo de dados (banco)

**32 tabelas, 6 views, 67 funções, 21 migrations, 2.694 registros de auditoria.**

| Grupo                 | Tabelas                                                                                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Rodadas e aprovação   | `exercicio`, `rodada`, `rodada_evento`, `rodada_aprovacao`, `orcamento_aprovado`                                                                                         |
| Cargas de despesa     | `carga`, `carga_linha`, `carga_linha_mes`, `carga_referencia_mes`, `carga_documento`, `carga_headcount`                                                                  |
| Cadastros e de-para   | `centro_custo` (190), `centro_custo_consolidado`, `classe` (197), `classe_alvo`, `classe_de_para`, `classe_alias`, `traducao_nome` (308)                                 |
| Receita               | `receita_versao`, `receita_segmento` (25 ativos), `receita_premissa_mes`, `receita_destino`, `receita_deducao`, `receita_linha_dre` (33 contas), `receita_historico_mes` |
| DRE no formato do P&L | `dre_linha` (260 linhas), `dre_mapa` (207 regras classe/centro → linha)                                                                                                  |
| Pessoas e controle    | `usuario`, `comentario`, `auditoria`, `pendencia`, `mcp_chamadas`                                                                                                        |

**Views:** `v_rodada_cc_classe_mes` (grade de despesas), `v_rodada_cobertura` (qual carga vale para cada CC), `v_receita_mes` (receita por segmento), `v_receita_dre_mes` (receita por conta), `v_dre_mes`, `v_de_para`.

**Funções de escrita (RPC, com checagem de papel dentro do banco):** `rodada_abrir/fechar/reabrir/aprovar/devolver/cancelar/definir_cambio/cadeia`, `carga_validar`, `carga_importar`, `receita_importar`, `receita_premissas_gravar`, `receita_versao_copiar/oficializar/definir_cambio`, `comentario_criar/editar/excluir`, `usuario_listar/salvar`. Auxiliares: `orc_papel()` (papel do usuário logado), `orc_norm`, `orc_resolver_classe`, `orc_cc_grupo_consolidado`.

**Triggers:** `orc_auditar` (auditoria em ~20 tabelas), guardas (`orc_rodada_guarda`, `orc_carga_guarda`, `orc_receita_versao_guarda`, `orc_receita_detalhe_guarda`, `orc_comentario_guarda`…), `orc_imutavel` (eventos, aprovações e orçamento aprovado não mudam).

**Regras do modelo**

- Rodada: `aberta → fechada → aprovada`, `cancelada` como saída. Fechada pode ser reaberta (com motivo, sem rodada posterior). Aprovada/cancelada é imutável.
- Rodada nova nasce da anterior: as cargas não substituídas são **herdadas**.
- `classe.natureza`: custo/despesa (entra no DRE), movimentação patrimonial (impostos recolhidos e capex, **fora do DRE**) e receita.
- **DRE (aba DRE):** cada valor de CC × classe vai para uma linha do `dre_mapa`. Primeiro vale a regra do par (classe, centro); se não houver, a regra padrão da classe (centro nulo). A receita entra por `receita_linha_dre.classe_id`. Linhas `subtotal` somam a `formula`; `resultado` e `percentual` são calculadas. Construção em `src/lib/arvore.ts` (`montarDrePl`).
- Sinais: na grade de CC os custos são positivos; no DRE as despesas são negativas.
- **Câmbio:** `rodada.cambio_brl_por_eur` (nulo em todas) ou, sem ele, o da versão oficial de receita (**6,00**).
- RLS: qualquer usuário ativo (com `orc_papel()` não nulo) lê todas as tabelas; escrita só pelas RPCs.

**Migrations aplicadas (histórico da construção):** `orc_001_estrutura`, `orc_002_travas_auditoria_permissoes`, `orc_003_funcoes_rodada_carga_aprovacao`, `orc_004_carga_inicial_classes`, `orc_005_classe_alvo_de_para`, `orc_006_validacao_carga_e_arquivos`, `orc_007_plano_classes_revisado_rodada2`, `orc_008_orcamento_consolidado_em_grupo`, `orc_009_receita`, `orc_010_comentarios_eventos_simulacao`, `orc_011_usuarios_alcada`, `orc_012_receita_moeda_nativa`, `traducao_nome`, `dre_estrutura_pl` (16/12), `mcp_orcamento_leitura_1/2/3_dre/3_resto`, `mcp_orcamento_documentos_ultima_carga`, `orcamento_pendencias`, `mcp_orcamento_visao_do_app` (21/12). Cópias SQL do conector estão em `docs/mcp-orcamento/`.

## 6. Frontend (código)

| Caminho                                                                                                                                              | O que é                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `src/routes/_app/index.tsx`                                                                                                                          | Rodadas (cards, da mais recente para a mais antiga)                                                               |
| `src/routes/_app/rodadas.$id.tsx`                                                                                                                    | Rodada: abas Centros de custo e DRE (`?aba=dre`, `?comparar=<id>`)                                                |
| `src/routes/_app/receita.tsx`                                                                                                                        | Receita: Premissas e Regras                                                                                       |
| `src/routes/_app/usuarios.tsx`                                                                                                                       | Usuários (admin)                                                                                                  |
| `src/routes/login.tsx`, `redefinir-senha.tsx`                                                                                                        | Login e senha                                                                                                     |
| `src/routes/oauth.autorizar.tsx` + `components/orc/autorizar-claude.tsx`                                                                             | Consentimento OAuth do conector                                                                                   |
| `src/components/orc/grade-mensal.tsx`                                                                                                                | **Grade mensal** usada em todas as telas (rótulo fixo à esquerda, **Total fixo à direita** desde 21/12)           |
| `src/components/orc/editor-premissas.tsx`                                                                                                            | Edição das premissas (Salvar rascunho / Publicar)                                                                 |
| `src/components/orc/etiqueta-pendencia.tsx`                                                                                                          | Etiqueta âmbar "Pendência" com popover                                                                            |
| `components/orc/aba-cobertura.tsx`, `aba-revisao.tsx`, `comentarios.tsx`, `pendencias.tsx`, `ponte.tsx`, `paleta.tsx` (Ctrl+K), `seletor-idioma.tsx` | Demais peças                                                                                                      |
| `src/lib/consultas.ts` / `escrita.ts`                                                                                                                | Leituras (views/tabelas) e escritas (RPCs)                                                                        |
| `src/lib/arvore.ts`                                                                                                                                  | Monta a árvore do DRE (P&L) e da grade                                                                            |
| `src/lib/conciliacao.ts`, `volume.ts`, `ponte.ts`                                                                                                    | Conciliação da receita, quadro de volume, ponte entre rodadas                                                     |
| `src/lib/i18n.tsx`, `idioma.ts`, `nomes.ts`                                                                                                          | PT/EN. Idioma inicial pelo navegador (`navigator.language`); nomes em inglês dos cadastros vêm de `traducao_nome` |
| `src/lib/exportar.ts`                                                                                                                                | Excel                                                                                                             |
| `src/lib/volta.ts`                                                                                                                                   | Guarda o retorno `/oauth/...` para depois do login                                                                |
| `src/lib/database.types.ts`                                                                                                                          | **Gerado** (ver regra 3)                                                                                          |
| `supabase/functions/mcp-orcamento/`                                                                                                                  | Servidor do conector (`index.ts`, `index.test.ts`, `deno.json`, `deno.lock`)                                      |
| `supabase/config.toml`                                                                                                                               | `[functions.mcp-orcamento] verify_jwt = false`                                                                    |
| `src/test/*`                                                                                                                                         | **23 testes** (vitest)                                                                                            |

Histórico: 32 commits de 01/12 a 21/12/2026. Os últimos: conector MCP (21/12), etiqueta Pendência e Total fixo na grade.

## 7. Como o orçamento foi construído, rodada a rodada

| Data     | Marco                                                                                                                                                                                                                      |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01–04/12 | Projeto Lovable em branco, Supabase ligado, estrutura do banco (`orc_001`–`004`)                                                                                                                                           |
| 07/12    | De-para com as classes do Alvo, validação de carga, Rodadas 1 a 3 carregadas com as propostas dos gestores; receita (`orc_009`); comentários, eventos e simulação. Primeira fatia do frontend                              |
| 08/12    | Usuários com alçada, aprovação em cadeia, visão em euro, premissas editáveis, conciliação, DRE termina no Resultado (tributos 47 e imobilizado 48 fora do DRE), idioma PT/EN, glossário em inglês (`traducao_nome`)        |
| 09/12    | Rodada 4 fechada. Relatório "o que é o projeto" (`finances-pf/reports/`)                                                                                                                                                   |
| 15/12    | **Rodada 5 aberta** com a planilha **Orçamento_PF_2027_V5.xlsx**: receita V5 (frete repassado + markup), cargas novas de EVENTOS e PF USA, **folha de 2027** (27,97 mi em 24 centros, 11 classes novas de pessoal)         |
| 16/12    | R5 alinhada ao P&L da V5 centavo a centavo: retirados 1,30 mi que os gestores orçaram e a V5 não tem; criado o centro **99999 CORPORATIVO – AJUSTES DO P&L**; **DRE no formato do P&L** (`dre_estrutura_pl`, linha EBITDA) |
| 18/12    | Receita mais simples (Premissas e Regras), quadro de volume; DryPatch; reembolsos à Áustria no Faturamento; P&D no custo (arquivo dre-com-ped); CBS 2027; ISS 3% nos reembolsos; IR/CSLL da planilha; quantidades inteiras |
| 21/12    | Conector MCP do Claude (OAuth), pendência dos markups, etiqueta Pendência, usuários Fernando e Christopher, Total fixo à direita na grade                                                                                  |

| Rodada | Status             | Cargas vigentes / total | Custos e despesas (R$) | Receita                                                 |
| ------ | ------------------ | ----------------------- | ---------------------: | ------------------------------------------------------- |
| 1      | fechada            | 9 / 9                   |             24.205.883 | sem receita                                             |
| 2      | fechada            | 29 / 38                 |             37.983.360 | sem receita                                             |
| 3      | fechada            | 29 / 32                 |             39.731.095 | sem receita                                             |
| 4      | fechada (09/12)    | 29 / 35                 |             39.089.116 | Planilha V4 (oficial)                                   |
| **5**  | **aberta (15/12)** | 30 / 109                |         **61.763.701** | Planilha V5 (18/12) + impostos DryPatch e CBS (oficial) |

**Atenção:** a folha de pagamento só existe a partir da Rodada 5. Por isso a comparação R4 × R5 mostra a folha como "aumento de custo". As Rodadas 1 a 4 não são comparáveis em pessoal.

## 8. A Rodada 5 hoje: números e decisões

**DRE da Rodada 5 (R$; rascunho, rodada aberta, câmbio € 1 = R$ 6,00)**

| Linha                 |               BRL |           EUR |
| --------------------- | ----------------: | ------------: |
| Faturamento           |     60.673.168,09 | 10.112.194,68 |
| Deduções              |        −5.828.245 |               |
| CPV                   |       −19.271.408 |               |
| **Margem Bruta**      | **35.573.515,93** |               |
| Resultado Operacional |        727.012,63 |               |
| **EBITDA**            |  **1.277.407,87** |    212.901,31 |
| IR                    |       −121.284,07 |               |
| CSLL                  |        −48.211,14 |               |
| **Resultado Líquido** |   **−449.042,98** |    −74.840,50 |

**Diferença contra a planilha V5 do Hugo: −56.334**, só de duas decisões do Pedro:

- **−48.949:** quantidades inteiras no app (válvulas e DryPatch);
- **−7.385:** ICMS do DryPatch a 12% no app (a planilha usa 10,2%).

Foi mandado e-mail ao Hugo (com o Fernando em cópia) pedindo a planilha corrigida. **Quando ele devolver**, recarregar no app as linhas de custo que dependem de quantidade (linhas 52, 57, 59, 62, 66 e 226 da planilha) e o IR/CSLL.

**Decisões já tomadas na R5**

- **Folha:** linhas de pessoal do P&L divididas entre os centros pelo custo de cada um na _Base Headcount_ da V5. MOD toda na Produção; P&D toda em **00010.00001.00001 Diretoria de P&D**; o pró-labore foi distribuído nos administrativos.
- **Centro 99999 Corporativo – Ajustes do P&L:** material pelo custo por válvula da planilha (desconta a diferença das compras orçadas, −8,24 mi), créditos de ICMS/IPI/PIS/COFINS/CBS sobre compras, depreciação e amortização (com IFRS 16), despesas financeiras (com juros do empréstimo intercompany), perdas de estoque, IR e CSLL (grupo 52), e **P&D no custo** (classes 51.02 a 51.08, origem `dre-com-ped.xlsx`).
- **DryPatch:** venda local 678 unidades (R$ 406.800); impostos ICMS 12% + CBS 10,4% + IBS 0,1%.
- **ISS 3% também nos Reembolsos** (de −596.497 para −730.260).
- **CBS 2027** no lugar de PIS/COFINS (linhas "(-) CBS"/"(-) IBS" do DRE; até 2026 eram PIS/COFINS).
- **Quantidades inteiras:** 2.993 válvulas (Tric BR 33, LATAM 41, Áustria 2.919) e 678 DryPatch; 2.144 válvulas produzidas (bonificação).

## 9. Receita: segmentos, regras e versões

Versão oficial da R5: **"Planilha V5 (18/12): + impostos DryPatch e CBS"**. As outras versões da R5 (V4, V5, V5 18/12 com DryPatch e reembolsos, quantidades inteiras, + P&D no custo, + ISS 3%) ficam como histórico/simulação.

| Segmento                              | Regra                                                                                           | Conta                                                        |  R$ no ano |
| ------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ---------: |
| Tric Brasil                           | 33 × R$ 60.000                                                                                  | 4.1.01.001.001.001                                           |  1.980.000 |
| Tric LATAM                            | 41 × R$ 60.000                                                                                  | 4.1.01.001.003.001                                           |  2.460.000 |
| **Tric Áustria** (intercompany)       | 2.919 × **€ 1.500 × 1,25** (markup 25% = custo ÷ 0,80), repartido **82% produto / 18% serviço** | 4.1.01.001.003.002 (26,93 mi) e 4.1.01.005.003.002 (5,91 mi) | 32.838.750 |
| Frete repassado (BR, LATAM, AUT)      | R$ 1.486,19 por válvula vendida, em reais; o da Áustria com o mesmo markup e a mesma repartição | contas de cada produto                                       |  5.532.699 |
| DryPatch Brasil                       | 678 × ~R$ 600                                                                                   | 4.1.01.001.001.901                                           |    406.800 |
| **Serviços de P&D para a Áustria**    | **40 pessoas × R$ 27.075/mês**                                                                  | 4.1.01.005.003.002                                           | 12.996.167 |
| **Reembolsos à Áustria via serviços** | despesas reembolsáveis com markup por tipo (**provisório**, ver pendência)                      | 4.1.01.005.003.901                                           |  4.458.753 |
| Outras recuperações                   |                                                                                                 | 4.1.05.003.004                                               |  1.000.000 |
| Bonificações do exterior              | por válvula produzida (2.144)                                                                   | 4.1.05.003.010                                               |    107.200 |
| Reembolso de despesas de P&D          | redutor de custo                                                                                | 5.5.01.005.099                                               |    635.647 |

- **Deduções:** devoluções (% sobre vendas de produto), ICMS, ISS 3% (serviços + reembolsos), CBS/IBS, fretes de vendas.
- **Edição:** a versão oficial não muda direto. Copie para um rascunho, edite, Salvar rascunho → Publicar. **Não clicar em "Descartar rascunho"** num rascunho que tenha ligação nova (segmento/destino), porque a ligação some.

## 10. Como os dados entram (cargas)

- As planilhas dos gestores e a planilha de receita são carregadas pelo **usuário técnico** (`carga-planilhas@orcamento.invalid`, papel editor), por scripts Python que fazem login no Supabase Auth (`/auth/v1/token?grant_type=password`, com a chave publicável) e chamam as RPCs.
- **`carga_validar` / `carga_importar`** recebem `{"p": {...}}` com: `rodada_id`, `centro_custo_codigo`, `arquivo_nome`, `arquivo_sha256`, `storage_path` (ex.: `planilhas/2027/rodada-5/...`), `resumo` (com `total_2027` e `avisos`), `conferencia: {total_orcado}`, `linhas: [{classe, sem_memoria, meses: {"2027-01": valor, …}}]`, `referencia` (realizado de anos anteriores), `headcount: [{cargo, competencia, quantidade, realizado}]` e `documentos`. Sempre **validar antes de importar**; o total tem de bater com a planilha.
- A carga nova **substitui** a vigente daquele CC na rodada aberta (a antiga fica com `substituida_em`).
- Receita: `receita_importar` / `receita_premissas_gravar` / `receita_versao_copiar` / `receita_versao_oficializar`.
- **Os scripts desta sessão estavam no scratchpad** (`carga*.py`, `folha5*.py`, `ajuste5*.py`, `rec_carga5.py`, `dre_estrutura.py`, `dre_mapa.py` etc.) **e se perdem com o container.** Se precisar recarregar, reescreva seguindo o formato acima e confira contra a planilha antes de importar.
- Para conferir a tela, use Playwright (Chromium já instalado): `NODE_PATH=$(npm root -g) node script.cjs`, login com o usuário técnico. **O idioma desse usuário ficou em EN**: clique em `[aria-label='Idioma / Language'] >> text=PT`. Intercepte as RPCs de escrita para não gravar nada.

## 11. Conector MCP do Claude (Orçamento P&F)

Documentação completa em **`docs/MCP-ORCAMENTO.md`**. Resumo:

- **URL do conector:** `https://lqvuqlcbcguoaswnoedk.supabase.co/functions/v1/mcp-orcamento`, v1.1.0 (Edge versão 4).
- **Login:** OAuth 2.1 do Supabase (ligado pelo Pedro, com registro dinâmico de cliente). A tela de consentimento é `/oauth/autorizar` do app. Cada pessoa usa o **próprio login do app**; sem papel no app → 403.
- **Só leitura e só a visão das telas** (decisão do Pedro em 21/12). São **9 ferramentas**: `situacao`, `centros_custo`, `classes`, `orcamento`, `dre`, `receita`, `comparar_rodadas`, `historico_rodada`, `comentarios`.
- **Retiradas** (sem permissão no banco também): `pessoas`, `usuarios`, `detalhe_centro_custo`, `documentos`, `de_para`, `auditoria`, `consulta_sql`.
- Cada chamada fica em `mcp_chamadas` (67 até agora). As funções `mcp_*` são `STABLE SECURITY INVOKER` (o PostgREST roda em transação só leitura: **não use tabela temporária, use CTE**).
- Testes: `deno test -A --config supabase/functions/mcp-orcamento/deno.json supabase/functions/mcp-orcamento/index.test.ts` (11 testes). Deno instalado com `npm i -g deno`.
- **O plano gratuito do Claude aceita um conector personalizado** (o e-mail ao Christopher dizia que precisava de plano pago, e isso estava errado).
- O Pedro já conectou no Claude dele. O Christopher escolheu **só o app** (Opção 1), sem o conector. O Fernando usa Claude, mas o Pedro vai orientá-lo pelo Teams.

## 12. Pendências (etiqueta "Pendência")

Tabela `pendencia` (só leitura via RLS, auditada). Há **1 aberta**:

> **Markups do contrato de serviços Brasil → Áustria (em discussão).** P&D 15%, Regulatório e Serviços Técnicos 8%, Serviços Comerciais 5%, Gestão de Estoque nos EUA 5%, Marketing/Eventos 5%. São sugestão, não valores acordados. Fonte: V5, aba _Aux. Services_. Ligada à linha 18 do DRE, ao segmento `reemb_servicos_aut` e à conta 4.1.01.005.003.901.

No app aparece como etiqueta âmbar no DRE (linha Reembolsos) e na Receita; no conector, em `situacao`, `dre` e `receita`. Para resolver: `status='resolvida'`, `resolvida_em`, `resolucao`.

## 13. Usuários e acessos

| Usuário                              | Papel  | Alçada | Situação em 22/12                                                                                  |
| ------------------------------------ | ------ | ------ | -------------------------------------------------------------------------------------------------- |
| Carga de planilhas (usuário técnico) | editor | —      | ativo                                                                                              |
| Pedro Scrignoli                      | admin  | —      | ativo                                                                                              |
| Hugo Maffei                          | admin  | —      | ativo                                                                                              |
| Fernando Oliveira                    | leitor | —      | convidado em 21/12, **ainda não aceitou**                                                          |
| Christopher Hiebl                    | leitor | —      | convidado em 21/12, **ainda não aceitou**; a resposta com o link saiu do Outlook do Pedro em 21/12 |

- O convite gera um link (`/auth/v1/verify?...type=invite...redirect_to=.../redefinir-senha`) que o admin repassa. O link pode expirar conforme o "Email OTP Expiration" do Supabase (padrão 1 hora; não conferido). Se expirar, gerar novo na tela Usuários.
- **Ninguém tem alçada:** hoje nenhuma rodada pode ser aprovada. Definir alçadas antes de levar uma rodada à aprovação.
- Teste de permissão só vale com usuário **sem** admin.

## 14. Fluxo de trabalho: como mudar código e banco

**Código (frontend)**

1. Edite em `/home/user/or-amento` no branch `claude/tender-hypatia-njsat4`.
2. Valide:
   - `npx prettier --write <arquivos>`
   - `node node_modules/typescript/bin/tsc --noEmit`
   - `npx eslint <arquivos>` (só os avisos `react-refresh` antigos são aceitos)
   - `bun run test` (23 testes)
   - `timeout 300 bun run build` (regenera `routeTree.gen.ts`)
3. Confira a tela: `npx vite dev --host 127.0.0.1 --port 8080` (parar com `pkill -f "vite dev --host 127.0.0.1 --port 8080"`) e Playwright a 1366 e 1900 px.
4. Commit com o rodapé de atribuição pedido pelo ambiente e push:
   ```bash
   git fetch -q origin main && git merge-base --is-ancestor origin/main HEAD && for i in 1 2 3 4; do git -c push.negotiate=true push -q origin claude/tender-hypatia-njsat4 && git -c push.negotiate=true push -q origin HEAD:main && break; sleep $((2**i)); done
   ```
5. Avise o Pedro: **falta o Publish no Lovable**.
6. Desfazer: `git revert` + push. Nunca force push.

**Banco**

- DDL e funções: `mcp__Supabase__apply_migration` (gera histórico). Consultas: `execute_sql`. Sempre `project_id = lqvuqlcbcguoaswnoedk`.
- Depois de mudar o schema: regenerar `database.types.ts` e commitar.
- Funções novas: `revoke ... from public, anon` + `grant ... to authenticated`. Para escrita, `SECURITY DEFINER` com checagem de `orc_papel()`.
- Guarde cópias dos SQLs relevantes em `docs/` (como em `docs/mcp-orcamento/`) e o SQL de volta atrás.

## 15. Outros sistemas e fontes de dados

| Fonte                                                                   | Para que serve no Orçamento                                                                                                                                                                                 | Como acessar                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Alvo (Riosoft)**, o ERP                                               | Cadastros de centros de custo e classes; realizado                                                                                                                                                          | Não há integração automática                                                                                                                                                                                                            |
| **Financial Hub** (Supabase `hbtggrbauguukewiknew`, repo `finances-pf`) | Espelho do Alvo: intercompany (`intercompany_invoices_master` e `_blocos`, invoices de serviço/reembolso/venda à Áustria), folha (`rh_folha_registros`, por departamento e mês), despesas, compras, rateios | `mcp__Financial_Supabase__execute_sql`, **só leitura**. Crons de sync desligados desde 06/10/2026: o espelho intercompany para em set/2026. A folha tem 2 empresas: P&F Brasil (`79d39d5d-…`) e P&F Cardio (`7b550b60-…`), não misturar |
| **Balancete P&F** (conector)                                            | Contabilidade mensal da Alfacont: balancete, razão, notas. Desde jul/2026 o custo dos serviços de P&D fica em **5.5.01 Custos diretos da prestação de serviços**                                            | `mcp__Balancete-P_F-MCP__*` (`consulta_sql` livre, só leitura)                                                                                                                                                                          |
| **SharePoint/OneDrive**                                                 | Planilhas de orçamento/forecast; **"PF_Modelo_Servicos_PD_PT.pdf"** (Modelo de Serviços de P&D, out/2026); matriz de elegibilidade de reembolso; contrato intragrupo                                        | `mcp__Microsoft_365__sharepoint_search` e `read_resource`                                                                                                                                                                               |
| **Outlook**                                                             | E-mails com Hugo, Áustria e assessoria                                                                                                                                                                      | `mcp__Microsoft_365__outlook_*` (rascunho primeiro)                                                                                                                                                                                     |

Relatórios anteriores (repo `finances-pf`, branch `claude/tender-hypatia-njsat4`, pasta `reports/`): "Orçamento P&F o que é o projeto.md" (09/12, estado da R4) e "Automações de backend para o orçamento.md" (pesquisa, só sugestões).

## 16. Estudo em andamento: unidades de negócio (P&D, Produção, Comercial)

**Pedido do Pedro (22/12):** separar 2027 em três unidades de negócio, **P&D, Produção e Comercial**, com receita, custo e margem de contribuição até o Lucro Bruto. Ele quer ir **por partes, começando pelo P&D**. Nada foi gravado: é só análise.

**Receita por unidade (R5):** Produção = válvulas Tric (31,37 mi) + parcela "serviço" da Tric Áustria (5,91 mi) + fretes (5,53 mi); P&D = serviços de P&D (13,00 mi) + parte dos reembolsos; Comercial = parte dos reembolsos (comercial, estoque EUA, marketing). DryPatch e a venda a terceiros (Brasil/LATAM) ainda **sem dono definido**.

**Custo de P&D pelo Modelo de Serviços de P&D (out/2026):**

- O modelo cobra a Áustria por **custo ÷ 0,80** (margem de 20% sobre a fatura = 25% sobre o custo), câmbio fixo R$ 6,00.
- Componentes: 5.1 pessoal (lista nominal), 5.2 materiais/serviços/viagens, 5.3 despesas gerais e administrativas pela **chave de pessoas** (pessoas do P&D ÷ total), 5.4 ativos (em definição), 5.5 regulatório (97%), 5.6 marketing de interesse mútuo (97%).
- Referência: **Invoice 266/2026** (set/2026), com **47 pessoas (43 empregados + 4 PJ)** e custo de pessoal de €125.892, que a R$ 6,00 dá R$ 9,06 mi/ano. O orçamento tem 9,23 mi, então bate.
- **Lista do 5.1:** Design e Desenvolvimento (18), Prototipagem (9), Laboratório (2), Diretoria de P&D (2), Clínico (4), Regulatório (3), Gerenciamento de Riscos (2), PF USA (1), Diretor de Operações (1), Diretor de Qualidade (1). **A Diretoria Comercial não entra.**

| Componente (R5, R$ mil)                                                                     |         Custo |
| ------------------------------------------------------------------------------------------- | ------------: |
| 5.1 Pessoal (7 centros)                                                                     |         9.226 |
| 5.2 Materiais, serviços, viagens (Diretoria P&D 550 + Lab 168 + classes P&D do 99999 1.603) |         2.321 |
| 5.5 Regulatório e qualidade externos (estimado por centro) × 97%                            |         ≈ 918 |
| 5.3 Rateio administrativo: base 17.187 × chave 47/146 (32,2%)                               |         5.533 |
| **Total**                                                                                   | **≈ 18,0 mi** |

- **Conclusão até aqui:** a receita orçada de P&D (13,0 mi + parte de 4,46 mi) **não segue o modelo**. Pelo modelo, o preço seria ≈ 22,5 mi, sem ativos. Com a receita atual, P&D fecha 2027 com margem negativa de ≈ 4 a 5 mi.
- **Em aberto:** tirar a **Engenharia de Manufatura** (2,44 mi) da base do rateio? Ela é 00010 pela regra literal, mas é da Produção; sem ela o rateio é 4,75 mi e o custo de P&D ≈ 17,2 mi. Confirmar a chave oficial de pessoas (pacote da Invoice 266). Depois: Produção e Comercial.
- O Pedro mencionou, e deixou para depois, uma **defesa de tese** para a Áustria: o rateio do administrativo (financeiro, compras, logística, estoque, RH) deve ser objetivo, pela proporção de pessoas do P&D. Ele ia mandar as seções do documento. **Não iniciar sem ele pedir.**

## 17. Pendências e decisões em aberto

| Ponto                                                        | Situação                                                                                                        |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Publish no Lovable                                           | Etiqueta Pendência e Total fixo na grade estão no `main`; confirmar se o Pedro publicou                         |
| Planilha V5 corrigida do Hugo                                | Aguardando; ao chegar, recarregar as linhas de custo que dependem de quantidade e o IR/CSLL (diferença −56.334) |
| Fernando e Christopher                                       | Convidados, não aceitaram; conferir `auth.users.last_sign_in_at` quando o Pedro pedir. O link pode ter expirado |
| Alçadas                                                      | Ninguém tem; nenhuma rodada pode ser aprovada                                                                   |
| Rodada 5                                                     | Aberta (rascunho). Fechar e aprovar só por ordem do Pedro                                                       |
| R1–R4 sem folha                                              | Sugerido marcar "sem folha, não comparáveis" (não aprovado)                                                     |
| Pendência dos markups                                        | Resolver quando o contrato fechar. O modelo de out/2026 usa ÷ 0,80, não 15%/8%/5%                               |
| Estudo de unidades de negócio                                | P&D em andamento (seção 16); Produção e Comercial depois                                                        |
| Rascunho de e-mail "Orçamento 2027 no seu Claude (conector)" | Não enviado; o Pedro disse que não precisa. Pode ser apagado                                                    |
| Cliente OAuth de teste "Teste conector (Claude Code)"        | Pode ser apagado em Supabase → Authentication → OAuth Apps                                                      |
| Glossário em inglês                                          | Carregado e ainda não revisado pelo Pedro                                                                       |
| Orçado × realizado                                           | Não existe no app                                                                                               |

## 18. Armadilhas e lições aprendidas

- **`execute_sql` como postgres:** `orc_papel()` volta nulo, então as funções `mcp_*` e RPCs com checagem recusam. Para conferir, leia as tabelas e views direto.
- **Funções STABLE no PostgREST** rodam em transação só leitura: nada de `create temp table`. Use CTE e jsonb.
- **Mapeamento do DRE:** para reproduzir um número da tela em SQL, use `coalesce(regra do par classe+centro, regra padrão da classe)` em `dre_mapa` e desça a árvore pela `formula` dos subtotais (CTE recursiva).
- **Reembolso de P&D (5.5.01.005.099)** entra como redutor dentro da linha P&D do CPV. Se a conta do CPV não bater por 635.647, é ele.
- **O pessoal de P&D no orçamento está em "Pessoal P&D" (Despesas Operacionais)**, mas a contabilidade desde jul/2026 o põe em custo (5.5.01). A margem bruta do app e a dos livros não são comparáveis nesse ponto.
- **Quadro de pessoas das cargas é incompleto** (Diretoria de P&D mostra 2 pessoas e a folha tem 31). Para contar pessoas, use a folha do Hub.
- **Folha do Hub mistura empresas:** filtre a P&F Brasil pelo `company_id`.
- **O espelho intercompany do Hub para em set/2026** (crons desligados); as invoices não trazem a lista de pessoas (está no pacote da invoice/modelo em PDF).
- **E-mail do Supabase** de convite continua só em português.
- A grade (`grade-mensal.tsx`) é compartilhada por DRE, Centros de custo e Receita: qualquer mudança nela precisa de conferência nas três.

## 19. Prompt de retomada

Cole isto no início da próxima sessão:

```text
Você vai continuar o projeto "Orçamento P&F" (orçamento anual 2027 da P&F Brasil). Responda sempre em português do Brasil.

1. Leia inteiro, antes de qualquer outra coisa:
   - docs/PASSAGEM-ORCAMENTO.md (relatório completo de passagem)
   - docs/MCP-ORCAMENTO.md (conector do Claude)
   - AGENTS.md (regras do Lovable)
   Estão no repositório financeiropfbrazil/or-amento. Se ele não estiver na sessão, adicione-o e clone.
2. Confirme o ambiente: git remote, branch e último commit do or-amento; o Supabase deve ser o projeto lqvuqlcbcguoaswnoedk (Orçamento P&F), nunca o Financial Hub (hbtggrbauguukewiknew), que é produção e só leitura.
3. Regras: não mande prompt ao Lovable (código pelo GitHub, banco pelo Supabase); não reescreva histórico publicado; não crie supabase/migrations; não edite arquivos gerados; funções novas com revoke de public/anon; e-mails só como rascunho até eu aprovar; rodada só muda de status por ordem minha.
4. Para cargas e conferência de tela você vai precisar da senha do usuário técnico carga-planilhas@orcamento.invalid: peça-me quando precisar, guarde só em arquivo local fora do repositório e nunca a mostre.
5. Não retome nenhuma tarefa sozinho. Faça um resumo de 5 linhas do estado do projeto e das pendências da seção 17 e pergunte por onde eu quero começar.

Contexto da última sessão (22/12/2026): a Rodada 5 está aberta e bate com a planilha V5 por −56.334 (quantidades inteiras e ICMS do DryPatch). Estávamos no estudo de unidades de negócio (P&D, Produção, Comercial), começando pelo custo de P&D pelo Modelo de Serviços de P&D (seção 16).
```
