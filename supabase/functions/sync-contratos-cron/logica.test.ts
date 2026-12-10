// deno test supabase/functions/sync-contratos-cron/logica.test.ts
// Formas das respostas copiadas do que o Alvo devolveu em 04/12/2026 (PLANO-CONTRATOS §3, §4.1.1)
// e, para as NFs (CT-9b), do MovEstq/Load de 10/12/2026 (NF 22273 do contrato 032, §4.5).
import { assert, assertEquals } from "jsr:@std/assert@1.0.8";
import {
  Banco,
  classificarLoad,
  classificarMovEstq,
  Deps,
  DISJUNTOR_NFS,
  endpointLoad,
  endpointMovEstqLoad,
  ENDPOINT_MOVESTQ_LISTA,
  envelopeLista,
  envelopeMovEstqLista,
  ItemFila,
  ItemFilaNf,
  naJanelaDeVendas,
  novoResultado,
  numeroAlvo,
  Opcoes,
  passoContratos,
  passoDetalhe,
  passoLista,
  passoNfs,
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
  // ── CT-9b: imita contratos_nf_fila / _gravar / _registrar_falha ──
  nfFila: ItemFilaNf[] = [];
  nfFilaErro: string | null = null;
  nfPedidosFila: number[] = [];
  nfGravadas = new Map<number, string>(); // chave → JSON gravado
  nfChamadasGravar: Array<{ chave: number; payload: any }> = [];
  nfFalhas: Array<{ chave: number; erro: string }> = [];
  nfErroAoGravar: string | null = null;
  async filaNfs(limite: number) {
    this.nfPedidosFila.push(limite);
    if (this.nfFilaErro) throw new Error(this.nfFilaErro);
    return this.nfFila.slice(0, limite);
  }
  async gravarNf(chave: number, payload: any) {
    this.nfChamadasGravar.push({ chave, payload });
    if (this.nfErroAoGravar) throw new Error(this.nfErroAoGravar);
    if (payload === null) return { resultado: "nao_encontrada" };
    if (!payload?.Chave) throw new Error(`resposta do Alvo sem NF (chave ${chave})`);
    const antes = this.nfGravadas.get(chave);
    const agora = JSON.stringify(payload);
    this.nfGravadas.set(chave, agora);
    const itens = (payload.ItemMovEstqChildList ?? []).filter((i: any) => i.NumeroContrato).length;
    return { resultado: antes === undefined ? "nova" : antes === agora ? "sem_mudanca" : "alterada", itens_contrato: itens };
  }
  async registrarFalhaNf(chave: number, erro: string) {
    this.nfFalhas.push({ chave, erro });
    return { tentativas: 1, situacao: "erro" };
  }
}

