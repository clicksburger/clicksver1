-- ============================================================
--  0027 — Stock de insumos y consumo por pedido.
--
--  Una sola autoridad: el trigger trg_pedidos_stock sobre public.pedidos.
--  Cubre todos los caminos (checkout web y de mostrador, cambios de estado
--  y ediciones desde la caja, borrados) dentro de la
--  MISMA transacción que escribe el pedido. Si no alcanza el stock, la
--  escritura del pedido falla entera (no queda pedido sin reservar ni al revés).
--  El bloqueo aplica al reservar; lo ya preparado o vendido afuera se registra
--  aunque deje saldo negativo (diferencia visible, a corregir con un conteo).
--
--  Ciclo por pedido (stock_pedidos):
--    nuevo / confirmado  → reserva    (baja el disponible, no la existencia)
--    en_cocina / listo / entregado → consumo (la reserva pasa a consumo; no
--                          vuelve a bajar el disponible). Reabrir no descuenta.
--    rechazado           → libera lo reservado (una sola vez).
--  Todo se calcula como DIFERENCIA contra lo ya aplicado: reintentos, doble
--  clic o eventos repetidos no generan movimientos nuevos.
--  Lo ya consumido nunca vuelve solo: si se quita algo de un pedido ya
--  preparado queda como "sobrante" para que el personal decida
--  (consumido, merma o devolución de insumo recuperable).
--
--  Puesta en marcha: no descuenta nada hasta stock_activar(). Los pedidos
--  creados antes de la activación no se tocan (no hay descuento retroactivo).
--
--  Seguridad: los visitantes no leen ni escriben stock. El personal lee; las
--  escrituras van solo por funciones con control de rol. Los movimientos no se
--  editan ni borran: se corrigen con movimientos compensatorios.
--  Además se cierra la inserción directa de pedidos por anon (0002/0004):
--  los pedidos públicos entran solo por /api/checkout, que valida en servidor.
--
--  Lo vendido por fuera del sistema (sin pedido) se carga con
--  stock_venta_externa: descuenta según las recetas, sin crear un pedido.
--
--  Requiere 0025 (rechazo sin borrar). IDEMPOTENTE.
-- ============================================================

-- ── Pedidos: canal ───────────────────────────────────────────
-- Limpieza de una versión previa de esta migración (tenía carga de Pedix):
-- si nunca se aplicó, estas líneas no hacen nada.
drop function if exists public.importar_pedido_externo(uuid, text, text, timestamptz, text, text, text, jsonb);
drop function if exists public.stock_mapear_externo(uuid, uuid, uuid, text);
drop function if exists public.stock_guardar_receta(uuid, uuid, uuid, text, text, jsonb, integer, text, text);
drop function if exists private.stock_composicion(uuid, uuid, text, jsonb, numeric);
drop table if exists public.stock_mapeo_externo;
drop index if exists public.uq_pedidos_ref_externa;
alter table public.pedidos drop column if exists ref_externa;
alter table public.pedidos drop column if exists externo_evento_en;
alter table public.pedidos drop constraint if exists pedidos_origen_check;

-- Por dónde entró el pedido: la web, el local (mostrador) o WhatsApp.
alter table public.pedidos add column if not exists origen text not null default 'web';
update public.pedidos set origen = 'mostrador' where origen not in ('web', 'mostrador', 'whatsapp');
alter table public.pedidos add constraint pedidos_origen_check
  check (origen in ('web', 'mostrador', 'whatsapp'));
-- Los cargados en el mostrador antes de esta migración.
update public.pedidos set origen = 'mostrador'
where origen = 'web' and jsonb_path_exists(items, '$[*].checkout ? (@.origen == "mostrador")');

-- Cerrar la inserción directa de visitantes (no la usa la app).
drop policy if exists "pedidos_public_insert" on public.pedidos;
revoke execute on function public.crear_pedido(uuid, text, text, jsonb) from anon, authenticated;

-- ── Tablas ───────────────────────────────────────────────────
create table if not exists public.stock_config (
  tenant_id          uuid primary key references public.tenants(id) on delete cascade,
  activo_desde       timestamptz,                -- null: el stock todavía no descuenta
  bloquear_sin_stock boolean not null default true,
  actualizado_en     timestamptz not null default now()
);

create table if not exists public.stock_insumos (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  clave        text not null,
  nombre       text not null,
  unidad       text not null check (unidad in ('unidad', 'medallon', 'feta', 'porcion', 'g', 'ml')),
  minimo       numeric(14,3) check (minimo is null or minimo >= 0),
  existencia   numeric(14,3) not null default 0,          -- lo que hay físicamente
  comprometido numeric(14,3) not null default 0 check (comprometido >= 0), -- reservado por pedidos
  version      bigint not null default 0,                 -- sube con cada cambio de existencia
  contado_en   timestamptz,
  activo       boolean not null default true,
  orden        integer not null default 0,
  creado_en    timestamptz not null default now(),
  unique (tenant_id, clave)
);

-- Unidades extra por insumo (paquete, caja…). kg→g y l→ml se convierten solos.
create table if not exists public.stock_equivalencias (
  id        uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  insumo_id uuid not null references public.stock_insumos(id) on delete cascade,
  unidad    text not null,
  factor    numeric(14,4) not null check (factor > 0),     -- unidades base que trae
  unique (insumo_id, unidad)
);

create table if not exists public.stock_recetas (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  menu_item_id    uuid not null references public.menu_items(id) on delete cascade,
  variante_id     uuid references public.menu_variants(id) on delete cascade,
  tipo            text not null default 'fija',
  estado          text not null default 'borrador' check (estado in ('borrador', 'activa')),
  combo_cantidad  integer check (combo_cantidad between 1 and 10),
  combo_variante  text,
  -- tipo 'igual': consume lo mismo que otra burger en ese tamaño (ej. una promo
  -- de precio que vende la Cheeseburger Simple más barata).
  igual_item_id   uuid references public.menu_items(id) on delete set null,
  igual_variante  text,
  version         integer not null default 1,
  nota            text,
  actualizado_en  timestamptz not null default now(),
  actualizado_por uuid
);
alter table public.stock_recetas add column if not exists igual_item_id uuid
  references public.menu_items(id) on delete set null;
alter table public.stock_recetas add column if not exists igual_variante text;
alter table public.stock_recetas drop constraint if exists stock_recetas_tipo_check;
alter table public.stock_recetas add constraint stock_recetas_tipo_check
  check (tipo in ('fija', 'sin_insumos', 'combo', 'igual'));
