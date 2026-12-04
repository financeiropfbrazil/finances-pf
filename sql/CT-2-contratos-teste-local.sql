-- CT-2 — teste LOCAL (Postgres 16) do sql/CT-2-contratos.sql com amostras REAIS do Alvo (04/12/2026).
-- Não roda no Supabase. Ordem: CT-2-contratos-teste-ambiente.sql → CT-2-contratos.sql → este arquivo,
-- rodando o psql dentro de uma pasta cuja vizinha ../swagger/ tenha as amostras (NÃO versionadas: dados reais):
--   list_all.json, list_all_c.json (GetListForComponents completo, 2 leituras), load17.json (Load 000000017),
--   load60.json (Load 000000060), probe.json (Load de número inexistente = objeto em branco),
--   load17b.json (resposta BrokenRulesException Default_CommandTimeout).
-- Resultado em 04/12/2026: OK T1 … OK T14 (PLANO-CONTRATOS.md §8).
\set ON_ERROR_STOP 1
\set lista   `cat ../swagger/list_all.json`
\set lista_c `cat ../swagger/list_all_c.json`
\set load17  `cat ../swagger/load17.json`
\set load60  `cat ../swagger/load60.json`
\set branco  `cat ../swagger/probe.json`
\set timeout `cat ../swagger/load17b.json`
create schema if not exists teste;
drop table if exists teste.amostras;
create table teste.amostras (nome text primary key, j jsonb not null);
insert into teste.amostras values ('lista', :'lista'), ('lista_c', :'lista_c'), ('load17', :'load17'),
  ('load60', :'load60'), ('branco', :'branco'), ('timeout', :'timeout');
grant usage on schema teste to service_role; grant select on teste.amostras to service_role;
create or replace function teste.a(n text) returns jsonb language sql as $$ select j from teste.amostras where nome = n $$;
grant execute on function teste.a(text) to service_role;
create or replace function teste.id(n text) returns uuid language sql as $$ select id from public.contratos where numero_alvo = n $$;
grant execute on function teste.id(text) to service_role;

set role service_role;

do $$ declare r jsonb; c record; begin
  r := contratos_registrar_lista(teste.a('lista'));
  raise notice 'T1 lista: %', r;
  if (r->>'novos')::int <> 36 or (r->>'fora_da_lista')::int <> 0 then raise exception 'FALHOU T1'; end if;
  select * into c from contratos where numero_alvo = '000000017';
  if c.status <> 'Ativo' or c.data_contrato <> '2026-08-04' or c.inicio_vigencia <> '2026-07-01'
     or c.fim_vigencia <> '2027-06-30' or c.valor_atual <> 135000 or c.detalhe_status <> 'pendente'
     or c.versao <> 0 or c.descricao is not null or c.dia_base_pagamento <> 11 then raise exception 'FALHOU T1 campos: %', row_to_json(c); end if;
  raise notice 'OK T1 — 36 novos; 017 com status/datas/valor da lista, descrição ainda vazia';
end $$;

do $$ declare r jsonb; begin
  r := contratos_registrar_lista(teste.a('lista_c'));
  if (r->>'iguais')::int <> 36 or (r->>'mudaram')::int <> 0 then raise exception 'FALHOU T2 %', r; end if;
  raise notice 'OK T2 — 2ª leitura da lista: 36 iguais (hash estável) %', r;
end $$;

