// =====================================================================
// sync-contratos-cron — lógica (sem rede, sem Supabase: tudo injetado)
// PLANO-CONTRATOS.md §4.1 / §4.1.1 (CT-3) e §4.5 (CT-9b: NFs "ENTRADA POR
// CONTRATO"). Testes: logica.test.ts
// Molde: sync-nf-saida-cron/logica.ts (VND-4), enxugado.
// =====================================================================

export const FILIAL = "1.01";

// ── Dependências ──────────────────────────────────────────────────────
export interface RespostaProxy {
  ok: boolean;
  status: number;
  data: any;
  erro?: string;
}
export type Passthrough = (endpoint: string, method: "GET" | "POST", payload?: unknown) => Promise<RespostaProxy>;

export interface ResumoLista {
  linhas: number;
  novos: number;
  mudaram: number;
  iguais: number;
  voltaram: number;
  fora_da_lista: number;
}
export interface ItemFila {
  id: string;
  numero_alvo: string;
}
export interface ItemFilaNf {
  chave_movestq: number;
  motivo: string; // nova · nova_tentativa · releitura (RPC contratos_nf_fila)
}
export interface Banco {
  // RPC contratos_registrar_lista: exige a lista COMPLETA (anti-wipe no banco).
  registrarLista(linhas: unknown[]): Promise<ResumoLista>;
  filaDetalhe(limite: number): Promise<ItemFila[]>;
  idDoContrato(filial: string, numeroAlvo: string): Promise<string | null>;
  gravarDetalhe(id: string, payload: unknown): Promise<{ resultado: string; versao: number }>;
  registrarFalha(id: string, erro: string): Promise<{ tentativas: number; detalhe_status: string }>;
  // CT-9b — RPCs contratos_nf_* (CT-9a), só service_role
  filaNfs(limite: number): Promise<ItemFilaNf[]>;
  // payload null = NF excluída no Alvo (o banco marca 'nao_encontrada', não apaga)
  gravarNf(chave: number, payload: unknown | null): Promise<{ resultado: string; itens_contrato?: number }>;
  registrarFalhaNf(chave: number, erro: string): Promise<{ tentativas: number; situacao: string }>;
}
export interface Deps {
  proxy: Passthrough;
  banco: Banco;
  agora: () => number; // ms; injetável para testar o watchdog
}

// ── Opções e resultado ────────────────────────────────────────────────
export interface Opcoes {
  pageSize: number; // a lista inteira cabe numa página (36 contratos em 04/12/2026)
  maxPaginas: number; // se acabar antes da página curta, a lista é INCOMPLETA e NÃO vai ao banco
  maxDetalhes: number;
  maxNfs: number; // CT-9b: NFs lidas por execução (0 = não lê)
  concorrencia: number;
  inicio: number; // ms do início da execução
  watchdogMs: number;
}

export interface Resultado {
  paginas: number;
  linhas_lidas: number;
  lista_gravada: boolean;
  lista_incompleta: boolean;
  novos: number;
  mudaram: number;
  iguais: number;
  voltaram: number;
  fora_da_lista: number;
  detalhes_tentados: number;
  nova_versao: number;
  sem_mudanca: number;
  excluidos: number; // Load em branco confirmado pelo banco (fora da lista + em branco)
  falhas: number;
  erros: number;
  parado_por_watchdog: boolean;
  // CT-9b — NFs "ENTRADA POR CONTRATO"
  nfs_passo: "rodou" | "pausado" | "nao_rodou" | null; // null = o modo não lê NFs
  nfs_na_fila: number; // o que a fila entregou nesta execução
  nfs_tentadas: number;
  nfs_novas: number;
  nfs_alteradas: number;
  nfs_sem_mudanca: number;
  nfs_excluidas: number;
  nfs_falhas: number;
  nfs_itens_contrato: number; // itens ligados a contrato nas NFs gravadas
  nfs_disjuntor: boolean; // parou após falhas seguidas (Alvo engasgado)
  nfs: Array<Record<string, unknown>>; // o que aconteceu com cada NF (até 60)
  contratos: Array<Record<string, unknown>>; // modo "contratos": o que aconteceu com cada um
  detalhes: Array<Record<string, unknown>>; // amostra de erros para sync_runs.detalhes
}

