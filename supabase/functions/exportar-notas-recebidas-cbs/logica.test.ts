// deno test supabase/functions/exportar-notas-recebidas-cbs/logica.test.ts
import { assert, assertEquals } from "jsr:@std/assert@1.0.8";
import {
  chaveConfere, classificacaoNfse, cnpj, icmsNfe, itensNfe, lerPedido, montarNfe, montarNfse, regimeNfe, regimeNfse,
  valoresNfe, valoresNfse,
} from "./logica.ts";

const HOJE = "2026-11-26";
const NFE44 = "35261111222333000181550010000001231000000010";
const NFSE50 = "35503081112223330001810000000000012326110000000010";

// Trechos com o formato real (NT 2025.002 e NFS-e nacional); números e chaves fictícios.
const XML_NFE = `<nfeProc><NFe><infNFe><total><ICMSTot><vBC>4329.99</vBC><vICMS>519.60</vICMS><vProd>4300.00</vProd><vFrete>29.99</vFrete><vDesc>0.00</vDesc><vIPI>0.00</vIPI><vNF>4329.99</vNF></ICMSTot>
  <IBSCBSTot>
    <vBCIBSCBS>4329.99</vBCIBSCBS>
    <gIBS><gIBSUF><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSUF>4.33</vIBSUF></gIBSUF>
      <gIBSMun><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSMun>0.00</vIBSMun></gIBSMun>
      <vIBS>4.33</vIBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gIBS>
    <gCBS><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vCBS>38.97</vCBS><vCredPres>0.00</vCredPres></gCBS>
  </IBSCBSTot></total></infNFe></NFe></nfeProc>`;
const XML_NFSE = `<NFSe><infNFSe><IBSCBS><valores><vBC>587.72</vBC></valores>
  <totCIBS><vTotNF>587.72</vTotNF><gIBS><vIBSTot>0.41</vIBSTot><gIBSUFTot><vIBSUF>0.41</vIBSUF></gIBSUFTot>
  <gIBSMunTot><vIBSMun>0.00</vIBSMun></gIBSMunTot></gIBS><gCBS><vCBS>3.70</vCBS></gCBS></totCIBS></IBSCBS>
  <DPS><infDPS><serie>900</serie><dCompet>2026-11-25</dCompet><IBSCBS><cClassTrib>000001</cClassTrib><valores><vBC>1.00</vBC></valores></IBSCBS></infDPS></DPS>
  </infNFSe></NFSe>`;

Deno.test("chave: só a igual passa", () => {
  assert(chaveConfere("abc123", "abc123"));
  assert(!chaveConfere("abc124", "abc123"));
  assert(!chaveConfere(null, "abc123"));
  assert(!chaveConfere("abc123", ""));
});

Deno.test("pedido: tipo obrigatório, desde válido, apos é uma chave, limite de 1 a 300", () => {
  assertEquals(lerPedido({ tipo: "nfe" }, HOJE), { tipo: "nfe", desde: "2026-01-01", apos: null, limite: 100 });
  assertEquals(lerPedido({ tipo: "nfse", apos: NFSE50, limite: 999 }, HOJE), {
    tipo: "nfse", desde: "2026-01-01", apos: NFSE50, limite: 300,
  });
  assertEquals(lerPedido({ tipo: "cte" }, HOJE), { erro: "tipo deve ser 'nfe' ou 'nfse'" });
  assert("erro" in lerPedido({ tipo: "nfe", desde: "2026-11-27" }, HOJE));
  assert("erro" in lerPedido({ tipo: "nfe", apos: "1; drop table" }, HOJE));
  assert("erro" in lerPedido(null, HOJE));
});

Deno.test("só CNPJ sai do Hub (LGPD)", () => {
  assertEquals(cnpj("11.222.333/0001-81"), "11222333000181");
  assertEquals(cnpj("12345678901"), null);
  assertEquals(cnpj(null), null);
});

