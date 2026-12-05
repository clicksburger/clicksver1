"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus, ShoppingBag } from "lucide-react";
import { Button } from "@/components/ui";
import { Sk } from "@/components/ui/Skeleton";
import { formatCantidad, type Receta } from "../stock";
import {
  fetchProductosCarta,
  fetchRecetas,
  registrarVentaExterna,
  type ProductoCarta,
} from "../stock.client";
import type { StockData } from "./StockPanel";
import { nuevaOperacion } from "./CampoCantidad";

const hoy = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });

interface Opcion {
  key: string;
  producto: ProductoCarta;
  variante: string | null;
  insumos: Record<string, number> | null; // null: sin receta activa
}

/** Lo que usa una unidad según su receta activa (mismo criterio que la base). */
function composicion(
  recetas: Receta[],
  productos: ProductoCarta[],
  itemId: string | null,
  variante: string | null,
  nivel = 0,
): Record<string, number> | null {
  if (!itemId || nivel > 3) return null;
  const prod = productos.find((p) => p.id === itemId);
  const varId = variante
    ? prod?.variantes.find((v) => v.label.toLowerCase() === variante.toLowerCase())?.id
    : null;
  const r = recetas.find(
    (x) =>
      x.menuItemId === itemId &&
      x.estado === "activa" &&
      (variante ? x.varianteId === varId : x.varianteId === null),
  );
  if (!r || r.tipo === "combo") return null;
  if (r.tipo === "sin_insumos") return {};
  if (r.tipo === "igual")
    return composicion(recetas, productos, r.igualItemId, r.igualVariante, nivel + 1);
  return Object.fromEntries(Object.entries(r.insumos).filter(([, v]) => (v ?? 0) > 0)) as Record<
    string,
    number
  >;
}

/**
 * Vendido por fuera: ventas que no pasaron por el sistema. Descuenta los
 * insumos según las recetas, sin crear pedido ni venta en la caja.
 */
