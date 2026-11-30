-- NFSE-1.21 — volta atrás. Antes: publicar de novo a Edge entregar-boleto-nfse v1 (a v2 chama a função e grava `acao`).
do $$ begin
  if (select count(*) from public.compras_pedidos) < 2000 then raise exception 'Fingerprint: não parece o Financial Hub'; end if;
end $$;
drop function if exists public.nfse_fila_lancamento();
alter table public.nfse_boleto_entrega drop column if exists acao;