export function novoResultado(): Resultado {
  return {
    paginas: 0,
    linhas_lidas: 0,
    lista_gravada: false,
    lista_incompleta: false,
    novos: 0,
    mudaram: 0,
    iguais: 0,
    voltaram: 0,
    fora_da_lista: 0,
    detalhes_tentados: 0,
    nova_versao: 0,
    sem_mudanca: 0,
    excluidos: 0,
    falhas: 0,
    erros: 0,
    parado_por_watchdog: false,
    nfs_passo: null,
    nfs_na_fila: 0,
    nfs_tentadas: 0,
    nfs_novas: 0,
    nfs_alteradas: 0,
    nfs_sem_mudanca: 0,
    nfs_excluidas: 0,
    nfs_falhas: 0,
    nfs_itens_contrato: 0,
    nfs_disjuntor: false,
    nfs: [],
    contratos: [],
    detalhes: [],
  };
}

function anotarErro(res: Resultado, etapa: string, erro: string, extra: Record<string, unknown> = {}) {
  res.erros++;
  if (res.detalhes.length < 50) res.detalhes.push({ etapa, erro: erro.slice(0, 500), ...extra });
}

const estourou = (deps: Deps, op: Opcoes) => deps.agora() - op.inicio > op.watchdogMs;

// ── Endpoints do Alvo (grafia provada em 04/12/2026; whitelist erp-proxy 3c529ce) ──
export function envelopeLista(pageIndex: number, pageSize: number) {
  return {
    FormName: "contrato",
    ClassInput: "Contrato",
    ControllerForm: "contrato",
    TypeObject: "tabForm",
    Filter: `( CodigoEmpresaFilial == '${FILIAL}' )`,
    Input: "gridTableContrato",
    IsGroupBy: false,
    Order: "Numero DESC",
    PageIndex: pageIndex,
    PageSize: pageSize,
    Shortcut: "contrato",
    Type: "GridTable",
  };
}

export function endpointLoad(numeroAlvo: string): string {
  // loadParent é ignorado pelo Contrato/Load (§3.2): não pedir.
  return (
    `Contrato/Load?codigoEmpresaFilial=${FILIAL}` +
    `&numero=${encodeURIComponent(numeroAlvo)}` +
    `&loadChild=All&loadOneToOne=All`
  );
}

// Número do contrato no formato do Alvo: 9 dígitos ('17' → '000000017').
export function numeroAlvo(n: string | number): string {
  const s = String(n).trim();
  return /^\d+$/.test(s) ? s.padStart(9, "0") : s;
}

// ── Janela da rotina de Vendas (§3.8) ─────────────────────────────────
// Em 04/12/2026 o Alvo respondeu Default_CommandTimeout no minuto :20, o da
// rotina de Vendas (job 37, de hora em hora aos :20). Esta rotina não começa
// entre :18 e :24 de qualquer hora (salvo forcar_janela no corpo).
export function naJanelaDeVendas(agoraMs: number): boolean {
  const minuto = new Date(agoraMs).getUTCMinutes(); // o minuto é o mesmo em UTC e em BRT
  return minuto >= 18 && minuto <= 24;
}

// ── As três respostas do Contrato/Load (§4.1.1) ───────────────────────
export type Classe = "contrato" | "em_branco" | "erro";

export function classificarLoad(data: unknown, numeroEsperado: string): { classe: Classe; motivo?: string } {
  if (data === null || data === undefined || typeof data !== "object" || Array.isArray(data)) {
    return { classe: "erro", motivo: `resposta inesperada: ${JSON.stringify(data)?.slice(0, 200)}` };
  }
  const d = data as Record<string, unknown>;
  if (!("Numero" in d)) {
    // ex.: {"ClassName":"…BrokenRulesException","Message":"Default_CommandTimeout",…}
    const msg = d.Message ?? d.ExceptionMessage ?? d.ClassName ?? JSON.stringify(d).slice(0, 200);
    return { classe: "erro", motivo: `erro do Alvo: ${String(msg).slice(0, 300)}` };
  }
  const numero = typeof d.Numero === "string" ? d.Numero : String(d.Numero ?? "");
  if (numero === "") return { classe: "em_branco" };
  if (d.CodigoEmpresaFilial !== FILIAL || numero !== numeroEsperado) {
    return { classe: "erro", motivo: `o Alvo devolveu outro contrato: ${String(d.CodigoEmpresaFilial)} ${numero}` };
  }
  return { classe: "contrato" };
}

