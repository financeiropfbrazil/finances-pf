# NFSE-1.19 — Correção: NFS-e lançadas aparecendo "não lançadas" (prompt para execução)

**Status:** preparado em 30/11/2026 pela sessão de administração, **só leitura** (nada aplicado). Executar só com o OK
do Pedro, seguindo o §0 do `PLANO-NFSE.md` (uma tarefa por vez; SQL em arquivo com pré-voo, conferência e rollback;
fingerprint antes de escrever; teste com usuário **sem** `is_admin`).

## Pedido do Pedro (30/11/2026)

Print da linha da Microsoft **269223102** em `/compras/notas-servico`: a coluna "No Alvo" dizia **"Não lançada"** e o
detalhe (etapa 3) dizia **"Lançada · chave 22676"**. Pergunta: "por que o sistema fala que não está lançada mas está,
no caso da Microsoft, e outros". Ordem: "pode preparar o prompt da correção no Hub".

## Como a tela decide hoje (lido em 30/11)

- A coluna **"No Alvo" da lista** vem de `v_nfse_recebida.situacao_alvo`, que só olha o **espelho do contas a pagar**
  (`fin_parcelas_pagar`, títulos não ausentes, sem projeção), casando **CPF/CNPJ do título = CNPJ do prestador** + número
  (e as regras da 1.2-B, 1.18: número citado, outra filial, número sem o ano).
- A **etapa 3 do detalhe** lê o **espelho de lançamentos** (`rastreio_nf`, MovEstq).
- Os dois espelhos são lidos em horários próprios; quando discordam, a lista diz "não lançada" e o detalhe "lançada".

## Diagnóstico medido (30/11/2026, só leitura; Alvo conferido pelo `MovEstq/Load`)

De **115** NFS-e normais de 2026 que a lista mostra "não lançadas", **14** têm lançamento no Alvo pelo espelho de
lançamentos (mais 1 de 2025 e 1 cancelada no fisco). Três causas:

| # | Causa | Casos | É defeito? |
|---|---|---|---|
| 1 | **Horário** — a lista foi carregada antes da leitura dos espelhos | Microsoft 269223102: digitada 11h25; `fin_parcelas_pagar` e `rastreio_nf` lidos às 11h35; a view já diz `lancada_nfse` | Não (atraso). Falta a tela mostrar quando cada espelho foi lido |
| 2 | **CPF × CNPJ no mesmo cadastro** | 9 notas da MARIA TEREZA POLIZELO (94, 95, 96, 98, 100, 102, 104, 107, 2): nota pelo CNPJ 45.304.934/0001-55; títulos no **mesmo código de fornecedor 0000036**, ora com o CPF 005.191.878-14, ora com o CNPJ | **Sim**: a view agrupa por `cpf_cnpj_entidade` e nunca acha |
| 3 | **Lançada sem título no contas a pagar** | TELEFONICA CLOUD 2316568, 2366855, 2418055, 2476827 (MovEstq 19215, 20773, 21252, 22199 — conferido no Alvo: `IntegradoFinanceiro = "Não"`, sem título); FIESP 504 (21601) e VR 196772 (20925, de 2025) com `IntegradoFinanceiro = "Sim"` e nenhum título no espelho | **Sim** para a tela (não há estado para isso); para o financeiro, pergunta aberta: como essas notas são pagas |

**Armadilha encontrada (decide o desenho):** o `rastreio_nf` **não percebe exclusão**. A NFS-e **40 da ALFACONT**
(cancelada no fisco em 26/11) tem o MovEstq 22637 no `rastreio_nf` com `status = ok` (carregado em 26/11 15h35), mas
no Alvo ele **não existe mais** (`MovEstq/Load` = null e lista vazia, 30/11) — o título dela saiu do espelho do
financeiro em 26/11 17h35 (`ausente_no_alvo_em`). Cada linha do `rastreio_nf` é lida **uma vez** e nunca relida. Usar o
`rastreio_nf` como prova de "lançada" sem tratar isso criaria **falso alarme de "cancelada no fisco e lançada no Alvo"**
— exatamente o que a sessão de administração errou no chat em 30/11 (corrigido no mesmo dia).

## O que fazer (proposta, em duas partes)

### Parte A — casar pelo código do fornecedor (só SQL, segura)

Na `v_nfse_recebida`, **regra 5**, depois das quatro atuais e com as mesmas travas (mesmo valor — serviço ou líquido,
±R$ 0,01 — e nunca projeção): nota sem título pelas regras 1–4 → título cujo **`codigo_entidade`** é o código do
prestador no Alvo (CNPJ da nota → `compras_entidades_cache.codigo_entidade`, todos os códigos daquele CNPJ) com o
**mesmo número**. `alvo_vinculo = 'numero_mesmo_cadastro'`; `alvo_cnpj` mostra o documento do título (o CPF, no caso da
Maria Tereza). Tela: o mesmo "*" com dica da 1.18 ("lançada no mesmo cadastro com outro documento: CPF …").

**Esperado na conferência antes de aplicar:** 9 notas `nao_lancada` → `lancada_nfse` (as 9 da Maria Tereza), 0 nota já
ligada muda, 1 linha por nota, tempo da view igual (medir).

### Parte B — "lançada sem título no financeiro" (depende de decisão)

Estado novo `lancada_sem_titulo` quando não há título por nenhuma regra mas há MovEstq do mesmo fornecedor (código) e
número no espelho de lançamentos. **Só depois de resolver a armadilha acima.** Duas saídas para o Pedro escolher:

- **B1 (recomendada):** o carregador do `rastreio_nf` passa a **reler** os MovEstq dos últimos 90 dias (ou só os que
  não têm título no espelho do financeiro) e marcar `status = 'excluida'` quando o `MovEstq/Load` vier nulo; a view só
  usa linhas `ok` relidas depois da última leitura do contas a pagar. Mexe no job/Edge do rastreio — tarefa própria.
- **B2:** usar o `rastreio_nf` como está, mas a tela mostra "Lançada sem título (a confirmar — lido em dd/mm)" e **não**
  entra no indicador "canceladas no fisco e lançadas". Mais rápido, menos confiável.

Esperado com B (hoje): 6 notas normais (Telefônica ×4, FIESP 504, VR 196772) mudam para `lancada_sem_titulo`; a
Alfacont 40 **não** pode aparecer como lançada.

### Parte C — dizer na lista quando cada espelho foi lido

Cabeçalho da lista: "Contas a pagar lido às hh:mm · Lançamentos lidos às hh:mm" (máximo de
`fin_parcelas_pagar.sincronizado_em` e `rastreio_nf.carregado_em`), pela `nfse_recebidas_listar` (campo novo no
retorno). Sem isso, a causa 1 continua parecendo erro.

## Pré-voo e prova (padrão do plano)

1. Fingerprint (`count(*)` de `compras_pedidos`, ~2.563 em 30/11) e `pg_get_viewdef` atual salvo no rollback.
2. Comparação antes/depois em CTE, sem aplicar: lista exata das notas que mudam e por qual regra; 0 mudança fora do
   esperado.
3. `create or replace view` preservando colunas na ordem (novas no fim), `security_invoker` e ACL; revoke de anon
   conferido.
4. Teste com um Operador de Compras **sem** `is_admin` (lista e detalhe) e com usuário sem o papel (42501).
5. Frontend: build, `tsc -p tsconfig.app.json`, testes, lint comparado ao HEAD; Publish manual pelo Pedro.

## Fora de escopo

Nada é gravado no Alvo. A Telefônica (4 notas sem título a pagar) é pergunta para o **financeiro**, não correção da tela.
Crons desligados de propósito continuam como estão.