function opcoes(extra: Partial<Opcoes> = {}): Opcoes {
  return {
    pageSize: 500,
    maxPaginas: 10,
    maxDetalhes: 60,
    maxNfs: 40,
    concorrencia: 2,
    inicio: 0,
    watchdogMs: 110_000,
    ...extra,
  };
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

// =====================================================================
// CT-9b — NFs "ENTRADA POR CONTRATO"
// =====================================================================
// NF 22273 (NF 3881617, Alegria, contrato 032, parcela não informada), enxuta
const nf = (chave: number, extra: Record<string, unknown> = {}) => ({
  Chave: chave,
  CodigoEmpresaFilial: "1.01",
  Numero: "3881617",
  Especie: "NFS-e",
  CodigoTipoLanc: "E0000238",
  ValorDocumento: 662.0,
  ItemMovEstqChildList: [
    { Sequencia: 1, NumeroContrato: "000000032", SequenciaParcPagContrato: null, SequenciaItemContrato: 1, ValorProduto: 662.0 },
  ],
  MovEstqClasseRecDespChildList: [
    { CodigoClasseRecDesp: "17.04", RateioMovEstqChildList: [{ CodigoCentroCtrl: "00010.00002.00001", Valor: 662.0, Percentual: 100.0 }] },
  ],
  ParcPagMovEstqChildList: [{ Sequencia: 1, NumeroDuplicata: "3881617/1-1", DataVencimento: "2026-11-30T00:00:00-03:00", ValorParcela: 662.0 }],
  ...extra,
});
const fila = (...chaves: number[]): ItemFilaNf[] => chaves.map((c) => ({ chave_movestq: c, motivo: "nova" }));
const chaveDe = (endpoint: string) => Number(endpoint.match(/chave=(\d+)/)?.[1]);
const listaDoAlvo = (chave: number) => [{ CodigoEmpresaFilial: "1.01", Chave: chave, Numero: "123" }];

Deno.test("NFs: endpoints com a mesma grafia do sync-parcelas-pagar-cron (whitelist sensível a maiúsculas)", () => {
  assertEquals(endpointMovEstqLoad(22273), "MovEstq/Load?codigoEmpresaFilial=1.01&chave=22273&loadChild=All");
  assertEquals(ENDPOINT_MOVESTQ_LISTA, "movEstq/GetListForComponents");
  const e = envelopeMovEstqLista(22273);
  assertEquals(e.Filter, "( CodigoEmpresaFilial == '1.01' && Chave == 22273 )");
  assertEquals([e.FormName, e.ClassInput, e.Input, e.Shortcut], ["movEstq", "MovEstq", "gridTableMovEstq", "movestq"]);
});

Deno.test("NFs: classificarMovEstq — NF, corpo nulo, timeout do Alvo, outra NF, outra filial, lixo", () => {
  assertEquals(classificarMovEstq(nf(22273), 22273).classe, "nf");
  assertEquals(classificarMovEstq(nf(22273, { Chave: "22273" }), 22273).classe, "nf"); // Chave como texto
  assertEquals(classificarMovEstq(null, 22273).classe, "nulo");
  assertEquals(classificarMovEstq(undefined, 22273).classe, "nulo");
  const t = classificarMovEstq(TIMEOUT, 22273);
  assertEquals(t.classe, "erro");
  assert(t.motivo!.includes("Default_CommandTimeout"));
  const outra = classificarMovEstq(nf(22274), 22273);
  assertEquals(outra.classe, "erro");
  assert(outra.motivo!.includes("outra NF"));
  assertEquals(classificarMovEstq(nf(22273, { CodigoEmpresaFilial: "1.02" }), 22273).classe, "erro");
  assertEquals(classificarMovEstq([nf(22273)], 22273).classe, "erro");
  assertEquals(classificarMovEstq("", 22273).classe, "erro");
  assertEquals(classificarMovEstq({ Chave: "" }, 22273).classe, "erro");
});

Deno.test("NFs: lê a fila, grava cada NF e conta novas / sem mudança / itens de contrato", async () => {
  const b = new FakeBanco();
  b.nfFila = fila(22273, 20764);
  const { d, chamadas } = deps(b, (e) => ok(nf(chaveDe(e))));
  const res = novoResultado();
  await passoNfs(d, opcoes({ concorrencia: 1 }), res);
  assertEquals(b.nfPedidosFila, [40]);
  assertEquals(chamadas.map((c) => c.endpoint), [endpointMovEstqLoad(22273), endpointMovEstqLoad(20764)]);
  assertEquals([res.nfs_passo, res.nfs_na_fila, res.nfs_tentadas, res.nfs_novas, res.nfs_itens_contrato], ["rodou", 2, 2, 2, 2]);
  assertEquals(res.nfs, [
    { chave: 22273, motivo: "nova", desfecho: "nova", itens: 1 },
    { chave: 20764, motivo: "nova", desfecho: "nova", itens: 1 },
  ]);
  // releitura igual → sem mudança; NF corrigida no Alvo (parcela informada) → alterada
  b.nfFila = [{ chave_movestq: 22273, motivo: "releitura" }, { chave_movestq: 20764, motivo: "releitura" }];
  const { d: d2 } = deps(b, (e) =>
    chaveDe(e) === 20764
      ? ok(nf(20764, { ItemMovEstqChildList: [{ Sequencia: 1, NumeroContrato: "000000017", SequenciaParcPagContrato: 2 }] }))
      : ok(nf(22273))
  );
  const res2 = novoResultado();
  await passoNfs(d2, opcoes({ concorrencia: 1 }), res2);
  assertEquals([res2.nfs_sem_mudanca, res2.nfs_alteradas, res2.nfs_falhas, res2.erros], [1, 1, 0, 0]);
});

Deno.test("NFs: corpo nulo + lista do Alvo vazia → excluída (grava null); NF na lista → falha, nada marcado", async () => {
  const b = new FakeBanco();
  b.nfFila = fila(22637, 22638);
  const { d, chamadas } = deps(b, (e, p) => {
    if (e === ENDPOINT_MOVESTQ_LISTA) {
      const chave = Number(String(p.Filter).match(/Chave == (\d+)/)![1]);
      return ok(chave === 22637 ? [] : listaDoAlvo(chave));
    }
    return ok(null);
  });
  const res = novoResultado();
  await passoNfs(d, opcoes({ concorrencia: 1 }), res);
  assertEquals(chamadas.filter((c) => c.endpoint === ENDPOINT_MOVESTQ_LISTA).length, 2);
  assertEquals(b.nfChamadasGravar, [{ chave: 22637, payload: null }]);
  assertEquals([res.nfs_excluidas, res.nfs_falhas], [1, 1]);
  assertEquals(b.nfFalhas.map((f) => f.chave), [22638]);
  assert(b.nfFalhas[0].erro.includes("está na lista do Alvo"));
});

Deno.test("NFs: corpo nulo e a confirmação pela lista falha (gateway ou resposta estranha) → falha, nada marcado", async () => {
  for (const conf of [
    { ok: false, status: 0, data: null, erro: "fetch ao gateway falhou" } as RespostaProxy,
    ok(TIMEOUT), // objeto de erro, não lista
  ]) {
    const b = new FakeBanco();
    b.nfFila = fila(22637);
    const { d } = deps(b, (e) => (e === ENDPOINT_MOVESTQ_LISTA ? conf : ok(null)));
    const res = novoResultado();
    await passoNfs(d, opcoes(), res);
    assertEquals(b.nfChamadasGravar.length, 0, JSON.stringify(conf));
    assertEquals(res.nfs_falhas, 1);
    assert(b.nfFalhas[0].erro.includes("confirmação pela lista falhou"));
  }
});

Deno.test("NFs: timeout do Alvo, NF trocada e erro do gateway → falha registrada SEM gravar", async () => {
  const b = new FakeBanco();
  b.nfFila = fila(1, 2, 4);
  const { d } = deps(b, (e) => {
    const c = chaveDe(e);
    if (c === 1) return ok(TIMEOUT);
    if (c === 2) return ok(nf(3));
    return { ok: false, status: 403, data: null, erro: "403 — endpoint fora da whitelist do gateway (MovEstq/Load)" };
  });
  const res = novoResultado();
  await passoNfs(d, opcoes({ concorrencia: 1 }), res);
  assertEquals(b.nfChamadasGravar.length, 0);
  assertEquals(b.nfFalhas.map((f) => f.chave), [1, 2, 4]);
  const erros = b.nfFalhas.map((f) => f.erro).join(" | ");
  assert(erros.includes("Default_CommandTimeout"));
  assert(erros.includes("outra NF"));
  assert(erros.includes("whitelist"));
});

Deno.test("NFs: erro do banco ao gravar vira falha registrada; a rodada segue", async () => {
  const b = new FakeBanco();
  b.nfFila = fila(10, 11);
  b.nfErroAoGravar = "contratos_nf_gravar: a NF recebida (1.01 9) não é a pedida (1.01 10)";
  const { d } = deps(b, (e) => ok(nf(chaveDe(e))));
  const res = novoResultado();
  await passoNfs(d, opcoes({ concorrencia: 1 }), res);
  assertEquals(res.nfs_falhas, 2);
  assertEquals(b.nfFalhas.map((f) => f.chave), [10, 11]);
});

Deno.test(`NFs: disjuntor — ${DISJUNTOR_NFS} falhas seguidas param o passo; sucesso no meio zera a conta`, async () => {
  const b = new FakeBanco();
  b.nfFila = fila(1, 2, 3, 4, 5, 6, 7, 8);
  const ruins = new Set([1, 2, 4, 5, 6, 7, 8]); // 3 é boa: zera a conta; 4-5-6 disparam
  const { d, chamadas } = deps(b, (e) => (ruins.has(chaveDe(e)) ? ok(TIMEOUT) : ok(nf(chaveDe(e)))));
  const res = novoResultado();
  await passoNfs(d, opcoes({ concorrencia: 1 }), res);
  assert(res.nfs_disjuntor);
  assertEquals(chamadas.map((c) => chaveDe(c.endpoint)), [1, 2, 3, 4, 5, 6]);
  assertEquals([res.nfs_novas, res.nfs_falhas], [1, 5]);
  assert(resumo("rotina", res, "v2").includes(`NFs PARADAS após ${DISJUNTOR_NFS} falhas seguidas`));
});

Deno.test("NFs: watchdog para antes de estourar; não começa se o tempo já acabou", async () => {
  const b = new FakeBanco();
  b.nfFila = fila(...Array.from({ length: 10 }, (_, i) => i + 1));
  let t = 0;
  const { d } = deps(b, (e) => {
    t += 30_000; // cada Load "leva" 30 s
    return ok(nf(chaveDe(e)));
  }, () => t);
  const res = novoResultado();
  await passoNfs(d, opcoes({ concorrencia: 1 }), res);
  assert(res.parado_por_watchdog);
  assert(res.nfs_tentadas < 10);

  const b2 = new FakeBanco();
  b2.nfFila = fila(1);
  const { d: d2, chamadas } = deps(b2, () => ok(nf(1)), () => 200_000);
  const res2 = novoResultado();
  await passoNfs(d2, opcoes(), res2);
  assertEquals([chamadas.length, b2.nfPedidosFila.length, res2.nfs_passo], [0, 0, "nao_rodou"]);
  assert(res2.parado_por_watchdog);
});

Deno.test("NFs: max_nfs 0 não consulta a fila; erro na fila é anotado e nada é lido", async () => {
  const b = new FakeBanco();
  b.nfFila = fila(1);
  const { d, chamadas } = deps(b, () => ok(nf(1)));
  const res = novoResultado();
  await passoNfs(d, opcoes({ maxNfs: 0 }), res);
  assertEquals([chamadas.length, b.nfPedidosFila.length, res.nfs_passo], [0, 0, "nao_rodou"]);

  const b2 = new FakeBanco();
  b2.nfFilaErro = "contratos_nf_fila: permission denied";
  const { d: d2, chamadas: ch2 } = deps(b2, () => ok(nf(1)));
  const res2 = novoResultado();
  await passoNfs(d2, opcoes(), res2);
  assertEquals([ch2.length, res2.erros, res2.nfs_passo], [0, 1, "nao_rodou"]);
});

Deno.test("NFs: 2 em paralelo no máximo, e cada NF lida uma vez só", async () => {
  const b = new FakeBanco();
  b.nfFila = fila(...Array.from({ length: 9 }, (_, i) => i + 1));
  let emCurso = 0;
  let pico = 0;
  const lidas: number[] = [];
  const d: Deps = {
    banco: b,
    agora: () => 0,
    proxy: async (endpoint) => {
      emCurso++;
      pico = Math.max(pico, emCurso);
      await new Promise((r) => setTimeout(r, 2));
      emCurso--;
      lidas.push(chaveDe(endpoint));
      return ok(nf(chaveDe(endpoint)));
    },
  };
  const res = novoResultado();
  await passoNfs(d, opcoes({ concorrencia: 2 }), res);
  assertEquals(pico, 2);
  assertEquals(lidas.sort((a, x) => a - x), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assertEquals(res.nfs_novas, 9);
});

Deno.test("resumo: linha das NFs (rodou, pausado) e modo nfs sem linha de detalhe", () => {
  const r = novoResultado();
  r.nfs_passo = "rodou";
  r.nfs_na_fila = 40;
  r.nfs_tentadas = 40;
  r.nfs_novas = 39;
  r.nfs_excluidas = 1;
  r.nfs_itens_contrato = 41;
  const s = resumo("nfs", r, "v2", ["NFs no espelho 39"]);
  assertEquals(
    s,
    "[nfs] · NFs 40 de 40 lidas (novas 39, alteradas 0, sem mudança 0, excluídas 1, falhas 0; itens de contrato 41) · NFs no espelho 39 · edge v2",
  );
  const p = novoResultado();
  p.nfs_passo = "pausado";
  assert(resumo("rotina", p, "v2").includes("NFs PAUSADAS"));
  assert(!resumo("lista", novoResultado(), "v2").includes("NFs"));
});
