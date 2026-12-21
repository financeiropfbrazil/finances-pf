# NFSE-L — Lançar NFS-e pelo Hub em 7 passos (proposta)

**Status:** proposta registrada em 21/12/2026, a pedido do Pedro ("Registrar no plano"). Decisões DL-1 a DL-6 tomadas
no mesmo dia (§7). **Nada foi construído.** Nenhuma tarefa começa sem o OK do Pedro. Índice e status: PLANO-NFSE.md §3, "Fase L".

**Protótipo clicável:** [prototipo/lancar-nfse.html](prototipo/lancar-nfse.html). Abre no navegador, não usa o banco
e não envia nada. As notas da lista são as pendentes reais do Hub em 18/12/2026. São simulados: os anexos marcados
"exemplo", a leitura do boleto e a nota fora da lista, que segue o formato das notas da Medlab. O mesmo protótipo
existe como página privada do Pedro no claude.ai (versão 4).

---

## 1. Origem

| Data | Pedido do Pedro | Efeito no desenho |
|---|---|---|
| 18/12 | "criar no Hub um fluxo desse e, depois que eu conectar o supabase para outras IAs, essas IAs sejam aptas a lançar com o MCP" | Um motor de lançamento com duas portas: a tela e um conector MCP (§6) |
| 18/12 | "um fluxo multi-step, sem muitas informações na tela" | Uma decisão por tela |
| 18/12 | Desenho à mão "STEPS - LANÇAR NFS", com 7 caixas | Os 7 passos (§2) |
| 18/12 | "na busca da NF, preciso de filtros. O boleto da NFS que já tem no hub, ele já aparece com a opção de trocar? E a NF (Anexo)?" | Busca e filtros no passo 1; anexos com Ver e Trocar no passo 3 |
| 18/12 | "nós já temos o XML da NFS? … que tal criarmos um fluxo que a gente mesmo cria o DANFE em PDF?" | Botão "Gerar PDF a partir do XML" no passo 3 |
| 18/12 | "Vale anexar PDF e também o XML?" | O XML oficial vai junto como terceiro anexo (§3) |
| 18/12 | "caso a NF não esteja no ambiente nacional, como poderemos pegá-la?" | Entrada "A nota não está na lista" (§4) |

## 2. Os 7 passos

| # | Passo | O que a pessoa faz | O que o Hub faz e confere |
|---|---|---|---|
| 1 | Escolher a NF e conferir | Busca por fornecedor, CNPJ ou número. Filtra por vínculo (contrato, pedido, nenhum), situação (pronta, falta anexo, com trava), retenção e emissão, e ordena. Abre a nota e confere. | Lista as NFS-e não lançadas e não canceladas (`v_nfse_recebida`), com contagem e total do filtro. Os dados vêm do XML do ADN. Confere no Alvo, na hora, que a nota ainda não foi lançada. |
| 2 | Retenção | Responde Sim ou Não e ajusta os valores se precisar. | Preenche pelo XML: `vISSQN`/`tpRetISSQN`, `vRetIRRF`, `vRetCP` (INSS), `vRetCSLL` (os 4,65% de PIS/COFINS/CSLL juntos), `vPis`/`vCofins`/`tpRetPisCofins`. Mostra o total retido e o valor a pagar, e avisa quando o valor difere do XML. |
| 3 | Nota e boleto | Vê os anexos que já estão no Hub, com Ver e Trocar. Gera o PDF da nota a partir do XML ou anexa o PDF do fornecedor. Anexa o boleto. | Usa os anexos de `nfse_anexo`. Ver abre um link de 5 minutos. Trocar substitui o arquivo, e o anterior fica no histórico. Lê o boleto (Fase B). Separa o PDF único (a Localiza manda fatura, boleto e DANFSe juntos). Junta o XML oficial sozinho. Com tudo verde, oferece o atalho "Tudo confere: ir ao resumo". |
| 4 | Pedido ou contrato | Escolhe entre as opções sugeridas. | Sugere o pedido com saldo igual ao valor da nota, o pedido citado no texto da nota ou a parcela livre do contrato. Sem saldo, ou sem pedido nem contrato, a nota trava com o botão "Avisar Compras". |
| 5 | Rateio de classe e CC | Confirma. | Traz classe e centro de custo do pedido ou do contrato e confere que a soma é igual ao valor da nota. Alterar exige permissão, e o Hub avisa quando o rateio fica diferente da origem. |
| 6 | Pagamento e datas | Confirma. | Lança uma parcela com o valor a pagar e o vencimento do boleto. A data de pagamento é a terça-feira anterior ao vencimento, ou um dia antes se for feriado (regra do Klaus). A rota exige: nunca depois do vencimento e no máximo 7 dias antes. A entrada é hoje. |
| 7 | Conferir e enviar | Lê o resumo e confirma o envio. | Confere de novo no Alvo: nota não lançada, saldo ou parcela livre, soma das classes, valor a pagar = valor − retenções, anexos, datas. Envia uma vez só, com a trava de nota incerta e um lançamento por vez, como a rota de hoje (NFSE-1.24). |

