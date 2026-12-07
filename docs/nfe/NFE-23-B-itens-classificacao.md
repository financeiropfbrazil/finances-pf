# NFE-23-B — Ajuste: itens e classificação do IBS/CBS na janela do Cockpit (Edge v4)

OK do Pedro em 07/12/2026 ("sim, pode seguir com a fase 2"). Fase 2 do pedido do cClassTrib no Cockpit CBS: o
Cockpit quer mostrar a classificação tributária (CST e cClassTrib) de cada item da nota recebida e a descrição da
tabela oficial. A venda tem o par dela na VND-10-D (PLANO-VENDAS). Sem mudança de banco. Não toca na `receber-nfe`
(regra 1).

## O que muda

A Edge `exportar-notas-recebidas-cbs` (v4, resposta `v4-2026-12-07`) passa a mandar:

**NF-e: `itens`**, um por `<det nItem="n">`, na ordem do XML:

| Campo | Vem de |
|---|---|
| `n_item` | atributo `nItem` |
| `ncm`, `cfop`, `valor` | `prod/NCM`, `prod/CFOP`, `prod/vProd` |
| `cst`, `cclasstrib` | `imposto/IBSCBS/CST`, `imposto/IBSCBS/cClassTrib` (os outros `<CST>` do item são de ICMS, IPI, PIS e Cofins) |
| `base_cbs` | `IBSCBS/gIBSCBS/vBC` |
| `p_cbs`, `p_red_cbs`, `valor_cbs` | `gCBS/pCBS`, `gCBS/gRed/pRedAliq`, `gCBS/vCBS` |
| `p_ibs_uf`, `p_ibs_mun`, `valor_ibs` | `gIBSUF/pIBSUF`, `gIBSMun/pIBSMun`, `gIBSCBS/vIBS` (UF + município) |

- Campo ausente no XML fica fora do item (como na VND-10-D). Item sem o grupo `IBSCBS` sai só com `n_item`, `ncm`,
  `cfop` e `valor`. Nota sem XML sai com `itens: []`; **sem o campo** = janela anterior.
- Nada do produto além do NCM: sem código nem descrição.
- Simples Nacional (`gTribSN` no item): só o `cst`; os valores do Simples continuam no total (NFE-23-A).

**NFS-e: `cst` e `cclasstrib`**, do grupo `gIBSCBS` da DPS (`infDPS/IBSCBS/valores/trib/gIBSCBS`); `null` quando o XML
não traz.

Os campos de antes não mudam (valores, ICMS, Simples, situação).

## Conferido nos dados reais (só leitura, 07/12/2026)

- NF-e emitidas em 2026 com XML: 1.168 notas, 2.894 `<det>`; todos no formato `<det nItem="n">`, todos fechados, sem
  prefixo de namespace. 1.759 itens com `IBSCBS`. Nas 667 notas com `vCBS` no total, a soma do `vCBS` dos itens é
  igual ao total em **todas** (R$ 37.616,84 nos dois).
- NFS-e recebidas (tomador) de 2026: 1.572 XMLs; 516 com um único `gIBSCBS`, sempre com o `cClassTrib` (000/000001 em
  401; 200/200029 em 94; 200/200052 em 12; 410/410007 em 2; outros 7); 1.056 sem o grupo.

## Testes (antes de publicar)

`deno test supabase/functions/exportar-notas-recebidas-cbs/logica.test.ts`: 12 testes, todos passando (os 8 de antes,
sem mudança, e 4 novos: itens no formato real com CST 200/200004 e `gRed` 100, item 000001 com CBS, item sem
`IBSCBS` com CST de ICMS, soma da CBS dos itens; Simples com `gTribSN` no item; NFS-e com `gIBSCBS` na DPS e sem
ele; montagem sem código nem nome do produto). `deno check index.ts` sem erro.

## Publicar

Deploy da Edge `exportar-notas-recebidas-cbs` com `index.ts` + `logica.ts` deste commit, `verify_jwt = false`
(igual às versões anteriores; a autenticação é o `x-api-key`). Nenhum segredo novo.

## Conferir depois de publicar

1. **Antes**, no Cockpit (`cbs-api`): `select modelo, count(*), sum(base_cbs), sum(valor_cbs), sum(valor_ibs) from public.cbs_nota_entrada group by 1;`
2. Na próxima chamada do Cockpit (job `cbs-notas-entrada`, a cada 10 min): resposta `v4-2026-12-07`; NF-e com
   `itens` e soma do `valor_cbs` dos itens igual ao `valor_cbs` da nota; NFS-e com `cst`/`cclasstrib`.
3. **Depois**: a mesma consulta dá os mesmos números (o Cockpit ainda ignora os campos novos), a rodada termina sem
   erro em `cbs_entrada_rodada`, e no Hub `cbs_exportacao_log` (linhas com `apos` começando por `recebidas:`) fica sem `erro`.

## Desfazer

Republicar a v3: `index.ts` e `logica.ts` do commit `c987009` (a mesma v3 publicada em 07/12/2026). O Cockpit
ignora campos que não conhece, então voltar não quebra nada.

## Próximo passo (no Cockpit, fase 3, aguarda OK)

Migration no `reforma-tributaria-hub` que grave os itens (venda e compra) e a classificação da NFS-e recebida, e o
bloco "Itens da nota" na gaveta, com a descrição do cClassTrib pela tabela que já viaja no app.
