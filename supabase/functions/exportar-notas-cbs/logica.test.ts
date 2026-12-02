// deno test supabase/functions/exportar-notas-cbs/logica.test.ts
import { assert, assertEquals } from "jsr:@std/assert@1.0.8";
import { chaveConfere, dataValida, lerPedido } from "./logica.ts";

Deno.test("chave: só a igual passa", () => {
  assert(chaveConfere("abc123", "abc123"));
  assert(!chaveConfere("abc124", "abc123"));
  assert(!chaveConfere("abc12", "abc123"));
  assert(!chaveConfere(null, "abc123"));
  assert(!chaveConfere("", ""));
});

Deno.test("data: formato, calendário e faixa", () => {
  assert(dataValida("2026-01-01", "2026-11-12"));
  assert(!dataValida("2026-02-30", "2026-11-12"));
  assert(!dataValida("2023-12-31", "2026-11-12"));
  assert(!dataValida("2026-11-13", "2026-11-12"));
  assert(!dataValida("01/01/2026", "2026-11-12"));
});

Deno.test("pedido: padrões, limites e chave da página", () => {
  assertEquals(lerPedido({}, "2026-11-12"), { desde: "2026-01-01", apos: null, limite: 500 });
  assertEquals(
    lerPedido({ desde: "2025-06-01", apos: { modelo: "NF-e", serie: "1", numero: 4593 }, limite: 5000 }, "2026-11-12"),
    { desde: "2025-06-01", apos: { modelo: "NF-e", serie: "1", numero: 4593 }, limite: 1000 },
  );
  assertEquals(lerPedido({ limite: 0 }, "2026-11-12"), { desde: "2026-01-01", apos: null, limite: 1 });
  assert("erro" in lerPedido(null, "2026-11-12"));
  assert("erro" in lerPedido({ desde: "ontem" }, "2026-11-12"));
  assert("erro" in lerPedido({ apos: { modelo: "NF-e", serie: "1", numero: "4593" } }, "2026-11-12"));
  assert("erro" in lerPedido({ apos: { modelo: "x'; drop", serie: "1", numero: 1 } }, "2026-11-12"));
  assert("erro" in lerPedido({ apos: "NF-e|1|4593" }, "2026-11-12"));
});

// ---------------------------------------------------------------- VND-10-B
import { indiceNacional, lerXmlNacional, noNacional } from "./logica.ts";

const xmlCom = `<NFSe><infNFSe><nNFSe>442</nNFSe><IBSCBS><valores><fed><pCBS>0.90</pCBS></fed></valores>
<totCIBS><gCBS><vCBS>1605.89</vCBS></gCBS></totCIBS></IBSCBS><DPS><infDPS><serie>10000</serie><nDPS>442</nDPS>
<piscofins><CST>08</CST></piscofins><IBSCBS><valores><trib><gIBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib>
</gIBSCBS></trib></valores></IBSCBS></infDPS></DPS></infNFSe></NFSe>`;
const xmlSem = `<NFSe><infNFSe><nNFSe>445</nNFSe><DPS><infDPS><serie>10000</serie><nDPS>445</nDPS>
<piscofins><CST>08</CST></piscofins></infDPS></DPS></infNFSe></NFSe>`;

Deno.test("XML nacional: CST do grupo IBS/CBS (não o de PIS/Cofins), cClassTrib e vCBS", () => {
  assertEquals(lerXmlNacional(xmlCom), { nDPS: 442, temIbsCbs: true, cst: "000", cClassTrib: "000001", vCBS: 1605.89 });
  assertEquals(lerXmlNacional(xmlSem), { nDPS: 445, temIbsCbs: false, cst: null, cClassTrib: null, vCBS: null });
  assertEquals(lerXmlNacional(null).nDPS, null);
});

Deno.test("nacional: liga pelo nDPS; cancelamento; substituição prefere a não cancelada", () => {
  const doc = (chave: string, numero: string, xml: string, data: string) =>
    ({ chave_acesso: chave, numero, data_emissao: data, valor_servico: "100.00", xml, lido_em: "2026-11-26T10:00:00Z" });
  const docs = [
    doc("A442", "442", xmlCom, "2026-11-09T10:00:00-03:00"),
    doc("A445", "445", xmlSem, "2026-11-17T10:00:00-03:00"),
    doc("B445", "450", xmlSem, "2026-11-18T10:00:00-03:00"), // mesma DPS, substituída
  ];
  const eventos = [{ chave_acesso: "B445", tipo_evento: "CANCELAMENTO_POR_SUBSTITUICAO" }, { chave_acesso: "X", tipo_evento: "CONFIRMACAO_TOMADOR" }];
  const indice = indiceNacional(docs, eventos);
  const n442 = noNacional(442, indice, "2026-12-02T13:01:04Z");
  assertEquals(n442.encontrada, true);
  assertEquals(n442.numero_nfse, 442);
  assertEquals(n442.emissao, "2026-11-09");
  assertEquals(n442.valor, 100);
  assertEquals([n442.tem_ibscbs, n442.cst, n442.cclasstrib, n442.vcbs], [true, "000", "000001", 1605.89]);
  const n445 = noNacional(445, indice, null);
  assertEquals([n445.chave, n445.cancelada, n445.tem_ibscbs], ["A445", false, false]);
  assertEquals(noNacional(446, indice, "2026-12-02T13:01:04Z"), { encontrada: false, ultima_leitura: "2026-12-02T13:01:04Z" });
  // Só a cancelada com a DPS: aparece como cancelada (e substituída)
  const so = indiceNacional([docs[2]], eventos);
  assertEquals([so.get(445)?.cancelada, so.get(445)?.substituida], [true, true]);
});