do $$ declare r jsonb; c record; begin
  r := contratos_gravar_detalhe(teste.id('000000017'), teste.a('load17'));
  select * into c from contratos where numero_alvo = '000000017';
  if r->>'resultado' <> 'nova_versao' or c.versao <> 1 or c.descricao not like 'PF-PJ-2026-001%'
     or c.objeto not like 'Prorrogação de Vigência%' or c.cadastrado_por <> 'MIRLENE.OLIVEIRA'
     or c.tipo_renovacao <> 'Aditivo' or c.codigo_cond_pag <> '0000019' or c.periodo_vencimento <> 'Mensal'
     or c.detalhe_status <> 'carregado' then raise exception 'FALHOU T3 % %', r, row_to_json(c); end if;
  if (select count(*) from contratos_versao where contrato_id = c.id) <> 1 then raise exception 'FALHOU T3 versões'; end if;
  if (select jsonb_array_length(payload_alvo->'ParcPagContratoChildList') from contratos_versao where contrato_id = c.id) <> 12 then raise exception 'FALHOU T3 parcelas'; end if;
  raise notice 'OK T3 — Load do 017: versão 1, descrição/objeto/cadastro gravados, 12 parcelas no payload';
end $$;

do $$ declare r jsonb; begin
  r := contratos_gravar_detalhe(teste.id('000000017'), teste.a('load17'));
  if r->>'resultado' <> 'sem_mudanca' or (r->>'versao')::int <> 1
     or (select count(*) from contratos_versao where contrato_id = teste.id('000000017')) <> 1 then raise exception 'FALHOU T4 %', r; end if;
  raise notice 'OK T4 — mesmo Load de novo: sem_mudanca, nenhuma versão nova';
end $$;

do $$ declare r jsonb; c record; begin
  r := contratos_registrar_lista(teste.a('lista'));
  select * into c from contratos where numero_alvo = '000000017';
  if c.descricao not like 'PF-PJ-2026-001%' or c.objeto is null or c.detalhe_status <> 'carregado' then raise exception 'FALHOU T5 %', row_to_json(c); end if;
  raise notice 'OK T5 — lista depois do Load NÃO apaga descrição/objeto (Contrato1Object.Nome vem null na lista)';
end $$;

do $$ declare ok boolean := false; c record; begin
  begin perform contratos_gravar_detalhe(teste.id('000000017'), teste.a('timeout'));
  exception when others then ok := sqlerrm like '%sem contrato%Default_CommandTimeout%'; raise notice '   erro capturado: %', sqlerrm; end;
  select * into c from contratos where numero_alvo = '000000017';
  if not ok or c.versao <> 1 or c.detalhe_status <> 'carregado' or c.ausente_desde is not null then raise exception 'FALHOU T6'; end if;
  raise notice 'OK T6 — Default_CommandTimeout recusado; cópia intacta';
end $$;

do $$ declare r jsonb; begin
  r := contratos_registrar_falha(teste.id('000000017'), 'Default_CommandTimeout');
  if (r->>'tentativas')::int <> 1 or r->>'detalhe_status' <> 'erro'
     or (select proxima_em from contratos where id = teste.id('000000017')) not between now() + interval '14 min' and now() + interval '16 min'
  then raise exception 'FALHOU T7 %', r; end if;
  perform contratos_gravar_detalhe(teste.id('000000017'), teste.a('load17'));
  if (select tentativas from contratos where id = teste.id('000000017')) <> 0 then raise exception 'FALHOU T7 reset'; end if;
  raise notice 'OK T7 — falha: tentativa 1, nova tentativa em 15 min; leitura boa zera o contador';
end $$;

do $$ declare ok boolean := false; begin
  begin perform contratos_gravar_detalhe(teste.id('000000017'), teste.a('branco'));
  exception when others then ok := sqlerrm like '%exclusão NÃO marcada%'; raise notice '   erro capturado: %', sqlerrm; end;
  if not ok or (select ausente_desde from contratos where id = teste.id('000000017')) is not null then raise exception 'FALHOU T8'; end if;
  raise notice 'OK T8 — Load em branco de contrato que está na lista: recusado, exclusão não marcada';
end $$;

do $$ declare ok boolean := false; begin
  begin perform contratos_gravar_detalhe(teste.id('000000017'), teste.a('load60'));
  exception when others then ok := sqlerrm like '%não é do contrato%'; raise notice '   erro capturado: %', sqlerrm; end;
  if not ok then raise exception 'FALHOU T9'; end if;
  raise notice 'OK T9 — detalhe de outro contrato recusado';
