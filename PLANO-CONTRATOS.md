# PLANO-CONTRATOS — espelho dos Contratos do Alvo (módulo CT) no Hub

Aberto em 04/12/2026, a partir da conversa de descoberta com o Pedro. Projeto Supabase `hbtggrbauguukewiknew`.
Molde: **PLANO-VENDAS** (lista do Alvo como índice + `Load` por registro → espelho no Hub → tela só por RPC com gate).
Escrita no banco, no erp-proxy e em agendamento **só sob os prompts abaixo e com OK do Pedro**. Nenhum prompt CT-1+
foi executado.

## 0. Status dos prompts

| ID | Tarefa | Onde | Status |
|---|---|---|---|
| CT-0 | Descoberta: endpoints, JSON, aprovação, financeiro, lista (só leitura) | Alvo (Lab/API) | **concluído 04/12/2026** (§3) |
| CT-1 | Whitelist de leitura no `/alvo/passthrough`: `Contrato/GetListForComponents` + `Contrato/Load` | repo `erp-proxy` | **concluído 04/12/2026** — Pedro editou à mão; deploy no Render do commit `3c529ce`; teste pelo gateway: Load 200, lista 200 (36), canário 200 (§8) |
| CT-2 | Tabela do espelho + `sync_runs.job_type` + RLS (SQL aplicar / verificar / rollback) | banco | **concluído 04/12/2026** — aplicado às 13h26 BRT (migration `ct_2_contratos`, ordem do Pedro); conferência em produção 14/14; espelho vazio até o CT-4 (§4.2, §8) |
| CT-3 | Edge `sync-contratos-cron` (lista + Load, guarda de âncora, ausência confirmada, kill-switch) — **sem** ligar agendamento | Supabase Edge | **concluído 04/12/2026** — código testado (16 testes + integração com o SQL real) e **deployado** às 13h49 BRT (v1, ordem do Pedro); sonda sem segredo → 401; **ainda não executado** (§4.1.2, §8) |
| CT-4 | Carga inicial (36 contratos) + conferência com a lista do Alvo e com o 017/060 campo a campo | banco | **concluído 04/12/2026** — função de disparo `call_sync_contratos_cron` criada; 3 execuções manuais (lista 36 novos · detalhe 36 versões · rotina 36 iguais / 0 relidos), 0 erros; cópia = lista do Alvo, contrato a contrato (§8) |
| CT-5 | Permissão `contratos.access`, papel **Gestor de Contratos**, RPCs `contratos_*` com gate; teste com usuário sem `is_admin` | banco | **concluído 04/12/2026** — aplicado às 14h24 BRT (migration `ct_5_contratos_tela`, ordem do Pedro); conferência 10/10; teste em produção com usuário sem `is_admin`: sem papel 42501, com papel lê os 36 (§4.3.1, §8) |
| CT-6 | Tela: grupo **Contratos** › **Lista de Contratos** + modal (§5) | finances-pf | **publicado 04/12/2026** — no `main` e publicado no Lovable pelo Pedro; papel atribuído a Hugo e Mirlene; **falta só o teste deles na tela** (§4.4, §8) |
| CT-7 | Agendamento do sync — **só com ordem expressa do Pedro** (crons desligados desde 06/10/2026) | banco | **ligado 04/12/2026** (ordem do Pedro) — job 47 `sync-contratos-horario`, `40 10-22 * * 1-5` UTC = de hora em hora aos :40, 07h40–19h40 BRT, dias úteis (§8) |
| CT-8 | Levantamento (só leitura): contratos por fornecedor × fornecedores recorrentes dos últimos 12 meses, por subtotal | banco (leitura) | **concluído 08/12/2026** — 35 contratos no Alvo (30 Ativos, 2 Em Espera, 2 Proposta, 1 Cancelado) + 060 excluído, 30 fornecedores; 127 fornecedores recorrentes (≥ 6 de 12 meses) = 82% do gasto, só 19 com contrato; consulta `sql/CT-8-levantamento-fornecedores.sql` (§8) |
| CT-8b | Levantamento (só leitura): fornecedores com contrato — valor mensal do contrato × pedidos de 2026, mês a mês e soma | banco (leitura) | **concluído 08/12/2026** — jan–nov: contratos R$ 256.368/mês × pedidos R$ 131.103/mês (R$ 1,44 mi) × títulos R$ 203.093/mês (R$ 2,23 mi); 11 fornecedores sem pedido nenhum em jan–nov e 4 que pararam de emitir pedido no meio do ano; consulta `sql/CT-8b-contratos-x-pedidos-2026.sql` (§8) |
| CT-9 | **Execução das parcelas (só leitura):** para cada parcela do contrato, a NF que a pagou, o título real, se foi paga e quando, e o centro de custo realizado (§4.5) | banco + Edge + tela | **em andamento** — ordem do Pedro em 10/12/2026 ("pode registrar o CT-9 e começar pelo banco"). **CT-9a aplicado em 10/12/2026 às 17h35 BRT** (migration `ct_9a_execucao`, ordem do Pedro); conferência 11/11 em produção; fila com 81 NFs novas esperando o CT-9b. **CT-9b publicado em 11/12/2026 às 08h09 BRT** (Edge v2, ordem do Pedro); carga inicial 81/81 NFs sem falha; conferência em produção ok (§8). Falta o **CT-9c** (tela). Partes: **CT-9a** banco (tabelas + RPCs) · **CT-9b** passo na Edge `sync-contratos-cron` (lê `MovEstq/Load` das NFs "ENTRADA POR CONTRATO") · **CT-9c** aba Parcelas do modal |
| CT-10 | **Escrita no Alvo — teste (ordem do Pedro, 18/12/2026: "Registrar e mandar"):** criar **1 contrato de TESTE** pelo Laboratório de API (`Contrato/SavePartial?action=Insert`, JSON montado do `Load` do 060 guardado no espelho), conferir pelo `Load`, descobrir a rota do **anexo** (captura da tela do Alvo ao anexar um PDF ao contrato de teste) e o Pedro **apaga pela tela do Alvo**. Primeiro passo para o Hub criar contrato com anexo (amplia o §1, por ordem do Pedro) e para o robô lançar nota de contrato (Localiza CT 20 e CT 28, PLANO-NFSE 18/12) | Alvo (Lab) + `docs/contratos/` | **passo 1 concluído 18/12/2026** — contrato de teste **000000065** criado pelo Laboratório às 15h52 BRT (Proposta, R$ 1,00, sem financeiro); JSON `docs/contratos/CT-10-insert-teste.json` (gerador `CT-10-montar-insert.py`); **passo 2 concluído** (rota do anexo capturada da tela: `Contrato/SaveMultiPart?action=Update&savePartial=true`, arquivo `{UploadIdentify}#ArquivosContrato`, captura em `docs/contratos/CT-10-captura-anexo-tela.txt`); **concluído 18/12/2026** — o Pedro apagou o 065 pela tela do Alvo antes da cópia lê-lo (§8) |

Regra herdada do CLAUDE.md: **não misturar repos numa mesma tarefa** — o CT-1 (erp-proxy) é tarefa à parte.

## 1. Objetivo e escopo

Dar ao Hub uma **Lista de Contratos** (só leitura) espelhando o módulo de Contratos do Alvo, com detalhe em modal.
**Fora do escopo:** criar, alterar, aprovar ou excluir contrato pelo Hub; situação de pagamento das parcelas (fase 2);
aviso de vigência encerrada (§7, a analisar).

## 2. Decisões do Pedro (04/12/2026)

1. Grupo próprio **Contratos** na sidebar, **logo abaixo de Suprimentos** (bloco "comprar": contrato de serviço é compra
   de serviço). URL própria `/contratos/...`.
2. Papel próprio **Gestor de Contratos**, permissão própria (RBAC) — não depende de `suprimentos_requisicoes`.
3. Primeiro subitem: **Lista de Contratos** — tabela em ordem **decrescente pelo número do Alvo**, filtros com seletor
   de data, clique abre **modal próprio** com o detalhe (§5).
4. Filtro de período De/Até com seletor **"Filtrar por: Data do contrato (padrão) | Vigência"**. Vigência = contratos
   **vigentes em algum momento do período** (sobreposição de intervalos), não "começou no período".
5. Fonte dos dados: **espelho (cópia) no Hub**, lista e modal lidos da cópia, com "Lido do Alvo em …".
6. Aviso de "vigência encerrada": **ainda não** — analisar com calma (§7).
7. **Fim da vigência = data de prorrogação** (`DataProrrogacaoVigencia`; se vazia, `DataFinalVigencia`) no filtro
   "Vigência" (04/12/2026, resolve P2).
8. **Atualizar o cache de entidades** para o modal ter o nome da entidade (04/12/2026, resolve P8).

## 3. Achados do CT-0 (com evidência — tudo leitura, nada gravado)

### 3.1 Endpoints (swagger do Alvo: `GET https://pef.it4you.inf.br/swagger/docs/V1`, 3,4 MB, 1.509 rotas)

| Endpoint | Método | Assinatura / uso | Status |
|---|---|---|---|
| `Contrato/Load` | GET | `?codigoEmpresaFilial=1.01&numero=000000017&loadChild=All&loadOneToOne=All` — `numero` com **9 dígitos** | **PROVADO** |
| `Contrato/GetListForComponents` | POST | envelope abaixo — **não está no swagger**, mas responde | **PROVADO** |
| `Contrato/SavePartial?action=Insert` / `?action=Update` | POST | rota que a **tela** do Alvo usa para gravar (captura do Pedro, §3.6) — não está no swagger | só registro |
| `Contrato/InserirAlterarContrato` | POST | rota de escrita do swagger — **não** é a que a tela usa | não testado |
| 🔴 `Contrato/Delete` | **GET** | `?codigoEmpresaFilial=&numero=` — **exclui com GET** | **nunca** whitelistar; cuidado no Lab |
| `Contrato/DeleteList`, `AlteraMontanteContrato`, `AdicionarEntidadeContrato`… | POST | escrita | nunca whitelistar |
| `Contrato/GetAssinaturasContrato`, `ReceiveClicksignWebhook` | GET / POST | integração Clicksign (vazia nos contratos lidos) | não testado |
| `OrdServ/GetContratos?codigoEntidade=` | GET | contratos por entidade | não testado |
| `DocFin/Load` | GET | `?codigoEmpresaFilial=1.01&chave=31859&loadChild=All&loadOneToOne=All` | **PROVADO** |

Envelope do `GetListForComponents` (molde do `alvoProdutoService` / `notaFiscal`):
```json
{"FormName":"contrato","ClassInput":"Contrato","ControllerForm":"contrato","TypeObject":"tabForm",
 "Filter":"( CodigoEmpresaFilial == '1.01' )","Input":"gridTableContrato","IsGroupBy":false,
 "Order":"Numero DESC","PageIndex":1,"PageSize":500,"Shortcut":"contrato","Type":"GridTable"}
```

### 3.2 `Contrato/Load`

- **`loadParent` é ignorado.** Testado com `All` e com nomes explícitos (`EntidadeObject`, `TipoContratoObject`): os
  objetos-pai nunca vêm. JSON completo = `loadChild=All&loadOneToOne=All`. Sem `loadChild`, as listas filhas não vêm.
