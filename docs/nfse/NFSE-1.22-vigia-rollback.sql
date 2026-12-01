-- NFSE-1.22 — volta atrás. Antes: publicar de novo a Edge entregar-boleto-nfse v2 (a v3 chama a função e grava
-- acao 'canceladas' / resultado 'nota_cancelada'). As linhas do registro com esses valores precisam sair da regra
-- antiga: elas são apagadas aqui (só o registro de pedidos da porta, nenhum dado de nota).
begin;
do $$ begin
  if (select count(*) from public.compras_pedidos) < 2000 then raise exception 'Fingerprint: não parece o Financial Hub'; end if;
end $$;
drop function if exists public.nfse_vigia_cancelada(text);
delete from public.nfse_boleto_entrega where acao = 'canceladas' or resultado = 'nota_cancelada';
alter table public.nfse_boleto_entrega drop constraint nfse_boleto_entrega_acao_check;
alter table public.nfse_boleto_entrega add constraint nfse_boleto_entrega_acao_check check (acao in ('boleto', 'fila'));
alter table public.nfse_boleto_entrega drop constraint nfse_boleto_entrega_resultado_check;
alter table public.nfse_boleto_entrega add constraint nfse_boleto_entrega_resultado_check
  check (resultado in ('entregue', 'sem_boleto', 'chave_invalida', 'limite', 'erro'));
commit;
