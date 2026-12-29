/**
 * Boletos → Agenda (PLANO-NFSE NFSE-B7): quanto há para pagar em cada dia, o que já está pronto e o que falta resolver.
 * Só desenha: as regras de data e de agrupamento moram em `@/lib/boletosAgenda`.
 */
import { useState, type ReactNode } from "react";
import { ChevronRight, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatCurrency, formatDate } from "@/components/nfse/nfseFormatos";
import {
  agruparPorDia,
  diaDaConta,
  estaPronta,
  nomeCurto,
  nomeDoDia,
  parcelaDe,
  somar,
  valorCurto,
  valorDaConta,
  venceAntesDoPagamento,
  type BaseAgenda,
  type DiaAgenda,
} from "@/lib/boletosAgenda";
import type { ParcelaBoleto } from "@/services/boletosPainelService";

export const COR_PRONTO = "text-emerald-700 dark:text-emerald-300";
export const COR_FALTA = "text-amber-700 dark:text-amber-300";
const DIAS_NO_GRAFICO = 10;
const ALTURA = 128;

/** O que dizer da conta em uma frase curta. O motivo completo fica no painel ao lado. */
export function estadoDaConta(p: ParcelaBoleto): { texto: string; pronto: boolean } {
  if (p.situacao === "enviado") return { texto: "Pronto, no Cashflow", pronto: true };
  if (p.situacao === "pago") return { texto: "Pago", pronto: true };
  if (p.situacao === "sem_boleto") return { texto: "Falta o boleto", pronto: false };
  const m = p.motivos[0];
  return { texto: m ? m.charAt(0).toUpperCase() + m.slice(1) : "Conferir", pronto: false };
}

export const nomeDaNota = (p: ParcelaBoleto) => `${p.origem === "nfe" ? "NF-e" : "NFS-e"} ${p.nota ?? "—"}`;
const contas = (n: number) => `${n} ${n === 1 ? "conta" : "contas"}`;

/** Aviso de vencimento que muda o que a pessoa faz; null = nada a dizer. */
function avisoDeData(p: ParcelaBoleto): string | null {
  if (venceAntesDoPagamento(p)) return `pagamento só em ${formatDate(p.programado_para)}`;
  if (p.vencimento_diverge) return `no Alvo está ${formatDate(p.vencimento_alvo)}`;
  return null;
}

