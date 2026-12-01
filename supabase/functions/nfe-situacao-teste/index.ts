// =====================================================================
// Edge Function: nfe-situacao-teste   — DESLIGADA (410)
// PLANO-NFE.md — NFE-CANC-0. Serviu para UM teste autorizado pelo Pedro em 01/12/2026 ("Sim, autorizo o teste para
// 1 NF"): consulta por chave na SEFAZ (erp-proxy /nfe/test-cert, certificado da P&F) da NF-e 12118 → cStat 138
// "Documento localizado", 1,3 s, sem consumo indevido. Republicada desligada logo depois do teste; a conferência de
// verdade, se o Pedro aprovar, nasce em função própria, com tabela, limite de consultas e kill-switch.
// =====================================================================
Deno.serve(() =>
  new Response(JSON.stringify({ error: "Função de teste desligada (NFE-CANC-0, 01/12/2026)" }), {
    status: 410, headers: { "Content-Type": "application/json" },
  })
);
