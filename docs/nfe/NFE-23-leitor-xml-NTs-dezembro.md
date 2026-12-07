# NFE-23 — Diagnóstico: leitor de XML de NF-e × tags novas de 14/12/2026

Pedido do Pedro (07/12/2026, depois do checklist de dezembro: "sim, prepare o diagnóstico do leitor de XML").
**Só leitura.** Nenhuma mudança de banco, de Edge ou de tela. A Edge `receber-nfe` não foi tocada (regra 1 do plano).

## 1. Pergunta

Em 14/12/2026 entram em produção as NTs 2026.005, 2026.006 e 2026.008 (e a 2025.002 v1.60). Os XML de NF-e que a
Riosoft manda ao Hub vão trazer tags novas. Algum leitor do Hub quebra? Algum passa a ler um valor errado?

## 2. O que muda no XML (lido nas NTs)

| NT | Tag nova | Onde | Produção | Observação |
|---|---|---|---|---|
| 2026.005 v1.01 (Simples Nacional) | `tpRegimeIBSCBS` | `emit` (C21a) | 14/12/2026 | Só para Simples com regime regular ou CRT 3 com opção pendente |
| | `cAtivSN` | `prod` (I17d) | 14/12/2026 | Código da atividade do Simples, por item |
| | `gTribSN` → `gIBSSN/pIBSSN/vIBSSN`, `gCBSSN/pCBSSN/vCBSSN` | `imposto/IBSCBS` do item (UB115a) | 14/12/2026 | **O Simples sem regime regular manda o IBS/CBS aqui, e não em `gIBSCBS`** |
| | `gTribSN` → `vIBSSN`, `vCBSSN` | `total/IBSCBSTot` (W59h) | 14/12/2026 | Soma dos itens (rejeições 1275–1284) |
| 2026.006 v1.02 (split payment) | `gPgtoVinc/gPgto` (atributos `nPag`, `idTransacao`) e evento 110300 | fim de `infNFe` (YC01) | 14/12/2026 | Preparatória: "não há exigência de preenchimento em 2026"; vigência prevista para 2027 |
| 2026.008 v1.02 (valor líquido) | `vUnComLiq`, `vProdLiq` | `prod` (sequência I11a) | 14/12/2026 | Valor **sem nenhum tributo** (nem o ICMS); "futuramente obrigatória" |
| | `vProdLiqTot` | `total` (W01a) | 14/12/2026 | Soma dos `vProdLiq` |
| | `ICMSPrevistoPagtoAntecip/vICMSPrevisto` | dentro de `ICMS` do item (NB01) | 14/12/2026; obrigatório em 01/03/2027 | Só em pagamento antecipado (`tpNFDebito = 06`) |
| 2025.002 v1.60 | — | — | 14/12/2026 | **Texto não lido** (não estava disponível). Ver §6 |

**Ponto ambíguo da NT 2026.008 sobre o `vProd`** (o campo que o Hub já lê):
- a observação do campo I11 diz: "A partir de 2027, os valores de IBS, CBS e IS **compõem** o Valor Total Bruto, exceto nas notas de importação";
- a introdução diz: "No campo vProd deve ser informado o valor total do produto ou serviço, **desconsiderados** os valores de IBS, CBS e IS";
- a regra VB01-10 ("implementação futura") escreve "vProd (contém vIBS, vCBS e vIS)", mas soma vIBS, vCBS e vIS de novo logo abaixo.

## 3. Quem lê XML de NF-e no Hub

| # | Leitor | Como lê | Veredito |
|---|---|---|---|
| 1 | Edge `receber-nfe` (entrada da Riosoft; publicada v11 = repositório) | Regex de tag exata (`<tag>valor</tag>`), blocos `ide`, `emit`, `ICMSTot`, `det nItem` e `prod`. Sem XSD | **Não quebra.** Tag nova é ignorada; `<vProd>` não casa com `<vProdLiq>` nem com `<vProdLiqTot>`, e `<vUnCom>` não casa com `<vUnComLiq>` |
| 2 | `src/services/parseNfeXml.ts` (upload manual) | Mesma regex, mais `pickDeep` nos blocos ICMS, PIS, COFINS e IPI do item | **Não quebra.** `<vICMS>` não casa com `<vICMSPrevisto>` |
| 3 | Edge `exportar-notas-recebidas-cbs` (`valoresNfe`, `icmsNfe`) → Cockpit CBS | `IBSCBSTot` → `vBCIBSCBS`, `gIBS/vIBS`, `gCBS/vCBS`; `ICMSTot` → vBC, vICMS, vProd, vFrete, vSeg, vOutro, vDesc, vIPI | **Não quebra, mas tem duas lacunas de significado** (§5) |
| 4 | Edge `exportar-notas-recebidas-balancete` | Manda o XML bruto, sem ler tags | Sem efeito |
| 5 | SQL: `nfe_pedidos_sugeridos`, `nfe_recebida_detalhe` | Regex de `infCpl`, `xPed`, `IE` e `xMun`/`UF` do emitente, `nProt` | Sem efeito (nenhuma dessas tags muda) |
| 6 | `cadastrar_nfe_da_fila` / sync-nfe-cron | Caminho do certificado | Desarmado (decisão de 30/10); fora do escopo |
| 7 | Edge `extrair-nfe` | Lê PDF com LLM, não XML | Fora do escopo |

