/**
 * Detalhe de uma NFS-e recebida em 6 etapas (esquema do Pedro, 20/10/2026):
 *   1 Nota fiscal · 2 Pedidos · 3 MovEstq · 4 PDF da nota · 5 PDF do boleto · 6 DocFin
 *
 * Fonte: RPC `nfse_recebida_detalhe` (NFSE-1.11), carregada quando a linha abre. Anexos: buckets privados
 * `nfse-nf-pdf` / `nfse-boleto-pdf` + RPCs `nfse_anexo_registrar` / `nfse_anexo_remover` (NFSE-1.10).
 *
 * Eixos sempre com nome (PLANO-NFSE D6): "No fisco" é o ADN; "No Alvo" são os espelhos do Alvo
 * (MovEstq em rastreio_nf, títulos em fin_parcelas_pagar) — com o horário da última leitura à vista.
 */
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type MutableRefObject, type ReactNode, type RefObject } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FileText,
  Loader2,
  Paperclip,
  PackageCheck,
  Receipt,
  RefreshCw,
  ScanLine,
  Send,
  ShoppingCart,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { getAprovacaoPedido, getStatusPedido } from "@/lib/statusPedido";
import {
  anexarPdfNfse,
  buscarDetalheNfse,
  buscarLeiturasBoleto,
  lerBoletoNfse,
  linkAnexoNfse,
  removerAnexoNfse,
  LIMITE_ANEXOS_ETAPA,
  type AnexoNfse,
  type BoletoConferidoIA,
  type DetalheNfse,
  type LeituraBoletoIA,
  type LeituraSalva,
  type NfseRecebida,
  type ParcelaDocFin,
  type PedidoCandidato,
  type PedidoVinculado,
  type TipoAnexoNfse,
} from "@/services/nfseRecebidasService";
import {
  HORARIOS_LEITURA_TITULOS,
  formatBytes,
  formatCurrency,
  formatDate,
  formatDoc,
  formatInstanteBrt,
  hojeBrt,
  textoVinculoAlvo,
} from "./nfseFormatos";
import { useTipoLanc } from "@/services/alvoTipoLancService";
import { EtapaComentarios, estadoComentarios, useComentariosNota } from "@/components/notas/EtapaComentarios";
import { ClassificacaoAlvo } from "@/components/notas/ClassificacaoAlvo";

// ════════════════════════════════════════════════════════════
// ESTADO DE CADA ETAPA
// ════════════════════════════════════════════════════════════
/** "opcional" (NFE-11): etapa que ainda não é cobrada — hoje só os anexos da NF-e; a NFS-e não usa. */
export type EstadoEtapa = "feito" | "pendente" | "atencao" | "na" | "opcional";

export const ESTADO: Record<EstadoEtapa, { rotulo: string; barra: string; chip: string; circulo: string; linha: string }> = {
  feito: {
    rotulo: "Concluída",
    barra: "bg-emerald-600",
    chip: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300",
    circulo: "border-emerald-600 bg-emerald-600 text-white",
    linha: "bg-emerald-600",
  },
  pendente: {
    rotulo: "Pendente",
    barra: "bg-amber-500",
    chip: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300",
    circulo: "border-amber-500 bg-background text-amber-700 dark:text-amber-300",
    linha: "bg-border",
  },
  atencao: {
    rotulo: "Atenção",
    barra: "bg-rose-600",
    chip: "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300",
    circulo: "border-rose-600 bg-rose-600 text-white",
    linha: "bg-border",
  },
  na: {
    rotulo: "Sem dado",
    barra: "bg-border",
    chip: "border-border bg-muted text-muted-foreground",
    circulo: "border-border bg-background text-muted-foreground",
    linha: "bg-border",
  },
  opcional: {
    rotulo: "Opcional",
    barra: "bg-border",
    chip: "border-dashed border-border bg-background text-muted-foreground",
    circulo: "border-dashed border-border bg-background text-muted-foreground",
    linha: "bg-border",
  },
};

const ESTILO_FORCA: Record<PedidoCandidato["forca"], string> = {
  1: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300",
  2: "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950/50 dark:text-sky-300",
};
const ROTULO_FORCA: Record<PedidoCandidato["forca"], string> = {
  1: "Citado na nota",
  2: "Saldo ±20%",
};

// ════════════════════════════════════════════════════════════
// PEÇAS DE LAYOUT
// ════════════════════════════════════════════════════════════
export function Campo({ label, valor, mono }: { label: string; valor: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className={cn("min-w-0 truncate text-right font-medium text-foreground", mono && "tabular-nums")}>
        {valor ?? "—"}
      </span>
    </div>
  );
}

/** "Tipo de lançamento" do MovEstq (PLANO-NFE NFE-14, cabeçalho): código + descrição do catálogo do Hub, quando há. */
export function CampoTipoLanc({ chave, codigo }: { chave: number | null | undefined; codigo: string | null | undefined }) {
  const { data } = useTipoLanc(chave ?? null);
  const desc = data?.descricao;
  return <Campo label="Tipo de lançamento" valor={codigo ? (desc ? `${codigo} · ${desc}` : codigo) : "—"} mono={!desc} />;
}

type Etiqueta = { texto: string; alerta?: boolean } | false | null | undefined | "";

/** Linha de etiquetas "a · b · c" em texto corrido: ao quebrar, o "·" fica no fim da linha, não no começo. */
export function Etiquetas({ itens }: { itens: Etiqueta[] }) {
  const lista = itens.filter(Boolean) as { texto: string; alerta?: boolean }[];
  if (lista.length === 0) return null;
  return (
    <p className="pt-0.5 text-[10px] leading-snug text-muted-foreground">
      {lista.map((e, i) => (
        <Fragment key={e.texto}>
          <span className={e.alerta ? "text-amber-700 dark:text-amber-300" : undefined}>{e.texto}</span>
          {i < lista.length - 1 && "\u00a0· "}
        </Fragment>
      ))}
    </p>
  );
}

export function Coluna({
  n,
  titulo,
  icone,
  estado,
  resumo,
  rodape,
  colRef,
  children,
}: {
  n: number;
  titulo: string;
  icone: ReactNode;
  estado: EstadoEtapa;
  resumo: string;
  rodape?: ReactNode;
  colRef: (el: HTMLElement | null) => void;
  children: ReactNode;
}) {
  const e = ESTADO[estado];
  return (
    <section
      ref={colRef}
      className="flex min-h-[300px] flex-col overflow-hidden rounded-md border border-border bg-background shadow-sm"
    >
      <div className={cn("h-1 shrink-0", e.barra)} />
      <header className="flex flex-col gap-1 border-b border-border px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-semibold",
              e.circulo,
            )}
          >
            {n}
          </span>
          <span className="text-muted-foreground">{icone}</span>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{titulo}</span>
          <span className={cn("shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium", e.chip)}>{e.rotulo}</span>
        </div>
        <p className="line-clamp-2 pl-8 text-[11px] leading-snug text-muted-foreground" title={resumo}>
          {resumo}
        </p>
      </header>
      <div className="flex flex-1 flex-col gap-1.5 p-3 text-xs">{children}</div>
      {rodape && <footer className="flex flex-wrap items-center gap-2 border-t border-border bg-muted/30 px-3 py-2">{rodape}</footer>}
    </section>
  );
}

