-- CT-9a — testes LOCAIS (Postgres 16) com respostas REAIS do Alvo (só leitura, 10/12/2026):
-- contratos 017, 021, 029, 032, 047, 049 (Contrato/Load), 37 NFs "ENTRADA POR CONTRATO" (MovEstq/Load)
-- e os títulos dessas NFs e projeções (fin_parcelas_pagar do Hub). Ordem: ver o cabeçalho do
-- CT-9a-execucao-teste-ambiente.sql; os dados e as NFs são gerados por um script (fora do repo).
-- "Hoje" dos testes = 2026-12-10 (vencidas = vencimento < hoje).
\set ON_ERROR_STOP 1

create or replace function pg_temp.virar(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true) $$;
create or replace function pg_temp.parc(p_num text, p_seq int) returns jsonb language sql as $$
  select x from jsonb_array_elements(contrato_execucao((select id from contratos where numero_alvo = p_num))->'parcelas') x
   where (x->>'sequencia')::int = p_seq $$;
create or replace function pg_temp.avisos(p jsonb) returns text language sql as $$
  select coalesce(string_agg(a, ',' order by a), '') from jsonb_array_elements_text(p->'avisos') a $$;

-- ---------------------------------------------------------------- gravação
do $$ declare n int; m int; begin
  select count(*), count(*) filter (where situacao = 'lida') into n, m from contratos_nf;
  if n <> 37 or m <> 37 then raise exception 'FALHOU G1 % %', n, m; end if;
  select count(*) into n from contratos_nf_item;
  if n <> 37 then raise exception 'FALHOU G1 itens %', n; end if;
  select count(*) into n from contratos_nf_item where sequencia_parcela is null;
  if n <> 8 then raise exception 'FALHOU G1 sem parcela %', n; end if;
  raise notice 'OK G1 — 37 NFs gravadas, 37 itens de contrato, 8 sem parcela informada (igual à amostra do Alvo)';
end $$;

do $$ declare r jsonb; begin
  r := contratos_nf_gravar(22273, (select payload_alvo from contratos_nf where chave_movestq = 22273));
  if r->>'resultado' <> 'sem_mudanca' or (r->>'itens_contrato')::int <> 1 then raise exception 'FALHOU G2 %', r; end if;
  raise notice 'OK G2 — regravar a mesma resposta = sem_mudanca';
end $$;

do $$ declare r jsonb; ok boolean := false; begin
  begin perform contratos_nf_gravar(99999, (select payload_alvo from contratos_nf where chave_movestq = 22273));
  exception when others then ok := sqlerrm like 'a NF recebida%não é a pedida%'; end;
  if not ok or exists (select 1 from contratos_nf where chave_movestq = 99999) then raise exception 'FALHOU G3'; end if;
  ok := false;
  begin perform contratos_nf_gravar(22273, '{"Message":"Default_CommandTimeout","Success":false}'::jsonb);
  exception when others then ok := sqlerrm like 'resposta do Alvo sem NF%Default_CommandTimeout%'; end;
  if not ok or (select situacao from contratos_nf where chave_movestq = 22273) <> 'lida' then raise exception 'FALHOU G3b'; end if;
  raise notice 'OK G3 — resposta de outra NF e envelope de erro do Alvo recusados, nada gravado';
end $$;

do $$ declare r jsonb; v jsonb; begin
  v := (select payload_alvo from contratos_nf where chave_movestq = 22273);
  r := contratos_nf_gravar(22273, null);
  if r->>'resultado' <> 'nao_encontrada' or (select ausente_desde is null from contratos_nf where chave_movestq = 22273)
     or (select count(*) from contratos_nf_item where chave_movestq = 22273) <> 1 then raise exception 'FALHOU G4 %', r; end if;
  if pg_temp.parc('000000032', 3)->>'situacao' <> 'prevista' then raise exception 'FALHOU G4 tela'; end if;
  r := contratos_nf_gravar(22273, v);
  if (select ausente_desde is not null or situacao <> 'lida' from contratos_nf where chave_movestq = 22273) then raise exception 'FALHOU G4 volta'; end if;
  raise notice 'OK G4 — corpo nulo marca a NF como excluída (sem apagar), a parcela volta a prevista; reler restaura';
