// =====================================================================
// nfse-ler-boleto — lê a linha digitável do boleto em PDF com o Claude e confere por regra (PLANO-NFSE, Fase B).
//
// v3 — NFSE-B1 (29/12/2026, OK do Pedro: "Sim, faça"): a leitura de um boleto ANEXADO fica guardada em
// boleto_leitura / boleto_leitura_controle, e dispara sozinha quando o boleto é anexado (gatilho no banco), com
// repescagem a cada 5 minutos. Não grava na pasta nem no Alvo. O teste com PDF avulso continua sem salvar nada.
//
// POST, corpo JSON — um dos três:
//   { "anexo_id": "<uuid>" }   boleto já anexado na etapa 5 (lido da pasta pela service role); lê e guarda. Pelo app é o
//                              botão "Ler de novo". Com "automatico": true (só com o segredo) é o gatilho: não relê o que
//                              já foi lido e respeita o interruptor.
//   { "acao": "fila", "max": 12 }  só com o segredo: lê os boletos anexados ainda sem leitura (repescagem)
//   { "pdfBase64": "..." }     teste com outro PDF, sem salvar nada
// + "origem": "nfse" (padrão — Notas de Serviço, tabela nfse_anexo) ou "nfe" (Notas Fiscais de produto, tabela
//   nfe_anexo, PLANO-NFE NFE-4). A origem escolhe o gate, a tabela do anexo e o CNPJ que o beneficiário deve ter.
// Acesso: usuário logado com a permissão da origem (compras.nfse.access / compras.nfe.access, ou admin), pelo
// Authorization do app — ou x-cron-secret (= CRON_SECRET) para chamada pelo banco. Deploy: verify_jwt = false
// (o gate está aqui), no config.toml.
//
// A IA lê; boleto.ts decide: DV módulo 10/11 da linha, e banco/valor/vencimento tirados da própria linha
// comparados com o que está impresso. Só sai "perfeita" com o DV válido E o valor e o vencimento impressos
// iguais aos da linha (o DV geral sozinho não pega toda troca no valor ou no fator).
// =====================================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import Anthropic from "npm:@anthropic-ai/sdk";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";
import { conferirLinhaDigitavel, soDigitos, type LinhaConferida } from "./boleto.ts";

export const VERSAO = "v3-2026-12-29";
const MODELO = "claude-opus-5-5";
const CNPJ_PF = "26602204000196"; // P&F Brasil, a pagadora esperada
const LIMITE_BYTES = 10 * 1024 * 1024; // o mesmo da pasta nfse-boleto-pdf
const JOB_NAME = "boleto-leitura"; // interruptor no sync_settings: vale para o automático, não para o botão
const LEITURAS_AO_MESMO_TEMPO = 3;
const TEMPO_DA_FILA_MS = 90_000; // não começa leitura nova depois disso

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SISTEMA = `Você lê boletos bancários brasileiros (ficha de compensação) em PDF e transcreve o que está impresso.

Regras:
- Transcreva exatamente; não calcule, não complete e não corrija nada.
- Um PDF pode ter vários boletos (um por parcela). O mesmo boleto costuma aparecer repetido no recibo do pagador, no comprovante de entrega e na ficha de compensação: devolva UM item por linha digitável distinta.
- A linha digitável fica no alto da ficha de compensação, ao lado do código do banco (ex.: "341-7"). Copie todos os dígitos, na ordem, sem pular nenhum, com os pontos e espaços como impressos.
- Se algum dígito da linha estiver ilegível, ponha linha_legivel = false e transcreva o resto sem chutar.
- Datas em AAAA-MM-DD. Valores como número com ponto decimal (1234.56). CNPJ só com dígitos.
- Campo que não aparece no boleto: null.`;

const INSTRUCAO = "Transcreva os boletos deste PDF seguindo as regras.";

const texto = { type: "string" };
const textoOuNulo = { anyOf: [{ type: "string" }, { type: "null" }] };
const numeroOuNulo = { anyOf: [{ type: "number" }, { type: "null" }] };
const CAMPOS = {
  linha_digitavel: texto,
  linha_legivel: { type: "boolean" },
  banco_impresso: textoOuNulo,
  beneficiario_nome: textoOuNulo,
  beneficiario_cnpj: textoOuNulo,
  pagador_cnpj: textoOuNulo,
  vencimento: textoOuNulo,
  valor_documento: numeroOuNulo,
  nosso_numero: textoOuNulo,
  numero_documento: textoOuNulo,
  pix_copia_e_cola: textoOuNulo,
};
const ESQUEMA = {
  type: "object",
  additionalProperties: false,
  required: ["boletos"],
  properties: {
    boletos: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: Object.keys(CAMPOS), properties: CAMPOS },
    },
  },
};

