-- CT-9a — rollback (desfaz só o que o CT-9a criou; nada fora dele é tocado).
-- Antes: desligar o passo de NFs da Edge (CT-9b), se já estiver no ar, e tirar a aba da tela (CT-9c).
-- As tabelas guardam só cópias lidas do Alvo: apagar não perde nada que não possa ser relido.
begin;
drop function if exists public.contrato_execucao(uuid);
drop function if exists public.contratos_nf_registrar_falha(bigint, text);
drop function if exists public.contratos_nf_gravar(bigint, jsonb);
drop function if exists public.contratos_nf_fila(integer, text[], integer);
drop table if exists public.contratos_nf_item;
drop table if exists public.contratos_nf;
commit;