## 3. Anexos: PDF da nota, boleto e XML

- **Prática de hoje** (NFS-e digitadas desde nov/2026, `rastreio_nf.qtd_anexos`): cerca de um anexo por nota.

  | Quem lançou | Notas | Média de anexos |
  |---|---:|---:|
  | VIVIANE | 278 | 1,05 |
  | FISCAL | 65 | 1,03 |
  | PEDRO | 12 | 0,67 |

  O XML quase nunca vai junto.
- **Proposta:** três arquivos por lançamento.
  1. O PDF da nota, como `Principal = Sim`. É o que as pessoas leem.
  2. O boleto.
  3. O XML oficial. É o documento fiscal válido, e o PDF é só a representação dele.
- **A rota de hoje já aceita o XML.**
  - `TIPOS_ARQUIVO` = `application/pdf`, `application/xml`, `text/xml`.
  - Até 5 arquivos por lançamento.
  - O perfil Klaus exige no mínimo 2 PDFs (nota e boleto). O XML não conta como PDF.
- **Ainda não provado no Alvo.**
  - As NF 801 e 803 (NFSE-1.24) foram com 1 arquivo.
  - Os MovEstq 22677 e 22700 (Pedro, 30/11) foram com 3, mas o espelho guarda só a quantidade, não o tipo.
  - No primeiro lançamento com XML, abrir o arquivo na tela do Alvo e ver se abre.
- **XML disponível:** `nfse_adn_doc.xml` tem o XML de todas as NFS-e de `v_nfse_recebida`. Em 18/12 eram 1.875, inclusive as 93 pendentes.
- **Gerar o PDF (DANFSe) a partir do XML:**
  - Não existe gerador hoje. As bibliotecas disponíveis são `pdfkit` no erp-proxy e `jspdf` no finances-pf.
  - Só vale para nota do ADN. O Hub não gera PDF a partir de um XML que o fisco não confirmou.
  - Pedir a opinião da Alfacont e do FISCAL.

## 4. Nota fora da lista (não está no ADN)

A lista do passo 1 vem do ADN, então uma nota que não está lá nem aparece. O tamanho do problema foi medido em 21/12
(ver o diário): o ADN cobre 89% a 95% das NFS-e lançadas em nov–dez. A falta que se repete é a da Medlab, desde 22/10.

**Entrada:** botão "A nota não está na lista", abaixo da lista do passo 1.

1. **Procurar de novo.**
   - Uma nota nova pode levar 1 a 2 dias para chegar.
   - O Hub lê o ADN a cada 30 minutos, das 07h às 18h30 BRT, em dias úteis (job 35).
2. **O que o fornecedor mandou?**
   - **O XML.** O Hub lê o arquivo. Cada prefeitura tem um formato próprio; se o Hub não reconhecer o arquivo, pede os dados como no caminho do PDF.
   - **Só o PDF.** O Hub tenta ler o PDF. A pessoa confere CNPJ, número, data de emissão, valor antes das retenções e serviço. "Continuar" só libera com tudo preenchido.
3. **A nota passa a ser "não conferida no fisco".** O aviso aparece nos passos 1 e 7.
   - O Hub segue procurando no ADN e liga as duas quando a nota chegar.