interface BoletoLido {
  linha_digitavel: string;
  linha_legivel: boolean;
  banco_impresso: string | null;
  beneficiario_nome: string | null;
  beneficiario_cnpj: string | null;
  pagador_cnpj: string | null;
  vencimento: string | null;
  valor_documento: number | null;
  nosso_numero: string | null;
  numero_documento: string | null;
  pix_copia_e_cola: string | null;
}

type Beneficiario = "igual_prestador" | "mesma_raiz" | "diferente" | "sem_dado";

interface BoletoConferido {
  lido: BoletoLido;
  conferencia: LinhaConferida;
  confere: {
    /** Vencimento tirado da linha = o impresso. null quando um dos dois falta. */
    vencimento: boolean | null;
    valor: boolean | null;
    pagador_pf: boolean | null;
    beneficiario: Beneficiario;
  };
  /**
   * DV válido E valor impresso = valor da linha E (sem vencimento na linha OU vencimento impresso = o da linha).
   * O DV geral sozinho não basta: a regra Febraban leva os restos 0, 1 e 10 ao mesmo DV, e uma troca no valor
   * ou no fator pode passar por ele — a leitura independente do impresso fecha esse buraco.
   */
  perfeita: boolean;
}

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "content-type": "application/json" } });

type Origem = "nfse" | "nfe";
type LidoPor = "automatico" | "repescagem" | "botao" | "manual";

const servico = () => createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

/** Usuário logado com a permissão da origem (Notas de Serviço ou Notas Fiscais), ou chamada do banco com o segredo. */
async function autorizado(req: Request, origem: Origem): Promise<{ ok: true; segredo: boolean } | { ok: false; status: number; erro: string }> {
  const segredo = req.headers.get("x-cron-secret");
  if (segredo && CRON_SECRET && segredo === CRON_SECRET) return { ok: true, segredo: true };
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return { ok: false, status: 401, erro: "Não autorizado" };
  const cliente = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  });
  const { data: usuario } = await cliente.auth.getUser(token);
  if (!usuario?.user) return { ok: false, status: 401, erro: "Não autorizado" };
  const { data: pode, error } = await cliente.rpc(origem === "nfe" ? "nfe_pode_acessar" : "nfse_pode_acessar");
  if (error || pode !== true) {
    return { ok: false, status: 403, erro: origem === "nfe" ? "Sem permissão de Notas Fiscais" : "Sem permissão de Notas de Serviço" };
  }
  return { ok: true, segredo: false };
}

/** PDF do anexo de boleto (ativo) + CNPJ do prestador/emitente da nota, para conferir o beneficiário. */
async function pdfDoAnexo(anexoId: string, origem: Origem) {
  const adm = servico();
  const { data: anexo, error } = await adm
    .from(origem === "nfe" ? "nfe_anexo" : "nfse_anexo")
    .select("id, chave_acesso, tipo, bucket_id, storage_path, removido_em")
    .eq("id", anexoId)
    .maybeSingle();
  if (error) throw new Error(`Anexo: ${error.message}`);
  if (!anexo || anexo.removido_em) throw new Error("Anexo não encontrado ou removido");
  if (anexo.tipo !== "boleto") throw new Error("O anexo não é um boleto");
  const { data: arquivo, error: errArq } = await adm.storage.from(anexo.bucket_id).download(anexo.storage_path);
  if (errArq || !arquivo) throw new Error(`Arquivo: ${errArq?.message ?? "não encontrado"}`);
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  if (origem === "nfe") {
    const { data: nfe } = await adm.from("compras_nfe").select("emitente_cnpj").eq("chave_acesso", anexo.chave_acesso).maybeSingle();
    return { bytes, prestadorDoc: soDigitos(nfe?.emitente_cnpj) || null };
  }
  const { data: nota } = await adm
    .from("v_nfse_recebida")
    .select("prestador_doc")
    .eq("chave_acesso", anexo.chave_acesso)
    .maybeSingle();
  return { bytes, prestadorDoc: soDigitos(nota?.prestador_doc) || null };
}

function compararBeneficiario(cnpjLido: string | null, prestador: string | null): Beneficiario {
  const lido = soDigitos(cnpjLido);
  if (!lido || !prestador) return "sem_dado";
  if (lido === prestador) return "igual_prestador";
  if (lido.length === 14 && prestador.length === 14 && lido.slice(0, 8) === prestador.slice(0, 8)) return "mesma_raiz";
  return "diferente";
}

