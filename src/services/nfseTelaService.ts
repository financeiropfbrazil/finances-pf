/**
 * NFSE-L1-B (PLANO-NFSE, 21/12/2026) — a tela "Lançar NFS-e" falando com o motor do gateway (erp-proxy v8, NFSE-L1-A).
 *
 * A tela não monta o lançamento: manda ao gateway as escolhas (nota, pedido, vencimento, boleto ou justificativa) e o
 * XML oficial. O gateway monta o MovEstq (classe e rateio do pedido; tributação e cobrança do último lançamento do
 * fornecedor), roda as travas e devolve a prévia com uma marca. "Enviar ao Alvo" manda as mesmas escolhas, a marca e
 * os arquivos (PDF da nota, boleto, XML); o gateway monta de novo e só grava se a marca for a mesma, uma vez só.
 *
 * Quem pode lançar fica numa lista no gateway (env NFSE_TELA_USUARIOS): a tela pergunta em /nfse-tela/saude.
 * Chamada ao Alvo sempre pelo gateway (CLAUDE.md: direto do navegador dá CORS).
 */
import { supabase } from "@/integrations/supabase/client";
import { buscarXmlNfse, type AnexoNfse } from "@/services/nfseRecebidasService";

const ERP_PROXY_URL = "https://erp-proxy.onrender.com";

export interface EscolhasTela {
  chave: string;
  pedido: string;
  sequencia_item?: number | null;
  vencimento: string;
  boleto: boolean;
  justificativa_sem_boleto: string | null;
}

export interface ClassePrevia {
  classe: string;
  valor: number;
  percentual: number;
  rateio: { centro: string; valor: number; percentual: number }[];
}

export interface PreviaTela {
  ok: true;
  resultado: "previa";
  marca: string;
  vale_ate: string;
  resumo: {
    entidade: string;
    fornecedor: string | null;
    numero: string;
    emissao: string;
    entrada: string;
    valor: number;
    pedido: string;
    item_pedido: number;
    produto: string;
    classes: ClassePrevia[];
    vencimento: string;
    pagamento: string;
    cobranca: string;
    condicao_pagamento: string;
    tributacao_pis_cofins: string;
    sem_boleto: boolean;
    justificativa_sem_boleto: string | null;
    modelo: { chave: number; numero: string | null };
  };
  origem: { campo: string; valor: string; fonte: string }[];
  avisos: string[];
  observacao_prevista: string | null;
  arquivos: { campo: string; nome: string; principal: boolean }[];
}

export interface LancadaTela {
  ok: true;
  resultado: "lancada";
  chave: number;
  sem_boleto: boolean;
  justificativa_sem_boleto: string | null;
  observacao: string | null;
  usuario_alvo: string | null;
  mensagens: string[];
  conferencia: {
    numero: string;
    valor_documento: number;
    classes: { classe: string; valor: number }[];
    parcelas: { duplicata: string; valor: number; vencimento: string; prorrogacao: string }[];
    anexos: { arquivo: string | null; principal: string | null }[];
  } | null;
  titulos: { chave: number; tipo: string; numero: string; valor: number }[] | null;
}

/** Qualquer resposta que não é sucesso: o gateway sempre manda `resultado` e `erro` ou `erros`. */
export interface FalhaTela {
  ok: false;
  /** recusada_pelo_gateway, recusada_pelo_alvo, ja_lancada, ja_tem_titulo, previa_mudou, incerta, aguardando_conferencia,
   *  ocupada, limite, nao_enviada, nao_autorizado, rota_desligada, sem_sessao, falha_rede, incerta_rede */
  resultado: string;
  erro?: string;
  erros?: string[];
  mensagens?: string[];
  orientacao?: string;
  travada_ate?: string;
  movestq?: { chave: number; numero: string; data_entrada: string | null }[];
  titulos?: { chave: number; tipo: string; numero: string; valor: number }[];
  http?: number;
}

export type SaudeTela = { estado: "ligada" } | { estado: "sem_permissao" | "desligada" | "sem_sessao" | "erro"; mensagem: string };

