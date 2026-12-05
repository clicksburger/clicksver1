"use client";

import { useState } from "react";
import { Pause, Play, Plus, X } from "lucide-react";
import { Button } from "@/components/ui";
import { leerCantidad, UNIDADES, unidadLabel, type Insumo } from "../stock";
import {
  activarStock,
  configurarBloqueo,
  guardarEquivalencia,
  guardarInsumo,
  pausarStock,
} from "../stock.client";
import type { StockData } from "./StockPanel";

function FilaInsumo({
  tenantId,
  insumo,
  data,
}: {
  tenantId: string;
  insumo: Insumo;
  data: StockData;
}) {
  const [unidad, setUnidad] = useState(insumo.unidad);
  const [minimo, setMinimo] = useState(insumo.minimo == null ? "" : String(insumo.minimo));
  const [eqUnidad, setEqUnidad] = useState("");
  const [eqFactor, setEqFactor] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const equivalencias = data.equivalencias.filter((e) => e.insumoId === insumo.id);

  const correr = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      await data.recargar();
      setMsg({ ok: true, texto: ok });
    } catch (err) {
      setMsg({ ok: false, texto: err instanceof Error ? err.message : "No se pudo guardar." });
    } finally {
      setBusy(false);
    }
  };

  const min = leerCantidad(minimo);
  return (
    <section className="stk-ajuste">
      <h3>{insumo.nombre}</h3>
      <div className="stk-campos stk-campos-2">
        <label className="stk-campo">
          <span>Unidad en que se cuenta</span>
          <select value={unidad} onChange={(e) => setUnidad(e.target.value as Insumo["unidad"])}>
            {UNIDADES.map((u) => (
              <option key={u} value={u}>
                {unidadLabel(u)}
              </option>
            ))}
          </select>
        </label>
        <label className="stk-campo">
          <span>Mínimo (aviso de &quot;Bajo&quot;)</span>
          <input
            inputMode="decimal"
            value={minimo}
            placeholder="Sin mínimo"
            onChange={(e) => setMinimo(e.target.value)}
          />
        </label>
      </div>
      <Button
        size="sm"
        disabled={busy || (min != null && (Number.isNaN(min) || min < 0))}
        onClick={() =>
          void correr(
            () =>
              guardarInsumo(tenantId, {
                id: insumo.id,
                nombre: insumo.nombre,
                unidad,
                minimo: min,
                activo: insumo.activo,
              }),
            "Guardado.",
          )
        }
      >
        Guardar
      </Button>
      <div className="mt-3">
        <p className="text-sm font-bold">Equivalencias</p>
        <p className="text-xs text-muted">
          {insumo.unidad === "g"
            ? "kg se convierte solo. "
            : insumo.unidad === "ml"
              ? "l se convierte solo. "
              : ""}
          Para cargar en paquetes, cajas u otra unidad, indicá cuántos {unidadLabel(insumo.unidad)}{" "}
          trae cada una.
        </p>
        <ul className="mt-1 text-sm">
          {equivalencias.map((e) => (
            <li key={e.id} className="flex items-center gap-2">
              1 {e.unidad} = {e.factor} {unidadLabel(insumo.unidad, e.factor)}
              <button
                type="button"
                aria-label={`Quitar ${e.unidad}`}
                onClick={() =>
                  void correr(
                    () => guardarEquivalencia(tenantId, insumo.id, e.unidad, null),
                    "Equivalencia quitada.",
                  )
                }
              >
                <X className="h-4 w-4 text-danger" />
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="stk-campo w-32">
            <span>Unidad</span>
            <input
              value={eqUnidad}
              onChange={(e) => setEqUnidad(e.target.value)}
              placeholder="paquete"
            />
          </label>
          <label className="stk-campo w-32">
            <span>Trae</span>
            <input
              inputMode="decimal"
              value={eqFactor}
              onChange={(e) => setEqFactor(e.target.value)}
              placeholder="10"
            />
          </label>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || !eqUnidad.trim() || !((leerCantidad(eqFactor) ?? 0) > 0)}
            onClick={() =>
              void correr(async () => {
                await guardarEquivalencia(tenantId, insumo.id, eqUnidad, leerCantidad(eqFactor));
                setEqUnidad("");
                setEqFactor("");
              }, "Equivalencia guardada.")
            }
          >
            <Plus className="h-4 w-4" /> Agregar
          </Button>
        </div>
      </div>
      {msg && <p className={msg.ok ? "mt-2 text-sm text-success" : "stk-error"}>{msg.texto}</p>}
    </section>
  );
}

export function AjustesStock({ tenantId, data }: { tenantId: string; data: StockData }) {
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const sinContar = data.insumos.filter((i) => i.activo && !i.contadoEn);

  const correr = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      await data.recargar();
      setMsg({ ok: true, texto: ok });
    } catch (err) {
      setMsg({ ok: false, texto: err instanceof Error ? err.message : "No se pudo completar." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stk-form">
      <section className="stk-ajuste">
        <h3>Descuento automático</h3>
        {data.config.activoDesde ? (
          <>
            <p className="text-sm">
              Activo: cada pedido reserva sus insumos al entrar y los consume al pasar a cocina.
            </p>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    "¿Pausar el stock? Se liberan las reservas abiertas y los pedidos de ahora en más no descuentan hasta reactivarlo.",
                  )
                )
                  void correr(() => pausarStock(tenantId), "Stock pausado.");
              }}
            >
              <Pause className="h-4 w-4" /> Pausar
            </Button>
          </>
        ) : (
          <>
            <p className="text-sm">
              Al activarlo, los pedidos que entren <b>desde ese momento</b> reservan y consumen
              insumos. Los anteriores no se descuentan (ya están incluidos en el conteo inicial).
            </p>
            {sinContar.length > 0 && (
              <p className="text-sm text-primary">
                Falta el conteo inicial de: {sinContar.map((i) => i.nombre).join(", ")}.
              </p>
            )}
            <Button
              disabled={busy || sinContar.length > 0}
              onClick={() => void correr(() => activarStock(tenantId), "Stock activado.")}
            >
              <Play className="h-4 w-4" /> Activar descuento
            </Button>
          </>
        )}
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={data.config.bloquearSinStock}
            disabled={busy}
            onChange={(e) =>
              void correr(() => configurarBloqueo(tenantId, e.target.checked), "Guardado.")
            }
          />
          <span>
            <b>No aceptar pedidos si no alcanza el stock.</b> El cliente ve que falta y el pedido no
            entra. Si lo apagás, el pedido entra igual y el disponible queda en negativo.
          </span>
        </label>
        {msg && <p className={msg.ok ? "text-sm text-success" : "stk-error"}>{msg.texto}</p>}
      </section>
      {data.insumos.map((i) => (
        <FilaInsumo key={i.id} tenantId={tenantId} insumo={i} data={data} />
      ))}
    </div>
  );
}
