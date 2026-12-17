// =====================================================================
// NFSE-1.23 (17/12/2026) — detalhe do lançamento (MovEstq/Load, loadChild=All)
// Itens, rateio (classe × centro de custo) e campos extras do cabeçalho, que o
// passo B2 já recebia do Alvo e descartava. Só lógica pura (sem rede, sem
// Deno, sem import), para o vitest do repositório testar
// (src/test/rastreio-detalhe.test.ts).
// Nomes de campo conferidos num MovEstq/Load real (ARPROM 9212, chave 21907).
// =====================================================================

const txt = (v: unknown): string | null => {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
};
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const MAX_OBSERVACAO = 500;

/** Releitura dos antigos fica fora dos horários de outras rotinas no Alvo (o Alvo engasga quando duas batem ao
 *  mesmo tempo). Horas em UTC, medidas em sync_runs em 17/12/2026: :00 compras-status (job 1, até 136 s),
 *  :20 Vendas (job 37), :35 contas a pagar (job 43), :40 Contratos (job 47), 05:00–05:17 varreduras de Vendas
 *  (jobs 38–41, 02h00 BRT) e 23:00–23:07 produtos (job 20). A porta SQL (call_sync_parcelas_pagar_nf_cron)
 *  repete esta regra. */
export function janelaOcupada(agora: Date): boolean {
  const m = agora.getUTCMinutes();
  const h = agora.getUTCHours();
  return m <= 2 || (m >= 18 && m <= 23) || (m >= 33 && m <= 44) || (h === 5 && m <= 20) || (h === 23 && m <= 10);
}

/** Campos extras do cabeçalho (colunas novas de rastreio_nf). */
export function cabecalhoExtra(mov: any) {
  const obs = txt(mov?.Observacao);
  return {
    codigo_cond_pag: txt(mov?.CodigoCondPag),
    codigo_tipo_pag_rec: txt(mov?.CodigoTipoPagRec),
    codigo_usuario: txt(mov?.CodigoUsuario),
    integrado_financeiro: txt(mov?.IntegradoFinanceiro),
    observacao: obs ? obs.slice(0, MAX_OBSERVACAO) : null,
    qtd_anexos: arr(mov?.MovEstqArquivoChildList).length,
  };
}

/** Uma linha por item (ItemMovEstqChildList). Sequência repetida ou ausente vira 10000 + posição (a PK não quebra). */
export function montarItens(mov: any, filial: string, chave: number, agora: string) {
  const vistos = new Set<number>();
  return arr(mov?.ItemMovEstqChildList).map((it: any, i: number) => {
    const s = num(it?.Sequencia);
    const seq = s !== null && Number.isInteger(s) && s > 0 && !vistos.has(s) ? s : 10000 + i + 1;
    vistos.add(seq);
    const pedSeq = num(it?.SequenciaItemPedComp);
    return {
      codigo_empresa_filial: filial,
      chave_movestq: chave,
      sequencia: seq,
      codigo_produto: txt(it?.CodigoProduto),
      nome_produto: txt(it?.NomeProduto),
      item_servico: txt(it?.ItemServico),
      codigo_nat_operacao: txt(it?.CodigoNatOperacao),
      codigo_tribut_a: txt(it?.CodigoTributA),
      codigo_tribut_b: txt(it?.CodigoTributB),
      config_pis: txt(it?.CodigoConfigTributPIS),
      config_cofins: txt(it?.CodigoConfigTributCOFINS),
      codigo_clas_fiscal: txt(it?.CodigoClasFiscal),
      codigo_ncm: txt(it?.CodigoNCM),
      quantidade: num(it?.QuantidadeProdUnidMedPrincipal),
      valor_produto: num(it?.ValorProduto),
      pedido_numero: txt(it?.NumeroPedComp),
      pedido_sequencia: pedSeq !== null && Number.isInteger(pedSeq) ? pedSeq : null,
      carregado_em: agora,
    };
  });
}

/** Uma linha por classe × centro de custo (MovEstqClasseRecDespChildList[].RateioMovEstqChildList[]).
 *  Classe sem centro de custo = uma linha com ordem_rateio 0 e CC nulo. */
export function montarRateio(mov: any, filial: string, chave: number, agora: string) {
  const linhas: Array<Record<string, unknown>> = [];
  arr(mov?.MovEstqClasseRecDespChildList).forEach((c: any, ci: number) => {
    const base = {
      codigo_empresa_filial: filial,
      chave_movestq: chave,
      ordem_classe: ci + 1,
      codigo_classe: txt(c?.CodigoClasseRecDesp),
      valor_classe: num(c?.Valor),
      percentual_classe: num(c?.Percentual),
      carregado_em: agora,
    };
    const rateio = arr(c?.RateioMovEstqChildList);
    if (rateio.length === 0) {
      linhas.push({ ...base, ordem_rateio: 0, codigo_centro_ctrl: null, percentual: null, valor: null });
      return;
    }
    rateio.forEach((r: any, ri: number) => {
      linhas.push({
        ...base,
        ordem_rateio: ri + 1,
        codigo_centro_ctrl: txt(r?.CodigoCentroCtrl),
        percentual: num(r?.Percentual),
        valor: num(r?.Valor),
      });
    });
  });
  return linhas;
}
