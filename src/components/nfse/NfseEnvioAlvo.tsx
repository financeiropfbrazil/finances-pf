/**
 * NFSE-L1-B (PLANO-NFSE, 21/12/2026) — o passo 7 da tela "Lançar NFS-e" ligado ao motor do gateway (erp-proxy v8).
 *
 * 1. Confere os pré-requisitos desta versão: nota de pedido (contrato e retenção são a NFSE-L5), PDF da nota anexado
 *    no Hub (o gerado do XML é a NFSE-L3), vencimento, boleto ou justificativa, conferências do Hub sem vermelho, e
 *    a pessoa na lista do gateway.
 * 2. "Pedir a prévia": o gateway lê o Alvo agora, monta o lançamento e diz de onde veio cada campo, sem gravar.
 * 3. "Enviar ao Alvo" (com confirmação): o gateway monta de novo e grava só se for o mesmo da prévia, uma vez só.
 * Resultado incerto trava a tela: não reenviar, conferir no Alvo.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Loader2, Send, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { AnexoNfse } from "@/services/nfseRecebidasService";
import {
  anexoMaisRecente,
  lancarTela,
  previaTela,
  saudeTela,
  type EscolhasTela,
  type FalhaTela,
  type LancadaTela,
  type PreviaTela,
} from "@/services/nfseTelaService";
import { formatCurrency, formatDate } from "@/components/nfse/nfseFormatos";

export interface NfseEnvioAlvoProps {
  chave: string;
  numeroNota: string | null;
  fornecedor: string | null;
  valor: number;
  /** Número do pedido escolhido no passo 4 (null = não é nota de pedido). */
  pedido: string | null;
  ehContrato: boolean;
  /** A pessoa disse que tem retenção, ou o XML traz retenção. */
  comRetencao: boolean;
  anexosNf: AnexoNfse[];
  anexosBoleto: AnexoNfse[];
  justificativa: string | null;
  /** AAAA-MM-DD, ou "" quando falta. */
  vencimento: string;
  /** As conferências do Hub no passo 7 sem nenhum vermelho. */
  conferenciasOk: boolean;
  /** Lançada nesta sessão da tela (o número do lançamento): não deixa enviar de novo, mesmo voltando de passo. */
  lancadaAntes?: number | null;
  /** Depois de lançada: a página guarda o lançamento e relê a lista. */
  onLancada?: (chaveMovEstq: number) => void;
}

const TRAVAM = new Set(["incerta", "incerta_rede", "aguardando_conferencia"]);
// O projeto compila sem `strict`: a união não estreita sozinha pelo campo `ok`.
const ehPrevia = (r: PreviaTela | FalhaTela): r is PreviaTela => r.ok === true;
const ehLancada = (r: LancadaTela | FalhaTela): r is LancadaTela => r.ok === true;

function Caixa({ tom, titulo, children }: { tom: "ok" | "erro" | "atencao"; titulo: string; children?: ReactNode }) {
  const Icone = tom === "ok" ? CheckCircle2 : tom === "erro" ? XCircle : AlertTriangle;
  return (
    <div
      role={tom === "erro" ? "alert" : "status"}
      className={cn(
        "flex gap-2 rounded-md border p-2 text-xs",
        tom === "ok" && "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200",
        tom === "erro" && "border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200",
        tom === "atencao" && "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
      )}
    >
      <Icone className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 break-words">
        <p className="font-medium">{titulo}</p>
        {children}
      </div>
    </div>
  );
}

