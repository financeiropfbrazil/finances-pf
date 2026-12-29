import type { ParcelaBoleto, SituacaoBoleto } from "@/services/boletosPainelService";
import { somar } from "@/lib/boletosAgenda";

export type Grupo = "enviado" | "barrado" | "conferir" | "sem_boleto" | "pago";
export type ResumoGrupos = Record<Grupo, { n: number; valor: number }>;

export const GRUPOS: { id: Grupo; titulo: string; curto: string; dica: string }[] = [
  { id: "enviado", titulo: "Enviado ao Cashflow", curto: "Prontas", dica: "Conferidos, em aberto e com data de hoje em diante" },
  { id: "barrado", titulo: "Barrado", curto: "Barradas", dica: "A linha está certa, mas a data já passou ou o valor é o bruto" },
  { id: "conferir", titulo: "Conferir", curto: "Conferir", dica: "Alguém precisa olhar antes de usar" },
  { id: "sem_boleto", titulo: "Sem boleto", curto: "Falta boleto", dica: "Parcela em aberto no Alvo sem boleto ligado" },
  { id: "pago", titulo: "Pago", curto: "Pagas", dica: "Já baixado no Alvo" },
];

/** Nota sem DocFin também precisa de alguém olhando. */
export const grupoDe = (s: SituacaoBoleto): Grupo => (s === "sem_docfin" ? "conferir" : s);

export const resumirGrupos = (contas: ParcelaBoleto[]) =>
  Object.fromEntries(
    GRUPOS.map((g) => {
      const doGrupo = contas.filter((p) => grupoDe(p.situacao) === g.id);
      return [g.id, { n: doGrupo.length, valor: somar(doGrupo) }];
    }),
  ) as ResumoGrupos;
