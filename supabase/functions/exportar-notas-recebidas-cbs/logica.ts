// =====================================================================
// exportar-notas-recebidas-cbs — lógica (sem rede, sem Supabase). PLANO-NFE.md, NFE-22.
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

export type Tipo = "nfe" | "nfse";
export interface Pedido {
  tipo: Tipo;
  desde: string; // AAAA-MM-DD (data de emissão)
  apos: string | null; // a página começa depois desta chave de acesso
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

// { "tipo": "nfe" | "nfse", "desde": "AAAA-MM-DD", "apos": "<chave>" | null, "limite": 100 } (máx. 300)
export function lerPedido(body: unknown, hojeISO: string): Pedido | { erro: string } {
  if (!body || typeof body !== "object") return { erro: "corpo JSON obrigatório" };
  const b = body as Record<string, unknown>;
  if (b.tipo !== "nfe" && b.tipo !== "nfse") return { erro: "tipo deve ser 'nfe' ou 'nfse'" };
  const desde = b.desde ?? "2026-01-01";
  if (!dataValida(desde, hojeISO)) return { erro: "desde deve ser 'AAAA-MM-DD', de 2024-01-01 até hoje" };
  let apos: string | null = null;
  if (b.apos !== undefined && b.apos !== null) {
    // Chave de acesso: NF-e 44 dígitos; NFS-e nacional 50 caracteres (dígitos).
    if (typeof b.apos !== "string" || !/^\d{44}$|^\d{50}$/.test(b.apos)) {
      return { erro: "apos deve ser a chave de acesso que veio em 'ultimo'" };
    }
    apos = b.apos;
  }
  return { tipo: b.tipo, desde: desde as string, apos, limite: inteiro(b.limite, 100, 1, 300) };
}

// Só pessoa jurídica (14 dígitos) sai do Hub: CPF nunca vai para o Cockpit (LGPD).
export function cnpj(doc: unknown): string | null {
  const d = typeof doc === "string" ? doc.replace(/\D/g, "") : "";
  return d.length === 14 ? d : null;
}

const num = (v: string | undefined): number | null => {
  if (v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const tag = (xml: string, nome: string): string | undefined =>
  new RegExp(`<${nome}>([^<]*)</${nome}>`).exec(xml)?.[1]?.trim();

export interface Valores {
  base: number | null;
  cbs: number | null;
  ibs: number | null;
}

export interface ValoresNfe extends Valores {
  cbs_simples: number | null;
  ibs_simples: number | null;
}

// NF-e: totais da nota em <total><IBSCBSTot> (vBCIBSCBS, gIBS/vIBS, gCBS/vCBS). Sem o grupo: tudo null.
// NFE-23-A (NT 2026.005, entra em produção em 14/12/2026): o fornecedor do Simples Nacional sem regime regular do
// IBS/CBS manda o IBS/CBS em <IBSCBSTot><gTribSN> (vIBSSN, vCBSSN), e não em gIBS/gCBS. Esses valores vão à
// parte (cbs_simples, ibs_simples), sem mexer em cbs/ibs: CRT 1 traz só o gTribSN; CRT 2 acima do sublimite traz
// o IBS em gIBS, a CBS zerada em gCBS e a CBS do Simples em gTribSN. Com tpRegimeIBSCBS no emitente (opção pelo
// regime regular, ou opção pelo Simples pendente), a nota conta como regime regular para todos os fins
// (NT 2026.005, §2.1): o gTribSN que vier junto é só informativo e fica de fora.
export function valoresNfe(xml: string | null): ValoresNfe {
  const bloco = xml ? /<IBSCBSTot>([\s\S]*?)<\/IBSCBSTot>/.exec(xml)?.[1] : undefined;
  if (!xml || !bloco) return { base: null, cbs: null, ibs: null, cbs_simples: null, ibs_simples: null };
  const gIBS = /<gIBS>([\s\S]*?)<\/gIBS>/.exec(bloco)?.[1] ?? "";
  const gCBS = /<gCBS>([\s\S]*?)<\/gCBS>/.exec(bloco)?.[1] ?? "";
  const emit = /<emit>([\s\S]*?)<\/emit>/.exec(xml)?.[1] ?? "";
  const regimeRegular = tag(emit, "tpRegimeIBSCBS") !== undefined;
  const sn = regimeRegular ? "" : (/<gTribSN>([\s\S]*?)<\/gTribSN>/.exec(bloco)?.[1] ?? "");
  return {
    base: num(tag(bloco, "vBCIBSCBS")),
    cbs: num(tag(gCBS, "vCBS")),
    ibs: num(tag(gIBS, "vIBS")),
    cbs_simples: num(tag(sn, "vCBSSN")),
    ibs_simples: num(tag(sn, "vIBSSN")),
  };
}

// NF-e: ICMS da nota em <total><ICMSTot> (NFE-22-A). valor_mercadoria = vProd + vFrete + vSeg + vOutro − vDesc,
// a base do ICMS quando o IBS/CBS fica fora dela; comparando com vBC (e vIPI) o Cockpit vê se o IBS/CBS entrou.
export interface IcmsNfe {
  base_icms: number | null;
  valor_icms: number | null;
  valor_mercadoria: number | null;
  valor_ipi: number | null;
}
export function icmsNfe(xml: string | null): IcmsNfe {
  const bloco = xml ? /<ICMSTot>([\s\S]*?)<\/ICMSTot>/.exec(xml)?.[1] : undefined;
  if (!bloco) return { base_icms: null, valor_icms: null, valor_mercadoria: null, valor_ipi: null };
  const v = (nome: string) => num(tag(bloco, nome)) ?? 0;
  const mercadoria = v("vProd") + v("vFrete") + v("vSeg") + v("vOutro") - v("vDesc");
  return {
    base_icms: num(tag(bloco, "vBC")),
    valor_icms: num(tag(bloco, "vICMS")),
    valor_mercadoria: Math.round(mercadoria * 100) / 100,
    valor_ipi: num(tag(bloco, "vIPI")),
  };
}

// NFS-e nacional: o grupo <IBSCBS> da nota (o que tem <totCIBS>): base em <valores><vBC>,
// IBS em gIBS/vIBSTot e CBS em gCBS/vCBS. Competência e série vêm da DPS.
export function valoresNfse(xml: string | null): Valores & { competencia: string | null; serie: string | null } {
  if (!xml) return { base: null, cbs: null, ibs: null, competencia: null, serie: null };
  const competencia = tag(xml, "dCompet")?.slice(0, 10) ?? null;
  const serie = tag(xml, "serie") ?? null;
  const grupo = /<IBSCBS>((?:(?!<\/IBSCBS>)[\s\S])*?<totCIBS>[\s\S]*?)<\/IBSCBS>/.exec(xml)?.[1];
  if (!grupo) return { base: null, cbs: null, ibs: null, competencia, serie };
  const tot = /<totCIBS>([\s\S]*?)<\/totCIBS>/.exec(grupo)?.[1] ?? "";
  const gCBS = /<gCBS>([\s\S]*?)<\/gCBS>/.exec(tot)?.[1] ?? "";
  const valores = /<valores>([\s\S]*?)<\/valores>/.exec(grupo)?.[1] ?? "";
  return {
    base: num(tag(valores, "vBC")),
    cbs: num(tag(gCBS, "vCBS")),
    ibs: num(tag(tot, "vIBSTot")),
    competencia,
    serie,
  };
}

// ---------------------------------------------------------------------
// NFE-23-B (07/12/2026): a classificação do IBS/CBS por item (NF-e) e da nota (NFS-e), para o Cockpit mostrar o
// cClassTrib e a descrição. Só os campos do IBS/CBS; sem nome nem código de produto.
// ---------------------------------------------------------------------

/** Tira os campos nulos (campo ausente no XML = fora do item), como a janela de vendas (VND-10-D). */
function semNulos<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined)) as Partial<T>;
}