Deno.test("NF-e: valores do IBSCBSTot; sem o grupo, null", () => {
  const nada = { cbs_simples: null, ibs_simples: null };
  assertEquals(valoresNfe(XML_NFE), { base: 4329.99, cbs: 38.97, ibs: 4.33, ...nada });
  assertEquals(valoresNfe("<NFe><total><ICMSTot/></total></NFe>"), { base: null, cbs: null, ibs: null, ...nada });
  assertEquals(valoresNfe(null), { base: null, cbs: null, ibs: null, ...nada });
});

Deno.test("NFS-e: o grupo da nota (com totCIBS), não o da DPS; competência e série da DPS", () => {
  assertEquals(valoresNfse(XML_NFSE), { base: 587.72, cbs: 3.7, ibs: 0.41, competencia: "2026-11-25", serie: "900" });
  const semCbs = valoresNfse("<NFSe><DPS><infDPS><serie>1</serie><dCompet>2026-10-31</dCompet></infDPS></DPS></NFSe>");
  assertEquals(semCbs, { base: null, cbs: null, ibs: null, competencia: "2026-10-31", serie: "1" });
});

Deno.test("montagem: sem XML na saída, CPF sem número nem nome, NFS-e cancelada", () => {
  const nfe = montarNfe({
    chave_acesso: NFE44, serie: "1", numero: "123", data_emissao: "2026-11-20", emitente_cnpj: "11222333000181",
    emitente_nome: "Fornecedor Exemplo", emitente_uf: "SP", valor_total: 4329.99, imported_at: "2026-11-20T15:00:00Z",
    raw_xml: XML_NFE,
  });
  assertEquals(nfe.valor_cbs, 38.97);
  assertEquals(nfe.cancelada, null);
  assert(!JSON.stringify(nfe).includes("<"));
  const nfse = montarNfse({
    chave_acesso: NFSE50, numero: "39", data_emissao: "2026-11-25", prestador_doc: "12345678901",
    prestador_nome: "Pessoa Física", valor_servico: 587.72, situacao_fisco: "cancelada", situacao_alvo: "nao_lancada",
  }, XML_NFSE);
  assertEquals(nfse.emitente_cnpj, null);
  assertEquals(nfse.emitente_nome, null);
  assertEquals(nfse.cancelada, true);
  assertEquals(nfse.valor_cbs, 3.7);
});

Deno.test("NF-e: ICMS da nota (NFE-22-A): base, valor, mercadoria e IPI", () => {
  assertEquals(icmsNfe(XML_NFE), { base_icms: 4329.99, valor_icms: 519.6, valor_mercadoria: 4329.99, valor_ipi: 0 });
  assertEquals(icmsNfe("<NFe/>"), { base_icms: null, valor_icms: null, valor_mercadoria: null, valor_ipi: null });
  const nfe = montarNfe({ chave_acesso: NFE44, raw_xml: XML_NFE, emitente_cnpj: "11222333000181" });
  assertEquals(nfe.base_icms, 4329.99);
  assertEquals(nfe.valor_mercadoria, 4329.99);
});

// NFE-23-A: NT 2026.005 (Simples Nacional). Formato da NT; números fictícios. O gTribSN dos itens fica fora do total.
const nfeSimples = (emit: string, ibscbsTot: string) => `<nfeProc><NFe><infNFe><emit><CNPJ>11222333000181</CNPJ>${emit}</emit>
  <det nItem="1"><prod><cAtivSN>1</cAtivSN><vProd>100.00</vProd></prod><imposto><IBSCBS><CST>000</CST>
    <gTribSN><gIBSSN><pIBSSN>0.1000</pIBSSN><vIBSSN>0.08</vIBSSN></gIBSSN><gCBSSN><pCBSSN>2.5000</pCBSSN><vCBSSN>2.50</vCBSSN></gCBSSN></gTribSN></IBSCBS></imposto></det>
  <det nItem="2"><prod><cAtivSN>1</cAtivSN><vProd>140.00</vProd></prod><imposto><IBSCBS><CST>000</CST>
    <gTribSN><gIBSSN><pIBSSN>0.1000</pIBSSN><vIBSSN>0.12</vIBSSN></gIBSSN><gCBSSN><pCBSSN>2.5000</pCBSSN><vCBSSN>3.50</vCBSSN></gCBSSN></gTribSN></IBSCBS></imposto></det>
  <total><ICMSTot><vBC>0.00</vBC><vICMS>0.00</vICMS><vProd>240.00</vProd><vNF>240.00</vNF></ICMSTot>
  <IBSCBSTot>${ibscbsTot}</IBSCBSTot></total></infNFe></NFe></nfeProc>`;
