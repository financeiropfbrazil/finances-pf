# NFSE-1.23 — O Hub guarda a classe, o centro de custo e os itens de cada lançamento

**Pedido do Pedro (17/12/2026):** preparar o piloto da Conexão Aduanas e montar o gabarito dos lançamentos dela
(classe, centro de custo, produto, natureza, PIS/COFINS). A sessão não conseguiu ver esses campos, e o Pedro perguntou
"Não temos essas informações?" → "por que o Klaus tem acesso e você não?" → escolheu **"Guardar no Hub"** (em vez de
uma senha só de leitura no gateway).

Status: **preparado, nada aplicado.** Toda escrita (SQL, deploy da Edge) só com OK explícito do Pedro.

---

## 1. Problema → causa → impacto → solução → risco

**Problema.** O Hub não sabe com que classe, centro de custo, produto, natureza e configuração de PIS/COFINS cada nota
foi lançada no Alvo. Exemplo de hoje: a NFS-e 800 da Conexão (MovEstq 23301, DocFin 37047) aparece lançada, com
cobrança, vencimento e valor, mas sem nenhum desses campos.

**Causa.** Os espelhos que guardavam isso param antes de 06/10/2026 (crons desligados de propósito, ver CLAUDE.md):

| Espelho | Até | Campos |
|---|---|---|
| `desp_realizado_doc` / `desp_realizado_rateio` | MovEstq 20884 | classe, CC, payload |
| `stock_movimentacoes_*` (sync-estoque, jobs 27–29) | MovEstq 20947, só itens com estoque | classe, CC, produto |
| `desp_docfin_*` (sync-docfin, job 9) | 06/10 | classe, CC do título |

A leitura que está em dia — passo **B2** da Edge `sync-parcelas-pagar-cron` (job 34, a cada 3 min) — já faz
`MovEstq/Load?loadChild=All` de cada lançamento, mas grava só o cabeçalho (`rastreio_nf`) e os pedidos
(`rastreio_nf_pedido`). O resto da resposta é descartado.

**Impacto.** A Conexão começou a ser lançada no fim de setembro (663 = MovEstq 20926): nenhuma nota dela tem classe/CC
no Hub. O mesmo vale para todo lançamento depois de 06/10 (2.239 MovEstq `ok` desde 01/10, 467 deles NFS-e). Sem isso:
o gabarito do lançamento (piloto da Conexão, Klaus) depende de ler o Alvo a cada vez, e só o Klaus tem a senha da rota
do gateway — que também grava (`/lancar`).

**Solução.** Aproveitar a leitura que já acontece: o B2 passa a guardar também os itens, o rateio (classe × centro de
custo) e alguns campos do cabeçalho. Nenhum cron desligado volta; nenhuma chamada nova ao Alvo para os lançamentos novos.
Os antigos entram por uma releitura lenta, dentro do próprio B2.

**Risco.** Mexe numa Edge de produção que alimenta Rastreio, NF-e e NFS-e (job 34). Mitigação: mudança aditiva
(tabelas e colunas novas; nada existente muda de significado), deploy com o kill-switch desligado, carimbo de versão,
rollback = redeploy da v10 do git. A releitura acrescenta carga no Alvo: limite baixo por execução (ver §3.3).

## 2. O que muda no banco (SQL: `NFSE-1.23-aplicar.sql` / `-verificar.sql` / `-rollback.sql`)

Nomes de campo conferidos num `MovEstq/Load` real (ARPROM 9212, chave 21907, `agentes-pf/lancamento-nfse/arprom-9212/alvo`).

**2.1 `rastreio_nf` ganha colunas (todas anuláveis):**

| Coluna | Campo do Alvo |
|---|---|
| `codigo_cond_pag` | `CodigoCondPag` |
| `codigo_tipo_pag_rec` | `CodigoTipoPagRec` |
| `codigo_usuario` | `CodigoUsuario` (quem lançou) |
| `integrado_financeiro` | `IntegradoFinanceiro` |
| `observacao` | `Observacao` (até 500 caracteres) |
| `qtd_anexos` | tamanho de `MovEstqArquivoChildList` |
| `detalhe_em` | quando itens e rateio foram gravados (nulo = ainda não) |

**2.2 Tabela nova `rastreio_nf_item`** — uma linha por item (`ItemMovEstqChildList`), PK
(`codigo_empresa_filial`, `chave_movestq`, `sequencia`): `codigo_produto`, `nome_produto`, `item_servico`,
`codigo_nat_operacao`, `codigo_tribut_a`, `codigo_tribut_b`, `config_pis` (`CodigoConfigTributPIS`), `config_cofins`
(`CodigoConfigTributCOFINS`), `codigo_clas_fiscal`, `codigo_ncm`, `quantidade` (`QuantidadeProdUnidMedPrincipal`),
`valor_produto`, `pedido_numero` (`NumeroPedComp`), `pedido_sequencia` (`SequenciaItemPedComp`), `carregado_em`.