function conferir(lido: BoletoLido, prestador: string | null): BoletoConferido {
  const referencia = lido.vencimento && /^\d{4}-\d{2}-\d{2}$/.test(lido.vencimento) ? new Date(`${lido.vencimento}T12:00:00Z`) : new Date();
  const c = conferirLinhaDigitavel(lido.linha_digitavel, referencia);
  const vencimento = c.vencimento && lido.vencimento ? c.vencimento === lido.vencimento : null;
  const valor = c.valor != null && lido.valor_documento != null ? Math.abs(c.valor - lido.valor_documento) < 0.005 : null;
  const pagador = soDigitos(lido.pagador_cnpj);
  return {
    lido,
    conferencia: c,
    confere: {
      vencimento,
      valor,
      pagador_pf: pagador ? pagador === CNPJ_PF : null,
      beneficiario: compararBeneficiario(lido.beneficiario_cnpj, prestador),
    },
    perfeita: c.valida && lido.linha_legivel && valor === true && (c.vencimento === null || vencimento === true),
  };
}

/** Erro com a resposta pronta para o app (status e detalhes), além da mensagem. */
class ErroLeitura extends Error {
  constructor(mensagem: string, readonly status: number, readonly extra: Record<string, unknown> = {}) {
    super(mensagem);
  }
}

/** Manda o PDF para o Claude, tira os repetidos e confere cada boleto por regra. */
async function lerPdf(pdf64: string, prestadorDoc: string | null, t0: number) {
  const claude = new Anthropic({ apiKey: ANTHROPIC_API_KEY });
  // deno-lint-ignore no-explicit-any
  const resposta: any = await claude.beta.messages.create({
    model: MODELO,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA } },
    system: SISTEMA,
    messages: [
      {
        role: "user",
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf64 } },
          { type: "text", text: INSTRUCAO },
        ],
      },
    ],
    // deno-lint-ignore no-explicit-any
  } as any);

  const uso = {
    modelo_solicitado: MODELO,
    modelo_usado: resposta.model ?? null,
    input_tokens: resposta.usage?.input_tokens ?? null,
    output_tokens: resposta.usage?.output_tokens ?? null,
    duracao_ms: Date.now() - t0,
  };
  if (resposta.stop_reason === "refusal") {
    throw new ErroLeitura("O modelo recusou a leitura", 422, { detalhe: resposta.stop_details ?? null, uso });
  }
  if (resposta.stop_reason === "max_tokens") throw new ErroLeitura("Resposta cortada (max_tokens)", 422, { uso });

  // deno-lint-ignore no-explicit-any
  const textoResposta = (resposta.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
  let lidos: BoletoLido[];
  try {
    lidos = JSON.parse(textoResposta).boletos ?? [];
  } catch {
    throw new ErroLeitura("Resposta do modelo não é JSON", 422, { bruto: textoResposta.slice(0, 500), uso });
  }

  // O mesmo boleto repetido (recibo + ficha) conta uma vez.
  const vistos = new Set<string>();
  const boletos = lidos
    .filter((b) => {
      const k = soDigitos(b.linha_digitavel);
      if (!k || vistos.has(k)) return false;
      vistos.add(k);
      return true;
    })
    .map((b) => conferir(b, prestadorDoc));

  return {
    ok: true as const,
    versao: VERSAO,
    boletos,
    todas_perfeitas: boletos.length > 0 && boletos.every((b) => b.perfeita),
    prestador_doc: prestadorDoc,
    uso,
  };
}

const MOTIVO_RESERVA: Record<string, string> = {
  em_leitura: "Este boleto já está sendo lido. Aguarde alguns segundos e atualize a página.",
  anexo_inativo: "Anexo não encontrado ou removido",
};

/** Reserva, lê, confere e guarda um boleto anexado. Sem reserva não lê (e não gasta IA). */
async function lerEGuardar(anexoId: string, origem: Origem, lidoPor: LidoPor) {
  const adm = servico();
  const { data: reserva, error: errRes } = await adm.rpc("boleto_leitura_reservar", {
    p_origem: origem, p_anexo_id: anexoId, p_lido_por: lidoPor,
  });
  if (errRes) throw new Error(`Reserva: ${errRes.message}`);
  if (!reserva?.reservado) {
    const motivo = String(reserva?.motivo ?? "sem motivo");
    throw new ErroLeitura(MOTIVO_RESERVA[motivo] ?? `Leitura não iniciada (${motivo})`, 409, { nao_reservado: motivo });
  }
  try {
    const t0 = Date.now();
    const r = await pdfDoAnexo(anexoId, origem);
    if (r.bytes.length > LIMITE_BYTES) throw new ErroLeitura("O PDF passa de 10 MB", 413);
    const leitura = await lerPdf(encodeBase64(r.bytes), r.prestadorDoc, t0);
    const { error: errGrv } = await adm.rpc("boleto_leitura_gravar", { p_anexo_id: anexoId, p_leitura: leitura });
    if (errGrv) throw new Error(`Gravação: ${errGrv.message}`);
    return { ...leitura, salvo: true };
  } catch (e) {
    const { error } = await adm.rpc("boleto_leitura_falhou", {
      p_anexo_id: anexoId, p_erro: e instanceof Error ? e.message : String(e),
    });
    if (error) console.error(`[nfse-ler-boleto] falha não registrada: ${error.message}`);
    throw e;
  }
}

