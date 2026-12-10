// =====================================================================
// Edge Function: sync-contratos-cron   (CONTRATOS · módulo CT do Alvo)   v2
// PLANO-CONTRATOS.md §4.1 / §4.1.1 — CT-3. Molde: sync-nf-saida-cron (VND-4).
// v2 (10/12/2026, CT-9b — §4.5): passo 3, NFs "ENTRADA POR CONTRATO".
// =====================================================================
// Espelha no Hub os contratos da P&F no Alvo (filial 1.01). Só leitura no Alvo.
//
//   1. LISTA   — Contrato/GetListForComponents (Numero DESC, página de 500)
//               até a página curta. Só a lista COMPLETA e limpa vai ao banco:
//               RPC contratos_registrar_lista (novo/mudou → pendente; o que
//               não veio → fora_da_lista_desde + pendente; anti-wipe no banco).
//   2. DETALHE — Contrato/Load (loadChild=All&loadOneToOne=All) dos pendentes,
//               2 em paralelo → RPC contratos_gravar_detalhe (versão nova só
//               se o conteúdo mudou). Três respostas do Alvo (§4.1.1):
//               contrato → grava; em branco → o banco só marca exclusão se o
//               contrato também saiu da lista; erro (ex.: Default_CommandTimeout)
//               → contratos_registrar_falha (15 min / 1 h / 6 h / 24 h; 5ª = estaciona).
//   3. NFs     — (CT-9b) RPC contratos_nf_fila (NFs do tipo E0000238 em rastreio_nf:
//               novas, falhas vencidas, releitura das recentes) → MovEstq/Load
//               (loadChild=All, a mesma chamada do sync-parcelas-pagar-cron B2),
//               2 em paralelo → RPC contratos_nf_gravar (item com contrato/parcela,
//               rateio = CC realizado). Corpo nulo só é "excluída" se a lista do Alvo
//               filtrada pela chave vier vazia. Erro → contratos_nf_registrar_falha
//               (15 min / 1 h / 6 h / 24 h; 5ª = estaciona). 3 falhas seguidas param o
//               passo (disjuntor): o resto fica para a próxima hora.
//
// MODOS (body.modo):
//   "rotina"    (padrão): lista + detalhe + NFs (até 20 NFs).
//   "lista"     só a lista.
//   "detalhe"   só a fila de detalhe.
//   "contratos" relê contratos que JÁ estão no espelho: body.contratos = ["17", "000000060"] (≤ 20).
//   "nfs"       só as NFs (até 40) — carga inicial e reprocesso manual.
// Ajustes opcionais: page_size (1–500), max_paginas (1–20), max_detalhes (0–200),
//   max_nfs (0–200), forcar_janela (true = roda mesmo entre :18 e :24).
//
// JANELA: não começa entre os minutos :18 e :24 (rotina de Vendas aos :20, §3.8).
// ACESSO AO ALVO: erp-proxy /alvo/passthrough com X-System-Secret.
//   Whitelist: Contrato/Load e Contrato/GetListForComponents (erp-proxy 3c529ce, 04/12/2026);
//   MovEstq/Load e movEstq/GetListForComponents (já usadas pelo sync-parcelas-pagar-cron).
// SECRETS: CRON_SECRET, ERP_PROXY_URL, ERP_PROXY_SYSTEM_SECRET,
//          SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (todos já existem no projeto)
// Kill-switch: sync_settings.job_name = 'sync-contratos' (criada no CT-2) para tudo;
//   'sync-contratos-nfs' com enabled = false pausa SÓ o passo 3 (sem a linha, o passo roda).
// Deploy:  verify_jwt = false (auth real = CRON_SECRET). Agendamento: CT-7.
// =====================================================================

import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import {
  Banco,
  Deps,
  FILIAL,
  ItemFila,
  ItemFilaNf,
  naJanelaDeVendas,
  novoResultado,
  Opcoes,
  passoContratos,
  passoDetalhe,
  passoLista,
  passoNfs,
  Passthrough,
  resumo,
} from "./logica.ts";

// Carimbo gravado em sync_runs.observacao: prova qual versão rodou.
const VERSAO = "v2-2026-12-10";
const JOB_NAME = "sync-contratos";
const JOB_NAME_NFS = "sync-contratos-nfs"; // pausa só o passo das NFs
const JOB_TYPE = "contratos";
const WATCHDOG_MS = 110_000;
const CONCORRENCIA = 2; // o Alvo leva 2–9 s por Load; 2 em paralelo para não pesar

