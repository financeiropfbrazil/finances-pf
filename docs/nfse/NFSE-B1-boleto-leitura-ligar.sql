-- =====================================================================
-- NFSE-B1 (parte 2) — Liga a leitura automática do boleto: gatilho ao anexar + repescagem a cada 5 minutos.
-- Rodar só depois do NFSE-B1-boleto-leitura-aplicar.sql e do teste com 1 boleto. Mesmo OK do Pedro (29/12/2026).
-- Desligar sem desfazer: update public.sync_settings set enabled = false, paused_reason = '...' where job_name = 'boleto-leitura';
-- =====================================================================

-- Ao registrar um boleto, chama a leitura. Nunca impede o anexo: qualquer erro aqui vira aviso, e a repescagem lê depois.
create function public.boleto_leitura_ao_anexar()
returns trigger
language plpgsql security definer set search_path to 'public', 'vault'
as $fn$
declare
  v_secret text;
begin
  begin
    if not exists (select 1 from public.sync_settings where job_name = 'boleto-leitura' and enabled) then
      return new;
    end if;
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'sync_compras_cron_secret' limit 1;
    if v_secret is not null then
      perform net.http_post(
        url := 'https://hbtggrbauguukewiknew.supabase.co/functions/v1/nfse-ler-boleto',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
        body := jsonb_build_object('anexo_id', new.id, 'origem', tg_argv[0], 'automatico', true),
        timeout_milliseconds := 150000);
    end if;
  exception when others then
    raise warning 'boleto_leitura_ao_anexar(%): %', new.id, sqlerrm;
  end;
  return new;
end;
$fn$;
revoke execute on function public.boleto_leitura_ao_anexar() from public, anon, authenticated;

create trigger trg_boleto_leitura_nfe after insert on public.nfe_anexo
  for each row when (new.tipo = 'boleto') execute function public.boleto_leitura_ao_anexar('nfe');
create trigger trg_boleto_leitura_nfse after insert on public.nfse_anexo
  for each row when (new.tipo = 'boleto') execute function public.boleto_leitura_ao_anexar('nfse');

update public.sync_settings
   set enabled = true, paused_reason = null, paused_at = null, updated_at = now()
 where job_name = 'boleto-leitura';

select cron.schedule('boleto-leitura-repescagem', '*/5 * * * *', $cron$ select public.call_boleto_leitura_cron(); $cron$);
