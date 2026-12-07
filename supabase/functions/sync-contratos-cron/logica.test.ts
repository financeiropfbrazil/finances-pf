// deno test supabase/functions/sync-contratos-cron/logica.test.ts
// Formas das respostas copiadas do que o Alvo devolveu em 04/12/2026 (PLANO-CONTRATOS §3, §4.1.1).
import { assert, assertEquals } from "jsr:@std/assert@1.0.8";
import {
  Banco,
  classificarLoad,
  Deps,
  endpointLoad,
  envelopeLista,
  ItemFila,
  naJanelaDeVendas,
  novoResultado,
  numeroAlvo,
  Opcoes,
  passoContratos,
  passoDetalhe,
  passoLista,
  resumo,
  RespostaProxy,
} from "./logica.ts";

// ── Formas reais (enxutas) ────────────────────────────────────────────
const linha = (n: number, extra: Record<string, unknown> = {}) => ({
  CodigoEmpresaFilial: "1.01",
  Numero: String(n).padStart(9, "0"),
  Status: "Ativo",
  ...extra,
});
const contrato = (n: number) => ({ ...linha(n), ParcPagContratoChildList: [], Contrato1Object: { Nome: `C${n}` } });
const EM_BRANCO = { CodigoEmpresaFilial: "", Numero: "", Data: "2026-12-04T09:30:29-03:00", Status: "Proposta" };
const TIMEOUT = {
  ClassName: "Riosoft.Framework.Util.Classes.BrokenRulesException",
  Message: "Default_CommandTimeout",
  Data: null,
  HResult: -2146233088,
};

// ── Fakes ─────────────────────────────────────────────────────────────
class FakeBanco implements Banco {
  listas: unknown[][] = [];
  gravados: Array<{ id: string; payload: any }> = [];
  falhas: Array<{ id: string; erro: string }> = [];
  fila: ItemFila[] = [];
  espelho = new Map<string, string>(); // numero → id
  erroNaLista: string | null = null;
  // o que o banco responde ao gravar: por padrão imita a RPC real
  foraDaLista = new Set<string>(); // ids fora da lista (para o Load em branco virar exclusão)
  async registrarLista(linhas: any[]) {
    if (this.erroNaLista) throw new Error(this.erroNaLista);
    this.listas.push(linhas);
    let novos = 0;
    for (const l of linhas) {
      if (!this.espelho.has(l.Numero)) {
        this.espelho.set(l.Numero, `id-${l.Numero}`);
        novos++;
      }
    }
    return { linhas: linhas.length, novos, mudaram: 0, iguais: linhas.length - novos, voltaram: 0, fora_da_lista: 0 };
  }
  async filaDetalhe(limite: number) {
    return this.fila.slice(0, limite);
  }
  async idDoContrato(_f: string, n: string) {
    return this.espelho.get(n) ?? null;
  }
  async gravarDetalhe(id: string, payload: any) {
    this.gravados.push({ id, payload });
    if (payload?.Numero === "") {
      if (!this.foraDaLista.has(id)) {
        throw new Error("Load em branco para o contrato X, que está na lista do Alvo — exclusão NÃO marcada");
      }
      return { resultado: "ausente", versao: 1 };
    }
    return { resultado: "nova_versao", versao: 1 };
  }
  async registrarFalha(id: string, erro: string) {
    this.falhas.push({ id, erro });
    return { tentativas: 1, detalhe_status: "erro" };
  }
}

function opcoes(extra: Partial<Opcoes> = {}): Opcoes {
  return { pageSize: 500, maxPaginas: 10, maxDetalhes: 60, concorrencia: 2, inicio: 0, watchdogMs: 110_000, ...extra };
}

function deps(banco: FakeBanco, rotas: (endpoint: string, payload: any) => RespostaProxy, agora = () => 0) {
  const chamadas: Array<{ endpoint: string; payload: any }> = [];
  const d: Deps = {
    banco,
    agora,
    proxy: async (endpoint, _m, payload) => {
      chamadas.push({ endpoint, payload });
      return rotas(endpoint, payload);
    },
  };
  return { d, chamadas };
}
const ok = (data: unknown): RespostaProxy => ({ ok: true, status: 200, data });

// ── Endpoints e utilidades ────────────────────────────────────────────
Deno.test("endpoints com a grafia provada (Load sem loadParent; envelope da lista)", () => {
  assertEquals(endpointLoad("000000017"), "Contrato/Load?codigoEmpresaFilial=1.01&numero=000000017&loadChild=All&loadOneToOne=All");
  const e = envelopeLista(1, 500);
  assertEquals(e.Filter, "( CodigoEmpresaFilial == '1.01' )");
  assertEquals([e.FormName, e.ClassInput, e.Input, e.Order, e.Shortcut], ["contrato", "Contrato", "gridTableContrato", "Numero DESC", "contrato"]);
  assertEquals(numeroAlvo(17), "000000017");
  assertEquals(numeroAlvo(" 000000060 "), "000000060");
});