**Prova com XML sintético** (todas as tags novas, 2 itens, emitente CRT 1; script executado com as funções reais de
`logica.ts` e uma cópia de `pick`/`block` da `receber-nfe`):

| Caso | Itens e totais (`receber-nfe` / `parseNfeXml`) | `valoresNfe` (Cockpit) |
|---|---|---|
| Simples sem regime regular (IBS/CBS em `gTribSN`, vCBSSN = 6,00) | cProd, vUnCom, vProd, xPed certos; total vProd 200,00 | `{ base: 200, cbs: null, ibs: 0 }`: **a CBS de 6,00 se perde** |
| Regime regular (`gCBS`) | iguais | `{ base: 200, cbs: 0, ibs: 0 }`: certo |

## 4. Medição (`compras_nfe`, NF-e emitidas em 2026, 07/12/2026)

- 1.168 NF-e; 712 com `IBSCBSTot`.
- Tags novas no XML: **0** em todas (`gTribSN`, `tpRegimeIBSCBS`, `cAtivSN`, `vProdLiq`, `vProdLiqTot`, `gPgtoVinc`, `vICMSPrevisto`).
- Por CRT do emitente: CRT 1 (Simples) **333** (29 já com `IBSCBS`); CRT 2: 6; CRT 3: 819; CRT 4 (MEI): 10.
- 41 notas com `IBSCBSTot` sem `gCBS`: todas CRT 3, CST 410, base 0. Saem com CBS `null` (na prática, zero). Sem ação.

## 5. Lacunas (nada quebra; o risco é ler um valor errado sem aviso)

**Lacuna 1: CBS do fornecedor do Simples.** A partir de 14/12/2026, o fornecedor do Simples sem regime regular manda o
IBS/CBS em `IBSCBSTot/gTribSN` (`vIBSSN`, `vCBSSN`), e não em `gIBS`/`gCBS`. `valoresNfe` não lê esse grupo, então o
Cockpit recebe CBS `null` e trata a compra como "sem CBS". O valor aparece de fato quando o Simples passa a destacar
IBS/CBS (2027). Pela LC 214/2025, art. 47, §9º, II, o crédito de compra do Simples é o IBS/CBS pago no Simples, e é
justamente esse valor que fica de fora. Alcance: **333 de 1.168 NF-e de 2026 (28,5%)** são de emitente CRT 1.

**Lacuna 2: o `vProd` de 2027.** Se valer a leitura "IBS, CBS e IS compõem o vProd a partir de 2027" (§2), passam a
vir com IBS/CBS dentro:
- `valor_produtos` da nota e `valor_total` do item no Hub (`receber-nfe` e `parseNfeXml`);
- o `valor_mercadoria` que o Cockpit usa para ver se o IBS/CBS entrou na base do ICMS (NFE-22-A). Com o IBS/CBS
  dentro da "mercadoria", uma base do ICMS que inclui IBS/CBS fica igual à mercadoria e o Cockpit lê **"sem IBS/CBS na
  base"**: o contrário do certo.

O `vProdLiq` **não** resolve sozinho: é o valor sem nenhum tributo (sem o ICMS também), diferente do `vProd` de hoje.

## 6. Propostas (cada uma é um prompt novo e precisa de ordem do Pedro)

1. **Edge `exportar-notas-recebidas-cbs` v3**: ler `IBSCBSTot/gTribSN` (`vCBSSN`, `vIBSSN`) e mandar à parte, com a
   marca de que a nota é do Simples; o Cockpit soma como crédito do Simples. Sem mudança de banco. Fazer antes das
   primeiras notas de janeiro/2027.
2. **`vProd` de 2027**: perguntar à Riosoft como o Alvo vai preencher o `vProd` nas notas de 2027 e medir as primeiras
   notas reais de janeiro antes de mudar qualquer coisa. Se o IBS/CBS vier dentro, a correção é descontar
   vIBS + vCBS (+ vIS) do `vProd` fora da importação (CFOP 3.xxx), na Edge do Cockpit e, se o Pedro quiser, nas telas do Hub.
3. **Medir de novo** depois de 14/12/2026 (primeiras tags novas) e em janeiro/2027 (primeiras notas do Simples com
   `gTribSN` e o `vProd` novo). A consulta da §4 pode ser repetida como está.
4. **NT 2025.002 v1.60**: ler o texto quando estiver disponível. Pelo desenho dos leitores (regex de tag exata, sem
   XSD), tag nova não quebra nada; o único risco é uma tag que já lemos mudar de significado.

Nenhuma mudança na `receber-nfe` é necessária.
