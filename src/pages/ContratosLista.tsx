/**
 * Contratos › Lista de Contratos (PLANO-CONTRATOS CT-6; decisões do Pedro de 04/12/2026, §2).
 * Contratos da P&F no Alvo (módulo CT), espelho só leitura. Ordem decrescente pelo número do Alvo.
 * Período De/Até por "Data do contrato" (padrão) ou "Vigência" (vigentes em algum momento do período,
 * fim = data de prorrogação) — esse filtro roda no banco (contratos_listar); status e busca, na tela.
 * Clique na linha abre o modal de detalhe (§5).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertTriangle, CheckCircle2, FileSignature, Hourglass, Loader2, RefreshCw, Wallet } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { PeriodoPicker, type Periodo } from "@/components/PeriodoPicker";
import { formatCurrency, formatDate, formatDoc, formatInstanteBrt } from "@/components/nfse/nfseFormatos";
import { ContratoDetalheModal, ExcluidoNoAlvoBadge, StatusContratoBadge } from "@/components/contratos/ContratoDetalheModal";
import { listarContratos, type BaseData, type ContratoLinha, type ResultadoContratos } from "@/services/contratosService";

const ContratosLista = () => {
  const { toast } = useToast();
  const [periodo, setPeriodo] = useState<Periodo>({ de: null, ate: null }); // Todo o histórico
  const [base, setBase] = useState<BaseData>("contrato");
  const [dados, setDados] = useState<ResultadoContratos | null>(null);
  const [loading, setLoading] = useState(false);
  const [busca, setBusca] = useState("");
  const [filtroStatus, setFiltroStatus] = useState<string>("todos");
  const [aberto, setAberto] = useState<string | null>(null);

  const fetchRows = useCallback(async () => {
    setLoading(true);
    try {
      setDados(await listarContratos({ de: periodo.de, ate: periodo.ate, base }));
    } catch (e) {
      setDados(null);
      toast({ title: "Erro ao carregar os contratos", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [periodo.de, periodo.ate, base, toast]);

  useEffect(() => {
    fetchRows();
  }, [fetchRows]);

  const statusDisponiveis = useMemo(
    () => Array.from(new Set((dados?.linhas ?? []).map((c) => c.status ?? "—"))).sort((a, b) => a.localeCompare(b, "pt-BR")),
    [dados],
  );

  const filtered = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const digitos = busca.replace(/\D/g, "");
    return (dados?.linhas ?? []).filter((c) => {
      if (filtroStatus !== "todos" && (c.status ?? "—") !== filtroStatus) return false;
      if (!termo) return true;
      return (
        (c.descricao ?? "").toLowerCase().includes(termo) ||
        (c.entidade_nome ?? "").toLowerCase().includes(termo) ||
        (c.codigo_entidade ?? "") === busca.trim() ||
        (/^\d+$/.test(busca.trim()) && c.numero === Number(busca.trim())) ||
        (digitos.length >= 5 && (c.entidade_cnpj ?? "").replace(/\D/g, "").includes(digitos))
      );
    });
  }, [dados, busca, filtroStatus]);

  // Valor: contrato excluído no Alvo fica fora da soma.
  const resumo = useMemo(() => {
    const vivos = filtered.filter((c) => !c.ausente_desde);
    return {
      contratos: filtered.length,
      valor: vivos.reduce((s, c) => s + (Number(c.valor_atual) || 0), 0),
      ativos: vivos.filter((c) => c.status === "Ativo").length,
      emEspera: vivos.filter((c) => c.status === "Em Espera").length,
    };
  }, [filtered]);

  const vigencia = (c: ContratoLinha) => {
    const prorrogado = c.prorrogacao_vigencia && c.prorrogacao_vigencia !== c.fim_vigencia;
    return (
      <span title={prorrogado ? `Final ${formatDate(c.fim_vigencia)} · prorrogação ${formatDate(c.prorrogacao_vigencia)}` : undefined}>
        {formatDate(c.inicio_vigencia)} a {formatDate(c.fim_efetivo)}
        {prorrogado ? <span className="block text-[10px] text-muted-foreground">prorrogado</span> : null}
      </span>
    );
  };

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Lista de Contratos</h1>
        <p className="text-muted-foreground">Contratos da P&amp;F no Alvo (módulo de contratos), com itens, rateio, parcelas e aprovação. Só leitura.</p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <PeriodoPicker valor={periodo} onChange={setPeriodo} />
          <Select value={base} onValueChange={(v) => setBase(v as BaseData)}>
            <SelectTrigger className="h-8 w-48 text-xs" aria-label="Filtrar o período por">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="contrato">Pela data do contrato</SelectItem>
              <SelectItem value="vigencia">Pela vigência</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <span className="text-[11px] text-muted-foreground" title="Última leitura da lista de contratos no Alvo (horário de Brasília)">
            Lidos do Alvo até {formatInstanteBrt(dados?.ultima_leitura_alvo)}
          </span>
          {dados && dados.pendentes_detalhe > 0 && (
            <Badge variant="outline" className="text-[10px]" title="Contratos já listados cujo detalhe ainda não foi lido do Alvo">
              {dados.pendentes_detalhe} aguardando detalhe
            </Badge>
          )}
          <Button variant="outline" size="sm" onClick={fetchRows} disabled={loading} className="gap-1">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Atualizar
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Contratos", value: dados ? resumo.contratos : "—", icon: FileSignature },
          { label: "Valor atual (soma)", value: dados ? formatCurrency(resumo.valor) : "—", icon: Wallet },
          { label: "Ativos", value: dados ? resumo.ativos : "—", icon: CheckCircle2 },
          { label: "Em aprovação (Em Espera)", value: dados ? resumo.emEspera : "—", icon: Hourglass },
        ].map((k) => (
          <Card key={k.label}>
            <CardContent className="flex items-center gap-2 p-3">
              <k.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">{k.label}</p>
                <p className="truncate text-sm font-semibold tabular-nums">{k.value}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex flex-col flex-wrap gap-2 sm:flex-row">
        <Input
          placeholder="Buscar por número, descrição, entidade ou CNPJ..."
          className="h-8 text-xs sm:max-w-xs"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
        <Select value={filtroStatus} onValueChange={setFiltroStatus}>
          <SelectTrigger className="h-8 w-48 text-xs" aria-label="Status no Alvo">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Status: todos</SelectItem>
            {statusDisponiveis.map((s) => (
              <SelectItem key={s} value={s}>
                Status: {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <p className="-mt-4 text-[11px] text-muted-foreground">
        {base === "vigencia"
          ? "Vigência: mostra os contratos vigentes em algum momento do período (o fim vale pela data de prorrogação, quando houver)."
          : "Data do contrato: mostra os contratos cadastrados no período."}{" "}
        Status é o do Alvo. Clique no contrato para ver o detalhe.
      </p>

      <Card>
        <CardContent className="grid grid-cols-[minmax(0,1fr)] p-0">
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <AlertTriangle className="h-5 w-5" /> Nenhum contrato neste período e filtro.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Nº</TableHead>
                    <TableHead className="text-xs">Descrição</TableHead>
                    <TableHead className="text-xs">Entidade</TableHead>
                    <TableHead className="text-xs">Status</TableHead>
                    <TableHead className="text-xs">Vigência</TableHead>
                    <TableHead className="text-right text-xs">Valor atual</TableHead>
                    <TableHead className="text-xs">Data do contrato</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((c) => (
                    <TableRow key={c.id} className="cursor-pointer" onClick={() => setAberto(c.id)}>
                      <TableCell className="whitespace-nowrap py-2 text-xs font-medium">{c.numero_alvo}</TableCell>
                      <TableCell className="py-2 text-xs">{c.descricao || <span className="text-muted-foreground">—</span>}</TableCell>
                      <TableCell className="py-2 text-xs">
                        <div className="font-medium">{c.entidade_nome || "—"}</div>
                        <div className="text-[10px] text-muted-foreground">
                          {c.codigo_entidade}
                          {c.entidade_cnpj ? ` · ${formatDoc(c.entidade_cnpj)}` : ""}
                        </div>
                      </TableCell>
                      <TableCell className="py-2">
                        <div className="flex flex-wrap gap-1">
                          <StatusContratoBadge status={c.status} />
                          <ExcluidoNoAlvoBadge ausenteDesde={c.ausente_desde} />
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap py-2 text-xs">{vigencia(c)}</TableCell>
                      <TableCell className={`py-2 text-right text-xs tabular-nums ${c.ausente_desde ? "text-muted-foreground line-through" : ""}`}>
                        {formatCurrency(c.valor_atual)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap py-2 text-xs">{formatDate(c.data_contrato)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={5} className="text-xs">
                      {resumo.contratos} contrato(s) · soma do valor atual (sem os excluídos no Alvo)
                    </TableCell>
                    <TableCell className="text-right text-xs font-semibold tabular-nums">{formatCurrency(resumo.valor)}</TableCell>
                    <TableCell />
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <ContratoDetalheModal id={aberto} onClose={() => setAberto(null)} />
    </div>
  );
};

export default ContratosLista;
