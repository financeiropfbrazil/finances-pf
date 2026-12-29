/**
 * Suprimentos → Boletos (PLANO-NFSE NFSE-B6). Uma linha por parcela: a linha digitável do boleto anexado, se ela já está
 * na lista do Cashflow e, quando não está, por quê. Inclui as parcelas em aberto sem boleto. Só leitura.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Copy, ExternalLink, FileText, Loader2, RefreshCw, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PeriodoPicker, atalhosPeriodo, atalhosVencimento, type Periodo } from "@/components/PeriodoPicker";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { formatCurrency, formatDate, formatInstanteBrt, hojeBrt } from "@/components/nfse/nfseFormatos";
import { linkAnexoNfse } from "@/services/nfseRecebidasService";
import {
  carregarPainelBoletos,
  dataDaParcela,
  linkDaNota,
  noPeriodo,
  textoParcela,
  venceNoPeriodo,
  type GrupoForma,
  type ParcelaBoleto,
  type SituacaoBoleto,
} from "@/services/boletosPainelService";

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

type Grupo = "enviado" | "barrado" | "conferir" | "sem_boleto" | "pago";
const GRUPOS: { id: Grupo; titulo: string; dica: string }[] = [
  { id: "enviado", titulo: "Enviado ao Cashflow", dica: "Conferidos, em aberto e com data de hoje em diante" },
  { id: "barrado", titulo: "Barrado", dica: "A linha está certa, mas a data já passou ou o valor é o bruto" },
  { id: "conferir", titulo: "Conferir", dica: "Alguém precisa olhar antes de usar" },
  { id: "sem_boleto", titulo: "Sem boleto", dica: "Parcela em aberto no Alvo sem boleto ligado" },
  { id: "pago", titulo: "Pago", dica: "Já baixado no Alvo" },
];
const grupoDe = (s: SituacaoBoleto): Grupo => (s === "sem_docfin" ? "conferir" : s);
const valorDe = (p: ParcelaBoleto) => Number(p.valor_boleto ?? p.valor_parcela ?? 0);
const semAcento = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** O Cashflow busca a cada 5 minutos; passou disto, algo parou. */
const ATRASO_MAX_MS = 20 * 60_000;
const QUALQUER_DATA: Periodo = { de: null, ate: null };