// ── Gateway erp-proxy → /alvo/passthrough (mesmo código do sync-nf-saida-cron) ──
function criarProxy(erpUrl: string, systemSecret: string): Passthrough {
  return async (endpoint, method, payload) => {
    let resp: Response;
    try {
      resp = await fetch(`${erpUrl}/alvo/passthrough`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-System-Secret": systemSecret },
        body: JSON.stringify({ endpoint, method, payload }),
      });
    } catch (e: any) {
      return { ok: false, status: 0, data: null, erro: `fetch ao gateway falhou: ${e?.message || String(e)}` };
    }
    let body: any = null;
    try {
      body = await resp.json();
    } catch {
      // sem corpo JSON
    }
    if (!resp.ok && (body === null || body?.ok === undefined)) {
      const motivo =
        resp.status === 401
          ? "401 — X-System-Secret inválido/ausente no gateway"
          : resp.status === 403
            ? `403 — endpoint fora da whitelist do gateway (${endpoint.split("?")[0]})`
            : `HTTP ${resp.status}`;
      return { ok: false, status: resp.status, data: body, erro: `${motivo}: ${body?.error || ""}`.trim() };
    }
    const alvoStatus = Number(body?.status ?? resp.status);
    if (body?.ok === false || !resp.ok) {
      const motivo = alvoStatus === 417 ? "417 — payload rejeitado pelo Alvo" : `Alvo HTTP ${alvoStatus}`;
      return { ok: false, status: alvoStatus, data: body?.data ?? null, erro: `${motivo}: ${body?.error || ""}`.trim() };
    }
    return { ok: true, status: alvoStatus, data: body?.data ?? null };
  };
}

// ── Banco: só as 3 RPCs (service_role) e leituras da fila ─────────────
function criarBanco(supabase: SupabaseClient): Banco {
  return {
    async registrarLista(linhas) {
      // p_aceitar_ausencias fica SEMPRE false aqui: aceitar ausências em massa é manual.
      const { data, error } = await supabase.rpc("contratos_registrar_lista", {
        p_linhas: linhas,
        p_aceitar_ausencias: false,
      });
      if (error) throw new Error(`contratos_registrar_lista: ${error.message}`);
      return data;
    },
    async filaDetalhe(limite) {
      const { data, error } = await supabase
        .from("contratos")
        .select("id, numero_alvo")
        .in("detalhe_status", ["pendente", "erro"])
        .or(`proxima_em.is.null,proxima_em.lte.${new Date().toISOString()}`)
        .order("numero", { ascending: false })
        .limit(limite);
      if (error) throw new Error(`fila de detalhe: ${error.message}`);
      return (data ?? []) as ItemFila[];
    },
    async idDoContrato(filial, numeroAlvo) {
      const { data, error } = await supabase
        .from("contratos")
        .select("id")
        .eq("codigo_empresa_filial", filial)
        .eq("numero_alvo", numeroAlvo)
        .maybeSingle();
      if (error) throw new Error(`busca do contrato: ${error.message}`);
      return data?.id ?? null;
    },
    async gravarDetalhe(id, payload) {
      const { data, error } = await supabase.rpc("contratos_gravar_detalhe", { p_id: id, p_payload: payload });
      if (error) throw new Error(`contratos_gravar_detalhe: ${error.message}`);
      return data;
    },
    async registrarFalha(id, erro) {
      const { data, error } = await supabase.rpc("contratos_registrar_falha", { p_id: id, p_erro: erro });
      if (error) throw new Error(`contratos_registrar_falha: ${error.message}`);
      return data;
    },
    // ── CT-9b ──
    async filaNfs(limite) {
      const { data, error } = await supabase.rpc("contratos_nf_fila", { p_limite: limite });
      if (error) throw new Error(`contratos_nf_fila: ${error.message}`);
      return (Array.isArray(data) ? data : []).map((x: any) => ({
        chave_movestq: Number(x.chave_movestq),
        motivo: String(x.motivo ?? ""),
      })) as ItemFilaNf[];
    },
    async gravarNf(chave, payload) {
      const { data, error } = await supabase.rpc("contratos_nf_gravar", { p_chave: chave, p_payload: payload });
      if (error) throw new Error(`contratos_nf_gravar: ${error.message}`);
      return data;
    },
    async registrarFalhaNf(chave, erro) {
      const { data, error } = await supabase.rpc("contratos_nf_registrar_falha", { p_chave: chave, p_erro: erro });
      if (error) throw new Error(`contratos_nf_registrar_falha: ${error.message}`);
      return data;
    },
  };
}

