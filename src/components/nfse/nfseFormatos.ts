// Formatos da tela Notas de Serviço (lista e detalhe em etapas).

export const formatCurrency = (v: number | string | null | undefined) =>
  v != null && v !== "" && !Number.isNaN(Number(v))
    ? new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(v))
    : "—";

/** "YYYY-MM-DD" formatado por split, sem fuso (new Date() recuaria 1 dia em UTC-3). */
export const formatDate = (d: string | null | undefined) => {
  if (!d) return "—";
  const m = d.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : d;
};

/** Instante (timestamptz) sempre no horário de Brasília — o Hub também é usado na Áustria. */
export const formatInstanteBrt = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString("pt-BR", {
        timeZone: "America/Sao_Paulo",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

export const formatDoc = (doc: string | null | undefined) => {
  if (!doc) return "—";
  const c = doc.replace(/\D/g, "");
  if (c.length === 14) return `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}`;
  if (c.length === 11) return `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}`;
  return doc;
};

export const formatBytes = (n: number | null | undefined) => {
  if (!n) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} KB`;
  return `${(n / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
};

/**
 * Quando o Hub lê o contas a pagar do Alvo (fin_parcelas_pagar): job 30 às 06h40 e 12h40 e job 43 de hora em hora às :35,
 * das 8h35 às 11h35 e das 13h35 às 18h35 — dias úteis (LR-PAG F3, PLANO-PEDIDOS). Lançamento feito depois da última
 * leitura só aparece na seguinte.
 */
export const HORARIOS_LEITURA_TITULOS = "06h40, 12h40 e de hora em hora das 8h35 às 18h35, dias úteis";

/** Hoje em "YYYY-MM-DD" no horário de Brasília (para comparar com datas de vencimento). */
export const hojeBrt = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

/**
 * Explica um vínculo com o Alvo que NÃO é pelo número da própria nota no mesmo CNPJ (NFSE-1.2-B, NFSE-1.18, NFSE-1.19-A e
 * NFSE-1.19-B1).
 * null = vínculo normal (ou nenhum): nada a avisar.
 */
export const textoVinculoAlvo = (n: {
  alvo_vinculo: string | null;
  alvo_especies: string | null;
  alvo_doc_numero: string | null;
  alvo_cnpj?: string | null;
  alvo_chave_movestq?: number | null;
  prestador_doc: string | null;
  numero: string | null;
}): string | null => {
  switch (n.alvo_vinculo) {
    case "citado_na_nota":
      return `No Alvo com outro número: ${n.alvo_especies ?? "outra espécie"} ${n.alvo_doc_numero ?? ""}, que a própria nota cita na descrição (mesmo CNPJ e mesmo valor).`;
    case "numero_outra_filial":
      return `Lançada no Alvo no cadastro de outra filial do prestador: CNPJ ${formatDoc(n.alvo_cnpj)} (a nota é do CNPJ ${formatDoc(n.prestador_doc)}), com o mesmo número e o mesmo valor.`;
    case "numero_sem_ano":
      return `Lançada no Alvo com o número ${n.alvo_doc_numero ?? "—"}, sem o prefixo do ano do número da nota (${n.numero ?? "—"}), no mesmo CNPJ e com o mesmo valor.`;
    case "lancamento_sem_titulo":
      return `Lançada no Alvo (lançamento ${n.alvo_chave_movestq ?? "—"}), mas sem título no contas a pagar: o financeiro não tem parcela desta nota para pagar. Conferir com o financeiro.`;
    case "numero_mesmo_cadastro":
      return `Lançada no Alvo no mesmo cadastro do fornecedor, mas com outro documento no título: ${formatDoc(n.alvo_cnpj)} (a nota é do ${formatDoc(n.prestador_doc)}), com o mesmo número e o mesmo valor.`;
    default:
      return null;
  }
};