**Diferenças nos passos seguintes:**

| Passo | O que muda |
|---|---|
| 2 | No caminho do PDF, a retenção é conferida à mão. |
| 3 | Não há "Gerar PDF": anexa-se o PDF do fornecedor. O XML do fornecedor vai com o selo "não conferido no fisco", ou "sem XML", e o lançamento segue mesmo assim. Não há atalho. |
| 4 | Pedido e contrato são achados pelo CNPJ. Sem nenhum dos dois, a nota trava. |

**Como conseguir a nota, nesta ordem:**
1. Esperar.
2. Pedir o XML e o PDF ao fornecedor.
3. Consultar o portal da prefeitura do fornecedor, à mão, pelo FISCAL. A integração com prefeituras foi descartada na D7.
4. Ver se é mesmo NFS-e. Crédito de benefício (VR) e faturas ficam fora deste fluxo.

## 5. O que a rota de hoje não cobre

Rota de hoje: `src/nfse-lancamento-regras.ts` no erp-proxy, perfis Klaus e console.

| Caso | Hoje | Precisa |
|---|---|---|
| Nota de contrato | `TIPOS_LANC_PERMITIDOS = {"E0000091"}`; o perfil Klaus exige pedido | Tipo **E0000238** e, no item, `NumeroContrato`, `NumeroVersaoContrato`, `SequenciaItemContrato`, `SequenciaParcPagContrato` (modelo: MovEstq 22426) |
| Retenção | Soma das parcelas = `ValorDocumento` | O Alvo lança a parcela pelo líquido (ex.: Arcontemp 36285, 4.160,65 → 3.967,18) |
| Nota sem boleto | O perfil Klaus exige 2 PDFs | SKA 11235/11258 e Waters 44234 têm pedido e não têm boleto. Decisão DL-3: trava, com a saída "NF será lançada sem boleto" mediante justificativa. O motor precisa aceitar 1 PDF quando houver justificativa registrada. |
| Pedido mensal recorrente | `nfse_fila_lancamento` só sugere pedido com saldo = valor ou citado na nota | Localiza e Medlab caem em `pedido_a_definir` |
| Nota fora do ADN | A fila só lê `v_nfse_recebida` | Entrada do §4 e marca "não conferida no fisco" |

## 6. Um motor, duas portas (tela e IA por MCP)

- **Motor de lançamento**, no erp-proxy, a partir da rota da NFSE-1.24:
  - **prévia:** monta o MovEstq a partir de nota, vínculo, rateio, retenção e parcela, e roda todas as travas sem gravar;
  - **lançar:** grava só uma prévia aprovada, uma vez só.
- **Porta 1:** a tela deste fluxo.
- **Porta 2:** um conector MCP próprio, no modelo dos conectores Estoque e Balancete.
  - Ferramentas: `fila`, `previa`, `lancar`.
  - Login por usuário, as mesmas permissões da tela, registro de cada chamada e interruptor.
  - A IA segue os mesmos passos: cada tela vira uma pergunta à pessoa, e o passo 7 é a prévia que a pessoa aprova.
- **Nunca:**
  - escrita direta no Supabase pelo MCP;
  - o token do Alvo ou a chave do gateway nas mãos das IAs.

## 7. Decisões do Pedro (21/12/2026)