create unique index if not exists uq_stock_recetas_producto
  on public.stock_recetas(menu_item_id, coalesce(variante_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table if not exists public.stock_receta_insumos (
  receta_id uuid not null references public.stock_recetas(id) on delete cascade,
  insumo_id uuid not null references public.stock_insumos(id) on delete cascade,
  cantidad  numeric(14,3) check (cantidad is null or cantidad >= 0), -- null: falta el dato
  primary key (receta_id, insumo_id)
);

create table if not exists public.stock_movimientos (
  id                 bigint generated always as identity primary key,
  tenant_id          uuid not null references public.tenants(id) on delete cascade,
  insumo_id          uuid not null references public.stock_insumos(id),
  tipo               text not null check (tipo in
                       ('ingreso', 'conteo', 'merma', 'reserva', 'liberacion', 'consumo', 'devolucion')),
  delta_existencia   numeric(14,3) not null default 0,
  delta_comprometido numeric(14,3) not null default 0,
  existencia_final   numeric(14,3) not null,
  comprometido_final numeric(14,3) not null,
  version            bigint not null,
  cantidad_cargada   numeric(14,3),
  unidad_cargada     text,
  pedido_id          uuid,          -- sin FK: la auditoría sobrevive a la retención de pedidos
  pedido_num         integer,
  operacion_id       uuid,
  motivo             text,
  nota               text,
  fecha              date,
  usuario_id         uuid,
  usuario_email      text,
  creado_en          timestamptz not null default now()
);
create index if not exists idx_stock_mov_tenant on public.stock_movimientos(tenant_id, creado_en desc);
create index if not exists idx_stock_mov_insumo on public.stock_movimientos(insumo_id, version);
create index if not exists idx_stock_mov_pedido on public.stock_movimientos(pedido_id);

-- Estado de stock de cada pedido controlado.
create table if not exists public.stock_pedidos (
  pedido_id      uuid primary key,  -- sin FK, igual que los movimientos
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  pedido_num     integer,
  estado         text not null default 'reserva',  -- reserva | consumo | liberado | borrado | pausado
  necesario      jsonb not null default '{}',  -- {insumo_id: cantidad} según recetas resueltas
  reservado      jsonb not null default '{}',  -- lo que hoy está comprometido
  consumido      jsonb not null default '{}',  -- lo que ya bajó la existencia
  sobrante       jsonb not null default '{}',  -- consumido de más tras editar un pedido ya preparado
  composicion    jsonb not null default '{}',  -- receta y versión aplicadas por línea (no se recalcula)
  pendientes     jsonb not null default '[]',  -- líneas sin resolver: sin receta, combo sin elegir…
  revisar        jsonb not null default '[]',  -- líneas con observaciones sin revisar
  resoluciones   jsonb not null default '{}',  -- lo que cargó el personal por línea
  actualizado_en timestamptz not null default now()
);
create index if not exists idx_stock_pedidos_tenant on public.stock_pedidos(tenant_id, actualizado_en desc);

-- Operaciones manuales ya aplicadas (evita duplicar por doble clic o reintento).
create table if not exists public.stock_operaciones (
  id         uuid primary key,
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  tipo       text not null,
  resultado  jsonb,
  usuario_id uuid,
  creado_en  timestamptz not null default now()
);

-- ── Lectura: solo el personal del local ─────────────────────
do $$
declare t text;
begin
  foreach t in array array['stock_config','stock_insumos','stock_equivalencias','stock_recetas',
    'stock_movimientos','stock_pedidos','stock_operaciones'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%s_member_read" on public.%I', t, t);
    if t <> 'stock_operaciones' then
      execute format('create policy "%s_member_read" on public.%I for select
        using (private.is_member(tenant_id) or private.is_platform_admin())', t, t);
    end if;
  end loop;
end $$;
alter table public.stock_receta_insumos enable row level security;
drop policy if exists "stock_receta_insumos_member_read" on public.stock_receta_insumos;
create policy "stock_receta_insumos_member_read" on public.stock_receta_insumos for select
  using (exists (select 1 from public.stock_recetas r where r.id = receta_id
                 and (private.is_member(r.tenant_id) or private.is_platform_admin())));
-- Sin políticas de insert/update/delete: nadie escribe directo (ni el personal).
revoke insert, update, delete, truncate on public.stock_config, public.stock_insumos,
  public.stock_equivalencias, public.stock_recetas, public.stock_receta_insumos,
  public.stock_movimientos, public.stock_pedidos, public.stock_operaciones
  from anon, authenticated;
revoke select on public.stock_config, public.stock_insumos, public.stock_equivalencias,
  public.stock_recetas, public.stock_receta_insumos, public.stock_movimientos,
  public.stock_pedidos, public.stock_operaciones from anon;

-- Realtime para la caja y la pantalla de stock.
do $$ begin
  alter publication supabase_realtime add table public.stock_insumos;
exception when duplicate_object or undefined_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.stock_pedidos;
exception when duplicate_object or undefined_object then null; end $$;

-- ── Ayudantes internos ───────────────────────────────────────
create or replace function private.stock_exigir(p_tenant uuid, p_roles public.rol_staff[])
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not (private.has_role(p_tenant, p_roles) or private.is_platform_admin()) then
    raise exception 'STOCK_PERMISO: No tenés permiso para esta acción de stock.' using errcode = '42501';
  end if;
end $$;

-- Suma de mapas {clave: número}. Descarta ceros.
create or replace function private.jsuma(a jsonb, b jsonb, f numeric default 1)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(k, v) filter (where v <> 0), '{}'::jsonb) from (
    select k, round(sum(v), 3) as v from (
      select key as k, value::numeric as v from jsonb_each_text(coalesce(a, '{}'::jsonb))
      union all
      select key, value::numeric * f from jsonb_each_text(coalesce(b, '{}'::jsonb))
    ) x group by k
  ) y $$;

-- Deja solo valores positivos (un ajuste nunca deja un consumo negativo).
create or replace function private.jpositivo(a jsonb)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(key, value::numeric) filter (where value::numeric > 0), '{}'::jsonb)
  from jsonb_each_text(coalesce(a, '{}'::jsonb)) $$;

create or replace function private.jnum(a jsonb, k text)
returns numeric language sql immutable as $$ select coalesce((a ->> k)::numeric, 0) $$;

-- Convierte a la unidad del insumo: kg→g, l→ml o una equivalencia configurada.
create or replace function private.stock_a_base(p_insumo public.stock_insumos, p_cantidad numeric, p_unidad text)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare
  u text := lower(trim(coalesce(nullif(p_unidad, ''), p_insumo.unidad)));
  f numeric;
begin
  if p_cantidad is null then
    raise exception 'STOCK_DATO: Falta la cantidad de %.', p_insumo.nombre using errcode = '22023';
  end if;
  if u = p_insumo.unidad then return p_cantidad; end if;
  if p_insumo.unidad = 'g' and u = 'kg' then return p_cantidad * 1000; end if;
  if p_insumo.unidad = 'ml' and u in ('l', 'litro', 'litros') then return p_cantidad * 1000; end if;
  select factor into f from public.stock_equivalencias
  where insumo_id = p_insumo.id and lower(unidad) = u;
  if f is null then
    raise exception 'STOCK_UNIDAD: % se lleva en %; no hay equivalencia configurada para "%".',
      p_insumo.nombre, p_insumo.unidad, u using errcode = '22023';
  end if;
  return p_cantidad * f;
end $$;

-- Aplica un movimiento: actualiza el saldo y deja el registro. Llamar con la fila bloqueada.
create or replace function private.stock_mover(
  p_insumo uuid, p_tipo text, p_de numeric, p_dc numeric, p_ctx jsonb default '{}'
) returns void language plpgsql security definer set search_path = public as $$
declare
  r public.stock_insumos;
  v_uid uuid := auth.uid();
begin
  p_de := round(coalesce(p_de, 0), 3);
  p_dc := round(coalesce(p_dc, 0), 3);
  if p_de = 0 and p_dc = 0 and p_tipo not in ('conteo', 'merma') then return; end if;
  update public.stock_insumos set
    existencia = existencia + p_de,
    comprometido = comprometido + p_dc,
    version = version + case when p_de <> 0 or p_tipo = 'conteo' then 1 else 0 end,
    contado_en = case when p_tipo = 'conteo' then now() else contado_en end
  where id = p_insumo returning * into r;
  insert into public.stock_movimientos(tenant_id, insumo_id, tipo, delta_existencia, delta_comprometido,
    existencia_final, comprometido_final, version, cantidad_cargada, unidad_cargada, pedido_id, pedido_num,
    operacion_id, motivo, nota, fecha, usuario_id, usuario_email)
  values (r.tenant_id, r.id, p_tipo, p_de, p_dc, r.existencia, r.comprometido, r.version,
    (p_ctx ->> 'cantidad')::numeric, p_ctx ->> 'unidad', (p_ctx ->> 'pedido_id')::uuid,
    (p_ctx ->> 'pedido_num')::integer, (p_ctx ->> 'operacion_id')::uuid, p_ctx ->> 'motivo',
    p_ctx ->> 'nota', coalesce((p_ctx ->> 'fecha')::date, current_date), v_uid,
    (select email from auth.users where id = v_uid));
end $$;

-- Composición de UNA unidad de un producto según su receta activa.
-- Devuelve {tipo, receta, version, insumos{}} o {pendiente: motivo}.
create or replace function private.stock_composicion(
  p_tenant uuid, p_item uuid, p_variante text, p_componentes jsonb, p_cantidad numeric,
  p_nivel integer default 0
) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  rec public.stock_recetas;
  v_ins jsonb;
  v_total jsonb := '{}';
  v_req integer;
  v_sum numeric := 0;
  c jsonb;
  v_comp jsonb;
begin
  if p_item is null then return jsonb_build_object('pendiente', 'producto_desconocido'); end if;
  if p_nivel > 3 then return jsonb_build_object('pendiente', 'componente_sin_receta'); end if;
  select r.* into rec from public.stock_recetas r
  where r.tenant_id = p_tenant and r.menu_item_id = p_item and r.estado = 'activa'
    and ((nullif(trim(p_variante), '') is null and r.variante_id is null)
      or r.variante_id = (select v.id from public.menu_variants v
                          where v.menu_item_id = p_item and lower(v.label) = lower(trim(p_variante))
                          order by v.orden limit 1))
  limit 1;
  if not found then return jsonb_build_object('pendiente', 'sin_receta'); end if;

  if rec.tipo = 'sin_insumos' then
    return jsonb_build_object('tipo', 'sin_insumos', 'receta', rec.id, 'version', rec.version, 'insumos', '{}'::jsonb);
  end if;
  if rec.tipo = 'fija' then
    select coalesce(jsonb_object_agg(ri.insumo_id::text, ri.cantidad) filter (where ri.cantidad > 0), '{}')
      into v_ins
    from public.stock_receta_insumos ri join public.stock_insumos i on i.id = ri.insumo_id and i.activo
    where ri.receta_id = rec.id;
    return jsonb_build_object('tipo', 'fija', 'receta', rec.id, 'version', rec.version, 'insumos', v_ins);
  end if;
  if rec.tipo = 'igual' then
    -- Lo mismo que la burger de referencia en ese tamaño (su receta tiene que estar activa).
    v_comp := private.stock_composicion(p_tenant, rec.igual_item_id, rec.igual_variante, null, 1, p_nivel + 1);
    if v_comp ? 'pendiente' or v_comp ->> 'tipo' = 'combo' then
      return jsonb_build_object('pendiente', 'componente_sin_receta');
    end if;
    return jsonb_build_object('tipo', 'fija', 'receta', rec.id, 'version', rec.version,
      'igual_a', v_comp -> 'receta', 'insumos', v_comp -> 'insumos');
  end if;

  -- Combo (promo 2 burgers): consume las recetas de las burgers elegidas, que se
  -- cargan estructuradas desde la caja. Nunca se deducen de las observaciones.
  v_req := rec.combo_cantidad * p_cantidad;
  if p_componentes is null or jsonb_typeof(p_componentes) <> 'array' then
    return jsonb_build_object('pendiente', 'elegir_combo', 'requiere', v_req, 'variante', rec.combo_variante);
  end if;
  for c in select value from jsonb_array_elements(p_componentes) loop
    v_sum := v_sum + coalesce((c ->> 'cantidad')::numeric, 0);
    begin
      v_comp := private.stock_composicion(p_tenant, (c ->> 'itemId')::uuid, rec.combo_variante, null, 1, p_nivel + 1);
    exception when invalid_text_representation then
      v_comp := jsonb_build_object('pendiente', 'producto_desconocido');
    end;
    if v_comp ? 'pendiente' or v_comp ->> 'tipo' = 'combo' then
      return jsonb_build_object('pendiente', 'componente_sin_receta', 'requiere', v_req,
        'variante', rec.combo_variante);
    end if;
    v_total := private.jsuma(v_total, v_comp -> 'insumos', coalesce((c ->> 'cantidad')::numeric, 0));
  end loop;
  if v_sum <> v_req then
    return jsonb_build_object('pendiente', 'elegir_combo', 'requiere', v_req, 'variante', rec.combo_variante);
  end if;
  return jsonb_build_object('tipo', 'combo', 'receta', rec.id, 'version', rec.version,
    'componentes', p_componentes, 'cantidad', p_cantidad, 'insumos', v_total);
end $$;

-- Lo que necesita un pedido. Cada línea se identifica por producto|variante#n.
create or replace function private.stock_calcular(p_tenant uuid, p_items jsonb, p_snap jsonb, p_resol jsonb)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_line jsonb; v_var text; v_base text; v_key text; v_n integer;
  v_ord jsonb := '{}'; v_cant numeric; v_res jsonb; v_comp jsonb; v_tot jsonb; v_item uuid;
  v_necesario jsonb := '{}'; v_composicion jsonb := '{}';
  v_pend jsonb := '[]'; v_rev jsonb := '[]';
begin
  for v_line in select value from jsonb_array_elements(coalesce(p_items, '[]')) loop
    v_var := nullif(trim(v_line ->> 'variante'), '');
    v_base := coalesce(v_line ->> 'itemId', '?') || '|' || coalesce(lower(v_var), '');
    v_n := coalesce((v_ord ->> v_base)::integer, 0) + 1;
    v_ord := v_ord || jsonb_build_object(v_base, v_n);
    v_key := v_base || '#' || v_n;
    v_cant := greatest(coalesce((v_line ->> 'cantidad')::numeric, 1), 0);
    v_res := coalesce(p_resol -> v_key, '{}');
    v_tot := null;
    begin v_item := (v_line ->> 'itemId')::uuid;
    exception when invalid_text_representation then v_item := null; end;

    if v_res ? 'manual' then
      -- Cantidades cargadas a mano por el personal para toda la línea.
      v_comp := jsonb_build_object('tipo', 'manual', 'insumos', private.jpositivo(v_res -> 'manual'));
      v_tot := v_comp -> 'insumos';
    else
      v_comp := p_snap -> v_key;
      -- Receta ya aplicada a esta línea: se conserva aunque la receta cambie después.
      if v_comp is not null and v_comp ->> 'tipo' in ('fija', 'sin_insumos') then
        v_tot := private.jsuma('{}', v_comp -> 'insumos', v_cant);
      elsif v_comp is not null and v_comp ->> 'tipo' = 'combo'
            and v_comp -> 'componentes' = v_res -> 'componentes'
            and (v_comp ->> 'cantidad')::numeric = v_cant then
        v_tot := v_comp -> 'insumos';
      else
        v_comp := private.stock_composicion(p_tenant, v_item, v_var, v_res -> 'componentes', v_cant);
        if not v_comp ? 'pendiente' then
          v_tot := case when v_comp ->> 'tipo' = 'combo' then v_comp -> 'insumos'
                        else private.jsuma('{}', v_comp -> 'insumos', v_cant) end;
        end if;
      end if;
    end if;

    if v_tot is null then
      v_pend := v_pend || jsonb_build_array(jsonb_build_object('key', v_key, 'itemId', v_line ->> 'itemId',
        'nombre', v_line ->> 'nombre', 'variante', v_var, 'cantidad', v_cant,
        'motivo', v_comp ->> 'pendiente', 'requiere', v_comp -> 'requiere', 'comboVariante', v_comp -> 'variante'));
    else
      -- "Sin cheddar", "extra panceta": ajustes estructurados del personal.
      if v_res ? 'ajustes' then v_tot := private.jpositivo(private.jsuma(v_tot, v_res -> 'ajustes')); end if;
      v_necesario := private.jsuma(v_necesario, v_tot);
      v_composicion := v_composicion || jsonb_build_object(v_key, v_comp);
    end if;

    if nullif(trim(v_line ->> 'obs'), '') is not null and not coalesce((v_res ->> 'revisado')::boolean, false) then
      v_rev := v_rev || jsonb_build_array(jsonb_build_object('key', v_key, 'nombre', v_line ->> 'nombre',
        'variante', v_var, 'obs', v_line ->> 'obs'));
    end if;
  end loop;
  return jsonb_build_object('necesario', v_necesario, 'composicion', v_composicion,
    'pendientes', v_pend, 'revisar', v_rev);
end $$;

-- Lleva el stock de un pedido al estado que corresponde. Idempotente.
create or replace function private.stock_sincronizar(p public.pedidos)
returns void language plpgsql security definer set search_path = public as $$
declare
  cfg public.stock_config;
  sp public.stock_pedidos;
  calc jsonb; fase text; efectivo jsonb;
  ins public.stock_insumos;
  e numeric; r0 numeric; c0 numeric; tr numeric; tc numeric; dr numeric; dc numeric;
  v_res jsonb := '{}'; v_con jsonb := '{}'; v_sob jsonb := '{}'; v_ack jsonb;
  faltas text[] := '{}';
  plan jsonb := '[]'; paso jsonb;
  v_ctx jsonb;
begin
  select * into cfg from public.stock_config where tenant_id = p.tenant_id;
  if cfg.activo_desde is null or p.creado_en < cfg.activo_desde then return; end if;

  insert into public.stock_pedidos(pedido_id, tenant_id, pedido_num)
  values (p.id, p.tenant_id, p.num) on conflict (pedido_id) do nothing;
  select * into sp from public.stock_pedidos where pedido_id = p.id for update;

  calc := private.stock_calcular(p.tenant_id, p.items, sp.composicion, sp.resoluciones);
  fase := case when p.estado in ('nuevo', 'confirmado') then 'reserva'
               when p.estado in ('en_cocina', 'listo', 'entregado') then 'consumo'
               else 'liberado' end;
  efectivo := case when fase = 'liberado' then '{}'::jsonb else calc -> 'necesario' end;
  v_ack := coalesce(sp.resoluciones -> '_sobrante_ok', '{}');

  -- Insumos en orden fijo: dos pedidos que compiten esperan uno al otro (sin deadlock).
  for ins in
    select i.* from public.stock_insumos i
    where i.tenant_id = p.tenant_id
      and (efectivo ? i.id::text or sp.reservado ? i.id::text or sp.consumido ? i.id::text)
    order by i.id for update
  loop
    e := private.jnum(efectivo, ins.id::text);
    r0 := private.jnum(sp.reservado, ins.id::text);
    c0 := private.jnum(sp.consumido, ins.id::text);
    if fase = 'consumo' then tc := greatest(c0, e); tr := 0;
    elsif fase = 'reserva' then tc := c0; tr := greatest(e - c0, 0);
    else tc := c0; tr := 0; end if;
    dr := tr - r0;
    dc := tc - c0;
    -- Se bloquea solo al RESERVAR (pedido nuevo o restaurado): ahí compiten los
    -- pedidos por la última unidad. Lo que ya se preparó o se vendió por otro
    -- canal se registra igual, aunque deje saldo negativo: la diferencia queda a
    -- la vista para corregirla con un conteo, en vez de frenar a la cocina.
    if fase = 'reserva' and ins.activo and cfg.bloquear_sin_stock and dr + dc > 0
       and (ins.existencia - dc) - (ins.comprometido + dr) < 0 then
      faltas := faltas || format('%s (faltan %s %s)', ins.nombre,
        trim_scale(-((ins.existencia - dc) - (ins.comprometido + dr))), ins.unidad);
    end if;
    plan := plan || jsonb_build_array(jsonb_build_object('id', ins.id, 'dr', dr, 'dc', dc));
    if tr > 0 then v_res := v_res || jsonb_build_object(ins.id::text, tr); end if;
    if tc > 0 then v_con := v_con || jsonb_build_object(ins.id::text, tc); end if;
    if tc - e - private.jnum(v_ack, ins.id::text) > 0 then
      v_sob := v_sob || jsonb_build_object(ins.id::text, round(tc - e - private.jnum(v_ack, ins.id::text), 3));
    end if;
  end loop;

  if array_length(faltas, 1) > 0 then
    raise exception 'STOCK_INSUFICIENTE: No alcanza el stock: %.', array_to_string(faltas, ', ')
      using errcode = 'P0001', hint = 'stock_insuficiente';
  end if;

  v_ctx := jsonb_build_object('pedido_id', p.id, 'pedido_num', p.num);
  for paso in select value from jsonb_array_elements(plan) loop
    dr := (paso ->> 'dr')::numeric;
    dc := (paso ->> 'dc')::numeric;
    if dc > 0 then
      perform private.stock_mover((paso ->> 'id')::uuid, 'consumo', -dc, dr, v_ctx);
    elsif dr > 0 then
      perform private.stock_mover((paso ->> 'id')::uuid, 'reserva', 0, dr, v_ctx);
    elsif dr < 0 then
      perform private.stock_mover((paso ->> 'id')::uuid, 'liberacion', 0, dr,
        v_ctx || jsonb_build_object('motivo', case when fase = 'liberado' then 'pedido rechazado' end));
    end if;
  end loop;

  update public.stock_pedidos set
    pedido_num = p.num, estado = fase, necesario = calc -> 'necesario', reservado = v_res,
    consumido = v_con, sobrante = v_sob, composicion = calc -> 'composicion',
    pendientes = calc -> 'pendientes', revisar = calc -> 'revisar', actualizado_en = now()
  where pedido_id = p.id;
end $$;

-- Pedido borrado (admin o retención): libera lo reservado; lo consumido queda.
create or replace function private.stock_pedido_borrado(p public.pedidos)
returns void language plpgsql security definer set search_path = public as $$
declare
  sp public.stock_pedidos;
  k text;
begin
  select * into sp from public.stock_pedidos where pedido_id = p.id for update;
  if not found then return; end if;
  for k in select key from jsonb_each(sp.reservado) order by key loop
    perform 1 from public.stock_insumos where id = k::uuid for update;
    perform private.stock_mover(k::uuid, 'liberacion', 0, -private.jnum(sp.reservado, k),
      jsonb_build_object('pedido_id', p.id, 'pedido_num', p.num, 'motivo', 'pedido borrado'));
  end loop;
  update public.stock_pedidos set reservado = '{}', estado = 'borrado', actualizado_en = now()
  where pedido_id = p.id;
end $$;

create or replace function private.trg_pedidos_stock()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    perform private.stock_pedido_borrado(old);
    return old;
  end if;
  if tg_op = 'UPDATE' and new.estado is not distinct from old.estado
     and new.items is not distinct from old.items then
    return new;
  end if;
  perform private.stock_sincronizar(new);
  return new;
end $$;

drop trigger if exists trg_pedidos_stock on public.pedidos;
create trigger trg_pedidos_stock
  after insert or update of estado, items or delete on public.pedidos
  for each row execute function private.trg_pedidos_stock();

-- Operación manual ya registrada: devuelve el resultado anterior.
create or replace function private.stock_operacion_previa(p_tenant uuid, p_operacion uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select resultado || jsonb_build_object('repetida', true) from public.stock_operaciones
  where id = p_operacion and tenant_id = p_tenant $$;

create or replace function private.stock_registrar_operacion(p_tenant uuid, p_operacion uuid, p_tipo text, p_res jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.stock_operaciones(id, tenant_id, tipo, resultado, usuario_id)
  values (p_operacion, p_tenant, p_tipo, p_res, auth.uid()) $$;

create or replace function private.stock_insumo_del_local(p_tenant uuid, p_id text)
returns public.stock_insumos language plpgsql stable security definer set search_path = public as $$
declare r public.stock_insumos;
begin
  begin
    select * into r from public.stock_insumos where id = p_id::uuid and tenant_id = p_tenant;
  exception when invalid_text_representation then r := null; end;
  if r.id is null then
    raise exception 'STOCK_DATO: Insumo inexistente.' using errcode = '22023';
  end if;
  return r;
end $$;

-- ── Operación diaria (admin, cajero y cocina) ────────────────
-- Ingresó mercadería: varios insumos en una sola carga.
-- p_items: [{insumo_id, cantidad, unidad}]
create or replace function public.stock_ingresar(
  p_tenant uuid, p_operacion uuid, p_items jsonb, p_fecha date default null, p_nota text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  it jsonb; ins public.stock_insumos; v_base numeric; v_n integer := 0; v_prev jsonb;
begin
  perform private.stock_exigir(p_tenant, array['admin','cajero','cocina']::public.rol_staff[]);
  v_prev := private.stock_operacion_previa(p_tenant, p_operacion);
  if v_prev is not null then return v_prev; end if;
  for it in
    select value from jsonb_array_elements(coalesce(p_items, '[]')) order by value ->> 'insumo_id'
  loop
    ins := private.stock_insumo_del_local(p_tenant, it ->> 'insumo_id');
    perform 1 from public.stock_insumos where id = ins.id for update;
    v_base := private.stock_a_base(ins, (it ->> 'cantidad')::numeric, it ->> 'unidad');
    if v_base <= 0 then
      raise exception 'STOCK_DATO: La cantidad de % tiene que ser mayor a cero.', ins.nombre using errcode = '22023';
    end if;
    perform private.stock_mover(ins.id, 'ingreso', v_base, 0, jsonb_build_object(
      'operacion_id', p_operacion, 'cantidad', it ->> 'cantidad',
      'unidad', coalesce(nullif(it ->> 'unidad', ''), ins.unidad),
      'nota', nullif(trim(p_nota), ''), 'fecha', p_fecha));
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'STOCK_DATO: Cargá al menos un insumo.' using errcode = '22023'; end if;
  perform private.stock_registrar_operacion(p_tenant, p_operacion, 'ingreso', jsonb_build_object('ok', true, 'insumos', v_n));
  return jsonb_build_object('ok', true, 'insumos', v_n);
end $$;

-- Merma: quemado, caído, vencido…
create or replace function public.stock_merma(
  p_tenant uuid, p_operacion uuid, p_insumo uuid, p_cantidad numeric, p_unidad text,
  p_motivo text, p_nota text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare ins public.stock_insumos; v_base numeric; v_prev jsonb;
begin
  perform private.stock_exigir(p_tenant, array['admin','cajero','cocina']::public.rol_staff[]);
  v_prev := private.stock_operacion_previa(p_tenant, p_operacion);
  if v_prev is not null then return v_prev; end if;
  if nullif(trim(p_motivo), '') is null then
    raise exception 'STOCK_DATO: Elegí el motivo de la merma.' using errcode = '22023';
  end if;
  ins := private.stock_insumo_del_local(p_tenant, p_insumo::text);
  perform 1 from public.stock_insumos where id = ins.id for update;
  v_base := private.stock_a_base(ins, p_cantidad, p_unidad);
  if v_base <= 0 then
    raise exception 'STOCK_DATO: La cantidad tiene que ser mayor a cero.' using errcode = '22023';
  end if;
  perform private.stock_mover(ins.id, 'merma', -v_base, 0, jsonb_build_object(
    'operacion_id', p_operacion, 'cantidad', p_cantidad, 'unidad', coalesce(nullif(p_unidad, ''), ins.unidad),
    'motivo', left(trim(p_motivo), 80), 'nota', nullif(trim(p_nota), '')));
  perform private.stock_registrar_operacion(p_tenant, p_operacion, 'merma', jsonb_build_object('ok', true));
  return jsonb_build_object('ok', true);
end $$;

-- Conteo físico: REEMPLAZA la existencia (nunca suma). Si hubo movimientos de
-- existencia desde que se abrió el conteo, no guarda nada y devuelve los
-- conflictos para que el equipo decida por insumo:
--   "incluye": lo que conté ya refleja esos movimientos → queda lo contado.
--   "antes":   conté antes de esos movimientos → contado + movimientos.
-- p_items: [{insumo_id, cantidad, unidad, version, decision}]
create or replace function public.stock_contar(
  p_tenant uuid, p_operacion uuid, p_items jsonb, p_nota text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  it jsonb; ins public.stock_insumos; v_base numeric; v_desde numeric; v_final numeric;
  v_conf jsonb := '[]'; v_prev jsonb; v_n integer := 0; v_dec text; v_ver bigint;
begin
  perform private.stock_exigir(p_tenant, array['admin','cajero','cocina']::public.rol_staff[]);
  v_prev := private.stock_operacion_previa(p_tenant, p_operacion);
  if v_prev is not null then return v_prev; end if;

  for it in
    select value from jsonb_array_elements(coalesce(p_items, '[]')) order by value ->> 'insumo_id'
  loop
    ins := private.stock_insumo_del_local(p_tenant, it ->> 'insumo_id');
    select * into ins from public.stock_insumos where id = ins.id for update;
    v_base := private.stock_a_base(ins, (it ->> 'cantidad')::numeric, it ->> 'unidad');
    if v_base < 0 then
      raise exception 'STOCK_DATO: El conteo de % no puede ser negativo.', ins.nombre using errcode = '22023';
    end if;
    v_ver := coalesce((it ->> 'version')::bigint, -1);
    v_dec := it ->> 'decision';
    if ins.version <> v_ver and v_dec is null then
      select coalesce(sum(delta_existencia), 0) into v_desde from public.stock_movimientos
      where insumo_id = ins.id and version > v_ver;
      v_conf := v_conf || jsonb_build_array(jsonb_build_object(
        'insumo_id', ins.id, 'nombre', ins.nombre, 'unidad', ins.unidad, 'version', ins.version,
        'contado', v_base, 'movimientos', v_desde, 'existencia', ins.existencia,
        'detalle', (select coalesce(jsonb_agg(jsonb_build_object('tipo', m.tipo, 'delta', m.delta_existencia,
                      'pedido', m.pedido_num, 'hora', m.creado_en) order by m.id), '[]')
                    from public.stock_movimientos m where m.insumo_id = ins.id and m.version > v_ver)));
    end if;
  end loop;
  if jsonb_array_length(v_conf) > 0 then
    return jsonb_build_object('ok', false, 'conflictos', v_conf);
  end if;

  for it in
    select value from jsonb_array_elements(coalesce(p_items, '[]')) order by value ->> 'insumo_id'
  loop
    select * into ins from public.stock_insumos where id = (it ->> 'insumo_id')::uuid;
    v_base := private.stock_a_base(ins, (it ->> 'cantidad')::numeric, it ->> 'unidad');
    v_ver := coalesce((it ->> 'version')::bigint, ins.version);
    v_desde := 0;
    if it ->> 'decision' = 'antes' then
      select coalesce(sum(delta_existencia), 0) into v_desde from public.stock_movimientos
      where insumo_id = ins.id and version > v_ver;
    end if;
    v_final := v_base + v_desde;
    perform private.stock_mover(ins.id, 'conteo', v_final - ins.existencia, 0, jsonb_build_object(
      'operacion_id', p_operacion, 'cantidad', it ->> 'cantidad',
      'unidad', coalesce(nullif(it ->> 'unidad', ''), ins.unidad), 'nota', nullif(trim(p_nota), ''),
      'motivo', case it ->> 'decision' when 'antes' then 'conteo + movimientos posteriores'
                                       when 'incluye' then 'conteo con movimientos incluidos' end));
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'STOCK_DATO: No hay insumos contados.' using errcode = '22023'; end if;
  perform private.stock_registrar_operacion(p_tenant, p_operacion, 'conteo', jsonb_build_object('ok', true, 'insumos', v_n));
  return jsonb_build_object('ok', true, 'insumos', v_n);
end $$;

-- Resolver una línea de un pedido (combo, sin receta, observaciones).
-- p_resolucion: {componentes:[{itemId,cantidad}]} | {manual:{insumo:cant}} |
--               {ajustes:{insumo:delta}} | {revisado:true}; null la borra.
create or replace function public.stock_resolver_linea(
  p_tenant uuid, p_pedido uuid, p_linea text, p_resolucion jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  p public.pedidos; sp public.stock_pedidos; k text; c jsonb;
begin
  perform private.stock_exigir(p_tenant, array['admin','cajero']::public.rol_staff[]);
  select * into p from public.pedidos where id = p_pedido and tenant_id = p_tenant for update;
  if not found then raise exception 'STOCK_DATO: Pedido inexistente.' using errcode = '22023'; end if;
  select * into sp from public.stock_pedidos where pedido_id = p_pedido for update;
  if not found then
    raise exception 'STOCK_DATO: Este pedido no lleva control de stock (es anterior a la activación).' using errcode = '22023';
  end if;
  if p_linea is null or p_linea like '\_%' then
    raise exception 'STOCK_DATO: Línea inválida.' using errcode = '22023';
  end if;
  if p_resolucion is not null then
    for k in select jsonb_object_keys(p_resolucion) loop
      if k not in ('componentes', 'manual', 'ajustes', 'revisado') then
        raise exception 'STOCK_DATO: Dato de resolución desconocido: %.', k using errcode = '22023';
      end if;
    end loop;
    for k in select jsonb_object_keys(coalesce(p_resolucion -> 'manual', '{}') || coalesce(p_resolucion -> 'ajustes', '{}')) loop
      perform private.stock_insumo_del_local(p_tenant, k);
    end loop;
    if p_resolucion ? 'manual' and exists (select 1 from jsonb_each_text(p_resolucion -> 'manual') where value::numeric < 0) then
      raise exception 'STOCK_DATO: Las cantidades no pueden ser negativas.' using errcode = '22023';
    end if;
    if p_resolucion ? 'componentes' then
      for c in select value from jsonb_array_elements(p_resolucion -> 'componentes') loop
        if not exists (select 1 from public.menu_items where id = (c ->> 'itemId')::uuid and tenant_id = p_tenant)
           or coalesce((c ->> 'cantidad')::numeric, 0) <= 0 then
          raise exception 'STOCK_DATO: Producto inválido en la selección.' using errcode = '22023';
        end if;
      end loop;
    end if;
  end if;
  update public.stock_pedidos set resoluciones = case when p_resolucion is null
      then resoluciones - p_linea else resoluciones || jsonb_build_object(p_linea, p_resolucion) end
  where pedido_id = p_pedido;
  perform private.stock_sincronizar(p);
  return (select to_jsonb(s) from public.stock_pedidos s where pedido_id = p_pedido);
end $$;

-- Sobrante de un pedido ya preparado: qué pasó con lo que se quitó.
--   consumido: se usó igual (solo se toma nota)
--   merma:     se tiró (queda registrado como merma, la existencia ya bajó)
--   devolver:  insumo recuperable que vuelve al stock
create or replace function public.stock_resolver_sobrante(
  p_tenant uuid, p_operacion uuid, p_pedido uuid, p_insumo uuid, p_decision text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  sp public.stock_pedidos; q numeric; v_prev jsonb; v_ctx jsonb;
begin
  perform private.stock_exigir(p_tenant, array['admin','cajero']::public.rol_staff[]);
  v_prev := private.stock_operacion_previa(p_tenant, p_operacion);
  if v_prev is not null then return v_prev; end if;
  if p_decision not in ('consumido', 'merma', 'devolver') then
    raise exception 'STOCK_DATO: Decisión inválida.' using errcode = '22023';
  end if;
  select * into sp from public.stock_pedidos where pedido_id = p_pedido and tenant_id = p_tenant for update;
  q := private.jnum(sp.sobrante, p_insumo::text);
  if q <= 0 then raise exception 'STOCK_DATO: No hay sobrante para resolver.' using errcode = '22023'; end if;
  perform 1 from public.stock_insumos where id = p_insumo for update;
  v_ctx := jsonb_build_object('pedido_id', sp.pedido_id, 'pedido_num', sp.pedido_num, 'operacion_id', p_operacion);
  if p_decision = 'devolver' then
    perform private.stock_mover(p_insumo, 'devolucion', q, 0, v_ctx || jsonb_build_object('motivo', 'insumo recuperado de pedido editado'));
    update public.stock_pedidos set consumido = private.jsuma(consumido, jsonb_build_object(p_insumo::text, q), -1),
      sobrante = sobrante - p_insumo::text, actualizado_en = now() where pedido_id = p_pedido;
  else
    if p_decision = 'merma' then
      perform private.stock_mover(p_insumo, 'merma', 0, 0, v_ctx || jsonb_build_object(
        'motivo', 'preparado y descartado', 'cantidad', q));
    end if;
    update public.stock_pedidos set
      resoluciones = jsonb_set(resoluciones, '{_sobrante_ok}',
        private.jsuma(coalesce(resoluciones -> '_sobrante_ok', '{}'), jsonb_build_object(p_insumo::text, q))),
      sobrante = sobrante - p_insumo::text, actualizado_en = now()
    where pedido_id = p_pedido;
  end if;
  perform private.stock_registrar_operacion(p_tenant, p_operacion, 'sobrante', jsonb_build_object('ok', true));
  return jsonb_build_object('ok', true);
end $$;

-- ── Configuración (solo admin) ───────────────────────────────
create or replace function public.stock_guardar_insumo(
  p_tenant uuid, p_insumo uuid, p_nombre text, p_unidad text, p_minimo numeric, p_activo boolean default true
) returns void language plpgsql security definer set search_path = public as $$
declare ins public.stock_insumos;
begin
  perform private.stock_exigir(p_tenant, array['admin']::public.rol_staff[]);
  ins := private.stock_insumo_del_local(p_tenant, p_insumo::text);
  if p_unidad is distinct from ins.unidad and exists (select 1 from public.stock_movimientos where insumo_id = ins.id) then
    raise exception 'STOCK_UNIDAD: % ya tiene movimientos en %; para cambiar de unidad cargá una equivalencia.',
      ins.nombre, ins.unidad using errcode = '22023';
  end if;
  update public.stock_insumos set nombre = coalesce(nullif(trim(p_nombre), ''), nombre),
    unidad = coalesce(p_unidad, unidad), minimo = p_minimo, activo = coalesce(p_activo, activo)
  where id = ins.id;
end $$;

create or replace function public.stock_guardar_equivalencia(
  p_tenant uuid, p_insumo uuid, p_unidad text, p_factor numeric
) returns void language plpgsql security definer set search_path = public as $$
declare ins public.stock_insumos; u text := lower(trim(p_unidad));
begin
  perform private.stock_exigir(p_tenant, array['admin']::public.rol_staff[]);
  ins := private.stock_insumo_del_local(p_tenant, p_insumo::text);
  if u is null or u = '' or u = ins.unidad then
    raise exception 'STOCK_DATO: Indicá una unidad distinta de %.', ins.unidad using errcode = '22023';
  end if;
  if p_factor is null then
    delete from public.stock_equivalencias where insumo_id = ins.id and unidad = u;
  else
    insert into public.stock_equivalencias(tenant_id, insumo_id, unidad, factor)
    values (p_tenant, ins.id, u, p_factor)
    on conflict (insumo_id, unidad) do update set factor = excluded.factor;
  end if;
end $$;

-- Receta de un producto/presentación. p_insumos: {insumo_id: cantidad|null}.
-- Una receta "activa" fija necesita TODOS los insumos completos (0 = no usa).
create or replace function public.stock_guardar_receta(
  p_tenant uuid, p_menu_item uuid, p_variante uuid, p_tipo text, p_estado text,
  p_insumos jsonb default '{}', p_combo_cantidad integer default null,
  p_combo_variante text default null, p_nota text default null,
  p_igual_item uuid default null, p_igual_variante text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  rec public.stock_recetas; v_antes jsonb; v_despues jsonb; k text; v_faltan text[];
begin
  perform private.stock_exigir(p_tenant, array['admin']::public.rol_staff[]);
  if not exists (select 1 from public.menu_items where id = p_menu_item and tenant_id = p_tenant) then
    raise exception 'STOCK_DATO: Producto inexistente.' using errcode = '22023';
  end if;
  if p_variante is not null and not exists (select 1 from public.menu_variants
      where id = p_variante and menu_item_id = p_menu_item) then
    raise exception 'STOCK_DATO: Presentación inexistente.' using errcode = '22023';
  end if;
  if p_tipo not in ('fija', 'sin_insumos', 'combo', 'igual') or p_estado not in ('borrador', 'activa') then
    raise exception 'STOCK_DATO: Tipo o estado inválido.' using errcode = '22023';
  end if;
  for k in select jsonb_object_keys(coalesce(p_insumos, '{}')) loop
    perform private.stock_insumo_del_local(p_tenant, k);
    if (p_insumos ->> k)::numeric < 0 then
      raise exception 'STOCK_DATO: Las cantidades no pueden ser negativas.' using errcode = '22023';
    end if;
  end loop;
  if p_estado = 'activa' and p_tipo = 'fija' then
    select array_agg(i.nombre order by i.orden) into v_faltan from public.stock_insumos i
    where i.tenant_id = p_tenant and i.activo
      and (not coalesce(p_insumos, '{}') ? i.id::text or p_insumos -> i.id::text = 'null'::jsonb);
    if v_faltan is not null then
      raise exception 'STOCK_RECETA: Para activarla completá: % (poné 0 si no lleva).',
        array_to_string(v_faltan, ', ') using errcode = '22023';
    end if;
  end if;
  if p_tipo = 'combo' and p_estado = 'activa' and (p_combo_cantidad is null or nullif(trim(p_combo_variante), '') is null) then
    raise exception 'STOCK_RECETA: Indicá cuántas burgers incluye y de qué tamaño.' using errcode = '22023';
  end if;
  if p_tipo = 'igual' then
    if p_igual_item is null or nullif(trim(p_igual_variante), '') is null
       or not exists (select 1 from public.menu_items where id = p_igual_item and tenant_id = p_tenant) then
      raise exception 'STOCK_RECETA: Elegí a qué burger y tamaño equivale.' using errcode = '22023';
    end if;
    if p_igual_item = p_menu_item then
      raise exception 'STOCK_RECETA: Una receta no puede ser igual a sí misma.' using errcode = '22023';
    end if;
  end if;

  select * into rec from public.stock_recetas
  where menu_item_id = p_menu_item and variante_id is not distinct from p_variante for update;
  select coalesce(jsonb_object_agg(insumo_id::text, cantidad), '{}') into v_antes
  from public.stock_receta_insumos where receta_id = rec.id;
  v_despues := case when p_tipo = 'fija' then coalesce(p_insumos, '{}') else '{}'::jsonb end;

  if rec.id is null then
    insert into public.stock_recetas(tenant_id, menu_item_id, variante_id, tipo, estado, combo_cantidad,
      combo_variante, igual_item_id, igual_variante, nota, actualizado_por)
    values (p_tenant, p_menu_item, p_variante, p_tipo, p_estado, p_combo_cantidad,
      nullif(trim(p_combo_variante), ''), case when p_tipo = 'igual' then p_igual_item end,
      case when p_tipo = 'igual' then nullif(trim(p_igual_variante), '') end,
      nullif(trim(p_nota), ''), auth.uid())
    returning * into rec;
  else
    update public.stock_recetas set tipo = p_tipo, estado = p_estado, combo_cantidad = p_combo_cantidad,
      combo_variante = nullif(trim(p_combo_variante), ''), nota = nullif(trim(p_nota), ''),
      igual_item_id = case when p_tipo = 'igual' then p_igual_item end,
      igual_variante = case when p_tipo = 'igual' then nullif(trim(p_igual_variante), '') end,
      actualizado_en = now(), actualizado_por = auth.uid(),
      version = version + case when v_antes is distinct from v_despues or tipo is distinct from p_tipo
        or combo_cantidad is distinct from p_combo_cantidad
        or combo_variante is distinct from nullif(trim(p_combo_variante), '')
        or igual_item_id is distinct from case when p_tipo = 'igual' then p_igual_item end
        or igual_variante is distinct from case when p_tipo = 'igual' then nullif(trim(p_igual_variante), '') end
        then 1 else 0 end
    where id = rec.id returning * into rec;
  end if;
  delete from public.stock_receta_insumos where receta_id = rec.id;
  insert into public.stock_receta_insumos(receta_id, insumo_id, cantidad)
  select rec.id, key::uuid, case when value = 'null'::jsonb then null else value::text::numeric end
  from jsonb_each(v_despues);
  return to_jsonb(rec);
end $$;

create or replace function public.stock_configurar(p_tenant uuid, p_bloquear boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform private.stock_exigir(p_tenant, array['admin']::public.rol_staff[]);
  insert into public.stock_config(tenant_id, bloquear_sin_stock) values (p_tenant, p_bloquear)
  on conflict (tenant_id) do update set bloquear_sin_stock = excluded.bloquear_sin_stock, actualizado_en = now();
end $$;

-- Empieza a descontar desde ahora. Exige un conteo inicial de cada insumo.
-- Los pedidos creados antes no se tocan: ya están incluidos en ese conteo.
create or replace function public.stock_activar(p_tenant uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_faltan text[];
begin
  perform private.stock_exigir(p_tenant, array['admin']::public.rol_staff[]);
  select array_agg(nombre order by orden) into v_faltan from public.stock_insumos
  where tenant_id = p_tenant and activo and contado_en is null;
  if v_faltan is not null then
    raise exception 'STOCK_ACTIVAR: Antes de activar hacé el conteo inicial de: %.',
      array_to_string(v_faltan, ', ') using errcode = '22023';
  end if;
  insert into public.stock_config(tenant_id, activo_desde) values (p_tenant, now())
  on conflict (tenant_id) do update set activo_desde = coalesce(stock_config.activo_desde, now()), actualizado_en = now();
  return (select to_jsonb(c) from public.stock_config c where tenant_id = p_tenant);
end $$;

-- Pausa: deja de descontar y libera las reservas abiertas. Al reactivar, los
-- pedidos anteriores ya no se controlan.
create or replace function public.stock_pausar(p_tenant uuid)
returns void language plpgsql security definer set search_path = public as $$
declare sp public.stock_pedidos; k text;
begin
  perform private.stock_exigir(p_tenant, array['admin']::public.rol_staff[]);
  update public.stock_config set activo_desde = null, actualizado_en = now() where tenant_id = p_tenant;
  for sp in select * from public.stock_pedidos where tenant_id = p_tenant and reservado <> '{}' for update loop
    for k in select key from jsonb_each(sp.reservado) order by key loop
      perform 1 from public.stock_insumos where id = k::uuid for update;
      perform private.stock_mover(k::uuid, 'liberacion', 0, -private.jnum(sp.reservado, k),
        jsonb_build_object('pedido_id', sp.pedido_id, 'pedido_num', sp.pedido_num, 'motivo', 'stock pausado'));
    end loop;
    update public.stock_pedidos set reservado = '{}', estado = 'pausado', actualizado_en = now()
    where pedido_id = sp.pedido_id;
  end loop;
end $$;

-- ── Vendido por fuera (sin pedido) ──────────────────────────
-- Ventas que no pasaron por el sistema (en el local sin cargar, WhatsApp
-- atendido a mano…): descuenta lo que usan según las recetas activas, sin
-- crear pedido ni venta en la caja. No se bloquea por falta de stock: la venta
-- ya ocurrió; si deja negativo, la diferencia queda a la vista.
-- p_items: [{itemId, variante, cantidad}]
create or replace function public.stock_venta_externa(
  p_tenant uuid, p_operacion uuid, p_items jsonb, p_fecha date default null, p_nota text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  it jsonb; v_item uuid; v_cant numeric; v_comp jsonb; v_total jsonb := '{}';
  v_faltan text[] := '{}'; v_nombre text; v_prev jsonb; k text; v_lineas integer := 0;
begin
  perform private.stock_exigir(p_tenant, array['admin','cajero']::public.rol_staff[]);
  v_prev := private.stock_operacion_previa(p_tenant, p_operacion);
  if v_prev is not null then return v_prev; end if;
  if not exists (select 1 from public.stock_config where tenant_id = p_tenant and activo_desde is not null) then
    raise exception 'STOCK_ACTIVAR: El stock todavía no está activo.' using errcode = '22023';
  end if;
  for it in select value from jsonb_array_elements(coalesce(p_items, '[]')) loop
    begin v_item := (it ->> 'itemId')::uuid;
    exception when invalid_text_representation then v_item := null; end;
    v_cant := coalesce((it ->> 'cantidad')::numeric, 0);
    select nombre into v_nombre from public.menu_items where id = v_item and tenant_id = p_tenant;
    if v_nombre is null or v_cant <= 0 or v_cant <> trunc(v_cant) then
      raise exception 'STOCK_DATO: Producto o cantidad inválida.' using errcode = '22023';
    end if;
    v_comp := private.stock_composicion(p_tenant, v_item, it ->> 'variante', null, 1);
    if v_comp ? 'pendiente' or v_comp ->> 'tipo' = 'combo' then
      v_faltan := v_faltan || (v_nombre || coalesce(' ' || nullif(it ->> 'variante', ''), ''));
    else
      v_total := private.jsuma(v_total, v_comp -> 'insumos', v_cant);
      v_lineas := v_lineas + 1;
    end if;
  end loop;
  if array_length(v_faltan, 1) > 0 then
    raise exception 'STOCK_RECETA: Sin receta activa: %. Activá su receta o cargalo como merma.',
      array_to_string(v_faltan, ', ') using errcode = '22023';
  end if;
  if v_lineas = 0 then raise exception 'STOCK_DATO: Cargá al menos un producto.' using errcode = '22023'; end if;
  for k in select key from jsonb_each(v_total) order by key loop
    perform 1 from public.stock_insumos where id = k::uuid for update;
    perform private.stock_mover(k::uuid, 'consumo', -private.jnum(v_total, k), 0, jsonb_build_object(
      'operacion_id', p_operacion, 'motivo', 'vendido por fuera', 'nota', nullif(trim(p_nota), ''),
      'fecha', p_fecha));
  end loop;
  perform private.stock_registrar_operacion(p_tenant, p_operacion, 'venta_externa',
    jsonb_build_object('ok', true, 'insumos', v_total));
  return jsonb_build_object('ok', true, 'insumos', v_total);
end $$;

-- ── Permisos de ejecución ────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array[
    'private.stock_exigir(uuid, public.rol_staff[])',
    'private.jsuma(jsonb, jsonb, numeric)', 'private.jpositivo(jsonb)', 'private.jnum(jsonb, text)',
    'private.stock_a_base(public.stock_insumos, numeric, text)',
    'private.stock_mover(uuid, text, numeric, numeric, jsonb)',
    'private.stock_composicion(uuid, uuid, text, jsonb, numeric, integer)',
    'private.stock_calcular(uuid, jsonb, jsonb, jsonb)',
    'private.stock_sincronizar(public.pedidos)', 'private.stock_pedido_borrado(public.pedidos)',
    'private.trg_pedidos_stock()', 'private.stock_operacion_previa(uuid, uuid)',
    'private.stock_registrar_operacion(uuid, uuid, text, jsonb)',
    'private.stock_insumo_del_local(uuid, text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.stock_ingresar(uuid, uuid, jsonb, date, text)',
    'public.stock_merma(uuid, uuid, uuid, numeric, text, text, text)',
    'public.stock_contar(uuid, uuid, jsonb, text)',
    'public.stock_resolver_linea(uuid, uuid, text, jsonb)',
    'public.stock_resolver_sobrante(uuid, uuid, uuid, uuid, text)',
    'public.stock_guardar_insumo(uuid, uuid, text, text, numeric, boolean)',
    'public.stock_guardar_equivalencia(uuid, uuid, text, numeric)',
    'public.stock_guardar_receta(uuid, uuid, uuid, text, text, jsonb, integer, text, text, uuid, text)',
    'public.stock_configurar(uuid, boolean)', 'public.stock_activar(uuid)', 'public.stock_pausar(uuid)',
    'public.stock_venta_externa(uuid, uuid, jsonb, date, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ── Datos iniciales de Clicks (sin cantidades: no se inventan) ──
do $$
declare
  business_id uuid;
  ins record;
  prod record;
  v_carne uuid; v_pan uuid; v_cheddar uuid; v_panceta uuid;
  v_rec uuid;
  v_medallones integer;
begin
  select id into business_id from public.tenants where slug = 'clicks-burger';
  if business_id is null then return; end if;

  insert into public.stock_config(tenant_id) values (business_id) on conflict do nothing;
  insert into public.stock_insumos(tenant_id, clave, nombre, unidad, orden) values
    (business_id, 'carne', 'Carne', 'medallon', 0),
    (business_id, 'cheddar', 'Cheddar', 'feta', 1),
    (business_id, 'pan', 'Pan', 'unidad', 2),
    (business_id, 'panceta', 'Panceta', 'g', 3)
  on conflict (tenant_id, clave) do nothing;
  select id into v_carne from public.stock_insumos where tenant_id = business_id and clave = 'carne';
  select id into v_cheddar from public.stock_insumos where tenant_id = business_id and clave = 'cheddar';
  select id into v_pan from public.stock_insumos where tenant_id = business_id and clave = 'pan';
  select id into v_panceta from public.stock_insumos where tenant_id = business_id and clave = 'panceta';

  -- Burgers por presentación, en BORRADOR: medallones según Simple/Doble/Triple y
  -- un pan por burger como punto de partida; cheddar y panceta quedan sin dato
  -- para que el local los complete. Nada descuenta hasta activar cada receta.
  for prod in
    select m.id as item_id, v.id as variante_id, v.label
    from public.menu_items m join public.menu_variants v on v.menu_item_id = m.id
    where m.tenant_id = business_id and lower(v.label) in ('simple', 'doble', 'triple')
  loop
    v_medallones := case lower(prod.label) when 'simple' then 1 when 'doble' then 2 else 3 end;
    insert into public.stock_recetas(tenant_id, menu_item_id, variante_id, tipo, estado, nota)
    values (business_id, prod.item_id, prod.variante_id, 'fija', 'borrador',
      'Borrador inicial: confirmar medallones y pan, completar cheddar y panceta.')
    on conflict do nothing returning id into v_rec;
    if v_rec is not null then
      insert into public.stock_receta_insumos(receta_id, insumo_id, cantidad) values
        (v_rec, v_carne, v_medallones), (v_rec, v_pan, 1), (v_rec, v_cheddar, null), (v_rec, v_panceta, null);
    end if;
    v_rec := null;
  end loop;

  -- Promo 2 burgers: combo; las burgers se eligen desde la caja.
  for prod in
    select m.id as item_id, v.id as variante_id, v.label
    from public.menu_items m join public.menu_variants v on v.menu_item_id = m.id
    where m.tenant_id = business_id and upper(m.nombre) = 'PROMO 2 BURGERS'
  loop
    insert into public.stock_recetas(tenant_id, menu_item_id, variante_id, tipo, estado, combo_cantidad, combo_variante, nota)
    values (business_id, prod.item_id, prod.variante_id, 'combo', 'borrador', 2,
      case when prod.label ilike '%simple%' then 'Simple' when prod.label ilike '%doble%' then 'Doble'
           when prod.label ilike '%triple%' then 'Triple' end,
      'Consume las dos burgers elegidas en la caja.')
    on conflict do nothing;
  end loop;

  -- Papas, boniatos, dips y bebidas no usan carne, cheddar, pan ni panceta.
  for prod in
    select m.id as item_id, v.id as variante_id
    from public.menu_items m
    left join public.menu_variants v on v.menu_item_id = m.id
    where m.tenant_id = business_id
      and (m.categoria in ('Extras', 'Bebidas'))
  loop
    insert into public.stock_recetas(tenant_id, menu_item_id, variante_id, tipo, estado, nota)
    values (business_id, prod.item_id, prod.variante_id, 'sin_insumos', 'activa',
      'No usa insumos controlados.')
    on conflict do nothing;
  end loop;
end $$;
