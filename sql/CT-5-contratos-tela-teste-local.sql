-- CT-5 — testes LOCAIS de acesso e conteúdo (Postgres 16), depois do CT-5-contratos-tela-teste-ambiente.sql
-- e do CT-5-contratos-tela.sql. Resultado em 04/12/2026: OK A1–A5, F1–F9, D1–D5 (PLANO-CONTRATOS.md §8).
\set ON_ERROR_STOP 1
-- usuário A = comum; B = admin
create or replace function pg_temp.virar(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true) $$;

do $$ declare ok boolean := false; begin
  set local role anon;
  begin perform contratos_listar(); exception when others then ok := sqlstate = '42501' and sqlerrm like '%permission denied%'; raise notice '   anon: %', sqlerrm; end;
  if not ok then raise exception 'FALHOU A1'; end if; raise notice 'OK A1 — anon não executa a lista';
end $$;

do $$ declare ok1 boolean := false; ok2 boolean := false; n int; begin
  perform pg_temp.virar('aaaaaaaa-0000-0000-0000-000000000001'); set local role authenticated;
  begin perform contratos_listar(); exception when others then ok1 := sqlstate = '42501' and sqlerrm = 'Sem permissão para Contratos'; end;
  begin perform contrato_detalhe(gen_random_uuid()); exception when others then ok2 := sqlstate = '42501'; end;
  begin perform _contratos_filtrados(null,null,null,null,null,null); raise exception 'filtro interno aberto'; exception when others then if sqlerrm = 'filtro interno aberto' then raise; end if; end;
  select count(*) into n from contratos;   -- leitura direta: RLS só admin
  if not (ok1 and ok2 and n = 0) then raise exception 'FALHOU A2 % % %', ok1, ok2, n; end if;
  raise notice 'OK A2 — usuário comum SEM o papel: lista e detalhe recusados (42501), filtro interno fechado, tabela direta = 0 linhas';
end $$;

insert into hub_user_roles (user_id, role_id) select 'aaaaaaaa-0000-0000-0000-000000000001', id from hub_roles where codigo = 'gestor_contratos';

do $$ declare r jsonb; begin
  perform pg_temp.virar('aaaaaaaa-0000-0000-0000-000000000001'); set local role authenticated;
  r := contratos_listar();
  if (r->>'total')::int <> 36 or r->'linhas'->0->>'numero_alvo' <> '000000060' or r->'linhas'->35->>'numero_alvo' <> '000000017'
     or (select (x->>'contratos')::int from jsonb_array_elements(r->'resumo'->'por_status') x where x->>'status' = 'Ativo') <> 30
  then raise exception 'FALHOU A3 %', left(r::text, 400); end if;
  raise notice 'OK A3 — COM o papel: 36 contratos, do 060 ao 017 (decrescente), 30 Ativos; última rodada = %', r->'ultima_rodada';
end $$;

do $$ declare n int; begin
  perform pg_temp.virar('aaaaaaaa-0000-0000-0000-000000000001'); set local role authenticated;
  n := (contratos_listar('2026-11-01', '2026-11-30')->>'total')::int;                  if n <> 12 then raise exception 'FALHOU F1 %', n; end if;
  n := (contratos_listar('2026-12-01', '2026-12-31', 'vigencia')->>'total')::int;      if n <> 31 then raise exception 'FALHOU F2 %', n; end if;
  n := (contratos_listar(p_status => array['Proposta'])->>'total')::int;               if n <> 4  then raise exception 'FALHOU F3 %', n; end if;
  n := (contratos_listar(p_busca => '17')->>'total')::int;                             if n <> 1  then raise exception 'FALHOU F4 %', n; end if;
  n := (contratos_listar(p_busca => '000000060')->>'total')::int;                      if n <> 1  then raise exception 'FALHOU F5 %', n; end if;
  n := (contratos_listar(p_busca => 'teste 1861')->>'total')::int;                     if n <> 1  then raise exception 'FALHOU F6 %', n; end if;
  n := (contratos_listar(p_busca => '66.901.633')->>'total')::int;                     if n <> 1  then raise exception 'FALHOU F7 %', n; end if;
  n := (contratos_listar(p_busca => 'PF-PJ-2026')->>'total')::int;                     if n <> 1  then raise exception 'FALHOU F8 %', n; end if;
  raise notice 'OK F1–F8 — nov/2026 por data = 12; vigentes em dez/2026 (fim = prorrogação) = 31; Proposta = 4; busca por número, nome, CNPJ e descrição';
end $$;

do $$ declare ok1 boolean := false; ok2 boolean := false; begin
  perform pg_temp.virar('aaaaaaaa-0000-0000-0000-000000000001'); set local role authenticated;
  begin perform contratos_listar(p_base => 'emissao'); exception when others then ok1 := sqlstate = '22023'; end;
  begin perform contratos_listar('2026-12-31', '2026-12-01'); exception when others then ok2 := sqlstate = '22023'; end;
  if not (ok1 and ok2) then raise exception 'FALHOU F9'; end if;
  raise notice 'OK F9 — base inválida e período invertido recusados (22023)';
end $$;

