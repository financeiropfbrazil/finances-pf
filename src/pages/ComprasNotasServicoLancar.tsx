/**
 * NFSE-L2-C — "Lançar NFS-e" em 7 passos (desenho do Pedro; protótipo em docs/nfse/prototipo/lancar-nfse.html).
 *
 *   1 Escolher a NF e conferir · 2 Retenção · 3 Nota e boleto (anexos) · 4 Pedido ou contrato · 5 Rateio de classe e CC ·
 *   6 Pagamento e datas · 7 Conferir e enviar
 *
 * Os passos 1 a 6 conferem nos espelhos do Hub, pelas RPCs `nfse_lancar_lista` (L2-A) e `nfse_lancar_contexto` (L2-B).
 * Anexar e remover PDF gravam só no Hub, como na tela de Notas de Serviço.
 *
 * NFSE-L1-B (21/12/2026): o passo 7 pede a prévia ao motor do gateway (erp-proxy v8, `/nfse-tela`) e envia ao Alvo a
 * prévia aprovada (componente NfseEnvioAlvo). Nesta versão só nota de pedido, sem retenção e com o PDF da nota anexado
 * (contrato e retenção são a NFSE-L5; o PDF gerado do XML, a NFSE-L3). Quem lança fica numa lista no gateway.
 *
 * NFSE-L8-D (DL-7, Pedro em 21/12/2026): o PDF da nota e o boleto no Hub deixaram de ser obrigatórios. Sem PDF anexado,
 * vai o PDF gerado do XML (gerar no Hub é a NFSE-L3); sem boleto, a nota vai com a justificativa de "NF será lançada
 * sem boleto" (15 a 150 caracteres, os mesmos da rota do gateway), que vai na observação do lançamento no Alvo.
 *
 * Cada conferência diz de qual espelho veio e a hora da leitura (PLANO-NFSE D6): "não lançada" é o que o Hub sabia na
 * última leitura do Alvo, não o Alvo agora.
 */
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileCode2,
  Loader2,
  RefreshCw,
  Search,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { AreaAnexos, Aviso, ESTADO, LeituraBoleto, Regua, type EstadoEtapa } from "@/components/nfse/NfseDetalheEtapas";
import { NfseEnvioAlvo } from "@/components/nfse/NfseEnvioAlvo";
import { buscarDetalheNfse, buscarXmlNfse, type DetalheNfse } from "@/services/nfseRecebidasService";
import {
  contextoLancamento,
  listarParaLancar,
  type ContextoLancamento,
  type ContratoContexto,
  type LinhaRateio,
  type ListaParaLancar,
  type NotaParaLancar,
  type PedidoContexto,
} from "@/services/nfseLancarService";
import {
  HORARIOS_LEITURA_TITULOS,
  formatCurrency,
  formatDate,
  formatDoc,
  formatInstanteBrt,
  hojeBrt,
} from "@/components/nfse/nfseFormatos";

const PASSOS = [
  "Escolher a NF e conferir",
  "Retenção",
  "Nota e boleto (anexos)",
  "Pedido ou contrato",
  "Rateio de classe e CC",
  "Pagamento e datas",
  "Conferir e enviar",
];

/** A lista abre nas notas emitidas nos últimos 90 dias (NFSE-L2, decisão do plano); "Ver todas" tira o corte. */
const DIAS_PADRAO = 90;

// ════════════════════════════════════════════════════════════
// DATAS E NÚMEROS
// ════════════════════════════════════════════════════════════
/** Datas "YYYY-MM-DD" ao meio-dia UTC: somar dias e achar o dia da semana sem o fuso mudar a data. */
const dataUtc = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`);
const isoDe = (d: Date) => d.toISOString().slice(0, 10);
const somarDias = (iso: string, dias: number) => {
  const d = dataUtc(iso);
  d.setUTCDate(d.getUTCDate() + dias);
  return isoDe(d);
};
/** Dia de pagar: a terça-feira anterior ao vencimento (no próprio dia, se o vencimento cair numa terça). */
const tercaAte = (iso: string) => {
  const d = dataUtc(iso);
  while (d.getUTCDay() !== 2) d.setUTCDate(d.getUTCDate() - 1);
  return isoDe(d);
};

/** Aceita "1.234,56", "1234,56" e "1234.56". Vazio ou inválido = 0. */
const lerValor = (s: string) => {
  const t = s.trim();
  if (!t) return 0;
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) ? n : 0;
};
const textoValor = (v: number | null | undefined) =>
  (v ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const centavos = (v: number) => Math.round(v * 100) / 100;

/** "0004451" → "4451"; "000000024" → "24". */
const semZeros = (n: string | null | undefined) => (n ?? "").replace(/^0+(?=\d)/, "");

const normalizar = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const pedidoLiberado = (p: PedidoContexto) => p.aprovado === "Total" && p.cobre_valor;

function baixarXml(xml: string, chave: string) {
  const conteudo = xml.trimStart().startsWith("<?xml") ? xml : `<?xml version="1.0" encoding="UTF-8"?>\n${xml}`;
  const url = URL.createObjectURL(new Blob([conteudo], { type: "application/xml;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${chave}-NFSe.xml`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ════════════════════════════════════════════════════════════
// TEXTOS DA LISTA
// ════════════════════════════════════════════════════════════
function textoTrava(n: NotaParaLancar): string | null {
  const ped = n.pedido.sugerido;
  switch (n.trava) {
    case "pedido_nao_aprovado":
      return `O pedido ${semZeros(ped?.numero)} ainda não está aprovado no Alvo (aprovação: ${ped?.aprovado ?? "sem dado"}). Só se lança com o pedido 100% aprovado.`;
    case "saldo_insuficiente":
      return `O saldo do pedido ${semZeros(ped?.numero)} (${formatCurrency(ped?.saldo)}) não cobre a nota. Peça a Compras para ajustar o pedido.`;
    case "pedido_sem_saldo":
      return `Pedido ${n.pedido.sem_saldo.map(semZeros).join(", ")} sem saldo: já foi todo usado. Peça um pedido novo a Compras.`;
    case "sem_pedido_nem_contrato":
      return "Nenhum pedido ou contrato aberto deste fornecedor. Peça um pedido a Compras.";
    default:
      return null;
  }
}

type Tom = "ok" | "atencao" | "trava" | "neutro";
const ESTILO_TOM: Record<Tom, string> = {
  ok: ESTADO.feito.chip,
  atencao: ESTADO.pendente.chip,
  trava: ESTADO.atencao.chip,
  neutro: ESTADO.na.chip,
};

function Chip({ tom = "neutro", children }: { tom?: Tom; children: ReactNode }) {
  return <span className={cn("rounded border px-1.5 py-0.5 text-[11px] font-medium", ESTILO_TOM[tom])}>{children}</span>;
}

function chipsDaNota(n: NotaParaLancar): { texto: string; tom: Tom }[] {
  const c: { texto: string; tom: Tom }[] = [];
  if (n.vinculo === "pedido" && n.pedido.sugerido) c.push({ texto: `Pedido ${semZeros(n.pedido.sugerido.numero)}`, tom: "neutro" });
  else if (n.vinculo === "contrato" && n.contrato.sugerido)
    c.push({
      texto: `Contrato CT ${semZeros(n.contrato.sugerido.numero)} · parcela ${n.contrato.sugerido.parcela}`,
      tom: "neutro",
    });
  else if (n.vinculo === "a_definir")
    c.push({
      texto: `A definir: ${[
        n.pedido.abertos ? `${n.pedido.abertos} pedido(s) aberto(s)` : "",
        n.contrato.parcelas_livres ? `${n.contrato.parcelas_livres} parcela(s) livre(s)` : "",
      ]
        .filter(Boolean)
        .join(" · ")}`,
      tom: "atencao",
    });
  else c.push({ texto: "Sem pedido nem contrato", tom: "trava" });
  if ((n.retencao.total ?? 0) > 0) c.push({ texto: `Retenção ${formatCurrency(n.retencao.total)}`, tom: "atencao" });
  // DL-7: faltar o boleto não trava (vai com justificativa). O PDF da nota, para enviar pela tela, tem de estar anexado
  // até a NFSE-L3 (o PDF gerado do XML).
  c.push(n.anexos.nf > 0 ? { texto: "PDF da nota no Hub", tom: "ok" } : { texto: "Sem PDF da nota", tom: "atencao" });
  c.push(n.anexos.boleto > 0 ? { texto: "Boleto no Hub", tom: "ok" } : { texto: "Sem boleto", tom: "atencao" });
  if (n.trava && n.vinculo !== "nenhum") c.push({ texto: "Trava", tom: "trava" });
  return c;
}

