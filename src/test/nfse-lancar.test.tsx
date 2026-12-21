import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ContextoLancamento, ListaParaLancar, NotaParaLancar } from "@/services/nfseLancarService";
import type { DetalheNfse } from "@/services/nfseRecebidasService";

/**
 * NFSE-L2-C — tela "Lançar NFS-e" em 7 passos. Dados reais devolvidos por nfse_lancar_lista (L2-A) e
 * nfse_lancar_contexto (L2-B) em 21/12/2026, lidos com a usuária Viviane (sem is_admin): SPSP 1918 (contrato CT 24,
 * parcela 4, retenção com ISS) e Waters 44234 (pedido 4451). A terceira nota é uma trava "sem pedido nem contrato".
 */
const toast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

const SPSP = "35290052266494923000155000000000191826128589544130";
const WATERS = "35057081200158141000137000000004423426121228406974";
const TRAVA = "35000000000000000000000000000000000000000000000001";

const nota = (o: Partial<NotaParaLancar>): NotaParaLancar => ({
  chave_acesso: "",
  numero: null,
  prestador_nome: null,
  prestador_doc: null,
  data_emissao: null,
  valor_servico: null,
  valor_liquido: null,
  dias_desde_emissao: null,
  retencao: { total: 0, iss_retido: false },
  anexos: { nf: 0, boleto: 0 },
  pedido: { sugerido: null, abertos: 0, sem_saldo: [] },
  contrato: { sugerido: null, contratos: 0, parcelas_livres: 0, livres_mesmo_valor: 0, livres_anteriores: 0 },
  vinculo: "nenhum",
  trava: null,
  situacao: "pronta",
  ...o,
});

const LISTA: ListaParaLancar = {
  gerado_em: "2026-12-21T16:09:06Z",
  desde: null,
  adn_lido_em: "2026-12-21T16:00:05Z",
  titulos_lidos_em: "2026-12-21T15:41:06Z",
  contratos_lidos_em: "2026-12-17T13:40:11Z",
  lancamentos_lidos_em: "2026-12-21T15:41:09Z",
  notas: [
    nota({
      chave_acesso: WATERS,
      numero: "44234",
      prestador_nome: "WATERS TECHNOLOGIES DO BRASIL LTDA",
      prestador_doc: "00158141000137",
      data_emissao: "2026-12-03",
      valor_servico: 14495.78,
      valor_liquido: 13821.72,
      retencao: { total: 674.06, iss_retido: false },
      pedido: {
        sugerido: { numero: "0004451", aprovado: "Total", saldo: 14495.78, valor_igual: true, citado_na_nota: true, cobre_valor: true },
        abertos: 1,
        sem_saldo: [],
      },
      vinculo: "pedido",
    }),
    nota({
      chave_acesso: SPSP,
      numero: "1918",
      prestador_nome: "SPSP - SISTEMA DE PRESTACAO DE SERVICOS PADRONIZADOS LTDA",
      prestador_doc: "66494923000155",
      data_emissao: "2026-12-15",
      valor_servico: 19641.15,
      valor_liquido: 15388.84,
      retencao: { total: 4252.31, iss_retido: true },
      contrato: {
        sugerido: { numero: "000000024", parcela: 4, valor: 19641.15, vencimento: "2026-12-30", competencia: "2026-11-30" },
        contratos: 1,
        parcelas_livres: 9,
        livres_mesmo_valor: 9,
        livres_anteriores: 0,
      },
      vinculo: "contrato",
    }),
    nota({
      chave_acesso: TRAVA,
      numero: "77",
      prestador_nome: "FORNECEDOR SEM PEDIDO LTDA",
      prestador_doc: "11222333000144",
      data_emissao: "2026-12-10",
      valor_servico: 500,
      trava: "sem_pedido_nem_contrato",
      situacao: "trava",
    }),
  ],
};

const parcela = (sequencia: number, vencimento: string, competencia: string, nf?: [string, number, string]) => ({
  sequencia,
  valor: 19641.15,
  vencimento,
  competencia,
  livre: !nf,
  notas: nf ? [{ numero: nf[0], chave_movestq: nf[1], lancada_em: nf[2] }] : [],
});

const base = {
  gerado_em: "2026-12-21T16:09:12Z",
  pedidos_lidos_em: "2026-12-21T16:01:07Z",
  contratos_lidos_em: "2026-12-17T13:40:11Z",
  lancamentos_lidos_em: "2026-12-21T15:41:09Z",
};

