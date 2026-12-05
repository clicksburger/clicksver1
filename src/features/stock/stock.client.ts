import { createSupabaseBrowserClient } from "@/services/supabase/client";
import type { Json } from "@/types/db.types";
import {
  mensajeStock,
  type Equivalencia,
  type Insumo,
  type Movimiento,
  type Receta,
  type ResolucionLinea,
  type StockConfig,
  type StockPedido,
  type TipoReceta,
  type UnidadBase,
} from "./stock";

/** Lecturas con RLS (solo personal). Todas las escrituras van por funciones de la base. */
const db = () => createSupabaseBrowserClient();
const n = (v: unknown) => (v == null ? 0 : Number(v));

function falla(error: { message: string } | null): never | void {
  if (error) throw new Error(mensajeStock(error.message));
}

export async function fetchInsumos(tenantId: string): Promise<Insumo[]> {
  const { data, error } = await db()
    .from("stock_insumos")
    .select("*")
    .eq("tenant_id", tenantId)
    .order("orden");
  falla(error);
  return (data ?? []).map((r) => ({
    id: r.id,
    clave: r.clave,
    nombre: r.nombre,
    unidad: r.unidad as UnidadBase,
    minimo: r.minimo == null ? null : Number(r.minimo),
    existencia: n(r.existencia),
    comprometido: n(r.comprometido),
    disponible: n(r.existencia) - n(r.comprometido),
    version: n(r.version),
    contadoEn: r.contado_en,
    activo: r.activo,
    orden: r.orden,
  }));
}

export async function fetchEquivalencias(tenantId: string): Promise<Equivalencia[]> {
  const { data, error } = await db()
    .from("stock_equivalencias")
    .select("*")
    .eq("tenant_id", tenantId);
  falla(error);
  return (data ?? []).map((r) => ({
    id: r.id,
    insumoId: r.insumo_id,
    unidad: r.unidad,
    factor: Number(r.factor),
  }));
}

export async function fetchConfig(tenantId: string): Promise<StockConfig> {
  const { data, error } = await db()
    .from("stock_config")
    .select("*")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  falla(error);
  return {
    activoDesde: data?.activo_desde ?? null,
    bloquearSinStock: data?.bloquear_sin_stock ?? true,
  };
}

export async function fetchMovimientos(tenantId: string, limite = 150): Promise<Movimiento[]> {
  const { data, error } = await db()
    .from("stock_movimientos")
    .select("*")
    .eq("tenant_id", tenantId)
    .order("id", { ascending: false })
    .limit(limite);
  falla(error);
  return (data ?? []).map((r) => ({
    id: r.id,
    insumoId: r.insumo_id,
    tipo: r.tipo as Movimiento["tipo"],
    deltaExistencia: n(r.delta_existencia),
    deltaComprometido: n(r.delta_comprometido),
    existenciaFinal: n(r.existencia_final),
    comprometidoFinal: n(r.comprometido_final),
    cantidadCargada: r.cantidad_cargada == null ? null : Number(r.cantidad_cargada),
    unidadCargada: r.unidad_cargada,
    pedidoNum: r.pedido_num,
    motivo: r.motivo,
    nota: r.nota,
    fecha: r.fecha,
    usuarioEmail: r.usuario_email,
    creadoEn: r.creado_en,
  }));
}

export async function fetchRecetas(tenantId: string): Promise<Receta[]> {
  const supabase = db();
  const [{ data: recetas, error }, { data: filas, error: e2 }] = await Promise.all([
    supabase.from("stock_recetas").select("*").eq("tenant_id", tenantId),
    supabase.from("stock_receta_insumos").select("*"),
  ]);
  falla(error ?? e2);
  return (recetas ?? []).map((r) => ({
    id: r.id,
    menuItemId: r.menu_item_id,
    varianteId: r.variante_id,
    tipo: r.tipo as TipoReceta,
    estado: r.estado as Receta["estado"],
    comboCantidad: r.combo_cantidad,
    comboVariante: r.combo_variante,
    igualItemId: r.igual_item_id,
    igualVariante: r.igual_variante,
    version: r.version,
    nota: r.nota,
    insumos: Object.fromEntries(
      (filas ?? [])
        .filter((f) => f.receta_id === r.id)
        .map((f) => [f.insumo_id, f.cantidad == null ? null : Number(f.cantidad)]),
    ),
  }));
}

