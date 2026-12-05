"use client";

import { useRef, useState } from "react";
import { PackagePlus } from "lucide-react";
import { Button } from "@/components/ui";
import { formatCantidad, leerCantidad } from "../stock";
import { ingresarMercaderia } from "../stock.client";
import type { StockData } from "./StockPanel";
import { CampoCantidad, nuevaOperacion } from "./CampoCantidad";

const hoy = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });

/** Ingresó mercadería: varios insumos en una sola carga. */
export function IngresoForm({
  tenantId,
  data,
  onListo,
}: {
  tenantId: string;
  data: StockData;
  onListo: (mensaje: string) => void;
}) {
  const insumos = data.insumos.filter((i) => i.activo);
  const [valores, setValores] = useState<Record<string, string>>({});
  const [unidades, setUnidades] = useState<Record<string, string>>({});
  const [fecha, setFecha] = useState(hoy);
  const [nota, setNota] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const operacion = useRef(nuevaOperacion());

  const cargas = insumos
    .map((i) => ({
      insumo: i,
      cantidad: leerCantidad(valores[i.id] ?? ""),
      unidad: unidades[i.id] ?? i.unidad,
    }))
    .filter((c) => c.cantidad != null);
  const invalidas = cargas.some((c) => Number.isNaN(c.cantidad) || (c.cantidad ?? 0) <= 0);

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cargas.length) return setError("Escribí la cantidad de al menos un insumo.");
    if (invalidas) return setError("Las cantidades que ingresan tienen que ser mayores a cero.");
    setGuardando(true);
    setError(null);
    try {
      await ingresarMercaderia(
        tenantId,
        operacion.current,
        cargas.map((c) => ({
          insumo_id: c.insumo.id,
          cantidad: c.cantidad as number,
          unidad: c.unidad,
        })),
        fecha || null,
        nota.trim() || null,
      );
      operacion.current = nuevaOperacion();
      onListo(
        `Ingreso guardado: ${cargas.map((c) => `${c.insumo.nombre} ${formatCantidad(c.cantidad as number, c.unidad)}`).join(", ")}.`,
      );
    } catch (err) {
      // El mismo id de operación se reusa al reintentar: no se duplica.
      setError(err instanceof Error ? err.message : "No se pudo guardar el ingreso.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <form onSubmit={guardar} className="stk-form">
      <p className="stk-intro">
        Escribí solo lo que llegó. Lo que dejes vacío no se toca. Se suma a lo que ya había.
      </p>
      <div className="stk-campos">
        {insumos.map((i) => (
          <CampoCantidad
            key={i.id}
            insumo={i}
            equivalencias={data.equivalencias}
            valor={valores[i.id] ?? ""}
            unidad={unidades[i.id] ?? i.unidad}
            onValor={(v) => setValores((prev) => ({ ...prev, [i.id]: v }))}
            onUnidad={(u) => setUnidades((prev) => ({ ...prev, [i.id]: u }))}
            placeholder="No llegó"
          />
        ))}
      </div>
      <div className="stk-campos stk-campos-2">
        <label className="stk-campo">
          <span>Fecha</span>
          <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} max={hoy()} />
        </label>
        <label className="stk-campo">
          <span>Proveedor o nota (opcional)</span>
          <input
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            maxLength={200}
            placeholder="Ej.: Frigorífico, remito 123"
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="stk-error">
          {error}
        </p>
      )}
      <Button
        type="submit"
        size="lg"
        loading={guardando}
        disabled={guardando || !cargas.length}
        className="stk-submit"
      >
        <PackagePlus className="h-5 w-5" /> Guardar ingreso
      </Button>
    </form>
  );
}
