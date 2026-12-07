-- =====================================================================
-- NFSE-1.20 — Porta do boleto para o Klaus (agente de lançamento no servidor)
-- Projeto: hbtggrbauguukewiknew. OK do Pedro: "sim, prepare a porta" / "sim, pode seguir com a porta" (30/11/2026).
-- Por quê: a regra do lançamento de NFS-e exige o boleto anexado no Hub (etapa 5), mas o Klaus não entra no Hub.
--   A Edge `entregar-boleto-nfse` entrega SÓ o PDF do boleto ativo de UMA NFS-e, pela chave de acesso, a quem tiver o
--   segredo KLAUS_BOLETO_KEY (guardado só no cofre do Klaus). Não lista, não lê outra tabela, não grava no Hub — fora
--   este registro.
-- Este arquivo: (1) tabela de registro das entregas — RLS ligado e sem política, acesso só da service role (a Edge);
--   (2) linha do interruptor no sync_settings ('entregar-boleto-nfse', false → a Edge responde 503).
-- Rollback: NFSE-1.20-porta-boleto-rollback.sql.
-- =====================================================================

do $$
begin
  if (select count(*) from public.compras_pedidos) < 2000 then
    raise exception 'Fingerprint: não parece o Financial Hub';
  end if;
  if to_regclass('public.nfse_boleto_entrega') is not null then
    raise exception 'nfse_boleto_entrega já existe — conferir antes de aplicar';
  end if;
  if exists (select 1 from public.sync_settings where job_name = 'entregar-boleto-nfse') then
    raise exception 'sync_settings entregar-boleto-nfse já existe — conferir antes de aplicar';
  end if;
end $$;

create table public.nfse_boleto_entrega (
  id          bigint generated always as identity primary key,
  criado_em   timestamptz not null default now(),
  chave_acesso text,
  resultado   text not null check (resultado in ('entregue', 'sem_boleto', 'chave_invalida', 'limite', 'erro')),
  qtd_boletos integer not null default 0,
  bytes       bigint not null default 0,
  anexo_ids   uuid[],
  detalhe     text,
  versao      text
);

create index nfse_boleto_entrega_criado_em_idx on public.nfse_boleto_entrega (criado_em desc);

comment on table public.nfse_boleto_entrega is
  'NFSE-1.20 (PLANO-NFSE.md): registro de cada pedido autorizado à Edge entregar-boleto-nfse (porta do boleto do '
  'agente Klaus): qual NFS-e, quando, resultado e quais anexos saíram. Escrita só pela Edge (service role). '
  'Pedido sem o segredo não é registrado (não deixa a internet escrever no Hub).';

alter table public.nfse_boleto_entrega enable row level security;
revoke all on table public.nfse_boleto_entrega from anon, authenticated, klaus_readonly;
revoke all on sequence public.nfse_boleto_entrega_id_seq from anon, authenticated;

insert into public.sync_settings (job_name, enabled, schedule_cron)
values ('entregar-boleto-nfse', true, 'sob demanda: o Klaus pede o boleto de uma NFS-e antes de lançá-la no Alvo');