**2.3 Tabela nova `rastreio_nf_rateio`** — uma linha por classe × centro de custo
(`MovEstqClasseRecDespChildList[].RateioMovEstqChildList[]`), PK (`codigo_empresa_filial`, `chave_movestq`,
`ordem_classe`, `ordem_rateio`): `codigo_classe`, `valor_classe`, `percentual_classe`, `codigo_centro_ctrl`,
`percentual`, `valor`, `carregado_em`. Classe sem centro de custo = uma linha com `ordem_rateio = 0` e CC nulo.

**2.4 Acesso:** igual ao de `rastreio_nf` (medido hoje): RLS ligado, policy de SELECT para `authenticated` só com
`_is_admin()`; ACL `postgres`/`service_role` ALL, `klaus_readonly` e `authenticated` SELECT; **revoke de `anon`**
(o default do schema dá ALL a anon em tabela nova). Telas e RPCs que precisarem leem por função própria (fora daqui).

## 3. O que muda na Edge (`sync-parcelas-pagar-cron` v11)

**3.1 Gravação.** No `processar()` do B2, depois do upsert de `rastreio_nf` (que passa a levar as colunas de 2.1 e
`detalhe_em`): troca os itens e o rateio daquela chave (delete + insert, o mesmo padrão de `rastreio_nf_pedido`). Falha
em item/rateio = `registrarFalha` como hoje (espera crescente), sem perder o cabeçalho.

**3.2 Nada mais muda no B2:** mesma fila, mesma concorrência (3), mesmo watchdog, mesma regra de excluída (v10).

**3.3 Releitura dos antigos.** Quarta fonte da fila, por último: `rastreio_nf` com `status = 'ok'` e `detalhe_em` nulo,
da maior chave para a menor, **até 20 por execução** (`B2_RELEITURA`). Sem mexer no `status` (marcar `recarregar`
faria a NFS-e sem título piscar entre "lançada sem título" e "não lançada" na tela). Conta: ~7.000 chaves ÷ 20 a cada
3 min ≈ 18 h de dias úteis; as de out–dez (2.239) em ~6 h. Medir na 1ª hora: tempo das execuções e erros do Alvo
(`Default_CommandTimeout`); se subir, baixar para 10.

**3.4 Contadores** na observação da run: `itens`, `rateios`, `releitura` (lidas da quarta fonte), e o carimbo
`v11-2026-12-xx`.

## 4. Ordem de execução (cada passo com OK do Pedro)

1. Pré-voo: fingerprint (`compras_pedidos` ≈ 2.713), md5 da Edge publicada = v10 do git, kill-switch
   `sync-parcelas-pagar` ligado.
2. SQL `aplicar` pelo MCP (transação; autoteste com uma linha sintética desfeita; ACL conferida; anon sem acesso).
3. Deploy da v11 **fora das janelas** (não no :20 de Vendas, não no :40 de Contratos, não às :35 do job 43), com o
   kill-switch desligado durante o deploy; provas: versão, probe 401, carimbo na 1ª run.
4. Conferência (só leitura):
   - **23301** (Conexão 800, MP ALMOX) com classe, CC, produto, natureza e config. PIS/COFINS preenchidos;
   - os mesmos campos batem com o espelho antigo onde os dois existem: MovEstq ≤ 20884 em `desp_realizado_rateio`
     (classe × CC × %) — amostra de 50, 0 diferença esperada;
   - soma do rateio = valor da classe; soma das classes = valor do documento (tolerância de centavos);
   - runs do job 34 sem erro novo; tempo médio da run (hoje ~8 s) dentro do watchdog.
5. Releitura correndo; conferir a cada hora no 1º dia.

## 5. Rollback

- Edge: redeploy da v10 do git (commit atual da `main`), com o mesmo protocolo.
- Banco: `NFSE-1.23-rollback.sql` remove as duas tabelas novas e as colunas novas de `rastreio_nf` (só depois de a v10
  estar no ar, para a Edge não gravar em coluna que sumiu). **DROP só com OK explícito do Pedro**, como tudo aqui.

## 6. Fora deste prompt (cada um vira prompt próprio depois)

- **Gabarito da Conexão** (NFSE-1.24, depois desta): perfil por pista do nome do arquivo — "MP ALMOX", "INS ALMOX",
  "VENDAS", "P&D <projeto>" → classe e CC, lido do que esta tarefa guardar; cobrança: R$ 800 = PIX 30 dias, outro valor
  = baixa de adiantamento à vista com vencimento = dia da digitação (regra do Pedro, 17/12/2026).
- Tela: classe/CC na etapa 3 do detalhe da NFS-e e da NF-e.
- Klaus: ação `gabarito` na porta `entregar-boleto-nfse` (lê do Hub, sem senha do Alvo).
- Regra própria na rota do gateway para fornecedor sem pedido e sem boleto (decisão do Pedro pendente).