// ════════════════════════════════════════════════════════════
// PEÇAS
// ════════════════════════════════════════════════════════════
function Painel({ titulo, subtitulo, children }: { titulo: string; subtitulo?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-md border border-border bg-background p-4 shadow-sm sm:p-5">
      <h2 className="text-lg font-semibold text-foreground">{titulo}</h2>
      {subtitulo && <p className="mt-0.5 text-sm text-muted-foreground">{subtitulo}</p>}
      <div className="mt-4 flex flex-col gap-3 text-sm">{children}</div>
    </section>
  );
}

function Rodape({
  onVoltar,
  onSeguir,
  rotulo = "Continuar",
  podeSeguir = true,
  extra,
}: {
  onVoltar?: () => void;
  onSeguir?: () => void;
  rotulo?: string;
  podeSeguir?: boolean;
  extra?: ReactNode;
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
      <div>
        {onVoltar && (
          <Button variant="ghost" size="sm" onClick={onVoltar}>
            Voltar
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {extra}
        {onSeguir && (
          <Button size="sm" onClick={onSeguir} disabled={!podeSeguir}>
            {rotulo}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Rótulo e valor; o valor quebra a linha em vez de cortar (no celular, o resumo cortava fornecedor e vencimento). */
function Linha({ label, valor, mono }: { label: string; valor: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className={cn("min-w-0 break-words text-right font-medium text-foreground", mono && "tabular-nums")}>
        {valor ?? "—"}
      </span>
    </div>
  );
}

function Lido({ children }: { children: ReactNode }) {
  return <p className="text-[11px] text-muted-foreground">{children}</p>;
}

function Opcao({
  marcada,
  desligada,
  bloqueada,
  onEscolher,
  titulo,
  detalhe,
  chips,
}: {
  marcada: boolean;
  desligada?: string | null;
  /** Desligada sem motivo próprio (a trava da nota já aparece acima). */
  bloqueada?: boolean;
  onEscolher: () => void;
  titulo: string;
  detalhe: ReactNode;
  chips?: { texto: string; tom: Tom }[];
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={marcada}
      disabled={!!desligada || bloqueada}
      onClick={onEscolher}
      className={cn(
        "flex w-full items-start gap-3 rounded-md border p-3 text-left transition-colors",
        marcada ? "border-primary bg-primary/5" : "border-border hover:bg-muted/40",
        (desligada || bloqueada) && "cursor-not-allowed opacity-60 hover:bg-transparent",
      )}
    >
      <span
        className={cn(
          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2",
          marcada ? "border-primary" : "border-muted-foreground/50",
        )}
      >
        {marcada && <span className="h-2 w-2 rounded-full bg-primary" />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="font-medium text-foreground">{titulo}</span>
        <span className="text-xs text-muted-foreground">{detalhe}</span>
        {chips && chips.length > 0 && (
          <span className="flex flex-wrap gap-1">
            {chips.map((c) => (
              <Chip key={c.texto} tom={c.tom}>
                {c.texto}
              </Chip>
            ))}
          </span>
        )}
        {desligada && <span className="text-xs text-rose-700 dark:text-rose-300">{desligada}</span>}
      </span>
    </button>
  );
}

// ════════════════════════════════════════════════════════════
// SEM BOLETO (DL-7)
// ════════════════════════════════════════════════════════════
/** Os mesmos limites da rota do gateway (erp-proxy v7): a justificativa cabe na observação do lançamento no Alvo. */
const MIN_JUSTIFICATIVA = 15;
const MAX_JUSTIFICATIVA = 150;
/** Troca caracteres de controle por espaço e junta os espaços, como a rota faz antes de validar. */
const limparJustificativa = (s: string) =>
  Array.from(s, (c) => {
    const n = c.charCodeAt(0);
    return n < 32 || n === 127 ? " " : c;
  })
    .join("")
    .replace(/\s+/g, " ")
    .trim();

function SemBoleto({ justificativa, onSalvar }: { justificativa: string | null; onSalvar: (j: string | null) => void }) {
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const limpo = limparJustificativa(texto);
  const valido = limpo.length >= MIN_JUSTIFICATIVA && limpo.length <= MAX_JUSTIFICATIVA;
  const abrir = () => {
    setTexto(justificativa ?? "");
    setAberto(true);
  };
  return (
    <div className="flex flex-col gap-1.5">
      {justificativa ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <span className="block font-medium">NF será lançada sem boleto</span>
          <span className="block break-words">Justificativa: {justificativa}</span>
          <span className="mt-1 flex gap-1">
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={abrir}>
              Alterar
            </Button>
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => onSalvar(null)}>
              Tirar
            </Button>
          </span>
        </div>
      ) : (
        <>
          <Aviso tom="atencao">Sem o boleto, a nota só vai com a justificativa de por que segue sem ele.</Aviso>
          <div>
            <Button variant="outline" size="sm" onClick={abrir}>
              NF será lançada sem boleto
            </Button>
          </div>
        </>
      )}
      <Lido>
        A justificativa vai na observação do lançamento no Alvo, com quem lançou e quando.
      </Lido>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>NF será lançada sem boleto</DialogTitle>
            <DialogDescription>
              Por que esta nota vai sem o boleto? O texto vai na observação do lançamento no Alvo ({MIN_JUSTIFICATIVA} a{" "}
              {MAX_JUSTIFICATIVA} caracteres).
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={3}
            aria-label="Justificativa de lançar sem boleto"
            placeholder="Ex.: fornecedor não emite boleto; pagamento por PIX combinado com o financeiro"
          />
          <p className={cn("text-[11px]", valido ? "text-muted-foreground" : "text-amber-700 dark:text-amber-300")}>
            {limpo.length} de {MAX_JUSTIFICATIVA} caracteres
            {limpo.length < MIN_JUSTIFICATIVA ? ` · mínimo ${MIN_JUSTIFICATIVA}` : ""}
            {limpo.length > MAX_JUSTIFICATIVA ? " · passou do limite" : ""}
          </p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAberto(false)}>
              Cancelar
            </Button>
            <Button
              disabled={!valido}
              onClick={() => {
                onSalvar(limpo);
                setAberto(false);
              }}
            >
              Salvar justificativa
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ════════════════════════════════════════════════════════════
// ESCOLHAS DO LANÇAMENTO
// ════════════════════════════════════════════════════════════
type Escolha = { tipo: "pedido"; numero: string } | { tipo: "contrato"; numero: string; parcela: number };
type CampoRet = "iss" | "irrf" | "inss" | "pcc";
const CAMPOS_RET: { campo: CampoRet; rotulo: string }[] = [
  { campo: "iss", rotulo: "ISS retido" },
  { campo: "irrf", rotulo: "IRRF" },
  { campo: "inss", rotulo: "INSS" },
  { campo: "pcc", rotulo: "PIS/COFINS/CSLL" },
];

/** O que a lista (L2-A) sugeriu, se ainda vale no contexto (L2-B). */
function escolhaSugerida(ctx: ContextoLancamento): Escolha | null {
  const ped = ctx.pedidos.find((p) => p.sugerido && pedidoLiberado(p));
  if (ped) return { tipo: "pedido", numero: ped.numero };
  for (const c of ctx.contratos) {
    if (c.parcela_sugerida != null && c.parcelas.some((p) => p.sequencia === c.parcela_sugerida && p.livre))
      return { tipo: "contrato", numero: c.numero, parcela: c.parcela_sugerida };
  }
  return null;
}

/** Linhas do rateio com o valor da nota: % de cada linha × valor; a última fica com a sobra dos centavos. */
function rateioNaNota(linhas: LinhaRateio[], valor: number) {
  let acumulado = 0;
  return linhas.map((l, i) => {
    const pct = l.percentual ?? 0;
    const v = i === linhas.length - 1 ? centavos(valor - acumulado) : centavos((valor * pct) / 100);
    acumulado = centavos(acumulado + v);
    return { ...l, valor_na_nota: v };
  });
}

// ════════════════════════════════════════════════════════════
// PÁGINA
// ════════════════════════════════════════════════════════════
const ComprasNotasServicoLancar = () => {
  const queryClient = useQueryClient();
  const [verTodas, setVerTodas] = useState(false);
  const desde = verTodas ? null : somarDias(hojeBrt(), -DIAS_PADRAO);
  const lista = useQuery({
    queryKey: ["nfse-lancar-lista", desde],
    queryFn: () => listarParaLancar(desde),
  });

  const [chave, setChave] = useState<string | null>(null);
  const [passo, setPasso] = useState(1);
  const [maxPasso, setMaxPasso] = useState(1);
  const [temRet, setTemRet] = useState<boolean | null>(null);
  /** null = ainda com os valores do XML. */
  const [retDigitada, setRetDigitada] = useState<Record<CampoRet, string> | null>(null);
  /** null = a sugestão do Hub. */
  const [escolha, setEscolha] = useState<Escolha | null>(null);
  /** null = o padrão (vencimento da parcela do contrato, quando há). */
  const [vencDigitado, setVencDigitado] = useState<string | null>(null);
  /** DL-7: por que a nota vai sem boleto (só vale quando não há boleto anexado). */
  const [justificativa, setJustificativa] = useState<string | null>(null);

  const contexto = useQuery({
    queryKey: ["nfse-lancar-contexto", chave],
    queryFn: () => contextoLancamento(chave!),
    enabled: !!chave,
  });
  const detalhe = useQuery({
    queryKey: ["nfse-detalhe", chave],
    queryFn: () => buscarDetalheNfse(chave!),
    enabled: !!chave,
  });

  const escolher = (c: string) => {
    setChave(c);
    setPasso(1);
    setMaxPasso(1);
    setTemRet(null);
    setRetDigitada(null);
    setEscolha(null);
    setVencDigitado(null);
    setJustificativa(null);
    window.scrollTo({ top: 0 });
  };
  const voltarALista = () => {
    setChave(null);
    queryClient.invalidateQueries({ queryKey: ["nfse-lancar-lista"] });
  };
  const ir = (p: number) => {
    setPasso(p);
    setMaxPasso((m) => Math.max(m, p));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const anexosMudaram = () => {
    queryClient.invalidateQueries({ queryKey: ["nfse-detalhe", chave] });
    queryClient.invalidateQueries({ queryKey: ["nfse-lancar-lista"] });
  };
  // NFSE-L1-B: notas lançadas no Alvo nesta sessão da tela (chave da nota → lançamento), para não enviar de novo.
  const [lancadasAqui, setLancadasAqui] = useState<Record<string, number>>({});
  const marcarLancada = (movestq: number) => {
    if (chave) setLancadasAqui((m) => ({ ...m, [chave]: movestq }));
    queryClient.invalidateQueries({ queryKey: ["nfse-lancar-lista"] });
  };
  const reconferir = () => {
    queryClient.invalidateQueries({ queryKey: ["nfse-lancar-contexto", chave] });
    queryClient.invalidateQueries({ queryKey: ["nfse-detalhe", chave] });
    queryClient.invalidateQueries({ queryKey: ["nfse-lancar-lista"] });
  };

  const ctx = contexto.data ?? null;
  const notaLista = lista.data?.notas.find((n) => n.chave_acesso === chave) ?? null;

  const etapas = PASSOS.map((titulo, i) => {
    const k = i + 1;
    const estado: EstadoEtapa = k === passo ? "pendente" : k <= maxPasso ? "feito" : "na";
    return { titulo, estado };
  });

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Lançar NFS-e</h1>
          <p className="text-muted-foreground">
            Os 7 passos do lançamento de uma nota de serviço. Nesta versão a tela só confere: nada é enviado ao Alvo.
          </p>
        </div>
        <Button variant="outline" size="sm" asChild className="gap-1">
          <Link to="/compras/notas-servico">
            <ArrowLeft className="h-4 w-4" /> Notas de Serviço
          </Link>
        </Button>
      </div>

      {chave && (
        <Regua
          etapas={etapas}
          onIr={(i) => {
            if (i + 1 <= maxPasso) ir(i + 1);
          }}
        />
      )}

      {!chave && (
        <PassoLista
          lista={lista.data ?? null}
          carregando={lista.isFetching}
          erro={lista.error instanceof Error ? lista.error.message : null}
          verTodas={verTodas}
          onVerTodas={setVerTodas}
          onAtualizar={() => lista.refetch()}
          onEscolher={escolher}
        />
      )}

      {chave && (contexto.isLoading || detalhe.isLoading) && (
        <div className="flex items-center gap-2 rounded-md border border-border p-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Lendo os espelhos do Hub para esta nota…
        </div>
      )}

      {chave && (contexto.error || detalhe.error) && (
        <Painel titulo="Não foi possível abrir a nota">
          <Aviso tom="atencao">
            {contexto.error instanceof Error
              ? contexto.error.message
              : detalhe.error instanceof Error
                ? detalhe.error.message
                : "Erro desconhecido"}
          </Aviso>
          <Rodape onVoltar={voltarALista} />
        </Painel>
      )}

      {chave && contexto.isSuccess && !ctx && (
        <Painel titulo="Nota não encontrada">
          <Aviso tom="atencao">A chave desta nota não está entre as notas recebidas pelo Hub.</Aviso>
          <Rodape onVoltar={voltarALista} />
        </Painel>
      )}

      {chave && ctx && detalhe.data && (
        <Fluxo
          passo={passo}
          ir={ir}
          ctx={ctx}
          detalhe={detalhe.data}
          notaLista={notaLista}
          adnLidoEm={lista.data?.adn_lido_em ?? detalhe.data.meta.adn_lido_em}
          voltarALista={voltarALista}
          temRet={temRet}
          setTemRet={setTemRet}
          retDigitada={retDigitada}
          setRetDigitada={setRetDigitada}
          escolha={escolha}
          setEscolha={setEscolha}
          vencDigitado={vencDigitado}
          setVencDigitado={setVencDigitado}
          justificativa={justificativa}
          setJustificativa={setJustificativa}
          anexosMudaram={anexosMudaram}
          reconferir={reconferir}
          reconferindo={contexto.isFetching || detalhe.isFetching}
          lancadaAqui={lancadasAqui[chave] ?? null}
          marcarLancada={marcarLancada}
        />
      )}
    </div>
  );
};

export default ComprasNotasServicoLancar;

// ════════════════════════════════════════════════════════════
// PASSO 1 — LISTA
// ════════════════════════════════════════════════════════════
type FiltroVinculo = "todos" | NotaParaLancar["vinculo"];
type FiltroSituacao = "todas" | NotaParaLancar["situacao"];
type FiltroRetencao = "todas" | "com" | "sem";
type FiltroAnexos = "todos" | "sem_boleto" | "sem_pdf" | "completos";
type FiltroEmissao = "qualquer" | "7" | "mes";
type Ordem = "antigas" | "recentes" | "valor";

function PassoLista({
  lista,
  carregando,
  erro,
  verTodas,
  onVerTodas,
  onAtualizar,
  onEscolher,
}: {
  lista: ListaParaLancar | null;
  carregando: boolean;
  erro: string | null;
  verTodas: boolean;
  onVerTodas: (v: boolean) => void;
  onAtualizar: () => void;
  onEscolher: (chave: string) => void;
}) {
  const [busca, setBusca] = useState("");
  const [vinculo, setVinculo] = useState<FiltroVinculo>("todos");
  const [situacao, setSituacao] = useState<FiltroSituacao>("todas");
  const [retencao, setRetencao] = useState<FiltroRetencao>("todas");
  const [anexos, setAnexos] = useState<FiltroAnexos>("todos");
  const [emissao, setEmissao] = useState<FiltroEmissao>("qualquer");
  const [ordem, setOrdem] = useState<Ordem>("antigas");

  const filtradas = useMemo(() => {
    const notas = lista?.notas ?? [];
    const q = normalizar(busca.trim());
    const hoje = hojeBrt();
    const L = notas.filter((n) => {
      if (q && !normalizar(`${n.prestador_nome ?? ""} ${n.prestador_doc ?? ""} ${formatDoc(n.prestador_doc)} ${n.numero ?? ""}`).includes(q))
        return false;
      if (vinculo !== "todos" && n.vinculo !== vinculo) return false;
      if (situacao !== "todas" && n.situacao !== situacao) return false;
      if (anexos === "sem_boleto" && n.anexos.boleto > 0) return false;
      if (anexos === "sem_pdf" && n.anexos.nf > 0) return false;
      if (anexos === "completos" && !(n.anexos.nf > 0 && n.anexos.boleto > 0)) return false;
      if (retencao === "com" && !((n.retencao.total ?? 0) > 0)) return false;
      if (retencao === "sem" && (n.retencao.total ?? 0) > 0) return false;
      if (emissao === "7" && (n.data_emissao ?? "") < somarDias(hoje, -7)) return false;
      if (emissao === "mes" && !(n.data_emissao ?? "").startsWith(hoje.slice(0, 7))) return false;
      return true;
    });
    const porData = (a: NotaParaLancar, b: NotaParaLancar) => (a.data_emissao ?? "").localeCompare(b.data_emissao ?? "");
    return [...L].sort(
      ordem === "valor"
        ? (a, b) => (b.valor_servico ?? 0) - (a.valor_servico ?? 0)
        : ordem === "recentes"
          ? (a, b) => porData(b, a)
          : porData,
    );
  }, [lista, busca, vinculo, situacao, anexos, retencao, emissao, ordem]);

  const comFiltro =
    busca.trim() !== "" || vinculo !== "todos" || situacao !== "todas" || anexos !== "todos" || retencao !== "todas" || emissao !== "qualquer";
  const limpar = () => {
    setBusca("");
    setVinculo("todos");
    setSituacao("todas");
    setAnexos("todos");
    setRetencao("todas");
    setEmissao("qualquer");
  };
  const total = lista?.notas.length ?? 0;

  return (
    <Painel
      titulo="Escolha a nota"
      subtitulo={
        verTodas
          ? "NFS-e recebidas pelo Ambiente Nacional, normais no fisco e ainda não lançadas no Alvo — todas as datas."
          : `NFS-e recebidas pelo Ambiente Nacional, normais no fisco e ainda não lançadas no Alvo, emitidas nos últimos ${DIAS_PADRAO} dias.`
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => onVerTodas(!verTodas)}>
          {verTodas ? `Só os últimos ${DIAS_PADRAO} dias` : "Ver todas as datas"}
        </Button>
        <Button variant="outline" size="sm" onClick={onAtualizar} disabled={carregando} className="gap-1">
          {carregando ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Atualizar
        </Button>
      </div>
      {lista && (
        <Lido>
          Notas do Ambiente Nacional lidas até {formatInstanteBrt(lista.adn_lido_em)} · lançamentos do Alvo lidos em{" "}
          {formatInstanteBrt(lista.lancamentos_lidos_em)} · contas a pagar lido em {formatInstanteBrt(lista.titulos_lidos_em)} ·
          parcelas dos contratos lidas em {formatInstanteBrt(lista.contratos_lidos_em)}. Nota lançada no Alvo depois da última
          leitura ainda aparece aqui.
        </Lido>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground sm:col-span-2 lg:col-span-3">
          Buscar
          <span className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Fornecedor, CNPJ ou número da nota"
              className="pl-8"
            />
          </span>
        </label>
        <Filtro
          rotulo="Vínculo"
          valor={vinculo}
          onChange={(v) => setVinculo(v as FiltroVinculo)}
          opcoes={[
            ["todos", "Todos"],
            ["contrato", "Contrato"],
            ["pedido", "Pedido"],
            ["a_definir", "A definir"],
            ["nenhum", "Sem pedido nem contrato"],
          ]}
        />
        <Filtro
          rotulo="Situação"
          valor={situacao}
          onChange={(v) => setSituacao(v as FiltroSituacao)}
          opcoes={[
            ["todas", "Todas"],
            ["pronta", "Pronta para seguir"],
            ["a_definir", "Vínculo a definir"],
            ["trava", "Com trava"],
          ]}
        />
        <Filtro
          rotulo="Anexos no Hub"
          valor={anexos}
          onChange={(v) => setAnexos(v as FiltroAnexos)}
          opcoes={[
            ["todos", "Todos"],
            ["sem_boleto", "Sem boleto"],
            ["sem_pdf", "Sem PDF da nota"],
            ["completos", "PDF e boleto"],
          ]}
        />
        <Filtro
          rotulo="Retenção"
          valor={retencao}
          onChange={(v) => setRetencao(v as FiltroRetencao)}
          opcoes={[
            ["todas", "Todas"],
            ["com", "Com retenção"],
            ["sem", "Sem retenção"],
          ]}
        />
        <Filtro
          rotulo="Emissão"
          valor={emissao}
          onChange={(v) => setEmissao(v as FiltroEmissao)}
          opcoes={[
            ["qualquer", "Qualquer data"],
            ["7", "Últimos 7 dias"],
            ["mes", "Este mês"],
          ]}
        />
        <Filtro
          rotulo="Ordenar"
          valor={ordem}
          onChange={(v) => setOrdem(v as Ordem)}
          opcoes={[
            ["antigas", "Mais antigas primeiro"],
            ["recentes", "Mais recentes primeiro"],
            ["valor", "Maior valor"],
          ]}
        />
      </div>

      {erro && <Aviso tom="atencao">Não foi possível ler a lista: {erro}</Aviso>}
      {!lista && !erro && (
        <div className="flex items-center gap-2 py-6 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Lendo as notas…
        </div>
      )}

      {lista && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {filtradas.length} de {total} notas · {formatCurrency(filtradas.reduce((s, n) => s + (n.valor_servico ?? 0), 0))}
            </span>
            {comFiltro && (
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={limpar}>
                Limpar filtros
              </Button>
            )}
          </div>
          {filtradas.length === 0 ? (
            <p className="py-6 text-center text-muted-foreground">Nenhuma nota com esses filtros.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {filtradas.map((n) => (
                <li key={n.chave_acesso}>
                  <button
                    type="button"
                    onClick={() => onEscolher(n.chave_acesso)}
                    className="flex w-full flex-col gap-1.5 rounded-md border border-border p-3 text-left transition-colors hover:bg-muted/40"
                  >
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <span className="min-w-0 font-medium text-foreground">{n.prestador_nome ?? "—"}</span>
                      <span className="font-semibold tabular-nums text-foreground">{formatCurrency(n.valor_servico)}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      NFS-e {n.numero ?? "—"} · emitida em {formatDate(n.data_emissao)} · {formatDoc(n.prestador_doc)}
                    </span>
                    <span className="flex flex-wrap gap-1">
                      {chipsDaNota(n).map((c) => (
                        <Chip key={c.texto} tom={c.tom}>
                          {c.texto}
                        </Chip>
                      ))}
                    </span>
                    {n.trava && <span className="text-xs text-rose-700 dark:text-rose-300">{textoTrava(n)}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <div className="border-t border-border pt-3">
        <Button variant="outline" size="sm" disabled title="Chega na NFSE-L6 (nota fora do Ambiente Nacional)">
          A nota não está na lista
        </Button>
        <p className="mt-1 text-[11px] text-muted-foreground">
          Nota que ainda não chegou ao Ambiente Nacional (XML ou PDF do fornecedor): chega na NFSE-L6.
        </p>
      </div>
    </Painel>
  );
}

function Filtro({
  rotulo,
  valor,
  onChange,
  opcoes,
}: {
  rotulo: string;
  valor: string;
  onChange: (v: string) => void;
  opcoes: [string, string][];
}) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {rotulo}
      <Select value={valor} onValueChange={onChange}>
        <SelectTrigger className="h-9">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {opcoes.map(([v, t]) => (
            <SelectItem key={v} value={v}>
              {t}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
}

// ════════════════════════════════════════════════════════════
// PASSOS 1 A 7 DE UMA NOTA
// ════════════════════════════════════════════════════════════
function Fluxo({
  passo,
  ir,
  ctx,
  detalhe,
  notaLista,
  adnLidoEm,
  voltarALista,
  temRet,
  setTemRet,
  retDigitada,
  setRetDigitada,
  escolha,
  setEscolha,
  vencDigitado,
  setVencDigitado,
  justificativa,
  setJustificativa,
  anexosMudaram,
  reconferir,
  reconferindo,
  lancadaAqui,
  marcarLancada,
}: {
  passo: number;
  ir: (p: number) => void;
  ctx: ContextoLancamento;
  detalhe: DetalheNfse;
  notaLista: NotaParaLancar | null;
  adnLidoEm: string | null;
  voltarALista: () => void;
  temRet: boolean | null;
  setTemRet: (v: boolean) => void;
  retDigitada: Record<CampoRet, string> | null;
  setRetDigitada: (v: Record<CampoRet, string>) => void;
  escolha: Escolha | null;
  setEscolha: (e: Escolha) => void;
  vencDigitado: string | null;
  setVencDigitado: (v: string) => void;
  justificativa: string | null;
  setJustificativa: (j: string | null) => void;
  anexosMudaram: () => void;
  reconferir: () => void;
  reconferindo: boolean;
  lancadaAqui: number | null;
  marcarLancada: (movestq: number) => void;
}) {
  const { toast } = useToast();
  const nota = ctx.nota;
  const valor = nota.valor_servico ?? 0;
  const r = ctx.retencao;
  const xmlTotal = r.total ?? 0;

  // Retenção (passo 2): começa com os valores do XML; a pessoa confere e ajusta.
  const ret: Record<CampoRet, string> = retDigitada ?? {
    iss: textoValor(r.iss),
    irrf: textoValor(r.irrf),
    inss: textoValor(r.inss),
    pcc: textoValor(r.pis_cofins_csll),
  };
  const retTotal = temRet ? centavos(CAMPOS_RET.reduce((s, c) => s + lerValor(ret[c.campo]), 0)) : 0;
  const aPagar = centavos(valor - retTotal);
  const retDifereXml = r.tem_xml && Math.abs(retTotal - xmlTotal) > 0.005;

  // Anexos (passo 3): os ativos no Hub, pela RPC do detalhe — os mesmos da tela de Notas de Serviço.
  const anexosNf = detalhe.anexos.filter((a) => a.tipo === "nf");
  const anexosBoleto = detalhe.anexos.filter((a) => a.tipo === "boleto");
  const semBoleto = anexosBoleto.length === 0;

  // Vínculo (passo 4): a sugestão do Hub até a pessoa escolher outra opção.
  const travaLista = notaLista?.trava ? textoTrava(notaLista) : null;
  const sugerida = escolhaSugerida(ctx);
  const esc = escolha ?? sugerida;
  const pedidoEscolhido = esc?.tipo === "pedido" ? (ctx.pedidos.find((p) => p.numero === esc.numero) ?? null) : null;
  const contratoEscolhido = esc?.tipo === "contrato" ? (ctx.contratos.find((c) => c.numero === esc.numero) ?? null) : null;
  const parcelaEscolhida =
    esc?.tipo === "contrato" ? (contratoEscolhido?.parcelas.find((p) => p.sequencia === esc.parcela) ?? null) : null;
  const vinculoValido =
    !travaLista && (Boolean(pedidoEscolhido && pedidoLiberado(pedidoEscolhido)) || Boolean(parcelaEscolhida?.livre));
  const tituloVinculo = pedidoEscolhido
    ? `Pedido ${semZeros(pedidoEscolhido.numero)}`
    : contratoEscolhido && parcelaEscolhida
      ? `Contrato CT ${semZeros(contratoEscolhido.numero)}, parcela ${parcelaEscolhida.sequencia} de ${contratoEscolhido.parcelas.length}`
      : "—";

  // Rateio (passo 5): do pedido ou da última nota lançada no contrato.
  const linhasRateio = pedidoEscolhido?.rateio ?? contratoEscolhido?.rateio_referencia?.linhas ?? [];
  const rateio = rateioNaNota(linhasRateio, valor);
  const somaPct = centavos(linhasRateio.reduce((s, l) => s + (l.percentual ?? 0), 0));
  const rateioOk = linhasRateio.length > 0 && Math.abs(somaPct - 100) <= 0.01;

  // Pagamento (passo 6).
  const vencPadrao = parcelaEscolhida?.vencimento ?? "";
  const vencimento = vencDigitado ?? vencPadrao;
  const pagarEm = vencimento ? tercaAte(vencimento) : "";
  const hoje = hojeBrt();

  const baixarXmlOficial = async () => {
    try {
      const xml = await buscarXmlNfse(nota.chave_acesso);
      if (!xml) throw new Error("O Hub não tem o XML desta nota.");
      baixarXml(xml, nota.chave_acesso);
    } catch (e) {
      toast({ title: "Não foi possível baixar o XML", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    }
  };

  // ── Passo 1 ─────────────────────────────────────────────
  if (passo === 1) {
    const lancada = nota.situacao_alvo !== "nao_lancada";
    const fiscoOk = nota.situacao_fisco === "normal";
    return (
      <Painel titulo="Confira a nota" subtitulo="Os dados vêm do XML da nota no Ambiente Nacional.">
        <div className="flex flex-col gap-1.5">
          <Linha label="Fornecedor" valor={nota.prestador_nome} />
          <Linha label="CNPJ" valor={formatDoc(nota.prestador_doc)} mono />
          <Linha label="NFS-e" valor={`${nota.numero ?? "—"} · emitida em ${formatDate(nota.data_emissao)}`} />
          <Linha label="Competência" valor={formatDate(nota.competencia)} />
          <Linha label="Valor do serviço" valor={formatCurrency(valor)} mono />
          <div className="flex flex-col gap-0.5">
            <span className="text-muted-foreground">Serviço</span>
            <span className="whitespace-pre-line text-foreground">{detalhe.nota.descricao_servico || "—"}</span>
          </div>
          <Linha
            label="Anexos no Hub"
            valor={`PDF da nota ${anexosNf.length ? "✓" : "— falta (anexe no passo 3)"} · boleto ${anexosBoleto.length ? "✓" : "— sem boleto (com justificativa, no passo 3)"} · XML ${r.tem_xml ? "✓" : "— falta"}`}
          />
        </div>
        {fiscoOk ? (
          <Lido>No fisco: normal (Ambiente Nacional lido até {formatInstanteBrt(adnLidoEm)}).</Lido>
        ) : (
          <Aviso tom="atencao">No fisco: {nota.situacao_fisco}. Nota cancelada ou substituída não se lança.</Aviso>
        )}
        {lancada ? (
          <Aviso tom="atencao">
            Esta nota já aparece como lançada no Alvo (lançamentos lidos em {formatInstanteBrt(ctx.lancamentos_lidos_em)}). Não lance
            de novo.
          </Aviso>
        ) : (
          <Lido>
            No Alvo: ainda não lançada, pela leitura de {formatInstanteBrt(ctx.lancamentos_lidos_em)}. O Hub confere de novo no
            passo 7.
          </Lido>
        )}
        <Rodape onVoltar={voltarALista} onSeguir={() => ir(2)} rotulo="Está certo" podeSeguir={!lancada && fiscoOk} />
      </Painel>
    );
  }

  // ── Passo 2 ─────────────────────────────────────────────
  if (passo === 2) {
    return (
      <Painel
        titulo="A nota tem retenção?"
        subtitulo={
          !r.tem_xml
            ? "O Hub não tem o XML desta nota: confira a retenção no PDF."
            : xmlTotal > 0
              ? `O XML informa ${formatCurrency(xmlTotal)} de retenção${r.iss_retido ? ", com ISS retido" : ""}. Confira e ajuste se precisar.`
              : "O XML não informa retenção."
        }
      >
        <div className="flex gap-2" role="radiogroup" aria-label="A nota tem retenção?">
          <Button variant={temRet === true ? "default" : "outline"} size="sm" onClick={() => setTemRet(true)} aria-pressed={temRet === true}>
            Sim
          </Button>
          <Button variant={temRet === false ? "default" : "outline"} size="sm" onClick={() => setTemRet(false)} aria-pressed={temRet === false}>
            Não
          </Button>
        </div>
        {temRet && (
          <>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {CAMPOS_RET.map(({ campo, rotulo }) => (
                <label key={campo} className="flex flex-col gap-1 text-xs text-muted-foreground">
                  {rotulo}
                  <Input
                    inputMode="decimal"
                    value={ret[campo]}
                    onChange={(e) => setRetDigitada({ ...ret, [campo]: e.target.value })}
                    className="tabular-nums"
                  />
                </label>
              ))}
            </div>
            <div className="flex flex-col gap-1.5">
              <Linha label="Total retido" valor={formatCurrency(retTotal)} mono />
              <Linha label="A pagar" valor={formatCurrency(aPagar)} mono />
            </div>
            {retDifereXml && (
              <Aviso tom="atencao">Diferente do XML ({formatCurrency(xmlTotal)}). Confira antes de seguir.</Aviso>
            )}
            {r.tem_xml && (
              <Lido>
                No XML, PIS, COFINS e CSLL retidos vêm somados num campo só. Os valores de PIS e COFINS que o XML mostra à parte
                são só informativos.
              </Lido>
            )}
          </>
        )}
        {temRet === false && r.tem_xml && xmlTotal > 0 && (
          <Aviso tom="atencao">O XML informa {formatCurrency(xmlTotal)} de retenção. Tem certeza?</Aviso>
        )}
        <Rodape onVoltar={() => ir(1)} onSeguir={() => ir(3)} podeSeguir={temRet !== null} />
      </Painel>
    );
  }

  // ── Passo 3 ─────────────────────────────────────────────
  if (passo === 3) {
    return (
      <Painel
        titulo="Nota e boleto"
        subtitulo="Vão para o Alvo com o lançamento: o PDF da nota (o principal: o anexado ou, sem ele, o gerado do XML), o boleto (ou a justificativa de ir sem ele) e o XML oficial."
      >
        <SecaoAnexo
          titulo="PDF da nota"
          selo={
            anexosNf.length > 0
              ? { texto: "No Hub", tom: "ok" }
              : { texto: "Falta para enviar", tom: "atencao" }
          }
        >
          <AreaAnexos chave={nota.chave_acesso} tipo="nf" anexos={anexosNf} onMudou={anexosMudaram} />
          {anexosNf.length === 0 && (
            <Lido>
              Para enviar pela tela, anexe o PDF que o fornecedor mandou: ele vai como anexo principal do lançamento. Gerar o
              PDF a partir do XML oficial (padrão DANFSe) chega na NFSE-L3.
            </Lido>
          )}
        </SecaoAnexo>

        <SecaoAnexo
          titulo="Boleto"
          selo={
            anexosBoleto.length > 0
              ? { texto: "No Hub", tom: "ok" }
              : justificativa
                ? { texto: "Sem boleto, justificado", tom: "atencao" }
                : { texto: "Sem boleto", tom: "atencao" }
          }
        >
          <AreaAnexos chave={nota.chave_acesso} tipo="boleto" anexos={anexosBoleto} onMudou={anexosMudaram} />
          {anexosBoleto.length > 0 && <LeituraBoleto anexos={anexosBoleto} chave={nota.chave_acesso} />}
          {anexosBoleto.length === 0 && <SemBoleto justificativa={justificativa} onSalvar={setJustificativa} />}
        </SecaoAnexo>

        <SecaoAnexo titulo="XML oficial da nota" selo={r.tem_xml ? { texto: "No Hub", tom: "ok" } : { texto: "Falta", tom: "atencao" }}>
          {r.tem_xml ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/30 p-2">
              <span className="flex min-w-0 items-start gap-2">
                <FileCode2 className="mt-0.5 h-5 w-5 shrink-0 text-sky-700 dark:text-sky-300" />
                <span className="min-w-0">
                  <span className="block truncate text-xs font-medium">NFS-e {nota.numero} - XML oficial.xml</span>
                  <span className="block text-[11px] text-muted-foreground">
                    Baixado do Ambiente Nacional · vai junto com o lançamento, sem precisar fazer nada
                  </span>
                </span>
              </span>
              <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={baixarXmlOficial}>
                <Download className="h-3.5 w-3.5" /> Baixar
              </Button>
            </div>
          ) : (
            <Aviso tom="atencao">O Hub não tem o XML desta nota.</Aviso>
          )}
        </SecaoAnexo>

        <Lido>Anexar e remover arquivos aqui grava só no Hub, como na tela de Notas de Serviço. Nada vai ao Alvo nesta versão.</Lido>
        <Rodape onVoltar={() => ir(2)} onSeguir={() => ir(4)} />
      </Painel>
    );
  }

  // ── Passo 4 ─────────────────────────────────────────────
  if (passo === 4) {
    const semOpcao = ctx.pedidos.length === 0 && ctx.contratos.length === 0;
    return (
      <Painel titulo="Pedido ou contrato" subtitulo="A quem esta nota pertence.">
        {travaLista && <Aviso tom="atencao">{travaLista}</Aviso>}
        {semOpcao && !travaLista && <Aviso tom="atencao">Nenhum pedido ou contrato aberto deste fornecedor.</Aviso>}

        {ctx.pedidos.length > 0 && (
          <div className="flex flex-col gap-2" role="radiogroup" aria-label="Pedidos do fornecedor">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pedidos do fornecedor</h3>
            {ctx.pedidos.map((p) => (
              <Opcao
                key={p.numero}
                marcada={esc?.tipo === "pedido" && esc.numero === p.numero}
                desligada={
                  travaLista
                    ? null
                    : p.aprovado !== "Total"
                      ? `Ainda não aprovado no Alvo (aprovação: ${p.aprovado ?? "sem dado"}).`
                      : !p.cobre_valor
                        ? "O saldo não cobre a nota."
                        : null
                }
                bloqueada={!!travaLista}
                onEscolher={() => setEscolha({ tipo: "pedido", numero: p.numero })}
                titulo={`Pedido ${semZeros(p.numero)}`}
                detalhe={`${p.status ?? "—"} · aprovação: ${p.aprovado ?? "sem dado"} · de ${formatDate(p.data_pedido)} · total ${formatCurrency(p.valor_total)} · saldo ${formatCurrency(p.saldo)}`}
                chips={[
                  p.sugerido && { texto: "Sugerido pelo Hub", tom: "ok" as Tom },
                  p.valor_igual && { texto: "Mesmo valor da nota", tom: "ok" as Tom },
                  p.citado_na_nota && { texto: "Citado na nota", tom: "ok" as Tom },
                  !p.mesmo_cnpj && { texto: "Outro CNPJ do mesmo fornecedor", tom: "atencao" as Tom },
                ].filter((c): c is { texto: string; tom: Tom } => !!c)}
              />
            ))}
            <Lido>Pedidos lidos do Alvo em {formatInstanteBrt(ctx.pedidos_lidos_em)}.</Lido>
          </div>
        )}

        {ctx.contratos.map((c) => (
          <OpcoesContrato
            key={c.numero}
            c={c}
            valorNota={valor}
            travado={!!travaLista}
            escolhida={esc?.tipo === "contrato" && esc.numero === c.numero ? esc.parcela : null}
            onEscolher={(parcela) => setEscolha({ tipo: "contrato", numero: c.numero, parcela })}
            lidoEm={ctx.contratos_lidos_em}
          />
        ))}

        <Rodape onVoltar={() => ir(3)} onSeguir={() => ir(5)} rotulo="Vincular" podeSeguir={vinculoValido} />
      </Painel>
    );
  }

  // ── Passo 5 ─────────────────────────────────────────────
  if (passo === 5) {
    const ref = contratoEscolhido?.rateio_referencia;
    return (
      <Painel
        titulo="Rateio de classe e CC"
        subtitulo={
          pedidoEscolhido
            ? `Vem do pedido ${semZeros(pedidoEscolhido.numero)}.`
            : ref
              ? `Vem da última nota lançada no contrato CT ${semZeros(contratoEscolhido?.numero)}: NFS-e ${ref.nota ?? "—"} (lançamento ${ref.chave_movestq ?? "—"}, em ${formatInstanteBrt(ref.lancada_em)}). O item do contrato não tem classe.`
              : "—"
        }
      >
        {rateio.length === 0 ? (
          <Aviso tom="atencao">
            {contratoEscolhido
              ? "Nenhuma nota lançada neste contrato ainda: não há rateio de referência. A classe e o centro de custo serão informados no lançamento."
              : "O pedido não tem rateio no espelho do Hub."}
          </Aviso>
        ) : (
          <>
          <ul className="flex flex-col gap-2 sm:hidden" aria-label="Rateio">
            {rateio.map((l, i) => (
              <li key={`${l.classe}-${l.cc}-${i}`} className="rounded-md border border-border p-2.5">
                <span className="block">
                  <span className="tabular-nums">{l.classe ?? "—"}</span>{" "}
                  <span className="text-xs text-muted-foreground">{l.nome_classe ?? ""}</span>
                </span>
                <span className="block">
                  <span className="tabular-nums">{l.cc ?? "—"}</span>{" "}
                  <span className="text-xs text-muted-foreground">{l.nome_cc ?? ""}</span>
                </span>
                <span className="mt-1 flex justify-between font-medium tabular-nums">
                  <span>{(l.percentual ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%</span>
                  <span>{formatCurrency(l.valor_na_nota)}</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="hidden sm:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-2 font-medium">Classe</th>
                  <th className="py-2 pr-2 font-medium">Centro de custo</th>
                  <th className="py-2 pr-2 text-right font-medium">%</th>
                  <th className="py-2 text-right font-medium">Valor</th>
                </tr>
              </thead>
              <tbody>
                {rateio.map((l, i) => (
                  <tr key={`${l.classe}-${l.cc}-${i}`} className="border-b border-border align-top">
                    <td className="py-2 pr-2">
                      <span className="tabular-nums">{l.classe ?? "—"}</span>
                      <span className="block text-xs text-muted-foreground">{l.nome_classe ?? ""}</span>
                    </td>
                    <td className="py-2 pr-2">
                      <span className="tabular-nums">{l.cc ?? "—"}</span>
                      <span className="block text-xs text-muted-foreground">{l.nome_cc ?? ""}</span>
                    </td>
                    <td className="py-2 pr-2 text-right tabular-nums">
                      {(l.percentual ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%
                    </td>
                    <td className="py-2 text-right tabular-nums">{formatCurrency(l.valor_na_nota)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
        {rateio.length > 0 &&
          (rateioOk ? (
            <Lido>Soma = {formatCurrency(valor)} = valor da nota.</Lido>
          ) : (
            <Aviso tom="atencao">
              Os percentuais somam {somaPct.toLocaleString("pt-BR")}%, não 100%. Confira o rateio antes de lançar.
            </Aviso>
          ))}
        <Lido>Nesta versão o rateio só é mostrado. Alterar a classe ou o centro de custo chega com o motor (NFSE-L1), com permissão.</Lido>
        <Rodape onVoltar={() => ir(4)} onSeguir={() => ir(6)} rotulo="Confirmar" />
      </Painel>
    );
  }

  // ── Passo 6 ─────────────────────────────────────────────
  if (passo === 6) {
    return (
      <Painel titulo="Pagamento e datas" subtitulo="Uma parcela, com o valor a pagar.">
        <div className="flex flex-col gap-1.5">
          <Linha label="Valor a pagar" valor={formatCurrency(aPagar)} mono />
        </div>
        <label className="flex max-w-xs flex-col gap-1 text-xs text-muted-foreground">
          Vencimento
          <Input type="date" value={vencimento} onChange={(e) => setVencDigitado(e.target.value)} />
        </label>
        <Lido>
          {vencimento && vencimento === vencPadrao && parcelaEscolhida
            ? `Da parcela ${parcelaEscolhida.sequencia} do contrato. Confira com o boleto.`
            : anexosBoleto.length > 0
              ? "Informe o vencimento do boleto. No passo 3 aparece o vencimento lido do boleto."
              : "Informe o vencimento do boleto."}
        </Lido>
        <div className="flex flex-col gap-1.5">
          <Linha
            label="Pagar em"
            valor={
              pagarEm
                ? `${formatDate(pagarEm)} — ${pagarEm === vencimento ? "o vencimento já é numa terça-feira" : "terça-feira anterior ao vencimento"}`
                : "—"
            }
          />
          <Linha label="Entrada" valor={`${formatDate(hoje)} (hoje)`} />
          <Linha label="Emissão" valor={formatDate(nota.data_emissao)} />
        </div>
        {vencimento && vencimento < hoje && <Aviso tom="atencao">O vencimento já passou.</Aviso>}
        {pagarEm && pagarEm < hoje && vencimento >= hoje && (
          <Aviso tom="atencao">A terça-feira anterior ao vencimento já passou. Combine o pagamento com o financeiro.</Aviso>
        )}
        <Rodape onVoltar={() => ir(5)} onSeguir={() => ir(7)} rotulo="Confirmar" />
      </Painel>
    );
  }

  // ── Passo 7 ─────────────────────────────────────────────
  const conferencias: { texto: string; ok: boolean | null; fonte: string }[] = [
    {
      texto: "A nota ainda não está lançada no Alvo",
      ok: nota.situacao_alvo === "nao_lancada",
      fonte: `lançamentos do Alvo lidos em ${formatInstanteBrt(ctx.lancamentos_lidos_em)}`,
    },
    {
      texto: "A nota está normal no fisco (não cancelada nem substituída)",
      ok: nota.situacao_fisco === "normal",
      fonte: `Ambiente Nacional lido até ${formatInstanteBrt(adnLidoEm)}`,
    },
    pedidoEscolhido
      ? {
          texto: `Pedido ${semZeros(pedidoEscolhido.numero)} aprovado e com saldo (${formatCurrency(pedidoEscolhido.saldo)})`,
          ok: !travaLista && pedidoLiberado(pedidoEscolhido),
          fonte: `pedidos lidos em ${formatInstanteBrt(ctx.pedidos_lidos_em)}`,
        }
      : parcelaEscolhida
        ? {
            texto: `${tituloVinculo}: parcela ainda livre`,
            ok: !travaLista && parcelaEscolhida.livre,
            fonte: `parcelas lidas em ${formatInstanteBrt(ctx.contratos_lidos_em)}; notas do contrato lidas com os lançamentos`,
          }
        : { texto: "Pedido ou contrato escolhido", ok: false, fonte: "passo 4" },
    {
      texto: "Soma das classes igual ao valor da nota",
      ok: rateioOk,
      fonte: pedidoEscolhido ? "rateio do pedido" : "rateio da última nota do contrato",
    },
    {
      texto: r.tem_xml ? `Retenção igual à do XML (${formatCurrency(xmlTotal)})` : "Retenção conferida no PDF (o Hub não tem o XML)",
      ok: temRet === null ? false : r.tem_xml ? !retDifereXml : null,
      fonte: "XML da nota",
    },
    {
      texto: `Valor a pagar = valor − retenções (${formatCurrency(aPagar)})`,
      ok: temRet !== null && aPagar > 0,
      fonte: "passo 2",
    },
    // DL-7: faltar o PDF ou o boleto vira aviso (amarelo); sem boleto, a justificativa é que precisa estar lá.
    anexosNf.length > 0
      ? { texto: "PDF da nota anexado no Hub", ok: true, fonte: "anexos do Hub, agora" }
      : r.tem_xml
        ? { texto: "Sem PDF anexado: para enviar pela tela, anexe o do fornecedor no passo 3", ok: null, fonte: "o PDF gerado do XML chega na NFSE-L3" }
        : { texto: "PDF da nota: falta, e o Hub não tem o XML para gerar", ok: false, fonte: "anexos do Hub, agora" },
    ...(semBoleto
      ? [
          { texto: "Sem boleto no Hub: a nota vai sem ele", ok: null, fonte: "anexos do Hub, agora" },
          {
            texto: justificativa ? `Justificativa de ir sem boleto: "${justificativa}"` : "Justificativa de ir sem boleto: falta",
            ok: !!justificativa,
            fonte: "passo 3",
          },
        ]
      : [{ texto: "Boleto anexado no Hub", ok: true, fonte: "anexos do Hub, agora" }]),
    { texto: "Vencimento informado", ok: !!vencimento, fonte: "passo 6" },
  ];
  const tudoOk = conferencias.every((c) => c.ok !== false);
  const temAviso = conferencias.some((c) => c.ok === null);
  const anexosTexto = [
    anexosNf.length ? `PDF da nota (${anexosNf.length})` : "PDF da nota: falta",
    anexosBoleto.length ? `boleto (${anexosBoleto.length})` : justificativa ? "sem boleto, justificado" : "sem boleto, falta a justificativa",
    r.tem_xml ? "XML oficial" : "XML: falta",
  ].join(" · ");

  return (
    <Painel titulo="Conferir e enviar" subtitulo="Resumo do lançamento e o que o Hub conferiu nos espelhos dele.">
      <div className="flex flex-col gap-1.5">
        <Linha label="Nota" valor={`${nota.prestador_nome ?? "—"} · NFS-e ${nota.numero ?? "—"} · ${formatCurrency(valor)}`} />
        <Linha
          label="Vínculo"
          valor={
            parcelaEscolhida
              ? `${tituloVinculo} · vence ${formatDate(parcelaEscolhida.vencimento)} · ${formatCurrency(parcelaEscolhida.valor)}`
              : tituloVinculo
          }
        />
        <Linha
          label="Despesa"
          valor={
            rateio.length
              ? rateio
                  .map(
                    (l) =>
                      `${l.classe ?? "—"} ${l.nome_classe ?? ""} · ${l.nome_cc ?? l.cc ?? "—"} ${(l.percentual ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`,
                  )
                  .join(" · ")
              : "—"
          }
        />
        <Linha label="Retenção" valor={temRet ? formatCurrency(retTotal) : temRet === false ? "Não" : "—"} />
        <Linha label="Anexos" valor={anexosTexto} />
        {semBoleto && <Linha label="Sem boleto" valor={justificativa ?? "falta a justificativa (passo 3)"} />}
        <Linha
          label="Pagamento"
          valor={vencimento ? `${formatCurrency(aPagar)} · vence ${formatDate(vencimento)} · pagar em ${formatDate(pagarEm)}` : formatCurrency(aPagar)}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">O Hub conferiu</h3>
        <ul className="flex flex-col gap-1.5">
          {conferencias.map((c) => (
            <li key={c.texto} className="flex items-start gap-2">
              {c.ok === true ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-label="Confere" />
              ) : c.ok === false ? (
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-label="Não confere" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-label="Atenção" />
              )}
              <span className="min-w-0">
                <span className="text-foreground">{c.texto}</span>
                <span className="block text-[11px] text-muted-foreground">{c.fonte}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>

      <Aviso tom={tudoOk ? "neutro" : "atencao"}>
        {tudoOk
          ? `Tudo confere nos espelhos do Hub${temAviso ? " (os avisos em amarelo não impedem o lançamento)" : ""}. Antes de enviar, peça a prévia: o gateway confere de novo no Alvo, agora.`
          : "Há conferências que não batem (em vermelho). Corrija antes de lançar."}
      </Aviso>

      <NfseEnvioAlvo
        chave={nota.chave_acesso}
        numeroNota={nota.numero}
        fornecedor={nota.prestador_nome}
        valor={valor}
        pedido={pedidoEscolhido?.numero ?? null}
        ehContrato={Boolean(contratoEscolhido)}
        comRetencao={temRet === true || xmlTotal > 0}
        anexosNf={anexosNf}
        anexosBoleto={anexosBoleto}
        justificativa={justificativa}
        vencimento={vencimento}
        conferenciasOk={tudoOk}
        lancadaAntes={lancadaAqui}
        onLancada={marcarLancada}
      />

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" size="sm" onClick={() => ir(6)}>
            Voltar
          </Button>
          <Button variant="ghost" size="sm" onClick={voltarALista}>
            Lançar outra nota
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={reconferir} disabled={reconferindo} className="gap-1">
            {reconferindo ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Conferir de novo
          </Button>
        </div>
      </div>
      <Lido>
        Os lançamentos e o contas a pagar do Alvo são lidos às {HORARIOS_LEITURA_TITULOS}. Lançamento feito no Alvo depois da
        última leitura ainda não aparece aqui.
      </Lido>
    </Painel>
  );
}

function SecaoAnexo({ titulo, selo, children }: { titulo: string; selo: { texto: string; tom: Tom }; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-md border border-border p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">{titulo}</h3>
        <Chip tom={selo.tom}>{selo.texto}</Chip>
      </div>
      {children}
    </div>
  );
}

function OpcoesContrato({
  c,
  valorNota,
  travado,
  escolhida,
  onEscolher,
  lidoEm,
}: {
  c: ContratoContexto;
  valorNota: number;
  travado: boolean;
  escolhida: number | null;
  onEscolher: (parcela: number) => void;
  lidoEm: string | null;
}) {
  const [verTodas, setVerTodas] = useState(false);
  const livres = c.parcelas.filter((p) => p.livre);
  const usadas = c.parcelas.filter((p) => !p.livre);
  // Até 2 parcelas depois da sugerida (as anteriores livres ficam sempre à vista); o resto num botão.
  const ancora = c.parcela_sugerida ?? livres[0]?.sequencia ?? 0;
  const visiveis = verTodas ? livres : livres.filter((p) => p.sequencia <= ancora + 2 || p.sequencia === escolhida);
  const escondidas = livres.length - visiveis.length;
  const recolhe = livres.some((p) => !(p.sequencia <= ancora + 2 || p.sequencia === escolhida));
  return (
    <div className="flex flex-col gap-2" role="radiogroup" aria-label={`Contrato CT ${semZeros(c.numero)}`}>
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Contrato CT {semZeros(c.numero)} · {c.descricao ?? c.objeto ?? "—"}
      </h3>
      <Lido>
        {c.objeto && c.objeto !== c.descricao ? `${c.objeto} · ` : ""}vigência {formatDate(c.inicio_vigencia)} a{" "}
        {formatDate(c.fim_vigencia)} · {c.parcelas.length} parcelas · valor {formatCurrency(c.valor_atual)}
      </Lido>
      {usadas.length > 0 && (
        <Lido>
          Parcelas com nota:{" "}
          {usadas
            .map((p) => `${p.sequencia} (${p.notas.map((n) => n.numero ?? "—").join(", ") || "sem número"})`)
            .join(" · ")}
          .
        </Lido>
      )}
      {c.livres_anteriores > 0 && (
        <Aviso tom="atencao">
          {c.livres_anteriores === 1 ? "Há 1 parcela livre" : `Há ${c.livres_anteriores} parcelas livres`} com vencimento antes da
          sugerida. Confira qual parcela esta nota paga.
        </Aviso>
      )}
      {livres.length === 0 ? (
        <Aviso tom="atencao">Todas as parcelas deste contrato já têm nota.</Aviso>
      ) : (
        visiveis.map((p) => (
          <Opcao
            key={p.sequencia}
            marcada={escolhida === p.sequencia}
            bloqueada={travado}
            onEscolher={() => onEscolher(p.sequencia)}
            titulo={`Parcela ${p.sequencia} de ${c.parcelas.length}`}
            detalhe={`vence ${formatDate(p.vencimento)} · competência ${formatDate(p.competencia)} · ${formatCurrency(p.valor)}`}
            chips={[
              p.sequencia === c.parcela_sugerida && { texto: "Sugerida pelo Hub", tom: "ok" as Tom },
              p.valor != null && Math.abs(p.valor - valorNota) <= 0.01
                ? { texto: "Mesmo valor da nota", tom: "ok" as Tom }
                : { texto: "Valor diferente da nota", tom: "atencao" as Tom },
            ].filter((x): x is { texto: string; tom: Tom } => !!x)}
          />
        ))
      )}
      {recolhe && (
        <div>
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setVerTodas(!verTodas)}>
            {verTodas ? "Mostrar menos parcelas" : `Ver as outras ${escondidas} parcelas livres`}
          </Button>
        </div>
      )}
      <Lido>Parcelas dos contratos lidas do Alvo em {formatInstanteBrt(lidoEm)}; as notas de cada parcela, com os lançamentos.</Lido>
    </div>
  );
}