- 🔴 **Número inexistente → HTTP 200 com contrato EM BRANCO** (`"Numero":""`, datas = hoje, 282 chaves). Não é 412.
  Âncora obrigatória: `Numero` presente, não-vazio e igual ao pedido (GUIA-OPERACIONAL §4.4, "200 não é sucesso").
- 25 listas filhas possíveis; com valor nos contratos lidos: `ItemContratoChildList`, `ContratoClasseRecDespChildList`
  (com `RateioContratoChildList`), `ParcPagContratoChildList`, `ContratoEntidadeChildList`, `VersaoContratoChildList`,
  `ContratoHistStatusChildList`, `HistContratoChildList`, `VendContratoChildList`. One-to-one: `Contrato1Object`.

### 3.3 Lista (`GetListForComponents`, 04/12/2026)

- **36 contratos**, números **000000017 → 000000060**, ~10 s para a lista inteira (uma página de 500).
- Lacunas: **37, 42, 43, 46, 53, 54, 56, 58**. O `Load` do 058 devolve contrato em branco ⇒ **excluído** no Alvo.
- Todos `PAG`, tipo `001` (Prestação de Serviço), moeda `0000001` (BRL). Status: **30 Ativo, 4 Proposta, 1 Em Espera,
  1 Cancelado**. `Data` de 04/08/2026 a 04/12/2026. 31 entidades distintas. `ValorAditivo` e `ValorReal` = 0 nos 36.
- 60 campos por linha, **sem listas filhas e SEM** `Contrato1Object.Nome` (Descrição), `Observacao` (Objeto) e nome
  da entidade ⇒ a lista sozinha não monta a tela; precisa do `Load` de cada contrato (motivo da decisão 5).

### 3.4 Aprovação (lida do 000000017)

Fluxo: **Proposta → Em Espera** (envio) → aprovações → **Ativo**. Reprovação em qualquer ponto volta a **Proposta**, com
motivo, e o ciclo recomeça. Aprovadores vistos: FLAVIO.DIAS → HUGO.MAFFEI → FERNANDO.OLIVEIRA (na 1ª rodada o Hugo
reprovou antes do Flávio aprovar — a ordem pode não ser rígida). As transições de aprovação/reprovação são gravadas
pelo usuário de sistema `RIOSOFT`; **o nome do aprovador só existe no texto** do `HistContratoChildList`
("Aprovação de Contrato - FLAVIO.DIAS"; "Usuário 1ª Reprovação: HUGO.MAFFEI … Motivo Reprovação: …").
O valor gravado é **`Em Espera`** (E maiúsculo). Regra informada pelo Pedro: **só se altera contrato antes de aprovado**.

🔴 **Campos que parecem de aprovação e NÃO servem** (mesma família de armadilha "livro × espelho" do CLAUDE.md):

| Campo | Por que não serve |
|---|---|
| `DataAprovacao` | **null num contrato aprovado** (o campo "Aprovação" da tela também fica vazio) |
| `ContratoUserFieldsObject.UserProximoAprovador` | não é limpo após a última aprovação (017 Ativo mostra FERNANDO.OLIVEIRA) — só vale com status `Em Espera` |
| `VersaoContratoChildList[].Status` | "Proposta" num contrato Ativo |
| `ItemContratoChildList[].Status` | troca sozinho (Insert gravou "Ativo", o Update da tela voltou para "Proposta") |
| `ContratoHistStatusChildList` `DataInicial`/`DataFinal`/`QuantidadeDias` | incoerentes (final antes do inicial, dias = -35) — usar só `Status`, `DataHoraStatus`, `CodigoUsuario` |

Serve: `Status` do cabeçalho (fato), `ContratoHistStatusChildList` (quem/quando), `HistContratoChildList` (texto).

### 3.5 Financeiro: parcela → DocFin (lido do 000000017)

- 12 parcelas → 12 DocFin, chaves **31859–31870**, espécie **`CT`**, número **`000000017-1` … `-12`**, classe e rateio
  herdados do contrato (16.01; 10% / 90%).
- Vínculo nos dois sentidos: `ParcPagContrato.ChaveDocFin` ↔ `DocFin.NumeroContrato` + `SequenciaParcPagContrato`
  (+ `StatusContrato`).
- Todos **`Projecao: "Sim"`** ⇒ fora do módulo Despesas por construção (filtro `Projecao='Não'`, PLANO-DESPESAS).
- 🔴 Situação **`02.001`** — código **novo** (o CLAUDE.md só conhece `01.001` e `01.002`). Tratar conservadoramente.
- Gerados em **10/09/2026 17:22–17:23** por `RIOSOFT` ("Integração do contrato nº …"), quatro semanas **depois** da
  aprovação final (12/08) e depois do vencimento da parcela 1 (02/09). O Pedro confirma que vêm das parcelas do módulo
  CT; o gatilho da data ainda é desconhecido.
- Nenhum pago: `ValorPago` 0 nos 12 (inclusive set/out/nov vencidas). No contrato, `ValorExecutado`/`ValorReal` = 0.
- ⚠ `ParcPagContrato.ValorSaldo` **não é o saldo da parcela**: é o saldo corrido do contrato antes dela
  (135.000, 123.750, …).

### 3.6 Escrita pela tela (captura do Pedro, contrato de teste 000000060, 04/12/2026) — só registro

- Insert: `Numero: ""` + `GeracaoCodigoAtiva: true` ⇒ o Alvo numera. Placeholders **mistos** nas filhas: `-1` em
  `ContratoClasseRecDesp`/`Rateio`, `""` em `ContratoEntidade`, `"1.01"` + `""` no item. Copiar, não normalizar.
- Update é **merge**: filha enviada só com a chave preserva a linha; filha com `NumeroContrato: ""` é linha nova.
- 🔴 **`null` enviado no Update é gravado**: `FormaAjuste` era "Fixa" após o Insert; a tela mandou `null` no Update e o
  `Load` mostra `null`. No Insert, o `null` virou o padrão.
- `CodigoUsuario` grava o usuário logado (escrita futura pelo Hub gravaria o usuário do token de integração).
- O 000000060 continua no Alvo como **Proposta** (R$ 10.000, entidade 0000003). Apagar **pela tela do Alvo**.

### 3.7 De-para tela do Alvo → JSON

| Tela | JSON |
|---|---|
| Descrição | `Contrato1Object.Nome` |
| Objeto | `Observacao` |
| Aprovação | `DataAprovacao` (vazio mesmo aprovado) |
| Status | `Status` |
| Arquivo do contrato | `Contrato1Object.ArquivosContrato` (caminho no Alvo; rota de download não descoberta) |

### 3.8 Alvo lento no minuto :20 (medido em 04/12/2026, no CT-2)

- Às **12h19–12h20 BRT** o `Contrato/Load` do 017 e a lista responderam
  `{"ClassName":"Riosoft.Framework.Util.Classes.BrokenRulesException","Message":"Default_CommandTimeout",…}` — sem a
  chave `Numero`. Às 12h49, as mesmas chamadas responderam normalmente (5–9 s).
- O minuto :20 é o da rotina de Vendas: job 37 `sync-nf-saida-3x-dia` = `20 10-23 * * 1-5` UTC, ou seja **de hora em
  hora, 07h20–20h20 BRT, dias úteis** (o nome "3x-dia" ficou antigo), e varreduras (jobs 38–41) às 02h00–02h15 BRT
  todos os dias. Indício forte de que o Alvo engasga com duas rotinas ao mesmo tempo.
- Consequência: a rotina de Contratos **não** roda no :20; e o envelope de erro tem de ser tratado como falha
  temporária (§4.1.1), nunca como "contrato excluído".

## 4. Desenho (nada aplicado; §4.2 já com scripts testados localmente)

### 4.1 Rotina (CT-3), molde `sync-nf-saida-cron`

- Acesso ao Alvo pelo erp-proxy `/alvo/passthrough` com `X-System-Secret` (whitelist do CT-1).
- Passo 1: `GetListForComponents` (índice). Passo 2: `Load` de cada contrato (36 × ~2 s).
- Guarda de âncora no `Load` (§3.2). Resposta em branco ou fora do padrão **não sobrescreve** a cópia.
- Contrato que sai da lista: só marca `ausente_desde` depois de confirmar com `Load` em branco (lição dos 7 pedidos
  vivos marcados como excluídos no módulo de Suprimentos). Na tela: "Excluído no Alvo", nunca sumiço silencioso.
- `sync_runs`: **ler a constraint `sync_runs_job_type_check` antes** (lição do VND-4) e incluir o tipo novo.
- Kill-switch em `sync_settings`. Agendamento só no CT-7.
- **Regras já fixadas pelas RPCs do CT-2 (a Edge só precisa respeitá-las):**
  - mandar a lista **COMPLETA** (todas as páginas juntas) numa chamada só de `contratos_registrar_lista`;
  - para cada contrato `pendente`, chamar `contratos_gravar_detalhe` com o corpo do `Load` como veio; se der erro
    (timeout do Alvo, contradição, outro contrato), chamar `contratos_registrar_falha` com a mensagem;
  - **nunca** rodar no minuto :20 (rotina de Vendas, §3.8).

### 4.1.1 Três respostas do `Contrato/Load` (medidas em 04/12/2026) e o que a cópia faz

| Resposta | Como reconhecer | Cópia |
|---|---|---|
| Contrato | `Numero` preenchido e igual ao pedido | grava (versão nova só se o hash mudou) |
| Em branco (HTTP 200) | `Numero = ""`, objeto com 282 chaves | exclusão **só** se o contrato também saiu da lista (`fora_da_lista_desde`); senão erro, nada marcado |
| Erro do Alvo | sem a chave `Numero` (ex.: `BrokenRulesException` `"Default_CommandTimeout"`) | erro → `contratos_registrar_falha` (15 min, 1 h, 6 h, 24 h; 5ª = estacionado) |

### 4.1.2 Edge `sync-contratos-cron` (CT-3) — `supabase/functions/sync-contratos-cron/`

- **Arquivos:** `index.ts` (auth `x-cron-secret`, janela, kill-switch, `sync_runs`, gateway e banco reais), `logica.ts`
  (passos sem rede, dependências injetadas), `logica.test.ts` (16 testes). `supabase/config.toml`:
  `[functions.sync-contratos-cron] verify_jwt = false`. Carimbo em `sync_runs.observacao`: `edge v1-2026-12-04`.
- **Modos** (`body.modo`): `rotina` (padrão: lista + detalhe) · `lista` · `detalhe` · `contratos` (relê até 20 que
  **já** estão no espelho; contrato novo só entra pela lista completa).
- **Padrões:** página de 500, até 5 páginas, até 60 detalhes, 2 `Load` em paralelo, watchdog 110 s. Ajustes:
  `page_size` (1–500), `max_paginas` (1–20), `max_detalhes` (0–200), `forcar_janela`.
- **Proteções:** só a lista **completa e limpa** vai ao banco (erro, não-array, outra filial, sem número, lista vazia
  ou limite de páginas ⇒ nada gravado); páginas juntadas sem duplicata; as três respostas do `Load` (§4.1.1)
  classificadas antes de gravar (erro do Alvo e contrato trocado nem chegam à gravação); falha não derruba a rodada;
  **não começa entre :18 e :24** (rotina de Vendas, §3.8) — grava em `sync_runs` o motivo; kill-switch
  `sync-contratos`; `p_aceitar_ausencias` nunca é `true` pela Edge.