async function token(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

type Corpo = Record<string, unknown>;

async function lerResposta(resp: Response): Promise<Corpo> {
  const texto = await resp.text();
  try {
    return texto ? JSON.parse(texto) : {};
  } catch {
    return { ok: false, resultado: "nao_enviada", erro: texto.slice(0, 300) || `HTTP ${resp.status}` } as Corpo;
  }
}

/** O usuário pode lançar pela tela? (só pergunta ao gateway; não fala com o Alvo) */
export async function saudeTela(): Promise<SaudeTela> {
  const jwt = await token();
  if (!jwt) return { estado: "sem_sessao", mensagem: "Sessão expirada: entre de novo no Hub." };
  try {
    const resp = await fetch(`${ERP_PROXY_URL}/nfse-tela/saude`, { method: "POST", headers: { Authorization: `Bearer ${jwt}` } });
    if (resp.ok) return { estado: "ligada" };
    const corpo = await lerResposta(resp);
    if (resp.status === 403) return { estado: "sem_permissao", mensagem: "Você não está na lista de quem lança NFS-e pela tela (a lista fica no gateway; fale com o Pedro)." };
    if (resp.status === 503) return { estado: "desligada", mensagem: "O lançamento pela tela está desligado no gateway." };
    const msg = typeof corpo.erro === "string" ? corpo.erro : typeof corpo.error === "string" ? corpo.error : null;
    return { estado: "erro", mensagem: msg ?? `O gateway respondeu HTTP ${resp.status}.` };
  } catch (e) {
    return { estado: "erro", mensagem: `Não consegui falar com o gateway: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** Prévia: o gateway monta e confere, sem gravar nada. */
export async function previaTela(escolhas: EscolhasTela): Promise<PreviaTela | FalhaTela> {
  const jwt = await token();
  if (!jwt) return { ok: false, resultado: "sem_sessao", erro: "Sessão expirada: entre de novo no Hub." };
  const xml = await buscarXmlNfse(escolhas.chave);
  if (!xml) return { ok: false, resultado: "recusada_pelo_gateway", erros: ["O Hub não tem o XML desta nota."] };
  try {
    const resp = await fetch(`${ERP_PROXY_URL}/nfse-tela/previa`, {
      method: "POST",
      headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
      body: JSON.stringify({ escolhas, xml }),
    });
    const corpo = await lerResposta(resp);
    return resp.ok ? (corpo as unknown as PreviaTela) : ({ ...corpo, ok: false, http: resp.status } as unknown as FalhaTela);
  } catch (e) {
    return { ok: false, resultado: "falha_rede", erro: `Não consegui falar com o gateway: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** O anexo mais recente de cada tipo é o que vai (a tela mostra qual). */
export function anexoMaisRecente(anexos: AnexoNfse[]): AnexoNfse | null {
  return [...anexos].sort((a, b) => (b.enviado_em ?? "").localeCompare(a.enviado_em ?? ""))[0] ?? null;
}

async function baixar(anexo: AnexoNfse): Promise<Blob> {
  const { data, error } = await supabase.storage.from(anexo.bucket_id).download(anexo.storage_path);
  if (error || !data) throw new Error(`Não consegui baixar "${anexo.nome_original}" do Hub: ${error?.message ?? "sem arquivo"}`);
  return data;
}

/**
 * Grava no Alvo a prévia aprovada (marca). Os arquivos são baixados do Hub aqui e vão junto. Se a conexão cair depois
 * de o pedido sair, não dá para saber se gravou: volta "incerta_rede" — NÃO reenviar, conferir no Alvo.
 */
export async function lancarTela(
  escolhas: EscolhasTela,
  marca: string,
  anexos: { pdf: AnexoNfse; boleto: AnexoNfse | null },
): Promise<LancadaTela | FalhaTela> {
  const jwt = await token();
  if (!jwt) return { ok: false, resultado: "sem_sessao", erro: "Sessão expirada: entre de novo no Hub." };
  let fd: FormData;
  try {
    const xml = await buscarXmlNfse(escolhas.chave);
    if (!xml) return { ok: false, resultado: "recusada_pelo_gateway", erros: ["O Hub não tem o XML desta nota."] };
    const pdf = await baixar(anexos.pdf);
    const boleto = anexos.boleto ? await baixar(anexos.boleto) : null;
    fd = new FormData();
    fd.append("escolhas", JSON.stringify(escolhas));
    fd.append("marca", marca);
    fd.append("pdf_nota", new Blob([pdf], { type: "application/pdf" }), anexos.pdf.nome_original || "nota.pdf");
    if (boleto && anexos.boleto) fd.append("boleto", new Blob([boleto], { type: "application/pdf" }), anexos.boleto.nome_original || "boleto.pdf");
    fd.append("xml", new Blob([xml], { type: "application/xml" }), `NFS-e ${escolhas.chave}.xml`);
  } catch (e) {
    // Nada saiu para o gateway ainda.
    return { ok: false, resultado: "nao_enviada", erro: e instanceof Error ? e.message : String(e) };
  }
  try {
    const resp = await fetch(`${ERP_PROXY_URL}/nfse-tela/lancar`, { method: "POST", headers: { Authorization: `Bearer ${jwt}` }, body: fd });
    const corpo = await lerResposta(resp);
    return resp.ok ? (corpo as unknown as LancadaTela) : ({ ...corpo, ok: false, http: resp.status } as unknown as FalhaTela);
  } catch (e) {
    return {
      ok: false,
      resultado: "incerta_rede",
      erro: `A conexão com o gateway caiu durante o envio (${e instanceof Error ? e.message : String(e)}).`,
      orientacao: "NÃO reenvie. O Alvo pode ter gravado: confira no Alvo daqui a alguns minutos e avise o Pedro.",
    };
  }
}