const GIBS = (v: string) => `<gIBS><gIBSUF><vIBSUF>${v}</vIBSUF></gIBSUF><gIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>${v}</vIBS></gIBS>`;

Deno.test("NF-e do Simples (NFE-23-A): IBS/CBS do gTribSN à parte, sem mexer em cbs/ibs", () => {
  // CRT 1 sem regime regular: só o gTribSN tem valor.
  const crt1 = nfeSimples("<CRT>1</CRT>", `<vBCIBSCBS>0.00</vBCIBSCBS>${GIBS("0.00")}<gCBS><vCBS>0.00</vCBS></gCBS>
    <gTribSN><vIBSSN>0.20</vIBSSN><vCBSSN>6.00</vCBSSN></gTribSN>`);
  assertEquals(valoresNfe(crt1), { base: 0, cbs: 0, ibs: 0, cbs_simples: 6, ibs_simples: 0.2 });
  // CRT 1 sem gIBS/gCBS no total: cbs/ibs ficam null, o Simples vem igual.
  const soSn = nfeSimples("<CRT>1</CRT>", "<vBCIBSCBS>0.00</vBCIBSCBS><gTribSN><vIBSSN>0.20</vIBSSN><vCBSSN>6.00</vCBSSN></gTribSN>");
  assertEquals(valoresNfe(soSn), { base: 0, cbs: null, ibs: null, cbs_simples: 6, ibs_simples: 0.2 });
  // CRT 2 acima do sublimite: IBS normal em gIBS, CBS zerada em gCBS, CBS do Simples em gTribSN.
  const crt2 = nfeSimples("<CRT>2</CRT>", `<vBCIBSCBS>240.00</vBCIBSCBS>${GIBS("0.24")}<gCBS><vCBS>0.00</vCBS></gCBS>
    <gTribSN><vIBSSN>0.00</vIBSSN><vCBSSN>6.00</vCBSSN></gTribSN>`);
  assertEquals(valoresNfe(crt2), { base: 240, cbs: 0, ibs: 0.24, cbs_simples: 6, ibs_simples: 0 });
  // CRT 3 com opção pelo Simples pendente (tpRegimeIBSCBS = 2): vale o regime regular; o gTribSN fica de fora.
  const pendente = nfeSimples("<CRT>3</CRT><tpRegimeIBSCBS>2</tpRegimeIBSCBS>", `<vBCIBSCBS>240.00</vBCIBSCBS>${GIBS("0.24")}
    <gCBS><vCBS>2.16</vCBS></gCBS><gTribSN><vIBSSN>0.20</vIBSSN><vCBSSN>6.00</vCBSSN></gTribSN>`);
  assertEquals(valoresNfe(pendente), { base: 240, cbs: 2.16, ibs: 0.24, cbs_simples: null, ibs_simples: null });
  // Simples que optou pelo regime regular (tpRegimeIBSCBS = 1): sem gTribSN, como qualquer nota regular.
  const optou = nfeSimples("<CRT>1</CRT><tpRegimeIBSCBS>1</tpRegimeIBSCBS>", `<vBCIBSCBS>240.00</vBCIBSCBS>${GIBS("0.24")}<gCBS><vCBS>2.16</vCBS></gCBS>`);
  assertEquals(valoresNfe(optou), { base: 240, cbs: 2.16, ibs: 0.24, cbs_simples: null, ibs_simples: null });
  // Na montagem: os dois campos novos; a nota regular de antes sai com eles null.
  const nfe = montarNfe({ chave_acesso: NFE44, raw_xml: crt1, emitente_cnpj: "11222333000181" });
  assertEquals([nfe.valor_cbs, nfe.valor_ibs, nfe.valor_cbs_simples, nfe.valor_ibs_simples], [0, 0, 6, 0.2]);
  const antiga = montarNfe({ chave_acesso: NFE44, raw_xml: XML_NFE, emitente_cnpj: "11222333000181" });
  assertEquals([antiga.valor_cbs, antiga.valor_cbs_simples, antiga.valor_ibs_simples], [38.97, null, null]);
});