// ── Passo 1: LISTA COMPLETA ───────────────────────────────────────────
// Lê página por página (Numero DESC) até uma página curta. Só manda ao banco
// se a lista estiver COMPLETA e limpa: qualquer erro, resposta que não é
// array, linha de outra filial/sem número, ou limite de páginas antes da
// página curta ⇒ NADA vai ao banco (o banco marcaria os que "faltam").
export async function passoLista(deps: Deps, op: Opcoes, res: Resultado): Promise<void> {
  const porNumero = new Map<string, unknown>();
  let completa = false;
  for (let pagina = 1; pagina <= op.maxPaginas; pagina++) {
    if (estourou(deps, op)) {
      res.parado_por_watchdog = true;
      return;
    }
    const r = await deps.proxy("Contrato/GetListForComponents", "POST", envelopeLista(pagina, op.pageSize));
    if (!r.ok) {
      anotarErro(res, "lista", r.erro ?? `HTTP ${r.status}`, { pagina });
      return;
    }
    if (!Array.isArray(r.data)) {
      anotarErro(res, "lista", `resposta não é array: ${JSON.stringify(r.data)?.slice(0, 200)}`, { pagina });
      return;
    }
    const linhas = r.data as any[];
    res.paginas++;
    const ruins = linhas.filter(
      (l) => l?.CodigoEmpresaFilial !== FILIAL || typeof l?.Numero !== "string" || l.Numero.trim() === "",
    );
    if (ruins.length > 0) {
      anotarErro(res, "lista", `${ruins.length} linha(s) de outra filial ou sem número — lista recusada`, {
        pagina,
        amostra: ruins.slice(0, 3).map((l) => [l?.CodigoEmpresaFilial, l?.Numero]),
      });
      return;
    }
    for (const l of linhas) porNumero.set(l.Numero, l); // página que "andou" por inclusão no meio: sem duplicata
    if (linhas.length < op.pageSize) {
      completa = true;
      break;
    }
  }
  if (!completa) {
    res.lista_incompleta = true;
    anotarErro(res, "lista", `lista não terminou em ${op.maxPaginas} página(s) de ${op.pageSize} — não gravada`);
    return;
  }
  const todas = [...porNumero.values()];
  if (todas.length === 0) {
    anotarErro(res, "lista", "o Alvo devolveu lista vazia — não gravada (anti-wipe)");
    return;
  }
  try {
    const s = await deps.banco.registrarLista(todas);
    res.lista_gravada = true;
    res.linhas_lidas += s.linhas;
    res.novos += s.novos;
    res.mudaram += s.mudaram;
    res.iguais += s.iguais;
    res.voltaram += s.voltaram;
    res.fora_da_lista += s.fora_da_lista;
  } catch (e: any) {
    // ex.: anti-wipe do banco ("lista recusada (anti-wipe): …") — nada gravado
    anotarErro(res, "lista/gravar", e?.message ?? String(e));
  }
}

// ── Leitura e gravação de UM contrato ─────────────────────────────────
type Desfecho = "nova_versao" | "sem_mudanca" | "excluido" | "falha";

async function falhar(deps: Deps, c: ItemFila, res: Resultado, etapa: string, erro: string): Promise<Desfecho> {
  res.falhas++;
  anotarErro(res, etapa, erro, { contrato: c.numero_alvo });
  try {
    await deps.banco.registrarFalha(c.id, erro);
  } catch (e2: any) {
    anotarErro(res, "detalhe/falha", e2?.message ?? String(e2), { contrato: c.numero_alvo });
  }
  return "falha";
}

async function lerUm(deps: Deps, c: ItemFila, res: Resultado): Promise<Desfecho> {
  res.detalhes_tentados++;
  const r = await deps.proxy(endpointLoad(c.numero_alvo), "GET");
  if (!r.ok) return await falhar(deps, c, res, "detalhe", r.erro ?? `HTTP ${r.status}`);
  const cl = classificarLoad(r.data, c.numero_alvo);
  if (cl.classe === "erro") return await falhar(deps, c, res, "detalhe", cl.motivo ?? "erro");
  try {
    // contrato → grava; em branco → o banco só marca exclusão se o contrato
    // também saiu da lista (senão recusa, e aqui vira falha).
    const g = await deps.banco.gravarDetalhe(c.id, r.data);
    if (g.resultado === "nova_versao") {
      res.nova_versao++;
      return "nova_versao";
    }
    if (g.resultado === "ausente") {
      res.excluidos++;
      return "excluido";
    }
    res.sem_mudanca++;
    return "sem_mudanca";
  } catch (e: any) {
    return await falhar(deps, c, res, "detalhe/gravar", e?.message ?? String(e));
  }
}

