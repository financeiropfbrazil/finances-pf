/**
 * Regras puras da Agenda de boletos (PLANO-NFSE NFSE-B7) — sem React.
 *
 * A P&F paga por data programada (a prorrogação do DocFin, quase sempre às terças), então a agenda abre por ela;
 * "vencimento" é a outra leitura. Datas sempre "YYYY-MM-DD".
 */
import type { ParcelaBoleto } from "@/services/boletosPainelService";

export type BaseAgenda = "programado" | "vencimento";

/** O dia em que a conta entra na agenda. */
export const diaDaConta = (p: ParcelaBoleto, base: BaseAgenda): string | null =>
  base === "programado"
    ? (p.programado_para ?? p.vencimento_alvo ?? p.vencimento_boleto ?? null)
    : (p.vencimento_boleto ?? p.vencimento_alvo ?? p.programado_para ?? null);

export const valorDaConta = (p: ParcelaBoleto) => Number(p.valor_boleto ?? p.valor_parcela ?? 0);
export const somar = (contas: ParcelaBoleto[]) => contas.reduce((s, p) => s + Math.round(valorDaConta(p) * 100), 0) / 100;
export const estaPronta = (p: ParcelaBoleto) => p.situacao === "enviado";

const data = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`);
const maisDias = (iso: string, n: number) => {
  const d = data(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Vencimento em sábado ou domingo pode ser pago na segunda sem juros. (Feriado não é considerado.) */
export function semFimDeSemana(iso: string): string {
  const dia = data(iso).getUTCDay();
  return dia === 6 ? maisDias(iso, 2) : dia === 0 ? maisDias(iso, 1) : iso.slice(0, 10);
}

/** Vence (no boleto ou, sem ele, no Alvo) antes do dia em que o pagamento está programado: risco de juros. */
export function venceAntesDoPagamento(p: ParcelaBoleto): boolean {
  const vencimento = p.vencimento_boleto ?? p.vencimento_alvo;
  return p.situacao !== "pago" && !!vencimento && !!p.programado_para && semFimDeSemana(vencimento) < p.programado_para;
}

export interface DiaAgenda {
  dia: string;
  contas: ParcelaBoleto[];
  total: number;
  pronto: number;
  falta: number;
  qtdFalta: number;
}

/** Agrupa por dia, do mais próximo ao mais distante. No dia, o que falta resolver vem antes; depois, o maior valor. */
export function agruparPorDia(contas: ParcelaBoleto[], base: BaseAgenda): DiaAgenda[] {
  const dias = new Map<string, ParcelaBoleto[]>();
  for (const p of contas) {
    const dia = diaDaConta(p, base);
    if (dia) dias.set(dia, [...(dias.get(dia) ?? []), p]);
  }
  return [...dias]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dia, cs]) => {
      const prontas = cs.filter(estaPronta);
      const faltam = cs.filter((p) => !estaPronta(p));
      return {
        dia,
        contas: [...cs].sort((a, b) => Number(estaPronta(a)) - Number(estaPronta(b)) || valorDaConta(b) - valorDaConta(a) || a.id.localeCompare(b.id)),
        total: somar(cs),
        pronto: somar(prontas),
        falta: somar(faltam),
        qtdFalta: faltam.length,
      };
    });
}

const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const SEMANA_CURTA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Hoje, terça 29/12", "Amanhã, quarta 30/12", "Terça 05/01" (com o ano, se não for o de hoje nem o seguinte). */
export function nomeDoDia(iso: string, hoje: string): string {
  const semana = SEMANA[data(iso).getUTCDay()];
  const distante = Math.abs(Number(iso.slice(0, 4)) - Number(hoje.slice(0, 4))) > 1;
  const dia = `${semana} ${diaMes(iso)}${distante ? `/${iso.slice(0, 4)}` : ""}`;
  if (iso === hoje) return `Hoje, ${dia}`;
  if (iso === maisDias(hoje, 1)) return `Amanhã, ${dia}`;
  return maiuscula(dia);
}
export const nomeCurto = (iso: string, hoje: string) => `${iso === hoje ? "hoje" : SEMANA_CURTA[data(iso).getUTCDay()]} ${diaMes(iso)}`;

/** "182,6 mil", "R$ 480": rótulo pequeno do gráfico. */
export const valorCurto = (v: number) =>
  v >= 1000 ? `${(v / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil` : `R$ ${Math.round(v).toLocaleString("pt-BR")}`;

/** "162230/2-3" → { n: 2, de: 3 }; número fora do padrão → null. */
export function parcelaDe(numero: string | null | undefined): { n: number; de: number } | null {
  const m = (numero ?? "").match(/\/\s*0*(\d+)\s*-\s*0*(\d+)\s*$/);
  return m && Number(m[2]) > 0 ? { n: Number(m[1]), de: Number(m[2]) } : null;
}