- **Testes:** `deno test supabase/functions/sync-contratos-cron/logica.test.ts` → 16/16. Integração (Postgres 16 local,
  CT-2 aplicado, `service_role`, lógica real + JSON real do Alvo): carga 36 → 35 gravados + 059 com
  `Default_CommandTimeout` em espera; 2ª rodada sem mudança; 060 excluído; lista truncada recusada pelo anti-wipe.
- **Disparo (CT-4/CT-7):** função `call_sync_contratos_cron(text, jsonb)` no molde da `call_sync_nf_saida_cron`
  (`SECURITY DEFINER`, segredo `sync_compras_cron_secret` do Vault, `net.http_post`, timeout 150 s) — **criar com
  `revoke` de anon e authenticated** (não repetir o BL-27).

### 4.2 Tabela (CT-2) — `sql/CT-2-contratos.sql` (+ `-verificar.sql`, `-rollback.sql`)

Molde `sql/VND-3-nf-saida.sql`, enxugado (36 contratos, tela só de leitura):

- **`contratos`** — cabeçalho. LIVRO: status, PAG/REC, tipo, data do contrato, entidade, moeda, valores inicial /
  aditivo / atual / total, início / fim / prorrogação da vigência, tipo de vigência, dia base, integração e, **só do
  detalhe**, descrição (`Contrato1Object.Nome`), objeto (`Observacao`), renovação, período de vencimento, condição de
  pagamento, cadastrado por. ESPELHO: hash da linha da lista e do detalhe, versão, fila (`pendente` / `carregado` /
  `erro` / `estacionado`), tentativas, leituras, `fora_da_lista_desde`, `ausente_desde`, `situacao_hub`
  (`no_alvo` / `excluido_no_alvo`). Identidade: (empresa/filial, número do Alvo).
- **`contratos_versao`** — cada versão diferente do `Load`, inteira em `jsonb`. As filhas (itens, rateio, parcelas,
  histórico de aprovação) **não** viram tabelas: a RPC de detalhe do CT-5 lê do `jsonb` da última versão.
  Hash = JSON inteiro: medido em 04/12/2026 que nenhum campo do `Load` nem da lista muda entre leituras (3 leituras
  do 017; 2 da lista de 36).
- **RPCs da rotina** (`SECURITY DEFINER`, só `service_role`): `contratos_registrar_lista(jsonb, boolean)`,
  `contratos_gravar_detalhe(uuid, jsonb)`, `contratos_registrar_falha(uuid, text)`. Auxiliares internas sem EXECUTE
  para ninguém além do dono.
- **Anti-wipe:** lista vazia recusada; se mais de max(3, 10% dos vivos) sumirem de uma vez, a lista inteira é recusada
  (nada gravado), salvo `p_aceitar_ausencias = true` (uso manual, depois de conferir no Alvo).
- **Linha da lista não apaga campo do detalhe** (a lista traz `Contrato1Object` com `Nome = null`).
- **Segurança:** RLS nas duas tabelas, leitura direta só admin (`_is_admin()`); `revoke` de anon e de escrita de
  authenticated; `revoke execute` com assinatura completa em todas as funções.
- **Fora das tabelas novas:** acrescenta `'contratos'` ao fim do CHECK `sync_runs_job_type_check` (hoje com **16**
  tipos: depois do VND-4 entrou `envio_aprovacao`) e a linha `sync-contratos` em `sync_settings` (ligada, sem
  agendamento). O script **recusa** aplicar se o CHECK não for exatamente o de 04/12/2026, se já houver objeto
  `contratos*` ou se a linha já existir. O rollback **recusa** se já houver execução `contratos` em `sync_runs`.

### 4.3 Permissão, papel e RPCs (CT-5), molde `sql/VND-7-vendas-tela.sql`

- `hub_permissions`: `contratos.access` (módulo `contratos`). `hub_roles`: papel **Gestor de Contratos**.
- RPCs `SECURITY DEFINER`, gate `_is_admin() or user_has_permission(auth.uid(), 'contratos.access')`:
  `contratos_listar(p_de, p_ate, p_base, p_status, p_busca, …)` e `contrato_detalhe(p_numero)`.
- 🔴 `revoke execute … from anon` **com a assinatura completa**, depois do `create` (CLAUDE.md, default privileges).
- Teste com usuário **sem** `is_admin`: sem o papel → recusa; com o papel → lê.

#### 4.3.1 Como ficou (CT-5) — `sql/CT-5-contratos-tela.sql` (+ `-verificar`, `-rollback`, `-teste-sem-admin`)

- `contratos.access` (módulo `contratos`) + papel `gestor_contratos` "Gestor de Contratos"; ninguém recebe o papel no
  script (P5).
- `contratos_listar(p_de, p_ate, p_base 'contrato'|'vigencia', p_status text[], p_busca, p_incluir_excluidos, p_limit,
  p_offset)` → `{total, ultima_leitura_alvo, ultima_rodada, pendentes_detalhe, resumo{contratos, valor_atual,
  excluidos_no_alvo, por_status[]}, linhas[]}`, ordem **decrescente pelo número**. `p_de`/`p_ate` nulos = sem limite.
  Vigência = sobreposição com fim = **prorrogação** (final como reserva). Busca: número, descrição, código/nome/CNPJ
  da entidade. Linhas trazem `id` (é por ele que a tela abre o detalhe), entidade com nome, `fim_efetivo`, `situacao_hub`.
- `contrato_detalhe(p_id)` → `{contrato, entidade, valores, vigencia, pagamento, itens[], classes[] (com rateio[]),
  parcelas[], resumo_parcelas, historico[]}` — nomes de produto, classe e CC do Hub; `aguardando_aprovacao_de` só em
  `Em Espera`; histórico com `tipo` status/aprovacao/reprovacao/registro, `pessoa` e `motivo` extraídos do texto (texto
  original junto). **Sem** os campos que enganam (§5).
- Gate `_is_admin() or user_has_permission(auth.uid(), 'contratos.access')` (42501); filtro interno sem EXECUTE para
  ninguém; `revoke … from anon` com assinatura completa; tabelas `contratos*` continuam só admin na leitura direta.

### 4.4 Tela (CT-6)

- Sidebar: grupo **Contratos** logo abaixo de Suprimentos, gate `contratos.access`; subitem **Lista de Contratos**
  (`/contratos/lista`, `PermissionRoute permKey="contratos.access"`); `PERMISSIONS.CONTRATOS_ACCESS`; teste
  `src/test/sidebar-ordem.test.tsx` (ordem esperada + caso "só `contratos.access` → só Contratos").
- Lista: Nº (decrescente) · Descrição · Entidade · Status · Vigência (início–fim) · Valor atual · Data do contrato.
  Filtros: De/Até + seletor Data do contrato | Vigência · Status · busca (nº, descrição, entidade). "Lido do Alvo em …".
- Nomes vindos do Hub: entidade (`compras_entidades_cache`), classe (`classes_rec_desp`), centro de custo
  (`cost_centers`), produto (`stock_products`) — **conferir cobertura** para os 36 contratos no CT-4.

#### 4.4.1 Como ficou (CT-6)

- `src/pages/ContratosLista.tsx` (rota `/contratos/lista`; `/contratos` redireciona), `src/components/contratos/ContratoDetalheModal.tsx`,
  `src/services/contratosService.ts`, `PERMISSIONS.CONTRATOS_ACCESS`, grupo **Contratos** na `AppSidebar` logo abaixo de
  Suprimentos (`add("contratos", hasAccess("contratos.access"), …)`), rota com `PermissionRoute permKey="contratos.access"`.
- Lista: abre em "Todo o histórico" pela data do contrato; seletor **Pela data do contrato | Pela vigência** (filtro no banco);
  status e busca (número, descrição, entidade, CNPJ) na tela; cartões Contratos / Valor atual / Ativos / Em Espera; vigência
  "início a fim efetivo" com marca "prorrogado"; "Excluído no Alvo" riscado e fora da soma; "Lidos do Alvo até…".
- Modal: cabeçalho (nº, status, descrição, entidade, tipo, A pagar, "Lido do Alvo em"), cartões de valor + "N de M geradas",
  abas Resumo / Itens / Classe e rateio / Parcelas / Aprovação e histórico (linha do tempo com aprovação, reprovação + motivo).
- Testes: `src/test/contratos-lista.test.tsx` (4) e `src/test/sidebar-ordem.test.tsx` (Contratos depois de Suprimentos; 23
  entradas; `contratos.access` → só Contratos).

### 4.5 Execução das parcelas (CT-9) — desenho aprovado em 10/12/2026

**O que o Pedro quer ver (só leitura, "o que de fato aconteceu"):** contrato, parcelas, vencimentos, se foi paga, quando foi paga, centro de custo.

**Caminho dos três documentos (provado no contrato 032, Alegria, em 10/12/2026):**
1. Parcela do contrato → **projeção** no DocFin (espécie `CT`, `Projecao` = Sim, `ModuloOrigem` Contrato, ex.: 32704 = `000000032-3`), gerada quando o contrato tem Integração = "Financeiro por Parcela" (§3.5; quem gera é quem cadastra — Mirlene, Bruno; os primeiros, o usuário RIOSOFT). Com Integração = "Nenhum" (034, 035, 039, 044) não há projeção.
2. NF de entrada (`MovEstq`, tipo **E0000238 "ENTRADA POR CONTRATO"**: `IntegraContrato` = Sim, `RelacionaMovimentacaoContrato` = Sim, **`ContratoIntegraFinanceiro` = Não**) → o **item** guarda `NumeroContrato`, `SequenciaItemContrato`, `NumeroVersaoContrato` e, quando o operador escolhe, `SequenciaParcPagContrato` (ex.: NF 3881617, chave 22273 → contrato 032, item 1, parcela vazia). O cabeçalho da NF não guarda o contrato.
3. A NF gera o **título real** (`Projecao` = Não, `ModuloOrigem` Estoque, ex.: 35446) com os dados da parcela (vencimento, classe, rateio), **sem** campo de contrato — o único elo é `ChaveMovEstq`. O pagamento fica no título (24/11, movimento bancário 0020717). A projeção fica **em aberto para sempre** (nenhum CT realizado: 143 de 143 no espelho; as projeções de pedido, espécie PC, são realizadas pela NF — 3.385).

**Parcela informada na NF (amostra de 37 itens, 10/12/2026):** 29 com parcela (todas as 6 do usuário FISCAL e 23 da Viviane), 8 sem (todas da Viviane, caso a caso). Duas NFs na mesma parcela: Manuela Horta (047, duas de R$ 10.850 = a parcela; correto), Orienteme (023) e Box Brasil (049) (provável parcela trocada).

**Centro de custo:** está no contrato (`ContratoClasseRecDespChildList` → `RateioContratoChildList`: o **previsto**; 34 de 34 com rateio, 3 com dois CCs — 017, 027, 048), na projeção (cópia do contrato) e na NF/título (`MovEstqClasseRecDespChildList` → `RateioMovEstqChildList`: o **realizado**). Nome pelo `cost_centers.erp_code` (189 cadastrados; todos os CCs dos contratos existem). Mostrar o realizado e avisar quando diferir do previsto.

