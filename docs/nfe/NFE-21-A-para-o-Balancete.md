# NFE-21-A — o que muda para o Balancete (lado do Klaus, repositório balancete-starter)

Janela `exportar-notas-recebidas-balancete` **v2** (Hub). Pedido do Pedro em 01/12/2026: a análise das NF-e de novembro
travou porque toda NF-e chegava ao Balancete como pendente.

## O defeito

A v1 mandava só `no_hub.status_lancamento`, que é o **vínculo feito à mão na tela do Hub** (set–nov: 1 de 511 NF-e).
O Balancete derivava `notas_recebidas.lancada_no_alvo` daí → `false` em praticamente todas. Esse campo **não** é a
situação no Alvo.

## O que a v2 manda a mais

Em cada NF-e de `{ "acao": "mes", "tipo": "nfe", ... }`:

```json
"no_alvo": {
  "situacao": "lancada | nao_encontrada | sem_como_saber | sem_dado_alvo",
  "fonte": "Alvo (chave de acesso) | Contas a pagar do Alvo | Alvo (NF ligada a pedido) | Despesas (espelho) | Intercompany (espelho) | null",
  "chave_movestq": 22466,
  "data_entrada": "2026-11-23",
  "tem_venda": true,
  "espelho_desde": "2025-10-01"
}
```

e `no_hub.status_lancamento_quer_dizer` explicando o campo antigo. É a **mesma regra da coluna "No Alvo" da tela**:

| situacao | Quer dizer | Como contar |
|---|---|---|
| `lancada` | achada no Alvo (`fonte` diz onde; `chave_movestq` e `data_entrada` do lançamento) | lançada |
| `nao_encontrada` | nota com venda que o Alvo ainda não tem — o atraso de verdade | não lançada |
| `sem_como_saber` | sem CFOP de venda e não achada (remessa, retorno, bonificação: lançada sem título nem pedido não aparece no espelho) | **não confirmado** (nunca "não lançada") |
| `sem_dado_alvo` | emitida antes de `espelho_desde` | **não confirmado** |

No `{ "acao": "resumo" }`: `fontes.alvo_lancamentos_lidos_em` e `fontes.alvo_titulos_lidos_em` (de quando é a leitura
do Alvo que decide "lançada" — cite nas respostas). A situação no Alvo entra na impressão digital do mês: **na
primeira chamada depois da v2, todos os meses de NF-e aparecem como mudados** (a impressão mudou de fórmula) e o
Balancete busca os 13 meses de novo uma vez; depois disso, um mês só muda quando uma nota dele é lançada, entra ou sai.

## O que o Balancete precisa fazer

1. Guardar `no_alvo` (ex.: coluna `situacao_alvo` texto + os outros campos, ou o objeto inteiro) e derivar
   `lancada_no_alvo` dela: `true` só para `lancada`; `false` só para `nao_encontrada`; **nulo** (não confirmado) para
   `sem_como_saber` e `sem_dado_alvo`.
2. Não usar mais `situacao_hub.status_lancamento` para dizer se a nota está lançada.
3. Nas respostas, separar os dois eixos como na NFS-e: a nota recebida (documento do fornecedor) × o lançamento no Alvo
   (com a fonte e de quando é a leitura). Cancelamento de NF-e continua **não acompanhado**.

Conferência de novembro/2026 (ensaio no Hub, 01/12): 164 NF-e = 127 `lancada` + 33 `nao_encontrada` + 4 `sem_como_saber`.