export function mapStockPedido(r: Record<string, unknown>): StockPedido {
  return {
    pedidoId: r.pedido_id as string,
    pedidoNum: (r.pedido_num as number | null) ?? null,
    estado: r.estado as string,
    necesario: (r.necesario as Record<string, number>) ?? {},
    reservado: (r.reservado as Record<string, number>) ?? {},
    consumido: (r.consumido as Record<string, number>) ?? {},
    sobrante: (r.sobrante as Record<string, number>) ?? {},
    pendientes: (r.pendientes as StockPedido["pendientes"]) ?? [],
    revisar: (r.revisar as StockPedido["revisar"]) ?? [],
    resoluciones: (r.resoluciones as StockPedido["resoluciones"]) ?? {},
  };
}

export async function fetchStockPedidos(
  tenantId: string,
  pedidoIds: string[],
): Promise<StockPedido[]> {
  if (!pedidoIds.length) return [];
  const { data, error } = await db()
    .from("stock_pedidos")
    .select("*")
    .eq("tenant_id", tenantId)
    .in("pedido_id", pedidoIds);
  falla(error);
  return (data ?? []).map((r) => mapStockPedido(r as unknown as Record<string, unknown>));
}

// ── Operaciones (cada una con un id propio: un doble clic no duplica) ──
export interface CargaInsumo {
  insumo_id: string;
  cantidad: number;
  unidad?: string;
}

export async function ingresarMercaderia(
  tenantId: string,
  operacion: string,
  items: CargaInsumo[],
  fecha: string | null,
  nota: string | null,
) {
  const { data, error } = await db().rpc("stock_ingresar", {
    p_tenant: tenantId,
    p_operacion: operacion,
    p_items: items as unknown as Json,
    p_fecha: fecha,
    p_nota: nota,
  });
  falla(error);
  return data as { ok: boolean; repetida?: boolean };
}

export async function registrarMerma(
  tenantId: string,
  operacion: string,
  insumoId: string,
  cantidad: number,
  unidad: string,
  motivo: string,
  nota: string | null,
) {
  const { error } = await db().rpc("stock_merma", {
    p_tenant: tenantId,
    p_operacion: operacion,
    p_insumo: insumoId,
    p_cantidad: cantidad,
    p_unidad: unidad,
    p_motivo: motivo,
    p_nota: nota,
  });
  falla(error);
}

export interface ItemConteo extends CargaInsumo {
  version: number;
  decision?: "incluye" | "antes";
}

export interface ConflictoConteo {
  insumo_id: string;
  nombre: string;
  unidad: string;
  version: number;
  contado: number;
  movimientos: number;
  existencia: number;
  detalle: { tipo: string; delta: number; pedido: number | null; hora: string }[];
}

export type ResultadoConteo =
  | { ok: true; insumos: number; repetida?: boolean }
  | { ok: false; conflictos: ConflictoConteo[] };

export async function guardarConteo(
  tenantId: string,
  operacion: string,
  items: ItemConteo[],
  nota: string | null,
): Promise<ResultadoConteo> {
  const { data, error } = await db().rpc("stock_contar", {
    p_tenant: tenantId,
    p_operacion: operacion,
    p_items: items as unknown as Json,
    p_nota: nota,
  });
  falla(error);
  return data as unknown as ResultadoConteo;
}

export async function resolverLinea(
  tenantId: string,
  pedidoId: string,
  linea: string,
  resolucion: ResolucionLinea | null,
) {
  const { error } = await db().rpc("stock_resolver_linea", {
    p_tenant: tenantId,
    p_pedido: pedidoId,
    p_linea: linea,
    p_resolucion: resolucion as unknown as Json,
  });
  falla(error);
}

export async function resolverSobrante(
  tenantId: string,
  operacion: string,
  pedidoId: string,
  insumoId: string,
  decision: "consumido" | "merma" | "devolver",
) {
  const { error } = await db().rpc("stock_resolver_sobrante", {
    p_tenant: tenantId,
    p_operacion: operacion,
    p_pedido: pedidoId,
    p_insumo: insumoId,
    p_decision: decision,
  });
  falla(error);
}

