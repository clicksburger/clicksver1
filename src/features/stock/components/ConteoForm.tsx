"use client";

import { useEffect, useMemo, useState } from "react";
import { ClipboardCheck, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  aUnidadBase,
  formatCantidad,
  leerCantidad,
  TIPO_MOVIMIENTO_LABEL,
  type TipoMovimiento,
} from "../stock";
import { guardarConteo, type ConflictoConteo } from "../stock.client";
import type { StockData } from "./StockPanel";
import { CampoCantidad, nuevaOperacion } from "./CampoCantidad";

/**
 * Borrador del conteo: se guarda en el dispositivo mientras se escribe, así un
 * error, una recarga o quedarse sin conexión no pierden lo contado. Guarda
 * también la "versión" de cada insumo al empezar: si mientras se cuenta entra
 * un consumo o un ingreso, la base lo detecta y pide decidir.
 */
interface Borrador {
  operacion: string;
  iniciado: string;
  versiones: Record<string, number>;
  valores: Record<string, string>;
  unidades: Record<string, string>;
  nota: string;
}

const claveBorrador = (tenantId: string) => `clicks:stock-conteo:${tenantId}`;

function leerBorrador(tenantId: string): Borrador | null {
  try {
    const raw = localStorage.getItem(claveBorrador(tenantId));
    return raw ? (JSON.parse(raw) as Borrador) : null;
  } catch {
    return null;
  }
}

function escribirBorrador(tenantId: string, b: Borrador | null) {
  try {
    if (b) localStorage.setItem(claveBorrador(tenantId), JSON.stringify(b));
    else localStorage.removeItem(claveBorrador(tenantId));
  } catch {
    /* Sin almacenamiento: el borrador vive solo en memoria. */
  }
}

