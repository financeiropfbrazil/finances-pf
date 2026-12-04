-- =====================================================================
-- CT-4 — Função de disparo da Edge sync-contratos-cron (PLANO-CONTRATOS.md §4.1.2)
-- Projeto: hbtggrbauguukewiknew (Financial Hub).
-- Cópia da public.call_sync_nf_saida_cron(text, jsonb) lida em produção em
-- 04/12/2026; muda só a URL. Usada pela carga manual (CT-4) e pelo cron (CT-7).
-- ACL igual à da função de Vendas: EXECUTE só para postgres (dono) e service_role
-- — NÃO repete o BL-27 (call_sync_*_cron antigas executáveis por anon).
-- Rollback: sql/CT-4-call-sync-contratos-rollback.sql
-- Pré-voo (04/12/2026): compras_pedidos ~2.621; segredo sync_compras_cron_secret
-- no Vault = 1; função ainda não existe.
-- =====================================================================
do $$
begin
  if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'call_sync_contratos_cron') then
    raise exception 'CT-4: call_sync_contratos_cron já existe';
  end if;
  if not exists (select 1 from vault.secrets where name = 'sync_compras_cron_secret') then
    raise exception 'CT-4: segredo sync_compras_cron_secret não está no Vault';
  end if;
end
$$;

create function public.call_sync_contratos_cron(p_triggered_by text default 'pg_cron', p_body jsonb default '{}'::jsonb)
returns bigint
language plpgsql security definer set search_path to 'public', 'vault' as $function$
declare
  v_secret text;
  v_request_id bigint;
  v_url text := 'https://hbtggrbauguukewiknew.supabase.co/functions/v1/sync-contratos-cron';
  v_safe text;
begin
  v_safe := case when p_triggered_by in ('pg_cron', 'manual_admin', 'test') then p_triggered_by else 'pg_cron' end;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'sync_compras_cron_secret' limit 1;
  if v_secret is null then
    raise exception 'Secret sync_compras_cron_secret não encontrado no Vault';
  end if;
  select net.http_post(
           url := v_url,
           headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
           body := coalesce(p_body, '{}'::jsonb) || jsonb_build_object('triggered_by', v_safe),
           timeout_milliseconds := 150000)
    into v_request_id;
  return v_request_id;
end;
$function$;

revoke execute on function public.call_sync_contratos_cron(text, jsonb) from public, anon, authenticated;
