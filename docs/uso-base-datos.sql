-- Uso de la base de datos (tab Test > Uso de la base de datos).
-- Correr una vez en el SQL editor de Supabase. Solo lectura.
create or replace function public.uso_base_datos()
returns json
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_tablas json;
  v_storage json := '[]'::json;
begin
  select coalesce(json_agg(t order by t.bytes desc), '[]'::json) into v_tablas
  from (
    select c.relname as tabla,
           pg_total_relation_size(c.oid)::bigint as bytes,
           greatest(c.reltuples, 0)::bigint as filas
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
  ) t;

  begin
    execute $q$
      select coalesce(json_agg(b order by b.bytes desc), '[]'::json)
      from (
        select bucket_id as bucket,
               coalesce(sum((metadata->>'size')::bigint), 0)::bigint as bytes,
               count(*)::bigint as archivos
        from storage.objects
        group by bucket_id
      ) b
    $q$ into v_storage;
  exception when others then
    v_storage := '[]'::json;
  end;

  return json_build_object(
    'dbBytes', pg_database_size(current_database()),
    'tablas', v_tablas,
    'storage', v_storage
  );
end;
$$;

revoke execute on function public.uso_base_datos() from public, anon, authenticated;
grant execute on function public.uso_base_datos() to service_role;
