# NF-e canceladas: dá para conferir como a NFS-e? (investigação, 01/12/2026)

Pedido do Pedro (01/12/2026): "quero investigar a possibilidade de conferir NFe canceladas, assim como fazemos com NFS".
Só leitura; nada foi mudado. Decisão em vigor: "nada por certificado digital" (Pedro, 30/10/2026, sobre **importar** NF-e).

## Como a NFS-e faz

O Hub lê o Ambiente Nacional da NFS-e (ADN) por NSU com o certificado A1 da P&F, que mora no erp-proxy (`/nfse-adn`,
job 35). Os eventos de cancelamento chegam pela mesma fila e marcam a nota. Ou seja: **a conferência da NFS-e já usa o
certificado** — só que para ler eventos, não para importar a nota (a nota também vem de lá).

## O que existe hoje para a NF-e

| Fonte | Tem a situação na SEFAZ? |
|---|---|
| Riosoft/Arqimport → Edge `receber-nfe` (entrada oficial, intocável) | Não: manda só o XML da nota (`xml_base64`); nenhum evento. `compras_nfe.situacao` = `normal` nas 1.156 notas |
| Alvo (MovEstq da NF-e de entrada) | Não: `MovEstqNfEletronicaChildList` guarda o XML importado e `Status = Manual`; nenhum campo de SEFAZ (conferido no MovEstq 22743) |
| erp-proxy `/nfe/sync-batch` e `/nfe/test-cert` (parados) | **Sim, por chave:** `NFeDistribuicaoDFe` com `consChNFe` e o mesmo certificado; `cStat 653` = NF-e cancelada; `138` = localizada; `137` = não localizada; `656` = consumo indevido (o código já para). Fila `compras_nfe_fila_chaves` vazia; em jun/2026: 23 rodadas, 2 NF-e baixadas, 0 consumo indevido |

## Diferença que ajuda: a NF-e só pode ser cancelada perto da emissão

Cancelamento de NF-e: em regra até 24 h depois da autorização (alguns estados aceitam fora do prazo, com justificativa
e multa). Não existe "substituição" como na NFS-e (o fornecedor emite outra nota). A NFS-e foi cancelada meses depois
(Ramos e Amato 3330: 2 meses depois de paga); na NF-e o risco fica concentrado nos primeiros dias. Como a Riosoft manda
no dia seguinte à emissão, uma nota cancelada dentro do prazo pode já ter chegado ao Hub — por isso a conferência vale,
mas basta **conferir cada nota uma ou duas vezes, alguns dias depois da emissão**, não vigiar para sempre.

## Opções

1. **Conferência por chave, só a situação (recomendada).** O Hub manda ao erp-proxy as chaves das NF-e recebidas
   (≈ 160/mês) para uma consulta `consChNFe` de situação — sem importar nada (a Riosoft segue sendo a entrada) — por
   volta de 3 e de 10 dias depois da emissão (≈ 15 consultas por dia útil, espalhadas). Resultado numa tabela de
   situação; a tela de NF-e, o vigia do Klaus e a cópia ao Balancete passam a dizer "cancelada na SEFAZ". A consulta por
   chave **não disputa o NSU** (não briga com quem lê por NSU). Precisa: (a) o Pedro autorizar este uso estreito do
   certificado (exceção à decisão de 30/10); (b) confirmar o limite de consultas por chave da SEFAZ (regra de uso
   indevido, NT 2014.002) num teste com 1 chave; (c) perguntar à Riosoft se o Arqimport também consulta a SEFAZ com o
   CNPJ da P&F (o limite é por CNPJ).
2. **Pedir à Riosoft os eventos de cancelamento.** Se o Arqimport baixa as notas da SEFAZ, ele recebe os cancelamentos.
   Sem certificado do nosso lado; depende da Riosoft (e de custo, se houver). Exige um endereço novo no Hub para os
   eventos (a `receber-nfe` não é tocada).