Deno.test("janela de Vendas: :18 a :24 bloqueia; :17 e :25 liberam (minuto igual em UTC e BRT)", () => {
  const em = (h: number, m: number) => Date.UTC(2026, 11, 4, h, m, 0);
  assert(naJanelaDeVendas(em(16, 20))); // 13h20 BRT
  assert(naJanelaDeVendas(em(16, 18)));
  assert(naJanelaDeVendas(em(16, 24)));
  assert(!naJanelaDeVendas(em(16, 17)));
  assert(!naJanelaDeVendas(em(16, 25)));
});

Deno.test("classificarLoad: contrato, em branco, timeout do Alvo, outro contrato, lixo", () => {
  assertEquals(classificarLoad(contrato(17), "000000017").classe, "contrato");
  assertEquals(classificarLoad(EM_BRANCO, "000000017").classe, "em_branco");
  const t = classificarLoad(TIMEOUT, "000000017");
  assertEquals(t.classe, "erro");
  assert(t.motivo!.includes("Default_CommandTimeout"));
  const outro = classificarLoad(contrato(60), "000000017");
  assertEquals(outro.classe, "erro");
  assert(outro.motivo!.includes("outro contrato"));
  assertEquals(classificarLoad(null, "1").classe, "erro");
  assertEquals(classificarLoad([contrato(1)], "1").classe, "erro");
  assertEquals(classificarLoad("", "1").classe, "erro");
});

// ── Lista ─────────────────────────────────────────────────────────────
Deno.test("lista: uma página curta = completa → vai ao banco uma vez", async () => {
  const b = new FakeBanco();
  const { d, chamadas } = deps(b, () => ok([linha(60), linha(59), linha(17)]));
  const res = novoResultado();
  await passoLista(d, opcoes(), res);
  assertEquals(chamadas.length, 1);
  assertEquals(b.listas.length, 1);
  assertEquals(b.listas[0].length, 3);
  assert(res.lista_gravada);
  assertEquals([res.novos, res.erros], [3, 0]);
});

Deno.test("lista: várias páginas são juntadas numa chamada só, sem duplicata", async () => {
  const b = new FakeBanco();
  const paginas: Record<number, unknown[]> = {
    1: [linha(60), linha(59)],
    2: [linha(59), linha(58)], // contrato novo no meio empurrou o 59 para a página 2
    3: [linha(17)],
  };
  const { d } = deps(b, (_e, p) => ok(paginas[p.PageIndex] ?? []));
  const res = novoResultado();
  await passoLista(d, opcoes({ pageSize: 2 }), res);
  assertEquals(b.listas.length, 1);
  assertEquals(b.listas[0].map((l: any) => l.Numero), ["000000060", "000000059", "000000058", "000000017"]);
  assertEquals(res.paginas, 3);
});

Deno.test("lista: limite de páginas antes da página curta → INCOMPLETA, nada vai ao banco", async () => {
  const b = new FakeBanco();
  const { d } = deps(b, (_e, p) => ok([linha(100 - p.PageIndex * 2), linha(99 - p.PageIndex * 2)]));
  const res = novoResultado();
  await passoLista(d, opcoes({ pageSize: 2, maxPaginas: 3 }), res);
  assertEquals(b.listas.length, 0);
  assert(res.lista_incompleta);
  assert(!res.lista_gravada);
  assertEquals(res.erros, 1);
});

Deno.test("lista: erro do gateway, resposta que não é array (timeout) e lista vazia → nada vai ao banco", async () => {
  for (const resposta of [
    { ok: false, status: 403, data: null, erro: "403 — endpoint fora da whitelist" } as RespostaProxy,
    ok(TIMEOUT),
    ok([]),
  ]) {
    const b = new FakeBanco();
    const { d } = deps(b, () => resposta);
    const res = novoResultado();
    await passoLista(d, opcoes(), res);
    assertEquals(b.listas.length, 0, JSON.stringify(resposta));
    assertEquals(res.erros, 1);
  }
});

Deno.test("lista: linha de outra filial ou sem número → lista inteira recusada", async () => {
  for (const ruim of [linha(5, { CodigoEmpresaFilial: "1.02" }), linha(5, { Numero: "" })]) {
    const b = new FakeBanco();
    const { d } = deps(b, () => ok([linha(60), ruim]));
    const res = novoResultado();
    await passoLista(d, opcoes(), res);
    assertEquals(b.listas.length, 0);
    assertEquals(res.erros, 1);
  }
});

Deno.test("lista: anti-wipe do banco vira erro anotado, sem derrubar a rodada", async () => {
  const b = new FakeBanco();
  b.erroNaLista = "lista recusada (anti-wipe): 26 contratos vivos não vieram (limite 4)";
  const { d } = deps(b, () => ok([linha(60)]));
  const res = novoResultado();
  await passoLista(d, opcoes(), res);
  assert(!res.lista_gravada);
  assertEquals(res.erros, 1);
  assert(String(res.detalhes[0].erro).includes("anti-wipe"));
});

