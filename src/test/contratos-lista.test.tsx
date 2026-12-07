import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";

/** CT-6 — Contratos › Lista de Contratos (Pedro, 04/12/2026). Formas iguais às das RPCs do CT-5. */
const BASE = {
  contrato_pag_rec: "PAG", moeda_codigo: "0000001", valor_inicial: null, valor_aditivo: 0,
  situacao_hub: "no_alvo", ausente_desde: null, detalhe_status: "carregado",
};
const RESULTADO = {
  total: 4,
  ultima_leitura_alvo: "2026-12-04T17:02:01Z",
  ultima_rodada: { fim: "2026-12-04T17:02:09Z", erros: 0, origem: "manual_admin" },
  pendentes_detalhe: 0,
  resumo: { contratos: 4, valor_atual: 0, excluidos_no_alvo: 1, por_status: [] },
  linhas: [
    { ...BASE, id: "c60", numero: 60, numero_alvo: "000000060", descricao: null, codigo_entidade: "0000003", entidade_nome: "FORNECEDOR TRES LTDA",
      entidade_cnpj: "11222333000144", status: "Proposta", data_contrato: "2026-12-04", inicio_vigencia: "2026-12-04", fim_vigencia: "2027-01-05",
      prorrogacao_vigencia: "2027-01-05", fim_efetivo: "2027-01-05", valor_atual: 10000 },
    { ...BASE, id: "c59", numero: 59, numero_alvo: "000000059", descricao: "CONTRATO EM APROVAÇÃO", codigo_entidade: "0000233", entidade_nome: "OUTRA EMPRESA SA",
      entidade_cnpj: null, status: "Em Espera", data_contrato: "2026-11-25", inicio_vigencia: "2026-11-25", fim_vigencia: "2029-11-25",
      prorrogacao_vigencia: "2029-11-25", fim_efetivo: "2029-11-25", valor_atual: 49500 },
    { ...BASE, id: "c58", numero: 58, numero_alvo: "000000058", descricao: "APAGADO NO ALVO", codigo_entidade: "0000999", entidade_nome: null,
      entidade_cnpj: null, status: "Proposta", data_contrato: "2026-11-20", inicio_vigencia: null, fim_vigencia: null,
      prorrogacao_vigencia: null, fim_efetivo: null, valor_atual: 777, situacao_hub: "excluido_no_alvo", ausente_desde: "2026-12-04T17:00:00Z" },
    { ...BASE, id: "c17", numero: 17, numero_alvo: "000000017", descricao: "PF-PJ-2026-001 PROJETISTA P&D", codigo_entidade: "0001861",
      entidade_nome: "PROJETISTA PJ", entidade_cnpj: "66901633000100", status: "Ativo", data_contrato: "2026-08-04", inicio_vigencia: "2026-07-01",
      fim_vigencia: "2026-07-01", prorrogacao_vigencia: "2027-06-30", fim_efetivo: "2027-06-30", valor_atual: 135000 },
  ],
};
const DETALHE = {
  contrato: { id: "c17", numero: 17, numero_alvo: "000000017", descricao: "PF-PJ-2026-001 PROJETISTA P&D", status: "Ativo", contrato_pag_rec: "PAG",
    codigo_tipo_contrato: "001", tipo_contrato: "Prestação de Serviço", data_contrato: "2026-08-04", cadastrado_por: "MIRLENE.OLIVEIRA",
    moeda_codigo: "0000001", objeto: "Serviços técnicos especializados", arquivo: "Contrato_PJ_v3.pdf", aguardando_aprovacao_de: null,
    situacao_hub: "no_alvo", ausente_desde: null, versao: 1, detalhe_status: "carregado", lido_do_alvo_em: "2026-12-04T17:02:01Z" },
  entidade: { codigo: "0001861", nome: "PROJETISTA PJ", nome_fantasia: null, cnpj: "66901633000100" },
  valores: { inicial: 135000, aditivo: 0, atual: 135000, total: 135000 },
  vigencia: { inicio: "2026-07-01", fim: "2026-07-01", prorrogacao: "2027-06-30", fim_efetivo: "2027-06-30", tipo: "Determinada", renovacao: "Aditivo" },
  pagamento: { periodo_vencimento: "Mensal", dia_base: 11, tipo_vencimento: "No Mês", codigo_cond_pag: "0000019", integracao: "Financeiro por Parcela" },
  itens: [{ sequencia: 1, codigo_produto: "002.005", nome_produto: "SERVIÇO DE PROJETO", quantidade: 1, unidade: "UNID", valor_unitario: 135000,
    valor_atual: 135000, vigencia_inicial: "2026-07-01", vigencia_final: "2027-06-30" }],
  classes: [{ codigo_classe: "16.01", nome_classe: "SERVIÇOS PJ", valor: 135000,
    rateio: [{ codigo_cc: "00008.00002.00001", nome_cc: "P&D", percentual: 10, valor: 13500 },
             { codigo_cc: "00008.00002.00002", nome_cc: "PROJETOS", percentual: 90, valor: 121500 }] }],
  parcelas: [{ sequencia: 1, competencia: "2026-09-01", vencimento: "2026-09-02", valor: 135000, chave_docfin: 31859, tipo: "Principal" }],
  resumo_parcelas: { quantidade: 1, soma: 135000, com_titulo_no_financeiro: 1, soma_igual_valor_atual: true },
  historico: [
    { quando: "2026-08-04T21:21:32Z", tipo: "status", status: "Em Espera", usuario: "MIRLENE.OLIVEIRA" },
    { quando: "2026-08-05T19:44:58Z", tipo: "reprovacao", pessoa: "HUGO.MAFFEI", motivo: "Alocar nos centros de custos de projetos.",
      texto: "---- reprovação ----", usuario: "RIOSOFT" },
    { quando: "2026-08-12T14:28:00Z", tipo: "aprovacao", pessoa: "FERNANDO.OLIVEIRA", motivo: null, texto: "Aprovação de Contrato - FERNANDO.OLIVEIRA",
      usuario: "RIOSOFT" },
  ],
};
const listar = vi.fn(async () => RESULTADO);
const detalhe = vi.fn(async () => DETALHE);
vi.mock("@/services/contratosService", async (original) => ({
  ...(await original<typeof import("@/services/contratosService")>()),
  listarContratos: (...a: unknown[]) => listar(...(a as [])),
  buscarDetalheContrato: (...a: unknown[]) => detalhe(...(a as [])),
}));