/**
 * Largura visível da área que rola a tabela (o detalhe fica preso nela, `sticky left-0`) — ou a do próprio
 * bloco, fora de tabela. As colunas se ajustam a ela, nunca o contrário: com largura mínima por coluna, as 6
 * juntas alargavam a tabela e a página inteira passava da tela (20/10/2026).
 */
export function useLarguraVisivel(ref: RefObject<HTMLElement>) {
  const [medida, setMedida] = useState({ largura: 0, presa: false });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let rolador = el.parentElement;
    while (rolador && !/(auto|scroll)/.test(getComputedStyle(rolador).overflowX)) rolador = rolador.parentElement;
    const alvo = rolador ?? el;
    const medir = () => setMedida({ largura: alvo.clientWidth, presa: rolador !== null });
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(alvo);
    return () => ro.disconnect();
  }, [ref]);
  return medida;
}

const LARGURA_MIN_COLUNA = 230;
const VAO = 12;

/** 6 lado a lado quando cabem; senão 3 + 3, 2 + 2 + 2 ou uma embaixo da outra — sem rolagem para o lado. */
export function colunasPorLinha(largura: number) {
  if (!largura) return 3;
  const util = largura - 32; // p-4
  return [6, 3, 2].find((n) => n * LARGURA_MIN_COLUNA + (n - 1) * VAO <= util) ?? 1;
}

/** Régua das etapas (6 + Comentários, NFE-15): mostra o andamento e leva até a coluna ao clicar. */
export function Regua({ etapas, onIr }: { etapas: { titulo: string; estado: EstadoEtapa }[]; onIr: (i: number) => void }) {
  return (
    <ol className="flex items-center overflow-x-auto rounded-md border border-border bg-background px-3 py-2">
      {etapas.map((et, i) => (
        <li key={et.titulo} className="flex min-w-0 flex-1 items-center">
          <button
            type="button"
            onClick={() => onIr(i)}
            className="flex min-w-0 items-center gap-2 rounded px-1 py-0.5 text-left hover:bg-muted/60"
            title={`${i + 1}. ${et.titulo} — ${ESTADO[et.estado].rotulo}`}
          >
            <span
              className={cn(
                "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 text-[10px] font-semibold",
                ESTADO[et.estado].circulo,
              )}
            >
              {i + 1}
            </span>
            <span className="truncate text-[11px] font-medium text-foreground">{et.titulo}</span>
          </button>
          {i < etapas.length - 1 && <span className={cn("mx-2 h-0.5 min-w-4 flex-1 rounded", ESTADO[et.estado].linha)} />}
        </li>
      ))}
    </ol>
  );
}

/** Chave do MovEstq no Alvo em destaque, com cópia — é por ela que se acha o lançamento no Alvo. */
export function ChaveMovEstq({ chave }: { chave: number }) {
  const { toast } = useToast();
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(String(chave));
      toast({ title: "Chave do MovEstq copiada", description: String(chave) });
    } catch {
      toast({ title: "Não foi possível copiar", description: String(chave), variant: "destructive" });
    }
  };
  return (
    <div className="mb-1 flex items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-2">
      <div className="flex min-w-0 flex-col">
        <span className="text-[10px] text-muted-foreground">Chave do MovEstq no Alvo</span>
        <span className="text-base font-semibold tabular-nums text-foreground">{chave}</span>
      </div>
      <Button variant="ghost" size="sm" className="h-7 shrink-0 gap-1 px-2 text-[11px]" onClick={copiar} title="Copiar a chave">
        <Copy className="h-3 w-3" /> Copiar
      </Button>
    </div>
  );
}

export const emitidaHa = (dias: number) => (dias <= 0 ? "emitida hoje" : dias === 1 ? "emitida há 1 dia" : `emitida há ${dias} dias`);

export function Aviso({ children, tom = "neutro" }: { children: ReactNode; tom?: "neutro" | "atencao" }) {
  return (
    <p
      className={cn(
        "rounded border px-2 py-1.5 text-[11px] leading-snug",
        tom === "atencao"
          ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
          : "border-border bg-muted/40 text-muted-foreground",
      )}
    >
      {children}
    </p>
  );
}

// ════════════════════════════════════════════════════════════
// ETAPA 2 — SITUAÇÃO E CANDIDATO A PEDIDO
// ════════════════════════════════════════════════════════════
/**
 * Status e aprovação do pedido no espelho do Alvo (NFSE-1.11-A) — a mesma tradução da tela de Pedidos
 * (`statusPedido.ts`). A aprovação vai à parte porque a regra futura "só lança com pedido 100% aprovado" lê só ela.
 */
type EixosSituacaoPedido = Pick<
  PedidoVinculado,
  "status" | "status_local" | "status_aprovacao" | "aprovado" | "comprado" | "enviou_aprovacao" | "proximo_aprovador"
>;

export function SituacaoPedido({ p }: { p: EixosSituacaoPedido }) {
  const st = getStatusPedido(p);
  const ap = getAprovacaoPedido(p);
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className="text-[10px] text-muted-foreground">No Alvo</span>
      <Badge variant="outline" className={cn("gap-1 px-1.5 py-0 text-[10px] font-medium", st.className)} title={st.tooltip}>
        <st.Icon className={cn("h-3 w-3", st.iconAnimate && "animate-spin")} />
        {st.label}
      </Badge>
      <Badge variant="outline" className={cn("gap-1 px-1.5 py-0 text-[10px] font-medium", ap.className)} title={ap.tooltip}>
        <ap.Icon className="h-3 w-3" />
        {ap.label}
      </Badge>
    </div>
  );
}

