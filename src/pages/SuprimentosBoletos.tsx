/**
 * Suprimentos → Boletos (PLANO-NFSE NFSE-B6 e NFSE-B7). Uma linha por parcela: o boleto anexado, se já está na lista do
 * Cashflow e, quando não está, por quê; inclui as parcelas em aberto sem boleto. Só leitura.
 * Duas visões sobre os mesmos filtros: Agenda (por dia de pagamento) e Lista (a tabela completa). Clicar numa conta abre
 * o boleto ao lado.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, Loader2, RefreshCw, SlidersHorizontal, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { PeriodoPicker, atalhosPeriodo, atalhosVencimento, type Periodo } from "@/components/PeriodoPicker";
import { AgendaBoletos, AgendaCompacta } from "@/components/boletos/AgendaBoletos";
import { DetalheBoleto } from "@/components/boletos/DetalheBoleto";
import { GRUPOS, grupoDe, resumirGrupos, type Grupo } from "@/components/boletos/gruposBoletos";
import { CartoesBoletos, ListaBoletos } from "@/components/boletos/ListaBoletos";
import { useTelaLarga } from "@/components/boletos/useTelaLarga";
import { useToast } from "@/hooks/use-toast";
import { somar, type BaseAgenda } from "@/lib/boletosAgenda";
import { cn } from "@/lib/utils";
import { formatCurrency, formatInstanteBrt, hojeBrt } from "@/components/nfse/nfseFormatos";
import { linkAnexoNfse } from "@/services/nfseRecebidasService";
import {
  carregarPainelBoletos,
  dataDaParcela,
  noPeriodo,
  venceNoPeriodo,
  type GrupoForma,
  type PainelBoletos,
  type ParcelaBoleto,
} from "@/services/boletosPainelService";

const semAcento = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** O Cashflow busca a cada 5 minutos; passou disto, algo parou. */
const ATRASO_MAX_MS = 20 * 60_000;
const QUALQUER_DATA: Periodo = { de: null, ate: null };

type Visao = "agenda" | "lista";
const PREFERENCIA = "suprimentos_boletos";
/** Visão e data preferidas são da pessoa, neste navegador. */
function lerPreferencia(): { visao: Visao; por: BaseAgenda } {
  try {
    const p = JSON.parse(window.localStorage.getItem(PREFERENCIA) ?? "{}");
    return { visao: p.visao === "lista" ? "lista" : "agenda", por: p.por === "vencimento" ? "vencimento" : "programado" };
  } catch {
    return { visao: "agenda", por: "programado" };
  }
}