// ── Passo 2: DETALHE dos pendentes, um a um (N em paralelo) ───────────
export async function passoDetalhe(deps: Deps, op: Opcoes, res: Resultado): Promise<void> {
  if (op.maxDetalhes <= 0) return;
  let fila: ItemFila[];
  try {
    fila = await deps.banco.filaDetalhe(op.maxDetalhes);
  } catch (e: any) {
    anotarErro(res, "detalhe/fila", e?.message ?? String(e));
    return;
  }
  let i = 0;
  const trabalhador = async () => {
    while (i < fila.length) {
      if (estourou(deps, op)) {
        res.parado_por_watchdog = true;
        return;
      }
      const c = fila[i++];
      await lerUm(deps, c, res);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, op.concorrencia) }, () => trabalhador()));
}

// ── Modo "contratos": relê contratos escolhidos que JÁ estão no espelho ──
// Contrato que ainda não está no espelho não entra por aqui: a entrada é só
// pela lista COMPLETA (registrarLista com um contrato só marcaria os outros
// como fora da lista).
export async function passoContratos(deps: Deps, op: Opcoes, numeros: string[], res: Resultado): Promise<void> {
  for (const n of numeros) {
    if (estourou(deps, op)) {
      res.parado_por_watchdog = true;
      break;
    }
    const numero = numeroAlvo(n);
    try {
      const id = await deps.banco.idDoContrato(FILIAL, numero);
      if (!id) {
        res.contratos.push({ contrato: numero, desfecho: "nao_esta_no_espelho", obs: "rode o modo lista/rotina" });
        continue;
      }
      const d = await lerUm(deps, { id, numero_alvo: numero }, res);
      res.contratos.push({ contrato: numero, desfecho: d });
    } catch (e: any) {
      const erro = e?.message ?? String(e);
      anotarErro(res, "contratos", erro, { contrato: numero });
      res.contratos.push({ contrato: numero, desfecho: "falha", erro });
    }
  }
}

// =====================================================================
// CT-9b — NFs "ENTRADA POR CONTRATO" (PLANO-CONTRATOS §4.5)
// O item da NF de entrada (MovEstq, tipo E0000238) guarda o contrato e, quando
// o operador escolhe, a parcela; o rateio da NF é o centro de custo realizado.
// A fila vem do banco (contratos_nf_fila: NFs do tipo em rastreio_nf ainda não
// lidas, falhas vencidas e releitura das recentes); cada NF é lida com o MESMO
// endpoint do sync-parcelas-pagar-cron (passo B2), já liberado no erp-proxy.
// =====================================================================

// Grafia exata das chamadas que o sync-parcelas-pagar-cron já faz (whitelist do
// erp-proxy é sensível a maiúsculas). loadOneToOne não muda o MovEstq/Load:
// em 10/12/2026 as NFs 22273 e 20764 vieram idênticas com e sem ele.
export function endpointMovEstqLoad(chave: number): string {
  return `MovEstq/Load?codigoEmpresaFilial=${FILIAL}&chave=${chave}&loadChild=All`;
}
export const ENDPOINT_MOVESTQ_LISTA = "movEstq/GetListForComponents";
export function envelopeMovEstqLista(chave: number) {
  return {
    FormName: "movEstq",
    ClassInput: "MovEstq",
    ControllerForm: "movEstq",
    ClassVinculo: "movEstq",
    BindingName: "",
    DisabledCache: false,
    TypeObject: "tabForm",
    Filter: `( CodigoEmpresaFilial == '${FILIAL}' && Chave == ${chave} )`,
    Input: "gridTableMovEstq",
    IsGroupBy: false,
    Order: "Chave DESC",
    OrderUser: "",
    PageIndex: 1,
    PageSize: 50,
    Shortcut: "movestq",
    Type: "GridTable",
  };
}

