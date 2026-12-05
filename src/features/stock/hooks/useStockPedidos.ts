"use client";

import { useEffect, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/services/supabase/client";
import type { StockPedido } from "../stock";
import { fetchStockPedidos, mapStockPedido } from "../stock.client";

/**
 * Estado de stock de los pedidos que muestra la caja. Solo lectura: lo calcula
 * la base. Se actualiza por Realtime y, si falla, queda lo último leído.
 */
export function useStockPedidos(tenantId: string, pedidoIds: string[]) {
  const [porPedido, setPorPedido] = useState<Record<string, StockPedido>>({});
  const clave = useMemo(() => [...pedidoIds].sort().join(","), [pedidoIds]);

  useEffect(() => {
    let activo = true;
    const ids = clave ? clave.split(",") : [];
    fetchStockPedidos(tenantId, ids)
      .then((lista) => {
        if (activo) setPorPedido(Object.fromEntries(lista.map((sp) => [sp.pedidoId, sp])));
      })
      .catch(() => {
        /* Sin la migración 0027 o sin conexión: la caja sigue igual, sin avisos de stock. */
      });
    return () => {
      activo = false;
    };
  }, [tenantId, clave]);

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      .channel(`stock-pedidos-${tenantId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "stock_pedidos",
          filter: `tenant_id=eq.${tenantId}`,
        },
        (payload) => {
          const row = payload.new as Record<string, unknown> | null;
          if (!row || !row.pedido_id) return;
          const sp = mapStockPedido(row);
          setPorPedido((prev) => ({ ...prev, [sp.pedidoId]: sp }));
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [tenantId]);

  return porPedido;
}
