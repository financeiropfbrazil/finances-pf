// =====================================================================
// exportar-notas-cbs — lógica (sem rede, sem Supabase). PLANO-VENDAS.md §21.
// Testes: logica.test.ts
// =====================================================================

// Comparação da chave em tempo constante (não revela quantos caracteres batem).
export function chaveConfere(recebida: string | null, esperada: string): boolean {
  if (!recebida || !esperada) return false;
  const a = new TextEncoder().encode(recebida);
  const b = new TextEncoder().encode(esperada);
  let dif = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) dif |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return dif === 0;
}

export interface Chave {
  modelo: string;
  serie: string;
  numero: number;
}

export interface Pedido {
  desde: string; // AAAA-MM-DD
  apos: Chave | null; // a página começa depois desta nota
  limite: number;
}

const inteiro = (v: unknown, padrao: number, min: number, max: number) => {
  const n = typeof v === "number" ? Math.floor(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao;
};

// Data 'AAAA-MM-DD' válida, de 01/01/2024 até hoje.
export function dataValida(d: unknown, hojeISO: string): boolean {
  if (typeof d !== "string" || !/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d)) return false;
  const t = new Date(`${d}T00:00:00Z`);
  if (Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== d) return false;
  return d >= "2024-01-01" && d <= hojeISO;
}

// A chave que veio em "ultimo" na página anterior.
export function lerChave(v: unknown): Chave | null | { erro: string } {
  if (v === undefined || v === null) return null;
  const c = v as Record<string, unknown>;
  if (
    typeof v !== "object" ||
    typeof c.modelo !== "string" || !/^[A-Za-z0-9-]{2,10}$/.test(c.modelo) ||
    typeof c.serie !== "string" || !/^[0-9]{1,5}$/.test(c.serie) ||
    typeof c.numero !== "number" || !Number.isSafeInteger(c.numero) || c.numero < 1
  ) {
    return { erro: "apos deve ser { modelo, serie, numero } como em 'ultimo'" };
  }
  return { modelo: c.modelo, serie: c.serie, numero: c.numero };
}

// { "desde": "AAAA-MM-DD", "apos": {modelo, serie, numero} | null, "limite": 500 }
export function lerPedido(body: unknown, hojeISO: string): Pedido | { erro: string } {
  if (!body || typeof body !== "object") return { erro: "corpo JSON obrigatório" };
  const b = body as Record<string, unknown>;
  const desde = b.desde ?? "2026-01-01";
  if (!dataValida(desde, hojeISO)) return { erro: "desde deve ser 'AAAA-MM-DD' entre 2024-01-01 e hoje" };
  const apos = lerChave(b.apos);
  if (apos && "erro" in apos) return apos;
  return { desde: desde as string, apos, limite: inteiro(b.limite, 500, 1, 1000) };
}

// ---------------------------------------------------------------------
// VND-10-B (02/12/2026): a NFS-e emitida como está no ambiente nacional.
// O espelho é a nfse_adn_doc (papel_pf = 'prestador'). A ligação com a nota do Alvo é pelo número
// da DPS (nDPS = número da nota no Alvo; a série da DPS no nacional é outra, ex.: 10000).
// ---------------------------------------------------------------------

export interface DocNacional {
  chave_acesso: string;
  numero: string | null; // número da NFS-e no nacional (nNFSe)
  data_emissao: string | null;
  valor_servico: number | string | null;
  xml: string | null;
  lido_em: string | null;
}

export interface EventoNacional {
  chave_acesso: string;
  tipo_evento: string | null;
}

export interface XmlNacional {
  nDPS: number | null;
  temIbsCbs: boolean;
  cst: string | null;
  cClassTrib: string | null;
  vCBS: number | null;
}

const tag = (xml: string, nome: string): string | null => {
  const m = xml.match(new RegExp(`<${nome}>([^<]*)</${nome}>`));
  return m ? m[1].trim() : null;
};

// Lê do XML só o que o Cockpit precisa. O CST de IBS/CBS fica no grupo gIBSCBS (o primeiro <CST>
// do XML pode ser o de PIS/Cofins); cClassTrib e vCBS só existem quando há IBS/CBS.
export function lerXmlNacional(xml: string | null): XmlNacional {
  const x = xml ?? "";
  const ndps = tag(x, "nDPS");
  const g = x.match(/<gIBSCBS>([\s\S]*?)<\/gIBSCBS>/);
  const vcbs = tag(x, "vCBS");
  return {
    nDPS: ndps && /^\d+$/.test(ndps) ? Number(ndps) : null,
    temIbsCbs: x.includes("<IBSCBS"),
    cst: g ? tag(g[1], "CST") : null,
    cClassTrib: tag(x, "cClassTrib"),
    vCBS: vcbs !== null && vcbs !== "" && Number.isFinite(Number(vcbs)) ? Number(vcbs) : null,
  };
}

export interface Nacional {
  encontrada: boolean;
  ultima_leitura: string | null; // última leitura do ambiente nacional pelo Hub (qualquer nota)
  numero_nfse?: number | null;
  chave?: string;
  emissao?: string | null;
  valor?: number | null;
  tem_ibscbs?: boolean;
  cst?: string | null;
  cclasstrib?: string | null;
  vcbs?: number | null;
  cancelada?: boolean;
  substituida?: boolean;
  lido_em?: string | null;
}

type Achada = Omit<Nacional, "encontrada" | "ultima_leitura">;

// Índice por nDPS. Duas NFS-e com a mesma DPS (substituição): vale a que não foi cancelada; empate,
// a emitida por último.
export function indiceNacional(docs: DocNacional[], eventos: EventoNacional[]): Map<number, Achada> {
  const cancel = new Map<string, { substituida: boolean }>();
  for (const e of eventos) {
    if (e.tipo_evento !== "CANCELAMENTO" && e.tipo_evento !== "CANCELAMENTO_POR_SUBSTITUICAO") continue;
    const atual = cancel.get(e.chave_acesso);
    cancel.set(e.chave_acesso, {
      substituida: (atual?.substituida ?? false) || e.tipo_evento === "CANCELAMENTO_POR_SUBSTITUICAO",
    });
  }
  const indice = new Map<number, Achada>();
  for (const d of docs) {
    const x = lerXmlNacional(d.xml);
    if (x.nDPS === null) continue;
    const c = cancel.get(d.chave_acesso);
    const achada: Achada = {
      numero_nfse: d.numero && /^\d+$/.test(d.numero) ? Number(d.numero) : null,
      chave: d.chave_acesso,
      emissao: d.data_emissao ? d.data_emissao.slice(0, 10) : null,
      valor: d.valor_servico === null ? null : Number(d.valor_servico),
      tem_ibscbs: x.temIbsCbs,
      cst: x.cst,
      cclasstrib: x.cClassTrib,
      vcbs: x.vCBS,
      cancelada: c !== undefined,
      substituida: c?.substituida ?? false,
      lido_em: d.lido_em,
    };
    const ja = indice.get(x.nDPS);
    const melhor = !ja ||
      (ja.cancelada && !achada.cancelada) ||
      (ja.cancelada === achada.cancelada && (achada.emissao ?? "") > (ja.emissao ?? ""));
    if (melhor) indice.set(x.nDPS, achada);
  }
  return indice;
}

export function noNacional(numero: number, indice: Map<number, Achada>, ultimaLeitura: string | null): Nacional {
  const achada = indice.get(numero);
  return achada
    ? { encontrada: true, ultima_leitura: ultimaLeitura, ...achada }
    : { encontrada: false, ultima_leitura: ultimaLeitura };
}
