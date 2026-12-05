"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ClipboardCheck,
  History,
  PackagePlus,
  Settings2,
  Trash2,
  BookOpen,
  ShoppingBag,
} from "lucide-react";
import { Tabs } from "@/components/ui";
import { Sk } from "@/components/ui/Skeleton";
import { useSession } from "@/contexts/SessionContext";
import { createSupabaseBrowserClient } from "@/services/supabase/client";
import { cn } from "@/lib/cn";
import {
  formatCantidad,
  nivelStock,
  NIVEL_LABEL,
  unidadLabel,
  type Equivalencia,
  type Insumo,
  type StockConfig,
} from "../stock";
import { fetchConfig, fetchEquivalencias, fetchInsumos } from "../stock.client";
import { IngresoForm } from "./IngresoForm";
import { ConteoForm } from "./ConteoForm";
import { MermaForm } from "./MermaForm";
import { HistorialStock } from "./HistorialStock";
import { RecetasStock } from "./RecetasStock";
import { AjustesStock } from "./AjustesStock";
import { VentaExternaForm } from "./VentaExternaForm";
import "./stock.css";

type Vista =
  | "resumen"
  | "ingreso"
  | "conteo"
  | "merma"
  | "fuera"
  | "historial"
  | "recetas"
  | "ajustes";

export interface StockData {
  insumos: Insumo[];
  equivalencias: Equivalencia[];
  config: StockConfig;
  recargar: () => Promise<void>;
}