export function CartaoCandidato({ c, destaque, espelhoDesde }: { c: PedidoCandidato; destaque?: boolean; espelhoDesde: string }) {
  const sobra = Number(c.diferenca);
  const [primeira, ...outras] = c.disputa ?? [];
  return (
    <div
      className={cn(
        "flex flex-col gap-1 rounded-md border border-dashed p-2",
        destaque ? "border-sky-300 bg-sky-50/50 dark:border-sky-800 dark:bg-sky-950/20" : "border-border",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold tabular-nums">Pedido {c.numero}</span>
        <Badge variant="outline" className={cn("px-1.5 py-0 text-[10px] font-medium", ESTILO_FORCA[c.forca])} title={c.motivo}>
          {ROTULO_FORCA[c.forca]}
        </Badge>
      </div>
      <SituacaoPedido p={c} />
      <Campo label="Pedido em" valor={formatDate(c.data_pedido)} />
      <Campo label="Valor do pedido" valor={formatCurrency(c.valor_pedido)} mono />
      <Campo label="Saldo" valor={formatCurrency(c.saldo)} mono />
      <Campo
        label="Saldo após a nota"
        valor={
          <span
            className={sobra < 0 ? "text-amber-700 dark:text-amber-300" : undefined}
            title={sobra < 0 ? "A nota passa o saldo do pedido" : "O que sobra no pedido depois desta nota"}
          >
            {formatCurrency(sobra)}
          </span>
        }
        mono
      />
      <Etiquetas
        itens={[
          c.natureza && { texto: c.natureza },
          c.nfs_ligadas > 0 && { texto: `${c.nfs_ligadas} NF(s) já ligada(s)` },
          c.so_raiz_cnpj && { texto: "CNPJ de outra filial", alerta: true },
        ]}
      />
      {primeira && (
        <p className="text-[10px] leading-snug text-amber-700 dark:text-amber-300">
          Também serve para a NF {primeira.numero} ({formatDate(primeira.data_emissao)}, {formatCurrency(primeira.valor)})
          {outras.length > 0 && ` e mais ${outras.length}`}, ainda não lançada{outras.length > 0 ? "s" : ""}.
        </p>
      )}
      {(c.vinculado_hub_a?.length ?? 0) > 0 && (
        <p className="text-[10px] leading-snug text-amber-700 dark:text-amber-300">
          Vinculado no Hub à NF {c.vinculado_hub_a!.map((h) => `${h.numero} (${formatCurrency(h.valor)})`).join(", ")}, ainda
          não lançada no Alvo — já descontado do saldo.
        </p>
      )}
      {c.saldo_nao_confirmado && (
        <p className="text-[10px] leading-snug text-amber-700 dark:text-amber-300">
          Pedido anterior a {espelhoDesde}: NFs lançadas antes disso não estão no Hub — saldo não confirmado.
        </p>
      )}
    </div>
  );
}

// ════════════════════════════════════════════════════════════
// ETAPAS 4 e 5 — ANEXO EM PDF
// ════════════════════════════════════════════════════════════
/** Onde o anexo é gravado e removido. Padrão: NFS-e; a tela de NF-e passa as RPCs dela (PLANO-NFE NFE-4). */
export type AcoesAnexo = {
  anexar: (chave: string, tipo: TipoAnexoNfse, arquivo: File) => Promise<void>;
  remover: (id: string) => Promise<void>;
  /** Nome do documento da nota no texto do botão (NFS-e: "PDF da nota"; NF-e: "DANFE"). */
  nomeNota?: string;
};
const ACOES_NFSE: AcoesAnexo = { anexar: anexarPdfNfse, remover: removerAnexoNfse };

/** "1 arquivo anexado" / "3 arquivos anexados" — resumo das etapas 4 e 5. */
export const rotuloAnexos = (n: number) => (n === 1 ? "1 arquivo anexado" : `${n} arquivos anexados`);

/**
 * NFE-19 — vários arquivos na mesma etapa (até LIMITE_ANEXOS_ETAPA): lista com Abrir/Remover e "Anexar mais"
 * (aceita vários de uma vez, arrastando ou escolhendo). O banco recusa o 6º e o mesmo arquivo duas vezes.
 */
export function AreaAnexos({
  chave,
  tipo,
  anexos,
  onMudou,
  acoes = ACOES_NFSE,
}: {
  chave: string;
  tipo: TipoAnexoNfse;
  anexos: AnexoNfse[];
  onMudou: () => void;
  acoes?: AcoesAnexo;
}) {
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [progresso, setProgresso] = useState<{ atual: number; total: number } | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const [aRemover, setARemover] = useState<AnexoNfse | null>(null);
  const nomeTipo = tipo === "nf" ? (acoes.nomeNota ?? "PDF da nota") : "PDF do boleto";
  const vagas = Math.max(0, LIMITE_ANEXOS_ETAPA - anexos.length);
  const enviando = progresso !== null;

  const enviar = async (lista: FileList | File[] | null | undefined) => {
    const arquivos = Array.from(lista ?? []);
    if (input.current) input.current.value = "";
    if (arquivos.length === 0) return;
    if (vagas === 0) {
      toast({
        title: `Limite de ${LIMITE_ANEXOS_ETAPA} arquivos nesta etapa`,
        description: "Remova um para anexar outro.",
        variant: "destructive",
      });
      return;
    }
    const aceitos = arquivos.slice(0, vagas);
    const deFora = arquivos.length - aceitos.length;
    const falhas: string[] = [];
    let ok = 0;
    try {
      for (let i = 0; i < aceitos.length; i++) {
        setProgresso({ atual: i + 1, total: aceitos.length });
        try {
          await acoes.anexar(chave, tipo, aceitos[i]);
          ok++;
        } catch (e) {
          falhas.push(`${aceitos[i].name}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    } finally {
      setProgresso(null);
    }
    if (ok > 0) onMudou();
    // Um aviso só (o Toaster mostra um por vez): o que entrou, o que falhou e o que ficou de fora pelo limite.
    const partes = [
      ...falhas,
      deFora > 0 ? `${deFora} arquivo(s) ficaram de fora: o limite é ${LIMITE_ANEXOS_ETAPA} por etapa.` : "",
    ].filter(Boolean);
    toast({
      title:
        ok === 0
          ? "Não foi possível anexar"
          : ok === 1
            ? `${nomeTipo} anexado`
            : `${ok} arquivos anexados`,
      description: partes.length ? partes.join(" · ") : ok === 1 ? aceitos.find(Boolean)?.name : undefined,
      variant: ok === 0 || partes.length > 0 ? "destructive" : undefined,
    });
  };

  const abrir = async (anexo: AnexoNfse) => {
    try {
      window.open(await linkAnexoNfse(anexo), "_blank", "noopener,noreferrer");
    } catch (e) {
      toast({ title: "Não foi possível abrir", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    }
  };

  const remover = async () => {
    const anexo = aRemover;
    setARemover(null);
    if (!anexo) return;
    try {
      await acoes.remover(anexo.id);
      toast({ title: "Arquivo removido", description: anexo.nome_original });
      onMudou();
    } catch (e) {
      toast({ title: "Não foi possível remover", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    }
  };

  const soltar = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      if (vagas > 0) setArrastando(true);
    },
    onDragLeave: () => setArrastando(false),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setArrastando(false);
      enviar(e.dataTransfer.files);
    },
  };

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        aria-label={`Escolher ${nomeTipo}`}
        onChange={(e) => enviar(e.target.files)}
      />
      {anexos.length > 0 && (
        <ul className="flex flex-col gap-1.5" aria-label={`Arquivos: ${nomeTipo}`}>
          {anexos.map((anexo) => (
            <li key={anexo.id} className="flex items-start gap-2 rounded-md border border-border bg-muted/30 p-2">
              <FileText className="mt-0.5 h-5 w-5 shrink-0 text-rose-700 dark:text-rose-300" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium" title={anexo.nome_original}>
                  {anexo.nome_original}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {formatBytes(anexo.tamanho_bytes)} · {formatInstanteBrt(anexo.enviado_em)}
                  {anexo.enviado_por ? ` · ${anexo.enviado_por}` : ""}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  title="Abrir"
                  aria-label={`Abrir ${anexo.nome_original}`}
                  onClick={() => abrir(anexo)}
                >
                  <Eye className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground"
                  title="Remover"
                  aria-label={`Remover ${anexo.nome_original}`}
                  onClick={() => setARemover(anexo)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {vagas === 0 ? (
        <p className="text-[11px] text-muted-foreground">
          Limite de {LIMITE_ANEXOS_ETAPA} arquivos atingido. Remova um para anexar outro.
        </p>
      ) : anexos.length === 0 ? (
        <button
          type="button"
          disabled={enviando}
          onClick={() => input.current?.click()}
          {...soltar}
          className={cn(
            "flex flex-1 flex-col items-center justify-center gap-1.5 rounded-md border-2 border-dashed px-3 py-6 text-center transition-colors",
            arrastando ? "border-primary bg-primary/5" : "border-border hover:border-muted-foreground/40 hover:bg-muted/40",
          )}
        >
          {enviando ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : (
            <Upload className="h-5 w-5 text-muted-foreground" />
          )}
          <span className="text-xs font-medium text-foreground">
            {enviando ? `Enviando ${progresso!.atual} de ${progresso!.total}...` : `Anexar ${nomeTipo}`}
          </span>
          <span className="text-[11px] text-muted-foreground">
            Arraste ou clique · PDF até 10 MB · até {LIMITE_ANEXOS_ETAPA} arquivos
          </span>
        </button>
      ) : (
        <button
          type="button"
          disabled={enviando}
          onClick={() => input.current?.click()}
          {...soltar}
          className={cn(
            "flex items-center justify-center gap-1.5 rounded-md border border-dashed px-3 py-2 text-xs transition-colors",
            arrastando ? "border-primary bg-primary/5" : "border-border text-muted-foreground hover:border-muted-foreground/40 hover:bg-muted/40",
          )}
        >
          {enviando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
          {enviando
            ? `Enviando ${progresso!.atual} de ${progresso!.total}...`
            : `Anexar mais (${anexos.length} de ${LIMITE_ANEXOS_ETAPA})`}
        </button>
      )}

      <AlertDialog open={aRemover !== null} onOpenChange={(aberto) => !aberto && setARemover(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover o arquivo?</AlertDialogTitle>
            <AlertDialogDescription>
              {aRemover?.nome_original} sai desta nota. O arquivo fica guardado no histórico do Hub.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={remover}>Remover</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// ════════════════════════════════════════════════════════════
// ETAPA 5 — LINHA DIGITÁVEL DO BOLETO (NFSE-B1: lida sozinha ao anexar e guardada em boleto_leitura)
// ════════════════════════════════════════════════════════════
const ROTULO_BENEFICIARIO: Record<BoletoConferidoIA["confere"]["beneficiario"], { texto: string; ok: boolean | null }> = {
  igual_prestador: { texto: "Beneficiário = prestador", ok: true },
  mesma_raiz: { texto: "Beneficiário: mesma raiz do prestador", ok: true },
  diferente: { texto: "Beneficiário DIFERENTE do prestador", ok: false },
  sem_dado: { texto: "Beneficiário sem conferência", ok: null },
};

function Selo({ ok, children }: { ok: boolean | null; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium",
        ok === true && ESTADO.feito.chip,
        ok === false && ESTADO.atencao.chip,
        ok === null && ESTADO.na.chip,
      )}
    >
      {ok === true ? <CheckCircle2 className="h-3 w-3" /> : ok === false ? <XCircle className="h-3 w-3" /> : null}
      {children}
    </span>
  );
}

function CartaoBoletoLido({ b, indice, total }: { b: BoletoConferidoIA; indice: number; total: number }) {
  const { toast } = useToast();
  const c = b.conferencia;
  const linha = c.linha_formatada ?? b.lido.linha_digitavel;
  const benef = ROTULO_BENEFICIARIO[b.confere.beneficiario];
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(c.linha || linha);
      toast({ title: "Linha digitável copiada" });
    } catch {
      toast({ title: "Não foi possível copiar", variant: "destructive" });
    }
  };
  return (
    <div
      className={cn(
        "flex flex-col gap-1.5 rounded-md border p-2",
        b.perfeita ? "border-emerald-300 dark:border-emerald-800" : "border-rose-300 dark:border-rose-800",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold">
          {total > 1 ? `Boleto ${indice + 1} de ${total}` : "Boleto"}
          {c.banco ? ` · banco ${c.banco}` : ""}
        </span>
        <Selo ok={b.perfeita}>{b.perfeita ? "Linha perfeita" : "Revisar"}</Selo>
      </div>
      <div className="flex items-start gap-1">
        <code className="min-w-0 flex-1 break-all rounded bg-muted/50 px-1.5 py-1 font-mono text-[11px] leading-relaxed">{linha}</code>
        <Button variant="ghost" size="sm" className="h-6 shrink-0 px-1.5" onClick={copiar} title="Copiar a linha digitável">
          <Copy className="h-3 w-3" />
        </Button>
      </div>
      <div className="flex flex-wrap gap-1">
        <Selo ok={c.valida}>{c.valida ? "Dígitos verificadores ok" : "Dígito verificador falhou"}</Selo>
        <Selo ok={b.confere.valor}>Valor {formatCurrency(c.valor)}</Selo>
        {c.tipo === "bancario" && <Selo ok={b.confere.vencimento}>Vence {formatDate(c.vencimento)}</Selo>}
        <Selo ok={b.confere.pagador_pf}>Pagador P&amp;F</Selo>
        <Selo ok={benef.ok}>{benef.texto}</Selo>
      </div>
      {c.erros.length > 0 && <p className="text-[10px] text-rose-700 dark:text-rose-300">{c.erros.join(" · ")}</p>}
      {b.perfeita && (b.confere.pagador_pf !== true || benef.ok !== true) && (
        <p className="text-[10px] text-amber-700 dark:text-amber-300">
          A linha está certa, mas confira antes de pagar: {[
            benef.ok === false ? "o beneficiário não é o fornecedor da nota" : benef.ok === null ? "o beneficiário não pôde ser conferido" : null,
            b.confere.pagador_pf === false ? "o pagador não é a P&F" : b.confere.pagador_pf === null ? "o pagador não pôde ser conferido" : null,
          ].filter(Boolean).join(" e ")}.
        </p>
      )}
      {!b.lido.linha_legivel && <p className="text-[10px] text-rose-700 dark:text-rose-300">A IA marcou dígito ilegível.</p>}
      <div className="text-[10px] leading-snug text-muted-foreground">
        {b.lido.beneficiario_nome ?? "—"} · {formatDoc(b.lido.beneficiario_cnpj)}
        {b.lido.numero_documento ? ` · doc. ${b.lido.numero_documento}` : ""}
        {b.lido.nosso_numero ? ` · nosso nº ${b.lido.nosso_numero}` : ""}
        {b.confere.valor === false && ` · impresso ${formatCurrency(b.lido.valor_documento)}`}
        {b.confere.vencimento === false && ` · vencimento impresso ${formatDate(b.lido.vencimento)}`}
      </div>
    </div>
  );
}

/** Boleto recém-anexado: por quanto tempo esperar a leitura automática antes de oferecer o botão. */
const ESPERA_LEITURA_MS = 3 * 60_000;
const INTERVALO_LEITURA_MS = 4_000;

function lendoAgora(anexo: AnexoNfse, salva: LeituraSalva | undefined) {
  if (salva) return salva.status === "lendo" || salva.status === "pendente";
  return Date.now() - Date.parse(anexo.enviado_em) < ESPERA_LEITURA_MS;
}

function ResultadoLeitura({ origem, leitura, rodape }: { origem: string; leitura: LeituraBoletoIA; rodape: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-[11px] text-muted-foreground">
        <span className="font-medium text-foreground">{origem}</span> ·{" "}
        {leitura.boletos.length === 0
          ? "nenhuma linha digitável encontrada"
          : `${leitura.boletos.length} boleto(s) · ${leitura.todas_perfeitas ? "todas as linhas perfeitas" : "revisar"}`}
      </p>
      {leitura.boletos.map((b, i) => (
        <CartaoBoletoLido key={b.conferencia.linha || i} b={b} indice={i} total={leitura.boletos.length} />
      ))}
      <p className="text-[10px] text-muted-foreground">{rodape}</p>
    </div>
  );
}

/**
 * Linha digitável dos boletos da nota (NFSE-B1): a leitura acontece sozinha quando o boleto é anexado e fica guardada;
 * aqui aparece o que foi lido, com "Ler de novo". Sem `chave` (ou se a consulta falhar), sobra o botão de ler.
 * "Testar outro PDF" lê um arquivo qualquer e não salva nada.
 */
export function LeituraBoleto({
  anexos,
  leitor = lerBoletoNfse,
  chave,
  origem = "nfse",
  buscar = buscarLeiturasBoleto,
}: {
  /** NFE-19: uma leitura por boleto anexado. */
  anexos: AnexoNfse[];
  /** Padrão: NFS-e; a tela de NF-e passa o leitor dela (o mesmo Edge, com origem 'nfe'). */
  leitor?: (entrada: { anexo: AnexoNfse } | { arquivo: File }) => Promise<LeituraBoletoIA>;
  /** Chave de acesso da nota, para trazer as leituras guardadas. */
  chave?: string;
  origem?: "nfse" | "nfe";
  buscar?: (origem: "nfse" | "nfe", chave: string) => Promise<LeituraSalva[]>;
}) {
  const input = useRef<HTMLInputElement>(null);
  /** id do anexo sendo lido pelo botão, ou "teste" (PDF avulso). */
  const [lendo, setLendo] = useState<string | null>(null);
  /** null = sem informação (carregando, sem chave ou consulta falhou). */
  const [salvas, setSalvas] = useState<LeituraSalva[] | null>(null);
  const [carregando, setCarregando] = useState(!!chave && anexos.length > 0);
  const [resultado, setResultado] = useState<{ origem: string; leitura: LeituraBoletoIA } | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  // Traz as leituras guardadas e, enquanto houver boleto sendo lido, volta a perguntar a cada poucos segundos.
  const ids = anexos.map((a) => a.id).join(",");
  const anexosRef = useRef(anexos);
  anexosRef.current = anexos;
  useEffect(() => {
    if (!chave || !ids) {
      setSalvas(null);
      setCarregando(false);
      return;
    }
    let vivo = true;
    let espera: ReturnType<typeof setTimeout> | undefined;
    const inicio = Date.now();
    const carregar = async () => {
      try {
        const lista = await buscar(origem, chave);
        if (!vivo) return;
        setSalvas(lista);
        const falta = anexosRef.current.some((a) => lendoAgora(a, lista.find((s) => s.anexo_id === a.id)));
        if (falta && Date.now() - inicio < ESPERA_LEITURA_MS) espera = setTimeout(carregar, INTERVALO_LEITURA_MS);
      } catch {
        if (vivo) setSalvas(null);
      } finally {
        if (vivo) setCarregando(false);
      }
    };
    setCarregando(true);
    carregar();
    return () => {
      vivo = false;
      clearTimeout(espera);
    };
  }, [buscar, chave, ids, origem]);

  const ler = async (entrada: { anexo: AnexoNfse } | { arquivo: File }) => {
    const anexo = "anexo" in entrada ? entrada.anexo : null;
    setLendo(anexo?.id ?? "teste");
    setErro(null);
    setResultado(null);
    try {
      const leitura = await leitor(entrada);
      if (anexo && chave) {
        const nova: LeituraSalva = {
          anexo_id: anexo.id,
          status: leitura.boletos.length > 0 ? "lida" : "sem_boleto",
          lido_em: new Date().toISOString(),
          lido_por: "botao",
          tentativas: 1,
          ultimo_erro: null,
          leitura,
        };
        setSalvas((antes) => [...(antes ?? []).filter((s) => s.anexo_id !== anexo.id), nova]);
      } else {
        setResultado({ origem: anexo?.nome_original ?? (entrada as { arquivo: File }).arquivo.name, leitura });
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setLendo(null);
      if (input.current) input.current.value = "";
    }
  };

  const sufixo = (anexo: AnexoNfse) => (anexos.length > 1 ? ` · ${anexo.nome_original}` : "");
  const situacoes = anexos.map((anexo) => {
    const salva = salvas?.find((s) => s.anexo_id === anexo.id);
    return { anexo, salva, automatica: lendo !== anexo.id && salvas !== null && lendoAgora(anexo, salva) };
  });

  return (
    <div className="flex flex-col gap-2 border-t border-dashed border-border pt-2">
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) ler({ arquivo: f });
        }}
      />
      {situacoes.map(({ anexo, salva }) =>
        salva?.leitura ? (
          <ResultadoLeitura
            key={anexo.id}
            origem={anexo.nome_original}
            leitura={salva.leitura}
            rodape={`Leitura ${salva.lido_por === "botao" ? "pelo botão" : "automática"}, guardada em ${formatInstanteBrt(salva.lido_em)}`}
          />
        ) : null,
      )}
      {situacoes.map(({ anexo, salva }) =>
        salva?.status === "falha" ? (
          <Aviso key={anexo.id} tom="atencao">
            A leitura automática falhou{sufixo(anexo)}: {salva.ultimo_erro ?? "sem detalhe"}.{" "}
            {salva.tentativas < 5 ? "O Hub tenta de novo sozinho." : "Use o botão para tentar de novo."}
          </Aviso>
        ) : null,
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {!carregando &&
          situacoes
            .filter((s) => !s.automatica)
            .map(({ anexo, salva }) => {
              const relendo = !!salva?.leitura;
              return (
                <Button
                  key={anexo.id}
                  size="sm"
                  variant={relendo ? "outline" : "default"}
                  className="h-7 max-w-full gap-1 text-xs"
                  disabled={lendo !== null}
                  title={anexo.nome_original}
                  onClick={() => ler({ anexo })}
                >
                  {lendo === anexo.id ? <Loader2 className="h-3 w-3 shrink-0 animate-spin" /> : <ScanLine className="h-3 w-3 shrink-0" />}
                  <span className="truncate">
                    {relendo ? "Ler de novo" : "Ler linha digitável"}
                    {sufixo(anexo)}
                  </span>
                </Button>
              );
            })}
        <Button
          variant="ghost"
          size="sm"
          className="h-7 gap-1 text-[11px] text-muted-foreground"
          disabled={lendo !== null}
          onClick={() => input.current?.click()}
          title="Lê um PDF qualquer sem anexar à nota"
        >
          {lendo === "teste" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />} Testar outro PDF (não salva)
        </Button>
      </div>
      {(lendo || situacoes.some((s) => s.automatica)) && (
        <p className="text-[11px] text-muted-foreground">Lendo a linha digitável e conferindo os dígitos… leva alguns segundos.</p>
      )}
      {erro && <Aviso tom="atencao">Leitura falhou: {erro}</Aviso>}
      {resultado && (
        <ResultadoLeitura
          origem={resultado.origem}
          leitura={resultado.leitura}
          rodape={
            <>
              Teste — nada foi salvo. {resultado.leitura.uso.modelo_usado ?? resultado.leitura.uso.modelo_solicitado} ·{" "}
              {resultado.leitura.uso.input_tokens ?? "?"}+{resultado.leitura.uso.output_tokens ?? "?"} tokens ·{" "}
              {(resultado.leitura.uso.duracao_ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s
            </>
          }
        />
      )}
    </div>
  );
}

// ════════════════════════════════════════════════════════════
// ETAPA 6 — PARCELA DO DOCFIN
// ════════════════════════════════════════════════════════════
const ROTULO_CLASSE: Record<string, { rotulo: string; estilo: string }> = {
  pago: { rotulo: "Pago", estilo: ESTADO.feito.chip },
  quitado_adto: { rotulo: "Quitado por adiantamento", estilo: ESTADO.feito.chip },
  baixa_sem_mov: { rotulo: "Baixado sem movimento bancário", estilo: ESTADO.na.chip },
  agrupado: { rotulo: "Agrupado em fatura", estilo: ESTADO.na.chip },
  aberto: { rotulo: "Em aberto", estilo: ESTADO.pendente.chip },
};

export function parcelaPaga(p: ParcelaDocFin) {
  return p.classe_pagamento === "pago" || p.classe_pagamento === "quitado_adto";
}

export function parcelaVencida(p: ParcelaDocFin, hoje: string) {
  const limite = p.data_prorrogacao || p.data_vencimento;
  return !parcelaPaga(p) && p.classe_pagamento === "aberto" && !!limite && limite < hoje;
}

export function LinhaParcela({ p, total, hoje }: { p: ParcelaDocFin; total: number; hoje: string }) {
  const classe = ROTULO_CLASSE[p.classe_pagamento ?? ""] ?? { rotulo: p.situacao ?? "—", estilo: ESTADO.na.chip };
  const vencida = parcelaVencida(p, hoje);
  return (
    <div className="flex flex-col gap-1 rounded-md border border-border p-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold">
          Parcela {p.sequencia ?? "?"}
          {total > 1 ? `/${total}` : ""}
        </span>
        <span className={cn("rounded border px-1.5 py-0.5 text-[10px] font-medium", vencida ? ESTADO.atencao.chip : classe.estilo)}>
          {vencida ? "Vencida" : classe.rotulo}
        </span>
      </div>
      <Campo label="Valor" valor={formatCurrency(p.valor_original)} mono />
      <Campo label="Vencimento" valor={formatDate(p.data_vencimento)} />
      {p.data_prorrogacao && p.data_prorrogacao !== p.data_vencimento && (
        <Campo label="Prorrogação" valor={formatDate(p.data_prorrogacao)} />
      )}
      {p.data_pagamento && <Campo label="Pagamento" valor={formatDate(p.data_pagamento)} />}
      {!!p.valor_pago && p.valor_pago !== p.valor_original && <Campo label="Valor pago" valor={formatCurrency(p.valor_pago)} mono />}
      {(!!p.valor_juros || !!p.valor_multa) && (
        <Campo label="Juros + multa" valor={formatCurrency((p.valor_juros ?? 0) + (p.valor_multa ?? 0))} mono />
      )}
      {p.tipo_cobranca && <Campo label="Cobrança" valor={p.tipo_cobranca} />}
    </div>
  );
}

// ════════════════════════════════════════════════════════════
// COMPONENTE
// ════════════════════════════════════════════════════════════
export function NfseDetalheEtapas({
  nota,
  carregandoXml,
  onVerXml,
  onBaixarXml,
}: {
  nota: NfseRecebida;
  carregandoXml: boolean;
  onVerXml: () => void;
  onBaixarXml: () => void;
}) {
  const queryClient = useQueryClient();
  const colunas = useRef<(HTMLElement | null)[]>([]);
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["nfse-detalhe", nota.chave_acesso],
    queryFn: () => buscarDetalheNfse(nota.chave_acesso),
    staleTime: 30_000,
  });
  const atualizar = () => queryClient.invalidateQueries({ queryKey: ["nfse-detalhe", nota.chave_acesso] });

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 p-6 text-xs text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Carregando as etapas da nota...
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="flex items-center gap-3 p-6 text-xs">
        <AlertTriangle className="h-4 w-4 text-rose-600" />
        <span>{error instanceof Error ? error.message : "Nota não encontrada."}</span>
        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => refetch()}>
          Tentar de novo
        </Button>
      </div>
    );
  }

  return <Etapas d={data} carregandoXml={carregandoXml} onVerXml={onVerXml} onBaixarXml={onBaixarXml} onAtualizar={atualizar} atualizando={isFetching} colunas={colunas} />;
}

function Etapas({
  d,
  carregandoXml,
  onVerXml,
  onBaixarXml,
  onAtualizar,
  atualizando,
  colunas,
}: {
  d: DetalheNfse;
  carregandoXml: boolean;
  onVerXml: () => void;
  onBaixarXml: () => void;
  onAtualizar: () => void;
  atualizando: boolean;
  colunas: MutableRefObject<(HTMLElement | null)[]>;
}) {
  const raiz = useRef<HTMLDivElement>(null);
  const visivel = useLarguraVisivel(raiz);
  const porLinha = colunasPorLinha(visivel.largura);
  const n = d.nota;
  const hoje = hojeBrt();
  const espelhoDesde = formatDate(d.meta.alvo_espelho_desde);
  const vinculados = d.pedidos.vinculados ?? [];
  const candidatos = d.pedidos.candidatos ?? [];
  const lancada =
    n.situacao_alvo === "lancada_nfse" ||
    n.situacao_alvo === "lancada_outra_especie" ||
    n.situacao_alvo === "lancada_sem_titulo";
  const semDado = n.situacao_alvo === "sem_dado_alvo";
  // Título achado por outro caminho que não o número da nota no mesmo CNPJ: número citado na nota (NFSE-1.2-B, ex.:
  // fatura da Microsoft lançada como DIV), outra filial do prestador ou número sem o prefixo do ano (NFSE-1.18)
  const textoVinculo = textoVinculoAlvo(n);
  const avisoVinculo = textoVinculo ? <Aviso>{textoVinculo}</Aviso> : null;
  const anexosNf = d.anexos.filter((a) => a.tipo === "nf");
  const anexosBoleto = d.anexos.filter((a) => a.tipo === "boleto");
  const parcelas = d.docfin.parcelas ?? [];
  const pagas = parcelas.filter(parcelaPaga).length;
  const vencidas = parcelas.filter((p) => parcelaVencida(p, hoje)).length;
  const proxima = parcelas.filter((p) => !parcelaPaga(p)).sort((a, b) => (a.data_vencimento ?? "").localeCompare(b.data_vencimento ?? ""))[0];
  const nComentarios = useComentariosNota("nfse", n.chave_acesso).data?.length ?? 0;

  // ── estado de cada etapa ──
  const e1: EstadoEtapa = n.situacao_fisco === "normal" ? "feito" : "atencao";
  const e2: EstadoEtapa = vinculados.length > 0 ? "feito" : candidatos.length > 0 ? "pendente" : semDado ? "na" : "atencao";
  const e3: EstadoEtapa = lancada ? "feito" : semDado ? "na" : n.situacao_fisco !== "normal" ? "na" : "pendente";
  const e4: EstadoEtapa = anexosNf.length > 0 ? "feito" : "pendente";
  const e5: EstadoEtapa = anexosBoleto.length > 0 ? "feito" : "pendente";
  const e6: EstadoEtapa =
    parcelas.length === 0 ? (semDado ? "na" : "pendente") : vencidas > 0 ? "atencao" : pagas === parcelas.length ? "feito" : "pendente";

  const regua = [
    { titulo: "Nota fiscal", estado: e1 },
    { titulo: "Pedidos", estado: e2 },
    { titulo: "MovEstq", estado: e3 },
    { titulo: "PDF da nota", estado: e4 },
    { titulo: "PDF do boleto", estado: e5 },
    { titulo: "DocFin", estado: e6 },
    // NFE-15: etapa 7 — comentários dos usuários (largura toda, abaixo das 6)
    { titulo: nComentarios ? `Comentários (${nComentarios})` : "Comentários", estado: estadoComentarios(nComentarios) },
  ];
  const ir = (i: number) => colunas.current[i]?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
  const ref = (i: number) => (el: HTMLElement | null) => {
    colunas.current[i] = el;
  };
  const issRetido = n.iss_retido === "2" ? "Sim" : n.iss_retido === "1" ? "Não" : null;

  // minmax(0, 1fr) em tudo: nada aqui dentro empurra a largura da tabela.
  return (
    <div
      ref={raiz}
      className={cn("grid grid-cols-[minmax(0,1fr)] gap-3 bg-muted/40 p-4", visivel.presa && "sticky left-0")}
      style={visivel.presa && visivel.largura ? { width: visivel.largura } : undefined}
    >
      <Regua etapas={regua} onIr={ir} />

      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${porLinha}, minmax(0, 1fr))` }}>
        {/* 1 — NOTA FISCAL */}
        <Coluna
          n={1}
          titulo="Nota fiscal"
          icone={<FileText className="h-4 w-4" />}
          estado={e1}
          resumo={`NFS-e ${n.numero ?? "—"} · ${n.situacao_fisco === "normal" ? "normal no fisco" : n.situacao_fisco === "cancelada" ? "cancelada no fisco" : "substituída no fisco"}`}
          colRef={ref(0)}
          rodape={
            <>
              <Button variant="outline" size="sm" className="h-7 gap-1 text-xs" disabled={carregandoXml} onClick={onVerXml}>
                {carregandoXml ? <Loader2 className="h-3 w-3 animate-spin" /> : <Eye className="h-3 w-3" />} Ver XML
              </Button>
              <Button variant="outline" size="sm" className="h-7 gap-1 text-xs" disabled={carregandoXml} onClick={onBaixarXml}>
                <Download className="h-3 w-3" /> Baixar XML
              </Button>
            </>
          }
        >
          <p className="line-clamp-2 font-medium text-foreground" title={n.prestador_nome ?? ""}>
            {n.prestador_nome ?? "—"}
          </p>
          <Campo label="CNPJ/CPF" valor={formatDoc(n.prestador_doc)} mono />
          <Campo label="Emissão" valor={formatDate(n.data_emissao)} />
          <Campo label="Competência" valor={formatDate(n.competencia)} />
          <Campo label="Município" valor={n.municipio_emissor} />
          <Campo label="V. serviço" valor={formatCurrency(n.valor_servico)} mono />
          <Campo label="V. líquido" valor={formatCurrency(n.valor_liquido)} mono />
          {issRetido && <Campo label="ISS retido" valor={issRetido} />}
          {n.codigo_servico && <Campo label="Cód. serviço" valor={n.codigo_servico} mono />}
          {n.descricao_servico && (
            <p className="mt-1 line-clamp-4 text-[11px] leading-snug text-muted-foreground" title={n.descricao_servico}>
              {n.descricao_servico}
            </p>
          )}
          {n.situacao_fisco !== "normal" && (
            <Aviso tom="atencao">
              {n.situacao_fisco === "cancelada" ? "Cancelada" : "Substituída"} no fisco
              {n.cancelada_em ? ` em ${formatInstanteBrt(n.cancelada_em)}` : ""}.
              {lancada ? " Atenção: está lançada no Alvo." : ""}
            </Aviso>
          )}
        </Coluna>

        {/* 2 — PEDIDOS */}
        <Coluna
          n={2}
          titulo="Pedidos"
          icone={<ShoppingCart className="h-4 w-4" />}
          estado={e2}
          resumo={
            vinculados.length > 0
              ? `Ligada no MovEstq a ${vinculados.length === 1 ? "1 pedido" : `${vinculados.length} pedidos`}`
              : candidatos.length > 0
                ? `${candidatos.length} candidato${candidatos.length > 1 ? "s" : ""} encontrado${candidatos.length > 1 ? "s" : ""}`
                : "Nenhum pedido encontrado"
          }
          colRef={ref(1)}
        >
          {vinculados.length > 0 ? (
            vinculados.map((p) => (
              <div key={p.numero} className="flex flex-col gap-1 rounded-md border border-emerald-200 bg-emerald-50/40 p-2 dark:border-emerald-900 dark:bg-emerald-950/20">
                <span className="text-xs font-semibold tabular-nums">Pedido {p.numero}</span>
                {p.no_hub && <SituacaoPedido p={p} />}
                <Campo label="Pedido em" valor={formatDate(p.data_pedido)} />
                <Campo label="Valor do pedido" valor={formatCurrency(p.valor_pedido)} mono />
                <Campo label="Nesta nota" valor={formatCurrency(p.valor_na_nf)} mono />
                <Etiquetas
                  itens={[
                    p.natureza && { texto: p.natureza },
                    !p.no_hub && { texto: "pedido fora do Hub — sem status e aprovação", alerta: true },
                  ]}
                />
              </div>
            ))
          ) : candidatos.length > 0 ? (
            <>
              {lancada && <Aviso>Lançada no Alvo sem pedido. Estes pedidos poderiam ser desta nota:</Aviso>}
              {candidatos.map((c, i) => (
                <CartaoCandidato key={c.numero} c={c} destaque={i === 0} espelhoDesde={espelhoDesde} />
              ))}
              <p className="text-[11px] leading-snug text-muted-foreground">
                Sugestão automática: mesmo fornecedor, pedido em R$ com saldo dentro de ±20% do valor da nota; pedido
                encerrado no Alvo não entra. Saldo = valor do pedido − notas já ligadas a ele no Alvo.
              </p>
            </>
          ) : (
            <Aviso tom={semDado ? "neutro" : "atencao"}>
              {lancada
                ? "Lançada no Alvo sem pedido, e nenhum pedido do fornecedor tem saldo parecido com o valor da nota."
                : "Nenhum pedido do mesmo fornecedor com saldo dentro de ±20% do valor da nota (pedidos em R$ de 400 dias antes até 60 dias depois da emissão). Pode ser que o pedido ainda não tenha sido criado."}
            </Aviso>
          )}
        </Coluna>

        {/* 3 — MOVESTQ */}
        <Coluna
          n={3}
          titulo="MovEstq"
          icone={<PackageCheck className="h-4 w-4" />}
          estado={e3}
          resumo={
            d.movestq
              ? `Lançada · chave ${d.movestq.chave_movestq}`
              : lancada
                ? n.alvo_chave_movestq != null
                  ? `Lançada · chave ${n.alvo_chave_movestq}`
                  : `Lançada como ${n.alvo_especies ?? "outra espécie"}${n.alvo_vinculo && n.alvo_vinculo !== "numero" && n.alvo_doc_numero ? ` ${n.alvo_doc_numero}` : ""}`
                : semDado
                  ? `Sem dado do Alvo (nota anterior a ${espelhoDesde})`
                  : "Não lançada no Alvo"
          }
          colRef={ref(2)}
          rodape={
            !lancada && !semDado && n.situacao_fisco === "normal" ? (
              <div className="flex w-full items-center justify-between gap-2">
                <Button size="sm" className="h-7 gap-1 text-xs" disabled title="O lançamento pelo Hub está em definição">
                  <Send className="h-3 w-3" /> Em breve
                </Button>
                <span className="text-[10px] text-muted-foreground">Lançar no Alvo pelo Hub</span>
              </div>
            ) : undefined
          }
        >
          {d.movestq ? (
            <>
              <ChaveMovEstq chave={d.movestq.chave_movestq} />
              {avisoVinculo}
              <Campo label="Espécie" valor={`${d.movestq.especie ?? "—"}${d.movestq.serie ? ` · série ${d.movestq.serie}` : ""}`} />
              <CampoTipoLanc chave={d.movestq.chave_movestq} codigo={d.movestq.codigo_tipo_lanc} />
              <Campo label="Entrada" valor={formatDate(d.movestq.data_entrada)} />
              <Campo label="Digitação" valor={formatInstanteBrt(d.movestq.data_hora_digitacao)} />
              <Campo label="Valor" valor={formatCurrency(d.movestq.valor_documento)} mono />
              <Campo label="Itens" valor={d.movestq.qtd_itens} />
              <Campo
                label="Pedido no lançamento"
                valor={vinculados.length > 0 ? vinculados.map((p) => p.numero).join(", ") : "sem pedido"}
                mono
              />
              <ClassificacaoAlvo movestq={d.movestq} />
              <p className="mt-1 text-[10px] text-muted-foreground">Lido do Alvo em {formatInstanteBrt(d.movestq.carregado_em)}</p>
            </>
          ) : lancada ? (
            <>
              {n.alvo_chave_movestq != null && <ChaveMovEstq chave={n.alvo_chave_movestq} />}
              {avisoVinculo}
              <Aviso>
                {n.alvo_chave_movestq != null
                  ? "Chave tirada do título no contas a pagar do Alvo; os dados do MovEstq ainda não foram lidos pelo Hub."
                  : "O título está no contas a pagar do Alvo; o MovEstq ainda não foi lido pelo Hub."}
              </Aviso>
            </>
          ) : semDado ? (
            <Aviso>O espelho do Alvo no Hub começa em {espelhoDesde}. Não dá para saber se esta nota foi lançada.</Aviso>
          ) : (
            <>
              <Aviso tom="atencao">
                Não lançada no Alvo{n.dias_desde_emissao != null ? ` · ${emitidaHa(n.dias_desde_emissao)}` : ""}.
              </Aviso>
              {candidatos[0] ? (
                <>
                  <span className="mt-1 text-[11px] font-medium text-foreground">Pedido sugerido para o lançamento</span>
                  <CartaoCandidato c={candidatos[0]} destaque espelhoDesde={espelhoDesde} />
                </>
              ) : (
                <span className="text-[11px] text-muted-foreground">Sem pedido candidato para sugerir.</span>
              )}
            </>
          )}
        </Coluna>

        {/* 4 — PDF DA NOTA */}
        <Coluna
          n={4}
          titulo="PDF da nota"
          icone={<Paperclip className="h-4 w-4" />}
          estado={e4}
          resumo={anexosNf.length > 0 ? rotuloAnexos(anexosNf.length) : "Aguardando o PDF da NFS-e"}
          colRef={ref(3)}
        >
          <AreaAnexos chave={n.chave_acesso} tipo="nf" anexos={anexosNf} onMudou={onAtualizar} />
        </Coluna>

        {/* 5 — PDF DO BOLETO */}
        <Coluna
          n={5}
          titulo="PDF do boleto"
          icone={<Receipt className="h-4 w-4" />}
          estado={e5}
          resumo={anexosBoleto.length > 0 ? rotuloAnexos(anexosBoleto.length) : "Aguardando o boleto"}
          colRef={ref(4)}
        >
          <AreaAnexos chave={n.chave_acesso} tipo="boleto" anexos={anexosBoleto} onMudou={onAtualizar} />
          <LeituraBoleto key={anexosBoleto.map((a) => a.id).join(",") || "sem-anexo"} anexos={anexosBoleto} chave={n.chave_acesso} />
          <p className="text-[10px] leading-snug text-muted-foreground">
            Será pré-requisito para lançar a nota pelo Hub (regra em definição).
          </p>
        </Coluna>

        {/* 6 — DOCFIN */}
        <Coluna
          n={6}
          titulo="DocFin"
          icone={<Banknote className="h-4 w-4" />}
          estado={e6}
          resumo={
            parcelas.length === 0
              ? semDado
                ? "Sem dado do Alvo"
                : "Sem título no contas a pagar"
              : `DocFin ${parcelas[0].chave_docfin ?? "—"} · ${pagas}/${parcelas.length} paga${parcelas.length > 1 ? "s" : ""}`
          }
          colRef={ref(5)}
        >
          {parcelas.length > 0 ? (
            <>
              {proxima && !vencidas && (
                <Campo label="Próximo vencimento" valor={formatDate(proxima.data_prorrogacao || proxima.data_vencimento)} />
              )}
              {vencidas > 0 && <Aviso tom="atencao">{vencidas} parcela(s) vencida(s) e em aberto.</Aviso>}
              {parcelas.map((p, i) => (
                <LinhaParcela key={`${p.chave_docfin}-${p.sequencia}-${i}`} p={p} total={parcelas.length} hoje={hoje} />
              ))}
              <p className="mt-1 text-[10px] text-muted-foreground">
                Títulos lidos do Alvo em {formatInstanteBrt(d.meta.titulos_lidos_em)} ({HORARIOS_LEITURA_TITULOS})
              </p>
            </>
          ) : (
            <Aviso>
              {semDado
                ? `O espelho do contas a pagar começa em ${espelhoDesde}.`
                : `A nota ainda não tem título no contas a pagar do Alvo. Depois do lançamento, o título aparece na próxima leitura (${HORARIOS_LEITURA_TITULOS}).`}
            </Aviso>
          )}
        </Coluna>
      </div>

      <EtapaComentarios tipo="nfse" chave={n.chave_acesso} colRef={ref(6)} />

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>
          Fisco (ADN) lido até {formatInstanteBrt(d.meta.adn_lido_em)} · Alvo: títulos lidos em{" "}
          {formatInstanteBrt(d.meta.titulos_lidos_em)} · último lançamento lido em{" "}
          {formatInstanteBrt(d.meta.lancamentos_lidos_em)}
        </span>
        <Button variant="ghost" size="sm" className="h-6 gap-1 text-[11px]" onClick={onAtualizar} disabled={atualizando}>
          {atualizando ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} Atualizar etapas
        </Button>
      </div>
    </div>
  );
}
