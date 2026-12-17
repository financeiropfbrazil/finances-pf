import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { MovEstqNfse, RateioLancamento } from "@/services/nfseRecebidasService";

/**
 * NFSE-1.25 / NFE-22 — classe × centro de custo e itens do lançamento no Alvo, na etapa 3 do detalhe.
 * Dados reais devolvidos pelas RPCs no ensaio de 17/12/2026: NFS-e 800 da Conexão (MovEstq 23301), NF-e 12072 da
 * Klinger (23257, 3 classes) e NF-e 39 (23037, 1 classe rateada em 2 CCs).
 */
const r = (o: Partial<RateioLancamento>): RateioLancamento => ({
  ordem_classe: 1, codigo_classe: null, nome_classe: null, valor_classe: null, percentual_classe: null,
  ordem_rateio: 1, codigo_centro_ctrl: null, nome_centro_ctrl: null, percentual: null, valor: null, ...o,
});

const RATEIO_800: RateioLancamento[] = [
  r({ codigo_classe: "11.08", nome_classe: "DESPESAS DIVERSAS COM IMPORTACAO - MATERIAL ESTOQUE (M PRIMA, EMBALAGEM, INSUMOS PRODUCAO)",
      valor_classe: 1621, percentual_classe: 100, codigo_centro_ctrl: "00010.00002.00007.00002",
      nome_centro_ctrl: "ALMOXARIFADO/EXPEDICAO", percentual: 100, valor: 1621 }),
];
const RATEIO_KLINGER: RateioLancamento[] = [
  r({ ordem_classe: 2, codigo_classe: "13.01", nome_classe: "COMPRA DE VESTUARIO/PARAMENTACAO/EPI", valor_classe: 2940, percentual_classe: 58.5774,
      codigo_centro_ctrl: "00009.00001.00001", nome_centro_ctrl: "PRODUCAO", percentual: 100, valor: 2940 }),
  r({ ordem_classe: 1, codigo_classe: "11.05", nome_classe: "COMPRA DE EMBALAGEM - FORNECEDOR NACIONAL", valor_classe: 1325, percentual_classe: 26.3997,
      codigo_centro_ctrl: "00010.00002.00007.00002", nome_centro_ctrl: "ALMOXARIFADO/EXPEDICAO", percentual: 100, valor: 1325 }),
  r({ ordem_classe: 3, codigo_classe: "21.12", nome_classe: "SERVICOS DE LIMPEZA GERAL", valor_classe: 754, percentual_classe: 15.0229,
      codigo_centro_ctrl: "00009.00001.00001", nome_centro_ctrl: "PRODUCAO", percentual: 100, valor: 754 }),
];
const RATEIO_MARLON: RateioLancamento[] = [
  r({ codigo_classe: "24.04", nome_classe: "EQUIPAMENTOS DE INFORMATICA", valor_classe: 38.86, percentual_classe: 100, ordem_rateio: 2,
      codigo_centro_ctrl: "00010.00002.00007.00001", nome_centro_ctrl: "COMPRAS", percentual: 50, valor: 19.43 }),
  r({ codigo_classe: "24.04", nome_classe: "EQUIPAMENTOS DE INFORMATICA", valor_classe: 38.86, percentual_classe: 100, ordem_rateio: 1,
      codigo_centro_ctrl: "00010.00002.00003", nome_centro_ctrl: "CONTROLADORIA/FINANCEIRO", percentual: 50, valor: 19.43 }),
];

const MOV_BASE: MovEstqNfse = {
  chave_movestq: 23301, numero: "800", especie: "NFS-e", serie: "1", codigo_tipo_lanc: "E0000091", data_emissao: "2026-12-01",
  data_entrada: "2026-12-17", data_movimento: "2026-12-17", data_hora_digitacao: "2026-12-17T12:23:00Z", valor_documento: 1621,
  qtd_itens: 1, qtd_pedidos: 0, carregado_em: "2026-12-17T12:57:10Z",
};
const MOV_800: MovEstqNfse = {
  ...MOV_BASE,
  codigo_usuario: "VIVIANE.BRAMBILLA", observacao: null, qtd_anexos: 1, detalhe_em: "2026-12-17T12:57:10Z",
  rateio: RATEIO_800,
  itens: [{ sequencia: 1, codigo_produto: "002.006", nome_produto: "DESPESAS DESEMBARAÇO", item_servico: "Sim", codigo_nat_operacao: "2.933",
            codigo_tribut_a: "0", codigo_tribut_b: "40", config_pis: "55", config_cofins: "55", quantidade: 1, valor_produto: 1621,
            pedido_numero: null }],
};

