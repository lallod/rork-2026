-- Portable definitions for the two new, disabled schemas; no data or secrets.
select jsonb_build_object(
 'schemas',(select jsonb_agg(jsonb_build_object('name',nspname,'owner',pg_get_userbyid(nspowner),'acl',nspacl::text) order by nspname)
   from pg_namespace where nspname in ('language_release_private','language_delivery_private')),
 'roles',(select jsonb_agg(jsonb_build_object('name',rolname,'login',rolcanlogin,'inherit',rolinherit,'super',rolsuper,
   'createDb',rolcreatedb,'createRole',rolcreaterole,'replication',rolreplication,'bypassRls',rolbypassrls,'config',rolconfig,
   'limit',rolconnlimit,'until',rolvaliduntil) order by rolname)
   from pg_roles where rolname in ('language_release_executor','language_delivery_reader')),
 'memberships',(select coalesce(jsonb_agg(jsonb_build_object('role',r.rolname,'member',u.rolname,
   'grantor',g.rolname,'grantorOid',m.grantor::bigint,'grantorSuperuser',g.rolsuper,
   'admin',m.admin_option,'inherit',m.inherit_option,'set',m.set_option)
   order by r.rolname,u.rolname,g.rolname),'[]'::jsonb)
   from pg_auth_members m join pg_roles r on r.oid=m.roleid
   join pg_roles u on u.oid=m.member join pg_roles g on g.oid=m.grantor where m.roleid in
   (select oid from pg_roles where rolname in ('language_release_executor','language_delivery_reader'))
   or m.member in (select oid from pg_roles where rolname in ('language_release_executor','language_delivery_reader'))),
 'functions',(select jsonb_agg(jsonb_build_object('name',n.nspname||'.'||p.proname,
   'definition',replace(pg_get_functiondef(p.oid),E'\r',''),'owner',pg_get_userbyid(p.proowner),'acl',p.proacl::text)
   order by n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname in ('language_release_private','language_delivery_private')),
 'relations',(select jsonb_agg(jsonb_build_object('name',n.nspname||'.'||c.relname,'kind',c.relkind,
   'owner',pg_get_userbyid(c.relowner),'acl',c.relacl::text,'rls',c.relrowsecurity,'forceRls',c.relforcerowsecurity,
   'options',c.reloptions,'persistence',c.relpersistence,
   'columns',(select jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),
     'notNull',a.attnotnull,'dropped',a.attisdropped,'identity',a.attidentity,'generated',a.attgenerated,
     'acl',a.attacl::text,'default',pg_get_expr(d.adbin,d.adrelid)) order by a.attnum)
     from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where a.attrelid=c.oid and a.attnum>0),
   'constraints',(select jsonb_agg(jsonb_build_object('name',x.conname,'definition',pg_get_constraintdef(x.oid),
     'validated',x.convalidated,'enforced',coalesce((to_jsonb(x)->>'conenforced')::boolean,true)) order by x.conname)
     from pg_constraint x where x.conrelid=c.oid and not (x.contype='n' and x.convalidated
       and coalesce((to_jsonb(x)->>'conenforced')::boolean,true) and x.conislocal and x.coninhcount=0 and not x.connoinherit
       and x.conparentid=0 and not x.condeferrable and not x.condeferred and cardinality(x.conkey)=1
       and exists(select 1 from pg_attribute a where a.attrelid=c.oid and a.attnum=x.conkey[1] and a.attnotnull and not a.attisdropped))),
   'index',case when c.relkind='i' then pg_get_indexdef(c.oid) else null end,
   'indexState',(select jsonb_build_object('valid',indisvalid,'ready',indisready,'live',indislive) from pg_index where indexrelid=c.oid),
   'triggers',(select jsonb_agg(jsonb_build_object('name',tgname,'enabled',tgenabled,'definition',pg_get_triggerdef(t.oid)) order by tgname)
     from pg_trigger t where tgrelid=c.oid and not tgisinternal),
   'policies',(select jsonb_agg(jsonb_build_object('name',polname,'command',polcmd,'permissive',polpermissive,
     'using',pg_get_expr(polqual,polrelid),'check',pg_get_expr(polwithcheck,polrelid),
     'roles',(select array_agg(r.rolname::text order by r.rolname) from pg_roles r where r.oid=any(p.polroles))) order by polname)
     from pg_policy p where polrelid=c.oid)) order by n.nspname,c.relname)
   from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('language_release_private','language_delivery_private'))
) as value;
