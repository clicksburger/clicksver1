"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui";
import { Sk } from "@/components/ui/Skeleton";
import { cn } from "@/lib/cn";
import {
  formatCantidad,
  TIPO_MOVIMIENTO_LABEL,
  type Insumo,
  type Movimiento,
  type TipoMovimiento,
} from "../stock";
import { fetchMovimientos } from "../stock.client";

const FILTROS: { key: "todos" | TipoMovimiento | "pedidos"; label: string }[] = [
  { key: "todos", label: "Todo" },
  { key: "ingreso", label: "Ingresos" },
  { key: "conteo", label: "Conteos" },
  { key: "merma", label: "Mermas" },
  { key: "pedidos", label: "Pedidos" },
];

const hora = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Cambio que se lee: para pedidos importa la reserva; para el resto, la existencia. */
function cambio(m: Movimiento, unidad: string) {
  const delta = m.deltaExistencia !== 0 ? m.deltaExistencia : m.deltaComprometido;
  const signo = delta > 0 ? "+" : "";
  if (m.tipo === "reserva" || m.tipo === "liberacion")
    return `${signo}${formatCantidad(m.deltaComprometido, unidad)} en pedidos`;
  if (m.tipo === "merma" && m.deltaExistencia === 0 && m.cantidadCargada != null)
    return `${formatCantidad(m.cantidadCargada, unidad)} (ya consumido)`;
  return `${signo}${formatCantidad(delta, unidad)}`;
}

export function HistorialStock({ tenantId, insumos }: { tenantId: string; insumos: Insumo[] }) {
  const [movs, setMovs] = useState<Movimiento[] | null>(null);
  const [filtro, setFiltro] = useState<(typeof FILTROS)[number]["key"]>("todos");
  const [error, setError] = useState<string | null>(null);
  const porId = new Map(insumos.map((i) => [i.id, i]));

  const cargar = async () => {
    setError(null);
    try {
      setMovs(await fetchMovimientos(tenantId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar el historial.");
    }
  };
  useEffect(() => {
    void cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId]);

  const visibles = (movs ?? []).filter((m) =>
    filtro === "todos"
      ? true
      : filtro === "pedidos"
        ? ["reserva", "liberacion", "consumo", "devolucion"].includes(m.tipo)
        : m.tipo === filtro,
  );

  return (
    <div className="stk-form">
      <div className="flex flex-wrap items-center gap-2">
        <div className="stk-chips" role="group" aria-label="Filtrar historial">
          {FILTROS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filtro === f.key}
              onClick={() => setFiltro(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <Button variant="ghost" size="sm" onClick={() => void cargar()} className="ml-auto">
          <RefreshCw className="h-4 w-4" /> Actualizar
        </Button>
      </div>
      {error && <p className="stk-error">{error}</p>}
      {!movs ? (
        <div className="space-y-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <Sk key={i} className="h-14 rounded-xl" />
          ))}
        </div>
      ) : visibles.length === 0 ? (
        <p className="ops-empty">Todavía no hay movimientos.</p>
      ) : (
        <ol className="stk-historial">
          {visibles.map((m) => {
            const ins = porId.get(m.insumoId);
            const unidad = ins?.unidad ?? "";
            return (
              <li key={m.id} className={cn(`is-${m.tipo}`)}>
                <div>
                  <b>{TIPO_MOVIMIENTO_LABEL[m.tipo]}</b> · {ins?.nombre ?? "Insumo"}
                  {m.pedidoNum != null && <span className="stk-pedido">Pedido #{m.pedidoNum}</span>}
                  <p className="text-xs text-muted">
                    {hora(m.creadoEn)}
                    {m.usuarioEmail
                      ? ` · ${m.usuarioEmail}`
                      : m.pedidoNum != null
                        ? " · automático"
                        : ""}
                    {m.motivo ? ` · ${m.motivo}` : ""}
                    {m.nota ? ` · ${m.nota}` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <b
                    className={cn(
                      m.deltaExistencia < 0
                        ? "text-danger"
                        : m.deltaExistencia > 0
                          ? "text-success"
                          : "",
                    )}
                  >
                    {cambio(m, unidad)}
                  </b>
                  <p className="text-xs text-muted">
                    Queda {formatCantidad(m.existenciaFinal, unidad)}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
