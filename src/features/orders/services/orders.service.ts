import { createSupabaseBrowserClient } from "@/services/supabase/client";
import { mapPedido } from "../mappers";
import type { Database } from "@/types/db.types";
import type { Pedido } from "@/types/domain";
import { esErrorDeStock, mensajeStock } from "@/features/stock/stock";

type PedidoUpdate = Database["public"]["Tables"]["pedidos"]["Update"];

/**
 * Ventana (en horas) de pedidos ENTREGADOS o RECHAZADOS que cargan las boards.
 * Los pedidos activos se cargan siempre; los cerrados solo dentro de esta
 * ventana móvil para que el historial no crezca sin techo en memoria/red.
 * Los datos no se borran: los viejos siguen en la base.
 */
const VENTANA_ENTREGADOS_HORAS = 24;

// Los pedidos públicos entran solo por /api/checkout (validación en servidor).
// La RPC crear_pedido quedó cerrada para visitantes en la migración 0027.

// ── Staff: leer / actualizar (requiere membership) ──
// Rechazar es un cambio de estado (updatePedido), nunca un DELETE.
export async function fetchPedidos(tenantId: string): Promise<Pedido[]> {
  const supabase = createSupabaseBrowserClient();
  const desde = new Date(Date.now() - VENTANA_ENTREGADOS_HORAS * 3600000).toISOString();
  const { data, error } = await supabase
    .from("pedidos")
    .select("*")
    .eq("tenant_id", tenantId)
    // Activos siempre + entregados / rechazados de las últimas 24h.
    .or(`estado.not.in.(entregado,rechazado),creado_en.gte.${desde}`)
    .order("num", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map(mapPedido);
}

export async function updatePedido(id: string, patch: PedidoUpdate): Promise<void> {
  const supabase = createSupabaseBrowserClient();
  const { error } = await supabase.from("pedidos").update(patch).eq("id", id);
  // El stock se controla en la base: si un cambio no entra (ej. restaurar sin
  // stock), el error llega acá y se muestra sin el código técnico.
  if (error)
    throw new Error(esErrorDeStock(error.message) ? mensajeStock(error.message) : error.message);
}

export async function clearPedidos(tenantId: string): Promise<void> {
  const supabase = createSupabaseBrowserClient();
  const { error } = await supabase.from("pedidos").delete().eq("tenant_id", tenantId);
  if (error) throw new Error(error.message);
}
