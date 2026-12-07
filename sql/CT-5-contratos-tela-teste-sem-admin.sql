-- =====================================================================
-- CT-5 — teste em PRODUÇÃO com usuário SEM is_admin (PLANO-CONTRATOS.md; CLAUDE.md:
-- "tela ou RPC nova só está validada depois de um teste com usuário sem a flag").
-- NADA FICA GRAVADO: o bloco termina com RAISE EXCEPTION de propósito — a transação inteira
-- é desfeita, inclusive a atribuição temporária do papel e a auditoria do gatilho
-- trg_hub_user_roles_audit. O resultado vem na própria mensagem de erro ("RESULTADO CT-5: …").
-- Técnica: set_config('request.jwt.claims') + set local role authenticated (PROJ-L2.9).
-- Os ids são lidos ANTES de virar o usuário comum (a RLS esconde contratos dele — correto).
-- Depois de rodar: conferir que não ficou atribuição do papel gestor_contratos.
-- =====================================================================
do $$
declare
  v_user uuid := (select p.user_id from public.profiles p
                   where coalesce(p.is_admin, false) = false and p.user_id is not null
                     and not public.user_has_permission(p.user_id, 'contratos.access')
                   order by p.user_id limit 1);
  v_role uuid := (select id from public.hub_roles where codigo = 'gestor_contratos');
  v17    uuid := (select id from public.contratos where numero_alvo = '000000017');
  v_sem  text;
  v_lista jsonb;
  v_det  jsonb;
begin
  if v_user is null or v_role is null or v17 is null then
    raise exception 'pré-condição: usuário comum %, papel %, contrato 017 %', v_user, v_role, v17;
  end if;

  -- 1) SEM o papel: tem de ser recusado
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.contratos_listar();
    v_sem := 'ABERTO (FALHA)';
  exception when others then
    v_sem := sqlstate || ' ' || sqlerrm;
  end;
  reset role;

  -- 2) COM o papel (atribuição temporária, desfeita no fim)
  insert into public.hub_user_roles (user_id, role_id, motivo)
  values (v_user, v_role, 'CT-5 teste sem admin — desfeito no mesmo bloco');
  set local role authenticated;
  v_lista := public.contratos_listar();
  v_det   := public.contrato_detalhe(v17);
  reset role;

  raise exception 'RESULTADO CT-5: sem papel = [%] | com papel: total %, primeiro %, último %, Ativos %, 017 parcelas %, histórico %, entidade com nome %',
    v_sem,
    v_lista->>'total',
    v_lista->'linhas'->0->>'numero_alvo',
    v_lista->'linhas'->(jsonb_array_length(v_lista->'linhas') - 1)->>'numero_alvo',
    (select x->>'contratos' from jsonb_array_elements(v_lista->'resumo'->'por_status') x where x->>'status' = 'Ativo'),
    jsonb_array_length(v_det->'parcelas'),
    jsonb_array_length(v_det->'historico'),
    (v_det->'entidade'->>'nome') is not null;
end
$$;