function useStockData(tenantId: string) {
  const [insumos, setInsumos] = useState<Insumo[] | null>(null);
  const [equivalencias, setEquivalencias] = useState<Equivalencia[]>([]);
  const [config, setConfig] = useState<StockConfig>({ activoDesde: null, bloquearSinStock: true });
  const [error, setError] = useState<string | null>(null);

  const recargar = useCallback(async () => {
    try {
      const [i, e, c] = await Promise.all([
        fetchInsumos(tenantId),
        fetchEquivalencias(tenantId),
        fetchConfig(tenantId),
      ]);
      setInsumos(i);
      setEquivalencias(e);
      setConfig(c);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar el stock.");
    }
  }, [tenantId]);

  // Los saldos cambian con cada pedido: se escuchan los cambios de la tabla.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    void recargar();
    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      .channel(`stock-insumos-${tenantId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "stock_insumos",
          filter: `tenant_id=eq.${tenantId}`,
        },
        () => {
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => void recargar(), 400);
        },
      )
      .subscribe();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      void supabase.removeChannel(channel);
    };
  }, [tenantId, recargar]);

  return { insumos, equivalencias, config, error, recargar };
}

function TarjetaInsumo({ insumo }: { insumo: Insumo }) {
  const nivel = nivelStock(insumo);
  return (
    <article
      className={cn("stk-card", `is-${nivel}`)}
      aria-label={`${insumo.nombre}: ${NIVEL_LABEL[nivel]}`}
    >
      <header>
        <h3>{insumo.nombre}</h3>
        <span className={cn("stk-nivel", `is-${nivel}`)}>
          {nivel !== "ok" && <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
          {NIVEL_LABEL[nivel]}
        </span>
      </header>
      <p className="stk-disponible">
        <b>{formatCantidad(insumo.disponible)}</b>
        <span>{unidadLabel(insumo.unidad, insumo.disponible)} disponibles</span>
      </p>
      <dl className="stk-detalle">
        <div>
          <dt>Registrado</dt>
          <dd>{formatCantidad(insumo.existencia, insumo.unidad)}</dd>
        </div>
        <div>
          <dt>En pedidos</dt>
          <dd>{formatCantidad(insumo.comprometido, insumo.unidad)}</dd>
        </div>
        <div>
          <dt>Mínimo</dt>
          <dd>
            {insumo.minimo == null ? "Sin definir" : formatCantidad(insumo.minimo, insumo.unidad)}
          </dd>
        </div>
      </dl>
      {!insumo.contadoEn && <p className="stk-aviso">Todavía no se contó.</p>}
    </article>
  );
}

export function StockPanel({ tenantId, slug }: { tenantId: string; slug: string }) {
  const session = useSession();
  const esAdmin = session.rol === "admin";
  // Cargar ventas que no pasaron por el sistema: admin y caja (no cocina).
  const cargaVentas = session.rol === "admin" || session.rol === "cajero";
  const { insumos, equivalencias, config, error, recargar } = useStockData(tenantId);
  const [vista, setVista] = useState<Vista>("resumen");
  const [aviso, setAviso] = useState<string | null>(null);

  const listo = (mensaje: string) => {
    setAviso(mensaje);
    setVista("resumen");
    void recargar();
    setTimeout(() => setAviso(null), 5000);
  };

  const data: StockData | null = insumos ? { insumos, equivalencias, config, recargar } : null;
  const activos = insumos?.filter((i) => i.activo) ?? [];

  return (
    <div className="ops-board stk-board">
      <div className="ops-board-heading">
        <div>
          <h1>Stock</h1>
          <p>Carne, cheddar, pan y panceta: lo que hay, lo que está en pedidos y lo disponible.</p>
        </div>
        <p className={cn("stk-estado", config.activoDesde ? "is-on" : "is-off")} role="status">
          {config.activoDesde
            ? `Descontando desde ${new Date(config.activoDesde).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`
            : "Sin activar: todavía no descuenta pedidos"}
        </p>
      </div>

      <Tabs
        className="mb-5"
        value={vista}
        onChange={(v) => setVista(v as Vista)}
        items={[
          { key: "resumen", label: "Resumen" },
          {
            key: "ingreso",
            label: "Ingresó mercadería",
            icon: <PackagePlus className="h-4 w-4" aria-hidden />,
          },
          {
            key: "conteo",
            label: "Contar",
            icon: <ClipboardCheck className="h-4 w-4" aria-hidden />,
          },
          { key: "merma", label: "Merma", icon: <Trash2 className="h-4 w-4" aria-hidden /> },
          ...(cargaVentas
            ? [
                {
                  key: "fuera",
                  label: "Vendido por fuera",
                  icon: <ShoppingBag className="h-4 w-4" aria-hidden />,
                },
              ]
            : []),
          {
            key: "historial",
            label: "Historial",
            icon: <History className="h-4 w-4" aria-hidden />,
          },
          ...(esAdmin
            ? [
                {
                  key: "recetas",
                  label: "Recetas",
                  icon: <BookOpen className="h-4 w-4" aria-hidden />,
                },
                {
                  key: "ajustes",
                  label: "Ajustes",
                  icon: <Settings2 className="h-4 w-4" aria-hidden />,
                },
              ]
            : []),
        ]}
      />

      {aviso && (
        <p role="status" className="stk-ok">
          {aviso}
        </p>
      )}
      {error && (
        <p role="alert" className="mb-4 rounded-lg border border-danger p-4 text-danger">
          {error}
        </p>
      )}

      {!data ? (
        <div className="stk-grid">
          {[0, 1, 2, 3].map((i) => (
            <Sk key={i} className="h-48 rounded-2xl" />
          ))}
        </div>
      ) : vista === "resumen" ? (
        <>
          {!config.activoDesde && (
            <div className="stk-banner">
              <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden />
              <p>
                El stock todavía no descuenta pedidos. Pasos: <b>1.</b> completar y activar las
                recetas, <b>2.</b> hacer el conteo inicial de los cuatro insumos, <b>3.</b>{" "}
                {esAdmin ? "activarlo en Ajustes." : "pedirle al administrador que lo active."}
              </p>
            </div>
          )}
          <div className="stk-grid">
            {activos.map((i) => (
              <TarjetaInsumo key={i.id} insumo={i} />
            ))}
          </div>
          <div className="stk-acciones">
            <button type="button" onClick={() => setVista("ingreso")}>
              <PackagePlus aria-hidden /> Ingresó mercadería
            </button>
            <button type="button" onClick={() => setVista("conteo")}>
              <ClipboardCheck aria-hidden /> Contar stock
            </button>
            <button type="button" onClick={() => setVista("merma")}>
              <Trash2 aria-hidden /> Registrar merma
            </button>
            {cargaVentas && (
              <button type="button" onClick={() => setVista("fuera")}>
                <ShoppingBag aria-hidden /> Vendido por fuera
              </button>
            )}
          </div>
        </>
      ) : vista === "ingreso" ? (
        <IngresoForm tenantId={tenantId} data={data} onListo={listo} />
      ) : vista === "conteo" ? (
        <ConteoForm tenantId={tenantId} data={data} onListo={listo} />
      ) : vista === "merma" ? (
        <MermaForm tenantId={tenantId} data={data} onListo={listo} />
      ) : vista === "fuera" && cargaVentas ? (
        <VentaExternaForm tenantId={tenantId} data={data} onListo={listo} />
      ) : vista === "historial" ? (
        <HistorialStock tenantId={tenantId} insumos={data.insumos} />
      ) : vista === "recetas" && esAdmin ? (
        <RecetasStock tenantId={tenantId} slug={slug} insumos={activos} />
      ) : vista === "ajustes" && esAdmin ? (
        <AjustesStock tenantId={tenantId} data={data} />
      ) : null}
    </div>
  );
}
