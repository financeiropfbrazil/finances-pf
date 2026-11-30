import { assertEquals } from "jsr:@std/assert@1";
import { chaveConfere, lerAcao, lerChaveAcesso, pareceePdf } from "./logica.ts";

const CHAVE = "35498051260003548000117000000000921226116573472024"; // ARPROM 9212

Deno.test("segredo: só o igual confere", () => {
  assertEquals(chaveConfere("abc123", "abc123"), true);
  assertEquals(chaveConfere("abc124", "abc123"), false);
  assertEquals(chaveConfere("abc12", "abc123"), false);
  assertEquals(chaveConfere(null, "abc123"), false);
  assertEquals(chaveConfere("", ""), false);
});

Deno.test("chave de acesso: exatamente 50 dígitos", () => {
  assertEquals(lerChaveAcesso({ chave_acesso: CHAVE }), CHAVE);
  assertEquals(lerChaveAcesso({ chave_acesso: ` ${CHAVE} ` }), CHAVE);
  assertEquals(lerChaveAcesso({ chave_acesso: CHAVE.slice(1) }), null);
  assertEquals(lerChaveAcesso({ chave_acesso: CHAVE + "1" }), null);
  assertEquals(lerChaveAcesso({ chave_acesso: CHAVE.replace("3", "x") }), null);
  assertEquals(lerChaveAcesso({ chave_acesso: "%" }), null);
  assertEquals(lerChaveAcesso({ chave_acesso: 12345 }), null);
  assertEquals(lerChaveAcesso(null), null);
  assertEquals(lerChaveAcesso("texto"), null);
});

Deno.test("só PDF", () => {
  assertEquals(pareceePdf(new TextEncoder().encode("%PDF-1.7 ...")), true);
  assertEquals(pareceePdf(new TextEncoder().encode("<html>")), false);
  assertEquals(pareceePdf(new Uint8Array()), false);
});

Deno.test("ação: boleto (padrão) ou fila; o resto é recusado", () => {
  assertEquals(lerAcao({ chave_acesso: CHAVE }), "boleto");
  assertEquals(lerAcao({ acao: "boleto", chave_acesso: CHAVE }), "boleto");
  assertEquals(lerAcao({ acao: "fila" }), "fila");
  assertEquals(lerAcao({ acao: "FILA" }), null);
  assertEquals(lerAcao({ acao: "listar_tudo" }), null);
  assertEquals(lerAcao({ acao: 1 }), null);
  assertEquals(lerAcao(null), "boleto");
});
