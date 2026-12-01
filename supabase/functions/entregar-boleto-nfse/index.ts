// =====================================================================
// Edge Function: entregar-boleto-nfse   (NOTAS DE SERVIÇO · porta do boleto do Klaus)   v3
// PLANO-NFSE.md — NFSE-1.20. OK do Pedro em 30/11/2026 ("sim, prepare a porta" / "sim, pode seguir com a porta").
// v2 — NFSE-1.21 (30/11/2026, "sim, mas não pode ser na mesma porta?"): a mesma porta responde também a FILA das
// notas prontas para lançar ({ "acao": "fila" }), pela função public.nfse_fila_lancamento() (só leitura).
// v3 — NFSE-1.22 (01/12/2026, "Perfeita a função de verificar as notas canceladas. Eu quero sim" / "Apenas indicar a
// nota cancelada"): { "acao": "canceladas" } devolve as NFS-e canceladas ou substituídas no fisco (ADN) e lançadas no
// Alvo, pela função public.nfse_vigia_cancelada() (só leitura; o Klaus só avisa). E o boleto de nota cancelada ou
// substituída no fisco NÃO é entregue (409): a nota não deve ser lançada.
// =====================================================================
// Por quê: a regra do lançamento de NFS-e no Alvo exige o boleto anexado no Hub (etapa 5) e o anexa também no Alvo.
// O Klaus (agente no servidor da P&F) não entra no Hub; esta é a única porta, e entrega SÓ isto: o PDF do boleto
// ativo de UMA NFS-e, pela chave de acesso, e (v2) a fila das NFS-e não lançadas no Alvo com boleto anexado, com os
// pedidos candidatos e a aprovação de cada um. Não grava no Hub — fora o registro de cada pedido em
// public.nfse_boleto_entrega (coluna acao: boleto | fila).
//
// POST, header x-api-key = segredo KLAUS_BOLETO_KEY (só desta porta; o mesmo guardado no cofre do Klaus,
// ~/.cofre/hub-boleto). Sem o segredo configurado a porta fica fechada (500). Sem a linha do interruptor ou com
// sync_settings 'entregar-boleto-nfse' enabled = false → 503.
//   { "chave_acesso": "<50 dígitos>" }
//     200 → { ok, chave_acesso, versao, boletos: [{ anexo_id, nome_original, tamanho_bytes, enviado_em, sha256,
//            pdf_base64 }] }   (os boletos ativos da nota — normalmente 1; até 5 se houver um por parcela)
//     404 → nenhum boleto anexado (ou todos substituídos/removidos)
//     409 → (v3) a nota está cancelada ou substituída no fisco: { ok: false, nota_fisco: {...} }; boleto não entregue
//     400 → chave inválida · 401 → segredo errado · 429 → mais de 30 pedidos na última hora
//   { "acao": "fila" }
//     200 → { ok, versao, gerado_em, lancamentos_lidos_em, titulos_lidos_em, notas: [{ chave_acesso, numero,
//            prestador_nome, prestador_doc, data_emissao, valor_servico, valor_liquido, dias_desde_emissao,
//            situacao_fisco, boleto: { anexado_em, qtd }, pedidos: [...], pedido_sugerido,
//            situacao: pronta | pedido_nao_aprovado | pedido_a_definir | sem_pedido }] }
//     ("não lançada" = o que o Hub sabia na última leitura do Alvo: o Klaus confere no Alvo antes de lançar.)
//   { "acao": "canceladas" }   (v3)
//     200 → { ok, versao, gerado_em, adn_lido_em, lancamentos_lidos_em, titulos_lidos_em, fonte, resumo: { total,
//            cancelada_e_lancada, provavel_alarme_falso, em_aberto }, notas: [{ chave_acesso, numero, prestador_nome,
//            prestador_doc, data_emissao, valor_servico, valor_liquido, situacao_fisco, cancelada_em, motivo,
//            classificacao: cancelada_e_lancada | provavel_alarme_falso, mesmo_numero_valida: [...],
//            alvo: { situacao, vinculo, numero, chave_movestq, chave_docfin, especies, data_entrada, valor, parcelas,
//            pagamento, pedido }, lancada_depois_do_cancelamento, valor_confere, chave_substituta, substituta,
//            outras_notas_do_prestador: [...] }] }
// Pedido sem o segredo certo não é registrado (não deixa qualquer um escrever no Hub). Sem registro, não entrega.
// SECRETS: KLAUS_BOLETO_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// Deploy: verify_jwt = false (auth real = x-api-key), no config.toml.
// Fechar a porta: apagar o segredo KLAUS_BOLETO_KEY no painel, ou desligar o interruptor (rollback do NFSE-1.20).
// =====================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";
import {
  type Acao, BUCKET_BOLETO, LIMITE_BYTES_TOTAL, LIMITE_POR_HORA, chaveConfere, hex, lerAcao, lerChaveAcesso,
  notaSemValor, pareceePdf,
} from "./logica.ts";

