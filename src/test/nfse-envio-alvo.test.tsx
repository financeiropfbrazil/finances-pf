import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AnexoNfse } from "@/services/nfseRecebidasService";
import type { FalhaTela, LancadaTela, PreviaTela, SaudeTela } from "@/services/nfseTelaService";

/**
 * NFSE-L1-B — o passo 7 ligado ao motor do gateway (erp-proxy v8). O gateway é simulado: aqui se confere o que a tela
 * manda (escolhas, marca, anexo mais recente) e como ela mostra prévia, lançamento, recusa e resultado incerto.
 */
let saude: SaudeTela = { estado: "ligada" };
const previaTela = vi.fn();
const lancarTela = vi.fn();
vi.mock("@/services/nfseTelaService", async (original) => ({
  ...(await original<typeof import("@/services/nfseTelaService")>()),
  saudeTela: async () => saude,
  previaTela: (...a: unknown[]) => previaTela(...a),
  lancarTela: (...a: unknown[]) => lancarTela(...a),
}));

import { NfseEnvioAlvo, type NfseEnvioAlvoProps } from "@/components/nfse/NfseEnvioAlvo";

const CHAVE = "35057081200158141000137000000004423426121228406974";
const anexo = (id: string, enviado_em: string, nome: string, tipo: "nf" | "boleto" = "nf"): AnexoNfse => ({
  id, tipo, bucket_id: tipo === "nf" ? "nfse-nf-pdf" : "nfse-boleto-pdf", storage_path: `x/${id}.pdf`, nome_original: nome,
  tamanho_bytes: 1000, enviado_em, enviado_por: "pedro",
});
const PDF_ANTIGO = anexo("a1", "2026-12-20T10:00:00Z", "nota-antiga.pdf");
const PDF_NOVO = anexo("a2", "2026-12-21T15:00:00Z", "NF 44234.pdf");
const JUST = "Fornecedor não emite boleto; pagamento por PIX";

const PREVIA: PreviaTela = {
  ok: true, resultado: "previa", marca: "f".repeat(64), vale_ate: "2026-12-21",
  resumo: {
    entidade: "0000999", fornecedor: "WATERS TECHNOLOGIES DO BRASIL LTDA", numero: "44234", emissao: "2026-12-03", entrada: "2026-12-21",
    valor: 14495.78, pedido: "0004451", item_pedido: 1, produto: "002.005",
    classes: [{ classe: "19.02", valor: 14495.78, percentual: 100, rateio: [{ centro: "00008.00001.00001", valor: 14495.78, percentual: 100 }] }],
    vencimento: "2027-01-05", pagamento: "2027-01-05", cobranca: "0000021", condicao_pagamento: "0000037", tributacao_pis_cofins: "98/98",
    sem_boleto: true, justificativa_sem_boleto: JUST, modelo: { chave: 22000, numero: "43000" },
  },
  origem: [
    { campo: "Classe e centro de custo", valor: "19.02: 00008.00001.00001 100%", fonte: "pedido 0004451, item 1" },
    { campo: "Tipo de lançamento, natureza e tributação", valor: "E0000091 · 1.933 · PIS/COFINS 98/98", fonte: "último lançamento de NFS-e do fornecedor (MovEstq 22000, NF 43000)" },
  ],
  avisos: ["sem boleto: o tipo de cobrança foi copiado do último lançamento (0000021); se o pagamento for por PIX ou transferência, avise o financeiro"],
  observacao_prevista: `[Hub pedro 21/12/2026, 16:40] Sem boleto: ${JUST}`,
  arquivos: [{ campo: "pdf_nota", nome: "WATERS TECHNOLOGIES DO - NFSE 44234 - 03122026 - PC 0004451.pdf", principal: true },
    { campo: "xml", nome: "WATERS TECHNOLOGIES DO - NFSE 44234 - 03122026 - PC 0004451.xml", principal: false }],
};
const LANCADA: LancadaTela = {
  ok: true, resultado: "lancada", chave: 23402, sem_boleto: true, justificativa_sem_boleto: JUST,
  observacao: `[Hub pedro 21/12/2026, 16:41] Sem boleto: ${JUST}`, usuario_alvo: "PEDRO.SCRIGNOLI", mensagens: [],
  conferencia: { numero: "44234", valor_documento: 14495.78, classes: [{ classe: "19.02", valor: 14495.78 }],
    parcelas: [{ duplicata: "44234/1-1", valor: 14495.78, vencimento: "2027-01-05", prorrogacao: "2027-01-05" }],
    anexos: [{ arquivo: "a.pdf", principal: "Sim" }, { arquivo: "a.xml", principal: "Não" }] },
  titulos: [{ chave: 37300, tipo: "Pagar", numero: "44234", valor: 14495.78 }],
};