3. **Leitura completa por NSU (igual ao ADN).** Traria também o resumo de toda NF-e emitida para a P&F (confere se a
   Riosoft deixou alguma de fora). Mas, se o Arqimport já lê por NSU, dois leitores no mesmo CNPJ geram a rejeição 656 e
   bloqueio de 1 h — pode atrasar a própria entrada da Riosoft. Só com a Riosoft confirmando que não lê por NSU.

## Próximo passo sugerido

Decisão do Pedro entre 1 e 2 (as duas podem andar juntas: perguntar à Riosoft não custa). Para a 1: autorização do uso
estreito do certificado → pergunta à Riosoft → teste com 1 chave → desenho (tabela, rota "só situação" no erp-proxy
colada pelo Pedro, cron, tela, vigia).

## Testes de 01/12/2026 (autorizados pelo Pedro)

| NF-e | Resposta da SEFAZ | Leitura |
|---|---|---|
| 12118 Valéria Machado (nov) | 138 "Documento localizado", `nfeProc` completo | válida |
| 4160 Sterilex (28/09, R$ 2.016,47) | 138 | válida — nunca lançada no Alvo, enquanto a 4184 (30/09, mesmo valor) foi |
| 7210 DIP (23/07) | **632** "Solicitação fora de prazo, a NF-e não está mais disponível para download" | a consulta por chave da distribuição só alcança ~90 dias |
| 50081 Multi Mega Mix (10/11, R$ 31,39) | 138 | válida — nunca lançada |

Cerca de 1,3 s por consulta no gateway, nenhum consumo indevido. **Consequência para o desenho:** a conferência por
chave serve para notas de até ~90 dias — o que basta para conferir cada nota alguns dias depois da emissão. Para nota
mais velha, o serviço certo é a consulta de protocolo da SEFAZ do estado emissor (`NfeConsultaProtocolo`: situação 100
autorizada / 101 cancelada, com o evento, sem baixar a nota), que o erp-proxy ainda não tem (um endereço por estado).

## Busca de uma NF-e de fornecedor sabidamente cancelada (01/12/2026, sem consulta nova à SEFAZ)

Pedido do Pedro: achar no Hub uma NF-e **de fornecedor** (a P&F destinatária, o caso que interessa e o que a consulta
da distribuição atende) que já se saiba cancelada, para ver a resposta 653. Resultado: **o Hub não tem nenhuma.**

- `compras_nfe` (1.156 notas): `situacao = 'normal'` em todas; a Riosoft manda só o XML autorizado (`nfeProc`), nunca o
  evento de cancelamento. As 25 notas com "cancel"/"110111" no XML são falso positivo (texto "Prazo para cancelamento"
  da Allatra, ou os dígitos dentro da chave).
- Sinal indireto 1, **lançada no Alvo e depois excluída sem relançamento** (título com `ausente_no_alvo_em`, MovEstq
  `nao_encontrada` no rastreio, hoje fora do Alvo), nos últimos 85 dias: só a 50081 Multi Mega Mix, que a SEFAZ já
  disse válida (138). As outras 20 exclusões foram relançadas (troca de MovEstq).
- Sinal indireto 2, **par com mesmo valor** (fornecedor reemitindo), uma lançada e outra não: 4160 Sterilex e 50081
  Multi Mega Mix — as duas válidas (138, `nfeProc` completo).
- A fila `compras_nfe_fila_chaves` está vazia.

Por que é raro: a NF-e só pode ser cancelada, em regra, até 24 h depois da autorização, e a Riosoft entrega a nota no
Hub no dia seguinte — a cancelada costuma morrer antes de chegar. Na NFS-e o município aceita cancelamento muito
depois (os casos reais Orienteme 14246 e Axis 1372 estavam lançados e em aberto). Para ver um 653 de verdade: uma nota
que o fiscal saiba cancelada pelo fornecedor (telefonema, e-mail, o portal do Arqimport), dos últimos 90 dias.