const VERSAO = "v3-2026-12-01";
const JOB_NAME = "entregar-boleto-nfse";

type Registro = {
  acao?: Acao;
  resultado: "entregue" | "sem_boleto" | "chave_invalida" | "limite" | "erro" | "nota_cancelada";
  chave_acesso?: string | null;
  qtd_boletos?: number;
  bytes?: number;
  anexo_ids?: string[];
  detalhe?: string;
};

Deno.serve(async (req: Request) => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  if (req.method !== "POST") return json({ error: "Use POST" }, 405);

  const esperada = Deno.env.get("KLAUS_BOLETO_KEY");
  if (!esperada) return json({ error: "Porta fechada: segredo KLAUS_BOLETO_KEY não configurado" }, 500);
  if (!chaveConfere(req.headers.get("x-api-key"), esperada)) return json({ error: "Não autorizado" }, 401);

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const registrar = async (r: Registro) => {
    const { error } = await supabase.from("nfse_boleto_entrega").insert({ ...r, versao: VERSAO });
    return error;
  };

  // Interruptor: sem a linha, ou desligado, a porta fica fechada.
  const { data: settings, error: errSet } = await supabase
    .from("sync_settings")
    .select("enabled, paused_reason")
    .eq("job_name", JOB_NAME)
    .maybeSingle();
  if (errSet) return json({ error: "Falha ao ler o interruptor da porta" }, 500);
  if (!settings || settings.enabled === false) {
    return json({ error: `Porta desligada no Hub: ${settings?.paused_reason || "sem a linha do interruptor"}` }, 503);
  }

  const corpo = await req.json().catch(() => null);
  const acao = lerAcao(corpo);
  const chave = acao === "boleto" ? lerChaveAcesso(corpo) : null;

  // Limite por hora, contando todo pedido registrado (inclusive os recusados).
  const desde = new Date(Date.now() - 3600_000).toISOString();
  const { count, error: errCont } = await supabase
    .from("nfse_boleto_entrega")
    .select("id", { count: "exact", head: true })
    .gte("criado_em", desde);
  if (errCont) return json({ error: "Falha ao conferir o limite" }, 500);
  if ((count ?? 0) >= LIMITE_POR_HORA) {
    await registrar({ acao: acao ?? "boleto", resultado: "limite", chave_acesso: chave });
    return json({ error: `Limite de ${LIMITE_POR_HORA} pedidos por hora atingido` }, 429);
  }

  if (acao === null) {
    await registrar({ resultado: "chave_invalida", detalhe: "acao desconhecida" });
    return json({ error: "acao deve ser \"boleto\" (com a chave_acesso), \"fila\" ou \"canceladas\"" }, 400);
  }

  // v2 — NFSE-1.21: a fila das notas prontas para lançar (só leitura; sem PDF).
  if (acao === "fila") {
    const { data: fila, error: errFila } = await supabase.rpc("nfse_fila_lancamento");
    if (errFila || !fila) {
      await registrar({ acao: "fila", resultado: "erro", detalhe: `fila: ${errFila?.message ?? "vazia"}`.slice(0, 500) });
      return json({ error: "Falha ao montar a fila de notas" }, 500);
    }
    const notas = Array.isArray((fila as Record<string, unknown>).notas) ? (fila as { notas: unknown[] }).notas : [];
    const errRegFila = await registrar({ acao: "fila", resultado: "entregue", detalhe: `${notas.length} nota(s) na fila` });
    if (errRegFila) return json({ error: "Falha ao registrar o pedido; nada foi entregue" }, 500);
    return json({ ok: true, versao: VERSAO, ...(fila as Record<string, unknown>) });
  }

  // v3 — NFSE-1.22: as notas canceladas ou substituídas no fisco e lançadas no Alvo (só leitura; sem PDF).
  if (acao === "canceladas") {
    const { data: vigia, error: errVig } = await supabase.rpc("nfse_vigia_cancelada");
    if (errVig || !vigia) {
      await registrar({ acao: "canceladas", resultado: "erro", detalhe: `canceladas: ${errVig?.message ?? "vazia"}`.slice(0, 500) });
      return json({ error: "Falha ao montar a lista de notas canceladas" }, 500);
    }
    const resumo = (vigia as Record<string, unknown>).resumo as Record<string, unknown> | undefined;
    const errRegVig = await registrar({
      acao: "canceladas",
      resultado: "entregue",
      detalhe: `${resumo?.total ?? "?"} nota(s); ${resumo?.cancelada_e_lancada ?? "?"} cancelada(s) e lançada(s)`,
    });
    if (errRegVig) return json({ error: "Falha ao registrar o pedido; nada foi entregue" }, 500);
    return json({ ok: true, versao: VERSAO, ...(vigia as Record<string, unknown>) });
  }

  if (!chave) {
    const v = (corpo as Record<string, unknown> | null)?.chave_acesso;
    await registrar({ resultado: "chave_invalida", chave_acesso: typeof v === "string" ? v.slice(0, 60) : null });
    return json({ error: "chave_acesso deve ter exatamente 50 dígitos" }, 400);
  }

  // v3 — NFSE-1.22: nota cancelada ou substituída no fisco não deve ser lançada; o boleto dela não sai. Se não der para
  // conferir, também não sai (a conferência é a trava antes do lançamento).
  const { data: fisco, error: errFisco } = await supabase.rpc("nfse_vigia_cancelada", { p_chave: chave });
  if (errFisco || !fisco) {
    await registrar({ resultado: "erro", chave_acesso: chave, detalhe: `fisco: ${errFisco?.message ?? "vazio"}`.slice(0, 500) });
    return json({ error: "Falha ao conferir a situação da nota no fisco; nada foi entregue" }, 500);
  }
  const semValor = notaSemValor(fisco);
  if (semValor) {
    await registrar({ resultado: "nota_cancelada", chave_acesso: chave, detalhe: `${semValor.situacao_fisco} em ${semValor.cancelada_em}`.slice(0, 500) });
    return json({
      ok: false,
      chave_acesso: chave,
      error: `A nota está ${semValor.situacao_fisco} no fisco: não lance. O boleto não foi entregue.`,
      nota_fisco: semValor,
    }, 409);
  }

  const { data: anexos, error: errAnx } = await supabase
    .from("nfse_anexo")
    .select("id, bucket_id, storage_path, nome_original, tamanho_bytes, enviado_em")
    .eq("chave_acesso", chave)
    .eq("tipo", "boleto")
    .is("substituido_em", null)
    .is("removido_em", null)
    .order("enviado_em", { ascending: true })
    .limit(5);
  if (errAnx) {
    await registrar({ resultado: "erro", chave_acesso: chave, detalhe: `anexos: ${errAnx.message}`.slice(0, 500) });
    return json({ error: "Falha ao ler os anexos da nota" }, 500);
  }
  if (!anexos || anexos.length === 0) {
    await registrar({ resultado: "sem_boleto", chave_acesso: chave });
    return json({ ok: false, chave_acesso: chave, error: "Nenhum boleto anexado no Hub para esta nota" }, 404);
  }

  const boletos: Array<Record<string, unknown>> = [];
  let total = 0;
  for (const a of anexos) {
    const falha = async (motivo: string, status = 500) => {
      await registrar({ resultado: "erro", chave_acesso: chave, detalhe: `${a.id}: ${motivo}`.slice(0, 500) });
      return json({ error: `Boleto ${a.id}: ${motivo}` }, status);
    };
    if (a.bucket_id !== BUCKET_BOLETO) return await falha("anexo fora da pasta de boletos");
    const { data: arquivo, error: errArq } = await supabase.storage.from(a.bucket_id).download(a.storage_path);
    if (errArq || !arquivo) return await falha(`não foi possível ler o arquivo (${errArq?.message ?? "vazio"})`);
    const bytes = new Uint8Array(await arquivo.arrayBuffer());
    if (!pareceePdf(bytes)) return await falha("o arquivo não é um PDF");
    total += bytes.length;
    if (total > LIMITE_BYTES_TOTAL) return await falha("boletos grandes demais para uma resposta", 413);
    boletos.push({
      anexo_id: a.id,
      nome_original: a.nome_original,
      tamanho_bytes: bytes.length,
      enviado_em: a.enviado_em,
      sha256: hex(await crypto.subtle.digest("SHA-256", bytes)),
      pdf_base64: encodeBase64(bytes),
    });
  }

  // Sem registro, não entrega.
  const errReg = await registrar({
    resultado: "entregue",
    chave_acesso: chave,
    qtd_boletos: boletos.length,
    bytes: total,
    anexo_ids: boletos.map((b) => String(b.anexo_id)),
  });
  if (errReg) return json({ error: "Falha ao registrar a entrega; nada foi entregue" }, 500);

  const notaFisco = (fisco as Record<string, unknown>).nota as Record<string, unknown> | undefined;
  return json({
    ok: true, chave_acesso: chave, versao: VERSAO,
    situacao_fisco: notaFisco?.encontrada ? notaFisco.situacao_fisco : "nao_encontrada_no_hub",
    adn_lido_em: (fisco as Record<string, unknown>).adn_lido_em,
    boletos,
  });
});
