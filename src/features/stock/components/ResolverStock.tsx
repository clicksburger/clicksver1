"use client";

import { useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Button, Modal } from "@/components/ui";
import { useSession } from "@/contexts/SessionContext";
import type { Pedido } from "@/types/domain";
import {
  formatCantidad,
  leerCantidad,
  MOTIVO_PENDIENTE,
  unidadLabel,
  type Insumo,
  type LineaPendiente,
  type LineaRevisar,
  type Receta,
  type StockPedido,
} from "../stock";
import {
  fetchInsumos,
  fetchProductosCarta,
  fetchRecetas,
  resolverLinea,
  resolverSobrante,
  type ProductoCarta,
} from "../stock.client";
import { nuevaOperacion } from "./CampoCantidad";
import "./stock.css";

interface Catalogo {
  insumos: Insumo[];
  productos: ProductoCarta[];
  recetas: Receta[];
}

/** Elegir las burgers de una promo (estructurado: nunca se lee el texto). */
function ElegirCombo({
  linea,
  catalogo,
  onGuardar,
}: {
  linea: LineaPendiente;
  catalogo: Catalogo;
  onGuardar: (componentes: { itemId: string; cantidad: number }[]) => Promise<void>;
}) {
  const requiere = Number(linea.requiere ?? 0);
  const tamaño = (linea.comboVariante ?? "").toLowerCase();
  // Burgers con receta activa en ese tamaño.
  const opciones = catalogo.productos.filter((p) =>
    p.variantes.some(
      (v) =>
        v.label.toLowerCase() === tamaño &&
        catalogo.recetas.some(
          (r) =>
            r.menuItemId === p.id &&
            r.varianteId === v.id &&
            r.estado === "activa" &&
            r.tipo === "fija",
        ),
    ),
  );
  const [cant, setCant] = useState<Record<string, number>>({});
  const total = Object.values(cant).reduce((a, b) => a + b, 0);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm">
        Elegí {requiere}{" "}
        {linea.comboVariante ? `burgers ${linea.comboVariante.toLowerCase()}s` : "burgers"} ({total}
        /{requiere}).
      </p>
      {opciones.length === 0 && (
        <p className="text-sm text-primary">
          No hay burgers {linea.comboVariante} con receta activa. Activalas en Stock → Recetas.
        </p>
      )}
      <ul className="flex flex-col gap-1">
        {opciones.map((p) => (
          <li
            key={p.id}
            className="flex items-center justify-between gap-2 rounded-lg bg-surface2 px-3 py-2"
          >
            <span className="text-sm font-bold">{p.nombre}</span>
            <span className="flex items-center gap-2">
              <button
                type="button"
                aria-label={`Quitar ${p.nombre}`}
                className="rounded-md bg-surface3 p-2"
                disabled={!cant[p.id]}
                onClick={() => setCant((c) => ({ ...c, [p.id]: Math.max(0, (c[p.id] ?? 0) - 1) }))}
              >
                <Minus className="h-4 w-4" />
              </button>
              <b className="w-5 text-center">{cant[p.id] ?? 0}</b>
              <button
                type="button"
                aria-label={`Sumar ${p.nombre}`}
                className="rounded-md bg-surface3 p-2"
                disabled={total >= requiere}
                onClick={() => setCant((c) => ({ ...c, [p.id]: (c[p.id] ?? 0) + 1 }))}
              >
                <Plus className="h-4 w-4" />
              </button>
            </span>
          </li>
        ))}
      </ul>
      <Button
        size="sm"
        disabled={total !== requiere}
        onClick={() =>
          void onGuardar(
            Object.entries(cant)
              .filter(([, n]) => n > 0)
              .map(([itemId, cantidad]) => ({ itemId, cantidad })),
          )
        }
      >
        Guardar elección
      </Button>
    </div>
  );
}

