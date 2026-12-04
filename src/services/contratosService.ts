/**
 * Contratos → Lista de Contratos (PLANO-CONTRATOS CT-6): contratos da P&F no Alvo (módulo CT), espelho só leitura.
 *
 * Fonte: RPCs `contratos_listar` e `contrato_detalhe` (CT-5: SECURITY DEFINER, gate `contratos.access`), que leem
 * a cópia `contratos` / `contratos_versao` (CT-2). A cópia anda pela Edge `sync-contratos-cron` (CT-3).
 *
 * LIVRO × ESPELHO (CLAUDE.md): `status` é o que o Alvo diz do contrato (livro); `situacao_hub`, `ausente_desde`
 * e `detalhe_status` são do espelho (o Hub já leu? o contrato sumiu do Alvo?).
 *
 * O detalhe já vem SEM os campos que enganam (PLANO-CONTRATOS §3.4/§5): DataAprovacao, UserProximoAprovador fora
 * de "Em Espera", status da versão/item, saldo e executado das parcelas.
 */
import { supabase } from "@/integrations/supabase/client";

/** RPCs novas ainda não estão nos tipos gerados do Supabase: chamada tipada à mão (sem `any`). */
type RpcSolta = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
const rpc: RpcSolta = (fn, args) => (supabase.rpc as unknown as RpcSolta).call(supabase, fn, args);

export type BaseData = "contrato" | "vigencia";

export interface ContratoLinha {
  id: string;
  numero: number | null;
  numero_alvo: string;
  descricao: string | null;
  codigo_entidade: string | null;
  entidade_nome: string | null;
  entidade_cnpj: string | null;
  status: string | null;
  contrato_pag_rec: string | null;
  data_contrato: string | null;
  inicio_vigencia: string | null;
  fim_vigencia: string | null;
  prorrogacao_vigencia: string | null;
  /** Fim da vigência que vale (decisão do Pedro, 04/12/2026): a prorrogação; a final se não houver. */
  fim_efetivo: string | null;
  valor_inicial: number | null;
  valor_aditivo: number | null;
  valor_atual: number | null;
  moeda_codigo: string | null;
  situacao_hub: "no_alvo" | "excluido_no_alvo" | string;
  ausente_desde: string | null;
  detalhe_status: string | null;
}

export interface ResultadoContratos {
  total: number;
  ultima_leitura_alvo: string | null;
  ultima_rodada: { fim: string; erros: number; origem: string } | null;
  pendentes_detalhe: number;
  resumo: {
    contratos: number;
    valor_atual: number;
    excluidos_no_alvo: number;
    por_status: { status: string; contratos: number; valor: number | null }[];
  };
  linhas: ContratoLinha[];
}

export interface FiltrosContratos {
  /** "YYYY-MM-DD"; nulos = sem limite (Todo o histórico). */
  de: string | null;
  ate: string | null;
  base: BaseData;
}

/** A RPC devolve até 5000 por chamada; busca em blocos até chegar ao `total` (resumo vem do 1º bloco). */
export async function listarContratos(f: FiltrosContratos): Promise<ResultadoContratos> {
  const BLOCO = 5000;
  let primeiro: ResultadoContratos | null = null;
  const linhas: ContratoLinha[] = [];
  for (let offset = 0; ; offset += BLOCO) {
    const { data, error } = await rpc("contratos_listar", {
      p_de: f.de,
      p_ate: f.ate,
      p_base: f.base,
      p_limit: BLOCO,
      p_offset: offset,
    });
    if (error) throw new Error(error.message);
    const r = data as ResultadoContratos;
    primeiro ??= r;
    linhas.push(...(r.linhas ?? []));
    if (!r.linhas || r.linhas.length < BLOCO || linhas.length >= r.total) break;
  }
  return { ...(primeiro as ResultadoContratos), linhas };
}

export interface EventoHistorico {
  quando: string;
  tipo: "status" | "aprovacao" | "reprovacao" | "registro";
  status?: string | null;
  pessoa?: string | null;
  motivo?: string | null;
  texto?: string | null;
  usuario: string | null;
}

export interface DetalheContrato {
  contrato: {
    id: string;
    numero: number | null;
    numero_alvo: string;
    descricao: string | null;
    status: string | null;
    contrato_pag_rec: string | null;
    codigo_tipo_contrato: string | null;
    tipo_contrato: string | null;
    data_contrato: string | null;
    cadastrado_por: string | null;
    moeda_codigo: string | null;
    objeto: string | null;
    arquivo: string | null;
    aguardando_aprovacao_de: string | null;
    situacao_hub: string;
    ausente_desde: string | null;
    versao: number;
    detalhe_status: string | null;
    lido_do_alvo_em: string | null;
  };
  entidade: { codigo: string | null; nome: string | null; nome_fantasia: string | null; cnpj: string | null };
  valores: { inicial: number | null; aditivo: number | null; atual: number | null; total: number | null };
  vigencia: {
    inicio: string | null;
    fim: string | null;
    prorrogacao: string | null;
    fim_efetivo: string | null;
    tipo: string | null;
    renovacao: string | null;
  };
  pagamento: {
    periodo_vencimento: string | null;
    dia_base: number | null;
    tipo_vencimento: string | null;
    codigo_cond_pag: string | null;
    integracao: string | null;
  };
  itens: {
    sequencia: number;
    codigo_produto: string | null;
    nome_produto: string | null;
    quantidade: number | null;
    unidade: string | null;
    valor_unitario: number | null;
    valor_atual: number | null;
    vigencia_inicial: string | null;
    vigencia_final: string | null;
  }[];
  classes: {
    codigo_classe: string | null;
    nome_classe: string | null;
    valor: number | null;
    rateio: { codigo_cc: string | null; nome_cc: string | null; percentual: number | null; valor: number | null }[];
  }[];
  parcelas: {
    sequencia: number;
    competencia: string | null;
    vencimento: string | null;
    valor: number | null;
    chave_docfin: number | null;
    tipo: string | null;
  }[];
  resumo_parcelas: { quantidade: number; soma: number; com_titulo_no_financeiro: number; soma_igual_valor_atual: boolean };
  historico: EventoHistorico[];
}

export async function buscarDetalheContrato(id: string): Promise<DetalheContrato | null> {
  const { data, error } = await rpc("contrato_detalhe", { p_id: id });
  if (error) throw new Error(error.message);
  return (data as DetalheContrato | null) ?? null;
}