vi.mock("@/services/alvoTipoLancService", async (original) => ({
  ...(await original<typeof import("@/services/alvoTipoLancService")>()),
  useTipoLanc: () => ({ data: undefined }),
}));

import { agruparRateio, ClassificacaoAlvo } from "@/components/notas/ClassificacaoAlvo";

describe("agruparRateio", () => {
  it("1 classe × 1 CC (NF 800 da Conexão)", () => {
    expect(agruparRateio(RATEIO_800)).toEqual([
      { ordem: 1, codigo: "11.08", nome: RATEIO_800[0].nome_classe, valor: 1621, percentual: 100,
        centros: [{ codigo: "00010.00002.00007.00002", nome: "ALMOXARIFADO/EXPEDICAO", percentual: 100, valor: 1621 }] },
    ]);
  });
  it("3 classes voltam na ordem do Alvo, mesmo fora de ordem na entrada (Klinger 12072)", () => {
    expect(agruparRateio(RATEIO_KLINGER).map((c) => c.codigo)).toEqual(["11.05", "13.01", "21.12"]);
  });
  it("1 classe rateada em 2 CCs fica uma classe com os 2 centros, na ordem do rateio (NF-e 39)", () => {
    const g = agruparRateio(RATEIO_MARLON);
    expect(g).toHaveLength(1);
    expect(g[0].centros.map((c) => c.nome)).toEqual(["CONTROLADORIA/FINANCEIRO", "COMPRAS"]);
  });
  it("classe sem centro de custo (ordem_rateio 0, CC nulo) fica sem centros", () => {
    const g = agruparRateio([r({ codigo_classe: "11.01", ordem_rateio: 0, valor_classe: 10 })]);
    expect(g).toEqual([{ ordem: 1, codigo: "11.01", nome: null, valor: 10, percentual: null, centros: [] }]);
  });
  it("lista vazia → nenhuma classe", () => {
    expect(agruparRateio([])).toEqual([]);
  });
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;
beforeAll(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = undefined;
});

function montar(movestq: MovEstqNfse) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(<ClassificacaoAlvo movestq={movestq} />));
  return container;
}

describe("ClassificacaoAlvo — estados", () => {
  it("RPC antiga (sem rateio): o bloco não aparece", () => {
    const el = montar(MOV_BASE);
    expect(el.querySelector('[data-testid="classificacao-alvo"]')).toBeNull();
  });

  it("detalhe ainda não lido: avisa, em vez de mostrar bloco vazio", () => {
    const el = montar({ ...MOV_BASE, detalhe_em: null, rateio: [], itens: [] });
    expect(el.textContent).toContain("Classe e centro de custo no Alvo");
    expect(el.textContent).toContain("ainda não lidos do Alvo");
    expect(el.textContent).not.toContain("sem classe");
  });

  it("lido e sem classe no Alvo", () => {
    const el = montar({ ...MOV_BASE, detalhe_em: "2026-12-17T13:00:00Z", rateio: [], itens: [] });
    expect(el.textContent).toContain("Lançamento sem classe no Alvo.");
  });

  it("NF 800: classe e CC com nome e código, rótulo do lançamento, item aberto e quem digitou", () => {
    const el = montar(MOV_800);
    const t = el.textContent ?? "";
    expect(t).toContain("do lançamento, não do pedido");
    expect(t).toContain("11.08 · DESPESAS DIVERSAS COM IMPORTACAO");
    expect(t).toContain("ALMOXARIFADO/EXPEDICAO");
    expect(t).toContain("00010.00002.00007.00002");
    expect(t).toContain("100%");
    expect(t).toMatch(/R\$\s1\.621,00/);
    expect(t).toContain("Itens no Alvo (1)");
    expect(t).toContain("002.006 · DESPESAS DESEMBARAÇO");
    expect(t).toContain("nat. 2.933");
    expect(t).toContain("PIS/COFINS 55");
    expect(t).toContain("Digitado no Alvo por VIVIANE.BRAMBILLA");
    // nome inteiro da classe fica no title (a linha é cortada)
    expect(el.querySelector('[title^="11.08 · DESPESAS DIVERSAS COM IMPORTACAO - MATERIAL ESTOQUE"]')).not.toBeNull();
  });

  it("CC sem nome no cadastro do Hub mostra o código", () => {
    const el = montar({ ...MOV_800, rateio: [{ ...RATEIO_800[0], nome_centro_ctrl: null, codigo_centro_ctrl: "00001.00004.00007" }] });
    expect(el.textContent).toContain("00001.00004.00007");
    expect(el.textContent).toContain("sem nome no Hub");
  });

  it("várias classes mostram o % de cada; itens começam fechados quando há mais de um", () => {
    const itens = Array.from({ length: 8 }, (_, i) => ({ ...MOV_800.itens![0], sequencia: i + 1, codigo_produto: `P${i + 1}` }));
    const el = montar({ ...MOV_800, rateio: RATEIO_KLINGER, itens });
    const t = el.textContent ?? "";
    expect(t).toContain("58,58%");
    expect(t).toContain("Itens no Alvo (8)");
    expect(t).not.toContain("P1 · DESPESAS");
    const botao = [...el.querySelectorAll("button")].find((b) => b.textContent?.includes("Itens no Alvo"))!;
    act(() => botao.click());
    expect(el.textContent).toContain("P8 · DESPESAS DESEMBARAÇO");
  });
});