end $$;

do $$ declare ok1 boolean := false; ok2 boolean := false; begin
  begin perform contratos_registrar_lista('[]'::jsonb);
  exception when others then ok1 := sqlerrm like '%lista vazia%'; raise notice '   erro capturado: %', sqlerrm; end;
  begin perform contratos_registrar_lista((select jsonb_agg(x) from (select x from jsonb_array_elements(teste.a('lista')) x limit 10) s));
  exception when others then ok2 := sqlerrm like '%anti-wipe%'; raise notice '   erro capturado: %', sqlerrm; end;
  if not ok1 or not ok2 or exists (select 1 from contratos where fora_da_lista_desde is not null) then raise exception 'FALHOU T10'; end if;
  raise notice 'OK T10 — anti-wipe: lista vazia e lista com 10 de 36 recusadas; nada marcado';
end $$;

do $$ declare r jsonb; c record; begin
  r := contratos_registrar_lista((select jsonb_agg(x) from jsonb_array_elements(teste.a('lista')) x where x->>'Numero' <> '000000060'));
  select * into c from contratos where numero_alvo = '000000060';
  if (r->>'fora_da_lista')::int <> 1 or c.fora_da_lista_desde is null or c.ausente_desde is not null or c.detalhe_status <> 'pendente' then raise exception 'FALHOU T11 % %', r, row_to_json(c); end if;
  r := contratos_gravar_detalhe(c.id, teste.a('branco'));
  select * into c from contratos where numero_alvo = '000000060';
  if r->>'resultado' <> 'ausente' or c.ausente_desde is null or c.situacao_hub <> 'excluido_no_alvo' then raise exception 'FALHOU T11b % %', r, row_to_json(c); end if;
  raise notice 'OK T11 — 060 some da lista + Load em branco ⇒ excluido_no_alvo';
end $$;

do $$ declare r jsonb; c record; begin
  r := contratos_registrar_lista(teste.a('lista'));
  select * into c from contratos where numero_alvo = '000000060';
  if (r->>'voltaram')::int <> 1 or c.ausente_desde is not null or c.fora_da_lista_desde is not null or c.detalhe_status <> 'pendente' or c.situacao_hub <> 'no_alvo' then raise exception 'FALHOU T12 % %', r, row_to_json(c); end if;
  r := contratos_gravar_detalhe(c.id, teste.a('load60'));
  if r->>'resultado' <> 'nova_versao' then raise exception 'FALHOU T12b %', r; end if;
  raise notice 'OK T12 — 060 volta na lista: marcação desfeita, Load grava versão 1';
end $$;

do $$ declare r jsonb; begin
  r := contratos_registrar_lista((select jsonb_agg(x) from (select x from jsonb_array_elements(teste.a('lista')) x limit 10) s), true);
  if (r->>'fora_da_lista')::int <> 26 or exists (select 1 from contratos where ausente_desde is not null) then raise exception 'FALHOU T13 %', r; end if;
  r := contratos_registrar_lista(teste.a('lista'));
  if exists (select 1 from contratos where fora_da_lista_desde is not null) then raise exception 'FALHOU T13b %', r; end if;
  raise notice 'OK T13 — aceitar_ausencias=true (manual) marca 26 fora da lista sem excluir; lista completa desfaz';
end $$;

do $$ declare r jsonb; i int; begin
  for i in 1..5 loop r := contratos_registrar_falha(teste.id('000000055'), 'teste'); end loop;
  if r->>'detalhe_status' <> 'estacionado' or (r->>'tentativas')::int <> 5 then raise exception 'FALHOU T14 %', r; end if;
  raise notice 'OK T14 — 5ª falha ⇒ estacionado';
end $$;

reset role;