// ── Detalhe ───────────────────────────────────────────────────────────
Deno.test("detalhe: contrato → grava; em branco fora da lista → excluído; em branco NA lista → falha", async () => {
  const b = new FakeBanco();
  b.fila = [
    { id: "a", numero_alvo: "000000017" },
    { id: "b", numero_alvo: "000000058" },
    { id: "c", numero_alvo: "000000059" },
  ];
  b.foraDaLista.add("b");
  const { d } = deps(b, (e) => (e.includes("000000017") ? ok(contrato(17)) : ok(EM_BRANCO)));
  const res = novoResultado();
  await passoDetalhe(d, opcoes({ concorrencia: 1 }), res);
  assertEquals([res.nova_versao, res.excluidos, res.falhas], [1, 1, 1]);
  assertEquals(b.falhas.map((f) => f.id), ["c"]);
  assert(b.falhas[0].erro.includes("exclusão NÃO marcada"));
});

Deno.test("detalhe: timeout do Alvo e contrato trocado → falha SEM chamar a gravação", async () => {
  const b = new FakeBanco();
  b.fila = [
    { id: "a", numero_alvo: "000000017" },
    { id: "b", numero_alvo: "000000018" },
  ];
  const { d } = deps(b, (e) => (e.includes("000000017") ? ok(TIMEOUT) : ok(contrato(60))));
  const res = novoResultado();
  await passoDetalhe(d, opcoes(), res);
  assertEquals(b.gravados.length, 0);
  assertEquals(res.falhas, 2);
  const erros = b.falhas.map((f) => f.erro).join(" | ");
  assert(erros.includes("Default_CommandTimeout"));
  assert(erros.includes("outro contrato"));
});

Deno.test("detalhe: erro do gateway → falha registrada; a rodada segue para o próximo", async () => {
  const b = new FakeBanco();
  b.fila = [
    { id: "a", numero_alvo: "000000017" },
    { id: "b", numero_alvo: "000000018" },
  ];
  const { d } = deps(b, (e) =>
    e.includes("000000017") ? { ok: false, status: 0, data: null, erro: "fetch ao gateway falhou" } : ok(contrato(18))
  );
  const res = novoResultado();
  await passoDetalhe(d, opcoes({ concorrencia: 1 }), res);
  assertEquals([res.falhas, res.nova_versao], [1, 1]);
});

Deno.test("detalhe: watchdog para antes de estourar", async () => {
  const b = new FakeBanco();
  b.fila = Array.from({ length: 10 }, (_, i) => ({ id: `id${i}`, numero_alvo: String(i + 1).padStart(9, "0") }));
  let t = 0;
  const { d } = deps(b, (e) => {
    t += 30_000; // cada Load "leva" 30 s
    return ok(contrato(Number(e.match(/numero=(\d+)/)![1])));
  }, () => t);
  const res = novoResultado();
  await passoDetalhe(d, opcoes({ concorrencia: 1 }), res);
  assert(res.parado_por_watchdog);
  assert(res.detalhes_tentados < 10);
});

Deno.test("detalhe: max_detalhes 0 não lê nada", async () => {
  const b = new FakeBanco();
  b.fila = [{ id: "a", numero_alvo: "000000017" }];
  const { d, chamadas } = deps(b, () => ok(contrato(17)));
  const res = novoResultado();
  await passoDetalhe(d, opcoes({ maxDetalhes: 0 }), res);
  assertEquals(chamadas.length, 0);
});

// ── Modo contratos ────────────────────────────────────────────────────
Deno.test("modo contratos: relê só quem está no espelho; o resto é relatado, sem gravar lista", async () => {
  const b = new FakeBanco();
  b.espelho.set("000000017", "id-17");
  const { d } = deps(b, () => ok(contrato(17)));
  const res = novoResultado();
  await passoContratos(d, opcoes(), ["17", "000000099"], res);
  assertEquals(b.listas.length, 0);
  assertEquals(res.contratos, [
    { contrato: "000000017", desfecho: "nova_versao" },
    { contrato: "000000099", desfecho: "nao_esta_no_espelho", obs: "rode o modo lista/rotina" },
  ]);
});

// ── Resumo ────────────────────────────────────────────────────────────
Deno.test("resumo: lista gravada e lista não gravada", () => {
  const r = novoResultado();
  r.lista_gravada = true;
  r.paginas = 1;
  r.linhas_lidas = 36;
  r.novos = 36;
  const s = resumo("rotina", r, "v1", ["fila 0"]);
  assert(s.startsWith("[rotina] · lista 1 pág., 36 contratos (novos 36"));
  assert(s.endsWith("fila 0 · edge v1"));
  const r2 = novoResultado();
  r2.lista_incompleta = true;
  r2.erros = 1;
  const s2 = resumo("lista", r2, "v1");
  assert(s2.includes("lista NÃO gravada"));
  assert(s2.includes("LISTA INCOMPLETA"));
  assert(!s2.includes("detalhe"));
});
