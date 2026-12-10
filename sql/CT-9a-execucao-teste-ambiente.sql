-- CT-9a — ambiente LOCAL de teste (Postgres 16), por cima do ambiente do CT-2 e do CT-5:
--   CT-2-contratos-teste-ambiente.sql → CT-2-contratos.sql → CT-5-contratos-tela-teste-ambiente.sql
--   → CT-5-contratos-tela.sql → ESTE arquivo → CT-9a-execucao.sql → dados (gerados) → CT-9a-execucao-teste-local.sql
-- Só as colunas que o CT-9a lê, com os nomes e tipos de produção (conferidos em 10/12/2026).
\set ON_ERROR_STOP 1

create table public.rastreio_nf (
  codigo_empresa_filial text not null,
  chave_movestq         bigint not null,
  numero                text,
  codigo_tipo_lanc      text,
  codigo_entidade       text,
  data_movimento        date,
  status                text,
  primary key (codigo_empresa_filial, chave_movestq)
);

create table public.fin_parcelas_pagar (
  codigo_empresa_filial         text not null,
  chave_docfin                  bigint not null,
  sequencia                     integer not null,
  parcial                       integer not null,
  numero                        text,
  especie                       text,
  projecao                      text,
  realizado                     text,
  codigo_entidade               text,
  data_vencimento               date,
  data_pagamento                date,
  valor_original                numeric,
  valor_pago                    numeric,
  codigo_situacao               text,
  nome_situacao                 text,
  numero_mov_ctrl_banc          text,
  chave_movestq                 bigint,
  codigo_empresa_filial_movestq text,
  sincronizado_em               timestamptz,
  ausente_no_alvo_em            timestamptz,
  primary key (codigo_empresa_filial, chave_docfin, sequencia, parcial)
);
