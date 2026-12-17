# NFSE-1.25 / NFE-22 — Classe, centro de custo e itens do lançamento na etapa 3 (NFS-e e NF-e)

Preparado em 17/12/2026, a pedido do Pedro ("prepare o prompt da tela com classe e CC"), logo depois da NFSE-1.23.
Registrado nos dois planos: `PLANO-NFSE.md` (NFSE-1.25) e `PLANO-NFE.md` (NFE-22). Mesmo prompt porque as duas telas
usam o mesmo tipo de dado (`MovEstqNfse`) e a mesma montagem na RPC (`to_jsonb(r)` de `rastreio_nf`).
Numeração: a **NFSE-1.24 fica reservada para o gabarito da Conexão**, como está no prompt da 1.23.

Toda escrita (banco, push, Publish) só com OK do Pedro. Nada no Alvo, no erp-proxy ou na Edge `receber-nfe`.

---

## 1. Problema → causa → impacto → solução → risco

**Problema.** Na etapa 3 (MovEstq) do detalhe da NFS-e (`/compras/notas-servico`) e da NF-e
(`/compras/notas-fiscais`), a tela mostra espécie, tipo de lançamento, entrada, digitação, valor, nº de itens e pedido,
mas não mostra **como a nota foi classificada no Alvo**: classe de despesa, centro de custo, itens (produto, natureza,
PIS/COFINS) e quem digitou.

**Causa.** Até 17/12 o Hub não guardava esses dados. A NFSE-1.23 passou a guardá-los (`rastreio_nf_item`,
`rastreio_nf_rateio` e colunas novas de `rastreio_nf`), mas nenhuma tela lê as duas tabelas novas. As RPCs de detalhe
(`nfse_recebida_detalhe`, `nfe_recebida_detalhe`) devolvem só a linha de `rastreio_nf` em `movestq` — e, por ser
`to_jsonb(r)`, **já levam** os campos novos do cabeçalho (`codigo_usuario`, `observacao`, `qtd_anexos`, `detalhe_em`).

**Impacto.** Para saber a classe e o CC de uma nota lançada é preciso abrir o Alvo. Isso trava a conferência do
gabarito (Conexão: "MP ALMOX" → 11.08 + Almoxarifado/Expedição) e a revisão da contabilização pela tela.

**Solução.**
- **A — SQL.** Nas duas RPCs, acrescentar a `movestq` duas listas — `rateio` (classe com nome, CC com nome, %, valor)
  e `itens` — **só da chave do lançamento daquela nota** (nada além do que o detalhe da nota já expõe). Mudança
  compatível: a tela atual ignora chaves a mais.
- **B — Tela.** Componente comum `src/components/notas/ClassificacaoAlvo.tsx` na etapa 3 das duas telas.

**Riscos.**
1. `create or replace` de duas RPCs grandes (10,2 mil e 14,5 mil caracteres). Mitigação: corpo novo gerado do corpo
   atual por **substituição de um trecho que aparece uma única vez**, com trava no md5; rollback com o corpo atual
   guardado em arquivo antes de aplicar.
2. Etapa 3 mais alta. Mitigação: rateio compacto (95% dos lançamentos têm 1 ou 2 linhas) e itens recolhíveis;
   conferir a 1366 e 1680 px.
3. Dado ainda não lido: a releitura dos ~7.000 lançamentos antigos termina por volta de 18/12. Sem detalhe → aviso
   claro, nunca bloco vazio que pareça "sem classe".
4. **Livro × espelho (CLAUDE.md):** a classe mostrada é a do **lançamento no Alvo**, não a do pedido. O título do bloco
   diz isso.

## 2. Medido em 17/12/2026 (só leitura)

- Nomes de **classe**: `classes_rec_desp.codigo` → `nome` — 50 das 51 classes já gravadas no rateio (falta a 21.16:
  mostra só o código). Sem código duplicado.
- Nomes de **centro de custo**: `cost_centers.erp_code` → `name` — **40 de 40**. Sem código duplicado.
  🔴 **Não usar `rh_centros_custo`**: diverge no mesmo código (ex.: `00001.00005.00002`) e não tem `00009.00001.00001`
  — ver o aviso em `src/services/reqMatService.ts` (`listarCentrosCusto`). Pelo `codigo_estendido` dela, só 35 de 40.