// NFE-23-B: itens no formato real do XML (NT 2025.002), com quebras de linha; números e produtos fictícios.
const DET_200004 = `<det nItem="1">
  <prod><cProd>000560</cProd><xProd>PRODUTO A</xProd><NCM>90183929</NCM><cBenef>XX000000</cBenef><CFOP>6102</CFOP>
    <vProd>3900.00</vProd></prod>
  <imposto><ICMS><ICMS40><orig>0</orig><CST>40</CST></ICMS40></ICMS>
    <PIS><PISAliq><CST>01</CST><vBC>3900.00</vBC></PISAliq></PIS>
    <IBSCBS>
      <CST>200</CST>
      <cClassTrib>200004</cClassTrib>
      <gIBSCBS>
        <vBC>3757.65</vBC>
        <gIBSUF><pIBSUF>0.10</pIBSUF><gRed><pRedAliq>100.00</pRedAliq><pAliqEfet>0.00</pAliqEfet></gRed><vIBSUF>0.00</vIBSUF></gIBSUF>
        <gIBSMun><pIBSMun>0.00</pIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun>
        <vIBS>0.00</vIBS>
        <gCBS><pCBS>0.90</pCBS><gRed><pRedAliq>100.00</pRedAliq><pAliqEfet>0.00</pAliqEfet></gRed><vCBS>0.00</vCBS></gCBS>
      </gIBSCBS>
    </IBSCBS>
  </imposto>
</det>`;
const DET_000001 = `<det nItem='2'><prod><NCM>39269090</NCM><CFOP>5102</CFOP><vProd>200.00</vProd></prod>
  <imposto><IPI><IPITrib><CST>99</CST></IPITrib></IPI><IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib>
  <gIBSCBS><vBC>200.00</vBC><gIBSUF><pIBSUF>0.10</pIBSUF><vIBSUF>0.20</vIBSUF></gIBSUF>
  <gIBSMun><pIBSMun>0.00</pIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>0.20</vIBS>
  <gCBS><pCBS>0.90</pCBS><vCBS>1.80</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det>`;
const DET_SEM = `<det nItem="3"><prod><NCM>84713012</NCM><CFOP>5102</CFOP><vProd>50.00</vProd></prod>
  <imposto><ICMS><ICMS00><CST>00</CST></ICMS00></ICMS></imposto></det>`;
const xmlItens = (...dets: string[]) =>
  `<nfeProc><NFe><infNFe>${dets.join("\n")}<total><ICMSTot><vProd>4150.00</vProd></ICMSTot></total></infNFe></NFe></nfeProc>`;

Deno.test("itens da NF-e (NFE-23-B): classificação do IBS/CBS do item, não os CST de ICMS/PIS/IPI", () => {
  const itens = itensNfe(xmlItens(DET_200004, DET_000001, DET_SEM));
  assertEquals(itens, [
    {
      n_item: 1, ncm: "90183929", cfop: "6102", valor: 3900, cst: "200", cclasstrib: "200004", base_cbs: 3757.65,
      p_cbs: 0.9, p_red_cbs: 100, valor_cbs: 0, p_ibs_uf: 0.1, p_ibs_mun: 0, valor_ibs: 0,
    },
    {
      n_item: 2, ncm: "39269090", cfop: "5102", valor: 200, cst: "000", cclasstrib: "000001", base_cbs: 200,
      p_cbs: 0.9, valor_cbs: 1.8, p_ibs_uf: 0.1, p_ibs_mun: 0, valor_ibs: 0.2,
    },
    // Sem o grupo IBSCBS: só NCM, CFOP e valor (o CST 00 é do ICMS).
    { n_item: 3, ncm: "84713012", cfop: "5102", valor: 50 },
  ]);
  assertEquals(itensNfe(null), []);
  assertEquals(itensNfe("<NFe><infNFe><total/></infNFe></NFe>"), []);
  // A soma da CBS dos itens confere com a da nota de teste.
  assertEquals(itens.reduce((s, i) => s + (i.valor_cbs ?? 0), 0), 1.8);
});

