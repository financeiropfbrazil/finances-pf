// =====================================================================
// Edge Function: exportar-boletos-cashflow   (BOLETOS · janela de leitura)   v1
// PLANO-NFSE.md — NFSE-B5.
// =====================================================================
// Janela SÓ DE LEITURA para o Cashflow P&F BR (projeto Supabase vlapuzuwimxgufgwfxws) buscar a linha digitável dos boletos
// já ligados à parcela do DocFin e conferidos. O Hub não envia nada: quem chama é o Cashflow. A lista vem sempre INTEIRA
// (dezenas de linhas): quem recebe troca o que tinha pelo que veio, e o que sumiu da lista deixa de valer.
// A regra do que sai mora em public.boleto_cashflow_lista() (só em aberto, sem data passada, tudo conferido).
//
// POST, header x-api-key = segredo CASHFLOW_BOLETOS_KEY (o mesmo guardado no Vault do Cashflow como hub_boletos_key).
// Sem o segredo configurado a função fica fechada (500). Corpo ignorado.
//   200 → { ok: true, versao, gerado_em, titulos_lidos_em, total, valor_total, boletos: [{ filial, chave_docfin, sequencia,
//           parcial, numero, fornecedor, fornecedor_doc, valor, vencimento_boleto, vencimento_alvo, programado_para,
//           vencimento_diverge, linha, codigo_barras }] }
// Cada busca fica em boleto_cashflow_log; sem registro, não entrega.
// Interruptor: sync_settings.job_name = 'exportar-boletos-cashflow' (sem a linha ou false → 503).
// SECRETS: CASHFLOW_BOLETOS_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY. Deploy: verify_jwt = false (auth = x-api-key).
// =====================================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";

const VERSAO = "v1-2026-12-29";
const JOB_NAME = "exportar-boletos-cashflow";

/** Compara o segredo em tempo constante (o mesmo das outras janelas do Hub). */
function chaveConfere(recebida: string | null, esperada: string): boolean {
  if (!recebida || !esperada) return false;
  const a = new TextEncoder().encode(recebida);
  const b = new TextEncoder().encode(esperada);
  let dif = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) dif |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return dif === 0;
}

Deno.serve(async (req: Request) => {
  const json = (corpo: unknown, status = 200) =>
    new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

  if (req.method !== "POST") return json({ ok: false, erro: "Use POST" }, 405);
  const esperada = Deno.env.get("CASHFLOW_BOLETOS_KEY")?.trim();
  if (!esperada) return json({ ok: false, erro: "Porta fechada: segredo CASHFLOW_BOLETOS_KEY não configurado" }, 500);
  if (!chaveConfere(req.headers.get("x-api-key"), esperada)) return json({ ok: false, erro: "Não autorizado" }, 401);

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const { data: chave, error: errChave } = await supabase
    .from("sync_settings").select("enabled, paused_reason").eq("job_name", JOB_NAME).maybeSingle();
  if (errChave) return json({ ok: false, erro: "Falha ao ler o interruptor" }, 500);
  if (!chave || chave.enabled === false) {
    return json({ ok: false, erro: `Saída desligada no Hub: ${chave?.paused_reason || "sem a linha do interruptor"}` }, 503);
  }

  const { data: lista, error } = await supabase.rpc("boleto_cashflow_lista");
  if (error || !lista || !Array.isArray(lista.boletos) || lista.boletos.length !== lista.total) {
    const detalhe = (error?.message ?? "lista vazia ou incompleta").slice(0, 500);
    await supabase.from("boleto_cashflow_log").insert({ resultado: "erro", detalhe, versao: VERSAO });
    return json({ ok: false, erro: "Falha ao montar a lista" }, 500);
  }
  const { error: errLog } = await supabase.from("boleto_cashflow_log").insert({
    resultado: "entregue", quantidade: lista.total, valor_total: lista.valor_total, versao: VERSAO,
  });
  if (errLog) return json({ ok: false, erro: "Falha ao registrar a busca; nada foi entregue" }, 500);
  return json({ ok: true, versao: VERSAO, ...lista });
});