const SuprimentosBoletos = () => {
  const { toast } = useToast();
  /** null = tudo o que está em aberto (sem os pagos). */
  const [grupo, setGrupo] = useState<Grupo | null>(null);
  const [busca, setBusca] = useState("");
  const [origem, setOrigem] = useState<"todas" | "nfe" | "nfse">("todas");
  const [forma, setForma] = useState<GrupoForma | "todas">("boleto");
  const [emissao, setEmissao] = useState<Periodo>(QUALQUER_DATA);
  const [vencimento, setVencimento] = useState<Periodo>(QUALQUER_DATA);
  const { data, isPending, isFetching, error, refetch } = useQuery({
    queryKey: ["boletos-painel"],
    queryFn: carregarPainelBoletos,
    refetchInterval: 5 * 60_000,
  });

  const hoje = hojeBrt();
  /** Tudo o que os filtros de texto, datas, origem e forma deixam passar; os cartões contam a partir daqui. */
  const base = useMemo(() => {
    const termo = semAcento(busca.trim());
    const digitos = busca.replace(/\D/g, "");
    return [...(data?.boletos ?? []), ...(data?.sem_boleto ?? []).filter((p) => forma === "todas" || p.grupo_forma === forma)]
      .filter((p) => (origem === "todas" || p.origem === origem) && noPeriodo(p.emissao, emissao) && venceNoPeriodo(p, vencimento))
      .filter(
        (p) =>
          !termo ||
          semAcento(`${p.fornecedor ?? ""} ${p.beneficiario ?? ""} ${p.nota ?? ""} ${p.numero_parcela ?? ""} ${p.chave_docfin ?? ""}`).includes(termo) ||
          (digitos.length >= 5 && (p.linha ?? "").includes(digitos)),
      )
      .sort((a, b) => dataDaParcela(a).localeCompare(dataDaParcela(b)) || (a.chave_docfin ?? 0) - (b.chave_docfin ?? 0) || (a.sequencia ?? 0) - (b.sequencia ?? 0));
  }, [data, busca, origem, forma, emissao, vencimento]);
  const resumo = useMemo(() => {
    const r = Object.fromEntries(GRUPOS.map((g) => [g.id, { n: 0, valor: 0 }])) as Record<Grupo, { n: number; valor: number }>;
    for (const p of base) {
      const g = r[grupoDe(p.situacao)];
      g.n += 1;
      g.valor += valorDe(p);
    }
    return r;
  }, [base]);
  const linhas = base.filter((p) => (grupo ? grupoDe(p.situacao) === grupo : p.situacao !== "pago"));
  const outrasFormas = forma === "boleto" ? (data?.sem_boleto ?? []).filter((p) => p.grupo_forma !== "boleto").length : 0;

  const temFiltro = !!(grupo || busca || origem !== "todas" || forma !== "boleto" || emissao.de || emissao.ate || vencimento.de || vencimento.ate);
  const limpar = () => {
    setGrupo(null);
    setBusca("");
    setOrigem("todas");
    setForma("boleto");
    setEmissao(QUALQUER_DATA);
    setVencimento(QUALQUER_DATA);
  };

  const entrega = data?.ultima_entrega ?? null;
  const parado = !!data && (!data.saida_ligada || !entrega || Date.parse(data.gerado_em) - Date.parse(entrega.em) > ATRASO_MAX_MS);

  const copiar = async (p: ParcelaBoleto) => {
    try {
      await navigator.clipboard.writeText(p.linha ?? "");
      toast(
        p.motivos.length
          ? { title: "Linha copiada, mas confira antes de pagar", description: p.motivos.join(" · "), variant: "destructive" }
          : { title: "Linha digitável copiada", description: `${p.fornecedor} · ${formatCurrency(p.valor_boleto)}` },
      );
    } catch {
      toast({ title: "Não foi possível copiar", variant: "destructive" });
    }
  };
  const abrirPdf = async (p: ParcelaBoleto) => {
    // A aba abre no clique (senão o navegador bloqueia) e recebe o endereço quando ele chega.
    const aba = window.open("", "_blank");
    try {
      const url = await linkAnexoNfse(p.pdf!);
      if (aba) aba.location.href = url;
      else window.location.href = url;
    } catch (e) {
      aba?.close();
      toast({ title: "Não foi possível abrir o boleto", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    }
  };

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Boletos</h1>
        <p className="text-muted-foreground">
          A linha digitável de cada parcela, o que já foi para o Cashflow e o que falta. Só leitura.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
          <span>Títulos lidos do Alvo em {formatInstanteBrt(data?.titulos_lidos_em)}</span>
          {parado ? (
            <Badge variant="outline" className="border-warning text-[10px] text-warning">
              {data && !data.saida_ligada
                ? "Envio ao Cashflow desligado"
                : `O Cashflow não busca desde ${formatInstanteBrt(entrega?.em)}`}
            </Badge>
          ) : (
            <span>
              Última busca do Cashflow em {formatInstanteBrt(entrega?.em)}
              {entrega && ` · ${entrega.quantidade} boletos`}
            </span>
          )}
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching} className="gap-1">
          {isFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Atualizar
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {GRUPOS.map((g) => (
          <button
            key={g.id}
            type="button"
            aria-pressed={grupo === g.id}
            title={g.dica}
            onClick={() => setGrupo(grupo === g.id ? null : g.id)}
            className={cn(
              "rounded-lg border bg-card p-3 text-left transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              grupo === g.id && "border-primary ring-1 ring-primary",
            )}
          >
            <span className="block text-xs text-muted-foreground">{g.titulo}</span>
            <span className="block text-lg font-semibold tabular-nums">{data ? resumo[g.id].n : "—"}</span>
            <span className="block text-xs tabular-nums text-muted-foreground">{data ? formatCurrency(resumo[g.id].valor) : "—"}</span>
          </button>
        ))}
      </div>

      {data && data.sem_leitura.length > 0 && (
        <div className="flex items-start gap-2 rounded-md border border-warning/50 p-3 text-xs">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <div>
            <p className="font-medium">PDF anexado como boleto, sem linha digitável lida:</p>
            {data.sem_leitura.map((s, i) => (
              <p key={i} className="text-muted-foreground">
                {s.fornecedor ?? "—"} · nota {s.nota ?? "—"} · {s.arquivo ?? "sem nome"} (
                {s.status === "sem_boleto" ? "não parece ser um boleto" : s.status === "falha" ? `a leitura falhou: ${s.erro ?? "sem detalhe"}` : "ainda lendo"})
              </p>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col flex-wrap gap-2 sm:flex-row">
        <Input
          placeholder="Buscar por fornecedor, nota, DocFin ou linha..."
          aria-label="Buscar por fornecedor, nota, DocFin ou linha"
          className="h-8 text-xs sm:max-w-xs"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
        <PeriodoPicker rotulo="Vencimento" valor={vencimento} onChange={setVencimento} atalhos={atalhosVencimento()} />
        <PeriodoPicker rotulo="Emissão" valor={emissao} onChange={setEmissao} atalhos={atalhosPeriodo().map((a) => (a.periodo.de ? a : { ...a, label: "Qualquer data" }))} />
        <Select value={origem} onValueChange={(v) => setOrigem(v as typeof origem)}>
          <SelectTrigger className="h-8 w-44 text-xs" aria-label="Tipo de nota">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">NF-e e NFS-e</SelectItem>
            <SelectItem value="nfe">Só NF-e (produto)</SelectItem>
            <SelectItem value="nfse">Só NFS-e (serviço)</SelectItem>
          </SelectContent>
        </Select>
        <Select value={forma} onValueChange={(v) => setForma(v as typeof forma)}>
          <SelectTrigger className="h-8 w-72 text-xs" aria-label="Forma de pagamento das parcelas sem boleto">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="boleto">Sem boleto: forma Boleto ou DDA</SelectItem>
            <SelectItem value="indefinida">Sem boleto: sem forma no Alvo</SelectItem>
            <SelectItem value="outra">Sem boleto: cartão, PIX, adiantamento</SelectItem>
            <SelectItem value="todas">Sem boleto: todas as formas</SelectItem>
          </SelectContent>
        </Select>
        {temFiltro && (
          <Button variant="ghost" size="sm" className="h-8 gap-1 text-xs" onClick={limpar}>
            <X className="h-3.5 w-3.5" /> Limpar filtros
          </Button>
        )}
      </div>
      <p className="-mt-4 text-[11px] text-muted-foreground">
        Uma linha por parcela: nota com três boletos aparece em três linhas. O filtro de vencimento considera a data do Alvo e a do boleto. "Sem boleto" são as parcelas em aberto no Alvo
        sem boleto ligado{outrasFormas > 0 && `; outras ${outrasFormas}, com outra forma de pagamento no Alvo, ficam no filtro acima`}.
        Nota ainda não lançada no Alvo não tem parcela e só aparece aqui se tiver boleto anexado.
      </p>

      <Card>
        <CardContent className="grid grid-cols-[minmax(0,1fr)] p-0">
          {isPending ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : error ? (
            <div className="py-12 text-center text-sm text-destructive">Não foi possível carregar os boletos: {error.message}</div>
          ) : linhas.length === 0 ? (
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
                  <LinhaParcela key={p.id} p={p} hoje={hoje} onCopiar={() => copiar(p)} onAbrirPdf={() => abrirPdf(p)} />
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      {data && <p className="text-right text-[11px] text-muted-foreground">{linhas.length} parcela(s) · {formatCurrency(linhas.reduce((s, p) => s + valorDe(p), 0))}</p>}
    </div>
  );
};

function LinhaParcela({ p, hoje, onCopiar, onAbrirPdf }: { p: ParcelaBoleto; hoje: string; onCopiar: () => void; onAbrirPdf: () => void }) {
  const link = linkDaNota(p);
  const parcela = textoParcela(p.numero_parcela);
  const nota = `${p.origem === "nfe" ? "NF-e" : "NFS-e"} ${p.nota ?? "—"}`;
  const venceu = p.situacao !== "pago" && !!p.vencimento_boleto && p.vencimento_boleto < hoje;
  const venceHoje = p.situacao !== "pago" && p.vencimento_boleto === hoje;
  const outroValor = p.valor_boleto != null && p.valor_parcela != null && Math.abs(Number(p.valor_boleto) - Number(p.valor_parcela)) > 0.01;
  return (
    <TableRow className={cn("align-top", p.situacao === "pago" && "text-muted-foreground")}>
      <TableCell className="min-w-52 px-2 py-2 text-xs">
        <div className="font-medium">{p.fornecedor ?? "—"}</div>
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

export default SuprimentosBoletos;