// ── Dentro do detalhe da NF-e (etapa 3) ─────────────────────────────────────
const DETALHE_NFE = {
  nota: {
    id: "n1", chave_acesso: "35261228036074000105550010000120721000000001", numero: "12072", serie: "1", data_emissao: "2026-12-10",
    natureza_operacao: "VENDA", emitente_cnpj: "28036074000105", emitente_nome: "KLINGER AZEVEDO OTTOBONI", valor_produtos: 5019,
    valor_frete: 0, valor_desconto: 0, valor_icms: 0, valor_icms_st: 0, valor_ipi: 0, valor_total: 5019, origem: "alvo",
    imported_at: "2026-12-10T15:01:00Z", status_lancamento: "lancada",
    itens: [{ numero_item: 1, codigo_produto: "X", descricao: "Item", ncm: "", cfop: "5101", unidade: "UN", quantidade: 1, valor_unitario: 5019, valor_total: 5019 }],
    faturavel: true, situacao_alvo: "lancada", alvo_chave_movestq: 23257, alvo_data_entrada: "2026-12-12", alvo_fonte: "título",
    dias_desde_emissao: 7, tem_xml: true,
  },
  pedidos: { vinculados: [], vinculo_hub: [], candidatos: [] },
  movestq: { ...MOV_BASE, chave_movestq: 23257, numero: "12072", especie: "NF-e", detalhe_em: "2026-12-17T13:00:00Z", rateio: RATEIO_KLINGER, itens: [] },
  anexos: [], docfin: { parcelas: [] },
  meta: { titulos_lidos_em: "2026-12-17T12:35:00Z", alvo_espelho_desde: "2026-01-01", riosoft_ultima_entrada: "2026-12-17T12:00:00Z" },
};
vi.mock("@/services/nfeRecebidasService", async (original) => ({
  ...(await original<typeof import("@/services/nfeRecebidasService")>()),
  buscarDetalheNfe: vi.fn(async () => DETALHE_NFE),
}));
vi.mock("@/services/notaComentariosService", async (original) => ({
  ...(await original<typeof import("@/services/notaComentariosService")>()),
  listarComentarios: vi.fn(async () => []),
}));

import { NfeDetalheEtapas } from "@/components/nfe/NfeDetalheEtapas";

describe("NfeDetalheEtapas — etapa 3 com a classificação do lançamento", () => {
  it("mostra as 3 classes da Klinger dentro da etapa MovEstq", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() =>
      root!.render(
        <QueryClientProvider client={qc}>
          <NfeDetalheEtapas nfeId="n1" onVerXml={() => {}} onBaixarXml={() => {}} />
        </QueryClientProvider>,
      ),
    );
    await act(async () => { for (let i = 0; i < 8; i++) await new Promise((res) => setTimeout(res, 0)); });
    const bloco = container.querySelector('[data-testid="classificacao-alvo"]');
    expect(bloco).not.toBeNull();
    expect(bloco!.textContent).toContain("11.05 · COMPRA DE EMBALAGEM");
    expect(bloco!.textContent).toContain("13.01 · COMPRA DE VESTUARIO");
    expect(bloco!.textContent).toContain("21.12 · SERVICOS DE LIMPEZA GERAL");
  });
});
