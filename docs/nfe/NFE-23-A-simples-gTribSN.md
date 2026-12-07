# NFE-23-A — Correção: IBS/CBS do Simples Nacional na janela do Cockpit (Edge v3)

Pedido do Pedro (07/12/2026, depois do [diagnóstico NFE-23](NFE-23-leitor-xml-NTs-dezembro.md): "sim, prepare a
correção da Edge"). **Código pronto e testado; publicar só com o OK do Pedro.** Sem mudança de banco. Não toca na
`receber-nfe` (regra 1).

## O que muda

A Edge `exportar-notas-recebidas-cbs` passa a mandar, em cada NF-e, dois campos novos:

| Campo | Vem de | Quando vem preenchido |
|---|---|---|
| `valor_cbs_simples` | `total/IBSCBSTot/gTribSN/vCBSSN` | Fornecedor do Simples **sem** regime regular do IBS/CBS (NT 2026.005) |
| `valor_ibs_simples` | `total/IBSCBSTot/gTribSN/vIBSSN` | idem |

- `valor_cbs` e `valor_ibs` **não mudam** (continuam vindo de `gCBS`/`gIBS`). Assim nada muda no Cockpit enquanto ele
  não passar a ler os campos novos, e não há conta em dobro.
- Com `tpRegimeIBSCBS` no emitente (Simples que optou pelo regime regular, ou CRT 3 com opção pelo Simples pendente),
  a nota conta como regime regular para todos os fins (NT 2026.005, §2.1): o `gTribSN` que vier junto é só
  informativo e os campos novos saem `null`.
- Casos da NT: CRT 1 sem regime regular → só `gTribSN`; CRT 2 acima do sublimite → IBS em `gIBS`, CBS zerada em
  `gCBS` e CBS do Simples em `gTribSN`. Os dois estão nos testes.
- Versão da resposta: `v3-2026-12-07`.

## Testes (antes de publicar)

`deno test supabase/functions/exportar-notas-recebidas-cbs/logica.test.ts`: 8 testes, todos passando (os 7 de antes,
com o formato novo de `valoresNfe`, e 1 novo com 5 casos do Simples e a montagem). `deno check index.ts` sem erro.

## Publicar (com o OK do Pedro)

Deploy da Edge `exportar-notas-recebidas-cbs` com `index.ts` + `logica.ts` deste commit, `verify_jwt = false`
(igual às versões anteriores; a autenticação é o `x-api-key`). Nenhum segredo novo.

## Conferir depois de publicar

1. **Antes**, no Cockpit (`cbs-api`): `select count(*), sum(base_cbs), sum(valor_cbs), sum(valor_ibs) from public.cbs_nota_entrada where modelo = 'NF-e';`
2. Esperar a próxima rodada de NF-e do job `cbs-notas-entrada` (rodada nova de hora em hora).
3. **Depois**: a mesma consulta dá os mesmos números (hoje nenhuma NF-e do Hub traz `gTribSN`), a rodada termina sem
   erro em `cbs_entrada_rodada`, e no Hub `cbs_exportacao_log` (linhas com `apos` começando por `recebidas:nfe:`) fica sem `erro`.

## Desfazer

Republicar a v2: `index.ts` e `logica.ts` do commit `9b3fe4c` (a mesma v2 publicada em 28/11/2026). O Cockpit
ignora campos que não conhece, então voltar também não quebra nada.

## Próximo passo (no Cockpit, prompt próprio)

O Cockpit só passa a usar o valor depois de uma migration (017) que grave `valor_cbs_simples` e `valor_ibs_simples` em
`cbs_nota_entrada` e de uma regra de tela para o crédito do Simples (LC 214/2025, art. 47, §9º, II). Atenção ao
"Sem crédito": o crédito do Simples depende do pagamento do DAS (até o dia 20 do mês seguinte), então a regra dos
5 dias precisa de um prazo próprio para essas notas.