Deno.test("itens do Simples (gTribSN no item): CST sem cClassTrib nem valores do regime regular", () => {
  const xml = nfeSimples("<CRT>1</CRT>", "<vBCIBSCBS>0.00</vBCIBSCBS><gTribSN><vIBSSN>0.20</vIBSSN><vCBSSN>6.00</vCBSSN></gTribSN>");
  assertEquals(itensNfe(xml), [{ n_item: 1, valor: 100, cst: "000" }, { n_item: 2, valor: 140, cst: "000" }]);
});

Deno.test("NFS-e (NFE-23-B): CST e cClassTrib do gIBSCBS da DPS", () => {
  const xml = `<NFSe><infNFSe><IBSCBS><valores><vBC>481.20</vBC></valores><totCIBS><gCBS><vCBS>4.33</vCBS></gCBS></totCIBS></IBSCBS>
    <valores><trib><tribFed><piscofins><CST>01</CST></piscofins></tribFed></trib></valores>
    <DPS><infDPS><IBSCBS><finNFSe>0</finNFSe><valores><trib><gIBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib></gIBSCBS></trib></valores></IBSCBS></infDPS></DPS></infNFSe></NFSe>`;
  assertEquals(classificacaoNfse(xml), { cst: "000", cclasstrib: "000001" });
  assertEquals(classificacaoNfse(XML_NFSE), { cst: null, cclasstrib: null });
  assertEquals(classificacaoNfse(null), { cst: null, cclasstrib: null });
  const nfse = montarNfse({ chave_acesso: NFSE50, numero: "1", prestador_doc: "11222333000181" }, xml);
  assertEquals([nfse.cst, nfse.cclasstrib, nfse.valor_cbs], ["000", "000001", 4.33]);
});

Deno.test("montagem (NFE-23-B): NF-e com itens; sem XML, lista vazia; nada do produto além de NCM", () => {
  const nfe = montarNfe({ chave_acesso: NFE44, raw_xml: xmlItens(DET_200004), emitente_cnpj: "11222333000181" });
  assertEquals(nfe.itens.length, 1);
  assertEquals(nfe.itens[0].cclasstrib, "200004");
  assert(!JSON.stringify(nfe).includes("PRODUTO A"));
  assert(!JSON.stringify(nfe).includes("000560"));
  assertEquals(montarNfe({ chave_acesso: NFE44, raw_xml: null }).itens, []);
});

// NFE-24: regime do fornecedor. Estrutura conferida nos XMLs reais de 2026 (um <emit> com um <CRT> em cada NF-e; um
// <prest> com um <regTrib> em cada NFS-e); números e documentos fictícios.
const emitNfe = (regime: string) => `<nfeProc><NFe><infNFe><emit>
  <CNPJ>11222333000181</CNPJ>
  <xNome>Fornecedor Exemplo</xNome>
  <enderEmit><xLgr>Rua A</xLgr><UF>SP</UF></enderEmit>
  <IE>123456789</IE>
  ${regime}
</emit><dest><CNPJ>99888777000166</CNPJ><enderDest><UF>SP</UF></enderDest><IE>987654321</IE></dest>
<total><ICMSTot><vProd>100.00</vProd></ICMSTot></total></infNFe></NFe></nfeProc>`;
const prestNfse = (regTrib: string, fora = "") => `<NFSe><infNFSe><emit><CNPJ>11222333000181</CNPJ></emit>
  <DPS><infDPS><serie>1</serie><dCompet>2026-12-01</dCompet>
    <prest><CNPJ>11222333000181</CNPJ><IM>123</IM><fone>1100000000</fone><regTrib>${regTrib}</regTrib></prest>
    <toma><CNPJ>99888777000166</CNPJ>${fora}</toma>
  </infDPS></DPS></infNFSe></NFSe>`;