function Lista({ itens }: { itens: string[] }) {
  if (!itens.length) return null;
  return (
    <ul className="mt-1 list-disc space-y-0.5 pl-4">
      {itens.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  );
}

function tituloDaFalha(f: FalhaTela): { tom: "erro" | "atencao"; titulo: string } {
  switch (f.resultado) {
    case "recusada_pelo_gateway":
      return { tom: "erro", titulo: "O gateway recusou antes de falar com o Alvo. Nada foi gravado." };
    case "recusada_pelo_alvo":
      return { tom: "erro", titulo: "O Alvo recusou o lançamento. Nada foi gravado." };
    case "ja_lancada":
      return { tom: "atencao", titulo: "Esta nota já está lançada no Alvo." };
    case "ja_tem_titulo":
      return { tom: "atencao", titulo: "Já existe título no Alvo com o número desta nota." };
    case "previa_mudou":
      return { tom: "atencao", titulo: "O lançamento mudou desde a prévia. Nada foi gravado: peça a prévia de novo e confira." };
    case "incerta":
    case "incerta_rede":
      return { tom: "erro", titulo: "Resultado incerto: NÃO reenvie. O Alvo pode ter gravado." };
    case "aguardando_conferencia":
      return { tom: "erro", titulo: "Uma tentativa anterior desta nota ficou incerta. Confira no Alvo antes de qualquer coisa." };
    case "ocupada":
      return { tom: "atencao", titulo: "Outro lançamento está em andamento. Tente de novo em instantes." };
    case "limite":
      return { tom: "atencao", titulo: "Limite de lançamentos por hora atingido." };
    case "nao_autorizado":
      return { tom: "erro", titulo: "Você não está na lista de quem lança pela tela." };
    case "rota_desligada":
      return { tom: "erro", titulo: "O lançamento pela tela está desligado no gateway." };
    case "sem_sessao":
      return { tom: "erro", titulo: "Sessão expirada: entre de novo no Hub." };
    default:
      return { tom: "erro", titulo: "Não foi enviado ao Alvo." };
  }
}

function Falha({ f }: { f: FalhaTela }) {
  const { tom, titulo } = tituloDaFalha(f);
  const itens = [
    ...(f.erros ?? []),
    ...(f.erro ? [f.erro] : []),
    ...(f.mensagens ?? []).map((m) => `Alvo: ${m}`),
    ...(f.movestq ?? []).map((m) => `Lançamento ${m.chave} · NFS-e ${m.numero}${m.data_entrada ? ` · entrada ${formatDate(m.data_entrada)}` : ""}`),
    ...(f.titulos ?? []).map((t) => `Título ${t.chave} · ${t.tipo} · ${t.numero} · ${formatCurrency(t.valor)}`),
    ...(f.orientacao ? [f.orientacao] : []),
    ...(f.travada_ate ? [`A nota fica travada no gateway até ${new Date(f.travada_ate).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}.`] : []),
  ];
  return (
    <Caixa tom={tom} titulo={titulo}>
      <Lista itens={[...new Set(itens)]} />
    </Caixa>
  );
}

function Previa({ p, avisoPdf, avisoBoleto }: { p: PreviaTela; avisoPdf: string | null; avisoBoleto: string | null }) {
  return (
    <div className="flex flex-col gap-2 rounded-md border border-border bg-muted/30 p-2">
      <p className="text-xs font-semibold text-foreground">
        Prévia do gateway — o que vai ser gravado no Alvo
        <span className="block text-[11px] font-normal text-muted-foreground">
          Lida do Alvo agora; vale só hoje ({formatDate(p.vale_ate)}). Nada foi gravado.
        </span>
      </p>
      <dl className="grid grid-cols-1 gap-x-3 gap-y-1.5 text-xs sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
        {p.origem.map((o) => (
          <div key={o.campo} className="contents">
            <dt className="text-muted-foreground">{o.campo}</dt>
            <dd className="min-w-0 break-words text-foreground">
              {o.valor}
              <span className="block text-[11px] text-muted-foreground">{o.fonte}</span>
            </dd>
          </div>
        ))}
        <div className="contents">
          <dt className="text-muted-foreground">Observação no Alvo</dt>
          <dd className="min-w-0 break-words font-mono text-[11px] text-foreground">{p.observacao_prevista ?? "—"}</dd>
        </div>
        <div className="contents">
          <dt className="text-muted-foreground">Anexos que vão</dt>
          <dd className="min-w-0 break-words text-foreground">
            {p.arquivos.map((a) => (
              <span key={a.campo} className="block">
                {a.nome}
                {a.principal ? " (principal)" : ""}
              </span>
            ))}
          </dd>
        </div>
      </dl>
      {[...p.avisos, ...(avisoPdf ? [avisoPdf] : []), ...(avisoBoleto ? [avisoBoleto] : [])].length > 0 && (
        <Caixa tom="atencao" titulo="Avisos (não impedem o lançamento)">
          <Lista itens={[...p.avisos, ...(avisoPdf ? [avisoPdf] : []), ...(avisoBoleto ? [avisoBoleto] : [])]} />
        </Caixa>
      )}
    </div>
  );
}

function Lancada({ l }: { l: LancadaTela }) {
  const c = l.conferencia;
  const itens = [
    ...(l.titulos?.length ? [`Título no financeiro: ${l.titulos.map((t) => `${t.chave} (${formatCurrency(t.valor)})`).join(", ")}`] : []),
    ...(c?.parcelas ?? []).map((p) => `Parcela ${p.duplicata}: ${formatCurrency(p.valor)} · vence ${formatDate(p.vencimento)} · pagar em ${formatDate(p.prorrogacao)}`),
    ...(c ? [`Classes: ${c.classes.map((x) => `${x.classe} ${formatCurrency(x.valor)}`).join(" · ")}`, `Anexos gravados: ${c.anexos.length}`] : ["Não consegui ler o lançamento de volta: confira no Alvo."]),
    ...(l.observacao ? [`Observação: ${l.observacao}`] : []),
    ...l.mensagens.map((m) => `Alvo: ${m}`),
  ];
  return (
    <Caixa tom="ok" titulo={`Lançada no Alvo: lançamento ${l.chave}${l.usuario_alvo ? ` (usuário ${l.usuario_alvo})` : ""}.`}>
      <Lista itens={itens} />
      <p className="mt-1 text-[11px]">A lista do Hub mostra a nota como lançada depois da próxima leitura dos lançamentos do Alvo.</p>
    </Caixa>
  );
}

export function NfseEnvioAlvo(props: NfseEnvioAlvoProps) {
  const { chave, numeroNota, fornecedor, valor, pedido, ehContrato, comRetencao, anexosNf, anexosBoleto, justificativa, vencimento, conferenciasOk, lancadaAntes, onLancada } = props;
  const saude = useQuery({ queryKey: ["nfse-tela-saude"], queryFn: saudeTela, staleTime: 5 * 60_000, retry: false });

  const pdf = anexoMaisRecente(anexosNf);
  const boleto = anexoMaisRecente(anexosBoleto);
  const escolhas: EscolhasTela | null = pedido && vencimento
    ? { chave, pedido, sequencia_item: null, vencimento, boleto: Boolean(boleto), justificativa_sem_boleto: boleto ? null : justificativa }
    : null;
  const entrada = JSON.stringify({ escolhas, pdf: pdf?.id ?? null, boleto: boleto?.id ?? null });

  const bloqueios: string[] = [];
  if (ehContrato) bloqueios.push("Nota de contrato: o envio pela tela chega com a NFSE-L5. Por ora, lance no Alvo.");
  else if (!pedido) bloqueios.push("Escolha o pedido no passo 4.");
  if (comRetencao) bloqueios.push("Nota com retenção: o envio pela tela chega com a NFSE-L5. Por ora, lance no Alvo.");
  if (!pdf) bloqueios.push("Anexe o PDF da nota no passo 3 (o PDF gerado do XML chega na NFSE-L3).");
  if (!vencimento) bloqueios.push("Informe o vencimento no passo 6.");
  if (!boleto && !justificativa) bloqueios.push("Sem boleto: salve a justificativa no passo 3.");
  if (!conferenciasOk) bloqueios.push("Há conferências do Hub em vermelho: corrija antes.");
  const saudeOk = saude.data?.estado === "ligada";

  const [previa, setPrevia] = useState<PreviaTela | null>(null);
  const [falha, setFalha] = useState<FalhaTela | null>(null);
  const [resultado, setResultado] = useState<LancadaTela | FalhaTela | null>(null);
  const [pedindo, setPedindo] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [previaDe, setPreviaDe] = useState<string | null>(null);

  // Mudou a nota, o pedido, o vencimento, o boleto, a justificativa ou o PDF: a prévia antiga não vale mais.
  useEffect(() => {
    if (previaDe !== null && previaDe !== entrada) {
      setPrevia(null);
      setFalha(null);
      setPreviaDe(null);
    }
  }, [entrada, previaDe]);

  const travado = Boolean(lancadaAntes) || (resultado !== null && (resultado.ok || TRAVAM.has(resultado.resultado)));
  const podePedir = !bloqueios.length && saudeOk && Boolean(escolhas) && !pedindo && !enviando && !travado;
  const podeEnviar = podePedir && previa !== null && previaDe === entrada;

  const pedirPrevia = async () => {
    if (!escolhas) return;
    setPedindo(true);
    setFalha(null);
    setResultado(null);
    try {
      const r = await previaTela(escolhas);
      setPreviaDe(entrada);
      if (ehPrevia(r)) {
        setPrevia(r);
      } else {
        setPrevia(null);
        setFalha(r);
      }
    } finally {
      setPedindo(false);
    }
  };

  const enviar = async () => {
    if (!escolhas || !previa || !pdf) return;
    setConfirmar(false);
    setEnviando(true);
    try {
      const r = await lancarTela(escolhas, previa.marca, { pdf, boleto });
      setResultado(r);
      if (ehLancada(r)) onLancada?.(r.chave);
      else if (r.resultado === "previa_mudou") {
        setPrevia(null);
        setPreviaDe(null);
      }
    } finally {
      setEnviando(false);
    }
  };

  const avisoPdf = anexosNf.length > 1 && pdf ? `Há ${anexosNf.length} PDFs da nota no Hub: vai o mais recente ("${pdf.nome_original}").` : null;
  const avisoBoleto = anexosBoleto.length > 1 && boleto ? `Há ${anexosBoleto.length} boletos no Hub: vai o mais recente ("${boleto.nome_original}").` : null;
  const nArquivos = 2 + (boleto ? 1 : 0);

  const resumoNota = useMemo(
    () => `NFS-e ${numeroNota ?? "—"} de ${fornecedor ?? "—"}, ${formatCurrency(valor)}`,
    [numeroNota, fornecedor, valor],
  );

  return (
    <section className="flex flex-col gap-2 rounded-md border border-border p-3" aria-label="Enviar ao Alvo">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Enviar ao Alvo</h3>

      {bloqueios.length > 0 && (
        <Caixa tom="atencao" titulo="Ainda não dá para enviar esta nota pela tela">
          <Lista itens={bloqueios} />
        </Caixa>
      )}
      {saude.isLoading && <p className="text-xs text-muted-foreground">Conferindo se você pode lançar pela tela…</p>}
      {saude.data && saude.data.estado !== "ligada" && <Caixa tom="erro" titulo={saude.data.mensagem} />}

      {falha && <Falha f={falha} />}
      {previa && previaDe === entrada && !resultado?.ok && <Previa p={previa} avisoPdf={avisoPdf} avisoBoleto={avisoBoleto} />}
      {resultado && (ehLancada(resultado) ? <Lancada l={resultado} /> : <Falha f={resultado} />)}
      {!resultado && lancadaAntes ? (
        <Caixa tom="ok" titulo={`Lançada no Alvo nesta sessão: lançamento ${lancadaAntes}.`}>
          <p className="mt-1 text-[11px]">Para outra nota, volte à lista.</p>
        </Caixa>
      ) : null}

      {!travado && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" size="sm" onClick={pedirPrevia} disabled={!podePedir} className="gap-1">
            {pedindo && <Loader2 className="h-4 w-4 animate-spin" />}
            {previa && previaDe === entrada ? "Pedir a prévia de novo" : "Pedir a prévia ao Alvo"}
          </Button>
          <Button size="sm" onClick={() => setConfirmar(true)} disabled={!podeEnviar} className="gap-1">
            {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Enviar ao Alvo
          </Button>
        </div>
      )}
      <p className="text-[11px] text-muted-foreground">
        A prévia não grava nada. O envio grava no Alvo de produção, uma vez só, exatamente o que a prévia mostrou: se algo
        mudou no Alvo desde a prévia, o gateway recusa e pede outra.
      </p>

      <Dialog open={confirmar} onOpenChange={setConfirmar}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Gravar no Alvo?</DialogTitle>
            <DialogDescription>
              {resumoNota}, com {nArquivos} anexos{boleto ? "" : " (sem boleto, com a justificativa na observação)"}. O lançamento é
              gravado uma vez só. Se a resposta vier incerta, não reenvie: confira no Alvo.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmar(false)}>
              Cancelar
            </Button>
            <Button onClick={enviar} className="gap-1">
              <Send className="h-4 w-4" /> Gravar no Alvo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
