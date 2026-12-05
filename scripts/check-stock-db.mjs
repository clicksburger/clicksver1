// Pruebas del stock contra un Postgres REAL y aislado (nunca contra producción).
// Crea una base temporal, aplica todas las migraciones con los reemplazos de
// Supabase de supabase/tests/bootstrap-local.sql y recorre los escenarios.
//
//   STOCK_TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres node scripts/check-stock-db.mjs
//
// La URL apunta a la base "de mantenimiento": el script crea y borra clicks_stock_test.
// Sin la variable, el script avisa y sale sin probar (no hay mocks que la reemplacen).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

const URL_BASE = process.env.STOCK_TEST_DATABASE_URL;
if (!URL_BASE) {
  console.log(
    "check-stock-db: SIN VERIFICAR (falta STOCK_TEST_DATABASE_URL de un Postgres de prueba).",
  );
  process.exit(0);
}
const root = new URL("..", import.meta.url).pathname;
const DB = "clicks_stock_test";
const urlDe = (db) => {
  const u = new URL(URL_BASE);
  u.pathname = `/${db}`;
  return u.toString();
};

// ── Base nueva con todas las migraciones ─────────────────────
const admin = new pg.Client({ connectionString: URL_BASE });
await admin.connect();
await admin.query(`drop database if exists ${DB} with (force)`);
await admin.query(`create database ${DB}`);
await admin.end();

const db = new pg.Client({ connectionString: urlDe(DB) });
await db.connect();
await db.query(readFileSync(join(root, "supabase/tests/bootstrap-local.sql"), "utf8"));
for (const file of readdirSync(join(root, "supabase/migrations")).sort()) {
  if (file.startsWith("0017_"))
    await db.query(
      "insert into public.tenants(slug, nombre) values ('clicks-burger','Clicks Burger') on conflict do nothing",
    );
  const sql = readFileSync(join(root, "supabase/migrations", file), "utf8").replace(
    /^\s*create extension if not exists pg_cron;/im,
    "",
  );
  try {
    await db.query(sql);
  } catch (error) {
    throw new Error(`La migración ${file} falló: ${error.message}`);
  }
}

