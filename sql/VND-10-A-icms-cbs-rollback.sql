-- =====================================================================
-- VND-10-A — rollback: volta cbs_exportar_notas_saida ao corpo da VND-10 (md5 80e133cb…).
-- =====================================================================
do $$
declare
  v_def  text := pg_get_functiondef('public.cbs_exportar_notas_saida(date, text, text, bigint, integer)'::regprocedure);
  v_novo text;
begin
  v_novo := replace(v_def,
    $b$        'valor_icms',     p.valor_icms,
        'base_icms',      (select case when (v.payload_alvo->>'BaseICMS') ~ '^-?[0-9]+(\.[0-9]+)?$'
                                       then (v.payload_alvo->>'BaseICMS')::numeric end
                             from nf_saida_versao v where v.nf_saida_id = p.id
                            order by v.lido_em desc limit 1),
        'valor_mercadoria', coalesce(p.valor_produto, 0) + coalesce(p.valor_frete, 0) + coalesce(p.valor_seguro, 0)
                            + coalesce(p.valor_despesa, 0) - coalesce(p.valor_desconto, 0),
        'valor_ipi',      p.valor_ipi,
        'cancelada',      p.cancelada,$b$,
    $a$        'cancelada',      p.cancelada,$a$);
  if md5(v_novo) <> '80e133cbaf011516db6148c9604ad899' then
    raise exception 'cbs_exportar_notas_saida não volta ao corpo da VND-10 (md5 %): revisar à mão', md5(v_novo);
  end if;
  execute v_novo;
end $$;