const CONTEXTO: Record<string, ContextoLancamento> = {
  [SPSP]: {
    ...base,
    nota: {
      chave_acesso: SPSP,
      numero: "1918",
      prestador_nome: "SPSP - SISTEMA DE PRESTACAO DE SERVICOS PADRONIZADOS LTDA",
      prestador_doc: "66494923000155",
      data_emissao: "2026-12-15",
      competencia: "2026-12-15",
      valor_servico: 19641.15,
      valor_liquido: 15388.84,
      situacao_fisco: "normal",
      situacao_alvo: "nao_lancada",
    },
    retencao: {
      tem_xml: true,
      iss_retido: true,
      iss: 982.06,
      irrf: 196.41,
      inss: 2160.53,
      pis_cofins_csll: 913.31,
      total: 4252.31,
      valor_liquido: 15388.84,
      confere: true,
      tp_ret_iss: "2",
      tp_ret_pis_cofins: "3",
      pis_informado: 324.08,
      cofins_informado: 1492.73,
    },
    pedidos: [],
    contratos: [
      {
        numero: "000000024",
        descricao: "PF-SRV-2026-008  SPSP",
        objeto: "REFERENTE AO SERVIÇO DE LIMPEZA GERAL",
        integracao: "Financeiro por Parcela",
        inicio_vigencia: "2026-09-03",
        fim_vigencia: "2027-09-03",
        valor_atual: 235693.8,
        parcela_sugerida: 4,
        livres_anteriores: 0,
        parcelas: [
          parcela(1, "2026-09-30", "2026-08-31", ["144678", 20787, "2026-10-01T12:11:38Z"]),
          parcela(2, "2026-10-30", "2026-09-30", ["173241", 21924, "2026-11-06T14:38:36Z"]),
          parcela(3, "2026-11-30", "2026-10-31", ["1095", 22693, "2026-11-30T17:16:57Z"]),
          parcela(4, "2026-12-30", "2026-11-30"),
          parcela(5, "2027-01-30", "2026-12-31"),
        ],
        rateio_referencia: {
          nota: "1095",
          chave_movestq: 22693,
          lancada_em: "2026-11-30T17:16:57Z",
          linhas: [
            { cc: "00010.00002.00001", valor: 19641.15, classe: "21.12", nome_cc: "ADMINISTRATIVO", percentual: 100, nome_classe: "SERVICOS DE LIMPEZA GERAL" },
          ],
        },
      },
    ],
  },
  [WATERS]: {
    ...base,
    nota: {
      chave_acesso: WATERS,
      numero: "44234",
      prestador_nome: "WATERS TECHNOLOGIES DO BRASIL LTDA",
      prestador_doc: "00158141000137",
      data_emissao: "2026-12-03",
      competencia: "2026-12-03",
      valor_servico: 14495.78,
      valor_liquido: 13821.72,
      situacao_fisco: "normal",
      situacao_alvo: "nao_lancada",
    },
    retencao: {
      tem_xml: true,
      iss_retido: false,
      iss: 0,
      irrf: 0,
      inss: 0,
      pis_cofins_csll: 674.06,
      total: 674.06,
      valor_liquido: 13821.72,
      confere: true,
      tp_ret_iss: "1",
      tp_ret_pis_cofins: "3",
      pis_informado: 0,
      cofins_informado: 0,
    },
    pedidos: [
      {
        numero: "0004451",
        aprovado: "Total",
        status: "Aberto",
        data_pedido: "2026-07-17",
        valor_total: 14495.78,
        saldo: 14495.78,
        mesmo_cnpj: true,
        valor_igual: true,
        citado_na_nota: true,
        cobre_valor: true,
        sugerido: true,
        rateio: [
          { cc: "00008.00001.00002", valor: 14495.78, classe: "19.02", nome_cc: "LABORATORIO", percentual: 100, nome_classe: "MANUTENCAO DE EQUIPAMENTOS" },
        ],
      },
    ],
    contratos: [],
  },
  [TRAVA]: {
    ...base,
    nota: {
      chave_acesso: TRAVA,
      numero: "77",
      prestador_nome: "FORNECEDOR SEM PEDIDO LTDA",
      prestador_doc: "11222333000144",
      data_emissao: "2026-12-10",
      competencia: "2026-12-10",
      valor_servico: 500,
      valor_liquido: 500,
      situacao_fisco: "normal",
      situacao_alvo: "nao_lancada",
    },
    retencao: {
      tem_xml: true, iss_retido: false, iss: 0, irrf: 0, inss: 0, pis_cofins_csll: 0, total: 0, valor_liquido: 500,
      confere: true, tp_ret_iss: "1", tp_ret_pis_cofins: null, pis_informado: 0, cofins_informado: 0,
    },
    pedidos: [],
    contratos: [],
  },
};