// ── Configuración (admin) ────────────────────────────────────
export async function guardarInsumo(
  tenantId: string,
  insumo: Pick<Insumo, "id" | "nombre" | "unidad" | "minimo" | "activo">,
) {
  const { error } = await db().rpc("stock_guardar_insumo", {
    p_tenant: tenantId,
    p_insumo: insumo.id,
    p_nombre: insumo.nombre,
    p_unidad: insumo.unidad,
    p_minimo: insumo.minimo as number,
    p_activo: insumo.activo,
  });
  falla(error);
}

export async function guardarEquivalencia(
  tenantId: string,
  insumoId: string,
  unidad: string,
  factor: number | null,
) {
  const { error } = await db().rpc("stock_guardar_equivalencia", {
    p_tenant: tenantId,
    p_insumo: insumoId,
    p_unidad: unidad,
    p_factor: factor as number,
  });
  falla(error);
}

export async function guardarReceta(
  tenantId: string,
  receta: {
    menuItemId: string;
    varianteId: string | null;
    tipo: TipoReceta;
    estado: "borrador" | "activa";
    insumos: Record<string, number | null>;
    comboCantidad: number | null;
    comboVariante: string | null;
    igualItemId?: string | null;
    igualVariante?: string | null;
    nota: string | null;
  },
) {
  const { error } = await db().rpc("stock_guardar_receta", {
    p_tenant: tenantId,
    p_menu_item: receta.menuItemId,
    p_variante: receta.varianteId as string,
    p_tipo: receta.tipo,
    p_estado: receta.estado,
    p_insumos: receta.insumos as unknown as Json,
    p_combo_cantidad: receta.comboCantidad as number,
    p_combo_variante: receta.comboVariante as string,
    p_nota: receta.nota as string,
    p_igual_item: (receta.igualItemId ?? null) as string,
    p_igual_variante: (receta.igualVariante ?? null) as string,
  });
  falla(error);
}

/** Lo vendido por fuera del sistema: descuenta según recetas, sin crear pedido. */
export interface LineaVentaExterna {
  itemId: string;
  variante: string | null;
  cantidad: number;
}

export async function registrarVentaExterna(
  tenantId: string,
  operacion: string,
  items: LineaVentaExterna[],
  fecha: string | null,
  nota: string | null,
) {
  const { data, error } = await db().rpc("stock_venta_externa", {
    p_tenant: tenantId,
    p_operacion: operacion,
    p_items: items as unknown as Json,
    p_fecha: fecha,
    p_nota: nota,
  });
  falla(error);
  return data as { ok: boolean; repetida?: boolean; insumos: Record<string, number> };
}

export async function configurarBloqueo(tenantId: string, bloquear: boolean) {
  const { error } = await db().rpc("stock_configurar", {
    p_tenant: tenantId,
    p_bloquear: bloquear,
  });
  falla(error);
}

export async function activarStock(tenantId: string) {
  const { error } = await db().rpc("stock_activar", { p_tenant: tenantId });
  falla(error);
}

export async function pausarStock(tenantId: string) {
  const { error } = await db().rpc("stock_pausar", { p_tenant: tenantId });
  falla(error);
}

/** Productos y presentaciones de la carta, para las recetas. */
export interface ProductoCarta {
  id: string;
  nombre: string;
  categoria: string;
  activo: boolean;
  variantes: { id: string; label: string }[];
}

export async function fetchProductosCarta(tenantId: string): Promise<ProductoCarta[]> {
  const supabase = db();
  const [{ data: items, error }, { data: vars, error: e2 }] = await Promise.all([
    supabase
      .from("menu_items")
      .select("id, nombre, categoria, activo, orden")
      .eq("tenant_id", tenantId)
      .order("orden"),
    supabase
      .from("menu_variants")
      .select("id, menu_item_id, label, orden")
      .eq("tenant_id", tenantId)
      .order("orden"),
  ]);
  falla(error ?? e2);
  return (items ?? []).map((i) => ({
    id: i.id,
    nombre: i.nombre,
    categoria: i.categoria,
    activo: i.activo,
    variantes: (vars ?? [])
      .filter((v) => v.menu_item_id === i.id)
      .map((v) => ({ id: v.id, label: v.label })),
  }));
}
