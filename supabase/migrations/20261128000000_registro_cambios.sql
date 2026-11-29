-- Registro de cambios: cada modificación guarda una fila en la tabla interna "_cambios" (quién, cuándo, qué acción
-- y qué cambió). Esas filas se guardan con teso_guardar junto con el cambio, pero NO se cargan en cada consulta
-- (teso_leer las omite): se leen aparte con teso_cambios, las más recientes primero.

create or replace function public.teso_leer()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'version', (select version from public.estado where id = 1),
    'version_limites', (select version_limites from public.estado where id = 1),
    'filas', coalesce((select jsonb_agg(jsonb_build_object('tabla', f.tabla, 'datos', f.datos) order by f.n) from public.filas f where f.tabla <> '_cambios'), '[]'::jsonb)
  );
$$;

create index if not exists filas_cambios_t on public.filas ((datos->>'t')) where tabla = '_cambios';

-- limite: cuántos (máx. 500); registro: id de un registro para ver solo sus cambios; antes_de: para paginar (t)
create or replace function public.teso_cambios(limite integer default 100, registro text default null, antes_de text default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(x.datos order by x.datos->>'t' desc), '[]'::jsonb)
  from (
    select f.datos from public.filas f
    where f.tabla = '_cambios'
      and (registro is null or f.datos->'detalle' @> jsonb_build_array(jsonb_build_object('id', registro)))
      and (antes_de is null or f.datos->>'t' < antes_de)
    order by f.datos->>'t' desc
    limit least(greatest(coalesce(limite, 100), 1), 500)
  ) x;
$$;

revoke all on function public.teso_leer() from public, anon, authenticated;
grant execute on function public.teso_leer() to service_role;
revoke all on function public.teso_cambios(integer, text, text) from public, anon, authenticated;
grant execute on function public.teso_cambios(integer, text, text) to service_role;