// Mesma leitura de lista do sync-parcelas-pagar-cron (extrairLista).
export function extrairLista(data: any): any[] | null {
  if (Array.isArray(data)) return data;
  for (const k of ["lista", "Registros", "Items", "Data", "data", "result", "Result"]) {
    if (Array.isArray(data?.[k])) return data[k];
  }
  return null;
}

// As três respostas do MovEstq/Load:
//   nf    → a NF pedida (filial 1.01, mesma Chave)
//   nulo  → HTTP 200 com corpo nulo: a chave não existe (excluída) — só vale
//           depois de a lista do Alvo confirmar (regra do sync-parcelas-pagar-cron v10)
//   erro  → envelope de erro do Alvo (ex.: Default_CommandTimeout), outra NF, lixo
export type ClasseNf = "nf" | "nulo" | "erro";

export function classificarMovEstq(data: unknown, chave: number): { classe: ClasseNf; motivo?: string } {
  if (data === null || data === undefined) return { classe: "nulo" };
  if (typeof data !== "object" || Array.isArray(data)) {
    return { classe: "erro", motivo: `resposta inesperada: ${JSON.stringify(data)?.slice(0, 200)}` };
  }
  const d = data as Record<string, unknown>;
  if (d.Chave === undefined || d.Chave === null || String(d.Chave).trim() === "") {
    const msg = d.Message ?? d.ExceptionMessage ?? d.ClassName ?? JSON.stringify(d).slice(0, 200);
    return { classe: "erro", motivo: `erro do Alvo: ${String(msg).slice(0, 300)}` };
  }
  if (Number(d.Chave) !== chave || d.CodigoEmpresaFilial !== FILIAL) {
    return { classe: "erro", motivo: `o Alvo devolveu outra NF: ${String(d.CodigoEmpresaFilial)} ${String(d.Chave)}` };
  }
  return { classe: "nf" };
}

// Falhas seguidas que fazem o passo parar (o Alvo engasga quando duas rotinas
// batem ao mesmo tempo — §3.8; insistir só piora). O resto fica para a próxima hora.
export const DISJUNTOR_NFS = 3;

type DesfechoNf = "nova" | "alterada" | "sem_mudanca" | "excluida" | "falha";

async function falharNf(
  deps: Deps,
  item: ItemFilaNf,
  res: Resultado,
  etapa: string,
  erro: string,
): Promise<DesfechoNf> {
  res.nfs_falhas++;
  anotarErro(res, etapa, erro, { chave_movestq: item.chave_movestq });
  try {
    await deps.banco.registrarFalhaNf(item.chave_movestq, erro);
  } catch (e2: any) {
    anotarErro(res, "nfs/falha", e2?.message ?? String(e2), { chave_movestq: item.chave_movestq });
  }
  return "falha";
}

async function lerNf(deps: Deps, item: ItemFilaNf, res: Resultado): Promise<{ desfecho: DesfechoNf; itens?: number }> {
  const chave = item.chave_movestq;
  res.nfs_tentadas++;
  const r = await deps.proxy(endpointMovEstqLoad(chave), "GET");
  if (!r.ok) return { desfecho: await falharNf(deps, item, res, "nfs", r.erro ?? `HTTP ${r.status}`) };

  const cl = classificarMovEstq(r.data, chave);
  if (cl.classe === "erro") return { desfecho: await falharNf(deps, item, res, "nfs", cl.motivo ?? "erro") };

  let payload: unknown = r.data;
  if (cl.classe === "nulo") {
    // Corpo nulo só vira "excluída" se a lista do Alvo, filtrada pela chave, vier vazia.
    const conf = await deps.proxy(ENDPOINT_MOVESTQ_LISTA, "POST", envelopeMovEstqLista(chave));
    const lista = conf.ok ? extrairLista(conf.data) : null;
    if (lista === null) {
      const motivo = conf.ok ? `resposta da lista não é lista: ${JSON.stringify(conf.data)?.slice(0, 200)}` : conf.erro;
      return {
        desfecho: await falharNf(deps, item, res, "nfs", `Load sem corpo; confirmação pela lista falhou (${motivo})`),
      };
    }
    if (lista.length > 0) {
      return {
        desfecho: await falharNf(deps, item, res, "nfs", "Load sem corpo, mas a NF está na lista do Alvo — não marcada"),
      };
    }
    payload = null;
  }

  try {
    const g = await deps.banco.gravarNf(chave, payload);
    switch (g.resultado) {
      case "nao_encontrada":
        res.nfs_excluidas++;
        return { desfecho: "excluida" };
      case "nova":
        res.nfs_novas++;
        break;
      case "alterada":
        res.nfs_alteradas++;
        break;
      default:
        res.nfs_sem_mudanca++;
    }
    const itens = Number(g.itens_contrato ?? 0);
    res.nfs_itens_contrato += itens;
    const desfecho: DesfechoNf = g.resultado === "nova" || g.resultado === "alterada" ? g.resultado : "sem_mudanca";
    return { desfecho, itens };
  } catch (e: any) {
    return { desfecho: await falharNf(deps, item, res, "nfs/gravar", e?.message ?? String(e)) };
  }
}

