-- C04: bounded installed metadata binding for four named functions.
-- SELECT only. No application function is invoked; no member rows are read.
with expected(name, expected) as (
  values
    ('c03_data_edits.config', '{"name":"c03_data_edits.config","argtypes":"text, text","argnames":["operation","key"],"result":"jsonb","language":"sql","volatility":"i","strict":false,"definer":false,"config":["search_path=pg_catalog"],"owner":"postgres","grants":[],"body_sha256":"81ff524087cb3fa0bb776b10178ebf74e3cc26bcb06238723142c8c8db6cfab8"}'::jsonb),
    ('c03_data_edits.require_profile', '{"name":"c03_data_edits.require_profile","argtypes":"uuid","argnames":["target"],"result":"void","language":"plpgsql","volatility":"v","strict":false,"definer":false,"config":["search_path=pg_catalog, public"],"owner":"postgres","grants":[],"body_sha256":"e68b5076a5661183ff4eec9fc90aa3fe4013ff831de02c43754b721d06666774"}'::jsonb),
    ('c03_data_edits.require_content', '{"name":"c03_data_edits.require_content","argtypes":"text, uuid","argnames":["kind","target"],"result":"void","language":"plpgsql","volatility":"v","strict":false,"definer":false,"config":["search_path=pg_catalog, public"],"owner":"postgres","grants":[],"body_sha256":"192c145c6bd83cf93f4708fab8bb5dd61602917ee21bf5c5b3cf9fb93bf6c461"}'::jsonb),
    ('public.admin_execute_data_edit', '{"name":"public.admin_execute_data_edit","argtypes":"uuid, text, uuid, jsonb","argnames":["actor_id_value","operation_value","request_id_value","command_value"],"result":"jsonb","language":"plpgsql","volatility":"v","strict":false,"definer":true,"config":["search_path=pg_catalog, public"],"owner":"postgres","grants":[{"role":"service_role","grantable":false,"privilege":"EXECUTE"}],"body_sha256":"1fc56d2b04ea5d576f69c6f0c821453a9cf1c52a45800a5f6504ca7646f6a284"}'::jsonb)
), observed as (
  select e.name, e.expected,
    jsonb_build_object(
      'name', n.nspname || '.' || p.proname,
      'argtypes', oidvectortypes(p.proargtypes),
      'argnames', p.proargnames,
      'result', pg_get_function_result(p.oid),
      'language', l.lanname,
      'volatility', p.provolatile::text,
      'strict', p.proisstrict,
      'definer', p.prosecdef,
      'config', p.proconfig,
      'owner', pg_get_userbyid(p.proowner),
      'grants', coalesce((
        select jsonb_agg(jsonb_build_object(
          'role', case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,
          'grantable', a.is_grantable, 'privilege', a.privilege_type
        ) order by a.grantee, a.privilege_type)
        from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        where a.grantee <> p.proowner
      ), '[]'::jsonb),
      'body_sha256', encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex')
    ) as actual
  from expected e
  left join pg_namespace n on n.nspname = split_part(e.name, '.', 1)
  left join pg_proc p on p.pronamespace = n.oid and p.proname = split_part(e.name, '.', 2)
  left join pg_language l on l.oid = p.prolang
), role_access as (
  select role,
    jsonb_build_object(
      'role', role,
      'schema_usage', has_schema_privilege(role, 'c03_data_edits', 'USAGE'),
      'direct_table_access', has_table_privilege(role, 'c03_data_edits.receipts', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
      'rpc_execute', has_function_privilege(role, 'public.admin_execute_data_edit(uuid,text,uuid,jsonb)', 'EXECUTE')
    ) as actual,
    jsonb_build_object('role', role, 'schema_usage', false, 'direct_table_access', false, 'rpc_execute', role = 'service_role') as expected
  from (values ('anon'), ('authenticated'), ('service_role')) r(role)
), receipt_table as (
  select jsonb_build_object('owner', pg_get_userbyid(c.relowner), 'rls_enabled', c.relrowsecurity, 'rls_forced', c.relforcerowsecurity) as actual
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'c03_data_edits' and c.relname = 'receipts' and c.relkind = 'r'
)
select name as check_name, actual = expected as matches_candidate, actual as observed
from observed
union all
select 'role_access.' || role, actual = expected, actual from role_access
union all
select 'receipt_table.rls', actual = '{"owner":"postgres","rls_enabled":true,"rls_forced":false}'::jsonb, actual from receipt_table
order by check_name;
