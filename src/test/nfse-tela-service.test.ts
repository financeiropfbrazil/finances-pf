import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnexoNfse } from "@/services/nfseRecebidasService";

/**
 * NFSE-L1-B — o contrato da tela com o motor do gateway (erp-proxy v8, /nfse-tela): os nomes dos campos que a rota lê,
 * o JWT do Hub, os arquivos baixados do Hub e o que acontece quando a conexão cai no meio do envio.
 */
const baixados: string[] = [];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { access_token: "jwt-do-hub" } } }) },
    storage: {
      from: (bucket: string) => ({
        download: async (path: string) => {
          baixados.push(`${bucket}/${path}`);
          return { data: new Blob([new TextEncoder().encode("%PDF-1.7 teste")]), error: null };
        },
      }),
    },
  },
}));
vi.mock("@/services/nfseRecebidasService", () => ({ buscarXmlNfse: async () => "<NFSe>xml</NFSe>" }));

import { anexoMaisRecente, lancarTela, previaTela, saudeTela, type EscolhasTela } from "@/services/nfseTelaService";

const ESC: EscolhasTela = { chave: "3".repeat(50), pedido: "0004451", sequencia_item: null, vencimento: "2027-01-05", boleto: true, justificativa_sem_boleto: null };
const anexo = (id: string, tipo: "nf" | "boleto", enviado_em: string): AnexoNfse => ({
  id, tipo, bucket_id: `nfse-${tipo}-pdf`, storage_path: `p/${id}.pdf`, nome_original: `${id}.pdf`, tamanho_bytes: 10, enviado_em, enviado_por: null,
});

let chamadas: Array<{ url: string; init: RequestInit }> = [];
const responder = (status: number, corpo: unknown) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    chamadas.push({ url, init });
    return new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });
  }));
beforeEach(() => {
  chamadas = [];
  baixados.length = 0;
});
afterEach(() => vi.unstubAllGlobals());

describe("nfseTelaService (gateway v8)", () => {
  it("saúde: 200 ligada; 403 fora da lista; 503 desligada", async () => {
    responder(200, { ok: true });
    expect(await saudeTela()).toEqual({ estado: "ligada" });
    expect(chamadas[0].url).toBe("https://erp-proxy.onrender.com/nfse-tela/saude");
    expect((chamadas[0].init.headers as Record<string, string>).Authorization).toBe("Bearer jwt-do-hub");
    responder(403, { ok: false, resultado: "nao_autorizado" });
    expect((await saudeTela()).estado).toBe("sem_permissao");
    responder(503, { ok: false, resultado: "rota_desligada" });
    expect((await saudeTela()).estado).toBe("desligada");
  });

  it("prévia: JSON com as escolhas e o XML do Hub; falha volta com ok=false e o status", async () => {
    responder(200, { ok: true, resultado: "previa", marca: "a".repeat(64) });
    const r = await previaTela(ESC);
    expect(r.ok).toBe(true);
    expect(chamadas[0].url).toBe("https://erp-proxy.onrender.com/nfse-tela/previa");
    expect(JSON.parse(String(chamadas[0].init.body))).toEqual({ escolhas: ESC, xml: "<NFSe>xml</NFSe>" });
    responder(422, { ok: false, resultado: "recusada_pelo_gateway", erros: ["x"] });
    expect(await previaTela(ESC)).toMatchObject({ ok: false, resultado: "recusada_pelo_gateway", erros: ["x"], http: 422 });
  });

  it("lançar: multipart com escolhas, marca, pdf_nota, boleto e xml (os anexos baixados do Hub)", async () => {
    responder(200, { ok: true, resultado: "lancada", chave: 23402 });
    const pdf = anexo("nf1", "nf", "2026-12-21T10:00:00Z");
    const bol = anexo("bo1", "boleto", "2026-12-21T10:00:00Z");
    const r = await lancarTela(ESC, "a".repeat(64), { pdf, boleto: bol });
    expect(r).toMatchObject({ ok: true, chave: 23402 });
    expect(chamadas[0].url).toBe("https://erp-proxy.onrender.com/nfse-tela/lancar");
    const fd = chamadas[0].init.body as FormData;
    expect([...fd.keys()]).toEqual(["escolhas", "marca", "pdf_nota", "boleto", "xml"]);
    expect(JSON.parse(String(fd.get("escolhas")))).toEqual(ESC);
    expect(fd.get("marca")).toBe("a".repeat(64));
    expect((fd.get("pdf_nota") as File).type).toBe("application/pdf");
    expect((fd.get("xml") as File).type).toBe("application/xml");
    expect(baixados).toEqual(["nfse-nf-pdf/p/nf1.pdf", "nfse-boleto-pdf/p/bo1.pdf"]);
  });

  it("conexão que cai no envio: incerta_rede, com a orientação de não reenviar", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    const r = await lancarTela({ ...ESC, boleto: false, justificativa_sem_boleto: "Fornecedor não emite boleto" }, "a".repeat(64), {
      pdf: anexo("nf1", "nf", "2026-12-21T10:00:00Z"), boleto: null,
    });
    expect(r).toMatchObject({ ok: false, resultado: "incerta_rede" });
    expect((r as { orientacao?: string }).orientacao).toMatch(/NÃO reenvie/);
  });

  it("o anexo mais recente é o que vai", () => {
    const a = anexo("a", "nf", "2026-12-20T10:00:00Z");
    const b = anexo("b", "nf", "2026-12-21T10:00:00Z");
    expect(anexoMaisRecente([a, b])).toBe(b);
    expect(anexoMaisRecente([])).toBeNull();
  });
});