- Tamanho (espelho antigo `desp_realizado_rateio`, 5.883 lançamentos): rateio com mediana 1 linha, 95% até 2,
  máximo 15; 114 lançamentos com mais de uma classe. Itens (`rastreio_nf_item`): 95% até 4, máximo 19 até agora.
- `rastreio_nf` com `status = 'ok'`: 1.538 NFS-e e 2.185 NF-e.
- Corpos atuais: `nfse_recebida_detalhe(text)` md5 `1e9270aecb74684361263996d51f4ce2`;
  `nfe_recebida_detalhe(uuid)` md5 `74fa7dda3ea7825abf1c43ac8c1beab7`. Ambas SECURITY DEFINER; ACL
  `postgres`/`authenticated`/`service_role` (sem anon). As tabelas de nomes têm RLS, mas a RPC (dona `postgres`) lê.
  O trecho-âncora `select to_jsonb(r) into v_movestq from public.rastreio_nf r` aparece **uma vez** em cada corpo.

## 3. Parte A — SQL (`NFSE-1.25-aplicar.sql` / `-verificar.sql` / `-rollback.sql`)

Nas duas funções, logo **depois** do bloco que monta `v_movestq` (`select to_jsonb(r) into v_movestq from
public.rastreio_nf r ... end if;`), entra:

```sql
  -- NFSE-1.25 / NFE-22: classe × CC e itens do lançamento (NFSE-1.23), só desta chave
  if v_movestq is not null then
    v_movestq := v_movestq || jsonb_build_object(
      'rateio', (select coalesce(jsonb_agg(jsonb_build_object(
                   'ordem_classe', x.ordem_classe, 'codigo_classe', x.codigo_classe,
                   'nome_classe', (select c.nome from public.classes_rec_desp c where c.codigo = x.codigo_classe limit 1),
                   'valor_classe', x.valor_classe, 'percentual_classe', x.percentual_classe,
                   'ordem_rateio', x.ordem_rateio, 'codigo_centro_ctrl', x.codigo_centro_ctrl,
                   'nome_centro_ctrl', (select cc.name from public.cost_centers cc where cc.erp_code = x.codigo_centro_ctrl limit 1),
                   'percentual', x.percentual, 'valor', x.valor)
                 order by x.ordem_classe, x.ordem_rateio), '[]'::jsonb)
                 from public.rastreio_nf_rateio x
                where x.codigo_empresa_filial = '1.01' and x.chave_movestq = (v_movestq->>'chave_movestq')::bigint),
      'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                  'sequencia', i.sequencia, 'codigo_produto', i.codigo_produto, 'nome_produto', i.nome_produto,
                  'item_servico', i.item_servico, 'codigo_nat_operacao', i.codigo_nat_operacao,
                  'codigo_tribut_a', i.codigo_tribut_a, 'codigo_tribut_b', i.codigo_tribut_b,
                  'config_pis', i.config_pis, 'config_cofins', i.config_cofins,
                  'quantidade', i.quantidade, 'valor_produto', i.valor_produto, 'pedido_numero', i.pedido_numero)
                order by i.sequencia), '[]'::jsonb)
                from public.rastreio_nf_item i
               where i.codigo_empresa_filial = '1.01' and i.chave_movestq = (v_movestq->>'chave_movestq')::bigint));
  end if;
```

- Nomes por subconsulta com `limit 1`: se um dia aparecer código duplicado nas tabelas de nomes, a linha não se
  multiplica.
- **Pré-voo:** fingerprint (`compras_pedidos` ≥ 2.500); md5 de cada corpo igual ao da seção 2; o trecho-âncora aparece
  exatamente uma vez em cada corpo. Corpo novo montado no próprio SQL (`replace` sobre `pg_get_functiondef`) ou
  conferido por diff antes de aplicar.
