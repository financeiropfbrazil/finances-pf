import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

/** NFSE-B1 — a leitura do boleto acontece sozinha ao anexar, fica guardada e aparece ao abrir a nota. */
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

import { LeituraBoleto } from "@/components/nfse/NfseDetalheEtapas";
import type { AnexoNfse, BoletoConferidoIA, LeituraBoletoIA, LeituraSalva } from "@/services/nfseRecebidasService";

const LINHA = "00000.00000 00000.000000 00000.000000 0 00000000021900";
const anexo = (id: string, enviado_em = "2026-12-01T12:00:00Z"): AnexoNfse => ({
  id, tipo: "boleto", bucket_id: "b", storage_path: `x/${id}.pdf`, nome_original: `${id}.pdf`, tamanho_bytes: 1, enviado_em, enviado_por: "mirlene.oliveira",
});
const boleto = (confere: Partial<BoletoConferidoIA["confere"]> = {}): BoletoConferidoIA => ({
  lido: {
    linha_digitavel: LINHA, linha_legivel: true, banco_impresso: "001-9", beneficiario_nome: "FORNECEDOR EXEMPLO", beneficiario_cnpj: "11111111000191",
    pagador_cnpj: "26602204000196", vencimento: "2027-01-20", valor_documento: 219, nosso_numero: "1", numero_documento: "123", pix_copia_e_cola: null,
  },
  conferencia: {
    valida: true, tipo: "bancario", linha: LINHA.replace(/\D/g, ""), linha_formatada: LINHA, codigo_barras: "0", banco: "001", valor: 219,
    vencimento: "2027-01-20", erros: [],
  },
  confere: { vencimento: true, valor: true, pagador_pf: true, beneficiario: "igual_prestador", ...confere },
  perfeita: true,
});
const leitura = (boletos: BoletoConferidoIA[]): LeituraBoletoIA => ({
  versao: "v3", boletos, todas_perfeitas: boletos.length > 0, prestador_doc: null,
  uso: { modelo_solicitado: "m", modelo_usado: "m", input_tokens: 1, output_tokens: 1, duracao_ms: 1000 },
});
const salva = (id: string, extra: Partial<LeituraSalva> = {}): LeituraSalva => ({
  anexo_id: id, status: "lida", lido_em: "2026-12-29T18:20:00Z", lido_por: "automatico", tentativas: 1, ultimo_erro: null, leitura: leitura([boleto()]), ...extra,
});

let root: Root | undefined;
let container: HTMLDivElement;
beforeAll(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-29T18:30:00Z") });
});
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  vi.useRealTimers();
});
const passar = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function montar(ui: React.ReactElement) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root!.render(ui));
  await passar(0);
}
const botoes = () => Array.from(container.querySelectorAll("button")).map((b) => (b.textContent ?? "").trim());
const clicar = async (texto: string) => {
  const b = Array.from(container.querySelectorAll("button")).find((x) => (x.textContent ?? "").trim() === texto)!;
  await act(async () => b.click());
  await passar(0);
};

describe("leitura automática do boleto (NFSE-B1)", () => {
  it("nota com leitura guardada: a linha aparece sem clicar, e o botão vira \"Ler de novo\"", async () => {
    const leitor = vi.fn();
    const buscar = vi.fn(async () => [salva("a1")]);
    await montar(<LeituraBoleto anexos={[anexo("a1")]} chave="K" origem="nfe" leitor={leitor} buscar={buscar} />);
    expect(buscar).toHaveBeenCalledWith("nfe", "K");
    expect(container.textContent).toContain(LINHA);
    expect(container.textContent).toContain("Leitura automática, guardada em 29/12/2026");
    expect(botoes()).toContain("Ler de novo");
    expect(botoes()).not.toContain("Ler linha digitável");
    expect(leitor).not.toHaveBeenCalled();
    await passar(60_000);
    expect(buscar).toHaveBeenCalledTimes(1);
  });

  it("boleto recém-anexado: mostra \"Lendo…\", pergunta de novo e troca pela linha quando chega", async () => {
    let lista: LeituraSalva[] = [];
    const buscar = vi.fn(async () => lista);
    await montar(<LeituraBoleto anexos={[anexo("a1", "2026-12-29T18:29:58Z")]} chave="K" buscar={buscar} />);
    expect(container.textContent).toContain("Lendo a linha digitável");
    expect(botoes()).not.toContain("Ler linha digitável");
    lista = [salva("a1", { status: "lendo", lido_em: null, leitura: null })];
    await passar(4_000);
    expect(container.textContent).toContain("Lendo a linha digitável");
    lista = [salva("a1")];
    await passar(4_000);
    expect(container.textContent).toContain(LINHA);
    expect(container.textContent).not.toContain("Lendo a linha digitável");
  });

  it("automático desligado: depois de 3 minutos sem leitura, o botão volta", async () => {
    await montar(<LeituraBoleto anexos={[anexo("a1", "2026-12-29T18:29:58Z")]} chave="K" buscar={async () => []} />);
    expect(botoes()).not.toContain("Ler linha digitável");
    await passar(3 * 60_000 + 8_000);
    expect(botoes()).toContain("Ler linha digitável");
    expect(container.textContent).not.toContain("Lendo a linha digitável");
  });

  it("consulta falhou: sobra o botão de ler, como antes", async () => {
    await montar(<LeituraBoleto anexos={[anexo("a1")]} chave="K" buscar={async () => { throw new Error("x"); }} />);
    expect(botoes()).toContain("Ler linha digitável");
  });

  it("\"Ler de novo\" troca só a leitura daquele boleto", async () => {
    const novo = boleto();
    novo.lido.beneficiario_nome = "RELIDO";
    const leitor = vi.fn(async () => leitura([novo]));
    await montar(<LeituraBoleto anexos={[anexo("a1"), anexo("a2")]} chave="K" leitor={leitor} buscar={async () => [salva("a1"), salva("a2")]} />);
    await clicar("Ler de novo · a2.pdf");
    expect(leitor).toHaveBeenCalledTimes(1);
    expect(container.textContent!.match(/RELIDO/g)).toHaveLength(1);
    expect(container.textContent).toContain("Leitura pelo botão, guardada");
    expect(container.textContent).toContain("Leitura automática, guardada");
  });

  it("falha e PDF sem boleto são ditos na tela", async () => {
    await montar(
      <LeituraBoleto
        anexos={[anexo("a1"), anexo("a2")]}
        chave="K"
        buscar={async () => [
          salva("a1", { status: "falha", lido_em: null, leitura: null, ultimo_erro: "tempo esgotado" }),
          salva("a2", { status: "sem_boleto", leitura: leitura([]) }),
        ]}
      />,
    );
    expect(container.textContent).toContain("A leitura automática falhou · a1.pdf: tempo esgotado");
    expect(container.textContent).toContain("nenhuma linha digitável encontrada");
  });

  it("linha perfeita com beneficiário diferente avisa para conferir antes de pagar", async () => {
    await montar(
      <LeituraBoleto anexos={[anexo("a1")]} chave="K" buscar={async () => [salva("a1", { leitura: leitura([boleto({ beneficiario: "diferente" })]) })]} />,
    );
    expect(container.textContent).toContain("confira antes de pagar: o beneficiário não é o fornecedor da nota.");
  });
});
