"use client";

import { useId } from "react";
import { cn } from "@/lib/cn";
import {
  aUnidadBase,
  formatCantidad,
  leerCantidad,
  unidadesDe,
  unidadLabel,
  type Equivalencia,
  type Insumo,
} from "../stock";

/** Número + unidad, con la conversión a la unidad del insumo a la vista. */
export function CampoCantidad({
  insumo,
  equivalencias,
  valor,
  unidad,
  onValor,
  onUnidad,
  placeholder = "Vacío",
  etiqueta,
  ayuda,
}: {
  insumo: Insumo;
  equivalencias: Equivalencia[];
  valor: string;
  unidad: string;
  onValor: (valor: string) => void;
  onUnidad: (unidad: string) => void;
  placeholder?: string;
  etiqueta?: React.ReactNode;
  ayuda?: React.ReactNode;
}) {
  const id = useId();
  const opciones = unidadesDe(insumo, equivalencias);
  const cantidad = leerCantidad(valor);
  const invalida = cantidad != null && (Number.isNaN(cantidad) || cantidad < 0);
  const base =
    cantidad != null && !invalida ? aUnidadBase(insumo, cantidad, unidad, equivalencias) : null;
  return (
    <div className="stk-campo">
      <label htmlFor={id}>{etiqueta ?? insumo.nombre}</label>
      <div className="stk-campo-fila">
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          value={valor}
          placeholder={placeholder}
          onChange={(e) => onValor(e.target.value)}
          aria-invalid={invalida || undefined}
          className={cn(invalida && "is-invalid")}
        />
        {opciones.length > 1 ? (
          <select
            value={unidad}
            onChange={(e) => onUnidad(e.target.value)}
            aria-label={`Unidad de ${insumo.nombre}`}
          >
            {opciones.map((u) => (
              <option key={u} value={u}>
                {unidadLabel(u)}
              </option>
            ))}
          </select>
        ) : (
          <span className="stk-unidad">{unidadLabel(insumo.unidad)}</span>
        )}
      </div>
      {invalida ? (
        <p className="stk-campo-error">Escribí un número (0 o más).</p>
      ) : base != null && unidad !== insumo.unidad ? (
        <p className="stk-campo-ayuda">= {formatCantidad(base, insumo.unidad)}</p>
      ) : ayuda ? (
        <div className="stk-campo-ayuda">{ayuda}</div>
      ) : null}
    </div>
  );
}

/** Id de operación: uno por carga, así un doble clic o un reintento no duplica. */
export const nuevaOperacion = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
        (Number(c) ^ ((Math.random() * 16) >> (Number(c) / 4))).toString(16),
      );