- **Conferência:** ACL igual à de antes (sem anon); SECURITY DEFINER mantido; dentro de transação desfeita, como um
  usuário **sem** `is_admin` com `compras.nfse.access` (e outro com `compras.nfe.access`): o detalhe da NF 800 da
  Conexão (MovEstq 23301) traz `rateio` = 11.08 "DESPESAS DIVERSAS COM IMPORTACAO…" × `00010.00002.00007.00002`
  "ALMOXARIFADO/EXPEDICAO" 100% R$ 1.621 e `itens` = 002.006; uma NF-e com 2+ itens; uma nota não lançada
  (`movestq` nulo, nada muda); usuário sem papel → 42501; tempo < 0,5 s.

## 4. Parte B — Tela

**Tipos** (`src/services/nfseRecebidasService.ts`, usados também pela NF-e): `MovEstqNfse` ganha, opcionais,
`codigo_usuario`, `observacao`, `qtd_anexos`, `detalhe_em`, `rateio?: RateioLancamento[]`,
`itens?: ItemLancamento[]`.

**Componente** `src/components/notas/ClassificacaoAlvo.tsx` (pasta das peças comuns, como `EtapaComentarios`),
dentro da etapa 3, depois de "Pedido no lançamento" e antes de "Lido do Alvo em":

- Título **"Classe e centro de custo no Alvo"** e, menor, "do lançamento — não do pedido".
- Uma linha por classe: `11.08 · DESPESAS DIVERSAS COM IMPORTACAO…` (cortado, nome inteiro no `title`), valor e %;
  abaixo, um centro de custo por linha: nome (código) · % · valor. Classe sem nome → só o código; classe sem CC →
  "sem centro de custo".
- **"Itens (n)"** recolhível (aberto quando há 1 item): produto (código e nome), natureza, PIS/COFINS, quantidade ×
  valor, pedido do item.
- "Digitado por VIVIANE.BRAMBILLA" (`codigo_usuario`) e a observação do lançamento, se houver (2 linhas, inteira no
  `title`).
- Estados:
  - `rateio` ausente (RPC antiga) → o bloco não aparece (ordem de deploy livre);
  - `detalhe_em` nulo → aviso "Classe e centro de custo ainda não lidos do Alvo; o Hub está relendo os lançamentos
    antigos";
  - lido e sem classe → "Lançamento sem classe no Alvo".
- Lógica de agrupamento (rateio → classes com seus CCs) em função pura exportada, testada no vitest.

**Onde:** `NfseDetalheEtapas.tsx` (etapa 3) e `NfeDetalheEtapas.tsx` (etapa 3), no mesmo ponto.

**Pronto quando:** `bun run build` e `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.app.json` limpos;
testes novos (agrupamento e os 4 estados) e a suíte inteira passando; página real com dados simulados conferida a 1366 e
1680 px (NFS-e com 1 classe/1 CC, NF-e com 2 classes e 5 itens, nota com detalhe ainda não lido).

## 5. Ordem de execução (cada passo com OK do Pedro)

1. Pré-voo e Parte A (SQL), com conferência. Sozinha ela não muda nada na tela.
2. Parte B: código, build, tsc, testes, render; commit e push no `main` (preview do Lovable).
3. **Publish** manual pelo Pedro no Lovable.
4. Validação na tela publicada com usuário **sem** `is_admin`: Operador de Compras (NFS-e) e Hugo, Analista Fiscal
   (NF-e). Casos: NF 800 da Conexão e uma NF-e com rateio em 2 classes.

## 6. Rollback

- Tela: `git revert` do commit + push + Publish. Tela antiga com a RPC nova funciona (ignora as chaves).
- Banco: `NFSE-1.25-rollback.sql` recria as duas funções com o corpo guardado antes de aplicar (md5 da seção 2). Tela
  nova com a RPC antiga também funciona (o bloco some).

## 7. Fora deste prompt

- Classe e CC nos Excel das etapas e da contabilidade (NFSE-1.15/1.16 e os da NF-e).
- Alerta de divergência entre a classe/CC do **pedido** e a do **lançamento**.
- Códigos de condição de pagamento e tipo pag/rec do cabeçalho (sem tabela de nomes no Hub). A etapa 6 (DocFin) já
  mostra a cobrança com nome; a condição de pagamento, que a RPC já devolve por parcela (`cond_pagamento`), não aparece
  na tela — se o Pedro quiser, é uma linha no cartão da parcela, em prompt próprio.
- NFSE-1.24 (gabarito da Conexão) e a ação `gabarito` do Klaus.