export function ConteoForm({
  tenantId,
  data,
  onListo,
}: {
  tenantId: string;
  data: StockData;
  onListo: (mensaje: string) => void;
}) {
  const insumos = data.insumos.filter((i) => i.activo);
  const nuevo = (): Borrador => ({
    operacion: nuevaOperacion(),
    iniciado: new Date().toISOString(),
    versiones: Object.fromEntries(insumos.map((i) => [i.id, i.version])),
    valores: {},
    unidades: {},
    nota: "",
  });
  const [b, setB] = useState<Borrador | null>(null);
  const [paso, setPaso] = useState<"contar" | "revisar">("contar");
  const [conflictos, setConflictos] = useState<ConflictoConteo[] | null>(null);
  const [decisiones, setDecisiones] = useState<Record<string, "incluye" | "antes">>({});
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  // Retoma un conteo a medio hacer en este dispositivo.
  useEffect(() => {
    setB(leerBorrador(tenantId) ?? nuevo());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId]);
  useEffect(() => {
    if (b) escribirBorrador(tenantId, b);
  }, [tenantId, b]);

  const filas = useMemo(
    () =>
      insumos.map((i) => {
        const texto = b?.valores[i.id] ?? "";
        const unidad = b?.unidades[i.id] ?? i.unidad;
        const cantidad = leerCantidad(texto);
        const valida = cantidad != null && !Number.isNaN(cantidad) && cantidad >= 0;
        const base = valida ? aUnidadBase(i, cantidad, unidad, data.equivalencias) : null;
        return {
          insumo: i,
          texto,
          unidad,
          cantidad,
          valida,
          base,
          diferencia: base == null ? null : base - i.existencia,
        };
      }),
    [insumos, b, data.equivalencias],
  );
  if (!b) return null;

  const contadas = filas.filter((f) => f.cantidad != null);
  const invalidas = contadas.filter((f) => !f.valida || f.base == null);
  const cambiar = (patch: Partial<Borrador>) =>
    setB((prev) => (prev ? { ...prev, ...patch } : prev));

  const enviar = async (conDecisiones: boolean) => {
    setGuardando(true);
    setError(null);
    try {
      const res = await guardarConteo(
        tenantId,
        b.operacion,
        contadas.map((f) => ({
          insumo_id: f.insumo.id,
          cantidad: f.cantidad as number,
          unidad: f.unidad,
          version: b.versiones[f.insumo.id] ?? f.insumo.version,
          ...(conDecisiones && decisiones[f.insumo.id]
            ? { decision: decisiones[f.insumo.id] }
            : {}),
        })),
        b.nota.trim() || null,
      );
      if (!res.ok) {
        setConflictos(res.conflictos);
        setDecisiones({});
        return;
      }
      escribirBorrador(tenantId, null);
      onListo(
        `Conteo guardado (${contadas.length} ${contadas.length === 1 ? "insumo" : "insumos"}).`,
      );
    } catch (err) {
      // El borrador sigue guardado: se puede reintentar sin perder nada.
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo guardar el conteo. Lo contado sigue guardado acá.",
      );
    } finally {
      setGuardando(false);
    }
  };

  if (conflictos)
    return (
      <div className="stk-form">
        <div className="stk-banner">
          <p>
            Mientras contabas hubo movimientos. Para cada insumo, elegí qué refleja tu conteo. No se
            guardó nada todavía.
          </p>
        </div>
        {conflictos.map((c) => {
          const despues = c.contado + c.movimientos;
          return (
            <fieldset key={c.insumo_id} className="stk-conflicto">
              <legend>{c.nombre}</legend>
              <p className="text-sm text-muted">
                Movimientos desde que empezaste: <b>{formatCantidad(c.movimientos, c.unidad)}</b> (
                {c.detalle
                  .map(
                    (d) =>
                      `${TIPO_MOVIMIENTO_LABEL[d.tipo as TipoMovimiento] ?? d.tipo}${d.pedido ? ` #${d.pedido}` : ""} ${formatCantidad(d.delta)}`,
                  )
                  .join(", ")}
                )
              </p>
              <label>
                <input
                  type="radio"
                  name={`dec-${c.insumo_id}`}
                  checked={decisiones[c.insumo_id] === "incluye"}
                  onChange={() => setDecisiones((d) => ({ ...d, [c.insumo_id]: "incluye" }))}
                />
                Lo conté después de esos movimientos: queda{" "}
                <b>{formatCantidad(c.contado, c.unidad)}</b>
              </label>
              <label>
                <input
                  type="radio"
                  name={`dec-${c.insumo_id}`}
                  checked={decisiones[c.insumo_id] === "antes"}
                  onChange={() => setDecisiones((d) => ({ ...d, [c.insumo_id]: "antes" }))}
                />
                Lo conté antes: queda <b>{formatCantidad(despues, c.unidad)}</b> (lo contado
                {c.movimientos < 0 ? " menos lo consumido" : " más lo que entró"})
              </label>
            </fieldset>
          );
        })}
        {error && (
          <p role="alert" className="stk-error">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <Button variant="ghost" onClick={() => setConflictos(null)}>
            Volver al conteo
          </Button>
          <Button
            size="lg"
            loading={guardando}
            disabled={guardando || conflictos.some((c) => !decisiones[c.insumo_id])}
            onClick={() => void enviar(true)}
          >
            <ClipboardCheck className="h-5 w-5" /> Guardar conteo
          </Button>
        </div>
      </div>
    );

  return (
    <div className="stk-form">
      <p className="stk-intro">
        Escribí cuánto hay <b>físicamente</b>, incluido lo ya separado para pedidos que todavía no
        entraron a cocina (eso sigue en &quot;En pedidos&quot; y se descuenta aparte). El conteo{" "}
        <b>reemplaza</b> lo registrado; no se suma. Vacío = no lo contaste; 0 = no queda nada.
      </p>
      <p className="text-xs text-muted">
        Conteo empezado{" "}
        {new Date(b.iniciado).toLocaleString("es-AR", {
          hour: "2-digit",
          minute: "2-digit",
          day: "2-digit",
          month: "2-digit",
        })}
        . Se guarda en este dispositivo mientras escribís.{" "}
        <button
          type="button"
          className="underline"
          onClick={() => {
            setB(nuevo());
            setPaso("contar");
          }}
        >
          <RotateCcw className="inline h-3 w-3" /> Empezar de nuevo
        </button>
      </p>

      {paso === "contar" ? (
        <>
          <div className="stk-campos">
            {filas.map((f) => (
              <CampoCantidad
                key={f.insumo.id}
                insumo={f.insumo}
                equivalencias={data.equivalencias}
                valor={f.texto}
                unidad={f.unidad}
                onValor={(v) => cambiar({ valores: { ...b.valores, [f.insumo.id]: v } })}
                onUnidad={(u) => cambiar({ unidades: { ...b.unidades, [f.insumo.id]: u } })}
                placeholder="Sin contar"
                ayuda={<>Registrado: {formatCantidad(f.insumo.existencia, f.insumo.unidad)}</>}
              />
            ))}
          </div>
          <label className="stk-campo max-w-xl">
            <span>Nota (opcional)</span>
            <input
              value={b.nota}
              onChange={(e) => cambiar({ nota: e.target.value })}
              maxLength={200}
            />
          </label>
          {invalidas.length > 0 && (
            <p className="stk-error">Revisá: {invalidas.map((f) => f.insumo.nombre).join(", ")}.</p>
          )}
          <Button
            size="lg"
            className="stk-submit"
            disabled={!contadas.length || invalidas.length > 0}
            onClick={() => setPaso("revisar")}
          >
            Revisar diferencias
          </Button>
        </>
      ) : (
        <>
          <table className="stk-tabla">
            <thead>
              <tr>
                <th>Insumo</th>
                <th>Registrado</th>
                <th>Contado</th>
                <th>Diferencia</th>
              </tr>
            </thead>
            <tbody>
              {contadas.map((f) => (
                <tr key={f.insumo.id}>
                  <td>{f.insumo.nombre}</td>
                  <td>{formatCantidad(f.insumo.existencia, f.insumo.unidad)}</td>
                  <td>{formatCantidad(f.base as number, f.insumo.unidad)}</td>
                  <td
                    className={cn(
                      "font-bold",
                      f.diferencia === 0
                        ? "text-muted"
                        : (f.diferencia ?? 0) > 0
                          ? "text-success"
                          : "text-danger",
                    )}
                  >
                    {f.diferencia === 0
                      ? "Igual"
                      : `${(f.diferencia ?? 0) > 0 ? "+" : ""}${formatCantidad(f.diferencia as number, f.insumo.unidad)} (${(f.diferencia ?? 0) > 0 ? "sobra" : "falta"})`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filas.length > contadas.length && (
            <p className="text-sm text-muted">
              Sin contar (no cambian):{" "}
              {filas
                .filter((f) => f.cantidad == null)
                .map((f) => f.insumo.nombre)
                .join(", ")}
              .
            </p>
          )}
          {error && (
            <p role="alert" className="stk-error">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <Button variant="ghost" onClick={() => setPaso("contar")}>
              Corregir
            </Button>
            <Button
              size="lg"
              loading={guardando}
              disabled={guardando}
              onClick={() => void enviar(false)}
            >
              <ClipboardCheck className="h-5 w-5" /> Guardar conteo
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