const SuprimentosBoletos = () => {
  const { toast } = useToast();
  const telaLarga = useTelaLarga();
  const [{ visao, por }, setPreferencia] = useState(lerPreferencia);
  /** null = tudo o que está em aberto (sem os pagos). */
  const [grupo, setGrupo] = useState<Grupo | null>(null);
  const [busca, setBusca] = useState("");
  const [origem, setOrigem] = useState<"todas" | "nfe" | "nfse">("todas");
  const [forma, setForma] = useState<GrupoForma | "todas">("boleto");
  const [emissao, setEmissao] = useState<Periodo>(QUALQUER_DATA);
  const [vencimento, setVencimento] = useState<Periodo>(QUALQUER_DATA);
  const [aberta, setAberta] = useState<string | null>(null);
  const { data, isPending, isFetching, error, refetch } = useQuery({
    queryKey: ["boletos-painel"],
    queryFn: carregarPainelBoletos,
    refetchInterval: 5 * 60_000,
  });

  const preferir = (novo: Partial<{ visao: Visao; por: BaseAgenda }>) => {
    const p = { visao, por, ...novo };
    setPreferencia(p);
    if (p.visao === "agenda" && grupo === "pago") setGrupo(null); // a agenda é só do que está em aberto
    try {
      window.localStorage.setItem(PREFERENCIA, JSON.stringify(p));
    } catch {
      // navegador sem armazenamento: vale só nesta visita
    }
  };

  const hoje = hojeBrt();
  const todas = useMemo(() => [...(data?.boletos ?? []), ...(data?.sem_boleto ?? [])], [data]);
  /** Tudo o que os filtros de texto, datas, origem e forma deixam passar; os números das situações contam a partir daqui. */
  const base = useMemo(() => {
    const termo = semAcento(busca.trim());
    const digitos = busca.replace(/\D/g, "");
    return todas
      .filter((p) => p.situacao !== "sem_boleto" || forma === "todas" || p.grupo_forma === forma)
      .filter((p) => (origem === "todas" || p.origem === origem) && noPeriodo(p.emissao, emissao) && venceNoPeriodo(p, vencimento))
      .filter(
        (p) =>
          !termo ||
          semAcento(`${p.fornecedor ?? ""} ${p.beneficiario ?? ""} ${p.nota ?? ""} ${p.numero_parcela ?? ""} ${p.chave_docfin ?? ""}`).includes(termo) ||
          (digitos.length >= 5 && (p.linha ?? "").includes(digitos)),
      )
      .sort((a, b) => dataDaParcela(a).localeCompare(dataDaParcela(b)) || (a.chave_docfin ?? 0) - (b.chave_docfin ?? 0) || (a.sequencia ?? 0) - (b.sequencia ?? 0));
  }, [todas, busca, origem, forma, emissao, vencimento]);
  const resumo = useMemo(() => resumirGrupos(base), [base]);
  const linhas = useMemo(() => base.filter((p) => (grupo ? grupoDe(p.situacao) === grupo : p.situacao !== "pago")), [base, grupo]);
  const outrasFormas = forma === "boleto" ? todas.filter((p) => p.situacao === "sem_boleto" && p.grupo_forma !== "boleto").length : 0;

  const maisFiltros = Number(origem !== "todas") + Number(forma !== "boleto");
  const temFiltro = !!(grupo || busca || maisFiltros || emissao.de || emissao.ate || vencimento.de || vencimento.ate);
  const limpar = () => {
    setGrupo(null);
    setBusca("");
    setOrigem("todas");
    setForma("boleto");
    setEmissao(QUALQUER_DATA);
    setVencimento(QUALQUER_DATA);
  };

  // ── Boleto ao lado ──
  const conta = aberta ? (todas.find((p) => p.id === aberta) ?? null) : null;
  const daNota = useMemo(
    () =>
      conta
        ? todas
            .filter((p) => p.id === conta.id || (conta.chave_acesso && p.chave_acesso === conta.chave_acesso) || (conta.chave_docfin && p.chave_docfin === conta.chave_docfin))
            .sort((a, b) => (a.sequencia ?? 99) - (b.sequencia ?? 99) || dataDaParcela(a).localeCompare(dataDaParcela(b)))
        : [],
    [todas, conta],
  );
  const dividida = !!conta && telaLarga;
  const refLado = useRef<HTMLDivElement>(null);
  const ultimaAberta = useRef<string | null>(null);
  useEffect(() => {
    if (aberta) {
      refLado.current?.scrollTo?.({ top: 0 });
      // Só ao abrir: traz a conta para a vista na coluna estreita. Trocar de conta não mexe na posição da lista.
      if (dividida && !ultimaAberta.current) {
        document.getElementById(`compacta-${aberta}`)?.scrollIntoView?.({ block: "center" });
        window.scrollTo?.({ top: 0 });
      }
    } else if (ultimaAberta.current && telaLarga) {
      document.getElementById(`conta-${ultimaAberta.current}`)?.scrollIntoView?.({ block: "center" });
    }
    ultimaAberta.current = aberta;
  }, [aberta, dividida, telaLarga]);
  useEffect(() => {
    if (!dividida) return;
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && setAberta(null);
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [dividida]);

  const selecionar = (p: ParcelaBoleto) => setAberta(p.id);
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

  const detalhe = (fechar?: () => void) =>
    conta && <DetalheBoleto p={conta} daNota={daNota} onSelecionar={selecionar} onFechar={fechar} onCopiar={copiar} onAbrirPdf={abrirPdf} mostrarPdf={telaLarga} />;

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Boletos</h1>
          <Atualizacao data={data} />
        </div>
        <div className="flex items-center gap-2">
          {dividida ? (
            <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setAberta(null)}>
              <ArrowLeft className="h-4 w-4" /> Voltar {visao === "agenda" ? "à agenda" : "à lista"}
            </Button>
          ) : (
            <div role="group" aria-label="Visão" className="flex rounded-lg border bg-card p-1">
              {(["agenda", "lista"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={visao === v}
                  onClick={() => preferir({ visao: v })}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    visao === v ? "bg-accent font-semibold text-accent-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {v === "agenda" ? "Agenda" : "Lista"}
                </button>
              ))}
            </div>
          )}
          <Button variant="outline" size="icon" className="h-9 w-9" onClick={() => refetch()} disabled={isFetching} aria-label="Atualizar" title="Atualizar">
            {isFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      {isPending ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <div className="py-16 text-center text-sm text-destructive">Não foi possível carregar os boletos: {error.message}</div>
      ) : (
        <>
          {dividida && (
            <div className="grid h-[calc(100vh-11.5rem)] min-h-[480px] grid-cols-[minmax(280px,340px)_minmax(0,1fr)] gap-4">
              <nav aria-label="Contas" className="overflow-y-auto pr-1">
                <AgendaCompacta lista={linhas} base={por} hoje={hoje} selecionada={aberta} onSelecionar={selecionar} />
              </nav>
              <div ref={refLado} className="overflow-y-auto rounded-xl border bg-card">
                {detalhe(() => setAberta(null))}
              </div>
            </div>
          )}

          {/* Fica montada por trás do boleto: ao voltar, os grupos e o dia escolhido estão como a pessoa deixou. */}
          <div className={cn("space-y-5", dividida && "hidden")}>
            {visao === "lista" && <CartoesBoletos resumo={resumo} grupo={grupo} onGrupo={setGrupo} />}

            <div className="flex flex-wrap items-center gap-2">
              <Input
                placeholder="Fornecedor, nota, DocFin ou linha"
                aria-label="Buscar por fornecedor, nota, DocFin ou linha"
                className="h-8 w-full text-xs sm:w-64"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
              />
              <PeriodoPicker rotulo="Vencimento" valor={vencimento} onChange={setVencimento} atalhos={atalhosVencimento()} />
              <PeriodoPicker rotulo="Emissão" valor={emissao} onChange={setEmissao} atalhos={atalhosPeriodo().map((a) => (a.periodo.de ? a : { ...a, label: "Qualquer data" }))} />
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" className={cn("h-8 gap-2 text-xs font-normal", maisFiltros > 0 && "border-primary")}>
                    <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground" /> Mais filtros{maisFiltros > 0 && ` (${maisFiltros})`}
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-80 space-y-3">
                  <div className="space-y-1">
                    <p className="text-xs font-medium">Tipo de nota</p>
                    <Select value={origem} onValueChange={(v) => setOrigem(v as typeof origem)}>
                      <SelectTrigger className="h-9 text-xs" aria-label="Tipo de nota">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="todas">NF-e e NFS-e</SelectItem>
                        <SelectItem value="nfe">Só NF-e (produto)</SelectItem>
                        <SelectItem value="nfse">Só NFS-e (serviço)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-medium">Contas sem boleto: forma de pagamento no Alvo</p>
                    <Select value={forma} onValueChange={(v) => setForma(v as typeof forma)}>
                      <SelectTrigger className="h-9 text-xs" aria-label="Forma de pagamento das contas sem boleto">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="boleto">Boleto ou DDA</SelectItem>
                        <SelectItem value="indefinida">Sem forma no Alvo</SelectItem>
                        <SelectItem value="outra">Cartão, PIX, adiantamento</SelectItem>
                        <SelectItem value="todas">Todas as formas</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </PopoverContent>
              </Popover>
              {temFiltro && (
                <Button variant="ghost" size="sm" className="h-8 gap-1 text-xs" onClick={limpar}>
                  <X className="h-3.5 w-3.5" /> Limpar filtros
                </Button>
              )}
            </div>

            {visao === "agenda" ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <div role="group" aria-label="Situação" className="flex flex-wrap gap-2">
                    <Etiqueta ativa={!grupo} onClick={() => setGrupo(null)} nome="Em aberto" n={base.filter((p) => p.situacao !== "pago").length} />
                    {GRUPOS.filter((g) => g.id !== "pago").map((g) => (
                      <Etiqueta key={g.id} ativa={grupo === g.id} onClick={() => setGrupo(grupo === g.id ? null : g.id)} nome={g.curto} n={resumo[g.id].n} dica={`${g.dica} · ${formatCurrency(resumo[g.id].valor)}`} />
                    ))}
                  </div>
                  <Select value={por} onValueChange={(v) => preferir({ por: v as BaseAgenda })}>
                    <SelectTrigger className="h-8 w-52 text-xs" aria-label="Organizar a agenda por">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="programado">Por data programada</SelectItem>
                      <SelectItem value="vencimento">Por vencimento</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <AgendaBoletos lista={linhas} base={por} hoje={hoje} selecionada={aberta} onSelecionar={selecionar} onCopiar={copiar} />
              </>
            ) : (
              <>
                <ListaBoletos linhas={linhas} hoje={hoje} onSelecionar={selecionar} onCopiar={copiar} onAbrirPdf={abrirPdf} />
                <p className="text-right text-xs tabular-nums text-muted-foreground">
                  {linhas.length} parcela(s) · {formatCurrency(somar(linhas))}
                </p>
              </>
            )}

            <SemLeitura itens={data.sem_leitura} />
            <p className="text-xs text-muted-foreground">
              Cada parcela é uma conta: nota com três boletos aparece três vezes. O filtro de vencimento considera a data do Alvo e a do boleto.
              {outrasFormas > 0 && ` Outras ${outrasFormas} parcelas sem boleto têm outra forma de pagamento no Alvo e ficam em Mais filtros.`} Nota ainda não
              lançada no Alvo só aparece se tiver boleto anexado.
            </p>
          </div>

          {!telaLarga && (
            <Sheet open={!!conta} onOpenChange={(v) => !v && setAberta(null)}>
              <SheetContent side="right" className="w-full overflow-y-auto p-0 pt-8 sm:max-w-xl" aria-describedby={undefined}>
                <SheetTitle className="sr-only">Boleto</SheetTitle>
                {detalhe()}
              </SheetContent>
            </Sheet>
          )}
        </>
      )}
    </div>
  );
};