Deno.test("regime da NF-e (NFE-24): CRT e tpRegimeIBSCBS do emitente, códigos crus", () => {
  assertEquals(regimeNfe(emitNfe("<CRT>3</CRT>")), { crt: "3", tp_regime_ibscbs: null });
  assertEquals(regimeNfe(emitNfe("<CRT>4</CRT>")), { crt: "4", tp_regime_ibscbs: null });
  assertEquals(regimeNfe(emitNfe("<CRT>1</CRT><tpRegimeIBSCBS>1</tpRegimeIBSCBS>")), { crt: "1", tp_regime_ibscbs: "1" });
  assertEquals(regimeNfe(null), { crt: null, tp_regime_ibscbs: null });
  // Sem <emit> (ou CRT fora dele): nada.
  assertEquals(regimeNfe("<NFe><infNFe><dest><CRT>3</CRT></dest></infNFe></NFe>"), { crt: null, tp_regime_ibscbs: null });
  // A regra da NFE-23-A não muda: com tpRegimeIBSCBS, o gTribSN fica de fora dos valores.
  const optou = nfeSimples("<CRT>1</CRT><tpRegimeIBSCBS>1</tpRegimeIBSCBS>", "<vBCIBSCBS>240.00</vBCIBSCBS><gTribSN><vIBSSN>0.20</vIBSSN><vCBSSN>6.00</vCBSSN></gTribSN>");
  assertEquals(regimeNfe(optou), { crt: "1", tp_regime_ibscbs: "1" });
  assertEquals(valoresNfe(optou).cbs_simples, null);
});

Deno.test("regime da NFS-e (NFE-24): opSimpNac, regApTribSN e regEspTrib só do prestador", () => {
  assertEquals(
    regimeNfse(prestNfse("<opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN><regEspTrib>0</regEspTrib>")),
    { op_simp_nac: "3", reg_ap_trib_sn: "1", reg_esp_trib: "0" },
  );
  assertEquals(
    regimeNfse(prestNfse("<opSimpNac>1</opSimpNac><regEspTrib>6</regEspTrib>")),
    { op_simp_nac: "1", reg_ap_trib_sn: null, reg_esp_trib: "6" },
  );
  // Tags de regime fora do <prest> (aqui, no tomador) não contam.
  const fora = prestNfse("<opSimpNac>2</opSimpNac>", "<regTrib><opSimpNac>3</opSimpNac><regEspTrib>1</regEspTrib></regTrib>");
  assertEquals(regimeNfse(fora), { op_simp_nac: "2", reg_ap_trib_sn: null, reg_esp_trib: null });
  assertEquals(regimeNfse(XML_NFSE), { op_simp_nac: null, reg_ap_trib_sn: null, reg_esp_trib: null });
  assertEquals(regimeNfse(null), { op_simp_nac: null, reg_ap_trib_sn: null, reg_esp_trib: null });
});

Deno.test("montagem (NFE-24): campos do regime no fim; os de antes iguais", () => {
  const nfe = montarNfe({ chave_acesso: NFE44, raw_xml: emitNfe("<CRT>3</CRT>"), emitente_cnpj: "11222333000181" });
  assertEquals([nfe.crt, nfe.tp_regime_ibscbs], ["3", null]);
  const antiga = montarNfe({ chave_acesso: NFE44, raw_xml: XML_NFE, emitente_cnpj: "11222333000181" });
  assertEquals([antiga.valor_cbs, antiga.base_icms, antiga.crt, antiga.tp_regime_ibscbs], [38.97, 4329.99, null, null]);
  assert(!JSON.stringify(nfe).includes("<"));
  const nfse = montarNfse(
    { chave_acesso: NFSE50, numero: "1", prestador_doc: "11222333000181", prestador_nome: "Prestador Exemplo" },
    prestNfse("<opSimpNac>2</opSimpNac><regEspTrib>0</regEspTrib>"),
  );
  assertEquals([nfse.op_simp_nac, nfse.reg_ap_trib_sn, nfse.reg_esp_trib], ["2", null, "0"]);
  assertEquals([nfse.emitente_cnpj, nfse.serie, nfse.competencia], ["11222333000181", "1", "2026-12-01"]);
  const semXml = montarNfse({ chave_acesso: NFSE50, prestador_doc: "11222333000181" }, null);
  assertEquals([semXml.op_simp_nac, semXml.reg_ap_trib_sn, semXml.reg_esp_trib], [null, null, null]);
});
