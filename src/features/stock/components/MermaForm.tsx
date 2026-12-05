"use client";

import { useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { formatCantidad, leerCantidad } from "../stock";
import { registrarMerma } from "../stock.client";
import type { StockData } from "./StockPanel";
import { CampoCantidad, nuevaOperacion } from "./CampoCantidad";

const MOTIVOS = ["Quemado", "Caído", "Vencido", "Mal estado"];

export function MermaForm({
  tenantId,
  data,
  onListo,
}: {
  tenantId: string;
  data: StockData;
  onListo: (mensaje: string) => void;
}) {
  const insumos = data.insumos.filter((i) => i.activo);
  const [insumoId, setInsumoId] = useState(insumos[0]?.id ?? "");
  const insumo = insumos.find((i) => i.id === insumoId);
  const [valor, setValor] = useState("");
  const [unidad, setUnidad] = useState(insumo?.unidad ?? "");
  const [motivo, setMotivo] = useState("");
  const [otro, setOtro] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const operacion = useRef(nuevaOperacion());

  const cantidad = leerCantidad(valor);
  const motivoFinal = motivo === "Otro" ? otro.trim() : motivo;

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!insumo) return;
    if (cantidad == null || Number.isNaN(cantidad) || cantidad <= 0)
      return setError("Escribí cuánto se perdió (mayor a cero).");
    if (!motivoFinal) return setError("Elegí el motivo.");
    setGuardando(true);
    setError(null);
    try {
      await registrarMerma(
        tenantId,
        operacion.current,
        insumo.id,
        cantidad,
        unidad || insumo.unidad,
        motivoFinal,
        null,
      );
      operacion.current = nuevaOperacion();
      onListo(
        `Merma registrada: ${insumo.nombre} ${formatCantidad(cantidad, unidad || insumo.unidad)} (${motivoFinal}).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo registrar la merma.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <form onSubmit={guardar} className="stk-form">
      <fieldset className="stk-chips">
        <legend>¿Qué se perdió?</legend>
        {insumos.map((i) => (
          <button
            key={i.id}
            type="button"
            aria-pressed={i.id === insumoId}
            onClick={() => {
              setInsumoId(i.id);
              setUnidad(i.unidad);
            }}
          >
            {i.nombre}
          </button>
        ))}
      </fieldset>
      {insumo && (
        <div className="stk-campos">
          <CampoCantidad
            insumo={insumo}
            equivalencias={data.equivalencias}
            valor={valor}
            unidad={unidad || insumo.unidad}
            onValor={setValor}
            onUnidad={setUnidad}
            etiqueta="Cantidad"
            placeholder="0"
          />
        </div>
      )}
      <fieldset className="stk-chips">
        <legend>Motivo</legend>
        {[...MOTIVOS, "Otro"].map((m) => (
          <button key={m} type="button" aria-pressed={motivo === m} onClick={() => setMotivo(m)}>
            {m}
          </button>
        ))}
      </fieldset>
      {motivo === "Otro" && (
        <label className={cn("stk-campo", "max-w-md")}>
          <span>¿Qué pasó?</span>
          <input value={otro} onChange={(e) => setOtro(e.target.value)} maxLength={80} autoFocus />
        </label>
      )}
      {error && (
        <p role="alert" className="stk-error">
          {error}
        </p>
      )}
      <Button
        type="submit"
        size="lg"
        variant="danger"
        loading={guardando}
        disabled={guardando}
        className="stk-submit"
      >
        <Trash2 className="h-5 w-5" /> Registrar merma
      </Button>
    </form>
  );
}