async function interruptorLigado(): Promise<boolean> {
  const { data } = await servico().from("sync_settings").select("enabled").eq("job_name", JOB_NAME).maybeSingle();
  return data?.enabled === true;
}

/** Repescagem: lê os anexos sem leitura, poucos por vez, e para de começar novos quando o tempo aperta. */
async function lerFila(max: number) {
  const { data: fila, error } = await servico().rpc("boleto_leitura_fila", { p_max: max });
  if (error) throw new Error(`Fila: ${error.message}`);
  const itens = (fila ?? []) as { origem: Origem; anexo_id: string }[];
  const inicio = Date.now();
  const saldo = { na_fila: itens.length, lidos: 0, pulados: 0, falhas: 0, input_tokens: 0, output_tokens: 0 };
  let proximo = 0;
  const trabalhar = async () => {
    while (proximo < itens.length && Date.now() - inicio < TEMPO_DA_FILA_MS) {
      const item = itens[proximo++];
      try {
        const l = await lerEGuardar(item.anexo_id, item.origem, "repescagem");
        saldo.lidos++;
        saldo.input_tokens += l.uso.input_tokens ?? 0;
        saldo.output_tokens += l.uso.output_tokens ?? 0;
      } catch (e) {
        if (e instanceof ErroLeitura && e.extra.nao_reservado) saldo.pulados++;
        else {
          saldo.falhas++;
          console.error(`[nfse-ler-boleto] fila ${item.anexo_id}: ${e instanceof Error ? e.message : e}`);
        }
      }
    }
  };
  await Promise.all(Array.from({ length: LEITURAS_AO_MESMO_TEMPO }, trabalhar));
  return { ok: true, versao: VERSAO, ...saldo, duracao_ms: Date.now() - inicio };
}

Deno.serve(async (req) => {
  console.log(`[nfse-ler-boleto] build=edge nfse-ler-boleto ${VERSAO}`);
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, erro: "Use POST" }, 405);

  const corpo = await req.json().catch(() => ({}));
  const origem: Origem = corpo?.origem === "nfe" ? "nfe" : "nfse";
  const acesso = await autorizado(req, origem);
  if (!acesso.ok) return json({ ok: false, erro: acesso.erro }, acesso.status);
  if (!ANTHROPIC_API_KEY) return json({ ok: false, erro: "ANTHROPIC_API_KEY não configurada" }, 500);

  const t0 = Date.now();
  try {
    const automatico = corpo?.automatico === true || corpo?.acao === "fila";
    if (automatico) {
      if (!acesso.segredo) return json({ ok: false, erro: "Só o banco dispara a leitura automática" }, 403);
      if (!(await interruptorLigado())) return json({ ok: false, erro: "Leitura automática desligada no Hub" }, 503);
    }
    if (corpo?.acao === "fila") {
      const max = Number.isInteger(corpo?.max) ? Math.min(Math.max(corpo.max, 1), 30) : 12;
      return json(await lerFila(max));
    }
    if (typeof corpo?.anexo_id === "string") {
      const lidoPor: LidoPor = automatico ? "automatico" : acesso.segredo ? "manual" : "botao";
      return json(await lerEGuardar(corpo.anexo_id, origem, lidoPor));
    }
    if (typeof corpo?.pdfBase64 === "string" && corpo.pdfBase64.length > 0) {
      const pdf64 = corpo.pdfBase64.includes(",") ? corpo.pdfBase64.split(",")[1] : corpo.pdfBase64;
      if (pdf64.length * 0.75 > LIMITE_BYTES) return json({ ok: false, erro: "O PDF passa de 10 MB" }, 413);
      return json({ ...(await lerPdf(pdf64, null, t0)), salvo: false });
    }
    return json({ ok: false, erro: "Mande anexo_id ou pdfBase64" }, 400);
  } catch (e) {
    if (e instanceof ErroLeitura) return json({ ok: false, erro: e.message, ...e.extra }, e.status);
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[nfse-ler-boleto] erro: ${msg}`);
    return json({ ok: false, erro: msg, uso: { duracao_ms: Date.now() - t0 } }, 500);
  }
});