export function VentaExternaForm({
  tenantId,
  data,
  onListo,
}: {
  tenantId: string;
  data: StockData;
  onListo: (mensaje: string) => void;
}) {
  const [productos, setProductos] = useState<ProductoCarta[] | null>(null);
  const [recetas, setRecetas] = useState<Receta[]>([]);
  const [cant, setCant] = useState<Record<string, number>>({});
  const [fecha, setFecha] = useState(hoy);
  const [nota, setNota] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const operacion = useRef(nuevaOperacion());

  useEffect(() => {
    Promise.all([fetchProductosCarta(tenantId), fetchRecetas(tenantId)])
      .then(([p, r]) => {
        setProductos(p.filter((x) => x.activo));
        setRecetas(r);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "No se pudo cargar la carta."));
  }, [tenantId]);

  const opciones: Opcion[] = useMemo(
    () =>
      (productos ?? []).flatMap((p) =>
        (p.variantes.length ? p.variantes.map((v) => v.label) : [null]).map((variante) => ({
          key: `${p.id}|${variante ?? ""}`,
          producto: p,
          variante,
          insumos: composicion(recetas, productos ?? [], p.id, variante),
        })),
      ),
    [productos, recetas],
  );
  // Las promos combinadas (2 burgers) no van acá: se carga cada burger por separado.
  const usables = opciones.filter((o) => o.insumos !== null);
  const sinReceta = opciones.filter((o) => o.insumos === null);
  const elegidas = usables.filter((o) => (cant[o.key] ?? 0) > 0);

  const total = elegidas.reduce<Record<string, number>>((acc, o) => {
    for (const [id, q] of Object.entries(o.insumos ?? {}))
      acc[id] = (acc[id] ?? 0) + q * (cant[o.key] ?? 0);
    return acc;
  }, {});
  const porId = new Map(data.insumos.map((i) => [i.id, i]));

  const guardar = async () => {
    if (!elegidas.length) return setError("Sumá al menos un producto.");
    setGuardando(true);
    setError(null);
    try {
      await registrarVentaExterna(
        tenantId,
        operacion.current,
        elegidas.map((o) => ({
          itemId: o.producto.id,
          variante: o.variante,
          cantidad: cant[o.key] ?? 0,
        })),
        fecha || null,
        nota.trim() || null,
      );
      operacion.current = nuevaOperacion();
      onListo(
        `Vendido por fuera: ${elegidas.map((o) => `${cant[o.key]} × ${o.producto.nombre}${o.variante ? ` ${o.variante}` : ""}`).join(", ")}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setGuardando(false);
    }
  };

  if (!productos)
    return (
      <div className="space-y-2">
        {[0, 1, 2, 3].map((i) => (
          <Sk key={i} className="h-12 rounded-xl" />
        ))}
      </div>
    );

  const grupos = usables.reduce<Record<string, Opcion[]>>((acc, o) => {
    (acc[o.producto.categoria] ??= []).push(o);
    return acc;
  }, {});

  return (
    <div className="stk-form">
      <p className="stk-intro">
        Para lo que se vendió <b>sin cargar en el sistema</b> (en el local o por WhatsApp).
        Descuenta los insumos según las recetas. No crea pedido ni suma a la caja: si querés que
        cuente como venta, cargalo en Caja → Cargar pedido → &quot;Ya se preparó y entregó&quot;.
      </p>
      {!data.config.activoDesde && (
        <p className="stk-error">El stock todavía no está activo: esto se habilita al activarlo.</p>
      )}
      {Object.entries(grupos).map(([categoria, lista]) => (
        <section key={categoria} className="stk-recetas">
          <h2>{categoria}</h2>
          <ul>
            {lista.map((o) => {
              const n = cant[o.key] ?? 0;
              return (
                <li key={o.key} className="stk-receta-fila">
                  <span className="stk-receta-nombre">
                    {o.producto.nombre}
                    {o.variante ? ` · ${o.variante}` : ""}
                  </span>
                  <span className="flex items-center gap-2">
                    <button
                      type="button"
                      className="stk-contador"
                      aria-label={`Restar ${o.producto.nombre} ${o.variante ?? ""}`}
                      disabled={!n}
                      onClick={() => setCant((c) => ({ ...c, [o.key]: Math.max(0, n - 1) }))}
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <b className="w-7 text-center text-lg">{n}</b>
                    <button
                      type="button"
                      className="stk-contador"
                      aria-label={`Sumar ${o.producto.nombre} ${o.variante ?? ""}`}
                      onClick={() => setCant((c) => ({ ...c, [o.key]: n + 1 }))}
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {sinReceta.length > 0 && (
        <p className="text-xs text-muted">
          No aparecen porque no tienen receta activa:{" "}
          {sinReceta
            .map((o) => `${o.producto.nombre}${o.variante ? ` ${o.variante}` : ""}`)
            .join(", ")}
          .
        </p>
      )}
      <div className="stk-campos stk-campos-2">
        <label className="stk-campo">
          <span>Fecha</span>
          <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} max={hoy()} />
        </label>
        <label className="stk-campo">
          <span>Nota (opcional)</span>
          <input
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            maxLength={200}
            placeholder="Ej.: pedidos del sábado sin cargar"
          />
        </label>
      </div>
      {elegidas.length > 0 && (
        <p className="stk-banner">
          Se descuenta:{" "}
          {Object.entries(total)
            .map(
              ([id, q]) =>
                `${porId.get(id)?.nombre ?? "Insumo"} ${formatCantidad(q, porId.get(id)?.unidad)}`,
            )
            .join(", ") || "nada de los insumos controlados"}
        </p>
      )}
      {error && (
        <p role="alert" className="stk-error">
          {error}
        </p>
      )}
      <Button
        size="lg"
        className="stk-submit"
        loading={guardando}
        disabled={guardando || !elegidas.length || !data.config.activoDesde}
        onClick={() => void guardar()}
      >
        <ShoppingBag className="h-5 w-5" /> Descontar lo vendido
      </Button>
    </div>
  );
}