const listar = vi.fn(async (_desde: string | null) => LISTA);
vi.mock("@/services/nfseLancarService", () => ({
  listarParaLancar: (desde: string | null) => listar(desde),
  contextoLancamento: async (chave: string) => CONTEXTO[chave] ?? null,
}));

vi.mock("@/services/nfseRecebidasService", async (original) => ({
  ...(await original<typeof import("@/services/nfseRecebidasService")>()),
  buscarDetalheNfse: async (chave: string) =>
    ({
      nota: { descricao_servico: chave === SPSP ? "Serviço de limpeza geral — dezembro" : "Manutenção de equipamento" },
      pedidos: { vinculados: [], candidatos: [] },
      movestq: null,
      anexos: [],
      docfin: { parcelas: [] },
      meta: { adn_lido_em: "2026-12-21T16:00:05Z", titulos_lidos_em: null, alvo_espelho_desde: null },
    }) as unknown as DetalheNfse,
}));

const previaTela = vi.fn();
const lancarTela = vi.fn();
vi.mock("@/services/nfseTelaService", async (original) => ({
  ...(await original<typeof import("@/services/nfseTelaService")>()),
  saudeTela: async () => ({ estado: "ligada" }),
  previaTela: (...a: unknown[]) => previaTela(...a),
  lancarTela: (...a: unknown[]) => lancarTela(...a),
}));

import ComprasNotasServicoLancar from "@/pages/ComprasNotasServicoLancar";

let root: Root | undefined;
let container: HTMLDivElement | undefined;
beforeAll(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterAll(() => vi.unstubAllGlobals());
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  document.body.innerHTML = "";
  listar.mockClear();
});

const esperar = () =>
  act(async () => {
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
  });

async function montar() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() =>
    root!.render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ComprasNotasServicoLancar />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await esperar();
}

