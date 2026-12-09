# NFE-24 — Ajuste: regime do fornecedor na janela do Cockpit (Edge v5)

OK do Pedro em 09/12/2026 ("pode", depois do rascunho). Pedido da tela "Onde vale o RAD" do Cockpit CBS ("Quero saber
quem deveria destacar e somar tudo"). A janela `exportar-notas-recebidas-cbs` (v5, resposta `v5-2026-12-09`) passa a
mandar o regime do fornecedor, como ele mesmo declarou no XML. Sem mudança de banco. Não toca na `receber-nfe`
(regra 1). **Publicada em 09/12/2026 às 18h48 (BRT)** com o OK do Pedro ("sim, pode publicar a v5") e conferida; o registro está no diário do `PLANO-NFE.md`.

## Problema → causa → impacto → solução → risco

- **Problema.** A tela "Onde vale o RAD" precisa separar dois grupos de fornecedores:
  - os do **regime normal**, que deveriam destacar a CBS e em 2027 geram crédito;
  - os do **Simples** e os **MEI**.

  Hoje o Cockpit não sabe o regime de cada fornecedor.
- **Causa.** A janela manda só valores e classificação. O regime está no próprio XML que ela já lê (CRT na NF-e, opSimpNac na NFS-e), mas não segue para o Cockpit.

  O cadastro de fornecedores do Cockpit (BrasilAPI) não resolve. Ele cobre poucos CNPJs e mostra o regime de **hoje**, não o do dia em que a nota foi emitida.
- **Impacto.** A soma de "quem deveria destacar" (147 fornecedores, R$ 3,75 mi de set a nov) foi feita à mão, por consulta no Balancete. A tela não se atualiza sozinha.
- **Solução.** A janela lê 5 campos a mais do XML que já carrega e os manda junto, sem interpretar nada.
- **Risco: baixo.**
  - A janela continua só de leitura, sobre os mesmos XMLs.
  - O Cockpit ignora campos que não conhece até a migration 018. Isso foi conferido na NFE-23-B: o Cockpit lê da resposta só os campos pelo nome.
  - Se um XML vier fora do padrão, o campo novo sai `null` e nada mais muda.
  - Para desfazer, basta republicar a v4.

## O que muda

**NF-e** (lido só dentro do `<emit>`):

| Campo | Vem de | Códigos |
|---|---|---|
| `crt` | `infNFe/emit/CRT` | 1 = Simples · 2 = Simples acima do sublimite · 3 = regime normal · 4 = MEI |
| `tp_regime_ibscbs` | `infNFe/emit/tpRegimeIBSCBS` (NT 2026.005, em produção a partir de 14/12/2026) | código cru. A tag existir já basta: o Simples optou pelo regime regular do IBS/CBS (ou a opção está pendente), e a nota conta como regime regular para todos os fins (NT 2026.005, §2.1, a mesma regra da NFE-23-A). `null` = a nota não traz a tag |

**NFS-e** (lido só dentro do `<prest>` da DPS, nunca do `<toma>` nem do `<interm>`):

| Campo | Vem de | Códigos (leiaute da NFS-e nacional; conferir o anexo antes de usar na tela do Cockpit) |
|---|---|---|
| `op_simp_nac` | `infDPS/prest/regTrib/opSimpNac` | 1 = não optante · 2 = MEI · 3 = ME/EPP do Simples |
| `reg_ap_trib_sn` | `infDPS/prest/regTrib/regApTribSN` | só vem no Simples: 1 = tributos federais e ISS pelo Simples · 2 = federais pelo Simples e ISS por fora · 3 = federais e ISS por fora |
| `reg_esp_trib` | `infDPS/prest/regTrib/regEspTrib` | 0 = nenhum · 1 = cooperativa · … · 6 = sociedade de profissionais · 9 = outros |

Regras:

- Tag ausente = `null`.
- Nota sem XML: todos os campos `null`.
- **Sem o campo** na resposta = janela anterior (v4 ou antes).
- Nada do fornecedor além do que já vai: CNPJ, nome e UF. A regra do "só CNPJ" (LGPD) continua igual.

Os campos de antes continuam iguais: valores, ICMS, Simples (`gTribSN`), itens, classificação e situação.

## Conferido nos dados reais (09/12/2026, só leitura)

Pré-voo: Hub = `hbtggrbauguukewiknew`, com 2.642 linhas em `compras_pedidos`.

**NF-e de 2026** (`compras_nfe`, `raw_xml`): 1.190 notas, **todas com `<CRT>` no `<emit>`**.

| CRT | Notas | Emitentes |
|---|--:|--:|
| 3 (normal) | 838 | 175 |
| 1 (Simples) | 336 | 129 |
| 4 (MEI) | 10 | 6 |
| 2 (Simples acima do sublimite) | 6 | 1 |

Nenhuma nota traz `tpRegimeIBSCBS` ainda, o que é esperado, porque a NT entra em 14/12.

**NFS-e de 2026** (`v_nfse_recebida` + `nfse_adn_doc.xml`): 1.578 notas, **todas com XML e com `<prest><regTrib>`**.

| opSimpNac | regApTribSN | regEspTrib | Notas | Prestadores |
|---|---|---|--:|--:|
| 1 (não optante) | — | 0 | 833 | 101 |
| 1 (não optante) | — | 6 | 10 | 2 |
| 3 (Simples) | 1 | 0 | 634 | 87 |
| 3 (Simples) | 2 | 0 | 29 | 4 |
| 3 (Simples) | 3 | 0 | 1 | 1 |
| 2 (MEI) | — | 0 | 71 | 27 |

- Nenhum XML de NFS-e traz um campo de opção do Simples pelo regime regular do IBS/CBS. Procurei por `tpRegime`, `RegimeIBSCBS` e `regIBSCBS` e não achei nenhum. Se o leiaute da NFS-e ganhar esse campo, ele entra como prompt novo.
- **O regime muda com o tempo.** Dos 505 fornecedores de 2026, 3 aparecem com dois regimes:
  - 2 em NF-e, que passaram de CRT 1 para CRT 3 (um em junho, outro em 07/12);
  - 1 em NFS-e, que passou de opSimpNac 1 para 3 (fevereiro).

  Por isso o regime vai **por nota**, como o fornecedor declarou naquele dia. Para dizer o regime atual, o Cockpit usa o da nota mais recente.

## Código (no branch)

- **`logica.ts`**, duas funções puras novas:
  - `regimeNfe(xml)` → `{ crt, tp_regime_ibscbs }`. Lê só o `<emit>`, com a mesma expressão que `valoresNfe` já usa.
  - `regimeNfse(xml)` → `{ op_simp_nac, reg_ap_trib_sn, reg_esp_trib }`. Lê só o `<prest>`.

  `montarNfe` e `montarNfse` ganham os campos no fim do objeto.
- **`index.ts`**: `VERSAO = "v5-2026-12-09"` (a data do código) e uma linha "v5 (NFE-24)" no cabeçalho.

  Nenhuma coluna nova na consulta: `raw_xml` (NF-e) e o XML do `nfse_adn_doc` (NFS-e) já vêm hoje.

## Testes (antes de publicar)

`deno test supabase/functions/exportar-notas-recebidas-cbs/logica.test.ts` (Deno 2.1.4): **15 de 15** passando. Os 12 de antes passam sem mudança; os 3 novos cobrem:

1. NF-e com CRT 3 e sem `tpRegimeIBSCBS` → `crt = "3"`, `tp_regime_ibscbs = null`.
2. NF-e com CRT 1 e `tpRegimeIBSCBS` no `<emit>` → os dois preenchidos. Os valores do `gTribSN` continuam fora (a regra da NFE-23-A não muda).
3. NF-e com CRT 4 (MEI) → `"4"`.
4. Sem XML → tudo `null`.
5. NFS-e com opSimpNac 3, regApTribSN 1 e regEspTrib 0 → os três.
6. NFS-e com opSimpNac 1 e sem regApTribSN → `reg_ap_trib_sn = null`.
7. NFS-e com tags de regime fora do `<prest>` → ignoradas.
8. `montarNfe` e `montarNfse`: campos novos presentes e os de antes iguais aos da v4.

`deno check index.ts` sem erro.

## Publicar

1. **Pré-voo.**
   - Hub: `select count(*) from public.compras_pedidos` dá 2.000 ou mais.
   - Cockpit: confirmar que é o `cbs-api` com `select count(*) from public.cbs_debito`.
   - A resposta em uso é `v4-2026-12-07`.
   - O corpo publicado hoje bate com o commit `6f3f787` (regra 3: md5 do que vai ser trocado).
2. **Deploy** da Edge `exportar-notas-recebidas-cbs` com `index.ts` + `logica.ts` do commit da v5, `verify_jwt = false` como antes (a autenticação é o `x-api-key`). Nenhum segredo novo.
3. **Horário**: longe da chamada do Cockpit. O job `cbs-notas-entrada` roda aos :05, :15, :25… de cada hora; publicar por volta dos :08.

## Conferir depois de publicar

1. **Antes**, no Cockpit, tirar a foto: `select modelo, count(*), sum(base_cbs), sum(valor_cbs), sum(valor_ibs) from public.cbs_nota_entrada group by 1;`
2. **Na primeira chamada do Cockpit depois do deploy**:
   - a resposta é `v5-2026-12-09`;
   - toda NF-e traz `crt`, e a contagem por código da página confere com a tabela acima;
   - toda NFS-e traz `op_simp_nac`;
   - não aparece nenhum `<` no JSON.
3. **Depois**:
   - a mesma consulta da foto dá os mesmos números (o Cockpit ainda ignora os campos novos);
   - a rodada termina sem erro em `cbs_entrada_rodada`;
   - no Hub, `cbs_exportacao_log` (linhas com `apos` começando por `recebidas:`) fica sem `erro`;
   - o tempo da chamada fica perto dos ~780 ms de hoje.

## Desfazer

Republicar a v4: `index.ts` e `logica.ts` do commit `6f3f787`, a mesma v4 publicada em 07/12/2026. O Cockpit ignora campos que não conhece, então voltar não quebra nada.

## Observação sobre o git

O código da janela, das versões v1 a v4, existe **só no branch `claude/bold-fermat-5rye15`**: a `main` do `finances-pf` não tem a pasta `supabase/functions/exportar-notas-recebidas-cbs`. A v5 sai do mesmo branch. Levar o branch para a `main` é outra decisão do Pedro, fora deste prompt.

## Próximo passo (Cockpit, migration 018, aguarda OK à parte)

No `reforma-tributaria-hub` (`motor-cbs/`, com o `_rollback.sql`):

- **Colunas novas** em `cbs_nota_entrada`, as cinco que vêm da janela: `crt`, `tp_regime_ibscbs`, `op_simp_nac`, `reg_ap_trib_sn` e `reg_esp_trib`.
- **Gravação**: `cbs_notas_entrada_sincronizar` passa a gravar esses campos. Resposta sem o campo mantém o que já está gravado, como nos itens da 017.
- **View**: `cbs_vw_nota_entrada` ganha no fim uma coluna `regime` já traduzida:
  - `regular` quando há `tp_regime_ibscbs`;
  - senão `normal` (CRT 3 ou opSimpNac 1);
  - `simples` (CRT 1 ou 2, ou opSimpNac 3);
  - `mei` (CRT 4 ou opSimpNac 2).
- **Preenchimento**: as notas antigas se preenchem sozinhas na rodada seguinte do job, que relê tudo desde 01/01/2026 de hora em hora. Não precisa de carga à parte.

Depois disso vem a tela: `src/lib/cbs/rad.ts` + teste, `src/routes/_cockpit/rad.tsx` e a linha no menu Mais.
