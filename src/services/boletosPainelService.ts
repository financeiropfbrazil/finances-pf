/**
 * Suprimentos → Boletos (NFSE-B6): uma linha por parcela, com a linha digitável do boleto anexado.
 *
 * Fonte: RPC `boletos_painel` (SECURITY DEFINER, só leitura). O gate é por origem: quem vê Notas Fiscais enxerga os
 * boletos de NF-e; quem vê Notas de Serviço, os de NFS-e. A situação e os motivos vêm prontos do banco: "enviado" sai
 * da mesma lista que o Cashflow busca (`boleto_cashflow_lista`), para a regra não morar em dois lugares.
 */
import { supabase } from "@/integrations/supabase/client";
import type { AnexoNfse } from "@/services/nfseRecebidasService";

/**
 * enviado = está na lista que o Cashflow busca · barrado = conferido, mas não sai (data passada ou valor bruto)
 * conferir = a leitura ou a ligação com a parcela deixou dúvida · sem_docfin = nota ainda sem título no Alvo
 * pago = parcela baixada no Alvo · sem_boleto = parcela em aberto sem boleto ligado
 */
export type SituacaoBoleto = "enviado" | "barrado" | "conferir" | "sem_docfin" | "pago" | "sem_boleto";
/** Forma de pagamento da parcela no Alvo: boleto = BOLETO/DDA; outra = cartão, PIX, adiantamento… */
export type GrupoForma = "boleto" | "indefinida" | "outra";

export interface ParcelaBoleto {
  id: string;
  situacao: SituacaoBoleto;
  motivos: string[];
  origem: "nfe" | "nfse";
  chave_acesso: string | null;
  nota: string | null;
  emissao: string | null;
  fornecedor: string | null;
  beneficiario?: string | null;
  filial: string | null;
  chave_docfin: number | null;
  sequencia: number | null;
  parcial: number | null;
  numero_parcela: string | null;
  valor_boleto?: number | null;
  valor_parcela: number | null;
  vencimento_boleto?: string | null;
  vencimento_alvo: string | null;
  programado_para: string | null;
  vencimento_diverge?: boolean;
  classe_pagamento?: string | null;
  data_pagamento?: string | null;
  linha?: string | null;
  linha_formatada?: string | null;
  banco?: string | null;
  pdf?: Pick<AnexoNfse, "id" | "bucket_id" | "storage_path" | "nome_original">;
  /** Só nas parcelas sem boleto. */
  forma?: string | null;
  grupo_forma?: GrupoForma;
}

export interface PainelBoletos {
  gerado_em: string;
  titulos_lidos_em: string | null;
  saida_ligada: boolean;
  ultima_entrega: { em: string; quantidade: number; valor: number } | null;
  /** PDF anexado como boleto em que a leitura não achou linha digitável (ou ainda não terminou). */
  sem_leitura: {
    origem: "nfe" | "nfse";
    nota: string | null;
    fornecedor: string | null;
    arquivo: string | null;
    status: "pendente" | "lendo" | "sem_boleto" | "falha";
    erro: string | null;
  }[];
  boletos: ParcelaBoleto[];
  sem_boleto: ParcelaBoleto[];
}

export async function carregarPainelBoletos(): Promise<PainelBoletos> {
  const { data, error } = await (supabase as any).rpc("boletos_painel");
  if (error) throw new Error(error.message);
  return data as PainelBoletos;
}

/** Parcela do Alvo no texto da tela: "162230/2-3" → "parcela 2 de 3"; número fora do padrão → null. */
export function textoParcela(numero: string | null | undefined): string | null {
  const m = (numero ?? "").match(/\/\s*0*(\d+)\s*-\s*0*(\d+)\s*$/);
  if (!m || Number(m[2]) === 0) return null;
  return Number(m[2]) === 1 ? "parcela única" : `parcela ${m[1]} de ${m[2]}`;
}

/** Data que ordena a lista: o vencimento do boleto ou, sem boleto, a data programada no Alvo. */
export const dataDaParcela = (p: ParcelaBoleto) => p.vencimento_boleto ?? p.programado_para ?? p.vencimento_alvo ?? "9999-12-31";

/** Data dentro do período (extremos contam). Período vazio aceita tudo; com período, data vazia fica de fora. */
export const noPeriodo = (iso: string | null | undefined, p: { de: string | null; ate: string | null }) =>
  (!p.de && !p.ate) || (!!iso && (!p.de || iso.slice(0, 10) >= p.de) && (!p.ate || iso.slice(0, 10) <= p.ate));

/**
 * Vencimento da parcela: vale o do Alvo OU o impresso no boleto. Quando os dois divergem, a parcela aparece nas duas
 * datas: filtrar só pela do Alvo esconderia um boleto que vence antes.
 */
export const venceNoPeriodo = (p: ParcelaBoleto, periodo: { de: string | null; ate: string | null }) =>
  noPeriodo(p.vencimento_alvo, periodo) || noPeriodo(p.vencimento_boleto, periodo);

const maisDias = (iso: string, dias: number) => {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};

/** Link para a nota na tela dela. Um dia de folga em cada ponta: a emissão é gravada com hora. */
export function linkDaNota(p: ParcelaBoleto): string | null {
  if (!p.chave_acesso || !p.nota || !p.emissao) return null;
  const q = new URLSearchParams({ de: maisDias(p.emissao, -1), ate: maisDias(p.emissao, 1), busca: p.nota });
  return `${p.origem === "nfe" ? "/compras/notas-fiscais" : "/compras/notas-servico"}?${q}`;
}