/** Cantidades por insumo (manual para toda la línea, o ajustes +/−). */
function Cantidades({
  insumos,
  modo,
  onGuardar,
}: {
  insumos: Insumo[];
  modo: "manual" | "ajustes";
  onGuardar: (valores: Record<string, number>) => Promise<void>;
}) {
  const [v, setV] = useState<Record<string, string>>({});
  const leidos = insumos.map((i) => ({ i, n: leerCantidad(v[i.id] ?? "") }));
  const invalido = leidos.some(
    ({ n }) => n != null && (Number.isNaN(n) || (modo === "manual" && n < 0)),
  );
  const faltan = modo === "manual" && leidos.some(({ n }) => n == null);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted">
        {modo === "manual"
          ? "Cuánto usó toda esta línea. Completá los cuatro (0 si no lleva)."
          : "Solo lo que cambia: negativo para lo que no lleva (ej. sin cheddar: −2), positivo para lo extra."}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {insumos.map((i) => (
          <label key={i.id} className="flex flex-col gap-1 text-xs font-bold">
            {i.nombre} ({unidadLabel(i.unidad)})
            <input
              inputMode="decimal"
              value={v[i.id] ?? ""}
              placeholder={modo === "manual" ? "Falta" : "Sin cambio"}
              onChange={(e) => setV((p) => ({ ...p, [i.id]: e.target.value }))}
              className="rounded-lg border border-border bg-surface2 px-3 py-2 text-base"
            />
          </label>
        ))}
      </div>
      <Button
        size="sm"
        disabled={invalido || faltan}
        onClick={() =>
          void onGuardar(
            Object.fromEntries(
              leidos.filter(({ n }) => n != null).map(({ i, n }) => [i.id, n as number]),
            ),
          )
        }
      >
        Guardar
      </Button>
    </div>
  );
}

