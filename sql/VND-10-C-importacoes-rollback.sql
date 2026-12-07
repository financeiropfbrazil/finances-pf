-- =====================================================================
-- VND-10-C — rollback: volta cbs_exportar_notas_saida ao corpo da VND-10-A (md5 e9a94618…).
-- As importações já gravadas no Cockpit saem de lá com o rollback da 016 (ou na
-- próxima rodada completa, pela trava de 5%).
-- =====================================================================
do $$
declare
  v_def  text := pg_get_functiondef('public.cbs_exportar_notas_saida(date, text, text, bigint, integer)'::regprocedure);
  v_novo text := v_def;
begin
  v_novo := replace(v_novo,
    $b$where (s.tipo_nota = 'Saída' or (s.tipo_nota = 'Entrada' and s.uf = 'EX')) and s.ausente_desde is null$b$,
    $a$where s.tipo_nota = 'Saída' and s.ausente_desde is null$a$);
  v_novo := replace(v_novo,
    $b$        'tipo_nota',      p.tipo_nota,
        'valor_icms',     p.valor_icms,$b$,
    $a$        'valor_icms',     p.valor_icms,$a$);
  if md5(v_novo) <> 'e9a9461883c0e639fed2bd863be51483' then
    raise exception 'cbs_exportar_notas_saida não volta ao corpo da VND-10-A (md5 %): revisar à mão', md5(v_novo);
  end if;
  execute v_novo;
end $$;
