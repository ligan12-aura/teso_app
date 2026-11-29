-- Historial de cambios (ajustes del reporte 2026-11-28):
-- * el historial de un registro también encuentra acciones grandes (lista "ids" con todo lo tocado);
-- * las páginas se cortan por (fecha, id): no se salta registros con la misma fecha;
-- * los registros de más de 3 años se borran (teso_limpiar_cambios, la llama el servidor al leer el historial).

drop function if exists public.teso_cambios(integer, text, text);

create or replace function public.teso_cambios(limite integer default 100, registro text default null, antes_de text default null, antes_id text default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(x.datos order by x.datos->>'t' desc, x.datos->>'id' desc), '[]'::jsonb)
  from (
    select f.datos from public.filas f
    where f.tabla = '_cambios'
      and (registro is null
           or f.datos->'ids' ? registro
           or f.datos->'detalle' @> jsonb_build_array(jsonb_build_object('id', registro)))
      and (antes_de is null
           or f.datos->>'t' < antes_de
           or (f.datos->>'t' = antes_de and f.datos->>'id' < coalesce(antes_id, '')))
    order by f.datos->>'t' desc, f.datos->>'id' desc
    limit least(greatest(coalesce(limite, 100), 1), 500)
  ) x;
$$;

create or replace function public.teso_limpiar_cambios(anios integer default 3)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare n integer;
begin
  delete from public.filas
  where tabla = '_cambios'
    and datos->>'t' < to_char((now() - make_interval(years => greatest(coalesce(anios, 3), 1))) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS');
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.teso_cambios(integer, text, text, text) from public, anon, authenticated;
grant execute on function public.teso_cambios(integer, text, text, text) to service_role;
revoke all on function public.teso_limpiar_cambios(integer) from public, anon, authenticated;
grant execute on function public.teso_limpiar_cambios(integer) to service_role;