end $$;

do $$ declare r jsonb; i int; begin
  for i in 1..5 loop r := contratos_nf_registrar_falha(77777, 'HTTP 502'); end loop;
  if (r->>'tentativas')::int <> 5 or r->>'situacao' <> 'estacionada' then raise exception 'FALHOU G5 %', r; end if;
  r := contratos_nf_registrar_falha(22273, 'HTTP 502 na releitura');
  if r->>'situacao' <> 'lida' then raise exception 'FALHOU G5b %', r; end if;
  update contratos_nf set tentativas = 0, proxima_em = null, ultimo_erro = null where chave_movestq = 22273;
  delete from contratos_nf where chave_movestq = 77777;
  raise notice 'OK G5 — 5 falhas estacionam a NF; falha na releitura não apaga o que já foi lido';
end $$;

do $$ declare f jsonb; begin
  insert into rastreio_nf values ('1.01', 88881, '1', 'E0000238', '0000522', '2026-12-09', 'ok'),   -- nova
                                 ('1.01', 88882, '2', 'E0000091', '0000522', '2026-12-09', 'ok'),   -- outro tipo
                                 ('1.01', 88883, '3', 'E0000238', '0000522', '2026-12-09', 'nao_encontrada'); -- excluída
  update contratos_nf set lida_em = now() - interval '2 days' where chave_movestq = 23068;     -- recente: releitura
  update contratos_nf set lida_em = now() - interval '2 days' where chave_movestq = 20747;     -- antiga: fora da janela
  f := contratos_nf_fila();
  if jsonb_array_length(f) <> 2 or f->0->>'chave_movestq' <> '88881' or f->0->>'motivo' <> 'nova'
     or f->1->>'chave_movestq' <> '23068' or f->1->>'motivo' <> 'releitura' then raise exception 'FALHOU G6 %', f; end if;
  delete from rastreio_nf where chave_movestq in (88881, 88882, 88883);
  update contratos_nf set lida_em = now() where chave_movestq in (23068, 20747);
  raise notice 'OK G6 — fila: NF nova primeiro, releitura só das recentes, ignora outro tipo e NF excluída';
end $$;

-- ---------------------------------------------------------------- acesso
do $$ declare ok boolean := false; begin
  set local role anon;
  begin perform contrato_execucao(gen_random_uuid()); exception when others then ok := sqlerrm like '%permission denied%'; end;
  if not ok then raise exception 'FALHOU A1'; end if; raise notice 'OK A1 — anon não executa a consulta';
end $$;

do $$ declare ok1 boolean := false; ok2 boolean := false; n int; begin
  perform pg_temp.virar('aaaaaaaa-0000-0000-0000-000000000001'); set local role authenticated;
  begin perform contrato_execucao(gen_random_uuid()); exception when others then ok1 := sqlstate = '42501' and sqlerrm = 'Sem permissão para Contratos'; end;
  begin perform contratos_nf_gravar(1, null); exception when others then ok2 := sqlerrm like '%permission denied%'; end;
  select count(*) into n from contratos_nf;
  if not (ok1 and ok2 and n = 0) then raise exception 'FALHOU A2 % % %', ok1, ok2, n; end if;
  raise notice 'OK A2 — usuário SEM o papel: consulta recusada (42501), gravação fechada, tabela direta = 0 linhas';
end $$;

insert into hub_user_roles (user_id, role_id) select 'aaaaaaaa-0000-0000-0000-000000000001', id from hub_roles where codigo = 'gestor_contratos';

do $$ declare r jsonb; begin
  perform pg_temp.virar('aaaaaaaa-0000-0000-0000-000000000001'); set local role authenticated;
  r := contrato_execucao((select id from contratos where numero_alvo = '000000032'));
  if r->'contrato'->>'numero_alvo' <> '000000032' or jsonb_array_length(r->'parcelas') <> 12 then raise exception 'FALHOU A3 %', left(r::text, 300); end if;
  raise notice 'OK A3 — COM o papel: contrato 032 com 12 parcelas';
end $$;
