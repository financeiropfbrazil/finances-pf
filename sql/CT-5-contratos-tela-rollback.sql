-- =====================================================================
-- Rollback do CT-5 (PLANO-CONTRATOS.md): remove as consultas da tela, o papel
-- gestor_contratos e a permissão contratos.access.
-- Guarda: se algum usuário tiver (ou já teve) o papel, PARA — hub_user_roles.role_id é
-- ON DELETE RESTRICT e o histórico de atribuição é auditoria. Revogar/decidir com o Pedro antes.
-- Aplicar numa transação só.
-- =====================================================================
do $$
begin
  if exists (select 1 from public.hub_user_roles ur join public.hub_roles r on r.id = ur.role_id
              where r.codigo = 'gestor_contratos') then
    raise exception 'Rollback CT-5: há atribuições do papel gestor_contratos em hub_user_roles — decidir com o Pedro antes';
  end if;
end
$$;

drop function if exists public.contrato_detalhe(uuid);
drop function if exists public.contratos_listar(date, date, text, text[], text, boolean, integer, integer);
drop function if exists public._contratos_filtrados(date, date, text, text[], text, boolean);

delete from public.hub_role_permissions
 where role_id in (select id from public.hub_roles where codigo = 'gestor_contratos');
delete from public.hub_roles where codigo = 'gestor_contratos';
delete from public.hub_permissions where codigo = 'contratos.access';
