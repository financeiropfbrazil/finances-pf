/**
 * Suprimentos → Boletos (NFSE-B6). Dados fictícios. Trava o que protege o pagamento: pago não oferece a linha para copiar,
 * barrado avisa ao copiar, parcela sem boleto aparece, e nota com vários boletos vira uma linha por parcela.
 * NFSE-B7: a agenda por dia de pagamento, os avisos (data passada, vence antes do pagamento) e o boleto ao lado.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PainelBoletos, ParcelaBoleto } from "@/services/boletosPainelService";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const toast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: async () => ({ data: [], error: null }) } }));
const carregar = vi.fn<() => Promise<PainelBoletos>>();
vi.mock("@/services/boletosPainelService", async (original) => ({
  ...(await original<typeof import("@/services/boletosPainelService")>()),
  carregarPainelBoletos: () => carregar(),
}));

import SuprimentosBoletos from "@/pages/SuprimentosBoletos";
import { conferencias } from "@/components/boletos/DetalheBoleto";
import { agruparPorDia, diaDaConta, nomeDoDia, parcelaDe, semFimDeSemana, somar, venceAntesDoPagamento } from "@/lib/boletosAgenda";
import { linkDaNota, noPeriodo, textoParcela, venceNoPeriodo } from "@/services/boletosPainelService";

const linha = (d: string) => d.repeat(47);
const parcela = (n: number, extra: Partial<ParcelaBoleto>): ParcelaBoleto => ({
  id: `p${n}`, situacao: "enviado", motivos: [], origem: "nfe", chave_acesso: `CH${n}`, nota: String(n), emissao: "2026-12-01",
  fornecedor: `FORNECEDOR ${n}`, filial: "1.01", chave_docfin: 1000 + n, sequencia: 1, parcial: 0, numero_parcela: `${n}/1-1`,
  valor_boleto: 100, valor_parcela: 100, vencimento_boleto: "2030-01-10", vencimento_alvo: "2030-01-10", programado_para: "2030-01-10",
  linha: linha(String(n % 10)), linha_formatada: linha(String(n % 10)), pdf: { id: "a", bucket_id: "b", storage_path: "s", nome_original: "b.pdf" }, ...extra,
});
const semBoleto = (n: number, extra: Partial<ParcelaBoleto>) =>
  parcela(n, { situacao: "sem_boleto", valor_boleto: undefined, vencimento_boleto: undefined, linha: undefined, linha_formatada: undefined, pdf: undefined, grupo_forma: "boleto", forma: "BOLETO OUTROS BANCOS", ...extra });
const painel = (extra: Partial<PainelBoletos> = {}): PainelBoletos => ({
  gerado_em: "2026-12-29T19:20:00Z", titulos_lidos_em: "2026-12-29T18:35:00Z", saida_ligada: true,
  ultima_entrega: { em: "2026-12-29T19:17:00Z", quantidade: 2, valor: 200 }, sem_leitura: [],
  boletos: [
    parcela(1, { numero_parcela: "1/1-2" }),
    parcela(2, { nota: "1", chave_docfin: 1001, sequencia: 2, numero_parcela: "1/2-2" }),
    parcela(3, { situacao: "barrado", motivos: ["programado para 22/12/2026 e ainda em aberto"], valor_boleto: 50 }),
    parcela(4, { situacao: "conferir", motivos: ["valor do boleto diferente do das parcelas"] }),
    parcela(5, { situacao: "sem_docfin", motivos: ["nota ainda sem título no contas a pagar"] }),
    parcela(6, { situacao: "pago", classe_pagamento: "quitado_adto", data_pagamento: "2026-12-20" }),
  ],
  sem_boleto: [semBoleto(7, {}), semBoleto(8, { grupo_forma: "outra", forma: "CARTAO DE CREDITO" })],
  ...extra,
});

let root: Root | null = null;
const montar = async (dados: PainelBoletos, visao: "lista" | "agenda" = "lista") => {
  localStorage.setItem("suprimentos_boletos", JSON.stringify({ visao, por: "programado" }));
  carregar.mockResolvedValue(dados);
  const div = document.body.appendChild(document.createElement("div"));
  root = createRoot(div);
  await act(async () => {
    root!.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><SuprimentosBoletos /></MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
};
const linhas = () => Array.from(document.querySelectorAll("tbody tr")).map((l) => l.textContent ?? "");
const cartao = (t: string) => Array.from(document.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")).find((b) => b.textContent!.startsWith(t))!;

beforeEach(() => { toast.mockClear(); });
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ""; });

describe("Suprimentos → Boletos", () => {
  it("abre com o que está em aberto, uma linha por parcela, sem pagos nem parcelas de cartão", async () => {
    await montar(painel());
    const l = linhas();
    expect(l).toHaveLength(6);
    expect(l.filter((t) => t.includes("NF-e 1 "))).toHaveLength(2);
    expect(l.some((t) => t.includes("parcela 1 de 2")) && l.some((t) => t.includes("parcela 2 de 2"))).toBe(true);
    expect(l.some((t) => t.includes("FORNECEDOR 6"))).toBe(false);
    expect(l.some((t) => t.includes("FORNECEDOR 8"))).toBe(false);
    expect(document.body.textContent).toContain("Outras 1 parcelas sem boleto têm outra forma de pagamento");
  });

  it("os cartões contam e filtram; Conferir inclui a nota sem DocFin", async () => {
    await montar(painel());
    expect(cartao("Enviado ao Cashflow").textContent).toContain("2");
    expect(cartao("Conferir").textContent).toContain("2");
    act(() => cartao("Conferir").click());
    expect(linhas()).toHaveLength(2);
    expect(linhas().join()).toContain("Sem DocFin");
    act(() => cartao("Conferir").click());
    expect(linhas()).toHaveLength(6);
  });

  it("parcela paga não oferece a linha para copiar", async () => {
    await montar(painel());
    act(() => cartao("Pago").click());
    expect(linhas()).toHaveLength(1);
    expect(linhas()[0]).toContain("Quitado por adiantamento");
    expect(document.querySelector('[aria-label="Copiar a linha digitável"]')).toBeNull();
  });

  it("copiar um boleto barrado avisa para conferir antes de pagar", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await montar(painel());
    act(() => cartao("Barrado").click());
    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Copiar a linha digitável"]')!.click());
    expect(writeText).toHaveBeenCalledWith(linha("3"));
    expect(toast.mock.calls[0][0]).toMatchObject({ variant: "destructive", title: expect.stringContaining("confira antes de pagar") });
  });

  it("avisa quando o Cashflow parou de buscar ou o envio está desligado", async () => {
    await montar(painel({ ultima_entrega: { em: "2026-12-29T18:00:00Z", quantidade: 2, valor: 200 } }));
    expect(document.body.textContent).toContain("O Cashflow não busca desde");
    act(() => root?.unmount()); document.body.innerHTML = "";
    await montar(painel({ saida_ligada: false }));
    expect(document.body.textContent).toContain("Envio ao Cashflow desligado");
  });

  it("mostra o erro quando a consulta falha", async () => {
    carregar.mockReset();
    await montar(painel()).catch(() => undefined);
    act(() => root?.unmount()); document.body.innerHTML = "";
    carregar.mockReset(); carregar.mockRejectedValue(new Error("Sem permissão"));
    const div = document.body.appendChild(document.createElement("div")); root = createRoot(div);
    await act(async () => { root!.render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><SuprimentosBoletos /></MemoryRouter></QueryClientProvider>); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(document.body.textContent).toContain("Não foi possível carregar os boletos: Sem permissão");
  });

  it("filtro de vencimento pelo atalho: conta nos cartões e o Limpar volta tudo", async () => {
    const hoje = new Date().toLocaleDateString("sv-SE");
    await montar(painel({
      boletos: [parcela(1, { vencimento_boleto: hoje, vencimento_alvo: "2030-05-05" }), parcela(2, {})],
      sem_boleto: [semBoleto(7, { vencimento_alvo: hoje })],
    }));
    expect(linhas()).toHaveLength(3);
    const botao = (t: string) => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent!.trim().startsWith(t))!;
    await act(async () => botao("Vencimento: qualquer data").click());
    await act(async () => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent === "Hoje")!.click());
    // o boleto 1 vence hoje no papel, embora o Alvo diga 2030: não pode sumir
    expect(linhas()).toHaveLength(2);
    expect(linhas().join()).toContain("FORNECEDOR 1");
    expect(cartao("Enviado ao Cashflow").textContent).toContain("1");
    expect(botao("Vencimento: Hoje")).toBeTruthy();
    await act(async () => botao("Limpar filtros").click());
    expect(linhas()).toHaveLength(3);
  });

  it("noPeriodo e venceNoPeriodo", () => {
    const dez = { de: "2026-12-01", ate: "2026-12-31" };
    expect(noPeriodo("2026-12-31", dez)).toBe(true);
    expect(noPeriodo("2027-01-01", dez)).toBe(false);
    expect(noPeriodo(null, dez)).toBe(false);
    expect(noPeriodo(null, { de: null, ate: null })).toBe(true);
    expect(venceNoPeriodo(parcela(1, { vencimento_alvo: "2027-01-11", vencimento_boleto: "2026-12-30" }), dez)).toBe(true);
    expect(venceNoPeriodo(parcela(1, { vencimento_alvo: "2027-01-11", vencimento_boleto: "2027-01-10" }), dez)).toBe(false);
  });

  it("textoParcela e linkDaNota", () => {
    expect(textoParcela("162/2-3")).toBe("parcela 2 de 3");
    expect(textoParcela("0000902/1-1")).toBe("parcela única");
    expect(textoParcela("abc")).toBeNull();
    expect(linkDaNota(parcela(1, {}))).toBe("/compras/notas-fiscais?de=2026-11-30&ate=2026-12-02&busca=1");
    expect(linkDaNota(parcela(1, { origem: "nfse" }))).toContain("/compras/notas-servico?");
    expect(linkDaNota(parcela(1, { chave_acesso: null }))).toBeNull();
  });
});

// ── Agenda (NFSE-B7) ──
const dia = (n: number) => { const d = new Date(`${hojeBR()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
function hojeBR() { return new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }); }
const em = (n: number) => ({ vencimento_boleto: dia(n), vencimento_alvo: dia(n), programado_para: dia(n) });
const botao = (t: string) => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent!.trim().startsWith(t) || b.getAttribute("aria-label")?.startsWith(t))!;
const clicar = (b: Element) => act(async () => { b.dispatchEvent(new MouseEvent("click", { bubbles: true })); await new Promise((r) => setTimeout(r, 10)); });

describe("Boletos → Agenda", () => {
  it("organiza pela data programada, soma o dia e põe o que falta antes do que está pronto", async () => {
    await montar(painel({
      boletos: [parcela(1, em(0)), parcela(2, { ...em(0), situacao: "conferir", motivos: ["valor do boleto diferente"] }), parcela(3, { ...em(0), situacao: "pago" })],
      sem_boleto: [semBoleto(7, { vencimento_alvo: dia(3), programado_para: dia(1) })],
    }), "agenda");
    const texto = document.body.textContent!;
    expect(texto).toContain("Falta resolver R$\u00a0200,00 dos R$\u00a0300,00 programados para pagar");
    expect(texto).toMatch(/Hoje, .*2 contas · R\$\u00a0200,00/);
    expect(texto).toMatch(/Amanhã, .*1 conta · R\$\u00a0100,00/);
    const l = linhas();
    expect(l[0]).toContain("FORNECEDOR 2");
    expect(l[1]).toContain("FORNECEDOR 1");
    expect(texto).not.toContain("FORNECEDOR 3"); // pago não entra
  });

  it("avisa das datas passadas e das que vencem antes do pagamento", async () => {
    await montar(painel({
      boletos: [parcela(1, { ...em(-5), situacao: "barrado", motivos: ["x"] }), parcela(2, { vencimento_boleto: dia(1), vencimento_alvo: dia(20), programado_para: dia(20), vencimento_diverge: true })],
      sem_boleto: [],
    }), "agenda");
    const texto = document.body.textContent!;
    expect(texto).toContain("1 conta com data passada e ainda em aberto, R$\u00a0100,00.");
    expect(texto).toContain("1 conta vence antes do dia do pagamento, R$\u00a0100,00.");
    expect(texto).not.toContain("FORNECEDOR 1");
    await clicar(botao("Ver contas"));
    expect(document.body.textContent).toContain("FORNECEDOR 1");
  });

  it("clicar num dia do gráfico mostra só ele", async () => {
    await montar(painel({ boletos: [parcela(1, em(0)), parcela(2, em(1))], sem_boleto: [] }), "agenda");
    expect(linhas()).toHaveLength(2);
    await clicar(document.querySelectorAll("section[aria-label='Próximos dias'] button")[1]);
    expect(linhas()).toHaveLength(1);
    expect(linhas()[0]).toContain("FORNECEDOR 2");
    await clicar(botao("Mostrar todos os dias"));
    expect(linhas()).toHaveLength(2);
  });

  it("clicar na conta abre o boleto com as parcelas da nota; copiar não abre", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const nota = { nota: "50", chave_acesso: "CH50", chave_docfin: 1050 };
    await montar(painel({
      boletos: [parcela(1, { ...em(0), ...nota, numero_parcela: "50/1-2" })],
      sem_boleto: [semBoleto(2, { ...em(30), ...nota, sequencia: 2, numero_parcela: "50/2-2" })],
    }), "agenda");
    await clicar(botao("Copiar a linha digitável de"));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(document.querySelector("article")).toBeNull();
    await clicar(document.querySelector("tbody tr")!);
    const artigo = document.querySelector("article")!.textContent!;
    expect(artigo).toContain("parcela 1 de 2");
    expect(artigo).toContain("Parcelas desta nota");
    expect(artigo).toContain("2 de 2");
    expect(artigo).toContain("Falta o boleto");
  });

  it("regras de data", () => {
    const p = parcela(1, { programado_para: "2027-01-11", vencimento_boleto: "2026-12-30", vencimento_alvo: "2027-01-11" });
    expect(diaDaConta(p, "programado")).toBe("2027-01-11");
    expect(diaDaConta(p, "vencimento")).toBe("2026-12-30");
    expect(venceAntesDoPagamento(p)).toBe(true);
    // domingo pago na segunda não é atraso; a sexta anterior é
    expect(semFimDeSemana("2027-01-10")).toBe("2027-01-11");
    expect(venceAntesDoPagamento({ ...p, vencimento_boleto: "2027-01-10" })).toBe(false);
    expect(venceAntesDoPagamento({ ...p, vencimento_boleto: "2027-01-09" })).toBe(false);
    expect(venceAntesDoPagamento({ ...p, vencimento_boleto: "2027-01-08" })).toBe(true);
    expect(venceAntesDoPagamento({ ...p, situacao: "pago" })).toBe(false);
    expect(nomeDoDia("2026-12-29", "2026-12-29")).toBe("Hoje, terça 29/12");
    expect(nomeDoDia("2026-12-30", "2026-12-29")).toBe("Amanhã, quarta 30/12");
    expect(nomeDoDia("2027-01-05", "2026-12-29")).toBe("Terça 05/01");
    expect(parcelaDe("162/2-3")).toEqual({ n: 2, de: 3 });
    expect(somar([parcela(1, { valor_boleto: 0.1 }), parcela(2, { valor_boleto: 0.2 })])).toBe(0.3);
    expect(agruparPorDia([parcela(1, em(2)), parcela(2, em(1))], "programado").map((d) => d.dia)).toEqual([dia(1), dia(2)]);
  });

  it("conferências: o que pede atenção vem primeiro", () => {
    const papel = {
      lido: { beneficiario_nome: "OUTRO LTDA" }, conferencia: { linha: linha("1"), erros: [] },
      confere: { vencimento: true, valor: true, pagador_pf: null, beneficiario: "diferente" }, perfeita: true,
    } as any;
    const c = conferencias(parcela(1, { vencimento_boleto: "2026-12-30", vencimento_alvo: "2027-01-11", programado_para: "2027-01-11" }), papel, null);
    expect(c.map((i) => i.ok)).toEqual([false, false, false, null, true, true]);
    expect(c.map((i) => i.texto)).toContain("Quem recebe não é o fornecedor da nota");
    expect(conferencias(parcela(1, {}), null, null).every((i) => i.ok)).toBe(true);
  });
});
