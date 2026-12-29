/**
 * Boletos → Lista (PLANO-NFSE NFSE-B6): a tabela completa, com a linha digitável à vista e os cartões que filtram.
 */
import { Link } from "react-router-dom";
import { Copy, ExternalLink, FileText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { formatCurrency, formatDate } from "@/components/nfse/nfseFormatos";
import { linkDaNota, textoParcela, type ParcelaBoleto, type SituacaoBoleto } from "@/services/boletosPainelService";
import { GRUPOS, type Grupo, type ResumoGrupos } from "./gruposBoletos";

const SITUACAO: Record<SituacaoBoleto, { texto: string; classe: string }> = {
  enviado: { texto: "Enviado ao Cashflow", classe: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" },
  barrado: { texto: "Barrado", classe: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-200" },
  conferir: { texto: "Conferir", classe: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200" },
  sem_docfin: { texto: "Sem DocFin", classe: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200" },
  sem_boleto: { texto: "Sem boleto", classe: "border-border bg-muted text-foreground" },
  pago: { texto: "Pago", classe: "border-border bg-transparent text-muted-foreground" },
};
const BAIXA: Record<string, string> = {
  quitado_adto: "Quitado por adiantamento",
  baixa_sem_mov: "Baixado sem movimento bancário",
  agrupado: "Agrupado em fatura",
};

export function CartoesBoletos({ resumo, grupo, onGrupo }: { resumo: ResumoGrupos | null; grupo: Grupo | null; onGrupo: (g: Grupo | null) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      {GRUPOS.map((g) => (
        <button
          key={g.id}
          type="button"
          aria-pressed={grupo === g.id}
          title={g.dica}
          onClick={() => onGrupo(grupo === g.id ? null : g.id)}
          className={cn(
            "rounded-lg border bg-card p-3 text-left transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            grupo === g.id && "border-primary ring-1 ring-primary",
          )}
        >
          <span className="block text-xs text-muted-foreground">{g.titulo}</span>
          <span className="block text-lg font-semibold tabular-nums">{resumo ? resumo[g.id].n : "—"}</span>
          <span className="block text-xs tabular-nums text-muted-foreground">{resumo ? formatCurrency(resumo[g.id].valor) : "—"}</span>
        </button>
      ))}
    </div>
  );
}

export function ListaBoletos({
  linhas,
  hoje,
  onSelecionar,
  onCopiar,
  onAbrirPdf,
}: {
  linhas: ParcelaBoleto[];
  hoje: string;
  onSelecionar: (p: ParcelaBoleto) => void;
  onCopiar: (p: ParcelaBoleto) => void;
  onAbrirPdf: (p: ParcelaBoleto) => void;
}) {
  return (
    <Card>
      <CardContent className="grid grid-cols-[minmax(0,1fr)] p-0">
        {linhas.length === 0 ? (
          <div className="py-12 text-center text-sm text-muted-foreground">Nenhuma parcela com esses filtros.</div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="px-2 text-xs">Fornecedor / nota</TableHead>
                <TableHead className="px-2 text-xs">DocFin</TableHead>
                <TableHead className="px-2 text-right text-xs">Valor</TableHead>
                <TableHead className="px-2 text-xs">Vence no boleto</TableHead>
                <TableHead className="px-2 text-xs">No Alvo</TableHead>
                <TableHead className="px-2 text-xs">Linha digitável</TableHead>
                <TableHead className="px-2 text-xs">Situação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {linhas.map((p) => (
                <LinhaParcela key={p.id} p={p} hoje={hoje} onSelecionar={() => onSelecionar(p)} onCopiar={() => onCopiar(p)} onAbrirPdf={() => onAbrirPdf(p)} />
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

function LinhaParcela({ p, hoje, onSelecionar, onCopiar, onAbrirPdf }: { p: ParcelaBoleto; hoje: string; onSelecionar: () => void; onCopiar: () => void; onAbrirPdf: () => void }) {
  const link = linkDaNota(p);
  const parcela = textoParcela(p.numero_parcela);
  const nota = `${p.origem === "nfe" ? "NF-e" : "NFS-e"} ${p.nota ?? "—"}`;
  const venceu = p.situacao !== "pago" && !!p.vencimento_boleto && p.vencimento_boleto < hoje;
  const venceHoje = p.situacao !== "pago" && p.vencimento_boleto === hoje;
  const outroValor = p.valor_boleto != null && p.valor_parcela != null && Math.abs(Number(p.valor_boleto) - Number(p.valor_parcela)) > 0.01;
  return (
    <TableRow id={`conta-${p.id}`} className={cn("align-top", p.situacao === "pago" && "text-muted-foreground")}>
      <TableCell className="min-w-52 px-2 py-2 text-xs">
        <button type="button" onClick={onSelecionar} className="text-left font-medium underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none" title="Ver o boleto e as conferências">
          {p.fornecedor ?? "—"}
        </button>
        <div className="text-[11px] text-muted-foreground">
          {link ? (
            <Link to={link} className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline" title="Abrir a nota">
              {nota} <ExternalLink className="h-3 w-3" />
            </Link>
          ) : (
            nota
          )}
          {parcela && ` · ${parcela}`}
        </div>
      </TableCell>
      <TableCell className="px-2 py-2 text-xs tabular-nums">{p.chave_docfin ?? "—"}</TableCell>
      <TableCell className="whitespace-nowrap px-2 py-2 text-right text-xs tabular-nums">
        {formatCurrency(p.valor_boleto ?? p.valor_parcela)}
        {outroValor && <div className="text-[11px] text-muted-foreground">Alvo: {formatCurrency(p.valor_parcela)}</div>}
      </TableCell>
      <TableCell className="whitespace-nowrap px-2 py-2 text-xs tabular-nums">
        {formatDate(p.vencimento_boleto)}
        {venceHoje && <div className="text-[11px] font-medium text-warning">vence hoje</div>}
        {venceu && <div className="text-[11px] font-medium text-destructive">vencido</div>}
      </TableCell>
      <TableCell className="whitespace-nowrap px-2 py-2 text-xs tabular-nums">
        {formatDate(p.vencimento_alvo)}
        {p.vencimento_diverge && p.situacao !== "pago" && <div className="text-[11px] font-medium text-warning">diferente do boleto</div>}
        {p.programado_para && p.programado_para !== p.vencimento_alvo && (
          <div className="text-[11px] text-muted-foreground">programado {formatDate(p.programado_para)}</div>
        )}
      </TableCell>
      <TableCell className="min-w-72 px-2 py-2 text-xs">
        {p.linha ? (
          <div className="flex items-start gap-1">
            <code className="min-w-0 flex-1 font-mono text-[11px] leading-relaxed">{p.linha_formatada ?? p.linha}</code>
            {p.situacao !== "pago" && (
              <Button variant="ghost" size="sm" className="h-6 shrink-0 px-1.5" onClick={onCopiar} title="Copiar a linha digitável" aria-label="Copiar a linha digitável">
                <Copy className="h-3 w-3" />
              </Button>
            )}
            {p.pdf && (
              <Button variant="ghost" size="sm" className="h-6 shrink-0 px-1.5" onClick={onAbrirPdf} title={`Abrir ${p.pdf.nome_original}`} aria-label="Abrir o PDF do boleto">
                <FileText className="h-3 w-3" />
              </Button>
            )}
          </div>
        ) : (
          <span className="text-muted-foreground">{p.forma ? `Forma no Alvo: ${p.forma.toLowerCase()}` : "Sem forma de pagamento no Alvo"}</span>
        )}
      </TableCell>
      <TableCell className="min-w-56 max-w-xs px-2 py-2 text-xs">
        <Badge variant="outline" className={cn("text-[10px]", SITUACAO[p.situacao].classe)}>
          {(p.situacao === "pago" && BAIXA[p.classe_pagamento ?? ""]) || SITUACAO[p.situacao].texto}
        </Badge>
        {p.situacao === "pago" && p.data_pagamento && <span className="ml-1 text-[11px]">{formatDate(p.data_pagamento)}</span>}
        {p.motivos.map((m) => (
          <div key={m} className="mt-0.5 text-[11px] leading-snug text-muted-foreground first-letter:uppercase">
            {m}
          </div>
        ))}
      </TableCell>
    </TableRow>
  );
}