**Fontes no Hub:** parcelas e rateio previsto (`contratos_versao`), título real e pagamento (`fin_parcelas_pagar` por `chave_movestq`: situação `02.002`, `data_pagamento`, `valor_pago`, `numero_mov_ctrl_banc`), lista das NFs do tipo (`rastreio_nf.codigo_tipo_lanc`), nomes de CC e classe. **Falta só** o item e o rateio da NF → uma leitura `MovEstq/Load` por NF do tipo (83 até 10/12, ~30/mês). `MovEstq/Load` **já está na whitelist** do erp-proxy (usada pelo `sync-parcelas-pagar-cron`, passo B2); chave excluída responde 200 com corpo nulo (v10 daquela Edge). Nada a liberar no gateway; nunca `MovEstq/DeleteMovEstq` nem `Contrato/Delete`.

**Leitura das NFs (CT-9b, Edge `sync-contratos-cron` v2):** passo 3 da rotina de hora em hora (job 47, :40), depois da lista e do detalhe: `contratos_nf_fila` → `MovEstq/Load?codigoEmpresaFilial=1.01&chave=X&loadChild=All` (a mesma chamada, com a mesma grafia, do `sync-parcelas-pagar-cron` B2; `loadOneToOne` não muda a resposta — 22273 e 20764 vieram idênticas com e sem ele em 10/12/2026, e duas leituras da mesma NF vêm byte a byte iguais, o que dá "sem mudança" na releitura) → `contratos_nf_gravar`. Até **20 NFs por hora** (~30 novas/mês + releituras das NFs dos últimos 45 dias, uma vez a cada 20 h), 2 em paralelo; modo `"nfs"` (até 40, `max_nfs` até 200) para carga inicial e reprocesso. Corpo nulo só vira "excluída" depois de `movEstq/GetListForComponents` filtrada pela chave vir vazia (regra do `sync-parcelas-pagar-cron` v10); NF ainda na lista → falha, nada marcado. Falha → `contratos_nf_registrar_falha` (15 min / 1 h / 6 h / 24 h; 5ª estaciona). **Disjuntor:** 3 falhas seguidas param o passo na execução (o Alvo engasgado não é insistido). **Pausa só das NFs:** linha `sync_settings` `sync-contratos-nfs` com `enabled = false` (sem a linha, o passo roda); `sync-contratos` pausa tudo. O :40 já é dividido com o `sync-parcelas-pagar-cron` (job 30 às 06h40/12h40; fila de NFs dele, job 34, a cada 3 min) — por isso o lote pequeno e a carga inicial manual fora desses minutos.

**Regras da tela (CT-9c):** situação da parcela = Prevista (sem NF) · A pagar (NF com título em aberto) · Paga (títulos pagos; data = o último pagamento). Item sem parcela → deduzida pelo vencimento do título (mesmo dia; senão a única parcela livre do mês) e marcada "parcela não informada"; sem dedução possível → lista "NFs do contrato sem parcela". Avisos: vencida sem NF · parcela não informada · mais de uma NF na parcela · valor das NFs ≠ parcela · CC diferente do contrato · NF sem título no espelho. Projeção ignorada nos totais quando a parcela tem NF.

**Limites conhecidos:** o espelho do financeiro (`fin_parcelas_pagar`) relê 2×/dia (job 30, 06h40 e 12h40 BRT) e cobre vencimentos de 01/01/2026 a 31/03/2027; NF lançada com outro tipo de lançamento não liga ao contrato (casos em §8, 10/12/2026); o rateio é da NF inteira (NF com itens fora do contrato distorce o CC).

## 5. Modal de detalhe (aprovado em 04/12/2026)

**Cabeçalho:** nº + descrição; status em destaque; entidade (código, nome, CNPJ); "Prestação de Serviço" · A pagar;
"Lido do Alvo em …".

**Cartões:** Valor inicial (`ValorInicial`) · Aditivos (`ValorAditivo`) · Valor atual (`ValorAtual`) · Parcelas no
financeiro "N de M geradas" (parcelas com `ChaveDocFin`).

1. **Resumo** — vigência (início, fim, prorrogação, tipo, renovação); objeto (`Observacao`, "ver mais"); pagamento
   (`PeriodoVencimento`, `DiaBasePagamento`, `TipoVencimento`, `CodigoCondPag`, `Integracao`); cadastro
   (`CodigoUsuario`, `Data`); arquivo do contrato (nome do arquivo de `Contrato1Object.ArquivosContrato`).
2. **Itens** (`ItemContratoChildList`) — produto/serviço (código + nome), quantidade + unidade, valor unitário, valor
   atual, vigência do item.
3. **Classe e rateio** — classe (código + nome) e valor; por centro de custo: código + nome, %, valor.
4. **Parcelas** (`ParcPagContratoChildList`) — nº, competência, vencimento, valor, título no financeiro (`ChaveDocFin`
   ou "não gerado"); rodapé: soma das parcelas × valor atual. Situação de pagamento: fase 2.
5. **Aprovação e histórico** — linha do tempo (`ContratoHistStatusChildList` + `HistContratoChildList`), reprovações
   destacadas com motivo; "Aguardando aprovação de X" **só** com status `Em Espera`; nome do aprovador extraído do
   texto, com o texto original como reserva.

