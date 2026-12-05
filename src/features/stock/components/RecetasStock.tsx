"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { Badge, Button } from "@/components/ui";
import { Sk } from "@/components/ui/Skeleton";
import { leerCantidad, unidadLabel, type Insumo, type Receta, type TipoReceta } from "../stock";
import {
  fetchProductosCarta,
  fetchRecetas,
  guardarReceta,
  type ProductoCarta,
} from "../stock.client";

interface Fila {
  producto: ProductoCarta;
  variante: { id: string; label: string } | null;
  receta: Receta | undefined;
}

const TIPO_LABEL: Record<TipoReceta, string> = {
  fija: "Lleva insumos",
  sin_insumos: "No usa estos insumos",
  combo: "Promo: consume las burgers elegidas",
  igual: "Igual a otra burger",
};

function faltan(receta: Receta | undefined, insumos: Insumo[]): string[] {
  if (!receta || receta.tipo !== "fija") return [];
  return insumos.filter((i) => receta.insumos[i.id] == null).map((i) => i.nombre);
}

function estadoChip(receta: Receta | undefined, insumos: Insumo[]) {
  if (!receta) return <Badge tone="danger">Sin receta</Badge>;
  if (receta.estado === "activa")
    return receta.tipo === "sin_insumos" ? (
      <Badge tone="neutral">No usa insumos</Badge>
    ) : (
      <Badge tone="success">Activa</Badge>
    );
  return faltan(receta, insumos).length ? (
    <Badge tone="warning">Faltan datos</Badge>
  ) : (
    <Badge tone="warning">Borrador</Badge>
  );
}

