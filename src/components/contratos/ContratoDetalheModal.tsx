/**
 * Modal de detalhe do contrato (PLANO-CONTRATOS §5, aprovado pelo Pedro em 04/12/2026).
 * Lê `contrato_detalhe` (CT-5), que já vem sem os campos que enganam (§3.4).
 * Fora por ora (decisão 6): aviso de "vigência encerrada".
 */
import { useEffect, useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AlertTriangle, CheckCircle2, Clock, FileText, Loader2, ThumbsDown, ThumbsUp } from "lucide-react";
import { formatCurrency, formatDate, formatDoc, formatInstanteBrt } from "@/components/nfse/nfseFormatos";
import { buscarDetalheContrato, type DetalheContrato, type EventoHistorico } from "@/services/contratosService";

const fmtQtd = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 4 });
const fmtPct = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : `${Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;

/** Status do contrato no Alvo (livro). */
export function StatusContratoBadge({ status }: { status: string | null }) {
  const s = status ?? "—";
  const cls =
    s === "Ativo"
      ? "border-success text-success"
      : s === "Em Espera"
        ? "border-warning text-warning"
        : s === "Cancelado" || s === "Encerrado" || s === "Bloqueado"
          ? "border-destructive text-destructive"
          : "";
  return (
    <Badge variant="outline" className={`text-[10px] ${cls}`}>
      {s}
    </Badge>
  );
}

/** Situação do contrato no Hub (espelho) — não confundir com o status do Alvo. */
export function ExcluidoNoAlvoBadge({ ausenteDesde }: { ausenteDesde: string | null }) {
  if (!ausenteDesde) return null;
  return (
    <Badge variant="outline" className="border-warning text-[10px] text-warning" title={`O Alvo não tem mais este contrato desde ${formatInstanteBrt(ausenteDesde)}`}>
      Excluído no Alvo
    </Badge>
  );
}

function Campo({ rotulo, valor }: { rotulo: string; valor: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-muted-foreground">{rotulo}</p>
      <p className="truncate text-sm">{valor === null || valor === undefined || valor === "" ? "—" : valor}</p>
    </div>
  );
}

function Objeto({ texto }: { texto: string | null }) {
  const [aberto, setAberto] = useState(false);
  if (!texto) return <p className="text-sm text-muted-foreground">—</p>;
  const longo = texto.length > 320;
  return (
    <div>
      <p className="whitespace-pre-wrap text-sm">{longo && !aberto ? `${texto.slice(0, 320)}…` : texto}</p>
      {longo && (
        <button type="button" className="mt-1 text-xs text-primary hover:underline" onClick={() => setAberto(!aberto)}>
          {aberto ? "ver menos" : "ver mais"}
        </button>
      )}
    </div>
  );
}

function LinhaDoTempo({ eventos }: { eventos: EventoHistorico[] }) {
  if (eventos.length === 0) return <p className="text-sm text-muted-foreground">Sem histórico no Alvo.</p>;
  return (
    <ol className="space-y-2">
      {eventos.map((e, i) => {
        const Icone = e.tipo === "aprovacao" ? ThumbsUp : e.tipo === "reprovacao" ? ThumbsDown : e.tipo === "status" ? Clock : FileText;
        const cor = e.tipo === "aprovacao" ? "text-success" : e.tipo === "reprovacao" ? "text-destructive" : "text-muted-foreground";
        let texto: ReactNode;
        if (e.tipo === "status") texto = <>Status passou a <strong>{e.status}</strong></>;
        else if (e.tipo === "aprovacao" && e.pessoa) texto = <>Aprovado por <strong>{e.pessoa}</strong></>;
        else if (e.tipo === "reprovacao" && e.pessoa)
          texto = (
            <>
              Reprovado por <strong>{e.pessoa}</strong>
              {e.motivo ? <span className="block text-xs text-muted-foreground">Motivo: {e.motivo}</span> : null}
            </>
          );
        else texto = <span className="whitespace-pre-wrap">{e.texto || "—"}</span>;
        return (
          <li key={i} className={`flex gap-2 rounded-md border p-2 ${e.tipo === "reprovacao" ? "border-destructive/40 bg-destructive/5" : ""}`}>
            <Icone className={`mt-0.5 h-4 w-4 shrink-0 ${cor}`} />
            <div className="min-w-0 text-sm">
              <div>{texto}</div>
              <div className="text-[11px] text-muted-foreground">
                {formatInstanteBrt(e.quando)}
                {e.usuario ? ` · registrado por ${e.usuario}` : ""}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Conteudo({ d }: { d: DetalheContrato }) {
  const c = d.contrato;
  const prorrogada = d.vigencia.prorrogacao && d.vigencia.prorrogacao !== d.vigencia.fim;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { label: "Valor inicial", value: formatCurrency(d.valores.inicial) },
          { label: "Aditivos", value: formatCurrency(d.valores.aditivo) },
          { label: "Valor atual", value: formatCurrency(d.valores.atual) },
          {
            label: "Parcelas no financeiro",
            value: d.resumo_parcelas.quantidade ? `${d.resumo_parcelas.com_titulo_no_financeiro} de ${d.resumo_parcelas.quantidade} geradas` : "—",
          },
        ].map((k) => (
          <Card key={k.label}>
            <CardContent className="p-3">
              <p className="text-[11px] text-muted-foreground">{k.label}</p>
              <p className="truncate text-sm font-semibold tabular-nums">{k.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Tabs defaultValue="resumo">
        <TabsList className="flex h-auto flex-wrap">
          <TabsTrigger value="resumo">Resumo</TabsTrigger>
          <TabsTrigger value="itens">Itens ({d.itens.length})</TabsTrigger>
          <TabsTrigger value="classes">Classe e rateio</TabsTrigger>
          <TabsTrigger value="parcelas">Parcelas ({d.parcelas.length})</TabsTrigger>
          <TabsTrigger value="aprovacao">Aprovação e histórico</TabsTrigger>
        </TabsList>

        <TabsContent value="resumo" className="space-y-4">
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Vigência</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <Campo rotulo="Início" valor={formatDate(d.vigencia.inicio)} />
              <Campo rotulo="Fim" valor={formatDate(d.vigencia.fim)} />
              <Campo rotulo="Prorrogação" valor={formatDate(d.vigencia.prorrogacao)} />
              <Campo rotulo="Tipo" valor={d.vigencia.tipo} />
              <Campo rotulo="Renovação" valor={d.vigencia.renovacao} />
            </div>
            {prorrogada && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                Vale até {formatDate(d.vigencia.fim_efetivo)} (data de prorrogação).
              </p>
            )}
          </section>
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Objeto</h3>
            <Objeto texto={c.objeto} />
          </section>
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Pagamento</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <Campo rotulo="Periodicidade" valor={d.pagamento.periodo_vencimento} />
              <Campo rotulo="Dia de vencimento" valor={d.pagamento.dia_base} />
              <Campo rotulo="Tipo de vencimento" valor={d.pagamento.tipo_vencimento} />
              <Campo rotulo="Condição de pagamento" valor={d.pagamento.codigo_cond_pag} />
              <Campo rotulo="Integração" valor={d.pagamento.integracao} />
            </div>
          </section>
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Cadastro</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Campo rotulo="Data do contrato" valor={formatDate(c.data_contrato)} />
              <Campo rotulo="Cadastrado por" valor={c.cadastrado_por} />
              <Campo rotulo="Arquivo do contrato (no Alvo)" valor={c.arquivo ? <span title={c.arquivo}>{c.arquivo}</span> : null} />
            </div>
          </section>
        </TabsContent>

        <TabsContent value="itens">
          {d.itens.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sem itens lidos do Alvo.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-[11px]">#</TableHead>
                    <TableHead className="text-[11px]">Produto / serviço</TableHead>
                    <TableHead className="text-right text-[11px]">Qtde</TableHead>
                    <TableHead className="text-right text-[11px]">Unitário</TableHead>
                    <TableHead className="text-right text-[11px]">Valor atual</TableHead>
                    <TableHead className="text-[11px]">Vigência do item</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.itens.map((i) => (
                    <TableRow key={i.sequencia}>
                      <TableCell className="text-xs">{i.sequencia}</TableCell>
                      <TableCell className="text-xs">
                        <div className="font-medium">{i.nome_produto || "—"}</div>
                        <div className="text-[10px] text-muted-foreground">{i.codigo_produto}</div>
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        {fmtQtd(i.quantidade)} {i.unidade ?? ""}
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{formatCurrency(i.valor_unitario)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{formatCurrency(i.valor_atual)}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs">
                        {formatDate(i.vigencia_inicial)} a {formatDate(i.vigencia_final)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="classes" className="space-y-3">
          {d.classes.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sem classe de despesa lida do Alvo.</p>
          ) : (
            d.classes.map((cl) => (
              <div key={cl.codigo_classe ?? ""} className="rounded-md border">
                <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2 text-sm">
                  <span>
                    <span className="font-medium">{cl.codigo_classe}</span> {cl.nome_classe ? `· ${cl.nome_classe}` : ""}
                  </span>
                  <span className="tabular-nums">{formatCurrency(cl.valor)}</span>
                </div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-[11px]">Centro de custo</TableHead>
                      <TableHead className="text-right text-[11px]">%</TableHead>
                      <TableHead className="text-right text-[11px]">Valor</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {cl.rateio.map((r) => (
                      <TableRow key={r.codigo_cc ?? ""}>
                        <TableCell className="text-xs">
                          <div className="font-medium">{r.nome_cc || "—"}</div>
                          <div className="text-[10px] text-muted-foreground">{r.codigo_cc}</div>
                        </TableCell>
                        <TableCell className="text-right text-xs tabular-nums">{fmtPct(r.percentual)}</TableCell>
                        <TableCell className="text-right text-xs tabular-nums">{formatCurrency(r.valor)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ))
          )}
        </TabsContent>

        <TabsContent value="parcelas">
          {d.parcelas.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sem parcelas no Alvo.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-[11px]">#</TableHead>
                    <TableHead className="text-[11px]">Competência</TableHead>
                    <TableHead className="text-[11px]">Vencimento</TableHead>
                    <TableHead className="text-right text-[11px]">Valor</TableHead>
                    <TableHead className="text-[11px]">Título no financeiro</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.parcelas.map((p) => (
                    <TableRow key={p.sequencia}>
                      <TableCell className="text-xs">{p.sequencia}</TableCell>
                      <TableCell className="text-xs">{formatDate(p.competencia)}</TableCell>
                      <TableCell className="text-xs">{formatDate(p.vencimento)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{formatCurrency(p.valor)}</TableCell>
                      <TableCell className="text-xs">
                        {p.chave_docfin ? `chave ${p.chave_docfin}` : <span className="text-muted-foreground">não gerado</span>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={3} className="text-xs">
                      Soma das parcelas{" "}
                      {d.resumo_parcelas.soma_igual_valor_atual ? (
                        <span className="text-success">
                          <CheckCircle2 className="inline h-3 w-3" /> igual ao valor atual
                        </span>
                      ) : (
                        <span className="text-warning">
                          <AlertTriangle className="inline h-3 w-3" /> diferente do valor atual ({formatCurrency(d.valores.atual)})
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right text-xs font-semibold tabular-nums">{formatCurrency(d.resumo_parcelas.soma)}</TableCell>
                    <TableCell />
                  </TableRow>
                </TableFooter>
              </Table>
              <p className="mt-2 text-[11px] text-muted-foreground">
                Se a parcela foi paga não aparece aqui: o contrato não acompanha o pagamento — isso fica no título do financeiro.
              </p>
            </div>
          )}
        </TabsContent>

        <TabsContent value="aprovacao" className="space-y-3">
          {c.aguardando_aprovacao_de && (
            <Badge variant="outline" className="border-warning text-warning">
              Aguardando aprovação de {c.aguardando_aprovacao_de}
            </Badge>
          )}
          <LinhaDoTempo eventos={d.historico} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

export function ContratoDetalheModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const [det, setDet] = useState<DetalheContrato | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let vivo = true;
    setDet(null);
    setErro(null);
    buscarDetalheContrato(id)
      .then((d) => {
        if (!vivo) return;
        if (d) setDet(d);
        else setErro("Contrato não encontrado.");
      })
      .catch((e) => vivo && setErro(e instanceof Error ? e.message : String(e)));
    return () => {
      vivo = false;
    };
  }, [id]);

  const c = det?.contrato;
  return (
    <Dialog open={id !== null} onOpenChange={(aberto) => !aberto && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <span>Contrato {c?.numero_alvo ?? ""}</span>
            {c && <StatusContratoBadge status={c.status} />}
            {c && <ExcluidoNoAlvoBadge ausenteDesde={c.ausente_desde} />}
          </DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-0.5 text-left">
              {c?.descricao && <p className="font-medium text-foreground">{c.descricao}</p>}
              {det && (
                <p>
                  {det.entidade.nome || "(entidade sem nome no Hub)"} · {det.entidade.codigo}
                  {det.entidade.cnpj ? ` · ${formatDoc(det.entidade.cnpj)}` : ""}
                  {c?.tipo_contrato ? ` · ${c.tipo_contrato}` : ""}
                  {c?.contrato_pag_rec ? ` · ${c.contrato_pag_rec === "PAG" ? "A pagar" : c.contrato_pag_rec === "REC" ? "A receber" : c.contrato_pag_rec}` : ""}
                </p>
              )}
              {c && <p className="text-[11px]">Lido do Alvo em {formatInstanteBrt(c.lido_do_alvo_em)}</p>}
            </div>
          </DialogDescription>
        </DialogHeader>
        {erro ? (
          <p className="text-sm text-destructive">Não foi possível abrir o contrato: {erro}</p>
        ) : !det ? (
          <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando o contrato…
          </div>
        ) : (
          <Conteudo d={det} />
        )}
      </DialogContent>
    </Dialog>
  );
}
