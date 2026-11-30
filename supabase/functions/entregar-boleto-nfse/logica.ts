// Lógica pura da Edge entregar-boleto-nfse (testável sem rede): ver index.ts e PLANO-NFSE.md, NFSE-1.20 e NFSE-1.21.

/** Única pasta de onde a porta entrega arquivo (a dos boletos da etapa 5 das Notas de Serviço). */
export const BUCKET_BOLETO = "nfse-boleto-pdf";
/** Pedidos registrados por hora (qualquer resultado); acima disso a porta responde 429. */
export const LIMITE_POR_HORA = 30;
/** Soma dos PDFs de uma resposta (a etapa aceita até 5 arquivos de até 10 MB; os boletos reais têm < 1 MB). */
export const LIMITE_BYTES_TOTAL = 15 * 1024 * 1024;

/** Compara o segredo em tempo constante (o mesmo da exportar-notas-recebidas-balancete). */
export function chaveConfere(recebida: string | null, esperada: string): boolean {
  if (!recebida || !esperada) return false;
  const a = new TextEncoder().encode(recebida);
  const b = new TextEncoder().encode(esperada);
  let dif = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) dif |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return dif === 0;
}

/** A chave de acesso da NFS-e nacional: exatamente 50 dígitos. Qualquer outra coisa = null (pedido recusado). */
export function lerChaveAcesso(corpo: unknown): string | null {
  if (!corpo || typeof corpo !== "object") return null;
  const v = (corpo as Record<string, unknown>).chave_acesso;
  if (typeof v !== "string") return null;
  const chave = v.trim();
  return /^\d{50}$/.test(chave) ? chave : null;
}

/** Começo de todo PDF ("%PDF-"): a porta não entrega arquivo que não seja PDF. */
export function pareceePdf(bytes: Uint8Array): boolean {
  return bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
}

export function hex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * O que o Klaus pediu (NFSE-1.21): "boleto" (padrão, com a chave de acesso) ou "fila" (as notas prontas para lançar).
 * Qualquer outro valor de `acao` = null (pedido recusado).
 */
export function lerAcao(corpo: unknown): "boleto" | "fila" | null {
  if (!corpo || typeof corpo !== "object") return "boleto";
  const v = (corpo as Record<string, unknown>).acao;
  if (v === undefined || v === null || v === "boleto") return "boleto";
  return v === "fila" ? "fila" : null;
}
