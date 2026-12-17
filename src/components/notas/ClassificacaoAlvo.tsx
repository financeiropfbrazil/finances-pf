/**
 * NFSE-1.25 / NFE-22 — classe, centro de custo e itens do LANÇAMENTO no Alvo (MovEstq), na etapa 3 do detalhe da
 * NFS-e e da NF-e. Os dados vêm de `movestq.rateio` / `movestq.itens` das RPCs de detalhe, gravados pela releitura da
 * NFSE-1.23 (rastreio_nf_rateio / rastreio_nf_item).
 *
 * Livro × espelho (CLAUDE.md): é a classificação do lançamento no Alvo, não a do pedido — o título diz isso.
 * Nomes: classe de `classes_rec_desp`, CC de `cost_centers.erp_code` (não `rh_centros_custo`); sem nome, só o código.
 */
import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Aviso } from "@/components/nfse/NfseDetalheEtapas";
import { formatCurrency } from "@/components/nfse/nfseFormatos";
import type { ItemLancamento, MovEstqNfse, RateioLancamento } from "@/services/nfseRecebidasService";

export interface CentroDaClasse {
  codigo: string;
  nome: string | null;
  percentual: number | null;
  valor: number | null;
}

export interface ClasseDoLancamento {
  ordem: number;
  codigo: string | null;
  nome: string | null;
  valor: number | null;
  percentual: number | null;
  centros: CentroDaClasse[];
}

/** Junta as linhas classe × CC em classes (na ordem do Alvo), cada uma com seus centros de custo. */
export function agruparRateio(rateio: RateioLancamento[]): ClasseDoLancamento[] {
  const porOrdem = new Map<number, ClasseDoLancamento>();
  const ordenado = [...rateio].sort((a, b) => a.ordem_classe - b.ordem_classe || a.ordem_rateio - b.ordem_rateio);
  for (const r of ordenado) {
    let c = porOrdem.get(r.ordem_classe);
    if (!c) {
      c = {
        ordem: r.ordem_classe,
        codigo: r.codigo_classe,
        nome: r.nome_classe,
        valor: r.valor_classe,
        percentual: r.percentual_classe,
        centros: [],
      };
      porOrdem.set(r.ordem_classe, c);
    }
    if (r.ordem_rateio > 0 && r.codigo_centro_ctrl) {
      c.centros.push({ codigo: r.codigo_centro_ctrl, nome: r.nome_centro_ctrl, percentual: r.percentual, valor: r.valor });
    }
  }
  return [...porOrdem.values()];
}