/** Intl põe espaço não separável em "R$ 1,00": normaliza para comparar com o texto escrito. */
const texto = () => (container!.textContent ?? "").replace(/\u00a0/g, " ");
const botao = (t: string) => {
  const b = [...container!.querySelectorAll("button")].find((x) => (x.textContent ?? "").trim().includes(t));
  if (!b) throw new Error(`botão "${t}" não encontrado`);
  return b as HTMLButtonElement;
};
const clicar = async (t: string) => {
  act(() => botao(t).click());
  await esperar();
};
const digitar = (input: HTMLInputElement | HTMLTextAreaElement, v: string) => {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
  act(() => {
    setter.call(input, v);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
/** A caixa (Radix Dialog) abre num portal no document.body, fora do container. */
const botaoNaCaixa = (t: string) => {
  const caixa = document.body.querySelector('[role="dialog"]');
  if (!caixa) throw new Error("caixa não aberta");
  const b = [...caixa.querySelectorAll("button")].find((x) => (x.textContent ?? "").trim().includes(t));
  if (!b) throw new Error(`botão "${t}" não encontrado na caixa`);
  return b as HTMLButtonElement;
};

describe("Lançar NFS-e — lista (passo 1)", () => {
  it("abre nos últimos 90 dias e mostra vínculo, retenção, anexos e trava de cada nota", async () => {
    await montar();
    expect(listar).toHaveBeenCalledTimes(1);
    expect(listar.mock.calls[0][0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(texto()).toContain("3 de 3 notas");
    expect(texto()).toContain("Contrato CT 24 · parcela 4");
    expect(texto()).toContain("Pedido 4451");
    expect(texto()).toContain("Retenção R$ 4.252,31");
    // DL-7: faltar o boleto ou o PDF não trava mais — vira selo, não "falta"
    expect(texto()).toContain("Sem boleto");
    expect(texto()).toContain("Sem PDF da nota");
    expect(texto()).not.toContain("Falta boleto");
    expect(texto()).toContain("Nenhum pedido ou contrato aberto deste fornecedor");
    expect(texto()).toContain("parcelas dos contratos lidas em");
    expect(botao("A nota não está na lista").disabled).toBe(true);

    await clicar("Ver todas as datas");
    expect(listar).toHaveBeenLastCalledWith(null);
  });

  it("a busca filtra por fornecedor ou número", async () => {
    await montar();
    digitar(container!.querySelector('input[placeholder^="Fornecedor"]') as HTMLInputElement, "waters");
    await esperar();
    expect(texto()).toContain("1 de 3 notas");
    expect(texto()).not.toContain("SPSP - SISTEMA");
  });
});

describe("Lançar NFS-e — contrato com retenção (SPSP 1918, CT 24)", () => {
  it("percorre os 7 passos sem enviar nada", async () => {
    await montar();
    await clicar("SPSP - SISTEMA");

    // 1 — confere a nota
    expect(texto()).toContain("Confira a nota");
    expect(texto()).toContain("66.494.923/0001-55");
    expect(texto()).toContain("Serviço de limpeza geral — dezembro");
    expect(texto()).toContain("ainda não lançada");
    await clicar("Está certo");

    // 2 — retenção: Continuar só depois de Sim/Não; valores do XML
    expect(texto()).toContain("O XML informa R$ 4.252,31 de retenção, com ISS retido");
    expect(botao("Continuar").disabled).toBe(true);
    await clicar("Sim");
    const campos = [...container!.querySelectorAll('input[inputmode="decimal"]')] as HTMLInputElement[];
    expect(campos.map((c) => c.value)).toEqual(["982,06", "196,41", "2.160,53", "913,31"]);
    expect(texto()).toContain("R$ 15.388,84");
    expect(texto()).not.toContain("Diferente do XML");
    digitar(campos[1], "0");
    await esperar();
    expect(texto()).toContain("Diferente do XML (R$ 4.252,31)");
    digitar(campos[1], "196,41");
    await esperar();
    expect(texto()).not.toContain("Diferente do XML");
    await clicar("Continuar");

    // 3 — anexos: XML vai junto; para enviar pela tela, falta o PDF (o gerado do XML é a L3); sem boleto, a justificativa (DL-7)
    expect(texto()).toContain("NFS-e 1918 - XML oficial.xml");
    expect(texto()).toContain("Falta para enviar");
    expect(texto()).toContain("Sem o boleto, a nota só vai com a justificativa");
    expect(botao("NF será lançada sem boleto").disabled).toBe(false);
    await clicar("Continuar"); // segue sem justificar: o passo 7 cobra

    await clicar("Voltar"); // 4 → 3: volta para justificar
    await clicar("NF será lançada sem boleto");
    const caixa = document.body.querySelector('[role="dialog"]')!;
    const campo = caixa.querySelector("textarea") as HTMLTextAreaElement;
    digitar(campo, "curta");
    await esperar();
    expect(botaoNaCaixa("Salvar justificativa").disabled).toBe(true); // < 15 caracteres
    digitar(campo, "  Fornecedor não emite boleto;\n pagamento por PIX  ");
    await esperar();
    expect(botaoNaCaixa("Salvar justificativa").disabled).toBe(false);
    act(() => botaoNaCaixa("Salvar justificativa").click());
    await esperar();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(texto()).toContain("Justificativa: Fornecedor não emite boleto; pagamento por PIX");
    expect(texto()).toContain("Sem boleto, justificado");
    await clicar("Continuar");

    // 4 — parcela 4 sugerida e marcada; parcelas com nota listadas
    expect(texto()).toContain("Parcelas com nota: 1 (144678) · 2 (173241) · 3 (1095)");
    const p4 = botao("Parcela 4 de 5");
    expect(p4.getAttribute("aria-checked")).toBe("true");
    expect(texto()).toContain("Sugerida pelo Hub");
    await clicar("Vincular");

    // 5 — rateio da última nota do contrato
    expect(texto()).toContain("NFS-e 1095 (lançamento 22693");
    expect(texto()).toContain("21.12");
    expect(texto()).toContain("ADMINISTRATIVO");
    expect(texto()).toContain("Soma = R$ 19.641,15 = valor da nota.");
    await clicar("Confirmar");

    // 6 — vencimento da parcela; paga na terça anterior (30/12/2026 é quarta)
    expect((container!.querySelector('input[type="date"]') as HTMLInputElement).value).toBe("2026-12-30");
    expect(texto()).toContain("29/12/2026 — terça-feira anterior ao vencimento");
    expect(texto()).toContain("R$ 15.388,84");
    await clicar("Confirmar");

    // 7 — resumo e conferências; sem PDF e sem boleto viram aviso; envio desligado
    expect(texto()).toContain("Contrato CT 24, parcela 4 de 5: parcela ainda livre");
    expect(texto()).toContain("Retenção igual à do XML (R$ 4.252,31)");
    expect(texto()).toContain("Sem PDF anexado: para enviar pela tela, anexe o do fornecedor no passo 3");
    expect(texto()).toContain("Sem boleto no Hub: a nota vai sem ele");
    expect(texto()).toContain('Justificativa de ir sem boleto: "Fornecedor não emite boleto; pagamento por PIX"');
    expect(container!.querySelectorAll('[aria-label="Não confere"]').length).toBe(0);
    expect(texto()).toContain("Tudo confere nos espelhos do Hub (os avisos em amarelo não impedem o lançamento)");
    // L1-B: contrato e retenção ficam para a L5; sem PDF anexado, não dá para enviar — nada vai ao gateway
    expect(texto()).toContain("Nota de contrato: o envio pela tela chega com a NFSE-L5");
    expect(texto()).toContain("Nota com retenção: o envio pela tela chega com a NFSE-L5");
    expect(texto()).toContain("Anexe o PDF da nota no passo 3");
    expect(botao("Pedir a prévia ao Alvo").disabled).toBe(true);
    expect(botao("Enviar ao Alvo").disabled).toBe(true);
    expect(previaTela).not.toHaveBeenCalled();
  });
});

describe("Lançar NFS-e — pedido (Waters 44234, PC 4451)", () => {
  it("sugere o pedido e traz o rateio dele", async () => {
    await montar();
    await clicar("WATERS TECHNOLOGIES");
    await clicar("Está certo");
    expect(texto()).toContain("O XML informa R$ 674,06 de retenção. Confira");
    await clicar("Não");
    expect(texto()).toContain("O XML informa R$ 674,06 de retenção. Tem certeza?");
    await clicar("Sim");
    await clicar("Continuar");
    await clicar("Continuar");
    expect(botao("Pedido 4451").getAttribute("aria-checked")).toBe("true");
    expect(texto()).toContain("Citado na nota");
    await clicar("Vincular");
    expect(texto()).toContain("Vem do pedido 4451.");
    expect(texto()).toContain("19.02");
    expect(texto()).toContain("LABORATORIO");
    await clicar("Confirmar");
    // pedido: sem vencimento padrão — a pessoa informa o do boleto
    expect((container!.querySelector('input[type="date"]') as HTMLInputElement).value).toBe("");
    expect(texto()).toContain("Informe o vencimento do boleto.");
    digitar(container!.querySelector('input[type="date"]') as HTMLInputElement, "2027-01-05");
    await esperar();
    await clicar("Confirmar");
    // 7 — sem boleto e sem justificativa: só a justificativa fica em vermelho (DL-7)
    expect(texto()).toContain("Sem boleto no Hub: a nota vai sem ele");
    expect(texto()).toContain("Justificativa de ir sem boleto: falta");
    expect(texto()).toContain("sem boleto, falta a justificativa");
    expect(container!.querySelectorAll('[aria-label="Não confere"]').length).toBe(1);
    expect(texto()).toContain("Há conferências que não batem");
    // pedido com retenção: fica para a L5; e as conferências em vermelho também travam o envio
    expect(texto()).toContain("Nota com retenção");
    expect(texto()).toContain("Há conferências do Hub em vermelho");
    expect(botao("Enviar ao Alvo").disabled).toBe(true);
    expect(previaTela).not.toHaveBeenCalled();
  });
});

describe("Lançar NFS-e — trava", () => {
  it("sem pedido nem contrato: o passo 4 não deixa vincular", async () => {
    await montar();
    await clicar("FORNECEDOR SEM PEDIDO");
    await clicar("Está certo");
    await clicar("Não");
    await clicar("Continuar");
    await clicar("Continuar");
    expect(texto()).toContain("Nenhum pedido ou contrato aberto deste fornecedor. Peça um pedido a Compras.");
    expect(botao("Vincular").disabled).toBe(true);
  });
});