export interface ItemNfe {
  n_item: number;
  ncm: string | null;
  cfop: string | null;
  valor: number | null; // prod/vProd
  cst: string | null; // imposto/IBSCBS/CST
  cclasstrib: string | null; // imposto/IBSCBS/cClassTrib
  base_cbs: number | null; // gIBSCBS/vBC
  p_cbs: number | null; // gCBS/pCBS
  p_red_cbs: number | null; // gCBS/gRed/pRedAliq
  valor_cbs: number | null; // gCBS/vCBS
  p_ibs_uf: number | null; // gIBSUF/pIBSUF
  p_ibs_mun: number | null; // gIBSMun/pIBSMun
  valor_ibs: number | null; // gIBSCBS/vIBS (UF + município)
}

const grupo = (xml: string, nome: string): string => new RegExp(`<${nome}>([\\s\\S]*?)</${nome}>`).exec(xml)?.[1] ?? "";

// NF-e: um item por <det nItem="n">. O CST do IBS/CBS é o do grupo <IBSCBS> do item (os outros <CST> do item são de
// ICMS, IPI, PIS e Cofins). Item sem <IBSCBS> (fornecedor que ainda não manda): só NCM, CFOP e valor.
// Tributação monofásica (gIBSCBSMono) e outros grupos especiais: só CST e cClassTrib (nenhum caso nas notas de 2026).
export function itensNfe(xml: string | null): Partial<ItemNfe>[] {
  if (!xml) return [];
  const itens: Partial<ItemNfe>[] = [];
  for (const m of xml.matchAll(/<det\s+nItem=["'](\d+)["'][^>]*>([\s\S]*?)<\/det>/g)) {
    const det = m[2];
    const prod = grupo(det, "prod");
    const ibscbs = grupo(det, "IBSCBS");
    const g = grupo(ibscbs, "gIBSCBS");
    const gCBS = grupo(g, "gCBS");
    itens.push(semNulos({
      n_item: Number(m[1]),
      ncm: tag(prod, "NCM") || null,
      cfop: tag(prod, "CFOP") || null,
      valor: num(tag(prod, "vProd")),
      cst: tag(ibscbs, "CST") || null,
      cclasstrib: tag(ibscbs, "cClassTrib") || null,
      base_cbs: num(tag(g, "vBC")),
      p_cbs: num(tag(gCBS, "pCBS")),
      p_red_cbs: num(tag(grupo(gCBS, "gRed"), "pRedAliq")),
      valor_cbs: num(tag(gCBS, "vCBS")),
      p_ibs_uf: num(tag(grupo(g, "gIBSUF"), "pIBSUF")),
      p_ibs_mun: num(tag(grupo(g, "gIBSMun"), "pIBSMun")),
      valor_ibs: num(tag(g, "vIBS")),
    }));
  }
  return itens;
}

// NFS-e nacional: uma classificação por nota, no grupo <IBSCBS> da DPS (<valores><trib><gIBSCBS><CST>, <cClassTrib>).
export function classificacaoNfse(xml: string | null): { cst: string | null; cclasstrib: string | null } {
  const g = xml ? grupo(xml, "gIBSCBS") : "";
  return { cst: tag(g, "CST") || null, cclasstrib: tag(g, "cClassTrib") || null };
}

// ---------------------------------------------------------------------
// NFE-24 (09/12/2026): o regime do fornecedor, como ele declarou na nota, para o Cockpit separar o regime normal
// (deveria destacar a CBS) do Simples e do MEI. Códigos crus, sem traduzir: quem interpreta é o Cockpit. O regime
// vai por nota, porque muda com o tempo (3 dos 505 fornecedores de 2026 mudaram de regime no ano).
// ---------------------------------------------------------------------

export interface RegimeNfe {
  crt: string | null; // emit/CRT: 1 Simples, 2 Simples acima do sublimite, 3 regime normal, 4 MEI
  tp_regime_ibscbs: string | null; // emit/tpRegimeIBSCBS (NT 2026.005): presente = vale o regime regular do IBS/CBS
}
export interface RegimeNfse {
  op_simp_nac: string | null; // prest/regTrib/opSimpNac: 1 não optante, 2 MEI, 3 ME/EPP do Simples
  reg_ap_trib_sn: string | null; // prest/regTrib/regApTribSN: só no Simples (como apura tributos federais e ISS)
  reg_esp_trib: string | null; // prest/regTrib/regEspTrib: regime especial (0 nenhum)
}

// NF-e: só dentro do <emit> (o destinatário e o transportador não têm CRT, mas assim nada de fora entra).
export function regimeNfe(xml: string | null): RegimeNfe {
  const emit = xml ? grupo(xml, "emit") : "";
  return { crt: tag(emit, "CRT") || null, tp_regime_ibscbs: tag(emit, "tpRegimeIBSCBS") || null };
}

// NFS-e nacional: só dentro do <prest> da DPS (nunca do <toma> nem do <interm>).
export function regimeNfse(xml: string | null): RegimeNfse {
  const regTrib = grupo(xml ? grupo(xml, "prest") : "", "regTrib");
  return {
    op_simp_nac: tag(regTrib, "opSimpNac") || null,
    reg_ap_trib_sn: tag(regTrib, "regApTribSN") || null,
    reg_esp_trib: tag(regTrib, "regEspTrib") || null,
  };
}

/** Uma NF-e como viaja para o Cockpit: só o cabeçalho e os valores de CBS/IBS (sem XML). */
export function montarNfe(n: Record<string, any>) {
  const v = valoresNfe(n.raw_xml ?? null);
  const icms = icmsNfe(n.raw_xml ?? null);
  return {
    chave: n.chave_acesso as string,
    modelo: "NF-e",
    serie: n.serie ?? null,
    numero: n.numero ?? null,
    emissao: n.data_emissao ?? null,
    competencia: null,
    emitente_cnpj: cnpj(n.emitente_cnpj),
    emitente_nome: cnpj(n.emitente_cnpj) ? (n.emitente_nome ?? null) : null,
    emitente_uf: n.emitente_uf ?? null,
    valor_total: n.valor_total ?? null,
    base_cbs: v.base,
    valor_cbs: v.cbs,
    valor_ibs: v.ibs,
    // NFE-23-A: IBS/CBS do Simples Nacional (gTribSN), à parte; null = a nota não traz.
    valor_cbs_simples: v.cbs_simples,
    valor_ibs_simples: v.ibs_simples,
    ...icms,
    // NF-e: o Hub não acompanha o cancelamento no fisco (PLANO-NFE, regra 2): null = não se sabe.
    cancelada: null,
    chegou_em: n.imported_at ?? null,
    // NFE-23-B: itens com a classificação do IBS/CBS; [] = sem XML. Sem o campo = janela anterior.
    itens: itensNfe(n.raw_xml ?? null),
    // NFE-24: regime do emitente, como ele declarou (null = a nota não traz). Sem os campos = janela anterior.
    ...regimeNfe(n.raw_xml ?? null),
  };
}

/** Uma NFS-e como viaja para o Cockpit (a situação no fisco vem do ambiente nacional). */
export function montarNfse(n: Record<string, any>, xml: string | null) {
  const v = valoresNfse(xml);
  const ct = classificacaoNfse(xml);
  const doc = cnpj(n.prestador_doc);
  return {
    chave: n.chave_acesso as string,
    modelo: "NFS-e",
    serie: v.serie,
    numero: n.numero ?? null,
    emissao: n.data_emissao ?? null,
    competencia: v.competencia,
    emitente_cnpj: doc,
    emitente_nome: doc ? (n.prestador_nome ?? null) : null,
    emitente_uf: null,
    municipio: n.municipio_emissor ?? null,
    valor_total: n.valor_servico ?? null,
    base_cbs: v.base,
    valor_cbs: v.cbs,
    valor_ibs: v.ibs,
    // NFE-23-B: classificação do IBS/CBS da nota (null = o XML não traz).
    cst: ct.cst,
    cclasstrib: ct.cclasstrib,
    cancelada: n.situacao_fisco === "cancelada" || n.situacao_fisco === "substituida",
    situacao_fisco: n.situacao_fisco ?? null,
    lancada_alvo: n.situacao_alvo ?? null,
    entrada_alvo: n.alvo_data_entrada ?? null,
    // NFE-24: regime do prestador, como ele declarou na DPS (null = o XML não traz). Sem os campos = janela anterior.
    ...regimeNfse(xml),
  };
}