const base = (o: Partial<NfseEnvioAlvoProps> = {}): NfseEnvioAlvoProps => ({
  chave: CHAVE, numeroNota: "44234", fornecedor: "WATERS TECHNOLOGIES DO BRASIL LTDA", valor: 14495.78, pedido: "0004451",
  ehContrato: false, comRetencao: false, anexosNf: [PDF_ANTIGO, PDF_NOVO], anexosBoleto: [], justificativa: JUST,
  vencimento: "2027-01-05", conferenciasOk: true, ...o,
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;
let qc: QueryClient;
beforeAll(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  saude = { estado: "ligada" };
  previaTela.mockReset();
  lancarTela.mockReset();
});
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  document.body.innerHTML = "";
});

const esperar = () =>
  act(async () => {
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
  });
async function montar(props: NfseEnvioAlvoProps) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => root!.render(<QueryClientProvider client={qc}><NfseEnvioAlvo {...props} /></QueryClientProvider>));
  await esperar();
}
const rerender = async (props: NfseEnvioAlvoProps) => {
  act(() => root!.render(<QueryClientProvider client={qc}><NfseEnvioAlvo {...props} /></QueryClientProvider>));
  await esperar();
};
const texto = () => (document.body.textContent ?? "").replace(/\u00a0/g, " ");
const botao = (t: string, onde: ParentNode = document.body) => {
  const b = [...onde.querySelectorAll("button")].find((x) => (x.textContent ?? "").trim().includes(t));
  return (b as HTMLButtonElement | undefined) ?? null;
};
const clicar = async (t: string, onde?: ParentNode) => {
  const b = botao(t, onde);
  if (!b) throw new Error(`botão "${t}" não encontrado`);
  act(() => b.click());
  await esperar();
};