import ContratosLista from "@/pages/ContratosLista";

let root: Root | undefined;
let container: HTMLDivElement | undefined;
beforeAll(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = undefined;
  listar.mockClear();
  detalhe.mockClear();
});
const esperar = () => act(async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); });

async function montar() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(<MemoryRouter><ContratosLista /></MemoryRouter>));
  await esperar();
  return container;
}
const linhas = (c: HTMLElement) => Array.from(c.querySelectorAll("tbody tr"));
function digitar(input: HTMLInputElement, valor: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, valor);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("Contratos › Lista de Contratos", () => {
  it("abre com Todo o histórico pela data do contrato e lista em ordem decrescente de número", async () => {
    const c = await montar();
    expect(listar).toHaveBeenCalledWith({ de: null, ate: null, base: "contrato" });
    expect(linhas(c).map((l) => l.querySelector("td")?.textContent)).toEqual(["000000060", "000000059", "000000058", "000000017"]);
    expect(c.textContent).toContain("Lidos do Alvo até");
    expect(c.textContent).toContain("Excluído no Alvo");
    expect(c.textContent).toContain("prorrogado"); // 017: final 01/07/2026, vale a prorrogação 30/06/2027
    expect(c.textContent).toContain("01/07/2026 a 30/06/2027");
  });

  it("soma o valor atual sem o contrato excluído no Alvo", async () => {
    const c = await montar();
    // 10.000 + 49.500 + 135.000 (o 058, excluído no Alvo, fica fora)
    expect(c.querySelector("tfoot")?.textContent).toContain("194.500,00");
  });

  it("busca por número, entidade e CNPJ", async () => {
    const c = await montar();
    const input = c.querySelector("input[placeholder^='Buscar']") as HTMLInputElement;
    digitar(input, "17");
    await esperar();
    expect(linhas(c)).toHaveLength(1);
    digitar(input, "outra empresa");
    await esperar();
    expect(linhas(c).map((l) => l.querySelector("td")?.textContent)).toEqual(["000000059"]);
    digitar(input, "11.222.333");
    await esperar();
    expect(linhas(c).map((l) => l.querySelector("td")?.textContent)).toEqual(["000000060"]);
  });

  it("clicar no contrato abre o modal com o resumo e, na aba de aprovação, a reprovação com o motivo", async () => {
    const c = await montar();
    act(() => (linhas(c)[3] as HTMLElement).click());
    await esperar();
    expect(detalhe).toHaveBeenCalledWith("c17");
    const modal = document.body.querySelector("[role='dialog']") as HTMLElement;
    expect(modal).toBeTruthy();
    expect(modal.textContent).toContain("Contrato 000000017");
    expect(modal.textContent).toContain("PROJETISTA PJ");
    expect(modal.textContent).toContain("Prestação de Serviço");
    expect(modal.textContent).toContain("1 de 1 geradas");
    expect(modal.textContent).toContain("Vale até 30/06/2027");
    expect(modal.textContent).toContain("Contrato_PJ_v3.pdf");
    const aba = Array.from(modal.querySelectorAll("[role='tab']")).find((t) => t.textContent?.startsWith("Aprovação")) as HTMLElement;
    act(() => {
      aba.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    });
    await esperar();
    expect(modal.textContent).toContain("Reprovado por HUGO.MAFFEI");
    expect(modal.textContent).toContain("Motivo: Alocar nos centros de custos de projetos.");
    expect(modal.textContent).toContain("Aprovado por FERNANDO.OLIVEIRA");
  });
});
