// NFSE-1.23 — detalhe do lançamento guardado pelo B2 da Edge sync-parcelas-pagar-cron (lógica pura de detalhe.ts).
import { describe, expect, it } from "vitest";
import {
  cabecalhoExtra,
  janelaOcupada,
  montarItens,
  montarRateio,
} from "../../supabase/functions/sync-parcelas-pagar-cron/detalhe";

const AGORA = "2026-12-17T12:50:00.000Z";

// Recorte de um MovEstq/Load real (ARPROM 9212, chave 21907) com o que a v11 lê.
const movArprom = {
  Chave: 21907,
  CodigoCondPag: "0000050",
  CodigoTipoPagRec: "0000016",
  CodigoUsuario: "FISCAL",
  IntegradoFinanceiro: "Sim",
  Observacao: "",
  ItemMovEstqChildList: [
    {
      Sequencia: 1,
      CodigoProduto: "002.005",
      NomeProduto: "SERVIÇO  DE TERCEIROS",
      ItemServico: "Sim",
      CodigoNatOperacao: "1.933",
      CodigoTributA: "0",
      CodigoTributB: "90",
      CodigoConfigTributPIS: "55",
      CodigoConfigTributCOFINS: "55",
      CodigoClasFiscal: "0000002",
      CodigoNCM: null,
      QuantidadeProdUnidMedPrincipal: 1,
      ValorProduto: 5121.63,
      NumeroPedComp: "0004506",
      SequenciaItemPedComp: 1,
    },
  ],
  MovEstqClasseRecDespChildList: [
    {
      CodigoClasseRecDesp: "16.15",
      Valor: 5121.63,
      Percentual: 100,
      RateioMovEstqChildList: [
        { CodigoClasseRecDesp: "16.15", CodigoCentroCtrl: "00010.00002.00002", Valor: 5121.63, Percentual: 100.0 },
      ],
    },
  ],
  MovEstqArquivoChildList: [{ Sequencia: 1 }, { Sequencia: 2 }],
};

describe("janelaOcupada (releitura fora das outras rotinas no Alvo)", () => {
  const em = (h: number, m: number) => new Date(Date.UTC(2026, 11, 17, h, m, 30));
  it("bloqueia :00–:02 (compras-status), :18–:23 (Vendas :20) e :33–:44 (contas a pagar :35, Contratos :40)", () => {
    for (const m of [0, 2, 18, 20, 23, 33, 35, 40, 44]) expect(janelaOcupada(em(14, m))).toBe(true);
  });
  it("libera o resto da hora", () => {
    for (const m of [3, 17, 24, 32, 45, 57]) expect(janelaOcupada(em(14, m))).toBe(false);
  });
  it("bloqueia 05:00–05:20 UTC (varreduras de Vendas) e 23:00–23:10 UTC (produtos)", () => {
    for (const m of [3, 9, 15, 20]) expect(janelaOcupada(em(5, m))).toBe(true);
    for (const m of [3, 6, 9]) expect(janelaOcupada(em(23, m))).toBe(true);
    expect(janelaOcupada(em(5, 24))).toBe(false);
    expect(janelaOcupada(em(23, 12))).toBe(false);
    expect(janelaOcupada(em(4, 9))).toBe(false);
  });
});

describe("cabecalhoExtra", () => {
  it("lê condição, tipo pag/rec, usuário, integração e conta os anexos; observação vazia vira nulo", () => {
    expect(cabecalhoExtra(movArprom)).toEqual({
      codigo_cond_pag: "0000050",
      codigo_tipo_pag_rec: "0000016",
      codigo_usuario: "FISCAL",
      integrado_financeiro: "Sim",
      observacao: null,
      qtd_anexos: 2,
    });
  });
  it("corta a observação em 500 caracteres e aceita lançamento sem listas", () => {
    const r = cabecalhoExtra({ Observacao: "x".repeat(800) });
    expect(r.observacao).toHaveLength(500);
    expect(r.qtd_anexos).toBe(0);
    expect(r.codigo_cond_pag).toBeNull();
  });
});

describe("montarItens", () => {
  it("uma linha por item, com produto, natureza, CST, PIS/COFINS e pedido", () => {
    expect(montarItens(movArprom, "1.01", 21907, AGORA)).toEqual([
      {
        codigo_empresa_filial: "1.01",
        chave_movestq: 21907,
        sequencia: 1,
        codigo_produto: "002.005",
        nome_produto: "SERVIÇO  DE TERCEIROS",
        item_servico: "Sim",
        codigo_nat_operacao: "1.933",
        codigo_tribut_a: "0",
        codigo_tribut_b: "90",
        config_pis: "55",
        config_cofins: "55",
        codigo_clas_fiscal: "0000002",
        codigo_ncm: null,
        quantidade: 1,
        valor_produto: 5121.63,
        pedido_numero: "0004506",
        pedido_sequencia: 1,
        carregado_em: AGORA,
      },
    ]);
  });
  it("sequência repetida ou ausente não quebra a chave primária", () => {
    const mov = { ItemMovEstqChildList: [{ Sequencia: 1 }, { Sequencia: 1 }, {}] };
    expect(montarItens(mov, "1.01", 1, AGORA).map((i) => i.sequencia)).toEqual([1, 10002, 10003]);
  });
  it("CST numérico vira texto; lançamento sem itens = lista vazia", () => {
    expect(montarItens({ ItemMovEstqChildList: [{ Sequencia: 1, CodigoTributB: 90 }] }, "1.01", 1, AGORA)[0].codigo_tribut_b).toBe("90");
    expect(montarItens({}, "1.01", 1, AGORA)).toEqual([]);
  });
});

describe("montarRateio", () => {
  it("uma linha por classe × centro de custo, com percentuais e valores", () => {
    const mov = {
      MovEstqClasseRecDespChildList: [
        {
          CodigoClasseRecDesp: "19.06",
          Valor: 500,
          Percentual: 100,
          RateioMovEstqChildList: [
            { CodigoCentroCtrl: "00008.00002.00001", Percentual: 25, Valor: 125 },
            { CodigoCentroCtrl: "00008.00002.00002", Percentual: 75, Valor: 375 },
          ],
        },
      ],
    };
    const r = montarRateio(mov, "1.01", 22700, AGORA);
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ ordem_classe: 1, ordem_rateio: 1, codigo_classe: "19.06", valor_classe: 500, codigo_centro_ctrl: "00008.00002.00001", percentual: 25, valor: 125 });
    expect(r[1]).toMatchObject({ ordem_classe: 1, ordem_rateio: 2, codigo_centro_ctrl: "00008.00002.00002", percentual: 75, valor: 375 });
  });
  it("classe sem centro de custo vira uma linha com ordem_rateio 0 e CC nulo", () => {
    const r = montarRateio({ MovEstqClasseRecDespChildList: [{ CodigoClasseRecDesp: "11.08", Valor: 10, Percentual: 100 }] }, "1.01", 1, AGORA);
    expect(r).toEqual([
      expect.objectContaining({ ordem_classe: 1, ordem_rateio: 0, codigo_classe: "11.08", codigo_centro_ctrl: null, percentual: null, valor: null }),
    ]);
  });
  it("o exemplo real da ARPROM fecha: soma do rateio = valor da classe", () => {
    const r = montarRateio(movArprom, "1.01", 21907, AGORA);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ codigo_classe: "16.15", codigo_centro_ctrl: "00010.00002.00002", valor: 5121.63, percentual: 100 });
  });
});