// ── Passo 3: NFs da fila, N em paralelo, com disjuntor e watchdog ─────
export async function passoNfs(deps: Deps, op: Opcoes, res: Resultado): Promise<void> {
  res.nfs_passo = "nao_rodou";
  if (op.maxNfs <= 0) return;
  if (estourou(deps, op)) {
    res.parado_por_watchdog = true;
    return;
  }
  let fila: ItemFilaNf[];
  try {
    fila = await deps.banco.filaNfs(op.maxNfs);
  } catch (e: any) {
    anotarErro(res, "nfs/fila", e?.message ?? String(e));
    return;
  }
  res.nfs_passo = "rodou";
  res.nfs_na_fila = fila.length;
  let i = 0;
  let seguidas = 0;
  const trabalhador = async () => {
    while (i < fila.length && !res.nfs_disjuntor) {
      if (estourou(deps, op)) {
        res.parado_por_watchdog = true;
        return;
      }
      const item = fila[i++];
      const { desfecho, itens } = await lerNf(deps, item, res);
      if (res.nfs.length < 60) {
        res.nfs.push({ chave: item.chave_movestq, motivo: item.motivo, desfecho, ...(itens !== undefined ? { itens } : {}) });
      }
      if (desfecho === "falha") {
        seguidas++;
        if (seguidas >= DISJUNTOR_NFS) res.nfs_disjuntor = true;
      } else {
        seguidas = 0;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, op.concorrencia) }, () => trabalhador()));
}

// ── Resumo de uma linha para sync_runs.observacao ─────────────────────
export function resumo(modo: string, res: Resultado, versao: string, extra: string[] = []): string {
  return [
    `[${modo}]`,
    modo === "rotina" || modo === "lista"
      ? res.lista_gravada
        ? `lista ${res.paginas} pág., ${res.linhas_lidas} contratos (novos ${res.novos}, mudaram ${res.mudaram}, iguais ${res.iguais}, voltaram ${res.voltaram}, fora da lista ${res.fora_da_lista})`
        : `lista NÃO gravada (${res.paginas} pág. lidas)`
      : null,
    res.lista_incompleta ? "LISTA INCOMPLETA" : null,
    modo !== "lista" && modo !== "nfs"
      ? `detalhe ${res.detalhes_tentados} lidos (nova versão ${res.nova_versao}, sem mudança ${res.sem_mudanca}, excluídos ${res.excluidos}, falhas ${res.falhas})`
      : null,
    res.nfs_passo === "pausado"
      ? "NFs PAUSADAS (sync_settings sync-contratos-nfs)"
      : res.nfs_passo === "rodou"
        ? `NFs ${res.nfs_tentadas} de ${res.nfs_na_fila} lidas (novas ${res.nfs_novas}, alteradas ${res.nfs_alteradas}, sem mudança ${res.nfs_sem_mudanca}, excluídas ${res.nfs_excluidas}, falhas ${res.nfs_falhas}; itens de contrato ${res.nfs_itens_contrato})`
        : res.nfs_passo === "nao_rodou"
          ? "NFs não lidas"
          : null,
    res.nfs_disjuntor ? `NFs PARADAS após ${DISJUNTOR_NFS} falhas seguidas` : null,
    res.erros ? `erros ${res.erros}` : null,
    res.parado_por_watchdog ? "PARADO PELO WATCHDOG" : null,
    ...extra,
    `edge ${versao}`,
  ]
    .filter(Boolean)
    .join(" · ");
}
