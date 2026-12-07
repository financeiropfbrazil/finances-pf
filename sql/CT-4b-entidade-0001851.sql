-- =====================================================================
-- CT-4b — Entidade 0001851 (ANTROPIC PBC) no cache de entidades (PLANO-CONTRATOS.md P8)
-- Aplicado em 04/12/2026 14h14 BRT por ordem do Pedro ("atualize o cache de entidades").
--
-- Por que ela faltava: o sync de entidades (src/services/alvoEntidadeService.ts,
-- syncEntidadesAmplo) descarta quem não tem CPF/CNPJ — filter(e => e.Codigo && e.CPFCNPJ).
-- Fornecedor estrangeiro não tem CNPJ. A tabela aceita cnpj nulo (121 linhas assim, que
-- entraram antes do filtro). Causa registrada como P9 (tarefa própria de Suprimentos).
--
-- Registro montado do Entidade/Load?codigo=0001851 (Alvo, 04/12/2026)
-- com o MESMO mapeamento de mapEntidadeToRecord (sem uf/municipio, como a regra anti-perda),
-- e_fornecedor = true (categoria 002 no Alvo). ON CONFLICT DO NOTHING: não sobrescreve.
-- Resultado: 1 linha inserida; cache 2.292 → 2.293; 31/31 entidades dos contratos com nome.
--
-- Rollback (só se o sync ainda não tiver regravado a linha):
--   delete from public.compras_entidades_cache
--    where codigo_entidade = '0001851' and updated_at = '2026-12-04 17:14:26.931182+00';
-- =====================================================================
insert into public.compras_entidades_cache (
  codigo_entidade, codigo_alternativo, cnpj, nome, nome_fantasia, ie, inscricao_municipal, tipo_pessoa,
  cep, tipo_logradouro, endereco, numero_endereco, complemento_endereco, bairro, codigo_cidade_alvo,
  codigo_stat_ent, entidade_desde, data_cadastro_alvo, data_fundacao, data_situacao_cadastral_federal,
  optante_simples_federal, numero_banco_deposito, numero_agencia_deposito, numero_conta_deposito,
  tipo_chave_pix, chave_pix, tipo_chave_pix_deposito, chave_pix_deposito, codigo_iban, grupo_alvo,
  entidade_motorista, entidade_transportador, microempreendedor_individual, possui_penhora_judicial, e_fornecedor)
select codigo_entidade, codigo_alternativo, cnpj, nome, nome_fantasia, ie, inscricao_municipal, tipo_pessoa,
       cep, tipo_logradouro, endereco, numero_endereco, complemento_endereco, bairro, codigo_cidade_alvo,
       codigo_stat_ent, entidade_desde, data_cadastro_alvo, data_fundacao, data_situacao_cadastral_federal,
       optante_simples_federal, numero_banco_deposito, numero_agencia_deposito, numero_conta_deposito,
       tipo_chave_pix, chave_pix, tipo_chave_pix_deposito, chave_pix_deposito, codigo_iban, grupo_alvo,
       entidade_motorista, entidade_transportador, microempreendedor_individual, possui_penhora_judicial, e_fornecedor
  from jsonb_populate_record(null::public.compras_entidades_cache,
    '{"codigo_entidade": "0001851", "codigo_alternativo": null, "cnpj": null, "nome": "ANTROPIC PBC", "nome_fantasia": null, "ie": null, "inscricao_municipal": null, "tipo_pessoa": "Jurídica", "cep": null, "tipo_logradouro": "R", "endereco": "Market Street", "numero_endereco": "548", "complemento_endereco": null, "bairro": "SAN FRANCISO  CALFORNIA", "codigo_cidade_alvo": "00014125", "codigo_stat_ent": "01", "entidade_desde": "2026-07-03T11:58:36.057-03:00", "data_cadastro_alvo": "2026-07-03T11:58:36.057-03:00", "data_fundacao": null, "data_situacao_cadastral_federal": null, "optante_simples_federal": "Não", "numero_banco_deposito": null, "numero_agencia_deposito": null, "numero_conta_deposito": null, "tipo_chave_pix": "00", "chave_pix": null, "tipo_chave_pix_deposito": "00", "chave_pix_deposito": null, "codigo_iban": null, "grupo_alvo": null, "entidade_motorista": "Não", "entidade_transportador": "Não", "microempreendedor_individual": "Não", "possui_penhora_judicial": "Não", "e_fornecedor": true}'::jsonb)
on conflict (codigo_entidade) do nothing;
