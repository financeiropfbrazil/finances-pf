/**
 * NFSE-L2 — tela "Lançar NFS-e" em 7 passos (PLANO-NFSE, Fase L).
 *
 * Só leitura: as duas RPCs leem os espelhos do Hub (ADN, lançamentos e títulos do Alvo, pedidos, contratos) e não gravam
 * nada. O envio ao Alvo chega com o motor (NFSE-L1). Gate das duas: `nfse_pode_acessar()` (admin ou
 * `compras.nfse.access`); sem permissão a RPC devolve 42501.
 */
import { supabase } from "@/integrations/supabase/client";

// ════════════════════════════════════════════════════════════
// NFSE-L2-A — lista das notas a lançar (RPC nfse_lancar_lista)
// ════════════════════════════════════════════════════════════
export type VinculoLancar = "pedido" | "contrato" | "a_definir" | "nenhum";
export type TravaLancar = "pedido_nao_aprovado" | "saldo_insuficiente" | "pedido_sem_saldo" | "sem_pedido_nem_contrato";
/** NFSE-L8-A (DL-7, 21/12/2026): saiu "falta_anexo" — faltar o PDF ou o boleto no Hub não é mais situação. */
export type SituacaoLancar = "trava" | "a_definir" | "pronta";

export interface NotaParaLancar {
  chave_acesso: string;
  numero: string | null;
  prestador_nome: string | null;
  prestador_doc: string | null;
  data_emissao: string | null;
  valor_servico: number | null;
  valor_liquido: number | null;
  dias_desde_emissao: number | null;
  retencao: { total: number | null; iss_retido: boolean | null };
  /** Anexos ativos no Hub (PDF da nota e boleto). */
  anexos: { nf: number; boleto: number };
  pedido: {
    sugerido: {
      numero: string;
      /** Aprovação do pedido no espelho do Alvo ("Total" = 100% aprovado). */
      aprovado: string | null;
      saldo: number | null;
      valor_igual: boolean;
      citado_na_nota: boolean;
      cobre_valor: boolean;
    } | null;
    abertos: number;
    /** Pedidos aprovados do fornecedor já sem saldo. */
    sem_saldo: string[];
  };
  contrato: {
    sugerido: {
      numero: string;
      parcela: number;
      valor: number | null;
      vencimento: string | null;
      competencia: string | null;
    } | null;
    contratos: number;
    parcelas_livres: number;
    livres_mesmo_valor: number;
    /** Parcelas livres com vencimento anterior à sugerida: a nota pode pagar uma delas. */
    livres_anteriores: number;
  };
  vinculo: VinculoLancar;
  trava: TravaLancar | null;
  situacao: SituacaoLancar;
}

export interface ListaParaLancar {
  gerado_em: string;
  desde: string | null;
  adn_lido_em: string | null;
  lancamentos_lidos_em: string | null;
  titulos_lidos_em: string | null;
  contratos_lidos_em: string | null;
  notas: NotaParaLancar[];
}

/** `desde` = "YYYY-MM-DD" (emissão a partir de) ou null para todas. */
export async function listarParaLancar(desde: string | null): Promise<ListaParaLancar> {
  const { data, error } = await (supabase as any).rpc("nfse_lancar_lista", { p_desde: desde });
  if (error) throw new Error(error.message);
  return data as ListaParaLancar;
}

// ════════════════════════════════════════════════════════════
// NFSE-L2-B — contexto de uma nota (RPC nfse_lancar_contexto)
// ════════════════════════════════════════════════════════════
export interface LinhaRateio {
  classe: string | null;
  nome_classe: string | null;
  cc: string | null;
  nome_cc: string | null;
  valor: number | null;
  percentual: number | null;
}

export interface RetencaoXml {
  /** false = o Hub não tem o XML da nota: retenções não lidas. */
  tem_xml: boolean;
  iss_retido: boolean | null;
  iss: number | null;
  irrf: number | null;
  inss: number | null;
  /** vRetCSLL do XML: PIS + COFINS + CSLL juntos (4,65%). */
  pis_cofins_csll: number | null;
  total: number | null;
  valor_liquido: number | null;
  /** Soma das retenções = total retido do XML. */
  confere: boolean | null;
  tp_ret_iss: string | null;
  tp_ret_pis_cofins: string | null;
  /** vPis / vCofins do XML: só informativos, não são retenção. */
  pis_informado: number | null;
  cofins_informado: number | null;
}

export interface PedidoContexto {
  numero: string;
  aprovado: string | null;
  status: string | null;
  data_pedido: string | null;
  valor_total: number | null;
  saldo: number | null;
  mesmo_cnpj: boolean;
  valor_igual: boolean;
  citado_na_nota: boolean;
  cobre_valor: boolean;
  sugerido: boolean;
  rateio: LinhaRateio[];
}

export interface ParcelaContrato {
  sequencia: number;
  valor: number | null;
  vencimento: string | null;
  competencia: string | null;
  livre: boolean;
  notas: { numero: string | null; chave_movestq: number | null; lancada_em: string | null }[];
}

export interface ContratoContexto {
  numero: string;
  descricao: string | null;
  objeto: string | null;
  integracao: string | null;
  inicio_vigencia: string | null;
  fim_vigencia: string | null;
  valor_atual: number | null;
  parcela_sugerida: number | null;
  livres_anteriores: number;
  parcelas: ParcelaContrato[];
  /** O item do contrato não tem classe: o rateio de referência vem da última nota lançada nele. */
  rateio_referencia: {
    nota: string | null;
    chave_movestq: number | null;
    lancada_em: string | null;
    linhas: LinhaRateio[];
  } | null;
}

export interface ContextoLancamento {
  gerado_em: string;
  nota: {
    chave_acesso: string;
    numero: string | null;
    prestador_nome: string | null;
    prestador_doc: string | null;
    data_emissao: string | null;
    competencia: string | null;
    valor_servico: number | null;
    valor_liquido: number | null;
    situacao_fisco: string | null;
    situacao_alvo: string | null;
  };
  retencao: RetencaoXml;
  pedidos: PedidoContexto[];
  contratos: ContratoContexto[];
  pedidos_lidos_em: string | null;
  lancamentos_lidos_em: string | null;
  contratos_lidos_em: string | null;
}

/** null = chave não encontrada entre as notas recebidas. */
export async function contextoLancamento(chave: string): Promise<ContextoLancamento | null> {
  const { data, error } = await (supabase as any).rpc("nfse_lancar_contexto", { p_chave: chave });
  if (error) throw new Error(error.message);
  return (data as ContextoLancamento | null) ?? null;
}