| # | Pergunta | Decisão |
|---|---|---|
| DL-1 | O Hub gera o PDF (DANFSe) a partir do XML do ADN? | **Sim.** Só para nota do ADN; a pessoa ainda pode anexar o PDF do fornecedor no lugar. |
| DL-2 | O XML oficial vai como terceiro anexo? | **Sim, sempre junto.** Falta provar no primeiro lançamento, abrindo o arquivo no Alvo (NFSE-L4). |
| DL-3 | Nota com pedido e sem boleto (SKA, Waters)? | **Trava até chegar o boleto.** Como alternativa, um botão "NF será lançada sem boleto" abre um modal que pede a justificativa. A justificativa fica registrada com quem e quando. |
| DL-4 | Fornecedor com contrato ainda precisa de pedido? | **Não, o contrato basta.** A nota entra ligada à parcela do contrato, com o tipo E0000238 (NFSE-L5). |
| DL-5 | Quem pode lançar pela tela? | **Permissão nova, só para quem lança.** Ver continua com `compras.nfse.access`; lançar vira uma permissão própria, dada a pessoas escolhidas. A lista de nomes ainda falta, inclusive quem usa o usuário FISCAL do Alvo. Validar com usuário sem `is_admin`. |
| DL-6 | Por onde começar? | **Pela tela só de leitura.** Os 7 passos com dados reais; o passo 7 mostra a prévia e não envia nada ao Alvo. O envio vem depois, com o motor (NFSE-L1). |
| DL-7 (21/12, depois das seis) | Lançar exige o PDF da nota e o boleto no Hub? | **Não.** Vai o PDF anexado no Hub; sem ele, o PDF gerado do XML (no Klaus já é assim desde 26/11; na tela, NFSE-L3). O XML vai sempre (DL-2). Sem boleto, lança com justificativa, que fica na observação do lançamento no Alvo, com a marca de origem e a data. Vencimento sem boleto: o da parcela do contrato ou o informado, com a regra da terça. Vale na fila e na rota do Klaus e na tela nova. Não apaga a DL-3: a parte da justificativa continua; a trava por falta de boleto sai. |

## 8. Tarefas propostas (nenhuma começa sem OK)

| Tarefa | Descrição | Onde |
|---|---|---|
| NFSE-L0 | Decisões DL-1 a DL-6 | Pedro |
| NFSE-L1 | Motor: rota de prévia (simula e roda as travas, sem gravar) e lançar só uma prévia aprovada | erp-proxy |
| NFSE-L1-A | Motor no gateway (v8): rota da tela com JWT do Hub e lista de quem lança; `/previa` monta o MovEstq (classes do pedido, demais campos do último lançamento do fornecedor) e roda as travas sem gravar; `/lancar` grava só a prévia aprovada. 1ª versão: nota de pedido, sem retenção, com PDF anexado | erp-proxy |
| NFSE-L1-B | Tela ligada ao motor: prévia no passo 7 e "Enviar ao Alvo" para quem está na lista; resultado do lançamento | finances-pf |
| NFSE-L1-C | Ajuste: o motor manda a chave de acesso da NFS-e (50 dígitos, do XML) no lançamento da tela | erp-proxy |
| NFSE-L1-D | Ajuste: com cobrança de cartão de crédito (0000002), o pagamento fica no próprio vencimento, sem a regra da terça | erp-proxy |
| NFSE-L2 | Tela em 7 passos (`/compras/notas-servico/lancar`), lendo `v_nfse_recebida`, `nfse_anexo`, pedidos e contratos | finances-pf |
| NFSE-L3 | Gerar o DANFSe em PDF a partir do XML do ADN | erp-proxy ou finances-pf |
| NFSE-L4 | XML oficial como terceiro anexo, provado no primeiro lançamento (abrir no Alvo) | erp-proxy + Alvo |
| NFSE-L5 | Nota de contrato (E0000238 e campos do contrato no item) e retenção (parcela pelo líquido) nas regras | erp-proxy |
| NFSE-L6 | Nota fora do ADN: entrada por XML ou PDF do fornecedor, marca "não conferida no fisco" e ligação posterior com o ADN | SQL + finances-pf |
| NFSE-L7 | Conector MCP de lançamento (`fila`, `previa`, `lancar`), login por usuário, registro e interruptor | servidor MCP |
| NFSE-L8-A | DL-7 no banco: a fila do Klaus lista também nota sem boleto; a lista da tela deixa de ter a situação "falta anexo" | SQL |
| NFSE-L8-B | DL-7 na rota do Klaus: nota + XML sem boleto, com a justificativa na observação do lançamento | erp-proxy |
| NFSE-L8-C | DL-7 nas regras do Klaus: sem boleto só com justificativa do Pedro; vencimento sem boleto | agentes-pf |
| NFSE-L8-D | DL-7 na tela: PDF gerado do XML no lugar do anexo; "NF será lançada sem boleto" com a justificativa; falta de anexo vira aviso | finances-pf |