describe("Enviar ao Alvo (NFSE-L1-B)", () => {
  it("prévia, confirmação e lançamento: manda as escolhas, a marca e o PDF mais recente", async () => {
    previaTela.mockResolvedValue(PREVIA);
    lancarTela.mockResolvedValue(LANCADA);
    const onLancada = vi.fn();
    await montar(base({ onLancada }));
    expect(botao("Enviar ao Alvo")!.disabled).toBe(true); // sem prévia, não envia
    await clicar("Pedir a prévia ao Alvo");
    expect(previaTela).toHaveBeenCalledWith({
      chave: CHAVE, pedido: "0004451", sequencia_item: null, vencimento: "2027-01-05", boleto: false, justificativa_sem_boleto: JUST,
    });
    expect(texto()).toContain("Prévia do gateway — o que vai ser gravado no Alvo");
    expect(texto()).toContain("último lançamento de NFS-e do fornecedor (MovEstq 22000, NF 43000)");
    expect(texto()).toContain(`Sem boleto: ${JUST}`);
    expect(texto()).toContain('Há 2 PDFs da nota no Hub: vai o mais recente ("NF 44234.pdf")');
    expect(botao("Enviar ao Alvo")!.disabled).toBe(false);
    await clicar("Enviar ao Alvo");
    const caixa = document.body.querySelector('[role="dialog"]')!;
    expect(caixa.textContent).toContain("com 2 anexos (sem boleto, com a justificativa na observação)");
    expect(lancarTela).not.toHaveBeenCalled(); // só depois de confirmar
    await clicar("Gravar no Alvo", caixa);
    expect(lancarTela).toHaveBeenCalledTimes(1);
    const [escolhas, marca, anexos] = lancarTela.mock.calls[0];
    expect(escolhas.pedido).toBe("0004451");
    expect(marca).toBe("f".repeat(64));
    expect(anexos).toEqual({ pdf: PDF_NOVO, boleto: null });
    expect(texto()).toContain("Lançada no Alvo: lançamento 23402 (usuário PEDRO.SCRIGNOLI)");
    expect(texto()).toContain("Título no financeiro: 37300");
    expect(onLancada).toHaveBeenCalledWith(23402);
    expect(botao("Enviar ao Alvo")).toBeNull(); // não deixa enviar de novo
  });

  it("o que não dá para enviar nesta versão: contrato, retenção, sem PDF, sem vencimento, sem justificativa, vermelho", async () => {
    await montar(base({ ehContrato: true, pedido: null, comRetencao: true, anexosNf: [], vencimento: "", justificativa: null, conferenciasOk: false }));
    for (const t of ["Nota de contrato", "Nota com retenção", "Anexe o PDF da nota no passo 3", "Informe o vencimento no passo 6",
      "Sem boleto: salve a justificativa no passo 3", "Há conferências do Hub em vermelho"]) expect(texto()).toContain(t);
    expect(botao("Pedir a prévia ao Alvo")!.disabled).toBe(true);
    expect(botao("Enviar ao Alvo")!.disabled).toBe(true);
  });

  it("quem não está na lista do gateway vê o motivo e não pede prévia", async () => {
    saude = { estado: "sem_permissao", mensagem: "Você não está na lista de quem lança NFS-e pela tela (a lista fica no gateway; fale com o Pedro)." };
    await montar(base());
    expect(texto()).toContain("Você não está na lista de quem lança NFS-e pela tela");
    expect(botao("Pedir a prévia ao Alvo")!.disabled).toBe(true);
  });

  it("prévia recusada pelo gateway: mostra os motivos e não deixa enviar", async () => {
    previaTela.mockResolvedValue({ ok: false, resultado: "recusada_pelo_gateway", erros: ["pedido 0004451 sem item com saldo"] } satisfies FalhaTela);
    await montar(base());
    await clicar("Pedir a prévia ao Alvo");
    expect(texto()).toContain("O gateway recusou antes de falar com o Alvo. Nada foi gravado.");
    expect(texto()).toContain("pedido 0004451 sem item com saldo");
    expect(botao("Enviar ao Alvo")!.disabled).toBe(true);
  });

  it("resultado incerto: NÃO reenviar, e a tela trava o envio", async () => {
    previaTela.mockResolvedValue(PREVIA);
    lancarTela.mockResolvedValue({ ok: false, resultado: "incerta", erro: "tempo esgotado",
      orientacao: "NÃO reenviar. O Alvo pode ter gravado. Conferir no Alvo daqui a alguns minutos e avisar o Pedro.",
      travada_ate: "2026-12-21T20:15:00Z" } satisfies FalhaTela);
    const onLancada = vi.fn();
    await montar(base({ onLancada }));
    await clicar("Pedir a prévia ao Alvo");
    await clicar("Enviar ao Alvo");
    await clicar("Gravar no Alvo", document.body.querySelector('[role="dialog"]')!);
    expect(texto()).toContain("Resultado incerto: NÃO reenvie. O Alvo pode ter gravado.");
    expect(texto()).toContain("tempo esgotado");
    expect(texto()).toContain("A nota fica travada no gateway até");
    expect(botao("Enviar ao Alvo")).toBeNull();
    expect(botao("Pedir a prévia")).toBeNull();
    expect(onLancada).not.toHaveBeenCalled();
  });

  it("prévia que mudou no Alvo: nada gravado, pede outra", async () => {
    previaTela.mockResolvedValue(PREVIA);
    lancarTela.mockResolvedValue({ ok: false, resultado: "previa_mudou", erro: "o lançamento de agora não é o da prévia aprovada" } satisfies FalhaTela);
    await montar(base());
    await clicar("Pedir a prévia ao Alvo");
    await clicar("Enviar ao Alvo");
    await clicar("Gravar no Alvo", document.body.querySelector('[role="dialog"]')!);
    expect(texto()).toContain("O lançamento mudou desde a prévia");
    expect(texto()).not.toContain("Prévia do gateway");
    expect(botao("Pedir a prévia ao Alvo")!.disabled).toBe(false);
    expect(botao("Enviar ao Alvo")!.disabled).toBe(true);
  });

  it("mudou o vencimento depois da prévia: a prévia some e é preciso pedir outra", async () => {
    previaTela.mockResolvedValue(PREVIA);
    await montar(base());
    await clicar("Pedir a prévia ao Alvo");
    expect(botao("Enviar ao Alvo")!.disabled).toBe(false);
    await rerender(base({ vencimento: "2027-01-12" }));
    expect(texto()).not.toContain("Prévia do gateway");
    expect(botao("Enviar ao Alvo")!.disabled).toBe(true);
  });

  it("nota já lançada nesta sessão: mostra o lançamento e não deixa enviar", async () => {
    await montar(base({ lancadaAntes: 23402 }));
    expect(texto()).toContain("Lançada no Alvo nesta sessão: lançamento 23402.");
    expect(botao("Enviar ao Alvo")).toBeNull();
  });
});
