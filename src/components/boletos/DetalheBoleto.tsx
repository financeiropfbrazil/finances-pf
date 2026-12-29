/**
 * Boletos → boleto ao lado (PLANO-NFSE NFSE-B7): o PDF, a linha para copiar, o que foi conferido e as outras parcelas da nota.
 * Só leitura. As conferências do papel vêm de `boleto_leitura_da_nota`, a mesma consulta da etapa 5 das notas.
 */
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Check, Copy, ExternalLink, FileText, HelpCircle, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatCurrency, formatDate, formatInstanteBrt } from "@/components/nfse/nfseFormatos";
import { parcelaDe, valorDaConta, venceAntesDoPagamento } from "@/lib/boletosAgenda";
import { baixarAnexoPdf, buscarLeiturasBoleto, type BoletoConferidoIA } from "@/services/nfseRecebidasService";
import { linkDaNota, type ParcelaBoleto } from "@/services/boletosPainelService";
import { COR_FALTA, COR_PRONTO, estadoDaConta, nomeDaNota } from "./AgendaBoletos";

interface Conferencia {
  /** null = não deu para conferir */
  ok: boolean | null;
  texto: string;
  detalhe?: string;
}

/** O que foi conferido, em frases. `b` = a leitura do papel (null enquanto carrega ou se não houver). */
export function conferencias(p: ParcelaBoleto, b: BoletoConferidoIA | null, lidoEm: string | null): Conferencia[] {
  const itens: Conferencia[] = [];
  if (p.vencimento_boleto && p.vencimento_alvo) {
    itens.push(
      p.vencimento_boleto === p.vencimento_alvo
        ? { ok: true, texto: "Vencimento igual ao do Alvo", detalhe: formatDate(p.vencimento_boleto) }
        : { ok: false, texto: "Vencimento diferente do Alvo", detalhe: `Boleto ${formatDate(p.vencimento_boleto)}, Alvo ${formatDate(p.vencimento_alvo)}. Para o banco, vale o do boleto.` },
    );
  }
  if (venceAntesDoPagamento(p)) {
    itens.push({ ok: false, texto: "Vence antes do dia do pagamento", detalhe: `Pagamento programado para ${formatDate(p.programado_para)}: risco de juros.` });
  }
  if (p.valor_boleto != null && p.valor_parcela != null) {
    const igual = Math.abs(Number(p.valor_boleto) - Number(p.valor_parcela)) <= 0.01;
    itens.push(
      igual
        ? { ok: true, texto: "Valor igual ao da parcela", detalhe: formatCurrency(p.valor_boleto) }
        : { ok: false, texto: "Valor diferente do da parcela", detalhe: `Boleto ${formatCurrency(p.valor_boleto)}, Alvo ${formatCurrency(p.valor_parcela)}` },
    );
  }
  if (b) {
    const nome = b.lido.beneficiario_nome ?? undefined;
    const quem = b.confere.beneficiario;
    itens.push(
      quem === "igual_prestador" || quem === "mesma_raiz"
        ? { ok: true, texto: "Quem recebe é o fornecedor da nota", detalhe: nome }
        : quem === "diferente"
          ? { ok: false, texto: "Quem recebe não é o fornecedor da nota", detalhe: nome }
          : { ok: null, texto: "Não deu para conferir quem recebe", detalhe: nome },
    );
    itens.push(
      b.confere.pagador_pf === true
        ? { ok: true, texto: "O pagador é a P&F" }
        : b.confere.pagador_pf === false
          ? { ok: false, texto: "O pagador não é a P&F" }
          : { ok: null, texto: "O CNPJ do pagador não aparece no boleto" },
    );
    itens.push(
      b.perfeita
        ? { ok: true, texto: "Os dígitos da linha conferem", detalhe: lidoEm ? `Lida em ${formatInstanteBrt(lidoEm)}` : undefined }
        : { ok: false, texto: "A linha não passou em todas as conferências", detalhe: b.conferencia.erros.join(" · ") || undefined },
    );
  }
  // O que pede atenção vem primeiro.
  const peso = (i: Conferencia) => (i.ok === false ? 0 : i.ok === null ? 1 : 2);
  return itens.sort((a, c) => peso(a) - peso(c));
}