const formatPct = (v: number | null | undefined) =>
  v == null || Number.isNaN(Number(v)) ? "—" : `${Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;

const formatQtd = (v: number | null | undefined) =>
  v == null || Number.isNaN(Number(v)) ? "—" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 4 });

function LinhaItem({ it }: { it: ItemLancamento }) {
  const produto = [it.codigo_produto, it.nome_produto].filter(Boolean).join(" · ") || "—";
  const pisCofins =
    it.config_pis || it.config_cofins
      ? it.config_pis === it.config_cofins
        ? `PIS/COFINS ${it.config_pis}`
        : `PIS ${it.config_pis ?? "—"} · COFINS ${it.config_cofins ?? "—"}`
      : null;
  const detalhes = [
    it.codigo_nat_operacao && `nat. ${it.codigo_nat_operacao}`,
    pisCofins,
    `qtd ${formatQtd(it.quantidade)}`,
    it.pedido_numero && `pedido ${it.pedido_numero}`,
  ].filter(Boolean) as string[];
  return (
    <li className="rounded border border-border/60 px-2 py-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate font-medium text-foreground" title={produto}>
          {produto}
        </span>
        <span className="shrink-0 tabular-nums">{formatCurrency(it.valor_produto)}</span>
      </div>
      <p className="text-[10px] leading-snug text-muted-foreground">{detalhes.join(" · ")}</p>
    </li>
  );
}

export function ClassificacaoAlvo({ movestq }: { movestq: MovEstqNfse }) {
  const itens = movestq.itens ?? [];
  const [itensAbertos, setItensAbertos] = useState(itens.length === 1);

  // RPC anterior à NFSE-1.25: não há o que mostrar (a tela segue como antes).
  if (movestq.rateio === undefined) return null;

  const cabecalho = (
    <div className="leading-tight">
      <p className="text-[11px] font-medium text-foreground">Classe e centro de custo no Alvo</p>
      <p className="text-[10px] text-muted-foreground">do lançamento, não do pedido</p>
    </div>
  );

  if (!movestq.detalhe_em) {
    return (
      <div className="mt-1 space-y-1 border-t border-border pt-1.5" data-testid="classificacao-alvo">
        {cabecalho}
        <Aviso>Classe e centro de custo ainda não lidos do Alvo; o Hub está relendo os lançamentos antigos.</Aviso>
      </div>
    );
  }

  const classes = agruparRateio(movestq.rateio);

  return (
    <div className="mt-1 space-y-1.5 border-t border-border pt-1.5" data-testid="classificacao-alvo">
      {cabecalho}

      {classes.length === 0 ? (
        <span className="text-[11px] text-muted-foreground">Lançamento sem classe no Alvo.</span>
      ) : (
        <ul className="space-y-1">
          {classes.map((c) => {
            const rotulo = [c.codigo ?? "sem código", c.nome].filter(Boolean).join(" · ");
            return (
              <li key={c.ordem} className="rounded border border-border/60 px-2 py-1">
                <div className="flex items-start justify-between gap-2">
                  <span className="line-clamp-2 min-w-0 break-words font-medium leading-snug text-foreground" title={rotulo}>
                    {rotulo}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {formatCurrency(c.valor)}
                    {classes.length > 1 && <span className="text-muted-foreground"> · {formatPct(c.percentual)}</span>}
                  </span>
                </div>
                {c.centros.length === 0 ? (
                  <p className="text-[10px] text-muted-foreground">sem centro de custo</p>
                ) : (
                  <ul className="mt-0.5 space-y-0.5">
                    {c.centros.map((cc) => (
                      <li key={cc.codigo} className="text-[11px] leading-snug">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="min-w-0 truncate text-foreground" title={`${cc.nome ?? "sem nome no Hub"} (${cc.codigo})`}>
                            {cc.nome ?? cc.codigo}
                          </span>
                          <span className="shrink-0 tabular-nums">{formatPct(cc.percentual)}</span>
                        </div>
                        <div className="flex items-baseline justify-between gap-2 text-[10px] text-muted-foreground">
                          <span className="min-w-0 truncate tabular-nums">{cc.nome ? cc.codigo : "sem nome no Hub"}</span>
                          <span className="shrink-0 tabular-nums">{formatCurrency(cc.valor)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {itens.length > 0 && (
        <div>
          <button
            type="button"
            className="flex items-center gap-1 text-[11px] font-medium text-foreground hover:underline"
            onClick={() => setItensAbertos((v) => !v)}
            aria-expanded={itensAbertos}
          >
            {itensAbertos ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            Itens no Alvo ({itens.length})
          </button>
          {itensAbertos && (
            <ul className="mt-1 space-y-1">
              {itens.map((it) => (
                <LinhaItem key={it.sequencia} it={it} />
              ))}
            </ul>
          )}
        </div>
      )}

      {movestq.codigo_usuario && (
        <p className="text-[10px] text-muted-foreground">
          Digitado no Alvo por <span className="font-medium text-foreground">{movestq.codigo_usuario}</span>
        </p>
      )}
      {movestq.observacao && (
        <p className="line-clamp-2 text-[10px] text-muted-foreground" title={movestq.observacao}>
          Observação: {movestq.observacao}
        </p>
      )}
    </div>
  );
}
