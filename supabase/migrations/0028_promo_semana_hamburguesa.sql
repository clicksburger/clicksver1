-- ============================================================
--  0028 — Promo "Semana de la Hamburguesa".
--  · Producto aparte (los precios de Cheeseburger y Cuarto no cambian):
--    Cheeseburger o Cuarto Clicks, Simple $9.500 y Doble $12.000.
--  · El flyer va como foto: se ve en el carrusel y en la carta.
--  · Primera pieza del carrusel normal (no el de promo: lo que está ahí
--    solo se vende martes a jueves).
--  · Stock: cada opción consume lo mismo que la burger que vende
--    (recetas "igual a"); si esa receta no está activa, el pedido queda
--    en "Stock pendiente de revisar".
--  Sin fecha de fin: se pausa o se le pone "Vigente hasta" desde
--  Configuración → Menú.
--  Requiere 0023 (carrusel) y 0027 (stock). IDEMPOTENTE.
-- ============================================================

do $$
declare
  business_id uuid;
  burgers_id uuid;
  promo_id uuid;
  cheese_id uuid;
  cuarto_id uuid;
  opcion record;
  variante_id uuid;
begin
  select id into strict business_id from public.tenants where slug = 'clicks-burger';
  select id into strict burgers_id from public.categorias
    where tenant_id = business_id and lower(nombre) = 'hamburguesas';
  select id into cheese_id from public.menu_items
    where tenant_id = business_id and upper(trim(nombre)) = 'CHEESEBURGER';
  select id into cuarto_id from public.menu_items
    where tenant_id = business_id and upper(trim(nombre)) = 'CUARTO CLICKS';

  select id into promo_id from public.menu_items
    where tenant_id = business_id and upper(trim(nombre)) = 'SEMANA DE LA HAMBURGUESA';
  if promo_id is null then
    insert into public.menu_items (tenant_id, nombre, categoria, categoria_id)
      values (business_id, 'SEMANA DE LA HAMBURGUESA', 'Hamburguesas', burgers_id)
      returning id into promo_id;
  end if;
  update public.menu_items set
    descripcion  = 'Semana de la Hamburguesa: Cheeseburger o Cuarto Clicks a precio especial. Simple $9.500, Doble $12.000.',
    categoria    = 'Hamburguesas',
    categoria_id = burgers_id,
    imagen_url   = '/img/promo-semana-hamburguesa.jpg',
    precio       = null,
    destacado    = true,
    activo       = true,
    orden        = -3
  where id = promo_id and tenant_id = business_id;

  for opcion in
    select * from (values
      ('Cheeseburger Simple', 9500, 0, cheese_id, 'Simple'),
      ('Cheeseburger Doble', 12000, 1, cheese_id, 'Doble'),
      ('Cuarto Simple', 9500, 2, cuarto_id, 'Simple'),
      ('Cuarto Doble', 12000, 3, cuarto_id, 'Doble')
    ) as v(label, precio, orden, ref_item, ref_variante)
  loop
    select id into variante_id from public.menu_variants
      where tenant_id = business_id and menu_item_id = promo_id and lower(label) = lower(opcion.label);
    if variante_id is null then
      insert into public.menu_variants (tenant_id, menu_item_id, label, precio, orden)
        values (business_id, promo_id, opcion.label, opcion.precio, opcion.orden)
        returning id into variante_id;
    else
      update public.menu_variants set precio = opcion.precio, orden = opcion.orden
        where id = variante_id;
    end if;
    -- Stock: misma receta que la burger que vende. No pisa una receta ya cargada.
    if opcion.ref_item is not null then
      insert into public.stock_recetas (tenant_id, menu_item_id, variante_id, tipo, estado,
        igual_item_id, igual_variante, nota)
      values (business_id, promo_id, variante_id, 'igual', 'activa', opcion.ref_item,
        opcion.ref_variante, 'Promo de precio: consume lo mismo que la burger que vende.')
      on conflict do nothing;
    end if;
  end loop;

  -- Primera del carrusel normal; nunca en el de promo.
  update public.tenants set carrusel_config = jsonb_set(
      jsonb_set(
        coalesce(carrusel_config, jsonb_build_object(
          'modo', 'auto', 'diasPromo', jsonb_build_array(2, 3, 4), 'promo', '[]'::jsonb, 'normal', '[]'::jsonb)),
        '{promo}',
        coalesce((select jsonb_agg(e) from jsonb_array_elements(carrusel_config -> 'promo') e
                  where e <> to_jsonb(promo_id::text)), '[]'::jsonb)),
      '{normal}',
      jsonb_build_array(promo_id::text) || coalesce((select jsonb_agg(e)
        from jsonb_array_elements(carrusel_config -> 'normal') e where e <> to_jsonb(promo_id::text)), '[]'::jsonb)
    )
  where id = business_id;
end $$;