/** Até quando valem os dados: a leitura do Alvo e a última busca do Cashflow. */
function Atualizacao({ data }: { data: PainelBoletos | undefined }) {
  if (!data) return <p className="text-sm text-muted-foreground">O que há para pagar, o que está pronto e o que falta.</p>;
  const entrega = data.ultima_entrega;
  const parado = !data.saida_ligada || !entrega || Date.parse(data.gerado_em) - Date.parse(entrega.em) > ATRASO_MAX_MS;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
      <span>Alvo lido em {formatInstanteBrt(data.titulos_lidos_em)}</span>
      {parado ? (
        <Badge variant="outline" className="border-warning text-xs text-warning">
          {!data.saida_ligada ? "Envio ao Cashflow desligado" : `O Cashflow não busca desde ${formatInstanteBrt(entrega?.em)}`}
        </Badge>
      ) : (
        <span>
          Cashflow buscou em {formatInstanteBrt(entrega.em)}, {entrega.quantidade} boletos
        </span>
      )}
    </div>
  );
}

function Etiqueta({ ativa, onClick, nome, n, dica }: { ativa: boolean; onClick: () => void; nome: string; n: number; dica?: string }) {
  return (
    <button
      type="button"
      aria-pressed={ativa}
      title={dica}
      onClick={onClick}
      className={cn(
        "h-8 rounded-full border px-3 text-xs font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        ativa ? "border-primary bg-accent text-accent-foreground" : "bg-card text-muted-foreground hover:text-foreground",
      )}
    >
      {nome} {n}
    </button>
  );
}

function SemLeitura({ itens }: { itens: PainelBoletos["sem_leitura"] }) {
  if (itens.length === 0) return null;
  return (
    <div className="flex items-start gap-2 rounded-md border border-warning/50 p-3 text-xs">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
      <div>
        <p className="font-medium">PDF anexado como boleto, sem linha digitável lida:</p>
        {itens.map((s, i) => (
          <p key={i} className="text-muted-foreground">
            {s.fornecedor ?? "—"} · nota {s.nota ?? "—"} · {s.arquivo ?? "sem nome"} (
            {s.status === "sem_boleto" ? "não parece ser um boleto" : s.status === "falha" ? `a leitura falhou: ${s.erro ?? "sem detalhe"}` : "ainda lendo"})
          </p>
        ))}
      </div>
    </div>
  );
}

export default SuprimentosBoletos;