do $$ declare d jsonb; t text; v17 uuid := (select id from contratos where numero_alvo = '000000017'); begin
  perform pg_temp.virar('aaaaaaaa-0000-0000-0000-000000000001'); set local role authenticated;
  d := contrato_detalhe(v17);
  t := d::text;
  if d->'contrato'->>'descricao' not like 'PF-PJ-2026-001%' or d->'contrato'->>'tipo_contrato' <> 'Prestação de Serviço'
     or d->'entidade'->>'nome' <> 'ENTIDADE TESTE 1861' or d->'contrato'->>'aguardando_aprovacao_de' is not null
     or d->'itens'->0->>'nome_produto' <> 'SERVIÇO TESTE'
     or d->'classes'->0->>'nome_classe' <> 'CLASSE TESTE 16.01' or jsonb_array_length(d->'classes'->0->'rateio') <> 2
     or d->'classes'->0->'rateio'->0->>'nome_cc' <> 'CC TESTE 1'
     or jsonb_array_length(d->'parcelas') <> 12 or (d->'resumo_parcelas'->>'com_titulo_no_financeiro')::int <> 12
     or (d->'resumo_parcelas'->>'soma_igual_valor_atual')::boolean is not true
     or d->'parcelas'->0->>'chave_docfin' <> '31859'
     or d->'vigencia'->>'fim_efetivo' <> '2027-06-30'
     or d->'contrato'->>'arquivo' not like 'Contrato_Presta%'
  then raise exception 'FALHOU D1 %', left(t, 600); end if;
  if t ~ '(DataAprovacao|UserProximoAprovador|ValorSaldo|ValorExecutado|ValorReal|DataCotacaoMoeda|QuantidadeDias)' then
    raise exception 'FALHOU D1 — campo proibido no detalhe'; end if;
  raise notice 'OK D1 — 017: cabeçalho, entidade, item, classe+rateio com nomes, 12 parcelas (títulos 31859…), soma = valor atual, arquivo = %', d->'contrato'->>'arquivo';
  raise notice '   fim efetivo = %, sem campos proibidos', d->'vigencia'->>'fim_efetivo';
end $$;

do $$ declare d jsonb; h jsonb; n_apr int; n_rep int; v17 uuid := (select id from contratos where numero_alvo = '000000017'); begin
  perform pg_temp.virar('aaaaaaaa-0000-0000-0000-000000000001'); set local role authenticated;
  d := contrato_detalhe(v17);
  h := d->'historico';
  select count(*) filter (where x->>'tipo' = 'aprovacao'), count(*) filter (where x->>'tipo' = 'reprovacao') into n_apr, n_rep from jsonb_array_elements(h) x;
  if jsonb_array_length(h) <> 19 or n_apr <> 4 or n_rep <> 2 then raise exception 'FALHOU D2 % % %', jsonb_array_length(h), n_apr, n_rep; end if;
  raise notice 'OK D2 — linha do tempo do 017: 19 eventos (9 status + 10 histórico), 4 aprovações, 2 reprovações:';
  for h in select x from jsonb_array_elements(d->'historico') x where x->>'tipo' in ('aprovacao','reprovacao') loop
    raise notice '     % · % · % · %', left(h->>'quando', 16), h->>'tipo', h->>'pessoa', coalesce(h->>'motivo', '');
  end loop;
end $$;

do $$ declare d jsonb; v60 uuid := (select id from contratos where numero_alvo = '000000060'); v59 uuid := (select id from contratos where numero_alvo = '000000059'); begin
  perform pg_temp.virar('aaaaaaaa-0000-0000-0000-000000000001'); set local role authenticated;
  d := contrato_detalhe(v60);
  if d->'itens'->0->>'nome_produto' is not null or d->'itens'->0->>'codigo_produto' <> '001.012.003'
     or (d->'resumo_parcelas'->>'com_titulo_no_financeiro')::int <> 0 or jsonb_array_length(d->'historico') <> 0 then raise exception 'FALHOU D3 %', left(d::text, 400); end if;
  d := contrato_detalhe(v59);  -- só a linha da lista (versão 0)
  if d->'contrato'->>'status' <> 'Em Espera' or jsonb_array_length(d->'itens') <> 0 then raise exception 'FALHOU D4 %', left(d::text, 300); end if;
  if contrato_detalhe('00000000-0000-0000-0000-000000000000') is not null then raise exception 'FALHOU D5'; end if;
  raise notice 'OK D3–D5 — 060 (produto sem nome no Hub → só código; sem título; sem histórico); 059 sem detalhe lido não quebra; id inexistente = null';
end $$;

update hub_user_roles set revogado_em = now() where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
do $$ declare ok boolean := false; begin
  perform pg_temp.virar('aaaaaaaa-0000-0000-0000-000000000001'); set local role authenticated;
  begin perform contratos_listar(); exception when others then ok := sqlstate = '42501'; end;
  if not ok then raise exception 'FALHOU A4'; end if; raise notice 'OK A4 — papel revogado: recusado de novo';
end $$;

do $$ declare r jsonb; begin
  perform pg_temp.virar('bbbbbbbb-0000-0000-0000-000000000002'); set local role authenticated;
  r := contratos_listar();
  if (r->>'total')::int <> 36 then raise exception 'FALHOU A5'; end if;
  raise notice 'OK A5 — admin (sem o papel) lê os 36';
end $$;