// ── Ayudantes ────────────────────────────────────────────────
const one = async (sql, params = [], c = db) => (await c.query(sql, params)).rows[0];
const all = async (sql, params = [], c = db) => (await c.query(sql, params)).rows;
const T = (await one("select id from tenants where slug = 'clicks-burger'")).id;
const users = {};
for (const rol of ["admin", "cajero", "cocina", "ajeno"]) {
  users[rol] = randomUUID();
  await db.query("insert into auth.users(id, email) values ($1, $2)", [
    users[rol],
    `${rol}@test.local`,
  ]);
  if (rol !== "ajeno")
    await db.query("insert into memberships(user_id, tenant_id, rol) values ($1, $2, $3)", [
      users[rol],
      T,
      rol,
    ]);
}
/** Ejecuta como un usuario del panel (RLS activa), o como visitante anónimo. */
async function como(rol, fn, c = db) {
  await c.query("begin");
  try {
    if (rol === "anon") await c.query("set local role anon");
    else {
      await c.query("set local role authenticated");
      await c.query("select set_config('request.jwt.claim.sub', $1, true)", [users[rol]]);
    }
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (error) {
    await c.query("rollback");
    throw error;
  }
}
const rpc = (rol, fn, args) =>
  como(rol, async (c) => {
    const marks = args.map((_, i) => `$${i + 1}`).join(", ");
    return (await c.query(`select public.${fn}(${marks}) as r`, args)).rows[0].r;
  });
const rechaza = async (promise, patron, msg) => {
  await assert.rejects(promise, (e) => patron.test(e.message), msg);
};

const insumos = Object.fromEntries(
  (await all("select clave, id from stock_insumos where tenant_id = $1", [T])).map((r) => [
    r.clave,
    r.id,
  ]),
);
const { carne, cheddar, pan, panceta } = insumos;
const saldo = async (clave) => {
  const r = await one(
    "select existencia::float e, comprometido::float c, version from stock_insumos where id = $1",
    [insumos[clave]],
  );
  return { e: r.e, c: r.c, d: r.e - r.c, v: Number(r.version) };
};
const movs = async (pedido) =>
  Number((await one("select count(*) n from stock_movimientos where pedido_id = $1", [pedido])).n);
const producto = async (nombre) =>
  (await one("select id from menu_items where tenant_id=$1 and nombre=$2", [T, nombre])).id;
const variante = async (item, label) =>
  (await one("select id from menu_variants where menu_item_id=$1 and label=$2", [item, label])).id;

const AMERICAN = await producto("AMERICAN CLICKS");
const CHEESE = await producto("CHEESEBURGER");
const PROMO = await producto("PROMO 2 BURGERS");
const PAPAS = await producto("PAPAS FRITAS");
const CRYSPY = await producto("CRYSPY DOBLE + BONIATOS");

// Recetas FICTICIAS de prueba (no son las del local).
const receta = (item, vari, valores, estado = "activa") =>
  rpc("admin", "stock_guardar_receta", [
    T,
    item,
    vari,
    "fija",
    estado,
    JSON.stringify(valores),
    null,
    null,
    null,
  ]);
const rAmerican = {
  carne: { Simple: 1, Doble: 2, Triple: 3 },
  cheddar: { Simple: 2, Doble: 4, Triple: 6 },
};
for (const label of ["Simple", "Doble", "Triple"]) {
  await receta(AMERICAN, await variante(AMERICAN, label), {
    [carne]: rAmerican.carne[label],
    [pan]: 1,
    [cheddar]: rAmerican.cheddar[label],
    [panceta]: 30,
  });
  // Cheeseburger: sin panceta (0 explícito).
  await receta(CHEESE, await variante(CHEESE, label), {
    [carne]: rAmerican.carne[label],
    [pan]: 1,
    [cheddar]: rAmerican.cheddar[label],
    [panceta]: 0,
  });
}
const varPromoDobles = await variante(PROMO, "2 Dobles");
await rpc("admin", "stock_guardar_receta", [
  T,
  PROMO,
  varPromoDobles,
  "combo",
  "activa",
  "{}",
  2,
  "Doble",
  null,
]);

// Una receta incompleta no se puede activar.
await rechaza(
  receta(CRYSPY, null, { [carne]: 2, [pan]: 1 }),
  /completá: Cheddar, Panceta/,
  "Receta activa con datos faltantes",
);

// Antes de activar no se descuenta nada; activar exige conteo inicial.
const linea = (itemId, nombre, variante, cantidad = 1, extra = {}) => ({
  itemId,
  nombre,
  variante,
  cantidad,
  precio: 1000,
  ...extra,
});
let num = 1;
async function pedido(items, estado = "nuevo", extra = {}) {
  const id = randomUUID();
  await db.query(
    `insert into pedidos(id, tenant_id, num, estado, tipo, nombre, items, origen)
     values ($1, $2, $3, $4, 'takeaway', 'Test', $5, $6)`,
    [id, T, num++, estado, JSON.stringify(items), extra.origen ?? "web"],
  );
  return id;
}
const anterior = await pedido([linea(AMERICAN, "AMERICAN CLICKS", "Doble")]);
assert.equal(await movs(anterior), 0, "Sin activar no hay movimientos");
await rechaza(rpc("admin", "stock_activar", [T]), /conteo inicial/, "Activar exige conteo");

// ── 6. Conteo absoluto, ingreso, unidades ────────────────────
const v0 = Object.fromEntries(
  await Promise.all(
    ["carne", "cheddar", "pan", "panceta"].map(async (k) => [k, (await saldo(k)).v]),
  ),
);
const conteo = (items, op = randomUUID()) =>
  rpc("cocina", "stock_contar", [T, op, JSON.stringify(items), null]);
let r = await conteo([
  { insumo_id: carne, cantidad: 20, version: v0.carne },
  { insumo_id: cheddar, cantidad: 50, version: v0.cheddar },
  { insumo_id: pan, cantidad: 20, version: v0.pan },
  { insumo_id: panceta, cantidad: 1, unidad: "kg", version: v0.panceta },
]);
assert.equal(r.ok, true);
assert.equal((await saldo("panceta")).e, 1000, "1 kg se normaliza a 1000 g");
await rechaza(
  rpc("cajero", "stock_ingresar", [
    T,
    randomUUID(),
    JSON.stringify([{ insumo_id: cheddar, cantidad: 1, unidad: "paquete" }]),
    null,
    null,
  ]),
  /no hay equivalencia configurada para "paquete"/,
  "Sin equivalencia no convierte paquetes",
);
await rpc("admin", "stock_guardar_equivalencia", [T, cheddar, "paquete", 10]);
const opIngreso = randomUUID();
const ingreso = [
  { insumo_id: cheddar, cantidad: 2, unidad: "paquete" },
  { insumo_id: pan, cantidad: 5 },
];
await rpc("cocina", "stock_ingresar", [
  T,
  opIngreso,
  JSON.stringify(ingreso),
  "2026-11-20",
  "Proveedor X",
]);
const repetida = await rpc("cocina", "stock_ingresar", [
  T,
  opIngreso,
  JSON.stringify(ingreso),
  "2026-11-20",
  "Proveedor X",
]);
assert.equal(repetida.repetida, true, "Doble clic en ingreso: una sola carga");
assert.equal((await saldo("cheddar")).e, 70);
assert.equal((await saldo("pan")).e, 25);
// Un ingreso con un renglón inválido no aplica ninguno (transacción completa).
await rechaza(
  rpc("cajero", "stock_ingresar", [
    T,
    randomUUID(),
    JSON.stringify([
      { insumo_id: pan, cantidad: 3 },
      { insumo_id: carne, cantidad: 1, unidad: "caja" },
    ]),
    null,
    null,
  ]),
  /equivalencia/,
);
assert.equal((await saldo("pan")).e, 25, "Fallo en un renglón revierte todo el ingreso");
await rpc("cocina", "stock_merma", [T, randomUUID(), pan, 1, null, "Caído", null]);
assert.equal((await saldo("pan")).e, 24);

await rpc("admin", "stock_activar", [T]);
await db.query("update pedidos set estado = 'en_cocina' where id = $1", [anterior]);
assert.equal(await movs(anterior), 0, "7. Pedidos anteriores a la activación no descuentan");

// ── 1. Doble y varias unidades; sin panceta no consume panceta ─
const p1 = await pedido([
  linea(AMERICAN, "AMERICAN CLICKS", "Doble", 2),
  linea(CHEESE, "CHEESEBURGER", "Doble", 1),
  linea(PAPAS, "PAPAS FRITAS", null, 3),
]);
assert.deepEqual(
  await saldo("carne"),
  { ...(await saldo("carne")), e: 20, c: 6 },
  "Reserva 6 medallones",
);
assert.equal((await saldo("pan")).c, 3, "Un pan por burger");
assert.equal((await saldo("panceta")).c, 60, "Solo las American llevan panceta");
assert.equal((await saldo("cheddar")).c, 12);
await db.query("update pedidos set estado = 'en_cocina' where id = $1", [p1]);
assert.deepEqual(
  [(await saldo("carne")).e, (await saldo("carne")).c],
  [14, 0],
  "Confirmar convierte la reserva en consumo",
);
const movsP1 = await movs(p1);
await db.query("update pedidos set estado = 'listo' where id = $1", [p1]);
await db.query("update pedidos set estado = 'en_cocina' where id = $1", [p1]); // reabrir
await db.query("update pedidos set estado = 'listo' where id = $1", [p1]);
await db.query("update pedidos set estado = 'entregado' where id = $1", [p1]);
await db.query("update pedidos set estado = 'entregado', nombre = 'Otro' where id = $1", [p1]);
assert.equal(await movs(p1), movsP1, "Listo, reabrir y entregar no vuelven a descontar");
assert.equal((await saldo("carne")).e, 14);

// ── 2. Simple/Triple, extras, promo de dos burgers, sin receta ─
const p2 = await pedido([
  linea(AMERICAN, "AMERICAN CLICKS", "Simple"),
  linea(AMERICAN, "AMERICAN CLICKS", "Triple"),
  linea(PROMO, "PROMO 2 BURGERS", "2 Dobles", 1, { obs: "una american y una cheese" }),
  linea(CRYSPY, "CRYSPY DOBLE + BONIATOS", null),
]);
let sp = await one("select * from stock_pedidos where pedido_id = $1", [p2]);
assert.equal(sp.necesario[carne], 4, "Simple (1) + Triple (3); la promo y la Cryspy esperan");
assert.deepEqual(
  sp.pendientes.map((x) => x.motivo),
  ["elegir_combo", "sin_receta"],
  "La promo no se deduce del texto y la Cryspy no consume cero en silencio",
);
assert.equal(sp.revisar.length, 1, "Las observaciones quedan para revisar");
const lineaPromo = sp.pendientes[0].key;
await rechaza(
  rpc("cocina", "stock_resolver_linea", [
    T,
    p2,
    lineaPromo,
    JSON.stringify({ componentes: [{ itemId: AMERICAN, cantidad: 2 }] }),
  ]),
  /permiso/,
  "Cocina no resuelve pedidos",
);
await rpc("cajero", "stock_resolver_linea", [
  T,
  p2,
  lineaPromo,
  JSON.stringify({ componentes: [{ itemId: AMERICAN, cantidad: 1 }] }),
]);
sp = await one("select * from stock_pedidos where pedido_id = $1", [p2]);
assert.equal(sp.pendientes.length, 2, "Elegir 1 de 2 burgers no alcanza");
await rpc("cajero", "stock_resolver_linea", [
  T,
  p2,
  lineaPromo,
  JSON.stringify({
    componentes: [
      { itemId: AMERICAN, cantidad: 1 },
      { itemId: CHEESE, cantidad: 1 },
    ],
    revisado: true,
  }),
]);
sp = await one("select * from stock_pedidos where pedido_id = $1", [p2]);
assert.equal(sp.necesario[carne], 8, "Promo 2 Dobles = 2 + 2 medallones más");
assert.equal(sp.necesario[pan], 4, "Una burger, un pan: 4 burgers");
assert.equal(sp.necesario[panceta], 90, "Simple, Triple y la American de la promo");
assert.equal(sp.revisar.length, 0);
// "Sin cheddar" estructurado en la Simple.
await rpc("cajero", "stock_resolver_linea", [
  T,
  p2,
  `${AMERICAN}|simple#1`,
  JSON.stringify({ ajustes: { [cheddar]: -2 } }),
]);
sp = await one("select * from stock_pedidos where pedido_id = $1", [p2]);
assert.equal(sp.necesario[cheddar], 6 + 4 + 4, "Sin cheddar en la Simple");
const lineaCryspy = sp.pendientes[0].key;
await rpc("cajero", "stock_resolver_linea", [
  T,
  p2,
  lineaCryspy,
  JSON.stringify({ manual: { [carne]: 2, [pan]: 1, [cheddar]: 2, [panceta]: 0 } }),
]);
sp = await one("select * from stock_pedidos where pedido_id = $1", [p2]);
assert.equal(sp.pendientes.length, 0);
assert.equal(Number((await saldo("carne")).c), 10);

// ── 3. Reintentos y repetidos ────────────────────────────────
const movsP2 = await movs(p2);
await db.query("update pedidos set items = items where id = $1", [p2]);
await db.query("update pedidos set estado = estado where id = $1", [p2]);
await assert.rejects(
  db.query(
    "insert into pedidos(id, tenant_id, num, estado, items) values ($1, $2, 999, 'nuevo', '[]')",
    [p2, T],
  ),
  /duplicate key/,
);
assert.equal(await movs(p2), movsP2, "Reintentos y guardados repetidos no duplican");

// ── 5. Edición, rechazo, restauración ────────────────────────
const p5 = await pedido([linea(AMERICAN, "AMERICAN CLICKS", "Doble", 2)]);
const c0 = (await saldo("carne")).c;
await db.query(`update pedidos set items = jsonb_set(items, '{0,cantidad}', '1') where id = $1`, [
  p5,
]);
assert.equal(
  (await saldo("carne")).c,
  c0 - 2,
  "Editar antes de preparar ajusta solo la diferencia",
);
await db.query("update pedidos set estado = 'rechazado' where id = $1", [p5]);
assert.equal((await saldo("carne")).c, c0 - 4, "Rechazar libera");
await db.query("update pedidos set estado = 'rechazado', motivo_rechazo = 'x' where id = $1", [p5]);
assert.equal((await saldo("carne")).c, c0 - 4, "Rechazar dos veces no libera dos veces");
await db.query("update pedidos set estado = 'nuevo' where id = $1", [p5]);
assert.equal((await saldo("carne")).c, c0 - 2, "Restaurar reserva una vez");
await db.query("update pedidos set estado = 'en_cocina' where id = $1", [p5]);
const eAntes = (await saldo("carne")).e;
await db.query(`update pedidos set items = jsonb_set(items, '{0,cantidad}', '3') where id = $1`, [
  p5,
]);
assert.equal(
  (await saldo("carne")).e,
  eAntes - 4,
  "Agregar después de preparar consume la diferencia",
);
await db.query(`update pedidos set items = jsonb_set(items, '{0,cantidad}', '1') where id = $1`, [
  p5,
]);
assert.equal(
  (await saldo("carne")).e,
  eAntes - 4,
  "Quitar después de preparar no devuelve carne cocinada",
);
sp = await one("select * from stock_pedidos where pedido_id = $1", [p5]);
assert.equal(sp.sobrante[carne], 4, "Queda como sobrante a decidir");
const panAntes = (await saldo("pan")).e;
const opDev = randomUUID();
await rpc("cajero", "stock_resolver_sobrante", [T, opDev, p5, pan, "devolver"]);
const devRepetida = await rpc("cajero", "stock_resolver_sobrante", [T, opDev, p5, pan, "devolver"]);
assert.equal(devRepetida.repetida, true, "Devolver dos veces por doble clic: una sola vez");
assert.equal((await saldo("pan")).e, panAntes + 2, "Pan recuperable vuelve al stock");
await rpc("cajero", "stock_resolver_sobrante", [T, randomUUID(), p5, carne, "merma"]);
assert.equal((await saldo("carne")).e, eAntes - 4, "Merma de lo preparado no cambia la existencia");
await rpc("cajero", "stock_resolver_sobrante", [T, randomUUID(), p5, cheddar, "consumido"]);
await rpc("cajero", "stock_resolver_sobrante", [T, randomUUID(), p5, panceta, "consumido"]);
sp = await one("select * from stock_pedidos where pedido_id = $1", [p5]);
assert.deepEqual(sp.sobrante, {}, "Sobrantes resueltos");
await db.query("update pedidos set estado = 'listo' where id = $1", [p5]);
sp = await one("select * from stock_pedidos where pedido_id = $1", [p5]);
assert.deepEqual(sp.sobrante, {}, "Lo resuelto no reaparece al cambiar de estado");

// ── 7. Receta cambiada después de vender ─────────────────────
await rpc("cajero", "stock_ingresar", [
  T,
  randomUUID(),
  JSON.stringify([{ insumo_id: carne, cantidad: 40 }]),
  null,
  null,
]);
const p7a = await pedido([linea(AMERICAN, "AMERICAN CLICKS", "Doble")]);
const antesRec = (
  await one("select version from stock_recetas where menu_item_id=$1 and variante_id=$2", [
    AMERICAN,
    await variante(AMERICAN, "Doble"),
  ])
).version;
await receta(AMERICAN, await variante(AMERICAN, "Doble"), {
  [carne]: 2,
  [pan]: 1,
  [cheddar]: 5,
  [panceta]: 30,
});
const despuesRec = (
  await one("select version from stock_recetas where menu_item_id=$1 and variante_id=$2", [
    AMERICAN,
    await variante(AMERICAN, "Doble"),
  ])
).version;
assert.equal(despuesRec, antesRec + 1, "Cambiar la receta sube la versión");
await db.query("update pedidos set estado = 'en_cocina' where id = $1", [p7a]);
sp = await one("select * from stock_pedidos where pedido_id = $1", [p7a]);
assert.equal(sp.consumido[cheddar], 4, "El pedido conserva la receta con la que se tomó");
const p1Despues = await one("select consumido from stock_pedidos where pedido_id = $1", [p1]);
assert.equal(p1Despues.consumido[cheddar], 12, "El consumo de ayer no se recalcula");
const p7b = await pedido([linea(AMERICAN, "AMERICAN CLICKS", "Doble")]);
assert.equal(
  (await one("select necesario from stock_pedidos where pedido_id = $1", [p7b])).necesario[cheddar],
  5,
);

// ── 6b. Conteo con movimientos en el medio ───────────────────
const vCarne = (await saldo("carne")).v;
await db.query("update pedidos set estado = 'en_cocina' where id = $1", [p7b]); // consume 2 mientras se cuenta
r = await conteo([{ insumo_id: carne, cantidad: 30, version: vCarne }]);
assert.equal(r.ok, false, "Detecta movimientos durante el conteo");
assert.equal(r.conflictos[0].movimientos, -2);
assert.equal((await saldo("carne")).e !== 30, true, "No guardó nada");
await conteo([{ insumo_id: carne, cantidad: 30, version: vCarne, decision: "antes" }]);
assert.equal((await saldo("carne")).e, 28, "Contado antes: se restan los consumos posteriores");
const v2 = (await saldo("carne")).v;
await conteo([{ insumo_id: carne, cantidad: 0, version: v2 }]);
assert.equal((await saldo("carne")).e, 0, "Cero es cero (reemplaza, no suma)");
await conteo([{ insumo_id: carne, cantidad: 25, version: (await saldo("carne")).v }]);
assert.equal((await saldo("carne")).e, 25);

// ── 4. Carrera por la última unidad ──────────────────────────
const comprometido = (await saldo("carne")).c;
await conteo([{ insumo_id: carne, cantidad: comprometido + 1, version: (await saldo("carne")).v }]);
assert.equal((await saldo("carne")).d, 1, "Queda 1 medallón disponible");
const c1 = new pg.Client({ connectionString: urlDe(DB) });
const c2 = new pg.Client({ connectionString: urlDe(DB) });
await c1.connect();
await c2.connect();
const insertar = (c, n) =>
  c.query(
    `insert into pedidos(id, tenant_id, num, estado, tipo, items) values ($1, $2, $3, 'nuevo', 'takeaway', $4)`,
    [randomUUID(), T, n, JSON.stringify([linea(AMERICAN, "AMERICAN CLICKS", "Simple")])],
  );
await c1.query("begin");
await c2.query("begin");
await insertar(c1, 5001);
const segundo = insertar(c2, 5002).then(
  () => "ok",
  (e) => e.message,
);
await new Promise((res) => setTimeout(res, 300));
await c1.query("commit");
const resultado = await segundo;
await c2.query("rollback").catch(() => {});
assert.match(resultado, /STOCK_INSUFICIENTE: No alcanza el stock: Carne \(faltan 1 medallon\)/);
assert.equal((await saldo("carne")).d, 0, "Sin sobreventa: uno entró y el otro no");
assert.equal(
  Number((await one("select count(*) n from pedidos where num = 5002")).n),
  0,
  "El pedido rechazado no quedó",
);
await c1.end();
await c2.end();

// Lo ya preparado o vendido afuera no se frena: deja la diferencia a la vista.
const externo = await pedido([linea(AMERICAN, "AMERICAN CLICKS", "Simple")], "entregado", {
  origen: "whatsapp",
});
assert.equal((await saldo("carne")).d, -1, "Venta ya entregada se registra aunque falte stock");
assert.equal(await movs(externo), 4);

// ── 8. Vendido por fuera (sin pedido) y receta "igual a" ─────
await conteo(
  await Promise.all(
    ["carne", "cheddar", "pan", "panceta"].map(async (k) => ({
      insumo_id: insumos[k],
      cantidad: 500,
      version: (await saldo(k)).v,
    })),
  ),
);
const antesFuera = { carne: (await saldo("carne")).e, pan: (await saldo("pan")).e };
const pedidosAntes = Number((await one("select count(*) n from pedidos")).n);
const opFuera = randomUUID();
const ventaFuera = [
  { itemId: AMERICAN, variante: "Doble", cantidad: 3 },
  { itemId: PAPAS, variante: null, cantidad: 2 },
];
const rFuera = await rpc("cajero", "stock_venta_externa", [
  T,
  opFuera,
  JSON.stringify(ventaFuera),
  null,
  "Feria",
]);
assert.equal(rFuera.insumos[carne], 6, "3 American Doble = 6 medallones");
assert.equal((await saldo("carne")).e, antesFuera.carne - 6);
assert.equal(
  (await saldo("pan")).e,
  antesFuera.pan - 3,
  "Un pan por burger; las papas no usan pan",
);
assert.equal(
  Number((await one("select count(*) n from pedidos")).n),
  pedidosAntes,
  "No crea pedidos",
);
const repFuera = await rpc("cajero", "stock_venta_externa", [
  T,
  opFuera,
  JSON.stringify(ventaFuera),
  null,
  "Feria",
]);
assert.equal(repFuera.repetida, true, "Doble clic: se descuenta una sola vez");
assert.equal((await saldo("carne")).e, antesFuera.carne - 6);
await rechaza(
  rpc("cajero", "stock_venta_externa", [
    T,
    randomUUID(),
    JSON.stringify([{ itemId: CRYSPY, cantidad: 1 }]),
    null,
    null,
  ]),
  /Sin receta activa: CRYSPY DOBLE/,
  "Sin receta no descuenta en silencio",
);
await rechaza(
  rpc("cocina", "stock_venta_externa", [T, randomUUID(), JSON.stringify(ventaFuera), null, null]),
  /permiso/,
  "Cocina no carga ventas",
);
const movFuera = await one(
  "select motivo, nota, pedido_id from stock_movimientos where operacion_id = $1 limit 1",
  [opFuera],
);
assert.deepEqual(
  [movFuera.motivo, movFuera.nota, movFuera.pedido_id],
  ["vendido por fuera", "Feria", null],
);
// Receta "igual a": una promo de precio consume lo mismo que la burger que vende.
const promoPrecio = await one(
  "insert into menu_items(tenant_id, nombre, categoria, activo) values ($1, 'PROMO TEST', 'Hamburguesas', true) returning id",
  [T],
);
const varPromo = await one(
  "insert into menu_variants(tenant_id, menu_item_id, label, precio, orden) values ($1, $2, 'Cheeseburger Doble', 1000, 0) returning id",
  [T, promoPrecio.id],
);
await rechaza(
  rpc("admin", "stock_guardar_receta", [
    T,
    promoPrecio.id,
    varPromo.id,
    "igual",
    "activa",
    "{}",
    null,
    null,
    null,
    null,
    null,
  ]),
  /a qué burger/,
);
await rpc("admin", "stock_guardar_receta", [
  T,
  promoPrecio.id,
  varPromo.id,
  "igual",
  "activa",
  "{}",
  null,
  null,
  null,
  CHEESE,
  "Doble",
]);
const pIgual = await pedido([linea(promoPrecio.id, "PROMO TEST", "Cheeseburger Doble", 2)]);
sp = await one("select * from stock_pedidos where pedido_id = $1", [pIgual]);
assert.deepEqual(
  [sp.necesario[carne], sp.necesario[pan], sp.necesario[panceta] ?? 0, sp.pendientes.length],
  [4, 2, 0, 0],
  "2 promo = 2 Cheeseburger Doble (sin panceta)",
);
// Si la burger de referencia no tiene receta activa, queda pendiente (no consume cero).
await receta(
  CHEESE,
  await variante(CHEESE, "Triple"),
  { [carne]: 3, [pan]: 1, [cheddar]: 6, [panceta]: 0 },
  "borrador",
);
await rpc("admin", "stock_guardar_receta", [
  T,
  promoPrecio.id,
  varPromo.id,
  "igual",
  "activa",
  "{}",
  null,
  null,
  null,
  CHEESE,
  "Triple",
]);
const pIgual2 = await pedido([linea(promoPrecio.id, "PROMO TEST", "Cheeseburger Doble", 1)]);
sp = await one("select * from stock_pedidos where pedido_id = $1", [pIgual2]);
assert.equal(sp.pendientes[0]?.motivo, "componente_sin_receta");

// Promo Semana de la Hamburguesa (0028): cada opción descuenta como su burger.
const SEMANA = await producto("SEMANA DE LA HAMBURGUESA");
const pSemana = await pedido([
  linea(SEMANA, "SEMANA DE LA HAMBURGUESA", "Cheeseburger Doble", 1),
  linea(SEMANA, "SEMANA DE LA HAMBURGUESA", "Cuarto Simple", 1),
]);
sp = await one("select * from stock_pedidos where pedido_id = $1", [pSemana]);
assert.equal(sp.necesario[carne], 2, "Cheeseburger Doble = 2 medallones");
assert.deepEqual(
  sp.pendientes.map((x) => [x.variante, x.motivo]),
  [["Cuarto Simple", "componente_sin_receta"]],
  "Cuarto sin receta activa: queda pendiente, no consume cero",
);

// ── 9. Permisos y escritura directa ──────────────────────────
await rechaza(
  como("anon", (c) => c.query("select * from stock_insumos")),
  /permission denied/,
  "Visitante no lee stock",
);
await rechaza(
  como("anon", (c) =>
    c.query("insert into pedidos(tenant_id, num, items) values ($1, 7777, '[]')", [T]),
  ),
  /row-level security|permission denied/,
  "Visitante no inserta pedidos directo",
);
await rechaza(
  como("anon", (c) => c.query("select public.crear_pedido($1, 'takeaway', 'x', '[]')", [T])),
  /permission denied/,
  "Visitante no usa la RPC vieja",
);
await rechaza(rpc("anon", "stock_activar", [T]), /permission denied/);
await rechaza(
  rpc("ajeno", "stock_ingresar", [
    T,
    randomUUID(),
    JSON.stringify([{ insumo_id: pan, cantidad: 1 }]),
    null,
    null,
  ]),
  /permiso/,
  "Usuario de otro local no opera",
);
await rechaza(
  como("admin", (c) =>
    c.query(
      "insert into stock_movimientos(tenant_id, insumo_id, tipo, existencia_final, comprometido_final, version) values ($1,$2,'ingreso',1,0,1)",
      [T, pan],
    ),
  ),
  /permission denied/,
  "Ni el admin escribe movimientos directo",
);
await rechaza(
  como("admin", (c) => c.query("update stock_insumos set existencia = 999")),
  /permission denied/,
);
await rechaza(
  como("admin", (c) => c.query("delete from stock_movimientos")),
  /permission denied/,
);
await rechaza(
  rpc("cocina", "stock_guardar_receta", [
    T,
    PAPAS,
    null,
    "sin_insumos",
    "activa",
    "{}",
    null,
    null,
    null,
  ]),
  /permiso/,
);
await rechaza(rpc("cajero", "stock_activar", [T]), /permiso/);
const visibles = await como("cocina", (c) => c.query("select count(*) n from stock_movimientos"));
assert.ok(Number(visibles.rows[0].n) > 0, "El personal lee el historial");
// El personal sigue con sus permisos de pedidos de siempre (cocina no edita pedidos).
await como("cocina", (c) => c.query("update pedidos set nombre = 'x' where id = $1", [p7b]));
assert.notEqual((await one("select nombre from pedidos where id = $1", [p7b])).nombre, "x");

// Borrar pedidos (admin o retención): libera reservas, no devuelve consumos.
const reservado = await pedido([linea(AMERICAN, "AMERICAN CLICKS", "Doble")]);
const cAntes = (await saldo("carne")).c;
const eAntesBorrar = (await saldo("carne")).e;
await db.query("delete from pedidos where id in ($1, $2)", [reservado, p1]);
assert.equal((await saldo("carne")).c, cAntes - 2, "Borrar un pedido reservado libera");
assert.equal((await saldo("carne")).e, eAntesBorrar, "Borrar un pedido consumido no devuelve");
assert.ok((await movs(p1)) > 0, "La auditoría sobrevive al borrado");

// Pausar libera reservas abiertas.
await rpc("admin", "stock_pausar", [T]);
assert.equal((await saldo("carne")).c, 0);

await db.end();
const fin = new pg.Client({ connectionString: URL_BASE });
await fin.connect();
await fin.query(`drop database if exists ${DB} with (force)`);
await fin.end();
console.log("check-stock-db: ok (Postgres real, todas las migraciones aplicadas)");