const inteiro = (v: unknown, padrao: number, min: number, max: number) => {
  const n = typeof v === "number" ? Math.floor(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao;
};

// ─────────────────────────────────────────────────────────────────────
// Handler
// ─────────────────────────────────────────────────────────────────────
Deno.serve(async (req: Request) => {
  const t0 = Date.now();

  if (req.method === "OPTIONS") {
    return new Response(null, {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "authorization, content-type, x-cron-secret",
      },
    });
  }

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  const expected = Deno.env.get("CRON_SECRET");
  if (!expected) return json({ error: "Edge function mal configurada (CRON_SECRET)" }, 500);
  const body = await req.json().catch(() => ({}));
  if (req.headers.get("x-cron-secret") !== expected) {
    return json({ error: "Não autorizado" }, 401);
  }

  const trigger = ["pg_cron", "manual_admin", "test"].includes(body?.triggered_by) ? body.triggered_by : "pg_cron";
  const modo = ["lista", "detalhe", "contratos", "nfs"].includes(body?.modo) ? body.modo : "rotina";

  const op: Opcoes = {
    pageSize: inteiro(body?.page_size, 500, 1, 500),
    maxPaginas: inteiro(body?.max_paginas, 5, 1, 20),
    maxDetalhes: inteiro(body?.max_detalhes, modo === "lista" ? 0 : 60, 0, 200),
    // NFs: só na rotina (20 por hora sobra — ~30 NFs novas/mês + releituras) e no modo "nfs" (40)
    maxNfs: modo === "rotina" || modo === "nfs" ? inteiro(body?.max_nfs, modo === "nfs" ? 40 : 20, 0, 200) : 0,
    concorrencia: CONCORRENCIA,
    inicio: t0,
    watchdogMs: WATCHDOG_MS,
  };
  const contratos: string[] = Array.isArray(body?.contratos)
    ? (body.contratos as unknown[])
        .filter((n) => (typeof n === "string" || typeof n === "number") && String(n).trim() !== "")
        .slice(0, 20)
        .map((n) => String(n))
    : [];
  if (modo === "contratos" && contratos.length === 0) {
    return json({ error: 'modo contratos exige body.contratos = ["17", "000000060", …] (até 20)' }, 400);
  }

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const pular = async (motivo: string) => {
    await supabase.from("sync_runs").insert({
      triggered_by: trigger,
      job_type: JOB_TYPE,
      total_candidatos: 0,
      total_consultados: 0,
      total_mudaram: 0,
      total_erros: 0,
      duracao_ms: Date.now() - t0,
      observacao: `[${modo}] ${motivo} · edge ${VERSAO}`,
      finished_at: new Date().toISOString(),
    });
  };

  // Janela da rotina de Vendas (§3.8): não disputar o Alvo no minuto :20.
  if (naJanelaDeVendas(t0) && body?.forcar_janela !== true) {
    await pular("Não rodou: minutos :18–:24 são da rotina de Vendas (forcar_janela para ignorar)");
    return json({ skipped: true, reason: "janela da rotina de Vendas (:18–:24)" });
  }

  const { data: linhasSettings } = await supabase
    .from("sync_settings")
    .select("job_name, enabled, paused_reason")
    .in("job_name", [JOB_NAME, JOB_NAME_NFS]);
  const settings = (linhasSettings ?? []).find((l: any) => l.job_name === JOB_NAME);
  const nfsPausadas = (linhasSettings ?? []).some((l: any) => l.job_name === JOB_NAME_NFS && l.enabled === false);
  if (settings && settings.enabled === false) {
    await pular(`Pausado: ${settings.paused_reason || "sem motivo"}`);
    return json({ skipped: true, reason: "sync_settings.enabled = false" });
  }

  const { data: run, error: errRun } = await supabase
    .from("sync_runs")
    .insert({ triggered_by: trigger, job_type: JOB_TYPE })
    .select("id")
    .single();
  if (errRun || !run) return json({ error: "Falha ao iniciar sync_run", details: errRun }, 500);

  const erpUrl = Deno.env.get("ERP_PROXY_URL");
  const secret = Deno.env.get("ERP_PROXY_SYSTEM_SECRET");
  if (!erpUrl || !secret) {
    await supabase
      .from("sync_runs")
      .update({
        finished_at: new Date().toISOString(),
        duracao_ms: Date.now() - t0,
        total_erros: 1,
        observacao: `Sem ERP_PROXY_URL/ERP_PROXY_SYSTEM_SECRET · edge ${VERSAO}`,
      })
      .eq("id", run.id);
    return json({ error: "Edge function mal configurada (proxy)" }, 500);
  }

  const deps: Deps = { proxy: criarProxy(erpUrl, secret), banco: criarBanco(supabase), agora: () => Date.now() };
  const res = novoResultado();
  let excecao: string | null = null;

  try {
    if (modo === "contratos") {
      await passoContratos(deps, op, contratos, res);
    } else if (modo === "nfs") {
      if (nfsPausadas) res.nfs_passo = "pausado";
      else await passoNfs(deps, op, res);
    } else {
      if (modo !== "detalhe") await passoLista(deps, op, res);
      if (modo !== "lista" && !res.parado_por_watchdog) await passoDetalhe(deps, op, res);
      if (modo === "rotina") {
        if (nfsPausadas) res.nfs_passo = "pausado";
        else if (!res.parado_por_watchdog) await passoNfs(deps, op, res);
        else res.nfs_passo = "nao_rodou";
      }
    }
  } catch (e: any) {
    res.erros++;
    excecao = `Exception: ${e?.message || String(e)}`;
    res.detalhes.push({ etapa: "exception", erro: excecao });
  }

  const [
    { count: fingerprint },
    { count: pendentes },
    { count: estacionados },
    { count: excluidos },
    { count: total },
    { count: nfsLidas },
    { count: nfsErro },
    { count: nfsEstacionadas },
  ] = await Promise.all([
    supabase.from("compras_pedidos").select("id", { count: "exact", head: true }),
    supabase.from("contratos").select("id", { count: "exact", head: true }).in("detalhe_status", ["pendente", "erro"]),
    supabase.from("contratos").select("id", { count: "exact", head: true }).eq("detalhe_status", "estacionado"),
    supabase.from("contratos").select("id", { count: "exact", head: true }).not("ausente_desde", "is", null),
    supabase.from("contratos").select("id", { count: "exact", head: true }),
    supabase.from("contratos_nf").select("chave_movestq", { count: "exact", head: true }).eq("situacao", "lida"),
    supabase.from("contratos_nf").select("chave_movestq", { count: "exact", head: true }).eq("situacao", "erro"),
    supabase.from("contratos_nf").select("chave_movestq", { count: "exact", head: true }).eq("situacao", "estacionada"),
  ]);

  const observacao =
    excecao ??
    resumo(modo, res, VERSAO, [
      modo === "nfs"
        ? null
        : `espelho ${total ?? "?"} (fila ${pendentes ?? "?"}${estacionados ? `, ESTACIONADOS ${estacionados}` : ""}${excluidos ? `, excluídos no Alvo ${excluidos}` : ""})`,
      res.nfs_passo !== null
        ? `NFs no espelho ${nfsLidas ?? "?"}${nfsErro ? `, com erro ${nfsErro}` : ""}${nfsEstacionadas ? `, ESTACIONADAS ${nfsEstacionadas}` : ""}`
        : null,
      `fingerprint pedidos=${fingerprint ?? "?"}`,
    ].filter((x): x is string => x !== null));

  await supabase
    .from("sync_runs")
    .update({
      finished_at: new Date().toISOString(),
      duracao_ms: Date.now() - t0,
      total_candidatos: res.linhas_lidas + res.nfs_na_fila,
      total_consultados: res.paginas + res.detalhes_tentados + res.nfs_tentadas,
      total_mudaram:
        res.novos + res.mudaram + res.voltaram + res.nova_versao + res.excluidos +
        res.nfs_novas + res.nfs_alteradas + res.nfs_excluidas,
      total_erros: res.erros,
      detalhes: {
        filial: FILIAL,
        opcoes: { ...op, inicio: undefined },
        contratos: res.contratos,
        nfs: res.nfs,
        erros: res.detalhes,
      },
      observacao,
    })
    .eq("id", run.id);

  return json({ ok: res.erros === 0, run_id: run.id, modo, ...res, detalhes: undefined, nfs: undefined, observacao });
});