export function DetalheBoleto({
  p,
  daNota,
  onSelecionar,
  onFechar,
  onCopiar,
  onAbrirPdf,
  mostrarPdf,
}: {
  p: ParcelaBoleto;
  /** Todas as parcelas da mesma nota (inclui a própria e as pagas). */
  daNota: ParcelaBoleto[];
  onSelecionar: (p: ParcelaBoleto) => void;
  /** Sem ele, quem fecha é a gaveta em volta (celular). */
  onFechar?: () => void;
  onCopiar: (p: ParcelaBoleto) => void;
  onAbrirPdf: (p: ParcelaBoleto) => void;
  /** Celular não mostra PDF dentro da página: lá fica só o botão. */
  mostrarPdf: boolean;
}) {
  const leitura = useQuery({
    queryKey: ["boleto-leitura-nota", p.origem, p.chave_acesso],
    queryFn: () => buscarLeiturasBoleto(p.origem, p.chave_acesso!),
    enabled: !!p.linha && !!p.chave_acesso,
    staleTime: 60_000,
  });
  const lida = leitura.data?.find((l) => l.anexo_id === p.pdf?.id);
  const papel = lida?.leitura?.boletos.find((b) => b.conferencia.linha === p.linha) ?? null;
  const itens = useMemo(() => conferencias(p, papel, lida?.lido_em ?? null), [p, papel, lida?.lido_em]);

  const estado = estadoDaConta(p);
  const parcela = parcelaDe(p.numero_parcela);
  const link = linkDaNota(p);
  const vencimento = p.vencimento_boleto ?? p.vencimento_alvo;

  return (
    <article aria-label={`Boleto de ${p.fornecedor ?? "fornecedor"}`} className="space-y-6 p-5 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-[1_1_16rem]">
          <h2 className="text-xl font-semibold leading-snug">{p.fornecedor ?? "—"}</h2>
          <p className="text-sm text-muted-foreground">
            {link ? (
              <Link to={link} className="inline-flex items-center gap-1 underline-offset-2 hover:underline">
                {nomeDaNota(p)} <ExternalLink className="h-3 w-3" />
              </Link>
            ) : (
              nomeDaNota(p)
            )}
            {parcela && ` · ${parcela.de === 1 ? "parcela única" : `parcela ${parcela.n} de ${parcela.de}`}`}
            {p.chave_docfin && ` · DocFin ${p.chave_docfin}`}
          </p>
        </div>
        <div className="sm:text-right">
          <p className="text-2xl font-bold tabular-nums leading-tight">{formatCurrency(valorDaConta(p))}</p>
          <p className="text-sm tabular-nums text-muted-foreground">vence {formatDate(vencimento)}</p>
          {p.programado_para && (
            <p className={cn("text-sm tabular-nums", venceAntesDoPagamento(p) ? COR_FALTA : "text-muted-foreground")}>
              pagamento programado {formatDate(p.programado_para)}
              {venceAntesDoPagamento(p) && ", depois do vencimento"}
            </p>
          )}
        </div>
        {onFechar && (
          <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={onFechar} aria-label="Fechar o boleto">
            <X className="h-4 w-4" />
          </Button>
        )}
      </header>

      {p.motivos.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
          {p.linha && <p className="font-semibold">Por que não foi para o Cashflow</p>}
          <ul className={cn(p.linha && "mt-1", p.motivos.length > 1 && "list-disc pl-4")}>
            {p.motivos.map((m) => (
              <li key={m} className="first-letter:uppercase">
                {m}
              </li>
            ))}
          </ul>
        </div>
      )}

      {p.linha ? (
        <div className="space-y-3 rounded-lg bg-muted p-4">
          <code className="block break-all font-mono text-[15px] leading-relaxed">{p.linha_formatada ?? p.linha}</code>
          <div className="flex flex-wrap items-center gap-2">
            {p.situacao !== "pago" && (
              <Button size="sm" className="gap-1.5" onClick={() => onCopiar(p)}>
                <Copy className="h-4 w-4" /> Copiar linha
              </Button>
            )}
            {p.pdf && (
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => onAbrirPdf(p)}>
                <FileText className="h-4 w-4" /> Abrir PDF
              </Button>
            )}
            <span className={cn("ml-1 text-sm", estado.pronto ? COR_PRONTO : COR_FALTA)}>
              {p.situacao === "enviado" ? "No Cashflow" : p.situacao === "pago" ? `Pago${p.data_pagamento ? ` em ${formatDate(p.data_pagamento)}` : ""}` : "Não foi para o Cashflow"}
            </span>
          </div>
        </div>
      ) : (
        <div className="space-y-3 rounded-lg bg-muted p-4 text-sm">
          <p>
            <strong className="font-semibold">Falta o boleto desta parcela.</strong>{" "}
            {p.forma ? `Forma de pagamento no Alvo: ${p.forma.toLowerCase()}.` : "O Alvo não diz a forma de pagamento."}
          </p>
          {link && (
            <Button asChild size="sm" className="gap-1.5">
              <Link to={link}>
                Abrir a nota para anexar <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </Button>
          )}
        </div>
      )}

      <div className={cn("grid gap-x-8 gap-y-6", p.linha && "xl:grid-cols-2")}>
        {p.linha && (
          <section className="space-y-3">
            <h3 className="text-sm font-semibold">O que foi conferido</h3>
            <ul className="space-y-2.5 text-sm">
              {itens.map((i) => (
                <li key={i.texto} className="flex gap-2.5">
                  {i.ok ? (
                    <Check aria-label="Certo" className={cn("mt-0.5 h-4 w-4 shrink-0", COR_PRONTO)} />
                  ) : i.ok === null ? (
                    <HelpCircle aria-label="Sem conferência" className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <AlertTriangle aria-label="Atenção" className={cn("mt-0.5 h-4 w-4 shrink-0", COR_FALTA)} />
                  )}
                  <span>
                    <span className="block leading-snug">{i.texto}</span>
                    {i.detalhe && <span className="block text-xs text-muted-foreground">{i.detalhe}</span>}
                  </span>
                </li>
              ))}
              {leitura.isLoading && (
                <li className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Buscando a leitura do boleto…
                </li>
              )}
              {leitura.error && <li className="text-xs text-destructive">Não deu para buscar a leitura do boleto: {(leitura.error as Error).message}</li>}
            </ul>
          </section>
        )}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Parcelas desta nota</h3>
          <ul className="text-sm">
            {daNota.map((x) => {
              const e = estadoDaConta(x);
              const n = parcelaDe(x.numero_parcela);
              return (
                <li key={x.id} className="border-t first:border-t-0">
                  <button
                    type="button"
                    disabled={x.id === p.id}
                    aria-current={x.id === p.id || undefined}
                    onClick={() => onSelecionar(x)}
                    className="flex w-full items-center justify-between gap-3 py-2 text-left enabled:hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="min-w-0">
                      <span className={cn("block", x.id === p.id && "font-semibold")}>
                        {!n ? "Sem parcela no Alvo" : n.de === 1 ? "Única" : `${n.n} de ${n.de}`}, {formatDate(x.vencimento_boleto ?? x.vencimento_alvo)}
                      </span>
                      <span className={cn("block truncate text-xs", x.situacao === "pago" ? "text-muted-foreground" : e.pronto ? COR_PRONTO : COR_FALTA)}>{e.texto}</span>
                    </span>
                    <span className="whitespace-nowrap tabular-nums">{formatCurrency(valorDaConta(x))}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {p.pdf && mostrarPdf && <PreviaPdf key={p.pdf.id} pdf={p.pdf} />}
    </article>
  );
}

function PreviaPdf({ pdf }: { pdf: NonNullable<ParcelaBoleto["pdf"]> }) {
  const arquivo = useQuery({ queryKey: ["boleto-pdf", pdf.id], queryFn: () => baixarAnexoPdf(pdf), staleTime: Infinity, gcTime: 5 * 60_000 });
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!arquivo.data) return;
    const u = URL.createObjectURL(arquivo.data);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [arquivo.data]);

  return (
    <section className="space-y-2">
      <h3 className="truncate text-sm font-semibold" title={pdf.nome_original}>
        {pdf.nome_original}
      </h3>
      {arquivo.error ? (
        <p className="rounded-lg border p-4 text-sm text-destructive">Não foi possível mostrar o PDF: {(arquivo.error as Error).message}</p>
      ) : url ? (
        <iframe src={`${url}#navpanes=0&view=FitH`} title={`PDF do boleto: ${pdf.nome_original}`} className="h-[640px] w-full rounded-lg border bg-white" />
      ) : (
        <div className="flex h-40 items-center justify-center rounded-lg border">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      )}
    </section>
  );
}