export function AgendaBoletos({
  lista,
  base,
  hoje,
  selecionada,
  onSelecionar,
  onCopiar,
}: {
  /** Contas em aberto que passaram pelos filtros. */
  lista: ParcelaBoleto[];
  base: BaseAgenda;
  hoje: string;
  selecionada: string | null;
  onSelecionar: (p: ParcelaBoleto) => void;
  onCopiar: (p: ParcelaBoleto) => void;
}) {
  const [foco, setFoco] = useState<string | null>(null);
  /** Grupos que a pessoa abriu ou fechou; os demais seguem o padrão (os dois primeiros dias abertos). */
  const [mexidos, setMexidos] = useState<Record<string, boolean>>({});

  const dias = agruparPorDia(lista, base);
  const passados = dias.filter((d) => d.dia < hoje);
  const futuros = dias.filter((d) => d.dia >= hoje);
  const noGrafico = futuros.slice(0, DIAS_NO_GRAFICO);
  const depois = futuros.slice(DIAS_NO_GRAFICO);
  const semData = lista.filter((p) => !diaDaConta(p, base));

  const vencidas = passados.flatMap((d) => d.contas).reverse();
  const comRisco = base === "programado" ? futuros.flatMap((d) => d.contas).filter(venceAntesDoPagamento) : [];

  const aberto = (id: string, padrao: boolean) => mexidos[id] ?? padrao;
  const alternar = (id: string, padrao: boolean) => setMexidos((m) => ({ ...m, [id]: !(m[id] ?? padrao) }));
  const focado = foco && noGrafico.some((d) => d.dia === foco) ? foco : null;
  const visiveis = focado ? noGrafico.filter((d) => d.dia === focado) : noGrafico;

  const total = somar(noGrafico.flatMap((d) => d.contas));
  const falta = somar(noGrafico.flatMap((d) => d.contas).filter((p) => !estaPronta(p)));
  const maior = Math.max(1, ...noGrafico.map((d) => d.total));
  const verbo = base === "programado" ? "programados para pagar" : "que vencem";
  const ultimo = noGrafico[noGrafico.length - 1];

  const grupo = (d: DiaAgenda, padrao: boolean, i: number) => (
    <Grupo
      key={d.dia}
      titulo={nomeDoDia(d.dia, hoje)}
      resumo={`${contas(d.contas.length)} · ${formatCurrency(d.total)}`}
      faltam={d.qtdFalta}
      aberto={focado ? true : aberto(d.dia, padrao)}
      onAlternar={focado ? undefined : () => alternar(d.dia, padrao)}
    >
      <TabelaContas contas={d.contas} cabecalho={i === 0} base={base} {...{ hoje, selecionada, onSelecionar, onCopiar }} />
    </Grupo>
  );

  if (lista.length === 0) return <p className="py-12 text-center text-sm text-muted-foreground">Nenhuma conta em aberto com esses filtros.</p>;

  return (
    <div className="space-y-5">
      {noGrafico.length > 0 && (
        <section aria-label="Próximos dias" className="space-y-4 rounded-xl border bg-card p-5">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <div>
              <h2 className="text-lg font-semibold leading-snug">
                {falta > 0
                  ? `Falta resolver ${formatCurrency(falta)} dos ${formatCurrency(total)} ${verbo} até ${formatDate(ultimo.dia).slice(0, 5)}`
                  : `Tudo pronto: ${formatCurrency(total)} ${verbo} até ${formatDate(ultimo.dia).slice(0, 5)}`}
              </h2>
              <p className="text-sm text-muted-foreground">Clique num dia para ver só as contas dele.</p>
            </div>
            <div className="flex gap-4 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden className="h-2.5 w-2.5 rounded-sm bg-primary" /> Pronto para pagar
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden className="h-2.5 w-2.5 rounded-sm bg-warning" /> Falta resolver
              </span>
            </div>
          </div>
          <div className="overflow-x-auto">
            <div className="grid min-w-[640px] gap-1" style={{ gridTemplateColumns: `repeat(${Math.max(noGrafico.length, 5)}, minmax(0, 1fr))` }}>
              {noGrafico.map((d) => (
                <button
                  key={d.dia}
                  type="button"
                  aria-pressed={focado === d.dia}
                  aria-label={`${nomeDoDia(d.dia, hoje)}: ${contas(d.contas.length)}, ${formatCurrency(d.total)}, ${formatCurrency(d.falta)} falta resolver`}
                  title={`${contas(d.contas.length)} · pronto ${formatCurrency(d.pronto)} · falta resolver ${formatCurrency(d.falta)}`}
                  onClick={() => setFoco(focado === d.dia ? null : d.dia)}
                  className={cn(
                    "flex flex-col items-center justify-end gap-2 rounded-lg px-1 pb-2 pt-3 transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    focado === d.dia && "bg-accent",
                    focado && focado !== d.dia && "opacity-50",
                  )}
                >
                  <span aria-hidden className="flex w-7 flex-col justify-end gap-0.5" style={{ height: ALTURA }}>
                    {d.falta > 0 && <span className="block rounded-t bg-warning" style={{ height: Math.max(3, (d.falta / maior) * ALTURA) }} />}
                    {d.pronto > 0 && <span className={cn("block bg-primary", d.falta === 0 && "rounded-t")} style={{ height: Math.max(3, (d.pronto / maior) * ALTURA) }} />}
                  </span>
                  <span className="text-center leading-tight">
                    <span className="block whitespace-nowrap text-xs font-semibold tabular-nums">{valorCurto(d.total)}</span>
                    <span className="block whitespace-nowrap text-xs tabular-nums text-muted-foreground">{nomeCurto(d.dia, hoje)}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {!focado && vencidas.length > 0 && (
        <Aviso
          titulo={`${contas(vencidas.length)} com data passada e ainda em aberto, ${formatCurrency(somar(vencidas))}.`}
          texto="Se já foram pagas, falta a baixa no Alvo."
          aberto={aberto("passadas", false)}
          onAlternar={() => alternar("passadas", false)}
        >
          <TabelaContas contas={vencidas} cabecalho base={base} mostrarDia {...{ hoje, selecionada, onSelecionar, onCopiar }} />
        </Aviso>
      )}
      {!focado && comRisco.length > 0 && (
        <Aviso
          titulo={`${contas(comRisco.length)} ${comRisco.length === 1 ? "vence" : "vencem"} antes do dia do pagamento, ${formatCurrency(somar(comRisco))}.`}
          texto="Risco de juros: antecipe ou combine com o fornecedor."
          aberto={aberto("risco", false)}
          onAlternar={() => alternar("risco", false)}
        >
          <TabelaContas contas={comRisco} cabecalho base={base} mostrarDia {...{ hoje, selecionada, onSelecionar, onCopiar }} />
        </Aviso>
      )}

      {focado && (
        <Button variant="outline" size="sm" onClick={() => setFoco(null)}>
          Mostrar todos os dias
        </Button>
      )}
      {visiveis.map((d, i) => grupo(d, i < 2, i))}
      {!focado && depois.length > 0 && (
        <Grupo
          titulo={`Depois de ${formatDate(ultimo.dia).slice(0, 5)}`}
          resumo={`${contas(depois.flatMap((d) => d.contas).length)} · ${formatCurrency(somar(depois.flatMap((d) => d.contas)))}`}
          faltam={depois.reduce((s, d) => s + d.qtdFalta, 0)}
          aberto={aberto("depois", false)}
          onAlternar={() => alternar("depois", false)}
        >
          <TabelaContas contas={depois.flatMap((d) => d.contas)} cabecalho base={base} mostrarDia {...{ hoje, selecionada, onSelecionar, onCopiar }} />
        </Grupo>
      )}
      {!focado && semData.length > 0 && (
        <Grupo titulo="Sem data" resumo={`${contas(semData.length)} · ${formatCurrency(somar(semData))}`} faltam={semData.length} aberto={aberto("semData", false)} onAlternar={() => alternar("semData", false)}>
          <TabelaContas contas={semData} cabecalho base={base} {...{ hoje, selecionada, onSelecionar, onCopiar }} />
        </Grupo>
      )}
    </div>
  );
}

function Aviso({ titulo, texto, aberto, onAlternar, children }: { titulo: string; texto: string; aberto: boolean; onAlternar: () => void; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-amber-300 dark:border-amber-900">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
        <p>
          <strong className="font-semibold">{titulo}</strong> {texto}
        </p>
        <Button
          size="sm"
          variant="outline"
          aria-expanded={aberto}
          onClick={onAlternar}
          className="border-amber-400 bg-transparent text-amber-900 hover:bg-amber-100 hover:text-amber-950 dark:border-amber-700 dark:text-amber-100 dark:hover:bg-amber-900/60 dark:hover:text-amber-50"
        >
          {aberto ? "Recolher" : "Ver contas"}
        </Button>
      </div>
      {aberto && <div className="bg-card">{children}</div>}
    </section>
  );
}

function Grupo({
  titulo,
  resumo,
  faltam,
  aberto,
  onAlternar,
  children,
}: {
  titulo: string;
  resumo: string;
  faltam: number;
  aberto: boolean;
  onAlternar?: () => void;
  children: ReactNode;
}) {
  const conteudo = (
    <>
      {onAlternar && <ChevronRight aria-hidden className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", aberto && "rotate-90")} />}
      <span className="flex-1 text-left font-semibold">{titulo}</span>
      {faltam > 0 && <span className={cn("text-xs", COR_FALTA)}>{faltam === 1 ? "falta 1" : `faltam ${faltam}`}</span>}
      <span className="min-w-44 text-right tabular-nums text-muted-foreground">{resumo}</span>
    </>
  );
  return (
    <section className="overflow-hidden rounded-xl border bg-card">
      <h2 className="text-sm">
        {onAlternar ? (
          <button
            type="button"
            aria-expanded={aberto}
            onClick={onAlternar}
            className="flex min-h-12 w-full items-center gap-3 px-4 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            {conteudo}
          </button>
        ) : (
          <span className="flex min-h-12 items-center gap-3 px-4">{conteudo}</span>
        )}
      </h2>
      {aberto && <div className="border-t">{children}</div>}
    </section>
  );
}

function Passos({ n, de }: { n: number; de: number }) {
  // Até 6 parcelas em tracinhos; acima disso o texto basta.
  return (
    <span className="inline-flex items-center gap-2">
      {de > 1 && de <= 6 && (
        <span aria-hidden className="flex gap-0.5">
          {Array.from({ length: de }, (_, i) => (
            <span key={i} className={cn("h-1.5 w-3 rounded-full", i + 1 === n ? "bg-foreground" : i + 1 < n ? "bg-muted-foreground/60" : "bg-muted-foreground/25")} />
          ))}
        </span>
      )}
      {de === 1 ? "Única" : `${n} de ${de}`}
    </span>
  );
}

function TabelaContas({
  contas: lista,
  cabecalho,
  base,
  mostrarDia = false,
  hoje,
  selecionada,
  onSelecionar,
  onCopiar,
}: {
  contas: ParcelaBoleto[];
  cabecalho: boolean;
  base: BaseAgenda;
  /** Fora do grupo de um dia só, a linha precisa dizer o dia. */
  mostrarDia?: boolean;
  hoje: string;
  selecionada: string | null;
  onSelecionar: (p: ParcelaBoleto) => void;
  onCopiar: (p: ParcelaBoleto) => void;
}) {
  const th = "px-4 py-2 text-left text-xs font-medium text-muted-foreground";
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] table-fixed text-sm">
        <colgroup>
          <col className="w-[32%]" />
          <col className="w-[14%]" />
          <col className="w-[13%]" />
          <col className="w-[16%]" />
          <col className="w-[25%]" />
        </colgroup>
        <thead className={cn(!cabecalho && "sr-only")}>
          <tr>
            <th scope="col" className={th}>Fornecedor</th>
            <th scope="col" className={cn(th, "text-right")}>Valor</th>
            <th scope="col" className={th}>Parcela</th>
            <th scope="col" className={th}>Vencimento</th>
            <th scope="col" className={th}>Boleto</th>
          </tr>
        </thead>
        <tbody>
          {lista.map((p) => {
            const estado = estadoDaConta(p);
            const parcela = parcelaDe(p.numero_parcela);
            const aviso = avisoDeData(p);
            const vencimento = p.vencimento_boleto ?? p.vencimento_alvo;
            return (
              <tr
                key={p.id}
                id={`conta-${p.id}`}
                onClick={() => onSelecionar(p)}
                className={cn("cursor-pointer border-t hover:bg-accent/40", selecionada === p.id && "bg-accent")}
              >
                <td className="px-4 py-3">
                  <button
                    type="button"
                    className="block max-w-full truncate text-left font-semibold focus-visible:outline-none focus-visible:underline"
                    title={p.fornecedor ?? undefined}
                  >
                    {p.fornecedor ?? "—"}
                  </button>
                  <span className="block truncate text-xs text-muted-foreground">
                    {nomeDaNota(p)}
                    {p.chave_docfin && ` · DocFin ${p.chave_docfin}`}
                  </span>
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">{formatCurrency(valorDaConta(p))}</td>
                <td className="px-4 py-3 text-muted-foreground">{parcela ? <Passos {...parcela} /> : "—"}</td>
                <td className="px-4 py-3 tabular-nums">
                  <span className="block">{vencimento === hoje ? "vence hoje" : formatDate(vencimento)}</span>
                  {aviso ? (
                    <span className={cn("block text-xs", COR_FALTA)}>{aviso}</span>
                  ) : (
                    mostrarDia &&
                    base === "programado" &&
                    p.programado_para && <span className="block text-xs text-muted-foreground">programado {formatDate(p.programado_para)}</span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className={cn("line-clamp-2 min-w-0 text-[13px] leading-snug", estado.pronto ? COR_PRONTO : COR_FALTA)} title={p.motivos.join(" · ") || undefined}>
                      {estado.texto}
                    </span>
                    {estaPronta(p) && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 shrink-0 gap-1.5 px-2.5 text-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          onCopiar(p);
                        }}
                        aria-label={`Copiar a linha digitável de ${p.fornecedor}`}
                      >
                        <Copy className="h-3.5 w-3.5" /> Copiar linha
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** A mesma agenda em coluna estreita, para trocar de conta com o boleto aberto ao lado. */
export function AgendaCompacta({
  lista,
  base,
  hoje,
  selecionada,
  onSelecionar,
}: {
  lista: ParcelaBoleto[];
  base: BaseAgenda;
  hoje: string;
  selecionada: string | null;
  onSelecionar: (p: ParcelaBoleto) => void;
}) {
  const dias = agruparPorDia(lista, base);
  // De hoje em diante primeiro; as datas passadas ficam no fim, da mais recente para a mais antiga.
  const ordem = [...dias.filter((d) => d.dia >= hoje), ...dias.filter((d) => d.dia < hoje).reverse()];
  return (
    <div className="space-y-4">
      {ordem.map((d) => (
        <section key={d.dia} className="space-y-1.5">
          <h2 className="px-1 text-xs font-semibold text-muted-foreground">
            {nomeDoDia(d.dia, hoje)}
            {d.dia < hoje && " · data passada"}
          </h2>
          <ul className="overflow-hidden rounded-xl border bg-card">
            {d.contas.map((p) => {
              const estado = estadoDaConta(p);
              return (
                <li key={p.id} className="border-t first:border-t-0">
                  <button
                    type="button"
                    id={`compacta-${p.id}`}
                    aria-current={selecionada === p.id || undefined}
                    onClick={() => onSelecionar(p)}
                    className={cn(
                      "flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                      selecionada === p.id && "bg-accent",
                    )}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{p.fornecedor ?? "—"}</span>
                      <span className={cn("block truncate text-xs", estado.pronto ? COR_PRONTO : COR_FALTA)}>{estado.texto}</span>
                    </span>
                    <span className="whitespace-nowrap font-semibold tabular-nums">{formatCurrency(valorDaConta(p))}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
