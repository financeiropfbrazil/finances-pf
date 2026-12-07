-- =====================================================================
-- VND-10-D — rollback: volta cbs_exportar_notas_saida ao corpo da VND-10-C
-- (md5 51f3921a…), sem 'itens'. O Cockpit não depende do campo até a fase 3;
-- com a fase 3 no ar, desfazer antes o lado do Cockpit (ou ele só deixa de
-- receber itens novos).
-- =====================================================================
do $$
declare
  v_def  text := pg_get_functiondef('public.cbs_exportar_notas_saida(date, text, text, bigint, integer)'::regprocedure);
  v_ini  int  := position($m$        'itens',          coalesce(($m$ in v_def);
  v_fim  int  := position($m$          ), '[]'::jsonb),$m$ in v_def);
  v_novo text;
begin
  if v_ini = 0 or v_fim = 0 or v_fim < v_ini then
    raise exception 'trecho da VND-10-D não encontrado: revisar à mão';
  end if;
  -- tira da linha do 'itens' até o fim do coalesce (inclusive a quebra de linha)
  v_novo := left(v_def, v_ini - 1)
         || substr(v_def, v_fim + length($m$          ), '[]'::jsonb),$m$) + 1);
  if md5(v_novo) <> '51f3921ae7e60bc00b6310660b7bd5c1' then
    raise exception 'cbs_exportar_notas_saida não volta ao corpo da VND-10-C (md5 %): revisar à mão', md5(v_novo);
  end if;
  execute v_novo;
end $$;