function Editor({
  tenantId,
  fila,
  insumos,
  productos,
  onGuardada,
}: {
  tenantId: string;
  fila: Fila;
  insumos: Insumo[];
  productos: ProductoCarta[];
  onGuardada: () => void;
}) {
  const r = fila.receta;
  const [tipo, setTipo] = useState<TipoReceta>(r?.tipo ?? "fija");
  const [valores, setValores] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      insumos.map((i) => [i.id, r?.insumos[i.id] == null ? "" : String(r.insumos[i.id])]),
    ),
  );
  const [comboCantidad, setComboCantidad] = useState(String(r?.comboCantidad ?? 2));
  const [comboVariante, setComboVariante] = useState(r?.comboVariante ?? "");
  const [igualItem, setIgualItem] = useState(r?.igualItemId ?? "");
  const [igualVariante, setIgualVariante] = useState(r?.igualVariante ?? "");
  // Burgers a las que puede equivaler (con presentaciones, distintas de esta).
  const referencias = productos.filter((p) => p.id !== fila.producto.id && p.variantes.length > 0);
  const tamañosRef = referencias.find((p) => p.id === igualItem)?.variantes ?? [];
  const [nota, setNota] = useState(r?.nota ?? "");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const guardar = async (estado: "borrador" | "activa") => {
    const insumosReceta: Record<string, number | null> = {};
    for (const i of insumos) {
      const v = leerCantidad(valores[i.id] ?? "");
      if (v != null && (Number.isNaN(v) || v < 0))
        return setError(`Revisá la cantidad de ${i.nombre}.`);
      insumosReceta[i.id] = v;
    }
    setGuardando(true);
    setError(null);
    try {
      await guardarReceta(tenantId, {
        menuItemId: fila.producto.id,
        varianteId: fila.variante?.id ?? null,
        tipo,
        estado,
        insumos: tipo === "fija" ? insumosReceta : {},
        comboCantidad: tipo === "combo" ? Number(comboCantidad) || null : null,
        comboVariante: tipo === "combo" ? comboVariante.trim() || null : null,
        igualItemId: tipo === "igual" ? igualItem || null : null,
        igualVariante: tipo === "igual" ? igualVariante || null : null,
        nota: nota.trim() || null,
      });
      onGuardada();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar la receta.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="stk-editor">
      <fieldset className="stk-chips">
        <legend>Tipo</legend>
        {(Object.keys(TIPO_LABEL) as TipoReceta[]).map((t) => (
          <button key={t} type="button" aria-pressed={tipo === t} onClick={() => setTipo(t)}>
            {TIPO_LABEL[t]}
          </button>
        ))}
      </fieldset>
      {tipo === "fija" && (
        <>
          <p className="text-sm text-muted">
            Cuánto usa <b>una</b> unidad de esta presentación. Vacío = falta el dato. 0 = no lleva.
          </p>
          <div className="stk-campos">
            {insumos.map((i) => (
              <label key={i.id} className="stk-campo">
                <span>{i.nombre}</span>
                <div className="stk-campo-fila">
                  <input
                    inputMode="decimal"
                    value={valores[i.id] ?? ""}
                    placeholder="Falta"
                    onChange={(e) => setValores((v) => ({ ...v, [i.id]: e.target.value }))}
                  />
                  <span className="stk-unidad">{unidadLabel(i.unidad)}</span>
                </div>
              </label>
            ))}
          </div>
        </>
      )}
      {tipo === "combo" && (
        <div className="stk-campos stk-campos-2">
          <label className="stk-campo">
            <span>Burgers que incluye</span>
            <input
              inputMode="numeric"
              value={comboCantidad}
              onChange={(e) => setComboCantidad(e.target.value)}
            />
          </label>
          <label className="stk-campo">
            <span>Tamaño de cada burger</span>
            <select value={comboVariante} onChange={(e) => setComboVariante(e.target.value)}>
              <option value="">Elegir…</option>
              {["Simple", "Doble", "Triple"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <p className="text-sm text-muted sm:col-span-2">
            En la caja se eligen qué burgers fueron (no se lee de las observaciones). Hasta
            elegirlas, el pedido queda en &quot;Stock pendiente de revisar&quot;.
          </p>
        </div>
      )}
      {tipo === "igual" && (
        <div className="stk-campos stk-campos-2">
          <label className="stk-campo">
            <span>Consume lo mismo que</span>
            <select
              value={igualItem}
              onChange={(e) => {
                setIgualItem(e.target.value);
                setIgualVariante("");
              }}
            >
              <option value="">Elegir burger…</option>
              {referencias.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="stk-campo">
            <span>En tamaño</span>
            <select
              value={igualVariante}
              onChange={(e) => setIgualVariante(e.target.value)}
              disabled={!igualItem}
            >
              <option value="">Elegir…</option>
              {tamañosRef.map((v) => (
                <option key={v.id} value={v.label}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
          <p className="text-sm text-muted sm:col-span-2">
            Para promos de precio: descuenta exactamente lo que descuenta esa burger. Si su receta
            no está activa, el pedido queda en &quot;Stock pendiente de revisar&quot;.
          </p>
        </div>
      )}
      <label className="stk-campo">
        <span>Nota (opcional)</span>
        <input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={200} />
      </label>
      {error && (
        <p role="alert" className="stk-error">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          loading={guardando}
          disabled={guardando}
          onClick={() => void guardar("borrador")}
        >
          Guardar borrador
        </Button>
        <Button loading={guardando} disabled={guardando} onClick={() => void guardar("activa")}>
          <Check className="h-4 w-4" /> Activar receta
        </Button>
      </div>
      {r && (
        <p className="text-xs text-muted">
          Versión {r.version}. Cambiarla no recalcula pedidos ya tomados.
        </p>
      )}
    </div>
  );
}

export function RecetasStock({
  tenantId,
  insumos,
}: {
  tenantId: string;
  slug: string;
  insumos: Insumo[];
}) {
  const [productos, setProductos] = useState<ProductoCarta[] | null>(null);
  const [recetas, setRecetas] = useState<Receta[]>([]);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = async () => {
    try {
      const [p, r] = await Promise.all([fetchProductosCarta(tenantId), fetchRecetas(tenantId)]);
      setProductos(p);
      setRecetas(r);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cargar las recetas.");
    }
  };
  useEffect(() => {
    void cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId]);

  const filas: Fila[] = useMemo(
    () =>
      (productos ?? [])
        .filter((p) => p.activo)
        .flatMap((p) =>
          (p.variantes.length ? p.variantes : [null]).map((v) => ({
            producto: p,
            variante: v,
            receta: recetas.find((r) => r.menuItemId === p.id && r.varianteId === (v?.id ?? null)),
          })),
        ),
    [productos, recetas],
  );

  // Todo lo que falta, junto, para pedírselo al local de una vez.
  const pendientes = filas.filter((f) => !f.receta || f.receta.estado !== "activa");
  const grupos = filas.reduce<Record<string, Fila[]>>((acc, f) => {
    (acc[f.producto.categoria] ??= []).push(f);
    return acc;
  }, {});
  const nombreFila = (f: Fila) =>
    `${f.producto.nombre}${f.variante ? ` · ${f.variante.label}` : ""}`;

  if (error) return <p className="stk-error">{error}</p>;
  if (!productos)
    return (
      <div className="space-y-2">
        {[0, 1, 2, 3].map((i) => (
          <Sk key={i} className="h-12 rounded-xl" />
        ))}
      </div>
    );

  return (
    <div className="stk-form">
      {pendientes.length > 0 ? (
        <div className="stk-banner">
          <div>
            <p>
              <b>{pendientes.length} presentaciones todavía no descuentan stock.</b> Mientras tanto,
              sus ventas quedan como &quot;Stock pendiente de revisar&quot;. Datos que faltan:
            </p>
            <ul className="mt-2 list-disc pl-5 text-sm">
              {pendientes.map((f) => {
                const datos = faltan(f.receta, insumos);
                return (
                  <li key={nombreFila(f)}>
                    {nombreFila(f)}:{" "}
                    {!f.receta
                      ? "sin receta"
                      : f.receta.tipo === "combo" || f.receta.tipo === "igual"
                        ? "revisar y activar"
                        : datos.length
                          ? datos.join(", ")
                          : "confirmar y activar"}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      ) : (
        <p className="stk-ok">Todas las presentaciones de la carta tienen receta activa.</p>
      )}
      {Object.entries(grupos).map(([categoria, lista]) => (
        <section key={categoria} className="stk-recetas">
          <h2>{categoria}</h2>
          <ul>
            {lista.map((f) => {
              const id = `${f.producto.id}:${f.variante?.id ?? "-"}`;
              const open = abierta === id;
              return (
                <li key={id}>
                  <button
                    type="button"
                    className="stk-receta-fila"
                    aria-expanded={open}
                    onClick={() => setAbierta(open ? null : id)}
                  >
                    {open ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )}
                    <span className="stk-receta-nombre">{nombreFila(f)}</span>
                    {estadoChip(f.receta, insumos)}
                  </button>
                  {open && (
                    <Editor
                      tenantId={tenantId}
                      fila={f}
                      insumos={insumos}
                      productos={productos}
                      onGuardada={() => {
                        setAbierta(null);
                        void cargar();
                      }}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