export function ResolverStock({
  pedido,
  stock,
  onClose,
}: {
  pedido: Pedido | null;
  stock: StockPedido | undefined;
  onClose: () => void;
}) {
  const session = useSession();
  const [catalogo, setCatalogo] = useState<Catalogo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pedido) return;
    Promise.all([
      fetchInsumos(pedido.tenantId),
      fetchProductosCarta(pedido.tenantId),
      fetchRecetas(pedido.tenantId),
    ])
      .then(([insumos, productos, recetas]) =>
        setCatalogo({ insumos: insumos.filter((i) => i.activo), productos, recetas }),
      )
      .catch((e) => setError(e instanceof Error ? e.message : "No se pudo cargar el stock."));
  }, [pedido]);

  // Mismo id si se reintenta la misma decisión: no se aplica dos veces.
  const operaciones = useRef<Record<string, string>>({});
  const opDe = (k: string) => (operaciones.current[k] ??= nuevaOperacion());

  if (!pedido) return null;
  const correr = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setAbierto(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setBusy(false);
    }
  };
  const guardar = (linea: string, res: Parameters<typeof resolverLinea>[3]) =>
    correr(() => resolverLinea(pedido.tenantId, pedido.id, linea, res));
  const nombre = (l: { nombre: string; variante: string | null }) =>
    `${l.nombre}${l.variante ? ` · ${l.variante}` : ""}`;
  const insumoPorId = new Map((catalogo?.insumos ?? []).map((i) => [i.id, i]));
  const sobrantes = Object.entries(stock?.sobrante ?? {});
  const nada = stock && !stock.pendientes.length && !stock.revisar.length && !sobrantes.length;

  return (
    <Modal open={!!pedido} onClose={onClose} title={`Stock del pedido #${pedido.num}`}>
      <fieldset disabled={busy} className="flex flex-col gap-4">
        {!stock && <p className="text-sm text-muted">Este pedido no lleva control de stock.</p>}
        {nada && (
          <p className="text-sm text-success">
            Todo resuelto: el stock de este pedido está contabilizado.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm font-bold text-danger">
            {error}
          </p>
        )}
        {!catalogo && stock && !nada && <p className="text-sm text-muted">Cargando…</p>}

        {catalogo &&
          stock?.pendientes.map((l: LineaPendiente) => (
            <section key={l.key} className="rounded-xl border border-primary p-3">
              <p className="font-bold">
                {l.cantidad} × {nombre(l)}
              </p>
              <p className="text-xs text-primary">
                {MOTIVO_PENDIENTE[l.motivo] ?? l.motivo}. Todavía no descuenta.
              </p>
              {l.motivo === "elegir_combo" || l.motivo === "componente_sin_receta" ? (
                <div className="mt-2">
                  <ElegirCombo
                    linea={l}
                    catalogo={catalogo}
                    onGuardar={(componentes) =>
                      guardar(l.key, { ...stock.resoluciones[l.key], componentes })
                    }
                  />
                </div>
              ) : abierto === l.key ? (
                <div className="mt-2">
                  <Cantidades
                    insumos={catalogo.insumos}
                    modo="manual"
                    onGuardar={(manual) => guardar(l.key, { manual })}
                  />
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setAbierto(l.key)}>
                    Cargar lo que usó
                  </Button>
                  {session.rol === "admin" && (
                    <span className="self-center text-xs text-muted">
                      o creá su receta en Stock → Recetas.
                    </span>
                  )}
                </div>
              )}
            </section>
          ))}

        {catalogo &&
          stock?.revisar.map((l: LineaRevisar) => (
            <section key={`rev-${l.key}`} className="rounded-xl border border-border p-3">
              <p className="font-bold">{nombre(l)}</p>
              <p className="text-sm">
                Observación: <i>&ldquo;{l.obs}&rdquo;</i>
              </p>
              <p className="text-xs text-muted">
                Se descontó la receta normal. ¿Cambia algo del stock?
              </p>
              {abierto === `rev-${l.key}` ? (
                <div className="mt-2">
                  <Cantidades
                    insumos={catalogo.insumos}
                    modo="ajustes"
                    onGuardar={(ajustes) =>
                      guardar(l.key, { ...stock.resoluciones[l.key], ajustes, revisado: true })
                    }
                  />
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      void guardar(l.key, { ...stock.resoluciones[l.key], revisado: true })
                    }
                  >
                    No cambia el stock
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setAbierto(`rev-${l.key}`)}>
                    Sí: sin / extra…
                  </Button>
                </div>
              )}
            </section>
          ))}

        {catalogo && sobrantes.length > 0 && (
          <section className="rounded-xl border border-border p-3">
            <p className="font-bold">Se quitó algo después de prepararlo</p>
            <p className="text-xs text-muted">Lo cocinado no vuelve solo al stock. ¿Qué pasó?</p>
            <ul className="mt-2 flex flex-col gap-2">
              {sobrantes.map(([id, q]) => {
                const ins = insumoPorId.get(id);
                return (
                  <li key={id} className="flex flex-col gap-1">
                    <span className="text-sm font-bold">
                      {ins?.nombre ?? "Insumo"}: {formatCantidad(q, ins?.unidad)}
                    </span>
                    <span className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          void correr(() =>
                            resolverSobrante(
                              pedido.tenantId,
                              opDe(`${id}c`),
                              pedido.id,
                              id,
                              "consumido",
                            ),
                          )
                        }
                      >
                        Se usó igual
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          void correr(() =>
                            resolverSobrante(
                              pedido.tenantId,
                              opDe(`${id}m`),
                              pedido.id,
                              id,
                              "merma",
                            ),
                          )
                        }
                      >
                        Se tiró (merma)
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          void correr(() =>
                            resolverSobrante(
                              pedido.tenantId,
                              opDe(`${id}d`),
                              pedido.id,
                              id,
                              "devolver",
                            ),
                          )
                        }
                      >
                        Vuelve al stock (no se usó)
                      </Button>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </fieldset>
    </Modal>
  );
}