**Não mostrar:** `DataAprovacao`; `UserProximoAprovador` fora de `Em Espera`; status da versão e do item; períodos do
histórico de status; `ParcPagContrato.ValorSaldo`; `ValorExecutado`/`ValorReal`; `DataCotacaoMoeda` (017 vem com
04/08/**2027**); campos de caução, licitação, áreas, manutenção e Clicksign vazios.

## 6. Riscos e armadilhas (checklist para os prompts)

- 🔴 `Contrato/Delete` é **GET**: nunca na whitelist; no Laboratório de API (conexão direta, sem whitelist) um erro de
  digitação no endpoint exclui o contrato.
- 200 com objeto em branco não é sucesso (§3.2).
- `revoke … from anon` com assinatura completa em toda RPC nova.
- Teste com usuário sem `is_admin` antes de dar a tela por validada (o Pedro tem bypass).
- PLANO-PAPEIS **A5**: quem tiver **só** o papel Gestor de Contratos cai em "Acesso Restrito" na página de entrada até
  a PAP-3 sair. Conferir antes de liberar o papel a alguém.
- PLANO-PAPEIS **A1**: tabela nova nasce com RLS fechada (leitura direta só admin), nunca "allow all for authenticated".
- Deploy do erp-proxy em tarefa separada e **fora do minuto :20 entre 07h20 e 20h20 BRT nos dias úteis** (Vendas, job
  37) e fora de 02h00–02h15 BRT (varreduras de Vendas). ⚠ No CT-1 passei ao Pedro os horários antigos do PLANO-VENDAS
  (08h20 / 13h20 / 18h20); o deploy passou no teste, sem dano, mas a regra correta é esta.
- Rotina de Contratos (CT-3/CT-7) **nunca no minuto :20** (§3.8).
- Agendamento: só com ordem do Pedro.

## 7. Pendências do Pedro

| # | Pendência |
|---|---|
| P1 | **Vigência encerrada:** 11 dos 30 Ativos já passaram do fim da vigência; 8 deles têm início = fim (018, 026, 031, 035, 040, 041, 055, 057). Contrato a encerrar no Alvo ou hábito de cadastrar compra pontual como contrato de um dia? Aviso fica fora até decidir. | **Atualização 04/12/2026 (CT-5):** 6 contratos têm prorrogação ≠ final (018, 026, 028, 031, 035, 040 — nos de "um dia", a prorrogação é 1 ano depois); com o fim = prorrogação (decisão 7), os Ativos vencidos caem de **11 para 5**: 036, 038, 041, 055, 057.
| P2 | ~~Fim da vigência no filtro~~ → **resolvida 04/12/2026: data de prorrogação** (com a final como reserva) — §2 item 7. |
| P3 | **Pagamento do PJ × projeção `CT`:** as projeções vencidas ficam abertas para sempre? (Pedro: "não sei responder" — fase 2.) **🗓 Pauta da reunião de 10/12/2026.** **Conferência de 09/12/2026 (só leitura no banco, nada gravado):** as projeções `CT` **nunca são baixadas** — das 384 parcelas com `ChaveDocFin`, 137 estão em `fin_parcelas_pagar` e **todas** em `02.001` (em aberto), 0 com pagamento, 52 já vencidas. O pagamento cai em **outro título** (NF/fatura lançada pelo fiscal), **sem vínculo com o contrato**: no espelho de Despesas os 1.959 DocFin têm `NumeroContrato`, `Contrato` e `StatusContrato` vazios (ex.: parcela 1 do 017, R$ 11.250, segue em aberto; o pagamento foi no título 32977, R$ 11.250, pago em 05/10). Para contraste: as outras projeções do financeiro são baixadas (2.953 em `02.002`). **Caminho indireto (fornecedor + mês de competência + valor)** nas 63 parcelas vencidas: 29 com título de mesmo valor (23 já pagos), 5 com diferença até 5%, 20 com valor bem diferente (ex.: SPSP R$ 15.389 × R$ 19.641), 9 sem título no mês — daria um "provável pagamento" com grau de certeza, não um vínculo garantido; fraco em fornecedor com 2 contratos (Localiza, DocuSign, Box Brasil) ou com mais de um título no mês (Alegria). **A decidir na reunião:** (a) processo — o financeiro baixa/realiza a projeção `CT` ao pagar o título real (ou outra forma de ligar os dois no Alvo); (b) Hub — mostrar o "provável pagamento" na aba Parcelas do modal; (c) os dois. Nada construído até a decisão. |
| P4 | **Gatilho da integração** que gerou os DocFin do 017 em 10/09 (aprovação foi 12/08). |
| P5 | ~~Quem recebe o papel~~ → **resolvida 04/12/2026: Hugo Maffei e Mirlene** (eles validam a tela, sem `is_admin`). Atribuição pela tela Configurações › Usuários. Aceito o A5 do PLANO-PAPEIS (quem tiver só esse papel cai em "Acesso Restrito" na página inicial até a PAP-3). |
| P6 | ~~Apagar o contrato de teste 000000060~~ → **resolvida 04/12/2026**: o Pedro excluiu no Alvo; a cópia marcou "Excluído no Alvo" na rodada seguinte (§8). |
| P7 | ~~Registrar no CLAUDE.md~~ → **resolvida 04/12/2026** (ordem do Pedro): situação `02.001`, linha do módulo de Contratos (Edge, job 47, RPCs, gate, `Contrato/Delete` GET, `Load` em branco, `Default_CommandTimeout`), linha de Vendas corrigida (job 37 é de hora em hora aos :20) e janelas de deploy com os minutos :20 e :40. |
| P8 | ~~Entidade `0001851` sem nome no cache~~ → **resolvida 04/12/2026**: inserida (ANTROPIC PBC, `sql/CT-4b-entidade-0001851.sql`); 31/31 entidades dos contratos com nome. |
| P9 | **Achado de Suprimentos (não é de Contratos):** o sync de entidades (`alvoEntidadeService.ts`, `syncEntidadesAmplo`) descarta quem não tem CPF/CNPJ — `filter(e => e.Codigo && e.CPFCNPJ)` — então **fornecedor estrangeiro novo nunca entra no cache** (ANTROPIC PBC, cadastrada em 03/07/2026, ficou de fora apesar do cache atualizado em 03/12). A tabela aceita `cnpj` nulo e já tem 121 linhas assim (entraram antes do filtro; ex.: 0000017 P&F Áustria). Corrigir é tarefa própria do módulo de Suprimentos (PLANO-PEDIDOS), com conferência de quem usa `cnpj` do cache. |
| P10 | **🗓 Pauta da reunião de 10/12/2026 — contrato 026 (E. S. Garcia):** as 16 parcelas apontam para **a mesma** `ChaveDocFin` (32100). Parece cadastro/integração errado no Alvo; conferir com quem lançou. (Achado de 09/12/2026.) |
| P11 | **🗓 Pauta da reunião de 10/12/2026 — parcelas sem título no financeiro:** os contratos **034** (Martinez & Goraib), **035** (Parlare), **039** (G4) e **044** (Socialmed) têm as parcelas sem `ChaveDocFin` (42 parcelas). Falta a integração com o financeiro ou é proposital? (Achado de 09/12/2026.) |
| P12 | **Documentação (não é pauta da reunião):** os títulos a pagar usam `02.001` = DOCUMENTO A PAGAR EM ABERTO, `02.002` = DOCUMENTO PAGO, `02.007` = DOCUMENTOS AGRUPADOS (medido em `fin_parcelas_pagar`, 09/12/2026). O CLAUDE.md descreve o `02.001` como "projeção em aberto"; na verdade vale para **qualquer** título a pagar em aberto (1.374 não-projeções também estão nele). Corrigir o CLAUDE.md na próxima mexida, com ordem do Pedro. |

### 7.1 Pauta da reunião de 10/12/2026, 14h

Reunião convocada pelo Pedro por e-mail em 08/12 (Bruno, Hugo, Mirlene e Elisangela; Flavio em cópia), para discutir o módulo de contratos com as duas planilhas do CT-8 e do CT-8b.
Pauta completa (doc compartilhável): [Pauta — Reunião do Módulo de Contratos](https://claude.ai/artifact/6XxonVrAnyszA4Cz7TVWBo).

| # | Tópico | Origem | O que sair decidido |
|---|---|---|---|
| 1 | Validar a tela Contratos › Lista de Contratos com o login do Hugo ou da Mirlene (sem `is_admin`) | CT-6 | Teste feito ou não |
| 2 | Levantamento 1: 35 contratos / 30 fornecedores; 127 recorrentes (82% do gasto), só 19 com contrato | CT-8 | Quais recorrentes ganham contrato (maiores de serviço: DHL, WT Viagens, Medlab, Alfacont, Bradesco Saúde, VR, Renato Agreli, J V de Brito, Localiza Fleet); se fornecedor de material entra no módulo |
| 3 | Levantamento 2: pedidos cobrem ~65% do faturado; 11 fornecedores com contrato sem pedido em jan–nov; 4 pararam de emitir pedido | CT-8b | Se fornecedor com contrato continua precisando de pedido; conferir Telefônica, Localiza, G4, SPSP, Maria Tereza, BlueIT, Alegria |
| 4 | Pagamento das parcelas: projeção `CT` nunca baixada; pagamento em outro título sem vínculo | P3 | Processo (financeiro baixa a projeção) × Hub ("provável pagamento") × os dois |
| 5 | Cadastro no Alvo: vigências encerradas (036, 038, 041, 055, 057), 026 com chave única, 034/035/039/044 sem título no financeiro | P1, P10, P11 | Responsável por corrigir |
| 6 | E-mails da Mirlene: contrato por produtos (07/12 — tipo de lançamento pedido ao Valdir; teste sugerido com a Biocollagen) e alerta de saldo da IT4You (04/12 — contrato 000000010 da Bio, AQN Innovation, 100% consumido) | e-mails | Fazer o teste com a Biocollagen; se o monitor de saldo pode valer para a P&F (depende do consumo registrado, hoje zerado) |

Resultado da reunião: **a registrar** (decisões e responsáveis no diário, §8).

## 8. Diário

| Data | Prompt | Registro |
|---|---|---|
| 2026-12-04 | CT-0 | Descoberta só de leitura direto no Alvo (`pef.it4you.inf.br`): swagger (14 rotas `Contrato`), `Load` do 000000060 (teste do Pedro, Proposta) e do 000000017 (Ativo), sondagem de número inexistente (0000000000 e 058 → objeto em branco), 12 `DocFin/Load` (31859–31870), `GetListForComponents` (36 contratos). Captura de Insert/Update da tela enviada pelo Pedro. Nada gravado no Alvo nem no Hub. Decisões do Pedro na §2; modal aprovado na §5. |
| 2026-12-04 | CT-1 | Pedro acrescentou `"Contrato/Load"` e `"Contrato/GetListForComponents"` em `ALLOWED_ENDPOINTS` (`erp-proxy/src/routes/alvo.ts`), à mão, e o Render publicou o commit `3c529ce`. Teste pelo console do Hub, via `/alvo/passthrough` com o JWT do Pedro: **Load** do 000000017 → 200, `Numero` 000000017, `Ativo`, 12 parcelas; **lista** → 200, 36 linhas, primeiro 000000060; **canário** `DocFin/Load` 31859 → 200, `000000017-1` (o que já estava liberado continua funcionando). Nada de escrita liberado. |
| 2026-12-04 | CT-2 | **Scripts escritos e testados; nada aplicado no Supabase.** Pré-voo só de leitura no banco: `compras_pedidos` = 2.621, `nf_saida` = 2.386 (projeto confirmado pelo conteúdo); nenhum objeto `contrat*` (só a função `rh_agente_rotulo_contrato`, sem conflito); CHECK de `sync_runs` com **16** tipos (`envio_aprovacao` entrou depois do VND-4); `sync_settings` com `job_name` único e `enabled` default true; job 37 de Vendas de hora em hora aos :20. Alvo: `Load` do 017 idêntico em 3 leituras e lista de 36 idêntica em 2 ⇒ hash do JSON inteiro; às 12h19–12h20 BRT o Alvo respondeu `Default_CommandTimeout` (§3.8). Arquivos: `sql/CT-2-contratos.sql`, `-verificar.sql`, `-rollback.sql`, `-teste-ambiente.sql`, `-teste-local.sql`. **Teste em Postgres 16 local** com papéis e default privileges do Supabase reproduzidos e as amostras reais do Alvo: conferência 14/14; funcionais T1–T14 OK (lista 36 novos; 2ª lista 36 iguais; Load 017 grava versão 1 com descrição/objeto/cadastro e 12 parcelas no payload; mesmo Load = sem mudança; lista depois do Load não apaga a descrição; `Default_CommandTimeout` recusado com cópia intacta; falha → 15 min e zera na leitura boa; Load em branco de contrato na lista recusado; detalhe de outro contrato recusado; lista vazia e lista com 10/36 recusadas; 060 fora da lista + Load em branco ⇒ `excluido_no_alvo`; volta na lista desfaz; `p_aceitar_ausencias` marca sem excluir; 5ª falha ⇒ estacionado); acesso: anon e authenticated sem admin barrados (tabela, RPCs e auxiliares), admin lê 36; rollback recusa com execução `contratos` em `sync_runs` e, sem ela, volta o CHECK às 16 entradas originais (texto idêntico) e remove tudo; aplicar recusa com CHECK diferente e por cima de aplicação anterior, sem deixar nada. Aguardando OK do Pedro para aplicar (`apply_migration`, uma transação). |
| 2026-12-04 | CT-2 (aplicação) | Ordem do Pedro ("pode aplicar o CT-2"). Pré-voo às 13h18 BRT: `compras_pedidos` = 2.621, `nf_saida` = 2.386, 0 objetos `contrat*`, sem linha `sync-contratos`, CHECK de `sync_runs` idêntico ao lido. **Esperei a rodada de Vendas das 13h20** fechar (`sync_runs` nf_saida 16:20:00 → 16:21:04 UTC, 0 erros) e apliquei às 13h26 BRT, `apply_migration` `ct_2_contratos` = `sql/CT-2-contratos.sql` sem alteração, uma transação → sucesso. `sql/CT-2-contratos-verificar.sql` em produção: **14/14 OK** (2 tabelas com RLS, 2 policies só de admin, anon sem leitura, authenticated sem escrita, 6 funções, 0 executáveis por anon/authenticated, 3 RPCs `SECURITY DEFINER` para service_role, CHECK com 17 tipos mantendo `nf_saida`/`envio_aprovacao`, linha `sync-contratos`, espelho com 0 contratos). Rollback disponível: `sql/CT-2-contratos-rollback.sql`. |
| 2026-12-04 | CT-3 | Ordem do Pedro ("pode começar o CT-3"). Edge `sync-contratos-cron` escrita no molde da `sync-nf-saida-cron` (§4.1.2): `index.ts`, `logica.ts`, `logica.test.ts`, entrada no `config.toml`. Deno 2.9.6 instalado no container (via npm) — a suíte do `sync-nf-saida-cron` passou (18/18) antes, provando o ambiente. **`logica.test.ts`: 16/16.** `deno check index.ts` sem erros. **Integração** no Postgres local com o CT-2 aplicado, como `service_role`, chamando as RPCs com os nomes de parâmetro reais e as respostas reais do Alvo: R1 carga 36 (35 gravados; 059 com timeout → erro, espera de 15 min, sem exclusão; 017 com descrição); R2 nada mudou (36 iguais, fila vazia); R3 060 fora da lista + em branco ⇒ `excluido_no_alvo`; R4 lista truncada (10/36) recusada pelo anti-wipe, nada marcado. Lido em produção (só leitura): `call_sync_nf_saida_cron(text, jsonb)` é `SECURITY DEFINER`, usa `sync_compras_cron_secret` do Vault e **não** é executável por anon — molde para a de Contratos. **Nada deployado.** |
| 2026-12-04 | CT-3 (deploy) | Ordem do Pedro ("pode fazer o deploy (b)"). Conector **Financial_Supabase** (projeto confirmado pela lista de Edges: `sync-nf-saida-cron`, `sync-reqmat`…; `sync-contratos-cron` ainda não existia). `deploy_edge_function` com `index.ts` + `logica.ts` (sem o arquivo de testes; o repo não tem `deno.json`), `verify_jwt = false` → **`sync-contratos-cron` v1, ACTIVE** (id `f1f26fba-1fa1-40fb-96c0-be2d75b9483f`). `get_edge_function`: código igual ao do repositório (carimbo `v1-2026-12-04`). **Sonda sem segredo** (pg_net, request 48124): **401 "Não autorizado"**; depois dela, 0 execuções `contratos` em `sync_runs` e 0 contratos no espelho — nada foi tocado. A Edge **não foi executada**: a 1ª execução é o CT-4. |
| 2026-12-04 | CT-4 | Ordem do Pedro ("pode seguir com o CT-4"). Pré-voo: `compras_pedidos` = 2.621; segredo `sync_compras_cron_secret` no Vault (só contado, valor não lido); ACL da `call_sync_nf_saida_cron` = EXECUTE só para `service_role` e `postgres`. **`ct_4_call_sync_contratos`** aplicada (`sql/CT-4-call-sync-contratos.sql`; rollback `-rollback.sql`): `call_sync_contratos_cron(text, jsonb)`, `SECURITY DEFINER`, mesma ACL da de Vendas (anon e authenticated **sem** EXECUTE). **Execução 1** (13h57 BRT, `modo: lista`, request 48126): HTTP 200, 1 pág., **36 novos**, 12 s, 0 erros. **Execução 2** (13h58, `modo: detalhe`, request 48127): HTTP 200, **36 lidos = 36 versões novas**, 0 falhas, 18 s (pelo gateway o `Load` levou ~0,5 s, contra 2–9 s nas leituras diretas da manhã). **Execução 3** (14h01, rotina, request 48132; o `pg_net` levou 42 s para pegar o pedido): HTTP 200, 9 s, **lista 36 iguais, 0 relidos, 0 versões novas** — hash estável em produção. **Conferência:** números e status da cópia idênticos, contrato a contrato, aos da lista do Alvo lida às 12h49 (36; 30 Ativo, 4 Proposta, 1 Em Espera, 1 Cancelado; lacunas 037, 042, 043, 046, 053, 054, 056, 058); 017 igual ao `Load` direto (Ativo, descrição, objeto, 04/08/2026, vigência 01/07/2026–30/06/2027, R$ 135.000, MIRLENE.OLIVEIRA, Aditivo, cond. 0000019, dia 11, 12 parcelas com DocFin 31859–31870, 9 status e 10 históricos). **Cadastros do Hub:** 7 produtos, 23 classes e 15 centros de custo, todos com nome; **1 de 31 entidades sem nome no cache** (`0001851`, contrato 048 → P8). Nada agendado. |
| 2026-12-04 | CT-4b | Decisões do Pedro: P2 → **data de prorrogação** no filtro de vigência; P8 → **atualizar o cache de entidades**. Causa da falta: `syncEntidadesAmplo` descarta entidade sem CPF/CNPJ (fornecedor estrangeiro) — registrada como P9 para Suprimentos, sem mexer no código. `Entidade/Load?codigo=0001851` (Alvo, leitura): ANTROPIC PBC, status 01, categoria 002, sem CNPJ, cadastrada em 03/07/2026. Tabela: `cnpj` opcional, único só `codigo_entidade`, 121 linhas já sem CNPJ. Inserida **uma linha** com o mesmo mapeamento de `mapEntidadeToRecord` (sem uf/município), `e_fornecedor = true`, `on conflict do nothing`, guarda de projeto (`compras_pedidos` = 2.622) na mesma instrução → cache 2.292 → **2.293**; **31/31** entidades dos contratos com nome. Comando e rollback em `sql/CT-4b-entidade-0001851.sql`. |
| 2026-12-04 | CT-5 | Ordem do Pedro ("pode começar o CT-5"). Lido em produção (só leitura): estrutura de `hub_permissions`/`hub_roles`/`hub_role_permissions`/`hub_user_roles` (este com gatilho de auditoria e `role_id` ON DELETE RESTRICT), definições de `_is_admin`, `user_has_permission` e `auth.uid()`; chaves de nome únicas (produtos 3.198/3.198, classes 269/269, CC 189/189); nada `contratos` em papéis/permissões; 78 usuários sem `is_admin`. Scripts: `sql/CT-5-contratos-tela.sql`, `-verificar`, `-rollback`, `-teste-sem-admin` (produção, desfeito por exceção), `-teste-ambiente`, `-teste-local`. **Teste local** (Postgres 16, definições reais de permissão, cópia carregada com o JSON real do Alvo): conferência 10/10; acesso A1–A5 (anon barrado; comum sem papel → 42501 em lista e detalhe, filtro interno fechado, tabela direta 0 linhas; com papel → 36, do 060 ao 017; papel revogado → 42501; admin lê); filtros F1–F9 iguais aos calculados da lista do Alvo (nov/2026 por data = 12; vigentes em dez/2026 com fim = prorrogação = 31; Proposta = 4; busca por número, nome, CNPJ, descrição; base/período inválidos → 22023); detalhe D1–D5 (017 completo com nomes, 12 parcelas 31859…, soma = valor atual, PDF anexado, **nenhum campo proibido**; linha do tempo 19 eventos com 4 aprovações e 2 reprovações com pessoa e motivo; 060 com produto sem nome = só código; 059 sem detalhe lido não quebra; id inexistente = null); rollback para com atribuição do papel e, sem ela, remove tudo sem tocar em Vendas; reaplicar 10/10; aplicar por cima recusado. **Erro meu no 1º teste:** busquei o id do contrato já como usuário comum — a RLS devolveu nada e a função respondeu null; corrigido no teste (a tela recebe os ids da própria lista). Achado para P1: com fim = prorrogação, Ativos vencidos 11 → 5. **Nada aplicado em produção.** |
| 2026-12-04 | CT-5 (aplicação) | Ordem do Pedro ("pode aplicar o CT-5"). Pré-voo: `compras_pedidos` = 2.622, 36 contratos, 0 funções do CT-5, sem permissão/papel `contratos`, 23 papéis no Hub. `apply_migration` **`ct_5_contratos_tela`** = `sql/CT-5-contratos-tela.sql` sem alteração → sucesso (14h24 BRT; o script não toca `sync_runs`, Alvo nem Vendas). `-verificar` em produção: **10/10**. **Teste com usuário real sem `is_admin`** (`sql/CT-5-contratos-tela-teste-sem-admin.sql`, desfeito por exceção): sem o papel → `42501 Sem permissão para Contratos`; com o papel (atribuição temporária) → total 36, do 000000060 ao 000000017, 30 Ativos; detalhe do 017 com 12 parcelas, 19 eventos na linha do tempo e entidade com nome. Depois: 0 atribuições do papel `gestor_contratos` e 0 linhas do teste em `hub_user_roles` — nada ficou gravado. Papel **sem ninguém** até a decisão P5. |
| 2026-12-04 | CT-6 | Decisões do Pedro: P5 → **Hugo Maffei e Mirlene**; A5 aceito; código **direto no `main`**. `git fetch` do `main`: nada novo desde a base do branch. Tela escrita no molde de Vendas (VND-7) — arquivos na §4.4.1. Verificação: `tsc --noEmit -p tsconfig.app.json` saída 0 sem mensagens; ESLint 0 erro nos 4 arquivos novos e, nos alterados, os mesmos números do HEAD (AppSidebar 18, sidebar-ordem 2 — pré-existentes); `vitest` **39 arquivos, 354 testes, todos ok** (4 novos da tela; sidebar com a ordem nova); `bun run build` limpo. Não houve conferência visual em navegador (a tela exige login): a validação visual fica com o Hugo/Mirlene no app depois do Publish. |
| 2026-12-04 | CT-7 | Ordem do Pedro ("pode ligar o CT-7 de hora em hora aos :40"). Lidos os jobs ativos: no :40 só o job 30 (`sync-parcelas-pagar-diario`, `40 9,15` UTC) — **sobrepõe 1×/dia, às 12h40 BRT**; aceito (rotina leve; falha do Alvo vira nova tentativa). `apply_migration` **`ct_7_agendamento`** (`sql/CT-7-agendamento.sql`; rollback `-rollback.sql`): `cron.schedule` → **job 47** `sync-contratos-horario`, `40 10-22 * * 1-5`, ativo, `select public.call_sync_contratos_cron('pg_cron')`; `sync_settings.schedule_cron` da `sync-contratos` atualizado. Primeira execução automática: 15h40 BRT. |
| 2026-12-04 | CT-6 (papel) | Ordem do Pedro ("pode atribuir o papel ao Hugo e à Mirlene"). Lida a `hub_assign_role` (gate admin + insert em `hub_user_roles` se o papel não estiver ativo); pelo conector não há `auth.uid()`, então foi feito **o mesmo insert**, com `atribuido_por` = Pedro (admin que ordenou) e motivo dizendo que o Claude executou. Usuários (profiles, ativos, existem em `auth.users`, sem `is_admin`): **Hugo** `hugo.maffei@` e **Mirlene** `mirlene.oliveira@`. Resultado (15h37 BRT): `user_has_permission(…, 'contratos.access')` = true para os dois; papéis ativos Mirlene 4 → 5 e Hugo 7 → 8 (só o novo). Ambos têm papéis de Compras ⇒ não caem no "Acesso Restrito" da página inicial (A5). Falta: Publish no Lovable e o teste deles na tela. |
| 2026-12-04 | CT-7 (1ª execução) | **1ª execução automática OK:** job 47 disparou às 15h40min00s BRT (`cron.job_run_details`: succeeded); `sync_runs` 15h40min01s, origem `pg_cron`, 6,8 s, 0 erros: lista 36 iguais, 0 relidos, fila 0. Agendamento validado. |
| 2026-12-04 | CT-7 (exclusão comprovada) | O Pedro excluiu o 000000060 no Alvo. Rodada manual às 16h14 BRT (fora do :18–:24), 12 s, 0 erros: lista com **35** (fora da lista 1) → `Load` do 060 em branco → **`excluido_no_alvo`** às 16h14min11s (`fora_da_lista_desde` e `ausente_desde` gravados; o contrato continua na cópia, marcado). Na mesma rodada, **000000051** mudou no Alvo — Proposta → **Em Espera** (histórico, próximo aprovador e item) — e virou a versão 2, com a versão 1 preservada. Cópia: 35 no Alvo + 1 excluído. |
| 2026-12-04 | CT-6 (Publish) + P7 | O Pedro publicou no Lovable. P7: CLAUDE.md atualizado — situação `02.001`; linha do módulo de Contratos; linha de Vendas corrigida ("cron 37, 3×/dia útil" → de hora em hora aos :20, conferido em `cron.job`); janelas de deploy do gateway com :20 (Vendas) e :40 (Contratos) e o aviso de conferir o `cron.job` antes de dar horário (foi o texto envelhecido do PLANO-VENDAS que me fez passar horário errado no CT-1). Falta: teste do Hugo ou da Mirlene na tela publicada. |
| 2026-12-08 | CT-8 | Pedido do Pedro: quantos contratos temos (de quais fornecedores) e quais fornecedores são recorrentes nos últimos 12 meses, por subtotal. **Só leitura, nada gravado.** Pré-voo: `compras_pedidos` = 2.633. **Contratos:** 35 no Alvo (30 Ativos, 2 Em Espera — 051 BlueIT, 059 Telefônica —, 2 Proposta — 045 Carnelossi, 052 Performance Ocupacional —, 1 Cancelado — 019 CIEE) + o 060 excluído (teste do Pedro, fornecedora Biocollagen); 30 fornecedores; valor atual dos Ativos R$ 2.759.652,91 (vigência inteira, não anual); o primeiro contrato (017) é de 04/08/2026. **Gasto:** `fin_parcelas_pagar`, competência dez/2025–nov/2026, só `e_fornecedor`, sem projeção (inclusive parcelas CT), sem título ausente no Alvo, sem impostos/guias, provisão, empréstimo/juros, cartão, reembolso e órgão público; moeda estrangeira pela cotação do título; matriz e filiais somadas pela raiz do CNPJ. Total R$ 28.475.415,17 em 643 fornecedores. **Recorrente = título em ≥ 6 dos 12 meses:** 127 fornecedores, R$ 23.369.412,42 (82%); **19 com contrato** (R$ 2,07 mi) e **108 sem** (R$ 21,30 mi) — os 10 maiores sem contrato somam R$ 16,27 mi (Biocollagen 6,83 mi; DHL 3,71 mi; WT Viagens 1,67 mi; Fast Parts 1,24 mi; Medlab 0,59 mi; Microlumen 0,46 mi; Alfacont 0,46 mi; Bradesco Saúde 0,45 mi; Renato Agreli 0,43 mi; VR 0,42 mi). Ocasionais (3–5 meses): 84, R$ 1,87 mi, 4 com contrato. 7 fornecedores com contrato tiveram título em menos de 3 meses (IBBIC, G4, Manuela Horta, Orienteme, Socialmed, Vanessa; RRL sem título nenhum na janela). ⚠️ dez/2025 incompleto (o espelho só tem vencimento ≥ 01/01/2026: R$ 1,41 mi × ~R$ 2,4 mi/mês) — fornecedor mensal aparece com 11 meses. Consulta salva em `sql/CT-8-levantamento-fornecedores.sql` (conferida em produção: 127 linhas, mesma soma); planilha entregue ao Pedro na conversa (Resumo, Recorrentes, Ocasionais, Contratos, Mês a mês). |
| 2026-12-08 | CT-8b | Pedido do Pedro: só os fornecedores que já têm contrato, pedidos de 2026 mês a mês e total, comparando com o valor mensal do contrato e a soma de 2026 ("contrato 10.000/mês, pedidos 11.000/mês = 1.000 a mais"). **Só leitura, nada gravado.** **Contrato:** 34 contratos (sem o 019 Cancelado e o 060 excluído), 30 fornecedores pela raiz do CNPJ; valor mensal = parcela típica (mediana de `ParcPagContratoChildList.Valor` da versão mais recente); 045 sem parcelas = valor ÷ 12; 036 parcela única = pontual; 026 tem 16 parcelas desiguais (típica R$ 27.380). **Pedidos:** `compras_pedidos` aprovados, sem cancelado/excluído; **cada pedido distribuído pelo vencimento das parcelas** (jsonb `parcelas`: `valor`, `vencimento`) — medido: pedido de serviço cobre vários meses (anual em 12 parcelas; E. S. Garcia criou 8 pedidos de R$ 36.072,50 em 13/01, um por mês), então pela data do pedido o mês sairia distorcido; moeda pelo `codigo_ind_economico` (US$ × `valor_cambio`; nulo = R$, regra do `moedaPedido.ts`); só a ANTROPIC tem pedido em US$. **Período jan–nov/2026** (11 meses fechados; dez em aberto, à parte). **Resultado:** contratos R$ 256.368,50/mês; pedidos R$ 1.442.128 (R$ 131.103/mês, −R$ 125.266/mês); títulos faturados R$ 2.234.023 (R$ 203.093/mês, −R$ 53.275/mês) — **os pedidos cobrem só ~65% do que esses fornecedores faturaram**. 11 fornecedores sem pedido em jan–nov (Manuela Horta, Parlare, Maria Tereza, Socialmed, Orienteme, Gonzaga e Cecchi, Box Brasil, Telefônica, RRL, CIEE, Vanessa); pararam de emitir pedido no meio do ano: Alsco (último 30/06), Martinez (mai), SPSP (01/09) e os honorários da E. S. Garcia (depois de jul; o pedido 0004463, R$ 226 mil, está Cancelado Parcial e não aprovado). Onde o pedido acompanha: Unimed bate desde set (nov R$ 47.202 × contrato R$ 47.165); Carnelossi bate (R$ 12.500); pedidos acima do contrato em Localiza (R$ 16,2 mil × R$ 12,3 mil desde set — 3 carros nos pedidos, 2 contratos), G4 (R$ 17,1 mil × R$ 9.818), BlueIT (backup + firewall × só firewall) e Alegria (café × locação). Consulta `sql/CT-8b-contratos-x-pedidos-2026.sql` conferida em produção (30 linhas, mesmos totais); planilha entregue na conversa (Resumo, Mês a mês, Pedidos, Como foi calculado). |
| 2026-12-09 | Conferência (pagamento das parcelas) | Pergunta do Pedro: dá para buscar os pagamentos das parcelas a partir do título no financeiro (aba Parcelas do modal)? **Só leitura no banco, nada gravado, Alvo não consultado.** Pela chave: sim, mas sempre "em aberto" — a projeção `CT` nunca é baixada e o título pago (NF/fatura) não tem vínculo com o contrato. Pelo cruzamento fornecedor + competência + valor: viável como "provável pagamento" (29 de 63 parcelas vencidas com valor igual). Registrado como pauta da reunião de 10/12 em **P3** (atualizado), **P10** (026 com chave única), **P11** (034/035/039/044 sem título no financeiro); **P12** (código de situação no CLAUDE.md) fica como nota de documentação. |
| 2026-12-09 | Pauta da reunião | Pauta da reunião de 10/12, 14h, montada a pedido do Pedro como doc compartilhável ([Pauta — Reunião do Módulo de Contratos](https://claude.ai/artifact/6XxonVrAnyszA4Cz7TVWBo)) e registrada na §7.1. Lidos os dois e-mails da Mirlene na caixa do Pedro (só leitura): "MODULO CONTRATO POR PRODUTOS" (07/12 — pediu ao Valdir um tipo de lançamento para produtos no módulo de contrato; Bruno confere; teste sugerido com a Biocollagen, das notas até a programação de pagamento) e "SALDO DE CONTRATOS BioCollagen" (04/12 — alerta automático da IT4You: contrato 000000010 da Bio, AQN Innovation, R$ 7.706,90, 100% consumido; pediu abertura de um novo). Achado para a P3: na Bio o Alvo registra o consumo por contrato; na P&F `ValorExecutado` está zerado em todos. |
| 2026-12-10 | CT-9 (desenho) | Ordem do Pedro ("pode registrar o CT-9 e começar pelo banco"). Pesquisa só de leitura (swagger do Alvo + banco + leituras no Alvo fora do :20/:40): o vínculo NF → contrato existe no **item** da NF (tipo E0000238 "ENTRADA POR CONTRATO"); o título real não guarda o contrato (só `ChaveMovEstq`); a projeção `CT` nunca é realizada porque o tipo tem `ContratoIntegraFinanceiro` = Não. Caminho dos três documentos provado no 032 (DocFin 32704 projeção · MovEstq 22273 NF 3881617 · DocFin 35446 pago em 24/11). Amostra de 37 itens: 29 com parcela informada, 8 sem. NFs de fornecedor com contrato Ativo lançadas com outro tipo (a corrigir): Unimed NFS-e 1634898 (23/11, R$ 47.202,17) e 1736132 (03/12, R$ 47.030,55), Socialmed NFS-e 1 (24/11, R$ 2.500) — E0000091; BlueIT 3139/3570 e Antropic 0001 lançadas antes da aprovação final. Centro de custo pesquisado (§4.5). `MovEstq/Load` já liberado no erp-proxy. Desenho em §4.5. |
| 2026-12-10 | CT-9a (teste local) | `sql/CT-9a-execucao.sql` (+ `-verificar` 11 itens, `-rollback`, `-teste-ambiente`, `-teste-local`). Cria `contratos_nf` (NF lida: cabeçalho, rateio realizado, parcelas da NF, payload, fila/falha/ausência) e `contratos_nf_item` (itens ligados a contrato, parcela informada ou vazia); RPCs da Edge só para service_role (`contratos_nf_fila`, `contratos_nf_gravar`, `contratos_nf_registrar_falha`) e `contrato_execucao(uuid)` para a tela (gate admin ou `contratos.access`, `revoke … from anon`). Nada em objetos existentes. **Teste local em Postgres 16 com respostas reais do Alvo** (6 contratos, 37 NFs "ENTRADA POR CONTRATO", títulos do Hub): **14/14** — gravação (nova/sem mudança, recusa de NF trocada e de envelope de erro, corpo nulo marca excluída sem apagar, régua de falhas, fila nova/releitura), acesso (anon fora; sem papel 42501; com papel lê) e conteúdo: 032 p1 paga 06/10, p2 vencida sem NF, p3 paga 24/11 pela NF 3881617 **deduzida pelo vencimento** (movimento 0020717, ADMINISTRATIVO); 017 NF 18 sem parcela e dezembro com 2 parcelas → lista "sem parcela" (não chuta); 021 p4 e 029 p4 deduzidas (mês / dia); 047 duas NFs somando a parcela; 049 paga em parte + valor diferente; aviso de CC diferente. Conferência 11/11 e rollback testados localmente. Push do branch recusado pelo GitHub (403) desde 10/12 à tarde — commits locais aguardando acesso. |
| 2026-12-10 | CT-9a (aplicação) | Ordem do Pedro ("pode aplicar o CT-9a e jogar no main"). Pré-voo às 17h34 BRT (fora do :20/:40): `compras_pedidos` = 2.666, `nf_saida` = 2.394, 36 contratos, 83 NFs E0000238 em `rastreio_nf` (projeto confirmado pelo conteúdo); 0 objetos do CT-9a; `contrato_detalhe` presente. `apply_migration` **`ct_9a_execucao`** = `sql/CT-9a-execucao.sql` sem alteração → sucesso. `-verificar` em produção: **11/11**. md5 do corpo das 4 funções idêntico ao do teste local. `contratos_nf_fila(200)` = **81 NFs "nova"** (83 − 2 marcadas "não encontrada" no `rastreio_nf`). Tabelas vazias até o CT-9b; a tela não muda até o CT-9c. Rollback: `sql/CT-9a-execucao-rollback.sql`. |
| 2026-12-10 | CT-9b (código e testes) | Ordem do Pedro ("pode seguir com o CT-9b"). Lido em produção (só leitura): Edge `sync-contratos-cron` publicada = v1, igual ao repositório; job 47 `40 10-22 * * 1-5` chama `call_sync_contratos_cron(text, jsonb)` (pg_net, timeout 150 s); `sync-contratos` ligado; últimas rotinas sem erro (~7 s); `contratos_nf` vazia, fila 81. Leitura direta no Alvo às 17h55 (fora do :20/:40): `MovEstq/Load` só com `loadChild=All` traz item com contrato/parcela, rateio e parcelas da NF iguais à leitura com `loadOneToOne=All` (22273, 20764 — JSON idêntico). **Edge v2** (`index.ts`, `logica.ts`): passo 3 "NFs" na rotina (até 20) e modo `"nfs"` (até 40); desenho em §4.5. **`logica.test.ts`: 28/28** (16 antigos + 12 das NFs: grafia dos endpoints, classificação da resposta, novas/sem mudança/alterada, corpo nulo confirmado pela lista, confirmação que falha, timeout/NF trocada/403 sem gravar, erro do banco, disjuntor, watchdog, `max_nfs` 0 e fila com erro, no máximo 2 em paralelo, resumo). `deno check` limpo; `deno lint` só com os mesmos tipos de aviso que o arquivo já tinha (`no-explicit-any`, `require-await`). **Integração local** (Postgres 16 com CT-2 + CT-5 + CT-9a, lógica da Edge chamando as RPCs reais como `service_role`, com os mesmos nomes de parâmetro do `criarBanco`, e as 37 respostas reais do Alvo + 3 casos forçados): rodada 1 = 37 novas, 37 itens de contrato, 8 sem parcela, 1 excluída (nulo + lista vazia), 2 falhas em espera (timeout; nulo com NF na lista), NF de outro tipo e NF "não encontrada" no rastreio fora da fila; rodada 2 logo depois = fila vazia; rodada 3 "21 h depois" = 32 releituras (as dos últimos 45 dias) sem mudança, excluída confirmada de novo, falhas na 2ª espera (1 h); com os dados gravados por este caminho, `CT-9a-execucao-teste-local.sql` deu **14/14** (032 p3 paga 24/11 pela NF 3881617 etc.). `bun run build` ok. **Nada publicado.** |
| 2026-12-11 | CT-9b (publicação) | Ordem do Pedro (respondeu "Ok" à pergunta "posso publicar a v2, rodar a carga inicial das 81 NFs e, se a conferência bater, levar o commit para o main?", repassada por outra sessão dele). Pré-voo às 08h07 BRT (sexta, fora do :20/:40): `compras_pedidos` = 2.667, `nf_saida` = 2.394, 36 contratos, `contratos_nf` vazia, fila 81, Edge publicada = v1, `sync-contratos` ligado, `main` = `ed652a2` sem commits do Lovable. **`deploy_edge_function`** `index.ts` + `logica.ts` (sem o arquivo de testes), `verify_jwt = false` → **`sync-contratos-cron` versão 2, ACTIVE** (08h09). **Carga inicial** por `call_sync_contratos_cron('manual_admin', '{"modo":"nfs","max_nfs":41}')`: execução 1 (08h10m08) = **41 de 41 novas, 0 falhas, 21,9 s**; execução 2 (08h10m37) = **40 de 40 novas, 0 falhas, 21,7 s**; carimbo `edge v2-2026-12-10` nas duas; fila depois = 0. **Conferência:** 81 NFs `lida`, 81 itens de contrato (1 por NF), todas com rateio e parcelas da NF, todas do tipo E0000238, lançadas de 13/08 a 10/12/2026 (FISCAL 22, Viviane 59); **22 itens sem parcela informada** (27%: Viviane 21, FISCAL 1 — as 8 da amostra de 10/12 estão entre elas); 26 contratos com NF, nenhum contrato fora do espelho; payloads 770 kB. As **37 NFs da amostra testada localmente estão em produção com o JSON idêntico** (`payload_hash` igual nas 37). NF 22273 = NF 3881617, contrato 032, item 1, parcela vazia, R$ 662, CC 00010.00002.00001 100%, vencimento 30/11, Viviane, 16/11 — igual ao Alvo. **`contrato_execucao` em produção** (bloco com `set local role authenticated` e o login do Pedro, desfeito por exceção; meu 1º teste usou o `id` do perfil em vez do `user_id` e a trava recusou com 42501, como deve): **032** = p1 paga 06/10 (NF 10932, informada, mov. 0019375) · p2 paga 10/11 (NF 11236, informada, mov. 0020349 — no teste local era "vencida sem NF" porque essa NF não estava na amostra) · p3 paga 24/11 (NF 3881617, deduzida pelo vencimento, mov. 0020717, aviso "parcela não informada") · p4 prevista 30/12; resumo 12 parcelas, 3 pagas, R$ 2.016,22 pagos (3 × 662 = 1.986 — diferença de R$ 30,22 a olhar no CT-9c: juros/multa no título?). **Todos os 35 contratos vivos:** 439 parcelas — 46 pagas, 15 a pagar, 378 previstas, **21 vencidas sem NF**; R$ 389.424,51 pagos; 5 NFs sem parcela que não deu para ligar (017: 1, 020: 1, 025: 1, 031: 2); avisos: valor diferente 26, mais de uma NF 14, parcela não informada 13, CC diferente 1, NF sem título 1. Para o CT-9c: contrato **019 Cancelado** aparece com 2 "vencidas sem NF" (a tela deve tratar cancelado); "valor diferente" em 26 parcelas pede olhar caso a caso (retenções? valor variável?). Rollback: republicar a v1 (`ed652a2`) ou pausar só as NFs (`sync_settings` `sync-contratos-nfs` = false); as tabelas não aparecem em tela até o CT-9c. |
| 2026-12-11 | CT-9b (1ª rotina automática) | Job 47 às 08h40m02 BRT (`pg_cron`), já na v2: lista 36 contratos (**1 novo: 061**, Em Espera, entidade 0001672, Financeiro por Parcela, R$ 240.000) com detalhe lido (nova versão 1), **NFs 0 de 0** (fila vazia), 0 erros, 8,4 s, carimbo `edge v2-2026-12-10`; `contratos_nf` = 81 lidas; espelho 37 contratos (1 excluído no Alvo). |
| 2026-12-18 | CT-10 (registro) | Ordem do Pedro ("Registrar e mandar"), depois de perguntar se o Hub poderia criar contrato com anexo. Só leitura até aqui. **JSON-base:** o `Load` do 060 (teste do Pedro de 04/12, Proposta, Biocollagen 0000003) ficou no espelho (`contratos_versao` v1, 282 campos); a captura da tela (Insert/Update) daquele dia **não** ficou guardada em texto — só o resumo do §3.6. Cópia sem nulos conferida pelo md5 (`97a11117…`, 11.826 bytes). **Gerador** `docs/contratos/CT-10-montar-insert.py`: `Numero` "" + `GeracaoCodigoAtiva`, Proposta, **`Integracao` = Nenhum** e parcela `IntegracaoPedidoFinanceiro` = Nenhum (como 034/035/039/044 — não gera projeção `CT`), R$ 1,00, vigência 18/12/2026–18/01/2027, parcela vence 10/01/2027, sem `CodigoUsuario` (o Alvo grava o do token), `NumeroContrato` "" nas filhas (linha nova), mesmo produto/classe/CC do 060 (001.012.003 · 20.04 · 00010.00002.00003); trava: nada do 060 sobra. **Anexo do contrato, medido no espelho:** dois campos — `Arquivo` do cabeçalho → `\Contrato\{guid}\nome` (16 contratos) e `Contrato1Object.ArquivosContrato` ("Arquivo do contrato" na tela) → `\Contrato1\{guid}\nome` (30; no 064 só o nome, sem caminho). É o padrão dos outros módulos (`SavePartial` = JSON; `SaveMultiPart` = `obj` + `{UploadIdentify}#Arquivo`, já usado pelo erp-proxy em ReqComp, MovEstq e DocFin) — a rota do contrato com arquivo **não foi provada**. O Laboratório só envia JSON (`ApiTester.tsx`), então o anexo sai por captura da tela. **Nota de contrato no Alvo** (lida da 22426, CT 20 parcela 2): tipo E0000238 e, no item, `NumeroContrato`, `NumeroVersaoContrato`, `SequenciaItemContrato`, `SequenciaParcPagContrato` no lugar de `NumeroPedComp`. Nada gravado no Alvo nem no Hub. |
| 2026-12-18 | CT-10 (passo 1) | O Pedro rodou no Laboratório `POST Contrato/SavePartial?action=Insert` com o `CT-10-insert-teste.json` às 15h52 BRT (fora do :20/:40) e mandou a resposta. **Criado o 000000065**: o Alvo numerou (`GeracaoCodigoAtiva`), `NumeroContrato` "" nas filhas virou 065 em todas (item, versão, parcela, entidade, classe e rateio); Proposta; `Integracao` Nenhum e parcela `IntegracaoPedidoFinanceiro` Nenhum com `ChaveDocFin` nulo — **nenhuma projeção** em `fin_parcelas_pagar` (0 linhas `000000065%` às 15h53); `Nome`, `Observacao`, datas e valores como enviados; `FormaAjuste` = Fixa (padrão do Insert, como no 060); `CodigoUsuario` = PEDRO.SCRIGNOLI (o usuário do token do Laboratório); `Arquivo` "" e `ArquivosContrato` nulo. Uma chamada, nenhum reenvio. A cópia do Hub lê o 065 na rotina das 16h40 (aparece como Proposta na Lista de Contratos até ser apagado). |
| 2026-12-18 | CT-10 (passo 2) | O Pedro conferiu o 065 pelo `Contrato/Load` no Laboratório (igual à resposta do Insert, só o `DataHora` do item arredondado para milissegundos) e anexou um PDF pela tela do Alvo com o DevTools aberto; mandou URL, método, o `obj` e a resposta, **sem cabeçalhos** (conferido: nenhum token no arquivo). **Rota da tela:** `POST contrato/SaveMultiPart?action=Update&savePartial=true&savePartial=true` (o parâmetro vem duplicado da própria tela), multipart. **`obj` parcial (merge):** 31 chaves — `CodigoEmpresaFilial`, `Numero`, `Contrato1Object` só com `CodigoEmpresaFilial`, `Numero`, **`ArquivosContrato` = nome do arquivo** e **`UploadIdentify` = GUID gerado na tela**; filhas só com as chaves; alguns campos de controle (`GeracaoCodigoAtiva`, `ValorAtualTotal`…). **Arquivo:** parte do formulário com nome **`{UploadIdentify}#ArquivosContrato`** — o mesmo padrão `{guid}#{campo}` do erp-proxy em ReqComp/MovEstq/DocFin (lá o campo é `Arquivo`). **Resposta:** `ArquivosContrato` = `\Contrato1\021df1a2-…\<nome>.pdf` — o Alvo guarda numa pasta com **outro GUID, gerado por ele**; `UploadIdentify` volta com o da tela. 🔴 **A própria tela manda `FormaAjuste: null` no Update e o Alvo grava** (era Fixa → null; mesma armadilha do §3.6): escrita pelo Hub manda só o que muda e nunca `null`. Não provados: anexo direto no Insert (`SaveMultiPart?action=Insert` com o `obj` completo) e o campo `Arquivo` do cabeçalho (`\Contrato\…`, 16 contratos, presumivelmente `{guid}#Arquivo`). PDF usado: o boleto da Localiza 1211958 (contrato de teste, será apagado). |
| 2026-12-18 | CT-10 (passo 3 — encerrado) | O Pedro apagou o 065 pela tela do Alvo ("Apagadoo", ~16h05 BRT). Conferência no Hub às 16h07: o espelho **nunca leu o 065** (última rotina às 15h40, antes da criação às 15h52; maior contrato `no_alvo` = 064) e não há projeção `000000065%` em `fin_parcelas_pagar` ⇒ nada a limpar no Hub. A rotina das 16h40 lê a lista do Alvo sem o 065 (confirmação indireta da exclusão). O PDF enviado pode ter ficado na pasta `\Contrato1\021df1a2-…` do servidor do Alvo — sem efeito. **Resultado do CT-10:** o Hub consegue (1) criar contrato pelo `Contrato/SavePartial?action=Insert` com o JSON montado do Load e (2) anexar o "Arquivo do contrato" pelo `Contrato/SaveMultiPart?action=Update&savePartial=true` com `obj` parcial + `{UploadIdentify}#ArquivosContrato`. Próximos prompts (a decidir pelo Pedro): tela/rota do Hub para criar contrato com anexo; robô lançar NF de contrato (tipo E0000238). |
