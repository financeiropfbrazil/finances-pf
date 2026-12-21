-- =====================================================================
-- NFSE-L2-B — rollback: remove a RPC nova public.nfse_lancar_contexto(text). Nada mais foi criado ou alterado.
-- Só a tela da NFSE-L2-C chama esta RPC: tirar a tela antes (git revert) ou aceitar que ela mostre erro.
-- =====================================================================
begin;
do $pre$
begin
  if (select count(*) from public.compras_pedidos) < 2500 then
    raise exception 'pré-voo: banco errado? (compras_pedidos < 2500)';
  end if;
end $pre$;
drop function if exists public.nfse_lancar_contexto(text);
commit;
